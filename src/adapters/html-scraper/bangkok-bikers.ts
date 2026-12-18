import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ParseError } from "../types";
import {
  applyDateWindow,
  buildDateWindow,
  decodeEntities,
  fetchHTMLPage,
  isoDate,
  MONTHS,
  normalizeHaresField,
  formatAmPmTime,
} from "../utils";
import { withConcurrency } from "@/lib/travel/url";

/**
 * Bangkok Hash House Bikers (BHHB) adapter.
 *
 * bangkokbikehash.org is a Rails site. Rides are monthly "hash weekends",
 * listed as cards on /hash_weekends/upcoming and, once past, on
 * /hash_weekends/archives?year=YYYY (1992 onward). A card gives only the
 * month ("Dec 2026"), the area, the run numbers ("724", "AGM 725 / 726")
 * and the hares; the exact days are on the weekend's detail page:
 *
 *   <h2 class="title-text">Jan 2027</h2>
 *   <h4>Petchaburi, 30/31 Jan 2027</h4>      (or "Nong Chok, Sun 13 Dec 2026")
 *
 * Each ride day becomes one event; a two-day weekend is a series. Run numbers
 * are assigned only when their count matches the day count ("AGM 698/699/700"
 * on a single Saturday keeps the label in the title instead).
 *
 * Archive years are read only as far back as the date window reaches, so a
 * daily 365-day scrape reads this year's and last year's archive pages, while
 * a wide-window backfill can walk the whole archive. Detail pages are fetched
 * a few at a time.
 */

const KENNEL_TAG = "bhhb";
const DEFAULT_BASE_URL = "https://www.bangkokbikehash.org";
/** Parallel page fetches; the site is a small hobby server. */
const FETCH_CONCURRENCY = 3;
/** A run number in a card label ("724", "AGM 725 / 726"). */
const RUN_NO_RE = /\b\d{3,4}\b/g;


export interface WeekendCard {
  /** Detail page path, e.g. "/hash_weekends/590-Dec-2026-The%20Barn%20Coffee". */
  href: string;
  /** Weekend id from the path (590). */
  id: string;
  year: number;
  month: number;
  area: string;
  /** Run label as shown: "724", "AGM 725 / 726", "Out Hash". */
  label: string;
  hares?: string;
}

export interface WeekendDetail {
  dates: string[];
  venue?: string;
  address?: string;
  locationUrl?: string;
  latitude?: number;
  longitude?: number;
  description?: string;
}

/** "Jan", "January", "Sept" → 1/1/9; undefined for any other word. */
function monthFromName(word: string): number | undefined {
  const w = word.toLowerCase();
  return MONTHS[w] ?? (w === "sept" ? 9 : undefined);
}

function cleanText(text: string): string {
  // Some venue names start with stray Thai combining marks ("ฺฺBokkhorani").
  return decodeEntities(text).replace(/\s+/g, " ").trim().replace(/^\p{M}+/u, "");
}

/**
 * "A, B, and C" / "A and B" → "A, B, C" so the hare list splits cleanly. An
 * "and" inside a quoted hash name ("Bob 'Salt and Pepper' B") is kept.
 */
export function splitHareList(text: string | undefined): string | undefined {
  if (!text) return text;
  const out: string[] = [];
  let quotes = 0;
  for (const word of text.split(/\s+/)) {
    if (word.toLowerCase() === "and" && quotes % 2 === 0 && out.length > 0) {
      const last = out.length - 1;
      out[last] = out[last].endsWith(",") ? out[last] : `${out[last]},`;
      continue;
    }
    out.push(word);
    quotes += (word.match(/['‘’]/g) ?? []).length;
  }
  return out.join(" ");
}

/** Parse the weekend cards of an upcoming or archive page. */
export function parseWeekendCards($: CheerioAPI): WeekendCard[] {
  const cards: WeekendCard[] = [];
  $(".hash-weekends .single-plan").each((_, el) => {
    const $card = $(el);
    const href = $card.find("a.main").attr("href");
    const id = href ? /\/hash_weekends\/(\d+)/.exec(href)?.[1] : undefined;
    const monthYear = /^([A-Za-z]{3,9})\s+(\d{4})$/.exec(cleanText($card.find(".plan-name h3").text()));
    const month = monthYear ? monthFromName(monthYear[1]) : undefined;
    if (!href || !id || !monthYear || month === undefined) return;

    // The run label is the bare text node between .plan-name and .plan-description.
    const label = cleanText(
      $card.contents().filter((__, node) => node.type === "text").text(),
    );
    cards.push({
      href,
      id,
      year: Number.parseInt(monthYear[2], 10),
      month,
      area: cleanText($card.find(".plan-name h5").text()),
      label,
      hares: cleanText($card.find(".plan-features li.footer").text()) || undefined,
    });
  });
  return cards;
}

interface DayGroup {
  day: number;
  month?: number;
}

const isDaySeparator = (token: string | undefined): boolean => token === "/" || token === "&";

/**
 * The ride days just before the year, read backwards: "30 / 31 Jan",
 * "31 Jan / 1 Feb", "13 Dec". Stops at the first token that is not part of
 * the day list ("Petchaburi,", "Sun"); undefined when the list is malformed.
 */
function trailingDayGroups(tokens: string[]): DayGroup[] | undefined {
  const groups: DayGroup[] = [];
  let i = tokens.length - 1;
  for (;;) {
    const month = monthFromName(tokens[i]?.replace(/\.$/, "") ?? "");
    if (month !== undefined) i--;
    if (!/^\d{1,2}$/.test(tokens[i] ?? "")) return undefined;
    groups.unshift({ day: Number.parseInt(tokens[i], 10), month });
    i--;
    if (!isDaySeparator(tokens[i])) return groups;
    i--;
  }
}

/**
 * "30/31 Jan 2027" → ["2027-01-30", "2027-01-31"]; "31 Jan/1 Feb 2027" and
 * "31 Dec/1 Jan 2028" cross the month or year end. [] when any day is unreadable.
 */
export function parseDetailDates(header: string): string[] {
  const tokens = cleanText(header).replace(/[/&]/g, " $& ").split(/\s+/);
  const yearToken = tokens.pop() ?? "";
  if (!/^\d{4}$/.test(yearToken)) return [];
  const groups = trailingDayGroups(tokens);
  if (groups?.at(-1)?.month === undefined) return [];

  // Walk back from the last day, which always carries the month; an earlier
  // day takes the month of the day after it unless it names its own.
  let year = Number.parseInt(yearToken, 10);
  let month = 0;
  const dates: string[] = [];
  for (const group of [...groups].reverse()) {
    if (group.month !== undefined) {
      if (month !== 0 && group.month > month) year -= 1;
      month = group.month;
    }
    const date = isoDate(year, month, group.day);
    if (!date) return [];
    dates.push(date);
  }
  return dates.sort((a, b) => a.localeCompare(b));
}

/** Read one weekend detail page. Resort phone and email are left out on purpose. */
export function parseWeekendDetail($: CheerioAPI): WeekendDetail {
  const dates = parseDetailDates($(".success-story .section-heading h4").first().text());

  const venue = cleanText($(".success-story .single-story .success-title h4").first().text()) || undefined;

  // "What to expect?" is an h3 in the rides column. The site nests <p> in <p>,
  // which the parser splits, so read every sibling up to the next h3.
  let description: string | undefined;
  $(".success-story .single-story h3").each((_, el) => {
    if (!/what to expect/i.test($(el).text())) return;
    const $body = $("<div></div>").append($(el).nextUntil("h3").clone());
    $body.find("br").replaceWith("\n");
    $body.find("p, li").append("\n");
    const text = decodeEntities($body.text())
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    // "Details coming soon" / "AGM details coming soon" is a placeholder.
    description = text && !/^(?:\S+\s+)?details coming soon\.?$/i.test(text) ? text : undefined;
  });

  // "Misdirections" carries the map link and an "Address: …" paragraph.
  const directions = $("#directions");
  const addressLine = directions
    .find("p")
    .toArray()
    .map((p) => cleanText($(p).text()))
    .find((text) => /^Address:/i.test(text));
  const address = addressLine?.replace(/^Address:\s*/i, "") || undefined;
  // Skip the "Open in Google Maps" button: it is a route from central Bangkok.
  const locationUrl = directions
    .find('a[href*="maps.app.goo.gl"], a[href*="goo.gl/maps"], a[href*="google.com/maps"]')
    .toArray()
    .map((a) => $(a).attr("href"))
    .find((href) => href && !href.includes("/maps/dir/"));

  // The map's second location is the venue (the first is always Bangkok).
  let latitude: number | undefined;
  let longitude: number | undefined;
  const locationsJson = $("#gmap").attr("data-locations");
  if (locationsJson) {
    try {
      const points = JSON.parse(locationsJson) as { lat?: string; lon?: string }[];
      const venuePoint = points.at(-1);
      const lat = Number.parseFloat(venuePoint?.lat ?? "");
      const lon = Number.parseFloat(venuePoint?.lon ?? "");
      if (points.length > 1 && Number.isFinite(lat) && Number.isFinite(lon)) {
        latitude = lat;
        longitude = lon;
      }
    } catch {
      // Malformed map data: fall back to geocoding the venue text.
    }
  }

  return { dates, venue, address, locationUrl, latitude, longitude, description };
}

// "ride off is at 12:30pm as always" (#3391). Minutes optional ("ride off 1pm").
const RIDE_OFF_RE = /\bride[\s-]?off\b[^.\n]{0,20}?\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b/i;

/** Ride-off time stated in the description, as "HH:MM"; undefined when none is given. */
export function parseRideOffTime(description: string | undefined): string | undefined {
  const m = description ? RIDE_OFF_RE.exec(description) : null;
  if (!m) return undefined;
  const hours = Number.parseInt(m[1], 10);
  const minutes = m[2] ? Number.parseInt(m[2], 10) : 0;
  if (hours < 1 || hours > 12 || minutes > 59) return undefined;
  return formatAmPmTime(hours, minutes, `${m[3]}m`);
}

const HH_MM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Turn a card plus its detail page into one event per ride day. `defaultStartTime`
 * ("HH:MM", from the source config) is the first day's ride-off when the page states
 * none: BHHB rides off at 12:30 "as always" (#3391).
 */
export function buildWeekendEvents(
  card: WeekendCard,
  detail: WeekendDetail,
  sourceUrl: string,
  defaultStartTime?: string,
): RawEventData[] {
  const { dates } = detail;
  const runNumbers = (card.label.match(RUN_NO_RE) ?? []).map(Number);
  const prefix = card.label.replace(RUN_NO_RE, "").replace(/[/&,]/g, " ").replace(/\s+/g, " ").trim();
  const runsMatchDays = runNumbers.length === dates.length;
  const baseTitle = [prefix, card.area].filter(Boolean).join(": ") || undefined;
  const titleLabel =
    runsMatchDays || runNumbers.length === 0 ? baseTitle : `${baseTitle ?? "Ride"} (${runNumbers.join("/")})`;
  const location = [detail.venue, card.area].filter(Boolean).join(", ") || undefined;
  const multiDay = dates.length > 1;
  const hares = normalizeHaresField(splitHareList(card.hares));
  // The description states one ride-off time; on a two-day weekend it is the
  // first day's, so later days keep no time.
  const rideOff = parseRideOffTime(detail.description) ?? defaultStartTime;

  return dates.map((date, i) => ({
    date,
    kennelTags: [KENNEL_TAG],
    runNumber: runsMatchDays ? runNumbers[i] : undefined,
    title: titleLabel && multiDay ? `${titleLabel} (Day ${i + 1})` : titleLabel,
    hares,
    startTime: i === 0 ? rideOff : undefined,
    location,
    locationStreet: detail.address,
    locationUrl: detail.locationUrl,
    latitude: detail.latitude,
    longitude: detail.longitude,
    description: detail.description,
    sourceUrl,
    seriesId: multiDay ? `bhhb-weekend-${card.id}` : undefined,
  }));
}

/** True when the card's month overlaps the scrape window. */
function cardInWindow(card: WeekendCard, minDate: Date, maxDate: Date): boolean {
  const monthStart = Date.UTC(card.year, card.month - 1, 1);
  const monthEnd = Date.UTC(card.year, card.month, 0, 23, 59, 59);
  return monthEnd >= minDate.getTime() && monthStart <= maxDate.getTime();
}

export class BangkokBikersAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = (source.url || DEFAULT_BASE_URL).replace(/\/$/, "");
    const days = options?.days ?? source.scrapeDays ?? 365;
    const { minDate, maxDate } = buildDateWindow(days);
    const errors: string[] = [];
    const parseErrors: ParseError[] = [];
    const config = (source.config ?? {}) as { useResidentialProxy?: unknown; defaultStartTime?: unknown };
    const fetchOptions = { useResidentialProxy: config.useResidentialProxy === true };
    const defaultStartTime =
      typeof config.defaultStartTime === "string" && HH_MM_RE.test(config.defaultStartTime)
        ? config.defaultStartTime
        : undefined;

    const upcomingUrl = `${baseUrl}/hash_weekends/upcoming`;
    const upcomingPage = await fetchHTMLPage(upcomingUrl, fetchOptions);
    if (!upcomingPage.ok) return upcomingPage.result;
    const upcomingCards = parseWeekendCards(upcomingPage.$);
    if (upcomingCards.length === 0) {
      errors.push("BangkokBikers: no weekend cards on /hash_weekends/upcoming");
    }

    // Past weekends from the yearly archive pages the window reaches.
    const years: number[] = [];
    for (let year = minDate.getUTCFullYear(); year <= new Date().getUTCFullYear(); year++) years.push(year);
    // fetchHTMLPage reports failures in its result and never throws.
    const archivePages = await withConcurrency(years, FETCH_CONCURRENCY, (year) =>
      fetchHTMLPage(`${baseUrl}/hash_weekends/archives?year=${year}`, fetchOptions),
    );
    const archiveCards: WeekendCard[] = [];
    archivePages.forEach((archivePage, i) => {
      if (archivePage.ok) archiveCards.push(...parseWeekendCards(archivePage.$));
      else errors.push(`BangkokBikers: archive ${years[i]}: ${archivePage.result.errors.join("; ")}`);
    });

    const upcomingIds = new Set(upcomingCards.map((c) => c.id));
    const seen = new Set<string>();
    const cards = [...upcomingCards, ...archiveCards].filter((card) => {
      if (seen.has(card.id)) return false;
      seen.add(card.id);
      return cardInWindow(card, minDate, maxDate);
    });

    const detailUrls = cards.map((card) => new URL(card.href, `${baseUrl}/`).toString());
    const detailPages = await withConcurrency(detailUrls, FETCH_CONCURRENCY, (url) => fetchHTMLPage(url, fetchOptions));

    const events: RawEventData[] = [];
    for (const [i, card] of cards.entries()) {
      const detailUrl = detailUrls[i];
      const detailPage = detailPages[i];
      if (!detailPage.ok) {
        errors.push(`BangkokBikers: weekend ${card.id}: ${detailPage.result.errors.join("; ")}`);
        continue;
      }
      const cardEvents = buildWeekendEvents(card, parseWeekendDetail(detailPage.$), detailUrl, defaultStartTime);
      if (cardEvents.length === 0) {
        const message = `BangkokBikers: no ride date on weekend ${card.id} (${card.month}/${card.year})`;
        // An unreadable upcoming weekend must block reconcile, or its run is cancelled.
        if (upcomingIds.has(card.id)) errors.push(message);
        else parseErrors.push({ row: Number(card.id), field: "date", error: message });
        continue;
      }
      events.push(...cardEvents);
    }

    return applyDateWindow(
      {
        events,
        errors,
        structureHash: upcomingPage.structureHash,
        errorDetails: parseErrors.length > 0 ? { parse: parseErrors } : undefined,
        diagnosticContext: {
          fetchMethod: "fetchHTMLPage",
          upcomingCards: upcomingCards.length,
          archiveCards: archiveCards.length,
          weekendsRead: cards.length,
          fetchDurationMs: upcomingPage.fetchDurationMs,
        },
      },
      days,
    );
  }
}
