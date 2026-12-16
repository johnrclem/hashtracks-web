import type { SourceType, Source } from "@/generated/prisma/client";
import type { WeekdayShiftConfig } from "./utils";

/** Raw event data extracted from a source before kennel resolution or deduplication */
export interface RawEventData {
  date: string; // YYYY-MM-DD
  /**
   * Kennel identifiers — use kennelCode (e.g. "nych3", "bfm") for stable
   * resolution. Always at least one entry; multi-kennel co-hosted events
   * (#1023) emit multiple. The first resolved tag becomes the primary
   * EventKennel; the rest become co-host secondaries.
   */
  kennelTags: string[];
  runNumber?: number | null; // null = explicit clear signal (e.g. HC eventNumber=0 for socials)
  title?: string;
  description?: string | null; // null = explicit clear signal (see merge.ts UPDATE path)
  /**
   * Short badge label for shared-sheet sub-events — e.g. an MH3 sheet row
   * whose Group cell reads "MH3 - Bayern Nash Hash" emits
   * `eventLabel: "Bayern Nash Hash"`. Surfaces as a Badge chip on the event
   * card. Tri-state: `undefined` = preserve existing, `null` = explicit clear,
   * string = overwrite. See #1624.
   */
  eventLabel?: string | null;
  /**
   * Hare names. `undefined` = no signal (preserve existing). `null` =
   * explicit clear (overwrite stale `haresText`). Adapters that detect a
   * known placeholder ("Hare required!", "Hares Needed") should emit `null`
   * so the merge pipeline scrubs previously stored hare text.
   */
  hares?: string | null;
  /**
   * Display location. `undefined` = preserve existing. `null` = explicit
   * clear (e.g., a row whose location cell turned out to be a joint-run note
   * not a venue — Auckland Hussies #1516).
   */
  location?: string | null;
  /**
   * Street address (multi-line address blocks). Tri-state matching `location`:
   * undefined = preserve existing, null = explicit clear, string = overwrite.
   * The fingerprint includes this via a gated spread so an adapter that
   * newly emits or clears the street re-fingerprints — without triggering a
   * global re-merge wave for events that never had the field (#1579
   * follow-up; same gating pattern as `endDate`).
   */
  locationStreet?: string | null;
  /**
   * Google Calendar `recurringEventId`: set only when the item is an instance of
   * a repeating event. Downstream status logic reads it as
   * `rawData->>'recurringSeriesId'` to tell a schedule projection (repeating
   * instance with no hares or run number) from a posted run. Fingerprinted via a
   * gated spread, so events without it hash exactly as before.
   *
   * `""` marks an override of a non-repeating event: its id looks like an
   * instance's, and rows stored with no key at all are read by that id
   * (`PRE_MARKER_GCAL_INSTANCE_SQL` in src/pipeline/kennel-evidence.ts).
   */
  recurringSeriesId?: string;
  locationUrl?: string; // Google Maps or other maps URL
  latitude?: number;
  longitude?: number;
  startTime?: string | null; // HH:MM (local time); null = explicit clear signal
  endTime?: string | null; // HH:MM (local time); null = explicit clear signal
  cost?: string | null; // Free-form cost text; null = explicit clear signal
  /** Verbatim trail-length string from the source ("3-5 Miles", "2.69 (miles)"). */
  trailLengthText?: string | null;
  /** Parsed lower bound in miles. Equal to max when source is fixed (e.g. "2.69" → both 2.69). */
  trailLengthMinMiles?: number | null;
  /** Parsed upper bound in miles. Distinct from min only for ranges ("3-5 Miles" → 3, 5). */
  trailLengthMaxMiles?: number | null;
  /** Shiggy Scale 1–5 (user-facing label "Shiggy Level"). Adapter-validated range. */
  difficulty?: number | null;
  /** Trail layout description, verbatim ("A to A", "A to B", "Live Hare", etc.). */
  trailType?: string | null;
  /** Whether dogs are welcome. null = label found but unparseable; clears stale value. */
  dogFriendly?: boolean | null;
  /** Pre-event meetup venue/time, free-form text. */
  prelube?: string | null;
  /**
   * Post-run on-after venue/time, free-form text ("On-After:", "On On:",
   * "On-Inn:", "Bash"). Tri-state like `prelube`: `undefined` preserves the
   * stored value, a string overwrites, explicit `null` clears. (#2711)
   */
  onAfter?: string | null;
  sourceUrl?: string;
  externalLinks?: { url: string; label: string }[]; // Additional links (creates EventLink records)
  seriesId?: string; // Groups multi-day events (e.g., Hash Rego event slug, SFH3 "sfh3-event-N")
  /**
   * Last day of a multi-day event (YYYY-MM-DD), inclusive. Set on:
   *  - series PARENT umbrellas spanning N child days (with `seriesParent: true`)
   *  - single-row date-range events with no children (one-registration weekend
   *    campouts — MadisonH3 case)
   * Omit for single-day events. Stored as `Event.endDate` on the canonical row.
   * When omitted, merge may guess it from the description (venue-weekend.ts).
   * Send "" when the source says the event ends the day it starts: that stops
   * the guess, and a full update clears the stored end date.
   */
  endDate?: string;
  /**
   * Explicit "this raw is the series parent" marker for adapters that emit a
   * standalone umbrella event alongside per-day children (SFH3 `/events/N`).
   * Hash Rego doesn't set this; merge.ts falls back to earliest-by-date for
   * groups where no raw is explicitly marked.
   */
  seriesParent?: boolean;
  /**
   * ISO-2 country code override used for geocoding region bias.
   * Set by adapters when a single event runs outside the kennel's home country
   * (e.g. an annual "overseas" trip). The merge pipeline prefers this over
   * the kennel's country when resolving coordinates. Empty string is a sentinel
   * meaning "no bias" — use it when the destination country is unknown but we
   * want Google to search globally instead of snapping to the kennel's country.
   */
  countryOverride?: string;
  /**
   * Adapter-emitted signal that any previously stored coordinates for this
   * canonical event are stale and must be re-resolved from `location` text.
   * Bypasses `resolveCoords`' existingCoords cache short-circuit (which
   * normally returns stored coords whenever `locationUrl` is unchanged) and
   * — when no fresh coords resolve — clears the stored lat/lng on UPDATE.
   *
   * Set by adapters that emit `latitude: undefined` / `longitude: undefined`
   * specifically because the upstream API returned bad fallback coords
   * (e.g. Harrier Central's region-default geocoder failure pin). Without
   * this flag, the cache short-circuit keeps the stored bad pin forever
   * since the adapter has no `locationUrl` to differ on (#957).
   */
  dropCachedCoords?: boolean;
  /**
   * The source calls this run off in the row itself ("Red Dress Run - CANCELLED").
   * Merge stores the row as the source shows it, so a run that has to stay on
   * says it's off, but doesn't turn a cancelled event back on for it. Reconcile
   * then cancels the run unless something else keeps it on. Not fingerprinted:
   * the words that set it are.
   */
  calledOff?: true;
  /**
   * `locationStreet` and `locationUrl` give the bus pick-up, not `location`, for a trail
   * out of town (Hanoi H3). Both are still shown, but merge pins the venue text alone:
   * geocoded together, the street wins and the trail lands on the pick-up.
   */
  pickupIsNotVenue?: boolean;
}

/**
 * Opt-in per-source config knobs read off `Source.config` (a JSON column).
 * This is a partial, additive view — adapters read only the fields they
 * support, so unrelated config keys (kennelPatterns, columns, etc.) coexist.
 */
export interface SourceConfig {
  /**
   * Remap a scraped occurrence from the weekday the source *publishes* to the
   * weekday the kennel *actually* runs (#1006/#960). Consumed by the BCH3
   * adapter via {@link applyWeekdayShift}; gated per-source — sources that
   * don't set it are unaffected.
   */
  weekdayShift?: WeekdayShiftConfig;
}

/**
 * A single "silently skip" rule (#1739). Drops a matched event at the ingest
 * boundary (`scrape.ts`, before it becomes a RawEvent) with no
 * `SOURCE_KENNEL_MISMATCH` alert — for intentional, known source pollution
 * (admin notes, "no run" holiday rows, platform-departure posts, sister-kennel
 * events that have their own source). Per-source config lives in
 * `Source.config.silentlySkipPatterns`. The same shape backs the global
 * built-in rule sets in `skip-rules.ts` (medical / platform-departure /
 * farewell) so config and adapter heuristics share one matcher.
 */
export interface SilentSkipRule {
  /** Regex string; compiled case-insensitive. Must be ReDoS-safe. */
  pattern: string;
  /** Which RawEventData field to test. Default `"title"`. */
  field?: "title" | "description" | "location" | "hares";
  /**
   * When true, the skip is suppressed if the event carries a hash-confirming
   * signal (a real `runNumber`, `hares`, or the word "hash" in the title).
   * Mirrors the MEDICAL_TITLE_PATTERNS gate so a real "Sleep Study Trail" with
   * a hare still ingests. Default false (unconditional drop).
   */
  unlessHashSignal?: boolean;
}

/** Structured parse error with row-level context (Phase 2A) */
export interface ParseError {
  row: number; // Which row in the source data failed
  section?: string; // Which section/table (e.g., "past_hashes", "future_hashes")
  field?: string; // Which field failed (e.g., "hares", "location", "title")
  error: string; // Error message
  partialData?: Partial<RawEventData>; // What we successfully parsed before the error
  rawText?: string; // Raw source text for AI recovery fallback (truncated to 2000 chars)
}

/** Structured error breakdown by category (Phase 2A) */
export interface ErrorDetails {
  fetch?: Array<{ url?: string; status?: number; message: string }>; // Fetch/network errors
  parse?: ParseError[]; // Parse errors with row context
  merge?: Array<{ fingerprint?: string; reason: string }>; // Merge/dedup errors
}

/** Check whether an ErrorDetails object has any errors in any category. */
export function hasAnyErrors(ed: ErrorDetails): boolean {
  return (ed.fetch?.length ?? 0) > 0 || (ed.parse?.length ?? 0) > 0 || (ed.merge?.length ?? 0) > 0;
}

/** Sample event that was blocked or skipped (Phase 2B) */
export interface EventSample {
  reason: string; // Why it was blocked/skipped (e.g., "SOURCE_KENNEL_MISMATCH", "UNMATCHED_TAG")
  kennelTag: string; // The kennel tag from the event
  event: Partial<RawEventData>; // The event data
  suggestedAction?: string; // Suggested fix (e.g., "Link GGFM to this source")
}

/** AI recovery result for a single parse error */
export interface RecoveryResult {
  parseError: ParseError; // The original parse error that was recovered
  recovered: RawEventData; // The recovered event data
  confidence: "high" | "medium" | "low"; // AI confidence in the extraction
  fieldsRecovered: string[]; // Which fields AI extracted (e.g., ["date", "location"])
}

/** Summary of AI recovery attempt for a scrape run */
export interface AiRecoverySummary {
  attempted: number; // Parse errors sent to AI
  succeeded: number; // Successfully recovered
  failed: number; // AI couldn't recover
  durationMs: number; // Time spent on AI recovery
  results: RecoveryResult[]; // Detailed results for each recovery
}

/**
 * How far an adapter's multi-page walk got (per-kennel pages, WordPress post
 * pages, calendar months). `scrape.ts` keeps reconcile off anything the walk
 * didn't read, because a run missing from a partial fetch was not removed.
 *
 * Reconcile reads only `ScrapeResult.pagination`. Spread the same object into
 * `diagnosticContext` so the values also reach ScrapeLog and the admin views.
 */
export interface PaginationOutcome {
  /** Pages that failed to fetch. Non-zero suppresses reconcile unless `failedKennelSlugs` names them all. */
  kennelPageFetchErrors: number;
  /**
   * Why the walk stopped short, or null if it reached the end. A non-empty
   * string suppresses reconcile, so leave it null on a clean end.
   */
  kennelPagesStopReason: string | null;
  /**
   * For adapters that fetch one page per kennel: the kennels whose page failed.
   * When these account for every failure, `scrape.ts` narrows reconcile to the
   * kennels that were read instead of skipping it. Anything in `errors[]` still
   * skips reconcile for the whole source.
   */
  failedKennelSlugs?: string[];
}

/** Result of a single adapter scrape run */
/** An event page and the date the source lists it on. */
export interface ListedPage {
  date: string;
  sourceUrl: string;
}

export interface ScrapeResult {
  events: RawEventData[];
  errors: string[]; // Legacy flat errors (kept for backwards compat)
  errorDetails?: ErrorDetails; // Phase 2A: Structured error breakdown
  structureHash?: string; // HTML structural fingerprint (HTML adapters only)
  pagination?: PaginationOutcome; // Set by multi-page adapters; gates reconcile
  diagnosticContext?: Record<string, unknown>; // Phase 3B: Per-adapter metadata
  aiRecovery?: AiRecoverySummary; // AI recovery results (populated by scrape pipeline)
  heldEvents?: HeldEvent[]; // Found but not published: identity signals disagree
  cancelledRuns?: CancelledRun[]; // Runs the source marks cancelled; never also in `events` (see RawEventData.calledOff)
  /**
   * Event pages the source still lists, but outside the scrape window, so not
   * in `events`: proof that a page's event moved there (`departed-listings.ts`).
   */
  listedOutsideWindow?: ListedPage[];
  /** Numbered all-day calendar entries dropped because the source doesn't read them. Unset: not checked. */
  skippedAllDayRuns?: SkippedAllDayRun[];
  sampleRows?: string[][]; // First 10 raw CSV rows from first tab (Google Sheets only — for AI column detection)
}

/** All adapters implement this interface */
export interface SourceAdapter {
  type: SourceType;
  fetch(source: Source, options?: AdapterFetchOptions): Promise<ScrapeResult>;
}

/** Options the scrape pipeline passes to `SourceAdapter.fetch`. */
export interface AdapterFetchOptions {
  days?: number;
  /** HASHREGO: the Hash Rego accounts to scrape (SourceKennel.externalSlug). */
  kennelSlugs?: string[];
  /**
   * HASHREGO: upper-cased account slug → kennelCode, from the same SourceKennel
   * rows. Events are filed under the account's kennel rather than the detail
   * page's host display name. Slugs linked to more than one kennel are left out.
   */
  kennelCodesBySlug?: Record<string, string>;
}

/** A run posted as an all-day entry that the source's config leaves out. */
export interface SkippedAllDayRun {
  date: string; // "YYYY-MM-DD"
  title: string;
  runNumber: number;
  kennelTag: string;
}

/**
 * A run the source itself marks cancelled: a status field, or the word typed
 * over the entry. Reconcile cancels the stored event even when this was the
 * kennel's only upcoming run, which a missing row alone can't do
 * (`hasNoUpcomingCoverage` in `pipeline/reconcile.ts`).
 *
 * Don't report an entry that is merely gone, or a run that is postponed: only a
 * stated cancellation. The date alone doesn't identify a run, so fill in what
 * the entry still says, with the same values an uncancelled row would carry.
 */
export interface CancelledRun
  extends Pick<RawEventData, "date" | "kennelTags" | "startTime" | "runNumber" | "title"> {
  /**
   * The run's own page, as stored on its event. Leave it out when other runs
   * share the URL (a hareline page, a feed) or when the source may change it.
   */
  sourceUrl?: string;
  /**
   * The source lists one run per kennel and day, and a cancelled row can lose
   * everything but its date. Reconcile may then go by the date, if the kennel has
   * exactly one stored run that day. Set it only when both are true of the source.
   */
  onlyRunThatDay?: true;
}

/**
 * An event an adapter found but did not publish because two identity signals
 * disagree (HASHREGO: the account slug maps to one kennel, the host display
 * name resolves to another). Surfaced as a SOURCE_KENNEL_MISMATCH alert.
 */
export interface HeldEvent {
  /** The kennel the source mapping files it under. */
  mappedKennelCode: string;
  /** The conflicting signal, e.g. the detail page's host display name. */
  conflictingTag: string;
  /** The account / external slug the event came from. */
  accountSlug: string;
  /**
   * Every kennel tag the event's rows could already be published under: the
   * mapped code, the conflicting tag, and any per-day sibling kennels. Reconcile
   * leaves all of them alone while the event is held.
   */
  kennelTags: string[];
  sourceUrl?: string;
  date?: string;
}

/** Result of the merge pipeline processing */
export interface MergeResult {
  created: number;
  /** IDs of newly created canonical Events. Used for downstream notifications (e.g. IndexNow). */
  createdEventIds: string[];
  updated: number;
  skipped: number;
  unmatched: string[]; // kennel tags that couldn't be resolved
  blocked: number; // events skipped due to source-kennel mismatch
  blockedTags: string[]; // kennel tags that resolved but weren't linked to source
  restored: number; // events auto-restored from CANCELLED back to CONFIRMED
  /**
   * Event id → row date, for each event a {@link RawEventData.calledOff} row
   * landed on. Left out when a row that is on landed on the same event.
   */
  calledOffRuns?: ReadonlyMap<string, string>;
  /**
   * Event id → row dates, for each event a row that is on landed on, as merge
   * decided it (reconcile would otherwise pair rows and events again by URL,
   * start time and title, and can disagree). An event counts as listed when one
   * of its dates is the event's own date.
   */
  listedRuns?: ReadonlyMap<string, readonly string[]>;
  eventErrors: number; // count of individual events that failed to process
  eventErrorMessages: string[]; // error messages (capped at 50)
  mergeErrorDetails?: Array<{ fingerprint?: string; reason: string }>; // Phase 2A: Structured merge errors
  sampleBlocked?: EventSample[]; // Phase 2B: 3-5 example blocked events
  sampleSkipped?: EventSample[]; // Phase 2B: 3-5 example skipped events
  /** Rows dropped because their kennel has an archive cutoff after the row's date (onboarding backfill design 6.5). */
  archiveCutoffDropped?: number;
  /** Rows dropped because they carry the run number of an archive-only event within 30 days (design 6.5). */
  archiveCorrectionSkipped?: number;
  /** The two counts above, per resolved kennel id. */
  archiveDropsByKennel?: Record<string, { cutoff: number; correction: number }>;
}
