import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  HarrierCentralAdapter,
  applyTitleFallback,
  composeHcLocation,
  composeHcLocationWithUrl,
  hcGeocodeFailed,
  scrubDescriptionPii,
  buildHashrunsPermalink,
  splitUrlOnlyLocation,
  formatHcPrice,
  hcDescription,
  hcRunCost,
  normalizeGlobalRun,
  parseHcStartTime,
  repairMojibake,
} from "./adapter";
import type { HCEvent, HCGlobalRun, HarrierCentralConfig } from "./adapter";
import { SOURCES } from "../../../prisma/seed-data/sources";
import { generateAccessToken, PUBLIC_HASHER_ID } from "./token";
import type { Source } from "@/generated/prisma/client";

vi.mock("../safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

import { safeFetch } from "../safe-fetch";
const mockSafeFetch = vi.mocked(safeFetch);

function makeSource(config: unknown): Source {
  return {
    id: "src-hc-1",
    config,
    url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
    type: "HARRIER_CENTRAL",
    scrapeDays: 365,
  } as unknown as Source;
}

function buildHCEvent(overrides: Partial<HCEvent> = {}): HCEvent {
  return {
    publicEventId: "5bc67750-377f-43a5-846a-a4993c6121d1",
    publicKennelId: "57f5b2c6-8d8f-41e0-8dbf-d03a0a9aa10e",
    kennelName: "Tokyo Hash House Harriers",
    kennelShortName: "TH3",
    kennelUniqueShortName: "TH3",
    eventName: "Takadanobanba",
    eventNumber: 2577,
    eventStartDatetime: "2026-04-27T19:15:00",
    syncLat: 35.71348246362192,
    syncLong: 139.70431584647287,
    locationOneLineDesc: "Yamanote, Tozai lines. Waseda exit",
    resolvableLocation: "35.713482463621920, 139.704315846472870",
    hares: "Khuming Rouge",
    eventCityAndCountry: "Tokyo, Japan",
    isVisible: 1,
    isCountedRun: 1,
    daysUntilEvent: 28,
    kennelLogo: "https://harriercentral.blob.core.windows.net/harrier/Tokyo%20H3%20Revised.png",
    ...overrides,
  };
}

function mockApiResponse(events: HCEvent[]) {
  mockSafeFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => [events],
  } as never);
}

/**
 * Queues the SECOND safeFetch call every `fetch()` now makes — the best-effort
 * hashruns.org global-runs description lookup. Must be queued AFTER
 * `mockApiResponse` (getEvents) since safeFetch calls happen in that order.
 * Tests that don't call this leave the mock queue exhausted for the second
 * call, which `vi.fn()` resolves to `undefined` — `fetch()`'s try/catch around
 * the description fetch turns that into a no-op (empty description map),
 * matching production's non-fatal-failure behavior.
 */
function mockDescriptionsResponse(runs: (Partial<HCGlobalRun> & { PublicEventId: string })[]) {
  mockSafeFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({ totalMatchingEvents: runs.length, runs }),
  } as never);
}

describe("composeHcLocation", () => {
  it("returns undefined when both fields are missing or TBA", () => {
    expect(composeHcLocation(undefined, undefined)).toBeUndefined();
    expect(composeHcLocation("TBA", "TBA")).toBeUndefined();
    expect(composeHcLocation("", "")).toBeUndefined();
  });

  it("treats padded/case-variant TBA as missing (prevents merge UPDATE from clearing good location)", () => {
    // Without trimming-before-sentinel, " TBA " survives as a defined string
    // and the merge path would overwrite existing canonical locationName with
    // sanitizeLocation("TBA") = null on an equal-trust re-scrape.
    expect(composeHcLocation(" TBA ", " TBA ")).toBeUndefined();
    expect(composeHcLocation("tba", "TBA\n")).toBeUndefined();
  });

  it("returns place alone when resolvable is bare coordinates", () => {
    expect(composeHcLocation("Waseda exit", "35.713, 139.704")).toBe("Waseda exit");
  });

  it("returns address alone when it already contains the place name", () => {
    expect(
      composeHcLocation("Morgantown", "227 Spruce Street, Morgantown, WV"),
    ).toBe("227 Spruce Street, Morgantown, WV");
  });

  it("composes 'place, address' when both are distinct", () => {
    expect(
      composeHcLocation("Apothecary Ale House", "227 Spruce Street, Morgantown, WV"),
    ).toBe("Apothecary Ale House, 227 Spruce Street, Morgantown, WV");
  });

  it("preserves venue when its name is a substring of an address token (not a full segment)", () => {
    // "Iron Horse" appears inside "Iron Horse Tavern Road" but is NOT a complete
    // comma segment — venue should be preserved, not silently dropped.
    expect(
      composeHcLocation("Iron Horse", "Iron Horse Tavern Road, Morgantown, WV"),
    ).toBe("Iron Horse, Iron Horse Tavern Road, Morgantown, WV");
  });

  it("appends cityCountry when HC's geocoder failed (#1167)", () => {
    // place === resolvable means HC couldn't resolve a real address; the
    // downstream geocoder needs city context to avoid landing on a region
    // default pin (e.g. Imperial Palace ~10km from Akabane).
    expect(
      composeHcLocation(
        "JR Keihintohoku line, Akabane station, North Exit",
        "JR Keihintohoku line, Akabane station, North Exit",
        "Tokyo, Japan",
      ),
    ).toBe("JR Keihintohoku line, Akabane station, North Exit, Tokyo, Japan");
  });

  it("does not double-append when cityCountry already appears in the place text", () => {
    // Some HC kennels include the city name in their place description; avoid
    // "...Tokyo, Tokyo, Japan".
    expect(
      composeHcLocation("Shibuya, Tokyo", "Shibuya, Tokyo", "Tokyo, Japan"),
    ).toBe("Shibuya, Tokyo");
  });

  it("does not double-append for multi-word cities (Hong Kong, Kuala Lumpur, New York)", () => {
    // Token-only checks would miss multi-word cities — the contiguous-
    // subsequence walk catches "Hong Kong" inside "Wan Chai, Hong Kong".
    expect(
      composeHcLocation(
        "Wan Chai, Hong Kong",
        "Wan Chai, Hong Kong",
        "Hong Kong, China",
      ),
    ).toBe("Wan Chai, Hong Kong");
    expect(
      composeHcLocation(
        "Mid Valley, Kuala Lumpur",
        "Mid Valley, Kuala Lumpur",
        "Kuala Lumpur, Malaysia",
      ),
    ).toBe("Mid Valley, Kuala Lumpur");
    expect(
      composeHcLocation("Brooklyn, New York", "Brooklyn, New York", "New York, USA"),
    ).toBe("Brooklyn, New York");
  });

  it("appends multi-word city when not already present in place text", () => {
    expect(
      composeHcLocation("Mong Kok MTR exit B2", "Mong Kok MTR exit B2", "Hong Kong, China"),
    ).toBe("Mong Kok MTR exit B2, Hong Kong, China");
  });

  it("does not append cityCountry when geocoder succeeded (different fields)", () => {
    // The compose path with a real address never invokes the city-append
    // branch — the address itself already disambiguates the location.
    expect(
      composeHcLocation(
        "Apothecary Ale House",
        "227 Spruce Street, Morgantown, WV",
        "Morgantown, United States",
      ),
    ).toBe("Apothecary Ale House, 227 Spruce Street, Morgantown, WV");
  });

  it("does not append cityCountry when resolvable is bare coordinates (HC partial geocode)", () => {
    // Real coords + descriptive place — coords already pin the meeting point,
    // no need to enrich the user-facing string with city context.
    expect(
      composeHcLocation("Waseda exit", "35.713, 139.704", "Tokyo, Japan"),
    ).toBe("Waseda exit");
  });

  // Placeholder sentinels must not leak into event.location — without this the
  // merge path stores "No location provided" / "TBD, Lisbon, Portugal" and the
  // geocoder treats them as meaningless text (Codex review, PR #2031).
  it.each([
    ["empty place + 'No location provided' resolvable", undefined, "No location provided", undefined],
    ["'TBD' on both (no city append)", "TBD", "TBD", undefined],
    ["'TBD' both + cityCountry (must not become 'TBD, Lisbon, Portugal')", "TBD", "TBD", "Lisbon, Portugal"],
    ["'ANNOUNCED LATER via Hares'", "ANNOUNCED LATER via Hares", "ANNOUNCED LATER via Hares", undefined],
    ["'TBC' resolvable, empty place", "", "TBC", undefined],
    ["'To Be Announced'", "To Be Announced", "To Be Announced", "Lisbon, Portugal"],
  ])("drops placeholder sentinel from location: %s", (_label, place, resolvable, cityCountry) => {
    expect(composeHcLocation(place, resolvable, cityCountry)).toBeUndefined();
  });

  // #2376 Bandung: the kennel pastes the run title into HC's venue field. Strip
  // the "[code] Run <digits> at|:" prefix so only the venue text survives.
  it.each([
    ["BHHH2 Run 2288 at Gd. Abadi, Lembang", "Gd. Abadi, Lembang"],
    ["BHHH2 Run 2292: Gd. BHHH2, Panorama, Lembang", "Gd. BHHH2, Panorama, Lembang"],
    ["Run 2298 at Gd. BHHH2", "Gd. BHHH2"],
  ])("strips a run-title prefix from the location: %s", (place, expected) => {
    // resolvable is a coords-only sentinel, so output is the stripped place verbatim.
    expect(composeHcLocation(place, "35.713, 139.704")).toBe(expected);
  });

  it("leaves a real venue that merely contains the word 'Run' untouched", () => {
    expect(composeHcLocation("Run River Cafe, 5 Mill St", "35.713, 139.704")).toBe("Run River Cafe, 5 Mill St");
  });
});

describe("applyTitleFallback (#1166)", () => {
  it("passes through real eventName when no aliases configured", () => {
    expect(applyTitleFallback("Takadanobanba", 2577, {})).toBe("Takadanobanba");
    expect(applyTitleFallback("50th Anniversary Run", 2585, {})).toBe(
      "50th Anniversary Run",
    );
  });

  it("substitutes synthesized title when eventName matches stale alias and defaultTitle is set", () => {
    const config = {
      defaultTitle: "Tokyo H3 Trail",
      staleTitleAliases: ["Ikebukuro", "Akabane"],
    };
    expect(applyTitleFallback("Ikebukuro", 2580, config)).toBe(
      "Tokyo H3 Trail #2580",
    );
    expect(applyTitleFallback("akabane", 2581, config)).toBe(
      "Tokyo H3 Trail #2581",
    );
    // Whitespace-trimmed match.
    expect(applyTitleFallback(" Ikebukuro ", 2582, config)).toBe(
      "Tokyo H3 Trail #2582",
    );
  });

  it("substitutes synthesized title when eventName is empty/missing and defaultTitle is set", () => {
    const config = {
      defaultTitle: "Tokyo H3 Trail",
      staleTitleAliases: ["Ikebukuro"],
    };
    expect(applyTitleFallback(undefined, 2583, config)).toBe("Tokyo H3 Trail #2583");
    expect(applyTitleFallback("", 2584, config)).toBe("Tokyo H3 Trail #2584");
    expect(applyTitleFallback("   ", 2585, config)).toBe("Tokyo H3 Trail #2585");
  });

  it("returns undefined when alias matches but no defaultTitle is configured", () => {
    // Lets sources opt into stale-name detection (clearing the bad title)
    // without committing to a specific brand string yet.
    expect(
      applyTitleFallback("Ikebukuro", 2580, {
        staleTitleAliases: ["Ikebukuro"],
      }),
    ).toBeUndefined();
  });

  it("returns undefined when eventNumber is missing/zero and alias matches", () => {
    // Synthesizing "Tokyo H3 Trail #0" or "Tokyo H3 Trail #undefined" is
    // worse than an empty title — fall through to undefined.
    const config = { defaultTitle: "Tokyo H3 Trail", staleTitleAliases: ["Ikebukuro"] };
    expect(applyTitleFallback("Ikebukuro", 0, config)).toBeUndefined();
    expect(applyTitleFallback("Ikebukuro", undefined, config)).toBeUndefined();
    expect(applyTitleFallback("Ikebukuro", null, config)).toBeUndefined();
  });

  it("does not substitute a real trail name even when defaultTitle is configured", () => {
    const config = {
      defaultTitle: "Tokyo H3 Trail",
      staleTitleAliases: ["Ikebukuro", "Akabane"],
    };
    expect(applyTitleFallback("50th Anniversary Run", 2585, config)).toBe(
      "50th Anniversary Run",
    );
    expect(applyTitleFallback("Hashmas Eve", 2590, config)).toBe("Hashmas Eve");
  });

  // #2194 — Shanghai H3's eventName carries a dangling " |" when a title
  // subfield is blank. Strip trailing |/-/: separators (the #756/#1060 family).
  it("strips a dangling trailing pipe separator (#2194 Shanghai H3)", () => {
    expect(
      applyTitleFallback(
        "26th All China Nash Hash + 40th Shanghai Hash House Harriers Anniversary |",
        0,
        { defaultTitle: "Shanghai H3" },
      ),
    ).toBe("26th All China Nash Hash + 40th Shanghai Hash House Harriers Anniversary");
  });

  it("strips trailing dash/colon and surrounding whitespace too (#756/#1060)", () => {
    expect(applyTitleFallback("Trail Name -", 100, {})).toBe("Trail Name");
    expect(applyTitleFallback("Trail Name : ", 100, {})).toBe("Trail Name");
    expect(applyTitleFallback("Trail Name  |  ", 100, {})).toBe("Trail Name");
  });

  it("preserves terminal !/? — they are not separators", () => {
    expect(applyTitleFallback("Saturday Trail!", 100, {})).toBe("Saturday Trail!");
    expect(applyTitleFallback("Why?", 100, {})).toBe("Why?");
  });

  it("only strips TRAILING separators — a mid-title comma/colon survives", () => {
    // Guards the comma in the separator class: a meaningful mid-title comma
    // (not the trailing char) must not be truncated.
    expect(applyTitleFallback("Trail Name, Special Edition", 100, {})).toBe(
      "Trail Name, Special Edition",
    );
    expect(applyTitleFallback("Run #5: The Sequel", 100, {})).toBe("Run #5: The Sequel");
  });

  it("treats a separators-only eventName as stale (synthesizes when possible)", () => {
    const config = { defaultTitle: "Shanghai H3" };
    expect(applyTitleFallback(" | ", 42, config)).toBe("Shanghai H3 #42");
    // eventNumber 0 (social) can't synthesize → undefined (UI run-number fallback)
    expect(applyTitleFallback(" | ", 0, config)).toBeUndefined();
  });

  // #2657 — Douliu H3 titleStripPatterns config knob.
  describe("titleStripPatterns (#2657)", () => {
    const douliuConfig = {
      defaultTitle: "Douliu H3",
      titleStripPatterns: ["^DH3\\s*#?\\d*\\s*[-–:]?\\s*", "\\s+run\\s+\\d+\\s*$"],
    };

    it("strips a bare number to synthesized default when configured", () => {
      expect(applyTitleFallback("206", 206, douliuConfig)).toBe("Douliu H3 #206");
      expect(applyTitleFallback("#159", 159, douliuConfig)).toBe("Douliu H3 #159");
    });

    it("strips a 'DH3 #N -' prefix, synthesizing when nothing real remains", () => {
      expect(applyTitleFallback("DH3 #194 - 194", 194, douliuConfig)).toBe(
        "Douliu H3 #194",
      );
    });

    it("preserves a real theme after stripping the kennel-code prefix", () => {
      expect(applyTitleFallback("DH3 #187 - Jortspocalypse", 187, douliuConfig)).toBe(
        "Jortspocalypse",
      );
      expect(applyTitleFallback("The Rumours run", 190, douliuConfig)).toBe(
        "The Rumours run",
      );
    });

    it("treats a bare number as stale even without titleStripPatterns (#3021 Barbados)", () => {
      expect(applyTitleFallback("2360", 2360, { defaultTitle: "Barbados H3" })).toBe("Barbados H3 #2360");
      expect(applyTitleFallback(" #2361 ", 2361, { defaultTitle: "Barbados H3" })).toBe("Barbados H3 #2361");
      // No defaultTitle → undefined, so merge synthesizes "<Kennel> Trail #N".
      expect(applyTitleFallback("2362", 2362, {})).toBeUndefined();
      // A number inside a real name is not a bare number.
      expect(applyTitleFallback("Run 2362 at the beach", 2362, {})).toBe("Run 2362 at the beach");
      // A different bare number may be a real name ("2027" New Year run).
      expect(applyTitleFallback("2027", 412, { defaultTitle: "Barbados H3" })).toBe("2027");
    });
  });

  it("collapses line breaks and doubled spaces to one space (#2946 DA2B)", () => {
    expect(applyTitleFallback("Another Mystery Tour from\nDevon A2BH3", 202, {})).toBe(
      "Another Mystery Tour from Devon A2BH3",
    );
    expect(applyTitleFallback("AH3 Run 2267 - TBA  - Hares: X", 2267, {})).toBe(
      "AH3 Run 2267 - TBA - Hares: X",
    );
    expect(applyTitleFallback("TwH³ #2534 - The Death of 2023 Run\r\n2023末日亂", 2534, {})).toBe(
      "TwH³ #2534 - The Death of 2023 Run 2023末日亂",
    );
  });

  // #2549 — Algarve H3's HC-native "hare not yet assigned" placeholder.
  describe("need-hare placeholder rewrite (#2549)", () => {
    it("rewrites 'Need Hare' to 'hare TBD', keeping the rest of the title", () => {
      expect(applyTitleFallback("Run 2179 - Need Hare", 2179, {})).toBe(
        "Run 2179 - hare TBD",
      );
      expect(applyTitleFallback("Run 2182 - NEED HARE", 2182, {})).toBe(
        "Run 2182 - hare TBD",
      );
    });

    it("rewrites 'need a hare' too", () => {
      expect(applyTitleFallback("Run 100 - need a hare", 100, {})).toBe(
        "Run 100 - hare TBD",
      );
    });

    it("leaves a real theme untouched (no 'need hare' phrase present)", () => {
      expect(
        applyTitleFallback("Run 2181 - Summer Cummer- venue tbc", 2181, {}),
      ).toBe("Run 2181 - Summer Cummer- venue tbc");
    });
  });
});

describe("splitUrlOnlyLocation (#2572)", () => {
  it("routes a bare what3words URL to locationUrl", () => {
    expect(splitUrlOnlyLocation("https://w3w.co/souk.rods.weeks")).toEqual({
      locationUrl: "https://w3w.co/souk.rods.weeks",
    });
  });
  it("trims surrounding whitespace (HC stores a leading newline on DAFT #678)", () => {
    expect(splitUrlOnlyLocation("\nhttps://w3w.co/drain.bonnet.crumbles")).toEqual({
      locationUrl: "https://w3w.co/drain.bonnet.crumbles",
    });
  });
  it("keeps real venue text unchanged, even when it contains a URL", () => {
    expect(splitUrlOnlyLocation("Golden Acorn, https://w3w.co/a.b.c")).toEqual({
      location: "Golden Acorn, https://w3w.co/a.b.c",
    });
    expect(splitUrlOnlyLocation("Rosyth station")).toEqual({ location: "Rosyth station" });
  });
  it("returns nothing for empty input", () => {
    expect(splitUrlOnlyLocation(undefined)).toEqual({});
    expect(splitUrlOnlyLocation("  ")).toEqual({});
  });
});

describe("hcGeocodeFailed", () => {
  it("returns true when both fields are non-empty and equal (case-insensitive)", () => {
    expect(hcGeocodeFailed("Ikebukuro exit", "Ikebukuro exit")).toBe(true);
    expect(hcGeocodeFailed("JR Keihintohoku line", "jr keihintohoku line")).toBe(true);
  });

  it("returns false when either field is missing or TBA", () => {
    expect(hcGeocodeFailed(undefined, "Anything")).toBe(false);
    expect(hcGeocodeFailed("Anything", undefined)).toBe(false);
    expect(hcGeocodeFailed("TBA", "TBA")).toBe(false);
    expect(hcGeocodeFailed("", "")).toBe(false);
  });

  it("returns false when fields differ (real geocoded address)", () => {
    expect(
      hcGeocodeFailed("YR Event Hall", "1 Chome−10−15, Toshima City, 171-0021, Japan"),
    ).toBe(false);
  });

  it("returns false when resolvable is bare coordinates (HC partial geocode)", () => {
    // Coords-only resolvable means HC has the meeting point's coords even
    // though it couldn't reverse-geocode a street name. Keep them.
    expect(hcGeocodeFailed("Waseda exit", "35.713, 139.704")).toBe(false);
  });

  // Placeholder-venue sentinels: kennels that announce venues day-of (Lisbon
  // H3) leave a placeholder in one or both location fields. HC pairs them with
  // its region-default pin, so these must be treated as geocode failures even
  // when the place field is empty (the equality check alone misses them).
  it.each([
    ["empty place + 'No location provided' resolvable", undefined, "No location provided"],
    ["empty place + 'TBD' resolvable", "", "TBD"],
    ["'ANNOUNCED LATER via Hares' (case/space-insensitive)", "  announced later via hares ", "ANNOUNCED LATER via Hares"],
    ["matching 'TBD' on both", "TBD", "TBD"],
    ["place 'To Be Determined' + bare coords resolvable", "To Be Determined", "38.722, -9.144"],
    ["'TBC' resolvable (UK/Ireland variant)", undefined, "TBC"],
    ["'To Be Confirmed'", "To Be Confirmed", "To Be Confirmed"],
    ["'To Be Announced' resolvable", "", "To Be Announced"],
  ])("returns true for placeholder sentinel: %s", (_label, place, resolvable) => {
    expect(hcGeocodeFailed(place, resolvable)).toBe(true);
  });

  it("returns false for a real venue that is not a placeholder sentinel", () => {
    // Regression guard: a genuine venue name distinct from the resolved
    // address must keep its coords.
    expect(
      hcGeocodeFailed("Iron Horse Tavern", "140 High Street, Morgantown, 26505, WV, United States"),
    ).toBe(false);
  });
});

describe("scrubDescriptionPii (#2550)", () => {
  it("redacts a hyphen/dot/space-separated phone number", () => {
    expect(scrubDescriptionPii("Call the hare-line 808-225-5465 for details")).toBe(
      "Call the hare-line [redacted] for details",
    );
    expect(scrubDescriptionPii("Contact: 808.225.5465")).toBe("Contact: [redacted]");
    expect(scrubDescriptionPii("Ring 808 225 5465")).toBe("Ring [redacted]");
  });

  it("redacts an unseparated 10-digit phone number", () => {
    expect(scrubDescriptionPii("contact 0631976736 for info")).toBe(
      "contact [redacted] for info",
    );
  });

  it("redacts an email address", () => {
    expect(scrubDescriptionPii("Email a3h-hares@example.com to sign up")).toBe(
      "Email [redacted] to sign up",
    );
  });

  it("redacts multiple PII instances across a multi-paragraph description", () => {
    const text =
      "OnOn: Kemnay Skate Park\n\nHare-line: 808-225-5465\n\nQuestions? mail@example.com";
    expect(scrubDescriptionPii(text)).toBe(
      "OnOn: Kemnay Skate Park\n\nHare-line: [redacted]\n\nQuestions? [redacted]",
    );
  });

  it("leaves ordinary prose (dates, addresses, prices) untouched", () => {
    const text =
      "OnOn: Kemnay Skate Park\n\nGoogleMap:\nhttps://maps.app.goo.gl/MQE6DpvfUDAE5wbr6\n\nHash cash 3.00, 2026-09-07";
    expect(scrubDescriptionPii(text)).toBe(text);
  });

  // Coordinator review caught the previous hand-rolled NA-only pattern missing
  // international and Korean domestic mobile shapes — now reuses the shared
  // HARE_PII_RES set from src/adapters/hare-pii.ts, which covers both.
  it("redacts an international (E.164) phone number", () => {
    expect(scrubDescriptionPii("Hare-line: +44 7700 900123")).toBe(
      "Hare-line: [redacted]",
    );
  });

  it("redacts a Korean domestic mobile number", () => {
    expect(scrubDescriptionPii("연락처: 010-2354-1741")).toBe("연락처: [redacted]");
  });

  it("redacts a parenthesized NA number with no separator after the area code", () => {
    expect(scrubDescriptionPii("Call (415)555-1212 anytime")).toBe(
      "Call [redacted] anytime",
    );
  });
});

describe("buildHashrunsPermalink", () => {
  const row = { PublicEventId: "e1", KennelSlug: "TH3", ShortCode: "MQLAXN" };

  it("builds the permalink from the run's short code, not its number", () => {
    expect(buildHashrunsPermalink({ ...row, EventNumber: 2611 })).toBe("https://www.hashruns.org/TH3/MQLAXN");
  });

  it("URL-encodes an unusual kennel slug", () => {
    expect(buildHashrunsPermalink({ ...row, KennelSlug: "A/B H3" })).toBe("https://www.hashruns.org/A%2FB%20H3/MQLAXN");
  });

  it("returns undefined without a global-runs row, slug or short code", () => {
    expect(buildHashrunsPermalink(undefined)).toBeUndefined();
    expect(buildHashrunsPermalink({ ...row, KennelSlug: undefined })).toBeUndefined();
    expect(buildHashrunsPermalink({ ...row, ShortCode: "" })).toBeUndefined();
  });
});

describe("formatHcPrice (#2944)", () => {
  const price = (amount: number, CurrencySymbol: string, DigitsAfterDecimal = 2) =>
    formatHcPrice({ PublicEventId: "x", EventPriceForMembers: amount, CurrencySymbol, DigitsAfterDecimal });

  it.each([
    [5, "£^", "£5"],
    [1.5, "£^", "£1.50"],
    [3000, "NGN ^", "NGN 3,000"],
    [300, "NT$ ^", "NT$ 300"],
    [5, "TL^", "TL 5"],
    [100, "Kc^", "Kc 100"],
    [10, "€^", "€10"],
  ])("%s with %s → %s", (amount, template, expected) => {
    expect(price(amount, template)).toBe(expected);
  });

  it("keeps two decimals on a fractional amount even when the row says 0", () => {
    expect(price(7.5, "€^", 0)).toBe("€7.50");
  });

  it("puts the amount first when the template does", () => {
    expect(price(50, "^ kr")).toBe("50 kr");
  });

  it("returns undefined for zero, negative or missing amounts and bad templates", () => {
    expect(price(0, "£^")).toBeUndefined();
    expect(price(-1, "£^")).toBeUndefined();
    expect(formatHcPrice({ PublicEventId: "x", CurrencySymbol: "£^" })).toBeUndefined();
    expect(price(5, "")).toBeUndefined();
    expect(price(5, "£")).toBeUndefined();
  });
});

describe("hcDescription", () => {
  it("returns null for blank and placeholder notes", () => {
    for (const note of [undefined, "  ", "TBC", "tbd.", "??", "Description"]) {
      expect(hcDescription(note)).toBeNull();
    }
  });

  it("trims, scrubs PII and keeps real notes", () => {
    expect(hcDescription("  Meet at Exeter Park and Change.  ")).toBe("Meet at Exeter Park and Change.");
    expect(hcDescription("Hare-line 808-225-5465")).toBe("Hare-line [redacted]");
    expect(hcDescription("Wednesday Hash")).toBe("Wednesday Hash");
  });

  it("returns undefined (preserve) for the past archive's 'not available' notice", () => {
    expect(
      hcDescription(
        "<Event descriptions are not available for runs older than 30 days. Please check www.hashruns.org for event descriptions on past runs.>",
      ),
    ).toBeUndefined();
  });
});

describe("scrubDescriptionPii: numbers HARE_PII_RES misses (#3164 review)", () => {
  it.each([
    ["Hares: Playtex  0630 686 059 and Rubber Rocky", "Hares: Playtex  [redacted] and Rubber Rocky"],
    ["HARE電話：0937-821-178", "HARE電話：[redacted]"],
    ["text 07591894104, or by private message", "text [redacted], or by private message"],
    ["If lost call Do Me Moore: 06 15 08 77 10.", "If lost call Do Me Moore: [redacted]."],
    ["What’s app 966654936", "What’s app [redacted]"],
    ["Contact Standing Hash-Beer at 078677112", "Contact Standing Hash-Beer at [redacted]"],
    ["payments to Peter clarke, Bangkok Bank , 003-7102-100", "payments to Peter clarke, Bangkok Bank , [redacted]"],
    ["Sort code: 80-11-05  Account No.: 00163120", "Sort code: 80-11-05  Account No.: [redacted]"],
    ["BMPH3 Account: BE67 3631 4948 1787", "BMPH3 Account: [redacted]"],
  ])("redacts %j", (input, expected) => {
    expect(scrubDescriptionPii(input)).toBe(expected);
  });

  it.each([
    "Google Coordinates:  37.12732629325406, -7.925873114086344",
    "phone (GPS: 47.49128833497653, -121.77663016209426)",
    "Map: https://www.google.com/maps/place/x/data=!4m5!3m4!1s0x80dc072904265981:0xcf7b2a3",
    "call 2026-01-25 for the AGM",
    "Run #2195 on 01.05.2026, 51.5, -0.12765432",
  ])("keeps %j", (input) => {
    expect(scrubDescriptionPii(input)).toBe(input);
  });
});

describe("repairMojibake / normalizeGlobalRun (#3164 review)", () => {
  it("re-decodes doubly encoded UTF-8", () => {
    expect(repairMojibake("Mannheimer StraÃ\u009fe 16A")).toBe("Mannheimer Straße 16A");
    expect(repairMojibake("ä¸\u00adå±±è·¯ 28-3è\u0099\u009f")).toBe("中山路 28-3號");
    expect(repairMojibake("16/165, à¸\u008bà¸­à¸¢ 1")).toBe("16/165, ซอย 1");
  });

  it("keeps real Latin-1 text and text that is already right", () => {
    for (const text of ["Café £5", "Straße", "中山路 🍺", "Praça"]) expect(repairMojibake(text)).toBe(text);
  });

  it("repairs a row's text and drops a street that is a contact note", () => {
    const row = normalizeGlobalRun({
      PublicEventId: "x",
      LocationStreet: "WaldstraÃ\u009fe 2A",
      EventDescription: "Treffpunkt WaldstraÃ\u009fe",
    });
    expect(row).toMatchObject({ LocationStreet: "Waldstraße 2A", EventDescription: "Treffpunkt Waldstraße" });
    for (const street of ["Contact Richardw31000@gmail.com for exact address", "Call to join +971585197447"]) {
      expect(normalizeGlobalRun({ PublicEventId: "x", LocationStreet: street }).LocationStreet).toBeUndefined();
    }
    expect(normalizeGlobalRun({ PublicEventId: "x", LocationStreet: "5152 Fredericksburg Rd @ Callaghan" }).LocationStreet)
      .toBe("5152 Fredericksburg Rd @ Callaghan");
  });
});

describe("hcRunCost", () => {
  it("skips the price when the run's own note says there is no fee", () => {
    const run = { PublicEventId: "x", EventPriceForMembers: 1.5, CurrencySymbol: "£^", DigitsAfterDecimal: 2 };
    expect(hcRunCost(run)).toBe("£1.50");
    expect(hcRunCost({ ...run, EventDescription: "Blow the cobwebs out. No fees. On down at The Stannary Spoons." }))
      .toBeUndefined();
  });
});

describe("parseHcStartTime (#3071)", () => {
  it("returns HH:MM, null for an unset 00:00, and undefined without a time", () => {
    expect(parseHcStartTime("2026-11-29T11:00:00", "YH3 #2214")).toBe("11:00");
    expect(parseHcStartTime("2026-11-22T00:00:00", "Beaujolais Hangover run")).toBeNull();
    expect(parseHcStartTime("2026-07-10T00:00:00", "Midnight run")).toBe("00:00");
    expect(parseHcStartTime("2026-11-22", "x")).toBeUndefined();
  });
});

describe("generateAccessToken", () => {
  it("produces a 64-char hex string", () => {
    const token = generateAccessToken("getEvents");
    expect(token).toMatch(/^[0-9A-F]{64}$/);
  });

  it("produces different tokens for different query types", () => {
    const t1 = generateAccessToken("getEvents");
    const t2 = generateAccessToken("getKennel");
    expect(t1).not.toBe(t2);
  });

  it("uses the correct public hasher ID", () => {
    expect(PUBLIC_HASHER_ID).toBe("11111111-1111-1111-1111-111111111111");
  });
});

describe("HarrierCentralAdapter", () => {
  let adapter: HarrierCentralAdapter;

  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new HarrierCentralAdapter();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("has correct type", () => {
    expect(adapter.type).toBe("HARRIER_CENTRAL");
  });

  describe("fetch", () => {
    it("fetches and converts events from API response", async () => {
      const hcEvent = buildHCEvent();
      mockApiResponse([hcEvent]);

      const source = makeSource({ cityNames: "Tokyo", defaultKennelTag: "tokyo-h3" });
      const result = await adapter.fetch(source);

      expect(result.events).toHaveLength(1);
      expect(result.errors).toHaveLength(0);

      const evt = result.events[0];
      expect(evt.date).toBe("2026-04-27");
      expect(evt.startTime).toBe("19:15");
      expect(evt.kennelTags[0]).toBe("tokyo-h3");
      expect(evt.title).toBe("Takadanobanba");
      expect(evt.runNumber).toBe(2577);
      expect(evt.hares).toBe("Khuming Rouge");
      expect(evt.location).toBe("Yamanote, Tozai lines. Waseda exit");
      expect(evt.latitude).toBeCloseTo(35.713, 2);
      expect(evt.longitude).toBeCloseTo(139.704, 2);
    });

    it("maps eventNumber to runNumber by default", async () => {
      mockApiResponse([buildHCEvent({ eventNumber: 289 })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "mh3-gb" }));
      expect(result.events[0].runNumber).toBe(289);
    });

    it("suppressRunNumber:true leaves runNumber undefined but keeps the real title (#2654 Manchester)", async () => {
      // Manchester's HC feed returns the kennel's current number (289) on every
      // upcoming row; suppressing avoids stamping distinct trails with the same #N.
      mockApiResponse([buildHCEvent({ eventNumber: 289, eventName: "Try it Thursday" })]);
      const result = await adapter.fetch(
        makeSource({ defaultKennelTag: "mh3-gb", suppressRunNumber: true }),
      );
      expect(result.events[0].runNumber).toBeUndefined();
      expect(result.events[0].title).toBe("Try it Thursday");
    });

    it("emits a what3words-only venue as locationUrl and keeps HC's coords (#2572 DAFT)", async () => {
      mockApiResponse([
        buildHCEvent({
          locationOneLineDesc: "https://w3w.co/souk.rods.weeks",
          resolvableLocation: "https://w3w.co/souk.rods.weeks",
          syncLat: 56.1958,
          syncLong: -3.1675,
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "dafth3" }));
      const evt = result.events[0];
      expect(evt.location).toBeUndefined();
      expect(evt.locationUrl).toBe("https://w3w.co/souk.rods.weeks");
      expect(evt.latitude).toBeCloseTo(56.1958, 3);
      expect(evt.dropCachedCoords).toBeUndefined();
    });

    it("strips Aberdeen's redundant run/venue/hares title shape via config (#2583)", async () => {
      mockApiResponse([
        buildHCEvent({
          eventName: "AH3 Run 2244 - Brathens - Hares: Redstripe",
          eventNumber: 2244,
          locationOneLineDesc: "Brathens",
          resolvableLocation: "Brathens, Banchory, United Kingdom",
          hares: "Redstripe",
        }),
        buildHCEvent({
          eventName: "AH3 Run 2263 TBA",
          eventNumber: 2263,
          locationOneLineDesc: "",
          hares: "",
        }),
        buildHCEvent({
          eventName: "AH3 Run 2250 - Burns Night Special - Hares: Tonto",
          eventNumber: 2250,
          locationOneLineDesc: "Kemnay Skate Park",
        }),
      ]);
      const result = await adapter.fetch(
        makeSource({
          defaultKennelTag: "aberdeen-h3",
          defaultTitle: "Aberdeen H3",
          staleTitleAliases: ["Placeholder event for AH3", "TBA"],
          titleStripPatterns: [String.raw`^AH3\s+Run\s+\d+[\s-]*`, String.raw`[\s-]*\bHares?:.*$`],
        }),
      );
      expect(result.events.map((e) => e.title)).toEqual([
        "Aberdeen H3 #2244", // remainder "Brathens" == venue → fallback
        "Aberdeen H3 #2263", // remainder "TBA" → stale alias
        "Burns Night Special", // a real theme survives
      ]);
      expect(result.events[0].hares).toBe("Redstripe");
    });

    it("adds upcoming hashruns.org rows that getEvents omits for this kennel (#2590 Newcastle)", async () => {
      mockApiResponse([]); // getEvents returns [] for Newcastle
      mockSafeFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          runs: [
            {
              PublicEventId: "nh3-1982",
              PublicKennelId: "f1266de7-9bdc-4cb7-95ca-4846fd7aa01c",
              KennelSlug: "NH3-GB",
              EventNumber: 1982,
              EventName: "Hash 1982",
              EventStartDatetime: "2026-11-11T19:00:00",
              Hares: "Pimp",
              LocationOneLineDesc: "The Bacchus",
              EventDescription: "On on",
            },
            // another kennel's run — must not leak in
            { PublicEventId: "other", PublicKennelId: "someone-else", EventNumber: 5, EventStartDatetime: "2026-11-12T19:00:00" },
            // already past — getEvents' future-only contract is kept
            { PublicEventId: "nh3-old", PublicKennelId: "f1266de7-9bdc-4cb7-95ca-4846fd7aa01c", EventNumber: 1900, EventStartDatetime: "2026-03-01T19:00:00" },
          ],
        }),
      } as never);
      const result = await adapter.fetch(
        makeSource({
          publicKennelId: "f1266de7-9bdc-4cb7-95ca-4846fd7aa01c",
          defaultKennelTag: "newcastle-h3",
          defaultTitle: "Newcastle H3",
        }),
      );
      expect(result.events).toHaveLength(1);
      expect(result.events[0]).toMatchObject({
        date: "2026-11-11",
        startTime: "19:00",
        runNumber: 1982,
        title: "Hash 1982",
        hares: "Pimp",
        location: "The Bacchus",
        description: "On on",
        kennelTags: ["newcastle-h3"],
      });
      expect(result.diagnosticContext?.globalRunsAdded).toBe(1);
    });

    it("does not duplicate a run present in both getEvents and hashruns.org", async () => {
      const hc = buildHCEvent({ publicKennelId: "k1" });
      mockApiResponse([hc]);
      mockSafeFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          runs: [{ PublicEventId: hc.publicEventId, PublicKennelId: "k1", EventNumber: 2577, EventStartDatetime: hc.eventStartDatetime }],
        }),
      } as never);
      const result = await adapter.fetch(makeSource({ publicKennelId: "k1", defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
    });

    it("skips invisible events", async () => {
      mockApiResponse([buildHCEvent({ isVisible: 0 })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(0);
    });

    it.each([
      ["its name", { eventName: "Cancelled - Day of the Dead Hash" }, ""],
      ["its description", {}, "Cancelled due to COVID-19 restrictions"],
      ["its description's first line", {}, "Cancelled\nStation: Nakameguro"],
    ])("flags a run called off in %s", async (_where, overrides, note) => {
      const off = buildHCEvent({ publicEventId: "off", eventNumber: 1259, ...overrides });
      mockApiResponse([off, buildHCEvent({ publicEventId: "on", eventStartDatetime: "2026-05-04T19:15:00" })]);
      mockDescriptionsResponse([{ PublicEventId: "off", EventDescription: note }]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.errors).toEqual([]);
      expect(result.events.map((e) => [e.date, e.calledOff])).toEqual([["2026-04-27", true], ["2026-05-04", undefined]]);
    });

    it("reads the on-after venue from the note only for a source with patterns (#3882)", async () => {
      const run = async (config: object) => {
        const hc = buildHCEvent();
        mockApiResponse([hc]);
        mockDescriptionsResponse([{ PublicEventId: hc.publicEventId, EventDescription: "Christmas run\n\nOn After at 17:00: \nHofbräu Wirtshaus, Hamburg" }]);
        return (await adapter.fetch(makeSource({ defaultKennelTag: "h7", ...config }))).events[0];
      };
      const onAfterPatterns = [String.raw`^On After(?: at \d{1,2}:\d{2})?:[ \t]*\r?\n?((?![^\n]*:)[^\n]*)`];
      expect((await run({ onAfterPatterns })).onAfter).toBe("Hofbräu Wirtshaus, Hamburg");
      expect(await run({})).not.toHaveProperty("onAfter");
    });

    it("doesn't flag a run whose description only mentions a cancellation", async () => {
      const hc = buildHCEvent();
      mockApiResponse([hc]);
      mockDescriptionsResponse([{ PublicEventId: hc.publicEventId, EventDescription: "The pub cancelled, so bring beer." }]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0]).not.toHaveProperty("calledOff");
    });

    it("skips events with TBA hares and location", async () => {
      mockApiResponse([buildHCEvent({ hares: "TBA", locationOneLineDesc: "TBA" })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].hares).toBeUndefined();
      expect(result.events[0].location).toBeUndefined();
    });

    it("strips the HC 'Placeholder user for visitors / virgins' boilerplate hare (#2220 Lisbon)", async () => {
      // Lisbon H3 run #1017: HC appends a system placeholder entry after the
      // real hare. Only "Depth Charge" should survive.
      mockApiResponse([
        buildHCEvent({
          hares: "Depth Charge , Placeholder user for visitors / virgins for Lisbon H3",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "lh3-pt" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].hares).toBe("Depth Charge");
    });

    it.each(["Many", "Hares", "The Hares", " the hare "])("drops the generic hare value %s (#2792)", async (hares) => {
      mockApiResponse([buildHCEvent({ hares })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "abujah3" }));
      expect(result.events[0].hares).toBeUndefined();
    });

    it("returns undefined hares when only the placeholder entry is present (#2220)", async () => {
      mockApiResponse([
        buildHCEvent({ hares: "Placeholder user for visitors / virgins for Lisbon H3" }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "lh3-pt" }));
      expect(result.events[0].hares).toBeUndefined();
    });

    it("keeps ordinary multi-hare lists intact (no placeholder)", async () => {
      mockApiResponse([buildHCEvent({ hares: "Alice, Bob" })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBe("Alice, Bob");
    });

    it("nulls hares (but keeps location) when the source pasted the same value into both slots (#521)", async () => {
      // Tokyo H3 #2578 reproduction: the kennel owner typed the train line
      // name into both the "hares" and "location" form fields. Null the
      // hare (it's almost certainly wrong); leave location alone — the
      // separate location-quality audit will catch it if it's also bad,
      // and erasing it unconditionally could drop valid data on other HC
      // kennels where the strings happen to match.
      mockApiResponse([
        buildHCEvent({
          hares: "JR Keihintohoku line",
          locationOneLineDesc: "JR Keihintohoku line",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].hares).toBeUndefined();
      expect(result.events[0].location).toBe("JR Keihintohoku line");
    });

    it("keeps distinct hares and location values unchanged", async () => {
      // Sanity check that the duplicate-field filter doesn't bite the happy path.
      mockApiResponse([
        buildHCEvent({ hares: "Blue Job", locationOneLineDesc: "Nishiogikubo" }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBe("Blue Job");
      expect(result.events[0].location).toBe("Nishiogikubo");
    });

    it("nulls a single-word neighborhood hare that equals the raw venue (#2408 Tokyo #2591)", async () => {
      // Source pasted the neighborhood into hares, title AND venue. The composed
      // location is "Azabujuban, Tokyo, Japan" (city appended), which the
      // substring/address-signal check misses — the raw-place match catches it.
      mockApiResponse([
        buildHCEvent({
          eventNumber: 2591,
          eventName: "Azabujuban",
          hares: "Azabujuban",
          locationOneLineDesc: "Azabujuban",
          resolvableLocation: "Azabujuban",
          eventCityAndCountry: "Tokyo, Japan",
        }),
      ]);
      const result = await adapter.fetch(
        makeSource({ defaultKennelTag: "tokyo-h3", defaultTitle: "Tokyo H3 Trail" }),
      );
      expect(result.events[0].hares).toBeUndefined();
      expect(result.events[0].location).toBe("Azabujuban, Tokyo, Japan");
      // Title also equalled the venue → synthesized default.
      expect(result.events[0].title).toBe("Tokyo H3 Trail #2591");
    });

    it("re-synthesizes the title when it byte-equals the hares, keeping the hare (#2409 Tokyo #2583)", async () => {
      // Source stored the hare's hash name "Back Door Hoe" as BOTH title and hares.
      mockApiResponse([
        buildHCEvent({
          eventNumber: 2583,
          eventName: "Back Door Hoe",
          hares: "Back Door Hoe",
          locationOneLineDesc: "Shibuya St. C2 exit",
          resolvableLocation: "35.659, 139.700",
          eventCityAndCountry: "Tokyo, Japan",
        }),
      ]);
      const result = await adapter.fetch(
        makeSource({ defaultKennelTag: "tokyo-h3", defaultTitle: "Tokyo H3 Trail" }),
      );
      expect(result.events[0].title).toBe("Tokyo H3 Trail #2583");
      expect(result.events[0].hares).toBe("Back Door Hoe");
      expect(result.events[0].location).toBe("Shibuya St. C2 exit");
    });

    it("nulls hares when address-shaped haresText is a prefix of location (#1642)", async () => {
      // SG Sunday H3 #798 reproduction: hares "Swiss Club Road, dead end old
      // Turf City" is a strict prefix of location "Swiss Club Road, dead end
      // old Turf City, Singapore". The exact-match guard from #521 missed it
      // because the location has ", Singapore" appended.
      mockApiResponse([
        buildHCEvent({
          hares: "Swiss Club Road, dead end old Turf City",
          locationOneLineDesc: "Swiss Club Road, dead end old Turf City",
          eventCityAndCountry: "Singapore",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "sh3-sg" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].hares).toBeUndefined();
      // Location is preserved as-is; what matters is the haresText was nulled.
      expect(result.events[0].location).toContain(
        "Swiss Club Road, dead end old Turf City",
      );
    });

    it("nulls hares when multi-word haresText is an exact comma-prefix of location (#2021)", async () => {
      // SG Sunday H3 #799 reproduction: hares "CO Blk 317A Jurong East Str 31"
      // and location "CO Blk 317A Jurong East Str 31, Singapore". The hares has
      // zero road-token signals ("blk"/"str" aren't in ADDRESS_TOKENS), so the
      // two-signal substring heuristic missed it — but the location is exactly
      // the hares plus ", Singapore", which the comma-prefix path catches.
      mockApiResponse([
        buildHCEvent({
          hares: "CO Blk 317A Jurong East Str 31",
          locationOneLineDesc: "CO Blk 317A Jurong East Str 31",
          eventCityAndCountry: "Singapore",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "sh3-sg" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].hares).toBeUndefined();
      expect(result.events[0].location).toContain(
        "CO Blk 317A Jurong East Str 31",
      );
    });

    it("keeps a multi-word hare that is only a non-comma substring of location", async () => {
      // Defensive companion to #2021: a real two-word hash name embedded in a
      // longer venue ("George Park Bar") must survive — it is NOT an exact
      // comma-prefix of the location, so the new path does not fire.
      mockApiResponse([
        buildHCEvent({
          hares: "George Park",
          locationOneLineDesc: "George Park Bar and Grill",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBe("George Park");
    });

    it("keeps hares when value is a substring of location but lacks address signals", async () => {
      // Defensive: a hare named after a street tile ("George") must NOT be
      // nulled just because the location contains the same word. The
      // address-shape signals (comma / street token / leading digit) gate
      // the substring path; "George" alone trips none of them.
      mockApiResponse([
        buildHCEvent({
          hares: "George",
          locationOneLineDesc: "George Street Plaza",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBe("George");
    });

    it.each([
      // Hash-name shapes that substring-match the location text but should
      // NOT be nulled. Each fails the two-signal threshold (#1642 codex
      // round-1 review caught this — "park"/"court" were too aggressive
      // and are no longer in ADDRESS_TOKENS).
      ["Park", "Central Park"],
      ["George Park", "George Park Bar"],
      ["Court", "Food Court"],
      ["Way", "Way Out Bar"],
    ])("keeps real hare name %q against location %q", async (hares, location) => {
      mockApiResponse([
        buildHCEvent({ hares, locationOneLineDesc: location }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBe(hares);
    });

    it("nulls hares when value has BOTH a leading number AND a street-type token", async () => {
      // Two-signal threshold: leading digit AND "Street" token both
      // present → strong enough to be confident the hares slot was
      // pasted with an address by mistake.
      mockApiResponse([
        buildHCEvent({
          hares: "1234 Main Street",
          locationOneLineDesc: "1234 Main Street, Springfield",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBeUndefined();
    });

    it("keeps hares when only a single address signal is present", async () => {
      // Just a leading digit ("4 Eyes" hash name) is one signal — not enough.
      mockApiResponse([
        buildHCEvent({
          hares: "4 Eyes",
          locationOneLineDesc: "4 Eyes Lounge",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].hares).toBe("4 Eyes");
    });

    it("uses kennelPatterns to resolve kennel tag", async () => {
      const seattleEvents = [
        buildHCEvent({ kennelName: "SeaMon H3", kennelShortName: "SeaMon", kennelUniqueShortName: "SeaMon" }),
        buildHCEvent({ kennelName: "Puget Sound H3", kennelShortName: "PSH3", kennelUniqueShortName: "PSH3" }),
      ];
      mockApiResponse(seattleEvents);

      const source = makeSource({
        cityNames: "Seattle",
        kennelPatterns: [
          ["SeaMon", "seamon-h3"],
          ["Puget Sound|PSH3", "psh3"],
        ],
        defaultKennelTag: "seattle-unknown",
      });

      const result = await adapter.fetch(source);
      expect(result.events).toHaveLength(2);
      expect(result.events[0].kennelTags[0]).toBe("seamon-h3");
      expect(result.events[1].kennelTags[0]).toBe("psh3");
    });

    it("falls back to kennelUniqueShortName when no config patterns match", async () => {
      mockApiResponse([buildHCEvent()]);
      const result = await adapter.fetch(makeSource({}));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].kennelTags[0]).toBe("TH3");
    });

    it("handles API errors gracefully", async () => {
      mockSafeFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [[{
          errorType: 3,
          errorTitle: "Invalid access token",
          errorUserMessage: "An invalid access token was passed",
        }]],
      } as never);

      const result = await adapter.fetch(makeSource({ cityNames: "Tokyo" }));
      expect(result.events).toHaveLength(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain("Invalid access token");
    });

    it("handles HTTP errors gracefully", async () => {
      mockSafeFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
      } as never);

      const result = await adapter.fetch(makeSource({ cityNames: "Tokyo" }));
      expect(result.events).toHaveLength(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain("HTTP 500");
    });

    it("handles network errors gracefully", async () => {
      mockSafeFetch.mockRejectedValueOnce(new Error("Network timeout"));

      const result = await adapter.fetch(makeSource({ cityNames: "Tokyo" }));
      expect(result.events).toHaveLength(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain("Network timeout");
    });

    it("sends correct API body with cityNames filter", async () => {
      mockApiResponse([]);
      await adapter.fetch(makeSource({ cityNames: "Tokyo", defaultKennelTag: "tokyo-h3" }));

      // 2 calls: the primary getEvents POST, plus the best-effort hashruns.org
      // global-runs description-enrichment GET (#2626 group).
      expect(mockSafeFetch).toHaveBeenCalledTimes(2);
      const callBody = JSON.parse(mockSafeFetch.mock.calls[0][1]!.body as string);
      expect(callBody.queryType).toBe("getEvents");
      expect(callBody.cityNames).toBe("Tokyo");
      expect(callBody.publicHasherId).toBe(PUBLIC_HASHER_ID);
      expect(callBody.accessToken).toMatch(/^[0-9A-F]{64}$/);
    });

    it("filters out events beyond the days cutoff", async () => {
      const farFuture = buildHCEvent({ eventStartDatetime: "2028-06-01T19:15:00" });
      const nearFuture = buildHCEvent({ eventStartDatetime: "2026-04-15T19:15:00" });
      mockApiResponse([farFuture, nearFuture]);

      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }), { days: 30 });
      expect(result.events).toHaveLength(1);
      expect(result.events[0].date).toBe("2026-04-15");
    });

    it("preserves zero-value lat/lng (equator is valid) but drops runNumber=0 (#892)", async () => {
      // eventNumber=0 is how HC flags social / "drinking practice" events that
      // aren't part of the numbered run series. Storing it as runNumber=0 shows
      // "#0" on the event card (Morgantown H3's "Hillbilly Drinking Practice"
      // regression). Coordinates at 0,0 are genuinely the equator — keep them.
      // Adapter emits `null` (not undefined) so the merge UPDATE path actively
      // clears any stale runNumber stored before the fix shipped.
      mockApiResponse([buildHCEvent({ syncLat: 0, syncLong: 0, eventNumber: 0 })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].latitude).toBe(0);
      expect(result.events[0].longitude).toBe(0);
      expect(result.events[0].runNumber).toBeNull();
    });

    it("preserves existing runNumber when eventNumber is absent/invalid (#892)", async () => {
      // Only the explicit 0 sentinel clears; a negative or missing value
      // must pass through as `undefined` so the merge UPDATE path leaves
      // any existing canonical runNumber untouched. Otherwise a partial HC
      // payload would silently wipe good data on re-scrape.
      mockApiResponse([buildHCEvent({ eventNumber: -1 })]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].runNumber).toBeUndefined();
    });

    it("composes locationName with street address when resolvableLocation is a real address (#907)", async () => {
      // Morgantown MH3-US actual payload: locationOneLineDesc is the venue
      // name, resolvableLocation is the full USPS-shaped address. Prefer the
      // composed "{venue}, {address}" form so the event card shows street-level
      // context, not just "Apothecary Ale House and Cafe".
      mockApiResponse([
        buildHCEvent({
          locationOneLineDesc: "Apothecary Ale House and Cafe",
          resolvableLocation: "227 Spruce Street, Morgantown, 26505-7511, WV, United States",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "mh3-wv" }));
      expect(result.events[0].location).toBe(
        "Apothecary Ale House and Cafe, 227 Spruce Street, Morgantown, 26505-7511, WV, United States",
      );
    });

    it("falls back to locationOneLineDesc when resolvableLocation is bare coordinates", async () => {
      // Tokyo H3 payload: HC couldn't geocode the meeting point so
      // resolvableLocation is a lat/lng pair, which is useless as user-facing
      // text. Use the one-line description alone.
      mockApiResponse([
        buildHCEvent({
          locationOneLineDesc: "Yamanote, Tozai lines. Waseda exit",
          resolvableLocation: "35.713482463621920, 139.704315846472870",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].location).toBe("Yamanote, Tozai lines. Waseda exit");
    });

    it("returns full address alone when locationOneLineDesc duplicates it", async () => {
      mockApiResponse([
        buildHCEvent({
          locationOneLineDesc: "227 Spruce Street, Morgantown",
          resolvableLocation: "227 Spruce Street, Morgantown, 26505-7511, WV, United States",
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "mh3-wv" }));
      expect(result.events[0].location).toBe(
        "227 Spruce Street, Morgantown, 26505-7511, WV, United States",
      );
    });

    it("composes full address for #2585 fixture (regression for #922)", async () => {
      // Live HC API payload for Tokyo H3 run #2585 ("50th Anniversary Run")
      // captured 2026-04-25. The composed string is what the merge UPDATE
      // path will write to Event.locationName once the Tokyo source re-scrapes;
      // the bug report is for stale DB rows that landed before HC started
      // returning the full resolvableLocation. See #922.
      mockApiResponse([
        buildHCEvent({
          eventNumber: 2585,
          eventName: "50th Anniversary Run",
          locationOneLineDesc: "YR Event Hall",
          resolvableLocation: "1 Chome−10−15 養老乃瀧池袋ビル 4階, Toshima City, 171-0021, Japan",
          syncLat: 35.72932,
          syncLong: 139.70899,
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].location).toBe(
        "YR Event Hall, 1 Chome−10−15 養老乃瀧池袋ビル 4階, Toshima City, 171-0021, Japan",
      );
      // Coords look real (Toshima City) — keep them.
      expect(result.events[0].latitude).toBe(35.72932);
      expect(result.events[0].longitude).toBe(139.70899);
    });

    it("drops API coords when HC's geocoder failed (#957 Ikebukuro Imperial Palace)", async () => {
      // When `resolvableLocation` is a verbatim copy of `locationOneLineDesc`,
      // HC's geocoder couldn't resolve a real address and `syncLat`/`syncLong`
      // are HC's region-default fallback (35.685, 139.751 — Imperial Palace
      // area for any un-geocoded Tokyo event). Drop the coords so the merge
      // pipeline geocodes from the place text + kennel country bias instead.
      mockApiResponse([
        buildHCEvent({
          eventNumber: 2579,
          eventName: "Ikebukuro",
          locationOneLineDesc: "Ikebukuro (Yamanote) Metropolitan exit(west exit)",
          resolvableLocation: "Ikebukuro (Yamanote) Metropolitan exit(west exit)",
          syncLat: 35.68501691,
          syncLong: 139.7514074,
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events).toHaveLength(1);
      expect(result.events[0].latitude).toBeUndefined();
      expect(result.events[0].longitude).toBeUndefined();
      // Place text still flows through so the geocoder has something to use,
      // enriched with eventCityAndCountry per #1167 so geocoding doesn't
      // fall back to a region-default pin.
      expect(result.events[0].location).toBe(
        "Ikebukuro (Yamanote) Metropolitan exit(west exit), Tokyo, Japan",
      );
      // Adapter signals the merge pipeline to bypass the existingCoords cache
      // short-circuit so previously-stored fallback pins get refreshed.
      expect(result.events[0].dropCachedCoords).toBe(true);
    });

    it("substitutes neighborhood titles + appends city to transit-prose location (#1166 + #1167)", async () => {
      // Tokyo H3 #2580 reproduction: HC returns the neighborhood as both
      // eventName and locationOneLineDesc; resolvableLocation is verbatim and
      // syncLat/Lng are HC's fallback region default. With the source seeded
      // with defaultTitle + staleTitleAliases, the adapter should substitute a
      // synthesized title AND enrich the location with city/country.
      mockApiResponse([
        buildHCEvent({
          eventNumber: 2580,
          eventName: "Akabane",
          locationOneLineDesc: "JR Keihintohoku line, Akabane station, North Exit",
          resolvableLocation: "JR Keihintohoku line, Akabane station, North Exit",
        }),
      ]);
      const result = await adapter.fetch(
        makeSource({
          cityNames: "Tokyo",
          defaultKennelTag: "tokyo-h3",
          defaultTitle: "Tokyo H3 Trail",
          staleTitleAliases: ["Ikebukuro", "Akabane", "Suidobashi"],
        }),
      );
      expect(result.events).toHaveLength(1);
      expect(result.events[0].title).toBe("Tokyo H3 Trail #2580");
      expect(result.events[0].location).toBe(
        "JR Keihintohoku line, Akabane station, North Exit, Tokyo, Japan",
      );
      expect(result.events[0].dropCachedCoords).toBe(true);
    });

    it("omits dropCachedCoords when HC's geocoder succeeded", async () => {
      // Real geocoded address — adapter must not signal cache drop, otherwise
      // every healthy HC scrape would force a redundant geocode lookup.
      mockApiResponse([
        buildHCEvent({
          locationOneLineDesc: "YR Event Hall",
          resolvableLocation: "1 Chome−10−15, Toshima City, 171-0021, Japan",
          syncLat: 35.72932,
          syncLong: 139.70899,
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].dropCachedCoords).toBeUndefined();
    });

    it("preserves API coords when resolvableLocation is bare coords (HC geocode partial success)", async () => {
      // Tokyo H3 #2578: HC has real coords in resolvableLocation (geocoded
      // the meeting point) even though the place text is descriptive. The
      // place !== resolvable check correctly leaves these coords alone.
      mockApiResponse([
        buildHCEvent({
          locationOneLineDesc: "Yamanote, Tozai lines. Waseda exit",
          resolvableLocation: "35.713482463621920, 139.704315846472870",
          syncLat: 35.71348246362192,
          syncLong: 139.70431584647287,
        }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.events[0].latitude).toBe(35.71348246362192);
      expect(result.events[0].longitude).toBe(139.70431584647287);
    });

    it("includes diagnosticContext in result", async () => {
      mockApiResponse([buildHCEvent()]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
      expect(result.diagnosticContext).toBeDefined();
      expect(result.diagnosticContext!.apiEventsReturned).toBe(1);
      expect(result.diagnosticContext!.eventsEmitted).toBe(1);
    });

    // #2626/#2569/#2553/#2550/#2539 — description enrichment via the
    // hashruns.org global-runs join.
    describe("description enrichment (#2626 group)", () => {
      it("joins the description onto the matching event by PublicEventId", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockDescriptionsResponse([
          { PublicEventId: "evt-1", EventDescription: "OnOn: Kemnay Skate Park" },
        ]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
        expect(result.events[0].description).toBe("OnOn: Kemnay Skate Park");
        expect(result.diagnosticContext!.descriptionsIndexed).toBe(1);
      });

      it("scrubs PII from the joined description before storing it", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockDescriptionsResponse([
          {
            PublicEventId: "evt-1",
            EventDescription: "Hare-line: 808-225-5465. Email hare@example.com",
          },
        ]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
        expect(result.events[0].description).toBe(
          "Hare-line: [redacted]. Email [redacted]",
        );
      });

      it("preserves (undefined) when no matching global-runs row exists — 'not found' is not 'blank'", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockDescriptionsResponse([
          { PublicEventId: "some-other-event", EventDescription: "Unrelated" },
        ]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
        expect(result.events[0].description).toBeUndefined();
      });

      it("leaves description undefined (not null) when the enrichment fetch fails — non-fatal", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockSafeFetch.mockResolvedValueOnce({ ok: false, status: 500 } as never);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
        // Primary scrape still succeeds — the description miss is not a scrape error.
        expect(result.errors).toHaveLength(0);
        expect(result.events).toHaveLength(1);
        expect(result.events[0].description).toBeUndefined();
        expect(result.diagnosticContext!.descriptionFetchError).toBeDefined();
      });

      it("explicitly clears (null) when the row is found but the description is empty/whitespace-only", async () => {
        // Tri-state fix: a FOUND row with a blank description is a positive
        // signal from the source ("no note (any more) for this event"), not
        // an absence of information — must clear a stale existing value.
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockDescriptionsResponse([{ PublicEventId: "evt-1", EventDescription: "   " }]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3" }));
        expect(result.events[0].description).toBeNull();
      });
    });

    // Nov 2026 HC defect sweep: fields joined from the global-runs row.
    describe("global-runs enrichment: price and address (#2944, #3060, #2981)", () => {
      const mockGlobalRow = (row: Partial<HCGlobalRun>) =>
        mockDescriptionsResponse([{ PublicEventId: "evt-1", ...row }]);

      it("sets cost from the member price in HC's currency template", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockGlobalRow({ EventPriceForMembers: 5, CurrencySymbol: "£^", DigitsAfterDecimal: 2 });
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "da2b" }));
        expect(result.events[0].cost).toBe("£5");
      });

      it("leaves cost undefined for a zero price (unset as often as free)", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "evt-1" })]);
        mockGlobalRow({ EventPriceForMembers: 0, CurrencySymbol: "£^" });
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "da2b" }));
        expect(result.events[0].cost).toBeUndefined();
      });

      it("uses the hashruns.org street and city when getEvents gives only a pin (#2981 Abuja #817)", async () => {
        mockApiResponse([
          buildHCEvent({
            publicEventId: "evt-1",
            locationOneLineDesc: "Fruity colours",
            resolvableLocation: "9.031489704359897, 7.450161807738895",
            eventCityAndCountry: "Abuja, Nigeria",
            syncLat: 9.031489704359897,
            syncLong: 7.450161807738895,
          }),
        ]);
        mockGlobalRow({ LocationStreet: "Independence Avenue", LocationCity: "Abuja", LocationCountry: "Nigeria" });
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "abujah3" }));
        expect(result.events[0].location).toBe("Fruity colours, Independence Avenue, Abuja, Nigeria");
        // HC's pin is a real geocode here, so it stays.
        expect(result.events[0].latitude).toBeCloseTo(9.0315, 3);
      });

      it("adds no address when the place text already names the street (Barbados)", async () => {
        mockApiResponse([
          buildHCEvent({
            publicEventId: "evt-1",
            locationOneLineDesc: "Isolation Road Saint Andrew",
            resolvableLocation: "13.2, -59.5",
          }),
        ]);
        mockGlobalRow({ LocationStreet: "Isolation Road", LocationCity: "Saint Andrew", LocationCountry: "Barbados" });
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "barbados-h3" }));
        expect(result.events[0].location).toBe("Isolation Road Saint Andrew");
      });

      it("repairs a doubly encoded street from the feed", async () => {
        mockApiResponse([
          buildHCEvent({ publicEventId: "evt-1", locationOneLineDesc: "Sportplatz", resolvableLocation: "49.4, 7.6" }),
        ]);
        mockGlobalRow({ LocationStreet: "TalstraÃ\u009fe 17", LocationCity: "Kaiserslautern" });
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "krashh3" }));
        expect(result.events[0].location).toBe("Sportplatz, Talstraße 17, Kaiserslautern");
      });

      it("keeps getEvents' own address when it has one", async () => {
        mockApiResponse([
          buildHCEvent({
            publicEventId: "evt-1",
            locationOneLineDesc: "Iron Horse Tavern",
            resolvableLocation: "140 High Street, Morgantown, WV, United States",
          }),
        ]);
        mockGlobalRow({ LocationStreet: "Other Street", LocationCity: "Elsewhere" });
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "mh3-wv" }));
        expect(result.events[0].location).toBe("Iron Horse Tavern, 140 High Street, Morgantown, WV, United States");
      });
    });

    it("re-synthesizes a title equal to the venue even when both carry a line break", async () => {
      mockApiResponse([
        buildHCEvent({ eventName: "Azabu\njuban", locationOneLineDesc: "Azabu\njuban", eventNumber: 2591 }),
      ]);
      const result = await adapter.fetch(makeSource({ defaultKennelTag: "tokyo-h3", defaultTitle: "Tokyo H3" }));
      expect(result.events[0].title).toBe("Tokyo H3 #2591");
    });

    describe("uncounted runs (#3116 YH3 AGPU weekend)", () => {
      it("drops the run number and numbered fallback title of an uncounted run", async () => {
        mockApiResponse([
          buildHCEvent({ kennelUniqueShortName: "YH3", eventNumber: 2195, isCountedRun: 0, eventName: "Yorkshire H3 AGPU weekend" }),
          buildHCEvent({ publicEventId: "e2", kennelUniqueShortName: "YH3", eventNumber: 2196, isCountedRun: 0, eventName: "" }),
        ]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "yh3", defaultTitle: "Yorkshire H3" }));
        expect(result.events[0]).toMatchObject({ runNumber: null, title: "Yorkshire H3 AGPU weekend" });
        // No "Yorkshire H3 #2196": merge synthesizes an unnumbered default instead.
        expect(result.events[1]).toMatchObject({ runNumber: null, title: undefined });
      });

      it("treats a title that only repeats an uncounted run's number as stale", async () => {
        mockApiResponse([buildHCEvent({ eventNumber: 2195, isCountedRun: 0, eventName: "#2195" })]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "yh3", defaultTitle: "Yorkshire H3" }));
        expect(result.events[0]).toMatchObject({ runNumber: null, title: undefined });
      });

      it("keeps the number of a counted run", async () => {
        mockApiResponse([buildHCEvent({ eventNumber: 2214, isCountedRun: 1 })]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "yh3" }));
        expect(result.events[0].runNumber).toBe(2214);
      });
    });

    describe("start time (#3071 Lyon H3 #29)", () => {
      it("treats HC's 00:00 as no time set (explicit clear)", async () => {
        mockApiResponse([buildHCEvent({ eventStartDatetime: "2026-11-22T00:00:00", eventName: "Beaujolais Hangover run" })]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "lh3-fr" }));
        expect(result.events[0].startTime).toBeNull();
        expect(result.events[0].date).toBe("2026-11-22");
      });

      it("keeps 00:00 for a run named as a midnight run, and any other time", async () => {
        mockApiResponse([
          buildHCEvent({ eventStartDatetime: "2026-07-10T00:00:00", eventName: "Official Midnight Nekkid R*n" }),
          buildHCEvent({ publicEventId: "e2", eventStartDatetime: "2026-11-11T23:11:00", eventName: "Reverse 7-11" }),
        ]);
        const result = await adapter.fetch(makeSource({ defaultKennelTag: "lh3-fr" }));
        expect(result.events.map((e) => e.startTime)).toEqual(["00:00", "23:11"]);
      });
    });

    describe("sourceUrl: the run's own page", () => {
      const TOKYO = { defaultKennelTag: "tokyo-h3" };
      const codeRow = (PublicEventId: string, ShortCode: string) => ({ PublicEventId, KennelSlug: "TH3", ShortCode });

      // A /<kennel>/<runNumber> page is a number slot: inserting a run
      // renumbers the later ones, so the stored link showed a different run.
      it("keeps a run's link when the kennel renumbers it", async () => {
        const urlFor = async (eventNumber: number) => {
          mockApiResponse([buildHCEvent({ publicEventId: "xmas", eventNumber })]);
          mockDescriptionsResponse([codeRow("xmas", "CEBLYJ")]);
          return (await adapter.fetch(makeSource(TOKYO))).events[0].sourceUrl;
        };
        const before = await urlFor(2611);
        expect(before).toBe("https://www.hashruns.org/TH3/CEBLYJ");
        expect(await urlFor(2612)).toBe(before);
      });

      it.each([
        { label: "a social (eventNumber 0)", event: { eventNumber: 0 }, config: TOKYO },
        { label: "an uncounted run that reuses a number", event: { isCountedRun: 0 }, config: TOKYO },
        { label: "a suppressRunNumber kennel", event: {}, config: { ...TOKYO, suppressRunNumber: true } },
      ])("links $label to its own page too", async ({ event, config }) => {
        mockApiResponse([buildHCEvent({ publicEventId: "e1", ...event })]);
        mockDescriptionsResponse([codeRow("e1", "ENTTRJ")]);
        const result = await adapter.fetch(makeSource(config));
        expect(result.events[0].sourceUrl).toBe("https://www.hashruns.org/TH3/ENTTRJ");
      });

      // Undefined preserves the stored link; a number URL would replace it.
      it("emits no sourceUrl when hashruns.org can't be read or doesn't list the run", async () => {
        mockApiResponse([buildHCEvent({ publicEventId: "e1" })]);
        mockSafeFetch.mockResolvedValueOnce({ ok: false, status: 500 } as never);
        expect((await adapter.fetch(makeSource(TOKYO))).events[0].sourceUrl).toBeUndefined();

        mockApiResponse([buildHCEvent({ publicEventId: "e1" })]);
        mockDescriptionsResponse([codeRow("other", "MQLAXN")]);
        expect((await adapter.fetch(makeSource(TOKYO))).events[0].sourceUrl).toBeUndefined();
      });
    });
  });
});

describe("Nov 2026 audit title patterns (#2793, #2817)", () => {
  const seedConfig = (name: string) =>
    SOURCES.find((s) => s.name === name)?.config as unknown as HarrierCentralConfig;

  it.each([
    ["Run#680: April-born Birthday Run", 680, "April-born Birthday Run"],
    ["RUN 815 - Treasure Hunt Run", 815, "Treasure Hunt Run"],
    ["Run 816: Halloween/Cocktober Buns Beerday Run.", 816, "Halloween/Cocktober Buns Beerday Run."],
    ["Run#684", 684, "Abuja H3 Trail #684"],
    ["Miscreant Run", 700, "Miscreant Run"],
  ])("Abuja: %s", (eventName, runNumber, expected) => {
    expect(applyTitleFallback(eventName, runNumber, seedConfig("Abuja H3 Harrier Central"))).toBe(expected);
  });

  it.each([
    ["UN#728 Slam Dranks", 728, "Slam Dranks"],
    ["UN #727 Hash Pool Party", 727, "Hash Pool Party"],
    ["UN #738 - Trail", 738, "Trail"],
  ])("Big Lik: %s", (eventName, runNumber, expected) => {
    expect(applyTitleFallback(eventName, runNumber, seedConfig("Big Lik H3 Harrier Central"))).toBe(expected);
  });
});

describe("composeHcLocationWithUrl: a maps link without its scheme (#3919)", () => {
  it("is a link, not a venue", () => {
    expect(composeHcLocationWithUrl("maps.app.goo.gl/AbC123", "Example Street 7, Blauwgrond, Suriname")).toEqual({
      location: "Example Street 7, Blauwgrond, Suriname",
      locationUrl: "https://maps.app.goo.gl/AbC123",
    });
  });

  it("leaves a venue that only mentions one alone", () => {
    expect(composeHcLocationWithUrl("Pub, maps.app.goo.gl/AbC123", undefined)).not.toHaveProperty("locationUrl", "https://maps.app.goo.gl/AbC123");
  });
});
