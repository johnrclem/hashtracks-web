import * as cheerio from "cheerio";
import isSafeRegex from "safe-regex2";
import type { RawEventData } from "../types";
import { dogFriendlyFrom } from "../google-calendar/template-fields";
import { bumpYearIfBefore, MS_PER_DAY, normalizeCostSigil, parse12HourTime, stripHtmlTags } from "../utils";
import { detectVenueWeekendEndDate } from "@/pipeline/venue-weekend";
import {
  cleanHashRegoCost,
  cleanHashRegoHares,
  cleanHashRegoLocation,
  cleanHashRegoTitle,
} from "./cleanup";

const BASE_URL = "https://hashrego.com";

/** Entry from the events index table */
export interface IndexEntry {
  slug: string; // URL slug: "ewh3-1506-huaynaputinas-revenge-february-19-2026-"
  kennelSlug: string; // "EWH3", "BFMH3", etc.
  title: string;
  startDate: string; // "MM/DD/YY"
  startTime: string; // "HH:MM AM/PM" or empty
  type: string; // "Trail", "Hash Weekend", "Hash Campout"
  cost: string; // "$10", "$85", etc.
}

/** Parsed event detail from a single event page */
export interface ParsedEvent {
  title: string;
  dates: string[]; // YYYY-MM-DD format — 1 for single-day, 2+ for multi-day
  startTimes: string[]; // HH:MM per date (or empty array)
  location?: string;
  locationAddress?: string;
  locationUrl?: string;
  hares?: string;
  description?: string;
  /** Set only when the description says whether the event is dog-friendly (#4061). */
  dogFriendly?: boolean;
  cost?: string;
  kennelSlug: string;
  /** Display name of the host kennel from the detail page (e.g. "Tidewater H3").
   * Preferred over `kennelSlug` for resolver matching: hashrego slugs like
   * "TH3" collide across regions (Chicago Thirstday kennelCode=th3 vs
   * Tidewater H3 — hashrego #806). The display name is unambiguous. */
  hostKennelName?: string;
  isMultiDay: boolean;
  /**
   * Inclusive last day of a single-registration venue weekend (#1560 PR C).
   * Populated by `detectVenueWeekendEndDate` when the description mentions
   * a weekend / campout / retreat trigger word plus ≥2 weekday labels but
   * no explicit per-day dates. MadisonH3 Token Run Campout is the
   * motivating case. Single-day events leave this undefined.
   */
  endDate?: string;
  /**
   * Per-day kennel-code override (PR D.5). Populated only when the source
   * declares `kennelPatterns` AND the multi-day section parser matched one
   * of them against a day's section text (e.g. NYC 5-Boro's Friday section
   * names "GGFM Strawberry Moon Trail" → `ggfm`). Aligned with `dates` by
   * index. Entries are `undefined` for days that didn't match any pattern;
   * `splitToRawEvents` falls back to the host kennel for those days.
   */
  perDayKennelCodes?: ReadonlyArray<string | undefined>;
  /**
   * Per-day section-header title (PR E.1). Pulled from the text AFTER the
   * `WEEKDAY/Day N M/D` delimiter on the same line (`**FRIDAY 6/26 — GGFM
   * Strawberry Moon Trail**` → "GGFM Strawberry Moon Trail"). Aligned with
   * `dates` by index. Entries are `undefined` when the slice has no title
   * after the delimiter; `splitToRawEvents` falls back to
   * `"${title} (Day N)"` for those days (the pre-E.1 behavior).
   */
  perDayTitles?: ReadonlyArray<string | undefined>;
  /**
   * Per-day venue / street-address / Google-Maps URL / hares, populated by the
   * schedule-tab strategy (#875 — PGH H3 NFL Draft weekend). hashrego renders a
   * per-day `Schedule of Events` tab block (`div.schedule .tab-pane`) whose
   * venue + hares live in the page body, NOT in og:description. Aligned with
   * `dates` by index; entries are `undefined` for days the tab didn't supply.
   * `splitToRawEvents` falls back to the whole-event `location`/`hares` when a
   * per-day entry is absent.
   */
  perDayLocations?: ReadonlyArray<string | undefined>;
  perDayAddresses?: ReadonlyArray<string | undefined>;
  perDayMapsUrls?: ReadonlyArray<string | undefined>;
  perDayHares?: ReadonlyArray<string | undefined>;
}

/**
 * Parse the events index table from hashrego.com/events.
 * Table structure: #eventListTable > tbody > tr > td
 * Columns: Event Name | Type | Host Kennel | Start Date | Cost | Rego'd Hashers
 */
export function parseEventsIndex(html: string): IndexEntry[] {
  const $ = cheerio.load(html);
  const entries: IndexEntry[] = [];

  $("#eventListTable tbody tr").each((_i, row) => {
    const cells = $(row).find("td");
    if (cells.length < 6) return;

    // Col 0: Event name with link to /events/{slug}
    const eventLink = $(cells[0]).find("a");
    const href = eventLink.attr("href") || "";
    const slugMatch = href.match(/^\/events\/([^/]+)/);
    if (!slugMatch) return;
    const slug = slugMatch[1];
    const title = eventLink.text().trim();

    // Col 1: Type (Trail, Hash Weekend, etc.)
    const type = $(cells[1]).text().trim();

    // Col 2: Host Kennel with link to /kennels/{slug}/
    const kennelLink = $(cells[2]).find("a");
    const kennelHref = kennelLink.attr("href") || "";
    const kennelMatch = kennelHref.match(/^\/kennels\/([^/]+)/);
    if (!kennelMatch) return;
    const kennelSlug = kennelMatch[1];

    // Col 3: Start Date "MM/DD/YY\nHH:MM AM/PM"
    const dateCell = $(cells[3]).html() || "";
    // Date and time are separated by <br>
    const dateParts = dateCell.split(/<br\s*\/?>/i).map((s) => s.replace(/<[^>]+>/g, "").trim());
    const startDate = dateParts[0] || "";
    const startTime = dateParts[1] || "";

    // Col 4: Cost
    const cost = $(cells[4]).text().trim();

    entries.push({ slug, kennelSlug, title, startDate, startTime, type, cost });
  });

  return entries;
}

/**
 * Parse Hash Rego date "MM/DD/YY" or "MM/DD" into "YYYY-MM-DD".
 * Uses referenceYear when only MM/DD is provided.
 */
export function parseHashRegoDate(
  text: string,
  referenceYear?: number,
): string | null {
  const trimmed = text.trim();

  // MM/DD/YY or MM/DD/YYYY
  const fullMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (fullMatch) {
    const month = parseInt(fullMatch[1], 10);
    const day = parseInt(fullMatch[2], 10);
    let year = parseInt(fullMatch[3], 10);
    if (year < 100) year += 2000;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // MM/DD only — needs reference year
  const shortMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (shortMatch && referenceYear) {
    const month = parseInt(shortMatch[1], 10);
    const day = parseInt(shortMatch[2], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${referenceYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  return null;
}

/**
 * Parse Hash Rego time "HH:MM AM/PM" into 24h "HH:MM".
 *
 * Hash Rego stores times as literal strings entered by kennel mismanagement,
 * and anything between 11:00 PM and 4:00 AM is in practice a placeholder for
 * "no start time set" — kennels pick different variants ("11:59 PM" was the
 * original, but "11:45 PM" and others show up in the wild. See issue #487
 * for the EWH3 1355 case.). Real hash runs don't start in that window on
 * this platform, so the whole band is treated as absent.
 */
export function parseHashRegoTime(text: string): string | null {
  const match = text.trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[3].toUpperCase();

  if (ampm === "PM" && hours !== 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;

  if (hours >= 23 || hours < 4) return null;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Extract structured data from an event detail page.
 * The description is in the og:description meta tag (markdown-like), or in the
 * page body until the rego opens.
 * Kennel slug is in sidebar links: /kennels/{slug}/
 * The start comes from the index entry; the h4 header gives the last day.
 */
export function parseEventDetail(
  html: string,
  slug: string,
  indexEntry?: IndexEntry,
  kennelPatterns?: KennelPatternConfig,
): ParsedEvent {
  const $ = cheerio.load(html);

  // Title from <title> tag or og:title
  const ogTitle = $('meta[property="og:title"]').attr("content") || "";
  // og:title format: "MM/DD EventTitle"
  const titleFromOg = ogTitle.replace(/^\d{2}\/\d{2}\s+/, "").trim();
  let title = titleFromOg || $("title").text().trim();

  // Kennel slug from sidebar link
  const kennelLink = $('a[href^="/kennels/"]').first();
  const kennelHref = kennelLink.attr("href") || "";
  const kennelMatch = kennelHref.match(/\/kennels\/([^/]+)/);
  const kennelSlug = kennelMatch?.[1] || indexEntry?.kennelSlug || "";

  // #1669 — strip a doubled kennel-slug prefix from the title.
  // hashrego.com event slugs include the host kennel ("moa2h3-red-dress-run");
  // when a kennel admin also types the slug into the title field, the og:title
  // surfaces as "MoA2H3 MoA2H3 Red Dress Run" AND the URL slug becomes
  // "moa2h3-moa2h3-red-dress-run" (a tell-tale doubled prefix). The merge
  // pipeline picks this over the GCal SUMMARY ("MoA2H3 Red Dress Run") because
  // Hash Rego trust=8 > GCal trust=7.
  //
  // We try three sources of the kennel-prefix token in order of robustness:
  //   1. The URL slug's own doubled-prefix shape ("moa2h3-moa2h3-…") — this
  //      is the most reliable signal because the slug always carries the
  //      kennel code and the doubled shape is itself proof of the typo.
  //   2. The kennelSlug extracted from the sidebar `<a href="/kennels/X/">`
  //      — in practice often empty on the live page because the first
  //      matching link is the nav menu's `/kennels/` index page.
  //   3. indexEntry.kennelSlug (round-trip from the index table).
  //
  // The lookahead `(?=\s|$)` inside `stripDoubledKennelPrefix` prevents
  // stripping inside compound tokens ("BH3 BH3FM Trail" must NOT collapse
  // to "BH3FM Trail"). Mirrors the GCal `stripDoubledKennelPrefix` pattern
  // (PR #1458, adapter.ts:~1164) but is always-on here — Hash Rego's title
  // field is single-event scoped, so a "X X News" false positive is not a
  // realistic shape.
  const doubledSlugMatch = /^([a-z0-9]+)-\1-/i.exec(slug);
  const prefixCandidates = [
    doubledSlugMatch?.[1],
    kennelSlug,
    indexEntry?.kennelSlug,
  ].filter((s): s is string => typeof s === "string" && s.length > 0);
  for (const candidate of prefixCandidates) {
    const next = stripDoubledKennelPrefix(title, candidate);
    if (next !== title) {
      title = next;
      break;
    }
  }

  // Host Kennel display name (#806): hashrego slugs like "TH3" collide across
  // regions. The "Host Kennel:" heading is followed by an <a> to the kennel
  // profile whose link text is the display name ("Tidewater H3"). Preferring
  // this over the slug makes the resolver match the correct kennel.
  const hostKennelName = extractHostKennelName($);

  // Description from og:description meta tag
  const rawDescription = $('meta[property="og:description"]').attr("content") || "";

  // Parse structured fields from the description text
  const haresFromDescription = extractField(rawDescription, "Hare(s)") || extractField(rawDescription, "Hares");
  // Fallback: extract hares from DOM when og:description doesn't carry them
  // (#806). Detail page renders `<p><strong>Hare(s):</strong></p>` followed
  // by a sibling `<p>` with the comma/&-joined hare names.
  // Clean each candidate first, so a "TBA" in the description doesn't hide
  // real names in the DOM.
  const hares = cleanHashRegoHares(haresFromDescription) || cleanHashRegoHares(extractHaresFromDom($));
  // #1670 — strip leading markdown-bullet / repeated `$` from extracted cost.
  // Some hashrego description blocks render the cost as `* **Cost:** $10` (or
  // `- **Cost:** $10`) where `extractField`'s plain-pattern path can capture
  // residual bullet artifacts. The normalization is idempotent on clean
  // values ("$10" → "$10") and the existing index-table fallback shape.
  // Clean each candidate first, so a "$6969" in the description falls back
  // to a real index-table price.
  const cleanCost = (raw: string | undefined) =>
    cleanHashRegoCost(raw ? normalizeCostSigil(raw) : undefined);
  const cost = cleanCost(extractField(rawDescription, "Cost")) || cleanCost(indexEntry?.cost);

  // og:description-based location extraction (legacy path — only fires for
  // events whose host kennel writes labeled fields into the description).
  const descLocation = extractLocationFromDescription(rawDescription);
  const descAddress = extractAddressFromDescription(rawDescription);
  const mapsMatch = rawDescription.match(/maps\.google\.com\/maps\?q=([^)\s"]+)/);
  const descLocationUrl = mapsMatch
    ? `https://maps.google.com/maps?q=${mapsMatch[1]}`
    : undefined;

  // DOM fallback for the `.location` column (#1578). Many events publish only
  // the structured `<h4>Start Location Details</h4>` block in markup, with no
  // labeled fields in og:description — that path used to drop venue + address
  // entirely.
  const domLocation = extractLocationFromDom($);
  // Placeholders ("Start Location TBA") drop out so a real value, or another
  // source's, wins (plan section 5.6, PR A).
  const location = cleanHashRegoLocation(descLocation) || cleanHashRegoLocation(domLocation.venue);
  // An address the description labels wins, then the start block's. One found
  // loose in the text may belong to another stop of the weekend (#3938).
  const blockAddress = cleanHashRegoLocation(domLocation.address);
  const locationAddress =
    cleanHashRegoLocation(descAddress.labeled) ||
    // A note typed in the block's address line does not outrank a real address.
    addressLike(blockAddress) ||
    looseStartAddress(domLocation.venue, blockAddress, descAddress.loose) ||
    blockAddress;
  const locationUrl = descLocationUrl || domLocation.mapsUrl;

  // Per-day `Schedule of Events` tabs from the page body (#875). Empty for the
  // vast majority of events; only multi-day weekend pages carry them.
  const scheduleTabs = parseScheduleTabs($);

  // Parse dates from the description, schedule tabs, or index entry
  const {
    dates,
    startTimes,
    isMultiDay,
    endDate,
    perDayKennelCodes,
    perDayTitles: rawPerDayTitles,
    perDayLocations,
    perDayAddresses,
    perDayMapsUrls,
    perDayHares,
  } = extractDates(rawDescription, indexEntry, title, kennelPatterns, scheduleTabs, extractHeaderEndDate($, indexEntry));
  // Drop "[UPDATED]", a dated tail ("…Trail, June 4, 2026, Dupont Circle (Red
  // Line)") and a doubled year (plan section 5.6, PR A). After extractDates,
  // which reads the original title for venue-weekend words.
  title = cleanHashRegoTitle(title);
  const perDayTitles = rawPerDayTitles?.map((t) => (t ? cleanHashRegoTitle(t) : t));

  // Clean description: remove structured fields we already extracted
  const description = cleanDescription(
    REGO_OPENS_ONLY_RE.test(rawDescription.trim()) ? extractBodyDescription($) : rawDescription,
  );

  return {
    title,
    dates,
    startTimes,
    location: location || locationAddress,
    locationAddress,
    locationUrl,
    hares,
    description,
    dogFriendly: dogFriendlyStatement(description),
    cost,
    kennelSlug,
    hostKennelName,
    isMultiDay,
    endDate,
    perDayKennelCodes,
    perDayTitles,
    perDayLocations,
    perDayAddresses,
    perDayMapsUrls,
    perDayHares,
  };
}

/** The whole og:description until the rego opens: "Rego opens 01/01 12:00 AM EST". */
const REGO_OPENS_ONLY_RE = /^rego opens [\d/]+ [\d:]+ [AP]M(?: \S+)?$/i;

/**
 * Description text from the page body: the blurb, then optional "Theme:" and
 * "Stuff to Bring:" fields. Until the rego opens, this is the only place that
 * has it (#3510). Used for the description alone: the other fields have their
 * own place on the page, and prose here ("WHERE: We have a hotel takeover…")
 * must not replace them.
 */
function extractBodyDescription($: cheerio.CheerioAPI): string {
  // The page carries the text twice, for wide and narrow screens; this is the wide one.
  const body = $(".half-size.pull-left.hidden-xs").first().html() ?? "";
  return stripHtmlTags(body, "\n").replace(/^(Theme|Stuff to Bring):\s+/gm, "$1: ");
}

/** "07/09 12:00 PM to 07/11 06:00 PM": start date, end date, end time. */
const HEADER_RANGE_RE = /^(\d{1,2}\/\d{1,2}) \d{1,2}:\d{2} [AP]M to (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M)$/i;

/** An end before this hour belongs to the night before, not to a new day. */
const HEADER_DAY_START = "06:00";

/** Longer ranges are read as a typo. The longest live one was a 9-day tour. */
const MAX_HEADER_RANGE_DAYS = 14;

/**
 * Inclusive last day (YYYY-MM-DD) from the page header, which reads
 * `<h4><strong>07/09 12:00 PM</strong> to <strong>07/11 06:00 PM</strong></h4>`.
 * The end is optional. Returns the start date for an event that ends the same
 * day, and undefined when the header gives no end or disagrees with the index.
 */
function extractHeaderEndDate($: cheerio.CheerioAPI, indexEntry?: IndexEntry): string | undefined {
  const startDate = parseHashRegoDate(indexEntry?.startDate ?? "");
  if (!startDate) return undefined;

  const range = $("h4")
    .toArray()
    .map((heading) => HEADER_RANGE_RE.exec($(heading).text().replaceAll(/\s+/g, " ").trim()))
    .find((match) => match !== null);
  if (!range) return undefined;

  const [, start, end, endTime] = range;
  const startYear = Number.parseInt(startDate.slice(0, 4), 10);
  if (parseHashRegoDate(start, startYear) !== startDate) return undefined;
  const endDate = parseHashRegoDate(end, startYear);
  if (!endDate) return undefined;

  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  let endMs = Date.parse(`${bumpYearIfBefore(endDate, startDate)}T00:00:00Z`);
  const endsBeforeDawn = (parse12HourTime(endTime) ?? HEADER_DAY_START) < HEADER_DAY_START;
  if (endsBeforeDawn && endMs > startMs) endMs -= MS_PER_DAY;
  const isPlausible = endMs - startMs <= MAX_HEADER_RANGE_DAYS * MS_PER_DAY;
  return isPlausible ? isoUtcDate(new Date(endMs)) : undefined;
}

/**
 * Extract the Host Kennel display name from the "Host Kennel:" block.
 *
 * Layout (profile-box):
 *   <h4>Host Kennel:</h4>
 *   <div class="half-size pull-left"><a href="/kennels/SLUG/"><img/></a></div>
 *   <div class="half-size pull-right">
 *     <p><strong><a href="/kennels/SLUG/">Display Name</a></strong></p>
 *
 * Walks forward from the heading through following siblings, returning the
 * first non-empty kennel-link text. Skips the image-wrapping `<a>` whose
 * text is empty.
 */
function extractHostKennelName($: cheerio.CheerioAPI): string | undefined {
  const heading = $("h4")
    .filter((_, el) => /host\s+kennel/i.test($(el).text()))
    .first();
  if (heading.length === 0) return undefined;
  // Scan forward until the next heading (h1–h6) so a DOM reshuffle can't
  // bind an unrelated kennel link further down the page.
  for (const sibling of heading.nextAll().toArray()) {
    if (/^h[1-6]$/i.test(sibling.tagName ?? "")) break;
    const text = $(sibling).find('a[href^="/kennels/"]').first().text().trim();
    if (text.length > 0) return text;
  }
  return undefined;
}

/**
 * Extract hares from the detail-page DOM when `Hare(s):` is missing from
 * og:description. Layout: `<strong>Hare(s):</strong>` inside a `<p>`,
 * followed by a sibling `<p>` with the comma/&-joined names. See #806.
 *
 * The page emits the Hare(s) block twice (responsive LG/XS variants); we scan
 * all matches and return the first that has a non-label sibling `<p>`, so a
 * DOM reshuffle that leaves the first block empty still finds the value.
 */
function extractHaresFromDom($: cheerio.CheerioAPI): string | undefined {
  const labels = $("strong")
    .filter((_, el) => /^\s*hare\(?s\)?:?\s*$/i.test($(el).text()))
    .toArray();
  for (const el of labels) {
    const labelP = $(el).closest("p");
    const valueP = labelP.nextAll("p").first();
    if (valueP.length === 0) continue;
    // Skip if the "value" paragraph is itself another field label —
    // `<p><strong>Shiggy:</strong></p>` directly following an empty hare
    // block, where the inner <strong> ends with ":". Narrowed from "any
    // <strong>" to "label-shaped <strong>" so kennels that format hare
    // names with inline bold (e.g., `<p><strong>Slip'n'Ride</strong>,
    // Whip It Out</p>`) still parse. (Codex PR #1626 review)
    const innerStrongs = valueP.find("strong");
    if (innerStrongs.length > 0 && innerStrongs.toArray().every(
      (s) => /:\s*$/.test($(s).text()),
    )) continue;
    const text = valueP.text().replaceAll(/\s+/g, " ").trim();
    if (text.length > 0) return text;
  }
  return undefined;
}

/**
 * Extract venue + address + maps URL from the "Start Location Details" block in
 * the `.location` column (#1578). Most hashrego events render their
 * location DOM-only — og:description carries the event blurb, not labeled
 * `Location:` fields — so without this fallback we drop venue/address entirely.
 *
 * Layout:
 *   <div class="col-sm-6 location">
 *     <h4 class="text-center"><strong>Start Location Details</strong></h4>
 *     <div class="tab-content">
 *       <div class="tab-pane active" id="location">
 *         <p>West Park</p>                              ← venue (no <a>)
 *         <p><a href="//maps.google.com/maps?q=215 Chapin St, …">…</a></p>
 *       </div>
 *     </div>
 *   </div>
 *
 * When the event also lists a hotel, the column's `<h4>` reads "Location
 * Details" and the start pane opens with `<label>Start Location Details:</label>`
 * (#3554). The scope is then that pane, so the hotel pane beside it is not read.
 *
 * Returns the first non-empty text `<p>` without a maps link as `venue`, the
 * first `<p>` whose `<a>` points at `maps.google.com/maps?q=` as `address`
 * (the link text), and the absolute URL as `mapsUrl`. Empty/missing fields
 * are returned undefined so callers can mix with og:description-derived
 * values.
 */
function extractLocationFromDom(
  $: cheerio.CheerioAPI,
): { venue?: string; address?: string; mapsUrl?: string } {
  const heading = $("h4, label")
    .filter((_, el) => /Start\s+Location\s+Details/i.test($(el).text()))
    .first();
  if (heading.length === 0) return {};

  const column = heading.closest(".tab-pane, .location, .col-sm-6").first();
  const scope = column.length > 0 ? column : heading.parent();

  let venue: string | undefined;
  let address: string | undefined;
  let mapsUrl: string | undefined;

  scope.find("p").each((_i, el) => {
    const $p = $(el);
    const text = $p.text().replaceAll(/\s+/g, " ").trim();
    if (!text) return;
    const mapsAnchor = $p
      .find("a")
      .filter((_j, a) => /maps\.google\.com\/maps\?q=/i.test($(a).attr("href") || ""))
      .first();
    if (mapsAnchor.length > 0) {
      if (!address) address = text;
      if (!mapsUrl) {
        const href = mapsAnchor.attr("href") || "";
        // Normalize protocol-relative `//maps.google.com/…` to https://.
        mapsUrl = href.startsWith("//") ? `https:${href}` : href;
      }
    } else if (!venue) {
      venue = text;
    }
  });

  return { venue, address, mapsUrl };
}

/**
 * A street line only when it reads like an address (a number, or "Town, ST").
 * Organisers also type notes there ("Provided upon paying rego"), which merge
 * would show as the address and geocode.
 */
function addressLike(value: string | undefined): string | undefined {
  return value && /[\d,]/.test(value) ? value : undefined;
}

/**
 * An address found loose in the description, unless the start block says the
 * start isn't announced ("Start Location TBA"). Then a loose address is not the
 * start either: it is usually a mailing address for payment.
 */
function looseStartAddress(
  blockVenue: string | undefined,
  blockAddress: string | undefined,
  loose: string | undefined,
): string | undefined {
  const startUnannounced = blockVenue !== undefined && !cleanHashRegoLocation(blockVenue) && !addressLike(blockAddress);
  return startUnannounced ? undefined : cleanHashRegoLocation(loose);
}

/**
 * Per-day location/hares for a multi-day row (#875). Prefers the schedule-tab
 * per-day values when present, falling back to the whole-event values so events
 * without per-day tabs (every existing multi-day kennel) behave identically.
 */
function perDayLocationFields(
  parsed: ParsedEvent,
  i: number,
): { location?: string; locationStreet?: string; locationUrl?: string; hares?: string } {
  const dayVenue = parsed.perDayLocations?.[i];
  const dayStreet = parsed.perDayAddresses?.[i];
  const dayMapsUrl = parsed.perDayMapsUrls?.[i];
  // When the day has its OWN venue/street, do NOT inherit the umbrella's maps URL
  // — that would pin this day's geocoding to a different venue (Codex P2). Use
  // the day's own maps URL (or none, letting the street geocode). Only days with
  // no per-day location at all fall back to the whole-event values.
  const hasDayLocation = dayVenue !== undefined || dayStreet !== undefined;
  const dayHares = parsed.perDayHares?.[i];
  // Placeholders are dropped only after the fallback choice (PR A): a day
  // whose tab says "Where: TBD" has its own (unknown) venue and must not
  // inherit the umbrella's, and likewise a "Hares: TBA" day.
  return {
    location: hasDayLocation ? cleanHashRegoLocation(dayVenue) : parsed.location,
    // The street address goes to `locationStreet`, which the event page shows
    // and geocodes; as `locationUrl` it was never shown as an address (#3629).
    // Not when the venue line already is that address (no venue was given).
    locationStreet: addressLike(
      cleanHashRegoLocation(
        hasDayLocation || parsed.location === parsed.locationAddress ? dayStreet : parsed.locationAddress,
      ),
    ),
    locationUrl: dayMapsUrl ?? (hasDayLocation ? undefined : parsed.locationUrl),
    hares: dayHares === undefined ? parsed.hares : cleanHashRegoHares(dayHares),
  };
}

/**
 * Split a parsed event into per-day RawEventData entries.
 * For single-day events, returns one entry.
 * For multi-day events, returns one per date with seriesId set.
 */
export function splitToRawEvents(
  parsed: ParsedEvent,
  slug: string,
  hostKennelCode?: string,
): RawEventData[] {
  const hashRegoUrl = `${BASE_URL}/events/${slug}`;
  // R4: when the scrape pipeline maps the Hash Rego account to a kennel, file
  // the event under that kennelCode. Without a mapping (ad-hoc scripts, an
  // account linked to two kennels) fall back to the host display name, which
  // the global resolver matches through aliases.
  const hostKennelTag = hostKennelCode ?? (parsed.hostKennelName || parsed.kennelSlug);
  const externalLinks = [{ url: hashRegoUrl, label: "Hash Rego" }];
  /** What the page says once and means for every day. */
  const wholeEvent = {
    description: parsed.description,
    ...(parsed.dogFriendly !== undefined && { dogFriendly: parsed.dogFriendly }),
  };

  if (!parsed.isMultiDay || parsed.dates.length <= 1) {
    // Single-day event — or a venue-weekend campout that registers as ONE
    // row but spans multiple days (#1560 PR C — MadisonH3 Token Run). The
    // venue-weekend branch surfaces `parsed.endDate`; the merge pipeline
    // writes it onto the canonical Event so the UI renders the
    // date-range pill without the "+ N trails" expansion (no children).
    const date = parsed.dates[0];
    if (!date) return [];
    const { location, locationStreet, locationUrl, hares } = perDayLocationFields(parsed, 0);

    return [
      {
        date,
        kennelTags: [hostKennelTag],
        title: parsed.title,
        ...wholeEvent,
        // #1126 — Hash Rego publishes a per-event registration cost ("$10");
        // surface it onto Event.cost (merge maps RawEventData.cost). undefined
        // when the source has no cost (tri-state: preserve existing).
        cost: parsed.cost,
        hares,
        location,
        ...(locationStreet ? { locationStreet } : {}),
        locationUrl,
        startTime: parsed.startTimes[0] || undefined,
        sourceUrl: hashRegoUrl,
        externalLinks,
        ...(parsed.endDate && parsed.endDate !== date ? { endDate: parsed.endDate } : {}),
      },
    ];
  }

  // Multi-day event. Two emission shapes:
  //
  //   (1) No per-day kennel override on Day 1 — Day 1 IS the parent. The
  //       earliest day carries the umbrella title (no "(Day N)" suffix)
  //       and the inclusive `endDate`. Later days are children with the
  //       "(Day N)" suffix. This is the original PR B behavior, used by
  //       campouts where every day's section text resolves to the host
  //       kennel (or where the source declares no `kennelPatterns`).
  //
  //   (2) Day 1 has a per-day kennel override different from host (PR D.5
  //       — NYC 5-Boro Friday is GGFM, not the umbrella's host NYCH3).
  //       We prepend a SYNTHETIC parent row on Day 1's date, tagged with
  //       the host kennel. Day 1 then becomes a regular child with its
  //       GGFM tag, alongside the other day-children. This shape lets
  //       cross-source dedup work: HashNYC's standalone Friday GGFM row
  //       merges into the GGFM child via the same-day matcher, instead
  //       of producing a duplicate canonical Event.
  //
  // The parent always stays on the host kennel — the umbrella belongs to
  // whoever registered it on hashrego, not to a single day.
  const seriesId = slug; // Use the Hash Rego slug as series identifier
  const lastDate = parsed.endDate ?? parsed.dates.at(-1);
  const day1Code = parsed.perDayKennelCodes?.[0];
  // Compare the Day-1 override (a lowercase kennelCode from kennelPatterns:
  // "ggfm", "nych3", …) against the host's kennelCode. With an account mapping
  // both sides are kennelCodes. Without one, the account slug is the closest
  // stand-in (PR #1667): the display name ("NYC H3") never equals a code, so
  // comparing against it would add a spurious synthetic parent.
  const hostCodeForCompare = (hostKennelCode ?? parsed.kennelSlug).toLowerCase();
  const needsSyntheticParent =
    day1Code !== undefined && day1Code.toLowerCase() !== hostCodeForCompare;

  const buildChild = (date: string, i: number): RawEventData => {
    const dayLabel = `Day ${i + 1}`;
    const perDayCode = parsed.perDayKennelCodes?.[i];
    // PR E.1: prefer the section-header title from the source description
    // ("Strawberry Moon Trail" — already kennel-prefix-stripped by
    // `parseDayHeaderSections` when a matching kennel pattern was hit, per
    // PR E.2) over the legacy "(Day N)" suffix. The suffix remains the
    // fallback when the description had no parseable section title.
    const sectionTitle = parsed.perDayTitles?.[i];
    const childTitle = sectionTitle ?? `${parsed.title} (${dayLabel})`;
    const { location, locationStreet, locationUrl, hares } = perDayLocationFields(parsed, i);
    return {
      date,
      kennelTags: [perDayCode ?? hostKennelTag],
      title: childTitle,
      ...wholeEvent,
      // #1126 — cost is a single registration fee for the whole series, so it
      // lives on the parent/umbrella row only, NOT repeated onto each day
      // (which would read as "$N per day").
      hares,
      location,
      ...(locationStreet ? { locationStreet } : {}),
      ...(locationUrl ? { locationUrl } : {}),
      startTime: parsed.startTimes[i] || undefined,
      sourceUrl: hashRegoUrl,
      externalLinks,
      seriesId,
    };
  };

  if (needsSyntheticParent) {
    // Shape (2): synthetic host-kennel parent + N children.
    // Parent carries the umbrella description but NO per-day fields (hares,
    // location, startTime) — those belong to the day's child row. Without
    // this split, the merge pipeline's same-day matcher would absorb the
    // parent into a sibling event using its hares/startTime.
    const parent: RawEventData = {
      date: parsed.dates[0],
      kennelTags: [hostKennelTag],
      title: parsed.title,
      ...wholeEvent,
      cost: parsed.cost, // #1126 — umbrella registration cost on the parent
      sourceUrl: hashRegoUrl,
      externalLinks,
      seriesId,
      seriesParent: true,
      endDate: lastDate,
    };
    return [parent, ...parsed.dates.map((date, i) => buildChild(date, i))];
  }

  // Shape (1): Day 1 doubles as parent (original PR B behavior).
  return parsed.dates.map((date, i) => {
    if (i === 0) {
      // #875 — the Day-1 parent also carries that day's per-day venue/hares
      // (e.g. NFL Draft Wednesday = Hop's Place / Darkside H3), not just the
      // umbrella defaults.
      const { location, locationStreet, locationUrl, hares } = perDayLocationFields(parsed, 0);
      return {
        date,
        kennelTags: [hostKennelTag],
        title: parsed.title,
        ...wholeEvent,
        cost: parsed.cost, // #1126 — registration cost on the Day-1 parent
        hares,
        location,
        ...(locationStreet ? { locationStreet } : {}),
        ...(locationUrl ? { locationUrl } : {}),
        startTime: parsed.startTimes[0] || undefined,
        sourceUrl: hashRegoUrl,
        externalLinks,
        seriesId,
        seriesParent: true,
        endDate: lastDate,
      };
    }
    return buildChild(date, i);
  });
}

// ── Internal helpers ──

/** A sentence with its closing mark, so a question can be told from an answer. */
const SENTENCE_RE = /[^.!?\n]+[.!?]?/g;

/**
 * "Sorry, but this is not a dog-friendly event." or "Dog Friendly: Yes" (#4061).
 * Only a statement that uses the words counts: a question ("Dog friendly?") and
 * talk about dogs ("As much as we love pups, …") answer nothing, and statements
 * that disagree leave it open.
 */
function dogFriendlyStatement(description: string | undefined): boolean | undefined {
  const verdicts = new Set(
    (description?.match(SENTENCE_RE) ?? [])
      .filter((sentence) => /\bdog[- ]friendly\b/i.test(sentence) && !sentence.endsWith("?"))
      .map((sentence) => dogFriendlyFrom(sentence)),
  );
  const [verdict] = verdicts;
  return verdicts.size === 1 && verdict !== null ? verdict : undefined;
}

/**
 * Strip a doubled kennel-slug prefix from a title (#1669).
 *
 * "MoA2H3 MoA2H3 Red Dress Run" + slug "moa2h3" → "MoA2H3 Red Dress Run"
 * "BFM BFM Annual Hash"         + slug "bfm"    → "BFM Annual Hash"
 *
 * Case-insensitive match. The first token's typed casing is preserved.
 * Whitespace-token boundary ("BH3 BH3FM Trail" must NOT collapse to
 * "BH3FM Trail") is enforced by tokenizing on `\s+` instead of using a
 * dynamic regex with interpolated slug — that pattern trips Codacy /
 * opengrep's `detect-non-literal-regexp` as a false-positive (slug is
 * pre-escaped, but the suppression dance is brittle across linters).
 * Procedural string ops are both safer and clearer here (cf. memory
 * `feedback_sonar_s5852_procedural_over_regex.md`).
 *
 * Returns the original title untouched when there's no kennel slug
 * available, no doubled prefix is present, or the second token differs
 * from the first in any character beyond the slug length.
 */
export function stripDoubledKennelPrefix(
  title: string,
  kennelSlug: string,
): string {
  if (!kennelSlug || !title) return title;
  const tokens = title.split(/\s+/);
  if (tokens.length < 2) return title;
  const slugLower = kennelSlug.toLowerCase();
  if (
    tokens[0].toLowerCase() !== slugLower
    || tokens[1].toLowerCase() !== slugLower
  ) {
    return title;
  }
  // Drop the second occurrence; preserve tokens[0]'s typed casing. The
  // tokenization on `\s+` collapses arbitrary internal whitespace runs
  // back to single spaces, which is the right shape for a title.
  return [tokens[0], ...tokens.slice(2)].join(" ").trim();
}

/** Extract a **Field:** value from markdown-like text */
function extractField(text: string, fieldName: string): string | undefined {
  // Match both **Field:** and **Field: ** patterns
  const pattern = new RegExp(
    `\\*\\*${escapeRegExp(fieldName)}:?\\*\\*:?\\s*(.+?)(?:\\n|$)`,
    "i",
  );
  const match = text.match(pattern);
  if (match) return match[1].trim();

  // Also match plain "Field: value" (no bold)
  const plainPattern = new RegExp(
    `(?:^|\\n)\\s*${escapeRegExp(fieldName)}:?\\s+(.+?)(?:\\n|$)`,
    "i",
  );
  const plainMatch = text.match(plainPattern);
  return plainMatch ? plainMatch[1].trim() : undefined;
}

/** Extract location from "Where:" field in description */
function extractLocationFromDescription(text: string): string | undefined {
  return extractField(text, "Where");
}

/** Extract address from description (Google Maps URL or address line).
 *  Two-pass: find the label heading, then apply ADDRESS_RE to the slice
 *  after it. Gated by a leading street number and a trailing `STATE ZIP`
 *  pair — the street-suffix whitelist was a loose heuristic that both
 *  SonarCloud (S5843 complexity) and Codacy (non-literal RegExp) rejected. */
const ADDRESS_RE = /((?<!\d:?)\d+\s+[\w\s.,]+?\s+[A-Z]{2}\s*\d{5})/i;
// Line-bound label so we don't match "Parking Location:" mid-prose, but
// allows the address on the same line after the colon (inline) OR on the
// next line. Strip the `[\r\n]`-required version missed `Location: 123 Main`.
const LOCATION_LABEL_RE =
  /(?:^|[\r\n])\s*(?:Location\s+of\s+event|On-?On|Location|Where|Start\s+Location)\s*:?\s*/i;

function extractAddressFromDescription(text: string): { labeled?: string; loose?: string } {
  // Prefer the address under a "Location of event" / "Location" / "On-On" /
  // "Where" heading so multi-address descriptions (e.g. a Parking block +
  // the actual start location — #806) don't pick the wrong one.
  const labelMatch = LOCATION_LABEL_RE.exec(text);
  let later: string | undefined;
  if (labelMatch) {
    const afterLabel = text.slice(labelMatch.index + labelMatch[0].length);
    // Labelled means in the label's own paragraph (#3938).
    const labeled = ADDRESS_RE.exec(afterLabel.split(/\n\s*\n/)[0]);
    if (labeled) return { labeled: labeled[1].trim() };
    later = ADDRESS_RE.exec(afterLabel)?.[1].trim();
  }
  return { loose: later ?? ADDRESS_RE.exec(text)?.[1].trim() };
}

/** Generate all YYYY-MM-DD date strings in a range (inclusive). */
function generateDatesInRange(startDate: Date, endDate: Date): string[] {
  const dates: string[] = [];
  const current = new Date(startDate);
  while (current <= endDate) {
    dates.push(isoUtcDate(current));
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
}

/** Extract start times ("7:00 show") from description text, in order. */
function extractPerDayStartTimes(description: string): string[] {
  const startTimes: string[] = [];
  const timePatterns = description.matchAll(
    /(\d{1,2}):(\d{2})\s+(show|go|start)/gi,
  );
  for (const tm of timePatterns) {
    const h = parseInt(tm[1], 10);
    const min = parseInt(tm[2], 10);
    const adjustedH = h < 12 && h >= 1 && h <= 9 ? h + 12 : h;
    startTimes.push(
      `${String(adjustedH).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
    );
  }
  return startTimes;
}

/**
 * One start time per date, "" when unknown. The index start time belongs to the
 * index date only (#3510, #3548). Any other day without its own time takes the
 * first one the page lists, if any.
 */
function fillStartTimes(
  dates: string[],
  listedTimes: ReadonlyArray<string | undefined>,
  indexEntry: IndexEntry,
): string[] {
  const indexDate = parseHashRegoDate(indexEntry.startDate);
  const indexTime = parseHashRegoTime(indexEntry.startTime);
  const firstListed = listedTimes.find(Boolean) ?? "";
  return dates.map((date, i) =>
    listedTimes[i] || (date === indexDate && indexTime) || firstListed,
  );
}

/**
 * Match per-day section headers in two shapes (one regex each to stay
 * under Sonar S5843 complexity 20; combining both forms into a single
 * alternation pushed complexity to ~24).
 *
 * 1. `**DAY 1 1/15 —**`, `Day 2: 2/16`, `Day 3 1/17` (the original
 *    PR B pattern for events that use a `Day N` ordinal).
 * 2. `**FRIDAY 6/26 — title**`, `**Saturday 6/27 — title**` (PR D —
 *    needed for NYC H3 5-Boro Pub Crawl which numbers days by
 *    weekday name instead of `Day N`).
 *
 * Both regexes share capture-group positions for month + day so the caller
 * treats them uniformly:
 *   - DAY_NUMBER_HEADER_RE: m[1] = month, m[2] = day
 *   - WEEKDAY_HEADER_RE:    m[1] = weekday word (validated via WEEKDAY_NAMES),
 *                            m[2] = month, m[3] = day
 *
 * The separator after the leading token is `(?::|\s)` — exactly one
 * colon-or-whitespace char — then `\s*` for trailing whitespace. The
 * original `\s*:?\s*` form had overlapping `\s` quantifiers around an
 * optional `:` that Sonar S5852 flagged as ReDoS-prone (memory
 * `feedback_sonar_s5852_false_positives.md`); this form has no `\s*`
 * adjacent to another `\s` quantifier.
 *
 * **WEEKDAY_HEADER_RE is intentionally strict** (Codex review on PR D).
 * Hash Rego descriptions are user-authored prose, so an unanchored weekday
 * regex like `\bFRIDAY 6/26\b` would match free-form text such as
 * `"Friday 4/3 trail, Saturday 4/4 brunch"` and bogusly emit a multi-day
 * series for any event whose blurb happens to mention two weekday-form
 * date references. We require the weekday be preceded by a markdown bold
 * marker `**` AND followed by a delimiter (em-dash, hyphen, en-dash, or
 * colon) after the M/D — the actual section-header shape used by NYC
 * 5-Boro and other Hash Rego campouts. The Day-form is more constrained
 * by its `Day N` literal, so it stays anchored on `\b`.
 *
 * **Two-step weekday matching** (Sonar S5843, Gemini review): the prior
 * inline alternation `(?:MON(?:DAY)?|TUES?(?:DAY)?|WED(?:NESDAY)?|...)`
 * pushed regex complexity to 32 (limit 20) AND silently dropped common
 * three-letter abbreviations like `THU` and `TUE`. Capture a generic 3-9
 * letter word and validate it against `WEEKDAY_NAMES` in JS — drops
 * complexity to ~8 AND covers every common abbreviation
 * (`MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY`).
 */
const DAY_NUMBER_HEADER_RE = /\bDay\s+\d{1,2}(?::|\s)\s*(\d{1,2})\/(\d{1,2})\b/gi;
// Two Sonar gotchas the obvious forms trip:
//   - `[A-Za-z]` is redundant under the `/i` flag (S5869 — `a-z` is a
//     visual duplicate of `A-Z` after case folding). Use `[A-Z]` alone.
//   - Em-dash (U+2014) + en-dash (U+2013) in the SAME class trigger
//     S5869 ("visually identical chars"). Drop en-dash — real Hash Rego
//     section headers use em-dash exclusively (verified against NYC
//     5-Boro 2026 and BAWC5 prod fixtures). Char-class form keeps S6035
//     ("alternation should be a char class") happy.
const WEEKDAY_HEADER_RE = /\*\*\s*([A-Z]{3,9})(?::|\s)\s*(\d{1,2})\/(\d{1,2})\s*[-—:]/gi;
const WEEKDAY_NAMES: ReadonlySet<string> = new Set([
  "mon", "monday",
  "tue", "tues", "tuesday",
  "wed", "weds", "wednesday",
  "thu", "thur", "thurs", "thursday",
  "fri", "friday",
  "sat", "saturday",
  "sun", "sunday",
]);

/**
 * Parse per-day section headers from a Hash Rego event description (used
 * for multi-day events like NYC H3 5-Boro Pub Crawl whose description
 * carries `**DAY 1 1/15 —** ...` / `**DAY 2 1/16 —** ...` blocks instead
 * of a `MM/DD HH:MM PM to MM/DD HH:MM PM` range — #1560 PR B).
 *
 * Returns `[]` for < 2 matches (avoids false positives where the
 * description happens to mention a single "Day 1" but doesn't describe
 * a multi-day event). Output is sorted by date ascending.
 *
 * `startDateStr` is the full YYYY-MM-DD anchor from the event index
 * (parsed via `parseHashRegoDate(indexEntry.startDate)`). It serves both
 * as the year source AND the year-rollover detector: when a parsed M/D
 * is chronologically BEFORE the anchor, that day belongs to the
 * following year (NYE campouts: `**DAY 1 12/31 —**`, `**DAY 2 1/1 —**`
 * starts in year N and finishes in N+1 — Gemini review on PR #1630).
 */
/** First `HH:MM show/go/start` pattern in a slice, normalized to a 24h
 *  string. Returns `undefined` when no time is present in the slice. Same
 *  AM-bias adjustment as `extractPerDayStartTimes` (1–9 → +12 hours;
 *  hashrego writes evening times bare like "7:00 show"). */
function extractFirstTimeFromSlice(slice: string): string | undefined {
  const tm = /(\d{1,2}):(\d{2})\s+(show|go|start)/i.exec(slice);
  if (!tm) return undefined;
  const h = Number.parseInt(tm[1], 10);
  const min = Number.parseInt(tm[2], 10);
  const adjustedH = h < 12 && h >= 1 && h <= 9 ? h + 12 : h;
  return `${String(adjustedH).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/**
 * Extract a per-day section-header title from the slice immediately after
 * a `WEEKDAY/Day N M/D` header match (PR E.1).
 *
 * Real Hash Rego section headers look like
 *   `**FRIDAY 6/26 — GGFM Strawberry Moon Trail**`
 * Our `WEEKDAY_HEADER_RE` consumes up through the trailing dash (`—`), so
 * the slice handed to this helper starts with " GGFM Strawberry Moon Trail**\n..."
 * The title is everything up to the first closing `**` or first newline,
 * whichever comes first. Trailing punctuation (commas, periods, em-dashes)
 * is stripped so we don't render "Strawberry Moon Trail." with a dangling dot.
 *
 * Returns `undefined` when:
 *   - The slice has no title text on the header line
 *     (e.g. `**DAY 1 12/30 —**\nblurb...`)
 *   - The header is a `shape: "day-number"` form WITHOUT a trailing
 *     delimiter (e.g. legacy `Day 1 3/21 evening run` — no `—`/`:`).
 *     In that case the trailing text is description content, not a
 *     title, and emitting it as `Event.title` would rewrite the title
 *     on every existing such row (CodeRabbit PR #1697 review).
 *
 * The caller falls back to the legacy `"${title} (Day N)"` form on
 * undefined.
 */
function extractSectionTitle(
  slice: string,
  shape: "day-number" | "weekday",
): string | undefined {
  // The two header shapes hand us slices with different leading structure:
  //
  //   - WEEKDAY_HEADER_RE consumes `\s*[-—:]` so the slice STARTS with
  //     the title text directly (no leading delimiter remains).
  //   - DAY_NUMBER_HEADER_RE ends at `\b` after the day digit, so the
  //     slice MAY start with ` — title…` (delimited title present) OR
  //     ` evening run…` (no delimiter; trailing text is description).
  //
  // For day-number forms, REQUIRE an explicit leading delimiter — without
  // it, treat the slice as having no title and let the caller fall back
  // to the legacy `(Day N)` suffix. This preserves backward-compatibility
  // for descriptions that use `Day 1 3/21 evening run` as plain prose.
  let trimmed = slice.replace(/^\s+/, "");
  if (shape === "day-number") {
    if (!/^[-—–:]/.test(trimmed)) return undefined;
  }
  trimmed = trimmed.replace(/^[-—–:]+/, "").replace(/^\s+/, "");
  // Take up to the first closing `**` (markdown bold) or newline, whichever
  // comes first. We deliberately use indexOf for `**` rather than a regex
  // character class — Gemini PR #1697 caught that `/[*\n]/` would match a
  // SINGLE `*`, so a title with markdown emphasis like "GGFM *Strawberry*
  // Moon Trail**" would truncate at the first inline asterisk. indexOf
  // matches the literal closing-bold pair.
  const starsIdx = trimmed.indexOf("**");
  const newlineIdx = trimmed.indexOf("\n");
  // Pick the earliest terminator. Sonar S3358 doesn't like the chained-ternary
  // form; build a candidate list and take the min, treating "missing" as
  // `Infinity` so it loses any actual hit.
  const candidates = [starsIdx, newlineIdx].filter((i) => i !== -1);
  const endIdx = candidates.length === 0 ? -1 : Math.min(...candidates);
  const raw = endIdx === -1 ? trimmed : trimmed.slice(0, endIdx);
  // Drop trailing whitespace + trailing punctuation runs (`.`, `,`, `;`,
  // `:`, `—`, `–`, `-`). Procedural strip rather than a regex with `\s`
  // inside a char class with `+$` — Sonar S5852 false-positives that shape
  // as ReDoS-prone (memory: `feedback_sonar_s5852_procedural_over_regex`).
  // Stops short of full sentence-end stripping so titles like "Pub Crawl!"
  // keep the bang.
  let cleaned = raw.trim();
  while (cleaned.length > 0 && isTrailingPunct(cleaned.at(-1) ?? "")) {
    cleaned = cleaned.slice(0, -1);
  }
  cleaned = cleaned.trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/** Trailing-punctuation set used by `extractSectionTitle`'s procedural strip. */
const TRAILING_PUNCT_CHARS: ReadonlySet<string> = new Set([
  ".", ",", ";", ":", "—", "–", "-",
]);
function isTrailingPunct(ch: string): boolean {
  return TRAILING_PUNCT_CHARS.has(ch);
}

/** One per-day entry from `parseDayHeaderSections`. */
export interface DayHeaderSection {
  date: string;        // YYYY-MM-DD
  startTime?: string;  // HH:MM (24h) — undefined when the slice has no `show/go/start` time
  /**
   * Per-day kennel override (PR D.5). Set when the section's text matches
   * one of the source's `kennelPatterns` (e.g. NYC 5-Boro's Friday section
   * names "GGFM Strawberry Moon Trail" → `ggfm`). Undefined when no
   * pattern matched; the caller falls back to the host kennel.
   */
  kennelCode?: string;
  /**
   * Per-day section-header title (PR E.1). The text on the header line
   * AFTER the trailing dash/colon delimiter, before the closing `**` or
   * the end-of-line — e.g. `"GGFM Strawberry Moon Trail"` for
   * `**FRIDAY 6/26 — GGFM Strawberry Moon Trail**`. Undefined when the
   * header line carries no title (e.g. `**DAY 1 12/30 —**` followed by
   * a blank line); the caller falls back to `"${title} (Day N)"`.
   */
  sectionTitle?: string;
}

/**
 * Per-day kennel-attribution config (PR D.5). Hash Rego sources can
 * declare patterns that override the day's `kennelTags` when matched
 * against the section text between two day-headers.
 *
 * Stored as `[regexSource, kennelCode]` tuples on `Source.config.kennelPatterns`.
 * Compiled once per scrape via `compileKennelPatterns`. Patterns are
 * unanchored and case-insensitive. First-match wins.
 */
export type KennelPatternConfig = ReadonlyArray<readonly [string, string]>;

/**
 * Compiled form of one source-configured kennel pattern. We hold the
 * compiled regex (unanchored, case-insensitive) and the kennelCode it
 * resolves to. The strip site enforces "anchored at start" via
 * `m.index === 0` rather than building a second anchored regex — that
 * avoids a `new RegExp(<interpolated>, …)` call at the strip site, which
 * Codacy/Opengrep flags as a ReDoS surface even though our sources are
 * operator-curated (PR E #1697 review).
 *
 * The implicit precondition for the `m.index === 0` check is that the
 * caller has already left-trimmed the title — see `extractSectionTitle`,
 * which strips leading whitespace + delimiter runs before this is reached.
 */
interface CompiledKennelPattern {
  readonly re: RegExp;
  readonly code: string;
}

/**
 * Compile per-day kennel patterns. **Fail-soft**: invalid regex sources are
 * dropped with a `console.warn` rather than thrown — a single typo in source
 * config must not strip enriched multi-day behavior from an entire scrape
 * (Codex review on PR D). Returns `undefined` when nothing compiled cleanly.
 *
 * Each pattern is compiled ONCE per scrape (not once per child title) with
 * the `i` flag so casing is consistent. Consumers use the unanchored regex
 * for both body-text scanning AND leading-kennel-name stripping — the
 * latter enforces anchoring via `m.index === 0`.
 */
function compileKennelPatterns(
  patterns: KennelPatternConfig | undefined,
): ReadonlyArray<CompiledKennelPattern> | undefined {
  if (!patterns || patterns.length === 0) return undefined;
  const compiled: CompiledKennelPattern[] = [];
  for (const [src, code] of patterns) {
    try {
      // Each source is ReDoS-validated via `safe-regex2` (below) before
      // being kept. Invalid or unsafe patterns are dropped fail-soft with
      // a console.warn so a single typo in source config can't strip
      // enriched multi-day behavior from the whole scrape (Codex review
      // on PR D). Mirrors src/app/admin/sources/config-validation.ts:33
      // and the suppression pattern from hare-extraction.ts:27-29.
      // nosemgrep: detect-non-literal-regexp — source is operator-curated config, ReDoS-validated below
      // eslint-disable-next-line -- security/detect-non-literal-regexp + security-node/non-literal-reg-expr (Codacy ESLint plugins not loaded locally); source is operator-curated and ReDoS-validated by safe-regex2 immediately below // NOSONAR S7724
      const re = new RegExp(src, "i"); // NOSONAR nosemgrep
      if (!isSafeRegex(re)) {
        console.warn(
          `[hashrego] kennelPattern source ${JSON.stringify(src)} for code ${code} is ReDoS-prone (rejected by safe-regex2); skipping`,
        );
        continue;
      }
      compiled.push({ re, code });
    } catch (err) {
      console.warn(
        `[hashrego] invalid kennelPattern source ${JSON.stringify(src)} for code ${code}: ${err}`,
      );
    }
  }
  return compiled.length > 0 ? compiled : undefined;
}

function matchPerDayKennel(
  slice: string,
  compiled: ReadonlyArray<CompiledKennelPattern> | undefined,
): string | undefined {
  if (!compiled) return undefined;
  for (const { re, code } of compiled) {
    if (re.test(slice)) return code;
  }
  return undefined;
}

/**
 * Minimum length (in chars) the title must retain AFTER prefix stripping.
 * Prevents a too-aggressive strip from leaving a 2-char fragment like "Tr".
 */
const MIN_STRIPPED_TITLE_LENGTH = 4;

/**
 * Strip a kennel-name prefix from a section title when the kennel pill on
 * the card is going to surface that same identity right next to it (PR E.2).
 *
 * E.g. for NYC 5-Boro Friday: title `"GGFM Strawberry Moon Trail"` + kennel
 * pill GGFM → "Strawberry Moon Trail". Walks every compiled pattern that
 * maps to `matchedCode` (multiple sources can point at one code:
 * "GGFM" + "Greater Gotham" → ggfm) and takes the first hit AT THE START
 * of the title.
 *
 * Anchoring is enforced via `m.index === 0` rather than a second anchored
 * regex — Codacy/Opengrep flags `new RegExp(<interpolated>, …)` calls as
 * a ReDoS surface, even for operator-curated sources (PR E #1697 review).
 * The `m.index === 0` check is sound because `extractSectionTitle` left-
 * trims the title before this is reached (whitespace + delimiter runs).
 *
 * Safety guards (per the plan):
 * - Falls through (returns input verbatim) when no compiled patterns match
 *   the matched code (defensive — `matchedCode` should always come from
 *   `compiled`).
 * - Falls through when the prefix-removed remainder would be <
 *   MIN_STRIPPED_TITLE_LENGTH chars — we'd rather show "GGFM ✨" than "✨".
 */
function stripKennelPrefixFromTitle(
  title: string,
  matchedCode: string,
  compiled: ReadonlyArray<CompiledKennelPattern>,
): string {
  for (const { re, code } of compiled) {
    if (code !== matchedCode) continue;
    const m = re.exec(title);
    // Require an at-start match (the title is already left-trimmed by
    // `extractSectionTitle`, so a real prefix-match lands at index 0).
    // Optional-chain form: when `m` is null, `m?.index` is undefined and
    // `undefined !== 0` is true → continue (Sonar S6582).
    if (m?.index !== 0) continue;
    // Drop the matched prefix + any trailing separators (space, dash, colon,
    // em-dash, en-dash, comma) that link the kennel name to the trail name.
    const rest = title.slice(m[0].length).replace(/^[\s—–\-:,]+/, "");
    if (rest.length >= MIN_STRIPPED_TITLE_LENGTH) return rest;
    return title;
  }
  return title;
}

/**
 * Internal normalized header match — `month`/`day` and the originating
 * shape regardless of which source regex matched. `shape` is preserved so
 * `extractSectionTitle` can apply the right delimiter-gating semantics
 * (weekday-form: title flows verbatim; day-number form: title only when a
 * trailing delimiter was present — CodeRabbit PR #1697 review).
 */
type HeaderMatch = {
  index: number;
  length: number;
  month: number;
  day: number;
  shape: "day-number" | "weekday";
};

/**
 * Normalize a regex match from either header regex into `HeaderMatch`. The
 * two source regexes capture month/day in different group positions
 * (DAY_NUMBER: m[1]/m[2]; WEEKDAY: m[2]/m[3] because m[1] is the weekday
 * word). For WEEKDAY matches the captured word is also validated against
 * `WEEKDAY_NAMES` — `\b[A-Za-z]{3,9}\b` is intentionally permissive so the
 * regex stays under Sonar S5843 complexity, but only real weekday words
 * (incl. common abbreviations like THU, TUE, THUR) should be accepted.
 * Returns `null` for matches that fail validation.
 */
function normalizeHeaderMatch(
  m: RegExpMatchArray,
  shape: "day-number" | "weekday",
): HeaderMatch | null {
  const monthGroup = shape === "day-number" ? 1 : 2;
  const dayGroup = shape === "day-number" ? 2 : 3;
  if (shape === "weekday") {
    const word = m[1]?.toLowerCase();
    if (!word || !WEEKDAY_NAMES.has(word)) return null;
  }
  return {
    index: m.index ?? 0,
    length: m[0].length,
    month: Number.parseInt(m[monthGroup], 10),
    day: Number.parseInt(m[dayGroup], 10),
    shape,
  };
}

export function parseDayHeaderSections(
  description: string,
  startDateStr: string,
  kennelPatterns?: KennelPatternConfig,
): DayHeaderSection[] {
  const baseYear = Number.parseInt(startDateStr.split("-")[0], 10);
  if (!baseYear) return [];

  // Match BOTH header shapes (Day N M/D AND Weekday M/D). Normalize into a
  // shared shape, drop weekday matches whose leading word isn't a real
  // weekday name (the regex captures `[A-Za-z]{3,9}` — JS-side validation
  // keeps complexity under Sonar S5843 while still rejecting random words).
  const dayNumberMatches = [...description.matchAll(DAY_NUMBER_HEADER_RE)]
    .map((m) => normalizeHeaderMatch(m, "day-number"))
    .filter((m): m is HeaderMatch => m !== null);
  const weekdayMatches = [...description.matchAll(WEEKDAY_HEADER_RE)]
    .map((m) => normalizeHeaderMatch(m, "weekday"))
    .filter((m): m is HeaderMatch => m !== null);
  const allMatches = [...dayNumberMatches, ...weekdayMatches]
    .sort((a, b) => a.index - b.index);
  if (allMatches.length < 2) return [];

  const compiled = compileKennelPatterns(kennelPatterns);

  // Walk headers in DOCUMENT order so each section's time + kennel can
  // be extracted from the slice between THIS header and the next one.
  // Sorting by date happens AFTER pairing so a description that lists
  // headers out-of-order (admin error, "Day 3 ... Day 1 ... Day 2")
  // still maps its 7:00 show / 10:00 show / 12:00 show times to the
  // right days (Codex P1 review on PR #1630).
  const entries: DayHeaderSection[] = allMatches.map((m, i) => {
    const candidate = `${baseYear}-${String(m.month).padStart(2, "0")}-${String(m.day).padStart(2, "0")}`;
    // Year-rollover heuristic: only bump to the following year when the
    // parsed M/D is **far enough before** the anchor date that it can't
    // plausibly be earlier in the same event.
    //
    // Original rule (PR B #1630) was "any candidate < anchor → year+1",
    // assuming the anchor is the event's earliest day. That broke when
    // Hash Rego's index startDate is the MAIN event day (Saturday) instead
    // of the kickoff (Friday) — verified against prod for the NYC 5-Boro
    // Pub Crawl 2026 (index startDate 6/27, description says 6/26/6/27/6/28).
    // Friday's `6/26` was wrongly bumped to 2027, scattering the series.
    //
    // 90-day gate: NYE campouts (12/31 → 1/1) have a calendar gap of ~365
    // days when treated as same-year (1/1 minus 12/31 = -364 in same-year),
    // so the bump fires. Within-month admin off-by-one days (6/26 vs 6/27)
    // have a gap of ~1 day — stays in the same year.
    const YEAR_BUMP_GAP_DAYS = 90;
    const candidateMs = Date.parse(`${candidate}T00:00:00Z`);
    const anchorMs = Date.parse(`${startDateStr}T00:00:00Z`);
    const daysBeforeAnchor = (anchorMs - candidateMs) / (1000 * 60 * 60 * 24);
    const date = daysBeforeAnchor > YEAR_BUMP_GAP_DAYS
      ? `${baseYear + 1}-${String(m.month).padStart(2, "0")}-${String(m.day).padStart(2, "0")}`
      : candidate;
    // Slice between this header's end and the next header's start (or
    // end-of-description for the last header). Carries both the per-day
    // start time AND the per-day kennel pattern match.
    const sliceStart = m.index + m.length;
    const sliceEnd = allMatches[i + 1]?.index ?? description.length;
    const slice = description.slice(sliceStart, sliceEnd);
    const startTime = extractFirstTimeFromSlice(slice);
    const kennelCode = matchPerDayKennel(slice, compiled);
    const rawTitle = extractSectionTitle(slice, m.shape);
    // PR E.2: when the title leads with the kennel name that's already
    // surfacing on the kennel pill (e.g. "GGFM Strawberry Moon Trail" +
    // GGFM pill), strip the prefix so the card reads "Strawberry Moon Trail".
    // No-op when no per-day kennel match OR no compiled patterns.
    const sectionTitle = rawTitle && kennelCode && compiled
      ? stripKennelPrefixFromTitle(rawTitle, kennelCode, compiled)
      : rawTitle;
    return { date, startTime, kennelCode, sectionTitle };
  });

  // Deduplicate by date (a description mentioning the same day twice in
  // two headers collapses; first occurrence wins for time + kennel).
  // After dedup we re-apply the < 2 guard: two "DAY 1 1/15" headers —
  // admin typo, same-day double bill, etc. — collapse to one unique
  // date, which is NOT a multi-day series. Falling back to `[]` lets
  // the caller's existing single-day path take over without spuriously
  // marking the event as multi-day.
  const byDate = new Map<string, DayHeaderSection>();
  for (const e of entries) {
    if (!byDate.has(e.date)) byDate.set(e.date, e);
  }
  const unique = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return unique.length >= 2 ? unique : [];
}

/**
 * Range extractor return shape. `perDayKennelCodes` carries the per-day
 * kennel override (PR D.5) and is populated only by Strategy 2 (DAY/WEEKDAY
 * section headers — Strategy 1's contiguous date range has no section text
 * to scan). The caller falls back to host kennel when undefined.
 */
type DateRangeResult = {
  dates: string[];
  startTimes: string[];
  isMultiDay: boolean;
  /** Inclusive last day of a single-registration venue weekend (#1560 PR C). */
  endDate?: string;
  perDayKennelCodes?: ReadonlyArray<string | undefined>;
  /** Per-day section-header titles (PR E.1). Aligned with `dates` by index. */
  perDayTitles?: ReadonlyArray<string | undefined>;
  /** Per-day venue / address / maps URL / hares (#875 schedule tabs). */
  perDayLocations?: ReadonlyArray<string | undefined>;
  perDayAddresses?: ReadonlyArray<string | undefined>;
  perDayMapsUrls?: ReadonlyArray<string | undefined>;
  perDayHares?: ReadonlyArray<string | undefined>;
};

/** Try to parse a date range from the description and index entry. */
function parseDateRangeFromDescription(
  description: string,
  indexEntry: IndexEntry,
  kennelPatterns?: KennelPatternConfig,
): DateRangeResult | null {
  const startDateStr = parseHashRegoDate(indexEntry.startDate);
  if (!startDateStr) return null;
  const year = Number.parseInt(startDateStr.split("-")[0], 10);

  // Strategy 1: `MM/DD HH:MM PM to MM/DD HH:MM PM` (existing path).
  const rangeMatch = description.match(
    /(\d{1,2})\/(\d{1,2})\s+\d{1,2}:\d{2}\s*(?:AM|PM)\s+to\s+(\d{1,2})\/(\d{1,2})\s+\d{1,2}:\d{2}\s*(?:AM|PM)/i,
  );
  if (rangeMatch) {
    const startMonth = Number.parseInt(rangeMatch[1], 10);
    const startDay = Number.parseInt(rangeMatch[2], 10);
    const endMonth = Number.parseInt(rangeMatch[3], 10);
    const endDay = Number.parseInt(rangeMatch[4], 10);
    // Year-rollover guard (Gemini review on PR #1630): if the end month
    // is strictly earlier than the start month (12/31 → 1/1), the end
    // date must be in the following year. Strict inequality — same-month
    // events stay in the same year regardless of day ordering.
    const endYear = endMonth < startMonth ? year + 1 : year;
    const startDate = new Date(Date.UTC(year, startMonth - 1, startDay));
    const endDate = new Date(Date.UTC(endYear, endMonth - 1, endDay));
    const dates = generateDatesInRange(startDate, endDate);
    const startTimes = fillStartTimes(dates, extractPerDayStartTimes(description), indexEntry);
    return { dates, startTimes, isMultiDay: dates.length > 1 };
  }

  // Strategy 2 (#1560 PR B): per-day section headers — `DAY 1 M/D`, etc.
  // PR D extends this to also match `**FRIDAY 6/26 —**` and other weekday
  // names (NYC 5-Boro format). When the source declares `kennelPatterns`,
  // each section's text is also scanned for a per-day kennel override.
  const dayHeaderEntries = parseDayHeaderSections(description, startDateStr, kennelPatterns);
  if (dayHeaderEntries.length >= 2) {
    const dates = dayHeaderEntries.map((e) => e.date);
    // Per-section times pair correctly with dates after sort.
    const startTimes = fillStartTimes(dates, dayHeaderEntries.map((e) => e.startTime), indexEntry);
    const perDayKennelCodes = dayHeaderEntries.map((e) => e.kennelCode);
    const perDayTitles = dayHeaderEntries.map((e) => e.sectionTitle);
    return { dates, startTimes, isMultiDay: true, perDayKennelCodes, perDayTitles };
  }

  return null;
}

// Venue-weekend campout heuristic moved to `src/pipeline/venue-weekend.ts`
// (PR H) so it also runs on non-Hash-Rego sources in the merge pipeline.
// Re-exported here for backward-compatibility — existing tests in this
// adapter import `detectVenueWeekendEndDate` from `./parser`.
export { detectVenueWeekendEndDate };

// ── #875: per-day `Schedule of Events` tabs (PGH H3 NFL Draft weekend) ──
//
// Some multi-day hashrego events publish per-day venue/hares in a `div.schedule`
// tab block in the PAGE BODY (one `.tab-pane` per weekday) rather than in
// og:description. The umbrella og:description carries no dates or venues, so the
// description-based strategies (1 & 2) return nothing. Strategy 3 below reads
// these tabs, anchors each weekday label to the index start date, and emits a
// per-day split. It is strictly additive: it only fires when Strategies 1 & 2
// found nothing AND ≥2 weekday-labelled tabs exist.

/** One day of a hashrego `Schedule of Events` tab block. */
export interface ScheduleTab {
  /** Tab label, which starts with a weekday ("Wednesday", "Friday, January 15, 2027"). */
  weekday: string;
  /** Day index of that weekday, 0 = Sunday. */
  dow: number;
  venue?: string;
  address?: string;
  mapsUrl?: string;
  /** "HH:MM" local start time parsed from the tab's `When:` line. */
  startTime?: string;
  /** Host kennel named in the tab prose, surfaced as the day's hares. */
  hares?: string;
}

/** Weekday label → UTC day index (Sun=0). Mirrors `WEEKDAY_NAMES` coverage. */
const WEEKDAY_DOW: ReadonlyMap<string, number> = new Map([
  ["sun", 0], ["sunday", 0],
  ["mon", 1], ["monday", 1],
  ["tue", 2], ["tues", 2], ["tuesday", 2],
  ["wed", 3], ["weds", 3], ["wednesday", 3],
  ["thu", 4], ["thur", 4], ["thurs", 4], ["thursday", 4],
  ["fri", 5], ["friday", 5],
  ["sat", 6], ["saturday", 6],
]);

/**
 * Day index for a label that starts with a weekday. Kennels write "Fri",
 * "Thursday, January 14, 2027" (#3555) or "Saturday AM".
 */
function weekdayLabelToDow(label: string): number | null {
  const firstWord = /^[a-z]+/i.exec(label.trim())?.[0] ?? "";
  return WEEKDAY_DOW.get(firstWord.toLowerCase()) ?? null;
}

function isoUtcDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parse a start time from a schedule-tab `When:` line. Mismanagement writes
 * these free-form ("630pm gather 7pm on out", "6:30pm", "7 pm"), so try the
 * shared colon-form parser first, then a procedural no-colon fallback. No
 * nested-quantifier regex (keeps Sonar S5852 calm).
 */
function parseScheduleTime(line: string): string | undefined {
  const colon = parse12HourTime(line);
  if (colon) return colon;
  const m = /\b(\d{1,2})(\d{2})?\s*(am|pm)\b/i.exec(line);
  if (!m) return undefined;
  let hours = Number.parseInt(m[1], 10);
  const mins = m[2] ? Number.parseInt(m[2], 10) : 0;
  if (hours > 12 || mins >= 60) return undefined;
  const pm = m[3].toLowerCase() === "pm";
  if (pm && hours !== 12) hours += 12;
  if (!pm && hours === 12) hours = 0;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

const MAPS_URL_RE = /maps\.app\.goo\.gl|maps\.google|google\.com\/maps|goo\.gl/i;

/** Split a tab pane's inner HTML into trimmed, non-empty lines (br/p = breaks). */
function scheduleTabLines(rawHtml: string): string[] {
  // Reuse the shared HTML→text helper: it converts `<br>`/closing block tags to
  // the separator, strips script/style, decodes entities, and trims — exactly
  // the line model we want here.
  return stripHtmlTags(rawHtml, "\n").split("\n").filter(Boolean);
}

/** Stopwords that bound the backward host-kennel scan in `extractScheduleTabHares`. */
const HARE_PROSE_STOPWORDS: ReadonlySet<string> = new Set([
  "our", "the", "a", "an", "with", "join", "this", "we", "your", "will", "is", "it",
]);

/** Single-char name-token test (no quantifier — not a ReDoS shape). */
const NAME_CHAR_RE = /[A-Za-z0-9@]/;

/**
 * Trim leading/trailing punctuation off a prose token ("Darkside," → "Darkside").
 * Procedural rather than a `/[^…]+$/` regex — that anchored `+$` form trips
 * Sonar S5852's ReDoS heuristic even though it's linear (cf. memory
 * `feedback_sonar_s5852_false_positives`).
 */
function trimEdgePunctuation(token: string): string {
  let start = 0;
  let end = token.length;
  while (start < end && !NAME_CHAR_RE.test(token[start])) start++;
  while (end > start && !NAME_CHAR_RE.test(token[end - 1])) end--;
  return token.slice(start, end);
}

/**
 * Conservatively extract the host kennel named in a tab's lead prose, to surface
 * as that day's hares ("Our Darkside H3 kennel…" → "Darkside H3"; "…Thursday
 * (PITT) H3…" → "PITT H3"). Returns undefined when no confident match — free
 * prose is fuzzy, so we never leak a sentence into the hares field. Procedural
 * (split on whitespace, scan backward from the H3/H4/HHH token) — no ReDoS.
 */
function extractScheduleTabHares(prose: string | undefined): string | undefined {
  if (!prose) return undefined;
  const tokens = prose.split(/\s+/).filter(Boolean);
  let hIdx = -1;
  let suffix = "";
  for (let i = 0; i < tokens.length; i++) {
    const bare = tokens[i].replace(/[^A-Za-z0-9@]/g, "").toUpperCase();
    if (bare === "H3" || bare === "H4" || bare === "HHH") {
      hIdx = i;
      suffix = bare;
      break;
    }
  }
  if (hIdx <= 0) return undefined; // need a preceding name token
  // A parenthesized acronym immediately before the suffix IS the kennel code.
  // Hyphen last in the class so it's a literal, not a range (kennel codes like
  // "PGH-H3", "EW-H3" carry hyphens).
  const paren = /^\(([A-Za-z0-9@&-]{2,})\)$/.exec(tokens[hIdx - 1]);
  if (paren) return `${paren[1]} ${suffix}`;
  // Otherwise collect up to 2 consecutive name-like tokens, stopping at a stopword.
  const name: string[] = [];
  for (let i = hIdx - 1; i >= 0 && name.length < 2; i--) {
    const clean = trimEdgePunctuation(tokens[i]);
    if (!clean || HARE_PROSE_STOPWORDS.has(clean.toLowerCase())) break;
    const nameLike = /^[A-Z]/.test(clean) || /[@0-9]/.test(clean) || clean === clean.toUpperCase();
    if (!nameLike) break;
    name.unshift(clean);
  }
  return name.length > 0 ? `${name.join(" ")} ${suffix}` : undefined;
}

/** Lines that should never be read as a street address (URLs and labelled fields). */
const NON_ADDRESS_LINE_RE = /^(?:https?:\/\/|after|when|where|cost|hares?|time|start)\b/i;

/** Scan a tab's lines for the `When:` time, the `Where:` venue, and a maps URL. */
function scanScheduleTabHeader(
  lines: string[],
): { venue?: string; mapsUrl?: string; startTime?: string; whereIdx: number } {
  let venue: string | undefined;
  let mapsUrl: string | undefined;
  let startTime: string | undefined;
  let whereIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (startTime === undefined && /^when\b/i.test(line)) startTime = parseScheduleTime(line);
    if (whereIdx === -1 && /^where\b/i.test(line)) {
      venue = line.replace(/^where\s*:?\s*/i, "").trim() || undefined;
      whereIdx = i;
    }
    if (mapsUrl === undefined && MAPS_URL_RE.test(line)) mapsUrl = line;
  }
  return { venue, mapsUrl, startTime, whereIdx };
}

/**
 * First line after `Where:` that carries a street number and isn't a URL or
 * another labelled field. The label skip guards against a `When:`/`Cost:` line
 * that follows `Where:` and contains a digit (e.g. "When: 6:30").
 */
function findScheduleTabAddress(lines: string[], whereIdx: number): string | undefined {
  if (whereIdx < 0) return undefined;
  for (let i = whereIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!NON_ADDRESS_LINE_RE.test(line) && /\d/.test(line)) return line;
  }
  return undefined;
}

/** Extract structured fields from one tab pane's text lines. */
function parseScheduleTabFields(lines: string[]): Omit<ScheduleTab, "weekday" | "dow"> {
  const { venue, mapsUrl, startTime, whereIdx } = scanScheduleTabHeader(lines);
  return {
    venue,
    address: findScheduleTabAddress(lines, whereIdx),
    mapsUrl,
    startTime,
    hares: extractScheduleTabHares(lines[0]),
  };
}

/**
 * Parse the per-day `Schedule of Events` tabs from a detail page. Returns the
 * weekday-labelled days in document order. Empty unless ≥2 weekday tabs exist.
 */
export function parseScheduleTabs($: cheerio.CheerioAPI): ScheduleTab[] {
  const sched = $(".schedule").first();
  if (sched.length === 0) return [];
  const labels: string[] = [];
  sched.find(".nav-tabs li a").each((_i, a) => {
    labels.push($(a).text().trim());
  });
  const panes = sched.find(".tab-content .tab-pane");
  if (labels.length < 2 || panes.length === 0) return [];

  const tabs: ScheduleTab[] = [];
  panes.each((i, pane) => {
    const label = labels[i];
    const dow = weekdayLabelToDow(label ?? "");
    if (dow === null) return;
    // A plain "Saturday" again is the next week's. With more words ("Saturday PM",
    // "Saturday Dinner Menu") it is about a day that already has its tab.
    const isPlainWeekday = WEEKDAY_DOW.has(label.toLowerCase());
    if (!isPlainWeekday && tabs.slice(-6).some((tab) => tab.dow === dow)) return;
    const $pane = $(pane);
    const fields = parseScheduleTabFields(scheduleTabLines($pane.html() ?? ""));
    // Prefer the maps link straight off the anchor href — survives a future
    // template change that wraps the URL in `<a>` (text-stripping would lose it)
    // and avoids capturing trailing prose punctuation. Falls back to the
    // text-scraped URL for the current bare-text markup.
    const href = $pane
      .find("a[href*='maps.app.goo.gl'], a[href*='maps.google'], a[href*='google.com/maps']")
      .first()
      .attr("href");
    if (href) fields.mapsUrl = href;
    tabs.push({ weekday: label, dow, ...fields });
  });
  // ≥2 weekday-labelled days required — single-day events / non-schedule blocks
  // must not trip the multi-day path (keeps Strategy 3 additive).
  return tabs.length >= 2 ? tabs : [];
}

/**
 * Strategy 3 (#875): build a per-day date range from schedule tabs. Day 0 is
 * anchored to the index start date (authoritative); each later day advances the
 * cursor to the next date matching that tab's weekday label.
 */
/** First UTC date ≥ `fromMs` whose day-of-week is `dow` (within a week), else null. */
function nextUtcDateForDow(fromMs: number, dow: number): Date | null {
  const d = new Date(fromMs);
  for (let guard = 0; guard < 7 && d.getUTCDay() !== dow; guard++) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.getUTCDay() === dow ? d : null;
}

/**
 * Build the per-day date list: day 0 is the anchor, each later day advances to
 * the next date matching that tab's weekday. Returns null on an unreachable one.
 */
function buildScheduleTabDates(startDateStr: string, startMs: number, tabs: ScheduleTab[]): string[] | null {
  const dates: string[] = [startDateStr];
  let cursor = startMs + MS_PER_DAY;
  for (const { dow } of tabs.slice(1)) {
    const d = nextUtcDateForDow(cursor, dow);
    if (!d) return null;
    dates.push(isoUtcDate(d));
    cursor = d.getTime() + MS_PER_DAY;
  }
  return dates;
}

function parseScheduleTabRange(
  indexEntry: IndexEntry,
  allTabs: ScheduleTab[],
  headerEndDate?: string,
): DateRangeResult | null {
  const startDateStr = parseHashRegoDate(indexEntry.startDate);
  if (!startDateStr) return null;

  // Day 0 IS the index start date, so its weekday MUST match the first tab's
  // label. If it doesn't, the index date is stale/shifted and anchoring the
  // tabs to it would pair each day's venue/hares with the wrong date — bail to
  // the single-day path rather than publish misaligned data (Codex review).
  const startMs = Date.parse(`${startDateStr}T00:00:00Z`);
  if (allTabs[0].dow !== new Date(startMs).getUTCDay()) return null;

  const tabDates = buildScheduleTabDates(startDateStr, startMs, allTabs);
  if (!tabDates) return null;

  // A tab after the event's last day is an extra ("Bonus day for those who
  // don't have to go to work"), not a day of the event (#3511).
  const dates = headerEndDate ? tabDates.filter((date) => date <= headerEndDate) : tabDates;
  const tabs = allTabs.slice(0, dates.length);

  return {
    dates,
    startTimes: fillStartTimes(dates, tabs.map((t) => t.startTime), indexEntry),
    isMultiDay: dates.length > 1,
    endDate: headerEndDate ?? dates.at(-1),
    perDayLocations: tabs.map((t) => t.venue),
    perDayAddresses: tabs.map((t) => t.address),
    perDayMapsUrls: tabs.map((t) => t.mapsUrl),
    perDayHares: tabs.map((t) => t.hares),
  };
}

const EMPTY_RANGE: DateRangeResult = { dates: [], startTimes: [], isMultiDay: false };

/**
 * Single-day fallback from the index entry. The row still carries an inclusive
 * `endDate` (Madison-style "Jan 16 – 18" pill, no child expansion) when the page
 * header gives a later last day or, for a header without an end, when the
 * venue-weekend campout heuristic finds one (#1560 PR C).
 */
function singleDayRange(
  description: string,
  indexEntry: IndexEntry,
  title?: string,
  headerEndDate?: string,
): DateRangeResult {
  const date = parseHashRegoDate(indexEntry.startDate);
  if (!date) return EMPTY_RANGE;
  const time = parseHashRegoTime(indexEntry.startTime);
  const endDate = headerEndDate ?? detectVenueWeekendEndDate(description, title ?? "", date) ?? undefined;
  return {
    dates: [date],
    startTimes: time ? [time] : [],
    isMultiDay: false,
    endDate,
  };
}

/** Extract dates and detect multi-day events */
function extractDates(
  description: string,
  indexEntry?: IndexEntry,
  title?: string,
  kennelPatterns?: KennelPatternConfig,
  scheduleTabs?: ScheduleTab[],
  headerEndDate?: string,
): DateRangeResult {
  if (!indexEntry) return EMPTY_RANGE;

  // Days dated in the text are not cut at the header's end date: a header can
  // cover the main day alone (NYCH3 5-Boro's starts on the Saturday of a
  // Friday-to-Sunday weekend).
  const rangeResult = parseDateRangeFromDescription(description, indexEntry, kennelPatterns);
  if (rangeResult) return rangeResult;

  // Strategy 3 (#875): per-day schedule tabs in the page body. Only after the
  // description-based strategies found nothing AND ≥2 weekday tabs exist.
  if (scheduleTabs && scheduleTabs.length >= 2) {
    const tabResult = parseScheduleTabRange(indexEntry, scheduleTabs, headerEndDate);
    if (tabResult) return tabResult;
  }

  return singleDayRange(description, indexEntry, title, headerEndDate);
}

/** Extract year from "MM/DD/YY" format */
function parseYearFromIndex(dateStr: string): number | null {
  const match = dateStr.match(/\d{1,2}\/\d{1,2}\/(\d{2,4})/);
  if (!match) return null;
  let year = parseInt(match[1], 10);
  if (year < 100) year += 2000;
  return year;
}

/** Clean description by removing structured fields already extracted */
function cleanDescription(text: string): string | undefined {
  if (!text) return undefined;

  let cleaned = text
    // Remove **Field:** lines for fields we extract separately
    .replace(/\*\*(?:Hare\(s\)|Hares|Cost|Where|When):?\*\*:?\s*[^\n]*/gi, "")
    // Remove plain Field: lines
    .replace(/^(?:Hare\(s\)|Hares|Cost|Where|When):?\s+[^\n]*/gim, "")
    // Remove Google Maps URLs
    .replace(/\/\/maps\.google\.com\S+/g, "")
    // Collapse multiple blank lines
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Don't return empty or whitespace-only
  if (!cleaned || cleaned.length < 10) return undefined;

  // Truncate very long descriptions
  if (cleaned.length > 2000) {
    cleaned = cleaned.slice(0, 2000) + "...";
  }

  return cleaned;
}

/**
 * Parse a kennel-specific events page at hashrego.com/kennels/{SLUG}/events.
 * Different table structure than the global index:
 * - No #eventListTable ID — uses table.table-striped
 * - 5 columns: Start Date | Type | Event Name | Cost | Cumming
 * - Date format: "MM/DD HH:MM AM/PM" in a single cell (no year)
 */
export function parseKennelEventsPage(html: string, kennelSlug: string, referenceYear?: number): IndexEntry[] {
  const $ = cheerio.load(html);
  const entries: IndexEntry[] = [];
  const year = referenceYear ?? new Date().getUTCFullYear();
  const currentMonth = new Date().getUTCMonth() + 1;

  // Target the events table specifically — verify header contains "Start Date"
  const table = $("table.table-striped").filter((_i, el) =>
    $(el).find("thead th").first().text().trim().toLowerCase().includes("start date"),
  ).first();

  table.find("tbody tr").each((_i, row) => {
    const cells = $(row).find("td");
    if (cells.length < 5) return;

    // Col 0: Start Date — "MM/DD HH:MM AM/PM" (no year on kennel pages)
    const dateText = $(cells[0]).text().trim();
    const dateMatch = dateText.match(/^(\d{1,2}\/\d{1,2})\s*(.*)/);
    if (!dateMatch) return;

    // Infer year: if scraping in late months (Oct–Dec) and event is in early months (Jan–Mar),
    // assume next year. If scraping in early months (Jan–Mar) and event is in late months (Oct–Dec),
    // assume previous year.
    const eventMonth = parseInt(dateMatch[1].split("/")[0], 10);
    let inferredYear = year;
    if (currentMonth >= 10 && eventMonth <= 3) inferredYear = year + 1;
    else if (currentMonth <= 3 && eventMonth >= 10) inferredYear = year - 1;

    const rawDate = dateMatch[1];
    const startDate = `${rawDate}/${String(inferredYear).slice(-2)}`;
    const startTime = dateMatch[2]?.trim() || "";

    // Col 1: Type
    const type = $(cells[1]).text().trim();

    // Col 2: Event Name with link to /events/{slug} or //hashrego.com/events/{slug}
    const eventLink = $(cells[2]).find("a");
    const href = eventLink.attr("href") || "";
    const slugMatch = href.match(/(?:^\/|\/\/hashrego\.com\/)events\/([^/]+)/);
    if (!slugMatch) return;
    const slug = slugMatch[1];
    const title = eventLink.text().trim();

    // Col 3: Cost
    const cost = $(cells[3]).text().trim();

    entries.push({
      slug,
      kennelSlug: kennelSlug.toUpperCase(),
      title,
      startDate,
      startTime,
      type,
      cost,
    });
  });

  return entries;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
