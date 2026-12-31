import { isPlaceholder } from "@/adapters/utils";
import { timeToMinutes } from "@/lib/format";
import { distanceKm } from "@/lib/geo";
import { words } from "./same-title-cluster";

/** What the rule reads of an event. */
export interface JointRunCandidate {
  id: string;
  kennelId: string;
  /** UTC noon, so equal timestamps mean the same day. */
  date: Date;
  runNumber: number | null;
  title: string | null;
  description: string | null;
  haresText: string | null;
  startTime: string | null;
  sourceUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  kennel: {
    shortName: string;
    fullName: string;
    kennelCode: string;
    region: string;
    latitude: number | null;
    longitude: number | null;
  };
  eventKennels: ReadonlyArray<{ kennelId: string }>;
}

/** `possible`: same spot and start, but nothing says it is one run. Listed for a person, never linked. */
export type JointRunMatch = "linked" | "possible" | null;

/** Two pins this close are one start. */
const SAME_PLACE_KM = 1.5;
/** Two pins further apart than this are two runs, whatever the texts say. */
const OTHER_PLACE_KM = 25;
/** Without both pins, the kennels have to be this close: short names repeat ("AH3" is Austin and Honolulu). */
const MAX_KENNEL_DISTANCE_KM = 200;
/** Kennels often post one start a few minutes apart ("1:00 pm" and "12:69"). */
const MAX_START_GAP_MIN = 60;
const POSSIBLE_KM = 0.15;
const POSSIBLE_START_GAP_MIN = 15;
/** Shorter names ("H3", "SI") are in every other text. */
const MIN_KENNEL_NAME_LENGTH = 3;
/** "FILTH" for "FILTH H3". */
const MIN_BARE_NAME_LENGTH = 4;

/** Words that stand in for a hare, or go with one, and name nobody. */
const NOT_A_NAME = new Set([
  "all", "and", "announced", "anyone", "committee", "confirmed", "could", "drinking", "everyone", "friends", "gms", "guest", "guests",
  "hare", "hares", "here", "joint", "just", "master", "masters", "maybe", "misman", "mismanagement", "mystery", "name", "needed",
  "others", "practice", "probably", "raiser", "santa", "someone", "surprise", "unknown", "various", "volunteer", "volunteers", "with", "your",
]);
const IDENTIFYING_WORD_RE = /^(?:\d{2,}|.{4,})$/;

/** Each hare as a set of lower-case words, without notes in brackets. */
function hareNames(haresText: string | null): Set<string>[] {
  return (haresText ?? "")
    .replace(/\([^()]*\)/g, " ")
    .split(/[,;:&+/\n]| and | with /i)
    .filter((name) => !isPlaceholder(name))
    .map((name) => new Set(words(name)))
    .filter((name) => [...name].some((w) => IDENTIFYING_WORD_RE.test(w) && !NOT_A_NAME.has(w)));
}

/** True when one name holds every word of the other: "Sister Slammer" and "Sweet Hole Sister Slammer". */
function isSameName(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const [short, long] = a.size <= b.size ? [a, b] : [b, a];
  return [...short].every((w) => long.has(w));
}

function shareAHare(a: JointRunCandidate, b: JointRunCandidate): boolean {
  const others = hareNames(b.haresText);
  return hareNames(a.haresText).some((name) => others.some((other) => isSameName(name, other)));
}

/** The names a text may use for the kennel. `bare` adds the short name without "H3", which can be an ordinary word. */
function namesOf({ shortName, fullName, kennelCode }: JointRunCandidate["kennel"], bare: boolean): string[] {
  const names = [shortName, fullName, kennelCode].map((name) => words(name).join(" "));
  const kept = names.filter((name) => name.length >= MIN_KENNEL_NAME_LENGTH);
  const bareName = names[0].replace(/ h3$/, "");
  return bare && bareName.length >= MIN_BARE_NAME_LENGTH ? [...kept, bareName] : kept;
}

type TextField = "title" | "haresText" | "description";

/** The text as space-separated words with a space at each end, so ` name ` finds whole words. */
const padded = (text: string | null) => ` ${words(text ?? "").join(" ")} `;

/**
 * True when one of the event's `fields` holds one of the kennel's names as whole
 * words. A name that is part of the event's own kennel's name says nothing:
 * "Auckland Hussies Trail" doesn't name Auckland H3.
 */
function mentions(
  event: JointRunCandidate,
  fields: TextField[],
  kennel: JointRunCandidate["kennel"],
  bare = false,
): boolean {
  const ownNames = padded(event.kennel.shortName) + padded(event.kennel.fullName);
  const names = namesOf(kennel, bare).filter((name) => !ownNames.includes(` ${name} `));
  return fields.map((field) => padded(event[field])).some((text) => names.some((name) => text.includes(` ${name} `)));
}

/** True when either event's `fields` name the other's kennel. */
function eitherNames(a: JointRunCandidate, b: JointRunCandidate, fields: TextField[], bare = false): boolean {
  return mentions(a, fields, b.kennel, bare) || mentions(b, fields, a.kennel, bare);
}

/** Minutes between two starts, or null when either is missing. */
function startGapMinutes(a: string | null, b: string | null): number | null {
  const [am, bm] = [timeToMinutes(a ?? ""), timeToMinutes(b ?? "")];
  return am === null || bm === null ? null : Math.abs(am - bm);
}

/** True when the events already share a kennel, so one card names both. */
function shareAKennel(a: JointRunCandidate, b: JointRunCandidate): boolean {
  const own = new Set([a.kennelId, ...a.eventKennels.map((k) => k.kennelId)]);
  return [b.kennelId, ...b.eventKennels.map((k) => k.kennelId)].some((id) => own.has(id));
}

/** One page stored under two kennels: a filing mistake, which a link would make look meant. */
function isOnePosting(a: JointRunCandidate, b: JointRunCandidate): boolean {
  return a.sourceUrl !== null && a.sourceUrl === b.sourceUrl && a.runNumber === b.runNumber;
}

function areKennelsNearby(a: JointRunCandidate["kennel"], b: JointRunCandidate["kennel"]): boolean {
  const km = distanceKm(a, b);
  return km === null ? a.region === b.region : km <= MAX_KENNEL_DISTANCE_KM;
}

/** Whether the hares and texts say it is one run. The further apart the pins, the more they have to say. */
function textsSayOneRun(a: JointRunCandidate, b: JointRunCandidate, km: number | null): boolean {
  const sharedHare = shareAHare(a, b);
  if (km === null) {
    if (sharedHare) return eitherNames(a, b, ["title", "haresText", "description"]);
    return mentions(a, ["title"], b.kennel) && mentions(b, ["title"], a.kennel);
  }
  if (km > SAME_PLACE_KM) return sharedHare && eitherNames(a, b, ["title", "haresText"]);
  return sharedHare || eitherNames(a, b, ["title"], true);
}

/**
 * Whether two kennels' events are one run that each listed on its own site
 * (#4235, #4316, #4365). They stay two events, with their own run numbers and
 * sources; each card links to the other.
 *
 * A description counts only when a pin is missing: kennels paste each other's
 * posts (#2536 of Houston carries the text of a run 17 km away).
 */
export function matchJointRun(a: JointRunCandidate, b: JointRunCandidate): JointRunMatch {
  if (a.date.getTime() !== b.date.getTime() || shareAKennel(a, b) || isOnePosting(a, b)) return null;
  const gap = startGapMinutes(a.startTime, b.startTime);
  if (gap !== null && gap > MAX_START_GAP_MIN) return null;

  const km = distanceKm(a, b);
  const isWithinReach = km === null ? areKennelsNearby(a.kennel, b.kennel) : km <= OTHER_PLACE_KM;
  if (!isWithinReach) return null;
  if (textsSayOneRun(a, b, km)) return "linked";
  const isSameSpot = km !== null && km <= POSSIBLE_KM;
  return isSameSpot && gap !== null && gap <= POSSIBLE_START_GAP_MIN ? "possible" : null;
}
