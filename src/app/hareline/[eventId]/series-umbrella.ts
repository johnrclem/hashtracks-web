import { toIsoDateString } from "@/lib/date";

/**
 * A series parent is usually the series' first day: a real run, with its own start time, venue
 * and check-in (Hash Rego weekends, #3510 / #3548 / #3554). Only an umbrella, a parent with a
 * day of its own on the same date (NYCH3 5-Boro Pub Crawl), has no run of its own to show.
 */
export function isSeriesUmbrella(
  event: { isSeriesParent: boolean; date: Date },
  childEvents: ReadonlyArray<{ date: Date }>,
): boolean {
  if (!event.isSeriesParent) return false;
  const day = toIsoDateString(event.date);
  return childEvents.some((child) => toIsoDateString(child.date) === day);
}
