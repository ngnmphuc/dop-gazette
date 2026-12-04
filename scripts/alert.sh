#!/bin/bash
# Pipeline alert (GitHub Actions, last step of each job, runs even when the job failed):
#   - two failed runs in a row (this one and the one before it) → opens one issue "[Alert] Pipeline failure", or
#     comments on it when it is already open;
#   - a successful run → closes that issue with a comment.
# Needs GH_TOKEN with issues: write. Usage: JOB_STATUS=success|failure|cancelled bash scripts/alert.sh
set -uo pipefail
TITLE="[Alert] Pipeline failure"
REPO="${GITHUB_REPOSITORY:?}"
RUN_URL="${GITHUB_SERVER_URL:-https://github.com}/$REPO/actions/runs/${GITHUB_RUN_ID:-0}"
open=$(gh api "repos/$REPO/issues?state=open&per_page=50" -q "[.[] | select(.title == \"$TITLE\" and (.pull_request | not))][0].number // empty" 2>/dev/null)
if [ "${JOB_STATUS:-}" = "success" ]; then
  if [ -n "$open" ]; then
    gh api -X POST "repos/$REPO/issues/$open/comments" -f body="Recovered: $RUN_URL ran green at $(date -u +'%Y-%m-%d %H:%M') UTC." >/dev/null
    gh api -X PATCH "repos/$REPO/issues/$open" -f state=closed >/dev/null && echo "Alert issue #$open closed."
  fi
  exit 0
fi
[ "${JOB_STATUS:-}" = "failure" ] || exit 0
# The run before this one (completed, same workflow)
prev=$(gh api "repos/$REPO/actions/workflows/update.yml/runs?status=completed&per_page=5" -q "[.workflow_runs[] | select(.id != ${GITHUB_RUN_ID:-0})][0].conclusion // empty" 2>/dev/null)
if [ "$prev" != "failure" ]; then echo "First failure in a row: no alert yet."; exit 0; fi
body="Two or more runs in a row failed. Latest: $RUN_URL ($(date -u +'%Y-%m-%d %H:%M') UTC, ${GITHUB_EVENT_NAME:-?}, job ${GITHUB_JOB:-?}). The job summary shows which stage failed. This issue closes itself when a run succeeds."
if [ -n "$open" ]; then
  gh api -X POST "repos/$REPO/issues/$open/comments" -f body="$body" >/dev/null && echo "Commented on alert issue #$open."
else
  n=$(gh api -X POST "repos/$REPO/issues" -f title="$TITLE" -f body="$body" -q .number) && echo "Opened alert issue #$n."
fi
