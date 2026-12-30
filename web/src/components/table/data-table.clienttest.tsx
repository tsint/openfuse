import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable } from "@/src/components/table/data-table";
import type { LangfuseColumnDef } from "@/src/components/table/types";

vi.mock("next/router", () => ({
  useRouter: () => ({ query: {} }),
}));

vi.mock("@/src/features/posthog-analytics/usePostHogClientCapture", () => ({
  usePostHogClientCapture: () => vi.fn(),
}));

type TestRow = { id: string; label: string };

const columns: LangfuseColumnDef<TestRow>[] = [
  {
    id: "label",
    accessorKey: "label",
    header: "Label",
    cell: ({ row }) => row.original.label,
  },
];

const renderTable = (rows: TestRow[]) => (
  <DataTable
    columns={columns}
    data={{ isLoading: false, isError: false, data: rows }}
    tableName="test-duplicate-ids"
    hidePagination
  />
);

describe("DataTable duplicate row ids", () => {
  it("renders exactly the current rows when duplicate ids arrive after a larger page", () => {
    const initialRows: TestRow[] = Array.from({ length: 20 }, (_, i) => ({
      id: `old-${i}`,
      label: `stale-label-${i}`,
    }));
    const { container, rerender } = render(renderTable(initialRows));

    expect(container.querySelectorAll("tbody tr")).toHaveLength(20);

    // Backend projection may briefly return duplicate trace ids; two rows share one id.
    const filteredRows: TestRow[] = [
      { id: "dup-trace", label: "filtered-A" },
      { id: "dup-trace", label: "filtered-B" },
    ];
    rerender(renderTable(filteredRows));

    const trs = container.querySelectorAll("tbody tr");
    expect(trs).toHaveLength(filteredRows.length);
    expect(Array.from(trs).map((tr) => tr.textContent)).toEqual([
      "filtered-A",
      "filtered-B",
    ]);

    // Further filter adjustments must still converge to the current rows only.
    rerender(renderTable([{ id: "other-trace", label: "filtered-only-one" }]));
    const nextTrs = container.querySelectorAll("tbody tr");
    expect(nextTrs).toHaveLength(1);
    expect(nextTrs[0].textContent).toBe("filtered-only-one");
  });
});
