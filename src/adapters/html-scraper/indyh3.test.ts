import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import { parseIndyDate, parseIndyTime, parseIndyCard, parseIndyDetail, IndyH3Adapter } from "./indyh3";
import * as safeFetchModule from "../safe-fetch";

describe("parseIndyDate", () => {
  it("parses a full human date", () => {
    expect(parseIndyDate("Friday, April 10, 2026")).toBe("2026-04-10");
  });
  it("handles no leading day-of-week", () => {
    expect(parseIndyDate("April 10, 2026")).toBe("2026-04-10");
  });
  it("returns null on unparseable input", () => {
    expect(parseIndyDate("next friday")).toBeNull();
  });
});

describe("parseIndyTime", () => {
  it("parses 12-hour PM", () => {
    expect(parseIndyTime("5:00 PM")).toBe("17:00");
  });
  it("parses noon correctly", () => {
    expect(parseIndyTime("12:00 PM")).toBe("12:00");
  });
  it("parses midnight correctly", () => {
    expect(parseIndyTime("12:00 AM")).toBe("00:00");
  });
  it("handles missing minutes", () => {
    expect(parseIndyTime("7 PM")).toBe("19:00");
  });
});

describe("parseIndyCard", () => {
  const sampleHtml = `
    <div class="ht-upcoming-card">
      <h3>Hash #1119: IndyScent Prom - Spy vs Spy 2026 - Initial Contact</h3>
      <div><strong>📅 Date:</strong> Friday, April 10, 2026</div>
      <div><strong>⏰ Time:</strong> 5:00 PM</div>
      <div><strong>🐇 Hares:</strong> <em>TBD</em></div>
      <div>
        <a href="https://indyhhh.com/hashes/hash-1119-indy-prom-pre-lube/">View Full Details</a>
      </div>
    </div>
    <div class="ht-upcoming-card">
      <h3>Hash #1122: Untrimmed Bush THICC Moon Trail</h3>
      <div><strong>📅 Date:</strong> Friday, April 17, 2026</div>
      <div><strong>⏰ Time:</strong> 7:00 PM</div>
      <div><strong>🐇 Hares:</strong> Shaggy</div>
    </div>
  `;

  it("parses a complete card", () => {
    const $ = cheerio.load(sampleHtml);
    const event = parseIndyCard(
      $(".ht-upcoming-card").first() as cheerio.Cheerio<never>,
      $,
      [],
      "indyh3",
      "https://indyhhh.com",
    );
    expect(event).toMatchObject({
      date: "2026-04-10",
      startTime: "17:00",
      kennelTags: ["indyh3"],
      runNumber: 1119,
      title: "IndyScent Prom - Spy vs Spy 2026 - Initial Contact",
      sourceUrl: "https://indyhhh.com/hashes/hash-1119-indy-prom-pre-lube/",
    });
    expect(event?.hares).toBeUndefined(); // TBD → stripPlaceholder
  });

  it("routes THICC events via kennelPatterns", () => {
    const $ = cheerio.load(sampleHtml);
    const event = parseIndyCard(
      $(".ht-upcoming-card").eq(1) as cheerio.Cheerio<never>,
      $,
      [[/THICC/i, "thicch3"]],
      "indyh3",
      "https://indyhhh.com",
    );
    expect(event?.kennelTags[0]).toBe("thicch3");
    expect(event?.runNumber).toBe(1122);
    expect(event?.hares).toBe("Shaggy");
  });

  // ── #1352: bare "THICC Moon" title (no surrounding descriptor) must emit + route ──
  it("(#1352) parses bare 'THICC Moon' cards (issue body shape) and routes to thicch3", () => {
    // Three cards mirroring runs #1125, #1128, #1134 from the issue body.
    const html = `
      <div class="ht-upcoming-card">
        <h3>Hash #1125: THICC Moon</h3>
        <div><strong>📅 Date:</strong> Sunday, May 17, 2026</div>
        <div><strong>⏰ Time:</strong> 7:00 PM</div>
        <div><strong>🐇 Hares:</strong> NEEEEERRRRRD! / Sheiße Superveiße</div>
        <a href="https://indyhhh.com/hashes/hash-1125-thicc-moon/">View</a>
      </div>
      <div class="ht-upcoming-card">
        <h3>Hash #1128: THICC Moon</h3>
        <div><strong>📅 Date:</strong> Monday, June 15, 2026</div>
        <div><strong>⏰ Time:</strong> 7:00 PM</div>
        <div><strong>🐇 Hares:</strong> Someone</div>
        <a href="https://indyhhh.com/hashes/hash-1128-thicc-moon/">View</a>
      </div>
      <div class="ht-upcoming-card">
        <h3>Hash #1134: THICC Moon</h3>
        <div><strong>📅 Date:</strong> Tuesday, July 14, 2026</div>
        <div><strong>⏰ Time:</strong> 7:00 PM</div>
        <div><strong>🐇 Hares:</strong> Another</div>
        <a href="https://indyhhh.com/hashes/hash-1134-thicc-moon/">View</a>
      </div>
    `;
    const $ = cheerio.load(html);
    const cards = $(".ht-upcoming-card").toArray();
    expect(cards).toHaveLength(3);
    const events = cards.map((el) =>
      parseIndyCard(
        $(el) as cheerio.Cheerio<never>,
        $,
        [[/THICC/i, "thicch3"]],
        "indyh3",
        "https://indyhhh.com",
      ),
    );
    expect(events.every((e) => e !== null)).toBe(true);
    expect(events.map((e) => e!.runNumber)).toEqual([1125, 1128, 1134]);
    expect(events.every((e) => e!.kennelTags[0] === "thicch3")).toBe(true);
    expect(events.map((e) => e!.title)).toEqual(["THICC Moon", "THICC Moon", "THICC Moon"]);
    expect(events.map((e) => e!.date)).toEqual(["2026-05-17", "2026-06-15", "2026-07-14"]);
  });

  it("#752: preserves multi-hare comma-separated string", () => {
    const html = `
      <div class="ht-upcoming-card">
        <h3>Hash #1122: Untrimmed Bush THICC Moon Trail</h3>
        <div><strong>📅 Date:</strong> Friday, April 17, 2026</div>
        <div><strong>⏰ Time:</strong> 7:00 PM</div>
        <div><strong>🐇 Hares:</strong> Never Comes, Did We Fuck?</div>
      </div>
    `;
    const $ = cheerio.load(html);
    const event = parseIndyCard(
      $(".ht-upcoming-card").first() as cheerio.Cheerio<never>,
      $,
      [[/THICC/i, "thicch3"]],
      "indyh3",
      "https://indyhhh.com",
    );
    expect(event?.hares).toBe("Never Comes, Did We Fuck?");
  });

  it("returns null when date is missing", () => {
    const html = `
      <div class="ht-upcoming-card">
        <h3>Hash #999: No Date</h3>
        <div><strong>⏰ Time:</strong> 7:00 PM</div>
      </div>
    `;
    const $ = cheerio.load(html);
    const event = parseIndyCard(
      $(".ht-upcoming-card").first() as cheerio.Cheerio<never>,
      $,
      [],
      "indyh3",
      "https://indyhhh.com",
    );
    expect(event).toBeNull();
  });
});

describe("parseIndyDetail", () => {
  // Mirrors the live indyhhh.com /hashes/<slug>/ page (verified 2026-05-10):
  // a heading section repeats `<strong>Start Location:</strong>` with no value,
  // and the body block carries the real value before a `<br>`.
  const sampleDetailHtml = `
    <body>
      <div class="hash-header">
        <strong>Start Location:</strong>
        <link rel="stylesheet" href="https://unpkg.com/leaflet/dist/leaflet.css" />
      </div>
      <p><span><strong>Start Location:</strong> Gravel lot across from Goose the Market <br class="html-br" /><strong>Trail:</strong> ~3.69mi<br class="html-br" /><strong>Shiggy level:</strong> 0.69</span></p>
    </body>
  `;

  it("extracts Start Location from the body block, ignoring the empty heading repeat", () => {
    const result = parseIndyDetail(sampleDetailHtml);
    expect(result.location).toBe("Gravel lot across from Goose the Market");
  });

  it("returns undefined when no Start Location label appears", () => {
    const result = parseIndyDetail(`<p>Just description text, no labels.</p>`);
    expect(result.location).toBeUndefined();
  });

  it("treats TBD/TBA value as undefined", () => {
    const result = parseIndyDetail(
      `<p><strong>Start Location:</strong> TBD<br /><strong>Trail:</strong> 3mi</p>`,
    );
    expect(result.location).toBeUndefined();
  });

  it("decodes HTML entities in the location value", () => {
    const result = parseIndyDetail(
      `<p><strong>Start Location:</strong> Tom &amp; Jerry&#8217;s Pub <br /><strong>Trail:</strong> 3mi</p>`,
    );
    expect(result.location).toBe("Tom & Jerry’s Pub");
  });

  it("falls back to <strong>Where?</strong> for upcoming events", () => {
    // Pre-posted upcoming events have an empty Start Location heading and
    // publish the venue under a Where? label in the description body.
    const html = `
      <div class="hash-header"><strong>Start Location:</strong></div>
      <div><strong>What?</strong> HAH Hash 2026</div>
      <div><strong>Where?</strong> Leonard Park – Speedway, Indiana</div>
    `;
    const result = parseIndyDetail(html);
    expect(result.location).toBe("Leonard Park – Speedway, Indiana");
  });

  it("prefers Start Location over Where? when both have values", () => {
    const html = `
      <p><strong>Where?</strong> Old fallback</p>
      <p><strong>Start Location:</strong> Canonical address</p>
    `;
    const result = parseIndyDetail(html);
    expect(result.location).toBe("Canonical address");
  });

  // ── #1354 detail fold + trail length ──
  it("folds the body into description and lifts a mileage token to trail length", () => {
    const result = parseIndyDetail(sampleDetailHtml);
    expect(result.trailLengthText).toBe("~3.69mi");
    expect(result.trailLengthMinMiles).toBeCloseTo(3.69);
    expect(result.trailLengthMaxMiles).toBeCloseTo(3.69);
    expect(result.description).toContain("Trail: ~3.69mi");
    // Jokey Shiggy value stays in the description — never forced into difficulty.
    expect(result.description).toContain("Shiggy level: 0.69");
  });

  it("folds the div-based body, stripping byline + chrome + inline script", () => {
    // Mirrors the current live X/Cornerstone layout (hash-1126, 2026-06-22).
    const html = `
      <article class="ht_hash_event">
        <h1>Hash #1126: HAH Hash – 2026</h1>
        <p>by <a href="#">Did We Fuck?</a> · March 27, 2026</p>
        <div><strong>📅 Date:</strong> Saturday, May 23, 2026</div>
        <div><strong>🐇 Hares:</strong> 13&quot; Cocktower</div>
        <div><a href="#">🗺️ Get Directions</a></div>
        <div>Trail will traverse through human shiggy. Wear redneck attire! (Note: Not historically a K9-friendly trail.)</div>
        <div><strong>How?</strong> In the greatest redneck attire!</div>
        <div><strong>Where?</strong> Leonard Park – Speedway, Indiana</div>
        <div>ON-AFTER!</div>
        <div>There is an On-After at Tosser&#8217;s place.</div>
        <div><a href="#">Share</a></div>
        <script>var x = "ran 3 miles of junk";</script>
      </article>`;
    const result = parseIndyDetail(html);
    expect(result.location).toBe("Leonard Park – Speedway, Indiana");
    expect(result.description).toContain("Trail will traverse through human shiggy");
    expect(result.description).toContain("ON-AFTER!");
    expect(result.description).toContain("There is an On-After at Tosser’s place.");
    // K9/dog status preserved in prose (not promoted to a typed field).
    expect(result.description).toContain("Not historically a K9-friendly trail");
    // Byline, chrome links, title echo, and inline script are excluded.
    expect(result.description).not.toContain("Did We Fuck?");
    expect(result.description).not.toContain("Get Directions");
    expect(result.description).not.toContain("Share");
    expect(result.description).not.toContain("Hash #1126:");
    expect(result.description).not.toContain("var x");
    // The "3 miles" in the stripped <script> must NOT become a trail length.
    expect(result.trailLengthText).toBeUndefined();
  });

  it("parses a mileage range and rejects implausible distances", () => {
    const range = parseIndyDetail(`<div>Trail: 3-5 miles of shiggy</div>`);
    expect(range.trailLengthText).toBe("3-5 miles");
    expect(range.trailLengthMinMiles).toBe(3);
    expect(range.trailLengthMaxMiles).toBe(5);
    // 50 miles is implausible for a trail (> 15) — not promoted.
    expect(parseIndyDetail(`<div>We have run 50 miles total this year</div>`).trailLengthText).toBeUndefined();
  });

  it("returns no description for a skeleton event (only filtered metadata)", () => {
    const html = `
      <article class="ht_hash_event">
        <h1>Hash #1130: NASH Hash</h1>
        <p>by Someone · March 27, 2026</p>
        <div><strong>📅 Date:</strong> Thursday, July 2, 2026</div>
        <div><strong>⏰ Time:</strong> 6:30 PM</div>
        <div><strong>🐇 Hares:</strong> TBD</div>
      </article>`;
    expect(parseIndyDetail(html).description).toBeUndefined();
  });

  // Live shape of https://indyhhh.com/hashes/hash-1150-holiday-hash/ (2026-12-28).
  const detailsBox = (links: string, startBlock = "") => `
    <article class="ht_hash_event"><div class="post-inner group">
      <h1 class="post-title entry-title">Hash #1150: Holiday Hash</h1>
      <p class="post-byline">by <span class="vcard author">Some Hasher</span> · <span class="published">November 9, 2026</span></p>
      <div class="entry-inner">
        <div class="ht-event-details"><div style="margin-bottom: 8px;"><strong>📅 Date:</strong> Saturday, December 19, 2026</div><div style="margin-bottom: 8px;"><strong>⏰ Time:</strong> 3:00 PM</div><div style="margin-bottom: 8px;"><strong>🐇 Hares:</strong> Hare One, Hare Two</div><div style="margin-top: 15px; margin-bottom: 10px;"><strong>🔗 External Links:</strong><div style="display: flex; gap: 10px;">${links}</div></div>${startBlock}</div>`;
  const FB_BUTTON = `<a href="https://www.facebook.com/events/1098357769640826/" target="_blank">Facebook Event</a>`;
  const REGO_BUTTON = `<a href="https://hashrego.com/events/indyscent-holiday-hash-2026-2026" target="_blank">Hashrego Link</a>`;
  const startBlock = (destination: string) => `
        <div style="margin-top: 20px;">
            <strong>Start Location:</strong>
            <div id="public_hash_map_1217" style="height: 250px;"></div>
            <div style="display: flex; gap: 10px;">
                <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${destination}" target="_blank">
                    🗺️ Get Directions
                </a>
                <a href="data:text/calendar;charset=utf-8,BEGIN%3AVCALENDAR" download="hash-1150.ics">📅 Add to Calendar</a>
            </div>
        </div>`;
  const CLOSE = `</div></div></article>`;

  it("#4068: keeps the External Links buttons out of the description and returns them as links", () => {
    const html =
      detailsBox(FB_BUTTON + REGO_BUTTON, startBlock("39.8696380%2C-86.0838890")) +
      `<p>‘Tis the season to go hashing!</p><p>🎄 The Trail<br>Hares are wrapping up a proper holiday trail.</p>` +
      CLOSE;
    const result = parseIndyDetail(html);
    expect(result.description).toBe("‘Tis the season to go hashing!\n🎄 The Trail\nHares are wrapping up a proper holiday trail.");
    expect(result.externalLinks).toEqual([
      { url: "https://www.facebook.com/events/1098357769640826/", label: "Facebook" },
      { url: "https://hashrego.com/events/indyscent-holiday-hash-2026-2026", label: "Hash Rego" },
    ]);
  });

  it("#4068: a page with nothing but the External Links buttons has no description", () => {
    const result = parseIndyDetail(detailsBox(FB_BUTTON) + CLOSE);
    // null, not undefined: the event page was read and has no body, so stored labels go.
    expect(result.description).toBeNull();
    expect(result.externalLinks).toEqual([
      { url: "https://www.facebook.com/events/1098357769640826/", label: "Facebook" },
    ]);
    expect(result.latitude).toBeUndefined();
    expect(result.locationUrl).toBeUndefined();
  });

  it("#4067: reads the start point from the Get Directions link", () => {
    const result = parseIndyDetail(detailsBox(FB_BUTTON, startBlock("39.8696380%2C-86.0838890")) + CLOSE);
    expect(result.latitude).toBe(39.869638);
    expect(result.longitude).toBe(-86.083889);
    expect(result.locationUrl).toBe("https://www.google.com/maps/dir/?api=1&destination=39.8696380%2C-86.0838890");
    // The empty "Start Location:" heading and the buttons under it are no description.
    expect(result.description).toBeNull();
    expect(result.location).toBeUndefined();
  });

  it.each(["0%2C0", "0.0000000%2C0.0000000", ""])("#4067: a %s destination is no start point", (destination) => {
    const result = parseIndyDetail(detailsBox(FB_BUTTON, startBlock(destination)) + CLOSE);
    expect(result.latitude).toBeUndefined();
    expect(result.longitude).toBeUndefined();
    expect(result.locationUrl).toBeUndefined();
  });
});

describe("IndyH3Adapter.fetch detail enrichment", () => {
  const card = (n: number, slug: string) => `
    <div class="ht-upcoming-card"><h3><a href="https://indyhhh.com/hashes/${slug}/">Hash #${n}: Run ${n}</a></h3>
      <div><strong>📅 Date:</strong> Friday, January 1, 2027</div><div><strong>⏰ Time:</strong> 1:00 PM</div>
      <div><strong>🐇 Hares:</strong> Hare One</div></div>`;
  const page = (inner: string) =>
    `<article class="ht_hash_event"><h1>Hash #1: Run</h1><div class="ht-event-details"><div><strong>📅 Date:</strong> Friday, January 1, 2027</div>${inner}</div></article>`;
  const LINKS = `<div><strong>🔗 External Links:</strong><div><a href="https://www.facebook.com/events/1129334016123536/">Facebook Event</a></div></div>`;
  const START = `<div><strong>Start Location:</strong><div id="map"></div><div><a href="https://www.google.com/maps/dir/?api=1&amp;destination=39.7824711%2C-86.1360145">🗺️ Get Directions</a></div></div>`;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T20:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("#4068/#4067: clears a label-only description, keeps the links, and passes the start point on", async () => {
    const list = { content: { rendered: card(1151, "hash-1151-a") + card(1152, "hash-1152-b") + card(1153, "hash-1153-c") + card(1154, "hash-1154-d") } };
    vi.spyOn(safeFetchModule, "safeFetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/wp-json/")) return new Response(JSON.stringify(list), { status: 200 });
      if (u.includes("hash-1151-a")) return new Response(page(LINKS), { status: 200 });
      if (u.includes("hash-1152-b")) return new Response(page(LINKS + START), { status: 200 });
      if (u.includes("hash-1154-d")) return new Response("<html><body><script>challenge()</script></body></html>", { status: 200 });
      return new Response("gone", { status: 404 });
    });
    const result = await new IndyH3Adapter().fetch(
      { id: "s", url: "https://indyhhh.com/upcumming-hashes/", config: { defaultKennelTag: "indyh3" } } as never,
      { days: 90 },
    );
    const byRun = new Map(result.events.map((e) => [e.runNumber, e]));

    const labelsOnly = byRun.get(1151)!;
    expect(labelsOnly.description).toBeNull();
    expect(labelsOnly.externalLinks).toEqual([
      { url: "https://www.facebook.com/events/1129334016123536/", label: "Facebook" },
    ]);
    expect(labelsOnly).not.toHaveProperty("latitude");

    const withStart = byRun.get(1152)!;
    expect(withStart.latitude).toBe(39.7824711);
    expect(withStart.longitude).toBe(-86.1360145);
    expect(withStart.locationUrl).toContain("destination=39.7824711%2C-86.1360145");

    // A page that could not be read says nothing: the stored description is kept.
    expect(byRun.get(1153)).not.toHaveProperty("description");
    // Nor does a 200 with no event on it (an empty shell): no details box, no clear.
    expect(byRun.get(1154)).not.toHaveProperty("description");
    expect(result.errors).toEqual([]);
  });
});
