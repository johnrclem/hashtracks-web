/** A kennel as the Hareline's filters offer it. */
export interface HarelineKennel {
  id: string;
  shortName: string;
  fullName: string;
  region: string;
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
}

/** Trim, drop empties and repeats, and sort, so equal selections compare equal. */
export function normalizeScopeList(values: ReadonlyArray<string> = []): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** One string per distinct scope. JSON, because region names contain commas. */
export function harelineScopeKey({ regions, kennelIds, myKennelIds }: HarelineScope): string {
  return JSON.stringify([regions, kennelIds, myKennelIds].map((list) => normalizeScopeList(list)));
}

/** The scope the visitor's filters ask for. */
export function buildHarelineScope({ show, subscribedKennelIds, regions, kennelIds }: {
  show: "my" | "all";
  subscribedKennelIds: ReadonlyArray<string>;
  regions: ReadonlyArray<string>;
  kennelIds: ReadonlyArray<string>;
}): Required<HarelineScope> {
  return { regions, kennelIds, myKennelIds: show === "my" ? subscribedKennelIds : [] };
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
