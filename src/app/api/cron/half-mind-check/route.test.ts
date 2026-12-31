import { GET } from "./route";
import { verifyCronAuth } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { checkHalfMindSchedules, fileHalfMindCheckIssue } from "@/pipeline/half-mind-schedule-check";
import * as Sentry from "@sentry/nextjs";

vi.mock("@/lib/cron-auth");
vi.mock("@/pipeline/half-mind-schedule-check", () => ({ checkHalfMindSchedules: vi.fn(), fileHalfMindCheckIssue: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { automationRun: { create: vi.fn(), update: vi.fn() } } }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));

const req = () => new Request("https://example.com/api/cron/half-mind-check");
const result = { kennels: 118, withoutPin: 1, areas: 55, matched: 48, errors: [] as string[], findings: [] };

describe("half-mind-check cron", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(verifyCronAuth).mockResolvedValue({ authenticated: true, method: "bearer" });
    vi.mocked(prisma.automationRun.create).mockResolvedValue({ id: "run-1" } as never);
    vi.mocked(checkHalfMindSchedules).mockResolvedValue(result);
    vi.mocked(fileHalfMindCheckIssue).mockResolvedValue({ filed: false, reason: "no differences" });
    vi.stubEnv("HALF_MIND_SYNC_ENABLED", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns 401 when unauthorized", async () => {
    vi.mocked(verifyCronAuth).mockResolvedValue({ authenticated: false, method: "none" });
    expect((await GET(req())).status).toBe(401);
    expect(checkHalfMindSchedules).not.toHaveBeenCalled();
  });

  it.each(["", "TRUE", "1"])("does nothing when the switch is %j", async (value) => {
    vi.stubEnv("HALF_MIND_SYNC_ENABLED", value);
    expect(await (await GET(req())).json()).toEqual({ data: { skipped: "disabled" } });
    expect(checkHalfMindSchedules).not.toHaveBeenCalled();
  });

  it("checks, files and returns the counts", async () => {
    const body = await (await GET(req())).json();
    expect(fileHalfMindCheckIssue).toHaveBeenCalledWith(result);
    expect(body.data).toMatchObject({ kennels: 118, matched: 48, findingCount: 0, issue: "no differences" });
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it("reports read problems by count only", async () => {
    vi.mocked(checkHalfMindSchedules).mockResolvedValue({ ...result, errors: ["38.3, -77.5: secret row text"] });
    expect((await GET(req())).status).toBe(200);
    expect(JSON.stringify(vi.mocked(Sentry.captureMessage).mock.calls)).not.toContain("secret row text");
  });
});
