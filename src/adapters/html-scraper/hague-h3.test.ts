import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { collectHagueRuns, HagueH3Adapter, parseHagueRun, type HagueRun } from "./hague-h3";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const SOURCE_URL = "https://haguehash.nl/";
const source = { id: "src-hague", url: SOURCE_URL, type: "HTML_SCRAPER", scrapeDays: 365, config: {} } as unknown as Source;

/** A feed row as calendar.haguehash.nl publishes it (December 2026). */
function run(overrides: HagueRun = {}): HagueRun {
  return {
    day: "2026-12-27",
    time: "14:00",
    num: "2452",
    title: "Bye Bye 2026 Run",
    hare: "DownDown / MyLady",
    place: "Fonteynenburghlaan, Voorburg",
    map: "https://maps.app.goo.gl/abc123",
    notes: "",
    guest: false,
    draft: false,
    cancelled: false,
    deleted: false,
    id: "2026-12-27",
    ...overrides,
  };
}

const NEXT = run();
const FAR = run({ day: "2027-01-10", num: "2454", title: "", hare: "Paralympdick / KF Chick", place: "", map: "", id: "hare-2027-01-10" });
const LAST = run({ day: "2026-12-06", num: "2449", title: "Goodbye sinterklaas", place: "Dorpsstraat 1, Rijswijk, 👣 at the parking.", map: "", notes: "On after in the white horse", id: "2026-12-06" });
const DIVE = run({ day: "2027-01-01", time: "12:00", num: "", title: "New Year’s Dive Scheveningen", hare: "", place: "Scheveningen Beach", guest: true, id: "169fb2ee" });

function feed(overrides: Record<string, unknown> = {}) {
  return { schedule: [NEXT, FAR], upcoming: [NEXT], special: [DIVE], archive: [LAST], ...overrides };
}

function mockFeed(body: unknown, status = 200) {
  mockedSafeFetch.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe("parseHagueRun", () => {
  it("reads every field of a published run", () => {
    expect(parseHagueRun(run({ notes: "Bring a  torch" }), SOURCE_URL)).toEqual({
      date: "2026-12-27",
      kennelTags: ["hagueh3"],
      title: "Hague H3 #2452 — Bye Bye 2026 Run",
      runNumber: 2452,
      hares: "DownDown / MyLady",
      location: "Fonteynenburghlaan, Voorburg",
      locationUrl: "https://maps.app.goo.gl/abc123",
      description: "Bring a torch",
      startTime: "14:00",
      sourceUrl: SOURCE_URL,
    });
  });

  it("clears the venue and hares of a run whose details are to follow", () => {
    const event = parseHagueRun(run({ title: "", hare: "TBA", place: "", map: "" }), SOURCE_URL);
    expect(event).toMatchObject({ title: "Hague H3 #2452", hares: null, location: null });
    expect(event?.locationUrl).toBeUndefined();
  });

  it("strips emoji from the venue", () => {
    expect(parseHagueRun(LAST, SOURCE_URL)?.location).toBe("Dorpsstraat 1, Rijswijk, at the parking.");
  });

  it("keeps a special event of the kennel that has no run number", () => {
    expect(parseHagueRun(run({ num: "", title: "Hash Weekend" }), SOURCE_URL)?.title).toBe("Hague H3 — Hash Weekend");
  });

  it.each([
    ["a draft", { draft: true }],
    ["a deleted run", { deleted: true }],
    ["another club's event", { guest: true, num: "" }],
    ["an open slot", { num: "", title: "" }],
  ])("skips %s", (_, overrides) => {
    expect(parseHagueRun(run(overrides), SOURCE_URL)).toBeNull();
  });

  it("drops a time it can't read and throws on an unreadable day", () => {
    expect(parseHagueRun(run({ time: "afternoon" }), SOURCE_URL)?.startTime).toBeUndefined();
    expect(() => parseHagueRun(run({ day: "27 Dec" }), SOURCE_URL)).toThrow(/readable day/);
  });
});

describe("collectHagueRuns", () => {
  it("lists a run once, though the feed repeats it", () => {
    expect(collectHagueRuns(feed()).map((r) => r.id)).toEqual(["2026-12-27", "hare-2027-01-10", "169fb2ee", "2026-12-06"]);
  });

  it.each([null, "error page", { upcoming: [] }, { schedule: "none" }])("throws on %j", (body) => {
    expect(() => collectHagueRuns(body)).toThrow(/no schedule list/);
  });
});

describe("HagueH3Adapter.fetch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-27T08:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    mockedSafeFetch.mockReset();
  });

  it("returns the runs of the feed", async () => {
    mockFeed(feed());
    const result = await new HagueH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.runNumber])).toEqual([
      ["2026-12-27", 2452],
      ["2027-01-10", 2454],
      ["2026-12-06", 2449],
    ]);
    expect(mockedSafeFetch.mock.calls[0][0]).toBe("https://calendar.haguehash.nl/public-runs.json");
  });

  it("honours the days option", async () => {
    mockFeed(feed());
    const result = await new HagueH3Adapter().fetch(source, { days: 7 });
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-27"]);
  });

  it("reports a cancelled run instead of listing it", async () => {
    mockFeed(feed({ schedule: [run({ cancelled: true }), FAR], upcoming: [] }));
    const result = await new HagueH3Adapter().fetch(source, { days: 365 });
    expect(result.events.map((e) => e.runNumber)).toEqual([2454, 2449]);
    expect(result.cancelledRuns).toEqual([
      expect.objectContaining({ date: "2026-12-27", runNumber: 2452, kennelTags: ["hagueh3"] }),
    ]);
    expect(result.cancelledRuns?.[0].sourceUrl).toBeUndefined();
  });

  it("reports an error when nothing is coming up", async () => {
    mockFeed(feed({ schedule: [], upcoming: [], special: [] }));
    const result = await new HagueH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual([expect.stringContaining("no upcoming run")]);
  });

  it("reports one bad row and keeps the rest", async () => {
    mockFeed(feed({ schedule: [NEXT, run({ day: "soon", id: "bad" })] }));
    const result = await new HagueH3Adapter().fetch(source, { days: 365 });
    expect(result.events).toHaveLength(2);
    expect(result.errorDetails?.parse).toHaveLength(1);
  });

  it.each([
    ["an HTTP error", () => mockFeed({}, 503)],
    ["a malformed body", () => mockFeed({ status: "ok" })],
    ["a network failure", () => mockedSafeFetch.mockRejectedValue(new TypeError("fetch failed"))],
  ])("fails loud on %s", async (_, arrange) => {
    arrange();
    const result = await new HagueH3Adapter().fetch(source, { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toMatch(/run feed failed/);
  });
});
