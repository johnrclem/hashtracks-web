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
 * `readTemplateFields: true`; no other calendar's fingerprints move. The Meetup
 * adapter reads the same lines under the same setting (Fort Eustis H3, #3784;
 * Charlotte H3, #3276).
 *
 * Every field is tri-state, as the merge pipeline reads it: label absent →
 * key absent (the stored value is preserved); label present with a usable value
 * → the value; label present but empty, a placeholder or too messy to trust →
 * explicit `null` (clears a stale value). The description itself is never
 * edited, so a Friendliness paragraph or an On After too long for a venue still
 * shows there in full.
 */
import { namedOnAfterVenue } from "../on-after-text";
import { parseShiggy, readTrailLengths } from "../trail-metrics";
import { normalizeDescriptionKey, stripPlaceholder } from "../utils";

export interface TemplateFields {
  trailType?: string | null;
  trailLengthText?: string | null;
  trailLengthMinMiles?: number | null;
  trailLengthMaxMiles?: number | null;
  difficulty?: number | null;
  dogFriendly?: boolean | null;
  prelube?: string | null;
  onAfter?: string | null;
}

/** "A-A" or "A-B (with a shuttle)" is a trail type and "3-5 miles" a length; a paragraph is neither (the card clips both), so it stays in the description. */
const SHORT_VALUE_MAX_LENGTH = 80;

/** An address runs to two lines under the venue ("2381 Aztec Rd NE" / "Albuquerque, NM 87107"); more is a paragraph. */
const ON_AFTER_MAX_FOLLOWING_LINES = 2;

/** `Label: value` line; a label may hold brackets ("Turds (dogs)"). `:` followed by `//` is a link, not a label. */
const LABEL_LINE_RE = /^([A-Za-z][A-Za-z'() -]{0,23}):(?!\/\/)(.*)$/;

type TemplateLabel = "type" | "trail" | "length" | "shiggy" | "friendliness" | "dog" | "prelube" | "onAfter";

const TEMPLATE_LABELS = new Map<string, TemplateLabel>([
  ["type", "type"],
  ["trail type", "type"],
  // #3780 Fort Collins "TRAIL: A to A". The same label also holds a length ("Trail: 3 mi").
  ["trail", "trail"],
  ["length", "length"],
  ["trail length", "length"],
  // #3784 Fort Eustis (Meetup): "Mileage : about 3.5", "De-Trails : A - A trail", "Shiggy: 2.69".
  ["mileage", "length"],
  ["de trails", "trail"],
  ["shiggy", "shiggy"],
  ["friendliness", "friendliness"],
  // #3710 Whoreman "Dog friendly: Yes", #3780 Fort Collins "DOG FRIENDLY: yes".
  ["dog friendly", "dog"],
  ["dogs", "dog"],
  // #3276 Charlotte (Meetup) "Turds (dogs): No", #4220 jHavelina "Bitch (Dog) Friendly: Yes".
  ["turds (dogs)", "dog"],
  ["bitch (dog) friendly", "dog"],
  ["pre lube", "prelube"],
  ["prelube", "prelube"],
  ["on after", "onAfter"],
  ["on afters", "onAfter"],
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
    // Some Charlotte posts bold the whole line: "**Shiggy: 2.69**" (#3276).
    const text = line.replaceAll("**", "").trim();
    const match = LABEL_LINE_RE.exec(text);
    if (match) {
      const label = TEMPLATE_LABELS.get(labelKey(match[1]));
      open = undefined;
      if (label && !found.has(label)) {
        open = [match[2].trim()];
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

/** "A to A", "A-B", "AtoA", "A 2 B'": the trail type at the start of a "Trail:" line. */
const TRAIL_TYPE_HEAD_RE = /^A\s*(?:-|–|to|2)\s*[A-Z]'?(?![\w'])/i;
/** The template's own menu of choices left unedited: "AtoA/AtoB/AtoA'/AtoZ", "Yes/No/Trail Only". */
const CHOICE_MENU_RE = /^[^/]{1,12}(?:\/[^/]{1,12})+$/;

/** A "Trail:" line names a type only when it starts with one ("A - B!!! This means…"); otherwise it says nothing. */
function trailLineType(raw: string): string | undefined {
  return TRAIL_TYPE_HEAD_RE.exec(raw.trim())?.[0];
}

/** A "Dog friendly:" answer: "Yes", "no", "yes!". A menu of choices or a hedge ("kind of") is unknown. */
function dogAnswer(raw: string): boolean | null {
  const value = sameLineValue(raw);
  if (!value || CHOICE_MENU_RE.test(value)) return null;
  return dogFriendlyFrom(`dogs ${value}`);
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
// A figure is "3" or "3.5". Written as an alternation, not `\d+(?:\.\d+)?`, and anchored: no
// quantifier sits inside another, so none of these can backtrack into a slow match.
const NUMBER_RE = /^(\d+\.\d+|\d+)/;
const FULL_NUMBER_RE = /^(?:\d+\.\d+|\d+)$/;
const RANGE_RE = /^\s*[-–~]\s*(\d+\.\d+|\d+)/;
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
  const first = NUMBER_RE.exec(body);
  if (!first) return null;
  const afterFirst = body.slice(first[0].length);
  const range = RANGE_RE.exec(afterFirst);
  const tail = range ? afterFirst.slice(range[0].length) : afterFirst;
  if (/\d/.test(tail) || NOT_MILES_UNIT_RE.test(tail)) return null;
  const min = Number.parseFloat(first[1]);
  const max = range ? Number.parseFloat(range[1]) : min;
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
const SHIGGY_WORD_RE = /shiggy/gi;
const SHIGGY_LABEL_RE = /^(?:level|scale|rating)/i;
const LEADING_PUNCTUATION_RE = /^\W{0,3}/;
const SLASH_FIVE_RE = /\/\s*5\b/g;

/** "shiggy 2.5", "shiggy ~ 4.69", "shiggy level: 3": the figure that follows the word. */
function figureAfterShiggy(text: string): string | undefined {
  for (const word of text.matchAll(SHIGGY_WORD_RE)) {
    const rest = text
      .slice(word.index + word[0].length)
      .replace(LEADING_PUNCTUATION_RE, "")
      .replace(SHIGGY_LABEL_RE, "")
      .replace(LEADING_PUNCTUATION_RE, "");
    const figure = NUMBER_RE.exec(rest)?.[1];
    if (figure) return figure;
  }
  return undefined;
}

/** "2.5/5 shiggy rating": the figure in front of a "/5". */
function figureBeforeSlashFive(text: string): string | undefined {
  for (const slash of text.matchAll(SLASH_FIVE_RE)) {
    const before = text.slice(0, slash.index).trimEnd();
    let start = before.length;
    while (start > 0 && /[\d.]/.test(before[start - 1])) start--;
    const figure = before.slice(start);
    if (FULL_NUMBER_RE.test(figure)) return figure;
  }
  return undefined;
}

function shiggyLevel(friendliness: string): number | null {
  if (!/shiggy/i.test(friendliness)) return null;
  const figure = figureAfterShiggy(friendliness) ?? figureBeforeSlashFive(friendliness);
  return figure === undefined ? null : parseShiggy(figure).difficulty;
}

const DOG_WORDS = new Set(["dog", "dogs", "pup", "pups", "puppy", "puppies", "doggo", "doggos", "doggie", "doggies", "doggy", "canine", "canines"]);
const NEGATIONS = new Set(["not", "no", "nope", "never", "without", "banned", "prohibited"]);
const WELCOMES = new Set(["friendly", "welcome", "welcomed", "ok", "okay", "yes", "yep", "encouraged", "allowed", "permitted"]);
/** Between a dog and the negation that takes its verdict: "dogs ARE not allowed". */
const AUXILIARIES = new Set(["is", "are", "be", "will", "can", "could", "do", "does", "should", "would"]);
const INTENSIFIERS = new Set(["very", "really", "so", "too", "at", "all", "particularly"]);
/** "but" is not one: "No kids, but dogs are ok" still answers the dog question. */
const HEDGES = new Set([
  "if", "unless", "may", "might", "maybe", "depends", "depending", "except", "however", "though", "although",
  "probably", "possibly", "judgement", "judgment",
]);
/** How many words a "no"/"not" may sit before the dog it refuses: "not kid or dog friendly" is 3. */
const NEGATION_REACH = 3;

const wordsOf = (text: string): string[] => text.match(/[a-z']+/g) ?? [];
const namesDog = (words: string[]): boolean => words.some((w) => DOG_WORDS.has(w));
const wordAt = (words: string[], i: number): string => words.at(i) ?? "";
const isNegation = (word: string): boolean => NEGATIONS.has(word) || word.endsWith("n't");

/**
 * A negation that follows the dog and answers it: "dogs: no", "dogs not allowed", "dogs are
 * not welcome", "dogs aren't very friendly". A "no" followed by something else ("dogs welcome
 * - no shiggy", "dogs not a problem") answers nothing about the dog.
 */
function negatedAfter(words: string[], dogAt: number): boolean {
  let i = dogAt + 1;
  while (AUXILIARIES.has(wordAt(words, i))) i++;
  if (!isNegation(wordAt(words, i))) return false;
  i++;
  if (i >= words.length) return true;
  if (INTENSIFIERS.has(words[i])) i++;
  return WELCOMES.has(wordAt(words, i));
}

/** A piece refuses dogs when a negation just before one ("no kids or dogs") or after one ("dogs are not allowed", "dogs: no") reaches it. */
function refusesDogs(words: string[]): boolean {
  return words.some((word, i) => {
    if (!DOG_WORDS.has(word)) return false;
    const reachedBefore = words.slice(Math.max(0, i - NEGATION_REACH), i).some((w) => NEGATIONS.has(w));
    return reachedBefore || negatedAfter(words, i) || NEGATIONS.has(wordAt(words, -1));
  });
}

type DogVerdict = "yes" | "no" | "unsure";

function pieceVerdict(words: string[]): DogVerdict {
  if (refusesDogs(words)) return "no";
  return words.some((w) => WELCOMES.has(w)) ? "yes" : "unsure";
}

/** The verdicts of one sentence: none when it names no dog, "unsure" when it hedges, otherwise one per piece that names a dog. */
function sentenceVerdicts(sentence: string): DogVerdict[] {
  if (!namesDog(wordsOf(sentence))) return [];
  if (wordsOf(sentence).some((w) => HEDGES.has(w))) return ["unsure"];
  return sentence.split(/[,;()]+/).map(wordsOf).filter(namesDog).map(pieceVerdict);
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
  const verdicts = new Set(friendliness.toLowerCase().split(/[.!?\n]+/).flatMap(sentenceVerdicts));
  return verdicts.size === 1 && !verdicts.has("unsure") ? verdicts.has("yes") : null;
}

// ---- Pre-lube and On After --------------------------------------------------

/** Case-insensitive: phone autocorrect capitalises a link that starts a line ("Https://maps.app.goo.gl/…"). */
const LINK_RE = /https?:\/\/\S+/gi;
/** "Post one in the group!" is jHavelina's template asking for a venue, not naming one (#4220). */
const VENUE_WANTED_RE = /^post one\b/i;
/**
 * The venue of a Pre-lube or On After line, or null when the hares have not named one. A map link
 * pasted after the venue ("The Hopper https://maps.app.goo.gl/…") is dropped from the
 * column; the description still has it.
 */
function namedVenue(lines: string[]): string | null {
  const venue = namedOnAfterVenue(lines.join("\n").replaceAll(LINK_RE, " "));
  return venue && !VENUE_WANTED_RE.test(venue) ? venue : null;
}

/** The Type line, or a Trail line that starts with a type; undefined when neither says anything. */
function trailTypeOf(lines: Map<TemplateLabel, string[]>): string | null | undefined {
  const type = lines.get("type");
  if (type) {
    const value = sameLineValue(type[0]);
    return value && CHOICE_MENU_RE.test(value) ? null : value;
  }
  const trail = lines.get("trail");
  return trail ? trailLineType(trail[0]) : undefined;
}

// ---- Entry point ------------------------------------------------------------

/**
 * Read the Type (or Trail) / Length / Friendliness / Dog friendly / Pre-lube / On After lines of a description
 * (already tag-stripped by `normalizeGCalDescription`, so a label and its value
 * share a line). Returns only the fields whose label is present.
 */
export function extractTemplateFields(description: string): TemplateFields {
  const lines = readLabelledLines(description);
  const fields: TemplateFields = {};

  const trailType = trailTypeOf(lines);
  if (trailType !== undefined) fields.trailType = trailType;

  const length = lines.get("length");
  Object.assign(fields, length ? lengthFields(length[0]) : readTrailLengths(description));

  // "Shiggy: 0.69" is off the 1–5 scale and "?" is no level: both clear the field.
  const shiggy = lines.get("shiggy");
  if (shiggy) fields.difficulty = shiggyLevel(`shiggy ${shiggy[0]}`);
  const friendliness = lines.get("friendliness");
  if (friendliness) {
    if (!shiggy) fields.difficulty = shiggyLevel(friendliness[0]);
    // A verdict may be for just one of the two trails.
    fields.dogFriendly = TWO_TRAILS_RE.test(friendliness[0]) ? null : dogFriendlyFrom(friendliness[0]);
  }
  const dog = lines.get("dog");
  if (dog) fields.dogFriendly = dogAnswer(dog[0]);

  const prelube = lines.get("prelube");
  if (prelube) fields.prelube = namedVenue(prelube);

  const onAfter = lines.get("onAfter");
  if (onAfter) fields.onAfter = namedVenue(onAfter);
  return fields;
}

const HASH_CASH_HEADING_RE = /^#{1,6} [^A-Za-z]*hash cash\W*$/i;
const LEADING_PRICE_RE = /^[£$€](?:\d{1,3}\.\d{2}|\d{1,3})(?![\d.])/;

/**
 * The price that opens a headed section: "### 💰 HASH CASH" / "**£5 per hasher**, covering:" (BBCH3, #3807).
 * A section that opens with anything else ("Two beers, £5 for more") gives nothing.
 */
export function headedHashCash(description: string): string | undefined {
  const lines = description.split("\n").map((line) => line.replaceAll("**", "").trim()).filter(Boolean);
  const heading = lines.findIndex((line) => HASH_CASH_HEADING_RE.test(line));
  return heading < 0 ? undefined : LEADING_PRICE_RE.exec(lines.at(heading + 1) ?? "")?.[0];
}
