#!/bin/bash
# GitHub Actions only. One gather pass, then save and (maybe) publish:
#   1. the newest data from the orphan "data" branch (one commit, no history: it never bloats the repo). If the
#      branch exists but cannot be fetched, the run stops: starting from empty files could overwrite the archive;
#   2. gather news (required), festival line-ups when stale (optional: on failure the previous file is kept),
#      archive indexes (required);
#   3. safety checks: every JSON file parses, the archive (data/feed/days) has not lost files, data tests pass;
#   4. save the data as a new single commit on "data" (push with lease: refused if the branch moved meanwhile);
#   5. publish when what the site serves differs from what is on gh-pages (a fingerprint of the readable data,
#      site-data.txt, is compared, so a publish that failed earlier is retried on the next run), and only after the
#      JavaScript checks and the browser smoke test pass.
# Every stage is reported as ok / partial / failed in the job summary. A required stage that fails ends the run in
# failure; an optional one (festivals, a share of sources) marks it partial and the run goes on.
# Code and the hand-edited data (watchlist, editor's picks) stay on main.
# Test hooks (tests/test-pipeline.sh): GATHER_CMD, FEST_CMD, LIVE_CMD, SMOKE_CMD, AWARD_CMD replace those steps; PUBLISH_REMOTE in publish.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
DATA_PATHS=(data/feed data/film data/festivals.json data/festivals-cache.json data/live.json data/live-eval.json data/releases.json data/releases-cache.json data/film-metadata.json data/camera-lens.json data/books.json data/books-state.json data/screenplays.json data/screenplays-cache.json data/dop-profiles.json data/dop-profiles-state.json data/dop-words.json data/home-video.json data/tv.json data/trailers.json data/techniques-auto.json data/article-summaries.json data/media-summaries.json data/media-transcripts data/reader-cache.json data/ai-cache-curation.json data/ai-cache-search.json data/ai-cache-reader.json data/ai-cache-media.json data/ai-cache-backfill.json data/ai-cache-enrich.json data/ai-cache-awards.json data/ai-cache-techniques.json)  # books*, screenplays*, dop-profiles*, media-*: carried over here
# What a reader sees (SITE_PATHS, CODE_PATHS) and its fingerprint (site_fp): scripts/site-paths.sh
source scripts/site-paths.sh
TMP="${RUNNER_TEMP:-/tmp}"

# ---------- stage report ----------
declare -a REPORT=()
OVERALL="success"
STAGES_TSV="$(mktemp)"   # name, result, started (epoch s), seconds, note: saved into runs.json (Pipeline health)
MARK=$(date -u +%s); RUN_START=$MARK
stage() { # stage <name> <ok|partial|failed|skipped> <note>  (duration = time since the previous stage ended)
  local now; now=$(date -u +%s)
  local dur=$((now - MARK))
  REPORT+=("| $1 | $2 | ${dur} s | ${3:-} |")
  printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$MARK" "$dur" "${3:-}" >> "$STAGES_TSV"
  MARK=$now
  echo "[stage] $1: $2 (${dur} s)${3:+ — $3}"
  if [ "$2" = "failed" ]; then OVERALL="failed"; elif [ "$2" = "partial" ] && [ "$OVERALL" = "success" ]; then OVERALL="partial"; fi
}
summary() {
  {
    echo "### Gather run: $OVERALL"
    echo
    echo "| Stage | Result | Time | Note |"
    echo "|---|---|---|---|"
    printf '%s\n' "${REPORT[@]}"
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  if [ "$OVERALL" = "partial" ]; then echo "::warning::Gather run finished partially: see the job summary."; fi
}
fail() { stage "$1" failed "$2"; echo "::error::$1: $2"; summary; exit 1; }
trap 'rc=$?; if [ $rc -ne 0 ] && [ "$OVERALL" != "failed" ]; then stage "unexpected error" failed "exit $rc at line $LINENO"; summary; fi' EXIT


# ---------- 1. data branch ----------
OLD=""
set +e
git ls-remote --exit-code --heads origin data >/dev/null 2>&1
LS_RC=$?
set -e
if [ $LS_RC -eq 0 ]; then
  for i in 1 2 3; do
    if git fetch -q origin data 2>/dev/null; then OLD=$(git rev-parse FETCH_HEAD); break; fi
    sleep $((i * 5))
  done
  [ -n "$OLD" ] || fail "fetch data branch" "the data branch exists but could not be fetched (3 tries): stopping so nothing is overwritten"
  rm -rf "${DATA_PATHS[@]}"
  git archive "$OLD" | tar -x
  [ -d data/feed/days ] || fail "fetch data branch" "data branch ${OLD:0:7} has no data/feed/days"
  stage "fetch data branch" ok "${OLD:0:7}"
elif [ $LS_RC -eq 2 ]; then
  stage "fetch data branch" ok "no data branch yet: starting a new archive"
else
  fail "fetch data branch" "could not reach the repository (git ls-remote exit $LS_RC)"
fi
OLD_DAYS=$(ls data/feed/days/*.json 2>/dev/null | wc -l)
OLD_STORIES=$(node -e 'try{console.log(require("./data/feed/index.json").total||0)}catch{console.log(0)}')

# ---------- 1b. award watch (optional) ----------
# Cinematographers nominated for or winning a camera prize at a festival or awards under way join the watchlist
# (scripts/award-watch.mjs) and are searched first by this run's gather. The change is committed to main on top of
# its newest commit (never forced; refused when main moved: the next run tries again) and published with this run.
if [ "${RUN_MODE:-full}" = "full" ]; then
  set +e
  git fetch -q origin main 2>/dev/null && BASE=$(git rev-parse FETCH_HEAD) || BASE=""
  if [ -n "$BASE" ] && git cat-file -e "$BASE:data/watchlist.json" 2>/dev/null; then git show "$BASE:data/watchlist.json" > data/watchlist.json; fi
  AW=$(timeout 60 bash -c "${AWARD_CMD:-node scripts/award-watch.mjs}" 2>&1 | tail -1)
  set -e
  A_MSG=$(node -e 'try{const o=JSON.parse(process.argv[1]);console.log((o.changed?"1":"0")+"\t"+(o.message||"")+"\t"+(o.active||0))}catch{console.log("x\t\t0")}' "$AW")
  IFS=$'\t' read -r A_CH A_TXT A_ACT <<< "$A_MSG"
  if [ "$A_CH" = "x" ]; then stage "award watch" partial "award-watch.mjs failed: ${AW:0:120}"
  elif [ "$A_CH" = "1" ] && [ -n "$BASE" ]; then
    export GIT_INDEX_FILE="$TMP/main-index"
    rm -f "$GIT_INDEX_FILE"; git read-tree "$BASE"
    git update-index --add --cacheinfo "100644,$(git hash-object -w data/watchlist.json),data/watchlist.json"
    MTREE=$(git write-tree); unset GIT_INDEX_FILE
    MC=$(git commit-tree "$MTREE" -p "$BASE" -m "$A_TXT (automatic, scripts/award-watch.mjs)")
    if git push -q origin "$MC:refs/heads/main" 2>/dev/null; then stage "award watch" ok "$A_TXT; $A_ACT names in award season; main ${MC:0:7}"
    else stage "award watch" partial "$A_TXT, but main moved: not committed (next run retries); searched this run anyway"; fi
  else stage "award watch" ok "${A_TXT:-no change}; $A_ACT names in award season"; fi
fi

# ---------- 2. gather, festivals, live results, indexes ----------
# RUN_MODE=live (every 5 minutes during a ceremony): only the live award results, then save and publish
# RUN_MODE=publish: no gathering at all; the data branch is taken as it is, checked, and published (retry of a publish
# that failed after the data was saved, without waiting for or repeating a gather)
RUN_MODE="${RUN_MODE:-full}"
if [ "$RUN_MODE" = "live" ]; then
  stage "gather" skipped "live results only"
  stage "festivals" skipped "live results only"
elif [ "$RUN_MODE" = "publish" ]; then
  stage "gather" skipped "publish only (no gathering)"
  stage "festivals" skipped "publish only"
else
set +e
timeout 300 bash -c "${GATHER_CMD:-node scripts/gather.mjs}" 2>&1 | tee "$TMP/gather.log"
G_RC=${PIPESTATUS[0]}
set -e
[ $G_RC -eq 0 ] || fail "gather" "scripts/gather.mjs exited with $G_RC: nothing saved, the archive stays as it was"
read -r REQ FAILED < <(sed -nE 's/^Gather .*Z: ([0-9]+) requests \(([0-9]+) failed\).*/\1 \2/p' "$TMP/gather.log" | head -1) || true
REQ=${REQ:-0}; FAILED=${FAILED:-0}
if [ "$REQ" -gt 0 ] && [ $((FAILED * 100 / REQ)) -ge 50 ]; then stage "gather" partial "$FAILED of $REQ requests failed"
else stage "gather" ok "$REQ requests, $FAILED failed"; fi
if [ -n "${GEMINI_API_KEY:-}" ]; then
  timeout 240 node scripts/curate-news-gemini.mjs || echo "::warning::Gemini news curation skipped/failed; keeping gathered feed intact"
fi

cp data/festivals.json "$TMP/festivals.prev.json" 2>/dev/null || true
cp data/festivals-cache.json "$TMP/festivals-cache.prev.json" 2>/dev/null || true
set +e
timeout 240 bash -c "${FEST_CMD:-node scripts/festivals.mjs --if-stale}"
F_RC=$?
set -e
if [ $F_RC -eq 0 ]; then stage "festivals" ok
else
  # Optional: keep the previous files untouched
  cp "$TMP/festivals.prev.json" data/festivals.json 2>/dev/null || true
  cp "$TMP/festivals-cache.prev.json" data/festivals-cache.json 2>/dev/null || true
  stage "festivals" partial "festivals.mjs exited with $F_RC: previous line-ups kept"
fi

# Release calendar (Releases page; optional, every 12 hours: on failure the previous files are kept)
cp data/releases.json "$TMP/releases.prev.json" 2>/dev/null || true
cp data/releases-cache.json "$TMP/releases-cache.prev.json" 2>/dev/null || true
set +e
timeout 120 bash -c "${RELEASES_CMD:-node scripts/releases.mjs --if-stale}"
R_RC=$?
set -e
if [ $R_RC -eq 0 ]; then stage "releases" ok
else
  cp "$TMP/releases.prev.json" data/releases.json 2>/dev/null || rm -f data/releases.json
  cp "$TMP/releases-cache.prev.json" data/releases-cache.json 2>/dev/null || rm -f data/releases-cache.json
  stage "releases" partial "releases.mjs exited with $R_RC: previous calendar kept"
fi
fi
# Rebuild the shared metadata index once after all source datasets have been refreshed.
node scripts/build-film-metadata.mjs || fail "film metadata index" "could not build shared film metadata";
# Cinemateca camera/lens backfill is rate-limited and source-tracked; [gather] pushes force-refresh the five priority film records, while a source outage never blocks news publishing.
# Pipeline tests may override this network-backed step so local failure-path scenarios do not query Cinemateca.
if [ -n "${CAMERA_LENS_CMD:-}" ]; then
  set +e
  timeout 240 bash -c "$CAMERA_LENS_CMD"
  CAM_RC=$?
  set -e
  if [ $CAM_RC -eq 0 ]; then stage "camera and lens backfill" skipped "command override (test harness)"
  else stage "camera and lens backfill" partial "override exited with $CAM_RC; previous camera/lens data retained"
  fi
else
  set +e
  timeout 240 node scripts/enrich-camera-lens.mjs
  CAM_RC=$?
  set -e
  if [ $CAM_RC -eq 0 ]; then
    node scripts/build-film-metadata.mjs || fail "film metadata index" "could not merge camera/lens records";
    stage "camera and lens backfill" ok "Cinemateca technical records checked in a capped daily batch"
  else
    stage "camera and lens backfill" partial "enrichment exited with $CAM_RC; previous camera/lens data retained"
  fi
fi
node tests/test-film-metadata-index.mjs || fail "film metadata index test" "shared metadata merge test failed";
node tests/test-camera-lens.mjs || fail "camera/lens test" "camera/lens parsing or source merge failed";
stage "film metadata index" ok "shared film metadata and source-tracked camera/lens records"

# Live award results (optional: on failure the previous data/live.json is kept)
if [ "$RUN_MODE" = "publish" ]; then
  stage "live results" skipped "publish only"
else
if [[ -z "${LIVE_CMD:-}" && "${GITHUB_REPOSITORY:-}" = "ngnmphuc/dop-gazette" ]]; then
  if git fetch -q --depth=1 origin refs/heads/live-awards; then
    git show FETCH_HEAD:live.json > data/live-fast.json || rm -f data/live-fast.json
  fi
fi
cp data/live.json "$TMP/live.prev.json" 2>/dev/null || true
set +e
timeout 150 bash -c "${LIVE_CMD:-node scripts/live.mjs}"
L_RC=$?
set -e
if [ $L_RC -eq 0 ]; then stage "live results" ok
else
  cp "$TMP/live.prev.json" data/live.json 2>/dev/null || rm -f data/live.json
  stage "live results" partial "live.mjs exited with $L_RC: previous results kept"
fi
fi

# Reader copies of pages the live reader cannot open: plain extraction, no key needed. Search words are written inside the
# news and techniques passes (27 Dec 2026), so no separate sweep runs here.
if [ "$RUN_MODE" = "full" ] && [ -z "${GATHER_CMD:-}" ]; then
  if [ -n "${GEMINI_API_KEY:-}" ]; then
    timeout 90 node scripts/summarize-articles.mjs || echo "::warning::Article summaries interrupted; keeping saved summaries"
  fi
  timeout 90 node scripts/reader-fallback-gemini.mjs || echo "::warning::Reader fallback skipped/failed; keeping prior cache intact"
fi

node scripts/build-indexes.mjs || fail "indexes" "scripts/build-indexes.mjs failed: nothing saved"
stage "indexes" ok
if [ "$RUN_MODE" = "full" ]; then node scripts/press-report.mjs || echo "::warning::press report skipped"; fi
# Archive, feed index, search index and id-map must describe the same snapshot before it is committed (one commit
# holds all of them, so a mismatch here would be published as it is). One automatic repair: rebuild every index from
# the archive; if the audit still fails nothing is saved and the message names the layer and the file.
if ! node scripts/audit-data.mjs --root data --out "$TMP/audit-report.json" >"$TMP/audit.txt" 2>&1; then
  cat "$TMP/audit.txt"
  echo "::warning::data audit failed; rebuilding the indexes once from the archive (--full)"
  node scripts/audit-data.mjs --root data --repair-feed-index >/dev/null 2>&1 || true   # feed/index.json from feed/days
  node scripts/build-indexes.mjs --full || fail "data audit" "index rebuild failed: nothing saved"
  node scripts/audit-data.mjs --root data --out "$TMP/audit-report.json" >"$TMP/audit.txt" 2>&1 || { cat "$TMP/audit.txt"; fail "data audit" "$(grep -m1 ERROR "$TMP/audit.txt" | cut -c1-200): nothing saved"; }
  stage "data audit" partial "indexes were out of step with the archive; rebuilt and consistent"
else
  stage "data audit" ok "$(head -1 "$TMP/audit.txt" | sed 's/^Data audit: //')"
fi

# ---------- 3. safety checks ----------
# Only the data paths that exist (live.json appears with the first ceremony window)
HAVE=(); for p in "${DATA_PATHS[@]}"; do [ -e "$p" ] && HAVE+=("$p"); done
NEW_DAYS=$(ls data/feed/days/*.json 2>/dev/null | wc -l)
[ "$NEW_DAYS" -ge "$OLD_DAYS" ] || fail "archive check" "data/feed/days shrank from $OLD_DAYS to $NEW_DAYS files: not saving"
# No day may lose stories abnormally (10 or more, or over 20 %)
if [ -n "$OLD" ]; then node scripts/check-days.mjs "$OLD" || fail "archive check" "a day file lost stories abnormally: not saving"; fi
# Published size: a warning in the gather log above 500 MB (GitHub Pages allows 1 GB)
SIZE_MB=$(du -smc "${HAVE[@]}" index.html css js vendor icons 2>/dev/null | tail -1 | cut -f1)
if [ "${SIZE_MB:-0}" -gt 500 ]; then
  node -e 'const f="data/feed/runs.json",fs=require("fs");try{const r=JSON.parse(fs.readFileSync(f,"utf8"));if(r[0]){(r[0].errs||(r[0].errs=[])).push("Site size "+process.argv[1]+" MB is over 500 MB (GitHub Pages limit: 1 GB)");fs.writeFileSync(f,JSON.stringify(r))}}catch{}' "$SIZE_MB"
  stage "size check" partial "published data is ${SIZE_MB} MB (over 500 MB)"
fi
NEW_STORIES=$(node -e 'try{console.log(require("./data/feed/search/index.json").total||0)}catch{console.log(0)}')
bad=$(find "${HAVE[@]}" -name '*.json' 2>/dev/null | while read -r f; do node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null || echo "$f"; done)
[ -z "$bad" ] || fail "JSON check" "invalid JSON, not saving: $bad"
node scripts/test-data.mjs || fail "data tests" "scripts/test-data.mjs failed: not saving"
stage "data tests" ok "$NEW_DAYS days, $NEW_STORIES stories (was $OLD_DAYS days)"

# The stages so far (gather → data tests) go into this run's runs.json entry, so Pipeline health shows them. The
# publish that follows is recorded on gh-pages itself (build.json, scripts/publish.sh), which the page also reads.
if [ "$RUN_MODE" = "full" ] && [ -f data/feed/runs.json ]; then
  node -e '
    const fs=require("fs"),f="data/feed/runs.json",[tsv]=process.argv.slice(1);
    const r=JSON.parse(fs.readFileSync(f,"utf8"));
    const rows=fs.readFileSync(tsv,"utf8").trim().split("\n").filter(Boolean).map(l=>{const[n,st,at,s,note]=l.split("\t");return{n,st,at:new Date(+at*1e3).toISOString().replace(/\.\d+Z$/,"Z"),s:+s,note:note||undefined}});
    // only this run'"'"'s entry (gather.mjs writes it); an older entry is left as it is
    if(r[0]&&Date.parse(r[0].at)>=(+process.argv[2]-5)*1e3)r[0].stages=rows;else process.exit(0);
    fs.writeFileSync(f,JSON.stringify(r));
  ' "$STAGES_TSV" "$RUN_START" || echo "::warning::could not record the stages in runs.json"
fi

# ---------- 4. save ----------
export GIT_INDEX_FILE="$TMP/data-index"
rm -f "$GIT_INDEX_FILE"
git add -f "${HAVE[@]}"
TREE=$(git write-tree)
unset GIT_INDEX_FILE
if [ -n "$OLD" ] && [ "$TREE" = "$(git rev-parse "$OLD^{tree}")" ]; then
  stage "save data branch" skipped "no change"
else
  NEW=$(git commit-tree "$TREE" -m "Data $(date -u +'%Y-%m-%d %H:%M') UTC")
  # The lease: refused if "data" moved since it was fetched (or, for a first save, if it appeared meanwhile)
  # A refusal because "data" moved (the lease) is final. A server-side error (seen 10 Dec 2026: "remote rejected ...
  # commit_refs_rules") is retried, after checking the branch did not move or already take this commit.
  SAVED=0
  SIDE_FILES='^data/(books|books-state|dop-profiles|dop-profiles-state|dop-words|tv|home-video|home-video-cache|film-metadata)\.json$'
  for i in 1 2 3; do
    if git push -q --force-with-lease="refs/heads/data:$OLD" origin "$NEW:refs/heads/data"; then SAVED=1; break; fi
    if git fetch -q origin data 2>/dev/null; then
      NOW=$(git rev-parse FETCH_HEAD)
      if [ "$NOW" = "$NEW" ]; then SAVED=1; break; fi
      if [ "$NOW" != "$OLD" ]; then
        # A side workflow (books, DoP profiles, Home Video) saved its own file meanwhile: keep that file and save on
        # top of it. Any other change (another gather run) is still never overwritten.
        MOVED=$(git diff --name-only "$OLD" "$NOW")
        if [ -z "$OLD" ] || [ -z "$MOVED" ] || printf '%s\n' "$MOVED" | grep -qvE "$SIDE_FILES"; then echo "::warning::the data branch moved during this run: not overwriting it"; break; fi
        for p in $MOVED; do
          [ "$p" = data/film-metadata.json ] && continue # rebuilt by every run from all sources
          B=$(git rev-parse -q --verify "$NOW:$p") || continue # never drop a file here
          git cat-file blob "$B" > "$p"
          GIT_INDEX_FILE="$TMP/data-index" git update-index --add --cacheinfo "100644,$B,$p"
        done
        TREE=$(GIT_INDEX_FILE="$TMP/data-index" git write-tree)
        NEW=$(git commit-tree "$TREE" -m "Data $(date -u +'%Y-%m-%d %H:%M') UTC"); OLD=$NOW
        echo "a side workflow saved meanwhile: kept $(echo $MOVED)"; continue
      fi
    fi
    echo "::warning::push of the data branch failed (try $i of 3)"; sleep $((i * 10))
  done
  [ $SAVED -eq 1 ] || fail "save data branch" "push refused or failed after 3 tries: the data branch was not changed"
  stage "save data branch" ok "${NEW:0:7}"
fi

# ---------- 5. publish ----------
HASH=$(site_fp)
LIVE=""
if git fetch -q origin gh-pages 2>/dev/null; then LIVE=$(git show FETCH_HEAD:site-data.txt 2>/dev/null || true); fi
# A run that checked out main before a newer commit (deploys run in their own queue) must not publish its older
# code over the newer site: when main has changed beyond this checkout (the watchlist aside, which award watch
# commits itself), the run leaves publishing to the deploy or the next run.
NEWER=""
if git fetch -q origin main 2>/dev/null && ! git diff --quiet HEAD FETCH_HEAD -- . ':(exclude)data/watchlist.json' 2>/dev/null; then NEWER=$(git rev-parse --short FETCH_HEAD); fi
if [ "$HASH" = "$LIVE" ]; then
  stage "publish" skipped "gh-pages already serves this data and code"
elif [ -n "$NEWER" ]; then
  stage "publish" skipped "main has newer code ($NEWER) than this run: the deploy or the next run publishes (data saved)"
else
  node tests/check-js.mjs || fail "publish" "JavaScript checks failed: data saved, site not published"
  if ! node tests/test-classify.mjs >"$TMP/classify.log" 2>&1; then
    WHY=$(grep -E '^  FAIL ' "$TMP/classify.log" | head -5 | sed -E 's/^  FAIL //' | paste -sd';' - | cut -c1-420)
    fail "publish" "cinematography gate test failed (${WHY:-see classify.log}): data saved, site not published"
  fi
  BUILD_ONLY=1 bash scripts/publish.sh
  if ! node -e 'require("playwright")' 2>/dev/null; then
    npm i --no-save --no-audit --no-fund playwright@1.48.2 >/dev/null && npx playwright install --with-deps chromium >/dev/null || fail "publish" "could not install the browser for the smoke test"
  fi
  # live-results runs (every 5 minutes during a ceremony) use the quick smoke test: core pages, festivals, JS errors
  if [ "$RUN_MODE" = "live" ]; then export SMOKE_QUICK=1; fi
  set +e
  bash -c "${SMOKE_CMD:-node tests/smoke.cjs $TMP/gazette-site}" 2>&1 | tee "$TMP/smoke.log"
  S_RC=${PIPESTATUS[0]}
  set -e
  if [ $S_RC -ne 0 ]; then
    # the failing assertions go into the error itself (expected vs actual), so the annotation says why
    WHY=$( (grep -E '^ +FAIL ' "$TMP/smoke.log" || true) | head -3 | sed -E 's/^ +FAIL //' | cut -c1-160 | paste -sd';' - | cut -c1-420)
    fail "publish" "smoke test failed (${WHY:-exit $S_RC, see the log above}): data saved, site not published (the next run retries)"
  fi
  bash scripts/publish.sh || fail "publish" "push to gh-pages failed"
  why="data ${HASH:0:8}"; [ "${LIVE%% *}" = "${HASH%% *}" ] && why="code ${HASH##*code:} (data unchanged)"
  # The push succeeded; whether readers get it is a separate question, asked of the live site itself. The next run sees
  # gh-pages up to date and does not push again, so a site left behind has to be reported by this one.
  if [ -n "${VERIFY_CMD:-}" ] || [ -z "${PUBLISH_REMOTE:-}" ]; then
    set +e
    V=$(bash -c "${VERIFY_CMD:-bash scripts/verify-live.sh '$HASH'}" 2>&1); V_RC=$?
    set -e
    V=$(tail -1 <<< "$V")
    [ "$V_RC" -eq 0 ] || fail "publish" "pushed to gh-pages ($why), but the live site is stale: ${V:0:200}"
    stage "publish" ok "${LIVE:+replaced ${LIVE:0:8}, }$why; $V"
  else
    stage "publish" ok "${LIVE:+replaced ${LIVE:0:8}, }$why"
  fi
fi
summary
