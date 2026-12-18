import { readFileSync } from "node:fs";
import path from "node:path";
import { LAOS_PAGES, announcementLines, parseLaosDate, parseLaosPage } from "./laos-hash";

// The three live hashlaos.com pages via WP REST (2026-11-05), contact lines removed.
const PAGES: Record<string, { modified: string; rendered: string }> = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures/laos-hash-pages-2026-11-05.json.fixture"), "utf-8"),
);
const spec = (id: number) => LAOS_PAGES.find((p) => p.id === id)!;
const parse = (id: number) => parseLaosPage(PAGES[id].rendered, new Date(`${PAGES[id].modified}Z`), spec(id));

describe("parseLaosDate", () => {
  const modified = new Date("2026-11-05T03:00:00Z");
  it.each([
    ["This Monday, the 2nd of November, A2B 5:30", "2026-11-02"],
    ["Saturday 07 #, November, Hash-run no. 1569", "2026-11-07"],
    ["November (no 199 ) is postponed ! / shifted to the o5# of December", "2026-12-05"],
    // #3086: a zero-padded day ("021#") and a spaced ordinal ("19 th").
    ["Saturday  021#,  November Hash-run no. 1571", "2026-11-21"],
    ["Saturday 19 th December Run no. : 1575 the hare is Batman", "2026-12-19"],
  ])("%s → %s", (text, expected) => {
    expect(parseLaosDate(text, modified)).toBe(expected);
  });
  it("rolls into the next year near New Year", () => {
    expect(parseLaosDate("Monday the 4th of January", new Date("2026-12-30T00:00:00Z"))).toBe("2027-01-04");
  });
  it("returns null with no day+month", () => {
    expect(parseLaosDate("No hash this week", modified)).toBeNull();
  });
});

describe("announcementLines", () => {
  it("stops before the fee/FUI/contact blurb", () => {
    const lines = announcementLines(PAGES[22].rendered);
    expect(lines[0]).toContain("Hash-run no. 1569");
    expect(lines.some((l) => l.startsWith("FUI:"))).toBe(false);
  });
});

describe("parseLaosPage", () => {
  it("VH3 Monday page", () => {
    expect(parse(78)).toEqual({
      date: "2026-11-02",
      kennelTags: ["vh3-la"],
      runNumber: 2514,
      startTime: "17:30",
      hares: "Happy Dancer",
      location: "Ban Lao Beer Garden",
      locationUrl: "https://goo.gl/maps/QcLCFDaSSiLbcCx56",
      description: "A to B: Ban Lao Beer Garden → Sticky Fingers",
      sourceUrl: "https://hashlaos.com/monday-map/",
    });
  });
  it("VBH3 Saturday bush page (venue not decided yet)", () => {
    expect(parse(22)).toMatchObject({
      date: "2026-11-07",
      kennelTags: ["vbh3-la"],
      runNumber: 1569,
      startTime: "16:30",
      hares: "NAKED",
      location: undefined,
    });
  });
  it("Bike hash page (postponed to December)", () => {
    expect(parse(26)).toMatchObject({
      date: "2026-12-05",
      kennelTags: ["vbikeh3-la"],
      runNumber: 199,
      startTime: "09:30",
      hares: "SPUD",
      location: "JOMA Cafe near the Nam Phu Fountain",
    });
  });
  it("VBH3 page with a spaced ordinal and 'Run no. :' (#3086)", () => {
    // Announcement lines of the live page (WP REST, modified 2026-12-17), contact lines left out.
    const rendered = `<p>Saturday 19 th December<br />Run no. : 1575<br />the hare is Batman<br />ATTENTION ATTENTION NEW STARTING TIME: be there at 4 pm., run start 4:30 pm.sharp !!</p>`;
    expect(parseLaosPage(rendered, new Date("2026-12-17T04:59:27Z"), spec(22))).toMatchObject({
      date: "2026-12-19",
      kennelTags: ["vbh3-la"],
      runNumber: 1575,
      startTime: "16:30",
      hares: "Batman",
    });
  });
  it("returns null when no date is stated", () => {
    expect(parseLaosPage("<p>No hash this week, see you next Monday</p>", new Date(), spec(78))).toBeNull();
  });
});

describe("parseLaosPage — Location: line (#2816)", () => {
  it("reads the labelled venue and map pin", () => {
    const rendered = `<p>Saturday 07 #, November, Hash-run no. 1569, hare is “NAKED”<br />Start run at 4:30 pm., pay as you go<br />Location: Done Pamai village, Happy Endings Shop<br />PIN Google maps: https://maps.app.goo.gl/Ump4znCNufPW8RHa7</p>`;
    const event = parseLaosPage(rendered, new Date("2026-11-06T04:04:55Z"), spec(22));
    expect(event?.location).toBe("Done Pamai village, Happy Endings Shop");
    expect(event?.locationUrl).toBe("https://maps.app.goo.gl/Ump4znCNufPW8RHa7");
  });
});
