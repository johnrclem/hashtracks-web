import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import { crossingStreet, fixStaleYear, groupEventBlocks, pageBlocks, parseEh3EventBlock, parseDate, parseLineTime, yearFromWeekday } from "./eh3-edmonton";
import type { Source } from "@/generated/prisma/client";

const EH3_PAGE_HTML = `<p><span style="color: #ff0000;"><strong>EH3 Run # 1845 &#8211; Monday April 6 &#8211; Test Run</strong></span><br />
<strong>Hares</strong>: Spring Loaded and Soggy Bottom<br />
<strong>Location</strong>: Gold Bar School (<a href="https://maps.app.goo.gl/test">Map</a>)<br />
<strong>On on: </strong>Bud&#8217;s Lounge</p>
<p><span style="color: #ff0000;"><strong>EH3 Run # 1846 Monday April 13</strong></span><br />
<strong>Hares</strong>: More Dick Please</p>`;

/** eh3.org page 433 (SNASH), 7 Dec 2026: every field in its own <p>. */
const SNASH_PAGE_HTML = `<p><span style="color: #252525; font-size: 2.5em; font-weight: bold;">SNOWSHOE-HIKE SNASH </span></p>
<p>1.5-2 hours of snowshoeing, ice-cleating or hiking  on mostly single track trails, the same ones on which we mountain bike. Join EH3 Bash and Snash Group on Facebook for more  info.  </p>
<p>Snash#292 &#8211;  East Whitemud Park</p>
<p>Tuesday, Dec 1, 2026  6:30pm</p>
<p>Location: East Whitemud Park near Snow Valley Ski Hill  &#8211; first parking lot on left side of Rainbow Valley Rd </p>
<p>ONON: The Bend 14743-40 Ave</p>
<p>NOTES: Bring Lights, Snowshoes, Ice Cleats, Hiking Boots, Poles</p>
<p>&nbsp;</p>
<p>&nbsp;</p>`;

/** eh3.org page 431 (BASH), 7 Dec 2026 (intro trimmed). */
const BASH_PAGE_HTML = `<p><strong>Eagles</strong>: 1 1/2 to 2 hours of mountain bike riding. <br /><strong>Falcons</strong>.:1 1/2 to 2 hours of wide track.</p>
<p>BASH#881- Millwoods Trails</p>
<p>Tues, Oct 13 2026 6:30pm</p>
<p>LOCATION: 35Ave &amp; 36 St</p>
<p>ONON: O2’s 6550 &#8211; 28 Ave</p>
<p>NOTES:  No Helmet, No Ride, BRING LIGHTS</p>
<p><span style="font-size: 0.9rem;"> </span></p>
<p>&nbsp;</p>`;

/** eh3.org page 439 (RASH), 7 Dec 2026: the run is in nested <div>s (intro and contacts trimmed). */
const RASH_PAGE_HTML = `<p>Welcome to the RASH. We ride on Sundays at 1 pm.</p>
<div class="x11i5rnm">
<div dir="auto">
<div class="x11i5rnm">
<div dir="auto"> </div>
<div dir="auto">
<div dir="auto">
<div dir="auto"><span style="color: #ff0000;"><strong>RASH #89 – The Un-named Cyclist Ride</strong></span></div>
<div dir="auto"><span style="color: #000000;"><strong>Sunday, May 4, 2025, 11 am</strong></span></div>
<div dir="auto"><strong>Hare</strong>: “Just” Allan</div>
<div dir="auto">
<div dir="auto"><strong>Start</strong>: Strathcona Olympiette Center &#8211; 52029 Range Rd 224, Strathcona County<br /><strong>On-On</strong>: 70 Acre Brew Co, 310, 6000 Buckingham Dr. Sherwood Park<br /><strong>Notes</strong>: 1) Wear a helmet 2) and … have fun!</div>
<div dir="auto"> </div>
</div>
</div>
</div>
</div>
Please reach out if you’re interested in setting a ride.</div>
</div>
<p><strong>Inclement Weather Note</strong>: RASH will always meet at the time and location posted.<br />Waiver: By attending this fun ride, participants accept all risks.</p>`;

vi.mock("../safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

// ── Unit tests for parseDate ──

describe("parseDate", () => {
  it("parses 'Monday April 6'", () => {
    const result = parseDate("Monday April 6");
    expect(result).toMatch(/^\d{4}-04-06$/);
  });

  it("parses 'Saturday Oct 31'", () => {
    const result = parseDate("Saturday Oct 31");
    expect(result).toMatch(/^\d{4}-10-31$/);
  });

  it("parses 'Sunday, March 22, 2026, at 2 PM'", () => {
    expect(parseDate("Sunday, March 22, 2026, at 2 PM")).toBe("2026-03-22");
  });

  it("parses 'Friday April 3, 2026, 7pm'", () => {
    expect(parseDate("Friday April 3, 2026, 7pm")).toBe("2026-04-03");
  });

  it("parses 'Tuesday, Nov 25, 2025, 6:30pm'", () => {
    expect(parseDate("Tuesday, Nov 25, 2025, 6:30pm")).toBe("2025-11-25");
  });

  it("parses 'Tues, March 31, 2026 6:30pm.'", () => {
    expect(parseDate("Tues, March 31, 2026 6:30pm.")).toBe("2026-03-31");
  });

  it("parses 'Friday, March 13, 2026'", () => {
    expect(parseDate("Friday, March 13, 2026")).toBe("2026-03-13");
  });

  it("parses 'Sunday, May 4, 2025, 11 am'", () => {
    expect(parseDate("Sunday, May 4, 2025, 11 am")).toBe("2025-05-04");
  });

  it("returns null for empty string", () => {
    expect(parseDate("")).toBeNull();
  });

  it("returns null for non-date text", () => {
    expect(parseDate("Some random text")).toBeNull();
  });
});

// ── Unit tests for parseEh3EventBlock ──

describe("parseEh3EventBlock", () => {
  describe("EH3 (eh3-ab)", () => {
    it("parses standard header with title", () => {
      const lines = [
        "EH3 Run # 1845 \u2013 Monday April 6 \u2013 I've got 6, you've got 9",
        "Hares: Spring Loaded and Soggy Bottom",
        "Hash Hold: Cherry Poppins",
        "Location: Gold Bar Elementary School 10524 46 St NW",
        "On on: Bud's Lounge 5804 Terrace Rd NW",
        "Note from hares: Someone say bunny ears?!",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(1845);
      expect(result!.title).toBe("I've got 6, you've got 9");
      expect(result!.date).toMatch(/^\d{4}-04-06$/);
      expect(result!.hares).toBe("Spring Loaded and Soggy Bottom");
      expect(result!.location).toBe("Gold Bar Elementary School 10524 46 St NW");
      expect(result!.startTime).toBe("18:30"); // Monday = summer
      expect(result!.onAfter).toBe("Bud's Lounge 5804 Terrace Rd NW");
      expect(result!.description).not.toContain("Bud's Lounge");
      expect(result!.description).toContain("Hash Hold: Cherry Poppins");
    });

    it("folds a Scribe credit into the description (#1046)", () => {
      // Mirrors live EH3 Run #1857 (verified 2026-06-22).
      const lines = [
        "EH3 Run # 1857 Monday Jun 29 – 1st Whack Off Memorial Run",
        "Hares: Free Woody, Gobble Me and PissUp",
        "Scribe: Rearendee",
        "Location: Old Alberta Museum parking lot – 12845 102 Ave NW",
        "On On: Rosario's 11715 108Ave Nw",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      // Scribe is not a hare and not a typed column — it folds into description.
      expect(result!.hares).toBe("Free Woody, Gobble Me and PissUp");
      expect(result!.description).toContain("Scribe: Rearendee");
      expect(result!.onAfter).toBe("Rosario's 11715 108Ave Nw");
    });

    it("emits 'EH3 Run #NNNN' title for untitled numbered runs (#1044)", () => {
      const lines = [
        "EH3 Run # 1847 Monday April 20",
        "Hares: Very Saggy Testicles and Inky Dinky",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(1847);
      expect(result!.title).toBe("EH3 Run #1847");
      expect(result!.hares).toBe("Very Saggy Testicles and Inky Dinky");
    });

    it("uses 14:00 start time for Saturday runs", () => {
      const lines = [
        "EH3 Run # 1871 Saturday Oct 3 \u2013 First Saturday Run",
        "Hares: Gobble Me and Free Woody",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.startTime).toBe("14:00");
    });

    it("parses variant with # and no space", () => {
      const lines = [
        "EH3 Run #1854 \u2013 Monday June 8 \u2013 D-Day Run",
        "Hare: Big Rubber",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(1854);
      expect(result!.title).toBe("D-Day Run");
      expect(result!.hares).toBe("Big Rubber");
    });

    it("parses 'EH Run' (abbreviated prefix)", () => {
      const lines = [
        "EH Run #1882 Saturday Dec 19 \u2013 Christmas Hash/White Elephant",
        "Hares: Big Rubber",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(1882);
      expect(result!.startTime).toBe("14:00");
    });

    it("extracts Google Maps URL from location line", () => {
      const lines = [
        "EH3 Run # 1845 \u2013 Monday April 6 \u2013 Test Run",
        "Location: Gold Bar School (https://maps.app.goo.gl/75xjKmVABnt42zin6)",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result!.locationUrl).toBe("https://maps.app.goo.gl/75xjKmVABnt42zin6");
    });

    it("strips trailing '(URL)' from location text (#464)", () => {
      const lines = [
        "EH3 Run # 1845 \u2013 Monday April 6 \u2013 Test Run",
        "Location: Gold Bar Elementary School 10524 46 St NW (https://maps.app.goo.gl/75xjKmVABnt42zin6)",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result!.location).toBe("Gold Bar Elementary School 10524 46 St NW");
      expect(result!.locationUrl).toBe("https://maps.app.goo.gl/75xjKmVABnt42zin6");
    });
  });

  describe("links and the on-after venue", () => {
    const HEADER = "EH3 Run #1882 Saturday Dec 19 at 2pm – Christmas Hash";
    const parse = (...lines: string[]) => parseEh3EventBlock([HEADER, ...lines], "eh3-ab", "18:30")!;
    const MAP = "https://maps.app.goo.gl/L33wav6eoE3Chtjo8?g_st=ic";

    it.each([
      [`Ritchie Community Hall, 7727 98 st ${MAP}`, "Ritchie Community Hall, 7727 98 st"],
      [`Gold Bar School (${MAP})`, "Gold Bar School"],
      [`Gold Bar School (${MAP}) south lot`, "Gold Bar School south lot"],
      [MAP, undefined],
    ])("takes the link out of the location %j", (text, location) => {
      const run = parse(`Location: ${text}`);
      expect(run.location).toBe(location);
      expect(run.locationUrl).toBe(MAP);
    });

    it.each([
      ["Budd’s, 5804 Terrace Road.", "Budd’s, 5804 Terrace Road.", null],
      [`AC Pub, 1919 – 105 St NW, ${MAP}`, "AC Pub, 1919 – 105 St NW", `On On map: ${MAP}`],
      [`AC Pub 1919 105 Street NW – (${MAP})`, "AC Pub 1919 105 Street NW", `On On map: ${MAP}`],
      [`JR Pub & Grill 4003 106 St (${MAP}) all food 10% off`, "JR Pub & Grill 4003 106 St", `On On map: ${MAP} | On On: all food 10% off`],
      ["TBD", null, null],
      ["", null, null],
    ])("reads the On On line %j", (text, onAfter, description) => {
      expect(parse(`On On: ${text}`)).toMatchObject({ onAfter, description });
    });

    it("takes the venue from the first sentence of a long On On note and keeps the note (#1882)", () => {
      const note = "Ritchie Hall. This is a BYOB and BYO SNACKS so bring your own drinks of whatever description and perhaps a snack if you want. The HASHMAS party will follow right after, so come for both!";
      expect(parse(`On On: ${note}`)).toMatchObject({ onAfter: "Ritchie Hall", description: `On On: ${note}` });
      expect(parse(`On On: St. Albert ${"and more ".repeat(20)}`).onAfter).toBeNull();
    });

    it("leaves the on-after alone when the page has no On On line", () => {
      expect(parse("Hares: Big Rubber").onAfter).toBeUndefined();
    });
  });

  describe("OSH3 (osh3-ab)", () => {
    it("parses header + date on next line", () => {
      const lines = [
        "OSH3 #1061 \u2013 Spring Fling",
        "Sunday, March 22, 2026, at 2 PM",
        "Hares: Somebody",
        "Location: Whyte Ave",
      ];
      const result = parseEh3EventBlock(lines, "osh3-ab", "14:00");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(1061);
      expect(result!.title).toBe("Spring Fling");
      expect(result!.date).toBe("2026-03-22");
      expect(result!.hares).toBe("Somebody");
      expect(result!.startTime).toBe("14:00");
    });

    it("extracts location from the 'Address:' label (#1899)", () => {
      // The live OSH3 page (425) labels the meeting point "Address : 437
      // Butchart Drive" (note the space before the colon) — run #1061.
      const lines = [
        "OSH3 #1061 – Frenchie's Annual Cheap Champagne Birthday Run",
        "Sunday, March 22, 2026, at 2 PM",
        "Hostess: Passion Pit",
        "Address : 437 Butchart Drive",
        "Hares: Smurf and the Smurphettes",
      ];
      const result = parseEh3EventBlock(lines, "osh3-ab", "14:00");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(1061);
      expect(result!.location).toBe("437 Butchart Drive");
      expect(result!.hares).toBe("Smurf and the Smurphettes");
    });

    it("keeps the first Hares line over a later one absorbed from the text after the run", () => {
      const lines = [
        "OSH3 #1061 – Frenchie's Annual Cheap Champagne Birthday Run",
        "Sunday, March 22, 2026, at 2 PM",
        "Hares: Smurf and the Smurphettes",
        "Hostess: Passion Pit",
        "Hares: Volunteers for next month",
      ];
      expect(parseEh3EventBlock(lines, "osh3-ab", "14:00")?.hares).toBe("Smurf and the Smurphettes");
    });
  });

  describe("EFMH3 (efmh3)", () => {
    it("parses date-first header", () => {
      const lines = [
        "Friday April 3, 2026, 7pm: Full Moon Run 352",
        "Hares: Moonshine and Starstruck",
      ];
      const result = parseEh3EventBlock(lines, "efmh3", "19:00");
      expect(result).not.toBeNull();
      expect(result!.date).toBe("2026-04-03");
      expect(result!.runNumber).toBe(352);
      expect(result!.title).toBe("Full Moon Run 352");
      expect(result!.hares).toBe("Moonshine and Starstruck");
    });
  });

  describe("EFMH3 live page 429 (15 Dec 2026)", () => {
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z") });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const run = (header: string, hares = "whover steps up") =>
      parseEh3EventBlock([header, `Hares: ${hares}`, "Location: TBD", "On-On: TBD"], "efmh3", "19:00");

    it("splits the header after the time, not inside it (#3487)", () => {
      expect(run("Friday Nov 27, 2026, 7:00pm: Full Moon Run 353")).toMatchObject({
        date: "2026-11-27",
        startTime: "19:00",
        runNumber: 353,
        title: "Full Moon Run 353",
      });
      expect(run("Thursday Aug 27, 2026, 8:30pm: Eclipse Run #22 & Full Moon Run 352")).toMatchObject({
        startTime: "20:30",
        runNumber: 352,
        title: "Eclipse Run #22 & Full Moon Run 352",
      });
    });

    it("moves a stale year on when the weekday says so (#3488)", () => {
      expect(run("Friday Jan 22, 2026, 7:00pm: Full Moon Run 354")?.date).toBe("2027-01-22");
    });

    it("clears the hare-wanted placeholder but keeps real hares (#3490)", () => {
      const header = "Friday Nov 27, 2026, 7:00pm: Full Moon Run 353";
      expect(run(header)?.hares).toBeNull();
      expect(run(header, "Dr Diddle and Mammary Lapse")?.hares).toBe("Dr Diddle and Mammary Lapse");
    });

    it("ignores the 'No Full Moon Run' line", () => {
      expect(run("No Full Moon Run on Friday Dec 25, 2026")).toBeNull();
    });

    it("leaves a plain weekday slip alone", () => {
      const now = new Date("2026-12-15T12:00:00Z");
      // 1 Jan 2027 is a Friday; "Saturday" also fits 2028, but the run is still ahead.
      expect(fixStaleYear("2027-01-01", "Saturday", now)).toBe("2027-01-01");
      expect(fixStaleYear("2026-11-27", "Friday", now)).toBe("2026-11-27");
      expect(fixStaleYear("2026-01-22", "Monday", now)).toBe("2026-01-22");
    });
  });

  describe("BASH (bash-eh3)", () => {
    it("parses Bash header + date on next line", () => {
      const lines = [
        "Bash#857 \u2013 Bike Night",
        "Tuesday, Nov 25, 2025, 6:30pm",
        "Hares: Wheel Deal",
      ];
      const result = parseEh3EventBlock(lines, "bash-eh3", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(857);
      expect(result!.title).toBe("Bike Night");
      expect(result!.date).toBe("2025-11-25");
    });
  });

  describe("SNASH (snash-eh3)", () => {
    it("parses SNASH header + date on next line", () => {
      const lines = [
        "SNASH #285 \u2013 Snow Day",
        "Tues, March 31, 2026 6:30pm.",
        "Hares: Frosty",
      ];
      const result = parseEh3EventBlock(lines, "snash-eh3", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(285);
      expect(result!.title).toBe("Snow Day");
      expect(result!.date).toBe("2026-03-31");
    });
  });

  describe("DivaH3 (divah3-eh3)", () => {
    it("parses date-first header without run number", () => {
      const lines = [
        "Friday, March 13, 2026 \u2013 Bad Luck Hash",
        "Hares: Lucky Diva",
        "Location: Downtown",
      ];
      const result = parseEh3EventBlock(lines, "divah3-eh3", "19:00");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBeUndefined();
      expect(result!.title).toBe("Bad Luck Hash");
      expect(result!.date).toBe("2026-03-13");
      expect(result!.hares).toBe("Lucky Diva");
    });

    it("extracts hares from the 'Hostess and hare:' label (#1178)", () => {
      // The live DivaH3 page (437) labels the hare row "Hostess and hare: …"
      // rather than "Hare(s):" — verbatim from www.eh3.org/divah3/ run on
      // Friday March 13, 2026. Without the hostess label the hare was dropped.
      const lines = [
        "Friday, March 13, 2026 – Divas jump into Spring a bit early",
        "Location: 437 Butchart drive",
        "Hostess and hare: Passion Pit",
        "Time: Gather 6:30 pm. Stroll 7 pm. Run like a March hare if you wish.",
      ];
      const result = parseEh3EventBlock(lines, "divah3-eh3", "19:00");
      expect(result).not.toBeNull();
      expect(result!.title).toBe("Divas jump into Spring a bit early");
      expect(result!.date).toBe("2026-03-13");
      expect(result!.hares).toBe("Passion Pit");
    });
  });

  describe("RASH (rash-eh3)", () => {
    it("parses RASH header + date on next line", () => {
      const lines = [
        "RASH #89 \u2013 Spring Ride",
        "Sunday, May 4, 2025, 11 am",
        "Hares: Roadkill",
        "Start: River Valley Parking Lot",
      ];
      const result = parseEh3EventBlock(lines, "rash-eh3", "13:00");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBe(89);
      expect(result!.title).toBe("Spring Ride");
      expect(result!.date).toBe("2025-05-04");
      expect(result!.location).toBe("River Valley Parking Lot");
    });
  });

  describe("EH3 special events without run number (#1045)", () => {
    it("parses 'AGPU' header with caps day-of-week", () => {
      const lines = ["AGPU (Annual General Piss Up)  SATURDAY AUGUST 29"];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBeUndefined();
      expect(result!.title).toBe("AGPU (Annual General Piss Up)");
      expect(result!.date).toMatch(/^\d{4}-08-29$/);
    });

    it("parses 'Special Event' header with date range", () => {
      const lines = [
        "Special Event: Hash in Grande Cache – May 22-24 – detrails to come",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBeUndefined();
      expect(result!.title).toBe("Special Event: Hash in Grande Cache");
      expect(result!.date).toMatch(/^\d{4}-05-22$/);
    });

    it("returns null when no date is parseable", () => {
      const lines = ["Random unrelated paragraph with no date or run header"];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).toBeNull();
    });

    it("returns null for vague intro prose (no certain day)", () => {
      const lines = [
        "Unless otherwise posted, runs from April through September are held Mondays at 6:30 pm and runs from October through March are held Saturdays at 2:00 pm.",
      ];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).toBeNull();
    });

    it("returns event with undefined title when date is at start of header (no prefix)", () => {
      const lines = ["SATURDAY AUGUST 29 – Special Event"];
      const result = parseEh3EventBlock(lines, "eh3-ab", "18:30");
      expect(result).not.toBeNull();
      expect(result!.runNumber).toBeUndefined();
      expect(result!.title).toBeUndefined();
      expect(result!.date).toMatch(/^\d{4}-08-29$/);
    });

    it("returns null for incidental dated prose without a special-event marker", () => {
      // A stray sentence with a certain date but no "Special Event:" prefix
      // or ALL-CAPS day-of-week must not be ingested as a phantom event.
      expect(parseEh3EventBlock(["Updated April 2, 2026"], "eh3-ab", "18:30")).toBeNull();
      expect(parseEh3EventBlock(
        ["Email the hares by April 15 to claim a date."],
        "eh3-ab",
        "18:30",
      )).toBeNull();
    });
  });
});

describe("parseLineTime", () => {
  it.each([
    ["Tuesday, Dec 1, 2026  6:30pm", "18:30"],
    ["Sunday, May 4, 2025, 11 am", "11:00"],
    ["Sunday, March 22, 2026, at 2 PM", "14:00"],
    ["Tues, Oct 13 2026", undefined],
  ])("%s → %s", (line, expected) => {
    expect(parseLineTime(line)).toBe(expected);
  });
});

describe("pageBlocks + groupEventBlocks", () => {
  it("joins a SNASH run whose fields sit in separate <p>s, skipping the intro", () => {
    const groups = groupEventBlocks(pageBlocks(cheerio.load(SNASH_PAGE_HTML)), "snash-eh3");
    expect(groups).toEqual([[
      "Snash#292 – East Whitemud Park",
      "Tuesday, Dec 1, 2026 6:30pm",
      "Location: East Whitemud Park near Snow Valley Ski Hill – first parking lot on left side of Rainbow Valley Rd",
      "ONON: The Bend 14743-40 Ave",
      "NOTES: Bring Lights, Snowshoes, Ice Cleats, Hiking Boots, Poles",
    ]]);
  });

  it("reads RASH's <div> blocks, not only <p>s", () => {
    const groups = groupEventBlocks(pageBlocks(cheerio.load(RASH_PAGE_HTML)), "rash-eh3");
    expect(groups).toHaveLength(1);
    expect(groups[0].slice(0, 4)).toEqual([
      "RASH #89 – The Un-named Cyclist Ride",
      "Sunday, May 4, 2025, 11 am",
      "Hare: “Just” Allan",
      "Start: Strathcona Olympiette Center – 52029 Range Rd 224, Strathcona County",
    ]);
  });

  it("does not take a date from prose far below a header that has none", () => {
    const groups = groupEventBlocks(
      [["Snash#293 – TBA"], ["Location: TBA"], ["ONON: TBA"], ["NOTES: Bring lights"], ["Updated Jan 5, 2027 by the GM"]],
      "snash-eh3",
    );
    expect(parseEh3EventBlock(groups[0], "snash-eh3", "18:30")?.date).toBeUndefined();
  });

  it("keeps a run's own fields when a following paragraph repeats a label", () => {
    const groups = groupEventBlocks(
      [["BASH#881- Millwoods Trails"], ["Tues, Oct 13 2026 6:30pm"], ["LOCATION: 35Ave & 36 St"], ["Location: changes in winter, see Facebook"]],
      "bash-eh3",
    );
    expect(parseEh3EventBlock(groups[0], "bash-eh3", "18:30")?.location).toBe("35Ave & 36 St");
  });

  it("starts a new event at each header and caps what one event absorbs", () => {
    const blocks = [["SNASH #1 – A"], ["Tuesday, Dec 1, 2026"], ["SNASH #2 – B"], ...Array.from({ length: 20 }, (_, i) => [`line ${i}`])];
    const groups = groupEventBlocks(blocks, "snash-eh3");
    expect(groups.map((g) => g[0])).toEqual(["SNASH #1 – A", "SNASH #2 – B"]);
    expect(groups[0]).toEqual(["SNASH #1 – A", "Tuesday, Dec 1, 2026"]);
    expect(groups[1]).toHaveLength(12);
  });
});

// ── Integration test for full adapter ──

describe("Eh3EdmontonAdapter", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    const { safeFetch } = await import("../safe-fetch");
    vi.mocked(safeFetch).mockImplementation((url: string) => {
      const pageMatch = /pages\/(\d+)/.exec(url);
      const pageId = pageMatch ? Number.parseInt(pageMatch[1], 10) : 0;
      if (pageId === 423) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            content: { rendered: EH3_PAGE_HTML },
            modified: "2026-03-31T10:49:47",
          }),
        }) as never;
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          content: { rendered: "<p>No events</p>" },
          modified: "2026-03-01T00:00:00",
        }),
      }) as never;
    });
  });

  it("fetches and parses EH3 page 423 (live JSON fixture)", async () => {
    const { Eh3EdmontonAdapter } = await import("./eh3-edmonton");
    const adapter = new Eh3EdmontonAdapter();
    const source = {
      id: "test",
      url: "https://www.eh3.org/wp-json/wp/v2/pages/423",
      scrapeDays: 365,
    } as Source;

    const result = await adapter.fetch(source);

    expect(result.errors).toHaveLength(0);
    expect(result.events.length).toBeGreaterThanOrEqual(2);

    const firstEvent = result.events.find((e) => e.runNumber === 1845);
    expect(firstEvent).toBeDefined();
    expect(firstEvent!.kennelTags[0]).toBe("eh3-ab");
    expect(firstEvent!.title).toBe("Test Run");
    expect(firstEvent!.hares).toBe("Spring Loaded and Soggy Bottom");
    expect(firstEvent!.date).toMatch(/^\d{4}-04-06$/);
    expect(firstEvent!.startTime).toBe("18:30"); // Monday

    const secondEvent = result.events.find((e) => e.runNumber === 1846);
    expect(secondEvent).toBeDefined();
    expect(secondEvent!.hares).toBe("More Dick Please");
  });
});

describe("Eh3EdmontonAdapter: BASH, SNASH and RASH pages (#3242)", () => {
  const PAGES: Record<number, string> = { 431: BASH_PAGE_HTML, 433: SNASH_PAGE_HTML, 439: RASH_PAGE_HTML };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T03:00:00Z"));
    const { safeFetch } = await import("../safe-fetch");
    vi.mocked(safeFetch).mockImplementation((url: string) => {
      const pageId = Number(/pages\/(\d+)/.exec(url)?.[1]);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ content: { rendered: PAGES[pageId] ?? "<p>No events</p>" }, modified: "2026-12-01T00:00:00" }),
      }) as never;
    });
  });
  afterEach(() => vi.useRealTimers());

  it("emits one event per sub-kennel page with its fields", async () => {
    const { Eh3EdmontonAdapter } = await import("./eh3-edmonton");
    const result = await new Eh3EdmontonAdapter().fetch({ id: "t", scrapeDays: 365 } as Source, { days: 800 });

    expect(result.errors).toEqual([]);
    const byTag = Object.fromEntries(result.events.map((e) => [e.kennelTags[0], e]));
    expect(byTag["snash-eh3"]).toMatchObject({
      date: "2026-12-01",
      runNumber: 292,
      title: "East Whitemud Park",
      location: "East Whitemud Park near Snow Valley Ski Hill – first parking lot on left side of Rainbow Valley Rd",
      startTime: "18:30",
      onAfter: "The Bend 14743-40 Ave",
      description: "Bring Lights, Snowshoes, Ice Cleats, Hiking Boots, Poles",
    });
    expect(byTag["bash-eh3"]).toMatchObject({
      date: "2026-10-13",
      runNumber: 881,
      title: "Millwoods Trails",
      location: "35Ave & 36 St",
      onAfter: "O2’s 6550 – 28 Ave",
      description: "No Helmet, No Ride, BRING LIGHTS",
    });
    expect(byTag["rash-eh3"]).toMatchObject({
      date: "2025-05-04",
      runNumber: 89,
      hares: "“Just” Allan",
      location: "Strathcona Olympiette Center – 52029 Range Rd 224, Strathcona County",
      startTime: "11:00",
    });
    expect(byTag["rash-eh3"].onAfter).toMatch(/^70 Acre Brew Co/);
  });

  it("drops runs outside the date window", async () => {
    const { Eh3EdmontonAdapter } = await import("./eh3-edmonton");
    const result = await new Eh3EdmontonAdapter().fetch({ id: "t", scrapeDays: 365 } as Source, { days: 365 });
    expect(result.events.map((e) => e.kennelTags[0]).sort()).toEqual(["bash-eh3", "snash-eh3"]);
  });
});

// #3404: a run that has just passed must not roll into next year.
describe("yearFromWeekday", () => {
  const now = new Date("2026-12-17T12:00:00Z");

  it("keeps a just-passed Saturday in this year", () => {
    expect(yearFromWeekday("2027-12-05", "December 5 at 2pm", "Saturday", now)).toBe("2026-12-05");
  });

  it("moves a January run after New Year into next year", () => {
    expect(yearFromWeekday("2026-01-02", "January 2 at 2pm", "Saturday", now)).toBe("2027-01-02");
  });

  it("leaves a date with a written year alone", () => {
    expect(yearFromWeekday("2026-04-03", "April 3, 2026", "Saturday", now)).toBeNull();
  });

  it("returns null when no nearby year fits the weekday", () => {
    expect(yearFromWeekday("2026-12-05", "December 5", "Tuesday", now)).toBeNull();
  });

  it("dates the EH3 header by its weekday", () => {
    const parsed = parseEh3EventBlock(["EH3 Run #1880 Saturday December 5 at 2pm"], "eh3-ab", "14:00", now);
    expect(parsed?.date).toBe("2026-12-05");
    expect(parsed?.runNumber).toBe(1880);
  });
});

describe("EH3 theme on its own line under the header (#3878)", () => {
  // Page 423 as served on 28 Dec 2026.
  const PAGE = `
<p><span style="color: #ff0000;"><strong>EH Run #1887 Saturday January</strong></span><strong><span style="color: #ff0000;"> 23 at 2pm</span> </strong><br />
<strong>Hares</strong>: <strong>HARES NEEDED</strong><br />
<strong>Scribe</strong>: TBD<br />
<strong>Location</strong>: TBD<br />
<strong>On On</strong>: TBD<br />
<strong>Notes</strong>: TBD</p>
<p><span style="color: #ff0000;"><strong>EH Run #1888 Saturday January</strong></span><strong><span style="color: #ff0000;"> 30 at 2pm </span></strong><br />
<span style="color: #0000ff;"><strong>THE ROBBIE BURNS RUN!</strong></span><br />
<strong>Hares</strong>: Ms. McDemeanor, Won’t MacSwallow, McNumbskull and Wee MacDribble<br />
<strong>Scribe</strong>: TBD<br />
<strong>Location</strong>: TBD<br />
<strong>On On</strong>: TBD<br />
<strong>Notes</strong>: TBD</p>
<p><span style="color: #ff0000;"><strong>EH Run #1890 Saturday February</strong></span><strong><span style="color: #ff0000;"> 13 at 2pm</span> </strong><br />
<span style="color: #ff00ff;"><strong>THE LEATHER, LACE, AND RUBBER RUN!</strong></span><br />
<strong>Hares</strong>: Deep Throat (RD Edition) and Just Brandy<br />
<strong>Scribe</strong>: TBD<br />
<strong>Location</strong>: TBD<br />
<strong>On On</strong>: TBD<br />
<strong>Notes</strong>: TBD</p>`;
  const NOW = new Date("2026-12-28T20:00:00Z");
  const runs = groupEventBlocks(pageBlocks(cheerio.load(PAGE)), "eh3-ab").map(
    (lines) => parseEh3EventBlock(lines, "eh3-ab", "18:30", NOW)!,
  );

  it("uses the line between the header and Hares as the title", () => {
    expect(runs.map((r) => [r.runNumber, r.date, r.title])).toEqual([
      [1887, "2027-01-23", "EH3 Run #1887"],
      [1888, "2027-01-30", "THE ROBBIE BURNS RUN!"],
      [1890, "2027-02-13", "THE LEATHER, LACE, AND RUBBER RUN!"],
    ]);
    expect(runs[1].hares).toBe("Ms. McDemeanor, Won’t MacSwallow, McNumbskull and Wee MacDribble");
    expect(runs[1].startTime).toBe("14:00");
  });

  const parse = (...lines: string[]) => parseEh3EventBlock(lines, "eh3-ab", "18:30", NOW)!;

  it("prefers a theme written after a dash in the header", () => {
    expect(parse("EH3 Run #1888 Saturday January 30 – Burns Night", "THE ROBBIE BURNS RUN!", "Hares: A").title).toBe("Burns Night");
  });

  it("does not take a placeholder, a hare call or a cancellation word", () => {
    for (const line of ["TBD", "HARES NEEDED!", "HARE(S) NEEDED!", "Hare wanted - call the GM", "CANCELLED", "Cancelled!"]) {
      expect(parse("EH3 Run #1888 Saturday January 30", line, "Hares: A").title).toBe("EH3 Run #1888");
    }
  });

  it("does not take a labelled line, a link or a line not followed by Hares", () => {
    expect(parse("EH3 Run #1888 Saturday January 30", "Scribe: TBD", "Hares: A").title).toBe("EH3 Run #1888");
    expect(parse("EH3 Run #1888 Saturday January 30", "https://maps.app.goo.gl/abc", "Hares: A").title).toBe("EH3 Run #1888");
    expect(parse("EH3 Run #1888 Saturday January 30", "Bring a kilt", "Location: TBD").title).toBe("EH3 Run #1888");
    expect(parse("EH3 Run #1888 Saturday January 30", "Hares: A").title).toBe("EH3 Run #1888");
  });

  it("leaves the other kennels' pages alone", () => {
    const snash = parseEh3EventBlock(["SNASH #294 – Post Christmas Frolic", "A LINE OF ITS OWN", "Hares: A"], "snash-eh3", "18:30", NOW)!;
    expect(snash.title).toBe("Post Christmas Frolic");
  });
});

describe("SNASH crossings and repeated lines (#4239)", () => {
  it.each([
    ["36 Ave & 38 St", "36 Ave & 38 St, Edmonton, AB"],
    ["35Ave & 36 St", "35Ave & 36 St, Edmonton, AB"],
    ["105 Ave NW & 70 St NW", "105 Ave NW & 70 St NW, Edmonton, AB"],
    ["Riverdale Park 100 Ave. and 92 Street", undefined],
    ["36 Ave & 38 St, Leduc", undefined],
    ["11605 74 Ave", undefined],
    [undefined, undefined],
  ])("crossingStreet(%j) is %j", (location, expected) => {
    expect(crossingStreet(location)).toBe(expected);
  });

  it("says a repeated note once", () => {
    const run = parseEh3EventBlock(
      ["SNASH #294 – Frolic", "December 29, 2026 6:30pm", "NOTES: Bring a light", "Location: 36 Ave & 38 St", "NOTES: Bring a light"],
      "snash-eh3", "18:30",
    )!;
    expect(run.description).toBe("Bring a light");
  });
});
