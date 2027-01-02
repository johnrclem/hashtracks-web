import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { hasAnyErrors } from "../types";
import { generateAccessToken, PUBLIC_HASHER_ID } from "./token";
import { safeFetch } from "../safe-fetch";
import { buildDateWindow, eqTrimLc, compilePatterns } from "../utils";
import { HARE_PII_RES } from "../hare-pii";
import { onAfterFromPatterns } from "../on-after-text";
import { isCalledOff, isMarkedCancelled } from "../cancelled-run";

const API_URL = "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/";

// HC's getEvents API (above) never returns a description/notes field — verified
// live against multiple kennels (#2626, #2569, #2553, #2550, #2539): the response
// keys are fixed and description is not among them, regardless of extra request
// params. The free-text "About this run" note (and each run's short code) IS
// available, but only from the separate hashruns.org public front-end's `global-runs` endpoint (the same data
// source the one-shot historical backfills use — see
// scripts/lib/hashruns-ssr-backfill.ts). Fetched once per adapter.fetch() call
// (not per event) and joined back to getEvents rows by PublicEventId.
const GLOBAL_RUNS_URL = "https://www.hashruns.org/api/global-runs";
// Comfortably above the observed global upcoming-event count (~230 as of 2026-08)
// so a single page covers every future HC run without pagination.
const GLOBAL_RUNS_PAGE_SIZE = 1000;
const GLOBAL_RUNS_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";

/**
 * A hashruns.org global-runs row (PascalCase). The same feed serves upcoming
 * (`isFuture=1`) and past (`isFuture=0`, windowed) runs; fields vary by year.
 */
export interface HCGlobalRun {
  PublicEventId: string;
  PublicKennelId?: string;
  KennelSlug?: string;
  /** Harrier Central's permanent code for the run — see `buildHashrunsPermalink`. */
  ShortCode?: string;
  KennelName?: string;
  KennelShortName?: string;
  KennelIANATimezone?: string;
  EventNumber?: number;
  EventName?: string;
  EventStartDatetime?: string;
  Hares?: string;
  EventDescription?: string;
  IsCountedRun?: number;
  LocationOneLineDesc?: string;
  LocationStreet?: string;
  LocationCity?: string;
  LocationPostCode?: string;
  LocationCountry?: string;
  Latitude?: number;
  Longitude?: number;
  EventPriceForMembers?: number;
  /** HC's display template for the price: "£^", "NGN ^", "NT$ ^" ("^" is the amount). */
  CurrencySymbol?: string;
  DigitsAfterDecimal?: number;
}

/**
 * Fetch every upcoming HC run from hashruns.org. Best-effort: this is an
 * enrichment on top of the primary getEvents fetch, so any failure here must
 * not fail the whole scrape — callers record the miss in diagnosticContext
 * (never in `errors`), mirroring the FACEBOOK_HOSTED_EVENTS past-tab
 * best-effort convention. Used for three things:
 *   1. fields getEvents lacks (description, price, street), joined by
 *      PublicEventId — see `indexGlobalRuns`;
 *   2. each run's `ShortCode`, which its `sourceUrl` is built from;
 *   3. upcoming runs getEvents omits for some kennels (#2590/#2591: Newcastle
 *      H3's getEvents returns [] while hashruns.org lists 34 upcoming runs).
 */
async function fetchGlobalFutureRuns(): Promise<HCGlobalRun[]> {
  const url = `${GLOBAL_RUNS_URL}?isFuture=1&pageSize=${GLOBAL_RUNS_PAGE_SIZE}`;
  const res = await safeFetch(url, {
    headers: { "User-Agent": GLOBAL_RUNS_USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`hashruns.org global-runs returned HTTP ${res.status}`);
  }
  const json = (await res.json()) as { runs?: HCGlobalRun[] } | HCGlobalRun[];
  const rows = Array.isArray(json) ? json : (json.runs ?? []);
  if (!Array.isArray(rows)) {
    throw new Error("Unexpected hashruns.org global-runs response shape");
  }
  return rows.map(normalizeGlobalRun);
}

const UTF8 = new TextDecoder();
const LATIN1_RUN_RE = /[\u0080-ÿ]+/g;

/**
 * hashruns.org serves some text UTF-8-encoded twice: "Mannheimer StraÃe" for
 * "Straße", "ä¸­å±±è·¯" for 中山路. Re-decode each run of Latin-1-range
 * characters as UTF-8; a run that isn't valid UTF-8 (a real "é" or "£") is kept.
 */
export function repairMojibake(text: string): string {
  return text.replace(LATIN1_RUN_RE, (run) => {
    const decoded = UTF8.decode(Uint8Array.from(run, (c) => c.codePointAt(0) ?? 0));
    return decoded.includes("�") ? run : decoded;
  });
}

const GLOBAL_RUN_TEXT_FIELDS = [
  "EventName",
  "EventDescription",
  "Hares",
  "LocationOneLineDesc",
  "LocationStreet",
  "LocationCity",
  "LocationPostCode",
  "LocationCountry",
] as const;

/**
 * A global-runs row with its text repaired, and without a street that is really
 * a contact note ("Contact …@gmail.com for exact address", "Call to join +971…").
 */
export function normalizeGlobalRun(r: HCGlobalRun): HCGlobalRun {
  const out: HCGlobalRun = { ...r };
  for (const field of GLOBAL_RUN_TEXT_FIELDS) {
    const value = out[field];
    if (typeof value === "string") out[field] = repairMojibake(value);
  }
  const street = out.LocationStreet;
  if (street && (/\b(?:contact|call)\b/i.test(street) || scrubDescriptionPii(street) !== street)) {
    out.LocationStreet = undefined;
  }
  return out;
}

/**
 * Index global-runs rows by PublicEventId. Every row with a `PublicEventId` is
 * indexed, INCLUDING rows whose `EventDescription` is empty/blank — the caller
 * uses `Map.has()` to distinguish "row found, description explicitly blank"
 * (→ `null`, an explicit clear) from "row not found at all, or this whole
 * fetch failed" (→ `undefined`, preserve). Silently dropping blank-description
 * rows here would collapse that distinction and leave a description that was
 * removed at the source stuck on the canonical event forever, since
 * `undefined` never overwrites an existing value.
 */
export function indexGlobalRuns(rows: readonly HCGlobalRun[]): Map<string, HCGlobalRun> {
  const byId = new Map<string, HCGlobalRun>();
  for (const row of rows) {
    if (row.PublicEventId) byId.set(row.PublicEventId, row);
  }
  return byId;
}

/**
 * #2944/#3060: the member price from a global-runs row, in HC's own display
 * template ("£^" → "£5", "NGN ^" → "NGN 3,000", "£^" + 1.5 → "£1.50").
 * getEvents carries no price at all. A price of 0 means "not set" as often as
 * "free" (DA2B leaves it 0 on paid runs), so it returns undefined (preserve),
 * as does a missing template. The non-member price is left out: it is often
 * a data-entry slip (Sierra H4 30/230, OBH3 5/7000).
 */
export function formatHcPrice(run: HCGlobalRun): string | undefined {
  const amount = run.EventPriceForMembers;
  const template = run.CurrencySymbol?.trim();
  if (typeof amount !== "number" || amount <= 0 || !template?.includes("^")) return undefined;
  // A fractional amount keeps at least two decimals even when the row says 0 (7.5 → "7.50").
  const digits = Number.isInteger(amount) ? 0 : Math.min(Math.max(run.DigitsAfterDecimal ?? 2, 2), 3);
  const number = amount.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // Keep the template's own spacing ("NT$ ^"), but a letter code glued to the
  // amount ("TL^", "Kc^") reads better with a space.
  const [before, after = ""] = template.split("^");
  const glueBefore = /[a-z]$/i.test(before) ? " " : "";
  const glueAfter = /^[a-z]/i.test(after) ? " " : "";
  return `${before}${glueBefore}${number}${glueAfter}${after}`.trim();
}

// "No fees." in a run's own note beats the kennel's standing price.
const NO_FEE_RE = /\bno (?:fees?|hash ?cash)\b/i;

/** The run's cost: its formatted member price, unless its note says there is no fee. */
export function hcRunCost(run: HCGlobalRun): string | undefined {
  return NO_FEE_RE.test(run.EventDescription ?? "") ? undefined : formatHcPrice(run);
}

/** `value` without any trailing run of the given characters. */
function trimTrailingChars(value: string, chars: string): string {
  let end = value.length;
  while (end > 0 && chars.includes(value[end - 1])) end--;
  return value.slice(0, end);
}

function joinLocationParts(parts: (string | undefined)[]): string | undefined {
  const kept = parts.map((p) => p?.trim()).filter((p): p is string => !!p);
  return kept.length ? kept.join(", ") : undefined;
}

/** "Street, City, PostCode, Country" from a global-runs row, or "" when it has no street. */
function globalRunAddress(r: HCGlobalRun): string {
  return r.LocationStreet
    ? (joinLocationParts([r.LocationStreet, r.LocationCity, r.LocationPostCode, r.LocationCountry]) ?? "")
    : "";
}

/** Adapt a global-runs row to the getEvents shape `hcEventToRawEvent` consumes. */
export function globalRunToHcEvent(r: HCGlobalRun): HCEvent {
  return {
    publicEventId: r.PublicEventId,
    publicKennelId: r.PublicKennelId ?? "",
    kennelName: r.KennelName ?? "",
    kennelShortName: r.KennelShortName ?? "",
    kennelUniqueShortName: r.KennelSlug ?? "",
    eventName: r.EventName ?? "",
    eventNumber: r.EventNumber ?? 0,
    eventStartDatetime: r.EventStartDatetime ?? "",
    syncLat: r.Latitude as number,
    syncLong: r.Longitude as number,
    // hashruns.org place names sometimes end in a comma ("The Bodega,"), which
    // would compose as "The Bodega,, Westgate Road".
    locationOneLineDesc: trimTrailingChars(r.LocationOneLineDesc ?? "", ", "),
    resolvableLocation: globalRunAddress(r),
    hares: r.Hares ?? "",
    eventCityAndCountry: joinLocationParts([r.LocationCity, r.LocationCountry]) ?? "",
    isVisible: 1,
    isCountedRun: r.IsCountedRun ?? 1,
    daysUntilEvent: 0,
  };
}

/**
 * True when a global-runs row belongs to this single-kennel source. City-filter
 * sources (Tokyo) have no kennel key and never match.
 */
export function globalRunMatchesSource(r: HCGlobalRun, config: HarrierCentralConfig): boolean {
  if (config.publicKennelId) return r.PublicKennelId === config.publicKennelId;
  if (config.kennelUniqueShortName) return r.KennelSlug === config.kennelUniqueShortName;
  return false;
}

/**
 * Redact phone numbers and email addresses from HC's free-text "About this
 * run" description. It's authored by individual hares and sometimes carries a
 * hare-line phone number or personal email as day-of contact info (#2550
 * Algarve H3 sample explicitly includes a "hare-line contact number";
 * live-verified ~2.5% of populated descriptions carry a phone-shaped or
 * email-shaped token). Redact before storing — the merge pipeline has no
 * PII-scrubbing pass of its own for description text.
 *
 * Reuses `HARE_PII_RES` from `src/adapters/hare-pii.ts` — the same combined
 * pattern set the merge pipeline's `sanitizeHares` applies to every adapter's
 * `hares` field — rather than a hand-rolled North-America-only pattern. That
 * module's own regexes are global-only (kept private for `.test()`/`.exec()`
 * lastIndex safety) and its exported `scrubHarePii()` is shaped for
 * comma-joined hare-name lists (splits/rejoins on `,`/`;`), which would
 * mangle multi-paragraph prose — so this is a plain `.replace()` loop over
 * the same `HARE_PII_RES` array instead of calling `scrubHarePii()`.
 * `HARE_PII_RES` covers North American (3-3-4 / bare-10 / parenthesized),
 * international (E.164, e.g. "+44 7700 900123"), Korean domestic mobile
 * (e.g. "010-2354-1741"), and email — where the earlier NA-only pattern here
 * would have missed the international and Korean shapes.
 *
 * HC notes also carry numbers those shapes miss: national numbers with a
 * trunk 0 ("0630 686 059", "0919-991-406", "07484 150815"), numbers written
 * after a contact or payment word ("What's app 966 654 936", "Bangkok Bank,
 * 003-7102-100") and IBANs. Those are redacted here too.
 */
export function scrubDescriptionPii(text: string): string {
  let result = text;
  for (const re of HARE_PII_RES) {
    result = result.replace(re, "[redacted]");
  }
  return outsideUrls(result, (text) =>
    redactContactNumbers(
      text
        .replace(IBAN_RE, "[redacted]")
        .replace(TRUNK_PHONE_RE, (m) => (m.startsWith("0.") || digitCount(m) < 9 ? m : "[redacted]")),
    ),
  );
}

// Links keep their digits (map place ids, event ids).
const URL_RE = /https?:\/\/\S+/g;
// "BE67 3631 4948 1787"
const IBAN_RE = /\b[A-Z]{2}\d{2}(?: ?[A-Z\d]{4}){2,7}(?: ?[A-Z\d]{1,3})?\b/g;
// A national number with a trunk 0; 9+ digits, so a date like "01.05.2026" is kept.
const TRUNK_PHONE_RE = /(?<![\w.])0\d{1,4}(?:[ .-]?\d{2,4}){2,4}(?!\d)/g;

/** Apply `fn` to the text between links, leaving the links as they are. */
function outsideUrls(text: string, fn: (part: string) => string): string {
  let out = "";
  let last = 0;
  for (const url of text.matchAll(URL_RE)) {
    out += fn(text.slice(last, url.index)) + url[0];
    last = url.index + url[0].length;
  }
  return out + fn(text.slice(last));
}
// Words that introduce a contact or payment number; "What's app" splits into "app".
const CONTACT_WORDS = new Set([
  "whatsapp", "app", "phone", "tel", "mobile", "cell", "call", "text", "sms", "ring",
  "contact", "bank", "account", "acct",
]);
const WORD_RE = /[a-z]+/gi;
const CONTACT_NUMBER_RE = /\+?\d[\d ().-]{5,}\d/;
// How far after the word the number may start.
const CONTACT_WINDOW = 40;

function digitCount(value: string): number {
  return value.replace(/\D/g, "").length;
}

/** 7+ digits, and not a decimal coordinate ("47.4912883") or an ISO date. */
function isContactNumber(value: string): boolean {
  return digitCount(value) >= 7 && !/\d\.\d{4}/.test(value) && !/^\d{4}-\d{2}-\d{2}$/.test(value);
}

function redactContactNumbers(text: string): string {
  let out = "";
  let last = 0;
  for (const word of text.matchAll(WORD_RE)) {
    const from = word.index + word[0].length;
    if (from < last || !CONTACT_WORDS.has(word[0].toLowerCase())) continue;
    const number = CONTACT_NUMBER_RE.exec(text.slice(from, from + CONTACT_WINDOW + 30));
    if (!number || number.index > CONTACT_WINDOW || !isContactNumber(number[0])) continue;
    const start = from + number.index;
    out += `${text.slice(last, start)}[redacted]`;
    last = start + number[0].length;
  }
  return out + text.slice(last);
}

/** Length cap mirrors the GCal adapter's normalizeGCalDescription convention. */
const DESCRIPTION_MAX_LENGTH = 2000;

/** Shape of a single event from the Harrier Central getEvents response */
export interface HCEvent {
  publicEventId: string;
  publicKennelId: string;
  kennelName: string;
  kennelShortName: string;
  kennelUniqueShortName: string;
  eventName: string;
  eventNumber: number;
  eventStartDatetime: string; // "2026-04-27T19:15:00"
  syncLat: number;
  syncLong: number;
  locationOneLineDesc: string;
  resolvableLocation: string;
  hares: string;
  eventCityAndCountry: string;
  isVisible: number;
  isCountedRun: number;
  daysUntilEvent: number;
  searchText?: string;
  kennelLogo?: string;
  eventGeographicScope?: number;
  eventChatMessageCount?: number;
  kenPublishToGoogleCalendar?: number;
}

/** Config shape for HARRIER_CENTRAL sources stored in Source.config */
export interface HarrierCentralConfig {
  /** Filter by city name (e.g., "Tokyo", "Seattle") */
  cityNames?: string;
  /** Filter by kennel unique short name (e.g., "TH3") */
  kennelUniqueShortName?: string;
  /** Filter by public kennel GUID */
  publicKennelId?: string;
  /** Default kennel tag for single-kennel sources */
  defaultKennelTag?: string;
  /** Kennel patterns for multi-kennel sources: [["regex", "kennelTag"], ...] */
  kennelPatterns?: [string, string][];
  /**
   * Human-readable fallback when an event's `eventName` is empty or matches
   * `staleTitleAliases`. Combined with `eventNumber` to produce e.g.
   * "Tokyo H3 Trail #2580". Mirrors the GCal `defaultTitle` pattern. (#1166)
   */
  defaultTitle?: string;
  /**
   * Title strings (case-insensitive, trimmed) that aren't real trail names —
   * typically neighborhood / station names that surface from kennels who use
   * the location field as a working title (Tokyo H3: "Ikebukuro", "Akabane").
   * Matched events have title replaced by `${defaultTitle} #${eventNumber}`,
   * or cleared to undefined when no defaultTitle is configured. (#1166)
   */
  staleTitleAliases?: readonly string[];
  /**
   * Suppress the HC `eventNumber → runNumber` mapping for this source. Some
   * kennels (Manchester H3, #2654) haven't set per-event numbers in HC, so the
   * API returns the kennel's *current* run number on every upcoming row — which
   * would stamp several distinct trails with the same "#N" and display a wrong
   * run number that accumulates on every scrape. When true, `runNumber` is left
   * undefined (the merge preserves any real number from another source rather
   * than asserting the stale one). Leave off for kennels whose HC numbers are
   * genuine. Title synthesis still uses the raw eventNumber, which is harmless
   * for such kennels because their events carry real names (no synthesis fires).
   */
  suppressRunNumber?: boolean;
  /**
   * Regex strings (case-insensitive) applied in sequence as
   * `title.replace(re, "")` to `eventName` before staleness detection —
   * mirrors the `titleStripPatterns` knob on the GCal and FACEBOOK_HOSTED_EVENTS
   * adapters. `staleTitleAliases` is a literal allow-list and can't express
   * drifting shapes like bare run numbers (every future number is a new
   * literal). Opt-in — off by default, no effect on kennels that don't set
   * it. After stripping, a remainder that is empty OR a bare run number
   * (optionally "#"-prefixed; stale for every kennel since #3021) falls
   * through to `${defaultTitle} #${eventNumber}` synthesis; a real theme
   * survives unchanged. See #2657 (Douliu H3: bare "194"/"#159" drift,
   * "DH3 #N -" prefixes).
   */
  titleStripPatterns?: string[];
  /**
   * Regexes (case-insensitive, `^` at each line) whose capture is the on-after venue in the run's
   * note (#3882 Hamburg: "On After at 17:00:" over the venue), as the Facebook and iCal settings.
   */
  onAfterPatterns?: string[];
}

/** Matches a title that, after stripping, is nothing but a run number (see `titleStripPatterns`). */
const BARE_RUN_NUMBER_RE = /^#?\d+$/;

/**
 * #2549 Algarve H3: HC's own "hare not yet assigned" placeholder title (e.g.
 * "Run 2179 - Need Hare", "Run 2182 - NEED HARE") passes through this adapter
 * verbatim — it isn't a `staleTitleAliases` match and doesn't equal hares/
 * location — but the shared merge-pipeline title sanitizer (`ADMIN_TITLE_PATTERNS`
 * in merge.ts, specifically `/need\s+(?:a\s+)?hares?/i`) treats "need (a)
 * hare(s)" phrasing as administrative boilerplate across EVERY adapter and
 * nulls it. merge.ts then synthesizes the generic "<Kennel> Trail #N" default,
 * which drops the "still needs a hare" signal HC's own placeholder carried —
 * worse than showing the source's text (live-verified against #2179/#2180 and
 * their live successors #2182/#2183/#2185, 2026-08-12). Rewriting the phrase
 * to "hare TBD" keeps the same signal in a shape the shared filter doesn't
 * match, so it survives to the event card instead of being replaced. Scoped
 * to the literal "need (a) hare(s)" word order (HC's own text) — the reversed
 * "hares needed" CTA-spam shape is untouched and still nulled as before.
 */
const NEED_HARE_RE = /\bneed(?:s)?\s+(?:a\s+)?hares?\b/i;
function rewriteNeedHarePlaceholder(title: string): string {
  return title.replace(NEED_HARE_RE, "hare TBD");
}

/**
 * Harrier Central adapter — fetches events from the Harrier Central public REST API.
 *
 * This is a config-driven adapter (like GOOGLE_CALENDAR or MEETUP):
 * - One adapter class handles all HARRIER_CENTRAL sources
 * - Each Source record specifies which kennels/cities to fetch via Source.config
 * - Token generation uses a time-based SHA-256 HMAC (reverse-engineered from hashruns.org)
 */
export class HarrierCentralAdapter implements SourceAdapter {
  type = "HARRIER_CENTRAL" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const config = (source.config ?? {}) as HarrierCentralConfig;
    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const fetchStart = Date.now();

    // Build the API request body
    const accessToken = generateAccessToken("getEvents");
    const body: Record<string, string> = {
      publicHasherId: PUBLIC_HASHER_ID,
      accessToken,
      queryType: "getEvents",
    };

    if (config.cityNames) body.cityNames = config.cityNames;
    if (config.kennelUniqueShortName) body.kennelUniqueShortName = config.kennelUniqueShortName;
    if (config.publicKennelId) body.publicKennelIds = config.publicKennelId; // API param is plural

    // Fetch events from the API
    let hcEvents: HCEvent[];
    try {
      const res = await safeFetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const msg = `Harrier Central API returned HTTP ${res.status}`;
        errorDetails.fetch = [{ url: API_URL, status: res.status, message: msg }];
        return { events: [], errors: [msg], errorDetails };
      }

      const json = await res.json() as unknown;
      // API returns [[...events...]] — array wrapped in array
      const outerArray = json as unknown[][];
      if (!Array.isArray(outerArray) || !Array.isArray(outerArray[0])) {
        const msg = "Unexpected API response shape — expected [[events]]";
        errorDetails.fetch = [{ url: API_URL, message: msg }];
        return { events: [], errors: [msg], errorDetails };
      }

      hcEvents = outerArray[0] as HCEvent[];

      // Check for API errors (error objects have errorType field)
      if (hcEvents.length > 0 && "errorType" in hcEvents[0]) {
        const err = hcEvents[0] as unknown as { errorTitle: string; errorUserMessage: string };
        const msg = `Harrier Central API error: ${err.errorTitle} — ${err.errorUserMessage}`;
        errorDetails.fetch = [{ url: API_URL, message: msg }];
        return { events: [], errors: [msg], errorDetails };
      }
    } catch (err) {
      const msg = `Harrier Central API fetch error: ${err}`;
      errorDetails.fetch = [{ url: API_URL, message: msg }];
      return { events: [], errors: [msg], errorDetails };
    }

    // HC API returns all future events; days only limits post-fetch filtering
    const days = options?.days ?? source.scrapeDays ?? 365;
    const { maxDate } = buildDateWindow(days);

    // Pre-compile kennel patterns once (avoid per-event RegExp allocation)
    const compiledPatterns = config.kennelPatterns?.map(([pattern, tag]) => {
      try { return [new RegExp(pattern, "i"), tag] as const; }
      catch { return null; }
    }).filter((p): p is [RegExp, string] => p !== null);

    // #2626/#2569/#2553/#2550/#2539: getEvents (above) carries no description,
    // price or run short code, so those (and so `sourceUrl`) come from a second,
    // best-effort fetch of the hashruns.org global-runs feed. A failure here must
    // not fail the primary scrape — record it in diagnosticContext (not `errors`)
    // and leave those fields undefined, same convention as the
    // FACEBOOK_HOSTED_EVENTS past-tab fetch.
    let globalRuns: HCGlobalRun[] = [];
    let descriptionFetchError: string | undefined;
    try {
      globalRuns = await fetchGlobalFutureRuns();
    } catch (err) {
      descriptionFetchError = String(err);
    }
    const globalRunsById = indexGlobalRuns(globalRuns);

    // Convert HC events to RawEventData
    const ctx = { maxDate, compiledPatterns, globalRunsById };
    const seenIds = new Set<string>();
    for (const hcEvent of hcEvents) {
      seenIds.add(hcEvent.publicEventId);
      const raw = hcEventToRawEvent(hcEvent, config, ctx);
      if (raw) events.push(raw);
    }

    // #2590/#2591: getEvents silently omits some kennels' upcoming runs that
    // hashruns.org still lists (Newcastle H3: [] vs 34). Add those rows for
    // this source's own kennel, mapped through the same rules.
    const today = new Date().toISOString().slice(0, 10);
    let globalRunsAdded = 0;
    for (const run of globalRuns) {
      if (seenIds.has(run.PublicEventId) || !globalRunMatchesSource(run, config)) continue;
      if (!run.EventStartDatetime || run.EventStartDatetime.slice(0, 10) < today) continue;
      seenIds.add(run.PublicEventId);
      const raw = hcEventToRawEvent(globalRunToHcEvent(run), config, ctx);
      if (raw) {
        events.push(raw);
        globalRunsAdded++;
      }
    }

    return {
      events,
      errors,
      ...(hasAnyErrors(errorDetails) ? { errorDetails } : {}),
      diagnosticContext: {
        fetchDurationMs: Date.now() - fetchStart,
        apiEventsReturned: hcEvents.length,
        eventsEmitted: events.length,
        descriptionsIndexed: globalRunsById.size,
        globalRunsAdded,
        ...(descriptionFetchError ? { descriptionFetchError } : {}),
      },
    };
  }
}

/**
 * Map one HC event to RawEventData (null = skip). Shared by the live
 * `fetch()` loop and the hashruns.org global-runs history backfill
 * (scripts/backfill-hc-global-runs-gaps.ts), so past runs recovered from the
 * archive go through exactly the same title / hare / location / coord rules.
 */
export function hcEventToRawEvent(
  hcEvent: HCEvent,
  config: HarrierCentralConfig,
  ctx: {
    maxDate?: Date;
    compiledPatterns?: readonly [RegExp, string][];
    globalRunsById: ReadonlyMap<string, HCGlobalRun>;
  },
): RawEventData | null {
  const { maxDate, compiledPatterns, globalRunsById } = ctx;
  if (!hcEvent.eventStartDatetime) return null;
  if (!hcEvent.isVisible) return null;

  // Timestamps lack TZ offset (e.g., "2026-04-27T19:15:00"); date/time extraction
  // via slice/regex is TZ-safe — only this maxDate comparison uses new Date()
  if (maxDate && new Date(hcEvent.eventStartDatetime) > maxDate) return null;

  const kennelTag = resolveKennelTag(hcEvent, config, compiledPatterns);
  if (!kennelTag) return null;

  const dateStr = hcEvent.eventStartDatetime.slice(0, 10); // "YYYY-MM-DD"
  const startTime = parseHcStartTime(hcEvent.eventStartDatetime, hcEvent.eventName);
  const globalRun = globalRunsById.get(hcEvent.publicEventId);
  const runNumberSource = countedEventNumber(hcEvent);

  let hares = stripPlaceholderHares(hcEvent.hares);
  // #2572: a kennel that gives only a what3words / maps link (DAFT H3) has
  // the bare URL as its "location". The merge pipeline's location sanitizer
  // drops URL-shaped text, so route it to locationUrl instead of losing it.
  const { location, locationUrl } = composeHcLocationWithUrl(
    hcEvent.locationOneLineDesc,
    resolvableWithGlobalAddress(hcEvent.locationOneLineDesc, hcEvent.resolvableLocation, globalRun),
    hcEvent.eventCityAndCountry,
  );

  // Data-entry safety net: when a kennel user pastes the same text into
  // both the hare and location slots (observed on Tokyo H3 #2578, where
  // both fields came back as "JR Keihintohoku line"), the hare slot is
  // almost certainly the wrong one — you don't name a hare after a
  // subway line. Null the hare but keep location; if the location text
  // is also bad, the separate location-quality audit rules will flag
  // it without this adapter erasing a potentially-valid value. See #521.
  // #1642 extension: also strip when the hare text is a prefix/substring
  // of the location AND looks address-shaped (contains a comma, a
  // street-type token, or a leading street number). SG Sunday H3 #798
  // had hares "Swiss Club Road, dead end old Turf City" and location
  // "Swiss Club Road, dead end old Turf City, Singapore" — the location
  // is just the hares value with ", Singapore" appended, but exact-match
  // didn't catch it.
  if (hares && location && haresLooksLikeLocation(hares, location)) {
    hares = undefined;
  }
  // #2408 Tokyo #2591: the hare slot byte-equals the raw venue/neighborhood
  // ("Azabujuban"). The composed-location check above misses it (a single
  // word with no address signals isn't caught once ", Tokyo, Japan" is
  // appended), so compare against the raw place text too.
  if (hares && haresEqualsRawPlace(hares, hcEvent.locationOneLineDesc, hcEvent.resolvableLocation)) {
    hares = undefined;
  }

  // When HC's geocoder fails it returns the placeName verbatim as
  // resolvableLocation and falls back to a region-default lat/lng (e.g.
  // 35.685, 139.751 — the Imperial Palace area — for any un-geocoded
  // Tokyo event, ~10 km from the actual meeting point). Drop those
  // coords and let the merge pipeline geocode from the place text +
  // kennel country bias instead. The match is intentionally
  // case-insensitive on trimmed values to catch the common form (#957).
  // A URL-only venue (w3w link) is not a geocoder failure: HC resolved it
  // to real coords, so keep them (the link alone can't be geocoded).
  const dropApiCoords =
    !locationUrl &&
    hcGeocodeFailed(hcEvent.locationOneLineDesc, hcEvent.resolvableLocation);

  // #2626/#2569/#2553/#2550/#2539: no global-runs row → undefined (preserve);
  // a blank or placeholder note → null (clear); else the scrubbed note.
  const description = globalRun ? hcDescription(globalRun.EventDescription) : undefined;

  let title = applyTitleFallback(hcEvent.eventName, runNumberSource, config, hcEvent.eventNumber);
  // #2409 Tokyo #2583: the source stored the hare's hash name ("Back Door
  // Hoe") as BOTH the title and the hares field; #2591 stored the
  // neighborhood ("Azabujuban") as both title and venue. A title that
  // byte-equals the hares or the raw venue is never a real run title —
  // re-route through the stale-title fallback ("<defaultTitle> #N", or
  // undefined → merge synthesizes "<Kennel> Trail #N"). hares is kept.
  // The title's whitespace is collapsed, so compare the raw slots the same way.
  if (
    title &&
    (eqTrimLc(title, collapseWhitespace(hares)) ||
      eqTrimLc(title, collapseWhitespace(hcEvent.locationOneLineDesc)) ||
      eqTrimLc(title, collapseWhitespace(hcEvent.resolvableLocation)))
  ) {
    title = staleTitleFallback(runNumberSource, config);
  }

  const onAfter = description
    ? onAfterFromPatterns(description, compilePatterns(config.onAfterPatterns ?? []))
    : undefined;

  return {
    date: dateStr,
    kennelTags: [kennelTag],
    title,
    description,
    ...(onAfter === undefined ? {} : { onAfter }),
    // #2944/#3060: the per-run member price (undefined = preserve).
    cost: globalRun ? hcRunCost(globalRun) : undefined,
    sourceUrl: buildHashrunsPermalink(globalRun),
    // Socials / "drinking practices" come back as eventNumber=0 (and uncounted
    // runs are mapped to 0 above). Map that sentinel to null (explicit clear)
    // and positive values to the number; anything else stays undefined so the
    // merge UPDATE path preserves an existing runNumber on partial HC payloads
    // (#892). `suppressRunNumber` opts a kennel out entirely when HC returns a
    // stale current-number on every row (Manchester, #2654) → undefined =
    // preserve, never assert.
    runNumber: config.suppressRunNumber
      ? undefined
      : normalizeHcEventNumber(runNumberSource),
    startTime,
    hares,
    location,
    ...(locationUrl ? { locationUrl } : {}),
    latitude: dropApiCoords ? undefined : (hcEvent.syncLat != null ? hcEvent.syncLat : undefined),
    longitude: dropApiCoords ? undefined : (hcEvent.syncLong != null ? hcEvent.syncLong : undefined),
    // Tell the merge pipeline to bypass its existingCoords cache and
    // re-geocode this event — without this signal, canonical events
    // already storing HC's bad fallback pin would never be corrected
    // because HC events have locationUrl === null and the cache short-
    // circuit keys on (locationUrl unchanged + stored coords present).
    // See #957 codex review.
    ...(dropApiCoords ? { dropCachedCoords: true } : {}),
    ...(saysCalledOff(hcEvent.eventName, description) ? { calledOff: true } : {}),
  };

}

/**
 * Harrier Central has no cancelled status: kennels type it into the run's name
 * ("Cancelled - Day of the Dead Hash") or make it the first line of its
 * description.
 */
function saysCalledOff(name: string | undefined, description: string | null | undefined): boolean {
  return isCalledOff(name ?? "") || isMarkedCancelled([], [(description ?? "").trimStart().split("\n", 1)[0]]);
}

/**
 * "HH:MM" from HC's naive local timestamp. #3071: HC stores 00:00 when a kennel
 * never set a time (away weekends, festivals, Lyon H3 #29), so that is null
 * (no time) unless the run's name says it really starts at midnight.
 */
export function parseHcStartTime(
  datetime: string,
  eventName: string | undefined,
): string | null | undefined {
  const time = /T(\d{2}:\d{2})/.exec(datetime)?.[1];
  if (time === "00:00" && !/midnight/i.test(eventName ?? "")) return null;
  return time;
}

// Notes that only say a note is missing ("TBC", "??", BLHHH's literal "Description").
const PLACEHOLDER_DESCRIPTIONS = new Set(["tbc", "tbd", "tba", "?", "??", "???", "n/a", "description"]);
// hashruns.org's past archive swaps older notes for this notice.
const ARCHIVE_NOTICE_RE = /^<?event descriptions are not available/i;

/**
 * Scrubbed, capped description; null when the source row's note is blank or a
 * placeholder (an explicit clear, see the tri-state in `hcEventToRawEvent`);
 * undefined (preserve) for the archive's "not available" notice, which says
 * nothing about the run.
 */
export function hcDescription(text: string | undefined): string | null | undefined {
  const trimmed = text?.trim();
  if (trimmed && ARCHIVE_NOTICE_RE.test(trimmed)) return undefined;
  if (!trimmed || PLACEHOLDER_DESCRIPTIONS.has(trimTrailingChars(trimmed.toLowerCase(), ".!"))) return null;
  return scrubDescriptionPii(trimmed).trim().substring(0, DESCRIPTION_MAX_LENGTH) || null;
}

// resolvableLocation is a bare coordinate pair for venues Harrier Central
// couldn't geocode — not useful as user-facing text.
const COORDS_ONLY_RE = /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/;

/**
 * #2981 Abuja #817: getEvents sometimes gives only a pin (bare coordinates) or
 * nothing as `resolvableLocation`, while hashruns.org holds the street and
 * city ("Independence Avenue, Abuja"). Use that address only when getEvents
 * has no text of its own and the place doesn't already name the street
 * (Barbados: place "Isolation Road Saint Andrew"); a real or geocode-failed
 * resolvable is kept as is.
 */
function resolvableWithGlobalAddress(
  place: string | undefined,
  resolvable: string | undefined,
  globalRun: HCGlobalRun | undefined,
): string | undefined {
  const own = stripPlaceholderLocation(resolvable);
  const street = globalRun?.LocationStreet?.trim().toLowerCase();
  if (!globalRun || !street || (own && !COORDS_ONLY_RE.test(own))) return resolvable;
  return place?.toLowerCase().includes(street) ? resolvable : globalRunAddress(globalRun);
}

/**
 * Trim input and drop padded/case-variant "TBA" placeholders. Must run BEFORE
 * any merge-path comparison so " TBA ", "tba\n", etc. don't survive as a
 * defined string and overwrite a valid existing value via the UPDATE path.
 */
function stripTba(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && !/^tba$/i.test(trimmed) ? trimmed : undefined;
}

// Harrier Central appends a system entry — "Placeholder user for visitors /
// virgins for <KennelName>" — to the comma-joined hares string for kennels that
// pre-create biweekly slots (Lisbon H3 #1017, #2220). It is not a real hare and
// must not leak into haresText. Split the comma-joined value, drop placeholder
// entries, and rejoin; returns undefined when nothing real remains.
const PLACEHOLDER_HARE_RE = /\bplaceholder user\b/i;
// Whole-value stand-ins kennels type instead of a name (Abuja H3, #2792).
const GENERIC_HARE_VALUES = new Set(["many", "hare", "hares", "the hare", "the hares"]);
function stripPlaceholderHares(value: string | undefined): string | undefined {
  const trimmed = stripTba(value);
  if (!trimmed || GENERIC_HARE_VALUES.has(trimmed.toLowerCase())) return undefined;
  // Fast path: no placeholder present → return the trimmed value byte-for-byte
  // (identical to the old stripTba behavior). Re-joining unconditionally would
  // normalize comma spacing ("A,B" → "A, B") and re-fingerprint every HC
  // multi-hare event on the first post-deploy scrape (hares is in the RawEvent
  // fingerprint — see pipeline/fingerprint.ts). Only the rare placeholder case
  // pays the split/rejoin.
  if (!PLACEHOLDER_HARE_RE.test(trimmed)) return trimmed;
  const kept = trimmed
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s && !PLACEHOLDER_HARE_RE.test(s));
  return kept.length ? kept.join(", ") : undefined;
}

// Placeholder location strings that HC surfaces when a kennel hasn't set a real
// venue (per-run venues announced day-of). They are NOT geocodable, so HC's
// accompanying syncLat/syncLong are its region-default fallback pin — the same
// "bad coords" case as the place===resolvable duplicate below. Treated as
// geocode failures so the merge pipeline re-geocodes from the kennel's region
// centroid instead of storing the fake pin, AND dropped from the composed
// location text (composeHcLocation) so the placeholder never reaches the UI or
// the geocoder as meaningless input. Lisbon H3 ("No location provided", "TBD",
// "ANNOUNCED LATER via Hares") motivated this; "tbc"/"to be confirmed"/"to be
// announced" are included pre-emptively (ubiquitous on UK/Ireland HC kennels).
// Set lookup (not regex) keeps Sonar S5843/S5852 clear.
const GEOCODE_FAIL_SENTINELS = new Set([
  "tbd",
  "tbc",
  "to be determined",
  "to be confirmed",
  "to be announced",
  "no location provided",
  "announced later via hares",
]);

function isGeocodeSentinel(value: string | undefined): boolean {
  return value ? GEOCODE_FAIL_SENTINELS.has(value.trim().toLowerCase()) : false;
}

/** Trimmed value with TBA *and* placeholder sentinels dropped to undefined. */
function stripPlaceholderLocation(value: string | undefined): string | undefined {
  const trimmed = stripTba(value);
  return isGeocodeSentinel(trimmed) ? undefined : trimmed;
}

// Street-type tokens used by haresLooksLikeLocation to flag address-shaped
// haresText. Stored as a Set + word-split (rather than a long regex
// alternation) to keep Sonar S5843 regex complexity low and let us extend
// the list without touching parse code.
//
// Intentionally narrower than a full USPS abbreviation table: "park" and
// "court" are common in hash names (Park, Park Avenue Slut, Just Court),
// "way" appears in nicknames, and bare directionals (N/S/E/W) are too
// short. Stick to terms that are unambiguous as road suffixes.
const ADDRESS_TOKENS = new Set([
  "road", "rd",
  "street", "st",
  "avenue", "ave",
  "lane", "ln",
  "drive", "dr",
  "boulevard", "blvd",
  "highway", "hwy",
]);

function hasAddressToken(text: string): boolean {
  for (const token of text.toLowerCase().split(/[\s,]+/)) {
    if (token && ADDRESS_TOKENS.has(token)) return true;
  }
  return false;
}

/**
 * #521 + #1642: detect when the source pasted address/location text into
 * the Hares slot. Trigger shapes (intentionally narrow — false positives
 * silently nullify real hare data):
 *
 *  1. Exact case-insensitive match of hares against location (Tokyo
 *     #2578 reproduction).
 *  2. Hares is a substring of location AND has TWO independent address
 *     signals — the substring inclusion alone is not enough. Real hare
 *     names like "Park" or "George Park" routinely substring-match
 *     legitimate location text ("Central Park", "George Park Bar")
 *     without being addresses.
 *
 *     Address signals counted: presence of a comma; leading digit (street
 *     number); contains a narrow street-type token (Road/St/Ave/Lane/
 *     Drive/Blvd/Hwy). Requiring two means a bare "Park" / "Court" / etc.
 *     never trips the heuristic, but the SG Sunday H3 #798 case ("Swiss
 *     Club Road, dead end old Turf City" — comma + "Road") still does.
 */
function haresLooksLikeLocation(hares: string, location: string): boolean {
  const h = hares.trim().toLowerCase();
  const l = location.trim().toLowerCase();
  if (!h || !l) return false;
  if (h === l) return true;
  if (!l.includes(h)) return false;
  // #2021: the location is exactly the hares value plus a trailing
  // comma-separated suffix (the appended eventCityAndCountry). SG Sunday H3
  // #799 had hares "CO Blk 317A Jurong East Str 31" and location
  // "CO Blk 317A Jurong East Str 31, Singapore" — zero road-token signals
  // (neither "blk" nor "str" are in ADDRESS_TOKENS), so the heuristic below
  // missed it. Requiring the hares to be multi-word keeps single-word hash
  // names ("Park", "George") safe: a multi-word hare being an exact
  // comma-prefix of its own venue is effectively impossible.
  if (h.includes(" ") && l.startsWith(h + ",")) return true;
  let signals = 0;
  if (h.includes(",")) signals++;
  if (/^\d/.test(h)) signals++;
  if (hasAddressToken(h)) signals++;
  return signals >= 2;
}

/**
 * Map HC eventNumber to RawEvent.runNumber tri-state:
 *   0        → null      (explicit clear: social / drinking practice)
 *   positive → number    (normal run)
 *   other    → undefined (preserve existing value through merge)
 */
function normalizeHcEventNumber(n: number | undefined | null): number | null | undefined {
  if (n === 0) return null;
  if (typeof n === "number" && n > 0) return n;
  return undefined;
}

/**
 * #3116: an uncounted run (IsCountedRun 0: a drinking practice, an away weekend)
 * carries a number that belongs to another run or to none, so it counts as 0:
 * no run number and no numbered title.
 */
function countedEventNumber(event: HCEvent): number {
  return event.isCountedRun === 0 ? 0 : event.eventNumber;
}

/**
 * The run's own page on hashruns.org: `/<kennelSlug>/<shortCode>`.
 *
 * Never `/<kennelSlug>/<runNumber>`: that names a number, not a run. Inserting
 * a run renumbers the later ones, so a stored link then showed another run
 * (Tokyo H3, Dec 2026). The short code stays with the run and redirects to its
 * current page, so uncounted runs and `suppressRunNumber` kennels get one too.
 *
 * Only global-runs carries the code. Without a row (failed fetch, run not
 * listed there) this is undefined, so the merge keeps the stored link; falling
 * back to the number would swap the link back and forth.
 */
export function buildHashrunsPermalink(run: HCGlobalRun | undefined): string | undefined {
  if (!run?.KennelSlug || !run.ShortCode) return undefined;
  return `https://www.hashruns.org/${encodeURIComponent(run.KennelSlug)}/${encodeURIComponent(run.ShortCode)}`;
}

/**
 * Detect HC API geocode failure: when `resolvableLocation` is just a verbatim
 * copy of `locationOneLineDesc` (case-insensitive after trim, both non-empty
 * and not TBA), the upstream API failed to resolve a real address and the
 * accompanying `syncLat`/`syncLong` are HC's region-default fallback coords.
 * Used to gate dropping the API coords so the merge pipeline can geocode from
 * place text + kennel country bias instead. See #957.
 */
export function hcGeocodeFailed(
  placeName: string | undefined,
  resolvable: string | undefined,
): boolean {
  const place = stripTba(placeName);
  const full = stripTba(resolvable);
  // A placeholder sentinel in either field means HC has no real venue (e.g.
  // an empty place + resolvable "No location provided"); its coords are the
  // region-default pin. Check before the both-non-empty guard so placeholder
  // rows with an empty place still drop their coords.
  if (isGeocodeSentinel(place) || isGeocodeSentinel(full)) return true;
  if (!place || !full) return false;
  return place.trim().toLowerCase() === full.trim().toLowerCase();
}

/**
 * Apply title fallback rules from HarrierCentralConfig.
 *
 * Returns the synthesized "{defaultTitle} #{eventNumber}" when:
 *   - eventName is empty/missing OR matches a `staleTitleAliases` entry, AND
 *   - `defaultTitle` is configured AND `eventNumber > 0`.
 * Returns `undefined` when an alias matches but no `defaultTitle` is set
 * (so the canonical event renders via UI's run-number fallback).
 * Otherwise returns the trimmed `eventName` unchanged.
 *
 * #1166 — Tokyo H3 surfaces neighborhood names ("Ikebukuro", "Akabane") as
 * eventName; this lets the source seed a fixed list of placeholder strings
 * to substitute without touching adapter code each time a new one appears.
 */
// Trim trailing separators a source occasionally leaves when a title subfield is
// blank: "…Anniversary |" (Shanghai H3 #2194), the trailing-dash (#756) and
// trailing-colon (#1060) family. Single char class + `+` anchored to `$` →
// linear in input length. Terminal-only: titles ending in "!"/"?" are untouched.
const TITLE_SEPARATOR_TAIL_RE = /[\s|,:–—-]+$/; // NOSONAR S5852 — single char class anchored to `$`, no alternation
function stripTrailingTitleSeparators(value: string | undefined): string | undefined {
  if (!value) return value;
  return value.replace(TITLE_SEPARATOR_TAIL_RE, "").trim() || undefined;
}

/**
 * #2408 Tokyo #2591: the source pasted the neighborhood/station name into the
 * hares slot, byte-equal to the raw venue ("Azabujuban" in hares, title AND
 * location). `haresLooksLikeLocation` compares against the *composed* location
 * ("Azabujuban, Tokyo, Japan"), which a bare single-word place doesn't trip (no
 * address signals). Catch the exact-match-to-raw-place case here.
 */
function haresEqualsRawPlace(
  hares: string,
  placeName: string | undefined,
  resolvable: string | undefined,
): boolean {
  return eqTrimLc(hares, placeName) || eqTrimLc(hares, resolvable);
}

function collapseWhitespace(value: string | undefined): string | undefined {
  return value?.replace(/\s+/g, " ");
}

/** Stale-title fallback — "<defaultTitle> #N" when configured, else undefined.
 *  Shared by applyTitleFallback and the #2409 title-equals-hares/place guard. */
function staleTitleFallback(
  eventNumber: number | undefined | null,
  config: HarrierCentralConfig,
): string | undefined {
  if (config.defaultTitle && typeof eventNumber === "number" && eventNumber > 0) {
    return `${config.defaultTitle} #${eventNumber}`;
  }
  return undefined;
}

/**
 * `eventNumber` builds the "<defaultTitle> #N" fallback (0 for an uncounted run,
 * so no number); `listedNumber` is the number HC shows on the run, even an
 * uncounted one, so a title that only repeats it ("#2195") still counts as stale.
 */
export function applyTitleFallback(
  eventName: string | undefined,
  eventNumber: number | undefined | null,
  config: HarrierCentralConfig,
  listedNumber: number | undefined | null = eventNumber,
): string | undefined {
  // #2946: HC names can hold line breaks and doubled spaces ("Another Mystery
  // Tour from\nDevon A2BH3"); a title is one line.
  let trimmed = stripTrailingTitleSeparators(collapseWhitespace(eventName));

  // #2657: opt-in regex strip (e.g. Douliu's "DH3 #N -" prefix). Applied only
  // when explicitly configured — no effect on the ~35 other HC kennels.
  if (trimmed && config.titleStripPatterns?.length) {
    let stripped = trimmed;
    for (const re of compilePatterns(config.titleStripPatterns, "i")) {
      stripped = stripped.replace(re, "").trim();
    }
    trimmed = stripped || undefined;
  }

  if (trimmed) trimmed = rewriteNeedHarePlaceholder(trimmed);

  const aliases = config.staleTitleAliases;
  // A title that is only the run's own number never names a trail (#3021
  // Barbados: "2360", "2361"). With titleStripPatterns set (#2657 Douliu) any
  // bare number left after stripping is stale; otherwise a different number
  // ("2027" for a New Year run) may be a real name and is kept.
  const bareNumber =
    !!trimmed &&
    BARE_RUN_NUMBER_RE.test(trimmed) &&
    (!!config.titleStripPatterns?.length || Number(trimmed.replace("#", "")) === listedNumber);
  const isStale =
    !trimmed ||
    bareNumber ||
    (aliases?.some((a) => a.trim().toLowerCase() === trimmed!.toLowerCase()) ?? false);

  if (!isStale) return trimmed || undefined;

  return staleTitleFallback(eventNumber, config);
}

/**
 * Compose a location string from HC's two location fields.
 *
 * `locationOneLineDesc` is typically the venue/place name ("Iron Horse Tavern").
 * `resolvableLocation` is the full street address when set
 * ("140 High Street, Morgantown, 26505-5413, WV, United States"), but for
 * kennels without a geocoded venue it's either a bare coordinate pair
 * ("35.713..., 139.704...") or a duplicate of the place name.
 *
 * Prefer "{place}, {full address}" when both fields carry real, distinct data
 * so hashers get street-level context in addition to the venue name (#907).
 *
 * `cityCountry` is `eventCityAndCountry` from the HC payload (e.g. "Tokyo, Japan").
 * Appended ONLY when HC's geocoder failed (place === resolvable) AND the
 * city/country isn't already present in the place text. Gives the merge-
 * pipeline geocoder enough context to resolve a transit-prose place like
 * "JR Keihintohoku line, Akabane station, North Exit" to the correct city
 * instead of falling back to a region-default pin (#1167).
 */
// #2376 Bandung: some kennels paste the run title into HC's free-text venue
// field ("BHHH2 Run 2288 at Gd. Abadi, Lembang", "BHHH2 Run 2292: Gd. BHHH2,
// Panorama, Lembang") — sometimes with a WRONG run number glued on (#2298 stored
// "Run 2292" on run #2298). Strip a leading "[code] Run <digits> at|:" prefix so
// only the venue remains. Only fires when the place literally starts with that
// shape, so a real venue is untouched. ReDoS-safe: no `\s*` adjacent to the
// at/colon alternation.
const RUN_TITLE_LOCATION_PREFIX_RE = /^(?:\S+\s+)?run\s+\d+(?:\s+at\b|:)\s*/i; // NOSONAR S5852/S5843 — bounded, single quantifiers, no overlapping alternation
function stripRunTitleLocationPrefix(place: string | undefined): string | undefined {
  if (!place) return place;
  // When the venue was ONLY the run-title prefix (nothing after it), return
  // undefined rather than the original bad string — composeHcLocation then falls
  // back to the resolvable address instead of storing "Run 2288 at".
  return place.replace(RUN_TITLE_LOCATION_PREFIX_RE, "").trim() || undefined;
}

export function composeHcLocation(
  placeName: string | undefined,
  resolvable: string | undefined,
  cityCountry?: string | undefined,
): string | undefined {
  // Drop TBA *and* placeholder sentinels ("No location provided", "TBD", etc.)
  // so a non-venue never reaches event.location — otherwise the merge path
  // stores it verbatim and the geocoder treats it as meaningless text (the
  // Lisbon H3 case). Leaving it undefined lets the event render unlocated.
  const place = stripRunTitleLocationPrefix(stripPlaceholderLocation(placeName));
  const full = stripPlaceholderLocation(resolvable);

  const addressShaped = full && !COORDS_ONLY_RE.test(full) ? full : undefined;

  if (!place && !addressShaped) return undefined;
  if (!addressShaped) return place;
  if (!place) return addressShaped;
  if (place === addressShaped) return appendCityCountry(place, cityCountry);
  // Drop place when it duplicates the address — either as a complete comma
  // segment (e.g. place "Morgantown" inside "...Morgantown, WV") or as a
  // leading prefix of the address (e.g. place "227 Spruce Street, Morgantown"
  // inside the same fully-formed address). Avoids substring false positives
  // like place "Iron Horse" being dropped because "Iron Horse Tavern Road"
  // appears in the street segment.
  const placeLc = place.toLowerCase();
  const addressLc = addressShaped.toLowerCase();
  const segments = addressLc.split(",").map((s) => s.trim());
  if (segments.includes(placeLc)) return addressShaped;
  if (addressLc.startsWith(`${placeLc},`)) return addressShaped;
  return `${place}, ${addressShaped}`;
}

/**
 * #2572: split a composed HC location that is nothing but a URL (DAFT H3 posts
 * only a what3words link, e.g. "https://w3w.co/souk.rods.weeks") into
 * `locationUrl`, leaving `location` undefined. Any location with real text
 * around the URL is returned unchanged.
 */
export function splitUrlOnlyLocation(
  location: string | undefined,
): { location?: string; locationUrl?: string } {
  const trimmed = location?.trim();
  if (!trimmed) return {};
  if (/^https?:\/\/\S+$/i.test(trimmed)) return { locationUrl: trimmed };
  return { location: trimmed };
}

const MAPS_HOSTS = ["maps.app.goo.gl/", "goo.gl/maps/", "maps.google.com/", "www.google.com/maps"];

/** A maps link typed as the place without its "https://" (#3919 Paramaribo) is still a link, not a venue. */
function withMapsScheme(place: string | undefined): string | undefined {
  const text = place?.trim() ?? "";
  const isLink = !/\s/.test(text) && MAPS_HOSTS.some((host) => text.toLowerCase().startsWith(host));
  return isLink ? `https://${text}` : place;
}

/**
 * `composeHcLocation`, but a URL-only place (#2572 what3words link) is lifted
 * into `locationUrl` first so it never gets ", City, Country" appended or
 * reaches the location sanitizer (which drops URL-shaped text). A resolvable
 * field that just echoes the URL is ignored; a real address in it still
 * becomes `location`.
 */
export function composeHcLocationWithUrl(
  placeName: string | undefined,
  resolvable: string | undefined,
  cityCountry?: string | undefined,
): { location?: string; locationUrl?: string } {
  const { locationUrl } = splitUrlOnlyLocation(withMapsScheme(placeName));
  if (!locationUrl) {
    return { location: composeHcLocation(placeName, resolvable, cityCountry) };
  }
  const resolvableUrl = splitUrlOnlyLocation(resolvable).locationUrl;
  const location = resolvableUrl ? undefined : composeHcLocation(undefined, resolvable);
  return { location, locationUrl };
}

/**
 * Append `, ${cityCountry}` to `place` when the city/country isn't already
 * a substring of place (case-insensitive). Used to enrich transit-prose
 * place names like "JR Keihintohoku line" with city context for the
 * downstream geocoder. See #1167.
 */
function appendCityCountry(
  place: string | undefined,
  cityCountry: string | undefined,
): string | undefined {
  if (!place) return place;
  const cc = cityCountry?.trim();
  if (!cc) return place;
  // Skip the append when ANY comma-segment of cityCountry already appears
  // as a contiguous word sequence inside place. Tokenize both sides so
  // multi-word cities like "Hong Kong" / "Kuala Lumpur" / "New York" match
  // when the place text already names them. Catches both the full
  // form ("...Tokyo, Japan") and the common partial form ("Shibuya, Tokyo").
  const placeTokens = place.toLowerCase().split(/\W+/).filter(Boolean);
  const placeTokenSet = new Set(placeTokens);
  const ccSegments = cc.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const segmentInPlace = (seg: string) => {
    const segTokens = seg.split(/\W+/).filter(Boolean);
    if (segTokens.length === 0) return false;
    if (segTokens.length === 1) return placeTokenSet.has(segTokens[0]);
    // Multi-word: scan placeTokens for the contiguous subsequence.
    for (let i = 0; i + segTokens.length <= placeTokens.length; i++) {
      let hit = true;
      for (let j = 0; j < segTokens.length; j++) {
        if (placeTokens[i + j] !== segTokens[j]) { hit = false; break; }
      }
      if (hit) return true;
    }
    return false;
  };
  if (ccSegments.some(segmentInPlace)) return place;
  return `${place}, ${cc}`;
}

/** Resolve kennel tag from HC event using pre-compiled config patterns */
function resolveKennelTag(
  event: HCEvent,
  config: HarrierCentralConfig,
  compiledPatterns?: readonly [RegExp, string][],
): string | null {
  if (compiledPatterns?.length) {
    const searchText = `${event.kennelName} ${event.kennelShortName} ${event.kennelUniqueShortName}`;
    for (const [re, tag] of compiledPatterns) {
      if (re.test(searchText)) return tag;
    }
  }

  if (config.defaultKennelTag) return config.defaultKennelTag;

  // Last resort: use API's kennelUniqueShortName (will trigger SOURCE_KENNEL_MISMATCH if not seeded)
  return event.kennelUniqueShortName || null;
}
