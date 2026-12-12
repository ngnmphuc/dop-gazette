#!/usr/bin/env bash
# After a side workflow (books, DoP profiles) saved its file to the data branch: start a full gather run, which also
# publishes. Not a publish-only run: GitHub keeps one pending run per concurrency group and cancels the older, so a
# publish-only run used to replace the scheduled gather run waiting in the "gazette" queue (12 Dec 2026: no gathering
# for 3 hours). A gather run already queued reads the data branch when it starts, so none is added then.
#   bash scripts/start-gather.sh <owner/repo>
set -eu
REPO="$1"
q=$(gh api "repos/$REPO/actions/workflows/update.yml/runs?status=queued&per_page=50" --jq '[.workflow_runs[] | select(.event != "push")] | length' 2>/dev/null || echo 0)
if [ "$q" -gt 0 ]; then echo "a gather run is already queued: it publishes the saved file"; exit 0; fi
gh api -X POST "repos/$REPO/actions/workflows/update.yml/dispatches" -f ref=main -f "inputs[mode]=full" && echo "gather run started"
