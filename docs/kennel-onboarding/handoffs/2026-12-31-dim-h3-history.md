# Onboarding Handoff — DIM history backfill, 136 runs (2016–2025) — 2026-12-31

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `dim-h3` (Colorado Springs, CO). No new kennel, alias, region, source, adapter, config or migration. Put `Closes #3615` in the PR body.
> 1. Branch off a clean `main`: `onboard/dim-h3-history-20261231`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-31-dim-h3-history.data.json` to `scripts/data/dim-h3-2016-2025.json` (a plain array of 136 `RawEventData` rows).
> 3. Add the loader `scripts/backfill-dim-h3-history.ts` (below), bound to the source **"Colorado Springs H3 Calendar"**.
> 4. Query prod read-only for events dated before 2026-03-09 under `dim-h3`, and under `pph4` on any date in the file, any status. The public pages showed none. If a row is already there, drop it and lower `EXPECTED_ROWS`; if it sits under `pph4`, stop and report it.
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Dry-run. Expect `Total parsed: 136`, 2016-04-04 → 2025-10-20, 0 skipped. The dry run does not simulate merge matching, so also apply on a dev DB and confirm `created=136 updated=0 blocked=0`.
> 7. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`. **DO NOT apply or seed against prod.**
> 8. **After the owner applies:** check that https://www.hashtracks.xyz/kennels/dim goes from 23 past runs (2026-12-31) to about 159, oldest 2016-04-04 (#232).

## Summary
- Type: **history backfill** (issue #3615, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader. Effort: small (data already curated).
- One-line: the calendar has DIM runs back to April 2016 and HashTracks starts at #391 (2026-03-09). This loads what the calendar holds of #232–#390.
- **Why not a wide-window scrape** (the issue's suggestion). Run without a database, the current adapter and seed config get many of these rows wrong:
  - 33 of the 136 runs come back tagged `pph4`, because their titles don't start with "DIM".
  - 3 real runs are missing: 2018-06-18 and 2022-09-19 (all-day entries) and 2022-07-11 (no title).
  - 25 runs have a clock time as the hare ("6:15pm"), read from the "Hare: 6:15pm" departure line.
  - Bare "DIM" titles are replaced by a line of description ("Pre-lube and", "Trail: A to A").
  - It would also store placeholders and a postponement notice as runs.

## Dedup result
- Kennel live: `dim-h3`, page `/kennels/dim`. Source `GOOGLE_CALENDAR`, already linked to it.
- Earlier delivery: no `handoffs/*dim*`, no `scripts/data/` file, no matching PR.
- On HashTracks (checked 2026-12-31, browser, Past tab fully expanded): DIM shows 23 past events, oldest 2026-03-09 (#391). PPH4 shows 53, oldest 2025-12-22, so no misrouted DIM runs are stored there. ⚠️ The database was not queried (step 4).

## Live source verification ✅
- **Source:** Google Calendar API, whole calendar, `singleEvents=true`: 933 entries, first 2015-02-11. **147** are DIM entries dated before 2026-03-09 (first 2016-04-04, last 2025-10-20): the issue's 146, give or take how repeats are counted.
- **Adapter run (no DB), seed config, `days: 9999`:** 0 errors, 890 events. Used as a cross-check only; every row was checked against the entry's own text.
- **Reconciliation:** 147 entries = 136 rows + 11 left out (listed below). Every row is a Monday, one row per date, and run numbers only rise.
- **The calendar is not complete, so the numbers have gaps.** 77 rows have a number. For example, #234–#240 (2016), #249–#258 (2016–18) and #295–#298 (2019–20) have no numbered entry, and most of 2017 and 2021–2023 is unnumbered. Nothing was filled in.
- **Sample rows:**
  1. 2016-04-04 — #232 — DIM #232 - Nachaeux Ass — 18:30 — Red Rocks Open Space parking lot — Nachaeux Ass
  2. 2018-06-18 — #263 — DIM H3 #263 — 18:00 — N3 Taphouse — Penny for Your Twat & Schwans Kaise
  3. 2021-08-09 — no number — DIM - Jerry Garcia Birthday trail — 18:00 — Red Leg Brewing Company — Brownie, BLOS and Nacheaux Ass
  4. 2025-10-20 — #390 — Damn It’s Monday! Last One of the Season DIM #390 — 18:00 — Red Rock Canyon Loop parking

| Year | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 |
|---|---|---|---|---|---|---|---|---|---|---|
| Rows | 9 | 9 | 20 | 17 | 12 | 11 | 12 | 12 | 15 | 19 |

| Field | filled / 136 | Notes |
|---|---|---|
| `title` | 122 | calendar title, line breaks joined. Left out on 14 rows where it is only the kennel's name or a stub ("DIM", "DIM Hash", "DIM today", "DIM ??"), so the merge writes its default title |
| `runNumber` | 77 | only where the entry states one |
| `startTime` / `endTime` | 135 / 132 | see Judgment calls |
| `location` + `locationUrl` | 135 | calendar location, or the description's "Start:" / "Where:" when the field is empty |
| `hares` | 118 | from the "Hare(s):" line, the text, or a title of the form "DIM #245 - names" |
| `cost` | 71 | "Free" or "$5", only where the entry says so |
| `sourceUrl` | 136 | the calendar entry's own link |
| `description` / coords | 0 | see Judgment calls |

## What was left out (11 of 147)
| Count | Why |
|---|---|
| 6 | 2017 all-day "<Need Hare>" slots with nothing else (05-15, 06-12, 08-21, 09-04, 09-18, 10-02) |
| 1 | 2016-09-05 "DIM #243 - <need hare>": no hare, venue or text. #244 follows, so a run may have happened; nothing here confirms it |
| 1 | 2019-02-11 #280: the 02-25 entry is "#280...again (because we scrapped the last trail)" |
| 1 | 2019-05-20 #286: cancelled for freezing rain |
| 1 | 2025-06-02 #380: "Postponed until next week" (loaded on 06-09) |
| 1 | 2022-09-19: a blank second entry for the same day |

The winter "DOM" (Drinking on Monday) socials are not included. The issue covers DIM runs only, and #3617 left DOM as it is.

## Judgment calls for the owner
- **Run numbers left empty where the source conflicts or jokes:**
  - "DIM H3 #287" is on both 2019-06-03 and 06-17, and "DIM #382" on both 2025-06-30 and 07-14. The later of each is probably #288 and #383, but the entries don't say so. The titles still show the repeated number.
  - 2024-04-22 says #360 in its text; 2024-05-06 has it in the title and keeps it.
  - "#6969" (2024-04-01), "385.5", "#36X" and "#???" are not stored as numbers.
- **2019-03-11** is #281 in the title and #282 in the text. The title fits the runs on either side.
- **Start times** are the calendar's, except two rows where it is plainly wrong: 2025-06-09 (calendar 10:00, text "around 6:00", stored 18:00) and 2022-09-05 (calendar 18:00, text "1 pm pre lube, 230 On out", left empty). The two all-day runs use the stated 6 pm meet. Smaller differences kept as the calendar has them: 2016-08-22 (18:30, text "6ish"), 2020-01-20 (18:30, text 6 pm), 2020-05-25 (18:15, text 18:00), 2021-06-21 (17:00, text 5:30), 2023-07-03 (14:00, text 2:45).
- **Venues:** 2019-04-22 has no venue, because the calendar field says Cerberus Brewing and the text says Fieldhouse Brewing. 2021-05-24 keeps the field's Chinook Trail Middle School (the text says the elementary school on the same road). 2025-10-20 keeps the field's Red Rock Canyon parking (the text names Fossil Craft Beer).
- **Possible homes:** 8 rows carry the street without the house number: 2019-08-26, 2020-06-08, 2020-08-31, 2021-07-05, 2022-05-16, 2025-03-24, 2025-04-07 and 2025-08-25. The first seven look residential (not confirmed). The last one's address is a house used only as a reference point, as is the one on 2025-08-11, which is stored as Boddington Field.
- **Descriptions are left out.** They are mostly logistics; one has a phone number and one a real name.
- **Uncertain hares dropped:** "Balls Bigger than His Owner (maybe)" (2019-07-01), "possibly Puppy Pimp" (2023-09-18) and an unnamed co-hare (2018-09-24).
- **Joint run:** 2018-03-19 is "a DIM/MOPP event". MOPP is not a HashTracks kennel, so only DIM is tagged.
- **Planned, not proven run.** These are calendar entries; an unmarked cancellation would not show.

## Follow-up (not part of this load)
- **Kennel routing.** `^DIM` misses titles like "Damn It’s Monday! DIM #377", the club's 2025 style; they fall to the default `pph4`. 2026 titles start with "DIM", so nothing is wrong today. If the club goes back to the old style, or anyone runs a wide-window scrape on this source, those runs land on PPH4, and a wide scrape after this load would store 33 of them a second time there. Widening the pattern (for example `\bDIM(?:H3)?\b` plus "Damn It's Monday" with either apostrophe) would prevent it. Not tested.
- **Hares.** The adapter reads "Hare: 6:15pm" as a hare name. Only the 2018–2019 template does this, so current runs are unaffected.

## Reconcile safety
Every row is dated 2025-10-20 or earlier, far outside the source's `scrapeDays: 90` window, so no scheduled scrape can cancel them. No source config change.

## Ready-to-paste loader
⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dim-h3-2016-2025.json";

const EXPECTED_ROWS = 136;

runBackfillScript({
  sourceName: "Colorado Springs H3 Calendar",
  kennelTimezone: "America/Denver",
  label: "Loading frozen DIM 2016-2025 calendar history",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`DIM archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Deep-dive checklist
- [x] source live-verified  [x] history depth (first DIM entry 2016-04-04)  [x] dedup against the live DIM and PPH4 pages
- [x] PII: `scanArchiveForPii` returns 0 hits on the data file  [x] one row per date  [x] reconcile safety noted
- [x] merge sanitizers (`sanitizeTitle`, `sanitizeHares`, `sanitizeLocation`) keep every value; one trailing full stop is trimmed
