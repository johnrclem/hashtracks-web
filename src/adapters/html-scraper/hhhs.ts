/**
 * HHHS (Hash House Harriers Singapore — "Father Hash") HTML Scraper
 *
 * Scrapes https://www.hhhs.org.sg/hareline for upcoming Monday runs.
 * The site is Wix-hosted with a cross-origin "Table Master" iframe holding
 * the hareline. The widget loads its data as CSV from its own JSON endpoint,
 * so we read that directly (`fetchWixTableMasterCsv`). Until Nov 2026 we
 * headless-rendered the Wix page and pulled the iframe's table: 37–45 s per
 * render against a 45 s client timeout, and ~41 timeout alerts in 90 days.
 *
 * Table columns: Run#, Date, Hares, Location, Notes (the CSV's run-number
 * header is blank).
 * Date format: "04-Jan-27" since Dec 2026, "29 December 2025" before (#4320).
 *
 * The homepage's "NEXT RUN" block adds the street address, map link and on-on of the coming
 * Monday's run (#4321). It covers one run, so it only fills in a row the hareline lists.
 *
 * Single kennel: HHHS (Singapore, founded 1962 — the 2nd hash kennel in the world).
 * Paired with a lower-trust STATIC_SCHEDULE fallback so a Wix outage does not
 * black out coverage for a founder kennel.
 *
 * Title policy: the Notes column carries the run name (no dedicated column
 * exists), but it mixes real run names ("The King's Birthday Run", "Memorial
 * Run") with logistics-only blurbs ("Pizza on site", "Indian Delights on
 * site"). We promote Notes to `title` ONLY when a `" - "`-delimited segment
 * reads like a run name (contains the whole word "Run"/"Hash"); otherwise the
 * title is synthesized as `"HHHS Trail #<runNumber>"` (or `"HHHS Run"` if the
 * run number is missing). This keeps logistics blurbs out of card titles while
 * surfacing the real run name (#2212). The full Notes text is always preserved
 * in `description`.
 */
import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import { stripPlaceholder, buildDateWindow, fetchHTMLPage, stripZeroWidth } from "../utils";
import { namedOnAfterVenue } from "../on-after-text";
import { fetchWixTableMasterCsv, parseDayMonthYearDate } from "./wix-table-master";

const KENNEL_CODE = "hhhs";
const DISPLAY_NAME = "HHHS";
const DEFAULT_START_TIME = "18:00";
/**
 * Wix component id of the hareline's Table Master widget (the page also hosts
 * a Wix Chat widget). Confirmed in the SSR HTML of
 * https://www.hhhs.org.sg/hareline (`<div id="comp-jxzijgcm">`).
 */
const TABLE_MASTER_COMP_ID = "comp-jxzijgcm";

// ---------------------------------------------------------------------------
// Date parsing
// ---------------------------------------------------------------------------

const HHHS_DATE_RE = /^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4}|\d{2})$/;

/**
 * Strict "D MMMM YYYY" / "DD-Mon-YY" parse → `YYYY-MM-DD` or `null`. Delegates to the
 * shared `parseDayMonthYearDate` helper with an HHHS-specific regex.
 */
export function parseHHHSDate(text: string): string | null {
  return parseDayMonthYearDate(text, HHHS_DATE_RE);
}

// ---------------------------------------------------------------------------
// Column mapping
// ---------------------------------------------------------------------------

/**
 * Normalize a header label by lowercasing and stripping `#`/whitespace so
 * "Run#", "Run #", and "RUN  #" all collapse to "run".
 */
function normalizeHeader(raw: string): string {
  return raw.toLowerCase().replace(/[#\s]+/g, "");
}

export function buildColumnMap(headers: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < headers.length; i++) {
    const normalized = normalizeHeader(headers[i]);
    // The CSV leaves the run-number header blank (the widget shows "Run#").
    if (normalized === "run" || normalized === "runnumber" || (i === 0 && normalized === "")) {
      map.set("runNumber", i);
    }
    else if (normalized === "date") map.set("date", i);
    else if (normalized === "hares" || normalized === "hare") map.set("hares", i);
    else if (normalized === "location" || normalized === "venue") map.set("location", i);
    else if (normalized === "notes" || normalized === "note" || normalized === "theme") {
      map.set("notes", i);
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Row parsing
// ---------------------------------------------------------------------------

export interface ParsedHHHSRun {
  date: string;
  runNumber?: number;
  hares?: string;
  location?: string;
  notes?: string;
}

function getCell(
  cells: string[],
  columnMap: Map<string, number>,
  name: string,
): string | undefined {
  const idx = columnMap.get(name);
  if (idx === undefined) return undefined;
  return stripPlaceholder(cells[idx]?.trim());
}

export function parseHHHSRow(
  cells: string[],
  columnMap: Map<string, number>,
): ParsedHHHSRun | null {
  const rawDate = getCell(cells, columnMap, "date");
  if (!rawDate) return null;

  const date = parseHHHSDate(rawDate);
  if (!date) return null;

  const runNumText = getCell(cells, columnMap, "runNumber");
  const parsedRun = runNumText ? Number.parseInt(runNumText, 10) : Number.NaN;
  const runNumber = Number.isFinite(parsedRun) ? parsedRun : undefined;

  return {
    date,
    runNumber,
    hares: getCell(cells, columnMap, "hares"),
    location: getCell(cells, columnMap, "location"),
    notes: getCell(cells, columnMap, "notes"),
  };
}

// ---------------------------------------------------------------------------
// Event building
// ---------------------------------------------------------------------------

/**
 * A Notes cell reads like a run name when one of its `" - "`-delimited segments
 * contains the whole word "Run" or "Hash". Returns that segment (trimming any
 * trailing logistics, e.g. "AGM and Gisbert Memorial Run - T-Shirts" →
 * "AGM and Gisbert Memorial Run"), or undefined for logistics-only notes
 * ("Pizza on site", "Indian Delights on site"). See file-header title policy.
 */
const RUN_NAME_RE = /\b(?:run|hash)\b/i;
/** An idea for a run nobody has named yet ("Suggestion: Raffles' Landing Run"), not its name. */
const SUGGESTION_RE = /^suggestion\b/i;
export function extractRunName(notes?: string): string | undefined {
  if (!notes) return undefined;
  const segment = notes
    .split(" - ")
    .map((s) => s.trim())
    .find((s) => RUN_NAME_RE.test(s) && !SUGGESTION_RE.test(s));
  return segment || undefined;
}

/**
 * Title: the run name from Notes when present (see file-header title policy),
 * else a synthesized `"HHHS Trail #<runNumber>"`. The explicit `DISPLAY_NAME`
 * prefix side-steps `friendlyKennelName()` expanding HHHS to
 * `"Hash House Harriers Singapore H3 Trail #N"` when there is no run name.
 */
export function buildTitle(parsed: ParsedHHHSRun): string {
  const runName = extractRunName(parsed.notes);
  if (runName) return runName;
  // Number.isFinite (not truthiness) so a hypothetical runNumber: 0 still
  // renders as `"HHHS Trail #0"` — matches the contract in parseHHHSRow.
  return Number.isFinite(parsed.runNumber)
    ? `${DISPLAY_NAME} Trail #${parsed.runNumber}`
    : `${DISPLAY_NAME} Run`;
}

function buildRawEvent(parsed: ParsedHHHSRun, sourceUrl: string): RawEventData {
  return {
    date: parsed.date,
    kennelTags: [KENNEL_CODE],
    runNumber: parsed.runNumber,
    title: buildTitle(parsed),
    hares: parsed.hares,
    location: parsed.location,
    startTime: DEFAULT_START_TIME,
    description: parsed.notes,
    sourceUrl,
  };
}

// ---------------------------------------------------------------------------
// Homepage "NEXT RUN" block
// ---------------------------------------------------------------------------

export interface HHHSNextRun {
  runNumber: number;
  date: string;
  details: Pick<RawEventData, "location" | "locationUrl" | "onAfter">;
}

/** A full street address, which every venue line on the homepage has ended in. */
const SG_ADDRESS_RE = /^\S.*\bSingapore \d{6}$/i;
const GOOGLE_MAPS_RE = /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.|maps\.)?google\.com(?:\.sg)?\/maps)\b/;
const TO_BE_ADVISED_RE = /\bto be (?:advised|confirmed)\b/i;

/**
 * Read the homepage's "NEXT RUN" block: one paragraph per line, "Run #3336: Memorial Run",
 * "Date : 4 January 2027", "Hares : …", the address without a label, "Map: MAP" (a link), "OnOn: TBC".
 */
export function parseHHHSNextRun($: CheerioAPI): HHHSNextRun | null {
  const paragraphs = $("p").toArray().map((el) => ({
    text: stripZeroWidth($(el).text()).replaceAll(/\s+/g, " ").trim(),
    href: $(el).find("a").attr("href"),
  })).filter((p) => p.text);
  const start = paragraphs.findIndex((p) => /^next run$/i.test(p.text));
  if (start < 0) return null;
  const block = paragraphs.slice(start + 1, start + 10);
  const valueOf = (label: RegExp) => block.find((p) => label.test(p.text))?.text.replace(label, "").trim();

  const runNumber = Number.parseInt(valueOf(/^run\s*#\s*/i) ?? "", 10);
  const date = parseHHHSDate(valueOf(/^date\s*:/i) ?? "");
  if (!Number.isFinite(runNumber) || !date) return null;

  const location = block.map((p) => p.text.replace(/^(?:location|venue|address)\s*:\s*/i, "")).find((line) => SG_ADDRESS_RE.test(line));
  const mapUrl = block.find((p) => /^map\s*:/i.test(p.text))?.href;
  const onOn = valueOf(/^on[ -]?on\s*:/i);
  return {
    runNumber,
    date,
    details: {
      ...(location ? { location } : {}),
      ...(location && mapUrl && GOOGLE_MAPS_RE.test(mapUrl) ? { locationUrl: mapUrl } : {}),
      ...(onOn === undefined ? {} : { onAfter: TO_BE_ADVISED_RE.test(onOn) ? null : namedOnAfterVenue(onOn) }),
    },
  };
}

/**
 * What the homepage says about a run. While it can't be read, or has moved on to a later run, the
 * coming run goes out without a venue: merge then keeps the address and pin it has, which the
 * hareline's shorter text would replace.
 */
function nextRunDetails(run: ParsedHHHSRun, comingDate: string | undefined, nextRun: HHHSNextRun | null) {
  if (nextRun && nextRun.date === run.date && nextRun.runNumber === run.runNumber) return nextRun.details;
  const isUnread = !nextRun || nextRun.date > run.date;
  return isUnread && run.date === comingDate ? { location: undefined } : {};
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

function parseFailure(message: string): ScrapeResult {
  return { events: [], errors: [message], errorDetails: { parse: [{ row: 0, error: message }] } };
}

export class HHHSAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const sourceUrl = source.url;
    const { minDate, maxDate } = buildDateWindow(options?.days ?? 365);

    const fetchStart = Date.now();
    const [csv, homepage] = await Promise.all([
      fetchWixTableMasterCsv(sourceUrl, TABLE_MASTER_COMP_ID),
      fetchHTMLPage(new URL("/", sourceUrl).href),
    ]);
    const nextRun = homepage.ok ? parseHHHSNextRun(homepage.$) : null;
    const fetchDurationMs = Date.now() - fetchStart;
    if (!csv.ok) {
      const message = `HHHS Table Master fetch failed: ${csv.error}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: sourceUrl, message }] } };
    }

    const [headers = [], ...rows] = csv.rows;
    const columnMap = buildColumnMap(headers);
    // A header drift (no Date column) or an empty sheet must not read as "no
    // runs": reconcile would cancel the whole hareline.
    if (!columnMap.has("date") || rows.length === 0) {
      return parseFailure(`HHHS Table Master CSV has no Date column or no rows (headers: ${headers.join("|")})`);
    }

    const parsedRows = rows.map((cells) => parseHHHSRow(cells, columnMap)).filter((row) => row !== null);
    // The date format changed once without a word (#4320), and 0 runs looked like a healthy scrape.
    if (parsedRows.length === 0) {
      return parseFailure(`HHHS Table Master CSV: none of ${rows.length} rows has a readable date`);
    }

    const today = new Date().toISOString().slice(0, 10);
    const comingDate = parsedRows.map((row) => row.date).filter((date) => date >= today).sort((a, b) => a.localeCompare(b)).at(0);
    const events: RawEventData[] = [];
    for (const parsed of parsedRows) {
      const eventDate = new Date(parsed.date + "T12:00:00Z");
      if (eventDate < minDate || eventDate > maxDate) continue;

      events.push({ ...buildRawEvent(parsed, sourceUrl), ...nextRunDetails(parsed, comingDate, nextRun) });
    }

    return {
      events,
      errors: [],
      diagnosticContext: {
        fetchMethod: "table-master-csv",
        rowsFetched: rows.length,
        nextRunOnHomepage: nextRun?.runNumber ?? null,
        totalEvents: events.length,
        fetchDurationMs,
        adapter: "HHHSAdapter",
        displayName: DISPLAY_NAME,
      },
    };
  }
}
