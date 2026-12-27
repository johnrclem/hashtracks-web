# Onboarding Handoff — El Paso H3 history backfill, 257 runs (2018–2022) — 2026-12-27

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `eph3`. No new kennel, alias, region, source, adapter, config or migration. Put `Closes #3550` in the PR body.
> 1. Branch off a clean `main`: `onboard/eph3-history-20261227`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-27-eph3-history.data.json` to `scripts/data/el-paso-h3-2018-2022.json` (a plain array of 257 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-eph3-2018-history.ts` (below), bound to the source **"El Paso Hash House Harriers GCal"**.
> 4. Query prod read-only for events under `eph3` dated before 2022-03-20, any status. The public page showed none. If a row in the file is already there, drop it and lower `EXPECTED_ROWS`.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 257`, 2018-04-01 → 2022-03-18, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=257 updated=0 blocked=0`.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** check that https://www.hashtracks.xyz/kennels/el-paso-h3 goes from 351 past runs (2026-12-27) to about 608, oldest 2018-04-01 (#2104).

## Summary
- Type: **history backfill** (issue #3550, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: the kennel's calendar starts in April 2018 and HashTracks starts at #2361 (2022-03-20). This loads #2104–#2360.
- **Why not a wide-window scrape** (the issue's suggestion): `scripts/backfill-gcal-history.ts` would also store 4 entries that are not runs, would leave 6 runs without a number, and would miss hares on 10 runs.
- **Not covered by the earlier script:** `scripts/backfill-eph3-dwh3-all-day-history.ts` (PR #3718) only loads dates from 2022-03-20.

## Dedup result
- Kennel live: `eph3`, page `/kennels/el-paso-h3`. Source `GOOGLE_CALENDAR`, `elpasohash@gmail.com`, already linked to it.
- Earlier delivery: no `handoffs/*eph3*`, no `scripts/data/` file, no matching PR.
- On HashTracks (checked 2026-12-27, browser): Past tab fully expanded showed 351 dates; the oldest is #2361 on 2022-03-20. ⚠️ The database was not queried (step 4).

## Live source verification ✅
- **Source:** Google Calendar API, `timeMax=2022-03-20`, `singleEvents=true`: **264 entries**, first 2018-04-01, matching the issue's counts by year (54 / 76 / 51 / 64 / 19). 20 all-day, none recurring.
- **Adapter run (no DB), seed config, `days: 9999`:** 0 errors, 261 rows before 2022-03-20, all tagged `EPH4`. It dropped 3 entries: two "*CANCELLED* HOTTER THAN HELL" (2020-07-31, 2020-08-01) and "TEX-MEX BORDER JUMPERS TRAIL" (2020-01-17, all-day, a Border Jumpers trail).
- **Run numbers:** the 257 rows are exactly #2104 → #2360, one each, rising with date. This is the main completeness check.
- **Sample rows:**
  1. 2018-04-01 — #2104 — HASH #2104 *FULL MOOM* — 16:00 — 3333 N Yarbrough Dr — PINK SLIT & 1/4-MILE HIGH CLUB
  2. 2018-10-31 — #2145 — HASH #2145 *HALLOWEEN PUB CRAWL* — all-day — Church Bar, 212 E Mills Ave
  3. 2020-06-21 — #2250 — HASH #2250 FATHER'S DAY HASH — 16:00 — Pollard Pond Park
  4. 2022-03-18 — #2360 — Hash# 2360 *FULL MOON* — 19:00 — Sunrise Park

| Field | filled / 257 | Notes |
|---|---|---|
| `title` | 257 | calendar summary verbatim (typos kept, e.g. "FULL MOOM"); a bare "HASH #2107" matches how later runs are stored |
| `runNumber` | 257 | 251 from the adapter; 6 set from the title: "HASH 2123", "HASH *2257"–"*2260", "Hash 2273" |
| `startTime` / `endTime` | 241 / 236 | all-day entries have neither |
| `location` + `locationUrl` | 248 | calendar location field |
| `hares` | 237 | 10 added from the "WHO ARE THE HARES:" line where the adapter returned none; TBD/TBA left empty; one "bring a passing dish" suffix removed |
| `cost` | 241 | as the adapter reads it, including "COVID FREE" (46 rows) |
| `sourceUrl` | 257 | the calendar entry's own link |
| `description` / coords | 0 | see Judgment calls |

## What was left out (7 of 264)
| Count | Why |
|---|---|
| 2 | cancelled (2020-07-31, 2020-08-01) |
| 1 | Border Jumpers trail (2020-01-17) |
| 2 | "On After" parties (2019-08-03, 2021-08-07), same day as a run |
| 1 | "TEX-MEX MEETING" (2019-11-03) |
| 1 | "HASH ERECTIONS" (2019-04-06), the officer elections |

## Judgment calls for the owner
- **Meetings and parties are excluded**, although HashTracks already holds a later "Hash Erections" entry (2022-04-09).
- **Descriptions are left out.** They are mostly a fixed question template, but they also hold "Point A" venue names and dress themes. The contact scan found no emails or phone numbers, so they can be added if wanted.
- **Calendar times are kept**, as later runs are stored. On 13 rows the description's "WHAT TIME IS THE HASH" hour differs from the calendar: 2018-04-13 (16:00, text @7); 2018-05-29 and 2018-06-29 (19:00, text @4); 2018-07-04 (16:00, text @3); 2018-10-24 (19:00, text @4); 2019-07-16 (16:00, text @7); 2020-06-28 (14:00, text @4); 2021-06-06 and 2021-08-08 (10:00, text @4); 2021-09-26 (13:00, text @4); 2021-12-19 and 2021-12-26 (14:00, text @3); 2022-03-13 (15:00, text @4). Of the 16 rows with no start time, 14 state one in the description.
- **Kennel tag.** Rows use the kennelCode `eph3`; the resolver's step 0 matches kennelCode. The live source tags `EPH4`.
- **Planned, not proven run.** These are calendar entries. Several 2020 dates fall in the pandemic; the calendar marks only the two above as cancelled.
- **Home addresses.** A few locations are hashers' homes (for example "1537 PRADO DEL SOL (PINKY'S HOUSE)"). The calendar is public; drop them if preferred.

## Follow-up (not part of this load)
- The adapter returned no hares for values beginning "1/4 MILE" or containing it (e.g. "PINK SLIT & 1/4 MILE HIGH CLUB") and for the label typo "WHO ARE THEHARES". The cause was not investigated. If it is a hare-filter rule, current runs with that hare name lose hares too.

## Reconcile safety
Every row is dated 2022-03-18 or earlier, far outside the source's `scrapeDays: 90` window, so no scrape can cancel them. No source config change.

## Ready-to-paste loader
⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/el-paso-h3-2018-2022.json";

const EXPECTED_ROWS = 257;

runBackfillScript({
  sourceName: "El Paso Hash House Harriers GCal",
  kennelTimezone: "America/Denver",
  label: "Loading frozen El Paso H3 2018-2022 calendar history",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`El Paso archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] history depth (calendar starts 2018-04-01)  [x] dedup against the live kennel page
- [x] PII: no emails or phone numbers in the data file  [x] one kennel per row, no same-day duplicates  [x] reconcile safety noted
