import { describe, expect, it } from "vitest";

import { tracesTableGreptimeColumnDefinitions } from "../../greptime/sql/columnMappings";
import { ScoreCategoryMembershipFilter } from "../../greptime/sql/greptime-filter";
import { observationsTableMapping } from "./observationsTable";

const maxParenDepth = (sql: string): number => {
  let depth = 0;
  let max = 0;
  for (const ch of sql) {
    if (ch === "(") {
      depth += 1;
      max = Math.max(max, depth);
    } else if (ch === ")") {
      depth -= 1;
    }
  }
  return max;
};

describe("GreptimeDB fractional-second latency expressions", () => {
  const obsExpr = (uiTableId: string): string => {
    const col = observationsTableMapping.find(
      (c) =>
        c.uiTableId === uiTableId && c.greptimeTableName === "observations",
    );
    expect(col).toBeDefined();
    return col!.greptimeSelect;
  };

  it.each(["latency", "timeToFirstToken", "tokensPerSecond"])(
    "computes observation %s with millisecond precision, not whole-second to_unixtime diffs",
    (uiTableId) => {
      const expr = obsExpr(uiTableId);
      expect(expr).not.toContain("to_unixtime");
      expect(expr).toContain("1000.0");
    },
  );

  it("divides trace latency_milliseconds by 1000.0 so Int64 division does not truncate", () => {
    const col = tracesTableGreptimeColumnDefinitions.find(
      (c) =>
        c.uiTableId === "latency" && c.greptimeTableName === "observations",
    );
    expect(col?.greptimeSelect).toContain("/ 1000.0");
  });
});

describe("ScoreCategoryMembershipFilter wide OR depth", () => {
  it("keeps expression depth small for 300 category pairs (GreptimeDB v1.3 limit is 128)", () => {
    const { query } = new ScoreCategoryMembershipFilter({
      pairs: Array.from({ length: 300 }, (_, i) => ({
        name: `key${i}`,
        value: `val${i}`,
      })),
      operator: "any of",
      grain: { scoresColumn: "trace_id", outerPrefix: "t", outerColumn: "id" },
    }).apply();

    expect(maxParenDepth(query)).toBeLessThan(25);
  });
});
