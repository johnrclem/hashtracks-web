/**
 * Rhode Island Hash House Harriers (RIH3) Hareline Scraper
 *
 * Scrapes rih3.com/hareline.html — a classic static HTML page (CoffeeCup editor,
 * late 1990s) with a 5-column table: Date | Time | Run# | Hare | Directions.
 *
 * Two tables on the page: first is the hareline (upcoming runs), second is the
 * "Hareline Doghouse" (absent members) — skip the second.
 *
 * Dates are year-less (e.g., "Mon March 23") — chrono-node infers the year.
 * Hare names appear in <span> elements and as "and"/"&" text nodes between images.
 * Directions cell contains H2 title, narrative description, and Google Maps links.
 */

import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import {
  fetchHTMLPage,
  chronoParseDate,
  parse12HourTime,
  isPlaceholder,
  stripHtmlTags,
  cleanLocationName,
} from "../utils";

const DAY_PREFIX_RE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\.?\s+/i;

/** Reject a locationText that starts with a lowercase preposition/conjunction —
 *  those are sentence fragments bleeding through the strip cascade, not venues.
 *  Case-sensitive to preserve Title-Case venues like "On Tap Sports Bar" or
 *  "In-N-Out Burger". #816. */
const PROSE_LEAD_RE = /^(?:for|in|on|to|at|with|from|near|and|but|so|of|it['’]s|we['’]?re)\b/;

/** Max h2 length before we assume prose has bled into the title and keep
 *  only the first <br>-delimited segment. Motivated by rih3 #2095. #816. */
const MAX_H2_TITLE_LEN = 80;

/** Days to backdate the chrono reference so `forwardDate: true` doesn't push
 *  recent year-less dates (e.g., "March 23") into the next year when scraping
 *  shortly after the event. */
const RECENT_EVENT_TOLERANCE_DAYS = 7;

/** Match a street-address-shaped substring inside a directions paragraph —
 *  some prose followed by `, <City>, <STATE>` (e.g. `2203 Boston Neck Rd,
 *  Saunderstown, RI`). Used by #1427 to prefer the address sentence over
 *  the (sometimes jokey) anchor text of the first maps link in the cell.
 *
 *  Allows `.` inside the captured run so abbreviations like `St.`, `Rd.`,
 *  and `Ave.` parse correctly (Gemini PR review). The trailing `, <City>,
 *  <ST>` anchor + digit/street-hint guards in the caller filter out prose
 *  sentences that happen to contain a comma-separated proper-noun list. */
const ADDRESS_PATTERN_RE =
  /([^<>\n]{6,150}?,\s*[A-Z][A-Za-z\s'.-]{2,30},\s*[A-Z]{2})\b/;
const STREET_ADDRESS_HINT_RE = /\d|St\.|Street|Rd\.|Road|Ave|Avenue|Blvd|Lane|Ln\.|Way|Park|Beach|Drive|Dr\./i;
/** Strip everything up to and including the last "at"/"from"/"near" when it sits
 *  immediately before the street number — keeps `2203 Boston Neck Rd, …` and
 *  drops `The start is from the small (again) parking lot at`. */
const ADDRESS_LEADIN_RE = /^.*?\b(?:at|from|near)\s+(?=\d)/i;

/**
 * Extract hare name(s) from the hare cell HTML.
 *
 * Hare names appear as text inside <span>/<strong> elements, sometimes with
 * "and" or "&" separators. Extra content (song links, prose) appears in <p>
 * and <a> elements below hare images — removed before text extraction.
 */
export function extractHares(hareHtml: string): string | undefined {
  const $ = cheerio.load(hareHtml);

  // Remove non-hare content
  $("p").remove();
  $("a").remove();
  $("font").remove();

  // Each hare has a line of their own, often with a picture under it. The source
  // doesn't always put a newline by those tags, so the tags mark the breaks. #3526
  $("br, img").replaceWith("\n");

  const lines = $("body")
    .text()
    .split(/[\n\r]+/)
    .map((l) => l.trim())
    .map((l) => l.replace(/^(?:and|&)(?:\s+|$)/i, "").replace(/\s(?:and|&)$/i, "").trim())
    .filter((l) => l.length > 1);

  const names: string[] = [];
  let skipNext = false;
  for (const [i, line] of lines.entries()) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (isPlaceholder(line)) continue;
    // An open slot can run over two lines ("Hare / Needed"). Skip only those two:
    // a named hare may share the cell.
    const next = lines.at(i + 1);
    if (next !== undefined && isPlaceholder(`${line} ${next}`)) {
      skipNext = true;
      continue;
    }
    names.push(line);
  }

  return names.length > 0 ? names.join(", ") : undefined;
}

/** True when `text` opens with the (first) hare name — a sign the directions
 *  cell led with a narrative intro ("Hym Wrng Gye is setting 2 trails …")
 *  rather than a real title. The hare name belongs in the hare cell, never the
 *  title. Case-insensitive; ignores hare tokens under 3 chars to avoid spurious
 *  matches. (#2211) */
function startsWithHareName(text: string, hares: string | undefined): boolean {
  if (!hares) return false;
  const first = hares.split(",")[0]?.trim().toLowerCase();
  if (!first || first.length < 3) return false;
  const lower = text.trim().toLowerCase();
  if (!lower.startsWith(first)) return false;
  // Require a word boundary after the hare name so a name that is merely a
  // prefix of a longer word ("John" in "Johnathan Trail") doesn't suppress a
  // real title — only a true leading name ("John is setting …") counts.
  // Unicode-aware (`\p{L}`/`\p{N}`) so an accented next char (René) is still
  // treated as a word char rather than a false boundary (Gemini review).
  const nextChar = lower.charAt(first.length);
  return nextChar === "" || !/[\p{L}\p{N}]/u.test(nextChar);
}

/** Synthesized default title for a RIH3 row with no usable headline. Emitted as
 *  a concrete string (NOT `undefined`) so merge's resolveUpdatedTitle actively
 *  OVERWRITES a stale narrative title on an existing canonical — `undefined`
 *  would preserve any non-placeholder existing title, leaving #2103's narrative
 *  title stuck in production (Codex review). The `RIH3 Trail #N` shape is
 *  normalized to `Rhode Island H3 Trail #N` by merge's rewriteStaleDefaultTitle. */
function defaultRih3Title(runNumber: number | undefined): string {
  return runNumber ? `RIH3 Trail #${runNumber}` : "RIH3 Trail";
}

/** Extract the H2 title from a RIH3 directions cell, collapsing multi-segment
 *  bleed (#816). Falls back to the synthesized default — overwriting any stale
 *  title — when there is no headline OR when the headline is a narrative intro
 *  that leads with the hare name (#2211). */
function extractRih3Title(
  dir$: cheerio.CheerioAPI,
  hares: string | undefined,
  runNumber: number | undefined,
): string {
  // Normalize raw CRLF/LF in the HTML source to spaces so formatting line
  // wraps don't get mistaken for <br>-delimited segments. CodeRabbit PR #824.
  const h2Html = (dir$("h2").first().html() ?? "").replace(/\r?\n/g, " ");
  const h2Segments = stripHtmlTags(h2Html, "\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const h2Joined = h2Segments.join(" ");
  const h2Text =
    h2Joined.length > MAX_H2_TITLE_LEN && h2Segments[0]
      ? h2Segments[0]
      : h2Joined;
  if (!h2Text) return defaultRih3Title(runNumber);
  if (startsWithHareName(h2Text, hares)) return defaultRih3Title(runNumber);
  return h2Text;
}

/** Scan a RIH3 directions body (with `<h2>` and `<a>` text removed) for an
 *  address-shaped substring like `<text>, <City>, <ST>` and return it only if
 *  it has a digit and a road/street hint — otherwise prose like "the dog park
 *  at <Proper Noun>" sneaks through. (#1427) */
function findAddressInBody(dir$: cheerio.CheerioAPI): string | undefined {
  const bodyForAddress = dir$("body").clone();
  bodyForAddress.find("h2").remove();
  bodyForAddress.find("a").remove();
  const bodyText = bodyForAddress.text().replace(/\s+/g, " ").trim();
  const match = ADDRESS_PATTERN_RE.exec(bodyText);
  if (!match) return undefined;
  // Drop a leading narrative sentence so only the venue + address survives. The
  // ", City, ST" anchor often sits at the end of a paragraph that opens with
  // prose ("In his most efficient manner … The Wamsutta Middel School, 300
  // Locust St, Attleboro, MA") — keep only the text after the last sentence
  // period (abbreviation-aware, so "St. Mary's" is preserved). (#2211) */
  let core = match[1];
  const sentenceEnd = lastSentencePeriod(core);
  if (sentenceEnd >= 0) core = core.slice(sentenceEnd + 2);
  const candidate = core.replace(ADDRESS_LEADIN_RE, "").trim();
  const valid =
    candidate.length >= 8 &&
    candidate.length <= 150 &&
    /\d/.test(candidate) &&
    STREET_ADDRESS_HINT_RE.test(candidate);
  return valid ? candidate : undefined;
}

/** Clean up the maps-link anchor text by stripping common navigation lead-ins. */
function cleanMapsLinkText(mapsLink: cheerio.Cheerio<AnyNode>): string | undefined {
  if (!mapsLink.length) return undefined;
  const cleaned = mapsLink
    .text()
    .trim()
    .replace(/^Park\s+Here\.?\s*/i, "")
    .replace(/^(?:Get\s+directions?\s+to|Walk\s+to|Head\s+to|Just\s+)\s*/i, "")
    .replace(/^(?:a\s+)?(?:short\s+)?(?:bit\s+)?(?:from|near|by)\s+(?:the\s+)?/i, "")
    .trim();
  if (!cleaned || cleaned.length <= 3 || PROSE_LEAD_RE.test(cleaned)) return undefined;
  return cleaned;
}

/** A raw decimal lat/long pair ("41.631488, -71.571204") dumped into the
 *  Directions text — geocode anchor, not a venue name. */
const COORD_PAIR_RE = /-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/;

/** Reject a maps-anchor "venue" that is actually CTA flavor copy, a raw
 *  coordinate dump, or an On-After (On-On) venue rather than the start (#1890,
 *  Run #2101: "You know the spot. Go to 41.631488, -71.571204 On On at Tavern
 *  on the Hill????"). Gated on the standalone "On On"/"On-On" token so real
 *  venues that merely begin with "On" ("On Tap Sports Bar") are preserved. */
function isDirectionsCta(text: string): boolean {
  if (text.toLowerCase().startsWith("you know the spot")) return true;
  if (COORD_PAIR_RE.test(text)) return true;
  return /\bon[\s-]?on\b/i.test(text);
}

/** "starting from / start at / meeting at …" lead-ins that introduce the real
 *  meeting point in a RIH3 directions narrative. */
const START_PHRASES = [
  "starting from",
  "starting at",
  "start from",
  "start at",
  "starts from",
  "starts at",
  "meeting at",
  "meet at",
];

/** Street/title abbreviations whose trailing "." is NOT a sentence end — so a
 *  venue like "St. Mary's Hall" / "Mt. Hope Farm" / "Ft. Adams" isn't truncated
 *  to "St" / "Mt" / "Ft". */
const VENUE_ABBREVS = new Set([
  "st", "rd", "ave", "mt", "dr", "ft", "blvd", "ln", "pl", "ste",
  "no", "jr", "sr", "pt", "ct", "sq", "hwy", "rte",
]);

/** Index of the first sentence-ending "." (followed by a space) that is not part
 *  of a known abbreviation OR a single-letter middle initial ("John F. Kennedy
 *  Blvd"), or -1. Procedural (no anchored `(\w+)$` capture) to stay clear of
 *  Sonar's regex-complexity heuristics. */
function firstSentencePeriod(s: string): number {
  let from = 0;
  while (from < s.length) {
    const dot = s.indexOf(". ", from);
    if (dot < 0) return -1;
    const before = s.slice(0, dot);
    const lastToken = before.split(/[^A-Za-z]+/).pop() ?? "";
    // Single-letter tokens are middle initials (e.g. "F." in "John F. Kennedy") —
    // never a sentence end. Abbreviations must be 2+ chars to match VENUE_ABBREVS.
    if (lastToken.length > 1 && !VENUE_ABBREVS.has(lastToken.toLowerCase())) return dot;
    from = dot + 2;
  }
  return -1;
}

/** Index of the LAST sentence-ending "." (abbreviation-aware, via
 *  {@link firstSentencePeriod}), or -1. Used to strip a leading narrative
 *  sentence off a captured address candidate (#2211). */
function lastSentencePeriod(s: string): number {
  let idx = -1;
  let offset = 0;
  for (;;) {
    const next = firstSentencePeriod(s.slice(offset));
    if (next < 0) return idx;
    idx = offset + next;
    offset = idx + 2; // advance past the matched ". "
  }
}

/** Trim a captured start-venue at the first sentence/time terminator: a
 *  sentence-ending period (abbreviation periods preserved), a line break, or an
 *  " at <digit>" time marker ("… at 6:30pm"). Procedural to keep clear of Sonar
 *  S5852 (no `\s*`-adjacent alternation). */
function cutAtVenueTerminator(s: string): string {
  let end = s.length;
  const dot = firstSentencePeriod(s);
  if (dot >= 0) end = Math.min(end, dot);
  const nl = s.search(/[\n\r]/);
  if (nl >= 0) end = Math.min(end, nl);
  // Cut at an " at <time>" marker only when it's a real clock time (HH:MM or
  // H[ap]m) — NOT "at 5th Avenue" / "at 123 Main St" (gemini review). `\s?`
  // (bounded) rather than `\s*` keeps clear of Sonar S5852.
  const atTime = /\bat\s+\d{1,2}(?::\d{2}|\s?[ap]\.?m)/i.exec(s);
  if (atTime) end = Math.min(end, atTime.index);
  return s.slice(0, end);
}

/** Extract the start venue from a "(we'll be) starting from/at <venue>" sentence
 *  in the directions body — the actual meeting point. Preferred over a CTA /
 *  coordinate maps anchor (#1890). Operates on the body with <h2>/<a> removed so
 *  the title and link anchor text don't bleed in. */
function extractStartVenueFromBody(dir$: cheerio.CheerioAPI): string | undefined {
  const body = dir$("body").clone();
  body.find("h2").remove();
  body.find("a").remove();
  const text = body.text().replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  for (const phrase of START_PHRASES) {
    const idx = lower.indexOf(phrase);
    if (idx < 0) continue;
    let rest = text.slice(idx + phrase.length).trimStart().replace(/^the\s+/i, "");
    rest = cutAtVenueTerminator(rest).trim();
    if (rest.length >= 4 && !PROSE_LEAD_RE.test(rest)) return rest;
  }
  return undefined;
}

/** Resolve location + locationUrl from a RIH3 directions cell.
 *
 *  Precedence:
 *   1. Address-shaped sentence in the body ("… 2203 Boston Neck Rd, …, RI") —
 *      drops the maps URL because the first maps link often points at the wrong
 *      place (#1427).
 *   2. The maps-link anchor text, when it reads like a venue — but reject CTA
 *      flavor copy, raw coordinate dumps, and On-After venues (#1890).
 *   3. The explicit "starting from <venue>" sentence — the real meeting point,
 *      used when the anchor is unusable (Run #2101's anchor was the polluted
 *      "You know the spot. Go to <coords> On On at …").
 *  Every venue candidate is passed through the shared cleanLocationName. */
function resolveRih3Location(
  dir$: cheerio.CheerioAPI,
  mapsLink: cheerio.Cheerio<AnyNode>,
): { location: string | null | undefined; locationUrl: string | undefined } {
  const addressLocation = findAddressInBody(dir$);
  if (addressLocation) {
    return { location: addressLocation, locationUrl: undefined };
  }

  const href = mapsLink.length ? mapsLink.attr("href")?.trim() : undefined;

  // Track whether a candidate provided venue-shaped text that cleaned away to a
  // placeholder/non-venue (e.g. "Details to follow"). If so — and nothing else
  // yields a real venue — emit `null` (explicit clear) so the merge tri-state
  // wipes a stale canonical location, rather than `undefined` (preserve). Only
  // when NO candidate had any text do we preserve via `undefined`.
  let sawPlaceholder = false;

  const anchorText = cleanMapsLinkText(mapsLink);
  if (anchorText && !isDirectionsCta(anchorText)) {
    const cleaned = cleanLocationName(anchorText);
    if (cleaned !== null) return { location: cleaned, locationUrl: href };
    // Anchor passed the CTA filter but cleaned to a placeholder/non-venue.
    // Remember it (→ explicit null clear) but still try the start-sentence
    // fallback first: a placeholder anchor must not suppress a real
    // "starting from <venue>" sentence elsewhere in the cell.
    sawPlaceholder = true;
  }

  // Anchor missing or polluted — fall back to the start-sentence venue.
  const startVenue = extractStartVenueFromBody(dir$);
  if (startVenue) {
    const cleaned = cleanLocationName(startVenue);
    if (cleaned !== null) return { location: cleaned, locationUrl: href };
    sawPlaceholder = true;
  }

  // Placeholder text seen but no venue resolved → clear (null) and don't push a
  // maps URL we have no confidence in. No candidate text at all → preserve
  // (undefined) and keep the href as a bare geocode pin.
  return sawPlaceholder
    ? { location: null, locationUrl: undefined }
    : { location: undefined, locationUrl: href };
}

/**
 * Parse a single hareline table row into RawEventData.
 * Exported for unit testing.
 *
 * @param cells - text content of first 3 cells [date, time, runNumber]
 * @param hareHtml - innerHTML of the hare cell (td[3])
 * @param directionHtml - innerHTML of the directions cell (td[4])
 * @param sourceUrl - the source URL for attribution
 * @param referenceDate - reference date for year inference on year-less dates
 */
export function parseHarelineRow(
  cells: string[],
  hareHtml: string,
  directionHtml: string,
  sourceUrl: string,
  referenceDate?: Date,
): RawEventData | null {
  if (cells.length < 3) return null;

  // --- Date (year-less, e.g., "Mon March 23") ---
  const rawDate = cells[0]?.trim();
  if (!rawDate) return null;
  // Backdate reference by RECENT_EVENT_TOLERANCE_DAYS so forwardDate doesn't
  // push recent events to next year (e.g., scraping "March 23" on March 24
  // → 2027 without buffer)
  let ref = referenceDate;
  if (ref) {
    ref = new Date(ref);
    ref.setHours(0, 0, 0, 0);
    ref.setDate(ref.getDate() - RECENT_EVENT_TOLERANCE_DAYS);
  }
  const date = chronoParseDate(rawDate, "en-US", ref, {
    forwardDate: true,
  });
  if (!date) return null;

  // --- Time (12h, e.g., "6:30 PM" or "Mon 6:30 PM") ---
  const rawTime = (cells[1]?.trim() ?? "").replace(DAY_PREFIX_RE, "");
  const startTime = parse12HourTime(rawTime) || "18:30";

  // --- Run Number ---
  const runNum = parseInt(cells[2]?.trim() ?? "", 10);
  const runNumber = !isNaN(runNum) ? runNum : undefined;

  // --- Hares ---
  const hares = extractHares(hareHtml);

  // --- Directions cell: title, location, description ---
  const dir$ = cheerio.load(directionHtml);
  const title = extractRih3Title(dir$, hares, runNumber);
  const mapsLink = dir$(
    'a[href*="google.com/maps"], a[href*="maps.google"]',
  ).first();
  const { location, locationUrl } = resolveRih3Location(dir$, mapsLink);

  // Description: body text minus title and song links; preserve Facebook link
  const descRoot = dir$("body").clone();
  descRoot.find("h2").remove();
  descRoot
    .find('a[href*="Songs/"], a[href$=".txt"], a[href$=".rtf"]')
    .closest("p")
    .remove();
  // Convert Facebook link to plain text with URL instead of removing it
  descRoot.find('a[href*="facebook.com/groups"]').each((_, a) => {
    const $a = dir$(a);
    const href = $a.attr("href") ?? "";
    const text = $a.text().trim();
    $a.replaceWith(`${text} (${href})`);
  });
  // The source hand-codes anchor markup ENTITY-ENCODED in the Directions cell
  // (`&lt;a href="Songs/…"&gt;…&lt;/a href&gt;`). `cheerio.load()` decoded those
  // entities into plain text nodes, so the literal tags survive `.text()` and the
  // song-link removal above can't target them (#2141). A second pass through the
  // shared `stripHtmlTags()` helper re-parses the now-literal `<a>`/`</a href>`
  // fragments as real tags and drops them, keeping the visible link text.
  const description =
    stripHtmlTags(descRoot.text())
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[,\s]+/, "") || undefined;

  return {
    date,
    kennelTags: ["rih3"],
    title,
    runNumber,
    hares,
    location,
    locationUrl,
    startTime,
    sourceUrl,
    description,
  };
}

export class RIH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const harelineUrl = source.url || "https://rih3.com/hareline.html";

    const page = await fetchHTMLPage(harelineUrl);
    if (!page.ok) return page.result;

    const { $, structureHash, fetchDurationMs } = page;

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const scrapeDate = new Date();

    // Nov 2026 layout: every run is its own <table> holding one row of five
    // <th> cells (Date / Time / Run / Hare / Directions); previously one table
    // of <td> rows. Accept both, skip the "Date: Time: Run…" header row, and let
    // parseHarelineRow reject non-run rows (e.g. the Doghouse table).
    const rows = $("table tr");

    rows.each((i, el) => {
      const $row = $(el);
      const tds = $row.children("td, th");

      if (tds.length < 5) return;
      if (/^\s*Date:/i.test($(tds[0]).text())) return;

      try {
        // Extract text for simple columns
        const cells = tds
          .slice(0, 3)
          .map((_, td) => $(td).text().trim())
          .get();

        // Pass raw HTML for complex columns (hare + directions)
        const hareHtml = $(tds[3]).html() ?? "";
        const directionHtml = $(tds[4]).html() ?? "";

        const event = parseHarelineRow(
          cells,
          hareHtml,
          directionHtml,
          harelineUrl,
          scrapeDate,
        );
        if (event) events.push(event);
      } catch (err) {
        errors.push(`Error parsing row ${i}: ${err}`);
        (errorDetails.parse ??= []).push({
          row: i,
          error: String(err),
          rawText: $row.text().trim().slice(0, 2000),
        });
      }
    });

    const hasErrors = hasAnyErrors(errorDetails);

    return {
      events,
      errors,
      structureHash,
      errorDetails: hasErrors ? errorDetails : undefined,
      diagnosticContext: {
        rowsFound: rows.length,
        eventsParsed: events.length,
        fetchDurationMs,
      },
    };
  }
}
