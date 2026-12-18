# Onboarding Handoff — DeMon (Detroit, MI) — hareline sheet source-add — 2026-12-18

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> You are being given this whole file. Do the full onboarding now, autonomously:
> 1. Branch off a clean `main`: `onboard/demon-h3-hareline-20261218`.
> 2. This is a **source-add** for the live kennel `demon-h3`. Do NOT touch the kennel row except
>    the optional description enrichment below. Add the new `Source` row from **Ready-to-paste seed**.
> 3. Implement the small `GoogleSheetsAdapter` change in **Adapter notes** (year-less `M/D` dates
>    read by weekday, plus skipping rows that have only a projected run number). Add tests.
> 4. **Live-verify the adapter directly** (no DB write) per `.claude/rules/live-verification.md`:
>    call `adapter.fetch(source)` from a throwaway `npx tsx` script. Expect 64 events,
>    #1 2025-11-17 to #64 2027-02-08 (#65–#75 and the "No Trail" row skipped), every date a Monday,
>    `startTime` "18:30", kennelTag `demon-h3`.
>    **DO NOT run `npx prisma db seed` here**; that's step 8.
> 5. Before merging, compare the parsed rows with the prod `demon-h3` events (see **What the sheet adds**).
>    Confirm the gain is worth the change, and that nothing the calendar already holds gets worse.
> 6. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 7. Commit and open a PR whose body carries the live-verification results and the checklist below.
>    Put **`Closes #3408`** in the PR body. Follow `docs/source-onboarding-playbook.md` throughout.
> 8. **Post-merge runbook (separate step, run after the PR merges):**
>    - `git checkout main && git pull`
>    - Check each expected file landed on `main` (`git log -1 -- <path>`). Squash-merge has dropped
>      follow-up commits before (mijash3, PR #1837).
>    - `eval "$(fnm env)" && fnm use 24`
>    - `npx prisma db seed` (additive; seeds the new source)
>    - Trigger a scrape of "DeMon H3 Hareline Sheet" from `/admin/sources`, then re-scrape
>      "DeMon H3 Google Calendar".
>    - Spot-check `hashtracks.xyz/kennels/demon`: #64 on 2027-02-08 (hare "A Girl Named Steve")
>      now appears, #27 on 2026-05-25 has its run number, and the moon hashes (2026-07-30, 08-28,
>      11-24) are still there.
> Everything you need is in the sections that follow.

## Summary
- Type: **source-add** (kennel `demon-h3` is live; audit issue **#3408**, rule `source-coverage-gap`)
- Adapter: `GOOGLE_SHEETS` (direct `csvUrl`). **Not config-only:** the stock adapter returns
  **0 events and 0 errors** on this sheet (verified below), because every date is year-less `M/D`.
- Effort estimate: **small adapter change, ~40–70 LoC + tests** in `src/adapters/google-sheets/adapter.ts`
  (a `yearlessWeekday` date mode + a `requireHareOrTitle` row skip), plus one source row.
- One-line: a fill-only second source for DeMon that adds hares and themes the calendar lacks
  (mainly upcoming runs posted before their calendar details) and one missing run number.
  **The gain is modest.** The calendar already carries hares for most past runs. See
  **What the sheet adds** before deciding it's worth the change.

## Dedup result
- Kennel in seed: yes @ `prisma/seed-data/kennels.ts:3443` (`demon-h3`, shortName "DeMon")
- Source in seed: "DeMon H3 Google Calendar" @ `prisma/seed-data/sources.ts:4136`. **No sheet source.**
  `grep 2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz` over `sources.ts` finds nothing.
- Live sitemap: `https://www.hashtracks.xyz/sitemap-kennels.xml` (533 slugs, curl 2026-12-18) has `demon`.
  `/kennels/demon` returns 200.
- Already handed off? No `handoffs/*demon*` file. `gh pr list --search demon` lists only merged calendar fixes
  (#1075, #2162, #3463 …), no sheet source.
- Decision: **source-add** (decision matrix row 3, but the live source isn't stale; the sheet is a
  partial enrichment source, as the issue says).
- kennelCode: unchanged `demon-h3`; no new aliases.

## Live source verification ✅ (Claude Code to confirm the adapter output)
- Source: published Google Sheet, linked as "Full Receding Hareline →" on `https://demonh3.com`, and named in the
  site's own `assets/js/config.js` as `harelineCsvUrl`.
  - HTML: `https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pubhtml?gid=0&single=true`
  - CSV (adapter URL): `https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pub?gid=0&single=true&output=csv`
  - HEAD check: `307` → `200 content-type: text/csv; charset=utf-8`, no sign-in. The `pubhtml` page has one tab only (`gid=0`).
  - `docs.google.com` is a known platform, so no DNS check was needed. `demonh3.com` resolves (curl 200).
- Shape (curl, verbatim): row 0 is `0,,,,` (a banner/counter row), row 1 is the header
  `,Date,Run #,Hare(s),Theme / Name`, data from row 2. **Column 0 is always empty.** So: `skipRows: 1`, then
  date = 1, runNumber = 2, hares = 3, title = 4.
- Rows: **76 data rows** = 75 numbered runs (#1–#75) + one unnumbered `12/22,,No Trail,` row.
  - Dates are **year-less `M/D`** (`11/17`, `1/4`), written in order. Rolling the year forward when the month
    drops (2025 start) gives **#1 = 2025-11-17 … #75 = 2027-04-26**, and **all 76 dates are Mondays**.
  - Cross-check against the kennel's public Google Calendar iCal (`…/ical/demonhashhouseharriers%40gmail.com/public/basic.ics`,
    68 VEVENTs): every run number on both sources has the **same date (0 mismatches)**.
  - The kennel's own site works out sheet years the same way. Its `config.js` sets
    `trailWeekday: 1, // … Used to work out years for sheet dates like "11/17".`
- Fill: hares on 64 runs (#1–#64); a theme on 57; `TBD` theme on 7 (#57, #59–#64); **#65–#75 have a
  run number and date only**.
- Events seen: 75 runs, 2025-11-17 → 2027-04-26. **Upcoming (≥ 2026-12-18): #57–#75** (8 with hares, 11 bare).
- **Source-count parity:** the sheet UI and the CSV are the same 76 rows (1:1). Nothing is paginated.
- **Stock adapter probe (read-only, run in the clone 2026-12-18):** `parseDate("11/17")` → `null`,
  `parseDate("1/4")` → `null`. `GoogleSheetsAdapter.fetch` with `csvUrl`, `skipRows: 1`,
  `columns {date:1, runNumber:2, hares:3, title:4}`, `requireRunNumber: true` → **`events: 0 errors: 0`**.
  That's a silent zero, so the adapter change below is required.
- Sample events (verbatim CSV cells; dates resolved as above):
  1. 2025-11-17 (`11/17`) — #1 — hares "Harry Squatter" — theme "The First One"
  2. 2025-12-22 (`12/22`) — *(no run #)* — hare cell "No Trail" — no theme → a cancelled week; must be skipped
  3. 2026-05-25 (`5/25`) — #27 — "Ring Around The Russell" — "Red, White, and You"
  4. 2026-12-28 (`12/28`) — #58 — "A Girl Named Steve" — "Everything But Her Trail"
  5. 2027-01-25 (`1/25`) — #62 — "Never Forget (Tentative)" — "TBD"
  6. 2027-02-08 (`2/8`) — #64 — "A Girl Named Steve" — "TBD"
  7. 2027-02-15 (`2/15`) — #65 — *(blank)* — *(blank)* → a projected slot; skip
- History depth: the whole kennel history (since #1) sits on the one tab. No backfill script is needed;
  `scrapeDays: 800` reaches every row.
- Coord sanity: no coordinate or location columns. N/A.
- End times: none. Start time isn't in the sheet; the calendar has every run at **18:30 America/Detroit**
  (`DTSTART;TZID=America/Detroit:…T183000`), so use `startTimeRules.default: "18:30"`.
- **Field-fill assertion table** (75 numbered rows):

  | Field | n filled / n sampled | Plan if low |
  |---|---|---|
  | `title` | 57 / 75 (7 `TBD`, 11 blank) | col 4; `TBD` → `stripPlaceholder` clears it (merge synthesizes / keeps the calendar title) |
  | `startTime` | 0 / 75 | `startTimeRules.default: "18:30"` (calendar-verified) |
  | `endTime` | 0 / 75 | not in feed |
  | `location` | 0 / 75 | not in feed (calendar provides) |
  | `locationStreet` | 0 / 75 | not in feed |
  | `locationUrl` | 0 / 75 | not in feed |
  | `hares` | 64 / 75 | col 3; strip a trailing ` (Tentative)` (see notes) |
  | `cost` | 0 / 75 | kennel default `$5` |
  | `description` | 0 / 75 | not in feed |
  | `trailLengthText` | 0 / 75 | not in feed |
  | `coords` | 0 / 75 | not in feed |

## What the sheet adds (and where it disagrees)
This is a crude diff against the calendar **iCal** (the regex below is not the real GCal adapter's
`harePatterns`). **Prod was not queried; redo this against the live `demon-h3` events before merging.**
- **A run the calendar doesn't have yet:** #64 2027-02-08, hare "A Girl Named Steve". The calendar ends at #63.
- **A missing run number:** #27 2026-05-25. The calendar title is "DeMon H3 Trail - Red, White and You", with no number.
- **Hares where the calendar description has no hare line** (my regex found none): #18 "Just Jordi",
  #20 "Hairy Tramp Stamp", #25 "Sloppenheimer and Just Dillon", #49 "A Glazed Steve". Also #57–#63, but
  their calendar titles already name the hares ("… Haring"), and `titleHarePattern` (#3407) already reads those.
- **Themes for runs whose calendar title has none:** #8 "The Eighth One" (calendar: "DeMon H3 #8"),
  #46 "The Golden One" (calendar title is the hare: "Ring Around the Russel Haring"),
  #58 "Everything But Her Trail" (calendar: "A Girl Named Steve Haring").
- **Disagreements** (the calendar should win; the sheet goes in at a lower trust level):
  - #57 2026-12-21 hares: sheet "Hard to Blow & Hairy Tramp Stamp"; calendar title
    "Shit or Get Off The Bucket & Hard To Blow". The run is 3 days away.
  - #56 2026-12-14 hares: sheet "Mr. Stamp & Russell"; calendar description "Hairy Tramp Stamp".
  - Themes worded differently: #7 "Home For The Holidays" vs "Home After The Holidays"; #12 "The Big Hash"
    vs "For Copyright Reasons We Have To Call It "The Big Hash""; #20 "Easter Kegg Leftovers" vs
    "The Second Cumming"; #44 "Hispanic Heritage" vs "DeMon H5 (Detroit's Monday Hispanic Heritage Hash House Harriers) #44".
  - Sheet hare cells are sometimes joke mash-ups ("A Harry Girl Named Squatty Steve", #55;
    "DeMon Champs", #50). They're verbatim from the source; keep them as written.
- **Why trust 5 (fill-only):** at trust 5, below the calendar's 7, merge takes the enrich branch. It fills empty
  fields and replaces only default / run-marker-only titles (`isReplaceableDefaultTitle`, `isRunMarkerOnlyTitle`,
  `merge.ts` ~1205–1255). So the calendar's own titles and hares stay, which fits the disagreements above.
  Precedent: "Rain City H3 Hareline Sheet" / "SeaMon H3 Hareline Sheet" at trust 5 under the WA Hash calendar
  (#2145). **Verify** that a calendar title like "DeMon H3 #58 - A Girl Named Steve Haring" counts as replaceable
  once `titleHarePattern` has run. If it doesn't, #58's theme won't land, and the gain shrinks to hares, #27 and #64.
- **Reconcile safety:** `reconcile.ts` (~line 208: *"a partial source must not cancel a run it never listed"*) only
  cancels runs this source reported itself, and other sources' rows shield shared events. So the sheet can't cancel
  the calendar-only moon hashes ("The Buck Moon Hash" 2026-07-30, "The Sturgeon Moon Hash" 2026-08-28,
  "The Luteal Moon Hash …" 2026-11-24). Confirm this when you live-verify. The `sources.ts:4120` comment records
  a second source once cancelling DeMon's own runs (#1738). That was a different setup: MoA2H3's calendar routed
  DeMon events through itself. Don't repeat it.

## Kennel metadata (deep-dive)
The kennel is live, so these are checks, not new values:
- fullName "DeMon Hash House Harriers" / shortName "DeMon" / region "Detroit, MI" / USA (unchanged)
- website `https://demonh3.com` ✅ (curl 200)
- schedule: Monday, 6:30 PM, Weekly ✅. Calendar DTSTART 18:30 America/Detroit; `config.js` `trailWeekday: 1`.
- foundedYear 2025 ✅ (run #1 = 2025-11-17, sheet + calendar)
- hashCash "$5" ✅ (`config.js` `hashCash: 5`; calendar #37 description "💸 Hash Cash: $5")
- logoUrl `https://demonh3.com/assets/icons/apple-touch-icon.png` (unchanged, #3409)
- socials: the site links a Strava club (`https://www.strava.com/clubs/1827181`, "Join the Strava club"), but the
  `Kennel` model has no Strava field. The Facebook groups on the site belong to other kennels (Sarnia Chemical
  Waste, Ptown, Cherry Capital, On-In), not DeMon. No Facebook, Instagram or X found for DeMon.
- description (optional enrichment), from the site's "Who we are" (source: `https://demonh3.com`): the site says DeMon
  is a Monday-night kennel whose trails stay within ~20 minutes of downtown Detroit. Suggested:
  `"Detroit's Monday-night hash. Trails stay within about 20 minutes of downtown Detroit."`
- dogFriendly / walkersWelcome: not stated. Leave unset.

## Historical backfill
- None needed. The sheet holds every run since #1, and `scrapeDays: 800` (symmetric window) reaches all of them.
  The calendar already has runs back to 2025-11-17.

## Ready-to-paste seed
```ts
// sources.ts — Source[]; add right after "DeMon H3 Google Calendar"
{
  name: "DeMon H3 Hareline Sheet",
  url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pubhtml?gid=0&single=true",
  type: "GOOGLE_SHEETS" as const,
  // #3408: fill-only under the DeMon H3 Google Calendar (trust 7), like Rain City / SeaMon
  // under the WA Hash calendar (#2145). Adds hares and themes the calendar lacks; the calendar's
  // titles and hares win on disagreement.
  trustLevel: 5,
  scrapeFreq: "daily",
  scrapeDays: 800, // the whole sheet, #1 2025-11-17 onward
  config: {
    sheetId: "anonymous",
    csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pub?gid=0&single=true&output=csv",
    // Row 0 is "0,,,," above the header ",Date,Run #,Hare(s),Theme / Name"; column 0 is always empty.
    skipRows: 1,
    columns: { date: 1, runNumber: 2, hares: 3, title: 4 },
    kennelTagRules: { default: "demon-h3" },
    startTimeRules: { default: "18:30" },
    // Dates are year-less "M/D"; every run is a Monday (NEW option, see Adapter notes).
    yearlessWeekday: 1,
    // "12/22 | | No Trail" marks a cancelled week.
    requireRunNumber: true,
    // #65–#75 carry only a projected run number (NEW option, see Adapter notes).
    requireHareOrTitle: true,
  },
  kennelCodes: ["demon-h3"],
},
```
No kennel or alias changes (the optional description above aside).

## Adapter notes
**⚠️ Claude Code: verify before writing real code.** The sketches below are illustrative. Check names against
`src/adapters/google-sheets/adapter.ts` as it stands.

1. **Year-less `M/D` dates: `yearlessWeekday?: number` (0 = Sunday … 6 = Saturday).**
   - Today `parseDate` needs three numeric parts. `inferYearForMonthDay` (nearest year, 30-day grace) is the wrong
     tool here: on 2026-12-18 it would put #1 `11/17` on **2027-11-17**.
   - Rule: when the config sets `yearlessWeekday` and the cell is `M/D` (two numeric parts), pick the one year in
     `[today.year − 3, today.year + 1]` where M/D falls on that weekday.
   - That year is always unique. A date's weekday moves 1 day a year (2 in a leap year), so over five
     consecutive years it moves at most 5 days and never comes back to the same weekday.
   - No match → skip the row, and record a parse error so it doesn't disappear silently.
   - This is stateless, needs no row order, and matches what the kennel's own site does (`trailWeekday`).
   - Rejected alternative: rolling the year when the month drops, anchored on a start year. It needs a hand-set
     anchor and breaks if rows are re-sorted.
   - Thread the option through `processRows` → `parseDate(dateCell, today, { dayFirst, yearlessWeekday })`.
     Keep S3776 ≤ 15 with a helper `parseYearlessByWeekday(month, day, weekday, today)`.
   - Tests: `11/17` → 2025-11-17, `1/4` → 2027-01-04, `12/7` → 2026-12-07 (today 2026-12-18), `2/30` → null,
     `11/19` (never a Monday in 2023–2027) → null. Note `11/18` is *not* a safe null case: 2024-11-18 was a Monday.
2. **`requireHareOrTitle?: boolean`:** skip a row whose hares cell and title cell are both empty or placeholder
   (after `stripPlaceholder`). Without it, #65–#75 (2027-02-15 → 04-26) become bare "DeMon Trail #N" events.
   Their run numbers are projected counters (the 12/22 week shows numbering skips cancelled weeks). They would
   also stamp themselves onto calendar events at those dates once the calendar posts them. `skipUnplannedRows`
   doesn't cover this: it only drops rows with neither a run number nor a hare.
   *Alternative if you'd rather not add an option:* `scrapeDays` can't help (the window is symmetric). Leave the
   rows in and accept the slots. Owner call; this handoff recommends skipping.
3. **`(Tentative)`:** #62's hare cell is "Never Forget (Tentative)". Check whether `sanitizeHares` keeps the
   suffix. If it does, strip a trailing `\s*\(tentative\)` from sheet hares (the calendar's `titleHarePattern`
   already drops it).
4. **Fail-loud guard:** a CSV with a header but zero parsed rows should push an error, not return
   `events: []`/`errors: []`. That's exactly what the stock adapter does on this sheet today. Consider adding the
   guard to `fetchDirectCsv` generally, or at least for this source.
- `kennelPagesStopReason`: not used (single CSV).
- No `upcomingOnly`: the sheet keeps its past rows, and the calendar shields shared events in any case.

## Sibling sweep
- **(a) included:** none; the sheet carries only DeMon runs.
- **(b) excluded:** the moon hashes on DeMon's calendar (Buck / Sturgeon / Luteal Moon) aren't on the sheet;
  the calendar source already covers them.
- **(c) follow-up:** the site's `config.js` names a second public calendar, `specialEventsCalendarId`
  `f1c06faf2c1bc8558016ffafd0ffb808673420f51491c1f2b113b018e9cefea7@group.calendar.google.com`
  (`X-WR-CALNAME: DeMon H3 - Other Events`, iCal 200 `text/calendar`). It isn't in `sources.ts`.
  It holds 2 events: "The Last Full Moon Hash of 2026" (2026-12-23 23:00Z) and "Weekend Hashy Opportunity"
  (2027-02-19 → 02-22, "Details forthcumming..."). **Which kennel the full-moon hashes belong to is
  unverified** (a Detroit full-moon series, or DeMon events). Not added here.
- Secret note: `demonh3.com/assets/js/config.js` contains a browser Google API key (referrer-restricted per its comment).
  It wasn't used and isn't reproduced here. Use the project's own key.

## Deep-dive checklist (nothing deferred)
- [x] logo (live, unchanged)  [x] foundedYear (2025)  [x] socials (none for DeMon besides Strava; no field)
  [x] schedule (Mon 18:30 weekly)  [x] hashCash ($5)
- [x] description (optional enrichment)  [x] source live-verified (CSV 200 text/csv)  [x] history depth (single tab, #1→#75)
- [x] coord sanity (no coords)  [x] end times (none)  [x] kennelCode collision-checked (unchanged)  [x] kennelCodes set

## Implementation gotchas
- `skipRows: 1` is right: `processRows` treats the post-splice row 0 as the header (see the PSH3 / Rain City
  comments, #2202). `skipRows: 2` would drop run #1.
- Tests: `vi.spyOn(globalThis, "fetch")` accumulates calls across `it()` blocks; add `beforeEach(vi.restoreAllMocks)`.
- Sonar: `Number.parseInt(s, 10)`, no negated ternaries, keep the new regex trivial (`/^(\d{1,2})\/(\d{1,2})$/`).
- `friendlyKennelName("DeMon", …)`: the shortName is 5 characters, so the function returns it as is ("DeMon"). Fine.
- Hare cells are nicknames; there's no PII in the sheet (checked: no `@`, no phone-number patterns).

---

_Implementation directive is at the top of this file (**▶ FOR CLAUDE CODE**). The whole file is the brief._
