import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type {
  ErrorDetails,
  RawEventData,
  ScrapeResult,
  SourceAdapter,
} from "../types";
import { hasAnyErrors } from "../types";
import { namedOnAfterVenue } from "../on-after-text";
import { safeFetch } from "../safe-fetch";
import { generateStructureHash } from "@/pipeline/structure-hash";

/**
 * HK H3 (Hong Kong Hash House Harriers, "H4") homepage scraper.
 *
 * The original 1970 founder kennel of the entire Hong Kong scene. The
 * dedicated `?page_id=44` Hareline page returns 404, and the WordPress REST
 * API is gated by iThemes Security (401), so the only reliable scrapeable
 * surface is the homepage's "Next H4 Run" block:
 *
 *   Next H4 Run
 *   Run Number 2969
 *   Location: Hollywood Park Road            ← anchor href = goo.gl maps link
 *   Format: A to A. Bag drop 5:30pm for Walkers
 *   Bus: No
 *   ONONON: Yes
 *   ***BRING HEAD TORCH***
 *
 * The block is emitted as a single RawEvent dated to the next Monday on or
 * after `today` (the kennel runs every Monday at 18:00). A companion
 * STATIC_SCHEDULE source provides multi-week visibility; the merge pipeline's
 * trust ordering (this scraper at trustLevel 8 vs static schedule at 3)
 * lets the rich homepage detail overwrite the upcoming-Monday template.
 */

const KENNEL_TAG = "hkh3";
const DEFAULT_START_TIME = "18:00";
/** Hong Kong is UTC+8 year-round (no DST). */
const HK_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
/** The Monday run starts at 18:00 HK time. */
const RUN_HOUR_HK = 18;

/**
 * Compute the upcoming Monday for the homepage's "Next H4 Run" block, resolved
 * in **Hong Kong local time** (UTC+8). The kennel runs every Monday at 18:00 HK.
 *
 * Once the current Monday's 18:00 HK run has passed, we roll forward to the
 * next Monday — so the scraped "Next" run never lands on an already-past
 * Monday. This is the #1284 fix: previously a Monday-evening / mid-week scrape
 * could stamp the run number onto a past Monday, and because the homepage's
 * "Next H4 Run" block carries no explicit date, the same number ended up on two
 * (or more) consecutive Mondays.
 *
 * STATIC_SCHEDULE alignment relies on this returning the same calendar Monday
 * (HK wall-clock) the schedule generates, so the two sources fingerprint to the
 * same canonical event.
 *
 * A non-updating homepage (the run number stays stale for weeks) would
 * re-stamp the same number onto successive Mondays; `fetch` suppresses that
 * with the `runNumberAnchor` check (see `expectedRunNumber`).
 */
export function nextMondayOnOrAfter(from: Date): string {
  // Shift into HK local time, then read the wall-clock via getUTC* accessors.
  const hk = new Date(from.getTime() + HK_UTC_OFFSET_MS);
  const day = hk.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat (HK weekday)
  let daysUntilMon = (1 - day + 7) % 7; // 0 if HK-today is Monday
  if (daysUntilMon === 0 && hk.getUTCHours() >= RUN_HOUR_HK) {
    daysUntilMon = 7; // this Monday's 18:00 HK run already happened
  }
  const mon = new Date(Date.UTC(
    hk.getUTCFullYear(),
    hk.getUTCMonth(),
    hk.getUTCDate() + daysUntilMon,
  ));
  return `${mon.getUTCFullYear()}-${String(mon.getUTCMonth() + 1).padStart(2, "0")}-${String(mon.getUTCDate()).padStart(2, "0")}`;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** A stale homepage this many weeks behind its anchor fails the scrape loudly. */
const STALE_ALERT_WEEKS = 13;

/** A known (run number, Monday) pair from `Source.config.runNumberAnchor`. */
export interface RunNumberAnchor {
  runNumber: number;
  /** YYYY-MM-DD, the Monday that run was held. */
  date: string;
}

/** Validate the untrusted `runNumberAnchor` config value. */
export function parseRunNumberAnchor(raw: unknown): RunNumberAnchor | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { runNumber, date } = raw as Record<string, unknown>;
  if (typeof runNumber !== "number" || !Number.isInteger(runNumber)) return undefined;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  return { runNumber, date };
}

/**
 * The run number expected on `monday` (YYYY-MM-DD), counting one run per week
 * from the anchor. HK H3 runs every Monday, and the numbers advance weekly
 * (#2979 on 2026-07-06 → #2988 on 2026-09-07, exactly 9 weeks).
 */
export function expectedRunNumber(monday: string, anchor: RunNumberAnchor): number {
  const weeks = Math.round((Date.parse(`${monday}T00:00:00Z`) - Date.parse(`${anchor.date}T00:00:00Z`)) / WEEK_MS);
  return anchor.runNumber + weeks;
}

interface Staleness {
  stale: boolean;
  expected?: number;
  weeksBehind: number;
  error?: string;
}

/**
 * Stale-homepage guard (G7, Nov 2026). The block carries no date, and the
 * committee often leaves an already-run block up for weeks, so dating it "next
 * Monday" stamped #2979 on 9 Mondays and #2988 on 10. When the page's run number
 * is behind the number expected for the coming Monday, the run has already
 * happened: emit nothing (the STATIC_SCHEDULE source keeps the Monday itself on
 * the calendar). The check is exact, so a club that skips a number would
 * suppress every later page; past a quarter behind, report an error — either the
 * homepage is dead or the anchor needs re-baselining (see the seed comment).
 *
 * `Source.config.dormantRunNumber` names an old run we know the page is stuck on
 * (#3966): no error while it still shows that run, however old. Once it shows a
 * different run that is behind the anchor, the page is active again but its numbers
 * have slipped, so report that at once.
 */
export function checkStaleness(event: RawEventData | null, config: Record<string, unknown> | null): Staleness {
  const anchor = parseRunNumberAnchor(config?.runNumberAnchor);
  const runNumber = typeof event?.runNumber === "number" ? event.runNumber : undefined;
  if (!event || runNumber === undefined || !anchor) return { stale: false, weeksBehind: 0 };
  const expected = expectedRunNumber(event.date, anchor);
  const weeksBehind = Math.max(0, expected - runNumber);
  const stale = weeksBehind > 0;
  const dormantRun = typeof config?.dormantRunNumber === "number" ? config.dormantRunNumber : undefined;
  let error: string | undefined;
  if (stale && dormantRun !== undefined) {
    if (runNumber !== dormantRun) {
      error =
        `HK H3 homepage now shows run #${runNumber} instead of #${dormantRun}: the page is active again — ` +
        "re-baseline Source.config.runNumberAnchor to this run and its Monday, and remove dormantRunNumber";
    }
  } else if (weeksBehind > STALE_ALERT_WEEKS) {
    error =
      `HK H3 homepage shows run #${runNumber}, ${weeksBehind} weeks behind the expected #${expected} — ` +
      "re-baseline Source.config.runNumberAnchor if the club skipped numbers, else the page is abandoned";
  }
  return { stale, expected, weeksBehind, error };
}

/** Labels we know to terminate the previous value (so a multi-line tag-stripped
 * block like "Location\n: \nHollywood Park Road" doesn't bleed into the next
 * field's value). The colon-labelled fields only stop on "<Label>:" — a bare
 * word is prose: the Run #2979 venue reads "…the hare's first run was set from
 * this very location up to the top of …" and was cut at "location" (#2584). */
const LABEL_STOP_RE = /\bRun\s+Number\b|\b(?:Location|Format|Bus|ONONON)\s*:|\bIf you wish\b/i;

/**
 * Extract a labeled value, e.g. text after "Run Number" or "Location:".
 * Tag-stripped HTML often has the value separated from its label by tag
 * boundaries that became newlines, so we walk through whitespace until we
 * find non-empty content, then stop at the next known label.
 */
function extractLabeled(text: string, label: RegExp): string | undefined {
  const m = label.exec(text);
  if (!m) return undefined;
  const after = text.slice(m.index + m[0].length);
  // Walk past leading whitespace + colon noise to find the value content.
  const cleaned = after.replace(/^[\s:]+/, "");
  // Stop at the next known field label.
  const stop = LABEL_STOP_RE.exec(cleaned);
  const value = (stop ? cleaned.slice(0, stop.index) : cleaned)
    .replaceAll(/\s+/g, " ")
    .trim();
  return value || undefined;
}

/**
 * Find the "Next H4 Run" container element in the homepage DOM. The live
 * site renders the label as `<p><strong>Next H4 Run</strong></p>` inside a
 * WPBakery `wpb_text_column` block; older versions used an `<h2>`. We match
 * the heading by text content (not tag) and walk up to its enclosing block.
 * Returns null if the heading isn't present.
 */
function findNextRunContainer($: cheerio.CheerioAPI) {
  // Cheerio's :contains() selector matches any element whose text contains
  // the substring. Restrict to small inline-text holders (strong/h2/h3/p)
  // to avoid matching giant ancestor elements that contain the whole page.
  const heading = $("strong, h1, h2, h3, p").filter((_i, el) => {
    const t = $(el).text().trim();
    return /^Next\s+H4\s+Run\b/i.test(t) && t.length < 100;
  });
  if (heading.length === 0) return null;
  // Walk up several levels to find the section that holds both the heading
  // and the labeled fields below it. Stop once we find an ancestor whose
  // text contains both "Next H4 Run" and "Location" — that's the right
  // bounding block. Capped at 6 hops so we don't blow past the section.
  let cursor = heading.first();
  for (let hop = 0; hop < 6; hop++) {
    const parent = cursor.parent();
    if (parent.length === 0) break;
    cursor = parent;
    const txt = cursor.text();
    if (/Location/i.test(txt) && /Format/i.test(txt)) return cursor;
  }
  return cursor;
}

/** "***BRING HEAD TORCH***": the committee's notes stand between rows of asterisks. */
const STARRED_NOTE_RE = /\*{2,9}([^*\n]{3,120})\*{2,9}/g;
/** The trail type that opens the Format line ("A to A. Bag drop 5:30pm for Walkers"). */
const FORMAT_TRAIL_TYPE_RE = /^A to [A-Z]\b'?/i;
/** "ONONON: Yes" / "No" answers whether there is one; it names no venue. */
const YES_NO_RE = /^(?:yes|no)[.!]?$/i;

const ONONON_RE = /\bONONON\s*:/i;

/** The ONONON line's venue: undefined without the line, null when it is empty or only says yes or no. */
function onAfterVenue(segText: string): string | null | undefined {
  if (!ONONON_RE.test(segText)) return undefined;
  const value = extractLabeled(segText.replaceAll(STARRED_NOTE_RE, "\n"), ONONON_RE);
  return value && !YES_NO_RE.test(value) ? namedOnAfterVenue(value) : null;
}

/**
 * Parse the homepage HTML into a single RawEventData for the upcoming run,
 * or null if the "Next H4 Run" block isn't present.
 *
 * Exported for unit testing.
 */
export function parseHkh3Homepage(
  html: string,
  sourceUrl: string,
  today: Date = new Date(),
): RawEventData | null {
  const $ = cheerio.load(html);

  const container = findNextRunContainer($);
  if (!container) return null;

  // Use cheerio's built-in text extraction — no regex tag stripping needed.
  // Whitespace collapses naturally because text() already returns plain text;
  // collapsing runs of whitespace makes labeled-field extraction predictable.
  const segText = container.text().replaceAll(/[ \t]+/g, " ");

  const runNumberRaw = extractLabeled(segText, /Run\s+Number\s*[:\s]/i);
  const runNumber = runNumberRaw ? Number.parseInt(runNumberRaw.replaceAll(/\D/g, ""), 10) : undefined;

  const location = extractLabeled(segText, /Location\s*[:\s]/i);
  const format = extractLabeled(segText, /Format\s*[:\s]/i);

  // Locate the Google Maps link inside the container (anchor href). Cheerio
  // walks the DOM directly — no URL-shaped regex needed, no ReDoS surface.
  const locationUrl = container
    .find("a[href*='maps.app.goo.gl'], a[href*='maps.google.'], a[href*='google.com/maps']")
    .first()
    .attr("href");

  // Detail strings to weave into the description (skip empties).
  // With no run posted yet, the notes on the page are last week's.
  const notes = !runNumber ? [] : [...segText.matchAll(STARRED_NOTE_RE)].map((m) => m[1].trim()).filter(Boolean);
  const description = [
    runNumber ? `Run #${runNumber}` : undefined,
    format ? `Format: ${format.replaceAll(STARRED_NOTE_RE, "").trim()}` : undefined,
    ...notes,
  ].filter(Boolean).join(" — ") || undefined;

  return {
    date: nextMondayOnOrAfter(today),
    kennelTags: [KENNEL_TAG],
    runNumber: Number.isFinite(runNumber) ? runNumber : undefined,
    title: runNumber ? `HK H3 Run #${runNumber}` : "HK H3 Weekly Run",
    location,
    locationUrl,
    description,
    trailType: format ? FORMAT_TRAIL_TYPE_RE.exec(format)?.[0] : undefined,
    onAfter: onAfterVenue(segText),
    startTime: DEFAULT_START_TIME,
    sourceUrl,
  };
}

export class Hkh3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = source.url || "https://hkhash.com/";
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    let html: string;
    const fetchStart = Date.now();
    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await safeFetch(baseUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (HashTracksScraper/1.0; +https://hashtracks.com)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9",
        },
      });
      if (!response.ok) {
        const message = `HTTP ${response.status}: ${response.statusText}`;
        errorDetails.fetch = [{ url: baseUrl, status: response.status, message }];
        return { events: [], errors: [message], errorDetails };
      }
      html = await response.text();
    } catch (err) {
      const message = `Fetch failed: ${err instanceof Error ? err.message : String(err)}`;
      errorDetails.fetch = [{ url: baseUrl, message }];
      return { events: [], errors: [message], errorDetails };
    } finally {
      clearTimeout(fetchTimeout);
    }
    const fetchDurationMs = Date.now() - fetchStart;

    // Anchor `today` to fetch start so all date computations in a single
    // scrape resolve against the same instant (avoids midnight-boundary skew).
    const event = parseHkh3Homepage(html, baseUrl, new Date(fetchStart));
    const structureHash = generateStructureHash(html);

    if (!event) {
      const message = "Could not locate \"Next H4 Run\" block on homepage";
      errorDetails.parse = [{ row: 0, section: "homepage", error: message, rawText: html.slice(0, 2000) }];
      errors.push(message);
    }

    const staleness = checkStaleness(event, source.config as Record<string, unknown> | null);
    if (staleness.error) errors.push(staleness.error);
    const { stale, expected, weeksBehind } = staleness;

    return {
      events: event && !stale ? [event] : [],
      errors,
      structureHash,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        runNumberDetected: event?.runNumber,
        locationDetected: event?.location,
        ...(expected === undefined ? {} : { expectedRunNumber: expected }),
        ...(stale ? { staleHomepage: true, weeksBehind, expectedZero: true } : {}),
        fetchDurationMs,
      },
    };
  }
}
