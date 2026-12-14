import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { RawEventData } from "@/adapters/types";

vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findMany: vi.fn(), update: vi.fn() },
    rawEvent: { findMany: vi.fn() },
    eventLink: { deleteMany: vi.fn() },
    kennel: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("./kennel-resolver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./kennel-resolver")>()),
  resolveKennelTag: vi.fn(async () => ({ kennelId: "k_h6", matched: true })),
}));
vi.mock("./series-release", () => ({ releaseLinkedSeries: vi.fn(async () => true) }));
vi.mock("@/lib/geo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/geo")>()),
  geocodeVenue: vi.fn(async () => null),
  reverseGeocode: vi.fn(async () => null),
}));

import { prisma } from "@/lib/db";
import { releaseLinkedSeries } from "./series-release";
import { rebuildDepartedListings, type DepartedListingsArgs } from "./departed-listings";

const FB = "src_fb";
const page = (id: string) => `https://www.facebook.com/events/${id}/`;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
const row = (date: string, title: string, sourceUrl: string, over: Partial<RawEventData> = {}): RawEventData => ({
  date, title, sourceUrl, kennelTags: ["h6"], startTime: "17:00", ...over,
});

const moved = row("2026-12-18", "Ho Ho Hold My Beer", page("316"), { location: "Charnow Park" });
const movedTo = row("2026-12-19", "Ho Ho Hold My Beer", page("316"));
const weekly = row("2026-12-18", "H6 Weekly Run", "https://www.facebook.com/HollyweirdH6/", {
  startTime: "18:30", location: "Hollywood, FL", description: "Weekly Friday evening trail.",
});
const staticRaw = (data: RawEventData, trustLevel = 3) => ({
  sourceId: "src_static", rawData: data, source: { trustLevel, type: "STATIC_SCHEDULE" },
});

interface Setup {
  own?: RawEventData[];
  others?: ReturnType<typeof staticRaw>[];
  siblingPages?: string[];
  event?: Record<string, unknown>;
}
function given({ own = [moved], others = [staticRaw(weekly)], siblingPages = [], event = {} }: Setup = {}) {
  vi.mocked(prisma.event.findMany).mockResolvedValue([{
    id: "e18", kennelId: "k_h6", date: day("2026-12-18"), title: "Ho Ho Hold My Beer", trustLevel: 8,
    isSeriesParent: false, parentEventId: null, locationName: "Charnow Park", latitude: 26, longitude: -80,
    rawEvents: own.map((rawData) => ({ rawData })), ...event,
  }] as never);
  vi.mocked(prisma.rawEvent.findMany).mockImplementation((async ({ where }: { where: { sourceId: unknown } }) =>
    where.sourceId === FB ? siblingPages.map((id) => ({ rawData: { sourceUrl: id } })) : others) as never);
}
const run = (scrapedEvents: RawEventData[], over: Partial<DepartedListingsArgs> = {}) =>
  rebuildDepartedListings({
    sourceId: FB, sourceType: "FACEBOOK_HOSTED_EVENTS", trustLevel: 8, scrapedEvents, ...over,
  });
const written = () => vi.mocked(prisma.event.update).mock.calls[0]?.[0].data;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: day("2026-12-14") });
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: typeof prisma) => unknown) => fn(prisma)) as never);
  vi.mocked(releaseLinkedSeries).mockResolvedValue(true);
  vi.mocked(prisma.kennel.findUnique).mockResolvedValue({
    kennelCode: "h6", shortName: "H6", fullName: "Hollyweird Hash House Harriers", region: "Miami, FL",
    country: "USA", latitude: null, longitude: null, regionRef: null, aliases: [],
  } as never);
});
afterEach(() => vi.useRealTimers());

describe("rebuildDepartedListings", () => {
  it("rebuilds a date the event moved off, and takes apart the weekend built on it", async () => {
    given({ event: { isSeriesParent: true } });
    expect(await run([movedTo])).toBe(1);
    expect(written()).toMatchObject({
      title: "H6 Weekly Run", startTime: "18:30", locationName: "Hollywood, FL", trustLevel: 3,
      haresText: null, endDate: null,
    });
    expect(releaseLinkedSeries).toHaveBeenCalledWith(prisma, "e18");
    expect(prisma.eventLink.deleteMany).toHaveBeenCalledWith({
      where: { eventId: "e18", sourceId: FB, url: { in: [page("316")] } },
    });
  });

  it("takes the other event on that date when the move goes past the scrape window", async () => {
    const pizza = row("2026-12-18", "H6#?", page("551"), { location: "Pizza Salad", startTime: "18:00" });
    given({ own: [pizza, moved] });
    const listedOutsideWindow = [{ date: "2027-03-19", sourceUrl: page("316") }];
    expect(await run([pizza], { listedOutsideWindow })).toBe(1);
    expect(written()).toMatchObject({
      title: "H6#?", startTime: "18:00", locationName: "Pizza Salad", trustLevel: 8,
      // The placeholder still fills what the event page doesn't say.
      description: "Weekly Friday evening trail.",
    });
  });

  it("keeps a hand-set pin when the venue is the same", async () => {
    given({ others: [staticRaw({ ...weekly, location: "Charnow Park" })] });
    await run([movedTo]);
    expect(written()).toMatchObject({ locationName: "Charnow Park", latitude: 26, longitude: -80 });
  });

  it("puts an event back when the source lists it on its old date again", async () => {
    // Merge skips the unchanged row, so nothing else would restore it.
    given({ event: { title: "H6 Weekly Run", trustLevel: 3 } });
    expect(await run([moved])).toBe(1);
    expect(written()).toMatchObject({ title: "Ho Ho Hold My Beer", trustLevel: 8 });
  });

  it("does not take a row another event on that date holds", async () => {
    const other = row("2026-12-18", "Cancelled Crawl", page("999"));
    given({ siblingPages: [page("999")] });
    await run([movedTo, other]);
    expect(written()).toMatchObject({ title: "H6 Weekly Run" });
  });

  it.each([
    ["the page is still listed there", [moved], {}],
    ["the page is only missing, which a partial listing also does", [row("2026-12-31", "NYE", page("743"))], {}],
    ["another source named the run", [movedTo], { title: "Bike Night" }],
    ["a row on the date carries the same title", [movedTo, row("2026-12-18", "Ho Ho Hold My Beer", page("999"))], {}],
  ])("leaves the event alone when %s", async (_why, listed, event) => {
    given({ event });
    expect(await run(listed)).toBe(0);
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it("leaves a series a source states as it is", async () => {
    given({ event: { parentEventId: "e17" } });
    vi.mocked(releaseLinkedSeries).mockResolvedValue(false);
    expect(await run([movedTo])).toBe(0);
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it("asks only for events this source may rewrite", async () => {
    given();
    await run([movedTo]);
    expect(vi.mocked(prisma.event.findMany).mock.calls[0][0]!.where).toMatchObject({
      trustLevel: { lte: 8 }, adminCancelledAt: null, isManualEntry: false, status: "CONFIRMED",
    });
  });

  it("leaves a sole-source event for reconcile to cancel", async () => {
    given({ others: [] });
    expect(await run([movedTo])).toBe(0);
  });

  it("does nothing for sources whose URL can name different runs", async () => {
    expect(await run([movedTo], { sourceType: "HARRIER_CENTRAL" })).toBe(0);
    expect(prisma.event.findMany).not.toHaveBeenCalled();
  });
});
