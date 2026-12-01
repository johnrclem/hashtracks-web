#!/usr/bin/env bash
#
# sync-clone.sh — bring a scheduled task's clone to origin/main: the first step of every run.
#
# The task prompts call it alone, by its fixed path, with no `cd` and no variables, so the owner's
# one allow rule for this path covers it (docs/ops/system.md#the-wrappers):
#
#   /Users/johnclem/Developer/hashtracks-agents/bin/sync-clone.sh <audit-fixer|implementer|research>
#
# 1. Fetches, detaches at origin/main and cleans (keeping node_modules and local settings), or
#    clones on the first run.
# 2. Dependencies. The fixer and the implementer get their own: `npm ci --ignore-scripts` (no
#    package install scripts run) when package-lock.json or the Node version changed since the last
#    install (a stamp inside node_modules), then `prisma generate` from node_modules/.bin every run,
#    because the clean deletes the generated client. An old symlink to the owner's node_modules is
#    removed first (the link only, never what it points to). The research task only runs scripts,
#    so it keeps a read-only link to the owner's node_modules.
#
# The last line is "sync-clone: OK <task> <sha> deps=<installed|current|linked|missing>" (exit 0)
# or "sync-clone: FAILED <task>: <step>" (exit 1). A usage error exits 64.
#
# Env (tests only): AGENT_CLONES_DIR (default ~/Developer), AGENT_OWNER_CHECKOUT (default
# ~/Developer/hashtracks-web).

set -uo pipefail

TASK="${1:-}"
case "$TASK" in
  audit-fixer | implementer | research) ;;
  *)
    echo "usage: $0 <audit-fixer|implementer|research>" >&2
    exit 64
    ;;
esac

CLONE="${AGENT_CLONES_DIR:-$HOME/Developer}/hashtracks-$TASK"
OWNER_NM="${AGENT_OWNER_CHECKOUT:-$HOME/Developer/hashtracks-web}/node_modules"
STAMP=node_modules/.sync-clone-stamp

fail() {
  echo "sync-clone: FAILED $TASK: $1"
  exit 1
}

# 1. The clone, at origin/main.
if [[ -d "$CLONE/.git" ]]; then
  cd "$CLONE" || fail "cd $CLONE"
  git fetch -q --prune origin || fail "git fetch"
  # The previous run's branch was pushed; discarding its local leftovers is expected.
  git checkout -q -f --detach origin/main || fail "git checkout origin/main"
  git clean -q -fdx -e node_modules -e .claude/settings.local.json || fail "git clean"
else
  gh repo clone johnrclem/hashtracks-web "$CLONE" -- -q || fail "gh repo clone"
  cd "$CLONE" || fail "cd $CLONE"
fi

# 2. Dependencies.
if [[ "$TASK" == research ]]; then
  if [[ -e node_modules ]]; then
    deps=linked
  elif [[ -L node_modules ]]; then
    # A link whose target is gone: the owner's node_modules is missing right now.
    deps=missing
  elif [[ -d "$OWNER_NM/.bin" ]]; then
    ln -s "$OWNER_NM" node_modules || fail "link node_modules"
    deps=linked
  else
    deps=missing
  fi
else
  if [[ -L node_modules ]]; then rm node_modules || fail "remove the node_modules link"; fi
  want="$(shasum -a 256 package-lock.json | cut -d' ' -f1) node $(node --version)" || fail "hash package-lock.json"
  if [[ -f "$STAMP" && "$(cat "$STAMP")" == "$want" ]]; then
    deps=current
  else
    # --ignore-scripts: no package's install script runs. The one this repo needs (postinstall:
    # prisma generate) runs below, from the installed binary.
    npm ci --ignore-scripts --no-audit --no-fund --loglevel=error >/dev/null || fail "npm ci"
    printf '%s\n' "$want" >"$STAMP"
    deps=installed
  fi
  node_modules/.bin/prisma generate >/dev/null 2>&1 || fail "prisma generate"
fi

echo "sync-clone: OK $TASK $(git rev-parse --short HEAD) deps=$deps"
