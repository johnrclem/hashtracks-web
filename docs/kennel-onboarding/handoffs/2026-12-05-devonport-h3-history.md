# History Backfill Handoff — Devonport H3 (Tasmania) — 2026-12-05

Issue: #2952

> ## ▶ FOR CLAUDE CODE — implement this entire file
> 1. Branch off a clean `main`: `onboard/devonport-h3-history-20261205`.
> 2. Move `2026-12-05-devonport-h3-history.data.json` (next to this file) to `scripts/data/devonport-h3-history-2.json`.
> 3. Add `scripts/backfill-devonport-h3-history-2.ts`, a copy of `scripts/backfill-devonport-h3-history.ts` loading that file (same `sourceName` "Devonport H3 Blogger Feed", `kennelTimezone: "Australia/Hobart"`).
> 4. Dry run, check the counts below, run `npx tsc --noEmit`, lint, tests. Open a PR with `Closes #2952`. Apply only through the repo's normal backfill approval.
> 5. **Read "Source health" first.** It is a separate problem from the backfill.

## Source health (needs the owner's attention)
- `dhash.com` and `www.dhash.com` return **NXDOMAIN** (checked 2026-12-05 via 1.1.1.1, 8.8.8.8 and dns.google).
- The registry (https://rdap.verisign.com/com/v1/domain/dhash.com) shows status `client hold`, `client transfer prohibited`; last changed 2026-11-21; expiration 2027-11-20. Why it is on hold is unknown.
- The posts are still served by blog ID: `https://www.blogger.com/feeds/7231198193475707740/posts/default?alt=json` (HTTP 200, 1,427 posts).
- **Not checked:** whether the live adapter still works. It looks the blog up by the `dhash.com` URL through the Blogger API.
- Newest post is Run 2331, published 2026-08-28; its hareline ends with Run 2344 on 30/11. The kennel may be posting elsewhere or may have paused.
- Source URLs in the data are `dhash.com` post links, which do not open while the domain is on hold.

## Summary
- Type: history backfill for an existing kennel. No seed or adapter change.
- **366 runs**, 2012-02-20 to 2025-07-14: 28 fill the Jan–Jul 2025 gap (#2246–#2273), 338 predate April 2024.
- Filled: runNumber 362, hares 353, location 363, cost 351. `startTime` on all (parsed, else the 18:45 default).
- By construction the data excludes every run number and date already in `scripts/data/devonport-h3-history.json`. Production rows were not queried.

## Dedup checks
- No `*-devonport-h3-history*.md` handoff before this one. The existing script and data cover 2024-04-01 to 2026-08-31 with no rows for Jan–Jun 2025.
- PR search "devonport backfill" (retried 2026-12-05): the only Devonport backfill PR is #2738, the original 88 runs.

## How the data was made
Throwaway parser over all 1,427 posts: titles `Run N` / `RUN N` / `Run No. N` / `Amended Run N`; labels `Hare`, `Hares`, `Hare/s`, `Where`, `When`, `Cost`, `What : Cost`. The repo's `parseAnnouncement` yields only the 88 loaded rows, mainly because it needs a year and no ordinal suffix. A year missing from `When` was inferred from the publish date. `Notes` and body text were left out.

## Decisions to check
- **Not loaded, same date as the preceding run** (probably a date typo; the date in brackets is inferred from the weekly sequence, not stated): #1896 2017-10-16 (10-23), #2161 2023-04-17 (04-24), #2167 2023-05-29 (06-05).
- **Not loaded, date is not a Monday:** #1731 2014-08-17, #1904 2017-12-19.
- **runNumber removed** on 2017-07-17, 07-24, 08-21, 08-28: the posts reuse 1862, 1863, 1867, 1868, already used in Feb–Apr 2017 (the sequence suggests 1882, 1883, 1887, 1888).
- **Not extracted:** posts with no readable `When:` line (including #2021–#2024, month missing), and recap posts. 2013, 2015 and most of 2012, 2014 and 2016 are largely absent. This is not the whole archive.
- Locations include private street addresses exactly as the kennel published them. Review them as for the earlier backfill.
