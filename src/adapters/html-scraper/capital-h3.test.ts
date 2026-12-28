import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { CapitalH3Adapter, parseCapitalRunLine } from "./capital-h3";

vi.mock("@/lib/browser-render", () => ({ browserRender: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-capital"),
}));

const { browserRender } = await import("@/lib/browser-render");
const mockedBrowserRender = vi.mocked(browserRender);

function makeSource(overrides: Partial<Source> = {}): Source {
  return {
    id: "src-capital",
    name: "Capital H3 Website",
    url: "https://www.sporty.co.nz/capitalh3",
    type: "HTML_SCRAPER",
    trustLevel: 7,
    scrapeFreq: "daily",
    scrapeDays: 180,
    config: { kennelTag: "capital-h3-nz" },
    isActive: true,
    lastScrapedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Source;
}

describe("parseCapitalRunLine", () => {
  const opts = { sourceUrl: "https://www.sporty.co.nz/capitalh3", kennelTag: "capital-h3-nz" };

  it("parses a fully-populated row (run + date + location + hare)", () => {
    const ev = parseCapitalRunLine("2326 – 18 May 2026 – The Bond Sports Bar – Geestring", opts);
    expect(ev).not.toBeNull();
    expect(ev!.date).toBe("2026-05-18");
    expect(ev!.runNumber).toBe(2326);
    expect(ev!.location).toBe("The Bond Sports Bar");
    expect(ev!.hares).toBe("Geestring");
    expect(ev!.kennelTags).toEqual(["capital-h3-nz"]);
  });

  it("clears stale location when row omits location and only carries Hare required! placeholder (#1521/#1523)", () => {
    // 3-segment row: source intent is "no venue assigned, no hare assigned".
    // Pre-WS6, "Hare required!" landed in `location` (and persisted there
    // indefinitely because subsequent scrapes returned undefined → preserve).
    // WS6 now emits `location: null` so the merge pipeline scrubs the stale
    // `locationName`. `hares` stays undefined since the source didn't supply
    // a hare segment at all — there's nothing to clear.
    const ev = parseCapitalRunLine("2329 – 8 Jun 2026 – Hare required! –", opts);
    expect(ev).not.toBeNull();
    expect(ev!.runNumber).toBe(2329);
    expect(ev!.date).toBe("2026-06-08");
    expect(ev!.location).toBeNull();
    expect(ev!.hares).toBeUndefined();
  });

  it("clears stale hares when 4-segment row has placeholder in the hare slot (#1521 row 2328)", () => {
    // 4-segment row. Per #1521 issue notes, the source-data-entry "5pm? Kings
    // B'day" remains in location (out of scope for WS6); the trailing
    // "Hare required!" must emit `hares: null` so any previously stored hare
    // value is overwritten.
    const ev = parseCapitalRunLine("2328 – 1 Jun 2026 – 5pm? Kings B'day – Hare required! –", opts);
    expect(ev).not.toBeNull();
    expect(ev!.location).toBe("5pm? Kings B'day");
    expect(ev!.hares).toBeNull();
  });

  it("handles bare Hare required (no exclamation) and Hare wanted variants (#1521)", () => {
    const a = parseCapitalRunLine("2330 – 15 Jun 2026 – Hare required –", opts);
    expect(a?.location).toBeNull();
    expect(a?.hares).toBeUndefined();

    const b = parseCapitalRunLine("2331 – 22 Jun 2026 – Hare wanted –", opts);
    expect(b?.location).toBeNull();
    expect(b?.hares).toBeUndefined();
  });

  it("takes a start time typed in front of the venue out of it (#4148)", () => {
    const ev = parseCapitalRunLine("2359 – 28 December 2026 – 4pm Carlucci Land Mini Golf – Handle", {
      ...opts,
      usualStart: "18:30",
    });
    expect(ev).toMatchObject({ date: "2026-12-28", startTime: "16:00", location: "Carlucci Land Mini Golf", hares: "Handle" });
  });

  it("uses the panel's usual time for a run that names none", () => {
    const ev = parseCapitalRunLine("2360 – 4 January 2027 – Seatoun Clubhouse – Corpuscle", { ...opts, usualStart: "18:30" });
    expect(ev).toMatchObject({ startTime: "18:30", location: "Seatoun Clubhouse" });
  });

  it("clears the venue when the segment holds only a time", () => {
    const ev = parseCapitalRunLine("2360 – 4 January 2027 – 4pm – Corpuscle", opts);
    expect(ev).toMatchObject({ startTime: "16:00", location: null, hares: "Corpuscle" });
  });

  it("returns null for non-run lines", () => {
    expect(parseCapitalRunLine("Click here for the Latest Trash: Run 2325", opts)).toBeNull();
    expect(parseCapitalRunLine("Runs start at 6:30pm unless otherwise noted.", opts)).toBeNull();
    expect(parseCapitalRunLine("", opts)).toBeNull();
  });
});

describe("CapitalH3Adapter.fetch", () => {
  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const FIXTURE = `<!DOCTYPE html><html><body>
    <div class="panel-body-text">
      <div id="notices-prevContent-242832">
        <p>Click here for the Latest Trash: Run 2325</p>
        <p>Runs start at 6:30pm unless otherwise noted.</p>
        <p><span>2326</span> – <span>18 May 2026</span> – <span>The Bond Sports Bar</span> – <span>Geestring</span></p>
        <p><span>2327</span> – <span>25 May 2026</span> – <span>The Bridge Bar</span> – <span>Scrac Thing</span></p>
        <p><span>2328</span> – <span>1 Jun 2026</span> – <span>5pm? Kings B'day</span> – <span>Hare required!</span> –</p>
        <p><span>2329</span> – <span>8 Jun 2026</span> – <span>Hare required!</span> –</p>
      </div>
    </div>
  </body></html>`;

  it("extracts run rows from the notices panel + skips header/footer paragraphs", async () => {
    mockedBrowserRender.mockResolvedValue(FIXTURE);
    const adapter = new CapitalH3Adapter();
    const result = await adapter.fetch(makeSource(), { days: 365 });

    expect(result.errors).toEqual([]);
    expect(result.events.length).toBe(4);
    expect(result.events[0].date).toBe("2026-05-18");
    expect(result.events[0].runNumber).toBe(2326);
    expect(result.events[0].hares).toBe("Geestring");
    // "Runs start at 6:30pm unless otherwise noted." applies to every row here.
    expect(new Set(result.events.map((e) => e.startTime))).toEqual(new Set(["18:30"]));
    expect(result.events[1].location).toBe("The Bridge Bar");
    // Row 2329 (#1523): source has only 3 segments — Hare required! must emit
    // `location: null` (explicit clear, scrubs stale data) rather than slotting
    // into location. `hares` stays undefined (segment missing in source).
    const row2329 = result.events.find((e) => e.runNumber === 2329);
    expect(row2329).toBeDefined();
    expect(row2329!.location).toBeNull();
    expect(row2329!.hares).toBeUndefined();
    expect(result.diagnosticContext?.eventsParsed).toBe(4);
  });

  it("returns the fetch failure when browserRender errors", async () => {
    mockedBrowserRender.mockRejectedValueOnce(new Error("502 challenge"));
    const adapter = new CapitalH3Adapter();
    const result = await adapter.fetch(makeSource(), { days: 180 });
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toMatch(/Browser render failed/);
  });

  it("fails closed when the notices panel is absent (degraded page)", async () => {
    // No `notices-prevContent-*` element — render succeeded but page content
    // is not what we expect. Surface as error so reconcile doesn't cancel
    // live events on a clean-but-empty scrape.
    mockedBrowserRender.mockResolvedValue('<!DOCTYPE html><html><body><div class="panel-body-text"><p>Maintenance window</p></div></body></html>');
    const adapter = new CapitalH3Adapter();
    const result = await adapter.fetch(makeSource(), { days: 180 });
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toMatch(/notices-prevContent-\* panel not found/);
  });
});
