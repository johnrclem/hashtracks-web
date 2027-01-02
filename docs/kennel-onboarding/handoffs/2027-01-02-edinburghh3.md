# Onboarding Handoff — Edinburgh H3 (edinburghh3, Edinburgh, UK): Harrier Central source-add + 2,308-run history backfill, 1981–2026 — 2027-01-02

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> Source-add and history backfill for the **live** kennel `edinburghh3`. No new kennel, alias, region or adapter code. Put `Closes #3650` and `Closes #3654` in the PR body.
> 1. Branch off a clean `main`: `onboard/edinburghh3-20270102`.
> 2. Add the `Source` row from **Ready-to-paste seed**. Trust level **6** is deliberate (see **Why trust 6**).
> 3. Live-verify it with no DB write (`.claude/rules/live-verification.md`). On 2027-01-02 it returned 3 events, no errors.
> 4. Copy the three data files (plain `RawEventData` arrays):
>    - `handoffs/2027-01-02-edinburghh3-club-history.data.json` → `scripts/data/edinburghh3-club-history-1981-2021.json` (2,110 rows)
>    - `handoffs/2027-01-02-edinburghh3-hc-history.data.json` → `scripts/data/edinburghh3-hc-history-2022-2026.json` (198 rows)
>    - `handoffs/2027-01-02-edinburghh3-hc-2026-fill.data.json` → `scripts/data/edinburghh3-hc-fill-2026.json` (41 rows, for runs already stored)
>
>    Do **not** load `…-second-legs.data.json` (see **Same-day pairs**).
> 5. Add the three loaders below. The club list binds to the existing **"Edinburgh H3 Hareline"** source (same site, already `upcomingOnly: true`). The Harrier Central rows bind to the new source, so it must be seeded and linked first.
> 6. Read prod (read-only) for `edinburghh3` events of any status dated before 2026-03-22. Expected: none (the issue gives 2026-03-22 as the first stored date, and the live page's 43 past runs on 2027-01-02 match that count). Drop any row whose date is already stored and lower `EXPECTED_ROWS`.
> 7. Work through **Merge checks on a dev DB**.
> 8. Add the new data files and their handoff copies to `scripts/history-home-addresses.test.ts`, then `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 9. Dry-run all three loaders. Expect `Total parsed: 2110`, 1981-02-01 → 2021-11-14, and `Total parsed: 198`, 2022-07-17 → 2026-03-15, and `Total parsed: 41`, 2026-03-22 → 2026-12-27, 0 skipped in each.
> 10. Open the PR with the dry-run output and the apply commands (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT seed or apply against prod.**
> 11. **After merge (owner):** seed, scrape the new source from `/admin/sources`, apply the three backfills, then check https://www.hashtracks.xyz/kennels/edinburgh-h3 shows 1981-02-01 as its oldest date.
>
> Use these frozen files, **not** `scripts/backfill-hc-global-runs-gaps.ts --kennel edinburghh3`. That script would take wrong run numbers from the feed and the muddled addresses described below.

## Summary
- Type: **source-add** (#3650, `source-coverage-gap`) **+ history backfill** (#3654, `historical-events-gap`). One handoff because the Harrier Central history must be bound to the new source.
- Adapter: `HARRIER_CENTRAL`, **config-only** (adapter exists; run live against this kennel on 2027-01-02).
- Effort: one seed row, three ~30-line loaders, test entries. The data is already curated.
- One-line: HashTracks holds Edinburgh from March 2026. The club's own list goes back to run 0 in February 1981, and Harrier Central covers July 2022 onward.

## Dedup result
- Kennel live: `edinburghh3`, page `/kennels/edinburgh-h3` (in the kennel sitemap, 537 slugs on 2027-01-02). One source, "Edinburgh H3 Hareline", trust 7.
- Earlier delivery: no Edinburgh handoff, no backfill script or data file, no open PR. The run log lists Edinburgh among Harrier Central kennels "already live"; no note says the feed was left off on purpose.
- The database was not queried.

## What has changed since the issues were filed (14 December)
- **The #2341 date conflict is gone.** HashTracks and Harrier Central both have Sunday 2026-12-20. #2339 and #2340 are also stored on the right dates (6 and 13 December).
- **#2199 and #2212 are on Harrier Central** (2024-03-31 and 2024-06-30), though #3654 lists them as missing. Only **#2186** is absent (probably 31 December 2023).
- **2026-11-01 "Run No. 2334A (NOban)"** is still the run HashTracks lacks. See **Same-day pairs**.

## Live source verification ✅
**Harrier Central** — `publicKennelId 6fb4c43c-4569-4a87-99c1-ad7b6cb2631e`, slug `EH3`
- No-DB adapter run, 2027-01-02: `apiEventsReturned: 3`, `errors: []`, no fallback rows needed. The club's hareline shows the same 3 runs, same dates and times.
- History: `https://www.hashruns.org/api/global-runs?isFuture=0&minEventDate=…&maxEventDate=…&pageSize=1000`, one call per year 2022–2026. Each returned every row it reported (`totalMatchingEvents` = rows received). 255 Edinburgh rows in all, 2022-07-17 to 2027-01-10.
- Parity: 255 rows = 198 history + 41 fill + 6 non-runs + 6 set-aside legs + 1 left alone (2334B, already stored) + 3 upcoming.

**Club list** — `https://www.edinburghh3.com/uploads/9/2/5/2/9252544/eh3_trail_list.xlsx`, linked from `/run-nos--trails-lists.html`
- curl 200, 252 KB, 21 sheets, columns Run No. / Date / Venue / Hares / On Inn. `robots.txt` blocks only `/ajax/`.
- Runs 0 to 2075. Nothing after 2021-11-14: the list stops there, so **#2076–#2109 (November 2021 to July 2022) are in neither source**. #144, #2072 and #2073 have no details in the list.

Sample events:
1. 2027-01-03 — "Run 2343 - Galashiels" — hares Dr Where & Ridiculous Allsorts — High Street Car Park — 11:15 (upcoming, live run)
2. 2027-01-10 — "Run 2344 - Dalgety Bay" — hares Flying Boats & Ankle Grinder — Dalgety Bay Station — 11:35 (upcoming, live run)
3. 2024-02-18 — #2193 "Run 2193 - Burntisland" — Ankle Grinder, Flying Boats — Burntisland Station — 11:00
4. 2009-05-03 — #1475 — Mad Duster & The Brewer — Penicuik — on inn The Navaar House Hotel
5. 1994-03-27 — #687 — Kinneil Estate, Bo'ness

| Field | Club list (of 2,110) | Harrier Central (of 198) | Notes |
|---|---|---|---|
| `runNumber` | 2,085 | 191 | the rest have none: Saturday away trails, New Year's Day, run 0 |
| `title` | 2 | 196 | club list has no titles ("2000 w/e" on two); `merge.ts` writes "Edinburgh H3 Trail #N" |
| `startTime` | 0 | 198 | not in the club list. The usual time is 11:00, but it isn't stated per run, so it is left unset |
| `endDate` | 40 | 0 | weekends written as a range, e.g. `24-26/03/2000` |
| `hares` | 2,094 | 189 | |
| `location` | 2,109 | 198 | |
| `onAfter` | 1,645 | 135 | the On Inn column |
| `locationUrl` (what3words) | 0 | 184 | |
| coordinates | 0 | 188 | |
| `description` | 0 | 180 | "Directions: …", the same form the hareline adapter writes |
| `cost` | 0 | 0 | feed says £0 members / £3 non-members on nearly every row; the kennel's £2 is the standing price |

## Runs already stored, March to December 2026 (41 rows)
The live adapter only reads future runs, so the new source alone would never add names or pins to the runs #3650 lists. The fill file does: 41 rows, 41 run names, 38 pins. All 41 dates are ones HashTracks should already hold: its 43 past runs are these 41 plus 2026-11-01 (#2334) and 2027-01-01. At trust 6 they fill blanks only, so **expect `created=0 updated=41`**. If any are created, stop and look.
- 2026-07-05 and 2026-08-16 start at a member's home, so those rows carry no venue or pin.
- 2026-11-01 is left out: the stored #2334 is the Cammo leg, and 2334A is a different trail.
- The note on 2026-12-20 still says 17 December; the feed's date is used.

## Why trust 6
The hareline (trust 7) should stay in charge. Harrier Central's street field holds the **pub** address, so the adapter's location came out as "High Street Car Park, Galashiels, Hunters Hall, 56-58 High St, Galashiels TD1 1SE, Galashiels, TD1 1SE, SCT, United Kingdom". Its hare lists also repeat names ("BO & Radar, Radar"). At 6 it only fills gaps: the real run name over "Edinburgh H3 #2343", coordinates, and a run the club page misses. At 8, the usual Harrier Central level, it would overwrite the clean venue and hares.

## How the Harrier Central history was built
- Rows went through the repo's own `hcEventToRawEvent`. The note on each run is the club's labelled text, so venue, on inn, what3words and directions come from `parseRunBlock` in `edinburgh-h3.ts` instead of the address fields.
- **Run numbers corrected (feed number → loaded), from the run's name and its place in the sequence:**

| Date | Feed | Loaded | Why |
|---|---|---|---|
| 2022-09-11 | number 2118, name "Run 2122 - Winchburgh" | #2118, name corrected | 2117 and 2119 on either side; 2122 is on 2022-10-09 |
| 2023-03-26 | number 2147, name "Run 2146B (Jock Hash) - Aviemore" | #2146 (second leg, set aside) | 2146A is the same day |
| 2023-04-02 | number 2148, name "Run 2147 - Dunbar" | #2147 | 2148 is the following Sunday |
| 2024-12-22 | number 2237, name "Run 2337 - Mortonhall" | #2237, name corrected | 2236 and 2238 on either side |

- **Number left off** where the feed marks the run as uncounted (`IsCountedRun: 0`): 4 away-weekend Saturday trails and 3 New Year's Day trails. The adapter does the same.
- **2025-05-18 and 2025-11-02:** the note is the previous week's text pasted in, so only the feed's own fields are used.
- **2025-02-09:** the note says 11:15, the feed 11:00. Loaded as 11:15.
- **Not loaded (6), not trails:** Christmas parties 2023-12-15, 2024-12-14, 2025-12-20; weekend umbrella entries 2023-11-03, 2024-11-08, 2025-11-14.

## How the club list was built
- **18 mistyped dates corrected.** In each, the cell is out of order or not a Sunday, exactly one Sunday fits between the numbered runs on both sides, and that Sunday has the **same day of the month** as the cell.

| Run | Cell | Loaded | Run | Cell | Loaded |
|---|---|---|---|---|---|
| 240 | 1985-08-01 | 1985-09-01 | 793 | 1996-03-07 | 1996-04-07 |
| 241 | 1985-08-08 | 1985-09-08 | 797 | 1996-04-05 | 1996-05-05 |
| 242 | 1985-08-15 | 1985-09-15 | 852 | 1997-06-25 | 1997-05-25 |
| 434 | 1989-08-21 | 1989-05-21 | 871 | 1997-09-05 | 1997-10-05 |
| 475 | 1990-02-04 | 1990-03-04 | 1124 | 1902-08-11 | 2002-08-11 |
| 485 | 1998-05-13 | 1990-05-13 | 1235 | 2004-04-26 | 2004-09-26 |
| 574 | 1992-02-26 | 1992-01-26 | 1329 | 1906-07-16 | 2006-07-16 |
| 639 | 1993-03-25 | 1993-04-25 | 1581 | 2001-05-15 | 2011-05-15 |
| 765 | 1995-10-24 | 1995-09-24 | 778 | 1995-05-24 | 1995-12-24 |

- **Also corrected:** the unnumbered "Extra Run - Inverleith Relay Stakes" is typed 1981-01-02 (before the club's first run) but sits between 1981-12-27 and 1982-01-03; loaded as 1982-01-02. "1499b" in the November 2008 rows is 1449b.
- **Loaded as typed though they look odd:** #606–#613 are eight Saturdays in a row (5 September to 24 October 1992), almost certainly one day early. #559 is typed Wednesday 1991-10-16, after #560 (13 October). #1374 is Thursday 2007-05-24. #1397a is Friday 2007-11-02. #161 and #458 are Saturdays. #479a is typed 1990-03-25, the same day as #478; 1 April would fit the sequence better. #1500 (8 November 2009) is after #1501 and #1502, held back for the Oban weekend.
- **On inn "Zoom"** on #2044–#2049 (April and May 2021): real trails with an online circle. Loaded as typed.
- **Weekend rows:** 40 rows give a range and carry `endDate`. Where the Sunday hares are on their own line, they are joined: "Mr Nuisance & Clothes Horse (Sat); Flying Dutchman & Ayatollah (Sun)".
- **Held out (9):** two rows with neither date nor number (Leys Park Road car park; Kirknewton Station); 1241b (no date; it follows 1241a, 2004-11-07); two pub socials beside the July 2004 weekend; the online AGM (2020-09-13) and online "Xmas Trail" (2020-12-13); and the Saturday rows 1985-11-09 and 1990-11-03, already covered by the ranges of #250 and #510.

## Same-day pairs (needs a decision, not blocking)
On away weekends the club runs two trails under one number: 2231A at the hotel, 2231B at home. `findCanonicalMatch` treats a second row with the same run number (or start time) on the same date, in the same batch, as the **same** event, so loading both would weld B's details onto A.
- **Different dates are safe:** rows only match within one date, and the date-correction lookup needs the same `sourceUrl`, which is unique per row here (`#run-143a`, `#run-143b`). Read from the code, not run.
- **Loaded:** the A leg of each. Where the two legs have different dates, both are loaded (143, 479, 562, 768, 875, 928, 970, 980, 1033, 1084, 1136, 1689, 1741).
- **Set aside:** 32 legs in `2027-01-02-edinburghh3-second-legs.data.json`, each with `leg` and `pairedWith` (26 from the club list, 6 from Harrier Central, including 2334A, the extra run #3650 mentions).
- **The live source meets this too**, each November. On 2026-11-01 Harrier Central had both 2334A (Glen Clova) and 2334B (Cammo). Supporting a letter in the matcher is a separate change; until then one leg is lost. It will also bring in Christmas parties and weekend umbrella entries, which the history leaves out.

## Privacy: home addresses are removed ⚠️
Same rule as #4319 and #4329. The club list often ends a run at a member's home and gives the full address.
- About 120 values across the three files now give the nickname and area only ("Chez Railroad, Colinton, Edinburgh"). Where the nickname was a surname it reads "Hares' home". The list doesn't always state the area: names such as "Marchmont, Edinburgh" were added from the street's location, not copied from the source. Eight Harrier Central runs starting at a home also lost their pin, what3words link and directions.
- Booking phone numbers and emails are gone from the on-inn text. `scanArchiveForPii` reports 0 hits on all four files.
- **Don't rebuild the rows from the workbook or the feed without repeating this.**
- **Owner decisions:** (a) the 1980s rows name hares by their **real names**, because few had hash names yet. They are loaded as the club publishes them. (b) The live hareline and the new source will keep bringing in a member's home address whenever a run starts there, as the hareline does today. Not changed here.

## Merge checks on a dev DB
1. Apply the two history loaders to an empty kennel: expect `created=2110` and `created=198`, `blocked=0`. If `created` is lower, list which dates merged. Two dates carry two different run numbers and must stay separate: 1983-08-28 (#133, #134) and 1990-03-25 (#478, #479). Also check both legs exist for each number in **Same-day pairs** that has two dates.
2. Re-run both: `created=0`. Then, on a copy holding the 2026 runs, apply the fill loader: `created=0`, names and pins filled, hares and venues unchanged.
3. Scrape the hareline, then the new source. The three upcoming runs must stay three events, with the hareline's hares kept and the run name filled in. **Check the venue:** the enrich branch may swap a short venue for a "fuller address" of the same place (`spellsOutVenue`), which could pull in the muddled pub address. If it does, say so in the PR before shipping.
4. Keep `upcomingOnly: true`. Harrier Central's live feed is future-only, so without it reconcile would cancel the history.
5. If the two sources disagree on a date, as in the original #2341 report, HashTracks will show two cards. That is the matcher's normal behaviour with `MERGE_FUZZY_DEDUP` off.

## Kennel metadata
Already filled (logo, founded 1981, founders, schedule, hash cash, Facebook). Nothing to change. Two small observations:
- `hashCash` is £2 (the club's newcomer page, #3653); Harrier Central says £3 for non-members.
- The club's first listed run is run 0, 1 February 1981, which agrees with the stored founding year.

## Siblings on the same sources
- On Harrier Central under Edinburgh: The New Town Hash and BeerSpoke H3 are already live with their own sources. "EH80s" is a themed one-off (coverage report, July 2026). "EH3CA" is a separate kennel. The `publicKennelId` filter excludes all of them.
- **Lead, not handed off:** the same site has a trail list for The New Town Hash since 1984 (`/uploads/9/2/5/2/9252544/tnt_trails.xlsx`, on `/run-nos--trail-list.html`). Not opened.

## Ready-to-paste seed
```ts
// sources.ts — next to "Edinburgh H3 Hareline"
{
  name: "Edinburgh H3 Harrier Central",
  url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
  type: "HARRIER_CENTRAL" as const,
  // Below the hareline (7): HC's street field holds the pub address, so it only fills gaps (#3650).
  trustLevel: 6, scrapeFreq: "daily", scrapeDays: 365,
  config: {
    publicKennelId: "6fb4c43c-4569-4a87-99c1-ad7b6cb2631e",
    defaultKennelTag: "edinburghh3",
    defaultTitle: "Edinburgh H3",
    staleTitleAliases: ["Placeholder event for EH3"],
    upcomingOnly: true,
  },
  kennelCodes: ["edinburghh3"],
},
```
⚠️ "Placeholder event for EH3" follows the sibling sources' pattern; no such title was seen in this kennel's 255 rows.

## Ready-to-paste loaders
⚠️ Check the imports against the current files. If the runner reports rows dropped by an archive cutoff, follow its message; do not work around it.
```ts
// scripts/backfill-edinburghh3-club-history.ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/edinburghh3-club-history-1981-2021.json";

const EXPECTED_ROWS = 2110;

runBackfillScript({
  sourceName: "Edinburgh H3 Hareline",
  kennelTimezone: "Europe/London",
  label: "Loading frozen Edinburgh H3 club trail list, 1981-2021",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`Edinburgh club history has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```
`scripts/backfill-edinburghh3-hc-history.ts` is the same with `sourceName: "Edinburgh H3 Harrier Central"`, the `edinburghh3-hc-history-2022-2026.json` import, `EXPECTED_ROWS = 198` and its own label. `scripts/backfill-edinburghh3-hc-fill.ts` is the same again with `edinburghh3-hc-fill-2026.json` and `EXPECTED_ROWS = 41`.

## Deep-dive checklist
- [x] both sources live-verified  [x] history depth and gaps stated  [x] run numbers checked against names and sequence  [x] date typos listed with their fixes
- [x] coordinates: real per-run pins, home pins removed  [x] end dates on weekend rows  [x] siblings swept  [x] home addresses, phones and emails removed
- [ ] prod DB not queried; loaders not run; same-day pairs and trust-6 enrichment reasoned from `merge.ts`, not tested (steps 6, 7 and 9)
