import { safeFetch } from "@/adapters/safe-fetch";
import { GoHashAdapter, extractInitialState, parseGoHashRun, parseGoHashSpecialEvent } from "./gohash";
import type { GoHashRun } from "./gohash";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
const mockSafeFetch = vi.mocked(safeFetch);

// Fixtures mirror the LIVE goHash `__INITIAL_STATE__.runs.runs[]` shape:
// `location` / `location_url` / `location_links` (NOT the legacy
// `runsite*` keys). Verified against penanghash3.org + hashhouseharrietspenang.com.
// Dates are static here on purpose — these are parse-only tests with no scrape
// window, so they can't time-bomb (see feedback_windowed_adapter_test_needs_relative_dates).
const SAMPLE_HTML = `
<!DOCTYPE html>
<html>
<body>
  <div id="app"></div>
  <script>
    window.__INITIAL_STATE__ = {"detection":{"host":"x"},"runs":{"runs":[
      {"run_number":3176,"run_date":"2026-06-15","run_name":null,"run_group":null,"run_group_label":null,"hare":"Mr. Cool","location":"Kali Corner","location_url":"https://maps.app.goo.gl/6sYjGXsrKKKJzsp68","location_links":[{"kind":"google","label":"Google Maps","url":"https://maps.app.goo.gl/6sYjGXsrKKKJzsp68"}],"notes":null,"run_type_name":"Normal","run_type_pricing":[{"label":"Guest","amount":30}],"pricing_currency":"MYR"},
      {"run_number":3177,"run_date":"2026-06-22","hare":"Fleabag, Oyster Licker","location":"Bukit Jambul","location_url":null,"location_links":null,"notes":"Bring a torch — night trail."}
    ]}};
  </script>
</body>
</html>`;

// Harriets Penang (hhhpenang) — same shared adapter, same field shape.
const HARRIETS_HTML = `
<html><body><script>
  window.__INITIAL_STATE__ = {"runs":{"runs":[
    {"run_number":2748,"run_date":"2026-06-11","hare":"Pussycat","location":"Waterfall Rd Big Car Park","location_url":"https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7","location_links":[{"kind":"google","label":"Google Maps","url":"https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7"}]}
  ]}};
</script></body></html>`;

describe("extractInitialState", () => {
  it("parses a balanced JSON blob after the marker", () => {
    const state = extractInitialState(SAMPLE_HTML);
    expect(state).not.toBeNull();
    expect(state?.runs?.runs).toHaveLength(2);
    expect(state?.runs?.runs?.[0].run_number).toBe(3176);
  });
  it("returns null when the marker is absent", () => {
    expect(extractInitialState("<html></html>")).toBeNull();
  });
  it("handles braces inside string literals correctly", () => {
    const html = `window.__INITIAL_STATE__ = {"runs":{"runs":[]},"note":"}}}"};`;
    const state = extractInitialState(html);
    expect(state).not.toBeNull();
    expect(state?.runs?.runs).toEqual([]);
  });
});

describe("parseGoHashRun", () => {
  const config = { kennelTag: "penangh3", startTime: "17:30" };

  it("parses a full run with location + external links", () => {
    const run = {
      run_number: 3176,
      run_date: "2026-06-15",
      hare: "Mr. Cool",
      location: "Kali Corner",
      location_url: "https://maps.app.goo.gl/6sYjGXsrKKKJzsp68",
      location_links: [
        { kind: "google", label: "Google Maps", url: "https://maps.app.goo.gl/6sYjGXsrKKKJzsp68" },
        { kind: "waze", label: "Waze", url: "https://waze.com/ul/xyz" },
      ],
    };
    const event = parseGoHashRun(run, config, "https://penanghash3.org/hareline/upcoming");
    expect(event).not.toBeNull();
    expect(event?.date).toBe("2026-06-15");
    expect(event?.runNumber).toBe(3176);
    expect(event?.hares).toBe("Mr. Cool");
    expect(event?.location).toBe("Kali Corner");
    expect(event?.locationUrl).toBe("https://maps.app.goo.gl/6sYjGXsrKKKJzsp68");
    expect(event?.startTime).toBe("17:30");
    expect(event?.kennelTags[0]).toBe("penangh3");
    // Deduped: locationUrl removed from externalLinks
    expect(event?.externalLinks).toEqual([
      { url: "https://waze.com/ul/xyz", label: "Waze" },
    ]);
  });

  it("captures notes as description", () => {
    const run = {
      run_number: 3177,
      run_date: "2026-06-22",
      location: "Bukit Jambul",
      notes: "Bring a torch — night trail.",
    };
    const event = parseGoHashRun(run, config, "x");
    expect(event?.description).toBe("Bring a torch — night trail.");
    expect(event?.location).toBe("Bukit Jambul");
  });

  it("sorts comma-separated hares for stable fingerprint", () => {
    const run = { run_number: 3177, run_date: "2026-06-22", hare: "Fleabag, Oyster Licker" };
    const event = parseGoHashRun(run, config, "x");
    expect(event?.hares).toBe("Fleabag, Oyster Licker");
    // Reversed order should produce the same sorted output
    const reversed = { ...run, hare: "Oyster Licker, Fleabag" };
    expect(parseGoHashRun(reversed, config, "x")?.hares).toBe("Fleabag, Oyster Licker");
  });

  it("returns null for a non-string run_date from the API", () => {
    expect(parseGoHashRun({ run_number: 1, run_date: 20261119 as never }, { kennelTag: "x" }, "https://x")).toBeNull();
  });

  it("returns null when run_date is missing or malformed", () => {
    expect(parseGoHashRun({ run_number: 1 }, config, "x")).toBeNull();
    expect(parseGoHashRun({ run_date: "April 13" }, config, "x")).toBeNull();
  });

  it("emits an event even when hare/location are null", () => {
    const event = parseGoHashRun(
      { run_number: 9, run_date: "2026-05-01" },
      config,
      "x",
    );
    expect(event).not.toBeNull();
    expect(event?.hares).toBeUndefined();
    expect(event?.location).toBeUndefined();
    expect(event?.description).toBeUndefined();
  });

  // Title resolution: run_name wins, then run_group_label; the opaque
  // run_group UUID must NEVER surface as a title (merge.ts synthesizes one
  // when both readable fields are empty). Shapes drawn from the real Penang H3
  // archive (Run #1 "First Run"/"Founders", #3200 "Angmohs").
  const RUN_GROUP_UUID = "cda839a5-13f9-4d70-9aab-a4c4c9a13b2e";
  it.each<{ label: string; run: GoHashRun; expected: string | undefined }>([
    { label: "run_name wins", run: { run_name: "First Run", run_group_label: "Founders", run_group: RUN_GROUP_UUID }, expected: "First Run" },
    { label: "falls back to run_group_label", run: { run_name: null, run_group_label: "Angmohs", run_group: RUN_GROUP_UUID }, expected: "Angmohs" },
    { label: "never leaks a run_group UUID", run: { run_group: RUN_GROUP_UUID }, expected: undefined },
  ])("title: $label", ({ run, expected }) => {
    const event = parseGoHashRun({ run_number: 1, run_date: "2026-04-10", ...run }, config, "x");
    expect(event?.title).toBe(expected);
  });

  it("clears a hare and a venue the site has emptied (#3956)", () => {
    // 2026-04-15: a run was inserted and the venues moved down a row.
    const event = parseGoHashRun(
      { run_number: 2745, run_date: "2026-05-21", run_name: null, hare: null, location: null },
      config,
      "x",
    );
    expect(event).toMatchObject({ hares: null, location: null });
    expect(event?.title).toBeUndefined();
  });

  it.each<[string, GoHashRun, string | null | undefined]>([
    ["the group when no hare is named", { run_name: "Deepavali Run", run_group_label: "Indians", hare: null }, "Indians"],
    ["the named hare before the group", { run_name: "CNY Run", run_group_label: "Chinese", hare: "Backdoor Jo" }, "Backdoor Jo"],
    ["the named hare of a titled run", { run_name: "Birthday Run", run_group_label: null, hare: "Biking Sheila" }, "Biking Sheila"],
  ])("hares: %s (#3955)", (_label, run, expected) => {
    const event = parseGoHashRun({ run_number: 1, run_date: "2026-11-19", ...run }, config, "x");
    expect(event?.hares).toBe(expected);
    expect(event?.title).toBe(run.run_name);
  });
});

describe("parseGoHashSpecialEvent (#3954)", () => {
  const config = { kennelTag: "penangh3", startTime: "17:30" };
  const special = {
    run_number: null, slug: "55th-anniversary-run", title: "55th Anniversary Run", starts_at: "2027-02-27",
    ends_at: null, display_time: null, venue_name: "Che Hoon Khor Moral Uplifting Society",
    venue_maps_url: "https://maps.app.goo.gl/1jKoE5N8JopbiAw4A",
  };
  const parse = (over = {}) => parseGoHashSpecialEvent({ ...special, ...over }, config, "https://www.example.org");

  it("reads an event without a run number or a time", () => {
    expect(parse()).toEqual({
      date: "2027-02-27",
      kennelTags: ["penangh3"],
      runNumber: undefined,
      title: "55th Anniversary Run",
      location: "Che Hoon Khor Moral Uplifting Society",
      locationUrl: "https://maps.app.goo.gl/1jKoE5N8JopbiAw4A",
      startTime: undefined,
      sourceUrl: "https://www.example.org/event/55th-anniversary-run",
    });
  });

  it("reads the time, the last day and a cleared venue", () => {
    expect(parse({ display_time: "17:00", ends_at: "2027-03-01", venue_name: null })).toMatchObject({
      startTime: "17:00", endDate: "2027-03-01", location: null,
    });
    expect(parse({ ends_at: "2027-02-27" })).not.toHaveProperty("endDate");
  });

  it.each([{ title: " " }, { starts_at: "TBA" }])("skips %o", (over) => {
    expect(parse(over)).toBeNull();
  });
});

describe("shared adapter — Harriets Penang (hhhpenang) contract", () => {
  it("parses the same live field shape for the second tenant", () => {
    const state = extractInitialState(HARRIETS_HTML);
    expect(state?.runs?.runs).toHaveLength(1);
    const event = parseGoHashRun(
      state!.runs!.runs![0],
      { kennelTag: "hhhpenang", startTime: "17:30" },
      "https://www.hashhouseharrietspenang.com/hareline/upcoming",
    );
    expect(event?.location).toBe("Waterfall Rd Big Car Park");
    expect(event?.hares).toBe("Pussycat");
    expect(event?.kennelTags[0]).toBe("hhhpenang");
  });
});

// 2026-11-12 live shape: Harriets' /hareline/upcoming renders client-side, so
// the SSR state holds only `detection`; the runs come from the site API.
const CSR_SHELL_HTML = `<html><body><div id="root"></div><script>
  window.__INITIAL_STATE__ = {"detection":{"surface":"kennel","hostname":"www.hashhouseharrietspenang.com","isCustomDomain":true}}</script>
</body></html>`;
const API_RUNS = {
  runs: [
    { run_number: 2771, run_date: "2026-11-19", run_name: "Deepavali Run", run_group_label: "Indians", hare: null, co_hares: [], location: "Yew Bee Estate Temple", location_url: "https://share.google/a0voaLFjvT2DiaUDO", location_links: [] },
    { run_number: 2772, run_date: "2026-11-26", run_name: null, hare: "Jangle Balls", co_hares: [], location: "Charlie Market", location_url: null, location_links: [] },
  ],
  meta: { direction: "upcoming", limit: null },
};

describe("GoHashAdapter.fetch", () => {
  const source = (url: string, kennelTag: string) =>
    ({ id: "s", url, config: { kennelTag, startTime: "17:30" }, scrapeDays: 3650 }) as never;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  beforeEach(() => mockSafeFetch.mockReset());

  const slugReply = () => json({ kennel: { slug: "hhhp" } });
  const specials = (...events: object[]) => json({ direction: "upcoming", events });

  it("reads SSR runs, and only the special events from the site API (Penang H3)", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(new Response(SAMPLE_HTML, { status: 200 }))
      .mockResolvedValueOnce(json({ kennel: { slug: "ph3" } }))
      .mockResolvedValueOnce(specials());
    const result = await new GoHashAdapter().fetch(source("https://www.penanghash3.org", "penangh3"));
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.runNumber)).toEqual([3176, 3177]);
    expect(result.diagnosticContext?.fetchMethod).toBe("gohash-initial-state");
    expect(mockSafeFetch.mock.calls.slice(1).map((c) => String(c[0]))).toEqual([
      "https://www.penanghash3.org/api/site/kennel",
      "https://www.penanghash3.org/api/site/kennels/ph3/events?direction=upcoming",
    ]);
  });

  it("adds a special event, and folds one that is also a run into that run", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(new Response(SAMPLE_HTML, { status: 200 }))
      .mockResolvedValueOnce(json({ kennel: { slug: "ph3" } }))
      .mockResolvedValueOnce(specials(
        { slug: "club-weekend", title: "Club Weekend", starts_at: "2026-06-20", venue_name: "Batu Maung Camping" },
        { slug: "crawl", title: "Pub Crawl", starts_at: "2026-06-22", run_number: 3177, venue_name: "Pickle Deli" },
      ));
    const { events } = await new GoHashAdapter().fetch(source("https://www.penanghash3.org", "penangh3"));
    expect(events.map((e) => [e.date, e.runNumber, e.title, e.location])).toEqual([
      ["2026-06-15", 3176, undefined, "Kali Corner"],
      ["2026-06-22", 3177, "Pub Crawl", "Bukit Jambul"],
      ["2026-06-20", undefined, "Club Weekend", "Batu Maung Camping"],
    ]);
  });

  it("keeps the runs but reports an error when the special events can't be read", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(new Response(SAMPLE_HTML, { status: 200 }))
      .mockResolvedValueOnce(slugReply())
      .mockResolvedValueOnce(json({ error: "nope" }, 500));
    const result = await new GoHashAdapter().fetch(source("https://www.penanghash3.org", "penangh3"));
    expect(result.events).toHaveLength(2);
    expect(result.errors).toEqual([expect.stringContaining("special events not read")]);
  });

  it("falls back to the site API when the page renders client-side (Harriets)", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(new Response(CSR_SHELL_HTML, { status: 200 }))
      .mockResolvedValueOnce(json({ kennel: { id: 7, slug: "hhhp", type: "kennel" } }))
      .mockResolvedValueOnce(json(API_RUNS))
      .mockResolvedValueOnce(specials());
    const result = await new GoHashAdapter().fetch(source("https://www.hashhouseharrietspenang.com", "hhhpenang"));
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext?.fetchMethod).toBe("gohash-site-api");
    expect(mockSafeFetch.mock.calls.map((c) => String(c[0]))).toEqual([
      "https://www.hashhouseharrietspenang.com/hareline/upcoming",
      "https://www.hashhouseharrietspenang.com/api/site/kennel",
      "https://www.hashhouseharrietspenang.com/api/site/kennels/hhhp/runs?direction=upcoming",
      "https://www.hashhouseharrietspenang.com/api/site/kennels/hhhp/events?direction=upcoming",
    ]);
    expect(result.events).toEqual([
      expect.objectContaining({ runNumber: 2771, title: "Deepavali Run", hares: "Indians", location: "Yew Bee Estate Temple", kennelTags: ["hhhpenang"] }),
      expect.objectContaining({ runNumber: 2772, hares: "Jangle Balls", startTime: "17:30" }),
    ]);
  });

  it("fails loud when the page has no runs and the site API breaks", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(new Response(CSR_SHELL_HTML, { status: 200 }))
      .mockResolvedValueOnce(json({ error: "nope" }, 500));
    const result = await new GoHashAdapter().fetch(source("https://www.hashhouseharrietspenang.com", "hhhpenang"));
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toContain("site API failed");
  });

  it("also falls back to the site API when the page has no state at all", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(new Response(`<html><body><div id="root"></div></body></html>`, { status: 200 }))
      .mockResolvedValueOnce(json({ kennel: { slug: "hhhp" } }))
      .mockResolvedValueOnce(json(API_RUNS))
      .mockResolvedValueOnce(specials());
    const result = await new GoHashAdapter().fetch(source("https://www.hashhouseharrietspenang.com", "hhhpenang"));
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(2);
  });

  it("keeps a real empty SSR hareline as zero events, without asking the API for runs", async () => {
    const empty = `<script>window.__INITIAL_STATE__ = {"runs":{"runs":[]}};</script>`;
    mockSafeFetch
      .mockResolvedValueOnce(new Response(empty, { status: 200 }))
      .mockResolvedValueOnce(slugReply())
      .mockResolvedValueOnce(specials());
    const result = await new GoHashAdapter().fetch(source("https://www.penanghash3.org", "penangh3"));
    expect(result.errors).toEqual([]);
    expect(result.events).toEqual([]);
    expect(mockSafeFetch.mock.calls.some((c) => String(c[0]).includes("/runs?"))).toBe(false);
  });
});
