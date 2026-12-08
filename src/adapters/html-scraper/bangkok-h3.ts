import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import {
  applyDateWindow,
  decodeEntities,
  fetchBrowserRenderedPage,
  fetchHTMLPage,
  isoDate,
  normalizeHaresField,
  stripPlaceholder,
  stripZeroWidth,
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

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** "BH3 run no 2541 on 12 December at 1630 hrs" (year and time optional). */
const RUN_HEADER_RE =
  /^BH3\s+run\s+no\.?\s*(\d{3,5})\s+on\s+(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?(?:\s+(\d{4}))?(?:\s+at\s+(\d{1,2})[:.]?(\d{2})\s*hrs?)?/i;

/** "27 Feb 2027: Vichai Senator Annual Snakehead run" (year required). */
const FUTURE_EVENT_RE = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?\s+(\d{4})\s*:\s*(.+)$/;

/** Lines after a header that still belong to it; the page puts 3–4 there. */
const MAX_BLOCK_LINES = 8;

/** "Dec", "December", "Sept" → 12/12/9; undefined for any non-month word. */
export function monthNumber(word: string): number | undefined {
  const w = word.toLowerCase();
  if (w.length < 3) return undefined;
  const index = MONTH_NAMES.findIndex((name) => name.startsWith(w));
  return index === -1 ? undefined : index + 1;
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
    const text = stripZeroWidth(decodeEntities($root.text())).replace(/ /g, " ");
    for (const raw of text.split("\n")) {
      const line = raw.replace(/\s+/g, " ").trim();
      if (line) lines.push(line);
    }
  }
  return lines;
}

/** Value of a "Label: value" line, or undefined when the label differs. */
function labelValue(line: string, labels: RegExp): string | undefined {
  const m = labels.exec(line);
  return m ? m[1].trim() : undefined;
}

/** "''Agent Orange''" → "Agent Orange"; "t b a" → undefined. */
function cleanValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const unquoted = value.replace(/^['"‘’“”\s]+|['"‘’“”\s]+$/g, "").trim();
  if (!unquoted || /^t\.?\s*b\.?\s*[ac]\.?$/i.test(unquoted)) return undefined;
  return stripPlaceholder(unquoted);
}

/**
 * Parse the home page's run blocks. Each block starts at a "BH3 run no …"
 * header; Hare and Location are read only from the lines up to the next
 * header, so one run's fields never leak into another.
 */
export function parseHomeRuns(lines: string[], now: Date, sourceUrl: string): RawEventData[] {
  const events: RawEventData[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = RUN_HEADER_RE.exec(lines[i]);
    if (!m) continue;
    const [, runNo, dayStr, monthWord, yearStr, hh, mm] = m;
    const month = monthNumber(monthWord);
    if (month === undefined) continue;
    const day = Number.parseInt(dayStr, 10);
    const date = yearStr
      ? isoDate(Number.parseInt(yearStr, 10), month, day)
      : inferYearClosestToPublish(day, month, now.toISOString(), SATURDAY);
    if (!date) continue;

    let hares: string | undefined;
    let location: string | undefined;
    for (let j = i + 1; j < lines.length && j <= i + MAX_BLOCK_LINES; j++) {
      if (RUN_HEADER_RE.test(lines[j])) break;
      hares ??= cleanValue(labelValue(lines[j], /^Hares?\s*:\s*(.+)$/i));
      location ??= cleanValue(labelValue(lines[j], /^Location\s*:\s*(.+)$/i));
    }

    const startTime =
      hh !== undefined && Number(hh) < 24 && Number(mm) < 60 ? `${hh.padStart(2, "0")}:${mm}` : undefined;

    events.push({
      date,
      kennelTags: [KENNEL_TAG],
      runNumber: Number.parseInt(runNo, 10),
      hares: normalizeHaresField(hares),
      location,
      startTime,
      sourceUrl,
    });
  }
  return events;
}

/**
 * Parse /future-events rows that carry an explicit year. The title is the
 * row's first sentence; "Run No 2555 'Nowroz Run" also yields its run number.
 */
export function parseFutureEvents(lines: string[], sourceUrl: string): RawEventData[] {
  const events: RawEventData[] = [];
  for (const line of lines) {
    const m = FUTURE_EVENT_RE.exec(line);
    if (!m) continue;
    const [, dayStr, monthWord, yearStr, rest] = m;
    const month = monthNumber(monthWord);
    if (month === undefined) continue;
    const date = isoDate(Number.parseInt(yearStr, 10), month, Number.parseInt(dayStr, 10));
    if (!date) continue;

    const text = rest.trim();
    const runMatch = /^Run\s+No\.?\s*(\d{3,5})\s*/i.exec(text);
    const afterRun = runMatch ? text.slice(runMatch[0].length) : text;
    const firstSentence = afterRun.split(/\.\s/)[0].replace(/\.$/, "");
    const title = firstSentence.replace(/^['"‘’“”]+|['"‘’“”]+$/g, "").trim() || undefined;

    events.push({
      date,
      kennelTags: [KENNEL_TAG],
      ...(runMatch ? { runNumber: Number.parseInt(runMatch[1], 10) } : {}),
      title,
      ...(text === title ? {} : { description: text }),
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

export class BangkokH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = (source.url || "https://www.bangkokhhh.org").replace(/\/$/, "");
    const now = new Date();
    const errors: string[] = [];

    let page = await fetchHTMLPage(baseUrl);
    if (!page.ok) return page.result;
    let fetchMethod = "fetchHTMLPage";
    let homeRuns = parseHomeRuns(wixTextLines(page.$), now, baseUrl);

    if (homeRuns.length === 0) {
      const rendered = await fetchBrowserRenderedPage(baseUrl, { waitFor: "body", timeout: 25000 });
      if (rendered.ok) {
        page = rendered;
        fetchMethod = "browser-render";
        homeRuns = parseHomeRuns(wixTextLines(rendered.$), now, baseUrl);
      } else {
        errors.push(...rendered.result.errors);
      }
    }
    if (homeRuns.length === 0) {
      errors.push("BangkokH3: no 'BH3 run no …' header found on the home page");
    }

    const futureUrl = `${baseUrl}${FUTURE_EVENTS_PATH}`;
    const futurePage = await fetchHTMLPage(futureUrl);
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
        structureHash: page.structureHash,
        diagnosticContext: {
          fetchMethod,
          homeRuns: homeRuns.length,
          futureEvents: specials.length,
          fetchDurationMs: page.fetchDurationMs,
        },
      },
      days,
    );
  }
}
