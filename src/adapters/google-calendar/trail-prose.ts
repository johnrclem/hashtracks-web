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
const DISTANCE_TO_RE = /^\s*(?:from|away|to the|of the)\b/i;

// One figure in miles with the words that qualify it. Single quantifiers over separate
// classes, so nothing here can backtrack into a slow match.
const QUALIFIER = String.raw`(?:less than |under |around |about |approximately |a little (?:over|more than) |over |up to )?`;
const FIGURE = String.raw`\d+(?:\.\d+)?`;
const MILES_RE = new RegExp(
  String.raw`\b${QUALIFIER}(${FIGURE})\+?(?:\s?(?:-|–|to)\s?(${FIGURE}))?\+?(?:\s(?:DDT|Dicklomat|Senor Dicklomat))? miles\b`,
  "gi",
);
const FRACTION_RE = /\d\s?[-–]?\s?\d\/\d/;
const SHIGGY_LEVEL_RE = /\bshiggy level(?: of)? (\d(?:\.\d+)?)(?!\s?[-–]\s?\d)/gi;
/** The run is split into a short and a long trail, unless the sentence covers both. */
const ONE_OF_TWO_RE = /\b(?:turkeys?|eagles?)\b/i;
const COVERS_BOTH_RE = /\bboth\b|\bfor all\b/i;
const DOG_YES_RE = /\bdog[- ]friendly\b|\bdoggable\b/i;
const DOG_NO_RE = /\b(?:not|isn't|won't be|nor) (?:be )?(?:very )?(?:hash )?(?:dog[- ]friendly|doggable)\b/i;

interface Miles { text: string; min: number | null; max: number; oneOfTwo: boolean }

const isOneOfTwo = (sentence: string): boolean => ONE_OF_TWO_RE.test(sentence) && !COVERS_BOTH_RE.test(sentence);

/** An upper bound ("less than 3 miles") has no minimum. */
const UPPER_BOUND_RE = /^(?:less than|under|up to)\b/i;

function sentencesOf(description: string): string[] {
  // A period inside a figure ("3.69") is not a sentence end.
  return description.split(/[!?\n;]|\.(?!\d)/);
}

function milesIn(sentence: string): Miles[] {
  if (!TRAIL_WORD_RE.test(sentence) || FRACTION_RE.test(sentence)) return [];
  const found: Miles[] = [];
  for (const match of sentence.matchAll(MILES_RE)) {
    if (DISTANCE_TO_RE.test(sentence.slice(match.index + match[0].length))) continue;
    const first = Number.parseFloat(match[1]);
    const max = match[2] ? Number.parseFloat(match[2]) : first;
    if (max < first) continue;
    found.push({ text: match[0], min: UPPER_BOUND_RE.test(match[0]) ? null : first, max, oneOfTwo: isOneOfTwo(sentence) });
  }
  return found;
}

/** Two options ("around 3 miles" / "approximately 3.69 miles") show both, with the range across them. */
function lengthFrom(miles: Miles[]): ProseFields {
  if (miles.length === 0 || (miles.length === 1 && miles[0].oneOfTwo)) return {};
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
  const about = sentences.filter((s) => !isOneOfTwo(s));
  if (about.some((s) => DOG_NO_RE.test(s))) return { dogFriendly: false };
  return about.some((s) => DOG_YES_RE.test(s)) ? { dogFriendly: true } : {};
}

/** Read trail length, shiggy level and dog-friendliness out of a description's sentences. */
export function extractTrailProse(description: string): ProseFields {
  // "*keiki* (kids)" carries markdown emphasis; it means nothing here.
  const text = description.replaceAll("*", "");
  const sentences = sentencesOf(text);
  const miles = sentences.flatMap(milesIn);
  return { ...lengthFrom(miles), ...shiggyFrom(text, miles.length), ...dogsFrom(sentences) };
}
