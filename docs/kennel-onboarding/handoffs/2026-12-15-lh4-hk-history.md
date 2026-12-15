# Onboarding Handoff — Ladies H4 (lh4-hk, Hong Kong) history backfill, 121 runs (2002–2024) — 2026-12-15

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> History backfill for the **live** kennel `lh4-hk` (page slug `hong-kong-ladies-h4`). No new kennel, alias, region, source, adapter or migration. Put `Closes #3322` in the PR body.
> 1. Branch off a clean `main`: `onboard/lh4-hk-history-20261215`.
> 2. Copy `docs/kennel-onboarding/handoffs/2026-12-15-lh4-hk-history.data.json` to `scripts/data/lh4-hk-history.json` (a plain array of 121 rows).
> 3. Add the loader `scripts/backfill-lh4-hk-history.ts` (see **Ready-to-paste loader**). Put the tier rules and the held-out list in its header comment.
> 4. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 5. Dry-run the loader. Expect `Total parsed: 121`, range 2002-05-28 → 2024-07-30, 0 skipped.
> 6. Query prod read-only for `lh4-hk` events before 2026-12-01. Expect none. **DO NOT apply or seed.**
> 7. **Check geocoding before asking the owner to apply.** Locations are free text. Geocode them the way merge does and confirm they land in Hong Kong. The riskiest are "Disneyland", "Prince Edward", "Aberdeen Boat Club", "Aberdeen Country Park", "Happy Valley", "Discovery Bay" and "Gold Coast shopping complex". Add ", Hong Kong" to any that don't.
> 8. ⚠️ **Check titles.** The live adapter writes "Ladies H4 Run #N", and the lettered rows copy that. Numbered rows leave `title` undefined, so merge writes its own default. If the two look different on the page, set "Ladies H4 Run #N" on the untitled numbered rows.
> 9. Open the PR with the dry-run output and the apply command (`BACKFILL_APPLY=1`), label `backfill-pending`.
> 10. **After the owner applies:** check `created` is about 121 and `blocked=0`, then spot-check https://www.hashtracks.xyz/kennels/hong-kong-ladies-h4. The oldest run should be #1620 on 2002-05-28.
>
> **Smaller options, if the owner prefers.** Say in the PR which one you shipped, and change the row count in the loader.
> - Tiers A + B only (84 rows): drop the rows marked C in the table below.
> - Only the 4 runs named in the issue: #2719, #2720, #2727 and #2773.

## Summary
- Type: **history backfill** (issue #3322, `historical-events-gap`)
- Adapter: none. Frozen JSON + a small loader (~40 lines).
- One-line: the issue lists 4 past runs on the current site. The kennel's former domain, `hkladieshash.com`, survives in the Internet Archive with newsletters from 2002 to 2009. Those give 116 more, and a 2021 capture of the current site gives 1 more.

## Dedup result
- Kennel is live: `lh4-hk` in `prisma/seed-data/kennels.ts`. Source "Ladies H4 Hareline" is in `sources.ts` (`HTML_SCRAPER`, `scrapeDays: 365`, no `config`).
- No earlier delivery: no `handoffs/*lh4-hk*`, no `scripts/data/*lh4-hk*`, and `gh pr list --state all --search "lh4-hk backfill"` shows only #3250, #3373, #1725 and #639, none of which loads history.
- Prod overlap: the kennel page (curl 200, 2026-12-15) carries 18 runs, #2895 (2026-12-01) to #2912 (2027-04-06). Every row here is older. ⚠️ The database was not queried, so step 6 must confirm.

## Live source verification ✅
- **Current site** `https://hkladiesh4.wixsite.com/hklh4` (curl 200, server-rendered text):
  - `/photo-albums`: `#2719-Sha Tin` / `Hares: Ruth & Sheila ~ 18th July 2023`; `#2720 ~ Braemar Hill` / `Hare: Emma ~ 25 July 2023`; `#2727 Tung Chung` / `12 Sep 2023`.
  - `/nextrun`: one flyer **image**, read by eye: `Tsim Sha Tsui East`, `30 Jul 24`, `#2773`, `Hare: Frankie`, `Middle Rd Children's Playground`, `Time: Wimps 18.45 / Rambo's 19.00`.
  - `/hareline`: forward runs only, #2897 to #2912 on 2026-12-15. No archive.
- **Former site** `hkladieshash.com`, now NXDOMAIN. The Wayback CDX index lists 109 HTML captures from 2002 to mid-2012. I fetched all but one (`GMs Page.htm`, 404) as raw bytes with `https://web.archive.org/web/<ts>id_/<url>`.
  - **It is the same kennel.** Its title is "LADIES OF THE HONG KONG HASH HOUSE HARRIERS", and it uses the same LH4 name and Tuesday runs. The numbering carries on too: #1985 on 23 Jun 2009 (old domain) to #2563 on 14 Jul 2020 (current site) is 578 numbers in 577 weeks.
  - Header lines, verbatim: `RUN 1628 - 9 July 2002`, `Run No. 1758` / `4Jan2005`, `Run 1893 7 Aug. 2007 Hares: Chas & Linda`, `RUN No. 1961 20 Jan 09 HARES : Maggie & May`.
  - The 2002–2006 home pages are only redirects (`<meta http-equiv="refresh" … pages/854608/index.htm>`). The content is in the `/page8546xx.htm` and `/pages/8546xx/` captures.
- Captures from 2010 to 2012 hold no run text. By 2019 the domain served an unrelated Chinese directory page.

| Field | n filled / 121 | Notes |
|---|---|---|
| `runNumber` | 114 | 7 runs had letters or unclear numbers (below) |
| `hares` | 81 | tiers A and B only. Surnames dropped |
| `location` | 73 | start area from the header, announcement or write-up; short place names |
| `title` | 16 | only where the newsletter names the run; the rest stay undefined |
| `startTime` | 14 | **only where a newsletter or flyer states one** |
| coords / `locationUrl` / `cost` / `endTime` / `description` | 0 | not loaded |

- **Don't fill `startTime` with the adapter's 18:45 default.** Issue #3321 is still open on whether this kennel starts at 18:45 or 19:00. For #2773 the row uses 18:45, the walkers' start.

## Tiering (how dates were decided)
- **A, dated (60):** a write-up, photo album or flyer with its own date, or a dated announcement captured on or after the run day. An announcement shows the run was scheduled, not that it happened; these are marked in the table.
- **B, undated write-up (24):** the write-up proves the run happened but its header has no date. The date is the weekly Tuesday slot, and dated runs on both sides agree with it exactly.
- **C, planned (37):** only a hareline or an advance announcement. Loaded because the weekly count lands exactly on the next dated run. The exceptions are #1621 and #1622, which follow dated #1620 by one and two weeks; the numbering jumped soon after. **Planned hares and venues are left out.** The weakest are #1634–#1645: the next dated run is almost a year later.

All 121 dates are different Tuesdays and the run numbers only go up. No run was added just because it fits the sequence: every row appears in a capture.

Between consecutive numbered rows, weeks and numbers match everywhere except:

| From | To | Weeks | Numbers | Why |
|---|---|---|---|---|
| #1622 (11 Jun 2002) | #1626 (25 Jun 2002) | 2 | 4 | the hareline goes from #1623 (18 Jun) to #1626 (25 Jun) |
| #1941 (8 Jul 2008) | #1959 (18 Nov 2008) | 19 | 18 | one week missing; no captures in between |
| #1959 (18 Nov 2008) | #1960 (13 Jan 2009) | 8 | 1 | the seven lettered runs |
| #1963 (3 Feb 2009) | #1983 (9 Jun 2009) | 18 | 20 | numbering jumped; no captures in between |
| #1985 (2009) | #2563 (2020) | 577 | 578 | 11-year gap |
| #2563 (2020) | #2719 (2023) | 157 | 156 | 3-year gap |

## Corrections and judgement calls
1. **Lettered runs.** After #1959 the club used `1959A`, `1959B` and so on up to 6 Jan 2009. These rows have no `runNumber`, and the label goes in the title, for example "Ladies H4 Run #1959A". The 30 Dec run is called `1960` in its write-up and `1959F` in the hareline, so it carries only "Blue Run".
2. **1959A** is headed `2 Dec 08`, the same as 1959B. Its text calls the 18 Nov run "last week", so it is set to 25 Nov 2008.
3. **#1963** is headed `3 Jan 09`, a Saturday between #1962 (27 Jan) and #1964 (10 Feb). It is set to 3 Feb 2009.
4. **#1922** is headed `No.1921` in its announcement for 26 Feb 2008. The real #1921 write-up is on the same page and #1923 is 4 March.

## Held out (not loaded)
| What the source says | Why |
|---|---|
| `#2020 ~ #2025`, `August 2023` (photo album) | numbering typo, and no date for each run |
| `08Feb ~ Peng Chau ~ 19.00` (nextrun, captured 2022-05-26) | no run number or year; flyer image not archived |
| `RUN 1693 14 October 2003` | that date is #1694's slot, so the number or the date is wrong |
| #1623 (18 Jun 2002) | planned only, right where the numbering jumps: #1626 is a week later, so either number could be wrong |
| #1926 `26 March 08` | a Wednesday; the weekly slot was 25 March |
| #1942–#1948 (15 Jul to 26 Aug 2008) | planned only; the next dated run is off the weekly count |
| #1964–#1968 (10 Feb to 10 Mar 2009) | planned only; same reason |
| #1986–#1989 (30 Jun to 21 Jul 2009) | planned only; no later dated run nearby |
| Discovery Bay run (captured 2004-04-29) | no number or date |
| Macau farewell weekend, 7–9 Sep 2007 | away weekend, unnumbered |
| 2000th run celebrations, 23–26 Oct 2009 (gallery index) | multi-day event, unnumbered |

No dated entry was found for #1990–#2562, #2564–#2718, #2721–#2726, #2728–#2772 or #2774–#2894, or for the shorter gaps between the rows below.

## Privacy
The old newsletters carry members' phone numbers, emails, surnames and jokes about named people. The JSON has only run facts. A scan of every text field for `@` and 8-digit numbers finds none. **Don't copy newsletter text into `description`.**

## Reconcile safety
`reconcileStaleEvents` looks back only `days` (365 for this source), and the newest row is from July 2024, so no scrape can cancel these rows. The source needs no config change. Don't raise `scrapeDays` on it later without setting `upcomingOnly: true`.

## Ready-to-paste loader
Modelled on `scripts/backfill-zh4-history.ts`. ⚠️ Check the imports against the current file.

```ts
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/lh4-hk-history.json";

const EXPECTED_ROWS = 121;

runBackfillScript({
  sourceName: "Ladies H4 Hareline",
  kennelTimezone: "Asia/Hong_Kong",
  label: "Loading frozen Hong Kong Ladies H4 (lh4-hk) newsletter archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`lh4-hk-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

## Kennel metadata
Nothing to change. #3320 already added the logo, founding year, Facebook group and hash cash. Open on this kennel: #3321 (start time) and #3323 (trail type stored as location).

## Rows loaded
Hares, venue and time are in the JSON. Full capture links are in each row's `sourceUrl`.

| Run | Date | Tier | Capture | Note |
|---|---|---|---|---|
| 1620 | 2002-05-28 | A | 20020602085305 |  |
| 1621 | 2002-06-04 | C | 20020602195316 | announced; one week after dated #1620 |
| 1622 | 2002-06-11 | C | 20020602195225 | plan; two weeks after dated #1620 |
| 1626 | 2002-06-25 | C | 20020602195225 | plan; leads to #1628 on 9 July |
| 1627 | 2002-07-02 | C | 20020602195225 | plan; leads to #1628 on 9 July |
| 1628 | 2002-07-09 | A | 20020718103143 | header "Judith and Roger" |
| 1632 | 2002-08-06 | A | 20020811040611 | header "Davina and Graeme" |
| 1634 | 2002-08-20 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1635 | 2002-08-27 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1636 | 2002-09-03 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1637 | 2002-09-10 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1638 | 2002-09-17 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1639 | 2002-09-24 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1640 | 2002-10-01 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1641 | 2002-10-08 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1642 | 2002-10-15 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1643 | 2002-10-22 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1644 | 2002-10-29 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1645 | 2002-11-05 | C | 20020811042440 | plan; weekly run-on reaches #1695 on 21 Oct 2003 (long gap) |
| 1695 | 2003-10-21 | A | 20031030221300 | announcement; number and hares from the hareline page 20031030220517 |
| 1696 | 2003-10-28 | C | 20031030220517 | plan; weekly run-on reaches #1716 on 16 Mar 2004 |
| 1697 | 2003-11-04 | C | 20031030220517 | plan; weekly run-on reaches #1716 on 16 Mar 2004 |
| 1698 | 2003-11-11 | C | 20031030220517 | plan; weekly run-on reaches #1716 on 16 Mar 2004 |
| 1716 | 2004-03-16 | A | 20040324200829 |  |
| 1718 | 2004-03-30 | C | 20040429235913 | plan; leads to #1721 on 20 Apr |
| 1719 | 2004-04-06 | C | 20040429235913 | plan; leads to #1721 on 20 Apr |
| 1720 | 2004-04-13 | C | 20040429235913 | plan; leads to #1721 on 20 Apr |
| 1721 | 2004-04-20 | A | 20040429110900 | header "TUES 20 APRIL", year from capture |
| 1758 | 2005-01-04 | A | 20050111192926 | David's Memorial Run |
| 1759 | 2005-01-11 | A | 20050112045701 | Bike Run; announcement |
| 1760 | 2005-01-18 | C | 20050112045008 | plan; leads to #1762 on 1 Feb |
| 1761 | 2005-01-25 | C | 20050112045008 | plan; leads to #1762 on 1 Feb |
| 1762 | 2005-02-01 | A | 20050207044100 | header spells it "Mui Wu" |
| 1763 | 2005-02-08 | C | 20050112045008 | plan; weekly run-on reaches #1767 on 8 Mar |
| 1764 | 2005-02-15 | C | 20050112045008 | plan; weekly run-on reaches #1767 on 8 Mar |
| 1767 | 2005-03-08 | A | 20050313072932 | header "Mid Levels" |
| 1848 | 2006-09-26 | A | 20061004034309 | header "26 Sept", year from capture |
| 1849 | 2006-10-03 | A | 20061004034309 | announcement |
| 1850 | 2006-10-10 | C | 20061004034309 | plan; weekly run-on reaches #1858 on 5 Dec |
| 1851 | 2006-10-17 | C | 20061004034309 | plan; weekly run-on reaches #1858 on 5 Dec |
| 1852 | 2006-10-24 | C | 20061004034309 | plan; weekly run-on reaches #1858 on 5 Dec |
| 1857 | 2006-11-28 | B | 20061205054255 |  |
| 1858 | 2006-12-05 | A | 20061205054255 | announcement captured on the run day, before the run |
| 1859 | 2006-12-12 | C | 20061205054255 | plan; weekly run-on reaches #1872 on 13 Mar 2007 |
| 1860 | 2006-12-19 | C | 20061205054255 | plan; weekly run-on reaches #1872 on 13 Mar 2007 |
| 1861 | 2006-12-26 | C | 20061205054255 | plan; weekly run-on reaches #1872 on 13 Mar 2007 |
| 1871 | 2007-03-06 | B | 20070315223744 |  |
| 1872 | 2007-03-13 | A | 20070315223744 | announcement |
| 1873 | 2007-03-20 | C | 20070315223744 | plan; weekly run-on reaches #1885 on 12 June |
| 1874 | 2007-03-27 | C | 20070315223744 | plan; weekly run-on reaches #1885 on 12 June |
| 1884 | 2007-06-05 | B | 20071225075130 |  |
| 1885 | 2007-06-12 | A | 20071225075130 | AGM Run |
| 1886 | 2007-06-19 | A | 20071225075130 |  |
| 1887 | 2007-06-26 | A | 20071225075130 |  |
| 1888 | 2007-07-03 | A | 20071225075130 |  |
| 1889 | 2007-07-10 | B | 20071225075130 | header "Disco Bay" |
| 1890 | 2007-07-17 | A | 20071225075130 |  |
| 1891 | 2007-07-24 | A | 20071225075130 | Bike Run |
| 1892 | 2007-07-31 | A | 20071225075130 |  |
| 1893 | 2007-08-07 | A | 20071225075130 |  |
| 1894 | 2007-08-14 | A | 20071225075130 |  |
| 1896 | 2007-08-28 | A | 20071225075130 |  |
| 1897 | 2007-09-04 | A | 20071225075130 |  |
| 1898 | 2007-09-11 | A | 20071225075130 |  |
| 1899 | 2007-09-18 | A | 20071225075130 |  |
| 1900 | 2007-09-25 | B | 20071225075130 | LH4's 1900th & Mid-autumn Festival Run; Mid-Autumn Festival was 25 Sep 2007 |
| 1901 | 2007-10-02 | A | 20071225075130 | Ruth & Roger's Bike Hash; "TUESDAY 2ND OCT", year from neighbours |
| 1903 | 2007-10-16 | A | 20071225075130 |  |
| 1904 | 2007-10-23 | A | 20071225075130 |  |
| 1905 | 2007-10-30 | B | 20071225075130 |  |
| 1906 | 2007-11-06 | B | 20071225075130 |  |
| 1907 | 2007-11-13 | B | 20071225075130 | header "XGMs Roisin & Grace" |
| 1908 | 2007-11-20 | B | 20071225075130 |  |
| 1910 | 2007-12-04 | B | 20071225075130 |  |
| 1911 | 2007-12-11 | B | 20071225075130 |  |
| 1912 | 2007-12-18 | B | 20071225075130 | LH4's Christmas Run 2007 - The Colliseum to Wanchai |
| 1913 | 2007-12-25 | A | 20080228223809 | Christmas Day Run; start and place from the 20071225075130 announcement |
| 1914 | 2008-01-01 | A | 20080228223809 | "first day of 2008" |
| 1915 | 2008-01-08 | A | 20080228223809 | second write-up "Jan 8th,2008-Sai Wan Ho" |
| 1916 | 2008-01-15 | B | 20080228223809 |  |
| 1917 | 2008-01-22 | B | 20080228223809 |  |
| 1918 | 2008-01-29 | B | 20080228223809 |  |
| 1919 | 2008-02-05 | B | 20080228223809 | text: the day before Chinese New Year's Eve, which was 6 Feb 2008 |
| 1920 | 2008-02-12 | B | 20080228223809 |  |
| 1921 | 2008-02-19 | B | 20080228223809 |  |
| 1922 | 2008-02-26 | A | 20080228223809 | announcement header says "No.1921" (typo: 1921 is the previous write-up, 1923 is 4 March) |
| 1923 | 2008-03-04 | A | 20081211063755 | date from hareline 20080228223809 |
| 1924 | 2008-03-11 | A | 20081211063755 | date from hareline 20080228223809 |
| 1925 | 2008-03-18 | C | 20080228223809 | plan; leads to #1927 on 1 Apr |
| 1927 | 2008-04-01 | A | 20080510144159 |  |
| 1928 | 2008-04-08 | A | 20080510144159 | "April 8th" in text, year from neighbours |
| 1929 | 2008-04-15 | B | 20080510144159 |  |
| 1931 | 2008-04-29 | B | 20080510144159 | junk trip; 6:30 pm was the boat time |
| 1932 | 2008-05-06 | A | 20080510144159 | announcement |
| 1933 | 2008-05-13 | C | 20080510144159 | plan; weekly run-on reaches #1940 on 1 July |
| 1934 | 2008-05-20 | C | 20080510144159 | plan; weekly run-on reaches #1940 on 1 July |
| 1937 | 2008-06-10 | B | 20080714111659 |  |
| 1938 | 2008-06-17 | B | 20080714111659 |  |
| 1939 | 2008-06-24 | B | 20080714111659 |  |
| 1940 | 2008-07-01 | A | 20080714111659 | text: "1st July March" the same day, "exactly 3pm" |
| 1941 | 2008-07-08 | B | 20080714111659 |  |
| 1959 | 2008-11-18 | A | 20090208005438 |  |
| – | 2008-11-25 | A | 20090208005438 | Ladies H4 Run #1959A; header says "2 Dec 08", same as 1959B; text calls the 18 Nov run "last week" |
| – | 2008-12-02 | A | 20090208005438 | Ladies H4 Run #1959B |
| – | 2008-12-09 | A | 20090208005438 | Ladies H4 Run #1959C; start from the 20081211063755 announcement |
| – | 2008-12-16 | A | 20090208005438 | Ladies H4 Run #1959D; Christmas run; start from the 20081211063755 announcement |
| – | 2008-12-23 | A | 20090208005438 | Ladies H4 Run #1959E; Red Run |
| – | 2008-12-30 | A | 20090208005438 | Blue Run; write-up says "1960", hareline said "1959F (Blue Run)"; 1960 is 13 Jan |
| – | 2009-01-06 | A | 20090208005438 | Ladies H4 Run #1959F; header "1959F"; the hareline gave that label to 30 Dec |
| 1960 | 2009-01-13 | A | 20090208005438 | bike run |
| 1961 | 2009-01-20 | A | 20090208005438 |  |
| 1962 | 2009-01-27 | A | 20090208005438 |  |
| 1963 | 2009-02-03 | A | 20090208005438 | header says "3 Jan 09"; text is just after Chinese New Year (26 Jan 2009), between #1962 and #1964 |
| 1983 | 2009-06-09 | A | 20090628050106 | AGM night |
| 1984 | 2009-06-16 | A | 20090628050106 |  |
| 1985 | 2009-06-23 | A | 20090628050106 | Mysterious Summer Solstice; announcement |
| 2563 | 2020-07-14 | A | see `sourceUrl` | "14th July 2020 7pm #2563 - Sai Kung"; announcement, flyer image not archived |
| 2719 | 2023-07-18 | A | see `sourceUrl` | photo album |
| 2720 | 2023-07-25 | A | see `sourceUrl` | photo album |
| 2727 | 2023-09-12 | A | see `sourceUrl` | photo album |
| 2773 | 2024-07-30 | A | see `sourceUrl` | read from the flyer image: "Wimps 18.45 / Rambo's 19.00" |
