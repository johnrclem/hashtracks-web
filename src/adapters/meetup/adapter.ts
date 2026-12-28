import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, CancelledRun } from "../types";
import { hasAnyErrors } from "../types";
import { toCancelledRun } from "../cancelled-run";
import { validateSourceConfig, compilePatterns, stripHtmlTags, buildDateWindow, extractHashRunNumber, extractNumberFromPatterns, HARE_BOILERPLATE_RE, splitDescriptionBlocks, normalizeDescriptionKey, isPlaceholder, cleanLocationName } from "../utils";
import { safeFetch } from "../safe-fetch";
import { extractTemplateFields } from "../google-calendar/template-fields";
import { extractHares as extractHaresFromDescription } from "../hare-extraction";
import { isDeparturePhraseTitle, isFarewellNotice } from "../skip-rules";
import { stripTrailingCtas } from "../title-cta";
import { dropSeriesCopies, type SeriesPost } from "./series-copies";

/** US state abbreviation → full name mapping (50 states + DC). */
const US_STATE_ABBREV_TO_NAME: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "District of Columbia",
};

const US_STATE_NAME_SET = new Set(Object.values(US_STATE_ABBREV_TO_NAME).map(s => s.toLowerCase()));

/** States whose full names are also common city names — don't skip these as cities. */
const STATE_CITY_AMBIGUOUS = new Set([
  "new york", "washington", "georgia", "virginia", "indiana", "colorado",
  "delaware", "hawaii", "alaska", "montana", "wyoming", "oregon", "idaho",
  "iowa", "ohio", "utah", "maine", "nevada",
]);

/** Strip trailing `, XX` or `, StateName` from text when a separate state field exists. */
export function stripTrailingState(name: string, stateAbbrev: string | undefined): string {
  if (!stateAbbrev) return name;
  const abbrevRe = new RegExp(`,\\s*${stateAbbrev.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
  let cleaned = name.replace(abbrevRe, "").trim();
  const fullName = US_STATE_ABBREV_TO_NAME[stateAbbrev.toUpperCase()];
  if (fullName) {
    const fullRe = new RegExp(`,\\s*${fullName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
    cleaned = cleaned.replace(fullRe, "").trim();
  }
  return cleaned || name;
}

/** Collapse doubled consecutive words: "Miami Miami" → "Miami". Loops until stable to handle 3+ repeats. */
export function deduplicateWords(text: string): string {
  let result = text;
  let previous;
  do {
    previous = result;
    result = result.replace(/\b(\w+(?:\s+\w+){0,2})\s+\1\b/gi, "$1");
  } while (result !== previous);
  return result;
}

/** Returns true if `city` is a US state full name but NOT an ambiguous city name. */
export function isStateFullName(city: string): boolean {
  const lower = city.toLowerCase().trim();
  if (STATE_CITY_AMBIGUOUS.has(lower)) return false;
  return US_STATE_NAME_SET.has(lower);
}

/** Source.config shape for Meetup sources. */
export interface MeetupConfig {
  /** Meetup group URL name, e.g. "brooklyn-hash-house-harriers". */
  groupUrlname: string;
  /** Kennel shortName to assign all events to. */
  kennelTag: string;
  /** Optional per-event kennel routing: [[regexPattern, kennelTag], ...] */
  kennelPatterns?: [string, string][];
  /**
   * Opt-in: extract `#NNN` from event titles into `runNumber` (#1562). Off by
   * default — Meetup titles are free-form user prose and the shared
   * `extractHashRunNumber` helper can promote non-hash tokens (e.g. "Pub Crawl
   * #2") into a runNumber, which then participates in fingerprinting and
   * same-day dedup. Enable per-source after confirming the kennel's title
   * conventions are unambiguous (e.g. always "Miami H3 Trail #NNNN").
   */
  extractRunNumber?: boolean;
  /**
   * Optional literal prefix a kennel stylizes its run number with instead of
   * the standard `#`. When set (and `extractRunNumber` is true), every literal
   * occurrence is rewritten to `#` before `extractHashRunNumber` runs, so the
   * shared helper does the actual parsing (no per-kennel run-number regex).
   *
   * Paris H3 + Sans Clue H3 self-censor "Run" as "R*n" — titles read
   * `Paris H3 R*n 1136 | TBD` (#1975). With `runNumberPrefix: "R*n"`, that
   * normalizes to `Paris H3 # 1136 | TBD` → `extractHashRunNumber` → 1136.
   * Matched as a plain string via `String.prototype.replaceAll` (literal, not
   * regex), so a `*` in the token needs no escaping.
   */
  runNumberPrefix?: string;
  /**
   * Restrict title run-number extraction to trail context (requires
   * `extractRunNumber`). When set, the number is read from `TITLE_TRAIL_RUN_RE`
   * — a leading kennel-code token before "#", or "Trail #" — instead of the
   * generic first-`#NNN`, then falls through to the description path on no
   * match. For aggregate feeds that mix trail titles with non-trail socials:
   * Richmond H3 carries "RH3 # 1704" / "BIBH3 Trail #251" trails alongside
   * "Inter-Kennel Drinking Practice #15", and runNumber participates in same-day
   * matching / fuzzy dedup (not just the kennel-page stat), so the social must
   * not mint run #15.
   */
  anchorTrailRunNumber?: boolean;
  /**
   * Per-source regexes (capture group 1 = the number) for titles that write
   * the run number without a "#" the parsers above accept: BSSH3's ordinals
   * ("The 28th Bangkok Weekend Trail", #3266) and Chain Gang's "Chain Gang Hash
   * House Harriers #2", which Richmond's trail anchor rejects (#3284). Tried
   * after the `extractRunNumber` title parse and before the description; they
   * work without `extractRunNumber`. Anchor each one (`^The\s+(\d+)th\b`) so a
   * date or theme ("4th of July") can't match. Mirrors GCal's
   * `summaryRunNumberPatterns`.
   */
  titleRunNumberPatterns?: string[];
  /**
   * Opt out of the structural boilerplate-block stripping (#2058/#2059/#2062).
   * The default detector treats any paragraph block that repeats verbatim across
   * >= 2 events as a standing club template and strips it. That misfires when a
   * kennel's genuine per-event body IS a shared run template — Paris H3 +
   * Sans Clue H3 (#2228) publish the same emoji-structured stanza
   * ("🐰 Hares: TBD / 👣 Trail / 💶 Hash Cash: 5 €") on every event, so the
   * detector strips the whole body and leaves only a title-echo. Set this on
   * those sources so the full description is kept. Off (default) for everyone
   * else — Savannah/Hogtown/Montreal still get their generic blurbs stripped.
   */
  keepRepeatedDescription?: boolean;
  /**
   * Fort Eustis H3 (#3784): read the description's `Length / Mileage / Shiggy / De-Trails /
   * On After` lines into their fields. Opt-in, so no other group's fingerprints move. Rules in
   * `../google-calendar/template-fields.ts`.
   */
  readTemplateFields?: boolean;
  /**
   * Opt-in: regexes (case-insensitive) matched against the title; a match
   * drops the event. For shared groups that also post other kennels' runs that
   * HashTracks doesn't track, which would otherwise fall into `kennelTag`
   * (Richmond's group carries POHO H3 and Sassy H3 trails — #2413).
   */
  skipTitlePatterns?: string[];
}

/** Shape of an event entry in Meetup's __NEXT_DATA__ Apollo state. */
export interface ApolloEvent {
  __typename: string;
  id: string;
  title?: string;
  dateTime?: string;
  endTime?: string;
  status?: string;
  description?: string;
  eventUrl?: string;
  venue?: { __ref?: string; name?: string; address?: string; city?: string; state?: string; lat?: number; lng?: number } | null;
  series?: { __ref?: string } | null;
}

const NUMERIC_ID_RE = /^\d+$/;

/**
 * Returns true if the ID is purely numeric. A series occurrence has a token id until someone
 * edits it, or until Meetup gives it a numeric one about three weeks ahead with its text
 * unchanged, so a numeric id alone doesn't prove an edit (see `dropSeriesCopies`).
 */
export function isNumericId(id: string): boolean {
  return NUMERIC_ID_RE.test(id);
}

/**
 * Deduplicates events that share the same date, preferring customized occurrences
 * (numeric ID) over templates (alphanumeric token ID).
 * When multiple customized occurrences share a date, all are kept.
 * A cancelled one-off post doesn't replace the template: the series' own run is
 * still on. A cancelled occurrence of the series (it keeps `series`) does.
 */
export function dedupByDate(events: ApolloEvent[]): ApolloEvent[] {
  const byDate = new Map<string, ApolloEvent[]>();
  const noDates: ApolloEvent[] = [];
  for (const ev of events) {
    if (!ev.dateTime) {
      noDates.push(ev);
      continue;
    }
    const date = ev.dateTime.slice(0, 10);
    const group = byDate.get(date);
    if (group) {
      group.push(ev);
    } else {
      byDate.set(date, [ev]);
    }
  }

  // For each date group, prefer customized (numeric ID) over templates
  const result: ApolloEvent[] = [];
  for (const group of byDate.values()) {
    const numeric = group.filter((ev) => isNumericId(ev.id));
    const replacesTemplate = numeric.some((ev) => ev.status !== "CANCELLED" || ev.series != null);
    result.push(...(replacesTemplate ? numeric : group));
  }

  return [...result, ...noDates];
}

/**
 * Extract Event objects from Meetup's __NEXT_DATA__ script tag (Apollo state).
 * Returns an empty array if the state isn't found or can't be parsed.
 */
export function extractApolloEvents(html: string): { events: ApolloEvent[]; state: Record<string, Record<string, unknown>> } {
  const $ = cheerio.load(html);
  const scriptEl = $("#__NEXT_DATA__");
  if (!scriptEl.length) return { events: [], state: {} };

  try {
    const nextData = JSON.parse(scriptEl.text());
    const state: Record<string, Record<string, unknown>> = nextData?.props?.pageProps?.__APOLLO_STATE__;
    if (!state || typeof state !== "object") return { events: [], state: {} };

    const events: ApolloEvent[] = [];
    for (const v of Object.values(state)) {
      if (v != null && typeof v === "object" && (v as Record<string, unknown>).__typename === "Event") {
        events.push(v as unknown as ApolloEvent);
      }
    }

    return { events, state };
  } catch {
    return { events: [], state: {} };
  }
}

// #3345: spellings of the same street words. addressKey() maps both sides of a
// comparison onto these, so "1481 U.S. 17" / "1481 US-17" and "206 South Church
// Street" / "206 S Church St" compare equal, as do "Mount Pleasant" / "Mt Pleasant".
const ADDRESS_WORD_ABBREV: Readonly<Record<string, string>> = {
  north: "n", south: "s", east: "e", west: "w",
  street: "st", avenue: "ave", road: "rd", drive: "dr", boulevard: "blvd",
  highway: "hwy", lane: "ln", court: "ct", place: "pl", parkway: "pkwy",
  mount: "mt", saint: "st", fort: "ft",
};

/**
 * Lower-cased words of an address with dots dropped and common words abbreviated.
 * A comparison key only: "saint" and "street" both become "st", so never show it.
 */
function addressKey(s: string): string {
  return s
    .toLowerCase()
    .replaceAll(".", "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => ADDRESS_WORD_ABBREV[w] ?? w)
    .join(" ");
}

/**
 * Resolve a venue from Apollo state — handles both inline objects and __ref lookups.
 * Deduplicates venue parts to avoid garbled output from corrupt Meetup data
 * (e.g. "Miami Miami, FL, Miami Miami, FL, Florida, FL" → "Miami Miami, FL, Florida").
 */
export function resolveVenue(
  state: Record<string, Record<string, unknown>>,
  venue: ApolloEvent["venue"],
): { location?: string; latitude?: number; longitude?: number } {
  if (!venue) return {};

  // Resolve __ref if present
  const resolved = venue.__ref ? (state[venue.__ref] as ApolloEvent["venue"]) : venue;
  if (!resolved) return {};

  // Incrementally build location, cleaning corrupt data from each field
  const parts: string[] = [];

  if (resolved.name) {
    let name = resolved.name;
    // Filter Google Maps UI artifacts that bleed into venue names
    if (/^(?:maps|google\s*maps)$/i.test(name.trim())) {
      name = "";
    }
    // Skip compound-address names where name = "address, city, zip" (not a real venue name)
    if (resolved.address && name && name.startsWith(resolved.address) && name.length > resolved.address.length) {
      name = "";
    }
    if (resolved.state && name) {
      const stripped = stripTrailingState(name, resolved.state);
      // Only deduplicate words when state-stripping detected corruption (state was embedded in name)
      name = stripped !== name ? deduplicateWords(stripped) : stripped;
    }
    if (name) parts.push(name);
  }

  if (resolved.address) {
    let addr = resolved.address;
    // Detect self-concatenated addresses ("410 E 35th Street410 E 35th St")
    // caused by Meetup joining address_1 + address_2 without a separator.
    // Guarded to avoid false positives on addresses like "100 100th St".
    const streetNumMatch = /^(\d+\s+)/.exec(addr);
    if (streetNumMatch) {
      const num = streetNumMatch[1];
      const secondIdx = addr.indexOf(num, num.length);
      if (secondIdx > 0 && secondIdx > addr.length * 0.4) {
        const firstPart = addr.substring(0, secondIdx).trim();
        const secondPart = addr.substring(secondIdx).trim();
        const prefix = Math.min(8, firstPart.length, secondPart.length);
        if (firstPart.toLowerCase().substring(0, prefix) === secondPart.toLowerCase().substring(0, prefix)) {
          addr = firstPart.replace(/,?\s*$/, "");
        }
      }
    }
    if (resolved.state) {
      const stripped = stripTrailingState(addr, resolved.state);
      // Only deduplicate words when state-stripping detected corruption (state was embedded in address)
      addr = stripped !== addr ? deduplicateWords(stripped) : stripped;
    }
    // #3345: a name that only respells the address's street line ("1481 U.S. 17"
    // + "1481 US-17, Mt Pleasant") gives way; a name equal to the whole address
    // is left to the name-wins check below.
    const nameKey = parts.length === 1 ? addressKey(parts[0]) : "";
    if (nameKey && nameKey === addressKey(addr.split(",")[0]) && nameKey !== addressKey(addr)) {
      parts.pop();
    }
    const nameMatch = parts[0] && addr.toLowerCase() === parts[0].toLowerCase();
    // Skip address if the venue name already contains it (e.g., "410 E 35th Street Parking Lot" contains "410 E 35th Street")
    const nameContainsAddr = !nameMatch && parts[0] && addr &&
      parts[0].toLowerCase().includes(addr.toLowerCase());
    if (!nameMatch && !nameContainsAddr && addr) parts.push(addr);
  }

  const joined = () => parts.join(", ");

  if (resolved.city) {
    // Only suppress city when it equals the full name of THIS specific state (not any state).
    // e.g. city="Florida" + state="FL" → suppress; city="California" + state="MO" → keep.
    const stateFullName = resolved.state
      ? US_STATE_ABBREV_TO_NAME[resolved.state.toUpperCase()]
      : undefined;
    const cityIsCurrentState =
      stateFullName !== undefined &&
      resolved.city.toLowerCase().trim() === stateFullName.toLowerCase() &&
      !STATE_CITY_AMBIGUOUS.has(resolved.city.toLowerCase().trim());

    if (!cityIsCurrentState) {
      const priorText = joined().toLowerCase();
      // #3345: "Mount Pleasant" after "…, Mt Pleasant, SC" is already there.
      const cityInKey = () => ` ${addressKey(priorText)} `.includes(` ${addressKey(resolved.city!)} `);
      if (!priorText.includes(resolved.city.toLowerCase()) && !cityInKey()) {
        parts.push(resolved.city);
      }
    }
  }

  if (resolved.state) {
    // Skip state if it appears as a word-boundary match in prior parts
    const stateRe = new RegExp(`\\b${resolved.state.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (!stateRe.test(joined())) {
      parts.push(resolved.state);
    }
  }

  const location = parts.length > 0 ? parts.join(", ") : undefined;
  // The point Meetup gives an online event (Tuvalu, Tokyo, the group's city) is no meeting place.
  if (location && ONLINE_VENUE_RE.test(location)) return { location };

  return {
    location,
    latitude: typeof resolved.lat === "number" ? resolved.lat : undefined,
    longitude: typeof resolved.lng === "number" ? resolved.lng : undefined,
  };
}

/**
 * Apollo back-reference shape — a bare `$XX` string that points elsewhere in the
 * normalized cache (Meetup deduplicates long shared values like the boilerplate
 * "Structure / This event..." across many Event entries). See #1659: when the
 * extractor casts an Apollo entry to `ApolloEvent` without resolving these,
 * canonical Event.description ends up storing `"$44"` instead of prose.
 */
const APOLLO_REF_RE = /^\$[0-9a-fA-F]+$/;

/**
 * Resolve an Apollo back-reference string against the cache state. Follows
 * up to MAX_REF_HOPS chained `$XX -> $YY -> "..."` indirections — Apollo's
 * normalized format permits chains when the same string is referenced from
 * multiple cache layers. Returns the first non-ref string at the end of the
 * chain; otherwise returns `undefined` to signal "no usable target." Tracks
 * visited refs to defend against pathological self-referential cycles.
 *
 * Reviewer pushback (PR #1688, gemini-code-assist + codex P1): an earlier
 * version of this helper required a `looksLikeProse` heuristic (≥20 chars +
 * ASCII `[A-Za-z]{3,}` match) on the resolved value. That dropped legitimate
 * short descriptions and any non-Latin (e.g. Japanese, French) prose. The
 * design contract for ref resolution is just "follow indirection until you
 * land on a literal" — accept any non-ref string the chain bottoms out on.
 */
const MAX_REF_HOPS = 4;
function resolveApolloDescriptionRef(
  ref: string,
  state: Record<string, unknown>,
): string | undefined {
  const visited = new Set<string>();
  let cursor: string | undefined = ref;
  for (let hop = 0; hop < MAX_REF_HOPS && cursor; hop++) {
    if (visited.has(cursor)) return undefined;
    visited.add(cursor);
    const target: unknown = state[cursor];
    if (typeof target === "string") {
      if (APOLLO_REF_RE.test(target)) {
        cursor = target;
        continue;
      }
      return target;
    }
    // Wrapper object — the common shape is { value: <string-or-ref> }, but
    // some Apollo variants nest under `data`. Probe both.
    if (target && typeof target === "object" && !Array.isArray(target)) {
      const obj = target as Record<string, unknown>;
      const wrapped = (typeof obj.value === "string" ? obj.value : undefined)
        ?? (typeof obj.data === "string" ? obj.data : undefined);
      if (typeof wrapped !== "string") return undefined;
      if (APOLLO_REF_RE.test(wrapped)) {
        cursor = wrapped;
        continue;
      }
      return wrapped;
    }
    return undefined;
  }
  return undefined;
}

/** Longest description stored. Applied after the group template is stripped (see `capDescription`). */
const MAX_DESCRIPTION_LENGTH = 2000;

/**
 * Cut a finished description to the stored length. This runs after boilerplate
 * stripping, not before it (#3807): a 4,000-character body cut first lost every
 * section past the cut, and its last paragraph, cut at a different point on
 * each event, no longer matched the same paragraph elsewhere and stayed behind
 * as a half sentence.
 */
function capDescription<T extends string | null | undefined>(desc: T): T | string {
  return typeof desc === "string" ? desc.slice(0, MAX_DESCRIPTION_LENGTH) : desc;
}

// A backslash before ASCII punctuation is a Markdown escape: Meetup stores
// "Sunday\, January 3rd \| 2:00 PM" and shows "Sunday, January 3rd | 2:00 PM".
const MARKDOWN_ESCAPE_RE = /\\([!-/:-@[-`{-~])/g;

/**
 * Meetup descriptions are Markdown. Emphasis and headings stay as typed (the
 * event views strip them with `stripMarkdown`), but nothing downstream reads
 * backslash escapes, so they are resolved here (#3806).
 */
export function unescapeMarkdown(text: string): string {
  return text.replace(MARKDOWN_ESCAPE_RE, "$1");
}

/**
 * Clean a Meetup description: dereference Apollo back-refs, strip HTML, resolve
 * Markdown escapes. Not cut to length here: see `capDescription`.
 * Returns `undefined` (preserve existing canonical value, per merge.ts contract)
 * when the raw value is an Apollo ref that doesn't resolve — adapter convention
 * prefers `undefined` over `null` so failed lookups don't wipe legitimately
 * stored prose. A separate one-shot script (`scripts/cleanup-mh3-ca-stale-descriptions.ts`)
 * handles the inverse — clearing already-corrupted `$XX` rows that pre-date
 * the fix in this PR.
 */
function cleanMeetupDescription(
  desc: string | undefined,
  state: Record<string, unknown>,
): string | undefined {
  if (!desc) return undefined;
  const text = APOLLO_REF_RE.test(desc) ? resolveApolloDescriptionRef(desc, state) : desc;
  if (!text) return undefined;
  return unescapeMarkdown(stripHtmlTags(text)) || undefined;
}

/**
 * Detect group-template boilerplate structurally (#2058/#2059/#2062): Meetup
 * stores a kennel's standing recurring-event template as part of *every*
 * occurrence's description, displacing run-specific notes. The structural
 * fingerprint of a template paragraph is that it appears verbatim across
 * multiple events in a single fetch; genuine per-event notes appear once.
 *
 * Returns the set of normalized *paragraph-block* keys that occur in >= 2
 * distinct events. Block granularity (not whole-string) is required because
 * some kennels (Hogtown H3, #2059) prepend the standing club blurb to a
 * per-event logistics stanza — the whole description differs per event, but the
 * club paragraph repeats and must be stripped while the logistics stanza
 * survives. Blocks are deduped within a single event so one event repeating a
 * paragraph doesn't self-promote it to boilerplate. Empty/whitespace-only
 * blocks carry no key and never count.
 *
 * Block boundary = blank line. `cleanMeetupDescription` strips HTML with a
 * SPACE separator, so paragraph blocks survive only when the source carries
 * literal markdown `\n\n` — which is how real Meetup descriptions arrive
 * (verified live for all three incident kennels). A purely-HTML `<p>…</p><p>…</p>`
 * description collapses to one block and degrades to whole-string matching: a
 * fully-repeated template still nulls, only the partial club-blurb strip won't
 * fire. That's a graceful degradation, not a silent failure of the core goal.
 */
export function detectBoilerplateBlocks(
  cleanedDescriptions: (string | undefined)[],
): Set<string> {
  const counts = new Map<string, number>();
  for (const desc of cleanedDescriptions) {
    if (!desc) continue;
    const seen = new Set<string>();
    for (const block of splitDescriptionBlocks(desc)) {
      const key = normalizeDescriptionKey(block);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const boilerplate = new Set<string>();
  for (const [key, count] of counts) {
    if (count >= 2) boilerplate.add(key);
  }
  return boilerplate;
}

/**
 * Remove boilerplate paragraph blocks from a cleaned description. Returns the
 * surviving blocks rejoined with `\n\n`; `null` (explicit clear, per merge.ts
 * UPDATE contract) when every block was boilerplate — that wipes a fully
 * templated description (Savannah/Montreal). When NO block is boilerplate the
 * original string is returned **verbatim** (not re-joined), so a genuine
 * per-event description survives byte-for-byte untouched.
 */
export function stripBoilerplateBlocks(
  desc: string,
  boilerplateBlocks: Set<string>,
): string | null {
  const blocks = splitDescriptionBlocks(desc);
  const kept = blocks.filter((b) => !boilerplateBlocks.has(normalizeDescriptionKey(b)));
  if (kept.length === blocks.length) return desc;
  return kept.length > 0 ? kept.join("\n\n") : null;
}

/**
 * Extract local date and time from an ISO 8601 dateTime string.
 * "2026-03-05T18:30:00-05:00" → { date: "2026-03-05", startTime: "18:30" }
 * Uses the local portion of the string (not UTC conversion).
 */
function extractDateTime(dateTime: string): { date: string; startTime: string } {
  return {
    date: dateTime.slice(0, 10),
    startTime: dateTime.slice(11, 16),
  };
}

/** Pre-compile kennel pattern strings into RegExp objects. */
function compileKennelPatterns(
  patterns?: [string, string][],
): [RegExp, string][] | undefined {
  if (!patterns) return undefined;
  const compiled: [RegExp, string][] = [];
  for (const [pattern, tag] of patterns) {
    try { compiled.push([new RegExp(pattern, "i"), tag]); }
    catch (e) { console.warn(`Malformed kennel pattern skipped: "${pattern}"`, e); }
  }
  return compiled.length > 0 ? compiled : undefined;
}

/**
 * Trail-context run-number *locator* for aggregate Meetup feeds (opt in via
 * `anchorTrailRunNumber`). Matches the prefix up to and including the "#" when it
 * follows either a leading kennel-code token ("RH3 # 1704") or "Trail #"
 * ("BIBH3 Trail #251") — a non-trail social ("Inter-Kennel Drinking Practice
 * #15") matches neither. Like the description path's TRAIL_RUN_ANCHOR_RE this is
 * only a locator: the digits are parsed from the matched slice via the shared
 * `extractHashRunNumber`, so its delimiter guard still rejects placeholder
 * suffixes ("RH3 #1704TBD", "Trail #30X?") instead of minting a false run that
 * would also pollute merge identity (Codex PR #2207 review). Module-level
 * literal (not compiled from config) so it's ReDoS-safe by construction. */
// One closing quote may follow the word ("CH3 \"Trail\" #1243", #3768).
const TITLE_TRAIL_RUN_ANCHOR_RE = /(?:^\s*[A-Za-z0-9]{2,8}\s*#|\btrail\b["”'’]?\s*#)/i; // NOSONAR S5852/S5843 — literal, bounded {2,8}, no overlapping quantifiers

/**
 * #2414 TMFMH3: a no-`#` "Trail <N>" run number ("TMFMH3 Trail 299: Squishberries
 * And Cream Strawberry Moon"). Only consulted (under `anchorTrailRunNumber`) when
 * the `#`-anchored locator above finds nothing, so a `#`-style run still wins.
 * The digits must sit immediately after the word "trail" + whitespace — "trail
 * option 2" / "trail, 5 miles" / "trail to 2026" don't match (intervening word or
 * punctuation). Module-level literal, ReDoS-safe: single capture, bounded {1,6}. */
const TITLE_TRAIL_RUN_NOHASH_RE = /\btrail\s+(\d{1,6})\b/i; // NOSONAR S5852 — literal, single bounded quantifier, no alternation

// A hare label line: "Hare - Alice", "Hares: Alice", "Hare(s) :" (empty).
// Separator: ASCII hyphen, en-dash, em-dash, or colon (kennels mix forms).
// Lines are trimmed before matching; callers trim the captured value.
const HARE_LABEL_LINE_RE = /^Hare(?:\(s\)|s)?\s*[:\-–—](.*)$/i;
// A "Label: value" line: a short run of words, then a colon (not a URL's "://").
// Bounded and anchored, no nested quantifier.
const FIELD_LABEL_LINE_RE = /^[A-Za-z][\w ()'&/-]{0,30}:(?!\/\/)/;

/** Strip markdown bold and leading emoji/bullets so a field label anchors at `^`. */
function labelLine(line: string): string {
  return line.replaceAll("**", "").replace(/^[^A-Za-z]+/, "").trim();
}

/**
 * Meetup-style hare-line fallback: scan the first few description lines for
 * `Hare(s)` followed by a colon or dash separator.
 *
 * Charleston Heretics (CHH3) consistently writes `Hares - FAW and Just Jim`
 * (dash); Cleveland H4 writes `Hares: Birthday Gurrrl and Tub Puppet` (colon).
 * Both shapes are handled locally because the imported
 * `extractHaresFromDescription` (google-calendar) only matches the colon form
 * AND only when the label sits at the start of a line — some Meetup
 * descriptions concatenate the label after prose, where the gcal regex's
 * `(?:^|\n)[ \t]*` boundary doesn't fire. Iterating per-line and anchoring to
 * line start backstops both gaps. See #953 (dash) and #975 (colon).
 *
 * Truncates the captured names at the first boilerplate field label
 * (`HARE_BOILERPLATE_RE`) so trailing description text like "Show/Go: 2:00"
 * doesn't leak into the hares field. Returns `null` for an empty "Hare:" label
 * followed by another field label (no hare named yet).
 */
export function extractHaresFromMeetupDescription(
  description: string | undefined,
): string | null | undefined {
  if (!description) return undefined;

  // Pass 1: line-anchored — handles `Hares - Alice` / `Hares: Alice` on its own
  // line. Capped at the first 5 lines so a kennel boilerplate footer that
  // happens to mention "hare" can't override the real label.
  // Leading emoji / bullets are dropped so "🐰 Hares : Gasbag" anchors too.
  const lines = description.split("\n").map(labelLine).filter(Boolean);
  // #3271: an empty "Hare:" label followed by the next field's label ("Hare:"
  // then "Time: 2 pm show") means no hare is named yet.
  const emptyLabelAt = lines.findIndex(
    (l, i) => HARE_LABEL_LINE_RE.exec(l)?.[1].trim() === "" && FIELD_LABEL_LINE_RE.test(lines[i + 1] ?? ""),
  );
  for (const [i, line] of lines.slice(0, 5).entries()) {
    if (i === emptyLabelAt) return null;
    const m = HARE_LABEL_LINE_RE.exec(line);
    if (!m) continue;
    const names = m[1].replace(HARE_BOILERPLATE_RE, "").trim();
    if (names) return names;
  }

  // Pass 2: sentence-level — some kennels (Cleveland H4 #975) write the entire
  // event in one run-on paragraph: "… CH4 is not dead! Hares: Birthday Gurrrl
  // and Tub Puppet. Location: Winking …". Match `Hare(s):` anywhere and stop
  // at the next sentence boundary (`. ` or `.\n` or end-of-text). Word boundary
  // `\b` keeps us from matching inside other words. The gaps around the
  // separator are spaces/tabs only: a newline there would read the next line
  // as the hare (#3271: "Hare:\n\nTime: 2 pm show").
  const sentenceMatch = /\bHare(?:\(s\)|s)?[ \t]*[:\-–—][ \t]*([^.\n]{1,200}?)(?:\.\s|\.$|\n|$)/i.exec(description);
  if (sentenceMatch) {
    const names = sentenceMatch[1].replace(HARE_BOILERPLATE_RE, "").trim();
    if (names) return names;
  }
  // Pass 3: an empty hare label anywhere (Charlotte H3 puts the event's fields
  // after the group blurb, past pass 1's window). Return an explicit null so
  // merge clears a stale hare instead of keeping it.
  return emptyLabelAt >= 0 ? null : undefined;
}

// #1618 — Meetup occasionally promotes the group-level recurrence blurb
// ("Every Wednesday @ 6:30pm from tbd") into the event title when the
// per-occurrence title is missing. These are pure schedule template
// strings, not real event names. Two narrow shapes catch the observed
// Mel-NM corpus without false-positiving real trail names:
//   1. Starts with "Every <weekday>" AND contains "@" — that "@" is
//      almost always the time separator in the template, never used in
//      organic hash titles starting with "Every Saturday Trail".
//   2. Ends with "from TBA/TBC/TBD" — placeholder venue token that
//      doesn't appear in real titles.
const TEMPLATE_TITLE_PATTERNS: readonly RegExp[] = [
  /^every\s+(?:sun|mon|tue|wed|thu|fri|sat)\w*\s*@/i,
  /\bfrom\s+tb[adc]\.?\s*$/i,
];

/** Drop template titles (#1618) and trailing CTAs (#1645); undefined lets merge synthesize a default. */
export function cleanMeetupTitle(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  // Drop template-shaped titles before any CTA stripping — merge.ts then
  // synthesizes a "<KennelName> Trail #N" so users see something real.
  if (TEMPLATE_TITLE_PATTERNS.some((re) => re.test(raw))) return undefined;
  return stripTrailingCtas(raw) || undefined;
}

// #1270 — explicit "hare(s):" label for hares embedded in a Meetup *title*
// (FEH3: "Trail 2578, hare: salty cliterature ..."). Colon-only on purpose: a
// hyphen separator (as the description matcher allows) would misfire on themed
// titles like "Hare-raising Halloween Hash". Optional space before the colon
// covers "Hare : BBQ". ReDoS-safe: `(\S.*)`, no `$` anchor, no nested quantifier.
const TITLE_HARE_RE = /\bhares?\s*:\s*(\S.*)/i;

/**
 * #1270 — pull hares from a title's explicit "hare:" label and return both the
 * hares and the title with that span removed (so names don't appear twice). The
 * shared extractHares runs cleanAndFilterHares, which rejects CTA/placeholder
 * values ("hare: needed"); the colon-only label avoids themed-title false
 * positives ("Hare-raising"). Returns the title unchanged when no label matches.
 */
function extractTitleHares(title: string | undefined): { hares?: string; title?: string } {
  if (!title) return { title };
  const hares = extractHaresFromDescription(title, [TITLE_HARE_RE]);
  if (!hares) return { title };
  const m = TITLE_HARE_RE.exec(title);
  return { hares, title: m ? title.slice(0, m.index) : title };
}

// Words whose own period a trailing "." may be (initials are caught separately).
// Wider than hare-extraction.ts's private HONORIFICS (dr/mr/ms/mrs/st).
const ABBREVIATION_RE = /^(?:jr|sr|dr|mr|mrs|ms|st|mt|etc|inc|co|no)$/i;

/**
 * #3236: a value lifted from free text keeps its sentence punctuation ("Hare:
 * Loskar." -> "Loskar.", "Trail: A-to-A run." -> "A-to-A run."). Drop one
 * trailing period, but keep it when it belongs to the last word: an initial
 * ("Mike B."), a dotted abbreviation ("U.S.") or a listed one ("Jr.").
 */
export function stripSentencePeriod(value: string): string {
  if (!value.endsWith(".")) return value;
  const body = value.slice(0, -1).trimEnd();
  const lastWord = body.slice(body.lastIndexOf(" ") + 1).replace(/^\W+/, "");
  if (lastWord.length <= 1 || lastWord.includes(".") || ABBREVIATION_RE.test(lastWord)) return value;
  return body;
}

/**
 * Resolve hares + the display title from a Meetup event's description and title.
 *
 * Tri-state hares (mirrors RawEventData.hares): a string is a real hare, `null`
 * is an explicit non-hare clear (bare kennel code — #2032 self-heal), and
 * `undefined` is no signal (merge preserves any existing hare).
 *
 * The shared `extractHaresFromDescription` verdict is authoritative: a string OR
 * a `null` is returned verbatim, and only its `undefined` (no signal) falls
 * through to the weaker Meetup-local (#953 CHH3 "Hares - X") and title (#1270
 * FEH3) parsers. Those lack the bare-kennel-code filter, so letting them run on
 * a non-`undefined` verdict could resurrect a value the shared extractor
 * deliberately rejected (Gemini/Codex PR #2038 review).
 */
function resolveMeetupHares(
  description: string | undefined,
  title: string | undefined,
): { hares: string | null | undefined; titleForDisplay: string | undefined } {
  // Meetup descriptions often use Markdown bold (**HHHARES**: ...) which
  // survives stripHtmlTags; strip ** / ## markers so the label regex matches.
  // Escapes go first, so "Foo \& Bar" reads as it does in the description (#3807).
  const descForHares = description
    ? unescapeMarkdown(stripHtmlTags(description, "\n")).replace(/\*{1,2}|#{1,3}\s*/g, "")
    : undefined;

  const sharedDescHares = descForHares ? extractHaresFromDescription(descForHares) : undefined;
  if (sharedDescHares !== undefined) {
    // Authoritative verdict — real hare (string) or explicit clear (null).
    // #3236: drop a sentence-ending period ("Hare: Loskar.").
    const hares = typeof sharedDescHares === "string" ? stripSentencePeriod(sharedDescHares) : null;
    return { hares, titleForDisplay: title };
  }

  const localHares = extractHaresFromMeetupDescription(descForHares);
  if (typeof localHares === "string") {
    return { hares: stripSentencePeriod(localHares), titleForDisplay: title };
  }

  // Final fallback: the hare line lives in the title; strip its span so names
  // don't render twice.
  // An empty description label (#3271 null) still yields to a title hare.
  const fromTitle = extractTitleHares(title);
  return { hares: fromTitle.hares ?? localHares, titleForDisplay: fromTitle.title ?? title };
}

/**
 * Extract a run number from a Meetup title. With `anchorTrail` (aggregate feeds)
 * only a trail-context "#N" counts: the `TITLE_TRAIL_RUN_ANCHOR_RE` locator
 * finds the trail "#", then the shared `extractHashRunNumber` parses the slice
 * (keeping its delimiter/placeholder guard). A no-match returns undefined so the
 * caller falls through to the description path rather than the unanchored generic
 * parser (the anchor is the whole point). Without `anchorTrail`, the generic
 * `extractHashRunNumber` runs over the whole title, after normalizing any
 * `runNumberPrefix` ("R*n", #1975) to "#".
 */
function runNumberFromTitle(
  title: string | undefined,
  anchorTrail: boolean,
  runNumberPrefix: string | undefined,
): number | undefined {
  if (anchorTrail) {
    const anchor = title ? TITLE_TRAIL_RUN_ANCHOR_RE.exec(title) : null;
    if (anchor) return extractHashRunNumber(title!.slice(anchor.index));
    // #2414: fall back to the no-"#" "Trail <N>" form (TMFMH3) — only after the
    // "#"-anchored form misses, so a "#"-style run number still takes precedence.
    return title ? extractNumberFromPatterns(title, [TITLE_TRAIL_RUN_NOHASH_RE]) : undefined;
  }
  const normalized = runNumberPrefix && title ? title.replaceAll(runNumberPrefix, "#") : title;
  return extractHashRunNumber(normalized);
}

interface RunNumberOptions {
  extractRunNumber: boolean;
  runNumberPrefix?: string;
  anchorTrail?: boolean;
  titleRunNumberPatterns?: readonly RegExp[];
}

function resolveRunNumber(
  title: string | undefined,
  description: string | null | undefined,
  { extractRunNumber, runNumberPrefix, anchorTrail = false, titleRunNumberPatterns }: RunNumberOptions,
): number | undefined {
  // Title extraction stays opt-in (#1562): free-form Meetup titles can promote
  // non-hash tokens ("Pub Crawl #2") into a runNumber that then poisons
  // fingerprinting. Only sources that confirm unambiguous title conventions
  // set `extractRunNumber: true`.
  if (extractRunNumber) {
    const fromTitle = runNumberFromTitle(title, anchorTrail, runNumberPrefix);
    if (fromTitle !== undefined) return fromTitle;
  }
  // Per-source title patterns (#3266 ordinals, #3284 Chain Gang): explicit
  // config, so they need no `extractRunNumber` opt-in.
  if (title && titleRunNumberPatterns) {
    const fromPattern = extractNumberFromPatterns(title, titleRunNumberPatterns);
    if (fromPattern !== undefined) return fromPattern;
  }
  // Description extraction is default-on but anchored to a "trail" line so it
  // only fires on the hash-canonical "Trail #N" shape (#2167 Savannah, whose
  // titles are generic "Saturday Trail!" and carry the number in the body).
  // The per-line "trail" anchor keeps stray "#3" tokens in free prose from
  // promoting a bogus run number; no parallel run-number regex.
  return extractRunNumberFromMeetupDescription(description);
}

// Anchor for the hash-canonical "Trail #N" shape: the word "trail" (word
// boundary — so "Trailhead" / "trailing" don't match) immediately followed by
// "#" (whitespace allowed). This restricts description run-number extraction to
// a real run-number label, NOT any line that merely contains "trail" — prose
// like "Meet at Trailhead gate #3" or "choose trail option #2" must not promote
// a bogus number (Codex review). The shared `extractHashRunNumber` still parses
// the digits from the anchor position; this is only a locator, not a parser.
// ReDoS-safe: single `\s*`, no alternation (Sonar S5852).
const TRAIL_RUN_ANCHOR_RE = /\btrail\b\s*#/i; // NOSONAR S5852 — linear, no alternation

/**
 * Extract a hash run number from a Meetup event description. Scans each line for
 * the "Trail #N" anchor (#2167 Savannah: "Savannah H3 trail # 1338",
 * "Savannah H3 Trail #: 1334", "What: Trail #1335"; Charlotte's Markdown bold
 * "**Trail # 1244**" matches too). Parses from the anchor onward via the shared
 * `extractHashRunNumber` so a leading "#3" elsewhere on the line can't win.
 * Returns undefined when no trail-anchored number is present.
 *
 * Callers pass the already-resolved, boilerplate-stripped description
 * (`finalDesc`) — never a raw Apollo back-reference ("$44") and never a stale
 * group-template block — so neither unresolved refs nor recycled template run
 * numbers reach this parser (Codex/Gemini PR #2200 review).
 */
export function extractRunNumberFromMeetupDescription(
  description: string | null | undefined,
): number | undefined {
  if (!description) return undefined;
  for (const line of stripHtmlTags(description, "\n").split("\n")) {
    const anchor = TRAIL_RUN_ANCHOR_RE.exec(line);
    if (!anchor) continue;
    const n = extractHashRunNumber(line.slice(anchor.index));
    if (n !== undefined) return n;
  }
  return undefined;
}

// #2229: structured field labels many hash kennels embed in their Meetup body.
// Anchored at the start of a line AFTER leading emoji/markdown/space are stripped
// procedurally (see firstLabeledValue), so the patterns themselves stay simple +
// ReDoS-safe (single `\s*` runs, no nested quantifiers under an alternation).
//   "💶 Hash Cash: 5 € (…)"            -> cost
//   "👣 Trail: A-to-B trail, no bag drop" -> trailType
const MEETUP_COST_LABEL_RE = /^(?:hash ?cash|cost)\s*:\s*(.+)$/i;
const MEETUP_TRAIL_TYPE_LABEL_RE = /^trail(?: type)?\s*:\s*(.+)$/i;

/**
 * Scan a (resolved, HTML-stripped) description line-by-line for a field label.
 * Leading non-letters (emoji prefixes like "💶"/"👣", markdown "**", whitespace)
 * are stripped before matching so the label can be anchored at `^`. Returns the
 * first non-empty captured value with markdown bold removed, else undefined.
 */
function firstLabeledValue(
  desc: string | undefined,
  labelRe: RegExp,
): string | undefined {
  if (!desc) return undefined;
  for (const rawLine of desc.split("\n")) {
    // labelLine strips markdown bold FIRST so a "**Label**:" form (bold on the
    // label word, colon outside the bold) still anchors.
    const m = labelRe.exec(labelLine(rawLine));
    if (m) {
      const v = m[1].trim();
      if (v) return v;
    }
  }
  return undefined;
}

/** Drop a trailing parenthetical so a cost chip stays tight ("5 € (Hash cash is
 *  collected…)" → "5 €"). The full text survives verbatim in `description`, so
 *  no information is lost. Falls back to the trimmed original if stripping would
 *  empty the value (the whole value was a parenthetical). */
function stripTrailingParenthetical(s: string): string {
  const stripped = s.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return stripped || s.trim();
}

/** Reject a value that carries structural remnants of a line where the field
 *  bled into adjacent markdown content — a stray "*" (single markdown marker),
 *  an ellipsis, or a trailing ":" (a following label leaking in). Stripping
 *  "**" can merge a bold label with the next bold segment on the same source
 *  line (AVL H3 #855: "Cost: $40…*INCLUDES*:"); such values aren't a clean
 *  mapping, so we leave them in the description only. No clean cost/trail type
 *  ("$8", "5 €", "A to B") trips this. */
function looksBledTogether(v: string): boolean {
  return v.includes("*") || v.includes("…") || v.endsWith(":");
}

/** Extract a typed cost from a Meetup description ("Hash Cash:"/"Cost:" label).
 *  Runaway-guard: a "Cost:" label that introduces a whole prose paragraph
 *  (> 100 chars after parenthetical trim) or a bled-together markdown line is
 *  rejected as not-a-cost. */
export function extractMeetupCost(desc: string | undefined): string | undefined {
  const raw = firstLabeledValue(desc, MEETUP_COST_LABEL_RE);
  if (!raw) return undefined;
  const cost = stripTrailingParenthetical(raw);
  if (cost.length > 100 || looksBledTogether(cost)) return undefined;
  return cost;
}

/** Extract a typed trail type from a Meetup description ("Trail:"/"Trail type:").
 *  A trail TYPE is a short layout descriptor ("A to B", "Live Hare", "Pavement").
 *  Reject (a) monetary amounts some kennels mis-file under a "Trail:" label
 *  ("Trail: $6.69") and (b) prose paragraphs (> 50 chars) — both stay captured in
 *  the description, we just don't promote them to the typed field. A placeholder
 *  ("TBD") gives `null`. */
export function extractMeetupTrailType(desc: string | undefined): string | null | undefined {
  const raw = firstLabeledValue(desc, MEETUP_TRAIL_TYPE_LABEL_RE);
  if (!raw) return undefined;
  // #3278: "Trail Type: TBD" names no trail type yet. An explicit null clears
  // a value the event carried before.
  if (isPlaceholder(raw)) return null;
  if (raw.length > 50) return undefined;
  // Reject monetary amounts mis-filed under a "Trail:" label, including
  // non-Latin currency symbols (this adapter is global): $ € £ ¥ ₩ ₹ ₽ ₪ ₫ ฿ ₱.
  if (/[$€£¥₩₹₽₪₫฿₱]/.test(raw)) return undefined;
  if (looksBledTogether(raw)) return undefined;
  // #3236: "Trail: A-to-A run." / "A to B." end a sentence, not a word.
  // Not stripSentencePeriod: it would read the "B" of "A to B." as an initial.
  return raw.endsWith(".") && !raw.endsWith("..") ? raw.slice(0, -1).trimEnd() : raw;
}

// #3272: Meetup's venue for an event posted without a real place.
const ONLINE_VENUE_RE = /^online event$/i;
const LOCATION_LABEL_RE = /^(?:location|where)\s*:(.*)$/i;
const STREET_LINE_RE = /^\d+\s+[A-Za-z]/;
// A meeting link or "Online" alone, but not a venue named "Online Brewing Co".
const ONLINE_MEETING_RE = /\b(?:zoom|google meet|microsoft teams|online (?:event|meeting|only)|virtual (?:event|meeting|run|hash))\b|^(?:online|virtual)$/i;

/**
 * #3272: the "Location:" (or "Where:") line of a Meetup description, for events
 * whose Meetup venue is missing or only "Online event". A street-address line
 * within the next three lines is appended ("Location: Reedy Creek Nature
 * Center" / "Parking Lot area #6" / "2986 ROCKY RIVER RD, Charlotte, NC 28215").
 * The search for it stops at the next field label. A placeholder ("TBD"), a
 * prose paragraph or a bled-together markdown value gives undefined.
 */
export function extractMeetupDescriptionLocation(desc: string | undefined): string | undefined {
  if (!desc) return undefined;
  // Street lines keep their leading digits, so only bold is stripped here.
  const lines = desc.split("\n").map((l) => l.replaceAll("**", "").trim()).filter(Boolean);
  let at = -1;
  let label: RegExpExecArray | null = null;
  while (!label && ++at < lines.length) label = LOCATION_LABEL_RE.exec(labelLine(lines[at]));
  if (!label) return undefined;
  // cleanLocationName rejects placeholders ("TBD", "T.B.A.") and strips URLs.
  const name = cleanLocationName(label[1].trim());
  if (!name || name.length > 100 || looksBledTogether(name) || ONLINE_MEETING_RE.test(name)) return undefined;
  for (const line of lines.slice(at + 1, at + 4)) {
    if (FIELD_LABEL_LINE_RE.test(labelLine(line))) break;
    if (STREET_LINE_RE.test(line) && line.length <= 100) {
      return name.toLowerCase().includes(line.toLowerCase()) ? name : `${name}, ${line}`;
    }
  }
  return name;
}

/** #3272: the Meetup venue, or with no real venue ("Online event") the description's "Location:" line. */
function eventLocation(venueLocation: string | undefined, desc: string | undefined): string | undefined {
  if (venueLocation && !ONLINE_VENUE_RE.test(venueLocation)) return venueLocation;
  return extractMeetupDescriptionLocation(desc) ?? venueLocation;
}

/** The template lines of a description, for a source that opted in. */
function templateFieldsFor(desc: string | null | undefined, enabled: boolean | undefined): Partial<RawEventData> {
  return enabled && desc ? extractTemplateFields(desc) : {};
}

/** Build a RawEventData from an Apollo event entry. */
export function buildRawEventFromApollo(
  ev: ApolloEvent,
  state: Record<string, Record<string, unknown>>,
  kennelTag: string,
  compiledPatterns?: [RegExp, string][],
  extractRunNumber = false,
  runNumberPrefix?: string,
  // Per-fetch context, bundled into one object so the signature stays within the
  // param-count budget. `blocks` are the group-template paragraph keys to strip
  // and `preCleaned` carries the already-computed cleaned description (wrapped so
  // a legitimately-`undefined` value is distinguishable from "not supplied" →
  // recompute) to avoid a second heavy cleanMeetupDescription (cheerio) pass per
  // event. `anchorTrail` opts the title run-number extractor into the
  // trail-context anchor (see `anchorTrailRunNumber`).
  opts?: {
    blocks?: Set<string>;
    preCleaned?: { value: string | undefined };
    anchorTrail?: boolean;
    titleRunNumberPatterns?: readonly RegExp[];
    readTemplateFields?: boolean;
  },
): RawEventData {
  const { date, startTime } = ev.dateTime
    ? extractDateTime(ev.dateTime)
    : { date: "", startTime: undefined };
  // endTime is HH:MM only, so cross-date end timestamps (overnight runs) are dropped.
  const endParts = ev.endTime ? extractDateTime(ev.endTime) : undefined;
  const endTime = endParts && endParts.date === date ? endParts.startTime : undefined;

  const venueInfo = resolveVenue(state, ev.venue);

  // Override kennelTag if title matches a kennel pattern
  let resolvedKennelTag = kennelTag;
  if (compiledPatterns && ev.title) {
    for (const [re, tag] of compiledPatterns) {
      if (re.test(ev.title)) {
        resolvedKennelTag = tag;
        break;
      }
    }
  }

  const { hares, titleForDisplay } = resolveMeetupHares(ev.description, ev.title);
  const cleanedDesc = opts?.preCleaned
    ? opts.preCleaned.value
    : cleanMeetupDescription(ev.description, state);
  // Group-template boilerplate (#2058/#2059/#2062): strip paragraph blocks the
  // group reuses verbatim across >= 2 events (the standing recurring-event
  // template), keeping any run-specific blocks. A fully templated description
  // collapses to `null` (explicit clear, per merge.ts UPDATE contract) so the
  // stored boilerplate is wiped; a description with no boilerplate is returned
  // untouched. Hare extraction above still runs on the raw description — only
  // the stored `description` field is affected. `blocks` is undefined (or empty)
  // when called outside fetch() / with no detected template, so the strip is
  // skipped entirely and prior behavior is preserved.
  const blocks = opts?.blocks;
  const finalDesc = capDescription(
    cleanedDesc !== undefined && blocks && blocks.size > 0
      ? stripBoilerplateBlocks(cleanedDesc, blocks)
      : cleanedDesc,
  );

  // #2229: lift the structured "Hash Cash"/"Cost" and "Trail"/"Trail type"
  // labels into typed fields. Read from cleanedDesc (the resolved description
  // BEFORE boilerplate stripping) so a templated Hash-Cash line — which is a
  // perfectly valid recurring cost — still yields a value even when the block is
  // stripped from the stored prose. The text also remains in `description`
  // (duplicate is fine). undefined when no label is present → merge preserves.
  const cost = extractMeetupCost(cleanedDesc);
  const trailType = extractMeetupTrailType(cleanedDesc);
  // Read from finalDesc, after the group template is stripped, so a standing
  // blurb's generic "Where:" line can't stand in for this event's place.
  const location = eventLocation(venueInfo.location, finalDesc ?? undefined);

  return {
    date,
    kennelTags: [resolvedKennelTag],
    title: cleanMeetupTitle(titleForDisplay),
    // Run-number extraction (with optional "R*n"-style prefix normalization)
    // lives in resolveRunNumber so this builder stays under the cognitive-
    // complexity budget. Display title keeps the kennel's stylization.
    // Use finalDesc (Apollo-ref-resolved + boilerplate-stripped), not the raw
    // ev.description, so a "$44" cache ref or a stale group-template "Trail #N"
    // can't drive the run number (#2200 review).
    runNumber: resolveRunNumber(ev.title, finalDesc, {
      extractRunNumber,
      runNumberPrefix,
      anchorTrail: opts?.anchorTrail,
      titleRunNumberPatterns: opts?.titleRunNumberPatterns,
    }),
    description: finalDesc,
    hares,
    cost,
    trailType,
    ...templateFieldsFor(cleanedDesc, opts?.readTemplateFields),
    location,
    latitude: venueInfo.latitude,
    longitude: venueInfo.longitude,
    startTime,
    endTime,
    sourceUrl: ev.eventUrl || undefined,
  };
}

/**
 * For recurring events (those with a `series` field), fetch the individual
 * detail page to get customized title/description. Template events on the
 * list page often show generic data ("Saturday Trail!") instead of the
 * per-occurrence customization ("SAVH3 Trail #1324!").
 *
 * Non-fatal: individual fetch failures fall back to the list page data.
 * Concurrency limited to 3 concurrent fetches with 300ms batch delay.
 */
async function enrichRecurringEvents(
  events: ApolloEvent[],
  headers: Record<string, string>,
): Promise<{ detailPagesFetched: number; detailPagesEnriched: number }> {
  const recurring = events.filter((ev) => ev.series && ev.eventUrl);
  if (recurring.length === 0) return { detailPagesFetched: 0, detailPagesEnriched: 0 };

  let detailPagesEnriched = 0;
  const CONCURRENCY = 3;
  const BATCH_DELAY_MS = 300;

  // Process in batches of CONCURRENCY
  for (let i = 0; i < recurring.length; i += CONCURRENCY) {
    if (i > 0) await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));

    const batch = recurring.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (ev) => {
        const res = await safeFetch(ev.eventUrl!, { headers });
        if (!res.ok) return null;
        const html = await res.text();
        const { events: detailEvents } = extractApolloEvents(html);
        // Find the matching event on the detail page
        const match = detailEvents.find((d) => d.id === ev.id);
        return match ?? null;
      }),
    );

    for (let j = 0; j < batch.length; j++) {
      const result = results[j];
      if (result.status === "fulfilled" && result.value) {
        const detail = result.value;
        const ev = batch[j];
        if (detail.title) ev.title = detail.title;
        if (detail.description) ev.description = detail.description;
        detailPagesEnriched++;
      }
    }
  }

  return { detailPagesFetched: recurring.length, detailPagesEnriched };
}

/**
 * Meetup.com HTML scraper adapter.
 *
 * Scrapes the public events page and extracts event data from the
 * embedded __APOLLO_STATE__ JSON (the Meetup v3 REST API was shut down
 * in Jan 2022 and the GraphQL API requires OAuth).
 *
 * Config: { groupUrlname: string, kennelTag: string }
 */
/**
 * Convert a (deduped, date-filtered, recurring-enriched) set of Apollo events
 * into RawEventData with this source's config: group-template boilerplate
 * stripping, cancelled / platform-departure skips, kennel routing and
 * run-number extraction. Shared by `MeetupAdapter.fetch()` and the gql2
 * history backfill (scripts/backfill-meetup-gql-history.ts), so archived
 * events get exactly the rules live ones do.
 */
export function apolloEventsToRawEvents(
  allApolloEvents: ApolloEvent[],
  mergedState: Record<string, Record<string, unknown>>,
  config: MeetupConfig,
) {
  const posts: SeriesPost[] = [];
  const errors: string[] = [];
  const parseErrors: { row: number; error: string }[] = [];
  // Detect group-template boilerplate structurally: a paragraph block the
  // group reuses verbatim across >= 2 events is part of its standing
  // recurring-event template, not run-specific notes (#2058/#2059/#2062).
  // Computed once over the post-enrichment event set (index-aligned with
  // allApolloEvents) so per-occurrence detail-page overrides are reflected.
  // The pre-cleaned values back the per-event "was boilerplate stripped?"
  // diagnostic below; the builder recomputes cleanMeetupDescription so both
  // stay consistent.
  const cleanedDescriptions = allApolloEvents.map((ev) =>
    cleanMeetupDescription(ev.description, mergedState),
  );
  // Strict-boolean opt-out (#2228): kennels whose real per-event body is a
  // shared run template (Paris/Sans Clue) skip boilerplate stripping entirely,
  // so the full description survives instead of collapsing to a title-echo.
  const boilerplateBlocks =
    config.keepRepeatedDescription === true
      ? new Set<string>()
      : detectBoilerplateBlocks(cleanedDescriptions);

  const compiledPatterns = compileKennelPatterns(config.kennelPatterns);
  const anchorTrailRunNumber = config.anchorTrailRunNumber === true;
  const titleRunNumberPatterns = compilePatterns(config.titleRunNumberPatterns ?? [], "i");
  const skipTitleRes = compilePatterns(config.skipTitlePatterns ?? [], "i");
  let foreignKennelSkipped = 0;
  const cancelledRuns: CancelledRun[] = [];
  let adminNoticeSkipped = 0;
  let boilerplateDescriptionsDropped = 0;
  // Collect the titles we drop as admin notices so admins can audit
  // false positives in the scrape diagnostics (#1728).
  const adminNoticeTitles: string[] = [];
  for (const [i, ev] of allApolloEvents.entries()) {
    try {
      if (!ev.dateTime) continue;
      // Drop platform-departure admin posts (kennel migration announcements,
      // farewell posts). Narwhal H3 surfaced "Moving to a new website site -
      // Last day in Meetup is March 10th" (#1689); Miami posted "...ARE
      // LEAVING MEETUP" (#1728). Routed through the shared skip-rules matcher
      // (#1739): the specific departure phrases drop unconditionally, while
      // the broad farewell words ("farewell"/"goodbye") are now signal-gated
      // so a real "Farewell Run Trail #42" still ingests. The farewell check
      // runs after the build, below, so the description's hares count too.
      if (ev.title && isDeparturePhraseTitle(ev.title)) {
        adminNoticeSkipped++;
        adminNoticeTitles.push(ev.title);
        continue;
      }
      if (ev.title && skipTitleRes.some((re) => re.test(ev.title!))) {
        foreignKennelSkipped++;
        continue;
      }
      // Strict-boolean check (CodeRabbit PR #1612 review): the config is
      // hydrated from persisted JSON, where any truthy value would pass
      // through unintentionally. Only literal `true` opts in.
      const shouldExtractRunNumber = config.extractRunNumber === true;
      // Reuse the pre-pass cleaned value (index-aligned) so the builder
      // doesn't re-run the heavy cleanMeetupDescription/cheerio parse.
      const cleanedBefore = cleanedDescriptions[i];
      const rawEvent = buildRawEventFromApollo(ev, mergedState, config.kennelTag, compiledPatterns, shouldExtractRunNumber, config.runNumberPrefix, { blocks: boilerplateBlocks, preCleaned: { value: cleanedBefore }, anchorTrail: anchorTrailRunNumber, titleRunNumberPatterns, readTemplateFields: config.readTemplateFields === true });
      // Drop cancelled events at ingest. Meetup's Apollo payload exposes
      // `status: "CANCELLED"` for trails that were called off (e.g.
      // Charlotte H3 #1235, Jan 10 — weather cancellation, re-held later
      // as a different trail with the same number). Without this filter
      // they show on HashTracks as normal past runs with no cancellation
      // indicator (#917). Reported separately so reconcile cancels the stored
      // run even when it was the only one listed. An occurrence of a series
      // changes its URL when Meetup gives it a numeric id, so it goes without.
      if (ev.status === "CANCELLED") {
        cancelledRuns.push(toCancelledRun(rawEvent, { ownPage: ev.series == null }));
        continue;
      }
      // #3343: a farewell word ("Heretics Trail - Irish Goodbye") drops the
      // event only when no run number or hare says it is a trail.
      if (ev.title && isFarewellNotice({ title: ev.title, runNumber: rawEvent.runNumber, hares: rawEvent.hares })) {
        adminNoticeSkipped++;
        adminNoticeTitles.push(ev.title!);
        continue;
      }
      // Count events whose description had boilerplate removed (fully nulled
      // or partially stripped) vs. its pre-strip cleaned value, cut to the
      // stored length so the cap alone doesn't count.
      if (cleanedBefore !== undefined && rawEvent.description !== capDescription(cleanedBefore)) {
        boilerplateDescriptionsDropped++;
      }
      posts.push({ id: ev.id, inSeries: ev.series != null, text: `${ev.title}\n${cleanedBefore ?? ""}`, raw: rawEvent });
    } catch (err) {
      // An error makes reconcile skip the source; a cancelled post isn't worth that.
      if (ev.status === "CANCELLED") continue;
      const msg = `Failed to parse event "${ev.id}": ${err instanceof Error ? err.message : String(err)}`;
      errors.push(msg);
      parseErrors.push({ row: i, error: msg });
    }
  }

  const { events, copiesDropped, copiesCleared } = dropSeriesCopies(posts);

  return {
    events,
    errors,
    parseErrors,
    cancelledSkipped: cancelledRuns.length,
    cancelledRuns,
    seriesCopiesDropped: copiesDropped,
    seriesCopiesCleared: copiesCleared,
    adminNoticeSkipped,
    adminNoticeTitles,
    boilerplateDescriptionsDropped,
    foreignKennelSkipped,
  };
}

export class MeetupAdapter implements SourceAdapter {
  type = "MEETUP" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    let config: MeetupConfig;
    try {
      config = validateSourceConfig<MeetupConfig>(source.config, "MeetupAdapter", {
        groupUrlname: "string",
        kennelTag: "string",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid source config";
      return { events: [], errors: [message], errorDetails: { fetch: [{ message }] } };
    }

    const { minDate, maxDate } = buildDateWindow(options?.days);

    const errorDetails: ErrorDetails = {};
    const events: RawEventData[] = [];
    const errors: string[] = [];

    const baseUrl = `https://www.meetup.com/${encodeURIComponent(config.groupUrlname)}/events/`;
    const pastUrl = `${baseUrl}?type=past`;
    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
    };

    // Fetch upcoming + past pages in parallel
    const [upcomingResult, pastResult] = await Promise.allSettled([
      safeFetch(baseUrl, { headers }),
      safeFetch(pastUrl, { headers }),
    ]);

    // Upcoming page must succeed (fatal)
    if (upcomingResult.status === "rejected") {
      const message = `Failed to fetch Meetup events: ${upcomingResult.reason instanceof Error ? upcomingResult.reason.message : String(upcomingResult.reason)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: baseUrl, message }] } };
    }
    const upcomingRes = upcomingResult.value;
    if (!upcomingRes.ok) {
      const message = `Meetup page error ${upcomingRes.status} for group "${config.groupUrlname}"`;
      return {
        events: [],
        errors: [message],
        errorDetails: { fetch: [{ url: baseUrl, status: upcomingRes.status, message }] },
      };
    }
    const upcomingHtml = await upcomingRes.text();
    const { events: upcomingEvents, state: upcomingState } = extractApolloEvents(upcomingHtml);

    // Past page is non-fatal
    let pastEvents: ApolloEvent[] = [];
    let pastState: Record<string, Record<string, unknown>> = {};
    if (pastResult.status === "fulfilled" && pastResult.value.ok) {
      const pastHtml = await pastResult.value.text();
      const extracted = extractApolloEvents(pastHtml);
      pastEvents = extracted.events;
      pastState = extracted.state;
    }

    // Merge Apollo states (upcoming takes priority for shared keys)
    const mergedState = { ...pastState, ...upcomingState };

    // Deduplicate events by id (upcoming takes priority)
    const upcomingIds = new Set(upcomingEvents.map((ev) => ev.id));
    const pastOnly = pastEvents.filter((ev) => !upcomingIds.has(ev.id));
    const idDedupedEvents = [...upcomingEvents, ...pastOnly];

    // Track IDs exclusive to the past page (Meetup limits past page to ~10 most recent)
    const pastOnlyIds = new Set(pastOnly.map((ev) => ev.id));

    // Deduplicate template vs customized occurrences sharing the same date
    // then filter to date window before enriching (avoids unnecessary detail page fetches).
    // Past-only events are exempt from minDate since the past page is already limited.
    const allApolloEvents = dedupByDate(idDedupedEvents).filter((ev) => {
      if (!ev.dateTime) return true; // keep for downstream skip
      const d = new Date(ev.dateTime);
      if (pastOnlyIds.has(ev.id)) return d <= maxDate;
      // Upcoming-page events: keep ALL scheduled future runs. Clipping the future
      // side (maxDate) silently dropped far-future events (#2195 Rubber City: 22
      // scheduled through Dec 31, only ~12 within the 90-day window survived). The
      // upcoming feed is self-bounding (only events the kennel created), and
      // returning the full set every scrape keeps reconcile consistent so the
      // far-future rows are never re-cancelled. Keep the minDate floor to drop a
      // stale upcoming row dated in the deep past.
      return d >= minDate;
    });

    // Enrich recurring events with detail page data (mutates in-place)
    const { detailPagesFetched, detailPagesEnriched } =
      await enrichRecurringEvents(allApolloEvents, headers);

    // Only error when the upcoming page lacks Apollo state entirely (structural breakage).
    // An empty group with valid Apollo state or events outside the date window is valid.
    const upcomingHasApolloState = Object.keys(upcomingState).length > 0;
    if (!upcomingHasApolloState && upcomingEvents.length === 0) {
      const message = "No __NEXT_DATA__ Apollo state found on upcoming events page — page structure may have changed";
      errors.push(message);
      errorDetails.parse = [{ row: 0, error: message }];
    }

    const converted = apolloEventsToRawEvents(allApolloEvents, mergedState, config);
    events.push(...converted.events);
    errors.push(...converted.errors);
    if (converted.parseErrors.length > 0) {
      errorDetails.parse = [...(errorDetails.parse ?? []), ...converted.parseErrors];
    }
    const { cancelledSkipped, adminNoticeSkipped, adminNoticeTitles, boilerplateDescriptionsDropped, foreignKennelSkipped, seriesCopiesDropped, seriesCopiesCleared } = converted;

    const hasErrorDetails = hasAnyErrors(errorDetails);

    return {
      events,
      errors,
      cancelledRuns: converted.cancelledRuns,
      errorDetails: hasErrorDetails ? errorDetails : undefined,
      diagnosticContext: {
        groupUrlname: config.groupUrlname,
        eventsFound: idDedupedEvents.length,
        upcomingEventsFound: upcomingEvents.length,
        pastEventsFound: pastEvents.length,
        pastEventsIngested: allApolloEvents.filter((ev) => pastOnlyIds.has(ev.id)).length,
        eventsAfterDedup: allApolloEvents.length,
        cancelledSkipped,
        adminNoticeSkipped,
        adminNoticeTitles,
        boilerplateDescriptionsDropped,
        foreignKennelSkipped,
        seriesCopiesDropped,
        seriesCopiesCleared,
        detailPagesFetched,
        detailPagesEnriched,
      },
    };
  }
}
