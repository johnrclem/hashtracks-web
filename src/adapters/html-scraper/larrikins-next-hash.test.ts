import { readFileSync } from "node:fs";
import path from "node:path";
import type { Source } from "@/generated/prisma/client";
import { safeFetch } from "../safe-fetch";
import { LarrikinsNextHashAdapter, parseLarrikinsNextHash } from "./larrikins-next-hash";

vi.mock("../safe-fetch", () => ({ safeFetch: vi.fn() }));

// The live /next-hash/ `content.rendered` from WP REST (modified 2026-12-12).
const RENDERED = readFileSync(path.join(__dirname, "fixtures/larrikins-next-hash-2026-12-12.html.fixture"), "utf-8");
const MODIFIED = "2026-12-12T20:00:00";
const page = (...lines: string[]) => lines.map((line) => `<p>${line}</p>`).join("\n");

describe("parseLarrikinsNextHash", () => {
  it("reads the posted run", () => {
    expect(parseLarrikinsNextHash(RENDERED, MODIFIED)).toMatchObject({
      date: "2026-12-16",
      kennelTags: ["larrikins"],
      title: "CLH3 Third Wednesday Trail #69!",
      location: "10 N Boylan Ave, Raleigh, NC 27603",
      startTime: "18:30",
      cost: "$1",
      onAfter: null,
      sourceUrl: "https://www.carolinalarrikins.com/next-hash/",
    });
  });

  it("never takes the joke number for a run number", () => {
    expect(parseLarrikinsNextHash(RENDERED, MODIFIED)?.runNumber).toBeUndefined();
  });

  it("keeps the circle-up and pack-off times in the description", () => {
    expect(parseLarrikinsNextHash(RENDERED, MODIFIED)?.description).toContain("pack off at 7:15pm");
  });

  it("reads a named hare and on-after, and clears an open venue", () => {
    const run = parseLarrikinsNextHash(
      page("WHAT: First Wednesday", "WHEN: January 6th, 2027. Meet at 6:30pm.", "WHERE: TBD.", "HARES: Dr. Example", "ON-AFTER: The Pub."),
      MODIFIED,
    );
    expect(run).toMatchObject({ date: "2027-01-06", hares: "Dr. Example", location: null, onAfter: "The Pub" });
  });

  it("dates a January run posted in December without a year in the next year", () => {
    expect(parseLarrikinsNextHash(page("WHEN: January 6th. Meet at 6:30pm."), MODIFIED)?.date).toBe("2027-01-06");
  });

  it("keeps this year for a page edited on run day", () => {
    expect(parseLarrikinsNextHash(page("WHEN: January 6th. Meet at 6:30pm."), "2027-01-06T15:00:00")?.date).toBe("2027-01-06");
  });

  it.each([
    ["WHEN: January 6th, 2027. Meet around 6:30. Circle up at 7:00pm", "18:30"],
    ["WHEN: January 6th, 2027. Meet 6:30-7:00pm", "18:30"],
    ["WHEN: January 6, 2027 @ 18:30", "18:30"],
    ["WHEN: January 6, 2027 at 6pm, off at 6:30", "18:00"],
    ["WHEN: January 6, 2027", undefined],
  ])("%s starts at %s", (line, startTime) => {
    expect(parseLarrikinsNextHash(page(line), MODIFIED)?.startTime).toBe(startTime);
  });

  it("reads labels typed another way, and a value in the next paragraph", () => {
    const run = parseLarrikinsNextHash(
      page("WHAT: TBD", "<strong>When </strong>: January 6th, 2027", "WHERE:", "10 N Boylan Ave, Raleigh", "HARE(S): Dr. Example", "Bring a torch"),
      MODIFIED,
    );
    expect(run).toMatchObject({ title: undefined, location: "10 N Boylan Ave, Raleigh", hares: "Dr. Example" });
    expect(run?.description).toBe("January 6th, 2027\nBring a torch");
  });

  it.each([
    [["WHAT: CANCELLED - Third Wednesday Trail", "WHEN: December 16th, 2026."]],
    [["WHAT: Third Wednesday Trail", "WHEN: December 16th, 2026 - CANCELLED"]],
  ])("marks a run called off: %s", (lines) => {
    expect(parseLarrikinsNextHash(page(...lines), MODIFIED)?.calledOff).toBe(true);
  });

  it("returns null while the date is open, and throws when there is none to read", () => {
    expect(parseLarrikinsNextHash(page("WHEN: TBD."), MODIFIED)).toBeNull();
    expect(() => parseLarrikinsNextHash(page("WHEN: whenever"), MODIFIED)).toThrow('no date in "whenever"');
    expect(() => parseLarrikinsNextHash(page("Be right back"), MODIFIED)).toThrow("no WHEN line");
  });
});

describe("LarrikinsNextHashAdapter", () => {
  const source = { scrapeDays: 90 } as Source;
  const respond = (body: unknown, ok = true) =>
    vi.mocked(safeFetch).mockResolvedValue({ ok, status: ok ? 200 : 503, json: async () => body } as never);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the page's one run, past or not", async () => {
    respond([{ modified: MODIFIED, content: { rendered: RENDERED } }]);
    const result = await new LarrikinsNextHashAdapter().fetch(source);
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-16"]);
  });

  it.each([
    ["a refused page", {}, false, "HTTP 503"],
    ["no such page", [], true, 'no WordPress page "next-hash"'],
    ["a page without a run", [{ modified: MODIFIED, content: { rendered: "<p>Moved</p>" } }], true, "no WHEN line"],
  ])("reports %s as an error", async (_label, body, ok, message) => {
    respond(body, ok);
    const result = await new LarrikinsNextHashAdapter().fetch(source);
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toContain(message);
  });
});
