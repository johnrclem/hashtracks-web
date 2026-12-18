import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import {
  BangkokBikersAdapter,
  buildWeekendEvents,
  parseRideOffTime,
  parseDetailDates,
  splitHareList,
  parseWeekendCards,
  parseWeekendDetail,
} from "./bangkok-bikers";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({ generateStructureHash: vi.fn(() => "mock-hash-bhhb") }));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const BASE = "https://www.bangkokbikehash.org";

function card(h3: string, h5: string, label: string, hares: string, href: string): string {
  return `<div class="col-md-3 col-sm-6">
    <div class="single-plan text-center">
      <div class="plan-name">
        <h3 class="">${h3}</h3>
        <h5>${h5}</h5>
      </div>
      ${label}
      <div class="plan-description">
        <ul class="plan-features">
          <li class="footer"><p>
            ${hares}
          </p></li>
          <li>
          </li>
        </ul>
      </div>
        <a class="main" href="${href}">Details</a>
    </div>
  </div>`;
}

function listPage(title: string, cards: string[]): string {
  return `<html><body>
<section class="about-us"><header class="section-heading text-center"><h2 class="title-text">${title}</h2></header></section>
<section class="subscription hash-weekends"><div class="container"><div class="row">
${cards.join("\n")}
</div></div></section></body></html>`;
}

/** /hash_weekends/upcoming on 8 Dec 2026 (two of its four cards). */
const UPCOMING_HTML = listPage("Upcoming events", [
  card("Dec 2026", "Nong Chok", "724",
    "Straker &#39;Dog Food&#39; C, William &#39;Slippery Crack&#39; H, Kung R, and Matt &#39;Rear Penetration&#39; B",
    "/hash_weekends/590-Dec-2026-The%20Barn%20Coffee"),
  card("Jan 2027", "Petchaburi", "AGM 725 / 726",
    "Kim &#39;Bacteria Butt&#39; H and Thomas &#39;Beyond Venereal&#39; W",
    "/hash_weekends/591-Jan-2027-Leaves%20Valley%20Resort%20"),
]);

/** /hash_weekends/archives?year=2026 (two of its cards). */
const ARCHIVE_2026_HTML = listPage("2026 Archives", [
  card("Jan 2026", "Petchaburi", "AGM 698/699/700",
    "Thomas &#39;Beyond Venereal&#39; W, Kim &#39;Bacteria Butt&#39; H, and Oliver S",
    "/hash_weekends/578-Jan-2026-Leaves%20Valley%20Resort%20"),
  card("Feb 2026", "Mae Taeng, Chiang Mai", "701 / 702", "Tom &#39;Mother Trucker&#39; I",
    "/hash_weekends/580-Feb-2026-Chiang%20Mai%20-Butsaba%20Garden%20Resort"),
]);

function detailPage(opts: { h2: string; h4: string; venue: string; expect: string; directions?: string }): string {
  return `<html><body>
<section class="success-story"><div class="container">
  <div class="row"><header class="section-heading text-center">
    <h2 class="title-text">${opts.h2}</h2>
    <h4>${opts.h4}</h4>
  </header></div>
  <div class="row">
    <div class="col-md-4"><div class="single-story text-center">
      <div class="success-title"><i class="fa fa-bed"></i>
        <h4><a href="/locations/147">${opts.venue}</a></h4></div>
      <p><p>Lunch available.</p></p>
      <h3>Resort details</h3>
      <p>Phone number: 032 494 202</p>
      <p>Email: resort@example.com</p>
    </div></div>
    <div class="col-md-4"><div class="single-story text-center">
      <div class="success-title"><i class="fa fa-calendar"></i><h4>Booking</h4></div>
      <h3>Rooms</h3><p><p>1 DAY HASH</p></p>
    </div></div>
    <div class="col-md-4"><div class="single-story text-center">
      <div class="success-title"><i class="fa fa-bicycle"></i><h4>The rides</h4></div>
      <h3>Hares</h3>
      <p>Someone</p>
      <h3>What to expect?</h3>
      <p>${opts.expect}</p>
      <br>
    </div></div>
  </div>
</div></section>
${opts.directions ?? ""}
</body></html>`;
}

/** Weekend 590 (Sun 13 Dec 2026), with the Misdirections block and the route map. */
const DETAIL_590 = detailPage({
  h2: "Dec 2026",
  h4: "Nong Chok, Sun 13 Dec 2026",
  venue: "The Barn Coffee",
  expect: `<p>This is a 1 day hash on SUNDAY.    </p>

<p>Distance: Standard: 39km, shortcut: 27km, FRB: 48km</p>`,
  directions: `<section class="about-us" id="directions"><div class="container"><div class="row">
  <div class="mb-30 mb-45 col-md-4">
    <header class="section-heading"><h2 class="title-text">Misdirections</h2></header>
    <p><p><a href="https://maps.app.goo.gl/BHpg2yX75b3fiaP19" rel="nofollow" target="_blank">https://maps.app.goo.gl/BHpg2yX75b3fiaP19</a></p>
<p>Address: 26/5 Lam Sai, Lam Luk Ka District, Pathum Thani 12150</p>
 </p>
  </div>
  <div class="col-md-8"><section class="next-ride" id="next-ride">
    <div class="google-map">
      <div id="gmap" class="gmap" data-type="directions" data-locations="[{&quot;lat&quot;:&quot;13.736467&quot;,&quot;lon&quot;:&quot;100.561207&quot;,&quot;title&quot;:&quot;Bangkok&quot;},{&quot;lat&quot;:&quot;13.9512100000&quot;,&quot;lon&quot;:&quot;100.8436191536&quot;,&quot;title&quot;:&quot;The Barn Coffee&quot;}]"></div>
    </div>
    <a class="btn btn-trans btn-md" target="_blank" href="https://google.com/maps/dir/13.736548,100.561182/13.9512100000,100.8436191536">Open in Google Maps</a>
  </section></div>
</div></div></section>`,
});

/** Weekend 591 (30/31 Jan 2027, AGM). */
const DETAIL_591 = detailPage({
  h2: "Jan 2027",
  h4: "Petchaburi, 30/31 Jan 2027",
  venue: "Leaves Valley Resort ",
  expect: "<p>AGM details coming soon</p>\n ",
});

/** Weekend 578 (Sat 31 Jan 2026, three run numbers on one day). */
const DETAIL_578 = detailPage({
  h2: "Jan 2026",
  h4: "Petchaburi, Sat 31 Jan 2026",
  venue: "Leaves Valley Resort ",
  expect: "<p>The AGM weekend.</p>",
});

/** Weekend 580 (07/08 Feb 2026). */
const DETAIL_580 = detailPage({
  h2: "Feb 2026",
  h4: "Mae Taeng, Chiang Mai, 07/08 Feb 2026",
  venue: "ฺฺButsaba Garden Resort",
  expect: "<p>Out hash in the north.</p>",
});

const PAGES: Record<string, string> = {
  [`${BASE}/hash_weekends/upcoming`]: UPCOMING_HTML,
  [`${BASE}/hash_weekends/archives?year=2025`]: listPage("2025 Archives", []),
  [`${BASE}/hash_weekends/archives?year=2026`]: ARCHIVE_2026_HTML,
  [`${BASE}/hash_weekends/590-Dec-2026-The%20Barn%20Coffee`]: DETAIL_590,
  [`${BASE}/hash_weekends/591-Jan-2027-Leaves%20Valley%20Resort%20`]: DETAIL_591,
  [`${BASE}/hash_weekends/578-Jan-2026-Leaves%20Valley%20Resort%20`]: DETAIL_578,
  [`${BASE}/hash_weekends/580-Feb-2026-Chiang%20Mai%20-Butsaba%20Garden%20Resort`]: DETAIL_580,
};

function makeSource(config: Record<string, unknown> = { upcomingOnly: true }): Source {
  return {
    id: "src-bhhb",
    name: "Bangkok Bikers Website",
    url: BASE,
    type: "HTML_SCRAPER",
    scrapeDays: 365,
    config,
  } as unknown as Source;
}

function serve(pages: Record<string, string>) {
  mockedSafeFetch.mockImplementation(async (url) => {
    const html = pages[String(url)];
    if (html === undefined) return { ok: false, status: 404, statusText: "Not Found" } as Response;
    return { ok: true, status: 200, statusText: "OK", text: async () => html } as Response;
  });
}

describe("parseWeekendCards", () => {
  it("reads month, area, run label, hares and the detail link", () => {
    const cards = parseWeekendCards(cheerio.load(UPCOMING_HTML));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toEqual({
      href: "/hash_weekends/590-Dec-2026-The%20Barn%20Coffee",
      id: "590",
      year: 2026,
      month: 12,
      area: "Nong Chok",
      label: "724",
      hares: "Straker 'Dog Food' C, William 'Slippery Crack' H, Kung R, and Matt 'Rear Penetration' B",
    });
    expect(cards[1]).toMatchObject({ id: "591", year: 2027, month: 1, label: "AGM 725 / 726" });
  });
});

describe("splitHareList", () => {
  it.each([
    ["A 'X' B, C 'Y' D, and E 'Z' F", "A 'X' B, C 'Y' D, E 'Z' F"],
    ["A 'X' B and C 'Y' D", "A 'X' B, C 'Y' D"],
    ["Bob 'Salt and Pepper' B, and Sue 'Q' T", "Bob 'Salt and Pepper' B, Sue 'Q' T"],
  ])("%s", (input, expected) => {
    expect(splitHareList(input)).toBe(expected);
  });
});

describe("parseDetailDates", () => {
  it.each([
    ["Nong Chok, Sun 13 Dec 2026", ["2026-12-13"]],
    ["Petchaburi, 30/31 Jan 2027", ["2027-01-30", "2027-01-31"]],
    ["Mae Taeng, Chiang Mai, 07/08 Feb 2026", ["2026-02-07", "2026-02-08"]],
    ["Petchaburi, Sat 31 Jan 2026", ["2026-01-31"]],
    ["Rayong, 31 Jan/1 Feb 2027", ["2027-01-31", "2027-02-01"]],
    ["Rayong, 31 Dec/01 Jan 2028", ["2027-12-31", "2028-01-01"]],
  ])("%s", (header, expected) => {
    expect(parseDetailDates(header)).toEqual(expected);
  });

  it.each(["Petchaburi", "Petchaburi, 31/32 Jan 2027", "Petchaburi, TBA", "Petchaburi, 30/31 Foo 2027"])("returns [] for %s", (header) => {
    expect(parseDetailDates(header)).toEqual([]);
  });
});

describe("parseWeekendDetail", () => {
  it("reads venue, description, address, map link and venue coordinates", () => {
    const detail = parseWeekendDetail(cheerio.load(DETAIL_590));
    expect(detail).toEqual({
      dates: ["2026-12-13"],
      venue: "The Barn Coffee",
      address: "26/5 Lam Sai, Lam Luk Ka District, Pathum Thani 12150",
      locationUrl: "https://maps.app.goo.gl/BHpg2yX75b3fiaP19",
      latitude: 13.95121,
      longitude: 100.8436191536,
      description: "This is a 1 day hash on SUNDAY.\nDistance: Standard: 39km, shortcut: 27km, FRB: 48km",
    });
  });

  it("leaves out the resort phone and email", () => {
    const detail = parseWeekendDetail(cheerio.load(DETAIL_590));
    expect(JSON.stringify(detail)).not.toMatch(/032 494|resort@example/);
  });

  it("treats 'details coming soon' as no description", () => {
    expect(parseWeekendDetail(cheerio.load(DETAIL_591)).description).toBeUndefined();
  });

  it("drops stray combining marks at the start of the venue", () => {
    expect(parseWeekendDetail(cheerio.load(DETAIL_580)).venue).toBe("Butsaba Garden Resort");
  });
});

describe("buildWeekendEvents", () => {
  const [card590, card591] = parseWeekendCards(cheerio.load(UPCOMING_HTML));
  const [card578] = parseWeekendCards(cheerio.load(ARCHIVE_2026_HTML));

  it("emits one event for a one-day hash, with the run number and a clean hare list", () => {
    const events = buildWeekendEvents(card590, parseWeekendDetail(cheerio.load(DETAIL_590)), "u590");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      date: "2026-12-13",
      kennelTags: ["bhhb"],
      runNumber: 724,
      title: "Nong Chok",
      hares: "Kung R, Matt 'Rear Penetration' B, Straker 'Dog Food' C, William 'Slippery Crack' H",
      location: "The Barn Coffee, Nong Chok",
      sourceUrl: "u590",
    });
    expect(events[0].seriesId).toBeUndefined();
  });

  it("emits one event per day for a weekend, linked as a series", () => {
    const events = buildWeekendEvents(card591, parseWeekendDetail(cheerio.load(DETAIL_591)), "u591");
    expect(events.map((e) => [e.date, e.runNumber, e.title, e.seriesId])).toEqual([
      ["2027-01-30", 725, "AGM: Petchaburi (Day 1)", "bhhb-weekend-591"],
      ["2027-01-31", 726, "AGM: Petchaburi (Day 2)", "bhhb-weekend-591"],
    ]);
  });

  it("keeps run numbers in the title when they don't match the days", () => {
    const events = buildWeekendEvents(card578, parseWeekendDetail(cheerio.load(DETAIL_578)), "u578");
    expect(events).toHaveLength(1);
    expect(events[0].runNumber).toBeUndefined();
    expect(events[0].title).toBe("AGM: Petchaburi (698/699/700)");
  });

  it("gives the first day the default start time when the page states no ride-off (#3391)", () => {
    const events = buildWeekendEvents(card591, parseWeekendDetail(cheerio.load(DETAIL_591)), "u591", "12:30");
    expect(events.map((e) => e.startTime)).toEqual(["12:30", undefined]);
  });

  it("prefers a ride-off time the page states over the default", () => {
    const detail = { ...parseWeekendDetail(cheerio.load(DETAIL_590)), description: "ride off is at 1pm today" };
    expect(buildWeekendEvents(card590, detail, "u590", "12:30")[0].startTime).toBe("13:00");
  });

  it("emits nothing when the detail page has no date", () => {
    expect(buildWeekendEvents(card590, { dates: [] }, "u")).toEqual([]);
  });
});

describe("BangkokBikersAdapter.fetch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T03:00:00Z"));
    mockedSafeFetch.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("reads upcoming and archive weekends inside the window", async () => {
    serve(PAGES);
    const result = await new BangkokBikersAdapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.runNumber ?? null])).toEqual([
      ["2026-12-13", 724],
      ["2027-01-30", 725],
      ["2027-01-31", 726],
      ["2026-01-31", null],
      ["2026-02-07", 701],
      ["2026-02-08", 702],
    ]);
    expect(result.diagnosticContext).toMatchObject({ upcomingCards: 2, archiveCards: 2, weekendsRead: 4 });
  });

  it("reads only the archive years the window reaches", async () => {
    serve(PAGES);
    await new BangkokBikersAdapter().fetch(makeSource(), { days: 30 });
    const archiveUrls = mockedSafeFetch.mock.calls.map(([url]) => String(url)).filter((u) => u.includes("archives"));
    expect(archiveUrls).toEqual([`${BASE}/hash_weekends/archives?year=2026`]);
  });

  it("sends every request through the residential proxy when the config asks", async () => {
    serve(PAGES);
    await new BangkokBikersAdapter().fetch(makeSource({ upcomingOnly: true, useResidentialProxy: true }), { days: 365 });
    const proxied = mockedSafeFetch.mock.calls.map(([, init]) => (init as { useResidentialProxy?: boolean }).useResidentialProxy);
    expect(proxied.length).toBeGreaterThan(3);
    expect(proxied.every(Boolean)).toBe(true);
  });

  it("blocks reconcile when an upcoming weekend has no readable date", async () => {
    serve({ ...PAGES, [`${BASE}/hash_weekends/590-Dec-2026-The%20Barn%20Coffee`]: detailPage({ h2: "Dec 2026", h4: "Nong Chok", venue: "x", expect: "" }) });
    const result = await new BangkokBikersAdapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual(["BangkokBikers: no ride date on weekend 590 (12/2026)"]);
  });

  it("records an unreadable archive weekend as a parse error only", async () => {
    serve({ ...PAGES, [`${BASE}/hash_weekends/580-Feb-2026-Chiang%20Mai%20-Butsaba%20Garden%20Resort`]: detailPage({ h2: "Feb 2026", h4: "Mae Taeng", venue: "x", expect: "" }) });
    const result = await new BangkokBikersAdapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.errorDetails?.parse?.[0]).toMatchObject({ row: 580, field: "date" });
  });

  it("fails when the upcoming page can't be fetched", async () => {
    serve({});
    const result = await new BangkokBikersAdapter().fetch(makeSource(), { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual(["HTTP 404: Not Found"]);
  });

  it("reports an empty upcoming page", async () => {
    serve({ ...PAGES, [`${BASE}/hash_weekends/upcoming`]: listPage("Upcoming events", []) });
    const result = await new BangkokBikersAdapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual(["BangkokBikers: no weekend cards on /hash_weekends/upcoming"]);
  });
});

describe("parseRideOffTime (#3391)", () => {
  it("reads the ride-off time from the description", () => {
    // Live #724 Nong Chok description, 2026-12-13.
    expect(parseRideOffTime("A reminder that ride off is at 12:30pm as always, don’t forget to pay hash cash")).toBe("12:30");
    expect(parseRideOffTime("Ride-off 1pm sharp.")).toBe("13:00");
  });
  it("returns undefined when no ride-off time is stated", () => {
    expect(parseRideOffTime("Details coming soon")).toBeUndefined();
    expect(parseRideOffTime(undefined)).toBeUndefined();
    expect(parseRideOffTime("We ride off-road for 40km. Lunch at 1pm.")).toBeUndefined();
  });
});
