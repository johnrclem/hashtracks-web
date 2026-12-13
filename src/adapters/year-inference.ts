import { MS_PER_DAY } from "./utils";

/**
 * Year inference for year-less blog date lines ("Monday 20th July",
 * "Sunday, 7th of June").
 *
 * Picks the year (publishYear − 1, publishYear, or publishYear + 1) that places
 * the run date closest to the post's publish date. More robust than "use
 * publishYear, add a year if the date is before publish": it handles both the
 * Dec→Jan announcement rollover AND recap posts published days-to-weeks after
 * the run.
 *
 * Candidates that `Date.UTC` silently rolled over ("31st of February", "29th of
 * February" in a non-leap year) are skipped so a valid sibling year can still
 * win instead of being masked by a rolled date that happens to sit closer.
 *
 * @param day 1-31
 * @param month 1-12
 * @param publishedIso ISO 8601 publish timestamp of the post
 * @param preferWeekday 0 (Sunday) – 6: when the source states the weekday, a
 *   year whose date falls on it wins over a closer one that doesn't
 * @returns "YYYY-MM-DD", or null when no candidate year yields a real date
 */
export function inferYearClosestToPublish(
  day: number,
  month: number,
  publishedIso: string,
  preferWeekday?: number,
): string | null {
  const published = new Date(publishedIso);
  if (Number.isNaN(published.getTime())) return null;

  const pubYear = published.getUTCFullYear();
  const pubMs = published.getTime();

  let bestUtc: number | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;
  let bestWeekdayMatches = false;
  for (const year of [pubYear - 1, pubYear, pubYear + 1]) {
    const candidate = Date.UTC(year, month - 1, day, 12, 0, 0);
    const resolved = new Date(candidate);
    if (resolved.getUTCDate() !== day || resolved.getUTCMonth() !== month - 1) continue;
    const diff = Math.abs(candidate - pubMs);
    // With a stated weekday, a year whose date falls on it beats any that don't.
    const weekdayMatches = preferWeekday !== undefined && resolved.getUTCDay() === preferWeekday;
    if (bestWeekdayMatches && !weekdayMatches) continue;
    if ((weekdayMatches && !bestWeekdayMatches) || diff < bestDiff) {
      bestWeekdayMatches = weekdayMatches;
      bestDiff = diff;
      bestUtc = candidate;
    }
  }
  if (bestUtc === null) return null;
  return new Date(bestUtc).toISOString().slice(0, 10);
}

/** Middle of the window an upcoming-events page covers: a month back to eleven months ahead. */
const UPCOMING_WINDOW_MIDPOINT_DAYS = 150;

/**
 * Resolve a year-less date on a page of upcoming events ("Saturday 19 December").
 *
 * The year comes from the window such a page can cover, and the stated weekday
 * then has to agree. A mismatch means a typo or last year's page still being up,
 * so it returns null: unlike `preferWeekday` above, it never moves the date to
 * the year the weekday would fit, which would file the event a year off.
 *
 * @param weekday 0 (Sunday) – 6
 * @returns "YYYY-MM-DD", or null when the date doesn't exist or the weekday disagrees
 */
export function inferUpcomingDate(
  day: number,
  month: number,
  weekday: number,
  now: Date,
): string | null {
  const midpoint = new Date(now.getTime() + UPCOMING_WINDOW_MIDPOINT_DAYS * MS_PER_DAY);
  const date = inferYearClosestToPublish(day, month, midpoint.toISOString());
  if (!date) return null;
  return new Date(`${date}T12:00:00Z`).getUTCDay() === weekday ? date : null;
}
