#!/usr/bin/env bash
# Only the public snapshot is published. Never push code, secrets or the data tree.
set -euo pipefail
export LIVE_FAST=1
unset GEMINI_API_KEY
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
ref=refs/heads/live-awards
parent=$(git ls-remote origin "$ref" | cut -f1)
last=""
if [[ -n "$parent" ]]; then
  git fetch --depth=1 -q origin "$ref"
  parent=$(git rev-parse FETCH_HEAD)
  last=$(git rev-parse "$parent:live.json")
  git show "$parent:live.json" > data/live-fast.json
fi
end=$((SECONDS + 1860))
while ((SECONDS < end)); do
  next=$((SECONDS + 60))
  timeout 55 node scripts/live.mjs || { echo 'Live scan failed, preserving previous snapshot'; sleep 30; continue; }
  blob=$(git hash-object -w data/live.json)
  if [[ "$last" != "$blob" ]]; then
    tree=$(printf '100644 blob %s\tlive.json\n' "$blob" | git mktree)
    commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m 'Update Live Awards results')
    git push -q origin "$commit:$ref"
    last=$blob
    parent=$commit
  fi
  node -e 'const l=require("./data/live.json");process.exit(l.live||l.events.some(e=>Date.parse(e.startsAt)-Date.now()<2100000)?0:1)' || break
  if ((next > SECONDS)); then sleep "$((next - SECONDS))"; fi
done
