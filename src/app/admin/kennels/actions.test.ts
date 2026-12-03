import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAdmin = { id: "admin_1", clerkId: "clerk_admin", email: "admin@test.com" };

vi.mock("@/lib/archive-source", () => ({
  ARCHIVE_SOURCE_LOCKED: "archive source",
  ARCHIVE_KENNEL_LOCKED: "archive kennel",
  isArchiveSource: vi.fn().mockResolvedValue(false),
  kennelHasArchiveSource: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/lib/auth", () => ({ getAdminUser: vi.fn(), getRosterGroupId: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    kennel: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    region: { findUnique: vi.fn() },
    kennelAlias: { deleteMany: vi.fn() },
    sourceKennel: { deleteMany: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    event: { findMany: vi.fn() },
    kennelAttendance: { count: vi.fn() },
    eventKennel: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    kennelHasher: { deleteMany: vi.fn(), findMany: vi.fn() },
    kennelHasherLink: { deleteMany: vi.fn() },
    rosterGroupKennel: { deleteMany: vi.fn() },
    mismanRequest: { deleteMany: vi.fn() },
    mismanInvite: { deleteMany: vi.fn() },
    scheduleRule: { deleteMany: vi.fn() },
    auditSuppression: { deleteMany: vi.fn() },
    userKennel: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn() },
    $transaction: vi.fn((arr: unknown[]) => Promise.all(arr)),
  },
}));
vi.mock("@/pipeline/kennel-evidence", () => ({ refreshKennelEvidence: vi.fn() }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { getAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { refreshKennelEvidence } from "@/pipeline/kennel-evidence";
import { regionNameToSlug, regionSlug } from "@/lib/region";
import {
  createKennel,
  updateKennel,
  deleteKennel,
  toggleKennelVisibility,
  assignMismanRole,
  revokeMismanRole,
  deduplicateEventKennels,
  mergeKennels,
} from "./actions";

const mockAdminAuth = vi.mocked(getAdminUser);
const mockKennelFindFirst = vi.mocked(prisma.kennel.findFirst);
const mockKennelFindUnique = vi.mocked(prisma.kennel.findUnique);
const mockKennelFindMany = vi.mocked(prisma.kennel.findMany);
const mockKennelCreate = vi.mocked(prisma.kennel.create);
const mockRevalidatePath = vi.mocked(revalidatePath);
const regionPath = (name: string) =>
  `/kennels/region/${regionNameToSlug(name) ?? regionSlug(name)}`;

beforeEach(() => {
  vi.clearAllMocks();
  mockAdminAuth.mockResolvedValue(mockAdmin as never);
  // findSimilarKennels() in createKennel needs this
  mockKennelFindMany.mockResolvedValue([] as never);
  // resolveRegionName() requires prisma.region.findUnique
  vi.mocked(prisma.region.findUnique).mockResolvedValue({ id: "region_1", name: "NYC" } as never);
});

describe("createKennel", () => {
  it("returns error when not admin", async () => {
    mockAdminAuth.mockResolvedValueOnce(null);
    const fd = new FormData();
    expect(await createKennel(fd)).toEqual({ error: "Not authorized" });
  });

  it("returns error when missing required fields", async () => {
    const fd = new FormData();
    fd.set("shortName", "");
    fd.set("fullName", "");
    fd.set("region", "");
    expect(await createKennel(fd)).toEqual({
      error: "Short name, full name, and region are required",
    });
  });

  it("returns error when kennelCode already exists", async () => {
    mockKennelFindUnique
      .mockResolvedValueOnce({ id: "existing" } as never); // kennelCode check
    const fd = new FormData();
    fd.set("shortName", "NYCH3");
    fd.set("fullName", "NYC Hash");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");
    expect(await createKennel(fd)).toEqual({
      error: 'A kennel with code "nych3" already exists',
    });
  });

  it("returns error when slug already exists", async () => {
    mockKennelFindUnique
      .mockResolvedValueOnce(null)                         // kennelCode check
      .mockResolvedValueOnce({ id: "existing" } as never); // slug check
    const fd = new FormData();
    fd.set("shortName", "NYCH3");
    fd.set("fullName", "NYC Hash");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");
    expect(await createKennel(fd)).toEqual({
      error: 'A kennel with slug "nych3" already exists',
    });
  });

  it("returns error when shortName + region already exists", async () => {
    vi.mocked(prisma.region.findUnique).mockResolvedValueOnce({ id: "region_1", name: "New York City, NY" } as never);
    mockKennelFindUnique
      .mockResolvedValueOnce(null)  // kennelCode check
      .mockResolvedValueOnce(null); // slug check
    mockKennelFindFirst.mockResolvedValueOnce({ id: "existing" } as never); // region check
    const fd = new FormData();
    fd.set("shortName", "NYCH3");
    fd.set("fullName", "NYC Hash");
    fd.set("region", "New York City, NY");
    fd.set("regionId", "region_1");
    expect(await createKennel(fd)).toEqual({
      error: 'A kennel named "NYCH3" already exists in New York City, NY',
    });
  });

  it("allows same shortName in different regions", async () => {
    mockKennelFindUnique
      .mockResolvedValueOnce(null)  // kennelCode check
      .mockResolvedValueOnce(null); // slug check
    mockKennelFindFirst.mockResolvedValueOnce(null); // no match in this region
    mockKennelCreate.mockResolvedValueOnce({} as never);
    const fd = new FormData();
    fd.set("shortName", "TestH3");
    fd.set("fullName", "Test Hash");
    fd.set("region", "Boston, MA");
    fd.set("regionId", "region_1");
    const result = await createKennel(fd);
    expect(result).toEqual({ success: true });
  });

  it("creates kennel with aliases and kennelCode", async () => {
    mockKennelFindUnique
      .mockResolvedValueOnce(null)  // kennelCode check
      .mockResolvedValueOnce(null); // slug check
    mockKennelFindFirst.mockResolvedValueOnce(null);
    mockKennelCreate.mockResolvedValueOnce({} as never);
    const fd = new FormData();
    fd.set("shortName", "TestH3");
    fd.set("fullName", "Test Hash");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");
    fd.set("aliases", "Test, TH3");
    const result = await createKennel(fd);
    expect(result).toEqual({ success: true });
    expect(mockKennelCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kennelCode: "testh3",
          shortName: "TestH3",
          slug: "testh3",
          aliases: {
            create: expect.arrayContaining([
              { alias: "Test" },
              { alias: "TH3" },
            ]),
          },
        }),
      }),
    );
  });

  it("generates correct slug from shortName with parens", async () => {
    mockKennelFindUnique
      .mockResolvedValueOnce(null)  // kennelCode check
      .mockResolvedValueOnce(null); // slug check
    mockKennelFindFirst.mockResolvedValueOnce(null);
    mockKennelCreate.mockResolvedValueOnce({} as never);
    const fd = new FormData();
    fd.set("shortName", "Drinking Practice (NYC)");
    fd.set("fullName", "Drinking Practice NYC");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");
    await createKennel(fd);
    expect(mockKennelCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kennelCode: "drinking-practice-nyc",
          slug: "drinking-practice-nyc",
        }),
      }),
    );
  });
});

describe("updateKennel", () => {
  it("returns error when not admin", async () => {
    mockAdminAuth.mockResolvedValueOnce(null);
    const fd = new FormData();
    expect(await updateKennel("k1", fd)).toEqual({ error: "Not authorized" });
  });

  it("returns error on slug conflict", async () => {
    mockKennelFindFirst.mockResolvedValueOnce({ id: "other" } as never); // slug check
    const fd = new FormData();
    fd.set("shortName", "NYCH3");
    fd.set("fullName", "NYC Hash");
    fd.set("region", "NYC");
    expect(await updateKennel("k1", fd)).toEqual({
      error: 'A kennel with slug "nych3" already exists',
    });
  });

  it("returns error on shortName + region conflict", async () => {
    mockKennelFindFirst
      .mockResolvedValueOnce(null)                         // slug check passes
      .mockResolvedValueOnce({ id: "other" } as never);    // region check fails
    const fd = new FormData();
    fd.set("shortName", "NYCH3");
    fd.set("fullName", "NYC Hash");
    fd.set("region", "New York City, NY");
    expect(await updateKennel("k1", fd)).toEqual({
      error: 'A kennel named "NYCH3" already exists in New York City, NY',
    });
  });

  // #1541: whatsappUrl is a public external link rendered as an href, so the
  // admin editor must be able to set and clear it AND must protocol-validate it
  // (safeUrl) — an unsafe scheme like javascript: must not survive to the public
  // page. It flows through extractProfileFields → the kennel.update data.
  it.each([
    { desc: "persists a provided value", input: "https://whatsapp.com/channel/abc123", expected: "https://whatsapp.com/channel/abc123" },
    { desc: "clears to null when blank", input: "", expected: null },
    { desc: "rejects a javascript: scheme", input: "javascript:alert(1)", expected: null },
  ])("updateKennel $desc for whatsappUrl", async ({ input, expected }) => {
    mockKennelFindFirst
      .mockResolvedValueOnce(null)  // slug check passes
      .mockResolvedValueOnce(null); // region check passes
    mockKennelFindUnique.mockResolvedValueOnce({ shortName: "NYCH3" } as never); // current shortName
    const fd = new FormData();
    fd.set("shortName", "NYCH3");
    fd.set("fullName", "NYC Hash");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");
    fd.set("whatsappUrl", input);
    const result = await updateKennel("k1", fd);
    expect(result).toEqual({ success: true });
    expect(prisma.kennel.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "k1" },
        data: expect.objectContaining({ whatsappUrl: expected }),
      }),
    );
  });

  // All admin-managed fields rendered as an href in SocialLinks are protocol-
  // validated, not just whatsappUrl — an unsafe scheme must not reach the public
  // page via a direct FormData post.
  it.each(["facebookUrl", "discordUrl", "mailingListUrl", "whatsappUrl"])(
    "updateKennel rejects an unsafe %s scheme",
    async (field) => {
      mockKennelFindFirst
        .mockResolvedValueOnce(null)  // slug check passes
        .mockResolvedValueOnce(null); // region check passes
      mockKennelFindUnique.mockResolvedValueOnce({ shortName: "NYCH3" } as never);
      const fd = new FormData();
      fd.set("shortName", "NYCH3");
      fd.set("fullName", "NYC Hash");
      fd.set("region", "NYC");
      fd.set("regionId", "region_1");
      fd.set(field, "javascript:alert(1)");
      const result = await updateKennel("k1", fd);
      expect(result).toEqual({ success: true });
      expect(prisma.kennel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ [field]: null }),
        }),
      );
    },
  );
});

describe("deleteKennel", () => {
  it("returns error when not admin", async () => {
    mockAdminAuth.mockResolvedValueOnce(null);
    expect(await deleteKennel("k1")).toEqual({ error: "Not authorized" });
  });

  it("returns error when kennel not found", async () => {
    mockKennelFindUnique.mockResolvedValueOnce(null);
    expect(await deleteKennel("k1")).toEqual({ error: "Kennel not found" });
  });

  it("returns error when kennel has events", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1", _count: { events: 5, members: 0 },
    } as never);
    const result = await deleteKennel("k1");
    expect(result.error).toContain("5 event(s)");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.scheduleRule.deleteMany).not.toHaveBeenCalled();
    expect(prisma.auditSuppression.deleteMany).not.toHaveBeenCalled();
  });

  it("returns error when kennel has members", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1", _count: { events: 0, members: 3 },
    } as never);
    const result = await deleteKennel("k1");
    expect(result.error).toContain("3 subscriber(s)");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.scheduleRule.deleteMany).not.toHaveBeenCalled();
    expect(prisma.auditSuppression.deleteMany).not.toHaveBeenCalled();
  });

  it("returns error when kennel is a co-host on EventKennel rows (#1023)", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1", _count: { events: 0, members: 0 },
    } as never);
    vi.mocked(prisma.eventKennel.count).mockResolvedValueOnce(7);
    const result = await deleteKennel("k1");
    expect(result.error).toContain("co-host on 7 event(s)");
  });

  it("returns error when kennel has attendance records", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1", _count: { events: 0, members: 0 },
    } as never);
    vi.mocked(prisma.eventKennel.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.kennelAttendance.count).mockResolvedValueOnce(12);
    const result = await deleteKennel("k1");
    expect(result.error).toContain("12 attendance record(s)");
  });

  it("deletes kennel when no events, members, co-hosts, or attendance", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1", kennelCode: "sch3-atl", _count: { events: 0, members: 0 },
    } as never);
    vi.mocked(prisma.eventKennel.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.kennelAttendance.count).mockResolvedValueOnce(0);
    const result = await deleteKennel("k1");
    expect(result).toEqual({ success: true });
  });

  it("deletes the kennel's schedule rules, misman invites and audit suppressions before the kennel", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1", kennelCode: "sch3-atl", _count: { events: 0, members: 0 },
    } as never);
    vi.mocked(prisma.eventKennel.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.kennelAttendance.count).mockResolvedValueOnce(0);

    await deleteKennel("k1");

    expect(prisma.scheduleRule.deleteMany).toHaveBeenCalledWith({ where: { kennelId: "k1" } });
    expect(prisma.mismanInvite.deleteMany).toHaveBeenCalledWith({ where: { kennelId: "k1" } });
    // AuditSuppression's FK points at Kennel.kennelCode, so it is keyed by code, not id.
    expect(prisma.auditSuppression.deleteMany).toHaveBeenCalledWith({ where: { kennelCode: "sch3-atl" } });
    // RESTRICT is checked per statement, so each cleanup must precede kennel.delete.
    const kennelDeleteOrder = vi.mocked(prisma.kennel.delete).mock.invocationCallOrder[0];
    for (const cleanup of [prisma.scheduleRule.deleteMany, prisma.mismanInvite.deleteMany, prisma.auditSuppression.deleteMany]) {
      expect(vi.mocked(cleanup).mock.invocationCallOrder[0]).toBeLessThan(kennelDeleteOrder);
    }
  });

});

describe("deduplicateEventKennels (#1023 step 2)", () => {
  // The four collapse cases when source has an EventKennel row on event X
  // and target may or may not also have one.
  function makeTx() {
    return {
      eventKennel: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
  }

  it("re-points source row when target has no row on the event", async () => {
    const tx = makeTx();
    tx.eventKennel.findMany.mockResolvedValueOnce([{ eventId: "e1", isPrimary: true }]);
    tx.eventKennel.findUnique.mockResolvedValueOnce(null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deduplicateEventKennels(tx as any, "src", "tgt");

    expect(tx.eventKennel.update).toHaveBeenCalledWith({
      where: { eventId_kennelId: { eventId: "e1", kennelId: "src" } },
      data: { kennelId: "tgt" },
    });
    expect(tx.eventKennel.delete).not.toHaveBeenCalled();
  });

  it("source-primary + target-secondary: deletes source FIRST, then promotes target (avoids partial unique index conflict)", async () => {
    const tx = makeTx();
    tx.eventKennel.findMany.mockResolvedValueOnce([{ eventId: "e1", isPrimary: true }]);
    tx.eventKennel.findUnique.mockResolvedValueOnce({ isPrimary: false });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deduplicateEventKennels(tx as any, "src", "tgt");

    const deleteOrder = tx.eventKennel.delete.mock.invocationCallOrder[0] ?? Infinity;
    const updateOrder = tx.eventKennel.update.mock.invocationCallOrder[0] ?? -Infinity;
    expect(deleteOrder).toBeLessThan(updateOrder);
    expect(tx.eventKennel.delete).toHaveBeenCalledWith({
      where: { eventId_kennelId: { eventId: "e1", kennelId: "src" } },
    });
    expect(tx.eventKennel.update).toHaveBeenCalledWith({
      where: { eventId_kennelId: { eventId: "e1", kennelId: "tgt" } },
      data: { isPrimary: true },
    });
  });

  it("source-secondary + target-primary: deletes source row, target stays primary", async () => {
    const tx = makeTx();
    tx.eventKennel.findMany.mockResolvedValueOnce([{ eventId: "e1", isPrimary: false }]);
    tx.eventKennel.findUnique.mockResolvedValueOnce({ isPrimary: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deduplicateEventKennels(tx as any, "src", "tgt");

    expect(tx.eventKennel.delete).toHaveBeenCalledWith({
      where: { eventId_kennelId: { eventId: "e1", kennelId: "src" } },
    });
    // No promotion — target was already primary.
    expect(tx.eventKennel.update).not.toHaveBeenCalled();
  });

  it("source-secondary + target-secondary: just deletes source, both stay non-primary", async () => {
    const tx = makeTx();
    tx.eventKennel.findMany.mockResolvedValueOnce([{ eventId: "e1", isPrimary: false }]);
    tx.eventKennel.findUnique.mockResolvedValueOnce({ isPrimary: false });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deduplicateEventKennels(tx as any, "src", "tgt");

    expect(tx.eventKennel.delete).toHaveBeenCalledOnce();
    expect(tx.eventKennel.update).not.toHaveBeenCalled();
  });

  it("processes multiple source rows independently", async () => {
    const tx = makeTx();
    tx.eventKennel.findMany.mockResolvedValueOnce([
      { eventId: "e1", isPrimary: true },
      { eventId: "e2", isPrimary: false },
    ]);
    // e1 → no target row (re-point); e2 → target has primary (collapse)
    tx.eventKennel.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ isPrimary: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await deduplicateEventKennels(tx as any, "src", "tgt");

    expect(tx.eventKennel.update).toHaveBeenCalledTimes(1); // only the e1 re-point
    expect(tx.eventKennel.delete).toHaveBeenCalledTimes(1); // only the e2 source row
  });
});

describe("assignMismanRole", () => {
  it("returns error when not admin", async () => {
    mockAdminAuth.mockResolvedValueOnce(null);
    expect(await assignMismanRole("k1", "u1")).toEqual({
      error: "Not authorized",
    });
  });

  it("returns error when kennel not found", async () => {
    mockKennelFindUnique.mockResolvedValueOnce(null);
    expect(await assignMismanRole("k1", "u1")).toEqual({
      error: "Kennel not found",
    });
  });

  describe("when kennel exists", () => {
    beforeEach(() => {
      mockKennelFindUnique.mockResolvedValueOnce({ slug: "nych3" } as never);
    });

    it("returns error when user not found", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
      expect(await assignMismanRole("k1", "u1")).toEqual({
        error: "User not found",
      });
    });

    it("assigns MISMAN role via upsert", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: "u1" } as never);

      const result = await assignMismanRole("k1", "u1");
      expect(result).toEqual({ success: true });
      expect(prisma.userKennel.upsert).toHaveBeenCalledWith({
        where: { userId_kennelId: { userId: "u1", kennelId: "k1" } },
        update: { role: "MISMAN" },
        create: { userId: "u1", kennelId: "k1", role: "MISMAN" },
      });
    });
  });
});

describe("revokeMismanRole", () => {
  it("returns error when not admin", async () => {
    mockAdminAuth.mockResolvedValueOnce(null);
    expect(await revokeMismanRole("k1", "u1")).toEqual({
      error: "Not authorized",
    });
  });

  it("returns error when user is not a member", async () => {
    vi.mocked(prisma.userKennel.findUnique).mockResolvedValueOnce(null);
    expect(await revokeMismanRole("k1", "u1")).toEqual({
      error: "User is not a member of this kennel",
    });
  });

  it("returns error when user is already MEMBER", async () => {
    vi.mocked(prisma.userKennel.findUnique).mockResolvedValueOnce({
      role: "MEMBER",
    } as never);
    expect(await revokeMismanRole("k1", "u1")).toEqual({
      error: "User does not have misman access",
    });
  });

  it("downgrades MISMAN to MEMBER", async () => {
    vi.mocked(prisma.userKennel.findUnique).mockResolvedValueOnce({
      role: "MISMAN",
    } as never);

    const result = await revokeMismanRole("k1", "u1");
    expect(result).toEqual({ success: true });
    expect(prisma.userKennel.update).toHaveBeenCalledWith({
      where: { userId_kennelId: { userId: "u1", kennelId: "k1" } },
      data: { role: "MEMBER" },
    });
  });
});

describe("region ISR revalidation (#1461)", () => {
  it("createKennel busts the new region landing page", async () => {
    mockKennelFindUnique
      .mockResolvedValueOnce(null)  // kennelCode check
      .mockResolvedValueOnce(null); // slug check
    mockKennelFindFirst.mockResolvedValueOnce(null);
    mockKennelCreate.mockResolvedValueOnce({} as never);
    const fd = new FormData();
    fd.set("shortName", "TestH3");
    fd.set("fullName", "Test Hash");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");
    await createKennel(fd);
    expect(mockRevalidatePath).toHaveBeenCalledWith(regionPath("NYC"));
  });

  it("updateKennel busts BOTH the old and new region pages when a kennel moves", async () => {
    vi.mocked(prisma.region.findUnique).mockResolvedValueOnce({ id: "region_1", name: "NYC" } as never);
    mockKennelFindFirst
      .mockResolvedValueOnce(null)  // slug check
      .mockResolvedValueOnce(null); // shortName+region check
    // current kennel lives in a different region (the move source)
    mockKennelFindUnique.mockResolvedValueOnce({ shortName: "TestH3", region: "Boston, MA" } as never);
    const fd = new FormData();
    fd.set("shortName", "TestH3");
    fd.set("fullName", "Test Hash");
    fd.set("region", "NYC");
    fd.set("regionId", "region_1");

    const result = await updateKennel("k1", fd);
    expect(result).toEqual({ success: true });
    expect(mockRevalidatePath).toHaveBeenCalledWith(regionPath("NYC"));         // new region
    expect(mockRevalidatePath).toHaveBeenCalledWith(regionPath("Boston, MA"));  // old region
  });

  it("deleteKennel busts the deleted kennel's region page", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      id: "k1",
      kennelCode: "testh3",
      region: "Chicago, IL",
      _count: { events: 0, members: 0 },
    } as never);
    vi.mocked(prisma.eventKennel.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.kennelAttendance.count).mockResolvedValueOnce(0);

    const result = await deleteKennel("k1");
    expect(result).toEqual({ success: true });
    expect(mockRevalidatePath).toHaveBeenCalledWith(regionPath("Chicago, IL"));
  });

  it("toggleKennelVisibility busts the kennel's region page", async () => {
    mockKennelFindUnique.mockResolvedValueOnce({
      isHidden: false,
      shortName: "TestH3",
      slug: "testh3",
      region: "Boston, MA",
    } as never);
    vi.mocked(prisma.kennel.update).mockResolvedValueOnce({} as never);

    const result = await toggleKennelVisibility("k1");
    expect(result).toEqual({ success: true, isHidden: true });
    expect(mockRevalidatePath).toHaveBeenCalledWith(regionPath("Boston, MA"));
  });
});

describe("mergeKennels", () => {
  function makeTx() {
    return {
      eventKennel: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
      event: { updateMany: vi.fn() },
      userKennel: { updateMany: vi.fn() },
      kennelHasher: { updateMany: vi.fn() },
      mismanRequest: { updateMany: vi.fn() },
      sourceKennel: { updateMany: vi.fn() },
      kennelConfirmation: { updateMany: vi.fn() },
      kennelDiscovery: { updateMany: vi.fn() },
      kennelAlias: { deleteMany: vi.fn() },
      rosterGroupKennel: { deleteMany: vi.fn() },
      kennel: { delete: vi.fn(), update: vi.fn() },
    };
  }

  const zeroCounts = { events: 0, members: 0, kennelHashers: 0, mismanRequests: 0, sources: 1, aliases: 0 };
  function setupMerge(
    src: { halfMindListingId?: string | null } = {},
    tgt: { halfMindListingId?: string | null } = {},
  ) {
    mockKennelFindUnique
      .mockResolvedValueOnce({
        id: "src", shortName: "Src", slug: "src", region: "Boston, MA", _count: zeroCounts,
        halfMindListingId: src.halfMindListingId ?? null,
      } as never)
      .mockResolvedValueOnce({
        id: "tgt", shortName: "Tgt", slug: "tgt", region: "Boston, MA",
        halfMindListingId: tgt.halfMindListingId ?? null,
      } as never);
    vi.mocked(prisma.event.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.userKennel.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.kennelHasher.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.sourceKennel.findMany).mockResolvedValue([] as never);
    const tx = makeTx();
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (fn: (t: unknown) => unknown) => fn(tx)) as never);
    return tx;
  }

  it("repoints the merged kennel's discovery rows to the target before deleting it", async () => {
    const tx = setupMerge();
    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });
    expect(tx.kennelDiscovery.updateMany).toHaveBeenCalledWith({
      where: { matchedKennelId: "src" },
      data: { matchedKennelId: "tgt" },
    });
    expect(tx.kennelDiscovery.updateMany.mock.invocationCallOrder.at(-1)).toBeLessThan(
      tx.kennel.delete.mock.invocationCallOrder[0],
    );
    expect(tx.kennel.update).not.toHaveBeenCalled();
  });

  it("moves the Half-Mind listing when the target has none", async () => {
    const tx = setupMerge({ halfMindListingId: "123" });
    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });
    // Cleared on the source first: the column is unique.
    expect(tx.kennel.update).toHaveBeenNthCalledWith(1, { where: { id: "src" }, data: { halfMindListingId: null } });
    expect(tx.kennel.update).toHaveBeenNthCalledWith(2, { where: { id: "tgt" }, data: { halfMindListingId: "123" } });
    expect(tx.kennelDiscovery.updateMany).toHaveBeenCalledWith({
      where: {
        matchedKennelId: "src",
        externalSource: "HALFMIND",
        status: { in: ["LINKED", "ADDED"] },
        NOT: { externalSlug: "123" },
      },
      data: { status: "NEW", matchedKennelId: null, processedBy: null, processedAt: null },
    });
  });

  it("keeps the target's own Half-Mind listing and sends the merged kennel's link back to review", async () => {
    const tx = setupMerge({ halfMindListingId: "123" }, { halfMindListingId: "456" });
    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });
    expect(tx.kennel.update).toHaveBeenCalledTimes(1);
    expect(tx.kennel.update).toHaveBeenCalledWith({ where: { id: "src" }, data: { halfMindListingId: null } });
    expect(tx.kennelDiscovery.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ NOT: { externalSlug: "456" } }),
      data: { status: "NEW", matchedKennelId: null, processedBy: null, processedAt: null },
    }));
  });

  it("sends every Half-Mind link back to review when neither kennel holds a listing", async () => {
    const tx = setupMerge();
    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });
    expect(tx.kennelDiscovery.updateMany).toHaveBeenCalledWith({
      where: {
        matchedKennelId: "src",
        externalSource: "HALFMIND",
        status: { in: ["LINKED", "ADDED"] },
        NOT: undefined,
      },
      data: { status: "NEW", matchedKennelId: null, processedBy: null, processedAt: null },
    });
  });

  it("gives the target the merged kennel's Hash Rego slug when its own link has none", async () => {
    setupMerge();
    vi.mocked(prisma.sourceKennel.findMany).mockResolvedValue([{ sourceId: "hr", externalSlug: "NOH3" }] as never);
    vi.mocked(prisma.sourceKennel.findUnique).mockResolvedValueOnce({ externalSlug: null } as never);
    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });
    expect(prisma.sourceKennel.update).toHaveBeenCalledWith({
      where: { sourceId_kennelId: { sourceId: "hr", kennelId: "tgt" } },
      data: { externalSlug: "NOH3" },
    });
    expect(prisma.sourceKennel.delete).toHaveBeenCalledWith({
      where: { sourceId_kennelId: { sourceId: "hr", kennelId: "src" } },
    });
  });

  it("keeps the target's own Hash Rego slug", async () => {
    setupMerge();
    vi.mocked(prisma.sourceKennel.findMany).mockResolvedValue([{ sourceId: "hr", externalSlug: "Noh" }] as never);
    vi.mocked(prisma.sourceKennel.findUnique).mockResolvedValueOnce({ externalSlug: "NOH3" } as never);
    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });
    expect(prisma.sourceKennel.update).not.toHaveBeenCalled();
    expect(prisma.sourceKennel.delete).toHaveBeenCalled();
  });

  it("moves the merged-away kennel's confirmations (incl. an open stop) to the target before deleting it", async () => {
    const counts = { events: 0, members: 0, kennelHashers: 0, mismanRequests: 0, sources: 1, aliases: 0 };
    mockKennelFindUnique
      .mockResolvedValueOnce({ id: "src", shortName: "Src", slug: "src", region: "Boston, MA", _count: counts } as never)
      .mockResolvedValueOnce({ id: "tgt", shortName: "Tgt", slug: "tgt", region: "Boston, MA" } as never);
    vi.mocked(prisma.event.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.userKennel.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.kennelHasher.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.sourceKennel.findMany).mockResolvedValue([] as never);
    const tx = makeTx();
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (fn: (t: unknown) => unknown) => fn(tx)) as never);

    expect(await mergeKennels("src", "tgt", false)).toEqual({ success: true });

    expect(tx.kennelConfirmation.updateMany).toHaveBeenCalledWith({
      where: { kennelId: "src" },
      data: { kennelId: "tgt" },
    });
    // Same transaction, before the cascade delete would drop them.
    expect(tx.kennelConfirmation.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.kennel.delete.mock.invocationCallOrder[0],
    );
    expect(tx.kennel.delete).toHaveBeenCalledWith({ where: { id: "src" } });
    // The target now holds the moved events and any open stop: refresh its
    // cached evidence after the transaction commits, before busting caches.
    expect(refreshKennelEvidence).toHaveBeenCalledWith(["tgt"], expect.any(Date));
    expect(vi.mocked(prisma.$transaction).mock.invocationCallOrder.at(-1)).toBeLessThan(
      vi.mocked(refreshKennelEvidence).mock.invocationCallOrder[0],
    );
    expect(vi.mocked(refreshKennelEvidence).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(revalidatePath).mock.invocationCallOrder[0],
    );
  });
});

describe("archive kennels (onboarding backfill design 6.5)", () => {
  it("refuses to delete or merge away a kennel that has an archive source", async () => {
    const guard = await import("@/lib/archive-source");
    vi.mocked(guard.kennelHasArchiveSource).mockResolvedValue(true);
    const { deleteKennel, mergeKennels } = await import("./actions");
    expect(await deleteKennel("k1")).toEqual({ error: "archive kennel" });
    expect(await mergeKennels("k1", "k2", false)).toEqual({ error: "archive kennel" });
    vi.mocked(guard.kennelHasArchiveSource).mockResolvedValue(false);
  });
});
