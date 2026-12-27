/**
 * The Hague Hash House Harriers (Hague H3) website adapter.
 *
 * Since the December 2026 redesign, haguehash.nl holds no run text: a script on
 * the page draws the runs from a JSON feed on calendar.haguehash.nl, and this
 * adapter reads the same feed (#3991, #3992). Its lists overlap: `schedule` is
 * every upcoming run, `upcoming` the next two, `special` the special events and
 * `archive` the last run or so.
 *
 *   { day: "2026-12-27", time: "14:00", num: "2452", title: "Bye Bye 2026 Run",
 *     hare: "DownDown / MyLady", place: "Fonteynenburghlaan, Voorburg",
 *     map: "https://maps.app.goo.gl/…", notes: "", guest: false, special: false,
 *     draft: false, cancelled: false, deleted: false, id: "2026-12-27", … }
 *
 * The feed is the current list. The club's older hareline sheet numbers the runs
 * from January 2027 one too low.
 */

import type { Source } from "@/generated/prisma/client";
import type { CancelledRun, ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { toCancelledRun } from "../cancelled-run";
import { safeFetch } from "../safe-fetch";
import { applyDateWindow, cleanLocationName, normalizeHaresField, stripPlaceholder } from "../utils";

const KENNEL_TAG = "hagueh3";
const FEED_URL = "https://calendar.haguehash.nl/public-runs.json";
const FEED_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)",
  Accept: "application/json",
};

/** The feed's lists. `schedule` holds every upcoming run, so without it the feed is unreadable. */
const FEED_LISTS = ["schedule", "upcoming", "special", "archive"] as const;

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** One run of the feed. Every field is checked before use: the feed has no contract with us. */
export type HagueRun = Partial<
  Record<"id" | "day" | "time" | "num" | "title" | "hare" | "place" | "map" | "notes", string>
> &
  Partial<Record<"guest" | "draft" | "cancelled" | "deleted", boolean>>;

/** The trimmed text of a feed field, or "" when it is missing or not text. */
function text(value: unknown): string {
  if (typeof value === "number") return String(value);
  return typeof value === "string" ? value.replaceAll(/\s+/g, " ").trim() : "";
}

/**
 * Turn one feed row into an event. Returns null for a row that isn't a run of
 * the kennel: a draft, a deleted row, an event of another club (`guest`, e.g.
 * the New Year's dive at Scheveningen) or an open slot with no number and title.
 */
export function parseHagueRun(run: HagueRun, sourceUrl: string): RawEventData | null {
  const date = text(run.day);
  if (!ISO_DAY_RE.test(date)) throw new Error(`run without a readable day: "${date}"`);

  const runNumber = Number.parseInt(text(run.num), 10) || undefined;
  const theme = text(run.title);
  if (run.draft || run.deleted || (run.guest && !runNumber) || (!runNumber && !theme)) return null;

  const name = runNumber ? `Hague H3 #${runNumber}` : "Hague H3";
  const time = text(run.time);
  const map = text(run.map);
  return {
    date,
    kennelTags: [KENNEL_TAG],
    title: theme ? `${name} — ${theme}` : name,
    runNumber,
    hares: normalizeHaresField(stripPlaceholder(text(run.hare))) ?? null,
    // A run months ahead has no place yet; `null` also clears one the club took back.
    location: cleanLocationName(text(run.place)),
    locationUrl: map.startsWith("https://") ? map : undefined,
    description: text(run.notes) || undefined,
    startTime: TIME_RE.test(time) ? time : undefined,
    sourceUrl,
  };
}

/** Every row of the feed once, in feed order. Throws when the feed has no schedule list. */
export function collectHagueRuns(feed: unknown): HagueRun[] {
  const lists = (feed ?? {}) as Partial<Record<(typeof FEED_LISTS)[number], unknown>>;
  if (!Array.isArray(lists.schedule)) throw new Error("the feed has no schedule list");
  const seen = new Set<string>();
  const runs: HagueRun[] = [];
  for (const list of FEED_LISTS) {
    const rows: unknown = lists[list];
    if (!Array.isArray(rows)) continue;
    for (const row of rows as unknown[]) {
      if (typeof row !== "object" || row === null) continue;
      const run = row as HagueRun;
      const key = text(run.id) || `${text(run.day)}|${text(run.num)}|${text(run.title)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      runs.push(run);
    }
  }
  return runs;
}

async function fetchFeed(): Promise<unknown> {
  const res = await safeFetch(FEED_URL, { headers: FEED_HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export class HagueH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const sourceUrl = source.url || "https://haguehash.nl/";
    const startedAt = Date.now();
    let runs: HagueRun[];
    try {
      runs = collectHagueRuns(await fetchFeed());
    } catch (err) {
      const message = `Hague H3 run feed failed: ${err instanceof Error ? err.message : String(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: FEED_URL, message }] } };
    }
    const fetchDurationMs = Date.now() - startedAt;

    const events: RawEventData[] = [];
    const cancelledRuns: CancelledRun[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    for (const [row, run] of runs.entries()) {
      try {
        const event = parseHagueRun(run, sourceUrl);
        if (!event) continue;
        if (run.cancelled) cancelledRuns.push(toCancelledRun(event, { ownPage: false }));
        else events.push(event);
      } catch (err) {
        errors.push(`Row ${row}: ${err}`);
        (errorDetails.parse ??= []).push({ row, error: String(err), rawText: JSON.stringify(run).slice(0, 500) });
      }
    }

    // The kennel runs every week, so a feed with nothing ahead is a broken one.
    const today = new Date().toISOString().slice(0, 10);
    if (![...events, ...cancelledRuns].some((e) => e.date >= today)) {
      errors.push("Hague H3 run feed lists no upcoming run");
    }

    return applyDateWindow(
      {
        events,
        ...(cancelledRuns.length > 0 && { cancelledRuns }),
        errors,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        diagnosticContext: {
          rowsFound: runs.length,
          eventsParsed: events.length,
          cancelledRows: cancelledRuns.length,
          fetchDurationMs,
        },
      },
      options?.days ?? source.scrapeDays ?? 365,
    );
  }
}
