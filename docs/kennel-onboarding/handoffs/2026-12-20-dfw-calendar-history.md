# Onboarding Handoff — DFW Hash Calendar history backfill: Dallas H3, Fort Worth H3, DUHHH (+ NODUHHH, YakH3) — 1,431 runs, 2012–2024 — 2026-12-20

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for **live** kennels `dh3-tx`, `fwh3`, `duhhh` (and, from the same calendar, `noduhhh`, `yakh3`). No new kennel, alias, region, source, adapter or migration. Put `Closes #3443`, `Closes #3796` and `Closes #3824` in the PR body.
> 1. Branch off a clean `main`: `onboard/dfw-calendar-history-20261220`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-20-dfw-calendar-history.data.json` to `scripts/data/dfw-calendar-history-2012-2024.json` (a compact JSON array of 1,431 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-dfw-calendar-history.ts` (below), bound to the existing source **"DFW Hash Calendar"**. Do **not** change `scripts/backfill-dfw-history.ts` (its window-walking mode stays for recent gaps).
> 4. Query prod read-only for events of the five kennels dated before 2024-05-01. Per the issues, the oldest are Dallas 2024-05-11 and Fort Worth 2024-05-04; DUHHH starts about April 2024. Drop any JSON row whose kennel + date already exists in prod (set `EXPECTED_ROWS` to match).
> 5. Decide on NODUHHH and YakH3 (not named in the issues; 204 + 54 rows). They come from the same grid and fill the same kind of gap. Default: keep them. If prod already holds them back to 2012, filter them out.
> 6. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 7. Dry-run `npx tsx scripts/backfill-dfw-calendar-history.ts`. Expect `Total parsed: 1431` (minus step 4/5 drops), 0 skipped, dates 2012-02-29 → 2024-04-27.
> 8. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed.**
> 9. **After the owner applies:** check `blocked=0`; spot-check https://www.hashtracks.xyz/kennels/dallas-h3 (oldest 2012-03-17), `/kennels/fort-worth-h3` (2012-03-03) and `/kennels/duhhh` (2012-02-29).

## Summary
- Type: **history backfill** (issues #3443 Dallas H3, #3796 Fort Worth H3, #3824 DUHHH; all `historical-events-gap`, one source, so one handoff).
- Adapter: none. Frozen JSON plus a ~30-line loader. Effort: small (data already curated).
- One-line: `dfwhhh.org` still serves every monthly calendar page from February 2012. The live adapter reads only the current and next months, so none of it reached HashTracks.

## Dedup result
- Kennels live: `dh3-tx`, `duhhh`, `noduhhh`, `fwh3`, `yakh3` (`prisma/seed-data/kennels.ts` ~2251–2300). Slugs `dallas-h3`, `duhhh`, `fort-worth-h3`, `noduhhh`, `yakh3` are in `sitemap-kennels.xml` (536 slugs; the top-level `sitemap.xml` is now an index of four sitemaps, so read `sitemap-kennels.xml`) and each page returned 200 on 2026-12-20.
- Source live: "DFW Hash Calendar" (`HTML_SCRAPER`, `upcomingOnly: true`, `scrapeDays: 365`, `sources.ts` ~1672), `kennelCodes: ["dh3-tx","duhhh","noduhhh","fwh3","yakh3"]`.
- Earlier delivery: no `handoffs/*dfw*`, no `scripts/data/*dfw*`. `scripts/backfill-dfw-history.ts` walks the grid but only `BACKFILL_MONTHS` back from today (default 24); earlier PRs #1224, #3462, #3590 filled recent gaps, not this archive.
- Decision: history backfill, frozen JSON + dumb loader.
- ⚠️ The production database was not queried (step 4). The kennel-page counts above come from the issues.

## Live source verification ✅
- **Source:** `http://www.dfwhhh.org/calendar/<YYYY>/$<MM>-<YYYY>.php` month grids, plus one `event.php?month=&day=&year=&no=N` page per run and `multi.php` pages for days with several events. All plain HTML over `curl` (HTTP 200, `text/html`); no JavaScript needed.
- **Archive depth (walked, not guessed):** months 2009-08 → 2011-12 return **404** (29 months, matching the issue's note for May 2010/2011); 2012-01 loads but is an empty grid; the first run is 2012-02-29. Every month 2012-02 → 2024-06 loads (0 failed fetches over 1,496 events).
- **Method:** a throwaway crawler (not committed) ran the repo's own `extractDFWEvents`, `extractDFWMultiEvents`, `parseDFWDetailPage` and `applyDetail` over each month, followed every multi-event day and every detail page, and kept the detail page's date over the grid date. 1,496 events came back; 21 fall after 2024-04-30 and overlap what the live adapter already holds, and 44 were not runs (below), so 1,431 are kept.
- Sample rows (verbatim from the pages):
  1. 2012-03-17 dh3-tx, no run number — "St. Paddy's Day Parade" — 11:00
  2. 2016-03-02 duhhh #343 — "Texas Independence day!" — 19:00 — hares "Always the Bitch, Nekked Kenny" — "The NorthEastern-most corner of DART Mockingbird Station parking lot." — $7.00 (matches #3824's own sample, № 343)
  3. 2018-05-19 fwh3 #853 — "Never Trust A Hare" — 14:00 — hares "Foreplay & Powered Pussy Play" — "Parking Lot Near 1439 Greenview Drive, Grand Prairie, TX" — "$7.00 — BYOB prelube beer"
  4. 2013-02-11 noduhhh #70 — "Just say no to VD" — 19:00 — hares "Little Ring, Mouthful, Nutless Professor" — "14754 Preston Rd, Dallas Texas" — $7.00
  5. 2021-03-14 yakh3, no number — "SEASON 4 KICKOFF PADDLE" — 11:00 — hares "Just Richie" — "River Legacy Park, Canoe/Kayak Launch, N. Collins Street, Euless, Texas 76040" — BYOB
  6. 2023-06-17 dh3-tx #1138 — "Waxchie Hash" — no time — hares "PO & IED" — "301 i-35E Red Oak, TX 75154" — $10.00
- **Rows kept, by kennel:**

  | kennelCode | rows | first → last | numbered | run-number range |
  |---|---|---|---|---|
  | `duhhh` | 558 | 2012-02-29 → 2024-04-24 | 540 | #154 → #747 (after the fixes below) |
  | `dh3-tx` | 314 | 2012-03-17 → 2024-04-20 | 283 | #851 → #1159 |
  | `fwh3` | 301 | 2012-03-03 → 2024-04-27 | 281 | #698 → #1005 |
  | `noduhhh` | 204 | 2012-03-12 → 2024-04-22 | 190 | #55 → #324 |
  | `yakh3` | 54 | 2021-03-14 → 2023-07-02 | 2 | #47, #69 |

  Rows per year: 2012 91, 2013 104, 2014 94, 2015 110, 2016 122, 2017 123, 2018 117, 2019 128, 2020 79, 2021 138, 2022 153, 2023 131, 2024 (to Apr) 41.
- Coord sanity: the source has no coordinates; no row carries `latitude`/`longitude`. End times: none (the event pages give a start time only); no multi-day `endDate` except the Pork Family campout days (listed one row per day).
- **Field-fill assertion table** (all 1,431 rows):

  | Field | n filled / 1431 | Plan if low |
  |---|---|---|
  | `title` | 1258 | 173 rows whose title was only the kennel name ("Dallas Urban Hash", "NODUH Hash", "Fort Worth Hash", "Dallas Hash") were left unset so `merge.ts` synthesizes one |
  | `startTime` | 1411 | the 20 without one are left unset |
  | `endTime` | 0 | not in the source |
  | `location` | 1355 | left unset, not synthesized |
  | `locationStreet` / `locationUrl` | 0 | not in the source |
  | `hares` | 1385 | |
  | `cost` | 1388 | kennel default `hashCash` covers the rest |
  | `description` | 1368 | |
  | `runNumber` | 1296 | missing on one-off events, parades, campouts and most YakH3 trips |
  | `coords` | 0 | not in the source |

## Cleaning applied to the frozen data (so the implementer can audit it)
Applied to the crawler output with a throwaway script, then frozen:
- **25 rows rerouted `duhhh` → `noduhhh`.** From 2012-03 to 2013-04 the grid shows NoDuh runs under the `DUH.png` icon. All 25 fall on a Monday (DUHHH runs Wednesdays), several are titled "NODUH Hash", and their numbers (#55–#74, every two weeks) continue straight into the `noduhhh` series (#139 in 2015-09). The adapter's icon map would have filed them under DUHHH.
- **Run numbers dropped as impossible:** `duhhh` and `fwh3` both read #457 on 2012-06-28 (template placeholder pages, no hares; neighbours are ~#150 and ~#698; both rows were later removed); the three Pork Family campout days (2022-10-07/08/09) all read #6969 (neighbours #1121 and #1123); and the "Christmas Party" row on 2016-12-17 repeats #814 from the "Prehashmas Party Trail" the same day.
- **Run number corrected:** duhhh 2021-09-22 read #6121; its neighbours are #611 and #613, so it is set to **#612**.
- **PII:** phone numbers and email addresses removed from `description` (97 rows), `location` (31), `cost` (76) and `hares` (3). Many `cost` strings carried a hash-cash email or PayPal link; those were cut, the amount kept. 0 residual matches for `@` or a phone pattern in any field. (`hares` "WhoTheF*%@isChip" is a hash name, not an email.)
- **44 rows that were not runs removed** (review of #3894). `runBackfillScript` stores every row as a confirmed run, and the source is `upcomingOnly`, so reconcile would never cancel them.
  - 16 called off in the title, hares or description: `duhhh` 2020-02-26, 2020-06-03, 2020-12-30, 2021-02-17, 2023-02-01, 2023-06-07; `fwh3` 2020-03-28, 2020-04-04, 2020-04-18, 2020-05-02, 2021-01-09; `noduhhh` 2020-05-25, 2022-11-07, 2022-11-21, 2023-01-30 ("POSTPONED or CANCELLED"; #299 ran on 2023-02-13), 2023-08-28.
  - 23 suspended or on hold: `duhhh` "SUSPENDED" 2020-03-25 to 2020-05-20 (5); `noduhhh` 2020-03-30 to 2020-12-21 (17), "ON HOLD" or blank. NoDuh came back on 2021-05-31 with #257, "after being off for over a year". Also `noduhhh` 2022-10-24.
  - 1 moved to another day: `fwh3` 2017-04-29.
  - 4 pages with nothing but a date: `duhhh` and `fwh3` 2012-06-28, `dh3-tx` 2020-12-19, `fwh3` 2020-12-26.
  - Kept, because people may still have met: `duhhh` 2022-11-09 ("Canceled?": meet at the brewery and decide), `noduhhh` 2023-08-14 (trivia night in place of a trail).
- **Links removed from descriptions:** online-meeting details and personal payment links.
- Left as the source has them (flag, not fixed): `noduhhh` repeats #139 (2015-09-08, 2015-09-21); `fwh3` repeats #699 (2012-07-21, 2012-08-04) and #917 (2020-10-17, 2020-10-31); small order inversions (`dh3-tx` #881/#880 in 2013-06, #1126/#1125 in 2022-12, #1151/#1150 in 2023-12; `fwh3` #737/#736 in 2013-12). Five days carry two rows for the same kennel (dh3-tx 2012-03-17 and 2017-03-11; fwh3 2012-04-28, 2016-07-04, 2016-12-17); titles differ, so they stay distinct.
- Not done: the backfill script's phase 2 (probing Wednesday and Saturday `event.php` URLs for runs the grid forgot, e.g. DH3 #1203, DUHHH #846). Those cases sat in 2025–2026 and are not in this window, but a handful of 2012–2024 runs may be missing from the grid. A probe pass could add them later.

## Kennel metadata (deep-dive complete)
No kennel profile change. All five kennels are seeded with `website: "http://www.dfwhhh.org"`; their existing `foundedYear` (Dallas H3 1978, DUHHH 2009, Fort Worth H3 1987, YakH3 2018) matches the issues. Nothing new to set.

## Historical backfill
- Available: **1,431 rows**, 2012-02-29 → 2024-04-27; fields title, startTime, location, hares, cost, description, runNumber.
- Plan: frozen `scripts/data/dfw-calendar-history-2012-2024.json` + loader `scripts/backfill-dfw-calendar-history.ts`, routed through `runBackfillScript` so rows go through the merge pipeline (fingerprint dedup makes a re-run a no-op). The parser is **not** committed.
- Coverage before 2012-02 is not recoverable from this source (404). The kennels are older (Dallas 1978, Fort Worth 1987, DUHHH 2009), so older runs would need another source.

## Ready-to-paste seed
No seed change.

```ts
// scripts/backfill-dfw-calendar-history.ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dfw-calendar-history-2012-2024.json";

const SOURCE_NAME = "DFW Hash Calendar";
const KENNEL_TIMEZONE = "America/Chicago";
const EXPECTED_ROWS = 1431; // lower it by whatever step 4/5 drops

export function loadDfwCalendarHistory(): RawEventData[] {
  return history as RawEventData[];
}

if (process.argv[1]?.endsWith("backfill-dfw-calendar-history.ts")) {
  runBackfillScript({
    sourceName: SOURCE_NAME,
    kennelTimezone: KENNEL_TIMEZONE,
    label: "Loading frozen DFW Hash Calendar history (2012-2024)",
    fetchEvents: async () => {
      const events = loadDfwCalendarHistory();
      if (events.length !== EXPECTED_ROWS) {
        throw new Error(`Expected ${EXPECTED_ROWS} rows, got ${events.length}. Aborting.`);
      }
      return events;
    },
  }).catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
```

Mirror `scripts/backfill-worthy-h3-history.ts` and its test for the loader shape (and a row-count + date-range test).

## Adapter notes
No adapter work. `upcomingOnly: true` is already on the source, so reconcile will not cancel these frozen rows.

**⚠️ Claude Code: verify before writing real code.** Confirm `runBackfillScript`'s current signature and that `RawEventData` carries `dogFriendly` (rows with TURD notes set it to `true`, written by `applyDetail`). Use `kennelTags` (array). Check `friendlyKennelName("YakH3", "Kayak Hash House Harriers")` and the `NODUHHH` short name for the 173 untitled rows; if the synthesized title is verbose, give those rows a plain title or fix the helper.

## Deep-dive checklist (nothing deferred)
- [x] logo (no change)  [x] foundedYear (no change)  [x] socials (no change)  [x] schedule (no change)  [x] hashCash (per-run `cost` filled)
- [x] description  [x] source live-verified (every month page and detail page fetched)  [x] history depth assessed (2012-02 floor, 404 before)
- [x] coord sanity (none in source)  [x] end times (none)  [x] kennelCodes already on the source

## Implementation gotchas (for Claude Code)
- **Sibling sweep:** the same calendar also carries other icons the adapter skips (FUH3 "fuBird.png", "ntif.png" and others link off-site). They are not DFW kennels HashTracks tracks; none are in the data.
- **#3803 (Foothill H3) is unrelated** — a Google Calendar source. It is not covered here.
- Run-number repeats and inversions listed above are source typos; the merge fingerprint includes `runNumber`, so rows sharing a date stay distinct.
- Frozen-dataset checks run: PII scrub, run-number continuity and monotonicity (exceptions listed above), weekday sanity (DUHHH Wed 578, Dallas/Fort Worth Sat ~290 each, NoDuh Mon 204 before rerouting), duplicate keys.
- Sonar: `Number.parseInt`, no negated ternaries, keep the loader at one function.
