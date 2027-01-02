# Onboarding Handoff — DST (dst-h3, Stuttgart) history backfill, 188 runs (2009–2014) — 2026-12-25

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `dst-h3`. No new kennel, alias, region, source, adapter or migration. Put `Closes #3515` in the PR body.
> 1. Branch off a clean `main`: `onboard/dst-h3-history-20261225`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-25-dst-h3-history.data.json` to `scripts/data/dst-h3-archive-2009-2014.json` (a plain array of 188 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-dst-h3-archive-history.ts` (below), bound to the source **"Stuttgart H3 Google Calendar"**.
> 4. Query prod read-only for `dst-h3` events on the file's dates, including cancelled or hidden ones and rows from "DST H3 Static Schedule". The public Past tab showed none. If you find one, look at it before loading: drop the row if it is the same run already stored, and lower `EXPECTED_ROWS`.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 188`, 2009-04-07 → 2014-08-12, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=188 updated=0 blocked=0`.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** check `blocked=0` and that https://www.hashtracks.xyz/kennels/dst shows 2009-04-07 as its oldest date.

## Summary
- Type: **history backfill** (issue #3515, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: DST's own yearly trail pages hold 188 runs from before and between the calendar's entries, each with a run number, venue and hare.

## Dedup result
- Kennel live: `dst-h3` (page slug `dst`). Sources that feed it: "Stuttgart H3 Google Calendar" (`GOOGLE_CALENDAR`, trust 7) and "DST H3 Static Schedule" (trust 2).
- Bind to the calendar source, as `scripts/backfill-dst-h3-2010-history.ts` did. The static source generates placeholders and should not own real runs.
- Earlier delivery: no `handoffs/*dst*`, no matching file in `scripts/data/`. PR #3540 and its 2010 script **updated** 31 existing runs (#38–#68); none of those dates is in this file.
- On HashTracks: the kennel page's Past tab, expanded fully in a browser on 2026-12-25, listed 720 events, 355 of them dated 2019 or earlier. ⚠️ The database was not queried (step 4).

## Live source verification ✅
- **Source:** `http://dsth3.gotothehash.net/trails2009.html` … `trails2019.html` (static HTML tables, all curl 200). `robots.txt` returns 404, so there are no crawl rules.
- **Encoding:** Windows-1252. Decode as such or "Straße" breaks.
- **Columns:** run number, day and month (year from the page), start location, hares, photo link, trail link.
- **Archive rows parsed:** 508 across 2009–2019 (26 / 41 / 54 / 54 / 54 / 52 / 53 / 52 / 53 / 51 / 18).
- **Missing from HashTracks:** 189 archive dates, of which 188 are loaded. By year: 2009 26 (#1–#26), 2010 11 (#27–#37), 2011 14 (#108–#121), 2012 52, 2013 53, 2014 32 (#230–#261). This matches the issue's 188.
- **Held out:** #311, which the archive dates 2015-07-23 (Thursday) and HashTracks already has as #311 on 2015-07-21.
- **Weekdays:** all 188 rows are Tuesdays.
- **2019:** every row on `trails2019.html` (to 2019-05-04) is already on HashTracks.
- **Start time:** none per row. The home page says "every Tuesday evening at 1830", which is the kennel default, so `startTime` is left unset.

| Field | n filled / 188 | Notes |
|---|---|---|
| `runNumber` | 188 | from the row; strictly increasing |
| `title` | 188 | `DST #N` |
| `location` | 188 | venue text as posted |
| `hares` | 187 | as posted; #158 has none |
| `description` | 3 | notes moved out of venue or hares: #34, #135, #212 |
| `sourceUrl` | 188 | year page plus a row-identifying fragment (the page has no such anchor), so no two rows share a URL |
| `startTime` / `endTime` / `cost` / `locationUrl` / coords | 0 | not in the archive |

Sample rows:
1. 2009-04-07 #1 — Wildpark Straße, Stuttgart — Hazukashii
2. 2012-01-03 #122 — Karlsruher Straße 2, 70771 Leinfelden-Echterdingen — Tinman
3. 2012-04-03 #135 — Bahnhof Straße 1, 73776 Altbach — Hazukashii — "3rd Anniversary"
4. 2013-12-31 #229 — Goldberg S-Bahn, Vaihinger Str., 71032 Böblingen — One in Every Port & Cunning Linguist
5. 2014-08-12 #261 — Am Höhenpark 2, 70192, Stuttgart — Big Condom & Matthew McKindofgay

## Corrections made when this was built (2027-01-02)
The data file was compared with the live pages again and edited. It differs from them here:
- **23 venues respelled:** #6, #11, #13, #15, #17, #22, #29, #32, #109, #110, #111, #114, #117, #132, #139, #141, #147, #148, #155, #209, #214, #229, #244. The merge replaces a venue that has "Straße" as a word of its own with Google's address, which dropped the S-Bahn station or landmark, or pinned another street. #13 and #244 also name their town; #244's (Sindelfingen) is inferred.
- **#246's postcode** is 70327 (Wangen), not 30327.
- **#158 has no hare.** The page says "Unavailable".

## Caveats
- **Other source spellings are kept**, including inconsistent ones ("Whiney"/"Whiny Little Skirt", "Flaschendkind", "Rūckert Straße").
- **#138** hares are posted as "#1 Wild Cat / #2 Hazukashii".
- **Venues are planned start points** as listed by the kennel.
- **Stored numbers that disagree with the archive (not in this load):** 2018-11-27 shows "#105" (archive #487), and runs from 2018-12-11 to 2019-02-26 are stored one number behind the archive (488–497 vs 489–498). 2019-03-05 is stored as #498 (archive "499a"). #3540 records that the calendar used #488 twice. Worth a follow-up issue.
- **99.x runs:** the archive labels 2011-08-16 to 09-13 as 99.1–99.6; HashTracks already stores them as #101–#106.

## Reconcile safety
The newest row is 2014-08-12, far outside both sources' `scrapeDays: 90` window, so no scrape can cancel these rows. No source config change.

## Ready-to-paste loader
⚠️ Check the imports against the current files. If the runner reports rows dropped by an archive cutoff, follow its message; do not work around it.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dst-h3-archive-2009-2014.json";

const EXPECTED_ROWS = 188;

runBackfillScript({
  sourceName: "Stuttgart H3 Google Calendar",
  kennelTimezone: "Europe/Berlin",
  label: "Loading frozen DST (dst-h3) 2009-2014 trail archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`dst-h3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] history depth (#1, 2009-04-07)  [x] dedup against the live kennel page
- [x] PII: no emails or phone numbers in the JSON  [x] weekday check  [x] encoding  [x] reconcile safety noted
