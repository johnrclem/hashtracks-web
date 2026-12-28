import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { RawEventData } from "@/adapters/types";

vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findMany: vi.fn(), updateMany: vi.fn() },
    kennel: { findUnique: vi.fn() },
  },
}));
vi.mock("@/lib/geo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/geo")>()),
  geocodeVenue: vi.fn(async () => null),
  reverseGeocode: vi.fn(async () => null),
}));

import { prisma } from "@/lib/db";
import { settleEmptiedEntries } from "./emptied-entries";

const GCAL = "src_gcal";
const ENTRY_URL = "https://www.google.com/calendar/event?eid=dim-sep21";
const DATE = "2026-09-21";
const MESA = "Sunset Mesa Open Space, 5683 Bridlespur Ridge Pl, Colorado Springs, CO 80918, USA";

// The Colorado Springs calendar's 21 September entry, before and after it was emptied (#3616).
const full: RawEventData = {
  date: DATE, kennelTags: ["dim-h3"], sourceUrl: ENTRY_URL, title: "DIM #400 - LIttle Pricks Are OK Too\nTrail",
  runNumber: 400, location: MESA, description: "When: Monday 7/13/26 @ 6:00 PM.", startTime: "18:00", cost: "$5",
};
const blank: RawEventData = {
  date: DATE, kennelTags: ["dim-h3"], sourceUrl: ENTRY_URL, title: "DIM #", startTime: "18:00",
};
const raw = (rawData: RawEventData, sourceId = GCAL) => ({ sourceId, rawData });

const stored = {
  id: "e1", updatedAt: new Date("2026-08-01T00:00:00Z"), date: new Date(`${DATE}T12:00:00Z`), kennelId: "k_dim", title: "DIM", runNumber: 400,
  description: full.description, haresText: null, locationName: MESA, locationStreet: "5683 Bridlespur Ridge Pl",
  locationCity: "Colorado Springs, CO", locationAddress: "https://maps.example/x", latitude: 38.9, longitude: -104.8,
  cost: "$5", eventLabel: null, trailType: null, trailLengthText: null, trailLengthMinMiles: null,
  trailLengthMaxMiles: null, difficulty: null, dogFriendly: null, prelube: null, onAfter: null,
};
function given(rawEvents: ReturnType<typeof raw>[], over: Record<string, unknown> = {}) {
  vi.mocked(prisma.event.findMany).mockResolvedValue([{ ...stored, ...over, rawEvents }] as never);
}
const run = (scrapedEvents: RawEventData[], sourceType = "GOOGLE_CALENDAR") =>
  settleEmptiedEntries({ sourceId: GCAL, sourceType: sourceType as never, trustLevel: 7, scrapedEvents });
const written = () => vi.mocked(prisma.event.updateMany).mock.calls[0]?.[0].data;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-08-02T02:00:00Z") });
  vi.mocked(prisma.event.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(prisma.kennel.findUnique).mockResolvedValue({
    kennelCode: "dim-h3", shortName: "DIM", fullName: "DIM Hash House Harriers", region: "Colorado Springs, CO",
    country: "USA", latitude: null, longitude: null, regionRef: null, aliases: [],
  } as never);
});
afterEach(() => vi.useRealTimers());

describe("settleEmptiedEntries: an entry that was emptied", () => {
  it("clears the run number, description, cost and whole venue the entry used to state", async () => {
    given([raw(full), raw(blank)]);
    expect(await run([blank])).toEqual({ cleared: 1, restored: 0 });
    // Only if nothing else wrote to the event since it was read.
    expect(vi.mocked(prisma.event.updateMany).mock.calls[0][0].where)
      .toEqual({ id: "e1", updatedAt: stored.updatedAt, adminCancelledAt: null });
    expect(written()).toEqual({
      runNumber: null, description: null, cost: null, locationName: null, locationStreet: null,
      locationCity: null, locationAddress: null, latitude: null, longitude: null,
    });
  });

  it("replaces a title only the old entry stated", async () => {
    const themed = { ...full, title: "Little Pricks" };
    given([raw(themed), raw(blank)], { title: "Little Pricks" });
    await run([blank]);
    expect(written()).toMatchObject({ title: "DIM" });
  });

  it("leaves an old title alone on an event that shows no run", async () => {
    const nothing = { runNumber: null, description: null, locationName: null, cost: null };
    given([raw({ ...blank, title: "DIM fun" }), raw(blank)], { ...nothing, title: "DIM fun" });
    expect(await run([blank])).toEqual({ cleared: 0, restored: 0 });
  });

  it("keeps what another source states, and clears the rest", async () => {
    const sheet: RawEventData = { date: DATE, kennelTags: ["dim-h3"], location: "The pub", runNumber: 400 };
    given([raw(full), raw(blank), raw(sheet, "src_sheet")]);
    await run([blank]);
    expect(written()).toEqual({ description: null, cost: null });
  });

  it("keeps the venue when another source gives only its coordinates", async () => {
    given([raw(full), raw(blank), raw({ date: DATE, kennelTags: ["dim-h3"], latitude: 38.9, longitude: -104.8 }, "src_x")]);
    await run([blank]);
    expect(written()).toEqual({ runNumber: null, description: null, cost: null });
  });

  it("keeps details another entry of the same calendar states that day", async () => {
    given([raw({ ...full, sourceUrl: `${ENTRY_URL}-other` }), raw(blank)]);
    expect(await run([blank])).toEqual({ cleared: 0, restored: 0 });
    expect(prisma.event.updateMany).not.toHaveBeenCalled();
  });

  it("keeps a value no row states, such as a correction made by hand", async () => {
    given([raw({ ...full, runNumber: undefined }), raw(blank)]);
    await run([blank]);
    expect(written()).not.toHaveProperty("runNumber");
  });

  it("leaves the event alone when the entry is missing, moved or listed twice", async () => {
    for (const rows of [[], [{ ...blank, date: "2026-09-28" }], [blank, { ...blank }]]) {
      given([raw(full), raw(blank)]);
      expect((await run(rows)).cleared).toBe(0);
    }
  });

  it("reads upcoming, single, untouched events only, and never a more trusted source's", async () => {
    given([]);
    await run([blank]);
    expect(vi.mocked(prisma.event.findMany).mock.calls[0][0]?.where).toMatchObject({
      date: { gte: new Date() }, status: "CONFIRMED", isManualEntry: false, adminCancelledAt: null,
      isSeriesParent: false, parentEventId: null, trustLevel: { lte: 7 }, rawEvents: { some: { sourceId: GCAL } },
    });
  });

  it("does nothing for other source types", async () => {
    expect(await run([blank], "ICAL_FEED")).toEqual({ cleared: 0, restored: 0 });
    expect(prisma.event.findMany).not.toHaveBeenCalled();
  });

  it("clears nothing when much of the calendar looks emptied at once", async () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({ ...blank, sourceUrl: `${ENTRY_URL}-${i}` }));
    vi.mocked(prisma.event.findMany).mockResolvedValue(entries.map((entry, i) => ({
      ...stored, id: `e${i}`, rawEvents: [raw({ ...full, sourceUrl: entry.sourceUrl }), raw(entry)],
    })) as never);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await run(entries)).toEqual({ cleared: 0, restored: 0 });
    expect(prisma.event.updateMany).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });
});

describe("settleEmptiedEntries: an entry that dropped one detail", () => {
  // Keep Austin Weird #659: the hares and the price went, the run stayed (#4110).
  const haredUrl = `${ENTRY_URL}-hared`;
  const hared: RawEventData = {
    ...full, sourceUrl: haredUrl, hares: "Spitting Image", description: "Hares: Spitting Image\nBring a lamp.", cost: "$5",
  };
  const unhared: RawEventData = { ...hared, hares: undefined, cost: undefined, description: "Bring a lamp." };
  const shows = { haresText: "Spitting Image", description: "Bring a lamp.", cost: "$5" };

  it("clears only what the entry no longer says", async () => {
    given([raw(hared), raw(unhared)], shows);
    expect(await run([unhared])).toEqual({ cleared: 1, restored: 0 });
    expect(written()).toEqual({ haresText: null, cost: null });
  });

  it("clears an old venue and text once the slot has another run number", async () => {
    const next = { ...blank, title: "DIM #401", runNumber: 401 };
    given([raw(full), raw(next)], { runNumber: 401 });
    await run([next]);
    expect(written()).toMatchObject({ locationName: null, latitude: null, description: null, cost: null });
    expect(written()).not.toHaveProperty("runNumber");
    expect(written()).not.toHaveProperty("title");
  });

  it("keeps a detail that is still written in the entry's text", async () => {
    const missed = { ...unhared, description: "Your hares tonight: SPITTING  image, $5" };
    given([raw(hared), raw(missed)], { ...shows, description: missed.description });
    expect(await run([missed])).toEqual({ cleared: 0, restored: 0 });
  });

  it("keeps the hares while the entry still names one of them", async () => {
    const joined = { ...unhared, hares: "Foo Fighter, Bar Fly" };
    const reworded = { ...unhared, description: "Your hares are Foo Fighter and Bar Fly." };
    given([raw(joined), raw(reworded)], { ...shows, haresText: "Foo Fighter, Bar Fly", cost: null });
    expect((await run([reworded])).cleared).toBe(0);
  });

  it("keeps a yes or no about dogs while the entry still writes about them", async () => {
    const dogs = { ...unhared, dogFriendly: true };
    given([raw(dogs), raw(unhared)], { ...shows, haresText: null, cost: null, dogFriendly: true });
    expect((await run([unhared])).cleared).toBe(1);
    const reworded = { ...unhared, description: "Bring a lamp and your dog." };
    given([raw(dogs), raw(reworded)], { ...shows, haresText: null, cost: null, dogFriendly: true });
    expect((await run([reworded])).cleared).toBe(0);
  });

  it("keeps a detail another source gives, or that no version of the entry stated", async () => {
    given([raw(hared), raw(unhared), raw({ date: DATE, kennelTags: ["dim-h3"], hares: "Spitting Image" }, "src_sheet")], {
      ...shows, cost: "$7",
    });
    expect(await run([unhared])).toEqual({ cleared: 0, restored: 0 });
  });

  it("writes nothing the second time", async () => {
    given([raw(hared), raw(unhared)], { ...shows, haresText: null, cost: null });
    expect(await run([unhared])).toEqual({ cleared: 0, restored: 0 });
    expect(prisma.event.updateMany).not.toHaveBeenCalled();
  });

  it("puts the detail back when the entry has it again", async () => {
    given([raw(hared), raw(unhared)], { ...shows, description: hared.description, haresText: null, cost: null });
    expect(await run([hared])).toEqual({ cleared: 0, restored: 1 });
    expect(written()).toEqual({ haresText: "Spitting Image", cost: "$5" });
  });
});

describe("settleEmptiedEntries: an entry that was filled in again", () => {
  const emptied = {
    runNumber: null, description: null, locationName: null, locationCity: null, locationAddress: null,
    latitude: null, longitude: null, cost: null,
  };

  // Merge skips the row: its fingerprint is the one stored before the entry was emptied.
  it("puts the details back", async () => {
    given([raw(full), raw(blank)], emptied);
    expect(await run([full])).toEqual({ cleared: 0, restored: 1 });
    expect(written()).toMatchObject({
      title: "DIM #400 - LIttle Pricks Are OK Too\nTrail",
      runNumber: 400, description: full.description, locationName: MESA, cost: "$5",
    });
  });

  it("fills gaps only, so another source's cost stays", async () => {
    given([raw(full), raw(blank)], { ...emptied, cost: "$7", trailType: "A to B" });
    await run([full]);
    expect(written()).toMatchObject({ runNumber: 400 });
    expect(written()).not.toHaveProperty("cost");
    expect(written()).not.toHaveProperty("trailType");
  });

  it("keeps a title the blank entry didn't give", async () => {
    given([raw(full), raw(blank)], { ...emptied, title: "Red Dress Run" });
    await run([full]);
    expect(written()).toMatchObject({ runNumber: 400 });
    expect(written()).not.toHaveProperty("title");
  });

  it("leaves an event alone whose entry was never blank", async () => {
    given([raw(full)], emptied);
    expect((await run([full])).restored).toBe(0);
  });

  it("puts them back beside a detail another source gave", async () => {
    given([raw(full), raw(blank)], { ...emptied, haresText: "GTA" });
    expect((await run([full])).restored).toBe(1);
    expect(written()).toMatchObject({ runNumber: 400, locationName: MESA });
    expect(written()).not.toHaveProperty("haresText");
  });
});
