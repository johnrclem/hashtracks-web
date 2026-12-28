import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import { isPlaceholder, filterEventsByWindow, stripHtmlTags, CTA_EMBEDDED_PATTERNS, MS_PER_DAY } from "../utils";
import { describeFetchError, safeFetch } from "../safe-fetch";
import { localDateTimeInZone } from "@/lib/timezone";

const DEFAULT_URL = "https://makesweat.com/cityhash#hashes";
/** The public feed makesweat.com/cityhash fills its run cards from. */
const FEED_URL = "https://makesweat.com/service/event_m.php";
/** Makesweat's id for the City Hash House Harriers. */
const CLUB_ID = "5";
const DEFAULT_TIMEZONE = "Europe/London";
const DEFAULT_DAYS = 90;

// "Hare - Bottle Job" or "Hare: Sort Yourself out" (#3332).
const HARE_LINE_RE = /\bHares?\s*[-–—:]\s*(\S[^\n]*)?/i;

// "Theme: Burns night" or "Theme - Santas Express Delivery R*n", on its own line (#3333).
// Spaces and tabs only around the mark: `\s` would cross a blank "Theme:" into the next line.
const THEME_LINE_RE = /^Theme[ \t\u00a0]*[-–—:][ \t\u00a0]*(\S.*)$/im;
const QUOTES = new Set(['"', "'", "“", "”", "‘", "’"]);

/** The description's theme line, without quotes around it; undefined for none or "TBC". */
function themeFromDescription(descText: string): string | undefined {
  let theme = THEME_LINE_RE.exec(descText)?.[1].trim() ?? "";
  if (theme.length > 1 && QUOTES.has(theme[0]) && QUOTES.has(theme.at(-1) ?? "")) {
    theme = theme.slice(1, -1).trim();
  }
  return theme && !isPlaceholder(theme) ? theme : undefined;
}

/** One run in the feed (the fields we read; it also carries attendees, which we leave alone). */
export interface MakesweatEvent {
  EventID: string;
  Title: string;
  /** "YYYY-MM-DD HH:MM:SS" in UTC: 18:00 in July is a 19:00 run. */
  StartTime: string;
  tz?: string | null;
  /** HTML. */
  Description?: string | null;
  Venue?: string | null;
  Address?: string | null;
  Postcode?: string | null;
  Ptransport?: string | null;
  Vnotes?: string | null;
}

function isMakesweatEvent(row: unknown): row is MakesweatEvent {
  const r = row as Partial<MakesweatEvent> | null;
  return (
    typeof r === "object" && r !== null &&
    typeof r.EventID === "string" && typeof r.Title === "string" && typeof r.StartTime === "string"
  );
}

/** Turn a feed run into a RawEvent; null when its title or start time can't be read. */
export function parseMakesweatEvent(run: MakesweatEvent, sourceUrl: string): RawEventData | null {
  // Title: "City Hash R*n #1912 International Women's Day"
  const rawTitle = run.Title.trim();
  const start = localDateTimeInZone(new Date(`${run.StartTime.replace(" ", "T")}Z`), run.tz || DEFAULT_TIMEZONE);
  if (!rawTitle || !start) return null;
  const { date, time: startTime } = start;

  // Run number from #NNNN
  const runNumMatch = rawTitle.match(/#(\d+)/);
  const runNumber = runNumMatch ? parseInt(runNumMatch[1], 10) : undefined;

  // Hares from the description — match "Hare(s) - Name". CTA-shaped values
  // ("We need a Hare, Contact Full Load!", "Hare needed", etc.) flow through to
  // the merge pipeline's sanitizeHares which uses CTA_EMBEDDED_PATTERNS to
  // recognize them and write `haresText: null`. This is the only path that
  // CLEARS a stale haresText on an existing canonical event — returning
  // `undefined` here would leave the merge UPDATE branch as a no-op for the
  // hares field, so a value like "69 Virgins to Paradise" (#949) would persist
  // forever even after the source switched to a placeholder. See #963.
  let hares: string | null | undefined;
  const descText = stripHtmlTags(run.Description ?? "", "\n");
  if (descText) {
    const hareMatch = HARE_LINE_RE.exec(descText);
    if (hareMatch) {
      // Empty string (not undefined) signals "field present but empty" so the
      // merge UPDATE path fires and sanitizeHares("") returns null, clearing
      // any stale value. Returning undefined would skip the haresText write
      // entirely and leave stale data forever. See #949.
      hares = (hareMatch[1] ?? "").trim();
    } else if (CTA_EMBEDDED_PATTERNS.some((re) => re.test(descText.split("\n")[0]))) {
      // #3332 "Hare needed contact the hareraiser": no hare yet, so clear one the
      // card listed before (it may have moved to another run).
      hares = null;
    }
  }

  // Venue fields
  const venueName = (run.Venue ?? "").trim();
  const venueAddress = (run.Address ?? "").trim();
  const venuePostcode = (run.Postcode ?? "").trim();
  const venueStation = (run.Ptransport ?? "").trim();
  const venueNotes = (run.Vnotes ?? "").trim();

  // Build composite location: "Pub Name, Street Address, Postcode"
  // Normalize UK postcodes jammed against venue name without separator
  // (e.g., "Pub NameSW98AG" → "Pub Name, SW9 8AG") but leave properly
  // separated names like "Old Star, London E8 2HG" unchanged.
  let location: string | undefined;
  if (venueName && !isPlaceholder(venueName)) {
    let normalizedName = venueName;
    // Only match postcode directly abutting a letter (no comma/space separator).
    // Use [a-z] not \w to avoid false-positives on venue names ending in digits.
    const jammedPostcode = normalizedName.match(/([a-z])([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/i);
    if (jammedPostcode) {
      const pc = jammedPostcode[2].replace(/^([A-Z]{1,2}\d[A-Z\d]?)\s?(\d[A-Z]{2})$/i, "$1 $2");
      normalizedName = normalizedName.slice(0, (jammedPostcode.index ?? 0) + 1).trim();
      const parts = [normalizedName, venueAddress].filter(Boolean);
      parts.push(pc);
      location = parts.join(", ");
    } else {
      const parts = [normalizedName, venueAddress].filter(Boolean);
      if (venuePostcode && !parts.some((p) => p.includes(venuePostcode))) {
        parts.push(venuePostcode);
      }
      location = parts.join(", ");
    }
  }

  // Build description with station + venue notes
  const descParts: string[] = [];
  if (venueStation) {
    descParts.push(`Nearest station: ${venueStation}`);
  }
  if (venueNotes) {
    descParts.push(venueNotes);
  }
  const description = descParts.length > 0 ? descParts.join(". ") : undefined;

  // Build clean title: strip prefix, strip "@ Venue" suffix, strip date
  const cardTheme = rawTitle
    .replace(/City Hash R\*?n\s*#\d+\s*/i, "") // strip "City Hash R*n #NNNN"
    .replace(/@\s*.+$/, "")                     // strip "@ Venue Name"
    .replace(/[-–—]\s*\d{1,2}(?:st|nd|rd|th)\s+\w+\s+\d{2,4}/i, "") // strip date
    .trim()
    .replace(/^[-–—]\s*/, "")  // strip leading dash
    .trim();
  // The card title rarely carries the theme; the hares type it in the description.
  const theme = cardTheme || themeFromDescription(descText);

  const title = theme
    ? `City Hash Run #${runNumber} - ${theme}`
    : `City Hash Run #${runNumber}`;

  // External links
  const externalLinks = [{ url: `https://makesweat.com/event.html?id=${run.EventID}`, label: "Makesweat" }];

  return {
    date,
    kennelTags: ["cityh3"],
    runNumber,
    title,
    hares,
    location,
    startTime,
    sourceUrl,
    description,
    externalLinks,
  };
}

/** The feed's query time format, in UTC. */
function feedTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * City Hash (London) Makesweat Scraper
 *
 * makesweat.com/cityhash is a JavaScript page that draws its run cards from a
 * public JSON feed; this reads the feed. The page itself can't be rendered any
 * more: the site answers our headless browser with 403 (#3961).
 */
export class CityHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const sourceUrl = source.url || DEFAULT_URL;
    const days = options?.days ?? DEFAULT_DAYS;
    const url = new URL(FEED_URL);
    url.searchParams.set("listevents", "1");
    url.searchParams.set("clubid", CLUB_ID);
    // From yesterday, as past runs aren't on the page either.
    url.searchParams.set("start", feedTime(Date.now() - MS_PER_DAY));
    url.searchParams.set("end", feedTime(Date.now() + days * MS_PER_DAY));

    const fetchStart = Date.now();
    let runs: unknown[];
    try {
      const res = await safeFetch(url.toString(), {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)", Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body: unknown = await res.json();
      // The feed answers a wrong query with `[]`, so an empty list isn't "no runs".
      if (!Array.isArray(body) || body.length === 0) throw new Error("unexpected payload (not a non-empty run list)");
      runs = body;
    } catch (err) {
      const message = `City Hash feed fetch failed: ${describeFetchError(err)}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: url.toString(), message }] } };
    }

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    for (const [i, run] of runs.entries()) {
      const event = isMakesweatEvent(run) ? parseMakesweatEvent(run, sourceUrl) : null;
      if (event) {
        events.push(event);
        continue;
      }
      // Named fields only: a feed row also lists who is attending.
      const { EventID, Title, StartTime } = (run ?? {}) as Partial<MakesweatEvent>;
      const error = `Could not parse run ${i}: ${JSON.stringify({ EventID, Title, StartTime })}`;
      errors.push(error);
      (errorDetails.parse ??= []).push({ row: i, section: "feed", field: "date", error });
    }

    return {
      events: filterEventsByWindow(events, days),
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        fetchMethod: "makesweat-feed",
        runsFetched: runs.length,
        eventsParsed: events.length,
        fetchDurationMs: Date.now() - fetchStart,
      },
    };
  }
}
