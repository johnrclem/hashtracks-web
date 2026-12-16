import { dropFailedMonths, mergeEventsById, monthsBetween, storeMonth } from "./calendar-months";
import type { HarelineEvent } from "./EventCard";

vi.mock("@/app/hareline/actions", () => ({ loadEventsForMonth: vi.fn() }));

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("monthsBetween", () => {
  it("gives one month for a range inside it", () => {
    expect(monthsBetween(day("2026-12-01"), day("2026-12-31"))).toEqual(["2026-12"]);
  });

  it("includes the past days a weeks grid starts on", () => {
    // "Next 2 weeks" on 1 Dec 2026 starts on Sunday 29 November.
    expect(monthsBetween(day("2026-11-29"), day("2026-12-12"))).toEqual(["2026-11", "2026-12"]);
  });

  it("crosses a year end, and does not skip a short month from a 31st", () => {
    expect(monthsBetween(day("2026-12-31"), day("2027-03-01"))).toEqual([
      "2026-12", "2027-01", "2027-02", "2027-03",
    ]);
  });
});

const event = (id: string, title: string) => ({ id, title }) as HarelineEvent;

describe("mergeEventsById", () => {
  it("keeps one copy of an event that is in two lists, preferring the later list", () => {
    const merged = mergeEventsById([event("a", "old"), event("b", "b")], [event("a", "new"), event("c", "c")]);
    expect(merged.map((e) => e.title)).toEqual(["new", "b", "c"]);
  });
});

describe("month results", () => {
  const november = [event("n", "November run")];
  const december = [event("d", "December run")];

  it("keeps the months already loaded that day", () => {
    const first = storeMonth(new Map(), "2026-12-16|", "2026-12", december);
    expect(storeMonth(first, "2026-12-16|", "2026-11", november)).toEqual(new Map([
      ["2026-12-16|2026-12", december],
      ["2026-12-16|2026-11", november],
    ]));
  });

  it("drops the previous day's months once one is loaded after midnight", () => {
    const yesterday = storeMonth(new Map(), "2026-12-16|", "2026-11", november);
    expect(storeMonth(yesterday, "2026-12-17|", "2026-12", december)).toEqual(new Map([
      ["2026-12-17|2026-12", december],
    ]));
  });

  it("forgets only the failed months on retry", () => {
    const loaded = storeMonth(new Map(), "2026-12-16|", "2026-12", december);
    const results = storeMonth(loaded, "2026-12-16|", "2026-11", "failed");
    expect(dropFailedMonths(results)).toEqual(loaded);
  });
});
