import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { withCronRun } from "@/lib/cron-run";
import { prisma } from "@/lib/db";
import { checkHalfMindSchedules, fileHalfMindCheckIssue } from "@/pipeline/half-mind-schedule-check";

/**
 * Monthly check of the kennels whose runs we don't see against Half-Mind's listings. Files at most
 * one GitHub issue (labels `half-mind-check` and `lane:defect`) and changes no data.
 *
 * Ships OFF, behind the same switch as the weekly refresh: it runs only when HALF_MIND_SYNC_ENABLED
 * is exactly "true", which the owner sets once Half-Mind's maintainer is comfortable with scheduled reads.
 *
 * Triggered by Vercel Cron (GET) or QStash (POST) or manually with Bearer CRON_SECRET.
 */
export const POST = withCronRun("cron:half-mind-check", async () => {
  if (process.env.HALF_MIND_SYNC_ENABLED !== "true") {
    return NextResponse.json({ data: { skipped: "disabled" } });
  }
  const { findings, errors, ...counts } = await checkHalfMindSchedules(prisma);
  const issue = await fileHalfMindCheckIssue({ findings, errors, ...counts });
  const metrics = { ...counts, errorCount: errors.length, findingCount: findings.length, issue: issue.reason };
  console.log(`[half-mind-check] ${JSON.stringify(metrics)}`);
  if (errors.length > 0) {
    // Counts only: error strings can carry listing text.
    Sentry.captureMessage("Half-Mind check finished with errors", {
      level: "warning",
      extra: { errorCount: errors.length, areaCount: counts.areas },
    });
  }
  return NextResponse.json({ data: { ...metrics, findings } });
});

/** Vercel Cron triggers GET requests. */
export const GET = POST;
