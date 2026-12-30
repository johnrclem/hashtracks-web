import * as cheerio from "cheerio";
import {
  parseHHHSDate,
  parseHHHSRow,
  buildColumnMap,
  buildTitle,
  extractRunName,
  HHHSAdapter,
  parseHHHSNextRun,
} from "./hhhs";
import type { Source } from "@/generated/prisma/client";
import { readFileSync } from "node:fs";
import path from "node:path";

vi.mock("../safe-fetch", () => ({ safeFetch: vi.fn() }));
import { safeFetch } from "../safe-fetch";

/** Live `wix-visual-data.appspot.com/api/file` payload for comp-jxzijgcm (2026-11-10), 5 rows kept. */
const TABLE_MASTER_FILE = readFileSync(
  path.join(__dirname, "fixtures/hhhs-table-master-file-2026-11-10.json.fixture"),
  "utf8",
);
const ACCESS_TOKENS = JSON.stringify({
  apps: { "134139f3-f2a0-2c2c-693c-ed22165cfd84": { instance: "test-instance" } },
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-05-18T12:00:00.000Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

// Representative table from the HHHS Wix Table Master iframe (issue #1474).
// Columns: Run#, Date, Hares, Location, Notes — verbatim row text from the
// hareline screenshot.
const FIXTURE_HTML = `
<html>
  <body>
    <table>
      <thead>
        <tr>
          <th>Run#</th>
          <th>Date</th>
          <th>Hares</th>
          <th>Location</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>3289</td>
          <td>9 February 2026</td>
          <td>Committee</td>
          <td>Kranji War Memorial</td>
          <td>AGM and Gisbert Memorial Run - T-Shirts</td>
        </tr>
        <tr>
          <td>3290</td>
          <td>16 February 2026</td>
          <td>Pasi</td>
          <td>42 Ridout Road - Pasi's place</td>
          <td>Pizza on site</td>
        </tr>
        <tr>
          <td>3293</td>
          <td>9 March 2026</td>
          <td>Meinte &amp; Tony</td>
          <td>Toa Payoh E</td>
          <td>Woodleigh Wack &amp; Wail run</td>
        </tr>
        <tr>
          <td>3295</td>
          <td>23 March 2026</td>
          <td>Larry &amp; Stan</td>
          <td>118 Depot Lane</td>
          <td></td>
        </tr>
      </tbody>
    </table>
  </body>
</html>
`;

/** The homepage's "NEXT RUN" paragraphs, as on 30 December 2026. */
function homepage({ run = "3336", date = "4 January 2027", address = "Mandai Road, Track 16, Singapore 729760", onOn = "TBC" } = {}) {
  return ["NEXT RUN", `<span>\u200B</span>Run #${run}: Memorial Run`, `Date : ${date}`, "Hares : Comittee", address,
    `<a href="https://maps.app.goo.gl/abc">Map: MAP</a>`, `OnOn: &nbsp;${onOn}`, "T-Shirt: BYO"]
    .map((line) => `<div><p>${line}</p></div>`).join("");
}

describe("HHHSAdapter", () => {
  describe("parseHHHSNextRun (#4321)", () => {
    const parse = (html: string) => parseHHHSNextRun(cheerio.load(html));

    it("reads the block", () => {
      expect(parse(homepage())).toEqual({
        runNumber: 3336,
        date: "2027-01-04",
        details: {
          location: "Mandai Road, Track 16, Singapore 729760",
          locationUrl: "https://maps.app.goo.gl/abc",
          onAfter: null,
        },
      });
    });

    it.each(["TBC", "", "Location TBA", "To be advised", "Singapore 729760", "Bring a torch"])("takes neither address nor pin while the venue reads %j", (address) => {
      expect(parse(homepage({ address }))?.details).toEqual({ onAfter: null });
    });

    it("reads a labelled address above a blank paragraph", () => {
      const html = homepage({ address: "Location: Mandai Road, Track 16, Singapore 729760</p><p>\u200B" });
      expect(parse(html)?.details).toMatchObject({ location: "Mandai Road, Track 16, Singapore 729760", locationUrl: "https://maps.app.goo.gl/abc" });
    });

    it.each(["to be advised by the Hares", "To be confirmed", "TBC"])("names no on-on for %j", (onOn) => {
      expect(parse(homepage({ onOn }))?.details.onAfter).toBeNull();
    });

    it("reads nothing without the block or its date", () => {
      expect(parse("<p>Checking your request</p>")).toBeNull();
      expect(parse(homepage({ date: "TBC" }))).toBeNull();
    });
  });

  describe("parseHHHSDate", () => {
    it.each([
      ["29 December 2025", "2025-12-29"],
      ["5 January 2026", "2026-01-05"],
      ["9 February 2026", "2026-02-09"],
      ["16 February 2026", "2026-02-16"],
      ["1 May 2027", "2027-05-01"],
      ["04-Jan-27", "2027-01-04"], // #4320: the sheet's format since Dec 2026
      ["16 Feb 26", "2026-02-16"],
    ])("parses %s", (input, expected) => {
      expect(parseHHHSDate(input)).toBe(expected);
    });

    it.each([
      ["", "empty"],
      ["February 16 2026", "month-first"],
      ["16/02/2026", "slash format"],
      ["16 Foo 2026", "invalid month"],
      ["32 March 2026", "invalid day"],
      ["16-Feb-126", "3-digit year"],
    ])("returns null for %s (%s)", (input) => {
      expect(parseHHHSDate(input)).toBeNull();
    });
  });

  describe("buildColumnMap", () => {
    it("maps the canonical HHHS headers", () => {
      const headers = ["Run#", "Date", "Hares", "Location", "Notes"];
      const map = buildColumnMap(headers);
      expect(map.get("runNumber")).toBe(0);
      expect(map.get("date")).toBe(1);
      expect(map.get("hares")).toBe(2);
      expect(map.get("location")).toBe(3);
      expect(map.get("notes")).toBe(4);
    });

    it.each([
      ["Run #", "runNumber"],
      ["RUN#", "runNumber"],
      ["run number", "runNumber"],
      ["Hare", "hares"],
      ["Venue", "location"],
      ["Note", "notes"],
      ["Theme", "notes"],
    ])("normalizes header %s → %s", (header, key) => {
      const map = buildColumnMap([header]);
      expect(map.get(key)).toBe(0);
    });
  });

  describe("buildTitle", () => {
    it("synthesizes 'HHHS Trail #<run>' when a run number is present", () => {
      expect(buildTitle({ date: "2026-02-16", runNumber: 3290 })).toBe(
        "HHHS Trail #3290",
      );
    });

    it("falls back to 'HHHS Run' when the run number is missing", () => {
      expect(buildTitle({ date: "2026-02-16" })).toBe("HHHS Run");
    });

    it("preserves runNumber: 0 (Number.isFinite, not truthiness)", () => {
      // HHHS in practice is #3300+, but the contract must match
      // parseHHHSRow's `Number.isFinite` guard so a hypothetical 0 still
      // renders as "HHHS Trail #0" rather than falling back.
      expect(buildTitle({ date: "2026-02-16", runNumber: 0 })).toBe("HHHS Trail #0");
    });

    it("promotes a run-name-shaped Notes cell to the title (#2212)", () => {
      // The Notes column is the only place HHHS carries a run name. Promote it
      // when a segment reads like a run name (contains "Run"/"Hash")…
      expect(
        buildTitle({
          date: "2026-03-16",
          runNumber: 3294,
          notes: "St Patrick's Day Run",
        }),
      ).toBe("St Patrick's Day Run");
      // …trimming trailing logistics after the " - " separator.
      expect(
        buildTitle({
          date: "2026-02-09",
          runNumber: 3289,
          notes: "AGM and Gisbert Memorial Run - T-Shirts",
        }),
      ).toBe("AGM and Gisbert Memorial Run");
    });

    it("leaves logistics-only Notes synthesized, not promoted (#2212)", () => {
      // "Pizza on site" / "Indian Delights on site" carry no "Run"/"Hash"
      // token — they stay in description, never the title (the case a prior
      // Codex review flagged when Notes was blindly mapped to title).
      expect(
        buildTitle({ date: "2026-02-16", runNumber: 3290, notes: "Pizza on site" }),
      ).toBe("HHHS Trail #3290");
      expect(
        buildTitle({
          date: "2026-02-02",
          runNumber: 3288,
          notes: "Indian Delights on site",
        }),
      ).toBe("HHHS Trail #3288");
    });

    it("never emits the un-shortened 'Hash House Harriers Singapore' prefix (#2025)", () => {
      // The 'Hash House Harriers Singapore H3 Trail #N' titles in #2025 were
      // stale canonical ghosts, not live adapter output. buildTitle always
      // uses the short 'HHHS' kennelCode prefix, which merge.ts rewrites to
      // 'Singapore H3' via friendlyKennelName — so the banner form can never
      // originate here. (Stuck rows were corrected by
      // scripts/cleanup-hhhs-stale-title.ts.)
      const title = buildTitle({ date: "2026-07-06", runNumber: 3310 });
      expect(title).toBe("HHHS Trail #3310");
      expect(title).not.toContain("Hash House Harriers");
    });
  });

  describe("extractRunName", () => {
    it.each([
      ["The King's Birthday Run", "The King's Birthday Run"],
      ["Memorial Run", "Memorial Run"],
      ["Woodleigh Wack & Wail run", "Woodleigh Wack & Wail run"],
      ["Chong Birthday Run - OnOn - Brewhouse next door", "Chong Birthday Run"],
      ["AGM and Gisbert Memorial Run - T-Shirts", "AGM and Gisbert Memorial Run"],
    ])("promotes run-name notes %s → %s", (notes, expected) => {
      expect(extractRunName(notes)).toBe(expected);
    });

    it.each([
      ["Pizza on site"],
      ["Indian Delights on site"],
      [""],
      [undefined],
    ])("returns undefined for logistics-only / empty notes %s", (notes) => {
      expect(extractRunName(notes)).toBeUndefined();
    });
  });

  describe("parseHHHSRow", () => {
    const headers = ["Run#", "Date", "Hares", "Location", "Notes"];
    const columnMap = buildColumnMap(headers);

    it("extracts all five columns for a full row", () => {
      const cells = [
        "3290",
        "16 February 2026",
        "Pasi",
        "42 Ridout Road - Pasi's place",
        "Pizza on site",
      ];
      expect(parseHHHSRow(cells, columnMap)).toEqual({
        date: "2026-02-16",
        runNumber: 3290,
        hares: "Pasi",
        location: "42 Ridout Road - Pasi's place",
        notes: "Pizza on site",
      });
    });

    it("leaves notes undefined when the cell is blank", () => {
      const cells = ["3295", "23 March 2026", "Larry & Stan", "118 Depot Lane", ""];
      const parsed = parseHHHSRow(cells, columnMap);
      expect(parsed?.date).toBe("2026-03-23");
      expect(parsed?.notes).toBeUndefined();
    });

    it("returns null when the date column is unparseable", () => {
      const cells = ["3290", "TBA", "Pasi", "42 Ridout Road", "Pizza on site"];
      expect(parseHHHSRow(cells, columnMap)).toBeNull();
    });

    it("returns null when the date column is empty", () => {
      const cells = ["3290", "", "Pasi", "42 Ridout Road", "Pizza on site"];
      expect(parseHHHSRow(cells, columnMap)).toBeNull();
    });
  });

  describe("fetch()", () => {
    const source = {
      id: "src-hhhs",
      url: "https://www.hhhs.org.sg/hareline",
      type: "HTML_SCRAPER",
    } as unknown as Source;

    async function runFetch(opts?: { days?: number; file?: Response; tokens?: Response; home?: string }) {
      vi.mocked(safeFetch).mockReset().mockImplementation(async (url) => {
        if (String(url).includes("access-tokens")) return opts?.tokens ?? new Response(ACCESS_TOKENS);
        if (String(url) === "https://www.hhhs.org.sg/") {
          return opts?.home ? new Response(opts.home) : new Response("", { status: 403 });
        }
        return opts?.file ?? new Response(TABLE_MASTER_FILE);
      });
      const fetchOpts =
        opts?.days === undefined ? undefined : { days: opts.days };
      return new HHHSAdapter().fetch(source, fetchOpts);
    }

    it("adds the homepage's address, map link and on-on to the next run only (#4321)", async () => {
      const { events } = await runFetch({ home: homepage({ run: "3290", date: "16 February 2026", onOn: "Adam Road Food Centre" }) });
      expect(events.find((e) => e.runNumber === 3290)).toMatchObject({
        location: "Mandai Road, Track 16, Singapore 729760",
        locationUrl: "https://maps.app.goo.gl/abc",
        onAfter: "Adam Road Food Centre",
      });
      expect(events.filter((e) => e.locationUrl)).toHaveLength(1);
    });

    describe("on the days before run 3290", () => {
      beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-02-14T04:00:00Z") }); });
      afterEach(() => { vi.useRealTimers(); });
      const venueOf = async (home?: string) => {
        const { events, errors } = await runFetch({ home });
        expect(errors).toEqual([]);
        return events.find((e) => e.runNumber === 3290)?.location;
      };

      it.each([
        ["is a bot check", "<p>Checking your request</p>"],
        ["does not load", undefined],
        ["has moved on to a later run", homepage({ run: "3291", date: "23 February 2026" })],
      ])("leaves the stored venue alone when the homepage %s", async (_name, home) => {
        expect(await venueOf(home)).toBeUndefined();
      });

      it.each([
        ["still shows last week's run", homepage({ run: "3289", date: "9 February 2026" })],
        ["names no venue yet", homepage({ run: "3290", date: "16 February 2026", address: "TBC" })],
      ])("takes the hareline's venue when the homepage %s", async (_name, home) => {
        expect(await venueOf(home)).toBe("42 Ridout Road - Pasi's place");
      });
    });

    it("reports an error when no row has a readable date (#4320)", async () => {
      const result = await runFetch({ file: new Response(TABLE_MASTER_FILE.replaceAll(/\d{1,2} [A-Z][a-z]+ 20\d\d/g, "2026.02.16")) });
      expect(result.events).toEqual([]);
      expect(result.errors).toEqual([expect.stringContaining("readable date")]);
    });

    it("parses the hareline table end-to-end", async () => {
      const result = await runFetch();

      expect(result.events).toHaveLength(5);
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext).toMatchObject({
        fetchMethod: "table-master-csv",
        adapter: "HHHSAdapter",
        rowsFetched: 5,
        totalEvents: 5,
      });

      const ridout = result.events.find((e) => e.runNumber === 3290);
      expect(ridout).toMatchObject({
        date: "2026-02-16",
        kennelTags: ["hhhs"],
        runNumber: 3290,
        title: "HHHS Trail #3290",
        description: "Pizza on site",
        hares: "Pasi",
        location: "42 Ridout Road - Pasi's place",
        startTime: "18:00",
        sourceUrl: "https://www.hhhs.org.sg/hareline",
      });
    });

    it("synthesizes title and leaves description undefined when Notes is blank", async () => {
      const result = await runFetch();

      const depotLane = result.events.find((e) => e.runNumber === 3295);
      expect(depotLane?.title).toBe("HHHS Trail #3295");
      expect(depotLane?.description).toBeUndefined();
      expect(depotLane?.location).toBe("118 Depot Lane");
    });

    it("promotes the run name from an event-name-shaped Notes row to the title (#2212)", async () => {
      const result = await runFetch();

      const agm = result.events.find((e) => e.runNumber === 3289);
      // Run name promoted to title (trailing "- T-Shirts" logistics trimmed);
      // the full Notes text is preserved verbatim in description.
      expect(agm?.title).toBe("AGM and Gisbert Memorial Run");
      expect(agm?.description).toBe("AGM and Gisbert Memorial Run - T-Shirts");
    });

    it("filters events outside the date window", async () => {
      // Narrow window: 10 days from 2026-05-18 — fixture rows are all
      // Feb/Mar 2026 so none survive.
      const result = await runFetch({ days: 10 });
      expect(result.events).toHaveLength(0);
    });

    it("calls the Table Master file API with the site's instance token and Referer", async () => {
      await runFetch();
      const calls = vi.mocked(safeFetch).mock.calls.filter(([url]) => url !== "https://www.hhhs.org.sg/");
      const [tokenUrl] = calls[0];
      const [fileUrl, init] = calls[1];
      expect(tokenUrl).toBe("https://www.hhhs.org.sg/_api/v1/access-tokens");
      expect(fileUrl).toBe(
        "https://wix-visual-data.appspot.com/api/file?instance=test-instance&compId=comp-jxzijgcm&originCompId=&isSite=true",
      );
      expect(init?.headers).toMatchObject({ Referer: "https://www.hhhs.org.sg/" });
    });

    it("fails loud when the token or file call fails", async () => {
      const noToken = await runFetch({ tokens: new Response(JSON.stringify({ apps: {} })) });
      expect(noToken.errors[0]).toMatch(/no Table Master instance token/);
      const forbidden = await runFetch({ file: new Response("Forbidden", { status: 403 }) });
      expect(forbidden.events).toEqual([]);
      expect(forbidden.errors[0]).toMatch(/Table Master file HTTP 403/);
    });

    it("fails loud on a CSV without a Date column instead of returning zero runs", async () => {
      const result = await runFetch({ file: new Response(JSON.stringify({ csvData: "a,b\r\n1,2\r\n" })) });
      expect(result.events).toEqual([]);
      expect(result.errors[0]).toMatch(/no Date column/);
    });
  });
});
