/**
 * San Antonio Hash House Harriers (SAH3). sanantonioh3.com is a static page that
 * loads its runs from a public JSON feed (an AWS API Gateway URL in the page's
 * script), so we read the feed:
 *   { events: [{ eventId, title, date, time, hare, theme, location, mapUrl, description, createdAt }] }
 *
 * The committee types the rows by hand. `title` is a trail number ("Trail# 2058")
 * or a name, `time` often has no am/pm, and a description can be a pasted e-mail
 * with the sender's name and address on top. Past runs stay in the feed.
 *
 * sah3.org is a second, unfinished site that shows made-up events: don't use it.
 */

import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { hasAnyErrors } from "../types";
import { filterEventsByWindow, isoDate, normalizeHaresField, stripPlaceholder, trimEdgeChars } from "../utils";
import { safeFetch } from "../safe-fetch";
import { isCancellationNotice } from "../google-calendar/adapter";
import { scrubDescriptionPii } from "../harrier-central/adapter";
import { parseBucharestTime } from "./bucharest-hash";

const KENNEL_TAG = "sah3";
const SITE_URL = "https://sanantonioh3.com/";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// "Trail# 2058". A bare "#4" is something else ("Mission #4").
const TRAIL_NUMBER_RE = /\btrail ?# ?(\d+)/i;
const HASH_CASH_RE = /\bhash ?cash: ?(\$\d+(?:\.\d{2})?)/i;
// The three lines Gmail puts above a copied message: sender, time, "to me".
const EMAIL_HEADER_RES = [/<[^<>\s]+@[^<>\s]+>$/, /^\d{1,2}:\d{2}\s?[AP]M \([^)]* ago\)$/i, /^to me$/i];

type FeedRow = Record<string, unknown>;

/** A feed field as trimmed text; placeholders ("TBD") and non-strings are undefined. */
function field(row: FeedRow, key: string): string | undefined {
  const value = row[key];
  return typeof value === "string" ? stripPlaceholder(value) : undefined;
}

function parseDate(row: FeedRow): string | null {
  const m = ISO_DATE_RE.exec(field(row, "date") ?? "");
  return m && isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Drop a pasted e-mail header (it names the sender) and redact phones and addresses. */
function cleanDescription(text: string): string {
  const lines = text.split("\n").map((line) => line.trim());
  const kept = lines.filter((line) => !EMAIL_HEADER_RES.some((re) => re.test(line)));
  return scrubDescriptionPii(kept.join("\n").replaceAll(/\n{3,}/g, "\n\n").trim());
}

/** One feed row, or null when the run is cancelled or has no real date. Exported for tests. */
export function parseSanAntonioEvent(row: FeedRow): RawEventData | null {
  const date = parseDate(row);
  const rawTitle = field(row, "title") ?? "";
  if (!date || isCancellationNotice(rawTitle)) return null;

  const trailNumber = TRAIL_NUMBER_RE.exec(rawTitle);
  const name = trimEdgeChars(rawTitle.replace(TRAIL_NUMBER_RE, ""), " :-–—");
  const theme = field(row, "theme");
  const description = cleanDescription(field(row, "description") ?? "");
  const mapUrl = field(row, "mapUrl");

  return {
    date,
    kennelTags: [KENNEL_TAG],
    runNumber: trailNumber ? Number(trailNumber[1]) : undefined,
    title: name || theme,
    // null, not undefined: the feed is the kennel's only source, so an emptied
    // field must clear the stored value.
    startTime: parseBucharestTime(field(row, "time") ?? "") ?? null,
    hares: normalizeHaresField(field(row, "hare")) ?? null,
    location: field(row, "location") ?? null,
    locationUrl: mapUrl?.startsWith("https://") ? mapUrl : undefined,
    cost: HASH_CASH_RE.exec(description)?.[1] ?? null,
    description: [name && theme && `Theme: ${theme}`, description].filter(Boolean).join("\n") || null,
    sourceUrl: SITE_URL,
  };
}

export class SanAntonioH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url;
    const fetchStart = Date.now();
    let rows: FeedRow[];
    try {
      const res = await safeFetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { events?: unknown } | null;
      if (!Array.isArray(body?.events)) throw new Error("no events list in the response");
      // Past runs stay listed, so an empty feed is a fault, not a quiet month.
      if (body.events.length === 0) throw new Error("the feed is empty");
      // A non-object entry becomes an empty row, which is reported below.
      rows = body.events.map((entry) => (entry && typeof entry === "object" ? (entry as FeedRow) : {}));
    } catch (err) {
      const message = `SAH3 feed: ${err instanceof Error ? err.message : String(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url, message }] } };
    }

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const events: RawEventData[] = [];
    rows.forEach((row, index) => {
      const event = parseSanAntonioEvent(row);
      if (event) events.push(event);
      else if (!parseDate(row)) {
        // The id only: rows can hold a person's contact details.
        const error = `SAH3 feed: unreadable date on event ${String(row.eventId)}`;
        errors.push(error);
        (errorDetails.parse ??= []).push({ row: index, field: "date", error });
      }
    });

    const filtered = filterEventsByWindow(events, options?.days ?? source.scrapeDays ?? 365);
    return {
      events: filtered,
      errors,
      ...(hasAnyErrors(errorDetails) ? { errorDetails } : {}),
      diagnosticContext: { rowsFetched: rows.length, eventsParsed: filtered.length, fetchDurationMs: Date.now() - fetchStart },
    };
  }
}
