/**
 * The Hague Hash House Harriers (Hague H3) JSON Feed Adapter
 *
 * Fetches structured JSON from the club's run feed:
 *   https://haguehash-runs.jeffrey-r-evers.chatgpt.site/public-runs.json
 *
 * The feed has `upcoming` and `archive` arrays, each containing run objects:
 *   { day: "2026-12-27", time: "14:00", num: "2452",
 *     title: "Bye Bye 2026 Run", hare: "DownDown/MyLady",
 *     place: "Fonteynenburghlaan, Voorburg",
 *     map: "https://maps.app.goo.gl/...",
 *     notes: "The On On is at ...\nCost: ...",
 *     archived: false, deleted: false, id: "2026-12-27" }
 *
 * The old WPBakery HTML scraper stopped working after a site redesign that
 * renders runs client-side. This adapter replaces it with the structured
 * JSON feed that the redesigned site itself consumes.
 */

import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import { safeFetch } from "../safe-fetch";
import { buildDateWindow } from "../utils";

const KENNEL_TAG = "hagueh3";
const DEFAULT_SOURCE_URL =
  "https://haguehash-runs.jeffrey-r-evers.chatgpt.site/public-runs.json";

/** Shape of a single run in the JSON feed. */
interface HagueJsonRun {
  day?: string;
  time?: string;
  num?: string;
  title?: string;
  hare?: string;
  place?: string;
  map?: string;
  notes?: string;
  archived?: boolean;
  deleted?: boolean;
  id?: string;
}

/** Shape of the JSON feed response. */
interface HagueJsonFeed {
  upcoming?: HagueJsonRun[];
  archive?: HagueJsonRun[];
}

/**
 * Parse the `notes` field into description, onAfter, and cost.
 * Notes contain newline-separated text with labeled lines like:
 *   "The On On is at our place..."
 *   "Cost: non-members EUR 7.00..."
 *   "Inquiries? Contact: ..."
 * Exported for unit testing.
 */
export function parseNotes(notes: string | undefined): {
  description?: string;
  onAfter?: string;
  cost?: string;
} {
  if (!notes?.trim()) return {};

  const lines = notes.split("\n").map((l) => l.trim()).filter(Boolean);
  let onAfter: string | undefined;
  let cost: string | undefined;
  const descParts: string[] = [];

  for (const line of lines) {
    const costMatch = /^Cost:\s*(.+)/i.exec(line);
    if (costMatch) {
      cost = costMatch[1].trim();
      continue;
    }

    const onAfterMatch = /^(?:The\s+)?On\s+(?:On|After|Inn)\s+(?:is\s+)?(?:at\s+)?(.+)/i.exec(line);
    if (onAfterMatch) {
      onAfter = onAfterMatch[1].trim();
      continue;
    }

    if (/^(?:Inquiries|Contact:)/i.test(line)) continue;

    descParts.push(line);
  }

  return {
    description: descParts.length > 0 ? descParts.join("\n") : undefined,
    onAfter: onAfter || undefined,
    cost: cost || undefined,
  };
}

/**
 * Parse a single JSON run object into RawEventData.
 * Returns null for deleted runs or runs without a valid date.
 * Exported for unit testing.
 */
export function parseJsonRun(
  run: HagueJsonRun,
  sourceUrl: string,
): RawEventData | null {
  if (run.deleted) return null;
  if (!run.day || !/^\d{4}-\d{2}-\d{2}$/.test(run.day)) return null;

  const runNumber = run.num ? parseInt(run.num, 10) : undefined;
  const validRunNumber = runNumber && !isNaN(runNumber) ? runNumber : undefined;

  // Build title: prefer the feed's title, fall back to "Hague H3 #N"
  let title: string;
  if (run.title && validRunNumber) {
    title = `Hague H3 #${validRunNumber} — ${run.title}`;
  } else if (run.title) {
    title = `Hague H3 — ${run.title}`;
  } else if (validRunNumber) {
    title = `Hague H3 #${validRunNumber}`;
  } else {
    title = "Hague H3";
  }

  // Validate time format (HH:MM)
  let startTime: string | undefined;
  if (run.time && /^\d{1,2}:\d{2}$/.test(run.time)) {
    const [h, m] = run.time.split(":").map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      startTime = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
  }

  const { description, onAfter, cost } = parseNotes(run.notes);

  return {
    date: run.day,
    kennelTags: [KENNEL_TAG],
    title,
    runNumber: validRunNumber,
    hares: run.hare?.trim() || undefined,
    location: run.place?.trim() || undefined,
    locationUrl: run.map?.trim() || undefined,
    startTime,
    sourceUrl,
    description,
    onAfter,
    cost,
  };
}

/**
 * Validate the JSON response has the expected shape.
 * Returns the parsed feed or null if the response is not a valid feed.
 */
function validateFeed(data: unknown): HagueJsonFeed | null {
  if (data == null || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.upcoming) && !Array.isArray(obj.archive)) return null;
  return data as HagueJsonFeed;
}

export class HagueH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const sourceUrl = source.url || DEFAULT_SOURCE_URL;
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    const fetchStart = Date.now();

    let response: Response;
    try {
      response = await safeFetch(sourceUrl, {
        headers: {
          Accept: "application/json",
          "User-Agent": "HashTracks/1.0",
        },
      });
    } catch (err) {
      return {
        events: [],
        errors: [`Fetch failed: ${err}`],
        errorDetails: { fetch: [{ url: sourceUrl, message: String(err) }] },
      };
    }

    if (!response.ok) {
      return {
        events: [],
        errors: [`HTTP ${response.status}: ${response.statusText}`],
        errorDetails: {
          fetch: [
            {
              url: sourceUrl,
              status: response.status,
              message: response.statusText,
            },
          ],
        },
      };
    }

    let rawData: unknown;
    try {
      rawData = await response.json();
    } catch (err) {
      return {
        events: [],
        errors: [`JSON parse error: ${err}`],
        errorDetails: {
          parse: [
            { row: 0, error: `Invalid JSON: ${err}`, rawText: "" },
          ],
        },
      };
    }

    const feed = validateFeed(rawData);
    if (!feed) {
      return {
        events: [],
        errors: ["Response is not a valid Hague H3 JSON feed"],
        errorDetails: {
          parse: [
            {
              row: 0,
              error: "Missing upcoming/archive arrays",
              rawText: JSON.stringify(rawData).slice(0, 500),
            },
          ],
        },
      };
    }

    const fetchDurationMs = Date.now() - fetchStart;
    const allRuns = [...(feed.upcoming ?? []), ...(feed.archive ?? [])];

    const events: RawEventData[] = [];
    const { minDate, maxDate } = buildDateWindow(options?.days ?? source.scrapeDays ?? 365);

    for (let i = 0; i < allRuns.length; i++) {
      try {
        const event = parseJsonRun(allRuns[i], sourceUrl);
        if (!event) continue;

        const eventDate = new Date(event.date + "T12:00:00Z");
        if (eventDate < minDate || eventDate > maxDate) continue;

        events.push(event);
      } catch (err) {
        (errorDetails.parse ??= []).push({
          row: i,
          error: String(err),
          rawText: JSON.stringify(allRuns[i]).slice(0, 500),
        });
      }
    }

    const hasErrors = hasAnyErrors(errorDetails);

    return {
      events,
      errors,
      errorDetails: hasErrors ? errorDetails : undefined,
      diagnosticContext: {
        upcomingCount: feed.upcoming?.length ?? 0,
        archiveCount: feed.archive?.length ?? 0,
        totalAfterFilter: events.length,
        fetchDurationMs,
      },
    };
  }
}
