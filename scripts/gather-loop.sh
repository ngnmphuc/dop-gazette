#!/bin/bash
# GitHub Actions only. One gather pass: newest code and data from main, gather, festival line-ups when stale,
# save to main, publish the site. Then again every INTERVAL minutes until LOOP_MINUTES have passed.
# GitHub starts scheduled runs late and skips many (in practice about once an hour), so one run covers the time
# until the next: the site gets new stories about every 10 minutes. A new run cancels the one in progress.
set -u
INTERVAL=${INTERVAL:-10}
LOOP_MINUTES=${LOOP_MINUTES:-45}
cd "$(dirname "$0")/.."
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
end=$(( $(date +%s) + LOOP_MINUTES * 60 ))
pass=0
while :; do
  pass=$((pass + 1))
  start=$(date +%s)
  echo "::group::Pass $pass ($(date -u +%H:%M) UTC)"
  # Newest code, watchlist and data (a pass that could not be saved is dropped and gathered again)
  git fetch -q origin main && git reset -q --hard origin/main
  node scripts/gather.mjs || echo "::warning::The gather script failed in pass $pass."
  # "Run workflow" refreshes the festival line-ups on its first pass only
  if [ "$pass" -gt 1 ]; then GITHUB_EVENT_NAME=schedule node scripts/festivals.mjs --if-stale || true
  else node scripts/festivals.mjs --if-stale || echo "::warning::Festival line-ups failed."; fi
  git add data/feed $(ls -d data/film data/festivals.json data/festivals-cache.json 2>/dev/null)
  if git diff --cached --quiet; then
    echo "No changes."
  else
    git commit -q -m "Gather $(date -u +'%Y-%m-%d %H:%M') UTC"
    saved=""
    for i in 1 2 3 4; do
      if git pull -q --rebase origin main && git push -q origin HEAD:main; then saved=1; break; fi
      git rebase --abort 2>/dev/null
      sleep $((i * 5))
    done
    if [ -n "$saved" ]; then bash scripts/publish.sh || echo "::warning::Publishing the site failed in pass $pass."
    else echo "::warning::Pass $pass could not be saved (main changed meanwhile); the next pass gathers again."; fi
  fi
  echo "::endgroup::"
  next=$(( start + INTERVAL * 60 ))
  [ "$next" -lt "$end" ] || break
  now=$(date +%s)
  [ "$next" -gt "$now" ] && sleep $(( next - now ))
done
echo "Done: $pass passes."
