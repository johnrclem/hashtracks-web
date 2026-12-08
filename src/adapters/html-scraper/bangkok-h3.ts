import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import {
  applyDateWindow,
  decodeEntities,
  fetchBrowserRenderedPage,
  fetchHTMLPage,
  type FetchHTMLSuccess,
  isoDate,
  MONTHS,
  normalizeHaresField,
  stripPlaceholder,
  stripZeroWidth,
  trimEdgeChars,
} from "../utils";
import { inferYearClosestToPublish } from "../year-inference";

/**
 * Bangkok Hash House Harriers (BKK H3) adapter.
 *
 * bangkokhhh.org is a Wix site, but Wix server-renders its rich-text blocks,
 * so a plain fetch carries the run text (verified 7 Dec 2026). Two pages:
 *
 *  - Home page: the next one or two weekly Saturday runs, e.g.
 *      "BH3 run no 2541 on 12 December at 1630 hrs"
 *      "Hare: ''Agent Orange''"
 *      "Location: Wat Toie, Pakkret, Nonthaburi"
 *    The dates carry no year; we take the year that puts the run nearest today.
 *  - /future-events: special runs, e.g. "27 Feb 2027: Vichai Senator Annual
 *    Snakehead run". Only rows with an explicit year are read: the page keeps
 *    stale year-less rows ("28 November: … outstation") that would otherwise
 *    become next-year phantoms.
 *
 * If the plain fetch finds no run header (Wix stopped server-rendering the
 * text), the home page is fetched again through the NAS browser render.
 */

const KENNEL_TAG = "bkk-h3";
const FUTURE_EVENTS_PATH = "/future-events";
const SATURDAY = 6;

const QUOTES = `'"‘’“”`;

/** "BH3 run no 2541 on …": the run number and the text after "on". */
const RUN_PREFIX_RE = /^BH3\s+run\s+no\.?\s*(\d{3,5})\s+on\s+(\S.*)$/i;

/** Lines after a header that still belong to it; the page puts 3–4 there. */
const MAX_BLOCK_LINES = 8;

/** "Dec", "December", "Sept" → 12/12/9; undefined for any other word. */
function monthFromName(word: string): number | undefined {
  const w = word.toLowerCase();
  return MONTHS[w] ?? (w === "sept" ? 9 : undefined);
}

/**
 * Text lines of every Wix rich-text block, in page order. `<br>`, paragraph
 * and heading boundaries become line breaks; zero-width characters (Wix
 * injects U+200B) are removed so anchored patterns match.
 */
export function wixTextLines($: CheerioAPI): string[] {
  const blocks = $('[data-testid="richTextElement"]');
  const roots = blocks.length > 0 ? blocks.toArray() : $("body").toArray();
  const lines: string[] = [];
  for (const root of roots) {
    const $root = $(root).clone();
    $root.find("br").replaceWith("\n");
    $root.find("p, h1, h2, h3, h4, h5, h6, li, div").append("\n");
    const text = stripZeroWidth(decodeEntities($root.text()));
    for (const raw of text.split("\n")) {
      const line = raw.replace(/\s+/g, " ").trim();
      if (line) lines.push(line);
    }
  }
  return lines;
}

/** "''Agent Orange''" → "Agent Orange"; "t b a" → undefined. */
function cleanValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const unquoted = trimEdgeChars(value, ` \t${QUOTES}`);
  if (!unquoted || /^t\.?\s*b\.?\s*[ac]\.?$/i.test(unquoted)) return undefined;
  return stripPlaceholder(unquoted);
}

/** Value of a "Label: value" line when its label is one of `labels` (lower case). */
function labelValue(line: string, labels: readonly string[]): string | undefined {
  const colon = line.indexOf(":");
  if (colon < 0 || !labels.includes(line.slice(0, colon).trim().toLowerCase())) return undefined;
  return cleanValue(line.slice(colon + 1));
}

interface DayMonth {
  day: number;
  month: number;
  year?: number;
  /** Index of the first token after the date. */
  next: number;
}

/** Whitespace-separated words with trailing punctuation dropped ("December," → "December"). */
function tokenize(text: string): string[] {
  return text.trim().split(/\s+/).map(stripTrailingPunctuation);
}

function stripTrailingPunctuation(token: string): string {
  let end = token.length;
  while (end > 0 && ".,;".includes(token[end - 1])) end--;
  return token.slice(0, end);
}

/** "12 December", "12th Dec.", "4 March 2028" at the start of `tokens` (from `tokenize`). */
function readDayMonth(tokens: string[]): DayMonth | undefined {
  const day = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(tokens[0] ?? "");
  const month = tokens[1] ? monthFromName(tokens[1]) : undefined;
  if (!day || month === undefined) return undefined;
  const year = /^\d{4}$/.test(tokens[2] ?? "") ? Number.parseInt(tokens[2], 10) : undefined;
  return { day: Number.parseInt(day[1], 10), month, year, next: year === undefined ? 2 : 3 };
}

/** "1630", "1630hrs", "16:30" → "16:30". */
function readClock(token: string | undefined): string | undefined {
  const m = /^(\d{1,2})[:.]?(\d{2})(?:hrs?)?$/i.exec(token ?? "");
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return undefined;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

interface RunHeader {
  runNumber: number;
  date: string;
  startTime?: string;
}

/** "BH3 run no 2541 on 12 December at 1630 hrs" (year and time optional). */
function parseRunHeader(line: string, now: Date): RunHeader | undefined {
  const m = RUN_PREFIX_RE.exec(line);
  if (!m) return undefined;
  const tokens = tokenize(m[2]);
  const when = readDayMonth(tokens);
  if (!when) return undefined;
  const date =
    when.year === undefined
      ? inferYearClosestToPublish(when.day, when.month, now.toISOString(), SATURDAY)
      : isoDate(when.year, when.month, when.day);
  if (!date) return undefined;
  const startTime = tokens[when.next]?.toLowerCase() === "at" ? readClock(tokens[when.next + 1]) : undefined;
  return { runNumber: Number.parseInt(m[1], 10), date, startTime };
}

/**
 * Parse the home page's run blocks. Each block starts at a "BH3 run no …"
 * header; Hare and Location are read only from the lines up to the next
 * header, so one run's fields never leak into another.
 */
export function parseHomeRuns(lines: string[], now: Date, sourceUrl: string): RawEventData[] {
  const events: RawEventData[] = [];
  for (let i = 0; i < lines.length; i++) {
    const header = parseRunHeader(lines[i], now);
    if (!header) continue;

    let hares: string | undefined;
    let location: string | undefined;
    for (const line of lines.slice(i + 1, i + 1 + MAX_BLOCK_LINES)) {
      if (RUN_PREFIX_RE.test(line)) break;
      hares ??= labelValue(line, ["hare", "hares"]);
      location ??= labelValue(line, ["location"]);
    }

    events.push({
      date: header.date,
      kennelTags: [KENNEL_TAG],
      runNumber: header.runNumber,
      hares: normalizeHaresField(hares),
      location,
      startTime: header.startTime,
      sourceUrl,
    });
  }
  return events;
}

/**
 * Parse /future-events rows that carry an explicit year ("27 Feb 2027:
 * Vichai Senator Annual Snakehead run"). The title is the row's first
 * sentence; "Run No 2555 'Nowroz Run" also yields its run number.
 */
export function parseFutureEvents(lines: string[], sourceUrl: string): RawEventData[] {
  const events: RawEventData[] = [];
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const tokens = tokenize(line.slice(0, colon));
    const when = readDayMonth(tokens);
    // The whole text before the colon must be the date, and it must carry a year.
    if (when?.year === undefined || tokens.length !== when.next) continue;
    const date = isoDate(when.year, when.month, when.day);
    const text = line.slice(colon + 1).trim();
    if (!date || !text) continue;

    const runMatch = /^Run\s+No\.?\s*(\d{3,5})\b/i.exec(text);
    const afterRun = runMatch ? text.slice(runMatch[0].length).trim() : text;
    const firstSentence = afterRun.split(". ")[0].replace(/\.$/, "");
    const title = trimEdgeChars(firstSentence, ` ${QUOTES}`) || undefined;

    events.push({
      date,
      kennelTags: [KENNEL_TAG],
      runNumber: runMatch ? Number.parseInt(runMatch[1], 10) : undefined,
      title,
      description: text === title ? undefined : text,
      sourceUrl,
    });
  }
  return events;
}

/** Home-page runs win; a future-events row on the same date only adds its title. */
export function mergeByDate(homeRuns: RawEventData[], specials: RawEventData[]): RawEventData[] {
  const byDate = new Map<string, RawEventData>();
  for (const run of homeRuns) {
    const kept = byDate.get(run.date);
    if (!kept) byDate.set(run.date, run);
    else console.warn(`BangkokH3: runs ${kept.runNumber} and ${run.runNumber} share ${run.date}; kept ${kept.runNumber}`);
  }
  for (const special of specials) {
    const run = byDate.get(special.date);
    if (!run) {
      byDate.set(special.date, special);
      continue;
    }
    byDate.set(special.date, {
      ...run,
      title: run.title ?? special.title,
      description: run.description ?? special.description,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The home page's runs, plus any "BH3 run no …" line whose date or time can't be read. */
function readHomePage($: CheerioAPI, now: Date, sourceUrl: string): { runs: RawEventData[]; unreadable: string[] } {
  const lines = wixTextLines($);
  const unreadable = lines.filter((line) => RUN_PREFIX_RE.test(line) && parseRunHeader(line, now) === undefined);
  return { runs: parseHomeRuns(lines, now, sourceUrl), unreadable };
}

export class BangkokH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = (source.url || "https://www.bangkokhhh.org").replace(/\/$/, "");
    const now = new Date();
    const errors: string[] = [];

    const config = (source.config ?? {}) as { useResidentialProxy?: unknown };
    const fetchOptions = { useResidentialProxy: config.useResidentialProxy === true };

    // The specials page doesn't depend on the home page, so fetch it alongside.
    const futureUrl = `${baseUrl}${FUTURE_EVENTS_PATH}`;
    const futurePagePromise = fetchHTMLPage(futureUrl, fetchOptions);

    // Plain fetch first. The browser render covers a failed fetch (a block from
    // the server's IP) and a page whose run text Wix stopped server-rendering.
    const plain = await fetchHTMLPage(baseUrl, fetchOptions);
    let page: FetchHTMLSuccess | undefined = plain.ok ? plain : undefined;
    let fetchMethod = "fetchHTMLPage";
    let home = page ? readHomePage(page.$, now, baseUrl) : undefined;
    if (!home?.runs.length) {
      const rendered = await fetchBrowserRenderedPage(baseUrl, { waitFor: "body", timeout: 25000 });
      if (rendered.ok) {
        page = rendered;
        fetchMethod = "browser-render";
        home = readHomePage(rendered.$, now, baseUrl);
      } else {
        if (!plain.ok) errors.push(...plain.result.errors);
        errors.push(...rendered.result.errors);
      }
    }
    const homeRuns = home?.runs ?? [];
    if (page && homeRuns.length === 0) {
      errors.push("BangkokH3: no 'BH3 run no …' header found on the home page");
    }
    if (home?.unreadable.length) {
      // A header we can't read would otherwise drop its run, and reconcile would cancel it.
      errors.push(`BangkokH3: unreadable run header: "${home.unreadable[0]}"`);
    }

    const futurePage = await futurePagePromise;
    let specials: RawEventData[] = [];
    if (futurePage.ok) {
      specials = parseFutureEvents(wixTextLines(futurePage.$), futureUrl);
    } else {
      // Specials are extra; a failed fetch shouldn't lose the weekly runs.
      errors.push(`BangkokH3: future events page: ${futurePage.result.errors.join("; ")}`);
    }

    const events = mergeByDate(homeRuns, specials);
    const days = options?.days ?? source.scrapeDays ?? 365;
    return applyDateWindow(
      {
        events,
        errors,
        structureHash: page?.structureHash,
        diagnosticContext: {
          fetchMethod,
          homeRuns: homeRuns.length,
          futureEvents: specials.length,
          fetchDurationMs: page?.fetchDurationMs,
        },
      },
      days,
    );
  }
}
