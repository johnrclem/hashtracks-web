import { SOURCES } from "../../../prisma/seed-data/sources";
import { compileSilentSkipRules, matchSilentSkip } from "../skip-rules";

describe("Okinawa H3 Facebook source — shared Page with the Okinawa Poofters", () => {
  const source = SOURCES.find((s) => s.name === "Okinawa H3 Facebook Hosted Events");
  const rules = compileSilentSkipRules((source?.config as Record<string, unknown>).silentlySkipPatterns);
  const skipped = (title: string) => !!matchSilentSkip({ date: "2026-12-19", kennelTags: ["okinawa-h3"], title }, rules);

  it.each(["OPH3 - 384 (DHP)", "OPH3 #384", "Poofter Trail #384", "Okinawa Poofters hash"])(
    "keeps %s out of the main hash",
    (title) => expect(skipped(title)).toBe(true),
  );

  it.each(["OH3 #4482 White Elephant potluck hash", "OH3 #4484", "Spanksgiving Day 7 Family #4479", "OH3 #4490 joint trail with the Poofters"])(
    "files %s under the main hash",
    (title) => expect(skipped(title)).toBe(false),
  );

  it("links only the main hash", () => {
    expect(source?.kennelCodes).toEqual(["okinawa-h3"]);
  });
});
