import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { load as cheerioLoad } from "cheerio";
import {
  parseEventsIndex,
  parseKennelEventsPage,
  parseHashRegoDate,
  parseHashRegoTime,
  parseEventDetail,
  splitToRawEvents,
  parseDayHeaderSections,
  parseScheduleTabs,
  detectVenueWeekendEndDate,
  stripDoubledKennelPrefix,
  type ParsedEvent,
  type IndexEntry,
} from "./parser";
import { HashRegoAdapter, apiToIndexEntry, normalizeHashRegoPrice } from "./adapter";
import { HashRegoApiError, type HashRegoKennelEvent } from "./api";
import ewh3Fixture from "./__fixtures__/api/kennel-ewh3-events.json";

vi.mock("@/pipeline/kennel-resolver", () => ({ resolveKennelTags: vi.fn() }));

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...actual,
    fetchKennelEvents: vi.fn(),
  };
});

const { fetchKennelEvents } = await import("./api");
const mockedFetchKennelEvents = vi.mocked(fetchKennelEvents);
const { resolveKennelTags } = await import("@/pipeline/kennel-resolver");
const mockedResolveKennelTags = vi.mocked(resolveKennelTags);

function buildApiRow(overrides: Partial<HashRegoKennelEvent> = {}): HashRegoKennelEvent {
  return {
    slug: "nych3-pub-crawl-2026",
    event_name: "5-boro Pub Crawl",
    host_kennel_slug: "NYCH3",
    start_time: "2026-06-27T19:00:00-04:00",
    current_price: 15,
    has_hares: true,
    opt_hares: "Mystery Hare",
    is_over: false,
    rego_count: 10,
    open_spots: 5,
    creator: "Scribe",
    created: "2026-05-01T12:00:00-04:00",
    modified: "2026-05-01T12:00:00-04:00",
    ...overrides,
  };
}

/** Type guard + assertion: pull `errorDetails.fetch` and fail loudly if absent. */
function fetchErrorsOf(
  result: { errorDetails?: { fetch?: Array<{ url?: string; status?: number; message: string }> } },
): Array<{ url?: string; status?: number; message: string }> {
  const list = result.errorDetails?.fetch;
  expect(list, "expected errorDetails.fetch to be populated").toBeDefined();
  return list ?? [];
}

/** Type guard + assertion: pull `errorDetails.parse` and fail loudly if absent. */
function parseErrorsOf(
  result: { errorDetails?: { parse?: Array<{ row: number; section?: string; error: string; rawText?: string }> } },
): Array<{ row: number; section?: string; error: string; rawText?: string }> {
  const list = result.errorDetails?.parse;
  expect(list, "expected errorDetails.parse to be populated").toBeDefined();
  return list ?? [];
}

// ── parseHashRegoDate ──

describe("parseHashRegoDate", () => {
  it("parses MM/DD/YY format", () => {
    expect(parseHashRegoDate("02/19/26")).toBe("2026-02-19");
  });

  it("parses MM/DD/YYYY format", () => {
    expect(parseHashRegoDate("12/25/2025")).toBe("2025-12-25");
  });

  it("parses MM/DD with reference year", () => {
    expect(parseHashRegoDate("02/19", 2026)).toBe("2026-02-19");
  });

  it("returns null for MM/DD without reference year", () => {
    expect(parseHashRegoDate("02/19")).toBeNull();
  });

  it("returns null for invalid month", () => {
    expect(parseHashRegoDate("13/01/26")).toBeNull();
  });

  it("returns null for invalid day", () => {
    expect(parseHashRegoDate("02/32/26")).toBeNull();
  });

  it("returns null for gibberish", () => {
    expect(parseHashRegoDate("not a date")).toBeNull();
  });

  it("handles single-digit month and day", () => {
    expect(parseHashRegoDate("3/5/26")).toBe("2026-03-05");
  });
});

// ── parseHashRegoTime ──

describe("parseHashRegoTime", () => {
  it("converts PM time to 24h", () => {
    expect(parseHashRegoTime("07:00 PM")).toBe("19:00");
  });

  it("converts AM time", () => {
    expect(parseHashRegoTime("08:00 AM")).toBe("08:00");
  });

  it("handles 12:00 PM (noon)", () => {
    expect(parseHashRegoTime("12:00 PM")).toBe("12:00");
  });

  it("returns null for 11:59 PM (original Hash Rego placeholder)", () => {
    expect(parseHashRegoTime("11:59 PM")).toBeNull();
  });

  it("returns null for 11:45 PM (#487 EWH3 1355 variant)", () => {
    // Some kennels use 11:45 PM instead of 11:59 PM as their "no time set"
    // placeholder. Everything from 11 PM through 4 AM is now treated as
    // placeholder because real hash runs don't start in that window on
    // this platform.
    expect(parseHashRegoTime("11:45 PM")).toBeNull();
  });

  it("returns null for 11:00 PM (late-night band PM endpoint)", () => {
    expect(parseHashRegoTime("11:00 PM")).toBeNull();
  });

  it("returns null for 1:00 AM (mid-band AM time)", () => {
    expect(parseHashRegoTime("01:00 AM")).toBeNull();
  });

  it("returns null for 3:59 AM (late-night band AM endpoint)", () => {
    expect(parseHashRegoTime("03:59 AM")).toBeNull();
  });

  it("accepts 10:59 PM and 4:00 AM (just outside the placeholder band)", () => {
    expect(parseHashRegoTime("10:59 PM")).toBe("22:59");
    expect(parseHashRegoTime("04:00 AM")).toBe("04:00");
  });

  it("returns null for invalid time", () => {
    expect(parseHashRegoTime("not a time")).toBeNull();
  });

  it("handles lowercase am/pm", () => {
    expect(parseHashRegoTime("02:30 pm")).toBe("14:30");
  });
});

// ── parseEventsIndex ──

const INDEX_HTML = `
<html><body>
<table id="eventListTable" class="table table-striped tablesorter">
    <thead>
        <tr>
            <th>Event Name</th>
            <th>Type</th>
            <th>Host Kennel</th>
            <th>Start Date</th>
            <th>Cost</th>
            <th>Rego'd Hashers</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td><a href="/events/ewh3-1506-revenge" name="lg-ewh3-1506-revenge">EWH3 #1506: Revenge</a></td>
            <td>Trail</td>
            <td><a href="/kennels/EWH3/">EWH3<br><i class="fa fa-globe"></i> DC</a></td>
            <td>02/19/26<br>07:00 PM</td>
            <td>$10</td>
            <td><a href="/events/ewh3-1506-revenge/cumming">7</a></td>
        </tr>
        <tr>
            <td><a href="/events/bfmh3-agm-2026" name="lg-bfmh3-agm-2026">BFMH3 AGM 2026</a></td>
            <td>Trail</td>
            <td><a href="/kennels/BFMH3/">BFMH3<br><i class="fa fa-globe"></i> PA</a></td>
            <td>02/05/26<br>07:00 PM</td>
            <td>$35</td>
            <td><a href="/events/bfmh3-agm-2026/cumming">32</a></td>
        </tr>
        <tr>
            <td><a href="/events/anthrax-2025" name="lg-anthrax-2025">Anthrax of Horrors 2025</a></td>
            <td>Hash Weekend</td>
            <td><a href="/kennels/CH3/">CH3<br><i class="fa fa-globe"></i> IL</a></td>
            <td>12/12/25<br>07:00 PM</td>
            <td>$119</td>
            <td><a href="/events/anthrax-2025/cumming">150</a>/200</td>
        </tr>
        <tr>
            <td><a href="/events/random-event" name="lg-random">Random Kennel Event</a></td>
            <td>Trail</td>
            <td><a href="/kennels/RANDOMH3/">RANDOMH3<br><i class="fa fa-globe"></i> NY</a></td>
            <td>03/01/26<br>11:59 PM</td>
            <td>$5</td>
            <td>0</td>
        </tr>
    </tbody>
</table>
</body></html>`;

describe("parseEventsIndex", () => {
  it("parses all rows from the table", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries).toHaveLength(4);
  });

  it("extracts event slug from href", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].slug).toBe("ewh3-1506-revenge");
  });

  it("extracts kennel slug from kennel link", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].kennelSlug).toBe("EWH3");
    expect(entries[1].kennelSlug).toBe("BFMH3");
  });

  it("extracts title text", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].title).toBe("EWH3 #1506: Revenge");
  });

  it("extracts start date", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].startDate).toBe("02/19/26");
  });

  it("extracts start time from date cell", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].startTime).toBe("07:00 PM");
  });

  it("extracts type", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].type).toBe("Trail");
    expect(entries[2].type).toBe("Hash Weekend");
  });

  it("extracts cost", () => {
    const entries = parseEventsIndex(INDEX_HTML);
    expect(entries[0].cost).toBe("$10");
    expect(entries[2].cost).toBe("$119");
  });
});

// ── parseKennelEventsPage ──

const KENNEL_PAGE_HTML = `
<html><body>
<table class="table table-striped ng-scope">
  <thead>
    <tr>
      <th>Start Date</th>
      <th>Type</th>
      <th>Event Name</th>
      <th>Cost</th>
      <th>Cumming</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td class="ng-binding">06/27 4:30 PM</td>
      <td class="text-center ng-binding"></td>
      <td class="text-center"><a href="//hashrego.com/events/nych3-5-boro-pub-crawl-2026" class="ng-binding">5-boro Pub Crawl</a></td>
      <td class="text-center ng-binding">$0</td>
      <td class="text-center"><a href="//hashrego.com/events/nych3-5-boro-pub-crawl-2026/cumming" class="ng-binding">1</a></td>
    </tr>
    <tr>
      <td class="ng-binding">09/15 07:00 PM</td>
      <td class="text-center ng-binding">Trail</td>
      <td class="text-center"><a href="//hashrego.com/events/nych3-run-42" class="ng-binding">NYCH3 Run #42</a></td>
      <td class="text-center ng-binding">$10</td>
      <td class="text-center"><a href="//hashrego.com/events/nych3-run-42/cumming" class="ng-binding">5</a></td>
    </tr>
  </tbody>
</table>
</body></html>`;

// ── apiToIndexEntry (round-trip through parseHashRegoDate/parseHashRegoTime) ──

describe("apiToIndexEntry", () => {
  it("round-trips a real API fixture date through parseHashRegoDate", () => {
    // Fixture captured 2026-04-09 from https://hashrego.com/api/kennels/EWH3/events/
    // Contract guard: if startDate emits anything other than MM/DD/YY, the
    // downstream parseHashRegoDate returns null and createFromIndex silently
    // drops the row.
    //
    // NOTE: We intentionally do NOT round-trip startTime through
    // parseHashRegoTime here. parser.ts:133 rejects hours >= 23 as a hare
    // placeholder heuristic, and the real EWH3 fixture's 23:45 start time
    // legitimately fails that check — a pre-existing parser limitation.
    // The synthetic afternoon-time test below covers the shape contract.
    const rows = ewh3Fixture as HashRegoKennelEvent[];
    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      const entry = apiToIndexEntry(row, "EWH3");
      expect(entry.startDate).toMatch(/^\d{2}\/\d{2}\/\d{2}$/);
      expect(entry.startTime).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);

      const parsedDate = parseHashRegoDate(entry.startDate);
      expect(parsedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const isoMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(row.start_time);
      expect(isoMatch).not.toBeNull();
      if (isoMatch === null) continue; // narrows for TS
      const [, y, m, d] = isoMatch;
      expect(parsedDate).toBe(`${y}-${m}-${d}`);
    }
  });

  it("synthetic afternoon time round-trips through parseHashRegoTime", () => {
    const entry = apiToIndexEntry(
      {
        slug: "test",
        event_name: "Afternoon Test",
        host_kennel_slug: "TEST",
        start_time: "2026-05-15T18:30:00+00:00",
        current_price: 0,
        has_hares: false,
        opt_hares: "",
        is_over: false,
        rego_count: 0,
        open_spots: 0,
        creator: "",
        created: "",
        modified: "",
      },
      "TEST",
    );
    expect(entry.startTime).toBe("6:30 PM");
    expect(parseHashRegoTime(entry.startTime)).toBe("18:30");
  });

  it("converts 12:30 noon → 12:30 PM", () => {
    const entry = apiToIndexEntry(
      {
        slug: "test",
        event_name: "Noon Test",
        host_kennel_slug: "TEST",
        start_time: "2026-05-15T12:30:00+00:00",
        current_price: 0,
        has_hares: false,
        opt_hares: "",
        is_over: false,
        rego_count: 0,
        open_spots: 0,
        creator: "",
        created: "",
        modified: "",
      },
      "TEST",
    );
    expect(entry.startTime).toBe("12:30 PM");
    expect(parseHashRegoTime(entry.startTime)).toBe("12:30");
  });

  it("throws on missing start_time", () => {
    expect(() =>
      apiToIndexEntry(
        {
          slug: "test",
          event_name: "Broken",
          host_kennel_slug: "TEST",
          start_time: "",
          current_price: 0,
          has_hares: false,
          opt_hares: "",
          is_over: false,
          rego_count: 0,
          open_spots: 0,
          creator: "",
          created: "",
          modified: "",
        },
        "TEST",
      ),
    ).toThrow(HashRegoApiError);
  });

  it("throws on garbage start_time", () => {
    expect(() =>
      apiToIndexEntry(
        {
          slug: "test",
          event_name: "Broken",
          host_kennel_slug: "TEST",
          start_time: "not a date",
          current_price: 0,
          has_hares: false,
          opt_hares: "",
          is_over: false,
          rego_count: 0,
          open_spots: 0,
          creator: "",
          created: "",
          modified: "",
        },
        "TEST",
      ),
    ).toThrow(/start_time/);
  });
});

describe("parseKennelEventsPage", () => {
  it("parses all rows from kennel events table", () => {
    const entries = parseKennelEventsPage(KENNEL_PAGE_HTML, "NYCH3", 2026);
    expect(entries).toHaveLength(2);
  });

  it("extracts event slug from href", () => {
    const entries = parseKennelEventsPage(KENNEL_PAGE_HTML, "NYCH3", 2026);
    expect(entries[0].slug).toBe("nych3-5-boro-pub-crawl-2026");
  });

  it("sets kennelSlug from function parameter", () => {
    const entries = parseKennelEventsPage(KENNEL_PAGE_HTML, "nych3", 2026);
    expect(entries[0].kennelSlug).toBe("NYCH3"); // uppercased
  });

  it("extracts date with reference year appended", () => {
    const entries = parseKennelEventsPage(KENNEL_PAGE_HTML, "NYCH3", 2026);
    expect(entries[0].startDate).toBe("06/27/26");
  });

  it("extracts time from date cell", () => {
    const entries = parseKennelEventsPage(KENNEL_PAGE_HTML, "NYCH3", 2026);
    expect(entries[0].startTime).toBe("4:30 PM");
  });

  it("extracts type and cost", () => {
    const entries = parseKennelEventsPage(KENNEL_PAGE_HTML, "NYCH3", 2026);
    expect(entries[0].type).toBe(""); // empty on live site for this event
    expect(entries[0].cost).toBe("$0");
    expect(entries[1].type).toBe("Trail");
    expect(entries[1].cost).toBe("$10");
  });

  it("returns empty array for empty table", () => {
    const html = `<html><body><table class="table table-striped"><thead><tr><th>Start Date</th></tr></thead><tbody></tbody></table></body></html>`;
    expect(parseKennelEventsPage(html, "NYCH3", 2026)).toHaveLength(0);
  });

  it("skips rows without event links", () => {
    const html = `<html><body><table class="table table-striped"><thead><tr><th>Start Date</th></tr></thead><tbody>
      <tr><td>06/27</td><td>Trail</td><td>No link here</td><td>$0</td><td>0</td></tr>
    </tbody></table></body></html>`;
    expect(parseKennelEventsPage(html, "NYCH3", 2026)).toHaveLength(0);
  });

  it("infers next year for Jan events when scraping in December", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    const html = `<html><body><table class="table table-striped ng-scope">
      <thead><tr><th>Start Date</th><th>Type</th><th>Event Name</th><th>Cost</th><th>Cumming</th></tr></thead>
      <tbody><tr>
        <td>01/10 07:00 PM</td><td>Trail</td>
        <td><a href="//hashrego.com/events/test-jan">Jan Event</a></td><td>$5</td><td>0</td>
      </tr></tbody></table></body></html>`;
    const entries = parseKennelEventsPage(html, "TEST");
    expect(entries[0].startDate).toBe("01/10/27");
    vi.useRealTimers();
  });

  it("infers previous year for Dec events when scraping in January", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-05T12:00:00Z"));
    const html = `<html><body><table class="table table-striped ng-scope">
      <thead><tr><th>Start Date</th><th>Type</th><th>Event Name</th><th>Cost</th><th>Cumming</th></tr></thead>
      <tbody><tr>
        <td>12/28 07:00 PM</td><td>Trail</td>
        <td><a href="//hashrego.com/events/test-dec">Dec Event</a></td><td>$5</td><td>0</td>
      </tr></tbody></table></body></html>`;
    const entries = parseKennelEventsPage(html, "TEST");
    expect(entries[0].startDate).toBe("12/28/26");
    vi.useRealTimers();
  });
});

// ── parseEventDetail ──

const SINGLE_DAY_HTML = `
<html>
<head>
  <title>BFMH3 AGM 2026: The Dog Days Are Over</title>
  <meta property="og:title" content="02/05 BFMH3 AGM 2026: The Dog Days Are Over" />
  <meta property="og:description" content='Prelube: Misconduct Tavern

"Every dog needs to be put down eventually"

**When:** 6:45 PM Thursday, February 5, 2026. Pack away at 7:15 PM!

**Where:** Misconduct Tavern Rittenhouse

**Hare(s):** BananAss

**Cost:** $35

Trail details and more info here.
Join us for a great time.' />
</head>
<body>
  <a href="/kennels/BFMH3/">BFMH3</a>
</body>
</html>`;

const BFMH3_INDEX_ENTRY = {
  slug: "bfmh3-agm-2026",
  kennelSlug: "BFMH3",
  title: "BFMH3 AGM 2026",
  startDate: "02/05/26",
  startTime: "07:00 PM",
  type: "Trail",
  cost: "$35",
};

describe("parseEventDetail", () => {
  it("extracts title from og:title", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.title).toBe("BFMH3 AGM 2026: The Dog Days Are Over");
  });

  it("extracts kennel slug from sidebar link", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.kennelSlug).toBe("BFMH3");
  });

  it("#1460: title comes from og:title, never the URL slug", () => {
    // San Antonio H3's hashrego slug carries a doubled kennel prefix
    // ("sah3-sah3-2026") because the event was registered with a doubled
    // name. A naive slug→title-case would yield "SAH3 SAH3 2026". The adapter
    // must instead read the real event title from og:title. The #1669
    // doubled-prefix stripper is a NO-OP here because the real title's second
    // token ("Summer") isn't a repeat of the kennel code.
    const html = `
<html>
<head>
  <title>SAH3 Summer Campout 2026</title>
  <meta property="og:title" content="06/19 SAH3 Summer Campout 2026" />
  <meta property="og:description" content='SAH3 Campout' />
</head>
<body>
  <a href="/kennels/SAH3/">SAH3</a>
</body>
</html>`;
    const entry = {
      slug: "sah3-sah3-2026",
      kennelSlug: "SAH3",
      title: "SAH3 SAH3 2026", // slug-derived index title — must NOT win
      startDate: "06/19/26",
      startTime: "",
      type: "Hash Campout",
      cost: "",
    };

    const parsed = parseEventDetail(html, "sah3-sah3-2026", entry);
    expect(parsed.title).toBe("SAH3 Summer Campout 2026");
    expect(parsed.title).not.toContain("SAH3 SAH3");
  });

  it("extracts hares", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.hares).toBe("BananAss");
  });

  it("extracts cost", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.cost).toBe("$35");
  });

  it("extracts location from Where field", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.location).toBe("Misconduct Tavern Rittenhouse");
  });

  it("detects single-day event", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.isMultiDay).toBe(false);
    expect(parsed.dates).toHaveLength(1);
    expect(parsed.dates[0]).toBe("2026-02-05");
  });

  it("#806: extracts Host Kennel display name from 'Host Kennel:' block", () => {
    const html = `<html><body>
      <h4>Host Kennel:</h4>
      <div class="half-size pull-left"><a href="/kennels/TH3/"><img alt="logo"></a></div>
      <div class="half-size pull-right"><p><strong><a href="/kennels/TH3/">Tidewater H3</a></strong></p></div>
      <meta property="og:description" content="Some event" />
    </body></html>`;
    const parsed = parseEventDetail(html, "th3-agm-2026-pool-party", {
      slug: "th3-agm-2026-pool-party",
      kennelSlug: "TH3",
      title: "TH3 AGM",
      startDate: "04/19/26",
      startTime: "1:30 PM",
      type: "Trail",
      cost: "$10",
    });
    expect(parsed.hostKennelName).toBe("Tidewater H3");
    expect(parsed.kennelSlug).toBe("TH3");
  });

  it("#806: extracts hares from DOM when og:description lacks Hare(s) field", () => {
    const html = `<html><body>
      <meta property="og:description" content='Some event description without a labeled hares field.' />
      <p class="text-center"><strong>Hare(s):</strong></p>
      <p class="text-center">Always Needs Ample Lube &amp; Shart Tank</p>
    </body></html>`;
    const parsed = parseEventDetail(html, "th3-agm-2026-pool-party");
    expect(parsed.hares).toBe("Always Needs Ample Lube & Shart Tank");
  });

  it("#1578: extracts hare names with inline <strong> formatting (Codex review)", () => {
    // Defensive: the previous "any <strong>" guard would have dropped this
    // shape too — a kennel that bolds individual hare names but isn't using
    // them as a field label. Narrowing the guard to "label-shaped <strong>
    // ending in ':'" keeps inline-bold hare names working.
    const html = `<html><body>
      <meta property="og:description" content='Event blurb with no labeled fields.' />
      <p class="text-center"><strong>Hare(s):</strong></p>
      <p class="text-center"><strong>Slip'n'Ride</strong>, Whip It Out</p>
    </body></html>`;
    const parsed = parseEventDetail(html, "moa2h3-styled-hares");
    expect(parsed.hares).toBe("Slip'n'Ride, Whip It Out");
  });

  it("#1578: scans past empty Hare(s) blocks to find the populated one", () => {
    // The live MoA2H3 Red Dress Run page emits the Hare(s) block twice
    // (responsive LG/XS variants). A defensive parser must skip a label-only
    // <p> followed by another label (Shiggy:) and walk to the next match.
    const html = `<html><body>
      <meta property="og:description" content='Event blurb with no labeled fields.' />
      <div>
        <p class="text-center"><strong>Hare(s):</strong></p>
        <p class="text-center"><strong>Shiggy: </strong></p>
      </div>
      <div>
        <p class="text-center"><strong>Hare(s):</strong></p>
        <p class="text-center">Slip'n'Ride, Whip It Out</p>
      </div>
    </body></html>`;
    const parsed = parseEventDetail(html, "moa2h3-moa2h3-red-dress-run");
    expect(parsed.hares).toBe("Slip'n'Ride, Whip It Out");
  });

  it("#1578: extracts venue + address + maps URL from Start Location Details DOM block", () => {
    // MoA2H3 Red Dress Run live layout: og:description is plain prose with no
    // labeled `Location:` field, and the structured venue lives in a
    // `.col-sm-6.location` column with an `<h4>Start Location Details</h4>`
    // heading. Without the DOM fallback, both location and address fell
    // through to undefined.
    const html = `<html><body>
      <meta property="og:description" content='Wanks! Join the wonderful Motown Ann Arbor Hash House Harriers for our first red dress run in many years.' />
      <div class="col-sm-6 location">
        <h4 class="text-center"><strong>Start Location Details</strong></h4>
        <div class="tab-content">
          <div class="tab-pane active" id="location">
            <p>West Park</p>
            <p><a href="//maps.google.com/maps?q=215 Chapin St, Ann Arbor, MI, 48103" target="_blank">215 Chapin St, Ann Arbor, MI, 48103</a></p>
          </div>
        </div>
      </div>
    </body></html>`;
    const parsed = parseEventDetail(html, "moa2h3-moa2h3-red-dress-run");
    expect(parsed.location).toBe("West Park");
    expect(parsed.locationAddress).toBe("215 Chapin St, Ann Arbor, MI, 48103");
    expect(parsed.locationUrl).toBe(
      "https://maps.google.com/maps?q=215 Chapin St, Ann Arbor, MI, 48103",
    );
  });

  it("#3629: files the Start Location address as the street, with the maps link as the URL", () => {
    const html = `<html><body>
      <meta property="og:description" content='Prom weekend.' />
      <div class="col-sm-6 location">
        <h4 class="text-center"><strong>Start Location Details</strong></h4>
        <p>Start for trail will be at hotel as well. </p>
        <p><a href="//maps.google.com/maps?q=562 Cross Creek Mall, Fayetteville, NC 28303" target="_blank">562 Cross Creek Mall, Fayetteville, NC 28303</a></p>
      </div>
    </body></html>`;
    const [event] = splitToRawEvents({ ...parseEventDetail(html, "ctrh3-the-last-prom-2026"), dates: ["2026-12-12"] }, "ctrh3-the-last-prom-2026");
    expect(event.location).toBe("Start for trail will be at hotel as well.");
    expect(event.locationStreet).toBe("562 Cross Creek Mall, Fayetteville, NC 28303");
    expect(event.locationUrl).toBe("https://maps.google.com/maps?q=562 Cross Creek Mall, Fayetteville, NC 28303");
  });

  it("#3629: leaves the street empty when the address is also the venue line", () => {
    const html = `<html><body>
      <meta property="og:description" content='Location of event: 9405 Alpine Ct, Norfolk, VA 23503' />
    </body></html>`;
    const [event] = splitToRawEvents({ ...parseEventDetail(html, "th3-address-only"), dates: ["2026-12-12"] }, "th3-address-only");
    expect(event.location).toBe("9405 Alpine Ct, Norfolk, VA 23503");
    expect(event.locationStreet).toBeUndefined();
  });

  it("#3629: does not file a note typed in the address line as the street", () => {
    const html = `<html><body>
      <div class="col-sm-6 location">
        <h4 class="text-center"><strong>Start Location Details</strong></h4>
        <p>Secret Campground</p>
        <p><a href="//maps.google.com/maps?q=Provided+upon+paying+rego">Provided upon paying rego</a></p>
      </div>
    </body></html>`;
    const [event] = splitToRawEvents({ ...parseEventDetail(html, "rego-note"), dates: ["2027-02-19"] }, "rego-note");
    expect(event.location).toBe("Secret Campground");
    expect(event.locationStreet).toBeUndefined();
  });

  it("#1578: prefers og:description location over DOM fallback when both present", () => {
    // Defensive: if a future event publishes both labeled fields and the DOM
    // block, the labeled fields are still authoritative (they're typed by
    // the host kennel; the DOM block is the form-rendered version).
    const html = `<html><body>
      <meta property="og:description" content='Prelube at the usual spot.

Location of event: 9405 Alpine Ct, Norfolk, VA 23503' />
      <div class="col-sm-6 location">
        <h4 class="text-center"><strong>Start Location Details</strong></h4>
        <p>Fallback Venue</p>
        <p><a href="//maps.google.com/maps?q=Wrong+Address">Wrong Address</a></p>
      </div>
    </body></html>`;
    const parsed = parseEventDetail(html, "doubled-location");
    expect(parsed.locationAddress).toBe("9405 Alpine Ct, Norfolk, VA 23503");
  });

  it("#806: prefers 'Location of event:' address over 'Parking:' block", () => {
    const html = `<html><body>
      <meta property="og:description" content='Cum celebrate AGM 2026.

Parking:
Bayview Elementary School.
1434 E Bayview Blvd, Norfolk, VA 23503

Location of event:
Castle of Princess Shadow.
9405 Alpine Ct, Norfolk, VA 23503' />
    </body></html>`;
    const parsed = parseEventDetail(html, "th3-agm-2026-pool-party");
    expect(parsed.locationAddress).toBe("9405 Alpine Ct, Norfolk, VA 23503");
  });

  it("extracts inline labeled address (same-line label)", () => {
    // Covers reviewer concern: the labeled regex previously required a
    // newline after the label, so `Location: 123 Main St` on one line fell
    // through to the fallback and picked the first (potentially wrong)
    // address in the description.
    const html = `<html><body>
      <meta property="og:description" content='Prelube at the usual spot.

Parking:
999 Wrong Pl, Norfolk, VA 23503

Location of event: 9405 Alpine Ct, Norfolk, VA 23503' />
    </body></html>`;
    const parsed = parseEventDetail(html, "inline-label-test");
    expect(parsed.locationAddress).toBe("9405 Alpine Ct, Norfolk, VA 23503");
  });

  it("cleans description by removing extracted fields", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.description).toBeDefined();
    // Should not contain the extracted field lines
    expect(parsed.description).not.toContain("**Hare(s):**");
    expect(parsed.description).not.toContain("**Cost:**");
    // Should contain the narrative text
    expect(parsed.description).toContain("Every dog needs to be put down eventually");
  });
});

// ── Multi-day event ──

const MULTI_DAY_HTML = `
<html>
<head>
  <title>Anthrax of Horrors 2025</title>
  <meta property="og:title" content="12/12 Anthrax of Horrors 2025" />
  <meta property="og:description" content='12/12 07:00 PM to 12/14 05:00 PM
A Hash Weekend

3 days of runs, drinking, and horror!

Prelube: Friday, December 12th - 7:00 show, 7:30 go
Location: Cody&apos;s Public House, 1658 W Barry Ave, Chicago, IL 60657

Main Event! Saturday, December 13th
Theme: Horror Movie Hash
Location: Revolution Brewery

Hangover Trail: Sunday, December 14th - 1:00 show, 1:30 go
Location: Holiday Club

**Hares:** Various hares each day

**Cost:** $119' />
</head>
<body>
  <a href="/kennels/CH3/">Chicago H3</a>
</body>
</html>`;

const ANTHRAX_INDEX_ENTRY = {
  slug: "anthrax-2025",
  kennelSlug: "CH3",
  title: "Anthrax of Horrors 2025",
  startDate: "12/12/25",
  startTime: "07:00 PM",
  type: "Hash Weekend",
  cost: "$119",
};

// #1560 PR B — NYC H3 5-Boro Pub Crawl: description uses per-day section
// headers (`**DAY N M/D —**`) instead of a single `MM/DD ... to MM/DD`
// range. Pre-PR-B the parser dropped Day 2 / Day 3 silently because no
// strategy recognized that format. Note the `og:description` is just a
// teaser — no time-range present — so the existing strategy 1 fails and
// strategy 2 (parseDayHeaderSections) takes over.
const FIVE_BORO_HTML = `
<html>
<head>
  <title>5-Boro Pub Crawl 2026</title>
  <meta property="og:title" content="1/15 5-Boro Pub Crawl 2026" />
  <meta property="og:description" content='**DAY 1 1/15 —** Friday night, Manhattan kickoff. Hares: Mudflap, Just Simon. 7:00 show, 7:30 go.
**DAY 2 1/16 —** Saturday morning, Brooklyn run. Hares: Cocktail Sausage. 10:00 show, 10:30 go.
**DAY 3 1/17 —** Sunday recovery, Queens brunch. Hares: TBD. 12:00 show, 12:30 go.

**Cost:** $75 for all three days' />
</head>
<body>
  <a href="/kennels/NYCH3/">NYC H3</a>
</body>
</html>`;

const FIVE_BORO_INDEX_ENTRY = {
  slug: "5-boro-2026",
  kennelSlug: "NYCH3",
  title: "5-Boro Pub Crawl 2026",
  startDate: "01/15/26",
  startTime: "07:00 PM",
  type: "Hash Weekend",
  cost: "$75",
};

// #1630 PR B Gemini review — Strategy 1 (`MM/DD ... to MM/DD`) had a
// silent year-rollover bug. A 12/31 → 1/1 NYE campout would emit endDate
// before startDate, producing an empty `generateDatesInRange` result.
const NYE_RANGE_HTML = `
<html>
<head>
  <title>New Year's Eve Campout 2026</title>
  <meta property="og:title" content="12/31 New Year's Eve Campout 2026" />
  <meta property="og:description" content='12/31 06:00 PM to 1/1 10:00 AM

Two-day NYE campout — Friday eve trail + Saturday recovery hike.

**Cost:** $50' />
</head>
<body>
  <a href="/kennels/NYCH3/">NYC H3</a>
</body>
</html>`;

const NYE_INDEX_ENTRY = {
  slug: "nye-campout-2026",
  kennelSlug: "NYCH3",
  title: "New Year's Eve Campout 2026",
  startDate: "12/31/26",
  startTime: "06:00 PM",
  type: "Hash Weekend",
  cost: "$50",
};

describe("parseEventDetail — Strategy 1 NYE year rollover (#1630 review)", () => {
  it("12/31 → 1/1 range produces 2 dates spanning the year boundary", () => {
    const parsed = parseEventDetail(NYE_RANGE_HTML, "nye-campout-2026", NYE_INDEX_ENTRY);
    expect(parsed.isMultiDay).toBe(true);
    expect(parsed.dates).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

// #1126 — Hash Rego publishes a per-event registration cost; splitToRawEvents
// must propagate ParsedEvent.cost onto every emitted RawEventData so the merge
// pipeline writes it to Event.cost.
function buildParsedHashRegoEvent(overrides: Partial<ParsedEvent> = {}): ParsedEvent {
  return {
    title: "EWH3 #1516: Bugs Bunny's Cream Pie",
    dates: ["2026-04-30"],
    startTimes: ["18:45"],
    kennelSlug: "EWH3",
    hostKennelName: "EWH3",
    isMultiDay: false,
    cost: "$10",
    ...overrides,
  };
}

describe("splitToRawEvents — cost propagation (#1126)", () => {
  const buildParsed = buildParsedHashRegoEvent;

  it("single-day event carries cost (EWH3 #1516)", () => {
    const events = splitToRawEvents(buildParsed(), "ewh3-1516");
    expect(events).toHaveLength(1);
    expect(events[0].cost).toBe("$10");
  });

  it("emits undefined cost when the source has none (additive — preserve existing)", () => {
    const events = splitToRawEvents(buildParsed({ cost: undefined }), "ewh3-1516");
    expect(events[0].cost).toBeUndefined();
  });

  it("multi-day series puts cost on the umbrella parent only, not each day", () => {
    const parsed = buildParsed({
      title: "EWH3 Campout",
      dates: ["2026-05-01", "2026-05-02", "2026-05-03"],
      startTimes: ["18:00", "10:00", "10:00"],
      isMultiDay: true,
      cost: "$85",
    });
    const events = splitToRawEvents(parsed, "ewh3-campout");
    expect(events).toHaveLength(3);
    // Day 1 doubles as the series parent — it carries the single registration fee.
    const parent = events.find((e) => e.seriesParent);
    expect(parent?.cost).toBe("$85");
    // Child days do NOT repeat the fee (would read as "$85/day").
    const children = events.filter((e) => !e.seriesParent);
    expect(children).toHaveLength(2);
    expect(children.every((e) => e.cost === undefined)).toBe(true);
  });
});

describe("parseEventDetail + splitToRawEvents — `DAY N M/D` headers (#1560 PR B)", () => {
  it("recognizes the multi-day description and emits three children", () => {
    const parsed = parseEventDetail(FIVE_BORO_HTML, "5-boro-2026", FIVE_BORO_INDEX_ENTRY);
    expect(parsed.isMultiDay).toBe(true);
    expect(parsed.dates).toEqual(["2026-01-15", "2026-01-16", "2026-01-17"]);
  });

  it("series parent (Day 1) carries seriesParent + endDate; later days are children", () => {
    const parsed = parseEventDetail(FIVE_BORO_HTML, "5-boro-2026", FIVE_BORO_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "5-boro-2026");
    expect(events).toHaveLength(3);

    // All three share the slug-based seriesId.
    expect(events.every((e) => e.seriesId === "5-boro-2026")).toBe(true);

    // Day 1 = parent; carries endDate; title without "(Day N)" suffix.
    expect(events[0].seriesParent).toBe(true);
    expect(events[0].endDate).toBe("2026-01-17");
    expect(events[0].title).not.toContain("(Day");

    // Days 2 + 3 are children.
    expect(events[1].seriesParent).toBeUndefined();
    expect(events[1].title).toContain("(Day 2)");
    expect(events[2].seriesParent).toBeUndefined();
    expect(events[2].title).toContain("(Day 3)");
  });
});

// #1560 PR D — Real-world 5-Boro 2026 format. Uses **WEEKDAY M/D —**
// (not **DAY N M/D**) AND Friday's section names GGFM as the per-day host.
// The umbrella event registers on hashrego under NYCH3 but Friday's trail
// is hosted by the sibling GGFM kennel.
const FIVE_BORO_2026_HTML = `
<html>
<head>
  <title>NYCH3 5-Boro Pub Crawl 2026</title>
  <meta property="og:title" content="6/26 NYCH3 5-Boro Pub Crawl 2026" />
  <meta property="og:description" content='**FRIDAY 6/26 — GGFM Strawberry Moon Trail**
Manhattan kickoff. 7:00 show, 7:30 go.
**SATURDAY 6/27 — 12th Annual 5-Borough Pub Crawl**
The main event. 12:00 show, 12:30 go.
**SUNDAY 6/28 — NYC Pride March Watch Party!**
Final day. 1:00 show, 1:30 go.

**Cost:** $75 for all three days' />
</head>
<body>
  <a href="/kennels/NYCH3/">NYC H3</a>
</body>
</html>`;

const FIVE_BORO_2026_INDEX_ENTRY = {
  slug: "nych3-5-boro-pub-crawl-2026",
  kennelSlug: "NYCH3",
  title: "NYCH3 5-Boro Pub Crawl 2026",
  startDate: "06/26/26",
  startTime: "07:00 PM",
  type: "Hash Weekend",
  cost: "$75",
};

const FIVE_BORO_KENNEL_PATTERNS = [
  ["Greater Gotham", "ggfm"],
  ["GGFM", "ggfm"],
  [String.raw`NYC\s*H3`, "nych3"],
] as const;

describe("parseEventDetail + splitToRawEvents — 5-Boro 2026 weekday-form + per-day kennel (#1560 PR D)", () => {
  it("parses three children with weekday section headers", () => {
    const parsed = parseEventDetail(
      FIVE_BORO_2026_HTML,
      "nych3-5-boro-pub-crawl-2026",
      FIVE_BORO_2026_INDEX_ENTRY,
      FIVE_BORO_KENNEL_PATTERNS,
    );
    expect(parsed.isMultiDay).toBe(true);
    expect(parsed.dates).toEqual(["2026-06-26", "2026-06-27", "2026-06-28"]);
  });

  it("Friday's perDayKennelCode is ggfm; Sat + Sun sections name no kennel → undefined", () => {
    const parsed = parseEventDetail(
      FIVE_BORO_2026_HTML,
      "nych3-5-boro-pub-crawl-2026",
      FIVE_BORO_2026_INDEX_ENTRY,
      FIVE_BORO_KENNEL_PATTERNS,
    );
    expect(parsed.perDayKennelCodes).toEqual(["ggfm", undefined, undefined]);
  });

  it("splitToRawEvents: synthetic parent (host kennel) + 3 day-children when Day 1 has per-day override", () => {
    // Day 1 (Friday) matches a `kennelPatterns` entry for `ggfm`, which
    // differs from the host kennel (NYCH3). The parser splits the umbrella
    // off into a SYNTHETIC parent row on Day 1's date, tagged with the host
    // kennel — and Day 1 becomes a regular child carrying the GGFM tag.
    const parsed = parseEventDetail(
      FIVE_BORO_2026_HTML,
      "nych3-5-boro-pub-crawl-2026",
      FIVE_BORO_2026_INDEX_ENTRY,
      FIVE_BORO_KENNEL_PATTERNS,
    );
    const events = splitToRawEvents(parsed, "nych3-5-boro-pub-crawl-2026");
    expect(events).toHaveLength(4);

    // Index 0 — synthetic host-kennel parent on Day 1's date.
    expect(events[0].seriesParent).toBe(true);
    expect(events[0].endDate).toBe("2026-06-28");
    expect(events[0].date).toBe("2026-06-26");
    expect(events[0].kennelTags).toEqual(["NYCH3"]);
    // Parent title carries NO "(Day N)" suffix (umbrella name).
    expect(events[0].title).not.toContain("(Day");
    // Parent has NO per-day fields (hares, startTime, location) — those
    // belong on the day's child row.
    expect(events[0].hares).toBeUndefined();
    expect(events[0].startTime).toBeUndefined();

    // Index 1 — Friday child overrides to GGFM. Title comes from the
    // section header ("GGFM Strawberry Moon Trail" — PR E.1) and the GGFM
    // prefix is stripped because the kennel pill already surfaces it
    // (PR E.2). No legacy "(Day N)" suffix.
    expect(events[1].seriesParent).toBeUndefined();
    expect(events[1].date).toBe("2026-06-26");
    expect(events[1].kennelTags).toEqual(["ggfm"]);
    expect(events[1].title).toBe("Strawberry Moon Trail");

    // Index 2 — Saturday child falls back to host kennel. Section title
    // "12th Annual 5-Borough Pub Crawl" doesn't lead with a kennel name,
    // so no prefix stripping applies.
    expect(events[2].seriesParent).toBeUndefined();
    expect(events[2].date).toBe("2026-06-27");
    expect(events[2].kennelTags).toEqual(["NYCH3"]);
    expect(events[2].title).toBe("12th Annual 5-Borough Pub Crawl");

    // Index 3 — Sunday child falls back to host kennel. Section title
    // "NYC Pride March Watch Party!" starts with "NYC" but the kennel
    // pattern requires `NYC\s*H3`, so the prefix stays.
    expect(events[3].seriesParent).toBeUndefined();
    expect(events[3].date).toBe("2026-06-28");
    expect(events[3].kennelTags).toEqual(["NYCH3"]);
    expect(events[3].title).toBe("NYC Pride March Watch Party!");
  });

  it("splitToRawEvents: ggfm-named Friday child rides on its sibling kennel even though parent is NYCH3-hosted", () => {
    // Tighter assertion of the cross-kennel child mechanic — this is the
    // whole point of PR D.5. Cross-source dedup with HashNYC's standalone
    // Friday GGFM row depends on the (kennel, date) match landing on the
    // child, not the parent.
    const parsed = parseEventDetail(
      FIVE_BORO_2026_HTML,
      "nych3-5-boro-pub-crawl-2026",
      FIVE_BORO_2026_INDEX_ENTRY,
      FIVE_BORO_KENNEL_PATTERNS,
    );
    const events = splitToRawEvents(parsed, "nych3-5-boro-pub-crawl-2026");
    // Find the non-parent Friday row.
    const fridayChild = events.find(
      (e) => e.date === "2026-06-26" && e.seriesParent !== true,
    );
    expect(fridayChild).toBeDefined();
    expect(fridayChild?.kennelTags).toEqual(["ggfm"]);
  });

  it("without kennelPatterns, Day 1 doubles as parent (3 events, all host kennel)", () => {
    // Backward-compat check: when no source patterns are declared, the
    // adapter falls back to the original PR B shape — Day 1 IS the parent,
    // no synthetic row prepended. All 3 events land on the host kennel.
    const parsed = parseEventDetail(
      FIVE_BORO_2026_HTML,
      "nych3-5-boro-pub-crawl-2026",
      FIVE_BORO_2026_INDEX_ENTRY,
      // No kennelPatterns argument.
    );
    const events = splitToRawEvents(parsed, "nych3-5-boro-pub-crawl-2026");
    expect(events).toHaveLength(3);
    expect(events[0].seriesParent).toBe(true);
    expect(events[0].date).toBe("2026-06-26");
    expect(events.every((e) => e.kennelTags[0] === "NYCH3")).toBe(true);
  });

  // Codex/CodeRabbit P1 review (PR #1667) — when Day 1's per-day pattern
  // matches the host kennel itself (e.g. NYCH3 section header on an NYCH3-
  // hosted weekend), the comparison must compare kennelCODES, not the host
  // display name. Otherwise the parser emits a spurious synthetic parent +
  // duplicate Day 1 row.
  it("does NOT emit synthetic parent when Day 1 override matches host kennelCode", () => {
    // Synthetic fixture: NYCH3-hosted weekend whose Day 1 section happens
    // to name NYCH3 directly. day1Code resolves to "nych3"; hostKennelCode
    // also resolves to "nych3" (parsed.kennelSlug.toLowerCase()). The
    // comparison must therefore be false → original 3-event Shape (1).
    const NYCH3_DAY1_HTML = `
      <html>
        <head>
          <meta property="og:title" content="6/26 NYCH3 Self-Hosted Weekend" />
          <meta property="og:description" content='**FRIDAY 6/26 — NYCH3 opening trail**
Manhattan kickoff.
**SATURDAY 6/27 — Brooklyn shenanigans**
Recovery day.' />
        </head>
        <body><a href="/kennels/NYCH3/">NYC H3</a></body>
      </html>`;
    const parsed = parseEventDetail(
      NYCH3_DAY1_HTML,
      "nych3-weekend",
      {
        slug: "nych3-weekend",
        kennelSlug: "NYCH3",
        title: "NYCH3 Self-Hosted Weekend",
        startDate: "06/26/26",
        startTime: "",
        type: "Hash Weekend",
        cost: "",
      },
      FIVE_BORO_KENNEL_PATTERNS,
    );
    // Day 1's kennelCode matches the host kennelCode → no synthetic parent.
    expect(parsed.perDayKennelCodes?.[0]).toBe("nych3");
    const events = splitToRawEvents(parsed, "nych3-weekend");
    expect(events).toHaveLength(2); // Shape (1): Day 1 IS the parent.
    expect(events[0].seriesParent).toBe(true);
    expect(events[0].date).toBe("2026-06-26");
    // No duplicate Day 1 row.
    expect(events.filter((e) => e.date === "2026-06-26")).toHaveLength(1);
  });
});

// #875 — PGH H3 NFL Draft Hash Weekend. Per-day venue/hares live in a
// `div.schedule` tab block in the page BODY (one `.tab-pane` per weekday), NOT
// in og:description (which carries only the umbrella blurb). Trimmed from the
// live page (hashrego.com/events/nfl-draft-hash-weekend-spectacular-2026,
// verified 2026-06-11), preserving the messy nested `<p><p><p>` markup.
const NFL_DRAFT_HTML = `
<html>
<head>
  <title>NFL Draft Hash Weekend Spectacular 2026</title>
  <meta property="og:title" content="04/22 NFL Draft Hash Weekend Spectacular 2026" />
  <meta property="og:description" content='The NFL draft is happening in Pittsburgh and all the kennels are coming together. Your rego includes all the events listed in the tabs below.' />
</head>
<body>
  <a href="/kennels/PGH-H3/">PGH H3</a>
  <div class="col-sm-6 schedule">
    <h4 class="text-center"><strong>Schedule of Events</strong></h4>
    <ul class="nav nav-tabs" role="tablist">
      <li class="active"><a href="#schedule-tab-2895" role="tab" data-toggle="tab">Wednesday</a></li>
      <li><a href="#schedule-tab-2896" role="tab" data-toggle="tab">Thursday</a></li>
      <li><a href="#schedule-tab-2897" role="tab" data-toggle="tab">Friday</a></li>
      <li><a href="#schedule-tab-2898" role="tab" data-toggle="tab">Saturday</a></li>
      <li><a href="#schedule-tab-2899" role="tab" data-toggle="tab">Sunday</a></li>
    </ul>
    <div class="tab-content">
      <div class="tab-pane active" id="schedule-tab-2895">
        <p><p><p>Our Darkside H3 kennel will kick things off with a longer harder run. Trail $5 for those who didn't rego for the whole week.</p></p>
        <p><p>When: 630pm gather 7pm on out<br />Where: Hop's Place<br />3037 Shadeland Ave, Pittsburgh, PA 15212<br />https://maps.app.goo.gl/cSPk3bJunnxN29Xu8</p><br /></p></p>
      </div>
      <div class="tab-pane" id="schedule-tab-2896">
        <p><p><p>Pittsburgh Inebriated Thirsty Thursday (PITT) H3 will take us on a scenic jaunt. Trail $5 for those who didn't rego for the whole week.</p></p>
        <p><p>When: 630pm gather 7pm on out<br />Where: Burghers at the Highline<br />46 S 4th St, Pittsburgh, PA 15219</p><br /></p></p>
      </div>
      <div class="tab-pane" id="schedule-tab-2897">
        <p><p><p>Tn@ H3 our ladies and non-binary kennel will be hosting an all gender run. Trail $5 for those who didn't rego for the whole week.</p></p>
        <p><p>When: 630pm gather 7pm on out<br />Where: Lorelei<br />124 S Highland Ave, Pittsburgh, PA 15206</p></p>
        <p><p>After Party:<br />6391 Stanton Ave</p><br /></p></p>
      </div>
      <div class="tab-pane" id="schedule-tab-2898">
        <p><p><p>PGH H3 the kennel you all know and love will be hosting a chaotic hash through the draft.</p></p>
        <p><p>When: 630pm gather 7pm on out<br />Where: The YMR<br />631 Suismon St, Pittsburgh, PA 15212</p><br /></p></p>
      </div>
      <div class="tab-pane" id="schedule-tab-2899">
        <p><p><p>Recovery brunch and farewells. Details on Discord.</p></p>
      </div>
    </div>
  </div>
</body>
</html>`;

const NFL_DRAFT_INDEX_ENTRY = {
  slug: "nfl-draft-hash-weekend-spectacular-2026",
  kennelSlug: "PGH-H3",
  title: "NFL Draft Hash Weekend Spectacular 2026",
  startDate: "04/22/26", // Wednesday
  startTime: "06:30 PM",
  type: "Hash Weekend",
  cost: "$85",
};

describe("parseScheduleTabs (#875)", () => {
  it("extracts per-day venue / street / maps / hares from schedule tabs", () => {
    const $ = cheerioLoad(NFL_DRAFT_HTML);
    const tabs = parseScheduleTabs($);
    expect(tabs.map((t) => t.weekday)).toEqual([
      "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
    ]);
    expect(tabs[0]).toMatchObject({
      venue: "Hop's Place",
      address: "3037 Shadeland Ave, Pittsburgh, PA 15212",
      mapsUrl: "https://maps.app.goo.gl/cSPk3bJunnxN29Xu8",
      startTime: "18:30",
      hares: "Darkside H3",
    });
    // Parenthesized acronym immediately before the suffix wins ("(PITT) H3").
    expect(tabs[1].hares).toBe("PITT H3");
    expect(tabs[1].venue).toBe("Burghers at the Highline");
    expect(tabs[1].mapsUrl).toBeUndefined();
    // Special-char kennel token survives.
    expect(tabs[2].hares).toBe("Tn@ H3");
    expect(tabs[2].venue).toBe("Lorelei");
    // First address after `Where:` wins — the After-Party line is ignored.
    expect(tabs[2].address).toBe("124 S Highland Ave, Pittsburgh, PA 15206");
    expect(tabs[3].hares).toBe("PGH H3");
    expect(tabs[3].venue).toBe("The YMR");
    // Sunday tab has no When/Where/H3 → all fields undefined (no leakage).
    expect(tabs[4].venue).toBeUndefined();
    expect(tabs[4].hares).toBeUndefined();
  });

  it("takes the maps URL from the anchor href, skips a When: line after Where:, and handles hyphenated paren codes", () => {
    // Edge cases flagged in review: (1) maps link wrapped in <a> (text-stripped
    // → only the href survives); (2) `When:` follows `Where:` and carries a digit
    // that must NOT be mistaken for the address; (3) a hyphenated kennel code in
    // the paren-acronym position.
    const html = `
<div class="schedule">
  <ul class="nav-tabs">
    <li><a>Saturday</a></li>
    <li><a>Sunday</a></li>
  </ul>
  <div class="tab-content">
    <div class="tab-pane">
      <p>The (D-Bag) H3 will host tonight.</p>
      <p>Where: The Pub<br />When: 6:30 PM<br />100 Main St, Town, PA 19000<br /><a href="https://maps.app.goo.gl/abc123">Get Directions</a></p>
    </div>
    <div class="tab-pane">
      <p>Recovery brunch.</p>
    </div>
  </div>
</div>`;
    const tabs = parseScheduleTabs(cheerioLoad(html));
    expect(tabs[0]).toMatchObject({
      venue: "The Pub",
      address: "100 Main St, Town, PA 19000", // NOT "When: 6:30 PM"
      mapsUrl: "https://maps.app.goo.gl/abc123", // from href, not body text
      hares: "D-Bag H3", // hyphenated paren acronym
    });
  });
});

describe("parseEventDetail + splitToRawEvents — NFL Draft schedule tabs (#875)", () => {
  it("derives the 5 consecutive dates by anchoring weekday tabs to the start date", () => {
    const parsed = parseEventDetail(
      NFL_DRAFT_HTML,
      "nfl-draft-hash-weekend-spectacular-2026",
      NFL_DRAFT_INDEX_ENTRY,
    );
    expect(parsed.isMultiDay).toBe(true);
    expect(parsed.dates).toEqual([
      "2026-04-22", "2026-04-23", "2026-04-24", "2026-04-25", "2026-04-26",
    ]);
    expect(parsed.endDate).toBe("2026-04-26");
  });

  it("emits a Day-1 parent + 4 children, each with its own venue/street/hares", () => {
    const parsed = parseEventDetail(
      NFL_DRAFT_HTML,
      "nfl-draft-hash-weekend-spectacular-2026",
      NFL_DRAFT_INDEX_ENTRY,
    );
    const events = splitToRawEvents(parsed, "nfl-draft-hash-weekend-spectacular-2026");
    expect(events).toHaveLength(5);

    // Day 1 (Wednesday) doubles as the series parent AND carries Wednesday's
    // per-day venue/hares (#875) — not just the umbrella defaults.
    expect(events[0].date).toBe("2026-04-22");
    expect(events[0].seriesParent).toBe(true);
    expect(events[0].endDate).toBe("2026-04-26");
    expect(events[0].title).toBe("NFL Draft Hash Weekend Spectacular 2026");
    expect(events[0].kennelTags).toEqual(["PGH-H3"]);
    expect(events[0].location).toBe("Hop's Place");
    expect(events[0].locationStreet).toBe("3037 Shadeland Ave, Pittsburgh, PA 15212");
    expect(events[0].locationUrl).toBe("https://maps.app.goo.gl/cSPk3bJunnxN29Xu8");
    expect(events[0].hares).toBe("Darkside H3");
    expect(events[0].cost).toBe("$85"); // registration cost on the umbrella only

    // Thursday child.
    expect(events[1].date).toBe("2026-04-23");
    expect(events[1].seriesParent).toBeUndefined();
    expect(events[1].location).toBe("Burghers at the Highline");
    expect(events[1].locationStreet).toBe("46 S 4th St, Pittsburgh, PA 15219");
    expect(events[1].hares).toBe("PITT H3");
    expect(events[1].kennelTags).toEqual(["PGH-H3"]); // host kennel — hares ≠ kennelTag
    expect(events[1].cost).toBeUndefined(); // not repeated per day

    // Friday + Saturday children.
    expect(events[2].location).toBe("Lorelei");
    expect(events[2].hares).toBe("Tn@ H3");
    expect(events[3].location).toBe("The YMR");
    expect(events[3].hares).toBe("PGH H3");

    // Sunday child — sparse tab → falls back to whole-event (undefined here).
    expect(events[4].date).toBe("2026-04-26");
    expect(events[4].location).toBeUndefined();
    expect(events[4].hares).toBeUndefined();
  });

  it("refuses the tab split when the first tab weekday ≠ the index start date", () => {
    // Guard against a stale/shifted index date: if Day 0's weekday (Wednesday)
    // doesn't match the indexed start date (here a Tuesday), anchoring the tabs
    // would pair every day's venue/hares with the wrong date. The parser must
    // bail to the single indexed event rather than publish misaligned data.
    const entry = { ...NFL_DRAFT_INDEX_ENTRY, startDate: "04/21/26" }; // Tuesday
    const parsed = parseEventDetail(NFL_DRAFT_HTML, NFL_DRAFT_INDEX_ENTRY.slug, entry);
    expect(parsed.isMultiDay).toBe(false);
    expect(parsed.dates).toEqual(["2026-04-21"]);
    expect(parsed.perDayLocations).toBeUndefined();
  });
});

describe("parseEventDetail (multi-day)", () => {
  it("detects multi-day event from date range", () => {
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    expect(parsed.isMultiDay).toBe(true);
  });

  it("generates dates for each day in range", () => {
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    expect(parsed.dates).toHaveLength(3);
    expect(parsed.dates[0]).toBe("2025-12-12");
    expect(parsed.dates[1]).toBe("2025-12-13");
    expect(parsed.dates[2]).toBe("2025-12-14");
  });

  it("extracts kennel slug", () => {
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    expect(parsed.kennelSlug).toBe("CH3");
  });
});

// ── splitToRawEvents ──

describe("splitToRawEvents", () => {
  it("produces one event for single-day", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "bfmh3-agm-2026");
    expect(events).toHaveLength(1);
    expect(events[0].date).toBe("2026-02-05");
    expect(events[0].kennelTags[0]).toBe("BFMH3");
    expect(events[0].sourceUrl).toBe("https://hashrego.com/events/bfmh3-agm-2026");
    expect(events[0].externalLinks).toEqual([
      { url: "https://hashrego.com/events/bfmh3-agm-2026", label: "Hash Rego" },
    ]);
  });

  it("does not set seriesId for single-day events", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "bfmh3-agm-2026");
    expect(events[0].seriesId).toBeUndefined();
  });

  it("produces multiple events for multi-day with seriesId", () => {
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "anthrax-2025");
    expect(events).toHaveLength(3);
    expect(events[0].date).toBe("2025-12-12");
    expect(events[1].date).toBe("2025-12-13");
    expect(events[2].date).toBe("2025-12-14");

    // All share the same seriesId
    expect(events[0].seriesId).toBe("anthrax-2025");
    expect(events[1].seriesId).toBe("anthrax-2025");
    expect(events[2].seriesId).toBe("anthrax-2025");
  });

  it("first day is the series parent (no day suffix); later days carry the suffix", () => {
    // #1560 PR B — the earliest day represents the whole series, so it
    // keeps the umbrella title verbatim. Later days get the "(Day N)"
    // suffix so they're recognizable inside the parent's expanded
    // timeline.
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "anthrax-2025");
    expect(events[0].title).not.toContain("(Day");
    expect(events[1].title).toContain("(Day 2)");
    expect(events[2].title).toContain("(Day 3)");
  });

  it("first day is marked seriesParent and carries the inclusive endDate", () => {
    // #1560 PR B — explicit parent flag + endDate give the UI's
    // date-range chip + "+ N trails" badge a deterministic anchor.
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "anthrax-2025");
    expect(events[0].seriesParent).toBe(true);
    expect(events[0].endDate).toBe("2025-12-14");
    expect(events[1].seriesParent).toBeUndefined();
    expect(events[1].endDate).toBeUndefined();
    expect(events[2].seriesParent).toBeUndefined();
    expect(events[2].endDate).toBeUndefined();
  });

  it("all multi-day events share the same Hash Rego link", () => {
    const parsed = parseEventDetail(MULTI_DAY_HTML, "anthrax-2025", ANTHRAX_INDEX_ENTRY);
    const events = splitToRawEvents(parsed, "anthrax-2025");
    for (const e of events) {
      expect(e.externalLinks).toEqual([
        { url: "https://hashrego.com/events/anthrax-2025", label: "Hash Rego" },
      ]);
    }
  });
});

// ── parseDayHeaderSections (#1560 PR B) ──

describe("parseDayHeaderSections", () => {
  // Table-driven per memory `feedback_it_each_for_sonar_cpd.md` — single
  // it() blocks with shared boilerplate would trip CPD.
  it.each([
    {
      label: "NYC 5-Boro Pub Crawl — markdown bold + em-dash",
      desc: "**DAY 1 1/15 —** Friday night, Manhattan...\n**DAY 2 1/16 —** Saturday brunch, Brooklyn...\n**DAY 3 1/17 —** Sunday recovery, Queens...",
      anchor: "2026-01-15",
      expected: ["2026-01-15", "2026-01-16", "2026-01-17"],
    },
    {
      label: "Mixed case 'Day N: M/D'",
      desc: "Day 1: 2/14 — Valentine's trail\nDay 2: 2/15 — Recovery brunch",
      anchor: "2026-02-14",
      expected: ["2026-02-14", "2026-02-15"],
    },
    {
      label: "Bare 'Day N M/D' without colon or em-dash",
      desc: "Day 1 3/21 evening run\nDay 2 3/22 morning hike\nDay 3 3/23 brunch",
      anchor: "2026-03-21",
      expected: ["2026-03-21", "2026-03-22", "2026-03-23"],
    },
    {
      label: "Sorts mis-ordered headers by date",
      desc: "**DAY 3 1/17 —** Sunday\n**DAY 1 1/15 —** Friday\n**DAY 2 1/16 —** Saturday",
      anchor: "2026-01-15",
      expected: ["2026-01-15", "2026-01-16", "2026-01-17"],
    },
    {
      label: "Deduplicates same-date headers",
      desc: "**DAY 1 1/15 —** Friday morning\n**DAY 1 1/15 —** Friday evening",
      anchor: "2026-01-15",
      expected: [],
    },
    {
      // Gemini review on PR #1630 — year-rollover regression. Without the
      // anchor-based year bump the parser would emit Jan 1 alongside Dec
      // 31 under the SAME year, so the sort would produce the wrong
      // chronological order.
      label: "NYE rollover — 12/31 → 1/1 lands in following year",
      desc: "**DAY 1 12/31 —** Friday NYE\n**DAY 2 1/1 —** Saturday New Year",
      anchor: "2026-12-31",
      expected: ["2026-12-31", "2027-01-01"],
    },
    {
      label: "NYE rollover — 12/30 / 12/31 / 1/1 / 1/2 four-day campout",
      desc: "**DAY 1 12/30 —**\n**DAY 2 12/31 —**\n**DAY 3 1/1 —**\n**DAY 4 1/2 —**",
      anchor: "2026-12-30",
      expected: ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
    },
    {
      // Prod validation finding post-PR D (#1667): Hash Rego registered NYC
      // 5-Boro Pub Crawl 2026 with index startDate `6/27/26` (Saturday — the
      // main pub-crawl day), NOT `6/26/26` (Friday — the kickoff). The
      // pre-#1668 year-rollover heuristic ("any candidate < anchor → year+1")
      // wrongly promoted Friday's `6/26` to 2027. The 90-day gap guard
      // ensures within-month admin off-by-one days stay in the same year.
      label: "5-Boro 2026: Friday 6/26 stays in 2026 when anchor is Saturday 6/27",
      desc: "**FRIDAY 6/26 — GGFM trail**\n**SATURDAY 6/27 — Pub Crawl**\n**SUNDAY 6/28 — Watch Party**",
      anchor: "2026-06-27",
      expected: ["2026-06-26", "2026-06-27", "2026-06-28"],
    },
    {
      label: "60-day gap stays in same year (not far enough for year bump)",
      desc: "**DAY 1 1/1 —** January start\n**DAY 2 2/15 —** Feb middle",
      anchor: "2026-02-15", // ~45 days before 2/15
      expected: ["2026-01-01", "2026-02-15"],
    },
  ])("$label", ({ desc, anchor, expected }) => {
    expect(parseDayHeaderSections(desc, anchor).map((e) => e.date)).toEqual(expected);
  });

  it("returns [] when only one day header is present (no false-positive series)", () => {
    expect(parseDayHeaderSections("**DAY 1 4/4 —** opening only", "2026-04-04")).toEqual([]);
  });

  it("returns [] when description has no Day N M/D headers at all", () => {
    expect(parseDayHeaderSections("Just a normal trail description, no days.", "2026-01-01")).toEqual([]);
  });

  it("does not match 'Memorial Day' / 'Day of' / other 'Day' false positives", () => {
    // The required `\d+(?::|\s)\s*\d{1,2}/\d{1,2}` tail rules out bare
    // "Day" mentions that aren't day-section headers.
    expect(parseDayHeaderSections("Memorial Day weekend, Day of reckoning.", "2026-05-25")).toEqual([]);
  });

  // Codex P1 review on PR #1630 — section times stay paired with their
  // header even when the headers are listed out of chronological order.
  it("pairs each day's startTime with its own header even when headers are listed out of order", () => {
    const desc =
      "**DAY 3 1/17 —** Sunday 12:00 show, 12:30 go.\n" +
      "**DAY 1 1/15 —** Friday 7:00 show, 7:30 go.\n" +
      "**DAY 2 1/16 —** Saturday 10:00 show, 10:30 go.";
    const entries = parseDayHeaderSections(desc, "2026-01-15");
    // Sorted by date — but each entry carries the time from its own
    // section, not the time at the matching index in document order.
    expect(entries.map((e) => e.date)).toEqual([
      "2026-01-15", "2026-01-16", "2026-01-17",
    ]);
    expect(entries.map((e) => e.startTime)).toEqual([
      "19:00", "10:00", "12:00",
    ]);
    // (AM-bias adjustment: hours 1–9 bump to PM (+12). 7:00 → 19:00.
    // 10:00 and 12:00 are outside the 1–9 range so they stay unchanged.
    // Matches `extractPerDayStartTimes`' legacy semantics, which biases
    // hashrego's bare "7:00 show" toward 7 PM but leaves explicit
    // morning starts like "10:00 go" alone.)
  });

  it("returns startTime: undefined for a section that has no show/go/start time", () => {
    const desc = "**DAY 1 4/4 —** Friday (no time given).\n**DAY 2 4/5 —** Saturday 10:00 go.";
    const entries = parseDayHeaderSections(desc, "2026-04-04");
    expect(entries).toEqual([
      { date: "2026-04-04", startTime: undefined },
      { date: "2026-04-05", startTime: "10:00" },
    ]);
  });

  // ── PR D.4 — Weekday-form section headers (5-Boro Pub Crawl) ──
  it.each([
    {
      label: "NYC 5-Boro 2026 — **FRIDAY 6/26 —** / **SATURDAY 6/27 —** / **SUNDAY 6/28 —**",
      desc:
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "**SATURDAY 6/27 — 12th Annual 5-Borough Pub Crawl**\n" +
        "**SUNDAY 6/28 — NYC Pride March Watch Party!**",
      anchor: "2026-06-26",
      expected: ["2026-06-26", "2026-06-27", "2026-06-28"],
    },
    {
      label: "Mixed Day-form + Weekday-form merged into one series",
      desc: "**DAY 1 1/15 —** Friday\n**SATURDAY 1/16 —** Saturday",
      anchor: "2026-01-15",
      expected: ["2026-01-15", "2026-01-16"],
    },
    {
      label: "Abbreviated weekday forms (Mon/Tues/Wed/Thu/Fri/Sat/Sun)",
      desc: "**FRI 3/13 —** Friday\n**SAT 3/14 —** Saturday\n**SUN 3/15 —** Sunday",
      anchor: "2026-03-13",
      expected: ["2026-03-13", "2026-03-14", "2026-03-15"],
    },
    {
      label: "Lowercase weekday names still match (case-insensitive) when bold-anchored",
      desc: "**friday 4/3 —** trail\n**saturday 4/4 —** brunch",
      anchor: "2026-04-03",
      expected: ["2026-04-03", "2026-04-04"],
    },
  ])("weekday form — $label", ({ desc, anchor, expected }) => {
    expect(parseDayHeaderSections(desc, anchor).map((e) => e.date)).toEqual(expected);
  });

  // Codex review on PR D — the previous unanchored WEEKDAY regex would
  // bogusly match prose like "Friday 4/3 trail, Saturday 4/4 brunch" and
  // emit a multi-day series for any event whose description happens to
  // mention two weekday-form date references. Tightening to require `**`
  // markdown bold anchor + dash/colon delimiter after M/D blocks that.
  it.each([
    {
      label: "free-form prose with two weekday-form dates emits NO series",
      desc: "Friday 4/3 trail at Central Park, Saturday 4/4 brunch follow-up",
      anchor: "2026-04-03",
    },
    {
      label: "weekday + M/D without bold markers (one mention) emits no series",
      desc: "Meet Friday 4/3 at 7pm",
      anchor: "2026-04-03",
    },
    {
      label: "weekday + M/D in bold but missing trailing delimiter emits no series",
      desc: "**Friday 4/3** Trail name\n**Saturday 4/4** Trail name",
      anchor: "2026-04-03",
    },
  ])("WEEKDAY anchoring guards prose: $label", ({ desc, anchor }) => {
    expect(parseDayHeaderSections(desc, anchor)).toEqual([]);
  });

  // ── PR D.5 — Per-day kennel attribution via section text patterns ──
  describe("per-day kennel attribution", () => {
    const FIVE_BORO_PATTERNS = [
      ["Greater Gotham", "ggfm"],
      ["GGFM", "ggfm"],
      [String.raw`NYC\s*H3`, "nych3"],
    ] as const;

    it("overrides Friday's kennelCode to ggfm when section text names GGFM", () => {
      const desc =
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "Meet at the bar.\n" +
        "**SATURDAY 6/27 — 12th Annual 5-Borough Pub Crawl**\n" +
        "Bring cash.\n" +
        "**SUNDAY 6/28 — NYC Pride March Watch Party!**\n" +
        "Hosted by NYCH3.";
      const entries = parseDayHeaderSections(desc, "2026-06-26", FIVE_BORO_PATTERNS);
      expect(entries.map((e) => ({ date: e.date, kennelCode: e.kennelCode }))).toEqual([
        { date: "2026-06-26", kennelCode: "ggfm" },
        { date: "2026-06-27", kennelCode: undefined },
        { date: "2026-06-28", kennelCode: "nych3" },
      ]);
    });

    it("returns kennelCode: undefined for every day when no source patterns are provided", () => {
      const desc =
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "**SATURDAY 6/27 — 5-Borough Pub Crawl**\n";
      const entries = parseDayHeaderSections(desc, "2026-06-26");
      expect(entries.every((e) => e.kennelCode === undefined)).toBe(true);
    });

    it("returns kennelCode: undefined when section text doesn't match any pattern", () => {
      const desc =
        "**SATURDAY 6/27 — Generic kickoff**\n" +
        "**SUNDAY 6/28 — Recovery brunch**\n";
      const entries = parseDayHeaderSections(desc, "2026-06-27", FIVE_BORO_PATTERNS);
      expect(entries.every((e) => e.kennelCode === undefined)).toBe(true);
    });

    it("first-match-wins when multiple patterns hit the same section", () => {
      // Section text names BOTH GGFM and NYCH3; first pattern in the list wins.
      const desc =
        "**FRIDAY 6/26 — GGFM trail, hosted by NYCH3**\n" +
        "**SATURDAY 6/27 — Recovery**\n";
      const entries = parseDayHeaderSections(desc, "2026-06-26", FIVE_BORO_PATTERNS);
      expect(entries[0].kennelCode).toBe("ggfm");
    });

    // Codex review on PR D — `compileKennelPatterns` must be fail-soft.
    // A single invalid regex source must NOT throw during detail parsing
    // (which would strip the per-day attribution for every multi-day event
    // until the config is fixed).
    it("ignores invalid regex patterns instead of throwing", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const BAD_PATTERNS = [
        ["[unclosed", "broken"], // invalid regex source
        ["GGFM", "ggfm"],         // valid — should still apply
      ] as const;
      const desc =
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "**SATURDAY 6/27 — Recovery**\n";
      const entries = parseDayHeaderSections(desc, "2026-06-26", BAD_PATTERNS);
      expect(entries[0].kennelCode).toBe("ggfm");
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });

    it("returns no kennel codes (but still parses dates) when ALL patterns are invalid", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const ALL_BAD = [["[", "x"], ["(", "y"]] as const;
      const desc =
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "**SATURDAY 6/27 — Recovery**\n";
      const entries = parseDayHeaderSections(desc, "2026-06-26", ALL_BAD);
      expect(entries.map((e) => e.date)).toEqual(["2026-06-26", "2026-06-27"]);
      expect(entries.every((e) => e.kennelCode === undefined)).toBe(true);
      warn.mockRestore();
    });
  });

  // ── PR E.1 — Per-day section title extraction ──
  describe("per-day section title (PR E.1)", () => {
    it("captures the section header text after the M/D delimiter", () => {
      const desc =
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "**SATURDAY 6/27 — 12th Annual 5-Borough Pub Crawl**\n" +
        "**SUNDAY 6/28 — NYC Pride March Watch Party!**";
      const entries = parseDayHeaderSections(desc, "2026-06-26");
      // No kennel patterns → no prefix stripping → titles verbatim from source.
      expect(entries.map((e) => e.sectionTitle)).toEqual([
        "GGFM Strawberry Moon Trail",
        "12th Annual 5-Borough Pub Crawl",
        "NYC Pride March Watch Party!",
      ]);
    });

    it("returns sectionTitle: undefined when the header line carries no title", () => {
      // `**DAY 1 12/30 —**` followed by a newline → no title on the
      // header line. The blurb on the next line belongs to the section
      // body, not the header.
      const desc =
        "**DAY 1 12/30 —**\nBlurb describing day one.\n" +
        "**DAY 2 12/31 —**\nMore blurb here.";
      const entries = parseDayHeaderSections(desc, "2026-12-30");
      expect(entries.every((e) => e.sectionTitle === undefined)).toBe(true);
    });

    it("strips trailing punctuation but preserves bang/question", () => {
      // ", " gets dropped; "!" stays. Both behaviors are intentional —
      // the camp's emphatic punctuation is part of the trail's identity.
      const desc =
        "**FRIDAY 6/26 — Strawberry Moon Trail,**\n" +
        "**SATURDAY 6/27 — Pub Crawl!**";
      const entries = parseDayHeaderSections(desc, "2026-06-26");
      expect(entries[0].sectionTitle).toBe("Strawberry Moon Trail");
      expect(entries[1].sectionTitle).toBe("Pub Crawl!");
    });

    // CodeRabbit PR #1697 review — DAY_NUMBER_HEADER_RE ends at `\b` after
    // the day digit and does NOT consume the trailing `—` delimiter (unlike
    // WEEKDAY_HEADER_RE which explicitly eats `\s*[-—:]`). The slice handed
    // to `extractSectionTitle` for `**DAY 1 6/26 — Friday Kickoff**` starts
    // at ` — Friday Kickoff**`, so the helper must strip the leading
    // delimiter or the title lands as "— Friday Kickoff".
    it("strips leading delimiter on Day-form headers (asymmetry with WEEKDAY-form)", () => {
      const desc =
        "**DAY 1 6/26 — Friday Kickoff**\n" +
        "**DAY 2 6/27 — Saturday Main**";
      const entries = parseDayHeaderSections(desc, "2026-06-26");
      expect(entries[0].sectionTitle).toBe("Friday Kickoff");
      expect(entries[1].sectionTitle).toBe("Saturday Main");
    });

    it("strips multiple leading delimiter chars + whitespace combos", () => {
      // Defensive: a typo'd `— — title` or `:– title` should still produce
      // a clean title rather than carrying delimiter cruft.
      const desc =
        "**DAY 1 6/26 —— Double Dash**\n" +
        "**DAY 2 6/27 :– Mixed Delim**";
      const entries = parseDayHeaderSections(desc, "2026-06-26");
      expect(entries[0].sectionTitle).toBe("Double Dash");
      expect(entries[1].sectionTitle).toBe("Mixed Delim");
    });

    // CodeRabbit PR #1697 review — bare `Day N M/D` headers (no `—` / `:`
    // delimiter) carry description content after the date, NOT a title.
    // Pre-fix, the parser would emit "evening run" as Day 1's title and
    // rewrite the Event.title + fingerprint on every existing such row.
    // Post-fix, day-number headers require an explicit trailing delimiter
    // before extractSectionTitle returns a title; bare forms get
    // sectionTitle: undefined so the caller falls back to "(Day N)".
    it("day-number header without trailing delimiter returns sectionTitle: undefined", () => {
      const desc =
        "Day 1 3/21 evening run\n" +
        "Day 2 3/22 morning hike\n" +
        "Day 3 3/23 brunch";
      const entries = parseDayHeaderSections(desc, "2026-03-21");
      expect(entries.map((e) => e.sectionTitle)).toEqual([undefined, undefined, undefined]);
    });

    it("day-number header WITH trailing delimiter still extracts the title", () => {
      // Same shape as the regression for bare Day-form (above) but each
      // header has an explicit `—` delimiter — title extraction fires.
      const desc =
        "Day 1 3/21 — Friday Kickoff\n" +
        "Day 2 3/22 — Saturday Main";
      const entries = parseDayHeaderSections(desc, "2026-03-21");
      expect(entries.map((e) => e.sectionTitle)).toEqual([
        "Friday Kickoff",
        "Saturday Main",
      ]);
    });
  });

  // ── PR E.2 — Kennel-prefix stripping ──
  describe("kennel-prefix stripping from section title (PR E.2)", () => {
    const PATTERNS = [
      ["Greater Gotham", "ggfm"],
      ["GGFM", "ggfm"],
      [String.raw`NYC\s*H3`, "nych3"],
    ] as const;

    it("strips a leading kennel name when the kennel pill carries the same identity", () => {
      // Friday: "GGFM Strawberry Moon Trail" + ggfm pill → "Strawberry Moon Trail"
      const desc = "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n**SATURDAY 6/27 — Recovery**";
      const entries = parseDayHeaderSections(desc, "2026-06-26", PATTERNS);
      expect(entries[0].sectionTitle).toBe("Strawberry Moon Trail");
      // Saturday has no kennel match → no strip.
      expect(entries[1].sectionTitle).toBe("Recovery");
    });

    it("matches alternate kennel-name spellings via the same kennelCode", () => {
      // "Greater Gotham" and "GGFM" both map to `ggfm`. Either prefix
      // should strip cleanly.
      const desc = "**FRIDAY 6/26 — Greater Gotham Moon Trail**\n**SATURDAY 6/27 — Recovery**";
      const entries = parseDayHeaderSections(desc, "2026-06-26", PATTERNS);
      expect(entries[0].sectionTitle).toBe("Moon Trail");
    });

    it("preserves the prefix when stripping would leave under MIN_STRIPPED_TITLE_LENGTH chars", () => {
      // "GGFM ✨" → stripped would be "✨" (1 char). Better to keep the prefix
      // than render a 1-char card.
      const desc = "**FRIDAY 6/26 — GGFM ✨**\n**SATURDAY 6/27 — Recovery**";
      const entries = parseDayHeaderSections(desc, "2026-06-26", PATTERNS);
      expect(entries[0].sectionTitle).toBe("GGFM ✨");
    });

    it("no-op when no kennel pattern matches", () => {
      // Saturday's section text doesn't name any kennel in PATTERNS.
      const desc = "**SATURDAY 6/27 — Generic Saturday Trail**\n**SUNDAY 6/28 — More**";
      const entries = parseDayHeaderSections(desc, "2026-06-27", PATTERNS);
      expect(entries[0].sectionTitle).toBe("Generic Saturday Trail");
    });

    it("no-op when no patterns are configured", () => {
      // Without kennelPatterns, the section title flows through verbatim
      // even when it leads with what looks like a kennel name.
      const desc = "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n**SATURDAY 6/27 — Recovery**";
      const entries = parseDayHeaderSections(desc, "2026-06-26");
      expect(entries[0].sectionTitle).toBe("GGFM Strawberry Moon Trail");
    });

    // Codacy ReDoS review on PR #1697 — the anchored regex used to strip
    // a kennel prefix is now pre-built in `compileKennelPatterns` rather
    // than dynamically constructed at the strip site. This regression test
    // exercises a pathological title length to confirm the matcher stays
    // linear-time on operator-curated patterns. (Patterns themselves are
    // seed-controlled, but the test pins the linear behavior so a future
    // pattern change won't silently introduce a backtracking shape.)
    it("strip handles pathological title length without runaway backtracking", () => {
      const longTitle = "GGFM " + "Strawberry ".repeat(2000) + "Trail";
      const desc = `**FRIDAY 6/26 — ${longTitle}**\n**SATURDAY 6/27 — Recovery**`;
      const start = Date.now();
      const entries = parseDayHeaderSections(desc, "2026-06-26", PATTERNS);
      const elapsedMs = Date.now() - start;
      // GGFM prefix stripped; title body preserved.
      expect(entries[0].sectionTitle?.startsWith("Strawberry")).toBe(true);
      // Linear-time bound — should be way under 500ms even on slow CI;
      // a backtracking regex on a ~20KB input would push 10s+.
      expect(elapsedMs).toBeLessThan(500);
    });

    // Codacy ReDoS review on PR #1697 — `compileKennelPatterns` now runs
    // every operator-supplied source through `safe-regex2.isSafeRegex` and
    // rejects ReDoS-prone patterns fail-soft. Verifies the catastrophic-
    // backtracking shape `(a+)+$` is skipped (with warn), while neighboring
    // safe patterns still compile + apply.
    it("rejects ReDoS-prone patterns fail-soft via safe-regex2", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const UNSAFE_MIX = [
        ["(a+)+$", "bad"],            // classic catastrophic backtracking shape
        ["GGFM", "ggfm"],             // safe — should still apply
      ] as const;
      const desc =
        "**FRIDAY 6/26 — GGFM Strawberry Moon Trail**\n" +
        "**SATURDAY 6/27 — Recovery**";
      const entries = parseDayHeaderSections(desc, "2026-06-26", UNSAFE_MIX);
      // GGFM prefix-strip still works — the safe pattern survives compile.
      expect(entries[0].sectionTitle).toBe("Strawberry Moon Trail");
      // The unsafe pattern logged a warn (specific copy contains "ReDoS-prone").
      const warnCalls = warn.mock.calls.flatMap((args) => args.map(String));
      expect(warnCalls.some((s) => s.includes("ReDoS-prone"))).toBe(true);
      warn.mockRestore();
    });
  });

  // ── PR E.1 + E.2 integration with splitToRawEvents ──
  describe("splitToRawEvents uses section titles as child titles (PR E.1)", () => {
    it("falls back to '(Day N)' when description has no section titles", () => {
      // `**DAY 1 6/26 —**` with no title on the header line → fallback to
      // legacy "${parent.title} (Day N)" form for every child.
      const HTML = `
        <html>
          <head>
            <meta property="og:title" content="06/26 NYE Campout Title" />
            <meta property="og:description" content='**DAY 1 6/26 —**
First day, no title on this line.
**DAY 2 6/27 —**
Second day, also bare.' />
          </head>
          <body><a href="/kennels/NYCH3/">NYC H3</a></body>
        </html>`;
      const parsed = parseEventDetail(HTML, "nye-bare", {
        slug: "nye-bare",
        kennelSlug: "NYCH3",
        title: "NYE Campout Title",
        startDate: "06/26/26",
        startTime: "",
        type: "Hash Weekend",
        cost: "",
      });
      const events = splitToRawEvents(parsed, "nye-bare");
      // Shape (1) — Day 1 is the parent, Day 2 is the child.
      expect(events).toHaveLength(2);
      expect(events[0].title).toBe("NYE Campout Title"); // parent
      expect(events[1].title).toBe("NYE Campout Title (Day 2)"); // child fallback
    });
  });
});

// ── detectVenueWeekendEndDate (#1560 PR C) ──

describe("detectVenueWeekendEndDate", () => {
  // Table-driven per memory `feedback_it_each_for_sonar_cpd.md`.
  it.each([
    {
      label: "MadisonH3 Token Run — Friday/Saturday/Sunday weekend",
      // 2026-01-16 is a Friday; Sunday is +2 days.
      desc: "Token Run Campout! Friday arrival 6pm, Saturday trail at 10am, Sunday brunch then home.",
      title: "Token Run Campout 2026",
      start: "2026-01-16",
      expected: "2026-01-18",
    },
    {
      label: "Trigger word in TITLE alone — description has no trigger but does mention weekdays",
      desc: "Friday arrival, Saturday main trail, Sunday brunch.",
      title: "Annual Weekend Retreat",
      start: "2026-01-16",
      expected: "2026-01-18",
    },
    {
      label: "Trigger word `camp out` (with space) matches",
      desc: "Two-night camp out. Fri pre-lube, Sat main trail, Sun departure.",
      title: "Spring Camp Out",
      start: "2026-03-20",
      expected: "2026-03-22",
    },
    {
      label: "Abbreviated weekday names",
      desc: "Retreat schedule: Fri kickoff, Sat hike, Sun cooldown.",
      title: "Spring Retreat",
      start: "2026-04-10",
      expected: "2026-04-12",
    },
    {
      label: "Trigger 'rendezvous' counts",
      desc: "Annual rendezvous. Friday meet & greet, Saturday trail, Sunday brunch.",
      title: "Annual Rendezvous",
      start: "2026-06-12",
      expected: "2026-06-14",
    },
    {
      label: "Start on Saturday, mentions Sunday only — wraps forward 1 day",
      // 2026-07-04 is Saturday.
      desc: "Saturday/Sunday weekend campout. Sat lead-off, Sun recovery.",
      title: "July 4 Campout",
      start: "2026-07-04",
      expected: "2026-07-05",
    },
    {
      label: "Year boundary — NYE campout Fri 12/31 → Sun 1/2",
      // 2026-12-31 is Thursday actually. Let me pick a real NYE Fri:
      // 2027-12-31 is Friday. End Sun = 2028-01-02.
      desc: "NYE weekend! Friday party, Saturday hangover trail, Sunday brunch.",
      title: "NYE Weekend Campout",
      start: "2027-12-31",
      expected: "2028-01-02",
    },
  ])("$label", ({ desc, title, start, expected }) => {
    expect(detectVenueWeekendEndDate(desc, title, start)).toBe(expected);
  });

  // Non-trigger negatives — the heuristic must NOT expand single-day trails
  // whose descriptions happen to name a weekday.
  it("returns null when description has no trigger word", () => {
    expect(
      detectVenueWeekendEndDate(
        "Join us Friday for a great trail. Saturday brunch optional.",
        "Friday Trail",
        "2026-01-16",
      ),
    ).toBeNull();
  });

  it("returns null with trigger but only one weekday mentioned", () => {
    expect(
      detectVenueWeekendEndDate("Annual campout — Saturday only.", "Saturday Campout", "2026-01-17"),
    ).toBeNull();
  });

  it("returns null when every weekday mention collapses to the start day", () => {
    // 2026-01-17 is Saturday. "Saturday" twice → all offsets = 0.
    expect(
      detectVenueWeekendEndDate(
        "Weekend campout. Saturday lead-off, Saturday afterparty.",
        "Campout",
        "2026-01-17",
      ),
    ).toBeNull();
  });

  // Codex P1 review on PR #1637 — Fri-start campouts that mention a
  // "Thursday prelube" had `(Thu - Fri + 7) % 7 = 6` and inflated endDate
  // to next Thursday. The MAX_FORWARD_OFFSET=4 cap treats the backward
  // mention as a prelube reference and keeps the inferred end at Sunday.
  it("Fri-start with 'Thursday prelube' mention does not wrap to next Thursday", () => {
    // 2026-01-16 = Friday. The prelube Thursday (2026-01-15) is the day
    // BEFORE the start and should be ignored.
    expect(
      detectVenueWeekendEndDate(
        "Token Run Campout! Thursday prelube 7pm onwards, Friday arrival, Saturday main trail, Sunday brunch.",
        "Token Run Campout 2026",
        "2026-01-16",
      ),
    ).toBe("2026-01-18"); // Sunday, NOT next Thursday
  });

  // Inverse regression: a legitimate 4-day Thu→Mon campout should still
  // produce Monday as the end date (offset 4 stays under the cap).
  it("Thu-start through Monday — 4-day campout still resolves to Monday", () => {
    // 2026-02-12 = Thursday.
    expect(
      detectVenueWeekendEndDate(
        "Long weekend retreat. Thursday arrival, Friday relax, Saturday hike, Sunday brunch, Monday departure.",
        "Long Weekend Retreat",
        "2026-02-12",
      ),
    ).toBe("2026-02-16"); // Monday, offset 4
  });

  it("ignores 'Sat' inside larger words (Saturn / Satellite)", () => {
    // No real weekend trigger should fire — only "Saturday" as a word.
    expect(
      detectVenueWeekendEndDate(
        "Campout weekend — Saturn-themed party. No real day mentions.",
        "Saturn Campout",
        "2026-01-17",
      ),
    ).toBeNull();
  });
});

// ── splitToRawEvents — venue-weekend (#1560 PR C) ──

const MADISON_TOKEN_RUN_HTML = `
<html>
<head>
  <title>Token Run Campout 2026</title>
  <meta property="og:title" content="1/16 Token Run Campout 2026" />
  <meta property="og:description" content='Annual Token Run Campout!

Friday arrival, fire pit & registration 6pm onwards.
Saturday main trail 10am, BBQ + bonfire after.
Sunday recovery hike, then departure by 11am.

**Cost:** $85' />
</head>
<body>
  <a href="/kennels/MadisonH3/">Madison H3</a>
</body>
</html>`;

const MADISON_INDEX_ENTRY = {
  slug: "madison-token-run-2026",
  kennelSlug: "MadisonH3",
  title: "Token Run Campout 2026",
  // 2026-01-16 = Friday
  startDate: "01/16/26",
  startTime: "06:00 PM",
  type: "Hash Campout",
  cost: "$85",
};

describe("splitToRawEvents — venue-weekend campout (#1560 PR C)", () => {
  it("emits ONE row with endDate set (no children, no seriesParent)", () => {
    const parsed = parseEventDetail(MADISON_TOKEN_RUN_HTML, "madison-token-run-2026", MADISON_INDEX_ENTRY);
    expect(parsed.isMultiDay).toBe(false);
    expect(parsed.endDate).toBe("2026-01-18"); // Fri → Sun, +2 days

    const events = splitToRawEvents(parsed, "madison-token-run-2026");
    expect(events).toHaveLength(1);
    expect(events[0].date).toBe("2026-01-16");
    expect(events[0].endDate).toBe("2026-01-18");
    // No series machinery — this is a single registration covering a weekend.
    expect(events[0].seriesId).toBeUndefined();
    expect(events[0].seriesParent).toBeUndefined();
  });

  it("a single-day event without weekend triggers leaves endDate undefined", () => {
    const parsed = parseEventDetail(SINGLE_DAY_HTML, "bfmh3-agm-2026", BFMH3_INDEX_ENTRY);
    expect(parsed.endDate).toBeUndefined();
    const events = splitToRawEvents(parsed, "bfmh3-agm-2026");
    expect(events[0].endDate).toBeUndefined();
  });
});

// ── HashRegoAdapter.fetch ──

function buildSource(configOverrides?: { kennelSlugs?: string[] }) {
  return {
    id: "src1",
    name: "Hash Rego",
    url: "https://hashrego.com/events",
    type: "HASHREGO" as const,
    config: configOverrides ? { kennelSlugs: configOverrides.kennelSlugs ?? [] } : null,
    trustLevel: 8,
    scrapeFreq: "daily",
    lastScrapeAt: null,
    lastSuccessAt: null,
    healthStatus: "UNKNOWN" as const,
    scrapeDays: 90,
    enabled: true,
    baselineResetAt: null,
    replacedById: null,
    archiveOnly: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("HashRegoAdapter", () => {
  const savedProxyUrl = process.env.RESIDENTIAL_PROXY_URL;
  const savedProxyKey = process.env.RESIDENTIAL_PROXY_KEY;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockedFetchKennelEvents.mockReset();
    // Default: throw on any unexpected fetchKennelEvents call. Tests that
    // expect Step 2b activity must opt in via mockResolvedValueOnce or
    // mockImplementationOnce. A permissive empty-array default would let
    // Step 1/Step 3 routing regressions silently pass as "no events".
    mockedFetchKennelEvents.mockImplementation(async (slug: string) => {
      throw new Error(
        `Unexpected fetchKennelEvents call for ${slug} — test should opt in if Step 2b is expected`,
      );
    });
    // Ensure tests use direct fetch path regardless of env
    delete process.env.RESIDENTIAL_PROXY_URL;
    delete process.env.RESIDENTIAL_PROXY_KEY;
    // Freeze time to before all fixture dates so they fall within the forward window
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    if (savedProxyUrl !== undefined) process.env.RESIDENTIAL_PROXY_URL = savedProxyUrl;
    if (savedProxyKey !== undefined) process.env.RESIDENTIAL_PROXY_KEY = savedProxyKey;
  });

  it("returns empty events when no kennelSlugs provided", async () => {
    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { kennelSlugs: [] });
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("No kennel slugs provided");
  });

  it("uses options.kennelSlugs to filter events", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(
      new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1][0]).toContain("ewh3-1506-revenge");
    expect(result.diagnosticContext?.kennelSlugsConfigured).toEqual(["EWH3"]);
  });

  it("filters index entries by kennel slugs via options", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(
      new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    await adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    // Should have fetched index + 1 detail page (only EWH3 matches)
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://hashrego.com/events");
    expect(fetchSpy.mock.calls[1][0]).toContain("ewh3-1506-revenge");
  });

  it("uses fallback when detail page fails", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    expect(result.events.length).toBeGreaterThan(0);
    expect(result.events[0].kennelTags[0]).toBe("EWH3");
    expect(result.events[0].date).toBe("2026-02-19");
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("handles case-insensitive kennel slug matching", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(
      new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    await adapter.fetch(source, { days: 36500, kennelSlugs: ["ewh3"] }); // lowercase

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("includes diagnostic context with slug source", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    // NONEXISTENT is not in global index — fetchKennelEvents will be called for Step 2b
    mockedFetchKennelEvents.mockRejectedValueOnce(
      new HashRegoApiError("NONEXISTENT", 404, "not_found"),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { kennelSlugs: ["NONEXISTENT"] });

    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext?.totalIndexEntries).toBe(4);
    expect(result.diagnosticContext?.matchingEntries).toBe(0);
    expect(result.diagnosticContext?.kennelSlugsConfigured).toEqual(["NONEXISTENT"]);
  });

  it("fetches kennel events via JSON API when slug has zero global index matches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Set time so event dates (06/27/26) fall within window
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));

    const detailHtml = `<html><head>
      <meta property="og:title" content="06/27 5-boro Pub Crawl" />
      <meta property="og:description" content="A fun event" />
    </head><body><a href="/kennels/NYCH3/">NYCH3</a></body></html>`;

    // Global index (no NYCH3) + any detail page fetches
    fetchSpy.mockImplementation(async () => new Response(detailHtml, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));

    // JSON API returns one upcoming event
    mockedFetchKennelEvents.mockResolvedValueOnce([
      buildApiRow({ slug: "nych3-pub-crawl-2026", start_time: "2026-06-27T19:00:00-04:00" }),
    ]);

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 365, kennelSlugs: ["NYCH3"] });

    expect(mockedFetchKennelEvents).toHaveBeenCalledWith(
      "NYCH3",
      expect.objectContaining({ timeoutMs: expect.any(Number) }),
    );
    expect(result.diagnosticContext?.kennelPagesChecked).toEqual(["NYCH3"]);
    expect((result.diagnosticContext?.kennelPageEventsFound as number)).toBeGreaterThan(0);
    expect(result.events.length).toBeGreaterThan(0);
  });

  it("skips JSON API call when slug has global index matches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    // EWH3 has a match in global index — should go straight to detail page
    fetchSpy.mockResolvedValueOnce(
      new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    // Should NOT have called the JSON API (slug is in global index)
    expect(mockedFetchKennelEvents).not.toHaveBeenCalled();
    expect(result.diagnosticContext?.kennelPagesChecked).toEqual([]);
  });

  it("per-slug API failure stays in errorDetails.fetch, not top-level errors", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    mockedFetchKennelEvents.mockRejectedValue(
      new HashRegoApiError("NYCH3", 0, "network", "ECONNREFUSED"),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 365, kennelSlugs: ["NYCH3"] });

    expect(result.diagnosticContext?.kennelPagesChecked).toEqual(["NYCH3"]);
    expect(result.diagnosticContext?.kennelPageEventsFound).toBe(0);
    expect(result.events).toHaveLength(0);
    // Per-slug errors stay in errorDetails.fetch[], never push to top-level errors[]
    expect(result.errors).toHaveLength(0);
    const fetchErrors = fetchErrorsOf(result);
    expect(fetchErrors[0].message).toContain("network");
    expect(fetchErrors[0].url).toContain("/api/kennels/NYCH3/events/");
  });

  describe("retry of timed-out kennel pages", () => {
    const timedOut = (slug: string) => new HashRegoApiError(slug, 0, "network", "TimeoutError");

    const scrape = (kennelSlugs: string[]) =>
      new HashRegoAdapter().fetch(buildSource(), { days: 365, kennelSlugs });

    beforeEach(() => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
      fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
      fetchSpy.mockImplementation(async () => new Response("<html></html>", { status: 200 }));
    });

    it("keeps a kennel's events when its page times out once and then answers", async () => {
      mockedFetchKennelEvents
        .mockRejectedValueOnce(timedOut("NYCH3"))
        .mockResolvedValueOnce([buildApiRow({ slug: "nych3-recovered", start_time: "2026-06-27T19:00:00-04:00" })]);

      const result = await scrape(["NYCH3"]);

      expect(mockedFetchKennelEvents).toHaveBeenCalledTimes(2);
      expect(result.events.length).toBeGreaterThan(0);
      expect(result.errorDetails?.fetch).toBeUndefined();
      expect(result.pagination).toMatchObject({ kennelPageFetchErrors: 0, failedKennelSlugs: [] });
      expect(result.diagnosticContext).toMatchObject({
        kennelPagesChecked: ["NYCH3"],
        kennelPagesRetried: 1,
        kennelPagesRecovered: 1,
      });
    });

    it("reports one failure when the retry also times out", async () => {
      mockedFetchKennelEvents.mockRejectedValue(timedOut("NYCH3"));

      const result = await scrape(["NYCH3"]);

      expect(mockedFetchKennelEvents).toHaveBeenCalledTimes(2);
      expect(fetchErrorsOf(result)).toHaveLength(1);
      expect(result.pagination?.failedKennelSlugs).toEqual(["NYCH3"]);
      expect(result.diagnosticContext).toMatchObject({ kennelPagesRetried: 1, kennelPagesRecovered: 0 });
    });

    it("retries only the kennels that timed out", async () => {
      let missCalls = 0;
      mockedFetchKennelEvents.mockImplementation(async (slug: string) => {
        if (slug === "MISS1" && ++missCalls === 1) throw timedOut(slug);
        return [];
      });

      const result = await scrape(["MISS1", "OTHER"]);

      expect(mockedFetchKennelEvents.mock.calls.map(([slug]) => slug).sort()).toEqual(["MISS1", "MISS1", "OTHER"]);
      expect(result.diagnosticContext?.kennelPagesChecked).toEqual(["MISS1", "OTHER"]);
      expect(result.pagination?.failedKennelSlugs).toEqual([]);
    });

    it.each(["not_found", "server", "auth", "rate_limit"] as const)("does not retry a %s failure", async (kind) => {
      mockedFetchKennelEvents.mockRejectedValue(new HashRegoApiError("NYCH3", 500, kind));

      const result = await scrape(["NYCH3"]);

      expect(mockedFetchKennelEvents).toHaveBeenCalledTimes(1);
      expect(result.pagination?.failedKennelSlugs).toEqual(["NYCH3"]);
      expect(result.diagnosticContext?.kennelPagesRetried).toBe(0);
    });

    it("leaves the first failure standing when no budget remains for a retry", async () => {
      mockedFetchKennelEvents.mockImplementation(async (slug: string) => {
        vi.setSystemTime(Date.now() + 46_000);
        throw timedOut(slug);
      });

      const result = await scrape(["NYCH3"]);

      expect(mockedFetchKennelEvents).toHaveBeenCalledTimes(1);
      expect(result.pagination).toMatchObject({
        kennelPageFetchErrors: 1,
        kennelPagesStopReason: null,
        failedKennelSlugs: ["NYCH3"],
      });
      expect(result.diagnosticContext).toMatchObject({ kennelPagesRetried: 0, kennelPagesRecovered: 0 });
    });
  });

  it("continues past API failures to reach other slugs with events", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    // Detail page for any events found via kennel pages
    fetchSpy.mockImplementation(async () => new Response("<html></html>", { status: 200 }));

    // First slug: 502, second: success with events
    mockedFetchKennelEvents
      .mockRejectedValueOnce(new HashRegoApiError("MISS1", 502, "server"))
      .mockResolvedValueOnce([
        buildApiRow({ slug: "nych3-success", start_time: "2026-06-27T19:00:00-04:00" }),
      ]);

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const promise = adapter.fetch(source, { days: 365, kennelSlugs: ["MISS1", "NYCH3"] });
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await promise;

    // Should have attempted both slugs — API failures are non-fatal
    expect(mockedFetchKennelEvents).toHaveBeenCalledTimes(2);
    expect(result.errors).toHaveLength(0);
    expect(result.diagnosticContext?.kennelPagesChecked).toEqual(["MISS1", "NYCH3"]);
    expect(result.diagnosticContext?.kennelPagesStopReason).toBeNull();
    expect(result.pagination?.kennelPagesStopReason).toBeNull();
    // Only the kennel whose page failed is named, so reconcile can still run for NYCH3.
    expect(result.pagination?.failedKennelSlugs).toEqual(["MISS1"]);
    expect(result.pagination?.kennelPageFetchErrors).toBe(1);
    expect((result.diagnosticContext?.kennelPageEventsFound as number)).toBeGreaterThan(0);
    // And the 502 was recorded in fetch errors
    expect(fetchErrorsOf(result)[0].status).toBe(502);
  });

  it("filters events by days window", async () => {
    vi.setSystemTime(new Date("2026-02-15T12:00:00Z"));

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy
      .mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }))
      // Detail page fetch for the 1 matching entry (EWH3)
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));
    // No kennel page fallback needed: all 4 slugs appear in global index (just outside date window)

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    // days=10 → lookback 7 days (Feb 8), cutoff +10 days (Feb 25)
    // EWH3 02/19/26 ✓ (within window), BFMH3 02/05/26 ✗ (before Feb 8 lookback)
    // CH3 12/12/25 ✗ (way before), RANDOMH3 03/01/26 ✗ (after Feb 25)
    const result = await adapter.fetch(source, { days: 10, kennelSlugs: ["EWH3", "BFMH3", "CH3", "RANDOMH3"] });

    // matchingEntries: 1 from global (EWH3) — no kennel page fallback since all slugs exist in index
    expect(result.diagnosticContext?.matchingEntries).toBe(1);
    expect(mockedFetchKennelEvents).not.toHaveBeenCalled();
  });

  it("retries index fetch on transient 500 then succeeds", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // First call: 500, second: 200 (index), third: 200 (detail page for EWH3)
    fetchSpy
      .mockResolvedValueOnce(new Response("Server Error", { status: 500 }))
      .mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
      );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const promise = adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    // Advance timers to process the 1s retry delay + any batch delays
    await vi.advanceTimersByTimeAsync(5000);

    const result = await promise;
    expect(result.events.length).toBeGreaterThan(0);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("returns error after all index fetch retries fail", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // All 3 attempts return 500
    fetchSpy
      .mockResolvedValueOnce(new Response("Error", { status: 500 }))
      .mockResolvedValueOnce(new Response("Error", { status: 500 }))
      .mockResolvedValueOnce(new Response("Error", { status: 500 }));

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const promise = adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    // Advance past all retry delays (1s + 2s)
    await vi.advanceTimersByTimeAsync(5000);

    const result = await promise;
    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("HTTP 500");
    expect(result.errors[0]).toContain("after 3 attempts");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("reaches all missing slugs in one scrape (no MAX_KENNEL_PAGES cap)", async () => {
    // Regression: the old browser-render Step 2b capped at 10 kennels per scrape,
    // leaving low-frequency kennels unreachable. The JSON path runs all of them
    // in bounded-concurrency batches with room to spare.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));

    // 15 missing slugs (not in the global index) — all 15 should be checked
    const missingSlugs = Array.from({ length: 15 }, (_, i) => `MISS${i}`);
    mockedFetchKennelEvents.mockResolvedValue([]); // legitimate "no events"

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const promise = adapter.fetch(source, { days: 365, kennelSlugs: missingSlugs });

    await vi.advanceTimersByTimeAsync(120_000);

    const result = await promise;
    expect(result.diagnosticContext?.kennelPagesChecked).toHaveLength(15);
    expect(result.diagnosticContext?.kennelPagesSkipped).toBe(0);
    expect(result.diagnosticContext?.kennelPagesStopReason).toBeNull();
    expect(mockedFetchKennelEvents).toHaveBeenCalledTimes(15);
  });

  // ── Row-level parse, PII whitelist, worst-case budget ──

  it("partial success: 1 bad row of 10 emits 9 events + parse error blocks reconcile", async () => {
    vi.useRealTimers(); // parse errors don't involve timers
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    // Detail fetches return 404 → fetchAndParseDetail records the fetch
    // failure AND falls back to createFromIndex(entry), which produces one
    // RawEventData per IndexEntry that has a parseable startDate. This is
    // how we prove the 9 good Step 2b rows actually emit events end-to-end.
    fetchSpy.mockImplementation(async () => new Response("", { status: 404 }));

    // Future-relative date so the row stays inside the fetch's forward window and
    // the test never ages out (a hardcoded past date silently drops all 9 rows and
    // fails on kennelPageEventsFound). ~30 days ahead is well within `days: 365`.
    const goodStart = `${new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)}T19:00:00-04:00`;
    const rows: HashRegoKennelEvent[] = Array.from({ length: 10 }, (_, i) =>
      buildApiRow({
        slug: `nych3-row-${i}`,
        start_time: i === 4 ? "garbage" : goodStart,
      }),
    );
    mockedFetchKennelEvents.mockResolvedValueOnce(rows);

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 365, kennelSlugs: ["NYCH3"] });

    // 9 valid rows became 9 IndexEntries, then 9 createFromIndex fallback events.
    expect(result.diagnosticContext?.kennelPageEventsFound).toBe(9);
    expect(result.events).toHaveLength(9);
    // Parse error recorded in errorDetails.parse with proper row index.
    const parseErrors = parseErrorsOf(result);
    expect(parseErrors).toHaveLength(1);
    expect(parseErrors[0].row).toBe(4);
    expect(parseErrors[0].section).toBe("NYCH3");
    expect(parseErrors[0].error).toMatch(/start_time/);
    // CRITICAL: row parse failures must push to top-level errors[] so the
    // scrape pipeline's reconcile gate (errors.length === 0) blocks
    // cancellation of the existing canonical event for the dropped row.
    // Without this, a JSON schema drift would silently lose events.
    // The errors[] entry must EXACTLY match the ParseError.error text so AI
    // recovery (scrape.ts:87) can match-and-clean it when the row is
    // successfully recovered. A slug-level summary would never match.
    expect(result.errors).toContain(parseErrors[0].error);
  });

  it("whole-response parse drift (non-array body) marks scrape failed", async () => {
    vi.useRealTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockImplementation(async () => new Response("", { status: 404 }));

    // Simulate the API returning a malformed body (kind: "parse", thrown by
    // fetchKennelEvents itself, not a per-row failure).
    mockedFetchKennelEvents.mockRejectedValueOnce(
      new HashRegoApiError("NYCH3", 200, "parse", "expected array, got object"),
    );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 365, kennelSlugs: ["NYCH3"] });

    // Whole-response parse failure must surface to top-level errors[] so the
    // scrape pipeline marks the run failed (matching Step 3 detail-parse
    // semantics). Without this, a kennel API returning broken JSON would
    // silently produce zero events and the scrape would still look healthy.
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.some((e) => e.includes("parse") && e.includes("NYCH3"))).toBe(true);
    // And the fetch is still recorded for diagnostics
    expect(fetchErrorsOf(result)[0].message).toContain("parse");
    expect(result.diagnosticContext?.kennelPageFetchErrors).toBe(1);
    expect(result.pagination?.kennelPageFetchErrors).toBe(1);
  });

  it("ParseError.rawText whitelists non-PII fields only", async () => {
    vi.useRealTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockImplementation(async () => new Response("<html></html>", { status: 200 }));

    mockedFetchKennelEvents.mockResolvedValueOnce([
      buildApiRow({
        slug: "nych3-bad-row",
        start_time: "not a date",
        event_name: "TITLE WITH PII",
        opt_hares: "Real Name",
        creator: "Nerd Name",
      }),
    ]);

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const result = await adapter.fetch(source, { days: 365, kennelSlugs: ["NYCH3"] });

    const parseErr = parseErrorsOf(result)[0];
    expect(parseErr.rawText).toBeDefined();
    const raw: Record<string, unknown> = JSON.parse(parseErr.rawText ?? "{}");
    // Whitelist: only these keys
    expect(Object.keys(raw).sort((a, b) => a.localeCompare(b))).toEqual(
      ["current_price", "host_kennel_slug", "is_over", "slug", "start_time"],
    );
    // Explicit PII absence
    expect(raw.event_name).toBeUndefined();
    expect(raw.opt_hares).toBeUndefined();
    expect(raw.creator).toBeUndefined();
  });

  it("worst-case budget: slow successful calls hit budget_exhausted cleanly", async () => {
    // Fake timers + advanceTimersByTimeAsync simulate 200 slugs × 4s/call
    // (= 80s wall-clock) inside the test runner without actually waiting. The
    // adapter's budget logic uses Date.now(), which vi.useFakeTimers() does
    // advance, so the 45s STEP2B_BUDGET trips identically to a real run.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));

    const missingSlugs = Array.from({ length: 200 }, (_, i) => `SLOW${i}`);

    let activeCalls = 0;
    let maxActive = 0;
    mockedFetchKennelEvents.mockImplementation(async () => {
      activeCalls++;
      maxActive = Math.max(maxActive, activeCalls);
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      activeCalls--;
      return [];
    });

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    const startTick = Date.now();
    let settled = false;
    const promise = adapter
      .fetch(source, { days: 365, kennelSlugs: missingSlugs })
      .finally(() => {
        settled = true;
      });
    // Drive the fake clock forward in 1s steps until the promise resolves.
    // Cap at 90s simulated to prevent runaway. Each 1s tick lets pending
    // setTimeout(4000) callbacks fire and lets the next batch launch when
    // the prior one settles.
    for (let elapsed = 0; elapsed < 90_000 && !settled; elapsed += 1_000) {
      await vi.advanceTimersByTimeAsync(1_000);
    }
    const result = await promise;
    const simulatedWall = Date.now() - startTick;

    // Budget should fire between 40s and 55s of SIMULATED time (45s ± one batch).
    expect(simulatedWall).toBeGreaterThanOrEqual(40_000);
    expect(simulatedWall).toBeLessThan(60_000);
    expect(result.diagnosticContext?.kennelPagesStopReason).toBe("budget_exhausted");
    expect(result.pagination?.kennelPagesStopReason).toBe("budget_exhausted");
    expect((result.diagnosticContext?.kennelPagesChecked as string[]).length).toBeLessThan(200);
    expect((result.diagnosticContext?.kennelPagesSkipped as number)).toBeGreaterThan(50);
    // Concurrency cap must hold throughout
    expect(maxActive).toBeLessThanOrEqual(10);
  });

  it("falls back to direct fetch when proxy env vars not set", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy
      .mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
      );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    await adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    // Without RESIDENTIAL_PROXY_URL/KEY, safeFetch falls back to direct fetch
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("uses realistic User-Agent header", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy
      .mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(SINGLE_DAY_HTML.replace(/BFMH3/g, "EWH3"), { status: 200 }),
      );

    const adapter = new HashRegoAdapter();
    const source = buildSource();
    await adapter.fetch(source, { days: 36500, kennelSlugs: ["EWH3"] });

    // Both calls should have a Chrome-like UA, not the old bot-identifying one
    for (const call of fetchSpy.mock.calls) {
      const init = call[1] as RequestInit | undefined;
      const headers = init?.headers as Record<string, string> | undefined;
      const ua = headers?.["User-Agent"] ?? "";
      expect(ua).not.toContain("HashTracks-Scraper");
      expect(ua).toContain("Chrome");
    }
  });
});

// ── #1669 doubled kennel-slug prefix strip ──

describe("stripDoubledKennelPrefix (#1669)", () => {
  it.each([
    ["MoA2H3 MoA2H3 Red Dress Run", "moa2h3", "MoA2H3 Red Dress Run", "doubled prefix stripped (case-insensitive slug)"],
    ["BFM BFM Annual Hash", "bfm", "BFM Annual Hash", "another kennel, same shape"],
    ["moa2h3 MoA2H3 Red Dress Run", "MoA2H3", "moa2h3 Red Dress Run", "case-insensitive match preserves first occurrence"],
    ["MoA2H3 Red Dress Run", "moa2h3", "MoA2H3 Red Dress Run", "single-prefix title unchanged"],
    ["Red Dress Run", "moa2h3", "Red Dress Run", "no prefix at all unchanged"],
    ["BH3 BH3FM Run", "bh3", "BH3 BH3FM Run", "compound-token boundary — must NOT collapse"],
    ["NYCH3 Red Dress Run", "bfm", "NYCH3 Red Dress Run", "slug mismatch — unchanged"],
    ["MoA2H3 MoA2H3", "moa2h3", "MoA2H3", "exact doubled placeholder (no trailing content)"],
  ])("'%s' + slug '%s' → '%s' (%s)", (input, slug, expected) => {
    expect(stripDoubledKennelPrefix(input, slug)).toBe(expected);
  });

  it("returns input verbatim when kennelSlug is empty", () => {
    expect(stripDoubledKennelPrefix("MoA2H3 MoA2H3 Trail", "")).toBe("MoA2H3 MoA2H3 Trail");
  });

  it("strip applies during parseEventDetail (integration)", () => {
    // Live shape: MoA2H3 Red Dress Run detail page has og:title carrying the
    // doubled prefix and a `/kennels/MoA2H3/` sidebar link.
    const html = `<html><head>
      <meta property="og:title" content="06/06 MoA2H3 MoA2H3 Red Dress Run" />
    </head><body>
      <a href="/kennels/MoA2H3/">link</a>
      <meta property="og:description" content="Cum celebrate red dress.

Cost: $10" />
    </body></html>`;
    const parsed = parseEventDetail(html, "moa2h3-moa2h3-red-dress-run");
    expect(parsed.title).toBe("MoA2H3 Red Dress Run");
  });
});

// ── #1670 cost normalization (Hash Rego API path + detail-page extract) ──

describe("normalizeHashRegoPrice (#1670)", () => {
  it.each([
    [10, "$10", "bare number gets sigil"],
    ["10", "$10", "bare string-number gets sigil"],
    ["10.50", "$10.50", "decimal preserved"],
    ["$10", "$10", "already-prefixed string NOT double-prefixed (was $$10)"],
    ["$$10", "$10", "double-prefix collapsed defensively"],
    ["Free", "Free", "word literal passes through"],
    ["€10", "€10", "non-USD currency preserved"],
    [null, "", "null → empty"],
    [undefined, "", "undefined → empty"],
    ["", "", "empty → empty"],
    [0, "$0", "zero is a legitimate value, not null"],
  ])("normalizeHashRegoPrice(%p) === %p (%s)", (input, expected, _label) => {
    expect(normalizeHashRegoPrice(input)).toBe(expected);
  });

  it("apiToIndexEntry produces clean cost for already-prefixed API value (was $$10)", () => {
    // Defensive: TS says number|null but a string-prefixed value historically
    // produced the $$10 stored on 7 MoA2H3 events. The new normalizer fixes
    // this path even if a future API change emits strings.
    const entry = apiToIndexEntry(
      {
        slug: "test",
        event_name: "Test",
        host_kennel_slug: "MOA2H3",
        start_time: "2026-05-15T14:00:00+00:00",
        // Cast to satisfy the TS contract — the bug specifically happened
        // when the JS runtime carried a string here.
        current_price: "$10" as unknown as number,
        has_hares: false,
        opt_hares: "",
        is_over: false,
        rego_count: 0,
        open_spots: 0,
        creator: "",
        created: "",
        modified: "",
      },
      "MOA2H3",
    );
    expect(entry.cost).toBe("$10");
  });
});

describe("parseEventDetail cost normalization (#1670)", () => {
  // Mimics shapes seen in production: markdown-bullet leak ("* $10") and the
  // doubled-sigil typo ("$$10"). Clean values must pass through idempotently.
  it.each([
    ["* $10", "$10", "moa2h3-mother-fer", "strips leading markdown-bullet"],
    ["$$10", "$10", "moa2h3-mother-fer", "collapses leading $$ to $"],
    ["$10", "$10", "moa2h3-clean-cost", "clean value passes through"],
  ])("Cost: %s → %s (%s)", (rawCost, expected, slug) => {
    const html = `<html><head><meta property="og:title" content="04/25 Trail" /></head><body>
      <a href="/kennels/MoA2H3/">link</a>
      <meta property="og:description" content="Trail blurb.

Cost: ${rawCost}" />
    </body></html>`;
    const parsed = parseEventDetail(html, slug);
    expect(parsed.cost).toBe(expected);
  });
});

// ── R4: route by Hash Rego account, cross-check the host display name ──

/** A detail page for `slug` whose "Host Kennel:" block names `hostName`. */
function detailWithHost(kennelSlug: string, hostName: string, date = "February 19, 2026"): string {
  return `<html><head>
    <meta property="og:title" content="02/19 Revenge Trail" />
    <meta property="og:description" content="**When:** 7:00 PM Thursday, ${date}." />
  </head><body>
    <h4>Host Kennel:</h4>
    <div><p><strong><a href="/kennels/${kennelSlug}/">${hostName}</a></strong></p></div>
  </body></html>`;
}

/** Resolver stand-in: lower-cased tag → kennelId; unknown tags don't match. */
function resolverFor(table: Record<string, string>) {
  mockedResolveKennelTags.mockImplementation(async (tags: string[]) =>
    tags.map((tag) => {
      const kennelId = table[tag.trim().toLowerCase()];
      return kennelId ? { kennelId, matched: true } : { kennelId: null, matched: false };
    }),
  );
}

describe("HashRegoAdapter account routing (R4)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockedFetchKennelEvents.mockReset();
    mockedFetchKennelEvents.mockImplementation(async (slug: string) => {
      throw new Error(`Unexpected fetchKennelEvents call for ${slug}`);
    });
    mockedResolveKennelTags.mockReset();
    delete process.env.RESIDENTIAL_PROXY_URL;
    delete process.env.RESIDENTIAL_PROXY_KEY;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function indexThenDetail(detailHtml: string) {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(new Response(detailHtml, { status: 200 }));
    return fetchSpy;
  }

  it("files an index event under the account's kennelCode, not the host display name", async () => {
    indexThenDetail(detailWithHost("EWH3", "Everyday is Wednesday H3"));
    resolverFor({ ewh3: "k_ewh3", "everyday is wednesday h3": "k_ewh3" });

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["EWH3"], kennelCodesBySlug: { EWH3: "ewh3" },
    });

    expect(result.events).toHaveLength(1);
    expect(result.events[0].kennelTags).toEqual(["ewh3"]);
    expect(result.heldEvents).toBeUndefined();
    expect(result.pagination?.failedKennelSlugs).toEqual([]);
  });

  it("publishes under the mapped kennel when the host name resolves to nothing", async () => {
    indexThenDetail(detailWithHost("EWH3", "Some Unaliased Display Name"));
    resolverFor({ ewh3: "k_ewh3" });

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["EWH3"], kennelCodesBySlug: { EWH3: "ewh3" },
    });

    expect(result.events.map((e) => e.kennelTags)).toEqual([["ewh3"]]);
    expect(result.heldEvents).toBeUndefined();
  });

  it("holds the event when the host name resolves to a different kennel", async () => {
    indexThenDetail(detailWithHost("EWH3", "Charlotte H3"));
    resolverFor({ ewh3: "k_ewh3", "charlotte h3": "k_ch3_nc" });

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["EWH3"], kennelCodesBySlug: { EWH3: "ewh3" },
    });

    expect(result.events).toHaveLength(0);
    expect(result.errors).toEqual([]);
    expect(result.heldEvents).toEqual([
      {
        mappedKennelCode: "ewh3",
        conflictingTag: "Charlotte H3",
        accountSlug: "EWH3",
        kennelTags: ["ewh3", "Charlotte H3"],
        sourceUrl: "https://hashrego.com/events/ewh3-1506-revenge",
        date: "2026-02-19",
      },
    ]);
    // A held event is not a page failure; scrape.ts excludes its account from reconcile.
    expect(result.pagination).toEqual({
      kennelPageFetchErrors: 0,
      kennelPagesStopReason: null,
      failedKennelSlugs: [],
    });
    expect(result.diagnosticContext?.heldForHostMismatch).toBe(1);
  });

  it("does not hold when the mapped code itself fails to resolve (stale link)", async () => {
    indexThenDetail(detailWithHost("EWH3", "Charlotte H3"));
    resolverFor({ "charlotte h3": "k_ch3_nc" });

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["EWH3"], kennelCodesBySlug: { EWH3: "ewh3" },
    });

    expect(result.events.map((e) => e.kennelTags)).toEqual([["ewh3"]]);
    expect(result.heldEvents).toBeUndefined();
  });

  it("publishes under the mapping but reports an error when the host check itself fails", async () => {
    indexThenDetail(detailWithHost("EWH3", "Everyday is Wednesday H3"));
    mockedResolveKennelTags.mockRejectedValue(new Error("db timeout"));

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["EWH3"], kennelCodesBySlug: { EWH3: "ewh3" },
    });

    expect(result.events.map((e) => e.kennelTags)).toEqual([["ewh3"]]);
    // errors[] keeps scrape.ts from reconciling on an unchecked result.
    expect(result.errors).toEqual([expect.stringContaining("Host kennel check failed for ewh3-1506-revenge")]);
    expect(result.heldEvents).toBeUndefined();
  });

  it("uses the mapped code on the index-only fallback when the detail page fails", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(INDEX_HTML, { status: 200 }));
    fetchSpy.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["EWH3"], kennelCodesBySlug: { EWH3: "ewh3" },
    });

    expect(result.events[0].kennelTags).toEqual(["ewh3"]);
    expect(mockedResolveKennelTags).not.toHaveBeenCalled();
  });

  it("routes an event found by the per-kennel API call by that call's account", async () => {
    // NYCH3 is not in INDEX_HTML, so Step 2b's per-kennel API call finds it.
    mockedFetchKennelEvents.mockImplementation(async (slug: string) => {
      expect(slug).toBe("NYCH3");
      return [buildApiRow({ slug: "nych3-trail-2026", start_time: "2026-03-07T14:00:00-05:00" })];
    });
    indexThenDetail(detailWithHost("NYCH3", "NYC H3", "March 7, 2026"));
    resolverFor({ nych3: "k_nyc", "nyc h3": "k_nyc" });

    const result = await new HashRegoAdapter().fetch(buildSource(), {
      days: 36500, kennelSlugs: ["NYCH3"], kennelCodesBySlug: { NYCH3: "nych3" },
    });

    expect(result.events.map((e) => [e.date, e.kennelTags])).toEqual([["2026-03-07", ["nych3"]]]);
  });

  it("keeps display-name routing when no account mapping is passed", async () => {
    indexThenDetail(detailWithHost("EWH3", "Everyday is Wednesday H3"));

    const result = await new HashRegoAdapter().fetch(buildSource(), { days: 36500, kennelSlugs: ["EWH3"] });

    expect(result.events[0].kennelTags).toEqual(["Everyday is Wednesday H3"]);
    expect(mockedResolveKennelTags).not.toHaveBeenCalled();
  });
});

describe("splitToRawEvents with a mapped host kennelCode (R4)", () => {
  it("tags the synthetic parent and host-day children with the mapped code", () => {
    const parsed = parseEventDetail(
      FIVE_BORO_2026_HTML,
      "nych3-5-boro-pub-crawl-2026",
      FIVE_BORO_2026_INDEX_ENTRY,
      FIVE_BORO_KENNEL_PATTERNS,
    );
    const events = splitToRawEvents(parsed, "nych3-5-boro-pub-crawl-2026", "nych3");
    expect(events.map((e) => [e.date, e.kennelTags[0], e.seriesParent === true])).toEqual([
      ["2026-06-26", "nych3", true],
      ["2026-06-26", "ggfm", false],
      ["2026-06-27", "nych3", false],
      ["2026-06-28", "nych3", false],
    ]);
  });

  it("compares the Day-1 override with the mapped code, not the account slug", () => {
    // The GGFM account slug is "GGFMH3" but its kennelCode is "ggfm". A Day-1
    // section naming GGFM is the host itself, so there is no synthetic parent.
    const html = `<html><head>
      <meta property="og:title" content="6/26 GGFM Weekend" />
      <meta property="og:description" content='**FRIDAY 6/26 — GGFM Strawberry Moon Trail**
Kickoff.
**SATURDAY 6/27 — Recovery trail**
Brunch.' />
    </head><body><a href="/kennels/GGFMH3/">Greater Gotham Full Moon</a></body></html>`;
    const parsed = parseEventDetail(
      html,
      "ggfmh3-weekend",
      { slug: "ggfmh3-weekend", kennelSlug: "GGFMH3", title: "GGFM Weekend", startDate: "06/26/26", startTime: "", type: "Hash Weekend", cost: "" },
      FIVE_BORO_KENNEL_PATTERNS,
    );
    expect(parsed.perDayKennelCodes?.[0]).toBe("ggfm");

    const mapped = splitToRawEvents(parsed, "ggfmh3-weekend", "ggfm");
    expect(mapped).toHaveLength(2);
    expect(mapped[0].seriesParent).toBe(true);
    expect(mapped.every((e) => e.kennelTags[0] === "ggfm")).toBe(true);
  });
});

// ── PR A: Hash Rego placeholders are omitted, titles lose their dated tail ──

describe("parseEventDetail + splitToRawEvents — placeholder cleanup (plan 5.6, PR A)", () => {
  const entry: IndexEntry = {
    slug: "ewh3-1521",
    kennelSlug: "EWH3",
    title: "EWH3 #1521: The British are Cumming Trail, June 4, 2026, Dupont Circle (Red Line)",
    startDate: "06/04/26",
    startTime: "6:45 PM",
    type: "Trail",
    cost: "$6969",
  };

  const html = `<html><head>
    <meta property="og:title" content="06/04 EWH3 #1521: The British are Cumming Trail, June 4, 2026, Dupont Circle (Red Line)" />
    <meta property="og:description" content="Trail blurb.

Hare(s): TBA" />
  </head><body>
    <div class="col-sm-6 location">
      <h4 class="text-center"><strong>Start Location Details</strong></h4>
      <div class="tab-content"><div class="tab-pane active" id="location">
        <p>Start Location TBA</p>
      </div></div>
    </div>
  </body></html>`;

  it("omits placeholder hares, location and joke price, and cuts the dated title tail", () => {
    const parsed = parseEventDetail(html, "ewh3-1521", entry);
    expect(parsed.title).toBe("EWH3 #1521: The British are Cumming Trail");
    expect(parsed.hares).toBeUndefined();
    expect(parsed.location).toBeUndefined();
    expect(parsed.cost).toBeUndefined();

    const [raw] = splitToRawEvents(parsed, "ewh3-1521", "ewh3");
    // Omitted, not "" or null: merge keeps another source's value.
    expect(raw).not.toHaveProperty("hares", "");
    expect(raw.hares).toBeUndefined();
    expect(raw.location).toBeUndefined();
    expect(raw.cost).toBeUndefined();
    expect(raw.title).toBe("EWH3 #1521: The British are Cumming Trail");
  });
});

describe("splitToRawEvents — per-day placeholders don't inherit the umbrella (PR A review)", () => {
  const parsed: ParsedEvent = {
    title: "WH4 Campout",
    dates: ["2027-06-25", "2027-06-26"],
    startTimes: [],
    location: "Camp Koinonia",
    locationUrl: "https://maps.google.com/maps?q=Camp+Koinonia",
    hares: "Nail",
    kennelSlug: "WH4",
    isMultiDay: true,
    perDayLocations: [undefined, "TBD"],
    perDayHares: [undefined, "TBA"],
  };

  it("a day whose tab says TBD gets no venue, map or hares", () => {
    const [, day2] = splitToRawEvents(parsed, "wh4-campout", "wh4");
    expect(day2.location).toBeUndefined();
    expect(day2.locationUrl).toBeUndefined();
    expect(day2.hares).toBeUndefined();
  });

  it("a day with no tab values still inherits the umbrella's", () => {
    const [day1] = splitToRawEvents(parsed, "wh4-campout", "wh4");
    expect(day1.location).toBe("Camp Koinonia");
    expect(day1.hares).toBe("Nail");
  });
});

describe("parseEventDetail — a placeholder candidate falls back to the next one (PR A review)", () => {
  it("description 'Hare(s): TBA' falls back to DOM hares, '$6969' to the index cost", () => {
    const html = `<html><head>
      <meta property="og:title" content="06/26 WH4 Campout" />
      <meta property="og:description" content="Blurb.

Hare(s): TBA

Cost: $6969" />
    </head><body>
      <p><strong>Hare(s):</strong></p>
      <p>Nail &amp; Hammer</p>
    </body></html>`;
    const entry: IndexEntry = {
      slug: "wh4-campout", kennelSlug: "WH4", title: "WH4 Campout",
      startDate: "06/26/27", startTime: "", type: "Campout", cost: "$45",
    };
    const parsed = parseEventDetail(html, "wh4-campout", entry);
    expect(parsed.hares).toBe("Nail & Hammer");
    expect(parsed.cost).toBe("$45");
  });
});
