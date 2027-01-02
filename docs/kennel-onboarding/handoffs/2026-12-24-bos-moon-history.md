# Onboarding Handoff — Boston Moon + Boston H3 history backfill, 119 runs (2008–2009) — 2026-12-24

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennels `bos-moon` and `boh3`. No new kennel, alias, region, source, adapter, config or migration. Put `Closes #3503` in the PR body.
> 1. Branch off a clean `main`: `onboard/bos-moon-history-20261224`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-24-bos-moon-history.data.json` to `scripts/data/boston-hash-calendar-2008-2009.json` (a plain array of 119 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-boston-calendar-2008-history.ts` (below), bound to the source **"Boston Hash Calendar"**.
> 4. Query prod read-only for events from the "Boston Hash Calendar" source dated before 2009-10-07, under any kennel and any status (older loads may have filed other clubs under Boston H3). The public pages showed none. If a row in the file is already there, drop it and lower `EXPECTED_ROWS`.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 119`, 2008-01-06 → 2009-10-04, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=119 updated=0 blocked=0`.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** check that https://www.hashtracks.xyz/kennels/boston-moon gains 17 runs (oldest 2008-01-24) and https://www.hashtracks.xyz/kennels/boston-h3 gains 102 (oldest 2008-01-06).

> **Scope:** #3503 asks for the 17 Boston Moon runs. The 102 Boston H3 rows come from the same calendar window and rest on the judgment calls below. If the owner declines them, load the rows tagged `bos-moon` only (`EXPECTED_ROWS = 17`).

## Summary
- Type: **history backfill** (issue #3503, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: the shared Boston Hash Calendar starts in January 2008, HashTracks starts in October/November 2009. This loads the 17 Boston Moon runs in the issue plus 102 Boston H3 runs from the same window.
- **Do not use `scripts/backfill-gcal-history.ts` for this.** Run against this source (days 9999, current config), the adapter drops the all-day entries (2008-01-18 to 2008-08-27 is all all-day) and routes many untagged titles nowhere. It also reads "AGM Fatboy @ the Beantown Pub" as Beantown City H3.

## Dedup result
- Kennels live: `bos-moon` (page `/kennels/boston-moon`) and `boh3` (`/kennels/boston-h3`). Source "Boston Hash Calendar" (`GOOGLE_CALENDAR`, `bostonhash@gmail.com`, trust 7) already feeds both.
- Earlier delivery: no `handoffs/*bos-moon*`, no `scripts/data/*boston*`. PR #3540 corrected calendar-era Moon rows; it loaded none of these.
- On HashTracks (checked 2026-12-24): the Boston H3 Past tab, fully expanded in a browser, listed 1,429 runs; the oldest is 2009-10-07. The Boston Moon page's earliest run is 2009-11-02. ⚠️ The database was not queried (step 4).

## Live source verification ✅
- **Source:** Google Calendar API, calendar `bostonhash@gmail.com`, `timeMax=2009-11-10`: 186 entries, one page, the first on 2008-01-06. The public ICS also returns 200 `text/calendar`.
- **Window loaded:** up to 2009-10-06 (`boh3`) and 2009-10-03 (`bos-moon`). 2009-10-07 onward is already on HashTracks.
- **Sample rows:**
  1. 2008-01-24 — `bos-moon` #66 — all-day — 450 Huntington Ave, Boston — theJizzMoppa — $5
  2. 2008-04-13 — `boh3` — No-Running-Allowed CarboLoad @ Doyle's — all-day — 3484 Washington St
  3. 2008-09-19 — `bos-moon` — The BHM3 Returns @ the Sligo — 18:30
  4. 2009-10-03 — `bos-moon` — Moon Hash @ MJ O'Connors — 13:30 — $5
  5. 2009-10-04 — `boh3` — Gay Pride's Hash @ John Harvard's Brew House--Harvard Sq — 14:30 — $10

| Field | `boh3` / 102 | `bos-moon` / 17 | Notes |
|---|---|---|---|
| `title` | 102 | 17 | calendar summary, minus the `[BH3…]`, `[BMH3]` or `BMH3:` prefix |
| `runNumber` | 0 | 2 | only #66 and #69, which the titles state. `[BH3 2008#N]` is a per-year calendar count, not the run number, so it is dropped |
| `startTime` | 63 | 11 | all-day entries have none |
| `location` | 101 | 16 | calendar location field, verbatim apart from a trailing "US" or phone area code, and one dead short link |
| `hares` | 53 | 11 | from the description, extracted by pattern and hand-checked where it over-ran |
| `cost` | 9 | 9 | the "Hash Cash" line |
| `sourceUrl` | 102 | 17 | the calendar entry's own link |
| `description` / coords / `endTime` | 0 | 0 | descriptions left out (long, with phone numbers and email addresses) |

## What was left out (59 entries in the window)
| Count | Why |
|---|---|
| 17 | Cumbridge H3 (CH3): no HashTracks kennel (seed and kennel sitemap checked) |
| 14 | mismanagement and volunteer meetings |
| 14 | no trail: drinking days, volunteering, party, pub crawls, "NO HASH!", marathon beer checks and drinking |
| 3 | Boston Shiggy H3, no HashTracks kennel |
| 3 | Seacoast (2) and Cape Cod (1) events |
| 2 | Jamaica Plain H3, no HashTracks kennel |
| 2 | Boston Old Fahts trails, no HashTracks kennel |
| 2 | "Fatboy" entries (2008-10-19, 2009-04-19); the text does not say there is a trail |
| 1 | Dog's Bollocks (visiting NYC club) trail, 2008-10-11 |
| 1 | Burlington Invihash weekend in Vermont, 2008-07-11; host not established |

## Judgment calls for the owner
- **Untagged titles count as Boston H3.** From October 2008 most entries carry no `[BH3]` prefix. Everything on this calendar that is not named as another club, a meeting or a non-run is loaded to `boh3`.
- **Social entries.** An entry is loaded when it reads as a trail. "The Marathon Pub Crawl & Karaoke" (2008-04-18) is loaded because it names hares and says where to find the pack on trail. The Davis Square pub crawl (2008-10-17) names hares but is a bar timetable, so it is held out. "Corporate Drinking Challenge" (2008-06-26) carries a calendar count (`#31`) but is a volunteer drinking shift, so it is held out.
- **Stricter than the stored history.** HashTracks already holds meetings and Cumbridge entries under Boston H3 after 2009-10-07 (for example "MisMgt Mtg @ Wang's" and "CH3 XXXMas Hash @ The Burren"). This file leaves those kinds out. Cleaning the stored ones is not part of this load.
- **"Waking Moon BMH3 Prelube" (2009-04-16)** is loaded as the Moon run: its text says the Waking Moon trail starts that evening. It is one of the 17 in the issue.
- **Planned, not proven run.** These are calendar entries.
- **Home addresses.** Four locations are, or may be, hashers' homes. Their streets were left out of the data file on 2027-01-01.
- **Data file updated 2027-01-01** when the backfill was built: stated hares, start times and costs were added and some locations reworded. The loader's header lists the changes, so the fill table above is out of date.

## Reconcile safety
Every row is dated 2009-10-04 or earlier, far outside the source's `scrapeDays: 365` window, so no scrape can cancel them. No source config change.

## Ready-to-paste loader
⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/boston-hash-calendar-2008-2009.json";

const EXPECTED_ROWS = 119;

runBackfillScript({
  sourceName: "Boston Hash Calendar",
  kennelTimezone: "America/New_York",
  label: "Loading frozen Boston Hash Calendar 2008-2009 history (boh3, bos-moon)",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`Boston archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] history depth (calendar starts 2008-01-06)  [x] dedup against the live kennel pages
- [x] PII: no emails or phone numbers in the data file  [x] one kennel per row, no same-day duplicates per kennel  [x] reconcile safety noted
