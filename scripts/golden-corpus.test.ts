vi.mock("@/lib/db", () => ({ prisma: {} }));

import { compareWithStored, publicRow, readCorpus, readResults, unsafeReason } from "./lib/golden-corpus";

const corpus = readCorpus();

describe("golden corpus", () => {
  it("comes out of the pipeline as stored", () => {
    expect(readResults().map((r) => r.id)).toEqual(corpus.map((r) => r.id));
    const { identical, report } = compareWithStored();
    if (identical) return;
    throw new Error(
      `The pipeline changes golden corpus rows. If you meant that, run "npm run golden-corpus update" and ` +
        `commit the result.\n\n${report.slice(0, 8000)}`,
    );
  });

  it("covers every source type, with about 2,000 rows", () => {
    const types = new Set(corpus.map((r) => r.type));
    expect([...types].sort((a, b) => a.localeCompare(b))).toEqual([
      "FACEBOOK_HOSTED_EVENTS", "GOOGLE_CALENDAR", "GOOGLE_SHEETS", "HARRIER_CENTRAL", "HASHREGO", "HTML_SCRAPER",
      "ICAL_FEED", "MEETUP", "STATIC_SCHEDULE",
    ]);
    expect(corpus.length).toBeGreaterThan(1900);
    expect(new Set(corpus.map((r) => r.id)).size).toBe(corpus.length);
  });

  it("holds nothing the privacy patterns catch", () => {
    const unsafe = corpus.flatMap(({ id, row }) => {
      const reason = unsafeReason(row);
      return reason ? [`${id}: ${reason}`] : [];
    });
    expect(unsafe).toEqual([]);
  });
});

describe("unsafeReason", () => {
  const row = (description: string) => ({ date: "2026-12-05", kennelTags: ["nych3"], description });

  it.each([
    ["Questions: someone@example.com", "scrub removed something"],
    ["Ring 0151 496 0000 when lost", "scrub removed something"],
    ["Hash cash to @hash-cash", "handle or address"],
    ["Venmo the hares", "payment"],
    ["Gate code on the day", "access code"],
    ["Start at Flounder's house", "someone's home"],
    ["Dentist appointment", "private entry"],
    ["Hares: John Smith", "full name"],
    ["Hare – Mudflap (555) 010 – 0199", "long number"],
    ["webmaster AT example DOT org", "handle or address"],
    ["https://calendar.google.com/calendar/event?eid=abc", "not cleaned"],
    ["Start: 13 Example St, Springfield", "not cleaned"],
  ])("leaves out %j", (text, reason) => {
    expect(unsafeReason(row(text))).toBe(reason);
  });

  it.each([
    "Hares: Just John & Mudflap. Hash cash: $5. Trail #1234, 3-5 miles, on 2026-12-05.",
    "Map: https://maps.app.goo.gl/example. Run 100 Mill Road.",
  ])("keeps %j", (text) => {
    expect(unsafeReason(row(text))).toBeNull();
  });
});

describe("publicRow", () => {
  it("keeps known fields only, and replaces links, series ids, house numbers and exact places", () => {
    const stored = {
      date: "2026-12-05",
      kennelTags: ["nych3"],
      description: "[map](https://maps.app.goo.gl/abc123)[more](https://example.com/run?id=1) 1234 SE 15th, AB1 2AD, $5",
      location: "The Pub, 7 Example Lane",
      latitude: 40.7812345,
      sourceUrl: "https://www.google.com/calendar/event?eid=c2VjcmV0",
      recurringSeriesId: "secret",
      externalLinks: [{ url: "https://example.com", label: "Page" }],
      organiser: "someone",
    };
    expect(publicRow(stored, "id1")).toEqual({
      date: "2026-12-05",
      kennelTags: ["nych3"],
      description: "[map](https://maps.app.goo.gl/example)[more](https://example.org/link) 100 SE 15th, AB1 1AA, $5",
      location: "The Pub, 100 Example Lane",
      latitude: 41,
      sourceUrl: "https://example.org/run/id1",
      recurringSeriesId: "series-id1",
    });
  });

  it.each([
    "MH3 7PM start, H3 6PM, OH3 5KM trail",
    "5 Mile Loop, 10K Run Loop, 3.1069 miles, 72° and sunny",
    "Meet 7 PM Main Square on December 5 North Park, $ 5 East side",
  ])("leaves times, distances, dates and prices alone: %j", (description) => {
    expect(publicRow({ date: "2026-12-05", kennelTags: ["nych3"], description }, "id1").description).toBe(description);
  });

  it("cleans to something that cleaning again doesn't change", () => {
    const { description } = publicRow({ date: "2026-12-05", kennelTags: ["nych3"], description: "40.71234° N, 73.98765° W; 40°46'52.4\"N" }, "id1");
    expect(description).toBe("40.8° N, 40.8° W; 40°N");
    expect(publicRow({ date: "2026-12-05", kennelTags: ["nych3"], description }, "id1").description).toBe(description);
  });

  it("keeps a date in the venue field", () => {
    expect(publicRow({ date: "2026-12-05", kennelTags: ["nych3"], location: "Closed since 6 Sept 2026" }, "id1").location).toBe("Closed since 6 Sept 2026");
  });
});
