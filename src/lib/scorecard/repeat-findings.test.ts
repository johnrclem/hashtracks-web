import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn() } }));

import { prisma } from "@/lib/db";
import type { OpsGithub } from "@/lib/ops-github";

import { leftDetailValues, repeatFindingMeasures } from "./repeat-findings";

const query = vi.mocked(prisma.$queryRaw);
const githubWith = (issues: Array<{ number: number; pull: unknown }>) =>
  ({ listIssues: vi.fn(async () => issues) }) as unknown as OpsGithub;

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
  beforeEach(() => query.mockReset());

  it("counts the kennels on the open profile list, ignoring pull requests with its label", async () => {
    query.mockResolvedValueOnce([{ field: "Hares", source: "S", n: BigInt(2) }] as never).mockResolvedValueOnce([{ n: BigInt(9) }] as never);
    const v = await repeatFindingMeasures(githubWith([{ number: 4200, pull: null }, { number: 4201, pull: {} }]));
    expect(v.r1_details_left_in_text.value).toBe(2);
    expect(v.r1_profile_list_kennels).toEqual({ value: 9, note: "#4200" });
    expect(query.mock.calls[1].slice(1)).toEqual([[4200]]);
  });

  it("is 0 with no list open", async () => {
    query.mockResolvedValue([] as never);
    expect((await repeatFindingMeasures(githubWith([]))).r1_profile_list_kennels).toEqual({ value: 0, note: "no list open" });
  });

  it("a failed count blanks its own row only", async () => {
    query.mockRejectedValueOnce(new Error("timeout"));
    const v = await repeatFindingMeasures(githubWith([]));
    expect(v.r1_details_left_in_text).toMatchObject({ value: null, note: "failed: timeout" });
    expect(v.r1_profile_list_kennels.value).toBe(0);
  });
});
