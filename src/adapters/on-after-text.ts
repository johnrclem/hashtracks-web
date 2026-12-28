/**
 * Shared cleaning for the free-text on-after (and pre-lube) venue that a source
 * publishes (#2711): Google Sheets cells (#2334, #2446) and the SFH3 run page's
 * Prelube / On On On lines (#3159). One place, so every adapter treats a
 * placeholder, a bare link or a pasted write-up the same way.
 */
import { stripPlaceholder } from "./utils";

/** Longest cell still read as a venue. Real cells run to ~110 chars ("Tiffs Grill & Ale
 *  House, 231 Speedwell Ave, Morris Plains, NJ 07950"); the one 200-character cell in
 *  Summit's history is a hash write-up pasted into the column, and cutting it mid-sentence
 *  would publish half a story as the venue. */
const ON_AFTER_MAX_LENGTH = 160;

/** A cell that is only a link (Summit 2026-07-03 holds a bare Facebook event URL). */
const BARE_URL_RE = /^https?:\/\/\S+$/i;

const ON_AFTER_LABEL_RE = /^on[- ]after:\s*/i;
const ON_ON_LABEL_RE = /^on[- ]on:\s*/i;

/**
 * Collapse a multi-line cell to one line: newlines (and NBSP, which `\s` covers)
 * become single separators, so "Tiffs Grill & Ale House\n231 Speedwell Ave,\nMorris Plains"
 * reads "Tiffs Grill & Ale House, 231 Speedwell Ave, Morris Plains". A part that
 * already ends in a comma loses it before the join, so no ", ," appears.
 */
function collapseLines(cell: string): string {
  return cell
    .split(/\r?\n/)
    .map((part) => part.replaceAll(/\s+/g, " ").trim().replace(/,$/, "").trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * Clean an "On-After" / "On-On" / "On On On" / "Bash" value (a spreadsheet cell or
 * a labelled line of an event page) into the venue text, or
 * `undefined` when the text carries no venue (blank, or a placeholder such as
 * "?", "tba", "none"), a bare link, or prose too long to be a venue. Strips a
 * leading "On-after:" / "On-on:" label some hares type into the cell. Deliberately
 * does NOT second-guess free-form answers like "Home" or "Same as the start?":
 * it is the hare's own words.
 */
export function cleanOnAfterText(text: string | undefined): string | undefined {
  if (text == null) return undefined;
  const unlabelled = collapseLines(text)
    .replace(ON_AFTER_LABEL_RE, "")
    .replace(ON_ON_LABEL_RE, "");
  const venue = stripPlaceholder(unlabelled);
  if (!venue || venue.length > ON_AFTER_MAX_LENGTH || BARE_URL_RE.test(venue)) return undefined;
  return venue;
}

/** "TBD", "TBD at trail", "Not sure yet", "No formal on after planned": nobody has named a venue. */
const UNSETTLED_RE = /\b(?:tbd|tba|tbc|undecided)\b|\bto be determined\b|\bnot sure\b|\bno (?:venue|formal)\b|\bdeciding at\b/i;

/**
 * `cleanOnAfterText`, and `null` when the text says the venue is still open ("TBD - maybe
 * Las Palmas"). Separate on purpose: the Sheets and SFH3 rows keep the hare's words, and
 * changing that would re-fingerprint them.
 */
export function namedOnAfterVenue(text: string | undefined): string | null {
  const venue = cleanOnAfterText(text);
  return venue && !UNSETTLED_RE.test(venue) ? venue : null;
}

/**
 * The `onAfterPatterns` source setting: per-source regexes whose first capture is the
 * on-after venue written in an event's text ("On-Inn: Fyrishov"). Tri-state, as merge
 * reads it: `undefined` when no pattern matches (the stored value is kept), `null` when
 * one matches but names no venue ("On-Inn: TBD", a bare link), else the cleaned venue.
 * A later pattern can still name a venue after an earlier one matched a placeholder.
 */
export function onAfterFromPatterns(text: string, patterns: RegExp[] | undefined): string | null | undefined {
  let onAfter: string | null | undefined;
  for (const re of patterns ?? []) {
    const match = re.exec(text);
    if (!match) continue;
    onAfter = namedOnAfterVenue(match[1]);
    if (onAfter) break;
  }
  return onAfter;
}
