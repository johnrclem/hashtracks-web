# Onboarding Handoff — BSSH3 (Bangkok, Thailand) website source-add + 2-run backfill — 2026-12-12

> ## ▶ FOR CLAUDE CODE — implement this entire file, end to end
> Source-add for the **live** kennel `bssh3`. No new kennel, alias, region or profile change.
> Put `Closes #3264` and `Closes #3265` in the PR body. Read **Decisions** first: #3264's "trail
> locations" half is delivered as a labelled link, not as the event's location.
> 1. Branch off a clean `main`: `onboard/bssh3-website-20261212`.
> 2. Add the adapter (`src/adapters/html-scraper/bangkok-saturday-hash.ts` + test), the registry
>    route and the `Source` row below.
> 3. **Correct** the existing `scripts/backfill-bssh3-ko-samet.ts`. Do not add a second loader.
>    Its dates are one day early and its start time is made up (see **Historical backfill**).
> 4. **Live-verify the adapter directly** (no DB write) per `.claude/rules/live-verification.md`.
>    On 2026-12-12 a read-only prototype gave 36 rows, **20 in a 365-day window**, 2025-12-20 → 2027-08-28.
>    **DO NOT run `npx prisma db seed` here.**
> 5. `eval "$(fnm env)" && fnm use 24 && npx tsc --noEmit && npm run lint && npm test`.
> 6. Open a PR with the live-verification output and the backfill dry run.
> 7. **Post-merge runbook (separate step):**
>    - `git checkout main && git pull`; confirm each file landed (`git log -1 -- <path>`).
>    - `eval "$(fnm env)" && fnm use 24`, then `npx prisma db seed`.
>    - Scrape "BSSH3 Website" from `/admin/sources`.
>    - Dry-run, then apply the backfill (`BACKFILL_APPLY=1 npx tsx scripts/backfill-bssh3-ko-samet.ts`).
>    - Spot-check https://www.hashtracks.xyz/kennels/bssh3 against **Expected result**.

## Summary
- Type: **source-add** + 2-row backfill
- Adapter: `HTML_SCRAPER`, **new** small JSON adapter (not config-only)
- Effort estimate: ~90–120 LoC adapter + ~80 LoC tests, 1 registry line, 1 seed row, ~10 changed lines in an existing script
- One-line: the kennel site has a public JSON feed with every run since 2024 and the schedule to August 2027; Meetup only lists two runs ahead.

## Dedup result
- Kennel: live (`bssh3` in `sitemap-kennels.xml`, 532 slugs, 2026-12-12); seeded at `prisma/seed-data/kennels.ts:5543`
- Existing source: "BSSH3 Meetup" (`prisma/seed-data/sources.ts:7251`, trust 7, `upcomingOnly: true`). Working; keep it.
- Website as a source: none in `prisma/` or `src/`. No earlier BSSH3 handoff.
- **Why #3265 was not skipped as "already delivered":** PR #919 (merged 2026-04-24) added a script for
  runs 10 and 11, but neither run is on the live page today, and the script's dates are wrong.
- In flight: PR #3483 (open on 2026-12-12) sets run numbers on 21 past BSSH3 events. It does not
  overlap with this work, and either can land first.

## Decisions
**1. Trust 6, below Meetup's 7.** Meetup stores the *meeting point* (usually CHARM Bistro, where the bus
leaves). The website's `location_name` is usually where the *trail* is. At trust 7 or more the website
would replace the place people have to turn up at. At 6, `merge.ts` only fills blanks on Meetup events.

**2. Never emit `location`.** `meet_time` (13:45) is the time at the meeting point, so pairing it with the
trail site would send people to the wrong place. This matters for runs Meetup hasn't posted yet, where
nothing would correct it. Put the place in `description` and in a labelled link instead.

**3. Use `externalLinks` for the place.** Every Meetup event already has a description, so the website's
won't show on those. `merge.ts` queues `event.externalLinks` after the upsert whatever the trust level
(`queueEventLinks(targetEventId, …)`), and `getLabelForUrl` shows a custom label as is. So a
`Run location: Khlong Ta Phoem Pier` link appears on Meetup-owned events too.
- Where it shows: in the event page's "Sources" menu (`SourcesDropdown`) and as a footer button in the
  hareline side panel (`EventDetailPanel`), not in the Location block. **If the owner wants it more visible,
  use `Refs #3264` instead of `Closes`.**
- What this does **not** fix: runs with a blank `maps_link` (#20, #22, #23 and #29 in today's window) get
  no such link, so their place won't show on Meetup-owned events.

**4. Run 23 becomes its own event (owner may object).** Meetup has one two-day event, "The 22th & 23rd …",
which HashTracks stores on 2026-05-30. The website lists #22 (30 May, Ko Lan) and #23 (31 May, Pattaya,
"Outstation Hangover Run") separately. The 365-day scrape will create 2026-05-31 #23. That is
recommended, since the kennel counts it as a run. To prevent it, skip run 23 in the adapter.

## Live source verification ✅
- Source: `https://bangkoksaturdayhash.com/api/get_runs.php` — HTTP 200, `content-type: application/json`,
  plain curl, no auth, `cache-control: no-store`. `robots.txt`: `User-agent: * / Allow: /`.
- The domain resolves (`NOERROR`). The pages are a client-rendered React app (Hostinger Horizons, 1,897-byte
  shell), and the app's own bundle calls this endpoint for `/past-events` and `/events`. No `browserRender` needed.
- Events seen: **36**, #1 2024-08-31 → #36 2027-08-28. 29 are dated up to today, 7 are in the future.
- Source-count parity: `totalItems: 36`, 36 items. Ratio 100%.
- Pagination: none seen. `limit=2` still returned all 36, so `limit` is ignored.
- Verbatim rows (some fields trimmed):

```json
{"id":"e3e12adf87d30f","run_number":"28","date":"2026-11-28","location_name":"Khlong Ta Phoem Pier","maps_link":"https://maps.app.goo.gl/GMFgNZoeTz1eszfNA","photos_link":"","description":"","meet_time":"13:45:00","start_time":"15:00:00","price":"500.00","status":"past"}
{"id":"9f219a338d6635","run_number":"29","date":"2026-12-12","location_name":"Sam Yot MRT (meet) - Motu Bangkok (finish)","maps_link":"","photos_link":"","description":"","meet_time":"14:45:00","start_time":"15:00:00","price":"500.00","status":"past"}
{"id":"2f1d5e512a0c","run_number":"31","date":"2027-02-27","location_name":"Coming soon","maps_link":"","photos_link":"","description":"","meet_time":"13:45:00","start_time":"15:00:00","price":"500.00","status":"upcoming"}
{"id":"594c82c26e588b","run_number":"23","date":"2026-05-31","location_name":"Pattaya","maps_link":"","photos_link":"","description":"Outstation Hangover Run","meet_time":"13:45:00","start_time":"15:00:00","price":"400.00","status":"past"}
{"id":"c506d82d5aee7c","run_number":"10","date":"2025-05-31","location_name":"Ko Samet","maps_link":"https://maps.app.goo.gl/3zAPWzGuRcwkAnPp6","photos_link":"https://photos.app.goo.gl/3yiPH1NH9hR9VGCm9","description":null,"meet_time":null,"start_time":null,"price":"0.00","status":"past"}
```

### Feed quirks (each seen in the data)
- **Every value is a string or null**, including `run_number` and `price`.
- **`status` is unreliable.** Run 29 was already `past` on its own run day, with `updated: 2026-11-29`. Unknown
  values (`?status=bogus`) return everything. Fetch the bare URL and go by date.
- **Dates are plain ISO and correct.** The site's own pages show them a day early in a browser west of UTC
  (`new Date("2026-11-28")` in local time), which is where #3265's and PR #919's "30 May / 31 May" came from.
- **Placeholders:** `Coming soon` (#31–#36) and `Announced in December` (#30). `isPlaceholder` /
  `stripPlaceholder` do not catch either (both return `false` when run); the adapter needs its own rule.
- **Outstation times are defaults.** #22 says 13:45; Meetup says the group met at 9:30 AM. Drop the time when
  `description` contains "Outstation".
- **`price` is not usable.** `0.00` on #1–#20 means unset, not free. #29 shows the standard 500 although it
  met at an MRT station. Omit `cost`; the kennel's `hashCash` already covers it.
- **Run 8's date is probably a typo:** 2025-03-26 is a Wednesday; Meetup and prod have Sat 2025-03-29. It is
  outside the 365-day window. **Don't widen `scrapeDays`**, or it would create a duplicate run 8.
- Titles and hares are not in the feed.

### API versus prod (live page, Past 25 + Upcoming 2, read 2026-12-12)
| Runs | API | Prod |
|---|---|---|
| #1–#7, #9, #12–#22, #24–#30 | same dates | present (#22 is titled "22th & 23rd") |
| #8 | 2025-03-26 | 2025-03-29 (keep prod's) |
| **#10, #11** | 2025-05-31 (Sat), 2025-06-01 (Sun) | **missing** → backfill |
| **#23** | 2026-05-31 | **missing** → created by the scrape |
| **#31–#36** | 2027-02-27, 03-27, 04-24, 05-29, 06-26, 08-28 (all Saturdays) | **missing** → created by the scrape |

Runs 29 and 30, cited in #3264, reached HashTracks through Meetup after the issue was filed.
Meetup's own list shows nothing past #30.

### Field-fill (36 rows)
| Field | Filled | Plan |
|---|---|---|
| `date`, `runNumber` | 36 / 36 | parse `run_number` with `Number.parseInt(s, 10)` |
| `title` | 0 / 36 | leave undefined; merge synthesizes it |
| `startTime` | 16 / 36 raw, 14 used | `meet_time`, `HH:MM`; drop the two outstation rows |
| `endTime`, `hares` | 0 / 36 | not in feed |
| `location`, `locationStreet`, `locationUrl`, coords | not emitted | see Decision 2 |
| run location (real, not placeholder) | 29 / 36 | `description` + link label |
| `maps_link` | 24 / 36 | `externalLinks` |
| `cost` | not emitted | see quirks |

- Coord sanity: the feed has no coordinates. End times: none.

## Kennel metadata
Already complete in the seed and on the live page (#3267 closed it on 2026-12-07): founded 2024, logo
self-hosted, website, WhatsApp, email, hash cash, schedule. The site's next-run page still gives 500฿
(300 bus + 200 run), 1:45 PM meet and a 2:00 PM bus, matching the seed. No Facebook, Instagram, X or Discord link is in
the site bundle; left blank. The FAQ answers are collapsed and were not read.
Siblings: the feed carries only BSSH3 runs. The 2026 outstation page is co-branded with Pattaya Jungle
H3, but no feed row names that kennel.

## Ready-to-paste seed
```ts
// prisma/seed-data/sources.ts, right after "BSSH3 Meetup"
// --- BSSH3 (kennel website JSON: schedule ~8 months ahead, run locations) ---
{
  name: "BSSH3 Website",
  url: "https://bangkoksaturdayhash.com/api/get_runs.php",
  type: "HTML_SCRAPER" as const,
  // Below "BSSH3 Meetup" (7): Meetup has the meeting point, this has the trail site (#3264).
  trustLevel: 6,
  scrapeFreq: "daily",
  // Not wider: the feed's run 8 (2025-03-26) is a typo for 2025-03-29 and would fork a duplicate.
  scrapeDays: 365,
  config: { upcomingOnly: true },
  kennelCodes: ["bssh3"],
},
```
`kennels.ts` and `aliases.ts`: no change.

## Adapter notes
Model on `src/adapters/html-scraper/berlin-h3-api.ts` (a JSON array feed with a fail-loud guard). Registry:

```ts
{ pattern: onHost("bangkoksaturdayhash.com", { path: "/api/get_runs.php" }), name: "BangkokSaturdayHashAdapter", factory: () => new BangkokSaturdayHashAdapter() },
```

Illustrative mapping (check names against the live types):

```ts
const PLACEHOLDER_SITE_RE = /^(?:coming soon|announced\b.*)$/i;      // plus stripPlaceholder for TBA/TBC

function parseRun(row: BsshRun): RawEventData {
  const site = cleanSite(row.location_name);                          // undefined for placeholders
  const isOutstation = /outstation/i.test(row.description ?? "");
  return {
    date: row.date,                                                   // already YYYY-MM-DD, never via new Date()
    kennelTags: ["bssh3"],
    runNumber: Number.parseInt(row.run_number, 10),
    description: buildDescription(site, row.description),             // "Run location: X", then any note
    startTime: isOutstation ? undefined : row.meet_time?.slice(0, 5),
    sourceUrl: "https://bangkoksaturdayhash.com/events",              // human page, same for every row
    externalLinks: site && row.maps_link
      ? [{ url: row.maps_link, label: `Run location: ${site}` }]
      : undefined,
  };
}
```

Use the word "Run location", not "Trail": #24's value is the meeting bistro.

Guards:
- Non-200, non-JSON, or an empty / missing `items` array → return an error and no events, so reconcile
  can't read an outage as "every run was removed".
- `totalItems > items.length` → report a truncated fetch (an error plus
  `pagination.kennelPagesStopReason`), in case the endpoint starts honouring a limit.
- A row without a valid `YYYY-MM-DD` date or a numeric `run_number` → one error, keep the rest.
- Use `safeFetch` and `filterEventsByWindow(parsed, options?.days ?? 365)`.
- **Call only `get_runs.php`.** The same app has booking and credit endpoints that may hold personal data;
  they were not opened during research and must not be fetched.

How rows merge (read in `src/pipeline/merge.ts`, not run against the DB):
- One event that day → matched on kennel + date. A different run number does not block that match.
- Reschedules look like in-place edits: run 26's row was created 2026-06-13 and updated 2026-10-11, and the
  site banner says the 26 September run was cancelled; #26 is now 10 October. The old row was not seen, so
  this is inferred. For a moved run, the fixed `sourceUrl` + run number
  should let merge's date-correction path move a website-owned event if the shift is within its day limit. Meetup-owned events stay with Meetup.
- Meetup's reconcile won't cancel website-only events (#31 falls inside its 90 days): `protectedByOtherSources`
  in `src/pipeline/reconcile.ts` shields events backed by another enabled source.
- When Meetup later posts #31, its higher trust takes over title, times and venue. The website stays the
  event's main link, because merge keeps the first source's URL.

Tests: a normal row (#28), a placeholder row (#31), an outstation row (#23: no `startTime`), a null-time row
(#10), an empty payload, a truncated payload, one malformed row. Build fixtures from the verbatim rows above.

## Historical backfill
- Available and missing: **2 runs**. Runs 1–9 and 12–30 are already on HashTracks, and #23 comes from the scrape.
- Edit `scripts/backfill-bssh3-ko-samet.ts`:

| Field | Now | Correct |
|---|---|---|
| run 10 `date` | `2025-05-30` | **`2025-05-31`** |
| run 11 `date` | `2025-05-31` | **`2025-06-01`** |
| `startTime` | `"13:45"` | **remove** (the feed has `null`) |
| `title` | `Run 10 - Ko Samet` | keep, or drop and let merge synthesize it |
| `location` | `Ko Samet` | keep (no meeting time is attached, so Decision 2 doesn't apply) |
| `SOURCE_NAME` | `BSSH3 Meetup` | `BSSH3 Website` (where the rows come from; needs the seed first) |

- Also fix the header comment, which quotes the site's shifted dates as verbatim.
- Evidence for the new dates: the JSON above, and a Sat/Sun weekend instead of Fri/Sat.

## Expected result
- Upcoming: #30 (Meetup) plus #31–#36 from the website. #29 drops to Past after 12 Dec.
- Past: adds #10, #11 and #23; no duplicates.
- A Meetup-owned event such as 2026-11-28 #28 gains the link `Run location: Khlong Ta Phoem Pier`, and its location stays CHARM Bistro.

## ⚠️ Claude Code must confirm
- **Stray rows:** before applying the backfill, check for `RawEvent`/`Event` rows for `bssh3` on 2025-05-30,
  2025-05-31 and 2025-06-01, hidden or cancelled included. The public page shows none, but PR #919's script
  may have been run. Remove any 2025-05-30 #10 or 2025-05-31 #11 it left.
- The database was not queried during research. Prod facts come from the public pages.
- `friendlyKennelName("BSSH3", …)` should return `BSSH3` (5 characters); the check could not run here.

## Deep-dive checklist
- [x] logo, foundedYear, schedule, hashCash, description (already live)  [x] socials (none found beyond WhatsApp)
- [x] source live-verified  [x] history depth and pagination  [x] coords (none)  [x] end times (none)
- [x] kennelCode unchanged  [x] source guard set  [x] siblings checked
