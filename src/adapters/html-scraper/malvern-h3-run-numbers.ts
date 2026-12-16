import * as cheerio from "cheerio";
import type { RawEventData } from "../types";
import { safeFetch } from "../safe-fetch";
import { chronoParseDate } from "../utils";

/**
 * Malvern H3 run numbers (#3002).
 *
 * The kennel's hash-cal.ics has none. Its runs log lists a year of runs, each row
 * with the number, the date and the same page link the feed uses:
 *
 *   <td><a href="/hashes/4795/"><span class="badge badge-number">2102</span></a></td>
 *   <td class="hash-date"><a href="/hashes/4795/">22 Dec 2026</a></td>
 *
 * One list per year in the feed, not one page per run: the site dropped our
 * connections after a burst of requests (Dec 2026). The id in the link is not the
 * run number, and the ids are not in date order.
 */

const RUNS_LOG = "https://www.malvernhash.co.uk/hashes/";

/** `/hashes/4795/` from a run's link, absolute or relative; undefined for any other link. */
function runPath(url: string | undefined): string | undefined {
  if (!url || !URL.canParse(url, RUNS_LOG)) return undefined;
  const { hostname, pathname } = new URL(url, RUNS_LOG);
  const onSite = hostname === "malvernhash.co.uk" || hostname === "www.malvernhash.co.uk";
  return onSite && /^\/hashes\/\d+\/$/.test(pathname) ? pathname : undefined;
}

const runKey = (path: string, date: string) => `${path} ${date}`;

/** Run numbers on one year's list, keyed on the run's link and date. */
export function parseMalvernH3RunsLog(html: string): Map<string, number> {
  const $ = cheerio.load(html);
  const numbers = new Map<string, number>();
  $("tr").each((_i, row) => {
    const $date = $(row).find("td.hash-date a").first();
    const path = runPath($date.attr("href"));
    const date = chronoParseDate($date.text().trim(), "en-GB");
    const number = /^#?(\d+)$/.exec($(row).find(".badge-number").first().text().trim());
    if (path && date && number) numbers.set(runKey(path, date), Number(number[1]));
  });
  return numbers;
}

/**
 * Set `runNumber` in place on each event the runs log numbers. A run it doesn't
 * list under the same link and date stays unnumbered, and merge keeps any number
 * already stored. `failures` holds the year lists that could not be read.
 */
export async function addMalvernH3RunNumbers(
  events: RawEventData[],
): Promise<{ enriched: number; failures: { url: string; message: string }[] }> {
  const targets = events.filter((e) => e.runNumber == null && runPath(e.sourceUrl));
  const failures: { url: string; message: string }[] = [];
  let enriched = 0;
  for (const year of new Set(targets.map((e) => e.date.slice(0, 4)))) {
    const url = `${RUNS_LOG}?year=${year}`;
    try {
      const response = await safeFetch(url, { headers: { "User-Agent": "HashTracks-Scraper" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const numbers = parseMalvernH3RunsLog(await response.text());
      if (numbers.size === 0) throw new Error("no numbered runs on the page");
      for (const event of targets) {
        const number = numbers.get(runKey(runPath(event.sourceUrl) ?? "", event.date));
        if (number === undefined) continue;
        event.runNumber = number;
        enriched++;
      }
    } catch (err) {
      failures.push({ url, message: err instanceof Error ? err.message : String(err) });
    }
  }
  return { enriched, failures };
}
