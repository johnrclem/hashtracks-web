import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import type { EventStatus, SourceType } from "@/generated/prisma/client";
import type { RawEventData, MergeResult } from "@/adapters/types";
import { parseUtcNoonDate, toIsoDateString } from "@/lib/date";
import { regionTimezone, getLabelForUrl, stripUrlsFromText, timeToMinutes } from "@/lib/format";
import { composeUtcStart } from "@/lib/timezone";
import { isRecordNotFound, isUniqueConstraintViolation } from "@/lib/prisma-errors";
import { generateFingerprint } from "./fingerprint";
import { resolveKennelTag, resolveKennelTags, clearResolverCache, describeUnmatched, primeSourceKennelCodes } from "./kennel-resolver";
import { createGeocodeCache, extractCoordsFromMapsUrl, geocodeVenue, isValidCoords, lookupMapsPlace, resolveShortMapsUrl, reverseGeocode, parseDMSFromLocation, stripDMSFromLocation, type GeocodeCache } from "@/lib/geo";
import { isPlaceholder, US_STATE_CODES, isThemelessPlaceholderTitle, isKennelRunMarkerTitle, decodeEntities, replaceBrTags, HARE_BOILERPLATE_RE, CTA_EMBEDDED_PATTERNS } from "@/adapters/utils";
import { containsHarePii, scrubHarePii } from "@/adapters/hare-pii";
import { LOCATION_EMAIL_CTA_RE } from "./audit-checks";
import { levenshtein } from "@/lib/fuzzy";
import { createEventWithKennel, type EventCreateScalars } from "@/lib/event-write";
import { detectVenueWeekendEndDate } from "./venue-weekend";
import { linkSameTitleConsecutiveClusters, RUN_FILLER_WORDS, words } from "./same-title-cluster";
import { CURRENT_RAW_SQL, POSTED_RUN_RAW_SQL } from "./kennel-evidence";

/**
 * Admin lock predicate: an event whose `adminCancelledAt` is non-null has been
 * explicitly cancelled by an admin and must not be auto-restored to CONFIRMED
 * by any merge code path. Centralized here so all restore sites consult the
 * same invariant — see refreshExistingEvent and upsertCanonicalEvent below.
 *
 * Spec: docs/superpowers/specs/2026-05-01-cancellation-override-design.md
 */
export function isAdminLocked(event: { adminCancelledAt: Date | null }): boolean {
  return event.adminCancelledAt !== null;
}

/**
 * True when a source listing `existing` again should turn it back on. Not when an
 * admin cancelled it, and not for a row that itself calls the run off.
 */
function shouldAutoRestore(
  existing: { status: EventStatus; adminCancelledAt: Date | null },
  event: RawEventData,
): boolean {
  return existing.status === "CANCELLED" && !isAdminLocked(existing) && !event.calledOff;
}

// Strip a trailing "(text/call/… for address)" parenthetical when its body
// starts with a contact verb AND carries a contact-info signal (3+ digits, @,
// or "for <noun>"). Legit parens like "(Call Center entrance)" or
// "The Pub (upstairs)" survive — both gates must fire.
const CTA_VERB_PREFIX_RE = /^(?:text|call|phone|ping|msg|message)\b/i;
const CONTACT_SIGNAL_RE = /\d{3,}|@|\bfor\s+(?:address|info|directions|details|location)\b/i;

function stripTrailingContactCtaParen(input: string): string {
  const trimmed = input.trimEnd();
  if (!trimmed.endsWith(")")) return input;
  const openIdx = trimmed.lastIndexOf("(");
  if (openIdx === -1) return input;
  const inner = trimmed.slice(openIdx + 1, -1);
  if (!CTA_VERB_PREFIX_RE.test(inner) || !CONTACT_SIGNAL_RE.test(inner)) return input;
  return trimmed.slice(0, openIdx).trimEnd();
}

/** Map kennel country field to Google Geocoding ccTLD region bias code. */
function countryToRegionBias(country?: string | null): string | undefined {
  if (!country) return undefined;
  const normalized = country.toUpperCase();
  if (normalized === "US" || normalized === "USA") return "us";
  if (normalized === "UK" || normalized === "GB") return "gb";
  if (normalized === "IE" || normalized === "IRELAND") return "ie";
  return undefined;
}

/**
 * Resolve the region bias Google Geocoding should use for an event. Prefers the
 * per-event `countryOverride` when the adapter set one (e.g. an annual overseas
 * trip leaving the kennel's home country). An empty-string override means "no
 * bias" — intentionally skip the kennel's default.
 */
function resolveRegionBias(
  event: RawEventData,
  kennelCountry: string | null | undefined,
): string | undefined {
  if (event.countryOverride !== undefined) {
    return event.countryOverride === ""
      ? undefined
      : countryToRegionBias(event.countryOverride);
  }
  return countryToRegionBias(kennelCountry);
}

/**
 * Sanitize raw event fields: decode HTML entities in text fields.
 * Applied at the top of processNewRawEvent() so all downstream sanitizers receive clean text.
 */
/**
 * Build the `endDate` patch fragment for the higher-trust update path
 * (PR H.7 — Sonar S3358 extraction of the nested ternary). Tri-state:
 *   - `event.endDate === undefined` AND fallback set → write fallback
 *   - `event.endDate === undefined` AND no fallback  → no patch (preserve)
 *   - `event.endDate === ""` / `null` → explicit clear
 *   - `event.endDate` string → overwrite
 */
function resolveEndDateUpdate(
  rawEndDate: string | undefined | null,
  canonicalFallback: string | null,
): { endDate?: Date | null } {
  if (rawEndDate === undefined) {
    return canonicalFallback
      ? { endDate: parseUtcNoonDate(canonicalFallback) }
      : {};
  }
  return { endDate: rawEndDate ? parseUtcNoonDate(rawEndDate) : null };
}

function sanitizeRawFields(event: RawEventData): void {
  // Decode first so an encoded `&lt;br&gt;` is caught too. Every one of these
  // fields renders as plain text, so a literal `<br>` would show on screen.
  const clean = (text: string, separator: " " | ", " | "\n") => replaceBrTags(decodeEntities(text), separator);
  if (event.title) event.title = clean(event.title, " ");
  if (event.hares) event.hares = clean(event.hares, ", ");
  if (event.location) event.location = clean(event.location, ", ");
  if (event.description) event.description = clean(event.description, "\n");

  // Extract "Hared by X" from title to hares field (e.g., H5 Harrisburg calendar).
  // Gate on `=== undefined` (no signal), NOT `!event.hares`: an adapter that
  // emits `hares: null` is an EXPLICIT clear of a recognized non-hare (#2032
  // self-heal). Treating that null like "missing" would let this generic,
  // lower-context title fallback resurrect a hare and reintroduce the exact
  // stale value the clear is meant to scrub, before fingerprint/merge.
  if (event.title && event.hares === undefined) {
    const haredByMatch = event.title.match(/\s+Hared?\s+by\s+(.+)$/i);
    if (haredByMatch) {
      event.hares = haredByMatch[1].trim().replace(TRAILING_RUN_NUMBER_RE, "");
      event.title = event.title.slice(0, haredByMatch.index).replace(/,$/, "").trim();
    }
  }

  // PR H (#1560 audit follow-up) — venue-weekend campout heuristic.
  // Run here so it generalizes across all adapters, not just Hash Rego.
  // Conditions:
  //   - The adapter said nothing about the end (don't override an explicit
  //     date range from the source — e.g. Hash Rego's parser already runs
  //     this same heuristic, so its RawEventData arrives with endDate set
  //     and this call is a no-op). "" is also an answer: Tidewater sends it
  //     for an event that ends the day it starts.
  //   - This raw isn't an explicit series parent or child — the series
  //     logic in mergePipeline handles those endDates separately.
  //   - We have both a description and a date string to anchor on.
  // Surfaced 4 non-Hash-Rego A.2 audit findings (#1718): Hollyweird HapPy
  // Hour Brewfish/Tin Fish, RIH3 40th Analversary, KWH3 Anniversary 1993.
  if (event.endDate === undefined && !event.seriesId && !event.seriesParent && event.description && event.date) {
    const detected = detectVenueWeekendEndDate(
      event.description,
      event.title ?? "",
      event.date,
    );
    if (detected) event.endDate = detected;
  }
}

// "Pick-Up Hash!", or with a comment: "Pick Up Hash - it's you!", "Pick-up Hash (unless …)".
const PICK_UP_HASH_RE = /^pick[\s-]?up\s+hash(?:[!.]*$|\s*[-–—(])/i;

/** "TBD - To volunteer, …", "TBD Volunteer to Hare", "Who knows! (No, …" (#4040): the slot is open. "TBD - SDH3 Mismanagement & other super hares" names some. */
const OPEN_SLOT_OPENING_RE = /^(?:tb[ad] ?(?:\(|- to volunteer|volunteer)|who knows ?(?:[?!,-]|$))/i;
/** "Optional – anyone wants to set a run …??" (#3920), "Anyone wanna volunteer?". */
const ASKS_ANYONE_RE = /\banyone (?:who )?(?:wants? to|wanna) (?:set|lay|hare|volunteer)\b/i;

/** Text that asks for a hare instead of naming one. "Spermin Williams & anyone who wants to join" names one. */
function isOpenHareSlot(hares: string): boolean {
  return OPEN_SLOT_OPENING_RE.test(hares) || (/^(?:optional|anyone)\b/i.test(hares) && ASKS_ANYONE_RE.test(hares));
}

/** "Cl*terature & TLP (Trail 14)" (#4130): the run's number in brackets after the names. */
const TRAILING_RUN_NUMBER_RE = / ?\((?:trail|run|hash) ?#? ?\d{1,4}\)$/i;

/**
 * Sanitize hares text: strip placeholders, truncate at boilerplate markers,
 * and cap length at 200 chars with smart truncation at last delimiter.
 */
export function sanitizeHares(hares: string | undefined | null): string | null {
  if (!hares) return null;
  let h = hares.trim();
  if (!h) return null;
  if (isPlaceholder(h)) return null;

  // Filter CTA/volunteer placeholders that aren't real hare names — sentence-shaped
  // CTAs (e.g. "We need a Hare, Contact Full Load!" — Makesweat City H3 #1920)
  // get caught here so adapters don't need to special-case per-source. See #963.
  if (/^(?:sign[\s\u00A0]*up!?|volunteers?(?: please)?)$/i.test(h)) return null;
  if (isOpenHareSlot(h)) return null;
  for (const re of CTA_EMBEDDED_PATTERNS) {
    if (re.test(h)) return null;
  }

  // Reject bare URLs (e.g., Google Maps links extracted as hare names)
  if (/^https?:\/\//i.test(h)) return null;

  // Reject single-character values (no real hash name is 1 char — likely a scraping artifact)
  if (h.length === 1) return null;

  // #3158 BARH3 "Hare: Pick-Up Hash!": a pick-up hash has no set hare, the
  // pack picks one on the day. A statement that there is no hare, not a name.
  if (PICK_UP_HASH_RE.test(h)) return null;

  // #2392 Tacoma H3 — a bare 4-digit year leaked from an "… Analversary (1987)"
  // title parenthetical is never a hare name. Reject as an explicit clear.
  if (/^(?:19|20)\d{2}$/.test(h)) return null;

  // Strip "Hare is " / "Hare: " prefix (some calendars embed the label in the value)
  h = h.replace(/^Hares?\s+(?:is|are|=)\s+/i, "").trim();

  // Truncate at trailing logistics clauses (e.g., ", we are still taking applications...")
  h = h.replace(/,\s*(?:and we |we |still |also |please |but )\b.*/i, "").trim();

  // Strip phone numbers / emails embedded mid-string so PII never reaches a
  // canonical public event (#2227 — Seoul H3, generalized to every adapter).
  // Gated on containsHarePii so non-PII hares pass through byte-identical (no
  // separator normalization → no fingerprint/audit churn across the corpus).
  // Runs before the boilerplate search so co-hares are rescued after a mid-string
  // phone (e.g. "Alice (415) 555-1212 & Bob" → "Alice & Bob"), which the
  // boilerplate `(\d{3})` truncation would otherwise drop. Sits after
  // decodeEntities (in sanitizeRawFields) so HTML-encoded "+"/digits are seen decoded.
  if (containsHarePii(h)) {
    const scrubbed = scrubHarePii(h);
    if (!scrubbed) return null;
    h = scrubbed;
  }

  // Truncate at boilerplate markers (description text leaked into hares).
  // If the whole value matches (idx === 0), drop it entirely — e.g. "On On Q"
  // #819 — rather than storing an empty string that would pass through merge.
  const boilerplateIdx = h.search(HARE_BOILERPLATE_RE);
  if (boilerplateIdx === 0) return null;
  if (boilerplateIdx > 0) {
    h = h.slice(0, boilerplateIdx).trim();
    if (!h) return null;
  }

  // Cap at 200 chars with smart truncation at last delimiter
  if (h.length > 200) {
    const truncated = h.slice(0, 200);
    const lastDelim = Math.max(
      truncated.lastIndexOf(","),
      truncated.lastIndexOf(";"),
      truncated.lastIndexOf("&"),
    );
    h = lastDelim > 0 ? truncated.slice(0, lastDelim).trim() : truncated.trim();
  }

  return h || null;
}

/**
 * Derive a user-friendly kennel name for default event titles.
 * For short/cryptic codes (≤4 chars), derives a readable name from fullName.
 * Strips the "Hash House Harriers" token (wherever it sits, not just the
 * suffix) and appends "H3" when appropriate. Mid-string strip matters for
 * kennels whose name wraps the token, e.g. "Renegade Hash House Harriers
 * Columbus", "Hash House Harriers Singapore", or "SLASH (South London Hash
 * House Harriers)" — the old suffix-only strip left those fully verbose.
 *
 * Spaces are written as literal ` ?` (not `\s*`) around the alternation to
 * keep the pattern ReDoS-linear (Sonar S5852).
 */
export function friendlyKennelName(shortName: string, fullName: string | null): string {
  if (shortName.length > 4) return shortName;
  if (!fullName) return shortName;
  const friendly = fullName
    // Drop a parenthetical that wraps the token, e.g. "(South London Hash House
    // Harriers)". Single- and double-t Harriet(te)s spellings both occur.
    .replace(/\s*\([^)]*Hash House Harri(?:ers?|ett?e?s?)[^)]*\)/i, "")
    // Strip "Hash House Harriers" + an optional trailing "and/& Harriet(te)s".
    // The standalone women's "Hash House Harriettes" name is intentionally left
    // verbatim (it's not the standard HHH suffix) — see test below.
    .replace(/Hash House Harriers?(?: ?(?:and|&) ?Harriett?e?s?)?/i, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!friendly || friendly === shortName) return shortName;
  const hadHHH = /Hash House Harriers?/i.test(fullName);
  return hadHHH ? `${friendly} H3` : friendly;
}

/** Cache of cache-key → compiled Trail pattern for rewriteStaleDefaultTitle.
 *  Cache key includes both kennelCode and the sorted alias list so renames or
 *  alias additions invalidate the cached pattern naturally. */
const staleTrailPatternCache = new Map<string, RegExp>();

/**
 * Rewrite stale default titles that use a raw kennelCode (or a known alias)
 * instead of the current display name. Returns the corrected title or the
 * original if no rewrite needed.
 *
 * Examples:
 *   - "BRIS Trail" → "Bristol H3 Trail"      (alias "BRIS" rewrites; #884)
 *   - "bristolh3 Trail #42" → "Bristol H3 Trail #42"  (kennelCode rewrites)
 *   - "Bristol H3 Trail" → "Bristol H3 Trail" (already current; no-op)
 *   - "The Posset Cup" → "The Posset Cup"     (real title; no match, unchanged)
 *
 * Aliases that ARE the current display name (case-insensitive) are skipped to
 * avoid no-op rewrites that just rebuild the same string.
 */
export function rewriteStaleDefaultTitle(
  title: string,
  kennelCode: string,
  shortName: string,
  fullName: string | null,
  aliases: string[] = [],
): string {
  const displayName = friendlyKennelName(shortName, fullName);
  if (!displayName) return title;
  const displayLc = displayName.toLowerCase();

  // Build the set of stale prefixes: kennelCode plus any alias that isn't the
  // current display name. Skip empty/whitespace aliases.
  const stalePrefixes = new Set<string>();
  if (kennelCode && kennelCode.toLowerCase() !== displayLc) {
    stalePrefixes.add(kennelCode);
  }
  for (const alias of aliases) {
    const trimmed = alias.trim();
    if (trimmed && trimmed.toLowerCase() !== displayLc) {
      stalePrefixes.add(trimmed);
    }
  }
  if (stalePrefixes.size === 0) return title;

  // Sort by length desc so longer aliases match first (e.g. "Bristol HHH"
  // before "Bristol"), avoiding partial-prefix collisions. Tiebreak with
  // localeCompare so equal-length aliases produce a deterministic cache key
  // regardless of Set insertion order (which depends on alias-add order
  // upstream and would otherwise fragment the regex cache across batches).
  const sortedPrefixes = [...stalePrefixes].sort(
    (a, b) => b.length - a.length || a.localeCompare(b),
  );
  const cacheKey = `${kennelCode}|${sortedPrefixes.join("|")}`;
  let pattern = staleTrailPatternCache.get(cacheKey);
  if (!pattern) {
    const escaped = sortedPrefixes
      .map((p) => p.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`))
      .join("|");
    pattern = new RegExp(String.raw`^(?:${escaped})(\s+Trail.*)`, "i");
    staleTrailPatternCache.set(cacheKey, pattern);
  }
  const match = title.match(pattern);
  return match ? `${displayName}${match[1]}` : title;
}

/** Compiled once — matches admin/meta content in event titles (split to keep regex complexity low). */
const ADMIN_TITLE_PATTERNS = [
  /hares?\s+needed/i,
  /need\s+(?:a\s+)?hares?/i,
  /looking\s+for\s+hares?/i,
  /email\s+the\s+hare/i,
  /volunteer\s+to\s+hare/i,
  /wanna\s+hare/i,
  /available\s+dates/i,
  /check\s+out\s+our/i,
];

/** Detects schedule descriptions used as event titles (e.g., "Mosquito H3 runs on the first and third...") */
const ORDINALS = "first|second|third|fourth|last|1st|2nd|3rd|4th";
const SCHEDULE_DESC_RE = new RegExp(
  `\\b(?:runs?\\s+on\\s+the\\s+(?:${ORDINALS})|meets?\\s+every|hashes?\\s+on\\s+the\\s+(?:${ORDINALS})|runs?\\s+every)\\b`, "i",
);
const isAdminTitle = (s: string) => ADMIN_TITLE_PATTERNS.some(re => re.test(s));

/**
 * Queue EventLink inserts for the batch. The post-loop flush in
 * `processRawEvents` emits a single `createMany({ skipDuplicates: true })`
 * keyed off the `@@unique([eventId, url])` index — behavior-equivalent to the
 * prior per-link `upsert` with `update: {}` (no-op on conflict), but one
 * round-trip instead of N (Sentry JAVASCRIPT-NEXTJS-3 follow-up to #1287).
 *
 * In-batch dedup uses a `${eventId}|${url}` key. cuids are alphanumeric, so
 * the only theoretical collision is a URL containing a literal `|` that
 * coincidentally matched another entry — vanishingly unlikely, and the DB
 * `@@unique([eventId, url])` + `skipDuplicates` catches any real duplicate
 * at flush time anyway.
 */
function queueEventLinks(
  eventId: string,
  externalLinks: { url: string; label: string }[] | undefined,
  ctx: MergeContext,
): void {
  if (!externalLinks?.length) return;
  for (const link of externalLinks) {
    const key = `${eventId}|${link.url}`;
    if (!ctx.eventBatch.pendingEventLinks.has(key)) {
      ctx.eventBatch.pendingEventLinks.set(key, {
        eventId,
        url: link.url,
        label: link.label,
        sourceId: ctx.sourceId,
      });
    }
  }
}

/** Queue an EventLink for the row's page when it isn't the event's main link. */
function queueSourceLink(existing: EventRow, event: RawEventData, ctx: MergeContext): void {
  if (!event.sourceUrl || !existing.sourceUrl || event.sourceUrl === existing.sourceUrl) return;
  queueEventLinks(existing.id, [{ url: event.sourceUrl, label: getLabelForUrl(event.sourceUrl) }], ctx);
}

// ── Helper types for internal decomposition ──

/** Cached kennel data shape used by the per-batch cache and resolveKennelData. */
interface KennelCacheEntry {
  kennelCode: string;
  shortName: string;
  fullName: string | null;
  region: string;
  latitude: number | null;
  longitude: number | null;
  country: string;
  regionCentroidLat: number | null;
  regionCentroidLng: number | null;
  /** All known aliases for this kennel — used by rewriteStaleDefaultTitle to
   *  catch alias-prefixed stale titles like "BRIS Trail" → "Bristol H3 Trail"
   *  on kennels whose displayed shortName has changed since the row was
   *  scraped. See #884. */
  aliases: string[];
}

/** Source types whose location field is canonical and should not be enriched with a
 *  reverse-geocoded city. The display layer would otherwise append garbage like "1, Tokyo". */
function shouldSkipReverseGeocode(sourceType: SourceType | null): boolean {
  return sourceType === "HARRIER_CENTRAL";
}

/** Per-batch state threaded through all merge helper functions. */
/** Narrow select for the per-batch event cache. Skips columns the merge
 *  pipeline never reads — notably `adminAuditLog`, a Json column that grows
 *  unbounded on rows with cancel/uncancel history and would otherwise
 *  balloon prefetch payloads on backfill scrapes. */
const EVENT_CACHE_SELECT = {
  id: true,
  kennelId: true,
  date: true,
  dateUtc: true,
  timezone: true,
  runNumber: true,
  title: true,
  description: true,
  eventLabel: true,
  haresText: true,
  locationName: true,
  locationStreet: true,
  locationCity: true,
  locationAddress: true,
  latitude: true,
  longitude: true,
  startTime: true,
  endTime: true,
  cost: true,
  trailLengthText: true,
  trailLengthMinMiles: true,
  trailLengthMaxMiles: true,
  difficulty: true,
  trailType: true,
  dogFriendly: true,
  prelube: true,
  onAfter: true,
  sourceUrl: true,
  trustLevel: true,
  isSeriesParent: true,
  parentEventId: true,
  endDate: true,
  status: true,
  adminCancelledAt: true,
  createdAt: true,
  isCanonical: true,
} as const satisfies Prisma.EventSelect;
type EventRow = Prisma.EventGetPayload<{ select: typeof EVENT_CACHE_SELECT }>;

interface MergeContext {
  sourceId: string;
  /** Source trust level (1–10); higher-trust sources overwrite lower-trust data. */
  trustLevel: number;
  /** Source adapter type — used to skip reverse-geocoded city enrichment for sources
   *  that already provide a canonical location (e.g. HARRIER_CENTRAL). */
  sourceType: SourceType | null;
  /** Kennel IDs linked to this source via SourceKennel (for the guard check). */
  linkedKennelIds: Set<string>;
  /** Per-batch cache of kennelId → kennel data to avoid N+1 queries. */
  kennelCache: Map<string, KennelCacheEntry>;
  /** Per-batch cache of short Maps URL → resolved full URL (avoids repeated HTTP calls). */
  shortUrlCache: Map<string, string | null>;
  /** Per-batch Geocoding API answers, so a venue repeated across the batch costs one request. */
  geocodeCache: GeocodeCache;
  /** Per-batch tracking: which canonical Event IDs have been matched for each kennel+date.
   *  Key = `${kennelId}:${dateIso}`, value = set of canonical Event IDs matched in this batch.
   *  Used to distinguish double-headers (same source, second event) from cross-source merges. */
  batchMatchedEvents: Map<string, Set<string>>;
  /** Per-batch prefetched RawEvents keyed by fingerprint. Avoids the N+1 in
   *  `handleDuplicateFingerprint` (one `findFirst` per incoming event). Populated
   *  once before the loop; updated in-place when `processNewRawEvent` creates a
   *  new RawEvent so duplicate fingerprints later in the same batch still resolve. */
  existingByFingerprint: Map<string, ExistingRawEventEntry>;
  /** Snapshots of the canonical Events behind processed duplicates, read in one
   *  query the first time `refreshExistingEvent` runs (Sentry JAVASCRIPT-NEXTJS-3:
   *  was one `event.findUnique` per unchanged event, ~150 queries per scrape). */
  duplicateEventSnapshots?: Map<string, DuplicateEventSnapshot>;
  /** Events this batch has written through the non-duplicate path. Their
   *  snapshots may be stale, so `refreshExistingEvent` re-reads them. */
  eventsWrittenInBatch: Set<string>;
  /** Events with an unlisted earlier version of their one listed row
   *  (`findReturnedRow`), by event id. Read the first time an unchanged upcoming row turns up. */
  withdrawnVersions?: Map<string, { event: EventRow; versions: RawEventData[] }>;
  /** The batch's rows by the title merge would store (`hasMovedTitle`). Built the first time it is needed. */
  rowsByTitle?: Map<string, RawEventData[]>;
  /** Per-kennel event-cache + write buffers driving the #1287 batching
   *  (one `event.findMany` per kennel touched, one `kennel.updateMany` per
   *  kennel after the loop). Lazily populated by `ensureKennelEventCache`;
   *  mirrored on CREATE via `rememberCreatedEvent` and on UPDATE via
   *  in-place patching at the upsert site. */
  eventBatch: EventBatchState;
  /** Archive protections for this batch (design 6.5). */
  archive: ArchiveGuard;
  /**
   * Backfill mode (design 9.1): every candidate counts as a match, whatever
   * its trust, status or backing, so nothing the matcher could land on is
   * ever created alongside.
   */
  createOnly: boolean;
  result: MergeResult;
}

/**
 * Archive protections, loaded once per batch (onboarding backfill design 6.5).
 * A kennel with an archive cutoff takes no row dated before it from any source
 * but its own archive source, and a live row may not carry the run number of
 * an archive-only event within 30 days of it.
 */
interface ArchiveGuard {
  /** The source being merged is an archive source. */
  sourceIsArchive: boolean;
  cutoffByKennel: Map<string, Date>;
  /** Archive-only events with a run number near the batch's dates, by primary kennel. */
  archiveEventsByKennel: Map<string, Array<{ date: Date; runNumber: number; eventLabel: string | null }>>;
}

interface BackfillState {
  /** The plan's expected `isScheduleOnly` per row (design 9.2 step 5); absent rows get false. */
  scheduleOnly: Map<RawEventData, boolean>;
  /** Read-only simulation (design G10): run the matcher, write nothing. */
  simulate: boolean;
  /** Each simulated create's whole slot (existing same-day rows plus the creates), for the canonical prediction. */
  simulatedSlots: Map<string, EventRow[]>;
  outcomes: BackfillRowOutcome[];
}

interface EventBatchState {
  /** Union of UTC-noon event dates across the batch — drives the prefetch window. */
  dates: Date[];
  /** Per-kennel pool of canonical Events. Filtered by date on access in `getSameDayEvents`. */
  sameDayByKennel: Map<string, EventRow[]>;
  /** Per-kennel pool of fuzzy candidates: parents/non-series only, sorted trustLevel desc. */
  fuzzyPoolByKennel: Map<string, EventRow[]>;
  /** Per-kennel max event date observed; flushed as one `kennel.updateMany` per kennel. */
  kennelMaxDates: Map<string, Date>;
  /** Mark-processed buffer: rawEventId → eventId. Flushed as one raw SQL
   *  after the loop (Sentry JAVASCRIPT-NEXTJS-3 — write-side N+1 follow-up). */
  processedRawEvents: Map<string, string>;
  /** Pending EventLink inserts keyed by `${eventId}|${url}` to dedupe within
   *  the batch. Flushed as a single `createMany({ skipDuplicates: true })`
   *  after the per-event loop (Sentry JAVASCRIPT-NEXTJS-3 — EventLink
   *  write-side N+1 follow-up to #1287). */
  pendingEventLinks: Map<string, { eventId: string; url: string; label: string; sourceId: string }>;
  /** Every row of the batch. */
  rows: RawEventData[];
  /** How many of the batch's rows carry each `sourceUrl` (`detectSourceUrlMove`). */
  sourceUrlCounts: Map<string, number>;
  /** The batch's numbered rows by `runKey` (`otherListedDates`, `callsOffAnotherRun`, `isMovedRunsOldEntry`). */
  rowsByRun: Map<string, RawEventData[]>;
  /** The batch's rows with a page of their own, and their fingerprints, by `entryDayKey` (`otherRunsOn`). */
  entriesByDay: EntriesByDay;
  /** How many rows the batch has for a kennel's day, by `entryDayKey`. */
  rowCountByDay: Map<string, number>;
}

type EntriesByDay = Map<string, Map<RawEventData, string>>;

/** `select` for the dedup prefetch — kept as a hoisted const so the value type
 *  derived from it (`ExistingRawEventEntry`) stays in lock-step with the query. */
const RAW_EVENT_DEDUP_SELECT = {
  id: true,
  fingerprint: true,
  processed: true,
  eventId: true,
} as const satisfies Prisma.RawEventSelect;
type ExistingRawEventEntry = Prisma.RawEventGetPayload<{ select: typeof RAW_EVENT_DEDUP_SELECT }>;

/** Event fields `refreshExistingEvent` reads for a processed duplicate. */
const DUPLICATE_EVENT_SELECT = {
  id: true,
  trustLevel: true,
  date: true,
  dateUtc: true,
  timezone: true,
  startTime: true,
  status: true,
  adminCancelledAt: true,
} as const satisfies Prisma.EventSelect;
type DuplicateEventSnapshot = Prisma.EventGetPayload<{ select: typeof DUPLICATE_EVENT_SELECT }>;

/** Cap on `WHERE fingerprint IN (...)` size per query — keeps Postgres planner
 *  cost linear and stays well below the 65535 bind-parameter limit. Historical
 *  re-scrapes (e.g. SDH3 ~7649 events) chunk transparently. */
const DEDUP_PREFETCH_CHUNK_SIZE = 1000;

/** Single-query batch dedup prefetch (with chunking for very large batches).
 *  Returns the prefetched RawEvent rows, in any order. The caller keys them
 *  by fingerprint into `existingByFingerprint`. */
/** Compute fingerprints for every event up front so the prefetch query and the
 *  per-event loop can share them. Wraps each call so a malformed event
 *  (rare) is recorded as an isolated `eventError` instead of aborting the
 *  whole batch. Events absent from the returned map are skipped by the loop. */
function precomputeFingerprints(
  events: RawEventData[],
  result: MergeResult,
): Map<RawEventData, string> {
  const fingerprintByEvent = new Map<RawEventData, string>();
  for (const event of events) {
    try {
      fingerprintByEvent.set(event, generateFingerprint(event));
    } catch (err) {
      recordMergeError(event, err, result, "<fingerprint-error>");
    }
  }
  return fingerprintByEvent;
}

/** Split ids into `IN (...)` lists of at most DEDUP_PREFETCH_CHUNK_SIZE. */
function chunkIds(ids: string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += DEDUP_PREFETCH_CHUNK_SIZE) {
    chunks.push(ids.slice(i, i + DEDUP_PREFETCH_CHUNK_SIZE));
  }
  return chunks;
}

/** Read, in one query per chunk, every canonical Event a processed duplicate
 *  in this batch points at. */
async function prefetchDuplicateEvents(
  ctx: MergeContext,
): Promise<Map<string, DuplicateEventSnapshot>> {
  const ids = [
    ...new Set(
      [...ctx.existingByFingerprint.values()]
        .filter((r) => r.processed && r.eventId)
        .map((r) => r.eventId as string),
    ),
  ];
  const rows = await Promise.all(
    chunkIds(ids).map((chunk) =>
      prisma.event.findMany({ where: { id: { in: chunk } }, select: DUPLICATE_EVENT_SELECT }),
    ),
  );
  return new Map(rows.flat().map((row) => [row.id, row]));
}

/** The duplicate's canonical Event: from the batch prefetch, or a fresh read
 *  when this batch already wrote it (or it was created after the prefetch). */
async function loadDuplicateEvent(
  eventId: string,
  ctx: MergeContext,
): Promise<DuplicateEventSnapshot | null> {
  ctx.duplicateEventSnapshots ??= await prefetchDuplicateEvents(ctx);
  const snapshot = ctx.duplicateEventSnapshots.get(eventId);
  if (snapshot && !ctx.eventsWrittenInBatch.has(eventId)) return snapshot;
  return prisma.event.findUnique({ where: { id: eventId }, select: DUPLICATE_EVENT_SELECT });
}

async function prefetchExistingByFingerprint(
  sourceId: string,
  fingerprints: string[],
): Promise<ExistingRawEventEntry[]> {
  if (fingerprints.length === 0) return [];
  if (fingerprints.length <= DEDUP_PREFETCH_CHUNK_SIZE) {
    return prisma.rawEvent.findMany({
      where: { sourceId, fingerprint: { in: fingerprints } },
      select: RAW_EVENT_DEDUP_SELECT,
    });
  }
  const results = await Promise.all(
    chunkIds(fingerprints).map((chunk) =>
      prisma.rawEvent.findMany({
        where: { sourceId, fingerprint: { in: chunk } },
        select: RAW_EVENT_DEDUP_SELECT,
      }),
    ),
  );
  return results.flat();
}

const KENNEL_DATA_SELECT = {
  id: true,
  kennelCode: true, shortName: true, fullName: true, region: true,
  latitude: true, longitude: true, country: true,
  regionRef: { select: { centroidLat: true, centroidLng: true } },
  aliases: { select: { alias: true } },
} as const;

type KennelDataRow = Prisma.KennelGetPayload<{ select: typeof KENNEL_DATA_SELECT }>;

function toKennelCacheEntry(kennel: KennelDataRow | null): KennelCacheEntry {
  return {
    kennelCode: kennel?.kennelCode ?? "",
    shortName: kennel?.shortName ?? "",
    fullName: kennel?.fullName ?? null,
    region: kennel?.region ?? "",
    latitude: kennel?.latitude ?? null,
    longitude: kennel?.longitude ?? null,
    country: kennel?.country ?? "",
    regionCentroidLat: kennel?.regionRef?.centroidLat ?? null,
    regionCentroidLng: kennel?.regionRef?.centroidLng ?? null,
    aliases: kennel?.aliases?.map((a) => a.alias) ?? [],
  };
}

/** The source's linked kennels with the data merge needs, read with the source itself. */
const LINKED_KENNELS_SELECT = {
  select: { kennelId: true, kennel: { select: KENNEL_DATA_SELECT } },
} as const;

type LinkedKennel = { kennelId: string; kennel: KennelDataRow };

/**
 * Start a merge run for a source: reset the resolver, seed it with the linked
 * kennels' codes, and return a kennel cache already holding their data. Both
 * used to cost queries per kennel on every scrape (Sentry JAVASCRIPT-NEXTJS-3).
 */
function startSourceRun(sourceId: string, linked: LinkedKennel[]): Map<string, KennelCacheEntry> {
  clearResolverCache();
  primeSourceKennelCodes(sourceId, linked.map((l) => ({ id: l.kennelId, kennelCode: l.kennel.kennelCode })));
  return new Map(linked.map((l) => [l.kennelId, toKennelCacheEntry(l.kennel)]));
}

/**
 * Resolve kennel data (name + region + coords + country + region centroid),
 * using the per-batch cache. Linked kennels are already in it (startSourceRun);
 * any other kennel is read once.
 */
async function resolveKennelData(kennelId: string, ctx: Pick<MergeContext, "kennelCache">): Promise<KennelCacheEntry> {
  let cached = ctx.kennelCache.get(kennelId);
  if (cached === undefined) {
    const kennel = await prisma.kennel.findUnique({ where: { id: kennelId }, select: KENNEL_DATA_SELECT });
    cached = toKennelCacheEntry(kennel);
    ctx.kennelCache.set(kennelId, cached);
  }
  return cached;
}

/** Resolve region for a kennel, using the per-batch cache to avoid N+1 queries. */
async function resolveRegion(kennelId: string, ctx: MergeContext): Promise<string> {
  const data = await resolveKennelData(kennelId, ctx);
  return data.region;
}

/**
 * Lazy-warm the per-batch event caches for a kennel (issue #1287).
 *
 * On first call for a kennelId, runs ONE `event.findMany` covering the union
 * of `ctx.eventBatch.dates ± FUZZY_WINDOW_MS`, then partitions the result into:
 *   - `ctx.eventBatch.sameDayByKennel`     — `Map<dateISO, EventRow[]>` for same-day matching
 *                              in `upsertCanonicalEvent` (no parent/series filter).
 *   - `ctx.eventBatch.fuzzyPoolByKennel` — sorted `EventRow[]` of parents/non-series only,
 *                              for `findFuzzyDuplicateInWindow`.
 *
 * Replaces two per-new-event `event.findMany` calls. Subsequent calls for the
 * same kennelId are no-ops; CREATE paths in `upsertCanonicalEvent` keep both
 * caches in sync via `rememberCreatedEvent`. A cross-window match (rare —
 * `MERGE_FUZZY_DEDUP=true` is off in prod) physically moves an Event's date,
 * so we invalidate via `invalidateKennelEventCache` and re-fetch on next use.
 */
async function ensureKennelEventCache(kennelId: string, ctx: MergeContext): Promise<void> {
  if (ctx.eventBatch.sameDayByKennel.has(kennelId)) return;

  if (ctx.eventBatch.dates.length === 0) {
    ctx.eventBatch.sameDayByKennel.set(kennelId, []);
    ctx.eventBatch.fuzzyPoolByKennel.set(kennelId, []);
    return;
  }

  // Window strategy:
  //   - Fuzzy OFF (default in prod): query `date IN [...batchDates]`. Narrow
  //     and Postgres uses the (kennelId, date) index efficiently — never
  //     pulls non-batch events for a kennel (avoids the SDH3-backfill
  //     pathology where one scrape would otherwise load 7K+ historical
  //     rows because batchDates spans a year).
  //   - Fuzzy ON: widen to `date BETWEEN min - 48h AND max + 48h` so the
  //     fuzzy probe sees ±48h neighbors. Acceptable cost since fuzzy is
  //     gated by `MERGE_FUZZY_DEDUP=true` and only enabled deliberately.
  const fuzzyEnabled = process.env.MERGE_FUZZY_DEDUP === "true";
  let where: { kennelId: string; date: Prisma.DateTimeFilter | { in: Date[] } };
  if (fuzzyEnabled) {
    let minMs = Infinity;
    let maxMs = -Infinity;
    for (const d of ctx.eventBatch.dates) {
      const t = d.getTime();
      if (t < minMs) minMs = t;
      if (t > maxMs) maxMs = t;
    }
    where = {
      kennelId,
      date: { gte: new Date(minMs - FUZZY_WINDOW_MS), lte: new Date(maxMs + FUZZY_WINDOW_MS) },
    };
  } else {
    where = { kennelId, date: { in: ctx.eventBatch.dates } };
  }

  const events = await prisma.event.findMany({
    where,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: EVENT_CACHE_SELECT,
  });
  ctx.eventBatch.sameDayByKennel.set(kennelId, events);

  // Fuzzy pool: parents/non-series only, sorted by trustLevel desc (createdAt
  // asc preserves the secondary key from the cache-wide sort). `== null`
  // matches both `null` (real Events) and `undefined` (test mocks that omit
  // parentEventId — same loose contract the prior `where:` filter gave when
  // Vitest mocks ignored the `parentEventId: null` predicate).
  const fuzzyPool = events.filter(
    (e) => e.parentEventId == null && !e.isSeriesParent,
  );
  fuzzyPool.sort((a, b) => b.trustLevel - a.trustLevel);
  ctx.eventBatch.fuzzyPoolByKennel.set(kennelId, fuzzyPool);
}

/** Filter a kennel's cached pool down to events on a specific UTC-noon date.
 *  Rows without a Date `date` (test mocks) match every lookup, mirroring the
 *  loose contract of the prior per-event `event.findMany` whose `where.date`
 *  was ignored by Vitest mocks. */
function getSameDayEvents(kennelId: string, eventDate: Date, ctx: MergeContext): EventRow[] {
  const pool = ctx.eventBatch.sameDayByKennel.get(kennelId);
  if (!pool) return [];
  const eventTime = eventDate.getTime();
  return pool.filter((e) => !(e.date instanceof Date) || e.date.getTime() === eventTime);
}

/** Mirror a freshly-created Event into both per-kennel caches so subsequent
 *  events in the same batch see it on lookup. Mirrors the row reference, so
 *  in-place updates by later iterations stay visible. The fuzzy-pool insert
 *  uses an O(N) walk + splice instead of `Array.sort` so a batch creating
 *  M events on one kennel stays linear, not M·N·logN. */
function rememberCreatedEvent(kennelId: string, created: EventRow, ctx: MergeContext): void {
  const pool = ctx.eventBatch.sameDayByKennel.get(kennelId);
  if (pool) pool.push(created);
  if (created.parentEventId == null && !created.isSeriesParent) {
    const fuzzyPool = ctx.eventBatch.fuzzyPoolByKennel.get(kennelId);
    if (fuzzyPool) {
      // Pool is sorted by trustLevel desc; insert before the first row with
      // a lower trustLevel (or push if `created` is the new lowest).
      let i = 0;
      while (i < fuzzyPool.length && fuzzyPool[i].trustLevel >= created.trustLevel) i++;
      fuzzyPool.splice(i, 0, created);
    }
  }
}

/** Force a refetch of the kennel's event caches on next access. Used when a
 *  cross-window fuzzy match physically moves an Event's date in DB; the cache
 *  index by date would otherwise be stale. Cheap because cross-window matches
 *  are gated by MERGE_FUZZY_DEDUP and very rare. */
function invalidateKennelEventCache(kennelId: string, ctx: MergeContext): void {
  ctx.eventBatch.sameDayByKennel.delete(kennelId);
  ctx.eventBatch.fuzzyPoolByKennel.delete(kennelId);
}

/** Patch an already-cached canonical row in the shared per-batch pools after an
 *  in-place UPDATE whose `date` is unchanged. A later event in the same batch
 *  matching this canonical must read post-update values, not stale ones —
 *  otherwise a same-batch re-match re-evaluates its fill-gates against the
 *  pre-update row (the higher-trust matcher's "stale match → spurious create"
 *  regression; for the lower-trust enrich branch, clobbering an earlier fill —
 *  #1950 Codex review). No-op when the row isn't in the cache (e.g. a freshly
 *  date-corrected row already invalidated). */
function patchSharedEventCaches(kennelId: string, updated: EventRow, ctx: MergeContext): void {
  const sharedPool = ctx.eventBatch.sameDayByKennel.get(kennelId);
  if (sharedPool) {
    const si = sharedPool.findIndex(e => e.id === updated.id);
    if (si !== -1) sharedPool[si] = updated;
  }
  if (updated.parentEventId == null && !updated.isSeriesParent) {
    const fuzzyPool = ctx.eventBatch.fuzzyPoolByKennel.get(kennelId);
    if (fuzzyPool) {
      const fi = fuzzyPool.findIndex(e => e.id === updated.id);
      if (fi !== -1) fuzzyPool[fi] = updated;
    }
  }
}

/**
 * Refresh dateUtc/timezone on a canonical Event for a processed duplicate.
 * Only updates if the source has sufficient trust and values differ.
 */
async function refreshExistingEvent(
  existingEventId: string,
  event: RawEventData,
  ctx: MergeContext,
): Promise<void> {
  const { kennelId, matched } = await resolveKennelTag(event.kennelTags[0], ctx.sourceId);
  if (!matched || !kennelId || !ctx.linkedKennelIds.has(kennelId)) return;

  const region = await resolveRegion(kennelId, ctx);
  const timezone = regionTimezone(region);
  const eventDate = parseUtcNoonDate(event.date);

  const existingEvent = await loadDuplicateEvent(existingEventId, ctx);
  // Compose from the start time the event stores, not this raw's: the stored
  // time may come from another source, and dateUtc must agree with what
  // startTime shows (h5-hi showed 17:30 with a dateUtc of 03:15Z). Compose on
  // the event's own date too: a cross-window match can move Event.date away
  // from this raw's date. No stored time means nothing to compose.
  const composedUtc = composeUtcStart(
    existingEvent?.date ?? eventDate,
    existingEvent?.startTime,
    timezone,
  );
  // Auto-restore cancelled events when source still returns them. Runs even
  // when we can't compose a dateUtc (scraped row has no startTime) — otherwise
  // processed=true duplicates for rows without startTime stay CANCELLED forever
  // because upsertCanonicalEvent's restore path is unreachable here. (#874)
  const shouldRestore = !!existingEvent && shouldAutoRestore(existingEvent, event);
  const isHigherOrEqualTrust = !existingEvent || ctx.trustLevel >= existingEvent.trustLevel;
  const isAlreadyCurrent =
    !!composedUtc &&
    existingEvent?.dateUtc?.getTime() === composedUtc.getTime() &&
    existingEvent?.timezone === timezone;
  const shouldRefreshDateUtc = !!composedUtc && isHigherOrEqualTrust && !isAlreadyCurrent;
  if (!shouldRestore && !shouldRefreshDateUtc) return;

  try {
    await prisma.event.update({
      // existingEvent may be a snapshot read at the start of the batch, so an
      // admin may have cancelled the event since. The where re-checks the lock.
      where: { id: existingEventId, ...(shouldRestore ? { adminCancelledAt: null } : {}) },
      data: {
        ...(shouldRefreshDateUtc ? { dateUtc: composedUtc, timezone } : {}),
        ...(shouldRestore ? { status: "CONFIRMED" as const } : {}),
      },
    });
  } catch (err) {
    if (shouldRestore && isRecordNotFound(err)) return;
    throw err;
  }
  // A second raw for the same Event later in the batch must see this write.
  ctx.eventsWrittenInBatch.add(existingEventId);
  if (shouldRestore) ctx.result.restored++;
}

/**
 * Collect diagnostic samples for unprocessed duplicates (skipped/blocked).
 */
async function collectSkippedAndBlockedSamples(
  event: RawEventData,
  ctx: MergeContext,
): Promise<void> {
  const needSkippedSamples = ctx.result.sampleSkipped && ctx.result.sampleSkipped.length < 3;
  const needBlockedSamples = ctx.result.sampleBlocked && ctx.result.sampleBlocked.length < 3;
  if (!needSkippedSamples && !needBlockedSamples) return;

  const resolution = await resolveKennelTag(event.kennelTags[0], ctx.sourceId);
  const { kennelId: resolvedId, matched: resolvedMatch } = resolution;

  if (!resolvedMatch || !resolvedId) {
    if (needSkippedSamples) {
      ctx.result.sampleSkipped?.push({
        reason: "UNMATCHED_TAG",
        kennelTag: event.kennelTags[0],
        event,
        suggestedAction: describeUnmatched(event.kennelTags[0], resolution),
      });
    }
  } else if (!ctx.linkedKennelIds.has(resolvedId)) {
    if (needBlockedSamples) {
      const kennel = await prisma.kennel.findUnique({ where: { id: resolvedId }, select: { shortName: true } });
      ctx.result.sampleBlocked?.push({
        reason: "SOURCE_KENNEL_MISMATCH",
        kennelTag: event.kennelTags[0],
        event,
        suggestedAction: `Link ${kennel?.shortName ?? resolvedId} to this source`,
      });
    }
  }
}

/**
 * Check if the event fingerprint already exists (dedup).
 * If the RawEvent is already processed, refreshes dateUtc/timezone on the canonical Event.
 * Returns `false` if no duplicate exists (proceed with upsert).
 * Returns the canonical eventId (or null if unprocessed) when a duplicate is found.
 */
async function handleDuplicateFingerprint(
  event: RawEventData,
  fingerprint: string,
  ctx: MergeContext,
): Promise<false | string | null> {
  // Read-through the per-batch prefetch map populated in `processRawEvents`
  // (Sentry JAVASCRIPT-NEXTJS-3 — was one `findFirst` per incoming event).
  const existing = ctx.existingByFingerprint.get(fingerprint);
  if (!existing) return false; // Not a duplicate — proceed normally

  ctx.result.skipped++;

  if (existing.processed) {
    if (existing.eventId) {
      await refreshExistingEvent(existing.eventId, event, ctx);
    }
    return existing.eventId;
  }

  // Orphaned RawEvent: unprocessed with no linked Event (e.g., canonical Event was
  // admin-deleted). Re-process it — the caller will upsert the RawEvent and create
  // a fresh canonical Event. Without this, orphaned RawEvents are permanently stuck.
  if (!existing.eventId) {
    ctx.result.skipped--; // undo the increment — this will be counted as created
    return false;
  }

  // Unprocessed duplicate with linked Event — collect diagnostic samples
  await collectSkippedAndBlockedSamples(event, ctx);

  return existing.eventId;
}

const mapStated = <T, R>(value: T | undefined, clean: (value: T) => R) => (value === undefined ? undefined : clean(value));

type StatedValue = string | number | boolean | null | undefined;

/**
 * What a row states about its run, as merge would store it, and what the event shows for it.
 * `undefined` means the row makes no claim, which includes one merge would not act on.
 */
const VERSION_FIELDS: ReadonlyArray<{
  stated: (row: RawEventData, kennel: KennelCacheEntry) => StatedValue;
  shown: (event: EventRow) => StatedValue;
}> = [
  { stated: (row) => row.date, shown: (event) => toIsoDateString(event.date) },
  {
    stated: (row, kennel) => {
      const title = sanitizeTitle(row.title);
      return title && !isReplaceableDefaultTitle(title, kennel) ? title : undefined;
    },
    shown: (event) => event.title,
  },
  { stated: (row) => row.runNumber, shown: (event) => event.runNumber },
  { stated: (row) => row.description, shown: (event) => event.description },
  { stated: (row) => row.eventLabel, shown: (event) => event.eventLabel },
  { stated: (row) => mapStated(row.hares, sanitizeHares), shown: (event) => event.haresText },
  {
    // A non-English venue is stored as the geocoder's address, so the texts never match.
    stated: (row) => (row.location && NON_ENGLISH_GEO_RE.test(row.location) ? undefined : mapStated(row.location, sanitizeLocation)),
    shown: (event) => event.locationName,
  },
  { stated: (row) => row.locationStreet, shown: (event) => event.locationStreet },
  { stated: (row) => mapStated(row.locationUrl, sanitizeLocationUrl), shown: (event) => event.locationAddress },
  { stated: (row) => row.startTime, shown: (event) => event.startTime },
  {
    stated: (row) => (isImplausibleEndTime(row.startTime, row.endTime, row) ? undefined : row.endTime),
    shown: (event) => event.endTime,
  },
  { stated: (row) => row.cost, shown: (event) => event.cost },
  { stated: (row) => row.trailLengthText, shown: (event) => event.trailLengthText },
  { stated: (row) => row.difficulty, shown: (event) => event.difficulty },
  { stated: (row) => row.trailType, shown: (event) => event.trailType },
  { stated: (row) => row.dogFriendly, shown: (event) => event.dogFriendly },
  { stated: (row) => row.prelube, shown: (event) => event.prelube },
  { stated: (row) => row.onAfter, shown: (event) => event.onAfter },
];

/** Whether two values read the same: missing and empty are alike, and surrounding space doesn't count. */
export const isSameValue = (a: StatedValue, b: StatedValue): boolean => String(a ?? "").trim() === String(b ?? "").trim();

/**
 * What the other enabled sources say about an event: the last version of each page's row. An older version
 * is one the source has replaced. "Last" is by `scrapedAt`, which dates a version's first scrape: for a source
 * that has itself gone back to an earlier version it is the wrong one, until that source's row changes again.
 * A STATIC_SCHEDULE only projects its usual details, so it doesn't count.
 */
async function currentRowsOfOtherSources(eventId: string, ctx: MergeContext): Promise<RawEventData[]> {
  const raws = await prisma.rawEvent.findMany({
    where: { eventId, sourceId: { not: ctx.sourceId }, source: { enabled: true, type: { not: "STATIC_SCHEDULE" } } },
    select: { sourceId: true, rawData: true },
    orderBy: { scrapedAt: "asc" },
  });
  const byPage = new Map<string, RawEventData>();
  for (const { sourceId, rawData } of raws) {
    const row = rawData as unknown as RawEventData;
    byPage.set(`${sourceId}|${row.sourceUrl ?? ""}`, row);
  }
  return [...byPage.values()];
}

/** A run can go back to an upcoming date after its other date has passed, so look at recent events too. */
const RETURNED_ROW_LOOKBACK_MS = 60 * 86_400_000;

/**
 * The source's recent and upcoming events that its batch lists in one row, with the versions of that
 * row (same page) it no longer lists.
 */
async function loadWithdrawnVersions(ctx: MergeContext): Promise<NonNullable<MergeContext["withdrawnVersions"]>> {
  const events = await prisma.event.findMany({
    where: {
      date: { gte: new Date(Date.now() - RETURNED_ROW_LOOKBACK_MS) },
      isManualEntry: false,
      adminCancelledAt: null,
      trustLevel: { lte: ctx.trustLevel },
      rawEvents: { some: { sourceId: ctx.sourceId } },
    },
    select: {
      ...EVENT_CACHE_SELECT,
      rawEvents: { where: { sourceId: ctx.sourceId }, select: { fingerprint: true, rawData: true } },
    },
  });
  const byEvent: NonNullable<MergeContext["withdrawnVersions"]> = new Map();
  for (const { rawEvents, ...event } of events) {
    const listed = rawEvents.filter((raw) => ctx.existingByFingerprint.has(raw.fingerprint));
    if (listed.length !== 1) continue;
    const page = (raw: { rawData: unknown }) => (raw.rawData as RawEventData).sourceUrl ?? null;
    const versions = rawEvents
      .filter((raw) => raw !== listed[0] && page(raw) === page(listed[0]))
      .map((raw) => raw.rawData as unknown as RawEventData);
    if (versions.length > 0) byEvent.set(event.id, { event, versions });
  }
  return byEvent;
}

function groupRowsByTitle(rows: RawEventData[]): Map<string, RawEventData[]> {
  const byTitle = new Map<string, RawEventData[]>();
  for (const row of rows) {
    const title = sanitizeTitle(row.title);
    if (!title) continue;
    const titled = byTitle.get(title);
    if (titled) titled.push(row);
    else byTitle.set(title, [row]);
  }
  return byTitle;
}

/** The batch's rows with this title for the kennel of `event`. */
function rowsTitled(title: string | null, event: RawEventData, ctx: MergeContext): RawEventData[] {
  ctx.rowsByTitle ??= groupRowsByTitle(ctx.eventBatch.rows);
  return (ctx.rowsByTitle.get(title ?? "") ?? []).filter((row) => row.kennelTags.includes(event.kennelTags[0]));
}

/**
 * Whether the event shows a title its source has since moved to another run (#4227).
 *
 * Kowloon's sheet moved "Family Run - Easter Mondy" from run 2957 to 2959. A row without a title
 * is no claim, so 2957 kept the name and both runs showed it. A missing title alone proves nothing.
 * It counts only for an upcoming run, when the batch gives the title to another upcoming run of the
 * kennel and no longer to this one, and this source is the only one that ever gave it to this event.
 */
async function hasMovedTitle(
  event: RawEventData,
  existing: Pick<EventRow, "id" | "title">,
  kennel: TitleKennelData,
  ctx: MergeContext,
): Promise<boolean> {
  const { title } = existing;
  const today = toIsoDateString(new Date());
  if (!title || event.date < today || isReplaceableDefaultTitle(title, kennel)) return false;
  if (!isReplaceableDefaultTitle(sanitizeTitle(event.title), kennel)) return false;

  const titled = rowsTitled(title, event, ctx);
  const run = runKey(event);
  const isThisRun = (row: RawEventData) => row.date === event.date || (run !== null && runKey(row) === run);
  if (titled.some(isThisRun) || !titled.some((row) => row.date >= today)) return false;

  const raws = await prisma.rawEvent.findMany({
    where: { eventId: existing.id },
    select: { sourceId: true, rawData: true },
  });
  const gaveIt = raws.filter((raw) => sanitizeTitle((raw.rawData as unknown as RawEventData).title) === title);
  return gaveIt.length > 0 && gaveIt.every((raw) => raw.sourceId === ctx.sourceId);
}

/**
 * Whether the row has its title back after a version without one, while the event shows only a default:
 * what `hasMovedTitle` took off has returned. Another run of the source must have the title or have had
 * it, so a default that a migration put in place of a bad title stays.
 */
function hasReturnedTitle(
  event: RawEventData,
  { event: shown, versions }: { event: EventRow; versions: RawEventData[] },
  kennel: TitleKennelData,
  ctx: MergeContext,
): boolean {
  const isUntitled = (row: RawEventData) => isReplaceableDefaultTitle(sanitizeTitle(row.title), kennel);
  if (!isReplaceableDefaultTitle(shown.title, kennel) || isUntitled(event) || !versions.some(isUntitled)) return false;
  const title = sanitizeTitle(event.title);
  return rowsTitled(title, event, ctx).some((row) => row.date !== event.date)
    || [...(ctx.withdrawnVersions?.values() ?? [])].some((other) =>
      other.event.id !== shown.id
      && other.event.kennelId === shown.kennelId
      && other.versions.some((row) => sanitizeTitle(row.title) === title));
}

/**
 * Move a title off or back onto the event of an unchanged row. Only the title is written: merging the
 * whole row again would undo details that another source has given the run since.
 */
async function settleMovedTitle(
  event: RawEventData,
  withdrawn: { event: EventRow; versions: RawEventData[] },
  kennel: TitleKennelData,
  ctx: MergeContext,
): Promise<void> {
  const { event: shown } = withdrawn;
  if (!ctx.linkedKennelIds.has(shown.kennelId)) return;
  const settles = hasReturnedTitle(event, withdrawn, kennel, ctx) || (await hasMovedTitle(event, shown, kennel, ctx));
  if (!settles) return;
  const title = resolveUpdatedTitle(event.title, null, kennel, shown.runNumber, event.kennelTags[0]);
  // Guarded on the title read at the start of the batch: an admin or another scrape may have changed it.
  const { count } = await prisma.event.updateMany({
    where: { id: shown.id, title: shown.title, adminCancelledAt: null },
    data: { title },
  });
  if (count === 0) return;
  ctx.result.updated += count;
  ctx.eventsWrittenInBatch.add(shown.id);
  invalidateKennelEventCache(shown.kennelId, ctx);
  console.info(`[merge] source ${ctx.sourceId} moved a title off or back onto event ${shown.id}`);
}

/**
 * The stored RawEvent of an unchanged row that has to be merged again, or null.
 *
 * A source can go back to an earlier version of a row: A, then B, then A. A's fingerprint is
 * stored, so merge used to skip it and the event went on showing B (#3797, #3902, #4050, #4109).
 * If B had another date, reconcile then hid a run the source lists.
 *
 * It looks at what the event shows, not at which version came last: a value the row now states
 * otherwise, which only a version the source no longer lists gives. Once merged the event shows
 * the row's own value, so the next scrape finds nothing to do, and a value another source
 * also gives is left alone. A field the row leaves out is no claim, as everywhere in merge.
 *
 * A title is the exception (#4227): the source may have emptied this row in one scrape and named
 * another run in a later one. `settleMovedTitle` then writes the title alone, and the row is skipped.
 */
async function findReturnedRow(
  event: RawEventData,
  fingerprint: string,
  ctx: MergeContext,
): Promise<ExistingRawEventEntry | null> {
  const stored = ctx.existingByFingerprint.get(fingerprint);
  if (!stored?.processed || !stored.eventId || event.calledOff) return null;
  if (event.date < toIsoDateString(new Date())) return null;
  // Two rows that day may be two runs on one event; an event this batch wrote waits for the next scrape.
  if (ctx.eventBatch.rowCountByDay.get(entryDayKey(event)) !== 1 || ctx.eventsWrittenInBatch.has(stored.eventId)) return null;

  ctx.withdrawnVersions ??= await loadWithdrawnVersions(ctx);
  const withdrawn = ctx.withdrawnVersions.get(stored.eventId);
  if (!withdrawn) return null;
  const kennel = await resolveKennelData(withdrawn.event.kennelId, ctx);
  const stale = VERSION_FIELDS.flatMap(({ stated, shown }) => {
    const now = stated(event, kennel);
    const value = shown(withdrawn.event);
    if (now === undefined || value == null || value === "" || isSameValue(now, value)) return [];
    const says = (row: RawEventData) => isSameValue(stated(row, kennel), value);
    return withdrawn.versions.some(says) ? [says] : [];
  });
  const others = stale.length > 0 ? await currentRowsOfOtherSources(stored.eventId, ctx) : [];
  if (stale.every((says) => others.some(says))) {
    await settleMovedTitle(event, withdrawn, kennel, ctx);
    return null;
  }
  console.info(`[merge] source ${ctx.sourceId} went back to an earlier version of event ${stored.eventId}`);
  return stored;
}

/**
 * Resolve kennel tag and apply source-kennel guard.
 * Returns the kennelId if resolution succeeds and the kennel is linked,
 * or null if the event should be skipped/blocked.
 */
async function resolveAndGuardKennel(
  event: RawEventData,
  ctx: MergeContext,
): Promise<string | null> {
  const resolution = await resolveKennelTag(event.kennelTags[0], ctx.sourceId);
  const { kennelId, matched } = resolution;

  if (!matched || !kennelId) {
    // Flag for review — leave unprocessed. Ambiguous tags (2+ kennels, R6)
    // take this path too; the sample names the competing kennels.
    if (!ctx.result.unmatched.includes(event.kennelTags[0])) {
      ctx.result.unmatched.push(event.kennelTags[0]);
    }
    if (ctx.result.sampleSkipped && ctx.result.sampleSkipped.length < 3) {
      ctx.result.sampleSkipped.push({
        reason: "UNMATCHED_TAG",
        kennelTag: event.kennelTags[0],
        event,
        suggestedAction: describeUnmatched(event.kennelTags[0], resolution),
      });
    }
    return null;
  }

  // Guard: block events for kennels not linked to this source
  if (!ctx.linkedKennelIds.has(kennelId)) {
    ctx.result.blocked++;
    if (!ctx.result.blockedTags.includes(event.kennelTags[0])) {
      ctx.result.blockedTags.push(event.kennelTags[0]);
    }
    if (ctx.result.sampleBlocked && ctx.result.sampleBlocked.length < 3) {
      const kennel = await prisma.kennel.findUnique({
        where: { id: kennelId },
        select: { shortName: true },
      });
      ctx.result.sampleBlocked.push({
        reason: "SOURCE_KENNEL_MISMATCH",
        kennelTag: event.kennelTags[0],
        event,
        suggestedAction: `Link ${kennel?.shortName ?? kennelId} to this source`,
      });
    }
    return null;
  }

  return kennelId;
}

/**
 * Extract lat/lng from a raw event, preferring explicit coords then parsing the locationUrl.
 * Explicit coords that are no real point (Meetup's 0,0) count as missing.
 * Returns an empty object if no coordinates can be determined.
 */
function extractRawCoords(event: RawEventData): { latitude?: number; longitude?: number } {
  if (event.latitude != null && event.longitude != null && isValidCoords(event.latitude, event.longitude)) {
    return { latitude: event.latitude, longitude: event.longitude };
  }
  if (event.locationUrl) {
    const coords = extractCoordsFromMapsUrl(event.locationUrl);
    if (coords) return { latitude: coords.lat, longitude: coords.lng };
  }
  // Parse DMS coordinates embedded in location string (e.g., "Fort Misery, 34°08'52.8"N 112°22'05.6"W")
  if (event.location) {
    const dms = parseDMSFromLocation(event.location);
    if (dms) return { latitude: dms.lat, longitude: dms.lng };
  }
  return {};
}

/**
 * Sanitize event titles: strip admin placeholders, "hares needed" messages, and email addresses.
 * Returns null for titles that are pure admin content, so the display layer falls back to kennel name.
 */
export function sanitizeTitle(title: string | undefined): string | null {
  if (!title) return null;
  const t = title.trim();
  if (!t) return null;
  // Detect titles that are purely a time string (e.g. "12:30pm", "1pm") — fall back to kennel name
  if (/^(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})$/i.test(t)) return null;
  // Strip leading kennel-tag prefix (e.g. "BH3: " or "NYCH3 - ") before testing
  const stripped = t.replace(/^[A-Z0-9]{2,10}\s*[:–—-]\s*/i, "").trim();
  // Filter out admin/meta content in titles (test both original and stripped)
  if (isAdminTitle(t) || isAdminTitle(stripped)) return null;
  // Filter schedule descriptions used as titles (e.g., "Mosquito H3 runs on the first and third Wednesdays")
  if (SCHEDULE_DESC_RE.test(t) || SCHEDULE_DESC_RE.test(stripped)) return null;
  // Strip embedded numeric dates (M/DD/YY, MM/DD/YYYY) — but not "#N/NN" run numbers
  let cleaned = t.replace(/(?<!#)\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "");
  // Strip leading "DayOfWeek Month DDth" prefix (e.g., "Saturday March 28th OH3 #1364 Granny Panties")
  cleaned = cleaned.replace(
    /^(?:Sun(?:day)?|Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?\s+/i,
    "",
  );
  // Strip trailing "day-of-week, month DD[, YYYY]" patterns
  cleaned = cleaned.replace(
    /,?\s*(?:Sun(?:day)?|Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?),?\s*(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:,?\s*\d{4})?\s*$/i,
    "",
  );
  // Strip trailing " - Location TBD" suffixes (e.g., EWH3 calendar: "Hare Names - Location TBD")
  cleaned = cleaned.replace(/\s*-\s*Location\s+TBD\s*$/i, "").trim();
  // #1647 — strip trailing connector punctuation left over after the date/
  // Location-TBD suffix strips above. SWH3 emits "SWH3 #1792- Sunday, May
  // 24"; after the trailing-day-of-week strip leaves "SWH3 #1792-", this
  // sweeps the orphan dash. Mirrors the adapter-level strip in
  // google-calendar/adapter.ts (#756/#1060) but applied universally for
  // adapters that don't pre-strip.
  cleaned = cleaned.replace(/[\s,:\-–—]+$/, "").trim(); // NOSONAR S5852 — single char class + `+` anchored to `$`, linear in input length
  // #2393 Tacoma H3 — a "TH3 #653" summary whose run number was pulled into its
  // own field can leave a dangling "#" once the digits are gone ("TH3 #"). Strip
  // a trailing orphan "#" (same artifact family as the dash/colon strip above);
  // a real "#653" still ends in a digit, so this only fires on the bare marker.
  cleaned = cleaned.replace(/\s*#\s*$/, "").trim(); // NOSONAR S5852 — anchored to `$`, single quantifiers
  // Collapse multiple spaces from stripping and trim
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  // Strip embedded email addresses
  cleaned = cleaned.replace(/\s*<?[\w.+-]+@[\w.-]+>?\s*/g, " ").trim();
  // Strip parenthetical instruction text (e.g., "(See: hashphilly.com for details)")
  cleaned = cleaned.replace(/\s*\((?:See|Visit|Check|Go to)[:\s].+?\)/gi, "").trim();
  return cleaned || null;
}

/** Minimal kennel display fields needed to synthesize a default title. */
interface TitleKennelData {
  kennelCode: string;
  shortName: string;
  fullName: string | null;
  aliases: string[];
}

/**
 * Resolve the title to write when updating an existing canonical Event.
 *
 * Priority: (1) a *real* incoming title; (2) the existing title — UNLESS it's a
 * stale placeholder shell ("SH3 #? (TBD)") that a pre-#2065 scrape persisted, in
 * which case we (3) re-synthesize the "<Kennel> Trail #N" default. Without (3) an
 * incoming empty title (the #2065 adapter clears placeholder titles to "") would
 * fall back to `existingEvent.title` and the stale placeholder would stick
 * forever, since the lower-trust enrichment branch never backfills titles.
 *
 * #2233 — the incoming title is only allowed to *overwrite* when it's a real,
 * human-authored theme (`!isReplaceableDefaultTitle`). The WA Hash Google
 * Calendar out-trusts the hareline sheet and emits content-free stubs
 * ("SH3 #?", synthesized "Seattle H3 Trail") on the same date as the sheet's
 * themed run; without this gate the higher-trust stub takes the full-update
 * branch and clobbers the real theme ("Gender Blender" → "SH3 #?"). A stub
 * incoming now falls through to preserve the existing real title (or synthesize
 * the default when the existing is itself a placeholder).
 */
export function resolveUpdatedTitle(
  incomingTitle: string | undefined,
  existingTitle: string | null,
  kennelData: TitleKennelData,
  runNumber: number | null | undefined,
  fallbackTag: string,
): string {
  const incoming = sanitizeTitle(incomingTitle);
  if (incoming && !isReplaceableDefaultTitle(incoming, kennelData)) {
    return rewriteStaleDefaultTitle(incoming, kennelData.kennelCode, kennelData.shortName, kennelData.fullName, kennelData.aliases);
  }
  // A "(Day N)" fallback loses only to a real title. Over an empty, default or
  // older fallback title it wins, so an umbrella rename reaches every day.
  if (
    incoming
    && isDayNumberFallbackTitle(incoming)
    && (!existingTitle || isReplaceableDefaultTitle(existingTitle, kennelData))
  ) {
    return incoming;
  }
  // A synthesized default carries the run number it was built with, so a run-number
  // correction must rebuild it ("Trail #2543" on run 2544, #2811). Real titles stay.
  // A "(Day N)" fallback is a name, not a synthesized default: keep it.
  const existingIsStaleDefault =
    !!runNumber
    && isReplaceableDefaultTitle(existingTitle, kennelData)
    && !isDayNumberFallbackTitle(existingTitle ?? "");
  if (existingTitle && !isThemelessPlaceholderTitle(existingTitle) && !existingIsStaleDefault) {
    return rewriteStaleDefaultTitle(existingTitle, kennelData.kennelCode, kennelData.shortName, kennelData.fullName, kennelData.aliases);
  }
  const displayName = friendlyKennelName(kennelData.shortName, kennelData.fullName) || fallbackTag;
  return runNumber ? `${displayName} Trail #${runNumber}` : `${displayName} Trail`;
}

/**
 * Whether a title is the "<umbrella> (Day N)" fallback the Hash Rego adapter
 * gives later days of a multi-day event that have no name of their own
 * (plan section 5.6, PR A). It is the only name such a day has, so a new event
 * keeps it, but it must never replace another source's real per-day title, and
 * a real title arriving later should replace it.
 */
export function isDayNumberFallbackTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed.endsWith(")")) return false;
  const open = trimmed.lastIndexOf(" (Day ");
  if (open <= 0) return false;
  return /^\d{1,2}$/.test(trimmed.slice(open + 6, -1));
}

/**
 * Whether an existing canonical title is a generic default that a richer
 * lower-trust secondary source may replace during enrichment.
 *
 * True when the title is empty, a themeless placeholder shell ("PSH3 #? (TBD)"),
 * or the synthesized "<Kennel> Trail [#N]" default — including stale
 * kennelCode/alias-prefixed variants ("psh3 Trail #1226"), which are normalized
 * to the current display name via `rewriteStaleDefaultTitle` before comparison.
 * False for any real, human-authored title so enrichment never clobbers it.
 * (#2130 / #2145 — the enrich branch otherwise never fills titles, so a sheet's
 * Theme/Headline could never replace the synthesized default when the WA Hash
 * Google Calendar out-trusts the hareline sheet.)
 */
export function isReplaceableDefaultTitle(
  title: string | null,
  kennelData: TitleKennelData,
): boolean {
  if (!title?.trim()) return true;
  if (isThemelessPlaceholderTitle(title)) return true;
  if (isDayNumberFallbackTitle(title)) return true;
  const displayName = friendlyKennelName(kennelData.shortName, kennelData.fullName) || kennelData.kennelCode;
  if (!displayName) return false;
  const normalized = rewriteStaleDefaultTitle(
    title.trim(),
    kennelData.kennelCode,
    kennelData.shortName,
    kennelData.fullName,
    kennelData.aliases,
  ).toLowerCase();
  const base = `${displayName.toLowerCase()} trail`;
  // Accept the bare default and the "<base> #<run>" variant. Stripping a
  // trailing " #<run>" is a no-op on the bare default, so this one comparison
  // covers both.
  return normalized.replace(/\s+#\d+$/, "") === base;
}

/**
 * Whether a title names only the kennel and a run number: "Agnews Run #1528",
 * "SFH3 #2325", "26.2H3 Trail #7". sfh3.com's run pages give every unnamed run
 * the "Run #N" form. Like the synthesized "<Kennel> Trail #N" default it names
 * no theme, so in the enrich branch a lower-trust source's real name replaces
 * it (#3130); another run-number-only title does not. Kept apart from
 * isReplaceableDefaultTitle so a full update doesn't rewrite it to "Trail #N".
 */
export function isRunMarkerOnlyTitle(
  title: string | null | undefined,
  kennelData: TitleKennelData,
): boolean {
  if (!title?.trim()) return false;
  return isKennelRunMarkerTitle(title, [
    friendlyKennelName(kennelData.shortName, kennelData.fullName),
    kennelData.shortName,
    kennelData.kennelCode,
    ...kennelData.aliases,
  ], { requireNumber: true });
}

/**
 * Normalize a title to its bare "theme" for cross-source same-day matching
 * (#2233). Drops a leading run of co-hosting kennel-code tokens (`SH3`,
 * `SH3/NBH3`), the connector word "and", and placeholder run markers (`#?`),
 * then lowercases. Returns `""` for content-free stubs so the normalized-theme
 * match tier never welds two unrelated placeholders together — stubs are handled
 * by the placeholder-absorption tier instead.
 *
 *   "Gender Blender"            → "gender blender"
 *   "SH3 Hashmas"               → "hashmas"
 *   "SH3/NBH3 Gender Blender"   → "gender blender"            (co-host prefix stripped)
 *   "SH3 #? (TBD)" / "SH3 #?"   → ""                          (stub)
 *   "SH3 (Catholic School Girl)" → "catholic school girl"
 *   "2nd Annual Red Dress Run"  → "2nd annual red dress run"  (ordinal NOT a code)
 *
 * Tokenized with plain string splits (no `\s*`-adjacent alternation) so it can't
 * regress into a ReDoS shape.
 */
export function normalizeThemeTitle(
  title: string | null,
  kennelData: TitleKennelData,
): string {
  const sanitized = sanitizeTitle(title ?? undefined);
  if (!sanitized) return "";
  const known = new Set(
    [kennelData.kennelCode, kennelData.shortName, ...kennelData.aliases]
      .filter((s): s is string => !!s)
      .map((s) => s.toLowerCase()),
  );
  // A leading token is strippable when it's the connector "and", one of this
  // kennel's known identifiers, a "#…" run marker, or a kennel-code-shaped token
  // — starts with a LETTER and carries a digit ("SH3"/"NBH3" yes; the ordinal
  // "2nd" no, since it starts with a digit; a plain word like "Gender" no).
  const isStrippable = (token: string): boolean => {
    const lower = token.toLowerCase();
    if (lower === "and") return true;
    if (known.has(lower)) return true;
    if (token.startsWith("#")) return true;
    return token.length <= 8 && /^[A-Za-z]/.test(token) && /\d/.test(token) && /^[A-Za-z0-9]+$/.test(token);
  };
  // Split on whitespace + co-host separators, then drop leading kennel/marker
  // tokens. `(...)`-wrapped themes keep their inner words once the prefix is gone.
  const tokens = sanitized.split(/[\s/&,+]+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length && isStrippable(tokens[i])) i++;
  const theme = tokens
    .slice(i)
    .join(" ")
    .replace(/[()]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!theme || isPlaceholder(theme)) return "";
  return theme.toLowerCase();
}

/** Abbreviation map for address normalization (used by deduplicateAddressPrefix). */
/** Pre-compiled address abbreviation patterns (avoids RegExp allocation per call). */
const ADDR_PATTERNS = Object.entries({
  north: "n", south: "s", east: "e", west: "w",
  road: "rd", street: "st", avenue: "ave",
  boulevard: "blvd", place: "pl", drive: "dr",
  lane: "ln", court: "ct", circle: "cir", highway: "hwy",
} as Record<string, string>).map(([word, abbr]) => ({
  pattern: new RegExp(`\\b${word}\\b`, "gi"),
  abbr,
}));

/** Normalize an address segment for comparison: lowercase + apply abbreviations. */
function normalizeAddr(s: string): string {
  let normalized = s.toLowerCase();
  for (const { pattern, abbr } of ADDR_PATTERNS) {
    normalized = normalized.replace(pattern, abbr);
  }
  return normalized.replaceAll(/[.\s]+/g, " ").trim();
}

/** A venue text that says the place isn't settled: "Memphis, TN (TBD)", "TBD, but definitely TTC accessible". */
const OPEN_VENUE_RE = /(?<![\p{L}\p{N}])(?:tb[acd]|t\.b\.[acd]|to be (?:announced|confirmed|decided|determined))(?![\p{L}\p{N}])/iu;

/**
 * Wider than the adapters' `isVenueUndecided`, which decides whether the text is stored at all. Such a
 * text is still worth showing, but any other source's settled venue is better (#4039, #4132).
 */
const isOpenVenue = (location: string | null | undefined): boolean => !!location && OPEN_VENUE_RE.test(location);

/** Words that may follow a place's name in its address without making it another place. */
const SITE_WORDS = new Set(["camp", "campground", "campgrounds", "camping", "ground", "grounds", "area", "parking", "lot", "trailhead"]);

/**
 * True when `full` is the address of the place `bare` only names (#3804): "crystal lake" and "Crystal
 * Lake Camp Grounds, State Rte 39, Azusa, CA 91702". The address has to start with the name, with at
 * most site words after it: "The Plough" is not "The Plough and Harrow, 12 High St".
 */
export function isFullerAddress(full: string | null | undefined, bare: string | null | undefined): boolean {
  if (!full || !bare || /[\d,]/.test(bare) || !/\d/.test(full) || !full.includes(",")) return false;
  if (isOpenVenue(full) || isOpenVenue(bare)) return false;
  const name = addrKey(bare).split(" ");
  const place = addrKey(full.slice(0, full.indexOf(","))).split(" ");
  return name[0] !== "" && name.every((word, i) => word === place[i])
    && place.slice(name.length).every((word) => SITE_WORDS.has(word));
}

/** Every column that belongs to the venue. A venue is replaced whole, so its name, pin and city agree. */
const NO_VENUE = {
  locationName: null, locationStreet: null, locationAddress: null,
  locationCity: null, latitude: null, longitude: null,
} as const;

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/**
 * Whether `whole` says `part` again, from the start of a word: "bismarckplatz" repeats "bismarckpl",
 * but "there and every where" doesn't repeat "here" (#4016). A part of up to three characters
 * ("wa", "9") has to be a whole word, or "Wisconsin Dells, WI" would lose its state.
 */
function repeatsAddressPart(whole: string, part: string): boolean {
  for (let at = whole.indexOf(part); at !== -1; at = whole.indexOf(part, at + 1)) {
    if (!isWordChar(whole[at - 1]) && (part.length > 3 || !isWordChar(whole[at + part.length]))) return true;
  }
  return false;
}

/**
 * Deduplicate abbreviated address prefixes in Google Calendar locations.
 * E.g., "North San Miguel Road & Barcelona Place, N San Miguel Rd & Barcelona Pl, Walnut, CA"
 * → "North San Miguel Road & Barcelona Place, Walnut, CA"
 */
function deduplicateAddressPrefix(location: string): string {
  const parts = location.split(", ");
  if (parts.length < 3) return location;
  const norm0 = normalizeAddr(parts[0]);
  const norm1 = normalizeAddr(parts[1]);
  if (norm0 && norm1 && (repeatsAddressPart(norm0, norm1) || repeatsAddressPart(norm1, norm0))) {
    const keepFirst = parts[0].length >= parts[1].length;
    return keepFirst
      ? [parts[0], ...parts.slice(2)].join(", ")
      : parts.slice(1).join(", ");
  }
  return location;
}

const LOCATION_PLACEHOLDER_RE = /^(?:start\s+)?location\s+(?:tbd|tba|tbc)\.?$/i;

function isLocationPlaceholder(value: string): boolean {
  return LOCATION_PLACEHOLDER_RE.test(value);
}

// "[800 Race St](https://…)" → "800 Race St"; "Montgomery Park (https://…)" →
// "Montgomery Park". The URL strip below would otherwise leave "](" or "(".
const MARKDOWN_LINK_RE = /\[([^\]\n]{1,200})\]\(https?:\/\/[^\s)]*\)/g;
const PAREN_URL_RE = / ?\(https?:\/\/[^\s()]*\)/g;
// Rows stored before the two rules above end in a half link "[text](" or a bare
// " (", which the coordinate strip in sanitizeLocation can also leave behind.
const STORED_LINK_TAIL_RE = /\[([^\]\n]{1,200})\]\($/;
const DANGLING_PAREN_RE = / ?\($/;

/** #3124: drop links wrapped in parentheses or markdown, keeping their text. */
function unwrapLocationLinks(location: string): string {
  if (!location.includes("(")) return location;
  return location
    .replace(MARKDOWN_LINK_RE, "$1")
    .replace(PAREN_URL_RE, "")
    .replace(STORED_LINK_TAIL_RE, "$1")
    // Also needed before the coordinate strip: "Renton (47.54, -122.09 (" only
    // loses its coords once the trailing " (" is gone, and then leaves another.
    .replace(DANGLING_PAREN_RE, "")
    .trim();
}

const DANGLING_TAIL_CHARS = new Set(" \t\n\r\u00A0\u200E,:;=|/@&(<-–—");
/** Labels in front of a link or coordinates. A longer label comes before one it ends with. */
const DANGLING_LABELS = [
  "gps coordinates", "gps coords", "gps cords", "gps", "coordinates", "coords",
  "google maps", "google map", "map link", "map", "link", "what3words", "w3w",
];
/** What is left of a venue that was only a label: "Location:", "Start location:", "TRAIL:". */
const LABEL_ONLY_RE = /^(?:(?:start|updated|new|run|meeting)[ -])?(?:location|address|venue|where|trail|start|bring)$/i;

/** The text without its dangling punctuation, and whether that had a colon or "=" in it. */
function splitDanglingTail(text: string): { text: string; labelled: boolean } {
  let end = text.length;
  while (end > 0 && DANGLING_TAIL_CHARS.has(text[end - 1])) end--;
  return { text: text.slice(0, end), labelled: /[:=]/.test(text.slice(end)) };
}

/**
 * Drop the punctuation and the label a removed link or removed coordinates leave at the end:
 * "Memorial Park -" (#4100), "Bahnhof Steinwenden GPS:". A label counts only with its colon,
 * so "The Link" stays. Returns "" when nothing but a label was there.
 */
function trimDanglingTail(location: string): string {
  let rest = location;
  for (;;) {
    const { text, labelled } = splitDanglingTail(rest);
    if (labelled && LABEL_ONLY_RE.test(text)) return "";
    const lower = text.toLowerCase();
    const label = labelled
      ? DANGLING_LABELS.find((l) => lower.endsWith(l) && !isWordChar(text.at(-l.length - 1)))
      : undefined;
    // sanitizeLocation has already taken a closing period; this one was in front of the tail.
    if (!label) return text !== location && text.endsWith(".") ? text.slice(0, -1) : text;
    rest = text.slice(0, -label.length);
  }
}

/**
 * Sanitize location names: filter placeholders (TBA/TBD) and bare URLs.
 * Returns null for locations that are not meaningful display text. Accepts
 * `null` as an explicit-clear signal from adapters (#1516 — annotation rows
 * route through here so the merge UPDATE path overwrites stale `locationName`).
 */
export function sanitizeLocation(location: string | null | undefined): string | null {
  if (!location) return null;
  let t = location.trim();
  if (!t) return null;
  if (isPlaceholder(t)) return null;
  // "Start Location TBA" / "Location TBD" (Hash Rego and some calendars): a
  // location-only placeholder, so it lives here rather than in isPlaceholder,
  // which titles and hares share.
  if (isLocationPlaceholder(t)) return null;
  // #4052 "PA": a calendar without a venue fills in the state alone.
  if (US_STATE_CODES.has(t)) return null;
  // Strip embedded DMS coordinates (e.g., "Fort Misery, 34°08'52.8"N 112°22'05.6"W") — coords stored separately
  t = stripDMSFromLocation(t);
  // Filter "Online event" (Meetup/Calendar default for virtual events — not valid for hash runs)
  if (/^online\s*(?:event)?$/i.test(t)) return null;
  // Strip "Registration: url" values used as location
  if (/^registration\s*:/i.test(t)) return null;
  // Strip bare URLs (not useful as location names)
  if (/^https?:\/\/\S+$/.test(t)) return null;
  t = unwrapLocationLinks(t);
  if (!t) return null;
  // Strip trailing "(text/call/… for address)" CTA so geocoding stays clean (#831).
  t = stripTrailingContactCtaParen(t);
  if (!t) return null;
  // Strip "Maps, " prefix (Google Calendar link text bleed)
  // Strip common instruction prefixes ("Meet at", "Park at", "Start at", etc.)
  const stripped = t.replace(/^Maps,\s*/i, "")
    .replace(/^(?:Meet|Park|Start|Gather|Hash|Walk)\s+at\s+/i, "")
    .replace(/^(?:Head|Leave|Walk)\s+(?:to|from)\s+/i, "")
    // Strip leading decimal coordinate pairs (e.g., "30.290552, -97.772365, the corner of...")
    .replace(/^-?\d+\.\d{3,},\s*-?\d+\.\d{3,}[,\s]*/, "")
    // Strip trailing decimal coordinate pairs (e.g., ". 35.898606, -78.579631" or bare "35.898, -78.579")
    .replace(/[.,]?\s*-?\d+\.\d{3,},\s*-?\d+\.\d{3,}\s*$/, "")
    .replace(DANGLING_PAREN_RE, "") // "Montgomery Park (", or "Renton (47.54, -122.09" after the coords go
    .replace(/\.\s*$/, "")  // clean up trailing period left behind
    // Strip instruction suffixes after em-dash or period ("— check Facebook for details")
.replace(/(\s*[—–]|\.)\s*(?:check|see|visit|call|contact|email|for)\b.*/i, "")
    .trim();
  // Drop pure email-CTA locations ("Inquire for location: foo@bar.com") — not
  // geocodable (#829). Applied after prefix strip so "Maps, Inquire..." hits too.
  if (LOCATION_EMAIL_CTA_RE.test(stripped)) return null;
  // Clean up embedded URLs, double commas, extra whitespace, normalize state abbrev
  let cleaned = trimDanglingTail(stripUrlsFromText(stripped))
    .replace(/,\s*,/g, ",")
    .replace(/^,+/, "")
    .trim()
    .replace(/,\s*([a-z]{2})$/i, (_, st: string) => `, ${st.toUpperCase()}`);
  if (!cleaned || isPlaceholder(cleaned) || isLocationPlaceholder(cleaned)) return null;
  cleaned = deduplicateAddressPrefix(cleaned);
  // Deduplicate comma-separated segments (case-insensitive, keep first occurrence)
  const segments = cleaned.split(", ");
  if (segments.length > 1) {
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const seg of segments) {
      const key = seg.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(seg);
      }
    }
    cleaned = unique.join(", ");
  }
  return cleaned;
}

/**
 * Suppress reverse-geocoded locationCity when locationName already contains a full
 * US address and the city doesn't match (avoids "Hartville, OH, Akron, OH").
 *
 * Three US-specific patterns trigger the city/locationName comparison:
 *   1. `…, ST` or `…, ST 12345`            (short-form trailing state code)
 *   2. `ST 12345` anywhere in the string   (#906: catches `…, ST 12345, USA`
 *      where Google's reverse geocoder returns a neighborhood like
 *      "Marlene Village, OR" that shouldn't be appended to a fully-qualified
 *      address.)
 *   3. `12345, ST` anywhere in the string  (#906 + #907: Harrier Central and
 *      Google Maps emit addresses like `…, 26505-7511, WV, United States`
 *      with ZIP before state.)
 *
 * All three require a 2-letter US state code adjacent to a 5-digit ZIP —
 * a bare 5-digit number is not enough, so international addresses with
 * 5-digit postal codes (e.g. "80331 München, Germany") are left alone.
 */
export function suppressRedundantCity(locationName: string | null, city: string | null): string | null {
  if (!city || !locationName) return city;
  const stateSuffix = /,\s*[A-Z]{2}(?:\s+\d{5})?$/.test(locationName);
  const hasStateZip = /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/.test(locationName);
  const hasZipState = /\b\d{5}(?:-\d{4})?,\s*[A-Z]{2}\b/.test(locationName);
  if (!stateSuffix && !hasStateZip && !hasZipState) return city;
  // Require at least 3 segments (e.g., "Street, City, ST") — fewer suggests incomplete address
  if (locationName.split(",").length < 3) return city;
  const cityName = city.split(",")[0].trim();
  if (cityName && !locationName.includes(cityName)) return null;
  return city;
}

/** Filter non-place location URLs (My Maps viewers, etc). Returns null for unusable URLs. */
function sanitizeLocationUrl(url: string | undefined): string | null {
  if (!url) return null;
  // Google My Maps viewer/editor URLs are not place links
  if (/google\.[\w.]+\/maps\/d\//i.test(url)) return null;
  return url;
}

/** Comparable form of venue or street text: normalizeAddr folds case and "Road"/"Rd."; punctuation never names a different place. */
function addrKey(text: string | null | undefined): string {
  return normalizeAddr(text ?? "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/**
 * True when the adapter's venue differs from the one the canonical event
 * stores, so the cached pin belongs to another venue. Herts H3's hareline
 * shifted run #2244 from "The Plough, Datchworth" to "Chez No Eye Deer,
 * Letchworth", and the Datchworth pin stayed because only `locationUrl` was
 * compared. Compares what the update would store (sanitized; case, spacing,
 * punctuation and street abbreviations ignored). A cleared venue (`null`) is
 * handled as an explicit clear. An omitted venue (`undefined`) makes no claim,
 * but a street line sent with it does: a street-only row is pinned on its street.
 */
export function venueTextChanged(
  event: Pick<RawEventData, "location" | "locationStreet">,
  stored: { locationName: string | null; locationStreet: string | null },
): boolean {
  if (event.location === null) return false;
  if (event.location === undefined) {
    return !!event.locationStreet && addrKey(event.locationStreet) !== addrKey(stored.locationStreet);
  }
  // A non-English venue is stored as the geocoder's English address, so the texts never match.
  if (NON_ENGLISH_GEO_RE.test(event.location)) return false;
  if (addrKey(sanitizeLocation(event.location)) !== addrKey(stored.locationName)) return true;
  // An omitted street makes no claim: a lower-trust source may have filled it,
  // and treating that as a change would re-geocode on every scrape.
  return event.locationStreet !== undefined && addrKey(event.locationStreet) !== addrKey(stored.locationStreet);
}

/**
 * Detect non-English geographic terms in a location string (e.g., French "État de New York").
 * Letter lookarounds, not `\b`: `\b` only knows ASCII word characters, so it
 * never fired before "É" after a space and "Rochester, État de New York" went unmatched.
 */
export const NON_ENGLISH_GEO_RE =
  /(?<![\p{L}\p{N}_])(?:États?[ -]Unis|État de|Bundesland|Straße|Vereinigte Staaten|Provincia de|Comunidad de|Préfecture)(?![\p{L}\p{N}_])/iu;

/**
 * True when the row has text to geocode: a venue, or a street line with no
 * venue (OKissMe #1579 rows carry only an address). An explicit clear
 * (`location: null`, WS6 #1516) means the source has no venue, so a leftover
 * street line isn't pinned either.
 */
function hasGeocodableVenue(event: Pick<RawEventData, "location" | "locationStreet">): boolean {
  return event.location !== null && !!(event.location || event.locationStreet);
}

/**
 * Resolve coordinates for a raw event: explicit coords → URL extraction → the place a short link
 * opens by name only → geocode fallback.
 * Optionally skips geocoding if the canonical event already has stored coords and
 * the location text hasn't changed.
 */
async function resolveCoords(
  event: RawEventData,
  existingCoords: { latitude: number | null; longitude: number | null; locationAddress: string | null } | undefined,
  caches: Pick<MergeContext, "shortUrlCache" | "geocodeCache">,
  kennelCoords?: { latitude: number | null; longitude: number | null; regionCentroidLat?: number | null; regionCentroidLng?: number | null },
  regionBias?: string,
): Promise<{ latitude?: number; longitude?: number; normalizedLocation?: string }> {
  const rawCoords = extractRawCoords(event);
  if (rawCoords.latitude != null) return rawCoords;

  // Skip geocoding when the canonical event already has coords and location hasn't changed.
  // Adapters can opt out via `dropCachedCoords` when they know the stored coords are
  // stale (e.g. Harrier Central's geocode-failure fallback pin — #957) and need a
  // fresh geocode even though `locationUrl` hasn't changed (HC events have it null).
  // WS6 (#1516): when the adapter emits `event.location === null` (explicit
  // clear), don't preserve cached coords either — a row that lost its venue
  // text should also lose any stale lat/lng / city it inherited from the
  // previous scrape.
  if (
    !event.dropCachedCoords &&
    event.location !== null &&
    existingCoords &&
    existingCoords.latitude != null &&
    existingCoords.longitude != null &&
    (event.locationUrl ?? null) === (existingCoords.locationAddress ?? null)
  ) {
    return { latitude: existingCoords.latitude, longitude: existingCoords.longitude };
  }

  // Try resolving short Maps URLs (maps.app.goo.gl) to full URLs with coordinates
  if (event.locationUrl && !event.pickupIsNotVenue) {
    let resolvedUrl = caches.shortUrlCache.get(event.locationUrl);
    if (resolvedUrl === undefined) {
      resolvedUrl = await resolveShortMapsUrl(event.locationUrl);
      caches.shortUrlCache.set(event.locationUrl, resolvedUrl);
    }
    if (resolvedUrl) {
      const coords = extractCoordsFromMapsUrl(resolvedUrl) ?? (await lookupMapsPlace(resolvedUrl, caches.geocodeCache));
      if (coords) return { latitude: coords.lat, longitude: coords.lng };
    }
  }

  if (hasGeocodableVenue(event)) {
    // Bias point = kennel coords, else the region centroid. When we have one and
    // this isn't a deliberate far-away trip (`countryOverride`), treat the event
    // as local: viewport-bias the geocode toward it (so terse landmarks like
    // "Union Station" resolve to the right city) AND validate the result against
    // it below. The object form keeps the non-null lat/lng available in both spots.
    // Pair lat+lng from the SAME source — kennel latitude/longitude are separately
    // nullable, so mixing a real kennel lat with a region-centroid lng (or vice
    // versa) would fabricate a nonsensical center that also self-validates below.
    const kennelPoint =
      kennelCoords?.latitude != null && kennelCoords?.longitude != null
        ? { lat: kennelCoords.latitude, lng: kennelCoords.longitude }
        : null;
    const centroidPoint =
      kennelCoords?.regionCentroidLat != null && kennelCoords?.regionCentroidLng != null
        ? { lat: kennelCoords.regionCentroidLat, lng: kennelCoords.regionCentroidLng }
        : null;
    const biasCenter =
      event.countryOverride === undefined ? (kennelPoint ?? centroidPoint) : null;
    // geocodeVenue biases toward and validates against biasCenter (see
    // venueGeocodeRejection). countryOverride trips have no bias point, so
    // distance never rejects them — e.g. NTKH4's annual Taoyuan run.
    const geocoded = await geocodeVenue(
      { location: event.location, street: event.pickupIsNotVenue ? undefined : event.locationStreet, regionBias, biasCenter },
      caches.geocodeCache,
    );
    if (geocoded) {
      // If location contains non-English geographic terms, use the geocoder's
      // English formatted address instead (e.g., "Rochester, État de New York" → "Rochester, NY")
      const normalizedLocation = event.location && NON_ENGLISH_GEO_RE.test(event.location) && geocoded.formattedAddress
        ? geocoded.formattedAddress
        : undefined;
      return { latitude: geocoded.lat, longitude: geocoded.lng, normalizedLocation };
    }
  }
  return {};
}

// ── Fuzzy ±48h cross-source dedup (#990) ──
//
// Strict same-day `(kennelId, date)` dedup misses the case where two sources
// legitimately disagree on the start date by ±1 day (setup-day vs main-day,
// TZ confusion, AM/PM ambiguity — see BurlyH3 Invihash in #886). Gated
// behind `MERGE_FUZZY_DEDUP=true` so the feature ships disabled and can be
// flipped on in Vercel without redeploy.

const FUZZY_WINDOW_MS = 2 * 24 * 60 * 60 * 1000; // ±48h
const FUZZY_TITLE_DISTANCE = 4;
const FUZZY_LOCATION_DISTANCE = 8;
// Same-sourceUrl date-correction window (#1613 / #1648). When an existing
// canonical Event shares this raw's sourceUrl on a nearby date, the source
// has corrected the date in place — move the canonical instead of forking
// a phantom duplicate. Window chosen to cover observed corrections (#1613
// MarinH3 +14d, #1648 Narwhal +4d) without colliding with annual recurrences
// (#1643 OFH3 year-rollover is ~365d apart — handled by the adapter fix).
export const SAME_SOURCE_URL_DEDUP_WINDOW_DAYS = 30;
// 120 min: setup-day vs main-day in #886 diverges by 60 min (14:00 vs 15:00),
// AM/PM ambiguity can shift 12h but title/location gates catch those, and
// >2h dayparts are reliably distinct trails worth keeping split.
const FUZZY_TIME_TOLERANCE_MIN = 120;
// Min normalized-title length: Levenshtein ≤ 4 against a 3-char title matches
// almost any other 3-char title, so refuse to probe when there's not enough
// signal — avoids both wasted DB round-trips and pathological matches.
const FUZZY_MIN_TITLE_LEN = 4;

/** Normalize a title for fuzzy comparison: lowercase, strip run-number tokens
 *  (`#42`, `42`), collapse whitespace. */
function normalizeTitleForFuzzy(t: string | null | undefined): string {
  if (!t) return "";
  return t.toLowerCase().replace(/\b#?\d+\b/g, "").replace(/\s+/g, " ").trim();
}

/** Absolute minute diff between two `"HH:MM"` strings; returns Infinity on
 *  malformed input so callers' reject-on-conflict gates stay conservative. */
function timeDiffMinutes(a: string, b: string): number {
  const av = timeToMinutes(a);
  const bv = timeToMinutes(b);
  if (av == null || bv == null) return Infinity;
  return Math.abs(av - bv);
}

/**
 * #2395 SWH3 #1791 — an `endTime` that lands implausibly *before* `startTime`
 * is a cross-source merge artifact (WordPress 1:30 PM start paired with a stray
 * 9:00 AM end from a co-dated GCal row → "1:30 PM – 9:00 AM"). startTime and
 * endTime can come from different sources (the lower-trust enrich + the update
 * tri-state both write endTime independently of startTime), so the pair must be
 * validated where it's joined. A genuine overnight trail (22:00 → 01:00) is
 * preserved; only an inverted span longer than 12h is rejected as bogus.
 *
 * #2438 — pass the row that carries the `endTime`: when that row itself ends on a
 * later day (a campout, Friday 14:00 → Sunday 11:00), the clock order says nothing.
 */
export function isImplausibleEndTime(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  row?: Pick<RawEventData, "date" | "endDate">,
): boolean {
  if (!startTime || !endTime) return false;
  if (row?.endDate && row.endDate > row.date) return false;
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s == null || e == null) return false;
  if (e >= s) return false; // forward same-day range — always fine
  // end < start: legitimate only as a short cross-midnight overnight trail.
  return (e + 1440) - s > 12 * 60;
}


/**
 * Look for an existing canonical row at the same kennel within ±48h whose title
 * fuzzy-matches the incoming event AND has no conflicting runNumber, startTime,
 * or location. Returns at most one candidate (highest trust, most recent).
 *
 * Excludes series rows (parentEventId set OR isSeriesParent=true) so multi-day
 * series machinery from `linkMultiDaySeries` stays disjoint from cross-source
 * dedup. Also excludes candidates that already have a RawEvent from the
 * incoming source — fuzzy dedup is for collapsing DIFFERENT sources' takes on
 * one real-world event, not the same source emitting back-to-back trails on
 * adjacent days (PR #1040 review).
 */
async function findFuzzyDuplicateInWindow(
  event: RawEventData,
  kennelId: string,
  eventDate: Date,
  ctx: MergeContext,
): Promise<EventRow | null> {
  const incomingTitle = normalizeTitleForFuzzy(event.title);
  if (incomingTitle.length < FUZZY_MIN_TITLE_LEN) return null;

  const windowStart = eventDate.getTime() - FUZZY_WINDOW_MS;
  const windowEnd = eventDate.getTime() + FUZZY_WINDOW_MS;
  const eventTime = eventDate.getTime();

  // Pull the per-kennel fuzzy pool from the per-batch cache — issue #1287
  // collapsed the previous per-event `event.findMany` here. Pool is already
  // filtered to parents/non-series and sorted by trustLevel desc, createdAt
  // asc; we just narrow to the per-event ±48h window in memory.
  await ensureKennelEventCache(kennelId, ctx);
  const pool = ctx.eventBatch.fuzzyPoolByKennel.get(kennelId) ?? [];
  const candidates = pool.filter((c) => {
    if (!(c.date instanceof Date)) return true; // tolerate test mocks without date
    const t = c.date.getTime();
    return t >= windowStart && t <= windowEnd && t !== eventTime;
  });
  if (candidates.length === 0) return null;

  // Batch-query: which of these candidates already have a RawEvent from our
  // source? Those are same-source events (e.g. back-to-back weekend trails)
  // and must NOT be fuzzy-merge targets — would silently collapse two
  // legitimate adjacent-day trails into one. Kept per-event for now since
  // the candidate set is already small (#1287 deferred this batching).
  const sameSourceLinks = await prisma.rawEvent.findMany({
    where: { eventId: { in: candidates.map(c => c.id) }, sourceId: ctx.sourceId },
    select: { eventId: true },
  });
  const sameSourceEventIds = new Set(
    sameSourceLinks.map(r => r.eventId).filter((id): id is string => id != null),
  );

  for (const c of candidates) {
    if (sameSourceEventIds.has(c.id)) continue;
    // A simulated backfill create (plan, G10) is this source's own row.
    if (c.id.startsWith("sim:")) continue;
    // Design 6.5: an ordinary row never lands on (and moves) archive history.
    if (!ctx.createOnly && c.date instanceof Date && isBeforeArchiveCutoff(kennelId, c.date, ctx)) continue;

    const candTitle = normalizeTitleForFuzzy(c.title);
    if (!candTitle) continue;
    if (levenshtein(incomingTitle, candTitle) > FUZZY_TITLE_DISTANCE) continue;

    if (event.runNumber != null && c.runNumber != null && event.runNumber !== c.runNumber) continue;

    if (event.startTime && c.startTime && timeDiffMinutes(event.startTime, c.startTime) > FUZZY_TIME_TOLERANCE_MIN) continue;

    if (event.location && c.locationName
        && levenshtein(event.location.toLowerCase(), c.locationName.toLowerCase()) > FUZZY_LOCATION_DISTANCE) continue;

    return c;
  }
  return null;
}

/**
 * True when both rows carry a run number and they differ — the strongest signal
 * that two same-date rows are distinct runs (#2656). Absent run numbers never
 * conflict, so rows without one keep the existing startTime/title matching.
 */
export function hasConflictingRunNumber(
  existing: { runNumber: number | null },
  incoming: { runNumber?: number | null },
): boolean {
  return existing.runNumber != null && incoming.runNumber != null && existing.runNumber !== incoming.runNumber;
}

/** The details that tell two runs of one day apart. */
type RunDetails = Pick<RawEventData, "runNumber" | "title" | "hares" | "location" | "startTime">;

/** Whether a row says anything about a run: a number, a hare or a venue. A bare repeating entry doesn't. */
function namesRun(event: RunDetails): boolean {
  return event.runNumber != null || !!sanitizeHares(event.hares) || !!sanitizeLocation(event.location);
}

/** Title words that only say a day has its usual run ("Third Saturday Hash", "Trail TBD"), or say nothing. */
const USUAL_RUN_WORDS = new Set([
  ...RUN_FILLER_WORDS,
  "first", "second", "third", "fourth", "fifth", "last", "bimonthly", "alternate", "walk", "new", "event", "at", "by", "from", "w",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
]);
/** A run number or the place for one, an ordinal or a time: "2540", "25xx", "6th", "7am". */
const NUMBER_WORD_RE = /^\d*(?:x+|am|pm|st|nd|rd|th)?$/;
/** Parts of a run's day. An entry for one is about the run, not beside it. */
const RUN_AGENDA = [
  "on after", "on afters", "on on", "on inn", "prelube", "pre lube", "circle", "down down", "down downs",
  "breakfast", "dinner", "rego", "registration", "check in", "checkin",
];

/** The words of an entry's title that are its own, not the kennel's name or `USUAL_RUN_WORDS`. Empty for a part of a run's day. */
function ownTitleWords(event: RunDetails, { kennelCode, shortName, fullName, aliases }: TitleKennelData): Set<string> {
  const titleWords = words((sanitizeTitle(event.title) ?? "").replaceAll(/['’]s\b|['’]/g, ""));
  const phrase = ` ${titleWords.join(" ")} `;
  if (!namesRun(event) && RUN_AGENDA.some((part) => phrase.includes(` ${part} `))) return new Set();
  const kennelWords = new Set([kennelCode, shortName, fullName ?? "", ...aliases].flatMap(words));
  return new Set(titleWords.filter((word) => !USUAL_RUN_WORDS.has(word) && !kennelWords.has(word) && !NUMBER_WORD_RE.test(word)));
}

/**
 * Whether two entries are separate going by name and time alone, for when one of them has
 * no number, hare or venue: the weekly "Happy Hour" at 19:00 beside the 14:00 run (#4095).
 * Each needs a name of its own or a run number, the names can't share a word ("PHH Games and
 * Bangs" beside "Calendar item for PHH Games and Bangs"), and the starts are more than two
 * hours apart.
 */
function areSeparateByName(a: RunDetails, b: RunDetails, kennelData: TitleKennelData): boolean {
  if (!a.startTime || !b.startTime) return false;
  const gap = timeDiffMinutes(a.startTime, b.startTime);
  if (gap <= FUZZY_TIME_TOLERANCE_MIN || !Number.isFinite(gap)) return false;
  const [wordsA, wordsB] = [a, b].map((event) => ownTitleWords(event, kennelData));
  const bothNamed = (wordsA.size > 0 || a.runNumber != null) && (wordsB.size > 0 || b.runNumber != null);
  return bothNamed && wordsA.isDisjointFrom(wordsB);
}

/**
 * Whether two entries a source lists for one kennel on one day are two runs,
 * not one run listed twice. Two run numbers settle it. Otherwise unsure means
 * no, because a second card for one run is worse than an entry folded into the
 * day's event: a run re-posted with a corrected time keeps its title, hares or
 * venue, and an entry with no time is often a note about the timed run ("Pink
 * Dress Run" beside its pub crawl) unless the two name different venues.
 */
function areSeparateRuns(a: RunDetails, b: RunDetails, kennelData: TitleKennelData): boolean {
  if (a.runNumber != null && b.runNumber != null) return a.runNumber !== b.runNumber;
  if (!namesRun(a) || !namesRun(b)) return areSeparateByName(a, b, kennelData);
  if (a.startTime && a.startTime === b.startTime) return false;

  const [themeA, themeB] = [a, b].map(({ title }) =>
    isReplaceableDefaultTitle(title ?? null, kennelData) ? "" : normalizeThemeTitle(title ?? null, kennelData));
  if (themeA === themeB) return false;
  const haresA = sanitizeHares(a.hares);
  if (haresA && haresA === sanitizeHares(b.hares)) return false;
  const [venueA, venueB] = [a, b].map(({ location }) => addrKey(sanitizeLocation(location)));
  const bothVenues = !!venueA && !!venueB;
  if (bothVenues && (venueA.includes(venueB) || venueB.includes(venueA))) return false;

  return bothVenues || (!!a.startTime && !!b.startTime);
}

function storedRun({ runNumber, title, haresText, locationName, startTime }: EventRow): RunDetails {
  return {
    runNumber, title: title ?? undefined, hares: haresText ?? undefined,
    location: locationName ?? undefined, startTime: startTime ?? undefined,
  };
}

/** A source's entries for one kennel on one day. Tags, not kennel ids: one source spells a kennel one way. */
function entryDayKey(row: RawEventData): string {
  return `${row.kennelTags[0]}|${row.date}`;
}

/**
 * The other runs this scrape lists that day that `existing` already belongs
 * to: an unchanged row linked to it, or the entry its `sourceUrl` points at.
 * Merge skips unchanged rows, so they never reach `batchMatchedEvents`.
 * An entry without details counts only when its name sets it apart from `event`, and only while
 * `event` or `existing` has none either: a run whose entry is re-posted still updates its event.
 *
 * Only rows with a page of their own count, on both sides. Rows that share a
 * hareline or sheet URL can't be told apart from one run listed twice.
 */
function otherRunsOn(existing: EventRow, event: RawEventData, kennelData: TitleKennelData, ctx: MergeContext): RawEventData[] {
  const entries = ctx.eventBatch.entriesByDay.get(entryDayKey(event));
  if (!entries?.has(event)) return [];
  const bareCounts = !namesRun(event) || !namesRun(storedRun(existing));
  return [...entries]
    .filter(([row, fingerprint]) =>
      row !== event
      && (namesRun(row) || (bareCounts && areSeparateByName(row, event, kennelData)))
      && (row.sourceUrl === existing.sourceUrl
        || ctx.existingByFingerprint.get(fingerprint)?.eventId === existing.id))
    .map(([row]) => row);
}

/**
 * Whether `existing` already carries this entry from an earlier scrape. An
 * edited entry then updates its event in place: split off, it would leave its
 * old details behind as a second card.
 */
async function holdsEntry(existing: EventRow, event: RawEventData, ctx: MergeContext): Promise<boolean> {
  if (!event.sourceUrl || event.sourceUrl === existing.sourceUrl) return true;
  const { ownUrls } = await loadSourceUrls(existing.id, ctx.sourceId);
  return ownUrls.has(event.sourceUrl);
}

/**
 * True when a called-off row is for another run than `sole`, the kennel's only
 * event that day: the numbers differ and the batch lists `sole`'s run that day
 * too. The row then gets its own event. Landing on `sole` would cancel the event
 * people signed up for and give the run that is on a new one.
 */
function callsOffAnotherRun(event: RawEventData, sole: EventRow, ctx: MergeContext): boolean {
  if (ctx.createOnly || !event.calledOff || !hasConflictingRunNumber(sole, event)) return false;
  const rows = ctx.eventBatch.rowsByRun.get(runKey(sole) ?? "") ?? [];
  return rows.some((row) => row.date === event.date && row.kennelTags.includes(event.kennelTags[0]));
}

/**
 * How the matcher tied an incoming row to an existing canonical Event. Every
 * path is a MATCH; the backfill mode refuses all of them (design 9.1).
 */
export type MatchPath =
  | "same-day"
  | "same-day-url"
  | "same-day-run"
  | "same-day-time"
  | "same-day-title"
  | "same-day-url-fallback"
  | "theme"
  | "placeholder"
  | "fuzzy-window"
  | "date-correction";

interface CanonicalMatch {
  /** The canonical row the incoming row lands on, or null for CREATE. */
  existing: EventRow | null;
  path: MatchPath | null;
  /** The match moves the row to the incoming date (fuzzy window, date correction). */
  crossWindow: boolean;
  /** The kennel's events on the incoming date (a fresh array the caller may mutate). */
  sameDayEvents: EventRow[];
  kennelData: KennelCacheEntry;
  /** The row names no run while another entry on the event does: link it, write nothing. */
  linkOnly: boolean;
}

/**
 * The scalar data for a new canonical Event: geocoded coords and city, the
 * sanitized display fields, and `dateUtc` composed in the kennel's timezone.
 * Shared by the ordinary CREATE branch and the backfill mode's per-row create.
 */
async function buildNewEventData(
  event: RawEventData,
  kennelId: string,
  eventDate: Date,
  kennelData: KennelCacheEntry,
  ctx: Pick<MergeContext, "trustLevel" | "sourceType" | "shortUrlCache" | "geocodeCache">,
): Promise<EventCreateScalars> {
  const timezone = regionTimezone(kennelData.region);
  // Default to noon if no start time is provided, or composition fails
  const dateUtc = composeUtcStart(eventDate, event.startTime, timezone) ?? eventDate;
  const coords = await resolveCoords(event, undefined, ctx, kennelData, resolveRegionBias(event, kennelData.country));
  // Reverse-geocode city when coords are available (suppress when address already has state).
  // Canonical-location sources skip this entirely — see shouldSkipReverseGeocode.
  const locName = coords.normalizedLocation ?? sanitizeLocation(event.location);
  let locationCity: string | null = null;
  if (!shouldSkipReverseGeocode(ctx.sourceType) && coords.latitude != null && coords.longitude != null) {
    locationCity = suppressRedundantCity(locName, await reverseGeocode(coords.latitude, coords.longitude, ctx.geocodeCache));
  }
  return {
    ...eventScalarFields(event, kennelId, eventDate, ctx.trustLevel),
    dateUtc,
    timezone,
    locationName: locName,
    latitude: coords.latitude,
    longitude: coords.longitude,
    locationCity,
  };
}

/**
 * The content of an existing Event, built again from one row as if the Event
 * were created from it: a field the row doesn't have comes back null. Stored
 * coordinates are kept when the venue text is the same. Kennel, date and status
 * are not part of it. Used by `departed-listings.ts`.
 */
export async function rebuiltEventData(args: {
  kennelId: string;
  row: RawEventData;
  trustLevel: number;
  sourceType: SourceType;
  stored: { locationName: string | null; latitude: number | null; longitude: number | null };
}) {
  const { event } = prepareRowForMerge(args.row);
  const ctx = {
    trustLevel: args.trustLevel,
    sourceType: args.sourceType,
    kennelCache: new Map<string, KennelCacheEntry>(),
    shortUrlCache: new Map(),
    geocodeCache: createGeocodeCache(),
  };
  const kennelData = await resolveKennelData(args.kennelId, ctx);
  applyKennelTitle(event, kennelData);
  const { kennelId: _kennelId, date: _date, ...fields } = await buildNewEventData(
    event, args.kennelId, parseUtcNoonDate(event.date), kennelData, ctx,
  );
  const sameVenue = args.stored.latitude != null && fields.locationName === args.stored.locationName;
  const content = sameVenue
    ? { ...fields, latitude: args.stored.latitude, longitude: args.stored.longitude }
    : fields;
  return Object.fromEntries(
    Object.entries(content).map(([key, value]) => [key, value ?? null]),
  ) as Prisma.EventUpdateInput;
}

/**
 * The fields of a new Event that come straight from the row: no geocoding, no
 * timezone. Shared by `buildNewEventData` and the backfill simulation's rows.
 */
function eventScalarFields(event: RawEventData, kennelId: string, eventDate: Date, trustLevel: number) {
  return {
    kennelId,
    date: eventDate,
    // endDate (#1560) — set on series parents + standalone date-range events.
    // Adapter emits "YYYY-MM-DD"; parseUtcNoonDate normalizes to UTC noon.
    endDate: event.endDate ? parseUtcNoonDate(event.endDate) : null,
    runNumber: event.runNumber ?? null,
    title: sanitizeTitle(event.title),
    description: event.description,
    eventLabel: event.eventLabel,
    haresText: sanitizeHares(event.hares),
    locationStreet: event.locationStreet ?? null,
    locationAddress: sanitizeLocationUrl(event.locationUrl),
    startTime: event.startTime,
    // #2395 — defensive on create too: a single source emitting an inverted
    // 1:30 PM → 9:00 AM span is bogus; store the start, drop the bad end.
    endTime: isImplausibleEndTime(event.startTime, event.endTime, event) ? null : event.endTime,
    cost: event.cost,
    trailLengthText: event.trailLengthText,
    trailLengthMinMiles: event.trailLengthMinMiles,
    trailLengthMaxMiles: event.trailLengthMaxMiles,
    difficulty: event.difficulty,
    trailType: event.trailType,
    dogFriendly: event.dogFriendly,
    prelube: event.prelube,
    onAfter: event.onAfter,
    sourceUrl: event.sourceUrl ?? null,
    trustLevel,
  };
}

/**
 * The other dates on which this batch lists `event`'s run number for its kennel.
 * A run still listed on its old date hasn't moved: the source gave two runs one
 * number (RS2H3 2863 on both 1 and 7 January 2027; Summit, where one season's
 * numbers overlap the next). Two rows that name the same hares don't count. That
 * is one run listed twice, like Amsterdam 1486 with a "We Run Tomorrow" post.
 *
 * The URL isn't compared, because a run can change page once it is over.
 */
function otherListedDates(event: RawEventData, ctx: MergeContext): Date[] {
  const key = runKey(event);
  const rows = key === null ? [] : ctx.eventBatch.rowsByRun.get(key) ?? [];
  const hares = event.hares?.trim().toLowerCase();
  return rows
    .filter((row) =>
      row.date !== event.date
      && row.kennelTags.includes(event.kennelTags[0])
      && !(hares && row.hares?.trim().toLowerCase() === hares))
    .map((row) => parseUtcNoonDate(row.date));
}

/**
 * True when a called-off row is the entry a moved run left behind: the batch has
 * the run on, on another date. Sources often leave the old entry up as cancelled,
 * and it would pull the run back to its old date, where reconcile cancels it.
 */
function isMovedRunsOldEntry(event: RawEventData, ctx: MergeContext): boolean {
  if (!event.calledOff) return false;
  const rows = ctx.eventBatch.rowsByRun.get(runKey(event) ?? "") ?? [];
  return rows.some((row) =>
    !row.calledOff && row.date !== event.date && row.kennelTags.includes(event.kennelTags[0]));
}

/**
 * The read-only half of `upsertCanonicalEvent`: decide whether an incoming row
 * matches an existing canonical Event (and how), without writing anything.
 * Reads go through the per-batch caches, plus the date-correction query and the
 * fuzzy probe's same-source lookup.
 */
async function findCanonicalMatch(
  event: RawEventData,
  kennelId: string,
  eventDate: Date,
  ctx: MergeContext,
): Promise<CanonicalMatch> {

  // Read sameDayEvents from the per-batch per-kennel cache instead of issuing
  // a per-event `event.findMany` (#1287). The pool is sorted by createdAt asc
  // / id asc to preserve the matcher's stable-tiebreak rule on ties.
  // `getSameDayEvents` returns a fresh array; local mutations (cross-window
  // splice and post-create push) don't leak back into the cache.
  await ensureKennelEventCache(kennelId, ctx);
  const sameDayEvents = getSameDayEvents(kennelId, eventDate, ctx);

  // Resolved up-front (cheap, per-batch cached) so the cross-source match tiers
  // below (#2233) can use the kennel's identifiers + default-title shape to
  // recognise content-free placeholder rows.
  const kennelData = await resolveKennelData(kennelId, ctx);

  // Match strategy:
  // 1. Zero existing → create new
  // 2. Exactly one → match unless already matched in this batch, or the source
  //    still lists another run it belongs to (double-header)
  // 3. Multiple → disambiguate by sourceUrl, runNumber, startTime, title
  // 4. No disambiguation match → create new
  //
  // runNumber sits between sourceUrl and startTime for URL-less iCal feeds,
  // aligning with eventSignature's (runNumber, sourceUrl) keying so matcher
  // and selector converge on the same row.
  //
  // Per-batch tracking distinguishes double-headers from cross-source merges:
  // - Same source, second event for kennel+date → already matched → create new
  // - Different source, same event → first match → update + EventLink
  const batchKey = `${kennelId}:${eventDate.toISOString()}`;
  let existingEvent: (typeof sameDayEvents)[number] | null = null;
  let path: MatchPath | null = null;
  let linkOnly = false;
  /** The day's only event when it belongs to another run this source lists. */
  let otherRunsEvent: EventRow | null = null;
  if (sameDayEvents.length === 1) {
    const sole = sameDayEvents[0];
    const alreadyMatchedInBatch = ctx.batchMatchedEvents.get(batchKey)?.has(sole.id) ?? false;
    if (alreadyMatchedInBatch) {
      // Same-batch duplicate: treat as update (not double-header) when the incoming
      // event shares a startTime or runNumber with the existing one — this catches
      // overlapping past/future table entries from adapters like hashnyc.com.
      //
      // #2656 — two present-and-different run numbers are ALWAYS distinct events,
      // even when the startTime matches (Divahhh splits one slot into a Walkers #39
      // and a Runners #40 trail, both 09:30). Without this veto the shared startTime
      // silently collapsed #40 onto #39.
      const looksLikeSameEvent =
        !hasConflictingRunNumber(sole, event) &&
        ((event.startTime != null && sole.startTime === event.startTime) ||
          (event.runNumber != null && sole.runNumber === event.runNumber));
      existingEvent = looksLikeSameEvent ? sole : null;
    } else {
      const otherRuns = otherRunsOn(sole, event, kennelData, ctx);
      // The event itself counts too: another source may have made it from this very run.
      const isSeparate = callsOffAnotherRun(event, sole, ctx) || (otherRuns.length > 0
        && [storedRun(sole), ...otherRuns].every((other) => areSeparateRuns(other, event, kennelData))
        && !(await holdsEntry(sole, event, ctx)));
      if (isSeparate) {
        otherRunsEvent = sole;
      } else {
        existingEvent = sole; // Cross-source or first match — backward-compatible
        linkOnly = otherRuns.some(namesRun) && !namesRun(event);
      }
    }
    if (existingEvent) path = "same-day";
  } else if (sameDayEvents.length > 1) {
    // #2157 — a hareline sheet can legitimately emit two runs on one date
    // (Munich #938 + #939 both on 2026-06-20), so EVERY row shares this source's
    // URL. A bare first-URL match would weld both raws onto the same canonical,
    // letting one run's field (e.g. #939's location) enrich the other run's
    // canonical whose cell is blank. So a UNIQUE URL match wins immediately, but
    // an ambiguous same-URL group defers to runNumber (then startTime/title)
    // disambiguation below — and only falls back to the first URL match when no
    // signal separates them (preserving the prior behavior as a strict refinement).
    const urlMatches = event.sourceUrl
      ? sameDayEvents.filter(e => e.sourceUrl === event.sourceUrl)
      : [];
    if (urlMatches.length === 1) {
      existingEvent = urlMatches[0];
      path = "same-day-url";
    }
    if (!existingEvent && event.runNumber != null) {
      // Only match when runNumber resolves to exactly one row. Ambiguous
      // groups (same run # at distinct URLs) are genuine multi-part events
      // that the selector keeps split via (runNumber, sourceUrl) keying.
      const runMatches = sameDayEvents.filter(e => e.runNumber === event.runNumber);
      if (runMatches.length === 1) {
        existingEvent = runMatches[0];
        path = "same-day-run";
      }
    }
    // #2656 — the weaker startTime/title tiers must never land on a sibling whose
    // run number conflicts with the incoming row's (a distinct double-header run).
    if (!existingEvent && event.startTime) {
      existingEvent = sameDayEvents.find(e => e.startTime === event.startTime && !hasConflictingRunNumber(e, event)) ?? null;
      if (existingEvent) path = "same-day-time";
    }
    if (!existingEvent && event.title) {
      existingEvent = sameDayEvents.find(e => e.title === event.title && !hasConflictingRunNumber(e, event)) ?? null;
      if (existingEvent) path = "same-day-title";
    }
    // Degenerate fallback — multiple rows share this URL and the incoming row
    // carries NO disambiguating signal at all (no runNumber/startTime/title), so
    // we genuinely can't tell it apart: preserve the prior first-URL-match
    // behavior. A row that DID carry a signal which simply matched nothing is a
    // distinct run (e.g. a newly-added third same-date run) — leave existingEvent
    // null so it creates its own canonical rather than welding onto an arbitrary
    // sibling and re-opening the cross-row bleed (#2157 Codex review).
    // Not reachable from processRawEvents today: applyKennelTitle always sets
    // a title before matching. Kept for direct callers; don't "fix" it away.
    if (!existingEvent && urlMatches.length > 1
        && event.runNumber == null && !event.startTime && !event.title) {
      existingEvent = urlMatches[0];
      path = "same-day-url-fallback";
    }
  }

  // #2233 — cross-source same-day reconciliation. The WA Hash Google Calendar
  // publishes the regular run as several content-free stubs ("SH3 #?",
  // "SH3 #? (TBD)", an empty summary → synthesized "Seattle H3 Trail") AND a
  // themed entry that re-prefixes the kennel code ("SH3/NBH3 Gender Blender"),
  // while the hareline sheet carries the numbered/themed run. None of the signal
  // tiers above connect these to the real run (different sourceUrl, no
  // runNumber/startTime on the stub, kennel-prefixed titles), so without these
  // two fallback tiers they survive as duplicate cards. Both tiers are strict:
  // they only fire on a UNIQUE match, leaving genuine same-day double-headers
  // (two real runs, distinct themes/run numbers) untouched.
  //
  // Scope: only PRE-EXISTING canonicals — siblings NOT created/matched earlier in
  // THIS batch — are eligible. A same-batch double-header (one source emitting two
  // runs on a date) already cleared the Case-2 reject above; re-merging it here
  // would undo that. So we operate on cross-batch siblings (prior scrapes / other
  // sources), which is exactly the cross-source duplicate class this targets.
  // Series events are skipped (they're matched by seriesId, like the fuzzy probe).
  const batchMatched = ctx.batchMatchedEvents.get(batchKey);
  const crossSourceSiblings = sameDayEvents.filter(
    (e) => e !== otherRunsEvent && !batchMatched?.has(e.id),
  );
  if (!existingEvent && !event.seriesId && crossSourceSiblings.length > 0) {
    // A same-themed sibling that carries a CONFLICTING runNumber or startTime is
    // a distinct event, not a duplicate — e.g. a recurring "Red Dress Run" where
    // #939 and #940 share a theme. Reject those so Tier C never welds two real
    // runs together or lets an equal/higher-trust update overwrite the sibling's
    // run number (Codex review on #2233).
    const conflictsWithIncoming = (e: (typeof sameDayEvents)[number]): boolean =>
      (e.runNumber != null && event.runNumber != null && e.runNumber !== event.runNumber)
      || (e.startTime != null && event.startTime != null && e.startTime !== event.startTime);

    // Tier C — normalized theme equality. Strip the kennel-code prefix from both
    // sides ("SH3 Hashmas" ⇄ "Hashmas") and merge on an exact, unique theme
    // match. Stubs normalize to "" and are skipped here (Tier B owns them).
    const incomingTheme = normalizeThemeTitle(event.title ?? null, kennelData);
    if (incomingTheme) {
      const themeMatches = crossSourceSiblings.filter(
        (e) => normalizeThemeTitle(e.title, kennelData) === incomingTheme && !conflictsWithIncoming(e),
      );
      if (themeMatches.length === 1) {
        existingEvent = themeMatches[0];
        path = "theme";
      }
    }

    // Tier B — content-free placeholder absorption. A placeholder carries no
    // runNumber, no hares, and a default/themeless title; a "real" row has a
    // runNumber or a genuine title. A stub never stands as its own card beside
    // the real run.
    if (!existingEvent) {
      // A "(Day N)" fallback names a day of a multi-day event: replaceable as a
      // title, but never a content-free stub for identity matching.
      const isContentFreeTitle = (title: string | null): boolean =>
        isReplaceableDefaultTitle(title, kennelData) && !isDayNumberFallbackTitle(title ?? "");
      // A series child ("Campout (Day 2)") is a real day of an event, never a
      // content-free stub, even without hares.
      const rowIsPlaceholder = (e: (typeof sameDayEvents)[number]): boolean =>
        e.runNumber == null
        && !e.haresText
        && e.parentEventId == null
        && isContentFreeTitle(e.title);
      const incomingIsPlaceholder =
        event.runNumber == null
        && !sanitizeHares(event.hares)
        && isContentFreeTitle(sanitizeTitle(event.title));
      if (incomingIsPlaceholder) {
        // Incoming stub → merge into the unique real sibling (prefer the
        // run-numbered one; fall back to a sole real row).
        const reals = crossSourceSiblings.filter((e) => !rowIsPlaceholder(e));
        const numbered = reals.filter((e) => e.runNumber != null);
        if (numbered.length === 1) existingEvent = numbered[0];
        else if (reals.length === 1) existingEvent = reals[0];
      } else {
        // Incoming real run → absorb the unique content-free placeholder sibling.
        const placeholders = crossSourceSiblings.filter(rowIsPlaceholder);
        if (placeholders.length === 1) existingEvent = placeholders[0];
      }
      if (existingEvent) path = "placeholder";
    }
  }

  // ±48h fuzzy cross-source dedup (#990) — only when nothing matched same-day,
  // the feature flag is on, and the incoming event isn't part of a series.
  // The caller splices the matched row into sameDayEvents so recomputeCanonical
  // operates on the matched row's bucket, and recanonicalizes the abandoned
  // bucket at the row's original date after the update moves it.
  //
  // Not for a row that calls its run off: this source never listed the matched
  // event, so it can't move it. (Backfill mode has to see the match to refuse it.)
  let crossWindow = false;
  if (
    !existingEvent
    && (ctx.createOnly || !event.calledOff)
    && sameDayEvents.length === 0
    && process.env.MERGE_FUZZY_DEDUP === "true"
    && !event.seriesId
  ) {
    const fuzzy = await findFuzzyDuplicateInWindow(event, kennelId, eventDate, ctx);
    if (fuzzy) {
      existingEvent = fuzzy;
      path = "fuzzy-window";
      crossWindow = true;
    }
  }

  // Same-sourceUrl date-correction (#1613, #1648). When the incoming row's
  // sourceUrl already lives on a canonical Event within ±N days for this
  // kennel, the source has corrected the event's date in place — move the
  // existing canonical instead of forking a phantom duplicate at the new
  // date. Reuses the crossWindowMatch plumbing (#990): the higher/equal-trust
  // update branch physically writes `date: eventDate`, then the abandoned
  // bucket is recanonicalized at the end of upsertCanonicalEvent.
  //
  // **`runNumber` is a required second signal.** Multiple adapters reuse a
  // single sourceUrl across many events (BFM, OCH3, SHITH3, STATIC_SCHEDULE,
  // Bangkok, HashPhilly all emit a fixed baseUrl as `sourceUrl`). Probing
  // by sourceUrl alone would falsely collapse distinct adjacent events for
  // those adapters (Codex review on PR #1696). All three of the issue cases
  // (#1613 Marin #291/#292, #1648 Narwhal #53, #1643 OFH3 #387) carry an
  // explicit runNumber, so requiring it as a co-match preserves coverage
  // while eliminating the URL-collision false-positive class. Adapters that
  // don't emit a runNumber give up auto-dedup; they need a manual cleanup
  // or a per-event sourceUrl emission to opt in.
  //
  // Trust gate: only adopt when our trust ≥ the canonical's. A lower-trust
  // re-emission of a higher-trust canonical's URL with a wrong date must not
  // move the date — fall through to the regular flow (which would today
  // create a phantom; preferable to silently shifting a trusted canonical).
  if (
    !existingEvent
    && (ctx.createOnly || !isMovedRunsOldEntry(event, ctx))
    && event.sourceUrl
    && !event.seriesId
    && event.runNumber != null
  ) {
    const windowMs = SAME_SOURCE_URL_DEDUP_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const correction = await prisma.event.findFirst({
      where: {
        sourceUrl: event.sourceUrl,
        eventKennels: { some: { kennelId } },
        runNumber: event.runNumber,
        // #1848 — sub-letter discriminator. Mijas-style kennels reuse one base
        // run number across two dated sub-runs (1999a / 1999b) on a fixed
        // hareline `sourceUrl`. Without this, the second sub-run "date-corrects"
        // (moves) the first's canonical instead of staying distinct. `?? null`
        // keeps the normal case unchanged: label-less events (undefined → null)
        // still match the existing label-less canonicals (#1613/#1648/#1643).
        eventLabel: event.eventLabel ?? null,
        date: {
          gte: new Date(eventDate.getTime() - windowMs),
          lte: new Date(eventDate.getTime() + windowMs),
          not: eventDate,
          notIn: otherListedDates(event, ctx),
        },
        parentEventId: null,
        isSeriesParent: false,
        // Backfill mode sees every candidate, cancelled and archive-backed ones
        // included, so it throws rather than creating a second run N beside one.
        ...(ctx.createOnly
          ? {}
          : {
              status: { not: "CANCELLED" as const },
              // Design 6.5: never move an event whose only backing is an archive
              // source. Its date is curated history; a live row near it must not
              // shift it. Events with no RawEvent at all keep the old behaviour.
              NOT: { AND: [{ rawEvents: { some: {} } }, { rawEvents: { every: { source: { archiveOnly: true } } } }] },
            }),
      },
      orderBy: { updatedAt: "desc" },
      select: EVENT_CACHE_SELECT,
    });
    // The trust gate decides whether an ordinary scrape may move the event;
    // in backfill mode any candidate is a match (and a create-only violation).
    if (correction && (ctx.createOnly || ctx.trustLevel >= correction.trustLevel)) {
      console.info(
        `[merge.date-correction] kennelId=${kennelId} sourceUrl=${event.sourceUrl} ` +
          `runNumber=${event.runNumber} ` +
          `oldDate=${correction.date.toISOString()} newDate=${eventDate.toISOString()} ` +
          `eventId=${correction.id}`,
      );
      existingEvent = correction;
      path = "date-correction";
      crossWindow = true;
    }
  }

  return { existing: existingEvent, path, crossWindow, sameDayEvents, kennelData, linkOnly };
}

/**
 * The page URLs earlier scrapes put on an event, split into this source's and
 * other sources'. Rows from the current batch aren't linked to their event
 * until the post-loop flush, so they don't show up here.
 */
async function loadSourceUrls(
  eventId: string,
  sourceId: string,
): Promise<{ ownUrls: Set<string>; otherUrls: Set<string> }> {
  const rows = await prisma.$queryRaw<Array<{ sourceId: string; url: string | null }>>`
    SELECT DISTINCT "sourceId", "rawData"->>'sourceUrl' AS url
    FROM "RawEvent"
    WHERE "eventId" = ${eventId}`;
  const ownUrls = new Set<string>();
  const otherUrls = new Set<string>();
  for (const row of rows) {
    if (row.url) (row.sourceId === sourceId ? ownUrls : otherUrls).add(row.url);
  }
  return { ownUrls, otherUrls };
}

/**
 * Detect a source republishing its post for this event at a new URL (OFH3
 * #404: the post moved, the old URL 404'd, and the dead link stayed the
 * event's main link). Returns the URL the post moved from: the event's
 * `sourceUrl`, or an EventLink this source wrote. `null` means no move, so the
 * new URL is queued as an EventLink. All of these must hold, so a URL never
 * flips back and forth between scrapes:
 * - the new URL is on exactly one row of this batch, so it is the run's own
 *   page, not a fixed base URL or a hareline/list page shared by several rows;
 * - this source never emitted the new URL for this event before, so it is not
 *   a second post or an adapter alternating upcoming/past/detail URLs;
 * - this source emitted the old URL for this event before, no other source
 *   did, and no row of this batch carries it any more.
 */
async function detectSourceUrlMove(
  existingEvent: EventRow,
  event: RawEventData,
  ctx: MergeContext,
): Promise<string | null> {
  const incoming = event.sourceUrl;
  const stored = existingEvent.sourceUrl;
  if (!incoming || !stored || incoming === stored) return null;
  const batchCounts = ctx.eventBatch.sourceUrlCounts;
  if (batchCounts.get(incoming) !== 1) return null;

  const { ownUrls, otherUrls } = await loadSourceUrls(existingEvent.id, ctx.sourceId);
  if (ownUrls.has(incoming)) return null;

  const retired = (url: string) => ownUrls.has(url) && !otherUrls.has(url) && !batchCounts.has(url);
  if (retired(stored)) return stored;

  const retiredLinkUrls = [...ownUrls].filter(retired);
  if (retiredLinkUrls.length === 0) return null;
  const link = await prisma.eventLink.findFirst({
    where: { eventId: existingEvent.id, sourceId: ctx.sourceId, url: { in: retiredLinkUrls } },
    orderBy: { createdAt: "asc" },
    select: { url: true },
  });
  return link?.url ?? null;
}

/**
 * Point this source's EventLink at the post's new URL. If a link for the new
 * URL already exists (another source's, or an external link), the old one is
 * removed instead, since the event can hold only one link per URL.
 */
async function repointSourceLink(eventId: string, sourceId: string, fromUrl: string, toUrl: string): Promise<void> {
  const where = { eventId, sourceId, url: fromUrl };
  try {
    await prisma.eventLink.updateMany({ where, data: { url: toUrl, label: getLabelForUrl(toUrl) } });
  } catch (err) {
    // Gate on the code alone: `meta.target`'s shape drifts by engine (#1699), and
    // an update that only changes `url` can only hit @@unique([eventId, url]).
    if (!isUniqueConstraintViolation(err)) throw err;
    await prisma.eventLink.deleteMany({ where });
  }
}

/**
 * Create or update the canonical Event record and link the RawEvent to it.
 * Returns the canonical event ID.
 */
async function upsertCanonicalEvent(
  event: RawEventData,
  kennelId: string,
  rawEventId: string,
  ctx: MergeContext,
): Promise<string> {
  const eventDate = parseUtcNoonDate(event.date);
  const match = await findCanonicalMatch(event, kennelId, eventDate, ctx);
  const { sameDayEvents, kennelData } = match;
  const existingEvent = match.existing;
  if (match.linkOnly && existingEvent) {
    // Not recorded as this batch's match: the event still belongs to the other entry.
    queueSourceLink(existingEvent, event, ctx);
    ctx.eventBatch.processedRawEvents.set(rawEventId, existingEvent.id);
    ctx.result.updated++;
    return existingEvent.id;
  }
  const crossWindowMatch = match.crossWindow;
  const crossWindowOldDate: Date | null = crossWindowMatch && existingEvent ? existingEvent.date : null;
  if (crossWindowMatch && existingEvent) sameDayEvents.push(existingEvent);
  const batchKey = `${kennelId}:${eventDate.toISOString()}`;

  const region = kennelData.region;

  const timezone = regionTimezone(region);

  let targetEventId: string;

  if (existingEvent) {
    targetEventId = existingEvent.id;

    // Decided before the trust branch: the post's own URL replaces its dead
    // one whichever branch runs, so a lower-trust blog moving its post still
    // fixes the event's link (#3486).
    const movedFrom = await detectSourceUrlMove(existingEvent, event, ctx);
    const replacesSourceUrl = movedFrom != null && movedFrom === existingEvent.sourceUrl;

    // Auto-restore: if any source actively returns this event, it's not stale.
    const shouldRestore = shouldAutoRestore(existingEvent, event);
    const fillsOnly = ctx.trustLevel < existingEvent.trustLevel
      || await isScheduleRowOverPostedRun(event, existingEvent, ctx);
    if (shouldRestore && fillsOnly) {
      // A row that only fills can't update fields, but can still restore status
      await prisma.event.update({
        where: { id: existingEvent.id },
        data: { status: "CONFIRMED" },
      });
      // Mirror DB into the in-memory row so recomputeCanonical's status-aware
      // pool sees the live state (existingEvent aliases a sameDayEvents entry).
      existingEvent.status = "CONFIRMED";
    }

    // endDate canonical-description fallback (PR H.7 → PR #1741):
    // when neither the existing canonical NOR the incoming raw carries
    // endDate but the CANONICAL Event.description carries the venue-
    // weekend pattern (Oregon HHH Spring Campout case — canonical was
    // enriched by an earlier scrape with a richer description than the
    // latest raw emits), infer endDate from the canonical text.
    //
    // Computed ONCE here so both the higher-trust full-update branch and
    // the lower-trust enrich branch can apply it consistently. Codex P1
    // + Gemini high reviews on PR #1741 caught that placing the fallback
    // only in the else branch silently skipped it on same-source
    // re-scrapes (which run the if branch).
    //
    // `existingEvent.date` may not be a Date instance under some test
    // mocks — guard with `instanceof` and fall back to the incoming
    // event.date string. Gemini robustness note.
    //
    // A series child never stores an end date: the parent carries the range, and
    // the child's text describes the whole weekend, so a guess from it is wrong.
    // Check the stored row: a source that knows no series updates these rows too.
    // `seriesParent` wins, since that raw is about to become the parent.
    const isSeriesChild = existingEvent.parentEventId != null && !event.seriesParent;
    const rawEndDate = isSeriesChild ? null : event.endDate;
    let canonicalFallbackEndDate: string | null = null;
    if (
      !isSeriesChild &&
      existingEvent.endDate == null &&
      event.endDate === undefined &&
      existingEvent.description
    ) {
      const dateStr = existingEvent.date instanceof Date
        ? existingEvent.date.toISOString().slice(0, 10)
        : event.date;
      canonicalFallbackEndDate = detectVenueWeekendEndDate(
        existingEvent.description,
        existingEvent.title ?? event.title ?? "",
        dateStr,
      );
    }

    // Update only if our source trust level >= existing; lower-trust
    // sources, and a repeating calendar entry with nothing about this run (#3782),
    // get the null-field enrichment path in the else branch.
    if (!fillsOnly) {
      if (await losesNamedVenue(event, existingEvent, ctx)) {
        // A bare name keeps its row's own pin and map link: they are for the same place.
        event = isOpenVenue(event.location) ? withoutVenue(event) : { ...event, location: existingEvent.locationName ?? undefined };
      }
      // A changed venue drops the cached pin like `dropCachedCoords`: geocode the
      // new venue, and clear the old pin + city if the new one doesn't resolve.
      const venueChanged = venueTextChanged(event, existingEvent);
      const coords = await resolveCoords(event, venueChanged ? undefined : {
        latitude: existingEvent.latitude,
        longitude: existingEvent.longitude,
        locationAddress: existingEvent.locationAddress,
      }, ctx, kennelData, resolveRegionBias(event, kennelData.country));

      const locName = coords.normalizedLocation ?? sanitizeLocation(event.location);
      // WS6 (#1516): adapters signal "this row lost its venue" via
      // `event.location === null`. Used below to clear city + locationAddress
      // + coords so a row whose venue was scrubbed doesn't keep stale data.
      const isExplicitLocationClear = event.location === null;
      // The stored pin no longer fits this event: the map URL changed, the
      // adapter flagged the cache stale (#957), the venue changed, or it was
      // cleared (WS6 #1516). If no new coords resolve, pin and city both go.
      const stalePin =
        (event.locationUrl !== undefined && (event.locationUrl ?? null) !== (existingEvent.locationAddress ?? null)) ||
        event.dropCachedCoords ||
        venueChanged ||
        isExplicitLocationClear;

      // Reverse-geocode city when we have new coords and locationCity isn't already set.
      // Canonical-location sources (HARRIER_CENTRAL) skip the reverse-geocode entirely on
      // CREATE — but on UPDATE we leave locationCity alone, never clearing it. If a non-HC
      // source previously populated city for this canonical event (cross-source merge),
      // we must not wipe it. The CREATE branch handles fresh HC-only events correctly.
      let locationCity: string | null | undefined;
      if (shouldSkipReverseGeocode(ctx.sourceType)) {
        // No-op: preserve existingEvent.locationCity
      } else if (coords.latitude != null && coords.longitude != null) {
        const coordsChanged =
          coords.latitude !== existingEvent.latitude || coords.longitude !== existingEvent.longitude;
        if (coordsChanged || !existingEvent.locationCity) {
          const rawCity = await reverseGeocode(coords.latitude, coords.longitude, ctx.geocodeCache);
          locationCity = suppressRedundantCity(locName, rawCity);
        }
      } else if (stalePin) {
        // Coords cleared — also clear city so we don't display a stale Tokyo
        // "Chiyoda" against a now-uncoordinated event.
        locationCity = null;
      }

      // locationStreet is independent of locationName (#1579). Tri-state:
      // - adapter emitted a value → persist (or clear if null)
      // - adapter omitted street but emitted a new location → clear stale street
      // - adapter omitted both → preserve existing
      const explicitStreet = event.locationStreet !== undefined;
      const explicitLocation = event.location !== undefined;
      let locationStreetUpdate: { locationStreet?: string | null } = {};
      if (explicitStreet) {
        locationStreetUpdate = { locationStreet: event.locationStreet ?? null };
      } else if (explicitLocation) {
        locationStreetUpdate = { locationStreet: null };
      }

      // #2395 — endTime can arrive from a different source than the effective
      // startTime (incoming start, or the preserved existing start). A bogus
      // inverted end ("1:30 PM – 9:00 AM") is bad source data, so treat it as
      // no-signal: skip the write entirely (below) so it neither stores the bad
      // value NOR clears an existing valid endTime. A genuine clear (incoming
      // `null`, which is not "implausible") still flows through.
      const effectiveStartTime = event.startTime !== undefined ? event.startTime : existingEvent.startTime;
      const skipInvertedEndTime = isImplausibleEndTime(effectiveStartTime, event.endTime, event);
      // #4312 SWH3 — the stored end came with an earlier start ("8:00 – 9:00"): a row that moves the
      // start to 12:30 and names no end leaves it before the start.
      const staleEndTime = !existingEvent.endDate && isImplausibleEndTime(effectiveStartTime, existingEvent.endTime);
      // dateUtc must follow the start time this update leaves on the event.
      // A raw with no startTime keeps the existing one (below), so composing
      // from the raw alone reset dateUtc to UTC noon while startTime kept its
      // value: 215 prod events showed 8 AM-ish times (2026-11-20). An explicit
      // null clears the time, and noon is then right.
      const updateDateUtc = composeUtcStart(eventDate, effectiveStartTime, timezone) ?? eventDate;

      const titleMoved = await hasMovedTitle(event, existingEvent, kennelData, ctx);
      const updated = await prisma.event.update({
        where: { id: existingEvent.id },
        data: {
          ...(shouldRestore ? { status: "CONFIRMED" as const } : {}),
          // Tri-state: undefined = preserve existing, null = explicit clear
          // (e.g. HC eventNumber=0 socials), number = overwrite (#892).
          ...(event.runNumber !== undefined
            ? { runNumber: event.runNumber }
            : {}),
          title: resolveUpdatedTitle(
            event.title,
            titleMoved ? null : existingEvent.title,
            kennelData,
            // The default that replaces a moved title names the run number the event keeps.
            titleMoved && event.runNumber === undefined ? existingEvent.runNumber : event.runNumber,
            event.kennelTags[0],
          ),
          // Preserve existing fields when source doesn't provide them (undefined)
          ...(event.description !== undefined
            ? { description: event.description ?? null }
            : {}),
          ...(event.eventLabel === undefined
            ? {}
            : { eventLabel: event.eventLabel ?? null }),
          ...(event.hares !== undefined
            ? { haresText: sanitizeHares(event.hares) }
            : {}),
          ...(event.location !== undefined
            ? {
                locationName: locName,
              }
            : {}),
          ...locationStreetUpdate,
          // Map URL: write when adapter supplies one; clear when adapter sends
          // an explicit `location: null` and no replacement URL (WS6 / #1516
          // Codex round 3 — without this, an event whose venue was scrubbed
          // could still keep the prior `locationAddress` so the UI links to
          // the stale map pin).
          ...(event.locationUrl !== undefined
            ? { locationAddress: sanitizeLocationUrl(event.locationUrl) }
            : isExplicitLocationClear
              ? { locationAddress: null }
              : {}),
          ...(event.startTime !== undefined
            ? { startTime: event.startTime ?? null }
            : {}),
          ...(event.endTime !== undefined && !skipInvertedEndTime
            ? { endTime: event.endTime ?? null }
            : {}),
          ...((event.endTime === undefined || skipInvertedEndTime) && staleEndTime ? { endTime: null } : {}),
          ...(event.cost !== undefined
            ? { cost: event.cost ?? null }
            : {}),
          ...(event.trailLengthText === undefined
            ? {}
            : { trailLengthText: event.trailLengthText ?? null }),
          ...(event.trailLengthMinMiles === undefined
            ? {}
            : { trailLengthMinMiles: event.trailLengthMinMiles ?? null }),
          ...(event.trailLengthMaxMiles === undefined
            ? {}
            : { trailLengthMaxMiles: event.trailLengthMaxMiles ?? null }),
          ...(event.difficulty === undefined
            ? {}
            : { difficulty: event.difficulty ?? null }),
          ...(event.trailType === undefined
            ? {}
            : { trailType: event.trailType ?? null }),
          ...(event.dogFriendly === undefined
            ? {}
            : { dogFriendly: event.dogFriendly ?? null }),
          ...(event.prelube === undefined
            ? {}
            : { prelube: event.prelube ?? null }),
          ...(event.onAfter === undefined
            ? {}
            : { onAfter: event.onAfter ?? null }),
          // endDate (#1560): multi-day series parents + standalone date-range
          // events. Tri-state: undefined preserve, string overwrite, "" / null
          // clear (single-day). String parses through parseUtcNoonDate so it
          // lands at UTC noon like `date` (DST-safe per CLAUDE.md Appendix F.4).
          // When the raw is silent (`undefined`) but the canonical-description
          // fallback inferred a date (PR H.7 — Oregon HHH same-source rescrape),
          // promote that here so the IF branch doesn't leave endDate stale.
          ...resolveEndDateUpdate(rawEndDate, canonicalFallbackEndDate),
          // Cross-window fuzzy match (#990) physically moves the row from
          // its old `date` bucket to the incoming source's date, so display
          // paths that compose `date + startTime + timezone` render the
          // correct day. Old bucket is recanonicalized below the
          // recomputeCanonical for the new bucket. Same-day matches: `date`
          // unchanged, dateUtc/timezone refresh as before.
          ...(crossWindowMatch ? { date: eventDate } : {}),
          dateUtc: updateDateUtc,
          timezone,
          // Preserve first source's URL; subsequent sources get EventLinks.
          // A moved post replaces its own dead URL (#3486).
          sourceUrl: replacesSourceUrl ? event.sourceUrl : (existingEvent.sourceUrl ?? event.sourceUrl),
          trustLevel: ctx.trustLevel,
          // Write coords if resolved; clear them if the stored pin is stale (see stalePin).
          ...(coords.latitude != null && coords.longitude != null
            ? { latitude: coords.latitude, longitude: coords.longitude }
            : stalePin
              ? { latitude: null, longitude: null }
              : {}),
          // Reverse-geocoded city (only set when computed above)
          ...(locationCity !== undefined ? { locationCity } : {}),
        },
      });
      // Splice the fresh row into sameDayEvents so recomputeCanonical scores
      // post-update completeness, not pre-update (real regression path:
      // equal-trust sibling was winning on stale numbers before the update
      // added fields that would flip the pick).
      const idx = sameDayEvents.findIndex(e => e.id === existingEvent.id);
      if (idx !== -1) sameDayEvents[idx] = updated;

      if (crossWindowMatch) {
        // Cross-window UPDATE moved `date` in DB, shifting the row's bucket
        // in the cache. Invalidate so the next event refetches; surgical
        // patching of a moved-date row is bug-prone.
        invalidateKennelEventCache(kennelId, ctx);
      } else {
        // Non-cross-window UPDATE: the row's `date` is unchanged but other
        // fields the matcher reads (runNumber, startTime, sourceUrl,
        // trustLevel, title, etc.) may have moved. Patch the shared caches
        // in place so a later event in the same batch matching against
        // this canonical row sees post-update values, not stale ones —
        // skipping this leaks the same "stale match → spurious create"
        // regression a fresh DB findMany would have avoided pre-#1287.
        patchSharedEventCaches(kennelId, updated, ctx);
      }
    }

    // Lower-trust enrichment: fill NULL fields without overwriting non-null
    // data set by the higher-trust primary source. Sanitizers that return
    // null (e.g. placeholder "TBD" values) are excluded from the payload so
    // we don't write null over null and trigger a redundant DB round-trip.
    // The only dateUtc write here is the recompose when this branch fills a
    // missing startTime (#1654, below); the event keeps its date.
    else {
      const venue = sanitizeLocation(event.location);
      const maySettle = ctx.trustLevel < existingEvent.trustLevel && ctx.sourceType !== "STATIC_SCHEDULE" && !!venue;
      // A settled venue replaces one that is still open, name, pin and city together.
      const settlesVenue = maySettle && isOpenVenue(existingEvent.locationName) && !isOpenVenue(event.location);
      // The full address replaces the bare name of the same place, whose pin and city stay. A city it
      // doesn't mention means another place of that name.
      const storedCity = addrKey(existingEvent.locationCity?.split(",")[0]);
      const spellsOutVenue = maySettle && !existingEvent.locationStreet
        && isFullerAddress(venue, existingEvent.locationName)
        && (!storedCity || ` ${addrKey(venue)} `.includes(` ${storedCity} `));
      let storedVenue: typeof existingEvent | typeof NO_VENUE = existingEvent;
      if (settlesVenue) storedVenue = NO_VENUE;
      else if (spellsOutVenue) storedVenue = { ...existingEvent, locationName: null };
      const enrichData: Record<string, unknown> = settlesVenue ? { ...NO_VENUE } : {};
      if (!existingEvent.description && event.description) {
        enrichData.description = event.description;
      }
      // #1624 — eventLabel enriches like other nullable display fields. A
      // higher-trust primary (e.g. Google Calendar) frequently lacks the
      // shared-sheet sub-event badge that the GSheets adapter surfaces;
      // without this backfill the badge would never render even though the
      // signal exists on a secondary source. Only fills when canonical is
      // empty — lower-trust sources cannot overwrite an existing label.
      if (!existingEvent.eventLabel && event.eventLabel) {
        enrichData.eventLabel = event.eventLabel;
      }
      // #2130 — backfill the run number from a lower-trust secondary when the
      // higher-trust primary created the canonical without one. The WA Hash
      // Google Calendar lists future PSH3 events as "#? (TBD)" placeholders
      // (no run number), while the hareline sheet already carries the real #.
      // Fill-only; never overwrites an existing run number.
      if (existingEvent.runNumber == null && event.runNumber != null) {
        enrichData.runNumber = event.runNumber;
      }
      // #2130 / #2145 — backfill the title when the canonical holds only a
      // generic default/placeholder and this source carries a real run name
      // (the sheet's Theme / Headline column). Gated via isReplaceableDefaultTitle
      // so a real, human-authored primary title is never clobbered. A
      // run-number-only title ("Agnews Run #1528") counts as generic too, but
      // only a real name replaces it (#3130).
      const titleIsGeneric = isReplaceableDefaultTitle(existingEvent.title, kennelData)
        || (isRunMarkerOnlyTitle(existingEvent.title, kennelData) && !isRunMarkerOnlyTitle(event.title, kennelData));
      if (event.title && titleIsGeneric) {
        const newTitle = resolveUpdatedTitle(
          event.title,
          existingEvent.title,
          kennelData,
          // Enrichment never overwrites an existing run number, so the title must match it.
          existingEvent.runNumber ?? event.runNumber,
          event.kennelTags[0],
        );
        if (newTitle !== existingEvent.title) enrichData.title = newTitle;
      }
      if (!existingEvent.haresText && event.hares) {
        const sanitized = sanitizeHares(event.hares);
        if (sanitized) enrichData.haresText = sanitized;
      }
      if (!storedVenue.locationName && event.location) {
        const sanitized = sanitizeLocation(event.location);
        if (sanitized) enrichData.locationName = sanitized;
      }
      // #1579 — locationStreet enriches independently (sources like OKissMe
      // split venue from street across separate columns; an address-only
      // secondary source must be able to backfill the street).
      if (!storedVenue.locationStreet && event.locationStreet) {
        enrichData.locationStreet = event.locationStreet;
      }
      // Coords + map URL enrich like locationName: a lower-trust source can carry
      // the venue's pin when the higher-trust primary created the event with none.
      // Fill-only — never overwrite an existing (higher-trust) coord. #1917 Codex
      // review caught the asymmetry where the website source had to out-trust the
      // sheet purely to dodge this gap; this lets enrichment carry the coords.
      //
      // Venue-compatibility gate (#1919 Codex review): only attach this source's
      // coords/map URL when they won't contradict an EXISTING higher-trust venue
      // name. Safe when the canonical has no venue yet (we're filling it from this
      // same source just above, so name + pin agree by construction) OR when this
      // source's venue matches the stored name. Otherwise a fuzzy/stale lower-trust
      // match could pin a *different* venue's coords under a higher-trust venue
      // name — a silent map/name mismatch. Strict equality is intentionally
      // conservative: on any doubt we skip rather than risk a wrong pin.
      // A street-only row is pinned on its street, so that street must not
      // contradict the (higher-trust) street that stays stored.
      const streetConflict =
        !event.location &&
        !!event.locationStreet &&
        storedVenue.locationStreet != null &&
        addrKey(event.locationStreet) !== addrKey(storedVenue.locationStreet);
      const venueCompatible =
        !streetConflict &&
        (storedVenue.locationName == null ||
          (event.location != null && sanitizeLocation(event.location) === storedVenue.locationName));
      // Only resolve when the canonical lacks coords AND this source carries a
      // coord signal (direct lat/lng, a maps URL, or a venue to geocode) — skip
      // the otherwise no-op async call. `existingCoords` is omitted: the null
      // guard means there's nothing cached to preserve.
      const eventHasCoordSignal =
        event.latitude != null || event.longitude != null || !!event.locationUrl || hasGeocodableVenue(event);
      if (venueCompatible && storedVenue.latitude == null && storedVenue.longitude == null && eventHasCoordSignal) {
        const coords = await resolveCoords(
          event,
          undefined,
          ctx,
          kennelData,
          resolveRegionBias(event, kennelData.country),
        );
        if (coords.latitude != null && coords.longitude != null) {
          enrichData.latitude = coords.latitude;
          enrichData.longitude = coords.longitude;
          // Reverse-geocode the city to match the full-update path: skip for
          // canonical-location source types, and only when not already set.
          if (!shouldSkipReverseGeocode(ctx.sourceType) && !storedVenue.locationCity) {
            const city = suppressRedundantCity(
              (enrichData.locationName as string | null | undefined) ?? storedVenue.locationName,
              await reverseGeocode(coords.latitude, coords.longitude, ctx.geocodeCache),
            );
            if (city) enrichData.locationCity = city;
          }
        }
      }
      // Map URL backfill — independent of coords (a source may carry a maps link
      // the canonical lacks even when coords don't resolve), but same venue gate:
      // the URL is effectively the pin too, so don't attach a mismatched one.
      if (venueCompatible && !storedVenue.locationAddress && event.locationUrl) {
        enrichData.locationAddress = sanitizeLocationUrl(event.locationUrl);
      }
      if (!existingEvent.startTime && event.startTime) {
        enrichData.startTime = event.startTime;
        // #1654: keep dateUtc in sync with the newly-enriched startTime.
        // When the higher-trust primary lacks a startTime, dateUtc is
        // initially set to noon-UTC (the eventDate fallback), and enriching
        // other fields leaves it there. But the moment we
        // backfill startTime, the noon-UTC anchor goes stale: the hareline
        // card formats `dateUtc` directly via formatTimeInZone (renders the
        // noon value), while the detail panel recomposes from startTime+tz
        // and renders the real time — producing the SeaMon Trail #556
        // card/detail mismatch (card 5:00 AM PDT vs. detail 5:30 PM PDT).
        // Recompose here so both render paths agree.
        // Compose on the event's own date: this branch never moves it, and a
        // fuzzy-window match leaves it a day or two from this raw's (#3084).
        const enrichedComposed = composeUtcStart(existingEvent.date ?? eventDate, event.startTime, timezone);
        if (enrichedComposed) {
          enrichData.dateUtc = enrichedComposed;
          // Always write timezone alongside dateUtc so the two stay in sync
          // (the upper full-update branch at ~L1434 does the same). If a
          // stale region->timezone mapping persisted on the canonical Event,
          // the recompose above anchored dateUtc to the *current*
          // regionTimezone(region) value, so leaving an out-of-date timezone
          // string would silently fork dateUtc and Event.timezone apart —
          // exactly the same data-layer divergence #1654 fixes.
          enrichData.timezone = timezone;
        }
      }
      // #1950 — endTime + cost enrich like every other nullable display field.
      // The lower-trust enrich branch had silently omitted these two (they are
      // the only enrichable fields the higher-trust full-update branch writes
      // — endTime ~L1562, cost ~L1565 — that weren't mirrored here), so a
      // lower-trust enrichment source's cost/end-time was dropped whenever a
      // higher-trust source co-covered the date without those fields (EWH3
      // #1521: Hash Rego $10 never surfaced because trust-9 WordPress owned the
      // canonical with no cost). Fill-only — a lower-trust source never clears;
      // the tri-state clear stays owned by the higher-trust branch. endTime is
      // a plain display string with no dateUtc coupling (only startTime anchors
      // dateUtc), so no recompose is needed.
      // #2395 / Codex review — screen the incoming endTime against the start that
      // will actually be persisted: the start enriched just above (when the
      // existing one was null), else the existing one. Using existingEvent.startTime
      // alone misses an inverted pair when THIS pass also backfills startTime
      // (e.g. a lower-trust source filling both 13:30 + 09:00).
      const enrichEffectiveStart = (enrichData.startTime as string | undefined) ?? existingEvent.startTime;
      if (!existingEvent.endTime && event.endTime && !isImplausibleEndTime(enrichEffectiveStart, event.endTime, event)) {
        enrichData.endTime = event.endTime;
      }
      if (!existingEvent.cost && event.cost) {
        enrichData.cost = event.cost;
      }
      // #890 — fill the trail-length bundle when the canonical event has
      // it unset, so a higher-trust primary that lacks these fields
      // doesn't drop a lower-trust source's parsed values on the floor.
      // The bundle is treated atomically: if the source provided text but
      // not numerics (or vice versa), we still backfill what we have so
      // partial data lands rather than nothing.
      if (existingEvent.trailLengthText == null && event.trailLengthText) {
        enrichData.trailLengthText = event.trailLengthText;
      }
      if (existingEvent.trailLengthMinMiles == null && event.trailLengthMinMiles != null) {
        enrichData.trailLengthMinMiles = event.trailLengthMinMiles;
      }
      if (existingEvent.trailLengthMaxMiles == null && event.trailLengthMaxMiles != null) {
        enrichData.trailLengthMaxMiles = event.trailLengthMaxMiles;
      }
      if (existingEvent.difficulty == null && event.difficulty != null) {
        enrichData.difficulty = event.difficulty;
      }
      if (existingEvent.trailType == null && event.trailType != null) {
        enrichData.trailType = event.trailType;
      }
      if (existingEvent.dogFriendly == null && event.dogFriendly != null) {
        enrichData.dogFriendly = event.dogFriendly;
      }
      if (existingEvent.prelube == null && event.prelube != null) {
        enrichData.prelube = event.prelube;
      }
      if (existingEvent.onAfter == null && event.onAfter != null) {
        enrichData.onAfter = event.onAfter;
      }
      // endDate (#1560) — lower-trust source can promote a single-day canonical
      // to multi-day when the higher-trust source omitted the range entirely.
      if (existingEvent.endDate == null && rawEndDate) {
        enrichData.endDate = parseUtcNoonDate(rawEndDate);
      }
      // endDate fallback (PR H.7) — see `canonicalFallbackEndDate` computed
      // before the trust branch. Use the precomputed value so both branches
      // share the same source of truth (Codex/Gemini PR #1741 review).
      if (canonicalFallbackEndDate) {
        enrichData.endDate = parseUtcNoonDate(canonicalFallbackEndDate);
      }
      if (replacesSourceUrl) {
        enrichData.sourceUrl = event.sourceUrl;
      }
      if (Object.keys(enrichData).length > 0) {
        const enriched = await prisma.event.update({
          where: { id: existingEvent.id },
          data: enrichData,
        });
        const idx = sameDayEvents.findIndex(e => e.id === existingEvent.id);
        if (idx !== -1) sameDayEvents[idx] = enriched;
        // Mirror the fresh row into the shared per-batch caches (date unchanged
        // in the enrich branch — it never sets crossWindowMatch). Without this a
        // later same-batch row that re-matches this canonical would read the
        // stale pre-enrich row and re-fire the fill-gates, clobbering the value
        // just filled (#1950 Codex review — same patch the higher-trust branch
        // applies above via patchSharedEventCaches).
        patchSharedEventCaches(kennelId, enriched, ctx);
      }
    }

    // If this source provides a different sourceUrl, queue an EventLink for it.
    // Flushed with the rest of the batch via `eventLink.createMany` after the loop.
    // A moved post instead replaces the URL it moved from (#3486).
    if (movedFrom) {
      console.info(
        `[merge.source-url-move] eventId=${existingEvent.id} sourceId=${ctx.sourceId} ` +
          `${replacesSourceUrl ? "sourceUrl" : "link"} from=${movedFrom} to=${event.sourceUrl}`,
      );
      if (!replacesSourceUrl) await repointSourceLink(existingEvent.id, ctx.sourceId, movedFrom, event.sourceUrl!);
    } else {
      queueSourceLink(existingEvent, event, ctx);
    }

    // Queue the RawEvent link-to-Event write for the post-loop bulk flush
    // (avoids the per-event N+1 flagged in Sentry JAVASCRIPT-NEXTJS-3
    // after #1287 collapsed the read-side N+1s).
    ctx.eventBatch.processedRawEvents.set(rawEventId, existingEvent.id);

    ctx.result.updated++;
    if (shouldRestore) ctx.result.restored++;
  } else {
    // Create new canonical Event. Dual-write Event + primary EventKennel
    // atomically (#1023 step 2): Prisma's nested create — one round-trip, one implicit tx.
    const newEvent = await createEventWithKennel(
      prisma,
      await buildNewEventData(event, kennelId, eventDate, kennelData, ctx),
    );

    targetEventId = newEvent.id;
    sameDayEvents.push(newEvent); // keep finalCandidates consistent for recomputeCanonical
    // Mirror the new row into the per-batch caches so subsequent events for
    // the same kennel see it (#1287 — replaces the per-event findMany).
    rememberCreatedEvent(kennelId, newEvent, ctx);

    // Queue the RawEvent link-to-Event write for the post-loop bulk flush
    // (see line ~1467 — same N+1 batched together).
    ctx.eventBatch.processedRawEvents.set(rawEventId, newEvent.id);

    ctx.result.created++;
    ctx.result.createdEventIds.push(newEvent.id);
  }

  // #1023 step 3: write co-host EventKennel rows for any additional kennel
  // tags beyond the primary. No-op for single-tag events (every adapter
  // currently emits a 1-element array; multi-tag emission opts in via
  // step 4's `matchConfigPatterns` arrayification). Upsert is safe across
  // re-scrapes; we never delete co-host rows so a tag dropping from a
  // future scrape doesn't reverse a real co-host relationship.
  //
  // The `update: {}` no-op is intentional: if a kennel was previously the
  // primary on this event (isPrimary=true), a fresh scrape that lists it
  // as a co-host should NOT demote it. Demotion only happens via the admin
  // kennel-merge path in `app/admin/kennels/actions.ts`.
  if (event.kennelTags.length > 1) {
    const secondaryTags = [...new Set(event.kennelTags.slice(1))];
    const resolved = await resolveKennelTags(secondaryTags, ctx.sourceId);
    const coHostIds = new Set<string>();
    for (const r of resolved) {
      if (!r.matched || !r.kennelId || r.kennelId === kennelId) continue;
      // Design 6.5: a co-host row doesn't add a kennel as a secondary on a date
      // before that kennel's archive cutoff.
      if (isBeforeArchiveCutoff(r.kennelId, eventDate, ctx)) continue;
      coHostIds.add(r.kennelId);
    }
    await Promise.all(
      [...coHostIds].map((coHostId) =>
        prisma.eventKennel.upsert({
          where: { eventId_kennelId: { eventId: targetEventId, kennelId: coHostId } },
          create: { eventId: targetEventId, kennelId: coHostId, isPrimary: false },
          update: {},
        }),
      ),
    );
  }

  // Record this match in the per-batch tracker
  const matched = ctx.batchMatchedEvents.get(batchKey) ?? new Set<string>();
  matched.add(targetEventId);
  ctx.batchMatchedEvents.set(batchKey, matched);

  // Reconcile isCanonical across rows we already have in hand for this
  // (kennelId, date) slot. sameDayEvents was fetched at the top with all
  // fields; the CREATE branch pushes the just-inserted row. Update-path
  // field values may be slightly stale but trustLevel + createdAt (the
  // dominant sort keys) are immutable.
  await recomputeCanonical(sameDayEvents);

  // Cross-window match (#990) physically moved the row out of its original
  // bucket. If that bucket had siblings, the previous canonical pick is now
  // stale (the moved row may have been the canonical winner). Refetch the
  // abandoned bucket and recanonicalize. recomputeCanonical also promotes
  // any single non-canonical leftover row so it stays visible.
  if (crossWindowMatch && crossWindowOldDate && ctx.trustLevel >= (existingEvent?.trustLevel ?? 0)) {
    // Deterministic orderBy mirrors the same-day `findMany` at the top of
    // upsertCanonicalEvent — keeps `pickCanonicalEventIds`' input-order
    // tiebreaker stable across retries / parallel scrapes.
    const oldBucket = await prisma.event.findMany({
      where: { kennelId, date: crossWindowOldDate },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: EVENT_CACHE_SELECT,
    });
    await recomputeCanonical(oldBucket as never);
  }

  return targetEventId;
}

/** The row without its venue, so merge keeps the one stored. */
function withoutVenue(event: RawEventData): RawEventData {
  return {
    ...event,
    location: undefined, locationStreet: undefined, locationUrl: undefined,
    latitude: undefined, longitude: undefined, dropCachedCoords: undefined,
  };
}

/**
 * True when the row says its venue is still open, or gives only the name of the place, while the
 * event shows the venue or full address another source gives. Without this, each edit of the more
 * trusted "TBD" or "crystal lake" page would take the venue away again,
 * and the other source's unchanged row is skipped, so it would not come back.
 */
async function losesNamedVenue(event: RawEventData, existing: EventRow, ctx: MergeContext): Promise<boolean> {
  const venue = existing.locationName;
  if (!venue || isOpenVenue(venue)) return false;
  if (!isOpenVenue(event.location) && !isFullerAddress(venue, sanitizeLocation(event.location))) return false;
  const others = await currentRowsOfOtherSources(existing.id, ctx);
  return others.some((row) => sanitizeLocation(row.location) === venue);
}

/**
 * #3782 Fort Eustis: the calendar's repeating "FEH3 Trail" entry has the same trust as
 * the Meetup group, so each time its text changed it wrote its usual start time and
 * description over the run the kennel had posted there.
 *
 * True when `event` is an instance of a repeating Google Calendar entry with no run number
 * and no hares (a schedule projection, see `POSTED_RUN_RAW_SQL`), its source has the same
 * trust as the event, and another source's current row for that event is a posted run. Such
 * a row then only fills what is empty. A calendar that is the only source for the run keeps
 * updating it. The query runs only for detail-less instances over an equal-trust event.
 */
async function isScheduleRowOverPostedRun(
  event: RawEventData,
  existing: { id: string; trustLevel: number },
  ctx: MergeContext,
): Promise<boolean> {
  if (ctx.trustLevel !== existing.trustLevel || !event.recurringSeriesId || event.runNumber != null) return false;
  if (event.hares?.trim() && !isPlaceholder(event.hares)) return false;
  const posted = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT r.id
    FROM "RawEvent" r
    JOIN "Source" s ON s.id = r."sourceId"
    WHERE r."eventId" = ${existing.id}
      AND r."sourceId" <> ${ctx.sourceId}
      AND ${POSTED_RUN_RAW_SQL}
      AND ${CURRENT_RAW_SQL}
    LIMIT 1`;
  return posted.length > 0;
}

/**
 * One slot per RawEvent that emitted a `seriesId`, captured at the point of
 * canonical-Event resolution in `processRawEvents`. `eventId` is the target
 * canonical Event the raw resolved into. `isExplicitParent` is the
 * `RawEventData.seriesParent` flag — `true` on the SFH3-style umbrella raw
 * that adapters explicitly designate as the series parent (#1560). `endDate`
 * is the range that parent raw states.
 */
type SeriesMember = { eventId: string; isExplicitParent: boolean; endDate?: string | null };

/** Record that `event` resolved to `eventId` as a day of its series, if it has one. */
function addSeriesMember(seriesGroups: Map<string, SeriesMember[]>, event: RawEventData, eventId: string): void {
  if (!event.seriesId) return;
  const isExplicitParent = event.seriesParent === true;
  const group = seriesGroups.get(event.seriesId) ?? [];
  group.push({ eventId, isExplicitParent, endDate: isExplicitParent ? event.endDate : null });
  seriesGroups.set(event.seriesId, group);
}

/** Row shape returned from the series-link prefetch. */
type SeriesLinkRow = {
  id: string;
  status: EventStatus;
  adminCancelledAt: Date | null;
};

/**
 * Deduplicate `SeriesMember` entries by `eventId`. Two raws can resolve to
 * the same canonical Event (cross-source absorption); when that happens
 * keep the most-permissive explicit-parent signal — any `true` wins.
 */
function dedupeSeriesMembers(members: SeriesMember[]): SeriesMember[] {
  const byEventId = new Map<string, SeriesMember>();
  for (const m of members) {
    const prior = byEventId.get(m.eventId);
    byEventId.set(m.eventId, {
      eventId: m.eventId,
      isExplicitParent: (prior?.isExplicitParent ?? false) || m.isExplicitParent,
      endDate: prior?.endDate || m.endDate,
    });
  }
  return [...byEventId.values()];
}

/**
 * Pick the parent row for a series. Explicit-parent flag wins; among
 * multiple explicits the earliest (by the input sort order) wins. With no
 * explicit flag, fall back to `seriesEvents[0]` — the caller queries with
 * `orderBy: [{ date: "asc" }, { id: "asc" }]` for a deterministic
 * tiebreaker (Gemini review #1).
 */
function pickSeriesParentRow(
  unique: SeriesMember[],
  seriesEvents: SeriesLinkRow[],
): SeriesLinkRow {
  const explicitIds = new Set(unique.filter(m => m.isExplicitParent).map(m => m.eventId));
  return seriesEvents.find(e => explicitIds.has(e.id)) ?? seriesEvents[0];
}

/**
 * Write parent/child relationships in two batched updates. The child
 * updateMany clears `isSeriesParent` on every demoted row — an Event that
 * was a series parent in a prior scrape and is now being linked as a
 * child must lose the UI's tent-glyph / "+ N trails" treatment (Gemini
 * review #2). It clears `endDate` for the same reason: only the parent
 * carries the range.
 */
async function writeSeriesLinks(
  parentId: string,
  parentEndDate: string | null | undefined,
  childIds: string[],
): Promise<void> {
  await prisma.event.update({
    where: { id: parentId },
    data: { isSeriesParent: true, parentEventId: null },
  });
  // A child that becomes the parent again needs its range back, and an unchanged
  // raw never reaches the upsert. A stored range may come from a higher-trust source.
  if (parentEndDate) {
    await prisma.event.updateMany({
      where: { id: parentId, endDate: null },
      data: { endDate: parseUtcNoonDate(parentEndDate) },
    });
  }
  if (childIds.length > 0) {
    await prisma.event.updateMany({
      where: { id: { in: childIds } },
      data: { parentEventId: parentId, isSeriesParent: false, endDate: null },
    });
  }
}

/**
 * Cancellation cascade for a series parent. Idempotent. Admin-locked
 * parents (`adminCancelledAt != null`) are exempt from BOTH branches: an
 * admin explicitly cancelled the event and the lock survives source
 * re-emission (mirrors the auto-restore guard in upsertCanonicalEvent —
 * Codex P0 review).
 *
 * The `seriesEvents` argument was fetched BEFORE the link writes ran but
 * those writes only touched `isSeriesParent` / `parentEventId`. The
 * `status` field is still accurate (claude[bot] review).
 */
async function cascadeSeriesCancellation(
  parentRow: SeriesLinkRow,
  seriesEvents: SeriesLinkRow[],
): Promise<void> {
  if (parentRow.adminCancelledAt != null) return;
  const childStatuses = seriesEvents.filter(e => e.id !== parentRow.id).map(e => e.status);
  const allChildrenCancelled =
    childStatuses.length > 0 && childStatuses.every(s => s === "CANCELLED");
  if (allChildrenCancelled && parentRow.status === "CONFIRMED") {
    // Only cascade live → CANCELLED; leave TENTATIVE alone (a tentative
    // parent shouldn't be auto-cancelled by a sourced child cancellation
    // when an admin hasn't yet decided).
    await prisma.event.update({
      where: { id: parentRow.id },
      data: { status: "CANCELLED" },
    });
  } else if (!allChildrenCancelled && parentRow.status === "CANCELLED") {
    // At least one child is live → parent should not be CANCELLED.
    // Mirrors the auto-restore semantic used in upsertCanonicalEvent.
    await prisma.event.update({
      where: { id: parentRow.id },
      data: { status: "CONFIRMED" },
    });
  }
}

/**
 * Process one series group end-to-end: dedup members, fetch the canonical
 * rows, pick a parent, write the parent/child links, then run the
 * cancellation cascade. Helpers above keep `linkMultiDaySeries` itself
 * under Sonar's cognitive-complexity threshold.
 *
 * Group-of-one with an explicit parent: when a single RawEvent in this
 * group set `seriesParent: true` (SFH3-style umbrella with no in-window
 * sibling trails, MadisonH3-style standalone weekend campout) we still
 * promote that Event to `isSeriesParent: true` so the UI renders the
 * date-range parent card. The size-≥2 path stays for normal parent/child
 * linking. Without this, post-scrape prod state showed 0 series parents
 * despite 5 events carrying `endDate` (PR D validation finding).
 */
async function linkOneSeries(members: SeriesMember[]): Promise<void> {
  const unique = dedupeSeriesMembers(members);
  if (unique.length === 0) return;

  // Standalone umbrella (no children): promote the explicit parent in
  // place and skip the cancellation cascade (no children to cascade from).
  if (unique.length === 1) {
    const sole = unique[0];
    if (!sole.isExplicitParent) return;
    await writeSeriesLinks(sole.eventId, sole.endDate, []);
    return;
  }

  const rows = await prisma.event.findMany({
    where: { id: { in: unique.map(m => m.eventId) } },
    // Compound order: dates can tie when an umbrella + a same-day child
    // both fall on the same day (SFH3 Bay 2 Blackout). `id` is
    // `@id @default(cuid())` which is monotonic, so it's a stable
    // secondary key that prevents row-order luck from picking different
    // parents across scrapes (Gemini review #1).
    orderBy: [{ date: "asc" }, { id: "asc" }],
    // adminCancelledAt selected so the cascade honors the admin lock.
    select: { id: true, status: true, adminCancelledAt: true },
  });

  // An admin who cancels one event of a series cancels only that one. So its
  // umbrella takes no days, since a day is listed only through its parent's card,
  // and its cancelled days don't count towards cancelling the live ones below.
  const adminCancelled = new Set(
    rows.filter(e => e.status === "CANCELLED" && e.adminCancelledAt != null).map(e => e.id),
  );
  if (unique.some(m => m.isExplicitParent && adminCancelled.has(m.eventId))) return;
  const seriesEvents = rows.filter(e => !adminCancelled.has(e.id));
  if (seriesEvents.length < 2) return;

  const parentRow = pickSeriesParentRow(unique, seriesEvents);
  const childIds = seriesEvents.filter(e => e.id !== parentRow.id).map(e => e.id);
  const parentEndDate = unique.find(m => m.eventId === parentRow.id)?.endDate;
  await writeSeriesLinks(parentRow.id, parentEndDate, childIds);
  await cascadeSeriesCancellation(parentRow, seriesEvents);
}

/**
 * Link multi-day series via parentEventId.
 *
 * Parent selection rules (in order, #1560):
 *   1. If any raw in the group set `seriesParent: true` (SFH3 umbrella),
 *      that raw's canonical Event becomes the parent — regardless of date
 *      ordering. The umbrella's rich description + endDate need to live
 *      on the parent, not a child.
 *   2. Otherwise, earliest by date wins (Hash Rego fallback — no umbrella
 *      concept, just per-day rows tied by event slug).
 *
 * After linking, cascade-cancel the parent if EVERY non-cancelled child is
 * CANCELLED — an empty weekend is not a real weekend. Idempotent.
 */
async function linkMultiDaySeries(
  seriesGroups: Map<string, SeriesMember[]>,
): Promise<void> {
  for (const [, members] of seriesGroups) {
    try {
      await linkOneSeries(members);
    } catch (err) {
      console.error(`Series linking error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** Fix the event title using the kennel's display name (not the raw adapter tag). */
function applyKennelTitle(event: RawEventData, kennelData: KennelCacheEntry): void {
  const sanitized = sanitizeTitle(event.title);
  if (!sanitized) {
    const displayName = friendlyKennelName(kennelData.shortName, kennelData.fullName) || event.kennelTags[0];
    event.title = event.runNumber
      ? `${displayName} Trail #${event.runNumber}`
      : `${displayName} Trail`;
  } else {
    event.title = rewriteStaleDefaultTitle(sanitized, kennelData.kennelCode, kennelData.shortName, kennelData.fullName, kennelData.aliases);
  }
}

/**
 * Process a single new raw event: create RawEvent, resolve kennel, upsert canonical Event,
 * create EventLinks. Returns the canonical event ID or null if unresolvable.
 */
async function processNewRawEvent(
  event: RawEventData,
  fingerprint: string,
  sourceId: string,
  ctx: MergeContext,
): Promise<string | null> {
  // `sanitizeRawFields` already ran upstream in `processRawEvents` (before
  // `precomputeFingerprints`) so the inferred values flow into the
  // fingerprint. Re-calling here would be a no-op.

  // Validate the event has at least one meaningful display field before processing.
  // kennelTag counts because we'll generate a default title from it after kennel resolution.
  const hasDisplayData = event.title || event.location || event.hares || event.runNumber || event.kennelTags[0];
  if (!hasDisplayData) {
    ctx.result.eventErrors++;
    if (ctx.result.eventErrorMessages.length < 50) {
      ctx.result.eventErrorMessages.push(
        `${event.date}/${event.kennelTags[0]}: Skipping empty event (no title, location, hares, or run number)`,
      );
    }
    return null;
  }

  // Race-window guard for #1286 + #1464 + #1699: concurrent QStash workers can
  // both miss the per-batch dedup prefetch; the @@unique constraint makes the
  // loser raise P2002 and we route via the duplicate-fingerprint path.
  //
  // Target-shape-agnostic (#1699): we gate on the stable err.code === "P2002"
  // (Prisma's documented contract for unique-constraint violations) but do NOT
  // try to parse `meta.target` to confirm the constraint columns. That parser
  // is what previously failed under engine drift and silently rethrew known
  // races. If the lookup-by-fingerprint finds a row, it was our race; if not,
  // the P2002 was on a different unique constraint and must surface.
  //
  // Crucially we do NOT widen this to "any error from create()" — a connection
  // reset or timeout could find a stale row from a previous successful insert
  // and would otherwise be masked as a clean duplicate-skip, hiding real
  // write-path outages (Codex review on #1699).
  let rawEvent: { id: string };
  try {
    rawEvent = await prisma.rawEvent.create({
      data: {
        sourceId,
        rawData: event as unknown as Prisma.InputJsonValue,
        fingerprint,
        processed: false,
      },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") {
      throw err;
    }
    const winner = await prisma.rawEvent.findUnique({
      where: { sourceId_fingerprint: { sourceId, fingerprint } },
      select: RAW_EVENT_DEDUP_SELECT,
    });
    if (!winner) throw err;

    ctx.existingByFingerprint.set(fingerprint, winner);
    const dupId = await handleDuplicateFingerprint(event, fingerprint, ctx);
    // Trace the race-window branch we took so production surprises are
    // visible in Vercel logs (#1464 follow-up — operators previously had
    // no signal once the catch was entered). Info level: a handled race
    // is normal at concurrent-worker scale, not an operational problem.
    // Log the original error's code + target shape so future drift is visible
    // (#1699 — the pre-shape-agnostic guard silently rethrew unrecognized P2002s).
    let branch: "adopt-orphan" | "skip" | "use-existing-event";
    if (dupId === false) branch = "adopt-orphan";
    else if (dupId === null) branch = "skip";
    else branch = "use-existing-event";
    // Log the `meta.target` shape so future engine drift is observable —
    // even though we no longer parse it, knowing what variants are in the
    // wild is what would let us tighten this back up if needed.
    const errTarget = JSON.stringify(err.meta?.target ?? null);
    console.log(
      `[merge] race-window resolved sourceId=${sourceId} fingerprint=${fingerprint} ` +
        `winner.processed=${winner.processed} winner.eventId=${winner.eventId ?? "null"} ` +
        `branch=${branch} errTarget=${errTarget}`,
    );
    if (dupId === false) {
      // Orphan-reprocess signal: the racing worker's row is unprocessed
      // and unlinked. Pre-#1286 the caller would have created its own
      // RawEvent and a fresh canonical Event (leaving the orphan as a
      // tombstone); the unique constraint blocks that, so we ADOPT the
      // orphan instead — fall through with `rawEvent = winner` and run
      // the rest of `processNewRawEvent` against winner.id. Without this,
      // a worker that crashed mid-processing would leave a permanently-
      // dropped event for that fingerprint.
      rawEvent = winner;
    } else {
      if (!dupId) return null;
      queueEventLinks(dupId, event.externalLinks, ctx);
      return dupId;
    }
  }

  return mergeStoredRow(event, fingerprint, rawEvent.id, ctx);
}

/** Merge a row whose RawEvent is stored into its canonical Event. Returns the Event's id, or null if blocked. */
async function mergeStoredRow(
  event: RawEventData,
  fingerprint: string,
  rawEventId: string,
  ctx: MergeContext,
): Promise<string | null> {
  const kennelId = await resolveAndGuardKennel(event, ctx);
  if (!kennelId) return null;

  // Fix the event title using the kennel's display name (not the raw adapter tag).
  // Must happen AFTER kennel resolution so we have access to shortName/fullName.
  applyKennelTitle(event, await resolveKennelData(kennelId, ctx));

  const targetEventId = await upsertCanonicalEvent(event, kennelId, rawEventId, ctx);
  // Mirror DB state into the dedup map *immediately* after upsertCanonicalEvent
  // marks the RawEvent processed. If a later side-effect (queueEventLinks, the
  // kennel cache update) throws, the per-event try/catch records the error but
  // the row is already `processed: true` in the DB — keeping map ↔ DB aligned
  // means a later in-batch duplicate still takes the existing-Event branch
  // instead of being re-processed as new.
  ctx.existingByFingerprint.set(fingerprint, {
    id: rawEventId,
    fingerprint,
    processed: true,
    eventId: targetEventId,
  });

  queueEventLinks(targetEventId, event.externalLinks, ctx);

  // Track the max event date per kennel — flushed as one batched
  // `kennel.updateMany` per kennel after the loop in `processRawEvents`
  // (#1287 — replaces the per-event `$executeRaw UPDATE "Kennel"`).
  const eventDateForCache = parseUtcNoonDate(event.date);
  const previousMax = ctx.eventBatch.kennelMaxDates.get(kennelId);
  if (!previousMax || previousMax.getTime() < eventDateForCache.getTime()) {
    ctx.eventBatch.kennelMaxDates.set(kennelId, eventDateForCache);
  }

  return targetEventId;
}

/**
 * Fields that carry user-facing value on an Event row. Counted to pick a
 * canonical row when two sources disagree on a (kennelId, date) — the row
 * with more populated display fields wins tiebreakers on trustLevel ties.
 */
type CanonicalCandidate = {
  id: string;
  trustLevel: number;
  createdAt: Date;
  status: EventStatus;
  title: string | null;
  haresText: string | null;
  locationName: string | null;
  locationStreet: string | null;
  locationCity: string | null;
  locationAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  startTime: string | null;
  endTime: string | null;
  cost: string | null;
  sourceUrl: string | null;
  runNumber: number | null;
  description: string | null;
  /** Shared-sheet sub-event badge — see #1624. */
  eventLabel: string | null;
  trailType: string | null;
  dogFriendly: boolean | null;
  prelube: string | null;
  onAfter: string | null;
  endDate: Date | null;
};

/**
 * Truthy display fields each count one toward the score. Listed once here so
 * adding a new column means one line, not another branch — keeps the function
 * under Sonar S3776's cognitive-complexity threshold even as the schema grows.
 */
const COMPLETENESS_TRUTHY_FIELDS: ReadonlyArray<
  keyof Omit<CanonicalCandidate, "id" | "trustLevel" | "createdAt" | "status">
> = [
  "title",
  "haresText",
  "locationName",
  "locationStreet",
  "locationCity",
  "locationAddress",
  "startTime",
  "endTime",
  "cost",
  "sourceUrl",
  "description",
  // #1624 — eventLabel participates in equal-trust canonical tiebreaks so a
  // recomputeCanonical pass after re-scrape prefers the row with the badge
  // populated. Without it the dedup-event-rows.ts script and the in-pipeline
  // tiebreak would silently drop the label whenever a labeled + unlabeled
  // row at the same trust level race to canonicalize (Gemini + claude[bot]
  // review on #1721).
  "eventLabel",
  "trailType",
  "prelube",
  "onAfter",
];

export function completenessScore(e: Omit<CanonicalCandidate, "id" | "trustLevel" | "createdAt" | "status">): number {
  let score = COMPLETENESS_TRUTHY_FIELDS.reduce((n, k) => n + (e[k] ? 1 : 0), 0);
  // Coords count as one unit — half a pair is useless for display.
  if (e.latitude != null && e.longitude != null) score++;
  // Numeric/boolean fields where 0 / false is still "populated".
  if (e.runNumber != null) score++;
  if (e.dogFriendly != null) score++;
  // endDate (#1560) — a row that knows it's a multi-day series carries more
  // display value than a same-trust sibling that doesn't.
  if (e.endDate != null) score++;
  return score;
}

/**
 * Signature for grouping dupes within a (kennelId, date) slot. Shared
 * signature → collapse; distinct → genuine double-header.
 *
 * With runNumber: key on (runNumber, sourceUrl) so same-URL races collapse
 * (#826) and multi-part events at distinct URLs stay split. Without:
 * fall back to (time, url, title). The `run#` prefix prevents collisions.
 */
function eventSignature(e: CanonicalCandidate): string {
  const url = e.sourceUrl?.trim() || "";
  if (e.runNumber != null) return `run#${e.runNumber}::${url}`;
  const time = e.startTime?.trim() || "";
  const title = e.title?.trim() || "";
  return `${time}::${url}::${title}`;
}

/**
 * Collapse signature groups that share a runNumber when one group is
 * URL-bearing and the other is URL-less, provided startTimes don't conflict.
 *
 * Covers the cross-source race path (#866): one source emits
 * `(runNumber, no URL)` and another emits `(runNumber, URL)`. They produce
 * distinct signatures (`run#N::` vs `run#N::<url>`) but are the same event.
 *
 * Preserves multi-part events: two URL-bearing groups with the same
 * runNumber at distinct URLs (AVLH3 #786 Part B/C) stay split because
 * neither is URL-less.
 *
 * Ambiguous cases — a URL-less group with two or more compatible URL-bearing
 * peers — are left alone. Collapsing would incorrectly merge genuine
 * multi-part events; reproducing #866 for that rare topology is safer.
 *
 * Compatibility is computed over every row in each group, not just the first:
 * `eventSignature` ignores startTime when runNumber is set, so one URL-less
 * group can contain rows with differing times. Collapse only when the two
 * groups' non-blank startTime sets are either empty or equal.
 */
function collapseRunNumberRaces(groups: CanonicalCandidate[][]): CanonicalCandidate[][] {
  const nonBlankTimes = (group: CanonicalCandidate[]): Set<string> => {
    const set = new Set<string>();
    for (const row of group) {
      const t = row.startTime?.trim();
      if (t) set.add(t);
    }
    return set;
  };
  const timesCompatible = (a: Set<string>, b: Set<string>): boolean => {
    // A blank peer (size 0) can't disambiguate an internally time-conflicted
    // group — if `a` has {09:00, 18:00} and `b` is all-null, collapsing
    // would silently fold two distinct events into one. Only allow the
    // empty-side shortcut when the other side has at most one concrete time.
    if (a.size === 0) return b.size <= 1;
    if (b.size === 0) return a.size <= 1;
    if (a.size !== b.size) return false;
    for (const t of a) if (!b.has(t)) return false;
    return true;
  };
  const isUrlLess = (group: CanonicalCandidate[]): boolean =>
    // Signature buckets by trimmed URL, so every row in a group shares the
    // same URL presence — `[0]` is a safe proxy for the whole group here.
    (group[0].sourceUrl?.trim() || "") === "";

  const absorbed = new Set<number>();
  for (let i = 0; i < groups.length; i++) {
    if (absorbed.has(i)) continue;
    const urlLess = groups[i];
    const rep = urlLess[0];
    if (rep.runNumber == null) continue;
    if (!isUrlLess(urlLess)) continue;
    const urlLessTimes = nonBlankTimes(urlLess);
    const peers: number[] = [];
    for (let j = 0; j < groups.length; j++) {
      if (j === i || absorbed.has(j)) continue;
      const peer = groups[j];
      if (peer[0].runNumber !== rep.runNumber) continue;
      if (isUrlLess(peer)) continue;
      if (!timesCompatible(urlLessTimes, nonBlankTimes(peer))) continue;
      peers.push(j);
    }
    if (peers.length === 1) {
      // Replace the peer with a new concatenated array so we don't mutate
      // the bucket still referenced by the outer signature map — easier to
      // reason about even though nothing downstream reads it.
      groups[peers[0]] = [...groups[peers[0]], ...urlLess];
      absorbed.add(i);
    }
  }
  // Footgun: `pickCanonicalEventIds` picks the winner by trustLevel then
  // completeness. If a URL-less source has strictly higher trustLevel than
  // the URL-bearing peer it gets absorbed into, the URL-less row wins
  // canonical and `Event.sourceUrl` will be null despite a URL-bearing
  // sibling existing in the group. No source combination produces this
  // today (URL-bearing sources are trusted ≥ URL-less), but watch for it
  // if trust levels are rebalanced.
  return groups.filter((_, i) => !absorbed.has(i));
}

/**
 * Pick canonical row id(s) across a (kennelId, date) group. Rows group by
 * signature; distinct signatures each keep a canonical. Within a group:
 *   1. Prefer non-CANCELLED rows — every display path filters
 *      `status != CANCELLED AND isCanonical = true`, so a cancelled winner
 *      would hide the live sibling. Fall through to cancelled only when
 *      the whole group is cancelled (keeps pointer stable for un-cancel).
 *   2. Order: trustLevel DESC, completeness DESC, createdAt ASC.
 * Pure function — no DB access.
 */
export function pickCanonicalEventIds(events: CanonicalCandidate[]): Set<string> {
  const canonical = new Set<string>();
  if (events.length === 0) return canonical;

  const bySignature = new Map<string, CanonicalCandidate[]>();
  for (const e of events) {
    const sig = eventSignature(e);
    const group = bySignature.get(sig) ?? [];
    group.push(e);
    bySignature.set(sig, group);
  }

  const mergedGroups = collapseRunNumberRaces(Array.from(bySignature.values()));

  for (const group of mergedGroups) {
    // Prefer live rows; if the whole group is cancelled, keep them all eligible
    // so reconcile has a stable canonical pointer to un-cancel later.
    const live = group.filter(e => e.status !== "CANCELLED");
    const pool = live.length > 0 ? live : group;
    let best = pool[0];
    let bestScore = completenessScore(best);
    for (const e of pool.slice(1)) {
      const score = completenessScore(e);
      if (
        e.trustLevel > best.trustLevel ||
        (e.trustLevel === best.trustLevel && score > bestScore) ||
        (e.trustLevel === best.trustLevel && score === bestScore &&
          e.createdAt.getTime() < best.createdAt.getTime())
      ) {
        best = e;
        bestScore = score;
      }
    }
    canonical.add(best.id);
  }
  return canonical;
}

/**
 * Single-winner variant for callers that only handle one signature group
 * (tests exercising dup-drift scenarios). Returns null on empty input,
 * the one id for a single-row slot, and the first canonical id from the
 * selector for multi-row groups sharing a signature.
 */
export function pickCanonicalEventId(events: CanonicalCandidate[]): string | null {
  if (events.length === 0) return null;
  const canonicalIds = pickCanonicalEventIds(events);
  return canonicalIds.values().next().value ?? null;
}

interface CandidateWithCanonicalState extends CanonicalCandidate {
  isCanonical: boolean;
}

/**
 * Reconcile `isCanonical` across a set of rows for one (kennelId, date).
 * Caller provides the full set of rows. Single-row slots: promote the row
 * if it's currently non-canonical (the cross-window dedup at #990 can move
 * a previously non-canonical row into an empty bucket, or leave a previously
 * non-canonical sibling alone in its old bucket). Otherwise the early-out
 * matters on chronic-dup kennels where a ~1000-event scrape would otherwise
 * fire a transaction per incoming event.
 */
async function recomputeCanonical(
  candidates: CandidateWithCanonicalState[],
): Promise<void> {
  if (candidates.length === 0) return;
  if (candidates.length === 1) {
    const sole = candidates[0];
    if (!sole.isCanonical) {
      await prisma.event.update({
        where: { id: sole.id },
        data: { isCanonical: true },
      });
    }
    return;
  }

  const canonicalIds = pickCanonicalEventIds(candidates);
  if (canonicalIds.size === 0) return;

  // Only touch rows whose flag needs to flip — skip writes that would be
  // no-ops (row is already canonical or already non-canonical as intended).
  const toPromote = candidates
    .filter(e => canonicalIds.has(e.id) && !e.isCanonical)
    .map(e => e.id);
  const toDemote = candidates
    .filter(e => !canonicalIds.has(e.id) && e.isCanonical)
    .map(e => e.id);
  if (toPromote.length === 0 && toDemote.length === 0) return;

  const ops = [];
  if (toPromote.length > 0) {
    ops.push(
      prisma.event.updateMany({
        where: { id: { in: toPromote } },
        data: { isCanonical: true },
      }),
    );
  }
  if (toDemote.length > 0) {
    ops.push(
      prisma.event.updateMany({
        where: { id: { in: toDemote } },
        data: { isCanonical: false },
      }),
    );
  }
  await prisma.$transaction(ops);
}

/**
 * Recompute `isCanonical` for one (kennel, date) slot from the database, for
 * writers outside the merge loop: a hard delete can leave a sibling that lost
 * the canonical pick to the deleted event hidden (onboarding backfill design
 * 10.3, undo).
 */
export async function recomputeCanonicalForSlot(kennelId: string, date: Date): Promise<void> {
  const slot = await prisma.event.findMany({
    where: { kennelId, date },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: EVENT_CACHE_SELECT,
  });
  await recomputeCanonical(slot);
}

/** Record a merge error in the result context. */
function recordMergeError(
  event: RawEventData,
  err: unknown,
  result: MergeResult,
  precomputedFingerprint?: string,
): void {
  const reason = err instanceof Error ? err.message : String(err);
  const msg = `${event.date}/${event.kennelTags[0]}: ${reason}`;
  console.error(`Merge error: ${msg}`);
  result.eventErrors++;
  if (result.eventErrorMessages.length < 50) {
    result.eventErrorMessages.push(msg);
  }
  if (result.mergeErrorDetails && result.mergeErrorDetails.length < 50) {
    // Prefer the caller's fingerprint (the precompute always passes one,
    // including the `<fingerprint-error>` sentinel for events that failed
    // there). For loop-body errors with no precomputed value, regenerate —
    // and shield against the rare case where regenerate also throws.
    let fingerprint = precomputedFingerprint;
    if (fingerprint === undefined) {
      try {
        fingerprint = generateFingerprint(event);
      } catch {
        fingerprint = "<fingerprint-error>";
      }
    }
    result.mergeErrorDetails.push({ fingerprint, reason });
  }
}

// ── Archive protections and backfill mode (docs/onboarding-backfill-automation-design.md 6.5, 9.1) ──

const ARCHIVE_CORRECTION_WINDOW_MS = SAME_SOURCE_URL_DEDUP_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/**
 * Load the batch's archive protections: every kennel's archive cutoff, and the
 * archive-only events (backed by no source but archive sources) with a run
 * number within 30 days of the batch's dates. Both sets are tiny (only kennels
 * with an automated backfill have them), so this is two small queries a batch.
 */
async function loadArchiveGuard(
  sourceIsArchive: boolean,
  linkedKennelIds: Set<string>,
  batchDates: Date[],
): Promise<ArchiveGuard> {
  // One pass, not Math.min(...array): a huge batch would overflow the call's argument limit.
  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const d of batchDates) {
    minMs = Math.min(minMs, d.getTime());
    maxMs = Math.max(maxMs, d.getTime());
  }
  const wantArchiveEvents = !sourceIsArchive && batchDates.length > 0 && linkedKennelIds.size > 0;
  const [cutoffKennels, rows] = await Promise.all([
    // Every kennel with a cutoff, not only this source's: a row resolving to
    // an unlinked kennel is dropped too, before anything is stored for it.
    prisma.kennel.findMany({
      where: { archiveCutoffDate: { not: null } },
      select: { id: true, archiveCutoffDate: true },
    }),
    wantArchiveEvents
      ? prisma.$queryRaw<Array<{ kennelId: string; date: Date; runNumber: number; eventLabel: string | null }>>`
      SELECT DISTINCT e."kennelId", e."date", e."runNumber", e."eventLabel"
      FROM "Source" s
      JOIN "RawEvent" r ON r."sourceId" = s.id
      JOIN "Event" e ON e.id = r."eventId"
      WHERE s."archiveOnly"
        AND e."kennelId" = ANY(${[...linkedKennelIds]})
        AND e."runNumber" IS NOT NULL
        AND e."date" BETWEEN ${new Date(minMs - ARCHIVE_CORRECTION_WINDOW_MS)} AND ${new Date(maxMs + ARCHIVE_CORRECTION_WINDOW_MS)}
        AND NOT EXISTS (
          SELECT 1 FROM "RawEvent" r2 JOIN "Source" s2 ON s2.id = r2."sourceId"
          WHERE r2."eventId" = e.id AND NOT s2."archiveOnly"
        )
    `
      : Promise.resolve([]),
  ]);
  const cutoffByKennel = new Map<string, Date>();
  for (const k of cutoffKennels ?? []) {
    if (k.archiveCutoffDate) cutoffByKennel.set(k.id, k.archiveCutoffDate);
  }
  const archiveEventsByKennel = new Map<string, Array<{ date: Date; runNumber: number; eventLabel: string | null }>>();
  for (const row of rows ?? []) {
    const list = archiveEventsByKennel.get(row.kennelId) ?? [];
    list.push({ date: row.date, runNumber: row.runNumber, eventLabel: row.eventLabel ?? null });
    archiveEventsByKennel.set(row.kennelId, list);
  }
  return { sourceIsArchive, cutoffByKennel, archiveEventsByKennel };
}

/**
 * True when the kennel's archive cutoff is after `date` and the source being
 * merged isn't the kennel's own archive source. Used for the primary kennel
 * (drop the row) and for co-hosts (don't add the kennel as a secondary).
 */
function isBeforeArchiveCutoff(kennelId: string, date: Date, ctx: MergeContext): boolean {
  const cutoff = ctx.archive.cutoffByKennel.get(kennelId);
  if (!cutoff || date.getTime() >= cutoff.getTime()) return false;
  return !(ctx.archive.sourceIsArchive && ctx.linkedKennelIds.has(kennelId));
}

/**
 * Why an ordinary scrape row must be dropped before anything is stored, or null
 * to process it (design 6.5). `cutoff`: its kennel's archive cutoff is after
 * its date. `correction`: it carries the run number of an archive-only event of
 * its kennel within 30 days, so it would otherwise become a second event with
 * that run number (the date-correction path skips archive-only events). Nothing
 * is stored for a dropped row, so it leaves no tombstone: once the cutoff is
 * cleared (or the archive undone) the row processes normally.
 */
async function archiveDropReason(
  event: RawEventData,
  ctx: MergeContext,
): Promise<{ reason: "cutoff" | "correction"; kennelId: string } | null> {
  const guard = ctx.archive;
  if (guard.cutoffByKennel.size === 0 && guard.archiveEventsByKennel.size === 0) return null;
  const { kennelId, matched } = await resolveKennelTag(event.kennelTags[0], ctx.sourceId);
  if (!matched || !kennelId) return null;
  let date: Date;
  try {
    date = parseUtcNoonDate(event.date);
  } catch {
    return null; // the normal path records the bad date
  }
  if (Number.isNaN(date.getTime())) return null;
  if (isBeforeArchiveCutoff(kennelId, date, ctx)) return { reason: "cutoff", kennelId };
  if (!guard.sourceIsArchive && event.runNumber != null) {
    const near = guard.archiveEventsByKennel.get(kennelId) ?? [];
    const t = date.getTime();
    // Same keys as the date-correction query: run number and sub-run label (#1848).
    const label = event.eventLabel ?? null;
    if (near.some((a) => a.runNumber === event.runNumber && a.eventLabel === label && Math.abs(a.date.getTime() - t) <= ARCHIVE_CORRECTION_WINDOW_MS)) {
      return { reason: "correction", kennelId };
    }
  }
  return null;
}

function countArchiveDrop(reason: "cutoff" | "correction", kennelId: string, result: MergeResult): void {
  if (reason === "cutoff") result.archiveCutoffDropped = (result.archiveCutoffDropped ?? 0) + 1;
  else result.archiveCorrectionSkipped = (result.archiveCorrectionSkipped ?? 0) + 1;
  const byKennel = (result.archiveDropsByKennel ??= {});
  const entry = (byKennel[kennelId] ??= { cutoff: 0, correction: 0 });
  entry[reason]++;
}

/** Thrown in backfill mode when a row would match an existing event (design 9.1). */
export class CreateOnlyViolation extends Error {
  constructor(
    readonly index: number,
    readonly path: MatchPath | "duplicate-fingerprint",
  ) {
    super(`Backfill row ${index} would match an existing event (${path}); backfill mode only creates`);
    this.name = "CreateOnlyViolation";
  }
}

export type BackfillRejectReason =
  | "series"
  | "multi-kennel"
  | "external-links"
  | "unresolved-kennel"
  | "unlinked-kennel"
  | "empty"
  | "sanitize-error"
  | "fingerprint-error"
  | "bad-date"
  | "after-cutoff";

/** Thrown in backfill mode for a row the mode can't write atomically (design 9.1). */
export class BackfillRowRejected extends Error {
  constructor(
    readonly index: number,
    readonly reason: BackfillRejectReason,
  ) {
    super(`Backfill row ${index} rejected: ${reason}`);
    this.name = "BackfillRowRejected";
  }
}

export type BackfillRowOutcome =
  | { index: number; outcome: "CREATE"; fingerprint: string; kennelId: string; date: string }
  | { index: number; outcome: "MATCH"; path: MatchPath | "duplicate-fingerprint" }
  | { index: number; outcome: "REJECTED"; reason: BackfillRejectReason };

export interface BackfillMergeOptions {
  /** Expected `isScheduleOnly` per row object (design 9.2 step 5). Rows not in the map get false. */
  scheduleOnly?: Map<RawEventData, boolean>;
}

export interface BackfillSimulation {
  rows: BackfillRowOutcome[];
  /** `kennelId:date` slots where the canonical recompute after the creates would demote a row. */
  canonicalChangeSlots: string[];
}

/**
 * Normalise a row exactly as the merge does before fingerprinting and storing
 * it (`sanitizeRawFields`), on a deep copy. Backfill mode stores this object as
 * the RawEvent's `rawData`, so the plan evaluates the posted-run rule on it.
 */
export function prepareRowForMerge(event: RawEventData): { event: RawEventData; fingerprint: string } {
  const copy = structuredClone(event);
  sanitizeRawFields(copy);
  return { event: copy, fingerprint: generateFingerprint(copy) };
}

/** A real calendar date in `YYYY-MM-DD` form: "2014-13-45" doesn't roll over into 2015. */
function isStrictIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = parseUtcNoonDate(date);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

function backfillShapeRejection(event: RawEventData): BackfillRejectReason | null {
  if (!isStrictIsoDate(event.date)) return "bad-date";
  if (event.seriesId || event.seriesParent) return "series";
  if (event.kennelTags.length !== 1) return "multi-kennel";
  if (event.externalLinks?.length) return "external-links";
  return null;
}

/** The row a backfill create puts in the per-batch pools when simulating (no DB write). */
function simulatedEventRow(
  event: RawEventData,
  kennelId: string,
  eventDate: Date,
  index: number,
  ctx: MergeContext,
): EventRow {
  const f = eventScalarFields(event, kennelId, eventDate, ctx.trustLevel);
  return {
    ...f,
    id: `sim:${index}`,
    description: f.description ?? null,
    eventLabel: f.eventLabel ?? null,
    startTime: f.startTime ?? null,
    endTime: f.endTime ?? null,
    cost: f.cost ?? null,
    trailLengthText: f.trailLengthText ?? null,
    trailLengthMinMiles: f.trailLengthMinMiles ?? null,
    trailLengthMaxMiles: f.trailLengthMaxMiles ?? null,
    difficulty: f.difficulty ?? null,
    trailType: f.trailType ?? null,
    dogFriendly: f.dogFriendly ?? null,
    prelube: f.prelube ?? null,
    onAfter: f.onAfter ?? null,
    dateUtc: eventDate,
    timezone: null,
    locationName: sanitizeLocation(event.location),
    locationCity: null,
    latitude: null,
    longitude: null,
    isSeriesParent: false,
    parentEventId: null,
    status: "CONFIRMED",
    adminCancelledAt: null,
    // A synthetic ordering key (row order), not a real timestamp: the canonical
    // picker's createdAt tiebreak then follows apply order, as the real creates do.
    createdAt: new Date(index),
    isCanonical: true,
  };
}

/**
 * One backfill row (design 9.1). Decides CREATE or MATCH with the read-only
 * matcher; any MATCH, including onto an event this run just created, is a
 * create-only violation. In apply mode a non-CREATE throws before any write for
 * the row, and a CREATE is one nested write of the RawEvent (processed), the
 * Event and its primary kennel link. In simulate mode nothing is written and
 * the create is mirrored into the batch's pools instead.
 */
async function processBackfillRow(
  event: RawEventData,
  index: number,
  fingerprint: string,
  ctx: MergeContext,
  state: BackfillState,
): Promise<BackfillRowOutcome> {
  const fail = (o: BackfillRowOutcome): BackfillRowOutcome => {
    if (!state.simulate) {
      if (o.outcome === "MATCH") throw new CreateOnlyViolation(index, o.path);
      if (o.outcome === "REJECTED") throw new BackfillRowRejected(index, o.reason);
    }
    return o;
  };

  if (ctx.existingByFingerprint.has(fingerprint)) {
    return fail({ index, outcome: "MATCH", path: "duplicate-fingerprint" });
  }
  const { kennelId, matched } = await resolveKennelTag(event.kennelTags[0], ctx.sourceId);
  if (!matched || !kennelId) return fail({ index, outcome: "REJECTED", reason: "unresolved-kennel" });
  if (!ctx.linkedKennelIds.has(kennelId)) return fail({ index, outcome: "REJECTED", reason: "unlinked-kennel" });

  // The RawEvent stores the row as it stands now, after sanitizeRawFields and
  // before the kennel-title rewrite, exactly as an ordinary scrape stores it.
  const rawData = structuredClone(event) as unknown as Prisma.InputJsonValue;
  const kennelData = await resolveKennelData(kennelId, ctx);
  applyKennelTitle(event, kennelData);

  const eventDate = parseUtcNoonDate(event.date);
  // The archive writes only before its kennel's cutoff (design 6.5); from the
  // cutoff on the stretch is the live feed's.
  const cutoff = ctx.archive.cutoffByKennel.get(kennelId);
  if (cutoff && eventDate.getTime() >= cutoff.getTime()) return fail({ index, outcome: "REJECTED", reason: "after-cutoff" });
  const match = await findCanonicalMatch(event, kennelId, eventDate, ctx);
  if (match.existing && match.path) return fail({ index, outcome: "MATCH", path: match.path });
  // The date-correction probe reads the database, which in a simulation lacks
  // the rows simulated so far; apply would see those it created. Check them here.
  if (state.simulate && simulatedDateCorrection(event, kennelId, eventDate, state)) {
    return fail({ index, outcome: "MATCH", path: "date-correction" });
  }

  const batchKey = `${kennelId}:${eventDate.toISOString()}`;
  let created: EventRow;
  if (state.simulate) {
    created = simulatedEventRow(event, kennelId, eventDate, index, ctx);
    // Apply recomputes canonical over the slot's existing rows plus the create.
    state.simulatedSlots.set(`${kennelId}:${event.date}`, [...match.sameDayEvents, created]);
  } else {
    created = await createEventWithKennel(
      prisma,
      {
        ...(await buildNewEventData(event, kennelId, eventDate, kennelData, ctx)),
        isScheduleOnly: state.scheduleOnly.get(event) ?? false,
      },
      { rawEvent: { sourceId: ctx.sourceId, fingerprint, rawData } },
    );
    ctx.result.created++;
    ctx.result.createdEventIds.push(created.id);
    const previousMax = ctx.eventBatch.kennelMaxDates.get(kennelId);
    if (!previousMax || previousMax.getTime() < eventDate.getTime()) {
      ctx.eventBatch.kennelMaxDates.set(kennelId, eventDate);
    }
  }
  rememberCreatedEvent(kennelId, created, ctx);
  const batchMatched = ctx.batchMatchedEvents.get(batchKey) ?? new Set<string>();
  batchMatched.add(created.id);
  ctx.batchMatchedEvents.set(batchKey, batchMatched);
  ctx.existingByFingerprint.set(fingerprint, { id: `raw:${index}`, fingerprint, processed: true, eventId: created.id });

  // The one write outside the row's create (design 9.1): a no-op for a single
  // row and for a same-date group whose run numbers differ. The plan predicts
  // it (canonicalChangeSlots) and the run's batch check fails on any change.
  if (!state.simulate) await recomputeCanonical([...match.sameDayEvents, created]);

  return { index, outcome: "CREATE", fingerprint, kennelId, date: event.date };
}

/** A simulated create the date-correction probe would land this row on (same keys as the probe, within 30 days). */
function simulatedDateCorrection(event: RawEventData, kennelId: string, eventDate: Date, state: BackfillState): boolean {
  if (!event.sourceUrl || event.runNumber == null) return false;
  const t = eventDate.getTime();
  for (const slot of state.simulatedSlots.values()) {
    for (const row of slot) {
      if (!row.id.startsWith("sim:") || row.kennelId !== kennelId) continue;
      const dt = Math.abs(row.date.getTime() - t);
      if (dt > 0 && dt <= ARCHIVE_CORRECTION_WINDOW_MS && row.sourceUrl === event.sourceUrl
        && row.runNumber === event.runNumber && (row.eventLabel ?? null) === (event.eventLabel ?? null)) return true;
    }
  }
  return false;
}

/**
 * `kennelId:date` slots where the canonical recompute after the creates would
 * change any row's flag: demote a row, or promote a non-canonical one.
 */
function predictCanonicalChanges(slots: Map<string, EventRow[]>): string[] {
  const changed: string[] = [];
  for (const [key, slot] of slots) {
    const picked = slot.length === 1 ? new Set([slot[0].id]) : pickCanonicalEventIds(slot);
    if (slot.some((e) => picked.has(e.id) !== e.isCanonical)) changed.push(key);
  }
  return changed;
}

/**
 * Backfill mode (design 9.1): a batch of archive rows bound to a disabled
 * archive source. Every row is checked for shape first, so a series, multi-tag
 * or link row stops the batch before anything is written. Then each row is
 * created atomically or, on any match, the batch throws before writing that
 * row. No cluster linker, EventLinks, co-hosts or post-loop RawEvent flush.
 */
async function processBackfillBatch(
  sourceId: string,
  events: RawEventData[],
  options: BackfillMergeOptions,
  simulate: boolean,
): Promise<{ result: MergeResult; outcomes: BackfillRowOutcome[]; simulatedSlots: Map<string, EventRow[]> }> {
  const result = emptyMergeResult();
  const source = await prisma.source.findUnique({
    where: { id: sourceId },
    select: { trustLevel: true, type: true, archiveOnly: true, enabled: true, kennels: LINKED_KENNELS_SELECT },
  });
  if (!source) throw new Error(`Source not found: ${sourceId}`);
  if (!source.archiveOnly || source.enabled) {
    throw new Error(`Backfill mode needs a disabled archive source; ${sourceId} is not one`);
  }

  const state: BackfillState = {
    scheduleOnly: options.scheduleOnly ?? new Map(),
    simulate,
    simulatedSlots: new Map(),
    outcomes: [],
  };

  // Sanitize, fingerprint and shape-check every row before the first write.
  const fingerprints: Array<string | null> = [];
  for (let i = 0; i < events.length; i++) {
    const shape = backfillShapeRejection(events[i]);
    let reason: BackfillRejectReason | null = shape;
    let fingerprint: string | null = null;
    if (!reason) {
      try {
        sanitizeRawFields(events[i]);
      } catch {
        reason = "sanitize-error";
      }
    }
    if (!reason) {
      try {
        fingerprint = generateFingerprint(events[i]);
      } catch {
        reason = "fingerprint-error";
      }
    }
    if (reason) {
      if (!simulate) throw new BackfillRowRejected(i, reason);
      state.outcomes.push({ index: i, outcome: "REJECTED", reason });
    }
    fingerprints.push(fingerprint);
  }

  const valid = fingerprints.filter((f): f is string => f !== null);
  const prefetched = await prefetchExistingByFingerprint(sourceId, [...new Set(valid)]);
  const kennelCache = startSourceRun(sourceId, source.kennels);
  const batchDates = collectBatchDates(events.filter((_, i) => fingerprints[i] !== null));
  const linkedKennelIds = new Set(source.kennels.map((sk) => sk.kennelId));
  const ctx = createMergeContext({
    sourceId,
    trustLevel: source.trustLevel,
    sourceType: source.type,
    linkedKennelIds,
    prefetched,
    batchDates,
    // Backfill mode never updates a matched event, so it never reads these.
    rows: [],
    sourceUrlCounts: new Map(),
    rowsByRun: new Map(),
    entriesByDay: new Map(),
    rowCountByDay: new Map(),
    archive: await loadArchiveGuard(true, linkedKennelIds, batchDates),
    createOnly: true,
    result,
    kennelCache,
  });

  for (let i = 0; i < events.length; i++) {
    const fingerprint = fingerprints[i];
    if (fingerprint === null) continue;
    state.outcomes.push(await processBackfillRow(events[i], i, fingerprint, ctx, state));
  }
  state.outcomes.sort((a, b) => a.index - b.index);

  if (!simulate) await flushKennelMaxDates(ctx);
  return { result, outcomes: state.outcomes, simulatedSlots: state.simulatedSlots };
}

/**
 * The plan's read-only run of the merge over a backfill's rows (design G10):
 * the same matcher, in apply order, with each simulated create added to its
 * same-day pool. Writes nothing. Rows are modified in place exactly as the
 * apply would modify them, so pass copies.
 */
export async function simulateBackfillMerge(
  sourceId: string,
  events: RawEventData[],
): Promise<BackfillSimulation> {
  const { outcomes, simulatedSlots } = await processBackfillBatch(sourceId, events, {}, true);
  return { rows: outcomes, canonicalChangeSlots: predictCanonicalChanges(simulatedSlots) };
}

function emptyMergeResult(): MergeResult {
  return {
    created: 0,
    createdEventIds: [],
    updated: 0,
    skipped: 0,
    unmatched: [],
    blocked: 0,
    blockedTags: [],
    restored: 0,
    eventErrors: 0,
    eventErrorMessages: [],
    mergeErrorDetails: [],
    sampleBlocked: [],
    sampleSkipped: [],
    archiveCutoffDropped: 0,
    archiveCorrectionSkipped: 0,
  };
}

/** Union of UTC-noon dates across the batch — drives the per-kennel prefetch (#1287). */
function collectBatchDates(events: RawEventData[]): Date[] {
  const batchDates: Date[] = [];
  const seenDates = new Set<number>();
  for (const e of events) {
    try {
      const d = parseUtcNoonDate(e.date);
      const t = d.getTime();
      if (!Number.isNaN(t) && !seenDates.has(t)) {
        seenDates.add(t);
        batchDates.push(d);
      }
    } catch {
      // ignore — recordMergeError handles per-event date errors
    }
  }
  return batchDates;
}

/** How many rows of the batch carry each `sourceUrl`. */
function countSourceUrls(events: RawEventData[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (e.sourceUrl) counts.set(e.sourceUrl, (counts.get(e.sourceUrl) ?? 0) + 1);
  }
  return counts;
}

/** A row's run number and sub-run label, or null when it has no number. */
function runKey(event: Pick<RawEventData, "runNumber" | "eventLabel">): string | null {
  return event.runNumber == null ? null : `${event.runNumber}|${event.eventLabel ?? ""}`;
}

function groupRowsByRun(events: RawEventData[]): Map<string, RawEventData[]> {
  const byRun = new Map<string, RawEventData[]>();
  for (const event of events) {
    const key = runKey(event);
    if (key === null) continue;
    const rows = byRun.get(key);
    if (rows) rows.push(event);
    else byRun.set(key, [event]);
  }
  return byRun;
}

/** The batch's fingerprinted rows whose `sourceUrl` no other row carries: each is one calendar entry or post. */
function groupEntriesByDay(
  fingerprintByEvent: Map<RawEventData, string>,
  sourceUrlCounts: Map<string, number>,
): EntriesByDay {
  const byDay: EntriesByDay = new Map();
  for (const [row, fingerprint] of fingerprintByEvent) {
    if (!row.sourceUrl || sourceUrlCounts.get(row.sourceUrl) !== 1) continue;
    const key = entryDayKey(row);
    const entries = byDay.get(key);
    if (entries) entries.set(row, fingerprint);
    else byDay.set(key, new Map([[row, fingerprint]]));
  }
  return byDay;
}

function countRowsByDay(events: RawEventData[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) counts.set(entryDayKey(event), (counts.get(entryDayKey(event)) ?? 0) + 1);
  return counts;
}

function createMergeContext(args: {
  sourceId: string;
  trustLevel: number;
  sourceType: SourceType | null;
  linkedKennelIds: Set<string>;
  prefetched: ExistingRawEventEntry[];
  batchDates: Date[];
  rows: RawEventData[];
  sourceUrlCounts: Map<string, number>;
  rowsByRun: Map<string, RawEventData[]>;
  entriesByDay: EntriesByDay;
  rowCountByDay: Map<string, number>;
  archive: ArchiveGuard;
  createOnly: boolean;
  result: MergeResult;
  /** Linked kennels' data from `startSourceRun`. */
  kennelCache: Map<string, KennelCacheEntry>;
}): MergeContext {
  return {
    sourceId: args.sourceId,
    trustLevel: args.trustLevel,
    sourceType: args.sourceType,
    linkedKennelIds: args.linkedKennelIds,
    kennelCache: args.kennelCache,
    shortUrlCache: new Map(),
    geocodeCache: createGeocodeCache(),
    batchMatchedEvents: new Map(),
    existingByFingerprint: new Map(args.prefetched.map((r) => [r.fingerprint, r])),
    eventsWrittenInBatch: new Set(),
    eventBatch: {
      dates: args.batchDates,
      sameDayByKennel: new Map(),
      fuzzyPoolByKennel: new Map(),
      kennelMaxDates: new Map(),
      processedRawEvents: new Map(),
      pendingEventLinks: new Map(),
      rows: args.rows,
      sourceUrlCounts: args.sourceUrlCounts,
      rowsByRun: args.rowsByRun,
      entriesByDay: args.entriesByDay,
      rowCountByDay: args.rowCountByDay,
    },
    archive: args.archive,
    createOnly: args.createOnly,
    result: args.result,
  };
}

/**
 * Process raw events from a scrape into RawEvent records and canonical Events.
 *
 * For each RawEventData:
 * 1. Generate fingerprint — skip if already exists
 * 2. Create immutable RawEvent record
 * 3. Resolve kennel tag — if unmatched, leave unprocessed
 * 4. Upsert canonical Event (kennel + date composite key)
 * 5. Create EventLinks from externalLinks + alternate sourceUrls
 *
 * After all events: link multi-day series via parentEventId
 */
export async function processRawEvents(
  sourceId: string,
  events: RawEventData[],
  options?: {
    /**
     * Backfill mode (design 9.1), used only by the onboarding backfill: the
     * source must be a disabled archive source; any match throws
     * `CreateOnlyViolation` before writing that row; each row is one atomic
     * nested create; series, multi-tag and link rows throw `BackfillRowRejected`.
     *
     * Pass the archive's rows as they are in the file (with an explicit
     * `recurringSeriesId: null` already removed), NOT `prepareRowForMerge`
     * output: the merge sanitizes them itself, and sanitizing twice isn't
     * idempotent (`&amp;lt;` decodes on each pass). `scheduleOnly` is keyed by
     * the very row objects passed here.
     */
    backfill?: BackfillMergeOptions;
  },
): Promise<MergeResult> {
  if (options?.backfill) {
    return (await processBackfillBatch(sourceId, events, options.backfill, false)).result;
  }
  const result = emptyMergeResult();

  // Sanitize raw fields BEFORE fingerprint computation so any inferred
  // values (HTML-decoded text, Hared-by-X extraction, venue-weekend
  // endDate per PR H / #1718 bucket A.2) feed into the fingerprint. If
  // we ran this later (e.g. inside `processNewRawEvent`), stale rows
  // would dedup against their old fingerprint and never re-merge with
  // the freshly inferred endDate. Codex review on PR H caught this.
  //
  // Each call is wrapped so a single malformed event records as an
  // isolated `eventError` and is dropped from the batch — matching the
  // resilience contract previously provided by `processNewRawEvent`'s
  // outer try/catch (Gemini PR review #1740). Iterating in reverse lets
  // `splice` not shift indexes we haven't visited yet.
  for (let i = events.length - 1; i >= 0; i--) {
    try {
      sanitizeRawFields(events[i]);
    } catch (err) {
      recordMergeError(events[i], err, result, "<sanitize-error>");
      events.splice(i, 1);
    }
  }

  // Sync fingerprint precompute keyed by event identity. Runs first so the
  // prefetch query can join the parallel batch below; the loop body reuses
  // the same fingerprints without recomputing.
  const fingerprintByEvent = precomputeFingerprints(events, result);
  const uniqueFingerprints = [...new Set(fingerprintByEvent.values())];

  // Two independent reads — source metadata (with linked kennels via the FK
  // relation) and the dedup prefetch (Sentry JAVASCRIPT-NEXTJS-3) — fan out
  // together to save round-trips on every scrape. Collapsing the previous
  // separate `sourceKennel.findMany` into the same `findUnique` saves one
  // round-trip per scrape (issue #1288).
  const [source, prefetchedRawEvents] = await Promise.all([
    prisma.source.findUnique({
      where: { id: sourceId },
      select: {
        trustLevel: true,
        type: true,
        archiveOnly: true,
        kennels: LINKED_KENNELS_SELECT,
      },
    }),
    prefetchExistingByFingerprint(sourceId, uniqueFingerprints),
  ]);
  const trustLevel = source?.trustLevel ?? 5;
  const sourceType: SourceType | null = source?.type ?? null;
  const linkedKennelIds = new Set((source?.kennels ?? []).map((sk) => sk.kennelId));

  const kennelCache = startSourceRun(sourceId, source?.kennels ?? []);

  // Skip events whose fingerprint precompute failed (their dates may be unparseable).
  const batchDates = collectBatchDates(events.filter((e) => fingerprintByEvent.has(e)));
  const sourceUrlCounts = countSourceUrls(events);
  const ctx = createMergeContext({
    sourceId,
    trustLevel,
    sourceType,
    linkedKennelIds,
    prefetched: prefetchedRawEvents,
    batchDates,
    rows: events,
    sourceUrlCounts,
    rowsByRun: groupRowsByRun(events.filter((e) => fingerprintByEvent.has(e))),
    entriesByDay: groupEntriesByDay(fingerprintByEvent, sourceUrlCounts),
    rowCountByDay: countRowsByDay(events),
    archive: await loadArchiveGuard(source?.archiveOnly ?? false, linkedKennelIds, batchDates),
    createOnly: false,
    result,
    kennelCache,
  });

  const seriesGroups = new Map<string, SeriesMember[]>();
  const calledOffRuns = new Map<string, string>();
  const listedRuns = new Map<string, string[]>();
  // A called-off row: the last one wins. If its date isn't the event's, reconcile leaves the run on.
  // A row that is on: every date is kept, since one event can hold rows for two dates.
  const noteStatus = (eventId: string, { calledOff, date }: RawEventData) => {
    if (calledOff) {
      calledOffRuns.set(eventId, date);
      return;
    }
    const dates = listedRuns.get(eventId);
    if (!dates) listedRuns.set(eventId, [date]);
    else if (!dates.includes(date)) dates.push(date);
  };

  for (const event of events) {
    // Events that failed the fingerprint precompute were already recorded as
    // errors and are skipped here so the prefetch's empty-fingerprint case
    // doesn't re-classify them as new.
    const fingerprint = fingerprintByEvent.get(event);
    if (fingerprint === undefined) continue;
    try {
      // Archive protections (design 6.5) run before anything is stored, the
      // duplicate-fingerprint refresh included.
      const drop = await archiveDropReason(event, ctx);
      if (drop) {
        countArchiveDrop(drop.reason, drop.kennelId, result);
        continue;
      }

      const returned = await findReturnedRow(event, fingerprint, ctx);
      const dupResult = returned ? false : await handleDuplicateFingerprint(event, fingerprint, ctx);
      if (dupResult !== false) {
        if (dupResult) {
          queueEventLinks(dupResult, event.externalLinks, ctx);
          // Honor seriesParent/seriesId even on duplicate-fingerprint replays so
          // a re-scrape of the same series still gets relinked (idempotent — the
          // explicit-parent merge is "any true → true").
          addSeriesMember(seriesGroups, event, dupResult);
          noteStatus(dupResult, event);
        }
        continue;
      }

      const targetEventId = returned
        ? await mergeStoredRow(event, fingerprint, returned.id, ctx)
        : await processNewRawEvent(event, fingerprint, sourceId, ctx);
      if (targetEventId) {
        ctx.eventsWrittenInBatch.add(targetEventId);
        addSeriesMember(seriesGroups, event, targetEventId);
        noteStatus(targetEventId, event);
      }
    } catch (err) {
      recordMergeError(event, err, result, fingerprint);
    }
  }
  // A run with a row that is on isn't called off, whatever else the source posted for it.
  for (const eventId of listedRuns.keys()) calledOffRuns.delete(eventId);
  if (calledOffRuns.size > 0) result.calledOffRuns = calledOffRuns;
  if (listedRuns.size > 0) result.listedRuns = listedRuns;

  await linkMultiDaySeries(seriesGroups);

  // PR I (#1560 audit bucket A.5) — link same-title consecutive-day clusters
  // that aren't already captured by adapter-emitted `seriesId`. Scoped to the
  // source's linked kennels per the source-kennel guard so we never reach
  // across into other kennels' data. Idempotent: clusters with any already-
  // linked member skip cleanly. Wraps in try/catch so a linker failure can't
  // block the merge batch from finalizing.
  try {
    const linkResult = await linkSameTitleConsecutiveClusters(prisma, linkedKennelIds);
    if (linkResult.clustersLinked > 0) {
      console.log(
        `Same-title cluster linker: ${linkResult.clustersLinked} clusters / ${linkResult.eventsLinked} events linked`,
      );
    }
  } catch (err) {
    console.error(
      `Same-title cluster linker error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Flush mark-processed writes for the batch as ONE correlated update —
  // `FROM (VALUES …)` lets each row carry its own `eventId`, which
  // Prisma's `updateMany` can't express (one shared `data` payload only).
  // Param-count cap is the Postgres extended-query 65535 limit ÷ 2 params
  // /row ≈ 32K rows; well above any realistic batch.
  //
  // Failures rethrow rather than swallow. Pre-#1287 the equivalent per-
  // event `rawEvent.update` was inside the per-event try/catch and a
  // failure landed as `eventErrors` while the batch continued; the
  // batched flush moved outside that boundary, so its failure mode is
  // now batch-level. Letting it throw surfaces the error in Sentry and
  // hands recovery to QStash's auto-retry (minutes), whereas silently
  // logging would wait for the next scheduled scrape (hours) to repair
  // the orphaned RawEvents via the #1286 adopt-orphan path. The
  // canonical Events already committed earlier in the loop; the retry
  // sees them via dedup and only repairs the unprocessed-RawEvent state.
  if (ctx.eventBatch.processedRawEvents.size > 0) {
    const entries = [...ctx.eventBatch.processedRawEvents];
    const valuesClause = Prisma.join(
      entries.map(([rawId, eventId]) => Prisma.sql`(${rawId}, ${eventId})`),
    );
    await prisma.$executeRaw`
      UPDATE "RawEvent"
      SET "processed" = true,
          "eventId" = update_map."eventId"
      FROM (VALUES ${valuesClause}) AS update_map(id, "eventId")
      WHERE "RawEvent"."id" = update_map.id
    `;
  }

  // Flush queued EventLink inserts as a single `createMany` keyed off the
  // `@@unique([eventId, url])` index (Sentry JAVASCRIPT-NEXTJS-3 — EventLink
  // write-side N+1 follow-up to #1287). One round-trip per scrape replaces
  // N per-link `upsert({ update: {} })` calls. Rethrows on failure to match
  // the `processedRawEvents` flush above — QStash auto-retry repairs on
  // the next attempt and dedup prefetch correctly classifies the second
  // run as duplicates.
  if (ctx.eventBatch.pendingEventLinks.size > 0) {
    await prisma.eventLink.createMany({
      data: [...ctx.eventBatch.pendingEventLinks.values()],
      skipDuplicates: true,
    });
  }

  await flushKennelMaxDates(ctx);

  return result;
}

/**
 * Flush per-kennel max event dates as a single batched write per kennel
 * (#1287 — replaces the per-event `$executeRaw UPDATE "Kennel"`). The
 * OR-NULL-or-LT guard in `where` preserves the "only update if newer"
 * semantic. `updatedAt` auto-updates via Prisma's @updatedAt.
 *
 * `allSettled` (not `all`) so a transient DB error on one kennel's cache
 * write doesn't reject the whole batch. `lastEventDate` is a non-critical
 * UI-cache field (used by the kennel directory's "recently active" filter);
 * a missed update self-heals on the next scrape.
 */
async function flushKennelMaxDates(ctx: MergeContext): Promise<void> {
  const entries = [...ctx.eventBatch.kennelMaxDates];
  const settled = await Promise.allSettled(
    entries.map(([kennelId, maxDate]) =>
      prisma.kennel.updateMany({
        where: {
          id: kennelId,
          OR: [{ lastEventDate: null }, { lastEventDate: { lt: maxDate } }],
        },
        data: { lastEventDate: maxDate },
      }),
    ),
  );
  for (let i = 0; i < settled.length; i++) {
    const outcome = settled[i];
    if (outcome.status === "rejected") {
      const [kennelId] = entries[i];
      console.error(
        `[merge] lastEventDate flush failed for kennel ${kennelId}:`,
        outcome.reason,
      );
    }
  }
}
