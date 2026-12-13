import { dropSeriesCopies, type SeriesPost } from "./series-copies";

/** A post of a recurring series; `text` defaults to one text per run number, as Meetup's untouched copies share. */
function post(id: string, date: string, runNumber: number | undefined, over: Partial<SeriesPost["raw"]> = {}, opts: { inSeries?: boolean; text?: string } = {}): SeriesPost {
  return {
    id,
    inSeries: opts.inSeries ?? true,
    text: opts.text ?? `Paris H3 R*n ${runNumber}`,
    raw: {
      date,
      kennelTags: ["paris-h3"],
      title: `Paris H3 R*n ${runNumber}`,
      runNumber,
      hares: `hares of ${runNumber}`,
      description: `Paris H3 R*n ${runNumber}|`,
      startTime: "14:00",
      location: "Paris",
      cost: "5 €",
      sourceUrl: `https://www.meetup.com/parish3-schhh/events/${id}/`,
      ...over,
    },
  };
}

const ids = (posts: SeriesPost[]) =>
  dropSeriesCopies(posts).events.map((e) => e.sourceUrl!.split("/events/")[1].replace("/", ""));

// Paris H3, 12 Dec 2026: three "every 2 weeks on Saturday" series, each frozen at the
// run it was first posted for (#1144, #1145, #1146), plus the posts edited per run.
const PARIS = [
  post("317129790", "2026-11-14", 1147),
  post("317129791", "2026-11-14", 1144),
  post("317338855", "2026-12-12", 1149),
  post("317536175", "2026-12-26", 1150, {}, { text: "1150 a" }),
  post("317536225", "2026-12-26", 1150, {}, { text: "1150 b" }),
  post("317723267", "2026-12-26", 1145),
  post("317723268", "2026-12-26", 1144),
  post("317536209", "2027-01-09", 1151),
  post("mnhpbvykcdbjb", "2027-02-06", 1146),
  post("qnblbvykcdbjb", "2027-02-06", 1144),
  post("znblbvykcdbjb", "2027-02-06", 1145),
  post("mnhpbvykcdbbc", "2027-02-20", 1146),
  post("qnblbvykcdbbc", "2027-02-20", 1144),
  post("znblbvykcdbbc", "2027-02-20", 1145),
];

describe("dropSeriesCopies", () => {
  it("drops the copies beside the run's own post, numeric ids included", () => {
    expect(ids(PARIS).slice(0, 5)).toEqual(["317129790", "317338855", "317536175", "317536225", "317536209"]);
  });

  it("keeps one copy on a date nobody has posted, without the old run's number, hares or text", () => {
    const { events, copiesDropped, copiesCleared } = dropSeriesCopies(PARIS);
    expect(events.slice(5)).toEqual([
      {
        date: "2027-02-06",
        kennelTags: ["paris-h3"],
        title: undefined,
        runNumber: null,
        hares: null,
        description: null,
        startTime: "14:00",
        location: "Paris",
        cost: "5 €",
        sourceUrl: "https://www.meetup.com/parish3-schhh/events/mnhpbvykcdbjb/",
      },
      expect.objectContaining({ date: "2027-02-20", runNumber: null, hares: null }),
    ]);
    expect({ copiesDropped, copiesCleared }).toEqual({ copiesDropped: 7, copiesCleared: 2 });
  });

  it("picks the same copy whatever order Meetup lists them in", () => {
    expect(ids([...PARIS].reverse()).sort()).toEqual(ids(PARIS).sort());
  });

  it("keeps the first date of a new series: its number is the run's own", () => {
    const { events } = dropSeriesCopies([
      post("1", "2027-01-09", 1151),
      post("2", "2027-01-23", 1152),
      post("3", "2027-02-06", 1152),
    ]);
    expect(events.map((e) => [e.date, e.runNumber, e.hares])).toEqual([
      ["2027-01-09", 1151, "hares of 1151"],
      ["2027-01-23", 1152, "hares of 1152"],
      ["2027-02-06", null, null],
    ]);
  });

  it("drops a copy beside the real run when the run moved to another start time or left the series", () => {
    const run = post("9", "2027-02-06", 1153, { startTime: "15:00" }, { inSeries: false });
    expect(ids([...PARIS, run]).filter((id) => id.endsWith("cdbjb"))).toEqual([]);
  });

  it("keeps the copy beside an unnumbered social at another time", () => {
    const party = post("9", "2027-02-06", undefined, { startTime: "19:00", title: "Holiday Party" }, { inSeries: false });
    expect(ids([...PARIS, party])).toEqual(expect.arrayContaining(["mnhpbvykcdbjb", "9"]));
  });

  it("drops a copy on the oldest date listed, where no earlier run can prove it is one", () => {
    expect(ids([post("2", "2027-01-09", 1151), post("1", "2027-01-09", 1144), post("3", "2027-01-23", 1144)])).toEqual(["2", "3"]);
  });

  it("keeps both runs of a double-header on the first date of their series", () => {
    const { events } = dropSeriesCopies([
      post("1", "2027-01-09", 39), post("2", "2027-01-09", 40),
      post("3", "2027-01-23", 39), post("4", "2027-01-23", 40),
    ]);
    expect(events.map((e) => e.runNumber)).toEqual([39, 40, null]);
  });

  it("leaves a reused title alone when the description was written for the date", () => {
    const { events } = dropSeriesCopies([
      post("1", "2026-12-13", 1724, { hares: "Carrot Top" }, { text: "RH3 # 1724\nmeet at the park" }),
      post("2", "2026-12-20", 1724, { hares: "Choo Choo" }, { text: "RH3 # 1724\nmeet at the pub" }),
    ]);
    expect(events.map((e) => e.hares)).toEqual(["Carrot Top", "Choo Choo"]);
  });

  it("never touches recurring posts that carry no run number", () => {
    // BDSM H3 ran two weekly socials on one evening; Zurich lists "ZH3 Hash # 17xx: Hare needed" every Thursday.
    const socials = ["2018-12-05", "2018-12-12"].flatMap((d) => [
      post(`${d}a`, d, undefined, { startTime: "17:45", title: "Brewery Social Run!" }, { text: "brewery" }),
      post(`${d}b`, d, undefined, { startTime: "18:00", title: "County Grill Social" }, { text: "grill" }),
    ]);
    const out = dropSeriesCopies(socials);
    expect(out.events).toEqual(socials.map((s) => s.raw));
    expect(out).toMatchObject({ copiesDropped: 0, copiesCleared: 0 });
  });

  it("keeps several numbered runs on one date", () => {
    // Asheville, 17 Jun 2022.
    const runs = [87, 696, 695].map((n) => post(String(n), "2022-06-17", n));
    expect(dropSeriesCopies(runs).events).toEqual(runs.map((r) => r.raw));
  });

  it("compares numbers within one numbering only", () => {
    // Asheville files Moonshine H3 runs under AVLH3.
    const avl = (id: string, date: string, title: string, n: number, startTime: string) =>
      post(id, date, n, { kennelTags: ["avlh3"], title: `${title} #${n}`, startTime });
    const { events } = dropSeriesCopies([
      avl("1", "2026-12-05", "AVLH3", 764, "14:00"),
      avl("2", "2026-12-12", "AVLH3", 765, "14:00"),
      avl("3", "2026-12-12", "Moonshine H3", 105, "19:30"),
      avl("4", "2027-01-09", "Moonshine H3", 105, "19:30"),
    ]);
    expect(events.map((e) => e.runNumber)).toEqual([764, 765, 105, null]);
  });

  it("compares runs of one kennel only", () => {
    const sansClue = { kennelTags: ["sans-clue-h3"] };
    const { events } = dropSeriesCopies([
      post("1", "2026-12-12", 1149),
      post("2", "2026-12-20", 203, sansClue),
      post("3", "2027-01-03", 203, sansClue),
    ]);
    expect(events.map((e) => e.runNumber)).toEqual([1149, 203, null]);
  });
});
