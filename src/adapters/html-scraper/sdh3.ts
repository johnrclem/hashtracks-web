/**
 * San Diego Hash House Harriers (SDH3) Website Adapter
 *
 * Scrapes sdh3.com for hash events from two pages:
 *
 * 1. /hareline.shtml — upcoming events with rich detail (hares, address, fees, etc.)
 *    Events are in <dt class="hashEvent [KENNEL_CODE]"> elements with structured fields.
 *
 * 2. /history.shtml — 7,649+ historical events in a single <ol>
 *    Each <li> has date/time text and an <a> link with "Title (Kennel Name)".
 *
 * Config-driven multi-kennel support via kennelCodeMap (hareline CSS classes)
 * and kennelNameMap (history parenthetical names, and joint runs on the hareline).
 */

import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  CancelledRun,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  ParseError,
} from "../types";
import { flagCalledOff, isCancellationNotice, toCancelledRun } from "../cancelled-run";
import { safeFetch } from "../safe-fetch";
import { readTrailLengths } from "../trail-metrics";
import {
  type FetchHTMLResult,
  chronoParseDate,
  parse12HourTime,
  validateSourceConfig,
  buildDateWindow,
  decodeEntities,
  stripHtmlTags,
} from "../utils";
import { generateStructureHash } from "@/pipeline/structure-hash";

// ── Config shape ──

interface SDH3Config {
  /** Hareline CSS class -> kennelTag, e.g. {"SDH3": "SDH3", "IRH3": "IRH3"} */
  kennelCodeMap: Record<string, string>;
  /** History parenthetical or joint-run heading part -> kennelTag, e.g. {"San Diego": "SDH3", "Iron Rule": "IRH3"} */
  kennelNameMap: Record<string, string>;
  /** When true, also scrape the history page */
  includeHistory?: boolean;
}

/** Raw GPS coordinate string — hares sometimes enter "(lat, lng)" as the address field. */
const GPS_COORDS_RE = /^\s*\(\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+\s*\)\s*$/;

/**
 * sdh3.com serves a UTF-8 body but advertises a non-UTF-8 charset (issue #1315),
 * so Node's `fetch().text()` honors the lying header and decodes Latin-1 — the
 * 🌮 emoji becomes "ðŸŒ®" by the time it reaches our DB. Read raw bytes and
 * force UTF-8 to bypass the server's mistaken header.
 *
 * Local-only fix: `fetchHTMLPage` keeps its server-charset-trusting default so
 * other adapters whose servers advertise legitimate non-UTF-8 charsets don't
 * regress. Used by both the live adapter and the HAH3 history backfill script.
 */
async function decodeUtf8Body(response: Response): Promise<string> {
  const buf = await response.arrayBuffer();
  return new TextDecoder("utf-8").decode(buf);
}

export async function fetchSDH3Page(url: string): Promise<FetchHTMLResult> {
  const fetchStart = Date.now();
  try {
    const response = await safeFetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
    });
    if (!response.ok) {
      const message = `HTTP ${response.status}: ${response.statusText}`;
      const errorDetails: ErrorDetails = {
        fetch: [{ url, status: response.status, message }],
      };
      return { ok: false, result: { events: [], errors: [message], errorDetails } };
    }
    const html = await decodeUtf8Body(response);
    return {
      ok: true,
      html,
      $: cheerio.load(html),
      structureHash: generateStructureHash(html),
      fetchDurationMs: Date.now() - fetchStart,
    };
  } catch (err) {
    const message = `Fetch failed: ${err}`;
    const errorDetails: ErrorDetails = { fetch: [{ url, message }] };
    return { ok: false, result: { events: [], errors: [message], errorDetails } };
  }
}

/**
 * Parse a `Dog friendly:` source value into a tri-state.
 * Tri-state semantics: undefined = label not present (caller never invokes this);
 * boolean = parsed; null = label present but value unrecognized (clears stale).
 *
 * Word-boundary anchored so ambiguous strings like "not sure" / "n/a" /
 * "need to ask the hare" return null instead of being coerced to false
 * (Codex review: the prefix-match form converted these to a hard `false`,
 * which would clobber an existing `true` via the merge UPDATE branch).
 */
export function parseDogFriendly(v: string): boolean | null {
  const t = v.toLowerCase().trim();
  if (!t) return null;
  // "Trail Only": dogs run, but the bar won't have them (#4001).
  if (/^(yes|y|true|sometimes|usually|welcome|always|trail only)\b/.test(t)) return true;
  if (/^(no|nope|never|false)\b/.test(t)) return false;
  return null;
}

// ── Exported helpers (for unit testing) ──

/**
 * Parse a hareline date/time string like "Friday, March 20, 2026 6:00pm"
 * into a { date: "YYYY-MM-DD", startTime?: "HH:MM" } object.
 */
export function parseHarelineDate(
  dateText: string,
): { date: string; startTime?: string } | null {
  const trimmed = dateText.trim();
  if (!trimmed) return null;

  // Extract time before chrono parsing (chrono may misinterpret "6:00pm" in some contexts)
  const startTime = parse12HourTime(trimmed);

  // Without requireCertainDate, "TBD 6:30pm" reads as a run today.
  const date = chronoParseDate(trimmed, "en-US", undefined, { requireCertainDate: true });
  if (!date) return null;

  return { date, startTime };
}

/**
 * Extract a history list entry from raw text and link data.
 *
 * Input format: "Sunday, December 3, 2006 6:30pm:" (text before <a>)
 * Link text: "The Cold Moon (Full Moon)" — kennel in last parenthetical
 * Link href: "/e/event-20061103183000.shtml"
 */
export function extractHistoryEntry(
  liText: string,
  linkText: string,
  linkHref: string,
  baseUrl = "https://sdh3.com",
): {
  date: string;
  startTime?: string;
  title?: string;
  kennelName?: string;
  sourceUrl?: string;
} | null {
  // Parse the date/time from text before the link
  // Strip trailing colon/whitespace
  const cleanedText = liText.replace(/:\s*$/, "").trim();
  if (!cleanedText) return null;

  const startTime = parse12HourTime(cleanedText);
  const date = chronoParseDate(cleanedText, "en-US");
  if (!date) return null;

  // Extract kennel name from last parenthetical in link text
  // Greedy (.*) ensures we match the LAST paren group:
  // "Cinco de Mayo (Part 2) (Iron Rule)" -> kennelName: "Iron Rule"
  let title: string | undefined;
  let kennelName: string | undefined;

  const parenMatch = /^(.*)\(([^)]+)\)\s*$/.exec(linkText.trim());
  if (parenMatch) {
    title = parenMatch[1].trim() || undefined;
    kennelName = parenMatch[2].trim() || undefined;
  } else {
    title = linkText.trim() || undefined;
  }

  // Build sourceUrl from relative or absolute href
  const sourceUrl = linkHref
    ? new URL(linkHref, baseUrl).toString()
    : undefined;

  return { date, startTime, title, kennelName, sourceUrl };
}

/** Labels the SDH3 event pages print in `<strong>Label:</strong>` (live 2026-12-17), plus older ones. */
const FIELD_LABELS = new Set([
  "address", "directions", "dog friendly", "hare", "hares", "hare(s)", "map link", "notes",
  "run fee", "hash cash", "trail type", "pre-lube", "prelube", "on after", "kennel", "date", "time",
]);

function isFieldLabelLine(line: string): boolean {
  const colon = line.indexOf(":");
  return colon > 0 && FIELD_LABELS.has(line.slice(0, colon).trim().toLowerCase());
}

/**
 * The lines from `start` up to the next labelled field. Prose under a label has colons
 * of its own ("SDH3 PRESENTS: OOPS, WRONG HOLIDAY!", "Dress: Lederhosen"), so only a real
 * field label ends it (#3317, #3506).
 */
function linesUntilLabel(lines: string[], start: number): string[] {
  const end = lines.findIndex((line, i) => i >= start && isFieldLabelLine(line.trim()));
  return lines.slice(start, end < 0 ? undefined : end).map((line) => line.trim()).filter(Boolean);
}

/** "This Hash Run has been Cancelled!!!": the whole sentence is about this run being off. */
const RUN_IS_OFF_RE = /^(?:this|the)\b[^.!?]*\b(?:is|has been) cancell?ed\W*$/i;

/**
 * Parse structured "Label: Value" fields from HTML containing
 * <strong>Label:</strong> value<br /> patterns.
 * Shared by hareline event parsing and individual event page enrichment.
 *
 * Issue #1316: cost / trailType / dogFriendly / prelube are returned as
 * discrete fields rather than smashed into description. `Directions:`, `On after:`
 * and `Notes:` flow into description (no schema column requested).
 *
 * `cancelled`: the hares typed "The Run has been Cancelled!!!" over the address, or open
 * the notes with it (#4126). The address is then no venue.
 */
export function parseEventFields(fieldsText: string): {
  hares?: string;
  location?: string;
  locationStreet?: string;
  description?: string;
  cost?: string | null;
  trailType?: string | null;
  dogFriendly?: boolean | null;
  prelube?: string | null;
  cancelled?: true;
} {
  let cancelled: true | undefined;
  let hares: string | undefined;
  let location: string | undefined;
  let locationStreet: string | undefined;
  let cost: string | null | undefined;
  let trailType: string | null | undefined;
  let dogFriendly: boolean | null | undefined;
  let prelube: string | null | undefined;
  const descParts: string[] = [];

  const lines = fieldsText.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const labelMatch = /^(.+?):\s*(.*)$/.exec(lines[i].trim());
    if (!labelMatch) continue;

    const label = labelMatch[1].trim().toLowerCase();
    let value = labelMatch[2].trim();
    // Free text runs on over the following lines. #1068: Notes is rendered as
    // `<strong>Notes:</strong><br />body`, so its own line is empty.
    if (label === "directions" || (label === "notes" && !value)) {
      const textLines = [value, ...linesUntilLabel(lines, i + 1)].filter(Boolean);
      if (label === "notes" && RUN_IS_OFF_RE.test(textLines[0] ?? "")) cancelled = true;
      value = textLines.join(" ").replaceAll(/\s{2,}/g, " ");
    }
    if (!value) continue;

    switch (label) {
      case "hare":
      case "hares":
      case "hare(s)":
        hares = value;
        break;
      case "address": {
        if (isCancellationNotice(value)) {
          cancelled = true;
          break;
        }
        // Strip trail-type prefixes: "A": ..., "B": ..., "A Prime": ...
        location = value.replace(/^"[A-Za-z](?:\s+[A-Za-z]+)*"\s*:\s*/, "");
        // Raw GPS coords (e.g. "(32.7201, -117.118)") are not a useful venue name — drop them.
        if (GPS_COORDS_RE.test(location)) {
          location = undefined;
          break;
        }
        // Collect continuation lines (street, city/state/zip) — lines without a label
        const addressLines = [location];
        for (let k = i + 1; k < lines.length; k++) {
          const nextLine = lines[k].trim();
          if (!nextLine || /^(.+?):/.test(nextLine)) break;
          // Skip "United States" / "US" country lines
          if (/^(?:United States|US|USA)$/i.test(nextLine)) continue;
          addressLines.push(nextLine);
        }
        if (addressLines.length > 1) {
          locationStreet = addressLines.join(", ");
        }
        break;
      }
      case "run fee":
      case "hash cash":
        cost = value;
        break;
      case "trail type":
        // Old pages print "(not specified)" when the hares left it blank (#3507).
        trailType = /^\(not specified\)$/i.test(value) ? null : value;
        break;
      case "dog friendly":
        dogFriendly = parseDogFriendly(value);
        // The yes/no column can't say that the bar is not for dogs.
        if (/^trail only\b/i.test(value)) descParts.push(`Dog friendly: ${value}`);
        break;
      case "pre-lube":
      case "prelube":
        prelube = value;
        break;
      case "directions":
        // Some hares type the label again.
        descParts.push(`Directions: ${value.replace(/^Directions:\s*/i, "")}`);
        break;
      case "on after":
        descParts.push(`On After: ${value}`);
        break;
      case "notes":
        descParts.push(value);
        break;
    }
  }

  return {
    hares,
    location,
    locationStreet,
    description: descParts.length > 0 ? descParts.join(" | ") : undefined,
    cost,
    trailType,
    dogFriendly,
    prelube,
    ...(cancelled && { cancelled }),
  };
}

/** Extract the event detail page URL from the float-right span. */
function extractEventPageUrl(
  $dt: cheerio.Cheerio<AnyNode>,
  $: cheerio.CheerioAPI,
  baseUrl: string,
): string | undefined {
  const floatSpan = $dt.find('> span[style*="float"]').first();
  const href = floatSpan
    .find("a")
    .filter((_i, a) => /\/e\/event-/.test($(a).attr("href") ?? ""))
    .first()
    .attr("href");
  if (!href) return undefined;
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return undefined;
  }
}

/** Extract the first Google Maps link from a Cheerio container. */
function extractMapLink($container: cheerio.Cheerio<AnyNode>, $: cheerio.CheerioAPI): string | undefined {
  return $container.find("a").filter((_j, a) => {
    const href = $(a).attr("href") ?? "";
    return /maps|goo\.gl/i.test(href);
  }).first().attr("href") || undefined;
}

/**
 * Tags of the kennels we map in a hareline heading, e.g. both kennels of
 * "San Diego and Iron Rule Hash". Each part has to be a key of `kennelNameMap`,
 * so "San Diego Family Hash" gives none. A kennel we don't map doesn't hide the
 * run from the ones we do ("Leap Year Hash / North County Hash").
 */
function kennelTagsFromName(name: string, nameMap: Record<string, string>): string[] {
  const tags = name
    .split(/[/&]|\band\b/i)
    .map((part) => part.trim().replace(/ Hash$/i, ""))
    .filter((part) => Object.hasOwn(nameMap, part))
    .map((part) => nameMap[part]);
  return [...new Set(tags)];
}

interface Hareline {
  events: RawEventData[];
  /** Runs still on the page, but marked cancelled. */
  cancelled: RawEventData[];
  /** Each run of a mapped kennel that should have given an event but didn't. */
  unreadRuns: string[];
  /** "class: kennel name" of each run skipped because neither gives a kennel we map. */
  unmappedRuns: string[];
}

/**
 * Read the runs on the hareline page.
 *
 * Events are in <dt class="hashEvent [KENNEL_CODE]"> elements.
 * Kennel code is extracted from the CSS class list (excluding "hashEvent").
 * Structured fields are in <div> children with <strong>Label:</strong> Value pattern.
 */
function readHareline(
  $: cheerio.CheerioAPI,
  config: SDH3Config,
  baseUrl: string,
): Hareline {
  const events: RawEventData[] = [];
  const cancelledRuns: RawEventData[] = [];
  const unreadRuns: string[] = [];
  const unmappedRuns: string[] = [];

  $("dt.hashEvent").each((_i, el) => {
    const $dt = $(el);

    // Extract kennel code from CSS classes (e.g., "hashEvent SDH3" -> "SDH3")
    const classes = ($dt.attr("class") ?? "").split(/\s+/).filter((c) => c && c !== "hashEvent");
    const kennelCode = classes.find((c) => Object.hasOwn(config.kennelCodeMap, c));

    // The class decides the kennel. Joint runs have no class of their own: sdh3.com files
    // them under "Other", along with kennels we don't map, so there the heading decides.
    const kennelName = $dt.find("> strong").first().text().trim();
    const kennelTags = kennelCode
      ? [config.kennelCodeMap[kennelCode]]
      : kennelTagsFromName(kennelName, config.kennelNameMap);
    const runLabel = kennelCode ?? `${classes.join(" ") || "no class"}: ${kennelName}`;
    if (kennelTags.length === 0) {
      unmappedRuns.push(runLabel);
      return;
    }

    // Extract date/time from <span style="white-space:nowrap">
    const dateSpan = $dt.find("> strong").nextAll("span").first();
    const parsed = parseHarelineDate(decodeEntities(dateSpan.text()));
    if (!parsed) {
      unreadRuns.push(runLabel);
      return;
    }

    // Extract structured fields from the <div> inside the <dt>
    const fieldsDiv = $dt.find("div").first();
    const fieldsHtml = fieldsDiv.html() ?? "";
    const fieldsText = stripHtmlTags(fieldsHtml, "\n");

    const {
      hares,
      location,
      locationStreet,
      description,
      cost,
      trailType,
      dogFriendly,
      prelube,
      cancelled,
    } = parseEventFields(fieldsText);

    const locationUrl = extractMapLink(fieldsDiv, $);
    const sourceUrl = extractEventPageUrl($dt, $, baseUrl);
    // Extract title: first non-labeled line in the div text is the run title
    // (the <strong> element contains the kennel display name, not the trail name)
    let title: string | undefined;
    const titleLines = fieldsText.split("\n");
    for (const line of titleLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // Stop at labeled fields (e.g., "Hare(s): ...")
      if (/^.+?:\s/.test(trimmed)) break;
      title = trimmed;
      break;
    }

    (cancelled ? cancelledRuns : events).push({
      date: parsed.date,
      kennelTags,
      startTime: parsed.startTime,
      title,
      hares,
      location,
      locationStreet,
      locationUrl,
      description,
      cost,
      trailType,
      dogFriendly,
      prelube,
      sourceUrl,
    });
  });

  return { events, cancelled: cancelledRuns, unreadRuns, unmappedRuns };
}

/** Parse hareline page HTML into RawEventData[]. */
export function parseHarelineEvents(
  html: string,
  config: SDH3Config,
  baseUrl = "https://sdh3.com",
): RawEventData[] {
  return readHareline(cheerio.load(html), config, baseUrl).events;
}

/**
 * Why the runs read from the hareline aren't all it lists for our kennels, or
 * null when they are. The page always prints `<dl id="events">`, and each run in
 * it links to its `/e/event-…` page. A list holding only kennels we don't map
 * counts as unreadable too: it looks the same as renamed kennels.
 */
function unreadableHarelineReason(
  $: cheerio.CheerioAPI,
  { events, cancelled, unreadRuns }: Hareline,
): string | null {
  if (unreadRuns.length > 0) {
    const total = events.length + cancelled.length + unreadRuns.length;
    return `could not read ${unreadRuns.length} of ${total} runs listed (${unreadRuns.join(", ")})`;
  }
  if (events.length + cancelled.length > 0) return null;
  const list = $("dl#events");
  if (list.length === 0) return "no events list found";
  const hasRuns = list.find('dt.hashEvent, a[href*="/e/event-"]').length > 0;
  return hasRuns ? "could not read any of the runs listed" : null;
}

/**
 * Parse history page HTML into RawEventData[].
 *
 * Structure: <ol><li>date text <a href="/e/...">Title (Kennel Name)</a></li></ol>
 */
export function parseHistoryEvents(
  html: string,
  config: SDH3Config,
  baseUrl = "https://sdh3.com",
): RawEventData[] {
  const $ = cheerio.load(html);
  const events: RawEventData[] = [];

  $("ol > li").each((_i, el) => {
    const $li = $(el);

    // Get the <a> element
    const $link = $li.find("a").first();
    if (!$link.length) return;

    const linkText = decodeEntities($link.text()).trim();
    const linkHref = $link.attr("href") ?? "";

    // Get text before the link (date/time portion) via direct text nodes
    const liText = decodeEntities(
      $li.contents().filter((_j, node) => node.type === "text").text(),
    ).trim();

    const entry = extractHistoryEntry(liText, linkText, linkHref, baseUrl);
    if (!entry) return;

    // An untitled run's link is the bare kennel name ("Larrikins"), with no
    // "(Larrikins)" suffix: it names the kennel, not the trail (#3507).
    // Map kennel name to tag via config; without a "(Name)", the bare link text
    // and then the row's "hashEvent CLH3" class decide, as on the hareline.
    const lookup = (map: Record<string, string>, key?: string) => (key && Object.hasOwn(map, key) ? map[key] : undefined);
    const classCode = ($li.attr("class") ?? "").split(/\s+/).find((c) => Object.hasOwn(config.kennelCodeMap, c));
    const bareKennelTag = entry.kennelName ? undefined : lookup(config.kennelNameMap, entry.title);
    const kennelTag = entry.kennelName
      ? lookup(config.kennelNameMap, entry.kennelName)
      : bareKennelTag ?? lookup(config.kennelCodeMap, classCode);
    // If no kennel name or no mapping found, skip the event
    if (!kennelTag) return;

    events.push({
      date: entry.date,
      kennelTags: [kennelTag],
      startTime: entry.startTime,
      title: bareKennelTag ? undefined : entry.title,
      sourceUrl: entry.sourceUrl,
    });
  });

  return events;
}

/**
 * Whether an event needs detail-page enrichment. Fetches if it has a sourceUrl AND
 * either has no title OR is missing both hares and location. Events with partial
 * structured data (e.g. location but no hares) are left alone to bound fetch volume.
 */
function shouldEnrichEvent(event: RawEventData): boolean {
  if (!event.sourceUrl) return false;
  if (!event.title) return true;
  return !event.hares && !event.location;
}

/**
 * First non-labeled line of event-fields text becomes the trail title (mirrors parseHarelineEvents).
 * A bare link (a kennel site, a YouTube clip) or a label whose value sits on the next line
 * ("Hare(s):") is not a title: an untitled run's page often starts with one (#3507).
 */
export function extractTitleFromFieldsText(fieldsText: string): string | undefined {
  for (const line of fieldsText.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^https?:\/\/\S+$/i.test(trimmed)) continue; // a bare link
    if (/^.+?:\s/.test(trimmed) || trimmed.endsWith(":") || isFieldLabelLine(trimmed)) break; // hit a labeled field
    return trimmed;
  }
  return undefined;
}

/**
 * Read an event detail page: its labelled fields, the raw fields text (for the
 * title line) and the map link. Detail pages keep the fields in a
 * `<div style="margin-left…">`, with the same `<strong>Label:</strong> value`
 * pattern as the hareline.
 */
export function parseDetailDom($: cheerio.CheerioAPI): {
  fields: ReturnType<typeof parseEventFields>;
  fieldsText: string;
  mapLink?: string;
} {
  const contentDiv = $("div[style*='margin-left']").first();
  const fieldsText = stripHtmlTags(contentDiv.html() ?? "", "\n");
  return { fields: parseEventFields(fieldsText), fieldsText, mapLink: extractMapLink(contentDiv, $) };
}

/**
 * Enrich events by fetching individual event detail pages. Used for both:
 *  - history entries that only have date/title/kennel from the index page
 *  - hareline entries that are missing the trail title (some events render only labeled fields)
 *
 * `cancelled` lists the events whose page says the run is off; they are left as they were.
 */
export async function enrichEventsFromDetail(
  events: RawEventData[],
): Promise<{ enriched: number; cancelled: RawEventData[]; errors: string[] }> {
  const errors: string[] = [];
  const cancelled: RawEventData[] = [];
  let enriched = 0;

  const toEnrich = events.filter(shouldEnrichEvent);
  if (toEnrich.length === 0) return { enriched: 0, cancelled, errors };

  const BATCH_SIZE = 5;
  for (let b = 0; b < toEnrich.length; b += BATCH_SIZE) {
    const batch = toEnrich.slice(b, b + BATCH_SIZE);
    const batchResults = await Promise.allSettled(
      batch.map(async (event) => {
        const response = await safeFetch(event.sourceUrl!, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} for ${event.sourceUrl}`);
        }
        return { html: await decodeUtf8Body(response), event };
      }),
    );

    for (const result of batchResults) {
      if (result.status === "rejected") {
        errors.push(String(result.reason));
        continue;
      }

      const { html, event } = result.value;
      const $ = cheerio.load(html);
      const { fields, fieldsText, mapLink } = parseDetailDom($);
      if (fields.cancelled) {
        cancelled.push(event);
        continue;
      }

      let wasEnriched = false;
      if (!event.title) {
        const detailTitle = extractTitleFromFieldsText(fieldsText);
        if (detailTitle) { event.title = detailTitle; wasEnriched = true; }
      }
      if (fields.hares) { event.hares = fields.hares; wasEnriched = true; }
      if (fields.location) { event.location = fields.location; wasEnriched = true; }
      if (fields.locationStreet) { event.locationStreet = fields.locationStreet; wasEnriched = true; }
      if (fields.description && !event.description) { event.description = fields.description; wasEnriched = true; }
      if (fields.cost !== undefined && event.cost === undefined) { event.cost = fields.cost; wasEnriched = true; }
      if (fields.trailType !== undefined && event.trailType === undefined) { event.trailType = fields.trailType; wasEnriched = true; }
      if (fields.dogFriendly !== undefined && event.dogFriendly === undefined) { event.dogFriendly = fields.dogFriendly; wasEnriched = true; }
      if (fields.prelube !== undefined && event.prelube === undefined) { event.prelube = fields.prelube; wasEnriched = true; }

      if (mapLink) { event.locationUrl = mapLink; wasEnriched = true; }
      if (wasEnriched) enriched++;
    }
  }

  return { enriched, cancelled, errors };
}

// ── Adapter class ──

export class SDH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const config = validateSourceConfig<SDH3Config>(
      source.config,
      "SDH3Adapter",
      { kennelCodeMap: "object", kennelNameMap: "object" },
    );

    const baseUrl = source.url
      ? new URL(source.url).origin
      : "https://sdh3.com";
    const { minDate, maxDate } = buildDateWindow(options?.days);
    const isInWindow = (e: RawEventData) => {
      const eventDate = new Date(e.date + "T12:00:00Z");
      return eventDate >= minDate && eventDate <= maxDate;
    };

    const allErrors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const parseErrors: ParseError[] = [];

    // ── Step 1: Fetch hareline (always) and history (when enabled) in parallel ──
    const harelineUrl = `${baseUrl}/hareline.shtml`;
    const historyUrl = `${baseUrl}/history.shtml`;

    const [harelinePage, historyPage] = await Promise.all([
      fetchSDH3Page(harelineUrl),
      config.includeHistory ? fetchSDH3Page(historyUrl) : null,
    ]);

    let hareline: Hareline = { events: [], cancelled: [], unreadRuns: [], unmappedRuns: [] };
    let structureHash: string | undefined;

    if (harelinePage.ok) {
      structureHash = harelinePage.structureHash;
      try {
        hareline = readHareline(harelinePage.$, config, baseUrl);
        // The history rows keep the scrape non-empty, so nothing else would
        // notice a hareline that stopped parsing (#3134). Reconcile would cancel
        // the lost runs as soon as one other run still reads.
        const reason = unreadableHarelineReason(harelinePage.$, hareline);
        if (reason) {
          const msg = `Hareline page: ${reason} (${harelineUrl})`;
          allErrors.push(msg);
          parseErrors.push({ row: 0, section: "hareline", error: msg });
        }
      } catch (err) {
        const msg = `Hareline parse error: ${err instanceof Error ? err.message : String(err)}`;
        allErrors.push(msg);
        parseErrors.push({ row: 0, section: "hareline", error: msg });
      }
    } else {
      allErrors.push(...harelinePage.result.errors);
      if (harelinePage.result.errorDetails?.fetch) {
        errorDetails.fetch = [
          ...(errorDetails.fetch ?? []),
          ...harelinePage.result.errorDetails.fetch,
        ];
      }
    }

    let harelineEvents = hareline.events;
    const cancelled = [...hareline.cancelled];

    // ── Step 2: Process history results ──
    let historyEvents: RawEventData[] = [];

    if (historyPage) {
      if (historyPage.ok) {
        try {
          historyEvents = parseHistoryEvents(historyPage.html, config, baseUrl);
        } catch (err) {
          const msg = `History parse error: ${err instanceof Error ? err.message : String(err)}`;
          allErrors.push(msg);
          parseErrors.push({ row: 0, section: "history", error: msg });
        }
      } else {
        allErrors.push(...historyPage.result.errors);
        if (historyPage.result.errorDetails?.fetch) {
          errorDetails.fetch = [
            ...(errorDetails.fetch ?? []),
            ...historyPage.result.errorDetails.fetch,
          ];
        }
      }
    }

    // ── Step 2b: Enrich events from detail pages ──
    // History events only have date/title/kennel from the index. Hareline events occasionally
    // ship without a title (some events render only labeled fields). Enrichment fetches the
    // event detail page and fills in title/hares/location/description.
    // Enrichment is best-effort; failures are logged but never block the scrape so a
    // single 500 from a detail page can't mark the source unhealthy.
    let historyEnriched = 0;
    if (historyEvents.length > 0) {
      const windowedHistory = historyEvents.filter(isInWindow);
      const enrichResult = await enrichEventsFromDetail(windowedHistory);
      historyEnriched = enrichResult.enriched;
      cancelled.push(...enrichResult.cancelled);
      historyEvents = historyEvents.filter((e) => !enrichResult.cancelled.includes(e));
      if (enrichResult.errors.length > 0) {
        console.warn("[sdh3] history enrichment errors:", enrichResult.errors.slice(0, 3));
      }
    }
    // Enrich hareline events that are missing a title
    const harelineNeedingEnrichment = harelineEvents.filter(
      (e) => isInWindow(e) && e.sourceUrl && !e.title,
    );
    if (harelineNeedingEnrichment.length > 0) {
      const enrichResult = await enrichEventsFromDetail(harelineNeedingEnrichment);
      cancelled.push(...enrichResult.cancelled);
      harelineEvents = harelineEvents.filter((e) => !enrichResult.cancelled.includes(e));
      if (enrichResult.errors.length > 0) {
        console.warn("[sdh3] hareline enrichment errors:", enrichResult.errors.slice(0, 3));
      }
    }

    // ── Step 3: Combine and dedup ──
    // Hareline events win when both pages have the same date+kennel
    const harelineKeys = new Set(
      harelineEvents.map((e) => `${e.date}|${e.kennelTags[0]}`),
    );
    const dedupedHistory = historyEvents.filter(
      (e) => !harelineKeys.has(`${e.date}|${e.kennelTags[0]}`),
    );

    const allEvents = [...harelineEvents, ...dedupedHistory];

    // ── Step 4: Filter by date window ──
    const filteredEvents = allEvents.filter(isInWindow).map(flagCalledOff)
      // #4197: "Turkey Trail: 4 miles Eagle Trail: 5 miles" in the notes.
      .map((e) => ({ ...e, ...readTrailLengths(e.description ?? "") }));
    const cancelledRuns: CancelledRun[] = cancelled
      .filter(isInWindow)
      .map((run) => toCancelledRun(run, { ownPage: true }));

    if (parseErrors.length > 0) {
      errorDetails.parse = parseErrors;
    }

    return {
      events: filteredEvents,
      cancelledRuns,
      errors: allErrors,
      structureHash,
      errorDetails: Object.keys(errorDetails).length > 0 ? errorDetails : undefined,
      diagnosticContext: {
        harelineEventsParsed: harelineEvents.length,
        harelineUnmappedRuns: hareline.unmappedRuns,
        historyEventsParsed: historyEvents.length,
        historyEnriched,
        historyDeduped: historyEvents.length - dedupedHistory.length,
        eventsAfterWindow: filteredEvents.length,
        includeHistory: config.includeHistory ?? false,
      },
    };
  }
}
