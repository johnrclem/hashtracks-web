# Onboarding Handoff — H5 Hare & Hounds (Bedford) full history backfill — 2026-12-03

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `h5-gb`. No new kennel, source, region or seed change.
> `Closes #2969` (put that line in the PR body).
> 1. Branch off a clean `main`: `onboard/h5-gb-history-20261203`.
> 2. Write a throwaway parser for `https://www.h5hashers.org.uk/runsList.php` using **Parsing
>    rules** below. Commit only its output, `scripts/data/h5-gb-history.json`, plus the loader
>    `scripts/backfill-h5-gb-history.ts` (mirror `scripts/backfill-zh4-history.ts`).
>    ⚠️ `scripts/backfill-h5-history.ts` already exists and is **Honolulu H5**. Do not touch it.
> 3. Resolve the **same-day pairs** item with a test before any apply.
> 4. `npx tsc --noEmit && npm run lint && npm test`; dry run (`npx tsx scripts/backfill-h5-gb-history.ts`).
> 5. PR with the counts and the dry-run output.
> 6. Post-merge (separate step): apply with `BACKFILL_APPLY=1` (add
>    `BACKFILL_ALLOW_SELF_SIGNED_CERT=1` as other loaders do), then spot-check
>    `hashtracks.xyz/kennels/h5-hare-hounds`.

## Summary
- Type: **history backfill** (issue #2969)
- Adapter: none changed. Frozen JSON + loader bound to source **"H5 Hare & Hounds Website Hareline"**
  (`config.upcomingOnly: true`, so reconcile will not cancel these rows).
- Effort estimate: throwaway parser + ~40 line loader + curation of hare-column notes.
- Value: HashTracks shows 4 past runs; the kennel's own page lists 1,856 earlier ones back to 1991.

## Dedup result
- No earlier backfill: no `handoffs/*-h5-gb-history*`, no `scripts/data/*h5-gb*`, no script that
  targets `h5-gb`; `gh pr list --state all --search h5-gb` shows only onboarding/profile/geo PRs.
  The only H5 onboarding handoff is `handoffs/2026-08-23-h5-gb.md` (shipped in PR #2740).
- Prod (read from `/kennels/h5-hare-hounds`, 2026-12-03): **Past 4** = #1868 (2026-11-08) to
  #1871 (2026-11-29). **Freeze only rows dated before 2026-11-08.**

## Live source verification ✅
- `GET https://www.h5hashers.org.uk/runsList.php` → 200 with plain curl, ~337 KB. robots.txt does
  not disallow it. One page, no pagination.
- Data is an inline `runData = [...]` array that parses as strict JSON. Keys:
  `runno, date, hares, town, pub, postcode, maplink` (the hareline shape).
- 1,860 rows, #1 (1991-10-13) → #1871 (2026-11-29). **1,856 rows before 2026-11-08**, the last
  being #1867 (2026-11-01).
- Every `date` ("Sun 08 Nov 26") parses and its weekday matches, with 91–99 read as 19xx.
- Samples, verbatim:

  | runno | date | hares | town | pub | postcode |
  |---|---|---|---|---|---|
  | `1` | Sun 13 Oct 91 | (empty) | Old Warden | `The Hare and Hounds<span class="red">*/#</span>` | SG18 9HQ |
  | `200` | Mon 04 Sep 95 | Jorvik & Pecker | Pin Mill, Suffolk | The Butt & Oyster | IP9 1JW |
  | `700` | Sun 30 Jan 05 | White Rabbit & Pussies Galore | Silsoe | The Star & Garter | MK45 4DR |
  | `1533A` | Mon 20 Jul 20 | Forking | Woburn | The (Old) Woburn Ale House | MK17 9PZ |
  | `1533B` | Mon 20 Jul 20 | Capt Fantaaastic | Broom | The Cock | SG18 9NA |
  | `1862A` | Sun 27 Sep 26 | `Count & Lady P <font color=red>Away Hash</font>` | Denstone | Tavern | ST14 5HR |
  | `1867` | Sun 01 Nov 26 | OKC & Good Head | Cranfield | The Cross Keys | MK43 0JB |

## Parsing rules

🔴 **Do not reuse the live adapter's `toEvent` / `parseH5Date` as is** (the issue suggests it):
- `parseH5Date` hard-codes `2000 + yy`, so 1991–99 would land in 2091–99. Use `yy >= 91 → 19yy`.
- `Number.parseInt(runno)` turns `995599` into a run number and drops every `V…` row silently.
- It stamps every Monday 16:00. There are Mondays in every year (about 4–23 a year), mostly
  May–August, so most look like summer evening runs, not bank holidays.

**Run label** (1,856 rows):

| Shape | Rows | Emit |
|---|---|---|
| plain integer | 1,782 | `runNumber` |
| `NNNNA` / `NNNNB` / `971G` | 36 | `runNumber` = base integer, `eventLabel` = letter |
| `V1520`–`V1569` | 32 | `runNumber` = digits, `eventLabel: "Virtual"` (same numbering sequence) |
| `VGG`, `VDC` | 2 | no `runNumber`, `eventLabel: "Virtual"` (Apr 2020) |
| `EQ3`, `GI5`, `995599`, `41?` | 4 | no `runNumber` |
| other | 0 | fail loudly |

**startTime:** set it only from the row's own note (about 127 rows carry one: "Mon 730pm",
"7pm start", "12 Noon", "4pm BH Run"). Otherwise leave undefined, Sundays included: the current
11:00 is not verified for the whole archive. Check a few Monday notes by hand.

**hares:**
- Red/blue `<font>` / `<span>` segments are annotations, not names ("AGM", "Away Hash",
  "4pm BH Trail", "Mon", "Hangover Hash", "Pork Pie & Pimms"). Remove them from `hares`. Use an
  event name as `title`, a time as `startTime`, and drop "Hares Needed"/bare weekdays.
- About 106 untagged cells also carry notes ("Gispert Run - … 7pm start - meal apres",
  "1066 Hastings-Battle run", "Bike Treasure Hunt - Start 10:30 …"). No markup separates them:
  list them and curate by hand.
- Decode `&amp;`. #2968 (the same leak in the live adapter) is still open, so the frozen data must
  be cleaned by its own rules.

**pub / town:** strip trailing `*`, `#`, `*/#` (child/dog legend) and the `LOST PUB`, `CLOSED`,
`LOST`, `LOST TO FIRE`, `MOVED` suffixes, tagged or not (about 165 rows say lost or closed).
`location` = pub, else town; `locationStreet` = town (when pub exists) + postcode.

**Virtual placeholders:** 32 rows are `You` / `Your town` / `chez vous` (some hares read
"Everyone" or carry an event note). **Load them** (the source records them as numbered runs) with
no hares, location or coords for the placeholder values; keep a real event name as `title`.

**Other:** `kennelTags: ["h5-gb"]`; `sourceUrl` = the runsList URL; `title` undefined unless an
event name exists. Scan the frozen file for emails and phone numbers (none matched an email or
11-digit pattern in this research pass, which is not a full PII review).

## ⚠️ Claude Code must confirm — same-day pairs
18 dates carry two rows:

- Different base numbers, safe: 2001-06-11 (510/511), 2002-10-13 (581/582).
- **Same base number, at risk (16):** 1997-10-12 (314A/B), 1999-10-17 (424A/B), 2001-04-15
  (503A/B), 2011-10-30 (1066/1066A), 2012-12-02 (1124/1124A), 2020-07-20, -07-27, -08-03, -08-10,
  -08-17, -08-24 (1533–1538 A/B), 2023-05-21 (1684A/B), 2024-06-02 (1738A/B), 2025-05-11
  (1789A/B), 2026-06-07 (1846A/B), 2026-09-27 (1862A/B).

Reading `src/pipeline/merge.ts` (same-day matcher), a second same-batch row with an equal run
number is treated as the same event, and `eventLabel` is not consulted there. The #1848 Mijas
test covers the **date-correction** path on different dates only. Test one pair first. If it
collapses, either fix the matcher in its own PR, or emit the second row with no `runNumber` and
no `startTime` (keep `eventLabel`). Also confirm no later pass welds them.

**Expected result: 1,856 canonical events created.** About 1,840 means the pairs collapsed.

Same base number on different dates (617/617A, 971/971G, 980/980A, 1628A/1628): keep both.

## Source anomalies (keep verbatim; do not "fix")
- Numbers out of date order: 499→500 (500 is 8 days earlier), 555/556, 666/667, 700/701,
  776/777, 1009/1010, 1111/1112, 1218/1219, 1399/1400, 1500/1501. Dates and weekdays are self-consistent,
  and nothing pins a correction. This will trip a monotonic-number check; allowlist these.
- Numbers absent from the page (37): 13, 16, 18, 38–40, 52, 59, 87, 89–91, 94–99, 101–106,
  400, 401, 434–436, 438, 456, 457, 740, 933, 934, 1007, 1008. Date gaps follow some of them.

## Coordinates
- 160 rows (of 1,860) have no `maplink`; 215 have no postcode.
- `maplink` is `?x=&y=` OS National Grid metres (E 251734–639242, N 57634–502128), not lat/lng.
  The repo has no shared converter or proj4 dependency.
- **Recommended:** convert OSGB36 → WGS84 in the throwaway parser and freeze `latitude` /
  `longitude`. This avoids geocoding about 1,700 rows by name and putting lost pubs in the wrong
  town. `scripts/backfill-ch3-gb-history.ts` describes the same conversion in its header. Check a
  few results against their postcodes. Rows without a maplink: leave coords undefined.

## Field-fill (all 1,860 rows)

| Field | filled | Note |
|---|---|---|
| `hares` | 1,834 | before removing notes and placeholders |
| `location` (pub) | 1,780 | town fallback (1,788) |
| postcode | 1,645 | into `locationStreet` |
| coords source (`maplink`) | 1,700 | OS grid |
| `startTime` | ~127 | notes only |
| `title` | few | event names only |
| `endTime`, `cost`, `description`, distance | 0 | not in feed |

## Kennel metadata
No change. Already live (Est. 1991, which row #1 corroborates).

## Frozen-dataset checks before shipping
PII scan; every date within 1991-10-13 → 2026-11-01; row count 1,856; no `<` or `&amp;` left in
any string; no `hares`/`location` equal to a placeholder; run-number inversions limited to the
list above.
