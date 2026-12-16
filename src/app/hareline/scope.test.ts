import { buildHarelineScope, computeInitialScope, harelineScopeKey } from "./scope";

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
  };

  test("passes region and kennel selections through, and leaves subscriptions out of All Kennels", () => {
    expect(buildHarelineScope(filters)).toEqual({ regions: ["Chicago, IL"], kennelIds: ["k3"], myKennelIds: [] });
  });

  test("adds the subscribed kennels under My Kennels", () => {
    expect(buildHarelineScope({ ...filters, show: "my" }).myKennelIds).toEqual(["k1", "k2"]);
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
});
