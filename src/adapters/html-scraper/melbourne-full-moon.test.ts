import type { Source } from "@/generated/prisma/client";

vi.mock("../utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils")>()),
  fetchHTMLPage: vi.fn(),
}));

import { fetchHTMLPage } from "../utils";
import {
  MelbourneFullMoonAdapter,
  pageLines,
  parseClock,
  parseNextRun,
  parseRunDate,
  parseWriteUps,
  readFields,
} from "./melbourne-full-moon";

const HOME_URL = "https://sites.google.com/view/melbournefullmoonhash";
const WRITE_UP_URL = `${HOME_URL}/last-run`;

/** Google Sites markup: a paragraph of inline spans per line, as on the live home page (9 Dec 2026). */
function p(...spans: string[]): string {
  return `<p>${spans.map((s) => `<span>${s}</span>`).join("")}</p>`;
}

function homeHtml(run = HOME_RUN): string {
  return `<html><body><nav><ul><li><a href="/view/melbournefullmoonhash/Home">1 Home</a></li>
<li><a href="/view/melbournefullmoonhash/last-run">3 Write Up of Recent Runs</a></li></ul></nav>
<div><div>${p("Melbourne Howlers Full Moon")}${p(" Hash House Harriers")}${run}${p("About Us")}
${p("The Melbourne Howlers Full Moon Hash House Harriers is a group of cross-country runners and walkers.")}
${p("Trails for a run/walk are set on the Sunday nearest the full moon and commence at 3.00 p.m. in winter.")}</div></div>
<script>var x = "Next Run/Walk #999";</script></body></html>`;
}

const HOME_RUN = [
  p("Next Run/Walk", " ", "#31", "5", " "),
  p("Date   ", ":   ", "<span>\t</span>", "Sunday ", "20 December ", "2026 - ", "Last ", "of the year and with a Christmas theme!  "),
  p("Time  :   ", "<span>\t</span>", "3:45 for a 4", ".00 ", "p", "m", " ", "start"),
  p("Hare", ":   ", "John (Klingon) Perkins"),
  p("Venue: ", "Long Forest Conservation Nature Reserve, Long Forest Road, Merrimu"),
  p("On-After:  At Kok Up and Punch's home "),
  p("Run and Walk Starting time will be 4:00pm.  Please arrive by 3:45 to settle in."),
  p("RSVP:  Please let us know if you're coming!  Text E&amp;B on 0419 637 129."),
  p("Please call 0412 345 678 if you get lost."),
  p("Questions? Email gierckie@tpg.com.au or call (03) 9876 5432."),
  p("This is the Christmas run; come in ", "Christmas outfit", "."),
].join("\n");

const WRITE_UPS_HTML = `<html><body><div>
${p("Write Up of Recent Runs")}
${p("Run # 314")}
${p("Sunday 22 November 2026")}
${p("Location: Yarra Bend Rd Playground, Yarra Bend Rd, Fairfield")}
${p("Hare: Rowan (Cooch) and Lorraine (E&amp;B)")}
${p("Pt 1: Hares’ Report - With E&amp;B away in China until one week prior …")}
${p("Next Full Moon: Run No. 315 Date: 20 December 2026")}
${p("Hare: Klingon")}
${p("Run No. 309 AGPU")}
${p("Sunday 28th June 2026")}
${p("Location: Hobbs Road, Gisborne")}
${p("Hares: John “Kokup” and Judy “Punch” Leckie")}
${p("Charges")}
${p("Hare: Point Post.")}
${p("Run No. 302 Sunday 7th December 2025 Location: Braeside Park, Braeside Hares: Mike “Pol Pot” Hodgson")}
${p("Pol Pot managed to double book his Sunday and needed a little help from Phantom.")}
${p("Run No 284 on Sunday 23 June, 2024 at 3.00 pm")}
${p("Bullengarook Recreation Reserve, 683 Bacchus Marsh Road, Bullengarook.")}
${p("Hares are John (Kokup) &amp; Judy (Punch) Leckie.")}
${p("Run No 273")}
${p("Sunday 4th June 2023 at 3.00 pm")}
${p("Run Site: The Cross’ Mount Macedon, Melways 509 H10")}
${p("Hares: Punch and Kokup")}
${p("Run No 272")}
${p("Sunday 7 May at 3.00 pm")}
${p("Run Site: Currawong Bush Park, Doncaster East. Melways 34 H6")}
${p("Hares: Brian ‘Dr Dementia’ and Robyn ‘Red Breast’ Walsh.")}
${p("Run No 271")}
${p("Sunday 2 April, 2023")}
${p("O’Briens Crossing in the Lerderderg Gorge State Park.")}
${p("Run no 238")}
${p("Sunday 15 September 2019 at 3.00 pm")}
${p("Hares – Bloodsukka, Bo Boo, Yogi Bear")}
${p("Location – Take Wellington Rod / State Road 18 and turn right into Stud Road")}
${p("Run no 237")}
${p("Sunday 18 August 2019 at 3.00 pm")}
${p("Hares – John (Klingon) Perkins")}
${p("Location – Koomba Park, Wantirna")}
${p("Melway - 63 D5")}
</div></body></html>`;

describe("pageLines", () => {
  it("joins a paragraph's spans and drops scripts", () => {
    const lines = pageLines(homeHtml());
    expect(lines).toContain("Next Run/Walk #315");
    expect(lines).toContain("Time : 3:45 for a 4.00 pm start");
    expect(lines.some((line) => line.includes("#999"))).toBe(false);
  });
});

describe("parseRunDate", () => {
  it.each([
    ["Sunday 20 December 2026 - Last of the year", "2026-12-20"],
    ["Sunday 27th September 2026", "2026-09-27"],
    ["Sunday 16 th February 2025 at 4.00 pm", "2025-02-16"],
    ["Sunday 5 October, 2025 at 4.00 pm", "2025-10-05"],
    ["Run No. 254 – 21 November 2021", "2021-11-21"],
  ])("%s → %s", (text, date) => {
    expect(parseRunDate(text)).toBe(date);
  });

  it.each(["Sunday 7 May at 3.00 pm", "Next run: TBA", "31 February 2026"])("%s → undefined", (text) => {
    expect(parseRunDate(text)).toBeUndefined();
  });
});

describe("parseClock", () => {
  it.each([
    ["3:45 for a 4.00 pm start", "16:00"],
    ["Sunday 23 June, 2024 at 3.00 pm", "15:00"],
    ["Run starts at 6:23pm", "18:23"],
    ["4 p.m.", "16:00"],
    ["11am", "11:00"],
    ["3.45pm for a 4.00pm start", "16:00"],
    ["3:30 pm for 4 pm", "16:00"],
  ])("%s → %s", (text, time) => {
    expect(parseClock(text)).toBe(time);
  });

  it.each(["3:45 to settle in", "Melway 122 B9", "13 pm"])("%s → undefined", (text) => {
    expect(parseClock(text)).toBeUndefined();
  });
});

describe("readFields", () => {
  it("splits several labels on one line and keeps the first value per field", () => {
    expect(
      readFields(["Location: Braeside Park, Braeside Hares: Mike “Pol Pot” Hodgson", "Hare: Later Charge"]),
    ).toEqual({ location: "Braeside Park, Braeside", hares: "Mike “Pol Pot” Hodgson" });
  });

  it("reads the 2019 dash form only at the start of a line", () => {
    expect(readFields(["Hares – Joan and Alan", "Melway - 63 D5", "the hares – not a label"])).toEqual({
      hares: "Joan and Alan",
    });
  });
});

describe("parseNextRun", () => {
  it("reads the next run from the live home page layout", () => {
    const { event, problem } = parseNextRun(pageLines(homeHtml()), HOME_URL);
    expect(problem).toBeUndefined();
    expect(event).toEqual({
      date: "2026-12-20",
      kennelTags: ["melbourne-full-moon"],
      runNumber: 315,
      startTime: "16:00",
      hares: "John (Klingon) Perkins",
      location: "Long Forest Conservation Nature Reserve, Long Forest Road, Merrimu",
      onAfter: "At Kok Up and Punch's home",
      description: [
        "Last of the year and with a Christmas theme!",
        "Run and Walk Starting time will be 4:00pm. Please arrive by 3:45 to settle in.",
        "This is the Christmas run; come in Christmas outfit.",
      ].join("\n"),
      sourceUrl: HOME_URL,
    });
  });

  it("keeps phone numbers and the RSVP line out of the description", () => {
    const description = parseNextRun(pageLines(homeHtml()), HOME_URL).event?.description ?? "";
    expect(description).not.toMatch(/0419|0412|9876|@|RSVP/);
  });

  it("clears hares and venue left as placeholders, and leaves an absent on-after alone", () => {
    const run = [p("Next Run/Walk #316"), p("Date : Sunday 17 January 2027"), p("Hare : TBA"), p("Venue: TBC")].join("");
    const { event } = parseNextRun(pageLines(homeHtml(run)), HOME_URL);
    expect(event?.date).toBe("2027-01-17");
    expect(event?.hares).toBeNull();
    expect(event?.location).toBeNull();
    expect(event?.onAfter).toBeUndefined();
    expect(event?.startTime).toBeUndefined();
  });

  it("stops the block after a fixed number of lines when 'About Us' is missing", () => {
    const filler = Array.from({ length: 40 }, (_, i) => p(`Footer line ${i}`)).join("");
    const html = `<html><body>${HOME_RUN}${filler}${p("Location: Not The Venue")}</body></html>`;
    const { event } = parseNextRun(pageLines(html), HOME_URL);
    expect(event?.location).toBe("Long Forest Conservation Nature Reserve, Long Forest Road, Merrimu");
    expect(event?.description).not.toContain("Footer line 30");
  });

  it("reports a missing heading", () => {
    expect(parseNextRun(pageLines(homeHtml(p("Our next run will be announced soon."))), HOME_URL)).toEqual({
      problem: "the home page has no 'Next Run' heading",
    });
  });

  it("reports a run without a date", () => {
    const run = [p("Next Run/Walk #316"), p("Date : TBA"), p("Hare : Klingon")].join("");
    expect(parseNextRun(pageLines(homeHtml(run)), HOME_URL)).toEqual({
      problem: "the next run (#316) has no readable date",
    });
  });
});

describe("parseWriteUps", () => {
  const { events, undated } = parseWriteUps(pageLines(WRITE_UPS_HTML), WRITE_UP_URL);
  const byRun = new Map(events.map((event) => [event.runNumber, event]));

  it("reads every run header, but not the 'Next Full Moon' line", () => {
    expect(events.map((event) => event.runNumber)).toEqual([314, 309, 302, 284, 273, 272, 271, 238, 237]);
    expect(undated).toEqual([]);
  });

  it("reads the date and fields just below the header", () => {
    expect(byRun.get(314)).toEqual({
      date: "2026-11-22",
      kennelTags: ["melbourne-full-moon"],
      runNumber: 314,
      startTime: undefined,
      hares: "Rowan (Cooch) and Lorraine (E&B)",
      location: "Yarra Bend Rd Playground, Yarra Bend Rd, Fairfield",
      sourceUrl: WRITE_UP_URL,
    });
  });

  it("ignores a circle charge's 'Hare:' further down the write-up", () => {
    expect(byRun.get(309)?.hares).toBe("John “Kokup” and Judy “Punch” Leckie");
  });

  it("reads a header that carries the date and fields on one line", () => {
    expect(byRun.get(302)).toMatchObject({
      date: "2025-12-07",
      location: "Braeside Park, Braeside",
      hares: "Mike “Pol Pot” Hodgson",
    });
  });

  it("reads the start time from the date line", () => {
    expect(byRun.get(284)).toMatchObject({ date: "2024-06-23", startTime: "15:00" });
    expect(byRun.get(284)?.hares).toBeUndefined();
    expect(byRun.get(284)?.location).toBeUndefined();
  });

  it("gives a year-less date the year that fits between its neighbouring runs", () => {
    expect(byRun.get(272)).toMatchObject({
      date: "2023-05-07",
      startTime: "15:00",
      location: "Currawong Bush Park, Doncaster East. Melways 34 H6",
      hares: "Brian ‘Dr Dementia’ and Robyn ‘Red Breast’ Walsh",
    });
  });

  it("reads the 2019 dash labels and drops directions given as a location", () => {
    expect(byRun.get(237)).toMatchObject({ date: "2019-08-18", hares: "John (Klingon) Perkins", location: "Koomba Park, Wantirna" });
    expect(byRun.get(238)).toMatchObject({ hares: "Bloodsukka, Bo Boo, Yogi Bear", location: null });
  });

  it("reports a header with no date, and doesn't read prose like '2 may' as one", () => {
    const html = [p("Run No 400"), p("Only 2 may have finished it."), p("Run No 399"), p("Sunday 4 April 2027")].join("");
    expect(parseWriteUps(pageLines(html), WRITE_UP_URL)).toMatchObject({
      events: [{ runNumber: 399, date: "2027-04-04" }],
      undated: [400],
    });
  });
});

describe("MelbourneFullMoonAdapter.fetch", () => {
  const source = { url: HOME_URL, scrapeDays: 3650, config: { upcomingOnly: true } } as unknown as Source;

  function page(html: string) {
    return { ok: true as const, html, structureHash: "hash", fetchDurationMs: 5 };
  }
  function failed(message: string) {
    return { ok: false as const, result: { events: [], errors: [message] } };
  }
  function serve(home: unknown, writeUps: unknown) {
    vi.mocked(fetchHTMLPage).mockImplementation(async (url: string) =>
      (url === WRITE_UP_URL ? writeUps : home) as never,
    );
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    vi.mocked(fetchHTMLPage).mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the next run and the write-ups, oldest first", async () => {
    serve(page(homeHtml()), page(WRITE_UPS_HTML));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 3650 });
    expect(vi.mocked(fetchHTMLPage).mock.calls.map(([url]) => url).sort()).toEqual([HOME_URL, WRITE_UP_URL]);
    expect(result.errors).toEqual([]);
    expect(result.events.map((event) => event.runNumber)).toEqual([237, 238, 271, 272, 273, 284, 302, 309, 314, 315]);
    expect(result.events.at(-1)).toMatchObject({ date: "2026-12-20", sourceUrl: HOME_URL });
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: null });
  });

  it("prefers the home page's record when a write-up shares its date", async () => {
    const writeUp = [p("Run No. 315"), p("Sunday 20 December 2026"), p("Location: Somewhere Else")].join("");
    serve(page(homeHtml()), page(writeUp));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 3650 });
    expect(result.events).toHaveLength(1);
    expect(result.events[0].location).toBe("Long Forest Conservation Nature Reserve, Long Forest Road, Merrimu");
  });

  it("drops a write-up of the next run on its old date when the home page moves it", async () => {
    const writeUp = [p("Run No. 315"), p("Sunday 13 December 2026"), p("Location: Old Venue")].join("");
    serve(page(homeHtml()), page(writeUp));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 3650 });
    expect(result.events.map((event) => event.date)).toEqual(["2026-12-20"]);
  });

  it("keeps the next run when the write-up page fails, and keeps reconcile off", async () => {
    serve(page(homeHtml()), failed("HTTP 500: Internal Server Error"));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 3650 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((event) => event.runNumber)).toEqual([315]);
    expect(result.pagination?.kennelPageFetchErrors).toBe(1);
    expect(result.diagnosticContext?.writeUpFetch).toBe("HTTP 500: Internal Server Error");
  });

  it("fails the scrape when the home page fails, keeping the write-ups", async () => {
    serve(failed("HTTP 403: Forbidden"), page(WRITE_UPS_HTML));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 3650 });
    expect(result.errors).toEqual(["HTTP 403: Forbidden"]);
    expect(result.events).toHaveLength(9);
  });

  it("reports a home page without a next run as a parse problem that stops reconcile", async () => {
    serve(page(homeHtml(p("Our next run will be announced soon."))), page(WRITE_UPS_HTML));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 3650 });
    expect(result.errors).toEqual([]);
    expect(result.errorDetails?.parse).toEqual([{ row: 0, error: "the home page has no 'Next Run' heading" }]);
    expect(result.pagination?.kennelPagesStopReason).toBe("the home page has no 'Next Run' heading");
  });

  it("honours the date window", async () => {
    serve(page(homeHtml()), page(WRITE_UPS_HTML));
    const result = await new MelbourneFullMoonAdapter().fetch(source, { days: 400 });
    expect(result.events.map((event) => event.runNumber)).toEqual([302, 309, 314, 315]);
  });
});
