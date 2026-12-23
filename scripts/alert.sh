#!/bin/bash
# Pipeline alert (GitHub Actions, last step of each job, runs even when the job failed):
#   - two failed runs in a row (this one and the one before it) → opens one issue "[Alert] Pipeline failure", or
#     comments on it when it is already open;
#   - a successful run → closes that issue with a comment.
# Needs GH_TOKEN with issues: write. Usage: JOB_STATUS=success|failure|cancelled bash scripts/alert.sh
set -uo pipefail
TITLE="${ALERT_TITLE:-[Alert] Pipeline failure}"
WF="${ALERT_WORKFLOW:-update.yml}"   # the workflow whose previous run is compared
REPO="${GITHUB_REPOSITORY:?}"
RUN_URL="${GITHUB_SERVER_URL:-https://github.com}/$REPO/actions/runs/${GITHUB_RUN_ID:-0}"
open=$(gh api "repos/$REPO/issues?state=open&per_page=50" -q "[.[] | select(.title == \"$TITLE\" and (.pull_request | not))][0].number // empty" 2>/dev/null)
if [ "${JOB_STATUS:-}" = "success" ]; then
  if [ -n "$open" ]; then
    # Close only after two green runs in a row: 7–10 Dec 2026 a flaky check closed the issue on every lucky run and
    # reopened a new one an hour later (issues #3–#17), so the outage never looked continuous.
    prevok=$(gh api "repos/$REPO/actions/workflows/$WF/runs?status=completed&per_page=5" -q "[.workflow_runs[] | select(.id != ${GITHUB_RUN_ID:-0})][0].conclusion // empty" 2>/dev/null)
    if [ "$prevok" != "success" ]; then
      gh api -X POST "repos/$REPO/issues/$open/comments" -f body="Green once: $RUN_URL ($(date -u +'%Y-%m-%d %H:%M') UTC). The issue closes after a second green run in a row." >/dev/null && echo "First green run: alert issue #$open stays open."
      exit 0
    fi
    gh api -X POST "repos/$REPO/issues/$open/comments" -f body="Recovered: $RUN_URL ran green at $(date -u +'%Y-%m-%d %H:%M') UTC (second green run in a row)." >/dev/null
    gh api -X PATCH "repos/$REPO/issues/$open" -f state=closed >/dev/null && echo "Alert issue #$open closed."
  fi
  exit 0
fi
# "cancelled" is somebody's decision (or a newer deploy), not a fault: no alert, and nothing is started again
[ "${JOB_STATUS:-}" = "failure" ] || exit 0
# The run before this one (completed, same workflow)
prev=$(gh api "repos/$REPO/actions/workflows/$WF/runs?status=completed&per_page=5" -q "[.workflow_runs[] | select(.id != ${GITHUB_RUN_ID:-0})][0].conclusion // empty" 2>/dev/null)
# A run that hit its time limit ended without a result: it counts as a failure, a cancelled or skipped one does not
if [ "$prev" != "failure" ] && [ "$prev" != "timed_out" ]; then echo "First failure in a row: no alert yet."; exit 0; fi
body="Two or more runs in a row failed. Latest: $RUN_URL ($(date -u +'%Y-%m-%d %H:%M') UTC, ${GITHUB_EVENT_NAME:-?}, job ${GITHUB_JOB:-?}). The job summary shows which stage failed. This issue closes itself when a run succeeds."
if [ -n "$open" ]; then
  gh api -X POST "repos/$REPO/issues/$open/comments" -f body="$body" >/dev/null && echo "Commented on alert issue #$open."
else
  n=$(gh api -X POST "repos/$REPO/issues" -f title="$TITLE" -f body="$body" -q .number) && echo "Opened alert issue #$n."
fi
