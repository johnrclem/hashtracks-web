/**
 * Bangkok Sabai Saturday Hash (BSSH3) — the kennel website's JSON run feed.
 *
 * bangkoksaturdayhash.com is a client-rendered React app (Hostinger Horizons);
 * its `/events` and `/past-events` pages both read `api/get_runs.php`, which
 * returns every run since #1 (2024-08-31) and the schedule about 8 months ahead
 * as `{ items: [...], totalItems }`. Every value is a string or null.
 *
 * The "BSSH3 Meetup" source (trust 7) owns the meeting point, title and times.
 * This feed's `location_name` is usually where the *trail* is, and `meet_time`
 * is the time at the meeting point, so pairing them would send people to the
 * wrong place (#3264). `price` (baht) becomes `cost`, which fills an event
 * Meetup left without one (#3921). The run site goes into `description` and, with its map
 * pin, a labelled `externalLinks` entry ("Run location: …"), which merge adds
 * to Meetup-owned events too. `location` is never emitted.
 *
 * Only `get_runs.php` is fetched: the same app has booking and credit
 * endpoints that may hold personal data.
 */

import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import { cleanLocationName, filterEventsByWindow } from "../utils";
import { describeFetchError, safeFetch } from "../safe-fetch";

const DEFAULT_URL = "https://bangkoksaturdayhash.com/api/get_runs.php";
const DEFAULT_DAYS = 365;
const KENNEL_TAG = "bssh3";
/** The human page for every run; the feed has no per-run page. */
const EVENTS_PAGE_URL = "https://bangkoksaturdayhash.com/events";

/** "Coming soon" (#31–#36) and "Announced in December" (#30): not a place. */
const PLACEHOLDER_SITE_RE = /^(?:coming soon|announced\b.*)$/i;
const OUTSTATION_RE = /outstation/i;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^\d{2}:\d{2}/;
const RUN_NUMBER_RE = /^\d+$/;
/** "500.00": baht, with or without satang. */
const PRICE_RE = /^(\d{1,6})(?:\.(\d{2}))?$/;

export interface BsshRun {
  id: string;
  run_number: string | null;
  date: string | null;
  location_name: string | null;
  maps_link: string | null;
  description: string | null;
  meet_time: string | null;
  /** The run fee in baht, e.g. "500.00". */
  price?: string | null;
}

/** The run site, or undefined for a blank or placeholder value. */
function cleanSite(value: string | null): string | undefined {
  const site = cleanLocationName(value);
  return site && !PLACEHOLDER_SITE_RE.test(site) ? site : undefined;
}

/**
 * "500.00" → "500 THB" (#3921). Undefined for a blank, zero or unreadable price,
 * never null: Meetup owns this event, and this feed must not clear its cost.
 */
function formatPrice(value: string | null | undefined): string | undefined {
  const m = PRICE_RE.exec(value?.trim() ?? "");
  if (!m || Number.parseInt(m[1], 10) === 0) return undefined;
  const baht = String(Number.parseInt(m[1], 10));
  return m[2] && m[2] !== "00" ? `${baht}.${m[2]} THB` : `${baht} THB`;
}

/** Map one feed row to a RawEvent. Exported for tests. */
export function parseBsshRun(row: BsshRun): { event: RawEventData } | { error: string } {
  // Plain ISO and correct; never through `new Date()`, which shifts it a day west of UTC.
  const date = row.date?.trim() ?? "";
  if (!YMD_RE.test(date)) return { error: `row ${row.id}: bad date "${row.date ?? ""}"` };
  const runText = row.run_number?.trim() ?? "";
  if (!RUN_NUMBER_RE.test(runText)) return { error: `row ${row.id}: bad run_number "${row.run_number ?? ""}"` };

  const site = cleanSite(row.location_name);
  const note = row.description?.trim() || undefined;
  // Outstation runs keep the feed's default 13:45; the real meet time differs (#22 met 9:30).
  const time = OUTSTATION_RE.test(note ?? "") ? null : HHMM_RE.exec(row.meet_time ?? "");
  const mapsLink = row.maps_link?.trim();

  return {
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber: Number.parseInt(runText, 10),
      description: [site && `Run location: ${site}`, note].filter(Boolean).join("\n") || undefined,
      startTime: time?.[0],
      cost: formatPrice(row.price),
      sourceUrl: EVENTS_PAGE_URL,
      externalLinks: site && mapsLink ? [{ url: mapsLink, label: `Run location: ${site}` }] : undefined,
    },
  };
}

function isRunRow(row: unknown): row is BsshRun {
  return typeof row === "object" && row !== null && typeof (row as { id?: unknown }).id === "string";
}

export class BangkokSaturdayHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || DEFAULT_URL;
    const fetchStart = Date.now();
    let items: unknown[];
    let totalItems: number | undefined;
    try {
      const res = await safeFetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)", Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items?: unknown; totalItems?: unknown } | null;
      // An HTML error page or an empty list must not read as "every run was
      // removed": reconcile would cancel the kennel's website-only runs.
      if (!Array.isArray(body?.items) || body.items.length === 0) {
        throw new Error("unexpected payload (no non-empty items array)");
      }
      items = body.items;
      const total = Number(body.totalItems);
      totalItems = Number.isFinite(total) ? total : undefined;
    } catch (err) {
      const message = `BSSH3 feed: fetch failed: ${describeFetchError(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url, message }] } };
    }

    const parsed: RawEventData[] = [];
    const errors: string[] = [];
    for (const [i, row] of items.entries()) {
      // One malformed row is reported; it doesn't sink the other runs.
      if (!isRunRow(row)) {
        errors.push(`BSSH3 feed: row ${i} has no id`);
        continue;
      }
      const outcome = parseBsshRun(row);
      if ("event" in outcome) parsed.push(outcome.event);
      else errors.push(`BSSH3 feed: ${outcome.error}`);
    }

    // The endpoint ignores `limit` today; if it starts paging, say so rather
    // than let reconcile read the missing runs as removed.
    const truncated = totalItems !== undefined && totalItems > items.length;
    const pagination = {
      kennelPageFetchErrors: 0,
      kennelPagesStopReason: truncated ? `feed truncated: ${items.length} of ${totalItems} runs` : null,
    };
    if (truncated) errors.push(`BSSH3 feed: ${pagination.kennelPagesStopReason}`);

    const events = filterEventsByWindow(parsed, options?.days ?? DEFAULT_DAYS);
    return {
      events,
      errors,
      pagination,
      diagnosticContext: {
        ...pagination,
        runsFetched: items.length,
        totalItems,
        eventsParsed: parsed.length,
        eventsInWindow: events.length,
        fetchDurationMs: Date.now() - fetchStart,
      },
    };
  }
}
