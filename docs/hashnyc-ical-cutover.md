# HashNYC: HTML scraper → iCal feed cutover

**Status: SHIPPED (2026-08-10).** hashnyc.com now runs a "hash-attendance" app that
publishes a structured iCal feed. The source moved from the bespoke
`HashNYCAdapter` HTML scraper to the shared `ICalAdapter` (config only — no new
adapter code). The legacy HTML_SCRAPER row is retired.

Timeline: the relaunch first appeared in early July 2026 and this cutover was
prepared then, but the site **reverted to the old HTML layout** before it could ship,
so the work was parked in this doc. The relaunch went live for good in August and the
cutover was applied — with the routing re-verified against the live feed, which had
changed shape in the interim (see "Relaunch gotchas").

## Why iCal over patching the HTML scraper

The old scraper parsed `table.past_hashes` / `table.future_hashes`. **Both tables are
gone** from the relaunched site (verified 2026-08-10), so that adapter can no longer
see any events. The feed is also far better structured than the HTML ever was: kennel
is a reliable `SUMMARY` prefix, hares + hash cash are labelled lines in `DESCRIPTION`,
venue is a first-class `LOCATION`, and map pins arrive as `maps.app.goo.gl` links.

```text
SUMMARY:NYC #2154
LOCATION:Malt & Mold, 362 Second Ave
DESCRIPTION:Hares: Gabe the Babe\nHash Cash: $3\nMap: https://maps.app.goo.gl/…
```

## What shipped

- `prisma/seed-data/sources.ts` — "HashNYC Website" is now `ICAL_FEED` at
  `https://hashnyc.com/public/hareline.ics` with `kennelPatterns` + `upcomingOnly`,
  plus a disabled legacy `HTML_SCRAPER` entry (seed identity is `(name, type)`, so
  the two rows coexist and a re-seed holds the old one disabled).
- `prisma/migrations/20260810120000_cutover_hashnyc_html_to_ical/` — **atomic**:
  provisions the ICAL_FEED row + its 12 `SourceKennel` links **and** disables the
  legacy row in one transaction. Vercel runs `migrate deploy`, never `db seed`, so a
  disable-only migration would have taken hashnyc dark until someone hand-seeded.
- `prisma/migrations/20260811130000_hashnyc_friendsgiving_dedupe/` — deletes the
  orphaned duplicate of the 2026-11-14 trail and adds the fail-loud post-state
  assertion the first migration could no longer carry (see below).
- `src/adapters/ical/adapter.ts` — `maps.app.goo.gl` in `MAPS_URL_PATTERN`, and a
  maps-shaped `URL:` property routes to `locationUrl` instead of `sourceUrl`
  (shipped earlier in #2541).
- `src/adapters/ical/adapter.test.ts` — `describe("ICalAdapter — HashNYC …")`, covering
  all 12 routed kennels including the five dormant ones.

`src/adapters/html-scraper/hashnyc.ts` was **kept**: it is still the default
HTML_SCRAPER factory in `src/adapters/registry.ts` for sources with no URL-pattern
match.

## Relaunch gotchas (the reason to re-verify before trusting a saved config)

The feed's labels changed between the July capture and the August launch. Anyone
touching this routing again should re-run the live check rather than trust the
patterns on faith.

| July capture | August (live) | Effect |
|---|---|---|
| `NYCH3 #2150` | `NYC #2154` | "H3" suffix dropped |
| `Brooklyn H3 #1185` | `Brooklyn #1185` | "H3" suffix dropped |
| `NAH3 #391` | `NAWW #391` | **different kennel** |
| — | `QBK #73` | new abbreviation alongside `Queens #249` |

The patterns match both spellings (`^NYC(?:H3)?\b`, `^Brooklyn(?:\s+H3)?\b`) because
historical rows in the DB still carry the legacy form.

**The `NAH3` → `NAWW` change mattered.** Same run number, same date (2026-06-14), same
venue — but `NAH3` routes to `nah3` and `NAWW` routes to `nawwh3`, which are *distinct
kennels*. Prod already held `NAWW #387-393` on `nawwh3` (from the old scraper), so the
August label is the correct one and the July snapshot would have split the series
across two kennels. Ordering rule: **`^NAWW…` must precede `^New Amsterdam|^NAH3|^NASS`**,
and `^Queens Black Knights|^QBK` must precede the generic `^Queens`.

**December 2026: "New Amsterdamn #NNN" (#3237).** The feed later relabelled NAWW's runs
"New Amsterdamn #NNN". Neither `^NAWW…` nor `^New Amsterdam\b` matches that (`\b` fails before
the trailing "n"), so from 11 Oct 2026 they fell through to the default kennel, nych3. A
`^New Amsterdamn\b` → `nawwh3` pattern now precedes the nah3 one, and migration
`20261210200000_ws2_feed_config_and_repairs` re-homed the misfiled rows. It picks them by run
number (390-499 since October; NYCH3's own runs are 2,000+) because the feed moved several dates
after they were filed. The 2026-11-14 Friendsgiving ("New Amsterdamn #395: Friendsgiving 2026!")
was left on nych3 because Hash Rego lists it under NYCH3, but the new pattern sent the feed's copy to
nawwh3 and re-confirmed NAWW's cancelled row, so the run showed on both kennel pages.
`20261211170000_naww_friendsgiving_duplicate` folds NYCH3's copy into NAWW's and lists NYCH3 as
co-host, so it is one run on both pages. Watch for this when a routing preview reads stored titles:
the adapter strips a "Kennel #N:" prefix, so a named run's stored title hides the label it routes on.

The two New Amsterdam series are genuinely separate and both live:
`nawwh3` = "NAWW #NNN" (monthly, #387-393), `nah3` = "NASS #NNN" (seasonal, #298-304).

**Queens is two kennels too (#2650, Nov 2026).** `qbk` used to hold both Queens
series. It is now Queens Black Knights only ("Queens Black Knights #NN" / "QBK #NN",
2013–), and the generic `^Queens` pattern routes "Queens #NNN" to `queens-h3`
(Queens H3, 1996–). This mirrors hashnyc.com, which lists them separately
(`/kennels/queens` = QBK, `/kennels/queens-h3` = Queens H3). Migration
`20261106210000_split_queens_h3_from_qbk` re-homed the history by run designation:
80 events to `queens-h3`, plus "GGFM #253" (2011) to `ggfm` and "NYC #1477" (2012)
and "Special #174" (2020) to `nych3`.

### The 2026-11-14 Friendsgiving duplicate (fixed in a follow-up migration)

Prod held `NASS #304` → `nah3` on 2026-11-14 (ingested from the old HTML scraper); the
relaunched feed calls that same date + theme `NAWW #396` → `nawwh3`. Because the merge
pipeline keys on kennel + date, the two labels produce two separate canonical events and
2026-11-14 showed the **same trail on both kennel pages**, with the `nah3` copy orphaned
on the retired source.

Corroborating signals for treating it as one trail: identical date, identical theme, and
a 14:00 start matching the NAWW series exactly. The feed carries no `NASS` events at all
any more, so the series appears to have been consolidated upstream.

**Why it took two migrations.** The plan was to *re-home* the `nah3` row onto `nawwh3`
inside the cutover migration, preserving its `Event` id. That never happened, because
`20260810120000` had **already been applied to production by a Vercel preview build of
this PR** (`finished_at` 2026-08-11 00:56 UTC) before the re-home was written — see the
warning below. By then the live feed had already created the `nawwh3` row on its own, so
re-homing was moot and the correct cleanup became a *delete* of the orphan.

`20260811130000_hashnyc_friendsgiving_dedupe` therefore deletes the `nah3` copy and
recomputes both kennels' `lastEventDate`. The delete is heavily guarded and skips with a
`NOTICE` unless all hold: the row is the expected non-manual nah3/2026-11-14/#304 event,
it carries no attendance / check-ins / event links, **no source other than the retired
HTML scraper feeds it**, and `nawwh3` already holds a live event that day — so the trail
can never vanish from the site. Its two RawEvents are detached with `processed = true`
(not `false`, which would re-queue them and re-create the row) and kept as audit trail.

That provenance guard is an *exclusion* (`NOT EXISTS` any non-retired source), which is
also vacuously true for an event with no RawEvents at all. Harmless here because the
predicate is pinned to one exact row (kennel + date + run number + non-manual + no user
data), but the successor `20260811210000` tightens it to also require **positive**
provenance — an `EXISTS` for at least one RawEvent from the retired scraper — since that
migration matches by predicate rather than by a single known row.

Verified on a prod-copy DB: 2 events → 1 (`nawwh3 #396`), `nah3.lastEventDate` correctly
falls back to 2026-02-22, re-run is a clean no-op, and running the real scrape + merge
pipeline against the live feed afterwards leaves it at 1 — the `nah3` copy does not
resurrect.

### Second duplicate class: a trail that changed date (`20260811210000`)

The cutover produced two *different* kinds of duplicate. The Friendsgiving one above was
a **relabel** — the same trail carried a different kennel prefix on each site, so it
landed on two kennels. The other is a **reschedule**: the relaunched site moved a trail
to a different day but kept its run number.

```text
LIL #152   2026-09-12 (old HTML site)  ->  2026-09-05 (live feed)
```

Because merge keys on kennel + date, the moved trail is created as a new canonical event
on the new date while the old row survives on the old one — same trail, listed twice, a
week apart, and the stale copy can never be refreshed or reconciled away because its only
source is the disabled HTML scraper.

`20260811210000_hashnyc_date_shift_dedupe` deletes these. It is written as a **predicate**
rather than a hard-coded row, so any sibling from the same cutover is caught: delete a
future, non-manual, run-numbered event with no attendance/check-ins/links whose *only*
provenance is the retired HTML scraper, **when a twin with the same kennel + run number
exists on another date and that twin is backed by a live source**. The twin requirement
is what makes it safe — the surviving copy is always the live one.

**What it deliberately does not touch.** Six other HTML-only future orphans exist
(`lil #154`/`#155`, `nych3 #2174`-`#2177`). Their run numbers appear *nowhere* in the
feed, which currently stops at `LIL #153` / `NYC #2173` — the old site simply published
further ahead than the new feed does. They are real trails, not duplicates; when the feed
catches up, merge will match them on kennel + date and enrich them in place. Verified: after
the migration all six survive and **zero** duplicate run numbers remain across the 12 NYC
kennels.

> ⚠️ **At the time, Vercel preview builds ran `prisma migrate deploy` against the
> production database**, so a migration in an open PR reached prod before review or merge.
> An applied file is immutable: editing it changes its checksum and every later
> `migrate deploy` fails, blocking all deploys. That is exactly what happened here — the
> fix was to restore `20260810120000` byte-for-byte to the applied version and move the
> follow-up work into a new migration. Since #2675 only the production build migrates, so
> a migration can be edited until it merges. **Never edit one that has been applied.**

## Timeline

Dates in prose are **US Eastern** (where the feed was inspected); `_prisma_migrations`
timestamps are **UTC**, which is why the cutover reads as the 10th in one place and the
11th in another — 2026-08-11 00:56 UTC is the evening of 2026-08-10 Eastern.

| Migration | Applied to prod (UTC) | What it did |
|---|---|---|
| `20260810120000_cutover_hashnyc_html_to_ical` | 2026-08-11 00:56 | Provisioned the ICAL_FEED source + 12 kennel links, disabled the legacy scraper |
| `20260811130000_hashnyc_friendsgiving_dedupe` | 2026-08-11 20:13 | Deleted the relabel duplicate (`NASS #304` on `nah3`) |
| `20260811210000_hashnyc_date_shift_dedupe` | 2026-08-11 20:20 | Deleted the reschedule duplicate (`LIL #152` on the old date) |

Each was applied by a **Vercel preview build of this PR**, not by the merge — see the
warning above.

## Verification performed

The checks below include pre-apply validation against the live feed and a prod-copy
DB, plus post-apply verification for each migration (re-runs and, for the cutover, a
real scrape + merge against the live feed).

**Cutover (`20260810120000`)**

- **Live feed:** 62 events, 2026-06-14 → 2026-12-21, **0 errors, 0 unrouted**.
  Distribution nych3 26 / brh3 16 / ggfm 7 / nawwh3 6 / lil 5 / qbk 2 — every routed
  kennel is linked to the source. Coverage: startTime 100%, runNumber 90%, cost 84%,
  hares 53%, location 42%; 19 `maps.app.goo.gl` pins on `locationUrl`, 0 leaking into
  `sourceUrl`. (The verify script reads `kennelPatterns` straight out of the seed, so
  what was tested is what ships.)
- Applied to a local prod-copy DB: creates 1 source + 12 links, disables the legacy
  row; re-run is a clean no-op (`INSERT 0 0`, `UPDATE 0`).
- **JSONB escaping:** `"\\b"` in the SQL literal stores as `\b` (regex word boundary,
  not a JSON backspace) — confirmed through the DB → `config::text` → `JSON.parse` →
  `RegExp` round-trip, with all routing cases passing off the *stored* config.

**Relabel dedupe (`20260811130000`)** — 2 events on 2026-11-14 → 1 (`nawwh3 #396`);
`nah3.lastEventDate` falls back to 2026-02-22; re-run is a no-op; a real scrape + merge
afterwards leaves it at 1 (the `nah3` copy does not resurrect).

**Reschedule dedupe (`20260811210000`)** — scope confirmed read-only against prod before
applying (exactly one row matched); `LIL #152` duplicate removed and the live `ICAL_FEED`
copy on 2026-09-05 retained; all six legitimate orphans survive; **zero** duplicate run
numbers remain across the 12 NYC kennels; re-run is a no-op.

- `npx tsc --noEmit && npm run lint && npm test` green throughout.

## Notes

- **Titles:** a colon-less summary (`NYC #2154`, `NYC Beer Mile`) is kept verbatim as
  the title — same as every other iCal source (e.g. SFH3's `GPH3 #1700`). Colon events
  get clean titles ("Cold Moon"). Accepted by the owner.
- Existing canonical Events (kennel + date keyed) are enriched/re-merged by the iCal
  source, not duplicated; the old immutable RawEvents remain as audit trail.
- Dormant kennels (`knick`, `si`, `columbia`, `harriettes-nyc`, `drinking-practice-nyc`)
  stay linked even though they publish nothing in the current window — the merge guard
  blocks events for unlinked kennels, and their patterns are still in place for when
  they return.
