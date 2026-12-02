import { pickNearbyRegions, pickRegionRuns, regionRunsWhere } from "@/lib/region-page";
import { regionBySlug } from "@/lib/region";
import { SCHEDULE_ONLY_DISPLAY_HORIZON_DAYS } from "@/lib/event-filters";

vi.mock("@/lib/db", () => ({ prisma: {} }));

const day = (d: number) => new Date(Date.UTC(2026, 11, d, 12, 0, 0));

describe("pickRegionRuns", () => {
  const posted = (d: number) => ({ id: `p${d}`, date: day(d), isScheduleOnly: false });
  const projected = (d: number) => ({ id: `s${d}`, date: day(d), isScheduleOnly: true });

  it("fills the places posted runs leave with schedule-only runs, in date order", () => {
    const runs = pickRegionRuns([posted(10), posted(3)].sort((a, b) => +a.date - +b.date), [projected(2), projected(5), projected(9)], 4);
    expect(runs.map((r) => r.id)).toEqual(["s2", "p3", "s5", "p10"]);
  });

  it("lists no schedule-only run once posted runs fill the limit", () => {
    const runs = pickRegionRuns([posted(4), posted(5), posted(6)], [projected(1)], 3);
    expect(runs.map((r) => r.id)).toEqual(["p4", "p5", "p6"]);
  });

  it("puts a posted run before a schedule-only run on the same day", () => {
    const runs = pickRegionRuns([posted(7)], [projected(7)], 5);
    expect(runs.map((r) => r.id)).toEqual(["p7", "s7"]);
  });
});

describe("regionRunsWhere", () => {
  const today = day(2);

  it("keeps the public-visibility contract and narrows to confirmed runs in the region", () => {
    const where = regionRunsWhere("New York City, NY", today, false);
    expect(where).toMatchObject({
      status: "CONFIRMED",
      isScheduleOnly: false,
      isCanonical: true,
      parentEventId: null,
      isManualEntry: { not: true },
      kennel: { isHidden: false },
      eventKennels: { some: { kennel: { region: "New York City, NY", isHidden: false } } },
    });
    // The stopped-kennel clause survives next to the AND fragments.
    expect(where.NOT).toEqual({ isScheduleOnly: true, kennel: { stoppedAt: { not: null } } });
  });

  it("applies the display horizon and the not-over-yet floor through AND", () => {
    const where = regionRunsWhere("New York City, NY", today, true);
    const horizon = new Date(today.getTime() + SCHEDULE_ONLY_DISPLAY_HORIZON_DAYS * 86_400_000);
    expect(where.AND).toEqual([
      { OR: [{ date: { gte: today } }, { endDate: { gte: today } }] },
      { NOT: { isScheduleOnly: true, date: { gt: horizon } } },
    ]);
  });
});

describe("pickNearbyRegions", () => {
  const nyc = regionBySlug("new-york-city-ny")!;
  const candidate = (slug: string) => ({ slug, name: regionBySlug(slug)?.name ?? slug });

  it("returns indexed regions within range, nearest first, without the region itself", () => {
    const nearby = pickNearbyRegions(nyc, [
      candidate("philadelphia-pa"),
      candidate("new-york-city-ny"),
      candidate("north-nj"),
      candidate("boston-ma"),
      candidate("honolulu-hi"),
    ]);
    expect(nearby.map((r) => r.slug)).toEqual(["north-nj", "philadelphia-pa", "boston-ma"]);
    expect(nearby[0].km).toBeLessThan(nearby[1].km);
  });

  it("caps the list and skips unknown slugs", () => {
    const nearby = pickNearbyRegions(nyc, [candidate("boston-ma"), candidate("north-nj"), { slug: "nowhere", name: "Nowhere" }], 1);
    expect(nearby.map((r) => r.slug)).toEqual(["north-nj"]);
  });

  it("returns nothing for a region with no indexed neighbour in range", () => {
    const honolulu = regionBySlug("honolulu-hi")!;
    expect(pickNearbyRegions(honolulu, [candidate("new-york-city-ny"), candidate("boston-ma")])).toEqual([]);
  });
});
