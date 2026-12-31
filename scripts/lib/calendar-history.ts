/**
 * Sorting a club's old Google Calendar entries into runs to load and entries to leave out.
 * Pure functions; `scripts/backfill-calendar-history.ts` fetches and loads.
 *
 * An entry that was wrongly loaded stays for good, because reconcile never looks that far
 * back, while a run left out can still be loaded later. So whatever isn't clearly the club's
 * own run is left out, with the reason.
 */
import { createHash } from "node:crypto";
import type { RawEventData } from "@/adapters/types";
import { scanArchiveForPii } from "@/lib/backfill/pii";
import { homeAddressMentions } from "./home-address";

export interface ClubHistory {
  /** Kennel code. Rows the adapter files under any other club are never loaded. */
  kennel: string;
  sourceName: string;
  timezone: string;
  /** Only runs before this day. */
  before: string;
  /** Titles that aren't this club's runs: meetings, socials, other clubs. */
  notRuns?: RegExp;
  /** Titles nobody but the club can place. Left out and listed. */
  unsure?: RegExp;
  /** When set, an entry without its own number or named hares needs one of these words to be a run. */
  runWords?: RegExp;
  /** The run numbers that can be the club's own in this period; any other ("Taco Hash #69") is dropped from the row. */
  numbers?: readonly [number, number];
  /** Titles that carry the club's own number, for a calendar that numbers other clubs' runs in the same range. */
  numberedAs?: RegExp;
  /** The club's runs that the source files under another club: matched on that club's titles. */
  alsoMine?: RegExp;
  /** Rows and digest the owner approved. A calendar edited since then stops the load. */
  approved?: { rows: number; digest: string };
}

export interface LeftOut {
  date: string;
  title: string;
  reason: "not a run" | "unsure" | "nothing posted" | "second entry that day";
}

/** "abc_R20190116T000000" is the same repeating entry as "abc" after an edit to "this and following". */
const seriesOf = (row: RawEventData): string | undefined => row.recurringSeriesId?.replace(/_R\d.*$/, "") || undefined;
const textOf = (row: RawEventData): string => JSON.stringify([row.title, row.location, row.description, row.hares]);
const REPEATED = 3;

/** Texts that three or more dates of one repeating entry share: the entry's own text, not a run's. */
function repeatedTexts(rows: readonly RawEventData[]): Set<string> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const series = seriesOf(row);
    if (!series) continue;
    const key = `${series} ${textOf(row)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n >= REPEATED).map(([key]) => key));
}

/** Even with a run number these need the club's word: some clubs count their socials. */
const NEVER_A_RUN = /meeting|drinking pra|brunch|happy hour|party viewing|muster|cancelled|postponed|moved to|lights tour/i;

const hasPii = (text: string): boolean => scanArchiveForPii([text]).length > 0;
/** Words that put a run at someone's home; "Home Depot", "stay home" and "Hash House Harriers" don't. */
const AT_HOME = [
  /(?:\b(?:my|our|his|her|their)|['’]s|\b\w+s) (?:\w+ ){0,2}(?:house|home|casa|pad|crib|driveway|backyard|residence|apartment|condo|garage)\b/i,
  /\bcasa (?:de|del)\b|\bhash house\b(?! harr)|\bhouse (?:party|@|at)|\bwhore house\b|\(house\b/i,
  /\(home of\b|\bhome of the\b(?! best)|\b(?:residence|backyard|driveway|condo)\b(?! bistro)/i,
];
const STREET_ADDRESS = /\b\d{2,5}(?: 1\/2)? (?:[NSEW]\.? )?\p{Lu}[\p{L}'.]+/u;

/** A map link or coordinates, which lead to a home as well as its street address does. */
const MAP_POSITION = /maps\.|goo\.gl|\/maps|-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}|\d{1,3}°\d/i;
/** For titles, where "#1994 Halloween" is no address. */
const STREET_WITH_SUFFIX = /\b\d{2,5} .{1,25}\b(?:st|street|rd|road|dr|drive|ln|lane|ct|court|ave|avenue|way|blvd)\b/i;
const saysHome = (text: string): boolean => homeAddressMentions(text).length > 0 || AT_HOME.some((words) => words.test(text));

const allText = (row: RawEventData): string => [row.title, row.location, row.locationStreet, row.description].filter(Boolean).join("\n");
/** "1234 N Example" as "1234 example", so "1234 Example Ct" elsewhere is the same place. */
const addressKeys = (text: string): string[] =>
  [...text.matchAll(/\b(\d{2,5}) (?:[NSEW]\.? |(?:North|South|East|West) )?(\p{L}{3,}|\d+(?:st|nd|rd|th))/giu)].map((m) => `${m[1]} ${m[2].toLowerCase()}`);
/** "Shipe Park, 4400 Avenue G" isn't a home because the text mentions one: it names the public place it is. */
const isHomeVenue = (location: string): boolean => /^\s*[-\d]/.test(location) || saysHome(location);

/** The addresses that any of the rows calls someone's home; other dates give them without saying so. */
export function homesIn(rows: readonly RawEventData[]): Set<string> {
  return new Set(rows.filter((row) => saysHome(allText(row)) && isHomeVenue(row.location ?? "")).flatMap((row) => addressKeys(row.location ?? "")));
}

/** The row without phone numbers, emails and hashers' home addresses. */
export function withoutPrivateDetails(row: RawEventData, homes: ReadonlySet<string> = new Set()): RawEventData {
  const clean = { ...row, title: row.title?.replace(/\s+/g, " ").trim() || undefined };
  const isKnownHome = (text: string): boolean => addressKeys(text).some((key) => homes.has(key));
  const everything = allText(row);
  // Which address in the text is the home can't be told, so all of them go.
  const isHome = saysHome(everything) || isKnownHome(everything);
  const isPrivate = (text: string): boolean => hasPii(text) || (isHome && (STREET_ADDRESS.test(text) || MAP_POSITION.test(text)));

  const location = row.location ?? "";
  if ((isHome && (!location || isHomeVenue(location))) || isKnownHome(location) || hasPii(location) || /^https?:/.test(location)) {
    delete clean.location;
    delete clean.locationStreet;
    delete clean.locationUrl;
    delete clean.latitude;
    delete clean.longitude;
  }
  const description = (row.description ?? "").split("\n").filter((line) => !isPrivate(line)).join("\n").trim();
  if (description) clean.description = description;
  else delete clean.description;
  for (const field of ["title", "hares", "cost", "onAfter", "trailLengthText", "locationUrl"] as const) {
    if (hasPii(clean[field] ?? "")) delete clean[field];
  }
  if (isHome && STREET_WITH_SUFFIX.test(clean.title ?? "")) delete clean.title;
  if (isPrivate(clean.onAfter ?? "")) delete clean.onAfter;
  return clean;
}

/** How much a row says about its run; the fuller of two entries on one day is kept. */
function detail(row: RawEventData): number {
  return (row.runNumber ? 4 : 0) + (row.hares ? 2 : 0) + (row.location ? 2 : 0) + (row.description ? 1 : 0);
}

/** Sort a wide calendar read into the club's runs, oldest first, and what was left out. */
export function pickRuns(all: readonly RawEventData[], club: ClubHistory): { runs: RawEventData[]; leftOut: LeftOut[] } {
  const mine = all
    .filter((row) => row.kennelTags[0] === club.kennel || club.alsoMine?.test(row.title ?? ""))
    .filter((row) => row.date < club.before);
  const repeated = repeatedTexts(mine);
  const homes = homesIn(mine);
  const leftOut: LeftOut[] = [];
  const byDay = new Map<string, RawEventData>();

  for (const row of mine) {
    const title = row.title ?? "";
    const leave = (reason: LeftOut["reason"], of = title) => leftOut.push({ date: row.date, title: of, reason });
    const [min, max] = club.numbers ?? [Infinity, 0];
    const isOwn = (n: number): boolean => n >= min && n <= max && (club.numberedAs?.test(title) ?? true);
    const runNumber = row.runNumber && isOwn(row.runNumber) ? row.runNumber : undefined;
    const numbered = runNumber !== undefined || (title.match(/\b\d{3,4}\b/g) ?? []).some((n) => isOwn(+n));

    // A run number of the club's own beats a word in the title ("KAW!H3 #43 - Flannel Pajama Party").
    if (club.notRuns?.test(title) && (!numbered || NEVER_A_RUN.test(title))) { leave(numbered ? "unsure" : "not a run"); continue; }
    if (club.unsure?.test(title)) { leave("unsure"); continue; }
    const says = row.location || row.hares || row.description;
    if (!numbered && (!says || repeated.has(`${seriesOf(row)} ${textOf(row)}`))) { leave("nothing posted"); continue; }
    if (club.runWords && !numbered && !row.hares && !club.runWords.test(title)) { leave("unsure"); continue; }

    const run = withoutPrivateDetails({ ...row, kennelTags: [club.kennel], runNumber }, homes);
    const other = byDay.get(row.date);
    if (!other || detail(run) > detail(other)) {
      if (other) leave("second entry that day", other.title);
      byDay.set(row.date, run);
    } else {
      leave("second entry that day");
    }
  }
  return { runs: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), leftOut };
}

/** A short fingerprint of the rows as they would be loaded, to tell whether a later read gives the same ones. */
export function digestOf(runs: readonly RawEventData[]): string {
  return createHash("sha256").update(JSON.stringify(runs)).digest("hex").slice(0, 16);
}
