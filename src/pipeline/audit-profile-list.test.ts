import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { kennel: { findUnique: vi.fn(async () => ({ website: null })) } } }));
const { listIssues, getIssue } = vi.hoisted(() => ({ listIssues: vi.fn(), getIssue: vi.fn() }));
vi.mock("@/lib/ops-github", () => ({ opsGithubFromEnv: vi.fn(() => ({ listIssues, getIssue })) }));

import { opsGithubFromEnv } from "@/lib/ops-github";

import { createProfileList } from "./audit-profile-list";

const finding = (kennelCode: string, bodyMarkdown = "- **Founded year:** 1989 (https://example.org/about)") => ({
  stream: "CHROME_KENNEL" as const, kennelCode, ruleSlug: "profile-bundle",
  title: `${kennelCode} — Profile bundle: founded year`, bodyMarkdown, labels: [],
});

const actions = { createIssue: vi.fn(), postComment: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  listIssues.mockResolvedValue([]);
  getIssue.mockResolvedValue({ closedAt: null, labels: ["profile-list"] });
  actions.createIssue.mockResolvedValue({ number: 4200, htmlUrl: "https://github.com/x/y/issues/4200" });
  actions.postComment.mockResolvedValue(true);
});

describe("createProfileList", () => {
  it("opens one list for the run and adds a comment per kennel", async () => {
    const list = createProfileList(actions);
    expect(await list.add(finding("aa"))).toMatchObject({ action: "created", issueNumber: 4200 });
    expect(await list.add(finding("bb"))).toMatchObject({ action: "created", issueNumber: 4200 });

    expect(actions.createIssue).toHaveBeenCalledTimes(1);
    // One list, worked by a session: the fixer skips it.
    expect(actions.createIssue.mock.calls[0][0].labels).toEqual(["lane:defect", "profile-list", "audit-fixer:skip"]);
    expect(actions.postComment.mock.calls.map(([n]) => n)).toEqual([4200, 4200]);
    expect(actions.postComment.mock.calls[0][1]).toBe("### aa — Profile bundle: founded year (`aa`)\n\n- **Founded year:** 1989 (https://example.org/about)");
    // Read by number: a new issue may not be in GitHub's listing yet.
    expect(listIssues).toHaveBeenCalledTimes(1);
    expect(getIssue.mock.calls).toEqual([[4200]]);
  });

  it.each([
    ["took the label off", { closedAt: null, labels: ["lane:defect"] }],
    ["closed it", { closedAt: new Date("2027-01-05T00:00:00Z"), labels: ["profile-list"] }],
  ])("starts a new list when a session %s during the run", async (_, taken) => {
    const list = createProfileList(actions);
    await list.add(finding("aa"));
    getIssue.mockResolvedValueOnce(taken);
    // The listing still shows the list that was taken.
    listIssues.mockResolvedValueOnce([{ number: 4200, pull: null }]);
    actions.createIssue.mockResolvedValueOnce({ number: 4201, htmlUrl: "https://github.com/x/y/issues/4201" });
    expect(await list.add(finding("bb"))).toMatchObject({ action: "created", issueNumber: 4201 });
    expect(await list.add(finding("cc"))).toMatchObject({ issueNumber: 4201 });
    expect(actions.postComment.mock.calls.map(([n]) => n)).toEqual([4200, 4201, 4201]);
  });

  it("files nothing when GitHub can't say whether the run's list is still open", async () => {
    const list = createProfileList(actions);
    await list.add(finding("aa"));
    getIssue.mockRejectedValueOnce(new Error("502"));
    expect(await list.add(finding("bb"))).toEqual({ action: "error", reason: "github-list-failed" });
    expect(await list.add(finding("bb"))).toMatchObject({ issueNumber: 4200 });
    expect(actions.postComment).toHaveBeenCalledTimes(2);
  });

  it("adds to the list that is already open", async () => {
    listIssues.mockResolvedValue([{ number: 4100, pull: {} }, { number: 4099, pull: null }]);
    expect(await createProfileList(actions).add(finding("aa"))).toMatchObject({ action: "created", issueNumber: 4099 });
    expect(actions.createIssue).not.toHaveBeenCalled();
  });

  it("removes personal contact details before posting", async () => {
    await createProfileList(actions).add(finding("aa", "- **Contact:** jane.doe@gmail.com"));
    expect(actions.postComment.mock.calls[0][1]).not.toContain("jane.doe");
  });

  it("files nothing when GitHub can't say whether a list is open", async () => {
    listIssues.mockRejectedValue(new Error("502"));
    expect(await createProfileList(actions).add(finding("aa"))).toEqual({ action: "error", reason: "github-list-failed" });
    vi.mocked(opsGithubFromEnv).mockReturnValueOnce(null);
    expect(await createProfileList(actions).add(finding("aa"))).toEqual({ action: "error", reason: "github-list-failed" });
    expect(actions.createIssue).not.toHaveBeenCalled();
  });

  it("reports a failed create or comment, and reuses the list it opened on the retry", async () => {
    const list = createProfileList(actions);
    actions.createIssue.mockResolvedValueOnce(null);
    expect(await list.add(finding("aa"))).toEqual({ action: "error", reason: "create-failed" });
    actions.postComment.mockResolvedValueOnce(false);
    expect(await list.add(finding("aa"))).toEqual({ action: "error", reason: "comment-failed-github" });
    expect(await list.add(finding("aa"))).toMatchObject({ issueNumber: 4200 });
    expect(actions.createIssue).toHaveBeenCalledTimes(2);
  });
});
