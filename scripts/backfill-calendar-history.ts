/**
 * One-shot load of old runs from Google Calendars HashTracks already reads, one club at a time:
 * #3750 Flour City, #3917 Honolulu H5, #4087 Key West, #4107 Keep Austin Weird, #4122 Kimchi,
 * #4180 Knightvillian, #4225 jHavelina, #4299 Larrikins, #4305 LAH3.
 *
 * Reads each calendar through its own adapter with a wide window, keeps the club's runs
 * (`pickRuns` in scripts/lib/calendar-history.ts) and merges them, bound to the calendar's
 * source. It only adds runs: a day on which the club already has an event, cancelled ones
 * included, is left alone. The live sources' `scrapeDays` stay as they are, and every row is
 * older than the window any of the club's sources reconciles, so no scrape can cancel it.
 *
 * `approved` holds the row count and digest of the rehearsal the owner approved. If a calendar
 * has changed since, that club stops with an error and has to be looked at again.
 *
 *   Dry run:  npx tsx scripts/backfill-calendar-history.ts [--club <code>] [--list]
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-calendar-history.ts
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { GoogleCalendarAdapter } from "@/adapters/google-calendar/adapter";
import type { RawEventData } from "@/adapters/types";
import { scanArchiveForPii } from "@/lib/backfill/pii";
import { prisma } from "@/lib/db";
import { mergeAndReport } from "./lib/backfill-reporting";
import { digestOf, pickRuns, type ClubHistory } from "./lib/calendar-history";
import { homeAddressMentions } from "./lib/home-address";

/** Reaches back to January 2010; the oldest of these calendars starts in February 2012. */
const DAYS = 6200;
const DAY_MS = 86_400_000;
const MEETING = String.raw`mis-?\s?man|mis\s?management|\bmeeting\b|\bmtg\b|bored m`;

export const CLUBS: ClubHistory[] = [
  {
    kennel: "flour-city",
    approved: { rows: 315, digest: "4ecbaed20ea60f99" },
    sourceName: "Flour City H3 Google Calendar",
    timezone: "America/New_York",
    before: "2025-03-16",
    notRuns: new RegExp(`${MEETING}|cheap bastards|holiday party|flour city weekend$|winterhash prelube|winter hash in ithaca|moved to|postponed|trail needed|mcc presents|drinking practice`, "i"),
    unsure: /central ny easter/i,
  },
  {
    kennel: "h5-hi",
    approved: { rows: 79, digest: "9214ef029f735dfb" },
    sourceName: "Honolulu H5 Google Calendar",
    timezone: "Pacific/Honolulu",
    before: "2014-11-01",
    numbers: [1600, 1757],
  },
  {
    kennel: "kwh3",
    approved: { rows: 298, digest: "fbdd161bf07c09fd" },
    sourceName: "Key West H3 Google Calendar",
    timezone: "America/New_York",
    before: "2020-10-10",
    notRuns: new RegExp(`${MEETING}|\\bparty\\b|parade|happy hour|burlesque|snorkel|cruise|snowballs|jrh3|savannah|brc hash|south florida|^miami|orphans|choir practice|drinking pra|elections|erections$|erecctions|no hash|cancelled|banquet|social|conch train|meet-n-greet|meetup|bogo|brunch|pirate bash|bike ride|begging brother|conch salute|muster|bridge run|market|masquerade|fantasy fest 20|hash weekend$|wedding`, "i"),
    // The second half names hares: the club titled some 2012-13 runs with nothing else.
    runWords: /\b(?:hash|trail|kwh3|key west h3|hares?|bash|pub crawl)\b|toto ?mcsc|just (?:aaron|rafy|katherine)|bloody treasure|schoolhouse cock/i,
    numbers: [380, 760],
  },
  {
    kennel: "kawh3",
    approved: { rows: 554, digest: "ab79aaa15e851d58" },
    sourceName: "Keep Austin Weird H3 Calendar",
    timezone: "America/Chicago",
    before: "2025-03-27",
    notRuns: new RegExp(`${MEETING}|^ah3|austin h3|full moon|moon trail|moontrail|moonie|houston h3|eatme|sah3|on the rag|\\botr\\b|ragnarok|ch3 hash ball|kiss my h|hill country|guano|wolf moon|cold moon|winter moon|buck moon|snow moon|moon-eve|bark at the moon|south lamar slam|atx|kaw! social|happy hour|kawmmunity|munnity|erections|elections|postponed|taco hash|recruitment|movie and|planning|\\bparty$|pre-lube$|bdsmh3|tour de hash|nbh5|cow print|rainbow campout 2023`, "i"),
    numbers: [14, 600],
    numberedAs: /ka+w/i,
  },
  {
    kennel: "kimchi-h3",
    approved: { rows: 156, digest: "40e342ae1ee4f430" },
    sourceName: "Colorado Springs H3 Calendar",
    timezone: "America/Denver",
    before: "2025-12-27",
    notRuns: new RegExp(`${MEETING}|choir|moved to`, "i"),
    numbers: [326, 598],
    // Kimchi's #408 and #594, whose titles don't name the club.
    alsoMine: /^#408 - |\bCKH3 #\d/,
  },
  {
    kennel: "knightvillian",
    approved: { rows: 16, digest: "66f9a680cffddc76" },
    sourceName: "PorMe H3 Google Calendar",
    timezone: "America/New_York",
    before: "2025-05-15",
  },
  {
    kennel: "jhav-h3",
    approved: { rows: 390, digest: "216ba7351ce4669b" },
    sourceName: "jHavelina H3 Google Calendar",
    timezone: "America/Phoenix",
    before: "2025-12-26",
    notRuns: new RegExp(`${MEETING}|miss?.?man|hash?h?y hour|hahsy|hash hour|splatty hour|sky bar @|kon tiki @|depot bar|borderlands brewing|drinking practice|choir practice|honey badger|hbh3|otoh?3|oto h3|cholla|happy['’]?s|homeless hasher|pot ?luck|gift exchange|super sport|screening|oktoberfest|planning|hops and pizza|danny['’]s delight|disc golf|non hash|next jh3|valentines|bar crawl hashy|new crew|xxxmas$|slosh ball|huachuca|isol?ated hash #4 alt`, "i"),
    unsure: /club crawl|christmas eve pub crawl|rdr pub crawl|blow shit up|blowing up|world peace|visitors at the hash|red\.\.\.dress|hangover hash|horrible hashy|camp ?out|bigelow/i,
    numbers: [1640, 2070],
  },
  {
    kennel: "larrikins",
    approved: { rows: 69, digest: "bc63ece99c6f9459" },
    sourceName: "Carolina Larrikins Google Calendar",
    timezone: "America/New_York",
    // From April 2020 the calendar holds only its bare repeating entry.
    before: "2020-03-19",
    notRuns: new RegExp(`${MEETING}|swh3|burvegas|black ?beard|southern pines|cape fear|ctrh3|poppycock|gimpy|trivia|flyer saucer|world cup|committee|social|brunch|pre-lube$|^campout$|plan 20|thirsty thursday|404 hunt|trash float|party$|fifth wedn\\.?$|farewell`, "i"),
    runWords: /larrikins|clh3|\bwed\b|wedn|third wed|green dress|beer mile|dr\. lot|4\/20|taxes/i,
  },
  {
    kennel: "lah3",
    approved: { rows: 693, digest: "bee50bf506ba81e8" },
    sourceName: "LAH3 Google Calendar",
    timezone: "America/Los_Angeles",
    before: "2025-12-20",
    notRuns: new RegExp(`${MEETING}|^(?!.*\\bhash$).*e?rr?ections!?$|marathon$|marathon (?:beer|21)|m@rathon|m['’]thon|goats?\\b|drinking practice|moontain|going away party|jth3|east los h3|get a life|canadian thanksgiving|see mon|lah3 campout$`, "i"),
    unsure: /retributions|full moon|campout 20|mermaid campout$/i,
    numbers: [1650, 2400],
  },
];

/** Days on which the club already has an event, whatever its status. */
async function takenDays(kennel: string): Promise<Set<string>> {
  const events = await prisma.event.findMany({
    where: { OR: [{ kennel: { kennelCode: kennel } }, { eventKennels: { some: { kennel: { kennelCode: kennel } } } }] },
    select: { date: true },
  });
  return new Set(events.map((e) => e.date.toISOString().slice(0, 10)));
}

/** The first day that a scrape of any of the club's sources can still reconcile. */
async function reconcileFloor(kennel: string): Promise<string> {
  const { _max } = await prisma.source.aggregate({
    where: { enabled: true, kennels: { some: { kennel: { kennelCode: kennel } } } },
    _max: { scrapeDays: true },
  });
  return new Date(Date.now() - ((_max.scrapeDays ?? 90) + 1) * DAY_MS).toISOString().slice(0, 10);
}

function report(club: ClubHistory, runs: RawEventData[], leftOut: ReturnType<typeof pickRuns>["leftOut"], list: boolean): void {
  const reasons = Object.groupBy(leftOut, (row) => row.reason);
  const count = (has: (row: RawEventData) => unknown) => runs.filter(has).length;
  console.log(`  ${runs.length} runs, ${runs[0]?.date} to ${runs.at(-1)?.date}, digest ${digestOf(runs)}`);
  console.log(`  with number ${count((r) => r.runNumber)}, hares ${count((r) => r.hares)}, venue ${count((r) => r.location)}`);
  console.log(`  left out: ${Object.entries(reasons).map(([reason, rows]) => `${reason} ${rows?.length}`).join(", ") || "none"}`);
  if (!list) return;
  for (const run of runs) console.log(`    + ${run.date} ${run.runNumber ?? ""} ${run.title ?? "-"}`);
  for (const row of leftOut) console.log(`    - ${row.date} [${row.reason}] ${row.title}`);
}

async function loadClub(club: ClubHistory, apply: boolean, list: boolean): Promise<void> {
  console.log(`\n${club.kennel} (${club.sourceName})`);
  const source = await prisma.source.findFirstOrThrow({ where: { name: club.sourceName, type: "GOOGLE_CALENDAR" } });
  const result = await new GoogleCalendarAdapter().fetch(source, { days: DAYS });
  if (result.errors.length > 0) throw new Error(`${club.kennel}: the calendar read failed: ${result.errors[0]}`);

  const picked = pickRuns(result.events, club);
  report(club, picked.runs, picked.leftOut, list);
  // The calendar's own links hold its id, which can be an email address the page shows anyway.
  const pii = scanArchiveForPii(picked.runs.map((run) => ({ ...run, sourceUrl: undefined })));
  if (pii.length > 0) throw new Error(`${club.kennel}: private details left in ${pii.length} fields: ${JSON.stringify(pii.slice(0, 5))}`);
  const homes = picked.runs.filter((run) => homeAddressMentions(`${run.location ?? ""}\n${run.description ?? ""}`).length > 0);
  if (homes.length > 0) throw new Error(`${club.kennel}: a home address may be left on ${homes.map((run) => run.date).join(", ")}`);
  const floor = await reconcileFloor(club.kennel);
  const reachable = picked.runs.filter((run) => run.date >= floor);
  if (reachable.length > 0) throw new Error(`${club.kennel}: ${reachable.length} rows from ${floor} on, where a scrape could cancel them`);

  const taken = await takenDays(club.kennel);
  const runs = picked.runs.filter((run) => !taken.has(run.date));
  console.log(`  to add: ${runs.length} (${picked.runs.length - runs.length} on days that already have an event)`);
  if (!apply || runs.length === 0) return;
  if (club.approved?.digest !== digestOf(picked.runs)) {
    throw new Error(`${club.kennel}: not the ${club.approved?.rows ?? 0} rows that were approved (${club.approved?.digest ?? "none"})`);
  }
  const merged = await mergeAndReport(source.id, runs);
  if (merged.created !== runs.length) throw new Error(`${club.kennel}: ${merged.created} of ${runs.length} runs added`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { club: { type: "string" }, list: { type: "boolean", default: false } } });
  const apply = process.env.BACKFILL_APPLY === "1";
  console.log(`Mode: ${apply ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);
  try {
    for (const club of CLUBS) {
      if (!values.club || values.club === club.kennel) await loadClub(club, apply, values.list);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("backfill-calendar-history.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
