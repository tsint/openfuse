import { logger } from "../logger";
import { recordIncrement } from "../instrumentation";
import { greptimeQuery } from "./client";
import { quoteIdent } from "./schemaUtils";

/**
 * Bounded cleanup of superseded `traces` physical rows left behind when a trace's immutable
 * projection `timestamp` (the GreptimeDB `TIME INDEX`) changes across full-history rebuilds.
 *
 * Because `traces` merges on `(project_id, id, timestamp)` under `last_non_null`, writing a rebuilt
 * snapshot whose `timestamp` moved inserts a second physical row instead of overwriting the old one.
 * Read paths already deduplicate by `id`; this helper converges the physical table after a landed
 * write so filters, joins and direct `LIMIT 1` lookups do not rely on stale rows lingering forever.
 *
 * Safety invariants:
 *   - DELETE is always scoped to `project_id` AND `id IN (...)` — it can only touch trace ids written
 *     by the caller's batch.
 *   - It keeps exactly the landed `(id, timestamp)` tuples via `NOT IN` and deletes all other
 *     timestamps for those ids.
 *   - When `updatedAtMs` is supplied on every entry, an `updated_at <= maxUpdatedAt` guard ensures a
 *     slow cleanup cannot delete a newer snapshot written concurrently by another writer.
 *   - Cleanup is best-effort after data has already landed: failures are logged/metric'd, never thrown.
 */

export type TraceTimeIndexRef = {
  projectId: string;
  id: string;
  timestampMs: number;
  updatedAtMs?: number;
};

export const STALE_TRACE_CLEANUP_BATCH_SIZE = 200;

export const buildStaleTraceRowsCleanupStatements = (
  entries: readonly TraceTimeIndexRef[],
  batchSize: number = STALE_TRACE_CLEANUP_BATCH_SIZE,
): Array<{ query: string; params: Record<string, string | number> }> => {
  const byProject = new Map<string, Map<string, TraceTimeIndexRef>>();
  for (const entry of entries) {
    if (!entry.projectId || !entry.id || !Number.isFinite(entry.timestampMs)) {
      continue;
    }
    let projectMap = byProject.get(entry.projectId);
    if (!projectMap) {
      projectMap = new Map<string, TraceTimeIndexRef>();
      byProject.set(entry.projectId, projectMap);
    }
    // Last write wins for the same trace id within the batch.
    projectMap.set(entry.id, entry);
  }

  const size = Math.max(1, Math.floor(batchSize));
  const statements: Array<{
    query: string;
    params: Record<string, string | number>;
  }> = [];

  for (const [projectId, projectMap] of byProject) {
    const rows = [...projectMap.values()].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    for (let i = 0; i < rows.length; i += size) {
      const chunk = rows.slice(i, i + size);
      const paramsOut: Record<string, string | number> = { projectId };
      const inList: string[] = [];
      const tuples: string[] = [];
      chunk.forEach((row, idx) => {
        const idKey = `i${idx}`;
        const tsKey = `t${idx}`;
        paramsOut[idKey] = row.id;
        paramsOut[tsKey] = row.timestampMs;
        inList.push(`:${idKey}`);
        tuples.push(`(:${idKey}, :${tsKey})`);
      });

      // Compare timestamps as epoch-ms BIGINT: string timestamp params over MySQL binary protocol
      // are not reliably coerced inside tuple comparisons by GreptimeDB.
      let updatedAtGuard = "";
      if (chunk.every((row) => Number.isFinite(row.updatedAtMs))) {
        const maxUpdatedAt = Math.max(
          ...chunk.map((row) => row.updatedAtMs as number),
        );
        paramsOut.maxUpdatedAt = maxUpdatedAt;
        updatedAtGuard =
          "\n  AND CAST(`updated_at` AS BIGINT) <= :maxUpdatedAt";
      }

      statements.push({
        query: `DELETE FROM ${quoteIdent("traces")}
WHERE ${quoteIdent("project_id")} = :projectId
  AND ${quoteIdent("id")} IN (${inList.join(", ")})
  AND (${quoteIdent("id")}, CAST(${quoteIdent("timestamp")} AS BIGINT)) NOT IN (${tuples.join(", ")})${updatedAtGuard}`,
        params: paramsOut,
      });
    }
  }

  return statements;
};

/**
 * Execute best-effort cleanup statements sequentially against the read/write MySQL pool.
 * Never throws — the projection write that triggered this cleanup has already landed.
 */
export const deleteStaleTraceProjectionRows = async (
  entries: readonly TraceTimeIndexRef[],
): Promise<void> => {
  const statements = buildStaleTraceRowsCleanupStatements(entries);
  for (const stmt of statements) {
    try {
      await greptimeQuery({
        query: stmt.query,
        params: stmt.params,
        readOnly: false,
      });
    } catch (err) {
      logger.error("Stale trace time_index cleanup DELETE failed", err);
      recordIncrement("langfuse.greptime_stale_trace_cleanup.errors", 1);
    }
  }
};
