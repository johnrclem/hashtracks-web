#!/usr/bin/env bash
#
# merge-handoff.sh — land a docs-only onboarding handoff PR (or a retro) with main's
# scripts/onboarding-merge-handoff-pr.sh, called by one fixed path so one allow rule covers it
# (docs/ops/system.md#the-wrappers):
#
#   /Users/johnclem/Developer/hashtracks-agents/bin/merge-handoff.sh <pr-number-or-url> [--dry-run] [--from implementer]
#
# The script talks to GitHub only through `gh` (GH_REPO comes from the agent root's env), so it runs
# from a task clone that sync-clone.sh reset to origin/main: the research clone, or the
# implementer's with `--from implementer`. Its exit code passes through (0 merged; 1 a check failed;
# 2 CI didn't finish; 3 a file outside the onboarding allow-list; 4 the merge failed), and the last
# line is "merge-exit=<code>". A usage error exits 64; no merge script in the clone exits 66.
#
# Env (tests only): AGENT_CLONES_DIR (default ~/Developer).

set -uo pipefail

usage() {
  echo "usage: $0 <pr-number-or-url> [--dry-run] [--from research|implementer]" >&2
  exit 64
}

PR="${1:-}"
[[ "$PR" =~ ^([0-9]+|https://github\.com/johnrclem/hashtracks-web/pull/[0-9]+)$ ]] || usage
shift
DRY_RUN=""
FROM=research
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=--dry-run ;;
    --from)
      [[ "${2:-}" == research || "${2:-}" == implementer ]] || usage
      FROM="$2"
      shift
      ;;
    *) usage ;;
  esac
  shift
done

SCRIPT="${AGENT_CLONES_DIR:-$HOME/Developer}/hashtracks-$FROM/scripts/onboarding-merge-handoff-pr.sh"
if [[ ! -f "$SCRIPT" ]]; then
  echo "merge-handoff: no $SCRIPT (run sync-clone.sh $FROM first)" >&2
  echo "merge-exit=66"
  exit 66
fi

# A string, not an array: macOS bash 3.2 treats an empty "${a[@]}" as unbound under set -u.
bash "$SCRIPT" "$PR" ${DRY_RUN:+"$DRY_RUN"}
code=$?
echo "merge-exit=$code"
exit "$code"
