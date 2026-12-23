# Onboarding Handoff — CH4 (ch4-dk, Copenhagen) history backfill, 182 runs (2002–2025) — 2026-12-23

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `ch4-dk`. No new kennel, alias, region, source, adapter or migration. Put `Closes #3498` in the PR body.
> 1. Branch off a clean `main`: `onboard/ch4-dk-history-20261223`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-23-ch4-dk-history.data.json` to `scripts/data/ch4-dk-runsheet-2002-2025.json` (a plain array of 182 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-ch4-dk-runsheet-history.ts` (below), bound to the source **"Copenhagen Howling H3 Runsheet"**.
> 4. Query prod read-only for `ch4-dk` events (and `ch3-dk` events titled "CH4 …") on the file's dates. The public kennel page showed none; if you find one, drop that row and lower `EXPECTED_ROWS`.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 182`, 2002-04-25 → 2025-12-05, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=182 updated=0`, including both runs on the three double dates (#84/#85, #96/#97, #150/#151).
> 6b. Before the prod apply, renumber the stored 2015-07-03 `ch4-dk` event from #243 to #242 (see Caveats), or tell the owner to.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** check `blocked=0` and that https://www.hashtracks.xyz/kennels/ch4-dk shows 2002-04-25 as its oldest date.

## Summary
- Type: **history backfill** (issue #3498, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: ch4.dk keeps its old runsheet rows inside HTML comments. The live adapter reads only visible rows, so most runs before 2015 never reached HashTracks.

## Dedup result
- Kennel live: `ch4-dk`. Source "Copenhagen Howling H3 Runsheet" (`HTML_SCRAPER`, `https://ch4.dk/`, trust 6).
- Earlier delivery: no `handoffs/*ch4-dk*`, no `scripts/data/*ch4*`. PR #3540 and PR #978 corrected or loaded calendar-era rows; neither loaded these.
- On HashTracks: the kennel page's Past tab, expanded fully in a browser on 2026-12-23, listed 113 runs (#207, 2012-05-03 → #375, 2026-11-27). Rows on any of those dates are excluded. ⚠️ The database was not queried (step 4).

## Live source verification ✅
- **Source:** `https://ch4.dk/` (curl 200, 390 KB). `robots.txt` disallows only `/pix/`, `/stat/`, `/temp/`.
- **Rows:** `<tr>` runsheet rows, most commented out as `<!--- tr align="center">`, so split on the commented tag too. Numbers #82 → #375 are all present (#130 is written `#13 0`), #222 appears twice: 295 past rows, 113 already on HashTracks, **182 here**. The #100 row is a one-cell announcement ("#100 August 12th 2003").
- **Dates:** yearless rows (#82–#91, most of #101–#128) took the year from their neighbours. Every row that names a weekday agrees with its date.
- **Encoding:** the page declares iso-8859-1 but mixes UTF-8 and already-damaged characters (`EF BF BD`). Venue names were repaired by hand (Østerbrogade, Kildevæld, Brønshøj …).
- **Not used:** the bare date list near the bottom of the page (#79–#100 and full-moon tables) is a planning list, not runsheet rows. #79 and #80 appear only there.
- Sample rows:
  1. 2002-04-25 #82 — 20:00 — Skt. Thomas Plads, Frederiksberg — Bogey
  2. 2007-08-03 #149 — 20:00 — Jernbanecaféen, Reventlowsgade 16 — McThunder
  3. 2012-04-06 #206 — 20:00 — Cafe Ellebo — Red Carpet
  4. 2016-05-21 #251 — 14:00 — LOKOMOTIVVÆRKSTEDET — Annual Beer Festival
  5. 2025-12-05 #363 — 20:00 — Jaguar Bodega — Party Penis and friends

| Field | n filled / 182 | Notes |
|---|---|---|
| `title` | 182 | `CH4 #N`, the live adapter's format |
| `runNumber` | 182 | from the row |
| `startTime` | 180 | missing: #100, #192 ("21-22ish") |
| `location` | 181 | missing: #100 |
| `hares` | 114 | "Live hares" and "Hares wanted" omitted; hare cells that held event notes moved to `description` |
| `description` | 58 | row notes (some condensed, not verbatim), except the generic "Full Moon Hash" |
| `sourceUrl` | 182 | `https://ch4.dk/#run-<N>-<date>`: the source page plus a row-identifying fragment (the page has no such anchor). One shared URL would let the merge's same-URL date correction move a stored #222 or #243 |
| `cost` / `locationUrl` / coords / `endTime` | 0 | not loaded |

## Caveats
- **Planned, not proven run.** These are runsheet rows. The kennel kept them after the date, but a cancelled or moved run may remain.
- **Stored run number to fix (not in this load).** ch4.dk has #242 on 2015-07-03 and #243 on 2015-07-31. HashTracks has "#243" on 07-03. The 07-03 row is held out and the 07-31 row loads as #243, so renumber the stored 07-03 event to 242.
- **#222 used twice by the source:** 2013-06-28 (loaded here) and 2013-07-19 (already on HashTracks).
- **#89** (2002-09-21) precedes **#88** (2002-10-18), as posted.
- **Spellings inferred:** "Ib von Täinen" (source has a broken `&aumlaut;`; HashTracks already spells it this way) and "Just Maté" (damaged character).
- **#140** (2006-11-03) was a pub crawl in Chiang Mai, as the row says. The contact phone numbers in it were removed.
- **#306–#308** (2021) are COVID-era self-guided or restricted runs.
- **Out of scope:** #3498 also reports wrong time or venue on stored runs #357 and #359. This backfill only adds missing runs.

## Reconcile safety
Every row is dated 2025-12-05 or earlier, more than 365 days before 2026-12-23, so all fall outside the runsheet source's `scrapeDays: 365` window and no scrape can cancel them. No source config change.

## Ready-to-paste loader
⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/ch4-dk-runsheet-2002-2025.json";

const EXPECTED_ROWS = 182;

runBackfillScript({
  sourceName: "Copenhagen Howling H3 Runsheet",
  kennelTimezone: "Europe/Copenhagen",
  label: "Loading frozen CH4 (ch4-dk) 2002-2025 runsheet archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`ch4-dk archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] history depth (#82, 2002-04-25 → #375)  [x] dedup against the live kennel page
- [x] PII: no emails or phone numbers in the JSON  [x] weekday check  [x] encoding repaired  [x] reconcile safety noted
