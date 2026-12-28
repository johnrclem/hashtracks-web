import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  kennel: { findUnique: vi.fn(async () => ({ website: null })) },
  event: { count: vi.fn() },
  rawEvent: { findMany: vi.fn() },
  sourceKennel: { findMany: vi.fn() },
  auditFindingDraft: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
const { listIssues, getIssue } = vi.hoisted(() => ({ listIssues: vi.fn(), getIssue: vi.fn() }));
vi.mock("@/lib/ops-github", () => ({ opsGithubFromEnv: vi.fn(() => ({ listIssues, getIssue })) }));

import { createPatternLists, isPatternFilingOn, patternRouteFor, readFindingContext } from "./audit-pattern-list";

const ROUTE = { key: "GOOGLE_CALENDAR/hares-not-read", title: "Pattern: Google Calendar: hares: not read" };
const finding = (kennelCode: string) => ({
  stream: "CHROME_KENNEL" as const, kennelCode, ruleSlug: "hares-not-read",
  title: `${kennelCode} — hares left in the description`, bodyMarkdown: "Run #12 says 'Hares: Alice'.", labels: [],
});
const types = (...list: string[]) => list.map((type) => ({ source: { type } }));
const actions = { createIssue: vi.fn(), postComment: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  listIssues.mockResolvedValue([]);
  getIssue.mockResolvedValue({ closedAt: null, labels: ["pattern-list"] });
  db.auditFindingDraft.findFirst.mockResolvedValue(null);
  db.event.count.mockResolvedValue(0);
  db.rawEvent.findMany.mockResolvedValue([]);
  db.sourceKennel.findMany.mockResolvedValue([]);
  actions.createIssue.mockResolvedValue({ number: 5000, htmlUrl: "https://github.com/x/y/issues/5000" });
  actions.postComment.mockResolvedValue(true);
});

describe("isPatternFilingOn", () => {
  it.each([["on", true], ["shadow", false], ["", false], [undefined, false]])("AUDIT_PATTERN_FILING=%s → %s", (value, expected) => {
    vi.stubEnv("AUDIT_PATTERN_FILING", value as string);
    expect(isPatternFilingOn()).toBe(expected);
    vi.unstubAllEnvs();
  });
});

describe("readFindingContext", () => {
  const NOW = new Date("2027-01-10T23:30:00Z");

  it("reads the source type from the runs", async () => {
    db.rawEvent.findMany.mockResolvedValue(types("GOOGLE_CALENDAR", "GOOGLE_CALENDAR"));
    expect(await readFindingContext("aa", ["e1", "e2"], true, NOW)).toEqual({ sourceType: "GOOGLE_CALENDAR", upcoming: false });
    expect(db.sourceKennel.findMany).not.toHaveBeenCalled();
  });

  it("counts a run dated today as still to come, and then doesn't look up the source type", async () => {
    db.event.count.mockResolvedValue(1);
    expect(await readFindingContext("aa", ["e1", "e2"], true, NOW)).toEqual({ sourceType: null, upcoming: true });
    expect(db.event.count.mock.calls[0][0].where).toEqual({ id: { in: ["e1", "e2"] }, date: { gte: new Date("2027-01-10T00:00:00Z") } });
    expect(db.rawEvent.findMany).not.toHaveBeenCalled();
  });

  it("skips the source type for a finding that can't be grouped", async () => {
    expect(await readFindingContext("aa", ["e1"], false, NOW)).toEqual({ sourceType: null, upcoming: false });
    expect(db.rawEvent.findMany).not.toHaveBeenCalled();
    expect(db.sourceKennel.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the kennel's enabled sources when the runs came from two source types", async () => {
    db.rawEvent.findMany.mockResolvedValue(types("GOOGLE_CALENDAR", "HTML_SCRAPER"));
    db.sourceKennel.findMany.mockResolvedValue(types("MEETUP"));
    expect(await readFindingContext("aa", ["e1"], true, NOW)).toEqual({ sourceType: "MEETUP", upcoming: false });
  });

  it("gives no source type for a kennel read from two kinds of source", async () => {
    db.sourceKennel.findMany.mockResolvedValue(types("MEETUP", "STATIC_SCHEDULE"));
    expect((await readFindingContext("aa", ["e1"], true, NOW)).sourceType).toBeNull();
  });

  it("gives no source type for a finding that lists no runs, so it is never grouped", async () => {
    db.sourceKennel.findMany.mockResolvedValue(types("MEETUP"));
    expect(await readFindingContext("aa", [], true, NOW)).toEqual({ sourceType: null, upcoming: false });
    expect(db.event.count).not.toHaveBeenCalled();
  });
});

describe("patternRouteFor", () => {
  const context = { sourceType: "HTML_SCRAPER" as const, upcoming: false };
  it("names the issue by source type and fault", () => {
    expect(patternRouteFor({ ruleSlug: "venue-junk", requestedLabels: [] }, context)).toEqual({
      key: "HTML_SCRAPER/venue-junk", title: "Pattern: Websites: venue: junk",
    });
  });
  it.each([
    ["a run still to come", { ruleSlug: "venue-junk", requestedLabels: [] }, { ...context, upcoming: true }],
    ["no single source type", { ruleSlug: "venue-junk", requestedLabels: [] }, { sourceType: null, upcoming: false }],
    ["a source type with no name", { ruleSlug: "venue-junk", requestedLabels: [] }, { sourceType: "MANUAL" as const, upcoming: false }],
    ["a requested lane", { ruleSlug: "venue-junk", requestedLabels: ["lane:decision"] }, context],
    ["a kennel's own fault", { ruleSlug: "profile-wrong", requestedLabels: [] }, context],
    ["a missing run, which has no event to date", { ruleSlug: "run-missing", requestedLabels: [] }, context],
  ])("gives none for %s", (_, f, c) => {
    expect(patternRouteFor(f, c)).toBeNull();
  });
});

describe("createPatternLists", () => {
  it("opens one issue per pattern and adds a comment per kennel", async () => {
    const lists = createPatternLists(actions);
    expect(await lists.add(ROUTE, finding("aa"), "h-aa")).toMatchObject({ action: "created", issueNumber: 5000 });
    expect(await lists.add(ROUTE, finding("bb"), "h-bb")).toMatchObject({ action: "created", issueNumber: 5000 });

    expect(actions.createIssue).toHaveBeenCalledTimes(1);
    const created = actions.createIssue.mock.calls[0][0];
    expect(created.title).toBe(ROUTE.title);
    expect(created.labels).toEqual(["lane:defect", "pattern-list", "audit-fixer:skip"]);
    expect(created.body).toContain("<!-- audit-pattern: GOOGLE_CALENDAR/hares-not-read -->");
    expect(actions.postComment.mock.calls.map(([n]) => n)).toEqual([5000, 5000]);
    expect(actions.postComment.mock.calls[1][1]).toBe("### bb — hares left in the description (`bb`)\n\nRun #12 says 'Hares: Alice'.");
    expect(listIssues).toHaveBeenCalledTimes(1);
  });

  it("finds an open issue by the key in its body, whatever its title, and takes the oldest", async () => {
    listIssues.mockResolvedValue([
      { number: 5200, pull: null, body: "x <!-- audit-pattern: GOOGLE_CALENDAR/hares-not-read -->" },
      { number: 5100, pull: null, body: "renamed <!-- audit-pattern: GOOGLE_CALENDAR/hares-not-read -->" },
      { number: 5150, pull: null, body: "<!-- audit-pattern: HTML_SCRAPER/hares-not-read -->" },
    ]);
    expect(await createPatternLists(actions).add(ROUTE, finding("aa"), "h-aa")).toMatchObject({ action: "created", issueNumber: 5100 });
    expect(actions.createIssue).not.toHaveBeenCalled();
  });

  it("doesn't post the same finding on the issue twice", async () => {
    listIssues.mockResolvedValue([{ number: 5100, pull: null, body: "<!-- audit-pattern: GOOGLE_CALENDAR/hares-not-read -->" }]);
    db.auditFindingDraft.findFirst.mockResolvedValue({ id: "d0" });
    expect(await createPatternLists(actions).add(ROUTE, finding("aa"), "h-aa")).toMatchObject({ action: "recurred", issueNumber: 5100, tier: "pattern" });
    expect(actions.postComment).not.toHaveBeenCalled();
    expect(db.auditFindingDraft.findFirst.mock.calls[0][0].where).toMatchObject({ contentHash: "h-aa", issueNumber: 5100 });
  });

  it.each([
    ["took the label off", { closedAt: null, labels: ["lane:defect"] }],
    ["closed it", { closedAt: new Date("2027-01-05T00:00:00Z"), labels: ["pattern-list"] }],
  ])("opens a new issue when a session %s", async (_, taken) => {
    listIssues.mockResolvedValue([{ number: 5100, pull: null, body: "<!-- audit-pattern: GOOGLE_CALENDAR/hares-not-read -->" }]);
    getIssue.mockResolvedValueOnce(taken);
    const lists = createPatternLists(actions);
    expect(await lists.add(ROUTE, finding("aa"), "h-aa")).toMatchObject({ action: "created", issueNumber: 5000 });
    expect(await lists.add(ROUTE, finding("bb"), "h-bb")).toMatchObject({ issueNumber: 5000 });
  });

  it("files nothing when GitHub can't answer", async () => {
    listIssues.mockRejectedValue(new Error("502"));
    expect(await createPatternLists(actions).add(ROUTE, finding("aa"), "h-aa")).toEqual({ action: "error", reason: "github-list-failed" });
    expect(actions.createIssue).not.toHaveBeenCalled();
  });

  it("reports a comment GitHub refused", async () => {
    actions.postComment.mockResolvedValue(false);
    expect(await createPatternLists(actions).add(ROUTE, finding("aa"), "h-aa")).toEqual({ action: "error", reason: "comment-failed-github" });
  });
});
