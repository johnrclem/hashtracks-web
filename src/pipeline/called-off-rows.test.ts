import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { event: { findMany: vi.fn() } } }));
vi.mock("./kennel-resolver", () => ({
  resolveKennelTag: vi.fn(async (tag: string) =>
    (tag === "nobody" ? { kennelId: null, matched: false } : { kennelId: `k_${tag}`, matched: true })),
}));
vi.mock("./merge", () => ({ processRawEvents: vi.fn() }));

import { prisma } from "@/lib/db";
import type { RawEventData } from "@/adapters/types";
import { toCalledOffRun, toCancelledRun } from "@/adapters/cancelled-run";
import { processRawEvents } from "./merge";
import { showCalledOffRows } from "./called-off-rows";

const findEvents = vi.mocked(prisma.event.findMany);
const merge = vi.mocked(processRawEvents);
const merged = { created: 0, updated: 1, eventErrorMessages: [] };

const row = (kennel: string, date: string, title = "Trail #7 (CANCELLED)"): RawEventData =>
  ({ date, kennelTags: [kennel], title, runNumber: 7 });
const off = (kennel = "gsh3", date = "2026-12-19") => toCalledOffRun(row(kennel, date), { ownPage: true });
const stored = (...events: [kennel: string, date: string, status: string][]) =>
  findEvents.mockResolvedValue(events.map(([kennel, date, status]) => (
    { kennelId: `k_${kennel}`, date: new Date(`${date}T12:00:00Z`), status })) as never);

beforeEach(() => {
  vi.clearAllMocks();
  merge.mockResolvedValue(merged as never);
});

describe("showCalledOffRows", () => {
  it("merges the row as listed when its run is still on", async () => {
    stored(["gsh3", "2026-12-19", "CONFIRMED"]);

    expect(await showCalledOffRows("src_1", [off()], [row("gsh3", "2027-01-02")])).toBe(merged);

    expect(merge).toHaveBeenCalledWith("src_1", [row("gsh3", "2026-12-19")]);
    expect(findEvents.mock.calls[0][0]?.where).toEqual({
      OR: [{ kennelId: "k_gsh3", date: new Date("2026-12-19T12:00:00Z") }], isCanonical: true,
    });
  });

  it.each<[string, () => void, RawEventData[]]>([
    ["reconcile cancelled it", () => stored(["gsh3", "2026-12-19", "CANCELLED"]), []],
    ["a cancelled run shares the day, as merge could restore it",
      () => stored(["gsh3", "2026-12-19", "CONFIRMED"], ["gsh3", "2026-12-19", "CANCELLED"]), []],
    ["the run was never stored", () => stored(), []],
    ["only another kennel runs that day", () => stored(["oh3", "2026-12-19", "CONFIRMED"]), []],
    ["the scrape lists another run for the kennel that day",
      () => stored(["gsh3", "2026-12-19", "CONFIRMED"]), [row("gsh3", "2026-12-19", "Replacement trail")]],
  ])("merges nothing when %s", async (_why, store, scraped) => {
    store();
    expect(await showCalledOffRows("src_1", [off()], scraped)).toBeNull();
    expect(merge).not.toHaveBeenCalled();
  });

  it("decides each run on its own", async () => {
    stored(["gsh3", "2026-12-19", "CANCELLED"], ["oh3", "2026-12-19", "CONFIRMED"]);
    await showCalledOffRows("src_1", [off("gsh3"), off("nobody"), off("oh3")], []);
    expect(merge).toHaveBeenCalledWith("src_1", [row("oh3", "2026-12-19")]);
  });

  it("does nothing for a run reported without its row", async () => {
    await showCalledOffRows("src_1", [toCancelledRun(row("gsh3", "2026-12-19"), { ownPage: true })], []);
    expect(findEvents).not.toHaveBeenCalled();
  });
});
