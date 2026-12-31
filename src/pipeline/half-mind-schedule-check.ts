/**
 * Monthly check of the kennels whose runs we can't see against Half-Mind.
 *
 * A kennel with no source of real runs (often one that posts only in a private Facebook group)
 * keeps whatever schedule we once gave it. Half-Mind records most kennels' usual schedule, so this
 * compares the two and files one GitHub issue with the kennels where:
 *   - Half-Mind lists the kennel "Alive and Verified" with another weekday, start time or frequency;
 *   - Half-Mind lists it as dead while we project runs for it;
 *   - Half-Mind lists it "Alive and Verified" and we hide it.
 *
 * It only reports: it changes no kennel, rule or link. The kennel's own page wins over Half-Mind, so
 * each line needs a look first. Closing the issue accepts its lines: a line comes back only when
 * Half-Mind's entry or our schedule has changed since.
 */
import { createHash } from "node:crypto";
import { fetchHalfMindNear, type HalfMindListing } from "@/adapters/half-mind/client";
import type { PrismaClient } from "@/generated/prisma/client";
import { parse12HourTime } from "@/adapters/utils";
import { LANE_LABELS } from "@/lib/audit-labels";
import { INDEPENDENT_EVENT_WHERE } from "@/lib/event-eligibility";
import { CANONICAL_EVENT_WHERE } from "@/lib/event-filters";
import { haversineDistance } from "@/lib/geo";
import { NO_GITHUB_CREDENTIAL } from "@/lib/github-app";
import { halfMindListingUrl } from "@/lib/half-mind";
import { DAY_MS, toUtcNoon } from "@/lib/kennel-status";
import { opsGithubFromEnv } from "@/lib/ops-github";
import { collectKennelFrequencies, collectKennelWeekdays, SCHEDULE_RULES_SELECT, WEEKDAY_NAMES } from "@/lib/schedule-season";

/** Fewer than two real runs in this many days, and none posted ahead: we don't see the kennel's runs. */
const QUIET_DAYS = 180;
/** One request covers the kennels this close to its centre; the radius leaves room around them. */
const AREA_KM = 100;
const RADIUS_MILES = 100;
/** A listing further from the kennel's pin than this is another kennel with the same name. */
const SAME_NAME_KM = 60;
/** Half-Mind is a volunteer site: at most two requests at a time. */
const CONCURRENCY = 2;
const TIME_TOLERANCE_MIN = 30;

// ── The two schedules, in one shape ───────────────────────────────────────────

export interface ScheduleFacts {
  days: string[];
  frequencies: string[];
  /** "HH:MM" */
  times: string[];
}

const ORDINAL_RE = /\b(monthly|1st|2nd|3rd|4th|5th|last)\b/i;

function entryFrequency(entry: string): string | null {
  if (/\b(every other|bi-?weekly)\b/i.test(entry)) return "Biweekly";
  if (ORDINAL_RE.test(entry)) return "Monthly";
  return /^every\b/i.test(entry) ? "Weekly" : null;
}

const weekdaysIn = (text: string) => WEEKDAY_NAMES.filter((day) => text.toLowerCase().includes(day.toLowerCase()));
const unique = <T>(values: T[]) => [...new Set(values)];

/** Half-Mind's entries, e.g. ["Every Other Saturday 15:00 All Year"]. "Variable" ones give no frequency. */
export function halfMindFacts(entries: string[]): ScheduleFacts {
  return {
    days: weekdaysIn(entries.join(" ")),
    frequencies: unique(entries.map(entryFrequency).filter((f) => f !== null)),
    times: unique(entries.flatMap((entry) => entry.match(/\b\d{2}:\d{2}\b/g) ?? [])),
  };
}

export interface CheckedKennel {
  id: string;
  kennelCode: string;
  shortName: string;
  fullName: string;
  latitude: number | null;
  longitude: number | null;
  facebookUrl: string | null;
  halfMindListingId: string | null;
  isHidden: boolean;
  scheduleDayOfWeek: string | null;
  scheduleTime: string | null;
  scheduleFrequency: string | null;
  scheduleRules: Array<{ rrule: string; startTime: string | null }>;
  aliases: Array<{ alias: string }>;
}

/** Our schedule: the flat profile fields and the active rules together. */
export function ourFacts(k: CheckedKennel): ScheduleFacts {
  const flatTime = parse12HourTime(k.scheduleTime ?? "");
  return {
    days: weekdaysIn(collectKennelWeekdays(k).join(" ")),
    frequencies: collectKennelFrequencies(k),
    times: unique([...(flatTime ? [flatTime] : []), ...k.scheduleRules.flatMap((r) => r.startTime ?? [])]),
  };
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** What Half-Mind says differently. A detail it doesn't give is never a difference. */
export function scheduleDifferences(ours: ScheduleFacts, theirs: ScheduleFacts): string[] {
  const out: string[] = [];
  if (theirs.days.length > 0 && theirs.days.join() !== ours.days.join()) out.push("weekday");
  if (theirs.frequencies.length > 0 && !theirs.frequencies.some((f) => ours.frequencies.includes(f))) out.push("frequency");
  const near = (time: string) => ours.times.some((t) => Math.abs(minutes(t) - minutes(time)) <= TIME_TOLERANCE_MIN);
  if (theirs.times.some((time) => !near(time))) out.push("start time");
  return out;
}

// ── Matching ──────────────────────────────────────────────────────────────────

/** A name without the words every kennel shares; "" when nothing distinctive is left. */
function coreName(name: string): string {
  const core = name
    .toLowerCase()
    .replaceAll(/\([^)]*\)/g, " ")
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((word) => !["", "hash", "house", "harrier", "harriers", "harriette", "harriettes", "and", "the", "h3", "hhh"].includes(word))
    .join(" ");
  return core.length >= 4 ? core : "";
}

/** The page or group a Facebook URL names, e.g. "groups/fuh3va"; null for anything else. */
function facebookPage(url: string | null): string | null {
  if (!url || !URL.canParse(url)) return null;
  const { hostname, pathname, searchParams } = new URL(url);
  if (!/(^|\.)facebook\.com$/i.test(hostname)) return null;
  const parts = pathname.toLowerCase().split("/").filter(Boolean);
  if (parts[0] === "profile.php") return searchParams.get("id");
  return parts.slice(0, parts[0] === "groups" ? 2 : 1).join("/") || null;
}

export type MatchedBy = "linked" | "Facebook page" | "name";

function distanceKm(k: CheckedKennel, l: HalfMindListing): number | null {
  if (k.latitude === null || k.longitude === null || l.latitude === null || l.longitude === null) return null;
  return haversineDistance(k.latitude, k.longitude, l.latitude, l.longitude);
}

/** The kennel's listing: the linked one, else the one with its Facebook page, else the nearest with its name. */
export function findListing(
  k: CheckedKennel,
  listings: HalfMindListing[],
): { listing: HalfMindListing; by: MatchedBy } | null {
  if (k.halfMindListingId) {
    const listing = listings.find((l) => l.id === k.halfMindListingId);
    return listing ? { listing, by: "linked" } : null;
  }
  const page = facebookPage(k.facebookUrl);
  const names = new Set([k.fullName, k.shortName, ...k.aliases.map((a) => a.alias)].map(coreName).filter(Boolean));
  const near = listings
    .map((listing) => ({ listing, km: distanceKm(k, listing) }))
    .toSorted((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
  // A page two kennels share (one group, several kennels) says less than the name does.
  const samePage = page ? near.filter(({ listing }) => facebookPage(listing.facebookUrl) === page) : [];
  if (samePage.length === 1) return { listing: samePage[0].listing, by: "Facebook page" };
  const sameName = near.find(({ listing, km }) => km !== null && km <= SAME_NAME_KM && names.has(coreName(listing.name)));
  return sameName ? { listing: sameName.listing, by: "name" } : null;
}

// ── Findings ──────────────────────────────────────────────────────────────────

export interface HalfMindFinding {
  kennelCode: string;
  shortName: string;
  listingId: string;
  matchedBy: MatchedBy;
  /** What to look at, e.g. "weekday, start time", "dead on Half-Mind", "hidden here". */
  issue: string;
  ours: string;
  theirs: string;
}

const describe = (f: ScheduleFacts) => [f.frequencies, f.days, f.times].map((part) => part.join("/")).filter(Boolean).join(" ") || "none";

export function judgeKennel(k: CheckedKennel, listings: HalfMindListing[]): HalfMindFinding | null {
  const match = findListing(k, listings);
  if (!match || match.listing.status === "unknown") return null;
  const { listing, by } = match;
  const ours = ourFacts(k);
  const issues: string[] = [];
  if (listing.status === "dead") {
    if (!k.isHidden && k.scheduleRules.some((r) => r.rrule.startsWith("FREQ="))) issues.push("dead on Half-Mind, runs projected here");
  } else {
    if (k.isHidden) issues.push("hidden here");
    issues.push(...scheduleDifferences(ours, halfMindFacts(listing.scheduleEntries)));
  }
  if (issues.length === 0) return null;
  return {
    kennelCode: k.kennelCode,
    shortName: k.shortName,
    listingId: listing.id,
    matchedBy: by,
    issue: issues.join(", "),
    ours: describe(ours),
    theirs: listing.status === "dead" ? "dead" : listing.scheduleEntries.join("; ") || "none",
  };
}

/** Identifies a line by what it says, so an accepted one comes back only when either side changes. */
export function findingKey(f: HalfMindFinding): string {
  return createHash("sha256").update([f.kennelCode, f.listingId, f.issue, f.ours, f.theirs].join("|")).digest("hex").slice(0, 12);
}

// ── The run ───────────────────────────────────────────────────────────────────

/** Centres that between them have every kennel within `AREA_KM`. */
export function planAreas(points: Array<{ latitude: number; longitude: number }>) {
  const centres: Array<{ latitude: number; longitude: number }> = [];
  for (const { latitude, longitude } of points) {
    if (!centres.some((c) => haversineDistance(c.latitude, c.longitude, latitude, longitude) <= AREA_KM)) {
      centres.push({ latitude, longitude });
    }
  }
  return centres;
}

/** Kennels not known to have stopped, hidden and listing-only ones included, whose runs we don't see. */
async function loadQuietKennels(prisma: PrismaClient, now: Date): Promise<CheckedKennel[]> {
  const real = { ...CANONICAL_EVENT_WHERE, ...INDEPENDENT_EVENT_WHERE, status: "CONFIRMED" as const };
  const today = new Date(toUtcNoon(now));
  const [kennels, recent, upcoming] = await Promise.all([
    prisma.kennel.findMany({
      where: { stoppedAt: null },
      orderBy: { kennelCode: "asc" },
      select: {
        id: true, kennelCode: true, shortName: true, fullName: true, latitude: true, longitude: true,
        facebookUrl: true, halfMindListingId: true, isHidden: true,
        scheduleDayOfWeek: true, scheduleTime: true, scheduleFrequency: true,
        scheduleRules: SCHEDULE_RULES_SELECT,
        aliases: { select: { alias: true } },
      },
    }),
    prisma.event.groupBy({
      by: ["kennelId"],
      where: { ...real, date: { gte: new Date(today.getTime() - QUIET_DAYS * DAY_MS), lt: today } },
      _count: { _all: true },
    }),
    prisma.event.groupBy({ by: ["kennelId"], where: { ...real, date: { gte: today } } }),
  ]);
  const seen = new Set([
    ...recent.filter((r) => r._count._all > 1).map((r) => r.kennelId),
    ...upcoming.map((u) => u.kennelId),
  ]);
  return kennels.filter((k) => !seen.has(k.id));
}

export interface HalfMindCheckResult {
  kennels: number;
  /** Kennels without a pin: no area to ask for. */
  withoutPin: number;
  areas: number;
  matched: number;
  errors: string[];
  findings: HalfMindFinding[];
}

export async function checkHalfMindSchedules(prisma: PrismaClient, now: Date = new Date()): Promise<HalfMindCheckResult> {
  const kennels = await loadQuietKennels(prisma, now);
  const pinned = kennels.flatMap(({ latitude, longitude }) => (latitude === null || longitude === null ? [] : [{ latitude, longitude }]));
  const areas = planAreas(pinned);
  const listings = new Map<string, HalfMindListing>();
  const errors: string[] = [];

  const queue = [...areas];
  const worker = async () => {
    for (let area = queue.shift(); area; area = queue.shift()) {
      const res = await fetchHalfMindNear(area, RADIUS_MILES, now);
      const where = `${area.latitude.toFixed(1)}, ${area.longitude.toFixed(1)}`;
      errors.push(...[...res.errors, ...res.rowErrors].map((e) => `${where}: ${e}`));
      if (res.truncated) errors.push(`${where}: Half-Mind cut the list short`);
      for (const listing of res.listings) listings.set(listing.id, listing);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  // Nothing read at all is an outage, not a clean result.
  if (areas.length > 0 && listings.size === 0) throw new Error(`Half-Mind gave no listings: ${errors[0] ?? "empty answers"}`);

  const all = [...listings.values()];
  return {
    kennels: kennels.length,
    withoutPin: kennels.length - pinned.length,
    areas: areas.length,
    matched: kennels.filter((k) => findListing(k, all) !== null).length,
    errors,
    findings: kennels.flatMap((k) => judgeKennel(k, all) ?? []),
  };
}

// ── GitHub issue ──────────────────────────────────────────────────────────────

/** The origin label; the check's issues dedupe on it. */
export const HALF_MIND_CHECK_LABEL = "half-mind-check";
const KEYS_RE = /<!-- half-mind-check:([0-9a-f ]*)-->/;

/** Text from outside, made safe for a table cell in a public issue. */
const cell = (text: string) => text.replaceAll(/[|`<>@\r\n]/g, " ").slice(0, 160).trim();

function renderIssueBody(findings: HalfMindFinding[], result: HalfMindCheckResult): string {
  return [
    `The monthly Half-Mind check (\`/api/cron/half-mind-check\`) compared ${result.kennels} kennels whose runs we don't see`,
    `with Half-Mind and found a listing for ${result.matched}. These differ:`,
    "",
    "| Kennel | Look at | Here | Half-Mind | Matched by |",
    "|---|---|---|---|---|",
    ...findings.map(
      (f) =>
        `| ${cell(f.shortName)} (\`${f.kennelCode}\`) | ${f.issue} | ${cell(f.ours)} | [${cell(f.theirs)}](${halfMindListingUrl(f.listingId)}) | ${f.matchedBy} |`,
    ),
    "",
    "Before changing a kennel:",
    "- Its own website or Facebook page wins over Half-Mind. Look there first, and check the page is still active.",
    "- A match by name or Facebook page is a guess: check it is the same kennel.",
    "- \"Every other Saturday\" with no known run date gives no dates. Use an undated `CADENCE=BIWEEKLY` rule, not a guessed anchor.",
    ...(result.errors.length > 0 ? ["", `Incomplete: ${result.errors.length} problem(s) reading Half-Mind, so some kennels may be missing.`] : []),
    "",
    "_Closing this accepts what it lists. A line comes back only when Half-Mind's entry or our schedule changes._",
    `<!-- half-mind-check:${findings.map(findingKey).join(" ")}-->`,
  ].join("\n");
}

/**
 * File one issue (`half-mind-check`, `lane:defect`) with the findings no closed issue listed already,
 * unless one is open. Never throws: a GitHub failure comes back as `filed: false` with the reason.
 */
export async function fileHalfMindCheckIssue(result: HalfMindCheckResult): Promise<{ filed: boolean; reason: string }> {
  if (result.findings.length === 0) return { filed: false, reason: "no differences" };
  try {
    const github = opsGithubFromEnv();
    if (!github) return { filed: false, reason: NO_GITHUB_CREDENTIAL };
    const earlier = await github.listIssues({ labels: HALF_MIND_CHECK_LABEL, state: "all", limit: 100 });
    if (earlier.some((issue) => issue.closedAt === null)) return { filed: false, reason: "open half-mind-check issue exists" };
    const accepted = new Set(earlier.flatMap((issue) => KEYS_RE.exec(issue.body)?.[1].split(" ") ?? []));
    const fresh = result.findings.filter((f) => !accepted.has(findingKey(f)));
    if (fresh.length === 0) return { filed: false, reason: "nothing new since the last closed issue" };
    await github.createIssue({
      title: `Half-Mind schedule check: ${fresh.length} kennel(s) to look at`,
      body: renderIssueBody(fresh, result),
      labels: [HALF_MIND_CHECK_LABEL, LANE_LABELS.defect],
    });
    return { filed: true, reason: "issue created" };
  } catch (err) {
    return { filed: false, reason: `github request failed: ${err instanceof Error ? err.message : "unknown"}` };
  }
}
