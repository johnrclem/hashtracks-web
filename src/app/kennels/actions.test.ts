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
  KENNEL_PAGE_EVENTS_PAGE_SIZE: 2,
  getKennelPageEventIndex: vi.fn(),
  getKennelPageCards: vi.fn(async (ids: string[]) => ids.map((id) => ({ id }))),
}));

import { getOrCreateUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getKennelPageCards, getKennelPageEventIndex } from "@/lib/kennel-page-events";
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
  const ids = (...list: string[]) => list.map((id) => ({ id }));

  beforeEach(() => {
    mockKennelFind.mockResolvedValue({ isHidden: false } as never);
    vi.mocked(getKennelPageEventIndex).mockResolvedValue({
      upcoming: ids("u1"),
      past: ids("p1", "p2", "p3", "p4", "p5"),
    } as never);
  });

  it("returns the page after the offset, cards from the index's ids", async () => {
    expect(await loadKennelPageEvents("k1", "past", 2)).toEqual({ events: [{ id: "p3" }, { id: "p4" }], hasMore: true });
    expect(getKennelPageCards).toHaveBeenCalledWith(["p3", "p4"]);
    expect(await loadKennelPageEvents("k1", "past", 4)).toEqual({ events: [{ id: "p5" }], hasMore: false });
    expect(await loadKennelPageEvents("k1", "upcoming", 0)).toEqual({ events: [{ id: "u1" }], hasMore: false });
  });

  it("gives nothing for a hidden or unknown kennel", async () => {
    mockKennelFind.mockResolvedValueOnce({ isHidden: true } as never);
    expect(await loadKennelPageEvents("k1", "past", 0)).toEqual({ events: [], hasMore: false });
    mockKennelFind.mockResolvedValueOnce(null);
    expect(await loadKennelPageEvents("nope", "past", 0)).toEqual({ events: [], hasMore: false });
    expect(getKennelPageEventIndex).not.toHaveBeenCalled();
  });

  it("rejects a bad tab or offset before touching the database", async () => {
    for (const [tab, offset] of [["all", 0], ["past", -1], ["past", 1.5], ["past", Number.NaN]] as const) {
      expect(await loadKennelPageEvents("k1", tab as "past", offset)).toEqual({ events: [], hasMore: false });
    }
    expect(mockKennelFind).not.toHaveBeenCalled();
  });
});
