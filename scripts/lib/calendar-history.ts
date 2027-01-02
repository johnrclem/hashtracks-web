/**
 * Sorting a club's old Google Calendar entries into runs to load and entries to leave out.
 * Pure functions; `scripts/backfill-calendar-history.ts` fetches and loads.
 *
 * An entry that was wrongly loaded stays for good, because reconcile never looks that far
 * back, while a run left out can still be loaded later. So whatever isn't clearly the club's
 * own run is left out, with the reason.
 */
import type { RawEventData } from "@/adapters/types";
import { canonicalJson, sha256 } from "@/lib/backfill/canonical";
import { homesIn, withoutPrivateDetails } from "./home-address";

export interface ClubHistory {
  /** Kennel code. Rows the adapter files under any other club are never loaded. */
  kennel: string;
  sourceName: string;
  /** Only runs before this day. */
  before: string;
  /** Words in titles that aren't this club's runs: socials, other clubs. Meetings are left out for every club. */
  notRuns?: readonly (string | RegExp)[];
  /** Titles nobody but the club can place. Left out and listed. */
  unsure?: RegExp;
  /** Days whose entry isn't the club's run although its title reads like one. */
  notOn?: readonly string[];
  /** Days whose venue or text gives a home or contact that the patterns in `home-address.ts` miss: both go. */
  hide?: readonly string[];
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

/** How much a row says about its run; the fuller of two entries on one day is kept. */
function detail(row: RawEventData): number {
  return (row.runNumber ? 4 : 0) + (row.hares ? 2 : 0) + (row.location ? 2 : 0) + (row.description ? 1 : 0);
}

const MEETING = /mis-?\s?man|\bmeeting\b|\bmtg\b|bored m/i;
function isNoRun(title: string, club: ClubHistory): boolean {
  const lower = title.toLowerCase();
  return MEETING.test(title) || (club.notRuns ?? []).some((words) => (typeof words === "string" ? lower.includes(words) : words.test(title)));
}

/** Hares that are a sentence about who to call ("…if you have any questions call …"). */
const NOT_HARES = /\bquestions?\b|\bcall\b|…/i;

/** Why an entry isn't loaded, or undefined for a run of the club. `own` is true when it carries the club's own run number. */
function reasonToLeave(row: RawEventData, club: ClubHistory, own: boolean, isRepeated: boolean): LeftOut["reason"] | undefined {
  const title = row.title ?? "";
  if (club.notOn?.includes(row.date)) return "not a run";
  // A run number of the club's own beats a word in the title ("KAW!H3 #43 - Flannel Pajama Party").
  if (own) return isNoRun(title, club) && NEVER_A_RUN.test(title) ? "unsure" : undefined;
  if (isNoRun(title, club)) return "not a run";
  if (club.unsure?.test(title)) return "unsure";
  if (isRepeated || !(row.location || row.hares || row.description)) return "nothing posted";
  if (club.runWords && !row.hares && !club.runWords.test(title)) return "unsure";
  return undefined;
}

/** Sort a wide calendar read into the club's runs, oldest first, and what was left out. */
export function pickRuns(all: readonly RawEventData[], club: ClubHistory): { runs: RawEventData[]; leftOut: LeftOut[] } {
  const mine = all
    .filter((row) => row.kennelTags[0] === club.kennel || club.alsoMine?.test(row.title ?? ""))
    .filter((row) => row.date < club.before);
  const repeated = repeatedTexts(mine);
  const homes = homesIn(mine);
  const leftOut: LeftOut[] = [];
  const byDay = new Map<string, { row: RawEventData; run: RawEventData }>();
  const leave = (row: RawEventData, reason: LeftOut["reason"]) => leftOut.push({ date: row.date, title: row.title ?? "", reason });

  for (const row of mine) {
    const isOwn = (n: number | null | undefined): n is number =>
      !!n && !!club.numbers && n >= club.numbers[0] && n <= club.numbers[1] && (club.numberedAs?.test(row.title ?? "") ?? true);
    const runNumber = isOwn(row.runNumber) ? row.runNumber : undefined;
    const own = runNumber !== undefined || (row.title?.match(/\b\d{3,4}\b(?!['’]?s)/g) ?? []).some((n) => !row.date.startsWith(n) && isOwn(Number(n)));
    const reason = reasonToLeave(row, club, own, repeated.has(`${seriesOf(row)} ${textOf(row)}`));
    if (reason) {
      leave(row, reason);
      continue;
    }
    const hares = NOT_HARES.test(row.hares ?? "") ? undefined : row.hares;
    const run = withoutPrivateDetails({ ...row, hares, kennelTags: [club.kennel], runNumber }, homes, club.hide?.includes(row.date));
    const other = byDay.get(row.date);
    const isFuller = !other || detail(run) > detail(other.run);
    if (other) leave(isFuller ? other.row : row, "second entry that day");
    if (isFuller) byDay.set(row.date, { row, run });
  }
  return { runs: [...byDay.values()].map(({ run }) => run).sort((a, b) => a.date.localeCompare(b.date)), leftOut };
}

/** A short fingerprint of the rows as they would be loaded, to tell whether a later read gives the same ones. */
export function digestOf(runs: readonly RawEventData[]): string {
  return sha256(canonicalJson(runs)).slice(0, 16);
}
