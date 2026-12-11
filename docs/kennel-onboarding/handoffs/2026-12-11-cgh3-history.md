# Onboarding Handoff — CGH3 (cgh3) history backfill from Wayback captures, 167 runs — 2026-12-11

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `cgh3` (Chiang Mai Grand H3, Chiang Mai, Thailand). No new kennel, region, source or adapter. `Closes #3262`.
> 1. Branch off a clean `main`: `onboard/cgh3-history-20261211`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-11-cgh3-history.data.json` to `scripts/data/cgh3-history.json` (167 rows: 35 confirmed + 132 inferred; see the tiers below).
> 3. Add loader `scripts/backfill-cgh3-history.ts`, mirroring `scripts/backfill-zh4-history.ts` (`runBackfillScript`). Bind to the existing source **"Chiang Mai CGH3 Hareline"** (already `upcomingOnly: true`), `kennelTimezone: "Asia/Bangkok"`. Throw unless exactly 167 rows. Put the tier rules and the held-out list from this file in the loader's header comment.
> 4. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`; dry-run the script. **The dry run must show 0 overlaps with prod.** The issue says prod's oldest CGH3 event is #255 (2026-04-06), but this run did not query prod directly.
> 5. Open a PR with the dry-run output. Post-merge: apply with `BACKFILL_APPLY=1`, then spot-check `hashtracks.xyz/kennels/cgh3`. Past should gain 167, and the oldest should be #2 (2020-11-02).
> 6. **Conservative option**, if the owner prefers it: load only the 35 tier-A rows (filter `hares` present, or `runNumber` in the tier-A list below). Say in the PR which option you shipped.

## Summary
- Type: history backfill (issue #3262, `historical-events-gap`). Effort: a ~40-line loader plus a 167-row frozen JSON. No adapter change.
- Value: prod starts at #255 (April 2026). The kennel has run (mostly weekly on Mondays) since November 2020. The live hareline only shows upcoming runs, so its history survives only in the Internet Archive.

## Dedup result
- Kennel is live: `cgh3`, `/kennels/cgh3`, `kennels.ts:5745`. Source "Chiang Mai CGH3 Hareline" is at `sources.ts:7360` (`HTML_SCRAPER`, `harelineKey: "cgh3"`, `upcomingOnly: true`).
- No earlier delivery: no `handoffs/*-cgh3-history*.md`, no `scripts/data/*cgh3*`, no `scripts/*cgh3*`. `gh pr list --state all --search "cgh3 backfill"` returns only unrelated fixes (#824, #1084, #1306, #3373).
- Prod overlap: the kennel page payload (curl, 2026-12-11) carries #256 onward. The issue states the oldest is #255 (2026-04-06). Every row below is under #255. ⚠️ Not checked against the DB, so the dry run must confirm.

## Live source verification ⚠️ (archive verified; live page unreachable from this runner)
- **Live page** `http://www.chiangmaihhh.com/cgh3-hareline/` (HTTP-only). DNS resolves (`173.230.150.93`), but curl timed out at 30 s and again at 60 s from this runner. That means unreachable from here, **not** dead: prod scrapes it daily (#256–#286 present). Not needed for this backfill.
- **Archive:** Wayback CDX (`cdx?url=chiangmaihhh.com/cgh3-hareline/&output=json&collapse=digest`) lists **16 captures**, all status 200: 20201127, 20210307, 20211028, 20220523, 20220925, 20230129, 20230607, 20231130, 20240421, 20240805, 20241107, 20250123, 20250425, 20250907, 20260121, 20260609. Raw bytes were fetched with `https://web.archive.org/web/<ts>id_/http://www.chiangmaihhh.com/cgh3-hareline/` (253–298 KB each).
- **Page shape** (same in all 16): `.entry-content` holds `Month YYYY` header lines, then one line per run, for example `Monday 2nd November – CGH3 – Run #2 – Cartoon`, `Monday 5th Sept – CGH3 – Run# 70 – Kwazimoto`, `Monday 1 June – CGH3 Run #259 – Emma Royde`. The list ends at `Cumming Soon`. A calendar widget follows, with `Mon 26/1/2026: Monday 26 January - CGH3 Run #247 - Emma Royde` rows. All 29 CGH3 widget rows match the top-list date exactly, which confirms the year inference from the month headers. The widget adds no new runs.
- **Each capture starts at the current month.** Rows dated on or before the capture date are observed. Later rows are a forward plan, mostly `HARE NEEDED`, and plans do slip. The March 2021 capture put #30 on 2021-05-17; the October 2021 capture re-planned it for 2021-11-01 (COVID pause). The May 2022 capture put #70 on 2022-08-22, but it ran on 2022-09-05.
- **Counts:** 289 run rows parsed. 206 distinct run numbers below #255 (#2–#254). Never captured: #1, #14–18, #38–39, #41–53, #79 (number skipped: #78 31 Oct 2022 → #80 7 Nov 2022), #140–152, #222–225, #235–243.
- **Excluded unnumbered rows:** `Sunday 12 January 2025 – CGH3 BALL BREAKER – Hares Frozen Dick, Graven Image & Strangely Anel` (20250123) and `Monday 14 April – CGH3 – join the Songkran Run` (20250425, no own run). Both are verbatim.
- Run numbers and hares above and below are verbatim from the captures; nothing is invented. There are no titles except #90 `BALL BREAKER` (a Sunday).
- **Fields:** date, run number, hares. No location, start time, cost, coords or end time. `startTime` is set to `"17:00"`, which matches the adapter's `defaultTime` for `cgh3`, so loaded rows look like live-scraped ones.

| Field | n filled / 167 | Plan |
|---|---|---|
| `title` | 1 / 167 | undefined (merge synthesizes "Chiang Mai Grand H3 Trail #N"); #90 "Ball Breaker" |
| `runNumber` | 167 / 167 | verbatim |
| `startTime` | 167 / 167 | adapter default `17:00` |
| `hares` | 35 / 167 | confirmed rows only (see tiers) |
| `location` / `locationUrl` / coords / `cost` / `endTime` / `description` | 0 / 167 | not in source |

## Tiering (how dates were decided)
- **A, confirmed (35):** the row's date is on or before its capture date. When several captures carry a run, the latest one wins. #57 (2022-05-23) and #171 (2024-08-05) were captured on the run day, before the run, so they were listed, not seen run. #40 is held out (see C).
- **B, inferred (132):** a plan row (latest capture wins) whose capture lands on the **next confirmed anchor**. Either that capture lists the anchor on its confirmed date, or the capture's last planned run, carried on weekly, reaches the anchor's confirmed date. Every A+B date is a Monday except #90 (Sunday Ball Breaker), and run numbers rise strictly with dates. Anchor spans are exactly 7 days per run, except #89→#90→#91 (Sunday) and #206→#207 (14 days; Songkran week had no run). Hares on B rows were plans and are **not loaded**: they are listed as "planned" only.
- **C, held out (39), not loaded:** #20–#29 (March 2021 plan; the kennel paused, and the October 2021 capture re-plans #30 for 1 Nov 2021, not May). #30–#37 and #40: the October 2021 capture lists `Monday 4th October – CGH3 – Run #40` *before* #30–#37 (1 Nov–20 Dec 2021). Either the number or the date is a typo, and #38/#39 were never captured. #58–#69: the May 2022 plan runs two weeks behind the confirmed #70 (5 Sept 2022). #247–#254: the January 2026 plan puts #255 on 23 Mar 2026, but prod has #255 on 6 Apr 2026, so two Mondays were skipped and the captures don't show which. The 20260121 capture lists `#258` twice (12 and 13 April), another plan typo.
- Validation: run numbers are monotonic. The PII scan (emails, phone patterns) finds 0 in the JSON. Hares are hash names only. Two hare strings were cleaned of labels: #5 `Hare Pig Shit, Co hare Titty Smoker` → `Pig Shit, Titty Smoker`, and #226 `Hare Emma Royde` → `Emma Royde`.

## Historical backfill
- Available: 206 numbered runs under #255 across 16 captures. Plan: load 167 (A+B), #2 2020-11-02 → #246 2026-01-19 (B rows end at #234, 2025-10-27). The JSON is sorted by run.
- Pattern: frozen JSON plus a dumb loader (H7/zh4 precedent). The throwaway parser is not committed.

### Rows loaded (A + B)
| Run | Date | Tier | Capture | Hares (confirmed) | Hares planned at capture (not loaded) | Note |
|---|---|---|---|---|---|---|
| 2 | 2020-11-02 | A | 20201127022753 | Cartoon |  |  |
| 3 | 2020-11-09 | A | 20201127022753 | HRA |  |  |
| 4 | 2020-11-16 | A | 20201127022753 | Pussy Whisperer & Adorable Blue Balls |  |  |
| 5 | 2020-11-23 | A | 20201127022753 | Pig Shit, Titty Smoker |  |  |
| 6 | 2020-11-30 | B | 20201127022753 |  | Emma Royde | weekly run-on from plan #13 lands on confirmed #19 |
| 7 | 2020-12-07 | B | 20201127022753 |  | Frozen Dick | weekly run-on from plan #13 lands on confirmed #19 |
| 8 | 2020-12-14 | B | 20201127022753 |  | Hare Titty Smoker, Co hare Pig Shit | weekly run-on from plan #13 lands on confirmed #19 |
| 9 | 2020-12-21 | B | 20201127022753 |  | Bendover | weekly run-on from plan #13 lands on confirmed #19 |
| 10 | 2020-12-28 | B | 20201127022753 |  | Shrek | weekly run-on from plan #13 lands on confirmed #19 |
| 11 | 2021-01-04 | B | 20201127022753 |  | Sheep Shagger | weekly run-on from plan #13 lands on confirmed #19 |
| 12 | 2021-01-11 | B | 20201127022753 |  | Mary Poppins | weekly run-on from plan #13 lands on confirmed #19 |
| 13 | 2021-01-18 | B | 20201127022753 |  | Byte My Yahoo | weekly run-on from plan #13 lands on confirmed #19 |
| 19 | 2021-03-01 | A | 20210307142736 | Pussy Whisperer |  |  |
| 54 | 2022-05-02 | A | 20220523045935 | Bend Over |  |  |
| 55 | 2022-05-09 | A | 20220523045935 | Emma Royde |  |  |
| 56 | 2022-05-16 | A | 20220523045935 | Pig Shit |  |  |
| 57 | 2022-05-23 | A | 20220523045935 | Sheep Shagger |  | listed on run day, captured before the run |
| 70 | 2022-09-05 | A | 20220925110214 | Kwazimoto |  |  |
| 71 | 2022-09-12 | A | 20220925110214 | Pigshit |  |  |
| 72 | 2022-09-19 | A | 20220925110214 | Titty Smoker |  |  |
| 73 | 2022-09-26 | B | 20220925110214 |  | Mary Poppins | plan lists next anchor on its confirmed date |
| 74 | 2022-10-03 | B | 20220925110214 |  | Emma Royde | plan lists next anchor on its confirmed date |
| 75 | 2022-10-10 | B | 20220925110214 |  | HRA | plan lists next anchor on its confirmed date |
| 76 | 2022-10-17 | B | 20220925110214 |  | Bareback Mountain | plan lists next anchor on its confirmed date |
| 77 | 2022-10-24 | B | 20220925110214 |  | Pigshit | plan lists next anchor on its confirmed date |
| 78 | 2022-10-31 | B | 20220925110214 |  | ABB | plan lists next anchor on its confirmed date |
| 80 | 2022-11-07 | B | 20220925110214 |  | Kwazimoto | plan lists next anchor on its confirmed date |
| 81 | 2022-11-14 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 82 | 2022-11-21 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 83 | 2022-11-28 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 84 | 2022-12-05 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 85 | 2022-12-12 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 86 | 2022-12-19 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 87 | 2022-12-26 | B | 20220925110214 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 88 | 2023-01-02 | A | 20230129152922 | Cartoon |  |  |
| 89 | 2023-01-09 | A | 20230129152922 | HRA |  |  |
| 90 | 2023-01-15 | A | 20230129152922 | Frozen Dick, Strangely Anal & Graven Image (title "Ball Breaker", a Sunday) |  |  |
| 91 | 2023-01-23 | A | 20230129152922 | Bendover |  |  |
| 92 | 2023-01-30 | B | 20230129152922 |  | Cartoon | plan lists next anchor on its confirmed date |
| 93 | 2023-02-06 | B | 20230129152922 |  | Bendover | plan lists next anchor on its confirmed date |
| 94 | 2023-02-13 | B | 20230129152922 |  | Pig Shit | plan lists next anchor on its confirmed date |
| 95 | 2023-02-20 | B | 20230129152922 |  | Mary Poppins | plan lists next anchor on its confirmed date |
| 96 | 2023-02-27 | B | 20230129152922 |  | Pussy Whisperer | plan lists next anchor on its confirmed date |
| 97 | 2023-03-06 | B | 20230129152922 |  | Kwazi | plan lists next anchor on its confirmed date |
| 98 | 2023-03-13 | B | 20230129152922 |  | Strangely Anal | plan lists next anchor on its confirmed date |
| 99 | 2023-03-20 | B | 20230129152922 |  | ABB | plan lists next anchor on its confirmed date |
| 100 | 2023-03-27 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 101 | 2023-04-03 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 102 | 2023-04-10 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 103 | 2023-04-17 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 104 | 2023-04-24 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 105 | 2023-05-01 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 106 | 2023-05-08 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 107 | 2023-05-15 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 108 | 2023-05-22 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 109 | 2023-05-29 | B | 20230129152922 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 110 | 2023-06-05 | A | 20230607220705 | Mary Poppins |  |  |
| 111 | 2023-06-12 | B | 20230607220705 |  | Frozen Dick & Alice | weekly run-on from plan #131 lands on confirmed #132 |
| 112 | 2023-06-19 | B | 20230607220705 |  | Alice | weekly run-on from plan #131 lands on confirmed #132 |
| 113 | 2023-06-26 | B | 20230607220705 |  | Tittie Smoker | weekly run-on from plan #131 lands on confirmed #132 |
| 114 | 2023-07-03 | B | 20230607220705 |  | Alice Birthday Run | weekly run-on from plan #131 lands on confirmed #132 |
| 115 | 2023-07-10 | B | 20230607220705 |  | Pig Shit | weekly run-on from plan #131 lands on confirmed #132 |
| 116 | 2023-07-17 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 117 | 2023-07-24 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 118 | 2023-07-31 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 119 | 2023-08-07 | B | 20230607220705 |  | Pussy Whisperer | weekly run-on from plan #131 lands on confirmed #132 |
| 120 | 2023-08-14 | B | 20230607220705 |  | Kwazi | weekly run-on from plan #131 lands on confirmed #132 |
| 121 | 2023-08-21 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 122 | 2023-08-28 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 123 | 2023-09-04 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 124 | 2023-09-11 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 125 | 2023-09-18 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 126 | 2023-09-25 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 127 | 2023-10-02 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 128 | 2023-10-09 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 129 | 2023-10-16 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 130 | 2023-10-23 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 131 | 2023-10-30 | B | 20230607220705 |  | HARE NEEDED | weekly run-on from plan #131 lands on confirmed #132 |
| 132 | 2023-11-06 | A | 20231130202830 | Jenny Fuck It |  |  |
| 133 | 2023-11-13 | A | 20231130202830 | Pussy Whisperer & Adorable Blue Balls (ABB) |  |  |
| 134 | 2023-11-20 | A | 20231130202830 | Devils Reject |  |  |
| 135 | 2023-11-27 | A | 20231130202830 | BendOver |  |  |
| 136 | 2023-12-04 | B | 20231130202830 |  | Emma Royde | weekly run-on from plan #139 lands on confirmed #153 |
| 137 | 2023-12-11 | B | 20231130202830 |  | Strangely Anel | weekly run-on from plan #139 lands on confirmed #153 |
| 138 | 2023-12-18 | B | 20231130202830 |  | Alice | weekly run-on from plan #139 lands on confirmed #153 |
| 139 | 2023-12-25 | B | 20231130202830 |  | HARE NEEDED | weekly run-on from plan #139 lands on confirmed #153 |
| 153 | 2024-04-01 | A | 20240421203527 | ABB |  |  |
| 154 | 2024-04-08 | A | 20240421203527 | Cartoon |  |  |
| 155 | 2024-04-15 | A | 20240421203527 | Cartoon |  |  |
| 156 | 2024-04-22 | B | 20240421203527 |  | Emma Royde | plan lists next anchor on its confirmed date |
| 157 | 2024-04-29 | B | 20240421203527 |  | Mary Poppins | plan lists next anchor on its confirmed date |
| 158 | 2024-05-06 | B | 20240421203527 |  | Marjory | plan lists next anchor on its confirmed date |
| 159 | 2024-05-13 | B | 20240421203527 |  | Pussy Whisperer | plan lists next anchor on its confirmed date |
| 160 | 2024-05-20 | B | 20240421203527 |  | Alice | plan lists next anchor on its confirmed date |
| 161 | 2024-05-27 | B | 20240421203527 |  | Alice | plan lists next anchor on its confirmed date |
| 162 | 2024-06-03 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 163 | 2024-06-10 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 164 | 2024-06-17 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 165 | 2024-06-24 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 166 | 2024-07-01 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 167 | 2024-07-08 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 168 | 2024-07-15 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 169 | 2024-07-22 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 170 | 2024-07-29 | B | 20240421203527 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 171 | 2024-08-05 | A | 20240805025221 | Mary Poppins |  | listed on run day, captured before the run |
| 172 | 2024-08-12 | B | 20240805025221 |  | Jenny Fuckit | plan lists next anchor on its confirmed date |
| 173 | 2024-08-19 | B | 20240805025221 |  | Devils Reject | plan lists next anchor on its confirmed date |
| 174 | 2024-08-26 | B | 20240805025221 |  | HRA | plan lists next anchor on its confirmed date |
| 175 | 2024-09-02 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 176 | 2024-09-09 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 177 | 2024-09-16 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 178 | 2024-09-23 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 179 | 2024-09-30 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 180 | 2024-10-07 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 181 | 2024-10-14 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 182 | 2024-10-21 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 183 | 2024-10-28 | B | 20240805025221 |  | HARE NEEDED | plan lists next anchor on its confirmed date |
| 184 | 2024-11-04 | A | 20241107125711 | Alice |  |  |
| 185 | 2024-11-11 | B | 20241107125711 |  | Cartoon | weekly run-on from plan #192 lands on confirmed #193 |
| 186 | 2024-11-18 | B | 20241107125711 |  | Alice | weekly run-on from plan #192 lands on confirmed #193 |
| 187 | 2024-11-25 | B | 20241107125711 |  | Robbin Banks | weekly run-on from plan #192 lands on confirmed #193 |
| 188 | 2024-12-02 | B | 20241107125711 |  | Devil\’s Reject | weekly run-on from plan #192 lands on confirmed #193 |
| 189 | 2024-12-09 | B | 20241107125711 |  | Alice | weekly run-on from plan #192 lands on confirmed #193 |
| 190 | 2024-12-16 | B | 20241107125711 |  | HARE NEEDED | weekly run-on from plan #192 lands on confirmed #193 |
| 191 | 2024-12-23 | B | 20241107125711 |  | HARE NEEDED | weekly run-on from plan #192 lands on confirmed #193 |
| 192 | 2024-12-30 | B | 20241107125711 |  | HARE NEEDED | weekly run-on from plan #192 lands on confirmed #193 |
| 193 | 2025-01-06 | A | 20250123165033 | Alice & Powder Puff |  |  |
| 194 | 2025-01-13 | A | 20250123165033 | Alice & Powder Puff |  |  |
| 195 | 2025-01-20 | A | 20250123165033 | Titty Smoker |  |  |
| 196 | 2025-01-27 | B | 20250123165033 |  | Pussy Whisperer & Adorable Blue Balls (ABB) | weekly run-on from plan #205 lands on confirmed #206 |
| 197 | 2025-02-03 | B | 20250123165033 |  | Robin Banks | weekly run-on from plan #205 lands on confirmed #206 |
| 198 | 2025-02-10 | B | 20250123165033 |  | HRA | weekly run-on from plan #205 lands on confirmed #206 |
| 199 | 2025-02-17 | B | 20250123165033 |  | Bendover | weekly run-on from plan #205 lands on confirmed #206 |
| 200 | 2025-02-24 | B | 20250123165033 |  | EmmaRoyd | weekly run-on from plan #205 lands on confirmed #206 |
| 201 | 2025-03-03 | B | 20250123165033 |  | Pig Shit | weekly run-on from plan #205 lands on confirmed #206 |
| 202 | 2025-03-10 | B | 20250123165033 |  | HARE NEEDED | weekly run-on from plan #205 lands on confirmed #206 |
| 203 | 2025-03-17 | B | 20250123165033 |  | HARE NEEDED | weekly run-on from plan #205 lands on confirmed #206 |
| 204 | 2025-03-24 | B | 20250123165033 |  | HARE NEEDED | weekly run-on from plan #205 lands on confirmed #206 |
| 205 | 2025-03-31 | B | 20250123165033 |  | HARE NEEDED | weekly run-on from plan #205 lands on confirmed #206 |
| 206 | 2025-04-07 | A | 20250425022520 | Emma Royde |  |  |
| 207 | 2025-04-21 | A | 20250425022520 | Adorable Blue Balls (ABB) & Pussy Whisperer |  |  |
| 208 | 2025-04-28 | B | 20250425022520 |  | Cartoon | weekly run-on from plan #221 lands on confirmed #226 |
| 209 | 2025-05-05 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 210 | 2025-05-12 | B | 20250425022520 |  | Mary Poppins | weekly run-on from plan #221 lands on confirmed #226 |
| 211 | 2025-05-19 | B | 20250425022520 |  | Pussy Whisperer & Adorable Blue Balls (ABB) | weekly run-on from plan #221 lands on confirmed #226 |
| 212 | 2025-05-26 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 213 | 2025-06-02 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 214 | 2025-06-09 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 215 | 2025-06-16 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 216 | 2025-06-23 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 217 | 2025-06-30 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 218 | 2025-07-07 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 219 | 2025-07-14 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 220 | 2025-07-21 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 221 | 2025-07-28 | B | 20250425022520 |  | HARE NEEDED | weekly run-on from plan #221 lands on confirmed #226 |
| 226 | 2025-09-01 | A | 20250907234249 | Emma Royde |  |  |
| 227 | 2025-09-08 | B | 20250907234249 |  | Pigshit & Big Ugly Fuck (BUF) | weekly run-on from plan #234 lands on confirmed #244 |
| 228 | 2025-09-15 | B | 20250907234249 |  | Titty Smoker | weekly run-on from plan #234 lands on confirmed #244 |
| 229 | 2025-09-22 | B | 20250907234249 |  | Mary Poppins | weekly run-on from plan #234 lands on confirmed #244 |
| 230 | 2025-09-29 | B | 20250907234249 |  | Hare Needed | weekly run-on from plan #234 lands on confirmed #244 |
| 231 | 2025-10-06 | B | 20250907234249 |  | Kwazimoto | weekly run-on from plan #234 lands on confirmed #244 |
| 232 | 2025-10-13 | B | 20250907234249 |  | HRA | weekly run-on from plan #234 lands on confirmed #244 |
| 233 | 2025-10-20 | B | 20250907234249 |  | Hare Needed | weekly run-on from plan #234 lands on confirmed #244 |
| 234 | 2025-10-27 | B | 20250907234249 |  | ABB | weekly run-on from plan #234 lands on confirmed #244 |
| 244 | 2026-01-05 | A | 20260121002544 | ABB |  |  |
| 245 | 2026-01-12 | A | 20260121002544 | Mary Poppins |  |  |
| 246 | 2026-01-19 | A | 20260121002544 | Strangely |  |  |

### Rows held out (C) — not in the JSON
| Run | Plan date | Capture | Why held | Raw line |
|---|---|---|---|---|
| 20 | 2021-03-08 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 8th March – CGH3 – Run #20 – BendOver |
| 21 | 2021-03-15 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 15th March – CGH3 – Run #21 – Shrek |
| 22 | 2021-03-22 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 22nd March – CGH3 – Run #22 – Hare: Scum, Co-hare Cartoon |
| 23 | 2021-03-29 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 29th March – CGH3 – Run #23 – HARE NEEDED |
| 24 | 2021-04-05 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 5th April – CGH3 – Run #24 – HARE NEEDED |
| 25 | 2021-04-12 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 12th April – CGH3 – Run #25 – Soft Balls |
| 26 | 2021-04-19 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 19th April – CGH3 – Run #26 – HARE NEEDED |
| 27 | 2021-04-26 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 26th April – CGH3 – Run #27 – HARE NEEDED |
| 28 | 2021-05-03 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 3rd May – CGH3 – Run #28 – HARE NEEDED |
| 29 | 2021-05-10 | 20210307142736 | plan in 20210307 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 10th May – CGH3 – Run #29 – HARE NEEDED |
| 30 | 2021-11-01 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 1st November – CGH3 – Run #30 — ABB |
| 31 | 2021-11-08 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 8th November – CGH3 – Run #31 – Emma Royde |
| 32 | 2021-11-15 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 15th November – CGH3 – Run #32 – Tittie Smoker |
| 33 | 2021-11-22 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 22nd November – CGH3 – Run #33 – Byte My Yahoo |
| 34 | 2021-11-29 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 29th November – CGH3 – Run #34 |
| 35 | 2021-12-06 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 6th December – CGH3 – Run #35 |
| 36 | 2021-12-13 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 13th December – CGH3 – Run #36 |
| 37 | 2021-12-20 | 20211028075005 | plan in 20211028 puts #54 on (weekly run-on misses), confirmed 2022-05-02 | Monday 20th December – CGH3 – Run #37 |
| 40 | 2021-10-04 | 20211028075005 | same capture lists #30-#37 after it (1 Nov-20 Dec 2021): number or date typo | Monday 4th October – CGH3 – Run #40 |
| 58 | 2022-05-30 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 30th May – CGH3 – Run # 58 – HARE NEEDED |
| 59 | 2022-06-06 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 6th June – CGH3 – Run # 59 – ABB |
| 60 | 2022-06-13 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 13th June – CGH3 – Run # 60 – HARE NEEDED |
| 61 | 2022-06-20 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 20th June – CGH3 – Run # 61 – BBMountain |
| 62 | 2022-06-27 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 27th June – CGH3 – Run # 62 – Pussy Whisperer |
| 63 | 2022-07-04 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 4th July – CGH3 – Run # 63 – Suckit  ? |
| 64 | 2022-07-11 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 11th July – CGH3 – Run # 64 – Pig Shit |
| 65 | 2022-07-18 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 18th July – CGH3 – Run # 65 – JackOff |
| 66 | 2022-07-25 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 25th July – CGH3 – Run # 66 – HARE NEEDED |
| 67 | 2022-08-01 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 1st August – CGH3 – Run # 67 – HARE NEEDED |
| 68 | 2022-08-08 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 8th August – CGH3 – Run # 68 – HARE NEEDED |
| 69 | 2022-08-15 | 20220523045935 | plan in 20220523 puts #70 on 2022-08-22, confirmed 2022-09-05 | Monday 15th August – CGH3 – Run # 69 – HARE NEEDED |
| 247 | 2026-01-26 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 26 January – CGH3 Run #247 – Emma Royde |
| 248 | 2026-02-02 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 2 February – CGH3 Run #248 – Sloppy Rod and Angry Inch |
| 249 | 2026-02-09 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 9 February – CGH3 Run #249 – HARE NEEDED |
| 250 | 2026-02-16 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 16 February – CGH3 Run #250 – HARE NEEDED |
| 251 | 2026-02-23 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 23 February – CGH3 Run #251 – HARE NEEDED |
| 252 | 2026-03-02 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 2 March – CGH3 Run #252 – HRA |
| 253 | 2026-03-09 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 9 March – CGH3 Run #253 – HARE NEEDED |
| 254 | 2026-03-16 | 20260121002544 | plan in 20260121 puts #255 on 2026-03-23, confirmed 2026-04-06 | Monday 16 March – CGH3 Run #254 – HARE NEEDED |

## Ready-to-paste seed
None. The kennel, source and region already exist. The rows are in `2026-12-11-cgh3-history.data.json`.

## Notes for Claude Code
- ⚠️ Verify the loader's row type against `scripts/backfill-zh4-history.ts` / `scripts/lib/backfill-runner`, and check that `runNumber` plus `kennelTags: ["cgh3"]` fingerprint the same way the live adapter's rows do (`chiangmai-hhh.ts` leaves `title` undefined, and so does this JSON except #90).
- `sourceUrl` on each row is the Wayback capture it came from, not the live page. Keep it: it is the provenance.
- Sibling harelines on the same site (`ch3-cm`, `ch4-cm`, `csh3`, `cbh3-cm`) show the same current-month-only behaviour and probably have the same Wayback-recoverable gap. They are out of scope here; logged as a follow-up.
- Platform note added: "Wayback Machine as a history source for rolling harelines" in `source-platform-notes.md`.

## Deep-dive checklist
- [x] source verified (16 Wayback captures fetched raw)  [x] history depth assessed (206 runs, 2020-11 → 2026-03)  [x] tiering and holdouts documented
- [x] PII scan  [x] kennelCode unchanged (`cgh3`)  [x] prod floor cited (dry run must confirm)  [n/a] logo, socials, schedule, hashCash (kennel already live; not part of this gap)

