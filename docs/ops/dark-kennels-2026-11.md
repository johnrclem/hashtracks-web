# Dark kennels: dispositions (WS5, Nov–Dec 2026)

Plan v3.3, WS5 and objective O7. Every kennel that went dark gets a recorded disposition. As many
as possible move back to live.

The data behind this page is `src/lib/scorecard/dark-kennels-2026-11.ts`. The weekly scorecard
counts the moves to live from it (`o7_dark_to_live`); the dispositions were finished in December. The table at the bottom was generated
from the same data on 2 Dec, and a test checks that every kennel appears here with its disposition.
Since then the Evidence column is kept here by hand as kennels are fixed; the data file's `note`
still holds the 2 Dec finding.

## The cohort

Read-only export from prod on 2 Dec 2026. A kennel is **dark** if it is visible, has no CONFIRMED
canonical event (real or schedule-only) in the next 60 days, and has had no real run in the last
60. The plan counted 95; the live list had **98**:

| Bucket | Kennels | Meaning |
|---|---|---|
| Stale source | 69 | At least one enabled source, but nothing from it in 60 days |
| No source | 29 | No enabled source |
| *Not in the cohort:* posting lag | 89 | Real run in the last 60 days, nothing posted ahead (10 spot-checked below) |
| *Not in the cohort:* projected only | 64 | Only schedule-only runs ahead; a follow-up, not WS5 |

"Real run" means a canonical event that is neither schedule-only nor a manual entry. The frozen
export (all 568 visible kennels with their sources and last scrape) is in the WS5 session notes.

## Dispositions

| Disposition | Kennels | What happens |
|---|---|---|
| Stopped, batch 1 | 15 (+ AUGH3) | `KennelConfirmation` STOPPED: the page and history stay, the kennel's own static schedule and its active schedule rules are switched off, and *Restart* in `/admin/kennels` undoes it |
| Stopped, batch 2 | 6 | Same, after a re-check in week 4. Silence of 12+ months is the main evidence, so these go separately |
| Listing-only, batch 1 | 20 | `Kennel.listingOnly`: noindex, out of the sitemap and the Hareline, shown in Travel only under "Other kennels near". Only for kennels with no run ever seen, since the nightly evidence refresh clears the flag once a real run appears |
| Fix source | 11 | The kennel runs and posts somewhere we already read or nearly read; each has an issue (Ladies H4 is fixed in the WS5 PR) |
| New source | 17 | The kennel runs, but we have no usable source; each has a `lane:coverage` issue |
| No action | 29 | The source was checked and holds every run the kennel posted; the kennel just hasn't posted anything newer. Recheck on 15 Jan 2027. Three turned out to have runs we missed (13 Dec): `n2h3`, `osaka-h3` and `bbch3` |
| Hidden | 0 | None of the 98 was created in error |

**Evidence rules.** The kennel's own page wins over Half-Mind. A Half-Mind "Alive and Verified"
counts as a sign of life, so a kennel with one is never stopped on silence alone. Half-Mind has no
listings in Asia or Czechia, so those kennels were checked on their own sites and on Harrier Central.

### Owner gate

Stopped and listing-only are prod writes. They go in two batches. Each batch goes to the owner as a
dry run with counts, waits for an OK, and is then applied by a reviewed migration that does in SQL
what `stopKennelFor` does (`src/lib/kennel-confirmations.ts`).

- **Batch 1** (week 3): 15 stopped + AUGH3, 20 listing-only.
- **Batch 2** (week 4): the 6 batch-2 stops, plus any no-action kennel that is still silent and
  any fix/new-source kennel whose issue finds it has stopped.

### Moving kennels back to live

| Kennel | Evidence of a coming run | Where |
|---|---|---|
| `lh4-hk` Hong Kong Ladies H4 | adapter returns 18 upcoming runs from #2895 | WS5 PR (enables the source) |
| `bkk-h3` Bangkok H3 | **live in prod 8 Dec**: post-deploy scrape (ScrapeLog `cmxe3yhzh000008jvogftdkny`) created 6 events; kennel page shows #2541 on 12 Dec | #3384 |
| `bhhb` Bangkok Bike Hash | **live in prod 8 Dec**: post-deploy scrape (ScrapeLog `cmxe3yjjh000d08jvdnoamegn`) created 30 events; kennel page shows #724 on 13 Dec | #3384 |
| `melbourne-full-moon` Melbourne Full Moon H3 | **live in prod 10 Dec**: post-deploy scrape (ScrapeLog `cmxi1b7y1000008icfgzd02yo`) created 44 events; kennel page shows #315 on 20 Dec. #3459 then added missed write-ups and the future-runs table: 90 events (Jan 2019 to Jun 2027) on 12 Dec | #3415, #3459 |
| `melbourne-city-h3` Melbourne City H3 | **live in prod 13 Dec**: post-deploy scrape (ScrapeLog `cmxm2n36b000008ij4xyj4x7f`) found 72 events, created 65 and updated 7; kennel page shows #175 on 17 Dec | #3537 |
| `cvilleh3` cHARLOTtesville H3 | **live in prod 9 Dec**: post-deploy scrape (ScrapeLog `cmxgd34oc000008l6y089w8gy`) found 66 events, created 51 and updated 15; kennel page shows the Dirty Santa practice on 20 Dec, then the Boozy Lights Walk on 22 Dec | #3389 |
| `snash-eh3` SNASH | **live in prod 9 Dec**: post-deploy scrape (ScrapeLog `cmxgjuxb3000008l4stbm838t`) created SNASH #293 and BASH #881; kennel page shows #293 on 15 Dec | #3405 |
| `fch3-co` Fort Collins H3 | **live in prod 13 Dec**: post-deploy scrape (ScrapeLog `cmxm9w5we000007kzdwo62u5w`) found 18 events, created 12 and updated 6; kennel page shows the "Mismanagement hash" on 19 Dec | #3591 |
| `sah3` San Antonio H3 | source live in prod 13 Dec, no coming run yet: post-deploy scrape (ScrapeLog `cmxm9w8t4001207kzq9b8hsum`) created 4 events, the latest on 12 Dec | #3591 |
| `n2h3` No Name H3 | its calendar lists #803 to #808 every Thursday from 17 Dec to 21 Jan, then #811 and #813, each with a named hare. Prod scrape 14 Dec (ScrapeLog `cmxnesyjh000008jw07v3w4by`): 60 found, 18 cancelled runs restored, 0 errors. The kennel page shows the next run as 17 Dec, with 8 upcoming | #3609 |
| `bbch3` Brum and Black Country H3 | no coming run posted yet. Its Meetup group adds #2 to #4 (to 6 Dec); it posts 10 to 22 days ahead and runs on the first Sunday, so the January run is due any day. Prod scrape 14 Dec (ScrapeLog `cmxnet2rf000p08jwybupvrtf`): 4 found, 3 added, 0 errors | #3609 |
| `osaka-h3` Osaka H3 | history only: its calendar adds #279 and #281 (13 Dec); nothing is posted after that. Prod scrape 14 Dec (ScrapeLog `cmxnet1sp000k08jwedriz9uz`): 6 found, 2 added, 0 errors | #3609 |
| `bnh3` Brazil Nuts H3 | none: Harrier Central has no future run on 7 Dec; #274–#279 (to 26 Nov) are past | #3241 |

Each one that moves gets a post-deploy scrape showing its events before it counts.

### AUGH3 (#3153)

AUGH3 was never dark: its static schedule projected a run every other Saturday. But no run has ever
been seen, Half-Mind lists it as Dead, and its Facebook Page shows no dated posts or events. The
default is **stopped** in batch 1. That disables the static schedule and its two rules, and hides the
six projected runs. The Facebook hosted-events source stays on, so a real run would show up and
clear the stop. Once #3153 is settled, #3152 (its profile bundle) closes.

## Posting-lag spot check

Ten of the 89 posting-lag kennels, chosen near the 60-day line or with a source that last returned
nothing, were checked against the kennel's own source on 2 Dec 2026:

| Kennel | Result |
|---|---|
| `ph3-sr`, `cernh3`, `beerh3`, `sh2b`, `shh3-cn`, `mh3-dxb` (Harrier Central) | OK: hashruns.org has no run newer than HashTracks has |
| `ich3` Iron City H3 | OK: last run #65 on 14 Nov 2026; its site lists none ahead |
| `soco-h3` SoCo H3 | OK: last run #20 on 16 Oct 2026 |
| `nawwh3` NAWW | **Defect, #3237**: HashNYC now labels its runs "New Amsterdamn #NNN", which route to nych3 (13 runs misfiled) |
| `och3` Old Coulsdon H3 | **Defect, #3238**: the year-less run list stores current runs a year early, so 6 and 14 Dec never appear |

## Kennels

Sorted by disposition, then region. "Last run" is the last real run on 2 Dec 2026.

| Kennel | Name | Region | Bucket | Last run | Disposition | Issue | Evidence (2 Dec 2026 unless dated) |
|---|---|---|---|---|---|---|---|
| `2ch3` | 2CH3 | Chicago, IL | stale source | 2023-04-22 | Stopped (batch 1) |  | No run on the Chicagoland Hash Calendar since 22 Apr 2023. |
| `lvh3-cin` | LVH3 | Cincinnati, OH | stale source | 2021-09-25 | Stopped (batch 1) |  | No run since 25 Sep 2021: its Facebook Page lists no events, its Google Calendar was disabled 5 Nov 2026 and its HashStats archive is paused. |
| `sch4bash` | Sin City Bike Hash | Cincinnati, OH | no source | 2020-08-15 | Stopped (batch 1) |  | No run since 15 Aug 2020 in its HashStats archive, its only source (paused 25 Nov 2026). |
| `cbh3-cc` | Coastal Bend H3 | Corpus Christi, TX | stale source | 2022-05-29 | Stopped (batch 1) |  | One run ever on the shared Corpus Christi calendar (29 May 2022) and none in the 4.5 years since. |
| `bdsmh3` | BDSMH3 | Hampton Roads, VA | no source | 2022-12-19 | Stopped (batch 1) |  | No run since 19 Dec 2022; its Meetup source listed nothing and was disabled 5 Nov 2026; Half-Mind: Dead. |
| `hoth3-humpin` | HOTH3 Humpin Hash | Killeen, TX | stale source | 2021-10-06 | Stopped (batch 1) |  | No Humpin' run on the shared Heart of Texas calendar since 6 Oct 2021; the main HOT H3 kennel is unaffected. |
| `slh3` | SLH3 | London | stale source | 2022-10-08 | Stopped (batch 1) |  | Its run list ends at #329, 8 Oct 2022; no run since. |
| `hvh3-ny` | HVH3 | New York | no source | 2024-11-02 | Stopped (batch 1) |  | No run since 2 Nov 2024; its Meetup group, the only source, listed nothing and was disabled 5 Nov 2026. |
| `columbia` | Columbia | New York City, NY | stale source | 2023-02-15 | Stopped (batch 1) |  | Listed under 'Dearly departed' on hashnyc.com/kennels; last run 15 Feb 2023. |
| `harriettes-nyc` | Harriettes | New York City, NY | stale source | 2024-10-01 | Stopped (batch 1) |  | Listed under 'Dearly departed' on hashnyc.com/kennels; last run 1 Oct 2024. |
| `knick` | Knick | New York City, NY | stale source | 2023-12-27 | Stopped (batch 1) |  | Listed under 'Dearly departed' on hashnyc.com/kennels; last run 27 Dec 2023. |
| `nah3` | NASS H3 | New York City, NY | stale source | 2026-02-22 | Stopped (batch 1) |  | NASS is under 'Dearly departed' on hashnyc.com/kennels; last run NASS #303, 22 Feb 2026; Half-Mind: Dead. New Amsterdamn runs belong to nawwh3 (#3237). |
| `dlh3` | DLH3 | South Shore, IN | stale source | 2016-04-23 | Stopped (batch 1) |  | No run on the Chicagoland Hash Calendar since 23 Apr 2016. |
| `nswhhh` | North Shore Wanderers H3 | Sydney, NSW | no source | 2026-09-28 | Stopped (batch 1) | #2585 | Folded: its site said the last run was Mon 21 Sep 2026 (#2585); sources retired 6 Nov 2026; nswhhh.info no longer resolves. |
| `vth3` | Von Tramp H3 | Vermont | stale source | 2026-09-13 | Stopped (batch 1) |  | Its own post (19 Jul 2026) announced an 'indefinite nap' after Trail #100 (Sep 2026) as the kennel relocates; Half-Mind: Dead (6 Nov 2026). |
| `duffh3` | DUFF H3 | Atlanta, GA | stale source | 2025-09-10 | Stopped (batch 2) |  | No post on board.atlantahash.com since 10 Sep 2025. |
| `sobh3` | SOBH3 | Atlanta, GA | stale source | 2025-11-09 | Stopped (batch 2) |  | No post on board.atlantahash.com since 3 Nov 2025; last run 9 Nov 2025. |
| `rth3` | Ragtime H3 | Chicago, IL | stale source | 2025-10-27 | Stopped (batch 2) |  | No run on the Chicagoland Hash Calendar since 27 Oct 2025. |
| `si` | SI | New York City, NY | stale source | 2024-08-24 | Stopped (batch 2) |  | One run ever (24 Aug 2024); not on hashnyc.com/kennels at all. |
| `asssh3` | ASSSH3 | North NJ | stale source | 2025-07-05 | Stopped (batch 2) |  | Two runs ever on the Summit sheet; last 5 Jul 2025. |
| `fmh3-sd` | FMH3 | San Diego, CA | stale source | 2025-12-11 | Stopped (batch 2) |  | No run on the SDH3 hareline since 11 Dec 2025; the 30 Nov 2026 hareline lists none. |
| `dsh3-atl` | Dark Side H3 | Atlanta, GA | no source | never | Listing-only (batch 1) |  | No source and no run ever seen. |
| `rgh3` | Rotten Groton H3 | Connecticut | no source | never | Listing-only (batch 1) | #3246 | No source and no run ever seen; Facebook Page only; cthashing.com is a placeholder. |
| `top-end-h3` | Top End H3 | Darwin, NT | no source | never | Listing-only (batch 1) | #2662 | Site lists no events; its feed was disabled 5 Nov 2026 (#2662: private Facebook group); no run ever seen. |
| `mvh3-day` | MVH3 | Dayton, OH | no source | never | Listing-only (batch 1) |  | Its Google Calendar listed nothing and was disabled 5 Nov 2026; no run ever seen. |
| `dbh3` | DBH3 | Daytona Beach, FL | no source | never | Listing-only (batch 1) |  | No source and no run ever seen; dbh3.us lists no runs. |
| `ech3-fl` | ECH3 | Florida Panhandle | stale source | never | Listing-only (batch 1) |  | Its Facebook hosted-events source returns no events; no run ever seen. |
| `bikeh3-fra` | Bike Hash | Frankfurt | stale source | never | Listing-only (batch 1) |  | frankfurt-hash.de lists only the main Frankfurt runs; no run ever seen. |
| `dom-fra` | DOM | Frankfurt | stale source | never | Listing-only (batch 1) |  | frankfurt-hash.de lists only the main Frankfurt runs; no run ever seen. |
| `shits-fra` | SHITS | Frankfurt | stale source | never | Listing-only (batch 1) |  | frankfurt-hash.de lists only the main Frankfurt runs; no run ever seen. |
| `goth3` | GOTH3 | Greenville, SC | no source | never | Listing-only (batch 1) | #1231 | gothh3.com does not resolve (#1231); no run ever seen. |
| `lvh3` | LVH3 | Lehigh Valley, PA | no source | never | Listing-only (batch 1) |  | Its Google Calendar failed and was disabled 5 Nov 2026; lvh3.com lists no dated runs; no run ever seen. |
| `mwh3` | MWH3 | Marin County, CA | stale source | never | Listing-only (batch 1) |  | mwh3.com does not resolve and the SFH3 lists carry no Muir Woods run; no run ever seen. |
| `delinquents-hhh` | Delinquents HHH | Melbourne, VIC | stale source | never | Listing-only (batch 1) |  | The Melbourne New Moon Meetup group has never listed a run for this kennel. |
| `tch3-fl` | TCH3 | Miami, FL | no source | never | Listing-only (batch 1) |  | No source and no run ever seen; Half-Mind: Alive and Verified (17 Oct 2026). |
| `413h3` | 413H3 | Pioneer Valley, MA | no source | never | Listing-only (batch 1) |  | No source and no run ever seen. |
| `drh3-sd` | DRH3 | San Diego, CA | stale source | never | Listing-only (batch 1) |  | The SDH3 hareline lists no DRH3 run; no run ever seen. |
| `tna-h3` | T&AH3 | Tallahassee, FL | no source | never | Listing-only (batch 1) |  | tnah3.wordpress.com last posted in 2017; no run ever seen; Half-Mind: Alive and Verified (10 Oct 2026). |
| `lh3-fl` | Lakeland H3 | Tampa Bay, FL | no source | never | Listing-only (batch 1) | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; no run ever seen. |
| `lush` | LUSH | Tampa Bay, FL | no source | never | Listing-only (batch 1) | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; no run ever seen. |
| `nsah3` | NSAH3 | Tampa Bay, FL | no source | never | Listing-only (batch 1) | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; no run ever seen. |
| `bhhb` | BHHB | Bangkok | no source | never | Fix source | #3240 | Adapter rewritten (upcoming + yearly archive cards, one event per ride day) and source enabled by migration; live run on 7 Dec returned #724 on 13 Dec 2026. Live in prod 8 Dec (#3384): 30 events, next run 13 Dec. |
| `bkk-h3` | BKK H3 | Bangkok | no source | never | Fix source | #3240 | Adapter rewritten (Wix home page + /future-events) and source enabled by migration; live run on 7 Dec returned #2541 on 12 Dec 2026. Live in prod 8 Dec (#3384): 6 events, next run 12 Dec. |
| `yakh3` | YakH3 | Dallas-Fort Worth, TX | stale source | 2026-09-24 | Fix source | #3112 | Routing is correct: the Apr 2027 rows are DFW calendar placeholders (image-only cells, 'Nothing yet'). Seasonal Apr–Sep kayak hash; dark until the 2027 season is posted. |
| `swot-h3` | SWOT | Dayton, OH | stale source | 2026-08-30 | Fix source | #3245 | No usable source on 7 Dec: the Google Calendar has not changed since 2020 and hashstats.org/calendar.ics?k=swot is empty. Last run 30 Aug 2026; Half-Mind: Alive and Verified. |
| `bash-eh3` | BASH | Edmonton, AB | stale source | never | Fix source | #3242 | Adapter now joins fields spread over separate `<p>`s; live run on 9 Dec reads BASH #881 (13 Oct 2026). No later run posted; seasonal. |
| `rash-eh3` | RASH | Edmonton, AB | stale source | never | Fix source | #3242 | Adapter now reads the page's `<div>` blocks; RASH #89 (4 May 2025) parses but is older than the 365-day window. No later run posted. |
| `snash-eh3` | SNASH | Edmonton, AB | stale source | never | Fix source | #3242 | Adapter now joins fields spread over separate `<p>`s (#3405). Live in prod 9 Dec: next run #293 on 15 Dec 2026. |
| `lh4-hk` | Hong Kong Ladies H4 | Hong Kong | no source | never | Fix source |  | Its source was created disabled on 11 Apr 2026 and the seed change that enabled it never reached prod. The adapter returns 18 upcoming runs from #2895; this PR's migration enables it. |
| `massh3` | MASS H3 | Munich | stale source | 2026-07-25 | Fix source | #3243 | The Hareline tab has no MASS rows; the sheet's '2026' tab adds only #32 on 25 Oct 2026 (past, never ingested). No future run on 7 Dec. |
| `hhhorrors` | Hash House Horrors | Singapore | stale source | 2026-08-09 | Fix source | #3244 | The site's last post is #1020 on 13 Sep 2026; runs appear to have moved to a Facebook group we cannot read. No usable source on 7 Dec. |
| `bnh3` | Brazil Nuts H3 | São Paulo | stale source | 2026-08-15 | Fix source | #3241 | Harrier Central has no future run on 7 Dec. #271 and #274–#279 (to 26 Nov 2026) were never ingested; a gap-fill adds history only. |
| `wsh3` | Wandering Soul H3 | Birmingham, AL | stale source | 2026-06-12 | New source | #3249 | Holds only the yearly SOEX campout each June, which our Hash Rego source covers (last 12 Jun 2026). No coming event listed on 13 Dec. |
| `bh3-co` | BH3 | Boulder, CO | stale source | 2026-05-25 | New source | #3249 | No readable channel has a coming run on 13 Dec: our three sources return none, the second calendar embedded on boulderh3.com ("BH3 Hashes") is empty since Mar 2026, and the site's last post is #968 (6 Mar 2026). Otherwise a Facebook group. Half-Mind: Alive and Verified (9 Oct 2026). |
| `hswtf-h3` | HSWTF | Bremerton, WA | stale source | 2019-02-10 | New source | #3249 | Its site works only with www (link corrected). Its own Google Calendar (`hswtfh3@gmail.com`) repeats a run every other Sunday at 12:00 with no venue or hare on most dates; it is maintained (two 2025 dates cancelled, last edit 23 Sep 2026). Not added (owner decision, 13 Dec): a repeating entry doesn't count as a posted run. |
| `cvilleh3` | CvilleH3 | Charlottesville, VA | stale source | 2025-04-20 | New source | #3248 | New website source (trail posts via the WordPress.com API + upcoming hareline-widget rows with content) replaces the empty Meetup source. Live run on 8 Dec: 66 events from Apr 2024, next 20 and 22 Dec 2026. Live in prod 9 Dec (#3389): 66 events, next run 20 Dec. "Need Hare" rows skipped: 9 of 27 in 2026 had no trail. |
| `narwhal-h3` | Narwhal H3 | Connecticut | no source | 2025-12-07 | New source | #3246 | Meetup group deleted, Facebook Page hosts no events, cthashing.com is a placeholder; last run 7 Dec 2025. |
| `sbh3-ct` | Skull & Boners | Connecticut | no source | 2026-05-22 | New source | #3246 | No source; one run on record (22 May 2026). |
| `fch3-co` | Fort Collins H3 | Fort Collins, CO | stale source | 2026-05-30 | New source | #3249 | The HareLine page on its site embeds a Google Sheet that lists a "Mismanagement hash" on 19 Dec 2026 and runs #310–#314, which the calendar never had. Added as a source. Only that one coming run is filled in; the rest of the sheet is blank dates. Live in prod 13 Dec (#3591): 12 runs added (11 past, plus 19 Dec 2026) and 6 updated. |
| `lth3` | LTH3 | Greenville, SC | no source | 2026-05-30 | New source | #3249 | No readable channel: lunaticksh3.com is a parked domain and the Facebook group is closed to us; Half-Mind status unknown. One run on record (30 May 2026). |
| `melbourne-city-h3` | Melbourne City H3 | Melbourne, VIC | stale source | 2026-07-23 | New source | #3247 | Runs 1st and 3rd Thursdays with details on melctyhhh.net; the Meetup group stopped carrying it after 23 Jul 2026. Its own Google Calendar (`melctyhhh@gmail.com`) lists Run 175 on 17 Dec. Added as a source, with two shared GCal fixes it needed: trailing "(Melbourne)" read as the hare, and dotted "T.B.D." kept as the venue. Live in prod 13 Dec (#3537): 92 events, next run #175 on 17 Dec 2026. |
| `melbourne-full-moon` | Melbourne Full Moon | Melbourne, VIC | stale source | never | New source | #3247 | Its Google Site lists run #315 on 20 Dec 2026; the Meetup group never carried it. Half-Mind's 'Dead' is wrong. New website source (home page, future-runs table, write-ups back to Jan 2019), #3415 and #3459. Live in prod 10 Dec: next run #315 on 20 Dec 2026. |
| `bushwhackersh3` | Bushwhackers H3 | Nashville, TN | stale source | 2025-05-08 | New source | #3249 | Its calendar, already our source and the only one on its events page, is empty on 13 Dec. Otherwise a Facebook group. Half-Mind: ALIVE and Accurate (4 Nov 2026), 2nd and 4th Thursdays. |
| `sah3` | San Antonio H3 | San Antonio, TX | no source | 2026-07-03 | New source | #3249 | New site sanantonioh3.com (sah3.com is parked) with a public event feed, about one run every two weeks. Added as a source. Live in prod 13 Dec (#3591) with 4 runs, the latest on 12 Dec 2026; no coming run posted yet. |
| `b2b-h3` | B2BH3 | Tampa Bay, FL | no source | 2026-04-05 | New source | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 5 Apr 2026. |
| `circus-h3` | Circus H3 | Tampa Bay, FL | no source | 2026-04-20 | New source | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 20 Apr 2026. |
| `sbh3` | Spring Brooks H3 | Tampa Bay, FL | no source | 2026-04-19 | New source | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 19 Apr 2026. |
| `sph3-fl` | St Pete H3 | Tampa Bay, FL | no source | 2026-04-25 | New source | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 25 Apr 2026. |
| `tth3-fl` | Taco Tuesday H3 | Tampa Bay, FL | no source | 2026-04-29 | New source | #3196 | West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 29 Apr 2026. |
| `bbch3` | BBCH3 | Birmingham | stale source | 2026-09-06 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #1, 6 Sep 2026; HashTracks has every HC run. 13 Dec: the kennel posts on Meetup instead (#2 to #4, latest 6 Dec). Added as a source (live 14 Dec, #3609); no coming run posted yet. |
| `pink-taco` | Pink Taco Trotters | Boston, MA | stale source | 2026-08-29 | No action |  | Boston calendar healthy; no run since 29 Aug 2026. |
| `colombo-harriettes` | Colombo Harriettes | Colombo | stale source | 2026-06-20 | No action |  | Site says the next run 'will announce soon'; last run 20 Jun 2026. |
| `douliu-h3` | Douliu H3 | Douliu | stale source | 2026-08-01 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #207, 1 Aug 2026; HashTracks has every HC run. |
| `shed-h3` | Shed Hash | Dublin | stale source | 2026-08-22 | No action |  | Dublin H3's site routes runs by label; no Shed Hash run since 22 Aug 2026. |
| `mosh3` | MoSH3 | Hampton Roads, VA | stale source | 2026-08-16 | No action |  | Last run 16 Aug 2026; next posted run 20 Aug 2027. |
| `tkdh3` | TKDH3 | Hampton Roads, VA | stale source | 2026-08-22 | No action |  | Tidewater calendar healthy; no run since 22 Aug 2026. |
| `fool-moon-h3` | Fool Moon H3 | Honolulu, HI | stale source | 2026-09-28 | No action |  | Aloha calendar healthy; no run since 28 Sep 2026. |
| `krashh3` | KRASH H3 | Kaiserslautern | stale source | 2026-09-16 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #36, 16 Sep 2026; HashTracks has every HC run. |
| `osaka-h3` | Osaka H3 | Kansai | stale source | 2026-09-06 | No action |  | Calendar healthy; nothing after 6 Sep 2026. 13 Dec: it also lists #279 (28 Jun) and #281 (13 Dec) as all-day entries, which the adapter skipped. Both on the page since 14 Dec (#3609); no coming run posted yet. |
| `ass-h3` | ASS H3 | Las Vegas, NV | stale source | 2026-03-12 | No action |  | The Las Vegas events list has carried no ASS run since 12 Mar 2026; batch 2 candidate if still silent in March. |
| `bdh3-uk` | Black Death H3 | London | stale source | 2026-09-27 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #200, 27 Sep 2026; HashTracks has every HC run. |
| `sgh3` | SGH3 | Long Beach, CA | stale source | 2026-01-31 | No action |  | Calendar healthy; no run since 31 Jan 2026. |
| `fth3` | FtH3 | Los Angeles, CA | stale source | 2026-09-13 | No action |  | Last run 13 Sep 2026; next posted run 13 Aug 2027. |
| `heraultics` | Heraultics H3 | Montpellier | stale source | 2026-09-26 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #12, 26 Sep 2026; HashTracks has every HC run. Its blog agrees. |
| `drinking-practice-nyc` | Drinking Practice (NYC) | New York City, NY | stale source | 2026-07-24 | No action |  | hashnyc.com lists no Drinking Practice run; last run 24 Jul 2026. |
| `qbk` | QBK | New York City, NY | stale source | 2026-09-12 | No action |  | hashnyc.com lists no QBK run; last run 12 Sep 2026. |
| `oph3` | OPH3 | Okinawa | stale source | 2026-09-17 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #383, 17 Sep 2026; HashTracks has every HC run. |
| `bash-phx` | Crankwankers BASH | Phoenix, AZ | stale source | 2026-03-08 | No action |  | Winter-season monthly kennel; last run 8 Mar 2026. |
| `rising-phx` | Rising H3 | Phoenix, AZ | stale source | 2026-07-25 | No action |  | Phoenix calendar healthy; no run since 25 Jul 2026. |
| `da2b` | DA2B | Plymouth | stale source | 2026-10-03 | No action | #2947 | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #217, 3 Oct 2026; HashTracks has every HC run. |
| `n2h3` | N2H3 | Portland, OR | stale source | 2026-10-01 | No action |  | Calendars healthy; no run since 1 Oct 2026. 13 Dec: that was wrong. From #793 (8 Oct) its calendar lists runs as all-day entries, which the adapter skipped. Now read: weekly runs with named hares to #813 on 25 Feb 2027. Back to live 14 Dec (#3609). |
| `ph3-cz` | Prague H3 | Prague | stale source | 2026-07-12 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #1518, 12 Jul 2026; HashTracks has every HC run. |
| `262h3` | 26.2H3 | San Francisco, CA | stale source | 2026-09-12 | No action |  | The SFH3 lists carry no 262 run; last run 12 Sep 2026. |
| `leapyear-h3` | Leap Year | Seattle, WA | stale source | 2024-02-29 | No action |  | Runs only on 29 Feb; next posted run 29 Feb 2028. |
| `super-h3` | SUPER | Stuttgart | stale source | 2026-03-21 | No action |  | Special-events kennel on the Stuttgart calendar; last run 21 Mar 2026. |
| `th3-wa` | Tacoma H3 | Tacoma, WA | stale source | 2026-09-05 | No action |  | WA calendar healthy; no run since 5 Sep 2026; Half-Mind: Alive and Verified. |
| `fishhh` | Fengyuan H3 | Taichung | stale source | 2026-07-26 | No action |  | Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #23, 26 Jul 2026; HashTracks has every HC run. |
| `tymh3-tw` | Taoyuan Metro H3 | Taoyuan | stale source | 2026-09-18 | No action |  | Upcoming-run page is empty; last run 18 Sep 2026. |
| `augh3` | AUGH3 | Augusta, GA | outside the cohort | never | Stopped (batch 1) | #3153 | No run ever seen; Half-Mind: Dead; its Facebook Page shows no dated posts or events (#3153). Stopping ends the static-schedule runs it projects. |
