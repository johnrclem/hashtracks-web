import { inferUpcomingDate, inferYearClosestToPublish } from "./year-inference";

describe("inferYearClosestToPublish", () => {
  it("uses the publish year for a date near the publish date", () => {
    expect(inferYearClosestToPublish(20, 7, "2026-07-19T10:00:00Z")).toBe("2026-07-20");
  });

  it("rolls forward across Dec→Jan for an announcement", () => {
    expect(inferYearClosestToPublish(4, 1, "2026-12-30T10:00:00Z")).toBe("2027-01-04");
  });

  it("rolls back for a recap published in January about December", () => {
    expect(inferYearClosestToPublish(28, 12, "2027-01-05T10:00:00Z")).toBe("2026-12-28");
  });

  it("skips years where the date does not exist", () => {
    expect(inferYearClosestToPublish(29, 2, "2027-02-20T10:00:00Z")).toBe("2028-02-29");
  });

  it("returns null for an invalid publish date", () => {
    expect(inferYearClosestToPublish(1, 1, "not-a-date")).toBeNull();
  });
});

describe("inferYearClosestToPublish preferWeekday", () => {
  it("picks the year whose date falls on the stated weekday over a closer one", () => {
    // 4 Dec is a Friday in 2026, a Saturday in 2027. Published mid-2027 the
    // closer year is 2027, but the post says Friday.
    expect(inferYearClosestToPublish(4, 12, "2027-06-20T00:00:00Z", 5)).toBe("2026-12-04");
  });
  it("falls back to the closest year when no candidate matches the weekday", () => {
    expect(inferYearClosestToPublish(4, 12, "2026-11-13T00:00:00Z", 0)).toBe("2026-12-04");
  });
});

describe("inferUpcomingDate", () => {
  const NOW = new Date("2026-12-13T12:00:00Z");

  it.each([
    { label: "later this month", day: 19, month: 12, weekday: 6, expected: "2026-12-19" },
    { label: "early next year", day: 3, month: 1, weekday: 0, expected: "2027-01-03" },
    { label: "ten months ahead", day: 10, month: 10, weekday: 0, expected: "2027-10-10" },
    { label: "two weeks ago", day: 29, month: 11, weekday: 0, expected: "2026-11-29" },
    { label: "on the earliest day of the window", day: 11, month: 11, weekday: 3, expected: "2026-11-11" },
    { label: "on the latest day of the window", day: 10, month: 11, weekday: 3, expected: "2027-11-10" },
  ])("resolves a date $label", ({ day, month, weekday, expected }) => {
    expect(inferUpcomingDate(day, month, weekday, NOW)).toBe(expected);
  });

  it("resolves a leap day", () => {
    expect(inferUpcomingDate(29, 2, 2, new Date("2027-12-13T12:00:00Z"))).toBe("2028-02-29");
  });

  it("rejects a date whose weekday belongs to another year", () => {
    expect(inferUpcomingDate(19, 12, 5, NOW)).toBeNull(); // Friday in 2025
    expect(inferUpcomingDate(19, 12, 0, NOW)).toBeNull(); // Sunday in 2027
  });

  it("rejects a day that does not exist", () => {
    expect(inferUpcomingDate(31, 11, 6, NOW)).toBeNull();
  });
});
