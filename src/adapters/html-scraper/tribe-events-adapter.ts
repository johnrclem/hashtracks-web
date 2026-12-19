import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { hasAnyErrors } from "../types";
import { buildDateWindow, extractHashRunNumber, isPlaceholder, normalizeDescriptionKey } from "../utils";
import { fetchTribeEvents, type TribeEvent } from "../tribe-events";
import { extractHares } from "../hare-extraction";

/**
 * Config-driven adapter for "The Events Calendar" (Tribe) REST sites.
 *
 * The Tribe REST utility (`fetchTribeEvents`) is already used by a bespoke
 * per-kennel adapter (ChooChooH3). This shared adapter generalizes that: any
 * WordPress kennel running the plugin onboards with a config block, no new
 * adapter file. It is dispatched by CONFIG, not URL (see `getAdapter`), so it
 * can coexist with another adapter on the same host — Sydney Larrikins already
 * has a URL-routed weekly HTML scraper on `sydney.larrikins.org`, and its Tribe
 * "special events" feed lives at the same host root. (#2391)
 */
export interface TribeEventsConfig {
  /** Discriminator: routes an HTML_SCRAPER source to this adapter by config. */
  tribeEvents: true;
  /** Kennel shortName/code to assign all events to. */
  kennelTag: string;
  /**
   * Earliest event date to request, "YYYY-MM-DD". Omit for the live source
   * (defaults to today → upcoming only, which pairs with `upcomingOnly` reconcile
   * so past specials freeze instead of being cancelled). Set to a past date only
   * for a one-shot historical backfill.
   */
  startDate?: string;
  /** Fallback "HH:MM" when the API reports an all-day event (no meaningful time). */
  defaultStartTime?: string;
  /**
   * Map Tribe "organizers" to `hares` (comma-joined, sorted). Opt-in: only for
   * sites that file the trail's hares as event organizers (Worthy Winchester; Dayton H3).
   * A description hares line still wins when it names more people and no
   * placeholder (#3431; see `organizerOrDescriptionHares`).
   */
  haresFromOrganizers?: boolean;
  /**
   * Parse `runNumber` from the title's first `#NNN` (shared
   * `extractHashRunNumber`). Opt-in: joint-trail titles like
   * "Dayton H3 #1670/ SCH4 #1456" yield the host kennel's number only when the
   * host is listed first, which is true for the opted-in sources.
   */
  runNumberFromTitle?: boolean;
  /**
   * Parse `runNumber` from a title that starts "Run NNNN" (no `#`), e.g.
   * "Run 2159 – The Golden Lion". Opt-in and fixed-pattern, so the existing
   * `#NNN` sources are untouched. Takes precedence over `runNumberFromTitle`.
   */
  runNumberFromRunTitle?: boolean;
  /**
   * Titles shaped "Run NNNN – <segment>" carry a venue (or a theme) in the segment,
   * not a title. Opt-in (Worthy Winchester H3). Per event:
   *   - segment is "TBC"                       -> no title, no location from the segment
   *   - segment ends in a UK postcode          -> location = segment, no title
   *   - Tribe venue present, no postcode       -> segment kept as the title (a theme)
   *   - no Tribe venue, no postcode            -> location = segment, no title
   * Also normalizes the description (see `cleanTribeDescription`). With no title
   * the merge step synthesizes "<Kennel> Trail #N".
   */
  titleVenueSegment?: boolean;
  /** Defensive cap on total events returned. */
  maxEvents?: number;
  /**
   * Read by the reconcile step (scrape.ts), NOT this adapter — documented here
   * so the source's config shape is discoverable in one place. Forward-only
   * special-events feeds set this so a passed one-off isn't cancelled when it
   * drops out of the upcoming window.
   */
  upcomingOnly?: boolean;
}

/** True when a source config opts into the shared Tribe adapter. */
export function isTribeEventsConfig(config: unknown): config is TribeEventsConfig {
  if (!config || typeof config !== "object") return false;
  const c = config as Record<string, unknown>;
  return c.tribeEvents === true && typeof c.kennelTag === "string" && c.kennelTag.length > 0;
}

/** "Run 2159 – Venue": run number then a dash (en dash, em dash or hyphen). */
const RUN_TITLE_RE = /^Run\s+(\d+)\s*[\u2013\u2014-]\s*(.*)$/;
/** UK postcode at the end of a segment ("SO23 0JZ", "SO23 7AB"). */
const UK_POSTCODE_END_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/;

/** Parse the number from a "Run NNNN – …" title (no `#`). */
function extractRunTitleNumber(title: string): number | undefined {
  const m = RUN_TITLE_RE.exec(title);
  if (!m) return undefined;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Split a "Run NNNN – <segment>" title into the event's `title` and `location`
 * (see `TribeEventsConfig.titleVenueSegment`). A title that doesn't match the
 * shape is kept as is.
 */
function splitRunTitle(e: TribeEvent): { title?: string; location?: string } {
  const venueLocation = e.location || e.venue;
  const segment = RUN_TITLE_RE.exec(e.title)?.[2].trim();
  if (segment === undefined) return { title: e.title, location: venueLocation };
  if (segment === "" || /^TBC$/i.test(segment)) return { title: undefined, location: venueLocation };
  if (UK_POSTCODE_END_RE.test(segment)) return { title: undefined, location: segment };
  if (e.venue) return { title: segment, location: venueLocation };
  return { title: undefined, location: segment };
}

/**
 * Tidy a Tribe description: cut the "Add to calendar" widget footer and everything
 * after it, drop the stray "@" the schedule block leaves behind, drop lines that
 * only echo the organizer names (they are already the hares), and collapse blank
 * lines. Returns undefined when nothing meaningful remains.
 */
export function cleanTribeDescription(description: string | undefined, organizers: string[]): string | undefined {
  if (!description) return undefined;
  const echoes = new Set([organizers.join(" & ").toLowerCase(), ...organizers.map((o) => o.toLowerCase())]);
  const lines: string[] = [];
  for (const raw of description.split("\n")) {
    const line = raw.trim();
    if (/^add to calendar$/i.test(line)) break;
    if (line === "" || line === "@" || echoes.has(line.toLowerCase())) continue;
    lines.push(line.replace(/^@\s+/, ""));
  }
  return lines.length > 0 ? lines.join("\n") : undefined;
}

const TITLE_SEGMENT_SEP_RE = /\s[–—-]\s/g;

/** #3036: drop a closing title segment that only repeats the hares ("MCH3 #1054 – Hashmas – Whore with no Name and Semen Commander"). */
function stripTrailingHares(title: string | undefined, hares: string | null | undefined): string | undefined {
  if (!title || !hares) return title;
  const separators = [...title.matchAll(TITLE_SEGMENT_SEP_RE)];
  const last = separators.at(-1);
  if (last?.index === undefined) return title;
  const tail = title.slice(last.index + last[0].length);
  return normalizeDescriptionKey(tail) === normalizeDescriptionKey(hares) ? title.slice(0, last.index).trimEnd() : title;
}

/** A trailing doubt about the hares: "Piggy Front & Herr Flick (possibly)". */
const HARE_QUALIFIER_RE = /\s*\((?:possibly|maybe|probably|tbc|tbd|\?)\)\s*$/i;

/**
 * Hares named in the description ("Your hares will be …", #3036), without a
 * trailing "(possibly)". `null` (extractHares' "clear the hares") passes through.
 */
function descriptionHares(description: string | undefined): string | null | undefined {
  if (!description) return undefined;
  const hares = extractHares(description);
  return typeof hares === "string" ? hares.replace(HARE_QUALIFIER_RE, "") : hares;
}

/** The names in a hares string: "TK and Hoi Sin" and "Hoi Sin & Noodle" each name 2. */
function hareNames(hares: string): string[] {
  return hares.split(/\s*(?:,|&|\+|\/|\band\b)\s*/i).map((name) => name.trim()).filter(Boolean);
}

/**
 * Hares for a source that files them as organizers. A description hares line
 * that names more people wins (#3431 Worthy: organizer "TimeKeeper", description
 * "Hares: TK and Hoi Sin"); otherwise the organizers, then the description.
 */
function organizerOrDescriptionHares(organizers: string[], fromDescription: string | null | undefined): string | null | undefined {
  const fromOrganizers = organizers.join(", ");
  if (!fromOrganizers) return fromDescription;
  if (!fromDescription) return fromOrganizers;
  // "Piggy Front & TBC" names no one the organizers don't, so it never wins.
  const names = hareNames(fromDescription);
  if (names.some(isPlaceholder)) return fromOrganizers;
  return names.length > hareNames(fromOrganizers).length ? fromDescription : fromOrganizers;
}

/** Map one normalized Tribe event to RawEventData under the source's config. */
function toRawEvent(e: TribeEvent, config: TribeEventsConfig, sourceUrl: string): RawEventData {
  const split = config.titleVenueSegment ? splitRunTitle(e) : { title: e.title, location: e.location || e.venue };
  const fromDescription = descriptionHares(e.description);
  const hares = config.haresFromOrganizers ? organizerOrDescriptionHares(e.organizers, fromDescription) : fromDescription;
  let runNumber: number | undefined;
  if (config.runNumberFromRunTitle) runNumber = extractRunTitleNumber(e.title);
  else if (config.runNumberFromTitle) runNumber = extractHashRunNumber(e.title);
  return {
    date: e.date,
    // Multi-day span (campout weekend) — undefined for single-day events,
    // which merge.ts treats as "no endDate" (its gated-spread convention).
    endDate: e.endDate,
    // All-day events carry a meaningless 00:00 from the API; drop it (or use
    // the configured fallback) so the card doesn't render "midnight".
    startTime: e.allDay ? config.defaultStartTime : (e.startTime ?? config.defaultStartTime),
    kennelTags: [config.kennelTag],
    title: stripTrailingHares(split.title, hares),
    description: config.titleVenueSegment ? cleanTribeDescription(e.description, e.organizers) : e.description,
    location: split.location,
    cost: e.cost,
    hares,
    runNumber,
    sourceUrl: e.url ?? sourceUrl,
  };
}

export class TribeEventsAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    if (!isTribeEventsConfig(source.config)) {
      const message = "TribeEventsAdapter: config must set { tribeEvents: true, kennelTag: string }";
      return { events: [], errors: [message], errorDetails: { fetch: [{ message }] } };
    }
    const config = source.config;
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    // Fail closed: with no explicit startDate the API request defaults to today,
    // so the feed is forward-only. Reconcile would then cancel past sole-source
    // events that aged out of the upcoming list unless the source is marked
    // `upcomingOnly` (scrape.ts clamps reconcile to the future for those). Refuse
    // to run rather than silently drive a destructive reconcile — a forward-only
    // source MUST opt in, and a future onboarding of this shared adapter can't
    // forget it. A one-shot backfill sets an explicit startDate and is exempt
    // (it routes through processRawEvents, not the live reconcile path). (#2391)
    if (config.startDate === undefined && config.upcomingOnly !== true) {
      const message =
        "TribeEventsAdapter: a forward-only feed (no startDate) requires config.upcomingOnly:true so reconcile cannot cancel past events";
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: source.url, message }] } };
    }

    const result = await fetchTribeEvents(source.url, {
      perPage: 50,
      maxEvents: config.maxEvents ?? 200,
      startDate: config.startDate,
    });
    if (result.error) {
      errorDetails.fetch = [{ url: source.url, status: result.error.status, message: result.error.message }];
      return { events: [], errors: [result.error.message], errorDetails };
    }

    const { minDate, maxDate } = buildDateWindow(options?.days ?? 180);

    const events: RawEventData[] = [];
    for (const e of result.events) {
      const asDate = new Date(`${e.date}T12:00:00Z`);
      if (asDate < minDate || asDate > maxDate) continue;
      events.push(toRawEvent(e, config, source.url));
    }

    // Surface silent schema drift (e.g. a plugin upgrade renaming fields →
    // everything skipped) as a soft error so health monitoring catches it.
    if (result.skippedCount > 0) {
      errors.push(
        `Skipped ${result.skippedCount}/${result.rawCount} tribe events (missing title or date — possible schema change)`,
      );
    }

    // A truncated fetch (upstream has more events than maxEvents) MUST block
    // reconcile — an empty errors[] would let scrape.ts reconcile against an
    // incomplete set and cancel valid events beyond the cap. scrape.ts gates
    // reconcile on errors.length === 0, so pushing an error is the block. (#2391)
    if (result.capReached) {
      errors.push(
        `Tribe fetch truncated at maxEvents=${config.maxEvents ?? 200} — results incomplete; reconcile skipped to avoid cancelling un-fetched events`,
      );
    }

    return {
      events,
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        kennelTag: config.kennelTag,
        rawCount: result.rawCount,
        eventsInWindow: events.length,
        skippedCount: result.skippedCount,
        fetchDurationMs: result.fetchDurationMs,
      },
    };
  }
}
