/**
 * The two kinds of finding the audits no longer file one kennel at a time, counted each week:
 * labelled details left in a run's description, and kennels waiting on the open profile list.
 */
import { PROFILE_LIST_LABEL } from "@/lib/audit-labels";
import { COUNTED_DETAILS, postgresPattern } from "@/lib/counted-details";
import { prisma } from "@/lib/db";
import { NO_GITHUB_CREDENTIAL } from "@/lib/github-app";
import type { OpsGithub } from "@/lib/ops-github";

import type { Values } from "./config";
import { guarded, unavailable } from "./measures";

const DETAILS_IDS = ["r1_details_left_in_text"];
const PROFILE_IDS = ["r1_profile_list_kennels"];

/** Sources named in the note, largest first: enough to see one jump from week to week. */
const TOP_SOURCES = 15;

export interface LeftDetail {
  field: string;
  source: string;
  n: number;
}

/** Runs from the last 28 days on, by field and by the run's most trusted source. */
async function detailsLeftInText(): Promise<LeftDetail[]> {
  const labels = COUNTED_DETAILS.map((d) => d.label);
  const columns = COUNTED_DETAILS.map((d) => d.column);
  const patterns = COUNTED_DETAILS.map((d) => postgresPattern(d.patterns));
  const unfilled = COUNTED_DETAILS.map((d) => (d.unfilled ? postgresPattern(d.unfilled) : null));
  const rows = await prisma.$queryRaw<Array<{ field: string; source: string; n: bigint }>>`
    WITH runs AS MATERIALIZED (
      SELECT e.id, e.description, to_jsonb(e) AS row
      FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId"
      WHERE e."isCanonical" AND e.status <> 'CANCELLED' AND NOT k."isHidden"
        AND e.description IS NOT NULL AND e.date > now() - interval '28 days'
    ), missing AS MATERIALIZED (
      SELECT r.id, d.field
      FROM runs r
      CROSS JOIN unnest(${labels}::text[], ${columns}::text[], ${patterns}::text[], ${unfilled}::text[])
        AS d(field, col, pattern, unfilled)
      WHERE r.row->>d.col IS NULL
        -- With no unfilled values the replacement is null, and the text is read as it is.
        AND coalesce(regexp_replace(r.description, d.unfilled, ' ', 'gi'), r.description) ~* d.pattern
    )
    SELECT m.field, coalesce(src.name, 'no source') AS source, count(*) AS n
    FROM missing m
    LEFT JOIN LATERAL (
      SELECT s.name FROM "RawEvent" re JOIN "Source" s ON s.id = re."sourceId"
      WHERE re."eventId" = m.id ORDER BY s."trustLevel" DESC, re."scrapedAt" DESC LIMIT 1
    ) src ON true
    GROUP BY 1, 2`;
  return rows.map((r) => ({ field: r.field, source: r.source, n: Number(r.n) }));
}

/** Totals of `rows` by `key`, largest first (ties by name, so the note is stable). */
function totals(rows: readonly LeftDetail[], key: "field" | "source"): Array<[string, number]> {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r[key], (sums.get(r[key]) ?? 0) + r.n);
  return [...sums].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function leftDetailValues(rows: readonly LeftDetail[]): Values {
  const list = (pairs: Array<[string, number]>) => pairs.map(([name, n]) => `${name} ${n}`).join(", ");
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  const sources = totals(rows, "source");
  const more = sources.length > TOP_SOURCES ? `, and ${sources.length - TOP_SOURCES} more sources` : "";
  return {
    r1_details_left_in_text: {
      value: total,
      ...(total ? { display: `${total} (${list(totals(rows, "field"))})`, note: list(sources.slice(0, TOP_SOURCES)) + more } : {}),
    },
  };
}

/** Kennels whose profile facts are on the open list issue; 0 when none is open. */
async function profileListKennels(github: OpsGithub): Promise<Values> {
  const open = (await github.listIssues({ labels: PROFILE_LIST_LABEL, state: "open", limit: 10 })).filter((i) => !i.pull);
  if (open.length === 0) return { r1_profile_list_kennels: { value: 0, note: "no list open" } };
  const numbers = open.map((i) => i.number);
  const rows = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(DISTINCT "kennelCode") AS n FROM "AuditFindingDraft" WHERE "issueNumber" = ANY(${numbers})`;
  return { r1_profile_list_kennels: { value: Number(rows[0]?.n ?? 0), note: numbers.map((n) => `#${n}`).join(", ") } };
}

export async function repeatFindingMeasures(github: OpsGithub | null): Promise<Values> {
  const [details, profiles] = await Promise.all([
    guarded(DETAILS_IDS, async () => leftDetailValues(await detailsLeftInText())),
    github ? guarded(PROFILE_IDS, () => profileListKennels(github)) : unavailable(PROFILE_IDS, NO_GITHUB_CREDENTIAL),
  ]);
  return { ...details, ...profiles };
}
