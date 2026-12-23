import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import {
  parseNotes,
  parseJsonRun,
  HagueH3Adapter,
} from "./hague-h3";

vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const SOURCE_URL =
  "https://haguehash-runs.jeffrey-r-evers.chatgpt.site/public-runs.json";

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-hague",
    name: "The Hague H3 Website",
    url: SOURCE_URL,
    type: "HTML_SCRAPER",
    trustLevel: 7,
    scrapeFreq: "daily",
    scrapeDays: 365,
    config: {},
    isActive: true,
    lastScrapeAt: null,
    lastScrapeStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastStructureHash: null,
    ...overrides,
  } as Source;
}

describe("parseNotes", () => {
  it("extracts on-after, cost, and description", () => {
    const notes =
      "The On On is at our place Den Burghstraat 9\nCost: non-members EUR 7.00\nInquiries? Contact: test@test.com";
    const result = parseNotes(notes);
    expect(result.onAfter).toBe("our place Den Burghstraat 9");
    expect(result.cost).toBe("non-members EUR 7.00");
    expect(result.description).toBeUndefined();
  });

  it("handles On After variant", () => {
    const notes = "On After at The White Horse pub\nBring warm clothes";
    const result = parseNotes(notes);
    expect(result.onAfter).toBe("The White Horse pub");
    expect(result.description).toBe("Bring warm clothes");
  });

  it("handles On Inn variant", () => {
    const notes = "On Inn is at The White Horse";
    const result = parseNotes(notes);
    expect(result.onAfter).toBe("The White Horse");
  });

  it("returns empty for undefined/empty notes", () => {
    expect(parseNotes(undefined)).toEqual({});
    expect(parseNotes("")).toEqual({});
    expect(parseNotes("  ")).toEqual({});
  });

  it("preserves lines that are not labeled", () => {
    const notes = "Bring a torch!\nWear red";
    const result = parseNotes(notes);
    expect(result.description).toBe("Bring a torch!\nWear red");
    expect(result.onAfter).toBeUndefined();
    expect(result.cost).toBeUndefined();
  });
});

describe("parseJsonRun", () => {
  it("parses a complete run", () => {
    const run = {
      day: "2026-12-27",
      time: "14:00",
      num: "2452",
      title: "Bye Bye 2026 Run",
      hare: "DownDown/MyLady",
      place: "Fonteynenburghlaan, Voorburg",
      map: "https://maps.app.goo.gl/8oQy1PXMPv6wD3Di6",
      notes:
        "The On On is at our place Den Burghstraat 9\nCost: non-members EUR 7.00",
      archived: false,
      deleted: false,
      id: "2026-12-27",
    };
    const event = parseJsonRun(run, SOURCE_URL);
    expect(event).not.toBeNull();
    expect(event!.date).toBe("2026-12-27");
    expect(event!.startTime).toBe("14:00");
    expect(event!.runNumber).toBe(2452);
    expect(event!.title).toBe("Hague H3 #2452 — Bye Bye 2026 Run");
    expect(event!.hares).toBe("DownDown/MyLady");
    expect(event!.location).toBe("Fonteynenburghlaan, Voorburg");
    expect(event!.locationUrl).toBe(
      "https://maps.app.goo.gl/8oQy1PXMPv6wD3Di6",
    );
    expect(event!.onAfter).toBe("our place Den Burghstraat 9");
    expect(event!.cost).toBe("non-members EUR 7.00");
    expect(event!.kennelTags[0]).toBe("hagueh3");
  });

  it("skips deleted runs", () => {
    const run = { day: "2026-12-27", deleted: true, num: "2452" };
    expect(parseJsonRun(run, SOURCE_URL)).toBeNull();
  });

  it("skips runs without a valid date", () => {
    expect(parseJsonRun({ num: "2452" }, SOURCE_URL)).toBeNull();
    expect(parseJsonRun({ day: "invalid" }, SOURCE_URL)).toBeNull();
  });

  it("handles missing optional fields", () => {
    const run = { day: "2026-12-27" };
    const event = parseJsonRun(run, SOURCE_URL);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Hague H3");
    expect(event!.runNumber).toBeUndefined();
    expect(event!.hares).toBeUndefined();
    expect(event!.location).toBeUndefined();
    expect(event!.startTime).toBeUndefined();
  });

  it("builds title with run number only", () => {
    const run = { day: "2026-12-27", num: "2452" };
    const event = parseJsonRun(run, SOURCE_URL);
    expect(event!.title).toBe("Hague H3 #2452");
  });

  it("builds title with event name only", () => {
    const run = { day: "2026-12-27", title: "Special Event" };
    const event = parseJsonRun(run, SOURCE_URL);
    expect(event!.title).toBe("Hague H3 — Special Event");
  });

  it("validates time format", () => {
    expect(parseJsonRun({ day: "2026-12-27", time: "14:00" }, SOURCE_URL)!.startTime).toBe("14:00");
    expect(parseJsonRun({ day: "2026-12-27", time: "9:30" }, SOURCE_URL)!.startTime).toBe("09:30");
    expect(parseJsonRun({ day: "2026-12-27", time: "invalid" }, SOURCE_URL)!.startTime).toBeUndefined();
    expect(parseJsonRun({ day: "2026-12-27", time: "" }, SOURCE_URL)!.startTime).toBeUndefined();
  });

  it("handles archive runs the same as upcoming", () => {
    const run = {
      day: "2026-12-06",
      num: "2249",
      title: "goodbye sinterklaas",
      hare: "Biggus dickus and Packer Shaker",
      place: "Steenlaan 25, 2282 BA Oud Rijswijk",
      archived: true,
      deleted: false,
    };
    const event = parseJsonRun(run, SOURCE_URL);
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(2249);
    expect(event!.hares).toBe("Biggus dickus and Packer Shaker");
  });
});

describe("HagueH3Adapter", () => {
  const adapter = new HagueH3Adapter();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fetches and parses events from JSON feed", async () => {
    const feed = {
      upcoming: [
        {
          day: "2027-01-03",
          time: "15:00",
          num: "2453",
          title: "Happy New Year Run",
          hare: "LayHer & FaD",
          place: "Train Station Weesp",
          map: "https://maps.app.goo.gl/xyz",
          notes: "Cost: non-members EUR 7.00",
          archived: false,
          deleted: false,
          id: "2027-01-03",
        },
      ],
      archive: [
        {
          day: "2026-12-27",
          time: "14:00",
          num: "2452",
          title: "Bye Bye 2026 Run",
          hare: "DownDown/MyLady",
          place: "Fonteynenburghlaan, Voorburg",
          archived: true,
          deleted: false,
          id: "2026-12-27",
        },
      ],
    };

    mockedSafeFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve(feed),
      headers: new Headers({ "content-type": "application/json" }),
    } as unknown as Response);

    const result = await adapter.fetch(makeSource(), { days: 365 });
    expect(result.errors).toHaveLength(0);
    expect(result.events.length).toBe(2);

    const upcoming = result.events.find((e) => e.runNumber === 2453);
    expect(upcoming).toBeDefined();
    expect(upcoming!.date).toBe("2027-01-03");
    expect(upcoming!.startTime).toBe("15:00");
    expect(upcoming!.hares).toBe("LayHer & FaD");
    expect(upcoming!.cost).toBe("non-members EUR 7.00");

    const archived = result.events.find((e) => e.runNumber === 2452);
    expect(archived).toBeDefined();
    expect(archived!.date).toBe("2026-12-27");
  });

  it("filters deleted events", async () => {
    const feed = {
      upcoming: [
        { day: "2027-01-03", num: "2453", deleted: false },
        { day: "2027-01-10", num: "2454", deleted: true },
      ],
      archive: [],
    };

    mockedSafeFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve(feed),
      headers: new Headers(),
    } as unknown as Response);

    const result = await adapter.fetch(makeSource(), { days: 365 });
    expect(result.events).toHaveLength(1);
    expect(result.events[0].runNumber).toBe(2453);
  });

  it("handles fetch failure gracefully", async () => {
    mockedSafeFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      headers: new Headers(),
    } as Response);

    const result = await adapter.fetch(makeSource());
    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("handles invalid JSON response", async () => {
    mockedSafeFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.reject(new Error("Unexpected token")),
      headers: new Headers(),
    } as unknown as Response);

    const result = await adapter.fetch(makeSource());
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("JSON parse error");
  });

  it("handles response with wrong shape", async () => {
    mockedSafeFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve({ data: "wrong shape" }),
      headers: new Headers(),
    } as unknown as Response);

    const result = await adapter.fetch(makeSource());
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("not a valid");
  });

  it("reports diagnostic context", async () => {
    const feed = {
      upcoming: [
        { day: "2027-01-03", num: "2453", deleted: false },
      ],
      archive: [
        { day: "2026-12-27", num: "2452", deleted: false },
      ],
    };

    mockedSafeFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve(feed),
      headers: new Headers(),
    } as unknown as Response);

    const result = await adapter.fetch(makeSource(), { days: 365 });
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.upcomingCount).toBe(1);
    expect(result.diagnosticContext!.archiveCount).toBe(1);
  });
});
