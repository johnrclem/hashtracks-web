/**
 * One-shot load of old runs two kennels posted as all-day calendar entries, which the adapter
 * dropped until the sources got `includeAllDayEvents` and a wider Dead Whores pattern:
 *
 * - El Paso H3 (#3549): every entry since 2022-03-20, the first run HashTracks has, on a date
 *   with no live event.
 * - Dead Whores H3 (#3559, #3560): the 15 dates named in the two issues.
 *
 * The rows come from the live adapter with the config in prisma/seed-data/sources.ts and go
 * through the merge pipeline. A date that already has a live event is skipped, so a re-run adds
 * nothing. Reconcile leaves the rows alone: all are older than the sources' scrape windows.
 *
 * Usage (run the apply only after the migration 20261215190000_r2a_four_gcal_kennels):
 *   Dry run:  npx tsx scripts/backfill-eph3-dwh3-all-day-history.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-eph3-dwh3-all-day-history.ts
 */
import "dotenv/config";
import { GoogleCalendarAdapter } from "@/adapters/google-calendar/adapter";
import type { RawEventData } from "@/adapters/types";
import { prisma } from "@/lib/db";
import { todayInTimezone } from "@/lib/timezone";
import { SOURCES } from "../prisma/seed-data/sources";
import { mergeAndReport } from "./lib/backfill-reporting";

interface Load {
  sourceName: string;
  kennelCode: string;
  kennelTag: string;
  timezone: string;
  wanted: (date: string) => boolean;
  fixes?: Record<string, Partial<RawEventData>>;
}

const OREGON_DATES = new Set([
  // #3559, all-day entries
  "2020-06-19", "2020-07-19", "2020-08-15", "2021-02-21", "2021-03-21", "2022-03-20",
  "2022-05-15", "2022-06-19", "2022-07-16", "2022-08-21", "2022-12-18",
  // #3560, titles the old pattern missed
  "2019-01-20", "2021-10-17", "2022-10-16",
]);

/** Entries whose location field holds the hares, or the venue with parking notes. */
const OREGON_FIXES: Record<string, Partial<RawEventData>> = {
  "2021-02-21": { hares: "Jabba the Slut", location: undefined, locationUrl: undefined },
  "2021-03-21": { hares: "Fucked bi tree", location: undefined, locationUrl: undefined },
  "2021-10-17": { hares: "Felcher and Wet Spots", location: undefined, locationUrl: undefined },
  "2022-10-16": { location: "8817 NE Russell Place", locationUrl: undefined },
};

const LOADS: Load[] = [
  {
    sourceName: "El Paso Hash House Harriers GCal",
    kennelCode: "eph3",
    kennelTag: "EPH4",
    timezone: "America/Denver",
    wanted: (date) => date >= "2022-03-20",
  },
  {
    sourceName: "Oregon Hashing Calendar",
    kennelCode: "dwh3",
    kennelTag: "dwh3",
    timezone: "America/Los_Angeles",
    wanted: (date) => OREGON_DATES.has(date),
    fixes: OREGON_FIXES,
  },
  {
    sourceName: "Dead Whores H3 Calendar",
    kennelCode: "dwh3",
    kennelTag: "dwh3",
    timezone: "America/Los_Angeles",
    wanted: (date) => date === "2025-10-19",
  },
];

/** Dates on which the kennel has an event people can see. */
async function liveDates(kennelCode: string): Promise<Set<string>> {
  const events = await prisma.event.findMany({
    where: { eventKennels: { some: { kennel: { kennelCode } } }, status: { not: "CANCELLED" } },
    select: { date: true },
  });
  return new Set(events.map((e) => e.date.toISOString().slice(0, 10)));
}

async function missingRuns(load: Load): Promise<{ sourceId: string; rows: RawEventData[] }> {
  const source = await prisma.source.findFirstOrThrow({ where: { name: load.sourceName } });
  const config = SOURCES.find((s) => s.name === load.sourceName)?.config;
  const result = await new GoogleCalendarAdapter().fetch({ ...source, config: config as never }, { days: 5000 });
  if (result.errors.length > 0) throw new Error(`${load.sourceName}: ${result.errors.join("; ")}`);

  const live = await liveDates(load.kennelCode);
  const today = todayInTimezone(load.timezone);
  const rows = result.events
    .filter((e) => e.kennelTags.includes(load.kennelTag) && e.date < today && load.wanted(e.date) && !live.has(e.date))
    .map((e) => ({ ...e, ...load.fixes?.[e.date] }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { sourceId: source.id, rows };
}

async function main(): Promise<void> {
  const apply = process.env.BACKFILL_APPLY === "1";
  console.log(`Mode: ${apply ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);
  for (const load of LOADS) {
    const { sourceId, rows } = await missingRuns(load);
    console.log(`\n${load.sourceName} → ${load.kennelCode}: ${rows.length} runs`);
    for (const e of rows) {
      console.log(`  ${e.date} #${e.runNumber ?? "-"} | ${e.title ?? "-"} | hares=${e.hares ?? "-"} | ${e.location ?? "-"}`);
    }
    if (apply && rows.length > 0) await mergeAndReport(sourceId, rows);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
