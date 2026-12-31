import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { SOH4Adapter, cleanTrailTitle, parseTrailPageHtml, parseRssItems, extractTrailNumber } from "./soh4";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-soh4"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

function soh4Source(): Source {
  return {
    id: "src-soh4",
    name: "SOH4 Website",
    url: "https://www.soh4.com/trails/feed/",
    type: "HTML_SCRAPER",
    trustLevel: 6,
    scrapeFreq: "daily",
    scrapeDays: 365,
    config: {},
    isActive: true,
    lastScrapedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as Source;
}

// ── HTML fixtures ──

/** Complete trail page with all structured fields */
const COMPLETE_TRAIL_HTML = `<html><body>
<div class="em-item em-item-single em-event em-event-single em-event-617">
  <h1>Trail #822: Spring Flours</h1>
  <h4>Saturday - March 21, 2026 - 2:09 pm - 5:09 pm</h4>
  <p>March weather has been at times both warm enough to start us thinking
  spring flowers and STRAWBERRY(s) but then cold enough for snow's return to
  crush our spirits to ZERO. Cum to Geddes and encourage Mother Nature to bring
  on warmer temperatures.</p>
  <p>
    <strong>Hares:</strong> Strawberry, Zero and Hose </br>
    <strong>Location:</strong> <a href="https://maps.app.goo.gl/ZLrp543fnTDXZ4WS7">Behind Marshalls in Fairmount</a> </br>
    <strong>Start Time:</strong> 1:69PM (AKA 2:09 pm)</br>
    <strong>Hash Cash:</strong> $7 (Virgins/first timers are free!)</br>
    <strong>Theme:</strong> Spring Flours</br>
    <strong>On-After:</strong> <a href="https://maps.app.goo.gl/DJwzQJ1AgxJ8tMY3A">Asil's Pub</a> </br>
  </p>
  <p><strong style="color: #333333;">*Note:Please bring your ID!</strong></p>
</div>
</body></html>`;

/** TBD trail with placeholder fields */
const TBD_TRAIL_HTML = `<html><body>
<div class="em-item em-item-single em-event em-event-single em-event-620">
  <h1>Trail #825: TBD</h1>
  <h4>Monday - April 6, 2026 - 2:09 pm</h4>
  <p>Trail Details TBD</p>
  <p>
    <strong>Hares:</strong> TBD </br>
    <strong>Location:</strong> TBD </br>
    <strong>Start Time:</strong> 2:09 pm</br>
  </p>
  <p>Please include hash name and date of trail in description.</p>
</div>
</body></html>`;

/** Trail with plain text location (no link) */
const PLAIN_LOCATION_HTML = `<html><body>
<div class="em-item em-item-single em-event em-event-single em-event-618">
  <h1>Trail #823: TBD</h1>
  <p>
    <strong>Hares:</strong> Hasher McHashface </br>
    <strong>Location:</strong> Clinton Square, Syracuse </br>
    <strong>Start Time:</strong> 6:09 pm</br>
  </p>
</div>
</body></html>`;

/** Trail with boilerplate and Maps URL in description */
const BOILERPLATE_HTML = `<html><body>
<div class="em-item em-item-single em-event em-event-single em-event-619">
  <h1>Trail #824: Pink Full Moon</h1>
  <h4>Wednesday - April 1, 2026 - 6:09 pm</h4>
  <p>Come run with us under the full moon!</p>
  <p>https://maps.app.goo.gl/abc123</p>
  <p>Please include hash name and date of trail in description.</p>
  <p>
    <strong>Hares:</strong> Moon Runner </br>
    <strong>Location:</strong> <a href="https://maps.app.goo.gl/xyz">Onondaga Lake Park</a> </br>
    <strong>Start Time:</strong> 6:09 pm</br>
  </p>
</div>
</body></html>`;

/** Minimal HTML with no em-event-single container */
const EMPTY_HTML = `<html><body><div>No event content</div></body></html>`;

// ── parseTrailPageHtml ──

describe("parseTrailPageHtml", () => {
  it("extracts all fields from a complete trail page", () => {
    const result = parseTrailPageHtml(COMPLETE_TRAIL_HTML);
    expect(result.hares).toBe("Strawberry, Zero and Hose");
    expect(result.location).toBe("Behind Marshalls in Fairmount");
    expect(result.locationUrl).toBe("https://maps.app.goo.gl/ZLrp543fnTDXZ4WS7");
    expect(result.hashCash).toBe("$7 (Virgins/first timers are free!)");
    expect(result.theme).toBe("Spring Flours");
    expect(result.onAfter).toBe("Asil's Pub");
    expect(result.date).toBe("2026-03-21");
  });

  it("extracts title from h1", () => {
    const result = parseTrailPageHtml(COMPLETE_TRAIL_HTML);
    expect(result.title).toBe("Trail #822: Spring Flours");
  });

  it("parses 'AKA' start time format (hash humor)", () => {
    const result = parseTrailPageHtml(COMPLETE_TRAIL_HTML);
    expect(result.startTime).toBe("14:09");
  });

  it("extracts the end time from the date line (#2329)", () => {
    const result = parseTrailPageHtml(COMPLETE_TRAIL_HTML);
    expect(result.endTime).toBe("17:09");
  });

  it("falls back to the date-line time when the labeled field is absent (#2328)", () => {
    const html = `<div class="em-event-single">
      <h1>Trail #840: Early Bird</h1>
      <h4>Monday - June 8, 2026 - 11:00 am - 1:00 pm</h4>
      <p><strong>Hares:</strong> Early Riser </br></p>
    </div>`;
    const result = parseTrailPageHtml(html);
    expect(result.startTime).toBe("11:00");
    expect(result.endTime).toBe("13:00");
  });

  it("parses standard start time", () => {
    const result = parseTrailPageHtml(PLAIN_LOCATION_HTML);
    expect(result.startTime).toBe("18:09");
  });

  it("returns undefined for TBD/placeholder fields", () => {
    const result = parseTrailPageHtml(TBD_TRAIL_HTML);
    expect(result.hares).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.locationUrl).toBeUndefined();
  });

  it("still extracts start time from TBD trail", () => {
    const result = parseTrailPageHtml(TBD_TRAIL_HTML);
    expect(result.startTime).toBe("14:09");
  });

  it("handles plain text location without link", () => {
    const result = parseTrailPageHtml(PLAIN_LOCATION_HTML);
    expect(result.location).toBe("Clinton Square, Syracuse");
    expect(result.locationUrl).toBeUndefined();
  });

  it("extracts narrative description before structured fields", () => {
    const result = parseTrailPageHtml(COMPLETE_TRAIL_HTML);
    expect(result.description).toContain("spring flowers");
    expect(result.description).toContain("Mother Nature");
    // Should not contain structured field content
    expect(result.description).not.toContain("Hares:");
    expect(result.description).not.toContain("Hash Cash:");
  });

  it("strips boilerplate from description", () => {
    const result = parseTrailPageHtml(BOILERPLATE_HTML);
    expect(result.description).not.toContain("Please include hash name");
  });

  it("strips Google Maps URLs from description", () => {
    const result = parseTrailPageHtml(BOILERPLATE_HTML);
    expect(result.description).not.toContain("maps.app.goo.gl");
  });

  it("returns empty object for HTML without event container", () => {
    const result = parseTrailPageHtml(EMPTY_HTML);
    expect(result.hares).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.title).toBeUndefined();
  });

  it("extracts hare from singular 'Hare:' label", () => {
    const html = `<div class="em-event-single">
      <strong>Hare:</strong> Solo Runner </br>
    </div>`;
    const result = parseTrailPageHtml(html);
    expect(result.hares).toBe("Solo Runner");
  });

  it("extracts text from span-wrapped values", () => {
    const html = `<div class="em-event-single">
      <strong>Hares:</strong> <span>Wrapped Hare</span> </br>
      <strong>Location:</strong> <em><a href="https://maps.app.goo.gl/test">Nested Link Park</a></em> </br>
    </div>`;
    const result = parseTrailPageHtml(html);
    expect(result.hares).toBe("Wrapped Hare");
    expect(result.location).toBe("Nested Link Park");
  });

  it("extracts correct date even with calendar widget and upcumming trails in container", () => {
    const html = `<div class="em-event-single">
      <h1>Trail #824: Pink Full Moon</h1>
      <h4>Wednesday - April 1, 2026 - 6:09 pm</h4>
      <p>Trail Details TBD</p>
      <p><strong>Hares:</strong> TBD </br></p>
      <p>Saturday - March 21, 2026: Trail #822: Spring Flours
      Saturday - March 28, 2026: Trail #823: TBD</p>
      <p>Today Sun Mon Tue Wed Thu Fri Sat 1 2 3 18 19 20 21 2:09 PM</p>
    </div>`;
    const result = parseTrailPageHtml(html);
    // Should pick up April 1 from the event's own <p>, NOT March dates from calendar/list
    expect(result.date).toBe("2026-04-01");
  });
});

// ── parseRssItems ──

describe("parseRssItems", () => {
  it("extracts items from RSS XML", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>SOH4 Trails</title>
    <item>
      <title>Trail #825 – Summer Kick-Off</title>
      <link>https://www.soh4.com/trails/825/</link>
    </item>
    <item>
      <title>Trail #824 – Memorial Day Hash</title>
      <link>https://www.soh4.com/trails/824/</link>
    </item>
  </channel>
</rss>`;

    const items = parseRssItems(xml);
    expect(items).toHaveLength(2);
    expect(items[0].url).toBe("https://www.soh4.com/trails/825/");
    expect(items[0].title).toBe("Trail #825 – Summer Kick-Off");
    expect(items[1].url).toBe("https://www.soh4.com/trails/824/");
  });

  it("skips items without links", () => {
    const xml = `<rss><channel><item><title>No Link</title></item></channel></rss>`;
    const items = parseRssItems(xml);
    expect(items).toHaveLength(0);
  });
});

// ── extractTrailNumber ──

describe("extractTrailNumber", () => {
  it("extracts number from standard trail URL", () => {
    expect(extractTrailNumber("https://www.soh4.com/trails/821/")).toBe(821);
  });

  it("extracts number without trailing slash", () => {
    expect(extractTrailNumber("https://www.soh4.com/trails/825")).toBe(825);
  });

  it("returns undefined for non-trail URL", () => {
    expect(extractTrailNumber("https://www.soh4.com/about/")).toBeUndefined();
  });
});

// ── SOH4Adapter.fetch (title placeholder + endTime/cost routing) ──

describe("SOH4Adapter.fetch", () => {
  beforeEach(() => vi.clearAllMocks());

  function mockFeedAndTrails(items: Array<{ url: string; html: string }>) {
    const rss = `<?xml version="1.0"?><rss><channel>${items
      .map((i) => `<item><title>Trail</title><link>${i.url}</link></item>`)
      .join("")}</channel></rss>`;
    mockedSafeFetch.mockImplementation((url: string) => {
      const u = String(url);
      let html = rss;
      if (u.includes("/feed/")) {
        html = rss;
      } else {
        const hit = items.find((i) => u.startsWith(i.url));
        html = hit ? hit.html : "";
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        statusText: "OK",
        text: () => Promise.resolve(html),
        headers: new Headers({ "content-type": "text/html" }),
      } as Response);
    });
  }

  it("populates endTime + cost on Event fields, not in description (#2329)", async () => {
    mockFeedAndTrails([{ url: "https://www.soh4.com/trails/822/", html: COMPLETE_TRAIL_HTML }]);
    const result = await new SOH4Adapter().fetch(soh4Source());
    const e = result.events.find((ev) => ev.runNumber === 822);
    expect(e?.startTime).toBe("14:09");
    expect(e?.endTime).toBe("17:09");
    expect(e?.cost).toBe("$7 (Virgins/first timers are free!)");
    expect(e?.description).not.toContain("Hash Cash");
    expect(e?.title).toBe("Spring Flours");
  });

  it.each([
    ["Asil's Pub", "Asil's Pub", false],
    ["TBD", null, false],
    ["TBD - maybe Asil's Pub", null, true],
  ])("reads On-After %j as %j; only undecided text stays in the description (#4007)", async (value, onAfter, inDescription) => {
    mockFeedAndTrails([{ url: "https://www.soh4.com/trails/822/", html: COMPLETE_TRAIL_HTML.replace("Asil's Pub", value) }]);
    const [event] = (await new SOH4Adapter().fetch(soh4Source())).events;
    expect(event.onAfter).toBe(onAfter);
    expect(event.description?.includes("On-After:")).toBe(inDescription);
    expect(event.description).toContain("Theme: Spring Flours");
  });

  it("leaves the stored on-after alone when the page has no On-After line", async () => {
    mockFeedAndTrails([{ url: "https://www.soh4.com/trails/822/", html: COMPLETE_TRAIL_HTML.replace(/<strong>On-After:.*/, "") }]);
    const [event] = (await new SOH4Adapter().fetch(soh4Source())).events;
    expect(event.onAfter).toBeUndefined();
  });

  it("synthesizes the default title when the source title is a placeholder (#2327)", async () => {
    mockFeedAndTrails([{ url: "https://www.soh4.com/trails/825/", html: TBD_TRAIL_HTML }]);
    const result = await new SOH4Adapter().fetch(soh4Source());
    const e = result.events.find((ev) => ev.runNumber === 825);
    expect(e?.title).toBe("SOH4 Trail #825"); // not "TBD"
  });
});

describe("cleanTrailTitle", () => {
  it("strips the legacy 'Trail #NNN:' prefix", () => {
    expect(cleanTrailTitle("Trail #836: A Romp around Solvay !!!!")).toBe("A Romp around Solvay !!!!");
    expect(cleanTrailTitle("Trail 833: Donut Holes Trail")).toBe("Donut Holes Trail");
  });

  it("strips the post-relaunch 'NNN – Name' prefix (en dash or entity)", () => {
    expect(cleanTrailTitle("869 – Beaver Moon")).toBe("Beaver Moon");
    expect(cleanTrailTitle("869 &#8211; Beaver Moon")).toBe("Beaver Moon");
    expect(cleanTrailTitle("867 - Pickle Trail")).toBe("Pickle Trail");
  });

  it("strips the doubled prefix the relaunched theme renders", () => {
    expect(cleanTrailTitle("Trail #868: 868 – Yellow Jackets")).toBe("Yellow Jackets");
    expect(cleanTrailTitle("Trail #870: 870")).toBeUndefined();
  });

  it("returns undefined for a bare run-number heading", () => {
    expect(cleanTrailTitle("870")).toBeUndefined();
    expect(cleanTrailTitle("#891")).toBeUndefined();
  });

  it("returns undefined for placeholder names", () => {
    expect(cleanTrailTitle("Trail #836: TBD")).toBeUndefined();
    expect(cleanTrailTitle(undefined)).toBeUndefined();
  });

  it("keeps a title that merely starts with a year", () => {
    expect(cleanTrailTitle("2026 Pride Parade")).toBe("2026 Pride Parade");
  });
});
