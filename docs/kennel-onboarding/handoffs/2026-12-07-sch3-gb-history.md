# Onboarding Handoff — Steel City H3 (sch3-gb) history backfill, 6 runs — 2026-12-07

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `sch3-gb`. No new kennel, region, source or adapter. `Closes #3072`.
> 1. Branch off a clean `main`: `onboard/sch3-gb-history-20261207`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-07-sch3-gb-history.data.json` to `scripts/data/sch3-gb-history.json` (6 rows, curated).
> 3. Add loader `scripts/backfill-sch3-gb-history.ts`, mirroring `scripts/backfill-mh3-gb-history.ts` / `backfill-zh4-history.ts` (`runBackfillScript`). Bind to existing source **"Steel City H3 Harrier Central"** (already `upcomingOnly: true`), `kennelTimezone: "Europe/London"`. Throw unless exactly 6 rows. Dates at UTC noon; `startTime` "HH:MM" only for #1/#2.
> 4. `npx tsc --noEmit && npm run lint && npm test`; dry run the script.
> 5. PR with dry-run output. Post-merge: apply with `BACKFILL_APPLY=1`; spot-check `hashtracks.xyz/kennels/steel-city-h3` (Past should gain 6).

## Summary
- Type: history backfill (issue #3072). Effort: ~40-line loader + 6-row JSON.
- Value: HC history starts at ~#22; the kennel's own Google Site lists runs #1–#6.

## Dedup result
- Kennel live (`sch3-gb`, `/kennels/steel-city-h3`, kennels.ts:1487; source sources.ts:9430). No earlier handoff/script for sch3-gb.
- Prod (read 2026-12-07): runs #24, #26 past, #27 upcoming 2026-12-19; issue states oldest stored is ~#22. None of #1–#6 present.

## Live source verification ✅
Read in the in-app browser (Google Sites is JS-rendered; `document.body.innerText`):
- `/events`: "26 April 2025 Steel City H3 Run #3", "24 May 2025 … Run #4", "28 June 2025 … Run #5", "4-6 July 2025 Manchester H3 Hash Weekend" (not a SCH3 run, excluded), "26 July 2025 … Run #6".
- `/home`: "12th April 2025 INAUGURAL HASH (Run #1) Meet 12:00 pm at the Sheffield Tap"; "13th April 2025 HANGOVER HASH (Run #2) Meet 11:00 am … outside Sheffield City Hall, Barker's Pool, Sheffield S1 2JA". Also "Day 1 11th April 2025" red-dress pub crawl: not numbered, excluded.
- Weekday check: 2025-04-12 Sat, 04-13 Sun, 04-26/05-24/06-28/07-26 are 4th Saturdays (matches "4th SATURDAY OF THE MONTH").
- No hares, venues (except #1/#2) or times for #3–#6. Run numbers and titles are verbatim; no invention.
- Gap: #7–#21 (Aug 2025 → ~Jun 2026) are not on the site (events page stops at #6). Only source named is the Facebook page "Steel City H3" (no URL verifiable, static). Not recoverable here; leave.
- Hash cash £3/run is already on the kennel record.

## Ready-to-paste seed
None. Rows in `2026-12-07-sch3-gb-history.data.json`. Title format matches HC's "Steel City H3 Run #N".

## Notes for Claude Code
- ⚠️ Verify the loader helper's row type against `scripts/backfill-mh3-gb-history.ts`; keep `title` verbatim.
- Row #1/#2 `location` is plain text, no coords.
