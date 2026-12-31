/**
 * One-shot load of single runs that a source lists but a normal scrape can no longer reach.
 *
 *   klj   KL Junior H3, 11 runs of 2016-2020 whose posts were undated or misdated (#4249)
 *   lvh3  Las Vegas H3 #1717 and #1746, posted without a category (#4345)
 *   gsh3  Grand Strand H3 #199: Facebook hides the event from logged-out visitors, so the
 *         scraper never sees it. Copied by hand from the event page (#3939)
 *
 * Only the named runs go through the merge pipeline, so nothing stored is merged again.
 *
 *   Dry run:  BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/load-missing-runs-dec-2026.ts klj
 *   Apply:    the same with BACKFILL_APPLY=1
 */
import "dotenv/config";
import type { RawEventData } from "@/adapters/types";
import { fetchTribeEvents } from "@/adapters/tribe-events";
import { fetchAllWordPressPosts } from "@/adapters/wordpress-api";
import { parseKljPost } from "@/adapters/html-scraper/klj-h3";
import { buildLvh3RawEvent, LVH3_MAX_EVENTS, routeLvh3Event } from "@/adapters/html-scraper/lvh3";
import { runBackfillScript, type RunBackfillScriptOptions } from "./lib/backfill-runner";

const KLJ_RUNS = [425, 426, 430, 431, 434, 438, 446, 464, 465, 466, 469];
const LVH3_RUNS = [1717, 1746];

/** `events`, checked to be exactly one row for each of `runNumbers`. */
function exactly(runNumbers: readonly number[], events: RawEventData[]): RawEventData[] {
  const found = events.map((e) => e.runNumber).sort((a, b) => (a ?? 0) - (b ?? 0));
  if (found.join() !== runNumbers.join()) throw new Error(`Expected runs ${runNumbers.join()}, got ${found.join()}`);
  for (const e of events) console.log(`  #${e.runNumber} ${e.date} ${e.startTime} | ${e.title ?? "-"} | ${e.location ?? "-"} | ${e.hares ?? "-"}`);
  return events;
}

async function fetchKlj(): Promise<RawEventData[]> {
  // Oldest post first: #431 was posted again in June, after it was held.
  const posts = (await fetchAllWordPressPosts("https://www.kljhhh.org")).sort((a, b) => a.date.localeCompare(b.date));
  const byRun = new Map<number, RawEventData>();
  for (const post of posts) {
    const parsed = parseKljPost(post);
    const run = parsed.ok ? parsed.event.runNumber : undefined;
    if (parsed.ok && run && KLJ_RUNS.includes(run) && !byRun.has(run)) byRun.set(run, parsed.event);
  }
  for (const event of byRun.values()) {
    // Leave out the asides in brackets. #464's lists children, which the adapter splits on its commas.
    const hares = event.hares?.split(", ").map((hare) => hare.split(" (")[0]);
    event.hares = (event.runNumber === 464 ? hares?.filter((hare) => /family|ragazzi/.test(hare)) : hares)?.join(", ");
  }
  return exactly(KLJ_RUNS, [...byRun.values()]);
}

async function fetchLvh3(): Promise<RawEventData[]> {
  const baseUrl = "https://lvh3.org";
  const result = await fetchTribeEvents(baseUrl, { perPage: 50, maxEvents: LVH3_MAX_EVENTS, startDate: "2025-02-01" });
  if (result.error) throw new Error(`Tribe API failed: ${result.error.message}`);
  const events = result.events
    .filter((e) => routeLvh3Event(e, () => null) === "lv-h3")
    .map((e) => buildLvh3RawEvent(e, "lv-h3", baseUrl))
    .filter((e) => !!e.runNumber && LVH3_RUNS.includes(e.runNumber));
  return exactly(LVH3_RUNS, events);
}

const GSH3_199: RawEventData = {
  date: "2026-11-06",
  startTime: "17:30",
  kennelTags: ["gsh3"],
  runNumber: 199,
  title: "Trail #199 Tutu 200th Weekend Bar Crawl",
  hares: "Pretty Bi, Lesbian",
  location: "Imaginations Costume & Dance",
  locationStreet: "3268 Waccamaw Blvd, Myrtle Beach, SC",
  cost: "$20",
  description: [
    "Start the weekend off with pour decisions! Put on a tutu and help us celebrate keeping the show going for 200 trails!",
    "Start: parking area behind Imaginations and Magoo’s",
    "Bring: your ID, cash or card, and a light cuz it’s gonna be dark.",
    "No virgins please.",
  ].join("\n"),
  sourceUrl: "https://www.facebook.com/events/3517082681805809/",
  externalLinks: [{ url: "https://www.facebook.com/events/3517082681805809/", label: "Facebook event" }],
};

const LOADS: Record<string, RunBackfillScriptOptions> = {
  klj: {
    sourceName: "KL Junior H3 Website", kennelTimezone: "Asia/Kuala_Lumpur",
    label: "Reading the KL Junior posts", fetchEvents: fetchKlj,
  },
  lvh3: {
    sourceName: "Las Vegas H3 Events", kennelTimezone: "America/Los_Angeles",
    label: "Reading the lvh3.org calendar", fetchEvents: fetchLvh3,
  },
  gsh3: {
    sourceName: "Grand Strand H3 Facebook Hosted Events", kennelTimezone: "America/New_York",
    label: "Grand Strand H3 #199", fetchEvents: async () => exactly([199], [GSH3_199]),
  },
};

const load = LOADS[process.argv[2] ?? ""];
if (!load) {
  console.error(`Usage: npx tsx scripts/load-missing-runs-dec-2026.ts <${Object.keys(LOADS).join("|")}>`);
  process.exit(1);
}
runBackfillScript(load).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
