/**
 * One-shot repair of Choo-Choo H3's January-April 2026 runs (#3350 follow-up).
 * The kennel was onboarded in April 2026 from an upcoming-only page, so:
 *
 *  - #69+21, #69+22 and #69+23 (January-March) were never read. They are added.
 *  - #69+24 (18 April) was cancelled by reconcile the day after it ran, when the
 *    page dropped it. It is restored through the merge pipeline.
 *
 * The kennel posted a write-up of all four. Rows come from each event's own
 * `?ical=1` file through the live adapter, except January: its calendar entry was
 * never updated from a Sunday 11 January draft, so that row follows the kennel's
 * announcement post (Saturday 10 January, with venue and hare).
 *
 * Aborts before writing if a source or prod row is not what was reviewed.
 *
 * Applied to prod on 16 December 2026: 3 runs added, 1 restored. Kept as the record of
 * that change; it aborts if run again.
 *
 *   Dry run:  BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/backfill-choochoo-early-2026.ts
 *   Apply:    BACKFILL_APPLY=1 BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/backfill-choochoo-early-2026.ts
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { safeFetch } from "@/adapters/safe-fetch";
import { ICalAdapter } from "@/adapters/ical/adapter";
import type { RawEventData } from "@/adapters/types";
import { processRawEvents } from "@/pipeline/merge";

const APPLY = process.env.BACKFILL_APPLY === "1";
const KENNEL = "choochooh3";
const SITE = "https://choochooh3.com";

const CALENDAR_RUNS: readonly (readonly [slug: string, date: string])[] = [
  ["hash-mardi-gras", "2026-02-07"],
  ["hash-march-hare", "2026-03-21"],
  ["hash-analversary", "2026-04-18"],
];
const RESTORE = { id: "cmnxbk6dy000204jssehi4x43", date: "2026-04-18", url: `${SITE}/event/hash-analversary/` };

/** Text the January announcement must still contain, whitespace collapsed. */
const JANUARY_FACTS = ["#69+21", "Saturday, January 10", "2pm", "Cardboard Hill in Renaissance Park", "20 Cherokee Blvd", "Timothy Leery"];

async function januaryRun(): Promise<RawEventData> {
  const res = await safeFetch(`${SITE}/wp-json/wp/v2/posts?after=2026-01-05T00:00:00&before=2026-01-06T00:00:00`);
  if (!res.ok) throw new Error(`January post: HTTP ${res.status}`);
  const posts = (await res.json()) as { link: string; content: { rendered: string } }[];
  if (!Array.isArray(posts) || posts.length !== 1) throw new Error("January post: expected exactly one");
  const text = posts[0].content.rendered.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const missing = JANUARY_FACTS.filter((f) => !text.includes(f));
  if (missing.length > 0) throw new Error(`January post no longer says: ${missing.join("; ")}`);

  const location = "Cardboard Hill in Renaissance Park, 20 Cherokee Blvd, Chattanooga, TN";
  return {
    date: "2026-01-10",
    kennelTags: [KENNEL],
    title: "Hash #69+21 - I Have a Wet Dream",
    startTime: "14:00",
    hares: "Timothy Leery",
    location,
    locationUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`,
    description: [
      "The first hash of 2026, #69+21. Meet at Cardboard Hill in Renaissance Park (the one next to the Northshore Starbucks).",
      "Distance: 2 Turkey / 4 Eagle", "Cost: $0", "Shiggy: Yes", "Dog-Friendly: Yes", "Kid-Friendly: Yes",
    ].join("\n"),
    sourceUrl: posts[0].link,
  };
}

async function main(): Promise<void> {
  console.log(`Mode: ${APPLY ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);
  const sources = await prisma.source.findMany({ where: { name: "Choo-Choo H3 iCal Feed", enabled: true } });
  if (sources.length !== 1) throw new Error(`Expected one enabled Choo-Choo source, found ${sources.length}`);
  const source = sources[0];

  const runs = [await januaryRun()];
  for (const [slug, date] of CALENDAR_RUNS) {
    const { events, errors } = await new ICalAdapter().fetch({ ...source, url: `${SITE}/event/${slug}/?ical=1` }, { days: 400 });
    if (errors.length > 0 || events.length !== 1 || events[0].date !== date) {
      throw new Error(`${slug}: expected one row on ${date}. ${errors.join("; ")}`);
    }
    runs.push(events[0]);
  }

  // Through 11 January too: the calendar's draft date must not be in prod either.
  const days = [...runs.map((r) => r.date), "2026-01-11"].map((d) => new Date(`${d}T12:00:00Z`));
  const existing = await prisma.event.findMany({
    where: { date: { in: days }, eventKennels: { some: { kennel: { kennelCode: KENNEL } } } },
    select: { id: true, date: true, status: true, sourceUrl: true, adminCancelledAt: true },
  });
  const [old] = existing;
  if (
    existing.length !== 1 || old.id !== RESTORE.id || old.date.toISOString().slice(0, 10) !== RESTORE.date
    || old.status !== "CANCELLED" || old.adminCancelledAt !== null || old.sourceUrl !== RESTORE.url
  ) {
    throw new Error(`Prod rows differ from the review: ${existing.map((e) => `${e.id} ${e.status}`).join(", ") || "none"}`);
  }

  for (const r of runs) {
    const action = r.date === RESTORE.date ? "RESTORE" : "ADD    ";
    console.log(`  ${action} ${r.date} ${r.startTime} | ${r.title} | hares: ${r.hares} | at: ${r.location}`);
  }
  console.log(`Total: ${runs.length - 1} runs to add, 1 to restore.`);
  if (!APPLY) {
    console.log("Dry run complete. Re-run with BACKFILL_APPLY=1 to write to DB.");
    return;
  }

  const m = await processRawEvents(source.id, runs);
  console.log(`  created=${m.created} updated=${m.updated} skipped=${m.skipped} blocked=${m.blocked} errors=${m.eventErrors}`);
  const restored = await prisma.event.findUnique({ where: { id: RESTORE.id }, select: { status: true } });
  if (m.created !== runs.length - 1 || restored?.status !== "CONFIRMED") {
    throw new Error(`Unexpected result; 18 April is ${restored?.status}. ${m.eventErrorMessages.join("; ")}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
