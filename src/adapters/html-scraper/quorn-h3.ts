/**
 * Quorn H3 (East Midlands, England) run-log scraper
 *
 * quornh3.org.uk's run list (runlog.html) is a JS shell that fetches a per-year
 * XML file and renders it client-side, so this adapter reads the XML directly:
 *   http://www.quornh3.org.uk/runlog<YYYY>.xml
 * One <run> element per run with child tags number, hares, pubname, place,
 * date, month, year, time, postcod, info. Month/day are not reliably
 * zero-padded across years. The placeholder value is "tba" (any case); run
 * number "0000"/blank marks a non-run placeholder. The club calls a run off by
 * typing "***CANCELLED***" over its fields, usually resetting its number to 0000.
 *
 * The adapter fetches the current year's file plus next year's (a 404 there is
 * the normal state until the club publishes it) and dedups by run number, as a
 * file can forward-list next January's run.
 */

import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, CancelledRun } from "../types";
import { isMarkedCancelled, toCancelledRun } from "../cancelled-run";
import { fetchHTMLPage, buildDateWindow } from "../utils";

const KENNEL_TAG = "quorn-h3";
const DEFAULT_URL = "http://www.quornh3.org.uk/runlog.html"; // NOSONAR — site is HTTP-only (no TLS)
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** Site-wide strapline the club pastes into <info> when a run has no notes yet. */
const BOILERPLATE_INFO_PREFIX = "running/walking for fun in the";

function value(text: string | undefined): string | undefined {
  const t = text?.replace(/\s+/g, " ").trim();
  if (!t || t === "_" || t === "-") return undefined;
  const lower = t.toLowerCase();
  if (lower === "tba" || lower === "tbc" || lower.includes("cancelled")) return undefined;
  return t;
}

/** The per-year XML URL on the source's origin. */
export function runlogUrl(sourceUrl: string, year: number): string {
  return new URL(`/runlog${year}.xml`, sourceUrl).toString();
}

interface QuornRunlog {
  events: RawEventData[];
  cancelledRuns: CancelledRun[];
  /** Every <run> in the file, read or not. */
  rowCount: number;
}

/** Parse a runlog XML document (placeholder/invalid runs skipped). */
export function parseQuornRunlog(xml: string, sourceUrl: string): QuornRunlog {
  const $ = cheerio.load(xml, { xml: true });
  const events: RawEventData[] = [];
  const cancelledRuns: CancelledRun[] = [];
  const rows = $("run");
  rows.each((_i, el) => {
    const field = (tag: string) => $(el).children(tag).first().text();
    const parsedNumber = Number.parseInt(field("number").trim(), 10);
    const runNumber = parsedNumber > 0 ? parsedNumber : undefined;
    const cancelled = isMarkedCancelled([field("hares"), field("pubname"), field("place")], [field("info")]);
    if (!runNumber && !cancelled) return;

    const year = Number.parseInt(field("year"), 10);
    const month = Number.parseInt(field("month"), 10);
    const day = Number.parseInt(field("date"), 10);
    const d = new Date(Date.UTC(year, month - 1, day, 12));
    if (!Number.isFinite(d.getTime()) || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return;
    const date = d.toISOString().slice(0, 10);

    const time = TIME_RE.exec(field("time").trim());
    const run = {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      startTime: time ? `${time[1].padStart(2, "0")}:${time[2]}` : undefined,
    };
    if (cancelled) {
      cancelledRuns.push(toCancelledRun(run, { ownPage: false }));
      return;
    }

    const pub = value(field("pubname"));
    const place = value(field("place"));
    const postcode = value(field("postcod"));
    const street = [place, postcode].filter(Boolean).join(", ");
    const info = value(field("info"));

    events.push({
      ...run,
      hares: value(field("hares")),
      location: pub ?? (street || undefined),
      locationStreet: pub && street ? street : undefined,
      description: info && !info.toLowerCase().startsWith(BOILERPLATE_INFO_PREFIX) ? info : undefined,
      sourceUrl,
    });
  });
  return { events, cancelledRuns, rowCount: rows.length };
}

/**
 * The live runs of both files, one per run number; this year's file wins. It can
 * still list a January run that the new year's file cancels: that run is dropped.
 */
function mergeRunlogs(current: QuornRunlog, next: QuornRunlog | undefined): RawEventData[] {
  const calledOff = (e: RawEventData) => next?.cancelledRuns.some((off) =>
    off.date === e.date && (off.runNumber ?? e.runNumber) === e.runNumber);
  const byRun = new Map(current.events.filter((e) => !calledOff(e)).map((e) => [e.runNumber, e]));
  for (const e of next?.events ?? []) {
    if (!byRun.has(e.runNumber)) byRun.set(e.runNumber, e);
  }
  return [...byRun.values()];
}

export class QuornH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const base = source.url || DEFAULT_URL;
    let year = new Date().getUTCFullYear();
    let currentUrl = runlogUrl(base, year);
    let current = await fetchHTMLPage(currentUrl);
    // Early January, before the club publishes the new year's file: fall back
    // to last year's (its trailing runs are still in the scrape window).
    if (!current.ok && current.result.errorDetails?.fetch?.[0]?.status === 404) {
      year -= 1;
      currentUrl = runlogUrl(base, year);
      current = await fetchHTMLPage(currentUrl);
    }
    if (!current.ok) return current.result;
    const { structureHash, fetchDurationMs } = current;

    const currentLog = parseQuornRunlog(current.html, currentUrl);

    // Next year's file 404s until published — expected, not an error.
    const nextUrl = runlogUrl(base, year + 1);
    const next = await fetchHTMLPage(nextUrl);
    const nextLog = next.ok ? parseQuornRunlog(next.html, nextUrl) : undefined;

    const parsed = mergeRunlogs(currentLog, nextLog);
    const cancelledRuns = [...currentLog.cancelledRuns, ...(nextLog?.cancelledRuns ?? [])];
    const rowCount = currentLog.rowCount + (nextLog?.rowCount ?? 0);
    // No live run is fine only when every row in the files is a cancelled one.
    if (parsed.length === 0 && (rowCount === 0 || cancelledRuns.length < rowCount)) {
      return {
        events: [],
        errors: [`Quorn H3: 0 runs parsed from ${currentUrl} — schema drift`],
        structureHash,
        diagnosticContext: { fetchDurationMs },
      };
    }

    const { minDate, maxDate } = buildDateWindow(options?.days ?? 365);
    const events = parsed.filter((e) => {
      const d = new Date(`${e.date}T12:00:00Z`);
      return d >= minDate && d <= maxDate;
    });

    return {
      events,
      cancelledRuns,
      errors: [],
      structureHash,
      diagnosticContext: {
        runsParsed: parsed.length,
        nextYearFile: nextLog ? `found (${nextLog.events.length} runs)` : "not published",
        eventsInWindow: events.length,
        fetchDurationMs,
      },
    };
  }
}
