import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ getAdminUser: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    kennel: { findUnique: vi.fn() },
    auditFindingDraft: { create: vi.fn(), findFirst: vi.fn() },
    auditLog: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/site-url", () => ({
  getCanonicalSiteUrl: () => "https://www.hashtracks.xyz",
}));
vi.mock("@/lib/prisma-errors", () => ({
  isUniqueConstraintViolation: vi.fn(() => false),
}));

import { getAdminUser } from "@/lib/auth";
import { computeDraftContentHash } from "@/lib/audit-nonce";
import { prisma } from "@/lib/db";
import { isUniqueConstraintViolation } from "@/lib/prisma-errors";
import { buildApiPostRequest } from "@/test/audit-request";
import { POST } from "./route";

const mockAdmin = vi.mocked(getAdminUser);
const mockKennel = vi.mocked(prisma.kennel.findUnique);
const mockDraftCreate = vi.mocked(prisma.auditFindingDraft.create);
const mockDraftFindFirst = vi.mocked(prisma.auditFindingDraft.findFirst);
const mockLogFindFirst = vi.mocked(prisma.auditLog.findFirst);
const mockLogCreate = vi.mocked(prisma.auditLog.create);
const mockIsUnique = vi.mocked(isUniqueConstraintViolation);

const URL = "https://www.hashtracks.xyz/api/audit/submit-finding";

const VALID_FINDING = {
  kind: "finding",
  stream: "CHROME_EVENT",
  kennelCode: "nych3",
  ruleSlug: "hares-junk",
  title: "NYCH3 hares column shows theme text",
  eventIds: ["evt_1"],
  bodyMarkdown: "The hares field contains the trail theme, not hare names.",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAdmin.mockResolvedValue({ id: "admin_1" } as never);
  mockKennel.mockResolvedValue({ kennelCode: "nych3" } as never);
  mockIsUnique.mockReturnValue(false);
});

describe("POST /api/audit/submit-finding — auth", () => {
  it("403 on missing Origin", async () => {
    const res = await POST(buildApiPostRequest(URL, VALID_FINDING, { origin: null }));
    expect(res.status).toBe(403);
  });

  it("401 when not an admin", async () => {
    mockAdmin.mockResolvedValue(null as never);
    const res = await POST(buildApiPostRequest(URL, VALID_FINDING));
    expect(res.status).toBe(401);
  });

  it("400 on malformed JSON", async () => {
    const res = await POST(buildApiPostRequest(URL, undefined, { bodyText: "{not json" }));
    expect(res.status).toBe(400);
  });

  it("400 on an unrecognized kind", async () => {
    const res = await POST(buildApiPostRequest(URL, { kind: "nope" }));
    expect(res.status).toBe(400);
  });
});

describe("POST /api/audit/submit-finding — finding", () => {
  it("queues a PENDING draft and never touches GitHub / AuditLog", async () => {
    mockDraftCreate.mockResolvedValue({ id: "draft_1" } as never);
    const res = await POST(buildApiPostRequest(URL, VALID_FINDING));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data).toMatchObject({ queued: true, draftId: "draft_1", deduped: false });
    expect(mockDraftCreate).toHaveBeenCalledTimes(1);
    expect(mockLogCreate).not.toHaveBeenCalled(); // no completion side effect
  });

  it("422 on an unknown kennelCode", async () => {
    mockKennel.mockResolvedValue(null as never);
    const res = await POST(buildApiPostRequest(URL, VALID_FINDING));
    expect(res.status).toBe(422);
    expect(mockDraftCreate).not.toHaveBeenCalled();
  });

  it("resolves a kennel-page slug to its internal kennelCode (#2588)", async () => {
    // First lookup (by kennelCode "hk-h3") misses; slug fallback finds hkh3.
    mockKennel.mockResolvedValueOnce(null as never).mockResolvedValueOnce({ kennelCode: "hkh3" } as never);
    mockDraftCreate.mockResolvedValue({ id: "draft_slug" } as never);
    const res = await POST(buildApiPostRequest(URL, { ...VALID_FINDING, kennelCode: "hk-h3" }));
    expect(res.status).toBe(201);
    expect(mockKennel).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { slug: "hk-h3" } }));
    expect(mockDraftCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kennelCode: "hkh3" }) }),
    );
  });

  it("400 on a malformed ruleSlug", async () => {
    const res = await POST(
      buildApiPostRequest(URL, { ...VALID_FINDING, ruleSlug: "Not A Slug!" }),
    );
    expect(res.status).toBe(400);
    expect(mockDraftCreate).not.toHaveBeenCalled();
  });

  it("is idempotent on a duplicate submit (partial-unique violation → deduped)", async () => {
    mockDraftCreate.mockRejectedValue(new Error("unique violation") as never);
    mockIsUnique.mockReturnValue(true);
    mockDraftFindFirst.mockResolvedValue({ id: "draft_existing" } as never);
    const res = await POST(buildApiPostRequest(URL, VALID_FINDING));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toMatchObject({ queued: true, draftId: "draft_existing", deduped: true });
  });

  // Fictional contact details only: this repo is public.
  describe("personal-data redaction", () => {
    const WITH_PII = {
      ...VALID_FINDING,
      title: "Hare phone 254-555-0142 leaked",
      bodyMarkdown: "Source reads 'Whiff (254-555-0142)', contact hare@example.com",
    };
    const REDACTED_BODY = "Source reads 'Whiff ([phone])', contact [email]";
    const storedDraft = () => mockDraftCreate.mock.calls[0][0].data;

    beforeEach(() => {
      mockDraftCreate.mockResolvedValue({ id: "draft_pii" } as never);
    });

    it("stores the title and body with phones and emails removed", async () => {
      const res = await POST(buildApiPostRequest(URL, WITH_PII));
      expect(res.status).toBe(201);
      expect(storedDraft()).toMatchObject({ title: "Hare phone [phone] leaked", bodyMarkdown: REDACTED_BODY });
    });

    it("hashes the redacted body, so dedup never depends on the removed value", async () => {
      await POST(buildApiPostRequest(URL, WITH_PII));
      expect(storedDraft().contentHash).toBe(
        computeDraftContentHash({
          stream: "CHROME_EVENT",
          kennelCode: "nych3",
          ruleSlug: "hares-junk",
          eventIds: ["evt_1"],
          bodyMarkdown: REDACTED_BODY,
        }),
      );
    });

    it("keeps a club address on the kennel's own website domain", async () => {
      mockKennel.mockResolvedValue({ kennelCode: "nych3", website: "https://kennel.example.org" } as never);
      await POST(
        buildApiPostRequest(URL, { ...VALID_FINDING, bodyMarkdown: "Set contactEmail to gm@kennel.example.org" }),
      );
      expect(storedDraft().bodyMarkdown).toBe("Set contactEmail to gm@kennel.example.org");
    });

    it("leaves a clean finding unchanged", async () => {
      await POST(buildApiPostRequest(URL, VALID_FINDING));
      expect(storedDraft()).toMatchObject({
        title: VALID_FINDING.title,
        bodyMarkdown: VALID_FINDING.bodyMarkdown,
      });
    });

    it("removes a secret query value quoted from a scrape error", async () => {
      await POST(
        buildApiPostRequest(URL, { ...VALID_FINDING, bodyMarkdown: "Fetch failed: /calendars/x/events?key=sample-value" }),
      );
      expect(storedDraft().bodyMarkdown).toBe("Fetch failed: /calendars/x/events?key=[secret]");
    });
  });

  describe("requested labels", () => {
    const storedLabels = () => mockDraftCreate.mock.calls[0][0].data.labels;

    beforeEach(() => {
      mockDraftCreate.mockResolvedValue({ id: "draft_labels" } as never);
    });

    it("stores no labels when none are requested", async () => {
      await POST(buildApiPostRequest(URL, VALID_FINDING));
      expect(storedLabels()).toEqual([]);
    });

    it("stores lane:decision, once", async () => {
      const res = await POST(
        buildApiPostRequest(URL, { ...VALID_FINDING, labels: ["lane:decision", "lane:decision"] }),
      );
      expect(res.status).toBe(201);
      expect(storedLabels()).toEqual(["lane:decision"]);
    });

    it("hashes a decision request apart from the same finding without one", async () => {
      await POST(buildApiPostRequest(URL, VALID_FINDING));
      await POST(buildApiPostRequest(URL, { ...VALID_FINDING, labels: ["lane:decision"] }));
      const [plain, decision] = mockDraftCreate.mock.calls.map(([arg]) => arg.data.contentHash);
      expect(decision).not.toBe(plain);
    });

    it.each([
      ["another lane", ["lane:defect"]],
      ["an origin label", ["audit"]],
      ["the retired alert label", ["alert"]],
      ["decision plus another label", ["lane:decision", "kennel:other"]],
    ])("400 on %s, and queues nothing", async (_label, labels) => {
      const res = await POST(buildApiPostRequest(URL, { ...VALID_FINDING, labels }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("lane:decision");
      expect(mockDraftCreate).not.toHaveBeenCalled();
    });

    it("400 when labels isn't a list of strings", async () => {
      const res = await POST(buildApiPostRequest(URL, { ...VALID_FINDING, labels: "lane:decision" }));
      expect(res.status).toBe(400);
      expect(mockDraftCreate).not.toHaveBeenCalled();
    });
  });
});

describe("POST /api/audit/submit-finding — completion", () => {
  const COMPLETION = { kind: "completion", kennelCode: "nych3", findingsCount: 3, summary: "All clean except hares." };

  it("records a KENNEL_DEEP_DIVE AuditLog (advances the rotation, no GitHub)", async () => {
    mockLogFindFirst.mockResolvedValue(null as never);
    mockLogCreate.mockResolvedValue({ id: "log_1" } as never);
    const res = await POST(buildApiPostRequest(URL, COMPLETION));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toMatchObject({ recorded: true, deepDive: "recorded" });
    expect(mockLogCreate).toHaveBeenCalledTimes(1);
    // The submitter is stored so the dashboard heartbeat can tell agent runs from admin ones.
    expect(mockLogCreate.mock.calls[0][0].data.summary).toMatchObject({ submitter: "admin_1" });
  });

  it("is idempotent same-day (returns already-recorded, no new row)", async () => {
    mockLogFindFirst.mockResolvedValue({ id: "log_existing" } as never);
    const res = await POST(buildApiPostRequest(URL, COMPLETION));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toMatchObject({ recorded: true, deepDive: "already-recorded" });
    expect(mockLogCreate).not.toHaveBeenCalled();
  });

  it("replaces a same-day PARTIAL completion with a full one", async () => {
    mockLogFindFirst.mockResolvedValue({ id: "log_partial", summary: { note: "PARTIAL: site timed out" } } as never);
    const res = await POST(buildApiPostRequest(URL, COMPLETION));
    const json = await res.json();
    expect(json.data).toMatchObject({ recorded: true, deepDive: "replaced-partial", auditLogId: "log_partial" });
    expect(vi.mocked(prisma.auditLog.update)).toHaveBeenCalledWith({
      where: { id: "log_partial" },
      data: { findingsCount: 3, summary: expect.objectContaining({ note: "All clean except hares." }) },
    });
    expect(mockLogCreate).not.toHaveBeenCalled();
  });

  it("does not let a second PARTIAL completion overwrite the first", async () => {
    mockLogFindFirst.mockResolvedValue({ id: "log_partial", summary: { note: "PARTIAL: site timed out" } } as never);
    const res = await POST(buildApiPostRequest(URL, { ...COMPLETION, summary: "partial: still blocked" }));
    expect((await res.json()).data.deepDive).toBe("already-recorded");
    expect(vi.mocked(prisma.auditLog.update)).not.toHaveBeenCalled();
  });

  it("422 on an unknown kennelCode", async () => {
    mockKennel.mockResolvedValue(null as never);
    const res = await POST(buildApiPostRequest(URL, COMPLETION));
    expect(res.status).toBe(422);
    expect(mockLogCreate).not.toHaveBeenCalled();
  });

  it("records the completion under the internal kennelCode when given a slug (#2588)", async () => {
    mockKennel.mockResolvedValueOnce(null as never).mockResolvedValueOnce({ kennelCode: "nswhhh" } as never);
    mockLogFindFirst.mockResolvedValue(null as never);
    mockLogCreate.mockResolvedValue({ id: "log_slug" } as never);
    const res = await POST(buildApiPostRequest(URL, { ...COMPLETION, kennelCode: "north-shore-wanderers-h3" }));
    expect(res.status).toBe(200);
    expect(mockLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kennelCode: "nswhhh" }) }),
    );
  });

  it.each([Infinity, NaN, 2.5])(
    "400 on a non-integer findingsCount (%s) — never reaches Prisma",
    async (bad) => {
      const res = await POST(buildApiPostRequest(URL, { ...COMPLETION, findingsCount: bad }));
      expect(res.status).toBe(400);
      expect(mockLogCreate).not.toHaveBeenCalled();
    },
  );
});

describe("ruleSlug vocabulary", () => {
  it("rejects a name that is not on the list, and returns the list", async () => {
    const res = await POST(buildApiPostRequest(URL, { ...VALID_FINDING, ruleSlug: "hares-theme-leak" }));
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error).toContain("ruleSlug must be one of:");
    expect(error).toContain("hares-junk");
  });

  it.each(["venue-not-read", "run-missing", "profile-bundle", "source-coverage-gap", "schema-gap", "hare-url", "other"])("accepts %s", async (ruleSlug) => {
    const res = await POST(buildApiPostRequest(URL, { ...VALID_FINDING, ruleSlug }));
    expect(res.status).toBe(201);
  });
});
