import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseEwh3Date, parseEwh3Title, parseEwh3Body, resolveEwh3Date } from "./ewh3";
import { EWH3Adapter } from "./ewh3";
import * as wordpressApi from "../wordpress-api";

vi.mock("../wordpress-api");

describe("parseEwh3Date", () => {
  it("parses 'February 19, 2026'", () => {
    expect(parseEwh3Date("February 19, 2026")).toBe("2026-02-19");
  });

  it("parses 'January 29th, 2026'", () => {
    expect(parseEwh3Date("January 29th, 2026")).toBe("2026-01-29");
  });

  it("parses 'Dec 25 2025'", () => {
    expect(parseEwh3Date("Dec 25 2025")).toBe("2025-12-25");
  });

  it("parses 'July 27, 2023'", () => {
    expect(parseEwh3Date("July 27, 2023")).toBe("2023-07-27");
  });

  it("parses ordinals: 1st, 2nd, 3rd", () => {
    expect(parseEwh3Date("March 1st, 2026")).toBe("2026-03-01");
    expect(parseEwh3Date("April 2nd, 2026")).toBe("2026-04-02");
    expect(parseEwh3Date("May 3rd, 2026")).toBe("2026-05-03");
  });

  it("returns null for invalid input", () => {
    expect(parseEwh3Date("no date here")).toBeNull();
    expect(parseEwh3Date("Floptober 5, 2026")).toBeNull();
  });
});

describe("parseEwh3Title", () => {
  it("parses standard numbered title", () => {
    const result = parseEwh3Title(
      "EWH3 #1506: Huaynaputina's Revenge, February 19, 2026, NoMa/Gallaudet U (Red Line)"
    );
    expect(result).toEqual({
      runNumber: 1506,
      trailName: "Huaynaputina's Revenge",
      date: "2026-02-19",
      metro: "NoMa/Gallaudet U",
      metroLines: "Red Line",
    });
  });

  it("parses title with multiple metro lines", () => {
    const result = parseEwh3Title(
      "EWH3 #1503: Curmudgeons Trail, January 29th, 2026, Eastern Market (Blue, Orange, Silver)"
    );
    expect(result).toEqual({
      runNumber: 1503,
      trailName: "Curmudgeons Trail",
      date: "2026-01-29",
      metro: "Eastern Market",
      metroLines: "Blue, Orange, Silver",
    });
  });

  it("parses half-number trail", () => {
    const result = parseEwh3Title(
      "EWH3 #1499.5: Outgoing Misman Trail, January 8th, 2025, Navy Yard/Ballpark (Green)"
    );
    expect(result).toEqual({
      runNumber: 1499.5,
      trailName: "Outgoing Misman Trail",
      date: "2025-01-08",
      metro: "Navy Yard/Ballpark",
      metroLines: "Green",
    });
  });

  it("parses unnumbered title", () => {
    const result = parseEwh3Title(
      "EWH3 Orphan Christmas Trail, Dec 25 2025, Greenbelt (Green Line)"
    );
    expect(result).toEqual({
      runNumber: undefined,
      trailName: "Orphan Christmas Trail",
      date: "2025-12-25",
      metro: "Greenbelt",
      metroLines: "Green Line",
    });
  });

  it("parses title with trailing site name", () => {
    const result = parseEwh3Title(
      "EWH3 #1505: Roose Rips Fukov Farewell Trail, February 12, 2026, Navy Yard-Ball Park Metro (Green) – EWH3"
    );
    expect(result).toEqual({
      runNumber: 1505,
      trailName: "Roose Rips Fukov Farewell Trail",
      date: "2026-02-12",
      metro: "Navy Yard-Ball Park Metro",
      metroLines: "Green",
    });
  });

  it("returns null for unparseable title", () => {
    expect(parseEwh3Title("EWH3 Trash – AGM/Trail #1500")).toBeNull();
    expect(parseEwh3Title("Random unrelated text")).toBeNull();
  });
});

describe("parseEwh3Body", () => {
  it("extracts hares from body text", () => {
    const text = "When: 6:45 PM Thursday\nHares: Mongo & Lo Ho\nWhere: Dupont Circle";
    expect(parseEwh3Body(text).hares).toBe("Mongo & Lo Ho");
  });

  it("extracts on-after", () => {
    const text = "On After*: Problem Child (0.5 mi from End) – 1201 Half St SE";
    expect(parseEwh3Body(text).onAfter).toBe("Problem Child (0.5 mi from End) – 1201 Half St SE");
  });

  it("extracts end metro", () => {
    const text = "End Metro: Rhode Island Ave-Brentwood\nOn After: The Bar";
    expect(parseEwh3Body(text).endMetro).toBe("Rhode Island Ave-Brentwood");
  });

  it("handles multiple hares", () => {
    const text = "Hares: Roose Rips, Ha-Cum-On My Tatas, Ms. Nuttersworth\nWhere: Somewhere";
    expect(parseEwh3Body(text).hares).toBe("Roose Rips, Ha-Cum-On My Tatas, Ms. Nuttersworth");
  });

  it("does not match 'Share:' as 'Hare:' — extracts actual hares after Bike Share line", () => {
    const text = "Nearest Capital Bike Share: https://maps.app.goo.gl/abc123\nHares: Havana Lewinsky, Just Tommy, and Oh Hey! Not Gay\nTrail Details: stuff";
    expect(parseEwh3Body(text).hares).toBe("Havana Lewinsky, Just Tommy, and Oh Hey! Not Gay");
  });

  it("extracts hares when Bike Share has non-URL value", () => {
    const text = "Nearest Capital Bike Share: King St Metro North / Cameron St\nHares: Ha-Cum-On My Tatas & mystery hares\nTrail Details: stuff";
    expect(parseEwh3Body(text).hares).toBe("Ha-Cum-On My Tatas & mystery hares");
  });
});

describe("live posts, December 2026 audit", () => {
  it.each([
    ["EWH3 #1558: The Drunk Scientits Trail, Thursday, December 10, 2026, Foggy Bottom-GWU (Blue/Orange/Silver Line)", 1558, "The Drunk Scientits Trail", "2026-12-10", "Foggy Bottom-GWU"],
    ["EWH3 #1556: The (Wild) Turkey Day Trail, 11:00AM Thursday, November 26, 2026, Huntington Avenue (Yellow)", 1556, "The (Wild) Turkey Day Trail", "2026-11-26", "Huntington Avenue"],
    ["EWH3 #1533: The 5th Anal Glitter Trail: The Happiest Hash on Earth! August 27, 2026, 2026, Crystal City (Blue/Yellow)", 1533, "The 5th Anal Glitter Trail: The Happiest Hash on Earth!", "2026-08-27", "Crystal City"],
    ["EWH3 #1527: Will Squat for Friends Trail, 7/16/2026, 2026, Huntington Metro (Yellow Line)", 1527, "Will Squat for Friends Trail", "2026-07-16", "Huntington Metro"],
    ["EWH3 #1525: In-de-penis from Britain, 02Jul26, 2026, Virginia Square/GMU (Orange/Silver)", 1525, "In-de-penis from Britain", "2026-07-02", "Virginia Square/GMU"],
    ["EWH3 #1355: Friendship Slip n Slide!, 30 July, 2026, Rosslyn Metro (Orange/Silver/Blue Line)", 1355, "Friendship Slip n Slide!", "2026-07-30", "Rosslyn Metro"],
    ["EWH3 #1499 New Year, Newd Me!, January 1, 2025, Waterfront Metro (Green Line)", 1499, "New Year, Newd Me!", "2025-01-01", "Waterfront Metro"],
    ["EWH3 #1504: The O’LimpDicks ‘26 Trialz Trail, February 5th, 2026,Foggy Bottom (*Blue/Orange/Silver*)", 1504, "The O’LimpDicks ‘26 Trialz Trail", "2026-02-05", "Foggy Bottom"],
    ["EWH3 #1495: *(Wild) Turkey Day Trail*, November 27, 2025, Huntington Avenue (Yellow)", 1495, "(Wild) Turkey Day Trail", "2025-11-27", "Huntington Avenue"],
    ["EWH3 #1488: Life of A Showgirl (plus an Art Walk), 2 OCT 25, 2025, NoMa Gallaudet (Red Line)", 1488, "Life of A Showgirl (plus an Art Walk)", "2025-10-02", "NoMa Gallaudet"],
    ["EWH3 #1482 – The Kilted Hash/English Invasion of Scotland, August 21st 2025, Huntington Metro (Yellow)", 1482, "The Kilted Hash/English Invasion of Scotland", "2025-08-21", "Huntington Metro"],
  ])("reads the title %j (#3692)", (title, runNumber, trailName, date, metro) => {
    expect(parseEwh3Title(title)).toMatchObject({ runNumber, trailName, date, metro });
  });

  it.each(["EWH3 Trash #1509: SAINT PATRICK’S DAY TRAIL, March 12, 2026", "EWH3 Pub Crawl: 24 Carrot Magic 2026"])("skips %j", (title) => {
    expect(parseEwh3Title(title)).toBeNull();
  });

  it("uses the When date only when the title date does not fit the post (#3692)", () => {
    const published = new Date("2025-12-29T12:00:00");
    expect(resolveEwh3Date("2025-01-01", "6:45 PM Thursday, January 1st, 2026.", published)).toBe("2026-01-01");
    // #1525: the typo is under When this time.
    expect(resolveEwh3Date("2026-07-02", "6:45 PM Thursday, July 25, 2026.", new Date("2026-06-29T12:00:00"))).toBe("2026-07-02");
    expect(resolveEwh3Date("2025-01-01", undefined, published)).toBe("2025-01-01");
    // Posted on the day of the run.
    expect(resolveEwh3Date("2026-07-02", "July 25, 2026", new Date("2026-07-02T15:00:00"))).toBe("2026-07-02");
  });

  it.each([
    ["When: 11:00 a.m. Thursday, 26 November 2026. NOTE THE EARLY START TIME, YA JACKWAGON!", "11:00"],
    ["When: Special Start Time of 11AM, Thursday, December 25, 2025. Pack will be away right at 11:15 AM-ish", "11:00"],
    ["When: 6:45 PM Thursday, December 10, 2026. Pack will be away promptly at 7:15 PM", "18:45"],
    ["When: Pack away at 7:15pm, August 21st, 2025", undefined],
    ["Hares: Mongo", undefined],
  ])("reads the start time from %j (#3691)", (text, startTime) => {
    expect(parseEwh3Body(text).startTime).toBe(startTime);
  });

  it("reads #1558's trail fields (#3690)", () => {
    const body = parseEwh3Body(
      `Prelube: Tonic, 2036 G St NW
Trail Details:
– Runners: 2.1 miles first half / 2.26 miles second half
– Walkers: 1.06 miles first half / 0.94 miles second half
– Shiggy: 0.69
– Type: Trail is A to A’ (0.6 miles from End to Foggy Bottom Metro).
Rego: $10. Sign-up on Hash Rego is required if paying by card!
On After*: Marshall’s Bar – 2524 L St NW`,
    );
    expect(body).toMatchObject({
      prelube: "Tonic, 2036 G St NW",
      onAfter: "Marshall’s Bar – 2524 L St NW",
      cost: "$10",
      trailType: "A to A’",
      difficulty: null,
      shiggyNote: "0.69",
      trailLength: {
        trailLengthText:
          "Runners: 2.1 miles first half / 2.26 miles second half; Walkers: 1.06 miles first half / 0.94 miles second half",
        trailLengthMinMiles: null,
        trailLengthMaxMiles: null,
      },
    });
  });

  it("gives bounds for whole-trail lengths", () => {
    expect(parseEwh3Body("– Ballbuster: ~7.5 miles total\n– Runners: ~4.5 miles total\n– Walkers: ~2.2 miles total").trailLength).toMatchObject({
      trailLengthMinMiles: 2.2,
      trailLengthMaxMiles: 7.5,
    });
  });

  it.each([
    ["Shiggy: 2.69 (hills, rocks, roots)", 3, undefined],
    ["Shiggy: 1.69 for runners / 0.069 for walkers", null, "1.69 for runners / 0.069 for walkers"],
    ["Shiggy: 5.69 (bring real shoes)", null, "5.69 (bring real shoes)"],
    ["Hares: Mongo", undefined, undefined],
  ])("reads %j", (text, difficulty, shiggyNote) => {
    const body = parseEwh3Body(text);
    expect(body.difficulty).toBe(difficulty);
    expect(body.shiggyNote).toBe(shiggyNote);
  });

  it("clears an empty, 'None' or TBD venue and drops a map link", () => {
    expect(parseEwh3Body("Prelube: None\nOn After: TBD")).toMatchObject({ prelube: null, onAfter: null });
    expect(parseEwh3Body("Prelube:\nHares: Mongo").prelube).toBeNull();
    expect(parseEwh3Body("On After*: Problem Child https://maps.app.goo.gl/kNcp").onAfter).toBe("Problem Child");
    expect(parseEwh3Body("Hares: Mongo").onAfter).toBeUndefined();
  });
});

const SAMPLE_HTML = `
<!DOCTYPE html>
<html>
<body>
  <article class="post type-post">
    <h2 class="entry-title">
      <a href="https://www.ewh3.com/2026/02/16/ewh3-1506/">EWH3 #1506: Huaynaputina's Revenge, February 19, 2026, NoMa/Gallaudet U (Red Line)</a>
    </h2>
    <div class="entry-content">
      <p>When: 6:45 PM Thursday, Feb 19, 2026. Pack will be away right at 7:15 PM.</p>
      <p>Hares: Mongo &amp; Lo Ho</p>
      <p>Where: NoMa/Gallaudet U Metro</p>
      <p>End Metro: Rhode Island Ave-Brentwood</p>
      <p>On After*: The Dew Drop Inn</p>
    </div>
  </article>
  <article class="post type-post">
    <h2 class="entry-title">
      <a href="https://www.ewh3.com/2026/02/09/ewh3-1505/">EWH3 #1505: Roose Rips Fukov Farewell Trail, February 12, 2026, Navy Yard-Ball Park Metro (Green)</a>
    </h2>
    <div class="entry-content">
      <p>Hares: Roose Rips, Ha-Cum-On My Tatas</p>
      <p>On After*: Problem Child</p>
    </div>
  </article>
  <article class="post type-post">
    <h2 class="entry-title">
      <a href="https://www.ewh3.com/2026/01/10/ewh3-trash/">EWH3 Trash – AGM/Trail #1500</a>
    </h2>
    <div class="entry-content">
      <p>Post-run write-up, no event data.</p>
    </div>
  </article>
</body>
</html>`;

describe("EWH3Adapter (WordPress API path)", () => {
  let adapter: EWH3Adapter;

  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));
    adapter = new EWH3Adapter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("uses WordPress API when available and parses events", async () => {
    vi.mocked(wordpressApi.fetchWordPressPosts).mockResolvedValueOnce({
      posts: [
        {
          title: "EWH3 #1506: Huaynaputina's Revenge, February 19, 2026, NoMa/Gallaudet U (Red Line)",
          content: "<p>When: 6:45 PM Thursday</p><p>Hares: Mongo & Lo Ho</p><p>End Metro: Rhode Island Ave-Brentwood</p><p>On After*: The Dew Drop Inn</p>",
          url: "https://www.ewh3.com/2026/02/16/ewh3-1506/",
          date: "2026-02-16T12:00:00",
        },
        {
          title: "EWH3 Trash – AGM/Trail #1500",
          content: "<p>Post-run write-up, no event data.</p>",
          url: "https://www.ewh3.com/2026/01/10/ewh3-trash/",
          date: "2026-01-10T12:00:00",
        },
      ],
      fetchDurationMs: 150,
    });

    const result = await adapter.fetch({
      id: "test-ewh3",
      url: "https://www.ewh3.com/",
    } as never);

    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      date: "2026-02-19",
      kennelTags: ["ewh3"],
      runNumber: 1506,
      title: "Huaynaputina's Revenge",
      hares: "Mongo & Lo Ho",
      location: "NoMa/Gallaudet U (Red Line)",
      startTime: "18:45",
      sourceUrl: "https://www.ewh3.com/2026/02/16/ewh3-1506/",
    });

    expect(result.diagnosticContext).toMatchObject({
      fetchMethod: "wordpress-api",
      postsFound: 2,
      eventsParsed: 1,
    });

    // structureHash is not set for API path
    expect(result.structureHash).toBeUndefined();
  });

  const post = (title: string, content: string, date: string) => ({ title, content, date, url: `https://www.ewh3.com/${date}/` });
  const fetchPosts = async (...posts: ReturnType<typeof post>[]) => {
    vi.mocked(wordpressApi.fetchWordPressPosts).mockResolvedValueOnce({ posts, fetchDurationMs: 1 });
    return (await adapter.fetch({ id: "t", url: "https://www.ewh3.com/" } as never, { days: 365 })).events;
  };

  it.each([
    ["Eisenhower (Yellow)", 38.80034, -77.07113],
    ["King Street (Blue/Yellow)", 38.80653, -77.06105],
    ["Potomac Ave (Blue/Orange/Silver Line)", 38.8813, -76.9852],
    ["Potomac Yard Metro (Blue/Yellow)", undefined, undefined],
    ["Foggy Bottom (Blue)", undefined, undefined],
  ])("pins %s only when the map misplaces that name", async (metro, latitude, longitude) => {
    const [event] = await fetchPosts(
      post(`EWH3 #1552: Trick or Treat Trail, Thursday, October 29th, 2026, ${metro}`, "", "2026-10-26T12:00:00"),
    );
    expect(event.location).toBe(metro);
    expect([event.latitude, event.longitude]).toEqual([latitude, longitude]);
  });

  it("never uses a bare metro line as the venue (#3697)", async () => {
    const [event] = await fetchPosts(
      post(
        "EWH3 #1549: Red Dress Pre-lube Trail, Thursday, October 8th, 2026, Red Line",
        "<p>When/Where for BALLBUSTER: Check-in starts at 5:30pm (updated time!) Thursday, October 8th, 2026 in Dupont Circle.</p><p>When/Where for RUNNER/WALKER: Check-in starts at 6:45pm Thursday, October 8th, 2026 at Cleveland Park (follow marks to start). Pack will be away promptly at 7:15pm</p>",
        "2026-10-05T12:00:00",
      ),
    );
    expect(event).toMatchObject({ location: "Cleveland Park", startTime: "18:45" });
  });

  it("drops a mistyped run number and a half number, and keeps the runs", async () => {
    const events = await fetchPosts(
      post("EWH3 #1502: The Shit Show, January 22, 2026, Petworth (Green)", "", "2026-01-19T12:00:00"),
      post("EWH3 #1355: Slip n Slide!, 15 January, 2026, Rosslyn (Blue)", "", "2026-01-12T12:00:00"),
      post("EWH3 #1499.5: Outgoing Misman Trail, January 8th, 2025, Navy Yard/Ballpark (Green)", "<p>When: 6:45 PM Thursday, January 8th, 2026.</p>", "2026-01-06T12:00:00"),
      post("EWH3 #1501: Incumming MisMan Trail, January 15, 2026, King St (Blue)", "", "2026-01-11T12:00:00"),
    );
    expect(events.map((e) => [e.date, e.runNumber])).toEqual([
      ["2026-01-22", 1502],
      ["2026-01-15", undefined],
      ["2026-01-08", undefined],
      ["2026-01-15", 1501],
    ]);
  });

  it("skips unparseable posts via WordPress API", async () => {
    vi.mocked(wordpressApi.fetchWordPressPosts).mockResolvedValueOnce({
      posts: [
        {
          title: "EWH3 #1506: Huaynaputina's Revenge, February 19, 2026, NoMa/Gallaudet U (Red Line)",
          content: "<p>Hares: Mongo</p>",
          url: "https://www.ewh3.com/post1/",
          date: "2026-02-16T00:00:00",
        },
        {
          title: "Random non-trail post",
          content: "<p>Not a trail announcement</p>",
          url: "https://www.ewh3.com/post2/",
          date: "2026-01-01T00:00:00",
        },
      ],
      fetchDurationMs: 100,
    });

    const result = await adapter.fetch({
      id: "test-ewh3",
      url: "https://www.ewh3.com/",
    } as never);

    expect(result.events).toHaveLength(1);
    expect(result.diagnosticContext).toMatchObject({
      postsFound: 2,
      eventsParsed: 1,
    });
  });
});

describe("EWH3Adapter (HTML fallback path)", () => {
  let adapter: EWH3Adapter;

  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));
    adapter = new EWH3Adapter();
    // Make WordPress API return error to trigger HTML fallback
    vi.mocked(wordpressApi.fetchWordPressPosts).mockResolvedValue({
      posts: [],
      error: { message: "WordPress API HTTP 403: Forbidden", status: 403 },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("falls back to HTML scrape and parses events", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_HTML, { status: 200 }),
    );

    const result = await adapter.fetch({
      id: "test-ewh3",
      url: "https://www.ewh3.com/",
    } as never);

    expect(result.errors).toHaveLength(0);
    expect(result.events).toHaveLength(2); // Trash post is skipped (no parseable date)

    // First event
    expect(result.events[0]).toMatchObject({
      date: "2026-02-19",
      kennelTags: ["ewh3"],
      runNumber: 1506,
      title: "Huaynaputina's Revenge",
      hares: "Mongo & Lo Ho",
      location: "NoMa/Gallaudet U (Red Line)",
      startTime: "18:45",
      sourceUrl: "https://www.ewh3.com/2026/02/16/ewh3-1506/",
    });

    // Second event
    expect(result.events[1]).toMatchObject({
      date: "2026-02-12",
      kennelTags: ["ewh3"],
      runNumber: 1505,
      title: "Roose Rips Fukov Farewell Trail",
      hares: "Roose Rips, Ha-Cum-On My Tatas",
      startTime: "18:45",
    });

    expect(result.diagnosticContext).toMatchObject({
      fetchMethod: "html-scrape",
    });
  });

  it("returns fetch error on HTTP failure", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Forbidden", { status: 403 }) as never
    );

    const result = await adapter.fetch({
      id: "test-ewh3",
      url: "https://www.ewh3.com/",
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });
});
