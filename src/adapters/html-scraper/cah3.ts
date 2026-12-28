import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { fetchWordPressRunPosts } from "../wordpress-api";
import { inferUpcomingDate } from "../year-inference";
import { findClockTime } from "../clock-time";
import {
  applyDateWindow,
  chronoParseDate,
  decodeEntities,
  fetchHTMLPage,
  isVenueUndecided,
  MONTHS,
  normalizeHaresField,
  parse12HourTime,
  parsePublishDate,
  stripHtmlTags,
} from "../utils";


/**
 * Cha-Am Hash House Harriers (CAH3) adapter.
 *
 * Three pages of cah3.net, a self-hosted WordPress site:
 * - /hareline/ (#4187): a table of the upcoming runs, `Run | Date | Hares`,
 *   with day and month but no year. This is the list of upcoming runs, so an
 *   empty or unreadable table is an error.
 * - /runs-news/: a "Next Run / Event" block with the next run's name, full
 *   date, start time and venue. Best effort: it only adds detail to a run.
 * - the "Run NNN" blog posts. Since mid-2026 most carry no date (#2668), so
 *   they add little; also best effort.
 *
 * Post titles follow patterns like:
 *   "Run 534: Songkran Outstation APR 10 & 11"
 *   "Run 533 Saturday 8th March 2025"
 *   "Run 532 Saturday February 8 2025"
 *
 * The body typically contains labeled fields:
 *   Hare: <name>
 *   Location: <place>
 *   Time: <time>
 *
 * Runs every other Saturday afternoon around Hua Hin.
 */

const KENNEL_TAG = "cah3";
const DEFAULT_START_TIME = "16:00"; // typical Saturday afternoon hash
const TITLE_RUN_RE = /Run\s*#?\s*(\d+)/i;

/**
 * Parse a CAH3 post title for date and run number.
 * Exported for unit testing.
 */
export function parseCah3Title(title: string, publishDateIso: string): {
  runNumber?: number;
  date?: string;
  title?: string;
} {
  const decoded = decodeEntities(title);

  const runMatch = TITLE_RUN_RE.exec(decoded);
  const runNumber = runMatch ? Number.parseInt(runMatch[1], 10) : undefined;

  // Strip "Run NNN:" prefix to get the descriptive part
  const stripped = decoded.replace(/^Run\s*#?\s*\d+\s*[:\-–]?\s*/i, "").trim();

  // Parse date from the remaining title text using the publish date as reference
  const refDate = parsePublishDate(publishDateIso);
  const date = chronoParseDate(stripped, "en-GB", refDate, { forwardDate: true })
    ?? chronoParseDate(decoded, "en-GB", refDate, { forwardDate: true });

  return {
    runNumber,
    date: date ?? undefined,
    title: stripped || undefined,
  };
}

/**
 * Extract labeled fields from a CAH3 post body.
 * Exported for unit testing.
 */
export function parseCah3Body(bodyHtml: string): {
  hares?: string;
  location?: string;
  startTime?: string;
  date?: string;
} {
  const text = decodeEntities(stripHtmlTags(bodyHtml, "\n"));
  const labels = "(?:Hares?|Location|Time|Date|Start|Run\\s*Site|On\\s*After|Meeting\\s*Point)";
  const stop = `(?=\\n|${labels}\\s*:|$)`;

  const grab = (label: string): string | undefined => {
    const re = new RegExp(`${label}\\s*:\\s*(.+?)${stop}`, "i");
    const m = re.exec(text);
    if (!m) return undefined;
    const value = m[1].trim().replace(/\s+/g, " ");
    return value || undefined;
  };

  const hares = grab("Hares?");
  const location = grab("Location") ?? grab("Run\\s*Site") ?? grab("Meeting\\s*Point");
  const timeRaw = grab("Time") ?? grab("Start");
  let startTime: string | undefined;
  if (timeRaw) {
    const normalized = timeRaw.replace(/a\.m\./gi, "am").replace(/p\.m\./gi, "pm");
    const parsed = parse12HourTime(normalized);
    if (parsed) startTime = parsed;
    else if (/^\d{1,2}:\d{2}$/.test(normalized.trim())) startTime = normalized.trim();
  }

  const dateRaw = grab("Date");
  const date = dateRaw ? chronoParseDate(dateRaw, "en-GB") ?? undefined : undefined;

  return { hares, location, startTime, date };
}

/** A minimal WordPress post shape for parsePost. */
export interface Cah3PostInput {
  title: string;
  content: string;
  url: string;
  date: string;
}

/** Result of parsing a CAH3 post. */
export type ParseCah3PostResult =
  | { ok: true; event: RawEventData }
  | { ok: false; reason: "not-run-post" | "no-date"; title: string };

/**
 * Parse a single CAH3 WordPress post into RawEventData.
 *
 * CAH3 posts often don't have a date in the title (e.g. "Run 533: Saurkrap's
 * Cat Sanctuary Run") or body. When no date can be parsed from title or body,
 * the post is skipped (returns `no-date`) rather than using the WordPress
 * publish date, which is the announcement date and may be several days
 * before the actual Saturday run.
 *
 * Exported for unit testing.
 */
export function parseCah3Post(post: Cah3PostInput): ParseCah3PostResult {
  const rawTitle = post.title;
  if (!TITLE_RUN_RE.test(rawTitle)) {
    return { ok: false, reason: "not-run-post", title: rawTitle };
  }

  const titleFields = parseCah3Title(rawTitle, post.date);
  const body = parseCah3Body(post.content);

  // Try title date, then body date. Do NOT fall back to the WordPress
  // publish date — it's the announcement date and may be several days
  // before the actual Saturday run, which would emit events on the
  // wrong day and break calendar accuracy + fingerprint dedup.
  const date = body.date ?? titleFields.date;
  if (!date) return { ok: false, reason: "no-date", title: rawTitle };

  // Try to extract a Google Maps link from the body as locationUrl
  const mapsMatch = /href=["']?(https?:\/\/(?:maps\.app\.goo\.gl|(?:www\.)?google\.com\/maps)[^"'\s>]+)/i.exec(post.content);
  const locationUrl = mapsMatch?.[1];

  return {
    ok: true,
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber: titleFields.runNumber,
      title: titleFields.title,
      hares: normalizeHaresField(body.hares),
      location: body.location,
      locationUrl,
      startTime: body.startTime ?? DEFAULT_START_TIME,
      sourceUrl: post.url,
    },
  };
}

const SATURDAY = 6;
const WEEKDAY_ABBREVS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** "2 Jan", "30 Sep (Thu)". */
const HARELINE_DATE_RE = /^(\d{1,2}) ([A-Za-z]{3,9})\b(?: ?\(([A-Za-z]{3}))?/;
const OPEN_CELL_RE = /^(?:tb[acd]|to be (?:announced|confirmed|decided)|\?+|-+)?$/i;
const CLOCK_24H_RE = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/;
const MAPS_HREF_RE = /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps)/i;

const cellText = (text: string): string => decodeEntities(text).replaceAll(/\s+/g, " ").trim();

/** One row of the /hareline/ table. */
export interface Cah3HarelineRow {
  runNumber?: number;
  date: string;
  /** The third cell as written; null when it is empty or "TBC". */
  cell: string | null;
  /** The row's own Facebook event, when the run number links to one. */
  facebookUrl?: string;
}

export interface Cah3Hareline {
  /** False when the page has no `Run | Date | …` table. */
  tableFound: boolean;
  rows: Cah3HarelineRow[];
  /** Rows whose date could not be placed (unreadable, or the weekday disagrees). */
  undatedRows: string[];
}

/**
 * Read the /hareline/ table. Its dates have no year, and the club runs on
 * Saturdays, so a date is accepted only in the year the upcoming window gives
 * it AND where it falls on a Saturday (or on the weekday the cell states,
 * "30 Sep (Thu)"). A row left over from last season fails that test and is
 * dropped, never filed a year ahead.
 * Exported for unit testing.
 */
export function parseCah3Hareline($: CheerioAPI, now: Date = new Date()): Cah3Hareline {
  const table = $("table")
    .filter((_, el) => {
      const heads = $(el).find("thead th, tr:first-child th").map((_i, th) => cellText($(th).text()).toLowerCase()).get();
      return heads[0] === "run" && heads[1] === "date";
    })
    .first();
  const result: Cah3Hareline = { tableFound: table.length > 0, rows: [], undatedRows: [] };

  table.find("tbody tr").each((_, tr) => {
    const cells = $(tr).find("td");
    if (cells.length < 2) return;
    const runText = cellText(cells.eq(0).text());
    const dateText = cellText(cells.eq(1).text());
    const m = HARELINE_DATE_RE.exec(dateText);
    const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
    const statedWeekday = m?.[3] ? WEEKDAY_ABBREVS.indexOf(m[3].toLowerCase()) : SATURDAY;
    const date = m && month && statedWeekday >= 0
      ? inferUpcomingDate(Number.parseInt(m[1], 10), month, statedWeekday, now)
      : null;
    if (!date) {
      result.undatedRows.push(`${runText} ${dateText}`.trim().slice(0, 80));
      return;
    }
    const runMatch = /^#? ?(\d+)$/.exec(runText);
    const third = cellText(cells.eq(2).text());
    const href = cells.eq(0).find("a[href]").attr("href");
    result.rows.push({
      runNumber: runMatch ? Number.parseInt(runMatch[1], 10) : undefined,
      date,
      cell: OPEN_CELL_RE.test(third) ? null : third,
      facebookUrl: href && /^https:\/\/(?:www\.)?facebook\.com\/events\/\d+/.test(href) ? href : undefined,
    });
  });
  return result;
}

/** The "Next Run / Event" block of /runs-news/. */
export interface Cah3NextRun {
  runNumber: number;
  title?: string;
  date?: string;
  startTime?: string;
  location?: string;
  locationUrl?: string;
  description?: string;
}

/**
 * Read the next run from /runs-news/: an `<h3>Run #553: New Year Beach
 * Picnic</h3>` heading followed by a bold "Saturday 2 January 2027 · 16:00"
 * line, a "Where:" line, map links and free paragraphs.
 * Exported for unit testing.
 */
export function parseCah3NextRun($: CheerioAPI): Cah3NextRun | null {
  const heading = $("h3, h2")
    .filter((_, el) => /^Run ?#? ?\d+/i.test(cellText($(el).text())))
    .first();
  if (heading.length === 0) return null;
  const headingText = cellText(heading.text());
  const runNumber = Number.parseInt(TITLE_RUN_RE.exec(headingText)?.[1] ?? "", 10);
  if (!Number.isFinite(runNumber)) return null;

  const next: Cah3NextRun = {
    runNumber,
    title: headingText.replace(/^Run ?#? ?\d+ ?[:\-–]? ?/i, "").trim() || undefined,
  };
  const prose: string[] = [];
  heading.nextUntil("h2, h3, hr", "p").each((_, p) => {
    const text = cellText($(p).text());
    const label = cellText($(p).find("strong").first().text());
    if (!text) return;
    if (/^where ?:/i.test(text)) {
      const venue = text.replace(/^where ?: ?/i, "").replace(/\.$/, "").trim();
      if (venue && !isVenueUndecided(venue)) next.location = venue;
    } else if (/^google maps ?:/i.test(text)) {
      next.locationUrl = $(p).find("a[href]").map((_i, a) => $(a).attr("href")).get().find((href) => MAPS_HREF_RE.test(href));
    } else if (label && label === text && !next.date) {
      // The bold line: "Saturday 2 January 2027 · 16:00".
      next.date = chronoParseDate(text, "en-GB") ?? undefined;
      // "3:30 pm" first: read as 24-hour it would be 03:30.
      const clock = CLOCK_24H_RE.exec(text);
      next.startTime = findClockTime(text)?.time
        ?? (clock ? `${clock[1].padStart(2, "0")}:${clock[2]}` : undefined);
    } else if (!label && $(p).find("a").text().trim() !== $(p).text().trim()) {
      prose.push(text);
    }
  });
  if (prose.length > 0) next.description = prose.join("\n\n");
  return next;
}

/**
 * Words that mark a cell as the run's name ("New Year Beach Picnic"), not a hare's.
 * "Beach" and "party" are left out: they turn up in hash names ("Beach Bum").
 */
const RUN_NAME_WORDS = new Set([
  "run", "picnic", "outstation", "hash", "anniversary", "agm",
  "christmas", "xmas", "songkran", "halloween",
]);

/** True only when the text has one of those words; a hash name alone ("Drag Queen") is a hare. */
const isRunName = (cell: string): boolean =>
  /\bnew year\b/i.test(cell) || cell.toLowerCase().split(/[^a-z]+/).some((word) => RUN_NAME_WORDS.has(word));

/**
 * Build the events for the hareline rows, with the next run's details from
 * /runs-news/ laid over its row.
 *
 * The third column is headed "Hares" but holds the run's name when the run has
 * no hares ("New Year Beach Picnic"). The cell's own words settle which, so a
 * row reads the same on every scrape, with or without the next-run page: a run
 * name becomes the title and clears the hares; anything else stays hares. When
 * the next-run heading only repeats the hares, the title is left to the merge
 * pipeline's default, never a hare's name.
 * Exported for unit testing.
 */
export function buildCah3HarelineEvents(
  rows: Cah3HarelineRow[],
  next: Cah3NextRun | null,
  baseUrl: string,
): RawEventData[] {
  const harelineUrl = `${baseUrl}/hareline/`;
  const events = rows.map((row): RawEventData => {
    const cellIsName = !!row.cell && isRunName(row.cell);
    const event: RawEventData = {
      date: row.date,
      kennelTags: [KENNEL_TAG],
      runNumber: row.runNumber,
      hares: cellIsName ? null : row.cell,
      ...(cellIsName && { title: row.cell ?? undefined }),
      startTime: DEFAULT_START_TIME,
      sourceUrl: harelineUrl,
      ...(row.facebookUrl && { externalLinks: [{ url: row.facebookUrl, label: "Facebook event" }] }),
    };
    if (!next || row.runNumber === undefined || next.runNumber !== row.runNumber) return event;

    const repeatsHares = !cellIsName && !!row.cell && next.title?.toLowerCase() === row.cell.toLowerCase();
    return {
      ...event,
      // The next-run page gives the full date, year included.
      date: next.date ?? event.date,
      ...(next.title && !repeatsHares && { title: next.title }),
      ...(next.startTime && { startTime: next.startTime }),
      ...(next.location && { location: next.location }),
      ...(next.locationUrl && { locationUrl: next.locationUrl }),
      ...(next.description && { description: next.description }),
    };
  });

  // A next run the hareline doesn't list yet still gets its event.
  if (next?.date && !rows.some((row) => row.runNumber === next.runNumber)) {
    events.push({
      date: next.date,
      kennelTags: [KENNEL_TAG],
      runNumber: next.runNumber,
      title: next.title,
      startTime: next.startTime ?? DEFAULT_START_TIME,
      location: next.location,
      locationUrl: next.locationUrl,
      description: next.description,
      sourceUrl: `${baseUrl}/runs-news/`,
    });
  }
  return events;
}

/**
 * Fetch the upcoming runs. This page is the one that must work: a hareline that
 * parses to nothing is reported in `errors`, so reconcile doesn't read it as "no runs".
 */
async function fetchCah3Hareline(
  baseUrl: string,
  errors: string[],
  errorDetails: ErrorDetails,
): Promise<{ hareline: Cah3Hareline; structureHash?: string }> {
  const page = await fetchHTMLPage(`${baseUrl}/hareline/`);
  if (!page.ok) {
    errors.push(...page.result.errors.map((e) => `CAH3 hareline: ${e}`));
    if (page.result.errorDetails?.fetch) errorDetails.fetch = page.result.errorDetails.fetch;
    return { hareline: { tableFound: false, rows: [], undatedRows: [] } };
  }

  const hareline = parseCah3Hareline(page.$);
  if (hareline.rows.length === 0) {
    errors.push(
      hareline.tableFound
        ? `CAH3 hareline: none of the ${hareline.undatedRows.length} row(s) has a date in the upcoming window`
        : "CAH3 hareline: no Run / Date table found on the page",
    );
  }
  if (hareline.undatedRows.length > 0) {
    errorDetails.parse = hareline.undatedRows.map((rawText, row) => ({
      row,
      section: "hareline",
      field: "date",
      error: "Date is unreadable or does not fall on the expected weekday in the upcoming window",
      rawText,
    }));
  }
  return { hareline, structureHash: page.structureHash };
}

export class Cah3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    let baseUrl = source.url || "https://cah3.net";
    while (baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    const { hareline, structureHash } = await fetchCah3Hareline(baseUrl, errors, errorDetails);

    // The next run's details. Without them the hareline rows still stand.
    const nextRunPage = await fetchHTMLPage(`${baseUrl}/runs-news/`);
    const nextRun = nextRunPage.ok ? parseCah3NextRun(nextRunPage.$) : null;
    const harelineEvents = buildCah3HarelineEvents(hareline.rows, nextRun, baseUrl);
    const harelineRunNumbers = new Set(harelineEvents.map((e) => e.runNumber));

    // The run posts. Best effort since #4187: the hareline is the list of
    // runs, and an outage of the posts API must not fail the scrape.
    const wpResult = await fetchWordPressRunPosts(baseUrl, {
      noPostsMessage: "CAH3 WordPress API returned no posts",
    });
    const posts = wpResult.ok ? wpResult.posts : [];

    // #2668: cah3.net redesigned its "Run NNN" posts around mid-2026 onto a
    // generic "RUN DIRECTIONS / SPECIAL NOTE / ON AFTER" template that has NO
    // date field anywhere (title or body), so most posts are skipped. That is
    // steady state, counted in the diagnostics and never an error.
    const events: RawEventData[] = [...harelineEvents];
    const noDateTitles: string[] = [];
    for (const post of posts) {
      const result = parseCah3Post({
        title: post.title,
        content: post.content,
        url: post.url,
        date: post.date,
      });
      if (result.ok) {
        // The hareline's row is the run's listing; a post about it adds no second event.
        if (!harelineRunNumbers.has(result.event.runNumber)) events.push(result.event);
        continue;
      }
      if (result.reason === "no-date") noDateTitles.push(result.title.slice(0, 80));
    }

    const days = options?.days ?? source.scrapeDays ?? 365;
    return applyDateWindow(
      {
        events,
        errors,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        structureHash,
        diagnosticContext: {
          fetchMethod: "html+wordpress-api",
          harelineRows: hareline.rows.length,
          harelineUndatedRows: hareline.undatedRows.length,
          nextRunFound: nextRun?.runNumber ?? null,
          nextRunFetchError: nextRunPage.ok ? undefined : nextRunPage.result.errors[0],
          postsFound: posts.length,
          postsFetchError: wpResult.ok ? undefined : wpResult.result.errors[0],
          eventsParsed: events.length,
          skippedNoDate: noDateTitles.length,
          skippedNoDateTitles: noDateTitles,
        },
      },
      days,
    );
  }
}
