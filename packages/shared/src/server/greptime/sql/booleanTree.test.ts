import { describe, expect, it } from "vitest";

import { joinBalancedOr } from "./booleanTree";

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

describe("joinBalancedOr", () => {
  it("returns empty string for no parts", () => {
    expect(joinBalancedOr([])).toBe("");
  });

  it("keeps a single term unchanged", () => {
    expect(joinBalancedOr(["a = 1"])).toBe("a = 1");
  });

  it("parenthesizes multi-term precedence without a deep left-associative chain", () => {
    // GreptimeDB v1.3 caps expression depth at 128; a 300-term left-deep OR chain exceeds
    // that once wrapped in an EXISTS predicate and outer ANDs, whereas a balanced tree is O(log2 n).
    const terms = Array.from({ length: 300 }, (_, i) => `col = ${i}`);
    const sql = joinBalancedOr(terms);
    expect(maxParenDepth(sql)).toBeLessThan(20);
    expect(sql.split(" OR ").length).toBe(300);
    for (const term of terms) {
      expect(sql).toContain(term);
    }
  });
});
