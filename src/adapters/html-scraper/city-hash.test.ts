import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseMakesweatEvent, CityHashAdapter, type MakesweatEvent } from "./city-hash";

vi.mock("../safe-fetch", async (original) => ({ ...(await original<typeof import("../safe-fetch")>()), safeFetch: vi.fn() }));
import { safeFetch } from "../safe-fetch";

const SOURCE_URL = "https://makesweat.com/cityhash#hashes";

/** Run #1953 as makesweat.com's feed served it on 22 Dec 2026. */
const RUN_1953: MakesweatEvent = {
  EventID: "313089",
  Title: "City Hash R*n #1953",
  StartTime: "2026-12-22 19:00:00",
  tz: "Europe/London",
  Venue: "The Edgar Wallace",
  Address: "40 Essex St, Temple, London ",
  Postcode: "WC2R 3JE",
  Ptransport: "Temple",
  Vnotes: "",
  Description: "<p>Hare: Sort Yourself out\u00a0</p>\n\n<p>Pub - Edgar Wallace</p>\n\n<p>Station - Temple</p>\n",
};
const NO_VENUE = { Venue: "TBA", Address: "", Postcode: "", Ptransport: "", Vnotes: "" };

const parse = (over: Partial<MakesweatEvent> = {}) => parseMakesweatEvent({ ...RUN_1953, ...over }, SOURCE_URL);

describe("parseMakesweatEvent", () => {
  it("reads a run with full venue data", () => {
    expect(parse()).toEqual({
      date: "2026-12-22",
      kennelTags: ["cityh3"],
      runNumber: 1953,
      title: "City Hash Run #1953",
      hares: "Sort Yourself out",
      location: "The Edgar Wallace, 40 Essex St, Temple, London, WC2R 3JE",
      startTime: "19:00",
      sourceUrl: SOURCE_URL,
      description: "Nearest station: Temple",
      externalLinks: [{ url: "https://makesweat.com/event.html?id=313089", label: "Makesweat" }],
    });
  });

  it("converts the UTC start time to London time in summer", () => {
    expect(parse({ StartTime: "2026-07-07 18:00:00" })).toMatchObject({ date: "2026-07-07", startTime: "19:00" });
  });

  it("keeps the theme in the title", () => {
    expect(parse({ Title: "City Hash R*n #1912 International Women's Day @ The Old Star" })?.title)
      .toBe("City Hash Run #1912 - International Women's Day");
  });

  it("adds the venue notes to the description", () => {
    expect(parse({ Ptransport: "Old Street", Vnotes: "Nearest Tube is Old Street, Northern Line" })?.description)
      .toBe("Nearest station: Old Street. Nearest Tube is Old Street, Northern Line");
  });

  it.each(["TBA", "TBC", "", null])("has no location when the venue is %j", (Venue) => {
    expect(parse({ ...NO_VENUE, Venue })?.location).toBeUndefined();
  });

  it("does not repeat a postcode the venue name already has", () => {
    expect(parse({ Venue: "Old Star, London E8 2HG", Address: "66 Broadway", Postcode: "E8 2HG" })?.location)
      .toBe("Old Star, London E8 2HG, 66 Broadway");
  });

  it("splits a postcode jammed against the venue name", () => {
    expect(parse({
      Venue: "The Duke of EdinburghSW9 8AG", Address: "204 Ferndale Rd, Brixton, London", Postcode: "SW9 8AG",
    })?.location).toBe("The Duke of Edinburgh, 204 Ferndale Rd, Brixton, London, SW9 8AG");
  });

  // CTA hare text goes through as is: the merge's sanitizeHares recognizes it and
  // clears a stale hare, which `undefined` would keep (#726, #949, #963, #3332).
  it.each([
    ["<p>Hare: 3 Ways</p>\n\n<p>Pub - TBA</p>", "3 Ways"],
    ["<p>LIVE Hare - Robocock</p>\n\n<p>Pub - The Prince of Wales</p>", "Robocock"],
    ["Hares - Zippy and Bungle<br>Pub - The Eagle", "Zippy and Bungle"],
    ["<p>Hare - Hare Needed! Please contact Full Load</p>", "Hare Needed! Please contact Full Load"],
    ["<p>Hare - We need a Hare, Contact Full Load!</p>", "We need a Hare, Contact Full Load!"],
    // A hare label with nothing after it clears too: an empty string, not undefined.
    ["<p>Hare - </p>", ""],
    // No hare line, only a request for one: clear any hare listed before.
    ["<p>Hare needed contact the hareraiser</p>\n\n<p>Pub - The Bishops Finger</p>", null],
    ["<p>Pub - TBA</p>\n\n<p>Station - TBA</p>", undefined],
  ])("reads hares from %j", (Description, expected) => {
    expect(parse({ Description })?.hares).toBe(expected);
  });

  it("returns null for an unreadable start time", () => {
    expect(parse({ StartTime: "soon" })).toBeNull();
  });
});

describe("CityHashAdapter.fetch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const scrape = (body: unknown, status = 200) => {
    vi.mocked(safeFetch).mockReset().mockResolvedValue(
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
    );
    return new CityHashAdapter().fetch({ url: SOURCE_URL } as never, { days: 90 });
  };

  it("asks the feed for the club's runs from yesterday to the end of the window", async () => {
    const result = await scrape([RUN_1953]);
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.runNumber)).toEqual([1953]);
    const url = new URL(vi.mocked(safeFetch).mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://makesweat.com/service/event_m.php");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      listevents: "1", clubid: "5", start: "2026-12-21 12:00:00", end: "2027-03-22 12:00:00",
    });
  });

  it.each([
    ["an empty list", [], 200],
    ["an object", { success: false }, 200],
    ["an HTML page", "<!DOCTYPE html>", 200],
    ["403", "Forbidden", 403],
  ])("reports %s as a failed fetch, not as zero runs", async (_name, body, status) => {
    const result = await scrape(body, status);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining("City Hash feed fetch failed")]);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });

  it("reports a malformed run without its attendees, and keeps the others", async () => {
    const result = await scrape([RUN_1953, { EventID: "1", Title: "City Hash R*n #1", Attendees: "Private Name:1:0" }]);
    expect(result.events).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("Private Name");
  });
});

describe("a theme line in the description (#3333)", () => {
  const withLines = (...lines: string[]) => parse({ Description: lines.map((l) => `<p>${l}</p>`).join("\n\n") + "\n" });

  it("puts a 'Theme: …' line in the title (run #1958 on 28 Dec 2026)", () => {
    const event = parse({
      Title: "City Hash R*n #1958",
      Description: "<p>Hare: 50 Shades</p>\n\n<p>Pub - TBA</p>\n\n<p>Station - TBA</p>\n\n<p>Theme: Burns night</p>\n",
    });
    expect(event?.title).toBe("City Hash Run #1958 - Burns night");
    expect(event?.hares).toBe("50 Shades");
  });

  it("reads 'Theme - …' with a dash and a non-breaking space", () => {
    expect(withLines("Hare: Sort Yourself out\u00a0", "Theme -\u00a0Santas Express Delivery R*n")?.title)
      .toBe("City Hash Run #1953 - Santas Express Delivery R*n");
  });

  it("drops quotes around the theme", () => {
    expect(withLines("Hares: Hole in one &amp; Oktoberflesh", 'Theme: "Finance Bros"')?.title)
      .toBe("City Hash Run #1953 - Finance Bros");
  });

  it("keeps the card title's theme when it has one", () => {
    const event = parse({
      Title: "City Hash R*n #1953 Christmas Special",
      Description: "<p>Hare: Sort Yourself out</p>\n\n<p>Theme: Santa</p>\n",
    });
    expect(event?.title).toBe("City Hash Run #1953 - Christmas Special");
  });

  it("leaves the title bare for no theme line or a placeholder", () => {
    expect(parse()?.title).toBe("City Hash Run #1953");
    expect(withLines("Hare: Sort Yourself out", "Theme: TBC")?.title).toBe("City Hash Run #1953");
    expect(withLines("Hare: Sort Yourself out", "Theme:")?.title).toBe("City Hash Run #1953");
    // A blank theme does not take the next line.
    expect(withLines("Hare: Sort Yourself out", "Theme:", "Station - Bank")?.title).toBe("City Hash Run #1953");
  });

  it("ignores the word inside a sentence", () => {
    expect(withLines("Hare: Sort Yourself out", "No theme: just beer")?.title).toBe("City Hash Run #1953");
  });
});
