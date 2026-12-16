import { DISTANCE_OPTIONS, haversineDistance } from "@/lib/geo";
import { approximateArea, areaBounds, buildHarelineScope, computeInitialScope, harelineScopeKey } from "./scope";

describe("computeInitialScope", () => {
  test("explicit scope=my wins even with regions present", () => {
    expect(computeInitialScope("my", "Boston, MA", "all")).toBe("my");
  });

  test("explicit scope=all wins", () => {
    expect(computeInitialScope("all", null, "my")).toBe("all");
  });

  test("regions present with no explicit scope → always returns all", () => {
    expect(computeInitialScope(null, "Boston, MA", "my")).toBe("all");
  });

  test("pipe-separated multi-region with no explicit scope → all", () => {
    expect(computeInitialScope(null, "Boston, MA|NYC", "my")).toBe("all");
  });

  test("no regions and no explicit scope → uses defaultScope (my)", () => {
    expect(computeInitialScope(null, null, "my")).toBe("my");
  });

  test("no regions and no explicit scope → uses defaultScope (all)", () => {
    expect(computeInitialScope(null, null, "all")).toBe("all");
  });

  test("empty string regions → uses defaultScope", () => {
    expect(computeInitialScope(null, "", "my")).toBe("my");
  });

  test("invalid scope param is ignored → falls through to region check", () => {
    // 'mine' is not a valid scope value, so falls through to region check
    expect(computeInitialScope("mine", "Boston, MA", "my")).toBe("all");
  });
});

describe("buildHarelineScope", () => {
  const filters = {
    show: "all" as const,
    subscribedKennelIds: ["k1", "k2"],
    regions: ["Chicago, IL"],
    kennelIds: ["k3"],
    nearMe: null,
  };

  test("passes region and kennel selections through, and leaves subscriptions out of All Kennels", () => {
    expect(buildHarelineScope(filters)).toEqual({ regions: ["Chicago, IL"], kennelIds: ["k3"], myKennelIds: [], near: null });
  });

  test("adds the subscribed kennels under My Kennels", () => {
    expect(buildHarelineScope({ ...filters, show: "my" }).myKennelIds).toEqual(["k1", "k2"]);
  });

  test("rounds the visitor's position, so the exact one stays in the browser", () => {
    const { near } = buildHarelineScope({ ...filters, nearMe: { lat: 41.8827, lng: -87.6233, distanceKm: 50 } });

    expect(near).toEqual({ lat: 42, lng: -87.5, distanceKm: 50 });
  });
});

describe("harelineScopeKey", () => {
  test("ignores selection order and repeats", () => {
    expect(harelineScopeKey({ regions: ["London", "Chicago, IL", "London"] }))
      .toBe(harelineScopeKey({ regions: ["Chicago, IL", "London"], kennelIds: [], myKennelIds: [] }));
  });

  test("tells a kennel filter from My Kennels, and two regions from one name with a comma", () => {
    expect(harelineScopeKey({ kennelIds: ["k1"] })).not.toBe(harelineScopeKey({ myKennelIds: ["k1"] }));
    expect(harelineScopeKey({ regions: ["Chicago", "IL"] })).not.toBe(harelineScopeKey({ regions: ["Chicago,IL"] }));
  });

  test("tells areas apart, and no area from one", () => {
    const CHICAGO = { lat: 41.75, lng: -87.75, distanceKm: 50 };
    const keys = [null, CHICAGO, { ...CHICAGO, lng: -87.5 }, { ...CHICAGO, distanceKm: 100 }]
      .map((near) => harelineScopeKey({ near }));

    expect(new Set(keys).size).toBe(4);
    expect(harelineScopeKey({})).toBe(keys[0]);
  });
});

describe("approximateArea", () => {
  const area = (lat: number, lng: number, distanceKm: number) => approximateArea({ lat, lng, distanceKm });

  test("rounds to a quarter degree, so neighbours share a cached list", () => {
    expect(area(41.88, -87.62, 50)).toEqual({ lat: 42, lng: -87.5, distanceKm: 50 });
    expect(area(41.95, -87.55, 50)).toEqual({ lat: 42, lng: -87.5, distanceKm: 50 });
  });

  test("rounds a distance from a hand-edited link up to one on offer", () => {
    expect(area(0, 0, 30)?.distanceKm).toBe(50);
    expect(area(0, 0, 1)?.distanceKm).toBe(10);
  });

  test("is null when it can't describe the area, which means no limit rather than a wrong one", () => {
    expect(area(0, 0, 251)).toBeNull();
    expect(area(0, 0, Number.NaN)).toBeNull();
    expect(area(Number.NaN, 0, 50)).toBeNull();
    expect(area(91, 0, 50)).toBeNull();
    expect(area(0, -181, 50)).toBeNull();
  });
});

describe("areaBounds", () => {
  /** The point `km` from a start in a compass direction. */
  function travel(lat: number, lng: number, km: number, bearing: number) {
    const rad = Math.PI / 180;
    const arc = km / 6371;
    const lat2 = Math.asin(Math.sin(lat * rad) * Math.cos(arc) + Math.cos(lat * rad) * Math.sin(arc) * Math.cos(bearing * rad));
    const dLng = Math.atan2(
      Math.sin(bearing * rad) * Math.sin(arc) * Math.cos(lat * rad),
      Math.cos(arc) - Math.sin(lat * rad) * Math.sin(lat2),
    );
    return { lat: lat2 / rad, lng: ((lng + dLng / rad + 540) % 360) - 180 };
  }

  // The browser still checks exact distances, so loading too much is harmless
  // and loading too little hides runs.
  test.each(DISTANCE_OPTIONS)("holds every point within %i km, wherever the visitor is in their square", (km) => {
    const missed: string[] = [];
    for (const baseLat of [-54.75, -33.75, 0, 41.75, 51.5, 64.25, 69.75]) {
      for (const baseLng of [-179.75, -87.75, 0, 151.25, 179.75]) {
        for (const [dLat, dLng] of [[0, 0], [0.1249, 0.1249], [-0.1249, 0.1249], [0.1249, -0.1249], [-0.1249, -0.1249]]) {
          const visitor = { lat: baseLat + dLat, lng: baseLng + dLng };
          const bounds = areaBounds(approximateArea({ ...visitor, distanceKm: km })!);
          for (let bearing = 0; bearing < 360; bearing += 15) {
            const run = travel(visitor.lat, visitor.lng, km, bearing);
            expect(haversineDistance(visitor.lat, visitor.lng, run.lat, run.lng)).toBeCloseTo(km, 3);
            if (run.lat < bounds.minLat || run.lat > bounds.maxLat || run.lng < bounds.minLng || run.lng > bounds.maxLng) {
              missed.push(`${visitor.lat},${visitor.lng} bearing ${bearing}`);
            }
          }
        }
      }
    }
    expect(missed).toEqual([]);
  });

  test("stays close to the distance asked for", () => {
    const { minLat, maxLat } = areaBounds({ lat: 41.75, lng: -87.75, distanceKm: 10 });
    expect((maxLat - minLat) * 111).toBeLessThan(65);
  });
});
