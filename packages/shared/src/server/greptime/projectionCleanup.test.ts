import { beforeEach, describe, expect, it, vi } from "vitest";

import { greptimeQuery } from "./client";
import {
  STALE_TRACE_CLEANUP_BATCH_SIZE,
  buildStaleTraceRowsCleanupStatements,
  deleteStaleTraceProjectionRows,
} from "./projectionCleanup";

vi.mock("./client", () => ({
  greptimeQuery: vi.fn(),
}));

const expectAllNamedParamsBound = (
  sql: string,
  params: Record<string, unknown>,
) => {
  for (const m of sql.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)) {
    expect(Object.prototype.hasOwnProperty.call(params, m[1])).toBe(true);
  }
};

describe("stale trace time_index cleanup", () => {
  beforeEach(() => {
    vi.mocked(greptimeQuery).mockReset();
    vi.mocked(greptimeQuery).mockResolvedValue([]);
  });

  it("builds no statements for empty input", () => {
    expect(buildStaleTraceRowsCleanupStatements([])).toEqual([]);
  });

  it("deletes only rows for the touched trace ids whose timestamp differs from the landed snapshot", () => {
    const [stmt] = buildStaleTraceRowsCleanupStatements([
      { projectId: "p1", id: "t1", timestampMs: 1700000000000 },
    ]);

    expect(stmt).toBeDefined();
    expect(stmt.query).toContain("DELETE FROM `traces`");
    expect(stmt.query).toContain("`project_id` = :projectId");
    expect(stmt.query).toContain("`id` IN");
    expect(stmt.query).toContain("(`id`, CAST(`timestamp` AS BIGINT)) NOT IN");
    expect(stmt.params.projectId).toBe("p1");
    expect(stmt.params.i0).toBe("t1");
    expect(stmt.params.t0).toBe(1700000000000);
    expectAllNamedParamsBound(stmt.query, stmt.params);
  });

  it("keeps only the last landed entry per trace id and never deletes another trace id", () => {
    const stmts = buildStaleTraceRowsCleanupStatements([
      { projectId: "p1", id: "t1", timestampMs: 1700000000000 },
      { projectId: "p1", id: "t1", timestampMs: 1700000001000 },
      { projectId: "p1", id: "t2", timestampMs: 1700000002000 },
      { projectId: "p2", id: "t1", timestampMs: 1700000003000 },
    ]);

    // One statement per (project, chunk): 2 projects -> 2 statements.
    expect(stmts).toHaveLength(2);
    const p1 = stmts.find((s) => s.params.projectId === "p1")!;
    expect(p1.params.t0).toBe(1700000001000);
    expect(p1.params.t2).toBeUndefined();
    expect(p1.params.i2).toBeUndefined();
    for (const s of stmts) expectAllNamedParamsBound(s.query, s.params);
  });

  it("includes an updated_at upper guard when updatedAtMs is provided so older cleanups cannot delete newer concurrent writes", () => {
    const [stmt] = buildStaleTraceRowsCleanupStatements([
      {
        projectId: "p1",
        id: "t1",
        timestampMs: 1700000000000,
        updatedAtMs: 1700000000500,
      },
    ]);
    expect(stmt.query).toContain(
      "CAST(`updated_at` AS BIGINT) <= :maxUpdatedAt",
    );
    expect(stmt.params.maxUpdatedAt).toBe(1700000000500);
    expectAllNamedParamsBound(stmt.query, stmt.params);
  });

  it("chunks large id sets into bounded DELETE statements", () => {
    const entries = Array.from(
      { length: STALE_TRACE_CLEANUP_BATCH_SIZE * 2 + 3 },
      (_, i) => ({
        projectId: "p1",
        id: `t-${i}`,
        timestampMs: 1700000000000 + i,
      }),
    );
    const stmts = buildStaleTraceRowsCleanupStatements(entries);
    expect(stmts).toHaveLength(3);
    for (const s of stmts) expectAllNamedParamsBound(s.query, s.params);
  });

  it("runner executes DELETEs against the write-capable pool and swallows/logs errors instead of failing landed writes", async () => {
    vi.mocked(greptimeQuery).mockRejectedValueOnce(new Error("greptime down"));

    await expect(
      deleteStaleTraceProjectionRows([
        { projectId: "p1", id: "t1", timestampMs: 1700000000000 },
      ]),
    ).resolves.toBeUndefined();

    expect(greptimeQuery).toHaveBeenCalledTimes(1);
    expect(vi.mocked(greptimeQuery).mock.calls[0][0].readOnly).toBe(false);
  });
});
