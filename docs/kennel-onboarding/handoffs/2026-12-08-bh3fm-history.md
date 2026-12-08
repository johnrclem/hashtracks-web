# Onboarding Handoff — Berlin Full Moon H3 (bh3fm) history backfill, 48 runs — 2026-12-08

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `bh3fm`. No new kennel, region, source or adapter. `Closes #3170`.
> 1. Branch off a clean `main`: `onboard/bh3fm-history-20261208`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-08-bh3fm-history.data.json` to `scripts/data/bh3fm-history.json` (48 rows, curated, runs #94–#143).
> 3. Add loader `scripts/backfill-bh3fm-history.ts`, mirroring an existing `scripts/backfill-*-history.ts` (e.g. `backfill-zh4-history.ts`, `runBackfillScript`). Bind to the existing source **"Berlin H3 Run API"** (`https://www.berlin-h3.eu/api/v1/runs/all`), `kennelCodes` `bh3fm`, timezone `Europe/Berlin`. Map the JSON fields onto the loader's row type (see ⚠️ below). Dates are local wall-clock; store as UTC noon per convention.
> 4. `npx tsc --noEmit && npm run lint && npm test`; dry-run the script and paste the output in the PR.
> 5. PR. Post-merge: apply with `BACKFILL_APPLY=1`; spot-check `hashtracks.xyz/kennels/berlin-full-moon` (Past should gain 48; oldest #94, 2021-11-19).

## Summary
- Type: history backfill of a live kennel (audit issue #3170). Effort: ~40-line loader + 48-row JSON. No adapter change, no seed change.
- Value: HashTracks Past starts at #145–#146. The source holds 48 earlier loadable runs.

## Dedup result
- Kennel live: `bh3fm` (kennels.ts:1567), page `/kennels/berlin-full-moon`. Source live: "Berlin H3 Run API" (sources.ts:~993), `kennelCodes ["berlinh3","bh3fm"]`, `scrapeDays: 365`, `config: {}`.
- No earlier history handoff or script for bh3fm (`ls handoffs/*bh3fm*`, `ls scripts/data | grep -i bh3`, `gh pr list --search "bh3fm backfill"`: nothing).
- Prod page read 2026-12-08 (curl, 119 KB): run numbers present are #146–#157 only. None of #94–#143 present. ⚠️ #145 (2026-01-03) was not seen in the page text although the API has it, and the page shows #149, which the API does not have. Prod overlap not checked beyond that; the loader's dry run must report existing rows.

## Live source verification ✅
- Source: `curl https://www.berlin-h3.eu/api/v1/runs/all` → HTTP 200, `content-type: application/json`, 684 KB, a JSON array of 343 rows (282 "Berlin H3", 61 "Berlin Full Moon H3"). No pagination: one call returns the whole archive since the 2021 relaunch.
- Berlin Full Moon rows: 61 total, #94 (2021-11-19) → #157 (2026-12-24). 1 `deleted: true` (#96, 2022-01-19) and 0 `event_hidden`. Rows #145–#157 are already on prod. That leaves **48 loadable past rows, #94–#143**, 2021-11-19 → 2025-11-05.
- Missing run numbers in the source: #96 (deleted), #97, #144, #149. Not recoverable from this source. #97 would fall in Feb 2022 (gap of 87 days between #95 and #98). #144 would be Dec 2025.
- Sample (verbatim from the API, see data file for all 48):
  1. #94 — 2021-11-19 19:00 — "BH3 Full Moon Run #94" — hares "Short, Fat and Black" — U Deutsche Oper — 52.5119862, 13.309667
  2. #100 — 2022-05-20 18:45 — "Berlin Full Moon H3 Run #100" — "Vagina Destroyer and Rin…" — S+U Jannowitzbrücke
  3. #118 — 2023-10-31 18:45 — "Berlin Full Moon H3 Run #118 - Hal…" (Halloween special) — Symphomaniac — S Berlin-Bellevue
  4. #126 — 2024-06-24 — title carries a suffix "- Laz…" — Ringpiece — U Hermannplatz — 18:45–22:00
  5. #143 — 2025-11-05 18:45–22:45 — "Berlin Full Moon H3 Run #143" — Hot Climax — S Nordbahnhof
- Title drift (keep verbatim; do not normalize): "BH3 Full Moon Run #N" (#94, #96–#99), "Berlin H3 Full Moon Run #95", "Berlin Full Moon H3 Run #N" (#100–#143), with `- <theme>` suffixes on #118, #119, #126. Prod's newer rows use "Full Moon Run #N".
- Source date typo: #98's description says "Friday, 18 March 2021" but `start_date` is 2022-03-18 (a Friday). Use `start_date`. The description is kept verbatim, so it still carries the typo.
- Coord sanity: 48 of 48 rows carry lat/lng, all in Berlin (lat 52.47–52.57, lng 13.28–13.46). No default or repeated pin; U Turmstraße and U Weberwiese reuse the same station coords legitimately. `dropCachedCoords` is not needed.
- End times: 23 of 48 have a same-day `end_date` (#121–#143); earlier rows have none. No multi-day rows.
- Pagination / depth: single call returns all 343 rows. Oldest Full Moon row is #94, 2021-11-19 (the relaunch; earlier runs are not in this source).
- Source-count parity: N/A for the loader (frozen data). The adapter itself still returns every row, window-limited to 365 days.

**Field-fill table (48 loadable rows):**

| Field | n filled / n sampled | Plan if low |
|---|---|---|
| `title` | 48 / 48 | verbatim `event_name` |
| `startTime` | 48 / 48 | `HH:MM` from `start_date` local time |
| `endTime` | 23 / 48 | accept absence |
| `location` | 48 / 48 | `location_name` (stations) |
| `locationStreet` | 48 / 48 | `geo_location_name` |
| `locationUrl` | 48 / 48 | `geo_map_url` |
| `hares` | 48 / 48 | `hares` field |
| `cost` | 48 / 48 | `5€` (members and non-members both 5; matches kennel `hashCash` "€5") |
| `description` | 48 / 48 | HTML stripped to text; "details cuming" placeholders dropped (none left after the filter) |
| `trailLengthText` | 0 / 48 | not in feed |
| `coords` | 48 / 48 | from `geo_lat` / `geo_long` |

## Kennel metadata
No change. `bh3fm` already has website, logo, Facebook, hashCash "€5" and foundedYear 1979 in kennels.ts. The year stays as seeded and was not re-verified this run.

## Historical backfill
- Available: 48 rows, 2021-11-19 → 2025-11-05, fields in the table above.
- Plan: frozen `scripts/data/bh3fm-history.json` + dumb loader, as in the issue's one-shot recommendation. `config.upcomingOnly` stays unset: the source is a full archive, and every row sits outside the 365-day adapter window (oldest in-window date is ~2025-12-08, newest backfilled row 2025-11-05), so reconcile never sees them.
- ⚠️ If `scrapeDays` is ever raised above ~400, the adapter will start returning these rows itself. Their fingerprint (kennel + date + runNumber + title) matches the adapter output because titles and run numbers are verbatim, so they should dedupe. Verify at that time.
- Dataset checks run (research side):
  1. PII: no emails or phone numbers. Three `@` hits are "@ 6:45p.m.", "(@18:45)" and "Out@7pm"; no action.
  2. Run numbers: all 48 are taken from the title's `#N` and equal the API `run_number`.
  3. Sequence: strictly increasing, no duplicates, gaps only at #96/#97 (see above). Day gaps all 20–40 except the 87-day #95→#98 gap.
  4. Hares / location contain no `:` label bleed.
- Row fields in the data file: `runNumber, date, startTime, endTime, title, hares, location, locationStreet, latitude, longitude, locationUrl, cost, description, sourceUrl, apiId`. `sourceUrl` is the `event_url` (`?post_type=event_listing&p=<id>`).

## Ready-to-paste seed
None. No kennel, alias or source edits.

## Adapter notes
No adapter change. The rows mirror `parseBerlinRun` in `src/adapters/html-scraper/berlin-h3-api.ts` (title verbatim, runNumber from the title's `#N`, endTime only when same day, cost via `formatHashCash`).

**⚠️ Claude Code must verify against current types:** the loader's row type and field names (`scripts/backfill-zh4-history.ts` / `runBackfillScript`), how it binds to a source by name, whether `cost`, `locationStreet` and `locationUrl` are accepted, and the `Europe/Berlin` timezone handling for UTC-noon dates.

## Deep-dive checklist
- [x] logo / foundedYear / socials / hashCash already on the kennel  [x] source live-verified (curl 200, JSON)  [x] history depth assessed (48 loadable)
- [x] coord sanity checked  [x] end times noted  [x] kennelCodes unchanged  [ ] prod overlap (dry run must check, esp. #145 and #149)

## Follow-ups
- #97, #144 and #149 are not in the source; #149 is on prod from another source. #96 is `deleted` in the source (2022-01-19) and skipped.
- The main Berlin H3 kennel (`berlinh3`) likely has the same history gap (282 rows in the same API); a separate audit/issue would be needed.
