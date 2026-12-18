import type { HarelineEvent } from "./EventCard";
import {
  computeBucketBoundary,
  computeNextRefreshMs,
  isWithinDistance,
  passesListFilters,
  passesTimeFilter,
} from "./HarelineView";

// Pin process timezone for deterministic local-midnight math. The bucket
// boundary depends on the runtime's local TZ post-hydration, so without
// this the tests would behave differently on developer laptops in PT vs
// CI runners in UTC.
process.env.TZ = "America/New_York";

describe("computeBucketBoundary", () => {
  test("post-hydration: returns user-local midnight today as UTC ms", () => {
    // Apr 26 19:00 EDT == Apr 26 23:00 UTC. Local midnight today in EDT
    // is Apr 26 00:00 EDT == Apr 26 04:00 UTC.
    const nowMs = new Date("2026-04-26T23:00:00.000Z").getTime();
    expect(computeBucketBoundary(nowMs, true)).toBe(
      new Date("2026-04-26T04:00:00.000Z").getTime(),
    );
  });

  test("pre-hydration: returns yesterday-UTC midnight (matches server floor)", () => {
    const nowMs = new Date("2026-04-26T23:00:00.000Z").getTime();
    expect(computeBucketBoundary(nowMs, false)).toBe(
      new Date("2026-04-25T00:00:00.000Z").getTime(),
    );
  });

  test("DST spring-forward day: local midnight resolves to the post-DST UTC offset", () => {
    // 2026-03-08 is the US DST transition day. Local midnight Mar 8 still
    // exists unambiguously (the gap is at 02:00 → 03:00, not at midnight).
    // Mar 8 00:00 EST == Mar 8 05:00 UTC.
    const nowMs = new Date("2026-03-08T15:00:00.000Z").getTime();
    expect(computeBucketBoundary(nowMs, true)).toBe(
      new Date("2026-03-08T05:00:00.000Z").getTime(),
    );
  });
});

/** An event on `date`, ending on `endDate` when it spans several days. */
const on = (date: number, endDate?: number) => ({
  date: new Date(date).toISOString(),
  endDate: endDate === undefined ? null : new Date(endDate).toISOString(),
});

describe("passesTimeFilter — upcoming bucket regression for yesterday-UTC events", () => {
  // Reproduce the bug from the user report: on Apr 26, 2026 (today), an
  // event for Sat Apr 25 (stored at UTC noon) was leaking into "All
  // upcoming" for an EDT viewer. With the local-midnight boundary it
  // should now drop into "past."
  const aprilTwentyFifthNoonUtc = new Date("2026-04-25T12:00:00.000Z").getTime();
  const aprilTwentySixthNoonUtc = new Date("2026-04-26T12:00:00.000Z").getTime();

  test("EDT viewer post-hydration: yesterday-UTC-noon event filtered OUT of upcoming", () => {
    const nowMs = new Date("2026-04-26T23:00:00.000Z").getTime(); // 19:00 EDT
    const bucket = computeBucketBoundary(nowMs, true);
    const today = new Date("2026-04-26T12:00:00.000Z").getTime();
    expect(passesTimeFilter(on(aprilTwentyFifthNoonUtc), "upcoming", today, bucket)).toBe(false);
    expect(passesTimeFilter(on(aprilTwentyFifthNoonUtc), "past", today, bucket)).toBe(true);
  });

  test("EDT viewer post-hydration: today-UTC-noon event stays in upcoming", () => {
    const nowMs = new Date("2026-04-26T23:00:00.000Z").getTime();
    const bucket = computeBucketBoundary(nowMs, true);
    const today = new Date("2026-04-26T12:00:00.000Z").getTime();
    expect(passesTimeFilter(on(aprilTwentySixthNoonUtc), "upcoming", today, bucket)).toBe(true);
  });

  test("EDT viewer pre-hydration: yesterday-UTC-noon event leaks (matches SSR)", () => {
    // Pre-hydration we intentionally use the lenient yesterday-UTC floor
    // so SSR HTML matches server query output. The post-hydration tick
    // narrows it.
    const nowMs = new Date("2026-04-26T23:00:00.000Z").getTime();
    const bucket = computeBucketBoundary(nowMs, false);
    const today = new Date("2026-04-26T12:00:00.000Z").getTime();
    expect(passesTimeFilter(on(aprilTwentyFifthNoonUtc), "upcoming", today, bucket)).toBe(true);
  });

  test("post-hydration: rolling-window filter unaffected — 4w still includes today and forward", () => {
    // Verifies the fix doesn't accidentally narrow the rolling-window
    // anchor. todayUtc stays at today-noon-UTC, and the existing
    // bucketBoundaryUtc parameter is irrelevant for the "4w" branch.
    const nowMs = new Date("2026-04-26T23:00:00.000Z").getTime();
    const today = new Date("2026-04-26T12:00:00.000Z").getTime();
    const bucket = computeBucketBoundary(nowMs, true);
    expect(passesTimeFilter(on(aprilTwentySixthNoonUtc), "4w", today, bucket)).toBe(true);
    expect(passesTimeFilter(on(aprilTwentyFifthNoonUtc), "4w", today, bucket)).toBe(false);
  });
});

describe("computeNextRefreshMs (scheduler tick)", () => {
  test("EDT viewer evening — fires at next local midnight (no UTC rollover)", () => {
    // Apr 26 23:00 EDT == Apr 27 03:00 UTC.
    // Next local midnight: Apr 27 00:00 EDT == Apr 27 04:00:01 UTC. ~1h away.
    // Next UTC midnight: Apr 28 00:00:01 UTC. ~21h away.
    // → Local midnight wins; no cache invalidation.
    const nowMs = new Date("2026-04-27T03:00:00.000Z").getTime();
    const { nextMs, isUtcRollover } = computeNextRefreshMs(nowMs);
    expect(nextMs).toBe(new Date("2026-04-27T04:00:01.000Z").getTime());
    expect(isUtcRollover).toBe(false);
  });

  test("EDT viewer late evening past their local midnight — next tick is UTC midnight", () => {
    // Apr 27 02:00 EDT == Apr 27 06:00 UTC.
    // Next local midnight: Apr 28 00:00 EDT == Apr 28 04:00:01 UTC. ~22h away.
    // Next UTC midnight: Apr 28 00:00:01 UTC. ~18h away.
    // → UTC midnight wins; caches invalidate.
    const nowMs = new Date("2026-04-27T06:00:00.000Z").getTime();
    const { nextMs, isUtcRollover } = computeNextRefreshMs(nowMs);
    expect(nextMs).toBe(new Date("2026-04-28T00:00:01.000Z").getTime());
    expect(isUtcRollover).toBe(true);
  });

  test("scheduler fires no later than 24h out", () => {
    // For any nowMs the next tick must be within 24h + 1s.
    const nowMs = new Date("2026-04-27T03:00:00.000Z").getTime();
    const { nextMs } = computeNextRefreshMs(nowMs);
    expect(nextMs - nowMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 1000);
    expect(nextMs - nowMs).toBeGreaterThan(0);
  });
});

describe("passesTimeFilter — multi-day events bucket on their end day (#2452)", () => {
  // NYCH3 5-Boro Pub Crawl: Fri Jun 26 – Sun Jun 28, viewed on Sat Jun 27.
  const today = Date.UTC(2026, 5, 27, 12, 0, 0);
  const bucket = Date.UTC(2026, 5, 27, 0, 0, 0);
  const start = Date.UTC(2026, 5, 26, 12, 0, 0);
  const end = Date.UTC(2026, 5, 28, 12, 0, 0);

  it("keeps an in-progress weekend in Upcoming and out of Past", () => {
    expect(passesTimeFilter(on(start, end), "upcoming", today, bucket)).toBe(true);
    expect(passesTimeFilter(on(start, end), "past", today, bucket)).toBe(false);
    expect(passesTimeFilter(on(start, end), "2w", today, bucket)).toBe(true);
  });

  it("moves it to Past once its last day is over", () => {
    const monday = Date.UTC(2026, 5, 29, 0, 0, 0);
    expect(passesTimeFilter(on(start, end), "upcoming", monday, monday)).toBe(false);
    expect(passesTimeFilter(on(start, end), "past", monday, monday)).toBe(true);
  });

  it("single-day events keep the old behaviour", () => {
    expect(passesTimeFilter(on(start), "upcoming", today, bucket)).toBe(false);
    expect(passesTimeFilter(on(start), "past", today, bucket)).toBe(true);
  });
});

describe("isWithinDistance", () => {
  const run = (latitude: number | null, longitude: number | null, region: string) =>
    ({ latitude, longitude, kennel: { region } }) as HarelineEvent;
  const burlington = { nearMeDistance: 25, userLat: 44.4759, userLng: -73.2121 };

  test("measures from the run's own pin, not its region", () => {
    expect(isWithinDistance(run(44.49, -73.19, "Chicago, IL"), burlington)).toBe(true);
    expect(isWithinDistance(run(41.88, -87.63, "Vermont"), burlington)).toBe(false);
  });

  test("uses the region's center for a run without a pin", () => {
    const chicago = { nearMeDistance: 25, userLat: 41.8827, userLng: -87.6233 };
    expect(isWithinDistance(run(null, null, "Chicago, IL"), chicago)).toBe(true);
    expect(isWithinDistance(run(null, null, "Chicago, IL"), burlington)).toBe(false);
  });

  test("leaves out a run that can't be placed", () => {
    expect(isWithinDistance(run(null, null, "Atlantis"), burlington)).toBe(false);
  });

  test("lets everything through without a distance or a position", () => {
    const far = run(-31.95, 115.86, "Perth, WA");
    expect(isWithinDistance(far, { ...burlington, nearMeDistance: null })).toBe(true);
    expect(isWithinDistance(far, { nearMeDistance: 25, userLat: null, userLng: null })).toBe(true);
  });
});

describe("passesListFilters — multi-day events on the list and map (#2452)", () => {
  // NYCH3 5-Boro Pub Crawl: Fri Jun 26 – Sun Jun 28, viewed on Sat Jun 27.
  const context = { todayUtc: Date.UTC(2026, 5, 27, 12), bucketBoundaryUtc: Date.UTC(2026, 5, 27) };
  const weekend = {
    date: "2026-06-26T12:00:00.000Z",
    endDate: "2026-06-28T12:00:00.000Z",
    latitude: 40.7128,
    longitude: -74.006,
    kennel: { region: "New York City, NY" },
  } as HarelineEvent;

  it("keeps a weekend that's under way in Upcoming and the rolling windows", () => {
    expect(passesListFilters(weekend, "upcoming", context, null)).toBe(true);
    expect(passesListFilters(weekend, "4w", context, null)).toBe(true);
    expect(passesListFilters(weekend, "past", context, null)).toBe(false);
  });

  it("still applies the map area", () => {
    const manhattan = { south: 40.7, north: 40.8, west: -74.1, east: -73.9 };
    const london = { south: 51.4, north: 51.6, west: -0.3, east: 0.1 };
    expect(passesListFilters(weekend, "upcoming", context, manhattan)).toBe(true);
    expect(passesListFilters(weekend, "upcoming", context, london)).toBe(false);
  });
});
