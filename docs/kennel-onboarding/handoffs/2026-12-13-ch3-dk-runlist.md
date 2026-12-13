# Onboarding Handoff — CH3 (Copenhagen, Denmark) website Runlist source-add + 609-run history — 2026-12-13

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> Source-add and history load for the **live** kennel `ch3-dk`. No new kennel, alias, region or profile change.
> Put `Closes #3303` in the PR body. Read **Decisions** first.
> 1. Branch off a clean `main`: `onboard/ch3-dk-runlist-20261213`. Check whether PRs #3539 and #3540 have merged;
>    both touch the Copenhagen calendar (CH4 only). They don't conflict with this work, but rebase on them.
> 2. Add the adapter (`src/adapters/html-scraper/ch3-dk.ts` + test), its registry route and the `Source` row below.
> 3. Copy `docs/kennel-onboarding/handoffs/2026-12-13-ch3-dk-runlist.data.json` to `scripts/data/ch3-dk-history.json`.
> 4. Add a data migration for the 25 `runNumberCorrections`, and a loader
>    `scripts/backfill-ch3-dk-runlist-history.ts` for `create` + `enrich` (see **Historical backfill**).
> 5. **Live-verify the adapter directly** (no DB write) per `.claude/rules/live-verification.md`. On 2026-12-13 the
>    page had 33 entries, **6 of them CH3**. **DO NOT run `npx prisma db seed` here.**
> 6. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 7. Open a PR with the live-verification output and the dry runs.
> 8. **Post-merge runbook (separate step), in this order:**
>    - `git checkout main && git pull`; confirm each file landed (`git log -1 -- <path>`).
>    - The migration deploys (number corrections) **before** the loader runs.
>    - `eval "$(fnm env)" && fnm use 24`, then `npx prisma db seed`.
>    - Scrape "Copenhagen H3 Runlist" from `/admin/sources`.
>    - Dry-run, then apply the loader with `BACKFILL_APPLY=1`.
>    - Spot-check https://www.hashtracks.xyz/kennels/ch3 against **Expected result**.

## Summary
- Type: **source-add** + history backfill
- Adapter: `HTML_SCRAPER`, **new** small adapter (not config-only)
- Effort estimate: ~100–130 LoC adapter + ~100 LoC tests, 1 registry line, 1 seed row, a ~50-line loader, 1 data migration
- One-line: the kennel's own site has every CH3 run since March 2003. HashTracks starts in May 2012, so about 570 runs
  are missing, plus 36 later ones the calendar skipped.
- **Where the value is:** mostly the history. Going forward the calendar already lists the same runs, so the new source
  fills blank hares and covers the few runs a year the calendar omits.

## Dedup result
- Kennel: live at `/kennels/ch3` (the slug is the shortName's), read 2026-12-13: Upcoming 8, **Past 907**. Seeded at `prisma/seed-data/kennels.ts:4422`.
- Existing source: "Copenhagen H3 Google Calendar" (`sources.ts`, trust 7, feeds `ch3-dk`, `ch4-dk`, `rdh3`). Working; keep it.
- `ch3.dk` as a source: none. `scripts/backfill-ch3-copenhagen-history.ts` is a calendar backfill (2012 onward), not this site.
- No earlier handoff for `ch3-dk` (`2026-06-27-ch3-ae.md` is Creek H3, Dubai).
- Related: merged PR #3412 filled 308 CH3 hares from calendar titles. The `enrich` rows below are the ones the calendar can't supply.

## Decisions
**1. Trust 6, below the calendar's 7 (fill blanks only).** Compared on the 68 dates both list from 2025-12-13 on:

| Field | Better side | Evidence |
|---|---|---|
| Venue | Calendar | full street address on most rows; the Runlist says "Gentofte station" |
| Description | about equal | same text, small edits |
| Hares | Runlist | 8 runs with a named hare on the Runlist and none on the calendar |
| Run number | Runlist | see Decision 2 |
| Start time | Runlist | 2026-10-24, 10-31, 11-07 and 11-14 say 14:30 on the Runlist and 14:00 on the calendar. The kennel's Meetup also says 14:30 for the last three (10-24 isn't in its list) |

At trust 8 the Runlist would own every CH3 event, and later **venue or time changes on the calendar would stop
applying** (`merge.ts` lets a lower-trust source fill blanks only). At 7 the two would overwrite each other. Trust 6
also matches the existing "Copenhagen Howling H3 Runsheet".

**2. Correct wrong run numbers with a migration, not with trust.** On **25 dates** both sides have a number and they
differ. In all 25 the Runlist's number fits the runs before and after it, and the calendar's does not. Examples:
2023-10-14 calendar 2751, Runlist 2571 (between 2570 and 2572); 2026-12-26 calendar 2679, Runlist 2769 (between 2768
and 2770, the case in #3303). An unchanged calendar entry keeps its fingerprint, so a plain re-scrape should not undo a fix.
Two limits, both from reading `merge.ts`:
- **The 2026-12-26 fix may revert.** Its hare is still TBA, so someone will probably edit that calendar entry. The edit
  changes the fingerprint, and the trust-7 update would write 2679 back. Re-check it after the run, or ask the kennel to
  fix the typo at the source.
- **Future typos stay.** At trust 6 the Runlist never changes a number that is already set. If the owner wants that fixed
  going forward, use `Refs #3303` instead of `Closes`.

**3. The source feeds `ch3-dk` only.** The page also lists CH4 and RDH3. Leave both out:
- **CH4:** `https://ch4.dk/` (already a source) lists the same runs, #375 to #389 (2026-11-27 → 2028-01-14), with better venues.
- **RDH3:** the calendar has two events per date (Walkers 10:00, Runners 11:00). A single Runlist row with no start time
  (RDH3 146 onward) could match neither and create a third.

**4. CH4 history is not in this handoff.** It belongs to #3498. For whoever takes that issue: this archive also has
**138** CH4 rows before the calendar's first one (#65 onward, 2001-01-09) and **44** later ones with no same-date calendar row, all with full ISO dates. That
solves #3498's "some early rows have no year" problem, and #65–#81 are older than anything #3498 lists.

## Live source verification ✅
- Forward page: `https://ch3.dk/?Runlist` — HTTP 200, `text/html; charset=utf-8`, server-rendered (CMSimple, custom
  `Ch3Runlist` plugin). 22 KB.
- Archive page: `https://ch3.dk/?Runlist___Runlist_since_2003` — HTTP 200, 1.6 MB, one page, no pagination.
- The response has `vary: x-is-ai-bot`. The repo's own `fetchHTMLPage` was run against both URLs and got the full body
  (33 and 2,037 `<b>` tags in `div.Ch3Runlist`), so the adapter's user agent is fine. `robots.txt` is a 404.
- DNS: `ch3.dk` NOERROR, 46.30.215.90.
- Parity: forward page 33 entries, 33 parsed. Of the 6 CH3 entries, all 6 dates are on the calendar too.
- Verbatim CH3 entries:

| Heading | Time | Hare | Location |
|---|---|---|---|
| `2026-12-19 CH3 2767` | `14:30 (Saturday)` | `Stains the Sheets` | `Gentofte station` |
| `2026-12-24 CH3 2768` | `10:00 (Thursday)` | `Old Bailey` | `Kongens Nytorv` |
| `2026-12-26 CH3 2769` | `14:30 (Saturday)` | `TBA` | `Charlottenlund Station` |
| `2027-01-01 CH3 2770` | `13:00 (Friday)` | `The 2027 MisManagement` | `Peter Liep's House` |
| `2027-01-02 CH3 2771` | `14:30 (Saturday)` | `Calapso and Codpiece` | `Islev Station` |
| `2027-02-27 CH3 28xx - Palindrome hash` | `14:30 (Saturday)` | (blank) | `TBA` |

### Markup (verbatim; use it for the fixture)
```html
<div class="Ch3Runlist"><b>2026-12-13 RDH3 142</b><br>
...
<p><b>2026-12-19 CH3 2767</b><br>
Time:<br>&nbsp;&nbsp;14:30 (Saturday)<br>
Hare:<br>&nbsp;&nbsp;Stains the Sheets<br>
Location:<br>&nbsp;&nbsp;Gentofte station
<br>(<a href="http://maps.google.dk/maps?q=Gentofte+station">Google</a>)
<br>(<a href="https://www.rejseplan.dk/?language=en_en&Z=Gentofte%20St.&timeSel=arrive&date=19.12.2026&time=14:15">Rejseplanen</a>)
<br>Make sure to park where it's free parking if you arrive by car.
<br><a href="http://www.google.com/calendar/event?action=TEMPLATE&text=CH3 2767&location=Gentofte station&dates=20261219T123000Z/20261219T143000Z&details=Make sure to park where it's free parking if you arrive by car.&sprop=website:ch3.dk">
<img src=./plugins/Ch3Runlist/google.gif></a>
```
An entry with no details is emitted differently. There is no `<p>` before the **next** entry:
```html
<p><b>2027-04-11 RDH3 146</b><br><xmp>?</xmp><b>2027-04-23 CH4 380 (Full moon)</b><br>
Time:<br>&nbsp;&nbsp;20:00 (Friday)<br>
```

### Page quirks (each seen in the data)
- **Split on the dated `<b>` heading, not on `<p>`.** Splitting on `<p>` gives RDH3 146 the CH4 run's time and venue.
- **Ignore the `dates=` value in the Google link.** It always uses UTC+2, so it is an hour off in winter, and its end
  time is always start + 2 h. Read the `Time:` label. There is no real end time.
- **Time formats:** `14:30`, `14.30`, `1430`, and prose ("Can be run from Saturday 12:00 to Sunday 18:00", "Walkers
  10:00, Runners 11:00"). Take a clean leading time only; leave prose undefined.
- **Placeholders:** `TBA` (hare and location), `Live Hare`, `x`. `28xx` is not a run number.
- **Location can hold HTML:** `<b>New starting point:</b> Kongens Nytorv Metro station …` (2026-10-24).
- **Other headings on the archive page:** `Aarhus H3 2180`, `CRH3 1` (the 2020 lockdown hash), `DHL 5x5km`, `CH3 Christmas Party`.
  Skip anything that is not `CH3 <number>` or `CH3 <nn>xx`. Never default an unknown heading to `ch3-dk`.

### Field-fill (6 forward CH3 rows / 609 history rows)
| Field | Forward | History | Plan |
|---|---|---|---|
| `date` | 6 / 6 | 609 / 609 | ISO in the heading |
| `runNumber` | 5 / 6 | 609 / 609 | digits after `CH3` |
| `title` | 1 / 6 | 23 / 609 | only a real theme ("Palindrome hash"); otherwise undefined |
| `startTime` | 6 / 6 | 597 / 609 | `Time:` label |
| `endTime` | 0 | 0 | not in source |
| `hares` | 4 / 6 | 575 / 609 | `Hare:` label, minus placeholders |
| `location` | 5 / 6 | 608 / 609 | `Location:` label, minus placeholders |
| `locationStreet`, `cost`, `trailLengthText`, coords | 0 | 0 | not separate fields on the page |
| `locationUrl` | not emitted | not emitted | only a Maps text search; merge can geocode the venue text |
| `description` | 6 / 6 | 222 / 609 | note after the links |

- Coord sanity: no coordinate fields. End times: none.

## Kennel metadata
Already complete in the seed: founded 1980, website, Facebook group, Instagram, email, hash cash, seasonal schedule.
Not re-verified in this run except the live page read above. `logoUrl` is unset in the seed. **No logo found:** the
ch3.dk home page has only photos and template icons. The kennel's Facebook and Instagram were not opened.
The Meetup named in #3303 (`runcph`, 721 past events) was opened logged out: the 10 runs it shows are dated like the calendar's
but have promotional titles and no run numbers, and it also carries RDH3 runs. Nothing to add as a source. Siblings: see Decision 3. The site's Calendar page also embeds a second Google calendar (an ID ending in
`ulfh4tql8@group.calendar.google.com`). It was not opened.

## Ready-to-paste seed
```ts
// prisma/seed-data/sources.ts, right after "Copenhagen H3 Google Calendar"
{
  // Kennel website runlist (#3303). Trust 6, below the GCal feed at 7: it only fills blanks
  // (mostly hares) and adds CH3 runs the calendar skipped. The calendar keeps the fuller
  // venues and later changes. CH4 and RDH3 entries on the page are skipped on purpose.
  name: "Copenhagen H3 Runlist",
  url: "https://ch3.dk/?Runlist",
  type: "HTML_SCRAPER" as const,
  trustLevel: 6,
  scrapeFreq: "daily",
  scrapeDays: 365,
  // The page lists only today onward, so past runs age off it.
  config: { upcomingOnly: true },
  kennelCodes: ["ch3-dk"],
},
```
`kennels.ts` and `aliases.ts`: no change.

## Adapter notes
Model on `src/adapters/html-scraper/ch4-dk.ts` (same city, same trust level, same placeholder handling). Registry:

```ts
{ pattern: onHost("ch3.dk"), name: "Ch3DkAdapter", factory: () => new Ch3DkAdapter() },
```

Parsing plan (illustrative):
1. `fetchHTMLPage(source.url)`, then take the inner HTML of `div.Ch3Runlist`.
2. Walk the `<b>` tags whose text starts with `YYYY-MM-DD `. Each entry runs to the next such tag.
3. Keep headings matching `CH3 <3–4 digits>` or `CH3 <digits>xx`; skip the rest silently.
4. Read `Time:`, `Hare:` and `Location:` as the text of the line after each label.
5. The note is the text after the link lines and before the Google Calendar link.
6. Emit `kennelTags: ["ch3-dk"]`, `sourceUrl: "https://ch3.dk/?Runlist"`, and only the fields found. Use
   `undefined`, never `null`, for a missing value.
7. `filterEventsByWindow(parsed, options?.days ?? 365)` or `buildDateWindow`, as `ch4-dk.ts` does.

How rows merge (read in `merge.ts`, not run against the DB):
- One event that day → matched, whatever its run number.
- A run and a party on one day → the row lands on the run through its unique run number, then start time. So always
  emit `runNumber` and `startTime` when the page has them.
- **Known edge:** a run-plus-party day where the calendar number is also a typo matches nothing, and a duplicate run is
  created. It is rare; none is in the current forward window.
- The page has no `cost` field, so this source can't repeat #3302 (a party price on the run).

Guards:
- No `div.Ch3Runlist`, or no dated heading at all → an error and no events.
- Headings found but no CH3 among them → an error too; CH3 runs weekly, so that means the markup changed.

Cheerio parses `<xmp>` and closes the `<p>` early, so test against the verbatim snippet above, not a tidied one.

**⚠️ Verify against the current types before writing code:** `RawEventData` field names (`kennelTags` is `string[]`),
`fetchHTMLPage` / `isPlaceholder` / `normalizeHaresField` in `src/adapters/utils.ts`, and `onHost` in `host-matcher.ts`.

Tests: a normal row (2767), `TBA` hare (2769), `28xx` with a theme, the `<xmp>?</xmp>` variant (the next entry keeps its
own fields), CH4 / RDH3 / `Aarhus H3 2180` skipped, `14.30` and prose times, HTML in the location, an empty page.

## Historical backfill
Data: `2026-12-13-ch3-dk-runlist.data.json` (three arrays). It was extracted from the archive page and compared with a
replay of the live calendar source using `main`'s config (5,500 days, 1,338 events, 908 of them CH3 and past). **Prod was not queried.**
The live page shows 907 past runs, one fewer than that replay.

| Array | Rows | What it is |
|---|---|---|
| `create` | **609** | 573 runs before the calendar starts (1999-02-11 → 2012-04-30) + 36 later runs it lacks (2012-06-11 → 2024-09-09) |
| `enrich` | **221** | runs the calendar has, with a blank this page fills: 193 hares, 37 run numbers, 13 locations |
| `runNumberCorrections` | **25** | `date`, `calendarRunNumber`, `correctRunNumber`, `calendarTitle` |

**Coverage:** continuous from 2003-03-15 (#1314) to 2012-04-30, except #1351, which is not on the page. Before that only the
five 11 February Gispert Memorial runs are listed (1999–2003).

**Migration (`runNumberCorrections`)**
- Match on kennel `ch3-dk` + date + the old `calendarRunNumber`, so a re-run or a later edit changes nothing.
- Change `runNumber`, and the number inside the title when the title still contains the old one.
- Optional, same migration: set 2026-10-31, 11-07 and 11-14 from 14:00 to 14:30, with `dateUtc` to match (see Decision 1).
- 2022-12-03 / 12-10 and the June 2024 rows are chains (2614→2615, 2615→2616 …). Keying on date as well as number keeps them safe.

**Loader (`create` + `enrich`)**
- Use `runBackfillScript`, as in `scripts/backfill-zh4-history.ts`, with `sourceName: "Copenhagen H3 Runlist"` and
  `kennelTimezone: "Europe/Copenhagen"`. Throw unless the counts are 609 and 221.
- The runner calls `processRawEvents` with `createOnly: false`, so a date that already has an event goes through the
  normal fill-blanks branch (read in the code). If the dry run disagrees, use a guarded fill-empty migration like PR #3412's.
- `enrich` rows carry only date, kennel, the blank field(s) and, when it is safe, the run number. At trust 6 merge fills blanks only.
- **The dry run must show:** every `create` date has no CH3 event in prod, and every `enrich` date has **exactly one**.
  Drop any row that fails. The shared helper's dry run does not check this, so add the query.
  After applying, confirm no title changed on an `enrich` date.
- Two filled numbers disagree with the calendar's title text: 2021-07-05 gets 2433 ("Run 2432") and 2021-07-12 gets 2434
  ("Run 2433"). The Runlist's numbers are the ones that fit the sequence, and 2021-06-28 is already 2432.
- 2021-03-13 → 2021-04-17: the calendar stored the Friday *"Circle for CH3 #2416"* as the run. The real trails were the
  Saturdays before, and they are in `create`. #2416–#2421 will therefore appear twice, a week apart. Recommended: leave the circle
  events and clear their run numbers in the same migration.

**Curated values (everything else is as the page has it)**
- `CH3 2018` on 2016-02-20 is loaded as **2118**; it sits between 2117 and 2119.
- **Dropped as duplicates with a wrong year:** 2003-09-13 #1416 and 2003-12-11 #1429. Both are repeated in 2004, where the numbers fit.
- **Dropped:** 3 "Virtual Circle" rows (January 2021), the 2006-10-21 #1548 "Parallel Run" (same number and day as the Bangkok run),
  and 30 headings without a plain run number (parties, camping, Oslo weekends, trash picking). One is a joint run,
  `CH3-RDH3 2154-0019` on 2016-09-11; the calendar already has that date for both kennels.
- **Danish letters restored.** The page itself has `?` for æ, ø and å in locations on about 90 rows from 2007–2011
  (`K?benhavn`). They were rebuilt from the same words spelled correctly elsewhere on the page, or by hand for about a dozen.
- 15 dates with two calendar events on one day were left out of `enrich`.
- One email address and one Zoom link with its meeting ID were removed. Theme titles that only repeat the venue were dropped.

**Validation run on the file:** 609 unique (date, number) pairs and no repeated number. Run numbers rise with the date except
#1500, the 2006 Gispert run, which the kennel held back for 11 February. Every weekday printed on the page matches its date. No `@` in the file.

## Expected result
- Past: about 907 + 609 = **1,516**, oldest 1999-02-11 #1057. Fewer if the dry run drops overlaps.
- 2026-12-26 shows #2769 instead of #2679.
- Upcoming count unchanged (all 6 forward dates already exist).

## ⚠️ Claude Code must confirm
- The overlap checks above, against prod.
- That a daily calendar re-scrape leaves the corrected 2026-12-26 number alone (Decision 2).
- The start time of 2026-10-24: 14:30 on the Runlist, 14:00 on the calendar, no third source.
- `friendlyKennelName("CH3", "Copenhagen Hash House Harriers")`. The check needs the Prisma client, which the research
  clone lacks. Untitled history runs will use it, while calendar runs show titles like `CH3 2767`.

## Deep-dive checklist
- [x] foundedYear, socials, schedule, hashCash, description (already in the seed)  [x] logo (none found on ch3.dk)
- [x] source live-verified with the repo's fetch helper  [x] history depth and pagination  [x] coords (none)  [x] end times (none)
- [x] kennelCode unchanged  [x] source guard set  [x] siblings checked
