import { beforeEach, describe, expect, it, vi } from "vitest";

import { greptimeQuery } from "../../greptime/client";
import { FilterList as ChFilterList } from "../../queries";
import {
  generateTracesForPublicApi,
  getTracesBySessionId,
  getTracesCountForPublicApi,
  getTracesGroupedBySessionId,
  getTracesIdentifierForSessionFromTracesTable,
} from "./traces";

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

describe("greptime traces.ts reads deduplicate trace projection rows by id", () => {
  beforeEach(() => {
    vi.mocked(greptimeQuery).mockReset();
    vi.mocked(greptimeQuery).mockResolvedValue([]);
  });

  it("getTracesBySessionId deduplicates before filtering by session_id", async () => {
    await getTracesBySessionId("p1", ["ses_1"]);

    const sql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    expect(sql).toContain("ROW_NUMBER() OVER");
    expect(sql).toContain("_dedup_rn = 1");
    expect(sql.lastIndexOf("`session_id` IN")).toBeGreaterThan(
      sql.lastIndexOf("_dedup_rn = 1"),
    );
  });

  it("getTracesIdentifierForSessionFromTracesTable deduplicates by trace id", async () => {
    await getTracesIdentifierForSessionFromTracesTable("p1", "ses_1");

    const sql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    expect(sql).toContain("ROW_NUMBER() OVER");
    expect(sql).toContain("_dedup_rn = 1");
  });

  it("public traces list and count both read from the deduplicated trace relation", async () => {
    const filter = new ChFilterList([]);
    const pagination = { limit: 50, page: 1 };
    const orderBy = { column: "timestamp", order: "DESC" } as const;

    await generateTracesForPublicApi({
      projectId: "p1",
      filter,
      orderBy,
      pagination,
    });
    await getTracesCountForPublicApi({ projectId: "p1", filter });

    const listSql = vi.mocked(greptimeQuery).mock.calls[0][0].query;
    const countSql = vi.mocked(greptimeQuery).mock.calls[1][0].query;
    for (const sql of [listSql, countSql]) {
      expect(sql).toContain("ROW_NUMBER() OVER");
      expect(sql).toContain("_dedup_rn = 1");
    }
    expect(countSql).toContain("count(*) AS count");
    expectAllNamedParamsBound(
      listSql,
      vi.mocked(greptimeQuery).mock.calls[0][0].params,
    );
    expectAllNamedParamsBound(
      countSql,
      vi.mocked(greptimeQuery).mock.calls[1][0].params,
    );
  });

  it("getTracesGroupedBySessionId facet query reads deduplicated traces and binds every param", async () => {
    await getTracesGroupedBySessionId("p1", []);

    const call = vi.mocked(greptimeQuery).mock.calls[0][0];
    expect(call.query).toContain("ROW_NUMBER() OVER");
    expect(call.query).toContain("_dedup_rn = 1");
    expectAllNamedParamsBound(call.query, call.params);
  });
});
