vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

import { safeFetch } from "@/adapters/safe-fetch";
import {
  parseAtomFeed,
  isReplyEntry,
  extractEventDate,
  extractEventFields,
  extractRunNumberFromTitle,
  extractTitleName,
  stripPhpBbBanners,
  AtlantaHashBoardAdapter,
} from "./atlanta-hash-board";

const mockSafeFetch = vi.mocked(safeFetch);

// Adapter only touches a small surface of Response (`ok`, `status`, `text`),
// so build a partial stub and cast once here rather than per call site.
const mockResponse = (init: Partial<Response>): Response => init as Response;

// ── Sample Atom XML fixtures ──

const SAMPLE_ATOM_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atlanta Hash Board - Atlanta Hash (Saturdays)</title>
  <entry>
    <title type="html"><![CDATA[Atlanta Hash (Saturdays) • Saturday Saturday Saturday Dr. PP & Big Bore]]></title>
    <published>2026-03-03T22:58:10+00:00</published>
    <author><name><![CDATA[Headnurse]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1011#p1011"/>
    <category term="Atlanta Hash (Saturdays)" label="Atlanta Hash (Saturdays)"/>
    <content type="html"><![CDATA[
      Hares: Dr PP &amp; Big Bore<br>
      Start: Lake City, GA -- Parking lot off Main St<br>
      <a href="https://maps.app.goo.gl/abc123">Map Link</a><br>
      Time: Gather 1:30 Hounds out at 2:00 PM<br>
      Cost: $10 covers beer and food
    ]]></content>
  </entry>
  <entry>
    <title type="html"><![CDATA[Atlanta Hash (Saturdays) • Re: Last week's recap]]></title>
    <published>2026-03-02T15:00:00+00:00</published>
    <author><name><![CDATA[SomeUser]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1010#p1010"/>
    <category term="Atlanta Hash (Saturdays)" label="Atlanta Hash (Saturdays)"/>
    <content type="html"><![CDATA[Great trail last week!]]></content>
  </entry>
  <entry>
    <title type="html"><![CDATA[Moonlite H3 • Moonlite #1638 March 10th]]></title>
    <published>2026-03-04T10:00:00+00:00</published>
    <author><name><![CDATA[LunarHare]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1012#p1012"/>
    <category term="Moonlite H3" label="Moonlite H3"/>
    <content type="html"><![CDATA[
      Hares: Lunar Eclipse &amp; Stargazer<br>
      Where: Piedmont Park, Atlanta<br>
      Time: Meet at 6:30 PM, Trail at 7:00 PM<br>
      Run #1638
    ]]></content>
  </entry>
</feed>`;

/**
 * Build an Atom feed whose post dates are RECENT relative to the run, so the
 * adapter's date-window filter (`buildDateWindow(days)`) never ages them out.
 * The static `SAMPLE_ATOM_FEED` above pins absolute March-2026 dates — fine for
 * the deterministic parse tests, but the window-filtered `fetch()` test must use
 * dates relative to "now" or it goes red once wall-clock passes the 90-day mark
 * (the fixtures silently aged out on 2026-06-08). Titles/bodies carry NO date
 * token, so `extractEventDate` infers the next hash-day after the post date —
 * always within the window.
 */
function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}

function buildRecentAtomFeed(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atlanta Hash Board - Atlanta Hash (Saturdays)</title>
  <entry>
    <title type="html"><![CDATA[Atlanta Hash (Saturdays) • Weekly Trail with Dr. PP & Big Bore]]></title>
    <published>${isoDaysAgo(4)}</published>
    <author><name><![CDATA[Headnurse]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1011#p1011"/>
    <category term="Atlanta Hash (Saturdays)" label="Atlanta Hash (Saturdays)"/>
    <content type="html"><![CDATA[
      Hares: Dr PP &amp; Big Bore<br>
      Start: Lake City, GA -- Parking lot off Main St<br>
      Time: Gather 1:30 Hounds out at 2:00 PM<br>
      Cost: $10 covers beer and food
    ]]></content>
  </entry>
  <entry>
    <title type="html"><![CDATA[Atlanta Hash (Saturdays) • Re: Last week's recap]]></title>
    <published>${isoDaysAgo(5)}</published>
    <author><name><![CDATA[SomeUser]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1010#p1010"/>
    <category term="Atlanta Hash (Saturdays)" label="Atlanta Hash (Saturdays)"/>
    <content type="html"><![CDATA[Great trail last week!]]></content>
  </entry>
  <entry>
    <title type="html"><![CDATA[Moonlite H3 • Moonlite #1638 this week]]></title>
    <published>${isoDaysAgo(4)}</published>
    <author><name><![CDATA[LunarHare]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1012#p1012"/>
    <category term="Moonlite H3" label="Moonlite H3"/>
    <content type="html"><![CDATA[
      Hares: Lunar Eclipse &amp; Stargazer<br>
      Where: Piedmont Park, Atlanta<br>
      Time: Meet at 6:30 PM, Trail at 7:00 PM<br>
      Run #1638
    ]]></content>
  </entry>
</feed>`;
}

// ── parseAtomFeed ──

describe("parseAtomFeed", () => {
  it("parses entries from valid Atom XML", () => {
    const entries = parseAtomFeed(SAMPLE_ATOM_FEED);
    expect(entries).toHaveLength(3);
    expect(entries[0].title).toContain("Dr. PP & Big Bore");
    expect(entries[0].published).toBe("2026-03-03T22:58:10+00:00");
    expect(entries[0].author).toBe("Headnurse");
    expect(entries[0].link).toContain("viewtopic.php");
    expect(entries[0].category).toBe("Atlanta Hash (Saturdays)");
    expect(entries[0].content).toContain("Hares:");
  });

  it("handles empty feed", () => {
    const entries = parseAtomFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>`);
    expect(entries).toHaveLength(0);
  });

  it("decodes HTML entities in title and author", () => {
    const entries = parseAtomFeed(SAMPLE_ATOM_FEED);
    expect(entries[0].title).toContain("Dr. PP & Big Bore");
    expect(entries[0].title).not.toContain("&amp;");
  });
});

// ── isReplyEntry ──

describe("isReplyEntry", () => {
  it("detects reply entries with bullet + Re:", () => {
    expect(isReplyEntry("Atlanta Hash (Saturdays) • Re: Last week's recap")).toBe(true);
  });

  it("detects reply entries with middle dot + Re:", () => {
    expect(isReplyEntry("Moonlite H3 · Re: Some topic")).toBe(true);
  });

  it("does not flag original topic posts", () => {
    expect(isReplyEntry("Atlanta Hash (Saturdays) • Saturday Trail Dr. PP")).toBe(false);
  });

  it("does not flag titles without bullet separator", () => {
    expect(isReplyEntry("Moonlite #1638 March 10th")).toBe(false);
  });
});

// ── extractEventDate ──

describe("extractEventDate", () => {
  it("extracts explicit date from body (When: 3/8/26)", () => {
    const date = extractEventDate(
      "BSH3 • Black Sheep Sunday Trail",
      "When: 3/8/26\nHares: Woolly Mammoth",
      "2026-03-01T08:00:00+00:00",
      "Sunday",
    );
    expect(date).toBe("2026-03-08");
  });

  it("extracts date from title (March 10th)", () => {
    const date = extractEventDate(
      "Moonlite H3 • Moonlite #1638 March 10th",
      "No date in body",
      "2026-03-04T10:00:00+00:00",
      "Monday",
    );
    expect(date).toBe("2026-03-10");
  });

  it("infers date from hashDay when no explicit date", () => {
    const date = extractEventDate(
      "Atlanta Hash (Saturdays) • Some Trail Name",
      "Hares: SomeHare\nStart: Some place",
      "2026-03-03T22:58:10+00:00", // Tuesday post
      "Saturday",
    );
    // Next Saturday after March 3 (Tuesday) is March 7
    expect(date).toBe("2026-03-07");
  });

  it("infers same-day date when posted on hash day", () => {
    const date = extractEventDate(
      "Atlanta Hash (Saturdays) • Today's Trail",
      "Hares: FastFeet\nStart: Midtown",
      "2026-03-07T10:00:00+00:00", // Saturday post
      "Saturday",
    );
    // Should return same-day Saturday (March 7), not next week
    expect(date).toBe("2026-03-07");
  });

  it("returns null for invalid post date", () => {
    const date = extractEventDate("Title", "Body", "not-a-date", "Saturday");
    expect(date).toBeNull();
  });
});

// ── extractEventFields ──

describe("extractEventFields", () => {
  it("extracts hares from body", () => {
    const fields = extractEventFields("Hares: Dr PP &amp; Big Bore<br>Start: Lake City");
    expect(fields.hares).toBe("Dr PP & Big Bore");
  });

  it("extracts location from Start: label", () => {
    const fields = extractEventFields("Start: Lake City, GA -- Parking lot<br>Time: 2:00 PM");
    expect(fields.location).toBe("Lake City, GA -- Parking lot");
  });

  it("extracts location from Where: label", () => {
    const fields = extractEventFields("Where: Piedmont Park, Atlanta<br>");
    expect(fields.location).toBe("Piedmont Park, Atlanta");
  });

  it("extracts Google Maps URL", () => {
    const fields = extractEventFields('<a href="https://maps.app.goo.gl/abc123">Map</a>');
    expect(fields.locationUrl).toBe("https://maps.app.goo.gl/abc123");
  });

  it("extracts time in 12-hour format", () => {
    const fields = extractEventFields("Time: Gather 1:30 Hounds out at 2:00 PM<br>");
    expect(fields.startTime).toBe("14:00");
  });

  it("extracts run number", () => {
    const fields = extractEventFields("Run #1638<br>Hares: Someone");
    expect(fields.runNumber).toBe(1638);
  });

  it("reads the cost into its own field and keeps the post as the description (#3880)", () => {
    const fields = extractEventFields("Cost: $10 covers beer<br>");
    expect(fields.cost).toBe("$10");
    expect(fields.description).toBe("Cost: $10 covers beer");
  });

  it("strips embedded time from location", () => {
    const fields = extractEventFields("Start: bankhead station at 1:30<br>Time: 1:30 PM");
    expect(fields.location).toBe("bankhead station");
  });

  it("strips embedded time with AM/PM from location", () => {
    const fields = extractEventFields("Meet: Midtown Park at 2:00 PM<br>");
    expect(fields.location).toBe("Midtown Park");
  });

  it("strips trailing phpBB 'Statistics: Posted by' footer from location (#2045)", () => {
    // MLH4: the forum stats footer bleeds onto the address line (no separator)
    // when the post body and the topic's last-post stats row flatten together.
    // The "—" em-dash means isBannerLine (which keys on "»") doesn't catch it,
    // so it survives to the location extractor and breaks geocoding.
    const fields = extractEventFields(
      "Start: 5255 Peachtree Blvd Suite 103, Chamblee, GA 30341Statistics: Posted by HMATBITWArfArf — Sun Jun 07, 2026 7:26 pm",
    );
    expect(fields.location).toBe("5255 Peachtree Blvd Suite 103, Chamblee, GA 30341");
  });

  it("handles content with no structured fields", () => {
    const fields = extractEventFields("Just some random text about hashing");
    expect(fields.hares).toBeUndefined();
    expect(fields.location).toBeUndefined();
    expect(fields.startTime).toBeUndefined();
  });

  it("matches labels padded with non-breaking spaces (#1702 gemini medium)", () => {
    // phpBB editors sometimes emit `Start :` or `&nbsp;` in the
    // padding around labels; the bare `.trim()` left these intact and
    // the label whitelist missed them.
    const nbsp = " ";
    const fields = extractEventFields(`Start${nbsp}: Piedmont Park, Atlanta`);
    expect(fields.location).toBe("Piedmont Park, Atlanta");
  });

  // ── #1587: body run-number must require "Run #NNN" prose marker, not just
  // bare #NNN — street-address suite numbers (#2000) and cross-kennel
  // references (#946 was Black Sheep's) were leaking through the old loose
  // regex. Inputs derived verbatim from issue #1587 evidence.
  it.each([
    {
      name: "rejects street-address suite number",
      body: "Hares: Lunar Eclipse\nWhere: Kroger 8465 Holcomb Bridge Rd #2000, Johns Creek, GA",
      expected: undefined,
    },
    {
      name: "rejects cross-kennel reference in prose",
      body: "Black Sheep Hash House Harriers; running strong since 3/11/91, every other Sunday, now all the way to #946",
      expected: undefined,
    },
    {
      name: "accepts explicit Run #NNN marker",
      body: "Run #1638\nHares: Someone",
      expected: 1638,
    },
    {
      name: "accepts Run NNN without hash",
      body: "Run 1644\nHares: Someone",
      expected: 1644,
    },
    {
      name: "ignores small numbers but extractor returns single match",
      body: "Hares: Eclipse\nLocation: 8465 Holcomb Bridge Rd",
      expected: undefined,
    },
  ])("extractEventFields runNumber: $name", ({ body, expected }) => {
    const fields = extractEventFields(body);
    expect(fields.runNumber).toBe(expected);
  });

  // ── #1588: phpBB post-banner lines must not leak into startTime. Inputs
  // derived verbatim from issue #1588 evidence (Mar 28 first-post banner,
  // May 02 last-post banner).
  it.each([
    {
      name: "rejects banner timestamp, accepts body Meet/Trail prose",
      body: "by mtmedori » Sat Mar 28, 2026 3:19 pm\n\nHares: Eclipse\nMeet at 6:30 PM, Trail at 7:30 PM",
      expected: "18:30",
    },
    {
      name: "emits undefined when only banner timestamp is present",
      body: "by Jackass » Sat May 02, 2026 10:36 pm\n\nMay the 4th be with You",
      expected: undefined,
    },
    {
      // Banner predicate requires `»` — a line without it is treated as
      // legitimate prose (Codex review: avoid stripping event copy like
      // "Time: Saturday March 8, 2026, meet 1:30 PM"). When the body
      // contains BOTH a banner and a regular Meet line, banner is stripped
      // and the Meet line wins.
      name: "preserves date-bearing prose lines without » separator",
      body: "by mtmedori » Sat Mar 28, 2026 3:19 pm\nMeet at 7:00 PM",
      expected: "19:00",
    },
  ])("extractEventFields startTime: $name", ({ body, expected }) => {
    const fields = extractEventFields(body);
    expect(fields.startTime).toBe(expected);
  });

  // ── #1640: Pinelake markdown bold/italic asterisks + time-as-location bug ──

  it("strips markdown ** asterisks from hares (#1640 Pinelake)", () => {
    const fields = extractEventFields("Hares: ** *Debbie Does Digits*<br>Start: bankhead station");
    expect(fields.hares).toBe("Debbie Does Digits");
  });

  it("strips ** asterisks from location values (#1640)", () => {
    const fields = extractEventFields("Where: **Piedmont Park**<br>");
    expect(fields.location).toBe("Piedmont Park");
  });

  it("promotes time-only Start: value to startTime — lowercase 'pm' (#1640 case-insensitivity)", () => {
    // Mixed-case scribes are common; TIME_ONLY_RE must be case-insensitive
    // to match parse12HourTime's contract.
    const fields = extractEventFields(
      "Hares: Foo<br>Start: ** 2:15 pm<br>Location: Park",
    );
    expect(fields.startTime).toBe("14:15");
    expect(fields.location).toBe("Park");
  });

  it("promotes time-only Start: value to startTime, not location (#1640 Pinelake)", () => {
    // Source body shape from the Pinelake post (issue #1640 evidence):
    // Hares: ** *Debbie Does Digits*
    // Start: ** 1:30 PM
    // Location: bankhead station
    const fields = extractEventFields(
      "Hares: ** *Debbie Does Digits*<br>Start: ** 1:30 PM<br>Location: bankhead station",
    );
    expect(fields.hares).toBe("Debbie Does Digits");
    expect(fields.startTime).toBe("13:30");
    expect(fields.location).toBe("bankhead station");
  });

  it("leaves location undefined when only a time-only Start: is present (#1640)", () => {
    const fields = extractEventFields("Start: ** 1:30 PM");
    expect(fields.startTime).toBe("13:30");
    expect(fields.location).toBeUndefined();
  });

  it("non-time Start: value still flows to location for other Atlanta kennels (regression)", () => {
    // The existing "extracts location with Start prefix" test covers the
    // common path; this asserts the demote-time-only branch hasn't broken it.
    const fields = extractEventFields("Start: Lake City, GA -- Parking lot");
    expect(fields.location).toBe("Lake City, GA -- Parking lot");
    expect(fields.startTime).toBeUndefined();
  });
});

// ── stripPhpBbBanners ──

describe("stripPhpBbBanners", () => {
  it("strips first-post banner line with month + year", () => {
    const text = "by mtmedori » Sat Mar 28, 2026 3:19 pm\nMeet at 7:25 PM";
    expect(stripPhpBbBanners(text)).toBe("Meet at 7:25 PM");
  });

  it("preserves event-time lines that lack a year", () => {
    const text = "Time: Gather 1:30 Hounds out at 2:00 PM";
    expect(stripPhpBbBanners(text)).toBe("Time: Gather 1:30 Hounds out at 2:00 PM");
  });

  it("collapses extra blank lines after stripping", () => {
    const text = "by user » Sat Mar 28, 2026 3:19 pm\n\nHares: Foo\n\nLocation: Bar";
    expect(stripPhpBbBanners(text)).toBe("Hares: Foo\nLocation: Bar");
  });

  it("strips multiple banner lines (first-post + last-post)", () => {
    const text = "by user » Sat Mar 28, 2026 3:19 pm\nReal content\nby other » Sat Apr 04, 2026 10:36 pm";
    expect(stripPhpBbBanners(text)).toBe("Real content");
  });

  it("preserves event prose that happens to mention a month + year (no » separator)", () => {
    // Codex review: predicate must not nuke legitimate event copy like
    // "Time: Saturday March 8, 2026, meet 1:30 PM" — only true phpBB banner
    // lines (carrying the » separator) should be stripped.
    const text = "Time: Saturday March 8, 2026, meet 1:30 PM";
    expect(stripPhpBbBanners(text)).toBe(text);
  });

  it("does not match month-prefix words like 'Marching' / 'Maybe' / 'Decoration'", () => {
    // Gemini + claude-bot review on PR #1622: a quoted line with `»` plus a
    // word starting with a month-prefix plus a year must NOT be treated as a
    // banner. Switching MONTH_NAME_RE from `[a-z]*` to specific suffixes
    // (Jan(uary)?, Feb(ruary)?, ...) closes the false-positive window.
    const text = "Quote: \"the Marching Band 2026 was epic\" » she said";
    expect(stripPhpBbBanners(text)).toBe(text);
  });
});

// ── Atlanta cluster Deep Dive: run#, time-in-location, title, hares, edit-notice ──
// Inputs are derived verbatim from real prod board payloads (viewtopic p=768/887/
// 920/1073/1098/1109) recovered during the #2495/#2504/#2518/#2519 investigation.

describe("extractRunNumberFromTitle (#2504 / #2519)", () => {
  it.each([
    { title: "SLUT # 271 Happy SLUTty SOCO", expected: 271 }, // space-separated
    { title: "SLUT # 277 Dixie & Cockpit 4/2/26", expected: 277 },
    { title: "SoCo #9 on 11/21: No Nut November", expected: 9 }, // single digit
    { title: "SLUT #281 - July 2 - FIFA Friendly", expected: 281 }, // no space (regression)
    { title: "Moonlite H3 • Moonlite #1638 March 10th", expected: 1638 },
    { title: "Saturday, June 20, McClatchey Park", expected: undefined }, // no run number
  ])("extracts $expected from '$title'", ({ title, expected }) => {
    expect(extractRunNumberFromTitle(title)).toBe(expected);
  });
});

describe("extractTitleName leading-dash hygiene (#2495)", () => {
  it("keeps the full date-prefixed title (no ' - ' split)", () => {
    expect(
      extractTitleName("Pinelake Hash (Saturdays) • Saturday April 25 - Murphey Candler Park Pool"),
    ).toBe("Saturday April 25 - Murphey Candler Park Pool");
  });

  it("peels a leading dash so a title never surfaces as '- Venue'", () => {
    expect(
      extractTitleName("Pinelake Hash (Saturdays) • - Murphey Candler Park Pool"),
    ).toBe("Murphey Candler Park Pool");
  });
});

describe("extractEventFields — time text must not leak into location (#2518)", () => {
  it("keeps the real venue when a Start: label holds a bare-hour 'out' instruction", () => {
    // soco-h3 11/21: stored `Meet at 7pm, out` as location (bare hour, no colon,
    // escaped the old time strip). Real venue is on the Where: line.
    const fields = extractEventFields(
      "Start: Meet at 7pm, out<br>Where: Leila Mason Park, Stone Mountain GA",
    );
    expect(fields.location).toBe("Leila Mason Park, Stone Mountain GA");
    expect(fields.location).not.toContain("7pm");
  });

  it("promotes a bare-hour 'out' instruction to startTime when no time set yet", () => {
    const fields = extractEventFields("Start: Meet at 7pm, out");
    expect(fields.startTime).toBe("19:00");
    expect(fields.location).toBeUndefined();
  });

  it("drops '12:30 out at 1:00' from location, keeps the venue (SLUT 1/1)", () => {
    const fields = extractEventFields(
      "Meet: 12:30 out at 1:00<br>Where: Gotham Park 1996 Gotham Way NE, Atlanta, GA 30324",
    );
    expect(fields.location).toContain("Gotham Park");
    expect(fields.location).not.toContain("12:30");
    // "12:30" carries no meridiem → not guessed into startTime (blank beats wrong).
    expect(fields.startTime).toBeUndefined();
  });

  it("promotes a markdown time-only Start: value, never leaks '** 1:30 PM' (PH3 5/23)", () => {
    const fields = extractEventFields("Start: ** 1:30 PM<br>Where: El Ranchero, Marietta, GA");
    expect(fields.startTime).toBe("13:30");
    expect(fields.location).toBe("El Ranchero, Marietta, GA");
  });
});

describe("extractEventFields — colon-less IS/ARE dialect (#2495 Pinelake)", () => {
  it("extracts hares from 'HARE IS <name>' and venue from 'START IS <venue>'", () => {
    const fields = extractEventFields(
      "HARE IS BAAA<br>START IS Murphy Chandler Park Pool<br>COST IS $10<br>GATHER AT 1:30",
    );
    expect(fields.hares).toBe("BAAA");
    expect(fields.location).toBe("Murphy Chandler Park Pool");
  });

  it("still parses 'Hares are Foo and Bar'", () => {
    const fields = extractEventFields("Hares are Foo and Bar<br>Where: Piedmont Park");
    expect(fields.hares).toBe("Foo and Bar");
  });

  it("does not treat 'Hare out at 2:00' as a hare name", () => {
    const fields = extractEventFields("Where: Some Park<br>Hare out at 2:00");
    expect(fields.hares).toBeUndefined();
  });

  it("does not capture mid-sentence prose 'the Red Hare is celebrating…' as a hare (backfill regression)", () => {
    // The IS/ARE fallback is line-anchored: a Pinelake post body line
    // "The Red Hare is celebrating the closing of its Delk location…" must NOT
    // become haresText (caught in the Wayback backfill dry-run).
    const fields = extractEventFields(
      "Pinelake Saturday 3/30 Red Hare Run<br>The Red Hare is celebrating the closing of its Delk location with a band.",
    );
    expect(fields.hares).toBeUndefined();
  });

  it("does not capture prose 'the start is a mystery' as a location", () => {
    const fields = extractEventFields("Some trail info. The start is a mystery this week.");
    expect(fields.location).toBeUndefined();
  });
});

// Verbatim post-body lines from board.atlantahash.com SLUT topics t=665 / t=706
// / t=560 (fetched 2026-11-05).
describe("extractEventFields — SLUT label dialects (#2505, #2509)", () => {
  it("extracts hares from the dash label 'Hares - …'", () => {
    const fields = extractEventFields(
      "SLUT. Feb 5.<br>Hares - the lovely Dr Crotch Rot and Sani<br>Gather at 7,PM , bring flashlight",
    );
    expect(fields.hares).toBe("the lovely Dr Crotch Rot and Sani");
  });

  it("does not treat a hyphenated 'Hare-raising' word as a hare label", () => {
    const fields = extractEventFields("Hare-raising trail this week!<br>Where: Some Park");
    expect(fields.hares).toBeUndefined();
  });

  it("reads the combined 'Start/End:' location label", () => {
    const nextLine = extractEventFields("Start/End:<br>415 Tamarron Parkway<br>Parking is available.");
    expect(nextLine.location).toBe("415 Tamarron Parkway");
    const sameLine = extractEventFields("Start/End: 415 Tamarron Parkway<br>Parking is available.");
    expect(sameLine.location).toBe("415 Tamarron Parkway");
  });

  it("does not take a following 'Label:' line as a bare label's value", () => {
    const fields = extractEventFields("Where:<br>Hares: Foo and Bar<br>Bring a flashlight");
    expect(fields.location).toBeUndefined();
    expect(fields.hares).toBe("Foo and Bar");
  });

  it("reads 'Details: Start is <venue>'", () => {
    const fields = extractEventFields(
      "Bring it to share!<br>Details: Start is 4736 Westhampton Dr, Tucker, GA 30084 <br>A dessert to share",
    );
    expect(fields.location).toBe("4736 Westhampton Dr, Tucker, GA 30084");
  });
});

describe("extractEventFields — phpBB edit-notice must not leak into startTime (#2054 soco 6/19)", () => {
  it("ignores 'Last edited by … 3:48 am, edited 1 time in total'", () => {
    const fields = extractEventFields(
      "Hares: Arf Arf and Pee Blossom of Power<br>" +
        "Where: 2059 Lavista Rd NE, Atlanta, GA 30329<br>" +
        "Last edited by HMATBITWArfArf on Fri Jun 19, 2026 3:48 am, edited 1 time in total.",
    );
    expect(fields.startTime).toBeUndefined();
    expect(fields.location).toBe("2059 Lavista Rd NE, Atlanta, GA 30329");
  });
});

describe("stripPhpBbBanners — edit-notice lines (#2054)", () => {
  it("strips a 'Last edited by … edited N time in total' line", () => {
    const text = "Real content\nLast edited by ArfArf on Fri Jun 19, 2026 3:48 am, edited 1 time in total.";
    expect(stripPhpBbBanners(text)).toBe("Real content");
  });

  it("preserves prose that merely contains the word 'edited'", () => {
    const text = "This trail was edited to add more shiggy";
    expect(stripPhpBbBanners(text)).toBe(text);
  });
});

// ── AtlantaHashBoardAdapter.fetch ──

describe("AtlantaHashBoardAdapter", () => {
  beforeEach(() => {
    mockSafeFetch.mockReset();
  });

  it("has correct type", () => {
    const adapter = new AtlantaHashBoardAdapter();
    expect(adapter.type).toBe("HTML_SCRAPER");
  });

  it("fetches and parses events from multiple forums", async () => {
    // Recent (relative-to-now) post dates so the 90-day window filter doesn't
    // age the fixtures out — see buildRecentAtomFeed.
    mockSafeFetch.mockResolvedValue(mockResponse({
      ok: true,
      text: () => Promise.resolve(buildRecentAtomFeed()),
    }));

    const adapter = new AtlantaHashBoardAdapter();
    const source = {
      id: "test-source",
      url: "https://board.atlantahash.com",
      config: {
        forums: {
          "2": { kennelTag: "ah4", hashDay: "Saturday" },
          "8": { kennelTag: "mlh4", hashDay: "Monday" },
        },
      },
    } as never;

    const result = await adapter.fetch(source, { days: 90 });

    // Should have made 2 safeFetch calls (one per forum)
    expect(mockSafeFetch).toHaveBeenCalledTimes(2);
    expect(mockSafeFetch).toHaveBeenCalledWith(
      expect.stringContaining("/app.php/feed/forum/2"),
      expect.any(Object),
    );
    expect(mockSafeFetch).toHaveBeenCalledWith(
      expect.stringContaining("/app.php/feed/forum/8"),
      expect.any(Object),
    );

    // Reply entry should be skipped (1 reply per forum × 2 forums = 2)
    expect(result.diagnosticContext?.skippedReplies).toBe(2);
    // Each forum has 2 non-reply entries; events within date window should be parsed
    expect(result.events.length).toBeGreaterThan(0);
    // Attribution check — every event must carry the kennelTag from its forum config
    const tags = new Set(result.events.flatMap((e) => e.kennelTags));
    expect(tags.has("ah4") || tags.has("mlh4")).toBe(true);
    expect(tags.has(undefined as unknown as string)).toBe(false);
  });

  it("handles fetch errors gracefully", async () => {
    mockSafeFetch.mockResolvedValue(mockResponse({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
    }));

    const adapter = new AtlantaHashBoardAdapter();
    const source = {
      id: "test-source",
      url: "https://board.atlantahash.com",
      config: {
        forums: {
          "2": { kennelTag: "ah4", hashDay: "Saturday" },
        },
      },
    } as never;

    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errorDetails?.fetch).toBeDefined();
  });

  it("rejects invalid config", async () => {
    const adapter = new AtlantaHashBoardAdapter();
    const source = {
      id: "test-source",
      url: "https://board.atlantahash.com",
      config: null,
    } as never;

    await expect(adapter.fetch(source)).rejects.toThrow("source.config is null");
  });

  // Per-source proxy egress — board.atlantahash.com is behind OVH anti-DDoS that
  // blocks datacenter AND the home residential range, so it needs the VPN egress
  // (#2054). The adapter forwards config.egress + config.useResidentialProxy RAW;
  // safeFetch owns precedence + the legacy-alias resolution (covered in
  // safe-fetch.test.ts). Here we only assert the adapter plumbs both through.
  it.each([
    { config: {}, egress: undefined, proxy: undefined, label: "no proxy config" },
    { config: { useResidentialProxy: true }, egress: undefined, proxy: true, label: "useResidentialProxy:true forwarded raw" },
    { config: { useResidentialProxy: false }, egress: undefined, proxy: false, label: "useResidentialProxy:false forwarded raw" },
    { config: { egress: "residential" }, egress: "residential", proxy: undefined, label: 'egress:"residential"' },
    { config: { egress: "vpn" }, egress: "vpn", proxy: undefined, label: 'egress:"vpn"' },
    { config: { egress: "vpn", useResidentialProxy: true }, egress: "vpn", proxy: true, label: "both forwarded raw" },
  ])("forwards proxy config to safeFetch: $label", async ({ config: extra, egress, proxy }) => {
    mockSafeFetch.mockResolvedValue(mockResponse({
      ok: true,
      text: () => Promise.resolve(SAMPLE_ATOM_FEED),
    }));

    const adapter = new AtlantaHashBoardAdapter();
    const source = {
      id: "test-source",
      url: "https://board.atlantahash.com",
      config: { forums: { "2": { kennelTag: "ah4", hashDay: "Saturday" } }, ...extra },
    } as never;

    await adapter.fetch(source);

    expect(mockSafeFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ egress, useResidentialProxy: proxy }),
    );
  });

  describe("fallbackEgress", () => {
    const source = (extra: Record<string, unknown>) =>
      ({
        id: "test-source",
        url: "https://board.atlantahash.com",
        config: { forums: { "2": { kennelTag: "ah4", hashDay: "Saturday" } }, ...extra },
      }) as never;

    it("retries a failed feed through the fallback egress and records which egress served it", async () => {
      mockSafeFetch
        .mockRejectedValueOnce(new Error("residential proxy error (502)"))
        .mockResolvedValueOnce(mockResponse({ ok: true, text: () => Promise.resolve(SAMPLE_ATOM_FEED) }));

      const result = await new AtlantaHashBoardAdapter().fetch(
        source({ egress: "residential", fallbackEgress: "vpn" }),
      );

      expect(result.errors).toEqual([]);
      expect(mockSafeFetch).toHaveBeenNthCalledWith(1, expect.any(String), expect.objectContaining({ egress: "residential" }));
      expect(mockSafeFetch).toHaveBeenNthCalledWith(2, expect.any(String), expect.objectContaining({ egress: "vpn" }));
      expect(result.diagnosticContext?.egressUsed).toEqual({ vpn: 1 });
    });

    it("reports the primary failure when the fallback also fails", async () => {
      mockSafeFetch.mockRejectedValue(new Error("vpn proxy error (502)"));
      const result = await new AtlantaHashBoardAdapter().fetch(
        source({ egress: "residential", fallbackEgress: "vpn" }),
      );
      expect(mockSafeFetch).toHaveBeenCalledTimes(2);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(/Forum 2 \(ah4\): Fetch failed/);
    });

    it("does not retry without a fallback, or when the primary succeeds", async () => {
      mockSafeFetch.mockRejectedValueOnce(new Error("boom"));
      await new AtlantaHashBoardAdapter().fetch(source({ egress: "vpn" }));
      expect(mockSafeFetch).toHaveBeenCalledTimes(1);

      mockSafeFetch.mockReset();
      mockSafeFetch.mockResolvedValue(mockResponse({ ok: true, text: () => Promise.resolve(SAMPLE_ATOM_FEED) }));
      const ok = await new AtlantaHashBoardAdapter().fetch(source({ egress: "residential", fallbackEgress: "vpn" }));
      expect(mockSafeFetch).toHaveBeenCalledTimes(1);
      expect(ok.diagnosticContext?.egressUsed).toEqual({ residential: 1 });
    });

    it("rejects an invalid fallbackEgress value", async () => {
      await expect(
        new AtlantaHashBoardAdapter().fetch(source({ fallbackEgress: "carrier" })),
      ).rejects.toThrow(/config\.fallbackEgress must be/);
    });
  });

  it("rejects an invalid egress value", async () => {
    const adapter = new AtlantaHashBoardAdapter();
    const source = {
      id: "test-source",
      url: "https://board.atlantahash.com",
      config: { forums: { "2": { kennelTag: "ah4", hashDay: "Saturday" } }, egress: "carrier" },
    } as never;

    await expect(adapter.fetch(source)).rejects.toThrow(/config\.egress must be/);
  });
});

describe("extractEventDate — year-less dates and holidays (#3147, #3148)", () => {
  it("keeps a March date in March's year when the post is read in May (#3147)", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • AH4 Sat. Mar. 28 Mason Mill Dog Park - Mystery Hare", "", "2026-05-22T10:00:00Z", "Saturday")).toBe("2026-03-28");
    expect(extractEventDate("Atlanta Hash (Saturdays) • Virgin Lay on the East Side (3/21)", "", "2026-05-22T10:00:00Z", "Saturday")).toBe("2026-03-21");
  });

  it("still rolls a January date into next year from a late-December post", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • New Year Trail 1/2", "", "2026-12-28T10:00:00Z", "Saturday")).toBe("2027-01-02");
  });

  it("keeps a written year even when it is far ahead", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Campout", "When: 9/18/27", "2026-12-01T10:00:00Z", "Saturday")).toBe("2027-09-18");
  });

  it("reads 'XXVII 1/2 Bandit Thanksgiving Morning!' as Thanksgiving, not Jan 2 (#3148)", () => {
    expect(extractEventDate(
      "Atlanta Hash (Saturdays) • XXVII 1/2 Bandit Thanksgiving Morning!",
      "Join us Thanksgiving morning for the 27th Annual Half Bandit!",
      "2026-11-23T23:03:35+00:00",
      "Saturday",
    )).toBe("2026-11-26");
  });

  it("a written date beats a Thanksgiving mention", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • FAT BOY(and girl) Trail 11/28", "stuffed yourself with Thanksgiving deliciousness", "2026-11-25T15:24:46Z", "Saturday")).toBe("2026-11-28");
  });
});

describe("extractTitleName — leading numeric date (#3435)", () => {
  it.each([
    ["Atlanta Hash (Saturdays) • 12/12/2026 - Mason Mill Dog Park - AH4 #2402", "Mason Mill Dog Park - AH4 #2402"],
    ["Atlanta Hash (Saturdays) • 10/17 Dr. B and C3 at Brownwood", "Dr. B and C3 at Brownwood"],
    ["Short Lazy Urban Thursday SLUT (Thursdays) • 6/19: Summer Solstice Pig Roast Trail", "Summer Solstice Pig Roast Trail"],
    ["Atlanta Hash (Saturdays) • Tainted Meat 9/19", "Tainted Meat 9/19"],
  ])("%s", (title, expected) => {
    expect(extractTitleName(title)).toBe(expected);
  });
});

describe("extractEventFields — clock with no AM/PM (#3436)", () => {
  it("reads 'Time: Gather at 1:30 Saturday' as 13:30", () => {
    const fields = extractEventFields("Time: Gather at 1:30 Saturday - Live hare out at 2:00 - Hounds out at 2:07");
    expect(fields.startTime).toBe("13:30");
  });

  it("leaves an evening-or-morning hour blank", () => {
    expect(extractEventFields("Time: Meet at 7:00, out at 7:30").startTime).toBeUndefined();
  });

  it("a written meridiem still wins", () => {
    expect(extractEventFields("Time: Gather 1:30 Hounds out at 2:00 PM").startTime).toBe("14:00");
  });
});

describe("AtlantaHashBoardAdapter — dateless non-trail topics (#3279)", () => {
  beforeEach(() => mockSafeFetch.mockReset());

  it("reports a trail post whose post date can't be read, instead of dating it NaN", async () => {
    const feed = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><entry>
    <title type="html"><![CDATA[Atlanta Hash (Saturdays) • Dawgy Style at Mason Mill Park]]></title>
    <published>not a date</published>
    <author><name><![CDATA[Headnurse]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1"/>
    <category term="Atlanta Hash (Saturdays)" label="Atlanta Hash (Saturdays)"/>
    <content type="html"><![CDATA[Start: Mason Mill Park<br>Time: Gather at 1:30 Hare out at 2:00 ish]]></content>
  </entry></feed>`;
    mockSafeFetch.mockResolvedValue(mockResponse({ ok: true, text: () => Promise.resolve(feed) }));
    const source = { id: "s", url: "https://board.atlantahash.com", config: { forums: { "2": { kennelTag: "ah4", hashDay: "Saturday" } } } } as never;

    const result = await new AtlantaHashBoardAdapter().fetch(source, { days: 90 });

    expect(result.events).toEqual([]);
    expect(result.errorDetails?.parse?.length).toBe(1);
  });

  it("skips a charity appeal but keeps a dateless trail post", async () => {
    const entry = (title: string, body: string) => `<entry>
    <title type="html"><![CDATA[Atlanta Hash (Saturdays) • ${title}]]></title>
    <published>${isoDaysAgo(3)}</published>
    <author><name><![CDATA[Headnurse]]></name></author>
    <link href="https://board.atlantahash.com/viewtopic.php?p=1"/>
    <category term="Atlanta Hash (Saturdays)" label="Atlanta Hash (Saturdays)"/>
    <content type="html"><![CDATA[${body}]]></content>
  </entry>`;
    const feed = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">
  ${entry("Nicholas House", "It is Christmas time again and the hashes/Hashers are again being asked to donate to Nicholas House in east Atlanta.")}
  ${entry("Dawgy Style at Mason Mill Park", "Start: Mason Mill Park 1400 McConnell Dr. Decatur<br>Time: Gather at 1:30 Hare out at 2:00 ish")}
</feed>`;
    mockSafeFetch.mockResolvedValue(mockResponse({ ok: true, text: () => Promise.resolve(feed) }));
    const source = { id: "s", url: "https://board.atlantahash.com", config: { forums: { "2": { kennelTag: "ah4", hashDay: "Saturday" } } } } as never;

    const result = await new AtlantaHashBoardAdapter().fetch(source, { days: 90 });

    expect(result.events.map((e) => e.title)).toEqual(["Dawgy Style at Mason Mill Park"]);
    expect(result.events[0].startTime).toBe("13:30");
    expect(result.diagnosticContext?.skippedNonTrail).toBe(1);
  });
});

describe("extractEventDate — review follow-ups", () => {
  it("a Thanksgiving recap posted the day after stays on that Thanksgiving", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Half Bandit Thanksgiving pics", "", "2026-11-27T15:00:00Z", "Saturday")).toBe("2026-11-26");
  });

  it("keeps a written two-digit year in day-month-year form", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Campout", "When: 18 Sep 27", "2026-12-01T10:00:00Z", "Saturday")).toBe("2027-09-18");
  });

  it("does not take a four-digit clock time for a written year", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Trail", "When: Sat. Mar. 28, gather 1930", "2026-05-22T10:00:00Z", "Saturday")).toBe("2026-03-28");
  });

  it("puts a weekday of Thanksgiving week on that day, not the Thursday", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Saturday after Thanksgiving Trail", "", "2026-11-20T10:00:00Z", "Saturday")).toBe("2026-11-28");
    expect(extractEventDate("Atlanta Hash (Saturdays) • Black Friday Thanksgiving Hash", "", "2026-11-20T10:00:00Z", "Saturday")).toBe("2026-11-27");
  });

  it("leaves a pre-Thanksgiving run to the hash day", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Pre-Thanksgiving Hash", "", "2026-11-18T10:00:00Z", "Saturday")).toBe("2026-11-21");
  });

  it("an early-December recap stays on that Thanksgiving; a late-December post means next year's", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Half Bandit Thanksgiving pics", "", "2026-12-03T15:00:00Z", "Saturday")).toBe("2026-11-26");
    expect(extractEventDate("Atlanta Hash (Saturdays) • Half Bandit Thanksgiving", "", "2026-12-31T15:00:00Z", "Saturday")).toBe("2027-11-25");
  });

  it("never rolls Feb 29 back into a year without one", () => {
    expect(extractEventDate("Atlanta Hash (Saturdays) • Leap Trail 2/29", "", "2027-08-01T12:00:00Z", "Saturday")).toBe("2028-02-29");
  });
});

/** AH4's post of 18 Dec 2026 (#3880), shortened. The feed ends every post with a "Statistics:" footer. */
const AH4_CHRISTMAS_POST =
  'Come all ye Merry People to celebrate with AH4 &amp; PH3 on 12/19!<br>Start is 2180 Irvindale Way at the corner of Ingersoll Rand Dr. in<br>Chamblee.<br>Cost is a mere $10 for your holiday enjoyment, beer stops and food.<br>Time to gather is the usual 1:30 Trail starts when the elves and Santa says they are ready.<br>See you there!<p>Statistics: Posted by <a href="https://board.atlantahash.com/memberlist.php?mode=viewprofile&amp;u=115">Headnurse</a> — Fri Dec 18, 2026 5:26 am</p><hr />';

describe("extractEventFields — cost and post body (#3880)", () => {
  it("stores the price and the whole post, without the forum's footer", () => {
    const fields = extractEventFields(AH4_CHRISTMAS_POST);
    expect(fields.cost).toBe("$10");
    expect(fields.description).toBe(
      [
        "Come all ye Merry People to celebrate with AH4 & PH3 on 12/19!",
        "Start is 2180 Irvindale Way at the corner of Ingersoll Rand Dr. in",
        "Chamblee.",
        "Cost is a mere $10 for your holiday enjoyment, beer stops and food.",
        "Time to gather is the usual 1:30 Trail starts when the elves and Santa says they are ready.",
        "See you there!",
      ].join("\n"),
    );
  });

  it("leaves the cost out when the post names no price", () => {
    const fields = extractEventFields("Start: Lost Druid Brewery<br>No hash cash, pay as you go.");
    expect(fields).not.toHaveProperty("cost");
    expect(fields.description).toBe("Start: Lost Druid Brewery\nNo hash cash, pay as you go.");
  });

  it("does not publish a phone number or an email address", () => {
    const phone = ["404", "555", "0100"].join("-");
    const email = ["hare", "example.com"].join("@");
    expect(extractEventFields(`Lost? Text ${phone} or write ${email}.<br>On-on!`).description).toBe(
      "Lost? Text [see post] or write [see post].\nOn-on!",
    );
  });

  it.each([
    ["Cost: $7.50 for beer", "$7.50"],
    ["Hash Cash: $10.00", "$10"],
    ["Rego is $1,000", "$1,000"],
    // another amount in the post is not the price when a line names it
    ["Bring a gift under $20.<br>Cost: $10", "$10"],
    ["Cost: None, just buy your own beers.<br>Hash cash will be $5 for snacks", "$5"],
    ["Shirts $15, hash cash $5", "$5"],
    ["Atlanta, GA 30331. $10 hash cash, meet at 12:30", "$10"],
    ["Bring: $1, headlamp, trail shoes", "$1"],
  ])("reads the price of %j as %j", (html, cost) => {
    expect(extractEventFields(html).cost).toBe(cost);
  });

  it("leaves a link alone when its address holds ten digits", () => {
    const link = "https://www.facebook.com/events/1234567890/";
    expect(extractEventFields(`RSVP: ${link} please`).description).toBe(`RSVP: ${link} please`);
  });

  it("cuts a very long post, never through the middle of an emoji", () => {
    expect(extractEventFields("On on! ".repeat(600)).description?.length).toBeLessThanOrEqual(2000);
    // Half an emoji can't be stored: Postgres refuses it in a jsonb value.
    expect(extractEventFields(`${"a".repeat(1999)}😀 tail`).description).toBe("a".repeat(1999));
  });

  it("has no description for a post with only a footer", () => {
    expect(extractEventFields("<p>Statistics: Posted by Sani — Tue Dec 29, 2026 7:30 pm</p>").description).toBeUndefined();
  });
});
