# Onboarding Handoff — CvilleH3 (cvilleh3, Charlottesville VA) history backfill, 266 runs (2009–2024) — 2026-12-19

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `cvilleh3` (page slug `cvilleh3`). No new kennel, alias, region, source, adapter or migration. Put `Closes #3425` in the PR body.
> 1. Branch off a clean `main`: `onboard/cvilleh3-history-20261219`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-19-cvilleh3-history.data.json` to `scripts/data/cvilleh3-website-2009-2024.json` (a plain array of 266 `RawEventData` rows). Don't touch the existing `scripts/data/cvilleh3-meetup-history-batch-*.json`.
> 3. Add the loader `scripts/backfill-cvilleh3-website-history.ts` (below), bound to the source **"cHARLOTtesville H3 Website"**.
> 4. **Check #3418 first.** It says 47 Meetup rows from 2022–2023 under `cvilleh3` belong to a Fredericksburg kennel. One row here, **2023-08-12** ("Beer mile(ish)"), falls on the same date as one of them (Meetup "Trail #274 - Staying Alive trail", Fredericksburg). If #3418 is still open when you build, drop that row from the JSON (and set `EXPECTED_ROWS` to 265) so the merge doesn't fold a Charlottesville run into a Fredericksburg one.
> 5. Query prod read-only for `cvilleh3` events dated before 2024-04-13. Expect only the 2022-03-26 → 2023-12-30 Meetup rows from #3418. Any other hit on a row's date: compare and drop the duplicate row.
> 6. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 7. Dry-run. Expect `Total parsed: 266` (or 265), 2009-12-22 → 2024-03-09, 0 skipped.
> 8. Spot-check `friendlyKennelName("CvilleH3", "cHARLOTtesville Hash House Harriers")` output for the 145 rows with no `title` (shortName is 8 chars, so it should stay "CvilleH3").
> 9. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed.**
> 10. **After the owner applies:** check `blocked=0` and spot-check https://www.hashtracks.xyz/kennels/cvilleh3 (oldest event 2009-12-22).

## Summary
- Type: **history backfill** (issue #3425, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: cvillehash.com holds every trail announcement since Dec 2009 (run #371). The live adapter reads only the newest 100 posts and a 1095-day window, so nothing before 2024 reached HashTracks.

## Dedup result
- Kennel live: `cvilleh3` (`prisma/seed-data/kennels.ts`, "Charlottesville" block). Sources: "cHARLOTtesville H3 Website" (`HTML_SCRAPER`, `upcomingOnly: true`, scrapeDays 1095, PR #3389/#3451) and the retired Meetup source.
- Earlier delivery: no `handoffs/*cvilleh3-history*`, no PR matching "cvilleh3 backfill". `scripts/data/cvilleh3-meetup-history-batch-{1,2}.json` exist but hold Meetup rows from 2022-03 → 2025-04 (the ones #3418 questions), not the website archive.
- Prod overlap: the kennel page (curl 200, 2026-12-19) shows 2022-03-26 as its oldest date, the first Meetup batch row. Per #3425 the only Charlottesville run before July 2024 is 2024-04-13, which is held out here. ⚠️ The database was not queried (step 5).

## Live source verification ✅
- **Source:** WordPress.com REST v1.1, `https://public-api.wordpress.com/rest/v1.1/sites/cvillehash.com/posts/?number=100&page=N&order=ASC` (curl 200 JSON, no key). `found: 427` posts; pages 1–5 return 100/100/100/100/27, 2009-12-13 → 2026-12-09.
- **Archive:** 336 posts published before 2024-07-01 (the issue's count), 2009-12-13 → 2024-06-22. 2010–2016 has 22–51 posts a year; 2017–2023 thins to 3–22.
- **Method:** every post went through the live adapter's own `parseTrailPost` (`src/adapters/html-scraper/cville-h3.ts`). It gave 184 events, 106 skips and 46 errors. The early posts mostly put the date only in the title ("Hash #407. SATURDAY YES SATURDAY Feb. 12th"), write months as "FeBREWary"/"OctoBEER", or give a day only ("Saturday 17th"). So a throwaway script also read dates from the title and the When/Date line with the publish date as reference (chrono, forward), kept only dates from 3 days before to 70 days after publishing, and 27 posts were set by hand from their body text (list in **Hand-set dates**). Every post was classified by hand.
- **sourceUrl:** every row links to its own post (266 distinct). 5 sampled across 2009–2024 returned 200.
- Sample rows (verbatim from posts):
  1. 2009-12-22 #371 — Annual Santa Pub Crawl — 20:34 — Downtown Mall At Christmas Tree/Big Fountain ("New Date & Time: Tuesday December 22nd 8:34pm!")
  2. 2012-01-07 #435 — 14:28 — hares Green Nuts & Ham — Beside the Kroger in the Rio Hill Shopping Center
  3. 2016-10-02 #581 — Put it in the Bidet — hares Bed Bath & Bidet, Vladimir Put-it-in
  4. 2018-02-18 #612 — cHARLOTsville (anti-)Valentines hash — 12:00 — 375 Greenbrier Dr ("When 2018-02-18 12:00", post delayed by flooding)
  5. 2024-03-09 — Old Farts Hash — 1005 Ashby Place (time "3pm" in prose, not set)

| Field | n filled / 266 | Notes |
|---|---|---|
| `title` | 121 | theme left after removing run number, dates and weekdays; bare "Hash #N" rows left undefined |
| `runNumber` | 179 | #371 → #637, from title or the first body lines (#436 and #508 set by hand from "436 Sunday Jan. 22nd" and "7/16 the 508th") |
| `startTime` | 124 | am/pm clock; hash-time jokes like "12:69" dropped |
| `location` | 173 | Where/Location/Start line; "My house…" style values dropped |
| `hares` | 133 | Hare(s) line (and "Who:" on a few); phone numbers and "anyone/TBD" values dropped |
| `cost` / `description` / coords / `locationUrl` / `endTime` | 0 | hash cash is  on almost every post; not loaded per row |

Rows by year: 2009 1, 2010 32, 2011 31, 2012 24, 2013 30, 2014 29, 2015 33, 2016 28, 2017 19, 2018 10, 2019 8, 2020 8, 2021 3, 2022 5, 2023 4, 2024 1.

**Inclusion rule:** every CHHH trail, numbered or not, including the kennel's own pub crawls (Santa, St Patrick's), full-moon hashes, hash/beer miles, bike hashes and float trails. Two numbered "invasion" trails run elsewhere (#530 Tidewater, #594 in Richmond) are kept because the kennel numbered them. Held out: Hash Trash recaps, socials, meetings, notices, registration posts, races, trips to other kennels' events, duplicates.

## Caveats
- **Announced, not proven run.** These are announcements, like the live feed. Postponements are honoured where a post says so (#371 moved to Dec 22; #612 to Feb 18; the 2017 Slutty Dress Run to Nov 4).
- **Run-number order:** #537 (Sat 2015-05-09, Beer Festival) precedes #536 (Sun 2015-05-10); both as posted. 88 numbers between #371 and #637 have no row: 382, 385, 387, 388, 397, 398, 408, 409, 411, 413, 414, 417, 432, 434, 439, 440, 443, 456, 458, 467, 468, 475, 479, 482, 483, 488, 491, 492, 495, 496, 499–501, 505, 511, 513, 514, 516, 517, 519, 520, 526, 531–533, 547, 550–553, 556–568, 570–574, 579, 580, 585, 597, 599–601, 607, 610, 611, 615, 619, 620, 624–628, 630, 631. Some are among the 87 rows with no number (the post gave none); the rest had no post.
- **2015-01-11** post says "Trail 52x", so its number is left empty; **2015-01-25** is #521.
- **#475** ("July 23", posted two days after) and the **2017 Golf Hash weekend #599–#601** (dates only on Hash Rego) are held out.
- **Hare names** are hash names, some crude, as published.

## Reconcile safety
The source has `upcomingOnly: true` and every row is before 2024-04, far outside any scrape window, so no scrape can cancel these rows. No source config change.

## Ready-to-paste loader
Modelled on the CCH3 archive loader (`scripts/backfill-cch3-archive.ts`). ⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/cvilleh3-website-2009-2024.json";

const EXPECTED_ROWS = 266; // 265 if the 2023-08-12 row is dropped (step 4)

runBackfillScript({
  sourceName: "cHARLOTtesville H3 Website",
  kennelTimezone: "America/New_York",
  label: "Loading frozen cHARLOTtesville H3 (cvilleh3) 2009-2024 website archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`cvilleh3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Kennel metadata
Nothing to change. The archive confirms the seeded founding: the 2024-03-02 post says April 2024 "will be the 30th anniversary of the founding" (→ 1994, matches `foundedYear: 1994`). Hash cash was $5 through 2024 (now $7 per the seed).

## Hand-set dates
From the post body: 27 (#371 → 12-22 20:34), 251 (#391 "THIS WEDNESDAY JULY 21st"), 535 (#424 "Wednesday Aug. 3rd at 7:01pm"), 785 (#455), 854 (#462 "Sunday 17th"), 913 (posted the day after), 947, 973, 1094 (#481 "18 Oct"), 1233, 1247, 1329, 1403, 1419, 1607 (#529 "next Saturday"), 1639 (#534, posted that Sunday), 1766 (#548 "Saturday, August 15th"), 2204 (#594 "Sunday, February 19th"), 2301 (#612), 1818, 1989, 2081, 2129, 2893, 366, 884, 288, 2284 (WordPress post IDs).

## Held out (not loaded)
7 Hash Trash recaps, plus:

| Published | Post title | Why |
|---|---|---|
| 2010-03-16 | Golf Hash Registration is open! | golf hash registration notice |
| 2010-05-23 | Pig Roast – May 29th | pig roast (social) |
| 2010-07-19 | Upcoming cHARLOTtesville Hashes | list of upcoming hashes (no own post for #397, 'Hares Needed') |
| 2010-08-03 | Wednesday 8/4 – Social? | social |
| 2010-11-23 | Upcoming hashes | list of upcoming hashes; #401/#402 have own posts |
| 2011-01-15 | Hillbilly 100th January 16th & CHHH trail January 23rd | duplicate of #405 (2011-01-23); also announces Hillbilly H3's 100th |
| 2011-02-21 | Sunday Feb. 27th – CHHH Crashes Richmond H3! | Richmond H3 trail, not a CHHH run |
| 2011-03-22 | C’Ville visits Richmond green dress r#n | trip to Richmond's green dress run |
| 2011-04-25 | Upcoming Hashes! May 1st, May 7th, and May 15th | list of upcoming hashes; May 1 and May 7 have own posts, May 14-15 is MVH3's AGM |
| 2011-05-10 | MVH3 AGM in C’ville this weekend (May 13-15) | MVH3 AGM hosted in Charlottesville (another kennel's event) |
| 2011-09-03 | Social Saturday | social |
| 2011-09-22 | Hash, Sunday Sept 25th reminder | reminder duplicate of #429 |
| 2011-09-29 | Road Trip to DC!! | road trip to DC |
| 2011-10-19 | East bound and down!! | notice: hashers away in Key West, no trails |
| 2012-04-13 | Harlots do Mud Warriors run! April 14th | Mud Warriors race |
| 2012-05-04 | Cinco de Mayo hash social, May 5th duh | social |
| 2012-05-30 | Pig Roast this weekend June 2nd | pig roast (social) |
| 2012-10-09 | Hash social Friday Oct. 12th | social |
| 2012-11-28 | Winter warm up fun run at Devils Backbone this weekend!! | fun run at a brewery race |
| 2013-01-03 | Hares Needed! | call for hares |
| 2013-01-16 | This weekend-free beer. | free beer event elsewhere |
| 2013-02-05 | Harlots are traveling this week | notice: traveling |
| 2013-04-13 | Harlots do 10k 4/13/13 | 10k race |
| 2013-04-25 | Harlots traveling to Tidewater this weekend 4-27-13 | trip to Tidewater |
| 2013-05-28 | Hash “Kareoke” Social Thursday May 30th | karaoke social |
| 2013-06-28 | Pub crawl going away. On-On, Bill Clinton | farewell pub crawl for one hasher |
| 2013-07-25 | Hash 475 July 23 | Hash #475 'July 23': posted 2013-07-25, two days after that date; the real date is unclear |
| 2013-09-09 | Red/White & Blue Hash Social Wednesday | social |
| 2013-11-19 | Hares Needed! | call for hares |
| 2014-11-17 | Trail Sunday, NovemBEER 23rd | duplicate of the 2014-11-23 trail (later post kept) |
| 2014-12-31 | Welcome New Mis-Management. Happy New Year 2015!!! | mismanagement announcement |
| 2015-01-01 | HASH SOCIAL SUNDAY! | social |
| 2015-01-08 | TRAIL SUNDAY | reminder duplicate of the 2015-01-11 trail |
| 2015-01-19 | The Harlots take on Free Beer #10! | trip report from Free Beer #10 (PA) |
| 2015-01-29 | Hash Social on FRIDAY THE 13th! | social |
| 2015-02-20 | RICHMOND INVASION | trip to Richmond |
| 2015-03-10 | AmKNEESia Hash! | save-the-date duplicate of #529 |
| 2015-03-18 | #527 – Sunday, March 22‏ | duplicate of #527 (later post kept) |
| 2015-03-19 | WE GOT SHIGGY SOCKS! | merchandise notice |
| 2015-04-06 | Hash Social Wednesday April 15th | social |
| 2015-04-27 | Hash Social Saturday! Derby Dames Bout | social (roller derby) |
| 2015-04-30 | 5k Pub R*n Saturday May 2nd | 5k race |
| 2015-04-30 | Happi Coats!! | merchandise notice |
| 2015-05-13 | Hash #538 Sunday May 17th | duplicate of #538 |
| 2015-06-05 | Trail 539 Yolks On You | duplicate of #539 (later post kept) |
| 2015-06-10 | Green Nutz Bday social Thursday June 11 | birthday social |
| 2015-07-16 | Hare Counts | hare counts page |
| 2015-09-07 | Balltease hash, Oct. 25th! | early duplicate of the 2015-10-25 Halloweenie hash |
| 2015-11-17 | Beaver Social 11/25/15 | social |
| 2016-01-20 | GOLF HASH REGO IS UP!!! | golf hash registration |
| 2016-02-29 | Social Wednesday, 3/2 | social |
| 2016-03-10 | Trail, Sunday March 20th, POSTPONED | postponement notice |
| 2016-04-06 | Golf Hash 2016 a success! | golf hash recap |
| 2016-09-24 | Social! Sunday, September 25th | social |
| 2016-12-05 | White Elephant Social, Sunday Dec 11th at 6 pee em | white elephant social |
| 2017-03-14 | REGO FOR GOLF HASH!!! | golf hash registration |
| 2017-04-10 | Trails #599, #600, and #601: GOLF HASH/600 WEEKEND | golf hash weekend #599-#601: dates only on Hash Rego, not in the post |
| 2017-08-14 | Slutty Dress Run — Postponed | postponement notice |
| 2017-09-07 | We need hares!!! Like for real! | call for hares |
| 2019-10-24 | Social/Halloween Pub Crawl – Friday October 25th! | social / Halloween pub crawl |
| 2024-03-25 | Mismanagement & 30th Anniversary Planning Meeting – This Thursday, March 28th! | mismanagement meeting |
| 2024-03-30 | Details Updated!!! 30 Years of Harlots Hashing and Mayhem – 13 April 2024 | 2024-04-13 already on HashTracks |
| 2024-06-22 | Alert! Alert!! New Schedule!! | schedule notice |

## Deep-dive checklist
- [x] source live-verified (REST JSON, 427 posts)  [x] history depth (2009-12-13 → 2024-06-22, 336 posts)  [x] dedup (no earlier handoff; prod collision 2023-08-12 flagged)
- [x] PII scrub (no emails or phone numbers in the JSON)  [x] sourceUrl per row  [x] reconcile safety  [x] foundedYear cross-check
