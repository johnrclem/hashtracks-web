/**
 * Carolina Larrikins (Raleigh, NC) "Next Trail" page (#4297).
 *
 * The kennel overwrites one WordPress page with its next run, read here through the
 * REST API. Each line opens with a label in capitals:
 *
 *   WHAT: CLH3 Third Wednesday Trail #69!
 *   Bring monies and ID if you want a BB beverage (unless you want a dry hump day).
 *   WHEN: December 16th, 2026. Meet around 6:30pm. Circle up at 7:00pm, pack off at 7:15pm.
 *   WHERE: 10 N Boylan Ave, Raleigh, NC 27603.
 *   BRING THE NORMAL STUFF: $1 hash cash (…), beer (none provided at circle), …
 *   ON-AFTER: TBD.
 *
 * "#69" is a standing joke (a March 2023 post has it too), so it is never a run number.
 * The page keeps the last run until the next one is posted, so a past date is normal.
 */

import type { Source } from "@/generated/prisma/client";
import type { RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { isCalledOff } from "../cancelled-run";
import { findClockTime } from "../clock-time";
import { extractCostFromDescription } from "../google-calendar/adapter";
import { namedOnAfterVenue } from "../on-after-text";
import {
  applyDateWindow,
  chronoParseDate,
  cleanLocationName,
  formatAmPmTime,
  htmlToNewlineText,
  MS_PER_DAY,
  normalizeHaresField,
  parsePublishDate,
  stripPlaceholder,
  trimEdgeChars,
} from "../utils";
import { fetchWordPressPage, type WordPressPage } from "../wordpress-api";

const KENNEL_TAG = "larrikins";
const PAGE_URL = "https://www.carolinalarrikins.com/next-hash/";
const LABEL_RE = /^(WHAT|WHEN|WHERE|HARE|ON[- ]AFTER)(?:S|\(S\))? ?:(.*)$/i;
const BARE_TIME_RE = /(?<![\d:])(\d{1,2}):(\d\d)(?![\d:])/;

/** The page's labelled values, and every line that carries none of the fields below. */
function readLines(rendered: string): { fields: Map<string, string>; rest: string[] } {
  const fields = new Map<string, string>();
  const rest: string[] = [];
  let openLabel: string | undefined;
  for (const raw of htmlToNewlineText(rendered).split("\n")) {
    const line = raw.replaceAll(/\s+/g, " ").trim();
    if (!line) continue;
    const [, label, value] = LABEL_RE.exec(line) ?? [];
    const key = label?.toUpperCase().replace(" ", "-");
    if (key && !fields.get(key)) {
      fields.set(key, value.trim());
      openLabel = value.trim() ? undefined : key;
    } else if (openLabel && !key) {
      // "WHERE:" with its value in the next paragraph.
      fields.set(openLabel, line);
      openLabel = undefined;
    } else {
      rest.push(line);
    }
  }
  return { fields, rest };
}

/** A labelled value without its closing full stop, or undefined when it is missing or "TBD". */
function valueOf(text: string | undefined): string | undefined {
  return stripPlaceholder(trimEdgeChars(text ?? "", ". "));
}

/** The first time in `when`. "Meet around 6:30. Circle up at 7:00pm" borrows the later time's am/pm. */
function startTimeOf(when: string): string | undefined {
  const clock = findClockTime(when);
  const bare = BARE_TIME_RE.exec(when);
  if (!bare || (clock && bare.index >= clock.start)) return clock?.time;
  const hour = Number(bare[1]);
  if (hour > 12) return hour < 24 ? `${hour}:${bare[2]}` : clock?.time;
  return clock && formatAmPmTime(hour, Number(bare[2]), clock.time < "12" ? "am" : "pm");
}

/**
 * The run on the page, or null while its date is still open ("WHEN: TBD").
 * Throws when the page has no date to read. `modified` dates a day written without a year.
 */
export function parseLarrikinsNextHash(rendered: string, modified: string): RawEventData | null {
  const { fields, rest } = readLines(rendered);
  const when = fields.get("WHEN");
  if (when === undefined) throw new Error("no WHEN line on the page");
  if (!valueOf(when)) return null;
  // A page edited on run day or just after still means that run, not next year's.
  const editedAt = parsePublishDate(modified);
  const reference = editedAt && new Date(editedAt.getTime() - 30 * MS_PER_DAY);
  const date = chronoParseDate(when, "en-US", reference, { forwardDate: true, requireCertainDate: true });
  if (!date) throw new Error(`no date in "${when}"`);

  // The times after the first (circle up, pack off) have no field of their own.
  const description = [when, ...rest].join("\n");
  const title = valueOf(fields.get("WHAT"));
  return {
    date,
    kennelTags: [KENNEL_TAG],
    title,
    ...(isCalledOff(title ?? "") || isCalledOff(when) ? { calledOff: true } : {}),
    hares: fields.has("HARE") ? normalizeHaresField(valueOf(fields.get("HARE"))) ?? null : undefined,
    location: fields.has("WHERE") ? cleanLocationName(valueOf(fields.get("WHERE"))) : undefined,
    startTime: startTimeOf(when),
    cost: extractCostFromDescription(description),
    onAfter: fields.has("ON-AFTER") ? namedOnAfterVenue(valueOf(fields.get("ON-AFTER"))) : undefined,
    description,
    sourceUrl: PAGE_URL,
  };
}

export class LarrikinsNextHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const startedAt = Date.now();
    let page: WordPressPage;
    try {
      page = await fetchWordPressPage("https://www.carolinalarrikins.com", "next-hash");
    } catch (err) {
      const message = `Larrikins next trail page failed: ${err instanceof Error ? err.message : String(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: PAGE_URL, message }] } };
    }
    const fetchDurationMs = Date.now() - startedAt;

    let event: RawEventData | null;
    try {
      event = parseLarrikinsNextHash(page.rendered, page.modified);
    } catch (err) {
      const message = `Larrikins next trail page: ${err instanceof Error ? err.message : String(err)}`;
      return {
        events: [],
        errors: [message],
        errorDetails: { parse: [{ row: 0, error: message, rawText: htmlToNewlineText(page.rendered).slice(0, 2000) }] },
      };
    }
    return applyDateWindow(
      {
        events: event ? [event] : [],
        errors: [],
        diagnosticContext: { pageModified: page.modified, runDate: event?.date ?? null, fetchDurationMs },
      },
      options?.days ?? source.scrapeDays ?? 90,
    );
  }
}
