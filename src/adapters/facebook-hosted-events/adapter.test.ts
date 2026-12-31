import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Source } from "@/generated/prisma/client";
import { FacebookHostedEventsAdapter } from "./adapter";

vi.mock("../safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

const { safeFetch } = await import("../safe-fetch");
const mockedFetch = vi.mocked(safeFetch);

const FIXTURE_HTML = readFileSync(
  join(__dirname, "fixtures", "grand-strand-upcoming.html.fixture"),
  "utf-8",
);

const DETAIL_FIXTURE_HTML = readFileSync(
  join(__dirname, "fixtures", "grand-strand-event-1012210268147290.html.fixture"),
  "utf-8",
);

const HOLLYWEIRD_UPCOMING_HTML = readFileSync(
  join(__dirname, "fixtures", "hollyweird-upcoming.html.fixture"),
  "utf-8",
);

const HOLLYWEIRD_BANDOLEROS_DETAIL_HTML = readFileSync(
  join(__dirname, "fixtures", "hollyweird-event-1481362937047925.html.fixture"),
  "utf-8",
);

function makeSource(config: Record<string, unknown>): Source {
  return {
    id: "src-fb-test",
    name: "GSH3 FB hosted_events",
    url: "https://www.facebook.com/GrandStrandHashing/upcoming_hosted_events",
    type: "FACEBOOK_HOSTED_EVENTS",
    enabled: true,
    trustLevel: 8,
    scrapeFreq: "daily",
    scrapeDays: 90,
    config,
    lastScrapeAt: null,
    healthStatus: "UNKNOWN",
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Source;
}

function htmlResponse(body: string): Response {
  return {
    ok: true,
    status: 200,
    text: async () => body,
  } as Response;
}

/** Minimal valid hosted_events SSR document with the envelope markers + one
 *  rich/time event pair (the shape `parseFacebookHostedEventsWithStats` reads). */
function fbListing(id: string, name: string, tsSeconds: number): string {
  return (
    `<html><body>` +
    `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
    `<script type="application/json">{` +
    `"rich":{"__typename":"Event","id":"${id}","name":"${name}"},` +
    `"time":{"id":"${id}","start_timestamp":${tsSeconds}}` +
    `}</script>` +
    `</body></html>`
  );
}

/** A checkpoint/login wall: 200 OK, no SSR envelope markers, checkpoint URL. */
const CHECKPOINT_HTML =
  `<html><body><a href="https://www.facebook.com/checkpoint/?next">content isn't available</a></body></html>`;

describe("FacebookHostedEventsAdapter — fetch", () => {
  // Freeze the clock so the date-window assertions don't drift as calendar
  // time advances past the May 9 2026 fixture event. Without this, tests
  // like "honors options.days by filtering events outside the window" pass
  // for a few days then break the moment "today" crosses into the fixture's
  // ±days window.
  beforeEach(() => {
    mockedFetch.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-07T12:00:00Z"));
  });

  afterEach(() => {
    mockedFetch.mockReset();
    vi.useRealTimers();
  });

  it("rejects config missing required fields", async () => {
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(makeSource({}));
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/missing required config field/);
  });

  it("rejects a reserved FB structural namespace as pageHandle (e.g. \"events\")", async () => {
    // The admin URL helper extracts the first path segment from a pasted
    // URL. A pasted event URL like https://www.facebook.com/events/{id}/
    // would yield "events" — passes the shape regex but is not a Page handle.
    const adapter = new FacebookHostedEventsAdapter();
    for (const reserved of ["events", "groups", "watch", "profile.php"]) {
      const result = await adapter.fetch(
        makeSource({
          kennelTag: "gsh3",
          pageHandle: reserved,
          timezone: "America/New_York",
          upcomingOnly: true,
        }),
      );
      expect(result.events).toHaveLength(0);
      expect(result.errors[0]).toMatch(/structural namespace/);
    }
  });

  it("rejects pageHandle that fails the regex (XSS / weird chars)", async () => {
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "Grand Strand Hashing", // space rejected
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/pageHandle/);
  });

  it("rejects config missing upcomingOnly: true (Codex pass-3: runtime invariant)", async () => {
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        // upcomingOnly intentionally absent — simulates seed drift / DB edit
      }),
    );
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/upcomingOnly/);
  });

  it("rejects upcomingOnly: false at runtime", async () => {
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: false,
      }),
    );
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/upcomingOnly/);
  });

  it("rejects an invalid IANA timezone", async () => {
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/Los_Angles", // typo
        upcomingOnly: true,
      }),
    );
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/IANA timezone/);
  });

  it("constructs the correct URL from pageHandle", async () => {
    mockedFetch.mockResolvedValueOnce(htmlResponse("<html></html>"));
    const adapter = new FacebookHostedEventsAdapter();
    await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    const call = mockedFetch.mock.calls[0];
    expect(call[0]).toBe(
      "https://www.facebook.com/GrandStrandHashing/upcoming_hosted_events",
    );
  });

  it("sends a browser User-Agent (FB rejects bare requests)", async () => {
    mockedFetch.mockResolvedValueOnce(htmlResponse("<html></html>"));
    const adapter = new FacebookHostedEventsAdapter();
    await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    const headers = mockedFetch.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toMatch(/Mozilla|Chrome/);
  });

  it("returns parsed events from a real FB hosted_events HTML fixture", async () => {
    mockedFetch.mockResolvedValueOnce(htmlResponse(FIXTURE_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      kennelTags: ["gsh3"],
      date: "2026-05-09",
      startTime: "15:00",
      location: "Big Air Myrtle Beach",
    });
  });

  it("routes events per-config kennelPatterns (#1996)", async () => {
    // One GyNO-named event on the Memphis page should route to gynoh3 via
    // config.kennelPatterns rather than the source's own mh3-tn kennelTag —
    // proving the adapter threads kennelPatterns/defaultKennelTag into the parser.
    const listing =
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"100000000000099","name":"GyNO H3 Harriette Happy Hour #12"},
        "time":{"id":"100000000000099","start_timestamp":1778353200}
      }</script>`;
    // 1st fetch = listing tab; 2nd = the event's detail page (empty body → no
    // description merge, no sleep since there's only one event).
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(listing))
      .mockResolvedValueOnce(htmlResponse("<html></html>"));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "mh3-tn",
        pageHandle: "MemphisH3",
        timezone: "America/Chicago",
        upcomingOnly: true,
        kennelPatterns: [
          [String.raw`\bGyNO\b`, "gynoh3"],
          [String.raw`^MH3\b|Memphis`, "mh3-tn"],
        ],
        defaultKennelTag: "mh3-tn",
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0].kennelTags).toEqual(["gynoh3"]);
    expect(result.events[0].title).toBe("GyNO H3 Harriette Happy Hour #12");
  });

  it("reads a run number through config.titleRunNumberPatterns (#4078)", async () => {
    const listing =
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"100000000000098","name":"Boxing Day Hash! (MH3 Trail 1404) - "},
        "time":{"id":"100000000000098","start_timestamp":1778353200}
      }</script>`;
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(listing))
      .mockResolvedValueOnce(htmlResponse("<html></html>"));
    const result = await new FacebookHostedEventsAdapter().fetch(
      makeSource({
        kennelTag: "mh3-tn",
        pageHandle: "MemphisH3",
        timezone: "America/Chicago",
        upcomingOnly: true,
        titleRunNumberPatterns: [String.raw`(?:MH3 |\()Trail (\d{4})\b`],
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ title: "Boxing Day Hash! (MH3 Trail 1404)", runNumber: 1404 });
  });

  it("reads no run number that the Page gives to runs on two dates (#4129)", async () => {
    const listing = [
      ["101", "Tinsel GyNO Hash (Trail 16)", 1778353200],
      ["102", "GyNO Hash (Trail 16)", 1780772400],
      ["103", "GyNO H3 Trail 17", 1783191600],
      ["104", "MH3 Fun Run (Trail 16)", 1783796400],
    ].map(([id, name, ts]) => fbListing(`100000000000${id}`, String(name), Number(ts))).join("");
    mockedFetch.mockImplementation(async (url) =>
      htmlResponse(String(url).endsWith("/upcoming_hosted_events") ? listing : "<html></html>"));
    const fetching = new FacebookHostedEventsAdapter().fetch(
      makeSource({
        kennelTag: "mh3-tn",
        pageHandle: "MemphisH3",
        timezone: "America/Chicago",
        upcomingOnly: true,
        kennelPatterns: [[String.raw`\bGyNO\b`, "gynoh3"]],
        titleRunNumberPatterns: [String.raw`\bTrail (\d{1,3})\b`],
      }),
      { days: 365 },
    );
    await vi.runAllTimersAsync(); // the pauses between detail pages
    const result = await fetching;
    expect(result.events.map((e) => [e.kennelTags[0], e.runNumber])).toEqual([
      ["gynoh3", undefined], ["gynoh3", undefined], ["gynoh3", 17], ["mh3-tn", 16],
    ]);
  });

  it("populates diagnosticContext via applyDateWindow", async () => {
    mockedFetch.mockResolvedValueOnce(htmlResponse(FIXTURE_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.diagnosticContext).toMatchObject({
      pageHandle: "GrandStrandHashing",
      timezone: "America/New_York",
      windowDays: 365,
      // applyDateWindow adds totalBeforeFilter; the FB adapter parses 1 event,
      // and the ±365d window keeps it.
      totalBeforeFilter: 1,
    });
  });

  it("honors options.days by filtering events outside the window", async () => {
    mockedFetch.mockResolvedValueOnce(htmlResponse(FIXTURE_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    // Tiny ±1d window — the May 9 2026 event is outside this window so should drop.
    // Today is 2026-05-07 per session context; ±1 day = May 6 to May 8.
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 1 },
    );
    expect(result.events).toHaveLength(0);
    expect(result.diagnosticContext?.totalBeforeFilter).toBe(1);
    // Still reported as listed, so a move past the window is visible.
    expect(result.listedOutsideWindow).toEqual([
      { date: expect.stringMatching(/^2026-05-/), sourceUrl: expect.stringContaining("/events/") },
    ]);
  });

  it("retries via the residential proxy on a non-2xx, then errors when the proxy also fails (#1939)", async () => {
    // Direct datacenter fetch 429s; the proxy retry also fails. Both reasons
    // surface in the error and the scrape is FAILED (0 events, no reconcile).
    mockedFetch
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("proxy down", { status: 503 }));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/HTTP 429/);
    expect(result.errors[0]).toMatch(/residential-proxy|both failed/);
    // The second attempt was routed through the residential proxy.
    expect(mockedFetch).toHaveBeenCalledTimes(2);
    expect(mockedFetch.mock.calls[1][1]?.useResidentialProxy).toBe(true);
  });

  it("retries via the residential proxy when the direct fetch throws, then errors when the proxy also throws (#1939)", async () => {
    mockedFetch
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockRejectedValueOnce(new Error("proxy ETIMEDOUT"));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toMatch(/ECONNRESET|fetch error/);
    expect(mockedFetch).toHaveBeenCalledTimes(2);
    expect(mockedFetch.mock.calls[1][1]?.useResidentialProxy).toBe(true);
  });

  it("returns 0 events silently for an empty FB Page that ships SSR envelope markers (legit no-events case)", async () => {
    // Real-world empty FB Page: 600KB+ SSR bundle with the envelope
    // markers intact, just no Event nodes. The #1294 audit confirmed this
    // is what every empty-but-active hosted_events Page looks like.
    const emptyPageHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<div data-bbox='{"__bbox":{"complete":true,"result":{"data":null}}}'></div>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(emptyPageHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.diagnosticContext?.totalBeforeFilter).toBe(0);
  });

  it("enriches a listing event whose sourceUrl carries a query string (no trailing slash)", async () => {
    // Regression for the tight regex (#1292 review): a sourceUrl like
    // `.../events/1012210268147290?ref=foo` (no trailing slash before the
    // query) must still resolve to a detail-page fetch.
    const queryUrlListing = FIXTURE_HTML.replaceAll(
      "https://www.facebook.com/events/1012210268147290/",
      "https://www.facebook.com/events/1012210268147290?ref=foo",
    );
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(queryUrlListing))
      .mockResolvedValueOnce(htmlResponse(DETAIL_FIXTURE_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.diagnosticContext).toMatchObject({
      detailFetchAttempted: 1,
      detailFetchEnriched: 1,
    });
    expect(result.events[0].description).toMatch(/Hare:/);
  });

  it("enriches each parsed event with the description from its detail page", async () => {
    // First call: listing tab. Second call: detail page for the only event.
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML))
      .mockResolvedValueOnce(htmlResponse(DETAIL_FIXTURE_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0].description).toMatch(/Hare:/);
    // Second mock call should target the detail-page URL.
    const detailCall = mockedFetch.mock.calls[1];
    expect(detailCall[0]).toBe("https://www.facebook.com/events/1012210268147290/");
    expect(result.diagnosticContext).toMatchObject({
      detailFetchAttempted: 1,
      detailFetchEnriched: 1,
      detailFetchFailed: 0,
    });
  });

  it("reads the on-after and trail type a post states only for a source with patterns (#4018)", async () => {
    const post = String.raw`Hare: A\n🏁 A to A Trail\nOn-After: Drink & Food @ the party`;
    const detail = DETAIL_FIXTURE_HTML.replace(/("event_description":\{[^}]*?"text":")(?:[^"\\]|\\.)*"/, `$1${post}"`);
    const patterns = {
      onAfterPatterns: [String.raw`^On-After:[ \t]*(.*)$`],
      trailTypePatterns: [String.raw`^🏁[ \t]*(A to [A-Z])\b`],
    };
    const run = async (extra: object) => {
      mockedFetch.mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)).mockResolvedValueOnce(htmlResponse(detail));
      const source = makeSource({ kennelTag: "gsh3", pageHandle: "GrandStrandHashing", timezone: "America/New_York", upcomingOnly: true, ...extra });
      return (await new FacebookHostedEventsAdapter().fetch(source, { days: 365 })).events[0];
    };
    expect(await run(patterns)).toMatchObject({ onAfter: "Drink & Food @ the party", trailType: "A to A" });
    const plain = await run({});
    expect(plain.description).toContain("On-After:");
    expect(plain).not.toHaveProperty("onAfter");
    expect(plain).not.toHaveProperty("trailType");
  });

  describe("the post and the source's settings", () => {
    const post = String.raw`$5 hash cash\nLaunchpad: 📍 3 Sons Brewing Co\n236 N Federal Hwy #104, Dania Beach, FL 33004`;
    const run = async (place: string | null, extra: object = {}) => {
      mockedFetch
        .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML.replaceAll('"Big Air Myrtle Beach"', JSON.stringify(place))))
        .mockResolvedValueOnce(htmlResponse(DETAIL_FIXTURE_HTML.replace(/("event_description":\{[^}]*?"text":")(?:[^"\\]|\\.)*"/, `$1${post}"`)));
      const source = makeSource({ kennelTag: "gsh3", pageHandle: "GrandStrandHashing", timezone: "America/New_York", upcomingOnly: true, ...extra });
      return (await new FacebookHostedEventsAdapter().fetch(source, { days: 365 })).events[0];
    };

    it("takes the post's venue when the page has no place (#4013)", async () => {
      expect(await run(null)).toMatchObject({
        // With no pin on the page, the street goes along for the geocoder (#2756).
        location: "3 Sons Brewing Co, 236 N Federal Hwy #104, Dania Beach, FL 33004",
        locationStreet: "236 N Federal Hwy #104, Dania Beach, FL 33004",
      });
    });

    it("drops a place the source lists as none, with its pin (#4356)", async () => {
      const setting = { locationOmitIfMatches: [String.raw`\bThere and Every ?Where\b`] };
      const event = await run("Here, There and Every Where, Hollywood, FL", setting);
      expect(event.latitude).toBeUndefined();
      expect(event.location).toMatch(/^3 Sons Brewing Co,/);
      expect((await run("Eppleman Park", setting)).location).toMatch(/^Eppleman Park/);
    });

    it("clears the place only once the post was read (#4356)", async () => {
      const setting = { locationOmitIfMatches: [String.raw`\bThere and Every ?Where\b`] };
      mockedFetch
        .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML.replaceAll('"Big Air Myrtle Beach"', '"There and Every Where"')))
        .mockRejectedValueOnce(new Error("timeout"));
      const source = makeSource({ kennelTag: "gsh3", pageHandle: "GrandStrandHashing", timezone: "America/New_York", upcomingOnly: true, ...setting });
      const [unread] = (await new FacebookHostedEventsAdapter().fetch(source, { days: 365 })).events;
      expect(unread.location).toBeUndefined();
      const [read] = await (async () => {
        mockedFetch
          .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML.replaceAll('"Big Air Myrtle Beach"', '"There and Every Where"')))
          .mockResolvedValueOnce(htmlResponse(DETAIL_FIXTURE_HTML.replace(/("event_description":\{[^}]*?"text":")(?:[^"\\]|\\.)*"/, `$1More info TBA"`)));
        return (await new FacebookHostedEventsAdapter().fetch(source, { days: 365 })).events;
      })();
      expect(read.location).toBeNull();
    });

    it("reads a price in prose only for a source with patterns (#3941)", async () => {
      expect(await run("Eppleman Park", { costPatterns: [String.raw`(\$\d{1,3}) hash cash\b`] })).toMatchObject({ cost: "$5" });
      expect((await run("Eppleman Park")).cost).toBeUndefined();
    });
  });

  it.each([
    ["names the venue when the page's place is only its street", "1912 E Whipp Rd, Dayton, OH 45440-2921, United States", "Phone Booth Lounge"],
    ["keeps a place at another house number", "44 Main St, Dayton, OH 45402, United States", "44 Main St, Dayton, OH 45402, United States"],
    ["keeps a named place", "The Phone Booth", "The Phone Booth"],
  ])("%s (#4317)", async (_name, place, expected) => {
    const post = String.raw`Hare: A\nLocation: Phone Booth Lounge\n1912 E Whipp Rd #2920\nKettering, OH 45440`;
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML.replaceAll('"Big Air Myrtle Beach"', JSON.stringify(place))))
      .mockResolvedValueOnce(htmlResponse(DETAIL_FIXTURE_HTML.replace(/("event_description":\{[^}]*?"text":")(?:[^"\\]|\\.)*"/, `$1${post}"`)));
    const source = makeSource({ kennelTag: "gsh3", pageHandle: "GrandStrandHashing", timezone: "America/New_York", upcomingOnly: true });
    const [event] = (await new FacebookHostedEventsAdapter().fetch(source, { days: 365 })).events;
    expect(event.location?.startsWith(expected)).toBe(true);
    expect(event.locationStreet).toBe("1912 E Whipp Rd #2920, Kettering, OH 45440");
  });

  it("survives a detail-page fetch failure without dropping the listing event", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML))
      .mockRejectedValueOnce(new Error("ECONNRESET"));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    // Listing event still emitted, just without description.
    expect(result.events).toHaveLength(1);
    expect(result.events[0].description).toBeUndefined();
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({
      detailFetchAttempted: 1,
      detailFetchEnriched: 0,
      detailFetchFailed: 1,
    });
    // Failure cause captured for operator diagnostics, bounded list.
    const sample = result.diagnosticContext?.detailFetchErrorSample;
    expect(Array.isArray(sample)).toBe(true);
    expect((sample as string[])[0]).toMatch(/ECONNRESET/);
  });

  it("survives a detail-page non-2xx response without dropping the listing event", async () => {
    mockedFetch.mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)).mockResolvedValueOnce({
      ok: false,
      status: 404,
      text: async () => "not found",
    } as Response);
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0].description).toBeUndefined();
    expect(result.diagnosticContext).toMatchObject({
      detailFetchAttempted: 1,
      detailFetchFailed: 1,
    });
  });

  it("flags a shape-break heuristic error when SSR envelope markers are absent", async () => {
    // A 200-OK response that's missing FB's GraphQL envelope markers
    // (RelayPrefetchedStreamCache / __bbox) AND parses 0 events is an
    // actual shape rotation — surface as a non-fatal error so
    // SCRAPE_FAILURE fires before EVENT_COUNT_ANOMALY's baseline accrues.
    const noEnvelopeHtml = "<html><body>" + "x".repeat(200_001) + "</body></html>";
    mockedFetch.mockResolvedValueOnce(htmlResponse(noEnvelopeHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/GraphQL shape change/i);
  });

  it("populates runNumber, hares, and locationStreet end-to-end for a Hollyweird upcoming event (#1319 regression)", async () => {
    // Hollyweird upcoming fixture captured 2026-05-10 carries 7 events. Detail
    // fetch is mocked: the May 29 H6 #308 / Bandoleros event (id 1481362937047925)
    // returns its real SSR detail page; every other event returns 404 so the
    // listing-tab data still emits but description-derived fields stay
    // undefined for those rows. Real timers — `enrichWithDetails` sleeps
    // 200ms between each detail fetch and we have 7 of them, so the
    // beforeEach's fake timers would deadlock.
    vi.useRealTimers();
    mockedFetch.mockImplementation((url: string | URL) => {
      const u = typeof url === "string" ? url : url.toString();
      if (u.endsWith("/HollyweirdH6/upcoming_hosted_events")) {
        return Promise.resolve(htmlResponse(HOLLYWEIRD_UPCOMING_HTML));
      }
      if (u.includes("/events/1481362937047925/")) {
        return Promise.resolve(htmlResponse(HOLLYWEIRD_BANDOLEROS_DETAIL_HTML));
      }
      return Promise.resolve({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response);
    });

    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "h6",
        pageHandle: "HollyweirdH6",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );

    expect(result.events.length).toBeGreaterThanOrEqual(7);

    // Find the well-formed runNumber events (3 of 7 titles use H6#NNN
    // without a trailing `?` placeholder marker).
    const concreteRunNumbers = result.events
      .map((e) => e.runNumber)
      .filter((n): n is number => typeof n === "number")
      .sort((a, b) => a - b);
    expect(concreteRunNumbers).toEqual([307, 308, 308]);

    // Placeholder titles ("H6#28?", "H6#31?", "H6#23?") clear runNumber to
    // null — the explicit-clear sentinel.
    const explicitNull = result.events.filter((e) => e.runNumber === null);
    expect(explicitNull.length).toBeGreaterThanOrEqual(3);

    // The Bandoleros event detail returned a real description → hares +
    // locationStreet must be populated for that row.
    const bandoleros = result.events.find((e) =>
      e.sourceUrl?.includes("/events/1481362937047925/"),
    );
    expect(bandoleros).toBeDefined();
    expect(bandoleros?.runNumber).toBe(308);
    expect(bandoleros?.hares).toBe(
      "Senorita Pink Taco and/or ¿ Going or Cumin ?",
    );
    expect(bandoleros?.locationStreet).toBe(
      "208 SW 2nd St, Fort Lauderdale, FL 33301",
    );
    // #2756: a coordinate-less place carries its street in `location` so the
    // geocoder resolves the real venue, not a same-named one near the kennel.
    if (typeof bandoleros?.latitude !== "number") {
      expect(bandoleros?.location).toMatch(/, 208 SW 2nd St, Fort Lauderdale, FL 33301$/);
    }
    expect(bandoleros?.description).toMatch(/Hare:/);
  });

  // #1496 / #1499 / #1500 — Source-coverage-gap signal: SSR envelope intact
  // but every event candidate was filtered for content reasons. Distinguishes
  // "this kennel doesn't use FB Events" / "the Page admin posted notices
  // instead of trails" from the normal "Page has nothing scheduled" case.
  it("flags a coverage-gap error when every candidate is filtered as an admin notice", async () => {
    const adminNoticeHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"123456789012345","name":"Moving to a new website site - Last day in Meetup is March 10th"},
        "time":{"id":"123456789012345","start_timestamp":1778353200}
      }</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(adminNoticeHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "narwhal-h3",
        pageHandle: "HashNarwhal",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/all were content-filtered/i);
    expect(result.errors[0]).toMatch(/admin-notice=1/);
    expect(result.diagnosticContext).toMatchObject({
      parserFiltered: expect.objectContaining({ "admin-notice": 1 }),
    });
  });

  it("does NOT flag coverage-gap when the page genuinely has no events (no candidates filtered)", async () => {
    // Distinguishes #1496's "Page exists but no Hosted Events feature" case:
    // SSR intact, parser sees zero candidate bags. This is the legitimate
    // empty-page case and must not surface the coverage-gap error.
    const emptyHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(emptyHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "swh3",
        pageHandle: "sirwaltersh3",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it("flags a coverage-gap when every candidate is a placeholder (#1497-style)", async () => {
    const placeholderOnlyHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"123456789012345","name":"Test"},
        "time":{"id":"123456789012345","start_timestamp":1778353200}
      }</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(placeholderOnlyHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "swh3",
        pageHandle: "sirwaltersh3",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/placeholder=1/);
  });

  // Codex P1: cancelled / missing-half / no-title / invalid-time are NOT
  // content quality issues — they're shape drift or legitimate FB state.
  // The coverage-gap signal must NOT fire on a Page where every candidate
  // happens to be cancelled (which is a real, normal state).
  it("does NOT flag coverage-gap when every candidate is cancelled (Codex P1)", async () => {
    const allCancelledHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"100000000000001","name":"Real Trail #42","is_canceled":true},
        "time":{"id":"100000000000001","start_timestamp":1778353200}
      }</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(allCancelledHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "x",
        pageHandle: "x",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors.filter((e) => /content-filtered/i.test(e))).toEqual([]);
  });

  it("does NOT flag coverage-gap when every candidate is missing-half (Codex P1)", async () => {
    // Time-only nodes (no rich __typename:Event) are shape drift, not a
    // content-quality issue. EVENT_COUNT_ANOMALY + the shape-break
    // heuristic cover this — coverage-gap must not double-fire.
    const missingHalfHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{"e":{"id":"100000000000001","start_timestamp":1778353200}}</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(missingHalfHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "x",
        pageHandle: "x",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors.filter((e) => /content-filtered/i.test(e))).toEqual([]);
  });

  it("does NOT flag coverage-gap when at least one real event is emitted alongside filtered ones", async () => {
    const mixedHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"100000000000001","name":"Test"},
        "time":{"id":"100000000000001","start_timestamp":1778353200}
      }</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"100000000000002","name":"Real Trail #42","event_place":{"contextual_name":"Bar"}},
        "time":{"id":"100000000000002","start_timestamp":1778353200}
      }</script>` +
      `</body></html>`;
    // Detail-page fetches for the real event will 404 (we don't mock them) —
    // that's fine, the listing data still emits.
    mockedFetch.mockImplementation((url: string | URL) => {
      const u = typeof url === "string" ? url : url.toString();
      if (u.endsWith("/upcoming_hosted_events")) {
        return Promise.resolve(htmlResponse(mixedHtml));
      }
      return Promise.resolve({ ok: false, status: 404, text: async () => "" } as Response);
    });
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "swh3",
        pageHandle: "sirwaltersh3",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0].runNumber).toBe(42);
    // No coverage-gap error — real events made it through.
    expect(result.errors.filter((e) => /all were content-filtered/i.test(e))).toEqual([]);
  });

  it("does NOT flag shape-break when a fat empty-Page response carries SSR envelope markers (#1294 audit fix)", async () => {
    // Real-world: empty FB Pages still ship 600KB+ SSR bundles with the
    // RelayPrefetchedStreamCache / __bbox envelope intact. The byte-count
    // heuristic mis-classified those as shape rotations; the envelope
    // check correctly identifies them as legit "no upcoming events" pages.
    const fatEmptyWithEnvelope =
      `<html><body>${"x".repeat(700_000)}` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<div data-bbox='{"__bbox":{"complete":true,"result":{"data":null}}}'></div>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(fatEmptyWithEnvelope));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  // #2589 — FB soft-block: HTTP 200 + valid SSR envelope + ZERO Event nodes.
  // Byte-for-byte structurally identical to a genuinely-empty Page (prod evidence:
  // both ~620 KB, envelope present, no distinguishing marker), so the adapter can
  // only fail loud for Pages FLAGGED known-blocked (`useResidentialProxy: true`).
  const SOFT_BLOCK_HTML =
    `<html><body>` +
    `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
    `<div data-bbox='{"__bbox":{"complete":true,"result":{"data":null}}}'></div>` +
    `</body></html>`;

  it("flags a soft-block error (FAILED) for a known-blocked Page: envelope present, 0 events, 0 content-filtered (#2589)", async () => {
    // useResidentialProxy: true → the single listing fetch goes straight through the
    // proxy and returns the envelope-present-but-eventless soft-block body.
    mockedFetch.mockResolvedValueOnce(htmlResponse(SOFT_BLOCK_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "vth3",
        pageHandle: "vontramph3",
        timezone: "America/New_York",
        upcomingOnly: true,
        useResidentialProxy: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/soft-block|shape change/i);
    // Only the proxy listing fetch — no detail/past fetch at 0 events.
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(result.diagnosticContext?.usedResidentialProxy).toBe(true);
  });

  it("does NOT flag a soft-block for a NON-flagged Page with envelope + 0 events (genuinely-empty stays SUCCESS-0, #2589 config-gate)", async () => {
    // Same eventless envelope body, but no useResidentialProxy flag → the adapter
    // gives the Page the benefit of the doubt (genuinely-empty) and records SUCCESS-0.
    mockedFetch.mockResolvedValueOnce(htmlResponse(SOFT_BLOCK_HTML));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it("does NOT flag a soft-block for a known-blocked Page whose only candidate is cancelled (Codex P2 / CodeRabbit)", async () => {
    // A flagged Page that rendered a real Event node the parser rejected as
    // cancelled proves the events collection DID render — it is NOT a soft-block.
    // cancelled is not an admin-notice/placeholder, so contentFilteredTotal is 0,
    // but the presence of ANY rejected candidate must keep this SUCCESS-0.
    const cancelledOnlyHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"123456789012345","name":"Real Trail #42","is_canceled":true},
        "time":{"id":"123456789012345","start_timestamp":1778353200}
      }</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(cancelledOnlyHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "vth3",
        pageHandle: "vontramph3",
        timezone: "America/New_York",
        upcomingOnly: true,
        useResidentialProxy: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({
      parserFiltered: expect.objectContaining({ cancelled: 1 }),
    });
    // The Page's only run, so reconcile needs to hear it was called off.
    expect(result.cancelledRuns).toEqual([{
      date: "2026-05-09", kennelTags: ["vth3"], title: "Real Trail #42", runNumber: 42, startTime: "15:00",
      sourceUrl: "https://www.facebook.com/events/123456789012345/",
    }]);
  });

  it("prefers the coverage-gap error over the soft-block error for a known-blocked Page (#2589 ordering)", async () => {
    // A known-blocked Page whose only candidate is an admin notice must surface the
    // coverage-gap message, not the soft-block message — content-filtering is the
    // more specific explanation and takes precedence.
    const adminNoticeHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<script type="application/json">{
        "rich":{"__typename":"Event","id":"123456789012345","name":"Moving to a new website site - Last day in Meetup is March 10th"},
        "time":{"id":"123456789012345","start_timestamp":1778353200}
      }</script>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(adminNoticeHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "vth3",
        pageHandle: "vontramph3",
        timezone: "America/New_York",
        upcomingOnly: true,
        useResidentialProxy: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/all were content-filtered/i);
    expect(result.errors[0]).not.toMatch(/soft-block/i);
  });
});

describe("FacebookHostedEventsAdapter — residential proxy fallback (#1939)", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-07T12:00:00Z"));
  });
  afterEach(() => {
    mockedFetch.mockReset();
    vi.useRealTimers();
  });

  it("retries a checkpoint-blocked direct fetch through the residential proxy and surfaces the proxy's events", async () => {
    // Direct fetch returns a checkpoint wall (no envelope markers); the proxy
    // returns the real listing. Events surface, no error, and the proxy was
    // used for BOTH the retried listing fetch and the detail-page fetch.
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(CHECKPOINT_HTML)) // direct listing → blocked
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)) // proxy listing → real
      .mockResolvedValueOnce(htmlResponse("<html></html>")); // detail page (via proxy)
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ kennelTags: ["gsh3"], date: "2026-05-09" });
    // Direct attempt had no proxy flag; the retry + detail used the proxy.
    expect(mockedFetch.mock.calls[0][1]?.useResidentialProxy).toBeUndefined();
    expect(mockedFetch.mock.calls[1][1]?.useResidentialProxy).toBe(true);
    expect(mockedFetch.mock.calls[2][1]?.useResidentialProxy).toBe(true);
    expect(result.diagnosticContext?.usedResidentialProxy).toBe(true);
  });

  it("with useResidentialProxy: true, the first listing fetch already goes through the proxy (no wasted direct attempt)", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)) // proxy listing (first call)
      .mockResolvedValueOnce(htmlResponse("<html></html>")); // detail page
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
        useResidentialProxy: true,
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1);
    expect(mockedFetch.mock.calls[0][1]?.useResidentialProxy).toBe(true);
    expect(result.diagnosticContext?.usedResidentialProxy).toBe(true);
  });

  it("emits a checkpoint error (FAILED scrape, 0 events) when the proxy retry is also blocked", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(CHECKPOINT_HTML)) // direct → blocked
      .mockResolvedValueOnce(htmlResponse(CHECKPOINT_HTML)); // proxy → still blocked
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/checkpoint\/login wall|shape change/i);
    expect(result.errors[0]).toMatch(/residential-proxy retry did not clear it/);
  });

  it("names the proxy failure in the checkpoint error when the direct fetch is blocked and the proxy throws", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(CHECKPOINT_HTML)) // direct → 200 blocked
      .mockRejectedValueOnce(new Error("NAS unreachable")); // proxy retry throws
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/residential-proxy retry failed: NAS unreachable/);
    expect(result.diagnosticContext?.proxyError).toBe("NAS unreachable");
    expect(result.diagnosticContext?.usedResidentialProxy).toBe(false);
  });

  it("does NOT retry via proxy for a genuinely-empty healthy Page (envelope present, 0 events)", async () => {
    const emptyPageHtml =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `<div data-bbox='{"__bbox":{"complete":true,"result":{"data":null}}}'></div>` +
      `</body></html>`;
    mockedFetch.mockResolvedValueOnce(htmlResponse(emptyPageHtml));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
    // Exactly one fetch — no proxy retry, no detail fetch (0 events).
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(result.diagnosticContext?.usedResidentialProxy).toBe(false);
  });
});

describe("FacebookHostedEventsAdapter — past events (#1940)", () => {
  // April 1 2026 18:00 UTC = 14:00 EDT → local date 2026-04-01 (before the
  // frozen "today" of 2026-05-07), so it's a genuine past event.
  const PAST_TS = Math.floor(Date.UTC(2026, 3, 1, 18, 0, 0) / 1000);

  beforeEach(() => {
    mockedFetch.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-07T12:00:00Z"));
  });
  afterEach(() => {
    mockedFetch.mockReset();
    vi.useRealTimers();
  });

  it("fetches /past_hosted_events and merges genuinely-past events with rich titles", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)) // upcoming listing (1 future event)
      .mockResolvedValueOnce(htmlResponse("<html></html>")) // upcoming detail
      .mockResolvedValueOnce(htmlResponse(fbListing("220000000000099", "Past Trail #99", PAST_TS))); // past listing
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true,
      }),
      { days: 365 },
    );
    // Past tab targeted with the right URL.
    expect(mockedFetch.mock.calls[2][0]).toBe(
      "https://www.facebook.com/GrandStrandHashing/past_hosted_events",
    );
    const past = result.events.find((e) => e.date === "2026-04-01");
    expect(past).toBeDefined();
    expect(past?.title).toBe("Past Trail #99");
    expect(past?.runNumber).toBe(99);
    // Upcoming event still present.
    expect(result.events.some((e) => e.date === "2026-05-09")).toBe(true);
    expect(result.diagnosticContext?.pastFetch).toMatchObject({ kept: 1, parsed: 1 });
    // Past events are listing-only — no detail fetch for the past row.
    expect(mockedFetch).toHaveBeenCalledTimes(3);
  });

  it("isolates a past-tab failure: no top-level error, upcoming events preserved", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)) // upcoming listing
      .mockResolvedValueOnce(htmlResponse("<html></html>")) // upcoming detail
      .mockRejectedValueOnce(new Error("past tab ECONNRESET")) // past listing (direct)
      .mockRejectedValueOnce(new Error("past tab proxy down")); // past listing (proxy retry)
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true,
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1); // upcoming only
    expect(result.events[0].date).toBe("2026-05-09");
    expect(result.errors).toEqual([]); // past failure never becomes a scrape error
    expect(result.diagnosticContext?.pastFetch).toMatchObject({
      error: expect.stringMatching(/ECONNRESET|both failed/),
    });
  });

  it("dedupes an event that appears on both tabs by FB event id, keeping the upcoming copy", async () => {
    // Same id on the past listing as the fixture's upcoming event. Dedup keeps
    // the upcoming (future-dated) copy; the past duplicate is dropped.
    const sharedId = "1012210268147290"; // the GSH3 fixture event id
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML)) // upcoming listing
      .mockResolvedValueOnce(htmlResponse("<html></html>")) // upcoming detail
      .mockResolvedValueOnce(htmlResponse(fbListing(sharedId, "Stale Past Copy", PAST_TS))); // past listing, same id
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true,
      }),
      { days: 365 },
    );
    // Only one event for that id — the upcoming (future) one wins.
    expect(result.events).toHaveLength(1);
    expect(result.events[0].date).toBe("2026-05-09");
    // The past tab still parsed + kept its row before dedup.
    expect(result.diagnosticContext?.pastFetch).toMatchObject({ kept: 1 });
  });

  describe("blank upcoming tab (#3960, #3965, #3969)", () => {
    // Envelope present, no event node of any kind: a quiet Page or a soft block.
    const BLANK =
      `<html><body>` +
      `<script type="application/json">{"require":[["RelayPrefetchedStreamCache","next",[],[]]]}</script>` +
      `</body></html>`;
    const scrape = (config: Record<string, unknown> = {}) =>
      new FacebookHostedEventsAdapter().fetch(
        makeSource({
          kennelTag: "gsh3",
          pageHandle: "GrandStrandHashing",
          timezone: "America/New_York",
          upcomingOnly: true,
          includePastEvents: true,
          ...config,
        }),
        { days: 365 },
      );

    it("reports a quiet Page when the past tab renders events, without returning them (reconcile-safety gate)", async () => {
      // The past events must NOT come back: a non-empty result would turn
      // reconcile on while zero future events were scraped, risking a
      // false-cancel of future canonicals the tab only briefly dropped.
      mockedFetch
        .mockResolvedValueOnce(htmlResponse(BLANK))
        .mockResolvedValueOnce(htmlResponse(fbListing("220000000000202", "Trail #202 - Hangover Trail", PAST_TS)));
      const result = await scrape();
      expect(mockedFetch.mock.calls[1][0]).toContain("/past_hosted_events");
      expect(result.events).toEqual([]);
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext?.expectedZero).toBe(true);
      expect(result.diagnosticContext?.quietPageProbe).toMatchObject({ parsed: 1 });
    });

    it("doesn't call a known-blocked Page soft-blocked when the past tab renders through the same proxy", async () => {
      mockedFetch
        .mockResolvedValueOnce(htmlResponse(BLANK))
        .mockResolvedValueOnce(htmlResponse(fbListing("220000000000202", "Trail #202 - Hangover Trail", PAST_TS)));
      const result = await scrape({ useResidentialProxy: true });
      expect(mockedFetch.mock.calls.map(([, init]) => init?.useResidentialProxy)).toEqual([true, true]);
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext?.expectedZero).toBe(true);
    });

    it.each([
      ["blank too", async () => htmlResponse(BLANK)],
      ["a checkpoint wall", async () => htmlResponse(CHECKPOINT_HTML)],
      ["unreachable", async () => { throw new Error("ECONNRESET"); }],
    ])("fails as before for a known-blocked Page when the past tab is %s", async (_name, pastTab) => {
      mockedFetch.mockResolvedValueOnce(htmlResponse(BLANK)).mockImplementation(pastTab);
      const result = await scrape({ useResidentialProxy: true });
      expect(result.events).toEqual([]);
      expect(result.errors).toEqual([expect.stringContaining("probable soft-block")]);
      expect(result.diagnosticContext?.expectedZero).toBeUndefined();
    });

    it("leaves the zero-event alert on for other Pages when the past tab is blank too", async () => {
      mockedFetch.mockResolvedValue(htmlResponse(BLANK));
      const result = await scrape();
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext?.expectedZero).toBeUndefined();
    });

    it("proves nothing when the past tab only rendered through another address", async () => {
      mockedFetch
        .mockResolvedValueOnce(htmlResponse(BLANK))
        .mockResolvedValueOnce(htmlResponse(CHECKPOINT_HTML))
        .mockResolvedValueOnce(htmlResponse(fbListing("220000000000202", "Trail #202 - Hangover Trail", PAST_TS)));
      const result = await scrape();
      expect(result.diagnosticContext?.quietPageProbe).toMatchObject({ parsed: 1, usedResidentialProxy: true });
      expect(result.diagnosticContext?.expectedZero).toBeUndefined();
    });
  });

  it("does not fetch the past tab when includePastEvents is unset", async () => {
    mockedFetch
      .mockResolvedValueOnce(htmlResponse(FIXTURE_HTML))
      .mockResolvedValueOnce(htmlResponse("<html></html>"));
    const adapter = new FacebookHostedEventsAdapter();
    const result = await adapter.fetch(
      makeSource({
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        upcomingOnly: true,
      }),
      { days: 365 },
    );
    expect(result.events).toHaveLength(1);
    expect(result.diagnosticContext?.pastFetch).toBeUndefined();
    // upcoming listing + its detail page only — no past tab.
    expect(mockedFetch).toHaveBeenCalledTimes(2);
    for (const call of mockedFetch.mock.calls) {
      expect(call[0]).not.toContain("/past_hosted_events");
    }
  });
});
