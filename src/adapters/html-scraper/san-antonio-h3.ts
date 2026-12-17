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
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, CancelledRun } from "../types";
import { hasAnyErrors } from "../types";
import { isCancellationNotice, toCancelledRun } from "../cancelled-run";
import { applyDateWindow, isoDate, normalizeHaresField, stripPlaceholder, trimEdgeChars } from "../utils";
import { safeFetch } from "../safe-fetch";
import { scrubDescriptionPii } from "../harrier-central/adapter";
import { stripDescriptionLines } from "../ical/adapter";
import { safeUrl } from "@/lib/safe-url";
import { parseBucharestTime } from "./bucharest-hash";
import { namedOnAfterVenue } from "../on-after-text";
import { parseShiggy, parseTrailLength } from "../trail-metrics";

const KENNEL_TAG = "sah3";
const SITE_URL = "https://sanantonioh3.com/";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// "Trail# 2058". A bare "#4" is something else ("Mission #4").
const TRAIL_NUMBER_RE = /\btrail ?# ?(\d+)/i;
const HASH_CASH_RE = /\bhash ?cash: ?(\$\d+(?:\.\d{2})?)/i;
// The three lines Gmail puts above a copied message: sender, time, "to me".
const EMAIL_HEADER_RES = [/<[^<>\s@]+@[^<>\s@]+>$/, /^\d{1,2}:\d{2}\s?[AP]M \([^)]* ago\)$/i, /^to me$/i];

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
  return scrubDescriptionPii(stripDescriptionLines(text, EMAIL_HEADER_RES) ?? "");
}

/** Text after a "Label:" at the start of a line (bullets allowed), or undefined. */
function labelled(line: string, labels: RegExp): string | undefined {
  const text = line.replace(/^[\s•*-]+/, "");
  const m = labels.exec(text);
  return m ? text.slice(m[0].length).trim() : undefined;
}

const ON_AFTER_LABEL = /^on[\s-]?after\s*:/i;
const SHIGGY_LABEL = /^shiggy(?:\s+(?:level|scale))?\s*:/i;
const LENGTH_LABEL = /^(?:trail\s+)?length\s*:/i;
const HARES_LABEL = /^hares?\s*:/i;
// The next "LABEL:" line ("THE TRAIL:", "WHEN:") ends a multi-line HARES block.
const SECTION_LABEL = /^[A-Z][A-Z ]{1,30}:/;
// A hare name is short and doesn't end like a sentence.
const NOT_A_NAME = /[.!?:]$|^.{41,}$|^(?:\S+\s+){4,}\S/;

export interface DescriptionFields {
  onAfter?: string | null;
  difficulty?: number | null;
  trailLengthText?: string | null;
  trailLengthMinMiles?: number | null;
  trailLengthMaxMiles?: number | null;
  hareNames?: string[];
}

/**
 * Labelled lines the committee types into the description (#3761, #3765):
 * "on after: Rewind Music Lounge", "• Shiggy Level: 1 mostly pavement pounding",
 * "3.69 -6.93 miles", and a "HARES:" block with one name per line. A field is
 * left undefined when its label is absent, and null when present but unreadable.
 */
export function parseDescriptionFields(description: string): DescriptionFields {
  const fields: DescriptionFields = {};
  const lines = description.split("\n").map((l) => l.trim());
  lines.forEach((line, i) => {
    const onAfter = labelled(line, ON_AFTER_LABEL);
    if (onAfter !== undefined && fields.onAfter === undefined) fields.onAfter = namedOnAfterVenue(onAfter);

    const shiggy = labelled(line, SHIGGY_LABEL);
    if (shiggy !== undefined && fields.difficulty === undefined) fields.difficulty = parseShiggy(shiggy).difficulty;

    const length = labelled(line, LENGTH_LABEL);
    // A bare "3.69 -6.93 miles" line counts as a length too.
    const bareLength = /^\d[\d.\s-]{0,20}miles?$/i.test(line) ? line : undefined;
    if ((length !== undefined || bareLength) && fields.trailLengthText === undefined) {
      const parsed = parseTrailLength(bareLength ?? length);
      fields.trailLengthText = parsed.min === null ? null : parsed.text;
      fields.trailLengthMinMiles = parsed.min;
      fields.trailLengthMaxMiles = parsed.max;
    }

    const hares = labelled(line, HARES_LABEL);
    if (hares !== undefined && fields.hareNames === undefined) {
      const names = [hares];
      for (const next of lines.slice(i + 1)) {
        // A blank line, the next label or a sentence ("Bring a flashlight.") ends the names.
        if (!next || SECTION_LABEL.test(next) || NOT_A_NAME.test(next)) break;
        names.push(next);
      }
      fields.hareNames = names.filter(Boolean);
    }
  });
  return fields;
}

/** Feed hares, or the description's HARES block when it names more people (#3765). */
function pickHares(feedHare: string | undefined, blockNames: string[] | undefined): string | null {
  const feed = normalizeHaresField(feedHare);
  const feedCount = feed ? feed.split(",").length : 0;
  if (blockNames && blockNames.length > feedCount) {
    return normalizeHaresField(blockNames.join(", ")) ?? feed ?? null;
  }
  return feed ?? null;
}

const isCancelled = (row: FeedRow) => isCancellationNotice(field(row, "title") ?? "");

/** One feed row, or null when it has no real date. Exported for tests. */
export function parseSanAntonioEvent(row: FeedRow): RawEventData | null {
  const date = parseDate(row);
  const rawTitle = field(row, "title") ?? "";
  if (!date) return null;

  const trailNumber = TRAIL_NUMBER_RE.exec(rawTitle);
  const name = trimEdgeChars(rawTitle.replace(TRAIL_NUMBER_RE, ""), " :-–—");
  const theme = field(row, "theme");
  const description = cleanDescription(field(row, "description") ?? "");
  const { hareNames, ...descriptionFields } = parseDescriptionFields(description);

  return {
    date,
    kennelTags: [KENNEL_TAG],
    runNumber: trailNumber ? Number(trailNumber[1]) : undefined,
    title: name || theme,
    // null, not undefined: the feed is the kennel's only source, so an emptied
    // field must clear the stored value.
    startTime: parseBucharestTime(field(row, "time") ?? "") ?? null,
    hares: pickHares(field(row, "hare"), hareNames),
    location: field(row, "location") ?? null,
    locationUrl: safeUrl(field(row, "mapUrl")) ?? undefined,
    cost: HASH_CASH_RE.exec(description)?.[1] ?? null,
    ...descriptionFields,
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
    const cancelledRuns: CancelledRun[] = [];
    rows.forEach((row, index) => {
      const event = parseSanAntonioEvent(row);
      if (event && isCancelled(row)) cancelledRuns.push(toCancelledRun(event, { ownPage: false }));
      else if (event) events.push(event);
      else {
        // The id only: rows can hold a person's contact details.
        const error = `SAH3 feed: unreadable date on event ${String(row.eventId)}`;
        errors.push(error);
        errorDetails.parse = [...(errorDetails.parse ?? []), { row: index, field: "date", error }];
      }
    });

    return applyDateWindow<ScrapeResult>({
      events,
      errors,
      cancelledRuns,
      ...(hasAnyErrors(errorDetails) ? { errorDetails } : {}),
      diagnosticContext: { rowsFetched: rows.length, fetchDurationMs: Date.now() - fetchStart },
    }, options?.days ?? source.scrapeDays ?? 365);
  }
}
