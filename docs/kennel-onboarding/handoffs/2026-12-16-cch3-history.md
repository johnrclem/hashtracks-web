# Onboarding Handoff — Charm City H3 (cch3, Baltimore MD) history backfill, 192 events (2013–2023) — 2026-12-16

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `cch3` (page slug `charm-city-h3`). No new kennel, alias, region, source, adapter or migration. Put `Closes #3330` in the PR body.
> 1. Branch off a clean `main`: `onboard/cch3-history-20261216`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-16-cch3-history.data.json` to `scripts/data/cch3-archive-2013-2023.json` (a plain array of 192 rows).
> 3. Add the loader `scripts/backfill-cch3-archive.ts` (below). `scripts/backfill-cch3-history.ts` already exists (PR #978, the iCal load from 2023-05-12 on). **Don't overwrite it.**
> 4. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 5. Dry-run. Expect `Total parsed: 192`, 2013-05-17 → 2023-04-22, 0 skipped.
> 6. Query prod read-only for `cch3` events before 2023-05-12. Expect none. **DO NOT apply or seed.**
> 7. Check geocoding: 91 rows carry a street address in `locationStreet`; for rows with only a venue name, append ", Baltimore, MD" to any that land outside the area.
   ⚠️ **Check titles.** Titles follow the live iCal adapter (`parseICalSummary`: the theme after a colon, else the full summary). Bare "Trail #92" rows leave `title` undefined so merge writes its default. Spot-check both against existing rows on the kennel page.
> 8. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`.
> 9. **After the owner applies:** check `blocked=0` and spot-check https://www.hashtracks.xyz/kennels/charm-city-h3 (oldest event 2013-05-17).
>
> **Smaller option, if the owner prefers not to load from Facebook:** drop the 72 rows whose `sourceUrl` is on facebook.com, leaving 120 website rows. That loses almost all of Sept 2020 – April 2023.

## Summary
- Type: **history backfill** (issue #3330, `historical-events-gap`)
- Adapter: none. Frozen JSON + a ~30-line loader.
- Built from three reads: the live website, Facebook past events, and Internet Archive copies of event pages since removed.
- One-line: the kennel website has a page per past event back to Feb 2016, and its Facebook page lists past events back to May 2013. The iCal feed HashTracks scrapes carries neither.

## Dedup result
- Kennel live: `cch3` in `prisma/seed-data/kennels.ts`. Sources: "Charm City H3 iCal Feed" (`ICAL_FEED`) and "Charm City H3 Facebook Hosted Events" (`upcomingOnly`, `includePastEvents`).
- Prod overlap: the kennel page (curl 200, 2026-12-16) has no date before **2023-05-12**. Every row here is older. ⚠️ The database was not queried (step 6).
- Earlier delivery: PR #978 loaded the iCal history (#942). No `handoffs/*cch3*` and no `scripts/data/*cch3*`.

## Live source verification ✅
- **Website event pages:** `https://charmcityh3.com/wp-sitemap-posts-ai1ec_event-1.xml` (curl 200) lists **258** events; all 258 pages returned 200. Each has `dt-start`, title, venue, cost, contact and description in server-rendered HTML. 146 are dated before 2023-05-12.
- **Why not the iCal feed:** it returned 95 events, the same total #942 saw, with only 2 left from 2023, so it looks like a rolling window. Asking the exporter for one old post (`&ai1ec_post_ids=86`) returns an empty calendar.
- **Facebook:** `https://www.facebook.com/CharmCityH3/past_hosted_events`, read in the built-in browser **with the existing signed-in session**. 223 events loaded, May 2013 to Dec 2026 (the issue saw "228 past events"). All 129 rows copied from before 2023-05-12 were hash-checked against the page.
- **Internet Archive:** 107 captures of event pages that are gone or reused. Used only to fill time, venue, hares and cost on Facebook-only rows with the same date (41 rows), and to confirm four run numbers: #217 (2021-08-27), #219 (2021-10-16), #233 (2022-05-14), #247 (2023-02-10). Capture URLs are `https://web.archive.org/web/2/https://charmcityh3.com/event/<slug>`.
- **Cross-check:** 49 website rows fall on the same date as a Facebook event. Website values are kept. Every website row's `dt-start` date matches the date in its page title.

| Field | n filled / 192 | Notes |
|---|---|---|
| `title` | 175 | parsed as the live adapter does; bare "Trail #N" left undefined |
| `runNumber` | 149 | integers only; `#99.9`, `#139.5`, `#145.5` stay in the title |
| `startTime` | 161 | midnight placeholders dropped |
| `location` | 128 | venue name; private homes and most bare addresses dropped |
| `locationStreet` | 91 | website address under a named venue |
| `hares` | 94 | `Hares:` line, else the event's Contact name; phone numbers removed |
| `cost` | 77 | `$` added to bare amounts |
| `endTime` / coords / `description` | 0 | end times are mostly default durations (98 of 258 pages are exactly 4 h). Some pages carry coordinates; not loaded |

Rows by source: 71 website only, 49 website (matched on Facebook), 72 Facebook only.

**Inclusion rule:** every trail or kennel pub crawl on the kennel's own event lists. Held out: meetings, drinking practices, beer checks, parties and campouts with no trail number, other kennels' events, non-hash outings, placeholders.

## Caveats
- **Scheduled, not proven run.** Both sources are event announcements, as the live iCal feed is.
- **Not reachable:** runs #1–#25 (2011 to May 2013; Half-Mind gives the first hash as 2011-05-26). Coverage is thin for 2014 (5 rows) and 2015 (1 row).
- **2022-05-14 is #233**, from the archived copy of the event (between #232 and #235). The live site titles it "Trail #214"; the loaded title leaves that number out.
- **One run number removed:** 2021-07-24 is titled #214, already used on 07-03.
- **Reused website posts.** An annual event such as "12 Bars of Christmas" reuses one page, which shows one date. Facebook covers some of the other years. Archived pages also show dates that are on neither the site nor Facebook. None were added; three of them name hares and are listed under **Held out**, for the owner to decide.
- **Hare names** are hash names or "Just <first name>", some crude. They are as published.
- The 2017-01-15 row is a joint BAH3 #1520 / CCH3 trail; its run number is left empty.

## Reconcile safety
The newest row is April 2023, far older than the iCal adapter's 90-day lookback, so no scrape can cancel these rows. No source config change.

## Ready-to-paste loader
Modelled on `scripts/backfill-zh4-history.ts`. ⚠️ Check the imports against the current files.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/cch3-archive-2013-2023.json";

const EXPECTED_ROWS = 192;

runBackfillScript({
  sourceName: "Charm City H3 iCal Feed",
  kennelTimezone: "America/New_York",
  label: "Loading frozen Charm City H3 (cch3) 2013-2023 archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`cch3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Kennel metadata
Nothing to change.

## Held out (not loaded)
See the inclusion rule above. The March–August 2020 website slots (mostly "NEED HARE") had their numbers reused by later real trails.

| Date | Title | Why |
|---|---|---|
| 2013-08-29 | The Triple D Unsanctioned Pay-As-You-Go Birthday Pub Crawl #4 | unsanctioned pub crawl, not a kennel run |
| 2014-02-03 | MM Interest happy hour | meeting/happy hour |
| 2016-04-30 | OFH3 Beach Weekend | other kennel weekend |
| 2016-09-02 | Trail # 109 | placeholder titled "Trail # 109" with "NEED HARES"; #109 is the 09-09 trail |
| 2016-09-23 | BAH3 Campout | other kennel campout |
| 2016-10-13 | Rocky Horror Picture Show | film night, not a run |
| 2016-10-14 | Trail #112 – Haunted Happy Hour | "Haunted Happy Hour", social (number clashes with the 10-30 trail) |
| 2016-10-15 | Baltimore Marathon Beer Check | beer check |
| 2016-10-23 | Last Day of the Renn Faire | social outing |
| 2016-12-28 | 12 Bars of Christmas | placeholder page (00:00 on a Wednesday, no venue) |
| 2017-08-27 | Zombie Planning Brunch! | planning meeting |
| 2017-11-05 | Fat Boy Brunch | brunch |
| 2017-11-26 | BAH3 Trail – Thanksgiving leftovers hash | BAH3 trail |
| 2017-12-01 | Trail | bare placeholder titled "Trail" |
| 2018-03-17 | BAH3 Green Dress Run | other kennel event |
| 2018-10-05 | BLT | title only, no venue or details |
| 2018-10-20 | Bmore Marathon Beer Check | beer check |
| 2020-03-27 | Trail#191 – NEED HARE!!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-04-10 | Trail#192 – NEED HARE!!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-04-24 | Trail#193 – NEED HARE!!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-05-15 | Trail#194 – NEED HARE!!! -Preakness Trail and Party at Down Under’s House | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-05-29 | Trail#195 – NEED HARE!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-06-13 | Trail#196 – NEED HARE!! – Tour Du Hash Saturday Afternoon | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-06-26 | Trail#197 – NEED HARE!!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-07-10 | Trail#198 – The Light Rail Trail | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-07-24 | Trail#199 – NEED HARE!!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-08-07 | Trail#200 – NEED HARE!!! | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2020-08-21 | Trail#201 – Front Load Her | 2020 shutdown placeholder slot; its number is reused by a later real trail |
| 2021-03-06 | Jagged is Leaving us | farewell party |
| 2021-11-26 | Charm City H3 Goes to Baltimore Bike Party! | bike party |
| 2022-05-13 | Drinking Practice | drinking practice |
| 2022-10-15 | Charm City H3 Haunted House Night! | social outing |
| 2023-01-05 | Drinking Practice: National Bird Day | drinking practice |

### Seen only in archived captures (not loaded)
These have named hares, but are on neither the live site nor the Facebook list, which covers the period. They may have been cancelled or moved; nothing shows which.

| Date | Archived title | Archived slug |
|---|---|---|
| 2021-08-06 | Trail #216 B*tch Pleaser's Birthday Teaser | `btch-pleaser-special-live-event` |
| 2022-07-09 | CCH3 #237- | `cch3-237` |
| 2022-08-27 | Charm City H3 Trail #239: A Don't Have One Birthday Roast | `cch3-trail-240-little-sister-facial-profile-whinny-little-b` |

## Provenance of rows filled from the Internet Archive
Their `sourceUrl` is the Facebook event; time, venue, hares or cost came from this archived page.

| Date | Archived slug |
|---|---|
| 2020-12-04 | `trail-201-2nd-anal-miracle-on-34th-street-iso-trail` |
| 2020-12-19 | `trail-202-a-dundalk-christmas-featuring-facial-profiling-and-guests` |
| 2021-01-02 | `trail-202-unleash-the-furry-and-choosy-mom-choose-dck` |
| 2021-01-23 | `trai-203-bambis-bitch-and-daddys-little-screamer` |
| 2021-04-24 | `trail-209-hares-needed` |
| 2021-05-08 | `cch3-trail-210-a-moist-trail` |
| 2021-05-21 | `trail-211-basic-bitch-prelube-preakness-edition` |
| 2021-06-11 | `scavengar-hunt-paterson-park` |
| 2021-06-18 | `bacon-jr-heave-burger-and-brown-shugga-trail` |
| 2021-07-03 | `lickitys-light-rail-extravaganza` |
| 2021-07-24 | `12-car-bars-of-christmas-summer-edition` |
| 2021-08-27 | `trail-217-tour-du-hash-rocky-horror-in-charm-city` |
| 2021-09-06 | `trail-218-labour-day-special-staring-spewart-little` |
| 2021-10-16 | `trail-219-canadian-thanksgiving-the-real-thanksgiving` |
| 2021-10-22 | `trail-220-lickity-splitz-down-the-pole` |
| 2021-11-12 | `trail-221` |
| 2021-12-11 | `trail-anal-12-bars-of-christmas-winter-edition` |
| 2021-12-17 | `trail-223-anal-miracle-on-36th-street-lights-trail` |
| 2022-01-07 | `trail-unleash-the-furry-choosy-moms-choose-dk` |
| 2022-01-22 | `trail-225-bambis-bitch` |
| 2022-01-29 | `trail-226-old-fisheye` |
| 2022-02-05 | `trail-226-spewie-tramp` |
| 2022-03-11 | `trail-prelude-green-dress` |
| 2022-04-01 | `trail-just-andrianna` |
| 2022-04-30 | `cch3-trail-232-hashers-not-trashers` |
| 2022-06-11 | `cch3-234-tour-du-hash-cch3-style` |
| 2022-06-25 | `cch3-235` |
| 2022-07-01 | `cch3-236-ocan-of-beer-canada-day-bar-crawl` |
| 2022-07-23 | `cch3-trail-237-lickity-splitz-down-the-pole` |
| 2022-08-06 | `cch3-trail-238-a-justs-trail` |
| 2022-10-01 | `charm-city-trail-thats-a-whore-a-my-big-fat-greek-orgy` |
| 2022-11-04 | `cch3-trail-241-freaky-friday` |
| 2022-11-19 | `cch3-trail-242` |
| 2022-12-17 | `cch3-trail-3-for-1-night-agm-full-moon-12-bars-of-christmas` |
| 2023-01-13 | `cch3-trail-244-choosy-furry` |
| 2023-01-27 | `cch3-trail-245-whorgy-cake-trail` |
| 2023-02-03 | `cch3-trail-246-facial-profiling` |
| 2023-02-10 | `cch3-trail-247-bambis-bbq` |
| 2023-02-17 | `cch3-trail-248-muffin-man-and-dho` |
| 2023-03-04 | `cch3-249-facial-goat` |
| 2023-04-07 | `cch3-trail-april-7th` |
