import type { CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import {
  applyDateWindow,
  decodeEntities,
  fetchHTMLPage,
  MONTHS,
  stripHtmlTags,
  validateSourceConfig,
} from "../utils";

/**
 * Shared Yii Framework hareline adapter — drives Petaling H3 (ph3.org) and
 * KL Full Moon H3 (klfullmoonhash.com). Both kennels run the same Yii-based
 * GridView template at `/index.php?r=site/hareline` with a single
 * `<table class="table ...">` containing one row per run. ph3.org replaced its
 * table with one `.timeline-item` card per run in Dec 2026 (#3970); both
 * layouts are read.
 *
 * **Pagination model:** Page 1 holds the *oldest* data (Run 1347 for PH3,
 * 2003). The recurring adapter wants *upcoming* runs, which live on the LAST
 * page. Strategy:
 *   1. Fetch the base URL to discover the max page number. Which page it opens
 *      on varies: the table layout opened on page 1, the cards on today's page.
 *   2. Fetch that last page (and the ones before it, to cover the window).
 *
 * **Config shape** (`source.config`):
 * ```ts
 * {
 *   kennelTags: ["ph3-my"],              // kennelCode — used for all events
 *   startTime: "16:00",               // default HH:MM for all runs (kennel meets)
 *   columnMap?: {                     // 0-indexed column positions; defaults below
 *     runNumber: 0,
 *     date: 1,
 *     hare: 2,
 *     location: 3,
 *     occasion: 4,
 *   },
 *   pagesFromEnd?: number,            // default 2 — how many of the last pages to fetch
 * }
 * ```
 *
 * **Historical backfill:** this adapter parses *one page* at a time. A
 * separate script (`scripts/backfill-yii-history.ts`) re-uses
 * `parseYiiHarelinePage()` to iterate every page for one-shot historical
 * ingestion, keyed by strict `date < cutoff` partitioning so it never
 * overlaps the recurring adapter's upcoming window.
 */

export interface YiiHarelineConfig {
  kennelTag: string;
  startTime?: string;
  columnMap?: {
    runNumber?: number;
    date?: number;
    hare?: number;
    location?: number;
    occasion?: number;
  };
  pagesFromEnd?: number;
}

const DEFAULT_COLUMN_MAP = {
  runNumber: 0,
  date: 1,
  hare: 2,
  location: 3,
  occasion: 4,
} as const;

/**
 * Parse a Yii hareline date cell like "04 Jan 2003", "21 Feb 2026", or
 * "04-Jan-2003" into "YYYY-MM-DD". Returns null on junk.
 */
export function parseYiiHarelineDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const m = /^(\d{1,2})[\s/-]+([A-Za-z]{3,})[\s/-]+(\d{2,4})$/.exec(trimmed);
  if (!m) return null;
  const day = Number.parseInt(m[1], 10);
  const monthName = m[2].toLowerCase();
  const month = MONTHS[monthName] ?? MONTHS[monthName.slice(0, 3)];
  if (!month) return null;
  let year = Number.parseInt(m[3], 10);
  if (year < 100) year += year < 50 ? 2000 : 1900;
  if (day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Extract the maximum `page=N` number referenced anywhere in the HTML.
 * Yii pagination always embeds the last-page link so a single fetch of
 * page 1 is enough to discover the total page count. Returns 1 if no
 * pagination links are present (single-page hareline).
 *
 * Exported for unit testing.
 */
export function extractMaxYiiPage(html: string): number {
  let max = 1;
  // Match `?page=N`, `&page=N`, and the HTML-entity-encoded `&amp;page=N`.
  // Some Yii deployments (e.g. KL Full Moon) serve pagination links with
  // encoded ampersands inside `href="..."` attributes; without the
  // `&amp;` branch the adapter silently reports maxPage=1 and misses
  // every pagination link.
  const re = /(?:[?&]|&amp;)page=(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max;
}

/**
 * Split a hareline "Occasion" cell into title vs. description.
 *
 * The Occasion column mixes two kinds of content (#2084): short event labels
 * ("Christmas Run", "CNY Run", "Silver Centum Run") that read as titles, and
 * prose / instructions ("Torchlight Run - Run Starts at 7pm!!!", "JM's Run -
 * headtorch is mandatory!", "The X Run (Guest Fee Rm80 including On-On)") that
 * belong in the description. Dumping the whole string into `title` produced
 * ugly multi-clause titles and never populated `description`.
 *
 * Heuristic:
 *   - A cell is "rich" (prose/instruction) if it contains a separator — a
 *     space-padded dash ("&nbsp;-&nbsp;", "&nbsp;–&nbsp;", "&nbsp;—&nbsp;"), an
 *     opening paren "(", or "!" — or is >= 60 chars. (Comma is deliberately NOT
 *     a separator: legit short titles routinely contain commas, e.g. "New Year,
 *     Belated Birthday Run" and place names, so splitting on it would truncate
 *     good titles.)
 *   - Not rich → the whole cell is a clean label → `{ title }`.
 *   - Rich → `{ description: <full cell>, title: <leading label if clean> }`.
 *     The leading label is the segment before the separator; it's only used as
 *     a title when it passes `isCleanLabel` (2–50 chars, no `!`/`?`, no time
 *     like `7:30`), otherwise title is left undefined and merge.ts synthesizes
 *     the "<Kennel> Trail #N" default.
 *
 * **Tri-state `description` clear signal** (`columnPresent`): the merge pipeline
 * treats `description: undefined` as "preserve existing" and `null` as "explicit
 * clear" (see `feedback_backfill_clear_field_needs_explicit_null` + fingerprint
 * tri-state). When the Occasion column is PRESENT on the row but yields no rich
 * description (a clean label or a blank cell), we must emit `null` — otherwise a
 * source edit from `"Torchlight Run - Run Starts at 7pm!!!"` to `"Torchlight
 * Run"` (or a cleared cell) would update the title but leave the stale
 * instruction text on the canonical Event forever. `undefined` is reserved for
 * the genuinely-absent-column case (a row/columnMap with no Occasion at all).
 *
 * Exported for unit testing.
 */
const RICH_OCCASION_SEPARATOR = /\s[-–—]\s|\(|!/;
/** Sentence/instruction punctuation that disqualifies a string as a title. */
const LABEL_REJECT_PUNCT = /[!?]/;
/** A time like "7:30" — an instruction, not a title. */
const LABEL_REJECT_TIME = /\d{1,2}:\d{2}/;

function isCleanLabel(s: string): boolean {
  return (
    s.length >= 2 &&
    s.length <= 50 &&
    !LABEL_REJECT_PUNCT.test(s) &&
    !LABEL_REJECT_TIME.test(s)
  );
}

export function splitOccasion(
  raw: string | undefined,
  columnPresent = true,
): { title?: string; description?: string | null } {
  // No rich description from this cell → explicit-clear (null) when the column
  // is present, preserve (undefined) only when the column is genuinely absent.
  const emptyDescription = columnPresent ? null : undefined;
  const occ = raw?.trim();
  if (!occ) return { title: undefined, description: emptyDescription };

  const sep = RICH_OCCASION_SEPARATOR.exec(occ);
  const isRich = sep !== null || occ.length >= 60;
  if (!isRich) return { title: occ, description: emptyDescription };

  const label = (sep ? occ.slice(0, sep.index) : occ).trim();
  return { title: isCleanLabel(label) ? label : undefined, description: occ };
}

/**
 * Recover the true total page count from Yii's "Showing X-Y of TOTAL items"
 * summary. Yii's LinkPager only renders a windowed set of page links, so on a
 * long hareline the visible `?page=N` links can stop one short of the real last
 * page — PH3's page-1 links top out at 89 even though there are 90 pages, so
 * runs 2498-2500 (page 90) were never fetched (#2085). Per-page = the size of a
 * full page (Y - X + 1); pages = ceil(TOTAL / perPage). Returns null when the
 * summary is absent or unparseable, so the caller falls back to the link scan.
 *
 * Exported for unit testing.
 */
export function extractTotalPagesFromSummary(html: string): number | null {
  // Strip tags via the shared cheerio-based helper (not a regex) so the match
  // is independent of the <b>…</b> markup Yii wraps the numbers in
  // ("Showing <b>1-13</b> of <b>1,160</b> items").
  const text = stripHtmlTags(html);
  const m = /Showing\s+([\d,]+)\s*[-–]\s*([\d,]+)\s+of\s+([\d,]+)\s+items/i.exec(text);
  if (!m) return null;
  const toNum = (s: string) => Number.parseInt(s.replaceAll(",", ""), 10);
  const from = toNum(m[1]);
  const to = toNum(m[2]);
  const total = toNum(m[3]);
  // Self-enforce the page-1 contract: per-page is only inferable from a FULL
  // page, and the only page guaranteed full is the first (`from === 1`). On a
  // partial last page `to - from + 1` would be the remainder, badly inflating
  // the page count — so bail to null and let the caller fall back to the link
  // scan instead.
  if (from !== 1) return null;
  const perPage = to - from + 1;
  if (!Number.isFinite(perPage) || perPage <= 0 || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  return Math.ceil(total / perPage);
}

/** The last page in the card layout's "Showing 13 of 1188 runs — Page 91 of 92" summary (#3970). */
function extractLastPageFromCardSummary(html: string): number | null {
  const m = /\bPage\s+\d+\s+of\s+(\d+)/i.exec(stripHtmlTags(html));
  return m ? Number.parseInt(m[1], 10) : null;
}

/**
 * Discover the true last page of a Yii hareline from its landing page, taking
 * the larger of the visible `?page=N` links and the pager summary (the links
 * alone can under-count — see `extractTotalPagesFromSummary`).
 *
 * Exported for unit testing + the historical backfill script.
 */
export function discoverMaxYiiPage(landingHtml: string): number {
  const fromLinks = extractMaxYiiPage(landingHtml);
  const fromSummary = extractTotalPagesFromSummary(landingHtml) ?? 0;
  const fromCards = extractLastPageFromCardSummary(landingHtml) ?? 0;
  return Math.max(fromLinks, fromSummary, fromCards);
}

/**
 * Parse a single Yii hareline table row into a RawEventData. Returns null
 * when the row is a header row, an empty placeholder, or missing the
 * required run-number + date fields.
 *
 * Exported for unit testing.
 */
export function parseYiiHarelineRow(
  cells: string[],
  config: YiiHarelineConfig,
  sourceUrl: string,
): RawEventData | null {
  const cols = { ...DEFAULT_COLUMN_MAP, ...(config.columnMap ?? {}) };

  const runNumCell = cells[cols.runNumber]?.trim();
  const dateCell = cells[cols.date]?.trim();
  if (!runNumCell || !dateCell) return null;

  // Filter placeholder rows where the run number is "0" or "-"
  const runDigits = runNumCell.replace(/\D/g, "");
  if (!runDigits || runDigits === "0") return null;
  const runNumber = Number.parseInt(runDigits, 10);

  const date = parseYiiHarelineDate(dateCell);
  if (!date) return null;

  const rawHare = cells[cols.hare]?.trim() || "";
  // Drop "-hare required-" / "TBA" style placeholders
  const hares = /^-?\s*hare\s*required\s*-?$|^tba?$|^tbc$|^-+$/i.test(rawHare)
    ? undefined
    : rawHare || undefined;

  const location = cells[cols.location]?.trim() || undefined;
  // `columnPresent` distinguishes a blank Occasion cell (clear stale description)
  // from a row that has no Occasion column at all (preserve) — see splitOccasion.
  const occasionPresent = cols.occasion < cells.length;
  const occasion = cells[cols.occasion]?.trim() || undefined;
  const { title, description } = splitOccasion(occasion, occasionPresent);

  return {
    date,
    kennelTags: [config.kennelTag],
    runNumber,
    hares,
    location,
    title,
    description,
    startTime: config.startTime,
    sourceUrl,
  };
}

/** A run card's fields, in `DEFAULT_COLUMN_MAP` order. A row the card leaves out is blank. */
function yiiCardCells($: CheerioAPI, card: AnyNode): string[] {
  const text = (selector: string) => $(card).find(selector).first().text();
  const occasion = $(card)
    .find(".tl-row")
    .filter((_i, row) => /^occasion:?$/i.test($(row).find(".tl-label").text().trim()))
    .first()
    .find("span:not(.tl-label)")
    .text();
  return [
    text(".tl-run-no"),
    text(".tl-date-wrap > div"),
    text(".tl-hare-name"),
    text(".tl-venue"),
    occasion,
  ].map((cell) => cell.replace(/\s+/g, " ").trim());
}

/**
 * Parse the events out of a single Yii hareline page HTML blob: the run cards
 * when the page has any, else the rows of its first `<table>` (the GridView).
 *
 * Exported for unit testing + the historical backfill script.
 */
export function parseYiiHarelinePage(
  $: CheerioAPI,
  config: YiiHarelineConfig,
  sourceUrl: string,
): RawEventData[] {
  const events: RawEventData[] = [];
  const cards = $(".timeline-item").toArray();
  if (cards.length > 0) {
    // `columnMap` describes table columns; card fields are found by class.
    const cardConfig = { ...config, columnMap: undefined };
    for (const card of cards) {
      const event = parseYiiHarelineRow(yiiCardCells($, card), cardConfig, sourceUrl);
      if (event) events.push(event);
    }
    return events;
  }

  const table = $("table").first();
  if (!table.length) return events;

  table.find("tr").each((_i, el) => {
    if ($(el).find("th").length > 0) return; // skip header row
    const tds = $(el).find("td").toArray();
    if (tds.length === 0) return;
    const cells = tds.map((td) => decodeEntities($(td).text()).trim());
    const event = parseYiiHarelineRow(cells, config, sourceUrl);
    if (event) events.push(event);
  });

  return events;
}

/**
 * Dedupe parsed events by `(runNumber, date)` — runs are unique on that pair
 * per the Yii schema. Adjacent page tails can overlap if the kennel adds a row
 * between the page-1 discovery fetch and a later page fetch. Shared by the
 * recurring adapter and the historical backfill so both dedupe identically.
 *
 * Exported for unit testing + the historical backfill script.
 */
export function dedupeYiiEvents(events: RawEventData[]): RawEventData[] {
  const seen = new Set<string>();
  const deduped: RawEventData[] = [];
  for (const e of events) {
    const key = `${e.runNumber ?? ""}|${e.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(e);
  }
  return deduped;
}

/**
 * Build the paginated hareline URL for a given base URL + page number.
 * The base URL is expected to be the canonical hareline page
 * (e.g. `https://ph3.org/index.php?r=site/hareline`); we append `&page=N`,
 * also for page 1: the base URL can open on a later page (#3970).
 */
export function buildYiiPageUrl(baseUrl: string, page: number): string {
  const sep = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${sep}page=${page}`;
}

export class YiiHarelineAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const config = validateSourceConfig<YiiHarelineConfig>(
      source.config,
      "YiiHarelineAdapter",
      { kennelTag: "string" },
    );
    const baseUrl = source.url;
    if (!baseUrl) {
      return {
        events: [],
        errors: ["YiiHarelineAdapter: source.url is required"],
      };
    }

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    // Phase 1: fetch the landing page to discover the max page.
    const landing = await fetchHTMLPage(baseUrl);
    if (!landing.ok) return landing.result;

    const maxPage = discoverMaxYiiPage(landing.html);
    // Scale pages-to-fetch with the configured window. Yii GridView
    // pages default to 13 rows; weekly kennels produce ~1 run/week
    // so 180 days ≈ 26 runs ≈ 2 pages and 365 days ≈ 52 runs ≈ 4 pages.
    // Use a ×1.5 safety multiplier so biweekly/monthly kennels and
    // mid-scrape additions still land inside the window. Config override
    // lets a source explicitly widen this if needed.
    const days = options?.days ?? source.scrapeDays ?? 180;
    const autoPagesFromEnd = Math.max(2, Math.ceil((days / 7) * 1.5 / 13));
    const pagesFromEnd = config.pagesFromEnd ?? autoPagesFromEnd;
    const pagesToFetch = new Set<number>();
    for (let i = 0; i < pagesFromEnd && maxPage - i >= 1; i++) {
      pagesToFetch.add(maxPage - i);
    }

    const allEvents: RawEventData[] = [];
    const pagesFetched: number[] = [];

    for (const pageNum of [...pagesToFetch].sort((a, b) => a - b)) {
      // The landing page is only known to be this page when it's the only one.
      let $: CheerioAPI;
      if (maxPage === 1) {
        $ = landing.$;
      } else {
        const pageResult = await fetchHTMLPage(buildYiiPageUrl(baseUrl, pageNum));
        if (!pageResult.ok) {
          errors.push(`Yii hareline page ${pageNum} fetch failed`);
          errorDetails.fetch = [
            ...(errorDetails.fetch ?? []),
            ...(pageResult.result.errorDetails?.fetch ?? []),
          ];
          continue;
        }
        $ = pageResult.$;
      }
      const pageEvents = parseYiiHarelinePage($, config, baseUrl);
      // Every page lists runs, so none means the layout changed (#3970).
      if (pageEvents.length === 0) {
        const message = `Yii hareline page ${pageNum} has no readable runs: the page layout may have changed`;
        errors.push(message);
        (errorDetails.parse ??= []).push({ row: pageNum, section: "hareline", error: message });
      }
      allEvents.push(...pageEvents);
      pagesFetched.push(pageNum);
    }

    const deduped = dedupeYiiEvents(allEvents);

    return applyDateWindow(
      {
        events: deduped,
        errors,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        structureHash: landing.structureHash,
        diagnosticContext: {
          fetchMethod: "yii-hareline",
          maxPage,
          pagesFetched,
          totalRowsParsed: allEvents.length,
          uniqueEvents: deduped.length,
          fetchDurationMs: landing.fetchDurationMs,
        },
      },
      days,
    );
  }
}
