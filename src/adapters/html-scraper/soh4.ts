import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import { namedOnAfterVenue } from "../on-after-text";
import { safeFetch } from "../safe-fetch";
import { generateStructureHash } from "@/pipeline/structure-hash";
import * as cheerio from "cheerio";
import type { Element, Text } from "domhandler";
import {
  chronoParseDate,
  parse12HourTime,
  isPlaceholder,
  decodeEntities,
} from "../utils";

/**
 * Reduce a SOH4 trail heading to its theme name, or undefined when the heading
 * carries no name. The site has used two heading shapes:
 *   - "Trail #836: A Romp around Solvay" (through mid-2026)
 *   - "869 – Beaver Moon" / bare "870" (since the Oct 2026 relaunch)
 * The run-number prefix is stripped in both. A heading that is only a run
 * number, or a placeholder like "TBD", yields undefined so the adapter falls
 * back to "SOH4 Trail #N" instead of storing "870" or "TBD" as the title (#2327).
 */
export function cleanTrailTitle(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  // The relaunched theme renders both prefixes ("Trail #868: 868 – Yellow
  // Jackets"), so strip up to two leading run-number tokens.
  let title = decodeEntities(raw).trim();
  for (let i = 0; i < 2; i++) {
    title = title.replace(/^(?:Trail\s*)?#?\d+\s*(?:[-–—:]\s*|$)/i, "").trim();
  }
  if (!title || isPlaceholder(title)) return undefined;
  return title;
}

/**
 * Parse a SOH4 trail page HTML to extract structured event fields.
 *
 * The Events Manager plugin renders fields as:
 *   <strong>Label:</strong> value text </br>
 *   <strong>Label:</strong> <a href="...">linked value</a> </br>
 *
 * All fields are inside a container with class `em-event-single` or the
 * general page content area.
 */
export function parseTrailPageHtml(html: string): {
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  description?: string;
  location?: string;
  locationUrl?: string;
  hares?: string;
  hashCash?: string;
  theme?: string;
  onAfter?: string;
} {
  const $ = cheerio.load(html);

  // Find the event content container
  const container = $(".em-event-single").first();
  if (container.length === 0) {
    return {};
  }

  // Extract labeled fields from <strong>Label:</strong> patterns
  const fields: Record<string, { text: string; href?: string }> = {};
  container.find("strong").each((_i, el) => {
    const label = $(el).text().trim();
    if (!label.endsWith(":")) return;
    const key = label.slice(0, -1).toLowerCase(); // "Hares:" → "hares"

    // Walk siblings after <strong> to collect value text and links
    let text = "";
    let href: string | undefined;
    let node = el.nextSibling;
    while (node) {
      if (node.type === "tag") {
        const tag = (node as Element).tagName?.toLowerCase();
        if (tag === "br" || tag === "strong") break;
        // Extract text from any tag (a, span, em, etc.)
        const $node = $(node);
        text += $node.text().trim();
        // Capture href from <a> tags (or nested <a> inside other tags)
        if (tag === "a") {
          href = $node.attr("href");
        } else {
          const nestedLink = $node.find("a").last();
          if (nestedLink.length) href = nestedLink.attr("href");
        }
      } else if (node.type === "text") {
        text += (node as Text).data || "";
      }
      node = node.nextSibling;
    }
    text = text.trim();
    if (text) fields[key] = { text, href };
  });

  // SOH4 date format: "DayOfWeek - Month DD, YYYY - H:MM pm"
  const DATE_LINE_RE = /(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*-\s*(\w+ \d{1,2},\s*\d{4})/i;

  // Single pass over headings and paragraphs to extract date and description.
  // The date is in an <h4> tag (Cheerio parses it as heading, not paragraph).
  // The container includes a calendar widget and "Upcumming Trails" list with
  // other dates, so we target the specific SOH4 date format and stop before
  // labels, the trail list, or the calendar section.
  let date: string | undefined;
  // The SOH4 date line is "DayOfWeek - Month DD, YYYY - H:MM pm[ - H:MM pm]".
  // The trailing time(s) are the *clean* real start/end (the labeled "Start
  // Time" field carries a joke value like "1:69PM"), so capture them here as a
  // reliable source for #2328 (start fallback) and #2329 (end time).
  let dateLineStart: string | undefined;
  let dateLineEnd: string | undefined;
  const descParagraphs: string[] = [];
  container.find("h1, h2, h3, h4, p").each((_i, el) => {
    const pText = decodeEntities($(el).text().replace(/\s+/g, " ").trim());
    // Extract date from the first matching element
    const dateMatch = !date ? DATE_LINE_RE.exec(pText) : null;
    if (dateMatch) {
      date = chronoParseDate(dateMatch[1], "en-US") ?? undefined;
      const times = [...pText.matchAll(/(\d{1,2}:\d{2}\s*[ap]m)/gi)]
        .map((m) => parse12HourTime(m[1]))
        .filter((t): t is string => Boolean(t));
      if (times[0]) dateLineStart = times[0];
      if (times[1]) dateLineEnd = times[1];
      return; // skip date <p> from description
    }
    // Stop at structured labels, upcumming trails list, or calendar widget
    if (/\bHares?\s*:|Location\s*:|Start Time\s*:|Hash Cash\s*:|Theme\s*:|On[ -]?After\s*:/i.test(pText)) return false;
    if (/upcumming|today\s+sun\s+mon/i.test(pText)) return false;
    if (pText) descParagraphs.push(pText);
  });
  let description = descParagraphs.length > 0 ? descParagraphs.join("\n") : undefined;

  // Extract title from first heading or page <title>
  const rawTitle = container.find("h1, h2").first().text().trim()
    || $("h1").first().text().trim()
    || $("title").text().replace(/\s*\|.*$/, "").trim()
    || undefined;

  // Parse start time — SOH4 uses "1:69PM (AKA 2:09 pm)" format
  let startTime: string | undefined;
  const timeText = fields["start time"]?.text;
  if (timeText) {
    // Prefer the "AKA" real time if present (hash humor: "1:69PM" is not a real time)
    const akaMatch = /\(AKA\s+(.+?)\)/i.exec(timeText);
    if (akaMatch) {
      startTime = parse12HourTime(akaMatch[1]);
    }
    if (!startTime) {
      startTime = parse12HourTime(timeText);
    }
  }
  // Fall back to the clean date-line time when the labeled field is missing or
  // unparseable — without this, an early-start trail loses its time and merge
  // applies the kennel's default 6:09 PM (#2328).
  if (!startTime) startTime = dateLineStart;
  const endTime = dateLineEnd;
  // Clean description
  if (description) {
    description = description
      .replace(/https?:\/\/(?:maps\.app\.goo\.gl|maps\.google\.com|www\.google\.com\/maps)\S*/g, "")
      .replace(/Please include hash name and date of trail in description\.?/gi, "")
      .trim() || undefined;
  }

  // Map extracted fields
  const hares = fields["hares"]?.text || fields["hare"]?.text;
  const location = fields["location"]?.text;
  const locationUrl = fields["location"]?.href;
  const hashCash = fields["hash cash"]?.text;
  const theme = fields["theme"]?.text;
  const onAfter = fields["on-after"]?.text;

  return {
    title: rawTitle,
    date,
    startTime,
    endTime,
    description,
    location: location && !isPlaceholder(location) ? location : undefined,
    locationUrl: location && !isPlaceholder(location) ? locationUrl : undefined,
    hares: hares && !isPlaceholder(hares) ? hares : undefined,
    hashCash,
    theme,
    onAfter,
  };
}

/**
 * Parse RSS XML to extract trail URLs.
 * Returns an array of { url, title } for each <item> in the feed.
 */
export function parseRssItems(xml: string): Array<{ url: string; title: string }> {
  const $ = cheerio.load(xml, { xml: true });
  const items: Array<{ url: string; title: string }> = [];

  $("item").each((_i, el) => {
    const link = $(el).find("link").first().text().trim();
    const title = $(el).find("title").first().text().trim();
    if (link) {
      items.push({ url: link, title });
    }
  });

  return items;
}

/**
 * Extract trail number from a SOH4 trail URL.
 * e.g., "https://www.soh4.com/trails/821/" → 821
 */
export function extractTrailNumber(url: string): number | undefined {
  const match = /\/trails\/(\d+)\/?/.exec(url);
  return match ? parseInt(match[1], 10) : undefined;
}

/**
 * Syracuse On-On-Dog-A Hash House Harriers & Harriettes (SOH4) Adapter
 *
 * Uses a two-phase approach:
 * 1. Fetch RSS feed at /trails/feed/ for trail index (URLs + titles)
 * 2. For each trail, fetch the HTML page and parse structured fields
 *    from <strong>Label:</strong> patterns rendered by Events Manager plugin
 *
 * The structured fields (Hares, Location, Start Time, Hash Cash, Theme,
 * On-After) are in the raw HTML — no browser rendering required.
 */
export class SOH4Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const feedUrl = source.url || "https://www.soh4.com/trails/feed/";

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    // Phase 1: Fetch RSS feed.
    // soh4.com sits behind Cloudflare, which 403s Vercel's datacenter IP
    // (#2243). Route the feed + every trail page through the NAS residential
    // proxy so requests egress from a residential IP. Both endpoints are plain
    // server-rendered XML/HTML (no JS challenge), so proxied GETs suffice.
    const fetchStart = Date.now();
    let rssResponse: Response;
    try {
      rssResponse = await safeFetch(feedUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
        useResidentialProxy: true,
      });
    } catch (err) {
      const message = `Fetch failed: ${err}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: feedUrl, message }] } };
    }

    if (!rssResponse.ok) {
      const message = `HTTP ${rssResponse.status}: ${rssResponse.statusText}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: feedUrl, status: rssResponse.status, message }] } };
    }

    const rssXml = await rssResponse.text();
    const structureHash = generateStructureHash(rssXml);
    const items = parseRssItems(rssXml);
    const rssFetchMs = Date.now() - fetchStart;

    // Phase 2: Fetch + parse HTML for each trail (batched, processed inline for GC)
    const BATCH_SIZE = 5;
    const htmlFetchStart = Date.now();
    let htmlFetched = 0;
    for (let b = 0; b < items.length; b += BATCH_SIZE) {
      const batch = items.slice(b, b + BATCH_SIZE);
      const batchResults = await Promise.allSettled(
        batch.map(async (item) => {
          const trailUrl = item.url.endsWith("/") ? item.url : `${item.url}/`;
          const response = await safeFetch(trailUrl, {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
            useResidentialProxy: true,
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} for ${trailUrl}`);
          }
          const html = await response.text();
          return { html, trailUrl: item.url, rssTitle: item.title };
        }),
      );

      // Process each result immediately so HTML can be GC'd before next batch
      for (let j = 0; j < batchResults.length; j++) {
        const result = batchResults[j];
        const itemIdx = b + j;
        if (result.status === "rejected") {
          const message = `HTML fetch error for ${items[itemIdx].url}: ${result.reason}`;
          errors.push(message);
          (errorDetails.fetch ??= []).push({ url: items[itemIdx].url, message });
          continue;
        }

        htmlFetched++;
        const { html, trailUrl, rssTitle } = result.value;

        try {
          const fields = parseTrailPageHtml(html);
          let date = fields.date;
          if (!date) {
            // Fall back to parsing date from RSS title
            date = chronoParseDate(rssTitle, "en-US") ?? undefined;
            if (!date) {
              errors.push(`No date found for trail: ${trailUrl}`);
              (errorDetails.parse ??= []).push({ row: itemIdx, error: "No date in HTML or RSS title", rawText: html.slice(0, 2000) });
              continue;
            }
          }

          const trailNumber = extractTrailNumber(trailUrl);

          const title = cleanTrailTitle(fields.title || rssTitle);

          // Build description with extra prose metadata. Cost (Hash Cash), the end
          // time (#2329) and a named on-after venue (#4007) live in their own Event
          // columns, so they are no longer folded into the description text.
          const onAfter = fields.onAfter ? namedOnAfterVenue(fields.onAfter) : undefined;
          const descParts: string[] = [];
          if (fields.description) descParts.push(fields.description);
          if (fields.theme) descParts.push(`Theme: ${fields.theme}`);
          // Text that names no venue but says more than "TBD" stays readable here.
          if (onAfter === null && !isPlaceholder(fields.onAfter ?? "")) descParts.push(`On-After: ${fields.onAfter}`);

          const event: RawEventData = {
            date,
            kennelTags: ["soh4"],
            runNumber: trailNumber,
            title: title || (trailNumber ? `SOH4 Trail #${trailNumber}` : "SOH4 Trail"),
            description: descParts.length > 0 ? descParts.join("\n") : undefined,
            location: fields.location,
            locationUrl: fields.locationUrl,
            hares: fields.hares,
            startTime: fields.startTime,
            endTime: fields.endTime,
            cost: fields.hashCash,
            onAfter,
            sourceUrl: trailUrl,
          };

          events.push(event);
        } catch (err) {
          errors.push(`Parse error for ${trailUrl}: ${err}`);
          (errorDetails.parse ??= []).push({ row: itemIdx, error: String(err), rawText: html.slice(0, 2000) });
        }
      }
    }
    const htmlFetchMs = Date.now() - htmlFetchStart;

    return {
      events,
      errors,
      structureHash,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        rssItemsFound: items.length,
        htmlFetched,
        eventsParsed: events.length,
        rssFetchMs,
        htmlFetchMs,
        totalFetchMs: rssFetchMs + htmlFetchMs,
      },
    };
  }
}
