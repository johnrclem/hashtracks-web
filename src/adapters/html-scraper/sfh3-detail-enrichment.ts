import * as cheerio from "cheerio";
import type { RawEventData } from "../types";
import { decodeEntities, isKennelRunMarkerTitle, normalizeDescriptionKey, splitDescriptionBlocks, stripHtmlTags } from "../utils";
import { cleanOnAfterText } from "../on-after-text";
import { safeFetch } from "../safe-fetch";

/**
 * SFH3 run detail-page enrichment.
 *
 * sfh3.com serves a per-run detail page at /runs/{id} with a canonical
 * "KENNEL Run #N" title, the run's own name, and the fields hares edit:
 * Hare, Directions, Prelube, On On On, Comment and Cost. The hareline table
 * has none of the long fields, and the iCal DESCRIPTION has no Comment and
 * keeps text the hares later delete. Both the HTML_SCRAPER and ICAL_FEED
 * adapters rely on this module so whichever one the merge pipeline picks as
 * canonical has the page's current values.
 */

// Cap sized to cover SFH3's full upcoming-event window (~110-140 events across
// 13 kennels). Every upcoming run with a /runs/ page is fetched on every
// scrape (the page owns its description) — a lower cap permanently starves
// events beyond the window (the Aug 15 `26.2H3 Run #7` event, #492/#493, was
// stuck because the first 30 by date were always the earliest upcoming ones).
//
// Wall-time budget under the 120s scrape maxDuration:
//   200 fetches ÷ BATCH_SIZE 10 = 20 batches
//   Per-batch latency on a healthy origin is ~300-500ms; under sustained slow
//   conditions (1-2s/batch) we still finish in 20-40s, leaving room for the
//   .ics fetch + merge pipeline. Enrichment failures are non-fatal so the
//   scrape degrades gracefully if sfh3.com gets slower.
//
// Possible later saving: consult the stored RawEvent (or the page's "Last
// updated") so unchanged runs skip the fetch, dropping steady-state cost from
// ~140 fetches/scrape to ~0 and letting BATCH_SIZE shrink back down.
const MAX_ENRICH_PER_SCRAPE = 200;
/** How many days back enrichment reaches for runs still lacking a name. */
const RECENT_RUN_DAYS = 14;
const BATCH_SIZE = 10;
/** Umbrellas longer than this (a season's dues) aren't a weekend: their run pages aren't read. */
const MAX_SERIES_DAYS = 14;
/** How far outside an umbrella's dates its runs can fall (Bay 2 Blackout's entry is the Thursday). */
const SERIES_PAD_DAYS = 3;

const SFH3_TRAIL_URL_RE = /sfh3\.com\/runs\/\d+/;
export const isSFH3RunUrl = (url: string | undefined): url is string => !!url && SFH3_TRAIL_URL_RE.test(url);

export interface SFH3Detail {
  /** "Kennel Run #N" (JSON-LD or `<title>`); a named run adds ": Name" in `<title>`. */
  title?: string;
  /** The run's own name (`#run_name`), when the hares gave it one. */
  name?: string;
  /** The page's Cost field ("$6"). */
  cost?: string;
  /**
   * Whether this is a run page at all (its "When" field or run title is there).
   * A login, error or maintenance page served with 200 would otherwise parse
   * to `description: null` and clear the stored text.
   */
  isRunPage: boolean;
  /** The `/events/N` the page says this run belongs to (the link above its title). */
  eventNum?: number;
  /**
   * Hare(s), Directions and Comment, each as "Label: value" separated by a
   * blank line: the layout of the iCal DESCRIPTION. `null` when the page has
   * none of them, so a field the hares deleted is cleared too. A Prelube or
   * On On On line stays in here only when its value is no venue (see
   * {@link splitSFH3AfterFields}).
   */
  description: string | null;
  /** The Prelube venue; `null` when the page has none, so one the hares deleted is cleared. */
  prelube: string | null;
  /** The On On On venue; `null` when the page has none, so one the hares deleted is cleared. */
  onAfter: string | null;
  /** The Comment field on its own (it is part of `description` too). */
  comment?: string;
}

/** Labels whose values make up the description, in the iCal DESCRIPTION's order. */
const DESCRIPTION_LABELS = ["run_hare", "run_hares", "run_directions", "run_prelube", "run_onafter", "run_comment"];

/** The value sfh3.com shows for a run nobody has signed up to hare. */
const HARE_SIGNUP_RE = /^sign up!?$/i;

/** The description labels that have their own columns, lower-cased, and the field each fills. */
const AFTER_FIELD_BY_LABEL = new Map<string, "prelube" | "onAfter">([
  ["prelube", "prelube"],
  ["on on on", "onAfter"],
]);

export interface SFH3AfterFields {
  /** The description without the blocks that moved into a column; `null` when nothing is left. */
  description: string | null;
  /** The Prelube venue, or `null` when the description has none that reads as a venue. */
  prelube: string | null;
  /** The On On On venue, or `null` when the description has none that reads as a venue. */
  onAfter: string | null;
}

/**
 * Split the "Prelube: X" and "On On On: Y" blocks of an SFH3 description (the
 * iCal DESCRIPTION's layout, which {@link parseSFH3DetailPage} also builds) out
 * into `prelube` and `onAfter`. Both feeds publish the same text for all 13 SFH3
 * kennels, so one function serves the iCal rows and the run pages.
 *
 * A block moves only when its value is a venue (`cleanOnAfterText`: not "TBD",
 * a bare link, or a pasted paragraph): one that is not stays in the description
 * as typed, so no text is lost, and its column is `null`. The first block of
 * each label wins. A column is `null`, never `undefined`, when the description
 * has none: the page and the feed own these fields, so a venue the hares delete
 * must clear the stored one (#3132), and an event always carries the same
 * tri-state so its fingerprint does not flip between scrapes.
 */
export function splitSFH3AfterFields(description: string | null | undefined): SFH3AfterFields {
  const found = new Map<"prelube" | "onAfter", string>();
  const kept: string[] = [];
  for (const block of splitDescriptionBlocks(description ?? "")) {
    const colon = block.indexOf(":");
    const label = colon < 0 ? "" : normalizeDescriptionKey(block.slice(0, colon));
    const field = AFTER_FIELD_BY_LABEL.get(label);
    const venue = field && !found.has(field) ? cleanOnAfterText(block.slice(colon + 1)) : undefined;
    if (field && venue) found.set(field, venue);
    else kept.push(block);
  }
  return {
    description: kept.length > 0 ? kept.join("\n\n") : null,
    prelube: found.get("prelube") ?? null,
    onAfter: found.get("onAfter") ?? null,
  };
}

export interface SFH3EnrichFailure {
  url: string;
  message: string;
}

type EnrichableEvent = RawEventData & { sourceUrl: string };

/**
 * Put back the contacts MultiHash hides from bots. A hare's email or phone is
 * served as `<span data-controller="obfusc">BASE64</span>`, and the page's own
 * script shows every visitor the link by running this same decoding. Without
 * it the base64 ends up in the description (#3465). One that doesn't decode is
 * dropped: its code is no use to a reader.
 */
function revealContacts($: cheerio.CheerioAPI): void {
  $('[data-controller="obfusc"]').each((_i, el) => {
    let link = "";
    try {
      link = decodeURIComponent(atob($(el).text()));
    } catch {
      // Not base64, or not a valid URI encoding.
    }
    $(el).html(link);
  });
}

/** Parse a SFH3 run detail page. Returns the canonical run name and Comment text if present. */
export function parseSFH3DetailPage(html: string): SFH3Detail {
  const $ = cheerio.load(html);
  revealContacts($);

  // Title comes from the JSON-LD Event block (structured, includes "Run #N").
  // Fallback: <title> tag, format "SFH3\n\t- 26.2H3 Run #7" → strip the "SFH3 -" prefix.
  let title: string | undefined;
  $('script[type="application/ld+json"]').each((_i, el) => {
    if (title) return;
    try {
      const data = JSON.parse($(el).text()) as { "@type"?: string; name?: string };
      if (data["@type"] === "Event" && typeof data.name === "string" && data.name.trim()) {
        title = data.name.trim();
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });
  if (!title) {
    // Use indexOf instead of a regex to avoid greedy-capture ReDoS patterns.
    const tagText = $("title").first().text().replaceAll(/\s+/g, " ").trim();
    const dashIdx = tagText.indexOf(" - ");
    if (dashIdx >= 0 && tagText.slice(0, dashIdx).trim().toUpperCase() === "SFH3") {
      title = tagText.slice(dashIdx + 3).trim();
    }
  }

  const name = $("#run_name").first().text().replaceAll(/\s+/g, " ").trim() || undefined;
  const lines: string[] = [];
  for (const id of DESCRIPTION_LABELS) {
    const field = readField($, id);
    if (!field || (id.startsWith("run_hare") && HARE_SIGNUP_RE.test(field.value))) continue;
    lines.push(`${field.label}: ${field.value}`);
  }

  // Only this block: Cost and Comment can link events the run isn't part of.
  const eventHref = $('.run_event a[href^="/events/"]').first().attr("href");
  const eventNum = eventHref ? Number.parseInt(eventHref.slice("/events/".length), 10) : undefined;

  const { description, prelube, onAfter } = splitSFH3AfterFields(lines.join("\n\n"));
  return {
    isRunPage: $('label[for="run_day_date"]').length > 0 || $(".run_title").length > 0,
    title,
    name,
    eventNum,
    cost: readField($, "run_cost")?.value,
    description,
    prelube,
    onAfter,
    comment: readField($, "run_comment")?.value,
  };
}

/**
 * The label text and value of one run-page field. Short fields sit in the
 * header table (`<th><label/></th><td>value</td>`); Directions and Comment are
 * a `.run_label` div followed by a `.run_content` div.
 */
function readField($: cheerio.CheerioAPI, id: string): { label: string; value: string } | undefined {
  const label = $(`label[for="${id}"]`).first();
  if (label.length === 0) return undefined;
  const value = label.closest("th").length > 0
    ? label.closest("tr").children("td").first()
    : label.closest(".run-key, .run_label").nextAll(".run_content").first();
  const text = decodeEntities(stripHtmlTags(value.html() ?? "")).replaceAll(/\s+/g, " ").trim();
  return text ? { label: label.text().trim(), value: text } : undefined;
}

/**
 * True when the title is the generic "{kennel slug} [Run|Trail] #N" form
 * that sfh3.com's detail-page JSON-LD serves for every event. Used as the
 * guard before letting a detail-page title OVERRIDE the current title —
 * if the hareline's `td.name` column already gave us something descriptive
 * (e.g. "420 Opening Day Trail, 2026 Edition!"), the generic detail-page
 * title would be a regression.
 *
 * The check is anchored on the event's own `kennelTag`: the title must
 * actually begin with that tag (space- and dot-normalized) before we'll
 * accept it as generic. That way a descriptive single-word-prefix title
 * like "Campout #5" is NOT treated as generic for an Agnews event — its
 * normalized prefix ("campout") isn't the kennel tag. An empty/missing
 * title is always generic.
 */
export function isGenericSFH3Title(title: string | undefined, kennelTag?: string): boolean {
  if (!title) return true;
  const trimmed = title.trim();
  if (trimmed === "") return true;
  // Without the event's kennelTag we can't distinguish "Agnews #1512" from
  // "Campout #5", so fail conservatively and let the caller preserve the
  // existing title.
  if (!kennelTag) return false;
  // Require a run number: a bare "agnews" or "agnews run" isn't generic, or a
  // detail-page JSON-LD title would clobber it (CodeRabbit review on PR #568).
  return isKennelRunMarkerTitle(trimmed, [kennelTag], { requireNumber: true });
}


/**
 * Apply detail-page extracted fields to an event in place. Returns true if
 * anything changed. The title override is GATED on the current title being
 * generic (#545): SFH3 kennels whose hareline `td.name` column carries a
 * descriptive event name (e.g. "420 Opening Day Trail, 2026 Edition!") must
 * not be clobbered by the detail page's generic JSON-LD title.
 */
function applyDetailToEvent(event: EnrichableEvent, detail: SFH3Detail): boolean {
  let touched = false;
  // The run's own name beats the "Kennel Run #N: Name" page title.
  const title = detail.name ?? detail.title;
  if (
    title
    && title !== event.title
    && isGenericSFH3Title(event.title, event.kennelTags[0])
  ) {
    event.title = title;
    touched = true;
  }
  // The page is where hares edit the run, so its fields replace the row's
  // description: the hareline row has none, and the iCal DESCRIPTION lacks the
  // Comment and keeps text the hares have since deleted (#3132, #3133).
  // Compared without `??`: a row with no description must still get the
  // explicit null, or merge keeps the stale text.
  // Prelube and On On On follow the same rule: a venue the hares deleted comes
  // back as an explicit null that clears the stored one.
  for (const key of ["description", "prelube", "onAfter"] as const) {
    if (detail[key] !== event[key]) {
      event[key] = detail[key];
      touched = true;
    }
  }
  if (detail.cost && detail.cost !== event.cost) {
    event.cost = detail.cost;
    touched = true;
  }
  return touched;
}

/** Run pages already read this scrape, by URL, so linking and enrichment fetch each once. */
export type SFH3PageCache = Map<string, SFH3Detail>;

/** Fetch and parse one run page; throws on non-2xx or a page that isn't a run page. */
async function fetchSFH3DetailPage(url: string): Promise<SFH3Detail> {
  const response = await safeFetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  const detail = parseSFH3DetailPage(await response.text());
  if (!detail.isRunPage) throw new Error("not a run page (no When field or run title)");
  return detail;
}

/** Capture `/events/{n}` and yield `sfh3-event-{n}` as a stable seriesId. */
const SFH3_UMBRELLA_ID_RE = /sfh3\.com\/events\/(\d+)/;

/**
 * SFH3's `calendar.ics` publishes an event (a campout or away weekend, but also
 * a dinner or a season's dues) as an all-day `/events/{n}` VEVENT beside the
 * timed `/runs/{m}` runs. The `/events/{n}` raw becomes the series parent, so
 * its description (theme, registration, lodging) lands on the parent card.
 *
 * A run joins the series only when its own page links that event. Sharing the
 * dates proves nothing: away events (Svalbard, EuroHash) and season dues cover
 * the local kennels' ordinary runs, and a linked run loses its own Hareline
 * card. A weekend trail whose page has no link keeps its card.
 *
 * Mutates `events` in place. Run pages are read only near short umbrellas; one
 * that can't be read leaves its run untagged for this scrape (merge never
 * unlinks) and is returned in `failures`.
 */
/** Find the `/events/N` umbrellas, mark each as series parent, and key them by N. */
function collectSFH3Umbrellas(events: RawEventData[]): Map<number, RawEventData> {
  const umbrellas = new Map<number, RawEventData>();
  for (const event of events) {
    const m = event.sourceUrl ? SFH3_UMBRELLA_ID_RE.exec(event.sourceUrl) : null;
    if (!m) continue;
    event.seriesId = `sfh3-event-${m[1]}`;
    event.seriesParent = true;
    umbrellas.set(Number.parseInt(m[1], 10), event);
  }
  return umbrellas;
}

/** `date` (YYYY-MM-DD) moved by `days`. */
function shiftIsoDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Whether a run dated `date` could belong to this umbrella, so its page is worth reading. */
function isNearShortUmbrella(umbrella: RawEventData, date: string): boolean {
  const end = umbrella.endDate ?? umbrella.date;
  return end < shiftIsoDate(umbrella.date, MAX_SERIES_DAYS)
    && date >= shiftIsoDate(umbrella.date, -SERIES_PAD_DAYS)
    && date <= shiftIsoDate(end, SERIES_PAD_DAYS);
}

export async function markSFH3SeriesMembership(
  events: RawEventData[],
  cache?: SFH3PageCache,
): Promise<{ failures: SFH3EnrichFailure[] }> {
  const umbrellas = collectSFH3Umbrellas(events);
  const candidates = events
    .filter((e): e is EnrichableEvent => isSFH3RunUrl(e.sourceUrl))
    .filter((e) => [...umbrellas.values()].some((u) => isNearShortUmbrella(u, e.date)));

  const { pages, failures } = await fetchSFH3RunPages(candidates, cache);
  const lastRunDate = new Map<RawEventData, string>();
  for (const { event, detail } of pages) {
    const umbrella = detail.eventNum === undefined ? undefined : umbrellas.get(detail.eventNum);
    if (!umbrella) continue;
    event.seriesId = umbrella.seriesId;
    if (event.date > (lastRunDate.get(umbrella) ?? "")) lastRunDate.set(umbrella, event.date);
  }

  // A one-day entry for a whole weekend ends on its last run. Skipped when a
  // nearby page wasn't read: that run could be the last one.
  const read = new Set<RawEventData>(pages.map((p) => p.event));
  const unread = candidates.filter((e) => !read.has(e));
  for (const [umbrella, date] of lastRunDate) {
    if (unread.some((e) => isNearShortUmbrella(umbrella, e.date))) continue;
    if (date > (umbrella.endDate ?? umbrella.date)) umbrella.endDate = date;
  }
  return { failures };
}

/** Read run pages in batches, reusing and filling `cache`. */
async function fetchSFH3RunPages(events: EnrichableEvent[], cache: SFH3PageCache = new Map()): Promise<{
  pages: { event: EnrichableEvent; detail: SFH3Detail }[];
  failures: SFH3EnrichFailure[];
}> {
  const pages: { event: EnrichableEvent; detail: SFH3Detail }[] = [];
  const failures: SFH3EnrichFailure[] = [];
  for (let b = 0; b < events.length; b += BATCH_SIZE) {
    const batch = events.slice(b, b + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (e) => cache.get(e.sourceUrl) ?? fetchSFH3DetailPage(e.sourceUrl)),
    );

    // Pair each result with its originating event URL for structured error reporting
    for (const [i, result] of results.entries()) {
      const event = batch[i];
      if (result.status === "rejected") {
        failures.push({ url: event.sourceUrl, message: String(result.reason) });
        continue;
      }
      cache.set(event.sourceUrl, result.value);
      pages.push({ event, detail: result.value });
    }
  }
  return { pages, failures };
}

/**
 * Fetch the run detail page for upcoming runs, and for unnamed runs up to
 * {@link RECENT_RUN_DAYS} old, and update title, description, prelube, on-after and cost in place.
 * Best-effort, capped at MAX_ENRICH_PER_SCRAPE per scrape. Mirrors the
 * SDH3/Frankfurt detail-page enrichment pattern.
 *
 * Hares sometimes name a run after it happened (Agnews #1528, #3130). Only the
 * iCal feed still lists a past run, and merge takes only its name (over a
 * "Kennel Run #N" title); a later write-up can't replace a filled description.
 *
 * @param events - Events to consider for enrichment (filtered in place).
 * @param options.now - Reference "now" for the date filter. Defaults to the current wall
 *   clock. Callers should pass the scrape start time to keep filtering consistent across a
 *   long-running scrape and to make tests deterministic.
 */
export async function enrichSFH3Events(
  events: RawEventData[],
  options: { now?: Date; cache?: SFH3PageCache } = {},
): Promise<{ enriched: number; failures: SFH3EnrichFailure[] }> {
  const referenceTime = options.now?.getTime() ?? Date.now();
  const isoDaysAgo = (days: number) => new Date(referenceTime - days * 86_400_000).toISOString().split("T")[0];
  // 24h buffer so events still happening "today" in any local timezone count as upcoming.
  const upcomingIso = isoDaysAgo(1);
  const recentIso = isoDaysAgo(RECENT_RUN_DAYS);
  const toEnrich = events
    .filter((e): e is EnrichableEvent => isSFH3RunUrl(e.sourceUrl))
    .filter((e) =>
      e.date >= upcomingIso
      || (e.date >= recentIso && isGenericSFH3Title(e.title, e.kennelTags[0])))
    // Sort by date ascending so the per-scrape cap always favors the soonest events
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_ENRICH_PER_SCRAPE);
  if (toEnrich.length === 0) return { enriched: 0, failures: [] };

  const { pages, failures } = await fetchSFH3RunPages(toEnrich, options.cache);
  const enriched = pages.filter(({ event, detail }) => applyDetailToEvent(event, detail)).length;

  return { enriched, failures };
}

const RUN_PAGE_URL_RE = /^https:\/\/[^/]+\/runs\/\d+$/;

/**
 * The `readRunPages` source setting: add what only the run page has, its Cost and Comment, to
 * the upcoming rows of another club's MultiHash feed (#3952 Stockholm). The feed keeps every
 * other field, so none of SFH3's title, series or on-after rules apply.
 *
 * A row whose page can't be read goes out without its description, so merge keeps the stored
 * one: the feed's text alone would overwrite a Comment added on an earlier scrape.
 */
export async function addRunPageCostAndComment(
  events: RawEventData[],
  options: { now: Date },
): Promise<{ enriched: number; failures: SFH3EnrichFailure[] }> {
  const upcomingIso = new Date(options.now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const upcoming = events
    .filter((e): e is EnrichableEvent => e.date >= upcomingIso && RUN_PAGE_URL_RE.test(e.sourceUrl ?? ""))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_ENRICH_PER_SCRAPE);

  const { pages, failures } = await fetchSFH3RunPages(upcoming);
  const unread = new Set(failures.map((f) => f.url));
  for (const event of upcoming) if (unread.has(event.sourceUrl)) event.description = undefined;
  for (const { event, detail } of pages) {
    // `null` clears a price the hares took off the page.
    event.cost = detail.cost ?? null;
    if (detail.comment) event.description = [event.description, `Comment: ${detail.comment}`].filter(Boolean).join("\n\n");
  }
  return { enriched: pages.length, failures };
}
