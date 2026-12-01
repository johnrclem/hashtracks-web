# Approval sitting — prompt for an interactive session

The owner's approvals come in sittings, not as a daily queue: two or three a week, about 15 minutes
of the owner's time each (plan v3.3 §4). Agent PRs that nobody fixes reach the owner not ready, so the
sitting makes every waiting PR ready first, then shows each one with its packet, and takes the
owner's labels in one pass.

The owner opens a fresh session in `~/Developer/hashtracks-web` and pastes:

> Run the approval sitting in `docs/ops/approval-sitting-prompt.md`.

## Rules

1. **Never add `owner-approved` yourself.** The owner adds it, from their own account, in step 4.
   The write gate stamps only the owner's label ([`system.md#write-gate`](system.md#write-gate)).
2. **No push after a PR is offered.** Every fix lands before the PR's packet is shown. A problem
   found after that waits for a new PR or the next sitting, or the owner removes and re-adds the
   label. Pushes after an offer caused five re-labels in the week of 23 Nov.
3. **Never merge.** A labelled agent PR is merged by its own task; the owner merges their own PRs.
4. **Prod is read-only.** SQL with `PGOPTIONS='-c default_transaction_read_only=on'`; migrations
   only through `npm run migration:dry-run` ([`system.md#dry-run`](system.md#dry-run)).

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
If a label's gate run was dropped from the queue (no stamp), ask the owner to re-add that label.
Don't push to a labelled PR.

## 5. Report

One line per PR in the session: approved, asked (the question), closed, or not ready (why). The
weekly scorecard counts the labels on its own (O11: owner approvals, re-labels, agent-PR review
latency), so there is nothing else to record.
