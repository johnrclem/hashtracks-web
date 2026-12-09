# Onboarding Handoff — BurlyH3 (Burlington H3, Vermont) 2025-season history backfill, 24 events — 2026-12-09

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `burlyh3`. No new kennel, region, source or adapter. `Closes #3229`.
> 1. Branch off a clean `main`: `onboard/burlyh3-history-20261209`.
> 2. In `scripts/backfill-gcal-history.ts`, add `{ name: "Burlington H3 Google Calendar", gated: false }` to `TARGETS` (and update the header "Targets" list). That script already does a one-pass `days: 9999` `scrapeSource` for bounded-`scrapeDays` GOOGLE_CALENDAR sources and fails loud if `cancelled > 0`. No frozen JSON, no new loader.
> 3. Widen the source's `config.kennelPatterns` in `prisma/seed-data/sources.ts` (source "Burlington H3 Google Calendar", ~line 3243) so the 5 non-`BTVH3` titles are not dropped by `strictKennelRouting` — see **Routing gap** below. Re-seed is needed for the pattern change to reach prod, so land the seed change **before** the backfill runs.
> 4. Check the `#420x2` run-number case (see **Run numbers**) in a dry run; fix or patch afterwards.
> 5. `npx tsc --noEmit && npm run lint && npm test`. Live-verify without a DB write (`.claude/rules/live-verification.md`): `adapter.fetch(source)` with `days: 9999` and list the 2025 rows.
> 6. PR with the evidence. Post-merge: `npx prisma db seed`, then `npx tsx scripts/backfill-gcal-history.ts --source "Burlington H3 Google Calendar"` (dry run), then `--execute --source "Burlington H3 Google Calendar"` with prod `DATABASE_URL`; expect `cancelled=0`. Spot-check `hashtracks.xyz/kennels/burlyh3` (Past should go 38 → about 38 + 24).

## Summary
- Type: history backfill (issue #3229). Effort: 1-line script change + a `kennelPatterns` edit; no adapter change.
- Value: prod shows runs from #847 (2026-04-01); the same public Google Calendar holds the whole 2025 season, #827 (2025-06-25) → #846 (2025-11-29), plus 4 special events.

## Dedup result
- Kennel live: `burlyh3`, `kennels.ts:398` (founded 2000, `$6.90`, Wednesdays 6:30 PM). No change needed.
- Source live: "Burlington H3 Google Calendar" (`sources.ts` ~3236, GOOGLE_CALENDAR, `scrapeDays: 365`, `strictKennelRouting: true`, `kennelCodes: ["burlyh3"]`). The "Website Hareline" source is disabled; a "Facebook Hosted Events" source also lists `burlyh3`.
- No earlier handoff, script or PR: `ls handoffs | grep -i burly` empty; `gh pr list --search burlyh3` found only unrelated merged PRs.
- Prod read 2026-12-09 (`hashtracks.xyz/kennels/burlyh3`, curl 200): Upcoming 1, Past 38; the page's run numbers run #862 → #880 on the first page and the issue reports #847 as the earliest. Nothing from 2025 is on prod. ⚠️ Not checked: the Facebook source may have created a few 2025 rows; the dry run must report overlap.

## Live source verification ✅
- Source: GOOGLE_CALENDAR `87d11c51005016fd7372d0fe76609bd0c3367183c3d7d944e5ca4b55bc5af87c@group.calendar.google.com` (name "Burlington Hash House Harriers", tz America/New_York).
- Public ICS: `https://calendar.google.com/calendar/ical/<id url-encoded>/public/basic.ics` returned curl 200 `text/calendar`, **79 VEVENTs**, 2025-06-25 → 2027-04-07.
- Calendar API (`singleEvents=true`, `timeMin=2025-01-01`, `timeMax=2025-12-31`, key from `.env`, read inline): **24 events, no `nextPageToken`**. The ICS also lists 2 empty placeholders on 2025-06-25 and 2025-07-02 (`BTVH3 #8`, no location, no description) that the API does not return, so nothing to load there.
- Why prod lacks them: the recurring source has `scrapeDays: 365`, so `timeMin` is about now − 365 d (2025-12-09). Events older than that are never fetched; prod's earliest is the 2026 season. `backfill-gcal-history.ts` exists for exactly this.
- Sample, verbatim summaries (local time, America/New_York):
  1. 2025-06-25 18:30 — `BTVH3 #827: Rainblow's 10th Analversary!` — hares `Nurse Rainblow and Serial Lubist` — Tennis Courts at Leddy Park, 2 Leddy Park Rd, Burlington — ICS end 21:30
  2. 2025-07-16 18:30 — `BTVH3 #830: Just Abby's Virgin Lay` — hares `Just Abby and 2 Guys 1 Hole` — Heineberg Bridge Fishing Access, 878 VT-127, Colchester — length 3.69 mi, Shiggy Level 3
  3. 2025-09-24 18:30 — `BTVH3 #420x2: One Drunk Smoking` — hares `One Drunk Walking` — Milton Town Forest, 599 Westford-Milton Rd, Westford — "Burlington's 420x2th trail" (= run 840)
  4. 2025-10-29 18:30 — `BTVH3 #845: Season Finale` — hares `2 Guys 1 Plot Hole` — Moran Frame, 475 Lake St, Burlington
  5. 2025-11-29 13:00 — `BTV #846: Drunken Pilgrim` — hares `Flexible Video Casserole` — Hinesburg Park and Ride, Stella Rd, Hinesburg — co-hosted with Von Tramp, cost `$20 for trail and on-after`
- Complete 2025 list (24): #827–#839 (13 weekly Wednesdays, 2025-06-25 → 2025-09-17), `#420x2` (2025-09-24), #841–#845 (2025-10-01 → 2025-10-29), `BTV #846` (2025-11-29), and 4 specials: `Invihash 2025: Candy Land, VT` (2025-08-15 16:00 → 08-17, Richmond VT), `Red Dress Rehearsal` (2025-09-12 20:30, Old North End Burlington), `Rainblow's Leaf Peepin' Red Dress Run 6.9: TRAINWRECKED` (2025-09-13 13:00, Middlebury Amtrak), `Bonus Pizza Trail` (2025-09-28 12:30, Leonardo's Pizza, South Burlington).
- Cadence/gaps: weekly Wednesdays, season Apr–Oct plus a Thanksgiving-weekend trail. Run #840 exists only as the `#420x2` title; no run is missing between #827 and #846. (#867 is absent from the calendar and prod; unrelated to this gap.)
- History depth: nothing earlier than 2025-06-25 in the calendar (ICS earliest DTSTART), so #826 and older are not recoverable from this source.
- Coord sanity: no `GEO` on any event; locations are address strings for the pipeline to geocode. End times: ICS/API give an end on every event (most 21:30; `Invihash` is multi-day, `#846` ends 22:00).
- Pagination: one API page (24 < 250 `maxResults`); the adapter pages at 250.

| Field | n filled / n sampled (24) | Plan |
|---|---|---|
| `title` | 24 / 24 | verbatim `SUMMARY` (adapter default) |
| `startTime` | 24 / 24 | from `dateTime` (local) |
| `endTime` | 24 / 24 | from end; multi-day Invihash needs `endDate` (adapter handles) |
| `location` | 24 / 24 | address string; #832 is `Redtail's House (ask if you don't know the address)` — do not geocode |
| `hares` | 22 / 24 | `Hares:` line in description (HTML `<b>Hares:</b>`); missing on Invihash and Red Dress Rehearsal |
| `cost` | about 23 / 24 | `Cost:` line (Invihash has `Price: $126.69`), `$6 for beer, $8 for sider/celtzer, $3 for NA`; kennel standard `$6.90` is unchanged |
| `trailLengthText` | about 16 / 24 | `Length:` line (e.g. `3.69`, `Short and sweet`, `TBD`) |
| Shiggy level | about 15 / 24 | `Shiggy Scale: Level N`, handled since PR #1266 |
| coords | 0 / 24 | not in feed |

## Routing gap (action needed) — `strictKennelRouting` drops 5 of the 24
`kennelPatterns` is `\bBTVH3\b|\bBurlington H3\b` matched on the **summary**, and `strictKennelRouting: true` drops any event with no match (`resolveKennelTagFromSummary`, `adapter.ts:~1411`). Against the 2025 summaries:
- `BTV #846: Drunken Pilgrim` — no match (`BTV` ≠ `BTVH3`). Add `\\bBTV #\\d+`.
- `Invihash 2025: Candy Land, VT`, `Red Dress Rehearsal`, `Rainblow's Leaf Peepin' Red Dress Run 6.9: TRAINWRECKED`, `Bonus Pizza Trail` — no match. These are BTVH3's own events (the issue lists them as missing). Suggested additions: `\\bInvihash\\b`, `\\bRed Dress\\b`, `\\bBonus Pizza\\b`.
- Check the added patterns against the calendar's sibling events so they do not leak: other kennels on this calendar are **Von Tramp** (`vth3`, seeded), Leaf Peeper, Nightmare Bimbo, Slopey Seconds, Non Tramp, Oops All Bars, Bougie Bitches, Soup H3 (none of those six are seeded). None of their 2026 titles contain `Invihash`, `Red Dress` or `Bonus Pizza`. `Von Tramp Green Dress` (2026-03-21) contains "Green Dress", not "Red Dress"; `\bRed Dress\b` does not match it.
- ⚠️ The 2026 `Invihash 2026: The Drunk Ages` event is on the calendar too. Whether it is on prod now (via the Facebook source) was not verified; the dry run will show.
- Owner call if you prefer not to widen the patterns: backfill only the 20 numbered runs and leave the specials; say so in the PR.

## Run numbers
- 19 of 20 numbered runs carry `#NNN` in the summary. `BTVH3 #420x2: One Drunk Smoking` (2025-09-24) is run **840** (the calendar jumps #839 → #841; the description says "Burlington's 420x2th trail"). `extractRunNumber` will probably read `420`. ⚠️ Claude Code must verify in the dry run: if `runNumber` comes out as 420, set 840 by hand after the load (or add a summary run-number pattern), otherwise the monotonic sequence breaks.
- `BTV #846` needs the pattern above to be fetched at all; confirm it then extracts 846.
- Specials have no run number; do not invent one.

## Kennel metadata
Kennel is live and complete (founded 2000, `$6.90`, Wednesdays 6:30 PM, seasonal April–October, logo `/kennel-logos/burlyh3.png`). No field changes.

## Historical backfill
- Available: 24 events (20 numbered + 4 specials), 2025-06-25 → 2025-11-29. Fields: title, start/end, location, hares, cost, trail length, Shiggy level, description.
- Plan: wide-window `scrapeSource` pass through `scripts/backfill-gcal-history.ts` (not a frozen JSON, because the live source returns the rows with all fields and the adapter already parses them). The pass re-fetches every event in the calendar (79 ICS rows); all 2026 rows are already on prod, so expect `updated`/`skipped` for those and `created` ≈ 24.
- Reconcile is safe: the fetch is a superset of any narrower window, and the script fails loud if `cancelled > 0`. Multi-kennel caveat (script header): `strictKennelRouting` keeps the other Vermont kennels' events out, so only `burlyh3` rows are created; the dry run must show no `UNMATCHED_TAG` spike.

## Ready-to-paste seed
```ts
// scripts/backfill-gcal-history.ts — TARGETS (add one line)
{ name: "Burlington H3 Google Calendar", gated: false },

// prisma/seed-data/sources.ts — "Burlington H3 Google Calendar", config.kennelPatterns (replace the one pattern)
kennelPatterns: [["\\bBTVH3\\b|\\bBurlington H3\\b|\\bBTV #\\d+|\\bInvihash\\b|\\bRed Dress\\b|\\bBonus Pizza\\b", "burlyh3"]],
```
No kennel, alias or new source rows. ⚠️ Claude Code must verify the regex stays `safe-regex2`-clean (single `\s`/literal space, no nested quantifiers) and that no existing test pins the old pattern.

## Notes for Claude Code
- ⚠️ Verify against current code: `scrapeSource` option name `days`, the `TARGETS` shape, and that `DEFAULT_FUTURE_HORIZON_DAYS` caps the future side (the script comment says 365).
- Sibling sweep: the shared calendar carries other Vermont kennels (above). Included via pattern: BTVH3's own specials. Excluded on purpose: Von Tramp (`vth3` has its own source), Leaf Peeper, Nightmare Bimbo, Slopey Seconds, Non Tramp, Oops All Bars, Bougie Bitches, Soup H3. These are candidate new kennels for a future queue refill, not part of this change.
- `Red Dress Rehearsal` starts 2025-09-12 20:30 local (the ICS stores it as UTC `20250913T003000Z`); the date on HashTracks should be 2025-09-12. `Red Dress Run` is `20250913T170000Z` = 13:00 local, while its description says the train leaves at 9:50 am; this is a source inconsistency, keep the feed's time.
- PII: descriptions contain a Google Forms sign-up link and a hmhhh.com log link only; no emails or phone numbers seen in the 2025 rows.

## Deep-dive checklist
- [x] source live-verified (ICS 79 VEVENTs; Calendar API 24 events for 2025)  [x] history depth assessed (earliest 2025-06-25)  [x] coord sanity (none in feed)  [x] end times noted  [x] kennelCodes already set  [x] kennel metadata complete (live, unchanged)  [x] routing gap found (5 of 24 would be dropped)  [x] sibling sweep done
