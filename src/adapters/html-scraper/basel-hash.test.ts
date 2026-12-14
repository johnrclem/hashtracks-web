import { readFileSync } from "node:fs";
import path from "node:path";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import {
  BaselHashAdapter,
  parseHarelineRow,
  parseDetailPage,
  parseRssNextRun,
  splitListHares,
  scrubContacts,
  buildBaselEvent,
} from "./basel-hash";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({ generateStructureHash: vi.fn(() => "mock-hash-basel") }));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const fx = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");
// Real pages curl'd 2026-11-18 from basel.harrier.eu.org (Maps API key redacted).
const HARELINE = fx("basel-hareline-2026-11-18.html.fixture");
const RUN_396 = fx("basel-run-396-2026-11-18.html.fixture");
const RUN_397 = fx("basel-run-397-2026-11-18.html.fixture");
const RUN_354 = fx("basel-run-354-2026-11-18.html.fixture");
const RSS = fx("basel-rss-2026-11-18.xml.fixture");

function source(): Source {
  return {
    id: "src-basel",
    name: "Basel-Stadt H3 Hareline",
    url: "https://basel.harrier.eu.org/hareline.php",
    type: "HTML_SCRAPER",
    config: { upcomingOnly: true, kennelTag: "bsh3-ch" },
    scrapeDays: 365,
  } as unknown as Source;
}

const ok = (body: string) =>
  ({ ok: true, status: 200, statusText: "OK", text: () => Promise.resolve(body) }) as Response;

function detail(html: string) {
  return parseDetailPage(html, cheerio.load(html));
}

describe("parseHarelineRow", () => {
  it("parses a plain row with two hares", () => {
    expect(parseHarelineRow("Run #396: 15/11/2026 Münchenstein Train Station (Chunder Woman/Against Nature)")).toEqual({
      runNumber: 396,
      date: "2026-11-15",
      location: "Münchenstein Train Station",
      hares: "Chunder Woman, Against Nature",
    });
  });

  it("takes the LAST parenthesised group as hares", () => {
    const r = parseHarelineRow("Run #385: 26/12/2025 Restaurant Alte Post (Basel) (LOskar)");
    expect(r?.location).toBe("Restaurant Alte Post (Basel)");
    expect(r?.hares).toBe("LOskar");
  });

  it("drops TBD venue and TBD hares", () => {
    const r = parseHarelineRow("Run #340: 19/06/2022 TBD (TBD)");
    expect(r).toEqual({ runNumber: 340, date: "2022-06-19", location: undefined, hares: undefined });
  });

  it("keeps ' / ' inside a single hare name", () => {
    expect(splitListHares("Out of Africa / Mausi/Meryl Strip")).toBe("Out of Africa / Mausi, Meryl Strip");
  });

  it("rejects impossible dates and non-run text", () => {
    expect(parseHarelineRow("Run #1: 31/02/1996 X (Y)")).toBeNull();
    expect(parseHarelineRow("12th Swiss Nash Hash")).toBeNull();
  });
});

describe("parseDetailPage", () => {
  it("reads time, hares (no write_mail leak) and description from #396", () => {
    const d = detail(RUN_396);
    expect(d.startTime).toBe("14:00");
    expect(d.hares).toBe("Chunder Woman, Against Nature");
    expect(d.description).toContain("Meeting Point: Münchenstein Train Station at 2pm");
    expect(d.description).not.toContain("Hares:");
    expect(d.latitude).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain("write_mail");
  });

  it("reads coordinates when present (#354)", () => {
    const d = detail(RUN_354);
    expect(d.latitude).toBeCloseTo(47.46771, 5);
    expect(d.longitude).toBeCloseTo(7.602961, 5);
    expect(d.startTime).toBe("15:00");
  });

  it("drops the placeholder hare and 'No run details available.' (#397)", () => {
    const d = detail(RUN_397);
    expect(d.hares).toBeUndefined();
    expect(d.description).toBeUndefined();
    expect(d.startTime).toBe("15:00");
  });
});

describe("scrubContacts", () => {
  it("removes e-mails and phone numbers in several formats", () => {
    const text = "Call 079 123 45 67 or 254-681-7657 or (254) 681-7657 or 5042311566 or a@b.ch now";
    const out = scrubContacts(text);
    expect(out).not.toMatch(/\d{4}/);
    expect(out).not.toContain("@");
  });

  it("removes the archive's Swiss, French and local numbers", () => {
    const text =
      "RSVP to 061 312 5705. Mobiles: +41 79 308 15 40, 0033 3 89 81 39 72 and ++49 (0) 7624 909 800. Gellertstrasse 51, tel 312 5705.";
    expect(scrubContacts(text)).toBe("RSVP to. Mobiles:, and. Gellertstrasse 51, tel.");
  });

  it("removes a phone number that follows a date in the same digit run", () => {
    expect(scrubContacts("Meet 15.11.2026 079 123 45 67 at the station")).toBe("Meet 15.11.2026 at the station");
  });

  it("removes obfuscated e-mail addresses", () => {
    const text = "RSVP to samantha (at) syngenta.com, mealticket(at)harrier.eu.org, a[at]b.ch or will.at.sawyer.ch now";
    expect(scrubContacts(text)).toBe("RSVP to,, or now");
  });

  it("keeps dates, times, ranges, prices and GPS coordinates (#3057 review)", () => {
    const text =
      "Meet 15.11.2026 at the station. Date 2026-11-15 start 14:00. Table booked 13:30 - 14:00, a 10 - 15 minute walk. Trail 5.5 - 6.0 km. Bring CHF 10 12.50 15.00. GPS: 47.546872, 7.618414 or 47.518152,7.619392.";
    expect(scrubContacts(text)).toBe(text);
  });
});

describe("parseRssNextRun", () => {
  it("parses the single feed item", () => {
    expect(parseRssNextRun(RSS)).toEqual({ runNumber: 397, date: "2026-12-13" });
  });
  it("returns null for a feed without a run title", () => {
    expect(parseRssNextRun("<rss><channel><item><title>Hello</title></item></channel></rss>")).toBeNull();
  });
});

describe("buildBaselEvent", () => {
  it("prefers detail hares and never sets title", () => {
    const e = buildBaselEvent({ runNumber: 5, date: "1996-03-01", hares: "A" }, { hares: "A, B", startTime: "14:00" });
    expect(e.hares).toBe("A, B");
    expect(e.title).toBeUndefined();
    expect(e.kennelTags).toEqual(["bsh3-ch"]);
  });
});

describe("BaselHashAdapter.fetch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-18T10:00:00Z"));
    mockedSafeFetch.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  function route(map: Record<string, string>) {
    mockedSafeFetch.mockImplementation(async (url) => {
      const key = String(url);
      const body = map[key];
      if (body === undefined) throw new Error(`unexpected ${key}`);
      return ok(body);
    });
  }

  it("emits the recent window plus the RSS next-run placeholder", async () => {
    route({
      "https://basel.harrier.eu.org/hareline.php": HARELINE,
      "https://basel.harrier.eu.org/rss.php": RSS,
      "https://basel.harrier.eu.org/runs.php?run=394": RUN_396,
      "https://basel.harrier.eu.org/runs.php?run=395": RUN_396,
      "https://basel.harrier.eu.org/runs.php?run=396": RUN_396,
      "https://basel.harrier.eu.org/runs.php?run=397": RUN_397,
    });
    const result = await new BaselHashAdapter().fetch(source(), { days: 365 });
    expect(result.errors).toEqual([]);
    const runs = result.events.map((e) => e.runNumber).sort();
    expect(runs).toEqual([394, 395, 396, 397]);
    const next = result.events.find((e) => e.runNumber === 397)!;
    expect(next.date).toBe("2026-12-13");
    expect(next.startTime).toBe("15:00");
    expect(next.location).toBeUndefined();
    expect(next.hares).toBeUndefined();
    const e396 = result.events.find((e) => e.runNumber === 396)!;
    expect(e396.location).toBe("Münchenstein Train Station");
    expect(e396.sourceUrl).toBe("https://basel.harrier.eu.org/runs.php?run=396");
  });

  it("keeps list events when the RSS feed fails", async () => {
    mockedSafeFetch.mockImplementation(async (url) => {
      const key = String(url);
      if (key.endsWith("hareline.php")) return ok(HARELINE);
      if (key.endsWith("rss.php")) throw new Error("boom");
      return ok(RUN_396);
    });
    const result = await new BaselHashAdapter().fetch(source(), { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events.length).toBe(3);
    expect(result.diagnosticContext?.rssError).toContain("boom");
  });

  // The list fixture ends at run 396; run 397 has no venue yet, so only the feed has it.
  describe("RSS items", () => {
    const item = (title: string, link: string) =>
      `<item><title>${title}</title><link>${link}</link></item>`;
    const run = (title: string, n: number) =>
      item(title, `http://basel.harrier.eu.org/?src=rss&amp;run=${n}`);
    const NEXT = run("Run #397: December 13th 2026", 397);
    // The feed carried this next to the run in 2007.
    const NASH_HASH = item("Swiss Nash Hash 2007", "http://www.harrier.eu.org/snh2007/?src=bsh3-rss");

    async function scrape(items: string) {
      route({
        "https://basel.harrier.eu.org/hareline.php": HARELINE,
        "https://basel.harrier.eu.org/rss.php": `<rss><channel><title>BSH3</title>${items}</channel></rss>`,
        "https://basel.harrier.eu.org/runs.php?run=394": RUN_396,
        "https://basel.harrier.eu.org/runs.php?run=395": RUN_396,
        "https://basel.harrier.eu.org/runs.php?run=396": RUN_396,
        "https://basel.harrier.eu.org/runs.php?run=397": RUN_397,
      });
      return new BaselHashAdapter().fetch(source(), { days: 365 });
    }
    const runNumbers = (result: Awaited<ReturnType<typeof scrape>>) =>
      result.events.map((e) => e.runNumber).sort();

    it.each([
      // The feed's own format until 2007.
      ["a run whose date it can't read", run("Run #397: 2026-12-13", 397), "Run #397: 2026-12-13"],
      ["a run named only by its link, next to an announcement", NASH_HASH + run("Next hash: 13 December", 397), "Next hash: 13 December"],
      ["a feed that names no run", NASH_HASH, "Swiss Nash Hash 2007"],
    ])("reports %s, and still returns the listed runs", async (_name, items, title) => {
      const result = await scrape(items);
      expect(result.errors).toEqual([expect.stringContaining(`RSS feed: could not read the next run from "${title}"`)]);
      // Exactly these keys: a rawText would send it to AI recovery, which clears the error.
      expect(result.errorDetails?.parse).toEqual([{ row: 0, section: "rss", error: result.errors[0] }]);
      expect(runNumbers(result)).toEqual([394, 395, 396]);
    });

    it("accepts an announcement next to the run", async () => {
      const result = await scrape(NASH_HASH + NEXT);
      expect(result.errors).toEqual([]);
      expect(result.errorDetails).toBeUndefined();
      expect(runNumbers(result)).toEqual([394, 395, 396, 397]);
      expect(result.diagnosticContext?.rssSkipped).toEqual(["Swiss Nash Hash 2007"]);
    });

    it("accepts an unreadable title for a run the list already has", async () => {
      const result = await scrape(run("Run #396: 2026-11-15", 396));
      expect(result.errors).toEqual([]);
      expect(runNumbers(result)).toEqual([394, 395, 396]);
      expect(result.diagnosticContext?.rssSkipped).toEqual(["Run #396: 2026-11-15"]);
    });

    it("records a feed without items, but doesn't report it", async () => {
      const result = await scrape("");
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext?.rssItems).toBe(0);
    });
  });

  it("fails loud when the list collapses", async () => {
    route({ "https://basel.harrier.eu.org/hareline.php": "<ul><li><a title=\"Run #1\">Run #1: 13/01/1996 X (Y)</a></ul>" });
    const result = await new BaselHashAdapter().fetch(source(), { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toMatch(/markup drift/);
  });
});
