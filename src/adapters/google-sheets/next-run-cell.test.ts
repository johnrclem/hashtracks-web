import { parseCSV } from "./adapter";
import { parseNextRunCell } from "./next-run-cell";

/** RS2H3's first tab, exported on 31 December 2026. */
const FIRST_TAB = `,,,,,
,Next run,,,,
,RS2H3 2863 Fri 01 Jan 2027 2:00 pm,,,,
,New Year's Hangover Family Day @ Repulse Bay,,,,
,"Hare :Hopeless
Repulse Bay beach - Family Day Run
",,,,
,.,"Forecast in Hong Kong for the run time is 15°C.",,,
,4-week Hareline,,,,
,Date,Headline,Run #,Hare,Reccying at:
,Thu 07 Jan,,2863,BA,`;

const parse = (csv: string) => parseNextRunCell(parseCSV(csv));

describe("parseNextRunCell (#4362, #4363)", () => {
  it("reads the coming run", () => {
    expect(parse(FIRST_TAB)).toEqual({
      date: "2027-01-01",
      runNumber: 2863,
      title: "New Year's Hangover Family Day",
      hares: "Hopeless",
      location: "Repulse Bay beach",
      startTime: "14:00",
      description: "Repulse Bay beach - Family Day Run",
    });
  });

  it("reads a run with no time, headline or notes", () => {
    const csv = ",Next run\n,RS2H3 2864 Thu 07 Jan 2027\n,@ Tin Hau MTR\n,Hare : BA\n,.";
    expect(parse(csv)).toEqual({ date: "2027-01-07", runNumber: 2864, hares: "BA", location: "Tin Hau MTR" });
  });

  it("reads the hare below an empty headline cell", () => {
    const csv = `,Next run\n,RS2H3 2863 Thu 07 Jan 2027 6:45 pm\n,\n,"Hare :BA\nTin Hau MTR"\n,.\n,4-week Hareline`;
    expect(parse(csv)).toEqual({ date: "2027-01-07", runNumber: 2863, hares: "BA", startTime: "18:45", description: "Tin Hau MTR" });
  });

  it.each([["TBC"], ["TBA"]])("leaves the venue out while it reads %s", (venue) => {
    expect(parse(FIRST_TAB.replace("@ Repulse Bay", `@ ${venue}`))?.location).toBeUndefined();
  });

  it("returns null without the block or its date", () => {
    expect(parse(",4-week Hareline\n,Thu 07 Jan")).toBeNull();
    expect(parse(FIRST_TAB.replace("Fri 01 Jan 2027", "TBC"))).toBeNull();
  });
});
