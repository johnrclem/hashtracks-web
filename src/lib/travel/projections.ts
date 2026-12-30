/**
 * Travel Mode Projection Engine
 *
 * Given a set of ScheduleRules and a date window, generates projected trails
 * with confidence scoring and human-readable explanations.
 *
 * Key contract:
 * - HIGH/MEDIUM rules → parseRRule + generateOccurrences → specific dates
 * - LOW rules (CADENCE sentinels, FREQ=LUNAR) → "possible activity" with date=null
 * - The engine NEVER calls parseRRule on LOW-confidence rules
 *
 * Reuses parseRRule() and generateOccurrences() from the STATIC_SCHEDULE adapter
 * for date generation — no new RRULE implementation.
 */

import {
  parseRRule,
  generateOccurrences,
} from "@/adapters/static-schedule/adapter";
import { formatTime, ordinal, timeToMinutes } from "@/lib/format";
import {
  isWithinSeason,
  windowOverlapsSeason,
  formatSeasonHint,
} from "@/lib/schedule-season";
import { utcMidnightMs } from "@/lib/date";
import type { ScheduleConfidence } from "@/generated/prisma/client";

// ============================================================================
// Types
// ============================================================================

export interface ScheduleRuleInput {
  id: string;
  kennelId: string;
  rrule: string;
  anchorDate: string | null;
  startTime: string | null;
  confidence: ScheduleConfidence;
  notes: string | null;
  // #1390: multi-cadence seasonality. When `validFrom`/`validUntil` are set,
  // the projection engine emits dates only inside that MM-DD window (with
  // wrap-around support for winter spans). `label` becomes part of the
  // explanation so the user sees e.g. "Wednesdays at 6:30 PM (Summer)" on a
  // July search, not just "Wednesdays at 6:30 PM".
  label: string | null;
  validFrom: string | null;
  validUntil: string | null;
}

export interface KennelContext {
  id: string;
  shortName: string;
  scheduleDayOfWeek: string | null;
  scheduleTime: string | null;
  scheduleFrequency: string | null;
  /** Later of the kennel's lastRunSeenAt and lastConfirmedAt; null when neither is set. */
  lastEvidenceAt: Date | null;
}

/** Days without evidence after which a kennel reads as inactive. */
const INACTIVITY_DAYS = 90;

/**
 * The inactivity rule: evidence older than 90 days. Null evidence (never seen)
 * is no signal, so it is never inactive (Ruling 21). Shared by the projection
 * downgrade (`scoreConfidence`) and Travel's generated-run rows.
 */
export function isKennelInactive(lastEvidenceAt: Date | null, now: number): boolean {
  return lastEvidenceAt !== null && now - lastEvidenceAt.getTime() > INACTIVITY_DAYS * 24 * 60 * 60 * 1000;
}

/** The later of a kennel's last real run seen and its last admin confirmation. */
export function latestEvidenceAt(k: {
  lastRunSeenAt: Date | null;
  lastConfirmedAt: Date | null;
}): Date | null {
  if (k.lastRunSeenAt && k.lastConfirmedAt) {
    return k.lastRunSeenAt > k.lastConfirmedAt ? k.lastRunSeenAt : k.lastConfirmedAt;
  }
  return k.lastRunSeenAt ?? k.lastConfirmedAt;
}

export interface ConfirmedEventRef {
  /** The kennel the confirmed event renders under. May be a CO-HOST pivot
   *  kennel (set by the caller via `matchedNearbyKennelIds` in search.ts),
   *  not necessarily the event's primary `kennelId` — so dedup suppresses
   *  projections for the kennel the card actually shows under. */
  kennelId: string;
  date: Date; // UTC noon
  startTime?: string | null;
}

export interface ProjectedTrail {
  kennelId: string;
  date: Date | null;       // UTC noon; null for LOW-confidence "possible activity"
  startTime: string | null;
  confidence: "high" | "medium" | "low";
  scheduleRuleId: string;
  explanation: string;
  evidenceWindow: string;
}

export interface EvidenceTimeline {
  weeks: boolean[];    // 12 entries, true if that week had ≥1 confirmed event
  totalEvents: number;
}

// ============================================================================
// Day name lookups (for human-readable explanations)
// ============================================================================

const RRULE_DAY_TO_NAME: Record<string, string> = {
  SU: "Sunday", MO: "Monday", TU: "Tuesday", WE: "Wednesday",
  TH: "Thursday", FR: "Friday", SA: "Saturday",
};

// "last" is RRULE's special nth value (-1) — handled out-of-band in
// nthLabel() so the lookup table can stay typed as Record<number, string>.
// Previously had `"-1": "last"` as a stringy key, which TS coerced silently
// but failed lookups via numeric index — `NTH_LABELS[-1]` returned undefined.
const NTH_LABELS: Record<number, string> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
};

function nthLabel(n: number): string {
  if (n === -1) return "last";
  return NTH_LABELS[n] ?? `${n}th`;
}

// ============================================================================
// Core projection
// ============================================================================

/**
 * Standard "possible activity" projection — used for LOW-confidence rules,
 * unanchored interval rules that drift, and unparseable RRULEs.
 */
function projectAsLowConfidence(rule: ScheduleRuleInput): ProjectedTrail {
  return {
    kennelId: rule.kennelId,
    date: null,
    startTime: rule.startTime,
    confidence: "low",
    scheduleRuleId: rule.id,
    explanation: generateExplanationFromRule(rule),
    evidenceWindow: "",
  };
}

/**
 * Date-specific projection for a HIGH/MEDIUM rule. May still demote to a
 * single low-confidence record if the rule has an interval > 1 without an
 * anchor (drift hazard), or fail back to low if parseRRule throws.
 */
function projectScheduledRule(
  rule: ScheduleRuleInput,
  windowStart: Date,
  windowEnd: Date,
): ProjectedTrail[] {
  try {
    const parsed = parseRRule(rule.rrule!);

    // Interval-based rules without an anchor produce unstable dates that
    // shift with the search window; demote to possible activity. The
    // backfill already filters these, but defense in depth.
    if (parsed.interval > 1 && !rule.anchorDate) {
      return [projectAsLowConfidence(rule)];
    }

    const dateStrings = generateOccurrences(
      parsed,
      windowStart,
      windowEnd,
      rule.anchorDate ?? undefined,
    );
    const explanation = generateExplanationFromRule(rule, parsed);
    const confidence = rule.confidence === "HIGH" ? "high" : "medium";
    const evidenceWindow = rule.confidence === "HIGH"
      ? "Based on a known schedule source"
      : "Based on known schedule pattern";

    // #1390: seasonal gating. When the rule carries `validFrom`/`validUntil`
    // MM-DD anchors, drop any generated date that falls outside the season
    // (with wrap-around support for winter spans). Without this, a July search
    // would project Hockessin's winter-Saturday cadence as well as its
    // summer-Wednesday cadence, double-listing the kennel with the wrong
    // season's run text. We materialize the Date once, filter, then map — vs.
    // the previous filter→map which built `new Date(dateStr + "T12:00:00Z")`
    // twice per occurrence.
    const hasSeasonality = !!(rule.validFrom || rule.validUntil);
    return dateStrings
      .map((dateStr) => new Date(dateStr + "T12:00:00Z"))
      .filter(
        (date) =>
          !hasSeasonality ||
          isWithinSeason(date, rule.validFrom, rule.validUntil),
      )
      .map((date) => ({
        kennelId: rule.kennelId,
        date,
        startTime: rule.startTime,
        confidence,
        scheduleRuleId: rule.id,
        explanation,
        evidenceWindow,
      }));
  } catch {
    // Unparseable rrule — surface as possible activity rather than crashing.
    return [projectAsLowConfidence(rule)];
  }
}

/**
 * Generate projected trails from schedule rules for a date window.
 *
 * HIGH/MEDIUM rules produce date-specific projections via the RRULE engine.
 * LOW rules produce a single "possible activity" entry with `date: null`.
 *
 * By default overlapping projections (same kennel/date/time from several rules) collapse to
 * the highest BASE confidence. Callers that re-score per rule (the agreement gate can demote
 * the base winner below a sibling rule) pass `{ dedupe: false }`, score every projection, then
 * call `selectBestProjections` on the scored list.
 */
export function projectTrails(
  rules: ScheduleRuleInput[],
  windowStart: Date,
  windowEnd: Date,
  { dedupe = true }: { dedupe?: boolean } = {},
): ProjectedTrail[] {
  const results: ProjectedTrail[] = [];
  for (const rule of rules) {
    if (!rule.rrule) continue;
    // #1390 (Codex review): rule-level season gate. Without this, LOW-confidence
    // rules (CADENCE sentinels, interval-without-anchor demotions, parse-error
    // fallbacks) emit a date-null "possible activity" entry regardless of
    // season — so a winter-only biweekly-without-anchor would show up as
    // possible in a July search. Gating at the rule level catches every path
    // before any ProjectedTrail is emitted.
    if (!windowOverlapsSeason(windowStart, windowEnd, rule.validFrom, rule.validUntil)) {
      continue;
    }
    if (rule.confidence === "LOW") {
      results.push(projectAsLowConfidence(rule));
    } else {
      results.push(...projectScheduledRule(rule, windowStart, windowEnd));
    }
  }

  return dedupe ? selectBestProjections(results) : results;
}

/**
 * Keep the highest-confidence projection per (kennelId, date, startTime) — e.g. STATIC_SCHEDULE
 * + SEED_DATA rules both producing "Saturday" — so Travel never shows duplicate cards for one
 * trail, then sort: dated results first (by date asc), then null-date results.
 */
export function selectBestProjections<T extends ProjectedTrail>(projections: T[]): T[] {
  return deduplicateProjectionsByKennelDate(projections).sort((a, b) => {
    if (a.date && b.date) return a.date.getTime() - b.date.getTime();
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return 0;
  });
}

const CONFIDENCE_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

/**
 * When multiple rules produce projections for the same kennel+date+time, keep
 * only the highest-confidence one. Uses (kennelId, date, startTime) as the dedup
 * key so legitimate same-day double trails (e.g., morning and evening runs) are
 * preserved. Null-date entries (possible activity) are deduped by kennelId alone.
 */
function deduplicateProjectionsByKennelDate<T extends ProjectedTrail>(projections: T[]): T[] {
  const best = new Map<string, T>();
  for (const proj of projections) {
    // KNOWN LIMITATION: all date-null ("possible activity") projections for a
    // kennel share the `__possible__` key, so a kennel with TWO distinct LOW
    // sentinels (e.g. CADENCE=BIWEEKLY;BYDAY=SA + CADENCE=MONTHLY;BYDAY=SU)
    // collapses to one blurb (first by confidence/insertion order). No seeded
    // kennel hits this today (mixed-cadence kennels carry one LOW sentinel); if
    // that changes, widen the null-date key (e.g. include the rrule) so distinct
    // occasional days each surface.
    const key = proj.date
      ? `${kennelDateKey(proj.kennelId, proj.date)}:${proj.startTime ?? ""}`
      : `${proj.kennelId}:__possible__`;
    const existing = best.get(key);
    if (!existing || (CONFIDENCE_RANK[proj.confidence] ?? 0) > (CONFIDENCE_RANK[existing.confidence] ?? 0)) {
      best.set(key, proj);
    }
  }
  return [...best.values()];
}

// ============================================================================
// Confidence scoring
// ============================================================================

/**
 * Refine the base confidence of a projected trail using kennel activity signals.
 *
 * Scoring inputs (per PRD §10.3):
 * - Base confidence from ScheduleRule
 * - Historical consistency: confirmed event count in last 90 days
 * - Kennel activity: lastEvidenceAt recency
 * - Rule validation recency: lastValidatedAt on the rule
 * - Rule agreement: the rule's own hit rate against independent events over the
 *   last 12 weeks (`applyAgreementGate`) — optional; omitted ⇒ gate abstains
 *
 * Returns the final confidence level. Can upgrade MEDIUM→HIGH or degrade
 * MEDIUM→LOW / HIGH→MEDIUM based on evidence.
 */
export function scoreConfidence(
  baseConfidence: ConfidenceTier,
  kennel: KennelContext,
  confirmedEventCount: number,
  lastValidatedAt: Date | null,
  // Reference "now" in epoch ms. Defaults to the wall clock so production
  // callers are unaffected; the prediction-evaluation harness injects a past
  // reference date to backtest the model as-of that point in time.
  now: number = Date.now(),
  agreement?: RuleAgreement | null,
): ConfidenceTier {
  // LOW is terminal — never upgrade possible-activity rules
  if (baseConfidence === "low") return "low";

  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  const ONE_EIGHTY_DAYS_MS = 180 * 24 * 60 * 60 * 1000;

  // Explicitly typed to allow degradation to "low" in extreme cases
  let score: ConfidenceTier = baseConfidence;

  // Boost MEDIUM → HIGH if strong evidence
  if (
    score === "medium" &&
    confirmedEventCount >= 3 &&
    lastValidatedAt &&
    now - lastValidatedAt.getTime() < THIRTY_DAYS_MS
  ) {
    score = "high";
  }

  // Degrade if rule validation is stale
  if (lastValidatedAt && now - lastValidatedAt.getTime() > ONE_EIGHTY_DAYS_MS) {
    if (score === "high") score = "medium";
    // Don't degrade MEDIUM→LOW just for stale validation — it still has a parseable pattern
  }

  // Degrade if kennel appears inactive
  if (isKennelInactive(kennel.lastEvidenceAt, now)) {
    if (score === "high") score = "medium";
  }

  // The rule's own recent track record against independent history (see applyAgreementGate).
  score = applyAgreementGate(score, agreement);

  // PRD §Confidence Model: Medium requires ≥1 evidence event.
  if (score === "medium" && confirmedEventCount === 0) score = "low";

  return score;
}

// ============================================================================
// Rule agreement (evidence gate)
// ============================================================================
//
// Re-ranks a dated rule by its own track record: how often its projected dates over the last
// 12 weeks matched the kennel's INDEPENDENT (non-STATIC_SCHEDULE) events. Rule provenance alone
// (STATIC_SCHEDULE source, seed `scheduleRules`) proved a poor accuracy signal. Thin evidence ⇒
// the gate abstains, so kennels with only a static schedule keep their base tier.

export type ConfidenceTier = "high" | "medium" | "low";

/** Prediction-scoring tolerances, shared with the prospective ledger (prediction-ledger.ts). */
export const PREDICTION_MATCH_TOL_DAYS = 1; // a run within ±1d of the date is a HIT
export const PREDICTION_OBSERVE_TOL_DAYS = 14; // any run within ±14d means the date was observed

const AGREEMENT_WINDOW_DAYS = 84;
/** How far back a caller must load independent events for `measureRuleAgreement`. */
export const AGREEMENT_LOOKBACK_DAYS = AGREEMENT_WINDOW_DAYS + PREDICTION_OBSERVE_TOL_DAYS + 1;
const AGREEMENT_MIN_OBSERVED = 4;
const AGREEMENT_DEMOTE_HIGH_BELOW = 0.75;
const AGREEMENT_DEMOTE_MEDIUM_BELOW = 0.5;
const AGREEMENT_PROMOTE_AT = 0.9;
const AGREEMENT_PROMOTE_MIN_OBSERVED = 6;

/** How a rule's recent projected dates fared against independent events. */
export interface RuleAgreement {
  /** Past projected dates with an independent event within ±PREDICTION_OBSERVE_TOL_DAYS. */
  observed: number;
  /** …of which an independent event landed within ±PREDICTION_MATCH_TOL_DAYS. */
  hits: number;
}

/**
 * Replay one dated rule over the AGREEMENT_WINDOW_DAYS before `now` and score it against
 * independent events. Only events strictly before `now` count, so an as-of backtest can pass a
 * full event list without leaking the future. LOW rules project no dates ⇒ `{0, 0}`.
 */
export function measureRuleAgreement(
  rule: ScheduleRuleInput,
  independentEvents: readonly { date: Date }[],
  now: Date,
): RuleAgreement {
  const today = utcMidnightMs(now);
  const windowStart = new Date(today - AGREEMENT_WINDOW_DAYS * DAY_MS);
  const predicted = new Set<number>();
  // End 1 ms before today's midnight: occurrences are dated at UTC noon and the window end is
  // inclusive, so ending at yesterday's midnight would drop yesterday's run.
  for (const p of projectTrails([rule], windowStart, new Date(today - 1))) {
    if (p.date) predicted.add(utcMidnightMs(p.date));
  }
  if (predicted.size === 0) return { observed: 0, hits: 0 };

  const earliest = windowStart.getTime() - PREDICTION_OBSERVE_TOL_DAYS * DAY_MS;
  const actual = independentEvents.map((e) => utcMidnightMs(e.date)).filter((t) => t >= earliest && t < today);

  let observed = 0;
  let hits = 0;
  for (const p of predicted) {
    let nearest = Infinity;
    for (const t of actual) nearest = Math.min(nearest, Math.abs(t - p) / DAY_MS);
    if (nearest <= PREDICTION_OBSERVE_TOL_DAYS) observed++;
    if (nearest <= PREDICTION_MATCH_TOL_DAYS) hits++;
  }
  return { observed, hits };
}

/**
 * Agreement for every dated (HIGH/MEDIUM) rule whose kennel has independent events, keyed by
 * rule id. `independentEventsFor` must return only independent (non-STATIC_SCHEDULE) events —
 * a rule's own STATIC_SCHEDULE-generated events always agree (circular).
 */
export function buildRuleAgreementMap(
  rules: readonly ScheduleRuleInput[],
  independentEventsFor: (kennelId: string) => readonly { date: Date }[] | undefined,
  now: Date,
): Map<string, RuleAgreement> {
  const out = new Map<string, RuleAgreement>();
  for (const rule of rules) {
    if (rule.confidence === "LOW") continue;
    const events = independentEventsFor(rule.kennelId);
    if (events?.length) out.set(rule.id, measureRuleAgreement(rule, events, now));
  }
  return out;
}

/** Re-rank a scored tier by the rule's agreement (abstains on thin evidence). */
export function applyAgreementGate(
  score: ConfidenceTier,
  agreement: RuleAgreement | null | undefined,
): ConfidenceTier {
  if (score === "low" || !agreement || agreement.observed < AGREEMENT_MIN_OBSERVED) return score;
  const rate = agreement.hits / agreement.observed;
  if (rate < AGREEMENT_DEMOTE_MEDIUM_BELOW) return "low";
  if (score === "high") return rate < AGREEMENT_DEMOTE_HIGH_BELOW ? "medium" : "high";
  if (rate >= AGREEMENT_PROMOTE_AT && agreement.observed >= AGREEMENT_PROMOTE_MIN_OBSERVED) return "high";
  return "medium";
}

// ============================================================================
// Deduplication
// ============================================================================

/** A confirmed run this close to a projected time is that run. */
const SAME_RUN_WINDOW_MINUTES = 120;

/**
 * Remove projected trails where a CONFIRMED event already exists for the
 * same kennel.
 *
 * Two granularities:
 *   - DATED projections (HIGH/MEDIUM, and LOW projections that carry a date):
 *     a confirmed run on the same kennel and date removes the projected time
 *     nearest to it, plus any other within `SAME_RUN_WINDOW_MINUTES`. A rule's
 *     time is only the usual one, so a run that starts later, or has moved to
 *     lunchtime for a holiday, is still that run. So with one projected time
 *     that day, any confirmed run removes it. A second rule further from every
 *     confirmed run keeps its projection (a morning run doesn't hide the
 *     evening one). Without a time on either side, the date alone decides.
 *   - CADENCE projections (`date: null` — e.g. "Full moon schedule",
 *     biweekly/monthly sentinels): these are a vague "this kennel usually
 *     runs" hint with no specific occurrence, so suppress them whenever the
 *     kennel has ANY confirmed event in the window. A concrete confirmed run
 *     makes the hint redundant (e.g. a confirmed Strawberry Moon GGFM run
 *     should hide the "GGFM — Full moon schedule" possible).
 *
 * Only deduplicates against events with status=CONFIRMED (not TENTATIVE).
 */
export function deduplicateAgainstConfirmed(
  projections: ProjectedTrail[],
  confirmedEvents: ConfirmedEventRef[],
): ProjectedTrail[] {
  // Confirmed start times per kennel+date; `null` for a run with no time.
  const confirmedTimes = new Map<string, (number | null)[]>();
  // Kennel-level set: any kennel with ≥1 confirmed event in the window, used to
  // suppress its dateless cadence projections.
  const confirmedKennelIds = new Set<string>();
  for (const evt of confirmedEvents) {
    confirmedKennelIds.add(evt.kennelId);
    pushTo(confirmedTimes, kennelDateKey(evt.kennelId, evt.date), timeToMinutes(evt.startTime ?? ""));
  }

  const projectedTimes = new Map<string, number[]>();
  for (const proj of projections) {
    if (!proj.date) continue;
    const key = kennelDateKey(proj.kennelId, proj.date);
    if (!confirmedTimes.has(key)) continue;
    const time = timeToMinutes(proj.startTime ?? "");
    if (time !== null) pushTo(projectedTimes, key, time);
  }

  return projections.filter((proj) => {
    // Cadence sentinel (no specific date): redundant once the kennel has a
    // concrete confirmed run anywhere in the window.
    if (!proj.date) return !confirmedKennelIds.has(proj.kennelId);
    const key = kennelDateKey(proj.kennelId, proj.date);
    const confirmed = confirmedTimes.get(key);
    if (!confirmed) return true;

    const time = timeToMinutes(proj.startTime ?? "");
    if (time === null) return false;
    const slots = projectedTimes.get(key)!;
    return !confirmed.some((run) => {
      if (run === null) return true;
      // One nearest slot; on a tie the earlier one.
      const nearest = slots.reduce((best, slot) => {
        const closer = Math.abs(slot - run) - Math.abs(best - run);
        return closer < 0 || (closer === 0 && slot < best) ? slot : best;
      }, slots[0]);
      return time === nearest || Math.abs(time - run) <= SAME_RUN_WINDOW_MINUTES;
    });
  });
}

function kennelDateKey(kennelId: string, date: Date): string {
  return `${kennelId}:${date.toISOString().slice(0, 10)}`;
}

function pushTo<V>(map: Map<string, V[]>, key: string, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

// ============================================================================
// Evidence timeline
// ============================================================================

/**
 * Build a 12-week evidence timeline for a kennel, showing which weeks
 * had at least one confirmed event. Used by the EvidenceTimeline UI component.
 *
 * @param events - Confirmed events for this kennel over the last 12 weeks
 *                 (pre-filtered by the caller from a batched query).
 * @param referenceDate - "Now" reference for computing the 12-week window.
 *                        Defaults to Date.now(). Exposed for testing.
 */
export function buildEvidenceTimeline(
  events: { date: Date }[],
  referenceDate: Date = new Date(),
): EvidenceTimeline {
  const TWELVE_WEEKS_MS = 12 * 7 * 24 * 60 * 60 * 1000;
  const windowStart = new Date(referenceDate.getTime() - TWELVE_WEEKS_MS);

  const weeks: boolean[] = new Array(12).fill(false);

  let totalEvents = 0;
  for (const evt of events) {
    const eventTime = evt.date.getTime();
    if (eventTime < windowStart.getTime() || eventTime > referenceDate.getTime()) continue;

    totalEvents++;
    // Compute which week bucket this event falls into (0 = oldest, 11 = most recent)
    const msIntoWindow = eventTime - windowStart.getTime();
    const weekIndex = Math.min(11, Math.floor(msIntoWindow / (7 * 24 * 60 * 60 * 1000)));
    weeks[weekIndex] = true;
  }

  return { weeks, totalEvents };
}

// ============================================================================
// Explanation text generation
// ============================================================================

/**
 * Generate a human-readable explanation of why a projected trail is being shown.
 *
 * Examples:
 * - "Usually runs on Saturdays at 7:00 PM"
 * - "Monthly on the 2nd Saturday"
 * - "Biweekly schedule — check closer to your trip"
 * - "Full moon schedule"
 */
/** Format helper: "" or " at 7:30 PM" */
function timeSuffix(startTime: string | null | undefined): string {
  return startTime ? ` at ${formatTime(startTime)}` : "";
}

/**
 * Extract the lunar phase ("full" | "new") from a backfill-emitted notes
 * string. Format produced by `runStaticSchedulePass`:
 *   "Lunar full moon, exact phase date in <tz>"
 *   "Lunar new moon, anchored to SA (nearest)"
 *
 * Returns null when the notes don't follow that pattern (older rules with
 * only the FREQ=LUNAR sentinel and no notes).
 */
function parseLunarPhaseFromNotes(notes: string | null | undefined): "full" | "new" | null {
  if (!notes) return null;
  if (/\blunar\s+new\s+moon\b/i.test(notes)) return "new";
  if (/\blunar\s+full\s+moon\b/i.test(notes)) return "full";
  return null;
}

/**
 * Per-cadence explanation templates for the non-parseable CADENCE sentinels.
 * `withDay` is used when the BYDAY token resolves to a weekday name; `withoutDay`
 * is the generic fallback. Data-driven so `explainSentinel` stays one branch per
 * sentinel family (keeps cognitive complexity low). The WEEKLY entry is the
 * occasional SECONDARY weekday (e.g. Desert H3's cooler-months Sunday) alongside
 * a dominant dated day — surfaced as possible activity, never a specific date.
 */
const CADENCE_EXPLANATIONS: Record<
  "BIWEEKLY" | "MONTHLY" | "WEEKLY",
  { withDay: (dayName: string, ts: string) => string; withoutDay: string }
> = {
  BIWEEKLY: {
    withDay: (d, ts) => `Usually runs on alternating ${d}s${ts} — verify closer to your trip`,
    withoutDay: "Alternating schedule — verify closer to your trip",
  },
  MONTHLY: {
    withDay: (d, ts) => `Monthly on a ${d}${ts} — specific week unknown`,
    withoutDay: "Monthly schedule — timing varies",
  },
  WEEKLY: {
    withDay: (d, ts) => `Sometimes runs on ${d}s${ts} — verify closer to your trip`,
    withoutDay: "Occasional additional runs — verify closer to your trip",
  },
};

/** Explanation strings for the non-parseable CADENCE / LUNAR sentinels. */
function explainSentinel(
  rrule: string,
  startTime: string | null | undefined,
  notes?: string | null,
): string | null {
  if (rrule === "FREQ=LUNAR") {
    // Phase + anchor metadata is carried in the rule's notes (set by
    // backfill-schedule-rules.ts). Default to "Full" if notes are missing
    // or unrecognized, since `phase: "full"` is by far the more common case
    // in the seed (there's no `phase: "new"` kennel as of this writing).
    const phase = parseLunarPhaseFromNotes(notes);
    const phaseLabel = phase === "new" ? "New moon" : "Full moon";
    return `${phaseLabel} schedule — check kennel sources for exact dates`;
  }
  const cadence = /^CADENCE=(BIWEEKLY|MONTHLY|WEEKLY)\b/.exec(rrule);
  const template = cadence ? CADENCE_EXPLANATIONS[cadence[1] as keyof typeof CADENCE_EXPLANATIONS] : undefined;
  if (template) {
    const day = extractDayFromSentinel(rrule);
    const dayName = day ? RRULE_DAY_TO_NAME[day] : null;
    return dayName ? template.withDay(dayName, timeSuffix(startTime)) : template.withoutDay;
  }
  return null;
}

/** Explanation strings for parsed RRULEs (WEEKLY / MONTHLY-by-day / MONTHLY-by-monthday). */
function explainParsedRRule(parsed: ReturnType<typeof parseRRule>, startTime: string | null | undefined): string | null {
  const ts = timeSuffix(startTime);
  if (parsed.freq === "WEEKLY" && parsed.byDay) {
    const dayStr = dayNumberToName(parsed.byDay.day);
    return parsed.interval > 1
      ? `Usually runs every other ${dayStr}${ts}`
      : `Usually runs on ${dayStr}s${ts}`;
  }
  if (parsed.freq === "MONTHLY" && parsed.byDay) {
    const dayStr = dayNumberToName(parsed.byDay.day);
    return parsed.byDay.nth
      ? `Monthly on the ${nthLabel(parsed.byDay.nth)} ${dayStr}${ts}`
      : `Monthly on a ${dayStr}${ts}`;
  }
  if (parsed.freq === "MONTHLY" && parsed.byMonthDay) {
    return `Monthly on the ${ordinal(parsed.byMonthDay)}${ts}`;
  }
  return null;
}

export function generateExplanationFromRule(
  rule: ScheduleRuleInput,
  // Optional: callers that already parsed the rrule (projectScheduledRule)
  // can pass the result to avoid a second parse. parseRRule is cheap but
  // skipping it is free.
  parsed?: ReturnType<typeof parseRRule>,
): string {
  const base = buildExplanationBody(rule, parsed);
  // #1390: append a "(Summer, Mar–Oct)" hint when the rule carries seasonality
  // anchors. Lives outside buildExplanationBody so every explanation path
  // (sentinel, parsed-rrule, generic-fallback) picks up the hint uniformly.
  const seasonHint = formatSeasonHint(rule.label, rule.validFrom, rule.validUntil);
  return seasonHint ? `${base} (${seasonHint})` : base;
}

/** Internal body of generateExplanationFromRule — split out so the season-hint
 *  append logic stays out of every branch's tail. */
function buildExplanationBody(
  rule: ScheduleRuleInput,
  parsed?: ReturnType<typeof parseRRule>,
): string {
  const { rrule, startTime, notes, confidence } = rule;

  const sentinelExplanation = explainSentinel(rrule, startTime, notes);
  if (sentinelExplanation) return sentinelExplanation;

  try {
    const parsedRRule = parsed ?? parseRRule(rrule);
    const parsedExplanation = explainParsedRRule(parsedRRule, startTime);
    if (parsedExplanation) return parsedExplanation;
  } catch {
    // Falls through to the generic copy below.
  }

  if (confidence === "LOW" && notes) return notes;
  return "Schedule pattern detected — verify closer to your trip";
}

// ============================================================================
// Helpers
// ============================================================================

/** Extract BYDAY token from a CADENCE sentinel like "CADENCE=BIWEEKLY;BYDAY=TH" */
function extractDayFromSentinel(sentinel: string): string | null {
  const match = /BYDAY=([A-Z]{2})/.exec(sentinel);
  return match ? match[1] : null;
}

/** Convert JS Date.getUTCDay() number to day name (Sunday=0). */
function dayNumberToName(dayNum: number): string {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return names[dayNum] ?? "day";
}

// ordinal moved to @/lib/format (shared with format.ts's RRULE display path).

/**
 * Projection horizon tiers — how far ahead each confidence level can be
 * reliably projected. Confirmed events ignore these bounds entirely
 * (a real event planned 2 years out is still real).
 */
export const PROJECTION_HORIZON_ALL_DAYS = 180;
export const PROJECTION_HORIZON_HIGH_DAYS = 365;

/**
 * Outer bound for the confirmed-event query. Confirmed events can render
 * past the 365-day projection horizon (a real NYE run 18 months out is
 * still real), but a URL-crafted or saved-trip end-date decades out must
 * not fan out Event.findMany unboundedly. 2 years comfortably covers every
 * realistic trip plan without letting the query walk the full Event table.
 */
export const CONFIRMED_EVENT_HORIZON_DAYS = 730;

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Which confidence levels can still project at `startDate`. Horizon gates:
 *   0–180d: MEDIUM + HIGH projections + LOW possible (all)
 *   181–365d: HIGH projections + LOW possible (high)
 *   365+d: no projections; confirmed events still render (none)
 */
export type ProjectionHorizonTier = "all" | "high" | "none";

export function projectionHorizonForStart(
  startDate: Date,
  referenceDate: Date = new Date(),
): ProjectionHorizonTier {
  const daysOut = (startDate.getTime() - referenceDate.getTime()) / DAY_MS;
  if (daysOut <= PROJECTION_HORIZON_ALL_DAYS) return "all";
  if (daysOut <= PROJECTION_HORIZON_HIGH_DAYS) return "high";
  return "none";
}

/**
 * Strip projections whose confidence exceeds what's allowed at this tier.
 * At tier "none" (start > 365d) nothing projects — the user sees confirmed
 * events only and the out_of_horizon empty state when those are also empty.
 * Fast-paths the common `"all"` case to skip allocating a filtered copy.
 */
export function filterProjectionsByHorizon<T extends { confidence: "high" | "medium" | "low" }>(
  projections: T[],
  tier: ProjectionHorizonTier,
): T[] {
  if (tier === "all") return projections;
  if (tier === "high") {
    return projections.filter(p => p.confidence === "high" || p.confidence === "low");
  }
  return [];
}

/**
 * Clamp a date range end to the outer HIGH horizon so projection loops
 * don't run unboundedly on Jan-2028 trips. Confirmed-event queries can
 * bypass this — a real posted event past the horizon is still displayable.
 */
export function clampToProjectionHorizon(
  endDate: Date,
  referenceDate: Date = new Date(),
): Date {
  const horizonRaw = new Date(referenceDate.getTime() + PROJECTION_HORIZON_HIGH_DAYS * DAY_MS);
  const horizon = new Date(Date.UTC(
    horizonRaw.getUTCFullYear(),
    horizonRaw.getUTCMonth(),
    horizonRaw.getUTCDate(),
    12, 0, 0,
  ));
  return endDate.getTime() > horizon.getTime() ? horizon : endDate;
}
