import { isPlaceholder } from "./utils";

/** Longest labelled value read as a title; longer ones are notes, not names. */
const LABELLED_TITLE_MAX_LENGTH = 60;
// A value that says there is no event name ("Event: Nope").
const NO_EVENT_NAME_RE = /^(?:no|nope|none|nothing|n\/a)$/i;
const TRAILING_EMOJI_RE = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]+$/u;
// Another field's label inside the value: a one-line description ran on
// ("Event: trail 3 of 4 in 7 days Hash Cash: $10").
const EMBEDDED_LABEL_RE = /\b(?:Hash\s*Cash|Hares?|Venue|Where|When|Time|Location|Transit|Shag\s*Wagon)\s*:/i;

/**
 * A labelled value ("Snow Hash 18") as a title, when it reads as a name: not
 * empty, not a placeholder, not a sentence (no closing period), no other
 * field's label inside it and no longer than LABELLED_TITLE_MAX_LENGTH.
 *
 * Chicagoland's calendar (#3309) and the chicagohash.org run posts (#3306)
 * carry the same "Event:" line; both read it with this rule so they agree on
 * the name.
 */
export function labelValueAsTitle(raw: string): string | undefined {
  const value = raw.trim().replace(TRAILING_EMOJI_RE, "").trim();
  if (!value || value.length > LABELLED_TITLE_MAX_LENGTH || value.endsWith(".")) return undefined;
  if (isPlaceholder(value) || NO_EVENT_NAME_RE.test(value) || EMBEDDED_LABEL_RE.test(value)) return undefined;
  return value;
}

/**
 * The value of the first `<label>:` line ("Event: Snow Hash 18"), read by
 * labelValueAsTitle. String-based, so a configured label never becomes a regex.
 */
export function labelledTitleFromDescription(description: string, label: string): string | undefined {
  const want = label.trim().toLowerCase();
  for (const raw of description.split("\n")) {
    const line = raw.trim();
    if (!line.toLowerCase().startsWith(want)) continue;
    const rest = line.slice(want.length).trimStart();
    if (rest.startsWith(":")) return labelValueAsTitle(rest.slice(1));
  }
  return undefined;
}
