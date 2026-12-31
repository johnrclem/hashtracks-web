import type { RawEventData } from "@/adapters/types";
import { CLUBS } from "../backfill-calendar-history";
import { digestOf, pickRuns, type ClubHistory } from "./calendar-history";
import { withoutPrivateDetails } from "./home-address";

const club: ClubHistory = {
  kennel: "kawh3", sourceName: "KAW", before: "2025-03-27",
  notRuns: /meeting|party$|taco hash/i, unsure: /pub crawl/i, numbers: [14, 600], numberedAs: /kaw/i,
};
const row = (over: Partial<RawEventData> = {}): RawEventData => ({ date: "2020-01-02", kennelTags: ["kawh3"], title: "KAW!H3 trail", location: "Shipe Park", ...over });
const reasons = (rows: RawEventData[], c = club) => pickRuns(rows, c).leftOut.map((r) => r.reason);

describe("pickRuns", () => {
  it("keeps only the club's own rows from before the cutoff", () => {
    const { runs, leftOut } = pickRuns([row(), row({ kennelTags: ["ah3"], date: "2020-01-03" }), row({ date: "2025-03-27" })], club);
    expect(runs.map((r) => r.date)).toEqual(["2020-01-02"]);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ["a meeting", row({ title: "MisMan Meeting" }), "not a run"],
    ["a meeting with a year in its title", row({ title: "KAW Meeting 500" }), "unsure"],
    ["another club's numbered hash", row({ title: "Taco Hash #69", runNumber: 69 }), "not a run"],
    ["an entry only the club can place", row({ title: "Pub crawl" }), "unsure"],
    ["a blank entry", row({ location: undefined }), "nothing posted"],
  ])("leaves out %s", (_name, entry, reason) => {
    expect(pickRuns([entry], club).runs).toEqual([]);
    expect(reasons([entry])).toEqual([reason]);
  });

  it("keeps the club's numbered run whatever its theme", () => {
    const { runs } = pickRuns([row({ title: "KAW!H3 #43 - Flannel Pajama Party", runNumber: 43 })], club);
    expect(runs[0].runNumber).toBe(43);
  });

  it("doesn't take a year for a run number", () => {
    const years = { ...club, numbers: [14, 2070] as const };
    expect(reasons([row({ title: "KAW pub crawl 2020" }), row({ title: "KAW 1980's pub crawl" })], years)).toEqual(["unsure", "unsure"]);
  });

  it("drops a run number that isn't the club's own", () => {
    expect(pickRuns([row({ runNumber: 9000 })], club).runs[0].runNumber).toBeUndefined();
  });

  it("leaves out a repeating entry's own text, also after an edit of the series, but not a date with its own venue", () => {
    const series = ["2020-01-02", "2020-01-09", "2020-01-16"].map((date, i) => row({ date, recurringSeriesId: i ? "abc" : "abc_R20190116T000000" }));
    const posted = row({ date: "2020-01-23", recurringSeriesId: "abc", location: "Zilker Park" });
    expect(pickRuns([...series, posted], club).runs.map((r) => r.date)).toEqual(["2020-01-23"]);
  });

  it("keeps the fuller of two entries on one day", () => {
    const { runs, leftOut } = pickRuns([row({ title: "KAW" }), row({ title: "KAW #300", runNumber: 300 })], club);
    expect(runs.map((r) => r.title)).toEqual(["KAW #300"]);
    expect(leftOut).toEqual([{ date: "2020-01-02", title: "KAW", reason: "second entry that day" }]);
  });

  it("drops hares that are a sentence about who to call", () => {
    expect(pickRuns([row({ hares: "…if you have questions call Some Hasher" })], club).runs[0].hares).toBeUndefined();
  });

  it("follows the days listed by hand", () => {
    const { runs, leftOut } = pickRuns([row(), row({ date: "2020-01-09" })], { ...club, notOn: ["2020-01-02"], hide: ["2020-01-09"] });
    expect(leftOut.map((r) => r.date)).toEqual(["2020-01-02"]);
    expect(runs[0].location).toBeUndefined();
  });

  it("files a run the source gave a sibling under the club", () => {
    const { runs } = pickRuns([row({ kennelTags: ["pph4"], title: "Doctor Hash: CKH3 #594" })], { ...club, alsoMine: /CKH3 #\d/ });
    expect(runs[0].kennelTags).toEqual(["kawh3"]);
  });
});

describe("withoutPrivateDetails", () => {
  it.each([
    ["12 Example Hill Dr, Austin", "Trail starts from my driveway"],
    ["12 Example Hill Dr, Austin (Home of Some Hasher)", undefined],
    ["Hash House, 12 Example St, Key West", undefined],
    ["12 Example Cir, Springs", "Starting outside of Some Hasher’s residence"],
  ])("removes a hasher's home %#", (location, description) => {
    const clean = withoutPrivateDetails(row({ location, description, latitude: 1, longitude: 2, locationUrl: "https://maps.example/x" }));
    expect(clean).not.toHaveProperty("location");
    expect(clean).not.toHaveProperty("latitude");
    expect(clean).not.toHaveProperty("locationUrl");
  });

  it("removes the lines of the text that give a home, phone or email, and keeps the rest", () => {
    const description = "Hares: A & B\nOn-after at my house\n12 Example Hill Dr\nhttps://goo.gl/maps/abc\n30.12345, -97.12345\nmail someone@example.com\nBring a torch";
    expect(withoutPrivateDetails(row({ description })).description).toBe("Hares: A & B\nOn-after at my house\nBring a torch");
  });

  it.each([
    ["12 Barton Springs Rd, Austin", "Behind the Home Depot, stay home if sick. Keep Austin Weird Hash House Harriers"],
    ["Shipe Park, 4400 Avenue G, Austin", "On-after at my house"],
  ])("keeps a public place: %s", (location, description) => {
    expect(withoutPrivateDetails(row({ location, description })).location).toBe(location);
  });

  it.each([
    ["a phone number that ends a sentence", "Call the hare at 555-286-0444."],
    ["a cut-off email", "Pay someone@examp"],
    ["a cashtag", "Pay $SomeHasher"],
    ["a payee on the next line", "Venmo to:\nsome-hasher 123"],
    ["a payment handle", "$5 via Venmo: @Some-Hasher"],
    ["a home with a lower-case direction", "at my house\n1234 n Example ct"],
    ["a home on an ordinal street", "Trail from Some Hasher's place\n1234 E 5th St"],
    ["a home on a lower-case street", "On-after in the back yard, 1234 example st"],
  ])("removes %s", (_name, description) => {
    expect(withoutPrivateDetails(row({ description })).description ?? "").not.toMatch(/\d{3}|@/);
  });

  it("removes any street from the text except the venue's own", () => {
    const clean = withoutPrivateDetails(row({ location: "Some Pub, 100 Main St", description: "Some Pub, 100 Main St. Then 1234 N Example Hill Dr. Meet 6:30 PM on the way" }));
    expect(clean.description).toBe("Some Pub, 100 Main St. Then  Meet 6:30 PM on the way");
  });

  it("removes a home that another date's text gives", () => {
    const { runs } = pickRuns([
      row({ description: "On-after at my house, 1234 Example Ct" }),
      row({ date: "2020-01-09", location: "1234 Example Ct, Tucson" }),
    ], club);
    expect(runs[1].location).toBeUndefined();
  });

  it("removes a home on the dates that don't call it one", () => {
    const { runs } = pickRuns([
      row({ location: "1234 N Example Ct, Tucson", description: "ends at my house" }),
      row({ date: "2020-01-09", location: "1234 Example Ct Tucson" }),
      row({ date: "2020-01-16", location: "99 Example Ct, Tucson" }),
    ], club);
    expect(runs.map((r) => r.location)).toEqual([undefined, undefined, "99 Example Ct, Tucson"]);
  });

  it("keeps a numbered title that only looks like an address", () => {
    expect(withoutPrivateDetails(row({ title: "JH3 #1994 Halloween Hash", description: "ends at my house" })).title).toBe("JH3 #1994 Halloween Hash");
  });
});

it("gives the same digest for the same rows and another one after an edit", () => {
  expect(digestOf([row()])).toBe(digestOf([row()]));
  expect(digestOf([row()])).not.toBe(digestOf([row({ location: "Zilker Park" })]));
});

it("lists each club once", () => {
  expect(new Set(CLUBS.map((c) => c.kennel)).size).toBe(9);
});
