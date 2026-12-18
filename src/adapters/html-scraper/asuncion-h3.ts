import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, PaginationOutcome } from "../types";
import { hasAnyErrors } from "../types";
import { stripHtmlTags, decodeEntities, filterEventsByWindow, extractHashRunNumber } from "../utils";
import { extractHares } from "../hare-extraction";
import { safeFetch } from "../safe-fetch";
import { fetchWordPressComPage } from "../wordpress-api";
import { isValidCoords } from "@/lib/geo";

/**
 * Asunción H3 — Asunción Hash House Harriers (Asunción, Paraguay).
 * HashTracks' first South American kennel.
 *
 * Source: public WordPress.com blog at asuncionh3.wordpress.com, read through
 * the WordPress.com public REST API (mirrors ONH3Adapter / SWH3Adapter). Every
 * run is a single post titled "Run #N" (category 1), with a bilingual two-column
 * body — English (left) then Spanish (right). The English column comes first in
 * document order, so taking the first match of each field yields the English text.
 *
 * The run date lives in the body header ("Saturday, 30 May 2026" /
 * "Saturday, 28th of May 2022"), NOT the post publish date — several historical
 * runs were batch-posted on a single day, so the publish date is unreliable.
 * Start coordinates come from the embedded Google Maps iframe (`pb=…!2d<lng>!3d<lat>`,
 * URL-encoded), which the shared extractCoordsFromMapsUrl does not parse.
 *
 * The kennel announces the NEXT run only on its homepage (the static front page,
 * in the block under `<a name="NextRun">`). A "Run #N" post usually goes up a few
 * days AFTER the run (#131 ran 10 Oct 2026, posted 14 Oct), so the scrape reads
 * both: posts within the scrape window, past included, plus the homepage block.
 * The 120-run archive (#1 2021-12 → #120 2026-05) was loaded once via
 * scripts/backfill-asu-h3-history.ts.
 */

const SITE_DOMAIN = "asuncionh3.wordpress.com";
const WPCOM_API = `https://public-api.wordpress.com/wp/v2/sites/${SITE_DOMAIN}`;
const KENNEL_TAG = "asu-h3";
const PER_PAGE = 100; // WordPress.com REST max
const MAX_PAGES = 3; // 3 × 100 = 300 posts; the blog held 138 in Dec 2026
const DEFAULT_DAYS = 365;
// Slug of the static front page ("Home", page 27). Its NextRun block is the
// only place the upcoming run is announced.
const HOME_PAGE_SLUG = "about";
const NEXT_RUN_URL = `https://${SITE_DOMAIN}/#NextRun`;
const NEXT_RUN_ANCHOR = 'name="NextRun"';

// "Run #120", "Run 120". \D{0,3} (not \s*#?\s*) avoids the whitespace-bracketed
// quantifier shape SonarCloud flags as ReDoS (S5852). \d+ keeps pre-#100 runs.
const RUN_TITLE_RE = /Run\b\D{0,3}(\d+)/i;
// Loose "D Month YYYY" — applied AFTER ordinal/"of" normalization. Month word
// (English or Spanish, accents allowed) validated against MONTHS below, so no
// 12-way alternation is enumerated in the pattern (S5843/S5852 safe).
const DMY_RE = /\b(\d{1,2})\s+([A-Za-zÀ-ÿ]{3,12})\s+(\d{4})\b/;
// Time directly before "start"/"inicio" (the trail start, not the meet/bus time).
// [^\n\d]{0,8} keeps the match on one logical token without crossing to the next time.
const START_TIME_RE = /(\d{1,2}):(\d{2})[^\n\d]{0,8}(?:start|inicio)/i;
const ANY_TIME_RE = /(\d{1,2}):(\d{2})/;
// "??:00 meet for a ??:00 start of trail" — an announcement whose time is not set yet.
const UNSET_TIME_RE = /\?\?:\d\d/;
// Per-line field labels (English column wins by document order). Bounded middles
// (no unbounded quantifier next to ":") keep these out of the ReDoS heuristics.
// Hares are extracted via the shared extractHares helper (covers Hare:/Hares:/
// Hare(s):, #1961) — the English column is first in document order so the
// helper's first-match wins, matching the historical firstLineField behaviour.
// Char classes use [A-Z …] (no a-z) because the /i flag already matches lowercase;
// including both ranges trips Sonar S5869 (duplicate char class under case-insensitive).
const START_LINE_RE = /^(?:Start|Location|Meeting point)[A-Z ()]{0,14}:\s*(\S.*)$/i;
const COST_LINE_RE = /^Costs?[A-Z ]{0,10}:\s*(\S.*)$/i;
// Google Maps embed iframe: `pb=…!2d<lng>!3d<lat>…`. The `!` arrive URL-encoded
// as `%21`; we normalize them before matching. NOTE: 2d is LONGITUDE, 3d is LATITUDE.
const EMBED_SRC_RE = /maps\/embed\?pb=([^"'\s>]+)/;
const EMBED_COORD_RE = /!2d(-?\d+\.\d+)!3d(-?\d+\.\d+)/;

/** Month name → 1-based number. English + Spanish (the EN column occasionally uses a Spanish month). */
const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, enero: 1,
  feb: 2, february: 2, febrero: 2,
  mar: 3, march: 3, marzo: 3,
  apr: 4, april: 4, abril: 4, arpil: 4, // "arpil" — recurring source typo (runs #34, #35)
  may: 5, mayo: 5,
  jun: 6, june: 6, junio: 6,
  jul: 7, july: 7, julio: 7,
  aug: 8, august: 8, agosto: 8,
  sep: 9, sept: 9, september: 9, septiembre: 9, setiembre: 9,
  oct: 10, october: 10, octubre: 10,
  nov: 11, november: 11, noviembre: 11,
  dec: 12, december: 12, diciembre: 12,
};

export interface WPComPost {
  id: number;
  date: string;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
  categories?: number[];
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

function iso(y: number, m: number, d: number): string | undefined {
  return isValidYmd(y, m, d)
    ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : undefined;
}

/**
 * Flatten post HTML to newline-delimited text. The date header is fragmented
 * across inline <strong> tags ("Saturday, 30 </strong><strong>May 2</strong>026");
 * inline tags strip without a separator so it reassembles, while <br>/block tags
 * become newlines so each labeled field lands on its own line.
 */
function flatten(html: string): string {
  return decodeEntities(stripHtmlTags(html, "\n")).replace(/[^\S\n]+/g, " ");
}

/**
 * Parse the in-body run date. Ordinal suffixes ("5th") and the connector "of"
 * ("5 of December") are stripped procedurally first so the loose DMY_RE matches
 * every historical variant. Returns YYYY-MM-DD or undefined.
 */
export function parseRunDate(text: string): string | undefined {
  const normalized = text
    .replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1") // "5th" → "5"
    .replace(/(\d)\s+of\s+/gi, "$1 ") // "5 of December" → "5 December"
    .replace(/(\d)\s+de\s+/gi, "$1 "); // "30 de mayo" → "30 mayo" (Spanish connector)
  const m = DMY_RE.exec(normalized);
  if (!m) return undefined;
  const month = MONTH_MAP[m[2].toLowerCase()];
  if (month === undefined) return undefined;
  return iso(Number.parseInt(m[3], 10), month, Number.parseInt(m[1], 10));
}

/** Pad an "H:MM"/"HH:MM" capture to "HH:MM". */
function padTime(h: string, m: string): string {
  return `${h.padStart(2, "0")}:${m}`;
}

/**
 * Extract the trail start time as "HH:MM". Prefers the time tagged "start"/"inicio"
 * (e.g. "16:00 start of trail"), so a leading "(meet)" or bus-departure time is
 * not mistaken for the start. Falls back to the first time in the header region.
 */
export function parseStartTime(text: string): string | undefined {
  const region = text.slice(0, 600); // header block — avoids body prose times
  const start = START_TIME_RE.exec(region);
  if (start) return padTime(start[1], start[2]);
  // A "??:00" start means the hares haven't set the time; don't fall back to
  // some other time further down the announcement.
  if (UNSET_TIME_RE.test(region)) return undefined;
  const any = ANY_TIME_RE.exec(region);
  return any ? padTime(any[1], any[2]) : undefined;
}

/** First line matching `re` → its captured value (trimmed), else undefined. */
function firstLineField(lines: string[], re: RegExp): string | undefined {
  for (const line of lines) {
    const m = re.exec(line.trim());
    if (m) return m[1].trim();
  }
  return undefined;
}

/**
 * Start coordinates from the embedded Google Maps iframe. The shared
 * extractCoordsFromMapsUrl only matches `!3d…!4d…`/`@lat,lng` forms, not the
 * embed `pb=…!2d<lng>!3d<lat>` form — so parse it here. Mind the order: !2d is
 * longitude, !3d is latitude.
 */
export function extractStartCoords(html: string): { lat: number; lng: number } | undefined {
  const src = EMBED_SRC_RE.exec(html);
  if (!src) return undefined;
  const pb = src[1].replaceAll("%21", "!");
  const m = EMBED_COORD_RE.exec(pb);
  if (!m) return undefined;
  const lng = Number.parseFloat(m[1]);
  const lat = Number.parseFloat(m[2]);
  return isValidCoords(lat, lng) ? { lat, lng } : undefined;
}

/**
 * A "Run #N" post → one event, or null if no parseable in-body date. The homepage
 * block passes the same shape. A start still "TBD." is passed on as is: merge's
 * sanitizeLocation drops it, which also clears a venue the hares took back.
 */
export function postToEvent(post: Pick<WPComPost, "title" | "content" | "link">): RawEventData | null {
  const text = flatten(post.content.rendered);
  const date = parseRunDate(text);
  if (!date) return null;

  const lines = text.split("\n");
  // Posts reach here only once isRunPost (RUN_TITLE_RE) has matched their title.
  // The homepage block passes "Run #N" built from its heading, or "" without one.
  const runNumber = runFromTitle(post.title.rendered);
  const coords = extractStartCoords(post.content.rendered);

  return {
    date,
    kennelTags: [KENNEL_TAG],
    runNumber,
    // #1960 — store the source post title ("Run #N") verbatim rather than
    // letting merge synthesize the generic "Asunción H3 Trail #N".
    title: cleanTitle(post.title.rendered),
    hares: extractHares(text),
    location: firstLineField(lines, START_LINE_RE),
    cost: firstLineField(lines, COST_LINE_RE),
    startTime: parseStartTime(text),
    latitude: coords?.lat,
    longitude: coords?.lng,
    sourceUrl: post.link,
  };
}

/** Run number from a bare "Run #N" / "Run N" title. */
function runFromTitle(title: string): number | undefined {
  const m = RUN_TITLE_RE.exec(title);
  return m ? Number.parseInt(m[1], 10) : undefined;
}

/**
 * Source post title ("Run #120"), decoded + trimmed, or undefined. The WP REST
 * `title.rendered` is the bare post title (the " – Asunción Hash House Harriers"
 * site-name suffix only appears on the HTML `<title>` tag, never this field), so
 * no suffix strip is needed.
 */
function cleanTitle(rendered: string): string | undefined {
  const cleaned = decodeEntities(rendered).trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

type PageResult =
  | { kind: "posts"; posts: WPComPost[] }
  | { kind: "end" } // 400/404 past the last page — a clean end
  | { kind: "error"; url: string; status?: number; message: string; stopReason: string };

async function fetchPostsPage(page: number): Promise<PageResult> {
  const url = `${WPCOM_API}/posts?per_page=${PER_PAGE}&page=${page}&orderby=date&order=desc&_fields=id,date,link,title,content,categories`;
  try {
    const resp = await safeFetch(url, {
      headers: { "User-Agent": "HashTracks-Scraper", Accept: "application/json" },
      // Tighter than safeFetch's 45 s default: a full page is ~1.4 MB and
      // normally arrives in about 3 s.
      signal: AbortSignal.timeout(30_000),
    });
    if (resp.status === 400 || resp.status === 404) return { kind: "end" };
    if (!resp.ok) {
      const message = `WordPress.com API returned ${resp.status}`;
      return { kind: "error", url, status: resp.status, message, stopReason: `http-${resp.status}` };
    }
    return { kind: "posts", posts: (await resp.json()) as WPComPost[] };
  } catch (err) {
    return { kind: "error", url, message: `Fetch failed: ${err}`, stopReason: "fetch-failed" };
  }
}

/**
 * Keep only run announcements: a "Run #N" title in the "Runs" category (id 1).
 * The category is a secondary guard against a non-run post that happens to carry
 * "Run #" in its title; it falls open (`?? true`) if a post omits categories.
 */
function isRunPost(post: WPComPost): boolean {
  return RUN_TITLE_RE.test(post.title.rendered) && (post.categories?.includes(1) ?? true);
}

/**
 * Fetch EVERY run post (all pages, not window-filtered), reusing the same
 * pagination + run-filter as the recurring scrape so the WordPress.com request
 * params (per_page, _fields, the category-1 rule) have one source of truth.
 * Used by the one-shot history generator; the recurring fetch() below keeps its
 * own loop with diagnostics.
 *
 * **Throws on a non-clean stop** (HTTP error, or a 400/404 on page 1 = site/API
 * unavailable) so a transient failure can't make the generator overwrite the
 * committed archive with an empty/partial set. Only a real end-of-pages — a
 * `kind:"end"` past page 1, or a short/partial page — stops cleanly.
 */
export async function fetchAllRunPosts(maxPages = MAX_PAGES + 2): Promise<WPComPost[]> {
  const all: WPComPost[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const result = await fetchPostsPage(page);
    if (result.kind === "error") {
      throw new Error(`Asunción WP fetch failed on page ${page}: ${result.message}`);
    }
    if (result.kind === "end") {
      if (page === 1) throw new Error("Asunción WP API returned 400/404 for page 1 (site/API unavailable)");
      break; // clean end: a page past the last
    }
    all.push(...result.posts.filter(isRunPost));
    if (result.posts.length < PER_PAGE) break; // partial last page — clean end
  }
  return all;
}

/** Parse a page of posts into run events (the caller applies the date window). */
function parseRunPosts(posts: WPComPost[]): RawEventData[] {
  const events: RawEventData[] = [];
  for (const post of posts) {
    if (!isRunPost(post)) continue;
    const event = postToEvent(post);
    if (event) events.push(event);
  }
  return events;
}

type NextRunRead =
  | { kind: "event"; event: RawEventData }
  /** The block is there but carries no date yet: a normal state between runs. */
  | { kind: "no-date" }
  /** The homepage fetch failed ("fetch"), or its anchor or closing <hr> is gone ("parse"). */
  | { kind: "error"; stage: "fetch" | "parse"; message: string; status?: number };

/**
 * Parse the homepage's "Next Run" block: everything from `<a name="NextRun">`
 * up to the next `<hr>`. The block keeps the "Start Location" section (where the
 * map embed goes once the start is known) and stops before "Upcoming Hashes",
 * whose dated South American events must not be read as the run's date. The
 * block has the same bilingual layout as a post, so postToEvent parses it.
 */
export function parseNextRunBlock(pageHtml: string): NextRunRead {
  const anchor = pageHtml.indexOf(NEXT_RUN_ANCHOR);
  if (anchor === -1) {
    return { kind: "error", stage: "parse", message: "Asunción homepage has no NextRun anchor (layout changed?)" };
  }
  const blockStart = pageHtml.indexOf(">", anchor) + 1;
  const blockEnd = pageHtml.indexOf("<hr", blockStart);
  if (blockEnd === -1) {
    return { kind: "error", stage: "parse", message: "Asunción homepage NextRun block has no closing <hr> (layout changed?)" };
  }
  const block = pageHtml.slice(blockStart, blockEnd);
  // The heading reads "Run & Walk #139"; the run's post will be titled "Run #139".
  const runNumber = extractHashRunNumber(flatten(block).split("\n").find((line) => line.trim() !== ""));
  const event = postToEvent({
    link: NEXT_RUN_URL,
    // The post's title, so the title stays put when the post appears.
    title: { rendered: runNumber ? `Run #${runNumber}` : "" },
    content: { rendered: block },
  });
  return event ? { kind: "event", event } : { kind: "no-date" };
}

async function readNextRun(): Promise<NextRunRead> {
  const { page, error } = await fetchWordPressComPage(SITE_DOMAIN, HOME_PAGE_SLUG);
  if (!page) {
    const message = `Asunción homepage fetch failed: ${error?.message ?? "no page"}`;
    return { kind: "error", stage: "fetch", message, status: error?.status };
  }
  return parseNextRunBlock(page.content);
}

/** The homepage block describes a run some post already lists. */
function listedInPosts(events: RawEventData[], next: RawEventData): boolean {
  return events.some((e) =>
    next.runNumber == null ? e.date === next.date : e.runNumber === next.runNumber,
  );
}

/**
 * Add the homepage's run to `events` unless a post already lists it (the post
 * has its own URL; keep that row) or it falls outside the window. Returns the
 * outcome for diagnosticContext.nextRun.
 */
function placeNextRun(next: RawEventData, events: RawEventData[], days: number): string {
  if (listedInPosts(events, next)) return "listed-in-post";
  if (filterEventsByWindow([next], days).length === 0) return "outside-window";
  events.push(next);
  return "added";
}

interface PostPagesRead {
  events: RawEventData[];
  /** null = every page read. Anything else marks a truncated scrape, which suppresses reconcile in scrape.ts. */
  stopReason: string | null;
  /** The page fetch that ended the read early. */
  failure?: { url: string; status?: number; message: string };
}

/** Read the run posts page by page, parsed but not yet window-filtered. */
async function readPostPages(): Promise<PostPagesRead> {
  const events: RawEventData[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await fetchPostsPage(page);
    if (result.kind === "end") {
      // WordPress.com returns 400/404 only for a page beyond the last, so this
      // is a clean end — EXCEPT on page 1, where it means the site/API is gone
      // or changed. Flag that as truncation so reconcile.ts doesn't read the
      // empty scrape as authoritative and cancel upcoming events (a healthy
      // "0 upcoming" scrape still returns posts on page 1, leaving this null).
      if (page > 1) break;
      const message = "WordPress.com API returned 400/404 for page 1 (site/API unavailable)";
      return { events, stopReason: "first-page-unavailable", failure: { url: `${WPCOM_API}/posts?page=1`, message } };
    }
    if (result.kind === "error") {
      const { url, status, message } = result;
      return { events, stopReason: result.stopReason, failure: { url, status, message } };
    }
    const { posts } = result;
    if (!Array.isArray(posts) || posts.length === 0) break; // empty page — clean end
    events.push(...parseRunPosts(posts));
    if (posts.length < PER_PAGE) break; // partial last page — clean end
    if (page === MAX_PAGES) return { events, stopReason: "max-pages-hit" }; // full page left unfetched
  }
  return { events, stopReason: null };
}

export class AsuncionH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(_source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const fetchStart = Date.now();
    // The homepage doesn't depend on the posts, so read it alongside them.
    const nextRunRead = readNextRun().catch(
      (err): NextRunRead => ({ kind: "error", stage: "parse", message: `Asunción homepage parse failed: ${err}` }),
    );
    const postPages = await readPostPages();

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    if (postPages.failure) {
      errors.push(postPages.failure.message);
      errorDetails.fetch = [postPages.failure];
    }

    // Past runs inside the window are emitted too: their posts usually go up
    // after the run. The source's upcomingOnly keeps reconcile off the past.
    const days = options?.days ?? DEFAULT_DAYS;
    const events = filterEventsByWindow(postPages.events, days);

    // The upcoming run lives only on the homepage. A failed fetch or a changed
    // layout goes into errors[], so reconcile skips this scrape instead of
    // reading a missing announcement as a cancelled run.
    const next = await nextRunRead;
    let nextRun: string;
    if (next.kind === "event") {
      nextRun = placeNextRun(next.event, events, days);
    } else if (next.kind === "no-date") {
      nextRun = "no-date";
    } else if (next.stage === "fetch") {
      nextRun = "fetch-failed";
      errors.push(next.message);
      errorDetails.fetch ??= [];
      errorDetails.fetch.push({ url: NEXT_RUN_URL, status: next.status, message: next.message });
    } else {
      nextRun = "layout-changed";
      errors.push(next.message);
      errorDetails.parse = [{ row: 0, section: "homepage-next-run", error: next.message }];
    }

    const pagination: PaginationOutcome = {
      kennelPageFetchErrors: postPages.failure ? 1 : 0,
      kennelPagesStopReason: postPages.stopReason,
    };

    return {
      events,
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      pagination,
      diagnosticContext: {
        fetchMethod: "wordpress-com-api",
        eventsParsed: events.length,
        nextRun,
        ...pagination,
        fetchDurationMs: Date.now() - fetchStart,
      },
    };
  }
}
