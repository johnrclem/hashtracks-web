import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRawEvent } from "@/test/factories";
import { addMalvernH3RunNumbers, parseMalvernH3RunsLog } from "./malvern-h3-run-numbers";

/** Rows cut from https://www.malvernhash.co.uk/hashes/?year=2026 (16 Dec 2026). */
const row = (id: number, number: string, date: string) => `<tr>
  <td class="text-mono text-small"><a href="/hashes/${id}/">
    <span class="badge badge-number">${number}</span>
  </a></td>
  <td class="hash-date">
    <a href="/hashes/${id}/">${date}</a>
  </td>
  <td><a href="/venues/fox-hanley-broadheath/">Fox Inn</a></td>
</tr>`;
const runsLog = (...rows: string[]) => `<nav><a href="/hashes/?year=2025">2025</a></nav>
  <table class="data-table"><thead><tr><th>#</th><th>Date</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;

const LOG_2026 = runsLog(row(4795, "2102", "22 Dec 2026"), row(4792, "2097", "17 Nov 2026"), row(4790, "2098", "24 Nov 2026"));

const run = (id: number, date: string, overrides = {}) =>
  buildRawEvent({
    date,
    kennelTags: ["malvern-h3"],
    runNumber: undefined,
    sourceUrl: `https://malvernhash.co.uk/hashes/${id}/`,
    ...overrides,
  });

function mockLogs(byYear: Record<string, string>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const body = byYear[url.searchParams.get("year") ?? ""];
    return new Response(body ?? "", { status: body === undefined ? 503 : 200 });
  });
}

afterEach(() => vi.restoreAllMocks());

it("reads each row's number against its link and date", () => {
  expect([...parseMalvernH3RunsLog(LOG_2026)]).toEqual([
    ["/hashes/4795/ 2026-12-22", 2102],
    ["/hashes/4792/ 2026-11-17", 2097],
    ["/hashes/4790/ 2026-11-24", 2098],
  ]);
});

describe("addMalvernH3RunNumbers", () => {
  it("numbers a year's runs from one request", async () => {
    const fetchSpy = mockLogs({ 2026: LOG_2026 });
    const events = [run(4792, "2026-11-17"), run(4790, "2026-11-24"), run(4795, "2026-12-22")];
    expect(await addMalvernH3RunNumbers(events)).toEqual({ enriched: 3, failures: [] });
    expect(events.map((e) => e.runNumber)).toEqual([2097, 2098, 2102]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("still numbers December when January's list fails", async () => {
    mockLogs({ 2026: LOG_2026 });
    const events = [run(4795, "2026-12-22"), run(4799, "2027-01-05")];
    const { enriched, failures } = await addMalvernH3RunNumbers(events);
    expect(enriched).toBe(1);
    expect(events.map((e) => e.runNumber)).toEqual([2102, undefined]);
    expect(failures).toEqual([{ url: "https://www.malvernhash.co.uk/hashes/?year=2027", message: "HTTP 503" }]);
  });

  it("reports a list with no numbered runs", async () => {
    mockLogs({ 2026: runsLog() });
    expect((await addMalvernH3RunNumbers([run(4795, "2026-12-22")])).failures).toHaveLength(1);
  });

  it.each([
    ["the feed and the list disagree on the date", run(4795, "2026-12-29")],
    ["the list doesn't have the run", run(4796, "2026-12-29")],
  ])("leaves the number out when %s", async (_why, event) => {
    mockLogs({ 2026: LOG_2026 });
    expect((await addMalvernH3RunNumbers([event])).enriched).toBe(0);
    expect(event.runNumber).toBeUndefined();
  });

  it.each([
    ["already has a number", { runNumber: 2102 }],
    ["links another site", { sourceUrl: "https://example.org/hashes/4795/" }],
    ["links the year list", { sourceUrl: "https://www.malvernhash.co.uk/hashes/?year=2026" }],
    ["has no link", { sourceUrl: undefined }],
  ])("fetches nothing for a run that %s", async (_why, overrides) => {
    const fetchSpy = mockLogs({});
    await addMalvernH3RunNumbers([run(4795, "2026-12-22", overrides)]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
