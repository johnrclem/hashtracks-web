import { loadDstH3History } from "./backfill-dst-h3-2010-history";

const rows = loadDstH3History();
const byDate = (date: string) => rows.find((r) => r.date === date);

describe("loadDstH3History", () => {
  it("covers runs #38-#68 in order, one a week", () => {
    expect(rows.map((r) => r.runNumber)).toEqual(Array.from({ length: 31 }, (_, i) => 38 + i));
    const days = rows.map((r) => Date.parse(`${r.date}T00:00:00Z`) / 86_400_000);
    expect(days.slice(1).every((d, i) => d - days[i] === 7)).toBe(true);
  });

  // The links are the stored events' own: a different one would leave the old RawEvent in place.
  it.each([
    ["2010-06-08", "qpftir1nshouf2ie797rojni1k_20100608T163000Z 1op2o8a7q9k5gif7m7b4n2ft7g@g"],
    ["2010-10-26", "qpftir1nshouf2ie797rojni1k_20101026T163000Z 1op2o8a7q9k5gif7m7b4n2ft7g@g"],
    ["2010-11-02", "qpftir1nshouf2ie797rojni1k_20101102T173000Z 1op2o8a7q9k5gif7m7b4n2ft7g@g"],
  ])("links %s to its calendar instance, across the clock change", (date, instance) => {
    const eid = new URL(byDate(date)?.sourceUrl ?? "").searchParams.get("eid") ?? "";
    expect(Buffer.from(eid, "base64url").toString()).toBe(instance);
    expect(eid).not.toContain("=");
  });

  it("titles a run by number unless its calendar title is already right", () => {
    expect(byDate("2010-06-08")?.title).toBe("DST #38");
    expect(byDate("2010-08-31")?.title).toBe("DST H3 50th Run");
  });
});
