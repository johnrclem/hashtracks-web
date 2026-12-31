---
description: Rules for prod data writes — backfills, cleanups, restores, source config changes (Nov 2026 triage lessons)
globs:
  - scripts/**
  - prisma/migrations/**
  - prisma/seed-data/**
  - src/pipeline/reconcile.ts
---

# Prod Data Operations

Lessons from the Nov 2026 maintenance triage. Every rule here comes from a real incident.

## Before any write
- **Dry run first, show counts, get the owner's OK.** This applies to backfills, cleanups,
  restores and one-shot UPDATEs. A migration counts as a write: dry-run it against prod with
  `BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npm run migration:dry-run -- prisma/migrations/<dir>` and
  report the per-statement row counts. Never pipe a migration into `psql` between `BEGIN` and
  `ROLLBACK`: psql commits at the file's own `COMMIT;`. New migrations follow the template in
  `docs/ops/system.md#migrations` (`BEGIN;`, `SET LOCAL lock_timeout`, …, `COMMIT;`); CI enforces it.
- **A preview must show where each event will be filed, not just how many dates are new.** A
  wide GCal backfill whose preview counted only new (kennel, date) slots filed ~1,100 sibling
  kennels' runs under OH3. The source's `defaultKennelTag` caught everything that matched no
  pattern. For any multi-kennel source, preview per-kennel counts and sample titles from the
  default bucket. Fix routing first (`strictKennelRouting: true`, or sibling patterns), then
  backfill.
- **Re-attribute misrouted history; don't delete it** if the right kennel exists in HashTracks
  (see memory `feedback_aggregator_misroute_reassign_not_insert`).

## Event times in SQL
- **Railway's Postgres has older zone rules than the app.** It ships tzdata 2026b, so `AT TIME ZONE
  'America/Edmonton'` still gives UTC-7 after 2026-11-01; Alberta is on UTC-6 year-round (tzdata
  2026c), and prod's Node knows it. The Nov 2026 `repair_event_dateutc` migration trusted Postgres
  and put the Alberta runs an hour late (#3084).
- **Don't recompute `Event."dateUtc"` with `AT TIME ZONE` in a migration.** Compute the values with
  `composeUtcStart` and ship them as literals guarded on the row's date, start time, timezone and old
  value (`20261130180000_repair_event_dateutc_tzdata`). A read-only check may use `AT TIME ZONE` if it
  treats America/Edmonton from 2026-11-01 as local + 6 h.
- `TZDATA_PATCHES` in `src/lib/timezone.ts` fills in rules a runtime's tzdata lacks. Add a zone there
  before onboarding a kennel where the rules changed recently (Manitoba, the Northwest Territories,
  Cuba, Morocco: tzdata 2026c–f), and raise `MIN_TZDATA` in `src/lib/tzdata-guard.ts` once Node ships
  that release. Code that reads a UTC instant as local time uses `localDateTimeInZone`, never its own
  `Intl.DateTimeFormat`, so it gets the patches.
- **Scripts that write to prod run on Node 24.20+ (`.nvmrc`) or 26.6+.** On older tzdata,
  `createScriptPool()` refuses a non-local database and the app's `prisma` refuses writes
  (`src/lib/tzdata-guard.ts`); reads only warn. `createScriptPool({ readOnly: true })` is for scripts
  that only read; the shared dry-run runners pass it for dry runs. A script or seed that builds its
  own client (`new PrismaPg({ connectionString })`) wraps it in `guardScriptWrites`;
  `scripts/lib/db-connections.test.ts` fails on any connection that skips both.

## Writing
- **Long-running scripts need a long transaction timeout.** Prisma's interactive `$transaction`
  defaults to 5 s. A 1,112-row delete hit P2028 at 76 s and rolled back. Pass
  `{ timeout: 600_000, maxWait: 60_000 }`.
- Scripts using `createScriptPool` need `BACKFILL_ALLOW_SELF_SIGNED_CERT=1` against Railway.
- One-shot scripts never import `prisma/seed.ts`, because it runs a full seed on import.
  Importing `prisma/seed-data/*` is safe; those files are plain data.

## Reconcile and forward-only sources
- **Reconcile now protects past runs a fetch drops.** Reconcile cancels a missing past run only
  when the scrape still returned a row for that kennel dated on or before it
  (`isPastOutsideCoverage` in `src/pipeline/reconcile.ts`). Harrier Central `getEvents`,
  logged-out Meetup, "upcoming runs" pages, rolling iCal windows and recent-posts blogs are safe
  without config. Before this guard, every such source needed `upcomingOnly: true`: Phoenix,
  Sydney Thirsty, LSW, Sacramento, SDH3 and the 43 sources in #2703 hit it.
- **Still set `upcomingOnly: true`** when the fetch keeps one stray old row (a pinned "last run",
  a featured past event) but drops the runs after it. That row makes the gap look covered.
  `ScrapeLog.diagnosticContext.reconciliation.pastOutsideCoverage` counts the past runs the guard
  protected on each scrape.
- **Deleting an entry after the run was held no longer cancels the run.** A kennel that deletes a repeating
  Google Calendar entry deletes the runs already held with it (jHavelina and Dayton, Dec 2026). Reconcile stamps
  `Event.listedAfterDayAt` when a scrape still lists a run 24 h or more after its UTC-noon date, and keeps a
  stamped run the source drops later (`wasListedAfterItsDay`); `reconciliation.keptPastListed` counts them on
  every scrape. It still cancels one the scrape marks cancelled, moves or re-posts (`isRelisted`), one that
  copies an earlier run's number and title (`isCopyOf`), and one gone before it could be stamped. Newly dropped
  runs still count toward the mass-cancel breaker. STATIC_SCHEDULE sources are exempt: their dates are projections.
  Consequence: past phantoms left by a fixed adapter bug, or by a run moved to another kennel, stay on. Cancel
  them by migration, or scrape once with `allowMassCancel`, which lifts this for every kennel on the source.
  A migration that restores such a run must set `listedAfterDayAt` too, or the next scrape cancels it again.
- **Reconcile also keeps a kennel's upcoming runs when the scrape listed none for it.** With no row for
  the kennel dated today (until noon UTC) or later, nothing after its last listed run is cancelled
  (`hasNoUpcomingCoverage`), because an upcoming page that parses to nothing looks healthy when a
  history page still returns rows (Amsterdam, #3134). The run stays until the kennel lists an
  upcoming one. `reconciliation.keptNoUpcomingRow` counts the cancellations it held back. Two such
  scrapes in a row raise an `UPCOMING_RUNS_UNLISTED` alert (a weekly source alerts on the first):
  check the source by hand. If a run really was called off, or is a phantom left by a fixed adapter
  bug, cancel it on the admin events page and resolve the alert, which clears by itself only once the
  source lists an upcoming run for the kennel. `allowMassCancel` also lifts the guard, but for every
  kennel on the source, and it lifts the mass-cancel breaker too.
- **One upcoming row lifts that guard**, so an adapter still has to report an error when its upcoming
  page returns no rows. Rows `silentlySkipPatterns` drops don't count as upcoming rows.
- **A repeating calendar entry with nothing about the run doesn't overwrite a posted one.** An instance with
  no run number and no hares, over an event another equal-trust source has posted, only fills empty fields
  (`isScheduleRowOverPostedRun` in `src/pipeline/merge.ts`, #3782). Events it overwrote before Dec 2026 keep
  the calendar's text until the posting source lists them again.
- **Two entries on one day get two events only when they clearly differ; "unsure" means one.** With details on
  both, `areSeparateRuns` compares name, hares, venue and time. When one has no number, hare or venue, the names
  must share no word of their own and the starts be over two hours apart (`areSeparateByName`, #4095), so a "Happy
  Hour" at the same time as a run shares its event. On a day that has two events, a further row that matches
  neither by page, number, time or title gets a third: guessing there can write over a run.
- **One run that two kennels post on their own sites stays two events, linked in `JointRun`** (`src/pipeline/joint-run-rule.ts`,
  #4316). The hourly dispatch recomputes the links of runs from a week ago onward (`jointAdded` / `jointRemoved` / `jointError` on
  the `cron:dispatch` run row), so don't write rows by hand: they go again within the hour. Set `dismissedAt` on both rows to
  keep a wrong pair apart. Read every pair with `scripts/link-joint-runs.ts <from> <to>` after a change to the rule.
- **To split entries that already share an event, use a migration.** An entry stays with the event it was folded
  into, even after the rule changes (`holdsEntry`). Take the entry's RawEvents off the event (`eventId` NULL,
  `processed` false); the next scrape that lists it makes its event.
- **A run the source marks cancelled is cancelled even when it was the only one listed.** The adapter
  reports it in `ScrapeResult.cancelledRuns`; reconcile lifts the guard for that run alone, and on an
  empty scrape looks at nothing else (`findCancelledRuns` in `src/pipeline/cancelled-runs.ts`). The run
  stays on while another enabled source lists it or the breaker trips. An entry that was only deleted is
  a missing row like any other. `reconciliation.markedCancelled` counts the matches. A run called off
  in its name (`RawEventData.calledOff`) counts too; its row stays in the scrape, so it is coverage
  like any other, and a run that has to stay on keeps "CANCELLED" in its name.
- **A run that every source which listed it has dropped is cancelled.** Two feeds of one site used to keep a deleted
  run on for each other (SFH3, #4364). Reconcile logs the later-than-today runs a scrape dropped while another source
  kept them (`reconciliation.droppedEventIds`), and the other source's next pass reads that list. A scrape that
  dropped more than ten logs none.
- **An upcoming Google Calendar entry that is emptied, or drops one detail, loses it here too.** Merge reads a
  missing field as "keep", so `src/pipeline/emptied-entries.ts` clears afterwards what only that entry's earlier
  versions stated (`reconciliation.emptiedEntries` counts it). An entry that keeps its run loses a detail only
  while the event still shows what the entry used to say and the entry's text no longer mentions it (#4110).
  Values another source or entry states stay, and so do past runs.
- **A title the source moves to another run leaves the run it was on.** A row without a title keeps the stored
  one, except on an upcoming run whose title only this source ever gave and which the scrape now lists on another
  upcoming run of the kennel (`hasMovedTitle` in `src/pipeline/merge.ts`, #4227). A title that is only blanked
  stays; correct it by migration. On an unchanged row only the title is written, and it returns if the source
  moves it back.
- **A source that goes back to an earlier version of a row is merged again.** A's RawEvent already exists, so
  A, then B, then A used to leave the event on B. `findReturnedRow` in `src/pipeline/merge.ts` compares what the
  event shows with the row listed now; `scrapedAt` still dates A's first scrape, so "the newest RawEvent" is not
  "the current version". Upcoming runs only: correct a past one by migration.
- **A venue that is still open ("TBD, but TTC accessible") gives way to one a less trusted source names**
  (`isOpenVenue` in `merge.ts`), and the trusted source's next edit doesn't bring the TBD back while the other
  source still names the venue. A STATIC_SCHEDULE's default place never counts as naming one. In the same way a
  bare name ("crystal lake") gives way to the full address of that place ("Crystal Lake Camp Grounds, State Rte 39,
  Azusa, CA 91702"; `isFullerAddress`, #3804); the pin and city stored with the name stay.
- **Restoring wrongly cancelled runs:** skip any row whose (kennel, date) or run number already
  has a CONFIRMED event, since that is a reschedule or duplicate. Never touch admin-cancelled
  rows. `scripts/uncancel-stale-by-source.ts` only accepts events with 2+ RawEvents, but a
  RawEvent is added only when data changes, so single-RawEvent rows are equally real.
  Restore only once the source can no longer re-cancel them (the coverage guard, or `upcomingOnly`).
- **Cancelling a series parent by SQL hides its days.** A day is listed only through its parent's card.
  The next scrape of the parent kennel's source takes the series apart (`src/pipeline/series-release.ts`),
  so a migration that cancels a parent should also clear its days' `parentEventId`.
- **Year-less upcoming pages can keep stale past rows.** "First row's month < this month ⇒ next
  year" turns already-run rows into next-year phantoms (Hash House Horrors, Nov 2026). Anchor
  years on run numbers: anchor run + Δrun × cadence (memory `reference_runnumber_anchored_year_inference`).

## Retiring a source
- **Replaced for good: set `replacedById` (the replacement's id) along with `enabled = false`**
  in the retirement migration. A disabled source without it is treated as paused, so its
  RawEvents keep shielding runs its replacement never listed. With it, the replacement's
  reconcile may cancel upcoming runs inside its scrape coverage that only the old source
  listed (`protectedByOtherSources` in `src/pipeline/reconcile.ts`). Other sources linked to
  the same kennel never get that override.
- **Never link archive or backfill sources.** Their RawEvents are the history they exist to
  protect. Leave `replacedById` null on sources paused for an outage too. Re-enabling a
  replaced source restores its normal protection; clear the link if it's live again for good.
- Coverage is the replacement's latest scraped date for the kennel, so one stray far-future
  row (a pinned event) stretches it, the same failure `upcomingOnly` covers on the past side.

## After merging
- **Verify in prod with a scrape**, not only locally: `POST https://www.hashtracks.xyz/api/cron/scrape/<sourceId>`
  with `Authorization: Bearer $CRON_SECRET`, then read the new `ScrapeLog` row.
- **Re-check fixed sources after a day** of scheduled scrapes. Egress-dependent fixes (Atlanta,
  Bangkok) can regress when a proxy exit IP rotates.
- Seed changes reach prod only through a data migration. Vercel runs `migrate deploy` and never
  `db seed`.
