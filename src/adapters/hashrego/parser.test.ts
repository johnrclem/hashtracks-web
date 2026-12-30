/**
 * Parser tests built on the markup of live Hash Rego event pages (checked
 * 2026-12-13): the date header above the tabs, the body description column, the
 * two "Start Location Details" layouts and the schedule tabs.
 */
import { parseEventDetail, splitToRawEvents, type IndexEntry } from "./parser";

interface PageParts {
  ogDescription?: string;
  /** "07/09 12:00 PM" or "07/09 12:00 PM to 07/11 06:00 PM". */
  header?: string;
  /** Inner HTML of the body description column. */
  body?: string;
  location?: string;
  /** Tab label → pane text. */
  tabs?: Array<[label: string, text: string]>;
}

function page({ ogDescription = "", header, body = "", location = "", tabs = [] }: PageParts): string {
  const headerHtml = (header ?? "")
    .split(" to ")
    .map((moment) => `<strong>${moment}</strong>`)
    .join(" to\n            ");
  const schedule = tabs.length === 0 ? "" : `
    <div class="col-sm-6 schedule">
      <h4 class="text-center"><strong>Schedule of Events</strong></h4>
      <ul class="nav nav-tabs" role="tablist">
        ${tabs.map(([label], i) => `<li><a\n href="#schedule-tab-${i}" role="tab">${label}</a></li>`).join("\n")}
      </ul>
      <div class="tab-content">
        ${tabs.map(([, text], i) => `<div class="tab-pane" id="schedule-tab-${i}"><p><p><p>${text}</p><br /></p></p></div>`).join("\n")}
      </div>
    </div>`;
  return `<html><head>
    <meta property="og:title" content="07/09 Test Campout 2027" />
    <meta property="og:description" content="${ogDescription}" />
  </head><body>
    ${header ? `<h4>${headerHtml}</h4>` : ""}
    <h2><h4>A CLH3 Hash Campout</h4></h2>
    <div class="half-size pull-left hidden-xs">
      ${body}
    </div>
    <div class="half-size pull-right simple-bg-light hidden-xs"><p><strong>Cost: </strong>$120</p></div>
    <div class="visible-xs-block">${body}</div>
    ${location}
    ${schedule}
  </body></html>`;
}

function indexEntry(overrides: Partial<IndexEntry> = {}): IndexEntry {
  return {
    slug: "test-campout-2027",
    kennelSlug: "CLH3",
    title: "Test Campout 2027",
    startDate: "07/09/27", // Friday
    startTime: "12:00 PM",
    type: "Hash Campout",
    cost: "$120",
    ...overrides,
  };
}

function rawEvents(parts: PageParts, entry = indexEntry()) {
  return splitToRawEvents(parseEventDetail(page(parts), entry.slug, entry), entry.slug, "clh3-sd");
}

const CLH3_TABS: PageParts["tabs"] = [
  ["Fri", "12pm - Party bus leaves from Old Town<br />2pm - Camp arrival"],
  ["Sat", "8-9am - Breakfast is served at gazebo"],
  ["Sun", "9am - Hangover Trail"],
  ["Mon", "Bonus day for those who don't have to go to work"],
  ["Olympdicks", "Teams of 4:<br />-Corn Hole"],
];

describe("description while the rego is still closed (#3510)", () => {
  const body = `<p><p><p>Save the date for the greatest campout south of the border! </p>

<p>Theme is Tiki.<br />Other details to follow.</p><br /></p></p>
      <label class="control-label">Stuff to Bring: </label>
      <p>Passport, tent</p>`;

  it("takes the page text when og:description is only the opening time", () => {
    const [event] = rawEvents({ ogDescription: "Rego opens 01/01 12:00 AM EST", body });
    expect(event.description).toBe(
      "Save the date for the greatest campout south of the border!\n\n" +
        "Theme is Tiki.\nOther details to follow.\n\n" +
        "Stuff to Bring: Passport, tent",
    );
  });

  it("omits the description when the page has no text either", () => {
    const [event] = rawEvents({ ogDescription: "Rego opens 01/15 06:00 PM EST", body: "<p><p></p><br /></p>" });
    expect(event.description).toBeUndefined();
  });

  it("uses the page text for the description only, not for the venue or the dates", () => {
    const [event, ...rest] = rawEvents({
      ogDescription: "Rego opens 01/01 12:00 AM EST",
      body: "<p>SAVE THE DATE: 7/9 2:00 PM to 7/11 11:00 AM</p><p>WHERE:<br />We have a hotel takeover!</p>",
      location: `<div class="col-sm-6 location"><h4>Start Location Details</h4><p>Balneario Las Palmas</p></div>`,
    });
    expect(event.description).toContain("SAVE THE DATE");
    expect(event.location).toBe("Balneario Las Palmas");
    expect(rest).toEqual([]);
  });

  it("keeps an og:description that says more than the opening time", () => {
    const text = "Rego opens 01/01 12:00 AM EST and sells out fast.";
    const [event] = rawEvents({ ogDescription: text, body });
    expect(event.description).toBe(text);
  });
});

describe("start time of a multi-day event without per-day times (#3510, #3548)", () => {
  it("gives the first day the event's start time and leaves the other days open", () => {
    const events = rawEvents({ header: "07/09 12:00 PM to 07/11 06:00 PM", tabs: CLH3_TABS });
    expect(events.map((e) => e.startTime)).toEqual(["12:00", undefined, undefined]);
  });

  it("does not move a later day's own time onto the first day", () => {
    const events = rawEvents({
      tabs: [["Friday", "Check in"], ["Saturday", "Trail<br />When: 10:30 AM"], ["Sunday", "Hangover"]],
    });
    expect(events.map((e) => e.startTime)).toEqual(["12:00", "10:30", "10:30"]);
  });

  it("keeps the first day's own tab time over the event's start time", () => {
    const events = rawEvents({
      tabs: [["Friday", "Trail<br />When: 6:30 PM"], ["Saturday", "Trail"]],
    });
    expect(events.map((e) => e.startTime)).toEqual(["18:30", "18:30"]);
  });

  it("also covers days read from a date range in the description", () => {
    const events = rawEvents({ ogDescription: "SAVE THE DATE: 7/9 2:00 PM to 7/11 11:00 AM" });
    expect(events.map((e) => [e.date, e.startTime])).toEqual([
      ["2027-07-09", "12:00"],
      ["2027-07-10", undefined],
      ["2027-07-11", undefined],
    ]);
  });

  it("stays empty when the index time is a placeholder", () => {
    const events = rawEvents({ tabs: CLH3_TABS }, indexEntry({ startTime: "11:59 PM" }));
    expect(events[0].startTime).toBeUndefined();
  });
});

describe("the header's end date limits the schedule tabs (#3511)", () => {
  it("drops tabs after the last day of the event", () => {
    const events = rawEvents({ header: "07/09 12:00 PM to 07/11 06:00 PM", tabs: CLH3_TABS });
    expect(events.map((e) => e.date)).toEqual(["2027-07-09", "2027-07-10", "2027-07-11"]);
    expect(events[0].endDate).toBe("2027-07-11");
  });

  it("keeps the header's last day when the tabs stop earlier", () => {
    const events = rawEvents({
      header: "07/09 12:00 PM to 07/11 06:00 PM",
      tabs: [["Friday", "Check in"], ["Saturday", "Trail"]],
    });
    expect(events.map((e) => e.date)).toEqual(["2027-07-09", "2027-07-10"]);
    expect(events[0].endDate).toBe("2027-07-11");
  });

  it("keeps the first tab's own time, venue and hares when only that day is left", () => {
    const tabs: PageParts["tabs"] = [
      ["Friday", "Our Darkside H3 kennel will kick things off.<br />Where: Actual Venue<br />When: 6:30 PM"],
      ["Saturday", "Bonus day"],
    ];
    const location = `<div class="col-sm-6 location"><h4>Start Location Details</h4><p>Umbrella Venue</p></div>`;
    const events = rawEvents({ header: "07/09 12:00 PM to 07/09 11:00 PM", tabs, location });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ date: "2027-07-09", startTime: "18:30", location: "Actual Venue" });
    expect(events[0].hares).toBe("Darkside H3");
    expect(events[0].seriesId).toBeUndefined();
    expect(events[0].endDate).toBeUndefined();
  });

  it("uses every tab when the header has no end", () => {
    const events = rawEvents({ header: "07/09 12:00 PM", tabs: CLH3_TABS });
    expect(events.at(-1)?.date).toBe("2027-07-12");
  });

  it("counts an end in the small hours as the night before", () => {
    const events = rawEvents({ header: "07/09 12:00 PM to 07/12 02:00 AM", tabs: CLH3_TABS });
    expect(events[0].endDate).toBe("2027-07-11");
  });

  it("falls back to one day when only the first tab is inside the range", () => {
    const events = rawEvents({ header: "07/09 12:00 PM to 07/09 11:00 PM", tabs: CLH3_TABS });
    expect(events).toHaveLength(1);
    expect(events[0].seriesId).toBeUndefined();
    expect(events[0].endDate).toBeUndefined();
  });
});

describe("schedule tab labels that start with a weekday (#3555)", () => {
  const texMex = indexEntry({ startDate: "01/14/27", startTime: "07:00 PM" }); // Thursday

  it("reads full-date labels", () => {
    const events = rawEvents({
      header: "01/14 07:00 PM to 01/18 10:00 AM",
      tabs: [
        ["Thursday, January 14, 2027", "7 PM: Point A"],
        ["Friday, January 15, 2027", "3 PM: Tapping of the keg"],
        ["Saturday, January 16, 2027", "8AM: Breakfast"],
        ["Sunday, January 17, 2027", "Butt Scrabble"],
        ["Monday, January 18, 2027", "Go home"],
      ],
    }, texMex);
    expect(events.map((e) => e.date)).toEqual([
      "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17", "2027-01-18",
    ]);
    expect(events[0]).toMatchObject({ seriesParent: true, endDate: "2027-01-18", startTime: "19:00" });
  });

  it("treats two tabs for the same day as one day", () => {
    const events = rawEvents({
      tabs: [["Friday", "Check in"], ["Saturday AM", "Trail"], ["Saturday PM", "Party"], ["Sunday", "Hangover"]],
    });
    expect(events.map((e) => e.date)).toEqual(["2027-07-09", "2027-07-10", "2027-07-11"]);
  });

  it("ignores an extra tab that repeats an earlier weekday", () => {
    const events = rawEvents({
      tabs: [["Friday", "Check in"], ["Saturday", "Trail"], ["Sunday", "Hangover"], ["Saturday Dinner Menu", "Tacos"]],
    });
    expect(events.map((e) => e.date)).toEqual(["2027-07-09", "2027-07-10", "2027-07-11"]);
  });

  it("reads a repeated plain weekday as the next week", () => {
    const events = rawEvents({ tabs: ["Friday", "Saturday", "Friday", "Sunday"].map((day) => [day, "Trail"]) });
    expect(events.map((e) => e.date)).toEqual(["2027-07-09", "2027-07-10", "2027-07-16", "2027-07-18"]);
  });

  it("still reads the second week of a longer event", () => {
    const week = ["Friday", "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    const events = rawEvents({ tabs: week.map((day) => [day, "Trail"]) });
    expect(events.at(-1)?.date).toBe("2027-07-16");
  });

  it("stays one event when the first tab is for the evening before it", () => {
    // IH3 WinterHash: the index date is the Saturday.
    const events = rawEvents(
      { tabs: [["Friday Night, Jan 29 (for early cummers)", "Pub"], ["Saturday, Jan 30", "Trail"]] },
      indexEntry({ startDate: "01/30/27" }),
    );
    expect(events.map((e) => e.date)).toEqual(["2027-01-30"]);
  });
});

describe("header date range without schedule tabs", () => {
  it("sets the end date on the single event", () => {
    const events = rawEvents({ header: "07/09 12:00 PM to 07/11 11:40 AM" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ date: "2027-07-09", endDate: "2027-07-11", startTime: "12:00" });
    expect(events[0].seriesParent).toBeUndefined();
  });

  it("wins over the weekday words in the description", () => {
    // The text alone reads as a weekend that ends on Monday.
    const ogDescription = "Campout from Friday to Sunday. Stragglers leave Monday.";
    expect(rawEvents({ ogDescription })[0].endDate).toBe("2027-07-12");
    expect(rawEvents({ ogDescription, header: "07/09 12:00 PM to 07/11 11:00 AM" })[0].endDate).toBe("2027-07-11");
  });

  it("crosses the year boundary", () => {
    const events = rawEvents({ header: "12/31 06:00 PM to 01/02 10:00 AM" }, indexEntry({ startDate: "12/31/27" }));
    expect(events[0].endDate).toBe("2028-01-02");
  });

  it("leaves a 24-hour event that ends before dawn as one day", () => {
    const events = rawEvents({ header: "12/31 04:00 AM to 01/01 04:00 AM" }, indexEntry({ startDate: "12/31/27" }));
    expect(events[0].endDate).toBeUndefined();
  });

  it.each([
    ["starts on another day than the index", "07/10 12:00 PM to 07/12 06:00 PM"],
    ["ends before it starts", "07/09 12:00 PM to 07/08 06:00 PM"],
    ["spans more than two weeks", "07/09 12:00 PM to 08/09 06:00 PM"],
  ])("ignores a header that %s", (_why, header) => {
    expect(rawEvents({ header })[0].endDate).toBeUndefined();
  });
});

describe("start location under a label (#3554)", () => {
  const location = `<div class="col-sm-6 location">
      <h4 class="text-center"><strong>Location Details</strong></h4>
      <ul class="nav nav-tabs"><li class="active"><a href="#location">Start</a></li><li><a href="#accoms">Accomodations</a></li></ul>
      <div class="tab-content">
        <div class="tab-pane active" id="location">
          <label class="control-label">Start Location Details:
          </label>
          <p>University Inn Gainesville</p>
          <p><a href="//maps.google.com/maps?q=1901 SW 13th Street, Gainesville, FL">1901 SW 13th Street, Gainesville, FL</a></p>
        </div>
        <div class="tab-pane" id="accoms">
          <label class="control-label">Accomodation Details: </label>
          <p>The Other Hotel</p>
          <p><a href="//maps.google.com/maps?q=1 Elsewhere Ave">1 Elsewhere Ave</a></p>
        </div>
      </div>
    </div>`;

  it("reads the venue and address from the start pane", () => {
    const entry = indexEntry();
    const parsed = parseEventDetail(page({ location }), entry.slug, entry);
    expect(parsed).toMatchObject({
      location: "University Inn Gainesville",
      locationAddress: "1901 SW 13th Street, Gainesville, FL",
      locationUrl: "https://maps.google.com/maps?q=1901 SW 13th Street, Gainesville, FL",
    });
  });

  it("never takes the hotel when the start is not announced", () => {
    const tba = location
      .replace("<p>University Inn Gainesville</p>", "<p>Start Location TBA</p>")
      .replace(/<p><a href="[^"]*1901[^<]*<\/a><\/p>/, "");
    expect(rawEvents({ location: tba })[0].location).toBeUndefined();
  });
});

describe("start address against the description's other addresses (#3938)", () => {
  // Live "4th Anal Barbie Crawl" page: the Friday venue is in the itinerary.
  const ogDescription =
    "ITINERARY !!!\n\nFriday 1/15 - 7:30 pm Karaoke at Harry the Hats, 351 Lake Arrowhead Rd, Myrtle Beach, SC 29572\n\nSaturday 1/16";
  const block = (address: string) => `<div class="col-sm-6 location"><h4><strong>Start Location Details</strong></h4>
    <div class="tab-content"><div class="tab-pane active" id="location"><p>Kroger parking lot off Lake Arrowhead RD</p>${address}</div></div></div>`;

  it("takes the address from the start location block", () => {
    const location = block(
      `<p><a href="//maps.google.com/maps?q=Kroger, 9610 North Kings Highway, Myrtle Beach SC 29572">Kroger, 9610 North Kings Highway, Myrtle Beach SC 29572</a></p>`,
    );
    const entry = indexEntry();
    expect(parseEventDetail(page({ ogDescription, location }), entry.slug, entry)).toMatchObject({
      location: "Kroger parking lot off Lake Arrowhead RD",
      locationAddress: "Kroger, 9610 North Kings Highway, Myrtle Beach SC 29572",
    });
  });

  it("never starts an address inside a time of day", () => {
    const entry = indexEntry();
    const parsed = parseEventDetail(page({ ogDescription, location: block("") }), entry.slug, entry);
    expect(parsed.locationAddress).toBe("351 Lake Arrowhead Rd, Myrtle Beach, SC 29572");
  });

  it("does not let a note in the block replace a real address", () => {
    const location = block(`<p><a href="//maps.google.com/maps?q=x">Provided upon paying rego</a></p>`);
    const entry = indexEntry();
    expect(parseEventDetail(page({ ogDescription, location }), entry.slug, entry).locationAddress).toBe(
      "351 Lake Arrowhead Rd, Myrtle Beach, SC 29572",
    );
  });

  it("takes no loose address when the block says the start is TBA", () => {
    const location = `<div class="col-sm-6 location"><h4><strong>Start Location Details</strong></h4>
    <div class="tab-content"><div class="tab-pane active" id="location"><p>Start Location TBA</p></div></div></div>`;
    const description = "Dinner and dancing.\n\nPay by check, made out and mailed to 12 Example Way, Ithaca, NY 14850.";
    const entry = indexEntry();
    const parsed = parseEventDetail(page({ ogDescription: description, location }), entry.slug, entry);
    expect(parsed.location).toBeUndefined();
    expect(parsed.locationAddress).toBeUndefined();
  });

  it("still reads an address typed straight after a colon", () => {
    const entry = indexEntry();
    const parsed = parseEventDetail(page({ ogDescription: "Address:123 Main St, Ithaca, NY 14850" }), entry.slug, entry);
    expect(parsed.locationAddress).toBe("123 Main St, Ithaca, NY 14850");
  });

  it("does not count an address paragraphs after the word as labelled", () => {
    const location = block(`<p><a href="//maps.google.com/maps?q=x">943 Dryden Rd., Ithaca, NY 14850</a></p>`);
    const description = "On-On after.\n\nCheck to 12 Example Way, Ithaca, NY 14850";
    const entry = indexEntry();
    expect(parseEventDetail(page({ ogDescription: description, location }), entry.slug, entry).locationAddress).toBe(
      "943 Dryden Rd., Ithaca, NY 14850",
    );
  });
});

describe("dog-friendly statement (#4061)", () => {
  it.each([
    ["Sorry, but this is not a dog-friendly event. As much as we love pups, please leave them home.", false],
    ["Hares: Someone\nDog Friendly: Yes\nBring a torch", true],
    ["The trail is dog friendly!", true],
    ["Is it dog friendly? Ask the hares.", undefined],
    ["3) Can I bring my dog? As much as we love pups, no.", undefined],
    ["Friday is dog-friendly. Saturday is not dog-friendly.", undefined],
    ["Bring a torch", undefined],
  ])("%s", (ogDescription, expected) => {
    const events = rawEvents({ ogDescription });
    expect(new Set(events.map((e) => e.dogFriendly))).toEqual(new Set([expected]));
    if (expected === undefined) expect(events.some((e) => "dogFriendly" in e)).toBe(false);
  });

  it("covers every day of a weekend", () => {
    const events = rawEvents({ ogDescription: "Not a dog-friendly weekend.", tabs: CLH3_TABS });
    expect(events.length).toBeGreaterThan(1);
    expect(events.every((e) => e.dogFriendly === false)).toBe(true);
  });
});
