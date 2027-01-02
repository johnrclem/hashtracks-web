import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { hasAnyErrors } from "../types";
import { chronoParseDate, parse12HourTime, googleMapsSearchUrl, fetchHTMLPage, htmlToNewlineText } from "../utils";
import { safeFetch } from "../safe-fetch";

const mapsUrl = googleMapsSearchUrl;

/** Precompiled terminators for BFM field extraction (avoids dynamic RegExp). */
const BFM_FIELD_TERMINATORS: RegExp[] = [
  /When:/i, /Where:/i, /Bring:/i, /Hares?:/i, /The Boring Part:/i, /The Fun Part:/i,
];

/**
 * Extract a labeled field value from BFM body text.
 * Finds the label pattern and returns text up to the next known label or newline.
 * Uses precompiled RegExp literals only (no dynamic construction).
 */
function extractBfmField(bodyText: string, labelPattern: RegExp): string | null {
  const labelMatch = labelPattern.exec(bodyText);
  if (!labelMatch) return null;

  const valueStart = (labelMatch.index ?? 0) + labelMatch[0].length;
  const remaining = bodyText.slice(valueStart);

  // Find earliest terminator: newline or next known field label
  let endIdx = remaining.indexOf("\n");
  if (endIdx === -1) endIdx = remaining.length;

  for (const terminator of BFM_FIELD_TERMINATORS) {
    const fieldIdx = remaining.search(terminator);
    if (fieldIdx >= 0 && fieldIdx < endIdx) {
      endIdx = fieldIdx;
    }
  }

  const value = remaining.slice(0, endIdx).trim();
  return value || null;
}

/** Prices as the club writes them: "$10", "$7.50", "$5-10", "$5 or $10". */
const PRICE_RE = /\$[\d.]*\d(?: ?[-–] ?\$?[\d.]*\d)?/g;
const PRICE_CHOICE_RE = /\$[\d.]*\d (?:or|to) \$[\d.]*\d/g;

/** The price written next to "hash cash" in a "Bring:" list, on either side of it. */
function readBringHashCash(bringText: string | null): string | undefined {
  if (!bringText) return undefined;
  const text = bringText.replaceAll(/[ \t]*\bhash cash\b:?[ \t]*/gi, "\n");
  const prices = [...text.matchAll(PRICE_CHOICE_RE), ...text.matchAll(PRICE_RE)];
  const nextTo = (after: boolean) =>
    prices.find(({ 0: price, index }) => (after ? text[index - 1] : text[index + price.length]) === "\n")?.[0];
  return nextTo(true) ?? nextTo(false);
}

/**
 * Extract the "The Fun Part:" section as a multi-line description.
 * Captures prose across newlines, stopping at the next known section header
 * or footer boilerplate. extractBfmField can't be reused since it stops at \n.
 */
export function extractFunPart(bodyText: string): string | undefined {
  const m = /The Fun Part:\s*/i.exec(bodyText);
  if (!m) return undefined;
  const rest = bodyText.slice(m.index + m[0].length);
  // Terminators: BFM site uses "Upcumming Hashes:" (pun) for the upcoming hares
  // section; also stop at special events, mayor blurb, or site footer boilerplate.
  const endIdx = rest.search(
    /Upcoming\s+Ha|Upcumming\s+Ha|Special\s+Events|Mayor[’']s\s+Cup|Keep in touch|Sign up for our email|Follow us on|\{"prefetch"/i,
  );
  const body = (endIdx >= 0 ? rest.slice(0, endIdx) : rest).trim();
  if (!body) return undefined;
  return body.replace(/\n{3,}/g, "\n\n").slice(0, 4000);
}

/**
 * Parse a BFM-style date string into YYYY-MM-DD, in a year the source states.
 * Handles: "2/12", "Thursday, 2/12", "8/8/2026", "Feb 19th", "March 5th"
 *
 * chrono gives a year-less date the year that puts it closest to the reference,
 * so the reference is mid-year: from January 1, July–December dates landed in
 * the year before (#3172).
 */
export function parseBfmDate(text: string, referenceYear: number): string | null {
  return chronoParseDate(text, "en-US", new Date(Date.UTC(referenceYear, 6, 2, 12)));
}

/**
 * Parse a homepage date. The homepage never states a year, so take the one
 * closest to today. Text without a month and day ("TBD, 7:00 PM") gives null:
 * chrono would fill them in from today.
 */
function parseHomepageDate(text: string): string | null {
  return chronoParseDate(text, "en-US", new Date(), { requireCertainDate: true });
}

/**
 * Parse time from BFM format: "7:00 PM gather" → "19:00"
 */
const parseTime = parse12HourTime;

/**
 * BFM Website Scraper
 *
 * Scrapes benfranklinmob.com for current trail details and upcoming hares.
 * The site is WordPress with Gutenberg blocks — content is structured as
 * headings + paragraphs with "When:", "Where:", "Hare:" labels.
 */
/** Scrape the current trail details from the main page body text. */
function scrapeCurrentTrail(
  bodyText: string,
  $: cheerio.CheerioAPI,
  baseUrl: string,
): { events: RawEventData[]; errors: string[]; parseErrors: ErrorDetails["parse"] } {
  const events: RawEventData[] = [];
  const errors: string[] = [];
  const parseErrors: ErrorDetails["parse"] = [];

  const trailMatch = /Trail\s*#(\d+)/i.exec(bodyText);
  if (!trailMatch) {
    errors.push("No current trail found on page");
    parseErrors.push({ row: 0, section: "current_trail", error: "No current trail found on page", rawText: bodyText.slice(0, 2000), partialData: { kennelTags: ["bfm" ]} });
    return { events, errors, parseErrors };
  }

  const runNumber = Number.parseInt(trailMatch[1], 10);
  // An unnamed trail's heading is just "Trail #1191", with the next section's label after it.
  const trailName = extractBfmField(bodyText, /Trail\s*#\d+\s*:?\s*/i) ?? undefined;
  const whenText = extractBfmField(bodyText, /When:\s*/i);
  const whereText = extractBfmField(bodyText, /Where:\s*/i);
  const hareText = extractBfmField(bodyText, /Hares?:\s*/i);

  let dateStr: string | null = null;
  let startTime: string | undefined;

  if (whenText) {
    dateStr = parseHomepageDate(whenText);
    startTime = parseTime(whenText);
  }

  if (!dateStr) {
    errors.push("Could not parse date from current trail");
    parseErrors.push({ row: 0, section: "current_trail", field: "date", error: "Could not parse date from current trail", rawText: bodyText.slice(0, 2000), partialData: { kennelTags: ["bfm" ]} });
    return { events, errors, parseErrors };
  }

  const location = whereText ?? undefined;
  const hares = hareText ?? undefined;
  // #766: fold the "Bring:" checklist and the gather/chalk-talk timing into the
  // description alongside the existing "The Fun Part:" prose. Neither has a typed
  // home. The "When:" line is folded only when it carries a chalk-talk time
  // (BFM's "7:00 PM gather, 7:30 PM chalk talk" convention) — that two-time split
  // is the nuance the typed date/startTime can't express; a plain "7:00 PM
  // gather" line is just the start time and is left out to avoid noise.
  const bringText = extractBfmField(bodyText, /Bring:\s*/i);
  const funPart = extractFunPart(bodyText.slice(trailMatch.index));
  const descParts: string[] = [];
  if (whenText && /chalk/i.test(whenText)) descParts.push(`When: ${whenText}`);
  if (bringText) descParts.push(`Bring: ${bringText}`);
  if (funPart) descParts.push(funPart);
  const description = descParts.length > 0 ? descParts.join("\n\n") : undefined;

  let locationUrl: string | undefined;
  $("a[href]").each((_i, el) => {
    const href = $(el).attr("href") ?? "";
    if (
      (/maps\./i.test(href) || /google\.\w+\/maps/i.test(href)) &&
      !/\/maps\/d\//i.test(href) // Exclude Google My Maps viewer/editor URLs
    ) {
      locationUrl = href;
      return false;
    }
  });
  if (!locationUrl && location) {
    locationUrl = mapsUrl(location);
  }

  events.push({
    date: dateStr,
    kennelTags: ["bfm"],
    runNumber,
    title: trailName,
    hares,
    location,
    locationUrl,
    startTime,
    cost: readBringHashCash(bringText),
    description,
    sourceUrl: baseUrl,
  });

  return { events, errors, parseErrors };
}

/** Scrape upcoming hares list from the main page body text. */
function scrapeUpcomingHares(
  bodyText: string,
  baseUrl: string,
): RawEventData[] {
  const events: RawEventData[] = [];
  // Site uses "Upcumming Hashes:" (intentional pun) — accept standard and
  // pun spellings: Upcoming / Upcomming / Upcumming.
  const headerMatch = /Upc[uo]m{1,2}ing\s+Ha(?:re|sh)s?[:\s]*/i.exec(bodyText);
  if (!headerMatch) return events;
  const sectionStart = headerMatch.index + headerMatch[0].length;
  const specialIdx = bodyText.slice(sectionStart).search(/Special\s+Events|Mayor/i);
  const sectionText = specialIdx >= 0
    ? bodyText.slice(sectionStart, sectionStart + specialIdx)
    : bodyText.slice(sectionStart);

  // Split on month-day lookahead. No `\b` anchor — entries sometimes run
  // together ("...EnergeticMay 7th – ...") with no word boundary present.
  // Shape-based match: capitalized word ≥3 chars + day + dash. Covers every
  // month spelling ("May", "Jan.", "September", "Sept") without a 12-way
  // alternation (keeps SonarCloud regex complexity under budget).
  const ENTRY_ANCHOR =
    /(?=[A-Z][a-z]{2,}\.?\s+\d{1,2}[a-z]{0,2}\s*[–—-])/g;
  const segments = sectionText
    .split(ENTRY_ANCHOR)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const lineMatch = /^([^–—-]+?)\s*[–—-]\s*([^\n]+)/.exec(segment);
    if (!lineMatch) continue;

    const datePart = lineMatch[1].trim();
    const harePart = lineMatch[2].trim();
    if (!harePart || /could be you/i.test(harePart)) continue;

    const dateStr = parseHomepageDate(datePart);
    if (!dateStr) continue;

    events.push({
      date: dateStr,
      kennelTags: ["bfm"],
      title: undefined,
      hares: harePart,
      sourceUrl: baseUrl,
    });
  }

  return events;
}

/**
 * Scrape special events page for future events with dates. Past ones are
 * skipped: the page keeps them for months, and reconcile would read one as
 * proof that this scrape covers every weekly run since, then cancel them.
 */
async function scrapeSpecialEvents(
  baseUrl: string,
): Promise<{ events: RawEventData[]; errors: string[]; fetchErrors: ErrorDetails["fetch"] }> {
  const events: RawEventData[] = [];
  const errors: string[] = [];
  const fetchErrors: ErrorDetails["fetch"] = [];

  const today = new Date().toISOString().slice(0, 10);
  const specialUrl = baseUrl.replace(/\/$/, "") + "/bfm-special-events/";
  try {
    const specialRes = await safeFetch(specialUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
    });
    if (!specialRes.ok) return { events, errors, fetchErrors };

    const specialHtml = await specialRes.text();
    const $special = cheerio.load(specialHtml);
    const specialText = $special("body").text();

    const datePattern = /(\d{4})\s*Date:\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*,?\s*)?(\w+\s+\d{1,2})(?:st|nd|rd|th)?/gi;
    let dateLineMatch;
    while ((dateLineMatch = datePattern.exec(specialText)) !== null) {
      const year = Number.parseInt(dateLineMatch[1], 10);
      const monthDay = dateLineMatch[2];
      const dateStr = parseBfmDate(monthDay, year);
      if (!dateStr || dateStr < today) continue;

      const beforeMatch = specialText.substring(Math.max(0, dateLineMatch.index - 200), dateLineMatch.index);
      const lines = beforeMatch.split("\n").map((l) => l.trim()).filter(Boolean);
      const title = lines.length > 0 ? lines[lines.length - 1] : undefined;

      events.push({
        date: dateStr,
        kennelTags: ["bfm"],
        title,
        sourceUrl: specialUrl,
      });
    }
  } catch (err) {
    const message = `Special events fetch failed: ${err}`;
    errors.push(message);
    fetchErrors.push({ url: specialUrl, message: String(err) });
  }

  return { events, errors, fetchErrors };
}

export class BFMAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = source.url || "https://benfranklinmob.com";

    const page = await fetchHTMLPage(baseUrl);
    if (!page.ok) return page.result;
    const { $, structureHash } = page;

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const bodyText = $("body").text();

    // Phase 1: Current trail
    const currentTrail = scrapeCurrentTrail(bodyText, $, baseUrl);
    events.push(...currentTrail.events);
    errors.push(...currentTrail.errors);
    if (currentTrail.parseErrors && currentTrail.parseErrors.length > 0) {
      errorDetails.parse = [...(errorDetails.parse ?? []), ...currentTrail.parseErrors];
    }

    // Phase 2: Upcoming hares
    // bodyText drops <br>, which would run each entry into the next line.
    const upcomingEvents = scrapeUpcomingHares(htmlToNewlineText($("body").html() ?? ""), baseUrl);
    const upcomingHaresCount = upcomingEvents.filter(e => !e.runNumber).length;
    events.push(...upcomingEvents);

    // Phase 3: Special events
    const specialResult = await scrapeSpecialEvents(baseUrl);
    events.push(...specialResult.events);
    errors.push(...specialResult.errors);
    if (specialResult.fetchErrors && specialResult.fetchErrors.length > 0) {
      errorDetails.fetch = [...(errorDetails.fetch ?? []), ...specialResult.fetchErrors];
    }

    const hasErrorDetails = hasAnyErrors(errorDetails);

    return {
      events,
      errors,
      structureHash,
      errorDetails: hasErrorDetails ? errorDetails : undefined,
      diagnosticContext: {
        currentTrailFound: events.some(e => e.runNumber !== undefined),
        upcomingHaresCount,
      },
    };
  }
}
