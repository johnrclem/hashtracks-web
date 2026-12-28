import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildDFWMonthUrl,
  ICON_TO_KENNEL,
  extractDFWEvents,
  extractDFWMultiEvents,
  extractDetailPageDate,
  parseDFWDetailPage,
  applyDetail,
  computeForwardMonths,
  DFWHashAdapter,
} from "./dfw-hash";
import type { RawEventData } from "../types";

const isMonthUrl = (url: string) => /\$\d{2}-\d{4}\.php$/.test(url);

describe("buildDFWMonthUrl", () => {
  it("builds URL for January 2026", () => {
    expect(buildDFWMonthUrl(2026, 0)).toBe(
      "http://www.dfwhhh.org/calendar/2026/$01-2026.php",
    );
  });

  it("builds URL for December 2026", () => {
    expect(buildDFWMonthUrl(2026, 11)).toBe(
      "http://www.dfwhhh.org/calendar/2026/$12-2026.php",
    );
  });

  it("builds URL for March 2026", () => {
    expect(buildDFWMonthUrl(2026, 2)).toBe(
      "http://www.dfwhhh.org/calendar/2026/$03-2026.php",
    );
  });
});

describe("ICON_TO_KENNEL mapping", () => {
  it("maps all 5 DFW kennel icons to kennelCodes", () => {
    expect(ICON_TO_KENNEL["dallas.png"]).toBe("dh3-tx");
    expect(ICON_TO_KENNEL["DUH.png"]).toBe("duhhh");
    expect(ICON_TO_KENNEL["NoDHHH2.png"]).toBe("noduhhh");
    expect(ICON_TO_KENNEL["ftworth.png"]).toBe("fwh3");
    expect(ICON_TO_KENNEL["YAKH3.png"]).toBe("yakh3");
  });

  it("does not map dallas.png to DH3 (Denver collision)", () => {
    expect(ICON_TO_KENNEL["dallas.png"]).not.toBe("DH3");
  });
});

/** Realistic calendar HTML matching the live dfwhhh.org structure. */
const SAMPLE_CALENDAR_HTML = `
<html><body>
<table class="main">
  <tr>
    <th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th>
  </tr>
  <tr>
    <td class="empty"></td>
    <td class="empty"></td>
    <td class="day">
      <table class="inner"><tr><td class="dom">1</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">2</td></tr><tr><td class="event">
        <a href="event.php?month=3&day=2&year=2026&no=1"><img src="/icons/DUH.png" /></a><br />DUHHH Run<br /><em>Hare Name</em>
      </td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">3</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">4</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">5</td></tr><tr><td class="event">
        <a href="event.php?month=3&day=5&year=2026&no=1"><img src="/icons/dallas.png" /></a><br />DH3 Trail<br /><em>Dallas Hare</em>
      </td></tr></table>
    </td>
  </tr>
  <tr>
    <td class="day">
      <table class="inner"><tr><td class="dom">6</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">7</td></tr><tr><td class="event">
        <a href="event.php?month=3&day=7&year=2026&no=1"><img src="/icons/NoDHHH2.png" /></a><br />NODUHHH Trail
      </td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">8</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">9</td></tr><tr><td class="event">
        <a href="event.php?month=3&day=9&year=2026&no=1"><img src="/icons/DUH.png" /></a><br />DUHHH Run<br /><em>Another Hare</em>
      </td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">10</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">11</td></tr><tr><td class="event"></td></tr></table>
    </td>
    <td class="day">
      <table class="inner"><tr><td class="dom">12</td></tr><tr><td class="event">
        <a href="event.php?month=3&day=12&year=2026&no=1"><img src="/icons/ftworth.png" /></a><br />FWH3 Trail<br /><em>FW Hare</em>
      </td></tr></table>
    </td>
  </tr>
</table>
</body></html>
`;

describe("extractDFWEvents", () => {
  it("extracts events from calendar HTML with nested table.inner structure", () => {
    const $ = cheerio.load(SAMPLE_CALENDAR_HTML);
    const { events, errors } = extractDFWEvents($, 2026, 2, "http://test.com"); // March 2026

    expect(errors).toHaveLength(0);
    expect(events.length).toBeGreaterThanOrEqual(4);

    // Check first DUHHH event (Wed March 2)
    const duhhh = events.find((e) => e.event.kennelTags[0] === "duhhh" && e.event.date === "2026-03-02");
    expect(duhhh).toBeDefined();
    expect(duhhh!.event.hares).toBe("Hare Name");
    expect(duhhh!.detailUrl).toContain("event.php");

    // Check Dallas H3 event (Sat March 5)
    const dh3 = events.find((e) => e.event.kennelTags[0] === "dh3-tx");
    expect(dh3).toBeDefined();
    expect(dh3!.event.date).toBe("2026-03-05");
    expect(dh3!.event.hares).toBe("Dallas Hare");

    // Check NODUHHH event (Mon March 7)
    const noduhhh = events.find((e) => e.event.kennelTags[0] === "noduhhh");
    expect(noduhhh).toBeDefined();
    expect(noduhhh!.event.date).toBe("2026-03-07");
    expect(noduhhh!.event.hares).toBeUndefined(); // no <em> tag

    // Check FWH3 event (Sat March 12)
    const fwh3 = events.find((e) => e.event.kennelTags[0] === "fwh3");
    expect(fwh3).toBeDefined();
    expect(fwh3!.event.date).toBe("2026-03-12");
    expect(fwh3!.event.hares).toBe("FW Hare");
  });

  it("skips cells without known icons", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day">
            <table class="inner"><tr><td class="dom">1</td></tr><tr><td class="event">
              <img src="/icons/unknown.png" /> Some Event
            </td></tr></table>
          </td>
          <td class="day"><table class="inner"><tr><td class="dom">2</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">3</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">4</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">5</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">6</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">7</td></tr><tr><td class="event"></td></tr></table></td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 2, "http://test.com");
    expect(events).toHaveLength(0);
  });

  it("separates title from hare when joined by <br>", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day">
            <table class="inner"><tr><td class="dom">25</td></tr><tr><td class="event">
              <a href="event.php?month=3&day=25&year=2026&no=1"><img src="DUH.png" /></a><br />Bubblecum Strikes Again<br /><em>Bubblecum</em>
            </td></tr></table>
          </td>
          <td class="day"><table class="inner"><tr><td class="dom">26</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">27</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">28</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">29</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">30</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">31</td></tr><tr><td class="event"></td></tr></table></td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 2, "http://test.com");
    const evt = events.find((e) => e.event.kennelTags[0] === "duhhh");
    expect(evt).toBeDefined();
    expect(evt!.event.title).toBe("Bubblecum Strikes Again");
    expect(evt!.event.hares).toBe("Bubblecum");
  });

  it("handles empty calendar", () => {
    const html = `<html><body><p>No calendar here</p></body></html>`;
    const $ = cheerio.load(html);
    const { events, errors } = extractDFWEvents($, 2026, 2, "http://test.com");
    expect(events).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("No table found");
  });

  it("extracts YAKH3 event from YAKH3.png icon", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day">
            <table class="inner"><tr><td class="dom">19</td></tr><tr><td class="event">
              <a href="event.php?month=4&day=19&year=2026&no=1"><img src="YAKH3.png" width="130px" /></a><br />Yak Season Opener
            </td></tr></table>
          </td>
          <td class="day"><table class="inner"><tr><td class="dom">20</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">21</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">22</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">23</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">24</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">25</td></tr><tr><td class="event"></td></tr></table></td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 3, "http://test.com"); // April 2026
    const yak = events.find((e) => e.event.kennelTags[0] === "yakh3");
    expect(yak).toBeDefined();
    expect(yak!.event.date).toBe("2026-04-19");
    expect(yak!.event.title).toBe("Yak Season Opener");
  });
});

describe("day-number extraction with holiday prefixes (Issue #2)", () => {
  it("extracts event when cell has FullMoon Founded prefix (td.holiday)", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day"><table class="inner"><tr><td class="dom">15</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">16</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">17</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">18</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">19</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">20</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day">
            <table class="inner"><tr>
              <td class="holiday"><span class="tag">FullMoon Founded</span>21</td>
            </tr><tr><td class="event">
              <a href="event.php?month=3&day=21&year=2026&no=1"><img src="ftworth.png" /></a><br /><em>Whitney MutchaFuckin Houston</em>
            </td></tr></table>
          </td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 2, "http://test.com"); // March 2026
    const fwh3 = events.find((e) => e.event.kennelTags[0] === "fwh3");
    expect(fwh3).toBeDefined();
    expect(fwh3!.event.date).toBe("2026-03-21");
    expect(fwh3!.event.hares).toBe("Whitney MutchaFuckin Houston");
  });

  it("extracts event when cell has Safety Day prefix (td.holiday)", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day"><table class="inner"><tr><td class="dom">19</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day">
            <table class="inner"><tr>
              <td class="holiday"><span class="tag">Safety Day</span>20</td>
            </tr><tr><td class="event">
              <a href="event.php?month=4&day=20&year=2026&no=1"><img src="NoDHHH2.png" width="130px" /></a>
            </td></tr></table>
          </td>
          <td class="day"><table class="inner"><tr><td class="dom">21</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">22</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">23</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">24</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">25</td></tr><tr><td class="event"></td></tr></table></td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 3, "http://test.com"); // April 2026
    const noduhhh = events.find((e) => e.event.kennelTags[0] === "noduhhh");
    expect(noduhhh).toBeDefined();
    expect(noduhhh!.event.date).toBe("2026-04-20");
  });

  it("extracts event when cell has April Fools prefix (td.holiday)", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day"><table class="inner"><tr><td class="dom">29</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">30</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">31</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day">
            <table class="inner"><tr>
              <td class="holiday"><span class="tag">April Fool's</span>1</td>
            </tr><tr><td class="event">
              <a href="event.php?month=4&day=1&year=2026&no=1"><img src="DUH.png" /></a><br />Conjoined with the Full Moon!<br /><em>Pink Panty Poacher</em>
            </td></tr></table>
          </td>
          <td class="day"><table class="inner"><tr><td class="dom">2</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">3</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">4</td></tr><tr><td class="event"></td></tr></table></td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 3, "http://test.com"); // April 2026
    const duhhh = events.find((e) => e.event.kennelTags[0] === "duhhh");
    expect(duhhh).toBeDefined();
    expect(duhhh!.event.date).toBe("2026-04-01");
    expect(duhhh!.event.title).toBe("Conjoined with the Full Moon!");
    expect(duhhh!.event.hares).toBe("Pink Panty Poacher");
  });

  it("extracts event when cell has Easter prefix (td.holiday)", () => {
    const html = `
      <table class="main">
        <tr><th>Sunday</th><th>Monday</th><th>Tuesday</th><th>Wednesday</th><th>Thursday</th><th>Friday</th><th>Saturday</th></tr>
        <tr>
          <td class="day">
            <table class="inner"><tr>
              <td class="holiday"><span class="tag">Easter</span>5</td>
            </tr><tr><td class="event">
              <a href="event.php?month=4&day=5&year=2026&no=1"><img src="dallas.png" /></a><br />Easter Trail<br /><em>Bunny Hare</em>
            </td></tr></table>
          </td>
          <td class="day"><table class="inner"><tr><td class="dom">6</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">7</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">8</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">9</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">10</td></tr><tr><td class="event"></td></tr></table></td>
          <td class="day"><table class="inner"><tr><td class="dom">11</td></tr><tr><td class="event"></td></tr></table></td>
        </tr>
      </table>
    `;
    const $ = cheerio.load(html);
    const { events } = extractDFWEvents($, 2026, 3, "http://test.com"); // April 2026
    const dh3 = events.find((e) => e.event.kennelTags[0] === "dh3-tx");
    expect(dh3).toBeDefined();
    expect(dh3!.event.date).toBe("2026-04-05");
    expect(dh3!.event.title).toBe("Easter Trail");
    expect(dh3!.event.hares).toBe("Bunny Hare");
  });
});

describe("parseDFWDetailPage", () => {
  it("parses time, location, hares, and run number from detail page", () => {
    const html = `
      <html><body>
        <div id="container">
          <img src="NoDHHH2.png" alt="NODUH Hash" />
          <h1>NODUH Hash</h1>
          <h2>Monday, March 23, 2026</h2>
          <h3>Hash Run No 340</h3>
          <h4>Twilight: 8:05 PM</h4>
          <hr />
          <h5><em>Time:</em> 7:00 PM</h5>
          <h5><em>Start address:</em> Sam Houston Trail Park, Irving</h5>
          <h5><em>Map:</em> <a href="https://maps.google.com/test">Get Map</a></h5>
          <h5><em>Hares:</em> Casting Cooch</h5>
          <h5><em>Hash cash:</em> $7.00</h5>
          <h5><em>Description:</em> Give me beer or give me death!</h5>
        </div>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.title).toBe("NODUH Hash");
    expect(detail.startTime).toBe("19:00");
    expect(detail.location).toBe("Sam Houston Trail Park, Irving");
    expect(detail.hares).toBe("Casting Cooch");
    expect(detail.runNumber).toBe(340);
    expect(detail.cost).toBe("$7.00");
    expect(detail.description).toBe("Give me beer or give me death!");
    expect(detail.date).toBe("2026-03-23");
  });

  it("reads the run's own name, and the run number on the 2024 pages (№ for No)", () => {
    const $ = cheerio.load(`
      <h1>Dallas Urban Hash</h1>
      <h2>Wednesday, July 3, 2024</h2>
      <h3>Hash Run № 757</h3>
      <h6>EOP #12</h6>
    `);
    expect(parseDFWDetailPage($)).toMatchObject({
      title: "Dallas Urban Hash",
      runName: "EOP #12",
      runNumber: 757,
      date: "2024-07-03",
    });
  });

  it("keeps a space where the run's name breaks over two lines (run 1170)", () => {
    const $ = cheerio.load(`<h3>Hash Run № 1170</h3><h6>Double Dribble A&amp;B<br />4 PM Start!</h6>`);
    expect(parseDFWDetailPage($).runName).toBe("Double Dribble A&B 4 PM Start!");
  });

  it("extracts verbatim FWH3 cost string without cleanup (#1151)", () => {
    // FWH3's hash cash row is a long free-form string with payment instructions.
    // The adapter must store it verbatim — issue authors explicitly call this out.
    const html = `
      <html><body>
        <h3>Hash Run No 1056</h3>
        <h5><em>Hash cash:</em> $7.00 cash - Paypal $7 - Pay pal (FWH3) or Zelle 817-689-9363 - BYOB pre-lube beer</h5>
        <h5><em>Description:</em> Y'all know what to bring when you see my name as the hare</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);
    expect(detail.cost).toBe(
      "$7.00 cash - Paypal $7 - Pay pal (FWH3) or Zelle 817-689-9363 - BYOB pre-lube beer",
    );
    expect(detail.description).toBe(
      "Y'all know what to bring when you see my name as the hare",
    );
  });

  it("returns canonical date from <h2> heading (#1155)", () => {
    // DUHHH #849 was stored on Fri 4/3 but the source detail page says
    // Wednesday, April 22, 2026. parseDFWDetailPage should surface the date
    // so the adapter enrich loop can override the (drifted) grid date.
    const html = `
      <html><body>
        <h1>Dallas Urban Hash</h1>
        <h2>Wednesday, April 22, 2026</h2>
        <h3>Hash Run No 849</h3>
        <h5><em>Time:</em> 6:30 PM</h5>
        <h5><em>Hares:</em> My Boyfriend Joe</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);
    expect(detail.title).toBe("Dallas Urban Hash");
    expect(detail.date).toBe("2026-04-22");
    expect(detail.runNumber).toBe(849);
  });
});

describe("parseDFWDetailPage — title / linebreaks / dog policy", () => {
  // #1768 — the event-name <h1> becomes the title (replacing the synthesized
  // "NODUHHH Trail #N" default), but a venue <h1> must NOT — including a
  // city-named venue ("Dallas Arboretum") that contains a kennel-region word
  // but no hash signal (Codex review).
  it.each([
    "Twin Peaks",
    "Dallas Arboretum",
    "Fort Worth Botanic Garden",
  ])("does not use a venue <h1> (%j) as the title (#1768)", (venue) => {
    const $ = cheerio.load(`
      <html><body>
        <h1>${venue}</h1>
        <h3>Hash Run No 250</h3>
        <h5><em>Start address:</em> 5260 belt line Dallas 75254</h5>
      </body></html>
    `);
    expect(parseDFWDetailPage($).title).toBeUndefined();
  });

  // #1768 — event-name headings (incl. the compound "YAKH3") are accepted.
  it.each([
    ["NODUH Hash", "NODUH Hash"],
    ["Dallas Urban Hash", "Dallas Urban Hash"],
    ["YAKH3", "YAKH3"],
  ])("uses the event-name <h1> (%j) as the title (#1768)", (h1, expected) => {
    const $ = cheerio.load(`
      <html><body>
        <h1>${h1}</h1>
        <h3>Hash Run No 250</h3>
      </body></html>
    `);
    expect(parseDFWDetailPage($).title).toBe(expected);
  });

  // #1769 — multi-line descriptions must read with spaces, not ", , " comma
  // artifacts injected by the shared address separator.
  it("joins description line breaks with spaces, not commas (#1769)", () => {
    const $ = cheerio.load(`
      <html><body>
        <h3>Hash Run No 344</h3>
        <h5><em>Description:</em> It's mostly pavement. Like a DUH with more scenery.<br/><br/>Bring flashlights or headlamps and bug spray.<br/><br/>A to A. 3.5 to 4 mile trail</h5>
      </body></html>
    `);
    const detail = parseDFWDetailPage($);
    expect(detail.description).toBe(
      "It's mostly pavement. Like a DUH with more scenery. Bring flashlights or headlamps and bug spray. A to A. 3.5 to 4 mile trail",
    );
    expect(detail.description).not.toContain(", ,");
  });

  // #1769 — a stray space-before-comma in a multi-line address is cleaned
  // without collapsing the legitimate address fields.
  it("drops stray space-before-comma in location (#1769)", () => {
    const $ = cheerio.load(`
      <html><body>
        <h3>Hash Run No 343</h3>
        <h5><em>Start address:</em> Target parking lot off McDermott and 75 (southwest corner) A to A trail <br/><br/>(The parking lot between Target and Chili's is massive)</h5>
      </body></html>
    `);
    const detail = parseDFWDetailPage($);
    expect(detail.location).not.toContain(" ,");
    expect(detail.location).toContain("A to A trail, (The parking lot");
  });

  // #1770 — TURDs? (Dogs) → structured dogFriendly. Affirmatives → true,
  // explicit negatives → false, and ambiguous/placeholder values must NOT fail
  // open to true (they leave the field unset).
  it.each([
    ["Yes", true],
    ["OK on a leash - for their own safety", true],
    ["No", false],
    ["No dogs", false],
    ["No dogs, even on leash", false], // negative wins over the leash mention
    ["Not allowed", false],
    ["No dogs allowed", false],
    ["Nope", undefined], // ambiguous → null → unset, not true
    ["Service dogs only", undefined],
    ["Nothing yet", undefined], // placeholder filtered by the value guard
  ])("maps TURDs? (Dogs): %j → dogFriendly %s (#1770)", (value, expected) => {
    const $ = cheerio.load(`
      <html><body>
        <h3>Hash Run No 344</h3>
        <h5><em>TURDs? (Dogs):</em> ${value}</h5>
      </body></html>
    `);
    const detail = parseDFWDetailPage($);
    expect(detail.dogFriendly).toBe(expected);
  });
});

describe("computeForwardMonths (#1767 source-window gap)", () => {
  const now = new Date(Date.UTC(2026, 4, 15)); // May 2026 (month index 4)

  it("covers current + next month at minimum (small window)", () => {
    const months = computeForwardMonths(now, 30);
    expect(months).toEqual([
      { year: 2026, month: 4 },
      { year: 2026, month: 5 },
    ]);
  });

  it("spans the full year window out to December for a 365-day window (#1767)", () => {
    const months = computeForwardMonths(now, 365);
    // May 2026 → covers June..December and into next year, capped at 13 months.
    expect(months.length).toBe(13);
    expect(months[0]).toEqual({ year: 2026, month: 4 }); // May
    expect(months).toContainEqual({ year: 2026, month: 11 }); // December 2026
    // Year rollover handled.
    expect(months).toContainEqual({ year: 2027, month: 4 }); // May 2027
  });

  it("handles year rollover when starting in December", () => {
    const dec = new Date(Date.UTC(2026, 11, 10));
    const months = computeForwardMonths(dec, 90);
    expect(months[0]).toEqual({ year: 2026, month: 11 });
    expect(months).toContainEqual({ year: 2027, month: 0 }); // January 2027
  });
});

describe("extractDetailPageDate", () => {
  it("parses a Wednesday date heading", () => {
    const $ = cheerio.load("<h2>Wednesday, April 22, 2026</h2>");
    expect(extractDetailPageDate($)).toBe("2026-04-22");
  });

  it("parses a Saturday date heading", () => {
    const $ = cheerio.load("<h2>Saturday, March 14, 2026</h2>");
    expect(extractDetailPageDate($)).toBe("2026-03-14");
  });

  it("falls back to <h1> when <h2> has no date", () => {
    const $ = cheerio.load(`
      <html><body>
        <h1>Friday, January 9, 2026</h1>
        <h2>Some Venue</h2>
      </body></html>
    `);
    expect(extractDetailPageDate($)).toBe("2026-01-09");
  });

  it("returns undefined when no date heading exists", () => {
    const $ = cheerio.load("<h2>Twin Peaks</h2><h3>Hash Run No 1</h3>");
    expect(extractDetailPageDate($)).toBeUndefined();
  });

  it("ignores headings without a day-of-week prefix", () => {
    const $ = cheerio.load("<h2>April 22, 2026</h2>");
    expect(extractDetailPageDate($)).toBeUndefined();
  });

  it("skips 'Nothing yet' values", () => {
    const html = `
      <html><body>
        <h3>Hash Run No 100</h3>
        <h5><em>Time:</em> Nothing yet</h5>
        <h5><em>Start address:</em> Nothing yet</h5>
        <h5><em>Hares:</em> Some Hare</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.startTime).toBeUndefined();
    expect(detail.location).toBeUndefined();
    expect(detail.hares).toBe("Some Hare");
    expect(detail.runNumber).toBe(100);
  });

  it("extracts hare name wrapped in second em tag (defense-in-depth)", () => {
    const html = `
      <html><body>
        <h3>Hash Run No 500</h3>
        <h5><em>Hares:</em> <em>Son of a Peach</em></h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);
    expect(detail.hares).toBe("Son of a Peach");
  });

  it("handles detail page with missing fields gracefully", () => {
    const html = `<html><body><p>Minimal page</p></body></html>`;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.startTime).toBeUndefined();
    expect(detail.location).toBeUndefined();
    expect(detail.hares).toBeUndefined();
    expect(detail.runNumber).toBeUndefined();
  });

  it("parses time and location from detail page with h1", () => {
    const html = `
      <html><body>
        <h1>Twin Peaks</h1>
        <h3>Hash Run No 250</h3>
        <h5><em>Time:</em> 6:30 PM</h5>
        <h5><em>Start address:</em> 5260 belt line Dallas 75254</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.startTime).toBe("18:30");
    // Venue name "Twin Peaks" prepended to address
    expect(detail.location).toBe("Twin Peaks, 5260 belt line Dallas 75254");
    expect(detail.runNumber).toBe(250);
  });

  it("inserts comma separators for multi-line <br/> addresses (#520)", () => {
    // DUHHH Run #847 case: the address uses <br/> between venue, street, and
    // city/ZIP. Cheerio's .text() strips <br/> without replacement, producing
    // a concatenated run-on like "VenueStreetCity, ST ZIP". stripHtmlTags
    // replaces each <br/> with ", " so the value reads correctly.
    const html = `
      <html><body>
        <h3>Hash Run No 847</h3>
        <h5><em>Start address:</em> UT Dallas Silver Line Station<br />3416 Waterview Parkway<br />Richardson, TX 75080</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);
    expect(detail.location).toBe("UT Dallas Silver Line Station, 3416 Waterview Parkway, Richardson, TX 75080");
  });

  it("does not duplicate the venue when the first address segment extends the venue name", () => {
    // Edge case for the dedup: venue "Twin Peaks" vs first segment "Twin Peaks Restaurant".
    // An exact-match dedup would still prepend, producing "Twin Peaks, Twin Peaks Restaurant".
    // startsWith handles this correctly.
    const html = `
      <html><body>
        <h2>Twin Peaks</h2>
        <h3>Hash Run No 252</h3>
        <h5><em>Start address:</em> Twin Peaks Restaurant<br />5260 Belt Line Rd<br />Dallas, TX 75254</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);
    expect(detail.location).toBe("Twin Peaks Restaurant, 5260 Belt Line Rd, Dallas, TX 75254");
  });

  it("does not duplicate the venue when the <h2> heading matches the first address line", () => {
    // Regression for the combination introduced by #520's br-separator fix:
    // when both the <h2> venue heading AND the first <br/> segment of the
    // Start address hold the same venue name, the old prepend would double it
    // ("Twin Peaks, Twin Peaks, 5260 Belt Line…").
    const html = `
      <html><body>
        <h2>Twin Peaks</h2>
        <h3>Hash Run No 251</h3>
        <h5><em>Start address:</em> Twin Peaks<br />5260 Belt Line Rd<br />Dallas, TX 75254</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);
    expect(detail.location).toBe("Twin Peaks, 5260 Belt Line Rd, Dallas, TX 75254");
  });

  it("prepends venue name from <h2> to address", () => {
    const html = `
      <html><body>
        <h2>Twin Peaks</h2>
        <h3>Hash Run No 250</h3>
        <h5><em>Time:</em> 6:30 PM</h5>
        <h5><em>Start address:</em> 5260 belt line Dallas 75254</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("Twin Peaks, 5260 belt line Dallas 75254");
  });

  it("filters out kennel name heading (NODUH Hash)", () => {
    const html = `
      <html><body>
        <h1>NODUH Hash</h1>
        <h2>Monday, March 23, 2026</h2>
        <h3>Hash Run No 340</h3>
        <h5><em>Time:</em> 7:00 PM</h5>
        <h5><em>Start address:</em> Sam Houston Trail Park, Irving</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    // "NODUH Hash" and date heading both filtered — location is just the address
    expect(detail.location).toBe("Sam Houston Trail Park, Irving");
  });

  it("filters out DFW Hash heading", () => {
    const html = `
      <html><body>
        <h2>DFW Hash</h2>
        <h3>Hash Run No 100</h3>
        <h5><em>Start address:</em> 123 Main St, Dallas</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("123 Main St, Dallas");
  });

  it("does not prepend a concatenated kennel <h1> (YAKH3) to the location (#1826)", () => {
    // YAKH3 detail pages render the kennel acronym as the bare <h1> with no
    // separate venue heading. The \b-anchored KENNEL_NAME_PATTERNS miss
    // "YAKH3" (no boundary between K-H-3), so it used to leak in as a venue
    // prefix ("YAKH3, I heard a rumor…").
    const html = `
      <html><body>
        <h1>YAKH3</h1>
        <h2>Sunday, May 31, 2026</h2>
        <h3>Hash Run No S.9 | E.4</h3>
        <h5><em>Start address:</em> I heard a rumor that this is at lake Ray Hubbard. Rowlett</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("I heard a rumor that this is at lake Ray Hubbard. Rowlett");
  });

  it("does not change location when no heading exists", () => {
    const html = `
      <html><body>
        <h3>Hash Run No 100</h3>
        <h5><em>Start address:</em> 123 Main St, Dallas</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("123 Main St, Dallas");
  });

  it("normalizes a comma-less lowercase-state address tail so no wrong city is appended (#2020)", () => {
    // Fort Worth H3 run #1060: source publishes the Euless address inline with
    // no comma before the state and a lowercase "Tx". Without the comma + zip
    // tail, downstream guards miss it and ", Rowlett, TX" gets appended.
    const html = `
      <html><body>
        <h3>Hash Run No 1060</h3>
        <h5><em>Start address:</em> 309 Maloney Court Euless Tx 76040</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("309 Maloney Court Euless, TX 76040");
  });

  it("does not treat a trailing 2-letter non-state word as a state (#2020 hardening)", () => {
    // A street ending in "St" with only a zip (no city/state) must be left
    // alone — "St" is not a state, so it must not become ", ST 75001".
    const html = `
      <html><body>
        <h3>Hash Run No 1062</h3>
        <h5><em>Start address:</em> 123 Main St 75001</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("123 Main St 75001");
  });

  it("leaves an already comma-formatted state+zip tail unchanged (idempotent #2020)", () => {
    const html = `
      <html><body>
        <h3>Hash Run No 1061</h3>
        <h5><em>Start address:</em> 309 Maloney Court, Euless, TX 76040</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    expect(detail.location).toBe("309 Maloney Court, Euless, TX 76040");
  });

  it("does not set venue as location when no address exists", () => {
    const html = `
      <html><body>
        <h2>Twin Peaks</h2>
        <h3>Hash Run No 250</h3>
        <h5><em>Time:</em> 6:30 PM</h5>
        <h5><em>Start address:</em> Nothing yet</h5>
      </body></html>
    `;
    const $ = cheerio.load(html);
    const detail = parseDFWDetailPage($);

    // No location because address was "Nothing yet", venue should not create one
    expect(detail.location).toBeUndefined();
  });
});

describe("DFWHashAdapter.fetch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches the forward window of months and combines events (#1767)", async () => {
    const adapter = new DFWHashAdapter();

    // URL-aware mock: calendar month pages return the sample grid; everything
    // else (detail pages) returns a minimal detail page. Robust to the forward
    // window size (no longer fixed at two months — #1767).
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(
      async (url: string) =>
        (/\$\d{2}-\d{4}\.php$/.test(url)
          ? new Response(SAMPLE_CALENDAR_HTML, { status: 200 })
          : new Response(
              "<html><body><h5><em>Time:</em> 7:00 PM</h5></body></html>",
              { status: 200 },
            )) as never,
    );

    const result = await adapter.fetch({
      id: "test-dfw",
      url: "http://www.dfwhhh.org/calendar/",
    } as never);

    // The default 90-day window spans more than the old current+next pair.
    const expectedMonths = computeForwardMonths(new Date(), 90).length;
    expect(expectedMonths).toBeGreaterThan(2);
    expect(result.diagnosticContext).toMatchObject({
      monthsFetched: expectedMonths,
    });
    expect(result.events.length).toBeGreaterThanOrEqual(4);
    expect(result.structureHash).toBeDefined();
  });

  it("handles fetch error gracefully", async () => {
    const adapter = new DFWHashAdapter();

    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockResolvedValue(
      new Response("Not Found", { status: 404, statusText: "Not Found" }) as never,
    );

    const result = await adapter.fetch({
      id: "test-dfw",
      url: "http://www.dfwhhh.org/calendar/",
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
  });

  it("enriches events with detail page data", async () => {
    const adapter = new DFWHashAdapter();

    const detailHtml = `
      <html><body>
        <h1>NODUH Hash</h1>
        <h3>Hash Run No 340</h3>
        <h5><em>Time:</em> 7:00 PM</h5>
        <h5><em>Start address:</em> Sam Houston Trail Park, Irving</h5>
        <h5><em>Hares:</em> Casting Cooch</h5>
      </body></html>
    `;

    // URL-aware mock: calendar month pages return the grid; detail pages return
    // the detail HTML. This avoids the stale 2-call pattern which broke once the
    // window grew beyond 2 months (claude[bot] review).
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(
      async (url: string) =>
        (/\$\d{2}-\d{4}\.php$/.test(url)
          ? new Response(SAMPLE_CALENDAR_HTML, { status: 200 })
          : new Response(detailHtml, { status: 200 })) as never,
    );

    const result = await adapter.fetch({
      id: "test-dfw",
      url: "http://www.dfwhhh.org/calendar/",
    } as never);

    // Events should be enriched with time/location from detail pages
    const enriched = result.events.filter((e) => e.startTime);
    expect(enriched.length).toBeGreaterThan(0);
    expect(enriched[0].startTime).toBe("19:00");
    expect(enriched[0].location).toBe("Sam Houston Trail Park, Irving");
  });

  it("detail page hares overwrite truncated calendar grid hares", async () => {
    // Calendar grid may extract a truncated hare from <em> (e.g. "S" from
    // a clipped tag), but the detail page has the full "Hare: Son of a Peach"
    // label. The enrichment guard must always prefer the detail page value.
    const adapter = new DFWHashAdapter();

    const detailHtml = `
      <html><body>
        <h3>Hash Run No 500</h3>
        <h5><em>Time:</em> 6:30 PM</h5>
        <h5><em>Start address:</em> Deep Ellum, Dallas</h5>
        <h5><em>Hares:</em> Son of a Peach</h5>
      </body></html>
    `;

    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch")
      // Month 1 calendar — has truncated hare names in <em> tags
      .mockResolvedValueOnce(
        new Response(SAMPLE_CALENDAR_HTML, { status: 200 }) as never,
      )
      // Month 2 calendar
      .mockResolvedValueOnce(
        new Response(SAMPLE_CALENDAR_HTML, { status: 200 }) as never,
      )
      // All detail page requests return the full hare name
      .mockImplementation(
        async () => new Response(detailHtml, { status: 200 }) as never,
      );

    const result = await adapter.fetch({
      id: "test-dfw",
      url: "http://www.dfwhhh.org/calendar/",
    } as never);

    // Calendar grid events had hares like "Hare Name", "Dallas Hare", etc.
    // Detail page returns "Son of a Peach" — it should overwrite all of them
    const eventsWithHares = result.events.filter((e) => e.hares);
    expect(eventsWithHares.length).toBeGreaterThan(0);
    for (const evt of eventsWithHares) {
      expect(evt.hares).toBe("Son of a Peach");
    }
  });

  it("detail-page date overrides drifted grid date (DUHHH #849 regression, #1155)", async () => {
    // Calendar grid puts the DUHHH event on day 3 of the current month, but
    // the detail page's <h2> says Wednesday, April 22, 2026. The adapter must
    // trust the detail-page date and overwrite the grid-derived date.
    const adapter = new DFWHashAdapter();

    const calendarHtml = `
      <html><body>
        <table class="main">
          <tr><th>Sun</th><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th></tr>
          <tr>
            <td class="day"><table class="inner"><tr><td class="dom">3</td></tr><tr><td class="event">
              <a href="event.php?month=4&day=22&year=2026&no=1"><img src="/icons/DUH.png" /></a><br />Hickery House Bar<br /><em>My Boyfriend Joe</em>
            </td></tr></table></td>
          </tr>
        </table>
      </body></html>
    `;

    const detailHtml = `
      <html><body>
        <h1>Dallas Urban Hash</h1>
        <h2>Wednesday, April 22, 2026</h2>
        <h3>Hash Run No 849</h3>
        <h5><em>Time:</em> 6:30 PM</h5>
        <h5><em>Hares:</em> My Boyfriend Joe</h5>
        <h5><em>Hash cash:</em> $3</h5>
      </body></html>
    `;

    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch")
      .mockResolvedValueOnce(new Response(calendarHtml, { status: 200 }) as never)
      .mockResolvedValueOnce(new Response(calendarHtml, { status: 200 }) as never)
      .mockImplementation(async () => new Response(detailHtml, { status: 200 }) as never);

    const result = await adapter.fetch({
      id: "test-dfw",
      url: "http://www.dfwhhh.org/calendar/", // NOSONAR — source has expired SSL
    } as never);

    const duhhhEvents = result.events.filter((e) => e.kennelTags?.includes("duhhh"));
    expect(duhhhEvents.length).toBeGreaterThan(0);
    for (const evt of duhhhEvents) {
      expect(evt.date).toBe("2026-04-22");
      expect(evt.runNumber).toBe(849);
      expect(evt.cost).toBe("$3");
    }
  });

  it("sends nothing and fails the scrape when every event page fails", async () => {
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (url.includes("event.php")) throw new Error("Network error");
      return new Response(SAMPLE_CALENDAR_HTML) as never;
    });

    const result = await new DFWHashAdapter().fetch({
      id: "test-dfw",
      url: "http://www.dfwhhh.org/calendar/",
    } as never);

    // Grid fields alone aren't enough to send a run: its grid date may have drifted.
    expect(result.events).toEqual([]);
    const failed = result.diagnosticContext?.detailPagesFailed as number;
    expect(failed).toBeGreaterThan(0);
    expect(result.errors).toHaveLength(failed);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: failed, kennelPagesStopReason: null });
  });
});

describe("multi-event days (#3440)", () => {
  // Live multi.php for Sat 31 Oct 2026: a Dallas run behind a special-event
  // icon, then a Dallas party (captured 2026-12-10).
  const MULTI = readFileSync(path.join(__dirname, "fixtures", "dfw-multi-2026-10-31.html.fixture"), "utf8");
  const GRID_CELL = `<table><tr><td>Sun</td><td>Mon</td><td>Tue</td></tr><tr>
    <td class="day"><table class="inner"><tr><td class="holiday"><span class="tag">Halloween</span>31</td></tr>
    <tr><td class="event"><a href="multi.php?month=10&day=31&year=2026" ><img src="double.png" /></a><br />2 Events Today</td></tr></table></td>
  </tr></table>`;

  it("lists a multi-event cell's day page instead of emitting nothing", () => {
    const { events, multiDays } = extractDFWEvents(cheerio.load(GRID_CELL), 2026, 9, "grid");
    expect(events).toEqual([]);
    expect(multiDays).toEqual([
      { date: "2026-10-31", url: "http://www.dfwhhh.org/calendar/2026/multi.php?month=10&day=31&year=2026" },
    ]);
  });

  it("emits one event per DFW-kennel icon on the day page", () => {
    const events = extractDFWMultiEvents(cheerio.load(MULTI), { date: "2026-10-31", url: "m" }, 2026, "grid");
    expect(events).toEqual([
      {
        event: { date: "2026-10-31", kennelTags: ["dh3-tx"], sourceUrl: "grid", title: "Thooper Theecret Anal Halloween Party", hares: "Fruity Pebbles", startTime: "17:00" },
        detailUrl: "http://www.dfwhhh.org/calendar/2026/event.php?month=10&day=31&year=2026&no=2",
      },
    ]);
  });

  it("fetches the day page and fails the scrape when it can't", async () => {
    const mockModule = await import("../safe-fetch");
    const spy = vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (/\$\d{2}-\d{4}\.php$/.test(url)) return new Response(GRID_CELL) as never;
      if (url.includes("multi.php")) return new Response(MULTI) as never;
      return new Response("<h5><em>Time:</em> 5:00 PM</h5>") as never;
    });
    const result = await new DFWHashAdapter().fetch({ id: "t", url: "u" } as never, { days: 1 });
    expect(result.errors).toEqual([]);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: null });
    expect(result.events.some((e) => e.title === "Thooper Theecret Anal Halloween Party" && e.startTime === "17:00")).toBe(true);

    spy.mockImplementation(async (url: string) =>
      (/\$\d{2}-\d{4}\.php$/.test(url) ? new Response(GRID_CELL) : new Response("down", { status: 503 })) as never);
    const failed = await new DFWHashAdapter().fetch({ id: "t", url: "u" } as never, { days: 1 });
    expect(failed.errors.some((e) => e.includes("Multi-event page failed"))).toBe(true);
    // One failed day page per month grid the mock serves.
    const failedPages = failed.errors.length;
    expect(failedPages).toBeGreaterThan(0);
    expect(failed.pagination).toEqual({ kennelPageFetchErrors: failedPages, kennelPagesStopReason: null });
    expect(failed.diagnosticContext).toMatchObject({ kennelPageFetchErrors: failedPages, kennelPagesStopReason: null });
    vi.restoreAllMocks();
  });

  it("leaves out a multi-event day's run when its event page fails", async () => {
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (/\$\d{2}-\d{4}\.php$/.test(url)) return new Response(GRID_CELL) as never;
      if (url.includes("multi.php")) return new Response(MULTI) as never;
      return new Response("down", { status: 503 }) as never;
    });
    const result = await new DFWHashAdapter().fetch({ id: "t", url: "u" } as never, { days: 1 });
    expect(result.events).toEqual([]);
    expect(result.errors.join()).toMatch(/Event page failed: \S+&day=31&year=2026&no=2: HTTP 503; runs left out: 1/);
    vi.restoreAllMocks();
  });
});

describe("a cancelled run", () => {
  // The cell of NODUH #336, Mon 26 Jan 2026 (captured 2026-12-14), beside a run that is on.
  const CELL = (no: number, text: string) => `<td class="day"><table class="inner">
    <tr><td class="dom">${no}</td></tr>
    <tr><td class="event"><a href="event.php?month=1&day=${no}&year=2026&no=1"><img src="NoDHHH2.png" width="130px" /></a><br />${text}</td></tr>
  </table></td>`;
  const PAGE = `<h1>NODUH Hash</h1><h3>Hash Run No 336</h3><h6>CANCELLED</h6>
    <h5><em>Time:</em> 7:00 PM</h5><h5><em>Hares:</em> Nothing yet</h5>`;
  const GRID = (cells = "") => `<table><tr><td>Sun</td><td>Mon</td><td>Tue</td></tr><tr>${cells}</tr></table>`;
  const JANUARY = GRID(CELL(12, "Frozen Trail") + CELL(26, "CANCELLED"));

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is flagged, with its event page's run number and time", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-20T12:00:00Z") });
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (url.endsWith("$01-2026.php")) return new Response(JANUARY) as never;
      return new Response(isMonthUrl(url) ? GRID() : PAGE) as never;
    });
    const result = await new DFWHashAdapter().fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.title, e.calledOff])).toEqual([
      ["2026-01-12", "Frozen Trail", undefined], ["2026-01-26", "CANCELLED", true],
    ]);
    expect(result.events[1]).toMatchObject({ kennelTags: ["noduhhh"], runNumber: 336, startTime: "19:00" });
  });
});

describe("hash cash payment links (#3442)", () => {
  it("drops the payment buttons and the 'Pay Online:' lead-in", () => {
    const html = `<h5><em>Hash cash:</em> $10.00 - Pay Online: <A HREF="https://paypal.me/DallasH3DFW/10">Paypal $10</A> <a href="pay_ben.png">QR Code</a></h5>`;
    expect(parseDFWDetailPage(cheerio.load(html)).cost).toBe("$10.00");
  });

  it("drops plain-text payment buttons after 'Pay Online:'", () => {
    const html = `<h5><em>Hash cash:</em> $10.00 - Pay Online: Paypal $10</h5>`;
    expect(parseDFWDetailPage(cheerio.load(html)).cost).toBe("$10.00");
  });

  // Markup from the live pages: the text after the buttons is real (a day-of
  // price, a BYOB note), so only the lead-in and its buttons go.
  it.each([
    ["a day-of price (2027-01-01)", `$10 - If prepaid - Pay Online: <A HREF="https://paypal.me/DallasH3DFW/10">Paypal $10 </A>                $20 Day off`, "$10 - If prepaid - $20 Day off"],
    ["a note after a plain-text button (2026-04-18)", `$10.00 - Pay Online: Paypal $10, BYOB for after party`, "$10.00 - BYOB for after party"],
    ["a note in brackets (2025-05-17)", `$10.00 - Pay Online: <A HREF="https://paypal.me/DallasH3DFW/10">Paypal $10</A> (donations for pig appreciated)`, "$10.00 - (donations for pig appreciated)"],
    ["nothing but buttons", `$10.00 - Pay Online: Paypal  $10\nQR  Code`, "$10.00"],
    ["a button with no amount (2024-06-29)", `$TBD - Pay Online: <A HREF=https://paypal.me/DallasH3DFW/>Paypal</A>`, "$TBD"],
    ["a payment address, which is no button", `$10 - Pay Online: Paypal: hash@example.com`, "$10 - Paypal: hash@example.com"],
  ])("keeps what follows the buttons: %s", (_name, cost, expected) => {
    expect(parseDFWDetailPage(cheerio.load(`<h5><em>Hash cash:</em> ${cost}</h5>`)).cost).toBe(expected);
  });

  it("leaves a cost without 'Pay Online' alone, and stays fast on long separator runs", () => {
    const html = `<h5><em>Hash cash:</em> $5 - ${"-".repeat(20000)} x</h5>`;
    const started = Date.now();
    expect(parseDFWDetailPage(cheerio.load(html)).cost).toMatch(/^\$5 - -+ x$/);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it("keeps the text around a link in the middle", () => {
    const html = `<h5><em>Hash cash:</em> $7.00 cash - <a href="https://paypal.me/x">Paypal $7</a> - Zelle 555-0100</h5>`;
    expect(parseDFWDetailPage(cheerio.load(html)).cost).toBe("$7.00 cash - Zelle 555-0100");
  });
});

describe("event-week day cells (#3440)", () => {
  it("reads the day from a blue_bar cell, not the number in its tag", () => {
    const html = `<table><tr><td>Sun</td><td>Mon</td><td>Tue</td></tr><tr>
      <td class="day"><table class="inner" id="j526"><tr><td class="blue_bar"><span class="tag">EOP #6</span>26</td></tr>
      <tr><td class="event"><a href="event.php?month=6&day=26&year=2027&no=1"><img src="dallas.png" width="130px" /></a></td></tr></table></td>
    </tr></table>`;
    const { events } = extractDFWEvents(cheerio.load(html), 2027, 5, "grid");
    expect(events.map((e) => e.event.date)).toEqual(["2027-06-26"]);
  });
});

describe("slow-server fetching (Dec 2026 outage)", () => {
  const DETAIL = "<h3>Hash Run No 1239</h3><h5><em>Time:</em> 12:00 PM</h5>";
  const connectTimeout = () =>
    new TypeError("fetch failed", { cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });

  // A joint trail: two kennel icons, one event page (the same on every month fetched).
  const JOINT = `<table class="main"><tr><th>Sun</th><th>Mon</th><th>Tue</th></tr><tr><td class="day"><table class="inner">
      <tr><td class="dom">12</td></tr><tr><td class="event">
        <a href="http://www.dfwhhh.org/calendar/2026/event.php?month=12&day=12&year=2026&no=1"><img src="/icons/dallas.png" /></a>
        <img src="/icons/DUH.png" /><br />Joint Trail
      </td></tr></table></td></tr></table>`;

  // Two December/January months: the fixture's relative event links resolve to
  // a different page per year, so each month's events keep their own pages.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T12:00:00Z") });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends one request at a time on the scrape's own connection, without safeFetch's retry", async () => {
    const mockModule = await import("../safe-fetch");
    let inFlight = 0;
    let maxInFlight = 0;
    const spy = vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return new Response(isMonthUrl(url) ? SAMPLE_CALENDAR_HTML : DETAIL) as never;
    });

    const result = await new DFWHashAdapter().fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(result.errors).toEqual([]);
    expect(maxInFlight).toBe(1);
    const dispatchers = new Set(spy.mock.calls.map(([, init]) => init?.dispatcher));
    expect(dispatchers.size).toBe(1);
    expect([...dispatchers][0]).toBeDefined();
    for (const [, init] of spy.mock.calls) {
      expect(init).toMatchObject({ retryTransient: false });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("tries a page again after a connect timeout", async () => {
    const mockModule = await import("../safe-fetch");
    let failedOnce = false;
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url) && !failedOnce) {
        failedOnce = true;
        throw connectTimeout();
      }
      return new Response(isMonthUrl(url) ? SAMPLE_CALENDAR_HTML : DETAIL) as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({ fetchRetries: 1, kennelPagesStopReason: null });
    expect(result.events.every((e) => e.startTime === "12:00")).toBe(true);
  });

  it("names the page and the network error when a month page keeps failing", async () => {
    const mockModule = await import("../safe-fetch");
    const spy = vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url)) throw connectTimeout();
      return new Response(DETAIL) as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    const months = computeForwardMonths(new Date(), 1);
    expect(spy).toHaveBeenCalledTimes(months.length * 3);
    const firstUrl = buildDFWMonthUrl(months[0].year, months[0].month);
    expect(result.errors[0]).toBe(`Fetch failed: ${firstUrl}: TypeError: fetch failed (UND_ERR_CONNECT_TIMEOUT)`);
    expect(result.errorDetails?.fetch?.[0]?.url).toBe(firstUrl);
    expect(result.pagination?.kennelPageFetchErrors).toBe(months.length);
  });

  it("doesn't retry an HTTP error status", async () => {
    const mockModule = await import("../safe-fetch");
    const spy = vi.spyOn(mockModule, "safeFetch").mockResolvedValue(new Response("busy", { status: 503 }) as never);

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(spy).toHaveBeenCalledTimes(computeForwardMonths(new Date(), 1).length);
    expect(result.errors[0]).toMatch(/^HTTP 503 for /);
  });

  it("doesn't retry an HTTP error whose body stalls", async () => {
    const mockModule = await import("../safe-fetch");
    const spy = vi.spyOn(mockModule, "safeFetch").mockImplementation(async () => {
      const stalled = new ReadableStream({
        start: (c) => c.error(new DOMException("The operation was aborted due to timeout", "TimeoutError")),
      });
      return new Response(stalled, { status: 503 }) as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(spy).toHaveBeenCalledTimes(computeForwardMonths(new Date(), 1).length);
    expect(result.errors[0]).toMatch(/^HTTP 503 for /);
    expect(result.diagnosticContext?.fetchRetries).toBe(0);
  });

  it("leaves out the runs whose event page the time budget didn't reach, and keeps reconcile off", async () => {
    const mockModule = await import("../safe-fetch");
    let detailCalls = 0;
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url)) return new Response(SAMPLE_CALENDAR_HTML) as never;
      detailCalls++;
      // The first event page takes the rest of the budget.
      vi.setSystemTime(Date.now() + 1_000_000);
      return new Response(DETAIL) as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(detailCalls).toBe(1);
    // Only the run whose page was read; the grid-only rest is left out.
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ runNumber: 1239, startTime: "12:00" });
    const skipped = result.diagnosticContext?.detailPagesSkipped as number;
    expect(skipped).toBeGreaterThan(0);
    expect(result.pagination?.kennelPagesStopReason).toBe(`time budget reached: ${skipped} event pages not read`);
    expect(result.errors).toContain(
      `Time budget reached: ${skipped} event pages not read; their ${skipped} runs were left out`,
    );
  });

  it("counts a last try cut short by the deadline as budget, not as a failed page", async () => {
    const mockModule = await import("../safe-fetch");
    let detailCalls = 0;
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url)) return new Response(SAMPLE_CALENDAR_HTML) as never;
      detailCalls++;
      if (detailCalls < 3) {
        // Two failures use all but a few seconds of the 210 s budget.
        vi.setSystemTime(Date.now() + 100_000);
        throw connectTimeout();
      }
      // The deadline, not the 90 s request limit, ends the third try.
      vi.setSystemTime(Date.now() + 10_000);
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(detailCalls).toBe(3);
    // Every run's page went unread, so none is sent with grid fields only.
    expect(result.events).toHaveLength(0);
    expect(result.diagnosticContext?.detailPagesFailed).toBe(0);
    expect(result.pagination?.kennelPagesStopReason).toMatch(/^time budget reached: /);
    expect(result.errors.join()).toMatch(/Time budget reached: /);
  });

  it.each<[string, () => Response, string, number, { status?: number }]>([
    ["keeps timing out", () => { throw connectTimeout(); }, "TypeError: fetch failed (UND_ERR_CONNECT_TIMEOUT)", 3, {}],
    ["answers 404", () => new Response("gone", { status: 404 }), "HTTP 404", 1, { status: 404 }],
  ])("leaves out only the run whose event page %s, names the page, and keeps reconcile off", async (_label, fail, described, tries, status) => {
    const mockModule = await import("../safe-fetch");
    let badUrl: string | undefined;
    let badTries = 0;
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url)) return new Response(SAMPLE_CALENDAR_HTML) as never;
      badUrl ??= url;
      if (url !== badUrl) return new Response(DETAIL) as never;
      badTries++;
      return fail() as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(badTries).toBe(tries);
    // The rest of the day's scrape still goes out, every run with its page's fields.
    expect(result.events).toHaveLength(result.diagnosticContext?.detailPagesFetched as number);
    expect(result.events.length).toBeGreaterThan(0);
    expect(result.events.every((e) => e.startTime === "12:00")).toBe(true);
    const message = `Event page failed: ${badUrl}: ${described}; runs left out: 1`;
    expect(result.errors).toEqual([message]);
    expect(result.errorDetails?.fetch).toEqual([{ url: badUrl, message, ...status }]);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 1, kennelPagesStopReason: null });
    expect(result.diagnosticContext).toMatchObject({ detailPagesFailed: 1, detailPagesSkipped: 0, runsLeftOut: 1 });
  });

  it("still leaves out a failed page's run when the time budget runs out later", async () => {
    const mockModule = await import("../safe-fetch");
    const detailUrls: string[] = [];
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url)) return new Response(SAMPLE_CALENDAR_HTML) as never;
      detailUrls.push(url);
      if (detailUrls.length === 1) return new Response("down", { status: 503 }) as never;
      // The second event page is read, and takes the rest of the budget.
      vi.setSystemTime(Date.now() + 1_000_000);
      return new Response(DETAIL) as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(detailUrls).toHaveLength(2);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ runNumber: 1239, startTime: "12:00" });
    const skipped = result.diagnosticContext?.detailPagesSkipped as number;
    expect(skipped).toBeGreaterThan(0);
    // Both kinds add up in the log.
    expect(result.diagnosticContext?.runsLeftOut).toBe(1 + skipped);
    // Each error counts its own runs: the failed page's isn't in the budget's total.
    expect(result.errors).toEqual([
      `Event page failed: ${detailUrls[0]}: HTTP 503; runs left out: 1`,
      `Time budget reached: ${skipped} event pages not read; their ${skipped} runs were left out`,
    ]);
    expect(result.pagination).toEqual({
      kennelPageFetchErrors: 1,
      kennelPagesStopReason: `time budget reached: ${skipped} event pages not read`,
    });
  });

  it("leaves out every kennel's run when a joint trail's event page fails", async () => {
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) =>
      (isMonthUrl(url) ? new Response(JOINT) : new Response("down", { status: 503 })) as never);

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(result.events).toEqual([]);
    // One page, one error, however many icons share it.
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/HTTP 503; runs left out: 4$/);
    expect(result.diagnosticContext).toMatchObject({ detailPagesFailed: 1, runsLeftOut: 4 });
  });

  it("reads an event page once when several kennel icons in a cell share it", async () => {
    const mockModule = await import("../safe-fetch");
    const detailUrls: string[] = [];
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (isMonthUrl(url)) return new Response(JOINT) as never;
      detailUrls.push(url);
      return new Response(DETAIL) as never;
    });

    const result = await new DFWHashAdapter({ retryDelayMs: 0 }).fetch({ id: "t", url: "u" } as never, { days: 1 });

    expect(detailUrls).toHaveLength(1);
    expect(result.diagnosticContext).toMatchObject({ detailPagesFetched: 1, runsLeftOut: 0 });
    const joints = result.events.filter((e) => e.title === "Joint Trail");
    expect(new Set(joints.map((e) => e.kennelTags[0]))).toEqual(new Set(["dh3-tx", "duhhh"]));
    for (const e of joints) expect(e).toMatchObject({ runNumber: 1239, startTime: "12:00" });
  });
});


describe("a run name that starts with a number (#3791)", () => {
  const cell = (inner: string) => `
    <table class="main"><tr><th>Sunday</th><th>Monday</th><th>Tuesday</th></tr><tr>
      <td class="day"><table class="inner">${inner}</table></td>
    </tr></table>`;

  it("keeps the number when the name is in td.event", () => {
    const html = cell(`
      <tr><td class="dom">27</td></tr>
      <tr><td class="event">
        <a href="event.php?month=3&day=27&year=2027&no=1"><img src="ftworth.png" width="130px" /></a><br />75th B-Day Hash/Prelube ftwh3 40th analversary<br /><em>Hare One & Hare Two</em>
      </td></tr>`);
    const { events } = extractDFWEvents(cheerio.load(html), 2027, 2, "http://test.com");
    expect(events).toHaveLength(1);
    expect(events[0].event.date).toBe("2027-03-27");
    expect(events[0].event.title).toBe("75th B-Day Hash/Prelube ftwh3 40th analversary");
  });

  it("keeps a bare leading number followed by a space", () => {
    const html = cell(`
      <tr><td class="dom">24</td></tr>
      <tr><td class="event"><a href="event.php?month=4&day=24&year=2027&no=1"><img src="ftworth.png" /></a><br />25 years Analversary hash</td></tr>`);
    const { events } = extractDFWEvents(cheerio.load(html), 2027, 3, "http://test.com");
    expect(events[0].event.title).toBe("25 years Analversary hash");
  });

  it("still drops the day number from a cell that has no td.event", () => {
    const html = `
      <table class="main"><tr><th>Sunday</th><th>Monday</th><th>Tuesday</th></tr><tr>
        <td>14 <a href="event.php?month=4&day=14&year=2027&no=1"><img src="dallas.png" /></a> Tax Day Hash</td>
      </tr></table>`;
    const { events } = extractDFWEvents(cheerio.load(html), 2027, 3, "http://test.com");
    expect(events).toHaveLength(1);
    expect(events[0].event.title).toBe("Tax Day Hash");
  });
});

describe("the description's Trail Type line (#3792)", () => {
  const page = (description: string) => cheerio.load(`
    <html><body><div id="container">
      <h1>Ft Worth Hash</h1>
      <h2>Saturday, January 02, 2027</h2>
      <h3>Hash Run No 1075</h3>
      <h6>Hangover hash</h6>
      <h5><em>Time:</em> 2:00 PM</h5>
      <h5><em>Hash cash:</em> $7.00 cash</h5>
      <h5><em>Description:</em> ${description}</h5>
    </div></body></html>`);

  it("reads the type from the last line and leaves the description whole", () => {
    const detail = parseDFWDetailPage(page("So Cum out and more reason to drink beers.<br /><br />Trail Type: A to A"));
    expect(detail.trailType).toBe("A to A");
    expect(detail.description).toBe("So Cum out and more reason to drink beers. Trail Type: A to A");
  });

  it("stops at the line break before a Bring line", () => {
    const detail = parseDFWDetailPage(
      page("Prelube at 1pm, hash off at 2ish<br /><br />Trail Type: A to B<br /><br />Bring: Vessel, Bowl/Spoon, Side Dish, Chair"),
    );
    expect(detail.trailType).toBe("A to B");
  });

  it("clears the type when the label has no value yet", () => {
    expect(parseDFWDetailPage(page("Cum one cum all<br />Trail Type: TBD")).trailType).toBeNull();
  });

  it("sets nothing when the description has no Trail Type line", () => {
    const detail = parseDFWDetailPage(page("Give me beer or give me death!"));
    expect(detail).not.toHaveProperty("trailType");
  });

  it("copies the type onto the grid event", () => {
    const evt: RawEventData = { date: "2027-01-02", kennelTags: ["fwh3"], sourceUrl: "http://test.com" };
    applyDetail(evt, parseDFWDetailPage(page("Hangover.<br /><br />Trail Type: A to A")));
    expect(evt.trailType).toBe("A to A");
    const plain: RawEventData = { date: "2027-01-16", kennelTags: ["fwh3"], sourceUrl: "http://test.com" };
    applyDetail(plain, parseDFWDetailPage(page("No type here.")));
    expect(plain).not.toHaveProperty("trailType");
  });
});
