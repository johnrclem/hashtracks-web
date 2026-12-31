import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import {
  parseEventFields,
  parseHarelineDate,
  parseDogFriendly,
  extractHistoryEntry,
  parseHarelineEvents,
  parseHistoryEvents,
  parseDetailDom,
  extractTitleFromFieldsText,
  SDH3Adapter,
} from "./sdh3";
import * as cheerio from "cheerio";

// Mock safeFetch (used by fetchHTMLPage)
vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

// Mock structure-hash
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-sdh3"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-sdh3",
    name: "SDH3 Website",
    url: "https://sdh3.com/hareline.shtml",
    type: "HTML_SCRAPER",
    trustLevel: 6,
    scrapeFreq: "weekly",
    scrapeDays: 365,
    config: {
      kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd", OCSD: "ocsd" },
      kennelNameMap: {
        "San Diego": "sdh3",
        "Iron Rule": "irh3-sd",
        "Orange Curtain": "ocsd",
      },
      includeHistory: false,
    },
    isActive: true,
    lastScrapeAt: null,
    lastScrapeStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastStructureHash: null,
    ...overrides,
  } as Source;
}

/**
 * Build a fake Response covering both `text()` (legacy) and `arrayBuffer()` (the
 * UTF-8-forced path used by fetchSDH3Page after #1315). Pass raw `bytes` to
 * simulate a server returning non-UTF-8-encoded bytes; otherwise `html` is
 * UTF-8-encoded and both methods agree.
 */
function fakeResponse(html: string, bytes?: Uint8Array): Response {
  const encoded = bytes ?? new TextEncoder().encode(html);
  const ab = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: () => Promise.resolve(html),
    arrayBuffer: () => Promise.resolve(ab),
    headers: new Headers(),
  } as Response;
}

function mockFetchResponse(html: string, bytes?: Uint8Array) {
  mockedSafeFetch.mockResolvedValue(fakeResponse(html, bytes));
}

// Build a date relative to "now" in both the hareline display format
// ("Weekday, Month D, YYYY") and ISO ("YYYY-MM-DD"). The date-window-filter
// test must keep its "near-term" event inside buildDateWindow(90); pinning an
// absolute date silently rots once the wall clock passes it (the time-bomb that
// hit atlanta-hash-board on 2026-06-08). chrono parses the explicit numeric
// date, so the weekday label is decorative — we still compute it correctly.
const WEEKDAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
function relativeDate(daysFromNow: number): {
  display: string;
  iso: string;
  compact: string;
} {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return {
    display: `${WEEKDAY_NAMES[d.getUTCDay()]}, ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${yyyy}`,
    iso: `${yyyy}-${mm}-${dd}`,
    compact: `${yyyy}${mm}${dd}`,
  };
}

// ── Inline HTML fixtures ──

const HARELINE_HTML = `<html><body>
<dl>
  <dt class="hashEvent SDH3">
    <span style="float:right;margin-right:5px;white-space:nowrap">
      <a href="/e/event-20260320180000.shtml"><img src="/site_images/event.png"></a>
      <a href="https://maps.app.goo.gl/abc123">View Map</a>
    </span>
    <strong>San Diego H3</strong>
    <span style="white-space:nowrap">Friday, March 20, 2026 6:00pm</span>
    <div>
      <strong>Hare(s):</strong> Trail Blazer &amp; Lost Cause<br>
      <strong>Address:</strong> 123 Main St, San Diego, CA<br>
      <strong>Map Link:</strong> <a href="https://maps.app.goo.gl/abc123">Map</a><br>
      <strong>Run Fee:</strong> $7<br>
      <strong>Trail type:</strong> A to A<br>
      <strong>Dog friendly:</strong> Yes<br>
      <strong>Notes:</strong> Bring a headlamp
    </div>
  </dt>
  <dt class="hashEvent IRH3">
    <span style="float:right;margin-right:5px;white-space:nowrap">
      <a href="/e/event-20260321150000.shtml"><img src="/site_images/event.png"></a>
      <a href="#">View Map</a>
    </span>
    <strong>Iron Rule H3</strong>
    <span style="white-space:nowrap">Saturday, March 21, 2026 3:00pm</span>
    <div>
      <strong>Hare(s):</strong> Iron Mike
    </div>
  </dt>
  <dt class="hashEvent UNKN">
    <span style="float:right;margin-right:5px;white-space:nowrap">
      <a href="/e/event-20260322160000.shtml"><img src="/site_images/event.png"></a>
      <a href="#">View Map</a>
    </span>
    <strong>Unknown Kennel</strong>
    <span style="white-space:nowrap">Sunday, March 22, 2026 4:00pm</span>
    <div></div>
  </dt>
</dl>
</body></html>`;

const HISTORY_HTML = `<html><body>
<ol>
  <li>Sunday, December 3, 2006 6:30pm: <a href="/e/event-20061203183000.shtml">The Cold Moon (San Diego)</a></li>
  <li>Friday, January 5, 2007 7:00pm: <a href="/e/event-20070105190000.shtml">New Year Hash (Iron Rule)</a></li>
  <li>Saturday, February 10, 2007 4:00pm: <a href="/e/event-20070210160000.shtml">Valentine Bash</a></li>
  <li>Monday, March 12, 2007 6:00pm: <a href="/e/event-20070312180000.shtml">St Patty's Warm-up (Unknown Kennel)</a></li>
</ol>
</body></html>`;

// ── parseHarelineDate ──

describe("parseHarelineDate", () => {
  it("parses full date with time", () => {
    const result = parseHarelineDate("Friday, March 20, 2026 6:00pm");
    expect(result).toEqual({ date: "2026-03-20", startTime: "18:00" });
  });

  it("parses date without time", () => {
    const result = parseHarelineDate("Saturday, March 21, 2026");
    expect(result).toEqual({ date: "2026-03-21", startTime: undefined });
  });

  it("returns null for empty string", () => {
    expect(parseHarelineDate("")).toBeNull();
  });

  it("returns null for unparseable text", () => {
    expect(parseHarelineDate("not a date")).toBeNull();
  });

  it("parses date with AM time", () => {
    const result = parseHarelineDate("Sunday, April 5, 2026 10:30am");
    expect(result).toEqual({ date: "2026-04-05", startTime: "10:30" });
  });

  it("handles 12:00pm correctly", () => {
    const result = parseHarelineDate("Monday, June 1, 2026 12:00pm");
    expect(result).toEqual({ date: "2026-06-01", startTime: "12:00" });
  });
});

// ── extractHistoryEntry ──

describe("extractHistoryEntry", () => {
  it("extracts entry with kennel in parentheses", () => {
    const result = extractHistoryEntry(
      "Sunday, December 3, 2006 6:30pm:",
      "The Cold Moon (San Diego)",
      "/e/event-20061203183000.shtml",
    );
    expect(result).toEqual({
      date: "2006-12-03",
      startTime: "18:30",
      title: "The Cold Moon",
      kennelName: "San Diego",
      sourceUrl: "https://sdh3.com/e/event-20061203183000.shtml",
    });
  });

  it("extracts entry without parenthetical (no kennel)", () => {
    const result = extractHistoryEntry(
      "Saturday, February 10, 2007 4:00pm:",
      "Valentine Bash",
      "/e/event-20070210160000.shtml",
    );
    expect(result).toEqual({
      date: "2007-02-10",
      startTime: "16:00",
      title: "Valentine Bash",
      kennelName: undefined,
      sourceUrl: "https://sdh3.com/e/event-20070210160000.shtml",
    });
  });

  it("handles nested parentheses — extracts LAST parenthetical as kennel", () => {
    const result = extractHistoryEntry(
      "Friday, May 5, 2006 6:00pm:",
      "Cinco de Mayo (Part 2) (Iron Rule)",
      "/e/event-20060505180000.shtml",
    );
    expect(result).toEqual({
      date: "2006-05-05",
      startTime: "18:00",
      title: "Cinco de Mayo (Part 2)",
      kennelName: "Iron Rule",
      sourceUrl: "https://sdh3.com/e/event-20060505180000.shtml",
    });
  });

  it("returns null for empty text", () => {
    expect(extractHistoryEntry("", "Some Title", "/e/foo.shtml")).toBeNull();
  });

  it("returns null for unparseable date text", () => {
    expect(
      extractHistoryEntry("not a date", "Title (Kennel)", "/e/foo.shtml"),
    ).toBeNull();
  });

  it("constructs sourceUrl from href without leading slash", () => {
    const result = extractHistoryEntry(
      "Friday, March 1, 2008 6:00pm:",
      "Test (San Diego)",
      "e/event-20080301.shtml",
    );
    expect(result?.sourceUrl).toBe("https://sdh3.com/e/event-20080301.shtml");
  });
});

// ── parseEventFields ──

describe("parseEventFields", () => {
  it("extracts discrete cost / trailType / dogFriendly / prelube fields (#1316)", () => {
    const text = "Trail Title\nHare(s): Surf N Turf, Deep Space 69\nAddress: Pioneer Park 1521 Washington Pl, San Diego, CA 92103\nRun Fee: $10\nTrail type: A to A\nDog friendly: Yes\nPre-lube: SRO Lounge 5pm";
    const result = parseEventFields(text);
    expect(result.hares).toBe("Surf N Turf, Deep Space 69");
    expect(result.location).toBe("Pioneer Park 1521 Washington Pl, San Diego, CA 92103");
    expect(result.cost).toBe("$10");
    expect(result.trailType).toBe("A to A");
    expect(result.dogFriendly).toBe(true);
    expect(result.prelube).toBe("SRO Lounge 5pm");
  });

  it("does not smash structured fields into description (#1316 regression)", () => {
    const text = "Hare(s): Test\nRun Fee: 5\nTrail type: A to A\nDog friendly: Yes\nPre-lube: TBD\nNotes: Bring water";
    const result = parseEventFields(text);
    // Description should carry only the actual notes body, not labeled fields.
    expect(result.description ?? "").not.toContain("Hash Cash:");
    expect(result.description ?? "").not.toContain("Trail:");
    expect(result.description ?? "").not.toContain("Dog Friendly:");
    expect(result.description ?? "").not.toContain("Pre-lube:");
    expect(result.description).toBe("Bring water");
  });

  it("adds the directions to the description, all their lines (#4002, #4127)", () => {
    const text = [
      "Address: 11345 Pavo Real",
      "",
      "Directions: Take Tierrasanta exit from Fwy 15, park on Pavo Real.",
      "Turn right on Cesped it is the fourth house, in the garage!!!",
      "Map Link: https://www.google.com/maps/search/?api=...",
      "Notes:",
      "Tierrasanta isn't flat!!",
    ].join("\n");
    expect(parseEventFields(text)).toMatchObject({
      location: "11345 Pavo Real",
      description:
        "Directions: Take Tierrasanta exit from Fwy 15, park on Pavo Real. Turn right on Cesped it is the fourth house, in the garage!!! | Tierrasanta isn't flat!!",
    });
    expect(parseEventFields("Directions: Directions: From I-5, exit Old Town").description).toBe("Directions: From I-5, exit Old Town");
    expect(parseEventFields("Directions:\nRun Fee: 5").description).toBeUndefined();
  });

  it("reads 'Trail Only' as dogs welcome, and keeps the words (#4001)", () => {
    expect(parseEventFields("Dog friendly: Trail Only\nNotes:\nBring ID")).toMatchObject({
      dogFriendly: true,
      description: "Dog friendly: Trail Only | Bring ID",
    });
  });

  describe("cancelled runs (#4126)", () => {
    it("reads the notice typed over the address, which is no venue", () => {
      const fields = parseEventFields("Hare(s): Pop Rocks\nAddress: The Run has been Cancelled!!!\nRun Fee: 0");
      expect(fields).toMatchObject({ cancelled: true, hares: "Pop Rocks" });
      expect(fields.location).toBeUndefined();
    });

    it("reads notes that open with it", () => {
      expect(parseEventFields("Address: Kearny Mesa\nNotes:\nThis Hash Run has been Cancelled!!!\n\nSorry.").cancelled).toBe(true);
    });

    it.each([
      "The last run was cancelled, so we do it again.",
      "The campout is on. The shuttle is cancelled.",
      "This run has been cancelled twice before, third time lucky!",
    ])("leaves a run on whose notes say: %s", (notes) => {
      expect(parseEventFields(`Address: Kearny Mesa\nNotes:\n${notes}`)).not.toHaveProperty("cancelled");
    });
  });

  it("leaves trailType / cost / prelube undefined when labels absent", () => {
    const result = parseEventFields("Hare(s): Solo\nAddress: TBD");
    expect(result.cost).toBeUndefined();
    expect(result.trailType).toBeUndefined();
    expect(result.dogFriendly).toBeUndefined();
    expect(result.prelube).toBeUndefined();
  });

  it("handles singular 'Hare:' label", () => {
    const text = "Hare: Solo Runner\nAddress: Some Park";
    const result = parseEventFields(text);
    expect(result.hares).toBe("Solo Runner");
  });

  it("(#1069) extracts hare + multi-line Mexico address for the CLH3 Larrikins campout", () => {
    // Verbatim from sdh3.com/hareline.shtml (Fri Jul 31, 2026), <br> → \n.
    // Earlier this surfaced with no hares + a generic "CLH3 start location";
    // the SDH3 hareline carries the real hare ("Larrikins MM") and a venue +
    // multi-line foreign address that parseEventFields pulls through.
    const text = [
      "Larrikins Campout 2026 Mexican Mardi Gras",
      "Hare(s): Larrikins MM",
      "Address: Balneario Las Palmas",
      "Carre. Libre Tijuana Km. 64 1/2, 22710 La Mision, B.C., Mexico",
      "Map Link: https://maps.app.goo.gl/Nv5u9wpoDweA6nWJ7",
      "Run Fee: $110",
    ].join("\n");
    const result = parseEventFields(text);
    expect(result.hares).toBe("Larrikins MM");
    expect(result.location).toBe("Balneario Las Palmas");
    expect(result.locationStreet).toBe(
      "Balneario Las Palmas, Carre. Libre Tijuana Km. 64 1/2, 22710 La Mision, B.C., Mexico",
    );
    expect(result.cost).toBe("$110");
  });

  it("returns undefined for empty/no fields", () => {
    const result = parseEventFields("Just a title line with no labels");
    expect(result.hares).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.description).toBeUndefined();
  });

  it("captures multi-line address block into locationStreet", () => {
    const text = "Trail Title\nHare(s): Test Hare\nAddress: SRO Lounge\n1807 Fifth Ave\nSan Diego, CA 92101\nRun Fee: $10";
    const result = parseEventFields(text);
    expect(result.location).toBe("SRO Lounge");
    expect(result.locationStreet).toBe("SRO Lounge, 1807 Fifth Ave, San Diego, CA 92101");
  });

  it("skips 'United States' in multi-line address", () => {
    const text = "Address: 10330 Friars Rd\nSan Diego, CA 92120\nUnited States\nRun Fee: $5";
    const result = parseEventFields(text);
    expect(result.location).toBe("10330 Friars Rd");
    expect(result.locationStreet).toBe("10330 Friars Rd, San Diego, CA 92120");
  });

  it("does not set locationStreet for single-line address", () => {
    const text = "Address: TBD";
    const result = parseEventFields(text);
    expect(result.location).toBe("TBD");
    expect(result.locationStreet).toBeUndefined();
  });

  it("strips trail-type prefix from address", () => {
    const text = 'Address: "A": 5100 Diane Ave (Intersection of Diane ave and Lehrer Drive)';
    const result = parseEventFields(text);
    expect(result.location).toBe("5100 Diane Ave (Intersection of Diane ave and Lehrer Drive)");
  });

  it("strips A Prime prefix from address", () => {
    const text = 'Address: "A Prime": 4800 Arlene St';
    const result = parseEventFields(text);
    expect(result.location).toBe("4800 Arlene St");
  });

  it("extracts On After field into description", () => {
    const text = "Hare(s): Test\nOn after: The Pub on 5th";
    const result = parseEventFields(text);
    expect(result.description).toContain("On After: The Pub on 5th");
  });

  // #1068: SDH3's "Notes:" label is followed by `<br />` then the body text on
  // the next line. The original parser saw the empty value after "Notes:" and
  // bailed via `if (!value) continue;` — losing the entire freetext block.
  // Notes content must fold the next non-label line(s) into the description.
  it.each([
    [
      "captures Notes block when value follows on the next line",
      "Hare(s): Test\nRun Fee: $5\nTrail type: A to A\nDog friendly: Yes\nNotes:\nIn honor of National Gummy Bear Day, your favorite little bear will be taking you through the deep dark streets of College area. Come dressed as your favorite bear and you will be rewarded with a special boozey prize.",
      ["In honor of National Gummy Bear Day", "special boozey prize"],
    ],
    [
      "captures inline Notes value when present on same line",
      "Hare(s): Test\nNotes: Bring a headlamp",
      ["Bring a headlamp"],
    ],
    [
      "folds multi-line Notes paragraphs",
      "Hare(s): Test\nNotes:\nFirst paragraph here.\nSecond paragraph follows.",
      ["First paragraph here", "Second paragraph follows"],
    ],
    [
      "preserves blank-line-separated Notes paragraphs",
      "Hare(s): Test\nNotes:\nPara 1\n\nPara 2",
      ["Para 1", "Para 2"],
    ],
  ] as const)("%s (#1068)", (_label, text, expectedFragments) => {
    const result = parseEventFields(text);
    for (const frag of expectedFragments) expect(result.description).toContain(frag);
  });

  // #1068 / #1316: the original first row asserted smashed `Hash Cash: ... | Trail: ... | Dog Friendly: ...`
  // tokens in description; per #1316 those moved to discrete fields, so its expectedFragments
  // list now mentions only the Notes body. The Notes-folding behavior is the unchanged invariant.

  it("drops raw GPS coordinates from location (#714)", () => {
    // Some hares enter coordinates directly as the address — not a useful venue name.
    const text = "Address: (32.7201380, -117.1179840)";
    const result = parseEventFields(text);
    expect(result.location).toBeUndefined();
    expect(result.locationStreet).toBeUndefined();
  });
});

// ── parseHarelineEvents ──

describe("parseHarelineEvents", () => {
  const config = {
    kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd" },
    kennelNameMap: { "San Diego": "sdh3", "Iron Rule": "irh3-sd" },
  };

  it("parses a dt with all fields", () => {
    const events = parseHarelineEvents(HARELINE_HTML, config);
    const sdh3Event = events.find((e) => e.kennelTags[0] === "sdh3");

    expect(sdh3Event).toBeDefined();
    expect(sdh3Event).toMatchObject({
      date: "2026-03-20",
      kennelTags: ["sdh3"],
      startTime: "18:00",
      hares: "Trail Blazer & Lost Cause",
      location: "123 Main St, San Diego, CA",
      locationUrl: "https://maps.app.goo.gl/abc123",
      sourceUrl: "https://sdh3.com/e/event-20260320180000.shtml",
    });
    // #1316: per-label fields land on discrete columns, not in description.
    expect(sdh3Event?.cost).toBe("$7");
    expect(sdh3Event?.trailType).toBe("A to A");
    expect(sdh3Event?.dogFriendly).toBe(true);
    expect(sdh3Event?.description).toBe("Bring a headlamp");
  });

  it("parses a dt with minimal fields", () => {
    const events = parseHarelineEvents(HARELINE_HTML, config);
    const irh3Event = events.find((e) => e.kennelTags[0] === "irh3-sd");

    expect(irh3Event).toBeDefined();
    expect(irh3Event).toMatchObject({
      date: "2026-03-21",
      kennelTags: ["irh3-sd"],
      startTime: "15:00",
      hares: "Iron Mike",
    });
    expect(irh3Event?.location).toBeUndefined();
    expect(irh3Event?.locationUrl).toBeUndefined();
  });

  it("extracts run title from first non-labeled line in div", () => {
    const htmlWithTitle = `<html><body><dl>
      <dt class="hashEvent NCH3">
        <span style="float:right"><a href="/e/event-20260404100000.shtml"><img src="/site_images/event.png"></a></span>
        <strong>North County Hash</strong>
        <span style="white-space:nowrap">Saturday, April 4, 2026 10:00am</span>
        <div><span>
          Don't Let it Go To Your Head Run<br>
          <strong>Hare(s):</strong> Fkn Ready<br>
          <strong>Address:</strong> "A": 5100 Diane Ave<br>
        </span></div>
      </dt>
    </dl></body></html>`;
    const nchConfig = { ...config, kennelCodeMap: { ...config.kennelCodeMap, NCH3: "nch3" } };
    const events = parseHarelineEvents(htmlWithTitle, nchConfig);
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe("Don't Let it Go To Your Head Run");
    expect(events[0].location).toBe("5100 Diane Ave");
  });

  it("extracts kennel code from CSS class", () => {
    const events = parseHarelineEvents(HARELINE_HTML, config);
    const tags = events.map((e) => e.kennelTags[0]);
    expect(tags).toContain("sdh3");
    expect(tags).toContain("irh3-sd");
  });

  it("skips unknown kennel codes not in kennelCodeMap", () => {
    const events = parseHarelineEvents(HARELINE_HTML, config);
    // "UNKN" is not in the config, so it should be skipped
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.kennelTags[0] !== "UNKN")).toBe(true);
  });

  it("extracts sourceUrl from the float-right span event link", () => {
    const events = parseHarelineEvents(HARELINE_HTML, config);
    const sdh3Event = events.find((e) => e.kennelTags[0] === "sdh3");
    expect(sdh3Event?.sourceUrl).toBe(
      "https://sdh3.com/e/event-20260320180000.shtml",
    );
    const irh3Event = events.find((e) => e.kennelTags[0] === "irh3-sd");
    expect(irh3Event?.sourceUrl).toBe(
      "https://sdh3.com/e/event-20260321150000.shtml",
    );
  });

  it("correctly parses date when 'View Map' float span precedes date span", () => {
    // Regression: the float:right span also contains "white-space" in its style,
    // so a substring selector would match it first, yielding "View Map" as dateText.
    const html = `<html><body><dl>
      <dt class="hashEvent SDH3">
        <span style="float:right;margin-right:5px;white-space:nowrap">View Map</span>
        <strong>San Diego H3</strong>
        <span style="white-space:nowrap">Sunday, March 22, 2026 10:00am</span>
        <div><span>Tutu Hash<br>Hare(s): Test Hare<br>Address: 123 Park St, San Diego</span></div>
      </dt>
    </dl></body></html>`;
    const events = parseHarelineEvents(html, config);
    expect(events).toHaveLength(1);
    expect(events[0].date).toBe("2026-03-22");
    expect(events[0].startTime).toBe("10:00");
  });
});

// ── parseHistoryEvents ──

describe("parseHistoryEvents", () => {
  const config = {
    kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd" },
    kennelNameMap: { "San Diego": "sdh3", "Iron Rule": "irh3-sd" },
  };

  it("parses an li entry with kennel in parentheses", () => {
    const events = parseHistoryEvents(HISTORY_HTML, config);
    const sdEvent = events.find((e) => e.kennelTags[0] === "sdh3");

    expect(sdEvent).toBeDefined();
    expect(sdEvent).toMatchObject({
      date: "2006-12-03",
      kennelTags: ["sdh3"],
      startTime: "18:30",
      title: "The Cold Moon",
      sourceUrl: "https://sdh3.com/e/event-20061203183000.shtml",
    });
  });

  it("maps kennel name via kennelNameMap", () => {
    const events = parseHistoryEvents(HISTORY_HTML, config);
    const irEvent = events.find((e) => e.kennelTags[0] === "irh3-sd");

    expect(irEvent).toBeDefined();
    expect(irEvent).toMatchObject({
      date: "2007-01-05",
      kennelTags: ["irh3-sd"],
      title: "New Year Hash",
    });
  });

  it("skips entries with no parenthetical (no kennel)", () => {
    const events = parseHistoryEvents(HISTORY_HTML, config);
    // "Valentine Bash" has no kennel parenthetical, should be skipped
    const valentine = events.find((e) => e.title === "Valentine Bash");
    expect(valentine).toBeUndefined();
  });

  it("skips entries with unknown kennel name", () => {
    const events = parseHistoryEvents(HISTORY_HTML, config);
    // "Unknown Kennel" is not in kennelNameMap
    const unknown = events.find((e) => e.title === "St Patty's Warm-up");
    expect(unknown).toBeUndefined();
  });

  it("constructs sourceUrl from link href", () => {
    const events = parseHistoryEvents(HISTORY_HTML, config);
    const sdEvent = events.find((e) => e.kennelTags[0] === "sdh3");
    expect(sdEvent?.sourceUrl).toBe(
      "https://sdh3.com/e/event-20061203183000.shtml",
    );
  });
});

// ── SDH3Adapter integration ──

describe("extractTitleFromFieldsText", () => {
  // Live markup of two untitled runs' detail pages (#3507), 2026-12-18.
  const detailPage = (inner: string) => `<html><body><dl><dt><div style="margin-left:25px"><span>${inner}</span></div></dt></dl></body></html>`;
  const titleOf = (inner: string) => extractTitleFromFieldsText(parseDetailDom(cheerio.load(detailPage(inner))).fieldsText);

  it("skips a bare link before the fields (LJH3 2016-07-11)", () => {
    expect(titleOf(`
            <a href="http://www.ljh3.com" target="_blank">http://www.ljh3.com</a><br />
                <strong>Hare(s):</strong> Chris and Carol 
                <br /><strong>Address:</strong> Hill Street and Bangor Street
            <br /><strong>Run Fee:</strong> 8<br /><strong>Trail type:</strong> A to A`)).toBeUndefined();
  });

  it("does not take an empty label as the title (CLH3 2010-01-11)", () => {
    expect(titleOf(`
                <strong>Hare(s):</strong> 
                <br /><strong>Location:</strong> 
            <br /><strong>Directions:</strong> <br /><strong>Run Fee:</strong> $3`)).toBeUndefined();
  });

  it("reads an unset trail type as null (CLH3 2010-01-11)", () => {
    expect(parseEventFields("Run Fee: $3\nTrail type: (not specified)\nDog friendly: (not specified)")).toMatchObject({
      trailType: null,
      dogFriendly: null,
    });
  });

  it("still reads a real title line", () => {
    expect(extractTitleFromFieldsText("Red Dress Run\nHare(s): Someone")).toBe("Red Dress Run");
  });
});

describe("SDH3Adapter", () => {
  const adapter = new SDH3Adapter();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("has correct type", () => {
    expect(adapter.type).toBe("HTML_SCRAPER");
  });

  it("rejects invalid config", async () => {
    const source = makeSource({ config: null });
    await expect(adapter.fetch(source)).rejects.toThrow("source.config is null");
  });

  it("reads each trail's length from the notes (#4197)", async () => {
    const html = HARELINE_HTML.replace("Bring a headlamp", "Turkey Trail: 4 miles Eagle Trail: 5 miles");
    expect(html).not.toBe(HARELINE_HTML);
    mockFetchResponse(html);
    const { events } = await adapter.fetch(makeSource(), { days: 36500 });
    expect(events.filter((e) => e.trailLengthText)).toEqual([
      expect.objectContaining({ trailLengthText: "Turkey 4 miles / Eagle 5 miles", trailLengthMinMiles: 4, trailLengthMaxMiles: 5 }),
    ]);
  });

  it("fetches and parses hareline events", async () => {
    mockFetchResponse(HARELINE_HTML);

    const source = makeSource();
    // All-time window: HARELINE_HTML carries fixed March-2026 dates (pinned by the
    // parser-direct tests above), so a finite ±N-day window would age these out and
    // redlight CI once the wall clock passes them. The window is incidental here —
    // this test only asserts that parsing yields events.
    const result = await adapter.fetch(source, { days: 36500 });

    expect(result.events.length).toBeGreaterThan(0);
    expect(result.structureHash).toBe("mock-hash-sdh3");
    expect(result.diagnosticContext?.harelineEventsParsed).toBeGreaterThan(0);
    expect(result.diagnosticContext?.includeHistory).toBe(false);
  });

  // #1315: sdh3.com serves UTF-8 bytes under a misdeclared charset header,
  // so `response.text()` decodes them as Latin-1 and 🌮 becomes "ðŸŒ®".
  // fetchSDH3Page reads arrayBuffer + forces TextDecoder("utf-8"); a quick
  // way to assert that path is to feed a malicious `text()` (returns the
  // mojibake) alongside the correct UTF-8 `arrayBuffer()` (returns the
  // real bytes) — only the arrayBuffer path produces the actual taco.
  it("decodes UTF-8 bytes despite a server's lying charset header (#1315)", async () => {
    const harelineWithEmoji = HARELINE_HTML.replace(
      "Bring a headlamp",
      "Bring lots of ca$h and ID 🌮 You know I love TACOS",
    );
    const utf8Bytes = new TextEncoder().encode(harelineWithEmoji);
    // Mojibake string: what response.text() would return if the server lied
    // about charset. We pass it as the `text()` value so any code path that
    // still uses it will produce the wrong output.
    const mojibake = harelineWithEmoji.replace("🌮", "ðŸŒ®");
    mockedSafeFetch.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      text: () => Promise.resolve(mojibake),
      arrayBuffer: () => Promise.resolve(
        utf8Bytes.buffer.slice(utf8Bytes.byteOffset, utf8Bytes.byteOffset + utf8Bytes.byteLength),
      ),
      headers: new Headers(),
    } as Response);

    const source = makeSource();
    // All-time window — see "fetches and parses hareline events": the fixture's
    // fixed March-2026 dates must not age out of a finite window.
    const result = await adapter.fetch(source, { days: 36500 });
    const sdh3Event = result.events.find((e) => e.kennelTags[0] === "sdh3");
    expect(sdh3Event?.description).toContain("🌮");
    expect(sdh3Event?.description).not.toContain("ðŸŒ®");
  });

  it("fetches both hareline and history when includeHistory is true", async () => {
    // First call returns hareline, second returns history, subsequent calls are enrichment
    const enrichmentHtml = `<html><body><div style="margin-left:25px"><span>
      <strong>Hare(s):</strong> Enriched Hare<br />
      <strong>Address:</strong> 123 Enriched St<br />
    </span></div></body></html>`;
    mockedSafeFetch
      .mockResolvedValueOnce(fakeResponse(HARELINE_HTML))
      .mockResolvedValueOnce(fakeResponse(HISTORY_HTML))
      .mockResolvedValue(fakeResponse(enrichmentHtml));

    const source = makeSource({
      config: {
        kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd" },
        kennelNameMap: { "San Diego": "sdh3", "Iron Rule": "irh3-sd" },
        includeHistory: true,
      },
    });

    const result = await adapter.fetch(source, { days: 36500 });

    // 2 page fetches + N enrichment fetches for history events
    expect(mockedSafeFetch.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(result.diagnosticContext?.includeHistory).toBe(true);
    expect(result.diagnosticContext?.harelineEventsParsed).toBeGreaterThan(0);
    expect(result.diagnosticContext?.historyEventsParsed).toBeGreaterThan(0);
    expect(result.diagnosticContext?.historyEnriched).toBeGreaterThan(0);
  });

  it("deduplicates: hareline event wins over history event for same date+kennel", async () => {
    // Create a hareline with a SDH3 event on 2006-12-03 (same date as history)
    const harelineWithOverlap = `<html><body>
<dl>
  <dt class="hashEvent SDH3">
    <span style="float:right;margin-right:5px;white-space:nowrap">
      <a href="/e/event-20061203183000.shtml"><img src="/site_images/event.png"></a>
      <a href="#">View Map</a>
    </span>
    <strong>San Diego H3</strong>
    <span style="white-space:nowrap">Sunday, December 3, 2006 6:30pm</span>
    <div>
      <strong>Hare(s):</strong> Special Hare<br>
      <strong>Address:</strong> 456 Overlap Ave, San Diego, CA
    </div>
  </dt>
</dl>
</body></html>`;

    mockedSafeFetch
      .mockResolvedValueOnce(fakeResponse(harelineWithOverlap))
      .mockResolvedValueOnce(fakeResponse(HISTORY_HTML))
      .mockResolvedValue(fakeResponse("<html><body><div style='margin-left:25px'><span></span></div></body></html>"));

    const source = makeSource({
      config: {
        kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd" },
        kennelNameMap: { "San Diego": "sdh3", "Iron Rule": "irh3-sd" },
        includeHistory: true,
      },
    });

    const result = await adapter.fetch(source, { days: 36500 });

    // Find the SDH3 event on 2006-12-03 — hareline should win with richer data
    const overlapEvents = result.events.filter(
      (e) => e.date === "2006-12-03" && e.kennelTags[0] === "sdh3",
    );
    expect(overlapEvents).toHaveLength(1);
    expect(overlapEvents[0].hares).toBe("Special Hare");
    expect(overlapEvents[0].location).toBe("456 Overlap Ave, San Diego, CA");
  });

  it("handles fetch error gracefully", async () => {
    mockedSafeFetch.mockResolvedValue({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      text: () => Promise.resolve(""),
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      headers: new Headers(),
    } as Response);

    const source = makeSource();
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("filters events by date window", async () => {
    // Near-term date is relative to "now" so it never ages out of the ±90-day
    // window (see relativeDate helper). Far-future (2099) row stays static.
    const near = relativeDate(7);
    const farFutureHareline = `<html><body>
<dl>
  <dt class="hashEvent SDH3">
    <span style="float:right;margin-right:5px;white-space:nowrap">
      <a href="/e/event-20990320180000.shtml"><img src="/site_images/event.png"></a>
      <a href="#">View Map</a>
    </span>
    <strong>San Diego H3</strong>
    <span style="white-space:nowrap">Friday, March 20, 2099 6:00pm</span>
    <div><strong>Hare(s):</strong> Future Hare</div>
  </dt>
  <dt class="hashEvent SDH3">
    <span style="float:right;margin-right:5px;white-space:nowrap">
      <a href="/e/event-${near.compact}180000.shtml"><img src="/site_images/event.png"></a>
      <a href="#">View Map</a>
    </span>
    <strong>San Diego H3</strong>
    <span style="white-space:nowrap">${near.display} 6:00pm</span>
    <div><strong>Hare(s):</strong> Current Hare</div>
  </dt>
</dl>
</body></html>`;

    mockFetchResponse(farFutureHareline);

    const source = makeSource();
    const result = await adapter.fetch(source, { days: 90 });

    // Far future event (2099) should be filtered out by 90-day window
    const futureEvent = result.events.find((e) => e.date === "2099-03-20");
    expect(futureEvent).toBeUndefined();

    // Near-term event should be included
    const currentEvent = result.events.find((e) => e.date === near.iso);
    expect(currentEvent).toBeDefined();
  });
});

// ── parseDogFriendly (#1316) ──

describe("parseDogFriendly", () => {
  it.each([
    ["Yes", true], ["yes", true], ["YES!", true], ["Y", true],
    ["Sometimes", true], ["Welcome", true], ["always with leash", true],
    ["No", false], ["no", false], ["Never", false], ["Nope", false],
    ["Maybe", null], ["TBD", null], ["Ask the hare", null], ["", null],
    // Tri-state safety: ambiguous strings that prefix-matched "n" before
    // the word-boundary fix must NOT coerce to false (Codex review).
    ["Not sure", null], ["n/a", null], ["N/A", null], ["need to ask venue", null],
  ] as const)("parses %j → %s", (input, expected) => {
    expect(parseDogFriendly(input)).toBe(expected);
  });
});

// The history rows keep the scrape non-empty, so a hareline that stopped
// parsing has to be reported or nothing notices (#3134).
describe("SDH3Adapter — hareline it can't fully read", () => {
  const source = makeSource({
    config: {
      kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd" },
      kennelNameMap: { "San Diego": "sdh3", "Iron Rule": "irh3-sd" },
      includeHistory: true,
    },
  });

  async function scrape(harelineHtml: string) {
    mockedSafeFetch.mockReset();
    mockedSafeFetch.mockImplementation(async (url) => {
      if (url.endsWith("/hareline.shtml")) return fakeResponse(harelineHtml);
      if (url.endsWith("/history.shtml")) return fakeResponse(HISTORY_HTML);
      return fakeResponse("<html></html>");
    });
    return new SDH3Adapter().fetch(source, { days: 36500 });
  }

  it("accepts an events list with no runs in it", async () => {
    const result = await scrape(
      `<dl id="events"><dt style="text-align:center">Last Updated: Sunday, 13-Dec-2026</dt><hr /></dl>`,
    );
    expect(result.errors).toEqual([]);
    expect(result.events.length).toBeGreaterThan(0);
  });

  it("reports run rows it can't read, and still returns the history", async () => {
    const result = await scrape(
      `<dl id="events">${HARELINE_HTML.replaceAll("strong>", "b>")}</dl>`,
    );
    expect(result.diagnosticContext?.harelineEventsParsed).toBe(0);
    expect(result.errors).toEqual([expect.stringContaining("Hareline page")]);
    expect(result.errorDetails?.parse).toEqual([
      { row: 0, section: "hareline", error: result.errors[0] },
    ]);
    expect(result.events.length).toBeGreaterThan(0);
  });

  it("does not take a start time without a date for a run today", async () => {
    const result = await scrape(
      `<dl id="events">${HARELINE_HTML.replaceAll(/[A-Z][a-z]+day, [A-Z][a-z]+ \d+, 2026/g, "Date TBD")}</dl>`,
    );
    expect(result.diagnosticContext?.harelineEventsParsed).toBe(0);
    expect(result.errors).toEqual([expect.stringContaining("Hareline page")]);
  });

  it.each([
    ["runs whose row class was renamed", `<dl id="events">${HARELINE_HTML.replaceAll("hashEvent", "eventRow")}</dl>`],
    ["runs no longer marked up as <dt>", `<dl id="events">${HARELINE_HTML.replaceAll("<dt", "<div").replaceAll("</dt>", "</div>")}</dl>`],
    ["a page without the events list", "<html><body>Site under maintenance</body></html>"],
  ])("reports %s", async (_name, html) => {
    const result = await scrape(html);
    expect(result.errors).toEqual([expect.stringContaining("Hareline page")]);
  });

  // One readable run used to be enough to pass, so reconcile could cancel the runs
  // behind the rows that were lost.
  it("reports a mapped kennel's run it can't read, and still returns the others", async () => {
    const result = await scrape(
      `<dl id="events">${HARELINE_HTML.replace("Saturday, March 21, 2026", "Date TBD")}</dl>`,
    );
    expect(result.errors).toEqual([
      expect.stringContaining("Hareline page: could not read 1 of 2 runs listed (IRH3)"),
    ]);
    // Exactly these keys: a rawText would send it to AI recovery, which clears the error.
    expect(result.errorDetails?.parse).toEqual([
      { row: 0, section: "hareline", error: result.errors[0] },
    ]);
    expect(result.events).toContainEqual(expect.objectContaining({ date: "2026-03-20", kennelTags: ["sdh3"] }));
  });

  it("lists runs of kennels that aren't mapped as diagnostics, not errors", async () => {
    const noClass = HARELINE_HTML.replace('class="hashEvent UNKN"', 'class="hashEvent"');
    const unmapped = await scrape(`<dl id="events">${HARELINE_HTML}</dl>`);
    expect(unmapped.errors).toEqual([]);
    expect(unmapped.diagnosticContext?.harelineUnmappedRuns).toEqual(["UNKN: Unknown Kennel"]);

    const unclassed = await scrape(`<dl id="events">${noClass}</dl>`);
    expect(unclassed.errors).toEqual([]);
    expect(unclassed.diagnosticContext?.harelineUnmappedRuns).toEqual(["no class: Unknown Kennel"]);
  });

  it("reports a run marked cancelled apart from the runs (#4126)", async () => {
    const result = await scrape(`<dl id="events">
      <dt class="hashEvent SDH3">
        <span style="float:right"><a href="/e/event-20261120120000.shtml">details</a></span>
        <strong>San Diego Hash</strong> <span style="white-space:nowrap">Sunday, December 20, 2026 12:00pm</span>
        <div>Holiday Hash<br /><strong>Hare(s):</strong> Pop Rocks<br /><strong>Address:</strong> The Run has been Cancelled!!!<br /></div>
      </dt></dl>`);
    expect(result.errors).toEqual([]);
    expect(result.events.some((e) => e.date === "2026-12-20")).toBe(false);
    expect(result.cancelledRuns).toEqual([
      {
        date: "2026-12-20", kennelTags: ["sdh3"], startTime: "12:00", runNumber: undefined, title: "Holiday Hash",
        sourceUrl: "https://sdh3.com/e/event-20261120120000.shtml",
      },
    ]);
  });

  it("drops a past run whose own page says it was cancelled", async () => {
    mockedSafeFetch.mockReset();
    mockedSafeFetch.mockImplementation(async (url) => {
      if (url.endsWith("/hareline.shtml")) return fakeResponse(`<dl id="events"></dl>`);
      if (url.endsWith("/history.shtml")) return fakeResponse(HISTORY_HTML);
      return fakeResponse(`<div style="margin-left:25px"><strong>Address:</strong> CANCELLED<br /></div>`);
    });
    const result = await new SDH3Adapter().fetch(source, { days: 36500 });
    expect(result.events).toEqual([]);
    expect(result.cancelledRuns?.length).toBeGreaterThan(0);
  });

  it("reads a run whose kennel class isn't the first one", async () => {
    const result = await scrape(
      `<dl id="events">${HARELINE_HTML.replace("hashEvent IRH3", "hashEvent featured IRH3")}</dl>`,
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toContainEqual(expect.objectContaining({ date: "2026-03-21", kennelTags: ["irh3-sd"] }));
  });
});

// sdh3.com files a run two kennels hold together under the class "Other", with
// both names in the heading.
describe("SDH3Adapter — joint runs", () => {
  const config = {
    kennelCodeMap: { SDH3: "sdh3", IRH3: "irh3-sd", NCH3: "nch3-sd" },
    kennelNameMap: { "San Diego": "sdh3", "Iron Rule": "irh3-sd", "North County": "nch3-sd" },
  };
  const row = (name: string, when = "Friday, January 1, 2027 10:00am") => `
    <dt class="hashEvent Other">
      <span style="float:right"><a href="/e/event-20270001100000.shtml">Link</a></span>
      <strong>${name}</strong>&nbsp;
      <span style="white-space:nowrap">${when}</span><br />
      <div style="margin-left:25px"><span>New Year's Day Joint Hash<br />
        <strong>Hare(s):</strong> May West</span></div>
    </dt>`;

  async function scrape(rows: string) {
    mockedSafeFetch.mockReset();
    mockedSafeFetch.mockResolvedValue(fakeResponse(`<dl id="events">${rows}</dl>`));
    return new SDH3Adapter().fetch(makeSource({ config }), { days: 36500 });
  }

  it("files a joint run under every kennel it names", async () => {
    const result = await scrape(row("San Diego and Iron Rule Hash"));
    expect(result.errors).toEqual([]);
    expect(result.events).toEqual([
      expect.objectContaining({
        date: "2027-01-01",
        startTime: "10:00",
        kennelTags: ["sdh3", "irh3-sd"],
        title: "New Year's Day Joint Hash",
        hares: "May West",
        sourceUrl: "https://sdh3.com/e/event-20270001100000.shtml",
      }),
    ]);
    expect(result.diagnosticContext?.harelineUnmappedRuns).toEqual([]);
  });

  it.each([
    ["San Diego / Iron Rule Hash", ["sdh3", "irh3-sd"]],
    ["Iron Rule &amp; North County Hash", ["irh3-sd", "nch3-sd"]],
    ["San Diego AND Iron Rule Hash", ["sdh3", "irh3-sd"]],
    ["San Diego Hash / San Diego Hash", ["sdh3"]],
    // A kennel we don't map doesn't hide the run from the one we do.
    ["Leap Year Hash / North County Hash", ["nch3-sd"]],
  ])("reads the kennels in %s", (name, kennelTags) => {
    expect(parseHarelineEvents(row(name), config).map((e) => e.kennelTags)).toEqual([kennelTags]);
  });

  it.each([
    "North Park Republic Hash",
    "Tijuana Hash",
    "San Diego Family Hash",
    "San Diego Red Dress Hash",
    "Pub &amp; North Park Republic Hash",
    "constructor and toString Hash",
  ])("skips %s and lists it", async (name) => {
    const result = await scrape(row("San Diego and Iron Rule Hash") + row(name));
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.diagnosticContext?.harelineUnmappedRuns).toEqual([
      `Other: ${name.replace("&amp;", "&")}`,
    ]);
  });

  it("reports a joint run whose date it can't read", async () => {
    const result = await scrape(
      row("San Diego and Iron Rule Hash") + row("North County and Iron Rule Hash", "Date TBD"),
    );
    expect(result.errors).toEqual([
      expect.stringContaining("could not read 1 of 2 runs listed (Other: North County and Iron Rule Hash)"),
    ]);
  });

  // The backfill scripts pass a one-kennel map, which would file a joint run under the wrong host.
  it("leaves joint runs on the history page alone", () => {
    const html = `<ol><li class="hashEvent Other">Saturday, January 1, 2022 10:00am: <a href="/e/event-20220001100000.shtml">New Year's Recovery Run (North County and Iron Rule)</a></li></ol>`;
    expect(parseHistoryEvents(html, config)).toEqual([]);
  });
});

describe("SDH3 — December 2026 fixes", () => {
  it("keeps Notes lines that contain a colon (#3317, #3506)", () => {
    const text = [
      "Hare(s): Somebody",
      "Notes:",
      "SDH3 PRESENTS: OOPS, WRONG HOLIDAY!",
      "Anything BUT Christmas!",
      "",
      "Dress: Lederhosen, dirndls",
      "Trail: Just over 3.69 miles",
    ].join("\n");
    expect(parseEventFields(text).description).toBe(
      "SDH3 PRESENTS: OOPS, WRONG HOLIDAY! Anything BUT Christmas! Dress: Lederhosen, dirndls Trail: Just over 3.69 miles",
    );
  });

  it("still stops Notes at the next field label", () => {
    expect(parseEventFields("Notes:\nBring a headlamp\nRun Fee: $5").description).toBe("Bring a headlamp");
  });

  it("keeps an untitled history run whose link is the bare kennel name (#3507)", () => {
    // Live https://sdh3.com/history.shtml (2026-12-17).
    const html = `<ol>
      <li class="hashEvent CLH3">Monday, March 31, 2025 6:30pm: <a href="/e/event-20250231183000.shtml">Larrikins</a></li>
      <li class="hashEvent CLH3">Monday, January 12, 2026 6:30pm: <a href="/e/event-20260012183000.shtml">Pub night</a></li>
    </ol>`;
    const config = { kennelCodeMap: { CLH3: "clh3-sd" }, kennelNameMap: { Larrikins: "clh3-sd" } };
    expect(parseHistoryEvents(html, config)).toEqual([
      { date: "2025-03-31", kennelTags: ["clh3-sd"], startTime: "18:30", title: undefined, sourceUrl: "https://sdh3.com/e/event-20250231183000.shtml" },
      { date: "2026-01-12", kennelTags: ["clh3-sd"], startTime: "18:30", title: "Pub night", sourceUrl: "https://sdh3.com/e/event-20260012183000.shtml" },
    ]);
  });
});
