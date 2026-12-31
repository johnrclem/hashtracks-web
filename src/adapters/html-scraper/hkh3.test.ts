import { describe, it, expect, vi, afterEach } from "vitest";
import {
  parseHkh3Homepage,
  nextMondayOnOrAfter,
  expectedRunNumber,
  parseRunNumberAnchor,
  Hkh3Adapter,
} from "./hkh3";
import * as safeFetchModule from "../safe-fetch";

vi.mock("../safe-fetch");
vi.mock("@/pipeline/structure-hash", () => ({ generateStructureHash: () => "h" }));

const FIXTURE = `
<html><body>
<div class="content">
  <h2>Next H4 Run</h2>
  <p style="text-align: left;">Run Number 2969</p>
  <div>
    <span style="font-size: large;"><b>Location</b>: <a href="https://maps.app.goo.gl/gxCPV8ZLegCWebTX8?g_st=ac" target="_blank" rel="noopener">Hollywood Park Road</a></span>
  </div>
  <div><span style="font-size: large;"><b>Format: </b>A to A. Bag drop 5:30pm for Walkers</span></div>
  <div><span><b>Bus</b>: No</span></div>
  <div><span><b>ONONON</b>: Yes</span></div>
  <div>***BRING HEAD TORCH***</div>
</div>
<div>
  <h2>Contrary to our reputation,.. we DO welcome visitors</h2>
</div>
</body></html>
`;

describe("nextMondayOnOrAfter", () => {
  it("returns the same date when input is a Monday", () => {
    // 2026-04-27 is a Monday
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 27)))).toBe("2026-04-27");
  });

  it("returns next Monday when input is Tuesday", () => {
    // 2026-04-28 (Tue) → 2026-05-04 (Mon)
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 28)))).toBe("2026-05-04");
  });

  it("returns next Monday when input is Sunday", () => {
    // 2026-04-26 (Sun) → 2026-04-27 (Mon)
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 26)))).toBe("2026-04-27");
  });

  it("crosses month boundary correctly", () => {
    // 2026-04-30 (Thu) → 2026-05-04 (Mon)
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 30)))).toBe("2026-05-04");
  });

  // ── #1284: HK-timezone + 18:00 run-time awareness ──
  it("(#1284) Monday before 18:00 HK → that Monday", () => {
    // 09:00 UTC on Mon 2026-04-27 = 17:00 HK (run hasn't happened yet).
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 27, 9, 0)))).toBe("2026-04-27");
  });

  it("(#1284) Monday after 18:00 HK → next Monday (run already happened)", () => {
    // 11:00 UTC on Mon 2026-04-27 = 19:00 HK — past the run, so roll forward.
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 27, 11, 0)))).toBe("2026-05-04");
  });

  it("(#1284) Monday exactly at 18:00 HK rolls forward", () => {
    // 10:00 UTC on Mon 2026-04-27 = 18:00 HK (run start).
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 3, 27, 10, 0)))).toBe("2026-05-04");
  });

  it("(#1284) Sunday-evening UTC that is already Monday in HK resolves to that HK Monday", () => {
    // Sun 2026-05-03 17:00 UTC = Mon 2026-05-04 01:00 HK.
    expect(nextMondayOnOrAfter(new Date(Date.UTC(2026, 4, 3, 17, 0)))).toBe("2026-05-04");
  });
});

describe("parseHkh3Homepage", () => {
  const today = new Date(Date.UTC(2026, 3, 27)); // Monday 2026-04-27

  it("extracts run number, location, location URL, and start time", () => {
    const event = parseHkh3Homepage(FIXTURE, "https://hkhash.com/", today);
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(2969);
    expect(event!.location).toBe("Hollywood Park Road");
    expect(event!.locationUrl).toBe("https://maps.app.goo.gl/gxCPV8ZLegCWebTX8?g_st=ac");
    expect(event!.startTime).toBe("18:00");
    expect(event!.kennelTags[0]).toBe("hkh3");
    expect(event!.title).toBe("HK H3 Run #2969");
    expect(event!.date).toBe("2026-04-27");
  });

  it("includes the format string in description", () => {
    const event = parseHkh3Homepage(FIXTURE, "https://hkhash.com/", today);
    expect(event!.description).toContain("Run #2969");
    expect(event!.description).toContain("A to A");
  });

  it("returns null when homepage lacks 'Next H4 Run' block", () => {
    const empty = "<html><body><p>Not the homepage</p></body></html>";
    expect(parseHkh3Homepage(empty, "https://hkhash.com/", today)).toBeNull();
  });

  it("falls back to generic title when run number is missing", () => {
    const noRun = `<html><body>
      <h2>Next H4 Run</h2>
      <div>Location: Some Place</div>
    </body></html>`;
    const event = parseHkh3Homepage(noRun, "https://hkhash.com/", today);
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBeUndefined();
    expect(event!.title).toBe("HK H3 Weekly Run");
  });

  it("uses next Monday when scraped on a non-Monday", () => {
    const tuesday = new Date(Date.UTC(2026, 3, 28));
    const event = parseHkh3Homepage(FIXTURE, "https://hkhash.com/", tuesday);
    expect(event!.date).toBe("2026-05-04");
  });

  // Real-site fixture: hkhash.com renders the heading as <p><strong>Next H4 Run</strong></p>
  // inside a WPBakery wpb_text_column block, NOT as <h2>. The container-finder
  // must walk up the DOM until it finds the section that holds both the
  // heading and the labeled fields.
  it("parses the live <p><strong>Next H4 Run</strong></p> WPBakery layout", () => {
    const wpbakery = `<html><body>
      <div class="vc_row">
        <div class="vc_column">
          <div class="wpb_text_column"><div class="wpb_wrapper">
            <p><strong>Next H4 Run</strong></p>
            <p>Run Number 2970</p>
            <div><span><b>Location</b>: <a href="https://maps.app.goo.gl/abc">Trail Park</a></span></div>
            <div><span><b>Format</b>: B to A</span></div>
          </div></div>
        </div>
      </div>
    </body></html>`;
    const event = parseHkh3Homepage(wpbakery, "https://hkhash.com/", today);
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(2970);
    expect(event!.location).toBe("Trail Park");
    expect(event!.locationUrl).toBe("https://maps.app.goo.gl/abc");
  });
});

describe("parseHkh3Homepage — prose containing a label word (#2584)", () => {
  it("keeps the full venue when it mentions 'location' in prose", () => {
    const venue =
      "Old Wan Chai, up Stone Nullah Lane, past the American Quality Dyrclean, the Yellow House, the Blue House until you reach Stone Nullah Lane Garden and Pagoda (notably the hare's first run was set from this very location up to the top of \"Mount Cameron\", never to be repeated again!!!)";
    const html = FIXTURE.replace("Hollywood Park Road", venue).replace("Run Number 2969", "Run Number 2979");
    const ev = parseHkh3Homepage(html, "https://hkhash.com/", new Date(Date.UTC(2026, 6, 1)));
    expect(ev?.location).toBe(venue);
    expect(ev?.description).toBe("Run #2979 — Format: A to A. Bag drop 5:30pm for Walkers — BRING HEAD TORCH");
  });
});

describe("runNumberAnchor stale-homepage guard (G7)", () => {
  const anchor = { runNumber: 2988, date: "2026-09-07" };

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it("counts one run per Monday from the anchor", () => {
    expect(expectedRunNumber("2026-09-07", anchor)).toBe(2988);
    expect(expectedRunNumber("2026-11-09", anchor)).toBe(2997);
    expect(expectedRunNumber("2026-07-06", anchor)).toBe(2979);
  });

  it("rejects malformed anchors", () => {
    expect(parseRunNumberAnchor({ runNumber: "2988", date: "2026-09-07" })).toBeUndefined();
    expect(parseRunNumberAnchor({ runNumber: 2988, date: "Sep 7" })).toBeUndefined();
    expect(parseRunNumberAnchor(anchor)).toEqual(anchor);
  });

  const fetchWith = async (now: string, config: unknown, shownRun = 2988) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    vi.mocked(safeFetchModule.safeFetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => FIXTURE.replace("Run Number 2969", `Run Number ${shownRun}`),
    } as never);
    return new Hkh3Adapter().fetch({ id: "s", url: "https://hkhash.com/", config } as never);
  };

  it("emits nothing when the page still shows a run that has already happened", async () => {
    // Nov 2026: the page still says #2988 (held 2026-09-07); the next Monday expects #2997.
    const r = await fetchWith("2026-11-03T04:00:00Z", { runNumberAnchor: anchor });
    expect(r.events).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(r.diagnosticContext).toMatchObject({ staleHomepage: true, expectedZero: true, expectedRunNumber: 2997 });
  });

  it("fails loud once the page is more than 13 weeks behind the anchor", async () => {
    // 2027-01-07 → next Monday 2027-01-11 expects #3006; page still #2988 → 18 weeks behind.
    const r = await fetchWith("2027-01-07T04:00:00Z", { runNumberAnchor: anchor });
    expect(r.events).toEqual([]);
    expect(r.errors[0]).toMatch(/18 weeks behind.*runNumberAnchor/);
    expect(r.diagnosticContext).toMatchObject({ weeksBehind: 18 });
  });

  it("emits the run on the next Monday when the page is current", async () => {
    const r = await fetchWith("2026-09-03T04:00:00Z", { runNumberAnchor: anchor });
    expect(r.events.map((e) => [e.date, e.runNumber])).toEqual([["2026-09-07", 2988]]);
  });

  describe("dormantRunNumber (#3966)", () => {
    const config = { runNumberAnchor: anchor, dormantRunNumber: 2988 };

    it("stays quiet while the page shows the known old run, however old", async () => {
      const r = await fetchWith("2027-06-03T04:00:00Z", config);
      expect(r.events).toEqual([]);
      expect(r.errors).toEqual([]);
      expect(r.diagnosticContext).toMatchObject({ staleHomepage: true, expectedZero: true });
    });

    // Next Monday 2027-01-11 expects #3006. A club back from a break resumes at
    // #2989 (17 behind); #3000 is behind by less than the 13-week limit.
    it.each([2989, 3000])("fails loud when the page moves on to #%i, behind the anchor", async (shown) => {
      const r = await fetchWith("2027-01-07T04:00:00Z", config, shown);
      expect(r.events).toEqual([]);
      expect(r.errors[0]).toMatch(new RegExp(`now shows run #${shown}.*active again`));
    });

    it("emits the run when the page comes back on the expected number", async () => {
      const r = await fetchWith("2027-01-07T04:00:00Z", config, 3006);
      expect(r.errors).toEqual([]);
      expect(r.events.map((e) => [e.date, e.runNumber])).toEqual([["2027-01-11", 3006]]);
    });

    it("ignores a malformed value", async () => {
      const r = await fetchWith("2027-01-07T04:00:00Z", { ...config, dormantRunNumber: "2988" });
      expect(r.errors[0]).toMatch(/18 weeks behind/);
    });
  });

  it("keeps the old behavior when no anchor is configured", async () => {
    const r = await fetchWith("2026-11-03T04:00:00Z", null);
    expect(r.events).toHaveLength(1);
  });
});

describe("ONONON, notes and trail type (#3985)", () => {
  const parse = (onOnOn: string) =>
    parseHkh3Homepage(FIXTURE.replace("<b>ONONON</b>: Yes", `<b>ONONON</b>: ${onOnOn}`), "https://hkhash.com/", new Date(Date.UTC(2026, 4, 1)));

  it("reads the on-after venue", () => {
    expect(parse("Local Tucker")?.onAfter).toBe("Local Tucker");
  });

  it("clears it when the line only says there is one", () => {
    expect(parse("Yes")?.onAfter).toBeNull();
  });
});
