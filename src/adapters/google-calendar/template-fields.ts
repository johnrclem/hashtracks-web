/**
 * Labelled template lines of a Google Calendar event description:
 *
 *   Type: A-A
 *   Length: About 4 miles
 *   Friendliness: Largely shiggy-free, dog friendly
 *   On After: Canteen
 *   2381 Aztec Rd NE
 *
 * ABQ H3 writes every Saturday trail like this (#3126). Opt-in per source with
 * `readTemplateFields: true`; no other calendar's fingerprints move.
 *
 * Every field is tri-state, as the merge pipeline reads it: label absent →
 * key absent (the stored value is preserved); label present with a usable value
 * → the value; label present but empty, a placeholder or too messy to trust →
 * explicit `null` (clears a stale value). The description itself is never
 * edited, so a Friendliness paragraph or an On After too long for a venue still
 * shows there in full.
 */
import { cleanOnAfterText } from "../on-after-text";
import { parseShiggy } from "../trail-metrics";
import { normalizeDescriptionKey, stripPlaceholder } from "../utils";

export interface TemplateFields {
  trailType?: string | null;
  trailLengthText?: string | null;
  trailLengthMinMiles?: number | null;
  trailLengthMaxMiles?: number | null;
  difficulty?: number | null;
  dogFriendly?: boolean | null;
  onAfter?: string | null;
}

/** "A-A" or "A-B (with a shuttle)" is a trail type and "3-5 miles" a length; a paragraph is neither (the card clips both), so it stays in the description. */
const SHORT_VALUE_MAX_LENGTH = 80;

/** An address runs to two lines under the venue ("2381 Aztec Rd NE" / "Albuquerque, NM 87107"); more is a paragraph. */
const ON_AFTER_MAX_FOLLOWING_LINES = 2;

/** `Label: value` line. `:` followed by `//` is a link, not a label. */
const LABEL_LINE_RE = /^([A-Za-z][A-Za-z' -]{0,23}):(?!\/\/)\s*(.*)$/;

type TemplateLabel = "type" | "length" | "friendliness" | "onAfter";

const TEMPLATE_LABELS = new Map<string, TemplateLabel>([
  ["type", "type"],
  ["trail type", "type"],
  ["length", "length"],
  ["trail length", "length"],
  ["friendliness", "friendliness"],
  ["on after", "onAfter"],
]);

/** Hyphens read as spaces so "On-After" and "On After" share a key. */
function labelKey(label: string): string {
  return normalizeDescriptionKey(label.replaceAll("-", " "));
}

/**
 * The first line of each template label, as `[same-line value, ...lines under it]` (an
 * address under a venue, up to a blank line or the next label).
 */
function readLabelledLines(description: string): Map<TemplateLabel, string[]> {
  const found = new Map<TemplateLabel, string[]>();
  let open: string[] | undefined;
  for (const line of description.split("\n")) {
    const text = line.trim();
    const match = LABEL_LINE_RE.exec(text);
    if (match) {
      const label = TEMPLATE_LABELS.get(labelKey(match[1]));
      open = undefined;
      if (label && !found.has(label)) {
        open = [match[2]];
        found.set(label, open);
      }
    } else if (!text) {
      open = undefined;
    } else if (open && open.length <= ON_AFTER_MAX_FOLLOWING_LINES) {
      open.push(text);
    }
  }
  return found;
}

/** Whitespace collapsed; null for blank, a placeholder ("TBD", "?", "N/A") or a paragraph. */
function sameLineValue(raw: string): string | null {
  const value = stripPlaceholder(raw.replaceAll(/\s+/g, " "));
  return value && value.length <= SHORT_VALUE_MAX_LENGTH ? value : null;
}

// ---- Length -----------------------------------------------------------------

/** The Eagle (long) and Turkey (short) trails run side by side; a figure or a verdict may be for just one of them. */
const TWO_TRAILS_RE = /\b(?:turkeys?|eagles?)\b/i;
const MILES_WORD_RE = /\b(?:miles?|mi|km|kms|kilomet\w*)\b/i;
const LENGTH_QUALIFIER_RE = /^(?:~|(?:about|approx\.?|approximately|around|roughly)\s)\s*/i;
const LEADING_MILES_RE = /^(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?/;
/** A figure in km, metres or time ("2 hrs", "90 minutes") is not miles. */
const NOT_MILES_UNIT_RE = /^\s*(?:km|kms|kilomet|k\b|m\b|meter|metre|h(?:ou)?rs?\b|mins?\b|minutes?\b)/i;

/**
 * Miles from the leading figure or range of a Length value: "3-4 miles" → 3, 4;
 * "About 4 miles" → 4. Anything with a second figure after it ("3 mi Turkey 5 Eagle",
 * "3-5 miles … 2-3 beer checks") or no figure first ("Turkey 3.69-4.69 miles, Eagles
 * 6.9 miles") gets no bounds: the verbatim text still shows, the filter just has no
 * number to trust.
 */
export function leadingMiles(text: string): { min: number; max: number } | null {
  const body = text.trim().replace(LENGTH_QUALIFIER_RE, "");
  const match = LEADING_MILES_RE.exec(body);
  if (!match) return null;
  const tail = body.slice(match[0].length);
  if (/\d/.test(tail) || NOT_MILES_UNIT_RE.test(tail)) return null;
  const min = Number.parseFloat(match[1]);
  const max = match[2] === undefined ? min : Number.parseFloat(match[2]);
  return max >= min ? { min, max } : null;
}

const NO_LENGTH = { trailLengthText: null, trailLengthMinMiles: null, trailLengthMaxMiles: null };

/**
 * The Length line also holds "Short", "Gather at 6:30" or a launch point: only a distance
 * (or the two trails' distances) is a length, and the bounds are left out when two trails
 * share the line.
 */
function lengthFields(raw: string): Pick<TemplateFields, "trailLengthText" | "trailLengthMinMiles" | "trailLengthMaxMiles"> {
  const text = sameLineValue(raw);
  if (!text) return NO_LENGTH;
  const twoTrails = TWO_TRAILS_RE.test(text);
  const miles = twoTrails ? null : leadingMiles(text);
  if (!miles && !MILES_WORD_RE.test(text) && !(twoTrails && /\d/.test(text))) return NO_LENGTH;
  return { trailLengthText: text, trailLengthMinMiles: miles?.min ?? null, trailLengthMaxMiles: miles?.max ?? null };
}

// ---- Friendliness -----------------------------------------------------------

// "shiggy 2.5/5", "shiggy ~ 4.69", "shiggy level: 3", or "1/5 shiggy rating". A bare number
// in the line ("A-A, 3 miles", "4 leggers welcome", "42 miles") is never a shiggy level.
const SHIGGY_BEFORE_RE = /shiggy\W{0,3}(?:(?:level|scale|rating)\W{0,3})?(\d+(?:\.\d+)?)/i;
const SHIGGY_OUT_OF_FIVE_RE = /(\d+(?:\.\d+)?)\s*\/\s*5\b/;

function shiggyLevel(friendliness: string): number | null {
  if (!/shiggy/i.test(friendliness)) return null;
  const figure = SHIGGY_BEFORE_RE.exec(friendliness)?.[1] ?? SHIGGY_OUT_OF_FIVE_RE.exec(friendliness)?.[1];
  return figure === undefined ? null : parseShiggy(figure).difficulty;
}

const DOG_WORDS = new Set(["dog", "dogs", "pup", "pups", "puppy", "puppies", "doggo", "doggos", "doggie", "doggies", "doggy", "canine", "canines"]);
const NEGATIONS = new Set(["not", "no", "nope", "never", "without", "banned", "prohibited"]);
const WELCOMES = new Set(["friendly", "welcome", "welcomed", "ok", "okay", "yes", "yep", "encouraged", "allowed"]);
/** "but" is not one: "No kids, but dogs are ok" still answers the dog question. */
const HEDGES = new Set([
  "if", "unless", "may", "might", "maybe", "depends", "depending", "except", "however", "though", "although",
  "probably", "possibly", "judgement", "judgment",
]);
/** How many words a "no"/"not" may sit before the dog it refuses: "not kid or dog friendly" is 3. */
const NEGATION_REACH = 3;

const wordsOf = (text: string): string[] => text.match(/[a-z']+/g) ?? [];
const namesDog = (words: string[]): boolean => words.some((w) => DOG_WORDS.has(w));

/** A piece refuses dogs when a negation just before one ("no kids or dogs") or right after ("dogs: no") reaches it. */
function refusesDogs(words: string[]): boolean {
  return words.some((word, i) => {
    if (!DOG_WORDS.has(word)) return false;
    const reachedBefore = words.slice(Math.max(0, i - NEGATION_REACH), i).some((w) => NEGATIONS.has(w));
    return reachedBefore || NEGATIONS.has(words[i + 1]) || NEGATIONS.has(words.at(-1) ?? "");
  });
}

/**
 * Whether the Friendliness line welcomes dogs. A sentence that names a dog is judged
 * piece by piece (commas, semicolons, brackets), so "Dog Friendly, 420 Friendly, (not for
 * kids)" is a yes and "No children, no pups" a no. A hedge anywhere in that sentence ("Dog
 * friendly if you hate your dog", "…although they are fine at the trail"), a piece that
 * names dogs without a verdict, or pieces that disagree all read as unknown: a wrong "no"
 * on the card is worse than none.
 */
export function dogFriendlyFrom(friendliness: string): boolean | null {
  const verdicts = new Set<"yes" | "no" | "unsure">();
  for (const sentence of friendliness.toLowerCase().split(/[.!?\n]+/)) {
    const sentenceWords = wordsOf(sentence);
    if (!namesDog(sentenceWords)) continue;
    if (sentenceWords.some((w) => HEDGES.has(w))) {
      verdicts.add("unsure");
      continue;
    }
    for (const piece of sentence.split(/[,;()]+/)) {
      const words = wordsOf(piece);
      if (!namesDog(words)) continue;
      if (refusesDogs(words)) verdicts.add("no");
      else if (words.some((w) => WELCOMES.has(w))) verdicts.add("yes");
      else verdicts.add("unsure");
    }
  }
  return verdicts.size === 1 && !verdicts.has("unsure") ? verdicts.has("yes") : null;
}

// ---- On After ---------------------------------------------------------------

/** Case-insensitive: phone autocorrect capitalises a link that starts a line ("Https://maps.app.goo.gl/…"). */
const LINK_RE = /https?:\/\/\S+/gi;
/** "TBD", "TBD at trail", "Not sure yet", "No formal on after planned": the hares have not named a venue. */
const UNSETTLED_RE = /\b(?:tbd|tba|tbc|undecided)\b|\bto be determined\b|\bnot sure\b|\bno (?:venue|formal)\b|\bdeciding at\b/i;

/**
 * The venue of an On After line, or null when the hares have not named one. A map link
 * pasted after the venue ("The Hopper https://maps.app.goo.gl/…") is dropped from the
 * column; the description still has it.
 */
function onAfterVenue(lines: string[]): string | null {
  const venue = cleanOnAfterText(lines.join("\n").replaceAll(LINK_RE, " "));
  return venue && !UNSETTLED_RE.test(venue) ? venue : null;
}

// ---- Entry point ------------------------------------------------------------

/**
 * Read the Type / Length / Friendliness / On After lines of a description
 * (already tag-stripped by `normalizeGCalDescription`, so a label and its value
 * share a line). Returns only the fields whose label is present.
 */
export function extractTemplateFields(description: string): TemplateFields {
  const lines = readLabelledLines(description);
  const fields: TemplateFields = {};

  const type = lines.get("type");
  if (type) fields.trailType = sameLineValue(type[0]);

  const length = lines.get("length");
  if (length) Object.assign(fields, lengthFields(length[0]));

  const friendliness = lines.get("friendliness");
  if (friendliness) {
    fields.difficulty = shiggyLevel(friendliness[0]);
    // A verdict may be for just one of the two trails.
    fields.dogFriendly = TWO_TRAILS_RE.test(friendliness[0]) ? null : dogFriendlyFrom(friendliness[0]);
  }

  const onAfter = lines.get("onAfter");
  if (onAfter) fields.onAfter = onAfterVenue(onAfter);
  return fields;
}
