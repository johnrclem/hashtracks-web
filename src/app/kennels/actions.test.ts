import { describe, it, expect, vi, beforeEach } from "vitest";

const mockUser = { id: "user_1", clerkId: "clerk_1", email: "test@test.com" };

vi.mock("@/lib/auth", () => ({ getOrCreateUser: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    userKennel: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    kennel: { findUnique: vi.fn() },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/kennel-page-events", () => ({
  getKennelPageEventIndex: vi.fn(),
  getKennelPageTab: vi.fn(async () => ({ events: [{ id: "p3" }], total: 5, hasMore: true })),
}));

import { getOrCreateUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getKennelPageEventIndex, getKennelPageTab } from "@/lib/kennel-page-events";
import { loadKennelPageEvents, subscribeToKennel, unsubscribeFromKennel } from "./actions";

const mockAuth = vi.mocked(getOrCreateUser);
const mockUKFind = vi.mocked(prisma.userKennel.findUnique);
const mockUKCreate = vi.mocked(prisma.userKennel.create);
const mockUKDeleteMany = vi.mocked(prisma.userKennel.deleteMany);

const mockKennelFind = vi.mocked(prisma.kennel.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(mockUser as never);
  mockKennelFind.mockResolvedValue({ slug: "test-kennel" } as never);
});

describe("subscribeToKennel", () => {
  it("returns error when not authenticated", async () => {
    mockAuth.mockResolvedValueOnce(null);
    expect(await subscribeToKennel("k1")).toEqual({ error: "Not authenticated" });
  });

  it("creates UserKennel with MEMBER role", async () => {
    mockUKFind.mockResolvedValueOnce(null);
    mockUKCreate.mockResolvedValueOnce({} as never);
    const result = await subscribeToKennel("k1");
    expect(result).toEqual({ success: true });
    expect(mockUKCreate).toHaveBeenCalledWith({
      data: { userId: "user_1", kennelId: "k1", role: "MEMBER" },
    });
  });

  it("is idempotent when already subscribed", async () => {
    mockUKFind.mockResolvedValueOnce({ id: "uk_1" } as never);
    const result = await subscribeToKennel("k1");
    expect(result).toEqual({ success: true });
    expect(mockUKCreate).not.toHaveBeenCalled();
  });
});

describe("unsubscribeFromKennel", () => {
  it("returns error when not authenticated", async () => {
    mockAuth.mockResolvedValueOnce(null);
    expect(await unsubscribeFromKennel("k1")).toEqual({ error: "Not authenticated" });
  });

  it("deletes UserKennel", async () => {
    mockUKDeleteMany.mockResolvedValueOnce({} as never);
    const result = await unsubscribeFromKennel("k1");
    expect(result).toEqual({ success: true });
    expect(mockUKDeleteMany).toHaveBeenCalledWith({
      where: { userId: "user_1", kennelId: "k1" },
    });
  });
});

describe("loadKennelPageEvents", () => {
  const none = { events: [], total: 0, hasMore: false };
  const index = { upcoming: [], past: [] };
  const D = "2026-11-20T12:00:00.000Z";

  beforeEach(() => {
    mockKennelFind.mockResolvedValue({ isHidden: false } as never);
    vi.mocked(getKennelPageEventIndex).mockResolvedValue(index as never);
  });

  it("returns the tab's page after the client's last card", async () => {
    expect(await loadKennelPageEvents("k1", "past", "p2", D)).toEqual({ events: [{ id: "p3" }], total: 5, hasMore: true });
    expect(getKennelPageEventIndex).toHaveBeenCalledWith("k1");
    expect(getKennelPageTab).toHaveBeenCalledWith(index, "past", { id: "p2", date: new Date(D) });
  });

  it("gives nothing for a hidden or unknown kennel", async () => {
    mockKennelFind.mockResolvedValueOnce({ isHidden: true } as never);
    expect(await loadKennelPageEvents("k1", "past", "p2", D)).toEqual(none);
    mockKennelFind.mockResolvedValueOnce(null);
    expect(await loadKennelPageEvents("nope", "past", "p2", D)).toEqual(none);
    expect(getKennelPageTab).not.toHaveBeenCalled();
  });

  it("rejects a bad tab or cursor before touching the database", async () => {
    const bad = [["all", "p2", D], ["past", "", D], ["past", 3, D], ["past", "p2", "not a date"], ["past", "p2", undefined]] as const;
    for (const [tab, afterId, afterDate] of bad) {
      expect(await loadKennelPageEvents("k1", tab as "past", afterId as string, afterDate as string)).toEqual(none);
    }
    expect(mockKennelFind).not.toHaveBeenCalled();
  });
});
