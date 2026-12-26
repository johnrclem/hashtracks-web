# Onboarding Handoff — DCH4 (dch4, Washington, DC) history backfill, 370 runs (2016–2026) — 2026-12-26

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `dch4`. No new kennel, alias, region, source, adapter or migration. Put `Closes #3544` in the PR body.
> 1. Branch off a clean `main`: `onboard/dch4-history-20261226`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-26-dch4-history.data.json` to `scripts/data/dch4-wordpress-2016-2026.json` (a plain array of 370 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-dch4-wordpress-history.ts` (below), bound to the source **"DCH4 WordPress Trail Posts"**.
> 4. Query prod read-only for `dch4` events dated 2016-06-25 → 2026-02-14, including cancelled or hidden ones. The public Past tab showed none before 2026-02-21. If you find one, look before loading: drop the row if it is the same run already stored, and lower `EXPECTED_ROWS`.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 370`, 2016-06-25 → 2026-02-14, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=370 updated=0 blocked=0`. Check the three rows with `endDate` came through as multi-day.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** check `blocked=0` and that https://www.hashtracks.xyz/kennels/dch4 shows 2016-06-25 as its oldest date.

## Summary
- Type: **history backfill** (issue #3544, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: dch4.org's WordPress posts hold 370 datable DCH4 runs from before HashTracks' first one.

## Dedup result
- Kennel live: `dch4`. The page lists three sources: "DCH4 WordPress Trail Posts" (this one), "DCFMH3 Google Sites Calendar" and Hash Rego.
- Bind to the WordPress source: the rows come from it, and it is the kennel's own site.
- Earlier delivery: no `handoffs/*dch4*`, no `dch4` file in `scripts/data/`, no backfill PR found (`gh pr list --state all --search "dch4 backfill"` returned unrelated PRs).
- On HashTracks: the Past tab, expanded in a browser on 2026-12-26, starts at 2026-02-21 (#2300). ⚠️ The database was not queried (step 4).

## Live source verification ✅
- **Source:** `http://dch4.org/wp-json/wp/v2/posts` (`per_page=100`, pages 1–5, `X-WP-Total: 468`, all HTTP 200 by plain `curl`). `robots.txt` disallows nothing. Use `http://`: the https certificate is for another host.
- **Archive depth:** first post 2016-05-13, first run post 2016-06-02.
- **Rows:** 370, dated 2016-06-25 → 2026-02-14. By year: 2016 21, 2017 46, 2018 51, 2019 50, 2020 46, 2021 25, 2022 11, 2023 41, 2024 38, 2025 37, 2026 4. The thin 2021–22 years are thin on the site too.
- **What is in:** posts that announce a numbered DCH4 trail with a stated date, four unnumbered DCH4 trail posts (2017-02-04, 2021-03-06, 2021-07-03, 2021-08-21; the first carries #1942 in its body), and one hand-read row for the 2000th trail (2018-04-14) from the anniversary-weekend post.
- **Dates:** from the title, else the body; the year comes from the publish date when absent or plainly wrong. No row uses the publish date as its run date. Every row's date is 0–32 days after its post.
- **Weekdays:** all Saturdays except six that the posts state: 2018-09-14 (Fri, title only, ⚠️ possibly a typo for the 15th), 2018-10-08 (Mon), 2019-08-30, 2020-09-18 and 2020-09-25 (campout or multi-day Fridays), 2020-08-30 (Sun, rain move).

| Field | n filled / 370 |
|---|---|
| `runNumber` | 364 |
| `title` | 91 (place-only or broken titles left unset; `merge.ts` synthesizes) |
| `startTime` | 348 |
| `location` | 341 |
| `locationUrl` | 48 (only where the post had a map link) |
| `hares` | 321 |
| `cost` | 240 |
| `onAfter` | 142 |
| `trailLengthText` | 99 |
| `difficulty` | 12 |
| `endDate` | 3 |
| `endTime` / coords / `description` | 0 |

Body fields come from the repo's own `parseDch4Body`, then a hand pass.

Sample rows:
1. 2016-07-16 #1915 — "Mid-Summer Trail of Peace, Love and Music" — Quick Closing, For Sale or Rent, Board of Erections — 14:00 — $6
2. 2018-04-14 #2000 — "DCH4 40th Anniversary & 2000th trail" — TacoArepa, Bethesda — 15:00
3. 2019-08-30 → 09-01 #2070 — "Blue Knob Campout"
4. 2022-06-18 #2166 — Burnt Mills West Special Park — Pervarotti, Thor, Sushi — 15:00 — $7
5. 2026-02-14 #2299 — 3west, Princess Jizzmine, Blonde Roots — 14:00 — $7

## Run numbers
- Kept as posted, including duplicates the site itself has: #1913, #2109, #2168, #2249, #2265 each appear on two dates.
- Left unset where the posted number is an obvious typo that breaks the order: "1235" (2021-01-02), "1238" (2021-02-13), "2021" (2024-01-27), and the unnumbered posts of 2021-03-06, 2021-07-03 and 2021-08-21.
- Gaps in the sequence are left as gaps. Some numbers went to "invasion" weeks that are not loaded (for example, the CCH3 invasion on 2023-08-26 sits between #2201 and #2203).
- Dedup in `merge.ts` across dates needs the same `sourceUrl` and run number; every row has its own post URL, so repeated numbers should not collapse.

## Held out (not in the file)
- **Posts that state no date (9 numbered):** #1910, #1911, #1912, #1921, #1925, #1927, #1929, #2088, #2181. Also the unnumbered 2016-11-07 "After The Half Mind-Marathon Trail!". The weekly Saturday pattern suggests each date, but the post does not state it. An owner can add them by hand.
- **Not DCH4 trails:** no-trail and cancellation notices, drinking practices, hare requests, and "invasions" of other kennels' runs (WH4, OFH3, CCH3, Hangover, DC Full Moon, DC Red Dress).
- **Duplicates or placeholders (5):** the earlier copies for 2018-09-08 and 2020-01-18, the 2019-05-27 "TBD" #2057, a stray 2017-dated #1986, and the 2021-11-11 post for 11/20 replaced by the #2158 post.
- **Postponed run:** #2242 was posted for 8/3/24 and posted again, with the same trail and text, for 8/17/24. Only 8/17 is loaded. No post says 8/3 was cancelled, so this is an inference.
- **1979–1996 "Hash Trash Archive":** dch4.org/history/ links a Google Drive folder. The folder link and its embedded view both returned HTTP 404 to a signed-out `curl`, so nothing was checked or loaded.

## Caveats
- Source spellings are kept ("White Elepant", "12 Down Dows").
- Some locations are long directions text, and some are hashers' homes, as the kennel published them. Phone numbers, meeting IDs and one email address were removed.
- 2020 rows include virtual trails with no location. Start times that were only the Zoom circle were changed to the trail time or left unset.
- #2145 (2021-05-15): the body's "Time" line says "Nov 14–15", apparently copied from an older post. The title date is used.
- #2144 (2021-04-17): the title has no date; the body says April 17.
- Date overrides: #1981's title says 12/3/2017 but the body says Saturday 2 December (body used); #1936 is dated 12/24 from "Christmas Eve". Title years corrected on #2038, #2043, #2166, #2229 and the 2024-11-09 #2249.
- Hares are unset on four pickup-hash rows that named no one.
- Co-hosted runs (for example 2021-08-14 with OFH3, 2022-06-04 with MVH3) load under `dch4` only.
- **Outside this load:** HashTracks' Past tab also skips numbers after 2026-02-21 (for example #2314–#2321, between 2026-06-20 and 2026-08-01). Not investigated.

## Reconcile safety
The newest row is 2026-02-14, far outside the source's `scrapeDays: 90`, and the source already has `config.upcomingOnly: true`. No source config change.

## Ready-to-paste loader
⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dch4-wordpress-2016-2026.json";

const EXPECTED_ROWS = 370;

runBackfillScript({
  sourceName: "DCH4 WordPress Trail Posts",
  kennelTimezone: "America/New_York",
  label: "Loading frozen DCH4 2016-2026 trail posts",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`dch4 history has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] history depth  [x] dedup against the live kennel page
- [x] PII: phones, emails, meeting IDs removed  [x] weekday and number-order checks  [x] reconcile safety noted
- [ ] loader not run here (no dry run from the research clone)
