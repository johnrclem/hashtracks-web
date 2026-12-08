# Onboarding Handoff — JHOT (jhot-phx, Phoenix AZ) history backfill, 35 runs — 2026-12-08

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `jhot-phx`. No new kennel, region, source or adapter. `Closes #3178`.
> 1. Branch off a clean `main`: `onboard/jhot-phx-history-20261208`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-08-jhot-phx-history.data.json` to `scripts/data/jhot-phx-history.json` (35 rows, curated).
> 3. Add loader `scripts/backfill-jhot-phx-history.ts`, mirroring `scripts/backfill-sch3-gb-history.ts` / `backfill-mh3-gb-history.ts` (`runBackfillScript`). Bind to the existing source **"Phoenix H3 Big Ass Calendar"** (already `upcomingOnly: true`, lists `jhot-phx` in `kennelCodes`), `kennelTimezone: "America/Phoenix"`. Throw unless exactly 35 rows. Dates at UTC noon; `startTime`/`endTime` "HH:MM" 24-hour; no `runNumber` (see below).
> 4. `npx tsc --noEmit && npm run lint && npm test`; dry run the script. **The dry run must report prod overlap** (see Dedup) and show zero collisions with the 9 existing past rows.
> 5. PR with dry-run output. Post-merge: apply with `BACKFILL_APPLY=1`; spot-check `hashtracks.xyz/kennels/jhot` (Past should go 9 → 44).

## Summary
- Type: history backfill (issue #3178). Effort: ~40-line loader + 35-row JSON. Script-only, no adapter change.
- Value: the kennel page shows 9 past runs; phoenixhhh.org holds 35 more going back to 2023-02-14.

## Dedup result
- Kennel live: `jhot-phx`, slug `jhot` (`kennels.ts:3424`); sources `Phoenix H3 Events` (ICAL_FEED) and `Phoenix H3 Big Ass Calendar` (HTML_SCRAPER, forward-only) both list it.
- No earlier handoff, PR or script: `ls scripts/data | grep -i jhot` empty, `gh pr list --search "jhot backfill"` found only #3177 (unrelated Phoenix fix).
- Prod read 2026-12-08 (`hashtracks.xyz/kennels/jhot`, curl 200): 1 upcoming (2026-12-08) + 9 past, earliest 2025-03-25. Dates present: 2025-03-25, 04-08, 05-27, 10-28, 12-09, 12-23, 2026-01-13, 06-09, 07-28. None of the 35 rows below overlap by date.
- ⚠️ Prod pre-2025-03-25 rows under *other* kennels not checked. 2024-04-23 is titled "JHOT 666.69 / Full Moon Hash" and may have a twin under `fmh3-phx`; the dry run must check.

## Live source verification ✅
Source: Events Manager (WordPress) event pages on `https://www.phoenixhhh.org/?event=<slug>`; enumerated from the site search, pages 1–5 of `https://www.phoenixhhh.org/?s=JHOT&paged=N` (curl 200; `paged=6` is 404; the `/page/N/?s=` form is 404). 51 distinct event URLs, 46 JHOT-named; all fetched with curl 200.
- Page shape: `<h1 class="entry-title">`, then `Date(s) - Tuesday - MM/DD/YYYY<br /><i>6:30 pm - 9:30 pm</i>`, a `Location` link (EM venue), and a free-text body with `Hares:` / `Hash Cash:` / `Location:` / `Time: Meet 630pm. Hares away 645pm` lines.
- Events: 41 JHOT-titled past runs 2023-02-14 → 2026-07-28; 9 already on prod; **35 loadable missing** (2023-02-14 → 2025-03-11), all verified Tuesdays; 1 more excluded (below).
- Sample (verbatim titles):
  1. 2023-02-14 — `JHOT #666.69: A Public Display of Valentines Day` — hares `Public Display` — State 48 Rock House — 18:30–20:30
  2. 2023-07-25 — `JHOT #666.69: Down Low AND DIRTY!!!` — hares `Down Low and Dirty` — private house/pool, Peoria — 18:30–21:30
  3. 2024-04-23 — `JHOT 666.69 / Full Moon Hash` — hares `Down Low & Dirty and Mother Pucker` — Twin Peaks Deer Valley — 18:30–21:30
  4. 2024-11-26 — `JHOT #666.69: Udder’s Turkey Trot` — hares `Udder Fuck Up` — OHSO + Little O's - North Central — 18:30–21:00
  5. 2025-03-11 — `JHOT #666.69: F Sq Uared walks into The Dubliner` — hares `F Sq Uared` — The Dubliner Irish Pub — 18:30
- History depth: the search finds nothing before 2023-02-14. The site has no event pages for most of 2025-06 → 2025-09 or Feb–May 2026 (the kennel runs 2nd & 4th Tuesdays, so those are posting gaps, not recoverable here; do not invent).
- iCal feed `https://www.phoenixhhh.org/?plugin=events-manager&page=events.ics` (text/calendar, 8 VEVENT) is **future-only** (8 events, 2026-12-08 → 2027-01-11; the `20251208` DTSTART is the VTIMEZONE definition); `&scope=all`/`&scope=past` return the site's 404 page. So history is only reachable from the event pages.
- **Run numbers: none.** Every title carries the gag number `#666.69`; there are no real run numbers. Do **not** load `runNumber`. ⚠️ Prod currently shows `# 666` for the upcoming 2026-12-08 JHOT ("JHOT #666.69: Pucker Down Low"): the live parser reads `666` from the gag number. Separate follow-up for the adapter, not part of this backfill.
- Coord sanity: no coordinates on the pages ("Map Unavailable"). End times: present on 21 of 35 as a range; they look like Events Manager defaults (…9:30 pm) and may not be real, so load `endTime` only if the live adapter does for these kennels, else drop it.

| Field | n filled / n sampled | Plan |
|---|---|---|
| `title` | 35 / 35 | verbatim from `<h1>` (whitespace-normalised) |
| `startTime` | 35 / 35 | all `6:30 pm` → "18:30" |
| `endTime` | 21 / 35 | range end in page; see caveat above |
| `location` | 34 / 35 | EM venue name, else body `Location:` line (2023-12-12 is `TBD`, left blank) |
| `hares` | 35 / 35 | body `Hare(s):` line, verbatim |
| `cost` | 0 / 35 | `Hash Cash: $2` equals the kennel standard; 2023-09-26 says "Bring cash/card for BNs", 2024-07-23 has none; leave undefined |
| `description` | 0 / 35 | not loaded |
| coords / street | 0 / 35 | not in source |

Excluded: `2023-06-13 Drinking Practice` (`?event=jhot-666-69-needs-hares-2`), body "No hares…so drinking practice it is": not a trail.

## Kennel metadata
Kennel is live and complete (founded 2013, $2, 2nd & 4th Tuesdays, parent `ph3-phx`). No field changes. Note: `scheduleRules` are `LOW` confidence in the seed; the 2023–2025 rows show roughly every other Tuesday, matching it.

## Historical backfill
- Available: 35 rows (+ the excluded one). Fields: date, title, startTime, endTime, hares, location, sourceUrl.
- Plan: frozen `scripts/data/jhot-phx-history.json` + dumb loader, bound to "Phoenix H3 Big Ass Calendar". Data checks done: weekday of every row is Tuesday; dates strictly increasing; no email/phone text in the kept fields; hares/location strings contain no field bleed (`:` appears only in the 2023-04-25 location, `Cherry Bombers: 4917 W Bell Rd…`).
- Source discrepancies, kept verbatim: 2023-04-25 title says `Mostus Lastus Minutus` but the body says `JHOT #666.69 4/25/23: Mostus Tittius`; 2024-03-12 title doubles the prefix (`JHOT #666.69: JHOT #666.69: Publicly Potting Peepers`); 2024-04-23 venue is in the body's first line, not a `Location:` label.

## Ready-to-paste seed
None. Rows in `2026-12-08-jhot-phx-history.data.json`.

## Notes for Claude Code
- ⚠️ Verify the loader helper's row type against `scripts/backfill-sch3-gb-history.ts`; the JSON carries `kennelTags: ["jhot-phx"]`, `sourceUrl`, no `runNumber`.
- Reconcile is not at risk: the source is `upcomingOnly: true`.
- Chat/Facebook-only runs are not recoverable; counts in #3178 ("~30", "back to Nov 2023") were from search snippets; the verified figure is 35 loadable back to 2023-02-14.

## Deep-dive checklist
- [x] source live-verified (curl 200 on all pages)  [x] history depth/pagination assessed  [x] coord sanity (none)  [x] end times noted  [x] kennelCodes already set  [x] kennel metadata complete (live, unchanged)
