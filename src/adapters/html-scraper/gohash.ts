import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { applyDateWindow, fetchHTMLPage, normalizeHaresField, validateSourceConfig } from "../utils";
import { safeFetch } from "../safe-fetch";

/**
 * Shared adapter for goHash.app-hosted kennel sites.
 *
 * goHash is a Vue/React SaaS platform used by several Malaysian and
 * international hashes. Every tenant is served from its own custom domain
 * but the SSR page embeds a `window.__INITIAL_STATE__ = {...}` JSON blob
 * containing the runs array. There is also a
 * `<script type="application/ld+json">` SportsEvent schema as a safety
 * net — we prefer `__INITIAL_STATE__` because it has richer fields
 * (run_number, location_url, location_links, run_type_pricing, notes).
 *
 * Runs shape inside `__INITIAL_STATE__.runs.runs[]`:
 *
 *     {
 *       run_number: 3167,
 *       run_date: "2026-04-13",        // already ISO
 *       run_name: "..." | null,
 *       run_group: "<uuid>" | null,    // opaque grouping id — NOT a title
 *       run_group_label: "Founders" | null,
 *       hare: "5 Minutes",             // string (may contain commas)
 *       location: "Kali Corner",
 *       location_url: "https://maps.app.goo.gl/...",
 *       location_links: [{ kind: "google", url: "...", label: "Google Maps" }, ...],
 *       notes: "..." | null,
 *       run_type_pricing: [{ label: "Guest", amount: 30 }] | null,
 *       pricing_currency: "MYR",
 *     }
 *
 * **Config shape** (`source.config`):
 * ```ts
 * { kennelTag: "penangh3", startTime?: "17:30", harelinePath?: "/hareline/upcoming" }
 * ```
 * If `harelinePath` is omitted the adapter defaults to `/hareline/upcoming`
 * appended to `source.url`.
 *
 * A tenant whose hareline page renders client-side (no `runs` in the SSR
 * state, or no state at all) is read through goHash's site API instead. Special
 * events ("55th Anniversary Run") are a list of their own on the hareline page and
 * only the site API carries them, so that list is read for every tenant (#3954).
 *
 * Used by: Mother Hash (motherhash.org), KL Full Moon (klfullmoonhash.com),
 * Penang H3 (penanghash3.org, 1965, 7th-oldest in the world) and Hash House
 * Harriets Penang (hashhouseharrietspenang.com, 1972).
 */

export interface GoHashConfig {
  kennelTag: string;
  startTime?: string;
  harelinePath?: string;
}

export interface GoHashRunSiteLink {
  id?: string;
  label?: string;
  kind?: string;
  url?: string;
}

export interface GoHashRunPricing {
  label?: string;
  amount?: number;
}

export interface GoHashRun {
  run_number?: number;
  run_date?: string;
  run_name?: string | null;
  run_group?: string | null;
  run_group_label?: string | null;
  hare?: string | null;
  location?: string | null;
  location_url?: string | null;
  location_links?: GoHashRunSiteLink[] | null;
  notes?: string | null;
  // Present in the payload but intentionally NOT extracted (flat guest fee
  // lives on Kennel.hashCash — see parseGoHashRun). Typed for completeness.
  run_type_pricing?: GoHashRunPricing[] | null;
  pricing_currency?: string | null;
}

/** A special event: listed beside the runs, usually without a run number. */
export interface GoHashSpecialEvent {
  slug?: string;
  title?: string | null;
  run_number?: number | null;
  /** "YYYY-MM-DD" */
  starts_at?: string;
  ends_at?: string | null;
  /** "17:00", or null when the club has set none. */
  display_time?: string | null;
  venue_name?: string | null;
  venue_maps_url?: string | null;
}

interface GoHashInitialState {
  runs?: {
    runs?: GoHashRun[];
  };
}

/**
 * Scan forward from `start` (which must point at an opening `{`) until the
 * matching closing `}` is found. String literals are tracked so braces
 * inside double-quoted strings are ignored. Returns the index AFTER the
 * closing brace, or -1 if the braces never balance before end-of-input.
 */
function findMatchingBrace(html: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (inString) {
      if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
    } else if (c === "{") {
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Extract the `__INITIAL_STATE__` JSON blob from an SSR HTML page using a
 * brace-matching scan. Returns null if the marker is missing or the JSON
 * is not balanced. Only double-quoted strings are tracked — goHash's SSR
 * output is JSON-shaped (no single-quoted strings, template literals, or
 * comments) so a full JS parser is overkill.
 *
 * Exported for unit testing.
 */
export function extractInitialState(html: string): GoHashInitialState | null {
  const marker = "window.__INITIAL_STATE__";
  const markerIdx = html.indexOf(marker);
  if (markerIdx === -1) return null;
  const eqIdx = html.indexOf("=", markerIdx);
  if (eqIdx === -1) return null;

  // Find the first `{` after the `=`
  let start = eqIdx + 1;
  while (start < html.length && html[start] !== "{") start++;
  if (start >= html.length) return null;

  const end = findMatchingBrace(html, start);
  if (end === -1) return null;

  try {
    return JSON.parse(html.slice(start, end)) as GoHashInitialState;
  } catch {
    return null;
  }
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isoDateOrNull = (value: unknown): string | null => {
  const text = typeof value === "string" ? value.trim() : "";
  return ISO_DATE_RE.test(text) ? text : null;
};

/**
 * A field the site leaves empty is cleared on our side too: when the club inserts
 * a run, hares and venues move down a row, and the row above would otherwise keep
 * the old ones (#3956). A field missing from the payload says nothing.
 */
const textOrClear = (value: string | null | undefined): string | null | undefined =>
  value === undefined ? undefined : value?.trim() || null;

/**
 * Convert a single goHash `runs[]` entry into a RawEventData. Returns null
 * when `run_date` is missing or unparseable — those are always fatal
 * because the date is the minimum viable field for downstream dedup.
 *
 * Exported for unit testing.
 */
export function parseGoHashRun(
  run: GoHashRun,
  config: GoHashConfig,
  sourceUrl: string,
): RawEventData | null {
  const date = isoDateOrNull(run.run_date);
  if (!date) return null;

  // A run without a named hare can be a group's: the site shows "by Indians" (#3955).
  const group = run.run_group_label?.trim() || undefined;
  const hares = normalizeHaresField(run.hare) ?? group ?? (run.hare === undefined ? undefined : null);

  const location = textOrClear(run.location);
  const locationUrl = run.location_url?.trim() || undefined;

  const externalLinks: { url: string; label: string }[] = [];
  if (Array.isArray(run.location_links)) {
    for (const link of run.location_links) {
      if (!link?.url || typeof link.url !== "string") continue;
      // Skip the one that already landed in locationUrl
      if (link.url === locationUrl) continue;
      externalLinks.push({
        url: link.url,
        label: link.label?.trim() || link.kind || "Link",
      });
    }
  }

  // `run_group` is an opaque UUID (e.g. "cda839a5-…") — only `run_name` and
  // `run_group_label` are human-readable. Never let the UUID become a title;
  // when both are empty, leave title undefined so merge.ts synthesizes
  // "<Kennel> Trail #N".
  const title = run.run_name?.trim() || group;

  const description = run.notes?.trim() || undefined;

  // NOTE: `run_type_pricing` (e.g. [{ label: "Guest", amount: 30 }]) +
  // `pricing_currency` are available here. We deliberately do NOT emit a
  // per-event `cost` because the guest fee is a flat kennel-level amount that
  // lives on Kennel.hashCash (two-tier cost convention). Wire per-event cost
  // here only if a source starts varying the fee by run.

  return {
    date,
    kennelTags: [config.kennelTag],
    runNumber: Number.isFinite(run.run_number) ? (run.run_number as number) : undefined,
    title,
    hares,
    location,
    locationUrl,
    description,
    startTime: config.startTime,
    sourceUrl,
    externalLinks: externalLinks.length > 0 ? externalLinks : undefined,
  };
}

const API_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)",
  Accept: "application/json",
};

async function fetchJson(url: string): Promise<unknown> {
  const res = await safeFetch(url, { headers: API_HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

/** The tenant's kennel slug, which goHash's site API (the one the SPA itself calls) is keyed on. */
async function fetchGoHashSlug(origin: string): Promise<string> {
  const body = (await fetchJson(`${origin}/api/site/kennel`)) as { kennel?: { slug?: unknown } } | null;
  const slug = body?.kennel?.slug;
  if (typeof slug !== "string" || !slug) throw new Error("no kennel slug in /api/site/kennel");
  return slug;
}

/**
 * An upcoming list from the site API. `runs` has the shape of
 * `__INITIAL_STATE__.runs.runs` and stands in for it when a tenant's hareline page
 * renders client-side (Harriets Penang, 2026-11: the SSR state holds only
 * `detection`). Throws on any unexpected payload.
 */
async function fetchGoHashList<T>(origin: string, slug: string, list: "runs" | "events"): Promise<T[]> {
  const body = (await fetchJson(
    `${origin}/api/site/kennels/${encodeURIComponent(slug)}/${list}?direction=upcoming`,
  )) as Record<string, unknown> | null;
  const rows = new Map(Object.entries(body ?? {})).get(list);
  if (!Array.isArray(rows)) throw new Error(`no ${list} array from the ${slug} ${list} API`);
  return rows.filter((row) => typeof row === "object" && row !== null) as T[];
}

/**
 * Convert a special event. Its start time is only what the event states: the
 * kennel's usual time is for the weekly run. Null without a title or a date.
 *
 * Exported for unit testing.
 */
export function parseGoHashSpecialEvent(
  special: GoHashSpecialEvent,
  config: GoHashConfig,
  origin: string,
): RawEventData | null {
  const date = isoDateOrNull(special.starts_at);
  const title = special.title?.trim();
  if (!date || !title) return null;
  const endDate = isoDateOrNull(special.ends_at);
  const time = special.display_time?.trim() ?? "";
  return {
    date,
    ...(endDate && endDate > date && { endDate }),
    kennelTags: [config.kennelTag],
    runNumber: special.run_number ?? undefined,
    title,
    location: textOrClear(special.venue_name),
    locationUrl: special.venue_maps_url?.trim() || undefined,
    startTime: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined,
    sourceUrl: special.slug ? `${origin}/event/${encodeURIComponent(special.slug)}` : `${origin}/hareline/upcoming`,
  };
}

/**
 * Add the special events to the runs. One that is also in the run list (same number
 * or same day) only fills what the run leaves open, so the day gets no second entry.
 */
function addSpecialEvents(runs: RawEventData[], specials: RawEventData[]): RawEventData[] {
  const added = specials.filter((special) => {
    const run = runs.find(
      (r) => r.date === special.date || (special.runNumber !== undefined && r.runNumber === special.runNumber),
    );
    if (!run) return true;
    run.title ??= special.title;
    if (!run.location && special.location) {
      run.location = special.location;
      run.locationUrl = special.locationUrl;
    }
    return false;
  });
  return [...runs, ...added];
}

/** Resolve the full hareline URL the adapter should fetch. */
function resolveHarelineUrl(baseUrl: string, harelinePath: string): string {
  if (/^https?:/.test(harelinePath)) return harelinePath;
  // Trim trailing slash from base, leading slash from path
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = harelinePath.startsWith("/") ? harelinePath : `/${harelinePath}`;
  return cleanBase + cleanPath;
}

export class GoHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const config = validateSourceConfig<GoHashConfig>(
      source.config,
      "GoHashAdapter",
      { kennelTag: "string" },
    );
    const baseUrl = source.url;
    if (!baseUrl) {
      return { events: [], errors: ["GoHashAdapter: source.url is required"] };
    }

    const url = resolveHarelineUrl(baseUrl, config.harelinePath ?? "/hareline/upcoming");
    const page = await fetchHTMLPage(url);
    if (!page.ok) return page.result;

    // An SSR page carries the runs (an empty array is a real empty hareline). A
    // client-rendered one carries no `runs`, or no state at all, so read the
    // site API instead and fail loud if that breaks too, rather than report a
    // silent 0 events. Special events unread are an error as well: it keeps
    // reconcile from cancelling the stored ones.
    const origin = new URL(url).origin;
    let rawRuns = extractInitialState(page.html)?.runs?.runs;
    let fetchMethod = "gohash-initial-state";
    let rawSpecials: GoHashSpecialEvent[] = [];
    const errors: string[] = [];
    try {
      const slug = await fetchGoHashSlug(origin);
      if (!Array.isArray(rawRuns)) {
        rawRuns = await fetchGoHashList<GoHashRun>(origin, slug, "runs");
        fetchMethod = "gohash-site-api";
      }
      rawSpecials = await fetchGoHashList<GoHashSpecialEvent>(origin, slug, "events");
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      errors.push(
        Array.isArray(rawRuns)
          ? `GoHashAdapter: special events not read: ${reason}`
          : `GoHashAdapter: no runs in the page state and the site API failed: ${reason}`,
      );
    }
    if (!Array.isArray(rawRuns)) {
      const errorDetails: ErrorDetails = {
        parse: [{ row: 0, error: errors[0], rawText: page.html.slice(0, 500) }],
      };
      return { events: [], errors, errorDetails };
    }

    const runs = rawRuns.map((run) => parseGoHashRun(run, config, url)).filter((e) => e !== null);
    const specials = rawSpecials.map((s) => parseGoHashSpecialEvent(s, config, origin)).filter((e) => e !== null);
    const events = addSpecialEvents(runs, specials);

    const days = options?.days ?? source.scrapeDays ?? 180;
    return applyDateWindow(
      {
        events,
        errors,
        structureHash: page.structureHash,
        diagnosticContext: {
          fetchMethod,
          runsFound: rawRuns.length,
          runsSkipped: rawRuns.length - runs.length,
          specialEventsFound: rawSpecials.length,
          eventsParsed: events.length,
          fetchDurationMs: page.fetchDurationMs,
        },
      },
      days,
    );
  }
}
