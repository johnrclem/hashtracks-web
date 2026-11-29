# Onboarding Handoff — DA2B history backfill (Devon A to B H3, Plymouth, England) — 2026-11-29

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> This is a **history backfill for an already-live kennel** (`da2b`), from `onboarding-candidate` issue **#2947**. No new kennel, no new adapter, no new source. You are being given this whole file. Do it now, autonomously:
> 1. Branch off a clean `main`: `onboard/da2b-history-20261129`.
> 2. Build `scripts/data/da2b-history.json` (frozen, `RawEventData[]`) from the **Evidence table** below, using a **throwaway** parser or by hand (the table is the curated spec; do NOT commit the parser). Re-fetch the sources listed under **Live source verification** to fill the venue/hares/title cells the table leaves blank, and to re-verify every row before freezing. Load only the rows the table marks loadable (see **Load rules**).
> 3. Add `scripts/backfill-da2b-history.ts`, a dumb loader modelled on `scripts/backfill-devonport-h3-history.ts` (`runBackfillScript`, `sourceName: "Devon A2B Harrier Central"`, `kennelTimezone: "Europe/London"`, throw if the JSON is empty). The source already exists in `prisma/seed-data/sources.ts` (`config.upcomingOnly: true`, `kennelCodes: ["da2b"]`), so **no seed change is needed** and reconcile will never cancel the loaded rows.
> 4. Run the frozen-dataset checks (**Frozen-dataset validation**, below). Dry-run: `npx tsx scripts/backfill-da2b-history.ts`. **DO NOT run `npx prisma db seed`**, and do not run the apply step until the PR is merged.
> 5. `eval "$(fnm env)" && fnm use 20 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Commit and open a PR whose body says `Closes #2947`, with the counts, the dry-run output and the validation results.
> 7. **Post-merge runbook:** `git checkout main && git pull`; verify each file landed (`git log -1 -- scripts/backfill-da2b-history.ts scripts/data/da2b-history.json`; a squash merge has dropped a follow-up commit before); `BACKFILL_APPLY=1 npx tsx scripts/backfill-da2b-history.ts`; spot-check `https://www.hashtracks.xyz/kennels/da2b` (past events should now reach back before 2024-06-01 with the run numbers below).

## Summary
- Type: **history backfill (existing kennel, existing source)**. Issue #2947.
- Adapter: none. One-shot loader + frozen JSON, bound to the existing `Devon A2B Harrier Central` source.
- Effort estimate: **small** — one JSON file (~90 rows) and a ~25-line loader; no adapter code, no region/seed edits.
- One-line: the kennel runs since 2007 (run #1) but HashTracks starts at #189 (2024-06-01). Three archives hold about 90 dated runs from 2007 to 2021.

## Dedup result
- Kennel in seed: yes @ `prisma/seed-data/kennels.ts:7205` (`da2b`, slug `da2b`).
- Source in seed: yes (`Devon A2B Harrier Central`, `sources.ts` ~9665, `upcomingOnly: true`).
- Prior handoff: `handoffs/2026-09-28-da2b.md` onboarded the kennel and deferred the backfill as "optional". Its blog description was wrong, see **Corrections** below. No `da2b-history` handoff, no `scripts/*da2b*`, no `scripts/data/*da2b*` exist; no PR matches "da2b backfill".
- Live page evidence (browser, `https://www.hashtracks.xyz/kennels/da2b`, 2026-11-29): `16` past events, "Show less" list ends with `#189 Sat, Jun 1 1:00 PM — June A2B number 189 — Oxen Cove Car Park Brixham TQ58AY — Triple Top`; newest `#217 Sat, Oct 3 — Hash 217 Aveton Gifford`. **No prod events exist before 2024-06-01**, so there are no admin-seeded rows to purge and nothing to dedup against below the seam. (The sitemap curl returned a 428-byte body, so the sitemap method was not used; the kennel page itself proves the kennel is live.)
- Decision: **history backfill**. kennelCode: `da2b` (unchanged).

## Live source verification  ✅
Three archives, all fetched with plain `curl` on 2026-11-29 (DNS: `devonatobh3.blogspot.com` and `sites.google.com` both resolve).

**1. Blogger feed** `https://devonatobh3.blogspot.com/feeds/posts/default?alt=json&max-results=500`: HTTP 200, `openSearch:totalResults = 81`, all 81 returned in one request, published **2011-02-05 → 2018-08-27**. Not 2017-onward as the 2026-09-28 handoff said. Of the 81 titles, 23 start with `Run N` / `Run No N` (2011-02 → 2012-11), 23 contain "words" (run reports, 2013-2018), and the rest are pre-run announcements (2013-2015, one per month, venue + hares), plus a few non-run posts (AGM, photos, HOME, reminders). Several runs have both an announcement and a words post (dedupe by run date).
   - No pagination needed (81 of 81 in one page). **Source-count parity: 81/81 = 100%.**

**2. Blog "Words" static page** `https://devonatobh3.blogspot.com/p/words.html` (`/feeds/pages/default?alt=json` entry, 45,910 chars). Not in the post feed and **not mentioned by the issue or the earlier handoff**. It holds inline run reports for **Sep 2016 → Nov 2017** (Sep 2016 Bracken Tor, 1 Oct 2016 Monks Retreat Broadhempston, 5 Nov 2016, Dec 2016 Steps Bridge, Feb/Mar/May/Jul/Aug/Sep/Oct/Nov 2017) and a heading list of **Google Drive links only** (no text) for Dec 2017 → Apr 2019, including the line `March 2018 there was no trail nor words due to the Beast from the East`. Drive files were not opened (they would need a download). Run No 118 is stated for March 2017 (`March 2017 Run No 118 / A – Cheriton Bishop / B – Fingle Bridge Inn`).

**3. Archived Google Site, 2007-2010** `https://sites.google.com/site/devona2bh3/` (linked from the blog sidebar as "Archived words and photos 2007-2010"; HTTP 200, still served). Its `Words Archive 2007-08` page lists **Run No 01 : 02-Jun-07 … Run No 19 : 06-Dec-08-** verbatim (date only, no venue or hares; the `words-archive-2009-10` page is **empty even when rendered in a browser**, so runs 20-44 have no source text). Photo pages exist for runs 1-4, 6, 8-19, 20, 22 (images only).

**4. Public Google Calendar** `a2bhareraiser@gmail.com` (embedded at `https://devonatobh3.blogspot.com/p/diary.html`). Called with `GOOGLE_CALENDAR_API_KEY` (key not recorded here): `singleEvents=true`, 2013-01-01 → 2024-12-31 → **62 items, no `nextPageToken`**. **Only 7 entries carry real run detail**: 2020-01-04, 2020-02-01, 2020-03-07, 2020-07-04, 2021-08-07, 2021-09-04, 2021-10-02, plus the 2019-12-07 `150th Run`. Another **46** are a template series created 2019-11-14 (all `updated 2024-10-14`) with summaries `Devon A2B H3 - vytbc` (read as "venue yet to be confirmed") or `… is happening!! Details to follow!`, and **do not prove a run took place**; 3 more say `CANCELLED`/`Cancelled` (2020-04-04, 2020-05-02, 2021-07-03). One stray duplicate `PMT's Birthday Hash` was copied to 2020-11-07. The calendar also holds personal appointments (`Bryony-doctors`, `Whitmore Way viewing`, `Go to house`, `Email marketing talk for Amy Merryfield`) that must be ignored. **This is not a live source** (nothing newer than 2021-10 has detail) — do not add it.
   - Excerpt proving the placeholder pattern: `2022-02-05T12:30:00Z | Devon A2B H3 - vytbc`, repeated on 32 first Saturdays between 2022-02 and 2024-10 (2023-09 is absent), with no location or hares in any of them.

- Events seen: 90 evidence-backed run rows (table below) spanning **2007-06-02 → 2021-10-02**; the exact count per source is in **History depth**.
- Sample (verbatim, see table for the rest):
  1. 2007-06-02 — `A2B Words Run No 01 : 02-Jun-07` (Sites archive)
  2. 2011-02-05 — `Run 45 5th February 2011 The Otter Inn, Colaton Raleigh. Hares: PP and FF`
  3. 2012-11-03 — `Run 66 3rd November 2012 Tiverton Sorepoint and Paperwork`
  4. 2017-03 — `March 2017 Run No 118 / A – Cheriton Bishop / B – Fingle Bridge Inn`
  5. 2019-12-07 — `Devon A2B H3 150th Run: From the former RAF station, Harrowbeer, Roborough Down, Yelverton, Plymouth. SX518677 …` (calendar), `Hares: She's Read, HIV, Bilko`
- History depth / pagination: see below. Run-number sanity check: counting one run per month from run 1 (June 2007), with the single documented skip (March 2018, snow), reproduces **every** source-stated number: #1 Jun 2007, #19 Dec 2008, #45 Feb 2011, #66 Nov 2012, #72 May 2013 (body `69+3`), #75 Aug 2013, #82 Mar 2014, #91 Dec 2014, #118 Mar 2017, #150 Dec 2019 (ten source-stated anchors, zero misses).
- Coord sanity: no coordinates in the blog or archive; the calendar entries carry what3words or OS grid refs only (no lat/lng). Nothing to reject.
- End times: none.
- Notes: first-Saturday cadence is the norm (all 19 dated Sites rows fall on days 1-7 of the month and 18 of 19 are Saturdays; **run 7 `03-Dec-07` is a Monday, the first Saturday was 1 Dec, so it is probably a source typo**). Exception: **2014-05-10** is deliberately the 2nd Saturday (post: "The May A2b is NOT the first Saturday of the month … Coastal Marathon").
- **Field-fill assertion table** (over the 90 table rows):

  | Field | n filled / n sampled | Plan if low |
  |---|---|---|
  | `title` | 0 / 90 | leave `undefined`; `merge.ts` synthesizes "Devon A2B #N" (matches the live rows). Never use post titles. |
  | `runNumber` | 83 / 90 | all 83 follow the verified month-count formula; 47 are also stated in the source text (#1-#19, #45-#66, #72, #75, #82, #91, #118, #150). The 7 calendar rows 2020-2021 stay unnumbered (cancellations break the formula) |
  | `date` | 90 / 90 (19 Sites dates verbatim, 2 flagged `?`) | see table |
  | `startTime` | ~25 / 90 | set `"12:30"` ONLY on rows whose source text says 12:30 (2013-2014 announcements say "12.30 - 12.45"; calendar rows are 12:30). Otherwise omit. |
  | `location` | ~55 / 90 | from table; blank for Sites rows (no venue text) |
  | `hares` | ~40 / 90 | from table; blank where not stated |
  | `cost` | 0 / 90 | not in any source; omit (kennel default £5 applies) |
  | `description` | 0 / 90 | omit (do not paste run reports; they are long free-text) |
  | coords / `locationUrl` | 0 / 90 | none in sources |

## Corrections to earlier claims (so the implementer does not repeat them)
- Issue #2947 and `2026-09-28-da2b.md` say the blog covers "2011–2018 / 2017–present, 81 posts" and that the calendar has "17 run-like entries Dec 2019 to Jan 2022". Posts: 2011-02 → 2018-08 (not 2017+). Calendar: only 8 of those carry real detail; the rest are `vytbc` placeholders, **not** evidence of runs.
- The 2026-09-28 handoff never mentioned the blog's `/p/words.html` page or the 2007-2010 Google Site; both are real archives.
- Prod shows the numbering is not strictly monthly after 2019 (#189 on 2024-06-01 is 39 runs after #150 on 2019-12-07 over 54 months), and HC has its own inconsistencies (#198 labelled "200th Run" on 2025-05-03; #202 appears twice). Do not extend the month-count formula past 2019-12.

## Load rules (what goes in the frozen JSON)
1. **Load**: every table row with a source-stated or source-evidenced date (rows tagged W, B, P, C). That is the 90 rows below.
2. **Do NOT load**: the 67 months with no evidence at all (2009-01 → 2011-01 = 25 runs, #20-#44; 2013-01 → 2013-03; 2015-03 → 2016-08; 2018-04 → 2019-11 other than 2018-05; March 2018 is a documented cancellation, not a gap). Their dates are only derivable, and inventing events is worse than a gap. List them in the PR body as known gaps (`runs 20-44`, about 25, are unrecoverable from the live web; the 2009-10 Sites page is empty).
3. **Do NOT load** calendar `vytbc` / "Details to follow" / `CANCELLED` entries, the `Cancelled` 2021-07-03 entry, the stray 2020-11-07 duplicate, or any non-hash appointment.
4. Rows ending in `?` (run 7) or `*` in the table: the date is the first Saturday of the month because the source gives no day. Prefer the source's own date; for run 7 use **2007-12-01** only after confirming 03-Dec-07 is a typo, or skip it.
5. Boundary: the loader must **refuse any row dated on or after 2024-06-01** (HC owns #189 onward). The table never reaches it; add an assertion anyway.

## Evidence table (loadable rows)
Columns: run number (derived by the month-count formula unless the source states it; see Live source verification), date, month key, venue (`B:` = point B), hares, source code. Source codes: **W** Sites "Words Archive 2007-08" list, **B** Blogger feed post, **P** blog `/p/words.html` inline text, **C** Google Calendar entry. A `*` after a date means the day is derived (first Saturday), not stated.

| Run | Date | Month | Venue | Hares | Source |
|---|---|---|---|---|---|
| 1 | 2007-06-02 | 2007-06 |  |  | W |
| 2 | 2007-07-07 | 2007-07 |  |  | W |
| 3 | 2007-08-04 | 2007-08 |  |  | W |
| 4 | 2007-09-01 | 2007-09 |  |  | W |
| 5 | 2007-10-06 | 2007-10 |  |  | W |
| 6 | 2007-11-03 | 2007-11 |  |  | W |
| 7 | 2007-12-03? | 2007-12 |  |  | W (Mon; likely typo for Sat 12-01) |
| 8 | 2008-01-05 | 2008-01 |  |  | W |
| 9 | 2008-02-02 | 2008-02 |  |  | W |
| 10 | 2008-03-01 | 2008-03 |  |  | W |
| 11 | 2008-04-05 | 2008-04 |  |  | W |
| 12 | 2008-05-03 | 2008-05 |  |  | W |
| 13 | 2008-06-07 | 2008-06 |  |  | W |
| 14 | 2008-07-05 | 2008-07 |  |  | W |
| 15 | 2008-08-02 | 2008-08 |  |  | W |
| 16 | 2008-09-06 | 2008-09 |  |  | W |
| 17 | 2008-10-04 | 2008-10 |  |  | W |
| 18 | 2008-11-01 | 2008-11 |  |  | W |
| 19 | 2008-12-06 | 2008-12 |  |  | W |
| 45 | 2011-02-05 | 2011-02 | The Otter Inn, Colaton Raleigh | PP and FF | B |
| 46 | 2011-03-05 | 2011-03 | Harberton | Shat Nav and ManPig | B |
| 47 | 2011-04-02 | 2011-04 |  |  | B (title only; 'to be done') |
| 48 | 2011-05-07 | 2011-05 | Venford Reservoir, Dartmoor | Shat Nav & Zombie | B |
| 49 | 2011-06-04 | 2011-06 | Newton Abbot | Mavid and Peanut | B |
| 50 | 2011-07-02 | 2011-07 | Dittisham | Big Foot and Shortie | B |
| 51 | 2011-08-06 | 2011-08 |  |  | B (title only; 'to be done') |
| 52 | 2011-09-03 | 2011-09 | Blackmoor Gate car park |  | B |
| 53 | 2011-10-01 | 2011-10 | Ashclyst Forest | Sorepoint and Paperwork | B |
| 54 | 2011-11-05 | 2011-11 | Exeter Imperial | FF and PP | B |
| 55 | 2011-12-03 | 2011-12 | Sportmans Arms, Hemborough |  | B |
| 56 | 2012-01-07 | 2012-01 |  |  | B (title only) |
| 57 | 2012-02-04 | 2012-02 |  |  | B (title only; empty body) |
| 58 | 2012-03-03 | 2012-03 | car park in the woods near Denbury | Shatnav and Zombie | B |
| 59 | 2012-04-07 | 2012-04 | Ivybridge Railway Station car park | HT2, Endosperm & Woof Woof | B |
| 60 | 2012-05-05 | 2012-05 | The Ness Car Park, Shaldon | Lark, Paraprick and VW | B |
| 61 | 2012-06-02 | 2012-06 |  |  | B (title only; 'to be done') |
| 62 | 2012-07-07 | 2012-07 | North Bovey | Bigfoot, Shortie and Rise 'n' Shine | B |
| 63 | 2012-08-04 | 2012-08 | Okehampton/Ashburton weekend |  | B (title only) |
| 64 | 2012-09-01 | 2012-09 |  |  | B (title only; empty body) |
| 65 | 2012-10-06 | 2012-10 |  | Cowpat, Meavy & HT2 | B |
| 66 | 2012-11-03 | 2012-11 | The Trout Inn, Tiverton | Sorepoint and Paperwork | B |
| 67 | 2012-12-01 | 2012-12 |  |  | B (image-only words; date = post date = 1st Sat) |
| 71 | 2013-04-06 | 2013-04 | Conitor House, Denbury Road, Newton Abbot | Archangel, Hotlips and Zoot | B (announcement) |
| 72 | 2013-05-04 | 2013-05 | Tavistock/Whitchurch (Down Rd / Whitchurch Rd) | That's Crap, She's Ready | B (title says 'Run 71'; body 'Run No: 69+3') |
| 73 | 2013-06-01 | 2013-06 | Cornworthy (Butt Lane football field after wedding clash) | Teararse & McFee | B |
| 74 | 2013-07-06 | 2013-07 | East Devon District Council offices, Sidmouth | Cousteau | B |
| 75 | 2013-08-03 | 2013-08 | Bridford Inn | Manpig, Forrest Stump & Shatnav | B (words say 'Run no. 75') |
| 76 | 2013-09-07 | 2013-09 | Stoke Fleming public toilets, nr Dartmouth | Shortie & Bigfoot | B |
| 77 | 2013-10-05 | 2013-10 | Wiscombe Wood, nr Southleigh | Sorepoint and Paperwork | B |
| 78 | 2013-11-02 | 2013-11 | Ivybridge Station | Gaffer and Gymslip | B |
| 79 | 2013-12-07 | 2013-12 | Malborough Village Hall car park | Cow Pat and Meavy Maid | B |
| 80 | 2014-01-04 | 2014-01 | Noss Marina car park, A379 Brixham-Kingswear | Man-Pig & Shatnav | B |
| 81 | 2014-02-01 | 2014-02 | Bantham beach car park (B: Sloop Inn) | Poacher | B |
| 82 | 2014-03-01 | 2014-03 | Aveton Gifford village car park | She's Ready, That's Crap & Hairy Mollusc | B (words say 'Run No 82') |
| 83 | 2014-04-05 | 2014-04 | Casey Jones Cafe / Romany Jones lay-by, Kingskerswell | Archangel and Shatnav | B |
| 84 | 2014-05-10 | 2014-05 | Harford Bunkhouse nr Ivybridge (2nd Sat, Gispert Gallop) |  | B |
| 85 | 2014-06-07 | 2014-06 | Labrador Bay car park, Teignmouth Rd |  | B (date from 'AGM after Saturday's run' post 06-11 + 1st-Sat; words post gives no date) |
| 86 | 2014-07-05 | 2014-07 | East Devon District Council offices, Sidmouth | Cousteau with Dirtband | B |
| 87 | 2014-08-02 | 2014-08 | Staddiscombe Sports Centre, Plymstock | HIV assisted by She's Ready | B |
| 88 | 2014-09-06 | 2014-09 | Hannahs, Seale-Hayne, Newton Abbot | Big Foot, Shortie & Rise n Shine | B |
| 89 | 2014-10-04 | 2014-10 | Knightshayes Court, Tiverton | Sorepoint and Paperwork | B |
| 90 | 2014-11-01 | 2014-11 | Dawlish Leisure Centre car park | 3D | B |
| 91 | 2014-12-06 | 2014-12 | Filham Country Park, Ivybridge | Gymslip & HIV | B (words say '91st Devon A to B') |
| 92 | 2015-01-03 | 2015-01 | Buckfastleigh train station car park | Hole in One | B |
| 93 | 2015-02-07 | 2015-02 | Princetown car park, Station Road | That's Crap and She's Ready | B (but a 2015-01-20 post says 'FEBRUARY 2nd MELDON RESEVOIR' — conflict) |
| 112 | 2016-09-03 | 2016-09 | Bracken Tor, Okehampton |  | P (Words page; 'Ashburton Away Weekend 02-04/09/16' is a separate event) |
| 113 | 2016-10-01 | 2016-10 | the Monks Retreat, Broadhempston | Big Foot, McFee, Rise & Shine & Shortie | P |
| 114 | 2016-11-05 | 2016-11 |  | Gymslip & Legover | P |
| 115 | 2016-12-03 | 2016-12 | Steps Bridge, Dunsford (B: Fingle Bridge Inn) |  | P ('Devon A2B December Trail 2016') |
| 116 | 2017-01-07 | 2017-01 |  | HIV (short trail near the ski slope) | P (announcement line only) |
| 117 | 2017-02-04 | 2017-02 | Ivybridge |  | P |
| 118 | 2017-03-04 | 2017-03 | Cheriton Bishop (B: Fingle Bridge Inn) |  | P ('Run No 118'; date derived = 1st Sat) |
| 120 | 2017-05-06 | 2017-05 | Cornworthy | Bigfoot, Shortie, Rise & Shine and Teararse | P (date derived = 1st Sat) |
| 122 | 2017-07-08 | 2017-07 | East Devon District Council car park, Sidmouth | Cousteau, Snowy, Hugo and Harry | B (post date 07-08) |
| 123 | 2017-08-05 | 2017-08 | White Cross car park |  | B (post date 08-05) |
| 124 | 2017-09-02 | 2017-09 | Labrador Bay / Teignmouth |  | B (title 'Words for the Labrador Bay / Teignmouth Hash 02 September 2017') |
| 125 | 2017-10-07 | 2017-10 | New House Baptist church car park, Smeatharpe | Twiggy | B (title 'Twiggy's shiggy, Smeatharpe 07 October 2017') |
| 126 | 2017-11-04 | 2017-11 | Fermoys Garden Centre, Ipplepen | McFee, No Style & Polecat | B + P |
| 127 | 2017-12-02 | 2017-12 | Ringmore |  | B (post date 12-02; words link only) |
| 128 | 2018-01-06* | 2018-01 |  |  | B (Jan words Drive link only) |
| 129 | 2018-02-03* | 2018-02 | Plympton Health Centre car park | That's Crap | B (date not in text) |
| 131 | 2018-05-05 | 2018-05 | Peak Hill car park, Sidmouth | Woody and Gymslip | B ('tomorrow (Saturday 5/5/18)') |
| 150 | 2019-12-07 | 2019-12 | former RAF station Harrowbeer, Roborough Down, Yelverton | She's Ready, HIV, Bilko | C + B(HOME) ('150th run') || — | 2020-01-04 | 2020-01 | ST228029 below Mount Pleasant Farm, Stockland, Honiton EX14 9DQ | R-Sole and JB | C (no run number in source) |
| — | 2020-02-01 | 2020-02 | Stantyway Farm, Otterton (verge parking) | Dropoff | C |
| — | 2020-03-07 | 2020-03 | Bedford Bridge car park, Yelverton PL20 7RY (PMT's birthday hash) | | C |
| — | 2020-07-04 | 2020-07 | Rees Centre car park, Plympton PL7 2PS (Independence Day / Mayflower 400 theme) | | C |
| — | 2021-08-07 | 2021-08 | Mewstone Ave, Wembury (what3words anchorman.amps.stopped) | | C |
| — | 2021-09-04 | 2021-09 | Blackborough Woods (~400m NW of EX15 2HE) | Sorepoint and Paperwork | C |
| — | 2021-10-02 | 2021-10 | Trendlebere Down middle car park (what3words intersect.slave.locals) | | C |

## Kennel metadata (deep-dive: nothing to change for this task)
Kennel profile already seeded (`kennels.ts:7205`) and verified live on the kennel page. Observations from this research, for the implementer (do not edit the seed unless you confirm it):
- `foundedYear: 2007` is **confirmed**: Sites archive `Run No 01 : 02-Jun-07` (source: `https://sites.google.com/site/devona2bh3/archives-2007-2010/words-archive-2007-08`), matching Half-Mind #1121.
- `scheduleRules` `FREQ=MONTHLY;BYDAY=1SA` 12:30 is consistent with every dated row 2007-2021 (one deliberate 2nd-Saturday exception, 2014-05-10).
- The blog's Contacts page (2019-11-25) names `a2bhareraiser@gmail.com` as the Hare Raiser address and the calendar's owner; the seed deliberately omits `contactEmail`; leave that decision to the owner.
- Logo, socials, hash cash: already set, not re-researched.

## Historical backfill
- Available: **90 loadable runs** (table above): 19 from the Sites list (2007-06 → 2008-12, date only), 55 from the Blogger feed (2011-02 → 2018-05), 8 from the blog Words page (2016-09 → 2017-05 where not already in the feed), 1 calendar `150th Run` (2019-12-07) and 7 calendar rows with detail (2020-01 → 2021-10). Fields: date, run number, venue (about 55), hares (about 40). The count of 90 = 83 numbered + 7 unnumbered; verify when freezing.
- **Known gaps (not loadable):** runs #20-#44 (2009-01 → 2011-01, about 25 runs; the Sites 2009-10 words page is empty), 2013-01 → 2013-03, 2015-03 → 2016-08, 2018-04 → 2019-11 (other than 2018-05), and 2021-11 → 2024-05. Drive-linked words for Dec 2017 → Apr 2019 exist but were not opened (a download needs approval; a later pass could read them for venue + hares and add about 12 rows, #130-#142, Apr 2018 → Apr 2019).
- Plan: one-shot `scripts/backfill-da2b-history.ts` + frozen `scripts/data/da2b-history.json` (the H7 / Devonport pattern). Source stays `upcomingOnly: true`; do not touch the HC source config.

**Frozen-dataset validation (run before shipping):**
1. PII scrub: `grep -n '@'` and phone-like patterns on the JSON; the calendar and Contacts page carry e-mail addresses and a phone number: none may reach a row. Leave out any "words" prose.
2. Run-number sequence: monotonic; for consecutive numbered rows the date gap should be 28-35 days (flag `< 25` or `> 40`), except the documented 2014-05-10 (2nd Saturday, gap 35 days), and rows adjacent to the March 2018 skip.
3. Date sanity: every date is a Saturday (flag the run 7 `2007-12-03` Monday and decide).
4. Seam: no row on or after `2024-06-01`; no duplicate (date, runNumber).
5. Field bleed: `hares` / `location` containing `:` or `Hares` probably means a missed label boundary.
6. Re-check venue text of each announcement vs words post for the same run (e.g. 2017-03 `A Cheriton Bishop / B Fingle Bridge Inn`, 2016-12 `Steps / Bridge Dunsford` vs `Fingle Bridge`): keep Point A as `location`.

## Ready-to-paste seed
**None.** No `kennels.ts`, `aliases.ts` or `sources.ts` change: the kennel and the `Devon A2B Harrier Central` source (type `HARRIER_CENTRAL`, `upcomingOnly: true`, `kennelCodes: ["da2b"]`) already exist.

## Adapter notes / loader plan
No adapter. Loader sketch (illustrative, model on the real `scripts/backfill-devonport-h3-history.ts`):
```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/da2b-history.json";

runBackfillScript({
  sourceName: "Devon A2B Harrier Central",
  kennelTimezone: "Europe/London",
  label: "Loading frozen Devon A2B (da2b) 2007-2021 archive",
  fetchEvents: async () => { /* throw if empty; assert no row >= 2024-06-01 */ return history as RawEventData[]; },
});
```
**⚠️ Claude Code must verify against current types:** `RawEventData` field names (`kennelTags: string[]` NOT `kennelTag`, `date` as `YYYY-MM-DD`, `startTime` `"HH:MM"`, `runNumber`, `location`, `hares`, `sourceUrl`); `scripts/lib/backfill-runner.ts` signature and whether it already filters future-dated rows; that dates are UTC-noon-safe through the merge pipeline; and `friendlyKennelName("DA2B", "Devon A to B Hash House Harriers")` (`shortName.length ≤ 4`) — the live rows already show `Devon A2B #N`, so it is probably fine, but run `npx tsx -e 'import {friendlyKennelName} from "./src/pipeline/merge"; console.log(friendlyKennelName("DA2B","Devon A to B Hash House Harriers"));'` before loading. Set `sourceUrl` per row to the post or archive page the row came from (blog post permalink from the feed's `link rel=alternate`; the Sites list page for W rows; `https://devonatobh3.blogspot.com/p/diary.html` for C rows); never invent one.

## Deep-dive checklist (nothing deferred)
- [x] logo / foundedYear / socials / schedule / hashCash: already in seed; foundedYear confirmed by archive  [x] description n/a
- [x] source live-verified (blog feed 81/81, Words page, Google Site, calendar)  [x] history depth/pagination assessed (above)
- [x] coord sanity (none)  [x] end times (none)  [x] kennelCode unchanged  [x] `kennelCodes` guard already set on the HC source
- [x] pre-existing prod events: none before 2024-06-01  [ ] Drive-linked words (Dec 2017 → Apr 2019) not opened — optional follow-up

## Implementation gotchas (for Claude Code)
- `config.upcomingOnly: true` is already set on the HC source, which is what stops `reconcile.ts` cancelling the loaded rows. Verify it is still true in `sources.ts` before applying.
- Do **not** add the Google Calendar as a source: placeholder entries (`vytbc`) would create ~46 phantom future/past events and personal appointments sit in the same calendar.
- Do **not** add the Blogger feed as a source: it stopped 2018-08-27 and a live source with `upcomingOnly` has nothing to scrape. The frozen JSON is the right shape.
- Sonar: keep any parsing helper out of the repo (throwaway). The loader has no regex.
- Tests: if you add one, `beforeEach(vi.restoreAllMocks)`.

---

_Implementation directive is at the top of this file (**▶ FOR CLAUDE CODE**). The whole file is the brief._
