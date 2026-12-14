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

  const { description, prelube, onAfter } = splitSFH3AfterFields(lines.join("\n\n"));
  return {
    isRunPage: $('label[for="run_day_date"]').length > 0 || $(".run_title").length > 0,
    title,
    name,
    cost: readField($, "run_cost")?.value,
    description,
    prelube,
    onAfter,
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

/** Fetch one detail page; throws on non-2xx so Promise.allSettled records it as a failure. */
async function fetchSFH3DetailPage(event: EnrichableEvent): Promise<{ html: string; event: EnrichableEvent }> {
  const response = await safeFetch(event.sourceUrl, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${event.sourceUrl}`);
  }
  return { html: await response.text(), event };
}

/** Capture `/events/{n}` and yield `sfh3-event-{n}` as a stable seriesId. */
const SFH3_UMBRELLA_ID_RE = /sfh3\.com\/events\/(\d+)/;

/**
 * SFH3's `calendar.ics` publishes multi-day campouts as a `/events/{n}` umbrella
 * VEVENT (all-day, multi-day DTSTART/DTEND, no startTime) PLUS per-day
 * `/runs/{m}` trail VEVENTs (timed, with hares + venue). Pre-#1560 the iCal
 * adapter would suppress the umbrella to avoid a duplicate canonical Event —
 * but that path threw away the umbrella's rich description (weekend theme,
 * registration link, lodging info), which is exactly the metadata users want
 * on the parent series card.
 *
 * Instead, mark series membership in place:
 *
 *  - The `/events/{n}` umbrella raw gets `seriesId = "sfh3-event-{n}"`,
 *    `seriesParent: true`. Its `endDate` is already populated by
 *    `buildRawEventFromVEvent` from DTSTART/DTEND when the VEVENT is multi-day
 *    all-day. Falls back to inferring from trail-date max when DTEND wasn't
 *    multi-day or wasn't set (defensive — should not happen for live SFH3).
 *  - Each `/runs/{m}` trail whose `(kennelTag, date)` falls inside an
 *    umbrella's `[date, endDate]` window picks up the same `seriesId`
 *    (no `seriesParent` flag). The merge pipeline's `linkMultiDaySeries`
 *    then links them via `parentEventId`.
 *
 * Mutates `events` in place; returns `void` (Sonar S3516 — when every return
 * path returns the same reference, the return is just noise). Callers
 * continue using the same array reference they passed in. Trails outside
 * any umbrella window are untouched. Co-hosted umbrellas (multiple
 * kennelTags) attach trails for every overlapping (kennel, date) — a
 * sibling kennel's standalone trail is not pulled into the series.
 *
 * Safe to call unconditionally — returns early when no `sfh3.com/events/`
 * URLs are present, so non-SFH3 iCal feeds pass through untouched.
 */
type SFH3Umbrella = { event: RawEventData; seriesId: string; eventNum: number; kennelTags: string[] };

/**
 * Pass 1: find `/events/N` umbrellas, mark each as series parent in place,
 * and return a deterministically-sorted list for the trail-tagging pass.
 * Sort key: earliest start, then lowest `/events/N` id — never the iCal
 * feed's server-controlled VEVENT order (Codex P2 review).
 */
function collectSFH3Umbrellas(events: RawEventData[]): SFH3Umbrella[] {
  const umbrellas: SFH3Umbrella[] = [];
  for (const event of events) {
    if (!event.sourceUrl) continue;
    const m = SFH3_UMBRELLA_ID_RE.exec(event.sourceUrl);
    if (!m) continue;
    const eventNum = Number.parseInt(m[1], 10);
    const seriesId = `sfh3-event-${m[1]}`;
    event.seriesId = seriesId;
    event.seriesParent = true;
    umbrellas.push({
      event,
      seriesId,
      eventNum,
      kennelTags: event.kennelTags.map((t) => t.toLowerCase()),
    });
  }
  umbrellas.sort((a, b) => {
    if (a.event.date !== b.event.date) return a.event.date.localeCompare(b.event.date);
    return a.eventNum - b.eventNum;
  });
  return umbrellas;
}

/**
 * Resolve the first umbrella whose window matches a trail's date. Returns
 * `null` if the trail isn't in any umbrella's date window. `umbrellas` is
 * expected to be pre-sorted by `collectSFH3Umbrellas` (earliest start +
 * lowest `/events/N` id tiebreaker).
 *
 * Plain-string `<` / `>` comparisons are safe for YYYY-MM-DD date strings.
 *
 * #1560 PR D — the previous version also required `trailTags ∩ umbrella.kennelTags
 * ≠ ∅` (`sharesKennel`). That rejected BAWC5-style weekends where the umbrella
 * VEVENT is tagged with the host kennel `["sfh3"]` but the actual weekend
 * trails happen at sibling Bay Area kennels (`marinh3`, `svh3`, `gph3`,
 * `fhac-u`, `ebh3` — verified against prod RawEvent rows for the Jun 19-21
 * BAWC5 2026 weekend). The SFH3 iCal feed is already pre-scoped to SF Bay
 * kennels via `kennels=all` so any `/runs/M` in an umbrella's date window is
 * by construction a participating sibling. Dropping the filter unlocks the
 * full series-parent + sibling-kennel-children rendering on `/kennels/sfh3`.
 *
 * **Overlap disambiguation** (Codex review on PR D): if two umbrellas'
 * date windows overlap on the trail's date, fall back to kennel-overlap as
 * a discriminator. This protects against the edge case where a regular
 * trail happens to share dates with a campout AND a second umbrella (e.g.
 * an Interhash registration window that overlaps SFH3's weekly cadence).
 * Single-umbrella matches stay unconditional (the BAWC5 / Bay 2 Blackout
 * happy path). Ambiguous matches with no kennel overlap return `null` and
 * fail loud rather than silently re-parent the wrong trail.
 *
 * Real-world SFH3 publishes one umbrella per weekend, so the disambiguation
 * branch fires ~never; this is purely defense in depth.
 */
function findUmbrellaForTrail(
  trail: RawEventData,
  umbrellas: SFH3Umbrella[],
): SFH3Umbrella | null {
  const candidates: SFH3Umbrella[] = [];
  for (const u of umbrellas) {
    const windowStart = u.event.date;
    const windowEnd = u.event.endDate ?? u.event.date;
    if (trail.date < windowStart || trail.date > windowEnd) continue;
    candidates.push(u);
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  // Multiple overlapping umbrellas — disambiguate by kennel overlap.
  // Lowercase both sides so `["SFH3"]` from iCal matches `["sfh3"]` from HTML.
  const trailTags = new Set(trail.kennelTags.map((t) => t.toLowerCase()));
  const matched = candidates.find((u) =>
    u.event.kennelTags.some((t) => trailTags.has(t.toLowerCase())),
  );
  return matched ?? null;
}

/**
 * Pass 2: tag each `/runs/M` trail whose `(kennel, date)` falls inside an
 * umbrella's window with that umbrella's seriesId. Also collect the
 * latest-matched trail date per series for the post-hoc endDate inference
 * pass (used only when the umbrella's DTEND came in single-day — defensive,
 * live SFH3 always supplies DTEND).
 */
function tagSFH3TrailsToUmbrellas(
  events: RawEventData[],
  umbrellas: SFH3Umbrella[],
): Map<string, string> {
  const inferredEndDateBySeries = new Map<string, string>();
  for (const event of events) {
    if (!isSFH3RunUrl(event.sourceUrl)) continue;
    const u = findUmbrellaForTrail(event, umbrellas);
    if (!u) continue;
    event.seriesId = u.seriesId;
    const prior = inferredEndDateBySeries.get(u.seriesId);
    if (!prior || event.date > prior) {
      inferredEndDateBySeries.set(u.seriesId, event.date);
    }
  }
  return inferredEndDateBySeries;
}

/** Pass 3: fill `endDate` on umbrellas that lacked DTEND, using the
 *  latest-matched trail date discovered in pass 2. */
function backfillUmbrellaEndDates(
  umbrellas: SFH3Umbrella[],
  inferredEndDateBySeries: Map<string, string>,
): void {
  for (const u of umbrellas) {
    if (u.event.endDate) continue;
    const inferred = inferredEndDateBySeries.get(u.seriesId);
    if (inferred && inferred > u.event.date) u.event.endDate = inferred;
  }
}

export function markSFH3SeriesMembership(events: RawEventData[]): void {
  const umbrellas = collectSFH3Umbrellas(events);
  if (umbrellas.length === 0) return;
  const inferredEndDateBySeries = tagSFH3TrailsToUmbrellas(events, umbrellas);
  backfillUmbrellaEndDates(umbrellas, inferredEndDateBySeries);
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
  options: { now?: Date } = {},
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

  const failures: SFH3EnrichFailure[] = [];
  let enriched = 0;

  for (let b = 0; b < toEnrich.length; b += BATCH_SIZE) {
    const batch = toEnrich.slice(b, b + BATCH_SIZE);
    const results = await Promise.allSettled(batch.map(fetchSFH3DetailPage));

    // Pair rejected promises with their originating event URL for structured error reporting
    for (const [i, result] of results.entries()) {
      if (result.status === "rejected") {
        failures.push({ url: batch[i].sourceUrl, message: String(result.reason) });
        continue;
      }
      const { html, event } = result.value;
      const detail = parseSFH3DetailPage(html);
      if (!detail.isRunPage) {
        failures.push({ url: event.sourceUrl, message: "not a run page (no When field or run title)" });
        continue;
      }
      if (applyDetailToEvent(event, detail)) enriched++;
    }
  }

  return { enriched, failures };
}
