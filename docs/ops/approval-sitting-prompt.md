# Approval sitting — prompt for an interactive session

The owner's approvals come in sittings, not as a daily queue: two or three a week, about 15 minutes
of the owner's time each (plan v3.3 §4). Agent PRs that nobody fixes reach the owner not ready, so the
sitting makes every waiting PR ready first, then shows each one with its packet, and takes the
owner's labels in one pass. It then applies the history backfills of merged PRs (step 5), on the
owner's OK.

The owner opens a fresh session in `~/Developer/hashtracks-web` and pastes:

> Run the approval sitting in `docs/ops/approval-sitting-prompt.md`.

## Rules

1. **Never add `owner-approved` yourself.** The owner adds it, from their own account, in step 4.
   The write gate stamps only the owner's label ([`system.md#write-gate`](system.md#write-gate)).
2. **No push after a PR is offered.** Every fix lands before the PR's packet is shown. A problem
   found after that waits for a new PR or the next sitting, or the owner removes and re-adds the
   label. Pushes after an offer caused five re-labels in the week of 23 Nov.
3. **Never merge.** A labelled agent PR is merged by its own task; the owner merges their own PRs.
4. **Prod is read-only,** with one exception: step 5's backfill apply, run only after the owner
   says OK in this chat to that PR's dry-run counts. Otherwise, SQL with
   `PGOPTIONS='-c default_transaction_read_only=on'`; migrations only through
   `npm run migration:dry-run` ([`system.md#dry-run`](system.md#dry-run)).

## 1. List what waits on the owner

```bash
gh pr list --state open --limit 100 --json number,title,headRefName,author,createdAt,labels,isDraft,mergeStateStatus
```

A PR waits on the owner when it isn't a draft, has no `owner-approved`, isn't an
`onboarding-handoff` (research merges those itself), and is either an agent PR (a branch under
`audit-fix/`, `onboard/` or `onboarding/`, or the labels `audit-fix` or `onboarding-impl`) or carries
`write:migration` or a workflow change. The ops digest's `approvalsWaiting.prs` is the same list
with write class and gate status. Also list:
- **Re-approvals:** a PR whose `owner-approved` is older than its head commit (it moved after the
  label). The gate fails it until the owner re-adds the label.
- **Owner-branch PRs** that pass the gate without a label and only wait for the owner's merge.

**Skip any PR whose `write-gate` already passes without the label** (the agent data-only, small
adapter fix and owner-authored paths in [`system.md#write-gate`](system.md#write-gate)). One call reads the gate
for every open PR:

```bash
gh pr list --state open --limit 100 --json number,labels,statusCheckRollup --jq '.[] | select(any(.labels[]; .name == "owner-approved") | not) | {n: .number, gate: ([.statusCheckRollup[]? | select(.context == "write-gate") | .state] | first)}'
```

`SUCCESS` means no label is needed: leave the PR out of the packet and the label pass. An
owner-authored one is listed only as waiting for the owner's merge.

Order: agent PRs first, oldest first; then workstream PRs that need the label; then the rest.

## 2. Make each one ready, before showing it

For each PR, in a worktree of its branch:
- **Red checks:** read the failing job (`gh run view <run> --log-failed`) and fix the cause. When
  `claude-review` is the only failure and it failed on infrastructure, re-run it once
  (`gh run rerun <run> --failed`). Codacy and Sonar findings: fix them, or mark a false positive as
  the repo's notes describe.
- **Review comments:** answer every unresolved thread, with a fix or a reply saying why not.
- **Behind `main`:** `gh pr update-branch <n>`.
- Wait until every check on the final head is green or skipping, **except the ones that wait for the
  label itself**: an agent or migration PR's `write-gate` stays `pending` (and `backfill/approved` is
  absent) until the owner adds `owner-approved`. That is expected, not a reason to hold the PR back.
  A workflow change's `write-gate` *fails* until then; that also clears with the label. Check both in
  step 4, after the label.

A PR you can't make ready in the sitting stays off the label list. Say why in step 3.

## 3. Show the packet, on the final head

One block per PR:

- **#N title**: branch, age in hours, head commit (short sha), checks (all green, or which are skipped).
- **Write class:** `write:docs`, `write:code` or `write:migration`, with the `Migration kind:` line
  (`insert-only` or `updates`) and the `write-gate` status.
- **Diff in three lines.**
- **Dry-run counts** for a migration, from a fresh run against current prod:
  `BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npm run migration:dry-run -- prisma/migrations/<dir>`, giving
  per-statement row counts. An `updates` migration waits alone (plan §3.4).
- **Review:** the producing session's `/code-review` result, if the body gives one.
- **Recommendation:** approve, ask (the one question), or close.

## 4. Take the labels in one pass

Ask the owner once which PRs to approve. The owner adds the labels from their own account, in the
GitHub UI or in their own terminal:

```bash
gh pr edit <n> --add-label owner-approved
```

Then check each one, now that it carries the label: the `backfill/approved` stamp on the head and a
`write-gate` success
(`gh api repos/johnrclem/hashtracks-web/commits/<head>/status --jq '.statuses[] | "\(.context) \(.state)"'`).
The stamp takes about **4 minutes**: the gate run queues behind the others. Ask the owner to re-add
a label only when that PR's run (`gh run list --workflow write-gate.yml --limit 10`) has finished and
its head still has no stamp; re-adding sooner starts a second run and counts as a re-label. Don't push
to a labelled PR. If the head has the stamp but `write-gate` still says "A3: no stamp yet", the run
read GitHub before its own stamp showed up (it re-reads for about 14 seconds first): re-run that run
(`gh run rerun <id>`, started by the owner's account) instead of re-labelling.

## 5. Apply merged history backfills

An onboarding PR can ship a history backfill (`scripts/backfill-<kennel>-history*.ts` and its frozen
JSON in `scripts/data/`). The owner applies it by hand after the merge; nothing else runs it. The
implementer labels such a PR `backfill-pending`. When a later PR is what makes the apply runnable
(it adds the source by migration or rebinds the loader, as #3372 did for #3269), that later PR
carries the label instead. The ops digest lists the merged ones with their age, and once one is
more than 7 days old the watchdog shows "History backfill applies" as `BLOCKED_ON_OWNER`.

```bash
gh pr list --state merged --label backfill-pending --limit 100 --json number,title,mergedAt,body
```

Take them oldest merge first. Run the scripts in `~/Developer/hashtracks-web` on `main`, pulled
(`git switch main && git pull --ff-only`), because the script reads that checkout's `.env`. If the
checkout has uncommitted work or sits on another branch, ask the owner before switching. Use
Node 24.20+ (`.nvmrc`); [`prod-data-ops.md`](../../.claude/rules/prod-data-ops.md) explains why.

1. **Read the body.** Take each command under "Backfill apply command". If the body asks for a
   decision first (#3269 did), put that question to the owner and skip the PR until they answer.
2. **Dry run:** the same command without `BACKFILL_APPLY=1`. It reads only the frozen JSON, not
   the database: it prints how many past rows it would load, their date range and three samples.
   Show the owner that output.
3. **Note prod before,** on the public kennel page of each kennel in the archive. The slug is
   `toSlug(shortName)` (`src/lib/kennel-utils.ts`), not the kennelCode:
   ```bash
   curl -s https://www.hashtracks.xyz/kennels/<slug> | grep -o -E '(totalEvents|oldestEventDate)[^,]*' | sort -u
   ```
   These numbers don't show whether this archive was applied: a backfill that fills a gap inside
   the existing history (`backfill-fishhh-run13-fix.ts`) leaves `oldestEventDate` where it was.
   Apply anyway (step 4).
4. **Apply only on the owner's OK** to that output, given in this chat for this PR:
   `BACKFILL_APPLY=1 npx tsx scripts/backfill-….ts`, exactly as the body gives it. If the session
   isn't allowed to run it (auto mode can refuse a prod write), give the owner the command to run in
   their own terminal and wait for them. An apply is safe to repeat: the merge pipeline skips rows
   it already holds, so a backfill applied earlier prints `created=0` with its rows under `skipped`.
   Show the owner the apply's own summary; if it reports blocked events, event errors or unmatched
   kennel tags, stop there and ask.
5. **Verify** from that summary: `blocked=0` and `eventErrors=0`, with the rows created or skipped
   as already there. Then check the page again: `totalEvents` went up by no more than `created`,
   and an archive that reaches back past the old history has moved `oldestEventDate` to the dry
   run's first date.
6. **Swap the label,** only once every command in the PR has verified:
   `gh pr edit <n> --remove-label backfill-pending --add-label backfill-applied`.

## 6. Report

One line per PR in the session: approved, asked (the question), closed, or not ready (why). One line
per backfill: applied and verified (the apply's summary line, old and new `oldestEventDate` and
`totalEvents`), waiting on a
decision (the question), or not applied (why). The weekly scorecard counts the labels on its own
(O11: owner approvals, re-labels, agent-PR review latency), so there is nothing else to record.
