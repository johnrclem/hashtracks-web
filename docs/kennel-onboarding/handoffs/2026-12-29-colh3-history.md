# Onboarding Handoff — ColH3 (colh3, Columbia, SC) history backfill, 206 runs (2007–2019) — 2026-12-29

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `colh3`. No new kennel, alias, region or adapter. It does need **one new disabled Source row** to own the rows (step 3). Put `Closes #3586` in the PR body.
> 1. Branch off a clean `main`: `onboard/colh3-history-20261229`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-29-colh3-history.data.json` to `scripts/data/colh3-history-2007-2019.json` (a plain array of 206 `RawEventData` rows).
> 3. Add the disabled archive source **"Columbian H3 Website Archive"** to `prisma/seed-data/sources.ts` (block below) and provision it in prod the way the West London row was (`sources.ts`, "West London Hash Previous-Runs Archive": seed row plus migration `20261105160000_add_2676_archive_sources`). ColH3's only sources today are four `STATIC_SCHEDULE` generators, which must not own real runs.
> 4. Add the loader `scripts/backfill-colh3-history.ts` (below), bound to that source.
> 5. Query prod read-only for `colh3` events dated 2007-06-30 to 2019-10-26, including cancelled or hidden ones. The public Past tab showed none (oldest 2025-12-21). If you find one, look at it before loading.
> 6. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 7. Dry-run. Expect `Total parsed: 206`, 2007-06-30 → 2019-10-26, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=206 updated=0 blocked=0`.
> 8. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 9. **After the owner applies:** check `blocked=0` and that https://www.hashtracks.xyz/kennels/colh3 shows 2007-06-30 as its oldest date.

## Summary
- Type: **history backfill** (issue #3586, `historical-events-gap`)
- Adapter: none. Frozen JSON, a ~30-line loader and one disabled seed Source row. Effort: small (data already curated).
- One-line: the kennel's own Google Site lists its runs from 2007 to 2019 on two index pages; 206 of them have a date that can be pinned and are loaded here with run number and date.

## Dedup result
- Kennel live: `colh3` (page slug `colh3`), seeded at `prisma/seed-data/kennels.ts` ("Columbian Hash House Harriers"). Sources: four "Columbian H3 Static Schedule (…)" rows, all `STATIC_SCHEDULE`.
- Earlier delivery: no `handoffs/*colh3*`, nothing matching in `scripts/data/`, and `gh pr list --search "colh3 backfill"` returns only profile and schedule PRs (#1725, #2274, #3701).
- On HashTracks: the Past tab of https://www.hashtracks.xyz/kennels/colh3, expanded fully in a browser on 2026-12-29, lists 25 events from 2025-12-21 to 2026-12-20, every one labelled "Usual schedule". Nothing dated 2019 or earlier. ⚠️ The database was not queried (step 5).

## Live source verification ✅
- **Pages:** `https://sites.google.com/site/columbianhhh/p480` ("HashFlash - Past Runs", links to photo albums) and `https://sites.google.com/site/columbianhhh/hash-trash` ("Hash Trash", links to write-ups). Both curl 200, server-rendered. `sites.google.com/robots.txt` disallows only `/feeds` and `/*/_/`.
- **Row shape:** one link per run, newest first, text such as `Run 862 16 Dec 2018`, `Run 787 Sunday Bloody Sunday 31 Jan`, `Run 494 12/16/07`, `Hash 606 2 Oct`, `Trail 859 4 Nov 2018`. No hares, venue or start time in the index.
- **Counts read on 2026-12-29:** Past Runs has 231 numbered rows (#460–#862). Hash Trash has 165 numbered rows, 8 of them covering more than one run (for example "Runs 666 - 669"), leaving 157 single-run numbers (#479–#883). Together: **271 single-run numbers**, #460 to #883. The issue's 279 probably also counts the runs inside multi-run rows.
- **Loaded: 206. Held out: 65** (list below).
- **Year:** 68 of the 206 rows state the year. The other 138 give day and month only; each sits between two rows with a stated year (at most 378 days apart). Taking the earliest year that keeps dates in run-number order counting forward, and the latest counting backward, gives the same year for every row, so each year is the only one that fits. A row where the two differed would have been held out; none did.
- **Cross-check against write-ups:** 81 of the Hash Trash links still load (Google Docs export or `/pub`; `docs.google.com/robots.txt` allows `/document`). Headings that carry a full date agree with the dataset for #479, #604, #606, #620, #640, #641, #665, #679, #686, #690, #707, #762 and #787, and the kennel's own pages for #506, #510, #511, #512 and #513 agree too. Ten of those are rows whose year was inferred. The opening text of each write-up was also searched for weekday names: one contradicted its index date (#698, held out below) and none of the others did (#628 "Tuesday evening", #662 "Sunday April 1st", #740 "last Saturday" all match).
- **Link health, as sampled:** of the Hash Trash links to new-style Google Docs, 51 loaded through export and 30 through `/pub`; 9 returned 401 (#854–#861 and #605); the old `docs.google.com/Doc?id=` links tried (#583, #515) and the Drive file for #883 returned 404. The 86 other Hash Trash links (old-style Doc links, Drive files, tinyurl) were not fetched. Past Runs links go to Picasa and Google Photos albums and were not fetched.
- **Future Runs page:** `…/futureruns` holds only the text "2024". Nothing to scrape on a schedule.

| Field | n filled / 206 | Notes |
|---|---|---|
| `date` | 206 | 68 with a stated year, 138 inferred as above |
| `runNumber` | 206 | from the row; no repeats, dates never go backwards as numbers rise |
| `title` | 55 | the row's own theme text ("Hangover Hash", "Sunday Bloody Sunday"); left unset otherwise so `merge.ts` writes "ColH3 Trail #N" |
| `hares` | 6 | only from a labelled `Hare:`/`Hares:` line directly under a dated heading: #510–#513 (site pages), #762, #787 (docs) |
| `location` | 1 | #526 "Aiken State Park" (in the row text) |
| `description` | 1 | #770: `Listed as "Campout 6-7 June".` |
| `sourceUrl` | 206 | the index page the date came from, plus `#run-N` (the page has no such anchor) so no two rows share a URL |
| `startTime` / `endTime` / `cost` / `locationUrl` / coords | 0 | not in the index |

Sample rows (verbatim index text → dataset):
1. `Run 479 30 Jun 07` → 2007-06-30 #479 "Pub Run"
2. `Run 512 - 15 June 2008` → 2008-06-15 #512, hare Smooth Groove
3. `Run 640 12 Sept` / `Run 640 Full Moon` → 2011-09-12 #640 "Full Moon" (write-up: "Full Moon Trail on 9/12/2011")
4. `Run 787 Sunday Bloody Sunday 31 Jan` → 2016-01-31 #787, hares Black Slider, Dick Magnet, and Gator Bait
5. `Run 883 26 October 2019` → 2019-10-26 #883

By year: 2007 10, 2008 28, 2009 32, 2010 25, 2011 21, 2012 24, 2013 19, 2014 12, 2015 10, 2016 8, 2017 4, 2018 9, 2019 4.

Weekdays: 158 Sunday, 17 Saturday, 31 on a weekday. Fourteen of the weekday rows are labelled as full-moon or holiday runs (#530, #549, #561, #570, #605, #614, #628, #640, #643, #672, #678, #704; #536 on 1 Jan; #576 "Christmas Lights Hash"). The other 17 have no stated reason and are loaded as posted: #491, #495, #496, #502, #513, #529, #551, #558, #567, #574, #588, #626, #659, #674, #692, #705, #870.

## Held out (65)
- **No day and month in either index (57):** 460, 461, 462, 464, 465, 466, 469, 480, 483, 486, 488, 489, 490, 499, 501, 516, 518, 527, 528, 534, 543, 544, 545, 546, 569, 571, 584, 585, 586, 590, 592, 596, 609, 610, 623, 630, 631, 634, 635, 650, 658, 661, 687, 708, 715, 720, 722, 724, 726, 755, 764, 772, 782, 791, 794, 800, 805. Many are named for a holiday ("Halloween Hash", "Red Dress Run 2012") but the day is not stated. Some write-ups give one in prose (#755 "November 8, 2014", #726 "Sunday Dec 8th", #480 "July 15th"); these were not used.
- **The two pages disagree and no write-up settles it (3):** #487 (Oct 7 vs Oct 8, 2007), #632 (26 June vs 3 July 2011), #786 (16 Jan 2016 vs 17 Jan).
- **The write-up contradicts the index (1):** #698 is listed as "24 Feb" (a Sunday in 2013), but its write-up says the pack "came together Monday night to pay homage to the moon".
- **Two-day event (1):** #566 ("26-27 Sept" vs "27 Sept (a twofer)").
- **Two run numbers on one date (3):** #615 ("Dec 21 In The Snow") shares 21 Dec 2010 with #614, whose write-up title names that night's lunar eclipse; #655 and #656 are both listed as 5 Feb 2012.
- **Not counted above:** the 8 multi-run Hash Trash rows (666–669 in three parts, 701 and 702, 636 and 637, 607 and 608, 551 and 552, 495 and 496), rows with no run number ("Halloween Trail 29 Oct", "Red Dress Run 2012 -- 11 Nov", "CH3's Five Hundredth Run"), and non-runs (meeting minutes, "Vista Nights"). Runs in a multi-run row that also have their own Past Runs row (#495, #496, #551, #607, #608, #636, #702) are loaded from that row.

## Page conflicts resolved
- **#510:** Past Runs "20 May 2008", Hash Trash "18 May 2008". Loaded as 2008-05-18: the kennel's `hash510` page is headed "18 May 2008".
- **#670:** Past Runs "12 May", Hash Trash "13 May". Loaded as 2012-05-12: the write-up is headed "12 May 2012".

## Caveats
- **Titles are the index's theme text as posted**, including generic ones ("Full Moon", "Campout", "F.L.A.S.H"). Credits and asides were dropped ("(thanks to Kim She Kum)", "(a twofer)", `(not "680")`, "and RA's sermon for the day").
- **#600 and #601** fall on consecutive days (14 and 15 Aug 2010), as do **#704 and #705** (25 and 26 Apr 2013). Loaded as posted.
- **#770** is listed as "Campout 6-7 June"; it is loaded on its first day with that note in `description`.
- **Hares and venues are mostly in free prose** in the write-ups (read in full for #620, #654, #665, #700; opening lines for the rest). Six labelled hare lines were used. Four more were seen and skipped: the shared #607/#608 doc (two `Hares:` lines, one per run), #662 (inside a day-by-day story), #703 ("FingerMe and NNSean (but see below)") and #704 (hare named in the heading). A later pass could read the write-ups, but most of it is transcription from narrative.
- **Hash Trash dates can be a day off.** That page was wrong by a day for #670 and, by its own write-up, for #698. 45 loaded rows take their date from Hash Trash; four of those fall on a weekday with no label or write-up to confirm them: #491, #529, #574 and #870.
- **#495 and #496** are dated two weeks apart on Past Runs (12/19/07 and 1/2/08) while Hash Trash lists them together as "a twofer". Loaded with the Past Runs dates.
- **Write-up numbering slips:** the #646 doc is headed "Hash 636 Halloween" and the #657 doc mentions "Trail #658". The index numbers are used.
- **Run numbers 863–882** are mostly absent from the site (only #870, #877, #878 and #883 are listed for 2019).

## Reconcile safety
The four static sources use `scrapeDays: 90` and generate only their own schedule rows, and the newest row here is 2019-10-26. The archive source is `enabled: false`, so it is never scraped and never reconciles.

## Ready-to-paste seed (new disabled source)
⚠️ Mirror the "West London Hash Previous-Runs Archive" row and its provisioning; adjust if the convention has changed. `src/adapters/registry-routing.test.ts` only checks **enabled** `HTML_SCRAPER` rows against adapter routes, so this row should need no route. Confirm when the tests run.

```ts
{
  // Backfill-only provenance (#3586): rows are inserted once by
  // scripts/backfill-colh3-history.ts, never by scraping this row.
  name: "Columbian H3 Website Archive",
  url: "https://sites.google.com/site/columbianhhh/p480",
  type: "HTML_SCRAPER" as const,
  enabled: false,
  trustLevel: 6,
  scrapeFreq: "weekly",
  scrapeDays: 90,
  config: { upcomingOnly: true },
  kennelCodes: ["colh3"],
},
```

## Ready-to-paste loader
⚠️ Check the imports against the current files. If the runner reports rows dropped by an archive cutoff, follow its message; do not work around it.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/colh3-history-2007-2019.json";

const EXPECTED_ROWS = 206;

runBackfillScript({
  sourceName: "Columbian H3 Website Archive",
  kennelTimezone: "America/New_York",
  label: "Loading frozen ColH3 (colh3) 2007-2019 run index",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`colh3 history has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified (both pages, robots read for both hosts)  [x] history depth (#460 listed, #479 on 2007-06-30 is the oldest dated)  [x] dedup against the live kennel page
- [x] PII: no emails or phone numbers in the JSON  [x] run numbers unique, dates in order  [x] weekday report  [x] reconcile safety noted
- [ ] prod DB not queried; loader not run (steps 5 and 7)
