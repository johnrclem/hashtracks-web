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
/** The same Facebook page this far apart is a mistake in one of the two entries. */
const SAME_PAGE_KM = 300;
/** Half-Mind is a volunteer site: at most two requests at a time, and none after three failures in a row. */
const CONCURRENCY = 2;
const MAX_FAILURES_IN_A_ROW = 3;
/** Stop asking in time to file the issue before the function's 300 s limit. */
const FETCH_BUDGET_MS = 200_000;
const TIME_TOLERANCE_MIN = 30;

// ── The two schedules, in one shape ───────────────────────────────────────────

export interface ScheduleFacts {
  days: string[];
  frequencies: string[];
  /** "HH:MM" */
  times: string[];
}

const weekdaysIn = (text: string) => WEEKDAY_NAMES.filter((day) => text.toLowerCase().includes(day.toLowerCase()));
const unique = <T>(values: T[]) => [...new Set(values)];

/** Two set weeks a month ("2nd Monday", "4th Monday") is the same promise as every other week. */
const TWICE_MONTHLY_RE = /\b(every other|bi-?weekly|fortnightly|twice (?:a month|monthly))\b/i;
const ORDINAL_RE = /\b(1st|2nd|3rd|4th|5th|last)\b/gi;

function entryFrequency(entry: string): string | null {
  if (TWICE_MONTHLY_RE.test(entry)) return "Biweekly";
  if (/\bmonthly\b/i.test(entry)) return "Monthly";
  // "Every 19:00 Summer" names no day, so it says nothing about how often.
  return /^every\b/i.test(entry) && weekdaysIn(entry).length > 0 ? "Weekly" : null;
}

/** Half-Mind's entries, e.g. ["Every Other Saturday 15:00 All Year"]. "Variable" ones give no frequency. */
export function halfMindFacts(entries: string[]): ScheduleFacts {
  const text = entries.join(" ; ");
  const ordinals = unique((text.match(ORDINAL_RE) ?? []).map((o) => o.toLowerCase())).length;
  const byOrdinal = ordinals === 0 ? [] : [ordinals === 1 ? "Monthly" : "Biweekly"];
  return {
    days: weekdaysIn(text),
    frequencies: unique([...entries.flatMap((entry) => entryFrequency(entry) ?? []), ...byOrdinal]),
    times: unique(text.match(/\b\d{2}:\d{2}\b/g) ?? []),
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
  stoppedAt: Date | null;
  scheduleDayOfWeek: string | null;
  scheduleTime: string | null;
  scheduleFrequency: string | null;
  scheduleRules: Array<{ rrule: string; startTime: string | null }>;
  aliases: Array<{ alias: string }>;
}

/** Our schedule: the flat profile fields and the active rules together. */
export function ourFacts(k: CheckedKennel): ScheduleFacts {
  const flat = k.scheduleTime ?? "";
  const flatTime = parse12HourTime(flat) ?? /^\d{2}:\d{2}$/.exec(flat)?.[0];
  return {
    days: weekdaysIn(collectKennelWeekdays(k).join(" ")),
    frequencies: unique(collectKennelFrequencies(k).map((f) => (TWICE_MONTHLY_RE.test(f) ? "Biweekly" : f))),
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

const SHARED_WORDS = new Set(["", "hash", "house", "harrier", "harriers", "and", "the", "h3", "hhh"]);

/**
 * A name without the words every kennel shares; "" when nothing distinctive is left. "Harriettes" stays,
 * because the Harriettes are often a kennel of their own, unless the name has both.
 */
function coreName(name: string): string {
  const core = name
    .toLowerCase()
    .replaceAll(/\([^)]*\)/g, " ")
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\bharriers (?:and )?harriettes\b/, " ")
    .replace(/\bharriette\b/, "harriettes")
    .split(" ")
    .filter((word) => !SHARED_WORDS.has(word))
    .join(" ");
  return core.length >= 4 ? core : "";
}

/** Facebook paths that name no page: "/share/g/…" is a link to one, made anew each time. */
const NOT_A_PAGE = new Set(["share", "events", "watch", "photo", "photos", "story.php", "permalink.php", "sharer"]);

/** The page or group a Facebook URL names, e.g. "groups/fuh3va"; null for anything else. */
export function facebookPage(url: string | null): string | null {
  if (!url || !URL.canParse(url)) return null;
  const { hostname, pathname, searchParams } = new URL(url);
  if (!/(^|\.)facebook\.com$/i.test(hostname)) return null;
  const parts = pathname.toLowerCase().split("/").filter(Boolean);
  const [first, second] = parts;
  if (!first || NOT_A_PAGE.has(first)) return null;
  if (first === "profile.php") return searchParams.get("id");
  // "/pages/<name>/<id>", "/people/<name>/<id>", "/p/<name>-<id>": the id names the page.
  if (["pages", "people", "p"].includes(first)) return /(\d{6,})$/.exec(parts.at(-1) ?? "")?.[1] ?? null;
  if (first === "groups") return second ? `groups/${second}` : null;
  return first;
}

export type MatchedBy = "linked" | "Facebook page" | "name";
export interface ListingMatch {
  listing: HalfMindListing;
  by: MatchedBy;
}

/** What our other kennels lay claim to, so one listing isn't given to several of them. */
export interface Claims {
  /** Listings linked to a kennel. */
  linked: ReadonlySet<string>;
  /** Facebook pages more than one of our kennels has: they don't tell which kennel a listing is. */
  sharedPages: ReadonlySet<string>;
}

type ClaimFields = Pick<CheckedKennel, "facebookUrl" | "halfMindListingId">;

export function claimsOf(kennels: ClaimFields[]): Claims {
  const pages = kennels.flatMap((k) => facebookPage(k.facebookUrl) ?? []);
  return {
    linked: new Set(kennels.flatMap((k) => k.halfMindListingId ?? [])),
    sharedPages: new Set(pages.filter((page, i) => pages.indexOf(page) !== i)),
  };
}

function distanceKm(k: CheckedKennel, l: HalfMindListing): number | null {
  if (k.latitude === null || k.longitude === null || l.latitude === null || l.longitude === null) return null;
  return haversineDistance(k.latitude, k.longitude, l.latitude, l.longitude);
}

/**
 * The kennel's listing: the linked one, else the only one with its Facebook page, else the only one
 * near it with its name. Two that fit equally well are no match.
 */
export function findListing(k: CheckedKennel, listings: HalfMindListing[], claims: Claims): ListingMatch | null {
  if (k.halfMindListingId) {
    const listing = listings.find((l) => l.id === k.halfMindListingId);
    return listing ? { listing, by: "linked" } : null;
  }
  const free = listings.filter((l) => !claims.linked.has(l.id)).map((listing) => ({ listing, km: distanceKm(k, listing) }));
  const page = facebookPage(k.facebookUrl);
  if (page && !claims.sharedPages.has(page)) {
    const samePage = free.filter(({ listing, km }) => facebookPage(listing.facebookUrl) === page && (km ?? 0) <= SAME_PAGE_KM);
    if (samePage.length === 1) return { listing: samePage[0].listing, by: "Facebook page" };
  }
  const names = new Set([k.fullName, k.shortName, ...k.aliases.map((a) => a.alias)].map(coreName).filter(Boolean));
  const sameName = free.filter(({ listing, km }) => km !== null && km <= SAME_NAME_KM && names.has(coreName(listing.name)));
  return sameName.length === 1 ? { listing: sameName[0].listing, by: "name" } : null;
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

/** The words Half-Mind builds a schedule from. Anything else in an entry stays out of a public issue. */
const SCHEDULE_WORD_RE =
  /^(?:every|other|bi-?weekly|weekly|monthly|quarterly|variable|(?:sun|mon|tues|wednes|thurs|fri|satur)day|1st|2nd|3rd|4th|5th|last|full|new|moon|month|all|year|summer|winter|dst|st|\d{2}:\d{2})$/i;

function publicSchedule(entries: string[]): string {
  const clean = entries.map((entry) => entry.split(/\s+/).filter((word) => SCHEDULE_WORD_RE.test(word)).join(" "));
  return clean.filter(Boolean).join("; ") || "none";
}

export function judgeKennel(k: CheckedKennel, { listing, by }: ListingMatch): HalfMindFinding | null {
  if (listing.status === "unknown") return null;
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
    theirs: listing.status === "dead" ? "dead" : publicSchedule(listing.scheduleEntries),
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

/** Kennels whose runs we don't see, hidden and listing-only ones included, and what all our kennels claim. */
async function loadKennels(prisma: PrismaClient, now: Date): Promise<{ quiet: CheckedKennel[]; claims: Claims }> {
  const real = { ...CANONICAL_EVENT_WHERE, ...INDEPENDENT_EVENT_WHERE, status: "CONFIRMED" as const };
  const today = new Date(toUtcNoon(now));
  const [kennels, recent, upcoming] = await Promise.all([
    prisma.kennel.findMany({
      orderBy: { kennelCode: "asc" },
      select: {
        id: true, kennelCode: true, shortName: true, fullName: true, latitude: true, longitude: true,
        facebookUrl: true, halfMindListingId: true, isHidden: true, stoppedAt: true,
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
  return { quiet: kennels.filter((k) => k.stoppedAt === null && !seen.has(k.id)), claims: claimsOf(kennels) };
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
  const { quiet: kennels, claims } = await loadKennels(prisma, now);
  const pinned = kennels.flatMap(({ latitude, longitude }) => (latitude === null || longitude === null ? [] : [{ latitude, longitude }]));
  const areas = planAreas(pinned);
  const listings = new Map<string, HalfMindListing>();
  const errors: string[] = [];

  const queue = [...areas];
  const deadline = Date.now() + FETCH_BUDGET_MS;
  let failures = 0;
  const worker = async () => {
    while (failures < MAX_FAILURES_IN_A_ROW && Date.now() < deadline) {
      const area = queue.shift();
      if (!area) return;
      const res = await fetchHalfMindNear(area, RADIUS_MILES, now);
      const where = `${area.latitude.toFixed(1)}, ${area.longitude.toFixed(1)}`;
      errors.push(...[...res.errors, ...res.rowErrors].map((e) => `${where}: ${e}`));
      failures = res.errors.length > 0 ? failures + 1 : 0;
      if (res.truncated) errors.push(`${where}: Half-Mind cut the list short`);
      for (const listing of res.listings) listings.set(listing.id, listing);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (queue.length > 0) errors.push(`stopped early: ${queue.length} area(s) not read`);
  // Nothing read at all is an outage, not a clean result.
  if (areas.length > 0 && listings.size === 0) throw new Error(`Half-Mind gave no listings: ${errors[0] ?? "empty answers"}`);

  const all = [...listings.values()];
  const matches = kennels.flatMap((kennel) => {
    const match = findListing(kennel, all, claims);
    return match ? [{ kennel, match }] : [];
  });
  return {
    kennels: kennels.length,
    withoutPin: kennels.length - pinned.length,
    areas: areas.length,
    matched: matches.length,
    errors,
    findings: matches.flatMap(({ kennel, match }) => judgeKennel(kennel, match) ?? []),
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
 * File one issue (`half-mind-check`, `lane:decision`) with the findings no closed issue listed already,
 * unless one is open. Not `lane:defect`: the audit fixer works those alone, and each line here needs a look first. A GitHub failure throws, so the run counts as failed: the next one is a month away.
 */
export async function fileHalfMindCheckIssue(result: HalfMindCheckResult): Promise<{ filed: boolean; reason: string }> {
  if (result.findings.length === 0) return { filed: false, reason: "no differences" };
  const github = opsGithubFromEnv();
  if (!github) throw new Error(`half-mind-check: ${NO_GITHUB_CREDENTIAL}`);
  const earlier = await github.listIssues({ labels: HALF_MIND_CHECK_LABEL, state: "all", limit: 100 });
  if (earlier.some((issue) => issue.closedAt === null)) return { filed: false, reason: "open half-mind-check issue exists" };
  const accepted = new Set(earlier.flatMap((issue) => KEYS_RE.exec(issue.body)?.[1].split(" ") ?? []));
  const fresh = result.findings.filter((f) => !accepted.has(findingKey(f)));
  if (fresh.length === 0) return { filed: false, reason: "nothing new since the last closed issue" };
  await github.createIssue({
    title: `Half-Mind schedule check: ${fresh.length} kennel(s) to look at`,
    body: renderIssueBody(fresh, result),
    labels: [HALF_MIND_CHECK_LABEL, LANE_LABELS.decision],
  });
  return { filed: true, reason: "issue created" };
}
