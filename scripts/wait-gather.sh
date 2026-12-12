#!/usr/bin/env bash
# Waits (up to 40 minutes) until no run of the given workflows that writes the data branch is queued or in progress.
# Runs started by a push only deploy the site and are not waited for.
#   bash scripts/wait-gather.sh <owner/repo> <workflow.yml>...
set -u
REPO="$1"; shift
for i in $(seq 1 80); do
  n=0
  for wf in "$@"; do
    for s in in_progress queued; do
      c=$(gh api "repos/$REPO/actions/workflows/$wf/runs?status=$s&per_page=50" --jq '[.workflow_runs[] | select(.event != "push")] | length' 2>/dev/null || echo 1)
      n=$((n + c))
    done
  done
  [ "$n" -eq 0 ] && { echo "no gather run in progress"; exit 0; }
  echo "waiting: $n run(s) in progress or queued ($i)"; sleep 30
done
echo "::warning::gather runs kept going for 40 minutes; saving with the lease anyway"
