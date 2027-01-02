import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { Ch3DkAdapter, parseCh3Runlist, parseCh3Time } from "./ch3-dk";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const URL = "https://ch3.dk/?Runlist";

// Verbatim shapes from ch3.dk (2026-12-13 handoff), including the `<xmp>?</xmp>` entry with no `<p>`.
const FIXTURE = `<div class="Ch3Runlist"><b>2026-12-13 RDH3 142</b><br>
Time:<br>&nbsp;&nbsp;11:00 (Sunday)<br>
<p><b>2026-12-19 CH3 2767</b><br>
Time:<br>&nbsp;&nbsp;14:30 (Saturday)<br>
Hare:<br>&nbsp;&nbsp;Stains the Sheets<br>
Location:<br>&nbsp;&nbsp;Gentofte station
<br>(<a href="http://maps.google.dk/maps?q=Gentofte+station">Google</a>)
<br>(<a href="https://www.rejseplan.dk/?language=en_en&Z=Gentofte%20St.&timeSel=arrive&date=19.12.2026&time=14:15">Rejseplanen</a>)
<br>Make sure to park where it's free parking if you arrive by car.
<br><a href="http://www.google.com/calendar/event?action=TEMPLATE&text=CH3 2767&location=Gentofte station&dates=20261219T123000Z/20261219T143000Z&details=Make sure to park where it's free parking if you arrive by car.&sprop=website:ch3.dk">
<img src=./plugins/Ch3Runlist/google.gif></a>
<p><b>2026-12-24 CH3 2768</b><br>
Time:<br>&nbsp;&nbsp;10.00 (Thursday)<br>
Hare:<br>&nbsp;&nbsp;Old Bailey<br>
Location:<br>&nbsp;&nbsp;<b>New starting point:</b> Kongens Nytorv Metro station
<br>(<a href="http://maps.google.dk/maps?q=Kongens+Nytorv">Google</a>)
<p><b>2026-12-26 CH3 2769</b><br>
Time:<br>&nbsp;&nbsp;1430 (Saturday)<br>
Hare:<br>&nbsp;&nbsp;TBA<br>
Location:<br>&nbsp;&nbsp;Charlottenlund Station
<p><b>2026-12-26 CH4 376 (Full moon)</b><br>
Time:<br>&nbsp;&nbsp;20:00 (Saturday)<br>
<p><b>2027-01-03 Aarhus H3 2180</b><br>
Time:<br>&nbsp;&nbsp;12:00 (Sunday)<br>
<p><b>2027-01-09 CH3 2772</b><br>
Time:<br>&nbsp;&nbsp;Walkers 10:00, Runners 11:00<br>
Hare:<br>&nbsp;&nbsp;Live Hare<br>
Location:<br>&nbsp;&nbsp;x
<p><b>2027-02-27 CH3 28xx - Palindrome hash</b><br>
Time:<br>&nbsp;&nbsp;14:30 (Saturday)<br>
Hare:<br>&nbsp;&nbsp;<br>
Location:<br>&nbsp;&nbsp;TBA
<p><b>2027-03-06 CH3 2775</b><br>
Time:<br>&nbsp;&nbsp;14:30 (Saturday)<br>
Hare:<br>&nbsp;&nbsp;Biggles<br>
Location:<br>&nbsp;&nbsp;
<br>(<a href="http://maps.google.dk/maps?q=">Google</a>)
<br>Bring a torch
<p><b>2027-04-11 CH3 2780</b><br><xmp>?</xmp><b>2027-04-23 CH4 380 (Full moon)</b><br>
Time:<br>&nbsp;&nbsp;20:00 (Friday)<br>
Location:<br>&nbsp;&nbsp;Café Ellebo
</div>`;

describe("parseCh3Time", () => {
  it.each([
    ["14:30 (Saturday)", "14:30"],
    ["14.30 (Saturday)", "14:30"],
    ["1430", "14:30"],
    ["9:00", "09:00"],
  ])("reads %s as %s", (raw, want) => expect(parseCh3Time(raw)).toBe(want));

  it.each(["Walkers 10:00, Runners 11:00", "Can be run from Saturday 12:00 to Sunday 18:00", "25:00", undefined])(
    "leaves %s undefined",
    (raw) => expect(parseCh3Time(raw)).toBeUndefined(),
  );
});

describe("parseCh3Runlist", () => {
  const { events, headings, error } = parseCh3Runlist(FIXTURE, URL);
  const byDate = (d: string) => events.find((e) => e.date === d);

  it("keeps CH3 runs only, skipping CH4, RDH3 and Aarhus headings", () => {
    expect(headings).toBe(11);
    expect(error).toBeUndefined();
    expect(events.map((e) => e.runNumber ?? e.title)).toEqual([2767, 2768, 2769, 2772, "Palindrome hash", 2775, 2780]);
    expect(events.every((e) => e.kennelTags.length === 1 && e.kennelTags[0] === "ch3-dk")).toBe(true);
  });

  it("parses a normal entry, ignoring the link lines and the UTC+2 calendar link", () => {
    expect(byDate("2026-12-19")).toEqual({
      date: "2026-12-19",
      kennelTags: ["ch3-dk"],
      runNumber: 2767,
      title: undefined,
      startTime: "14:30",
      hares: "Stains the Sheets",
      location: "Gentofte station",
      description: "Make sure to park where it's free parking if you arrive by car.",
      sourceUrl: URL,
    });
  });

  it("flattens HTML in the location and reads a dotted time", () => {
    const e = byDate("2026-12-24");
    expect(e?.location).toBe("New starting point: Kongens Nytorv Metro station");
    expect(e?.startTime).toBe("10:00");
    expect(e?.description).toBeUndefined();
  });

  it("drops placeholders (TBA, Live Hare, x) and prose times", () => {
    expect(byDate("2026-12-26")).toMatchObject({ runNumber: 2769, startTime: "14:30", hares: undefined });
    expect(byDate("2027-01-09")).toMatchObject({ startTime: undefined, hares: undefined, location: undefined });
  });

  it("leaves an empty value empty instead of taking the note below it", () => {
    expect(byDate("2027-03-06")).toMatchObject({ hares: "Biggles", location: undefined, description: "Bring a torch" });
  });

  it("treats 28xx as no run number and keeps the theme as the title", () => {
    expect(byDate("2027-02-27")).toMatchObject({
      runNumber: undefined,
      title: "Palindrome hash",
      hares: undefined,
      location: undefined,
    });
  });

  it("splits on the dated heading, so the <xmp>?</xmp> entry doesn't take the next run's fields", () => {
    expect(byDate("2027-04-11")).toMatchObject({ runNumber: 2780, startTime: undefined, location: undefined });
    expect(byDate("2027-04-23")).toBeUndefined();
  });

  it("errors when there are no dated headings, or none for CH3", () => {
    expect(parseCh3Runlist("<p>Nothing here</p>", URL).error).toMatch(/No dated headings/);
    expect(parseCh3Runlist("<b>2027-04-23 CH4 380 (Full moon)</b><br>", URL).error).toMatch(/No CH3 entries/);
  });
});

describe("Ch3DkAdapter.fetch", () => {
  const source = { url: URL } as unknown as Source;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z"), toFake: ["Date"] });
    mockedSafeFetch.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  function mockPage(html: string) {
    mockedSafeFetch.mockResolvedValue(new Response(html, { status: 200 }));
  }

  it("returns the CH3 events from the page", async () => {
    mockPage(`<html><body>${FIXTURE}</body></html>`);
    const result = await new Ch3DkAdapter().fetch(source, { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(7);
    expect(result.diagnosticContext).toMatchObject({ headingsFound: 11, ch3Entries: 7, eventsParsed: 7 });
  });

  it("errors with no events when div.Ch3Runlist is missing", async () => {
    mockPage("<html><body><p>Under construction</p></body></html>");
    const result = await new Ch3DkAdapter().fetch(source, { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual(["div.Ch3Runlist not found"]);
  });
});

it("reads 'On In at …' in the note as the on-after (#4008)", () => {
  const html = FIXTURE.replaceAll("<br>Make sure to park where it's free parking if you arrive by car.\n", "<br>On In at Hviids Vinstue, Kongens Nytorv 19.\n");
  const run = parseCh3Runlist(html, URL).events.find((e) => e.runNumber === 2767);
  expect(run?.onAfter).toBe("Hviids Vinstue, Kongens Nytorv 19");
  expect(run?.description).toContain("On In at");
});
