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
import { flagCalledOff } from "../cancelled-run";
import { findClockTime } from "../clock-time";
import { namedOnAfterVenue } from "../on-after-text";
import { safeFetch } from "../safe-fetch";
import {
  applyDateWindow,
  chronoParseDate,
  cleanLocationName,
  htmlToNewlineText,
  isPlaceholder,
  normalizeHaresField,
  stripPlaceholder,
  trimEdgeChars,
} from "../utils";
import { generateStructureHash } from "@/pipeline/structure-hash";

const KENNEL_TAG = "larrikins";
const PAGE_URL = "https://www.carolinalarrikins.com/next-hash/";
const API_URL = "https://www.carolinalarrikins.com/wp-json/wp/v2/pages?slug=next-hash";
/** "WHERE: …", "ON-AFTER: …": the page writes its labels in capitals. */
const LABEL_RE = /^([A-Z][A-Z /&-]+):(.*)$/;
const HASH_CASH_RE = /(\$\d+(?:\.\d\d)?) hash cash/i;

/** The page's labelled values, and every line that carries none of the fields below. */
function readLines(rendered: string): { fields: Map<string, string>; rest: string[] } {
  const fields = new Map<string, string>();
  const rest: string[] = [];
  for (const raw of htmlToNewlineText(rendered).split("\n")) {
    const line = raw.replaceAll(/\s+/g, " ").trim();
    if (!line) continue;
    const [, label, value] = LABEL_RE.exec(line) ?? [];
    if (label && /^(?:WHAT|WHEN|WHERE|HARES?|ON[- ]AFTER)$/.test(label)) {
      fields.set(label.replace(" ", "-").replace(/^HARES$/, "HARE"), value.trim());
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

/**
 * The run on the page, or null while its date is still open ("WHEN: TBD").
 * Throws when the page has no date to read. `modified` dates a day written without a year.
 */
export function parseLarrikinsNextHash(rendered: string, modified: string): RawEventData | null {
  const { fields, rest } = readLines(rendered);
  const when = fields.get("WHEN");
  if (when === undefined) throw new Error("no WHEN line on the page");
  if (!when || isPlaceholder(trimEdgeChars(when, ". "))) return null;
  const date = chronoParseDate(when, "en-US", new Date(modified), { forwardDate: true, requireCertainDate: true });
  if (!date) throw new Error(`no date in "${when}"`);

  const venue = valueOf(fields.get("WHERE"));
  return flagCalledOff({
    date,
    kennelTags: [KENNEL_TAG],
    title: fields.get("WHAT") || undefined,
    hares: fields.has("HARE") ? normalizeHaresField(valueOf(fields.get("HARE"))) ?? null : undefined,
    location: fields.has("WHERE") ? cleanLocationName(venue) : undefined,
    startTime: findClockTime(when)?.time,
    cost: HASH_CASH_RE.exec(rest.join("\n"))?.[1],
    onAfter: fields.has("ON-AFTER") ? namedOnAfterVenue(valueOf(fields.get("ON-AFTER"))) : undefined,
    // The times after the first (circle up, pack off) have no field of their own.
    description: [when, ...rest].join("\n"),
    sourceUrl: PAGE_URL,
  });
}

async function fetchPage(): Promise<{ rendered: string; modified: string }> {
  const res = await safeFetch(API_URL, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)", Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  const page = Array.isArray(body)
    ? (body[0] as { modified?: unknown; content?: { rendered?: unknown } } | undefined)
    : undefined;
  if (typeof page?.content?.rendered !== "string" || typeof page.modified !== "string") {
    throw new TypeError("unexpected WordPress page payload");
  }
  return { rendered: page.content.rendered, modified: page.modified };
}

export class LarrikinsNextHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const startedAt = Date.now();
    let page: Awaited<ReturnType<typeof fetchPage>>;
    try {
      page = await fetchPage();
    } catch (err) {
      const message = `Larrikins next trail page failed: ${err instanceof Error ? err.message : String(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: API_URL, message }] } };
    }
    const fetchDurationMs = Date.now() - startedAt;
    const structureHash = generateStructureHash(page.rendered);

    let event: RawEventData | null;
    try {
      event = parseLarrikinsNextHash(page.rendered, page.modified);
    } catch (err) {
      const message = `Larrikins next trail page: ${err instanceof Error ? err.message : String(err)}`;
      return {
        events: [],
        errors: [message],
        errorDetails: { parse: [{ row: 0, error: message, rawText: htmlToNewlineText(page.rendered).slice(0, 2000) }] },
        structureHash,
      };
    }
    return applyDateWindow(
      {
        events: event ? [event] : [],
        errors: [],
        structureHash,
        diagnosticContext: { pageModified: page.modified, runDate: event?.date ?? null, fetchDurationMs },
      },
      options?.days ?? source.scrapeDays ?? 90,
    );
  }
}
