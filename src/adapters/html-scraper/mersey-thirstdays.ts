/**
 * Mersey Thirstdays Hash House Harriers (MTH3) HTML Scraper
 *
 * Scrapes merseythirstdayshash.com for upcoming and historical runs.
 * The site is IONOS MyWebsite (Jimdo) — static HTML, no proxy or
 * browser rendering needed.
 *
 * Two pages:
 *  1. /next-run-s/ — 7-8 upcoming runs with rich detail (venue, postcode,
 *     nearest station). Runs separated by dashed lines.
 *  2. /past-runs/ — ~597 historical runs (2006–2026). Year sections marked
 *     by ▲ YYYY ▲. Three distinct format eras.
 *
 * Biweekly Thursday at 7pm, Liverpool/Merseyside area. Runs meet at the On Inn
 * unless a "Meet:" line says otherwise.
 */
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import { namedOnAfterVenue } from "../on-after-text";
import * as cheerio from "cheerio";
import {
  chronoParseDate,
  decodeEntities,
  extractUkPostcode,
  googleMapsSearchUrl,
  stripPlaceholder,
  buildDateWindow,
  fetchHTMLPage,
} from "../utils";

const KENNEL_TAG = "MTH3";
const DEFAULT_START_TIME = "19:00";

/** Parsed fields from a single MTH3 run. */
export interface ParsedMerseyRun {
  runNumber?: number;
  runNumberRaw?: string; // "395a", "116b" — preserves letter suffixes
  date?: string; // YYYY-MM-DD
  startTime?: string;
  hares?: string;
  location?: string;
  locationUrl?: string;
  onAfter?: string; // the On Inn, when the run meets somewhere else
  nearestStation?: string;
  description?: string;
  trashUrl?: string;
  flashUrl?: string;
}

// ---------------------------------------------------------------------------
// Next Runs page parsing (/next-run-s/)
// ---------------------------------------------------------------------------

/**
 * Convert IONOS/Jimdo HTML to clean text.
 * Handles deeply nested `<div style="font-size:15.4px;">` elements.
 */
function htmlToMerseyText(html: string): string {
  let text = html;
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/(?:p|div)>/gi, "\n");
  text = text.replace(/<\/(strong|em|b|i|a|span)>/gi, "</$1> ");
  text = text.replace(/<[^>]+>/g, "");
  text = decodeEntities(text);
  return text
    .split("\n")
    .map((l) => l.replace(/\s{2,}/g, " ").replace(/\u00A0/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** "10 th April", as a date split across two tags comes out of htmlToMerseyText. */
const SPLIT_ORDINAL_RE = /(\d) (?=(?:st|nd|rd|th)\b)/gi;

/** The date on a line, or null when it only holds a time ("6pm start" is not a run today). */
function parseRunDate(line: string): string | null {
  return chronoParseDate(line.replace(SPLIT_ORDINAL_RE, "$1"), "en-GB", undefined, { requireCertainDate: true });
}

const RUN_HEADER_RE = /\bRun\s+\d+\b/i;
/** Lines that can state the start; a buffet or train time sits on its own line. */
const START_LINE_RE = /\b(?:meet|start(?:ing)?|n\.?b)\b/i;
/** Labelled lines whose text can hold "start" or a time that isn't the run's. */
const NOT_START_LINE_RE = /^(?:Hares?|On Inn|Nearest station)\b/i;
const CLOCK_TIME_RE = /\b(\d{1,2})(?:[:.](\d{2}))?\s?([ap])\.?m\b/i;

/**
 * The line that states when to meet, and that time as "HH:MM". Only the date
 * line, the "Run NNN" line and "meet" / "start" / "N.B." lines count. "6pm for
 * 6:30pm start" is 18:00: the usual 7pm is when people meet, too.
 */
function findStartTime(lines: string[], dateLine: string): { line: string; time: string } | null {
  for (const line of lines) {
    const statesStart = line === dateLine || RUN_HEADER_RE.test(line) || START_LINE_RE.test(line);
    if (!statesStart || NOT_START_LINE_RE.test(line)) continue;
    const match = CLOCK_TIME_RE.exec(line);
    if (!match) continue;
    const hour = (Number(match[1]) % 12) + (match[3].toLowerCase() === "p" ? 12 : 0);
    return { line, time: `${String(hour).padStart(2, "0")}:${match[2] ?? "00"}` };
  }
  return null;
}

/** "17th December 6pm for 6:30pm start!" → "6pm for 6:30pm start" */
function startNote(line: string): string {
  const note = isRunDateHeading(line) ? line.replace(/^\S+\s+[a-z]+/i, "") : line;
  // A loop, because a regex anchored to the end backtracks on long runs of "*".
  let from = 0;
  let to = note.length;
  while (from < to && " *".includes(note[from])) from++;
  while (to > from && " *!.".includes(note[to - 1])) to--;
  return note.slice(from, to);
}

/** Lines a venue can't run on into. */
const VENUE_END_RE = /^(?:Nearest station|Meet|On Inn|Get your|Please|Starting from|Hare)/i;

/** The venue after a "Meet:" or "On Inn:" label, over as many lines as it takes. */
function readVenue(lines: string[], labelRe: RegExp): string | undefined {
  const start = lines.findIndex((line) => labelRe.test(line));
  if (start < 0) return undefined;
  const parts = [lines[start].slice(lines[start].search(labelRe)).replace(labelRe, "")];
  for (const line of lines.slice(start + 1)) {
    if (VENUE_END_RE.test(line)) break;
    parts.push(line);
  }
  const venue = parts
    .join("\n")
    // A postcode wrapped onto the next line ("CH48" / "0QB") is one postcode.
    .replace(/([A-Z]\d[A-Z\d]?)\n(?=\d[A-Z]{2}\b)/g, "$1 ")
    .split(/[\n,]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  return stripPlaceholder(venue);
}

/**
 * Parse a single "next run" block (text between dash separators).
 * Exported for unit testing.
 */
export function parseMerseyNextRunBlock(block: string): ParsedMerseyRun | null {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;

  const result: ParsedMerseyRun = {};

  // Find date — first line that looks like a UK date
  let dateLine = "";
  for (const line of lines) {
    const date = parseRunDate(line);
    if (date) {
      result.date = date;
      dateLine = line;
      break;
    }
  }
  if (!result.date) return null;

  // Run number: "Run NNN" or "Run NNN" (sometimes in bold)
  for (const line of lines) {
    const runMatch = /\bRun\s+(\d+)\b/i.exec(line);
    if (runMatch) {
      result.runNumber = parseInt(runMatch[1], 10);
      break;
    }
  }

  const fullText = lines.join("\n");

  // Hare(s)
  const haresMatch = /Hares?\s*:\s*(.+)/i.exec(fullText);
  if (haresMatch) {
    result.hares = stripPlaceholder(haresMatch[1].split("\n")[0].trim());
  }

  // The meeting point, else the On Inn, where runs meet unless told otherwise
  const onInn = readVenue(lines, /\bOn Inn:/i);
  const meet = readVenue(lines, /^Meet:/i);
  const meetingPoint = meet ?? onInn;
  if (meetingPoint) {
    result.location = meetingPoint;
    const postcode = extractUkPostcode(meetingPoint);
    if (postcode) result.locationUrl = googleMapsSearchUrl(postcode);
  }
  if (meet) result.onAfter = namedOnAfterVenue(onInn) ?? undefined;

  // Starting from (A-to-B runs)
  if (!result.location) {
    const startMatch = fullText.match(/Starting from:\s*(.+)/i);
    if (startMatch) {
      const loc = startMatch[1].split("\n")[0].trim();
      const venue = stripPlaceholder(loc);
      if (venue) {
        result.location = venue;
        const postcode = extractUkPostcode(venue);
        if (postcode) result.locationUrl = googleMapsSearchUrl(postcode);
      }
    }
  }

  // Fallback: look for a line with a UK postcode that isn't a labeled field
  if (!result.location) {
    for (const line of lines) {
      if (/^(Hare|Run |On Inn|Nearest|Starting|Get |-)/i.test(line)) continue;
      const postcode = extractUkPostcode(line);
      if (postcode) {
        result.location = line;
        result.locationUrl = googleMapsSearchUrl(postcode);
        break;
      }
    }
  }

  // Nearest station
  const stationMatch = /Nearest station:\s*(.+)/i.exec(fullText);
  if (stationMatch) {
    result.nearestStation = stationMatch[1].split("\n")[0].trim();
  }

  const start = findStartTime(lines, dateLine);
  result.startTime = start?.time ?? DEFAULT_START_TIME;

  // Build description from notable lines
  const descParts: string[] = [];
  // "6pm for 6:30pm start!" says more than the stored time does.
  if (start && start.time !== DEFAULT_START_TIME) descParts.push(startNote(start.line));
  if (result.nearestStation) descParts.push(`Nearest station: ${result.nearestStation}`);
  // Capture special event details
  for (const line of lines) {
    if (/celebration|cruise|island run|a to b run/i.test(line) && !descParts.includes(line)) {
      descParts.push(line);
    }
  }
  if (descParts.length > 0) result.description = descParts.join(". ");

  // Require at least one event-identifying field beyond a bare date.
  // Blocks with only an implied date (e.g., from "7pm" in instruction text)
  // are not real events.
  if (!result.runNumber && !result.hares && !result.location) return null;

  return result;
}

// Month prefixes for the strict date-heading detector below. Kept as a Set
// lookup rather than a 12-branch regex alternation (cheaper + dodges Sonar's
// regex-complexity rule — see memory feedback_sonar_s5843).
const MONTH_PREFIXES = new Set([
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
]);

/**
 * Strict "is this line a run-date heading?" check for segment-boundary
 * detection. Deliberately NOT `chronoParseDate`: chrono extracts a date from
 * any string that merely *contains* a date-ish token ("Meet 7pm" → today,
 * "see you at 8" → today), which would make detail lines false segment
 * boundaries. The source's date headings always lead with a day ordinal + a
 * month name ("28th May", "18th June ** Note 6pm start! **"), so we require
 * exactly that shape at the start of the line.
 */
function isRunDateHeading(line: string): boolean {
  const m = /^\d{1,2}(?:st|nd|rd|th)?\s+([a-z]{3})/i.exec(line);
  return !!m && MONTH_PREFIXES.has(m[1].toLowerCase());
}

/**
 * Sub-split a dashed block that contains more than one `Run NNN` header.
 *
 * The dash separators are the primary delimiter, but if the source ever drops
 * or shortens one (HTML edit, copy-paste slip) two runs land in a single block.
 * `parseMerseyNextRunBlock` then reads the FIRST date / run / hare it finds and
 * silently discards the second run — the mechanism behind the #1709 duplicate
 * run-602 row and the backward hare bleed (a `Hare: TBC` run inheriting the
 * next block's hare). Splitting on run-header boundaries makes parsing robust
 * to a missing dash: each run anchors its own segment, and the date heading
 * that sits just above the `Run NNN` header (this source always lists the date
 * first) is pulled into that run's segment.
 *
 * Boundary rule: this source puts the date heading on the line DIRECTLY above
 * each `Run NNN` header (verified live: "18th June …" / "Run 603"). So the
 * split point for run k>0 is `runIdx-1` iff that line is a date heading. This
 * is what distinguishes the date-above layout from a date-below one: in a
 * date-below block the line directly above a header is detail (e.g. a hare),
 * not a date, so the check fails and we don't split.
 *
 * Fail-safe: if any non-leading run header lacks a date heading directly above
 * it, we DON'T split — splitting blind would corrupt dates/hares (the very
 * failure this guards against). Returning the block whole preserves the prior
 * single-run behavior, and we `console.warn` so the anomaly surfaces in scrape
 * logs rather than silently mangling data (fail loud over silent corruption).
 *
 * Returns the block unchanged when it has 0–1 run headers.
 */
function subSplitRunBlock(block: string): string[] {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  const runIdxs: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (RUN_HEADER_RE.test(lines[i])) runIdxs.push(i);
  }
  if (runIdxs.length <= 1) return [block];

  // Boundary for run k>0 is the date heading directly above its header. The
  // first segment starts at line 0 to keep any leading detail; boundaries are
  // exclusive so a run's trailing detail stays with it until the next date.
  const starts: number[] = [0];
  for (let k = 1; k < runIdxs.length; k++) {
    const runIdx = runIdxs[k];
    const dateIdx = runIdx - 1;
    const prevStart = starts.at(-1) ?? 0;
    if (dateIdx <= prevStart || !isRunDateHeading(lines[dateIdx])) {
      // Date-directly-above assumption violated — refuse to split rather than
      // corrupt dates/hares across the merged runs.
      console.warn(
        `[mersey-thirstdays] merged block with no date heading directly above ` +
          `run header ${JSON.stringify(lines[runIdx])}; leaving block un-split.`,
      );
      return [block];
    }
    starts.push(dateIdx);
  }

  const segments: string[] = [];
  for (let k = 0; k < starts.length; k++) {
    const to = k + 1 < starts.length ? starts[k + 1] : lines.length;
    segments.push(lines.slice(starts[k], to).join("\n"));
  }
  return segments;
}

/** Count populated detail fields — used to keep the richer of two run records. */
function countRunFields(run: ParsedMerseyRun): number {
  let n = 0;
  if (run.hares) n++;
  if (run.location) n++;
  if (run.nearestStation) n++;
  if (run.description) n++;
  return n;
}

/** One run is one number on one date. */
const runKey = (runNumber: number | null | undefined, date: string | undefined) => `${runNumber}|${date}`;

/**
 * Drop repeated records of one run, keeping the most detailed.
 * A clean sub-split shouldn't produce any, but this guards against the page
 * listing a run twice. The same number on another date stays: 616 was both
 * 17 December 2026 and 14 January 2027.
 */
function dedupRuns(runs: ParsedMerseyRun[]): ParsedMerseyRun[] {
  const indexByRun = new Map<string, number>();
  const out: ParsedMerseyRun[] = [];
  for (const run of runs) {
    if (run.runNumber == null) {
      out.push(run);
      continue;
    }
    const key = runKey(run.runNumber, run.date);
    const existingIdx = indexByRun.get(key);
    if (existingIdx === undefined) {
      indexByRun.set(key, out.length);
      out.push(run);
    } else if (countRunFields(run) > countRunFields(out[existingIdx])) {
      out[existingIdx] = run;
    }
  }
  return out;
}

/**
 * Parse the full next-runs page text into runs.
 * Exported for unit testing.
 */
export function parseMerseyNextRuns(text: string): ParsedMerseyRun[] {
  // Split on dashed lines (10+ hyphens), then defensively sub-split any block
  // that merged two runs (missing/short separator) on run-header boundaries.
  const blocks = text.split(/-{10,}/);
  const runs: ParsedMerseyRun[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    for (const segment of subSplitRunBlock(block)) {
      const parsed = parseMerseyNextRunBlock(segment);
      if (parsed) runs.push(parsed);
    }
  }

  return dedupRuns(runs);
}

/** Labels printed under every run, whatever happens to its "Run NNN" header. */
const RUN_LABEL_RE = /\b(?:Hares?|On Inn):/i;
/** "No run" / "no runs": how the page marks a skipped Thursday. */
const NO_RUN_RE = /\bno runs?\b/i;

/**
 * Why the next-runs page can't be trusted, or null when it can: its runs were
 * read, or it has none.
 *
 * - Read: a "Run NNN" header has its date on the line above (or its own). Having
 *   parsed a run isn't enough, since that takes the first date in a block, and a
 *   list of later years' special runs ("8th July 2027, …") follows the last one.
 * - None: the page has listed at least two runs in every copy checked
 *   (2023-2026), so an empty one has to say so, and may not show a run header, a
 *   run label or a date. "31st December / No run" is fine.
 */
function unreadableNextRunsReason(text: string, runCount: number): string | null {
  if (!text) return "the page is blank";
  const lines = text.split("\n");
  const headers = lines.flatMap((line, i) => (RUN_HEADER_RE.test(line) ? [i] : []));
  const hasDatedHeader = headers.some((i) => parseRunDate(lines[i - 1] ?? "") ?? parseRunDate(lines[i]));
  if (runCount > 0 && (headers.length === 0 || hasDatedHeader)) return null;

  const hasUnreadRun = headers.length > 0 || lines.some((line, i) =>
    RUN_LABEL_RE.test(line) ||
    (isRunDateHeading(line) && !NO_RUN_RE.test(`${line} ${lines[i + 1] ?? ""}`)));
  if (hasUnreadRun) return "could not read any of the runs listed";
  return NO_RUN_RE.test(text) ? null : "no runs found, and no note that there are none";
}

// ---------------------------------------------------------------------------
// Past Runs page parsing (/past-runs/)
// ---------------------------------------------------------------------------

/**
 * Split past runs text into year sections by ▲ YYYY ▲ markers.
 * Returns a Map of year → array of run-line strings.
 * Exported for unit testing.
 */
export function splitByYearMarkers(text: string): Map<number, string[]> {
  const sections = new Map<number, string[]>();

  // Split on year markers: ▲  YYYY  ▲ (with variable whitespace)
  const parts = text.split(/▲\s*(\d{4})\s*▲/);
  // parts: [before_first_marker, year1, section1_text, year2, section2_text, ...]

  // Year markers are footer-style: ▲ YYYY ▲ marks the END of year YYYY.
  // Content before ▲ YYYY ▲ belongs to year YYYY.
  // Content after ▲ YYYY ▲ belongs to year YYYY - 1.
  let currentYear: number | null = null;
  if (parts.length >= 2) {
    currentYear = parseInt(parts[1], 10);
    if (parts[0].trim()) {
      sections.set(currentYear, splitIntoRunLines(parts[0]));
    }
  }

  // Process paired year/text sections
  for (let i = 1; i < parts.length - 1; i += 2) {
    const year = parseInt(parts[i], 10);
    const sectionText = parts[i + 1] || "";
    if (!isNaN(year) && sectionText.trim()) {
      sections.set(year - 1, splitIntoRunLines(sectionText));
    }
  }

  return sections;
}

/** Split a year section into individual run lines. */
function splitIntoRunLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 3 && /^\d{1,3}[a-z]?\s/.test(l));
}

/**
 * Parse a single past run line into structured data.
 * Handles three format eras:
 *   Modern (2023+):  "597 19th March Hare 10 Seconds. Ring O' Bells, West Kirby"
 *   Mid (2022-2023): "488 6 Jan Hare: ET, The Railway, Liverpool"
 *   Old (2006-2021): "139 17 Dec Yuet Ben, Liverpool Hare: go On go On"
 *
 * Exported for unit testing.
 */
export function parseMerseyPastRunLine(
  text: string,
  year: number,
): ParsedMerseyRun | null {
  if (!text.trim()) return null;

  // Extract run number (possibly with letter suffix)
  const runNumMatch = /^(\d{1,3}[a-z]*)\s+/i.exec(text);
  if (!runNumMatch) return null;

  const runNumberRaw = runNumMatch[1];
  const numericPart = parseInt(runNumberRaw, 10);
  const afterRunNum = text.slice(runNumMatch[0].length).trim();

  // Extract date: first part matching day+month pattern
  const dateMatch = /^(\d{1,2}(?:st|nd|rd|th)?\s+\w+)\s*/i.exec(afterRunNum);
  if (!dateMatch) return null;

  const dateStr = `${dateMatch[1]} ${year}`;
  const date = chronoParseDate(dateStr, "en-GB");
  if (!date) return null;

  const afterDate = afterRunNum.slice(dateMatch[0].length).trim();

  const result: ParsedMerseyRun = {
    runNumber: numericPart,
    runNumberRaw,
    date,
    startTime: DEFAULT_START_TIME,
  };

  // Strip Trash/Flash/Trail link text from the end
  const cleanedText = afterDate
    .replace(/\s*(?:Trash|Flash|Trail)\s*/gi, " ")
    .trim();

  // Determine format era and extract hare + location
  // Check for "Hare:" or "Hares:" with colon (mid + old era)
  const hareColonMatch = /\bHares?:\s*/i.exec(cleanedText);
  // Check for "Hare " or "Hares " without colon (modern era)
  const hareNoColonMatch = /\bHares?\s+(?!:)/i.exec(cleanedText);

  if (hareColonMatch) {
    const harePos = hareColonMatch.index;
    const beforeHare = cleanedText.slice(0, harePos).trim();
    const afterHare = cleanedText.slice(harePos + hareColonMatch[0].length).trim();

    if (beforeHare.length > 0) {
      // Old format: location BEFORE hare (e.g., "Yuet Ben, Liverpool Hare: Name")
      result.location = beforeHare.replace(/,\s*$/, "").trim();
      result.hares = afterHare.replace(/[.,]\s*$/, "").trim() || undefined;
    } else {
      // Mid format: "Hare: name, location"
      const parts = afterHare.split(/,\s*/);
      if (parts.length >= 2) {
        result.hares = parts[0].trim() || undefined;
        result.location = parts.slice(1).join(", ").replace(/[.,]\s*$/, "").trim();
      } else {
        result.hares = afterHare.replace(/[.,]\s*$/, "").trim() || undefined;
      }
    }
  } else if (hareNoColonMatch) {
    // Modern format: "Hare Name. Location"
    const harePos = hareNoColonMatch.index;
    const afterHareKeyword = cleanedText.slice(harePos + hareNoColonMatch[0].length).trim();

    // Split on period — hare name ends at ".", location follows
    const periodIdx = afterHareKeyword.indexOf(".");
    if (periodIdx > 0) {
      result.hares = afterHareKeyword.slice(0, periodIdx).trim() || undefined;
      result.location = afterHareKeyword.slice(periodIdx + 1).replace(/,\s*$/, "").trim();
    } else {
      // No period — try comma split
      const commaParts = afterHareKeyword.split(/,\s*/);
      if (commaParts.length >= 2) {
        result.hares = commaParts[0].trim() || undefined;
        result.location = commaParts.slice(1).join(", ").replace(/[.,]\s*$/, "").trim();
      } else {
        result.hares = afterHareKeyword.replace(/[.,]\s*$/, "").trim() || undefined;
      }
    }
  } else {
    // No hare marker — might be a special event
    if (cleanedText) {
      result.location = cleanedText.replace(/[.,]\s*$/, "").trim();
    }
  }

  // Clean up hares
  if (result.hares) {
    result.hares = stripPlaceholder(result.hares);
  }

  // Extract postcode from location
  if (result.location) {
    const postcode = extractUkPostcode(result.location);
    if (postcode) result.locationUrl = googleMapsSearchUrl(postcode);
  }

  return result;
}

/**
 * Extract Trash/Flash URLs from HTML for a specific run number.
 */
function extractTrashFlashUrls(
  $: cheerio.CheerioAPI,
  runNumber: number | undefined,
): { trashUrl?: string; flashUrl?: string } {
  if (!runNumber) return {};
  const result: { trashUrl?: string; flashUrl?: string } = {};
  // Anchor on non-digit after run number to avoid Run1 matching Run10/Run100
  const pattern = new RegExp(`Run\\s*${runNumber}(?!\\d)`);

  $("a").each((_, el) => {
    const href = $(el).attr("href") || "";
    const text = $(el).text().trim().toLowerCase();
    if (text === "trash" && pattern.test(href)) {
      result.trashUrl = href;
    }
    if (text === "flash" && pattern.test(href)) {
      result.flashUrl = href;
    }
  });

  return result;
}

/**
 * Give an upcoming run its own source URL when an earlier run has its number.
 *
 * Works around merge's date correction, which takes one number and one source URL
 * on two dates within 30 days for a run whose date changed, and moves the earlier
 * event to the later date. The fragment still opens the page. `eventLabel` would
 * also keep them apart (Mijas 1999a/1999b), but shows as a badge and this site
 * prints no letter. The fragment counts runs rather than naming the date, so a
 * later run that really changes date is still moved, not duplicated.
 *
 * `readRuns` is every run on both pages, before the date-window filter, so the
 * URL holds once the earlier run has moved to the past-runs page. If neither page
 * gives the earlier run (past-runs failed to load, say), the later one gets the
 * plain URL for that scrape. Merge matches a same-day event first, so nothing
 * moves as long as an earlier scrape already created the later run's event.
 */
function separateRepeatedNumbers(
  events: RawEventData[],
  nextRunsUrl: string,
  readRuns: ParsedMerseyRun[],
): void {
  for (const event of events) {
    if (event.runNumber == null || event.sourceUrl !== nextRunsUrl) continue;
    const earlierDates = new Set(readRuns
      .filter((run) => run.runNumber === event.runNumber && run.date && run.date < event.date)
      .map((run) => run.date));
    if (earlierDates.size > 0) {
      event.sourceUrl = `${nextRunsUrl}#run-${event.runNumber}-${earlierDates.size + 1}`;
    }
  }
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export class MerseyThirstdaysAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const nextRunsUrl = source.url || "https://www.merseythirstdayshash.com/next-run-s/";
    const config = (source.config as Record<string, unknown>) ?? {};
    const pastRunsUrl = (config.pastRunsUrl as string) || null;

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const { minDate, maxDate } = buildDateWindow(options?.days ?? 7300);

    let fetchDurationMs = 0;
    let structureHash: string | undefined;
    let nextRunsCount = 0;
    let pastRunsCount = 0;
    const readRuns: ParsedMerseyRun[] = [];

    // --- Fetch and parse next-runs page ---
    const nextPage = await fetchHTMLPage(nextRunsUrl);
    if (nextPage.ok) {
      fetchDurationMs += nextPage.fetchDurationMs;
      structureHash = nextPage.structureHash;
      const { $ } = nextPage;

      try {
        const container = $(".module-type-text.diyfeLiveArea").first();
        const html = container.html() ?? $("body").html() ?? "";
        const text = htmlToMerseyText(html);
        const runs = parseMerseyNextRuns(text);

        // The past runs keep the scrape non-empty, so nothing else would notice
        // a next-runs page that stopped parsing (#3134). Judged on what was read,
        // not on nextRunsCount, which leaves out runs outside the date window.
        const reason = runs.length === 0 && container.length === 0
          ? "no text module found"
          : unreadableNextRunsReason(text, runs.length);
        if (reason) {
          const msg = `Next-runs page: ${reason} (${nextRunsUrl})`;
          errors.push(msg);
          (errorDetails.parse ??= []).push({ row: 0, section: "next-runs", error: msg });
        }

        for (const run of runs) {
          if (!run.date) continue;
          readRuns.push(run);
          const eventDate = new Date(run.date + "T12:00:00Z");
          if (eventDate < minDate || eventDate > maxDate) continue;

          const title = run.runNumber
            ? `${KENNEL_TAG} #${run.runNumber}`
            : KENNEL_TAG;

          events.push({
            date: run.date,
            kennelTags: [KENNEL_TAG],
            runNumber: run.runNumber,
            title,
            hares: run.hares,
            location: run.location,
            locationUrl: run.locationUrl,
            onAfter: run.onAfter,
            startTime: run.startTime ?? DEFAULT_START_TIME,
            sourceUrl: nextRunsUrl,
            description: run.description,
          });
          nextRunsCount++;
        }
      } catch (err) {
        errors.push(`Next runs parse error: ${err}`);
        (errorDetails.parse ??= []).push({
          row: 0,
          section: "next-runs",
          error: String(err),
        });
      }
    } else {
      errors.push(...nextPage.result.errors);
    }

    // --- Fetch and parse past-runs page ---
    if (pastRunsUrl) {
      const pastPage = await fetchHTMLPage(pastRunsUrl);
      if (pastPage.ok) {
        fetchDurationMs += pastPage.fetchDurationMs;
        const { $ } = pastPage;

        try {
          const container = $(".module-type-text.diyfeLiveArea").first();
          const html = container.html() ?? $("body").html() ?? "";
          const text = htmlToMerseyText(html);
          const yearSections = splitByYearMarkers(text);

          // Runs already read from the next-runs page
          const seenRuns = new Set(events.map((e) => runKey(e.runNumber, e.date)));

          for (const [year, lines] of yearSections) {
            for (const line of lines) {
              try {
                const run = parseMerseyPastRunLine(line, year);
                if (!run || !run.date) continue;
                readRuns.push(run);

                // Skip if already have this run from next-runs page (richer data)
                if (seenRuns.has(runKey(run.runNumber, run.date))) continue;

                const eventDate = new Date(run.date + "T12:00:00Z");
                if (eventDate < minDate || eventDate > maxDate) continue;

                // Extract Trash/Flash URLs
                const links = extractTrashFlashUrls($, run.runNumber);

                const descParts: string[] = [];
                if (links.trashUrl) descParts.push(`Trash: ${links.trashUrl}`);
                if (links.flashUrl) descParts.push(`Flash: ${links.flashUrl}`);

                const title = run.runNumber
                  ? `${KENNEL_TAG} #${run.runNumber}`
                  : KENNEL_TAG;

                events.push({
                  date: run.date,
                  kennelTags: [KENNEL_TAG],
                  runNumber: run.runNumber,
                  title,
                  hares: run.hares,
                  location: run.location,
                  locationUrl: run.locationUrl,
                  startTime: DEFAULT_START_TIME,
                  sourceUrl: pastRunsUrl,
                  description: descParts.length > 0 ? descParts.join("\n") : undefined,
                });
                pastRunsCount++;
              } catch (lineErr) {
                (errorDetails.parse ??= []).push({
                  row: 0,
                  section: `past-runs-${year}`,
                  error: String(lineErr),
                  rawText: line.slice(0, 200),
                });
              }
            }
          }
        } catch (err) {
          errors.push(`Past runs parse error: ${err}`);
          (errorDetails.parse ??= []).push({
            row: 0,
            section: "past-runs",
            error: String(err),
          });
        }
      } else {
        errors.push(...pastPage.result.errors);
      }
    }

    separateRepeatedNumbers(events, nextRunsUrl, readRuns);

    const hasErrors = hasAnyErrors(errorDetails);
    return {
      events,
      errors,
      structureHash,
      errorDetails: hasErrors ? errorDetails : undefined,
      diagnosticContext: {
        nextRunsParsed: nextRunsCount,
        pastRunsParsed: pastRunsCount,
        totalEvents: events.length,
        fetchDurationMs,
      },
    };
  }
}
