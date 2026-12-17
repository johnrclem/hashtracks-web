import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import { applyDateWindow, fetchHTMLPage, isoDate } from "../utils";

/**
 * Chiang Mai Hash House Harriers shared adapter.
 *
 * In Dec 2026 the old chiangmaihhh.com WordPress harelines started redirecting
 * to chiangmaih3.com, a PHP site with one hareline page per kennel, picked by
 * `hid`:
 *   hareline.php?hid=2 → CH3  (Monday)
 *   hareline.php?hid=1 → CSH3 (Saturday)
 *   hareline.php?hid=3 → CBH3 (monthly Sunday, women)
 * CH4 and CGH3 have no hareline page on the new site (CH4 links to a finance
 * spreadsheet), so their sources are disabled.
 *
 * Each page is a `table.mytable` with Date / Nr / Hare / CoHare columns:
 *   <tr><td>Sat 02-Jan</td><td>1846</td><td>Graven Image</td><td>No CoHare</td>
 * Dates carry no year. The page takes a `date1`/`date2` window (default: this
 * month and the next two), so the adapter sends its own window and walks the
 * rows (sorted by date) from date1's year, moving to the next year whenever
 * the month goes backwards. The printed weekday must match the computed date.
 *
 * The site is HTTP-only.
 */

/** harelineKey (Source.config) → the site's `hid` and the kennel it feeds. */
const HARELINE_PAGES: Record<string, { hid: string; kennelTag: string; defaultTime: string }> = {
  ch3: { hid: "2", kennelTag: "ch3-cm", defaultTime: "17:00" },
  csh3: { hid: "1", kennelTag: "csh3", defaultTime: "17:00" },
  cbh3: { hid: "3", kennelTag: "cbh3-cm", defaultTime: "17:00" },
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DATE_CELL_RE = /^([A-Za-z]{3})\s+(\d{1,2})-([A-Za-z]{3})$/;
const HARELINE_FORM_RE = /action=["']?hareline\.php["']?\s*>((?:\s*<input[^>]*>)+)/i;
const HID_INPUT_RE = /name=["']?hid["']?\s+value=["']?(\d+)/i;
const NO_HARE_RE = /^(?:No\s+(?:Co-?)?Hare|Hare\s+Needed|TBA|TBD|\?+|-+)$/i;

export interface ChiangMaiHarelineParse {
  events: RawEventData[];
  errors: string[];
  rowsFound: number;
}

function hareCell(text: string): string | undefined {
  const cleaned = text.replaceAll(/\s+/g, " ").trim();
  return cleaned && !NO_HARE_RE.test(cleaned) ? cleaned : undefined;
}

/**
 * Parse a chiangmaih3.com hareline page.
 *
 * `windowStart` is the `date1` the page was fetched with (YYYY-MM-DD); the
 * first row's year comes from it. `hid` must match the hareline form's
 * hidden input, so a redirect to the home page or another kennel's page
 * fails loudly instead of parsing as zero runs. Exported for unit testing.
 */
export function parseChiangMaiHareline(
  html: string,
  opts: { hid: string; kennelTag: string; sourceUrl: string; windowStart: string; defaultTime: string },
): ChiangMaiHarelineParse {
  const $ = cheerio.load(html);
  const errors: string[] = [];

  // The page nests its <form> inside a <table>, so the HTML parser detaches the
  // inputs from it; read the hareline form's hidden `hid` from the raw markup.
  const formInputs = HARELINE_FORM_RE.exec(html)?.[1] ?? "";
  const echoedHid = HID_INPUT_RE.exec(formInputs)?.[1];
  const table = $("table.mytable").first();
  const header = table.find("tr").first().find("td").map((_, td) => $(td).text().trim()).get();
  if (echoedHid !== opts.hid || header.join("|") !== "Date|Nr|Hare|CoHare") {
    errors.push(
      `ChiangMai hid=${opts.hid}: hareline table not found (page hid=${echoedHid ?? "none"}, header="${header.join("|")}")`,
    );
    return { events: [], errors, rowsFound: 0 };
  }

  let year = Number.parseInt(opts.windowStart.slice(0, 4), 10);
  let prevMonth = Number.parseInt(opts.windowStart.slice(5, 7), 10);
  const events: RawEventData[] = [];
  const rows = table.find("tr").slice(1);

  rows.each((i, tr) => {
    const cells = $(tr).find("td").map((_, td) => $(td).text()).get();
    const dateText = (cells[0] ?? "").trim();
    const m = DATE_CELL_RE.exec(dateText);
    const month = m ? MONTHS.indexOf(m[3].toLowerCase()) + 1 : 0;
    if (!m || month === 0) {
      errors.push(`ChiangMai hid=${opts.hid}: row ${i + 1} has an unreadable date "${dateText}"`);
      return;
    }
    if (month < prevMonth) year++;
    prevMonth = month;

    const date = isoDate(year, month, Number.parseInt(m[2], 10));
    const weekday = date ? new Date(`${date}T12:00:00Z`).getUTCDay() : -1;
    if (!date || WEEKDAYS[weekday] !== m[1].toLowerCase()) {
      errors.push(
        `ChiangMai hid=${opts.hid}: row ${i + 1} "${dateText}" is not a ${m[1]} in ${year}; year inference is off`,
      );
      return;
    }

    const runText = (cells[1] ?? "").trim();
    const runNumber = /^\d+$/.test(runText) ? Number.parseInt(runText, 10) : undefined;
    const hares = [hareCell(cells[2] ?? ""), hareCell(cells[3] ?? "")].filter(Boolean).join(" & ");

    // `title` stays unset so merge synthesizes "<Kennel> Trail #N" (#1058).
    events.push({
      date,
      kennelTags: [opts.kennelTag],
      runNumber,
      hares: hares || undefined,
      startTime: opts.defaultTime,
      sourceUrl: opts.sourceUrl,
    });
  });

  return { events, errors, rowsFound: rows.length };
}

/** YYYY-MM-DD of a UTC date. */
function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export class ChiangMaiHHHAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const config = (source.config ?? {}) as Record<string, unknown>;
    const harelineKey = (config.harelineKey as string) ?? "ch3";
    const pageConfig = HARELINE_PAGES[harelineKey];
    if (!pageConfig) {
      return { events: [], errors: [`ChiangMaiHHH: no hareline page for harelineKey "${harelineKey}"`] };
    }

    // Window: from the first of this month (the site's own default start)
    // through today + days. Earlier months are left alone: the source is
    // upcomingOnly and its history isn't what this scrape is for.
    const days = options?.days ?? source.scrapeDays ?? 365;
    const now = new Date();
    const windowStart = ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    // Capped below a year past windowStart: rows carry no year, so each
    // day-month may appear only once in the window.
    const yearCap = Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), 0);
    const windowEnd = ymd(new Date(Math.min(now.getTime() + days * 86_400_000, yearCap)));

    const url = new URL(source.url);
    url.searchParams.set("hid", pageConfig.hid);
    url.searchParams.set("date1", windowStart);
    url.searchParams.set("date2", windowEnd);

    const page = await fetchHTMLPage(url.toString());
    if (!page.ok) return page.result;

    const { events, errors, rowsFound } = parseChiangMaiHareline(page.html, {
      hid: pageConfig.hid,
      kennelTag: pageConfig.kennelTag,
      sourceUrl: source.url,
      windowStart,
      defaultTime: pageConfig.defaultTime,
    });
    if (events.length === 0 && errors.length === 0) {
      errors.push(`ChiangMai ${harelineKey}: zero events parsed from hareline`);
    }

    return applyDateWindow(
      {
        events,
        errors,
        structureHash: page.structureHash,
        diagnosticContext: {
          fetchMethod: "fetchHTMLPage",
          harelineKey,
          windowStart,
          windowEnd,
          rowsFound,
          eventsParsed: events.length,
          fetchDurationMs: page.fetchDurationMs,
        },
      },
      days,
    );
  }
}
