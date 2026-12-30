/**
 * One-shot repair of past runs three kennels posted but HashTracks never got
 * (#3343, #3243, #3350). No scheduled scrape can bring them back: they are outside
 * the Meetup window, on a sheet tab the source doesn't read, or gone from an
 * upcoming-only iCal feed. Brazil Nuts (#3241) uses `backfill-hc-global-runs-gaps.ts`.
 *
 *  - chh3: the 8 Aug 2026 run, read from its own Meetup page.
 *  - massh3: run #32, from the sheet's "2026" tab.
 *  - choochooh3: eight runs, each read from its own `?ical=1` file, then the five
 *    Sunday placeholders they replaced are cancelled. ("Dead Elvis" has no
 *    replacement: the kennel moved that page to August 2027.)
 *
 * Every row goes through the live adapter's mapping (massh3 is checked against the
 * sheet) and the merge pipeline. The script aborts before writing if a source row
 * is not what was reviewed, if the kennel already has an event that day, or if a
 * placeholder changed or has attendance.
 *
 * Applied to prod on 16 December 2026 (UTC): 10 runs added, 5 placeholders cancelled. Kept as the record of
 * that change; it aborts if run again.
 *
 *   Dry run:  BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/backfill-missing-runs-dec-2026.ts
 *   Apply:    BACKFILL_APPLY=1 BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/backfill-missing-runs-dec-2026.ts
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { safeFetch } from "@/adapters/safe-fetch";
import { ICalAdapter } from "@/adapters/ical/adapter";
import { parseCSV } from "@/adapters/google-sheets/adapter";
import { apolloEventsToRawEvents, extractApolloEvents, type MeetupConfig } from "@/adapters/meetup/adapter";
import type { RawEventData } from "@/adapters/types";
import { processRawEvents } from "@/pipeline/merge";

const APPLY = process.env.BACKFILL_APPLY === "1";

const CHH3_URL = "https://www.meetup.com/charlestonheretics/events/315910980/";
const MASS_SHEET =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub";

/** Choo-Choo runs as reviewed on 15 Dec 2026: page slug and date. */
const CHOO_RUNS: readonly (readonly [slug: string, date: string])[] = [
  ["hash-kentucky-derby", "2026-05-09"],
  ["hash-freeeeedommm", "2026-07-25"],
  ["hospitality-hash", "2026-08-04"],
  ["rafting-hash-you-get-me-so-wet", "2026-08-15"],
  ["hash-ironman", "2026-09-12"],
  ["hash-6931-the-art-of-the-trail", "2026-09-19"],
  ["hash-halloween", "2026-10-18"],
  ["hash-6933-sex-toy-takeover", "2026-10-31"],
];

/** Choo-Choo placeholder rows to cancel, guarded on date and page. */
const CHOO_PLACEHOLDERS: readonly (readonly [id: string, date: string, slug: string])[] = [
  ["cmnoqx2ks000604kysafqbhml", "2026-05-10", "hash-kentucky-derby"],
  ["cmnoqx2tz000e04ky0od00y9z", "2026-07-12", "hash-freeeeedommm"],
  ["cmnoqx2z3000i04kyc4x1ig03", "2026-08-09", "hash-dead-elvis"],
  ["cmnoqx34p000m04kyd5q6iu85", "2026-09-13", "hash-ironman"],
  ["cmnyr01ax000204lauanz57z4", "2026-10-11", "hash-halloween"],
];

const chooUrl = (slug: string) => `https://choochooh3.com/event/${slug}/`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** One reviewed row per expected date, or throw. */
function expectOne(rows: RawEventData[], date: string, what: string): RawEventData {
  if (rows.length !== 1 || rows[0].date !== date) {
    throw new Error(`${what}: expected one row on ${date}, got ${rows.map((r) => r.date).join(", ") || "none"}`);
  }
  return rows[0];
}

async function fetchText(url: string): Promise<string> {
  const res = await safeFetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

async function loadSource(name: string) {
  const rows = await prisma.source.findMany({ where: { name, enabled: true } });
  if (rows.length !== 1) throw new Error(`Expected one enabled source "${name}", found ${rows.length}`);
  return rows[0];
}
type SourceRow = Awaited<ReturnType<typeof loadSource>>;

async function charlestonRuns(source: SourceRow): Promise<RawEventData[]> {
  const { events, state } = extractApolloEvents(await fetchText(CHH3_URL));
  const run = events.filter((e) => e.id === "315910980");
  // A run that is over says "PAST"; anything else but a live post means it changed.
  if (run.length !== 1 || !["PAST", "ACTIVE"].includes(run[0].status ?? "")) {
    throw new Error(`Charleston: run 315910980 not found or status ${run[0]?.status}`);
  }
  const mapped = apolloEventsToRawEvents(run, state, source.config as unknown as MeetupConfig);
  return [expectOne(mapped.events, "2026-08-08", "Charleston")];
}

async function massRuns(): Promise<RawEventData[]> {
  const rows = parseCSV(await fetchText(`${MASS_SHEET}?output=csv&gid=1494869085`));
  const run = rows.filter((r) => r[0]?.trim() === "32" && r[2]?.trim() === "MASS H3");
  // The sheet parser can't read this "25th Oct 26" cell, so the date is set here.
  if (run.length !== 1 || run[0][1].trim() !== "25th Oct 26") {
    throw new Error("MASS H3: run 32 is not the reviewed row");
  }
  const [, , , startTime, hares, location, description] = run[0].map((c) => c.trim());
  return [
    {
      date: "2026-10-25",
      kennelTags: ["massh3"],
      runNumber: 32,
      eventLabel: null,
      startTime,
      hares,
      location,
      locationUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`,
      description,
      sourceUrl: MASS_SHEET,
    },
  ];
}

async function chooRuns(source: SourceRow): Promise<RawEventData[]> {
  const runs: RawEventData[] = [];
  for (const [slug, date] of CHOO_RUNS) {
    const result = await new ICalAdapter().fetch({ ...source, url: `${chooUrl(slug)}?ical=1` }, { days: 365 });
    if (result.errors.length > 0) throw new Error(`${slug}: ${result.errors.join("; ")}`);
    runs.push(expectOne(result.events, date, slug));
  }
  return runs;
}

/** Print each row, and refuse a day on which the kennel already has an event (any status). */
async function review(kennelCode: string, runs: RawEventData[]): Promise<void> {
  console.log(`\n=== ${kennelCode}: ${runs.length} run(s) to add ===`);
  for (const r of runs) {
    console.log(
      `  ${r.date} ${r.startTime ?? "--:--"} #${r.runNumber ?? "-"} | ${r.title ?? "(made from the run number)"}` +
        ` | hares: ${r.hares ?? "-"} | at: ${r.location ?? "-"}`,
    );
  }
  const taken = await prisma.event.findMany({
    where: {
      eventKennels: { some: { kennel: { kennelCode } } },
      date: { in: runs.map((r) => new Date(`${r.date}T12:00:00Z`)) },
    },
    select: { id: true, date: true, status: true },
  });
  if (taken.length > 0) {
    throw new Error(`${kennelCode} already has events: ${taken.map((e) => `${isoDay(e.date)} ${e.id} ${e.status}`).join(", ")}`);
  }
}

async function checkPlaceholders(): Promise<void> {
  console.log(`\n=== choochooh3: ${CHOO_PLACEHOLDERS.length} placeholder(s) to cancel ===`);
  for (const [id, date, slug] of CHOO_PLACEHOLDERS) {
    const e = await prisma.event.findUnique({
      where: { id },
      select: {
        date: true, title: true, status: true, sourceUrl: true, kennel: { select: { kennelCode: true } },
        _count: { select: { attendances: true, kennelAttendances: true } },
      },
    });
    if (
      !e || e.kennel.kennelCode !== "choochooh3" || isoDay(e.date) !== date || e.status !== "CONFIRMED"
      || e.sourceUrl !== chooUrl(slug) || e._count.attendances + e._count.kennelAttendances > 0
    ) {
      throw new Error(`Placeholder ${id} (${date}) is not the reviewed row`);
    }
    console.log(`  ${date} | ${e.title} | ${id}`);
  }
}

async function merge(source: SourceRow, runs: RawEventData[]): Promise<void> {
  const r = await processRawEvents(source.id, runs);
  console.log(
    `  ${source.name}: created=${r.created} updated=${r.updated} skipped=${r.skipped} blocked=${r.blocked} errors=${r.eventErrors}`,
  );
  if (r.created !== runs.length) {
    throw new Error(`${source.name}: expected ${runs.length} new events. ${r.eventErrorMessages.join("; ")}`);
  }
}

async function main(): Promise<void> {
  console.log(`Mode: ${APPLY ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);
  const chh3 = await loadSource("Charleston Heretics Meetup");
  const mass = await loadSource("MASS H3 Hareline Sheet");
  const choo = await loadSource("Choo-Choo H3 iCal Feed");

  const plan = [
    { code: "chh3", source: chh3, runs: await charlestonRuns(chh3) },
    { code: "massh3", source: mass, runs: await massRuns() },
    { code: "choochooh3", source: choo, runs: await chooRuns(choo) },
  ];
  for (const p of plan) await review(p.code, p.runs);
  await checkPlaceholders();

  const total = plan.reduce((n, p) => n + p.runs.length, 0);
  console.log(`\nTotal: ${total} runs to add, ${CHOO_PLACEHOLDERS.length} placeholders to cancel.`);
  if (!APPLY) {
    console.log("Dry run complete. Re-run with BACKFILL_APPLY=1 to write to DB.");
    return;
  }

  for (const p of plan) await merge(p.source, p.runs);
  const { count } = await prisma.event.updateMany({
    where: { id: { in: CHOO_PLACEHOLDERS.map(([id]) => id) }, status: "CONFIRMED" },
    data: { status: "CANCELLED" },
  });
  console.log(`  Placeholders cancelled: ${count}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
