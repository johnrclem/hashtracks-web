import { DISPLAY_EVENT_WHERE } from "@/lib/event-filters";
import { findJointPairs, refreshJointRuns } from "./joint-runs";
import type { JointRunCandidate } from "./joint-run-rule";

const DAY_1 = new Date("2027-01-01T12:00:00Z");
const DAY_2 = new Date("2027-01-02T12:00:00Z");

function event(id: string, date: Date, fields: Partial<JointRunCandidate> = {}): JointRunCandidate {
  return {
    id, kennelId: `k_${id}`, date, runNumber: null, title: null, description: null, haresText: "Kicky", startTime: "13:00",
    sourceUrl: `https://example.org/${id}`, latitude: 42.5, longitude: -76.2,
    kennel: { shortName: `${id} H3`, fullName: `${id} Hash`, kennelCode: id, region: "Ithaca, NY", latitude: null, longitude: null },
    eventKennels: [], ...fields,
  };
}

type Row = { eventId: string; jointEventId: string; dismissedAt: Date | null };
const link = (eventId: string, jointEventId: string, dismissedAt: Date | null = null): Row => ({ eventId, jointEventId, dismissedAt });

function fakeDb(events: JointRunCandidate[], stored: Row[] = []) {
  const db = {
    event: { findMany: vi.fn().mockResolvedValue(events) },
    jointRun: {
      findMany: vi.fn().mockResolvedValue(stored),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
      deleteMany: vi.fn(async ({ where }: { where: { OR: unknown[] } }) => ({ count: where.OR.length })),
    },
  };
  return { db: db as never, ...db };
}

describe("findJointPairs", () => {
  it("compares every run of a day, and no two days", async () => {
    const { db } = fakeDb([event("a", DAY_1), event("b", DAY_1), event("c", DAY_1), event("d", DAY_2)]);
    const pairs = await findJointPairs(db, {});
    expect(pairs.map((p) => p.a.id + p.b.id)).toEqual(["ab", "ac", "bc"]);
  });
});

describe("refreshJointRuns", () => {
  it("reads posted runs with a card of their own, from a week ago onward", async () => {
    const { db, event: events } = fakeDb([]);
    await refreshJointRuns(db, new Date("2027-01-08T00:00:00Z"));
    expect(events.findMany.mock.calls[0][0].where).toEqual({
      ...DISPLAY_EVENT_WHERE, isScheduleOnly: false, isSeriesParent: false, date: { gte: new Date("2027-01-01T00:00:00Z") },
    });
  });

  it("removes nothing when adding fails", async () => {
    const { db, jointRun } = fakeDb([event("a", DAY_1), event("b", DAY_1)], [link("c", "d")]);
    jointRun.createMany.mockRejectedValue(new Error("foreign key"));
    await expect(refreshJointRuns(db)).rejects.toThrow("foreign key");
    expect(jointRun.deleteMany).not.toHaveBeenCalled();
  });

  it("adds a new pair in both directions", async () => {
    const { db, jointRun } = fakeDb([event("a", DAY_1), event("b", DAY_1)]);
    await expect(refreshJointRuns(db)).resolves.toEqual({ added: 2, removed: 0 });
    expect(jointRun.createMany).toHaveBeenCalledWith({
      data: [{ eventId: "a", jointEventId: "b" }, { eventId: "b", jointEventId: "a" }], skipDuplicates: true,
    });
  });

  it("doesn't store a pair that is only possible", async () => {
    const { db, jointRun } = fakeDb([event("a", DAY_1), event("b", DAY_1, { haresText: null })]);
    await expect(refreshJointRuns(db)).resolves.toEqual({ added: 0, removed: 0 });
    expect(jointRun.createMany).not.toHaveBeenCalled();
  });

  it("writes nothing when nothing changed", async () => {
    const { db, jointRun } = fakeDb([event("a", DAY_1), event("b", DAY_1)], [link("a", "b"), link("b", "a")]);
    await expect(refreshJointRuns(db)).resolves.toEqual({ added: 0, removed: 0 });
    expect(jointRun.createMany).not.toHaveBeenCalled();
    expect(jointRun.deleteMany).not.toHaveBeenCalled();
  });

  it("removes a pair that no longer matches", async () => {
    const { db, jointRun } = fakeDb([event("a", DAY_1)], [link("a", "b"), link("b", "a")]);
    await expect(refreshJointRuns(db)).resolves.toEqual({ added: 0, removed: 2 });
    expect(jointRun.deleteMany.mock.calls[0][0].where).toMatchObject({ dismissedAt: null });
  });

  it.each([
    ["still matches", [event("a", DAY_1), event("b", DAY_1)]],
    ["no longer matches", [event("a", DAY_1)]],
  ])("leaves a dismissed pair alone when it %s", async (_name, events) => {
    const { db, jointRun } = fakeDb(events, [link("a", "b", DAY_1), link("b", "a", DAY_1)]);
    await expect(refreshJointRuns(db)).resolves.toEqual({ added: 0, removed: 0 });
    expect(jointRun.createMany).not.toHaveBeenCalled();
    expect(jointRun.deleteMany).not.toHaveBeenCalled();
  });
});
