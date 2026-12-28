import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// fetchHTMLPage (real) calls safeFetch, which does a DNS SSRF check — mock the
// safe-fetch seam so the fetch() tests stay offline (matches mijas-hash).
vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
import { safeFetch } from "@/adapters/safe-fetch";
import {
  parseStartTime,
  parseRunLine,
  groupRunRows,
  detailsBelow,
  AucklandHashAdapter,
} from "./auckland-hash";

const mockSafeFetch = vi.mocked(safeFetch);

// Reference date inside the source's window — keeps year-inference deterministic
// alongside chrono's explicit-year fast-path ("1 Jun 26" → 2026-06-01).
const REF = new Date("2026-05-30T00:00:00Z");

describe("parseStartTime", () => {
  it.each([
    ["King's Birthday, 4pm Start. Pakuranga Sailing Club", "16:00"],
    ["start 7:30pm at the pub", "19:30"],
    ["meet 12pm noon", "12:00"],
    ["midnight 12am kickoff", "00:00"],
  ])("parses a stated time from %j -> %s", (notes, expected) => {
    expect(parseStartTime(notes)).toBe(expected);
  });

  it.each([
    ["29i James street, Glenfield"], // street number, no meridiem
    ["Spicy Bites Indian Restaurant: 7 Litten Road, Cockle Bay"],
    ["Venue TBC"],
    [""],
  ])("defaults to 18:30 when no am/pm marker is present (%j)", (notes) => {
    expect(parseStartTime(notes)).toBe("18:30");
  });
});

describe("parseRunLine", () => {
  it("parses a tab-delimited row (date / hare / venue)", () => {
    const event = parseRunLine("8-Jun-26\tRevs\t29i James street, Glenfield", REF);
    expect(event).not.toBeNull();
    expect(event!.date).toBe("2026-06-08");
    expect(event!.kennelTags).toEqual(["ah3-nz"]);
    expect(event!.hares).toBe("Revs");
    expect(event!.location).toBe("29i James street, Glenfield");
    expect(event!.startTime).toBe("18:30");
    expect(event!.title).toBe("Run w/ Revs");
  });

  it("keeps multi-word hares intact via the tab delimiter (no greedy split)", () => {
    const event = parseRunLine("15-Jun-26\tLoose Change\t37 Waimoko Glen, Swanson", REF);
    expect(event!.hares).toBe("Loose Change");
    expect(event!.location).toBe("37 Waimoko Glen, Swanson");
  });

  it("applies a stated time override from the notes (4pm Start -> 16:00)", () => {
    const event = parseRunLine(
      "1-Jun-26\t   POY\tKing's Birthday, 4pm Start. Pakuranga Sailing Club, Bramley Drive",
      REF,
    );
    expect(event!.date).toBe("2026-06-01");
    expect(event!.hares).toBe("POY");
    expect(event!.startTime).toBe("16:00");
    expect(event!.location).toContain("Bramley Drive");
  });

  it("treats 'Venue TBC' as no location (explicit null clear)", () => {
    const event = parseRunLine("22-Jun-26\tHard to Port\tVenue TBC", REF);
    expect(event!.location).toBeNull();
    expect(event!.hares).toBe("Hard to Port");
  });

  it("treats the 'Hare Wanted' placeholder as no hare (and no title)", () => {
    const event = parseRunLine("6-Jul-26\t         Hare Wanted\t", REF);
    expect(event!.hares).toBeUndefined();
    expect(event!.location).toBeNull();
    expect(event!.title).toBeUndefined();
  });

  it("synthesizes a 'Run w/ <Hare>' title from the hare; no run number (#1964)", () => {
    const event = parseRunLine("13-Jul-26\tLoose Change\t37 Waimoko Glen, Swanson", REF);
    expect(event!.title).toBe("Run w/ Loose Change");
    expect(event!.runNumber).toBeUndefined();
  });

  // #3632: the kennel repeats the day and gives the time in front of the venue.
  it("reads the venue behind a day and a time, and the notes after it", () => {
    const event = parseRunLine(
      "26-Dec-26\tRevs\t26 December (Boxing day), 4pm Chelsea Sugar works tennis court (the usual spot) BYOB (bring your own booze!) $5 towards the kitty",
      REF,
    );
    expect(event).toMatchObject({
      date: "2026-12-26",
      startTime: "16:00",
      hares: "Revs",
      location: "Chelsea Sugar works tennis court (the usual spot)",
      description: "BYOB (bring your own booze!) $5 towards the kitty",
    });
  });

  it.each([
    ["King's Birthday, 4pm Start. Pakuranga Sailing Club, Bramley Drive", "Pakuranga Sailing Club, Bramley Drive"],
    ["4pm Start. New Lynn RSA", "New Lynn RSA"],
    ["Labour Day Run, New Lynn RSA - 4pm Start. All Hashes Invited", "Labour Day Run, New Lynn RSA - 4pm Start. All Hashes Invited"],
    ["154 Campbell Rd, One Tree Hill", "154 Campbell Rd, One Tree Hill"],
  ])("takes the venue from '%s'", (cell, location) => {
    const event = parseRunLine(`1-Jun-26\tPOY\t${cell}`, REF);
    expect(event).toMatchObject({ location });
    expect(event).not.toHaveProperty("description");
  });

  it("takes an event name in the hare cell for the title, not for a hare", () => {
    expect(parseRunLine("1-Feb-27      Auckland Anniversary Day - Hare Wanted", REF)).toMatchObject({
      title: "Auckland Anniversary Day", hares: null, location: null, startTime: "18:30",
    });
  });

  it("reads the meeting point of a row with its details below", () => {
    const text = [
      "30-Jan-27\tRAT Run\tSee Details Below:",
      "",
      "Special Event – The RAT Run #4",
      "Meeting Point: Waitemata Station (Downtown)  - BEFORE 10:00 am",
      "Travel by rail on 10:10 train",
      "1-Feb-27\tViolet\t154 Campbell Rd",
    ].join("\n");
    const [ratRun, next] = groupRunRows(text);
    expect(parseRunLine(ratRun, REF, "https://x.com", detailsBelow(text, ratRun))).toMatchObject({
      title: "RAT Run", hares: null, location: "Waitemata Station (Downtown)", startTime: "10:00",
    });
    expect(detailsBelow(text, next)).toBe("");
    expect(parseRunLine(ratRun, REF)).toMatchObject({ location: null, startTime: "18:30" });
  });

  it("returns null when the leading token is not a date", () => {
    expect(parseRunLine("Upcoming Runs (visitors always welcome):", REF)).toBeNull();
  });

  it("fails loud (null) on delimiter drift — single-space rows are unrecoverable", () => {
    // Single spaces are ambiguous (a multi-word hare is indistinguishable from a
    // hare+venue), so these stay null and the caller records an error rather than
    // mis-binding the venue as the hare.
    expect(parseRunLine("8-Jun-26 Revs 29i James street, Glenfield", REF)).toBeNull();
    expect(parseRunLine("8-Jun-26\tRevs 29i James street", REF)).toBeNull();
  });

  it("splits a two-field row whose hare and venue are joined by ' - ' (Nov 2026)", () => {
    const event = parseRunLine("23-Nov-26\tDio - 61A Holly Street, Avondale", new Date("2026-11-08T00:00:00Z"));
    expect(event).toMatchObject({ date: "2026-11-23", hares: "Dio", location: "61A Holly Street, Avondale" });
  });

  it("drops a stray dash in front of the venue", () => {
    const event = parseRunLine("16-Nov-26\tChina & Shakespeare\t- 49 Sprott Rd., Kohimarama", new Date("2026-11-08T00:00:00Z"));
    expect(event).toMatchObject({ hares: "China & Shakespeare", location: "49 Sprott Rd., Kohimarama" });
  });

  it("recovers a space-delimited row when fields are separated by 2+ spaces (#2558)", () => {
    // The source is hand-edited; some rows use runs of spaces instead of tabs.
    // A 2+-space gap is an unambiguous field delimiter (multi-word hares use
    // single spaces), so date/hare/venue must still resolve correctly.
    const event = parseRunLine(
      "24-Aug-26      Butcher  6 Waterstone Way, Henderson. Birthday Run",
      REF,
    );
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("Butcher");
    expect(event!.location).toBe("6 Waterstone Way, Henderson. Birthday Run");
  });
});

describe("groupRunRows", () => {
  it("folds a wrapped continuation venue back into its date row", () => {
    const text = [
      "29-Jun-26\tTin Arse\tSpicy Bites Indian Restaurant: 7 Litten Road,  ",
      "                           Cockle Bay, Howick",
    ].join("\n");
    const rows = groupRunRows(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("Cockle Bay, Howick");
  });

  it("does NOT append trailing junk (a stray '- ' after a blank line)", () => {
    const text = ["13-Jul-26\tLoose Change\t37 Waimoko Glen, Swanson", "", "- "].join("\n");
    const rows = groupRunRows(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toBe("13-Jul-26\tLoose Change\t37 Waimoko Glen, Swanson");
  });
});

// Faithful slice of the live Rocketspark homepage: the run list is a Draft.js
// content block (`.public-DraftEditor-content`) whose text nodes are usually
// TAB-delimited (`<date>\t<hare>\t<venue>`), with wrapped continuation lines and
// trailing junk. The source is hand-edited, so some rows separate fields with
// runs of spaces instead of tabs (the 24-Jun row below mirrors the live
// "24-Aug-26      Butcher  6 Waterstone Way …" case from #2558). A second decoy
// block proves the "Upcoming Runs" selector.
const RUN_BLOCK = [
  "Upcoming Runs (visitors always welcome):",
  "1-Jun-26\t         POY\tKing's Birthday, 4pm Start. Pakuranga Sailing",
  "                          Club, Bramley Drive (Joint Run With Auckland Hussies)",
  "",
  "8-Jun-26\tRevs\t29i James street, Glenfield",
  "15-Jun-26\tLoose Change\t37 Waimoko Glen, Swanson ",
  "22-Jun-26\tHard to Port\tVenue TBC",
  "24-Jun-26      Butcher  6 Waterstone Way, Henderson. Birthday Run",
  "29-Jun-26\tTin Arse\tSpicy Bites Indian Restaurant: 7 Litten Road,  ",
  "                           Cockle Bay, Howick",
  "6-Jul-26\t         Hare Wanted\t",
  "13-Jul-26\t         Loose Change\t37 Waimoko Glen, Swanson ",
  "\t",
  " ",
  "- ",
].join("\n");

const SAMPLE_HTML = `<!doctype html><html><body>
<section><div class="public-DraftEditor-content"><div data-contents="true"><h2><span data-text="true">${RUN_BLOCK}</span></h2></div></div></section>
<section><div class="public-DraftEditor-content"><div data-contents="true"><h2><span data-text="true">About Auckland Hash — founded 25 August 1970, NZ's oldest hash club.</span></h2></div></div></section>
</body></html>`;

// URL is mocked (safeFetch is stubbed) so it never hits the network — https
// here keeps it off SonarCloud's http hotspot list; the real seeded source URL
// is http (the upstream site serves no https).
const FETCH_SOURCE = { id: "test", url: "https://www.aucklandhashhouseharriers.co.nz/" } as never;
const runFetch = () => new AucklandHashAdapter().fetch(FETCH_SOURCE);

describe("AucklandHashAdapter.fetch", () => {
  beforeEach(() => {
    // Pin only Date (fetch is mocked) so the ±days window + year inference stay
    // deterministic and the test doesn't rot at a date boundary.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T00:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    mockSafeFetch.mockReset();
  });

  it("parses all upcoming runs (tab- and space-delimited) and resolves all to ah3-nz", async () => {
    mockSafeFetch.mockResolvedValueOnce(new Response(SAMPLE_HTML, { status: 200 }));

    const result = await runFetch();

    expect(result.errors).toHaveLength(0);
    expect(result.structureHash).toBeDefined();
    expect(result.events).toHaveLength(8);
    expect(result.events.every((e) => e.kennelTags[0] === "ah3-nz")).toBe(true);

    const byDate = Object.fromEntries(result.events.map((e) => [e.date, e]));
    expect(byDate["2026-06-01"].hares).toBe("POY");
    expect(byDate["2026-06-01"].startTime).toBe("16:00"); // "4pm Start" override
    expect(byDate["2026-06-01"].location).toContain("Bramley Drive"); // wrapped venue folded in
    expect(byDate["2026-06-08"].hares).toBe("Revs");
    expect(byDate["2026-06-08"].startTime).toBe("18:30"); // default
    expect(byDate["2026-06-15"].hares).toBe("Loose Change"); // multi-word hare
    expect(byDate["2026-06-22"].location).toBeNull(); // Venue TBC → explicit clear
    expect(byDate["2026-06-24"].hares).toBe("Butcher"); // space-delimited row (#2558)
    expect(byDate["2026-06-24"].location).toBe("6 Waterstone Way, Henderson. Birthday Run");
    expect(byDate["2026-07-06"].hares).toBeUndefined(); // Hare Wanted placeholder
  });

  it("parses the live Nov 2026 page, including the ' - ' joined row", async () => {
    vi.setSystemTime(new Date("2026-11-10T00:00:00Z"));
    // Upcoming Runs block of the live homepage, 2026-11-10 (Special Event text, which
    // carries a contact phone number, cut off).
    const live = readFileSync(path.join(__dirname, "fixtures/auckland-h3-upcoming-2026-11-10.html.fixture"), "utf8");
    mockSafeFetch.mockResolvedValueOnce(new Response(live, { status: 200 }));

    const result = await runFetch();

    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.hares, e.location])).toEqual([
      ["2026-11-09", "Mr Big", "10 Crown Lynn Place, New Lynn"],
      ["2026-11-16", "China & Shakespeare", "49 Sprott Rd., Kohimarama"],
      ["2026-11-23", "Dio", "61A Holly Street, Avondale"],
    ]);
  });

  it("surfaces a parse error (blocks reconcile) when a run row loses its tabs", async () => {
    // One good 3-field row + one date-led row whose tabs drifted to spaces.
    const html = `<!doctype html><html><body>
<div class="public-DraftEditor-content"><div data-contents="true"><h2><span data-text="true">Upcoming Runs:
8-Jun-26\tRevs\t29i James street, Glenfield
15-Jun-26 Loose Change 37 Waimoko Glen, Swanson</span></h2></div></div>
</body></html>`;
    mockSafeFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await runFetch();

    // The good row parses; the drifted row surfaces in errors[] so scrape.ts
    // (events>0 && errors===0) will NOT run the destructive reconcile.
    expect(result.events).toHaveLength(1);
    expect(result.events[0].date).toBe("2026-06-08");
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errorDetails?.parse?.length).toBeGreaterThan(0);
  });

  it("fails loud (no silent empty ingest) when the Upcoming Runs block has no rows", async () => {
    const html = `<!doctype html><html><body>
<div class="public-DraftEditor-content"><div data-contents="true"><h2><span data-text="true">Upcoming Runs: see Facebook for details.</span></h2></div></div>
</body></html>`;
    mockSafeFetch.mockResolvedValueOnce(new Response(html, { status: 200 }));

    const result = await runFetch();

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errorDetails?.parse?.length).toBeGreaterThan(0);
  });

  it.each([
    [
      "HTTP error",
      () => mockSafeFetch.mockResolvedValueOnce(
        new Response("Forbidden", { status: 403, statusText: "Forbidden" }),
      ),
      (r: Awaited<ReturnType<typeof runFetch>>) =>
        expect(r.errorDetails?.fetch?.[0].status).toBe(403),
    ],
    [
      "network failure",
      () => mockSafeFetch.mockRejectedValueOnce(new Error("Network error")),
      (r: Awaited<ReturnType<typeof runFetch>>) =>
        expect(r.errorDetails?.fetch).toHaveLength(1),
    ],
  ])("returns a fetch error on %s", async (_label, arrange, assertDetail) => {
    arrange();
    const result = await runFetch();
    expect(result.events).toHaveLength(0);
    assertDetail(result);
  });
});
