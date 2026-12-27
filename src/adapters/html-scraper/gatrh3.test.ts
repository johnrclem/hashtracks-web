import { describe, it, expect, vi } from "vitest";
import {
  GATRH3Adapter,
  parseUpcomingList,
  parseGatrTitle,
  parseGatrBody,
  processPost,
  parseCancelledPost,
} from "./gatrh3";
import type { ErrorDetails } from "../types";
import { safeFetch } from "../safe-fetch";

vi.mock("../safe-fetch", () => ({ safeFetch: vi.fn() }));

// Real content.rendered captured live from gatrh3.wordpress.com (2026-07).
const POST_343 = {
  id: 1572,
  date: "2026-06-04T14:00:00",
  link: "https://gatrh3.wordpress.com/2026/06/04/gatrh3-343/",
  title: {
    rendered:
      "Gainesville Hash Trail (GATRH3 #343 AD) Friday the 13th (on&nbsp;Saturday)",
  },
  content: {
    rendered:
      '\n<p class="wp-block-paragraph">When: <strong>Saturday, June 13, 2026</strong>, at <strong>4:45pm</strong> ET</p>\n\n\n\n<p class="wp-block-paragraph">Location: GRU parking lot at 407 SE 2nd St, Gainesville, FL 32601<br>Length: 2.69 miles (walkers welcome)<br>Shiggy: 3.69<br>Hash Cash: $10<br>Theme: Friday the 13th! Yes, its Saturday the 13th, but Jason has a hangover.<br>Come as a camper, Jason, or any of your favorite slash flick characters.</p>\n',
  },
};

// Format-drift post: "Meet at:" (not "Location:"), "pin:&nbsp;<a>" maps link,
// bare "$5 hash cash", and "Length:" tucked onto the Shiggy line.
const POST_336 = {
  id: 1540,
  date: "2026-02-20T14:00:00",
  link: "https://gatrh3.wordpress.com/2026/02/20/gatrh3-336/",
  title: {
    rendered: "Gainesville Hash Trail (GATRH3 #336 AD)&nbsp;Sweetwater",
  },
  content: {
    rendered:
      '\n<p class="wp-block-paragraph">When: <strong>Saturday, February 21, 2026</strong> at <strong>2:00pm</strong> ET</p>\n\n\n\n<p class="wp-block-paragraph">Meet at: Sweetwater Preserve; pin:&nbsp;<a href="https://maps.app.goo.gl/4xyeogc4X8i1m5LEA?fbclid=IwZXtracking" target="_blank" rel="noreferrer noopener">https://maps.app.goo.gl/4xyeogc4X8i1m5LEA</a></p>\n\n\n\n<p class="wp-block-paragraph">Bring: ID and cash, flashlight, whistle.</p>\n\n\n\n<p class="wp-block-paragraph">$5 hash cash (second timers free)</p>\n\n\n\n<p class="wp-block-paragraph">Shiggy level 3/10; Length: ~3.169 miles (walkers welcome!)</p>\n',
  },
};

// Guest trail hosted by another kennel, posted on GATR's blog (#3149). The
// "#749" is BOPH3's run number, not GATR's. Captured live 2026-12-11.
const POST_GUEST_BOPH3 = {
  id: 1612,
  date: "2026-09-19T15:17:26",
  link: "https://gatrh3.wordpress.com/2026/09/19/guest-bash-trail-boph3-749-bicycle-trail/",
  title: {
    rendered: "Guest BASH Trail (BOPH3 #749) &#8211; Bicycle&nbsp;Trail",
  },
  content: {
    rendered:
      '\n<p class="wp-block-paragraph">When: <strong>Sunday, October 4, 2026</strong>, at 2PM </p>\n\n\n\n<p class="wp-block-paragraph">Location: 69 SE 10th Ave, Gainesville, FL 32601 (southern tip of Depot Park)</p>\n\n\n\n<p class="wp-block-paragraph">BikeOPsychO is hosting a BASH (bicycle hash) in Gainesville. Bring your BICYCLE and a thirst for adventure.</p>\n\n\n\n<p class="wp-block-paragraph"></p>\n',
  },
};

function run(post: typeof POST_343) {
  const errors: string[] = [];
  const errorDetails: ErrorDetails = {};
  const event = processPost(post, 0, errors, errorDetails);
  return { event, errors, errorDetails };
}

describe("parseGatrTitle", () => {
  it("extracts run number and theme, tolerating a nested parenthetical theme", () => {
    expect(
      parseGatrTitle("Gainesville Hash Trail (GATRH3 #343 AD) Friday the 13th (on Saturday)"),
    ).toEqual({ runNumber: 343, theme: "Friday the 13th (on Saturday)" });
  });

  it("returns no run number when the title has no run tag at all", () => {
    expect(parseGatrTitle("UPCOMING Gainesville Hash Trails").runNumber).toBeUndefined();
  });

  it("clears another kennel's run number in a guest-trail title (#3149)", () => {
    expect(
      parseGatrTitle("Guest BASH Trail (BOPH3 #749) – Bicycle Trail").runNumber,
    ).toBeNull();
    expect(parseGatrTitle("Guest Trail (BOP H3 #749)").runNumber).toBeNull();
  });

  it("takes the GATRH3 number even when another kennel's tag comes first", () => {
    expect(
      parseGatrTitle("Joint Trail (BOPH3 #750) + (GATRH3 #353 AD) Pub Crawl"),
    ).toEqual({ runNumber: 353, theme: "Pub Crawl" });
  });

  it("still reads the number from a drifted GATR tag", () => {
    expect(parseGatrTitle("Gainesville Hash Trail (GATR H3 #353 AD) Lights").runNumber).toBe(353);
    expect(parseGatrTitle("Gainesville Hash Trail GATRH3 #354").runNumber).toBe(354);
    expect(parseGatrTitle("Gainesville Hash Trail (GATR #356 AD) Lights").runNumber).toBe(356);
    expect(parseGatrTitle("Gainesville Hash Trail (GATR-H3 #357) Lights").runNumber).toBe(357);
    expect(
      parseGatrTitle("Joint Trail (BOPH3 #750) + (GATR H3 #355 AD) Lights"),
    ).toEqual({ runNumber: 355, theme: "Lights" });
  });
});

describe("parseGatrBody", () => {
  it("parses date, pack-off time, location, cost, and trail length", () => {
    const b = parseGatrBody(POST_343.content.rendered, POST_343.date);
    expect(b.date).toBe("2026-06-13");
    expect(b.startTime).toBe("16:45");
    expect(b.location).toBe("GRU parking lot at 407 SE 2nd St, Gainesville, FL 32601");
    expect(b.cost).toBe("$10");
    expect(b.trailLengthText).toBe("2.69 miles (walkers welcome)");
    expect(b.trailLengthMin).toBe(2.69);
    expect(b.trailLengthMax).toBe(2.69);
    expect(b.description).toMatch(/Theme: Friday the 13th!/);
    expect(b.hasWhenField).toBe(true);
  });

  it("handles Meet-at + pin anchor (with &nbsp;) + bare '$5 hash cash'", () => {
    const b = parseGatrBody(POST_336.content.rendered, POST_336.date);
    expect(b.date).toBe("2026-02-21");
    expect(b.startTime).toBe("14:00");
    expect(b.location).toBe("Sweetwater Preserve"); // "; pin:" stripped off
    expect(b.locationUrl).toBe("https://maps.app.goo.gl/4xyeogc4X8i1m5LEA"); // tracking query dropped
    expect(b.cost).toBe("$5");
    expect(b.trailLengthText).toBe("~3.169 miles (walkers welcome!)");
  });
});

describe("processPost", () => {
  it("emits a fully-populated event for a structured trail post", () => {
    const { event, errors } = run(POST_343);
    expect(errors).toEqual([]);
    expect(event).toMatchObject({
      date: "2026-06-13",
      kennelTags: ["gatr-h3"],
      runNumber: 343,
      startTime: "16:45",
      title: "Friday the 13th (on Saturday)",
      cost: "$10",
      trailLengthMinMiles: 2.69,
      trailLengthMaxMiles: 2.69,
      sourceUrl: POST_343.link,
    });
  });

  it("keeps a guest trail but clears its run number, so a stored one is reset (#3149)", () => {
    const { event, errors } = run(POST_GUEST_BOPH3);
    expect(errors).toEqual([]);
    expect(event).toMatchObject({
      date: "2026-10-04",
      kennelTags: ["gatr-h3"],
      runNumber: null,
      location: "69 SE 10th Ave, Gainesville, FL 32601 (southern tip of Depot Park)",
      sourceUrl: POST_GUEST_BOPH3.link,
    });
  });

  it("skips cancelled posts silently (no event, no error)", () => {
    const cancelled = {
      ...POST_343,
      id: 999,
      title: {
        rendered: "Gainesville Hash Trail (cancelled) Turkey Tails in Micanopy",
      },
      content: {
        rendered:
          '<p>When: <strong>Saturday, November 22, 2025</strong>, at <strong>10:00am</strong> ET</p><p>Location: TRAIL CANCELLED</p>',
      },
    };
    const { event, errors } = run(cancelled);
    expect(event).toBeNull();
    expect(errors).toEqual([]);
  });

  it("skips a non-trail index post (no When: field) without logging an error", () => {
    const index = {
      ...POST_343,
      id: 1000,
      title: { rendered: "UPCOMING Gainesville Hash Trails" },
      content: { rendered: "<p>Check back here for upcoming trails.</p>" },
    };
    const { event, errors, errorDetails } = run(index);
    expect(event).toBeNull();
    expect(errors).toEqual([]);
    expect(errorDetails.parse).toBeUndefined();
  });

  it("skips a malformed post (missing content) with a logged error", () => {
    const malformed = { id: 1, date: "2026-06-01T00:00:00", link: "x", title: { rendered: "x" } } as unknown as typeof POST_343;
    const { event, errors } = run(malformed);
    expect(event).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/malformed/i);
  });

  it("logs a parse error when a When: field is present but undated", () => {
    const broken = {
      ...POST_343,
      id: 1001,
      title: { rendered: "Gainesville Hash Trail (GATRH3 #350 AD) Mystery" },
      content: { rendered: "<p>When: soon, ask a hasher</p>" },
    };
    const { event, errors } = run(broken);
    expect(event).toBeNull();
    expect(errors).toHaveLength(1);
  });
});

// Current post shape, cut from live posts #352 and #354 (2026-12).
function bodyHtml(...lines: string[]): string {
  return lines.map((l) => `<p>${l}</p>`).join("\n\n");
}

const CURRENT_BODY = bodyHtml(
  "When: <strong>Saturday, November 14, 2026</strong>",
  "It&#8217;s our 352nd trail, area code 352 sound off!",
  "Start: Thomas Center, 302 NE 6th Ave, Gainesville, FL 32601 (under the big oak tree, NW corner)<br>Show: 2:00pm, Go: 2:15pm<br>Length: 2.69 miles<br>Shiggy level: 1.69<br>Hash Cash: $10",
  "Theme: Dress like a Gainesville local<br>Bring: ID, drinking vessel, whistle, water.",
  "On After: Gator game starts at 6:15pm.",
  "RSVP below so we can notify the organizers and update you.",
);

describe("parseGatrBody, current post shape", () => {
  const b = parseGatrBody(CURRENT_BODY, "2026-11-08T20:44:49");

  it("takes the start time from the Show line (#3826)", () => {
    expect(b.startTime).toBe("14:00");
  });

  it.each([
    ["at 4pm", "16:00"],
    ["at 3pm EDT", "15:00"],
    ["at 5:15pm EDT", "17:15"],
  ])("reads a When time written '%s' (#3826)", (time, expected) => {
    const html = bodyHtml(`When: Saturday, October 31, 2026, ${time}`, "Start Time: 4:30");
    const body = parseGatrBody(html, "2026-10-28T22:28:37");
    expect(body.startTime).toBe(expected);
    expect(body.location).toBeUndefined(); // "Start Time:" is not a "Start:" venue
  });

  it("reads the venue from a Start: line (#3827)", () => {
    expect(b.location).toBe(
      "Thomas Center, 302 NE 6th Ave, Gainesville, FL 32601 (under the big oak tree, NW corner)",
    );
  });

  it("reads the Shiggy level, rounded, and clears one below the scale (#3828)", () => {
    expect(b.difficulty).toBe(2);
    expect(parseGatrBody(bodyHtml("Shiggy: 3.69"), "2026-08-23T17:21:36").difficulty).toBe(4);
    expect(parseGatrBody(bodyHtml("Shiggy level: 0.69"), "2026-08-23T17:21:36").difficulty).toBeNull();
    expect(parseGatrBody(bodyHtml("Hash Cash: $10"), "2026-08-23T17:21:36").difficulty).toBeUndefined();
  });

  it("keeps the intro, theme, Show/Go and Bring lines, and reads On After (#3829)", () => {
    expect(b.description).toBe(
      [
        "It\u2019s our 352nd trail, area code 352 sound off!",
        "Show: 2:00pm, Go: 2:15pm",
        "Theme: Dress like a Gainesville local",
        "Bring: ID, drinking vessel, whistle, water.",
      ].join("\n"),
    );
    expect(b.onAfter).toBe("Gator game starts at 6:15pm.");
  });
});

describe("parseGatrBody, drifted lines", () => {
  const parse = (...lines: string[]) =>
    parseGatrBody(bodyHtml("When: Saturday, May 30, 2026", ...lines), "2026-05-25T21:25:27");

  it("publishes no phone number from On After or Start", () => {
    const b = parse("Start: call 352-555-0100 for the pin", "On After: Joe's Pub, call 352-555-0100");
    expect(b.location).toBeUndefined();
    expect(b.onAfter).toBeNull();
    expect(b.description).toBeUndefined();
  });

  it("keeps a theme typed after another field", () => {
    expect(parse("Hash Cash: $10 Theme: Island Time").description).toBe("Theme: Island Time");
    expect(parse("What to bring: vessel").description).toBe("What to bring: vessel");
  });

  it.each(["2:00pm", "Show 4:00, Go 4:30"])("does not read 'Start: %s' as a venue", (value) => {
    const b = parse(`Start: ${value}`);
    expect(b.location).toBeUndefined();
    expect(b.description).toBe(`Start: ${value}`);
  });

  it("reads joke minutes, and no start time from a bare-hour range", () => {
    expect(parseGatrBody(bodyHtml("When: May 30, 2026, at 6:009pm"), "2026-05-25T21:25:27").startTime).toBe("18:09");
    expect(parseGatrBody(bodyHtml("When: May 30, 2026, 4-6pm"), "2026-05-25T21:25:27").startTime).toBeUndefined();
  });

  it("publishes no phone number typed without separators", () => {
    const b = parse("Questions? Text 3525550100", "Start: ask 3525550100", "On After: Joe's Pub 3525550100");
    expect(b.description).toBeUndefined();
    expect(b.location).toBeUndefined();
    expect(b.onAfter).toBeNull();
  });

  it("ends a Start or On After value at the next label on the same line", () => {
    const b = parse("Start: Thomas Center Length: 2.69 miles Hash Cash: $10", "On After: Joe's Pub Theme: Island Time");
    expect(b.location).toBe("Thomas Center");
    expect(b.onAfter).toBe("Joe's Pub");
  });

  it.each(["4 to 6pm", "4\u20146pm"])("reads no start time from the range '%s'", (range) => {
    expect(parseGatrBody(bodyHtml(`When: May 30, 2026, ${range}`), "2026-05-25T21:25:27").startTime).toBeUndefined();
  });

  it.each([
    ["7.30pm", "19:30"],
    ["5.15pm", "17:15"],
  ])("reads a time written with a dot, '%s'", (time, expected) => {
    expect(parseGatrBody(bodyHtml(`When: May 30, 2026, at ${time}`), "2026-05-25T21:25:27").startTime).toBe(expected);
  });

  it.each(["4:00 - 6:00pm", "4.00-6pm"])("never takes the end of the range '%s'", (range) => {
    expect(parse(`Show: ${range}`).startTime).toBeUndefined();
  });

  it("reads a timed start after a dash that follows the date", () => {
    expect(parseGatrBody(bodyHtml("When: May 30 - 6:00pm"), "2026-05-25T21:25:27").startTime).toBe("18:00");
  });

  it("never takes the Go time for a Show time with no am/pm", () => {
    expect(parse("Show: 5:30, Go: 6:00pm").startTime).toBeUndefined();
  });

  it("publishes no phone number written with spaced hyphens", () => {
    expect(parse("Text 352 - 555 - 0100").description).toBeUndefined();
  });

  it.each(["+13525550100", "1-352-555-0100", "+1 (352) 555 0100", "352\u2013555\u20130100"])(
    "publishes no phone number written '%s'",
    (phone) => {
      expect(parse(`Text ${phone} for info`).description).toBeUndefined();
    },
  );

  it("keeps a venue address with a ZIP code", () => {
    const address = "4500 Sherwood Trace Gainesville, FL 32605";
    expect(parse(`Start: ${address}`).location).toBe(address);
  });

  it("leaves no semicolon before a pin on the On After line", () => {
    expect(parse("On After: Joe's Pub; pin: https://maps.app.goo.gl/d").onAfter).toBe("Joe's Pub");
  });

  it.each(["3/10", "3 out of 10"])("stores no Shiggy level for '%s'", (rating) => {
    expect(parse(`Shiggy level: ${rating}`).difficulty).toBeNull();
  });
});

describe("parseCancelledPost", () => {
  // The kennel's one cancelled post (live id 1512). Its run tag gave way to
  // "(cancelled)", but the link still carries it.
  const link = "https://gatrh3.wordpress.com/2025/11/15/gainesville-hash-trail-gatrh3-328-ad-turkey-tails-in-micanopy/";
  const CANCELLED_POST = {
    id: 1512,
    date: "2025-11-15T12:00:00",
    link,
    title: { rendered: "Gainesville Hash Trail (cancelled) Turkey Tails in Micanopy" },
    content: {
      rendered:
        "<p>When: <strong>Saturday, November 22, 2025</strong>, at <strong>10:00am</strong> ET</p><p>Where: TRAIL CANCELLED</p>",
    },
  };

  it("reports the trail by its own page", () => {
    expect(parseCancelledPost(CANCELLED_POST)).toMatchObject({
      date: "2025-11-22", kennelTags: ["gatr-h3"], startTime: "10:00", sourceUrl: link,
    });
  });

  it("never publishes a post it reports, misspelled marker included", () => {
    const post = { ...CANCELLED_POST, title: { rendered: "Gainesville Hash Trail (CANCLED) Turkey Tails" } };
    expect(parseCancelledPost(post)).not.toBeNull();
    expect(run(post).event).toBeNull();
  });

  it("ignores live, undated and malformed posts", () => {
    expect(parseCancelledPost(POST_343)).toBeNull();
    expect(parseCancelledPost({ ...CANCELLED_POST, content: { rendered: "<p>See you next month.</p>" } })).toBeNull();
    expect(parseCancelledPost({ id: 1 } as unknown as typeof CANCELLED_POST)).toBeNull();
  });
});

describe("the UPCOMING list (#3150)", () => {
  const list = (items: string[], modified = "2026-12-15T12:35:22", date = "2026-09-19T15:21:04") => ({
    id: 1618,
    date,
    modified,
    link: "https://gatrh3.wordpress.com/2026/09/19/upcoming-gainesville-hash-trails/",
    title: { rendered: "UPCOMING Gainesville Hash&nbsp;Trails" },
    content: { rendered: `<p>Upcoming Trails:</p><ul class="wp-block-list">\n${items.map((i) => `<li>${i}</li>`).join("\n\n")}</ul>` },
  });
  // The live lists of 2026-12-27, and of 2025-09-12 as last edited in September 2026.
  const CURRENT = list([
    "Saturday, December 19, 2026 &#8211; Trail #354 Jingle Balls &#8211; see next post for details!",
    "Saturday, January 9, 2026 &#8211; details TBD",
    "January 15-17, 2026 &#8211; Crazy Hat Weekend",
  ]);
  const OLD = list(
    [
      "Saturday, September 19, 2026 @ 6PM &#8211; GATRH3 Pool Trail #349 &#8211; RSVP for details",
      "Sunday, October 4, 2026 @ 2PM &#8211; Guest Trail BOPH3 #749 BASH Bicycle Trail",
      "Saturday, October 10, 2026 &#8211; GATRH3 Trail #350 &#8211; details TBD",
      "October TBD &#8211; GATRH3 Zombie Trail",
      "Saturday, November 14, 2026 &#8211; GATRH3 Veteran&#8217;s Day Trail",
    ],
    "2026-09-19T15:21:45",
    "2025-09-12T23:00:34",
  );

  it("reads the dated lines, and moves January out of the year just past", () => {
    expect(parseUpcomingList(CURRENT)).toEqual([
      expect.objectContaining({ date: "2026-12-19", runNumber: 354, title: "Jingle Balls" }),
      expect.objectContaining({ date: "2027-01-09", runNumber: undefined, title: undefined }),
      expect.objectContaining({ date: "2027-01-15", endDate: "2027-01-17", title: "Crazy Hat Weekend" }),
    ]);
  });

  it("reads times, numbers and names, and no other kennel's number", () => {
    const lines = parseUpcomingList(OLD).map((e) => [e.date, e.startTime, e.runNumber, e.title]);
    expect(lines).toEqual([
      ["2026-09-19", "18:00", 349, "GATRH3 Pool Trail #349"],
      ["2026-10-04", "14:00", null, "Guest Trail BOPH3 #749 BASH Bicycle Trail"],
      ["2026-10-10", undefined, 350, undefined],
      ["2026-11-14", undefined, undefined, "GATRH3 Veteran’s Day Trail"],
    ]);
  });

  it("leaves a trail just held where it is", () => {
    const [event] = parseUpcomingList(list(["Friday, November 27, 2026 &#8211; Gainesville Bartender Adventure Pub Crawl"]));
    expect(event).toMatchObject({ date: "2026-11-27", title: "Gainesville Bartender Adventure Pub Crawl" });
  });

  async function scrape(posts: unknown[]) {
    vi.mocked(safeFetch).mockResolvedValue(new Response(JSON.stringify(posts)));
    return new GATRH3Adapter().fetch({} as never);
  }

  it("adds the trails without a post, from the newest list only", async () => {
    const jingleBalls = {
      ...POST_343,
      date: "2026-12-15T12:31:15",
      title: { rendered: "Gainesville Hash Trail (GATRH3 #354 AD) Jingle&nbsp;Balls" },
      content: { rendered: "<p>When: Saturday, December 19, 2026, at 5:30pm</p>" },
    };
    const result = await scrape([OLD, jingleBalls, CURRENT]);
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.startTime])).toEqual([
      ["2026-12-19", "17:30"],
      ["2027-01-09", undefined],
      ["2027-01-15", undefined],
    ]);
    expect(result.diagnosticContext).toMatchObject({ listedOnly: 2 });
  });

  it("never brings back a trail whose post says it is cancelled", async () => {
    const cancelled = {
      ...POST_343,
      title: { rendered: "Gainesville Hash Trail (cancelled) New Year" },
      content: { rendered: "<p>When: Saturday, January 9, 2027</p>" },
      date: "2026-12-20T12:00:00",
    };
    const result = await scrape([cancelled, CURRENT]);
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-19", "2027-01-15"]);
    expect(result.cancelledRuns).toHaveLength(1);
  });
});
