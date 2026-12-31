/**
 * Data for the region (city) pages, `/kennels/region/[slug]`: the upcoming
 * runs list and the nearby-region links. The page answers "hash house
 * harriers <city>", so both render as plain server HTML.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { HarelineEvent } from "@/components/hareline/EventCard";
import { prisma } from "@/lib/db";
import { DISPLAY_EVENT_WHERE } from "@/lib/event-filters";
import { haversineDistance } from "@/lib/geo";
import { JOINT_RUNS_SELECT, toJointRunLinks } from "@/lib/joint-run-links";
import { upcomingConfirmedEventWhere } from "@/lib/kennel-directory";
import { getRegionCentroid, type RegionLookup } from "@/lib/region";

/** How many upcoming runs a region page lists. */
export const REGION_RUN_LIMIT = 10;
/** Nearby-region links: at most this many, within this distance of the region's centre. */
export const NEARBY_REGION_LIMIT = 6;
export const NEARBY_REGION_MAX_KM = 800;

/**
 * Upcoming runs a region page may list: the public-visibility contract plus
 * the same "upcoming confirmed" rule as the kennel table's next-run column
 * (dated today or later, schedule-only runs inside the display horizon, D5),
 * hosted or co-hosted by a visible kennel in the region. `scheduleOnly` picks
 * posted runs or schedule-only runs.
 */
export function regionRunsWhere(regionName: string, today: Date, scheduleOnly: boolean): Prisma.EventWhereInput {
  return {
    ...DISPLAY_EVENT_WHERE,
    ...upcomingConfirmedEventWhere(today),
    isScheduleOnly: scheduleOnly,
    eventKennels: { some: { kennel: { region: regionName, isHidden: false } } },
  };
}

const RUN_KENNEL_SELECT = {
  select: { id: true, shortName: true, fullName: true, slug: true, region: true, country: true },
} as const;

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
  eventLabel: true,
  haresText: true,
  cost: true,
  locationName: true,
  locationStreet: true,
  locationCity: true,
  latitude: true,
  longitude: true,
  kennel: RUN_KENNEL_SELECT,
  // Co-hosts, for the card's "Host × Co-host" label: a run can be listed here
  // because a local kennel co-hosts it.
  eventKennels: {
    where: { isPrimary: false },
    select: { kennel: RUN_KENNEL_SELECT },
    orderBy: { kennel: { shortName: "asc" } },
  },
  jointRuns: JOINT_RUNS_SELECT,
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

/**
 * The card shape `EventCard` renders (dates as ISO strings). Fields only the
 * JSON-LD reads (street, coordinates) stay on the server.
 */
export function toRegionRunCard(run: RegionRun): HarelineEvent {
  const { eventKennels, locationStreet: _street, latitude: _lat, longitude: _lng, ...card } = run;
  return {
    ...card,
    coHosts: eventKennels.map((ek) => ek.kennel),
    jointRuns: toJointRunLinks(run),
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
  const centre = getRegionCentroid(region.slug);
  if (!centre) return [];
  const nearby: NearbyRegion[] = [];
  for (const { slug, name } of candidates) {
    if (slug === region.slug) continue;
    const other = getRegionCentroid(slug);
    if (!other) continue;
    const km = haversineDistance(centre.lat, centre.lng, other.lat, other.lng);
    if (km <= maxKm) nearby.push({ slug, name, km });
  }
  return nearby.toSorted((a, b) => a.km - b.km).slice(0, limit);
}
