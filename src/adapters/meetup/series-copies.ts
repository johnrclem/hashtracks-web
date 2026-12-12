import type { RawEventData } from "../types";

/** A converted Meetup post, with what is needed to tell an untouched series copy from a posted run. */
export interface SeriesPost {
  /** Meetup event id: numeric, or a token such as "znblbvykcdbjb". */
  id: string;
  /** The post belongs to a recurring series. */
  inSeries: boolean;
  /** Title and full description as posted, before any stripping. Copies share it exactly. */
  text: string;
  raw: RawEventData;
}

const kennelOf = (p: SeriesPost) => p.raw.kennelTags[0];
const sameDate = (a: SeriesPost, b: SeriesPost) => kennelOf(a) === kennelOf(b) && a.raw.date === b.raw.date;
const sameSlot = (a: SeriesPost, b: SeriesPost) => sameDate(a, b) && a.raw.startTime === b.raw.startTime;
/** "Paris H3 R*n " for "Paris H3 R*n 1145". */
const titlePrefix = (p: SeriesPost) => (p.raw.title ?? "").split(String(p.raw.runNumber))[0];

/**
 * Two numbered posts that count the same runs: the titles match up to the number.
 * Asheville files "Moonshine H3 #105" and "AVLH3 #764" under one kennel.
 */
const sameNumbering = (a: SeriesPost, b: SeriesPost) =>
  a.raw.runNumber != null && b.raw.runNumber != null
  && kennelOf(a) === kennelOf(b) && titlePrefix(a) === titlePrefix(b);

/**
 * Posts that repeat an older run: a numbered series post whose exact text is
 * also on another date, when its numbering had already reached that run.
 * The second condition keeps the first date of a new series, whose number is
 * its own. On one date, only a post written for that date can prove it.
 */
function findCopies(posts: readonly SeriesPost[]): Set<SeriesPost> {
  const datesByText = new Map<string, Set<string>>();
  const keyOf = (p: SeriesPost) => JSON.stringify([kennelOf(p), p.text]);
  for (const p of posts) {
    if (!p.inSeries) continue;
    const dates = datesByText.get(keyOf(p)) ?? new Set();
    datesByText.set(keyOf(p), dates.add(p.raw.date));
  }
  const repeats = (p: SeriesPost) => p.inSeries && (datesByText.get(keyOf(p))?.size ?? 0) > 1;

  return new Set(
    posts.filter((p) => {
      const n = p.raw.runNumber;
      if (n == null || !repeats(p)) return false;
      return posts.some((o) =>
        sameNumbering(o, p)
        && o.raw.runNumber! >= n
        && (o.raw.date < p.raw.date || (sameSlot(o, p) && !repeats(o))));
    }),
  );
}

/**
 * Remove the copies Meetup series leave behind. Paris H3 sets a run's post to
 * repeat "every 2 weeks on Saturday" and then posts the next runs separately,
 * so three series overlap and every Saturday also lists #1144, #1145 and #1146
 * again, with those runs' hares. Merge reads the different run numbers as
 * different runs, so one Saturday became three. The id doesn't help: about
 * three weeks ahead Meetup gives a copy a numeric id with its text unchanged,
 * so `dedupByDate` sees an edited post.
 *
 * A copy goes when the date has a real post: one at the same time, or one in the
 * same numbering (the run may have moved to another time). When a date has only
 * copies, the run is still on the calendar, so the lowest id stays, without the
 * run number, title, hares and description that belong to the older run. The
 * title is left out so merge names it "<Kennel> Trail".
 */
export function dropSeriesCopies(posts: readonly SeriesPost[]): {
  events: RawEventData[];
  copiesDropped: number;
  copiesCleared: number;
} {
  const copies = findCopies(posts);
  const replaces = (o: SeriesPost, copy: SeriesPost) =>
    copies.has(o)
      ? sameSlot(o, copy) && o.id < copy.id
      : sameSlot(o, copy) || (sameDate(o, copy) && sameNumbering(o, copy));

  const kept = posts.filter((p) => !copies.has(p) || !posts.some((o) => replaces(o, p)));
  return {
    events: kept.map((p) =>
      copies.has(p) ? { ...p.raw, title: undefined, runNumber: null, hares: null, description: null } : p.raw),
    copiesDropped: posts.length - kept.length,
    copiesCleared: kept.filter((p) => copies.has(p)).length,
  };
}
