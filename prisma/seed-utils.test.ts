import { describe, expect, it, vi } from "vitest";
import { findStopDisabledSourceIds, seedEnabledUpdate, toSlug } from "./seed-utils";
import { toSlug as kennelUtilsToSlug } from "../src/lib/kennel-utils";

describe("prisma/seed-utils.ts toSlug (#1422 regression guard)", () => {
  it("strips a literal '/' from the slug", () => {
    // Next.js treats "/" inside a route segment as a path separator and 404s
    // the page. The H2H3 / Cha-Am H3 record was unreachable for months because
    // toSlug() preserved the slash.
    expect(toSlug("H2H3 / Cha-Am H3")).toBe("h2h3-cha-am-h3");
    expect(toSlug("Foo/Bar H3")).toBe("foo-bar-h3");
  });

  it("collapses runs of mixed separators", () => {
    expect(toSlug("Cherry City & OH3")).toBe("cherry-city-oh3");
    expect(toSlug("Foo  Bar   H3")).toBe("foo-bar-h3");
    expect(toSlug("Foo--Bar")).toBe("foo-bar");
  });

  it("strips parens and trims edges", () => {
    expect(toSlug("Some (Kennel) H3")).toBe("some-kennel-h3");
    expect(toSlug(" leading and trailing ")).toBe("leading-and-trailing");
  });

  // The two toSlug() implementations (seed + admin flows) must stay aligned —
  // they're invoked from different code paths but produce slugs the same
  // routes consume. If they ever drift, the bug class re-opens.
  it.each([
    ["H2H3 / Cha-Am H3", "h2h3-cha-am-h3"],
    ["Foo/Bar H3", "foo-bar-h3"],
    ["Cherry City & OH3", "cherry-city-oh3"],
    ["Some (Kennel) H3", "some-kennel-h3"],
  ])("matches src/lib/kennel-utils.toSlug for %s", (input, expected) => {
    expect(toSlug(input)).toBe(expected);
    expect(kennelUtilsToSlug(input)).toBe(expected);
  });
});

describe("seedEnabledUpdate / findStopDisabledSourceIds (#3378)", () => {
  const stopped = new Set(["src-stopped"]);

  it("keeps a source an open kennel stop turned off disabled when its seed row sets enabled: true", () => {
    expect(seedEnabledUpdate(true, { id: "src-stopped", enabled: false }, stopped)).toBeUndefined();
  });

  it("enables a disabled source whose kennel stop was reverted (not in the open-stop set)", () => {
    expect(seedEnabledUpdate(true, { id: "src-reverted", enabled: false }, stopped)).toBe(true);
  });

  it("still disables a stopped kennel's source and leaves unset or matching values alone", () => {
    expect(seedEnabledUpdate(false, { id: "src-stopped", enabled: true }, stopped)).toBe(false);
    expect(seedEnabledUpdate(undefined, { id: "src-a", enabled: false }, stopped)).toBeUndefined();
    expect(seedEnabledUpdate(true, { id: "src-a", enabled: true }, stopped)).toBeUndefined();
  });

  it("collects disabled sources from open STOPPED confirmations only", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { disabledSourceIds: ["s1", "s2"] },
      { disabledSourceIds: ["s3"] },
    ]);
    const ids = await findStopDisabledSourceIds({ kennelConfirmation: { findMany } });
    expect(ids).toEqual(new Set(["s1", "s2", "s3"]));
    expect(findMany).toHaveBeenCalledWith({
      where: { kind: "STOPPED", revertedAt: null },
      select: { disabledSourceIds: true },
    });
  });
});
