/**
 * Copenhagen H3 (CH3) — HTML scraper for the ch3.dk Runlist (#3303).
 *
 * The site is CMSimple with a custom `Ch3Runlist` plugin. `div.Ch3Runlist` holds
 * one entry per run, each opened by a dated bold heading and followed by
 * `Time:` / `Hare:` / `Location:` label lines, two link lines (Google Maps,
 * Rejseplanen), an optional note and an "add to Google Calendar" link:
 *
 *   <p><b>2026-12-19 CH3 2767</b><br>
 *   Time:<br>&nbsp;&nbsp;14:30 (Saturday)<br>
 *   Hare:<br>&nbsp;&nbsp;Stains the Sheets<br>
 *   Location:<br>&nbsp;&nbsp;Gentofte station
 *   <br>(<a …>Google</a>) <br>(<a …>Rejseplanen</a>) <br>Note … <br><a …><img …></a>
 *
 * An entry with no details is `<b>…</b><br><xmp>?</xmp>` with no `<p>` before
 * the next heading, so entries are split on the dated heading, not on `<p>`.
 * The page also lists CH4 and RDH3 runs; only `CH3 <number>` / `CH3 <nn>xx`
 * headings are kept (CH4 has its own source, and RDH3's calendar has two
 * events per date that a single Runlist row can't match). The Google link's
 * `dates=` value is always UTC+2, so the time comes from the `Time:` label.
 */

import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import { onAfterFromPatterns } from "../on-after-text";
import { fetchHTMLPage, decodeEntities, stripHtmlTags, stripPlaceholder, filterEventsByWindow } from "../utils";

const KENNEL_TAG = "ch3-dk";
const DEFAULT_URL = "https://ch3.dk/?Runlist";

const RE_DATED_HEADING = /<b>(\d{4}-\d{2}-\d{2} [^<]*)<\/b>/gi;
const RE_CH3_HEADING = /^(\d{4}-\d{2}-\d{2}) CH3 (\d{3,4}|\d{1,2}xx)\b(.*)$/i;
const RE_THEME_PREFIX = /^\s*[-–—:]\s*/;
// Images go first, so a linked image leaves a plain text anchor for RE_ANCHOR.
const RE_IMG = /<img\b[^>]*>/gi;
const RE_ANCHOR = /<a\b[^>]*>[^<]*<\/a>/gi;
const RE_XMP = /<xmp>[^<]*<\/xmp>/gi;
const RE_LABEL = /^(Time|Hares?|Location):\s*(.*)$/i;
const RE_EMPTY_PARENS = /^\(\s*\)$/;
const RE_LEADING_TIME = /^(\d{1,2})[:.]?(\d{2})(?!\d)/;
/** "On In at Hviids Vinstue, Kongens Nytorv 19." in the note (#4008). */
const ON_AFTER_PATTERNS = [/^On[- ]In at ([^\n]+?)\.?$/im];
const RE_EXTRA_PLACEHOLDER = /^(?:live hare|x+)$/i;

/**
 * Text of an entry's body, one trimmed line per `<br>`, links and `<xmp>` removed. Blank lines
 * are kept: a label's value is the line right after it, and an empty value must stay empty
 * instead of taking the note below it.
 */
function htmlToLines(html: string): string[] {
  // stripHtmlTags turns `<br>` into the separator, decodes entities and folds `&nbsp;` into spaces.
  return stripHtmlTags(html.replace(RE_IMG, "").replace(RE_ANCHOR, "").replace(RE_XMP, ""), "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !RE_EMPTY_PARENS.test(line));
}

function cleanValue(value: string | undefined): string | undefined {
  const v = stripPlaceholder(value);
  return v && !RE_EXTRA_PLACEHOLDER.test(v) ? v : undefined;
}

/** A clean leading "14:30" / "14.30" / "1430"; prose ("Walkers 10:00, Runners 11:00") is undefined. */
export function parseCh3Time(value: string | undefined): string | undefined {
  const m = value ? RE_LEADING_TIME.exec(value.trim()) : null;
  if (!m) return undefined;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return undefined;
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
}

/** Parse one entry. Returns null for a heading that isn't a CH3 run. */
function parseCh3Entry(heading: string, body: string, sourceUrl: string): RawEventData | null {
  const h = RE_CH3_HEADING.exec(decodeEntities(heading).trim());
  if (!h) return null;
  const [, date, runToken, rest] = h;
  const runNumber = /^\d+$/.test(runToken) ? Number(runToken) : undefined;
  const theme = cleanValue(rest.replace(RE_THEME_PREFIX, ""));

  const fields = new Map<string, string>();
  const notes: string[] = [];
  const lines = htmlToLines(body);
  for (let i = 0; i < lines.length; i++) {
    const line = lines.at(i) ?? "";
    const label = RE_LABEL.exec(line);
    if (!label) {
      // Free text only counts as the note once the labelled fields are done.
      if (line && fields.has("location")) notes.push(line);
      continue;
    }
    const key = label[1].toLowerCase().replace(/s$/, "");
    let value = label[2];
    const next = lines.at(i + 1);
    if (!value && next !== undefined && !RE_LABEL.test(next)) {
      value = next;
      i++;
    }
    fields.set(key, value);
  }

  const description = notes.length ? notes.join("\n") : undefined;
  const onAfter = onAfterFromPatterns(description ?? "", ON_AFTER_PATTERNS);
  return {
    date,
    kennelTags: [KENNEL_TAG],
    runNumber,
    title: theme,
    startTime: parseCh3Time(fields.get("time")),
    hares: cleanValue(fields.get("hare")),
    location: cleanValue(fields.get("location")),
    description,
    ...(onAfter === undefined ? {} : { onAfter }),
    sourceUrl,
  };
}

/** Parse the inner HTML of `div.Ch3Runlist`. */
export function parseCh3Runlist(
  html: string,
  sourceUrl: string,
): { events: RawEventData[]; headings: number; error?: string } {
  const matches = [...html.matchAll(RE_DATED_HEADING)];
  if (matches.length === 0) return { events: [], headings: 0, error: "No dated headings in div.Ch3Runlist" };

  const events: RawEventData[] = [];
  matches.forEach((m, idx) => {
    const start = m.index + m[0].length;
    const next = matches.at(idx + 1);
    const event = parseCh3Entry(m[1], html.slice(start, next?.index), sourceUrl);
    if (event) events.push(event);
  });
  // CH3 runs weekly: dated headings with no CH3 among them means the markup changed.
  const error = events.length === 0 ? `No CH3 entries among ${matches.length} dated headings` : undefined;
  return { events, headings: matches.length, error };
}

export class Ch3DkAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const sourceUrl = source.url || DEFAULT_URL;
    const page = await fetchHTMLPage(sourceUrl);
    if (!page.ok) return page.result;
    const { $, structureHash, fetchDurationMs } = page;

    const container = $("div.Ch3Runlist");
    const parsed = container.length
      ? parseCh3Runlist(container.html() ?? "", sourceUrl)
      : { events: [], headings: 0, error: "div.Ch3Runlist not found" };
    const events = filterEventsByWindow(parsed.events, options?.days ?? 365);
    return {
      events,
      errors: parsed.error ? [parsed.error] : [],
      structureHash,
      errorDetails: parsed.error ? { parse: [{ row: -1, section: "runlist", error: parsed.error }] } : undefined,
      diagnosticContext: {
        headingsFound: parsed.headings,
        ch3Entries: parsed.events.length,
        eventsParsed: events.length,
        fetchDurationMs,
      },
    };
  }
}
