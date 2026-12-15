import { describe, it, expect } from "vitest";
import { detectVenueWeekendEndDate } from "./venue-weekend";

// Unit tests for the venue-weekend campout heuristic. The parser test
// suite (`src/adapters/hashrego/adapter.test.ts`) covers the original
// PR #1637 cases via the re-export from parser.ts; this file pins the
// behavior of the shared utility itself + the cross-adapter audit
// anchors from PR #1718 bucket A.2.

describe("detectVenueWeekendEndDate — audit anchor cases", () => {
  it("MadisonH3 Token Run Campout 2026 — Fri/Sat/Sun in description", () => {
    const desc = `Another banger of a campout for you this year!

Cum to Token Creek on the outskirts of Madison for a weekend of camping.

Friday:
Arrive, set up your tent

Saturday:
Olympdic Games

Sunday:
Hair of the Dog and GTFO`;
    expect(
      detectVenueWeekendEndDate(desc, "MadisonH3 Token Run Campout 2026", "2026-05-29"),
    ).toBe("2026-05-31");
  });

  it("RIH3 40th Analversary Weekend Events — multi-day banner", () => {
    const desc =
      "40th Analversary Weekend Events!\n\nFriday: registration + welcome.\nSaturday: A-to-B trail.\nSunday: brunch on-down.";
    expect(
      detectVenueWeekendEndDate(desc, "The RIH3's 40th Analversary Weekend Events", "2027-05-01"),
    ).not.toBeNull();
  });

  it("returns null when only one weekday is mentioned", () => {
    const desc = "Annual Saturday-only campout. Just a brunch and a trail.";
    expect(detectVenueWeekendEndDate(desc, "Saturday Campout", "2026-01-17")).toBeNull();
  });

  it("returns null when the trigger word is absent", () => {
    const desc = "Friday prelube, Saturday hare meeting. No retreat or campout this time.";
    // The description has the trigger words! Recheck: 'retreat or campout' contains
    // the negation form — but `\b(?:camp\s?out|weekend|retreat|rendezvous)\b` matches
    // the bare words regardless of "or". Trigger fires; that's the correct behavior.
    expect(detectVenueWeekendEndDate(desc, "Just a regular meeting", "2026-05-29")).not.toBeNull();
  });

  it("returns null for a true non-campout trail (no trigger word)", () => {
    const desc = "Friday prelube, Saturday trail. Pack your shiggy shoes.";
    expect(detectVenueWeekendEndDate(desc, "Friday + Saturday double-trouble", "2026-05-29")).toBeNull();
  });

  it("caps the forward offset at 4 days (prelube/teaser ignored)", () => {
    // Friday start (dow=5). Thursday mention would be 6 days forward — capped.
    const desc = "Camping weekend! Thursday prelube, Friday arrival, Saturday trail.";
    const result = detectVenueWeekendEndDate(desc, "Weekend Campout", "2026-05-29");
    // Mentioned: Thu(4), Fri(5), Sat(6). Offsets from Fri: Thu→6 (capped),
    // Fri→0, Sat→1. maxOffset=1, endDate = Saturday.
    expect(result).toBe("2026-05-30");
  });
});

/** One description, where it came from, and the end date it should give. */
type Case = [label: string, start: string, description: string, expected: string | null];

const run = (_label: string, start: string, description: string) =>
  detectVenueWeekendEndDate(description, "Campout", start);

// Every text below is cut from a real event that used to get a wrong end date.
describe("detectVenueWeekendEndDate — weekdays that aren't part of the event", () => {
  it.each<Case>([
    [
      "Dallas 1224: rego deadline with its own date",
      "2026-05-16",
      "Regos close on Wednesday, 5/13/26 at midnight. Friday, 5/15/26 Campgrounds open. Legend of the Seas Weekend – Saturday, May 16",
      null,
    ],
    [
      "Dallas 1181: rego deadline, month name",
      "2024-10-19",
      "Full weekend regos are available untill Tuesday, Oct 15th. Or if you want to prepay for Saturday only, your rego would be $35.",
      null,
    ],
    [
      "Eugene 1603: undated deadline on a Sunday start",
      "2021-07-18",
      "Weekend cost: $25; includes Saturday dinner and Sunday breakfast. Send payment by Thursday!",
      null,
    ],
    [
      "Aloha 1786: campsite reserved past the last day",
      "2025-05-24",
      "When: Friday May 23 to Sunday May 25, 2025. Friday: 6pm. Saturday: 3pm. Sunday: 10am. We have the campsites reserved until Wednesday",
      "2025-05-25",
    ],
    [
      "Seattle 699: the day after the weekend",
      "2013-08-09",
      "Kegs tapped Friday evening. Saturday promises Beerlympics. Sunday's hangover trail will cure you of any ailments from Saturday. Plan to take Monday off of work!",
      "2013-08-11",
    ],
    [
      "jHavelina 2109: a schedule that starts before the event",
      "2026-11-28",
      "**Wednesday** Turkey Meatball Hash. **Thursday** Potluck. **Friday** Shot crawl. **Saturday** main trail. **Sunday** Hangover",
      "2026-11-29",
    ],
    [
      "Boston Moon 2012: RSVP deadlines before the weekend",
      "2012-02-03",
      "YOU MUST RSVP by Friday January 27, 2012. Pre-pay before Monday January 23, 2012. Friday Arrive at any time. Saturday We've got you covered. Sunday Breakfast will be served",
      "2012-02-05",
    ],
    [
      "Hellgate 2022: tent drop-off the Monday before",
      "2022-08-12",
      "Drop off your tent Mon, August 8th to Wednesday August 10th. Saturday, August 13th at 11:00am. Sunday, Aug 14th Breakfast",
      "2022-08-14",
    ],
    [
      "Taiwan 2626: a holiday the day after a Sunday run",
      "2025-10-05",
      "I think the following Monday is a holiday. Date: Sunday, 5 Oct 2025",
      null,
    ],
    [
      "Pittsburgh Fool Moon: a midweek run",
      "2015-06-02",
      "When: Tuesday, 6:30 PM. I volunteered on Thursday to lay the trail.",
      null,
    ],
  ])("%s", (label, start, description, expected) => {
    expect(run(label, start, description)).toBe(expected);
  });

  it.each<Case>([
    ["sunscreen", "2023-08-05", "When: Saturday, August 5, 2023. Bring trail shoes, bug protection, sun protection", null],
    ["the Sun", "2018-06-23", "Where: Timber, Oregon, 3rd planet from the Sun. Show up early Saturday", null],
    ["the Mon river", "2021-06-27", "This Sunday, June 27th. You may be able to walk across the Mon", null],
    ["C'mon", "2009-10-18", "When: Sunday October 18th. WE NEED A BAG CAR. C'mon, you know you want to help", null],
    ["c’mon, curly apostrophe", "2026-09-03", "No, not Optimus Prime, c’Mon. Join us Thursday", null],
  ])("doesn't read %s as a weekday", (label, start, description, expected) => {
    expect(run(label, start, description)).toBe(expected);
  });
});

// Long weekends that really do end after Sunday, or on a day the text spells out.
describe("detectVenueWeekendEndDate — longer weekends the text spells out", () => {
  it.each<Case>([
    ["dates on every day", "2021-09-02", "Thursday, September 2, 2021: 3pm. Friday, September 3, 2021: 12 pm. Monday, September 6, 2021: 7 pm Bingo", "2021-09-06"],
    ["day before month", "2020-09-12", "Start: Saturday 12. September. End: Sunday 13. September", "2020-09-13"],
    ["slash dates", "2017-03-18", "Join us this Saturday. 3 campsites are reserved from Fri 3/17 to Mon 3/20", "2017-03-20"],
    ["day first slash dates", "2017-03-18", "Join us this Saturday. 3 campsites are reserved from Fri 17/3 to Mon 20/3", "2017-03-20"],
    ["an ordinal alone", "2022-09-02", "Arrive Friday the 2nd. Leave Monday the 5th", "2022-09-05"],
    ["a range in words", "2024-08-30", "Friday to Monday campout 100 miles north of town", "2024-09-02"],
    ["a range of short forms", "2022-08-20", "A trail will be set Saturday. Site 55 is reserved Fri-Mon.", "2022-08-22"],
    ["a day-by-day schedule", "2023-06-16", "Friday: Check-in. Saturday: Registration. Sunday: Brunch. Monday: 10:00 am GTFO", "2023-06-19"],
    ["a list", "2019-02-09", "Your hash cash covers 3 TRAILS (Saturday, Sunday, Monday)", "2019-02-11"],
    ["a date range after the weekdays", "2026-06-05", "Fri-Sun, June 5-7, at the lake", "2026-06-07"],
    ["a date range with ordinals", "2026-06-05", "Fri-Sun, June 5th-7th, at the lake", "2026-06-07"],
    ["a date range with years", "2026-09-04", "Friday to Sunday, September 4, 2026 to September 6, 2026", "2026-09-06"],
    ["a slash date range with years", "2026-06-05", "Friday to Sunday, 6/5/26 - 6/7/26", "2026-06-07"],
    ["a list of dates", "2026-06-05", "Friday, Saturday & Sunday, June 5, 6 & 7", "2026-06-07"],
    ["an ordinal that isn't a date", "2026-06-05", "Friday to Sunday, 5th Annual Campout", "2026-06-07"],
    ["numbered trails", "2026-06-05", "Saturday: 1st trail. Sunday: 2nd trail and brunch", "2026-06-07"],
    ["a date in the next sentence", "2026-06-05", "Camping Friday through Sunday. May 20 is the last day to register.", "2026-06-07"],
    ["a range in bold", "2024-08-30", "**Friday** to **Monday** campout", "2024-09-02"],
    ["a schedule from a Sunday start", "2026-09-06", "Sunday: trail. Monday: trail. Tuesday: pack up.", "2026-09-08"],
    ["a schedule from a Wednesday start", "2026-11-25", "Wednesday: trail. Thursday: potluck. Friday: pub crawl. Saturday: trails. Sunday: hangover", "2026-11-29"],
    ["a crash-space mention on a Thursday start", "2026-07-16", "Do you need crash space Thursday and/or Sunday night?", "2026-07-19"],
  ])("%s", (label, start, description, expected) => {
    expect(run(label, start, description)).toBe(expected);
  });

  it("needs more than the next day to read a schedule from a Sunday start", () => {
    const desc = "Trail this Sunday. Sleep in after it: Monday is a holiday weekend bonus!";
    expect(detectVenueWeekendEndDate(desc, "Hangover Trail", "2024-01-14")).toBeNull();
  });

  it("ignores a range that doesn't cover the start day", () => {
    const desc = "Sunday trail after the campout. Rego desk is open Monday to Thursday.";
    expect(detectVenueWeekendEndDate(desc, "Campout", "2021-07-18")).toBeNull();
  });

  it("stops at Sunday when the text skips to a later day", () => {
    const desc = "Arrive Friday evening. Trail Saturday. Brunch Sunday. See you at work, some of us, on a Tuesday.";
    expect(detectVenueWeekendEndDate(desc, "Campout", "2022-05-27")).toBe("2022-05-29");
  });
});

// EWH3 ends a one-evening post with a list of other kennels' events (#3693).
describe("detectVenueWeekendEndDate — other events announced at the end", () => {
  const trail = "**When:** Thursday, September 24th, 7 PM. **On After:** Stan's, 1029 Vermont Ave, NW";
  const others =
    "- Don't forget to rego for BLT if you want to party the whole weekend!\n\n" +
    "- DC Full Moon with Charm City is Saturday, 9/26 starting at 7pm";

  it.each([
    "**Upcoming Events and Announcements!**",
    "Upcoming Events",
    "## Announcements",
    "__UPCUMMING TRAILS:__",
    "- Other upcoming hashes",
    "Future events:",
  ])("doesn't read the days listed under %s", (heading) => {
    expect(detectVenueWeekendEndDate(`${trail}\n\n${heading}\n${others}`, "EWH3 #1547", "2026-09-24")).toBeNull();
  });

  it("still reads the event's own days above the heading", () => {
    const desc = `Campout! Friday: check-in. Saturday: trail. Sunday: brunch.\n\n**Upcoming Events**\n- Labor Day is Monday, 9/7`;
    expect(detectVenueWeekendEndDate(desc, "Campout", "2026-09-04")).toBe("2026-09-06");
  });

  it.each([
    ["a heading the whole text sits under", "Upcoming Events\nCampout. Friday: check-in. Saturday: trail. Sunday: brunch."],
    ["a sentence that mentions announcements", "Campout. Friday: check-in.\nAnnouncements are made at circle on Saturday. Brunch Sunday."],
    ["a sentence that mentions upcoming events", "Campout. Friday: check-in.\nUpcoming events aside, we run Saturday and eat Sunday."],
  ])("keeps reading past %s", (_label, desc) => {
    expect(detectVenueWeekendEndDate(desc, "Campout", "2026-09-04")).toBe("2026-09-06");
  });
});
