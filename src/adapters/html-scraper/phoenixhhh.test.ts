import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import {
  fetchEventDetail,
  buildMonthFormData,
  parseEventFromItem,
  PHOENIX_HARE_PATTERNS,
  PhoenixHHHAdapter,
  extractVenueFromDescription,
  parseTimeRangeEnd,
  extractHashCash,
  extractDogFriendly,
  cleanPhoenixDescription,
  normalizePhoenixDetailBlock,
  readHashCash,
  extractOnAfter,
  extractWhere,
} from "./phoenixhhh";
import { extractHashRunNumber } from "../utils";
import { extractHares } from "../hare-extraction";
import { SOURCES } from "../../../prisma/seed-data/sources";

// ── Sample HTML fixtures ──

const SAMPLE_EVENT_WITH_IMAGE = `
<div class="em-item em-event">
  <div class="em-item-image">
    <img src="/img/lbh-run.jpg" alt="Lost Boobs Hash #452 Run to the Hills" />
  </div>
  <div class="em-item-meta-line em-event-date">Monday - 03/02/2026</div>
  <div class="em-item-meta-line em-event-time">6:30 pm - 9:30 pm</div>
  <div class="em-item-meta-line em-event-location"><a href="/venues/downtown-park">Downtown Park</a></div>
  <div class="em-item-desc">
    <p>Hare: Toe Jam &amp; Earl</p>
    <p>Hash Cash: $5</p>
    <p>Trail is A to B, 4-5 miles.</p>
  </div>
  <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=lost-boobs-hash-452-run-to-the-hills">Read More</a>
</div>`;

const SAMPLE_EVENT_NO_IMAGE = `
<div class="em-item em-event">
  <div class="em-item-image has-placeholder"></div>
  <div class="em-item-meta-line em-event-date">Wednesday - 03/04/2026</div>
  <div class="em-item-meta-line em-event-time">6:30 pm - 8:30 pm</div>
  <div class="em-item-meta-line em-event-location"><a href="/venues/tempe-park">Tempe Town Lake Park</a></div>
  <div class="em-item-desc">
    <p>Hares: Quick Draw &amp; Slippery When Wet</p>
  </div>
  <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=hump-d-hash-3-4-roses-by-the-stairs">Read More</a>
</div>`;

const SAMPLE_EVENT_WRONG_WAY = `
<div class="em-item em-event">
  <div class="em-item-image">
    <img src="/img/ww.jpg" alt="Wrong Way Hash Saturday Run" />
  </div>
  <div class="em-item-meta-line em-event-date">Saturday - 03/07/2026</div>
  <div class="em-item-meta-line em-event-time">2:00 pm - 5:00 pm</div>
  <div class="em-item-meta-line em-event-location"><a href="/venues/papago">Papago Park</a></div>
  <div class="em-item-desc">
    <p>Hare: Desert Rat</p>
  </div>
  <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=wrong-way-hash-saturday-run">Read More</a>
</div>`;

const SAMPLE_EVENT_FDTDD = `
<div class="em-item em-event">
  <div class="em-item-image">
    <img src="/img/fdtdd.jpg" alt="FDTDD March Night Run" />
  </div>
  <div class="em-item-meta-line em-event-date">Friday - 03/13/2026</div>
  <div class="em-item-meta-line em-event-time">7:00 pm - 11:00 pm</div>
  <div class="em-item-meta-line em-event-location"><a href="/venues/south-mtn">South Mountain</a></div>
  <div class="em-item-desc">
    <p>This is the FDTDD monthly night hash.</p>
  </div>
  <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=fdtdd-march-night-run">Read More</a>
</div>`;

const SAMPLE_EVENT_NO_DATE = `
<div class="em-item em-event">
  <div class="em-item-image has-placeholder"></div>
  <div class="em-item-meta-line em-event-date">TBD</div>
  <div class="em-item-meta-line em-event-time">6:30 pm</div>
  <div class="em-item-desc"><p>Coming soon!</p></div>
  <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=tbd-event">Read More</a>
</div>`;

// Multi-day event with a long-form date range (#1473 — Annual Whiskey Row
// Hash Campout shape on the live calendar). The adapter must take the FIRST
// embedded MM/DD/YYYY, which is the event start date — handing the full
// range string to chrono would be ambiguous.
const SAMPLE_EVENT_MULTI_DAY = `
<div class="em-item em-event">
  <div class="em-item-image"></div>
  <div class="em-item-info">
    <div class="em-item-name"><a href="https://www.phoenixhhh.org/?event=campout">Annual Campout</a></div>
    <div class="em-item-meta">
      <div class="em-item-meta-line em-event-date">Thursday - 04/30/2026 - Sunday - 05/03/2026</div>
      <div class="em-item-meta-line em-event-time">2:00 pm</div>
    </div>
    <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=campout">Read More</a>
  </div>
</div>`;

// Live HTML captured from the Events Manager calendar (#1473). The plugin
// renders some events in the compact `D MMM YY` row form instead of the
// long `Weekday - MM/DD/YYYY` form. Prior to the fix, half of every month's
// grid failed `Could not extract date from event item` parse errors.
const SAMPLE_EVENT_COMPACT_DATE = `
<div class="em-item em-event">
  <div class="em-item-image has-placeholder">
    <div class="em-item-image-placeholder">
      <div class="date"><span class="day">27</span><span class="month">Apr</span></div>
    </div>
  </div>
  <div class="em-item-info">
    <div class="em-item-name"><a href="https://www.phoenixhhh.org/?event=lbh-741">LBH #741</a></div>
    <div class="em-item-meta">
      <div class="em-item-meta-line em-event-date em-event-meta-datetime"><span class="em-icon em-icon-calendar"></span><span>27 Apr 26</span></div>
      <div class="em-item-meta-line em-event-time"><span>6:30 pm</span></div>
      <div class="em-item-meta-line em-event-location em-event-meta-location"><a href="https://maps.google.com/?q=Groggys">Groggy's</a></div>
    </div>
    <div class="em-item-desc">Join us for the 741st running of LBH! Hare: Crayon.</div>
    <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=lbh-741">More Info</a>
  </div>
</div>`;

const DEFAULT_CONFIG = {
  kennelPatterns: [
    ["^LBH\\b|Lost Boobs", "LBH"],
    ["Hump D", "Hump D"],
    ["Wrong Way", "Wrong Way"],
    ["Dusk.*Down|FDTDD", "FDTDD"],
  ] as [string, string][],
  defaultKennelTag: "Wrong Way",
};

function makeCompiledPatterns(config: typeof DEFAULT_CONFIG) {
  return config.kennelPatterns.map(([pattern, tag]) => [
    new RegExp(pattern, "im"),
    tag,
  ] as [RegExp, string]);
}

// ── buildMonthFormData ──

describe("buildMonthFormData", () => {
  it("builds correct form data", () => {
    const params = buildMonthFormData(3, 2026, 21);
    expect(params.get("em_ajax")).toBe("1");
    expect(params.get("ajaxCalendar")).toBe("1");
    expect(params.get("full")).toBe("1");
    expect(params.get("scope")).toBe("all");
    expect(params.get("page_id")).toBe("21");
    expect(params.get("event_archetype")).toBe("event");
    expect(params.get("orderby")).toBe("event_start");
    expect(params.get("month")).toBe("3");
    expect(params.get("year")).toBe("2026");
  });

  it("uses custom pageId", () => {
    const params = buildMonthFormData(1, 2025, 42);
    expect(params.get("page_id")).toBe("42");
  });
});

// ── parseEventFromItem ──

describe("parseEventFromItem", () => {
  it("extracts title from img alt attribute", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event).not.toBeNull();
    expect(event!.title).toBe("Lost Boobs Hash #452 Run to the Hills");
  });

  it("returns undefined title when no image (title fetched from detail page later)", () => {
    const $ = cheerio.load(SAMPLE_EVENT_NO_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event).not.toBeNull();
    expect(event!.title).toBeUndefined();
    // sourceUrl should still be set for later title fetch
    expect(event!.sourceUrl).toContain("phoenixhhh.org");
  });

  it("extracts date from MM/DD/YYYY format", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.date).toBe("2026-03-02");
  });

  it("takes the start date from a multi-day long-form range (#1473)", () => {
    // "Thursday - 04/30/2026 - Sunday - 05/03/2026" must resolve to the
    // first embedded MM/DD/YYYY (event start), not the second.
    const $ = cheerio.load(SAMPLE_EVENT_MULTI_DAY);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.date).toBe("2026-04-30");
  });

  it("extracts date from compact `D MMM YY` Events Manager row form (#1473)", () => {
    // The Events Manager plugin renders calendar rows in two formats —
    // the long `Weekday - MM/DD/YYYY` shape and the compact `D MMM YY`
    // shape (e.g. "27 Apr 26"). Pre-fix, the latter failed the regex
    // and ~half the month's grid was dropped as "Could not extract date".
    const $ = cheerio.load(SAMPLE_EVENT_COMPACT_DATE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event).not.toBeNull();
    expect(event!.date).toBe("2026-04-27");
    expect(event!.startTime).toBe("18:30");
    expect(event!.location).toBe("Groggy's");
  });

  it("extracts start time", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.startTime).toBe("18:30");
  });

  it("extracts end time from the time range (#1348)", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.endTime).toBe("21:30");
  });

  it("leaves endTime undefined when the time meta has no range (#1348)", () => {
    const $ = cheerio.load(SAMPLE_EVENT_COMPACT_DATE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.startTime).toBe("18:30");
    expect(event!.endTime).toBeUndefined();
  });

  it("extracts location", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.location).toBe("Downtown Park");
  });

  it("extracts hares from description", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.hares).toBe("Toe Jam & Earl");
  });

  it("extracts description", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.description).toContain("Hash Cash: $5");
    expect(event!.description).toContain("Trail is A to B");
  });

  it("builds source URL from read-more link", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.sourceUrl).toBe(
      "https://www.phoenixhhh.org/?event=lost-boobs-hash-452-run-to-the-hills",
    );
  });

  it("returns null when date cannot be parsed", () => {
    const $ = cheerio.load(SAMPLE_EVENT_NO_DATE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event).toBeNull();
  });
});

// ── Kennel pattern matching ──

describe("kennel pattern matching", () => {
  it("matches Lost Boobs to LBH tag", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WITH_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.kennelTags[0]).toBe("LBH");
  });

  it("uses defaultKennelTag when no title available for pattern matching", () => {
    const $ = cheerio.load(SAMPLE_EVENT_NO_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    // No title means no pattern match — falls back to defaultKennelTag
    expect(event!.kennelTags[0]).toBe("Wrong Way");
  });

  it("matches Wrong Way from img alt", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WRONG_WAY);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.kennelTags[0]).toBe("Wrong Way");
  });

  it("matches FDTDD from title", () => {
    const $ = cheerio.load(SAMPLE_EVENT_FDTDD);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.kennelTags[0]).toBe("FDTDD");
  });

  it("falls back to defaultKennelTag for unrecognized events", () => {
    const html = SAMPLE_EVENT_WITH_IMAGE.replace(
      "Lost Boobs Hash #452 Run to the Hills",
      "Special Annual Event",
    );
    const $ = cheerio.load(html);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.kennelTags[0]).toBe("Wrong Way");
  });
});

// ── Hare extraction from description ──

describe("hare extraction", () => {
  it("extracts multiple hares with Hares: prefix", () => {
    const $ = cheerio.load(SAMPLE_EVENT_NO_IMAGE);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.hares).toBe("Quick Draw & Slippery When Wet");
  });

  it("extracts single hare with Hare: prefix", () => {
    const $ = cheerio.load(SAMPLE_EVENT_WRONG_WAY);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.hares).toBe("Desert Rat");
  });

  // #1651 — Wrong Way descriptions occasionally collapse to a single line
  // with no `<p>` boundary between labeled fields. The hare-pattern
  // terminator must stop at `Bring:` (and friends), not just `Who:` /
  // `What:` etc. — otherwise haresText trails into the rest of the body.
  it("stops hare capture at Bring: in single-line description (#1651)", () => {
    const single = "Hares: Probably you! Bring: H20, a whistle, and head(!)lamp. Beer on trail is provided.";
    expect(extractHares(single, PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Probably you!");
  });

  it("stops hare capture at Cost: / Hash Cash: / Location: / Start: (#1651)", () => {
    expect(extractHares("Hares: Foo Bar Hash Cash: $5", PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Foo Bar");
    expect(extractHares("Hares: Foo Bar Cost: free", PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Foo Bar");
    expect(extractHares("Hares: Foo Bar Location: Park", PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Foo Bar");
    expect(extractHares("Hares: Foo Bar Start: 6:30pm", PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Foo Bar");
    expect(extractHares("Hares: Foo Bar On On: Pub", PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Foo Bar");
  });

  it("returns undefined when no hares in description", () => {
    const $ = cheerio.load(SAMPLE_EVENT_FDTDD);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.hares).toBeUndefined();
  });
});

// ── Venue extraction from description (#1651) ──

describe("extractVenueFromDescription (#1651)", () => {
  it("extracts venue from `Location: <venue>` single line", () => {
    expect(extractVenueFromDescription("Hares: Foo Bar\nLocation: Roses by the Stairs Brewing\nStart: 7pm"))
      .toBe("Roses by the Stairs Brewing");
  });

  it("extracts venue from bare `Location` label on its own line", () => {
    expect(extractVenueFromDescription("Hares: Foo Bar\nLocation\nRoses by the Stairs Brewing\n"))
      .toBe("Roses by the Stairs Brewing");
  });

  it("extracts venue from `Location:\\n<venue>` (colon on label line, value on next line)", () => {
    // Shape between Shape 1 and Shape 2: colon sits on the label line but
    // no value follows on the same line. Pre-Codex-review-fix neither
    // regex matched this; now Shape 2's optional `:?` covers it.
    expect(extractVenueFromDescription("Hares: Foo Bar\nLocation:\nRoses by the Stairs Brewing"))
      .toBe("Roses by the Stairs Brewing");
  });

  it("returns undefined when no Location label", () => {
    expect(extractVenueFromDescription("Hares: Foo Bar\nHash Cash: $5")).toBeUndefined();
  });

  it("returns undefined when Location is followed by a blank line", () => {
    // A bare `Location` label followed by a blank line (then content) has no
    // adjacent venue on the next line — Shape 2's `\n([^\n]+)` requires a
    // non-newline char immediately after the label-line newline.
    expect(extractVenueFromDescription("Location\n\nNext block")).toBeUndefined();
  });

  it("returns undefined when ONLY a `Location:` label appears with no following non-blank line", () => {
    // Trailing-only label, end of description.
    expect(extractVenueFromDescription("Hares: Foo\nLocation:")).toBeUndefined();
    expect(extractVenueFromDescription("Hares: Foo\nLocation: ")).toBeUndefined();
  });

  it("stops at next labeled section when trailing labels share the Location line (#1695 codex P1)", () => {
    // Codex P1 on PR #1695: when a scribe packs trailing sections onto
    // the same line as `Location:` (common when the prelude is `<p>`-
    // separated but the venue line concatenates `Location: X Time: Y
    // Hash Cash: Z`), the pre-fix `[^\n]+` capture absorbed the rest.
    // `parseEventFromItem` prefers `venue ?? metaLocation`, so the
    // polluted string overwrote the cleaner meta-line location value.
    expect(
      extractVenueFromDescription(
        "Hares: Probably you!\nBring: H20\nLocation: Roses by the Stairs Brewing Time: 6:30 PM Hash Cash: $5",
      ),
    ).toBe("Roses by the Stairs Brewing");
  });

  it("stops at end-of-string when no terminator label follows (single-line)", () => {
    expect(extractVenueFromDescription("Location: Roses by the Stairs Brewing")).toBe(
      "Roses by the Stairs Brewing",
    );
  });

  it("matches Location label padded with non-breaking spaces (#1702 gemini medium)", () => {
    // WordPress / TinyMCE pad bare labels with NBSP that survives
    // `stripHtmlTags`. Plain `.trim()` doesn't catch ` `.
    const nbsp = " ";
    expect(
      extractVenueFromDescription(`Hares: Foo\n${nbsp}Location${nbsp}\nRoses by the Stairs Brewing`),
    ).toBe("Roses by the Stairs Brewing");
  });
});

describe("parseEventFromItem — prefers description venue over city meta (#1651)", () => {
  it("uses Location: <venue> from description over generic city meta", () => {
    const html = `
      <div class="em-item em-event">
        <div class="em-item-image"></div>
        <div class="em-item-meta-line em-event-date">Saturday - 03/07/2026</div>
        <div class="em-item-meta-line em-event-time">2:00 pm</div>
        <div class="em-item-meta-line em-event-location">Phoenix</div>
        <div class="em-item-desc">
          <p>Hares: Probably you!</p>
          <p>Bring: H20, a whistle</p>
          <p>Location: Roses by the Stairs Brewing</p>
        </div>
        <a class="em-item-read-more" href="/?event=wrong-way">Read More</a>
      </div>`;
    const $ = cheerio.load(html);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.location).toBe("Roses by the Stairs Brewing");
    expect(event!.hares).toBe("Probably you!");
  });

  it("falls back to meta-line city when description has no Location label", () => {
    const html = `
      <div class="em-item em-event">
        <div class="em-item-meta-line em-event-date">Saturday - 03/07/2026</div>
        <div class="em-item-meta-line em-event-location">Tempe Town Lake Park</div>
        <div class="em-item-desc"><p>Hare: Foo</p></div>
      </div>`;
    const $ = cheerio.load(html);
    const $item = $(".em-item").first();
    const compiled = makeCompiledPatterns(DEFAULT_CONFIG);
    const event = parseEventFromItem($item, $, DEFAULT_CONFIG, compiled);

    expect(event!.location).toBe("Tempe Town Lake Park");
  });
});

// ── runNumber extraction (#1211) ──

describe("extractHashRunNumber (#1211 Wrong Way URL-slug fix)", () => {
  it("extracts run number from 'Kennel #NNN: Trail' title", () => {
    expect(extractHashRunNumber("Wrong Way #1156: Master Shake n' Baker")).toBe(1156);
  });

  it("extracts run number with whitespace after #", () => {
    expect(extractHashRunNumber("Wrong Way # 1156")).toBe(1156);
  });

  it("returns undefined for ambiguous mid-token alphanumeric", () => {
    // Mirrors the GCal #1147 delimiter guard — "#30X?" is the kennel saying
    // run number unknown.
    expect(extractHashRunNumber("Wrong Way #30X?")).toBeUndefined();
  });

  it("returns undefined when no run number present", () => {
    expect(extractHashRunNumber("Wrong Way Trail")).toBeUndefined();
  });

  it("returns undefined for null/empty title", () => {
    expect(extractHashRunNumber(undefined)).toBeUndefined();
    expect(extractHashRunNumber("")).toBeUndefined();
  });
});

describe("parseEventFromItem — runNumber from img-alt title (#1211)", () => {
  it("extracts runNumber from a title containing '#NNN'", () => {
    const html = `
      <div class="em-item em-event">
        <div class="em-item-image">
          <img src="/img/x.jpg" alt="Wrong Way #1156: Master Shake n' Baker" />
        </div>
        <div class="em-item-meta-line em-event-date">Saturday - 05/02/2026</div>
        <div class="em-item-meta-line em-event-time">6:30 pm - 9:30 pm</div>
        <a class="em-item-read-more" href="/?event=wrong-way-1155-need-hares">Read More</a>
      </div>
    `;
    const $ = cheerio.load(html);
    const $item = $(".em-item").first();
    const config = {
      kennelPatterns: [["Wrong Way", "wrong-way"] as [string, string]],
      defaultKennelTag: "wrong-way",
    };
    const compiledPatterns: [RegExp, string][] = [[/Wrong Way/i, "wrong-way"]];
    const event = parseEventFromItem($item, $, config, compiledPatterns);
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(1156);
    // The sourceUrl still contains the stale slug — that's fine; we just
    // don't trust it for runNumber extraction.
    expect(event!.sourceUrl).toContain("wrong-way-1155-need-hares");
  });
});

// ── Adapter validation ──

describe("PhoenixHHHAdapter", () => {
  it("rejects missing config", async () => {
    const adapter = new PhoenixHHHAdapter();
    const source = {
      id: "test",
      url: "https://www.phoenixhhh.org/?page_id=21",
      config: null,
    } as unknown as Source;

    await expect(adapter.fetch(source)).rejects.toThrow(
      "PhoenixHHHAdapter: source.config is null",
    );
  });

  it("rejects config missing kennelPatterns", async () => {
    const adapter = new PhoenixHHHAdapter();
    const source = {
      id: "test",
      url: "https://www.phoenixhhh.org/?page_id=21",
      config: { defaultKennelTag: "Wrong Way" },
    } as unknown as Source;

    await expect(adapter.fetch(source)).rejects.toThrow(
      'missing required config field "kennelPatterns"',
    );
  });

  it("rejects config missing defaultKennelTag", async () => {
    const adapter = new PhoenixHHHAdapter();
    const source = {
      id: "test",
      url: "https://www.phoenixhhh.org/?page_id=21",
      config: { kennelPatterns: [] },
    } as unknown as Source;

    await expect(adapter.fetch(source)).rejects.toThrow(
      'missing required config field "defaultKennelTag"',
    );
  });

  it("has correct type", () => {
    const adapter = new PhoenixHHHAdapter();
    expect(adapter.type).toBe("HTML_SCRAPER");
  });
});

// ── PHOENIX_HARE_PATTERNS (#1472, #1192) ──

describe("PHOENIX_HARE_PATTERNS — list-view extraction", () => {
  it("captures `Hare(s):` after `Harriers!!! ` sentence boundary (#1472)", () => {
    // List-view excerpt: labels run together because <p> tags are collapsed.
    // The Phoenix-scoped patterns allow mid-line `Hare:` after sentence
    // punctuation. The age-restriction line ("Who: People …") must NOT
    // be returned even though the generic default `Who:` catchall would
    // have matched it.
    const desc =
      "Join us for the 744th running of the Lost Boobs Hash House Harriers!!! " +
      "Hare(s): Prostitutor, Just Rick, Just Christin " +
      "Who: People that are at least 21 years old (no exceptions).";
    expect(extractHares(desc, PHOENIX_HARE_PATTERNS as RegExp[])).toBe(
      "Prostitutor, Just Rick, Just Christin",
    );
  });

  it("returns undefined when only an age-restriction `Who:` line is present (#1472)", () => {
    // No Hare label at all — Phoenix patterns must NOT fall back to a
    // generic Who: capture. Returning undefined is the correct behavior;
    // an empty hares field is preferable to the age-restriction prose.
    const desc =
      "Join us for the 745th running. Who: People that are at least 21 years old (no exceptions).";
    expect(extractHares(desc, PHOENIX_HARE_PATTERNS as RegExp[])).toBeUndefined();
  });

  it("captures FDTDD `With your Hares:` mid-paragraph (#1192)", () => {
    const desc =
      'The From Dusk Till Down-Down Hash presents My Bloody Hashentine! ' +
      'With your Hares: Chew Oyster Cult & Cumming to Dinner "The most evil hash …"';
    expect(extractHares(desc, PHOENIX_HARE_PATTERNS as RegExp[])).toBe(
      "Chew Oyster Cult & Cumming to Dinner",
    );
  });

  it("captures FDTDD singular `With your Hare:` (#1192)", () => {
    const desc = "The From Dusk Till Down-Downs Hash presents Foo. With your Hare: Makin' Me Gay …";
    expect(extractHares(desc, PHOENIX_HARE_PATTERNS as RegExp[])).toBe("Makin' Me Gay");
  });

  it("captures literal `With your Hare(s):` parenthesized form (codex P1 follow-up to #1192)", () => {
    // The FDTDD kennel uses three label variants — singular, plural, and the
    // parenthesized `Hare(s):` literal. All three must extract.
    const desc = "The From Dusk Till Down-Downs Hash presents Bar. With your Hare(s): Spermin Williams, 1000 Cock Stare";
    expect(extractHares(desc, PHOENIX_HARE_PATTERNS as RegExp[])).toBe(
      "Spermin Williams, 1000 Cock Stare",
    );
  });

  it("captures `Hare(s):` block on its own line (detail-page <p>-separated form)", () => {
    const desc = "LBH #744\n\nHare(s): Prostitutor, Just Rick, Just Christin\n\nWho: People that are at least 21";
    expect(extractHares(desc, PHOENIX_HARE_PATTERNS as RegExp[])).toBe(
      "Prostitutor, Just Rick, Just Christin",
    );
  });
});

describe("parseEventFromItem — list-view hare fallback uses Phoenix patterns (#1472)", () => {
  it("does not capture `Who:` age-restriction line as hares", () => {
    const html = `
      <div class="em-item em-event">
        <div class="em-item-image"><img src="/img/lbh.jpg" alt="LBH #744 Hares Needed" /></div>
        <div class="em-item-meta-line em-event-date">Monday - 05/18/2026</div>
        <div class="em-item-meta-line em-event-time">6:30 pm</div>
        <div class="em-item-desc">
          <p>Join us for the 744th running of the Lost Boobs Hash House Harriers!!! Hare(s): Prostitutor, Just Rick, Just Christin Who: People that are at least 21 years old (no exceptions).</p>
        </div>
        <a class="em-item-read-more" href="/?event=lbh-744">Read More</a>
      </div>
    `;
    const $ = cheerio.load(html);
    const $item = $(".em-item").first();
    const compiled: [RegExp, string][] = [[/LBH/i, "LBH"]];
    const event = parseEventFromItem(
      $item,
      $,
      { kennelPatterns: [["LBH", "LBH"]], defaultKennelTag: "Wrong Way" },
      compiled,
    );

    expect(event).not.toBeNull();
    expect(event!.hares).toBe("Prostitutor, Just Rick, Just Christin");
    expect(event!.hares).not.toContain("Who:");
    expect(event!.hares).not.toContain("People that are");
  });
});

// ── fetchEventDetail (#1193) ──

const SAMPLE_DETAIL_PAGE_HTML = `
<!DOCTYPE html>
<html>
<head><title>LBH #744 – HashTracks Test</title></head>
<body>
<article>
  <h1 class="entry-title">LBH #744: Hares Needed - Be the Hero We Don't Deserve</h1>
  <div class="entry-content">
    <p><strong>Hare(s):</strong> Prostitutor, Just Rick, Just Christin</p>
    <p><strong>Who:</strong> People that are at least 21 years old (no exceptions).</p>
    <p><strong>What:</strong> A 4-5 mile trail with beer stops.</p>
    <p><strong>Where:</strong> See the location field above.</p>
  </div>
</article>
</body>
</html>`;

describe("fetchEventDetail", () => {
  it("extracts title, full description, and hares from the detail page (#1193)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_DETAIL_PAGE_HTML, { status: 200 }),
    );

    const detail = await fetchEventDetail("https://www.phoenixhhh.org/?event=lbh-744");
    vi.restoreAllMocks();

    expect(detail.title).toContain("LBH #744");
    expect(detail.description).toContain("Prostitutor, Just Rick, Just Christin");
    expect(detail.description).toContain("People that are at least 21 years old");
    // The detail-page description does NOT carry the WordPress `[...]`
    // truncation marker that the list-view excerpt does.
    expect(detail.description).not.toContain("[...]");
    // The hare extraction uses Phoenix-scoped patterns, which means
    // the `Who:` age-restriction line is NOT captured as a hare.
    expect(detail.hares).toBe("Prostitutor, Just Rick, Just Christin");
  });

  it("throws on HTTP error so the post-loop can record the failure", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Not Found", { status: 404 }),
    );
    await expect(fetchEventDetail("https://www.phoenixhhh.org/?event=missing")).rejects.toThrow(/HTTP 404/);
    vi.restoreAllMocks();
  });

  it("propagates network failures so the post-loop can distinguish error modes", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNRESET"));
    await expect(fetchEventDetail("https://www.phoenixhhh.org/?event=any")).rejects.toThrow(/ECONNRESET/);
    vi.restoreAllMocks();
  });

  it("returns null content fields when the detail page lacks `.entry-content`", async () => {
    const html = `<html><body><article><h1 class="entry-title">Bare Page</h1></article></body></html>`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(html, { status: 200 }));
    const detail = await fetchEventDetail("https://www.phoenixhhh.org/?event=bare");
    vi.restoreAllMocks();
    expect(detail.title).toBe("Bare Page");
    expect(detail.description).toBeNull();
    expect(detail.hares).toBeNull();
  });
});

// ── Detail-fetch failures surface in errorDetails (codex follow-up) ──

describe("PhoenixHHHAdapter.fetch — detail-fetch failures are visible", () => {
  // Pin the clock to a mid-month date before each test (fake only `Date`,
  // leaving real timers so async fetch mocks still resolve). Near a month
  // boundary the adapter issues a SECOND month-AJAX fetch for the next month,
  // which the single mockResolvedValueOnce below doesn't cover — it would fall
  // through to the 503 mockImplementation and surface a "Month N: HTTP 503"
  // error as fetch[0] instead of the detail-fetch error this test asserts.
  // Cleanup in afterEach guarantees restoration even if a test throws.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2026, 5, 15, 12, 0, 0)));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("records detail-fetch failures in errorDetails.fetch (bounded sample)", async () => {
    // Build a fixture with TODAY's (pinned) date so it falls inside the
    // adapter's date window.
    const now = new Date();
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");
    const yyyy = now.getUTCFullYear();
    const sampleAjaxResponse = `
      <div class="em-calendar-wrap">
        <div class="em-item em-event">
          <div class="em-item-image">
            <img src="/img/lbh.jpg" alt="Lost Boobs Hash Test" />
          </div>
          <div class="em-item-meta-line em-event-date">Today - ${mm}/${dd}/${yyyy}</div>
          <div class="em-item-meta-line em-event-time">6:30 pm</div>
          <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=test">Read More</a>
        </div>
      </div>
    `;

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    // Route by URL, not call order: month-list AJAX calls succeed (there are TWO
    // when "today" is in the last days of a month — the date window spills into
    // next month), and only the detail-page fetch (?event=…) returns 503. Keying
    // on the URL keeps the surfaced error a detail-fetch failure regardless of
    // the current date (an order-based mock flaked at month boundaries).
    fetchSpy.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      return url.includes("?event=")
        ? new Response("Service Unavailable", { status: 503 })
        : new Response(sampleAjaxResponse, { status: 200 });
    });

    const adapter = new PhoenixHHHAdapter();
    const source = {
      id: "test",
      url: "https://www.phoenixhhh.org/?page_id=21",
      config: DEFAULT_CONFIG,
    } as unknown as Source;

    const result = await adapter.fetch(source, { days: 1 });
    vi.restoreAllMocks();

    // Events still parse (list-view fallback).
    expect(result.events.length).toBeGreaterThan(0);
    // BUT the detail-fetch failures are surfaced — fail-loud over silent
    // truncated-description regressions.
    expect(result.errorDetails?.fetch).toBeDefined();
    expect(result.errorDetails!.fetch!.length).toBeGreaterThan(0);
    expect(result.errorDetails!.fetch!.length).toBeLessThanOrEqual(5);
    // Use .some() rather than [0] — on the last day of a month, `days: 1`
    // spans two months and the month-AJAX failure lands at [0] while the
    // detail-fetch failure lands at [1]. Order depends on test-run date.
    expect(
      result.errorDetails!.fetch!.some((e) => /Detail fetch/i.test(e.message)),
    ).toBe(true);
    expect(result.diagnosticContext?.detailFetchFailures).toBeGreaterThan(0);
    expect(result.diagnosticContext?.detailsFetched).toBe(0);
  });
});

// ── #1348/#1349/#1350: detail-block field extraction ──

// Verbatim Hump D detail-page key:value block from #1350 (5/6 Taco Bell Cantina).
const HUMP_D_DETAIL_BLOCK = [
  "Hares: TBD",
  "Where: Taco Bell Cantina Tempe (423 S Mill)",
  "When: 5/6/26",
  "Time: Meet at 6:30 PM, Hares off at 6:45, Hounds to follow at 7:00.",
  "Bring: Proper illumination (BRING a Headlamp, it gets dark so be safe), a whistle, low morals, and even lower expectations.",
  "Things you probably won't need: A drinking vessel",
  "Hash Cash: $1",
  "Cash Needed on Trail:? Always good to bring a few dollars for bail",
  "Dog friendly: Usually not on humps",
  "On-After: Usually The Same Place We Started from",
].join("\n");

describe("parseTimeRangeEnd (#1348)", () => {
  it.each([
    { input: "6:30 pm - 9:30 pm", expected: "21:30" },
    { input: "2:00 pm - 5:00 pm", expected: "17:00" },
    { input: "6:30 pm – 8:30 pm", expected: "20:30" }, // en-dash
  ])("parses end time from $input", ({ input, expected }) => {
    expect(parseTimeRangeEnd(input)).toBe(expected);
  });

  it.each(["6:30 pm", "", "TBD"])("returns undefined when no range in %s", (input) => {
    expect(parseTimeRangeEnd(input)).toBeUndefined();
  });
});

// Live "mashed" variant (#1350 — some Hump D detail pages run every field onto
// one line with NO separator). Verbatim shape from phoenixhhh.org 4/15 TAX DAY.
const HUMP_D_MASHED_BLOCK =
  "Hares: TBDWhere: Gracie’s Tax BarWhen: 4/15/26Time: Meet at 6:30 PM, Hares off at 6:45, Hounds to follow at 7:00." +
  "Bring: Proper illumination (BRING a Headlamp), a whistle, low morals.Things you probably won’t need: A drinking vessel" +
  "Hash Cash: $1Cash Needed on Trail:? Always good to bring a few dollars for bailDog friendly: Usually not on humps" +
  "On-After: Usually The Same Place We Started fromDrink responsibly so you don’t need a designated driver";

describe("normalizePhoenixDetailBlock (#1350 mashed single-line variant)", () => {
  it("injects newlines before each label so mashed fields become parseable", () => {
    const normalized = normalizePhoenixDetailBlock(HUMP_D_MASHED_BLOCK);
    expect(extractHashCash(normalized)).toBe("$1");
    expect(extractDogFriendly(normalized)).toBe(false);
  });

  it("does not match 'Time' inside 'Date/Time' (no false split)", () => {
    expect(normalizePhoenixDetailBlock("Date/Time\nDate(s) - Wed")).toBe("Date/Time\nDate(s) - Wed");
  });
});

describe("extractHashCash (#1349)", () => {
  it("extracts the cash value from the detail block", () => {
    expect(extractHashCash(HUMP_D_DETAIL_BLOCK)).toBe("$1");
  });

  it("returns undefined when no Hash Cash line", () => {
    expect(extractHashCash("Hares: TBD\nWhere: Somewhere")).toBeUndefined();
  });
});

describe("extractDogFriendly (#1350)", () => {
  it.each([
    { value: "Dog friendly: Usually not on humps", expected: false },
    { value: "Dog friendly: No", expected: false },
    { value: "Dog friendly: Yes, leashed", expected: true },
    { value: "Dog friendly: Dogs welcome", expected: true },
  ])("classifies '$value' → $expected", ({ value, expected }) => {
    expect(extractDogFriendly(value)).toBe(expected);
  });

  it("classifies the full Hump D block as not dog-friendly", () => {
    expect(extractDogFriendly(HUMP_D_DETAIL_BLOCK)).toBe(false);
  });

  it("returns undefined when the line is absent (preserve existing)", () => {
    expect(extractDogFriendly("Hares: TBD")).toBeUndefined();
  });

  it.each([
    "Dog friendly: Depends on the hare",
    "Dog friendly: Ask first",
    "Dog friendly:",
    "Dog friendly:   ",
  ])("returns null (explicit clear) when present but blank/unparseable: %s", (line) => {
    expect(extractDogFriendly(line)).toBeNull();
  });
});

describe("cleanPhoenixDescription (#1350)", () => {
  it("drops Hash Cash + Dog friendly lines but keeps Bring / On-After / Cash Needed", () => {
    const out = cleanPhoenixDescription(HUMP_D_DETAIL_BLOCK, {
      stripHashCash: true,
      stripDogFriendly: true,
    });
    expect(out).not.toContain("Hash Cash:");
    expect(out).not.toContain("Dog friendly:");
    // Fields with no schema home stay in the description.
    expect(out).toContain("Bring: Proper illumination");
    expect(out).toContain("On-After: Usually The Same Place");
    expect(out).toContain("Cash Needed on Trail");
  });

  it("keeps the Dog friendly line when not classified", () => {
    const out = cleanPhoenixDescription(HUMP_D_DETAIL_BLOCK, {
      stripHashCash: true,
      stripDogFriendly: false,
    });
    expect(out).toContain("Dog friendly:");
    expect(out).not.toContain("Hash Cash:");
  });

  it("returns undefined when stripping leaves nothing", () => {
    expect(
      cleanPhoenixDescription("Hash Cash: $1", { stripHashCash: true, stripDogFriendly: false }),
    ).toBeUndefined();
  });
});

// ── #3103 / #3104 / #3136: grid previews, strict routing, Events Manager template ──

// The live month view (Nov 2026): each event appears once as a full entry, alone in
// a modal whose header links it, and once as the grid's compact preview.
const fullEntry = (slug: string, title: string, date: string) => `
  <div class="em-modal">
    <header><div class="em-modal-title"><a href="https://www.phoenixhhh.org/?event=${slug}">${title}</a></div></header>
    <div class="em-modal-content"><div class="em-events-list em-list">
      <div class="em-event em-item">
        <div class="em-item-image has-placeholder"></div>
        <div class="em-item-info">
          <div class="em-item-meta-line em-event-date">Saturday - ${date}</div>
          <div class="em-item-meta-line em-event-time">2:00 pm - 5:00 pm</div>
          <div class="em-item-meta-line em-event-location"><a href="/?location=x">Glendale Heroes Regional Park</a></div>
          <div class="em-item-desc">Hares: Mostus Tittius</div>
          <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=${slug}">Read More</a>
        </div>
      </div>
    </div></div>
  </div>`;
const preview = (slug: string, title: string, compactDate: string) => `
  <div class="em-modal"><div class="em-modal-content em pixelbones em-calendar-preview">
    <div class="em-item em-event">
      <div class="em-item-info">
        <div class="em-item-name"><a href="https://www.phoenixhhh.org/?event=${slug}">${title}</a></div>
        <div class="em-item-meta">
          <div class="em-item-meta-line em-event-date"><span>${compactDate}</span></div>
          <div class="em-item-meta-line em-event-location"><span>Glendale</span></div>
        </div>
      </div>
    </div>
  </div></div>`;

describe("parseEventFromItem — list titles and links (#3103, #3104)", () => {
  const parseFirst = (html: string) => {
    const $ = cheerio.load(html);
    return parseEventFromItem($(".em-item").first(), $, DEFAULT_CONFIG, makeCompiledPatterns(DEFAULT_CONFIG));
  };

  it("reads a full entry's title and link from its modal header", () => {
    const event = parseFirst(fullEntry("wrong-way-1172-mostus-thankful", "Wrong Way #1172: Mostus Thankful", "11/21/2026"));
    expect(event).toMatchObject({
      date: "2026-11-21", title: "Wrong Way #1172: Mostus Thankful", runNumber: 1172, kennelTags: ["Wrong Way"],
      sourceUrl: "https://www.phoenixhhh.org/?event=wrong-way-1172-mostus-thankful",
    });
  });

  it("reads a grid preview's title and link from .em-item-name, so it isn't an untitled default-kennel run", () => {
    const event = parseFirst(preview("lbh-772", "LBH #772", "30 Nov 26"));
    expect(event).toMatchObject({
      date: "2026-11-30", title: "LBH #772", kennelTags: ["LBH"], sourceUrl: "https://www.phoenixhhh.org/?event=lbh-772",
    });
  });

  it("ignores the modal header when the modal holds more than one event", () => {
    const html = `<div class="em-modal"><header><div class="em-modal-title"><a href="/?event=a">LBH #1</a></div></header>
      <div class="em-item"><div class="em-item-meta-line em-event-date">Monday - 11/02/2026</div></div>
      <div class="em-item"><div class="em-item-meta-line em-event-date">Monday - 11/02/2026</div></div></div>`;
    expect(parseFirst(html)).toMatchObject({ title: undefined, sourceUrl: undefined });
  });
});

const EM_DETAIL_PAGE = `<html><body><article>
  <h1 class="entry-title">Hump D’Throwdown</h1>
  <div class="entry-content"><div class="em em-view-container">
    <div class="em pixelbones em-item em-item-single em-event em-event-single">
      <div style="float:right">Map Unavailable</div>
      <p><strong>Date/Time</strong><br>Date(s) - Wednesday - 11/25/2026 - Thursday - 11/26/2026<br><i>6:30 pm - 1:30 am</i></p>
      <p><strong>Location</strong><br><a href="/?location=x">Bowlero</a></p>
      <p><strong>Categories</strong></p><p>No Categories</p>
      <br style="clear:both">
      <p>Casey Moores</p>
      <p>2 hashes, 1 night… long night</p>
      <p>Hares: Just Sean</p>
    </div>
  </div></div>
</article></body></html>`;

describe("fetchEventDetail — Events Manager template (#3136)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps only the event's notes, without the map box, Date/Time, Location or Categories", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(EM_DETAIL_PAGE, { status: 200 }));
    const detail = await fetchEventDetail("https://www.phoenixhhh.org/?event=hump-dthrowdown");
    expect(detail.description).toBe("Casey Moores\n\n2 hashes, 1 night… long night\n\nHares: Just Sean");
    expect(detail.hares).toBe("Just Sean");
  });

  it("leaves a page without the template unchanged", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(SAMPLE_DETAIL_PAGE_HTML, { status: 200 }));
    const detail = await fetchEventDetail("https://www.phoenixhhh.org/?event=lbh-744");
    expect(detail.description).toContain("Hare(s):");
    expect(detail.description).toContain("Where:");
  });
});

describe("PhoenixHHHAdapter.fetch — previews and untitled events (#3103)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 15, 12, 0, 0)));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const run = async (monthHtml: string, detailHtml = "<html><body></body></html>", config: Record<string, unknown> = {}) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      // By default detail pages are empty, so list-view values stand.
      if (url.includes("?event=")) return new Response(detailHtml, { status: 200 });
      return new Response(url.includes("page_id") ? monthHtml : "", { status: 200 });
    });
    const source = { id: "phx", url: "https://www.phoenixhhh.org/?page_id=21", config: { ...DEFAULT_CONFIG, maxForwardMonths: 1, ...config } } as unknown as Source;
    return new PhoenixHHHAdapter().fetch(source, { days: 30 });
  };

  const month = [
    fullEntry("wrong-way-1172-mostus-thankful", "Wrong Way #1172: Mostus Thankful", "11/21/2026"),
    fullEntry("jhot-666-69-pucker-down-low", "JHOT #666.69: Pucker Down Low", "11/24/2026"),
    preview("wrong-way-1172-mostus-thankful", "Wrong Way #1172: Mostus Thankful", "21 Nov 26"),
    preview("jhot-666-69-pucker-down-low", "JHOT #666.69: Pucker Down Low", "24 Nov 26"),
  ].join("");

  it("folds each preview into its entry, and files a hash with no pattern under the default kennel", async () => {
    const result = await run(month);
    expect(result.events.map((e) => [e.date, e.kennelTags[0], e.title])).toEqual([
      ["2026-11-21", "Wrong Way", "Wrong Way #1172: Mostus Thankful"],
      ["2026-11-24", "Wrong Way", "JHOT #666.69: Pucker Down Low"],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({ untitledSkipped: 0 });
  });

  it("keeps the full entry when its preview comes first", async () => {
    const html = preview("wrong-way-1172-mostus-thankful", "Wrong Way #1172: Mostus Thankful", "21 Nov 26")
      + fullEntry("wrong-way-1172-mostus-thankful", "Wrong Way #1172: Mostus Thankful", "11/21/2026");
    const result = await run(html);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ startTime: "14:00", location: "Glendale Heroes Regional Park", hares: "Mostus Tittius" });
  });

  it("routes by the detail title, falling back to the default kennel", async () => {
    const html = fullEntry("wrong-way-1180-hares-needed", "Wrong Way #1180: Hares needed", "11/21/2026");
    const detail = `<html><body><article><h1 class="entry-title">Full Bieber Moon Hash</h1></article></body></html>`;
    const result = await run(html, detail, { defaultKennelTag: "Phoenix H3" });
    expect(result.events.map((e) => [e.kennelTags[0], e.title])).toEqual([["Phoenix H3", "Full Bieber Moon Hash"]]);
  });

  it("drops a trailing hares-needed CTA after routing by the full title (#3180)", async () => {
    const html = fullEntry("full-sturgeon-moon-hash-need-hares", "Full Sturgeon Moon Hash – NEED HARES", "11/21/2026");
    const result = await run(html);
    expect(result.events.map((e) => e.title)).toEqual(["Full Sturgeon Moon Hash"]);
  });

  it("reports an event it can't title, so reconcile skips the scrape", async () => {
    const untitled = `<div class="em-item"><div class="em-item-meta-line em-event-date">Monday - 11/23/2026</div></div>`;
    const result = await run(untitled);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining("2026-11-23: event has no title")]);
  });
});

describe("seeded Phoenix kennel patterns (#3103)", () => {
  const phoenix = SOURCES.filter((s) => s.name.startsWith("Phoenix H3"));
  const routeOf = (config: unknown, title: string) =>
    (config as { kennelPatterns: [string, string][] }).kennelPatterns.find(([p]) => new RegExp(p, "im").test(title))?.[1];

  it("covers both sources, with Phoenix H3 as the default kennel", () => {
    expect(phoenix.map((s) => [s.name, (s.config as { defaultKennelTag?: string }).defaultKennelTag])).toEqual([
      ["Phoenix H3 Events", "ph3-phx"],
      ["Phoenix H3 Big Ass Calendar", "ph3-phx"],
    ]);
  });

  it.each([
    ["LBH #772", "lbh-phx"],
    ["Wrong Way #1172: Mostus Thankful", "wrong-way"],
    ["Wrong Way #1170: Hump Day Hangover", "wrong-way"],
    ["Hump D’Throwdown", "hump-d"],
    ["Hump Hash – Saltfire", "hump-d"],
    ["One Last Hump for ’25: Cornish Tempe", "hump-d"],
    ["FDTDD March Night Run", "fdtdd"],
    ["Friday the 13th-Hash Camp Crystal Lake", "fdtdd"],
    ["Full Bieber Moon Hash", "fmh3-phx"],
    ["Joint Zonies / Full Pink Moon Hash", "fmh3-phx"],
    ["JHOT #666.69: Pucker Down Low", "jhot-phx"],
    ["Episode 6.9: Return of the JHOT", "jhot-phx"],
    ["Thursday Throwdown #202", "tdt-phx"],
    ["The ReserErection of The Throwdown!!! #199", "tdt-phx"],
    ["Phoenix PBR Hash #98AT", "pbr-phx"],
    ["Rising H3 #28: Seats for Thailor!", "rising-phx"],
    ["November Bash: Bringing Back Brunch", "bash-phx"],
    ["February “Superb Owl” Bash", "bash-phx"],
    ["FREE BEER BASH", "bash-phx"],
    ["11th Anal Gay Bash", undefined],
    ["P.D.E.'s Rogue 69th Birthday Bash", undefined],
    ["Phoenix Red Dress Run", undefined],
  ])("routes %j to %s (undefined: the Phoenix H3 default)", (title, kennel) => {
    for (const s of phoenix) expect(routeOf(s.config, title)).toBe(kennel);
  });
});

// ── #4063 / #4064 / #4149: On-After, Where and a Hash Cash line that says more than the fee ──

const LBH_HASH_CASH =
  "$5 cash unless you’re a virgin. Please arrive on time so that you can check in. If you arrive late, then please find Up Splits Creek on trail.";

describe("readHashCash (#4149)", () => {
  it("returns a short value whole", () => {
    expect(readHashCash(HUMP_D_DETAIL_BLOCK)).toEqual({ cost: "$1", whole: true });
  });

  it("keeps the first sentence of a value that goes on to other notes", () => {
    expect(readHashCash(`Walkers away at ~7 PM.\nHash Cash: ${LBH_HASH_CASH}\nBring: A whistle`))
      .toEqual({ cost: "$5 cash unless you’re a virgin.", whole: false });
  });

  it("skips a line that names no fee, and falls back to the amount of a long one-sentence line", () => {
    const burns = "Hash Cash: NEED\nLocation: Crossed Arrows Park\nHASH CASH: $15 for regular Phoenix beer, crappy scotch, and Traditional Scottish Food (no, not haggis) – something for the meat eaters, and something for the veg heads – along with Yellow Food.";
    expect(readHashCash(burns)).toEqual({ cost: "$15", whole: false });
  });

  it("is null when no line names a fee, and undefined without the label", () => {
    expect(readHashCash("Hash Cash: NEED")).toBeNull();
    expect(readHashCash("Hares: TBD\nWhere: Somewhere")).toBeUndefined();
  });
});

describe("extractOnAfter (#4063, #4149)", () => {
  it.each([
    [HUMP_D_DETAIL_BLOCK, "Usually The Same Place We Started from"],
    ["Dog-Friendly? TBD\n\nOn-after: Same place we started.\n\nNOTE: Please don’t drive impaired.", "Same place we started."],
    ["On-After: TBD", null],
    ["On-After:", null],
    // The venue on the line below the label.
    ["On-After:\nThe Pub", "The Pub"],
    ["On-After:\n\nThe Pub\nNOTE: bring cash", "The Pub"],
    ["On-After:\nNOTE: Please don’t drive impaired.", null],
    ["Hares: TBD\nWhere: Swizzle Inn", undefined],
    // "On-safety third-On." in the LBH footer is no label.
    ["NOTE: If you feel sick, then stay home. On-safety third-On.", undefined],
  ])("%j → %j", (text, expected) => {
    expect(extractOnAfter(text)).toBe(expected);
  });
});

describe("cleanPhoenixDescription — On-After with the venue on the next line", () => {
  it("keeps the label with its venue line", () => {
    const opts = { stripHashCash: false, stripDogFriendly: false, stripOnAfter: true };
    expect(cleanPhoenixDescription("Bring: a torch\nOn-After:\nThe Pub", opts)).toBe("Bring: a torch\nOn-After:\nThe Pub");
    expect(cleanPhoenixDescription("Bring: a torch\nOn-After: The Pub", opts)).toBe("Bring: a torch");
  });
});

describe("extractWhere (#4064)", () => {
  it.each([
    ["Hares: TBD\nWhere: Swizzle Inn\nWhen: 12/30/26", "Swizzle Inn"],
    ["Theme: TBD\n\nWhere: TBD\n\nWhy: Monday is a hashing day", null],
    ["Where:\nWhen: 12/30/26", undefined],
    // A mashed page: the value ends at the next label.
    ["Where: Swizzle InnWhen: 12/30/26Time: 6:30", "Swizzle Inn"],
    ["Where: Swizzle InnHash Cash: $5On-After: Same place", "Swizzle Inn"],
    ["Where: https://maps.app.goo.gl/abc123", undefined],
    [`Where: ${"Park behind the old mill and walk north along the canal until you see the flag. ".repeat(2)}`, undefined],
    ["Hares: TBD", undefined],
  ])("%j → %j", (text, expected) => {
    expect(extractWhere(text)).toBe(expected);
  });
});

describe("PhoenixHHHAdapter.fetch — labelled lines of the detail page (#4063, #4064, #4149)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 15, 12, 0, 0)));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // The month view's entry, with or without a Location set on the event.
  const entry = (slug: string, title: string, date: string, excerpt: string, location?: string) => `
    <div class="em-modal">
      <header><div class="em-modal-title"><a href="https://www.phoenixhhh.org/?event=${slug}">${title}</a></div></header>
      <div class="em-modal-content"><div class="em-events-list em-list"><div class="em-event em-item">
        <div class="em-item-meta-line em-event-date">Wednesday - ${date}</div>
        <div class="em-item-meta-line em-event-time">6:30 pm - 9:30 pm</div>
        ${location ? `<div class="em-item-meta-line em-event-location"><a href="/?location=x">${location}</a></div>` : ""}
        <div class="em-item-desc">${excerpt}</div>
        <a class="em-item-read-more" href="https://www.phoenixhhh.org/?event=${slug}">Read More</a>
      </div></div></div>
    </div>`;
  // Live single-event page, Dec 2026: template block, then the notes.
  const detailPage = (title: string, notes: string) => `<html><body><article>
    <h1 class="entry-title">${title}</h1>
    <div class="entry-content"><div class="em em-view-container"><div class="em pixelbones em-item em-item-single em-event em-event-single">
      <div style="float:right; margin:0px 0px 15px 15px;"><i>Map Unavailable</i></div>
      <p><strong>Date/Time</strong><br/>Date(s) - Wednesday - 12/30/2026<br /><i>6:30 pm - 9:30 pm</i></p>
      <p><strong>Categories</strong> No Categories</p>
      <br style="clear:both" />
      ${notes}
    </div></div></div>
  </article></body></html>`;
  const BR = `<br class="html-br" />`;
  const HUMP_D_NOTES = `<p>${[
    "Hares: TBD", "Where: Swizzle Inn", "When: 12/30/26",
    "Time: Meet at 6:30 PM, Hares off at 6:45, Hounds to follow at 7:00.",
    "Things you probably won&#8217;t need: A drinking vessel", "Hash Cash: $1",
    "Cash Needed on Trail:? Always good to bring a few dollars for bail", "Dog friendly: Usually not on humps",
    "On-After: Usually The Same Place We Started from", "Drink responsibly so you don&#8217;t need a designated driver",
  ].join(BR)}</p>`;
  // The same notes as the list view and the iCal feed carry them: no line breaks.
  const HUMP_D_FLAT = "Hares: TBDWhere: Swizzle InnWhen: 12/30/26Hash Cash: $1Dog friendly: Usually not on humpsOn-After: Usually The Same Place We Started fromDrink responsibly so you don’t need a designated driver";
  const LBH_NOTES = [
    "Hare(s): Moany Hawk", "Where: Cheetahs Gentlemans Club 4125 N 7th St, Phoenix, AZ 85014", "Walkers away at ~7 PM.",
    `Hash Cash: ${LBH_HASH_CASH}`, "Bring: an ID", "On-after: Same place we started.",
    "NOTE: Please don’t drive impaired. On-safety third-On.",
  ].map((line) => `<p>${line}</p>`).join("\n");
  const HUMP_D_TITLE = "Hump D Hash 12/30: Swizzle Inn (to the New Year)";
  const LBH_TITLE = "LBH #776 – Moany Hawk brings the heat!";

  const run = async (monthHtml: string, details: Record<string, string | null>) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      const slug = /[?]event=([\w-]+)/.exec(url)?.[1];
      if (!slug) return new Response(monthHtml, { status: 200 });
      const page = details[slug];
      return page ? new Response(page, { status: 200 }) : new Response("Service Unavailable", { status: 503 });
    });
    const config = { ...DEFAULT_CONFIG, maxForwardMonths: 1, kennelHashCash: { "Hump D": "$1", LBH: "$5" } };
    const source = { id: "phx", url: "https://www.phoenixhhh.org/?page_id=21", config } as unknown as Source;
    return new PhoenixHHHAdapter().fetch(source, { days: 30 });
  };

  it("reads Where and On-After for an event with no Location set, and still clears the standard fee", async () => {
    const result = await run(
      entry("hump-d-12-30", HUMP_D_TITLE, "12/30/2026", HUMP_D_FLAT),
      { "hump-d-12-30": detailPage(HUMP_D_TITLE, HUMP_D_NOTES) },
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    const [event] = result.events;
    expect(event).toMatchObject({
      date: "2026-12-30", kennelTags: ["Hump D"], location: "Swizzle Inn",
      onAfter: "Usually The Same Place We Started from", cost: null, dogFriendly: false,
    });
    expect(event.description).toContain("Where: Swizzle Inn");
    expect(event.description).toContain("Drink responsibly");
    expect(event.description).not.toContain("On-After:");
    expect(event.description).not.toContain("Hash Cash:");
  });

  it("keeps the event's own Location over the Where line, and cuts the fee at its first sentence", async () => {
    const result = await run(
      entry("lbh-776", LBH_TITLE, "12/28/2026", "Join us for the 776th running", "Cheetahs gentlemen club"),
      { "lbh-776": detailPage(LBH_TITLE, LBH_NOTES) },
    );
    const [event] = result.events;
    expect(event).toMatchObject({
      location: "Cheetahs gentlemen club", onAfter: "Same place we started.",
      cost: "$5 cash unless you’re a virgin.", hares: "Moany Hawk",
    });
    // The rest of the line is not lost: it stays in the description.
    expect(event.description).toContain("Please arrive on time so that you can check in.");
    expect(event.description).not.toContain("On-after:");
  });

  it("clears the venue when the Where line says it is still open", async () => {
    const notes = "<p>Hare(s): TBD</p><p>Where: TBD</p><p>On-after: TBD</p>";
    const result = await run(
      entry("lbh-779", "LBH #779 – Hare needed!", "12/21/2026", "Join us"),
      { "lbh-779": detailPage("LBH #779 – Hare needed!", notes) },
    );
    expect(result.events[0].location).toBeNull();
    expect(result.events[0].onAfter).toBeNull();
    expect(result.events[0].description).toContain("On-after: TBD");
  });

  it("reads neither from a detail page mashed onto one line", async () => {
    const result = await run(
      entry("hump-d-12-30", HUMP_D_TITLE, "12/30/2026", HUMP_D_FLAT),
      { "hump-d-12-30": detailPage(HUMP_D_TITLE, `<p>Meet Somewhere: ask the hare. ${HUMP_D_FLAT}</p>`) },
    );
    expect(result.diagnosticContext).toMatchObject({ detailsFetched: 1 });
    const [event] = result.events;
    expect(event).not.toHaveProperty("onAfter");
    expect(event.location).toBeUndefined();
    // The fee and the dog line are still read: their values end at the next label.
    expect(event).toMatchObject({ cost: null, dogFriendly: false });
  });

  it("reads neither from a list-view excerpt, where the lines run together", async () => {
    const result = await run(entry("hump-d-12-30", HUMP_D_TITLE, "12/30/2026", HUMP_D_FLAT), { "hump-d-12-30": null });
    expect(result.diagnosticContext).toMatchObject({ detailFetchFailures: 1 });
    const [event] = result.events;
    expect(event.cost).toBeNull();
    expect(event).not.toHaveProperty("onAfter");
    expect(event.location).toBeUndefined();
    expect(event.description).toContain("On-After: Usually The Same Place We Started fromDrink responsibly");
  });
});
