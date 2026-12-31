import { stripPlaceholder } from "./utils";

/**
 * Trail length and Shiggy (difficulty) values as kennels write them: "3.69 miles",
 * "2-4 Miles", "Shiggy: 2.69". Shared by adapters that read these fields from
 * free text (Tidewater H3 detail pages, cHARLOTtesville H3 posts, SDH3 notes, BBCH3 on Meetup).
 */

/**
 * Numbers written in `text`: "3.69 miles" → [3.69], "2-4 Miles" → [2, 4].
 * Reads runs of digits and dots, so no regex repeats inside a repeat.
 */
function readNumbers(text: string): number[] {
  const numbers: number[] = [];
  for (const token of text.match(/[\d.]+/g) ?? []) {
    const digitAt = token.search(/\d/);
    if (digitAt >= 0) numbers.push(Number.parseFloat(token.slice(digitAt)));
  }
  return numbers;
}

/** Parse "2-4 Miles" / "2.69" / "Yes" into verbatim text + numeric bounds. */
export function parseTrailLength(raw: string | undefined): {
  text: string | null;
  min: number | null;
  max: number | null;
} {
  const text = stripPlaceholder(raw);
  if (!text) return { text: null, min: null, max: null };
  // Read the numbers, then use a plain `includes("-")` to detect a range —
  // avoids the backtracking-prone `\d+...\s*-\s*\d+...` pattern (S8786).
  const nums = readNumbers(text);
  if (nums.length >= 2 && text.includes("-")) return { text, min: nums[0], max: nums[1] };
  if (nums.length >= 1) return { text, min: nums[0], max: nums[0] };
  // Unparseable (e.g. "Yes") — keep verbatim text, clear bounds (atomic bundle).
  return { text, min: null, max: null };
}

/** Parse a Shiggy value into an Int 1–5 (rounded). Out-of-range → null. */
export function parseShiggy(raw: string | undefined): { difficulty: number | null; text: string | null } {
  const text = stripPlaceholder(raw);
  if (!text) return { difficulty: null, text: null };
  const [v] = readNumbers(text);
  if (v === undefined) return { difficulty: null, text };
  if (!Number.isFinite(v) || v < 1 || v > 5) return { difficulty: null, text };
  return { difficulty: Math.round(v), text };
}

const KM_PER_MILE = 1.609344;
/** How each trail is written on the event ("Turkey 4 miles / Eagle 5 miles", "Run 10.69 km / walk 5.69 km"). */
const TRAIL_NAMES: readonly (readonly [prefix: string, name: string])[] = [
  ["turkey", "Turkey"], ["eagle", "Eagle"], ["penguin", "Penguin"], ["run", "run"], ["walk", "walk"],
];
const TRAIL_LABEL_RE = /\b(turkeys?|eagles?|penguins?|runners?|running|walkers?|walking)(?: trail)?: /gi;
/** "Distance: ~4 miles (Turkey) / ~6 miles (Eagle)": the trail named after its figure. */
const TRAIL_IN_BRACKETS_RE = /\((turkeys?|eagles?|penguins?|runners?|walkers?)\)/gi;
const LENGTH_QUALIFIER_RE = /^(?:~ ?|(?:about|approx\.?|approximately|around|roughly) )/i;
const FIGURE_RE = /^(\d{1,2}\.\d{1,2}|\d{1,2})(?![\d.])/;
const RANGE_END_RE = /^ ?[-–] ?(\d{1,2}\.\d{1,2}|\d{1,2})(?![\d.])/;
const LENGTH_UNIT_RE = /^ ?(miles?|mi|km)\b/i;
/** The words a bracketed trail may sit behind: "approximately 3-4 miles ". */
const BEFORE_BRACKET_WORDS = 4;

interface TrailLength { trail: string; text: string; min: number; max: number }

/** "4 miles", "~3-4 miles", "approximately 10.69km" at the start of `value`; `null` for a figure without a unit. */
function leadingLength(value: string): Omit<TrailLength, "trail"> | null | undefined {
  const body = value.replace(LENGTH_QUALIFIER_RE, "");
  const first = FIGURE_RE.exec(body);
  if (!first) return undefined;
  const afterFirst = body.slice(first[0].length);
  const range = RANGE_END_RE.exec(afterFirst);
  const unit = LENGTH_UNIT_RE.exec(range ? afterFirst.slice(range[0].length) : afterFirst)?.[1].toLowerCase();
  if (!unit) return null;
  const isKm = unit === "km";
  const toMiles = (figure: string) => {
    const n = Number.parseFloat(figure);
    return isKm ? Math.round((n / KM_PER_MILE) * 100) / 100 : n;
  };
  const figures = range ? `${first[1]}-${range[1]}` : first[1];
  const singular = !isKm && figures === "1";
  const unitText = isKm ? "km" : `mile${singular ? "" : "s"}`;
  return { text: `${figures} ${unitText}`, min: toMiles(first[1]), max: toMiles(range?.[1] ?? first[1]) };
}

function trailName(word: string): string {
  const lower = word.toLowerCase();
  return TRAIL_NAMES.find(([prefix]) => lower.startsWith(prefix))?.[1] ?? word;
}

/** Every length a text gives to a named trail, or undefined when one of them can't be read. */
function namedLengths(text: string): TrailLength[] | undefined {
  const found: TrailLength[] = [];
  const add = (word: string, value: string): boolean => {
    const length = leadingLength(value);
    if (length) found.push({ trail: trailName(word), ...length });
    return length !== null;
  };
  for (const label of text.matchAll(TRAIL_LABEL_RE)) {
    if (!add(label[1], text.slice(label.index + label[0].length))) return undefined;
  }
  for (const bracket of text.matchAll(TRAIL_IN_BRACKETS_RE)) {
    const words = text.slice(0, bracket.index).trimEnd().split(" ").slice(-BEFORE_BRACKET_WORDS);
    // The longest run of words that opens with a length and holds nothing else: "~4 miles", "about 3 - 4 miles".
    const value = words.map((_, i) => words.slice(i).join(" ")).find((v) => endsWithItsLength(v));
    if (value) add(bracket[1], value);
  }
  return found;
}

/** Whether `value` is a length and nothing more. */
function endsWithItsLength(value: string): boolean {
  const body = value.replace(LENGTH_QUALIFIER_RE, "").replaceAll(" ", "").toLowerCase();
  const length = leadingLength(value);
  if (!length) return false;
  const unitless = length.text.slice(0, length.text.indexOf(" "));
  return ["mile", "miles", "mi", "km"].some((unit) => body.replace("–", "-") === unitless + unit);
}

/**
 * Trail lengths a text states per trail, with the trail as the label: "Turkey Trail: 4 miles
 * Eagle Trail: 5 miles" (SDH3 notes, #4197), "Running trail: approximately 10.69km" (BBCH3, #3807),
 * "Distance: ~4 miles (Turkey) / ~6 miles (Eagle)". Only these labelled forms are read: in free
 * prose a distance is as often a drive or a walk to the start. A length for one trail alone says
 * nothing about the run, and one labelled figure without a unit ("Walkers: 2.5 flat") leaves the
 * shortest trail unknown, so both give no fields and the stored value stays.
 */
export function readTrailLengths(text: string): {
  trailLengthText?: string;
  trailLengthMinMiles?: number;
  trailLengthMaxMiles?: number;
} {
  const lengths = namedLengths(text.replaceAll("*", "").replaceAll(/\s+/g, " "));
  // Two trails or more, each with one length.
  if (!lengths || lengths.length < 2 || new Set(lengths.map((l) => l.trail)).size < lengths.length) return {};
  const shown = lengths.map((l) => `${l.trail} ${l.text}`).join(" / ");
  return {
    trailLengthText: shown.charAt(0).toUpperCase() + shown.slice(1),
    trailLengthMinMiles: Math.min(...lengths.map((l) => l.min)),
    trailLengthMaxMiles: Math.max(...lengths.map((l) => l.max)),
  };
}

const TRAIL_TYPE_ONLY_RE = /^[A-Z]'? ?(?:~|-|–|to) ?[A-Z]'?$/i;

/** "A~B", "A to A", "A-B'": a trail type and nothing else, wherever the hares typed it (#3323 Ladies H4: the LOCATION cell). */
export function isTrailTypeOnly(text: string): boolean {
  return TRAIL_TYPE_ONLY_RE.test(text.trim());
}
