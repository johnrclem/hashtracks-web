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
import { addDays, isoDay } from "@/lib/backfill/canonical";
import { scanArchiveForPii } from "@/lib/backfill/pii";
import { occupiedDates } from "@/lib/backfill/plan";
import { prisma } from "@/lib/db";
import { mergeAndReport } from "./lib/backfill-reporting";
import { digestOf, pickRuns, type ClubHistory } from "./lib/calendar-history";
import { hasContact, homeAddressMentions } from "./lib/home-address";

/** Reaches back to January 2010; the oldest of these calendars starts in February 2012. */
const DAYS = 6200;

export const CLUBS: ClubHistory[] = [
  {
    kennel: "flour-city",
    approved: { rows: 315, digest: "a84e00cd6458f597" },
    hide: ["2019-06-22", "2020-09-17", "2023-07-20", "2023-10-15", "2024-06-27", "2024-12-01", "2024-12-29", "2025-02-23"],
    sourceName: "Flour City H3 Google Calendar",
    before: "2025-03-16",
    notRuns: [
      "cheap bastards", "holiday party", "winterhash prelube", "winter hash in ithaca", "moved to", "postponed",
      "trail needed", "mcc presents", "drinking practice", /flour city weekend$/i,
    ],
    unsure: /central ny easter/i,
  },
  {
    kennel: "h5-hi",
    approved: { rows: 79, digest: "ba5e1f7acd33f4b7" },
    hide: ["2014-02-11", "2014-03-18"],
    sourceName: "Honolulu H5 Google Calendar",
    before: "2014-11-01",
    numbers: [1600, 1757],
  },
  {
    kennel: "kwh3",
    approved: { rows: 294, digest: "b0d2c77dea23c335" },
    // A booked cruise, a wedding, the town's bike ride and a festival listing.
    notOn: ["2018-07-02", "2018-09-02", "2018-10-21", "2019-04-20"],
    hide: ["2013-12-21", "2014-08-02", "2015-07-04", "2019-01-12", "2019-06-01"],
    sourceName: "Key West H3 Google Calendar",
    before: "2020-10-10",
    notRuns: [
      "parade", "happy hour", "burlesque", "snorkel", "cruise", "snowballs", "jrh3", "savannah", "brc hash", "south florida",
      "orphans", "choir practice", "drinking pra", "elections", "erecctions", "no hash", "cancelled", "banquet", "social",
      "conch train", "meet-n-greet", "meetup", "bogo", "brunch", "pirate bash", "bike ride", "begging brother", "conch salute",
      "muster", "bridge run", "market", "masquerade", "fantasy fest 20", "wedding", /\bparty\b/i, /^miami/i, /erections$/i,
      /hash weekend$/i,
    ],
    // The second half names hares: the club titled some 2012-13 runs with nothing else.
    runWords: /\b(?:hash|trail|kwh3|key west h3|hares?|bash|pub crawl)\b|toto ?mcsc|just (?:aaron|rafy|katherine)|bloody treasure|schoolhouse cock/i,
    numbers: [380, 760],
  },
  {
    kennel: "kawh3",
    approved: { rows: 553, digest: "2d9751fbebd27985" },
    // A member's New Year open house.
    notOn: ["2022-12-31"],
    hide: ["2015-05-07", "2017-01-05", "2017-10-12", "2018-11-22", "2019-09-19", "2019-11-28", "2021-12-23", "2022-11-24", "2022-12-22", "2023-11-23", "2024-04-13"],
    sourceName: "Keep Austin Weird H3 Calendar",
    before: "2025-03-27",
    notRuns: [
      "austin h3", "full moon", "moon trail", "moontrail", "moonie", "houston h3", "eatme", "sah3", "on the rag", "ragnarok",
      "ch3 hash ball", "kiss my h", "hill country", "guano", "wolf moon", "cold moon", "winter moon", "buck moon", "snow moon",
      "moon-eve", "bark at the moon", "south lamar slam", "atx", "kaw! social", "happy hour", "kawmmunity", "munnity",
      "erections", "elections", "postponed", "taco hash", "recruitment", "movie and", "planning", "bdsmh3", "tour de hash",
      "nbh5", "cow print", "rainbow campout 2023", /^ah3/i, /\botr\b/i, /\bparty$/i, /pre-lube$/i,
    ],
    numbers: [14, 600],
    numberedAs: /ka+w/i,
  },
  {
    kennel: "kimchi-h3",
    approved: { rows: 156, digest: "100d52fef7225647" },
    hide: ["2017-10-06"],
    sourceName: "Colorado Springs H3 Calendar",
    before: "2025-12-27",
    notRuns: [
      "choir", "moved to",
    ],
    numbers: [326, 598],
    // Kimchi's #408 and #594, whose titles don't name the club.
    alsoMine: /(?:^#408 - )|\bCKH3 #\d/,
  },
  {
    kennel: "knightvillian",
    approved: { rows: 16, digest: "ef8132bea2c0b593" },
    sourceName: "PorMe H3 Google Calendar",
    before: "2025-05-15",
  },
  {
    kennel: "jhav-h3",
    approved: { rows: 391, digest: "57be21f59475ae6d" },
    // Mr. Happy's H3 hosted that day.
    notOn: ["2024-05-25"],
    hide: ["2018-07-07", "2020-02-29", "2021-04-24", "2021-06-19", "2021-09-11", "2022-01-08", "2022-03-19", "2024-11-30", "2025-04-19"],
    sourceName: "jHavelina H3 Google Calendar",
    before: "2025-12-26",
    notRuns: [
      "hahsy", "hash hour", "splatty hour", "sky bar @", "kon tiki @", "depot bar", "borderlands brewing", "drinking practice",
      "choir practice", "honey badger", "hbh3", "oto h3", "cholla", "homeless hasher", "gift exchange", "super sport",
      "screening", "oktoberfest", "planning", "hops and pizza", "disc golf", "non hash", "next jh3", "valentines",
      "bar crawl hashy", "new crew", "slosh ball", "huachuca", /miss?.?man/i, /hash?h?y hour/i, /otoh?3/i, /happy['’]?s/i,
      /pot ?luck/i, /danny['’]s delight/i, /xxxmas$/i, /isol?ated hash #4 alt/i,
    ],
    unsure: /club crawl|christmas eve pub crawl|rdr pub crawl|blow shit up|blowing up|world peace|visitors at the hash|red\.\.\.dress|hangover hash|horrible hashy|camp ?out|bigelow/i,
    numbers: [1640, 2070],
  },
  {
    kennel: "larrikins",
    approved: { rows: 69, digest: "eb449f1c436fa092" },
    sourceName: "Carolina Larrikins Google Calendar",
    // From April 2020 the calendar holds only its bare repeating entry.
    before: "2020-03-19",
    notRuns: [
      "swh3", "burvegas", "southern pines", "cape fear", "ctrh3", "poppycock", "gimpy", "trivia", "flyer saucer", "world cup",
      "committee", "social", "brunch", "plan 20", "thirsty thursday", "404 hunt", "trash float", "farewell", /black ?beard/i,
      /pre-lube$/i, /^campout$/i, /party$/i, /fifth wedn\.?$/i,
    ],
    runWords: /larrikins|clh3|\bwed\b|wedn|third wed|green dress|beer mile|dr\. lot|4\/20|taxes/i,
  },
  {
    kennel: "lah3",
    approved: { rows: 693, digest: "51230ac2c7205f2f" },
    hide: ["2012-04-23", "2015-05-18", "2020-05-16", "2021-08-28", "2021-12-27", "2024-09-28"],
    sourceName: "LAH3 Google Calendar",
    before: "2025-12-20",
    notRuns: [
      "m@rathon", "drinking practice", "moontain", "going away party", "jth3", "east los h3", "get a life",
      "canadian thanksgiving", "see mon", /^(?!.*\bhash$).*e?rr?ections!?$/i, /marathon$/i, /marathon (?:beer|21)/i,
      /m['’]thon/i, /goats?\b/i, /lah3 campout$/i,
    ],
    unsure: /retributions|full moon|campout 20|(?:mermaid campout$)/i,
    numbers: [1650, 2400],
  },
];

/** The first day that a scrape of any of the club's sources can still reconcile. */
async function reconcileFloor(kennel: string): Promise<string> {
  const { _max } = await prisma.source.aggregate({
    where: { enabled: true, kennels: { some: { kennel: { kennelCode: kennel } } } },
    _max: { scrapeDays: true },
  });
  return addDays(isoDay(new Date()), -((_max.scrapeDays ?? 90) + 1));
}

function report(club: ClubHistory, runs: RawEventData[], leftOut: ReturnType<typeof pickRuns>["leftOut"], list: boolean): void {
  const count = (has: (row: RawEventData) => unknown) => runs.filter(has).length;
  console.log(`  ${runs.length} runs, ${runs[0]?.date} to ${runs.at(-1)?.date}, digest ${digestOf(runs)}`);
  console.log(`  with number ${count((r) => r.runNumber)}, hares ${count((r) => r.hares)}, venue ${count((r) => r.location)}`);
  const leftOutCounts = [...Map.groupBy(leftOut, (row) => row.reason)].map(([reason, rows]) => `${reason} ${rows.length}`);
  console.log(`  left out: ${leftOutCounts.join(", ") || "none"}`);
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
  // `sourceUrl` holds the calendar's id, which can be the club's public email address.
  const pii = scanArchiveForPii(picked.runs.map((run) => ({ ...run, sourceUrl: undefined })));
  const left = picked.runs.filter((run) => {
    const texts = [run.title, run.location, run.description].filter((text): text is string => !!text);
    return texts.some(hasContact) || homeAddressMentions(texts.join("\n")).length > 0;
  });
  if (pii.length + left.length > 0) throw new Error(`${club.kennel}: private details left in ${pii.length} fields and on ${left.map((run) => run.date).join(", ")}`);
  const floor = await reconcileFloor(club.kennel);
  const reachable = picked.runs.filter((run) => run.date >= floor);
  if (reachable.length > 0) throw new Error(`${club.kennel}: ${reachable.length} rows from ${floor} on, where a scrape could cancel them`);

  const { id: kennelId } = await prisma.kennel.findUniqueOrThrow({ where: { kennelCode: club.kennel }, select: { id: true } });
  const taken = await occupiedDates(kennelId, picked.runs.map((run) => run.date));
  const runs = picked.runs.filter((run) => !taken.has(run.date));
  console.log(`  to add: ${runs.length} (${picked.runs.length - runs.length} on days that already have an event)`);
  // Merge moves an event that has a row's link to the row's date, so a link that is already stored stops the load.
  const known = await prisma.event.count({ where: { sourceUrl: { in: runs.flatMap((run) => run.sourceUrl ?? []) } } });
  if (known > 0) throw new Error(`${club.kennel}: ${known} of these entries are already stored on another day`);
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
