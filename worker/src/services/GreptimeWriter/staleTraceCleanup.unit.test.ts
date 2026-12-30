import { describe, expect, it, vi } from "vitest";

import { createTrace, ValueError } from "@langfuse/shared/src/server";

import { GreptimeTable, GreptimeWriter } from ".";

describe("GreptimeWriter stale trace time_index cleanup hook", () => {
  it("cleans only the latest landed timestamp per trace after full-queue flush", async () => {
    const cleanup = vi.fn(async () => {});
    const writeEntries = vi.fn(async () => ({}));

    const writer = GreptimeWriter.createForTest({
      writeEntries,
      staleTraceCleanup: cleanup,
    });

    writer.addToQueue(
      GreptimeTable.Traces,
      createTrace({
        id: "t1",
        project_id: "p1",
        timestamp: 1000,
        updated_at: 60_000,
      }),
      1,
    );
    writer.addToQueue(
      GreptimeTable.Traces,
      createTrace({
        id: "t1",
        project_id: "p1",
        timestamp: 2000,
        updated_at: 70_000,
      }),
      2,
    );

    await writer.flushAll(true);

    expect(writeEntries).toHaveBeenCalled();
    const cleaned = cleanup.mock.calls.flatMap(([entries]) => entries);
    const t1Entries = cleaned.filter((e) => e.id === "t1");
    expect(t1Entries).toHaveLength(1);
    expect(t1Entries[0].timestampMs).toBe(2000);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not clean rows that were dropped or failed to land", async () => {
    const cleanup = vi.fn(async () => {});
    const writeEntries = vi.fn(
      async (entries: { table: string; rows: Record<string, unknown>[] }[]) => {
        const bad = entries.some(
          (e) => e.table === "traces" && e.rows.some((r) => r.id === "bad"),
        );
        if (bad) throw new ValueError("poison trace row");
        return {};
      },
    );

    const writer = GreptimeWriter.createForTest({
      writeEntries,
      staleTraceCleanup: cleanup,
    });

    writer.addToQueue(
      GreptimeTable.Traces,
      createTrace({ id: "bad", project_id: "p1", timestamp: 1000 }),
      1,
    );
    writer.addToQueue(
      GreptimeTable.Traces,
      createTrace({ id: "good", project_id: "p1", timestamp: 1000 }),
      2,
    );

    await writer.flushAll(true);

    const cleanedIds = cleanup.mock.calls
      .flatMap(([entries]) => entries)
      .map((e) => e.id);
    expect(cleanedIds).toContain("good");
    expect(cleanedIds).not.toContain("bad");
  });

  it("never fails an already-landed flush when the cleanup hook throws", async () => {
    const cleanup = vi.fn(async () => {
      throw new Error("cleanup backend unavailable");
    });
    const writer = GreptimeWriter.createForTest({
      writeEntries: async () => ({}),
      staleTraceCleanup: cleanup,
    });

    writer.addToQueue(
      GreptimeTable.Traces,
      createTrace({ id: "t1", project_id: "p1", timestamp: 1000 }),
      1,
    );

    await expect(writer.flushAll(true)).resolves.toBeUndefined();
    expect(writer.pendingRows()).toBe(0);
  });

  it("leaves createForTest without cleanup hook side-effect free", async () => {
    const writer = GreptimeWriter.createForTest({
      writeEntries: async () => ({}),
    });
    writer.addToQueue(
      GreptimeTable.Traces,
      createTrace({ id: "t1", project_id: "p1", timestamp: 1000 }),
      1,
    );
    await writer.flushAll(true);
    expect(writer.pendingRows()).toBe(0);
  });
});
