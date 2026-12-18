import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import {
  parseRunDate,
  parseStartTime,
  extractStartCoords,
  postToEvent,
  parseNextRunBlock,
  AsuncionH3Adapter,
  type WPComPost,
} from "./asuncion-h3";
import * as safeFetchModule from "../safe-fetch";

vi.mock("../safe-fetch");

type Post = WPComPost;

function post(title: string, contentHtml: string, id = 1, publishDate = "2026-05-31T12:01:33"): Post {
  return {
    id,
    date: publishDate,
    link: `https://asuncionh3.wordpress.com/post/${id}/`,
    title: { rendered: title },
    content: { rendered: contentHtml },
    categories: [1],
  };
}

// A faithful (trimmed) Run #120 body: bilingual two-column, date fragmented
// across inline <strong> tags, labeled fields separated by <br>, and the start
// coords inside a Google Maps embed iframe with URL-encoded `!` (%21).
const RUN_120_HTML = `
<div class="wp-block-columns">
  <div class="wp-block-column">
    <h4 class="wp-block-heading">Run &amp; Walk #120</h4>
    <p><strong>Saturday, 30 </strong><strong>May 2</strong><strong>026</strong><br><strong>15:30 (meet), 16:00 start of trail</strong></p>
    <p><strong>Hare(s):</strong> Ban the Cock<br><strong>Start</strong>: ASU H3 foundation stone in <a href="#Location">Plaza Celsa Speratti</a>, close to corner of Celsa Speratti &amp; Solar Guarani.<br><strong>Cost:</strong>&nbsp;Buy your own drinks at circle location (restaurant).<br><strong>Bag drop:</strong> NO.</p>
  </div>
  <div class="wp-block-column">
    <h4 class="wp-block-heading">Carrera &amp; Caminata #120</h4>
    <p><strong>Sábado, </strong>30 <strong>de mayo </strong>2026<br>15<strong>:30 (encuentro), 16:00 inicio del sendero</strong></p>
    <p><strong>Liebre(s):</strong> Ban the Cock<br><strong>Inicio:</strong> Primera piedra de la ASU H3 en la Plaza Celsa Speratti.<br><strong>Coste:</strong>&nbsp;Compra tus propias bebidas.</p>
  </div>
</div>
<div class="googlemaps"><iframe src="https://www.google.com/maps/embed?pb=%211m18%211m12%211m3%211d758.29%212d-57.60430085161278%213d-25.3020863951137%212m3%211f0%212f0%213f0"></iframe></div>
`;

describe("parseRunDate", () => {
  it.each([
    ["plain D Month YYYY", "Saturday, 30 May 2026", "2026-05-30"],
    ["ordinal + 'of'", "Sunday, 5th of December 2021, 16:00 hrs", "2021-12-05"],
    ["ordinal + 'of' (28th)", "Saturday, 28th of May 2022,", "2022-05-28"],
    ["plain with no 'of'", "Saturday, 17 January 2026", "2026-01-17"],
    ["English weekday + Spanish month", "Saturday, 14 marzo 2026", "2026-03-14"],
    ["full Spanish 'de' form", "Sábado, 30 de mayo 2026", "2026-05-30"],
    ["recurring 'Arpil' source typo", "Friday, 21st of Arpil 2023", "2023-04-21"],
    ["impossible date", "31 February 2026", undefined],
    ["non-month word", "20 Maybeish 2026", undefined],
    ["no date present", "join the WhatsApp group", undefined],
  ])("handles %s", (_label, input, expected) => {
    expect(parseRunDate(input)).toBe(expected);
  });

  it("takes the first (English-column) match when both languages are present", () => {
    // English column precedes Spanish in document order.
    expect(parseRunDate("Saturday, 30 May 2026 … Sábado, 30 de mayo 2026")).toBe("2026-05-30");
  });
});

describe("parseStartTime", () => {
  it.each([
    ["meet + start", "15:30 (meet), 16:00 start of trail", "16:00"],
    ["start with single-digit hour pad", "8:30 (meet), 9:00 start", "09:00"],
    ["bus departure then hash start", "13:30 (meet), 14:00 bus leaves Asunción\n15:30 Start Hash", "15:30"],
    ["single 'hrs' time, no start keyword", "Sunday, 5 December 2021, 16:00 hrs", "16:00"],
    ["meet only, no start keyword (falls back to first)", "17:00 meet at Palo Santo", "17:00"],
    ["time not set yet ('??:00'), later time in the text", "??:00 meet for a ??:00 start of trail\nCircle at 19:00", undefined],
    ["meet unset but start set", "??:00 meet, 16:00 start of trail", "16:00"],
  ])("handles %s", (_label, input, expected) => {
    expect(parseStartTime(input)).toBe(expected);
  });
});

describe("extractStartCoords", () => {
  it("parses the URL-encoded embed (!2d=lng, !3d=lat) into the southern/western hemisphere", () => {
    const coords = extractStartCoords(RUN_120_HTML);
    expect(coords).not.toBeUndefined();
    expect(coords!.lat).toBeCloseTo(-25.3020863951137, 6);
    expect(coords!.lng).toBeCloseTo(-57.60430085161278, 6);
  });

  it("returns undefined when there is no embed iframe", () => {
    expect(extractStartCoords("<p>Start: somewhere</p>")).toBeUndefined();
  });

  it("rejects null-island and out-of-range coordinates", () => {
    expect(extractStartCoords('src="maps/embed?pb=!2d0!3d0"')).toBeUndefined();
    expect(extractStartCoords('src="maps/embed?pb=!2d-57.6!3d-200.0"')).toBeUndefined();
  });
});

describe("postToEvent", () => {
  it("parses a full Run #120 post: date, run #, hares, location, cost, time, coords", () => {
    const ev = postToEvent(post("Run #120", RUN_120_HTML, 6313));
    expect(ev).not.toBeNull();
    expect(ev!.date).toBe("2026-05-30");
    expect(ev!.runNumber).toBe(120);
    expect(ev!.kennelTags).toEqual(["asu-h3"]);
    expect(ev!.hares).toBe("Ban the Cock");
    expect(ev!.location).toContain("Plaza Celsa Speratti");
    expect(ev!.cost).toContain("Buy your own drinks");
    expect(ev!.startTime).toBe("16:00");
    expect(ev!.latitude).toBeCloseTo(-25.302086, 5);
    expect(ev!.longitude).toBeCloseTo(-57.604301, 5);
    expect(ev!.sourceUrl).toContain("asuncionh3.wordpress.com");
  });

  it("sets the source post title verbatim ('Run #N', #1960)", () => {
    const ev = postToEvent(post("Run #120", RUN_120_HTML, 6313));
    expect(ev!.title).toBe("Run #120");
  });

  it.each([
    ["bare 'Hare:'", "Hare: Solo Hare", "Solo Hare"],
    ["plural 'Hares:'", "Hares: Alpha &amp; Beta", "Alpha & Beta"],
    ["parenthesised 'Hare(s):'", "Hare(s): Ban the Cock", "Ban the Cock"],
  ])("extracts hares via the shared helper for %s", (_label, hareLine, expected) => {
    const html = `<h4>Run &amp; Walk #88</h4><p><strong>Saturday, 4 May 2024</strong><br>${hareLine}</p>`;
    const ev = postToEvent(post("Run #88", html, 6088));
    expect(ev!.hares).toBe(expected);
  });

  it("uses the in-body run date, not the post publish date (batch-posted runs)", () => {
    // Run #62 was published 2024-01-08 but its in-body date is 15 March 2024.
    const html = `<h4>Run &amp; Walk #62</h4><p><strong>Friday, 15th of March 2024,</strong><br>19:00 (meet), 19:30 start of trail</p>`;
    const ev = postToEvent(post("Run #62", html, 6062, "2024-01-08T09:43:12"));
    expect(ev!.date).toBe("2024-03-15");
  });

  it("returns null for a post with no parseable in-body date", () => {
    expect(postToEvent(post("Run #999", "<p>See you soon!</p>"))).toBeNull();
  });

  it("still emits an event when the post has no embed map (coords undefined)", () => {
    const html = `<h4>Run &amp; Walk #73</h4><p><strong>Saturday, 13th of July 2024</strong><br>14:30 (meet), 15:00 start of trail</p><p><strong>Hare(s):</strong> Uncut</p>`;
    const ev = postToEvent(post("Run #73", html, 6073));
    expect(ev).not.toBeNull();
    expect(ev!.date).toBe("2024-07-13");
    expect(ev!.latitude).toBeUndefined();
    expect(ev!.longitude).toBeUndefined();
  });
});

// The homepage (WP page 27) as the API returns it, trimmed to the NextRun block
// and its neighbours (Dec 2026). The time is still "??:00" and the start "TBD".
// After the <hr>, "Upcoming Hashes" lists a dated Brazil event that must never
// be read as the run's date.
function homepageHtml(opts: { dateEn?: string; dateEs?: string; run?: string; closingHr?: boolean } = {}): string {
  const { dateEn = "Saturday, 19 December 2026", dateEs = "Sabado, 19 de diciembre 2026", run = "#139", closingHr = true } = opts;
  return `
<p class="has-small-font-size wp-block-paragraph"><a href="#NextRun">Next Hash</a></p>
<p class="has-small-font-size wp-block-paragraph">If you are interested in this activity, please contact us.<br></p>
<a name="NextRun"></a>
<div class="wp-block-columns">
<div class="wp-block-column" style="flex-basis:50%"><h4 id="run-walk-7" class="wp-block-heading">Run &amp; Walk ${run}</h4></div>
<div class="wp-block-column" style="flex-basis:50%"><h4 id="carrera-caminata-7" class="wp-block-heading">Carrera &amp; Caminata ${run}</h4></div>
</div>
<div class="wp-block-columns">
<div class="wp-block-column" style="flex-basis:50%">
<p class="has-small-font-size wp-block-paragraph"><strong>${dateEn}</strong><br><strong><strong><strong><strong>??:00 meet for a ??:00 start of trail</strong></strong></strong></strong></p>
<p class="has-small-font-size wp-block-paragraph">🎅🏼🎄<strong>CHRISTMAS SPECIAL</strong>🎅🏼🎄<br><strong>Dress code:</strong> Hashy Christmas OR Christmas best-silly!<br>More information will follow.</p>
<p class="has-small-font-size wp-block-paragraph"><strong>Hare(s):</strong> Triple P, DDM, Just Oliver<br><strong>Start</strong>: TBD.<br><strong>Cost:</strong> 10,000 Gs for circle drinks.<br><strong>Bring: </strong>sunscreen, repellent, cash.<br><strong>Bag drop:</strong> TBD.<br><strong>Circle &amp; Food:</strong> TBD.</p>
</div>
<div class="wp-block-column" style="flex-basis:50%">
<p class="has-small-font-size wp-block-paragraph"><strong>${dateEs}<br><strong>??:00 encuentro, ??:00 <strong><strong>inicio del sendero</strong></strong></strong></strong></p>
<p class="has-small-font-size wp-block-paragraph"><strong>Liebre(s):</strong> Triple P, DDM, Just Oliver<br><strong>Inicio</strong>: por anunciar.<br><strong>Coste:</strong> 10,000 Gs para las bebidas del Circle.</p>
</div>
</div>
<a name="Location"></a>
<p class="has-small-font-size wp-block-paragraph"><strong>Start Location / Lugar de inicio</strong><br>TBD / por anunciar</p>
<p class="wp-block-paragraph">What can you expect? / ¿Qué puedes esperar?</p>
${closingHr ? '<hr class="wp-block-separator has-css-opacity is-style-wide" />' : ""}
<p class="has-small-font-size wp-block-paragraph"><strong>Upcoming Hashes</strong><br>#140, TBD, Hares: TBD.<br><br><strong>Upcoming events in South America</strong><br>21 &#8211; 23 May 2027, <strong>Brazil Nash Hash</strong> hosted by the <strong>Brasilia H3</strong>.</p>
`;
}

/** The event parseNextRunBlock found; fails the test when it found none. */
function eventOf(parsed: ReturnType<typeof parseNextRunBlock>) {
  if (parsed.kind !== "event") throw new Error(`expected an event, got ${parsed.kind}`);
  return parsed.event;
}

describe("parseNextRunBlock", () => {
  it("parses the Dec 2026 homepage block: run #139 on 19 Dec, hares, cost, no time yet", () => {
    const ev = eventOf(parseNextRunBlock(homepageHtml()));
    expect(ev.date).toBe("2026-12-19");
    expect(ev.runNumber).toBe(139);
    expect(ev.title).toBe("Run #139");
    expect(ev.kennelTags).toEqual(["asu-h3"]);
    expect(ev.hares).toBe("Triple P, DDM, Just Oliver");
    expect(ev.cost).toBe("10,000 Gs for circle drinks.");
    expect(ev.startTime).toBeUndefined(); // "??:00"
    expect(ev.location).toBe("TBD."); // merge's sanitizeLocation turns this into no venue
    expect(ev.sourceUrl).toBe("https://asuncionh3.wordpress.com/#NextRun");
  });

  it("reads a start time and coordinates once the hares post them", () => {
    const html = homepageHtml()
      .replace("??:00 meet for a ??:00 start of trail", "15:30 meet for a 16:00 start of trail")
      .replace("<strong>Start</strong>: TBD.", "<strong>Start</strong>: Plaza Uruguaya, Asunción.")
      .replace(
        '<a name="Location"></a>',
        '<a name="Location"></a><iframe src="https://www.google.com/maps/embed?pb=%211m18%212d-57.6343%213d-25.2829%212m3"></iframe>',
      );
    const ev = eventOf(parseNextRunBlock(html));
    expect(ev.startTime).toBe("16:00");
    expect(ev.location).toBe("Plaza Uruguaya, Asunción.");
    expect(ev.latitude).toBeCloseTo(-25.2829, 4);
    expect(ev.longitude).toBeCloseTo(-57.6343, 4);
  });

  it("emits nothing when the block has no date, and never takes the Upcoming events date", () => {
    const parsed = parseNextRunBlock(homepageHtml({ dateEn: "Date to follow", dateEs: "Fecha por anunciar" }));
    expect(parsed).toEqual({ kind: "no-date" });
  });

  it("leaves runNumber and title unset when the heading has no number", () => {
    const ev = eventOf(parseNextRunBlock(homepageHtml({ run: "" })));
    expect(ev.runNumber).toBeUndefined();
    expect(ev.title).toBeUndefined();
    expect(ev.date).toBe("2026-12-19");
  });

  it("reports a layout change when the anchor or the closing <hr> is gone", () => {
    expect(parseNextRunBlock(homepageHtml().replace('name="NextRun"', 'name="Other"'))).toMatchObject({ kind: "error", stage: "parse" });
    expect(parseNextRunBlock(homepageHtml({ closingHr: false }))).toMatchObject({ kind: "error", stage: "parse" });
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

/** A date `days` from now as the source writes it ("19 December 2026") and as YYYY-MM-DD. */
function relativeDate(days: number): { text: string; iso: string } {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return {
    text: d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
    iso: d.toISOString().slice(0, 10),
  };
}

function runPostHtml(run: number, dateText: string): string {
  return `<h4>Run &amp; Walk #${run}</h4><p><strong>Saturday, ${dateText}</strong><br>16:00 start of trail</p>`;
}

// A homepage whose block has no date yet, so a test about the posts sees only them.
const UNDATED_HOME_HTML = homepageHtml({ dateEn: "Date to follow", dateEs: "Fecha por anunciar" });

/**
 * Route the mocked fetch by URL: the homepage (v1.1 page by slug) vs the posts
 * pages. `homeHtml` builds the page response; `homeBody` overrides it raw.
 */
function mockApi(opts: { posts?: unknown; postsStatus?: number; homeHtml?: string; homeBody?: unknown; homeStatus?: number }) {
  const { posts = [], postsStatus = 200, homeHtml = UNDATED_HOME_HTML, homeStatus = 200 } = opts;
  const home = opts.homeBody ?? { ID: 27, slug: "about", type: "page", content: homeHtml };
  vi.mocked(safeFetchModule.safeFetch).mockImplementation(async (url) =>
    String(url).includes("/posts/slug:about") ? jsonResponse(home, homeStatus) : jsonResponse(posts, postsStatus),
  );
}

describe("AsuncionH3Adapter.fetch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const source = { id: "s1", url: "https://asuncionh3.wordpress.com/" } as Source;

  it("emits posts inside the window, past ones included, and drops those outside it", async () => {
    // Posts usually go up after the run, so a recent past run must still land.
    const recentPast = relativeDate(-10);
    const upcoming = relativeDate(5);
    mockApi({
      posts: [
        post("Run #501", runPostHtml(501, upcoming.text), 9501),
        post("Run #500", runPostHtml(500, recentPast.text), 9500),
        post("Run #120", runPostHtml(120, "30 May 2020"), 9120),
      ],
      homeHtml: homepageHtml({ dateEn: upcoming.text, run: "#501" }),
    });

    const result = await new AsuncionH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.runNumber, e.date])).toEqual([
      [501, upcoming.iso],
      [500, recentPast.iso],
    ]);
    // The homepage announces #501 too; its post (own URL) is the row kept.
    expect(result.events[0].sourceUrl).toContain("/post/9501/");
    expect(result.diagnosticContext?.nextRun).toBe("listed-in-post");
  });

  it("adds the homepage's next run when no post lists it yet", async () => {
    const recentPast = relativeDate(-10);
    const upcoming = relativeDate(7);
    mockApi({
      posts: [post("Run #500", runPostHtml(500, recentPast.text), 9500)],
      homeHtml: homepageHtml({ dateEn: upcoming.text, run: "#501" }),
    });

    const result = await new AsuncionH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(2);
    const next = result.events[1];
    expect(next).toMatchObject({ runNumber: 501, date: upcoming.iso, title: "Run #501", hares: "Triple P, DDM, Just Oliver" });
    expect(next.sourceUrl).toBe("https://asuncionh3.wordpress.com/#NextRun");
    expect(result.diagnosticContext?.nextRun).toBe("added");
  });

  it("drops a homepage run dated outside the window", async () => {
    mockApi({ homeHtml: homepageHtml({ dateEn: "19 December 2020" }) });
    const result = await new AsuncionH3Adapter().fetch(source, { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext?.nextRun).toBe("outside-window");
  });

  it("reports a failed homepage fetch in errors[] so reconcile skips the scrape", async () => {
    mockApi({ homeStatus: 404, homeBody: null });
    const result = await new AsuncionH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual(["Asunción homepage fetch failed: WordPress.com API HTTP 404"]);
    expect(result.errorDetails?.fetch?.[0]).toMatchObject({ url: "https://asuncionh3.wordpress.com/#NextRun", status: 404 });
    expect(result.diagnosticContext?.nextRun).toBe("fetch-failed");
  });

  it("reports a homepage without the NextRun block in errors[]", async () => {
    mockApi({ homeHtml: "<p>Welcome!</p>" });
    const result = await new AsuncionH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("NextRun anchor");
    expect(result.diagnosticContext?.nextRun).toBe("layout-changed");
  });

  it("reports an API error body for the homepage in errors[]", async () => {
    mockApi({ homeBody: { error: "unknown_post", message: "Unknown post" } });
    const result = await new AsuncionH3Adapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual(["Asunción homepage fetch failed: Unknown post"]);
    expect(result.diagnosticContext?.nextRun).toBe("fetch-failed");
  });

  it("treats an empty 200 page as a clean end (no truncation flag)", async () => {
    mockApi({ posts: [] }); // empty first page
    const result = await new AsuncionH3Adapter().fetch(source);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext?.kennelPagesStopReason).toBeNull();
  });

  it("flags a page-1 HTTP 400 as truncation so reconcile can't false-cancel", async () => {
    // 400 on page 1 means the site/API is gone — NOT end-of-pagination. Must
    // surface as an error + stopReason, not a silent empty (authoritative) scrape.
    mockApi({ posts: null, postsStatus: 400 });
    const result = await new AsuncionH3Adapter().fetch(source);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual(["WordPress.com API returned 400/404 for page 1 (site/API unavailable)"]);
    expect(result.diagnosticContext?.kennelPagesStopReason).toBe("first-page-unavailable");
    expect(result.pagination).toEqual({
      kennelPageFetchErrors: 1,
      kennelPagesStopReason: "first-page-unavailable",
    });
  });

  it("reports a clean end through the typed pagination field", async () => {
    mockApi({ posts: [] });
    const result = await new AsuncionH3Adapter().fetch(source);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: null });
  });

  it("marks max-pages-hit with errors[] empty, leaving pagination as the only signal", async () => {
    const fullPage = Array.from({ length: 100 }, (_, i) => post(`Social ${i}`, "<p>no run here</p>", i));
    mockApi({ posts: fullPage });
    const result = await new AsuncionH3Adapter().fetch(source);
    expect(result.errors).toEqual([]);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: "max-pages-hit" });
  });
});
