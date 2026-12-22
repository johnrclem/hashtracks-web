import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import type { ErrorDetails, AiRecoverySummary, PaginationOutcome, ScrapeResult, MergeResult, HeldEvent } from "@/adapters/types";
import { hasAnyErrors } from "@/adapters/types";
import { getAdapter } from "@/adapters/registry";
import { processRawEvents } from "./merge";
import { reconcileStaleEvents } from "./reconcile";
import { releaseBrokenSeries } from "./series-release";
import { rebuildDepartedListings } from "./departed-listings";
import { settleEmptiedEntries } from "./emptied-entries";
import { resolveKennelTags } from "./kennel-resolver";
import { refreshScheduleOnlyFlags, refreshKennelEvidence } from "./kennel-evidence";
import { computeFillRates } from "./fill-rates";
import type { FieldFillRates } from "./fill-rates";
import { analyzeHealth, persistAlerts, autoResolveCleared } from "./health";
import { computeConfigHash } from "./config-hash";
import { FREQ_INTERVALS } from "./schedule";
import { attemptAiRecovery, isAiRecoveryAvailable } from "@/lib/ai/parse-recovery";
import { MS_PER_DAY, validateSourceUrl } from "@/adapters/utils";
import { CANONICAL_EVENT_WHERE } from "@/lib/event-filters";
import { compileSilentSkipRules, matchSilentSkip } from "@/adapters/skip-rules";
import { after } from "next/server";
import { pingIndexNow } from "@/lib/indexnow";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import { HARELINE_EVENTS_TAG } from "@/lib/cache-tags";
import { safeRevalidateTag } from "@/lib/safe-revalidate";

/** Result returned by `scrapeSource()` summarizing the full scrape-merge-reconcile cycle. */
export interface ScrapeSourceResult {
  /** Whether the scrape completed without fatal errors. */
  success: boolean;
  /** ID of the ScrapeLog record created for this run. */
  scrapeLogId: string;
  /** Whether this was a forced re-scrape (all existing RawEvents deleted first). */
  forced: boolean;
  /** Total events returned by the adapter. */
  eventsFound: number;
  /** New canonical Events created by the merge pipeline. */
  created: number;
  /** Existing canonical Events updated with fresher data. */
  updated: number;
  /** RawEvents skipped because a matching fingerprint already existed. */
  skipped: number;
  /** Events blocked by the source-kennel guard (resolved but not linked). */
  blocked: number;
  /** Events cancelled by stale-event reconciliation. */
  cancelled: number;
  /** Events auto-restored from CANCELLED back to CONFIRMED. */
  restored: number;
  /** Kennel tags that could not be resolved to any known kennel. */
  unmatched: string[];
  /** Kennel tags blocked by the source-kennel mismatch guard. */
  blockedTags: string[];
  /** Error messages from scraping and/or merging. */
  errors: string[];
  /** AI parse-error recovery metrics, if recovery was attempted. */
  aiRecovery?: AiRecoverySummary;
}

/**
 * Run AI recovery on parse errors that have rawText.
 * Modifies scrapeResult in place: adds recovered events, removes recovered errors.
 */
async function runAiRecovery(
  scrapeResult: ScrapeResult,
  sourceName: string,
): Promise<AiRecoverySummary | undefined> {
  const parseErrors = scrapeResult.errorDetails?.parse ?? [];
  const recoverableErrors = parseErrors.filter((e) => e.rawText);

  if (recoverableErrors.length === 0 || !isAiRecoveryAvailable()) {
    return undefined;
  }

  const defaultKennelTag = scrapeResult.events[0]?.kennelTags?.[0]
    ?? parseErrors[0]?.partialData?.kennelTags?.[0]
    ?? sourceName;

  const aiRecovery = await attemptAiRecovery(recoverableErrors, defaultKennelTag);

  if (aiRecovery.succeeded > 0) {
    for (const result of aiRecovery.results) {
      scrapeResult.events.push(result.recovered);
    }

    // Key cleanup by ParseError object identity. Multi-kennel adapters
    // (HASHREGO Step 2b, SFH3, Phoenix) emit per-section row indexes that
    // can collide on (section, row) tuples, and a single source row can
    // also emit multiple ParseError objects with the same indices. Object
    // identity is the only safe key: we only drop the exact records the
    // recovery results point at.
    const recoveredErrors = new Set(
      aiRecovery.results.map((r) => r.parseError),
    );
    if (scrapeResult.errorDetails?.parse) {
      scrapeResult.errorDetails.parse = scrapeResult.errorDetails.parse.filter(
        (e) => !recoveredErrors.has(e),
      );
    }
    const recoveredErrorPrefixes = aiRecovery.results.map(
      (r) => r.parseError.error,
    );
    const originalErrors = [...scrapeResult.errors];
    scrapeResult.errors = originalErrors.filter(
      (e) => !recoveredErrorPrefixes.some((prefix) => e === prefix || e.startsWith(prefix)),
    );
  }

  scrapeResult.aiRecovery = aiRecovery;
  return aiRecovery;
}

/** Combine scrape + merge errors into a unified ErrorDetails object. */
function buildCombinedErrorDetails(
  scrapeErrorDetails: ErrorDetails | undefined,
  mergeErrorDetails: MergeResult["mergeErrorDetails"],
): { combined: ErrorDetails; hasErrors: boolean } {
  const combined: ErrorDetails = scrapeErrorDetails ? { ...scrapeErrorDetails } : {};
  if (mergeErrorDetails && mergeErrorDetails.length > 0) {
    combined.merge = mergeErrorDetails;
  }
  const hasErrors = hasAnyErrors(combined);
  return { combined, hasErrors };
}

/** Group values by upper-cased external slug, the form adapters report failures in. */
function indexBySlug<T>(links: { slug: string | null; value: T | null }[]): Map<string, T[]> {
  const bySlug = new Map<string, T[]>();
  for (const { slug, value } of links) {
    if (!slug || value === null) continue;
    const key = slug.toUpperCase();
    bySlug.set(key, [...(bySlug.get(key) ?? []), value]);
  }
  return bySlug;
}

/**
 * Map upper-cased external slug → kennelCode for slug-routed adapters (HASHREGO).
 * A slug linked to two kennels is ambiguous, so it is left out and the adapter
 * falls back to its display-name routing for that account.
 */
export function buildKennelCodesBySlug(
  links: { slug: string; kennelCode: string }[],
): Record<string, string> {
  const bySlug: Record<string, string> = {};
  for (const [slug, codes] of indexBySlug(links.map((l) => ({ slug: l.slug, value: l.kennelCode })))) {
    const distinct = new Set(codes);
    if (distinct.size === 1) bySlug[slug] = codes[0];
  }
  return bySlug;
}

/**
 * Decide whether reconcile may run after a paginated fetch, and over which
 * kennels. Returns null to skip it.
 *
 * A failed page only says something about its own kennel, so when the adapter
 * names the kennel behind every failure, the other kennels still reconcile. A
 * failure that can't be pinned to a linked kennel, or a walk that stopped
 * early, skips reconcile for the whole source.
 *
 * Held events (an account whose host name resolves to another kennel) are
 * missing from the scrape the same way. Their accounts sit out, and so does
 * every kennel the held event could already be published under
 * (`heldKennelIds`): otherwise those existing canonical events would look removed.
 */
function resolveReconcileScope(
  pagination: PaginationOutcome | undefined,
  scrapedKennelIds: string[] | undefined,
  kennelIdsBySlug: ReadonlyMap<string, string[]>,
  held?: { events: readonly HeldEvent[]; kennelIds: readonly string[] },
): { kennelIds: string[] | undefined } | null {
  if (pagination?.kennelPagesStopReason) return null;
  const fetchErrors = pagination?.kennelPageFetchErrors ?? 0;
  const failedSlugs = fetchErrors > 0 ? (pagination?.failedKennelSlugs ?? []) : [];
  // Every fetch failure must be pinned to a kennel, or nothing can be narrowed.
  if (failedSlugs.length !== fetchErrors) return null;
  const skippedSlugs = [...failedSlugs, ...(held?.events ?? []).map((h) => h.accountSlug)];
  if (skippedSlugs.length === 0) return { kennelIds: scrapedKennelIds };

  if (!scrapedKennelIds) return null;
  const skippedKennels = skippedSlugs.map((slug) => kennelIdsBySlug.get(slug.toUpperCase()));
  if (skippedKennels.includes(undefined)) return null;

  const excluded = new Set([...skippedKennels.flat(), ...(held?.kennelIds ?? [])]);
  const kennelIds = scrapedKennelIds.filter((id) => !excluded.has(id));
  // With every page failed nothing was read, so don't report a completed reconcile.
  return kennelIds.length > 0 ? { kennelIds } : null;
}

/** Kennel IDs for every tag a held event could already be published under. */
async function resolveHeldKennelIds(heldEvents: readonly HeldEvent[], sourceId: string): Promise<string[]> {
  const tags = [...new Set(heldEvents.flatMap((h) => h.kennelTags))];
  const resolved = await resolveKennelTags(tags, sourceId);
  return resolved.flatMap((r) => (r.kennelId ? [r.kennelId] : []));
}

/**
 * Whether the adapter's "no events is right" can be believed. A Facebook Page
 * with a blank upcoming tab is quiet only if we list no upcoming run from it:
 * reconcile skips an empty scrape, so a run that vanished would otherwise stay
 * on with no alert (#3960). A day's margin leaves out a run being held today.
 */
async function isExpectedZero(source: { id: string; type: string }, scrapeResult: ScrapeResult): Promise<boolean> {
  if (scrapeResult.diagnosticContext?.expectedZero !== true) return false;
  if (source.type !== "FACEBOOK_HOSTED_EVENTS") return true;
  const stillListed = await prisma.event.findFirst({
    where: {
      ...CANONICAL_EVENT_WHERE,
      status: "CONFIRMED",
      date: { gt: new Date(Date.now() + MS_PER_DAY) },
      rawEvents: { some: { sourceId: source.id } },
    },
    select: { id: true },
  });
  return stillListed === null;
}

/** Build the diagnostic context record, including AI recovery metrics. */
function buildDiagnosticContext(
  baseDiagnostics: Record<string, unknown> | undefined,
  aiRecovery: AiRecoverySummary | undefined,
): Record<string, unknown> {
  const diagnosticContext: Record<string, unknown> = baseDiagnostics ? { ...baseDiagnostics } : {};
  if (aiRecovery && aiRecovery.attempted > 0) {
    diagnosticContext.aiRecovery = {
      attempted: aiRecovery.attempted,
      succeeded: aiRecovery.succeeded,
      failed: aiRecovery.failed,
      durationMs: aiRecovery.durationMs,
      recoveredFields: aiRecovery.results.map((r) => ({
        fields: r.fieldsRecovered,
        confidence: r.confidence,
      })),
    };
  }
  return diagnosticContext;
}

/** Audit summary for a source's `silentlySkipPatterns` drops (#1739). */
interface SilentSkipSummary {
  skipped: number;
  /** PII-safe samples: matched field + pattern + date (+ title only for title matches). */
  samples: Array<{ field: string; pattern: string; date: string; title?: string }>;
}

/**
 * Filter `scrapeResult.events` in place, dropping events matched by the
 * source's configured `silentlySkipPatterns` (#1739). Mutating the array here —
 * before `processRawEvents` and `reconcileStaleEvents` — means matched events
 * never become RawEvents, never raise SOURCE_KENNEL_MISMATCH, and aren't seen
 * as "removed from source" by the reconciler. Returns a PII-safe audit summary.
 */
function applySilentSkipPatterns(
  source: { config: unknown; name: string },
  scrapeResult: ScrapeResult,
  sourceId: string,
): SilentSkipSummary {
  const rules = compileSilentSkipRules(
    (source.config as Record<string, unknown> | null)?.silentlySkipPatterns,
  );
  if (rules.length === 0) return { skipped: 0, samples: [] };

  const samples: SilentSkipSummary["samples"] = [];
  let skipped = 0;
  scrapeResult.events = scrapeResult.events.filter((ev) => {
    const hit = matchSilentSkip(ev, rules);
    if (!hit) return true;
    skipped++;
    if (samples.length < 5) {
      // PII hygiene (memory: adapter PII filter): never log a raw location /
      // hares value. Title is safe to surface; for other fields log only the
      // matched field name + pattern.
      samples.push({
        field: hit.field,
        pattern: hit.pattern,
        date: ev.date,
        ...(hit.field === "title" && ev.title ? { title: ev.title } : {}),
      });
    }
    return false;
  });

  if (skipped > 0) {
    console.warn(
      `[scrape] silentlySkipPatterns dropped ${skipped} event(s) for source "${source.name}" (${sourceId})`,
    );
  }
  return { skipped, samples };
}

/** Parameters for the ScrapeLog update after merge completes. */
interface ScrapeLogUpdateParams {
  scrapeLogId: string;
  startedAt: Date;
  scrapeResult: ScrapeResult;
  mergeResult: MergeResult;
  cancelledCount: number;
  fillRates: FieldFillRates;
  combinedErrorDetails: ErrorDetails;
  hasErrorDetails: boolean;
  diagnosticContext: Record<string, unknown>;
  fetchDurationMs: number;
  mergeDurationMs: number;
}

/** Update the ScrapeLog record with full results and quality metrics. */
async function updateScrapeLogWithResults(params: ScrapeLogUpdateParams): Promise<void> {
  const {
    scrapeLogId, startedAt, scrapeResult, mergeResult, cancelledCount,
    fillRates, combinedErrorDetails, hasErrorDetails, diagnosticContext,
    fetchDurationMs, mergeDurationMs,
  } = params;
  const completedAt = new Date();
  const hasErrors = scrapeResult.errors.length > 0;
  await prisma.scrapeLog.update({
    where: { id: scrapeLogId },
    data: {
      status: hasErrors ? "FAILED" : "SUCCESS",
      completedAt,
      durationMs: completedAt.getTime() - startedAt.getTime(),
      eventsFound: scrapeResult.events.length,
      eventsCreated: mergeResult.created,
      eventsUpdated: mergeResult.updated,
      eventsSkipped: mergeResult.skipped,
      eventsCancelled: cancelledCount,
      unmatchedTags: mergeResult.unmatched,
      errors: [...scrapeResult.errors, ...mergeResult.eventErrorMessages],
      fillRateTitle: fillRates.title,
      fillRateLocation: fillRates.location,
      fillRateHares: fillRates.hares,
      fillRateStartTime: fillRates.startTime,
      fillRateRunNumber: fillRates.runNumber,
      structureHash: scrapeResult.structureHash,
      errorDetails: hasErrorDetails
        ? (combinedErrorDetails as unknown as Prisma.InputJsonValue)
        : undefined,
      sampleBlocked: mergeResult.sampleBlocked?.length
        ? (mergeResult.sampleBlocked as unknown as Prisma.InputJsonValue)
        : undefined,
      sampleSkipped: mergeResult.sampleSkipped?.length
        ? (mergeResult.sampleSkipped as unknown as Prisma.InputJsonValue)
        : undefined,
      fetchDurationMs,
      mergeDurationMs,
      diagnosticContext: Object.keys(diagnosticContext).length > 0
        ? (diagnosticContext as unknown as Prisma.InputJsonValue)
        : undefined,
    },
  });
}

/** Run health analysis, update source health, persist alerts, and auto-resolve cleared ones. */
async function runHealthAndAlerts(
  sourceId: string,
  scrapeLogId: string,
  completedAt: Date,
  healthInput: Parameters<typeof analyzeHealth>[2],
): Promise<void> {
  const health = await analyzeHealth(sourceId, scrapeLogId, healthInput);

  await prisma.source.update({
    where: { id: sourceId },
    data: {
      lastScrapeAt: completedAt,
      lastSuccessAt: health.healthStatus !== "FAILING" ? completedAt : undefined,
      healthStatus: health.healthStatus,
    },
  });

  await persistAlerts(sourceId, scrapeLogId, health.alerts);

  // Auto-resolve alerts whose condition has cleared on this scrape
  try {
    const candidateTypes = new Set(health.alerts.map((a) => a.type));
    // UNMATCHED_TAGS only fires for *novel* tags, but persistent unmatched tags
    // mean the condition is still active — don't auto-resolve
    if (healthInput.unmatchedTags.length > 0) {
      candidateTypes.add("UNMATCHED_TAGS");
    }
    if ((healthInput.blockedTags?.length ?? 0) > 0 || (healthInput.heldEvents?.length ?? 0) > 0) {
      candidateTypes.add("SOURCE_KENNEL_MISMATCH");
    }
    await autoResolveCleared(sourceId, candidateTypes, healthInput.scrapeFailed, health.checkedTypes);
  } catch (err) {
    console.error("[auto-resolve] Failed to auto-resolve cleared alerts:", err);
  }
}

/**
 * Scrape a single source: fetch → AI recovery → fill rates → merge → health analysis → alerts → log.
 * Used by both the admin scrape API and the cron endpoint.
 */
export async function scrapeSource(
  sourceId: string,
  options?: {
    days?: number;
    force?: boolean;
    /**
     * Apply reconcile cancellations even if they trip the mass-cancel circuit
     * breaker, the scrape listed no upcoming run for the kennel, or a past run
     * was dropped only after it was held (see `shouldBlockMassCancel`,
     * `hasNoUpcomingCoverage` and `wasListedAfterItsDay` in reconcile.ts).
     * Operator-only escape hatch for a genuine removal; cron scrapes never set it.
     * (`force` is unrelated — it skips reconcile entirely.)
     */
    allowMassCancel?: boolean;
  },
): Promise<ScrapeSourceResult> {
  const force = options?.force ?? false;

  const source = await prisma.source.findUnique({
    where: { id: sourceId },
  });

  if (!source) {
    throw new Error(`Source not found: ${sourceId}`);
  }
  // An archive source holds a backfill's rows and nothing else (onboarding
  // backfill design 6.5). A scrape, and above all a forced one, which
  // hard-deletes the source's RawEvents, would destroy that history.
  if (source.archiveOnly) {
    throw new Error(`Source ${sourceId} is an archive source; archive sources are never scraped`);
  }

  const days = options?.days ?? source.scrapeDays ?? 90;

  // Snapshot config-hash on the ScrapeLog so health checks can detect
  // regime boundaries (#1115). Set at scrape start so even FAILED scrapes
  // preserve which config they ran under.
  const configHash = computeConfigHash(source.config);
  const regimeContext = {
    currentConfigHash: configHash,
    baselineResetAt: source.baselineResetAt ?? undefined,
    scrapeIntervalMs: FREQ_INTERVALS.get(source.scrapeFreq),
  };

  // Create ScrapeLog record
  const startedAt = new Date();
  const scrapeLog = await prisma.scrapeLog.create({
    data: {
      sourceId,
      forced: force,
      configHash,
    },
  });

  // Guard: mark any stale RUNNING logs for this source as FAILED.
  // Handles the case where a previous invocation was hard-killed
  // (Vercel timeout, OOM, deploy) before its catch block could run.
  try {
    const staleCleanup = await prisma.scrapeLog.updateMany({
      where: {
        sourceId,
        status: "RUNNING",
        id: { not: scrapeLog.id },
        startedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) },
      },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errors: ["Marked FAILED by stale-log cleanup (previous process likely timed out)"],
      },
    });
    if (staleCleanup.count > 0) {
      console.warn(`[scrape] Cleaned up ${staleCleanup.count} stale RUNNING log(s) for source ${sourceId}`);
    }
  } catch (cleanupErr) {
    console.error("[scrape] Stale-log cleanup failed:", cleanupErr);
  }

  try {
    // SSRF prevention: validate source URL before any destructive operations.
    // GOOGLE_CALENDAR stores a calendar ID (not a URL) — the adapter constructs
    // the googleapis.com URL itself. STATIC_SCHEDULE and MANUAL have no fetch URL.
    const urlBasedTypes = ["HTML_SCRAPER", "GOOGLE_SHEETS", "ICAL_FEED", "RSS_FEED", "JSON_API", "HASHREGO", "MEETUP"];
    if (urlBasedTypes.includes(source.type)) {
      validateSourceUrl(source.url);
    }

    if (force) {
      await prisma.rawEvent.deleteMany({ where: { sourceId } });
    }

    const adapter = getAdapter(source.type, source.url, source.config as Record<string, unknown> | null);

    // For HASHREGO, the scraped accounts are the SourceKennel externalSlugs
    // (set by the seed's kennelSlugMap). Discovery rows record identity only and
    // are never a fallback: with no slugs the adapter fails loudly instead.
    // Also capture kennel IDs to scope reconciliation to scraped kennels only.
    let kennelSlugs: string[] | undefined;
    let scrapedKennelIds: string[] | undefined;
    let kennelIdsBySlug = new Map<string, string[]>();
    let kennelCodesBySlug: Record<string, string> | undefined;
    if (source.type === "HASHREGO") {
      const sks = await prisma.sourceKennel.findMany({
        where: { sourceId, externalSlug: { not: null } },
        select: { externalSlug: true, kennelId: true, kennel: { select: { kennelCode: true } } },
        orderBy: { externalSlug: "asc" },
      });
      const slugged = sks.filter(
        (sk): sk is typeof sk & { externalSlug: string } => !!sk.externalSlug,
      );
      kennelSlugs = slugged.map((sk) => sk.externalSlug);
      scrapedKennelIds = slugged.map((sk) => sk.kennelId);
      kennelIdsBySlug = indexBySlug(
        slugged.map((sk) => ({ slug: sk.externalSlug, value: sk.kennelId })),
      );
      // R4: route each event by its account, not its host display name.
      kennelCodesBySlug = buildKennelCodesBySlug(
        slugged.map((sk) => ({ slug: sk.externalSlug, kennelCode: sk.kennel.kennelCode })),
      );
    }

    // Config-driven slug-map sources (HashStats) scope their fetch to the
    // kennels named in `config.kennelSlugMap`. Reconcile must be scoped the
    // same way: without this, scrapedKennelIds stays undefined and reconcile
    // evaluates EVERY linked kennel, so a map that omits a linked kennel would
    // let reconcile false-cancel that kennel's sole-source events. HASHREGO is
    // excluded explicitly (not just via `!scrapedKennelIds`) because its block
    // above can legitimately leave scrapedKennelIds undefined — the
    // zero-discoveries fallback path — so a HASHREGO source that also carried a
    // kennelSlugMap must not fall through into this slug-map scoping. (#1771)
    let slugMapScopeMismatch = false;
    if (!scrapedKennelIds && source.type !== "HASHREGO") {
      const slugMap = (source.config as { kennelSlugMap?: Record<string, string> } | null)
        ?.kennelSlugMap;
      if (slugMap && Object.keys(slugMap).length > 0) {
        const mappedCodes = new Set(Object.keys(slugMap));
        const sks = await prisma.sourceKennel.findMany({
          where: { sourceId },
          select: { kennelId: true, kennel: { select: { kennelCode: true } } },
        });
        scrapedKennelIds = sks
          .filter((sk) => mappedCodes.has(sk.kennel.kennelCode))
          .map((sk) => sk.kennelId);
        // Fail closed on scope drift: if the map matched no linked SourceKennel
        // (typo, missing link, stale seed), there is nothing to reconcile. Skip
        // it and surface the mismatch rather than report a clean pass. (#1771)
        if (scrapedKennelIds.length === 0) {
          slugMapScopeMismatch = true;
          console.warn(
            `[scrape] ${source.name}: kennelSlugMap matched no linked SourceKennel rows — ` +
              `skipping reconcile to avoid false cancellations (check seed config/links)`,
          );
        }
      }
    }

    const fetchStart = Date.now();
    const scrapeResult = await adapter.fetch(source, { days, kennelSlugs, kennelCodesBySlug });
    const fetchDurationMs = Date.now() - fetchStart;

    // AI Recovery
    const aiRecovery = await runAiRecovery(scrapeResult, source.name);

    // Silently drop known source pollution (#1739) — admin notes, "no run"
    // holiday rows, sister-kennel events with their own source — BEFORE events
    // become RawEvents and BEFORE the reconciler sees them. No
    // SOURCE_KENNEL_MISMATCH alert is raised; the drops are audited in the
    // scrape diagnostics below (PII-safe: field + title + date only, never the
    // raw location/hares value).
    const silentSkip = applySilentSkipPatterns(source, scrapeResult, sourceId);

    const fillRates = computeFillRates(scrapeResult.events);

    const mergeStart = Date.now();
    const mergeResult = await processRawEvents(sourceId, scrapeResult.events);
    const mergeDurationMs = Date.now() - mergeStart;

    // Reconcile stale events (scope to scraped kennels for partial-scrape adapters)
    let cancelledCount = 0;
    let emptiedEntries = { cleared: 0, restored: 0 };
    let reconcileContext: Record<string, unknown> | undefined;
    let reconcileEvaluated = false;
    let reconcileSuppressedKennels: string[] = [];
    let keptUpcomingKennels: string[] | undefined;
    let upcomingListedKennels: string[] | undefined;
    let massCancelBlocked: { wouldCancel: number; candidatesExamined: number } | undefined;
    let reconcileCandidatesExamined: number | undefined;
    const heldEvents = scrapeResult.heldEvents ?? [];
    const heldKennelIds = heldEvents.length > 0
      ? await resolveHeldKennelIds(heldEvents, sourceId)
      : [];
    const reconcileScope = resolveReconcileScope(
      scrapeResult.pagination, scrapedKennelIds, kennelIdsBySlug, { events: heldEvents, kennelIds: heldKennelIds },
    );
    // A zero-event scrape normally skips reconcile (an empty page is far more
    // often breakage than a real "everything was removed"). allowMassCancel is
    // the operator saying the removal is genuine, so it opts the empty case in.
    // So does a run the source marks cancelled, but for that run alone: the
    // pass then says nothing about the rest, so it must not clear their alerts.
    const { cancelledRuns } = scrapeResult;
    const fullReconcile = scrapeResult.events.length > 0 || options?.allowMassCancel === true;
    if (
      !force &&
      (fullReconcile || !!cancelledRuns?.length) &&
      scrapeResult.errors.length === 0 &&
      reconcileScope &&
      !slugMapScopeMismatch
    ) {
      const upcomingOnly =
        (source.config as Record<string, unknown> | null)?.upcomingOnly === true;
      const reconciled = await reconcileStaleEvents(
        sourceId,
        scrapeResult.events,
        days,
        reconcileScope.kennelIds,
        upcomingOnly,
        {
          allowMassCancel: options?.allowMassCancel === true, cancelledRuns,
          keepPastListed: source.type !== "STATIC_SCHEDULE",
          calledOffRuns: mergeResult.calledOffRuns,
          listedRuns: mergeResult.listedRuns,
        },
      );
      massCancelBlocked = reconciled.massCancelBlocked;
      reconcileEvaluated = fullReconcile;
      reconcileCandidatesExamined = reconciled.candidatesExamined;
      keptUpcomingKennels = reconciled.keptUpcomingKennels;
      upcomingListedKennels = reconciled.upcomingListedKennels;
      if (massCancelBlocked) {
        console.warn(
          `[scrape] Mass-cancel circuit breaker tripped for source "${source.name}" (${sourceId}): ` +
          `reconcile wanted to cancel ${massCancelBlocked.wouldCancel} of ` +
          `${massCancelBlocked.candidatesExamined} in-window events; nothing was cancelled. ` +
          `Fix the adapter/config, or re-scrape with allowMassCancel if the removal is genuine.`,
        );
      }
      const { cancelledEventIds: _, ...reconDiag } = reconciled;
      cancelledCount = reconciled.cancelled;
      // Events reconcile keeps can still show a listing that has moved away. A
      // tripped breaker means this listing can't be trusted. Non-blocking: merge
      // and reconcile have already committed.
      let departedRebuilt = 0;
      if (fullReconcile && !massCancelBlocked) {
        try {
          departedRebuilt = await rebuildDepartedListings({
            sourceId,
            sourceType: source.type,
            trustLevel: source.trustLevel,
            scrapedEvents: scrapeResult.events,
            listedOutsideWindow: scrapeResult.listedOutsideWindow,
          });
        } catch (err) {
          console.error(
            `[scrape] departed-listing rebuild failed for ${sourceId}:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
      if (fullReconcile && !massCancelBlocked) {
        try {
          emptiedEntries = await settleEmptiedEntries({
            sourceId,
            sourceType: source.type,
            trustLevel: source.trustLevel,
            scrapedEvents: scrapeResult.events,
          });
        } catch (err) {
          console.error(
            `[scrape] emptied-entry pass failed for ${sourceId}:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
      reconcileContext = {
        ...reconDiag,
        ...(departedRebuilt > 0 ? { departedRebuilt } : {}),
        ...(emptiedEntries.cleared + emptiedEntries.restored > 0 ? { emptiedEntries } : {}),
      };
      if (reconciled.cancelled > 5) {
        console.warn(
          `[scrape] High cancellation count: ${reconciled.cancelled} events cancelled ` +
          `for source "${source.name}" (${sourceId}). ` +
          `Scope: ${reconciled.kennelsInScope}/${reconciled.totalLinkedKennels} kennels.`,
        );
      }
      // Operator-facing signal is the RECONCILE_SUPPRESSED health alert; log is a triage breadcrumb.
      reconcileSuppressedKennels = reconciled.kennelsSuppressedForBadDate;
      if (reconcileSuppressedKennels.length > 0) {
        console.info(
          `[scrape] Reconcile cancellations suppressed for ${reconcileSuppressedKennels.length} kennel(s) ` +
          `in source "${source.name}" (${sourceId}) due to unparseable dates: ` +
          `${reconcileSuppressedKennels.join(", ")}. ` +
          `Stale CONFIRMED events in these kennels will not be cancelled until the adapter emits valid dates.`,
        );
      }
    }

    // A cancellation above can leave a live run under a cancelled series parent,
    // where no listing shows it. Runs even when reconcile was skipped: merge can
    // re-list a day whose parent an earlier scrape cancelled. Non-blocking.
    let brokenSeriesReleased = 0;
    try {
      brokenSeriesReleased = await releaseBrokenSeries(prisma, {
        kennel: { sources: { some: { sourceId } } },
      });
    } catch (err) {
      console.error(
        `[scrape] series release failed for ${sourceId}:`,
        err instanceof Error ? err.message : err,
      );
    }

    const allErrors = [...scrapeResult.errors, ...mergeResult.eventErrorMessages];
    const { combined: combinedErrorDetails, hasErrors: hasErrorDetails } =
      buildCombinedErrorDetails(scrapeResult.errorDetails, mergeResult.mergeErrorDetails);
    const diagnosticContext = buildDiagnosticContext(scrapeResult.diagnosticContext, aiRecovery);
    diagnosticContext.scrapeDays = days;
    if (reconcileContext) diagnosticContext.reconciliation = reconcileContext;
    if (slugMapScopeMismatch) diagnosticContext.slugMapScopeMismatch = true;
    if (mergeResult.restored > 0) diagnosticContext.eventsRestored = mergeResult.restored;
    if (brokenSeriesReleased > 0) diagnosticContext.brokenSeriesReleased = brokenSeriesReleased;
    if (silentSkip.skipped > 0) diagnosticContext.silentlySkipped = silentSkip;
    if ((mergeResult.archiveCutoffDropped ?? 0) + (mergeResult.archiveCorrectionSkipped ?? 0) > 0) {
      // Rows dropped by a kennel's archive cutoff (design 6.5), for the digest.
      diagnosticContext.archiveCutoff = {
        dropped: mergeResult.archiveCutoffDropped ?? 0,
        correctionSkipped: mergeResult.archiveCorrectionSkipped ?? 0,
        byKennel: mergeResult.archiveDropsByKennel ?? {},
      };
    }

    await updateScrapeLogWithResults({
      scrapeLogId: scrapeLog.id, startedAt, scrapeResult, mergeResult,
      cancelledCount, fillRates, combinedErrorDetails, hasErrorDetails,
      diagnosticContext, fetchDurationMs, mergeDurationMs,
    });

    const completedAt = new Date();
    await runHealthAndAlerts(sourceId, scrapeLog.id, completedAt, {
      eventsFound: scrapeResult.events.length,
      scrapeFailed: scrapeResult.errors.length > 0,
      errors: allErrors,
      unmatchedTags: mergeResult.unmatched,
      blockedTags: mergeResult.blockedTags,
      heldEvents: scrapeResult.heldEvents,
      skippedAllDayRuns: scrapeResult.skippedAllDayRuns,
      fillRates,
      structureHash: scrapeResult.structureHash,
      aiRecovery: aiRecovery && aiRecovery.attempted > 0
        ? { attempted: aiRecovery.attempted, succeeded: aiRecovery.succeeded, failed: aiRecovery.failed }
        : undefined,
      cancelledCount,
      reconcileCandidatesExamined,
      massCancelBlocked,
      reconcileEvaluated,
      reconcileSuppressedKennels,
      keptUpcomingKennels,
      upcomingListedKennels,
      // Adapter-declared expected-empty scrape (e.g. seasonal STATIC_SCHEDULE
      // off-season window) — suppresses the zero-event anomaly alert (#2557).
      expectedZero: await isExpectedZero(source, scrapeResult),
      ...regimeContext,
    });

    // Refresh the cached schedule-only flags and kennel evidence this scrape
    // may have changed. Flags first: evidence reads them. Non-blocking.
    try {
      // A forced scrape deleted this source's older RawEvents, so an event it
      // didn't return again is outside the since-scope: refresh every flag.
      await refreshScheduleOnlyFlags(force ? "all" : { sourceId, since: startedAt });
      const links = await prisma.sourceKennel.findMany({
        where: { sourceId },
        select: { kennelId: true },
      });
      await refreshKennelEvidence([...new Set(links.map((l) => l.kennelId))]);
    } catch (err) {
      console.error(
        `[scrape] kennel evidence refresh failed for ${sourceId}:`,
        err instanceof Error ? err.message : err,
      );
    }

    // Post-merge housekeeping is best-effort: a Next.js request-scope error
    // here must not roll back an already-persisted scrape. The Hareline
    // cache has a natural TTL and other mutation paths also invalidate it.
    const logHousekeepingError = (op: string, err: unknown) => {
      console.error(`[scrape] post-merge ${op} failed for ${sourceId}:`, err);
    };

    // IndexNow ping deferred via `after()` so it runs post-response.
    if (mergeResult.createdEventIds.length > 0) {
      try {
        const baseUrl = getCanonicalSiteUrl();
        const urls = mergeResult.createdEventIds.map((id) => `${baseUrl}/hareline/${id}`);
        after(() => pingIndexNow(urls));
      } catch (err) {
        logHousekeepingError("IndexNow ping", err);
      }
    }

    // Bust the Hareline `unstable_cache` only when something actually changed.
    // safeRevalidateTag handles the E263 "outside request scope" case for CLI
    // callers; the outer try/catch keeps the rest of the call best-effort so
    // an unexpected revalidation failure can't roll back a successful scrape.
    if (mergeResult.created + mergeResult.updated + cancelledCount + mergeResult.restored + brokenSeriesReleased
      + emptiedEntries.cleared + emptiedEntries.restored > 0) {
      try {
        safeRevalidateTag(HARELINE_EVENTS_TAG, { expire: 0 });
      } catch (err) {
        logHousekeepingError(`revalidateTag(${HARELINE_EVENTS_TAG})`, err);
      }
    }

    return {
      success: true,
      scrapeLogId: scrapeLog.id,
      forced: force,
      eventsFound: scrapeResult.events.length,
      created: mergeResult.created,
      updated: mergeResult.updated,
      skipped: mergeResult.skipped,
      blocked: mergeResult.blocked,
      cancelled: cancelledCount,
      restored: mergeResult.restored,
      unmatched: mergeResult.unmatched,
      blockedTags: mergeResult.blockedTags,
      errors: allErrors,
      aiRecovery,
    };
  } catch (err) {
    const completedAt = new Date();
    const errorMsg = err instanceof Error ? err.message : String(err);
    await prisma.scrapeLog.update({
      where: { id: scrapeLog.id },
      data: {
        status: "FAILED",
        completedAt,
        durationMs: completedAt.getTime() - startedAt.getTime(),
        errors: [errorMsg],
        errorDetails: {
          fetch: [{ message: errorMsg }],
        } as unknown as Prisma.InputJsonValue,
      },
    });

    await runHealthAndAlerts(sourceId, scrapeLog.id, completedAt, {
      eventsFound: 0,
      scrapeFailed: true,
      errors: [errorMsg],
      unmatchedTags: [],
      fillRates: { title: 0, location: 0, hares: 0, startTime: 0, runNumber: 0 },
      ...regimeContext,
    });

    return {
      success: false,
      scrapeLogId: scrapeLog.id,
      forced: force,
      eventsFound: 0,
      created: 0,
      updated: 0,
      skipped: 0,
      blocked: 0,
      cancelled: 0,
      restored: 0,
      unmatched: [],
      blockedTags: [],
      errors: [errorMsg],
    };
  }
}
