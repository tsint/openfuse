import { describe, expect, it } from "vitest";

import {
  convertApiProvidedFilterToClickhouseFilter,
  type ApiColumnMapping,
} from "@langfuse/shared/src/server";

type FilterBuilderInput = Parameters<
  typeof convertApiProvidedFilterToClickhouseFilter
>[0];

describe("convertApiProvidedFilterToClickhouseFilter datetime operator isolation", () => {
  const columnMapping: ApiColumnMapping[] = [
    {
      id: "fromTimestamp",
      filterType: "DateTimeFilter",
      clickhouseTable: "traces",
      clickhouseSelect: "timestamp",
      clickhousePrefix: "t",
      operator: ">=",
    },
    {
      id: "toTimestamp",
      filterType: "DateTimeFilter",
      clickhouseTable: "traces",
      clickhouseSelect: "timestamp",
      clickhousePrefix: "t",
      operator: "<",
    },
  ];

  it("keeps fromTimestamp >= and toTimestamp < when query operator is '>' (upstream #14217 / #8630)", () => {
    const filters = convertApiProvidedFilterToClickhouseFilter(
      {
        fromTimestamp: "2026-12-01T00:00:00.000Z",
        toTimestamp: "2026-12-30T00:00:00.000Z",
        operator: ">",
      } as unknown as FilterBuilderInput,
      columnMapping,
    );

    expect(filters.some((f) => f.operator === ">=")).toBe(true);
    expect(filters.some((f) => f.operator === "<")).toBe(true);
    expect(filters.some((f) => f.operator === ">")).toBe(false);

    const internal = (
      filters as unknown as {
        filters: Array<{ operator: string; value: Date }>;
      }
    ).filters;
    const byDate = internal.map((f) => ({
      operator: f.operator,
      iso: f.value instanceof Date ? f.value.toISOString() : String(f.value),
    }));
    expect(
      byDate.find((o) => o.iso === "2026-12-01T00:00:00.000Z")?.operator,
    ).toBe(">=");
    expect(
      byDate.find((o) => o.iso === "2026-12-30T00:00:00.000Z")?.operator,
    ).toBe("<");
  });
});
