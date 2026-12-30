import { beforeEach, describe, expect, it, vi } from "vitest";

import { greptimeQuery } from "../../greptime/client";
import {
  getTracesTableCountGreptime,
  getTracesTableGreptime,
  getTracesTableMetricsGreptime,
  getTraceIdentifiersGreptime,
} from "./tracesUiTable";

vi.mock("../../greptime/client", () => ({
  greptimeQuery: vi.fn(),
}));

const expectAllNamedParamsBound = (sql: string, params: unknown) => {
  for (const m of sql.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)) {
    expect(
      Object.prototype.hasOwnProperty.call(
        (params ?? {}) as Record<string, unknown>,
        m[1],
      ),
    ).toBe(true);
  }
};

const sessionFilter = [
  {
    column: "Session ID",
    type: "stringOptions" as const,
    operator: "any of" as const,
    value: ["ses_test_123"],
  },
];

const expectDedupedWithSessionFilterOutside = (sql: string) => {
  expect(sql).toContain("ROW_NUMBER() OVER");
  expect(sql).toContain("PARTITION BY traces.project_id, traces.id");
  expect(sql).toContain("_dedup_rn = 1");
  // The session filter must be applied to the deduplicated row, not before picking the winner,
  // so a stale row matching an old session_id can never surface the trace.
  const lastDedupIdx = sql.lastIndexOf("_dedup_rn = 1");
  const sessionFilterIdx = sql.lastIndexOf("`session_id` IN");
  expect(sessionFilterIdx).toBeGreaterThan(lastDedupIdx);
};

describe("tracesUiTable GreptimeDB reads deduplicate trace rows by id", () => {
  beforeEach(() => {
    vi.mocked(greptimeQuery).mockReset();
    vi.mocked(greptimeQuery).mockResolvedValue([]);
  });

  it("getTracesTableGreptime deduplicates traces before applying session filter and pagination", async () => {
    await getTracesTableGreptime({
      projectId: "p1",
      filter: sessionFilter,
      limit: 50,
      page: 0,
    });

    const sql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    expectDedupedWithSessionFilterOutside(sql);
    expect(sql).toContain("LIMIT :limit OFFSET :offset");
    expectAllNamedParamsBound(
      sql,
      vi.mocked(greptimeQuery).mock.calls[0][0].params,
    );
  });

  it("getTracesTableCountGreptime counts deduplicated traces", async () => {
    await getTracesTableCountGreptime({
      projectId: "p1",
      filter: sessionFilter,
    });

    const sql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    expect(sql).toContain("ROW_NUMBER() OVER");
    expect(sql).toContain("_dedup_rn = 1");
    expect(sql).toContain("count(distinct t.id)");
  });

  it("getTraceIdentifiersGreptime returns one identifier row per trace id", async () => {
    await getTraceIdentifiersGreptime({
      projectId: "p1",
      filter: sessionFilter,
    });

    const sql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    expectDedupedWithSessionFilterOutside(sql);
  });

  it("getTracesTableMetricsGreptime Phase 1 deduplicates traces AND keeps trace filters in WHERE", async () => {
    await getTracesTableMetricsGreptime({
      projectId: "p1",
      filter: sessionFilter,
      limit: 50,
      page: 0,
    });

    // Phase 1 returns [] in mock, so no Phase 2 call is made.
    expect(greptimeQuery).toHaveBeenCalledTimes(1);
    const sql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    expectDedupedWithSessionFilterOutside(sql);
    expect(sql).toContain("LEFT JOIN observations_stats o");
    expect(sql).toContain("LIMIT :limit OFFSET :offset");
  });
});
