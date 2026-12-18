import { boundingBoxForRadiusKm, DISTANCE_OPTIONS } from "@/lib/geo";

/** A kennel as the Hareline's filters offer it. */
export interface HarelineKennel {
  id: string;
  shortName: string;
  fullName: string;
  region: string;
}

/**
 * Roughly where "Near me" looks: the visitor's position rounded to a square of
 * about 28 km, and the distance they picked. This is all the server is told, so
 * it must not go into the URL or analytics either. It loads every run that could
 * be near enough (`areaBounds`), and the browser, which knows the exact
 * position, drops the rest.
 */
export interface HarelineArea {
  lat: number;
  lng: number;
  /** The distance picked, not how far the area reaches: see `areaBounds`. */
  distanceKm: number;
}

/** Quarter degrees are exact in binary, so equal areas make equal cache keys. */
const AREA_GRID_DEGREES = 0.25;

/** From the middle of a square to its corner, about 19.7 km, rounded up. */
const AREA_MARGIN_KM = 20;

/**
 * The area for a position and distance. A distance that isn't on offer
 * (hand-edited links) goes up to the next one. Null when there is none, or the
 * position isn't valid: the list is then not limited to an area.
 */
export function approximateArea({ lat, lng, distanceKm }: HarelineArea): HarelineArea | null {
  const offered = DISTANCE_OPTIONS.find((option) => option >= distanceKm);
  if (offered === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const round = (degrees: number) => Math.round(degrees / AREA_GRID_DEGREES) * AREA_GRID_DEGREES;
  return { lat: round(lat), lng: round(lng), distanceKm: offered };
}

/**
 * A box holding every point within the distance of anyone in the area's square.
 * Its width comes from the square's middle, which the margin covers up to about
 * 85° latitude at 250 km. No run is listed further north than 61°.
 */
export function areaBounds({ lat, lng, distanceKm }: HarelineArea): ReturnType<typeof boundingBoxForRadiusKm> {
  return boundingBoxForRadiusKm(lat, lng, distanceKm + AREA_MARGIN_KM);
}

/**
 * Which runs a Hareline list is loaded for, shared by the page, the client and
 * the server actions. A plain module because `actions.ts` is `"use server"` and
 * may only export async functions.
 */
export interface HarelineScope {
  /** Region selections as they appear in the URL: metro names, `state:X`, `country:X`. */
  regions?: ReadonlyArray<string>;
  /** Kennel filter. Matches co-hosted runs and series children too (#1560 PR F). */
  kennelIds?: ReadonlyArray<string>;
  /** "My Kennels": only runs these kennels host themselves, like the client's filter. */
  myKennelIds?: ReadonlyArray<string>;
  /** "Near me". `buildHarelineScope` rounds the position. */
  near?: HarelineArea | null;
}

/** Trim, drop empties and repeats, and sort, so equal selections compare equal. */
export function normalizeScopeList(values: ReadonlyArray<string> = []): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** One string per distinct scope. JSON, because region names contain commas. */
export function harelineScopeKey({ regions, kennelIds, myKennelIds, near }: HarelineScope): string {
  const lists = [regions, kennelIds, myKennelIds].map((list) => normalizeScopeList(list));
  return JSON.stringify([...lists, near ? [near.lat, near.lng, near.distanceKm] : null]);
}

/** The scope the visitor's filters ask for. The exact position goes no further than this. */
export function buildHarelineScope({ show, subscribedKennelIds, regions, kennelIds, nearMe }: {
  show: "my" | "all";
  subscribedKennelIds: ReadonlyArray<string>;
  regions: ReadonlyArray<string>;
  kennelIds: ReadonlyArray<string>;
  /** The visitor's position and the distance they picked. */
  nearMe: { lat: number; lng: number; distanceKm: number } | null;
}): Required<HarelineScope> {
  return {
    regions,
    kennelIds,
    myKennelIds: show === "my" ? subscribedKennelIds : [],
    near: nearMe && approximateArea(nearMe),
  };
}

/**
 * When a region filter is pre-applied (from the URL), default to "all" so the
 * user sees every kennel in that region, not just ones they're subscribed to.
 * An explicit ?scope= param always wins.
 */
export function computeInitialScope(
  scopeParam: string | null,
  regionsParam: string | null,
  defaultScope: "my" | "all",
): "my" | "all" {
  if (scopeParam === "my" || scopeParam === "all") return scopeParam;
  if (regionsParam && regionsParam.length > 0) return "all";
  return defaultScope;
}
