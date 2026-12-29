/**
 * Pattern issues: one GitHub issue per fault name and source type, one comment per kennel.
 *
 * A deep dive finds the same fault at kennel after kennel ("hares left in the description" on forty
 * calendars), and an issue each hid that it is one fault with one fix. The kennel's evidence is kept
 * as a comment, so nothing an audit found is dropped. A finding stays an issue of its own when it
 * touches a run still to come, when its name is a kennel's own (`KENNEL_FAULTS`), when it lists no
 * runs, or when the server can't tell which source type the runs came from.
 *
 * When grouping is first turned on, a kennel with an open issue of its own for the same fault is also
 * added to the pattern issue: re-sort the open issues in the same step.
 *
 * `AUDIT_PATTERN_FILING=on` turns the grouping on. Anything else is shadow: every finding is filed as
 * before, and the promoter logs the pattern issue it would have joined.
 */
import { LANE_LABELS, PATTERN_LIST_LABEL } from "@/lib/audit-labels";
import { describePattern, isPatternSlug } from "@/lib/audit-taxonomy";
import { prisma } from "@/lib/db";
import { utcMidnightMs } from "@/lib/date";
import { getValidatedRepo } from "@/lib/github-repo";
import { opsGithubFromEnv } from "@/lib/ops-github";
import type { SourceType } from "@/generated/prisma/client";

import type { FileFindingInput, FileFindingOutcome, FilerActions } from "./audit-filer";
import { commentOnList, isOpenList } from "./audit-profile-list";

/** True when findings are grouped; otherwise the promoter only logs where they would go. */
export function isPatternFilingOn(): boolean {
  return process.env.AUDIT_PATTERN_FILING === "on";
}

const SOURCE_TYPE_NAMES: Partial<Record<SourceType, string>> = {
  GOOGLE_CALENDAR: "Google Calendar",
  GOOGLE_SHEETS: "Google Sheets",
  ICAL_FEED: "iCal feeds",
  HTML_SCRAPER: "Websites",
  MEETUP: "Meetup",
  HARRIER_CENTRAL: "Harrier Central",
  FACEBOOK_HOSTED_EVENTS: "Facebook events",
  HASHREGO: "Hash Rego",
  STATIC_SCHEDULE: "Static schedules",
};

export interface PatternRoute {
  /** Stable identity, also written into the issue body: `GOOGLE_CALENDAR/hares-not-read`. */
  key: string;
  title: string;
}

/** What the server reads from a finding's events. */
export interface FindingContext {
  /** The one source type the finding's runs came from, null when none or several. */
  sourceType: SourceType | null;
  /** True when a run the finding lists is today or later, cancelled or not. */
  upcoming: boolean;
}

function onlyOne<T>(values: Iterable<T>): T | null {
  const distinct = new Set(values);
  return distinct.size === 1 ? [...distinct][0] : null;
}

/**
 * Reads whether a run is still to come from the finding's events and, when `wantSourceType` and none
 * is, the source type they came from. Events from several source types fall back to the kennel's
 * enabled sources. A finding that lists no events gets no source type, so it is never grouped: the
 * server can't tell whether its run is still to come. Event dates are stored at UTC noon.
 */
export async function readFindingContext(
  kennelCode: string,
  eventIds: readonly string[],
  wantSourceType: boolean,
  now = new Date(),
): Promise<FindingContext> {
  const ids = [...eventIds];
  if (ids.length === 0) return { sourceType: null, upcoming: false };
  const upcoming = (await prisma.event.count({ where: { id: { in: ids }, date: { gte: new Date(utcMidnightMs(now)) } } })) > 0;
  if (upcoming || !wantSourceType) return { sourceType: null, upcoming };
  const rawTypes = await prisma.rawEvent.findMany({
    where: { eventId: { in: ids } },
    select: { source: { select: { type: true } } },
    distinct: ["sourceId"],
  });
  let sourceType = onlyOne(rawTypes.map((r) => r.source.type));
  if (!sourceType) {
    const linked = await prisma.sourceKennel.findMany({
      where: { kennel: { kennelCode }, source: { enabled: true } },
      select: { source: { select: { type: true } } },
    });
    sourceType = onlyOne(linked.map((l) => l.source.type));
  }
  return { sourceType, upcoming };
}

/** The pattern issue a finding belongs on, or null when it keeps an issue of its own. */
export function patternRouteFor(
  finding: { ruleSlug: string; requestedLabels: readonly string[] },
  context: FindingContext,
): PatternRoute | null {
  if (!isPatternSlug(finding.ruleSlug) || finding.requestedLabels.length > 0) return null;
  if (context.upcoming || !context.sourceType) return null;
  const name = SOURCE_TYPE_NAMES[context.sourceType];
  if (!name) return null;
  return {
    key: `${context.sourceType}/${finding.ruleSlug}`,
    title: `Pattern: ${name}: ${describePattern(finding.ruleSlug)}`,
  };
}

/** The fixer's rules don't cover a fix shared by many kennels yet (plan step 13). */
const LABELS = [LANE_LABELS.defect, PATTERN_LIST_LABEL, "audit-fixer:skip"];

/** Most open pattern issues one run reads. */
const LIST_LIMIT = 300;

/** Marks a pattern issue's body with its key. The label can't: the session that takes the issue removes it. */
export const patternMarker = (key: string): string => `<!-- audit-pattern: ${key} -->`;
const MARKER_RE = /<!-- audit-pattern: (\S+) -->/;

/** The key of the pattern issue with this body; undefined when it isn't one. */
export const patternKeyOf = (issueBody: string): string | undefined => MARKER_RE.exec(issueBody)?.[1];

const body = (key: string): string => `One fault that the audits found at more than one kennel. Each comment is one kennel's evidence: the runs, the source page, what HashTracks shows and what the source says.

**For the session that takes this:** first remove the \`${PATTERN_LIST_LABEL}\` label, so a kennel found meanwhile starts a new issue instead of being closed with this one. Fix the reader or setting the kennels share, check every kennel listed against its source, repair the stored runs, then close the issue. A kennel whose fault turns out to be a different one gets its own issue.

A finding that touches a run still to come is not added here: it has its own issue with the \`upcoming\` label.

${patternMarker(key)}`;

/** Adds findings to their pattern issue, opening one when there is none. Make one per promoter run. */
export function createPatternLists(actions: Pick<FilerActions, "createIssue" | "postComment">) {
  /** Open pattern issues by key, loaded on first use. */
  let open: Map<string, number> | null = null;

  async function findOpenIssue(key: string): Promise<number | null> {
    const github = opsGithubFromEnv();
    if (!github) throw new Error("no GitHub credential");
    if (!open) {
      const listed = await github.listIssues({ labels: PATTERN_LIST_LABEL, state: "open", limit: LIST_LIMIT });
      if (listed.length >= LIST_LIMIT) console.warn(`[audit-pattern-list] ${LIST_LIMIT}+ open pattern issues; the oldest may be cut off`);
      // Oldest wins when two carry one key, so findings keep landing on the same issue.
      const byKey = new Map<string, number>();
      for (const issue of listed.filter((i) => !i.pull).sort((a, b) => a.number - b.number)) {
        const found = patternKeyOf(issue.body);
        if (found && !byKey.has(found)) byKey.set(found, issue.number);
      }
      open = byKey;
    }
    const known = open.get(key);
    if (known === undefined) return null;
    // Read by number: a session may have taken the issue since, and the listing can lag.
    if (await isOpenList(github, known, PATTERN_LIST_LABEL)) return known;
    open.delete(key);
    return null;
  }

  return {
    async add(route: PatternRoute, rawInput: FileFindingInput, contentHash: string): Promise<FileFindingOutcome> {
      let issue: number | null;
      try {
        issue = await findOpenIssue(route.key);
      } catch (err) {
        console.error("[audit-pattern-list] couldn't look for the pattern issue:", err);
        return { action: "error", reason: "github-list-failed" };
      }
      if (issue === null) {
        const created = await actions.createIssue({ title: route.title, body: body(route.key), labels: LABELS });
        if (!created) return { action: "error", reason: "create-failed" };
        issue = created.number;
        open?.set(route.key, issue);
      } else {
        // The same finding again (the hareline audit runs daily) is not posted twice. New runs or new
        // evidence for a kennel already on the issue get their own comment.
        const already = await prisma.auditFindingDraft.findFirst({
          where: { contentHash, issueNumber: issue, status: { in: ["FILED", "RECURRED"] } },
          select: { id: true },
        });
        if (already) {
          const htmlUrl = `https://github.com/${getValidatedRepo()}/issues/${issue}`;
          // The count is a placeholder: a pattern issue keeps no recurrence count.
          return { action: "recurred", issueNumber: issue, htmlUrl, recurrenceCount: 1, tier: "pattern" };
        }
      }
      return commentOnList(actions, issue, rawInput);
    },
  };
}
