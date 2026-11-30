#!/bin/bash
# GitHub Actions only. One gather pass, then save and (maybe) publish:
#   1. the newest data from the orphan "data" branch (one commit, no history: it never bloats the repo);
#   2. gather news, festival line-ups when stale (6 h), archive indexes;
#   3. safety checks: every JSON file parses, and the archive (data/feed/days) has not lost files;
#   4. save the data as a new single commit on "data" (force-push with lease: refused if the branch moved meanwhile);
#   5. publish the site to gh-pages only when stories, film news, festivals or indexes changed.
# Code and the hand-edited data (watchlist, editor's picks) stay on main.
set -euo pipefail
cd "$(dirname "$0")/.."
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
DATA_PATHS=(data/feed data/film data/festivals.json data/festivals-cache.json)
# What a reader sees: a change here publishes the site
SITE_PATHS=(data/feed/days data/feed/latest.json data/feed/search data/feed/id-map data/feed/dop-stats.json data/film data/festivals.json)

OLD=""
if git fetch -q origin data 2>/dev/null; then OLD=$(git rev-parse FETCH_HEAD); fi
if [ -n "$OLD" ]; then
  rm -rf "${DATA_PATHS[@]}"
  git archive "$OLD" | tar -x
  echo "Data from the data branch (${OLD:0:7})."
else
  echo "::warning::No data branch yet: starting from the files on main."
fi
OLD_DAYS=$(ls data/feed/days/*.json 2>/dev/null | wc -l)

node scripts/gather.mjs || echo "::warning::The gather script failed."
node scripts/festivals.mjs --if-stale || echo "::warning::Festival line-ups failed."
node scripts/build-indexes.mjs || echo "::warning::Building the archive indexes failed."

# Safety: never save broken or shrunken data over the good copy
NEW_DAYS=$(ls data/feed/days/*.json 2>/dev/null | wc -l)
if [ "$NEW_DAYS" -lt "$OLD_DAYS" ]; then
  echo "::error::data/feed/days shrank from $OLD_DAYS to $NEW_DAYS files: not saving."
  exit 1
fi
bad=$(find "${DATA_PATHS[@]}" -name '*.json' 2>/dev/null | while read -r f; do node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null || echo "$f"; done)
if [ -n "$bad" ]; then
  echo "::error::Invalid JSON, not saving: $bad"
  exit 1
fi

# Data tests (scripts/test-data.mjs): JSON, ids, dates, indexes, festivals. A critical failure stops the run.
if ! node scripts/test-data.mjs; then
  echo "::error::Data tests failed: not saving."
  exit 1
fi

# One-commit snapshot of the data paths, built in a separate index (main's index is not touched)
export GIT_INDEX_FILE="${RUNNER_TEMP:-/tmp}/data-index"
rm -f "$GIT_INDEX_FILE"
git add -f "${DATA_PATHS[@]}"
TREE=$(git write-tree)
unset GIT_INDEX_FILE
if [ -n "$OLD" ] && [ "$TREE" = "$(git rev-parse "$OLD^{tree}")" ]; then
  echo "No changes."
  exit 0
fi
NEW=$(git commit-tree "$TREE" -m "Data $(date -u +'%Y-%m-%d %H:%M') UTC")
git push -q --force-with-lease="refs/heads/data:$OLD" origin "$NEW:refs/heads/data"
echo "Saved data ${NEW:0:7}."

publish=""
if [ -z "$OLD" ]; then publish=1
else
  for p in "${SITE_PATHS[@]}"; do
    if [ "$(git rev-parse -q --verify "$NEW:$p" || true)" != "$(git rev-parse -q --verify "$OLD:$p" || true)" ]; then publish=1; echo "Changed: $p"; break; fi
  done
fi
if [ -n "$publish" ]; then
  # Same gate as a deploy from main: code checks and a browser smoke test of the built site before gh-pages changes
  node tests/check-js.mjs || { echo "::error::JavaScript checks failed: not publishing."; exit 1; }
  BUILD_ONLY=1 bash scripts/publish.sh
  if ! node -e 'require("playwright")' 2>/dev/null; then
    npm i --no-save --no-audit --no-fund playwright@1.48.2 >/dev/null && npx playwright install --with-deps chromium >/dev/null
  fi
  node tests/smoke.cjs "${RUNNER_TEMP:-/tmp}/gazette-site" || { echo "::error::Smoke test failed: data saved, site not published."; exit 1; }
  bash scripts/publish.sh
else echo "Only bookkeeping changed (state, logs): site not republished."; fi
