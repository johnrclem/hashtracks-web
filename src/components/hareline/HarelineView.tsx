"use client";

import { useState, useMemo, useCallback, useEffect, useRef, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { EventCard, type HarelineEvent } from "./EventCard";
import { getDayOfWeek, groupEventsByDate, parseList, parseRegionParam } from "@/lib/format";
import { FilterBar } from "@/components/shared/FilterBar";
import { resolveCountryName } from "@/lib/region";
import { EmptyState } from "./EmptyState";
import { RegionQuickChips } from "./RegionQuickChips";
import { CalendarView } from "./CalendarView";
import { mergeEventsById, useCalendarMonths } from "./calendar-months";
import { chipFallbackScopes, usePastEvents } from "./past-events";
import { EventDetailPanel } from "./EventDetailPanel";
import type { AttendanceData } from "@/components/logbook/CheckInButton";
import { isLocationAllowed, useGeolocation } from "@/hooks/useGeolocation";
import { haversineDistance, getEventCoords } from "@/lib/geo";
import { groupRegionsByState, expandRegionSelections, regionAbbrev } from "@/lib/region";
import { LocationPrompt } from "./LocationPrompt";
import { getLocationPref, resolveLocationDefault, clearLocationPref, FILTER_PARAMS } from "@/lib/location-pref";
import { loadEventsForTimeMode, getEventDetail, type EventDetailFields, type TimeMode } from "@/app/hareline/actions";
import { buildHarelineScope, computeInitialScope, type HarelineKennel, type HarelineScope } from "@/app/hareline/scope";
import { eventEndMs } from "@/lib/event-filters";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => (
    <div className="relative h-[calc(100vh-16rem)] min-h-[400px] overflow-hidden rounded-md border bg-muted/30">
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground/20 border-t-muted-foreground/60" />
        <span className="text-sm text-muted-foreground">Loading map…</span>
      </div>
      <div className="absolute top-3 right-3 flex flex-col gap-1">
        <div className="h-8 w-8 rounded bg-muted animate-pulse" />
        <div className="h-8 w-8 rounded bg-muted animate-pulse" />
      </div>
    </div>
  ),
});

export type TimeFilter = "2w" | "4w" | "8w" | "12w" | "upcoming" | "past";

export const WEEKS_DAYS: Partial<Record<TimeFilter, number>> = {
  "2w": 14,
  "4w": 28,
  "8w": 56,
  "12w": 84,
};

const TIME_LABELS: Record<TimeFilter, string> = {
  "2w": "in next 2 weeks",
  "4w": "in next 4 weeks",
  "8w": "in next 8 weeks",
  "12w": "in next 12 weeks",
  upcoming: "upcoming",
  past: "past",
};

const VALID_TIME_FILTERS = new Set<string>(["2w", "4w", "8w", "12w", "upcoming", "past"]);

function isValidTimeFilter(v: string): v is TimeFilter {
  return VALID_TIME_FILTERS.has(v);
}

interface HarelineViewProps {
  events: HarelineEvent[];
  /**
   * Whether the server's initial `events` array contains upcoming or past
   * events. Drives the "is this cached" check when the user toggles the
   * time filter — if the server already sent past events, we don't need
   * to re-fetch them when the user stays on the "past" tab.
   */
  initialTimeMode?: TimeMode;
  /**
   * The regions and kennels a past `events` payload was loaded for. If the
   * client's own filters ask for something else (a stored location preference,
   * say), it loads that list instead. Unused when `initialTimeMode` is "upcoming".
   */
  initialScope?: HarelineScope;
  /**
   * Whether the server has past events older than `events` (from the raw page
   * size, before series children are dropped). Unused for upcoming.
   */
  initialHasMore?: boolean;
  /** Every kennel on the Hareline: the region and kennel options while past runs are shown. */
  kennels?: HarelineKennel[];
  /**
   * Server's `Date.now()` at render time. Used to seed the client's
   * upcoming/past bucket boundary so SSR and initial client render agree
   * on which events belong in which bucket. Without this the client
   * recomputes the boundary from its own clock and the two can disagree
   * across a UTC-midnight boundary, producing hydration mismatch. If
   * omitted (e.g. in tests) we fall back to the client clock.
   */
  serverNowMs?: number;
  subscribedKennelIds: string[];
  isAuthenticated: boolean;
  attendanceMap?: Record<string, AttendanceData>;
  weatherMap?: Record<string, import("@/lib/weather").DailyWeather>;
}

interface FilterCriteria {
  timeFilter: TimeFilter | "all";
  scope: "my" | "all";
  subscribedKennelIds: string[];
  selectedRegions: string[];
  expandedRegions: Set<string>;
  selectedKennels: string[];
  selectedDays: string[];
  searchText: string;
  /** Anchor for rolling-window filters (`2w`/`4w`/`8w`/`12w`). Today noon UTC. */
  todayUtc: number;
  /**
   * Boundary for the upcoming/past bucket split. Pre-hydration this matches
   * the server's lenient yesterday-00:00-UTC floor (so SSR HTML and the
   * first client render agree); post-hydration it narrows to the viewer's
   * local "today midnight" expressed as UTC ms, which correctly drops
   * yesterday-UTC events from "upcoming" once the local clock has moved
   * past midnight. See `computeBucketBoundary`. Kept separate from
   * `todayUtc` so the rolling "next N weeks" anchor stays at true today.
   */
  bucketBoundaryUtc: number;
  nearMeDistance: number | null;
  userLat: number | null;
  userLng: number | null;
}

/**
 * Check whether an event matches a free-text search query. Runs only over
 * the fields present in the slim list payload — `description` is a heavy
 * on-demand field and is not searched.
 */
function matchesSearchText(event: HarelineEvent, query: string): boolean {
  if (!query.trim()) return true;
  const lower = query.toLowerCase();
  return !!(
    event.title?.toLowerCase().includes(lower) ||
    event.kennel?.shortName.toLowerCase().includes(lower) ||
    event.kennel?.fullName.toLowerCase().includes(lower) ||
    event.haresText?.toLowerCase().includes(lower) ||
    event.locationName?.toLowerCase().includes(lower) ||
    event.locationCity?.toLowerCase().includes(lower) ||
    // #1624 — surfaced sub-event badge text must be discoverable via search.
    event.eventLabel?.toLowerCase().includes(lower)
  );
}

/**
 * Compute the next clock tick that affects bucket-boundary state.
 *
 * Two boundaries matter to the Hareline:
 *  1. The viewer's **local midnight** — the moment `bucketBoundaryUtc`
 *     advances post-hydration (see `computeBucketBoundary`). Without a
 *     refresh at local midnight, yesterday-UTC events stay in "upcoming"
 *     for many hours after the viewer's local day rolled over.
 *  2. **UTC midnight** — the moment the server's per-day cache key
 *     (`YYYY-MM-DD` UTC) rotates, so the locally-cached upcoming/past
 *     payloads are stale and must be re-fetched.
 *
 * Returns the earlier of the two, plus a flag indicating whether the
 * trigger was a UTC rollover (so the caller knows whether to invalidate
 * the event caches in addition to advancing `nowMs`).
 *
 * Pure function — exported for testability.
 */
export function computeNextRefreshMs(nowMs: number): { nextMs: number; isUtcRollover: boolean } {
  const d = new Date(nowMs);
  const nextUtcMidnight = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
    0, 0, 1,
  );
  const nextLocalMidnight = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + 1,
    0, 0, 1,
  ).getTime();
  const nextMs = Math.min(nextUtcMidnight, nextLocalMidnight);
  return { nextMs, isUtcRollover: nextMs === nextUtcMidnight };
}

/**
 * Compute the upcoming/past bucket boundary in UTC ms.
 *
 * Pre-hydration (server-rendered first paint), the boundary matches the
 * server's UTC-yesterday-midnight floor so the SSR HTML and the first
 * client render agree byte-for-byte (no hydration warning). Post-hydration,
 * the boundary is the user's local "today midnight" expressed as UTC ms —
 * which correctly drops yesterday-UTC-noon events out of "All upcoming"
 * once the viewer's local clock has actually moved past their own
 * midnight, while still preserving the run for westward-timezone users
 * (e.g. an SF user at Sunday 23:00 PDT whose local "today" is still
 * Sunday — UTC noon falls *after* their local midnight, so the event
 * passes).
 */
export function computeBucketBoundary(nowMs: number, hasHydrated: boolean): number {
  const now = new Date(nowMs);
  if (hasHydrated) {
    return new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0, 0, 0, 0,
    ).getTime();
  }
  const startOfTodayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    0, 0, 0,
  );
  return startOfTodayUtc - 24 * 60 * 60 * 1000;
}

/**
 * Check whether an event passes the time filter.
 *
 * `todayUtc` anchors the user-facing rolling windows ("next N weeks") at true
 * today, while `bucketBoundaryUtc` is the upcoming/past bucket split. See
 * `computeBucketBoundary` for the two-phase derivation that keeps SSR
 * hydration clean while delivering a per-user-timezone split post-mount.
 */
export function passesTimeFilter(
  /** A multi-day event counts until its last day (#2452), so this takes the event, not a date. */
  event: Pick<HarelineEvent, "date" | "endDate">,
  timeFilter: FilterCriteria["timeFilter"],
  todayUtc: number,
  bucketBoundaryUtc: number,
): boolean {
  if (timeFilter === "all") return true;
  const eventDate = new Date(event.date).getTime();
  const eventEnd = eventEndMs(event);
  if (timeFilter === "upcoming") return eventEnd >= bucketBoundaryUtc;
  if (timeFilter === "past") return eventEnd < bucketBoundaryUtc;

  // Rolling weeks: still running today AND starting by today + N days
  const days = WEEKS_DAYS[timeFilter];
  if (days == null) return true;
  const ceiling = todayUtc + days * 24 * 60 * 60 * 1000;
  return eventEnd >= todayUtc && eventDate <= ceiling;
}

/** Whether an event is within the Near me distance. True until there is a position. */
export function isWithinDistance(
  event: HarelineEvent,
  { nearMeDistance, userLat, userLng }: Pick<FilterCriteria, "nearMeDistance" | "userLat" | "userLng">,
): boolean {
  if (nearMeDistance == null || userLat == null || userLng == null) return true;
  const coords = getEventCoords(event.latitude ?? null, event.longitude ?? null, event.kennel?.region ?? "");
  if (!coords) return false; // no coords + no region centroid — exclude
  return haversineDistance(userLat, userLng, coords.lat, coords.lng) <= nearMeDistance;
}

/** Check whether a single event passes all active filters. */
function passesAllFilters(event: HarelineEvent, f: FilterCriteria): boolean {
  if (!passesTimeFilter(event, f.timeFilter, f.todayUtc, f.bucketBoundaryUtc)) return false;
  if (f.scope === "my" && !f.subscribedKennelIds.includes(event.kennelId)) return false;
  if (f.selectedRegions.length > 0 && !f.expandedRegions.has(event.kennel?.region ?? "")) return false;
  if (f.selectedKennels.length > 0 && !f.selectedKennels.includes(event.kennel?.id ?? "")) return false;
  if (f.selectedDays.length > 0 && !f.selectedDays.includes(getDayOfWeek(event.date))) return false;
  if (f.searchText && !matchesSearchText(event, f.searchText)) return false;
  return isWithinDistance(event, f);
}

/** An area picked on the map with "Search this area". */
type MapBounds = { south: number; north: number; west: number; east: number };

/** Whether a run that passed the other filters shows on the list and map. */
export function passesListFilters(
  event: HarelineEvent,
  timeFilter: TimeFilter,
  { todayUtc, bucketBoundaryUtc }: Pick<FilterCriteria, "todayUtc" | "bucketBoundaryUtc">,
  mapBounds: MapBounds | null,
): boolean {
  if (!passesTimeFilter(event, timeFilter, todayUtc, bucketBoundaryUtc)) return false;
  // Map bounds filter — only when active (map view with "Search this area")
  if (mapBounds) {
    const coords = getEventCoords(event.latitude ?? null, event.longitude ?? null, event.kennel?.region ?? "");
    if (!coords) return false;
    if (coords.lat < mapBounds.south || coords.lat > mapBounds.north) return false;
    if (coords.lng < mapBounds.west || coords.lng > mapBounds.east) return false;
  }
  return true;
}

/**
 * Drop series children whose parent is also present in the buffer — they render
 * inside the parent's expanded timeline, not as standalone top-level cards.
 * Mirrors the server's per-page dedup, but applied over the cumulative
 * (multi-page) past buffer so a parent + child that land on DIFFERENT cursor
 * pages don't surface the child twice (Codex review). A child whose parent is
 * NOT loaded stays top-level. Fast-path returns the input untouched when no
 * children are present — the common case for the unfiltered global view, where
 * the server excludes children at the query level entirely.
 */
function dropLoadedSeriesChildren(events: HarelineEvent[]): HarelineEvent[] {
  if (!events.some((e) => e.parentEventId)) return events;
  const ids = new Set(events.map((e) => e.id));
  return events.filter((e) => !e.parentEventId || !ids.has(e.parentEventId));
}

/** Sort events by date (direction depends on timeFilter) then by startTime. */
function sortEvents(events: HarelineEvent[], timeFilter: TimeFilter): HarelineEvent[] {
  const descending = timeFilter === "past";
  const sorted = [...events];
  sorted.sort((a, b) => {
    const dateA = new Date(a.date).getTime();
    const dateB = new Date(b.date).getTime();
    const dateDiff = descending ? dateB - dateA : dateA - dateB;
    if (dateDiff !== 0) return dateDiff;
    if (!a.startTime && !b.startTime) return 0;
    if (!a.startTime) return 1;
    if (!b.startTime) return -1;
    return a.startTime.localeCompare(b.startTime);
  });
  return sorted;
}

const PAGE_SIZE = 25;

function getDefaultTimeFilter(v: ViewMode): TimeFilter {
  return v === "map" ? "4w" : "upcoming";
}

type ViewMode = "list" | "calendar" | "map";

export function HarelineView({
  events,
  initialTimeMode = "upcoming",
  initialScope = {},
  initialHasMore = false,
  kennels = [],
  serverNowMs,
  subscribedKennelIds,
  isAuthenticated,
  attendanceMap = {},
  weatherMap = {},
}: HarelineViewProps) {
  const searchParams = useSearchParams();
  const hasSubscriptions = subscribedKennelIds.length > 0;

  // The upcoming list, for every region. Null until it is fetched, which happens when
  // the visitor leaves a past list the server sent. Past lists: `usePastEvents`.
  const [upcomingEvents, setUpcomingEvents] = useState<HarelineEvent[] | null>(
    initialTimeMode === "upcoming" ? events : null,
  );
  const [upcomingError, setUpcomingError] = useState<string | null>(null);
  // A ref, not state: see the fetch effect.
  const upcomingInFlight = useRef(false);

  // Live clock for bucket boundaries. Seeded with the server's render-time
  // `Date.now()` so the first client render matches SSR (no hydration
  // mismatch), then advanced to the real client clock on mount and rolled
  // forward at each UTC midnight so long-lived tabs don't freeze their
  // upcoming/past split to yesterday.
  const [nowMs, setNowMs] = useState<number>(serverNowMs ?? Date.now());
  // Gates the local-timezone bucket boundary in `computeBucketBoundary`.
  // SSR (Node, UTC) and the first client render both compute the boundary
  // with `hasHydrated=false` so they produce identical HTML; the post-mount
  // effect flips this to `true` so the boundary narrows to the viewer's
  // actual local midnight. Without this the SSR-rendered list and the
  // hydrated list would differ for any non-UTC viewer (yesterday-UTC-noon
  // events would hydrate-mismatch in EDT users).
  const [hasHydrated, setHasHydrated] = useState(false);
  useEffect(() => {
    // Helper: which UTC day does this instant belong to? Used to detect
    // crossings of 00:00 UTC between server render and client hydration,
    // and between scheduled midnight ticks.
    const utcDay = (ms: number) => Math.floor(ms / 86400000);

    // Mark hydration complete so subsequent renders use the local-TZ
    // bucket boundary. Triggers a one-tick re-render of the filtered
    // list — yesterday-UTC events drop out of "upcoming" for viewers
    // whose local clock is past their own midnight.
    setHasHydrated(true);

    // Transition from SSR seed to client clock once (post-hydration).
    // If hydration straddled 00:00 UTC the cached event lists were
    // fetched under the *old* day's boundary — an event that just rolled
    // from upcoming into past (or vice versa) is in the wrong bucket.
    // Drop the upcoming list so the fetch effect re-pulls it against the
    // fresh boundary. Past lists are keyed by UTC day and reload by themselves.
    const clientNow = Date.now();
    setNowMs(clientNow);
    if (serverNowMs !== undefined && utcDay(serverNowMs) !== utcDay(clientNow)) {
      setUpcomingEvents(null);
    }

    // Schedule a chained timeout to fire at the *next* boundary that
    // affects bucket state — whichever of the viewer's local midnight or
    // UTC midnight comes first. Local-midnight ticks just refresh `nowMs`
    // so `bucketBoundaryUtc` advances; UTC-midnight ticks additionally
    // invalidate the upcoming list because the server's per-day
    // cache key (YYYY-MM-DD UTC) rotates and the cached payload is now
    // stale. See `computeNextRefreshMs`. Chained timeouts (not
    // setInterval) keep ticks aligned to the boundary even if the tab
    // is backgrounded.
    let timer: ReturnType<typeof setTimeout> | null = null;
    function scheduleNext() {
      const now = Date.now();
      const { nextMs, isUtcRollover } = computeNextRefreshMs(now);
      timer = setTimeout(() => {
        setNowMs(Date.now());
        if (isUtcRollover) {
          setUpcomingEvents(null);
        }
        scheduleNext();
      }, Math.max(1000, nextMs - now));
    }
    scheduleNext();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [serverNowMs]);

  // Default scope depends on auth state
  const defaultScope = isAuthenticated && hasSubscriptions ? "my" : "all";

  // Initialize state from URL search params
  const rawView = searchParams.get("view");
  const initialView: ViewMode =
    rawView === "list" || rawView === "calendar" || rawView === "map" ? rawView : "list";
  const [view, setViewState] = useState<ViewMode>(initialView);
  const isCalendar = view === "calendar";

  const [density, setDensityState] = useState<"medium" | "compact">(
    (searchParams.get("density") as "medium" | "compact") || "medium",
  );

  const rawTime = searchParams.get("time");
  const [selectedTimeFilter, setSelectedTimeFilter] = useState<TimeFilter>(() => {
    if (rawTime && isValidTimeFilter(rawTime)) return rawTime;
    return getDefaultTimeFilter(initialView);
  });
  // The calendar shows past and upcoming runs together, so "past" means nothing
  // there. The choice is kept (state + URL) for when the visitor leaves it.
  const timeFilter: TimeFilter =
    isCalendar && selectedTimeFilter === "past" ? "upcoming" : selectedTimeFilter;

  const [scope, setScopeState] = useState<"my" | "all">(
    computeInitialScope(searchParams.get("scope"), searchParams.get("regions"), defaultScope),
  );
  const [selectedRegions, setSelectedRegionsState] = useState<string[]>(
    parseRegionParam(searchParams.get("regions")),
  );
  const [selectedKennels, setSelectedKennelsState] = useState<string[]>(
    parseList(searchParams.get("kennels")),
  );
  const [selectedDays, setSelectedDaysState] = useState<string[]>(
    parseList(searchParams.get("days")),
  );
  const [searchText, setSearchTextState] = useState<string>(
    searchParams.get("q") ?? "",
  );
  const [nearMeDistance, setNearMeDistanceState] = useState<number | null>(() => {
    const d = searchParams.get("dist");
    const n = d ? Number(d) : null;
    return n != null && !Number.isNaN(n) ? n : null;
  });

  // Asked for by "Near me" (a click, or the saved choice), or when already allowed
  const [geoState, requestLocation] = useGeolocation();

  // Pagination for list view
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Accessible live region for filter result count
  const liveRegionRef = useRef<HTMLDivElement>(null);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Map bounds filter state — only active when map view is shown
  const [mapBounds, setMapBounds] = useState<MapBounds | null>(null);

  // Selected event for detail panel (desktop only)
  const [selectedEvent, setSelectedEvent] = useState<HarelineEvent | null>(null);
  // Per-event cache of heavy detail fields, populated on detail-panel
  // expand via getEventDetail so the initial list payload stays small.
  const [detailCache, setDetailCache] = useState<Record<string, EventDetailFields>>({});

  // Escape key dismisses detail panel
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && selectedEvent) {
        setSelectedEvent(null);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [selectedEvent]);

  // When an event is selected, fetch its heavy detail fields (once). The
  // panel renders immediately with slim data; heavy fields fill in when
  // the fetch resolves.
  useEffect(() => {
    if (!selectedEvent) return;
    if (detailCache[selectedEvent.id]) return;
    let cancelled = false;
    getEventDetail(selectedEvent.id)
      .then((detail) => {
        if (cancelled || !detail) return;
        setDetailCache((prev) => ({ ...prev, [selectedEvent.id]: detail }));
      })
      .catch(() => {
        // Swallow — detail panel continues to render from slim fields.
      });
    return () => {
      cancelled = true;
    };
  }, [selectedEvent, detailCache]);

  // Selected event enriched with its cached heavy fields (if loaded).
  const enrichedSelectedEvent = useMemo(() => {
    if (!selectedEvent) return null;
    const detail = detailCache[selectedEvent.id];
    return detail ? { ...selectedEvent, ...detail } : selectedEvent;
  }, [selectedEvent, detailCache]);

  // Clear near-me filter when geolocation permission is denied
  useEffect(() => {
    if (geoState.status === "denied" && nearMeDistance != null) {
      setNearMeDistanceState(null);
    }
  }, [geoState.status, nearMeDistance]);

  // Sync state to URL via replaceState (no re-render, no history entry)
  const syncUrl = useCallback(
    (overrides: Record<string, string | string[]>) => {
      const params = new URLSearchParams();
      const currentView = (overrides.view as ViewMode) ?? view;

      const state: Record<string, string | string[]> = {
        time: selectedTimeFilter,
        view,
        density,
        scope,
        regions: selectedRegions,
        kennels: selectedKennels,
        days: selectedDays,
        q: searchText,
        dist: nearMeDistance != null ? String(nearMeDistance) : "",
        ...overrides,
      };

      // When regions are active, the effective default scope is "all" (see computeInitialScope).
      // We must persist an explicit scope=my to the URL so a page refresh doesn't
      // re-promote it back to "all".
      const effectiveRegions = state.regions as string[];
      const effectiveDefaultScope = effectiveRegions.length > 0 ? "all" : defaultScope;

      for (const [key, val] of Object.entries(state)) {
        const str = Array.isArray(val) ? val.join("|") : val;
        // Only add non-default values to keep URL clean
        const isDefault =
          (key === "time" && str === getDefaultTimeFilter(currentView)) ||
          (key === "view" && str === "list") ||
          (key === "density" && str === "medium") ||
          (key === "scope" && str === effectiveDefaultScope) ||
          str === "";
        if (!isDefault) {
          params.set(key, str);
        }
      }

      const qs = params.toString();
      const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      window.history.replaceState(window.history.state, "", newUrl);
    },
    [selectedTimeFilter, view, density, scope, selectedRegions, selectedKennels, selectedDays, searchText, nearMeDistance, defaultScope],
  );

  // Wrapper setters that sync to URL
  function setView(v: ViewMode) {
    setViewState(v);
    // Clear map bounds filter when switching away from map
    if (v !== "map") setMapBounds(null);
    // When switching to map and current filter is "upcoming", auto-narrow to "4w"
    if (v === "map" && selectedTimeFilter === "upcoming") {
      setSelectedTimeFilter("4w");
      syncUrl({ view: v, time: "4w" });
    } else {
      syncUrl({ view: v });
    }
  }
  function setDensity(v: "medium" | "compact") {
    setDensityState(v);
    syncUrl({ density: v });
  }
  function resetListState() {
    setSelectedEvent(null);
    setVisibleCount(PAGE_SIZE);
  }
  function setTimeFilter(v: TimeFilter) {
    setSelectedTimeFilter(v);
    resetListState();
    // Switching between upcoming and past mode crosses the lazy-fetch
    // boundary — the new tab's data may not be cached yet. A selection
    // made against the old dataset can't meaningfully carry over: if we
    // don't drop it here, the detail panel and map marker highlight
    // continue pointing at an event that isn't in the new currentEvents,
    // and focus/keyboard state can interact with the wrong row once the
    // lazy fetch resolves.
    if ((v === "past") !== (timeFilter === "past")) {
      setSelectedEvent(null);
    }
    // Clear prior error when re-entering a tab so the fetch effect can
    // retry. No-op when already clear.
    if (v === "past" && past.failed) past.retry();
    if (v !== "past" && upcomingError) setUpcomingError(null);
    syncUrl({ time: v });
  }

  const isPast = timeFilter === "past";

  // The server loads past events for the selected regions, kennels and the area
  // around the visitor, because each page is capped. The other filters (days,
  // search, the exact distance) and all upcoming filtering run over the loaded
  // list here.
  const pastScope = useMemo(
    () => buildHarelineScope({
      show: scope,
      subscribedKennelIds,
      regions: selectedRegions,
      kennelIds: selectedKennels,
      nearMe: nearMeDistance != null && geoState.status === "granted"
        ? { lat: geoState.lat, lng: geoState.lng, distanceKm: nearMeDistance }
        : null,
    }),
    [scope, subscribedKennelIds, selectedRegions, selectedKennels, nearMeDistance, geoState],
  );
  const past = usePastEvents({
    // Not held back while the browser looks up the position: that can wait on a
    // permission prompt for as long as the visitor leaves it open.
    enabled: isPast,
    scope: pastScope,
    nowMs,
    initial: initialTimeMode === "past" ? { events, hasMore: initialHasMore, scope: initialScope } : null,
  });
  const { loadedEvents: loadedPastEvents } = past; // stable, unlike `past`

  // The current time mode's list, null until it loads, and whether that failed.
  const currentBuffer = isPast ? past.events : upcomingEvents;
  const bufferFailed = isPast ? past.failed : upcomingError !== null;

  // Fetch the upcoming list when it is first needed, then keep it. On error we
  // surface an inline message and stop until the visitor retries.
  //
  // The in-flight mark is a ref: as state it would be a dependency here, and
  // setting it would re-run this effect. No cleanup on purpose: a late answer
  // still fills the cache.
  useEffect(() => {
    if (isPast || upcomingEvents !== null || upcomingError || upcomingInFlight.current) return;

    upcomingInFlight.current = true;
    loadEventsForTimeMode("upcoming")
      .then(({ events: fetched }) => {
        upcomingInFlight.current = false;
        setUpcomingEvents(fetched);
      })
      .catch((err: unknown) => {
        upcomingInFlight.current = false;
        setUpcomingError(err instanceof Error ? err.message : "Failed to load events");
      });
  }, [isPast, upcomingEvents, upcomingError]);

  function loadOlderPastEvents() {
    // Make room first, so the new rows show as soon as they arrive.
    setVisibleCount((c) => c + PAGE_SIZE);
    void past.loadOlder(); // handles its own errors
  }

  // Loaded list for the current time mode. Returns an empty array
  // when the cache for the current mode hasn't resolved — DO NOT fall
  // back to the opposite mode's cache. Doing so makes downstream
  // derivations (region/kennel filter options, `scope=my` filtering,
  // empty-state UI) reference events from the wrong bucket and can
  // produce false empty states or hide subscribed events during the
  // brief window before the lazy fetch resolves.
  //
  // Dedupes series children whose parent is anywhere in the cumulative buffer
  // (handles cross-page splits from cursor pagination). The raw past
  // buffer is left intact for cursor derivation; only this display-facing
  // view is deduped.
  const listEvents = useMemo(() => dropLoadedSeriesChildren(currentBuffer ?? []), [currentBuffer]);

  // Active events for the current view. The calendar loads the months on
  // screen, whole, on top of the upcoming list. Its filter options come from
  // the same events, so a state or country filter expands to metros that only
  // have past runs.
  const [visibleMonths, setVisibleMonths] = useState<string[]>([]);
  const calendarMonths = useCalendarMonths({
    enabled: isCalendar, visibleMonths, nowMs,
  });
  const hasKennelFilter = selectedKennels.length > 0;
  const currentEvents = useMemo((): HarelineEvent[] => {
    if (!isCalendar) return listEvents;
    const merged = mergeEventsById(listEvents, calendarMonths.events);
    // Series children are listed on their own only under a kennel filter.
    return hasKennelFilter ? merged : merged.filter((e) => !e.parentEventId);
  }, [isCalendar, listEvents, calendarMonths.events, hasKennelFilter]);

  // True while the current mode's list is being fetched for the first
  // time (pre-cache). Used to gate loading/error UI + suppress the
  // "0 events" count that would otherwise show before data arrives.
  // Never in the calendar, which reports on its own months instead: it
  // doesn't need this list to show them.
  const currentError = !isCalendar && bufferFailed;
  const currentLoading = !isCalendar && currentBuffer === null && !bufferFailed;

  // Events to feed the hidden-during-load subtree. We never want to hand
  // `[]` to MapView during a tab-switch lazy fetch: even though the
  // wrapper is `hidden`, MapView renders a "No events" placeholder
  // when its events list is empty, which unmounts the internal <Map>
  // and destroys camera / viewport / search-area state —
  // the exact state preservation this loading path is meant to protect.
  // Fall back to whichever side of the cache has already resolved (or
  // the original server payload on first render) so the subtree keeps
  // its mount across an uncached toggle.
  const subtreeEvents = useMemo((): HarelineEvent[] => {
    if (currentEvents.length > 0) return currentEvents;
    return past.events ?? upcomingEvents ?? events;
  }, [currentEvents, past.events, upcomingEvents, events]);

  // Drop a selected event once it's no longer in the active dataset.
  // `setTimeFilter` already clears across past/upcoming swaps, but a
  // direct URL-driven time change or a rogue event-id collision would
  // bypass that; this effect is the belt-and-suspenders guard.
  useEffect(() => {
    if (!selectedEvent) return;
    if (currentLoading || currentError) return; // trust stale selection while the new list is still arriving
    if (!currentEvents.some((e) => e.id === selectedEvent.id)) {
      setSelectedEvent(null);
    }
  }, [selectedEvent, currentEvents, currentLoading, currentError]);
  function setScope(v: "my" | "all") {
    setScopeState(v);
    resetListState();
    syncUrl({ scope: v });
  }
  function setSelectedRegions(v: string[]) {
    setSelectedRegionsState(v);
    setPrefApplied(null);
    resetListState();
    if (v.length > 0 && scope === "my") {
      setScopeState("all");
      syncUrl({ regions: v, scope: "all" });
    } else {
      syncUrl({ regions: v });
    }
  }
  function setSelectedKennels(v: string[]) {
    setSelectedKennelsState(v);
    resetListState();
    syncUrl({ kennels: v });
  }
  function setSelectedDays(v: string[]) {
    setSelectedDaysState(v);
    resetListState();
    syncUrl({ days: v });
  }
  function setNearMeDistance(v: number | null) {
    setNearMeDistanceState(v);
    resetListState();
    syncUrl({ dist: v != null ? String(v) : "" });
  }
  function setSearchText(v: string) {
    setSearchTextState(v);
    resetListState();
    syncUrl({ q: v });
  }

  // Shared filter context (recomputed once per render).
  //
  // `todayUtc` (today noon UTC) anchors the rolling-window filters
  // ("next 2/4/8/12 weeks"), which start at true today.
  //
  // `bucketBoundaryUtc` is the upcoming/past split. Pre-hydration it
  // matches the server's lenient yesterday-00:00-UTC floor (so SSR HTML
  // hydrates without warnings); post-hydration it narrows to the
  // viewer's local midnight today, which correctly drops yesterday-UTC
  // events from "upcoming" once the local clock has moved past midnight.
  // The lenient server floor still surfaces today's runs for westward
  // viewers (e.g. SF at Sunday 23:00 PDT — UTC noon ≥ Sunday 00:00 PDT,
  // so Sunday-noon-UTC events stay upcoming). See `computeBucketBoundary`
  // for the derivation.
  const filterContext = useMemo(() => {
    const now = new Date(nowMs);
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0);
    const bucketBoundaryUtc = computeBucketBoundary(nowMs, hasHydrated);
    const userLat = geoState.status === "granted" ? geoState.lat : null;
    const userLng = geoState.status === "granted" ? geoState.lng : null;
    return { todayUtc, bucketBoundaryUtc, userLat, userLng };
  }, [geoState, nowMs, hasHydrated]);

  // Filter options. A past list holds only what was asked for, so it can't
  // offer anything else: regions and kennels come from the full kennel list
  // instead, and chips from a list loaded without regions, when there is one.
  const regionOptions = useMemo(
    () => [...new Set(isPast ? kennels.map((k) => k.region) : currentEvents.map((e) => e.kennel?.region ?? "").filter(Boolean))],
    [isPast, kennels, currentEvents],
  );
  const chipEvents = useMemo(() => {
    if (!isPast) return currentEvents;
    for (const fallback of chipFallbackScopes(pastScope, subscribedKennelIds)) {
      const loaded = loadedPastEvents(fallback);
      if (loaded) return loaded;
    }
    return currentEvents;
  }, [isPast, currentEvents, loadedPastEvents, pastScope, subscribedKennelIds]);
  const regionsByState = useMemo(() => groupRegionsByState(regionOptions), [regionOptions]);
  // Expand state-level region selections to metro names (stable ref via useMemo)
  const expandedRegions = useMemo(
    () => expandRegionSelections(selectedRegions, regionsByState),
    [selectedRegions, regionsByState],
  );

  // Time-filtered events — applies ONLY the time filter so region chip counts
  // reflect the visible time range (e.g. "next 4 weeks") without being skewed
  // by region/kennel/search selections.
  const timeFilteredEvents = useMemo(() => {
    return chipEvents.filter((event) =>
      passesTimeFilter(event, timeFilter, filterContext.todayUtc, filterContext.bucketBoundaryUtc));
  }, [chipEvents, timeFilter, filterContext.todayUtc, filterContext.bucketBoundaryUtc]);

  // Calendar events — all filters EXCEPT time (calendar has its own month navigation / weeks mode)
  const calendarEvents = useMemo(() => {
    const matching = currentEvents.filter((event) => passesAllFilters(event, {
      timeFilter: "all", scope, subscribedKennelIds,
      selectedRegions, expandedRegions, selectedKennels, selectedDays, searchText,
      todayUtc: filterContext.todayUtc, bucketBoundaryUtc: filterContext.bucketBoundaryUtc,
      nearMeDistance,
      userLat: filterContext.userLat, userLng: filterContext.userLng,
    }));
    // After the filters, so a child stays when its parent was filtered out.
    return dropLoadedSeriesChildren(matching);
  }, [currentEvents, scope, subscribedKennelIds, selectedRegions, expandedRegions, selectedKennels, selectedDays, searchText, nearMeDistance, filterContext]);

  // List/map events — derived from calendarEvents by applying time filter + optional map bounds
  const filteredEvents = useMemo(() => {
    if (isCalendar) return []; // not shown there, and the months make it a long list
    const dates = { todayUtc: filterContext.todayUtc, bucketBoundaryUtc: filterContext.bucketBoundaryUtc };
    return calendarEvents.filter((event) => passesListFilters(event, timeFilter, dates, mapBounds));
  }, [isCalendar, calendarEvents, timeFilter, filterContext.todayUtc, filterContext.bucketBoundaryUtc, mapBounds]);

  const sortedEvents = useMemo(() => {
    return sortEvents(filteredEvents, timeFilter);
  }, [filteredEvents, timeFilter]);

  // The runs loaded first for Near me can all be too far away (see
  // `HarelineArea`). Look further back for the visitor, within a limit, and keep
  // saying "loading" meanwhile. Once there is a nearby run, a list that another
  // filter leaves empty is left to "Load older events".
  const hasNearbyRun = useMemo(() => {
    const { userLat, userLng } = filterContext;
    return currentEvents.some((event) => isWithinDistance(event, { nearMeDistance, userLat, userLng }));
  }, [currentEvents, nearMeDistance, filterContext]);
  const isSearchingNearby = isPast && pastScope.near !== null && !hasNearbyRun && past.canSearchOlder;
  const { loadOlder } = past; // changes when a page or its status does, which re-runs the search
  useEffect(() => {
    if (isSearchingNearby) void loadOlder(); // one at a time, and handles its own errors
  }, [isSearchingNearby, loadOlder]);
  const isListPending = currentLoading || isSearchingNearby;

  // Debounced screen-reader announcement when filtered count changes.
  // Suppressed while the current-mode list is loading/failed so we don't
  // speak "0 upcoming events" before data arrives.
  useEffect(() => {
    if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    if (isCalendar) {
      // The calendar announces its own count.
      if (liveRegionRef.current) liveRegionRef.current.textContent = "";
      return;
    }
    if (isListPending || currentError) return;
    announceTimerRef.current = setTimeout(() => {
      if (liveRegionRef.current) {
        const label = TIME_LABELS[timeFilter];
        liveRegionRef.current.textContent = `${filteredEvents.length} ${label} ${filteredEvents.length === 1 ? "event" : "events"}`;
      }
    }, 500);
    return () => {
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    };
  }, [filteredEvents.length, timeFilter, isCalendar, isListPending, currentError]);

  // Paginated events for list view
  const visibleEvents = useMemo(() => {
    return sortedEvents.slice(0, visibleCount);
  }, [sortedEvents, visibleCount]);

  const dateGroups = useMemo(() => {
    return groupEventsByDate(visibleEvents);
  }, [visibleEvents]);

  // `revealMore`: loaded+filtered events not yet sliced into view (client-side
  // reveal). `canLoadOlderPast`: the server may hold still-older past events
  // beyond the loaded buffer (server-side back-pagination). The "Show more"
  // button does the first while it can, then transparently switches to the
  // "Load older events" control so users can page indefinitely back through
  // the archive.
  const revealMore = visibleCount < sortedEvents.length;
  const canLoadOlderPast = isPast && past.hasMore;
  const remaining = sortedEvents.length - visibleCount;

  function clearAllFilters() {
    setSelectedRegionsState([]);
    setSelectedKennelsState([]);
    setSelectedDaysState([]);
    setNearMeDistanceState(null);
    setSearchTextState("");
    setMapBounds(null);
    resetListState();
    syncUrl({ regions: [], kennels: [], days: [], dist: "", q: "" });
  }

  // Handle region filter from map cluster click — does NOT clear prefApplied
  // (only user-initiated filter changes should clear the return-visitor state)
  const handleRegionFilter = useCallback(
    (region: string) => {
      setSelectedRegionsState([region]);
      resetListState();
      if (scope === "my") {
        setScopeState("all");
        syncUrl({ regions: [region], scope: "all" });
      } else {
        syncUrl({ regions: [region] });
      }
    },
    [syncUrl, scope],
  );

  // Track when a stored preference was auto-applied (for return-visitor banner)
  const [prefApplied, setPrefApplied] = useState<{ region?: string } | null>(null);

  // On mount: apply stored location preference if no URL filters are present
  // Also handle backwards compat for ?country= URL param
  const locationPrefApplied = useRef(false);
  useEffect(() => {
    if (locationPrefApplied.current) return;
    locationPrefApplied.current = true;

    // Backwards compat: convert ?country=UK to region selection
    const countryParam = searchParams.get("country");
    if (countryParam) {
      const countryName = resolveCountryName(countryParam);
      if (countryName) {
        setSelectedRegions([`country:${countryName}`]);
        return;
      }
    }

    const pref = getLocationPref();
    const result = resolveLocationDefault(searchParams, pref);
    if (!result) return;

    if (result.regions) {
      setSelectedRegions(result.regions);
      setPrefApplied({ region: result.regions[0] });
    } else if (result.nearMeDistance) {
      setNearMeDistance(result.nearMeDistance);
      requestLocation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A past link with a distance, or a reload of one, starts without a position.
  // Look it up only if that shows no prompt; otherwise the "Near me" button asks.
  useEffect(() => {
    if (initialTimeMode !== "past" || nearMeDistance == null) return;
    void isLocationAllowed().then((allowed) => {
      if (allowed) requestLocation();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on arrival only
  }, []);

  // Determine if URL has any filter params (for LocationPrompt)
  const hasUrlFilters = useMemo(() => {
    return FILTER_PARAMS.some((p) => searchParams.has(p));
  }, [searchParams]);

  // Region names for the LocationPrompt picker
  const uniqueRegionNames = useMemo(
    () => [...regionOptions].sort((a, b) => a.localeCompare(b)),
    [regionOptions],
  );

  // Derive kennel options for FilterBar (filtered by selected regions)
  const kennelOptions = useMemo(() => {
    const inRegion = (k: HarelineKennel) => selectedRegions.length === 0 || expandedRegions.has(k.region);
    if (isPast) {
      return kennels.filter((k) => inRegion(k) && (scope === "all" || subscribedKennelIds.includes(k.id)));
    }
    const byId = new Map<string, HarelineKennel>();
    for (const { kennel } of currentEvents) {
      if (kennel && !byId.has(kennel.id)) {
        byId.set(kennel.id, { id: kennel.id, shortName: kennel.shortName, fullName: kennel.fullName, region: kennel.region });
      }
    }
    return [...byId.values()].filter(inRegion).sort((a, b) => a.shortName.localeCompare(b.shortName));
  }, [isPast, kennels, currentEvents, selectedRegions, expandedRegions, scope, subscribedKennelIds]);

  // Build items array for FilterBar (derives available filter options)
  const filterBarItems = useMemo(
    () => regionOptions.map((region) => ({ id: region, region })),
    [regionOptions],
  );

  // Persist location preference when user manually changes Near Me or region filters
  const handleSetNearMeFromPrompt = useCallback(
    (distance: number) => {
      setNearMeDistance(distance);
      requestLocation();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncUrl],
  );

  const handleSetRegionFromPrompt = useCallback(
    (region: string) => {
      setSelectedRegions([region]);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncUrl],
  );

  // Dynamic page title based on selected regions
  useEffect(() => {
    if (selectedRegions.length === 1) {
      document.title = `${regionAbbrev(selectedRegions[0])} Runs | HashTracks`;
    } else {
      document.title = "Hareline | HashTracks";
    }
  }, [selectedRegions]);

  const detailPanel = enrichedSelectedEvent ? (
    <div className="hidden lg:block">
      <div className="sticky top-8 max-h-[calc(100vh-4rem)]">
        <EventDetailPanel
          event={enrichedSelectedEvent}
          attendance={attendanceMap[enrichedSelectedEvent.id] ?? null}
          isAuthenticated={isAuthenticated}
          onDismiss={() => setSelectedEvent(null)}
        />
      </div>
    </div>
  ) : null;

  const emptyContext = ((): "near_me" | "region" | "kennel" | "search" | "my_kennels" | "general" => {
    if (nearMeDistance != null && geoState.status === "granted") return "near_me";
    if (selectedRegions.length > 0) return "region";
    if (selectedKennels.length > 0) return "kennel";
    if (searchText) return "search";
    if (scope === "my") return "my_kennels";
    return "general";
  })();

  // Not rendered behind the loading message, because it reports itself to analytics.
  const emptyState = isListPending || currentError ? null : (
    <EmptyState
      context={emptyContext}
      regionName={selectedRegions.length === 1 ? selectedRegions[0] : undefined}
      query={searchText || undefined}
      // Without any kennels, "My Kennels" can't match older events either.
      hasOlderEvents={canLoadOlderPast && !(scope === "my" && subscribedKennelIds.length === 0)}
      onClearFilters={clearAllFilters}
      onSwitchToAll={scope === "my" ? () => { setScope("all"); } : undefined}
    />
  );

  // Standalone "load older" control. Shown at the end of a non-empty list, under
  // a map with no matches, and inside the empty state — so a past filter with zero matches in the
  // loaded range can still page deeper into the archive instead of dead-ending
  // on EmptyState while older matching events exist (Codex review).
  const loadOlderControl = (
    <div className="flex flex-col items-center gap-2 py-4">
      <Button
        variant="outline"
        size="sm"
        onClick={loadOlderPastEvents}
        disabled={past.olderStatus === "loading"}
      >
        {past.olderStatus === "loading" ? "Loading older events…" : "Load older events"}
      </Button>
      {past.olderStatus === "failed" && (
        <p className="text-xs text-destructive" role="alert">
          Older events failed to load. Tap again to retry.
        </p>
      )}
    </div>
  );

  // List footer: client-side "Show more" while loaded rows remain to reveal,
  // then the server-side "Load older events" control once the buffer is
  // exhausted. Computed with if/else rather than a nested ternary (S3358).
  let listFooter: ReactNode = null;
  if (revealMore) {
    listFooter = (
      <div className="flex justify-center py-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
        >
          Show {Math.min(PAGE_SIZE, remaining)} more ({remaining} remaining)
        </Button>
      </div>
    );
  } else if (canLoadOlderPast) {
    // Loaded buffer exhausted for the current filters — fetch the next page of
    // older past events from the server.
    listFooter = loadOlderControl;
  }

  const listContent = (
    <>
      {sortedEvents.length === 0 ? (
        <>
          {emptyState}
          {canLoadOlderPast && loadOlderControl}
        </>
      ) : (
        <div>
          {dateGroups.map((group) => (
            <div key={group.dateKey}>
              <div className="sticky top-0 z-10 border-b bg-background/95 px-1 py-1.5 backdrop-blur-sm">
                <h3 className="text-sm font-semibold">{group.dateLabel}</h3>
              </div>
              <div className={`${density === "compact" ? "space-y-1" : "space-y-2"} py-2`}>
                {group.events.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    density={density}
                    onSelect={setSelectedEvent}
                    isSelected={selectedEvent?.id === event.id}
                    attendance={attendanceMap[event.id] ?? null}
                    hideDate
                    weather={weatherMap[event.id] ?? null}
                  />
                ))}
              </div>
            </div>
          ))}
          {listFooter}
        </div>
      )}
    </>
  );

  const timeLabel = TIME_LABELS[timeFilter];

  return (
    <div className="mt-3 space-y-4">
      {/* Location prompt for first-time / return visitors */}
      <LocationPrompt
        hasUrlFilters={hasUrlFilters}
        onSetNearMe={handleSetNearMeFromPrompt}
        onSetRegion={handleSetRegionFromPrompt}
        regionNames={uniqueRegionNames}
        page="hareline"
        prefApplied={!!prefApplied}
        appliedRegionName={prefApplied?.region}
        onClearRegion={() => {
          setSelectedRegions([]);
          clearLocationPref();
          setPrefApplied(null);
          syncUrl({ regions: [] });
        }}
      />

      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: time range select */}
        <div className="flex items-center gap-2">
          <Select value={timeFilter} onValueChange={(v) => setTimeFilter(v as TimeFilter)}>
            <SelectTrigger size="sm" aria-label="Time range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Upcoming</SelectLabel>
                <SelectItem value="2w">Next 2 weeks</SelectItem>
                <SelectItem value="4w">Next 4 weeks</SelectItem>
                <SelectItem value="8w">Next 8 weeks</SelectItem>
                <SelectItem value="12w">Next 12 weeks</SelectItem>
                {!isCalendar && <SelectItem value="upcoming">All upcoming</SelectItem>}
              </SelectGroup>
              <SelectSeparator />
              <SelectGroup>
                {isCalendar ? (
                  <SelectItem value="upcoming">All dates</SelectItem>
                ) : (
                  <SelectItem value="past">Past events</SelectItem>
                )}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        {/* Right: view toggle + optional density */}
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">View:</span>
          <ToggleGroup
            type="single"
            value={view}
            onValueChange={(v) => v && setView(v as ViewMode)}
            variant="outline"
            size="sm"
            aria-label="View mode"
          >
            <ToggleGroupItem value="list">List</ToggleGroupItem>
            <ToggleGroupItem value="calendar">Calendar</ToggleGroupItem>
            <ToggleGroupItem value="map">Map</ToggleGroupItem>
          </ToggleGroup>

          {view === "list" && (
            <>
            <Separator orientation="vertical" className="mx-1 h-6" />
            <ToggleGroup
              type="single"
              value={density}
              onValueChange={(v) => v && setDensity(v as "medium" | "compact")}
              variant="outline"
              size="sm"
              aria-label="Display density"
            >
              <ToggleGroupItem value="medium">Medium</ToggleGroupItem>
              <ToggleGroupItem value="compact">Compact</ToggleGroupItem>
            </ToggleGroup>
            </>
          )}
        </div>
      </div>

      <Separator className="my-1" />

      {/*
       * While the current-mode list is still being fetched (or just
       * errored), hide the event-derived UI. It computes from
       * `currentEvents`, which is an empty array until the server action
       * resolves; showing it would flash zero counts and empty filter
       * option lists. The loading / error banner stands in until data
       * arrives.
       *
       * The filter controls stay up for past events: the region and kennel
       * options don't depend on the list being loaded, and changing a region reloads it,
       * so hiding them would pull the menu away mid-selection.
       *
       * We use `hidden` instead of conditional-unmount so that internal
       * state in children (MapView's camera / bounds, FilterBar dropdown
       * state) survives a load. Unmounting reset all of that.
       */}
      <div hidden={!isPast && (currentLoading || currentError)} className="space-y-4">
      {/* Region quick-chips */}
      <RegionQuickChips
        events={timeFilteredEvents}
        selectedRegions={selectedRegions}
        onRegionsChange={setSelectedRegions}
      />

      {/* Scope toggle (My Kennels / All) */}
      {isAuthenticated && hasSubscriptions && (
        <fieldset className="flex rounded-md border w-fit" aria-label="Kennel scope">
          <button
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              scope === "my"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            } rounded-l-md`}
            onClick={() => setScope("my")}
            aria-pressed={scope === "my"}
          >
            My Kennels
          </button>
          <button
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              scope === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            } rounded-r-md`}
            onClick={() => setScope("all")}
            aria-pressed={scope === "all"}
          >
            All Kennels
          </button>
        </fieldset>
      )}

      {/* Unified filter bar */}
      <FilterBar
        items={filterBarItems}
        search={searchText}
        onSearchChange={setSearchText}
        selectedRegions={selectedRegions}
        onRegionsChange={setSelectedRegions}
        selectedDays={selectedDays}
        onDaysChange={setSelectedDays}
        nearMeDistance={nearMeDistance}
        onNearMeDistanceChange={setNearMeDistance}
        geoState={geoState}
        onRequestLocation={requestLocation}
        selectedKennels={selectedKennels}
        onKennelsChange={setSelectedKennels}
        kennelOptions={kennelOptions}
        onClearAll={clearAllFilters}
        searchPlaceholder="Search events..."
      />

      </div>

      {/* Loading / error state for async tab fetches — rendered outside
       * the event-derived blocks so it's visible while the current-mode
       * list is unresolved. */}
      {isListPending && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {timeFilter === "past" ? "Loading past events…" : "Loading upcoming events…"}
        </p>
      )}
      {currentError && (
        <p className="text-sm text-destructive" role="alert">
          {timeFilter === "past"
            ? "Past events failed to load."
            : "Upcoming events failed to load."}{" "}
          <button
            type="button"
            onClick={() => {
              // Clearing the error lets the fetch effect fire again.
              if (isPast) past.retry();
              else setUpcomingError(null);
            }}
            className="underline hover:no-underline font-medium"
          >
            Retry
          </button>
        </p>
      )}

      <div hidden={isListPending || currentError} className="space-y-4">
      {/* Dynamic scoping header when a single region is selected */}
      {selectedRegions.length === 1 && (
        <h2 className="text-lg font-semibold">Runs in {selectedRegions[0]}</h2>
      )}

      {/* Results count (hidden for calendar — it shows its own count) */}
      {(view === "list" || view === "map") && (
        <p className="text-sm text-muted-foreground" aria-hidden="true">
          {view === "list" && revealMore
            ? `Showing ${visibleCount} of ${sortedEvents.length} `
            : `${filteredEvents.length} `}
          {timeLabel} {filteredEvents.length === 1 ? "event" : "events"}
          {scope === "my" ? " from your kennels" : ""}
          {nearMeDistance != null && geoState.status === "granted" ? ` within ${nearMeDistance} km` : ""}
          {mapBounds ? " in this area" : ""}
          {view === "map" && timeFilter === "4w" && !mapBounds && (
            <span className="ml-2 text-xs text-muted-foreground/70">Map shows next 4 weeks</span>
          )}
          {mapBounds && (
            <button
              onClick={() => setMapBounds(null)}
              className="ml-2 inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-accent transition-colors"
            >
              <X className="h-3 w-3" />
              Clear area filter
            </button>
          )}
        </p>
      )}

      {/* Cross-link to kennel directory when a single region is selected */}
      {selectedRegions.length === 1 && (
        <Link
          href={`/kennels?regions=${encodeURIComponent(selectedRegions[0])}`}
          className="text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          {`View ${selectedRegions[0]} kennels →`}
        </Link>
      )}

      {/* Screen-reader live region for filter count (debounced) */}
      <div ref={liveRegionRef} className="sr-only" aria-live="polite" aria-atomic="true" />

      {/* Content: master-detail on desktop (panel appears on selection), single column on mobile */}
      {view === "list" ? (
        <div className={selectedEvent ? "lg:grid lg:grid-cols-[1fr_380px] lg:gap-6" : ""}>
          {/* Left: event list */}
          <div className="min-w-0">{listContent}</div>
          {detailPanel}
        </div>
      ) : view === "calendar" ? (
        <CalendarView
          events={calendarEvents}
          timeFilter={timeFilter}
          onVisibleMonthsChange={setVisibleMonths}
          monthStatus={calendarMonths.monthStatus}
          onRetry={calendarMonths.retry}
        />
      ) : (
        <div className={selectedEvent ? "lg:grid lg:grid-cols-[1fr_380px] lg:gap-6" : ""}>
          {/* Left: map */}
          <div className="min-w-0">
            {/* `subtreeEvents` keeps the map mounted through a lazy load (see above). */}
            <MapView
              events={isListPending || currentError ? subtreeEvents : sortedEvents}
              selectedEventId={selectedEvent?.id}
              onSelectEvent={setSelectedEvent}
              onRegionFilter={handleRegionFilter}
              onBoundsFilter={setMapBounds}
            />
            {sortedEvents.length === 0 && canLoadOlderPast && loadOlderControl}
          </div>
          {detailPanel}
        </div>
      )}
      </div>
    </div>
  );
}
