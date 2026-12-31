import { describe, it, expect, vi } from "vitest";
import {
  extractRunNumber,
  extractTitle,
  stripDatePrefix,
  extractTitleFromDescription,
  extractWhatFieldFromDescription,
  parseInlineHareline,
  applyInlineHarelineBackfill,
  extractLocationFromDescription,
  extractTimeFromDescription,
  extractLooseTimeFromDescription,
  extractTimeFromTitle,
  extractCostFromDescription,
  buildRawEventFromGCalItem,
  normalizeGCalDescription,
  GoogleCalendarAdapter,
  dedupGCalEvents,
  clearTemplateRunNumbers,
  extractRunDescriptorTheme,
  splitTimedSummaryHareLocation,
  stripGluedDescriptionEcho,
  looksLikeHareName,
  compileSourceConfigPatterns,
} from "./adapter";
import { compilePatterns, isThemelessPlaceholderTitle } from "../utils";
import { compileKennelPatterns } from "../kennel-patterns";
import type { RawEventData } from "../types";
import { SOURCES } from "../../../prisma/seed-data/sources";

// ── Boston Hash Calendar multi-kennel routing via seed config (#789) ──

describe("Boston Hash Calendar multi-kennel routing (#789)", () => {
  const bostonSource = SOURCES.find((s) => s.name === "Boston Hash Calendar");
  if (!bostonSource?.config) throw new Error("Boston Hash Calendar seed config missing");
  const config = bostonSource.config as { kennelPatterns: [string, string][] };

  it.each([
    // [summary, expected kennelTag, description]
    ["Boston Moom", "bos-moon", "'Boston Moom' typo (not 'Boston Moon')"],
    ["Taco Marathon Pre-Pre-Pre-Prelube", "pink-taco", "'Taco' without 'Pink' prefix"],
    ["Moon Marathon Pre-Pre Lube", "bos-moon", "'Moon' as solo token"],
    ["Beantown #276", "beantown", "Beantown"],
    ["BH3 #2781", "boh3", "plain Boston H3 run"],
    ["Boston Ball Buster #123", "bobbh3", "Ball Buster"],
    ["BoBBH3: Run Name", "bobbh3", "BoBBH3 abbrev"],
    ["B3H4 Run", "bobbh3", "B3H4 abbrev"],
    ["ZigZag #42", "zigzag", "ZigZag (issue #789 — previously absorbed by boh3)"],
    ["Zig Zag Trail", "zigzag", "Zig Zag spaced"],
    ["ZigZag Full Moon Run", "zigzag", "ZigZag wins over Full Moon (ordering before bos-moon)"],
    ["E4B #22", "e4b", "E4B (issue #789 — previously absorbed by boh3)"],
    ["Eager 4 Beaver hash", "e4b", "Eager 4 Beaver full name"],
  ])("routes %j → %s (%s)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00-04:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });

  it("unmatched titles pass summary through as kennelTag (distinct UNMATCHED_TAGS alerts, #789)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "AGM Planning Meeting", start: { dateTime: "2026-04-15T19:00:00-04:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe("AGM Planning Meeting");
  });
});

// ── Corpus Christi area multi-kennel routing via seed config (#2046 follow-up) ──

describe("Corpus Christi area calendar multi-kennel routing", () => {
  const ccSource = SOURCES.find((s) => s.name === "Corpus Christi H3 Calendar");
  if (!ccSource?.config) throw new Error("Corpus Christi H3 Calendar seed config missing");
  const config = ccSource.config as { kennelPatterns: [string, string][]; defaultKennelTag: string };

  it.each([
    // [summary, expected kennelTag, description]
    ["BALH3 - Trail #988", "balh3", "Bay Area Larrikins prefixed"],
    ['BALH3 - "The Great Gaspy" Hash', "balh3", "BALH3 themed"],
    ["Bay Area Larrikin", "balh3", "Bay Area Larrikins full name"],
    ["CBH3-4th Anal Bikini R*n", "cbh3-cc", "Coastal Bend (collision-safe code)"],
    ["CBH3", "cbh3-cc", "bare CBH3"],
    ["CBH3 - Beach Trail", "cbh3-cc", "CBH3 with suffix"],
    ["C2H3 Trail #485", "c2h3", "Corpus Christi prefixed"],
    ["C2H3-#503", "c2h3", "C2H3 dash-number"],
    ["Corpus Christi Hash house Harriers presents", "c2h3", "Corpus Christi full name"],
    ["Cinco de Mayo May Trail", "c2h3", "prefix-less owner trail → default"],
  ])("routes %j → %s (%s)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });
});

// ── Colorado H3 Aggregator multi-kennel routing via seed config (#850) ──

describe("Colorado H3 Aggregator multi-kennel routing (#850)", () => {
  const coSource = SOURCES.find((s) => s.name === "Colorado H3 Aggregator Calendar");
  if (!coSource?.config) throw new Error("Colorado H3 Aggregator seed config missing");
  const config = coSource.config as { kennelPatterns: [string, string][] };

  it.each([
    ["Boulder H3 #968", "bh3-co", "Boulder H3 full name"],
    ["BH3 Trail #123", "bh3-co", "BH3 abbrev"],
    ["MiHiHuHa #341", "mihi-huha", "MiHiHuHa"],
    ["MiHiHUHa #598: A Four Blondes Trail", "mihi-huha", "MiHiHUHa case variant"],
    ["Mile High Humpin Hash", "mihi-huha", "full name variant"],
    ["Denver H3 Trail #1109", "dh3-co", "Denver H3 full name"],
    ["DH3 #456", "dh3-co", "DH3 abbrev"],
  ])("routes %j → %s (%s)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00-06:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });

  it.each([
    "CUM presents DUMP",
    "BASH #50",
    "Steamboat Springs Skash 2026",
    "DP #69 at Cerebral Brewing",
  ])("unmatched %j passes summary through (distinct UNMATCHED_TAGS alerts, #850)", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00-06:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(summary);
  });
});

// ── Memphis H3 Google Calendar — GyNO sister-kennel routing (#1954) ──

describe("Memphis H3 Google Calendar — GyNO routing (#1954)", () => {
  const memphisSource = SOURCES.find((s) => s.name === "Memphis H3 Google Calendar");
  if (!memphisSource?.config) throw new Error("Memphis H3 Google Calendar seed config missing");
  const config = memphisSource.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it.each([
    // The GyNO pattern is listed first so it wins over the generic Memphis
    // pattern (most-specific-wins ordering, cf. LVH3 #1479).
    ["GyNO H3 - Harriette Happy Hour!", "gynoh3", "GyNO sister-kennel event"],
    ["GyNO H3 #45", "gynoh3", "GyNO with run number"],
    ["MH3 #1234", "mh3-tn", "Memphis abbrev"],
    ["Memphis Thirstday Trail", "mh3-tn", "Memphis full name"],
  ])("routes %j → %s (%s)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-06-04T18:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });
});

// ── Princeton NJ Hash Calendar — placeholder title substitution (#1934) ──

describe("Princeton NJ Hash Calendar — title from SUMMARY (#2125, reverses #1934)", () => {
  const princetonSource = SOURCES.find((s) => s.name === "Princeton NJ Hash Calendar");
  if (!princetonSource?.config) throw new Error("Princeton NJ Hash Calendar seed config missing");
  const config = princetonSource.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it("surfaces the real GCal SUMMARY as the title (no staleTitleAliases substitution)", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Regular Hash Day, 2nd Sunday, detail cuming",
        start: { dateTime: "2026-06-14T14:00:00-04:00" },
        status: "confirmed",
      },
      config,
    );
    expect(result?.kennelTags[0]).toBe("princeton-h3");
    expect(result?.title).toBe("Regular Hash Day, 2nd Sunday, detail cuming");
  });

  it("still routes MDL Hash events to princeton-h3 with their own title", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "MDL Hash (4th Sunday except when it is 3rd Sunday or other)",
        start: { dateTime: "2026-06-28T14:00:00-04:00" },
        status: "confirmed",
      },
      config,
    );
    expect(result?.kennelTags[0]).toBe("princeton-h3");
    expect(result?.title).toContain("MDL Hash");
  });

  it("does not route unmatched Summit/Rumson placeholder events to princeton-h3 (defaultKennelTag: null)", () => {
    // With kennelPatterns set + a null default, an unmatched summary passes
    // through verbatim as its own tag (kennel resolution then drops it
    // downstream — no Princeton attribution).
    const result = buildRawEventFromGCalItem(
      {
        summary: "Summit H3 placeholder",
        start: { dateTime: "2026-06-21T14:00:00-04:00" },
        status: "confirmed",
      },
      config,
    );
    // Passes through verbatim (not dropped, not rerouted to princeton-h3);
    // downstream kennel resolution is what drops it.
    expect(result).not.toBeNull();
    expect(result!.kennelTags[0]).toBe("Summit H3 placeholder");
  });
});

// ── MoA2H3 Google Calendar sister-kennel handling (#1738, Option A) ──

describe("MoA2H3 Google Calendar — sister kennels silently skipped, owned by their own sources (#1738)", () => {
  const moaSource = SOURCES.find((s) => s.name === "MoA2H3 Google Calendar");
  if (!moaSource?.config) throw new Error("MoA2H3 Google Calendar seed config missing");
  const config = moaSource.config as {
    silentlySkipPatterns?: { pattern: string; field?: string }[];
    kennelPatterns?: unknown;
    defaultKennelTag?: string;
  };

  it("does NOT own demon-h3/glh3 — only moa2h3 in kennelCodes (no reconcile over sister kennels)", () => {
    // Routing sisters through MoA2H3 (the reverted Option B) made its reconcile
    // cancel demon-h3/glh3's own legitimate runs. They're silently skipped here
    // and surfaced by their own sources instead.
    expect(moaSource.kennelCodes).toEqual(["moa2h3"]);
    expect(config.kennelPatterns).toBeUndefined();
  });

  it("silently skips the DeMon/GLH3 sister-event summaries", () => {
    // Field must target the title — a misconfig (e.g. "location") would let the
    // sister summaries through and re-introduce SOURCE_KENNEL_MISMATCH noise.
    expect(config.silentlySkipPatterns?.length).toBeGreaterThan(0);
    expect(config.silentlySkipPatterns?.every((p) => (p.field ?? "title") === "title")).toBe(true);
    const patterns = (config.silentlySkipPatterns ?? []).map((p) => new RegExp(p.pattern));
    const skips = (s: string) => patterns.some((re) => re.test(s));
    expect(skips("DeMonH3 - Belle Isle Be Damned")).toBe(true);
    expect(skips("DeMon H3 Monday Run")).toBe(true);
    expect(skips("GLH3 HashMas")).toBe(true);
    expect(skips("Greater Lansing H3 Holiday Trail")).toBe(true);
    expect(skips("MoA2H3 Red Dress Run")).toBe(false);
  });

  it("bumps demon-h3 + glh3 scrapeDays to 365 so each owns its own calendar", () => {
    for (const name of ["DeMon H3 Google Calendar", "GLH3 Google Calendar"]) {
      const src = SOURCES.find((s) => s.name === name);
      expect(src?.scrapeDays).toBe(365);
    }
  });
});

// ── Richmond H3 Google Calendar — shared-calendar leak (#2180) ──

describe("Richmond H3 Google Calendar — RH3-only whitelist (#2180)", () => {
  const rvaSource = SOURCES.find((s) => s.name === "Richmond H3 Google Calendar");
  if (!rvaSource?.config) throw new Error("Richmond H3 Google Calendar seed config missing");
  const config = rvaSource.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it("only links rvah3 — sisters are served by the Meetup source", () => {
    expect(rvaSource.kennelCodes).toEqual(["rvah3"]);
    expect((config as { strictKennelRouting?: boolean }).strictKennelRouting).toBe(true);
  });

  it.each([
    ["RH3 trail #1599 - You’re gonna die, we're following Tinder!", "RH3 trail w/ run number"],
    ["RH3 trail", "bare RH3 trail"],
    ["RH3 trail. Special start time.", "RH3 trail with note"],
    ["RH3 Medley of Mud #3", "RH3 themed trail"],
  ])("routes RH3 event %j → rvah3 (%s)", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-05-25T13:00:00-04:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe("rvah3");
  });

  it.each([
    ["BIBH3: they're all food!", "Belle Isle Babes sister"],
    ["BIB trail", "BIB sister"],
    ["Chain Gang", "Chain Gang sister"],
    ["TMFMH3", "Titanic Memorial FM sister"],
    ["CHHH trail", "CHHH sister"],
    ["FAKE HASH #12673: Test Trail 101", "test/junk entry polluting Latest Run"],
  ])("drops non-RH3 event %j (%s)", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2025-10-26T21:00:00-04:00" }, status: "confirmed" },
      config,
    );
    expect(result).toBeNull();
  });
});

// ── BJH3 Google Calendar timezone normalization (#775) ──

describe("BJH3 Google Calendar — El Paso (Mountain) timezone normalization (#775)", () => {
  const bjSource = SOURCES.find((s) => s.name === "BJH3 Google Calendar");
  if (!bjSource?.config) throw new Error("BJH3 Google Calendar seed config missing");
  const config = bjSource.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it("pins the El Paso IANA zone in the seed config", () => {
    expect((config as { timezone?: string }).timezone).toBe("America/Denver");
  });

  it("normalizes a UTC dateTime authored elsewhere to El Paso wall-clock (the Turkey Puke EST outlier)", () => {
    // 2025-11-28 (MST, UTC-7): 19:00Z → 12:00 local; 21:00Z → 14:00 local.
    const result = buildRawEventFromGCalItem(
      {
        summary: "EPH3 Turkey Puke Hash",
        start: { dateTime: "2025-11-28T19:00:00Z" },
        end: { dateTime: "2025-11-28T21:00:00Z" },
        status: "confirmed",
      },
      config,
    );
    expect(result?.kennelTags[0]).toBe("bjh3");
    expect(result?.startTime).toBe("12:00");
    expect(result?.endTime).toBe("14:00");
  });
});

// ── Denver H3 Google Calendar cross-post routing (#1649) ──

describe("Denver H3 Google Calendar — cross-post routing (#1649)", () => {
  const dhSource = SOURCES.find((s) => s.name === "Denver H3 Google Calendar");
  if (!dhSource?.config) throw new Error("Denver H3 Google Calendar seed config missing");
  const config = dhSource.config as {
    kennelPatterns: [string, string][];
    defaultKennelTag: string;
  };

  it.each([
    // Cross-posted BH3 events must route to bh3-co, not Denver
    ["BH3 #969 12th Anal Toga Hash", "bh3-co", "BH3 cross-post (#1649 root cause)"],
    ["Boulder H3 #970 Memorial Trail", "bh3-co", "Boulder H3 full name cross-post"],
    // Cross-posted MiHiHuHa events route to mihi-huha
    ["MiHiHuHa #599 Trail", "mihi-huha", "MiHiHuHa cross-post"],
    // True Denver events fall through to defaultKennelTag
    ["Tuesday Trail", "dh3-co", "fallback to default for unmatched titles"],
    ["DH3 #1109", "dh3-co", "Denver own runs"],
    // Anchored patterns — mid-summary mentions of sister-kennel names must
    // NOT mis-route. "Boulder H3" inside a Denver event description stays
    // attributed to Denver.
    ["DH3 #1110 visiting Boulder H3 area for joint trail", "dh3-co", "mid-summary 'Boulder H3' stays Denver"],
    ["DH3 trail with MiHiHuHa friends joining", "dh3-co", "mid-summary 'MiHiHuHa' stays Denver"],
    // Compound-token boundary — "BH3FM" / "BH3rd" must NOT match BH3.
    ["BH3FM #5 Full Moon", "dh3-co", "BH3FM compound token does not match BH3"],
  ])("routes %j → %s (%s)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-05-25T09:00:00-06:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });
});

// ── Oregon Hashing Calendar multi-kennel co-host pattern (#1023 step 4 / #991) ──

describe("Oregon Hashing Calendar multi-kennel routing (#1023 step 4)", () => {
  const oregonSource = SOURCES.find((s) => s.name === "Oregon Hashing Calendar");
  if (!oregonSource?.config) throw new Error("Oregon Hashing Calendar seed config missing");
  const config = oregonSource.config as { kennelPatterns: [string, string | string[]][]; defaultKennelTag: string };

  it("emits BOTH kennels when title mentions Cherry City + OH3 (the joint inaugural — #991)", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Cherry City H3 #1 / OH3 # 1340",
        start: { dateTime: "2025-07-12T18:30:00-07:00" },
        status: "confirmed",
      },
      config,
    );
    // Multi-kennel pattern fires before the single-tag patterns and
    // returns both as co-hosts.
    expect(result?.kennelTags).toEqual(["cch3-or", "oh3"]);
  });

  it.each([
    "Saturday Oct 9th OH3 # 1207 Fucked Bi Tree!",
    "Wednesday OCT 20th OH3 #1208 Full Moon/Hump Hash combo Quarentini Houdini!",
    "#1157 OH3 Fucked Bi Tree",
    "XXX-MAS IN JULY PH4 #1113 / OH3 #1235 Full Moon Combo Hash!",
  ])("routes date-prefixed / run-first OH3 title %j to oh3", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2021-10-09T12:30:00-07:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["oh3"]);
  });

  it("keeps TGIF/OH3 joint pub crawls on tgif", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "TGIF OH3 #1302 Full Moon at The Bear Paw!", start: { dateTime: "2024-06-21T18:30:00-07:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["tgif"]);
  });

  it("emits a single tag for OH3-only titles (single-tag pattern still wins)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "OH3 #1342: Wednesday Trail", start: { dateTime: "2025-07-23T18:30:00-07:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["oh3"]);
  });

  it("emits a single tag for Cherry City-only titles", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Cherry City H3 #2", start: { dateTime: "2025-08-10T18:30:00-07:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["cch3-or"]);
  });

  it("emits a single tag for TGIF-only titles", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "TGIF Pubcrawl", start: { dateTime: "2025-08-15T18:30:00-07:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["tgif"]);
  });

  // #1867 used to drop Kahuna cross-posts via skipPatterns. Since the Nov 2026
  // sibling-routing change they route to okh3 instead (merge dedupes against
  // Kahuna's own calendar by kennel+date). Any remaining seed skipPatterns are
  // still compiled and passed so these cases mirror production.
  const skipCfg = oregonSource.config as { skipPatterns?: string[] };
  const compiledSkipPatterns = compilePatterns(skipCfg.skipPatterns ?? [], "i");

  it.each([
    "Kahuna H3 #815 w/ Deaf Dick.",
    "Kahuna pick up hash!",
    "Kahuna Revival #??? - Amazon.cum!",
    "Kah-Two-Na",
    "Katuna: Hate Crime",
    "Ka-Three-Na H3 - Gayzelle",
  ])("routes Kahuna cross-post %j to okh3", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2025-07-07T18:30:00-07:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result?.kennelTags).toEqual(["okh3"]);
  });

  it("does NOT skip a joint trail led by the local kennel (anchored)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "OH3 Full Moon #1336 / Kahuna Combo", start: { dateTime: "2025-06-11T18:30:00-07:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result?.kennelTags).toEqual(["oh3"]);
  });

  it.each([
    "SWH3#  - More Detrails to Follow",
    "SWH3 # - More Detrails to Follow",
  ])("skips the SWH3 placeholder %j", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2018-04-21T12:00:00-07:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result).toBeNull();
  });

  it("still routes a detailed SWH3 run to swh3-or", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "SWH3 #60 - 6TH ANALVERSARY", start: { dateTime: "2018-04-07T12:00:00-07:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result?.kennelTags).toEqual(["swh3-or"]);
  });

  it("still routes the Cherry City + OH3 joint inaugural to both with skip patterns active", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Cherry City H3 #1 / OH3 # 1340", start: { dateTime: "2025-07-12T18:30:00-07:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result?.kennelTags).toEqual(["cch3-or", "oh3"]);
  });
});

// ── GCal adapter with no config returns empty tag (no Boston fallback) ──

describe("resolveKennelTagFromSummary with no config", () => {
  it("passes summary through as kennelTag when source has no config (removed silent boh3 fallback)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Some Random Event", start: { dateTime: "2026-04-15T19:00:00-04:00" }, status: "confirmed" },
      null,
    );
    expect(result?.kennelTags[0]).toBe("Some Random Event");
  });
});

// ── #2461 Whoreman — unmatched community specials route to the host kennel ──

describe("Whoreman H3 — unmatched community specials route to wasatch-h3 (#2461)", () => {
  const src = SOURCES.find((s) => s.name === "Whoreman H3 Calendar");
  if (!src?.config) throw new Error("Whoreman H3 Calendar seed config missing");
  const config = src.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it.each([
    "White Trash American Penis - a Whoreman Campout",
    "easter trail",
    "World Peace Through Beer",
    "Missionary Position Bash #67",
    "CC Celebration Of Life    WH3 #1096",
    "Two Pumps 7th ANAuaL Leggings Trail",
  ])("routes unmatched Whoreman-calendar special %j to wasatch-h3", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-08-15T18:00:00-06:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["wasatch-h3"]);
  });

  it.each([
    ["LDSH3 # 634", "lds-h3"],
    ["SLOSH Trail #5", "slosh-h3"],
    ["SL,UT-D #177 - Buck Moon", "slut-h3"],
    ["wasatch#1152", "wasatch-h3"],
  ])("still routes the kennel-prefixed title %j to %s", (summary, tag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-08-15T18:00:00-06:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual([tag]);
  });
});

// ── #2281 Aloha — "Full Moon" title variants route to fool-moon-h3 ──

describe("Aloha H3 — Full Moon title variants route to fool-moon-h3 (#2281)", () => {
  const src = SOURCES.find((s) => s.name === "Aloha H3 Google Calendar");
  if (!src?.config) throw new Error("Aloha H3 Google Calendar seed config missing");
  const config = src.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it.each([
    "Hawaii Full Moon H3 Run #380 - The Full Hunter Moon Hash",
    "Hawai‘i Full Moon H3 Run #381 - The Full Beaver Moon Hash",
    "Hawaii Full Moon Hash #329 - The Christmas Full Moon Hash",
    "Hawaii Full Moon Run #319 - The March New Moon Hash",
    "Full Moon Hash ",
    "Full Moon #410",
    "HFMH3 Run #300",
    "Fool Moon H3 #409",
  ])("routes %j to fool-moon-h3", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-05-31T18:30:00-10:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["fool-moon-h3"]);
  });

  it("keeps PHH-prefixed co-hosted full-moon events on phh-hi (PHH ordered first)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "PHH - Full Moon H3 - First Trail of the Year", start: { dateTime: "2026-01-03T18:30:00-10:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["phh-hi"]);
  });

  it("keeps Pau Hana Hui socials on phh-hi even when they mention full moon", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Pau Hana Hui Frisky Full Moon", start: { dateTime: "2026-02-13T17:00:00-10:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["phh-hi"]);
  });

  it("does not misroute a plain AH3 run to fool-moon-h3", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "AH3 #1833 - Ala Moana - Some Hare", start: { dateTime: "2026-03-01T16:00:00-10:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags).toEqual(["ah3-hi"]);
  });
});

// ── #2442 Voodoo — bare " by <hares>" suffix stripped from the title ──

describe("Voodoo H3 — bare 'by' hare suffix stripped from title (#2442)", () => {
  const src = SOURCES.find((s) => s.name === "Voodoo H3 Google Calendar");
  if (!src?.config) throw new Error("Voodoo H3 Google Calendar seed config missing");
  const config = src.config as Parameters<typeof buildRawEventFromGCalItem>[1];
  const cfg = src.config as { titleStripPatterns?: string[] };
  const compiledTitleStripPatterns = compilePatterns(cfg.titleStripPatterns ?? [], "i");

  it("strips the bare ' by <hares>' variant (#1044)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Voodoo Trail #1044 by YMBJ", start: { dateTime: "2026-07-10T19:00:00-05:00" }, status: "confirmed" },
      config,
      { compiledTitleStripPatterns },
    );
    expect(result?.title).toBe("Voodoo Trail #1044");
  });

  it("still strips the 'hared by <hares>' variant (regression, global TITLE_HARED_BY_RE)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Voodoo Trail #1045 hared by Tits Don't Fit", start: { dateTime: "2026-07-17T19:00:00-05:00" }, status: "confirmed" },
      config,
      { compiledTitleStripPatterns },
    );
    expect(result?.title).toBe("Voodoo Trail #1045");
  });
});

// ── #3247 Melbourne City H3 — a parenthetical the source strips is never the hare ──

describe("Melbourne City H3 — decoration parentheticals are not hares (#3247)", () => {
  const { config, compiled } = seedGCal("Melbourne City H3 Google Calendar");
  const build = (summary: string, location = "Huzzah, Glen Iris", opts = compiled) =>
    buildRawEventFromGCalItem(
      { summary, location, start: { dateTime: "2026-12-17T18:30:00+11:00" }, status: "confirmed" },
      config,
      opts,
    );

  it.each([
    ["Run 178, City Hash House Harriers (Melbourne)", "", 178], // merge writes "… Trail #178"
    ["Race the Tram, 5th annual (Run 188)", "Race the Tram, 5th annual", 188],
    ["City Hash Run 134", "City Hash Run 134", 134],
  ])("%s has no hare", (summary, title, runNumber) => {
    const result = build(summary);
    expect(result?.hares).toBeUndefined();
    expect(result).toMatchObject({ title, runNumber, kennelTags: ["melbourne-city-h3"] });
  });

  it("still reads a real hare in the same spot", () => {
    expect(build("Run 175, City Hash House Harriers (GooseHole)")).toMatchObject({
      hares: "GooseHole", runNumber: 175, location: "Huzzah, Glen Iris",
    });
  });

  it("drops a dotted T.B.D. venue", () => {
    expect(build("Run 175, City Hash House Harriers (GooseHole)", "T.B.D.")?.location).toBeUndefined();
  });

  it("leaves a bare run label in the title when the source has no strip for it", () => {
    const memphis = seedGCal("Memphis H3 Google Calendar");
    const result = buildRawEventFromGCalItem(
      { summary: "Anything But a Vessel Hash (Trail 1382)", start: { dateTime: "2026-07-11T14:00:00-05:00" }, status: "confirmed" },
      memphis.config,
      memphis.compiled,
    );
    expect(result?.hares).toBeUndefined();
    expect(result?.title).toBe("Anything But a Vessel Hash (Trail 1382)");
  });

  it("keeps the hare when a pattern strips more than the parenthetical", () => {
    const tail = { ...compiled, compiledTitleStripPatterns: [/\s+by\s.+$/i] };
    expect(build("City Hash by the river (GooseHole)", undefined, tail)?.hares).toBe("GooseHole");
  });
});

// ── #2384/#2394/#2344 — all-day admission for the affected sources ──

describe("Minneapolis H3 — all-day T3H3 specials admitted, travel-hash skipped (#2384)", () => {
  const src = SOURCES.find((s) => s.name === "Minneapolis H3 Calendar");
  if (!src?.config) throw new Error("Minneapolis H3 Calendar seed config missing");
  const config = src.config as Parameters<typeof buildRawEventFromGCalItem>[1];
  const cfg = src.config as { skipPatterns?: string[] };
  const compiledSkipPatterns = compilePatterns(cfg.skipPatterns ?? [], "i");

  it("admits the all-day 'T3H3 Pink Dress!' special and routes it to t3h3", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "T3H3 Pink Dress!", start: { date: "2026-10-02" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result).not.toBeNull();
    expect(result?.kennelTags).toEqual(["t3h3"]);
  });

  it("skips all-day 'Travel Hash: <city>' trip announcements", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Travel Hash: NOLA RDR", start: { date: "2026-08-07" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result).toBeNull();
  });
});

describe("SWH3 sources — all-day events admitted (#2394 Raleigh, #2344 Portland)", () => {
  it.each([
    ["SWH3 Google Calendar", "SWH3 Bike Hash- Scrub Jay", "2026-09-05", "swh3"],
    ["SWH3 Calendar", "SWH3 #140 - Pick Up Hash", "2025-11-15", "swh3-or"],
  ])("%s admits an all-day event and routes to %s", (name, summary, date, tag) => {
    const src = SOURCES.find((s) => s.name === name);
    if (!src?.config) throw new Error(`${name} seed config missing`);
    const config = src.config as Parameters<typeof buildRawEventFromGCalItem>[1];
    const result = buildRawEventFromGCalItem(
      { summary, start: { date }, status: "confirmed" },
      config,
    );
    expect(result).not.toBeNull();
    expect(result?.kennelTags).toEqual([tag]);
  });
});

// ── extractRunNumber ──

describe("extractRunNumber", () => {
  it("extracts from summary #N", () => {
    expect(extractRunNumber("Beantown #255: Trail")).toBe(255);
  });

  it("clears the number of a half run instead of reading it from the description (NOH3 #1799.5)", () => {
    expect(extractRunNumber("New Orleans H3 Trail# 1799.5 Piston Penis", "Trail #1799.5 at Wally Pontiff")).toBeNull();
  });

  it("extracts BH3 #N from description", () => {
    expect(extractRunNumber("Weekly Run", "BH3 #2784\nDetails")).toBe(2784);
  });

  it("extracts standalone #N from description", () => {
    expect(extractRunNumber("Weekly Run", "Details\n#2792\nMore")).toBe(2792);
  });

  it("returns undefined with no match", () => {
    expect(extractRunNumber("No Number", "No number here")).toBeUndefined();
  });

  it("returns undefined with no description", () => {
    expect(extractRunNumber("No Number Here")).toBeUndefined();
  });

  // Custom run number patterns (configurable via source config)
  it("uses custom patterns when provided", () => {
    expect(
      extractRunNumber("Weekly Run", "Hash # 2658", [
        String.raw`Hash\s*#\s*(\d+)`,
      ]),
    ).toBe(2658);
  });

  it("summary #N still checked first with custom patterns", () => {
    expect(
      extractRunNumber("Run #100", "Hash # 2658", [
        String.raw`Hash\s*#\s*(\d+)`,
      ]),
    ).toBe(100);
  });

  it("falls back to defaults when customPatterns is empty", () => {
    expect(extractRunNumber("Weekly Run", "BH3 #2784", [])).toBe(2784);
  });

  it("custom patterns replace defaults", () => {
    expect(
      extractRunNumber("Weekly Run", "BH3 #2784", [
        String.raw`Hash\s*#\s*(\d+)`,
      ]),
    ).toBeUndefined();
  });

  // #2349 Stuttgart SH3 — summaryRunNumberPatterns (4th arg) pull the run number
  // from the SUMMARY when "#" is omitted.
  it.each([
    ["SH3 871 Anni Tua", 871],
    ["SH3 879  Lone Thrills", 879],
    ["SH3 873", 873],
  ])("extracts a no-# summary run number via summaryRunNumberPatterns: %j", (summary, expected) => {
    expect(extractRunNumber(summary, undefined, undefined, [String.raw`^SH3\s*(?:#\s*)?(\d{2,4})\b`])).toBe(expected);
  });

  it("the shared #-parser still wins over summaryRunNumberPatterns", () => {
    // "SH3 #859" — the "#" form is parsed first; the summary pattern is never reached.
    expect(extractRunNumber("SH3 #859 Fit Squirter", undefined, undefined, [String.raw`^SH3\s*(?:#\s*)?(\d{2,4})\b`])).toBe(859);
  });

  it("summaryRunNumberPatterns are anchored — a digit in a non-SH3 theme is ignored", () => {
    expect(extractRunNumber("SUGAR H3 - Bye Bye 39", undefined, undefined, [String.raw`^SH3\s*(?:#\s*)?(\d{2,4})\b`])).toBeUndefined();
  });

  // #1009 Bushman H3: source description starts "What: Bushman HHH No. 251" —
  // matched by per-source `runNumberPatterns` config in the Chicagoland Hash
  // Calendar entry. Also handles the bare "Bushman No. 251" variant.
  it("matches Bushman H3 'What: Bushman HHH No. NNN' via custom pattern (#1009)", () => {
    expect(
      extractRunNumber("Bushman H3", "What: Bushman HHH No. 251\nWhen: ...", [
        String.raw`What:\s*Bushman(?:\s+HHH)?\s*No\.?\s*(\d+)`,
      ]),
    ).toBe(251);
  });

  it("matches Bushman variant without HHH suffix (#1009)", () => {
    expect(
      extractRunNumber("Bushman H3", "What: Bushman No. 252", [
        String.raw`What:\s*Bushman(?:\s+HHH)?\s*No\.?\s*(\d+)`,
      ]),
    ).toBe(252);
  });

  it("skips malformed custom patterns gracefully", () => {
    expect(
      extractRunNumber("Weekly Run", "Hash # 2658", [
        "[invalid(",
        String.raw`Hash\s*#\s*(\d+)`,
      ]),
    ).toBe(2658);
  });

  // #861 BDH3 — Chicagoland Hashes source config ships this pattern.
  it("extracts BDH3 run number from 'What: Big Dogs HHH No. 258'", () => {
    expect(
      extractRunNumber("Weekly Run", "What: Big Dogs HHH No. 258\nWhere: Park", [
        String.raw`What:\s*4x2\s*H4\s*No\.?\s*(\d+)`,
        String.raw`What:\s*Big\s+Dogs(?:\s+HHH)?\s*No\.?\s*(\d+)`,
      ]),
    ).toBe(258);
  });

  it("extracts BDH3 run number from 'What: Big Dogs No. 259' without HHH suffix", () => {
    expect(
      extractRunNumber("Weekly Run", "What: Big Dogs No. 259", [
        String.raw`What:\s*Big\s+Dogs(?:\s+HHH)?\s*No\.?\s*(\d+)`,
      ]),
    ).toBe(259);
  });

  it("extracts from summary with space after hash (CUNTh-WA #40, #66)", () => {
    expect(extractRunNumber("Cunth # 40: the perfect birthday")).toBe(40);
    expect(extractRunNumber("CUNTh # 66 - Winner Winner Dildo Dinner")).toBe(66);
  });

  it("extracts from summary with multiple spaces after hash (El Paso H3)", () => {
    expect(extractRunNumber("Hash#  2713")).toBe(2713);
    expect(extractRunNumber("Christmas Lights Hash#  2713")).toBe(2713);
  });

  it("does not match qualifier text without a # (e.g. 'CUNTh 66ish')", () => {
    expect(extractRunNumber("CUNTh 66ish Hiidea's Bday")).toBeUndefined();
  });

  // #2089 PH4 (Portland Humpin') — the source embeds the run number as #NNNN in
  // a handful of shapes; all must parse via the shared extractHashRunNumber path
  // (incl. the bang-terminated form).
  it.each([
    ["PH4 #1315 - Gay!Gay!Gay! Hash!!!", 1315, "space after #"],
    ["#1314 PH4 - Chubby Chaser", 1314, "leading #NNNN"],
    ["PH4 #1283 Deaf Dick - Zombie Hash", 1283, "suffix word after #"],
    ["PH4 - #1269! Can't Finish's XXX-MAS IN JULY", 1269, "bang-terminated #NNNN (#2089)"],
    ["PH4 #1284/OH3 Full Moon Combo Trail", 1284, "slash-terminated #NNNN"],
  ])("PH4 summary %j → run %i (%s)", (summary, expected) => {
    expect(extractRunNumber(summary)).toBe(expected);
  });

  it("does not invent a run number for themed PH4 titles (no #)", () => {
    expect(extractRunNumber("PH4 - Taco Flavored Pisses")).toBeUndefined();
  });

  // Seeded per-source patterns, compiled with the flags `compileSourceConfigPatterns` uses.
  const seededPatterns = (name: string) => {
    const cfg = (SOURCES.find((s) => s.name === name)?.config ?? {}) as {
      runNumberPatterns?: string[];
      summaryRunNumberPatterns?: string[];
    };
    return {
      description: cfg.runNumberPatterns && compilePatterns(cfg.runNumberPatterns),
      summary: cfg.summaryRunNumberPatterns && compilePatterns(cfg.summaryRunNumberPatterns, "i"),
    };
  };

  // #3282 Surf City: "Surf City Hash 1445 - Krampuslauf" has no "#".
  it.each([
    ["Surf City Hash 1445 - Krampuslauf", 1445],
    ["Surf City Hash 1444 - Turkey Trot", 1444],
    ["Surf City Hash - Toys for Tots", undefined],
    ["Surf City Hash", undefined],
  ])("Surf City summary %j → run %s", (summary, expected) => {
    const p = seededPatterns("Surf City H3 Google Calendar");
    expect(extractRunNumber(summary, undefined, p.description, p.summary)).toBe(expected);
  });

  // #3307 Chicagoland: every kennel writes its number on the description's "What:" line.
  it.each([
    ["Chicago H3", "What: Chicago HHH No. 2623\nWhen: Sunday 6 December, 2:00 PM", 2623],
    ["Big Dogs", "What: Big Dogs HHH No. 258", 258],
    // Tag-stripped HTML leaves a newline after the label (#1009 Bushman).
    ["Bushman", "What:\n Bushman HHH No. 251\n", 251],
    ["Full Moon H3", "What: Chicago Full Moon Hash #454 - Winter Moon Hash", 454],
    ["Whiskey Wednesday H3", "What: WWH3 No. 142", 142],
    // A theme on the "What:" line carries no number.
    ["Chicago H3", "What: B.L.T. - Black Tie, Lingerie, and Toga\nWhen: Sunday", undefined],
    ["Chicago H3", "What: Casino 21 night at the pub", undefined],
  ])("Chicagoland %j with %j → run %s", (summary, description, expected) => {
    const p = seededPatterns("Chicagoland Hash Calendar");
    expect(extractRunNumber(summary, description, p.description)).toBe(expected);
  });

  // #2184 Reno H3 — dominant title form is "Trail NNN:" with no `#`. The `#`
  // forms still resolve via extractHashRunNumber first.
  it.each([
    ["Trail 802: Sir Rubs a lot's short n sweet trail", 802, "Trail NNN:"],
    ["Trail 796: Queef's Easter Trail", 796, "Trail NNN:"],
    ["Trail #802: With the hash", 802, "Trail #NNN: (via # path)"],
    ["Sloppy Trail #46 Kings Canyon", 46, "mid-title #NN (via # path)"],
  ])("Reno summary %j → run %i (%s)", (summary, expected) => {
    expect(extractRunNumber(summary)).toBe(expected);
  });

  it("does not match 'Trail' titles without a leading 'Trail NNN:' (#2184)", () => {
    expect(extractRunNumber("Truckee trail with Beastie Ality & Bullshitwhistle")).toBeUndefined();
    expect(extractRunNumber("A Queef-tastic trail")).toBeUndefined();
  });

  it("does not mine a clock time as a 'Trail NNN' run number (#2184 codex)", () => {
    // The colon here is an HH:MM separator, not the run-number delimiter.
    expect(extractRunNumber("Trail 10:00 AM from the park")).toBeUndefined();
    expect(extractRunNumber("Trail 11:30 meet at the bar")).toBeUndefined();
  });

  it("the bang delimiter does not defeat the #30X? placeholder guard (#2089)", () => {
    expect(extractRunNumber("FCH3 #30X?!: Frisky Whisk-her")).toBeNull();
  });

  // Summary placeholder must beat description fallback (Codex adversarial
  // review #1297). A partial retitle (kennel admin updates the title to
  // `#30X?` but leaves the prior `BH3 #30` reference in the description)
  // would otherwise let the description number reassert itself and re-
  // anchor the runNumber on the next merge instead of clearing it.
  it("summary placeholder overrides stale description run number", () => {
    expect(
      extractRunNumber(
        "FCH3 #30X?: Frisky Whisk-her and CBD",
        "Trail #30 was last week — see you Saturday at the park",
      ),
    ).toBeNull();
  });

  it("summary placeholder overrides stale description with custom pattern", () => {
    expect(
      extractRunNumber(
        "FCH3 #30X?: TBD",
        "Hash # 30",
        [String.raw`Hash\s*#\s*(\d+)`],
      ),
    ).toBeNull();
  });

  // #1717 — a "dark"/cancelled notice in an RRULE series must clear (null),
  // not preserve (undefined), so a prior occurrence's run number can't bleed
  // forward onto the notice row.
  it("returns null for an 'is Dark' cancellation notice", () => {
    expect(extractRunNumber("N2H3 is Dark")).toBeNull();
  });

  it("returns null for 'No hash this week'", () => {
    expect(extractRunNumber("No hash this week")).toBeNull();
  });

  it("still reads a real run number on a numbered run", () => {
    expect(extractRunNumber("N2H3 #750: Granny deflours Squirts")).toBe(750);
  });

  it("returns null for the bare trailing 'DARK' form (live N2H3 summary)", () => {
    expect(extractRunNumber("N2H3 DARK")).toBeNull();
  });

  it("does not clear a themed title that merely contains 'dark'", () => {
    expect(extractRunNumber("Dark Side of the Moon Hash")).toBeUndefined();
    expect(extractRunNumber("N2H3 #762 - Darkstar Porkestra!")).toBe(762);
  });

  it("does not clear mixed-case themed titles ending in 'Dark' (only ALL-CAPS DARK)", () => {
    expect(extractRunNumber("NBH3 Glow Run After Dark")).toBeUndefined();
    expect(extractRunNumber("After Dark")).toBeUndefined();
  });

  it("does not over-match 'No Trail Left Behind' style titles", () => {
    expect(extractRunNumber("No Trail Left Behind Hash")).toBeUndefined();
  });

  // #2007 PGH H3 — "Hash NNNN:" titles omit the `#`. The colon-anchored
  // leading-word matcher parses these while staying tight (a digit run with no
  // trailing colon — e.g. a year in prose — does not match).
  it.each<[string, number]>([
    ["Hash 2188: Squirreleo & Just Johnny", 2188],
    ["Hash 2190: Noah Beerthday – F-Dis", 2190],
    ["HASH 2182: Whiff", 2182],
    ["Hash 2197: ICP & T-Boner", 2197],
  ])("parses no-# leading 'Hash NNNN:' title %j → %d", (summary, expected) => {
    expect(extractRunNumber(summary)).toBe(expected);
  });

  it("still parses the '#'-prefixed variant unchanged", () => {
    expect(extractRunNumber("HASH #2169: Moon's beerthday!")).toBe(2169);
  });

  it("does not false-match a 'Hash' title with no numeric run", () => {
    expect(extractRunNumber("Hash Bash Red Dress")).toBeUndefined();
  });
});

// ── #1761 — placeholder-summary description promotion ──

describe("buildRawEventFromGCalItem — placeholder summary promotion (#1761)", () => {
  const config = { kennelPatterns: [["NBH3", "nbh3-wa"]] as [string, string][], includeAllDayEvents: true };

  it("promotes title/runNumber/startTime from the description when the summary is '#?'", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "NBH3 #? (Tea Party)",
        start: { date: "2026-05-27" },
        status: "confirmed",
        // Mirrors the live calendar: a kennel blurb precedes the real "#NNN"
        // header, so the promotion must scan the body, not take line 1.
        description:
          "The Seattle-area's only female-only kennel, hosting trails every last Wednesday.\n" +
          "- Hareline: http://wh3.org/Harelines/NoBalls.htm\n\n**********\n\n" +
          "NBH3 #448: Time to Spill the Tea (Party)\n\n" +
          "Wednesday, May 27th at 6pm\n\n" +
          "Circle at 6pm, hares away at 6:30\n\n" +
          "Hares: Flybrator and Half Eaten Taco",
      },
      config,
    );
    expect(result).toMatchObject({
      date: "2026-05-27",
      runNumber: 448,
      title: "NBH3 #448: Time to Spill the Tea (Party)",
      startTime: "18:00",
    });
    expect(result?.hares).toContain("Flybrator");
  });

  it("takes the header's number, not an earlier '#N!' on the same line", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "NBH3 #? (Tea Party)",
        start: { date: "2026-05-27" },
        status: "confirmed",
        description: "Last week #447! was a blast. NBH3 #448: Time to Spill the Tea",
      },
      config,
    );
    expect(result?.runNumber).toBe(448);
  });

  it("leaves a normal numbered summary untouched", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "NBH3 #449: Normal Run",
        start: { date: "2026-06-03" },
        status: "confirmed",
        description: "Some other #999 reference in the body",
      },
      config,
    );
    expect(result?.runNumber).toBe(449);
    expect(result?.title).toContain("Normal Run");
  });
});

// ── #1843 — Maps-URL location with appended description text (OKH3/Kahuna) ──

describe("buildRawEventFromGCalItem — Maps-URL location leak (#1843)", () => {
  const config = { defaultKennelTag: "okh3", includeAllDayEvents: true };

  it("clips a pre-built Maps URL when the description is appended after it", () => {
    // The audit shape: LOCATION holds a Maps search URL and then a raw space +
    // the run description (note the UNencoded '/' and spaces, proving it rode in
    // as a URL value, not via mapsUrl() encoding).
    const dirty =
      "https://www.google.com/maps/search/?api=1&query=Burrito%20Azteca%2C%201942%20N%20Rosa%20Parks%20Way%2C%20Portland%2C%20OR%2097217%2C%20USA" +
      " for Ka3Na/Morning Wood - Memorial Day Trail\nWho - We will be deflouring…";
    const result = buildRawEventFromGCalItem(
      {
        summary: "Ka3na/Morningwood Combo - Street Meat and Bottom Dollar",
        start: { date: "2026-05-25" },
        status: "confirmed",
        location: dirty,
        description: "Detrails for Ka3Na/Morning Wood - Memorial Day Trail",
      },
      config,
    );
    expect(result?.locationUrl).toBe(
      "https://www.google.com/maps/search/?api=1&query=Burrito%20Azteca%2C%201942%20N%20Rosa%20Parks%20Way%2C%20Portland%2C%20OR%2097217%2C%20USA",
    );
    expect(result?.locationUrl).not.toMatch(/\s/);
    // The leaked detrails must NOT survive on the URL.
    expect(result?.locationUrl).not.toContain("Morning Wood");
  });

  it("does NOT truncate a hand-pasted coordinate Maps URL with a raw space", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Kahuna H3 - Coords",
        start: { date: "2026-05-04" },
        status: "confirmed",
        // Raw space after the comma in a 'lat, lng' query — no prose follows,
        // so the clip must leave the longitude intact.
        location: "https://maps.google.com/?q=30.2, -97.7",
      },
      config,
    );
    expect(result?.locationUrl).toContain("-97.7");
  });

  it("leaves a clean plain-address location encoded normally", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Kahuna H3 - CherryNova",
        start: { date: "2026-05-04" },
        status: "confirmed",
        location: "Mad Hanna, 6129 NE Fremont St, Portland, OR 97213, USA",
      },
      config,
    );
    expect(result?.location).toBe("Mad Hanna, 6129 NE Fremont St, Portland, OR 97213, USA");
    expect(result?.locationUrl).toBe(
      "https://www.google.com/maps/search/?api=1&query=Mad%20Hanna%2C%206129%20NE%20Fremont%20St%2C%20Portland%2C%20OR%2097213%2C%20USA",
    );
  });
});

// ── #1827 — venue glued to parking note from the description (Austin H3) ──

describe("stripGluedDescriptionEcho (#1827)", () => {
  it.each([
    [
      "strips the no-separator parking-note glue",
      "Holiday Inn Austin-Town Lake by IHGUnder I35 by Holiday Inn Townlake",
      "This is a woman only trail-Bring money and ID. Park under I35 by Holiday Inn Townlake.",
      "Holiday Inn Austin-Town Lake by IHG",
    ],
    [
      "keeps a venue fully echoed in the description (space-separated)",
      "Memorial Park",
      "Meet at Memorial Park, bring water",
      "Memorial Park",
    ],
    [
      "keeps a coincidental sub-token overlap (n│ear the river)",
      "Smith Park near the river",
      "head down near the river to find us",
      "Smith Park near the river",
    ],
    [
      "keeps a single lowercase-continuing word (West│in is not a glue)",
      "Westin Hotel Conference Room",
      "Registration is in Hotel Conference Room downstairs",
      "Westin Hotel Conference Room",
    ],
    [
      "no-op when the description is empty",
      "Joe's Bar, 12 Main St",
      "",
      "Joe's Bar, 12 Main St",
    ],
    [
      "leaves a clean address whose words appear in prose untouched",
      "Lutz Tavern, 4639 SE Woodstock Blvd, Portland, OR 97206, USA",
      "Ka-three-na H3 - Amazon Lutz Tavern - 4639 SE Woodstock Blvd.",
      "Lutz Tavern, 4639 SE Woodstock Blvd, Portland, OR 97206, USA",
    ],
  ])("%s", (_label, location, description, expected) => {
    expect(stripGluedDescriptionEcho(location, description)).toBe(expected);
  });

  it("cleans the location end-to-end through buildRawEventFromGCalItem", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "OTR Resurrection",
        start: { date: "2026-05-30" },
        status: "confirmed",
        location: "Holiday Inn Austin-Town Lake by IHGUnder I35 by Holiday Inn Townlake",
        description: "This is a woman only trail-Bring money and ID. Park under I35 by Holiday Inn Townlake.",
      },
      { defaultKennelTag: "ah3", includeAllDayEvents: true },
    );
    expect(result?.location).toBe("Holiday Inn Austin-Town Lake by IHG");
  });
});

// ── #1819 — sibling title independence (OCHHH stale-title regression) ──

describe("buildRawEventFromGCalItem — no cross-event title bleed (#1819)", () => {
  const config = { defaultKennelTag: "ochhh", includeAllDayEvents: true };
  // Distinct gcalIds + distinct summaries on adjacent dates: each event must
  // keep its OWN title. The dedup path keys on `id:`, and `title` is not a
  // merge key, so a sibling's title can never overwrite another's.
  it.each([
    ["2026-04-18", "Celebration of Life hash run for Jeff “Walking Small” Miner."],
    ["2026-05-02", "OCHHH - Cum Shui & Howdy Do Me"],
    ["2026-07-11", "OCHHH - MUM & Repo"],
    ["2026-08-01", "OCHHH - Twatermelon"],
  ])("keeps the %s title from its own summary", (date, summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { date }, status: "confirmed" },
      config,
    );
    expect(result?.title).toBe(summary);
  });
});

// ── extractTitle ──

describe("extractTitle", () => {
  it("strips kennel prefix", () => {
    expect(extractTitle("Beantown #255: The Trail Name")).toBe("The Trail Name");
  });

  it("strips BoH3 prefix", () => {
    expect(extractTitle("BoH3: Run Name")).toBe("Run Name");
  });

  it("returns full summary when no colon", () => {
    expect(extractTitle("No Prefix Event")).toBe("No Prefix Event");
  });
});


// ── Test helper for buildRawEventFromGCalItem ──

/** Build a minimal GCal event for testing, with sensible defaults. */
function testGCalEvent(overrides: Record<string, unknown> = {}) {
  return {
    summary: "Hash Run",
    start: { dateTime: "2026-03-29T14:00:00-04:00" },
    status: "confirmed",
    ...overrides,
  };
}

describe("entries that ask for a hare", () => {
  const build = (summary: string, item: Record<string, unknown> = {}, config: Record<string, unknown> = {}) =>
    buildRawEventFromGCalItem(testGCalEvent({ summary, ...item }), { defaultKennelTag: "ewh3", ...config });
  const weekly = { recurringEventId: "series" };
  const shared = { kennelPatterns: [["^XYZ", "x"]] };

  it.each([
    "Hares needed! Email the Hare Razor <razor@example.com>!",
    "Hare wanted",
    "Hares Required",
    "Looking for a hare",
    "Need a hare for Friday",
    "Hare volunteers needed",
    "FCH3 Hare needed",
    "SH3 # Hare wanted - Monthly special",
    "No hash this week, hares needed",
  ])("drops the repeating reminder %j", (summary) => {
    expect(build(summary, weekly)).toBeNull();
  });

  // #4096, #4104: the runs these kennels list weeks ahead, waiting for a hare.
  it.each<[string, number | null, string]>([
    ["KAW!H3 #663 - NEED A HARE", 663, "KAW!H3 #663"],
    ["Hash #2272: HARES NEEDED!!", 2272, "Hash #2272"],
    ["TMI#319 — Full Wolf Moon HARES NEEDED", 319, "TMI#319 — Full Wolf Moon"],
    ["N2H3 #814 - No Name Analversary (Hare needed?)", 814, "N2H3 #814 - No Name Analversary (Hare needed?)"],
    ["H4 Run #25XX— NEED HARES", null, "H4 Run #25XX"],
    ["H5#??? — HARES NEEDED", null, ""],
    ["H5 #??? - HARES NEEDED", null, ""],
    ["Full Moon Hash #??? - HARES NEEDED", null, "Full Moon Hash"],
  ])("keeps the run %j, repeating or not", (summary, runNumber, title) => {
    for (const item of [weekly, {}]) {
      for (const config of [{}, shared]) {
        const event = build(summary, item, config);
        expect(event).toMatchObject({ runNumber, title });
        expect(event?.hares).toBeUndefined();
      }
    }
  });

  it("keeps an unnumbered one posted for one date", () => {
    expect(build("Hares needed!")).toMatchObject({ kennelTags: ["ewh3"], title: "" });
  });

  it("drops an unnumbered one that spans several days", () => {
    const allDay = { start: { date: "2027-02-02" }, end: { date: "2027-03-01" } };
    expect(build("Hares needed for February", allDay, { includeAllDayEvents: true })).toBeNull();
  });

  it("wants a place too when several kennels share the calendar", () => {
    const location = "Greater Houston";
    const description = "It's a Hash, on bikes.\n\nThe Trail: 12-15 miles";
    expect(build("Cychohash - Need Hares", { location, description }, shared)?.title).toBe("Cychohash");
    for (const reminder of ["Hares needed!", "Hares Needed for August!", "August Hares Needed!", "REMINDER: Hares Needed"]) {
      expect(build(reminder, {}, shared)).toBeNull();
    }
  });

  it("preserves legitimate run titles that happen to mention hares", () => {
    expect(build("EWH3 Run #1234 - Hare: Fluffy", weekly)).not.toBeNull();
  });
});

describe("recurringSeriesId (Kennel Status 1)", () => {
  it("sets recurringSeriesId from an instance's recurringEventId", () => {
    const raw = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Fort Eustis Hash", recurringEventId: "abc" }),
      { defaultKennelTag: "feh3" },
    );
    expect(raw?.recurringSeriesId).toBe("abc");
  });

  it("leaves recurringSeriesId undefined for one-off events", () => {
    const raw = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Fort Eustis Hash" }),
      { defaultKennelTag: "feh3" },
    );
    expect(raw).not.toBeNull();
    expect(raw?.recurringSeriesId).toBeUndefined();
  });
});

describe("dormant recurring series suppression — suppressICalUids (#1708)", () => {
  const DORMANT_UID = "20qb7gao7553kajq5de1s5kra4_R20210304T020000@google.com";

  it("drops instances whose iCalUID matches the suppress list", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Mr Happy's 69th Trail",
        iCalUID: DORMANT_UID,
        recurringEventId: "20qb7gao7553kajq5de1s5kra4_R20210304T020000",
      }),
      { defaultKennelTag: "mrhappy", suppressICalUids: [DORMANT_UID] },
    );
    expect(result).toBeNull();
  });

  it("matches iCalUID case-insensitively", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Mr Happy's 69th Trail", iCalUID: DORMANT_UID.toUpperCase() }),
      { defaultKennelTag: "mrhappy", suppressICalUids: [DORMANT_UID] },
    );
    expect(result).toBeNull();
  });

  it("emits a real per-occurrence VEVENT with a different UID", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Mr Happy's Hash @Freedom Park",
        iCalUID: "differentrealuid123@google.com",
      }),
      { defaultKennelTag: "mrhappy", suppressICalUids: [DORMANT_UID] },
    );
    expect(result).not.toBeNull();
    expect(result?.kennelTags).toContain("mrhappy");
  });

  it("is a no-op when suppressICalUids is not configured", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Mr Happy's 69th Trail", iCalUID: DORMANT_UID }),
      { defaultKennelTag: "mrhappy" },
    );
    expect(result).not.toBeNull();
  });
});

describe("non-hash event filter (#1271)", () => {
  it.each([
    "Meet for wedding talk", // #1271
    "Meet with Bob",
    "Meet up with the team",
    "Lunch with Sarah",
    "Dinner with the in-laws",
    "Brunch with friends",
    "Doctor appointment",
    "Dentist visit",
    "Doctor's",
    "Appointment with the realtor",
    "Pick up dry cleaning",
    "Drop off the kids",
    "Call with the lawyer",
    // #1418 Aloha — "Ciara training" leaked through cycle-3 filter.
    "Ciara training",
    "Marcus practice",
    "Alex Jones rehearsal",
    "Sarah lesson",
  ])("skips personal-verb pattern: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });

  // Codex review: lowercase "hash practice" / "trail class" must NOT match
  // the proper-noun activity pattern — the case-sensitive `[A-Z][a-z]+`
  // prefix is what enforces the "proper noun" semantic.
  it.each([
    "hash practice",
    "trail class",
    "banana training",
  ])("preserves lowercase activity-word title (proper-noun guard): %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
  });

  it.each([
    ["bare proper noun", "Rex Manning Day"],
    ["short title", "TGIF Friday"],
    ["social with venue", "Social @ JBs Fuel Dock, 6pm"],
    ["AGM acronym", "AGM 2026"],
    ["campout", "Annual Campout"],
    ["holiday party", "Christmas Hash Party"],
    // Codex review on PR #1297 — `Meet at <venue>` is a common kennel
    // summary-only format, must NOT be classified as personal.
    ["meet at venue", "Meet at the Tipsy Cow, 7pm"],
    ["meet at park", "Meet at Memorial Park"],
    ["meeting at venue", "Meeting at Pat's house"],
  ])("preserves non-personal title: %s", (_, summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
  });

  // Structured fields override the personal-title filter — the kennel
  // admin's intent is a hash event whenever they fill in a description,
  // location, or run number (clean OR placeholder).
  it.each<[string, Record<string, unknown>, number | null | undefined]>([
    ["description present", { summary: "Lunch with the kennel", description: "Annual mismanagement lunch — RSVP required." }, undefined],
    ["location present", { summary: "Meet for the trail", location: "Memorial Park" }, undefined],
    ["clean run number", { summary: "Meet for hash #1234" }, 1234],
    ["placeholder run number", { summary: "Meet for hash #1234TBD" }, null],
  ])("preserves personal-pattern title when %s", (_, overrides, expectedRunNumber) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent(overrides),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
    if (expectedRunNumber !== undefined) {
      expect(result!.runNumber).toBe(expectedRunNumber);
    }
  });
});

// #1690 Houston PII — a medical appointment ("Sleep Study - Christine Kuhl
// Remote visit") was added to the shared Houston H3 GCal by a contributor.
// Patterns live in MEDICAL_TITLE_PATTERNS with a tighter gate than the
// #1271 personal-verb path: only runNumber / hares / the literal word
// "hash" override. Description and location intentionally don't rescue —
// a contributor adding their own medical appointment usually types
// description text (clinic name, prep notes) and that shouldn't bypass.
describe("medical appointment filter (#1690)", () => {
  it.each([
    // Verbatim issue title.
    "Sleep Study - Christine Kuhl Remote visit",
    // Pattern coverage — anchored medical/telehealth appointment shapes.
    "Sleep study",
    "Medical appointment",
    "Telehealth visit with Dr. Banana",
    "Virtual consultation tomorrow",
    "Annual physical Remote visit",
    // Devon Lunatics PII: NHS accuRx booking entries.
    "In-person appointment",
    "Telephone appointment",
    "Video consultation",
    "Face to face appointment",
    "GP appointment",
    "Nurse appointment",
  ])("drops medical/personal appointment title: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });

  // Tighter gate than #1271 — even with description present, the medical
  // title still drops. The verbatim Houston PII event had no description,
  // but a contributor's real medical entry usually does.
  it("drops medical-pattern title even when description is present", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Sleep Study - Jane Doe Remote visit",
        description: "Telehealth via Zoom. Bring water and prep paperwork.",
      }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });

  // Verbatim Devon Lunatics calendar entry: surgery name in LOCATION and an
  // accuRx link in DESCRIPTION. Neither may rescue it.
  it("drops an NHS 'In-person appointment' with a surgery location and booking link", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "In-person appointment",
        location: "Topsham Surgery",
        description:
          "See more appointment details: https://accurx.nhs.uk/c/p-example\nThe length of this calendar event is just a guide.",
      }),
      { defaultKennelTag: "dlh3-gb", defaultTitle: "Devon Lunatics H3" },
    );
    expect(result).toBeNull();
  });

  it("drops medical-pattern title even when location is present", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Medical appointment with Dr. Smith",
        location: "123 Clinic Way",
      }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });

  // Negative fixtures — hash titles that share words with medical terms must
  // still ingest when a structured hash signal (hares / runNumber / `hash`
  // keyword) is present.
  it.each([
    ["beer appointment is not medical", "Beer Appointment Trail"],
    ["doctor as theme noun", "Doctor Bingo Trail"],
    ["telehealth as theme", "Telehealth Theme Run"],
    ["sleep as theme", "Sleep Deprivation Hash"],
    ["remote as adjective", "Remote Mountain Trail"],
  ])("preserves non-medical hash title: %s", (_, summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "Memorial Park" }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
  });

  it("preserves medical-pattern title when hares are set", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Sleep Study Trail",
        description: "Hare: Banana Boat",
      }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Banana Boat");
  });

  it("preserves medical-pattern title when summary contains the literal 'hash' keyword", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Sleep Study Hash Trail" }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
  });

  // Codex P1 review on PR #1713 (comment 3307074387): the start-anchored
  // medical patterns get bypassed if a contributor accidentally typed a
  // kennel prefix on the appointment summary (`"H4-TX: Sleep study"`).
  // The filter now evaluates against both raw `summary` and the
  // `extractTitle()`-stripped variant so the prefix doesn't shield PII.
  it.each([
    "H4-TX: Sleep study",
    "Moooouston H3: Medical appointment with Dr. Smith",
    "GAL: Telehealth visit",
    // Sanity: the bare shape from the original issue still drops.
    "Sleep Study - Christine Kuhl Remote visit",
  ])("drops medical-pattern title regardless of kennel prefix: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });
});

// #1632 — MH3-MN's calendar carried synthetic test entries ("Trail # Test
// Event" with `123 Fake St`) and admin-internal ("PC Meeting") events.
// Unconditional drop — no plausible real hash event has exactly those
// titles, so we don't gate on hash signals.
describe("synthetic test / admin-internal title filter (#1632)", () => {
  it.each([
    "Trail # Test Event",
    "Trail #Test Event",
    "trail test event",
    "PC Meeting",
    "pc meeting",
  ])("drops synthetic test / admin title: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "123 Fake St" }),
      { defaultKennelTag: "mh3-mn" },
    );
    expect(result).toBeNull();
  });

  it.each([
    // Real titles that contain the words but aren't admin/test entries.
    "Trail Test - April Fools Hash",
    "Pre-Trail Briefing at the PC Club",
  ])("preserves legitimate title that shares words with the filter: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "Memorial Park" }),
      { defaultKennelTag: "mh3-mn" },
    );
    expect(result).not.toBeNull();
  });

  // #1736 — two leaks a post-merge re-scrape recreated that the original
  // exact-equality check missed: a multi-field admin blob pasted into the
  // SUMMARY (only the `trailtestevent` stem leads), and an empty-SUMMARY
  // row that fell back to the literal kennelTag `mh3-mn`.
  it.each([
    "Trail # Test Event Hare: L4 Location: 123Fake St, Saint Paul, MN 55555",
    "mh3-mn",
  ])("drops re-scrape leak missed by exact-equality (#1736): %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "123Fake St, Saint Paul, MN 55555" }),
      { defaultKennelTag: "mh3-mn" },
    );
    expect(result).toBeNull();
  });

  it.each([
    // Real MH3-MN trails must survive. `mh3-mn` is matched EXACTLY, not as
    // a prefix, so a kennel-prefixed theme title normalizes to
    // `mh3-mnreddress` and must NOT be dropped (Codex review false-positive
    // guard) — only the bare kennelTag-fallback `mh3-mn` is an artifact.
    "Frostbite Trail #500",
    "Saint Paul Winter Hash",
    "MH3-MN Red Dress Run",
  ])("preserves legitimate MH3-MN trail title (#1736): %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "Memorial Park" }),
      { defaultKennelTag: "mh3-mn" },
    );
    expect(result).not.toBeNull();
  });

  // #1736 follow-up — the merged fix only checked the raw SUMMARY, but the
  // artifact re-leaked post-merge from a different shape: MH3-MN's calendar
  // had a malformed row with the whole HTML blob pasted into the SUMMARY
  // (so summary !== "mh3-mn"), which the adapter reduced to the bare
  // kennel-tag fallback "mh3-mn" only as the RESOLVED title. The follow-up
  // also evaluates the resolved title — but gated on "no structured field"
  // so legitimate address-only rows (below) survive.
  const MH3MN_CFG = {
    kennelPatterns: [[String.raw`\bT3H3\b|Twin Titties`, "t3h3"], [String.raw`\bMH3\b`, "mh3-mn"]] as [string, string][],
    defaultKennelTag: "mh3-mn",
  };

  it("drops blob-summary row that resolves to the bare kennel-tag title", () => {
    const blob =
      'Minneapolis Hash House HarriersHare: Pop that Snatch<br>Location Crystal Beach: ' +
      '1101 Crystal Lake Rd E, Burnsville, MN 55306<br>Hash Cash: $6<br>Zelle: ' +
      '<a href="mailto:minneapolishash@gmail.com"><u>minneapolishash@gmail.com</u></a> T15:';
    const result = buildRawEventFromGCalItem(testGCalEvent({ summary: blob }), MH3MN_CFG);
    expect(result).toBeNull();
  });

  // Codex review #1788 (comment 3324401046) — false-positive guard. A
  // legitimate address-only summary ALSO resolves title → kennel-tag (via
  // ADDRESS_AS_TITLE_RE), but preserves the address as `location`. Gating the
  // resolved-title drop on `hasStructuredField` must keep these real events.
  it("keeps address-only row that resolves to the kennel-tag but has a location", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "123 Main Rd, Springfield, MN 55555" }),
      MH3MN_CFG,
    );
    expect(result).not.toBeNull();
    expect(result?.title).toBe("mh3-mn");
    expect(result?.location).toBe("123 Main Rd, Springfield, MN 55555");
  });
});

// #1691 — Flour City May 28: source admin pasted the kennel's URL slug
// "flour-city" as SUMMARY. Empty the title so merge.ts synthesizes a
// "<KennelName> Trail #N" instead of surfacing the slug verbatim.
// Gated on titleMatchesKennelTag — bare kebab-case is ambiguous (legit
// theme titles like "red-dress-run" share the shape).
describe("URL-slug title rejection (#1691)", () => {
  it("empties title when summary equals the kennel URL slug", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "flour-city",
        description: "Hare: \nWhere: \nWhen: 6:00 PM\nWhy: \nHow: $5 hash cash",
      }),
      { defaultKennelTag: "flour-city" },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("");
  });

  it("empties title when summary equals another kennel's slug shape", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "lvh3-cin" }),
      { defaultKennelTag: "lvh3-cin" },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("");
  });

  it.each([
    // Legit kebab-case theme titles — must NOT be emptied just because
    // they share the URL-slug shape. The kennel-tag gate keeps them safe.
    ["red-dress-run", "flour-city"],
    ["pre-lube", "flour-city"],
    ["full-moon", "flour-city"],
    ["hash-trash", "flour-city"],
    ["on-after", "flour-city"],
  ])("preserves legit kebab-case title %q on kennelTag %q", (summary, kennelTag) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "Memorial Park" }),
      { defaultKennelTag: kennelTag },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe(summary);
  });

  it("preserves real titles that happen to contain hyphens (mixed case / spaces)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Inter-Hash 2026", location: "Park" }),
      { defaultKennelTag: "flour-city" },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("Inter-Hash 2026");
  });
});

// #1426 — sports-domain events leaked through #1271 because they had a real
// location (Frances Park 2701 Moores River Dr). Drop when sport+qualifier
// matches AND there's no run number / hares — the two hash-confirming
// signals override (Codex review on this PR).
describe("non-hash domain filter (#1426)", () => {
  it.each([
    "Lansing Crisis Rugby Game",
    "Soccer Practice",
    "Basketball Tournament",
    "Volleyball League",
    "Baseball Scrimmage",
    "Hockey Match",
  ])("drops sport+qualifier title with location only: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary,
        location: "Frances Park, 2701 Moores River Dr, Lansing, MI 48911",
      }),
      { defaultKennelTag: "glh3" },
    );
    expect(result).toBeNull();
  });

  // Hash-confirming signals override the sport filter — a real themed hash
  // ("Hash #88 Soccer Tournament w/ Banana") must stay visible even though
  // the title matches NON_HASH_DOMAIN_PATTERNS.
  it("preserves sport+qualifier title when runNumber is present", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Hash #88 Soccer Tournament", location: "Some Field" }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
    expect(result!.runNumber).toBe(88);
  });

  it("preserves sport+qualifier title when hares are set", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Annual Rugby Tournament Hash",
        description: "Hare: Banana Boat",
      }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Banana Boat");
  });

  // Third hash-confirming signal: the title itself contains the literal
  // word "hash" — themed hash events without runNumber or hares (Codex
  // round 2). H3/H4/H5/HHH were rejected as keywords because they false-
  // matched kennel-code prefixes like `H4-TX: Soccer Practice` (Codex
  // round 3 on this PR).
  it.each([
    "Annual Rugby Tournament Hash",
    "Basketball Game Hash Trail",
    "Hash Soccer Practice Theme",
  ])("preserves sport+qualifier title with explicit hash keyword: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
  });

  // Regression: kennel-code prefixes (H4-TX, H3-NYC, HHH-LA) must not
  // bypass the sport filter on their own. The earlier draft used
  // `\bh[345]\b` which false-matched these.
  it("drops sport+qualifier title with H4-style kennel prefix only", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "H4-TX: Soccer Practice" }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });

  it.each([
    // Bare sport name without qualifier — pun titles / kennel names. Must
    // pass through (the qualifier pairing is the FP shield).
    "Rugby Trail",
    "Soccer Mom Hash",
    "Football Sunday Run",
    // Normal hash titles must not match.
    "Hash Run #88",
    "Trail w/ Banana",
    "Annual Campout",
  ])("preserves title without sport+qualifier pairing: %s", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, location: "Some Park" }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
  });
});

// #1303 — ultra-short summary (≤2 chars) with no structured signal is almost
// always a data-entry artifact (e.g. hare initials accidentally placed in the
// summary field). The Houston "PC" event surfaces with hares + location set,
// so it still passes — the ultra-short heuristic only fires on the sparse
// case. PR comment on the issue should ask the kennel to rename "PC".
describe("ultra-short title filter (#1303)", () => {
  it.each([
    ["bare initials", "PC"],
    ["one letter", "X"],
    ["padded one letter", " A "],
  ])("drops ultra-short title with no structured signal: %s", (_, summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).toBeNull();
  });

  it("preserves ultra-short title when hares + location are set (Houston PC live case)", () => {
    // Adapter cannot recover from "PC" being typed in the summary; the
    // hares+location signal proves it IS a hash event, just badly titled.
    // Practical resolution path is a kennel rename.
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "PC",
        description: "Hares: Horsefly",
        location: "3801 Hickok Ln, Houston, TX 77047",
      }),
      { defaultKennelTag: "h4-tx" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Horsefly");
  });
});

describe("Google holiday calendar filter", () => {
  it("skips events from Google's imported US holiday calendar", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Thanksgiving",
        organizer: { email: "en.usa#holiday@group.v.calendar.google.com" },
      }),
      { defaultKennelTag: "bjh3" },
    );
    expect(result).toBeNull();
  });

  it("skips events where organizer.email points at any holiday calendar domain", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Veterans Day",
        organizer: { email: "en.usa.holidays@group.v.calendar.google.com" },
      }),
      { defaultKennelTag: "bjh3" },
    );
    expect(result).toBeNull();
  });

  it("falls back to creator.email when organizer is missing", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Christmas",
        creator: { email: "en.usa#holiday@group.v.calendar.google.com" },
      }),
      { defaultKennelTag: "bjh3" },
    );
    expect(result).toBeNull();
  });

  it("preserves events from the kennel's own calendar", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "BJH3 Run #500",
        organizer: { email: "borderjumpersh3@gmail.com" },
      }),
      { defaultKennelTag: "bjh3" },
    );
    expect(result).not.toBeNull();
  });
});

// ── non-address location fallback ──

describe("non-address location detection", () => {
  it("rejects instruction text in location and falls back to description", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Palm Sunday",
        start: { dateTime: "2026-03-29T14:00:00-06:00" },
        description: "Where: The Rusty Bucket, 123 Main St\nSome details",
        location: "use the link because there's a Lil parking lot",
      }),
      { defaultKennelTag: "dh3-co" },
    );
    expect(result).not.toBeNull();
    expect(result!.location).toBe("The Rusty Bucket, 123 Main St");
  });

  it("rejects 'check the description' location text", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        description: "Where: The Park, Downtown\nDetails here",
        location: "check the description for details",
      }),
      { defaultKennelTag: "test" },
    );
    expect(result).not.toBeNull();
    expect(result!.location).toBe("The Park, Downtown");
  });

  it.each([
    ["When: 5:69", "template-field text"],
    ["Hare: Bob McHash", "field label in location"],
    ["Cost: $5.00", "cost label in location"],
    // #2081 Morgantown — kennel types this placeholder into the GCal LOCATION
    // field instead of leaving it blank; any-case must be rejected.
    ["No location provided", "literal placeholder phrase"],
    ["NO LOCATION PROVIDED", "uppercase placeholder phrase"],
  ])("rejects non-address location %s (%s)", (location) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ description: "Some description", location }),
      { defaultKennelTag: "test" },
    );
    expect(result).not.toBeNull();
    expect(result!.location).toBeUndefined();
  });

  it.each([
    ["Provided Park, 100 Main St", "venue containing the word 'provided'"],
    ["No Name Saloon, Park City, UT", "venue starting with 'No'"],
  ])("preserves real venue %j (#2081 anchored guard)", (location) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ description: "Some description", location }),
      { defaultKennelTag: "test" },
    );
    expect(result!.location).toBe(location);
  });

  it("preserves normal address in location field", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        description: "Some description",
        location: "12017 Amherst Dr, Austin, TX 78759",
      }),
      { defaultKennelTag: "test" },
    );
    expect(result).not.toBeNull();
    expect(result!.location).toBe("12017 Amherst Dr, Austin, TX 78759");
  });
});

// ── titleHarePattern (Austin H3 style) ──

describe("titleHarePattern — hare extraction from summary", () => {
  const titleHareRE = /^(.+?)\s+AH3\s+#/i;

  it("extracts hare names from summary when format is '[Hares] AH3 #N'", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Baba Gagush & Crusty Beaver AH3 #2269",
        start: { dateTime: "2026-03-29T14:00:00-05:00" },
        description: "MAP: https://maps.app.goo.gl/bPryrj1CNfrg6kxQ7\nA to B, Dog Friendly",
        location: "12017 Amherst Dr, Austin, TX 78759, USA",
      }),
      { defaultKennelTag: "ah3", titleHarePattern: String.raw`^(.+?)\s+AH3\s+#` }, { compiledTitleHarePatterns: [titleHareRE] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Baba Gagush & Crusty Beaver");
    expect(result!.title).toBe("AH3 #2269");
  });

  // #1091 DWH3 (Portland): titles encode hares inline with the kennel name.
  // The pattern strips "Dead Whores H3" / "DWH" plus an optional Hare/Hares
  // label and returns whatever is left after the separator.
  describe("DWH3 titleHarePattern variants (#1091)", () => {
    const dwh3Pattern = String.raw`^(?:Dead\s+Whores(?:\s+H3|\s+hash)?|DWH)\s*[-/\s]\s*(?:Har(?:es?|é)\s*[-/]\s*)?(.+?)(?:\s*[-/]\s*cancelled\s*)?$`;
    const dwh3RE = new RegExp(dwh3Pattern, "i");

    const cases: Array<[string, string]> = [
      ["Dead Whores H3/Tripod. And I'm Gonna Cum", "Tripod. And I'm Gonna Cum"],
      ["Dead Whores hash-Hare-Log Jammer", "Log Jammer"],
      ["Dead Whores-Hare-Dark Star", "Dark Star"],
      ["Dead Whores hash Hares-Ditch Bitch, Mamma Ditch", "Ditch Bitch, Mamma Ditch"],
      ["Dead Whores Hash-Hare-Crack Up", "Crack Up"],
      ["Dead Whores-Haré-Kerstan", "Kerstan"],
      ["Dead Whores H3- CommandHo & Drool Sargent", "CommandHo & Drool Sargent"],
      ["DWH- Jaba the Slut & Stop, Drop, and Puke", "Jaba the Slut & Stop, Drop, and Puke"],
    ];
    it.each(cases)("extracts hares from %s", (summary, expectedHares) => {
      const result = buildRawEventFromGCalItem(
        testGCalEvent({ summary, start: { dateTime: "2026-04-19T13:00:00-07:00" } }),
        { defaultKennelTag: "dwh3", titleHarePattern: dwh3Pattern },
        { compiledTitleHarePatterns: [dwh3RE] },
      );
      expect(result).not.toBeNull();
      expect(result!.hares).toBe(expectedHares);
    });

    // #1471 — slash-delimited variants left a trailing "/" in the title
    // after the hare capture was stripped, because the spansEntireTitle
    // cleanup didn't include `/` in the trailing-delimiter strip.
    it("strips trailing '/' from DWH3 title after slash-delimited hare capture", () => {
      const result = buildRawEventFromGCalItem(
        testGCalEvent({
          summary: "Dead Whores H3/Milkbone and Strippin in the Rain",
          start: { dateTime: "2026-05-17T13:00:00-07:00" },
        }),
        { defaultKennelTag: "dwh3", titleHarePattern: dwh3Pattern },
        { compiledTitleHarePatterns: [dwh3RE] },
      );
      expect(result).not.toBeNull();
      expect(result!.hares).toBe("Milkbone and Strippin in the Rain");
      expect(result!.title).toBe("Dead Whores H3");
    });
  });

  it("handles SUFFIX-style titleHarePattern (hares at end of title, not start) (#575)", () => {
    // Aloha H3 titles: "AH3 #1833 - Manoa Valley District Park - International Dicklomat"
    // The prior prefix-only cleanup stripped characters from the WRONG end,
    // producing "y District Park - International Dicklomat". The fix uses
    // startsWith/endsWith to detect suffix captures and strips from the end.
    const suffixRE = /^AH3\s*#\d+.*-\s+(.+)$/i;
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "AH3 #1833 - Manoa Valley District Park - International Dicklomat",
        start: { dateTime: "2026-04-18T14:00:00-10:00" },
      }),
      { defaultKennelTag: "ah3-hi", titleHarePattern: String.raw`^AH3\s*#\d+.*-\s+(.+)$` }, { compiledTitleHarePatterns: [suffixRE] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("International Dicklomat");
    expect(result!.title).toBe("AH3 #1833 - Manoa Valley District Park");
    expect(result!.title).not.toContain("Dicklomat");
  });

  it("handles SUFFIX-style pattern with extra dashes (EARLY START note)", () => {
    const suffixRE = /^AH3\s*#\d+.*-\s+(.+)$/i;
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "AH3 #1828 - **EARLY START** - Kailua District Park - Green Machine",
        start: { dateTime: "2026-03-14T10:00:00-10:00" },
      }),
      { defaultKennelTag: "ah3-hi", titleHarePattern: String.raw`^AH3\s*#\d+.*-\s+(.+)$` }, { compiledTitleHarePatterns: [suffixRE] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Green Machine");
    expect(result!.title).toBe("AH3 #1828 - **EARLY START** - Kailua District Park");
  });

  it("handles prefix capture when hare text appears later in the title too", () => {
    // Regression: "Alice - Event with Alice" — the hare "Alice" appears at
    // both the start and later. startsWith/endsWith correctly identifies this
    // as a prefix capture and strips from the front.
    const prefixRE = /^(.+?)\s+AH3\s+#/i;
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Alice AH3 #2269 - Event with Alice",
        start: { dateTime: "2026-04-18T14:00:00-05:00" },
      }),
      { defaultKennelTag: "ah3", titleHarePattern: String.raw`^(.+?)\s+AH3\s+#` }, { compiledTitleHarePatterns: [prefixRE] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Alice");
    // Title should strip from the front, not the back
    expect(result!.title).toBe("AH3 #2269 - Event with Alice");
  });

  it("handles MID-title titleHarePattern (Stuttgart SH3 style) (#807)", () => {
    // Format: "SH3 #N Hare: {hare}- {neighborhood}". The hare is labeled
    // in the middle; both label and name must be stripped so the title
    // reads "SH3 #N - Neighborhood".
    const midRE = /Hare:\s+(.+?)(?=-\s+\S)/i;
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "SH3 #880 Hare: Kiss Me- Degerloch",
        start: { dateTime: "2026-04-19T12:00:00+02:00" },
      }),
      { defaultKennelTag: "sh3-de", titleHarePattern: String.raw`Hare:\s+(.+?)(?=-\s+\S)` }, { compiledTitleHarePatterns: [midRE] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Kiss Me");
    expect(result!.title).toBe("SH3 #880 - Degerloch");
  });

  it("handles en/em dash neighborhood delimiter in Stuttgart pattern", () => {
    // Production source pattern widened to accept [-–—] — otherwise an
    // em-dash title would capture "Kiss Me — Degerloch" as the hare.
    const pattern = /Hare:?\s+(.+?)(?:(?=[-\u2013\u2014]\s*\S)|\s*$)/i;
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "SH3 #881 Hare: Kiss Me — Degerloch",
        start: { dateTime: "2026-04-26T12:00:00+02:00" },
      }),
      {
        defaultKennelTag: "sh3-de",
        titleHarePattern: String.raw`Hare:?\s+(.+?)(?:(?=[-\u2013\u2014]\s*\S)|\s*$)`,
      }, { compiledTitleHarePatterns: [pattern] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Kiss Me");
    expect(result!.title).toBe("SH3 #881 — Degerloch");
  });

  it("classifies by match position, not hare-text coincidence", () => {
    // Regression: if hareText coincidentally equals a leading substring
    // of the title ("Dusty #880 Hare: Dusty"), content-based startsWith()
    // would misroute to the prefix branch and leave the "Hare:" label
    // behind. Position-based classification (start === 0) routes to the
    // mid-match branch. (Uses a real hash name, not the kennel code — the
    // looksLikeHareName gate rejects bare kennel codes like "AH3", #1882.)
    const pattern = /Hare:\s+(.+?)(?:\s*$)/i;
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Dusty #880 Hare: Dusty",
        start: { dateTime: "2026-05-01T12:00:00-10:00" },
      }),
      {
        defaultKennelTag: "ah3-hi",
        titleHarePattern: String.raw`Hare:\s+(.+?)(?:\s*$)`,
      }, { compiledTitleHarePatterns: [pattern] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Dusty");
    expect(result!.title).toBe("Dusty #880");
  });

  it("description hares take priority over title hares", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Title Name AH3 #2270",
        start: { dateTime: "2026-04-05T14:00:00-05:00" },
        description: "Hare: Actual Hare Name\nDetails here",
      }),
      { defaultKennelTag: "ah3", titleHarePattern: String.raw`^(.+?)\s+AH3\s+#` }, { compiledTitleHarePatterns: [titleHareRE] });
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Actual Hare Name");
    // Title should NOT be stripped when hares came from description
    expect(result!.title).toContain("AH3");
  });
});

// ── Cycle-2 audit-stream fixes (#1208, #1209, #1210, #1221, #1222) ──

describe("titleHarePattern array — multi-pattern fallback (#1208/#1209/#1221)", () => {
  it("Stuttgart: SH3 first pattern wins for 'Hare:' titles", () => {
    const patterns = [
      /Hare:?\s+(.+?)(?:(?=[-–—]\s*\S)|\s*$)/i, // NOSONAR — non-greedy with bounded lookahead, test fixture
      /^DST\s*#?\s*-\s*(.+)$/i, // NOSONAR — anchored, single capture, test fixture
    ];
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "SH3 #880 Hare: Kiss Me- Degerloch",
        start: { dateTime: "2026-04-19T12:00:00+02:00" },
      }),
      { defaultKennelTag: "sh3-de" },
      { compiledTitleHarePatterns: patterns },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Kiss Me");
    expect(result!.title).toBe("SH3 #880 - Degerloch");
  });

  it.each([
    { name: "placeholder '#'", summary: "DST # - Lucky Testigel", expected: "Lucky Testigel" },
    { name: "assigned run number", summary: "DST #814 - Full of Spunk", expected: "Full of Spunk" },
    { name: "no '#' at all", summary: "DST - Bad Sex", expected: "Bad Sex" },
  ])("Stuttgart: DST second pattern matches $name (#1208)", ({ summary, expected }) => {
    const patterns = [
      /Hare:?\s+(.+?)(?:(?=[-–—]\s*\S)|\s*$)/i, // NOSONAR — non-greedy with bounded lookahead, test fixture
      /^DST\s*#?\s*\d*\s*-\s*(.+)$/i, // NOSONAR — anchored, single capture, test fixture
    ];
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary,
        start: { dateTime: "2026-04-21T18:30:00+02:00" },
      }),
      { defaultKennelTag: "sh3-de", kennelPatterns: [[String.raw`^DST\b`, "dst-h3"]] },
      {
        compiledTitleHarePatterns: patterns,
        compiledKennelPatterns: [[/^DST\b/i, "dst-h3"] as const],
      },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe(expected);
  });

  it("Copenhagen: CH3 second pattern matches 'CH3 NNNN - Loc - Hare' (#1209/#1221)", () => {
    const patterns = [
      /[.]\s*Hare:\s*(.+)$/i, // NOSONAR — anchored, single capture, test fixture
      /^CH3\s+\d+\s+-\s+[^-]+\s+-\s+(.+)$/i, // NOSONAR — anchored, char-class delimited, test fixture
    ];
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "CH3 2730 - Nørreport St - Mr Petit",
        start: { dateTime: "2026-05-04T18:30:00+02:00" },
      }),
      { defaultKennelTag: "ch3-dk", kennelPatterns: [[String.raw`(?:^CH3\b|Copenhagen)`, "ch3-dk"]] },
      {
        compiledTitleHarePatterns: patterns,
        compiledKennelPatterns: [[/(?:^CH3\b|Copenhagen)/i, "ch3-dk"] as const],
      },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Mr Petit");
  });

  it("Copenhagen: RDH3 first pattern still wins for legacy '. Hare:' titles", () => {
    const patterns = [
      /[.]\s*Hare:\s*(.+)$/i, // NOSONAR — anchored, single capture, test fixture
      /^CH3\s+\d+\s+-\s+[^-]+\s+-\s+(.+)$/i, // NOSONAR — anchored, char-class delimited, test fixture
    ];
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "RDH3 134 Walkers. Hare: Lust Jucie",
        start: { dateTime: "2026-05-10T12:00:00+02:00" },
      }),
      { defaultKennelTag: "ch3-dk", kennelPatterns: [["RDH3|Rabid", "rdh3"]] },
      {
        compiledTitleHarePatterns: patterns,
        compiledKennelPatterns: [[/RDH3|Rabid/i, "rdh3"] as const],
      },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Lust Jucie");
  });

  // #2146 — RDH3 TBA rows ("RDH3 XX Walkers. Hare: ") carry an empty hare, so
  // the titleHarePattern (non-empty capture) never fires. stripDanglingHareLabel
  // removes the dangling ". Hare:" label and leaves hares empty.
  it.each([
    ["RDH3 XX Walkers. Hare: ", "RDH3 XX Walkers", "Walkers TBA"],
    ["RDH3 xx Runners. Hare: ", "RDH3 xx Runners", "Runners TBA"],
  ])("Copenhagen: RDH3 empty-hare %j → title %j (%s)", (summary, expectedTitle) => {
    const patterns = [
      /[.]\s*Hare:\s*(.+)$/i, // NOSONAR — anchored, single capture, test fixture
      /^CH3\s+\d+\s+-\s+[^-]+\s+-\s+(.+)$/i, // NOSONAR — anchored, char-class delimited, test fixture
    ];
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, start: { dateTime: "2026-09-13T10:00:00+02:00" } }),
      {
        defaultKennelTag: "ch3-dk",
        kennelPatterns: [["RDH3|Rabid", "rdh3"]],
        stripDanglingHareLabel: true,
      },
      {
        compiledTitleHarePatterns: patterns,
        compiledKennelPatterns: [[/RDH3|Rabid/i, "rdh3"] as const],
      },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe(expectedTitle);
    expect(result!.hares).toBeUndefined();
  });

  it("Copenhagen: stripDanglingHareLabel leaves filled-hare RDH3 titles intact (#2146)", () => {
    const patterns = [
      /[.]\s*Hare:\s*(.+)$/i, // NOSONAR — anchored, single capture, test fixture
      /^CH3\s+\d+\s+-\s+[^-]+\s+-\s+(.+)$/i, // NOSONAR — anchored, char-class delimited, test fixture
    ];
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "RDH3 136 Runners. Hare: Captain Shitshow",
        start: { dateTime: "2026-06-14T11:00:00+02:00" },
      }),
      {
        defaultKennelTag: "ch3-dk",
        kennelPatterns: [["RDH3|Rabid", "rdh3"]],
        stripDanglingHareLabel: true,
      },
      {
        compiledTitleHarePatterns: patterns,
        compiledKennelPatterns: [[/RDH3|Rabid/i, "rdh3"] as const],
      },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("RDH3 136 Runners");
    expect(result!.hares).toBe("Captain Shitshow");
  });
});

describe("titleHarePattern trailing-dash strip on capture (#1210)", () => {
  it("strips trailing ' -' left by lazy `(.+?)` AH3 pattern", () => {
    const re = /^(.+?)\s+-\s+AH3\s+#/i; // NOSONAR — non-greedy bounded by literal " - AH3 #", test fixture
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Crusty Beaver and Pissfull Ignorinse - AH3 #2274",
        start: { dateTime: "2026-05-02T14:00:00-05:00" },
      }),
      { defaultKennelTag: "ah3", titleHarePattern: String.raw`^(.+?)\s+-\s+AH3\s+#` },
      { compiledTitleHarePatterns: [re] },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Crusty Beaver and Pissfull Ignorinse");
    expect(result!.hares).not.toMatch(/[-–—]\s*$/);
  });
});

// #1466 — Austin H3's titleHarePattern was removed because no regex shape
// safely distinguishes hare lists ("Alice & Bob - AH3 #N") from trail
// titles ("VSP Red Dress Run Hangover - AH3 #N") in the prefix slot.
// Verify the production config has no titleHarePattern and the summary
// passes through verbatim. Hares are still extracted from the description
// path for events that have them there.
describe("Austin H3 title pass-through (#1466)", () => {
  const austinSource = SOURCES.find((s) => s.name === "Austin H3 Calendar");
  if (!austinSource) throw new Error("Austin H3 Calendar seed source missing");
  const austinConfig = austinSource.config as { defaultKennelTag: string; titleHarePattern?: string };

  it("seed config has no titleHarePattern", () => {
    expect(austinConfig.titleHarePattern).toBeUndefined();
    expect(austinConfig.defaultKennelTag).toBe("ah3");
  });

  it.each<[string, string]>([
    ["VSP Red Dress Run Hangover - AH3 #493", "trail title preserved"],
    ["Alice & Bob - AH3 #2269", "hare-list-shaped title still preserved (no hare extraction from title)"],
    ["AH3 - Trail #2226 Ditch, Sweet Thighs, and F*cktronix", "modern format preserved"],
  ])("summary %j → title kept verbatim (%s)", (summary) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary,
        start: { dateTime: "2026-04-04T14:00:00-05:00" },
      }),
      austinConfig,
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe(summary);
    expect(result!.hares).toBeUndefined();
  });

  it("still extracts hares from description when titleHarePattern is absent", () => {
    // Without titleHarePattern, hares still come from the description's
    // labeled `Hare:` / `Hares:` line (the default extractHares path).
    // Guards against accidental regressions if anyone re-disables that.
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "VSP Red Dress Run Hangover - AH3 #493",
        description: "Hare: Banana Boat",
        start: { dateTime: "2026-04-04T14:00:00-05:00" },
      }),
      austinConfig,
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("VSP Red Dress Run Hangover - AH3 #493");
    expect(result!.hares).toBe("Banana Boat");
  });

  // #1584 — AH3 #2278: "Hares are Smegma Balls and Dry Hose" in the
  // description. The natural-language "Hares are X" form was previously
  // unrecognized, so the cycle-8 stale-data ghost displayed wrong field
  // mapping. With the new DEFAULT_HARE_PATTERN added in hare-extraction.ts,
  // re-emitting this RawEvent now lands the correct title + haresText.
  it("extracts hares from natural-language 'Hares are X and Y' form", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Smeg's Pinata Pool Party Birthday Cook Out - AH3 #2278",
        description: "Hares are Smegma Balls and Dry Hose. Pool party at the park, BYO swimsuit.",
        start: { dateTime: "2026-05-24T14:00:00-05:00" },
      }),
      austinConfig,
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("Smeg's Pinata Pool Party Birthday Cook Out - AH3 #2278");
    expect(result!.hares).toBe("Smegma Balls and Dry Hose");
    expect(result!.runNumber).toBe(2278);
  });
});

// #1458 — opt-in guard against doubled kennelCode prefix in title.
// Some kennel admins paste the prefix twice on the source side
// ("MoA2H3 MoA2H3 Red Dress Run"); the adapter de-dups symptom-side. Gated
// per-source so unrelated kennels' legitimate titles aren't rewritten.
describe("doubled kennelCode prefix guard (#1458)", () => {
  const moa2Cfg = { defaultKennelTag: "moa2h3", stripDoubledKennelPrefix: true };

  it.each([
    ["MoA2H3 MoA2H3 Red Dress Run", "MoA2H3 Red Dress Run", "doubled prefix stripped (case-insensitive)"],
    ["MoA2H3 moa2h3 Red Dress Run", "MoA2H3 Red Dress Run", "typed casing of surviving prefix preserved"],
    ["MoA2H3 MoA2H3", "MoA2H3", "exact-doubled placeholder (no trailing content)"],
    ["MoA2H3 Red Dress Run", "MoA2H3 Red Dress Run", "no-op when title is already single-prefixed"],
    ["Brain Fart", "Brain Fart", "no-op when title is unrelated to the kennelCode"],
    // #1653 follow-up — the literal-space check missed whitespace variants
    // that the kennel admin sometimes types. \s+ in the new regex covers
    // NBSP (U+00A0), double-space, and tab.
    ["MoA2H3 MoA2H3 Red Dress Run", "MoA2H3 Red Dress Run", "NBSP separator (#1653)"],
    ["MoA2H3  MoA2H3 Red Dress Run", "MoA2H3 Red Dress Run", "double-space separator (#1653)"],
    ["MoA2H3\tMoA2H3 Red Dress Run", "MoA2H3 Red Dress Run", "tab separator (#1653)"],
    // Boundary guard — `(?=\s|$)` prevents stripping inside a compound token.
    // "MoA2H3 MoA2H3FM ..." must NOT collapse to "MoA2H3FM ..." because that
    // would conflate two distinct kennelCodes (the strip is conceptually a
    // double-paste cleanup, not a free substring removal).
    ["MoA2H3 MoA2H3FM Run", "MoA2H3 MoA2H3FM Run", "compound-token boundary (no strip)"],
    ["MoA2H3 MoA2H3rd Birthday", "MoA2H3 MoA2H3rd Birthday", "alphanumeric boundary (no strip)"],
  ])("summary %j → title %j (%s)", (summary, expectedTitle) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary,
        start: { dateTime: "2026-06-07T13:00:00-04:00" },
      }),
      moa2Cfg,
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe(expectedTitle);
  });

  it("guard is no-op when stripDoubledKennelPrefix flag is not set", () => {
    // Defensive: confirms the opt-in. Without the flag, a doubled prefix
    // passes through untouched (relying on description-side fallback or
    // admin cleanup at the source). Prevents accidental scope creep to
    // other sources whose admins haven't been observed double-pasting.
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "MoA2H3 MoA2H3 Red Dress Run",
        start: { dateTime: "2026-06-07T13:00:00-04:00" },
      }),
      { defaultKennelTag: "moa2h3" },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("MoA2H3 MoA2H3 Red Dress Run");
  });
});

describe("titleLocationPattern — capture address from title (#1222)", () => {
  it("Capital H3: 'Hares <street>' → split into hares + location", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Kwine & Mitzi 68 Macleay Street Turner.",
        start: { dateTime: "2026-05-04T18:00:00+10:00" },
      }),
      { defaultKennelTag: "capital-h3-au" },
      {
        compiledTitleHarePatterns: [/^(.+?)\s+\d+\s+[A-Z]/i], // NOSONAR — non-greedy bounded by digit run, test fixture
        compiledTitleLocationPatterns: [/(\d+\s+.+?)\.?\s*$/i], // NOSONAR — non-greedy bounded by literal end, test fixture
      },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Kwine & Mitzi");
    expect(result!.location).toBe("68 Macleay Street Turner");
  });

  it("rejects 'venue TBC' as a location placeholder", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Kwine & Mitzi venue TBC",
        start: { dateTime: "2026-05-11T18:00:00+10:00" },
      }),
      { defaultKennelTag: "capital-h3-au" },
      {
        // Capture group 1 is "venue TBC" — should be rejected by isPlaceholder.
        compiledTitleLocationPatterns: [/\s+(venue\s+TBC)\s*$/i], // NOSONAR — anchored, single capture, test fixture
      },
    );
    expect(result).not.toBeNull();
    expect(result!.location).toBeUndefined();
  });
});

describe("dedupGCalEvents — all-day vs timed collapse (#1199)", () => {
  it("drops the all-day placeholder when a timed sibling exists for same kennel/date", () => {
    const allDayEventSet = new WeakSet<RawEventData>();
    const gcalIdMap = new WeakMap<RawEventData, string>();
    const placeholder = buildRawEventFromGCalItem(
      { summary: "Giggity H3 #? (TBD)", start: { date: "2026-05-09" }, status: "confirmed", id: "all-day-1" },
      { defaultKennelTag: "giggity-h3", includeAllDayEvents: true },
      { allDayEventSet, gcalIdMap },
    );
    const real = buildRawEventFromGCalItem(
      { summary: "Giggity #113 Cuthacopia Can't Drive 55", start: { dateTime: "2026-05-09T18:00:00-07:00" }, status: "confirmed", id: "timed-1" },
      { defaultKennelTag: "giggity-h3", includeAllDayEvents: true },
      { allDayEventSet, gcalIdMap },
    );
    expect(placeholder).not.toBeNull();
    expect(real).not.toBeNull();
    const { events: deduped, allDayCollapsedCount } = dedupGCalEvents(
      [placeholder!, real!],
      gcalIdMap,
      allDayEventSet,
    );
    expect(allDayCollapsedCount).toBe(1);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].title).not.toContain("(TBD)");
    expect(deduped[0].startTime).toBe("18:00");
  });

  it("PRESERVES a real all-day event when a timed sibling shares the date (campout, away weekend)", () => {
    // Adversarial: a kennel may legitimately have an all-day campout AND a
    // timed regular trail on the same date. The all-day must NOT be dropped
    // — only placeholder shells (no run number, '#?' or TBD title) collapse.
    const allDayEventSet = new WeakSet<RawEventData>();
    const gcalIdMap = new WeakMap<RawEventData, string>();
    const campout = buildRawEventFromGCalItem(
      { summary: "Giggity Annual Campout — Lake Cushman", start: { date: "2026-05-09" }, status: "confirmed", id: "campout-1", description: "Hare: Beerstroke #200" },
      { defaultKennelTag: "giggity-h3", includeAllDayEvents: true },
      { allDayEventSet, gcalIdMap },
    );
    const trail = buildRawEventFromGCalItem(
      { summary: "Giggity #114 Pre-Campout Warmup", start: { dateTime: "2026-05-09T18:00:00-07:00" }, status: "confirmed", id: "timed-2" },
      { defaultKennelTag: "giggity-h3", includeAllDayEvents: true },
      { allDayEventSet, gcalIdMap },
    );
    expect(campout).not.toBeNull();
    expect(trail).not.toBeNull();
    const { events: deduped, allDayCollapsedCount } = dedupGCalEvents(
      [campout!, trail!],
      gcalIdMap,
      allDayEventSet,
    );
    expect(allDayCollapsedCount).toBe(0);
    expect(deduped).toHaveLength(2);
  });

  it("preserves all-day events when no timed sibling exists (CUNTh-style overrides)", () => {
    const allDayEventSet = new WeakSet<RawEventData>();
    const gcalIdMap = new WeakMap<RawEventData, string>();
    const allDay = buildRawEventFromGCalItem(
      { summary: "CUNTh trail", start: { date: "2026-05-09" }, status: "confirmed", id: "cunth-1" },
      { defaultKennelTag: "cunth3-wa", includeAllDayEvents: true },
      { allDayEventSet, gcalIdMap },
    );
    expect(allDay).not.toBeNull();
    const { events: deduped, allDayCollapsedCount } = dedupGCalEvents(
      [allDay!],
      gcalIdMap,
      allDayEventSet,
    );
    expect(allDayCollapsedCount).toBe(0);
    expect(deduped).toHaveLength(1);
  });
});

describe("extractRunDescriptorTheme (#1787)", () => {
  it.each<[string, string]>([
    ["Run #2397 Public Holiday - King's birthday", "King's birthday"],
    ["Run# 2396 Public Holiday - Reconciliation Day. ACT only", "Reconciliation Day. ACT only"],
    ["Run #2395", ""],
    ["Run #2398", ""],
    ["Run #2430 Hare required", ""],
  ])("%j → %j", (input, expected) => {
    expect(extractRunDescriptorTheme(input)).toBe(expected);
  });
});

describe("splitTimedSummaryHareLocation (#1787)", () => {
  it.each<[string, { hare: string; location?: string }]>([
    ["Scarlet", { hare: "Scarlet" }],
    ["Greasenipple - Park in Beagle Street Red Hill", { hare: "Greasenipple", location: "Park in Beagle Street Red Hill" }],
    ["Hidden Flagon", { hare: "Hidden Flagon" }],
  ])("%j", (input, expected) => {
    expect(splitTimedSummaryHareLocation(input)).toEqual(expected);
  });
});

// ── Copenhagen + Capital title hares via the seeded config (#3301, #3296, #3295) ──

function seedGCal(name: string) {
  const config = SOURCES.find((s) => s.name === name)?.config as Parameters<typeof buildRawEventFromGCalItem>[1] | undefined;
  if (!config) throw new Error(`${name} seed config missing`);
  return { config, compiled: compileSourceConfigPatterns(config) };
}

describe("Copenhagen H3 calendar: CH3 run number + hare from the title (#3301)", () => {
  const { config, compiled } = seedGCal("Copenhagen H3 Google Calendar");
  const build = (summary: string) =>
    buildRawEventFromGCalItem({ summary, start: { dateTime: "2026-12-05T14:00:00+01:00" }, status: "confirmed" }, config, compiled);

  it.each<[string, number | undefined, string | undefined]>([
    ["CH3 2765 - Oh My Dog!", 2765, "Oh My Dog!"],
    // The older "<venue> - Hare: <name>" shape keeps only the name.
    ["CH3 2187 - Hareskov Station - Hare: Alligator Dundee", 2187, "Alligator Dundee"],
    ["CH3 2760 - Party Penis and Just Andres", 2760, "Party Penis and Just Andres"],
    ["CH3 2714 Biggles", 2714, "Biggles"],
    ["CH3 2730 - Nørreport St - Mr Petit", 2730, "Mr Petit"],
    ["CH3 2717 - Gispert Memorial Run", 2717, undefined],
    ["CH3 2697 - Scottish Invasion!!!", 2697, undefined],
    ["CH3 2772", 2772, undefined],
    ["CH3 28xx - Codpiece & Calapso - Another palindrome(ish) hash - 27022027", undefined, undefined],
  ])("%j → run %s, hares %j", (summary, run, hares) => {
    const e = build(summary)!;
    expect(e.kennelTags[0]).toBe("ch3-dk");
    expect(e.runNumber).toBe(run);
    expect(e.hares).toBe(hares);
  });

  it("leaves the CH4 and RDH3 titles to their own rules", () => {
    expect(build("RDH3 134 Walkers. Hare: Lust Jucie")!.hares).toBe("Lust Jucie");
    expect(build("CH4 376 - Full Moon")).toMatchObject({ runNumber: 376, kennelTags: ["ch4-dk"] });
    expect(build("CH4 376 - Full Moon")!.hares).toBeUndefined();
  });
});

describe("Capital Hash calendar: hares in titles, themes kept out (#3296, #3295)", () => {
  const { config, compiled } = seedGCal("Capital Hash Calendar");
  const run = (items: { summary: string; start: { date: string } | { dateTime: string } }[]) => {
    const opts = { ...compiled, allDayEventSet: new WeakSet<RawEventData>(), gcalIdMap: new WeakMap<RawEventData, string>(), summaryMap: new WeakMap<RawEventData, string>() };
    const built = items.map((it, i) => buildRawEventFromGCalItem({ ...it, status: "confirmed", id: `x${i}` }, config, opts)!);
    return dedupGCalEvents(built, opts.gcalIdMap, opts.allDayEventSet, true, opts.summaryMap).events;
  };
  const timed = (summary: string) => ({ summary, start: { dateTime: "2026-09-07T18:00:00+10:00" } });
  const allDay = (summary: string) => ({ summary, start: { date: "2026-09-07" } });

  it.each<[string, string | undefined]>([
    ["CH - Dangles", "Dangles"],
    ["CH - Poo Shooter- The RUC meet out back.", "Poo Shooter"],
    ["CH3 - Gerbils. There will be a fire bucket", "Gerbils"],
    ["Run #2424 Scarlet", "Scarlet"],
    ["Kwine & Mitzi 68 Macleay Street Turner.", "Kwine & Mitzi"],
    ["CH - Founders Run", undefined],
    ["CH - AGPU", undefined],
    ["Run #2434 Founders run", undefined],
    ["Run #2416 Back to Monday nights", undefined],
    ["Run 1993 - Hidden Flagon (Labour Day Public Holiday)", undefined],
    ["Run 1944 Meat- Birthday Run (ish)", undefined],
    // The archive's older "Run 1810 McTaff" shape: never "Run" as the hare.
    ["Run 1810 McTaff", undefined],
    ["Run No 2054 Pop Tart", undefined],
  ])("timed %j → hares %j", (summary, hares) => {
    expect(run([timed(summary)])[0].hares).toBe(hares);
  });

  it("never reads a run number as a street address (\"Run #2424 Scarlet\")", () => {
    const [e] = run([timed("Run #2424 Scarlet")]);
    expect(e.location).toBeUndefined();
    expect(e.title).toBe("");
  });

  it("pairs \"CH3 - <hare>\" with its descriptor without turning the hare into a location", () => {
    const [e] = run([allDay("Run #2411 "), timed("CH3 - Hidden Flagon")]);
    expect(e).toMatchObject({ runNumber: 2411, hares: "Hidden Flagon" });
    expect(e.location).toBeUndefined();
  });

  it("takes the hare from a \"Run #N <hare>\" descriptor and leaves no duplicate title", () => {
    const [e] = run([allDay("Run #2419 Gerbils")]);
    expect(e).toMatchObject({ runNumber: 2419, hares: "Gerbils" });
    expect(e.title).toBeUndefined();
  });

  it.each([
    ["Run#2414 - Spring Equinox run", "Joint run with Belconnen Hash."],
    ["Run #2422  Pussy Run", "Pink Pussy run"],
    ["Run #2425", "Christmas run"],
    ["Run #2403", "CH3 - Father & son (or twins) Hidden Flagon & Poo Shooter (who has been volunteered by HF)"],
  ])("descriptor %j + timed %j → no hares (#3295)", (descriptor, timedTitle) => {
    const [e] = run([allDay(descriptor), timed(timedTitle)]);
    expect(e.hares).toBeUndefined();
  });

  it("keeps the hare before a dash, not \"Blue Hawaii - No.\" (#3295)", () => {
    const [e] = run([allDay("Run #2405 - Restaurant run"), timed("Blue Hawaii - No. 8 Thai on Griffith.")]);
    expect(e).toMatchObject({ hares: "Blue Hawaii", title: "Restaurant run" });
  });
});

describe("mergeAllDayRunDescriptor — Capital H3 descriptor↔timed merge (#1787)", () => {
  // Mirrors the live Capital H3 config: run number + theme on an all-day
  // "Run #N …" descriptor, start time + hare on a same-date timed event.
  const config = {
    defaultKennelTag: "capital-h3-au",
    titleHarePattern: String.raw`^(.+?)\s+\d+\s+[A-Z]`,
    titleLocationPattern: String.raw`(\d+\s+.+?)\.?\s*$`,
    mergeAllDayRunDescriptor: true,
  };
  const opts = () => {
    const allDayEventSet = new WeakSet<RawEventData>();
    const gcalIdMap = new WeakMap<RawEventData, string>();
    const summaryMap = new WeakMap<RawEventData, string>();
    return {
      allDayEventSet,
      gcalIdMap,
      summaryMap,
      compiledTitleHarePatterns: compilePatterns([config.titleHarePattern], "i"),
      compiledTitleLocationPatterns: compilePatterns([config.titleLocationPattern], "i"),
    };
  };
  const build = (
    summary: string,
    start: { date: string } | { dateTime: string },
    o: ReturnType<typeof opts>,
    description?: string,
    id?: string,
  ) =>
    buildRawEventFromGCalItem(
      { summary, start, status: "confirmed", id, description },
      config,
      o,
    );

  it("merges descriptor theme + run number into the timed sibling (hare from pristine summary, not a stray description)", () => {
    const o = opts();
    // The timed "Scarlet" event carries description "Public holiday" — the
    // bare-title fallback would otherwise surface that as the title.
    const descriptor = build("Run #2397 Public Holiday - King's birthday", { date: "2026-06-08" }, o, undefined, "d1");
    const timed = build("Scarlet", { dateTime: "2026-06-08T15:00:00+10:00" }, o, "Public holiday", "t1");
    const { events, runDescriptorMergedCount } = dedupGCalEvents(
      [descriptor!, timed!],
      o.gcalIdMap,
      o.allDayEventSet,
      true,
      o.summaryMap,
    );
    expect(runDescriptorMergedCount).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      runNumber: 2397,
      title: "King's birthday",
      hares: "Scarlet",
      startTime: "15:00",
    });
  });

  it("splits 'Hare - Location' from the timed summary and keeps an empty-theme descriptor's run number", () => {
    const o = opts();
    const descriptor = build("Run #2395", { date: "2026-05-25" }, o, undefined, "d2");
    const timed = build("Greasenipple - Park in Beagle Street Red Hill", { dateTime: "2026-05-25T18:00:00+10:00" }, o, undefined, "t2");
    const { events } = dedupGCalEvents([descriptor!, timed!], o.gcalIdMap, o.allDayEventSet, true, o.summaryMap);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      runNumber: 2395,
      hares: "Greasenipple",
      location: "Park in Beagle Street Red Hill",
      startTime: "18:00",
    });
    // Empty theme → title left undefined so merge.ts synthesizes the default.
    expect(events[0].title).toBeUndefined();
  });

  it("strips the 'Public Holiday' boilerplate but keeps a trailing note (Run# no-space variant)", () => {
    const o = opts();
    const descriptor = build("Run# 2396 Public Holiday - Reconciliation Day. ACT only", { date: "2026-06-01" }, o, undefined, "d3");
    const timed = build("Hidden Flagon", { dateTime: "2026-06-01T15:00:00+10:00" }, o, undefined, "t3");
    const { events } = dedupGCalEvents([descriptor!, timed!], o.gcalIdMap, o.allDayEventSet, true, o.summaryMap);
    expect(events[0]).toMatchObject({ runNumber: 2396, title: "Reconciliation Day. ACT only", hares: "Hidden Flagon" });
  });

  it("keeps a descriptor standalone when no timed sibling exists", () => {
    const o = opts();
    const descriptor = build("Run #2398", { date: "2026-06-15" }, o, undefined, "d4");
    const { events, runDescriptorMergedCount } = dedupGCalEvents([descriptor!], o.gcalIdMap, o.allDayEventSet, true, o.summaryMap);
    expect(runDescriptorMergedCount).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0].runNumber).toBe(2398);
  });

  it("merges the descriptor into the earliest timed sibling and leaves a second same-day timed event independent", () => {
    const o = opts();
    const descriptor = build("Run #2500", { date: "2026-08-01" }, o, undefined, "dd1");
    const earlier = build("FirstHare", { dateTime: "2026-08-01T10:00:00+10:00" }, o, undefined, "tt1");
    const later = build("SecondHare", { dateTime: "2026-08-01T18:00:00+10:00" }, o, undefined, "tt2");
    const { events, runDescriptorMergedCount } = dedupGCalEvents(
      [descriptor!, earlier!, later!],
      o.gcalIdMap,
      o.allDayEventSet,
      true,
      o.summaryMap,
    );
    expect(runDescriptorMergedCount).toBe(1);
    expect(events).toHaveLength(2);
    const merged = events.find((e) => e.startTime === "10:00")!;
    const independent = events.find((e) => e.startTime === "18:00")!;
    expect(merged).toMatchObject({ runNumber: 2500, hares: "FirstHare" });
    // The second timed event keeps its own identity and does NOT inherit the run number.
    expect(independent.runNumber).toBeUndefined();
    expect(independent.hares ?? independent.title).toContain("SecondHare");
  });

  it("drops a non-run all-day campout (no run number) — over-admit guard", () => {
    const o = opts();
    const campout = build("Bike hash weekend away - Braidwood", { date: "2026-05-30" }, o, undefined, "d5");
    expect(campout).toBeNull();
  });

  it("flag off: a run-numbered all-day descriptor is dropped as before (no admit, no merge)", () => {
    // Same fixtures, but mergeAllDayRunDescriptor absent → all-day descriptor
    // drops at the gate (no includeAllDayEvents) and only the timed survives.
    const allDayEventSet = new WeakSet<RawEventData>();
    const gcalIdMap = new WeakMap<RawEventData, string>();
    const plainConfig = { defaultKennelTag: "capital-h3-au" };
    const descriptor = buildRawEventFromGCalItem(
      { summary: "Run #2397 Public Holiday - King's birthday", start: { date: "2026-06-08" }, status: "confirmed", id: "d6" },
      plainConfig,
      { allDayEventSet, gcalIdMap },
    );
    expect(descriptor).toBeNull();
  });
});

// ── mailto artifact stripping ──

describe("mailto stripping in description", () => {
  it("strips mailto: artifacts from description", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "MH3 #1974 - Test",
        start: { dateTime: "2026-03-22T15:00:00-05:00" },
        description: "Zelle: test@gmail.com (mailto:test@gmail.com)",
        status: "confirmed",
      },
      null,
    );
    expect(result).not.toBeNull();
    expect(result!.description).not.toContain("mailto:");
    expect(result!.description).toContain("test@gmail.com");
  });
});

// ── HTML entity decoding in titles ──

describe("extractTitle — HTML entities", () => {
  it("handles pre-decoded title (entities decoded before extractTitle)", () => {
    // decodeEntities is applied to summary before extractTitle in buildRawEventFromGCalItem
    // so extractTitle receives already-decoded text
    expect(extractTitle("SHITH3: St. Patricshit's Day")).toBe("St. Patricshit's Day");
  });
});

// ── descriptionSuffix ──

describe("buildRawEventFromGCalItem — descriptionSuffix", () => {
  const baseItem = {
    summary: "Hash Run",
    start: { dateTime: "2026-03-15T14:00:00-04:00" },
    status: "confirmed",
  };

  it("appends suffix to existing description", () => {
    const item = { ...baseItem, description: "Meet at the park." };
    const config = { defaultKennelTag: "TEST", descriptionSuffix: "Check Facebook for details." };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.description).toBe("Meet at the park.\n\nCheck Facebook for details.");
  });

  it("uses suffix as description when event has no description", () => {
    const config = { defaultKennelTag: "TEST", descriptionSuffix: "Check Facebook for details." };
    const event = buildRawEventFromGCalItem(baseItem, config);
    expect(event).not.toBeNull();
    expect(event!.description).toBe("Check Facebook for details.");
  });

  it("does not modify description when no suffix configured", () => {
    const item = { ...baseItem, description: "Meet at the park." };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.description).toBe("Meet at the park.");
  });
});

// ── buildRawEventFromGCalItem — all-day event guard ──

describe("buildRawEventFromGCalItem — all-day events", () => {
  it("skips all-day events (no dateTime, only date)", () => {
    // All-day events like "Travel Hash: Texas Interhash" have start.date but no start.dateTime
    const result = buildRawEventFromGCalItem(
      {
        summary: "Travel Hash: Texas Interhash",
        start: { date: "2026-04-02" },
        end: { date: "2026-04-06" },
        status: "confirmed",
      },
      { defaultKennelTag: "TEST" },
    );
    expect(result).toBeNull();
  });

  it("does not skip timed events (has dateTime)", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Hash Run",
        start: { dateTime: "2026-04-02T18:30:00-05:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "TEST" },
    );
    expect(result).not.toBeNull();
  });

  it("applies defaultStartTime when an all-day event has no recoverable time (#536)", () => {
    // ABQ H3's Tuesday CLiT trails are entered as all-day calendar items
    // with no "Circle up" / "Time:" label in the description, so
    // extractTimeFromDescription returns nothing. defaultStartTime is the
    // final fallback so those events render as 6pm runs rather than
    // all-day/noon blocks downstream.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Celebrate Loudly It's Tuesday",
        start: { date: "2026-04-14" },
        end: { date: "2026-04-15" },
        description: "Hares: DOT\nWhat: CLiT trail",
        status: "confirmed",
      },
      { defaultKennelTag: "abqh3", includeAllDayEvents: true, defaultStartTime: "18:00" },
    );
    expect(result).not.toBeNull();
    expect(result!.startTime).toBe("18:00");
    expect(result!.date).toBe("2026-04-14");
  });

  it("prefers description-extracted time over defaultStartTime when both exist", () => {
    // defaultStartTime is the last fallback — any labeled time in the
    // description body still wins, so Saturday events with "Circle up: 2:00 PM"
    // would not get overwritten by the Tuesday default.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Saturday Trail",
        start: { date: "2026-04-11" },
        description: "Circle up: 2:00 PM\nHares: Blue",
        status: "confirmed",
      },
      { defaultKennelTag: "abqh3", includeAllDayEvents: true, defaultStartTime: "18:00" },
    );
    expect(result!.startTime).toBe("14:00");
  });

  it("prefers dateTime-derived time over defaultStartTime", () => {
    // And timed events (the common case) always win.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Saturday Trail",
        start: { dateTime: "2026-04-11T14:00:00-06:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "abqh3", defaultStartTime: "18:00" },
    );
    expect(result!.startTime).toBe("14:00");
  });

  it("ignores a malformed defaultStartTime rather than injecting garbage", () => {
    // Config typo (e.g. "6pm" or "18h00" instead of "18:00") must NOT silently
    // become the event's startTime — a HH:MM format guard rejects it and the
    // event falls through to undefined.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Celebrate Loudly It's Tuesday",
        start: { date: "2026-04-14" },
        end: { date: "2026-04-15" },
        status: "confirmed",
      },
      { defaultKennelTag: "abqh3", includeAllDayEvents: true, defaultStartTime: "6pm" },
    );
    expect(result).not.toBeNull();
    expect(result!.startTime).toBeUndefined();
  });

  // #2099 Philly H3 — marquee weekend runs are posted as all-day VEVENTs. With
  // includeAllDayEvents the same extractor must populate title/location/desc.
  it("admits an all-day event and extracts SUMMARY/LOCATION/DESCRIPTION (#2099)", () => {
    const phillySource = SOURCES.find((s) => s.name === "Philly H3 Google Calendar");
    if (!phillySource?.config) throw new Error("Philly H3 Google Calendar seed config missing");
    const result = buildRawEventFromGCalItem(
      {
        summary: "PHILLY GREEN DRESS RUN",
        start: { date: "2026-03-14" },
        end: { date: "2026-03-15" },
        location: "Ruba, 416 Green St, Philadelphia, PA 19123, USA",
        description: "It's GREEN DRESS WEEKEND 2026! For more info go to www.hashphilly.com",
        status: "confirmed",
      },
      phillySource.config as Record<string, unknown>,
    );
    expect(result).not.toBeNull();
    expect(result!.kennelTags[0]).toBe("philly-h3");
    expect(result!.title).toBe("PHILLY GREEN DRESS RUN");
    expect(result!.location).toBe("Ruba, 416 Green St, Philadelphia, PA 19123, USA");
    expect(result!.description).toContain("GREEN DRESS WEEKEND 2026");
    expect(result!.startTime).toBeUndefined();
    expect(result!.date).toBe("2026-03-14");
  });

  it("still drops the same all-day event when a source has not opted in (#2099)", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "PHILLY GREEN DRESS RUN",
        start: { date: "2026-03-14" },
        end: { date: "2026-03-15" },
        location: "Ruba, 416 Green St, Philadelphia, PA 19123, USA",
        description: "It's GREEN DRESS WEEKEND 2026!",
        status: "confirmed",
      },
      { defaultKennelTag: "philly-h3" },
    );
    expect(result).toBeNull();
  });

  // #2099 follow-up: Green Dress weekend agenda segments are dropped so the
  // all-day umbrella run is the sole event for that (kennel, date), while the
  // recurring "Philly Hash" run is untouched.
  it("skips Green Dress agenda segments but keeps the run + regular Philly Hash (#2099)", () => {
    const phillySource = SOURCES.find((s) => s.name === "Philly H3 Google Calendar");
    if (!phillySource?.config) throw new Error("Philly H3 Google Calendar seed config missing");
    const config = phillySource.config as { skipPatterns?: string[] };
    const compiledSkipPatterns = compilePatterns(config.skipPatterns ?? [], "i");

    for (const seg of ["Event Check In", "Chalk Talk", "Trail", "Circle", "Dinner", "Dancing with DJ Trishylicious", "Ruba After Hours"]) {
      const r = buildRawEventFromGCalItem(
        { summary: seg, start: { dateTime: "2026-03-14T14:30:00-04:00" }, status: "confirmed" },
        phillySource.config as Record<string, unknown>,
        { compiledSkipPatterns },
      );
      expect(r, `agenda segment "${seg}" should be skipped`).toBeNull();
    }

    // The all-day umbrella run survives.
    const gd = buildRawEventFromGCalItem(
      { summary: "PHILLY GREEN DRESS RUN", start: { date: "2026-03-14" }, end: { date: "2026-03-15" }, location: "Ruba, 416 Green St, Philadelphia, PA 19123, USA", status: "confirmed" },
      phillySource.config as Record<string, unknown>,
      { compiledSkipPatterns },
    );
    expect(gd?.title).toBe("PHILLY GREEN DRESS RUN");
    expect(gd?.location).toBe("Ruba, 416 Green St, Philadelphia, PA 19123, USA");

    // The recurring weekly run is NOT shadowed by the anchored skips.
    const regular = buildRawEventFromGCalItem(
      { summary: "Philly Hash", start: { dateTime: "2026-04-25T15:00:00-04:00" }, status: "confirmed" },
      phillySource.config as Record<string, unknown>,
      { compiledSkipPatterns },
    );
    expect(regular?.kennelTags[0]).toBe("philly-h3");
  });
});

// ── buildRawEventFromGCalItem — timezone-aware extraction (#964 / C2H3) ──

describe("buildRawEventFromGCalItem — timezone-aware extraction (#964)", () => {
  it("converts UTC dateTime to local HH:MM in the configured timezone (C2H3)", () => {
    // 19:00 UTC = 14:00 CDT (May 2026 is in DST).
    const result = buildRawEventFromGCalItem(
      {
        summary: "C2H3 Thursday Run",
        start: { dateTime: "2026-05-14T19:00:00.000Z" },
        end: { dateTime: "2026-05-14T21:00:00.000Z" },
        status: "confirmed",
      },
      { defaultKennelTag: "c2h3", timezone: "America/Chicago" },
    );
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-05-14");
    expect(result!.startTime).toBe("14:00");
    expect(result!.endTime).toBe("16:00");
  });

  it("handles DST transitions (US fall-back, 2026-11-01)", () => {
    // Fall-back happens at 07:00 UTC; 06:00 UTC is unambiguously 01:00 CDT.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Late Hash",
        start: { dateTime: "2026-11-01T06:00:00.000Z" },
        status: "confirmed",
      },
      { defaultKennelTag: "c2h3", timezone: "America/Chicago" },
    );
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-11-01");
    expect(result!.startTime).toBe("01:00");
  });

  it("preserves endTime when start and end localize to the same local date even if UTC dates differ", () => {
    // Both UTC values fall on 2026-05-15, but in Central they are both
    // 2026-05-14. Without timezone applied to BOTH start and end, the raw
    // UTC slice would emit dateISO="2026-05-15" and endParts.dateISO would
    // disagree with dateISO, silently dropping endTime at line 1092.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Late Trail",
        start: { dateTime: "2026-05-15T02:30:00.000Z" },
        end: { dateTime: "2026-05-15T04:30:00.000Z" },
        status: "confirmed",
      },
      { defaultKennelTag: "c2h3", timezone: "America/Chicago" },
    );
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-05-14");
    expect(result!.startTime).toBe("21:30");
    expect(result!.endTime).toBe("23:30");
  });

  it("does not affect all-day events (date-only, no dateTime)", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Annual Campout",
        start: { date: "2026-05-14" },
        end: { date: "2026-05-15" },
        description: "Hares: Trail Boss\nWhat: Campout",
        status: "confirmed",
      },
      { defaultKennelTag: "c2h3", timezone: "America/Chicago", includeAllDayEvents: true, defaultStartTime: "18:00" },
    );
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-05-14");
    expect(result!.startTime).toBe("18:00");
  });

  it("preserves legacy raw-slice behavior when timezone is undefined", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Legacy Source",
        start: { dateTime: "2026-04-15T19:00:00-04:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "test" },
    );
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-04-15");
    expect(result!.startTime).toBe("19:00");
  });

  it("falls back to raw-slice when dateTime is malformed (does not throw on Invalid Date)", () => {
    // An unparseable string makes an Invalid Date. Guard must catch it and
    // let the regex fallback handle it.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Bad Payload",
        start: { dateTime: "not-a-date-2026-04-15T19:00:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "test", timezone: "America/Chicago" },
    );
    expect(result).not.toBeNull();
    // Regex fallback recovers the YYYY-MM-DD substring.
    expect(result!.date).toBe("2026-04-15");
  });

  it("falls back to raw-slice when the configured timezone is invalid (admin validator bypassed via seed/DB)", () => {
    // An unknown zone has no offset; the adapter warns once per zone and
    // must NOT crash the scrape.
    const result = buildRawEventFromGCalItem(
      {
        summary: "Bad TZ Source",
        start: { dateTime: "2026-04-15T19:00:00-04:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "test", timezone: "Bogus/Not_Real" },
    );
    expect(result).not.toBeNull();
    // Raw-slice extracts wall-clock digits from the RFC3339 string directly.
    expect(result!.date).toBe("2026-04-15");
    expect(result!.startTime).toBe("19:00");
  });
});

// ── buildRawEventFromGCalItem — skipPatterns ──

describe("buildRawEventFromGCalItem — skipPatterns", () => {
  const baseItem = {
    summary: "BFM Special Trail",
    start: { dateTime: "2026-04-02T18:30:00-05:00" },
    status: "confirmed" as const,
  };

  it("skips events matching a skipPattern", () => {
    const skipPatterns = [/BFM|Ben Franklin/i];
    const result = buildRawEventFromGCalItem(
      baseItem,
      { defaultKennelTag: "philly-h3" }, { compiledSkipPatterns: skipPatterns });
    expect(result).toBeNull();
  });

  it("does not skip events that don't match skipPatterns", () => {
    const skipPatterns = [/BFM|Ben Franklin/i];
    const result = buildRawEventFromGCalItem(
      { ...baseItem, summary: "Philly Hash Weekly Run" },
      { defaultKennelTag: "philly-h3" }, { compiledSkipPatterns: skipPatterns });
    expect(result).not.toBeNull();
    expect(result!.kennelTags[0]).toBe("philly-h3");
  });

  it("works with empty skipPatterns array", () => {
    const result = buildRawEventFromGCalItem(
      baseItem,
      { defaultKennelTag: "TEST" },
      { compiledSkipPatterns: [] },
    );
    expect(result).not.toBeNull();
  });

  // Regression tests for #582 / #584 — the production skipPatterns are
  // anchored to start-of-title so a joint/co-host trail whose title mentions
  // the foreign kennel as a secondary token is NOT dropped.
  describe("anchored start-of-title patterns (#582 Philly→BFM, #584 Oregon→N2H3)", () => {
    const PHILLY_SKIP = [/^Ben Franklin Mob H3\b/i, /^BFM\b/i];
    const OREGON_SKIP = [/^NNH3\b/i, /^N2H3\b/i, /^No Name\b/i];

    it("drops a pure BFM-titled event from the Philly calendar", () => {
      const result = buildRawEventFromGCalItem(
        { ...baseItem, summary: "Ben Franklin Mob H3" },
        { defaultKennelTag: "philly-h3" }, { compiledSkipPatterns: PHILLY_SKIP });
      expect(result).toBeNull();
    });

    it("drops a 'BFM #123' prefixed event from the Philly calendar", () => {
      const result = buildRawEventFromGCalItem(
        { ...baseItem, summary: "BFM #1234: Trail Name" },
        { defaultKennelTag: "philly-h3" }, { compiledSkipPatterns: PHILLY_SKIP });
      expect(result).toBeNull();
    });

    it("KEEPS a mixed-title joint event under Philly H3 (co-host, not BFM-only)", () => {
      const result = buildRawEventFromGCalItem(
        { ...baseItem, summary: "Philly H3 & BFM joint co-host trail" },
        { defaultKennelTag: "philly-h3" }, { compiledSkipPatterns: PHILLY_SKIP });
      expect(result).not.toBeNull();
      expect(result!.kennelTags[0]).toBe("philly-h3");
    });

    it("drops a pure N2H3-titled event from the Oregon calendar", () => {
      const result = buildRawEventFromGCalItem(
        { ...baseItem, summary: "N2H3 #769 The Matzo Ball Hash!" },
        { defaultKennelTag: "oh3" }, { compiledSkipPatterns: OREGON_SKIP });
      expect(result).toBeNull();
    });

    it("drops an NNH3-prefixed event from the Oregon calendar", () => {
      const result = buildRawEventFromGCalItem(
        { ...baseItem, summary: "NNH3 #769 The Matzo Ball Hash!" },
        { defaultKennelTag: "oh3" }, { compiledSkipPatterns: OREGON_SKIP });
      expect(result).toBeNull();
    });

    it("KEEPS an OH3 event whose description mentions N2H3 (e.g. meetup reference)", () => {
      const result = buildRawEventFromGCalItem(
        { ...baseItem, summary: "OH3 #1500 — meet at the No Name H3 bar" },
        { defaultKennelTag: "oh3" }, { compiledSkipPatterns: OREGON_SKIP });
      expect(result).not.toBeNull();
      expect(result!.kennelTags[0]).toBe("oh3");
    });
  });

  // Regression for BJH3 (Border Jumper's, El Paso): the calendar publishes every
  // run as an all-day event, so the source sets includeAllDayEvents — which makes
  // its holiday skipPatterns live. The Halloween/Easter patterns MUST be anchored
  // to the exact holiday titles so real runs ("Halloween Hash", "Easter Hash",
  // "Easter Wookie") survive while the bulk-imported holidays are dropped.
  describe("BJH3 all-day runs vs imported holidays (#1075 includeAllDayEvents + skipPatterns)", () => {
    // Drive the regression off the REAL seed config so the test can't drift from
    // production (same precedent as the Oregon/Kahuna skipPatterns test above).
    const bjh3Source = SOURCES.find((s) => s.name === "BJH3 Google Calendar");
    if (!bjh3Source?.config) throw new Error("BJH3 Google Calendar seed config missing");
    const bjh3Config = bjh3Source.config as { defaultKennelTag: string; includeAllDayEvents: boolean; skipPatterns: string[] };
    const BJH3_SKIP = compilePatterns(bjh3Config.skipPatterns, "i");

    const build = (summary: string) =>
      buildRawEventFromGCalItem(
        { summary, start: { date: "2026-10-17" }, status: "confirmed" as const },
        bjh3Config,
        { compiledSkipPatterns: BJH3_SKIP },
      );

    it.each([
      "Hash",
      "Halloween Hash",
      "Easter Hash",
      "Easter Wookie",
      "Jumping Chilis Campout!",
      "30 Pack Marathon",
      "Erections Trail",
      "Pink Posada Hash",
      "21st BJ Anniversary Halloween Trail",
      // themed runs sharing a holiday name must survive the anchored patterns
      "St. Patrick's Day Hash",
      "Cinco de Mayo Run",
      "Mother's Day Trail",
      "Father's Day Run",
      "Flag Day Hash",
      "Tax Day Hash",
    ])("admits the all-day run %j", (summary) => {
      const result = build(summary);
      expect(result).not.toBeNull();
      expect(result!.kennelTags[0]).toBe("bjh3");
    });

    it.each([
      "Halloween",
      "Easter Sunday",
      "Easter Monday",
      "Memorial Day",
      "Independence Day",
      "Father's Day",
      "Mother's Day",
      "Flag Day",
      "Tax Day",
      "Cinco de Mayo",
      "St. Patrick's Day",
      "Thanksgiving Day",
      "Daylight Saving Time ends",
      "Presidents' Day",
      "Juneteenth",
    ])("skips the imported holiday %j", (summary) => {
      expect(build(summary)).toBeNull();
    });
  });
});

// No Name H3 switched from timed entries to all-day ones at #793, so the kennel went dark.
describe("No Name H3 all-day runs", () => {
  const build = (summary: string, description = "The No Name hash runs every Thursday at 7:00pm. More detrails to cum...") =>
    buildWithSeedConfig("No Name H3 Calendar", { summary, description, start: { date: "2026-12-31" }, status: "confirmed" });

  it("admits a run at the kennel's gathering time", () => {
    expect(build("N2H3 #806 - Don't Ask & Boner Spurs!")).toMatchObject({
      date: "2026-12-31",
      kennelTags: ["n2h3"],
      runNumber: 806,
      title: "N2H3 #806 - Don't Ask & Boner Spurs!",
      startTime: "18:45",
    });
  });

  it.each([
    ["N2H3 #805 - Weiner Retreiver! (B-day trail!)", "N2H3 #805 - Weiner Retreiver!"],
    ["N2H3 #792 Who: Prodigal Son of Dick Cheney (Squirt's Analversay Hash!)", "N2H3 #792 Who: Prodigal Son of Dick Cheney"],
  ])("does not read the occasion in %j as the hare", (summary, title) => {
    const event = build(summary);
    expect(event?.title).toBe(title);
    expect(event?.hares).toBeUndefined();
  });

  it("still reads a bracketed hare whose name ends in Trail", () => {
    expect(build("N2H3 #820 - Spring Fling (Snail Trail)")?.hares).toBe("Snail Trail");
  });

  it.each([
    ["N2H3 #804 - Squirts for Dick Chenny (with a little help from Cockjaw)", undefined],
    ["N2H3 #789 - Darkstar! (Also..Cockjaw's B-Day Trail!)", "Who: Darkstar Porkestra"],
  ])("keeps the whole title %j", (summary, description) => {
    expect(build(summary, description)?.title).toBe(summary);
  });

  it.each(["N2H3 #809 - Hare Needed", "N2H3 #814 - No Name Analversary (Hare needed?)"])("reads no hare from %j", (summary) => {
    const event = build(summary);
    expect(event).not.toBeNull();
    expect(event?.hares).toBeUndefined();
  });
});

// ── extractTitleFromDescription ──

describe("extractTitleFromDescription", () => {
  it("extracts first non-label line as title", () => {
    expect(extractTitleFromDescription("Green Dresses!! 👗\nHare: Ant Farmer!\nWhere: By the fountain"))
      .toBe("Green Dresses!");
  });

  it("returns undefined when first line is a label", () => {
    expect(extractTitleFromDescription("Hare: Someone\nWhere: Place")).toBeUndefined();
  });

  it("returns undefined for empty description", () => {
    expect(extractTitleFromDescription("")).toBeUndefined();
  });

  it("returns undefined for all-label description", () => {
    expect(extractTitleFromDescription("Hare: Bob\nWhere: Park\nTime: 2pm")).toBeUndefined();
  });

  it("skips URL-only lines", () => {
    expect(extractTitleFromDescription("https://example.com\nFun Run")).toBe("Fun Run");
  });

  it("strips trailing emoji from title", () => {
    expect(extractTitleFromDescription("St. Patrick's Day 🍀🍀🍀")).toBe("St. Patrick's Day");
  });

  it("collapses excessive punctuation", () => {
    expect(extractTitleFromDescription("GREEN DRESS RUN!!!!\nHare: Bob")).toBe("GREEN DRESS RUN!");
  });
});

// ── buildRawEventFromGCalItem — title fallback ──

describe("buildRawEventFromGCalItem — title fallback from description", () => {
  it("falls back to description title when summary equals kennel tag", () => {
    const item = {
      summary: "C2H3",
      description: "Green Dresses!! 👗 Hare: Ant Farmer! We are meeting by the fountain!",
      start: { dateTime: "2026-03-14T19:00:00-05:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "C2H3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Green Dresses!");
  });

  it("keeps original title when summary differs from kennel tag", () => {
    const item = {
      summary: "Special Green Dress Run",
      description: "Description text\nHare: Someone",
      start: { dateTime: "2026-03-14T19:00:00-05:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "C2H3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Special Green Dress Run");
  });

  it("keeps kennel tag as title when description has no usable title and no defaultTitle", () => {
    const item = {
      summary: "C2H3",
      description: "Hare: Bob\nWhere: The Park",
      start: { dateTime: "2026-03-14T19:00:00-05:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "C2H3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("C2H3");
  });

  it("uses defaultTitle when summary is just the kennel slug and description has no title", () => {
    const item = {
      summary: "ochump",
      description: "Cost: $5.00\nHare: Howdy Do Me\nDirections: 5 fwy to Tustin Ranch Road East",
      start: { dateTime: "2026-04-01T18:30:00-07:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "ochump", defaultTitle: "OC Hump" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("OC Hump");
  });

  it("falls back to description title when summary is a bare kennel code different from assigned tag", () => {
    const item = {
      summary: "OCHHH",
      description: "OC Hump Trail\nHare: Howdy Do Me\n11385 Pioneer Road, Tustin, CA",
      start: { dateTime: "2026-04-01T18:30:00-07:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "ochump" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("OC Hump Trail");
  });

  it("routes Maps URL from description to locationUrl and clears location", () => {
    const item = {
      summary: "Hash Run",
      description: "Location: https://maps.app.goo.gl/zpyewJa4kXbu2pnd9",
      start: { dateTime: "2026-03-15T14:00:00-04:00" },
      status: "confirmed",
    };
    const event = buildRawEventFromGCalItem(item, { defaultKennelTag: "lah3" });
    expect(event).not.toBeNull();
    expect(event!.location).toBeUndefined();
    expect(event!.locationUrl).toBe("https://maps.app.goo.gl/zpyewJa4kXbu2pnd9");
  });

  // #1677 Moooouston + #1705 Mosquito — umbrella calendar admins use the
  // description as scratch space, so `**update**` / freeform sentences leaked
  // into titles via the description-first-line fallback. The new
  // `preferDefaultTitleOverDescription` flag skips description fallback when
  // SUMMARY collapses to the bare kennel tag AND a defaultTitle is configured.
  describe("preferDefaultTitleOverDescription (#1677, #1705)", () => {
    it("uses defaultTitles[kennelTag] over description first line — #1677 Moooouston `**update**`", () => {
      const item = {
        summary: "Moooouston H3 -",
        description:
          "**update** \n\nStart is the parking lot by the Sam Houston statue, roughly 6101 Fannin St, as there's no street address in Google Maps when you select that lot.",
        start: { dateTime: "2026-04-27T19:00:00-05:00" },
        status: "confirmed",
      };
      const config = {
        kennelPatterns: [["Moooouston H3|Moooo?uston", "moooouston-h3"]] as [string, string][],
        defaultKennelTag: "h4-tx",
        defaultTitles: { "moooouston-h3": "Moooouston H3 Trail" },
        preferDefaultTitleOverDescription: true,
      };
      const event = buildRawEventFromGCalItem(item, config);
      expect(event).not.toBeNull();
      expect(event!.title).toBe("Moooouston H3 Trail");
      expect(event!.kennelTags).toContain("moooouston-h3");
    });

    it("uses defaultTitles[kennelTag] over description first line — #1705 Mosquito sentence leak", () => {
      const item = {
        summary: "Mosquito H3",
        description:
          "Broke back ranger is laying a 3 mil3 a to a.\n\n\nMosquito H3 runs on the first and third Wednesdays of the month on the west side of Houston.",
        start: { dateTime: "2025-08-06T19:00:00-05:00" },
        status: "confirmed",
      };
      const config = {
        kennelPatterns: [["Mosquito H3|Mosquito", "mosquito-h3"]] as [string, string][],
        defaultKennelTag: "h4-tx",
        defaultTitles: { "mosquito-h3": "Mosquito H3 Trail" },
        preferDefaultTitleOverDescription: true,
      };
      const event = buildRawEventFromGCalItem(item, config);
      expect(event).not.toBeNull();
      expect(event!.title).toBe("Mosquito H3 Trail");
      expect(event!.kennelTags).toContain("mosquito-h3");
    });

    it("preserves description first-line title when flag is OFF (default behaviour for single-kennel calendars)", () => {
      // Regression guard for 4X2 H4 / Chicagoland — without the opt-in flag
      // the existing description-fallback path stays intact.
      const item = {
        summary: "C2H3",
        description: "Green Dresses!! 👗 Hare: Ant Farmer!",
        start: { dateTime: "2026-03-14T19:00:00-05:00" },
        status: "confirmed",
      };
      const event = buildRawEventFromGCalItem(item, { defaultKennelTag: "C2H3", defaultTitle: "C2H3 Trail" });
      expect(event).not.toBeNull();
      expect(event!.title).toBe("Green Dresses!");
    });

    it("falls through to description fallback when flag is set but no defaultTitle configured", () => {
      // Safety: an opt-in source that forgets to configure defaultTitle/
      // defaultTitles[kennelTag] still gets the description fallback —
      // otherwise the title would silently equal the kennel slug.
      const item = {
        summary: "C2H3",
        description: "Green Dresses!! 👗 Hare: Ant Farmer!",
        start: { dateTime: "2026-03-14T19:00:00-05:00" },
        status: "confirmed",
      };
      const event = buildRawEventFromGCalItem(item, {
        defaultKennelTag: "C2H3",
        preferDefaultTitleOverDescription: true,
      });
      expect(event).not.toBeNull();
      expect(event!.title).toBe("Green Dresses!");
    });
  });

  // #1677 — even without the opt-in flag, the description-first-line path
  // must reject obvious markdown admin markers so non-umbrella calendars
  // get the same protection.
  describe("extractTitleFromDescription markdown admin marker rejection (#1677)", () => {
    it.each([
      "**update**",
      "**EDIT**",
      "**Note**",
      "*update*",
      "***notice***",
    ])("rejects %s as a candidate title", (marker) => {
      const item = {
        summary: "C2H3",
        description: `${marker}\n\nGreen Dresses!! 👗`,
        start: { dateTime: "2026-03-14T19:00:00-05:00" },
        status: "confirmed",
      };
      const event = buildRawEventFromGCalItem(item, { defaultKennelTag: "C2H3" });
      expect(event).not.toBeNull();
      // Marker rejected → next line wins, not the marker itself.
      expect(event!.title).toBe("Green Dresses!");
    });

    it("preserves real titles that happen to contain markdown bold mid-string", () => {
      // Conservative: only WHOLE-line `*name*` markers with admin keywords
      // get rejected. A real title like "**Green Dresses** Anniversary" passes
      // through (`anniversary` isn't an admin keyword).
      const item = {
        summary: "C2H3",
        description: "**Green Dresses** Anniversary Trail\n\nMeet at the park.",
        start: { dateTime: "2026-03-14T19:00:00-05:00" },
        status: "confirmed",
      };
      const event = buildRawEventFromGCalItem(item, { defaultKennelTag: "C2H3" });
      expect(event).not.toBeNull();
      expect(event!.title).toBe("**Green Dresses** Anniversary Trail");
    });
  });
});

// ── extractLocationFromDescription ──

describe("extractLocationFromDescription", () => {
  it("extracts WHERE: pattern", () => {
    expect(extractLocationFromDescription("WHERE: Portland Saturday Market fountain")).toBe("Portland Saturday Market fountain");
  });

  it("extracts Location: pattern", () => {
    expect(extractLocationFromDescription("Hare: Someone\nLocation: 123 Main St, Portland, OR")).toBe("123 Main St, Portland, OR");
  });

  it("extracts Meet at: pattern", () => {
    expect(extractLocationFromDescription("Meet at: Central Park")).toBe("Central Park");
  });

  it("truncates at next label", () => {
    expect(extractLocationFromDescription("WHERE: The Park\nWhen: 7pm")).toBe("The Park");
  });

  it("returns undefined for placeholder", () => {
    expect(extractLocationFromDescription("WHERE: TBD")).toBeUndefined();
  });

  it("returns undefined when too short", () => {
    expect(extractLocationFromDescription("WHERE: NY")).toBeUndefined();
  });

  it("returns undefined when no pattern matches", () => {
    expect(extractLocationFromDescription("Just a regular description")).toBeUndefined();
  });

  it("truncates at URL", () => {
    expect(extractLocationFromDescription("WHERE: The Pub https://maps.google.com/foo")).toBe("The Pub");
  });

  it("extracts Address: pattern", () => {
    expect(extractLocationFromDescription("Address: 456 Oak Ave, Suite 100")).toBe("456 Oak Ave, Suite 100");
  });

  it("extracts Start: label with coordinates and place name (KAW!H3 format)", () => {
    const desc = "Hare: Gayzelle\nTrail: Mostly pavement\nStart: 30.290552, -97.772365, the corner of Enfield and Exposition\nBring: virgins";
    expect(extractLocationFromDescription(desc)).toBe("30.290552, -97.772365, the corner of Enfield and Exposition");
  });

  // #1999 BAH3 — the Start: venue carries a trailing "(lat, lng)" parenthetical.
  // Strip it so the display name is the venue; the coords are captured
  // separately by the structured/coord-only paths.
  it("strips a trailing coordinate parenthetical from a Start: venue (#1999 BAH3)", () => {
    const desc = "Hares: Princess Jizzmine, Blinded by the Spooge, PITA\nStart: Park in Branch Ave Metro (38.82660995778677, -76.9157443867748)";
    expect(extractLocationFromDescription(desc)).toBe("Park in Branch Ave Metro");
  });

  it("returns undefined when Start: value is a time string", () => {
    expect(extractLocationFromDescription("Start: 6:30pm\nWhere: The Park")).toBe("The Park");
  });

  it("returns undefined for Start: with bare time", () => {
    expect(extractLocationFromDescription("Start: 7:00 PM")).toBeUndefined();
  });

  it("extracts bare LOCATION label with URL line then place name (Mr. Happy's format)", () => {
    const desc = "🍆🍅🥒Veggie hash🍆🍅🥒\n\nLOCATION\nhttps://maps.app.goo.gl/NGW5BNYxe8mNCXyv7\nVista del Prado Park\n\nWe're the Mr. Happy's Hashers";
    expect(extractLocationFromDescription(desc)).toBe("Vista del Prado Park");
  });

  it("extracts bare WHERE label with no URL line", () => {
    expect(extractLocationFromDescription("WHERE\nCentral Park")).toBe("Central Park");
  });

  it("extracts bare LOCATION label without URL intermediary", () => {
    expect(extractLocationFromDescription("LOCATION\nThe Old Pub, 123 Main St")).toBe("The Old Pub, 123 Main St");
  });

  it("returns undefined for Start: with 24-hour time", () => {
    expect(extractLocationFromDescription("Start: 18:30")).toBeUndefined();
  });

  it("returns undefined for a time followed by a note in brackets (#4044)", () => {
    expect(extractLocationFromDescription("meet: 3:30 pm (note earlier start time)")).toBeUndefined();
    expect(extractLocationFromDescription("Meet: 18:30 (sharp)")).toBeUndefined();
  });

  it("keeps a venue in brackets after a time", () => {
    expect(extractLocationFromDescription("Meet: 7:00 pm (at the Tipsy Cow, 123 Main St)")).toBe("7:00 pm (at the Tipsy Cow, 123 Main St)");
  });

  it("keeps a venue that only opens with a time-like number", () => {
    expect(extractLocationFromDescription("Meet: 5:30 Club (upstairs)")).toBe("5:30 Club (upstairs)");
  });

  it("returns undefined for Start: with bare time (no am/pm)", () => {
    expect(extractLocationFromDescription("Start: 7:00")).toBeUndefined();
  });

  it("returns Maps short URL as-is when it is the entire location value (LAH3 pattern)", () => {
    expect(extractLocationFromDescription("Location: https://maps.app.goo.gl/zpyewJa4kXbu2pnd9?g_st=a"))
      .toBe("https://maps.app.goo.gl/zpyewJa4kXbu2pnd9?g_st=a");
  });

  it("still truncates inline URL when location has text before it", () => {
    expect(extractLocationFromDescription("WHERE: The Pub https://maps.google.com/foo")).toBe("The Pub");
  });

  it("extracts 'Start Address:' label (Voodoo H3 format)", () => {
    const desc = "Hare & Co-Hares: Steven with a D\nStart Address: 128 S Roadway St., New Orleans, LA 70124\nHash Cash: $7";
    expect(extractLocationFromDescription(desc)).toBe("128 S Roadway St., New Orleans, LA 70124");
  });

  it("extracts 'Start Address:' with venue name prefix", () => {
    const desc = "Start Address: St. Patrick Playground - meet at the corner by 501 S Bernadotte St. New Orleans, LA 70119";
    expect(extractLocationFromDescription(desc)).toBe("St. Patrick Playground - meet at the corner by 501 S Bernadotte St. New Orleans, LA 70119");
  });

  // ── #1328 DeMon H3 — `WHERE:` (with colon) on its own line, address on the next ──
  it("(#1328) extracts WHERE: label-then-newline value (DeMon shape)", () => {
    const desc = [
      "WHERE:",
      "The bridge across the street from 1701 Orleans Street",
      "https://maps.app.goo.gl/yuha3P2b8qKHWAqH7",
      "",
      "HOW (much):$5 hash cash",
    ].join("\n");
    expect(extractLocationFromDescription(desc)).toBe(
      "The bridge across the street from 1701 Orleans Street",
    );
  });

  // ── #1329 Flour City H3 — `Where:` empty followed by `When: 5:69` must NOT leak ──
  it("(#1329) rejects empty WHERE: followed by When: 5:69 sibling label", () => {
    const desc = [
      "Hare: Vowel movement",
      "Where:",
      "When: 5:69",
      "Why:",
      "How: $5 hash cash",
      "Venmo or PayPal: fch3trails@gmail.com",
    ].join("\n");
    // Bare-label-with-colon regex captures "When: 5:69" candidate, but
    // isNonAddressText(NON_ADDRESS_RE) rejects "when:" prefix.
    expect(extractLocationFromDescription(desc)).toBeUndefined();
  });

  // Sibling labels that could appear as the first line under an empty
  // `Where:` — the next-line scan must not surface them as the venue.
  // BARE_LABEL_RE captures them but isNonAddressText (or the trailing-space
  // discard for whitespace-only LABEL captures) rejects them downstream.
  it.each([
    // No-trailing-space variants (BARE_LABEL_RE captures the next line directly).
    ["How: $5 hash cash", "Where:\nHow: $5 hash cash"],
    ["Hash Cash: $5", "Where:\nHash Cash: $5"],
    ["Venmo or PayPal: trails@example.com", "Where:\nVenmo or PayPal: trails@example.com"],
    ["Pre-Lube: Bar X", "Where:\nPre-Lube: Bar X"],
    ["On-After: Tavern", "Where:\nOn-After: Tavern"],
    ["Hares: Alice and Bob", "Where:\nHares: Alice and Bob"],
    ["Hare(s): Alice", "Where:\nHare(s): Alice"],
    // Trailing-whitespace + blank-line variants — empty LABEL capture
    // discards, BARE then fails on the blank line (#1495).
    ["trailing space", "Where: \n\nHow: $5 hash cash"],
    ["multiple spaces", "Where:   \n\nHow: $5 hash cash"],
    ["tab", "Where:\t\n\nHow: $5 hash cash"],
  ])("rejects empty WHERE: followed by sibling label %j", (_label, desc) => {
    expect(extractLocationFromDescription(desc)).toBeUndefined();
  });

  // ── #1328 follow-up: WHERE:\n<coords>\n<venue> — coords get rejected, venue captured next ──
  // Current behaviour (limited): description's `WHERE:\n<coord-line>\n<venue>` only captures
  // the first line. When that's coord-shaped we reject it (returns undefined) rather than
  // surface coords as the display name. The kennel-centroid fallback then takes over. Picking
  // up `<venue>` from the second line is a future improvement tracked separately.
  it("(#1328 follow-up) rejects coord-shaped first line under WHERE: (returns undefined)", () => {
    const desc = "WHERE:\n42.38948, -83.0508\nHamtramck Stadium\nHamtramck, MI";
    expect(extractLocationFromDescription(desc)).toBeUndefined();
  });

  // Live description fetched from flourcitymismanagement@gmail.com for the
  // "Fetch" event (2026-05-28). The full template-shape fixture is pinned
  // alongside the it.each above so a regex rewrite that re-introduces the
  // leak surfaces with the exact production input, not just a synthetic
  // minimal shape.
  it("(#1495) rejects empty `Where: ` in the live Flour City description", () => {
    const desc = [
      "Hare:",
      "",
      "Where: ",
      "",
      "When: 5:69",
      "",
      "Why:",
      "",
      "How: $5 hash cash ",
      "",
      "Venmo or PayPal: fch3trails@gmail.com",
    ].join("\n");
    expect(extractLocationFromDescription(desc)).toBeUndefined();
  });

  // Multi-line venue conventions: `Where:` (with or without trailing
  // whitespace) followed by the real address on the next line must still
  // surface the venue. Empty LABEL captures discard and retry against
  // BARE_LABEL_RE, which captures the next non-empty line.
  it.each([
    ["no trailing space", "Where:\nOatka Creek Park", "Oatka Creek Park"],
    ["trailing space", "Where: \nOatka Creek Park", "Oatka Creek Park"],
    ["intervening Maps URL line", "Where: \nhttps://maps.google.com/foo\nOatka Creek Park", "Oatka Creek Park"],
    // Same-line quoted venue (live Flour City "Asserole Trail" description).
    [
      "same-line quoted venue",
      'What: Asserole Trail \nWhere: "Oatka Creek Park"\n\n\n\nHow: $5 hash cash',
      '"Oatka Creek Park"',
    ],
  ])("recovers multi-line `Where:` venue (%s)", (_label, desc, expected) => {
    expect(extractLocationFromDescription(desc)).toBe(expected);
  });
});

// ── extractTimeFromDescription ──

describe("extractTimeFromDescription", () => {
  it("extracts Pack Meet time", () => {
    expect(extractTimeFromDescription("Pack Meet: 6:30pm")).toBe("18:30");
  });

  it("extracts When: time", () => {
    expect(extractTimeFromDescription("When: Monday March 23th 7:00 PM")).toBe("19:00");
  });

  it("extracts Time: pattern", () => {
    expect(extractTimeFromDescription("Time: 4:00 pm")).toBe("16:00");
  });

  it("extracts Circle time", () => {
    expect(extractTimeFromDescription("Circle: 6:30 PM")).toBe("18:30");
  });

  it("extracts Chalk Talk time", () => {
    expect(extractTimeFromDescription("Chalk Talk: 5:45 pm")).toBe("17:45");
  });

  it("returns undefined when no time found", () => {
    expect(extractTimeFromDescription("Just some text with no time")).toBeUndefined();
  });

  it("extracts Start: time", () => {
    expect(extractTimeFromDescription("Start: 3:00 PM")).toBe("15:00");
  });

  // #1775 — NOH3 "go" time (goTimeWins): the start is the "go" time, not the
  // "show" time, and the Start: label often carries no concrete location.
  // "go" must be terminal (punctuation or end-of-string) so prose like
  // "8pm go home" doesn't set a wrong start time (CodeRabbit review).
  it.each([
    ["Start @ TBA. 6pm show, 6:30pm go. $8 hash cash.", "18:30"],
    ["Start @ The Mint, 6pm show, 6:30pm go. $8 hash cash", "18:30"],
    ["6pm show, 7pm go", "19:00"], // bare-hour go, end of string
    ["Doors at 5:30pm, 6:00pm go", "18:00"],
    ["6pm show, 6:30pm go!", "18:30"], // exclamation punctuation
    ["6pm show, 6:30pm go,", "18:30"], // comma punctuation
  ])("promotes the go time from %j when goTimeWins", (desc, expected) => {
    expect(extractTimeFromDescription(desc, true)).toBe(expected);
  });

  it.each([
    "8pm go home whenever",
    "5pm go-kart social",
    "We go at 6:30pm.",
  ])("does not treat %j as a go time", (desc) => {
    expect(extractTimeFromDescription(desc, true)).toBeUndefined();
  });

  it("ignores the go time when goTimeWins is off (default, ~200 calendars)", () => {
    // Other calendars keep label-only behavior: a "<time> go" prose phrase must
    // not be promoted to the start time.
    expect(extractTimeFromDescription("6pm show, 6:30pm go")).toBeUndefined();
    // The same string DOES yield the go time once goTimeWins is enabled (NOH3).
    expect(extractTimeFromDescription("6pm show, 6:30pm go", true)).toBe("18:30");
    // A line-start label still wins and the trailing "go" prose is ignored.
    expect(extractTimeFromDescription("Start: 6:30 PM\n8pm go home whenever")).toBe("18:30");
  });
});

// ── NOH3 hares from description prose (#1774) — scoped seed config patterns ──

describe("NOH3 Google Calendar — hares from description prose (#1774)", () => {
  const noh3Source = SOURCES.find((s) => s.name === "NOH3 Google Calendar");
  if (!noh3Source?.config) throw new Error("NOH3 Google Calendar seed config missing");
  const config = noh3Source.config as { harePatterns?: string[] };
  if (!config.harePatterns?.length) throw new Error("NOH3 harePatterns seed config missing");
  const compiledHarePatterns = compilePatterns(config.harePatterns);

  it.each([
    [
      "Join Cavity Search, Yank My Doodle and Lefty Loosey as we cheers to the start of Hurricane Season at The Mint.",
      "Cavity Search, Yank My Doodle and Lefty Loosey",
    ],
    [
      "Spit in My Face, I'd Pork Her and Penis Colada are leading this one.",
      "Spit in My Face, I'd Pork Her and Penis Colada",
    ],
    // Real NOH3 rows repeat a "💦Monday, June 8- Hash #1961- " prefix on the
    // hare line; the capture must skip it (hyphens/# break the char run).
    [
      "💦Monday, June 8- Hash #1961- Spit in My Face, I'd Pork Her and Penis Colada are leading this one. Start @ TBA. 6pm show, 6:30pm go. $8 hash cash.",
      "Spit in My Face, I'd Pork Her and Penis Colada",
    ],
    [
      "🍆Monday, June 22- Hash #1963- CUM, CumMuter and Shitty Titties are taking us on an adventure. $8 hash cash.",
      "CUM, CumMuter and Shitty Titties",
    ],
    [
      "Cops Wives Matter, Daddy's Dick and Alittle 4Clitful are your trusty hares for this one.",
      "Cops Wives Matter, Daddy's Dick and Alittle 4Clitful",
    ],
    [
      "CUM, CumMuter and Shitty Titties are taking us on an adventure.",
      "CUM, CumMuter and Shitty Titties",
    ],
  ])("promotes hares from %j", (description, expected) => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Hash #1963",
        description,
        start: { dateTime: "2026-06-22T18:30:00-05:00" },
        status: "confirmed",
      },
      config,
      { compiledHarePatterns },
    );
    expect(result?.hares).toBe(expected);
  });

  it("does not invent hares from generic prose", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Hash #1964",
        description: "Bring flashlights and bug spray. The trail is mostly pavement.",
        start: { dateTime: "2026-07-06T18:30:00-05:00" },
        status: "confirmed",
      },
      config,
      { compiledHarePatterns },
    );
    expect(result?.hares).toBeUndefined();
  });
});

// ── extractTitleFromDescription — updated label filtering ──

describe("extractTitleFromDescription — updated label filtering", () => {
  it("skips Pack Meet lines", () => {
    expect(extractTitleFromDescription("Pack Meet: 6:30pm\nActual Title Here")).toBe("Actual Title Here");
  });

  it("skips pure time strings", () => {
    expect(extractTitleFromDescription("6:30pm\nReal Title")).toBe("Real Title");
  });

  it("skips Meeting lines", () => {
    expect(extractTitleFromDescription("Meeting: at the park\nTrail Name")).toBe("Trail Name");
  });

  it("skips Circle lines", () => {
    expect(extractTitleFromDescription("Circle: 7:00 PM\nSt. Patrick's Day Run")).toBe("St. Patrick's Day Run");
  });

  it("skips Chalk Talk lines", () => {
    expect(extractTitleFromDescription("Chalk Talk: 5:45 pm\nSummer Solstice")).toBe("Summer Solstice");
  });

  it("skips lines with embedded time patterns", () => {
    const desc = "Pack Meet: 6:30pm\nChalk Talk & Hares Off: 7:05pm\nPack Off: 7:20pm-ish";
    expect(extractTitleFromDescription(desc)).toBeUndefined();
  });

  it("skips schedule line even when label regex does not match compound label", () => {
    // "Chalk Talk & Hares Off:" doesn't match TITLE_LABEL_RE because of the "& Hares Off" part
    // But the schedule pattern ": 7:05pm" should still cause it to be skipped
    expect(extractTitleFromDescription("Chalk Talk & Hares Off: 7:05pm\nTrail Info")).toBe("Trail Info");
  });

  it("does not skip legitimate titles that mention times", () => {
    // Titles like "5K at 7:30pm" should NOT be filtered — only schedule lines (label: time)
    expect(extractTitleFromDescription("5K at 7:30pm")).toBe("5K at 7:30pm");
  });
});

// ── stripDatePrefix ──

describe("stripDatePrefix", () => {
  it("strips day + month + ordinal prefix", () => {
    expect(stripDatePrefix("Wed April 1st OH3 Full Moon #1365")).toBe("OH3 Full Moon #1365");
  });

  it("strips Saturday + month + date prefix", () => {
    expect(stripDatePrefix("Saturday March 28th Toga Hash")).toBe("Toga Hash");
  });

  it("strips abbreviated day + numeric date prefix", () => {
    expect(stripDatePrefix("Sat 3/28 Trail Name")).toBe("Trail Name");
  });

  it("returns original text when no date prefix", () => {
    expect(stripDatePrefix("OH3 Full Moon #1365")).toBe("OH3 Full Moon #1365");
  });

  it("returns original text when prefix would consume everything", () => {
    expect(stripDatePrefix("Wed April 1st")).toBe("Wed April 1st");
  });
});

// ── buildRawEventFromGCalItem — description fallbacks ──

describe("buildRawEventFromGCalItem — description fallback for location", () => {
  it("falls back to description location when item.location is missing", () => {
    const item = {
      summary: "Hash Run",
      description: "Hare: Someone\nWhere: The Old Pub, 123 Main St",
      start: { dateTime: "2026-03-15T14:00:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.location).toBe("The Old Pub, 123 Main St");
    expect(event!.locationUrl).toContain("google.com/maps");
  });

  it("prefers item.location over description", () => {
    const item = {
      summary: "Hash Run",
      description: "Where: Some Other Place",
      location: "The Real Place",
      start: { dateTime: "2026-03-15T14:00:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.location).toBe("The Real Place");
  });

  it("treats placeholder item.location as absent and falls back to description", () => {
    const item = {
      summary: "Hash Run",
      description: "Where: The Old Pub, 123 Main St",
      location: "TBD",
      start: { dateTime: "2026-03-15T14:00:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.location).toBe("The Old Pub, 123 Main St");
  });
});

describe("buildRawEventFromGCalItem — description fallback for time", () => {
  it("falls back to description time when dateTime yields no parseable time", () => {
    // dateTime without a T-separated time component — extractDateTimeFromGCalItem returns no startTime
    const item = {
      summary: "Hash Run",
      description: "Pack Meet: 6:30pm\nHare: Someone",
      start: { dateTime: "2026-03-15" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.startTime).toBe("18:30");
  });

  it("prefers dateTime-derived time over description time", () => {
    const item = {
      summary: "Hash Run",
      description: "Pack Meet: 6:00pm",
      start: { dateTime: "2026-03-15T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.startTime).toBe("18:30");
  });
});

// ── Title-embedded field extraction ──

describe("buildRawEventFromGCalItem — parenthetical hare extraction", () => {
  it("extracts hare name from trailing parenthetical", () => {
    const item = {
      summary: "Beantown #276 (Mr Rogers)",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "beantown" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Beantown #276");
    expect(event!.hares).toBe("Mr Rogers");
  });

  it("does not extract hares from instructional parenthetical", () => {
    const item = {
      summary: "BFMH3 Weekly Hash (Trail info usually posted Monday on website, or email for more details!)",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "BFM" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("BFMH3 Weekly Hash");
    expect(event!.hares).toBeUndefined();
  });

  it("does not override hares from description with parenthetical", () => {
    const item = {
      summary: "Hash #100 (Trail Name Here)",
      description: "Hare: Speedy",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("Speedy");
    // Parenthetical stays in title when hares already set from description
    expect(event!.title).toBe("Hash #100 (Trail Name Here)");
  });

  it("rejects descriptive parentheticals as hares", () => {
    const item = {
      summary: "Summer Trail (A to B)",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Summer Trail (A to B)");
    expect(event!.hares).toBeUndefined();
  });

  it("rejects directive parentheticals as hares", () => {
    const item = {
      summary: "Hash #200 (No Dogs)",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Hash #200 (No Dogs)");
    expect(event!.hares).toBeUndefined();
  });

  // #1444 — Larryville "DP (dirtier pickle)": uppercase initials immediately
  // before the parenthetical, lowercase expansion whose word-count and
  // first-letter sequence match the initials. The wordplay detector is
  // narrow enough that legit hash names — including lowercase-multi-word
  // names that don't follow the initials pattern — still extract.
  it("(#1444) rejects initials-wordplay parenthetical (DP / dirtier pickle)", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "LH3 #670 DP (dirtier pickle)",
        start: { dateTime: "2026-02-19T18:30:00-06:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "lh3-ks" },
    );
    expect(event).not.toBeNull();
    expect(event!.title).toBe("LH3 #670 DP (dirtier pickle)");
    expect(event!.hares).toBeUndefined();
  });

  // #3579 / #3707: a sentence ending in brackets and a whole-title acronym's expansion stay
  // in the title; a Title Case name after a longer title is still a hare.
  it.each<[string, string, string | undefined]>([
    ["AH3 #2308 BQ is legal (in some states & territories)", "AH3 #2308 BQ is legal (in some states & territories)", undefined],
    ["DOM (Drinking on Monday)", "DOM (Drinking on Monday)", undefined],
    ["Trail JB (Just Bob)", "Trail JB", "Just Bob"],
    ["Beer Mile (Into the Woods)", "Beer Mile", "Into the Woods"],
  ])("(#3579/#3707) %j", (summary, title, hares) => {
    const event = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-12-20T14:00:00-06:00" }, status: "confirmed" },
      { defaultKennelTag: "TEST" },
    );
    expect(event!.title).toBe(title);
    expect(event!.hares).toBe(hares);
  });

  // #3747 Flour City: a run asking for a co-hare already has a hare; it is not a placeholder.
  it("(#3747) keeps a run whose title asks for a co-hare", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "Figging Trail: VIRGIN LAY - Co-Hare Needed", start: { dateTime: "2026-11-08T14:10:00-05:00" }, status: "confirmed" },
      { defaultKennelTag: "flour-city" },
    );
    expect(event).not.toBeNull();
  });

  // Acronym + status-word parentheticals never extract as hares.
  it.each<[string, string]>([
    ["trail distance acronym", "Tropical Trail (5K)"],
    ["AM time marker", "Beach Trail (AM)"],
    ["PM time marker", "Beach Trail (PM)"],
    ["BYOB acronym", "Hash Run (BYOB)"],
    ["TBD placeholder", "Mystery Trail (TBD)"],
    ["postponed status", "Spring Trail (postponed)"],
  ])("(#1444) preserves %s in title", (_, summary) => {
    const event = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-01T18:30:00-04:00" }, status: "confirmed" },
      { defaultKennelTag: "TEST" },
    );
    expect(event).not.toBeNull();
    expect(event!.title).toBe(summary);
    expect(event!.hares).toBeUndefined();
  });

  // #3280 / #3291: a cancelled run is dropped like a GCal status "cancelled", so
  // reconcile cancels its event; the status word never reaches the hares.
  it.each(["Spring Trail (canceled)", "Spring Trail (cancelled)"])("(#1444) drops %j", (summary) => {
    const event = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-01T18:30:00-04:00" }, status: "confirmed" },
      { defaultKennelTag: "TEST" },
    );
    expect(event).toBeNull();
  });

  // Legit hash-name parentheticals — Title Case, lowercase, mixed-case
  // 2-char acronym — must keep extracting. Hashers commonly use short
  // all-caps names like "DJ" / "MJ" / "FBI" (Codex review on this PR).
  it.each<[string, string, string, string]>([
    ["two-word Title Case", "Trail #100 (Banana Boat)", "Trail #100", "Banana Boat"],
    ["Just Bob hash name", "Hash #50 (Just Bob)", "Hash #50", "Just Bob"],
    ["The Iceman", "Voodoo #1032 (The Iceman)", "Voodoo #1032", "The Iceman"],
    // Lowercase-multi-word that is NOT an initials expansion (no preceding
    // all-caps token). Real lowercase hash names survive.
    ["lowercase phrase, no initials prefix", "Trail #100 (banana boat)", "Trail #100", "banana boat"],
    ["lowercase phrase, kennel-code prefix", "Hashville Trail (dirty whore)", "Hashville Trail", "dirty whore"],
    // 2-char all-caps hash names — common in hashing (DJ, MJ, JFK refs).
    // The ACRONYM_PAREN_RE allowlist is narrow enough that these survive.
    ["2-char all-caps initials hash name", "Hash #200 (DJ)", "Hash #200", "DJ"],
    // Initials-wordplay shape but Title-Case expansion → NOT wordplay,
    // extract as real hares.
    ["matching initials with Title-Case expansion", "JB (Just Bob)", "JB", "Just Bob"],
  ])("(#1444) extracts %s as hares", (_, summary, expectedTitle, expectedHares) => {
    const event = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-01T18:30:00-04:00" }, status: "confirmed" },
      { defaultKennelTag: "TEST" },
    );
    expect(event).not.toBeNull();
    expect(event!.title).toBe(expectedTitle);
    expect(event!.hares).toBe(expectedHares);
  });
});

describe("buildRawEventFromGCalItem — #1547 date-range parenthetical rejection", () => {
  it("strips '(Friday 5/22-Monday 5/25)' date range from ABQ campout title and does NOT set hares", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "DoT Birthday Weekend Campout (Friday 5/22-Monday 5/25)",
        start: { dateTime: "2026-05-22T12:00:00-06:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "abqh3" },
    );
    expect(event).not.toBeNull();
    expect(event!.title).toBe("DoT Birthday Weekend Campout");
    expect(event!.hares).toBeUndefined();
  });

  it.each<[string]>([
    ["Trail Camp (May 22-25)"],         // word-range, no slashes — preserved (not a M/D pair)
    ["Trail Camp (5/22-5/25)"],         // bare slash range
    ["Trail #100 (Fri 5/22 - Mon 5/25)"], // weekday-abbreviated slash range
  ])("strips slash-date paren from %s", (summary) => {
    const event = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-05-22T12:00:00-06:00" }, status: "confirmed" },
      { defaultKennelTag: "abqh3" },
    );
    expect(event).not.toBeNull();
    if (summary.includes("/")) {
      // Slash pattern: paren is treated as instructional date hint → stripped, no hares.
      expect(event!.title).not.toMatch(/\(/);
      expect(event!.hares).toBeUndefined();
    }
  });
});

describe("buildRawEventFromGCalItem — w/ hare-location extraction", () => {
  it("extracts hares and location from 'w/' pattern", () => {
    const item = {
      summary: "Passover Trail w/ Mongo & Tatas - Dupont Circle",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "EWH3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Passover Trail");
    expect(event!.hares).toBe("Mongo & Tatas");
    expect(event!.location).toBe("Dupont Circle");
  });

  it("does not match 'with' (only matches 'w/' abbreviation)", () => {
    const item = {
      summary: "Running with Bears - Riverside Park",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "EWH3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Running with Bears - Riverside Park");
    expect(event!.hares).toBeUndefined();
  });

  it("does not override location from item.location", () => {
    const item = {
      summary: "Trail w/ SomeHare - Somewhere",
      location: "123 Main St, Washington, DC",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "EWH3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Trail");
    expect(event!.hares).toBe("SomeHare");
    expect(event!.location).toBe("123 Main St, Washington, DC");
  });

  it("rejects placeholder values in w/ captures", () => {
    const item = {
      summary: "Hash Run w/ TBD - TBA",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Hash Run");
    expect(event!.hares).toBeUndefined();
    expect(event!.location).toBeUndefined();
  });
});

// ── Dash-separated title cleanup ──

describe("buildRawEventFromGCalItem — dash-separated hare/location extraction", () => {
  it("extracts hares from ' - Hare: Name' suffix", () => {
    const item = {
      summary: "H5 Hash Run#2297 - Makiki District Park - Hare: Double Dipped Tip",
      location: "Makiki District Park",
      start: { dateTime: "2026-03-31T17:00:00-10:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "H5" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("Double Dipped Tip");
    expect(event!.title).toBe("H5 Hash Run#2297");
  });

  it("extracts hares from ' - Hares: Names' suffix (OCHHH)", () => {
    const item = {
      summary: "OCHHH - Hares: Some Really Cool Peeps",
      start: { dateTime: "2026-04-05T17:00:00-07:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "OCHHH" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("Some Really Cool Peeps");
    expect(event!.title).toBe("OCHHH");
  });

  it("preserves prefix as title in 'Name - Location TBD' (EWH3 placeholder, #1127)", () => {
    // Without an explicit hare delimiter (`w/`, `Hare:`, `hared by`) the
    // prefix is the trail title — never assume it's a hare name. EWH3's
    // "Autism Speaks for Deities & Friends! - Location TBD" was previously
    // routed to `hares` and the title clobbered with `defaultTitle`.
    const item = {
      summary: "Captain Jack Swallows - Location TBD",
      start: { dateTime: "2026-04-09T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "EWH3", defaultTitle: "Everyday is Wednesday H3 Trail" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.hares).toBeUndefined();
    expect(event!.title).toBe("Captain Jack Swallows");
  });

  it("extracts hares from 'hared by Name' suffix (Voodoo H3)", () => {
    const item = {
      summary: "Voodoo Trail #1032 hared by The Iceman Thumbeth",
      start: { dateTime: "2026-03-12T23:30:00Z" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "VOO" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("The Iceman Thumbeth");
    expect(event!.title).toBe("Voodoo Trail #1032");
  });

  it("replaces address-as-title with kennel tag", () => {
    const item = {
      summary: "11385 Pioneer Road, Tustin, CA",
      start: { dateTime: "2026-04-08T18:30:00-07:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "OC Hump" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("OC Hump");
    expect(event!.location).toBe("11385 Pioneer Road, Tustin, CA");
  });

  it("strips known location suffix from title", () => {
    const item = {
      summary: "Hash Run #100 - Central Park",
      location: "Central Park",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "TEST" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Hash Run #100");
    expect(event!.location).toBe("Central Park");
  });
});

// ── #1397 + #1420 Flour City regression fixtures (live descriptions) ──
//
// Both issues reported the same kennel template (Hare/Where/When/Why/How/What
// labels with some lines blank). Issue snapshots predate the #1329 / sibling-
// label fix; lock these exact live descriptions into the suite so the
// mis-routing never reappears.
describe("buildRawEventFromGCalItem — Flour City template (#1397, #1420)", () => {
  // Live event 2026-05-14: "How: Vowel Movement" template prefix, no Hare: line.
  // Bug #1397: summary "Vowel movement" had been leaking into haresText.
  it("(#1397) does not leak summary into haresText when description has no Hare: line", () => {
    const description = [
      `How: Vowel Movement `,
      `In celebration of colonoscopy prep day, I've decided to lay a shitty trail.`,
      `Where:`,
      `Powder Mill Park: That big parking lot off of Woolston Road (you know the one)`,
      `When: 5:69pm, hare off soon after.`,
      `How: $5 hash cash`,
    ].join("\n");
    const item = {
      summary: "Vowel movement",
      description,
      location: "https://maps.app.goo.gl/kere3FAcvUzzLQFZ7?g_st=ic",
      start: { dateTime: "2026-05-14T18:10:00-04:00" },
      status: "confirmed",
    };
    const event = buildRawEventFromGCalItem(item, { defaultKennelTag: "flour-city" });
    expect(event).not.toBeNull();
    expect(event!.hares).toBeUndefined();
    expect(event!.title).toBe("Vowel movement");
  });

  // Live event 2026-05-21: blank Where: line, populated How: line — bug #1420
  // had "How: $5 hash cash Venmo or PayPal: …" leaking as locationName.
  it("(#1420) does not surface 'How:' template line as locationName when Where: is empty", () => {
    const description = [
      `What: Asserole Trail `,
      `Where: `,
      ``,
      ``,
      `How: $5 hash cash Venmo or PayPal: fch3trails@gmail.com`,
    ].join("\n");
    const item = {
      summary: "Asserole Trail",
      description,
      location: "",
      start: { dateTime: "2026-05-21T18:09:00-04:00" },
      status: "confirmed",
    };
    const event = buildRawEventFromGCalItem(item, { defaultKennelTag: "flour-city" });
    expect(event).not.toBeNull();
    expect(event!.location).toBeUndefined();
    expect(event!.title).toBe("Asserole Trail");
  });
});

describe("buildRawEventFromGCalItem — non-English country name stripping", () => {
  it("strips French country suffix from location", () => {
    const item = {
      summary: "FCH3 Hash Run",
      location: "Lucien Morin Park, 1135 Empire Blvd, Rochester, NY 14609, États-Unis",
      start: { dateTime: "2026-04-01T18:30:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "FCH3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.location).toBe("Lucien Morin Park, 1135 Empire Blvd, Rochester, NY 14609");
  });
});

// ── extractWhatFieldFromDescription + 4X2H4 / Chicagoland title fix (#496) ──

describe("extractWhatFieldFromDescription", () => {
  it("captures the value of a `What:` line", () => {
    expect(extractWhatFieldFromDescription("What: 4x2 H4 No. 124\nWhen: Tuesday 4/7"))
      .toBe("4x2 H4 No. 124");
  });

  it("is case-insensitive", () => {
    expect(extractWhatFieldFromDescription("WHAT: Some Trail Name")).toBe("Some Trail Name");
  });

  it("returns undefined when no What: line is present", () => {
    expect(extractWhatFieldFromDescription("Hare: Bob\nWhere: Park")).toBeUndefined();
  });

  it("returns undefined for an empty value", () => {
    expect(extractWhatFieldFromDescription("What: \nWhere: Park")).toBeUndefined();
  });

  it("does not match `What` embedded mid-line", () => {
    expect(extractWhatFieldFromDescription("Look at What: this looks like")).toBeUndefined();
  });

  it("does not match a word that ends in `What` (e.g. `SoWhat:`)", () => {
    // \b before `What` rejects mid-word matches even when the line otherwise
    // looks label-shaped — the value here is on its own line.
    expect(extractWhatFieldFromDescription("foo\nSoWhat: trail")).toBeUndefined();
  });

  it("does not match a word that starts with `What` (e.g. `WhatNot:`)", () => {
    expect(extractWhatFieldFromDescription("WhatNot: trail")).toBeUndefined();
  });
});

describe("buildRawEventFromGCalItem — 4X2H4 stale-default title fix (#496/#497)", () => {
  // Mirrors the live Chicagoland calendar 4X2H4 event shape:
  //   SUMMARY = "4X2 H4" (the kennel slug, not a real title)
  //   DESCRIPTION carries the canonical name in `What:` and the run number too
  // The kennelPatterns map "4X2|4x2" → "4x2h4", so kennelTag = "4x2h4" and the
  // SUMMARY-vs-tag equality used to fail (whitespace mismatch), leaving every
  // event titled "4X2 H4". The fix relaxes that comparison and prefers
  // `What:` over the generic first-non-label heuristic.
  const item = {
    summary: "4X2 H4",
    description: "What: 4x2 H4 No. 124\nWhen: Tuesday 4/7, 6:30 pm, on-out at 7:00 sharp!\nWhere: Life on Marz Community Club\nHare: Lifa",
    location: "Life on Marz Community Club",
    start: { dateTime: "2026-04-07T18:30:00-05:00" },
    status: "confirmed",
  };
  const config = {
    kennelPatterns: [["4X2|4x2", "4x2h4"]] as [string, string][],
    defaultKennelTag: "ch3",
    runNumberPatterns: [String.raw`What:\s*4x2\s*H4\s*No\.?\s*(\d+)`],
  };

  it("extracts the title from the `What:` line", () => {
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("4x2 H4 No. 124");
  });

  it("extracts the run number from the description via runNumberPatterns", () => {
    // Caller (the adapter) pre-compiles patterns once per scrape and threads them in.
    const compiledRunNumberPatterns = [/What:\s*4x2\s*H4\s*No\.?\s*(\d+)/i];
    const event = buildRawEventFromGCalItem(item, config, { compiledRunNumberPatterns });
    expect(event!.runNumber).toBe(124);
  });

  it("still extracts hares from the existing Hare: line", () => {
    const event = buildRawEventFromGCalItem(item, config);
    expect(event!.hares).toBe("Lifa");
  });

  it("falls back to defaultTitle when description has no What: line", () => {
    const noWhat = { ...item, description: "When: Tuesday 4/7\nHare: Lifa" };
    const event = buildRawEventFromGCalItem(noWhat, { ...config, defaultTitle: "4x2 H4 Trail" });
    expect(event!.title).toBe("4x2 H4 Trail");
  });

  it("leaves the title as the SUMMARY when no fallback is configured and no What: line exists", () => {
    const noWhat = { ...item, description: "When: Tuesday 4/7" };
    const event = buildRawEventFromGCalItem(noWhat, config);
    // No What:, no defaultTitle → title stays as the SUMMARY
    expect(event!.title).toBe("4X2 H4");
  });
});

describe("endTime extraction (#504)", () => {
  it("extracts local HH:MM from end.dateTime", () => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({
        start: { dateTime: "2026-08-15T10:00:00-07:00" },
        end: { dateTime: "2026-08-15T13:00:00-07:00" },
      }),
      { defaultKennelTag: "test" },
    );
    expect(event!.startTime).toBe("10:00");
    expect(event!.endTime).toBe("13:00");
  });

  it("leaves endTime undefined for all-day events", () => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({
        start: { date: "2026-08-15" },
        end: { date: "2026-08-16" },
      }),
      { defaultKennelTag: "test", includeAllDayEvents: true },
    );
    expect(event!.endTime).toBeUndefined();
  });

  it("leaves endTime undefined when end is missing", () => {
    const event = buildRawEventFromGCalItem(testGCalEvent(), { defaultKennelTag: "test" });
    expect(event!.endTime).toBeUndefined();
  });

  it("suppresses endTime when end is on a different calendar day (overnight run)", () => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({
        start: { dateTime: "2026-08-15T22:00:00-07:00" },
        end: { dateTime: "2026-08-16T02:00:00-07:00" },
      }),
      { defaultKennelTag: "test" },
    );
    expect(event!.startTime).toBe("22:00");
    expect(event!.endTime).toBeUndefined();
  });
});

// ── parseInlineHareline (#498) ──
//
// Live Chicagoland calendar only populates the soonest-upcoming 4X2H4 event's
// description. That one description contains a `4x2 H4 Hareline:` block
// listing future dates and their hares. Parse it into a map that a scrape
// post-pass can use to back-fill hares onto events whose own descriptions
// came back empty.

describe("parseInlineHareline", () => {
  const SAMPLE = [
    "What: 4x2 H4 No. 124",
    "Hare: Lifa",
    "",
    "4x2 H4 Hareline:",
    "Tue 5/5: Oh Die Mark!",
    "Tue 6/2:",
    "Tue 7/7:",
    "Tue 8/3: Bert's Special Friend & Meat Inside Her",
    "Tue 9/1:",
    "",
    "Find us on Facebook:",
    "https://www.facebook.com/groups/833761823403207",
  ].join("\n");

  it("captures populated dates and skips empty ones", () => {
    const map = parseInlineHareline(SAMPLE, "4x2 H4 Hareline:");
    expect(map).toEqual({
      "5/5": "Oh Die Mark!",
      "8/3": "Bert's Special Friend & Meat Inside Her",
    });
  });

  it("returns an empty map when the header is missing", () => {
    const map = parseInlineHareline("Hare: Lifa\nWhere: Park", "4x2 H4 Hareline:");
    expect(map).toEqual({});
  });

  it("returns an empty map when every entry is empty", () => {
    const onlyEmpty = "4x2 H4 Hareline:\nTue 5/5:\nTue 6/2:\nTue 7/7:";
    expect(parseInlineHareline(onlyEmpty, "4x2 H4 Hareline:")).toEqual({});
  });

  it("tolerates blank lines within the block", () => {
    // Earlier behavior stopped parsing at the first blank line, which was
    // fragile to accidental double-newlines in calendar descriptions. The
    // loop now runs until end-of-input; blank lines are simply skipped.
    const withBlank = [
      "4x2 H4 Hareline:",
      "Tue 5/5: Hare A",
      "",
      "Tue 6/2: Hare B",
    ].join("\n");
    expect(parseInlineHareline(withBlank, "4x2 H4 Hareline:")).toEqual({
      "5/5": "Hare A",
      "6/2": "Hare B",
    });
  });

  it("treats placeholder hare values like TBD / Pending / None as empty", () => {
    const withPlaceholders = [
      "4x2 H4 Hareline:",
      "Tue 5/5: TBD",
      "Tue 6/2: Needed",
      "Tue 7/7: tba",
      "Tue 8/3: None",
      "Tue 9/1: Pending",
      "Tue 10/6: Real Hare",
    ].join("\n");
    expect(parseInlineHareline(withPlaceholders, "4x2 H4 Hareline:")).toEqual({
      "10/6": "Real Hare",
    });
  });

  it("skips non-hareline lines between entries without terminating the block", () => {
    // `Find us on Facebook:` and URLs don't match HARELINE_LINE_RE so they're
    // silently skipped; the block only terminates on a blank line after entries.
    const withJunk = [
      "4x2 H4 Hareline:",
      "Tue 5/5: Hare A",
      "Find us on Facebook:",  // not a hareline line → skip, don't terminate
      "Tue 6/2: Hare B",
    ].join("\n");
    expect(parseInlineHareline(withJunk, "4x2 H4 Hareline:")).toEqual({
      "5/5": "Hare A",
      "6/2": "Hare B",
    });
  });

  it("ignores leading blank lines before any entries", () => {
    const leadingBlank = "4x2 H4 Hareline:\n\nTue 5/5: Hare A";
    expect(parseInlineHareline(leadingBlank, "4x2 H4 Hareline:")).toEqual({ "5/5": "Hare A" });
  });

  it("zero-pads dates only when the input does (keys match `M/D` not `MM/DD`)", () => {
    // Single-digit months and days are stored without padding so they match
    // event dates after we parseInt them, not string-prefix them.
    const padded = "4x2 H4 Hareline:\nTue 05/05: Hare A\nTue 12/31: Hare B";
    expect(parseInlineHareline(padded, "4x2 H4 Hareline:")).toEqual({
      "5/5": "Hare A",
      "12/31": "Hare B",
    });
  });
});

describe("applyInlineHarelineBackfill (#498)", () => {
  const donorDescription = [
    "What: 4x2 H4 No. 124",
    "Hare: Lifa",
    "",
    "4x2 H4 Hareline:",
    "Tue 5/5: Oh Die Mark!",
    "Tue 8/3: Bert's Special Friend & Meat Inside Her",
  ].join("\n");

  function makeEvent(overrides: Partial<RawEventData>): RawEventData {
    return {
      date: "2026-04-07",
      kennelTags: ["4x2h4"],
      title: "4x2 H4 No. 124",
      ...overrides,
    };
  }

  const pattern = { kennelTag: "4x2h4", blockHeader: "4x2 H4 Hareline:" };
  // Pin the reference `now` so donor selection is deterministic across all tests
  // (we filter on `e.date >= today`).
  const now = new Date("2026-04-07T00:00:00Z");

  it("back-fills hares on matching-date events with empty hares", () => {
    const events = [
      makeEvent({ date: "2026-04-07", hares: "Lifa", description: donorDescription }),
      makeEvent({ date: "2026-05-05" }),
      makeEvent({ date: "2026-08-03" }),
    ];
    const count = applyInlineHarelineBackfill(events, pattern, { now });
    expect(count).toBe(2);
    expect(events[0].hares).toBe("Lifa"); // donor unchanged
    expect(events[1].hares).toBe("Oh Die Mark!");
    expect(events[2].hares).toBe("Bert's Special Friend & Meat Inside Her");
  });

  it("never overwrites events that already have hares", () => {
    const events = [
      makeEvent({ date: "2026-04-07", hares: "Lifa", description: donorDescription }),
      makeEvent({ date: "2026-05-05", hares: "Existing Hare" }),
    ];
    applyInlineHarelineBackfill(events, pattern, { now });
    expect(events[1].hares).toBe("Existing Hare");
  });

  it("ignores events for other kennels", () => {
    const events = [
      makeEvent({ date: "2026-04-07", hares: "Lifa", description: donorDescription }),
      makeEvent({ date: "2026-05-05", kennelTags: ["ch3"] }),
    ];
    applyInlineHarelineBackfill(events, pattern, { now });
    expect(events[1].hares).toBeUndefined();
  });

  it("returns 0 when no donor event exists", () => {
    const events = [
      makeEvent({ date: "2026-05-05" }),
      makeEvent({ date: "2026-08-03" }),
    ];
    expect(applyInlineHarelineBackfill(events, pattern, { now })).toBe(0);
    expect(events[0].hares).toBeUndefined();
  });

  it("returns 0 when the pattern is null or undefined", () => {
    const events = [makeEvent({ description: donorDescription })];
    expect(applyInlineHarelineBackfill(events, null, { now })).toBe(0);
    expect(applyInlineHarelineBackfill(events, undefined, { now })).toBe(0);
  });

  // ── Regressions for Codex adversarial review findings ──

  it("prefers the soonest-upcoming donor over a past stale donor", () => {
    // Past event still carries a hareline block that lists STALE hares — if
    // we naively pick the first matching donor, the stale block wins and
    // upcoming events get wrong hares. The correct donor is the soonest
    // upcoming event for the target kennel.
    const staleDonor = [
      "4x2 H4 Hareline:",
      "Tue 5/5: STALE HARE (wrong)",
      "Tue 8/3: STALE HARE (wrong)",
    ].join("\n");
    const events = [
      makeEvent({ date: "2026-01-06", hares: "Old Hasher", description: staleDonor }),
      makeEvent({ date: "2026-04-07", hares: "Lifa", description: donorDescription }),
      makeEvent({ date: "2026-05-05" }),
      makeEvent({ date: "2026-08-03" }),
    ];
    applyInlineHarelineBackfill(events, pattern, { now });
    // Events pulled from the current (April) donor, not the stale January one
    expect(events[2].hares).toBe("Oh Die Mark!");
    expect(events[3].hares).toBe("Bert's Special Friend & Meat Inside Her");
  });

  it("year-scopes back-fill so multi-year scrape windows don't collide", () => {
    // A ±365-day scrape window can contain both 2026-05-05 and 2027-05-05.
    // The hareline's 5/5 entry belongs to the donor's year only; the next
    // year's same-date event must NOT receive those hares.
    const events = [
      makeEvent({ date: "2026-04-07", hares: "Lifa", description: donorDescription }),
      makeEvent({ date: "2026-05-05" }), // should get hares
      makeEvent({ date: "2027-05-05" }), // must NOT get hares
    ];
    applyInlineHarelineBackfill(events, pattern, { now });
    expect(events[1].hares).toBe("Oh Die Mark!");
    expect(events[2].hares).toBeUndefined();
  });

  it("rolls entries into the next year when donor is late-year", () => {
    // Donor is 2026-11-01 and the hareline lists an entry for 1/7 — that
    // must resolve to 2027-01-07 (first occurrence at or after the donor),
    // not 2026-01-07 (which would be in the past).
    const lateDonor = [
      "4x2 H4 Hareline:",
      "Tue 1/7: New Year Hare",
    ].join("\n");
    const events = [
      makeEvent({ date: "2026-01-07" }), // in the past relative to donor → NO match
      makeEvent({ date: "2026-11-01", hares: "Late Year Hare", description: lateDonor }),
      makeEvent({ date: "2027-01-07" }), // the correct target
    ];
    applyInlineHarelineBackfill(events, pattern, { now: new Date("2026-10-01T00:00:00Z") });
    expect(events[0].hares).toBeUndefined();
    expect(events[2].hares).toBe("New Year Hare");
  });

  it("returns 0 when no target events match by date", () => {
    const events = [
      makeEvent({ date: "2026-04-07", hares: "Lifa", description: donorDescription }),
      makeEvent({ date: "2026-06-02" }), // empty in the hareline block
      makeEvent({ date: "2026-09-01" }), // empty too
    ];
    expect(applyInlineHarelineBackfill(events, pattern, { now })).toBe(0);
  });
});

// ── normalizeGCalDescription ──

describe("normalizeGCalDescription", () => {
  it("strips Harrier Central boilerplate prefix from GCal-synced descriptions (#724)", () => {
    const raw = "Morgantown H3\nLocation: WVU Coliseum\nDescription: In case yall don't know, I'm conquering a marathon in each state!";
    const result = normalizeGCalDescription(raw);
    expect(result.description).toBe("In case yall don't know, I'm conquering a marathon in each state!");
    expect(result.description).not.toContain("Morgantown H3");
    expect(result.description).not.toContain("Location:");
    expect(result.description).not.toContain("Description:");
  });

  it("strips HC boilerplate when description spans multiple lines", () => {
    const raw = "Tokyo H3\nLocation: Waseda Station\nDescription: Meet at the west exit.\nBring cash.";
    const result = normalizeGCalDescription(raw);
    expect(result.description).toBe("Meet at the west exit.\nBring cash.");
    expect(result.description).not.toContain("Tokyo H3");
  });

  it("does not alter normal GCal descriptions without HC boilerplate", () => {
    const raw = "A beautiful trail through the park\nHare: Indiana Bones\nWhere: Central Park";
    const result = normalizeGCalDescription(raw);
    expect(result.description).toContain("A beautiful trail through the park");
    expect(result.description).toContain("Hare: Indiana Bones");
  });

  it("does not strip when Location: appears mid-description (not in HC header position)", () => {
    const raw = "Trail notes\nLocation: Central Park — meet at the fountain\nBring water";
    const result = normalizeGCalDescription(raw);
    // No "Description:" label after Location:, so it is NOT the HC boilerplate pattern
    expect(result.description).toContain("Trail notes");
  });

  it("collapses a body block pasted verbatim twice (#1889 Morgantown Run #136)", () => {
    // Verbatim from the live morgantownh3@gmail.com calendar: the source entry
    // duplicates the whole body block after the #724 boilerplate header.
    const block = [
      "All work and no play makes Jack a dull boy! Let's celebrate National Repeat Day!",
      "",
      "Time: June 3, 6 PM",
      "Location TBA.",
      "Hares: I Call the Shots and Attn: Ass Horse!",
      "$5 Hash Cash.",
    ].join("\n");
    const raw = `Morgantown H3\nLocation: Genes Beer Garden\nDescription: ${block}\n\n${block}`;
    const result = normalizeGCalDescription(raw);
    expect(result.description).toBe(block);
    // The duplicated copy is gone — "National Repeat Day" appears exactly once.
    expect(result.description?.match(/National Repeat Day/g)).toHaveLength(1);
  });
});

describe("buildRawEventFromGCalItem — trailing dash + defaultTitle (#756 Moooouston)", () => {
  it("strips trailing dash and applies defaultTitle when the result equals the kennelTag", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Moooouston H3 -" }),
      {
        kennelPatterns: [["Moooouston", "moooouston-h3"]],
        defaultTitle: "Moooouston H3 Trail",
      },
    );
    expect(result?.title).toBe("Moooouston H3 Trail");
  });

  it.each([
    ["en-dash", "–"],
    ["em-dash", "—"],
    ["colon (#1060)", ":"],
  ])("strips trailing %s too", (_label, delim) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: `Moooouston H3 ${delim}` }),
      {
        kennelPatterns: [["Moooouston", "moooouston-h3"]],
        defaultTitle: "Moooouston H3 Trail",
      },
    );
    expect(result?.title).toBe("Moooouston H3 Trail");
  });

  it("Space City 'Space City Hash:' → 'Space City H3 Trail' default (#1060)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Space City Hash:" }),
      {
        kennelPatterns: [["Space City Hash|Space City H3", "space-city-h3"]],
        defaultTitles: { "space-city-h3": "Space City H3 Trail" },
        staleTitleAliases: { "space-city-h3": ["Space City Hash"] },
      },
    );
    expect(result?.title).toBe("Space City H3 Trail");
  });

  it("staleTitleAliases is per-kennel: doesn't fire for unlisted kennels (#1060)", () => {
    // April Hash matches the kennelPattern but ISN'T in staleTitleAliases —
    // the multi-word title must remain untouched (preserves the #796 guard).
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "April Hash" }),
      {
        kennelPatterns: [["April", "wasatch-h3"]],
        defaultTitle: "Wasatch H3 Trail",
        staleTitleAliases: { "space-city-h3": ["Space City Hash"] },
      },
    );
    expect(result?.title).toBe("April Hash");
  });

  it("defaultTitles map scopes fallback per-kennel on aggregator calendars", () => {
    const config = {
      kennelPatterns: [
        ["Moooouston", "moooouston-h3"],
        ["Mosquito", "mosquito-h3"],
      ] as [string, string][],
      defaultTitles: { "moooouston-h3": "Moooouston H3 Trail" },
    };
    const moo = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Moooouston H3 -" }),
      config,
    );
    const skeeter = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Mosquito" }),
      config,
    );
    expect(moo?.title).toBe("Moooouston H3 Trail");
    // Mosquito has no entry in defaultTitles — no fallback, title stays as kennel tag slug
    expect(skeeter?.title).toBe("Mosquito");
  });
});

describe("buildRawEventFromGCalItem — trailing dash after titleFromDescription (#815 GyNO)", () => {
  it("scrubs trailing ' -' when a What: field pulled from description carries the delimiter", () => {
    // Repro: GCal summary is bare kennel tag, so title is replaced by the
    // `What:` field from the description. If that value ends with ' -' the
    // earlier trailing-dash strip (runs before the substitution) misses it.
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "GyNO",
        description:
          "What: GyNO H3 4/20 Trail -\nLocation: Belvedere Park, 672 S. Belvedere Blvd., Memphis, TN 38104",
      }),
      { kennelPatterns: [["GyNO", "gynoh3"]] },
    );
    expect(result?.title).toBe("GyNO H3 4/20 Trail");
  });
});

describe("buildRawEventFromGCalItem — audit Round 2 (#796 #798 #799 #800)", () => {
  const pedal = { kennelPatterns: [["Bash", "pedal-files"]] as [string, string][], defaultTitle: "Bash" };
  const wasatch = { kennelPatterns: [["wasatch", "wasatch-h3"]] as [string, string][], defaultTitles: { "wasatch-h3": "Wasatch H3 Trail" } };
  const dayton = { kennelPatterns: [["DH[34]", "dh4"]] as [string, string][], defaultTitle: "Dayton H4 Trail" };
  const april = { kennelPatterns: [["April", "wasatch-h3"]] as [string, string][], defaultTitle: "Wasatch H3 Trail" };
  const numeric = { kennelPatterns: [["1144", "wasatch-h3"]] as [string, string][], defaultTitles: { "wasatch-h3": "Wasatch H3 Trail" } };

  it.each([
    ["strips trailing '- tbd' placeholder then applies defaultTitle (#799 Pedal Files)", "Bash - tbd", pedal, "Bash"],
    ["strips trailing '- TBA' placeholder too (#799)", "Bash - TBA", pedal, "Bash"],
    ["strips trailing '- TBC' placeholder too (#799)", "Bash - TBC", pedal, "Bash"],
    ["substitutes defaultTitle for bare '{kennelCode} #N' (#796 Wasatch)", "wasatch #1144", wasatch, "Wasatch H3 Trail #1144"],
    ["substitutes defaultTitle for '{kennelCode}#N' no-space variant (#800 Dayton)", "DH3#1663", dayton, "Dayton H4 Trail #1663"],
    ["substitutes defaultTitle for '{kennelCode} #N' with space (#800 Dayton)", "DH3 #1663", dayton, "Dayton H4 Trail #1663"],
    ["leaves multi-word titles alone even with defaultTitle set (#796 guard)", "April Hash", april, "April Hash"],
    ["leaves already-canonical 'DefaultTitle #N' titles unchanged (#796 guard)", "Wasatch H3 Trail #1144", wasatch, "Wasatch H3 Trail #1144"],
    ["leaves bare-number-only titles alone (#796 guard — no letter prefix)", "1144", numeric, "1144"],
  ] as const)("%s", (_name, summary, config, expected) => {
    const result = buildRawEventFromGCalItem(testGCalEvent({ summary }), config);
    expect(result?.title).toBe(expected);
  });

  it.each([
    ["drops location when it's an 'inquire for location' email CTA (#798 ABQ)", "Inquire for location: abqh3misman@gmail.com"],
    ["drops location when it's a bare email address (#798)", "abqh3misman@gmail.com"],
  ])("%s", (_name, location) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "ABQ Hash #42", location }),
      { defaultKennelTag: "abq-h3" },
    );
    expect(result?.location).toBeUndefined();
  });
});

describe("buildRawEventFromGCalItem — strictKennelRouting (#753 WA Hash)", () => {
  // `defaultKennelTag` is set alongside strict routing to prove the strict flag
  // actually short-circuits the fallback, not merely that no fallback exists.
  const config = {
    kennelPatterns: [[String.raw`Seattle H3|\bSH3\b`, "seattle-h3"]] as [string, string][],
    defaultKennelTag: "wa-hash",
    strictKennelRouting: true,
  };

  it("drops events whose summary matches no kennel pattern under strict routing", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Lexi's surgery" }),
      config,
    );
    expect(result).toBeNull();
  });

  it("retains events that match a kennel pattern under strict routing", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Seattle H3 #500" }),
      config,
    );
    expect(result?.kennelTags[0]).toBe("seattle-h3");
  });

  it("falls back to defaultKennelTag when strictKennelRouting is not set", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Random Event" }),
      {
        kennelPatterns: [[String.raw`Seattle H3|\bSH3\b`, "seattle-h3"]],
        defaultKennelTag: "wa-hash",
      },
    );
    expect(result?.kennelTags[0]).toBe("wa-hash");
  });
});

describe("buildRawEventFromGCalItem — location sanitization (#743 SWH3)", () => {
  // Trailing-only strip: mid-string digits (e.g. "Suite 1 800 555 1234 Main St")
  // are preserved verbatim as the address.
  it.each([
    ["trailing phone", "123 Main St, Raleigh NC 919-555-1234", "123 Main St, Raleigh NC"],
    ["parenthetical CTA", "Raleigh Beer Garden (text for details)", "Raleigh Beer Garden"],
    ["phone + CTA together", "Raleigh Beer Garden 919-555-1234 (call for details)", "Raleigh Beer Garden"],
    ["mid-string digits preserved", "Suite 1 800 555 1234 Main St", "Suite 1 800 555 1234 Main St"],
  ])("%s", (_label, location, expected) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "SWH3 Run", location }),
      { defaultKennelTag: "swh3" },
    );
    expect(result?.location).toBe(expected);
  });
});

describe("extractLocationFromDescription — hash-vernacular labels (#742)", () => {
  it.each([
    ["De'erections", "De'erections: 123 Main St"],
    ["Deerections", "Deerections: 123 Main St"],
    ["Direcshits", "Direcshits: 123 Main St"],
    ["Where to gather", "Where to gather: 123 Main St"],
  ])("extracts location from %s label", (_label, desc) => {
    expect(extractLocationFromDescription(desc)).toBe("123 Main St");
  });
});

// ── Audit Round 3 — #774 BJH3 cost + WHO ARE THE HARES + #779 BMPH3 coord-only location ──

describe("extractCostFromDescription (#774)", () => {
  it.each([
    ["bare integer gets $ prefix", "Hash Cash: 5", "$5"],
    ["WHAT IS THE COST template variant", "WHAT IS THE COST: $7", "$7"],
    ["Cost: Free passes through", "Cost: Free", "Free"],
    ["decimal bare number", "Price: 10.50", "$10.50"],
    ["already prefixed $ kept verbatim", "Hash Cash: $10 cash", "$10 cash"],
    ["non-USD currency preserved", "Cost: €10", "€10"],
    // #861 BDH3 uses "How much: $6" phrasing — add to label alternation.
    ["How much: $6 (BDH3 #861)", "How much: $6", "$6"],
    ["How much: bare integer gets $ prefix", "How much: 7", "$7"],
    ["#3749 prose 'Hash cash is $10.'", "There will be snacks. Hash cash is $10. Bring a vessel!", "$10"],
  ])("%s", (_label, desc, expected) => {
    expect(extractCostFromDescription(desc)).toBe(expected);
  });

  it.each([
    ["a price range", "Hash cash is $1.69 - $2.00 and bring money"],
    ["a per-head formula", "Hash cash is $107/(total number of people - 2)"],
  ])("leaves out prose hash cash with %s", (_label, desc) => {
    expect(extractCostFromDescription(desc)).toBeUndefined();
  });

  it("returns undefined when no cost label present", () => {
    expect(extractCostFromDescription("Hares: Slick Willy\nLocation: 123 Main")).toBeUndefined();
  });

  it("returns undefined for placeholder values", () => {
    expect(extractCostFromDescription("Hash Cash: TBD")).toBeUndefined();
  });

  it("reads NOH3's prose form '$8 hash cash' (#2849)", () => {
    expect(extractCostFromDescription("Join X for this hash! $8 hash cash. 6pm show, 6:30pm go.")).toBe("$8");
    expect(extractCostFromDescription("Bring cash for the hash")).toBeUndefined();
  });

  it("truncates at embedded next-field label (HTML-collapsed)", () => {
    // When HTML stripping collapses fields onto one line, EVENT_FIELD_LABEL_RE
    // truncates at the next recognized label so the value doesn't leak.
    expect(extractCostFromDescription("Hash Cash: $5 When: 6pm")).toBe("$5");
  });

  // #1009 Bushman H3 verbatim shape after `<br>` → `\n` strip:
  // What: Bushman HHH No. 251\nWhen: ...\nWhere: ...\nHow much: $5\nHare: ...
  it("extracts cost from Bushman-shaped description (#1009)", () => {
    const desc = "What: Bushman HHH No. 251\nWhen: Saturday 4/18, 2:00 PM, on out at 2:30 PM\nWhere: LaBagh Woods\nHow much: $5\nHare: Back Door Bizzle";
    expect(extractCostFromDescription(desc)).toBe("$5");
  });

  // #1670 — defensive sigil normalization on already-prefixed values.
  // Production observed "$$10" on 7 MoA2H3 events even though every current
  // code path returns "$10". `normalizeCostSigil` collapses leftover doubled
  // sigils / markdown bullets so a future source-side typo doesn't leak.
  it.each([
    ["Hash Cash: $$10", "$10", "collapses leftover double-$ from source typo"],
    ["Hash Cash: * $10", "$10", "strips leading markdown-bullet token"],
    ["Hash Cash: $$10 - cash only", "$10 - cash only", "collapses sigil while preserving trailing prose"],
  ])("normalizes leaky sigil shapes (#1670): %j → %p", (desc, expected) => {
    expect(extractCostFromDescription(desc)).toBe(expected);
  });
});

describe("buildRawEventFromGCalItem — coord-only item.location (#779 BMPH3)", () => {
  it("clears coord-only location and populates lat/lng from item.location", () => {
    const item = {
      summary: "BMPH3 Trail",
      description: "Start: Rue de la Gare, 1332 Genval\nHares: Tester",
      location: "50.7234, 4.5123",
      start: { dateTime: "2026-04-05T14:00:00+02:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "bmph3-be" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.latitude).toBe(50.7234);
    expect(event!.longitude).toBe(4.5123);
    // Coord-only text cleared → description fallback surfaces the real address
    expect(event!.location).toBe("Rue de la Gare, 1332 Genval");
  });

  it("discards out-of-range coord strings (description fallback takes over)", () => {
    const item = {
      summary: "BMPH3 Trail",
      description: "Hares: Tester",
      location: "999.0, 4.5123",
      start: { dateTime: "2026-04-05T14:00:00+02:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "bmph3-be" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.latitude).toBeUndefined();
    expect(event!.longitude).toBeUndefined();
  });

  it("leaves real address item.location alone", () => {
    const item = {
      summary: "Trail",
      description: "Hares: Tester",
      location: "123 Main St, Philadelphia, PA",
      start: { dateTime: "2026-04-05T14:00:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "bmph3-be" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.latitude).toBeUndefined();
    expect(event!.longitude).toBeUndefined();
    expect(event!.location).toBe("123 Main St, Philadelphia, PA");
  });

  it("populates cost from description when label present", () => {
    const item = {
      summary: "BJ Invasion",
      description: "WHO ARE THE HARES: Leeroy\nHash Cash: 5",
      start: { dateTime: "2026-04-05T14:00:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "bjh3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    expect(event!.cost).toBe("$5");
    expect(event!.hares).toBe("Leeroy");
  });

  // ── #1328 DeMon H3 — decimal-cardinal item.location + description with WHERE: address ──
  it("(#1328) splits DeMon decimal-cardinal coords into lat/lng and prefers WHERE: address from description", () => {
    const item = {
      summary: "DeMon H3 Trail #25",
      // Verbatim from the live calendar (issue body): decimal magnitudes
      // with cardinal-direction letters. Handled by the new
      // `LOCATION_DECIMAL_CARDINAL_RE` branch in `parseCoordOnlyLocation`.
      location: "42.34269 N, 83.0328069 W",
      description: [
        "WHERE:",
        "The bridge across the street from 1701 Orleans Street",
        "https://maps.app.goo.gl/yuha3P2b8qKHWAqH7",
        "",
        "HOW (much):$5 hash cash",
      ].join("\n"),
      start: { dateTime: "2026-04-12T10:00:00-04:00" },
      status: "confirmed",
    };
    const config = { defaultKennelTag: "demon-h3" };
    const event = buildRawEventFromGCalItem(item, config);
    expect(event).not.toBeNull();
    // Coord-only item.location → structured lat/lng survives.
    expect(event!.latitude).toBeCloseTo(42.34269);
    expect(event!.longitude).toBeCloseTo(-83.0328069);
    // Description's WHERE: address wins over the verbatim coord-string fallback.
    expect(event!.location).toBe("The bridge across the street from 1701 Orleans Street");
    // Sanity: the raw coord string MUST NOT survive as the display location.
    expect(event!.location).not.toContain("42.34269");
    expect(event!.location).not.toContain("83.0328069");
  });
});

// ── #938 Chicagoland routing: C2B3H4 + strictKennelRouting ──

describe("Chicagoland Hash Calendar routing (#938)", () => {
  const source = SOURCES.find((s) => s.name === "Chicagoland Hash Calendar");
  if (!source?.config) throw new Error("Chicagoland Hash Calendar seed config missing");
  const config = source.config as { kennelPatterns: [string, string][]; strictKennelRouting?: boolean };

  it.each([
    ["C2B3H4 - We're back, bitches", "c2b3h4"],
    ["C2B3H4 #2", "c2b3h4"],
    ["C2B3 #5", "c2b3h4"],
    ["Chicago H3 #1234", "ch3"],
    ["CH3 - Slashie themed", "ch3"],
    ["TH3 #99", "th3"],
    ["4X2 H4 No. 124", "4x2h4"],
    ["BDH3 #200", "bdh3"],
  ])("routes %j → %s", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });

  // #1233: Kennel-attributed CTA placeholders ("C2B3H4 - HARE NEEDED") are real
  // scheduled runs awaiting a hare, not calendar-wide reminders. They survive
  // the adapter's CTA filter and pass the title through verbatim — the
  // downstream merge-pipeline sanitizer (`isAdminTitle` in `merge.ts`) is the
  // authoritative gate that drops admin verbiage and triggers synthesis to
  // "<KennelName> Trail #N", so the adapter doesn't make a duplicate
  // judgement call here.
  it.each<[string, string]>([
    ["C2B3H4 - HARE NEEDED", "c2b3h4"],
    ["C2B3H4 #3: HARE NEEDED", "c2b3h4"],
    ["C2B3H4 #5 - HARE NEEDED", "c2b3h4"],
  ])("keeps kennel-attributed CTA placeholder %j → %s (#1233)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result).not.toBeNull();
    expect(result?.kennelTags[0]).toBe(expectedTag);
    // Raw title passes through; merge.ts handles the admin-verbiage strip.
    expect(result?.title).toContain("C2B3H4");
  });

  // The CTA filter still rejects calendar-wide recruitment reminders that
  // don't carry a kennel-specific prefix — those would fall through to the
  // defaultKennelTag (ch3) and pollute Chicago H3's calendar.
  it("still drops kennel-less CTA reminder (no pattern match → defaults to ch3)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "Hares Needed for August!", start: { dateTime: "2026-08-15T19:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result).toBeNull();
  });

  it("routes unmatched events to chicago-h3 default (Hash Ball, Drinking Practice, etc.)", () => {
    // Non-routing-matched events default to ch3 — they're calendar-wide social
    // or special events hosted by Chicago H3 (e.g. "Hash Ball 2026"). The
    // pre-fix C2B3H4 leak is closed by the explicit kennelPattern, not by
    // dropping unmatched titles.
    const result = buildRawEventFromGCalItem(
      { summary: "Hash Ball 2026", start: { dateTime: "2026-12-31T19:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe("ch3");
  });
});

// ── #991 Oregon Hashing Calendar routing: Cherry City joint-trail precedence ──

describe("Oregon Hashing Calendar routing (#991)", () => {
  const source = SOURCES.find((s) => s.name === "Oregon Hashing Calendar");
  if (!source?.config) throw new Error("Oregon Hashing Calendar seed config missing");
  const config = source.config as { kennelPatterns: [string, string][] };

  it.each<[string, string]>([
    // Co-host title MUST route to Cherry City — pre-fix `OH3$` matched first.
    ["Cherry City H3 #1 / OH3 # 1340", "cch3-or"],
    ["Cherry City + OH3 joint", "cch3-or"],
    // Standard OH3-prefixed titles still match.
    ["OH3 #1340 - Stumptown", "oh3"],
    ["OH3 - Whatever", "oh3"],
    ["OH3 Full Moon Hash", "oh3"],
    // TGIF still routes correctly.
    ["TGIF Friday", "tgif"],
  ])("routes %j → %s", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-07-12T19:00:00-07:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });
});

// ── #924 extractLocationFromDescription instructional-text filter ──

describe("extractLocationFromDescription — #924 instructional text filter", () => {
  it.each<[string, string, string | undefined]>([
    ["themed prose (Chicagoland C2B3H4 case)", "WHERE: Slashie themed, so start is Ola's on Damen. Carry your shit & bring cash", undefined],
    ["'carry your X' phrase", "WHERE: Meet at the bar and carry your gear", undefined],
    ["'bring cash' phrase", "WHERE: The Pub. Bring cash, no cards", undefined],
    ["costume keyword", "WHERE: costume required, location TBA", undefined],
    ["preserves Dress Circle Pub (no false positive on 'dress')", "WHERE: Dress Circle Pub", "Dress Circle Pub"],
    ["preserves clean address", "WHERE: 123 Main St, Chicago, IL 60601", "123 Main St, Chicago, IL 60601"],
    ["preserves simple venue name", "WHERE: Portland Saturday Market fountain", "Portland Saturday Market fountain"],
    ["rejects > 100 chars", "WHERE: " + "x".repeat(120), undefined],
  ])("%s", (_label, input, expected) => {
    expect(extractLocationFromDescription(input)).toBe(expected);
  });
});

// ── #958 extractTimeFromTitle (NOH3 social events) ──

describe("extractTimeFromTitle (#958)", () => {
  it.each<[string, string | undefined]>([
    ["Social @ JBs Fuel Dock, 6pm", "18:00"],
    ["Hash Run 7:30pm", "19:30"],
    ["Morning trail 9:15 AM", "09:15"],
    ["Lunch run 12pm", "12:00"],
    ["Midnight run 12am", "00:00"],
    ["Monday Hash Run", undefined],
    // HH:MM form is matched first because the optional ":MM" group is greedy.
    ["Run 7:30 pm meets at 6pm", "19:30"],
  ])("extractTimeFromTitle(%j) === %j", (input, expected) => {
    expect(extractTimeFromTitle(input)).toBe(expected);
  });

  it("end-to-end: all-day event with title-embedded time gets startTime populated", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "Social @ JBs Fuel Dock, 6pm", start: { date: "2026-04-24" }, status: "confirmed" },
      { defaultKennelTag: "noh3", includeAllDayEvents: true },
    );
    expect(event?.startTime).toBe("18:00");
  });

  it("end-to-end: start.dateTime takes precedence over title-embedded time", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "Hash run 6pm", start: { dateTime: "2026-04-24T19:00:00-05:00" }, status: "confirmed" },
      { defaultKennelTag: "noh3" },
    );
    expect(event?.startTime).toBe("19:00");
  });
});

// ── #939 RRULE horizon cap ──

describe("GoogleCalendarAdapter — RRULE future-horizon cap (#939)", () => {
  const adapter = new GoogleCalendarAdapter();

  function makeSource(config: object = { defaultKennelTag: "test" }) {
    return {
      id: "test-source",
      url: "test@calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      config,
      scrapeDays: 365,
    } as unknown as Parameters<typeof adapter.fetch>[0];
  }

  // Spy on fetch, swap in a stub API key, run the adapter, return the
  // captured request URL plus the wall-clock window the call spanned.
  async function runAndCapture(
    source: Parameters<typeof adapter.fetch>[0],
    days: number,
  ): Promise<{ url: URL; before: number; after: number }> {
    const originalKey = process.env.GOOGLE_CALENDAR_API_KEY;
    process.env.GOOGLE_CALENDAR_API_KEY = "test-key";
    let capturedUrl: URL | undefined;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      capturedUrl = new URL(input as string);
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    try {
      const before = Date.now();
      await adapter.fetch(source, { days });
      const after = Date.now();
      if (!capturedUrl) throw new Error("fetch was not called");
      return { url: capturedUrl, before, after };
    } finally {
      fetchSpy.mockRestore();
      if (originalKey === undefined) delete process.env.GOOGLE_CALENDAR_API_KEY;
      else process.env.GOOGLE_CALENDAR_API_KEY = originalKey;
    }
  }

  it("caps timeMax at now + 365 days even when options.days = 1500 (audit-style scrape)", async () => {
    const { url, before, after } = await runAndCapture(makeSource(), 1500);
    const timeMin = new Date(url.searchParams.get("timeMin")!).getTime();
    const timeMax = new Date(url.searchParams.get("timeMax")!).getTime();
    // timeMin reflects full past window (~1500d back) for historical backfill
    expect(before - timeMin).toBeGreaterThanOrEqual(1499 * 86_400_000);
    // timeMax capped at +365d, not +1500d
    expect(timeMax - before).toBeLessThanOrEqual(366 * 86_400_000);
    expect(timeMax - after).toBeGreaterThanOrEqual(364 * 86_400_000);
  });

  it("does not artificially extend timeMax when options.days < 365", async () => {
    const { url, before, after } = await runAndCapture(makeSource(), 30);
    const timeMax = new Date(url.searchParams.get("timeMax")!).getTime();
    expect(timeMax - before).toBeLessThanOrEqual(31 * 86_400_000);
    expect(timeMax - after).toBeGreaterThanOrEqual(29 * 86_400_000);
  });

  it("respects per-source futureHorizonDays override (e.g. tighter 90d cap)", async () => {
    const tight = makeSource({ defaultKennelTag: "test", futureHorizonDays: 90 });
    const { url, before, after } = await runAndCapture(tight, 365);
    const timeMax = new Date(url.searchParams.get("timeMax")!).getTime();
    expect(timeMax - before).toBeLessThanOrEqual(91 * 86_400_000);
    expect(timeMax - after).toBeGreaterThanOrEqual(89 * 86_400_000);
  });

  it.each([
    ["non-numeric string", "abc"],
    ["zero", 0],
    ["negative", -10],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("falls back to default when futureHorizonDays is %s", async (_label, badValue) => {
    const bad = makeSource({ defaultKennelTag: "test", futureHorizonDays: badValue });
    const { url, before, after } = await runAndCapture(bad, 1500);
    const timeMax = new Date(url.searchParams.get("timeMax")!).getTime();
    // Should fall back to the 365d default, not crash with RangeError
    expect(timeMax - before).toBeLessThanOrEqual(366 * 86_400_000);
    expect(timeMax - after).toBeGreaterThanOrEqual(364 * 86_400_000);
  });
});

// ── #1021 / #1024 RECURRENCE-ID override recovery via secondary call ──

const RECOVERY_ADAPTER = new GoogleCalendarAdapter();

function makeRecoverySource(config: object) {
  return {
    id: "test-source",
    url: "test@calendar.google.com",
    type: "GOOGLE_CALENDAR" as const,
    config,
    scrapeDays: 90,
  } as unknown as Parameters<typeof RECOVERY_ADAPTER.fetch>[0];
}

// Build a fetch spy that returns different bodies for the primary
// (singleEvents=true) and secondary (singleEvents=false) calls. Both can
// be primed with multi-page responses via { items, nextPageToken }.
function mockTwoCalls(
  primary: object | (() => Response | Promise<Response>),
  secondary: object | (() => Response | Promise<Response>) | "throw" | "500",
) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(input as string);
    const isSingle = url.searchParams.get("singleEvents") === "true";
    const handler = isSingle ? primary : secondary;
    if (handler === "throw") throw new Error("network down");
    if (handler === "500") return new Response("server error", { status: 500 });
    if (typeof handler === "function") return await handler();
    return new Response(JSON.stringify(handler), { status: 200 });
  });
}

async function withApiKey(fn: () => Promise<void>): Promise<void> {
  const original = process.env.GOOGLE_CALENDAR_API_KEY;
  process.env.GOOGLE_CALENDAR_API_KEY = "test-key";
  try { await fn(); }
  finally {
    if (original === undefined) delete process.env.GOOGLE_CALENDAR_API_KEY;
    else process.env.GOOGLE_CALENDAR_API_KEY = original;
  }
}

describe("GoogleCalendarAdapter — RECURRENCE-ID override recovery (#1021/#1024)", () => {
  const adapter = RECOVERY_ADAPTER;
  const makeSource = makeRecoverySource;

  // ── Fixture A: timed RRULE master + timed override (DeMon shape) ──
  it("dedups across calls when primary singleEvents=true returns the override (DeMon shape)", async () => {
    await withApiKey(async () => {
      const masterId = "5mr7g9g41rjp3s3a1oj3khbu98";
      const overrideId = `${masterId}_20251215T233000Z`;
      const overrideItem = {
        id: overrideId,
        iCalUID: `${masterId}@google.com`,
        recurringEventId: masterId,
        originalStartTime: { dateTime: "2025-12-15T18:30:00-05:00", timeZone: "America/Detroit" },
        summary: "DeMon H3 #5 - Bah Humbug",
        description: "WHO (hares): Just Jordi\nHash cash: $5",
        start: { dateTime: "2025-12-15T18:30:00-05:00", timeZone: "America/Detroit" },
        end: { dateTime: "2025-12-15T20:30:00-05:00" },
        status: "confirmed",
      };
      const masterItem = {
        id: masterId,
        iCalUID: `${masterId}@google.com`,
        summary: "DeMon H3 Trail",
        start: { dateTime: "2025-11-17T18:30:00-05:00", timeZone: "America/Detroit" },
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
        status: "confirmed",
      };
      const fetchSpy = mockTwoCalls(
        { items: [overrideItem] },
        { items: [masterItem, overrideItem] },
      );
      try {
        const res = await adapter.fetch(makeSource({ defaultKennelTag: "demon-h3" }), { days: 90 });
        expect(res.events).toHaveLength(1);
        expect(res.events[0].kennelTags[0]).toBe("demon-h3");
        expect(res.events[0].date).toBe("2025-12-15");
        expect(res.events[0].startTime).toBe("18:30");
        expect(res.events[0].title).toBe("DeMon H3 #5 - Bah Humbug");
        expect(res.diagnosticContext?.exceptionsRecovered).toBeUndefined();
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Fixture B: all-day override on RRULE master, CUNTh shape (includeAllDayEvents opt-in required) ──
  it("admits all-day override exceptions when includeAllDayEvents is set (CUNTh shape)", async () => {
    await withApiKey(async () => {
      const masterId = "6msrbmsmup1kjdt44qh905ijv9";
      const overrideId = `${masterId}_20251023`;
      const item = {
        id: overrideId,
        iCalUID: `${masterId}@google.com`,
        recurringEventId: masterId,
        originalStartTime: { date: "2025-10-23" },
        summary: "CUNTh H3 #91",
        description: "CUNth #91 - Two Sleeps to the Black Parade\nHash cash: $7",
        start: { date: "2025-10-23" },
        end: { date: "2025-10-24" },
        status: "confirmed",
      };
      const fetchSpy = mockTwoCalls(
        { items: [item] },
        { items: [] },
      );
      try {
        const res = await adapter.fetch(
          makeSource({
            kennelPatterns: [["CUNTh", "cunth3-wa"]],
            strictKennelRouting: true,
            includeAllDayEvents: true,
          }),
          { days: 90 },
        );
        expect(res.events).toHaveLength(1);
        expect(res.events[0].kennelTags[0]).toBe("cunth3-wa");
        expect(res.events[0].date).toBe("2025-10-23");
        expect(res.events[0].startTime).toBeUndefined();
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Regression guard: non-override all-day RRULE instances must still drop without opt-in ──
  it("does NOT admit ordinary all-day RRULE instances when includeAllDayEvents is unset", async () => {
    await withApiKey(async () => {
      // Materialized RRULE instance: has recurringEventId + originalStartTime,
      // but is NOT an explicit author-edited override. Without includeAllDayEvents,
      // these should still be dropped — otherwise sources accidentally ingest
      // every all-day daily/weekly recurring event (holidays, OOO, etc.).
      const masterId = "ordinary-rrule-master";
      const expandedInstance = {
        id: `${masterId}_20260201`,
        iCalUID: `${masterId}@google.com`,
        recurringEventId: masterId,
        originalStartTime: { date: "2026-02-01" },
        summary: "Daily standup",
        start: { date: "2026-02-01" },
        end: { date: "2026-02-02" },
        status: "confirmed",
      };
      const fetchSpy = mockTwoCalls(
        { items: [expandedInstance] },
        { items: [] },
      );
      try {
        const res = await adapter.fetch(makeSource({ defaultKennelTag: "test" }), { days: 90 });
        expect(res.events).toHaveLength(0);
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Fixture C: epoch RECURRENCE-ID on non-RRULE master ──
  it("recovers orphan exceptions when primary returns nothing (epoch RECURRENCE-ID)", async () => {
    await withApiKey(async () => {
      const masterId = "abc123orphanmaster";
      const epochOriginal = { dateTime: "1969-12-31T16:00:00-08:00" };
      const epochOverride = (suffix: string, summary: string, date: string) => ({
        id: `${masterId}_${suffix}`,
        iCalUID: `${masterId}@google.com`,
        recurringEventId: masterId,
        originalStartTime: epochOriginal,
        summary,
        start: { date },
        end: { date: new Date(new Date(date).getTime() + 86_400_000).toISOString().split("T")[0] },
        status: "confirmed",
      });
      const overrides = [
        epochOverride("a", "CUNTh H3 #62", "2024-08-01"),
        epochOverride("b", "CUNTh H3 #65", "2024-09-15"),
        epochOverride("c", "CUNTh H3 #68", "2024-10-30"),
      ];
      const orphanMaster = {
        id: masterId,
        iCalUID: `${masterId}@google.com`,
        summary: "CUNTh placeholder",
        start: { date: "2024-01-01" },
        // No RRULE — singleEvents=true won't expand or surface the overrides.
        status: "confirmed",
      };
      const fetchSpy = mockTwoCalls(
        { items: [] },
        { items: [orphanMaster, ...overrides] },
      );
      try {
        const res = await adapter.fetch(
          makeSource({ kennelPatterns: [["CUNTh", "cunth3-wa"]], strictKennelRouting: true, includeAllDayEvents: true }),
          { days: 1500 },
        );
        expect(res.events).toHaveLength(3);
        expect(res.events.map(e => e.date).sort((a, b) => a.localeCompare(b))).toEqual(["2024-08-01", "2024-09-15", "2024-10-30"]);
        expect(res.diagnosticContext?.exceptionsRecovered).toBe(3);
        // An orphan override of a non-recurring master is an individually
        // posted run, not a repeating-schedule instance (Kennel Status 1). Its
        // id looks like an instance's, so it says so explicitly: an empty
        // marker, which also re-fingerprints rows stored before the marker.
        expect(res.events.map(e => e.recurringSeriesId)).toEqual(["", "", ""]);
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Fixture D: cross-call dedup correctness (id-first key) ──
  it("id-first dedup eliminates double-counting when primary and secondary both return the same id", async () => {
    await withApiKey(async () => {
      const sharedId = "shared-event-id-xyz";
      const item = {
        id: sharedId,
        iCalUID: `${sharedId}@google.com`,
        recurringEventId: "master-rrule",
        originalStartTime: { dateTime: "2025-12-15T18:30:00-05:00" },
        summary: "DeMon H3 #5",
        start: { dateTime: "2025-12-15T18:30:00-05:00" },
        status: "confirmed",
      };
      const otherException = {
        id: "another-exception-id",
        iCalUID: `${sharedId}@google.com`,
        recurringEventId: "master-rrule",
        originalStartTime: { dateTime: "2025-12-22T18:30:00-05:00" },
        summary: "DeMon H3 #6",
        start: { dateTime: "2025-12-22T18:30:00-05:00" },
        status: "confirmed",
      };
      const fetchSpy = mockTwoCalls(
        { items: [item] },
        { items: [item, otherException] },
      );
      try {
        const res = await adapter.fetch(makeSource({ defaultKennelTag: "demon-h3" }), { days: 90 });
        expect(res.events).toHaveLength(2);
        const dates = res.events.map(e => e.date).sort((a, b) => a.localeCompare(b));
        expect(dates).toEqual(["2025-12-15", "2025-12-22"]);
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Fixture E: secondary call failure preserves primary results ──
  it("secondary-call HTTP 500 logs the error but does not break primary results", async () => {
    await withApiKey(async () => {
      const items = Array.from({ length: 3 }, (_, i) => ({
        id: `id-${i}`,
        summary: `Trail ${i + 1}`,
        start: { dateTime: `2026-01-${(i + 10).toString().padStart(2, "0")}T18:30:00-05:00` },
        status: "confirmed",
      }));
      const fetchSpy = mockTwoCalls({ items }, "500");
      try {
        const res = await adapter.fetch(makeSource({ defaultKennelTag: "test" }), { days: 90 });
        expect(res.events).toHaveLength(3);
        expect(res.errors.some(e => e.includes("500"))).toBe(true);
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  it("secondary-call thrown error logs but does not break primary results", async () => {
    await withApiKey(async () => {
      const items = [{
        id: "id-1",
        summary: "Solo Trail",
        start: { dateTime: "2026-01-15T18:30:00-05:00" },
        status: "confirmed",
      }];
      const fetchSpy = mockTwoCalls({ items }, "throw");
      try {
        const res = await adapter.fetch(makeSource({ defaultKennelTag: "test" }), { days: 90 });
        expect(res.events).toHaveLength(1);
        expect(res.errors.some(e => e.toLowerCase().includes("exception-recovery"))).toBe(true);
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Fixture F: start vs originalStartTime divergence (moved override) ──
  it("uses start (not originalStartTime) for the user-visible date when an override is moved", async () => {
    await withApiKey(async () => {
      const masterId = "moved-master";
      const item = {
        id: `${masterId}_moved`,
        iCalUID: `${masterId}@google.com`,
        recurringEventId: masterId,
        // Original recurrence slot was 2025-12-15 18:30
        originalStartTime: { dateTime: "2025-12-15T18:30:00-05:00", timeZone: "America/Detroit" },
        // But the trail was moved to 2025-12-16 19:00
        start: { dateTime: "2025-12-16T19:00:00-05:00", timeZone: "America/Detroit" },
        summary: "Moved Trail",
        status: "confirmed",
      };
      const fetchSpy = mockTwoCalls({ items: [item] }, { items: [] });
      try {
        const res = await adapter.fetch(makeSource({ defaultKennelTag: "test" }), { days: 90 });
        expect(res.events).toHaveLength(1);
        expect(res.events[0].date).toBe("2025-12-16");
        expect(res.events[0].startTime).toBe("19:00");
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  // ── Fixture G: inline-hareline backfill still works after recovery ──
  it("recovered exceptions can serve as inline-hareline backfill donors", async () => {
    await withApiKey(async () => {
      // Compute the calendar M/D the same way the adapter stores it (UTC via
      // toISOString), so the hareline string lines up with `event.date` even
      // when the runner's wall clock straddles UTC midnight. Previously this
      // test mixed local `getMonth()/getDate()` with UTC `toISOString()` and
      // flaked at the boundary.
      const futureDate = new Date(Date.now() + 7 * 86_400_000);
      const futureIso = futureDate.toISOString().split("T")[0];
      const m1 = Number.parseInt(futureIso.slice(5, 7), 10);
      const d1 = Number.parseInt(futureIso.slice(8, 10), 10);
      const futureDate2 = new Date(futureDate.getTime() + 14 * 86_400_000);
      const futureIso2 = futureDate2.toISOString().split("T")[0];
      const m2real = Number.parseInt(futureIso2.slice(5, 7), 10);
      const d2real = Number.parseInt(futureIso2.slice(8, 10), 10);

      const donor = {
        id: "donor-recovered",
        iCalUID: "rrule-master@google.com",
        recurringEventId: "rrule-master",
        originalStartTime: { dateTime: `${futureIso}T18:30:00-05:00` },
        summary: "Recovered Donor",
        description: `Hareline:\nMon ${m1}/${d1}: Alice\nMon ${m2real}/${d2real}: Bob`,
        start: { dateTime: `${futureIso}T18:30:00-05:00`, timeZone: "America/Detroit" },
        status: "confirmed",
      };
      const recipient = {
        id: "recipient-primary",
        summary: "Recipient #2",
        start: { dateTime: `${futureIso2}T18:30:00-05:00`, timeZone: "America/Detroit" },
        status: "confirmed",
      };
      // Donor is recovered via secondary; recipient comes through primary.
      const fetchSpy = mockTwoCalls(
        { items: [recipient] },
        { items: [donor] },
      );
      try {
        const res = await adapter.fetch(
          makeSource({
            defaultKennelTag: "test",
            inlineHarelinePattern: { kennelTag: "test", blockHeader: "Hareline:" },
          }),
          { days: 90 },
        );
        expect(res.events).toHaveLength(2);
        const recipientEvent = res.events.find(e => e.date === futureIso2);
        expect(recipientEvent?.hares).toBe("Bob");
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });
});

// ── Audit-stream Deep Dive — 11 GCal adapter bugs ──

describe("audit-stream pure-function cases", () => {
  // #1147 — clean numeric tokens accepted regardless of delimiter.
  // #1272/#1274/#1275 — placeholder shapes return null (merge.ts clears
  // stale runNumbers when a kennel retitles to a placeholder).
  it.each<[string, string, number | null | undefined]>([
    ["#1275 placeholder X?", "FCH3 #30X?: Frisky Whisk-her and CBD", null],
    ["#1272 placeholder XX", "H4 Run #25XX— Erections", null],
    ["#1274 placeholder X", "Open for Hares--Jhav Trail #208X", null],
    ["#1147 clean #N", "FCH3 #308: Laporte: Squeeze", 308],
    ["#1147 spaced #", "CUNTh # 66 - Winner Winner Dildo Dinner", 66],
    ["#1147 trailing", "BH3 #2781", 2781],
    ["#1147 TBD suffix", "FCH3 #30TBD", null],
    ["#1275 ? only", "Run #100?", null],
    ["no run number, no placeholder", "Just a regular run", undefined],
  ])("extractRunNumber %s %j → %p", (_, summary, expected) => {
    expect(extractRunNumber(summary)).toBe(expected);
  });

  it.each<[string, string, string | undefined]>([
    // [#issue-tag, description, expected-title]
    // #1194 — acronym-only candidates rejected, real titles still surface.
    ["#1194", "BYOB", undefined],
    ["#1194", "TBD", undefined],
    ["#1194", "BYOB\nThe Real Title", "The Real Title"],
    ["#1194", "Trail Name\nHare: Foo", "Trail Name"],
    ["#1194", "Trail", "Trail"],
  ])("extractTitleFromDescription %s %j → %p", (_, desc, expected) => {
    expect(extractTitleFromDescription(desc)).toBe(expected);
  });

  it.each<[string, string, string | undefined]>([
    // [#issue-tag, description, expected-location]
    // #1129 — empty `Where:` does not capture next line's `When: 5:69`,
    // but a populated `Where:` still works.
    ["#1129", "Hare: \nWhere: \nWhen: 5:69\nWhy: \nHow: $5 hash cash", undefined],
    ["#1129", "Hare: Bloody\nWhere: Abe Lincoln Park, Empire boulevard Webster NY\nWhen: 5:69", "Abe Lincoln Park, Empire boulevard Webster NY"],
  ])("extractLocationFromDescription %s %j → %p", (_, desc, expected) => {
    expect(extractLocationFromDescription(desc)).toBe(expected);
  });
});

describe("buildRawEventFromGCalItem — single-event audit-stream cases", () => {
  const FLOUR_CITY_DESC = "Hare: \nWhere: \nWhen: 5:69\nWhy: \nHow: $5 hash cash";
  const FTH3_DESC = "Pookie to the rescue as Foothill returns from its winter slumber to bring you shiggy all summer long.\n\nRemember Foothill is a no frills, no fee hash. Bring your own beverage, munchies, and lawn chair for circle after trail.";

  it.each([
    {
      // #1129a — empty `Why:` line was being promoted to event title.
      name: "Flour City: empty `Why:` is recognised as a label, not a title",
      kennel: "flour-city",
      overrides: { summary: "Fetch", description: FLOUR_CITY_DESC },
      assert: (e: RawEventData) => {
        expect(e.title).toBe("Fetch");
        expect(e.title).not.toBe("Why:");
      },
    },
    {
      // #1129b — `When: 5:69` template line was leaking into the location field.
      name: "Flour City: `When: 5:69` does not leak into location",
      kennel: "flour-city",
      overrides: { summary: "Mud and Cockbook", description: FLOUR_CITY_DESC },
      assert: (e: RawEventData) => {
        expect(e.title).toBe("Mud and Cockbook");
        expect(e.location).toBeUndefined();
      },
    },
    {
      // #1154 — adapter passes multi-paragraph description through unchanged.
      name: "FtH3: multi-paragraph description preserved verbatim",
      kennel: "fth3",
      overrides: {
        summary: "Foothill Returns",
        description: FTH3_DESC,
        location: "Quarter Horse Drive Trailhead, Yorba Linda, CA 92886",
      },
      assert: (e: RawEventData) => {
        expect(e.description).toContain("Pookie to the rescue");
        expect(e.description).toContain("no frills");
      },
    },
    {
      // #1194 — GAL summary survives even though description is just "BYOB".
      name: "GAL: acronym-only description does not become title",
      kennel: "gal-h3",
      overrides: { summary: "GAL", description: "BYOB", location: "34.119611, -118.503" },
      assert: (e: RawEventData) => {
        expect(e.title).toBe("GAL");
        expect(e.description).toBe("BYOB");
      },
    },
  ])("$name", ({ kennel, overrides, assert }) => {
    const event = buildRawEventFromGCalItem(testGCalEvent(overrides), { defaultKennelTag: kennel });
    expect(event).not.toBeNull();
    assert(event!);
  });
});

describe("buildRawEventFromGCalItem — 'start location:' maps link (#4044 KAW!H3)", () => {
  const LINK = "https://maps.app.goo.gl/NRLhwx1jRyEkRVgH6?g_st=ic";
  const build = (description: string, over: { summary?: string; location?: string } = {}, compiled = {}) =>
    buildRawEventFromGCalItem(
      { summary: "KAW!H3 #661", description, start: { dateTime: "2026-12-24T15:30:00-06:00" }, status: "confirmed", ...over },
      { defaultKennelTag: "kawh3" },
      compiled,
    );

  it("uses the link as the pin and leaves the venue empty", () => {
    const event = build(`start location: ${LINK}\n\nmeet: 3:30 pm (note earlier start time)\nhares off: 4:00 pm`);
    expect(event?.location).toBeUndefined();
    expect(event?.locationUrl).toBe(LINK);
  });

  it("takes only the link when text follows it", () => {
    expect(build(`Start location: ${LINK} (park behind)`)?.locationUrl).toBe(LINK);
  });

  it("ignores words, and links that are not maps", () => {
    expect(build("Start location: Back yard, text the hare for the address")?.locationUrl).toBeUndefined();
    expect(build("Start location: https://w3w.co/a.b.c")?.locationUrl).toBeUndefined();
  });

  it("never displaces a venue given another way", () => {
    expect(build(`Start location: ${LINK}\nAddress: 123 Main St, Austin`)?.location).toBe("123 Main St, Austin");
    expect(build(`Start location: ${LINK}`, { location: "30.290552, -97.772365" })?.location).toBe("30.290552, -97.772365");
    expect(build(`Start location: ${LINK}`, { summary: "Hash #1983 - Start @ Henry Thomas Dr." }, { compiledTitleLocationPatterns: [/Start @ (.+)$/i] })?.location)
      .toContain("Henry Thomas Dr");
  });

  it("gives no pin when the venue is undecided", () => {
    expect(build(`Start location: ${LINK}`, { location: "Somewhere in Austin -- Location is TBD for now!" })?.locationUrl).toBeUndefined();
  });
});

describe("buildRawEventFromGCalItem — coord-only location preservation (#1195)", () => {
  it.each([
    {
      name: "DMS coord string preserved as location with parsed lat/lng",
      summary: "GAL", description: "BYOB", location: "34°07'10.6\"N 118°30'10.8\"W",
      kennel: "gal-h3",
      expectLocation: "34°07'10.6\"N 118°30'10.8\"W", expectLat: 34.1196, expectLng: -118.503,
    },
    {
      name: "decimal coord string preserved when description has no address",
      summary: "GAL", description: "BYOB", location: "34.086778, -118.485327",
      kennel: "gal-h3",
      expectLocation: "34.086778, -118.485327", expectLat: 34.086778, expectLng: -118.485327,
    },
    {
      // #779 BMPH3 regression: description-derived address still wins.
      name: "defers to description-derived address when one is provided",
      summary: "BMPH3 Trail", description: "Start: Rue de la Gare, 1332 Genval\nHares: Tester", location: "50.7234, 4.5123",
      kennel: "bmph3-be",
      expectLocation: "Rue de la Gare, 1332 Genval", expectLat: 50.7234, expectLng: 4.5123,
    },
  ])("$name", ({ summary, description, location, kennel, expectLocation, expectLat, expectLng }) => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({ summary, description, location }),
      { defaultKennelTag: kennel },
    );
    expect(event).not.toBeNull();
    expect(event!.location).toBe(expectLocation);
    expect(event!.latitude).toBeCloseTo(expectLat, 3);
    expect(event!.longitude).toBeCloseTo(expectLng, 3);
  });
});

describe("buildRawEventFromGCalItem — COH3 'with X' titleHarePattern (#981)", () => {
  // Mirrors the seed config for "Central Oregon H3 Calendar".
  const config = { defaultKennelTag: "coh3", titleHarePattern: String.raw`\bwith\s+(\S.*)` };
  const compiledTitleHarePatterns = [/\bwith\s+(\S.*)/i];

  it.each([
    { name: "single-name `with X`", summary: "COH3 #125 with Copper Cunt", description: undefined, hares: "Copper Cunt" as string | undefined, title: "COH3 #125" as string | undefined },
    { name: "compound `with X & Y`", summary: "COH3 #122 with Auto Erectus & Sherpa", description: undefined, hares: "Auto Erectus & Sherpa", title: undefined },
    // #981 Bug 1: lowercase mid-sentence "hare" is not a label and must not
    // produce hares="off soon after".
    { name: "ignores mid-sentence lowercase 'hare' in description", summary: "COH3 World Peace through Beer", description: "Meet at 1pm hare off soon after\nMore details follow", hares: undefined, title: undefined },
  ])("$name", ({ summary, description, hares, title }) => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({ summary, description }),
      config,
      { compiledTitleHarePatterns },
    );
    expect(event).not.toBeNull();
    expect(event!.hares).toBe(hares);
    if (title !== undefined) expect(event!.title).toBe(title);
  });
});

describe("buildRawEventFromGCalItem — Eugene H3 emoji-delimited title parsing (#1189)", () => {
  // Mirrors the seed config for "Eugene H3 Calendar".
  const config = {
    defaultKennelTag: "eh3-or",
    includeAllDayEvents: true,
    titleHarePattern: String.raw`👣[\s:\-–—]*(\S.*)`,
    titleStripPatterns: [
      String.raw`^🌲\s*`,
      String.raw`🍺.*`,
      String.raw`👣.*`,
    ],
  };
  const compiledTitleHarePatterns = [/👣[\s:\-–—]*(\S.*)/i];
  const compiledTitleStripPatterns = [
    /^🌲\s*/i,
    /🍺.*/i,
    /👣.*/i,
  ];
  const opts = { compiledTitleHarePatterns, compiledTitleStripPatterns };

  it.each([
    { name: "extracts 👣 hare and strips leading 🌲", summary: "🌲 EH3 Sasquach Hash 👣 Fembot", description: undefined, date: "2026-05-02", title: "EH3 Sasquach Hash", hares: "Fembot" as string | undefined },
    { name: "strips 🍺 time/location tail from Hashy Hour", summary: "🌲 EH3 Hashy Hour 🍺 6:69 pm- Location TBD", description: undefined, date: "2026-05-08", title: "EH3 Hashy Hour", hares: undefined },
    { name: "admits bare 👣 all-day with no hare", summary: "🌲 EH3 Hash 👣", description: undefined, date: "2026-05-03", title: "EH3 Hash", hares: undefined },
    { name: "handles `👣-` no-space dash separator", summary: "🌲 EH3 Hash 👣- Pecker Checker", description: undefined, date: "2026-05-11", title: "EH3 Hash", hares: "Pecker Checker" },
    // Real Eugene example: title has theme name after 👣 but canonical hares
    // come from the description. Strip the 👣-tail aggressively.
    { name: "strips 👣-theme tail when description provides hares", summary: "🌲 EH3 Hash 👣 Cheap Smut's Birthday Book Hash", description: "Hare: Cheap Smut and TCB", date: "2026-05-25", title: "EH3 Hash", hares: "Cheap Smut and TCB" },
  ])("$name", ({ summary, description, date, title, hares }) => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({ summary, description, start: { date } }),
      config,
      opts,
    );
    expect(event).not.toBeNull();
    expect(event!.title).toBe(title);
    expect(event!.hares).toBe(hares);
  });

  it("skips all-day events when includeAllDayEvents is unset (regression)", () => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Regular All-Day", start: { date: "2026-05-04" } }),
      { defaultKennelTag: "test" },
    );
    expect(event).toBeNull();
  });
});

describe("buildRawEventFromGCalItem — jHav title suffix strip (#1429)", () => {
  // Mirrors the seed config for "jHavelina H3 Google Calendar". The
  // compiled regex is built via `compilePatterns()` (the same path the
  // adapter takes at runtime) so the test exercises the production code
  // path AND avoids pasting the regex literal — Sonar S5852 flags the
  // multi-`\s+` shape on a literal even though it's linear in practice
  // (memory: feedback_sonar_s5852_false_positives).
  const titleStripPatterns = [String.raw`[\s\-:]+jhav\s+trail\s+#?\d+\.?$`];
  const config = { defaultKennelTag: "jhav-h3", titleStripPatterns };
  const opts = { compiledTitleStripPatterns: compilePatterns(titleStripPatterns, "i") };

  it.each<[string, string, string, number | undefined]>([
    // Run number must still parse from the unstripped summary.
    ["single-dash suffix", "If it wasn't for your Mother.... -Jhav Trail #2080", "If it wasn't for your Mother....", 2080],
    ["double-dash suffix", "She Just Grabbed It.... --Jhav Trail #2078", "She Just Grabbed It....", 2078],
    ["colon suffix mixed-case", "Equi-Stava-Ganza: JHav Trail #2073", "Equi-Stava-Ganza", 2073],
    // No suffix → no strip, no false-positive.
    ["no suffix preserved verbatim", "If It Hurts, Sweetie, Be Sure To Tell Mommy", "If It Hurts, Sweetie, Be Sure To Tell Mommy", undefined],
  ])("%s", (_, summary, expectedTitle, expectedRunNumber) => {
    const event = buildRawEventFromGCalItem(testGCalEvent({ summary }), config, opts);
    expect(event).not.toBeNull();
    expect(event!.title).toBe(expectedTitle);
    expect(event!.runNumber).toBe(expectedRunNumber);
  });
});

describe("buildRawEventFromGCalItem — O2H3 #: colon run-number + title strip (#1796)", () => {
  // Drive the test off the real seed config so the regression locks the
  // shipped patterns. The `#:` colon form is parsed by the shared
  // extractHashRunNumber ([\s:]* gap); titleStripPatterns drop the leading
  // kennel+number+"Title:" label noise.
  const seed = SOURCES.find((s) => s.name === "O2H3 Google Calendar");
  const config = seed!.config as { defaultKennelTag: string; titleStripPatterns: string[] };
  const opts = { compiledTitleStripPatterns: compilePatterns(config.titleStripPatterns, "i") };

  it.each<[string, string, string, number | undefined]>([
    ["colon + Title: label", "O2H3 #: 2340 Title: Grand Hash Ocoee 6: Hood Hustle", "Grand Hash Ocoee 6: Hood Hustle", 2340],
    ["colon + dash prefix", "O2H3 #: 2335 -A Great Trail", "A Great Trail", 2335],
    ["no-space hash", "O2H3# 2336 Green dress", "Green dress", 2336],
    ["plain hash", "O2H3 #2355 Float Hash 2026", "Float Hash 2026", 2355],
  ])("%s", (_, summary, expectedTitle, expectedRunNumber) => {
    const event = buildRawEventFromGCalItem(testGCalEvent({ summary }), config, opts);
    expect(event).not.toBeNull();
    expect(event!.title).toBe(expectedTitle);
    expect(event!.runNumber).toBe(expectedRunNumber);
  });
});

describe("buildRawEventFromGCalItem — Fort Collins all-day Rex Manning Day (#1149)", () => {
  it("admits one-off all-day events when includeAllDayEvents=true", () => {
    const event = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Rex Manning Day", start: { date: "2027-04-08" } }),
      { defaultKennelTag: "fch3-co", includeAllDayEvents: true },
    );
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Rex Manning Day");
    expect(event!.date).toBe("2027-04-08");
    expect(event!.startTime).toBeUndefined();
  });
});

// ── #1101 CFMH3 composite-key dedup (parallel RRULE series) ──

describe("GoogleCalendarAdapter — composite-key dedup of duplicate series (#1101 CFMH3)", () => {
  const adapter = new GoogleCalendarAdapter();
  const cfmh3Source = {
    id: "test",
    url: "test@calendar.google.com",
    type: "GOOGLE_CALENDAR" as const,
    config: { defaultKennelTag: "cfmh3" },
    scrapeDays: 90,
  } as unknown as Parameters<typeof adapter.fetch>[0];
  const sameStart = { dateTime: "2026-06-02T19:00:00-05:00" };

  it.each([
    {
      name: "collapses identical-key events with distinct ids",
      items: [
        { id: "series-a-instance-1", iCalUID: "series-a@google.com", summary: "Full Moon H3", start: sameStart, status: "confirmed" },
        { id: "series-b-instance-1", iCalUID: "series-b@google.com", summary: "Full Moon H3", start: sameStart, status: "confirmed" },
      ],
      assert: (result: Awaited<ReturnType<typeof adapter.fetch>>) => {
        expect(result.events).toHaveLength(1);
        expect(result.diagnosticContext?.compositeDeduped).toBe(1);
      },
    },
    {
      // First series has description, second has location — survivor carries both.
      name: "field-merges so survivor keeps non-empty data from both donors",
      items: [
        { id: "series-a", iCalUID: "series-a@google.com", summary: "Full Moon H3", description: "BYO mug, $5 hash cash", start: sameStart, status: "confirmed" },
        { id: "series-b", iCalUID: "series-b@google.com", summary: "Full Moon H3", location: "Cerebral Brewing, Denver, CO", start: sameStart, status: "confirmed" },
      ],
      assert: (result: Awaited<ReturnType<typeof adapter.fetch>>) => {
        expect(result.events).toHaveLength(1);
        expect(result.events[0].description).toContain("BYO mug");
        expect(result.events[0].location).toBe("Cerebral Brewing, Denver, CO");
        expect(result.diagnosticContext?.compositeDeduped).toBe(1);
      },
    },
    {
      name: "preserves distinct events sharing date/time but with different titles",
      items: [
        { id: "evt-a", summary: "Full Moon H3", start: sameStart, status: "confirmed" },
        { id: "evt-b", summary: "Special Trail", start: sameStart, status: "confirmed" },
      ],
      assert: (result: Awaited<ReturnType<typeof adapter.fetch>>) => {
        expect(result.events).toHaveLength(2);
        expect(result.diagnosticContext?.compositeDeduped).toBeUndefined();
      },
    },
  ])("$name", async ({ items, assert }) => {
    await withApiKey(async () => {
      const fetchSpy = mockTwoCalls({ items }, { items: [] });
      try {
        assert(await adapter.fetch(cfmh3Source, { days: 90 }));
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });
});

// ---------------------------------------------------------------------------
// Systemic title/hare/theme/location hygiene (deep-dive: #1892 #1881 #1884
// #1882 #1868 #1407) — narrow looksLikeHareName gate + per-kennel config.
// ---------------------------------------------------------------------------

describe("looksLikeHareName — narrow hare-shape gate (#1882)", () => {
  it.each([
    ["", false],
    ["vacant", false],
    ["VACANT", false],
    ["TBD", false],
    ["TBA", false],
    ["CH3", false],
    ["SWH3", false],
    ["MH3", false],
    ["BH3", false],
    // Real hash names — multi-word, &/and/comma-joined, 2-char — MUST pass:
    ["Butt Knuckles", true],
    ["Boner Spur", true],
    ["Darkstar Porkestra", true],
    ["Dead Woody and Pukey", true],
    ["I Do Greek and Frau Farter", true],
    ["Jaba the Slut & Stop, Drop, and Puke", true],
    ["DJ", true],
    ["MJ", true],
    ["Pukey", true],
  ])("looksLikeHareName(%j) === %s", (input, expected) => {
    expect(looksLikeHareName(input)).toBe(expected);
  });
});

describe("SWH3 title-embedded hare (#1881)", () => {
  const config = { defaultKennelTag: "swh3", titleHarePattern: String.raw`-\s*([^-]+)$`, defaultTitle: "SWH3 Trail" };
  const o = { compiledTitleHarePatterns: compilePatterns([config.titleHarePattern], "i") };
  const build = (summary: string) =>
    buildRawEventFromGCalItem({ summary, start: { dateTime: "2026-06-07T14:00:00-04:00" }, status: "confirmed" }, config, o);

  it.each([
    ["SWH3 #1794 -Pukey", "Pukey", 1794],
    ["SWH3 #1780- Buki", "Buki", 1780],
    ["SWH3- I Do Greek and Frau Farter", "I Do Greek and Frau Farter", undefined],
    ["SWH3- Bad Beer Hash- PITA", "PITA", undefined],
  ])("%j → hares %j, run %s", (summary, hares, run) => {
    const e = build(summary)!;
    expect(e.hares).toBe(hares);
    expect(e.runNumber ?? undefined).toBe(run);
    expect(e.title).not.toContain(`-${hares}`);
  });
});

describe("MH3-Mpls title hare + alwaysStripTitleHareSpan (#1884)", () => {
  const config = {
    kennelPatterns: [[String.raw`\bT3H3\b|Twin Titties`, "t3h3"], [String.raw`\bMH3\b`, "mh3-mn"]] as [string, string][],
    defaultKennelTag: "mh3-mn",
    titleHarePattern: String.raw`^MH3\s*#?\s*\d+\s*-\s*(.+)$`,
    alwaysStripTitleHareSpan: true,
    defaultTitles: { "mh3-mn": "Minneapolis H3 Trail" },
  };
  const o = { compiledTitleHarePatterns: compilePatterns([config.titleHarePattern], "i") };
  const build = (summary: string, description?: string) =>
    buildRawEventFromGCalItem({ summary, start: { dateTime: "2026-05-31T15:00:00-05:00" }, status: "confirmed", description }, config, o);

  it("description 'Hare : Butt Knuckles' wins; title suffix stripped", () => {
    const e = build("MH3 #1984 - B Knuckles", "Hare : Butt Knuckles\nTheme: 1984")!;
    expect(e.hares).toBe("Butt Knuckles");
    expect(e.title).toBe("Minneapolis H3 Trail #1984");
  });

  it("no description → hare taken from title suffix", () => {
    const e = build("MH3 #1984 - B Knuckles")!;
    expect(e.hares).toBe("B Knuckles");
    expect(e.title).toBe("Minneapolis H3 Trail #1984");
  });
});

describe("EWH3 theme stays out of hares; '- Location' → locationName (#1892)", () => {
  const config = { defaultKennelTag: "ewh3", defaultTitle: "EWH3 Trail", titleLocationPattern: String.raw`\s+-\s+(\S.*)$` };
  const o = { compiledTitleLocationPatterns: compilePatterns([config.titleLocationPattern], "i") };
  const build = (summary: string) =>
    buildRawEventFromGCalItem({ summary, start: { dateTime: "2026-06-04T18:45:00-04:00" }, status: "confirmed" }, config, o);

  it("'{theme}! - {location}' → theme title, location extracted, hares null", () => {
    const e = build("Autism Speaks for Deities & Friends! - Dupont Circle")!;
    expect(e.hares ?? null).toBeNull();
    expect(e.location).toBe("Dupont Circle");
    expect(e.title).toBe("Autism Speaks for Deities & Friends!");
  });

  it("'{theme} - Location TBD' placeholder location not extracted", () => {
    const e = build("Mystery Trail - Location TBD")!;
    expect(e.location ?? null).toBeNull();
    expect(e.hares ?? null).toBeNull();
  });

  it("real venue with a placeholder-vocabulary word is NOT dropped (Volunteer Park)", () => {
    const e = build("Mystery Trail - Volunteer Park")!;
    expect(e.location).toBe("Volunteer Park");
    expect(e.title).toBe("Mystery Trail");
  });
});

describe("Capital-AU placeholder slot yields no garbage (#1882)", () => {
  const config = {
    defaultKennelTag: "capital-h3-au",
    titleHarePattern: String.raw`^(.+?)\s+\d+\s+[A-Z]`,
    titleLocationPattern: String.raw`(\d+\s+.+?)\.?\s*$`,
    mergeAllDayRunDescriptor: true,
  };
  const opts = () => ({
    allDayEventSet: new WeakSet<RawEventData>(),
    gcalIdMap: new WeakMap<RawEventData, string>(),
    summaryMap: new WeakMap<RawEventData, string>(),
    compiledTitleHarePatterns: compilePatterns([config.titleHarePattern], "i"),
    compiledTitleLocationPatterns: compilePatterns([config.titleLocationPattern], "i"),
  });

  it("'Run #2398' + '6pm CH3 - vacant' merge → no hares/location garbage", () => {
    const o = opts();
    const descriptor = buildRawEventFromGCalItem({ summary: "Run #2398", start: { date: "2026-06-15" }, status: "confirmed", id: "d" }, config, o)!;
    const timed = buildRawEventFromGCalItem({ summary: "6pm CH3 - vacant", start: { dateTime: "2026-06-15T18:00:00+10:00" }, status: "confirmed", id: "t" }, config, o)!;
    const { events } = dedupGCalEvents([descriptor, timed], o.gcalIdMap, o.allDayEventSet, true, o.summaryMap);
    expect(events).toHaveLength(1);
    expect(events[0].runNumber).toBe(2398);
    expect(events[0].hares ?? null).toBeNull();
    expect(events[0].location ?? null).toBeNull();
  });

  it("'CH3 - vacant - Restaurant run' merge → location not set", () => {
    const o = opts();
    const descriptor = buildRawEventFromGCalItem({ summary: "Run #2409", start: { date: "2026-08-24" }, status: "confirmed", id: "d" }, config, o)!;
    const timed = buildRawEventFromGCalItem({ summary: "6pm CH3 - vacant - Restaurant run", start: { dateTime: "2026-08-24T18:00:00+10:00" }, status: "confirmed", id: "t" }, config, o)!;
    const { events } = dedupGCalEvents([descriptor, timed], o.gcalIdMap, o.allDayEventSet, true, o.summaryMap);
    expect(events[0].location ?? null).toBeNull();
  });
});

describe("Oregon title hare extraction (#1868)", () => {
  const config = {
    defaultKennelTag: "oh3",
    titleHarePattern: [
      String.raw`(?:w/|with|featuring)\s+([^/#!]+)!*\s*$`,
      String.raw`^OH3(?:\s+Full Moon)?\s*#\s*\d+\s+([^/#!]+)!*\s*$`,
    ],
  };
  const o = { compiledTitleHarePatterns: compilePatterns(config.titleHarePattern, "i") };
  const build = (summary: string) =>
    buildRawEventFromGCalItem({ summary, start: { dateTime: "2026-05-23T12:30:00-07:00" }, status: "confirmed" }, config, o);

  it.each([
    ["OH3 #1370 Boner Spur!", "Boner Spur"],
    ["OH3 #1366 w/ Mouthful", "Mouthful"],
    ["OH3 Full Moon #1365 / PH4 #???? w/ Darkstar Porkestra", "Darkstar Porkestra"],
  ])("%j → hares %j", (summary, hares) => {
    expect(build(summary)!.hares).toBe(hares);
  });

  it("co-host title 'OH3 # 1340 / Cherry City H3 #1' does not leak sibling into hares", () => {
    const e = build("OH3 # 1340 / Cherry City H3 #1")!;
    expect(e.hares ?? null).toBeNull();
  });
});

describe("HSWTF run-number guard — parenthetical year is not a run number (#1407)", () => {
  it("'HSWTF Analversary (2011)' → runNumber undefined", () => {
    const e = buildRawEventFromGCalItem(
      { summary: "HSWTF Analversary (2011)", start: { date: "2026-08-07" }, status: "confirmed" },
      { defaultKennelTag: "hswtf-h3", includeAllDayEvents: true },
      {},
    )!;
    expect(e.runNumber ?? undefined).toBeUndefined();
  });
});

// ── #2000 / #2008 — event-type & theme parenthetical reject ──
describe("trailing parenthetical: event-type / theme reject", () => {
  it("does not extract '(Run/Walk)' event-type suffix as hares (#2000 DH4)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "DH4 #1663 Hash Event (Run/Walk)", description: "This event is currently being planned." }),
      { defaultKennelTag: "dh4" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
    expect(result!.title).toBe("DH4 #1663 Hash Event");
  });

  it("does not extract '(Hangover trail)' theme suffix as hares (#2008 PGH)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "HASH #2187: ICP (Hangover trail)" }),
      { defaultKennelTag: "pgh-h3" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
    expect(result!.title).toBe("HASH #2187: ICP");
  });

  it("still extracts a real parenthetical hare (regression guard)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Trail #5 (Just the Tip)" }),
      { defaultKennelTag: "test-h3" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Just the Tip");
  });

  // Codex review — the trail-theme reject is lowercase-only ("(Hangover
  // trail)"). A Title-Case hash name ending in "Trail" is NOT a theme.
  it.each(["Trail #5 (Happy Trail)", "Trail #5 (Snail Trail)"])(
    "keeps a Title-Case '… Trail' parenthetical hare: %s",
    (summary) => {
      const result = buildRawEventFromGCalItem(
        testGCalEvent({ summary }),
        { defaultKennelTag: "test-h3" },
      );
      expect(result).not.toBeNull();
      expect(result!.hares).toBe(summary.slice(summary.indexOf("(") + 1, -1));
    },
  );
});

// ── #2022 NOH3 — location embedded in title via "Start @ {address}" ──
describe("NOH3 titleLocationPattern — 'Start @ {address}' (#2022)", () => {
  const noh3Source = SOURCES.find((s) => s.name === "NOH3 Google Calendar");
  if (!noh3Source) throw new Error("NOH3 Google Calendar seed source missing");
  const noh3Config = noh3Source.config as { defaultKennelTag: string; titleLocationPattern?: string };

  it("seed config carries the Start @ titleLocationPattern", () => {
    expect(noh3Config.titleLocationPattern).toBeDefined();
  });

  it("reads hares from 'Join X, Y and Z for this hash!' but not 'join us for' (#2849)", () => {
    const harePatterns = (noh3Config as { harePatterns?: string[] }).harePatterns ?? [];
    const opts = { compiledHarePatterns: compilePatterns(harePatterns) };
    const hares = (description: string) =>
      buildRawEventFromGCalItem(testGCalEvent({ summary: "Hash #1983", description }), noh3Config, opts)?.hares;
    expect(hares("Join Lil Blow Peep, Bent OvaBoard and Yank My Doodle for this hash! $8 hash cash.")).toBe(
      "Lil Blow Peep, Bent OvaBoard and Yank My Doodle",
    );
    expect(hares("Join Spit in My Face and Cavity Search at Oscars for the full moon.")).toBe("Spit in My Face and Cavity Search");
    expect(hares("It's a free beer social, so come and join us for a brew or two!")).toBeUndefined();
  });

  it("extracts locationName from the title and leaves a clean title", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Hash #1961, Start @ Metairie Ave and Hesper Ave.",
        description: "6pm show, 6:30pm go. $8 hash cash.",
      }),
      noh3Config,
      { compiledTitleLocationPatterns: compilePatterns([noh3Config.titleLocationPattern as string], "i") },
    );
    expect(result).not.toBeNull();
    expect(result!.location).toBe("Metairie Ave and Hesper Ave");
    expect(result!.title).toBe("Hash #1961");
  });

  // #2849: the live #1983 item has a LOCATION, so the title's "Start @" span used to
  // stay, and its "(parking lot)" was promoted to hares.
  const run1983 = {
    summary: "Hash #1983- Start @ Henry Thomas Dr. (parking lot)",
    location: "30 Henry Thomas Dr, New Orleans, LA 70124, USA",
    start: { date: "2026-11-09" },
    end: { date: "2026-11-10" },
    description:
      "Join Lil Blow Peep, Bent OvaBoard and Yank My Doodle for this hash! $8 hash cash. 6pm show, 6:30pm go. Start at the parking lot at 30 Henry Thomas Dr., near the Children's Museum in City Park.",
  };
  const opts = { compiledTitleLocationPatterns: compilePatterns([noh3Config.titleLocationPattern as string], "i") };

  it("strips the title's copy of the LOCATION and never files '(parking lot)' as hares", () => {
    const result = buildRawEventFromGCalItem(testGCalEvent(run1983), noh3Config, opts);
    expect(result).not.toBeNull();
    expect(result!.title).toBe("Hash #1983");
    expect(result!.location).toBe("30 Henry Thomas Dr, New Orleans, LA 70124, USA");
    expect(result!.hares).not.toBe("parking lot");
    expect(result!.cost).toBe("$8");
  });

  it("keeps a title capture that names a different place than LOCATION", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ ...run1983, summary: "Hash #1984, Start @ Metairie Ave and Hesper Ave." }),
      noh3Config,
      opts,
    );
    expect(result!.title).toBe("Hash #1984, Start @ Metairie Ave and Hesper Ave.");
    expect(result!.location).toBe("30 Henry Thomas Dr, New Orleans, LA 70124, USA");
  });

  it("drops a '(parking lot)' title parenthetical instead of filing it as hares", () => {
    const result = buildRawEventFromGCalItem(testGCalEvent({ summary: "Hash #1985 (parking lot)" }), { defaultKennelTag: "noh3" });
    expect(result!.hares).toBeUndefined();
    expect(result!.title).toBe("Hash #1985");
  });
});

// ── #2033 — DH4 hares fill-rate regression was a metric false-positive ──
// The #2000/#2032 `(Run/Walk)` strip dropped the DH4 hares fill rate 91% → 55%.
// Verdict B (prod-verified): the old 91% was inflated by `"Run/Walk"` counted as
// hares on placeholder rows; no REAL DH4 hare was lost. DH4's real hares come
// from the GCal description `Hares:` label, never a title parenthetical — these
// tests lock that boundary so a future over-broad strip can't regress them. The
// alert itself is resolved out-of-band via `Source.baselineResetAt`, not adapter
// changes (`scripts/reset-dh4-hares-baseline.ts`).
describe("DH4 hares survive the event-type strip (#2033 verdict B)", () => {
  it("keeps a real description-derived hare on a themed DH4 run", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "DH4 #1661 Blue Full Moon Hash", description: "Hares: Dah Gimp" }),
      { defaultKennelTag: "dh4" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Dah Gimp");
  });

  it("leaves a placeholder '(Run/Walk)' DH4 row with no hares", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "DH4 #1663 Hash Event (Run/Walk)", description: "This event is currently being planned." }),
      { defaultKennelTag: "dh4" },
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
  });
});

// ── #2046 C2H3: summaryIsCanonicalTitle (title from SUMMARY, never description) ──

describe("summaryIsCanonicalTitle — title comes from SUMMARY, not DESCRIPTION (#2046 C2H3)", () => {
  const C2H3_BOILERPLATE =
    "A fun way to get exercise, meet up with friends, and have some adult beverages and shenanigans.";

  it("keeps the bare kennel-code SUMMARY instead of the boilerplate description", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "C2H3", description: C2H3_BOILERPLATE }),
      { defaultKennelTag: "c2h3", summaryIsCanonicalTitle: true },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("C2H3");
    expect(result!.title).not.toContain("A fun way");
  });

  it("regression: WITHOUT the flag the boilerplate description leaks as the title", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "C2H3", description: C2H3_BOILERPLATE }),
      { defaultKennelTag: "c2h3" },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toContain("A fun way");
  });

  it("leaves a real theme SUMMARY untouched under the flag", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Cinco de Mayo May Trail", description: C2H3_BOILERPLATE }),
      { defaultKennelTag: "c2h3", summaryIsCanonicalTitle: true },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("Cinco de Mayo May Trail");
  });

  it("keeps a rich numbered SUMMARY (and its run number) under the flag", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "C2H3 - Trail #477", description: C2H3_BOILERPLATE }),
      { defaultKennelTag: "c2h3", summaryIsCanonicalTitle: true },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toContain("Trail #477");
    expect(result!.title).not.toContain("A fun way");
    expect(result!.runNumber).toBe(477);
  });
});

// ── #2065 SH3: themeless placeholder titles are nulled so a richer source wins ──

describe("isThemelessPlaceholderTitle (#2065)", () => {
  it.each([
    ["SH3 #? (TBD)", true],
    // Separator before the placeholder theme (no paren) — must still be caught.
    ["SH3 #? - TBD", true],
    ["SH3 #?: TBD", true],
    ["SH3 #?", true],
    ["SH3 #? (TBA)", true],
    ["SH3 #? (Catholic School Girl)", false],
    ["NBH3/SH3 #?/#753 (Cross Dress Trail #25: Cunt and Cock Tease)", false],
    // Real run number FIRST, placeholder last, no paren — must NOT be nulled.
    ["SH3/NBH3 #753/#?", false],
    ["TH3 #? (A Trail)", false],
    ["SH3 #804 (OPERATION DICKCHEESE)", false],
    ["Cinco de Mayo May Trail", false],
  ])("%s → %s", (title, expected) => {
    expect(isThemelessPlaceholderTitle(title)).toBe(expected);
  });
});

describe("themeless placeholder titles are nulled in buildRawEventFromGCalItem (#2065 SH3)", () => {
  it("nulls 'SH3 #? (TBD)' (title empty, runNumber cleared) so merge/secondary wins", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "SH3 #? (TBD)" }),
      { defaultKennelTag: "sh3-wa" },
    );
    expect(result).not.toBeNull();
    expect(result!.title ?? "").toBe("");
    expect(result!.runNumber).toBeNull();
  });

  it("does NOT null a real numbered event sharing the calendar (run number preserved)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "SH3 #804 (OPERATION DICKCHEESE)" }),
      { defaultKennelTag: "sh3-wa" },
    );
    expect(result).not.toBeNull();
    expect(result!.title).toBe("SH3 #804");
    expect(result!.runNumber).toBe(804);
  });
});

// ── #2112 PorMEH3 — KVH3 / Kink-and-Pickle routing on the shared calendar ──

describe("PorMe H3 Google Calendar — sister-kennel routing (#2112)", () => {
  const pormeSource = SOURCES.find((s) => s.name === "PorMe H3 Google Calendar");
  if (!pormeSource?.config) throw new Error("PorMe H3 Google Calendar seed config missing");
  const config = pormeSource.config as { kennelPatterns: [string, string][]; skipPatterns?: string[] };

  it.each([
    ["KVH3 - Space Team Episode 2", "knightvillian", "KVH3 kennel-code form (#2112)"],
    ["Knightvillain H3 #496 - Space Team!", "knightvillian", "full Knightvillain name"],
    ["KV478 Onesies", "knightvillian", "bare KV + digits"],
    ["PorMe H3 Hash Tutu on 22s", "pormeh3", "PorMe own event → default"],
    ["PorMeH3 Kinks-giving", "pormeh3", "'Kinks-' must not trip the Kink-and-Pickle skip"],
  ])("routes %j → %s (%s)", (summary, expectedTag) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T18:30:00-04:00" }, status: "confirmed" },
      config,
    );
    expect(result?.kennelTags[0]).toBe(expectedTag);
  });

  it("drops Kink and Pickle events (no HashTracks record) via skipPatterns (#2112)", () => {
    const compiledSkipPatterns = compilePatterns(config.skipPatterns ?? [], "i");
    const result = buildRawEventFromGCalItem(
      { summary: "Kink and Pickle Falmouth Hash Placeholder", start: { dateTime: "2026-04-15T18:30:00-04:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result).toBeNull();
  });

  it("does not skip a PorMe event whose title merely contains 'Kink' (#2112)", () => {
    const compiledSkipPatterns = compilePatterns(config.skipPatterns ?? [], "i");
    const result = buildRawEventFromGCalItem(
      { summary: "PorMeH3 Kinks-giving", start: { dateTime: "2026-04-15T18:30:00-04:00" }, status: "confirmed" },
      config,
      { compiledSkipPatterns },
    );
    expect(result?.kennelTags[0]).toBe("pormeh3");
  });
});

// ── #2091 PHH — title must NOT truncate at '&' (literal or entity) ──

describe("Aloha H3 Google Calendar — PHH '&' title integrity (#2091)", () => {
  const alohaSource = SOURCES.find((s) => s.name === "Aloha H3 Google Calendar");
  if (!alohaSource?.config) throw new Error("Aloha H3 Google Calendar seed config missing");
  const config = alohaSource.config as Record<string, unknown>;

  it.each([
    ["Open MisMan Meeting & Hump Night PHH - Ruby Tuesday Moanalua", "literal &"],
    ["Open MisMan Meeting &amp; Hump Night PHH - Ruby Tuesday Moanalua", "HTML entity &amp;"],
  ])("keeps the full title past the '&' (%s)", (summary) => {
    const result = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-02-04T17:30:00-10:00", timeZone: "Pacific/Honolulu" }, status: "confirmed" },
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.kennelTags[0]).toBe("phh-hi");
    // Decoded title carries the literal '&' and everything after it — no
    // split-on-'&' truncation to "Open MisMan Meeting ".
    expect(result!.title).toBe("Open MisMan Meeting & Hump Night PHH - Ruby Tuesday Moanalua");
  });
});

// ── #2115 Houston — offset dateTime must keep PM; title is the SUMMARY ──

describe("Houston Hash Calendar — evening startTime + SUMMARY title (#2115)", () => {
  const houstonSource = SOURCES.find((s) => s.name === "Houston Hash Calendar");
  if (!houstonSource?.config) throw new Error("Houston Hash Calendar seed config missing");
  const config = houstonSource.config as Record<string, unknown>;

  it("keeps a 4:15pm offset dateTime as 16:15 (no AM/PM flip) and uses the SUMMARY as title", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "Running & Riding The Ho' - Memorial Park",
        start: { dateTime: "2026-06-11T16:15:00-05:00" },
        location: "https://maps.app.goo.gl/aBhVXbSyqd1vfNsY9",
        status: "confirmed",
      },
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.startTime).toBe("16:15");
    expect(result!.title).toBe("Running & Riding The Ho' - Memorial Park");
    // The goo.gl link routes to locationUrl for downstream geocoding; it must
    // never become the display title/location.
    expect(result!.location).toBeUndefined();
  });
});

// ── #2122 PPH4 — hares come from the description 'Hare:' line, not the paren ──

describe("Colorado Springs H3 Calendar — PPH4 description-hare preference (#2122)", () => {
  const csSource = SOURCES.find((s) => s.name === "Colorado Springs H3 Calendar");
  if (!csSource?.config) throw new Error("Colorado Springs H3 Calendar seed config missing");
  const config = csSource.config as Record<string, unknown>;

  it("prefers the mid-line 'Hare: NIPS' over the title parenthetical (#2122)", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "PPH4 Iron Girth #5 (Last Trail for the week)",
        start: { dateTime: "2026-04-25T14:00:00-06:00" },
        description: "P2H4\nIron Girth with your Hare: NIPS\nNo Girth's Birthday party\nBring: whistle, $5",
        status: "confirmed",
      },
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.kennelTags[0]).toBe("pph4");
    expect(result!.runNumber).toBe(5);
    expect(result!.hares).toBe("NIPS");
    expect(result!.title).toContain("Iron Girth #5");
  });

  it("does not mistake a lowercase 'share:' for a hare label (#2122 negative)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "PPH4 Some Trail", description: "Come along and we share: cookies and beer" }),
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
  });

  it("rejects a 'Hare: TBD' placeholder rather than storing it (#2122 negative)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "PPH4 Some Trail", description: "Iron Girth with your Hare: TBD" }),
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
  });

  it("still promotes a real '(Hare Name)' parenthetical when the description has no Hare label (#2122 guard)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "PPH4 Trail (Slippery Nipple)", description: "Come run with us, bring water" }),
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Slippery Nipple");
  });

  it("runs the shared cleanAndFilterHares passes on the capture, e.g. trailing phone (#2122 review)", () => {
    // The old subset-of-replaces did not strip phone numbers; cleanAndFilterHares
    // truncates at a mid-string phone run, so the same-line tail can't persist.
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "PPH4 Some Trail", description: "Hare: Slug 2406185563 CALL for same day" }),
      config,
    );
    expect(result).not.toBeNull();
    expect(result!.hares).toBe("Slug");
  });
});

// ── Quick Win bundle: six GOOGLE_CALENDAR audit bugs ──────────────────────────

describe("Thirstday H3 — empty 'Hares:' label must not capture next-line 'Notes:' (#2213)", () => {
  const source = SOURCES.find((s) => s.name === "Chicagoland Hash Calendar");
  if (!source?.config) throw new Error("Chicagoland Hash Calendar seed config missing");
  const config = source.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it("yields no hare when the description is 'Hares: <br>Notes: <br>…'", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Thirstday H3",
        description:
          'Hares: <br>Notes: <br><br><a href="http://www.chicagoth3.com/">http://www.chicagoth3.com/</a>',
      }),
      config,
    );
    expect(result?.kennelTags[0]).toBe("th3");
    expect(result?.hares).not.toBe("Notes:");
    expect(result?.hares).toBeFalsy();
  });

  it("still captures a real same-line 'Hare: Name' (no #2122 regression)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Thirstday H3", description: "Iron Girth with your Hare: NIPS" }),
      config,
    );
    expect(result?.hares).toBe("NIPS");
  });
});

describe('normalizeGCalDescription — Pandoc inline-math span $ restoration (#2217 LDS H3)', () => {
  it("restores $ from a Pandoc inline-math span cost artifact", () => {
    const { rawDescription, description } = normalizeGCalDescription(
      String.raw`Hash cash: <span class="math inline">\(5 (or \)</span>1 and BYOB)`,
    );
    expect(rawDescription).toContain("$5 (or $1 and BYOB)");
    expect(rawDescription).not.toContain(String.raw`\(`);
    expect(description).toContain("$5 (or $1 and BYOB)");
  });

  it("leaves descriptions without the math-span marker untouched", () => {
    const { rawDescription } = normalizeGCalDescription("Meet at 6pm, $5 hash cash");
    expect(rawDescription).toBe("Meet at 6pm, $5 hash cash");
  });
});

describe("SEH3 — '(special location)' qualifier is not a hare (#2235)", () => {
  const source = SOURCES.find((s) => s.name === "WA Hash Google Calendar");
  if (!source?.config) throw new Error("WA Hash Google Calendar seed config missing");
  const config = source.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it("strips '(special location)' from the title and leaves hares empty", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "South End H3 Happy Hour (special location)",
        location: "8505 S 124th St, Seattle, WA 98178, USA",
        start: { dateTime: "2026-06-25T17:00:00-07:00" },
      }),
      config,
    );
    expect(result?.kennelTags[0]).toBe("seh3-wa");
    expect(result?.hares).not.toBe("special location");
    expect(result?.hares).toBeFalsy();
    expect(result?.title).toBe("South End H3 Happy Hour");
  });

  it("still promotes a real trailing '(Hare Name)' (no paren-hare regression)", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "South End H3 Happy Hour (Just Bob)",
        start: { dateTime: "2026-06-25T17:00:00-07:00" },
      }),
      config,
    );
    expect(result?.hares).toBe("Just Bob");
  });
});

describe("Larryville H3 — location identical to title is dropped (#2231)", () => {
  const source = SOURCES.find((s) => s.name === "Larryville H3 Google Calendar");
  if (!source?.config) throw new Error("Larryville H3 Google Calendar seed config missing");
  const config = source.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it("drops a location that is a verbatim copy of the title", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Juneteenth parade downtown",
        location: "Juneteenth parade downtown",
        start: { dateTime: "2026-06-20T14:00:00-05:00" },
      }),
      config,
    );
    expect(result?.kennelTags[0]).toBe("lh3-ks");
    expect(result?.title).toBe("Juneteenth parade downtown");
    expect(result?.location).toBeUndefined();
  });

  it("keeps a real address location", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "LH3 #687 - Dumpster Diving",
        location: "The Wheel, 507 W 14th St, Lawrence, KS 66044, USA",
        start: { dateTime: "2026-06-27T14:00:00-05:00" },
      }),
      config,
    );
    expect(result?.location).toContain("507 W 14th St");
  });
});

describe("Kimchi — bare 'Kimchi #' placeholder gets a readable default title (#2218)", () => {
  const source = SOURCES.find((s) => s.name === "Colorado Springs H3 Calendar");
  if (!source?.config) throw new Error("Colorado Springs H3 Calendar seed config missing");
  const config = source.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  it.each([
    ["Kimchi #", "Kimchi H3 Trail", "bare placeholder master"],
    ["Kimchi", "Kimchi H3 Trail", "bare kennel name"],
    ["Kimchi #606", "Kimchi H3 Trail #606", "bare numbered run"],
  ])("title %j → %j (%s)", (summary, expectedTitle) => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary, start: { dateTime: "2026-06-20T14:00:00-06:00" } }),
      config,
    );
    expect(result?.kennelTags[0]).toBe("kimchi-h3");
    expect(result?.title).toBe(expectedTitle);
  });

  it("leaves a themed Kimchi title untouched", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({
        summary: "Kimchi #608: Kentucky Derby Hash",
        start: { dateTime: "2026-06-20T14:00:00-06:00" },
      }),
      config,
    );
    expect(result?.title).toBe("Kimchi #608: Kentucky Derby Hash");
  });
});

describe("Salem H3 — all-day events admitted, placeholder stubs skipped (#2209)", () => {
  const source = SOURCES.find((s) => s.name === "Salem H3 Calendar");
  if (!source?.config) throw new Error("Salem H3 Calendar seed config missing");
  const config = source.config as Parameters<typeof buildRawEventFromGCalItem>[1];
  const skipOpts = { compiledSkipPatterns: compilePatterns(config?.skipPatterns ?? [], "i") };

  it("admits an all-day named trail", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "🌤️SalemH3 Solstice Hash", start: { date: "2026-06-20" }, status: "confirmed" },
      config,
      skipOpts,
    );
    expect(result).not.toBeNull();
    expect(result?.kennelTags[0]).toBe("salemh3");
    expect(result?.date).toBe("2026-06-20");
  });

  it("skips the recurring 'SalemH3 Placeholder' stubs", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "🐇SalemH3 Placeholder (1st & 3rd Saturdays)",
        start: { date: "2026-07-04" },
        status: "confirmed",
      },
      config,
      skipOpts,
    );
    expect(result).toBeNull();
  });
});

// ── #2349 / #2351 Stuttgart SH3 / FM run-prefix leak + no-# run number ──

describe("Stuttgart SH3/FM run-prefix strip + summary run number (#2349/#2351)", () => {
  // Inline-compiled equivalents of the seed config's summaryRunNumberPatterns +
  // titleStripPatterns (the production fetch path compiles these from config and
  // passes them in the options bag).
  const opts = {
    compiledSummaryRunNumberPatterns: [/^SH3\s*(?:#\s*)?(\d{2,4})\b/i],
    compiledTitleStripPatterns: [/^SH3\s*(?:#\s*)?\d+\s*(?:-\s*)?/i, /^FM\s*(?:#\s*)?\d+\s*(?:-\s*)?/i],
  };
  const config = { defaultKennelTag: "sh3-de" };
  const build = (summary: string) =>
    buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-04-15T19:00:00+02:00" }, status: "confirmed" },
      config,
      opts,
    );

  it.each([
    // [summary, expected runNumber, expected title]
    ["SH3 #859 Fit Squirter", 859, "Fit Squirter"],   // "#" form: shared parser + prefix strip
    ["SH3 871 Anni Tua", 871, "Anni Tua"],             // no-# form: summary pattern + prefix strip
    ["SH3 # 874", 874, undefined],                     // bare run → title cleared → default/merge synth
  ])("strips the SH3 prefix and extracts the run from %j", (summary, run, title) => {
    const r = build(summary);
    expect(r?.runNumber).toBe(run);
    expect(r?.title || undefined).toBe(title);
  });

  it("strips the FM run prefix, keeping the theme (#2351)", () => {
    const r = build("FM #179 - Motel Six");
    expect(r?.runNumber).toBe(179);
    expect(r?.title).toBe("Motel Six");
  });

  it("the Stuttgart seed source carries the run/strip config", () => {
    const cfg = (SOURCES.find((s) => s.name === "Stuttgart H3 Google Calendar")?.config ?? {}) as {
      summaryRunNumberPatterns?: string[];
      titleStripPatterns?: string[];
    };
    expect(cfg.summaryRunNumberPatterns?.length).toBeGreaterThan(0);
    expect(cfg.titleStripPatterns?.length).toBeGreaterThan(0);
  });
});

// ── #2388 Surf City admits all-day events (Wharf to Barf weekend) ──

describe("Surf City all-day events (#2388)", () => {
  it("the Surf City seed source opts into all-day events", () => {
    const cfg = (SOURCES.find((s) => s.name === "Surf City H3 Google Calendar")?.config ?? {}) as {
      includeAllDayEvents?: boolean;
    };
    expect(cfg.includeAllDayEvents).toBe(true);
  });

  it("admits an all-day event when includeAllDayEvents is set", () => {
    const r = buildRawEventFromGCalItem(
      { summary: "Surf City Hash 1424 - Wharf to Barf Pub Crawl", start: { date: "2026-07-24" }, status: "confirmed" },
      { defaultKennelTag: "sch3-ca", includeAllDayEvents: true },
    );
    expect(r).not.toBeNull();
    expect(r?.date).toBe("2026-07-24");
    expect(r?.startTime).toBeUndefined();
  });

  it("still drops the all-day event without the opt-in (regression guard)", () => {
    const r = buildRawEventFromGCalItem(
      { summary: "Surf City Hash 1424 - Wharf to Barf Pub Crawl", start: { date: "2026-07-24" }, status: "confirmed" },
      { defaultKennelTag: "sch3-ca" },
    );
    expect(r).toBeNull();
  });
});

// ── #2534 BAH3 — hare names in the summary stripped out of the title ──

describe("Baltimore Annapolis GCal — hare names stripped from title (#2534)", () => {
  const src = SOURCES.find((s) => s.name === "Baltimore Annapolis GCal");
  if (!src?.config) throw new Error("Baltimore Annapolis GCal seed config missing");
  const config = src.config as Parameters<typeof buildRawEventFromGCalItem>[1] & { titleHarePattern: string };
  const compiledTitleHarePatterns = compilePatterns([config.titleHarePattern], "i");

  it("strips the post-dash hare span; hares come from the description Hares: line", () => {
    const result = buildRawEventFromGCalItem(
      {
        summary: "BAH3 #2034 - Dud, G-Spotify, Chia Head",
        description: "BAH3 Trail #2034 – Red, White, and Blue (Balls)\nHares: Chia Head, G-Spotify, Dude w/o the e\nStart: 7:00 PM",
        start: { dateTime: "2026-07-05T19:00:00-04:00" },
        status: "confirmed",
      },
      config,
      { compiledTitleHarePatterns },
    );
    expect(result?.kennelTags).toEqual(["bah3"]);
    // Title must NOT be the hare list any more.
    expect(result?.title ?? "").not.toMatch(/Chia Head|G-Spotify|Dud/);
    // Hares are preserved from the description.
    expect(result?.hares).toContain("Chia Head");
  });

  it("keeps a dash-less BAH3 tour title intact (no over-strip)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "TOUR DUH HASH: MVH3", start: { dateTime: "2026-08-01T14:00:00-04:00" }, status: "confirmed" },
      config,
      { compiledTitleHarePatterns },
    );
    expect(result?.kennelTags).toEqual(["bah3"]);
    expect(result?.title).toBe("TOUR DUH HASH: MVH3");
  });
});

// ── Multi-day all-day events → inclusive endDate (Codex follow-up on #2607) ──

describe("buildRawEventFromGCalItem — multi-day all-day endDate", () => {
  const config = { defaultKennelTag: "t3h3", includeAllDayEvents: true };

  it("emits an inclusive endDate for a multi-day all-day event (GCal DTEND is exclusive)", () => {
    // "T3H3 Pink Dress!" weekend: DTSTART;VALUE=DATE:20261002 / DTEND;VALUE=DATE:20261005.
    const result = buildRawEventFromGCalItem(
      { summary: "T3H3 Pink Dress!", start: { date: "2026-10-02" }, end: { date: "2026-10-05" }, status: "confirmed" },
      config,
    );
    expect(result?.date).toBe("2026-10-02");
    expect(result?.endDate).toBe("2026-10-04"); // 2026-10-05 exclusive − 1 day
  });

  it("does NOT emit endDate for a single-day all-day event (regression guard)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "T3H3 One-Day Special", start: { date: "2026-10-02" }, end: { date: "2026-10-03" }, status: "confirmed" },
      config,
    );
    expect(result?.date).toBe("2026-10-02");
    expect(result?.endDate).toBeUndefined();
  });

  it("does NOT emit endDate for an all-day event with no end", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "T3H3 No-End", start: { date: "2026-10-02" }, status: "confirmed" },
      config,
    );
    expect(result?.endDate).toBeUndefined();
  });

  it("does NOT emit endDate for a timed event that crosses midnight (overnight run, not multi-day)", () => {
    const result = buildRawEventFromGCalItem(
      { summary: "T3H3 #500", start: { dateTime: "2026-10-02T20:00:00-05:00" }, end: { dateTime: "2026-10-03T01:00:00-05:00" }, status: "confirmed" },
      config,
    );
    expect(result?.date).toBe("2026-10-02");
    expect(result?.endDate).toBeUndefined();
  });
});

// ── WS4 calendar-feed leaks (2026-11-12) — run against the real seed configs ──
describe("WS4 calendar-feed leaks", () => {
  type SeedConfig = {
    titleHarePattern?: string | string[];
    titleStripPatterns?: string[];
    titleLocationPattern?: string | string[];
    kennelPatterns?: [string, string | string[]][];
  } & Record<string, unknown>;
  function seedConfig(name: string): SeedConfig {
    const source = SOURCES.find((s) => s.name === name);
    if (!source) throw new Error(`missing seed source ${name}`);
    return source.config as SeedConfig;
  }
  const asArray = (p: string | string[] | undefined) => (p === undefined ? [] : Array.isArray(p) ? p : [p]);
  function build(item: Record<string, unknown>, config: SeedConfig) {
    return buildRawEventFromGCalItem(testGCalEvent(item), config as never, {
      compiledTitleHarePatterns: compilePatterns(asArray(config.titleHarePattern), "i"),
      compiledTitleStripPatterns: compilePatterns(config.titleStripPatterns ?? [], "i"),
      compiledTitleLocationPatterns: compilePatterns(asArray(config.titleLocationPattern), "i"),
    });
  }

  describe("Devon Lunatics 'vytbc' placeholder", () => {
    const config = seedConfig("Devon Lunatics H3 Google Calendar");
    it.each([
      ["Devon Lunatics H3 - vytbc - AGPU", "AGPU", undefined],
      ["Devon Lunatics H3 - vytbc - Buzby & Night Screecher", "Devon Lunatics H3", "Buzby & Night Screecher"],
      ["Devon Lunatics H3 - vytbc", "Devon Lunatics H3", undefined],
      ["Devon Lunatics H3 - Christmas Party - Chez Buzby & Night Screecher", "Christmas Party - Chez Buzby & Night Screecher", undefined],
    ])("%s", (summary, title, hares) => {
      const e = build({ summary }, config);
      expect(e?.title).toBe(title);
      expect(e?.hares).toBe(hares);
    });
  });

  describe("Isca H3 hares and shortlink venues (#2910)", () => {
    const config = seedConfig("Isca H3 Google Calendar");
    it.each([
      ["Isca H3 - 1600th! Holman Way CP, Topsham. Hares: Adonis & Buzby", "1600th! Holman Way CP, Topsham", "Adonis & Buzby"],
      ["Isca H3 - Chudleigh CP. Chardonnay.", "Chudleigh CP", "Chardonnay"],
      ["Isca H3 - The Old Rydon Inn, Kingsteignton. Wide and Tight. Tight's birthday!", "The Old Rydon Inn, Kingsteignton. Tight's birthday!", "Wide and Tight"],
      ["Isca H3 - Clyst St Mary car park - Buzby & Night Screecher", "Clyst St Mary car park", "Buzby & Night Screecher"],
      ["Isca H3 - Four Firs, Woodbury Common - Hare Mad Max", "Four Firs, Woodbury Common", "Mad Max"],
      // Themes after the venue are not hares.
      ["Isca H3 - The Lord Nelson, Topsham. Christmas party!", "The Lord Nelson, Topsham. Christmas party!", undefined],
      ["Isca H3 - Haven Banks 3 CP, Exeter Quay. Drop Off's 30th.", "Haven Banks 3 CP, Exeter Quay. Drop Off's 30th", undefined],
      ["Isca H3 - Hare and Hounds, Putts Corner", "Hare and Hounds, Putts Corner", undefined],
    ])("%s", (summary, title, hares) => {
      const e = build({ summary, description: "Website: www.iscah3.uk" }, config);
      expect(e?.title).toBe(title);
      expect(e?.hares).toBe(hares);
    });

    it("labels a shortlink-only LOCATION with the title's venue and keeps the link", () => {
      const e = build({
        summary: "Isca H3 - Magelake Hall CP, Uffculme. Meaty Whore.",
        location: "https://maps.app.goo.gl/yNxTHEf9QBqfGgNn8",
      }, config);
      expect(e?.title).toBe("Magelake Hall CP, Uffculme");
      expect(e?.location).toBe("Magelake Hall CP, Uffculme");
      expect(e?.locationUrl).toBe("https://maps.app.goo.gl/yNxTHEf9QBqfGgNn8");
      expect(e?.hares).toBe("Meaty Whore");
    });

    it("leaves a structured LOCATION alone and never fills an empty one from the title", () => {
      const real = build({ summary: "Isca H3 - Chudleigh CP. Chardonnay.", location: "Chudleigh Car Park, Chudleigh, Newton Abbot, UK" }, config);
      expect(real?.location).toBe("Chudleigh Car Park, Chudleigh, Newton Abbot, UK");
      const none = build({ summary: "Isca H3 - Sandford Orchards. Woody." }, config);
      expect(none?.location).toBeUndefined();
    });

    it("titles an empty placeholder row with the default, not the description boilerplate", () => {
      expect(build({ summary: "Isca H3 - ", description: "Website: www.iscah3.uk" }, config)?.title).toBe("Isca H3 Trail");
    });
  });

  it.each(["See calendar details", "See details", "see event details", "See below"])(
    "drops a '%s' LOCATION pointer (LDS H3)",
    (location) => {
      const e = buildRawEventFromGCalItem(
        testGCalEvent({ summary: "LDS #700", location, description: "Hare: TBD\nWhere: TBD" }),
        { defaultKennelTag: "lds-h3" },
      );
      expect(e?.location).toBeUndefined();
      expect(e?.locationUrl).toBeUndefined();
    },
  );

  it("keeps a real venue that starts with 'See'", () => {
    const e = buildRawEventFromGCalItem(testGCalEvent({ summary: "Trail", location: "Seeburg Park, 1 Main St" }), { defaultKennelTag: "x" });
    expect(e?.location).toBe("Seeburg Park, 1 Main St");
  });

  it("turns a literal <br> in SUMMARY into a space and routes the Humpin Hash to its own kennel", () => {
    const config = seedConfig("Hill Country H3 Google Calendar");
    const opts = { compiledKennelPatterns: compileKennelPatterns(config.kennelPatterns ?? []) };
    const humpin = buildRawEventFromGCalItem(testGCalEvent({ summary: "HOTH3 <br>Humpin Hash<br>Oh the weather outside is frightful..." }), config as never, opts);
    expect(humpin?.kennelTags).toEqual(["hoth3-humpin"]);
    expect(humpin?.title).toBe("HOTH3 Humpin Hash Oh the weather outside is frightful...");
    const fullMoon = buildRawEventFromGCalItem(testGCalEvent({ summary: "Heart of Texas H3 Beaver Fool Moon Trail #505" }), config as never, opts);
    expect(fullMoon?.kennelTags).toEqual(["hoth3"]);
  });
});

// ── Hares and venues read from GCal descriptions (#2995, #3059, #3120, #3124, #3157) ──

describe("hares and venues from GCal descriptions", () => {
  const seedConfig = (name: string) => {
    const source = SOURCES.find((s) => s.name === name);
    if (!source?.config) throw new Error(`${name} seed config missing`);
    return source.config as Parameters<typeof buildRawEventFromGCalItem>[1];
  };
  // The fetch loop compiles a source's harePatterns once; do the same here.
  const event = (name: string, item: Partial<Parameters<typeof buildRawEventFromGCalItem>[0]>) => {
    const config = seedConfig(name);
    const harePatterns = (config as { harePatterns?: string[] } | null)?.harePatterns;
    return buildRawEventFromGCalItem(
      { start: { dateTime: "2026-11-21T14:00:00-05:00" }, status: "confirmed", summary: "", ...item },
      config,
      harePatterns ? { compiledHarePatterns: compilePatterns(harePatterns) } : {},
    );
  };

  it("#3157 BAH3: reads the venue from a curly-apostrophe De’erections line", () => {
    const result = event("Baltimore Annapolis GCal", {
      summary: "BAH3 #2058 - NEC",
      description:
        "BAH3 Trail 2058\nDe’erections: Get thee to Two Rivers Elementary School, 2754 Conway Road, Odenton MD 21113, park and hash\nHares: NEC",
    });
    expect(result?.location).toBe("Two Rivers Elementary School, 2754 Conway Road, Odenton MD 21113");
  });

  it("#3157: takes the description venue when LOCATION is only a maps link, keeping the link as the pin", () => {
    const result = event("Baltimore Annapolis GCal", {
      summary: "BAH3 #2027 - Dog Mom's Day",
      location: "https://maps.app.goo.gl/Wjo2fHouJUZgixXU6",
      description: "When: 10 May\nWhere: 301 Watkins Park Dr, Upper Marlboro, MD 20774\nHares: Ernest Whoringway",
    });
    expect(result?.location).toBe("301 Watkins Park Dr, Upper Marlboro, MD 20774");
    expect(result?.locationUrl).toBe("https://maps.app.goo.gl/Wjo2fHouJUZgixXU6");
  });

  it("#3157: trims a doubled colon and a sentence carried onto the next line", () => {
    const result = event("Baltimore Annapolis GCal", {
      summary: "BAH3 #2020",
      location: "https://maps.app.goo.gl/abc123",
      description: "De'erections: : Get thee to Hawkins Rd in Crownsville MD, specifically\n\nParking area for Bacon Ridge",
    });
    expect(result?.location).toBe("Hawkins Rd in Crownsville MD");
  });

  it("drops a start-time clause from a description venue", () => {
    expect(extractLocationFromDescription("Where: Bottom of the Rising Main Stairs at 2 pm, 2:30 one-out."))
      .toBe("Bottom of the Rising Main Stairs");
  });

  it("#3124 ABQ: splits a 'Venue (maps link)' LOCATION into the venue and its pin", () => {
    const result = event("ABQ H3 Google Calendar", {
      summary: "Doggy Style Trail!",
      location: "Montgomery Park (https://maps.app.goo.gl/KT3Ku8dFiBg54tuc8)",
      description: "Hares: MotherTrucker & Just Shawn",
    });
    expect(result?.location).toBe("Montgomery Park");
    expect(result?.locationUrl).toBe("https://maps.app.goo.gl/KT3Ku8dFiBg54tuc8");
  });

  it("#2995 HCH3: keeps the hash name 'Looking for Ass'", () => {
    const result = event("Hill Country H3 Google Calendar", {
      summary: "Hill Country H3 Trail #753 WARNO",
      description: "Hares: Looking for Ass\n\nStart Point: the parking lot closest to the park",
    });
    expect(result?.hares).toBe("Looking for Ass");
  });

  it("#3120 DeMon: reads 'Wolves - <names>' and a 'HARES:' line", () => {
    const wolves = event("DeMon H3 Google Calendar", {
      summary: "The Luteal Moon Hash",
      description: "TRAIL\n\nRunners 4 miles · Walkers 3 miles\n\nWolves - Harry Squatter & The Jugglenut\n\n$10 HC",
    });
    expect(wolves?.hares).toBe("Harry Squatter & The Jugglenut");
    const hares = event("DeMon H3 Google Calendar", {
      summary: "DeMon H3 Trail #11",
      description: "HARES: Phil Connors aka Ring Around the Russell",
    });
    expect(hares?.hares).toBe("Phil Connors aka Ring Around the Russell");
  });

  it("#3059 PPH4: a bare 'PPH4' summary keeps the default title, and the hare comes from the sentence", () => {
    const result = event("Colorado Springs H3 Calendar", {
      summary: "PPH4",
      description: "Our great hare Vibrator will take you down a great trail!\nSaturday 2 PM\nLocation: Solution Tavern",
    });
    expect(result?.kennelTags[0]).toBe("pph4");
    expect(result?.title).toBe("PPH4 Trail");
    expect(result?.hares).toBe("Vibrator");
  });
});

// ── Run numbers and titles (#2993, #2994, #3155) ──

describe("clearTemplateRunNumbers (#2994)", () => {
  const ev = (date: string, over: Partial<RawEventData>): RawEventData => ({
    date, kennelTags: ["hch3"], title: "Hill Country H3 Trail #760 WARNO", runNumber: 760, hares: "???",
    recurringSeriesId: "series-760", ...over,
  });

  it("clears a run number a placeholder series repeats, and takes it out of the title", () => {
    const events = [
      ev("2027-02-20", {}), ev("2027-03-06", { hares: "Hare TBD" }), ev("2027-03-20", { hares: "TBD" }),
      ev("2027-04-03", { hares: "Hares: TBD" }),
    ];
    expect(clearTemplateRunNumbers(events)).toBe(4);
    for (const e of events) expect(e).toMatchObject({ runNumber: null, title: "Hill Country H3 Trail WARNO" });
  });

  it("takes only the cleared number out of the title, with or without '#'", () => {
    const events = [
      ev("2027-02-20", { title: "Trail #760: WARNO #2 of 3" }),
      ev("2027-03-06", { title: "#760" }),
      ev("2027-03-20", { title: "Hill Country H3 Trail 760 WARNO (760.5 km, 7600 ft, Run760)" }),
    ];
    expect(clearTemplateRunNumbers(events)).toBe(3);
    expect(events.map((e) => e.title)).toEqual([
      "Trail: WARNO #2 of 3",
      undefined,
      "Hill Country H3 Trail WARNO (760.5 km, 7600 ft, Run760)",
    ]);
  });

  it("keeps the number on a one-off event, a real or unlisted hare, a single instance or a same-date duplicate", () => {
    const oneOff = ev("2027-02-06", { recurringSeriesId: undefined, hares: "Miss Management" });
    const realHare = ev("2027-02-20", { hares: "Shaft" });
    const noHareListed = ev("2027-03-20", { hares: undefined, title: "Trail #760 - Onesie Trail" });
    const placeholder = ev("2027-03-06", {});
    const single = ev("2027-04-03", { runNumber: 761, recurringSeriesId: "other" });
    const sameDayA = ev("2027-05-01", { runNumber: 770, recurringSeriesId: "dup" });
    const sameDayB = ev("2027-05-01", { runNumber: 770, recurringSeriesId: "dup" });
    const events = [oneOff, realHare, noHareListed, placeholder, single, sameDayA, sameDayB];
    expect(clearTemplateRunNumbers(events)).toBe(1);
    expect(placeholder.runNumber).toBeNull();
    // "Trail #760 - NEED A HARE": the call is off the title by now, so the caller passes the set.
    expect(clearTemplateRunNumbers([ev("2027-02-20", { hares: undefined }), noHareListed], new WeakSet([noHareListed]))).toBe(1);
    expect(noHareListed.runNumber).toBeNull();
    noHareListed.runNumber = 760;
    for (const e of [oneOff, realHare, noHareListed, single, sameDayA, sameDayB]) expect(typeof e.runNumber).toBe("number");
  });
});

describe("seed title and run-number patterns: HCH3 (#2993) and B3H4 (#3155)", () => {
  const configOf = (name: string) => SOURCES.find((s) => s.name === name)?.config as Record<string, string[]>;

  it.each([
    ["Hill Country H3 Trail 650 WARNO", 650],
    ["Hill Country H3 Trail 649 WARNO 'The Formal' or Black Dress", 649],
    ["Hill Country H3 Trail 399.1", undefined],
  ])("reads HCH3's run number from %j", (summary, run) => {
    expect(extractRunNumber(summary, undefined, undefined, compilePatterns(configOf("Hill Country H3 Google Calendar").summaryRunNumberPatterns, "i")))
      .toBe(run);
  });

  it.each([
    ["Ballbuster H4 : no snow trail", "no snow trail"],
    ["Ballbuster H4: QMQ's Hash to Splash", "QMQ's Hash to Splash"],
    ["Ballbuster H4 - House and bar crawl trail!", "House and bar crawl trail!"],
    ["The Taco BellBuster (Ballbuster H4)", "The Taco BellBuster"],
    ["Ballbuster H4 Trail", "Ballbuster H4 Trail"],
    ["BH3: Full Moon run", "Full Moon run"],
  ])("strips the kennel name from the Boston title %j", (summary, title) => {
    const stripped = compilePatterns(configOf("Boston Hash Calendar").titleStripPatterns, "i")
      .reduce((t, re) => t.replace(re, "").trim(), summary);
    expect(stripped).toBe(title);
  });
});

// ── ABQ H3 Google Calendar — Type / Length / Friendliness / On After template (#3126) ──

describe("ABQ H3 Google Calendar — template fields (#3126)", () => {
  const abqSource = SOURCES.find((s) => s.name === "ABQ H3 Google Calendar");
  if (!abqSource?.config) throw new Error("ABQ H3 Google Calendar seed config missing");
  const config = abqSource.config as Parameters<typeof buildRawEventFromGCalItem>[1];

  const SATURDAY_BODY =
    "<strong>Hares:</strong> MotherTrucker & Just Shawn \n<strong>What:</strong> Bring your doggies!\n<strong>Type:</strong> A-A\n<strong>Length:</strong> About 4 miles\n<strong>Beer Stops:</strong>\n<strong>Friendliness:</strong> Largely shiggy-free, dog friendly; coitus trophies at your own risk.\n<strong>What to Bring:</strong> whistles, $5 hash cash, virgins, vessels, etc.\n<strong>On After:</strong> Canteen\n2381 Aztec Rd NE\nAlbuquerque, NM 87107";
  const saturday = {
    summary: "Doggy Style Trail!",
    description: SATURDAY_BODY,
    start: { dateTime: "2026-11-21T13:00:00-07:00" },
    end: { dateTime: "2026-11-21T16:00:00-07:00" },
    status: "confirmed",
  };

  it("opts ABQ in through the seed config", () => {
    expect((config as { readTemplateFields?: boolean }).readTemplateFields).toBe(true);
  });

  it("maps the template lines onto the event and leaves the description whole", () => {
    const event = buildRawEventFromGCalItem(saturday, config);
    expect(event).toMatchObject({
      kennelTags: ["abqh3"],
      startTime: "13:00",
      cost: "$5",
      trailType: "A-A",
      trailLengthText: "About 4 miles",
      trailLengthMinMiles: 4,
      trailLengthMaxMiles: 4,
      difficulty: null,
      dogFriendly: true,
      onAfter: "Canteen, 2381 Aztec Rd NE, Albuquerque, NM 87107",
    });
    expect(event?.description).toContain("Beer Stops:");
    expect(event?.description).toContain("What to Bring:");
    expect(event?.description).toContain("On After: Canteen\n2381 Aztec Rd NE");
  });

  it("emits none of the template keys without the opt-in, so other calendars keep their fingerprints", () => {
    const event = buildRawEventFromGCalItem(saturday, { ...config, readTemplateFields: undefined } as typeof config);
    for (const key of ["trailType", "trailLengthText", "trailLengthMinMiles", "trailLengthMaxMiles", "difficulty", "dogFriendly", "onAfter"]) {
      expect(event).not.toHaveProperty(key);
    }
  });

  it("emits none of them for a Tuesday social whose description has no template", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "Celebrate Loudly It's Tuesday!",
        description: "Hares: TBD\nMeet at the usual spot",
        start: { date: "2026-12-08" },
        end: { date: "2026-12-09" },
        status: "confirmed",
      },
      config,
    );
    expect(event).toBeTruthy();
    for (const key of ["trailType", "trailLengthText", "trailLengthMinMiles", "trailLengthMaxMiles", "difficulty", "dogFriendly", "onAfter"]) {
      expect(event).not.toHaveProperty(key);
    }
  });

  it("clears a value the hares blanked, instead of keeping the old one", () => {
    const event = buildRawEventFromGCalItem(
      { ...saturday, description: `${SATURDAY_BODY.split("<strong>On After:</strong>")[0]}<strong>On After:</strong> TBD` },
      config,
    );
    expect(event?.onAfter).toBeNull();
    expect(event?.trailType).toBe("A-A");
  });
});


// ── December 2026 GCal defect batch ──

describe("GoogleCalendarAdapter — cancelled runs", () => {
  it("drops a cancelled entry at build time (#3280, #3291)", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "C2H3 Cherry City", description: "CANCELLED", start: { date: "2026-08-15" }, status: "confirmed" },
      { defaultKennelTag: "cch3-or", includeAllDayEvents: true },
    );
    expect(event).toBeNull();
  });

  const start = { dateTime: "2026-12-19T14:00:00-08:00" };
  const link = "https://www.google.com/calendar/event?eid=abc123";
  const config = {
    defaultKennelTag: "sh3-wa",
    kennelPatterns: [["Rain City|RCH3", "rch3-wa"]],
  };
  const fetchItems = async (items: object[], sourceConfig: object = config) => {
    let result: Awaited<ReturnType<typeof RECOVERY_ADAPTER.fetch>> | undefined;
    await withApiKey(async () => {
      const spy = mockTwoCalls({ items }, { items: [] });
      try {
        result = await RECOVERY_ADAPTER.fetch(makeRecoverySource(sourceConfig), { days: 90 });
      } finally {
        spy.mockRestore();
      }
    });
    return result!;
  };

  it("reports an entry retitled as cancelled, the only one listed, without an error", async () => {
    const result = await fetchItems([
      { id: "a", status: "confirmed", summary: "RCH3 (CANCELED)", start, htmlLink: link },
    ]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.cancelledRuns).toEqual([
      { date: "2026-12-19", kennelTags: ["rch3-wa"], startTime: "14:00", sourceUrl: link },
    ]);
  });

  it("still reports it when the new title no longer names a kennel", async () => {
    const result = await fetchItems(
      [{ id: "a", status: "confirmed", summary: "Cancelled", start, htmlLink: link }],
      { ...config, strictKennelRouting: true },
    );
    expect(result.cancelledRuns).toEqual([expect.objectContaining({ kennelTags: [], sourceUrl: link })]);
  });

  it("doesn't report a deleted entry (Google's status \"cancelled\")", async () => {
    const result = await fetchItems([
      { id: "a", status: "cancelled", summary: "RCH3 #500", start, htmlLink: link },
    ]);
    expect(result.events).toEqual([]);
    expect(result.cancelledRuns).toEqual([]);
  });
});

describe("extractRunDescriptorTheme — vacant slot (#3297)", () => {
  it.each(["Run #2426 vacant", "Run #2427 - Vacant", "Run #2428 TBD"])("%j has no theme", (summary) => {
    expect(extractRunDescriptorTheme(summary)).toBe("");
  });
});

describe("extractLooseTimeFromDescription (#3287, #3292, #3401)", () => {
  it.each<[string, string | undefined]>([
    ["When: 18:30, 07 August 2025", "18:30"],
    ["Time: 12:30, Hares off at 1", "12:30"],
    ["Time:12:30 Hares off at 1:00", "12:30"],
    ["🕒 Time: Meet @ 12:30", "12:30"],
    ["Meet up at 2pm in Beaverton. Hares away 30 minutes later.", "14:00"],
    ["When: Gather 6pm, hares away 6:45", "18:00"],
    ["Time: 1300 (1PM for non military)", "13:00"],
    ["Trail Saturday at Noon. ~3.69 shitty miles", "12:00"],
    ["When: Sunday June 15th, High Noon", "12:00"],
    // A range shares its am/pm: the start is the first number.
    ["When: 6-9pm November 21, 2024", "18:00"],
    ["Time: 6 to 10 PM", "18:00"],
    ["When: 11-1pm brunch", "11:00"],
    // 12 opens its half: "10-12pm" starts at 10am, "11-12am" at 11pm.
    ["Time: 10-12pm", "10:00"],
    ["Time: 11-12am", "23:00"],
    ["Time: 12-2pm", "12:00"],
    // A labelled line with no time is passed over.
    ["Start: Sprague High School\nMeet: 9:45am", "09:45"],
    // Unreadable: no am/pm, and an hour under 12.
    ["When: Aug 21st 6:30 meet up 7ish hares away", undefined],
    // No label at all.
    ["~6:30pm hare away", undefined],
    // A time token never starts inside a longer number.
    ["Start: Room 112am", undefined],
    // A closing or ending time is not a start (AH3 #1838).
    ["Start Notes: Park closes at 7pm.", undefined],
    ["Start: lot closes at10pm", undefined],
    ["Start: park closes: 7pm", undefined],
    ["When: From right now until 8pm on Tuesday", undefined],
    ["Time: open till Sunday at Noon", undefined],
    ["Start: park is closed 6-7pm", undefined],
    ["The parking lot closes at noon, so run fast!", undefined],
    // A later line, or an earlier time on the same line, still counts.
    ["Start Notes: Park closes at 7pm.\nMeet: 3pm", "15:00"],
    ["Start: 6pm, park closes at 9pm", "18:00"],
    ["Closes at noon Friday. Trail Saturday at noon.", "12:00"],
    // Not closing times: an arrival deadline, a venue name, a new clause.
    ["Gather by 6:30pm", "18:30"],
    ["Start: Mile End 7pm", "19:00"],
    ["Time: doors closed, 7pm start", "19:00"],
  ])("%j → %j", (description, expected) => {
    expect(extractTimeFromDescription(description) ?? extractLooseTimeFromDescription(description)).toBe(expected);
  });

  it("comes after a source's defaultStartTime", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "EWH3 #1500", description: "BBQ at noon after the trail", start: { date: "2026-06-06" }, end: { date: "2026-06-07" }, status: "confirmed" },
      { defaultKennelTag: "ewh3", includeAllDayEvents: true, defaultStartTime: "18:45" },
    );
    expect(event?.startTime).toBe("18:45");
  });

  it("gives the AH3 #1838 campout no start from its park's closing time", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "AH3 #1838 - Bellows Field Beach Park - Memorial Day Campout",
        description: "Saturday: 3pm - Aloha H3 run #1838\nStart Notes: Park closes at 7pm.",
        start: { date: "2026-05-22" },
        end: { date: "2026-05-25" },
        status: "confirmed",
      },
      { defaultKennelTag: "ah3-hi", includeNumberedAllDayEvents: true, includeAllDayEvents: true },
    );
    expect(event).not.toBeNull();
    expect(event?.startTime).toBeUndefined();
  });

  it("fills an all-day entry with no defaultStartTime", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "C2H3 + NSDH3", description: "Trail Saturday at Noon.", start: { date: "2026-09-19" }, end: { date: "2026-09-20" }, status: "confirmed" },
      { defaultKennelTag: "cch3-or", includeAllDayEvents: true },
    );
    expect(event?.startTime).toBe("12:00");
  });
});

describe("extractCostFromDescription — label and payment variants (#3289)", () => {
  it.each<[string, string | undefined]>([
    ["💰 HASH CASH: $5", "$5"],
    ["Hash Cash $7 (because soup)", "$7"],
    ["Hash Cash: $40 — Venmo @somehandle (Some Person)", "$40"],
    ["**Hash Cash:** $5 cash or via PayPal", "$5 cash or via PayPal"],
    ["Hash Cash: $5 cash or Venmo", "$5 cash or Venmo"],
  ])("%j → %j", (description, expected) => {
    expect(extractCostFromDescription(description)).toBe(expected);
  });
});

describe("extractLocationFromDescription — venue lines (#3234, #3401)", () => {
  it("reads a venue several blank lines below the label when asked", () => {
    const description = "Where:\n\n\n\nStart is Rothwood Park/Greenway Trailhead\n23110 Fox Hunt Dr, Spring, TX 77389";
    expect(extractLocationFromDescription(description, { venueBelowBlankLines: true })).toBe("Rothwood Park/Greenway Trailhead");
  });

  it("does not look past blank lines by default", () => {
    const description = "Where:\n\n\nIf you are coming to the run:";
    expect(extractLocationFromDescription(description)).toBeUndefined();
  });

  it("drops a label typed twice", () => {
    expect(extractLocationFromDescription("Where:\n\nWhere: Burger King", { venueBelowBlankLines: true })).toBe("Burger King");
  });

  it("drops a lead-in and a trailing prose clause", () => {
    const description = "Where: Starting at Denny park, 100 Dexter Ave N and making our way through a carefully curated route that Cunty definitely scouted";
    expect(extractLocationFromDescription(description)).toBe("Denny park, 100 Dexter Ave N");
  });

  it("keeps a capitalised 'and …ing' that is part of the name", () => {
    expect(extractLocationFromDescription("Where: Fremont Bar and Brewing Co")).toBe("Fremont Bar and Brewing Co");
  });
});

describe("buildRawEventFromGCalItem — venue under coordinate-only LOCATION (#3234)", () => {
  it("takes the description venue and the street line under it", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "Brass Monkey H3#439 Save a Horse",
        location: "30.101324811537269, -95.4894281666410269",
        description: "Where:\n\n\n\nStart is Rothwood Park/Greenway Trailhead\n23110 Fox Hunt Dr, Spring, TX 77389\n\nHares: Somebody",
        start: { dateTime: "2026-11-21T14:00:00-06:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "bmh3-tx" },
    );
    expect(event?.location).toBe("Rothwood Park/Greenway Trailhead");
    expect(event?.locationStreet).toBe("23110 Fox Hunt Dr, Spring, TX 77389");
  });

  it("finds the street under a 'Starting at … and making our way' venue (#3401)", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "CUNTh H3 - Beer Lover's hash",
        location: "47.6195, -122.3460",
        description: "Where: Starting at Denny park, 100 Dexter Ave N and making our way through a carefully curated route\n100 Dexter Ave N, Seattle, WA 98109\n\nGather 6pm",
        start: { dateTime: "2025-09-25T18:00:00-07:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "cunth3-wa" },
    );
    expect(event?.location).toBe("Denny park, 100 Dexter Ave N");
    expect(event?.locationStreet).toBe("100 Dexter Ave N, Seattle, WA 98109");
  });

  it("adds no street when LOCATION is a real address", () => {
    const event = buildRawEventFromGCalItem(
      {
        summary: "Brass Monkey H3#438",
        location: "3419 Royal Oaks Dr, Spring, TX 77380",
        description: "Where: Royal Oaks\n3419 Royal Oaks Dr, Spring, TX 77380",
        start: { dateTime: "2026-11-07T14:00:00-06:00" },
        status: "confirmed",
      },
      { defaultKennelTag: "bmh3-tx" },
    );
    expect(event?.locationStreet).toBeUndefined();
  });
});

describe("buildRawEventFromGCalItem — descriptionTitleLabel (#3309)", () => {
  const config = { defaultKennelTag: "ch3", descriptionTitleLabel: "Event" };
  const build = (summary: string, description: string) => buildRawEventFromGCalItem(
    { summary, description, start: { dateTime: "2026-02-01T14:00:00-06:00" }, status: "confirmed" },
    config,
  );

  it("titles a summary that is only the kennel's name from the labelled line", () => {
    expect(build("Chicago H3", "What: Chicago HHH No. 2571\nEvent: Snow Hash 18")?.title).toBe("Snow Hash 18");
    expect(build("Full Moon H3", "Event: Horn-E turns 86! Again!")?.title).toBe("Horn-E turns 86! Again!");
  });

  it("leaves a summary that names the trail", () => {
    expect(build("Chicago H3: Another Year Wrangled", "Event: Bottom Wrangler's birthday")?.title).toBe("Chicago H3: Another Year Wrangled");
  });

  it("never reads the label without the option", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "Chicago H3", description: "Event: Snow Hash 18", start: { dateTime: "2026-02-01T14:00:00-06:00" }, status: "confirmed" },
      { defaultKennelTag: "ch3" },
    );
    expect(event?.title).not.toBe("Snow Hash 18");
  });
});

describe("buildRawEventFromGCalItem — run-number parenthetical (#3353)", () => {
  it("strips '(Trail #130-131 )' from the title without taking it as hares", () => {
    const event = buildRawEventFromGCalItem(
      { summary: "COH3 Campout! (Trail #130-131 )", start: { date: "2026-09-11" }, end: { date: "2026-09-14" }, status: "confirmed" },
      { defaultKennelTag: "coh3", includeAllDayEvents: true },
    );
    expect(event?.title).toBe("COH3 Campout!");
    expect(event?.runNumber).toBe(130);
    expect(event?.hares).toBeUndefined();
  });

  it.each([
    ["SeaMon H3 #377 (Brewery Tour - District #1)", "seamon-h3"],
    ["PSH3 #1166 (AGPU #43)", "psh3"],
    ["PSH3 #1241 (Small Town USA - Issaquah #1)", "psh3"],
    ["#172 Halloween Birthday Run for Chemical Smile (Joint Run with KFMH3 #505)", "kyoto-h3"],
  ])("keeps a theme that carries a number in the title, never as hares: %s", (summary, kennelTag) => {
    const event = buildRawEventFromGCalItem(
      { summary, start: { dateTime: "2026-06-04T18:30:00-07:00" }, end: { dateTime: "2026-06-04T21:00:00-07:00" }, status: "confirmed" },
      { defaultKennelTag: kennelTag },
    );
    expect(event?.title).toBe(summary);
    expect(event?.hares).toBeUndefined();
  });

  it.each(["#130", "Run #5", "Trail #130-131", "Trails #12, 13"])("strips a run-numbers-only parenthetical: (%s)", (inner) => {
    const event = buildRawEventFromGCalItem(
      { summary: `COH3 Campout! (${inner})`, start: { date: "2026-09-11" }, end: { date: "2026-09-14" }, status: "confirmed" },
      { defaultKennelTag: "coh3", includeAllDayEvents: true },
    );
    expect(event?.title).toBe("COH3 Campout!");
    expect(event?.hares).toBeUndefined();
  });
});

// ── Seeded GCal config rows (WS1 config batch) ──

/** Build one event with a seeded source's config, patterns compiled as the scrape does. */
function buildWithSeedConfig(sourceName: string, item: Parameters<typeof buildRawEventFromGCalItem>[0]) {
  const { config, compiled } = seedGCal(sourceName);
  return buildRawEventFromGCalItem(item, config, compiled);
}

describe("Chicagoland Hash Calendar — Event: line as title (#3309)", () => {
  const item = (summary: string, description: string) => ({
    summary,
    description,
    start: { dateTime: "2026-02-01T14:00:00-06:00" },
    status: "confirmed",
  });

  it("titles a bare 'Chicago H3' run from its Event: line", () => {
    const event = buildWithSeedConfig("Chicagoland Hash Calendar", item("Chicago H3", "What: Chicago HHH No. 2571\nEvent: Snow Hash 18\nHare: Somebody"));
    expect(event?.title).toBe("Snow Hash 18");
    expect(event?.runNumber).toBe(2571);
    expect(event?.kennelTags).toEqual(["ch3"]);
  });

  it.each([
    ["an empty Event: line", "What: Chicago HHH No. 2572\nEvent:\nFrom the hare:"],
    ["a sentence", "Event: Trial is 3-4 miles with a walkers' trail. A to wherever."],
    ["'Nope'", "Event: Nope"],
  ])("keeps the summary title for %s", (_label, description) => {
    expect(buildWithSeedConfig("Chicagoland Hash Calendar", item("Chicago H3", description))?.title).not.toMatch(/Trial|Nope|From the/);
  });

  it("leaves a summary that already names the trail", () => {
    const event = buildWithSeedConfig("Chicagoland Hash Calendar", item("Chicago H3: Another Year Wrangled", "Event: Bottom Wrangler's birthday"));
    expect(event?.title).toBe("Chicago H3: Another Year Wrangled");
  });
});

describe("Mutha Rucker H3 — management meetings skipped (#3191)", () => {
  it.each(["MRH3 Quarterly MisMan Meeting", "Quarterly MisManagement Meeting", "MM Quarterly meeting", "MRH3 MM Meeting"])("skips %j", (summary) => {
    expect(buildWithSeedConfig("Mutha Rucker H3 Google Calendar", { summary, start: { dateTime: "2026-11-30T18:00:00-06:00" }, status: "confirmed" })).toBeNull();
  });

  it("keeps a run", () => {
    expect(buildWithSeedConfig("Mutha Rucker H3 Google Calendar", { summary: "Hash 412 - Full Worm Moon", start: { dateTime: "2026-03-03T18:00:00-06:00" }, status: "confirmed" })).not.toBeNull();
  });
});

describe("Denver H3 — run number without '#' (#3396)", () => {
  it("reads 'DH3 1134: Hash of Lights 2026!'", () => {
    const event = buildWithSeedConfig("Denver H3 Google Calendar", { summary: "DH3 1134: Hash of Lights 2026!", start: { dateTime: "2026-12-06T13:00:00-07:00" }, status: "confirmed" });
    expect(event?.runNumber).toBe(1134);
    expect(event?.kennelTags).toEqual(["dh3-co"]);
  });

  it("never reads a year after 'DH3' as a run number", () => {
    const event = buildWithSeedConfig("Denver H3 Google Calendar", { summary: "DH3 2027 Kickoff", start: { dateTime: "2027-01-03T13:00:00-07:00" }, status: "confirmed" });
    expect(event?.runNumber).not.toBe(2027);
  });
});

describe("BMPH3 — 'Hare <name> is here to…' (#3433)", () => {
  const build = (description: string) => buildWithSeedConfig("BMPH3 Google Calendar", {
    summary: "BMPH3: Trail #2075 – Janneke Piss Trail!",
    description,
    start: { dateTime: "2026-12-12T15:00:00+01:00" },
    status: "confirmed",
  });

  it.each([
    ["Hare Rack of Lamb is here to help you chase off your hangover... and prepare for the next.", "Rack of Lamb"],
    ["Hare Chorizo Lover reminds you that Christmas ain't over yet!", "Chorizo Lover"],
    ["Hares:\nKilty as Charged & Trouble Brewing", "Kilty as Charged & Trouble Brewing"],
    // An unknown verb leaves no end for the name within 40 characters: no hares, not a sentence.
    ["Hare Rack of Lamb promises a lovely trail through the forest and beyond.", undefined],
  ])("%j → %j", (description, hares) => {
    expect(build(description)?.hares).toBe(hares);
  });
});

describe("Central Oregon H3 — all-day campout (#3353)", () => {
  it("admits the campout without taking its run numbers as hares", () => {
    const event = buildWithSeedConfig("Central Oregon H3 Calendar", {
      summary: "COH3 Campout! (Trail #130-131 )",
      location: "Crescent Lake, Oregon 97733, USA",
      start: { date: "2026-09-11" },
      end: { date: "2026-09-14" },
      status: "confirmed",
    });
    expect(event?.date).toBe("2026-09-11");
    expect(event?.title).toBe("COH3 Campout!");
    expect(event?.runNumber).toBe(130);
    expect(event?.hares).toBeUndefined();
  });
});

describe("DeMon H3 — hares named in a themeless title (#3407)", () => {
  const build = (summary: string) => buildWithSeedConfig("DeMon H3 Google Calendar", { summary, start: { dateTime: "2026-12-28T18:30:00-05:00" }, status: "confirmed" });

  it.each([
    ["DeMon H3 #58 - A Girl Named Steve Haring", "A Girl Named Steve", "DeMon H3 #58"],
    ["DeMon H3 #62 - Never Forget Haring (Tentative)", "Never Forget", "DeMon H3 #62"],
  ])("%j → hares %j", (summary, hares, title) => {
    const event = build(summary);
    expect(event?.hares).toBe(hares);
    expect(event?.title).toBe(title);
  });

  it("leaves a title without 'Haring' alone", () => {
    const event = build("DeMon H3 #55 - The Pearl Necklace Hash");
    expect(event?.title).toBe("DeMon H3 #55 - The Pearl Necklace Hash");
    expect(event?.hares).toBeUndefined();
  });
});

describe("WA Hash — CUNTh run number on the description's first line (#3400)", () => {
  const build = (description: string) => buildWithSeedConfig("WA Hash Google Calendar", {
    summary: "CUNTh H3 - Fenty Folds (Cougarican)",
    description,
    start: { date: "2025-08-07" },
    end: { date: "2025-08-08" },
    status: "confirmed",
  });

  it.each([
    ["CUNTh #86: Kenmore Kenmore Kenmore\n\nWhen: 18:30, 07 August 2025", 86],
    ["CunTH #87 - Goose Poop Loop\n\nWhen: Aug 21st 6:30 meet up", 87],
  ])("%j → %i", (description, runNumber) => {
    expect(build(description)?.runNumber).toBe(runNumber);
  });

  it("ignores a bare 'CUNTH #89' line", () => {
    expect(build("CUNTH #89\n\nBeer Lover's hash")?.runNumber).toBeUndefined();
  });

  it("reads the all-day run's time from the description (#3401)", () => {
    expect(build("CUNTh #86: Kenmore\n\nWhen: 18:30, 07 August 2025")?.startTime).toBe("18:30");
  });

  // The custom runNumberPatterns replace the defaults for all thirteen kennels on this
  // calendar; the other kennels' numbers come from the title, which these titles pin.
  it.each([
    ["PSH3 #1128 (Vashon-on III)", "psh3", 1128],
    ["Tacoma H3 #792 Thankscumming", "th3-wa", 792],
    ["SSH3 #196 Hashmas", "ssh3-wa", 196],
  ])("still reads %j's run number from its title", (summary, kennelTag, runNumber) => {
    const event = buildWithSeedConfig("WA Hash Google Calendar", {
      summary,
      description: "A men-only kennel that allows visiting women to attend.",
      start: { dateTime: "2022-11-19T12:00:00-08:00" },
      end: { dateTime: "2022-11-19T15:00:00-08:00" },
      status: "confirmed",
    });
    expect(event?.kennelTags).toEqual([kennelTag]);
    expect(event?.runNumber).toBe(runNumber);
  });
});

// ── WS1 round 2 (Dec 2026): seeded configs against the calendars' own rows ──

const gcalItem = (summary: string, extra: Parameters<typeof testGCalEvent>[0] = {}) => testGCalEvent({ summary, ...extra });

describe("extractLocationFromDescription — start labels (#3517, #3527)", () => {
  it.each([
    ["Pack away: 18:45\nWhere / On Start: Chiko Sushi House\nhttps://maps.app.goo.gl/x", "Chiko Sushi House"],
    ["On Start/After: Robert Koch Strasse 12. Stuttgart-Vaihingen", "Robert Koch Strasse 12. Stuttgart-Vaihingen"],
    ["18:45 pack away\n\nOn start/ on after: Goldäcker Ristorante", "Goldäcker Ristorante"],
    ["🏃‍♀️On Start : Karlsplatz (Corner closest to the Bo Complex Store)", "Karlsplatz (Corner closest to the Bo Complex Store)"],
    ["Where: On Start is in front of the Auld Rogue", "in front of the Auld Rogue"],
    ["Hares: Henry Wankler\n\nStart:\n48W3+M9 Rondell St, Calabasas, CA 91302\n\nParking: back lot", "48W3+M9 Rondell St, Calabasas, CA 91302"],
  ])("%j → %j", (description, venue) => {
    expect(extractLocationFromDescription(description)).toBe(venue);
  });

  it.each([
    "Start:\n6:30pm",
    "Start:\nHares: Bob",
    "Start:\nTheme: Red dress",
    "Start:\n  Pack off: 7pm",
    "Start:\n🍺 End: The Crown",
    "On After: La Grazia",
    "We start on time: bring beer",
  ])("reads no venue from %j", (description) => {
    expect(extractLocationFromDescription(description)).toBeUndefined();
  });
});

describe("title parens that are not hares (#3492, #3524)", () => {
  const build = (summary: string) => buildRawEventFromGCalItem(gcalItem(summary), { defaultKennelTag: "x" });

  it.each([
    ["KAW!H3 #660 - Geni D Did(n’t)", "KAW!H3 #660 - Geni D Did(n’t)"],
    ["Electric LAB(ia)", "Electric LAB(ia)"],
    ["CH4 276 (Full moon)", "CH4 276"],
    ["CH4 # 264 (Full Moon Hash)", "CH4 # 264"],
  ])("%j", (summary, title) => {
    const event = build(summary);
    expect(event?.title).toBe(title);
    expect(event?.hares).toBeUndefined();
  });

  it.each([
    ["Worm Moon(Sweagle)", "Sweagle"],
    ["Trail 12 (Blue Moon)", "Blue Moon"],
  ])("%j still names the hare", (summary, hares) => {
    expect(build(summary)?.hares).toBe(hares);
  });
});

describe("hare label typed as a question (#3502)", () => {
  const build = (description: string, summary = "Boston Moon: Possum Moon") =>
    buildWithSeedConfig("Boston Hash Calendar", gcalItem(summary, { description }));

  it("reads 'Who? <hare>'", () => {
    expect(build("What? Possum moon\nWhen? Thursday Jan 22\nWho? Shits and Ladders\nBagcar? None yet")?.hares).toBe("Shits and Ladders");
  });

  it.each([
    "Who? You!",
    "Who? TBD",
    "Who? Puget Sound H3 members who won't be elsewhere that day",
    "Who? Punani Puri, and hopefully you!",
    "What? A trail\nWho?\nWhere? The pub",
  ])("ignores the crowd in %j", (description) => {
    expect(build(description)?.hares).toBeUndefined();
  });
});

describe("Boston Hash Calendar routing (#3500, #3501)", () => {
  it.each([
    ["BH3: No Man on the Moon", "boh3"],
    ["BH3: Just Hein and No Man on the Moon #2730", "boh3"],
    ["BH3 #2612: Moon over Somerville", "boh3"],
    ["Hallowmoom trail", "bos-moon"],
    ["MOOOOOOM TRAIL", "bos-moon"],
    ["Boston Moon: Possum Moon", "bos-moon"],
    ["Boston Hash #2806", "boh3"],
  ])("%j → %s", (summary, kennelTag) => {
    expect(buildWithSeedConfig("Boston Hash Calendar", gcalItem(summary))?.kennelTags).toEqual([kennelTag]);
  });
});

describe("Stuttgart H3 calendar (#3518, #3519, #3525)", () => {
  const build = (summary: string) => buildWithSeedConfig("Stuttgart H3 Google Calendar", gcalItem(summary));

  it.each([
    ["SH3 899D Hare: LLSD & Anni Tua", "SH3 899D", "LLSD & Anni Tua"],
    ["SH3 899 E Hare: BUMS & Bully", "SH3 899 E", "BUMS & Bully"],
    ["SH3 # 899 B  Hare TIA", "SH3 # 899 B", "TIA"],
    ["SH3 # 899 C  - Photo Bleibt", "SH3 # 899 C  - Photo Bleibt", undefined],
  ])("%j keeps its letter and is run 899", (summary, title, hares) => {
    expect(build(summary)).toMatchObject({ title, runNumber: 899, kennelTags: ["sh3-de"] });
    expect(build(summary)?.hares).toBe(hares);
  });

  it.each([
    ["SH3 879 Lone Thrills", "Lone Thrills", 879],
    ["SH3 885 A Massage", "A Massage", 885],
  ])("still strips the number from %j", (summary, title, runNumber) => {
    expect(build(summary)).toMatchObject({ title, runNumber });
  });

  it.each([
    ["DST #893 - Hare Roulette", "Hare Roulette"],
    ["DST #405 - Hare Disaster", "Hare Disaster"],
    ["DST #679 - Hare LLSD", "LLSD"],
  ])("%j → hares %j", (summary, hares) => {
    expect(build(summary)?.hares).toBe(hares);
  });

  it.each([["DST 651", 651], ["DST 542 !!!!4pm!!!!!", 542], ["DST 599k", undefined]])("%j → run %s", (summary, runNumber) => {
    expect(build(summary)?.runNumber).toBe(runNumber);
  });
});

describe("Copenhagen H3 calendar: CH4 run number + hare from the title (#3493, #3494, #3495)", () => {
  const build = (summary: string) => buildWithSeedConfig("Copenhagen H3 Google Calendar", gcalItem(summary));

  it.each([
    ["CH4 365 - Rådhupladsen Metro - Oeuf", 365, "Oeuf", "CH4 365 - Rådhupladsen Metro"],
    ["CH4 371 Stengården St - Stand Up Bob", 371, "Stand Up Bob", "CH4 371 Stengården St"],
    ["CH4 374 - Nørrebro St - Escort Required", 374, "Escort Required", "CH4 374 - Nørrebro St"],
    ["CH4 334 (Full moon) - Nordhavn METRO - Two Bottles and Sirena", 334, "Two Bottles and Sirena", "CH4 334 (Full moon) - Nordhavn METRO"],
    ["CH4 #337 - Little Sperm Maid", 337, "Little Sperm Maid", "CH4 #337"],
    ["CH4 Full Moon #335 - Codpiece and Friends", 335, "Codpiece and Friends", "CH4 Full Moon #335"],
  ])("%j", (summary, runNumber, hares, title) => {
    expect(build(summary)).toMatchObject({ runNumber, hares, title, kennelTags: ["ch4-dk"] });
  });

  it.each([
    ["CH4 362 - 30th Anniversary", 362],
    ["CH4 340 - Drinking Alligator's homebrew", 340],
    ["CH4 341 - Live Hares", 341],
    ["CH4 359 - Nyhavn 17 - ???", 359],
    ["CH4 332 (Full moon) - Mobile Dick - NOTE START TIME", 332],
    ["CH4 332 - Mobile Dick -  NOTE START TIME", 332],
    ["CH4 run258", 258],
    ["CH4 Full Moon 318", 318],
  ])("names no hare for %j", (summary, runNumber) => {
    const event = build(summary);
    expect(event?.runNumber).toBe(runNumber);
    expect(event?.hares).toBeUndefined();
  });
});

describe("LBH3: the description's 'Run: #' wins over a '#' in the title (#3522)", () => {
  const build = (summary: string, description?: string) => buildWithSeedConfig("LBH3 Google Calendar", gcalItem(summary, { description }));

  it("reads the labelled number", () => {
    expect(build("LBH3—Where the Wild Things Are II /Furry Run #2", "<strong>Hares:</strong> Screw Loose\n\n<strong>Run:</strong> #2298\n")?.runNumber).toBe(2298);
  });

  it("falls back to the title", () => {
    expect(build("LBH3 Run #1798", "No label here")?.runNumber).toBe(1798);
    expect(build("LBH3 Run #1798")?.runNumber).toBe(1798);
  });

  it("leaves other sources on the title's number", () => {
    const event = buildRawEventFromGCalItem(gcalItem("Run #12", { description: "Run: #99" }), { defaultKennelTag: "x", runNumberPatterns: [String.raw`Run: #(\d+)`] });
    expect(event?.runNumber).toBe(12);
  });
});

describe("LAH3: 'Trail NNNN' run numbers (#3527)", () => {
  it.each([
    ["LAH3 - EARLY START – Trail 2422 Wankler & Salt Lick – Calabasas", undefined, 2422],
    ["LAH3 - Princess Labia", "LAH3 – Trail 2415 – Princess Labia\n\nHares: Princess Labia", 2415],
    ["LAH3 - Trailhead", undefined, undefined],
  ])("%j", (summary, description, runNumber) => {
    expect(buildWithSeedConfig("LAH3 Google Calendar", gcalItem(summary, { description }))?.runNumber).toBe(runNumber);
  });
});

describe("City of Exeter: venue and hare with nothing between them (#3528)", () => {
  const build = (summary: string, location?: string, description?: string) =>
    buildWithSeedConfig("City of Exeter H3 Hash Diary Calendar", gcalItem(summary, { location, description }));

  it.each([
    ["City of Exeter Hash Blindwell Farmhouse TQ12 3AX Wide", "Blindwell Farmhouse TQ12 3AX", "Wide"],
    ["City of Exeter Hash The Boathouse Dawlish Warren Stix", "The Boathouse Dawlish Warren", "Stix"],
    ["City of Exeter Hash Model Airfield Car Park Tampa", "Model Airfield Car Park", "Tampa"],
  ])("%j", (summary, venue, hares) => {
    expect(build(summary)).toMatchObject({ title: venue, location: venue, hares });
  });

  it.each([
    ["City of Exeter Hash Blindwell Farmhouse TQ12 3AX Wide", "Hares: Wide", "Blindwell Farmhouse TQ12 3AX", "Wide"],
    ["City of Exeter H3 - Four Firs - Speedy", "Hares: Speedy & Stix", "Four Firs", "Speedy & Stix"],
  ])("leaves the hare out of the venue when the description names it too: %j", (summary, description, venue, hares) => {
    expect(build(summary, undefined, description)).toMatchObject({ title: venue, location: venue, hares });
  });

  it("names no hare when the title is only a venue", () => {
    const event = build("City of Exeter Hash Four Firs Woodbury");
    expect(event).toMatchObject({ title: "Four Firs Woodbury", location: "Four Firs Woodbury" });
    expect(event?.hares).toBeUndefined();
  });

  it("keeps a LOCATION the calendar gives", () => {
    expect(build("City of Exeter Hash Four Firs Woodbury", "Four Firs Carpark, Budleigh Salterton EX5 1JL, UK")?.location)
      .toBe("Four Firs Carpark, Budleigh Salterton EX5 1JL, UK");
  });

  it.each(["City of Exeter H3 - joint trail with Isca H3 Roman Weekend", "City of Exeter H3 - TBC"])("reads no venue from %j", (summary) => {
    expect(build(summary)?.location).toBeUndefined();
  });
});

describe("GoogleCalendarAdapter — skipped all-day entries", () => {
  const adapter = RECOVERY_ADAPTER;
  const makeSource = makeRecoverySource;

  const allDay = (id: string, summary: string, date: string, extra: Record<string, unknown> = {}) => ({
    id, summary, start: { date }, end: { date }, status: "confirmed", ...extra,
  });
  const items = [
    allDay("a", "Hash #2270: Cosmo", "2027-01-17"),
    allDay("b", "NEED A HARE !! AH3# 2311", "2027-01-10"),
    allDay("c", "AH3 #2312 - Open", "2027-01-24"),
    allDay("d", "CAMPOUT AH3", "2027-02-07"),
    allDay("e", "Hash #2275", "2027-03-07", { recurringEventId: "series" }),
    allDay("f", "Hash #2272", "2027-01-31"),
    allDay("g", "Hash #2273 - Claim this date", "2027-02-14"),
    allDay("h", "Hash #2274 TBD", "2027-02-21"),
    allDay("i", "Hash #2276 - Hare TBA", "2027-02-28"),
    {
      id: "t", summary: "Hash #2272: Timed", status: "confirmed",
      start: { dateTime: "2027-01-31T14:00:00-05:00" }, end: { dateTime: "2027-01-31T16:00:00-05:00" },
    },
  ];

  async function fetchWith(config: Record<string, unknown>, calendar: object[] = items) {
    let result!: Awaited<ReturnType<typeof adapter.fetch>>;
    await withApiKey(async () => {
      const fetchSpy = mockTwoCalls({ items: calendar }, { items: [] });
      try {
        result = await adapter.fetch(makeSource({ defaultKennelTag: "ah3", ...config }), { days: 90 });
      } finally {
        fetchSpy.mockRestore();
      }
    });
    return result;
  }

  it("counts what it skips and names the numbered runs with no timed entry that day", async () => {
    const result = await fetchWith({});

    expect(result.events.map((e) => e.runNumber)).toEqual([2272]);
    expect(result.diagnosticContext).toMatchObject({ allDaySkipped: 9, allDayRunsSkipped: 2 });
    expect(result.skippedAllDayRuns).toEqual([
      { date: "2027-01-17", title: "Hash #2270: Cosmo", runNumber: 2270, kennelTag: "ah3" },
      { date: "2027-01-10", title: "NEED A HARE !! AH3# 2311", runNumber: 2311, kennelTag: "ah3" },
    ]);
  });

  it("admits only the posted runs with includeNumberedAllDayEvents", async () => {
    const result = await fetchWith({ includeNumberedAllDayEvents: true });

    expect(result.events.map((e) => e.runNumber).sort()).toEqual([2270, 2272, 2311]);
    expect(result.diagnosticContext).toMatchObject({ allDaySkipped: 7, allDayRunsSkipped: 0 });
    expect(result.skippedAllDayRuns).toEqual([]);
  });

  it.each(["#2320 Green Dress, venue TBD", "Hash #40 The Pub Re-Open", "Hash #41 US Open"])(
    "counts '%s' as a posted run, not an open slot",
    async (summary) => {
      const result = await fetchWith({}, [allDay("x", summary, "2027-01-17")]);
      expect(result.skippedAllDayRuns).toHaveLength(1);
    },
  );

  it("admits a numbered run beside a timed entry that only asks for a hare", async () => {
    const calendar = [
      allDay("x", "Hash #2313 Wolf Moon", "2027-01-31"),
      { ...items.at(-1)!, summary: "Hares needed!" },
    ];
    expect((await fetchWith({}, calendar)).skippedAllDayRuns).toMatchObject([{ runNumber: 2313 }]);
    const { events } = await fetchWith({ includeNumberedAllDayEvents: true }, calendar);
    expect(events.map((e) => e.runNumber)).toContain(2313);
  });

  it("reads the title number with the source's own patterns", async () => {
    const result = await fetchWith(
      { summaryRunNumberPatterns: [String.raw`^SH3 (\d+)`] },
      [allDay("x", "SH3 871", "2027-01-17")],
    );
    expect(result.skippedAllDayRuns).toMatchObject([{ runNumber: 871 }]);
  });

  it("reports a cancelled numbered entry only when the source admits them", async () => {
    const calendar = [allDay("x", "Hash #2280 - Cancelled", "2027-01-17")];

    expect((await fetchWith({ includeNumberedAllDayEvents: true }, calendar)).cancelledRuns).toHaveLength(1);
    expect((await fetchWith({}, calendar)).cancelledRuns).toEqual([]);
  });

  // Reconcile matches a cancelled run by its own page, run number, start time or
  // title, never by date alone, so this cannot cancel the timed run beside it.
  it("names a cancelled entry beside a live timed run by its own page only", async () => {
    const calendar = [
      allDay("x", "Hash #2280 - Cancelled", "2027-01-31", { htmlLink: "https://calendar.example/x" }),
      items.at(-1)!,
    ];

    const result = await fetchWith({ includeNumberedAllDayEvents: true }, calendar);

    expect(result.events.map((e) => e.runNumber)).toEqual([2272]);
    expect(result.cancelledRuns).toEqual([
      { date: "2027-01-31", kennelTags: ["ah3"], startTime: undefined, sourceUrl: "https://calendar.example/x" },
    ]);
  });

  it("reports zero for a source that reads all-day entries", async () => {
    const result = await fetchWith({ includeAllDayEvents: true });

    expect(result.diagnosticContext).toMatchObject({ allDaySkipped: 0, allDayRunsSkipped: 0 });
  });
});

describe("GoogleCalendarAdapter — 'Run start' label and punctuated theme parentheticals", () => {
  it("reads 'Run start: 3:30PM' as the start time", () => {
    expect(extractTimeFromDescription("Hare: Pink Fundoshi\nRun start: 3:30PM")).toBe("15:30");
  });

  it("does not read '(B-day trail!)' as the hare", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "N2H3 #797: Squirt (B-day trail!)" }),
      { defaultKennelTag: "n2h3" },
    );
    expect(result!.hares).toBeUndefined();
  });

  it("keeps a Title-Case '(Happy Trail!)' as the hare", () => {
    const result = buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Trail #5 (Happy Trail!)" }),
      { defaultKennelTag: "test-h3" },
    );
    expect(result!.hares).toBe("Happy Trail!");
  });
});

describe("GoogleCalendarAdapter — description fields four kennels lost", () => {
  it("reads a venue whose name starts with 'Click' (#3551 EPH3)", () => {
    const build = (location: string) =>
      buildRawEventFromGCalItem(testGCalEvent({ summary: "Hash #2700", location }), { defaultKennelTag: "EPH4" });

    expect(build("Clicks Billiards, 1201 Airway Blvd, El Paso, TX 79925, USA")!.location)
      .toBe("Clicks Billiards, 1201 Airway Blvd, El Paso, TX 79925, USA");
    expect(build("Click the link for the address")!.location).toBeUndefined();
  });

  it("reads the cost under a 'WHATIS THE COST' label (#3552 EPH3)", () => {
    expect(extractCostFromDescription("WHO ARE THE HARES: Dickie Doo\nWHATIS THE COST: $7")).toBe("$7");
  });

  describe("a 'Where:' label in the middle of a line (#3564 DWH3)", () => {
    it("reads the venue after a finished sentence, to the end of the line", () => {
      expect(extractLocationFromDescription("Hares A and B. Where: 100 Example St, Portland\nBring a chair"))
        .toBe("100 Example St, Portland");
    });

    it("prefers a label that opens its own line", () => {
      expect(extractLocationFromDescription("See you there! Where: the usual spot\nWhere: Example Park"))
        .toBe("Example Park");
    });

    it("needs the sentence to have ended", () => {
      expect(extractLocationFromDescription("Nobody knows where: ask the hare")).toBeUndefined();
      expect(extractLocationFromDescription("When and Where: to be announced by email")).toBeUndefined();
    });
  });
});

describe("GoogleCalendarAdapter — notRunNumberPatterns (#3618 DIM)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const config = {
    defaultKennelTag: "dim-h3",
    notRunNumberPatterns: [String.raw`Girth\s+(?:Trail\s+)?#\s*\d+`, String.raw`#\s*\d+\s*-?\s*1/2`],
  };
  const runNumber = (summary: string, description?: string, sourceConfig: object = config) =>
    buildRawEventFromGCalItem(testGCalEvent({ summary, description }), sourceConfig, compileSourceConfigPatterns(sourceConfig))!.runNumber;

  it("clears a number that counts something else", () => {
    expect(runNumber("DIM  Iron Girth #2")).toBeNull();
    expect(runNumber("DIM #398 1/2 - Houston Invasion")).toBeNull();
  });

  it("keeps the kennel's own number beside it", () => {
    expect(runNumber("DIM #233 - Iron Girth #2")).toBe(233);
    expect(runNumber("DIM #395")).toBe(395);
  });

  it("leaves the title as it was", () => {
    const event = buildRawEventFromGCalItem(testGCalEvent({ summary: "DIM Iron Girth #2" }), config, compileSourceConfigPatterns(config));
    expect(event!.title).toBe("DIM Iron Girth #2");
  });

  it("changes nothing without the option", () => {
    expect(runNumber("DIM  Iron Girth #2", undefined, { defaultKennelTag: "dim-h3" })).toBe(2);
  });

  it("applies to the number that admits an all-day entry", async () => {
    const item = { id: "x", summary: "DIM Iron Girth #2", location: "Example Park", status: "confirmed", start: { date: "2027-01-18" }, end: { date: "2027-01-19" } };
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ items: [item] }) })));
    const result = await new GoogleCalendarAdapter().fetch(
      { id: "s", url: "cal", config: { ...config, includeNumberedAllDayEvents: true } } as never,
      { days: 365 },
    );

    expect(result.events).toEqual([]);
  });

  it("applies to the number that admits a run descriptor", () => {
    const item = { summary: "Iron Girth #2", start: { date: "2027-01-18" }, end: { date: "2027-01-19" } };
    const descriptorConfig = { ...config, mergeAllDayRunDescriptor: true };
    expect(buildRawEventFromGCalItem(item as never, descriptorConfig, compileSourceConfigPatterns(descriptorConfig))).toBeNull();
  });
});

describe("GoogleCalendarAdapter — proseHarePatterns (#3571 CFMH3)", () => {
  const config = {
    defaultKennelTag: "cfmh3",
    proseHarePatterns: [String.raw`^(?!The\b)([A-Z][\w'-]*(?: [\w'-]+){0,3}?) hares?\b`],
  };
  const hares = (description: string, summary = "Full Moon H3", sourceConfig: object = config) =>
    buildRawEventFromGCalItem(testGCalEvent({ summary, description }), sourceConfig, compileSourceConfigPatterns(sourceConfig))!.hares;

  it("reads a name from a sentence no label pattern matches", () => {
    expect(hares("Lower hares the moon")).toBe("Lower");
    expect(hares("Bert and Meat hare a moon")).toBe("Bert and Meat");
    expect(hares("Lower hares the moon", "Full Moon H3", { defaultKennelTag: "cfmh3" })).toBeUndefined();
  });

  it("is case-sensitive, so a sentence about the hares names nobody", () => {
    expect(hares("Moon Hash Dates subject to change based on Hares availability")).toBeUndefined();
    expect(hares("bring beer, the hares are thirsty")).toBeUndefined();
  });

  it("keeps the built-in label patterns and a hare named in the title ahead of it", () => {
    expect(hares("Lower hares again\nHares: Horne")).toBe("Horne");
    expect(hares("Lower hares again", "Full Moon H3 - Horne", { ...config, titleHarePattern: "- (.+)$" })).toBe("Horne");
  });

  it("Chicagoland: a call for hares names nobody (C2B3H4's open dates)", () => {
    const seeded = SOURCES.find((s) => s.name === "Chicagoland Hash Calendar")!.config as object;
    const call = "Details to come.\n\nInterested in haring a future ballbuster/running? Join our online community!";
    expect(hares(call, "C2B3H4 - HARE NEEDED", seeded)).toBeUndefined();
    expect(hares("Looking to hare a moon?", "Full Moon H3", seeded)).toBeUndefined();
    expect(hares("If you want to hare, tell us", "Full Moon H3", seeded)).toBeUndefined();
    expect(hares("Bert and Meat hare a moon", "Full Moon H3", seeded)).toBe("Bert and Meat");
  });
});

describe("GoogleCalendarAdapter — Memphis's calendar names hares in a sentence (#4131)", () => {
  const config = SOURCES.find((s) => s.name === "Memphis H3 Google Calendar")!.config as object;
  const hares = (description: string, summary = "GyNO H3 Trail") =>
    buildRawEventFromGCalItem(testGCalEvent({ summary, description }), config, compileSourceConfigPatterns(config))!.hares;

  it.each([
    ["Join the Gyrls Night Out Hash House Harriettes on Monday, May 18th at 6pm. Hared by Wrap It Up!\n\nHares away at 6:10pm", "Wrap It Up"],
    ["our women-only hash on Monday, March 16 at 6pm. Hared by Santa's Lil Helper!", "Santa's Lil Helper"],
    ["at 6pm. Hared by Cl*terature & This Little Piggy!\n\n📍 On-Start: 51 N Cooper St.", "Cl*terature & This Little Piggy"],
    ["Join MH3 for a trail hared by Knock First and Skip-a-Dee-Hoo-Ha, on Saturday, April 11th!", "Knock First and Skip-a-Dee-Hoo-Ha"],
    ["a trail hared by DNF, Strap Off & Ballseye, on Saturday, Feb. 28th!", "DNF, Strap Off & Ballseye"],
    ["a trail hared by Dr. Strange Glove & Taint, on Saturday, Feb. 28th!", "Dr. Strange Glove & Taint"],
    ["Hared by Young Buck at 6pm on Saturday!", "Young Buck"],
  ])("reads %j", (description, expected) => {
    expect(hares(description)).toBe(expected);
  });

  it("names nobody when the sentence doesn't", () => {
    expect(hares("Join us for our monthly Harriette Happy Hour at Cameo on Thursday, Nov. 5, at 6pm.")).toBeUndefined();
    expect(hares("This trail will be hared by one of our finest!")).toBeUndefined();
    expect(hares("Hared by YOU! Message us to volunteer.")).toBeUndefined();
  });

  it("keeps a labelled hare ahead of the sentence", () => {
    expect(hares("Hared by Wrap It Up!\nHares: Strap Off")).toBe("Strap Off");
  });
});

describe("GoogleCalendarAdapter — Gulf Coast's calendar also lists Survivor H3", () => {
  const config = SOURCES.find((s) => s.name === "Gulf Coast H3 Google Calendar")!.config as object;
  const tags = (summary: string, description?: string) =>
    buildRawEventFromGCalItem(testGCalEvent({ summary, description }), config)?.kennelTags;

  it("files a run named after Survivor under Survivor H3", () => {
    expect(tags("Survivor hash")).toEqual(["survivor-h3"]);
    expect(tags("Survivor- trail & pool")).toEqual(["survivor-h3"]);
  });

  it("leaves every other run with Gulf Coast H3", () => {
    expect(tags("Joe Cain Day")).toEqual(["gch3"]);
    expect(tags("Halloween night costume trail", "Survivor hashers welcome")).toEqual(["gch3"]);
  });
});

describe("GoogleCalendarAdapter — descriptionKennelPatterns (#3573 FCMH3)", () => {
  const config = {
    kennelPatterns: [["Full Moon H3", "cfmh3"], ["FCMH3", "fcmh3"]] as [string, string][],
    defaultKennelTag: "ch3",
    descriptionKennelPatterns: { cfmh3: [["First Crack", "fcmh3"]] as [string, string][] },
  };
  const tags = (summary: string, description?: string) =>
    buildRawEventFromGCalItem(testGCalEvent({ summary, description }), config)!.kennelTags;

  it("moves a run whose description names the sister kennel", () => {
    expect(tags("Full Moon H3", "What: First Crack of the Moon Hash #338")).toEqual(["fcmh3"]);
  });

  it("leaves other runs where the title puts them", () => {
    expect(tags("Full Moon H3", "What: Chicago Full Moon Hash #437")).toEqual(["cfmh3"]);
    expect(tags("Full Moon H3")).toEqual(["cfmh3"]);
    expect(tags("Memorial Day Pre-lube", "First Crack regulars welcome")).toEqual(["ch3"]);
  });

  it("reports a cancelled run under the same kennel", () => {
    const cancelledRuns: { kennelTags: string[] }[] = [];
    buildRawEventFromGCalItem(
      testGCalEvent({ summary: "Full Moon H3 - CANCELLED", description: "First Crack of the Moon Hash #338" }),
      config,
      { cancelledRuns: cancelledRuns as never },
    );
    expect(cancelledRuns.map((r) => r.kennelTags)).toEqual([["fcmh3"]]);
  });
});
