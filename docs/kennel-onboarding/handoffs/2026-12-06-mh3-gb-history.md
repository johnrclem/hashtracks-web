# Onboarding Handoff — Manchester H3 (mh3-gb) history backfill, 6 runs — 2026-12-06

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `mh3-gb`. No new kennel, region or seed change, and
> **no new source** (see Decision). `Closes #3013` (put that line in the PR body). #3014 (track the
> page as a source) is answered by the Decision below: comment on it, and close it as not planned
> unless the owner prefers a scraper.
> 1. Branch off a clean `main`: `onboard/mh3-gb-history-20261206`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-06-mh3-gb-history.data.json` to
>    `scripts/data/mh3-gb-history.json` (6 rows, already curated; no parser to commit).
> 3. Add the loader `scripts/backfill-mh3-gb-history.ts`, mirroring `scripts/backfill-zh4-history.ts`
>    (`runBackfillScript`). Bind it to the existing source **"Manchester H3 Harrier Central"**
>    (`config.upcomingOnly: true`, so reconcile never cancels these rows) and use
>    `kennelTimezone: "Europe/London"`. Throw if the JSON is not exactly 6 rows.
> 4. `npx tsc --noEmit && npm run lint && npm test`; dry run `npx tsx scripts/backfill-mh3-gb-history.ts`.
> 5. PR with the dry-run output. Post-merge (separate step): apply with `BACKFILL_APPLY=1`, then
>    spot-check `hashtracks.xyz/kennels/manchester-h3` (Past should read 16, not 10).

## Summary
- Type: **history backfill** (issue #3013; #3014 answered, no source change)
- Adapter: none changed. Effort: ~40-line loader plus a 6-row JSON file.
- Value: the kennel's own Past R*ns page lists 6 runs (2026-05-23 → 2026-07-05) that are not on
  HashTracks, whose earliest stored event is 2026-07-16.

## Dedup result
- Kennel is live (`mh3-gb`, page `/kennels/manchester-h3`, HTTP 200, 2026-12-06). Seeded at
  `prisma/seed-data/kennels.ts:1512`; HC source `"Manchester H3 Harrier Central"` at
  `prisma/seed-data/sources.ts:9453`. Shipped in PR #2654 (hc-batch-6).
- No earlier backfill: no `handoffs/*mh3-gb*`, nothing under `scripts/data/` for mh3-gb, and
  `gh pr list --state all --search mh3-gb` shows only HC-batch, defect-sweep and geo-repair PRs.
- Prod before the backfill (read in the in-app browser, `/kennels/manchester-h3`, 2026-12-06):
  **Past 10** = 2026-07-16 (Try it Thursday, no run number), 07-25 (#289), 07-30 (Thursday "Dey do
  do, don't dey?"), 08-09 (#290), 08-22 (#291), 09-13 (#292), 10-11 (#294), 10-24 (#295), 11-08
  (#296), 11-21 (#297). Upcoming 2: 12-12 "How Old?" (#298), 12-27 #299.

## Live source verification ✅
- `GET https://www.manchesterh3.co.uk/past-rns.html` → HTTP 200 with plain curl (95,649 bytes,
  Weebly / Square Online static page). `robots.txt` lists only a sitemap plus rules for
  `NerdyBot` and `dotbot`; nothing disallows this page for other agents.
- 15 entries, reverse-chronological, plain text, `DATE - TITLE` then `Hare:`/`Hares:`:
  2026-05-23 → 2026-10-11. No times, no venues, no coordinates. Verbatim:

  | Page line | Hare line |
  |---|---|
  | `23rd May 2026 : R*n 286 - It's Groovy Man` | `Hare: Cwoardelia Snatch` |
  | `6th June 2026 : R*n 286.5 - A Sneaky Little One` | `Hares: Sploosh and Back Passage` |
  | `14th June 2026: R*n 287 - The Calm Before The Storm` | `Hares: Buggered in the Woods & Chocolate Starfish` |
  | `3rd July 2026 - Anniversary warmup` | `Hare: Beer Sniffer` |
  | `4th July 2026 - The Great Manchester Tea Party` | `Hares: Beer Sniffer & Fishy Red` |
  | `5th July 2026 - The day after` | `Hare: Beer Sniffer` |
  | `16th July 2026 - Try it Thursday` | `Hare: Beer Sniffer` |

  (The other 8 rows, 25 Jul → 11 Oct, are all already in prod. The page stops at 11 Oct: it does
  not list 24 Oct, 8 Nov or 21 Nov, so it is no longer kept up to date.)
- Weekdays checked: 23 May Sat, 6 Jun Sat, 14 Jun Sun, 3 Jul Fri, 4 Jul Sat, 5 Jul Sun. They fit
  the home page's "2nd Sunday and 4th Saturday" rhythm plus the anniversary weekend.
- HC still has no past rows for this kennel (earlier research: `global-runs` 0 past rows, kennel
  joined HC about July 2026).

## Decision: backfill only, no scraper (answers #3014)
Evidence against adding the page as a source:
- Past-only, 15 lines, hand-edited, and already 8 weeks stale. A scraper would return nothing new
  after this backfill.
- HC (trust 8) now carries correct titles, run numbers, venues and hares for every run from
  16 Jul: the two mismatches #3014 cites (22 Aug title, October date) are fixed in prod today
  (`R*n 291 - Loud and Proud`, 22 Aug; `R*n 294 - 45 Years?`, 11 Oct).
- A second source with title-only rows and no times would fingerprint-collide with HC rows and
  create the duplicate pattern the manual warns about.
If the owner wants hare enrichment anyway, the one real difference found is 2026-08-09: page says
`Dr. Fingers and Carlos`, prod shows `Finger F**ker`. One manual fix, not a feed.

## Fields (6 rows, `data.json`)
| Field | n filled / n | Note |
|---|---|---|
| `date` | 6 / 6 | from the page, weekday-checked |
| `title` | 6 / 6 | verbatim, keeping the `R*n NNN - ` prefix HC rows use |
| `runNumber` | 2 / 6 | only where the page prints one (286, 287) |
| `hares` | 6 / 6 | `&`/`and` joined as `, ` like prod rows |
| `startTime`, `location`, coords, `cost` | 0 / 6 | not on the page; **do not synthesize** |

- **286.5 has no `runNumber`**: it is not an integer, and `286` is already used on 23 May. The
  title keeps the `286.5`.
- **Run #288 is unplaced:** the page gives no number for 3, 4 or 5 July. Prod has
  #289 on 25 Jul, so #288 is probably one of those three, but nothing states which. Left blank.
- No emails or phone numbers appear in the page text. Hare names are the kennel's published
  nicknames, kept verbatim (`Sploosh`, `Back Passage`, `Chocolate Starfish`).

## ⚠️ Claude Code must confirm
- Dry run must show 6 create rows and 0 collisions with the 10 prod rows above. The only
  neighbouring prod row is 2026-07-16.
- `startTime` undefined: confirm merge accepts a missing time for HC-bound rows, and that the
  Saturday/Sunday rows do not inherit a schedule time you would rather leave blank.
- Out of scope but worth a look: `suppressRunNumber: true` on the HC source
  (`sources.ts` around line 9470) was added because HC repeated #289 on every row. Prod now shows
  distinct numbers 294–299, so the quirk looks fixed. Verify before changing anything.

## Deep-dive checklist
- [x] source live-verified (curl 200)  [x] history depth assessed (15 lines, 6 missing)
- [x] dedup vs prod past list  [x] PII scan  [x] no new source, region or seed change
