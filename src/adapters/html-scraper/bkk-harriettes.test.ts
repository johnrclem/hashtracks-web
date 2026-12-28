import { parseBkkHarriettesPost, parseBkkHarrietteHarelineTable, mergeTableAndPost } from "./bkk-harriettes";
import { extractCoordsFromMapsUrl } from "@/lib/geo";
import type { WordPressComPage } from "../wordpress-api";

function makePage(overrides: Partial<WordPressComPage> = {}): WordPressComPage {
  return {
    ID: 1,
    title: "Next Run",
    content: "",
    URL: "https://bangkokharriettes.wordpress.com/next-run/",
    date: "2000-01-01T00:00:00", // always hardcoded to 2000
    modified: "2026-04-01T00:00:00", // last updated with current run details
    type: "post",
    slug: "next-run",
    ...overrides,
  };
}

describe("parseBkkHarriettesPost", () => {
  it("parses the real 'Run no. NNNN on DAY DATE at TIME' format", () => {
    const post = makePage({
      content: `
<div style="border: solid 3px magenta;border-radius: 25px;width: 97%;text-align: left;margin-left: auto;margin-right: auto;padding-left: 20px;padding-top: 20px"><strong>Run no. 2259 on Wednesday 15 April at 17:30</strong><br />
<strong>Hare:-</strong> Hazukashii<br />
<strong>Location:- </strong>TBA
</div>`,
    });
    const event = parseBkkHarriettesPost(post);
    expect(event).not.toBeNull();
    expect(event?.date).toBe("2026-04-15");
    expect(event?.kennelTags[0]).toBe("bkk-harriettes");
    expect(event?.runNumber).toBe(2259);
    expect(event?.hares).toBe("Hazukashii");
    // TBA should be excluded
    expect(event?.location).toBeUndefined();
    expect(event?.startTime).toBe("17:30");
  });

  it("parses with a real location (not TBA)", () => {
    const post = makePage({
      content: `
<div><strong>Run no. 2258 on Wednesday 9 April at 17:30</strong><br />
<strong>Hare:-</strong> Jelly Bean<br />
<strong>Location:- </strong>Benchasiri Park, Sukhumvit Soi 22
</div>`,
    });
    const event = parseBkkHarriettesPost(post);
    expect(event).not.toBeNull();
    expect(event?.location).toBe("Benchasiri Park, Sukhumvit Soi 22");
    expect(event?.hares).toBe("Jelly Bean");
  });

  it("returns null when no date can be extracted", () => {
    const post = makePage({
      content: "<p>Coming soon...</p>",
    });
    const event = parseBkkHarriettesPost(post);
    expect(event).toBeNull();
  });

  it("uses default start time when no time in run line", () => {
    const post = makePage({
      content: `
<div><strong>Run no. 2260 on Wednesday 22 April</strong><br />
<strong>Hare:-</strong> Speedy
</div>`,
    });
    const event = parseBkkHarriettesPost(post);
    expect(event).not.toBeNull();
    expect(event?.startTime).toBe("17:30");
  });

  it("falls back to labeled Date field format", () => {
    const post = makePage({
      content: `
<p><strong>Run Number:</strong> 2150</p>
<p><strong>Date:</strong> Wednesday 9th April 2025</p>
<p><strong>Time:</strong> 5:30 PM</p>
<p><strong>Hare:</strong> Jelly Bean</p>
<p><strong>Location:</strong> Benchasiri Park</p>
`,
    });
    const event = parseBkkHarriettesPost(post);
    expect(event).not.toBeNull();
    expect(event?.date).toBe("2025-04-09");
  });
});

describe("parseBkkHarrietteHarelineTable", () => {
  // Mirrors the live homepage / /hareline-in-full/ structure (verified
  // 2026-05-10): a 4-col `<table>` with header row, asterisk legend, and
  // mostly-TBA future rows.
  const sampleHomepageTable = `
<table>
<tr>
  <td colspan="4"><strong>* To be confirmed</strong></td>
</tr>
<tr>
  <td><strong>Run</strong></td>
  <td><strong>Date</strong></td>
  <td><strong>Hare</strong></td>
  <td><strong>Location</strong></td>
</tr>
<tr>
  <td>2261</td>
  <td>29 Apr</td>
  <td>Lily &#8216;Slippery When Wet&#8217; C</td>
  <td>Chinatown, Hoy Kom Pan Lan</td>
</tr>
<tr>
  <td>2263</td>
  <td>13 May</td>
  <td>Su &#8216;No Boyfriend&#8217; T</td>
  <td>TBA</td>
</tr>
<tr>
  <td>2268</td>
  <td>17 Jun</td>
  <td>Neil &#8216;Weed Eater&#8217; B *</td>
  <td>TBA</td>
</tr>
</table>`;

  it("parses three data rows, skipping header + legend", () => {
    const refDate = new Date(Date.UTC(2026, 4, 1)); // 2026-05-01
    const events = parseBkkHarrietteHarelineTable(
      sampleHomepageTable,
      refDate,
      "https://bangkokharriettes.wordpress.com",
    );
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.runNumber)).toEqual([2261, 2263, 2268]);
    expect(events[0].kennelTags).toEqual(["bkk-harriettes"]);
    expect(events[0].startTime).toBe("17:30");
    expect(events[0].sourceUrl).toBe("https://bangkokharriettes.wordpress.com");
  });

  it("decodes entities and preserves real hare + location values", () => {
    const refDate = new Date(Date.UTC(2026, 4, 1));
    const events = parseBkkHarrietteHarelineTable(
      sampleHomepageTable,
      refDate,
      "https://bangkokharriettes.wordpress.com",
    );
    const e0 = events[0];
    expect(e0.hares).toBe("Lily ‘Slippery When Wet’ C");
    expect(e0.location).toBe("Chinatown, Hoy Kom Pan Lan");
    expect(e0.date).toBe("2026-04-29");
  });

  it("treats TBA location and TBA hares as undefined", () => {
    const refDate = new Date(Date.UTC(2026, 4, 1));
    const events = parseBkkHarrietteHarelineTable(
      `<table><tr><td>2271</td><td>8 Jul</td><td>TBA</td><td>TBA</td></tr></table>`,
      refDate,
      "https://x",
    );
    expect(events).toHaveLength(1);
    expect(events[0].hares).toBeUndefined();
    expect(events[0].location).toBeUndefined();
  });

  it("strips trailing '*' to-be-confirmed marker from hares", () => {
    const refDate = new Date(Date.UTC(2026, 4, 1));
    const events = parseBkkHarrietteHarelineTable(
      sampleHomepageTable,
      refDate,
      "https://x",
    );
    const neil = events.find((e) => e.runNumber === 2268);
    expect(neil?.hares).toBe("Neil ‘Weed Eater’ B");
  });

  it("year-rolls forward when refDate is past the row's month", () => {
    // refDate Feb 1 2026, row "30 Dec" — forwardDate picks 2026-12-30.
    const refDate = new Date(Date.UTC(2026, 1, 1));
    const events = parseBkkHarrietteHarelineTable(
      `<table><tr><td>2296</td><td>30 Dec</td><td>TBA</td><td>TBA</td></tr></table>`,
      refDate,
      "https://x",
    );
    expect(events[0].date).toBe("2026-12-30");
  });

  it("rolls into next year when scraping in December and the row is January", () => {
    // The hareline crosses into next year before Dec 31. Without forwardDate
    // working, "3 Jan" stamped with refDate.getUTCFullYear() would land on
    // 2026-01-03 (past) and applyDateWindow would silently drop the row.
    const refDate = new Date(Date.UTC(2026, 11, 15)); // 2026-12-15
    const events = parseBkkHarrietteHarelineTable(
      `<table><tr><td>2297</td><td>3 Jan</td><td>TBA</td><td>TBA</td></tr></table>`,
      refDate,
      "https://x",
    );
    expect(events[0].date).toBe("2027-01-03");
  });

  it("ignores rows that aren't 4 cells", () => {
    const refDate = new Date(Date.UTC(2026, 4, 1));
    const events = parseBkkHarrietteHarelineTable(
      `<table>
        <tr><td>only-one-cell</td></tr>
        <tr><td>2271</td><td>8 Jul</td><td>TBA</td><td>TBA</td></tr>
        <tr><td>a</td><td>b</td><td>c</td></tr>
       </table>`,
      refDate,
      "https://x",
    );
    expect(events).toHaveLength(1);
    expect(events[0].runNumber).toBe(2271);
  });

  it("preserves the rich quoted hash-name format used by BKK Harriettes (#1655)", () => {
    // Reproduction of the homepage row that drove #1655: the table carries
    // the full "Bob &#8216;Aunries Bitch&#8217; N" form. The dedup logic in
    // fetch() now keeps the table's richer hares text over the post's
    // truncated nickname-only form, so the table parse must produce the
    // full string unmodified (apart from entity decoding).
    const refDate = new Date(Date.UTC(2026, 4, 26));
    const events = parseBkkHarrietteHarelineTable(
      `<table>
        <tr><td>2265</td><td>27 May</td><td>Bob &#8216;Aunries Bitch&#8217; N</td><td>Srinakarin 44, Somtam Srinakarin</td></tr>
       </table>`,
      refDate,
      "https://bangkokharriettes.wordpress.com",
    );
    expect(events).toHaveLength(1);
    expect(events[0].runNumber).toBe(2265);
    expect(events[0].date).toBe("2026-05-27");
    expect(events[0].hares).toBe("Bob ‘Aunries Bitch’ N");
    expect(events[0].location).toBe("Srinakarin 44, Somtam Srinakarin");
  });
});

// Live shape of the "Next Run" post on 2026-12-28 (#4025): labelled lines, then a table
// with two image buttons, then a hidden div of boilerplate the webmaster swaps in.
describe("Next Run post map and directions buttons (#4025)", () => {
  const MAP_URL =
    "https://www.google.co.th/maps/place/13%C2%B046'34.9%22N+100%C2%B037'38.0%22E/@13.7633368,100.6056026,14.08z/data=!4m4!3m3!8m2!3d13.77636!4d100.62722?hl=en-TH";
  const DIRECTIONS_URL = "http://www.bangkokmondayhhh.com/directions/Ladprao99.html";
  const nextRun = (locationLine: string) =>
    makePage({
      modified: "2026-12-23T22:31:40+07:00",
      URL: "https://bangkokharriettes.wordpress.com/2000/01/01/next-run/",
      content: `<div style="border: solid 3px magenta">
<strong>Run no. 2296 on Wednesday 30 December at 17:15</strong><br />
<strong>Hare:- </strong>Slippery When Wet<br />
<strong>Location:- </strong>${locationLine}<br />
<strong>Shared taxi:-</strong> Not this week<br />
<strong>Special instructions:-</strong> None</p>
<table><tbody><tr>
<td><a href="${DIRECTIONS_URL}" rel="noopener noreferrer"><img data-permalink="https://bangkokharriettes.wordpress.com/2000/01/01/next-run/directions-4/" data-image-title="directions" src="https://bangkokharriettes.wordpress.com/wp-content/uploads/2015/12/directions-1.jpg?w=229&#038;h=69" alt="" /></a></td>
<td><a href="${MAP_URL.replaceAll('"', "&quot;")}" target="_blank" rel="noopener noreferrer"><img data-permalink="https://bangkokharriettes.wordpress.com/2000/01/01/next-run/map-2/" data-image-title="map" src="https://bangkokharriettes.wordpress.com/wp-content/uploads/2015/12/map-1.jpg?w=229&#038;h=69" alt="" /></a></td>
</tr></tbody></table>
<div style="display: none">
  <strong>Shared taxi:-</strong> Not this week<br />
  <span style="color: #ff0000"><strong>Hares!</strong> If you would like the location of your run to be displayed here leave a comment on this post.</span>
</div>
</div>`,
    });

  it("keeps the map pin as locationUrl and the directions page as an event link", () => {
    const event = parseBkkHarriettesPost(nextRun("Ladprao Soi 99, Tippawon"));
    expect(event).toMatchObject({
      date: "2026-12-30",
      runNumber: 2296,
      location: "Ladprao Soi 99, Tippawon",
      startTime: "17:15",
      locationUrl: MAP_URL,
      externalLinks: [{ url: DIRECTIONS_URL, label: "Directions" }],
    });
    // Merge reads the pin from locationUrl with this helper.
    expect(extractCoordsFromMapsUrl(event!.locationUrl!)).toEqual({ lat: 13.77636, lng: 100.62722 });
  });

  it("ignores the buttons while the venue is still TBA (they are last week's)", () => {
    const event = parseBkkHarriettesPost(nextRun("TBA"));
    expect(event?.location).toBeUndefined();
    expect(event).not.toHaveProperty("locationUrl");
    expect(event).not.toHaveProperty("externalLinks");
  });

  it("carries the post's pin and directions onto the hareline row of the same run", () => {
    const post = parseBkkHarriettesPost(nextRun("Ladprao Soi 99, Tippawon"))!;
    const table = {
      date: "2026-12-30",
      kennelTags: ["bkk-harriettes"],
      runNumber: 2296,
      hares: "Lili ‘Slippery When Wet’ C",
      location: "Ladprao Soi 99, Tippawon",
      startTime: "17:30",
      sourceUrl: "https://bangkokharriettes.wordpress.com",
    };
    expect(mergeTableAndPost(table, post)).toEqual({
      ...table,
      startTime: "17:15",
      sourceUrl: "https://bangkokharriettes.wordpress.com/2000/01/01/next-run/",
      locationUrl: MAP_URL,
      externalLinks: [{ url: DIRECTIONS_URL, label: "Directions" }],
    });
  });
});
