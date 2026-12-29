import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn() } }));

import { prisma } from "@/lib/db";
import type { OpsGithub } from "@/lib/ops-github";
import { patternMarker } from "@/pipeline/audit-pattern-list";

import { leftDetailValues, repeatFindingMeasures } from "./repeat-findings";

const query = vi.mocked(prisma.$queryRaw);
const NOW = new Date("2027-01-11T08:30:00Z");
type Listed = { number: number; pull: unknown; body?: string };
/** Issues by the label they are listed under. */
const githubWith = (byLabel: Record<string, Listed[]>) =>
  ({ listIssues: vi.fn(async (q: { labels: string }) => byLabel[q.labels] ?? []) }) as unknown as OpsGithub;

describe("leftDetailValues", () => {
  it("totals by field and by source, largest first", () => {
    const v = leftDetailValues([
      { field: "On-after", source: "Houston Hash Calendar", n: 57 },
      { field: "Hash Cash", source: "Atlanta Hash Board", n: 5 },
      { field: "On-after", source: "Atlanta Hash Board", n: 3 },
    ]);
    expect(v.r1_details_left_in_text).toEqual({
      value: 65,
      display: "65 (On-after 60, Hash Cash 5)",
      note: "Houston Hash Calendar 57, Atlanta Hash Board 8",
    });
  });

  it("names the 15 largest sources and says how many more there are", () => {
    const rows = Array.from({ length: 17 }, (_, i) => ({ field: "Hares", source: `Source ${String(i).padStart(2, "0")}`, n: 20 - i }));
    const note = leftDetailValues(rows).r1_details_left_in_text.note;
    expect(note).toContain("Source 14 6, and 2 more sources");
    expect(note).not.toContain("Source 15");
  });

  it("is 0 when nothing is left in the text", () => {
    expect(leftDetailValues([])).toEqual({ r1_details_left_in_text: { value: 0 } });
  });
});

describe("repeatFindingMeasures", () => {
  beforeEach(() => {
    query.mockReset();
  });

  it("counts the kennels on the open profile list, ignoring pull requests with its label", async () => {
    query.mockResolvedValueOnce([{ field: "Hares", source: "S", n: BigInt(2) }] as never).mockResolvedValueOnce([{ n: BigInt(9) }] as never);
    const v = await repeatFindingMeasures(githubWith({ "profile-list": [{ number: 4200, pull: null }, { number: 4201, pull: {} }] }), NOW);
    expect(v.r1_details_left_in_text.value).toBe(2);
    expect(v.r1_profile_list_kennels).toEqual({ value: 9, note: "#4200" });
    expect(query.mock.calls[1].slice(1)).toEqual([[4200]]);
  });

  it("is 0 with no list open", async () => {
    query.mockResolvedValue([] as never);
    expect((await repeatFindingMeasures(githubWith({}), NOW)).r1_profile_list_kennels).toEqual({ value: 0, note: "no list open" });
  });

  it("a failed count blanks its own row only", async () => {
    query.mockRejectedValueOnce(new Error("timeout"));
    const v = await repeatFindingMeasures(githubWith({}), NOW);
    expect(v.r1_details_left_in_text).toMatchObject({ value: null, note: "failed: timeout" });
    expect(v.r1_profile_list_kennels.value).toBe(0);
  });

  /** Answers the details query with nothing and the pattern query with `n` kennels. */
  const answerPatterns = (n: number) =>
    query.mockImplementation((async (strings: TemplateStringsArray) => (strings.join("").includes("FILED") ? [{ n: BigInt(n) }] : [])) as never);
  const patternQuery = () => query.mock.calls.find(([strings]) => (strings as TemplateStringsArray).join("").includes("FILED"));

  it("counts open pattern issues, and the week's kennels on taken ones too", async () => {
    vi.stubEnv("AUDIT_PATTERN_FILING", "on");
    answerPatterns(5);
    const body = `One fault\n${patternMarker("ICAL_FEED/hares-not-read")}`;
    const v = await repeatFindingMeasures(
      githubWith({
        "pattern-list": [{ number: 4300, pull: null }, { number: 4302, pull: {} }],
        // #4301 was taken this week: no label any more, but its marker stays.
        "lane:defect": [{ number: 4300, pull: null, body }, { number: 4301, pull: null, body }, { number: 4305, pull: null, body: "one kennel" }],
      }),
      NOW,
    );
    vi.unstubAllEnvs();
    expect(v.r1_pattern_issues_open).toEqual({ value: 1 });
    expect(v.r1_pattern_kennels_week).toEqual({ value: 5 });
    expect(patternQuery()?.slice(1)).toEqual([[4300, 4301], new Date("2027-01-04T08:30:00Z")]);
  });

  it("is 0, without a query, when no pattern issue was touched, and says grouping is off", async () => {
    answerPatterns(5);
    const v = await repeatFindingMeasures(githubWith({}), NOW);
    expect(v).toMatchObject({ r1_pattern_issues_open: { value: 0 }, r1_pattern_kennels_week: { value: 0 } });
    expect(v.r1_pattern_issues_open.note).toMatch(/^grouping is off/);
    expect(patternQuery()).toBeUndefined();
  });
});
