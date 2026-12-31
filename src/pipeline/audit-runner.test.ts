import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findMany: vi.fn() },
    auditSuppression: { findMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/db";
import { AUDIT_EVENT_SELECT, runAudit, toAuditRow } from "./audit-runner";

interface StoredRaw {
  scrapedAt: string;
  rawData: { description?: string };
  source: { type: string; scrapeDays: number; enabled: boolean };
}

const SCHEDULE_TEXT = "Weekly run, details on the kennel's website and Facebook page.";
const SHEET_TEXT = "Bring a torch, the trail ends in the country park.";

const schedule = (scrapedAt: string, enabled: boolean): StoredRaw => ({
  scrapedAt,
  rawData: { description: SCHEDULE_TEXT },
  source: { type: "STATIC_SCHEDULE", scrapeDays: 90, enabled },
});

const sheet = (scrapedAt: string, description?: string, enabled = true): StoredRaw => ({
  scrapedAt,
  rawData: { description },
  source: { type: "GOOGLE_SHEETS", scrapeDays: 365, enabled },
});

/** The one RawEvent the database returns for an event under the select's own ordering and `take`. */
function readRawEvents(stored: StoredRaw[]) {
  const { orderBy, take } = AUDIT_EVENT_SELECT.rawEvents;
  const compare = (a: StoredRaw, b: StoredRaw, order: (typeof orderBy)[number]) => {
    const [ascending, direction] =
      order.source
        ? [Number(a.source.enabled) - Number(b.source.enabled), order.source.enabled]
        : [Date.parse(a.scrapedAt) - Date.parse(b.scrapedAt), order.scrapedAt];
    return (direction as string) === "desc" ? -ascending : ascending;
  };
  const sorted = [...stored].sort((a, b) => {
    for (const order of orderBy) {
      const diff = compare(a, b, order);
      if (diff !== 0) return diff;
    }
    return 0;
  });
  return sorted.slice(0, take);
}

const storedEvent = (stored: StoredRaw[]) =>
  ({
    id: "evt-1",
    title: "Kowloon H3 Trail #2400",
    haresText: null,
    description: null,
    locationName: null,
    locationCity: null,
    startTime: "18:30",
    runNumber: 2400,
    date: new Date("2027-01-04T12:00:00Z"),
    sourceUrl: null,
    kennel: { shortName: "Kowloon H3", kennelCode: "kowloon-h3" },
    rawEvents: readRawEvents(stored),
  }) as unknown as Parameters<typeof toAuditRow>[0];

describe("the RawEvent the audit compares an event with", () => {
  it("is the newest one when its source is enabled", () => {
    const row = toAuditRow(storedEvent([sheet("2026-12-01", "An older version of the text."), sheet("2026-12-20", SHEET_TEXT)]));
    expect(row).toMatchObject({ sourceType: "GOOGLE_SHEETS", scrapeDays: 365, rawDescription: SHEET_TEXT });
  });

  it("is an enabled source's older one when the newest is from a disabled source", () => {
    const row = toAuditRow(storedEvent([schedule("2026-12-20", false), sheet("2026-12-01")]));
    expect(row).toMatchObject({ sourceType: "GOOGLE_SHEETS", scrapeDays: 365, rawDescription: null });
  });

  it("only names the source, without its text, when every source is disabled", () => {
    const row = toAuditRow(storedEvent([schedule("2026-12-20", false), sheet("2026-12-01", SHEET_TEXT, false)]));
    expect(row).toMatchObject({ sourceType: "STATIC_SCHEDULE", scrapeDays: 90, rawDescription: null });
  });

  it("is unknown for an event without RawEvents", () => {
    expect(toAuditRow(storedEvent([]))).toMatchObject({ sourceType: "UNKNOWN", scrapeDays: 90, rawDescription: null });
  });
});

describe("runAudit: description-dropped", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.auditSuppression.findMany).mockResolvedValue([]);
  });

  it.each([
    ["files text an enabled source still has although a disabled source's row is newer", [schedule("2026-12-20", false), sheet("2026-12-01", SHEET_TEXT)], ["GOOGLE_SHEETS"]],
    ["ignores text only a retired source had (#4303)", [schedule("2026-12-20", false), sheet("2026-12-01")], []],
  ])("%s", async (_name, stored, adapterTypes) => {
    vi.mocked(prisma.event.findMany).mockResolvedValue([storedEvent(stored)] as never);

    const { findings } = await runAudit();

    expect(prisma.event.findMany).toHaveBeenCalledWith(expect.objectContaining({ select: AUDIT_EVENT_SELECT }));
    expect(findings.map((f) => [f.rule, f.adapterType])).toEqual(adapterTypes.map((type) => ["description-dropped", type]));
  });
});
