# Onboarding Handoff — Choo-Choo H3 (choochooh3, Chattanooga TN) history backfill, 13 runs (2025) + optional Drinking Practices — 2026-12-17

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `choochooh3` (page slug `choo-choo-h3`). No new kennel, alias, region, source, adapter or migration. Put `Closes #3348` in the PR body.
> 1. Branch off a clean `main`: `onboard/choochooh3-history-20261217`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-17-choochooh3-history.data.json` to `scripts/data/choochooh3-history-2025.json` (a plain array of **13** rows: runs #69+8 to #69+20).
> 3. **Owner decision, default OFF:** the 22 past Drinking Practices in `2026-12-17-choochooh3-history.drinking-practice.data.json`. PR #3766 lists *upcoming* Drinking Practices and says "Past Drinking Practices are not added". Load them only if the owner says yes; then copy the file to `scripts/data/choochooh3-drinking-practice-2025-2026.json` and run the loader a second time with that file and `EXPECTED_ROWS = 22`.
> 4. Add the loader `scripts/backfill-choochooh3-history.ts` (below).
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 13`, 2025-01-18 → 2025-12-14, 0 skipped.
> 7. Query prod read-only for `choochooh3` events before 2026-01-10. Expect **none** (the kennel page's `oldestEventDate` is 2026-01-10). Also read three existing 2026 rows' titles and match their format if it differs from `Hash #69+N – <theme>`. **DO NOT apply or seed.**
> 8. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`.
> 9. **Owner review, separate from the load:** the two 2026 prod rows under **Prod rows that look wrong**. Do not change them without the owner's OK. #3350 was a hand repair approved by the owner.
> 10. **After the owner applies:** check `blocked=0` and spot-check https://www.hashtracks.xyz/kennels/choo-choo-h3 (oldest event 2025-01-18).

## Summary
- Type: **history backfill** (issue #3348, `source-coverage-gap`). The issue asked for The Events Calendar REST API as a source. That is **not recommended now**; see **Why not the source swap**.
- Adapter: none. Frozen JSON + a ~25-line loader bound to "Choo-Choo H3 iCal Feed".
- Effort: small (data copy + loader + dry run).
- One-line: the kennel's WordPress blog has an announcement and a "Hash Trash" recap for every run since the kennel relaunched (Dec 2024). HashTracks starts at 2026-01-10, so all of 2025 (#69+8 to #69+20) is missing.

## Dedup result
- Kennel live: `choochooh3` in `prisma/seed-data/kennels.ts:4362`. Source: "Choo-Choo H3 iCal Feed" (`ICAL_FEED`, `sources.ts:5774`, `https://choochooh3.com/events/?ical=1`).
- Prod overlap: the kennel page (curl 200, 2026-12-17) reports `totalEvents: 40`, `oldestEventDate: 2026-01-10`, source "Choo-Choo H3 iCal Feed". Every row here except the optional Drinking Practices is older. ⚠️ The database was not queried (step 7).
- Earlier delivery: no `handoffs/*choo*`, no `scripts/data/*choo*`, no `scripts/*choo*`. #3350 (closed 15 Dec) repaired 2026 rows by hand: 5 stale placeholders cancelled, 8 runs added, then Jan–Apr 2026 added (#69+21 to #69+24). It added no 2025 rows.

## Live source verification ✅
- DNS: `choochooh3.com` → `status: NOERROR`, A 192.0.78.178 / 192.0.78.222.
- **WordPress posts (the source of this backfill):** `https://choochooh3.com/wp-json/wp/v2/posts?per_page=100&page=1..2` → HTTP 200, `x-wp-total: 129`, 2024-12-20 → 2026-12-14. Each run has an announcement (labelled `Date:`, `Time:`, `Location:`, `Hare(s):`, `Distance:`, `Cost:`, `Shiggy Scale:`, `Dog-friendly:`) and a "Hash Trash #69+N" recap. The oldest post is "We’re back, bitches!" (2024-12-20), so the site starts at the relaunch.
- **Tribe REST (the issue's proposed source):** `https://choochooh3.com/wp-json/tribe/events/v1/events?start_date=2000-01-01&end_date=2027-12-31&per_page=50` → `application/json`, `total: 55`, 2 pages, **2025-12-14 → 2027-12-28**. Categories: `hash` 27, `drinking-practice` 26, `non-hashing-event` 2. No geo coordinates. The issue's PHP "failed check array (...)" debug string was **not reproduced** in any of the 55 descriptions on 2026-12-17.
- **iCal (current source):** `https://choochooh3.com/events/?ical=1` → 24 VEVENTs, 2026-12-22 → 2027-12-28 (upcoming only).
- Every `sourceUrl` in both data files (35) returned HTTP 200.
- Source-count parity: N/A (history only). The REST API's past side (31 events up to 2026-12-12) less prod's 17 past rows = 14: #69+20 (2025-12-14) and 13 Drinking Practices. 13 of them are in the data files; 2026-06-23 is left out on purpose (it was hash #69+26, see **Prod rows that look wrong**).

### Sample (verbatim from the posts)
1. 2025-01-18 Sat 3pm — "MLK Hash!" / "Hash Trash – I Have a Wet Dream" — "Cum join C2H3 hash #69+8" — Greenhouse, 336 E MLK Blvd — Hare: Cum Analyst
2. 2025-04-05 Sat 3pm — "Hash Trash #69+11 – ANALVERSARY" — Food City in St. Elmo, 3801 Tennessee Ave — Hare: Timothy Leery
3. 2025-09-19 Fri 6:30pm — "Pickup Hash 2Nite 9/19!" / "Hash Trash #69+17 – Family Style!" — Food City at 1375 Broad
4. 2025-12-14 Sun 12:00 PM — "Hash Trash #69+20 – ☃️ XXXmas 🎅🏻" — Hi-Fi Clydes, 122 W Main St — Hare: F’n B (also REST event 917)

### Field-fill (13 runs)
| Field | n / 13 | Notes |
|---|---|---|
| `title` | 13 | `Hash #69+N – <theme>`, theme from the recap title (emoji dropped) |
| `runNumber` | 0 | deliberately unset, see **Run numbers** |
| `startTime` | 13 | latest announced time (#69+9 moved 2pm→1pm, #69+10 moved 2pm→3pm) |
| `location` | 12 | venue name; #69+14 left blank (a hasher's home) |
| `locationStreet` | 11 | street (or town) from the announcement; #69+14 blank, and #69+18's venue reduced to "Lupton City, TN" with no street (both hashers' homes) |
| `hares` | 13 | announced hares plus co-hares named in the recap (e.g. #69+12 adds Cranky Old Bastard) |
| `cost` | 0 | every run says "$0"; kennel `hashCash` is already "Free" |
| `description` / `endTime` / coords | 0 | not loaded |

## Run numbers
The kennel numbers runs "#69+N" since its April 2024 relaunch ("Hounds and hares had cum together once a month every month since April 2024", #69+11 recap). `extractHashRunNumber("Hash #69+20 – XXXmas")` returns `undefined`, and the live page shows `currentRunNumber: null`, so prod stores no integer. Keep "#69+N" in the title and leave `runNumber` unset. Don't compute 69+N: whether #69+20 means run 89 is not stated anywhere. Runs before #69+8 predate the site and are not reachable; no source says how many there were or where the count starts.

Hare spelling: 2025 posts spell "Timothy Leery"; 2026 posts and REST spell "Timothy Leary". Kept verbatim per post.

## Held out
| Date | Item | Why |
|---|---|---|
| 2025-01-01 | "the Whiskey Run!" | public 5k/10k race, not a hash |
| 2025-02-26 | Fleet Feet Wednesday run | outside group run |
| 2025-09-22, 2025-10-20 | informal Monday drinking practices at LeRoy’s | informal socials, not the monthly DP |
| 2025-09-28 / 2026-09-27 | Ironman Girl Zone cheer station | REST category `non-hashing-event` (the 2026 one is already on prod) |
| before 2025-01-18 | runs before #69+8 | no source (site relaunched 2024-12-20) |

## Optional: 22 past Drinking Practices (owner decision)
`2026-12-17-choochooh3-history.drinking-practice.data.json`: 11 from 2025 (Feb–May on Thursdays, then fourth Tuesdays) and 11 from 2026. Venues and times come from the "Drinking Practice Tonight" posts (2025) and the REST events (2026), except 2026-04-28, 2026-08-25 (venue and its 6:30pm time) and 2026-11-24, whose venues are empty in REST and come from that day's post. 2026-07-14 has no venue (a hasher's home). 2025-11-25's post says "538 Cherokee Blvd"; every other post says 535, which is used. **2026-06-23 is left out on purpose:** that night was hash #69+26 (see below).

## Prod rows that look wrong (owner review, not part of the load)
Both conflict with the kennel's own announcements and recaps. The REST calendar still shows the original dates, which is why #3350 used them.
1. **2026-06-14 "Hash – Pride Month" did not happen on that date.** Recap "🗑️ Hash Trash #69+26 v2.0 – Pride Month" (`/2026/06/24/…`): "the hares announced the hash was postponed". It ran **Tue 2026-06-23, 6pm, Mike’s Hole in the Wall, 535 Cherokee Blvd**, folded into that month's Drinking Practice (`/2026/06/22/…` "We’re hijacking our monthly drinking practice for Hash #69+26"). Hares: F’n B and Cranky Old Bastard (substitute). Suggest: cancel the 06-14 row and add a 06-23 row.
2. **#69+27 FREEDOM ran Sunday 2026-07-26, not Saturday 07-25.** Posts `/2026/07/21/…` and `/2026/07/26/…` ("Hash Today!"): "Date: Sunday, July 26th, Time: 2pm, Location: The Greenhouse, 336 E. MLK Blvd, Hare: F’n B". Suggest: move the row.
3. For titles, if wanted (each recap opened and read): 2026-08-04 Hospitality Hash = #69+28 ("Hash Trash #69+28 – Malört.": "hash #69+28, a sort of impromptu event"), 2026-08-15 rafting = #69+29 ("rafting afficionados for hash #69+29"), 2026-12-05 MAINx24 Parade = #69+35 ("Hash #69+35 was ON ON!"), 2026-11-14 recap title is "A Walk in the Woods".

Evidence that prod still has the old dates: the kennel page payload (2026-12-17) lists 2026-06-14 and 2026-07-25 and has no 2026-06-23 or 2026-07-26.

## Why not the source swap (iCal → Tribe REST)
- **The owner already chose a hand repair over the swap** in #3350, where both were offered on 15 Dec.
- **Forward events would be the same.** The shared `TribeEventsAdapter` (config `{ tribeEvents: true, kennelTag: "choochooh3", upcomingOnly: true }`) was run read-only against the live site: 24 events, 2026-12-22 → 2027-12-28, 0 errors, the same 24 dates the iCal feed carries.
- **It would lose venue names.** `normalizeTribeEvent` returns both `venue` and `location` (street, city), but `toRawEvent` in `tribe-events-adapter.ts` (and the legacy `ChooChooH3Adapter`) maps `location: e.location || e.venue`, so the venue name is used only when there is no address. The adapter returned "122 W Main St, Chattanooga" for Hi-Fi Clyde’s, while the iCal `LOCATION` for 2027-12-28 is "Mike’s Hole in the Wall, 535 Cherokee Blvd, Chattanooga, TN, United States". The venue name is also not entity-decoded in `normalizeTribeEvent` (`tribe-events.ts`): "Corner of Federal St &#038; Mt Vernon Ave (near 925 Federal)". Both are small fixes that would affect every Tribe source. Left as a follow-up, not part of this handoff.
- **It would not reach history either.** Without `startDate` the adapter is forward-only, and the REST archive only goes back to 2025-12-14.
- The legacy `ChooChooH3Adapter` (`src/adapters/html-scraper/choo-choo-h3.ts`, routed by `onHost("choochooh3.com")`) also reads Tribe REST. It has no seeded source row any more.

## Reconcile safety
The iCal source (`scrapeDays: 365`, no `upcomingOnly`) reaches back 365 days, but `isPastOutsideCoverage` (`src/pipeline/reconcile.ts:386`) skips any past event dated before the earliest row the scrape returned for the kennel. The iCal feed's earliest row is upcoming (2026-12-22), so no past row loaded here can be cancelled. No source config change.

## Ready-to-paste loader
Modelled on `scripts/backfill-zh4-history.ts`. ⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/choochooh3-history-2025.json";

const EXPECTED_ROWS = 13;

runBackfillScript({
  sourceName: "Choo-Choo H3 iCal Feed",
  kennelTimezone: "America/New_York",
  label: "Loading frozen Choo-Choo H3 (choochooh3) 2025 runs #69+8 to #69+20",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`choochooh3 history has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Kennel metadata
Nothing to change. The seed row (`kennels.ts:4362`) already has the logo, founded year (2004, relaunched 2024), schedule rules, hash cash "Free", socials and description from #3347.

## Deeper archive (follow-up, not loaded)
The Wayback Machine holds two earlier eras of the site (CDX for `choochooh3.com/*`, `collapse=urlkey`, 312 URLs):
- **2004–2009 site:** 72 `/past/<m_d_yy>` pages (2004: 8, 2005: 16, 2006: 16, 2007: 19, 2008: 10) and 13 `/next/` pages, captured in 2008.
- **2013–2020 WordPress site:** 9 `/events/<slug>` pages captured in 2019 (e.g. `full-worm-moon-hash`, `weekly-drinking-practice-37`), 10 `?p=` posts, `/history-of-choochooh3/`, `/full-moon-dash/`, `/calendar-2/`. Captures by year: 2013: 45, 2014: 11, 2016: 53, 2017: 14, 2018: 24, 2019: 66.

None of these captures was opened or sampled this run. A separate history handoff could check whether they carry dates, hares and venues.

## Deep-dive checklist
- [x] source live-verified (posts, REST, iCal fetched 2026-12-17)  [x] history depth assessed (blog from 2024-12-20; REST from 2025-12-14; Wayback 2004–2009 and 2013–2020 counted, not sampled)
- [x] reconcile safety checked  [x] PII: hasher home addresses dropped; grep for emails and phone numbers found none
- [x] kennel metadata already complete (#3347)  [x] run-number scheme documented (no integer)
