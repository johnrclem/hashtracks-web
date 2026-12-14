---
description: Adapter coding conventions, SourceAdapter interface patterns, and scraping best practices
globs:
  - src/adapters/**
---

# Adapter Patterns & Conventions

## SourceAdapter Interface
All adapters implement `SourceAdapter` from `src/adapters/types.ts`. The `fetch(source, options?)` method returns `Promise<ScrapeResult>`, with parsed events in `ScrapeResult.events`.

## Adapter Types
- **Cheerio** (`HTML_SCRAPER`): For static HTML sites. Use `cheerio.load(html)` for parsing.
- **browserRender()** (`HTML_SCRAPER`): For JS-rendered sites (Wix, Google Sites, SPAs). Calls NAS Playwright service. Supports `frameUrl` for cross-origin iframe content.
- **Blogger API** (`HTML_SCRAPER`): For Blogspot-hosted sites. Use `fetchBloggerPosts()` from `src/adapters/blogger-api.ts`.
- **WordPress REST API** (`HTML_SCRAPER`): For **self-hosted** WordPress sites. Use `fetchWordPressPosts()` from `src/adapters/wordpress-api.ts`.
- **WordPress.com Public API** (`HTML_SCRAPER`): For blogs hosted on wordpress.com (self-hosted `/wp-json/` returns 404). Use `fetchWordPressComPage(domain, slug)` or `fetchWordPressComPosts(domain, opts)` — hits `public-api.wordpress.com/rest/v1.1/sites/{domain}/posts/`. Page-by-slug uses `posts/slug:<slug>` (note: `posts/`, not `pages/`).
- **GenericHtmlAdapter** (`HTML_SCRAPER`): Config-driven CSS selector scraping. No code needed -- just JSON config.
- **Google Calendar** (`GOOGLE_CALENDAR`): Uses Calendar API v3. Multi-kennel calendars use `kennelPatterns` config. `readTemplateFields: true` (ABQ H3, #3126) reads a `Type / Length / Friendliness / On After` description template into `trailType`, trail length, `difficulty` (only an explicit "shiggy N" or "N/5"), `dogFriendly` and `onAfter` (`google-calendar/template-fields.ts`): per label a value, explicit `null` when the label is empty / TBD / too messy, nothing when the label is absent, and the description stays whole. A calendar that uses the same labels (`Type`, `Length`, `Friendliness`, `On After`) can opt in the same way; one with other labels (`Dog friendly:`, `Shiggy:`) needs the label table in that module extended first.
  All-day entries are skipped unless the source sets `includeAllDayEvents: true`, or `includeNumberedAllDayEvents: true` for a calendar whose other all-day entries are birthdays, campouts or "may happen" dates (admits numbered ones with no timed entry that day; open slots and venue-less repeating entries stay out). Those two filters are this option's only: `includeAllDayEvents` takes every all-day entry that passes the usual filters, so a calendar that carries blank repeating entries (no venue, no hare: not posted runs) or unnumbered all-day chatter should use the numbered option. Numbered ones still skipped are reported as `diagnosticContext.allDayRunsSkipped` and raise `ALL_DAY_RUNS_SKIPPED`.
- **Google Sheets** (`GOOGLE_SHEETS`): CSV export parsing. Config-driven column mapping. `columns.onAfter` maps an on-after venue column to `onAfter` (Summit `On-After`/`On-On`, Wanchai `Bash`); `columns.moonName` makes a traditional moon name from a Notes cell the title of the `numericSpecialTag` kennel's rows (not `eventLabel`: merge's date-correction probe matches on it). Season tabs of one sheet are not laid out alike, so list the vouching header labels in `columnHeaders` (`{ onAfter: ["On-After", "On-On"] }`): a tab whose header disagrees loses that column instead of filling it from the wrong cell (`row-fields.ts`). Rows where the sheet disagrees with itself (a run number on two dates, or a date two tabs both emit) keep their current fingerprint, with no `onAfter` and no moon title (`findSeamRows`, `applyRollout`; every row when a tab fetch failed): a new `onAfter` value or title re-fingerprints a row and re-merges it, which shuffled Summit's season-seam events on a prod copy.
- **iCal** (`ICAL_FEED`): Standard .ics feeds via `node-ical`.
- **Meetup** (`MEETUP`): Public REST API. Auto-detects `groupUrlname`. A group that repeats a run's post and then posts later runs separately (Paris H3) leaves unedited copies on every date; `meetup/series-copies.ts` drops them beside the real run, and keeps one without the old run number and hares on a date nobody has posted yet.
- **Hash Rego** (`HASHREGO`): hashrego.com scraping with multi-day event splitting.
- **Static Schedule** (`STATIC_SCHEDULE`): RRULE-based event generation. No external fetch.

## Required Conventions
- **Dates:** Store as UTC noon (`new Date(Date.UTC(year, month-1, day, 12, 0, 0))`) to avoid DST issues
- **Times:** `startTime` is a string `"HH:MM"`, not a DateTime
- **IDs:** Use `cuid()` for all generated IDs
- **kennelTags:** `RawEventData.kennelTags` is `string[]` (not a single tag — see PR #1105 / multi-kennel co-host spec). Always emit at least one entry. Single-kennel events: `kennelTags: [config.kennelTag]` or `kennelTags: ["nych3"]`. Multi-kennel co-hosts (Cherry City × OH3 joint trail, etc.): emit all tags; the merge pipeline writes the first as primary `EventKennel` and the rest as secondaries (`isPrimary=false`). Use `kennelCode` strings for stable resolution, not display names.
- **Registration:** Add an `htmlScraperEntries` row to `src/adapters/registry.ts` with an `onHost("example.org")` route (from `src/adapters/host-matcher.ts`; `{ path: "/x" }` for a tenant on a shared host, `{ subdomains: "www" }` when a sibling kennel lives on another subdomain). Never a substring regex: `/eh3\.org/` matched `boiseh3.org` and `/onh3\.wordpress\.com/` matched `asuncionh3.wordpress.com`. Then list the new source under its adapter in `EXPECTED_SOURCES_BY_ADAPTER` in `src/adapters/registry-routing.test.ts`, which fails on any seeded source claimed by two routes or resolving to the wrong adapter.

- **Partial fetches:** a multi-page adapter returns `pagination: { kennelPageFetchErrors, kennelPagesStopReason }` on `ScrapeResult`, and spreads the same object into `diagnosticContext` for ScrapeLog and the admin views. `scrape.ts` skips reconcile on a non-zero count or a non-empty reason, and reads only the typed field. Leave the reason `null` on a clean end. An adapter that fetches one page per kennel can also set `failedKennelSlugs`; if those account for every failure, reconcile narrows to the kennels that were read. Anything in `errors[]` still skips reconcile for the whole source.

- **Cancelled runs:** a row the source marks cancelled (a status field, "CANCELLED" typed over the entry) stays out of `events` and goes into `ScrapeResult.cancelledRuns` through `toCancelledRun(row, { ownPage })` (`src/adapters/cancelled-run.ts`). Dropping it silently leaves the run on when it was the kennel's only upcoming one. Build the row as if the run were on: reconcile matches it to the stored event by its own page, else by run number, start time or title on that date, and never by the date alone. `ownPage: false` when runs share the URL (hareline page, `sourceUrlOverride`) or it can change (a Meetup series occurrence). For a hareline with the word typed over a cell, `isMarkedCancelled(values, notes)` in the same module decides (Herts, Quorn). `isCancellationNotice` (`google-calendar/adapter.ts`) also accepts the word at the end of a title or venue cell (GATR, Jamaica). A row that keeps only its date can't be matched (Nuremberg, the Muscateers diary, the Fort Collins sheet): keep it out of `events` and report nothing. A second page must not re-add a run the first one cancels (Bangkok's next-run page). A run two enabled sources have listed stays on even when both mark it cancelled, because each still shields it from the other (`protectedByOtherSources`; the Bangkok Full Moon runs). Not for postponed runs, or rows that are only missing. Never add to `errors[]` for a cancelled row you can't read: that skips reconcile.

## Shared Utilities — Check Before Writing Similar Logic
The codebase has accumulated several shared helpers that adapter authors keep reinventing. Before adding regex or parsing logic to a new adapter, search these:

- **`src/adapters/utils.ts`** — `extractHashRunNumber` (`#NNN` parser with delimiter guard, see PR #1147), `chronoParseDate` (chrono wrapper with the `D MMM YY` fast-path baked in — see chrono pitfall below), `applyWeekdayShift` (pure helper for shifting dates onto a target weekday — see #1123), date utilities, field extraction.
- **`src/adapters/on-after-text.ts`** — `cleanOnAfterText`: cleans a free-text on-after / pre-lube venue (collapses lines, strips a typed "On-after:" label, drops placeholders, bare links and pasted paragraphs over 160 chars). Google Sheets cells, the SFH3 Prelube / On On On lines and the ABQ H3 On After line all go through it, so a new on-after mapping should too. `namedOnAfterVenue` in the same module is that cleanup plus `null` for a venue still open ("TBD", "TBD - maybe Las Palmas"): ABQ H3 and Tidewater's On-Afters use it (#2438). SFH3 (`splitSFH3AfterFields` in `sfh3-detail-enrichment.ts`, #3159) moves the `Prelube:` and `On On On:` blocks of the iCal feed description and of the run page into `prelube` / `onAfter`: a value that is no venue stays in the description, every iCal row and every enriched `/runs/` row carries a string or `null` (a run page drops an empty row, so absence means "the hares deleted it"), and HTML rows outside the enrichment window leave both fields `undefined`.
- **`src/adapters/hare-extraction.ts`** — exports `extractHares` and `PHONE_TRAILING_RE`. Lifted out of the GCal adapter in #1215; Meetup and Phoenix HHH both import from here. The internal `DEFAULT_HARE_PATTERNS` constant is used as the fallback inside `extractHares`; pass a custom `customPatterns` array if your source needs different shapes.
- **`src/adapters/kennel-patterns.ts`** — `matchKennelPatterns(text, patterns)` implements the spec D15 precedence rule: array-typed values (`["pattern", ["kennelA", "kennelB"]]`) always win once one matches; string-only configs preserve legacy first-match-wins. Use this for any multi-source config.
- **`src/adapters/blogger-api.ts`** — `fetchBloggerPosts()` for Blogspot-hosted sites (bypasses cloud-IP 403 blocking).
- **`src/adapters/wordpress-api.ts`** — `fetchWordPressPosts()` for self-hosted WordPress REST API.
- **`src/adapters/html-scraper/gohash.ts`** — shared parser for goHash.app SaaS sites (Penang H3, HHH Penang).
- **`src/adapters/html-scraper/yii-hareline.ts`** — shared parser for Yii GridView hareline pages (Petaling H3, KL Full Moon).
- **`src/lib/geo.ts`** — `parseDMSFromLocation` (decimal + DMS coordinate parsing — used by GAL geocoder fix in #1195).
- **`src/lib/timezone.ts`** — IANA TZ utilities (`composeUtcStart`, `formatTimeInZone`).

## Optional User-Visible Fields (Capture When Available)
Adapter authors should opportunistically populate these when the source exposes them — every one of them surfaces on the event card or detail panel and materially improves the listing:

- **`hares`** — comma-separated hare names (sanitized in merge pipeline)
- **`location`** / **`locationStreet`** / **`locationUrl`** — venue name, full street address, Google Maps URL
- **`startTime`** — `"HH:MM"` local time string (NOT a DateTime; see Conventions)
- **`endTime`** — `"HH:MM"`, same convention
- **`cost`** — free-form cost text, e.g. `"$10"`, `"$5 cash / $10 card"`, `"Free for virgins"`
- **`description`** — free-form prose (event blurb, theme, what to bring, station info)
- **`onAfter`** — post-run on-after venue/time, free-form (`"On-After: The Pub, 8pm"` → `"The Pub, 8pm"`; also labelled "On On", "On-Inn", "Bash"). Detail panel / event page only, labelled "On-after". Tri-state like `prelube`: `undefined` preserves, a string overwrites, explicit `null` clears. Nothing else from the on-after neighbourhood (what to bring, directions, hares-away time) gets a column: those stay in `description`. Its fingerprint token is gated, so **emit it consistently**: omit it when the source never carries an on-after, and emit explicit `null` only when the label is present but empty/unparseable. Flipping the same event between omitted and `null` across scrapes gives it two fingerprints. (#2711)
- **`trailLengthText`** + **`trailLengthMinMiles`** + **`trailLengthMaxMiles`** — verbatim source string + parsed bounds (e.g. `"3-5 Miles"` → `text="3-5 Miles", min=3, max=5`; `"2.69"` → `text="2.69", min=max=2.69`). UI prefers `text` for display; min/max enables future filter/sort.
- **`difficulty`** — Shiggy Scale 1–5 (UI label is "Shiggy Level"). Adapter must validate range; reject anything outside 1–5 with `null` (see atomic-bundle semantics below).

**Atomic-bundle semantics for `trailLengthText` / `min` / `max` and `difficulty`:**
The merge pipeline treats `undefined` as "preserve existing" and `null` as "explicit clear". When an adapter sees a label with an unparseable value (e.g. `Length: TBD` or `Shiggy Scale: 7`), it must emit explicit `null` for the affected numeric fields rather than `undefined`. Without this, a transition like `3-5 Miles → TBD` leaves stale `min=3, max=5` wired to fresh `text="TBD"` (silent corruption — Codex caught this on PR #1266). Reference pattern: `parseTrailLength` + `parseShiggyScale` in `burlington-hash.ts`.

## Shared-Source Kennel Routing
A single Source row often feeds multiple kennels (aggregator calendars, multi-kennel spreadsheets). HashTracks treats this as a first-class pattern with two distinct routing mechanisms — pick by source type, not invention:

- **`kennelPatterns` (GOOGLE_CALENDAR + others)** — Array of `[regex, kennelCode | kennelCode[]]` tuples. Matched against the event summary. Engine semantics (see `matchCompiledKennelPatterns` in `src/adapters/kennel-patterns.ts`): for string-tuple values it's **first-match wins by order** — the author lists specific patterns *before* generic ones (cycle-9 #1479 LVH3 fix was a re-ordering for exactly this reason). Array-tuple values (`["pattern", ["kennelA", "kennelB"]]`) opt into multi-kennel co-host emission and override any string-tuple matches in the list (spec §2 D15). Pre-compile via `compileKennelPatterns()` at fetch start so the hot path is O(n_patterns) per event, not per-row regex compilation. Reference: `prisma/seed-data/sources.ts:306` (Chicagoland — 12 kennels off one calendar), `src/adapters/google-calendar/adapter.ts:resolveKennelTagFromSummary`.

  ```ts
  config: {
    kennelPatterns: [
      // ORDER MATTERS — C2B3H4 must come before generic CH3 so the
      // shorter pattern doesn't shadow the more-specific one.
      ["C2B3H4|C2B3", "c2b3h4"],
      ["CH3|Chicago Hash|Chicago H3", "ch3"],
    ],
    defaultKennelTag: "ch3", // unmatched events fall through to the host kennel
  }
  ```

  The resolver returns `matchedPattern: boolean` — `true` only when an explicit pattern hit, `false` for default fallback. Downstream filters that should respect kennel attribution (e.g. the CTA recruitment-placeholder filter, #1233) gate on `matchedPattern` so kennel-attributed reminders survive while calendar-wide chatter still drops.

- **`groupFilter` + `columns.group` (GOOGLE_SHEETS)** — For shared hareline spreadsheets where a `Group` / `Kennel` column distinguishes per-row attribution (Munich H3's sheet carries MH3 + MFMH3 + MASS H3 + BNH rows; PR #1576 / #1542). Config takes a string or `string[]`; `tokenizeGroupCell` splits multi-value cells on `/ , ;` so co-branded labels like `"MH3 / BNH"` match either token.

  ```ts
  config: {
    columns: { ..., group: 2 },  // 0-indexed column carrying the Group label
    groupFilter: "MH3",          // or ["MH3", "BNH"] for host + co-host
    kennelTagRules: { default: "mh3-de" },
  }
  ```

  - Whole-token equality after split — `"MH3FAKE"` does NOT match `"MH3"`.
  - Empty cells are treated as ambiguous and **skipped**, never silently routed to the default kennel.
  - **Fail-loud guard**: `groupFilter` without `columns.group` returns an error from `fetch()` before any network call (#1576 Codex review). Misconfig surfaces as an alert, not as dirty data.

**When to onboard sibling kennels:** Each sibling needs its own Source row reading the same CSV URL with its own `groupFilter` and `kennelTagRules.default`. Distinct run-number sequences and active hashers are the trigger; sourceless directory entries violate the no-sourceless-kennels rule.

**Exception: listing-only kennels.** A kennel with `Kennel.listingOnly: true` (created from a Half-Mind listing via the admin discovery queue) is the spec-approved exception to "no sourceless kennels". It has no Source, no ScheduleRule and no events by design; the page is `noindex`, out of the sitemap and the Hareline, and shown in Travel only under "Other kennels near". Audits and onboarding tools must leave it alone (do not flag it as sourceless, and do not attach a STATIC_SCHEDULE to it).

**Joint-trail / co-host rows:** A row like `Group = "MH3 / BNH"` legitimately belongs to both kennels — `tokenizeGroupCell` keeps it under whichever filter is active. The merge pipeline records both via `EventKennel` rows when `RawEventData.kennelTags` carries both codes; see "kennelTags" in Required Conventions.

## Testing Pattern
- Test file lives next to source: `{adapter}.test.ts`
- Save representative HTML as a string constant fixture
- Test the parse function directly with the fixture
- Verify: correct date extraction (UTC noon), field mapping, edge cases
- Use factories from `src/test/factories.ts`

## Pitfalls Checklist (learned the hard way)
- **Honor `options.days`** — filter events through `buildDateWindow(options?.days ?? <default>)`. Never destructure as `_options` and ignore. Exception: GOOGLE_CALENDAR (API caps its own window). Reference: `seletar-h3.ts` fetch() post-PR #535.
- **Default window wide when source is a full-archive single feed** — e.g. Hash Horrors hareline page contains runs back to 2009; default to `365 * 20` so history isn't thrown away every scrape.
- **Sort multi-value joined fields (hares, tags, scribes)** before `join(", ")` — nondeterministic API row order otherwise produces fresh fingerprints per scrape and breaks idempotency. Seletar re-run inserted 74 dup RawEvents before PR #541 fixed it with `[...names].sort((a, b) => a.localeCompare(b)).join(", ")`.
- **Validate payload shape at runtime** — don't trust `as Row[]` type assertions. A 200 with a malformed body (HTML error page, `{status:"1"}`, non-array) must NOT silently succeed — the reconciler will cancel live events on empty rows.
- **Whitelist PII in error diagnostics** — never `JSON.stringify(row)` a row from a participant-returning API; write a `safeRowSample()` that lists non-PII fields explicitly. TS interface narrowing is compile-time only and does NOT filter the runtime object. Reference: `safeRowSample()` in `seletar-h3.ts`.
- **PWA backends often expose open JSON APIs** — before falling back to browser-render, inspect the bundled `main.js` in DevTools for fetch signatures. Seletar's `HashController.php` REST-over-SQL endpoint was discovered this way and unlocked the full 1980→present archive.
- **Historical backfill uses strict date partitioning** — adapter `>= CURDATE()`, backfill `< CURDATE()`, never overlap. Makes the one-shot script safe to re-run with no dedup index. Reference: `HISTORICAL_SQL` in `seletar-h3.ts` + `scripts/backfill-seletar-h3-history.ts`.
- **SonarCloud regex complexity ≤ 20** — prefer multi-pass tokenizers (find section boundaries with a simple regex, then per-section line parsing) over a single regex with alternation + lookahead. Reference: two-pass `findYearHeadings` + `findRunLineStarts` in `hash-horrors.ts`.
- **Sonar S5852 (ReDoS) flags any nested `\s*` in regex alternation** — even when linear in practice. The PR #1266 unit-strip regex went through 3 rewrites before passing: `/\s*\(?\s*miles?\s*\)?\s*$/i` → `/(?:\(miles?\)|miles?|mi)\s*$/i` → procedural `endsWith` loop over a longest-first unit list. When a regex would have any `\s*` adjacent to an alternation group, prefer string operations (`endsWith` / `startsWith` / `slice`) over fighting the analyzer. Reference: `stripTrailingUnit` + `TRAIL_LENGTH_UNITS` in `burlington-hash.ts`.
- **Sonar S5843 regex-complexity bumps fire fast on terminator alternations** — every `\s*` quantifier and every alternation branch counts. The threshold is 20. Reference fix: split `FIELD_TERMINATORS_RE` into three smaller regexes (`FIELD_LABEL_RE`, `FIELD_KEYWORD_RE`, `PARAGRAPH_BREAK_RE`) and use `Math.min()` of their match indices via `findFirstTerminatorIndex()` in `burlington-hash.ts`.
- **`D MMM YY` mis-parse with chrono-node** — chrono mis-parses single-digit-day variants of the unambiguous "D MMM YY" format: `5 May 26` returns `2026-05-26` (treats year fragment as day) instead of `2026-05-05`. The Ladies H4 sawtooth bug in #1067 ate every first-of-month date. This is handled automatically by `chronoParseDate()` in `src/adapters/utils.ts` via the internal `parseDmyAbbrevDate` fast-path — adapters that already use `chronoParseDate` get the fix for free; adapters that call `chrono.parseDate()` directly should switch to the wrapper.
- **`utcRef()` helpers must not blindly append `Z`** — Blogger and self-hosted WordPress publish dates carry explicit offsets like `2026-03-22T18:07:00+07:00`. Appending `"Z"` to that produces `2026-03-22T18:07:00+07:00Z` → `Invalid Date`. Reference: CRH3 / CAH3 fix in #1076. Use `iso.endsWith("Z") ? iso : (iso.match(/[+-]\d\d:\d\d$/) ? iso : iso + "Z")` or trust the source string verbatim.
- **Title fallback must never be the hare name** — Adapters that lack an explicit title field should leave `title` undefined and let `merge.ts` synthesize `"<KennelName> Trail #N"` via `friendlyKennelName`. Setting `title = haresText` (Chiang Mai #1058) causes hare names to appear as event titles on the card and detail page, with no way to recover after the row persists. Reference fix: `parseChiangMaiLine` in #1084 plus the per-PR `scripts/backfill-chiangmai-titles.ts` cleanup.
- **Trust the canonical-detail page date over a calendar grid** — DFW Hash (#1218) had a multi-page layout where the calendar grid date and the detail-page `<h2>Wednesday, April 22, 2026</h2>` heading sometimes disagreed because the grid drifted on multi-day cells. The detail page is canonical; trust it and `console.warn` on mismatches so future drift surfaces in scrape logs (`extractDetailPageDate` in `dfw-hash.ts`).
- **Placeholder / CTA / boilerplate leakage hygiene** — Source authors put generic banner text (kennel slogans, "Hare needed", neighborhood names like "Ikebukuro" / "Akabane", quoted theme captions) where adapters expect structured data. Without a per-source guard, this leakage ends up as `title` / `locationName` / `haresText`. Pattern: introduce per-source config knobs and apply them after extraction:
  - **`staleTitleAliases`** (#1166, #1125) — list of known placeholders that map to the synthesized default title. GCal's Space City (#1125) and Tokyo HC (#1166) ship 22+ entries each.
  - **`titleStripPatterns`** (#1189) — regexes that strip emoji/decoration prefixes before the title is committed.
  - **`titleHarePattern`** (#981, #1125) — per-source regex capturing hares from varied prefix forms (`-Hare-`, `-Haré-`, `DWH-`, `with X`).
  - **`locationOmitIfMatches`** (#1183 / #1238) — case-insensitive list; matched locations drop to `undefined` so the UI renders "venue TBD" instead of leaking CTA copy.
  - **CTA filters at fetch time** (`CTA_EMBEDDED_PATTERNS` in `google-calendar/adapter.ts`, #1123) — strip placeholder titles like `"DST # - Hare Needed"` before merge.
  - When designing a new adapter, scan the source's HTML for repeating banner / nav / CTA strings and pre-empt them with these knobs rather than letting them surface in production.
- **GCal `includeAllDayEvents: true` is opt-in per source** — The Google Calendar adapter filters all-day events by default (most sources publish runs with explicit start times). Calendars that publish *only* all-day events (Eugene H3, Fort Collins's "Rex Manning Day", CUNTh's overrides) need `includeAllDayEvents: true` in the source config or every event is silently dropped. Reference: #1075 / #1149 / #1188.
- **GCal RECURRENCE-ID overrides on non-recurring masters require a second `singleEvents=false` pass** — `singleEvents=true` expands RRULE recurrences but silently drops orphan exception overrides (the epoch `19691231T160000` pattern Google uses). CUNTh had 47 of 91 events invisible until #1075 added a secondary `singleEvents=false` API call wrapped in `try/catch` that filters to override exceptions only. Pattern documented in `google-calendar/adapter.ts` `#fetchAllPages`.
- **FB hosted_events SSR shape rotates; the parser must pin to a small field surface** — The FACEBOOK_HOSTED_EVENTS adapter parses the GraphQL JSON island in `<script type="application/json">` tags. FB rotates the shape periodically (acknowledged in `docs/facebook-integration-strategy.md`); pinning to a small set of fields keeps the parser robust. Listing-tab fields consumed today: `__typename:Event`, `id`, `name`, `start_timestamp`, `is_canceled`, `event_place.contextual_name`, `event_place.location.latitude`, `event_place.location.longitude`. Detail-page enrichment additionally consumes `event_description.text` (from `/events/{id}/`), deliberately NOT `event_place.best_description` (that's the venue blurb, not the post body). Each event is split across TWO related nodes on the listing tab that share the same `id` — a "rich" node with `__typename:Event` (name/event_place) and a "time" node (start_timestamp/is_past). The parser merges by id; both halves must be present to emit. The required request headers are `User-Agent` (browser) + `Sec-Fetch-Dest: document` + `Sec-Fetch-Mode: navigate` + `Sec-Fetch-Site: none` — missing the `Sec-Fetch-*` triplet returns HTTP 400 on either listing or detail URLs. Reference: `src/adapters/facebook-hosted-events/`. Future-add data points (cover image, RSVP counts, end time, etc.) catalogued in `docs/event-schema-future-fields.md`.
  - **Datacenter-IP checkpoint → residential-proxy fallback (#1939):** FB now serves a checkpoint / "content isn't available" wall to *some* Pages from datacenter IPs (Vercel) — HTTP 200, zero `__typename:Event` nodes — so a direct fetch silently yields 0 events. `fetchFbListing` fetches direct first and, when the body `looksLikeFbBlock` (SSR envelope markers absent **or** a `/checkpoint/`/unavailable-content marker present) or the request 403s/throws, retries once through the NAS residential proxy (`safeFetch({ useResidentialProxy: true })`). `config.useResidentialProxy: true` skips the wasted direct attempt for chronically-blocked Pages (Survivor H3, Von Tramp). Detail-page fetches inherit the proxy decision. If both attempts stay blocked the adapter emits a checkpoint error → FAILED scrape (reconcile skipped), never a silent "0 events". The checkpoint is IP-specific and **cannot be reproduced from a dev box / the NAS residential IP** — verify the proxy leg on Vercel prod. `looksLikeFbBlock` lives in `parser.ts` (shared with the shape-break error).
  - **Soft-block (#2589):** FB also serves a *soft* block — HTTP 200 + a valid SSR envelope (`RelayPrefetchedStreamCache`/`__bbox`) + **zero Event nodes** — that `looksLikeFbBlock` does NOT catch (envelope present, no `/checkpoint/`). Prod evidence: this response is byte-for-byte structurally identical to a genuinely-empty Page (both ~610–630 KB, envelope present, no distinguishing HTML marker), so **no HTML heuristic can separate soft-block from empty**; the only real discriminator (a recent non-zero baseline) lives in the health layer, not the stateless adapter. `buildListingSignalErrors` therefore fails loud (→ FAILED, `SCRAPE_FAILURE`) on `0 events + envelope present + zero candidate nodes of any kind` **only for Pages flagged `useResidentialProxy: true`** (the "known datacenter-checkpoint-blocked" set — gsh3, vth3, dh4, soh4, Survivor H3). Non-flagged Pages keep SUCCESS-0 so a genuinely-empty Page never false-fails. Require *zero rejected candidates* too: if the parser rejected any bag (`cancelled`/`no-title`/`invalid-time`/`missing-half` — `admin-notice`/`placeholder` are the coverage-gap path), the events collection DID render, so it's not a block.
  - **Past-events backfill (#1940):** `config.includePastEvents: true` also fetches `/past_hosted_events` (best-effort — a past-tab failure is recorded in `diagnosticContext.pastFetch`, never added to `errors[]`, so it can't disable reconcile of future events). Reconcile-safe: `upcomingOnly: true` clamps reconcile's cancellation window to the future (reconcile.ts), so past events are enrichment-only and never cancelled; a past FB RawEvent (trust 8) overwrites a STATIC_SCHEDULE placeholder title/venue via merge's full-update branch. Past events use **listing-tab fields only** (no per-event detail enrichment — one extra GET/scrape), bounded by `config.pastWindowDays` (default 365). Combined upcoming+past events are deduped by FB event id (upcoming copy wins). Enabled on all FACEBOOK_HOSTED_EVENTS seed rows.

## Reference Adapters (good starting points)
- Simple single-kennel UK: `src/adapters/html-scraper/barnes-hash.ts`
- Div-card layout: `src/adapters/html-scraper/city-hash.ts`
- Table layout: `src/adapters/html-scraper/dublin-hash.ts`
- Few-shot examples: `src/adapters/html-scraper/examples.ts`
