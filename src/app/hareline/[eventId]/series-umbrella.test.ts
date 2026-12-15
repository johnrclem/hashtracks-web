import { isSeriesUmbrella } from "./series-umbrella";

const noon = (day: string) => new Date(`${day}T12:00:00.000Z`);

describe("isSeriesUmbrella", () => {
  it("is false for an event that is not a series parent", () => {
    expect(isSeriesUmbrella({ isSeriesParent: false, date: noon("2027-02-18") }, [])).toBe(false);
  });

  it("is false for a parent that is the series' first day", () => {
    const parent = { isSeriesParent: true, date: noon("2027-02-18") };
    expect(isSeriesUmbrella(parent, [{ date: noon("2027-02-19") }, { date: noon("2027-02-20") }])).toBe(false);
  });

  it("is false for a parent whose other days are all hidden", () => {
    expect(isSeriesUmbrella({ isSeriesParent: true, date: noon("2027-02-18") }, [])).toBe(false);
  });

  it("is true for an umbrella with a day of its own on the parent's date", () => {
    const parent = { isSeriesParent: true, date: noon("2026-06-26") };
    expect(isSeriesUmbrella(parent, [{ date: noon("2026-06-26") }, { date: noon("2026-06-27") }])).toBe(true);
  });

  it("compares calendar days, not instants", () => {
    const parent = { isSeriesParent: true, date: noon("2026-06-26") };
    expect(isSeriesUmbrella(parent, [{ date: new Date("2026-06-26T00:00:00.000Z") }])).toBe(true);
  });
});
