import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { hasAnyErrors } from "../types";
import { fetchBloggerPosts } from "../blogger-api";
import { applyDateWindow, isPlaceholder, MONTHS, stripHtmlTags } from "../utils";
import { extractHares } from "../hare-extraction";
import { inferYearClosestToPublish } from "../year-inference";

/**
 * Run heading: `Hash N+340 "Praça dos Orixás Hash"`. The kennel's post-reboot
 * numbering uses an `N+` prefix; `runNumber` stores the bare integer (340).
 * Posts without this marker (away-hash weekends, Hashmas/Earth-Day socials)
 * are not runs and are skipped.
 */
const RUN_RE = /Hash\s+N\+(\d+)/i;

/**
 * In-body date line: `Sunday, 7th of June` — ordinal day + "of" + month name,
 * with NO YEAR. Trailing `\b` so the month group can't eat a glued token
 * ("February14th"). No `/i` flag (Sonar S5869): in this source the month is
 * always a capitalised English name (resolved through the English-only MONTHS
 * map) and the ordinal suffix + "of" are lowercase, so the class never needs
 * case-folding.
 */
const DATE_RE = /(\d{1,2})(?:st|nd|rd|th)?\s+of\s+([A-Za-z]+)\b/;

/**
 * Venue labels, matched per-line (both anchored to the whole line so prose like
 * "start at the park…" — no colon — can never match):
 *  - inline form `Start: <venue>` / `Start Location: <venue>` / `📍 Start: <venue>`
 *    (the venue is on the same line; ~15% of posts)
 *  - heading-only form `📍 Start` / `Start` on its own line, with the venue on
 *    the NEXT line (the 📍 Start pattern used by recent posts, e.g. N+335)
 * Capture starts at a non-space char. ` Location` is a literal (not `\s*Location`)
 * and the colon is literal with no leading `\s*`, avoiding the adjacent-`\s*`
 * quantifier shape Sonar S5852 flags as super-linear. Posts with neither form
 * leave `location` undefined (merge geocodes the kennel/region centroid).
 */
const LOCATION_INLINE_RE = /^(?:📍\s*)?Start(?:ing)?(?: Location| Point)?:\s*(\S.*)/i;
const LOCATION_HEADING_RE = /^(?:📍\s*)?Start(?:ing)?(?: Location| Point)?:?\s*$/i;
/**
 * `📍 Start at <venue>` / `📍 Start at` + venue on the next line (N+349, #3092).
 * Only with the pin, so a prose line that happens to begin "Start at …" never
 * counts as a label.
 */
const PIN_START_AT_RE = /^📍\s*Start(?:ing)? at(?:\s+(\S.*))?$/i;
/** A label the blog's hard-wrap cut after "Starting" (`📍 Starting` / `Point: …`, N+351). */
const WRAPPED_LABEL_HEAD_RE = /^(?:📍\s*)?Start(?:ing)?$/i;
const WRAPPED_LABEL_TAIL_RE = /^(?:Point|Location)\b/i;

/**
 * Conservative prose-location fallback (#1982). Recent posts bury the meeting
 * point in the lede prose ("This week we gather at Praça dos Orixás, where…")
 * instead of a structured `Start:` line. Anchor on a gather/meet verb + "at"
 * and capture a proper-noun place (capitalised initial — no /i, so the `[A-Z]`
 * guard genuinely rejects "…meet at the park"). Bounded to the place phrase by
 * stopping at the first comma/period/semicolon. Used ONLY when no structured
 * `Start:` form matched; ambiguous lower-case prose stays undefined.
 */
const PROSE_LOCATION_RE = /\b(?:[Gg]ather|[Mm]eet)(?:ing)?\s+(?:this\s+week\s+)?at\s+([A-Z][^,.;(\n]{2,60})/; // NOSONAR — single bounded char-class capture (stops at , . ; ( newline), linear

const DEFAULT_BLOG_URL = "https://brasiliah3.blogspot.com/";

/** Structured fields extracted from one Blogspot post body. */
export interface ParsedBrasiliaPost {
  runNumber: number;
  date: string; // YYYY-MM-DD
  title?: string;
  // Tri-state mirrors RawEventData.hares: string (real), null (explicit clear
  // of a stale canonical haresText, #2032), undefined (no signal — preserve).
  hares?: string | null;
  location?: string;
  sourceUrl: string;
}

/** Parse the `Dth of Month` date line and resolve its year from the publish date. */
function parseRunDate(body: string, publishedIso: string): string | null {
  const match = DATE_RE.exec(body);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const month = MONTHS[match[2].toLowerCase().slice(0, 3)];
  if (!month || day < 1 || day > 31) return null;
  return inferYearClosestToPublish(day, month, publishedIso);
}

/**
 * Collapse blank lines that immediately follow a label line (one ending in
 * `:`). The blog double-spaces its role-header from the hare name
 * ("This week's perpetrator:\n\n\nSperm Bank"); bringing the name adjacent lets
 * the shared extractHares continuation pick it up. Blank lines elsewhere — in
 * particular AFTER the name — are preserved, so trailing prose still terminates
 * collection. Pure string ops (no regex quantifiers) to stay ReDoS-clear.
 */
function collapseBlankLinesAfterLabel(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    if (lines[i].trimEnd().endsWith(":")) {
      while (i + 1 < lines.length && lines[i + 1].trim() === "") i++;
    }
  }
  return out.join("\n");
}

/** Trim a candidate venue, rejecting empty/placeholder text. */
function cleanVenue(text: string): string | undefined {
  const venue = text.trim();
  if (!venue || isPlaceholder(venue)) return undefined;
  return venue;
}

/** Rejoin a venue label the hard-wrap split in two (`📍 Starting` + `Point: SQN 309`). */
function joinWrappedLabels(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i + 1];
    if (next !== undefined && WRAPPED_LABEL_HEAD_RE.test(lines[i]) && WRAPPED_LABEL_TAIL_RE.test(next)) {
      out.push(`${lines[i]} ${next}`);
      i++;
    } else {
      out.push(lines[i]);
    }
  }
  return out;
}

/**
 * Extract a clean venue: prefer a structured `Start`/`Starting Point`-labelled
 * line (inline or heading, `📍 Start at`), then fall back to the conservative
 * prose pattern (#1982). Returns undefined when neither matches.
 */
function parseLocation(body: string): string | undefined {
  const lines = joinWrappedLabels(body.split("\n").map((line) => line.trim()).filter(Boolean));
  for (let i = 0; i < lines.length; i++) {
    const pinStartAt = PIN_START_AT_RE.exec(lines[i]);
    if (pinStartAt) return cleanVenue(pinStartAt[1] ?? lines[i + 1] ?? "");
    const inline = LOCATION_INLINE_RE.exec(lines[i]);
    if (inline) return cleanVenue(inline[1]);
    if (LOCATION_HEADING_RE.test(lines[i]) && i + 1 < lines.length) {
      return cleanVenue(lines[i + 1]);
    }
  }
  const prose = PROSE_LOCATION_RE.exec(body);
  if (prose) return cleanVenue(prose[1]);
  return undefined;
}

/**
 * Parse a single Brasilia H3 Blogspot post body into structured fields.
 *
 * A post is a run only if it carries a `Hash N+NNN` heading AND a parseable
 * date line; otherwise it returns null (skipped). The heading line itself is
 * the source title (`Hash N+340 "Praça dos Orixás Hash"`, #1983) — captured
 * verbatim rather than letting merge synthesize a generic "Trail #N". Hares are
 * read from the role-header template the blog uses ("🐾 The Hare / This week's
 * perpetrator: <name>", "The Hares:", "Perpetrator(s):") via the shared
 * extractHares helper (#1981) — blank lines are collapsed first so the header→
 * name continuation is adjacent.
 *
 * Exported so the one-shot history backfill can reuse it as a throwaway
 * extractor over the full Blogger archive (the backfill itself commits the
 * curated JSON output, not this parser). `postTitle` is the Blogger post title
 * (often empty on this blog); the body heading line is preferred when present.
 */
export function parseBrasiliaPost(
  body: string,
  publishedIso: string,
  url: string,
  postTitle = "",
): ParsedBrasiliaPost | null {
  const runMatch = RUN_RE.exec(body);
  if (!runMatch) return null;
  const runNumber = Number.parseInt(runMatch[1], 10);
  if (!Number.isFinite(runNumber)) return null;

  // Anchor date + venue extraction to the text following the run heading. The
  // canonical body is `Hash N+NNN ...\n<date line>\n... Start: <venue>`, so a
  // prepended recap of a previous run cannot supply an earlier "Dth of Month"
  // or "Start:" line that would otherwise win the first-match search.
  const afterHeading = body.slice(runMatch.index);

  const date = parseRunDate(afterHeading, publishedIso);
  if (!date) return null;

  return {
    runNumber,
    date,
    title: parseTitle(afterHeading, postTitle),
    // Collapse blanks between the role-header and the name so extractHares'
    // continuation reaches it; the blank AFTER the name is preserved, so the
    // surrounding jokey prose never bleeds in (#1981).
    hares: extractHares(collapseBlankLinesAfterLabel(afterHeading)),
    location: parseLocation(afterHeading),
    sourceUrl: url,
  };
}

/** Lines a hard-wrapped heading may span. */
const MAX_HEADING_LINES = 3;

function quoteCount(text: string): number {
  let count = 0;
  for (const ch of text) if (ch === '"' || ch === "“" || ch === "”") count++;
  return count;
}

/**
 * The blog hard-wraps its HTML, so the heading's quoted theme can be cut
 * (`Hash N+349 "Parque` / `Ecológico Hash"`) or start on the next line
 * (`Hash N+347` / `"Jardim de Burle Marx Hash"`). Rejoin those lines (#3092).
 */
function joinWrappedHeading(lines: string[]): string {
  let heading = lines[0] ?? "";
  for (let i = 1; i < Math.min(lines.length, MAX_HEADING_LINES); i++) {
    const quotes = quoteCount(heading);
    const unclosed = quotes % 2 === 1;
    const themeOnNextLine = quotes === 0 && quoteCount(lines[i].slice(0, 1)) === 1;
    if (!unclosed && !themeOnNextLine) break;
    heading = `${heading} ${lines[i]}`;
  }
  return heading;
}

/**
 * The run heading line is the source title (carries the quoted theme). Prefer
 * it; fall back to the Blogger post title if the heading is somehow malformed.
 * Length-guarded so a stray un-split body never becomes a runaway title.
 */
function parseTitle(afterHeading: string, postTitle: string): string | undefined {
  const headingLine = joinWrappedHeading(afterHeading.split("\n").map((line) => line.trim()).filter(Boolean));
  if (headingLine.includes("N+") && headingLine.length <= 120) return headingLine;
  const fallback = postTitle.trim();
  return fallback.length > 0 && fallback.length <= 120 ? fallback : undefined;
}

/**
 * Brasilia H3 Blogspot Adapter (Brasília, Brazil — HashTracks' first Brazil
 * kennel). Reads brasiliah3.blogspot.com trail announcements via the Blogger
 * API v3 (keyed by GOOGLE_CALENDAR_API_KEY to bypass cloud-IP 403s).
 *
 * Each post is one biweekly Sunday run. Run number, date (year inferred from
 * the publish date), title (the `Hash N+NNN "<theme>"` heading), hares (the
 * blog's role-header template), and venue are parsed from the post body. This
 * adapter fetches a recent window only; the full archive back to 2019 loads via
 * the one-shot backfill, and `Source.config.upcomingOnly` keeps reconciliation
 * from cancelling it.
 */
export class BrasiliaH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const baseUrl = source.url || DEFAULT_BLOG_URL;
    const days = options?.days ?? source.scrapeDays ?? 90;

    // 25 posts amply covers scrapeDays=90: at a biweekly cadence that's ~6-7
    // runs plus the occasional social post per window. The full archive loads
    // via the one-shot backfill, not this fetch — bump if scrapeDays grows.
    const bloggerResult = await fetchBloggerPosts(baseUrl, 25);

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    if (bloggerResult.error) {
      const message = `Blogger API fetch failed: ${bloggerResult.error.message}`;
      errors.push(message);
      errorDetails.fetch = [{ url: baseUrl, status: bloggerResult.error.status, message }];
      return { events, errors, errorDetails };
    }

    for (const post of bloggerResult.posts) {
      const body = stripHtmlTags(post.content, "\n");
      const parsed = parseBrasiliaPost(body, post.published, post.url, post.title);
      if (!parsed) continue;
      events.push({
        date: parsed.date,
        kennelTags: ["brasilia-h3"],
        runNumber: parsed.runNumber,
        title: parsed.title,
        hares: parsed.hares,
        location: parsed.location,
        sourceUrl: parsed.sourceUrl,
      });
    }

    // Fail-loud: a brand-new source has no fill-rate baseline, so a body-format
    // drift that yields zero parses from a non-empty fetch must surface as an
    // error rather than passing silently as "0 events this scrape".
    if (events.length === 0 && bloggerResult.posts.length > 0) {
      errors.push(
        `Brasilia H3: fetched ${bloggerResult.posts.length} posts but parsed 0 run events — body format may have changed`,
      );
    }

    const result: ScrapeResult = {
      events,
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        fetchMethod: "blogger-api",
        blogId: bloggerResult.blogId,
        postsFound: bloggerResult.posts.length,
        eventsParsed: events.length,
        fetchDurationMs: bloggerResult.fetchDurationMs,
      },
    };

    return applyDateWindow(result, days);
  }
}
