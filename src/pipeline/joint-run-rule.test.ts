import { matchJointRun, type JointRunCandidate } from "./joint-run-rule";

type Kennel = JointRunCandidate["kennel"];
const kennel = (kennelCode: string, shortName: string, region: string, pin: [number, number] | null, fullName = `${shortName} Hash House Harriers`): Kennel =>
  ({ kennelCode, shortName, fullName, region, latitude: pin?.[0] ?? null, longitude: pin?.[1] ?? null });

function run(k: Kennel, fields: Partial<JointRunCandidate> & { pin?: [number, number] } = {}): JointRunCandidate {
  const { pin, ...rest } = fields;
  return {
    id: `evt_${k.kennelCode}`, kennelId: k.kennelCode, date: new Date("2027-01-01T12:00:00Z"), runNumber: null,
    title: null, description: null, haresText: null, startTime: null, sourceUrl: `https://example.org/${k.kennelCode}`,
    latitude: pin?.[0] ?? null, longitude: pin?.[1] ?? null, kennel: k, eventKennels: [{ kennelId: k.kennelCode }], ...rest,
  };
}

const SOH4 = kennel("soh4", "SOH4", "Syracuse, NY", [43.05, -76.15]);
const IH3 = kennel("ih3", "Ithaca H3", "Ithaca, NY", [42.44, -76.5]);
const HAGUE = kennel("hagueh3", "Hague H3", "The Hague", [52.08, 4.3]);
const AH3_NL = kennel("ah3-nl", "AH3", "Amsterdam", [52.37, 4.9], "Amsterdam Hash House Harriers");
const FILTH = kennel("filth-h3", "FILTH H3", "Amsterdam", [52.37, 4.9]);
const KYOTO = kennel("kyoto-h3", "Kyoto H3", "Kansai", [35.01, 135.77]);
const KFMH3 = kennel("kfmh3", "KFMH3", "Kansai", [34.69, 135.5], "Kansai Full Moon Hash House Harriers");
const OSAKA = kennel("osaka-h3", "Osaka H3", "Kansai", [34.69, 135.5]);
const EBH3 = kennel("ebh3", "East Bay H3", "Oakland, CA", [37.8, -122.27]);
const MARIN = kennel("marinh3", "Marin H3", "San Francisco, CA", [37.97, -122.53]);
const AUSTIN = kennel("ah3", "AH3", "Austin, TX", [30.27, -97.74], "Austin Hash House Harriers");
const ALOHA = kennel("ah3-hi", "AH3", "Honolulu, HI", [21.31, -157.86], "Aloha Hash House Harriers");
const BMH3 = kennel("bmh3-tx", "BMH3", "Houston, TX", [29.76, -95.37], "Brass Monkey Hash House Harriers");
const H4 = kennel("h4-tx", "H4", "Houston, TX", [29.76, -95.37], "Houston Hash House Harriers");
const SDH3 = kennel("sdh3", "San Diego H3", "San Diego, CA", [32.72, -117.16]);
const HUMPIN = kennel("humpin-sd", "Humpin'", "San Diego, CA", [32.72, -117.16]);
const BFMH3 = kennel("bfmh3", "BFMH3", "Bangkok", [13.76, 100.5], "Bangkok Full Moon Hash House Harriers");
const FMH3_BKK = kennel("fmh3-bkk", "FMH3", "Bangkok", [13.76, 100.5], "Other Hash House Harriers");

const NEAR: [number, number] = [42.569, -76.251];
/** ~0.5 km from NEAR. */
const NEAR_TOO: [number, number] = [42.565, -76.249];
/** ~8 km from NEAR. */
const ACROSS_TOWN: [number, number] = [42.64, -76.25];

describe("matchJointRun", () => {
  it.each<[string, JointRunCandidate, JointRunCandidate]>([
    ["same place, same hares, nine minutes apart (#4316)",
      run(SOH4, { title: "New Beers 2027", haresText: "Kicky & BVD", startTime: "13:09", pin: NEAR, runNumber: 876 }),
      run(IH3, { title: "New Beers with SOH4", haresText: "Kicky & BVD", startTime: "13:00", pin: NEAR_TOO, runNumber: 1145 })],
    ["same place and hares, no name (#4365)",
      run(HAGUE, { haresText: "LayHer / Fuck a Duck", startTime: "15:00", pin: [52.3125, 5.0449] }),
      run(AH3_NL, { haresText: "Layher & Fuck A Duck", startTime: "15:00", pin: [52.3124, 5.0434] })],
    ["pins 3 km apart, one hare, titles that name each other (#4235)",
      run(KYOTO, { title: "#172 Halloween Birthday Run (Joint Run with KFMH3 #505)", haresText: "Chemical Smile", pin: [35.0, 135.76] }),
      run(KFMH3, { title: "Run #505 Halloween Birthday Run (Joint Run with Kyoto H3 #172)", haresText: "Chemical Smile", pin: [35.027, 135.76] })],
    ["no pins, but nearby kennels, one hare and a name",
      run(KFMH3, { title: "Run #601 Grab a drink (Joint run with Osaka H3)", haresText: "Blue Cherry Boy", startTime: "15:30" }),
      run(OSAKA, { title: "Run #279 Grab a drink (joint run with KFMH3)", haresText: "Blue Cherry Boy" })],
    ["no pins and no hares, but both titles name the other kennel",
      run(KFMH3, { title: "Joint run with Osaka H3" }), run(OSAKA, { title: "Joint run with KFMH3" })],
    ["same place and a title that uses the kennel code",
      run(EBH3, { title: "Marin/EBH3 Tacky Gift Exchange", haresText: "Dr. Kimble", pin: NEAR }),
      run(MARIN, { title: "Annual MH3/EBH3 Tacky Gift Exchange", haresText: "Doctor Kimble", pin: NEAR })],
    ["same place and a short name without H3",
      run(AH3_NL, { title: "Blue Moon with FILTH", pin: NEAR }), run(FILTH, { title: "Blue Moon", pin: NEAR })],
    ["a hare named by a number", run(SOH4, { haresText: "007", pin: NEAR }), run(IH3, { haresText: "007", pin: NEAR })],
    ["one hare of several", run(SOH4, { haresText: "Sweet Hole Sister Slammer", pin: NEAR }), run(IH3, { haresText: "Kicky, Sister Slammer", pin: NEAR })],
  ])("links %s", (_name, a, b) => {
    expect(matchJointRun(a, b)).toBe("linked");
    expect(matchJointRun(b, a)).toBe("linked");
  });

  it.each<[string, JointRunCandidate, JointRunCandidate]>([
    ["namesakes an ocean apart when a pin is missing",
      run(AUSTIN, { title: "WAKO H3 Onesie Hash", haresText: "4 Ways to Italy", startTime: "14:00", pin: [31.53, -97.14] }),
      run(ALOHA, { title: "AH3 #1822 - Nu'uanu Pali", haresText: "4 Ways to Italy", startTime: "14:00" })],
    ["kennels an ocean apart that name each other, when a pin is missing",
      run(AUSTIN, { title: "Joint run with Kyoto H3", haresText: "Chemical Smile" }), run(KYOTO, { title: "Joint run with Austin Hash House Harriers", haresText: "Chemical Smile" })],
    ["a run across town named only in a pasted description",
      run(BMH3, { title: "Brass Monkey H3 #404", haresText: "KatchUp & Short Cummingz", startTime: "15:00", pin: NEAR }),
      run(H4, { title: "H4 Run #2536", haresText: "Buy Fellatio, KatchUp", description: "BMH3 #414 – 12/06/2025", startTime: "15:00", pin: ACROSS_TOWN })],
    ["the same hares four hours apart",
      run(SDH3, { haresText: "Clappin' Cousin", startTime: "10:00", pin: NEAR }), run(HUMPIN, { haresText: "Clappin' Cousin", startTime: "14:00", pin: NEAR })],
    ["a name inside another word",
      run(BFMH3, { title: "BFMH3 Trail #260", haresText: "Just Swallows" }), run(FMH3_BKK, { title: "Trail #949", haresText: "Just Swallows" })],
    ["one page stored under two kennels",
      run(SOH4, { haresText: "Kicky", pin: NEAR, sourceUrl: "https://example.org/1" }), run(IH3, { haresText: "Kicky", pin: NEAR, sourceUrl: "https://example.org/1" })],
    ["runs on two days", run(SOH4, { haresText: "Kicky", pin: NEAR }), run(IH3, { haresText: "Kicky", pin: NEAR, date: new Date("2027-01-02T12:00:00Z") })],
    ["pins further apart than a town, whatever the texts say",
      run(KYOTO, { title: "with KFMH3", haresText: "Chemical Smile", pin: [35.0, 135.76] }), run(KFMH3, { title: "with Kyoto H3", haresText: "Chemical Smile", pin: [34.69, 135.5] })],
    ["a description that mentions a sister kennel", run(SOH4, { description: "See also Ithaca H3", pin: NEAR }), run(IH3, { pin: NEAR })],
    ["a town that is in both kennels' names",
      run(kennel("auckland-hussies", "Auckland Hussies", "Auckland", null), { title: "Auckland Hussies Trail", pin: NEAR }),
      run(kennel("ah3-nz", "Auckland H3", "Auckland", null), { title: "Run w/ Dodge", pin: NEAR })],
    ["events that already share a kennel",
      run(SOH4, { haresText: "Kicky", pin: NEAR, eventKennels: [{ kennelId: "soh4" }, { kennelId: "ih3" }] }), run(IH3, { haresText: "Kicky", pin: NEAR })],
  ])("doesn't link %s", (_name, a, b) => {
    expect(matchJointRun(a, b)).toBeNull();
    expect(matchJointRun(b, a)).toBeNull();
  });

  it.each(["TBD", "Mystery Hare", "Hares needed", "Friends", "Santa", "probably you", "Misman", "Maybe you", "Could be you!", "Joint Masters", "Drinking practice", "To be announced", "Unknown", "Hare Raiser"])("doesn't take %s for a shared hare", (haresText) => {
    expect(matchJointRun(run(SOH4, { haresText, pin: NEAR }), run(IH3, { haresText, pin: NEAR }))).toBeNull();
  });

  it("reports the same spot and start as possible, not linked", () => {
    const at = (startTime: string) => ({ startTime, pin: NEAR });
    expect(matchJointRun(run(SOH4, at("13:00")), run(IH3, at("13:15")))).toBe("possible");
    expect(matchJointRun(run(SOH4, at("13:00")), run(IH3, at("13:30")))).toBeNull();
    expect(matchJointRun(run(SOH4, at("13:00")), run(IH3, { pin: NEAR }))).toBeNull();
  });
});
