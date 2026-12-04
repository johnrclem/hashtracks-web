/**
 * WS5 (plan v3.3, O7): the dark-kennel cohort and each kennel's disposition.
 *
 * The cohort was frozen on 2 Dec 2026 from prod: every visible kennel with no CONFIRMED canonical
 * event (real or schedule-only) in the next 60 days and no real run in the last 60, split by
 * whether it still had an enabled source (`stale_source`, 69) or not (`no_source`, 29). The plan
 * said 95; the live list on 2 Dec had 98. `docs/ops/dark-kennels-2026-11.md` is the readable
 * version and carries the evidence; the weekly scorecard counts from this file.
 *
 * Dispositions:
 * - STOPPED: a `KennelConfirmation` (keeps the page and history, disables the kennel's own static
 *   schedule and rules, revertible). Batch 1 and 2 are the owner-approved prod writes.
 * - LISTING_ONLY: `Kennel.listingOnly`, for a known kennel with no usable source and no run ever seen.
 * - FIX_SOURCE / NEW_SOURCE: the kennel is running somewhere we can read; the issue holds the work.
 * - NO_ACTION: the source was checked and has every run the kennel posted; recheck 15 Jan 2027.
 */

export type DarkBucket = "stale_source" | "no_source";
export type DarkDisposition = "STOPPED" | "LISTING_ONLY" | "FIX_SOURCE" | "NEW_SOURCE" | "NO_ACTION";

/** How the doc's Disposition column and the scorecard note name each disposition. */
export const DISPOSITION_LABELS: Record<DarkDisposition, string> = {
  STOPPED: "Stopped",
  LISTING_ONLY: "Listing-only",
  FIX_SOURCE: "Fix source",
  NEW_SOURCE: "New source",
  NO_ACTION: "No action",
};

export interface DarkKennel {
  code: string;
  shortName: string;
  bucket: DarkBucket;
  region: string;
  /** Last real (not schedule-only, not manual) run on 2 Dec 2026, YYYY-MM-DD. */
  lastRealRun: string | null;
  disposition: DarkDisposition;
  /** The owner-approved prod-write batch, for STOPPED and LISTING_ONLY. */
  batch?: 1 | 2;
  issue?: number;
  note: string;
}

export const DARK_KENNELS_2026_11: readonly DarkKennel[] = [
  { code: "2ch3", shortName: "2CH3", bucket: "stale_source", region: "Chicago, IL", lastRealRun: "2023-04-22", disposition: "STOPPED", batch: 1, note: "No run on the Chicagoland Hash Calendar since 22 Apr 2023." },
  { code: "lvh3-cin", shortName: "LVH3", bucket: "stale_source", region: "Cincinnati, OH", lastRealRun: "2021-09-25", disposition: "STOPPED", batch: 1, note: "No run since 25 Sep 2021: its Facebook Page lists no events, its Google Calendar was disabled 5 Nov 2026 and its HashStats archive is paused." },
  { code: "sch4bash", shortName: "Sin City Bike Hash", bucket: "no_source", region: "Cincinnati, OH", lastRealRun: "2020-08-15", disposition: "STOPPED", batch: 1, note: "No run since 15 Aug 2020 in its HashStats archive, its only source (paused 25 Nov 2026)." },
  { code: "cbh3-cc", shortName: "Coastal Bend H3", bucket: "stale_source", region: "Corpus Christi, TX", lastRealRun: "2022-05-29", disposition: "STOPPED", batch: 1, note: "One run ever on the shared Corpus Christi calendar (29 May 2022) and none in the 4.5 years since." },
  { code: "bdsmh3", shortName: "BDSMH3", bucket: "no_source", region: "Hampton Roads, VA", lastRealRun: "2022-12-19", disposition: "STOPPED", batch: 1, note: "No run since 19 Dec 2022; its Meetup source listed nothing and was disabled 5 Nov 2026; Half-Mind: Dead." },
  { code: "hoth3-humpin", shortName: "HOTH3 Humpin Hash", bucket: "stale_source", region: "Killeen, TX", lastRealRun: "2021-10-06", disposition: "STOPPED", batch: 1, note: "No Humpin' run on the shared Heart of Texas calendar since 6 Oct 2021; the main HOT H3 kennel is unaffected." },
  { code: "slh3", shortName: "SLH3", bucket: "stale_source", region: "London", lastRealRun: "2022-10-08", disposition: "STOPPED", batch: 1, note: "Its run list ends at #329, 8 Oct 2022; no run since." },
  { code: "hvh3-ny", shortName: "HVH3", bucket: "no_source", region: "New York", lastRealRun: "2024-11-02", disposition: "STOPPED", batch: 1, note: "No run since 2 Nov 2024; its Meetup group, the only source, listed nothing and was disabled 5 Nov 2026." },
  { code: "columbia", shortName: "Columbia", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2023-02-15", disposition: "STOPPED", batch: 1, note: "Listed under 'Dearly departed' on hashnyc.com/kennels; last run 15 Feb 2023." },
  { code: "harriettes-nyc", shortName: "Harriettes", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2024-10-01", disposition: "STOPPED", batch: 1, note: "Listed under 'Dearly departed' on hashnyc.com/kennels; last run 1 Oct 2024." },
  { code: "knick", shortName: "Knick", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2023-12-27", disposition: "STOPPED", batch: 1, note: "Listed under 'Dearly departed' on hashnyc.com/kennels; last run 27 Dec 2023." },
  { code: "nah3", shortName: "NASS H3", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2026-02-22", disposition: "STOPPED", batch: 1, note: "NASS is under 'Dearly departed' on hashnyc.com/kennels; last run NASS #303, 22 Feb 2026; Half-Mind: Dead. New Amsterdamn runs belong to nawwh3 (#3237)." },
  { code: "dlh3", shortName: "DLH3", bucket: "stale_source", region: "South Shore, IN", lastRealRun: "2016-04-23", disposition: "STOPPED", batch: 1, note: "No run on the Chicagoland Hash Calendar since 23 Apr 2016." },
  { code: "nswhhh", shortName: "North Shore Wanderers H3", bucket: "no_source", region: "Sydney, NSW", lastRealRun: "2026-09-28", disposition: "STOPPED", batch: 1, issue: 2585, note: "Folded: its site said the last run was Mon 21 Sep 2026 (#2585); sources retired 6 Nov 2026; nswhhh.info no longer resolves." },
  { code: "vth3", shortName: "Von Tramp H3", bucket: "stale_source", region: "Vermont", lastRealRun: "2026-09-13", disposition: "STOPPED", batch: 1, note: "Its own post (19 Jul 2026) announced an 'indefinite nap' after Trail #100 (Sep 2026) as the kennel relocates; Half-Mind: Dead (6 Nov 2026)." },
  { code: "duffh3", shortName: "DUFF H3", bucket: "stale_source", region: "Atlanta, GA", lastRealRun: "2025-09-10", disposition: "STOPPED", batch: 2, note: "No post on board.atlantahash.com since 10 Sep 2025." },
  { code: "sobh3", shortName: "SOBH3", bucket: "stale_source", region: "Atlanta, GA", lastRealRun: "2025-11-09", disposition: "STOPPED", batch: 2, note: "No post on board.atlantahash.com since 3 Nov 2025; last run 9 Nov 2025." },
  { code: "rth3", shortName: "Ragtime H3", bucket: "stale_source", region: "Chicago, IL", lastRealRun: "2025-10-27", disposition: "STOPPED", batch: 2, note: "No run on the Chicagoland Hash Calendar since 27 Oct 2025." },
  { code: "si", shortName: "SI", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2024-08-24", disposition: "STOPPED", batch: 2, note: "One run ever (24 Aug 2024); not on hashnyc.com/kennels at all." },
  { code: "asssh3", shortName: "ASSSH3", bucket: "stale_source", region: "North NJ", lastRealRun: "2025-07-05", disposition: "STOPPED", batch: 2, note: "Two runs ever on the Summit sheet; last 5 Jul 2025." },
  { code: "fmh3-sd", shortName: "FMH3", bucket: "stale_source", region: "San Diego, CA", lastRealRun: "2025-12-11", disposition: "STOPPED", batch: 2, note: "No run on the SDH3 hareline since 11 Dec 2025; the 30 Nov 2026 hareline lists none." },
  { code: "dsh3-atl", shortName: "Dark Side H3", bucket: "no_source", region: "Atlanta, GA", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "No source and no run ever seen." },
  { code: "rgh3", shortName: "Rotten Groton H3", bucket: "no_source", region: "Connecticut", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, issue: 3246, note: "No source and no run ever seen; Facebook Page only; cthashing.com is a placeholder." },
  { code: "top-end-h3", shortName: "Top End H3", bucket: "no_source", region: "Darwin, NT", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, issue: 2662, note: "Site lists no events; its feed was disabled 5 Nov 2026 (#2662: private Facebook group); no run ever seen." },
  { code: "mvh3-day", shortName: "MVH3", bucket: "no_source", region: "Dayton, OH", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "Its Google Calendar listed nothing and was disabled 5 Nov 2026; no run ever seen." },
  { code: "dbh3", shortName: "DBH3", bucket: "no_source", region: "Daytona Beach, FL", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "No source and no run ever seen; dbh3.us lists no runs." },
  { code: "ech3-fl", shortName: "ECH3", bucket: "stale_source", region: "Florida Panhandle", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "Its Facebook hosted-events source returns no events; no run ever seen." },
  { code: "bikeh3-fra", shortName: "Bike Hash", bucket: "stale_source", region: "Frankfurt", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "frankfurt-hash.de lists only the main Frankfurt runs; no run ever seen." },
  { code: "dom-fra", shortName: "DOM", bucket: "stale_source", region: "Frankfurt", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "frankfurt-hash.de lists only the main Frankfurt runs; no run ever seen." },
  { code: "shits-fra", shortName: "SHITS", bucket: "stale_source", region: "Frankfurt", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "frankfurt-hash.de lists only the main Frankfurt runs; no run ever seen." },
  { code: "goth3", shortName: "GOTH3", bucket: "no_source", region: "Greenville, SC", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, issue: 1231, note: "gothh3.com does not resolve (#1231); no run ever seen." },
  { code: "lvh3", shortName: "LVH3", bucket: "no_source", region: "Lehigh Valley, PA", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "Its Google Calendar failed and was disabled 5 Nov 2026; lvh3.com lists no dated runs; no run ever seen." },
  { code: "mwh3", shortName: "MWH3", bucket: "stale_source", region: "Marin County, CA", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "mwh3.com does not resolve and the SFH3 lists carry no Muir Woods run; no run ever seen." },
  { code: "delinquents-hhh", shortName: "Delinquents HHH", bucket: "stale_source", region: "Melbourne, VIC", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "The Melbourne New Moon Meetup group has never listed a run for this kennel." },
  { code: "tch3-fl", shortName: "TCH3", bucket: "no_source", region: "Miami, FL", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "No source and no run ever seen; Half-Mind: Alive and Verified (17 Oct 2026)." },
  { code: "413h3", shortName: "413H3", bucket: "no_source", region: "Pioneer Valley, MA", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "No source and no run ever seen." },
  { code: "drh3-sd", shortName: "DRH3", bucket: "stale_source", region: "San Diego, CA", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "The SDH3 hareline lists no DRH3 run; no run ever seen." },
  { code: "tna-h3", shortName: "T&AH3", bucket: "no_source", region: "Tallahassee, FL", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, note: "tnah3.wordpress.com last posted in 2017; no run ever seen; Half-Mind: Alive and Verified (10 Oct 2026)." },
  { code: "lh3-fl", shortName: "Lakeland H3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; no run ever seen." },
  { code: "lush", shortName: "LUSH", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; no run ever seen." },
  { code: "nsah3", shortName: "NSAH3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: null, disposition: "LISTING_ONLY", batch: 1, issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; no run ever seen." },
  { code: "bhhb", shortName: "BHHB", bucket: "no_source", region: "Bangkok", lastRealRun: null, disposition: "FIX_SOURCE", issue: 3240, note: "bangkokbikehash.org lists run #724 on 13 Dec 2026; the disabled adapter's guessed selectors parse nothing." },
  { code: "bkk-h3", shortName: "BKK H3", bucket: "no_source", region: "Bangkok", lastRealRun: null, disposition: "FIX_SOURCE", issue: 3240, note: "bangkokhhh.org lists run #2540 on 5 Dec 2026; the disabled adapter's guessed selectors parse nothing." },
  { code: "yakh3", shortName: "YakH3", bucket: "stale_source", region: "Dallas-Fort Worth, TX", lastRealRun: "2026-09-24", disposition: "FIX_SOURCE", issue: 3112, note: "Last real run 24 Sep 2026; its 'upcoming' Apr 2027 rows are not backed by the DFW calendar (#3112)." },
  { code: "swot-h3", shortName: "SWOT", bucket: "stale_source", region: "Dayton, OH", lastRealRun: "2026-08-30", disposition: "FIX_SOURCE", issue: 3245, note: "Google Calendar returns 0 and HashStats is paused; last run 30 Aug 2026; Half-Mind: Alive and Verified." },
  { code: "bash-eh3", shortName: "BASH", bucket: "stale_source", region: "Edmonton, AB", lastRealRun: null, disposition: "FIX_SOURCE", issue: 3242, note: "eh3.org/bash/ shows BASH #881 on 13 Oct 2026 (seasonal); same adapter gap." },
  { code: "rash-eh3", shortName: "RASH", bucket: "stale_source", region: "Edmonton, AB", lastRealRun: null, disposition: "FIX_SOURCE", issue: 3242, note: "eh3.org/rash/ shows RASH #89 on 4 May 2025; same adapter gap." },
  { code: "snash-eh3", shortName: "SNASH", bucket: "stale_source", region: "Edmonton, AB", lastRealRun: null, disposition: "FIX_SOURCE", issue: 3242, note: "eh3.org/snash/ shows Snash #292 on 1 Dec 2026; the adapter reads only the area hareline." },
  { code: "lh4-hk", shortName: "Hong Kong Ladies H4", bucket: "no_source", region: "Hong Kong", lastRealRun: null, disposition: "FIX_SOURCE", note: "Its source was created disabled on 11 Apr 2026 and the seed change that enabled it never reached prod. The adapter returns 18 upcoming runs from #2895; this PR's migration enables it." },
  { code: "massh3", shortName: "MASS H3", bucket: "stale_source", region: "Munich", lastRealRun: "2026-07-25", disposition: "FIX_SOURCE", issue: 3243, note: "Its hareline sheet returns 0 rows; last run 25 Jul 2026." },
  { code: "hhhorrors", shortName: "Hash House Horrors", bucket: "stale_source", region: "Singapore", lastRealRun: "2026-08-09", disposition: "FIX_SOURCE", issue: 3244, note: "Hareline stops at #1019 (9 Aug 2026); run #1020 (13 Sep) was posted but never ingested." },
  { code: "bnh3", shortName: "Brazil Nuts H3", bucket: "stale_source", region: "S\u00e3o Paulo", lastRealRun: "2026-08-15", disposition: "FIX_SOURCE", issue: 3241, note: "Harrier Central holds runs through #279 (26 Nov 2026) that HashTracks never ingested; last run here 15 Aug 2026." },
  { code: "wsh3", shortName: "Wandering Soul H3", bucket: "stale_source", region: "Birmingham, AL", lastRealRun: "2026-06-12", disposition: "NEW_SOURCE", issue: 3249, note: "Only Hash Rego special events (last 12 Jun 2026); its regular runs have no source." },
  { code: "bh3-co", shortName: "BH3", bucket: "stale_source", region: "Boulder, CO", lastRealRun: "2026-05-25", disposition: "NEW_SOURCE", issue: 3249, note: "Three sources return no runs; last run 25 May 2026; Half-Mind: Alive and Verified (9 Oct 2026)." },
  { code: "hswtf-h3", shortName: "HSWTF", bucket: "stale_source", region: "Bremerton, WA", lastRealRun: "2019-02-10", disposition: "NEW_SOURCE", issue: 3249, note: "hswtfh3.com does not resolve; the WA calendar has carried no run since 10 Feb 2019; Half-Mind: Alive and Verified." },
  { code: "cvilleh3", shortName: "CvilleH3", bucket: "stale_source", region: "Charlottesville, VA", lastRealRun: "2025-04-20", disposition: "NEW_SOURCE", issue: 3248, note: "cvillehash.com's hareline lists 3, 17 and 20 Dec 2026; its Meetup source returns nothing." },
  { code: "narwhal-h3", shortName: "Narwhal H3", bucket: "no_source", region: "Connecticut", lastRealRun: "2025-12-07", disposition: "NEW_SOURCE", issue: 3246, note: "Meetup group deleted, Facebook Page hosts no events, cthashing.com is a placeholder; last run 7 Dec 2025." },
  { code: "sbh3-ct", shortName: "Skull & Boners", bucket: "no_source", region: "Connecticut", lastRealRun: "2026-05-22", disposition: "NEW_SOURCE", issue: 3246, note: "No source; one run on record (22 May 2026)." },
  { code: "fch3-co", shortName: "Fort Collins H3", bucket: "stale_source", region: "Fort Collins, CO", lastRealRun: "2026-05-30", disposition: "NEW_SOURCE", issue: 3249, note: "Google Calendar returns 0 and the site is stale; last run 30 May 2026; Half-Mind: Alive and Verified (9 Oct 2026)." },
  { code: "lth3", shortName: "LTH3", bucket: "no_source", region: "Greenville, SC", lastRealRun: "2026-05-30", disposition: "NEW_SOURCE", issue: 3249, note: "No source; one run on record (30 May 2026)." },
  { code: "melbourne-city-h3", shortName: "Melbourne City H3", bucket: "stale_source", region: "Melbourne, VIC", lastRealRun: "2026-07-23", disposition: "NEW_SOURCE", issue: 3247, note: "Runs 1st and 3rd Thursdays with details on melctyhhh.net; the Meetup group stopped carrying it after 23 Jul 2026." },
  { code: "melbourne-full-moon", shortName: "Melbourne Full Moon", bucket: "stale_source", region: "Melbourne, VIC", lastRealRun: null, disposition: "NEW_SOURCE", issue: 3247, note: "Its Google Site lists run #315 on 20 Dec 2026; the Meetup group never carried it. Half-Mind's 'Dead' is wrong." },
  { code: "bushwhackersh3", shortName: "Bushwhackers H3", bucket: "stale_source", region: "Nashville, TN", lastRealRun: "2025-05-08", disposition: "NEW_SOURCE", issue: 3249, note: "Google Calendar returns 0 since May 2025; Half-Mind: ALIVE and Accurate (4 Nov 2026)." },
  { code: "sah3", shortName: "San Antonio H3", bucket: "no_source", region: "San Antonio, TX", lastRealRun: "2026-07-03", disposition: "NEW_SOURCE", issue: 3249, note: "sah3.com is parked; Facebook group only; last run 3 Jul 2026; Half-Mind: Alive and Verified (28 Sep 2026)." },
  { code: "b2b-h3", shortName: "B2BH3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: "2026-04-05", disposition: "NEW_SOURCE", issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 5 Apr 2026." },
  { code: "circus-h3", shortName: "Circus H3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: "2026-04-20", disposition: "NEW_SOURCE", issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 20 Apr 2026." },
  { code: "sbh3", shortName: "Spring Brooks H3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: "2026-04-19", disposition: "NEW_SOURCE", issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 19 Apr 2026." },
  { code: "sph3-fl", shortName: "St Pete H3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: "2026-04-25", disposition: "NEW_SOURCE", issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 25 Apr 2026." },
  { code: "tth3-fl", shortName: "Taco Tuesday H3", bucket: "no_source", region: "Tampa Bay, FL", lastRealRun: "2026-04-29", disposition: "NEW_SOURCE", issue: 3196, note: "West Central Florida calendar discontinued 'until further notice' (#3196); Facebook group only; last run 29 Apr 2026." },
  { code: "bbch3", shortName: "BBCH3", bucket: "stale_source", region: "Birmingham", lastRealRun: "2026-09-06", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #1, 6 Sep 2026; HashTracks has every HC run." },
  { code: "pink-taco", shortName: "Pink Taco Trotters", bucket: "stale_source", region: "Boston, MA", lastRealRun: "2026-08-29", disposition: "NO_ACTION", note: "Boston calendar healthy; no run since 29 Aug 2026." },
  { code: "colombo-harriettes", shortName: "Colombo Harriettes", bucket: "stale_source", region: "Colombo", lastRealRun: "2026-06-20", disposition: "NO_ACTION", note: "Site says the next run 'will announce soon'; last run 20 Jun 2026." },
  { code: "douliu-h3", shortName: "Douliu H3", bucket: "stale_source", region: "Douliu", lastRealRun: "2026-08-01", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #207, 1 Aug 2026; HashTracks has every HC run." },
  { code: "shed-h3", shortName: "Shed Hash", bucket: "stale_source", region: "Dublin", lastRealRun: "2026-08-22", disposition: "NO_ACTION", note: "Dublin H3's site routes runs by label; no Shed Hash run since 22 Aug 2026." },
  { code: "mosh3", shortName: "MoSH3", bucket: "stale_source", region: "Hampton Roads, VA", lastRealRun: "2026-08-16", disposition: "NO_ACTION", note: "Last run 16 Aug 2026; next posted run 20 Aug 2027." },
  { code: "tkdh3", shortName: "TKDH3", bucket: "stale_source", region: "Hampton Roads, VA", lastRealRun: "2026-08-22", disposition: "NO_ACTION", note: "Tidewater calendar healthy; no run since 22 Aug 2026." },
  { code: "fool-moon-h3", shortName: "Fool Moon H3", bucket: "stale_source", region: "Honolulu, HI", lastRealRun: "2026-09-28", disposition: "NO_ACTION", note: "Aloha calendar healthy; no run since 28 Sep 2026." },
  { code: "krashh3", shortName: "KRASH H3", bucket: "stale_source", region: "Kaiserslautern", lastRealRun: "2026-09-16", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #36, 16 Sep 2026; HashTracks has every HC run." },
  { code: "osaka-h3", shortName: "Osaka H3", bucket: "stale_source", region: "Kansai", lastRealRun: "2026-09-06", disposition: "NO_ACTION", note: "Calendar healthy; nothing after 6 Sep 2026." },
  { code: "ass-h3", shortName: "ASS H3", bucket: "stale_source", region: "Las Vegas, NV", lastRealRun: "2026-03-12", disposition: "NO_ACTION", note: "The Las Vegas events list has carried no ASS run since 12 Mar 2026; batch 2 candidate if still silent in March." },
  { code: "bdh3-uk", shortName: "Black Death H3", bucket: "stale_source", region: "London", lastRealRun: "2026-09-27", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #200, 27 Sep 2026; HashTracks has every HC run." },
  { code: "sgh3", shortName: "SGH3", bucket: "stale_source", region: "Long Beach, CA", lastRealRun: "2026-01-31", disposition: "NO_ACTION", note: "Calendar healthy; no run since 31 Jan 2026." },
  { code: "fth3", shortName: "FtH3", bucket: "stale_source", region: "Los Angeles, CA", lastRealRun: "2026-09-13", disposition: "NO_ACTION", note: "Last run 13 Sep 2026; next posted run 13 Aug 2027." },
  { code: "heraultics", shortName: "Heraultics H3", bucket: "stale_source", region: "Montpellier", lastRealRun: "2026-09-26", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #12, 26 Sep 2026; HashTracks has every HC run. Its blog agrees." },
  { code: "drinking-practice-nyc", shortName: "Drinking Practice (NYC)", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2026-07-24", disposition: "NO_ACTION", note: "hashnyc.com lists no Drinking Practice run; last run 24 Jul 2026." },
  { code: "qbk", shortName: "QBK", bucket: "stale_source", region: "New York City, NY", lastRealRun: "2026-09-12", disposition: "NO_ACTION", note: "hashnyc.com lists no QBK run; last run 12 Sep 2026." },
  { code: "oph3", shortName: "OPH3", bucket: "stale_source", region: "Okinawa", lastRealRun: "2026-09-17", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #383, 17 Sep 2026; HashTracks has every HC run." },
  { code: "bash-phx", shortName: "Crankwankers BASH", bucket: "stale_source", region: "Phoenix, AZ", lastRealRun: "2026-03-08", disposition: "NO_ACTION", note: "Winter-season monthly kennel; last run 8 Mar 2026." },
  { code: "rising-phx", shortName: "Rising H3", bucket: "stale_source", region: "Phoenix, AZ", lastRealRun: "2026-07-25", disposition: "NO_ACTION", note: "Phoenix calendar healthy; no run since 25 Jul 2026." },
  { code: "da2b", shortName: "DA2B", bucket: "stale_source", region: "Plymouth", lastRealRun: "2026-10-03", disposition: "NO_ACTION", issue: 2947, note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #217, 3 Oct 2026; HashTracks has every HC run." },
  { code: "n2h3", shortName: "N2H3", bucket: "stale_source", region: "Portland, OR", lastRealRun: "2026-10-01", disposition: "NO_ACTION", note: "Calendars healthy; no run since 1 Oct 2026." },
  { code: "ph3-cz", shortName: "Prague H3", bucket: "stale_source", region: "Prague", lastRealRun: "2026-07-12", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #1518, 12 Jul 2026; HashTracks has every HC run." },
  { code: "262h3", shortName: "26.2H3", bucket: "stale_source", region: "San Francisco, CA", lastRealRun: "2026-09-12", disposition: "NO_ACTION", note: "The SFH3 lists carry no 262 run; last run 12 Sep 2026." },
  { code: "leapyear-h3", shortName: "Leap Year", bucket: "stale_source", region: "Seattle, WA", lastRealRun: "2024-02-29", disposition: "NO_ACTION", note: "Runs only on 29 Feb; next posted run 29 Feb 2028." },
  { code: "super-h3", shortName: "SUPER", bucket: "stale_source", region: "Stuttgart", lastRealRun: "2026-03-21", disposition: "NO_ACTION", note: "Special-events kennel on the Stuttgart calendar; last run 21 Mar 2026." },
  { code: "th3-wa", shortName: "Tacoma H3", bucket: "stale_source", region: "Tacoma, WA", lastRealRun: "2026-09-05", disposition: "NO_ACTION", note: "WA calendar healthy; no run since 5 Sep 2026; Half-Mind: Alive and Verified." },
  { code: "fishhh", shortName: "Fengyuan H3", bucket: "stale_source", region: "Taichung", lastRealRun: "2026-07-26", disposition: "NO_ACTION", note: "Harrier Central (hashruns.org global-runs, 2 Dec 2026) holds no run after #23, 26 Jul 2026; HashTracks has every HC run." },
  { code: "tymh3-tw", shortName: "Taoyuan Metro H3", bucket: "stale_source", region: "Taoyuan", lastRealRun: "2026-09-18", disposition: "NO_ACTION", note: "Upcoming-run page is empty; last run 18 Sep 2026." },
];

/** Decided in WS5 but outside the cohort: AUGH3 projected runs, so it was never dark (#3153). */
export const DARK_EXTRA_2026_11: readonly (Omit<DarkKennel, "bucket"> & { bucket: "projected" })[] = [
  { code: "augh3", shortName: "AUGH3", bucket: "projected", region: "Augusta, GA", lastRealRun: null, disposition: "STOPPED", batch: 1, issue: 3153, note: "No run ever seen; Half-Mind: Dead; its Facebook Page shows no dated posts or events (#3153). Stopping ends the static-schedule runs it projects." },
];
