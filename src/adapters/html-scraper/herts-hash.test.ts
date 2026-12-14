import { describe, it, expect, vi } from "vitest";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import { parseHertsRow, HertsHashAdapter } from "./herts-hash";

vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-herts"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-herts",
    name: "Herts H3 Website Hareline",
    url: "https://www.hertshash.co.uk/hare_line.htm",
    type: "HTML_SCRAPER",
    trustLevel: 6,
    scrapeFreq: "daily",
    scrapeDays: 365,
    config: { upcomingOnly: true },
    isActive: true,
    lastScrapedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Source;
}

function mockFetchResponse(html: string) {
  mockedSafeFetch.mockResolvedValue({
    ok: true,
    status: 200,
    statusText: "OK",
    text: () => Promise.resolve(html),
    // The live site serves single-byte latin-1 (charset in a <meta> tag only),
    // so hand the adapter those bytes, not UTF-8.
    arrayBuffer: () => Promise.resolve(new Uint8Array(Buffer.from(html, "latin1")).buffer),
    headers: new Headers({ "content-type": "text/html" }),
  } as Response);
}

// Trimmed real-page fixture (curl'd 2026-08-14 from hertshash.co.uk/hare_line.htm,
// NOT a hand-rendered sample) — a promo banner row, the <th> header row, two
// normal Herts H3 rows (#2229, #2230), an interleaved F.U.K Full Moon H3 row
// (#495, must be filtered out), a bank-holiday-decorated Herts row (#2231), a
// Herts row whose logo has an extra inline <img> after the run number (#2232),
// and a Herts row whose venue/address/postcode are all "TBC" (#2233).
const REAL_FIXTURE = `
<table width="1373" border="5" background="images/background.png">
	<caption>
	<p style="margin-top: 0; margin-bottom: 0">&nbsp;</p>
	</caption>
	<tr>
		<td align="center" height="147" colspan="7">
		<p align="center">New runners/drinkers welcome</p>
		</td>
	</tr>
	<tr>
		<th width="200" scope="col"><div align="center"><p><strong>Hash &amp; Trail No. </strong></div></th>
		<th width="146" scope="col"><div align="center"><p><strong>Date</strong></div></th>
		<th width="123" scope="col"><div align="center"><p><strong>Time</strong></div></th>
		<th width="155" scope="col"><p>Hare/s</th>
		<th width="179" scope="col"><div align="center"><p><strong>Venue</strong></div></th>
		<th width="310" scope="col"><div align="center"><p><strong>Address &amp; further Info</strong></div></th>
		<th width="215" scope="col"><div align="center"><p><strong>Nearest Post Code*</strong></div></th>
	</tr>
	<tr>
		<td width="200" align="center" height="147">
		<p><img border="0" src="images/Herts%20Logo.png" width="100" height="80"></p>
		<p><b>Herts H<sup>3
		</sup>2229</b></p>
		</td>
		<td width="146" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><font color="#CC0000"><b>&nbsp;Monday</b></font></p>
		<p style="margin-top: 0; margin-bottom: 0"><b>17/08/26</b></td>
		<td width="123" align="center" height="147">
		<b>19:00Hrs</b></td>
		<td width="155" align="center" height="147">
		<b>Mr X</b></td>
		<td width="179" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0">
		<font face="Arial"><b>
		<a title="Click Here for Map of Venue!" href="https://what3words.com/kinks.sport.pinks">
		Attimore Hall</a></b></font><p style="margin-top: 0; margin-bottom: 0">
		<font face="Arial"><b>&nbsp;<img border="0" src="images/dogswelcome.png" width="25" height="25"></b></font></td>
		<td width="310" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><b><font face="Arial">
		Ridgeway, Black Fan Road, </font></b></p>
		<p style="margin-top: 0; margin-bottom: 0"><b><font face="Arial">Welwyn
		Garden City</font></b></td>
		<td width="215" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0">&nbsp;</p>
		<p style="margin-top: 0; margin-bottom: 0"><b>
		<font face="Arial" color="#CC0000">AL7 2AD</font></b></p>
		<p style="margin-top: 0; margin-bottom: 0"><b>
		<font color="#FF0000" face="Arial">
		<img border="0" src="images/what3words.png" width="90" height="20"></font></b></p>
		<p style="margin-top: 0; margin-bottom: 0">
		<b><font face="Arial">
		<a title="Click Here for What3words Map!" href="https://what3words.com/kinks.sport.pinks">
		kinks.sport.pinks</a> </font></b><p style="margin-top: 0; margin-bottom: 0">
		<b><font face="Arial" color="#CC0000">CAR REGISTRATIONS NEED TO BE LEFT
		BEHIND THE&nbsp; BAR!</font></b></td>
		</tr>
	<tr>
		<td width="200" align="center" height="147">
		<p><img border="0" src="images/Herts%20Logo.png" width="100" height="80"></p>
		<p><b>Herts H<sup>3
		</sup>2230</b></p>
		</td>
		<td width="146" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><font color="#CC0000"><b>&nbsp;Monday</b></font></p>
		<p style="margin-top: 0; margin-bottom: 0"><b>24/08/26</b></td>
		<td width="123" align="center" height="147">
		<b>19:00Hrs</b></td>
		<td width="155" align="center" height="147">
		<b>My Lil'</b></td>
		<td width="179" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0">
		<b><font face="Arial" color="#FF0000">
		<a title="Click Here for what3words Map!" href="https://what3words.com/cats.half.candy">The Admiral Byng</a></font></b></p>
		</td>
		<td width="310" align="center" height="147">
		<font face="Arial"><b>186-192 Darkes Lane, Potter's Bar</b></font></td>
		<td width="225" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><b><font color="#D90000" face="Arial"> EN6 1AF </font></b></p>
		<p style="margin-top: 0; margin-bottom: 0"><b><font face="Arial" color="#CC0000">Street Parking or Quakers Lane car
		park</font></b></p>
		</td>
		</tr>
	<tr>
		<td width="200" align="center" bgcolor="#000000">
		<p align="center"><font color="#FFFF00"><b><img border="0" src="images/moon.gif" width="71" height="71"></b></font></p>
		<p align="center"><b><font color="#FFFF00">F.U.K Full Moon H<sup>3 </sup></font></b></p>
		<p align="center"><font color="#FFFF00"><b>495</b></font></p>
		</td>
		<td width="146" align="center" bgcolor="#000000">
		<p><font color="#FFFF00"><b>Saturday</b></font></p>
		<p><font color="#FFFF00"><b>30th August</b></font></p>
		</td>
		<td width="123" align="center" bgcolor="#000000">
		<p><font color="#FFFF00"><b>Noon</b></font></td>
		<td width="155" align="center" bgcolor="#000000">
		<p><font color="#FFFF00"><b>Paxo</b></font></td>
		<td width="179" align="center" bgcolor="#000000">
		<p><b><font face="Arial" color="#FFFFFF">
		<a title="Click Here for Map!" href="https://what3words.com/adults.script.lifted">
		<font color="#00FFFF">The Waterside Inn</font></a></font></b></p>
		</td>
		<td width="310" align="center" bgcolor="#000000">
		<p><b><font face="Arial" color="#FFFFFF">Bridgefoot, Ware, Hertfordshire</font></b></p>
		</td>
		<td width="215" align="center" bgcolor="#000000">
		<p><b><font face="Arial" color="#FFFF00">SG12 9DW</font></b></p>
		</td>
		</tr>
	<tr>
		<td width="200" align="center" height="147">
		<p><img border="0" src="images/Herts%20Logo.png" width="100" height="80"></p>
		<p><b>Herts H<sup>3
		</sup>2231</b></p>
		</td>
		<td width="146" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><font color="#CC0000"><b>&nbsp;Bank
		Holiday Monday</b></font></p>
		<p style="margin-top: 0; margin-bottom: 0"><b>31/08/26</b></td>
		<td width="123" align="center" height="147">
		<b>11:00Hrs</b></td>
		<td width="155" align="center" height="147">
		<b>3D &amp; Slug</b></td>
		<td width="179" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><b>
		<a title="Click Here for venue map!" href="https://what3words.com/cutlets.wiggling.balloons">
		The Heath Club</a> </b></p>
		</td>
		<td width="310" align="center" height="147">
		<font face="Arial"><b>Baldock Road, Royston</b></font></td>
		<td width="215" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><b><font color="#D90000" face="Arial"> SG8 5BG</font></b></p>
		</td>
		</tr>
	<tr>
		<td width="200" align="center" height="147">
		<p><img border="0" src="images/Herts%20Logo.png" width="100" height="80"></p>
		<p><b>Herts H<sup>3
		</sup>2233</b></p>
		</td>
		<td width="146" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><font color="#CC0000"><b>&nbsp;Monday</b></font></p>
		<p style="margin-top: 0; margin-bottom: 0"><b>14/09/26</b></td>
		<td width="123" align="center" height="147">
		<b>19:00Hrs</b></td>
		<td width="155" align="center" height="147">
		<b>Ketchup End of Season Pig Out!</b></td>
		<td width="179" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0">
		<font color="#CC0000"><b>TBC</b></font></td>
		<td width="310" align="center" height="147">
		<font color="#CC0000"><b>TBC</b></font></td>
		<td width="215" align="center" height="147">
		<p style="margin-top: 0; margin-bottom: 0"><font color="#CC0000"><b>TBC </b></font></p>
		</td>
		</tr>
</table>
`;

function extractRows(html: string) {
  const $ = cheerio.load(html);
  const rows: { cells: string[]; hrefs: (string | undefined)[] }[] = [];
  $("table tr").each((_i, el) => {
    const $row = $(el);
    const cells: string[] = [];
    const hrefs: (string | undefined)[] = [];
    $row.find("td").each((_j, td) => {
      const $td = $(td);
      $td.find("br").replaceWith(" ");
      cells.push($td.text().replace(/\s+/g, " ").trim());
      hrefs.push($td.find("a").first().attr("href") || undefined);
    });
    rows.push({ cells, hrefs });
  });
  return rows;
}

describe("parseHertsRow", () => {
  const rows = extractRows(REAL_FIXTURE);

  it("parses a normal Herts H3 row (#2229)", () => {
    const row = rows.find((r) => r.cells[0]?.includes("2229"))!;
    const event = parseHertsRow(row.cells, row.hrefs);
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(2229);
    expect(event!.date).toBe("2026-08-17");
    expect(event!.startTime).toBe("19:00");
    expect(event!.hares).toBe("Mr X");
    expect(event!.location).toBe("Attimore Hall");
    expect(event!.locationStreet).toBe("Ridgeway, Black Fan Road, Welwyn Garden City, AL7 2AD");
    expect(event!.kennelTags).toEqual(["herts-h3"]);
    expect(event!.title).toBeUndefined();
    // what3words is never a Maps URL
    expect(event!.locationUrl).toBeUndefined();
  });

  it("filters out the interleaved F.U.K Full Moon H3 row (#495)", () => {
    const row = rows.find((r) => r.cells[0]?.includes("495"))!;
    expect(parseHertsRow(row.cells, row.hrefs)).toBeNull();
  });

  it("parses a bank-holiday-decorated date cell (#2231)", () => {
    const row = rows.find((r) => r.cells[0]?.includes("2231"))!;
    const event = parseHertsRow(row.cells, row.hrefs);
    expect(event).not.toBeNull();
    expect(event!.date).toBe("2026-08-31");
    expect(event!.startTime).toBe("11:00");
  });

  it("clears TBC venue/address/postcode fields with null (#2233, #2986)", () => {
    const row = rows.find((r) => r.cells[0]?.includes("2233"))!;
    const event = parseHertsRow(row.cells, row.hrefs);
    expect(event).not.toBeNull();
    expect(event!.location).toBeNull();
    expect(event!.locationStreet).toBeNull();
  });

  it("skips the promo banner row and the <th> header row", () => {
    // Neither has 7 <td> cells, so parseHertsRow returns null for both.
    const bannerRow = rows[0];
    const headerRow = rows[1];
    expect(parseHertsRow(bannerRow.cells, bannerRow.hrefs)).toBeNull();
    expect(parseHertsRow(headerRow.cells, headerRow.hrefs)).toBeNull();
  });
});

describe("HertsHashAdapter.fetch", () => {
  it("returns only Herts H3 events, excluding F.U.K Full Moon H3", async () => {
    mockFetchResponse(REAL_FIXTURE);
    const adapter = new HertsHashAdapter();
    const result = await adapter.fetch(makeSource(), { days: 3650 });

    expect(result.errors).toEqual([]);
    const runNumbers = result.events.map((e) => e.runNumber).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(runNumbers).toEqual([2229, 2230, 2231, 2233]);
    expect(result.events.every((e) => e.kennelTags.includes("herts-h3"))).toBe(true);
  });

  it("decodes the page's declared latin-1 charset (£ survives, no U+FFFD)", async () => {
    mockFetchResponse(
      '<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1">' +
        REAL_FIXTURE.replace("Attimore Hall", "Attimore Hall £6 ENTRY FEE"),
    );
    const result = await new HertsHashAdapter().fetch(makeSource(), { days: 3650 });
    const run = result.events.find((e) => e.runNumber === 2229);
    expect(run?.location).toBe("Attimore Hall £6 ENTRY FEE");
  });

  describe("cancelled runs", () => {
    const scrape = async (html: string) => {
      mockFetchResponse(html);
      return new HertsHashAdapter().fetch(makeSource(), { days: 3650 });
    };
    const numbers = (events: { runNumber?: number | null }[]) => events.map((e) => e.runNumber);

    it.each([
      ["under the run number", "</sup>2230</b></p>", "</sup>2230</b></p><p><b>CANCELLED!</b></p>"],
      ["on the run number's line", "</sup>2230</b></p>", "</sup>2230 - CANCELLED</b></p>"],
      ["after a weekend's run range", "</sup>2230</b></p>", "</sup>2230-32 CANCELLED</b></p>"],
      ["with a reason in the notes", "186-192 Darkes Lane, Potter's Bar", "186-192 Darkes Lane, Potter's Bar<br>CANCELLED DUE TO SNOW"],
      ["over the venue", "The Admiral Byng", "CANCELLED DUE TO SNOW"],
      ["over the hare", "My Lil'", "** CANCELED **"],
      ["on a line of its own in the notes", "186-192 Darkes Lane, Potter's Bar", "186-192 Darkes Lane, Potter's Bar<br>CANCELLED"],
    ])("reports a run marked cancelled %s", async (_where, from, to) => {
      expect(REAL_FIXTURE).toContain(from);
      const result = await scrape(REAL_FIXTURE.replace(from, to));
      expect(result.errors).toEqual([]);
      expect(numbers(result.events)).toEqual([2229, 2231, 2233]);
      expect(result.cancelledRuns).toMatchObject([
        { date: "2026-08-24", kennelTags: ["herts-h3"], runNumber: 2230, startTime: "19:00" },
      ]);
    });

    it.each(["186-192 Darkes Lane, Potter's Bar", "The Admiral Byng"])("keeps a run whose notes under %j only mention a cancellation", async (line) => {
      const result = await scrape(REAL_FIXTURE.replace(line, `${line}<br>Cancelled trains, so drive`));
      expect(numbers(result.events)).toEqual([2229, 2230, 2231, 2233]);
      expect(result.cancelledRuns).toEqual([]);
    });

    it("still reads the next row's text date from a cancelled row", async () => {
      const result = await scrape(REAL_FIXTURE
        .replace("</sup>2230</b></p>", "</sup>2230</b></p><p><b>CANCELLED</b></p>")
        .replace("31/08/26", "31st August"));
      expect(result.events.find((e) => e.runNumber === 2231)?.date).toBe("2026-08-31");
    });

    it("does not report markup drift when every run is cancelled", async () => {
      const result = await scrape(REAL_FIXTURE.replaceAll(/<\/sup>(22\d\d)<\/b><\/p>/g, "</sup>$1</b></p><p>CANCELLED</p>"));
      expect(result.errors).toEqual([]);
      expect(result.events).toEqual([]);
      expect(numbers(result.cancelledRuns ?? [])).toEqual([2229, 2230, 2231, 2233]);
    });
  });

  it("fails loud when 0 Herts H3 rows parse (markup drift)", async () => {
    mockFetchResponse("<table><tr><td>nothing here</td></tr></table>");
    const adapter = new HertsHashAdapter();
    const result = await adapter.fetch(makeSource(), { days: 3650 });
    expect(result.events).toEqual([]);
    expect(result.errors.some((e) => e.includes("0 Herts H3 rows"))).toBe(true);
  });
});

describe("parseHertsRow — stacked venue and address lines (#2812)", () => {
  const base = ["Herts H3 2241", "Sunday 08/11/26", "11:00Hrs", "Mr X"];

  it("keeps the first line as the venue and moves the rest to the description", () => {
    const cells = [
      ...base,
      "The Royston Club\nFOLLOWED BY SHORT WALK TO\nSt Albans Organ Museum\nNUMBERS NEEDED £6 ENTRY FEE",
      "12 College Road, St Albans\n320 Camp Road, St Albans\nPLEASE WEAR A POPPY!\nV\n15:00Hrs Kick Off",
      "AL1 5ND AL1 5PE",
    ];
    const event = parseHertsRow(cells, []);
    expect(event?.location).toBe("The Royston Club");
    expect(event?.locationStreet).toBe("12 College Road, St Albans, AL1 5ND");
    expect(event?.description).toBe(
      "FOLLOWED BY SHORT WALK TO St Albans Organ Museum NUMBERS NEEDED £6 ENTRY FEE 320 Camp Road, St Albans PLEASE WEAR A POPPY! 15:00Hrs Kick Off",
    );
  });

  it("rejoins an address split across two lines", () => {
    const cells = [...base, "The Builders Arms", "47 Heath Road, Little Heath,\nPotter's Bar", "EN6 1LR"];
    const event = parseHertsRow(cells, []);
    expect(event?.locationStreet).toBe("47 Heath Road, Little Heath, Potter's Bar, EN6 1LR");
    expect(event?.description).toBeNull();
  });

  it("falls back to the street when only the venue is TBC, so the run still geocodes", () => {
    const cells = [...base, "TBC", "47 Heath Road, Little Heath,\nPotter's Bar", "EN6 1LR"];
    const event = parseHertsRow(cells, []);
    expect(event?.location).toBe("47 Heath Road, Little Heath, Potter's Bar, EN6 1LR");
    expect(event?.locationStreet).toBe("47 Heath Road, Little Heath, Potter's Bar, EN6 1LR");
  });

  it("treats a comma note under an unknown venue as a note, not an address", () => {
    const cells = [...base, "TBC", "CAVEMAN TRAIL, DRESS AS A CAVEMAN\nTBC", ""];
    const event = parseHertsRow(cells, []);
    expect(event?.locationStreet).toBeNull();
    expect(event?.description).toBe("CAVEMAN TRAIL, DRESS AS A CAVEMAN");
  });

  it("drops the scribe banner and a leading TBC", () => {
    const cells = [...base, "The Queens Head\nVolunteer Scribe Please!", "TBC\n29b High Street/Basils Road, Stevenage", "SG1 3AU"];
    const event = parseHertsRow(cells, []);
    expect(event?.location).toBe("The Queens Head");
    expect(event?.locationStreet).toBe("29b High Street/Basils Road, Stevenage, SG1 3AU");
    expect(event?.description).toBeNull();
  });
});

describe("parseHertsRow — text dates, weekends, run typos, titles (#2987, #2988)", () => {
  const rest = ["11:00Hrs", "TBC", "TBC", "TBC", ""];
  const prev = { date: "2027-01-03", runNumber: 2249 };

  it("reads a weekend with a text date as its first day and first run", () => {
    const event = parseHertsRow(
      ["Herts H 3 2250-52\nFULLY BOOKED!", "Friday 8th -Sunday 10th January", "19:00Hrs\n11:00Hrs", "TBC", "The Riverside House Hotel", "17 Mill Street, Mildenhall", "IP28 7DP"],
      [],
      prev,
    );
    expect(event).toMatchObject({ date: "2027-01-08", runNumber: 2250, startTime: "19:00", location: "The Riverside House Hotel" });
    expect(event?.title).toBeUndefined(); // "FULLY BOOKED!" is a status, not a name
  });

  it("reads 'Sat 6th February' in the year after the previous row", () => {
    const event = parseHertsRow(["Herts H 3 2256\nGispert Memorial Trail", "Sat 6th February", "Noon", ...rest.slice(1)], [], { date: "2027-01-31", runNumber: 2255 });
    expect(event).toMatchObject({ date: "2027-02-06", runNumber: 2256, title: "Gispert Memorial Trail", startTime: "12:00" });
  });

  it("takes the previous row's month for a date with no month", () => {
    const event = parseHertsRow(["Herts H 3 2288/89", "Friday 10th\nSunday 12th", ...rest], [], { date: "2027-09-06", runNumber: 2287 });
    expect(event).toMatchObject({ date: "2027-09-10", runNumber: 2288 });
  });

  it("rolls a December text date's neighbour into January", () => {
    const event = parseHertsRow(["Herts H 3 2250", "Friday 8th", ...rest], [], { date: "2026-12-28", runNumber: 2249 });
    expect(event?.date).toBe("2027-01-08");
  });

  it("skips a text date with no row before it", () => {
    expect(parseHertsRow(["Herts H 3 2250", "Friday 8th January", ...rest], [])).toBeNull();
  });

  it("reads '22567' after 2256 as 2257", () => {
    const event = parseHertsRow(["Herts H 3 22567", "Sunday 07/02/27", ...rest], [], { date: "2027-02-06", runNumber: 2256 });
    expect(event?.runNumber).toBe(2257);
  });

  it("uses the run name after the run number as the title", () => {
    const event = parseHertsRow(["F.U.K Full Moon H 3 499 Herts H 3 2247 JOINT PUB CRAWL TRAIL", "Saturday\n19th December", "Noon", ...rest.slice(1)], [], { date: "2026-12-13", runNumber: 2246 });
    expect(event).toMatchObject({ date: "2026-12-19", runNumber: 2247, title: "JOINT PUB CRAWL TRAIL" });
    expect(parseHertsRow(["Herts H 3 2290\nLASCAUX\nCAVEMAN TRAIL!", "Sunday 12/09/27", ...rest], [])?.title).toBe("LASCAUX CAVEMAN TRAIL!");
    expect(parseHertsRow(["Herts H 3 2254", "Sunday 24/01/27", ...rest], [])?.title).toBeUndefined();
  });
});
