/**
 * Trail facts a calendar writes in sentences instead of labelled lines (#3916 Honolulu H5):
 *
 *   The eagle option will be 3+ miles and involve elevation (shiggy level 2).
 *   The turkey option will be 1.5+ miles and involve less elevation (shiggy level 1).
 *   None of the trail will be stroller-friendly, but trail is keiki (kids) and hash dog-friendly.
 *
 * Opt-in per kennel with `readTrailProse: ["h5-hi"]` (Aloha H3, on the same calendar, writes too
 * freely to trust). A fact the text doesn't state leaves its key absent, so the stored value is
 * kept. A fact stated for only one of the two trails ("Turkeys get 3 miles, eagles get 4") is not
 * a fact about the run. The description itself is never edited.
 */
import type { TemplateFields } from "./template-fields";
import { parseShiggy } from "../trail-metrics";

type ProseFields = Pick<
  TemplateFields,
  "trailLengthText" | "trailLengthMinMiles" | "trailLengthMaxMiles" | "difficulty" | "dogFriendly"
>;

/** Only sentences about the trail count: "about 1/4 mile from Howzit" is parking. */
const TRAIL_WORD_RE = /\b(?:trails?|options?|turkeys?|eagles?|hares?)\b/i;
/** "a quarter mile", "3 miles from the station": a walk to the start, not the trail. */
const DISTANCE_TO_RE = /^\s*(?:from|away|to the|of the|north|south|east|west|past|outside)\b/i;
/** "The beer check is at 3 miles": a point on the trail. */
const POINT_ON_TRAIL_RE = /\bat\s?$/i;

// A distance is read backwards from "miles", one small anchored pattern per part, so no
// quantifier sits inside another: unit joke, last figure, first figure of a range, qualifier.
const MILES_WORD_RE = / miles\b/gi;
const JOKE_UNIT_RE = / (?:DDT|Senor Dicklomat|Dicklomat)$/i;
const LAST_FIGURE_RE = /(\d{1,3}\.\d{1,3}|\d{1,3}|\.\d{1,3})\+?$/;
const RANGE_START_RE = /(\d{1,3}\.\d{1,3}|\d{1,3}|\.\d{1,3})\+?\s?(?:-|–|to)\s?$/;
const QUALIFIER_RE = /\b(?:less than|under|around|about|approximately|a little over|a little more than|over|up to) $/i;
const FRACTION_RE = /\d\s?[-–]?\s?\d\/\d/;
const SHIGGY_LEVEL_RE = /\bshiggy level(?: of)? (\d\.\d+|\d)(?!\d|\.\d|\s?[-–]\s?\d)/gi;
/** The run is split into a short and a long trail, unless the sentence covers both. */
const ONE_OF_TWO_RE = /\b(?:turkeys?|eagles?)\b/i;
const COVERS_BOTH_RE = /\bboth\b|\bfor all\b/i;
const DOG_YES_RE = /\bdog[- ]friendly\b|\bdoggable\b/i;
const NEGATION_RE = /\b(?:no|not|none|nor|neither|never)\b|n['’]t\b/i;
/** "None of the trail is stroller-friendly, but it is dog-friendly": the negation stays in its clause. */
const CLAUSE_BREAK_RE = /,|\bbut\b/i;

interface Miles { text: string; min: number | null; max: number; oneOfTwo: boolean; trails: string[] }

const isOneOfTwo = (sentence: string): boolean => ONE_OF_TWO_RE.test(sentence) && !COVERS_BOTH_RE.test(sentence);

/** Which of the two trails a sentence names. */
const trailsNamed = (sentence: string): string[] => ["turkey", "eagle"].filter((t) => sentence.toLowerCase().includes(t));

/** An upper bound ("less than 3 miles") has no minimum. */
const UPPER_BOUND_RE = /^(?:less than|under|up to)\b/i;

function sentencesOf(description: string): string[] {
  // A period inside a figure ("3.69") is not a sentence end.
  return description.split(/[!?\n;]|\.(?!\d)/);
}

/** The distance that ends right before a "miles" at `end`: "around 3", "3-4+", ".5". */
function figureBefore(sentence: string, end: number): { start: number; first: number; max: number } | undefined {
  let head = sentence.slice(0, end).replace(JOKE_UNIT_RE, "");
  const last = LAST_FIGURE_RE.exec(head);
  if (!last) return undefined;
  head = head.slice(0, last.index);
  const rangeStart = RANGE_START_RE.exec(head);
  if (rangeStart) head = head.slice(0, rangeStart.index);
  // "v3 miles" or "1.2.3 miles" is no figure.
  if (/[\w.]$/.test(head)) return undefined;
  const max = Number.parseFloat(last[1]);
  const first = rangeStart ? Number.parseFloat(rangeStart[1]) : max;
  return { start: QUALIFIER_RE.exec(head)?.index ?? head.length, first, max };
}

function milesIn(sentence: string): Miles[] {
  if (!TRAIL_WORD_RE.test(sentence) || FRACTION_RE.test(sentence)) return [];
  const found: Miles[] = [];
  for (const word of sentence.matchAll(MILES_WORD_RE)) {
    const end = word.index + word[0].length;
    const figure = figureBefore(sentence, word.index);
    if (!figure || figure.max < figure.first || DISTANCE_TO_RE.test(sentence.slice(end))) continue;
    if (POINT_ON_TRAIL_RE.test(sentence.slice(0, figure.start))) continue;
    const text = sentence.slice(figure.start, end);
    found.push({
      text,
      min: UPPER_BOUND_RE.test(text) ? null : figure.first,
      max: figure.max,
      oneOfTwo: isOneOfTwo(sentence),
      trails: trailsNamed(sentence),
    });
  }
  return found;
}

/** Two options ("around 3 miles" / "approximately 3.69 miles") show both, with the range across them. */
function lengthFrom(miles: Miles[]): ProseFields {
  if (miles.length === 0) return {};
  // Figures for the eagles alone say nothing about the run, however many there are.
  if (miles.every((m) => m.oneOfTwo) && (miles.length === 1 || new Set(miles.flatMap((m) => m.trails)).size < 2)) return {};
  const mins = miles.map((m) => m.min);
  return {
    trailLengthText: [...new Set(miles.map((m) => m.text))].join(" / "),
    trailLengthMinMiles: mins.includes(null) ? null : Math.min(...mins.map(Number)),
    trailLengthMaxMiles: Math.max(...miles.map((m) => m.max)),
  };
}

/** One level for the whole trail. Turkey 1 and eagle 2, or a level for just one of them, is no single level. */
function shiggyFrom(text: string, trailCount: number): ProseFields {
  const levels = [...text.matchAll(SHIGGY_LEVEL_RE)].map((m) => parseShiggy(m[1]).difficulty);
  const [level] = levels;
  if (levels.length < trailCount || !level || levels.some((l) => l !== level)) return {};
  return { difficulty: level };
}

function dogsFrom(sentences: string[]): ProseFields {
  const refused = sentences
    .filter((s) => !isOneOfTwo(s))
    .flatMap((s) => s.split(CLAUSE_BREAK_RE))
    .flatMap((clause) => {
      const at = clause.search(DOG_YES_RE);
      return at < 0 ? [] : [NEGATION_RE.test(clause.slice(0, at))];
    });
  return refused.length === 0 ? {} : { dogFriendly: !refused.includes(true) };
}

/** Read trail length, shiggy level and dog-friendliness out of a description's sentences. */
export function extractTrailProse(description: string): ProseFields {
  // "*keiki* (kids)" carries markdown emphasis; it means nothing here.
  const text = description.replaceAll("*", "");
  const sentences = sentencesOf(text);
  const miles = sentences.flatMap(milesIn);
  return { ...lengthFrom(miles), ...shiggyFrom(text, miles.length), ...dogsFrom(sentences) };
}
