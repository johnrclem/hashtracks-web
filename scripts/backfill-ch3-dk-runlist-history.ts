/**
 * One-shot historical backfill for Copenhagen H3 (ch3-dk) from the kennel's own
 * Runlist archive, https://ch3.dk/?Runlist___Runlist_since_2003 (#3303).
 *
 * The calendar source starts in May 2012. The archive page lists every CH3 run
 * since March 2003 (plus the 11 February Gispert Memorial runs from 1999). It was
 * extracted on 2026-12-13 and compared with a replay of the calendar source
 * (docs/kennel-onboarding/handoffs/2026-12-13-ch3-dk-runlist.md):
 *
 *   create  609  runs prod lacks: 573 before the calendar starts (1999-02-11 → 2012-04-30)
 *                + 36 later runs the calendar skipped (2012-06-11 → 2024-09-09)
 *   enrich  221  runs prod has, carrying only the blank field(s) the archive fills
 *                (hares, run number, location). At trust 6 merge fills blanks only.
 *
 * `runNumberCorrections` in the same file are applied by the migration
 * 20261219100000_onboard_ch3_dk_runlist, which must deploy before this runs.
 *
 * Curated: "CH3 2018" on 2016-02-20 loaded as #2118; 2003 duplicates with a wrong
 * year, three "Virtual Circle" rows, a "Parallel Run" and 30 unnumbered headings
 * (parties, camping, joint runs) dropped; Danish letters the page shows as "?"
 * restored; one email address and one Zoom link removed. A re-scan of every string
 * field for emails and US, 7-digit, +45, "dd dd dd dd", "dddd dddd" and 8-digit
 * numbers finds 0.
 *
 * Preflight (read-only): every `create` date must have no ch3-dk event in prod and
 * every `enrich` date exactly one; otherwise this aborts before merging anything.
 *
 * Binds to "Copenhagen H3 Runlist" (upcomingOnly:true → reconcile never cancels these).
 *
 *   Dry run:  BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/backfill-ch3-dk-runlist-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-ch3-dk-runlist-history.ts
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/ch3-dk-history.json";

const EXPECTED = { create: 609, enrich: 221 };

/** Number of canonical ch3-dk events per date (YYYY-MM-DD). */
async function eventsPerDate(): Promise<Map<string, number>> {
  const kennel = await prisma.kennel.findFirstOrThrow({ where: { kennelCode: "ch3-dk" }, select: { id: true } });
  const events = await prisma.event.findMany({
    where: { kennelId: kennel.id, isCanonical: true },
    select: { date: true },
  });
  const counts = new Map<string, number>();
  for (const { date } of events) {
    const key = date.toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

runBackfillScript({
  sourceName: "Copenhagen H3 Runlist",
  kennelTimezone: "Europe/Copenhagen",
  label: "Loading frozen Copenhagen H3 (ch3-dk) Runlist archive",
  fetchEvents: async () => {
    const create = history.create as RawEventData[];
    const enrich = history.enrich as RawEventData[];
    if (create.length !== EXPECTED.create || enrich.length !== EXPECTED.enrich) {
      throw new Error(`ch3-dk-history.json has ${create.length}/${enrich.length} rows, expected ${EXPECTED.create}/${EXPECTED.enrich}. Aborting.`);
    }
    const counts = await eventsPerDate();
    const createClash = create.filter((r) => (counts.get(r.date) ?? 0) > 0).map((r) => r.date);
    const enrichMiss = enrich.filter((r) => counts.get(r.date) !== 1).map((r) => r.date);
    console.log(`  Preflight: create dates with an event ${createClash.length}, enrich dates without exactly one ${enrichMiss.length}`);
    if (createClash.length || enrichMiss.length) {
      throw new Error(`Overlap preflight failed: create ${createClash.join(", ") || "-"}; enrich ${enrichMiss.join(", ") || "-"}. Aborting.`);
    }
    return [...create, ...enrich];
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
