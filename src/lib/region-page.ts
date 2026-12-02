/**
 * Data for the region (city) pages, `/kennels/region/[slug]`: the upcoming
 * runs list and the nearby-region links. The page answers "hash house
 * harriers <city>", so both render as plain server HTML.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { HarelineEvent } from "@/components/hareline/EventCard";
import { prisma } from "@/lib/db";
import { DISPLAY_EVENT_WHERE, endsOnOrAfter, withinScheduleOnlyDisplayHorizon } from "@/lib/event-filters";
import { haversineDistance } from "@/lib/geo";
import { regionBySlug, type RegionLookup } from "@/lib/region";

/** How many upcoming runs a region page lists. */
export const REGION_RUN_LIMIT = 10;
/** Nearby-region links: at most this many, within this distance of the region's centre. */
export const NEARBY_REGION_LIMIT = 6;
export const NEARBY_REGION_MAX_KM = 800;

/**
 * Upcoming runs a region page may list: the public-visibility contract,
 * confirmed, hosted or co-hosted by a visible kennel in the region, not over
 * yet, and (for schedule-only runs) inside the display horizon (D5).
 * `scheduleOnly` picks posted runs or schedule-only runs.
 */
export function regionRunsWhere(regionName: string, today: Date, scheduleOnly: boolean): Prisma.EventWhereInput {
  return {
    ...DISPLAY_EVENT_WHERE,
    status: "CONFIRMED",
    isScheduleOnly: scheduleOnly,
    eventKennels: { some: { kennel: { region: regionName, isHidden: false } } },
    // Both fragments carry their own keys (`OR`, `NOT`), so they go in `AND`.
    AND: [endsOnOrAfter(today), withinScheduleOnlyDisplayHorizon(today)],
  };
}

const REGION_RUN_SELECT = {
  id: true,
  kennelId: true,
  date: true,
  endDate: true,
  dateUtc: true,
  timezone: true,
  startTime: true,
  endTime: true,
  status: true,
  isScheduleOnly: true,
  runNumber: true,
  title: true,
  haresText: true,
  cost: true,
  locationName: true,
  locationStreet: true,
  locationCity: true,
  latitude: true,
  longitude: true,
  kennel: { select: { id: true, shortName: true, fullName: true, slug: true, region: true, country: true } },
} satisfies Prisma.EventSelect;

export type RegionRun = Prisma.EventGetPayload<{ select: typeof REGION_RUN_SELECT }>;

/**
 * Posted runs first; schedule-only runs only fill the places posted runs
 * leave. The result is in date order, a posted run before a schedule-only one
 * on the same day.
 */
export function pickRegionRuns<T extends { date: Date; isScheduleOnly: boolean }>(
  posted: readonly T[],
  scheduleOnly: readonly T[],
  limit: number,
): T[] {
  const picked = [...posted.slice(0, limit), ...scheduleOnly.slice(0, Math.max(0, limit - posted.length))];
  return picked.sort(
    (a, b) => a.date.getTime() - b.date.getTime() || Number(a.isScheduleOnly) - Number(b.isScheduleOnly),
  );
}

export async function getRegionUpcomingRuns(regionName: string, today: Date): Promise<RegionRun[]> {
  const query = (scheduleOnly: boolean) =>
    prisma.event.findMany({
      where: regionRunsWhere(regionName, today, scheduleOnly),
      select: REGION_RUN_SELECT,
      orderBy: [{ date: "asc" }, { id: "asc" }],
      take: REGION_RUN_LIMIT,
    });
  const [posted, scheduleOnly] = await Promise.all([query(false), query(true)]);
  return pickRegionRuns(posted, scheduleOnly, REGION_RUN_LIMIT);
}

/** The card shape `EventCard` renders (dates as ISO strings). */
export function toRegionRunCard(run: RegionRun): HarelineEvent {
  return {
    ...run,
    date: run.date.toISOString(),
    endDate: run.endDate ? run.endDate.toISOString() : null,
  };
}

export interface NearbyRegion {
  slug: string;
  name: string;
  km: number;
}

/**
 * The closest of `candidates` to `region` by centre, nearest first. Pass the
 * indexed regions (the sitemap's list), so a page never links to a noindex
 * region. Regions without a known centre are skipped.
 */
export function pickNearbyRegions(
  region: RegionLookup,
  candidates: ReadonlyArray<{ slug: string; name: string }>,
  limit: number = NEARBY_REGION_LIMIT,
  maxKm: number = NEARBY_REGION_MAX_KM,
): NearbyRegion[] {
  const { centroidLat: lat, centroidLng: lng } = region;
  if (lat == null || lng == null) return [];
  const nearby: NearbyRegion[] = [];
  for (const { slug, name } of candidates) {
    if (slug === region.slug) continue;
    const other = regionBySlug(slug);
    if (other?.centroidLat == null || other.centroidLng == null) continue;
    const km = haversineDistance(lat, lng, other.centroidLat, other.centroidLng);
    if (km <= maxKm) nearby.push({ slug, name, km });
  }
  return nearby.sort((a, b) => a.km - b.km).slice(0, limit);
}
