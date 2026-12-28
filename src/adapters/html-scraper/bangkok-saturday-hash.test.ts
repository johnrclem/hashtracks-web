import type { Source } from "@/generated/prisma/client";
import { BangkokSaturdayHashAdapter, parseBsshRun, type BsshRun } from "./bangkok-saturday-hash";

vi.mock("../safe-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../safe-fetch")>()),
  safeFetch: vi.fn(),
}));
import { safeFetch } from "../safe-fetch";

/** Rows from the live https://bangkoksaturdayhash.com/api/get_runs.php (2026-12-12/18), unused fields dropped. */
const RUN_28: BsshRun = {
  id: "e3e12adf87d30f", run_number: "28", date: "2026-11-28", location_name: "Khlong Ta Phoem Pier",
  maps_link: "https://maps.app.goo.gl/GMFgNZoeTz1eszfNA", description: "", meet_time: "13:45:00",
};
const RUN_29: BsshRun = {
  id: "9f219a338d6635", run_number: "29", date: "2026-12-12",
  location_name: "Sam Yot MRT (meet) - Motu Bangkok (finish)", maps_link: "", description: "", meet_time: "14:45:00",
};
const RUN_31: BsshRun = {
  id: "2f1d5e512a0c", run_number: "31", date: "2027-02-27", location_name: "Coming soon",
  maps_link: "", description: "", meet_time: "13:45:00",
};
const RUN_23: BsshRun = {
  id: "594c82c26e588b", run_number: "23", date: "2026-05-31", location_name: "Pattaya",
  maps_link: "", description: "Outstation Hangover Run", meet_time: "13:45:00",
};
const RUN_10: BsshRun = {
  id: "c506d82d5aee7c", run_number: "10", date: "2025-05-31", location_name: "Ko Samet",
  maps_link: "https://maps.app.goo.gl/3zAPWzGuRcwkAnPp6", description: null, meet_time: null,
};

const eventOf = (row: BsshRun) => {
  const outcome = parseBsshRun(row);
  if (!("event" in outcome)) throw new Error(`expected an event, got ${outcome.error}`);
  return outcome.event;
};

describe("parseBsshRun", () => {
  it("puts the run site in the description and a labelled link, never in location", () => {
    expect(eventOf(RUN_28)).toEqual({
      date: "2026-11-28",
      kennelTags: ["bssh3"],
      runNumber: 28,
      description: "Run location: Khlong Ta Phoem Pier",
      startTime: "13:45",
      sourceUrl: "https://bangkoksaturdayhash.com/events",
      externalLinks: [
        { url: "https://maps.app.goo.gl/GMFgNZoeTz1eszfNA", label: "Run location: Khlong Ta Phoem Pier" },
      ],
    });
  });

  it("keeps the site but adds no link when there is no map pin", () => {
    const event = eventOf(RUN_29);
    expect(event.description).toBe("Run location: Sam Yot MRT (meet) - Motu Bangkok (finish)");
    expect(event.startTime).toBe("14:45");
    expect(event.externalLinks).toBeUndefined();
  });

  it("drops placeholder sites", () => {
    const event = eventOf(RUN_31);
    expect(event.description).toBeUndefined();
    expect(event.externalLinks).toBeUndefined();
    expect(eventOf({ ...RUN_31, location_name: "Announced in December" }).description).toBeUndefined();
  });

  it("drops the default time on an outstation run and keeps its note", () => {
    const event = eventOf(RUN_23);
    expect(event.startTime).toBeUndefined();
    expect(event.description).toBe("Run location: Pattaya\nOutstation Hangover Run");
  });

  it("handles null time and description", () => {
    const event = eventOf(RUN_10);
    expect(event.runNumber).toBe(10);
    expect(event.startTime).toBeUndefined();
    expect(event.description).toBe("Run location: Ko Samet");
  });

  it("reads the price into cost as baht (#3921)", () => {
    // Live rows: #30 (2027-01-30) "500.00", #27 (2026-10-31) "400.00".
    expect(eventOf({ ...RUN_31, price: "500.00" }).cost).toBe("500 THB");
    expect(eventOf({ ...RUN_28, price: "400.00" }).cost).toBe("400 THB");
    expect(eventOf({ ...RUN_28, price: "450.50" }).cost).toBe("450.50 THB");
  });

  it("emits no cost, and never a clearing null, for a blank, zero or unreadable price", () => {
    for (const price of [undefined, null, "", "0.00", "TBA"]) {
      const event = eventOf({ ...RUN_28, price });
      expect(event.cost).toBeUndefined();
    }
  });

  it("rejects a bad date or run number", () => {
    expect(parseBsshRun({ ...RUN_28, date: "28 Nov 2026" })).toEqual({ error: expect.stringMatching(/bad date/) });
    expect(parseBsshRun({ ...RUN_28, run_number: null })).toEqual({ error: expect.stringMatching(/bad run_number/) });
  });
});

describe("BangkokSaturdayHashAdapter.fetch", () => {
  const source = { id: "src", url: "https://bangkoksaturdayhash.com/api/get_runs.php" } as Source;
  const respond = (body: unknown, status = 200) =>
    vi.mocked(safeFetch).mockResolvedValueOnce(new Response(JSON.stringify(body), { status }) as never);
  const run = () => new BangkokSaturdayHashAdapter().fetch(source);
  const ALL = [RUN_31, RUN_29, RUN_28, RUN_23, RUN_10];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T00:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("emits the runs inside the window", async () => {
    respond({ items: ALL, totalItems: ALL.length });
    const result = await run();
    expect(result.errors).toEqual([]);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: null });
    // RUN_10 (2025-05-31) is outside the default 365 days.
    expect(result.events.map((e) => e.runNumber)).toEqual([31, 29, 28, 23]);
  });

  it("fails loud on an empty or malformed payload", async () => {
    respond({ items: [], totalItems: 0 });
    expect((await run()).errors[0]).toMatch(/unexpected payload/);
    respond([RUN_28]);
    expect((await run()).errors[0]).toMatch(/unexpected payload/);
    respond({}, 500);
    const failed = await run();
    expect(failed.events).toEqual([]);
    expect(failed.errors[0]).toMatch(/HTTP 500/);
  });

  it("reports a truncated feed", async () => {
    respond({ items: [RUN_28], totalItems: 36 });
    const result = await run();
    expect(result.pagination?.kennelPagesStopReason).toBe("feed truncated: 1 of 36 runs");
    expect(result.errors).toEqual(["BSSH3 feed: feed truncated: 1 of 36 runs"]);
  });

  it("reports one malformed row and keeps the rest", async () => {
    respond({ items: [RUN_28, { ...RUN_29, date: null }, "junk"], totalItems: 3 });
    const result = await run();
    expect(result.events.map((e) => e.runNumber)).toEqual([28]);
    expect(result.errors).toHaveLength(2);
  });
});
