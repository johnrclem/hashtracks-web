vi.mock("@/lib/ops-github", () => ({ opsGithubFromEnv: vi.fn() }));
vi.mock("@/adapters/half-mind/client", async (original) => ({
  ...(await original<typeof import("@/adapters/half-mind/client")>()),
  fetchHalfMindNear: vi.fn(),
}));

import { fetchHalfMindNear, parseHalfMindResponse } from "@/adapters/half-mind/client";
import { opsGithubFromEnv } from "@/lib/ops-github";
import {
  checkHalfMindSchedules,
  fileHalfMindCheckIssue,
  findingKey,
  findListing,
  halfMindFacts,
  judgeKennel,
  planAreas,
  type CheckedKennel,
  type HalfMindCheckResult,
} from "./half-mind-schedule-check";

const NOW = new Date("2027-01-01T11:00:00Z");

/** Fredericksburg H3 as the finder API gave it on 31 Dec 2026: verified, with no date. */
const FUH3_ROW = {
  id: 468, name: "Fredericksburg H3", city: "Fredericksburg", state: "VA", country: "USA",
  lat: 38.303197, lng: -77.460517, status: "active", current_state: "Alive and Verified",
  schedules: ["Every Other Saturday 15:00 All Year"], website: "",
  facebook: "https://www.facebook.com/groups/fuh3va", last_verified: null,
};

function listing(over: Record<string, unknown> = {}) {
  return parseHalfMindResponse({ items: [{ ...FUH3_ROW, ...over }] }, NOW).listings[0];
}

function kennel(over: Partial<CheckedKennel> = {}): CheckedKennel {
  return {
    id: "k1", kennelCode: "fuh3", shortName: "FUH3", fullName: "Fredericksburg Urban Hash House Harriers",
    latitude: 38.3, longitude: -77.46, facebookUrl: "https://facebook.com/groups/FUH3va/", halfMindListingId: null,
    isHidden: false, scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
    scheduleRules: [], aliases: [],
    ...over,
  };
}

describe("halfMindFacts", () => {
  it.each([
    [["Every Other Saturday 15:00 All Year"], { days: ["Saturday"], frequencies: ["Biweekly"], times: ["15:00"] }],
    [["Bi-weekly Monday 19:00"], { days: ["Monday"], frequencies: ["Biweekly"], times: ["19:00"] }],
    [["1st Sunday 14:00 All Year"], { days: ["Sunday"], frequencies: ["Monthly"], times: ["14:00"] }],
    [["Every Wednesday 19:00 Summer", "Every Saturday 15:00 Winter"], { days: ["Wednesday", "Saturday"], frequencies: ["Weekly"], times: ["19:00", "15:00"] }],
    [["Variable Saturday"], { days: ["Saturday"], frequencies: [], times: [] }],
    [[], { days: [], frequencies: [], times: [] }],
  ])("reads %j", (entries, facts) => {
    expect(halfMindFacts(entries)).toEqual(facts);
  });
});

describe("findListing", () => {
  it("uses the linked listing, whatever else is near", () => {
    const linked = listing({ id: 9, name: "Something else", facebook: null, lat: 0, lng: 0 });
    expect(findListing(kennel({ halfMindListingId: "9" }), [listing(), linked])).toEqual({ listing: linked, by: "linked" });
    expect(findListing(kennel({ halfMindListingId: "10" }), [listing()])).toBeNull();
  });

  it("matches the same Facebook group, however the link is written", () => {
    expect(findListing(kennel(), [listing()])?.by).toBe("Facebook page");
  });

  it("matches a name without its hash words, close by only", () => {
    const k = kennel({ fullName: "Fredericksburg Hash House Harriers", facebookUrl: null });
    expect(findListing(k, [listing()])?.by).toBe("name");
    expect(findListing(k, [listing({ lat: 30.27, lng: -98.87 })])).toBeNull();
    expect(findListing(kennel({ facebookUrl: null }), [listing()])).toBeNull();
  });

  it("goes by name when several listings share one Facebook group", () => {
    const k = kennel({ fullName: "Fredericksburg H3" });
    const other = listing({ id: 500, name: "Fredericksburg Full Moon H3" });
    expect(findListing(k, [other, listing()])).toMatchObject({ listing: { id: "468" }, by: "name" });
  });
});

describe("judgeKennel", () => {
  it("is silent when both say the same, with the start within half an hour", () => {
    expect(judgeKennel(kennel({ scheduleTime: "2:30 PM" }), [listing()])).toBeNull();
  });

  it("reports Fredericksburg as it was: hidden, and projected on Sundays", () => {
    const finding = judgeKennel(kennel({ isHidden: true, scheduleDayOfWeek: "Sunday" }), [listing()]);
    expect(finding).toMatchObject({
      issue: "hidden here, weekday",
      ours: "Biweekly Sunday 15:00",
      theirs: "Every Other Saturday 15:00 All Year",
      matchedBy: "Facebook page",
    });
  });

  it("reads our rules as well as the profile", () => {
    const rules = [{ rrule: "CADENCE=BIWEEKLY;BYDAY=SA", startTime: "15:00" }];
    const bare = { scheduleDayOfWeek: null, scheduleTime: null, scheduleFrequency: null };
    expect(judgeKennel(kennel({ ...bare, scheduleRules: rules }), [listing()])).toBeNull();
    expect(judgeKennel(kennel(bare), [listing()])?.issue).toBe("weekday, frequency, start time");
  });

  it("reports a dead listing only while we project dates for the kennel", () => {
    const dead = listing({ status: "dead", current_state: "Dead" });
    const dated = [{ rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: null }];
    expect(judgeKennel(kennel({ scheduleRules: dated }), [dead])).toMatchObject({ issue: "dead on Half-Mind, runs projected here", theirs: "dead" });
    expect(judgeKennel(kennel(), [dead])).toBeNull();
    expect(judgeKennel(kennel({ scheduleRules: dated, isHidden: true }), [dead])).toBeNull();
  });

  it("says nothing for a listing Half-Mind isn't sure about", () => {
    expect(judgeKennel(kennel({ scheduleDayOfWeek: "Sunday" }), [listing({ status: "unknown", current_state: "Unknown" })])).toBeNull();
  });
});

describe("planAreas", () => {
  it("covers near kennels with one request", () => {
    const dc = { latitude: 38.9, longitude: -77.03 };
    const fredericksburg = { latitude: 38.3, longitude: -77.46 };
    const tampa = { latitude: 27.95, longitude: -82.46 };
    expect(planAreas([dc, fredericksburg, tampa])).toEqual([dc, tampa]);
  });
});

describe("checkHalfMindSchedules", () => {
  const prisma = {
    kennel: { findMany: vi.fn() },
    event: { groupBy: vi.fn() },
  };
  const ok = (rows: unknown[]) => parseHalfMindResponse({ items: rows }, NOW);

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.kennel.findMany.mockResolvedValue([
      kennel({ scheduleDayOfWeek: "Sunday" }),
      kennel({ id: "seen", kennelCode: "seen", scheduleDayOfWeek: "Sunday" }),
      kennel({ id: "posted", kennelCode: "posted", scheduleDayOfWeek: "Sunday" }),
      kennel({ id: "nopin", kennelCode: "nopin", latitude: null, facebookUrl: null, fullName: "Elsewhere H3" }),
    ]);
    prisma.event.groupBy
      .mockResolvedValueOnce([{ kennelId: "seen", _count: { _all: 2 } }, { kennelId: "k1", _count: { _all: 1 } }])
      .mockResolvedValueOnce([{ kennelId: "posted" }]);
  });

  it("checks only kennels whose runs we don't see", async () => {
    vi.mocked(fetchHalfMindNear).mockResolvedValue(ok([FUH3_ROW]));
    const result = await checkHalfMindSchedules(prisma as never, NOW);
    expect(result).toMatchObject({ kennels: 2, withoutPin: 1, areas: 1, matched: 1, errors: [] });
    expect(result.findings.map((f) => f.kennelCode)).toEqual(["fuh3"]);
  });

  it("notes a list Half-Mind cut short", async () => {
    vi.mocked(fetchHalfMindNear).mockResolvedValue({ ...ok([FUH3_ROW]), truncated: true });
    expect((await checkHalfMindSchedules(prisma as never, NOW)).errors).toEqual(["38.3, -77.5: Half-Mind cut the list short"]);
  });

  it("fails when Half-Mind answers nothing at all", async () => {
    vi.mocked(fetchHalfMindNear).mockResolvedValue({ listings: [], truncated: false, errors: ["HTTP 503"], rowErrors: [] });
    await expect(checkHalfMindSchedules(prisma as never, NOW)).rejects.toThrow("HTTP 503");
  });
});

describe("fileHalfMindCheckIssue", () => {
  const github = { listIssues: vi.fn(), createIssue: vi.fn() };
  const finding = judgeKennel(kennel({ scheduleDayOfWeek: "Sunday" }), [listing()])!;
  const result = (over: Partial<HalfMindCheckResult> = {}): HalfMindCheckResult => ({
    kennels: 118, withoutPin: 1, areas: 55, matched: 48, errors: [], findings: [finding], ...over,
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(opsGithubFromEnv).mockReturnValue(github as never);
    github.listIssues.mockResolvedValue([]);
    github.createIssue.mockResolvedValue(1);
  });

  it("files one issue in the defect lane", async () => {
    expect(await fileHalfMindCheckIssue(result())).toEqual({ filed: true, reason: "issue created" });
    const issue = github.createIssue.mock.calls[0][0];
    expect(issue.labels).toEqual(["half-mind-check", "lane:defect"]);
    expect(issue.body).toContain("| FUH3 (`fuh3`) | weekday | Biweekly Sunday 15:00 | [Every Other Saturday 15:00 All Year](https://half-mind.com/regionalwebsite/p_list1.php?ID=468) | Facebook page |");
  });

  it("drops lines a closed issue already listed, until either side changes", async () => {
    await fileHalfMindCheckIssue(result());
    const body = github.createIssue.mock.calls[0][0].body as string;
    github.listIssues.mockResolvedValue([{ closedAt: NOW, body }]);
    expect(await fileHalfMindCheckIssue(result())).toEqual({ filed: false, reason: "nothing new since the last closed issue" });
    const changed = { ...finding, theirs: "Every Saturday 15:00 All Year" };
    expect(findingKey(changed)).not.toBe(findingKey(finding));
    expect((await fileHalfMindCheckIssue(result({ findings: [changed] }))).filed).toBe(true);
  });

  it("files nothing while one is open, with nothing to say, or when GitHub fails", async () => {
    github.listIssues.mockResolvedValue([{ closedAt: null, body: "" }]);
    expect((await fileHalfMindCheckIssue(result())).filed).toBe(false);
    expect(await fileHalfMindCheckIssue(result({ findings: [] }))).toEqual({ filed: false, reason: "no differences" });
    github.listIssues.mockRejectedValue(new Error("HTTP 502"));
    expect((await fileHalfMindCheckIssue(result())).filed).toBe(false);
    expect(github.createIssue).not.toHaveBeenCalled();
  });

  it("keeps outside text from breaking the table or pinging anyone", async () => {
    await fileHalfMindCheckIssue(result({ findings: [{ ...finding, theirs: "Every | `Saturday`\n@someone <b>" }] }));
    const row = (github.createIssue.mock.calls[0][0].body as string).split("\n").find((l) => l.includes("fuh3"))!;
    expect(row).not.toMatch(/@|<b>/);
    expect(row.split("|")).toHaveLength(7);
  });
});
