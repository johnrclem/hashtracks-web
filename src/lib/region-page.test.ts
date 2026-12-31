import { pickNearbyRegions, pickRegionRuns, regionRunsWhere, toRegionRunCard, type RegionRun } from "@/lib/region-page";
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
    // The stopped-kennel clause survives next to the AND fragment.
    expect(where.NOT).toEqual({ isScheduleOnly: true, kennel: { stoppedAt: { not: null } } });
  });

  it("uses the next-run column's date floor and display horizon", () => {
    const where = regionRunsWhere("New York City, NY", today, true);
    const horizon = new Date(today.getTime() + SCHEDULE_ONLY_DISPLAY_HORIZON_DAYS * 86_400_000);
    expect(where.date).toEqual({ gte: today });
    expect(where.AND).toEqual([{ NOT: { isScheduleOnly: true, date: { gt: horizon } } }]);
  });
});

describe("toRegionRunCard", () => {
  const kennel = (shortName: string) => ({
    id: shortName,
    shortName,
    fullName: `${shortName} Hash`,
    slug: shortName.toLowerCase(),
    region: "New York City, NY",
    country: "US",
  });

  it("serializes dates, carries co-hosts and leaves the JSON-LD-only fields out", () => {
    const run = {
      id: "e1",
      kennelId: "NYCH3",
      date: day(5),
      endDate: null,
      dateUtc: null,
      timezone: "America/New_York",
      startTime: "15:00",
      endTime: null,
      status: "CONFIRMED",
      isScheduleOnly: false,
      runNumber: 2000,
      title: "Trail",
      eventLabel: null,
      haresText: null,
      cost: null,
      locationName: "Park",
      locationStreet: "1 Main St",
      locationCity: "New York",
      latitude: 40.7,
      longitude: -74,
      kennel: kennel("NYCH3"),
      eventKennels: [{ kennel: kennel("BRH3") }],
      jointRuns: [{ jointEvent: { id: "j1", date: day(5), runNumber: 7, startTime: null, kennel: { shortName: "IH3" } } }],
    } as RegionRun;
    const card = toRegionRunCard(run);
    expect(card.date).toBe(day(5).toISOString());
    expect(card.coHosts).toEqual([kennel("BRH3")]);
    expect(card.jointRuns).toEqual([{ eventId: "j1", kennelName: "IH3", runNumber: 7, startTime: null }]);
    expect(card).not.toHaveProperty("eventKennels");
    expect(card).not.toHaveProperty("locationStreet");
    expect(card).not.toHaveProperty("latitude");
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
