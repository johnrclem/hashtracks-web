import { readFileSync } from "node:fs";
import { join } from "node:path";
import { matchKennelPatterns, type KennelPattern } from "@/adapters/kennel-patterns";
import { KENNELS } from "./kennels";
import { SOURCES } from "./sources";

describe("SOURCES seed data invariants (#817 regression guard)", () => {
  it("every (name, type) pair is unique", () => {
    // prisma/seed.ts:363 looks up existing sources by (name, type) as the
    // identity key. Collisions there would collapse two seed rows into one
    // DB row — the exact bug that hit HARRIER_CENTRAL in #817 when the key
    // was (url, type).
    const seen = new Map<string, number>();
    const dupes: string[] = [];
    for (const s of SOURCES) {
      const key = `${s.name}::${s.type}`;
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      if (count === 2) dupes.push(key);
    }
    expect(dupes).toEqual([]);
  });

  it("HARRIER_CENTRAL sources stay distinct even though they share a base URL", () => {
    const hc = SOURCES.filter((s) => s.type === "HARRIER_CENTRAL");
    // Four live sources today (Tokyo H3, Morgantown H3, Singapore Sunday H3,
    // Hamburg H7). The count guard catches a regression where a seed edit
    // accidentally drops one.
    expect(hc.length).toBeGreaterThanOrEqual(4);

    // They intentionally share a base URL (config-driven REST API).
    const urls = new Set(hc.map((s) => s.url));
    expect(urls.size).toBe(1);

    // But the discriminator lives in `config` — cityNames, kennelUniqueShortName,
    // or publicKennelId (GUID) must be present and distinct per row.
    const discriminators = hc.map((s) => {
      const cfg = (s.config ?? {}) as {
        cityNames?: string;
        kennelUniqueShortName?: string;
        publicKennelId?: string;
      };
      return cfg.cityNames ?? cfg.kennelUniqueShortName ?? cfg.publicKennelId ?? "";
    });
    expect(discriminators.every((d) => d.length > 0)).toBe(true);
    expect(new Set(discriminators).size).toBe(discriminators.length);
  });

  // #1477: Ipoh H3 STATIC_SCHEDULE had wrong day + wrong time before this fix
  // (`BYDAY=SA` / `17:00` instead of the actual Monday@18:00 from malaysiahash.com).
  // Lock the corrected schedule so a future cut-and-paste from the neighboring
  // JB / Penang sources can't silently regress it back to Saturday.
  // #1431 / #1477 / #1535 / #1537: four SE Asia STATIC_SCHEDULE sources
  // shipped with placeholder `BYDAY=SA` / `17:00` configs instead of their
  // actual schedules from the malaysiahash.com directory. Lock each
  // corrected (kennelTag, rrule, startTime) so a neighbor cut-and-paste
  // can't regress them back to Saturday.
  it.each([
    { name: "Ipoh H3 Static Schedule", tag: "ipoh-h3", rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:00", issue: 1477 },
    { name: "Kluang H3 Static Schedule", tag: "kluang-h3", rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "18:00", issue: 1431 },
    { name: "Kuching H3 Static Schedule", tag: "kuching-h3", rrule: "FREQ=WEEKLY;BYDAY=TU", startTime: "17:30", issue: 1535 },
    { name: "KK H3 Static Schedule", tag: "kk-h3", rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "16:30", issue: 1537 },
    // #1942: JB H3 corrected SA→WE (FB run dates all Wednesdays; original JBHHH).
    { name: "JB H3 Static Schedule", tag: "jb-h3", rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "17:00", issue: 1942 },
  ])("(#$issue) $name emits $rrule @ $startTime, not Saturday @ 17:00", ({ name, tag, rrule, startTime }) => {
    const src = SOURCES.find((s) => s.name === name);
    expect(src).toBeDefined();
    expect(src!.type).toBe("STATIC_SCHEDULE");
    const cfg = (src!.config ?? {}) as { rrule?: string; startTime?: string; kennelTag?: string };
    expect(cfg.kennelTag).toBe(tag);
    expect(cfg.rrule).toBe(rrule);
    expect(cfg.startTime).toBe(startTime);
  });

  // The directory's domain lapsed in Dec 2026 (#3469); its data moved to genealogy.gotothehash.net.
  it("no source or kennel sends people to malaysiahash.com, which is gone", () => {
    const names = [...SOURCES, ...KENNELS].filter((row) => JSON.stringify(row).includes("malaysiahash.com"));
    expect(names).toEqual([]);
  });

  // #1901: kennelSlugMap (kennelCode → external slug) appears in two shapes:
  //  - HashStats reads `config.kennelSlugMap` at runtime; scrape.ts scopes
  //    reconcile to those keys (#1771).
  //  - HASHREGO carries a TOP-LEVEL `kennelSlugMap` that seed.ts destructures
  //    into SourceKennel.externalSlug rows (seed.ts ~375).
  // Both require the slug-map key set to match kennelCodes EXACTLY:
  //  - a key not in kennelCodes is an unlinked SourceKennel — HashStats reconcile
  //    then fails closed (skips reconcile), and HASHREGO writes no externalSlug;
  //  - a kennelCode not in the map is a linked kennel this source can never
  //    scrape/match/reconcile (dead link).
  // Lock the bidirectional invariant across BOTH locations so either drift fails
  // the build, never prod.
  it("forward-only HTML scrapers set upcomingOnly so reconcile can't cancel already-run events", () => {
    // PhoenixHHHAdapter only ever fetches the current month onward (#2242).
    // Without upcomingOnly, reconcile's ±scrapeDays window cancelled every
    // past event in the trailing window (89 in one scrape, 2026-11-05).
    const phoenix = SOURCES.find((s) => s.name === "Phoenix H3 Big Ass Calendar");
    expect(phoenix).toBeDefined();
    expect((phoenix!.config as { upcomingOnly?: boolean }).upcomingOnly).toBe(true);
  });

  it("every enabled STATIC_SCHEDULE rule with INTERVAL>1 pins an anchorDate", () => {
    // Without an anchor, generateWeeklyDates aligns an every-N-weeks rule to
    // the scrape window's start, so the parity flips as the window slides and
    // each scrape cancels the previous run's dates and regenerates the others
    // (Happy Valley H3, 2026-11-05 — since disabled for lack of provenance).
    const unanchored = SOURCES.filter((s) => s.type === "STATIC_SCHEDULE")
      .filter((s) => (s as { enabled?: boolean }).enabled !== false)
      .filter((s) => {
        const cfg = (s.config ?? {}) as { rrule?: string; anchorDate?: string };
        const interval = /INTERVAL=(\d+)/.exec(cfg.rrule ?? "");
        return interval !== null && Number(interval[1]) > 1 && !cfg.anchorDate;
      })
      .map((s) => s.name);
    expect(unanchored).toEqual([]);
  });

  it("every source's kennelSlugMap key set (config or top-level) exactly matches its kennelCodes", () => {
    const offenders: string[] = [];
    for (const s of SOURCES) {
      const slugMap =
        (s.config as { kennelSlugMap?: Record<string, string> } | undefined)?.kennelSlugMap ??
        (s as { kennelSlugMap?: Record<string, string> }).kennelSlugMap;
      if (!slugMap) continue;
      const codes = new Set(s.kennelCodes ?? []);
      const keys = new Set(Object.keys(slugMap));
      for (const key of keys) {
        if (!codes.has(key)) offenders.push(`${s.name}: kennelSlugMap key "${key}" not in kennelCodes`);
      }
      for (const code of codes) {
        if (!keys.has(code)) offenders.push(`${s.name}: kennelCodes entry "${code}" missing from kennelSlugMap`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("Hash Rego scraped accounts (docs/kennel-directory-mapping-review.md, R1)", () => {
  const MIGRATION = join(__dirname, "../migrations/20261119000000_hashrego_link_repair/migration.sql");
  const hashRego = SOURCES.find((s) => s.type === "HASHREGO") as { kennelSlugMap?: Record<string, string> } | undefined;
  const slugMap = hashRego?.kennelSlugMap ?? {};
  // Kennels the repair migration linked that a later migration retired: the account moved with them.
  const REHOMED_KENNELS: Record<string, string> = { "sch3-atl": "soco-h3" };

  it("never maps a kennel to another kennel's Hash Rego account", () => {
    // Other kennels' accounts (CH3 = Charlotte, GFH3 = Great Falls MT, ...) and
    // the dismissed event / sister-kennel accounts.
    const wrong = ["CH3", "GFH3", "SCH3", "Harriettes", "SoulH3", "Noh", "MFM", "HHSuck", "PDXGDR", "PDXGDRH3", "PhillyHash"];
    const used = Object.values(slugMap).map((s) => s.toLowerCase());
    expect(wrong.filter((s) => used.includes(s.toLowerCase()))).toEqual([]);
    expect(slugMap).not.toHaveProperty("gfh3");
  });

  it("matches every slug the repair migration writes", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    const start = sql.indexOf("-- 1. Correct slugs");
    const block = sql.slice(start, sql.indexOf("-- 2.", start));
    const pairs = [...block.matchAll(/\('([\w-]+)', '([^']+)'\)/g)].map(([, code, slug]) => [code, slug]);
    expect(pairs).toHaveLength(9);
    for (const [code, slug] of pairs) expect(slugMap[REHOMED_KENNELS[code] ?? code]).toBe(slug);
  });

  it("keeps the retired Southern Comfort kennel off Hash Rego and on SoCo", () => {
    // 20261130130000_retire_sch3_atl_into_soco moved the "SoCoH3" account.
    expect(slugMap).not.toHaveProperty("sch3-atl");
    expect(slugMap["soco-h3"]).toBe("SoCoH3");
    expect(KENNELS.some((k) => k.kennelCode === "sch3-atl")).toBe(false);
    expect(SOURCES.some((s) => s.name === "SCH3 Static Schedule")).toBe(false);
  });
});

describe("Burlington H3 Google Calendar routing (#3229)", () => {
  const source = SOURCES.find((s) => s.name === "Burlington H3 Google Calendar");
  const { kennelPatterns } = source?.config as unknown as { kennelPatterns: KennelPattern[] };
  const routes = (title: string) => matchKennelPatterns(title, kennelPatterns);

  it.each([
    "BTVH3 #830: Just Abby's Virgin Lay",
    "BTV #846: Drunken Pilgrim",
    "Invihash 2025: Candy Land, VT",
    "Red Dress Rehearsal",
    "Rainblow's Leaf Peepin' Red Dress Run 6.9: TRAINWRECKED",
    "Bonus Pizza Trail",
  ])("keeps %s", (title) => {
    expect(routes(title)).toEqual(["burlyh3"]);
  });

  it.each([
    "Von Tramp Green Dress",
    "Nightmare Bimbo H3: Halloween Hash",
    "Soup H3's Beer Half",
    "Von Tramp Red Dress Run",
    "Soup H3 Invihash",
    "Slopey Seconds Bonus Pizza",
  ])(
    "drops %s",
    (title) => {
      expect(routes(title)).toEqual([]);
    },
  );
});
