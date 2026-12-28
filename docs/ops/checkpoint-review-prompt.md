# Checkpoint review — prompt for an interactive session

Every Monday at 08:30 UTC, after the 08:00 prediction ledger has scored the week's snapshots, the
`weekly-scorecard` cron computes the round's scorecard, stores it in its `AutomationRun` row,
files a `lane:decision` issue titled **"Checkpoint CPn — <date>"** and emails the owner the same
summary. The checkpoints of the January 2027 round are CP5 11 Jan, CP6 18 Jan (halfway), CP7 25 Jan
and CP8 1 Feb; CP1–CP4 were the November–December 2026 round. A run on another day is a preview of
the next checkpoint, and after the last one the issue is titled "Weekly scorecard".

The owner opens a fresh session in `~/Developer/hashtracks-web` and pastes:

> Run the checkpoint review in `docs/ops/checkpoint-review-prompt.md` for this week's checkpoint issue.

The review takes about 20 minutes of the owner's time. Everything below is read-only except the
review page, the issue comment and closing the issue, which the owner approves in the session.

## 1. Read

1. **The checkpoint issue:** the newest open `lane:decision` issue whose title starts with
   "Checkpoint" or "Weekly scorecard":
   ```bash
   gh issue list --state open --label lane:decision --search 'in:title Checkpoint' --json number,title,createdAt,body
   ```
   If there is none, the cron didn't deliver: check the scorecard's `AutomationRun` row (below) and
   the watchdog's `cron:weekly-scorecard` state, and compute the scorecard by hand from the targets
   in [`src/lib/scorecard/config.ts`](../../src/lib/scorecard/config.ts).
2. **The stored scorecard:** the checkpoint issue's body is the full table. For the raw values, read
   the latest run row with a read-only query:
   ```bash
   PGOPTIONS='-c default_transaction_read_only=on' psql "$(grep -m1 '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '"')" -At -c \
     "SELECT \"startedAt\", status, jsonb_pretty(metrics->'values'), jsonb_pretty(metrics->'datedChecks') FROM \"AutomationRun\" WHERE automation = 'cron:weekly-scorecard' ORDER BY \"startedAt\" DESC LIMIT 1"
   ```
   `values` holds each measure's value, what the table showed, its target and status;
   `datedChecks` the dated checks. **Don't call the ops-digest API for this:** an agent API call is
   a liveness signal (see "Watchdog" in [`system.md#automations`](system.md#automations)), so the
   watchdog reads it as the digest having run (on 8 Dec this wrongly closed alarm #3375).
   Last week's issue (closed) gives the previous values.
3. **The plan:** `~/.claude/plans/hashtracks-next-round-2026-11/round-plan-2027-01.md` (approved
   27 Dec 2026): its workstreams, targets and decisions. The defect bundles are in the newest
   `defect-bundles-*.md` beside it.
4. **What moved this week:** merged PRs (`gh pr list --state merged --search "merged:>=<last Monday>"`),
   the linked sessions' notes in the shared notes folder, and the last seven ops digests in
   `~/Developer/hashtracks-ops-digests/`.

## 2. Fill in what the server can't read

Rows marked **n/a** in the issue have no server source yet. Fill them in where you can and say how:

- **R6 human visitors per week:** PostHog, with WS8's bot filter (`docs/growth/2026-11-diagnostic.md`).
  Also drop internal traffic: `AND coalesce(properties.internal_user, false) != true` in SQL, or the
  event filter `internal_user` *is not set* in an insight. Admins and any browser opened once with
  `?internal=1` carry that property (PR #3144); the count is only clean for weeks after it shipped.
- **R6 visits from outreach links:** PostHog pageviews with the outreach kit's UTM tags
  (`docs/growth/outreach-kit.md` has the query), with the same bot and internal filters. That query
  reads the last four weeks and this one: add `AND t0 >= now() - INTERVAL 7 DAY` to its `WHERE`.
- **R1 wrong or missing upcoming run, filed → fixed:** of the `lane:defect` issues closed as
  completed this week (not "not planned"), take those about a wrong date, time or place on a run
  that was still to come when filed, or a missing one. Report the median hours from filed to closed,
  and how many there were.
- **R3 sources failing over 7 days with no issue:** enabled sources with `healthStatus` FAILING whose
  last successful scrape is over 7 days old, less those an open issue names.
- **G reopened within 30 days:** `gh issue list --label lane:defect --state all --search "reopened"`
  is not reliable; read the timeline of last month's closes (`gh api repos/johnrclem/hashtracks-web/issues/<n>/timeline`).
- **R5 (GSC) and the Sentry rows:** automated since 18 Dec 2026 (`GSC_SERVICE_ACCOUNT_JSON`, A7;
  `SENTRY_READ_TOKEN`, A8). Read a row in Search Console or Sentry only when it says "not available".
  The sitemap row passes when the `/sitemap.xml` index, or else every section sitemap
  (`/sitemap-{static,kennels,regions,events}.xml`, each submitted as its own entry), was read in the
  last 7 days with no errors: Search Console has left the index entry at "Couldn't fetch" since 27 Nov
  while it reads the sections, so that status alone is not a failure.
- **G scrape-route DB queries per trace** (target ≤30): always by hand, even with A8. In Sentry,
  take the last 7 days of `/api/cron/scrape/[sourceId]` transactions, count the `span.op:db` spans
  in each and report the median (with mean and p90). Traces are sampled whole at 10%, so the
  per-trace numbers stand as read; only totals scale ×10. The Sentry N+1 event count beside it is
  tracked only: the detector still fires on about 17% of scrape traces after the fix.
- **R2 and R4 rows the server can't see** (their note starts "filled in by the digest or checkpoint
  review"). Write each as a number with how you got it, never an estimate passed off as a count:
  - **Productive scheduled-task runs:** the last seven digests' "Productive runs, 7 days" line
    (Automations section), or the scheduled-tasks tools' run history. A run is productive if it
    reached its work phase or stopped for a reason its manual names (blocked on the owner, nothing
    to do, held by an `onboarding-blocked` issue). A run that stalled on a permission prompt, was
    denied by the classifier, failed its setup or preflight, or ended with no summary is not.
    Give the total and each task, and name the unproductive runs with their cause. The server
    can't count these: a stalled run leaves no trace it can see.
  - **Labels on PRs that need none:** sort the PRs in the "owner-approved labels" row. Keep: a migration
    that updates or deletes, a schema change, a workflow change. Avoidable: an insert-only
    migration, docs, one-adapter code. Re-labels are already counted on their own row.
- **Dated checks marked "manual":** CP6's three (deep-dive cadence, the 15 January recheck of dark
  kennels, hub pages in Google) and CP8's round close. Each says what to read.
- **Prediction checks "not available" because the ledger hasn't scored this week:** the 08:00
  `cron:prediction-ledger` run failed or hasn't run. Read its latest `AutomationRun` row (read-only
  SQL, as in 1.2) and the watchdog's state for it. Once it has a successful run, judge the checks by
  hand: `precisionByTier` in `src/lib/scorecard/measures.ts` holds the query, and a band needs 20
  matured HIT + MISS rows (`MIN_MATURED_PER_BAND`).

Never write to prod for any of this: reads only, with
`PGOPTIONS='-c default_transaction_read_only=on'` for SQL.

## 3. Report

Write the review in the session, short:

1. **Headline:** objectives on track, behind, and missed, in one line each.
2. **Each miss** (status `missed`, or a guardrail `not yet`): its value against the target, the
   cause you found (cite the PR, issue, scrape log or digest), and whether the plan's workstream for
   it is still the right one.
3. **Not-yet rows** that won't make their next checkpoint at this week's pace.
4. **Dated checks:** pass, fail, or what you read by hand.
5. **The two counted kinds** (R1): the note on "Labelled details left in the description" names the
   largest sources. Compare it with last week's issue and look into any source whose number jumped:
   a reader may have broken. If a `profile-list` issue is open, say how many kennels wait on it.
6. **Re-prioritisation:** what to cut, reorder or add, within the PR caps and three sessions at
   once. Never propose raising a cap; propose cutting from the bottom of the
   priority order instead. If a target is wrong (not the work), say so and propose the new target
   as a change to `src/lib/scorecard/config.ts`.

## 4. Record (with the owner's OK in the session)

1. **Review page:** update https://claude.ai/artifact/MSp9n2T5C9mDhstNYizRNv with this
   checkpoint's table, misses with causes, and the re-prioritisation. Read the page first and keep
   its structure; add the checkpoint as a new section, don't rewrite earlier ones.
2. **Issue:** comment the review (scrub it first: `npx tsx scripts/scrub.ts`), then close the issue
   as completed. Closing it is what tells next week's digest the review happened.
3. **Plan:** if the owner accepted re-prioritisation, record it in the plan file's change log.
4. **Targets:** a target change is a PR to `src/lib/scorecard/config.ts`, not an edit here.

## At CP8 (1 Feb)

Also draft the next round's plan: what each objective ended at, what carried over, what to stop.
The next round replaces `CHECKPOINTS`, `MEASURES` and `DATED_CHECKS` in `src/lib/scorecard/config.ts`; until then
the cron keeps running weekly and titles its issue "Weekly scorecard", judging nothing against a
checkpoint.
