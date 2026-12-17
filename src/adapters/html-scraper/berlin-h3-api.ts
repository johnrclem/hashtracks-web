/**
 * Berlin H3 + Berlin Full Moon H3 — the wordpress-hash-event-api JSON feed.
 *
 * berlin-h3.eu runs bb-Ricardo/wordpress-hash-event-api, a small service that
 * serves the site's WP Event Manager posts as Hash runs. It exposes two views:
 *
 *   - `/events.ics` (the old ICAL_FEED source). Its calendar route always sets
 *     `last_update__gt = now - N weeks`, so a run drops out of the feed once its
 *     post hasn't been *edited* for N weeks, however far ahead it is. On
 *     2026-10-26 the kennel bulk-created runs #2362–#2370 and Full Moons
 *     #156–#157; on ~11-09 all eleven aged out together and reconcile tried to
 *     cancel them (EXCESSIVE_CANCELLATIONS).
 *   - `/api/v1/runs/all` (this adapter). The same records as JSON, with no
 *     edit-date filter: every run since the 2021 relaunch (343 at onboarding),
 *     with kennel name, run number, hares, venue, map pin and hash cash.
 *
 * `deleted` (unpublished, or `_cancelled` set) and `event_hidden` rows are
 * dropped, so reconcile cancels them like the ICS did. An upcoming `deleted` run
 * whose own page says it is cancelled is also reported in `cancelledRuns`, so it
 * comes off even when it was the kennel's only one. "Drinking Practice"
 * posts are socials, not trails, and are dropped too.
 */

import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, CancelledRun } from "../types";
import { toCancelledRun } from "../cancelled-run";
import * as cheerio from "cheerio";
import { extractHashRunNumber, filterEventsByWindow, stripHtmlTags } from "../utils";
import { safeFetch } from "../safe-fetch";
import { extractHares } from "../hare-extraction";

const DEFAULT_URL = "https://www.berlin-h3.eu/api/v1/runs/all";
const DEFAULT_DAYS = 365;

/** `kennel_name` → kennelCode. An unknown name fails loud (see fetch). */
const KENNEL_BY_NAME: Record<string, string> = {
  "Berlin H3": "berlinh3",
  "Berlin Full Moon H3": "bh3fm",
};

const SKIPPED_EVENT_TYPES = new Set(["Drinking Practice"]);
/**
 * `event_type` → kennelCode, checked before `kennel_name`: a "Full Moon Run" is
 * the Full Moon kennel's even when the post names Berlin H3 (#144, #149; #3186).
 */
const KENNEL_BY_EVENT_TYPE: Record<string, string> = {
  "Full Moon Run": KENNEL_BY_NAME["Berlin Full Moon H3"],
};

/** "details cuming", "Details are cuming ….", "Details below." — not a description. */
const PLACEHOLDER_DESCRIPTION_RE = /^details\b[^\n]{0,30}$/i;

/** Local wall-clock parts of an offset ISO timestamp ("2026-11-15T13:45:00+01:00"). */
const LOCAL_ISO_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/;

export interface BerlinApiRun {
  id: number;
  event_name: string;
  kennel_name: string | null;
  event_description: string | null;
  event_type: string;
  start_date: string;
  end_date: string | null;
  deleted: boolean;
  event_hidden: boolean;
  run_number: number | null;
  hares: string | null;
  geo_lat: number | null;
  geo_long: number | null;
  geo_location_name: string | null;
  geo_map_url: string | null;
  location_name: string | null;
  location_additional_info: string | null;
  event_url: string | null;
  hash_cash_members: number | null;
  hash_cash_non_members: number | null;
  event_currency: string | null;
}

function splitLocalIso(iso: string | null): { date: string; time: string } | null {
  const m = iso ? LOCAL_ISO_RE.exec(iso) : null;
  return m ? { date: m[1], time: `${m[2]}:${m[3]}` } : null;
}

function nonEmpty(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

/** "5€"; "4€ members / 5€ non-members" when the prices differ. */
export function formatHashCash(run: Pick<BerlinApiRun, "hash_cash_members" | "hash_cash_non_members" | "event_currency">): string | undefined {
  const currency = run.event_currency ?? "€";
  const members = run.hash_cash_members;
  const others = run.hash_cash_non_members ?? members;
  if (members == null) return others == null ? undefined : `${others}${currency}`;
  if (others == null || others === members) return `${members}${currency}`;
  return `${members}${currency} members / ${others}${currency} non-members`;
}

function buildDescription(run: BerlinApiRun): string | undefined {
  // Gutenberg block comments leave runs of blank lines behind.
  const body = run.event_description
    ? stripHtmlTags(run.event_description, "\n").replaceAll(/\n{3,}/g, "\n\n")
    : "";
  const text = PLACEHOLDER_DESCRIPTION_RE.test(body) ? "" : body;
  const meet = nonEmpty(run.location_additional_info);
  const parts = [text, meet ? `Meeting point: ${meet}` : ""].filter(Boolean);
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

/** Older posts name the hares only in the body: "Who: Trail laid by X" (#838). */
const WHO_HARE_PATTERNS = [String.raw`(?:^|\n)\s*Who:\s*Trail\s+laid\s+by\s+([^,\n]+)`];

function haresFromDescription(description: string | undefined): string | undefined {
  return description ? extractHares(description, WHO_HARE_PATTERNS) ?? undefined : undefined;
}

export type BerlinRunOutcome =
  | { event: RawEventData }
  | { skipped: "deleted" | "hidden" | "event-type" }
  | { error: string };

/** Map one API row to a RawEvent. Exported for tests. */
export function parseBerlinRun(run: BerlinApiRun): BerlinRunOutcome {
  if (run.deleted) return { skipped: "deleted" };
  if (run.event_hidden) return { skipped: "hidden" };
  if (SKIPPED_EVENT_TYPES.has(run.event_type)) return { skipped: "event-type" };

  const kennelTag =
    KENNEL_BY_EVENT_TYPE[run.event_type] ?? (run.kennel_name ? KENNEL_BY_NAME[run.kennel_name] : undefined);
  if (!kennelTag) return { error: `run ${run.id}: unknown kennel_name "${run.kennel_name ?? ""}"` };

  const start = splitLocalIso(run.start_date);
  if (!start) return { error: `run ${run.id}: unparseable start_date "${run.start_date}"` };
  const end = splitLocalIso(run.end_date);

  const description = buildDescription(run);
  const location = nonEmpty(run.location_name);
  const street = nonEmpty(run.geo_location_name);
  const coords =
    run.geo_lat != null && run.geo_long != null ? { latitude: run.geo_lat, longitude: run.geo_long } : {};

  return {
    event: {
      date: start.date,
      kennelTags: [kennelTag],
      // The API's run_number is free-form and drifts from the title: special
      // events carry the year ("BH3 Halloween Run 2024" → 2024) and "Run #2320"
      // carries 2317. The title's "#N" is the number the kennel announced.
      runNumber: extractHashRunNumber(run.event_name),
      title: nonEmpty(run.event_name),
      description,
      hares: nonEmpty(run.hares) ?? haresFromDescription(description),
      location: location ?? street,
      locationStreet: location && street && street !== location ? street : undefined,
      locationUrl: nonEmpty(run.geo_map_url),
      ...coords,
      startTime: start.time,
      endTime: end && end.date === start.date ? end.time : undefined,
      endDate: end && end.date > start.date ? end.date : undefined,
      cost: formatHashCash(run),
      sourceUrl: nonEmpty(run.event_url),
    },
  };
}

function isRunRow(row: unknown): row is BerlinApiRun {
  const r = row as Partial<BerlinApiRun> | null;
  return (
    typeof r === "object" && r !== null &&
    typeof r.id === "number" && typeof r.event_name === "string" && typeof r.start_date === "string"
  );
}

const REQUEST_HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" };

/**
 * WP Event Manager prints `<span class="event-cancelled">` on a cancelled event's
 * page. An unpublished post has no page, so a failed fetch means "not stated".
 */
async function pageSaysCancelled(url: string): Promise<boolean> {
  try {
    const res = await safeFetch(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(10_000) });
    return res.ok && cheerio.load(await res.text())(".event-cancelled").length > 0;
  } catch {
    return false;
  }
}

/** The upcoming `deleted` runs that their own page says are cancelled. */
async function findCancelledRuns(runs: BerlinApiRun[], days: number): Promise<CancelledRun[]> {
  const today = new Date().toISOString().slice(0, 10);
  const withdrawn = runs
    .map((run) => parseBerlinRun({ ...run, deleted: false }))
    .flatMap((outcome) => ("event" in outcome ? [outcome.event] : []))
    .filter((event) => event.date >= today);
  const checked = await Promise.all(
    filterEventsByWindow(withdrawn, days).map(async (event) =>
      event.sourceUrl && (await pageSaysCancelled(event.sourceUrl)) ? event : null),
  );
  // The API gives some events two forms of the same link, so it isn't a reliable key.
  return checked.filter((event) => event !== null).map((event) => toCancelledRun(event, { ownPage: false }));
}

export class BerlinH3ApiAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || DEFAULT_URL;
    const fetchStart = Date.now();
    let runs: unknown[];
    try {
      const res = await safeFetch(url, {
        headers: { ...REQUEST_HEADERS, Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body: unknown = await res.json();
      // An HTML error page or an empty list must not read as "every run was
      // removed": reconcile would cancel the whole kennel.
      if (!Array.isArray(body) || body.length === 0) throw new Error("unexpected payload (not a non-empty run array)");
      runs = body;
    } catch (err) {
      const message = `Berlin H3 API: fetch failed: ${err instanceof Error ? err.message : String(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url, message }] } };
    }

    const parsed: RawEventData[] = [];
    const deleted: BerlinApiRun[] = [];
    const errors: string[] = [];
    const skipped: Record<string, number> = {};
    for (const [i, run] of runs.entries()) {
      // One malformed row is reported; it doesn't sink the other runs.
      if (!isRunRow(run)) {
        errors.push(`Berlin H3 API: row ${i} is missing id, event_name or start_date`);
        continue;
      }
      if (run.deleted) deleted.push(run);
      const outcome = parseBerlinRun(run);
      if ("event" in outcome) parsed.push(outcome.event);
      else if ("skipped" in outcome) skipped[outcome.skipped] = (skipped[outcome.skipped] ?? 0) + 1;
      else errors.push(`Berlin H3 API: ${outcome.error}`);
    }
    const days = options?.days ?? DEFAULT_DAYS;
    const events = filterEventsByWindow(parsed, days);

    return {
      events,
      cancelledRuns: await findCancelledRuns(deleted, days),
      errors,
      diagnosticContext: {
        runsFetched: runs.length,
        eventsParsed: parsed.length,
        eventsInWindow: events.length,
        skipped,
        fetchDurationMs: Date.now() - fetchStart,
      },
    };
  }
}
