import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { RawEventData } from "@/adapters/types";

vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    rawEvent: { findMany: vi.fn() },
    eventLink: { deleteMany: vi.fn() },
    kennel: { findUnique: vi.fn() },
  },
}));
vi.mock("./kennel-resolver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./kennel-resolver")>()),
  resolveKennelTag: vi.fn(async () => ({ kennelId: "k_h6", matched: true })),
}));
vi.mock("@/lib/geo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/geo")>()),
  geocodeVenue: vi.fn(async () => null),
  reverseGeocode: vi.fn(async () => null),
}));

import { prisma } from "@/lib/db";
import { rebuildDepartedListings } from "./departed-listings";

const FB = "src_fb";
const page = (id: string) => `https://www.facebook.com/events/${id}/`;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

const row = (date: string, title: string, sourceUrl: string, over: Partial<RawEventData> = {}): RawEventData => ({
  date, title, sourceUrl, kennelTags: ["h6"], startTime: "17:00", ...over,
});
const raw = (eventId: string, data: RawEventData, sourceId = FB, trustLevel = 8) => ({
  eventId, sourceId, rawData: data, scrapedAt: day("2026-11-25"),
  source: { trustLevel, type: sourceId === FB ? "FACEBOOK_HOSTED_EVENTS" : "STATIC_SCHEDULE" },
});
const stored = (id: string, date: string, title: string, over: Record<string, unknown> = {}) => ({
  id, kennelId: "k_h6", date: day(date), title, trustLevel: 8, isSeriesParent: false, parentEventId: null, ...over,
});

const moved = row("2026-12-18", "Ho Ho Hold My Beer", page("316"), { location: "Charnow Park" });
const weekly = row("2026-12-18", "H6 Weekly Run", "https://www.facebook.com/HollyweirdH6/", {
  startTime: "18:30", location: "Hollywood, FL",
});

async function run(listed: RawEventData[], events: unknown[], raws: unknown[]) {
  vi.mocked(prisma.event.findMany).mockResolvedValue(events as never);
  vi.mocked(prisma.rawEvent.findMany).mockResolvedValue(raws as never);
  return rebuildDepartedListings({
    sourceId: FB, sourceType: "FACEBOOK_HOSTED_EVENTS", trustLevel: 8, scrapedEvents: listed,
  });
}
const written = (id: string) =>
  vi.mocked(prisma.event.update).mock.calls.map(([a]) => a).find((a) => a.where.id === id)?.data;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: day("2026-12-14") });
  vi.mocked(prisma.event.count).mockResolvedValue(0);
  vi.mocked(prisma.kennel.findUnique).mockResolvedValue({
    kennelCode: "h6", shortName: "H6", fullName: "Hollyweird Hash House Harriers", region: "Miami, FL",
    country: "USA", latitude: null, longitude: null, regionRef: null, aliases: [],
  } as never);
});
afterEach(() => vi.useRealTimers());

describe("rebuildDepartedListings", () => {
  it("rebuilds a date the moved event left from the source that still lists it, and dissolves the weekend", async () => {
    const listed = [row("2026-12-19", "Ho Ho Hold My Beer", page("316")), row("2026-12-31", "NYE", page("743"))];
    const count = await run(
      listed,
      [stored("e18", "2026-12-18", "Ho Ho Hold My Beer", { isSeriesParent: true })],
      [raw("e18", weekly, "src_static", 3), raw("e18", moved)],
    );
    expect(count).toBe(1);
    expect(written("e18")).toMatchObject({
      title: "H6 Weekly Run", startTime: "18:30", locationName: "Hollywood, FL", trustLevel: 3,
      description: null, haresText: null, endDate: null,
    });
    expect(prisma.event.update).toHaveBeenCalledWith({ where: { id: "e18" }, data: { isSeriesParent: false } });
    expect(prisma.event.updateMany).toHaveBeenCalledWith({
      where: { parentEventId: "e18" }, data: { parentEventId: null },
    });
    expect(prisma.eventLink.deleteMany).toHaveBeenCalledWith({
      where: { eventId: "e18", sourceId: FB, url: { in: [page("316")] } },
    });
  });

  it("takes the other event still listed on that date when the one shown has gone", async () => {
    const hooters = row("2026-12-25", "HapPy Hour @ hOOters", page("157"), { hares: "Face Down" });
    const pizza = row("2026-12-25", "H6#?", page("551"), { location: "Pizza Salad", startTime: "18:00" });
    // The Hooters event now sits past the scrape window, so no row names it at all.
    const count = await run(
      [pizza],
      [stored("e25", "2026-12-25", "HapPy Hour @ hOOters")],
      [raw("e25", pizza), raw("e25", hooters), raw("e25", weekly, "src_static", 3)],
    );
    expect(count).toBe(1);
    expect(written("e25")).toMatchObject({
      title: "H6#?", startTime: "18:00", locationName: "Pizza Salad", haresText: null, trustLevel: 8,
    });
  });

  it("puts an event back when the source lists it on its old date again", async () => {
    // Merge skips the unchanged row, so nothing else would restore it.
    const count = await run(
      [moved],
      [stored("e18", "2026-12-18", "H6 Weekly Run", { trustLevel: 3 })],
      [raw("e18", weekly, "src_static", 3), raw("e18", moved)],
    );
    expect(count).toBe(1);
    expect(written("e18")).toMatchObject({ title: "Ho Ho Hold My Beer", trustLevel: 8 });
  });

  it.each([
    ["the event is still listed there", [moved], "Ho Ho Hold My Beer"],
    ["another source named the run", [row("2026-12-31", "NYE", page("743"))], "Bike Night"],
    ["the listing stops before that date", [row("2026-12-15", "NYE", page("743"))], "Ho Ho Hold My Beer"],
  ])("leaves the event alone when %s", async (_why, listed, title) => {
    const count = await run(
      listed,
      [stored("e18", "2026-12-18", title)],
      [raw("e18", weekly, "src_static", 3), raw("e18", moved)],
    );
    expect(count).toBe(0);
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it("leaves a sole-source event for reconcile to cancel", async () => {
    const count = await run(
      [row("2026-12-31", "NYE", page("743"))],
      [stored("e18", "2026-12-18", "Ho Ho Hold My Beer")],
      [raw("e18", moved)],
    );
    expect(count).toBe(0);
  });

  it("does nothing for sources whose URL can name different runs", async () => {
    const count = await rebuildDepartedListings({
      sourceId: "hc", sourceType: "HARRIER_CENTRAL", trustLevel: 8, scrapedEvents: [moved],
    });
    expect(count).toBe(0);
    expect(prisma.event.findMany).not.toHaveBeenCalled();
  });
});
