#!/bin/bash
# Pipeline test (no GitHub, no network): runs scripts/gather-run.sh against a throwaway copy of the repository with a
# local bare remote holding main, data and gh-pages, and checks each failure path:
#   bash tests/test-pipeline.sh            (needs the data branch: run where origin/data exists, e.g. after a fetch)
# Scenarios: a normal run publishes and records the data fingerprint; a second run skips publishing; the gather
# step crashing, the data branch not fetchable, the archive shrinking and the smoke test failing all end in failure
# with the data branch (and gh-pages) untouched; festivals failing is "partial" and keeps the previous file; a
# gh-pages that serves other data (an earlier publish failed) or older code (a deploy never ran) is republished.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
W=$(mktemp -d)
trap '[ -n "${KEEP:-}" ] || rm -rf "$W"' EXIT
fails=0
ok() { echo "  ok   $1"; }
bad() { echo "  FAIL $1"; fails=$((fails + 1)); }

git -C "$REPO" rev-parse -q --verify origin/data >/dev/null || { echo "origin/data not found: git fetch origin data first"; exit 1; }
git init -q --bare "$W/remote.git"
git -C "$REPO" push -q "$W/remote.git" HEAD:refs/heads/main origin/data:refs/heads/data
# gh-pages starts out of date (whatever production serves), so the first run must publish
mkdir -p "$W/seed" && git -C "$W/seed" init -q -b gh-pages && echo stale > "$W/seed/site-data.txt" && git -C "$W/seed" add -A && git -C "$W/seed" -c user.name=t -c user.email=t@t commit -qm seed && git -C "$W/seed" push -q "$W/remote.git" gh-pages
# The working tree under test: main as it is on disk (uncommitted changes included)
git -C "$W/remote.git" symbolic-ref HEAD refs/heads/main && git clone -q -b main "$W/remote.git" "$W/run" && (cd "$REPO" && git ls-files -co --exclude-standard -z | grep -zv '^data/feed\|^data/film\|^data/festivals' | xargs -0 -I{} cp --parents {} "$W/run/" 2>/dev/null)

ref() { git -C "$W/remote.git" rev-parse -q --verify "refs/heads/$1" 2>/dev/null || echo none; }
G_OK="echo 'Gather 2026-01-01T00:00:00Z: 10 requests (0 failed), 0 raw items, 0 new, 1 ms.'"
run() { # run <name> [env…] : runs gather-run.sh, prints exit code and the summary's stage lines
  local name=$1; shift
  rm -rf "$W/tmp"; mkdir -p "$W/tmp"; : > "$W/summary.md"
  (cd "$W/run" && env KEEP_LOG=1 RUNNER_TEMP="$W/tmp" GITHUB_STEP_SUMMARY="$W/summary.md" PUBLISH_REMOTE="$W/remote.git" \
     CAMERA_LENS_CMD="true" GATHER_CMD="$G_OK" FEST_CMD="true" RELEASES_CMD="true" LIVE_CMD="true" SMOKE_CMD="true" AWARD_CMD="echo '{\"changed\":false,\"message\":\"no change\",\"active\":0}'" "$@" bash scripts/gather-run.sh > "$W/$name.log" 2>&1)
  echo $?
}
stage_of() { grep -E "^\| $1 \|" "$W/summary.md" | awk -F'|' '{gsub(/ /,"",$3);print $3}' | head -1; }

echo "Pipeline test in $W"

# A. normal run: data unchanged, site published with its fingerprint
rc=$(run A)
[ "$rc" = 0 ] && [ "$(stage_of publish)" = ok ] && git -C "$W/remote.git" show gh-pages:site-data.txt >/dev/null 2>&1 && ok "normal run publishes and records site-data.txt" || { bad "normal run (exit $rc, publish $(stage_of publish))"; tail -20 "$W/A.log"; }
# The first run may save once (indexes rebuilt by this code); from here on the data branch must not move
D0=$(ref data)
P1=$(ref gh-pages)
git -C "$W/remote.git" show gh-pages:data/film/index.json >/dev/null 2>&1 && ok "the published site always has data/film/index.json (empty before the film archive exists)" || bad "gh-pages has no data/film/index.json (the page would get a 404)"

# B. same data again: nothing saved, nothing to publish
rc=$(run B)
[ "$rc" = 0 ] && [ "$(stage_of publish)" = skipped ] && [ "$(ref gh-pages)" = "$P1" ] && ok "second run skips publishing (gh-pages serves this data)" || bad "second run (exit $rc, publish $(stage_of publish))"
[ "$(ref data)" = "$D0" ] && [ "$(stage_of 'save data branch')" = skipped ] && ok "unchanged data: data branch not rewritten" || bad "data branch rewritten without changes"

# C. gather crashes: failure, nothing saved
rc=$(run C GATHER_CMD="bash -c 'echo crash; exit 3'")
[ "$rc" != 0 ] && [ "$(stage_of gather)" = failed ] && [ "$(ref data)" = "$D0" ] && ok "gather crash fails the run, data untouched" || bad "gather crash (exit $rc, gather $(stage_of gather))"

# D. festivals fail: partial, previous file kept, run succeeds
rc=$(run D FEST_CMD="bash -c 'echo broken > data/festivals.json; exit 4'")
fest_same=$(cd "$W/run" && git -C "$W/remote.git" show data:data/festivals.json | cmp -s - data/festivals.json && echo y)
[ "$rc" = 0 ] && [ "$(stage_of festivals)" = partial ] && [ "$fest_same" = y ] && grep -q "Gather run: partial" "$W/summary.md" && ok "festivals failure is partial, previous festivals.json kept" || bad "festivals failure (exit $rc, festivals $(stage_of festivals), kept $fest_same)"

# E. data branch exists but cannot be fetched: stop before anything is written
mkdir -p "$W/shim"
cat > "$W/shim/git" <<EOF
#!/bin/bash
if [ "\$1" = fetch ] && [[ " \$* " == *" origin data"* ]]; then echo "simulated network error" >&2; exit 128; fi
exec $(command -v git) "\$@"
EOF
chmod +x "$W/shim/git"
rc=$(run E PATH="$W/shim:$PATH")
[ "$rc" != 0 ] && [ "$(stage_of 'fetch data branch')" = failed ] && [ "$(ref data)" = "$D0" ] && ok "unfetchable data branch stops the run, data untouched" || bad "unfetchable data branch (exit $rc)"

# F. archive shrinks: refused
rc=$(run F GATHER_CMD="bash -c 'rm -f \$(ls data/feed/days/*.json | head -1); $G_OK'")
[ "$rc" != 0 ] && [ "$(ref data)" = "$D0" ] && ok "shrunken archive is refused, data untouched" || bad "shrunken archive (exit $rc)"

# F2. one day loses 10 stories: refused
rc=$(run F2 GATHER_CMD="node -e 'const fs=require(\"fs\");const f=\"data/feed/days/\"+fs.readdirSync(\"data/feed/days\").sort()[0];const a=JSON.parse(fs.readFileSync(f,\"utf8\"));fs.writeFileSync(f,JSON.stringify(a.slice(10)))'; $G_OK")
[ "$rc" != 0 ] && [ "$(stage_of 'archive check')" = failed ] && [ "$(ref data)" = "$D0" ] && ok "a day losing 10 stories is refused, data untouched" || bad "day shrink (exit $rc, archive check $(stage_of 'archive check'))"

# G. gh-pages serves other data (an earlier publish failed): republished
git clone -q -b gh-pages "$W/remote.git" "$W/ghp" && echo "0000" > "$W/ghp/site-data.txt" && git -C "$W/ghp" add -A && git -C "$W/ghp" -c user.name=t -c user.email=t@t commit -qm stale && git -C "$W/ghp" push -qf origin HEAD:gh-pages
rc=$(run G)
[ "$rc" = 0 ] && [ "$(stage_of publish)" = ok ] && [ "$(git -C "$W/remote.git" show gh-pages:site-data.txt)" != "0000" ] && ok "stale gh-pages is republished on the next run" || bad "stale gh-pages (exit $rc, publish $(stage_of publish))"

# G2. gh-pages serves this data but older code (a deploy from main never ran): republished with the new code
git -C "$W/ghp" fetch -q origin gh-pages && git -C "$W/ghp" reset -q --hard FETCH_HEAD && sed -i 's/code:.*/code:000000000000/' "$W/ghp/site-data.txt" && git -C "$W/ghp" add -A && git -C "$W/ghp" -c user.name=t -c user.email=t@t commit -qm oldcode && git -C "$W/ghp" push -qf origin HEAD:gh-pages
rc=$(run G2)
[ "$rc" = 0 ] && [ "$(stage_of publish)" = ok ] && ! git -C "$W/remote.git" show gh-pages:site-data.txt | grep -q "code:000000000000" && grep -q "data unchanged" "$W/summary.md" && ok "gh-pages with older code is republished (data unchanged)" || bad "older code on gh-pages (exit $rc, publish $(stage_of publish))"

# H. smoke test fails: failure, gh-pages untouched
git -C "$W/ghp" fetch -q origin gh-pages && git -C "$W/ghp" reset -q --hard FETCH_HEAD && echo "1111" > "$W/ghp/site-data.txt" && git -C "$W/ghp" add -A && git -C "$W/ghp" -c user.name=t -c user.email=t@t commit -qm stale2 && git -C "$W/ghp" push -qf origin HEAD:gh-pages
P2=$(ref gh-pages)
rc=$(run H SMOKE_CMD="false")
[ "$rc" != 0 ] && [ "$(stage_of publish)" = failed ] && [ "$(ref gh-pages)" = "$P2" ] && ok "failed smoke test blocks publishing" || bad "failed smoke test (exit $rc, publish $(stage_of publish))"

# I. live-results run (every 5 minutes during a ceremony): no gather, new results saved and published
rc=$(run I RUN_MODE=live GATHER_CMD="false" LIVE_CMD="echo '{\"v\":1,\"updatedAt\":\"2027-03-14T22:00:00Z\",\"live\":true,\"events\":[{\"id\":\"oscars\",\"name\":\"Academy Awards\",\"year\":2027,\"start\":\"2027-03-14\",\"end\":\"2027-03-14\",\"state\":\"live\",\"winners\":{}}]}' > data/live.json")
[ "$rc" = 0 ] && [ "$(stage_of gather)" = skipped ] && [ "$(stage_of 'live results')" = ok ] && [ "$(stage_of 'save data branch')" = ok ] && [ "$(stage_of publish)" = ok ] && git -C "$W/remote.git" show data:data/live.json | grep -q oscars && ok "live run skips gathering, saves and publishes the results" || bad "live run (exit $rc, gather $(stage_of gather), live $(stage_of 'live results'), save $(stage_of 'save data branch'), publish $(stage_of publish))"

# K. a run that gathers records its stages (name, result, start, seconds) in its runs.json entry on the data branch
G_NEW="node -e 'const fs=require(\"fs\"),f=\"data/feed/runs.json\";let r=[];try{r=JSON.parse(fs.readFileSync(f,\"utf8\"))}catch{}r.unshift({at:new Date().toISOString().replace(/\\.\\d+Z\$/,\"Z\"),req:1,fail:0,added:0});fs.writeFileSync(f,JSON.stringify(r))' && $G_OK"
rc=$(run K GATHER_CMD="$G_NEW")
st=$(git -C "$W/remote.git" show data:data/feed/runs.json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s)[0]||{};console.log((r.stages||[]).map(x=>x.n+"="+x.st+(Number.isFinite(x.s)&&x.at?"":"?")).join(","))})')
[ "$rc" = 0 ] && [[ "$st" == *"gather=ok"* ]] && [[ "$st" == *"data tests=ok"* ]] && [[ "$st" != *"?"* ]] && ok "stages are recorded in the run's runs.json entry ($st)" || bad "stages not recorded (exit $rc: $st)"

# L. award watch adds a name: committed to main on top of its newest commit (watchlist only), the run goes on
M0=$(ref main)
A_ADD="node -e 'const fs=require(\"fs\"),f=\"data/watchlist.json\",w=JSON.parse(fs.readFileSync(f,\"utf8\"));w.names.push({hints:[],id:\"test-award-dop\",name:\"Test Award Dop\",note:\"Nominated: Test 2027\",src:\"award\",aw:[]});fs.writeFileSync(f,JSON.stringify(w))' && echo '{\"changed\":true,\"message\":\"Watchlist: 1 cinematographers added from award nominations\",\"active\":1}'"
rc=$(run L AWARD_CMD="$A_ADD")
M1=$(ref main)
[ "$rc" = 0 ] && [ "$(stage_of 'award watch')" = ok ] && [ "$M1" != "$M0" ] && [ "$(git -C "$W/remote.git" rev-parse "$M1^")" = "$M0" ] \
  && git -C "$W/remote.git" show main:data/watchlist.json | grep -q test-award-dop \
  && [ "$(git -C "$W/remote.git" diff --name-only "$M0" "$M1")" = "data/watchlist.json" ] && ok "award watch commits the watchlist to main (one file, on top of main)" || bad "award watch commit (exit $rc, stage $(stage_of 'award watch'))"
# L2. award watch failing is partial: the run goes on, main untouched
rc=$(run L2 AWARD_CMD="exit 3")
[ "$rc" = 0 ] && [ "$(stage_of 'award watch')" = partial ] && [ "$(ref main)" = "$M1" ] && ok "award watch failure is partial, main untouched" || bad "award watch failure (exit $rc, stage $(stage_of 'award watch'))"

# M. film press archive: a run that creates film day files saves them; a later run losing one of their stories is
# refused (data untouched); deleting a day older than the retention is allowed
MK="node -e 'const fs=require(\"fs\");fs.mkdirSync(\"data/film/days\",{recursive:true});const old=new Date(Date.now()-400*864e5).toISOString().slice(0,10);fs.writeFileSync(\"data/film/days/2026-12-01.json\",JSON.stringify([{id:\"fa000000001\",t:\"A\",u:\"https://a.example/1\",at:\"2026-12-01T01:00:00Z\"},{id:\"fa000000002\",t:\"B\",u:\"https://a.example/2\",at:\"2026-12-01T02:00:00Z\"}]));fs.writeFileSync(\"data/film/days/\"+old+\".json\",JSON.stringify([{id:\"fa000000003\",t:\"C\",u:\"https://a.example/3\",at:old+\"T01:00:00Z\"}]));const L=JSON.parse(fs.readFileSync(\"data/film/latest.json\",\"utf8\"));const by={};for(const x of L){const d=new Date(Date.parse(x.at)+252e5).toISOString().slice(0,10);(by[d]=by[d]||[]).push(x)}for(const [d,l] of Object.entries(by))if(!fs.existsSync(\"data/film/days/\"+d+\".json\"))fs.writeFileSync(\"data/film/days/\"+d+\".json\",JSON.stringify(l));const days=fs.readdirSync(\"data/film/days\").sort().reverse().map(f=>[f.slice(0,10),JSON.parse(fs.readFileSync(\"data/film/days/\"+f,\"utf8\")).length]);fs.writeFileSync(\"data/film/index.json\",JSON.stringify({v:1,keepDays:365,total:days.reduce((n,d)=>n+d[1],0),days}))' && $G_OK"
rc=$(run M1 GATHER_CMD="$MK")
D1=$(ref data)
[ "$rc" = 0 ] && git -C "$W/remote.git" show data:data/film/days/2026-12-01.json >/dev/null 2>&1 && ok "film press day files are saved on the data branch" || bad "film days not saved (exit $rc)"
LOSE="node -e 'const fs=require(\"fs\"),f=\"data/film/days/2026-12-01.json\";fs.writeFileSync(f,JSON.stringify(JSON.parse(fs.readFileSync(f,\"utf8\")).slice(1)))' && $G_OK"
rc=$(run M2 GATHER_CMD="$LOSE")
[ "$rc" != 0 ] && [ "$(stage_of 'archive check')" = failed ] && [ "$(ref data)" = "$D1" ] && ok "losing one film press story is refused, data untouched" || bad "film story loss (exit $rc, archive check $(stage_of 'archive check'))"
OLDDEL="node -e 'const fs=require(\"fs\");for(const f of fs.readdirSync(\"data/film/days\"))if(f.slice(0,10)<new Date(Date.now()-365*864e5).toISOString().slice(0,10))fs.rmSync(\"data/film/days/\"+f);const days=fs.readdirSync(\"data/film/days\").sort().reverse().map(f=>[f.slice(0,10),JSON.parse(fs.readFileSync(\"data/film/days/\"+f,\"utf8\")).length]);fs.writeFileSync(\"data/film/index.json\",JSON.stringify({v:1,keepDays:365,total:days.reduce((n,d)=>n+d[1],0),days}))' && $G_OK"
rc=$(run M3 GATHER_CMD="$OLDDEL")
[ "$rc" = 0 ] && [ "$(ref data)" != "$D1" ] && ! git -C "$W/remote.git" ls-tree --name-only data data/film/days/ | grep -q "$(date -u -d '-400 days' +%Y-%m-%d)" && ok "a film press day past the retention is deleted and saved" || bad "retention delete (exit $rc, archive check $(stage_of 'archive check'))"

# O. incident review, 11 Dec 2026 (36 red runs: "smoke test failed" said nothing about which check)
stale_pages() { git -C "$W/ghp" fetch -q origin gh-pages && git -C "$W/ghp" reset -q --hard FETCH_HEAD && echo "$1" > "$W/ghp/site-data.txt" && git -C "$W/ghp" add -A && git -C "$W/ghp" -c user.name=t -c user.email=t@t commit -qm stale && git -C "$W/ghp" push -qf origin HEAD:gh-pages; }
# O1. the failing assertion of the smoke test is in the error itself
stale_pages 2222
rc=$(run O1 SMOKE_CMD="echo '  FAIL 390px Home: layout shift while loading 0.135 (under 0.1)'; exit 1")
[ "$rc" != 0 ] && [ "$(stage_of publish)" = failed ] && grep -q "::error::publish: smoke test failed (390px Home: layout shift while loading 0.135" "$W/O1.log" && ok "a failed smoke test names the failing check in the error" || bad "smoke failure message (exit $rc): $(grep '::error::' "$W/O1.log" | head -1)"
# O2. mode=publish: no gathering, the data already saved is published (retry of a failed publish)
stale_pages 3333
D2=$(ref data); P3=$(ref gh-pages)
rc=$(run O2 RUN_MODE=publish GATHER_CMD="false" FEST_CMD="false" RELEASES_CMD="false" LIVE_CMD="false")
[ "$rc" = 0 ] && [ "$(stage_of gather)" = skipped ] && [ "$(stage_of 'live results')" = skipped ] && [ "$(stage_of publish)" = ok ] && [ "$(ref data)" = "$D2" ] && [ "$(ref gh-pages)" != "$P3" ] && ok "mode=publish publishes the saved data without gathering (data branch untouched)" || bad "publish-only run (exit $rc, gather $(stage_of gather), publish $(stage_of publish))"
# O3. indexes out of step with the archive are rebuilt before saving (one repair), never saved as they were
# (the 9 Dec case: feed/index.json written without the newest archive day)
DRIFT="$G_NEW && node -e 'const fs=require(\"fs\"),f=\"data/feed/index.json\",i=JSON.parse(fs.readFileSync(f,\"utf8\"));const d=i.days.shift();i.total-=d[1];fs.writeFileSync(f,JSON.stringify(i))'"
rc=$(run O3 GATHER_CMD="$DRIFT")
[ "$rc" = 0 ] && [ "$(stage_of 'data audit')" = partial ] && grep -q "rebuilt and consistent" "$W/summary.md" && ok "index drift is repaired before the data is saved" || bad "index drift (exit $rc, data audit $(stage_of 'data audit'))"
# O4. the server refuses the push of the data branch once (seen 10 Dec: "commit_refs_rules"): retried, then saved
cat > "$W/remote.git/hooks/pre-receive" <<'HOOK'
#!/bin/bash
while read old new ref; do
  if [ "$ref" = refs/heads/data ] && [ ! -f "$(dirname "$0")/../rejected-once" ]; then touch "$(dirname "$0")/../rejected-once"; echo "fatal error in commit_refs_rules (simulated)" >&2; exit 1; fi
done
HOOK
chmod +x "$W/remote.git/hooks/pre-receive"
D3=$(ref data)
rc=$(run O4 GATHER_CMD="$G_NEW")
rm -f "$W/remote.git/hooks/pre-receive"
[ "$rc" = 0 ] && grep -q "try 1 of 3" "$W/O4.log" && [ "$(stage_of 'save data branch')" = ok ] && [ "$(ref data)" != "$D3" ] && ok "a refused push is retried and the data is saved" || bad "push retry (exit $rc, save $(stage_of 'save data branch'))"

# P. a push that GitHub Pages does not serve is not a publication (the live check runs after the push)
stale_pages 4444
rc=$(run P1 VERIFY_CMD="echo 'still serves 4444'; exit 1")
[ "$rc" != 0 ] && [ "$(stage_of publish)" = failed ] && grep -q "live site is stale: still serves 4444" "$W/P1.log" && ok "publish fails when the live site stays stale" || bad "stale live site (exit $rc, publish $(stage_of publish))"
stale_pages 5555
rc=$(run P2 VERIFY_CMD="echo 'live after check 1'")
[ "$rc" = 0 ] && [ "$(stage_of publish)" = ok ] && grep -q "live after check 1" "$W/summary.md" && ok "publish succeeds once the live site serves the build" || bad "live check (exit $rc, publish $(stage_of publish))"

# M1/M2. "data" moves while the run works (24 Dec 2026): a side workflow's own file is kept and the run saves on top of
# it; anything else (another gather run) is never overwritten
cat > "$W/move.sh" <<'EOS'
set -e
cd "$1"; export GIT_INDEX_FILE="$2/move-index"; rm -f "$GIT_INDEX_FILE"
git read-tree refs/heads/data
git update-index --add --cacheinfo "100644,$(echo '{"side":"saved meanwhile"}' | git hash-object -w --stdin),$3"
git update-ref refs/heads/data "$(git -c user.name=t -c user.email=t@t commit-tree "$(git write-tree)" -m moved)"
EOS
DM=$(ref data)
MARK='{"side":"saved meanwhile"}'
echo 'const f="data/festivals.json",fs=require("fs"),j=JSON.parse(fs.readFileSync(f));j.pipelineTest=+process.argv[2]||1;fs.writeFileSync(f,JSON.stringify(j))' > "$W/chg.cjs"
rc=$(run M1 FEST_CMD="bash -c 'bash $W/move.sh $W/remote.git $W data/dop-profiles-state.json; node $W/chg.cjs'")
MV=$(git -C "$W/remote.git" show data:data/dop-profiles-state.json 2>/dev/null)
[ "$rc" = 0 ] && [ "$(stage_of 'save data branch')" = ok ] && [ "$MV" = "$MARK" ] && git -C "$W/remote.git" show data:data/festivals.json | grep -q pipelineTest && ok "a side workflow saved during the run: its file is kept and the run's data saved" || bad "side save during a run (exit $rc, save $(stage_of 'save data branch'), file $MV)"
DM2=$(ref data)
rc=$(run M2 FEST_CMD="bash -c 'bash $W/move.sh $W/remote.git $W data/releases.json; node $W/chg.cjs 2'")
[ "$rc" != 0 ] && [ "$(stage_of 'save data branch')" = failed ] && [ "$(git -C "$W/remote.git" show data:data/releases.json)" = "$MARK" ] && ok "another gather run saved during the run: not overwritten" || bad "concurrent gather save (exit $rc, save $(stage_of 'save data branch'))"
git -C "$W/remote.git" update-ref refs/heads/data "$DM"

# N. main moved on to newer code after this run checked out: the run saves its data but does not publish its older
# code over the site (the deploy of the new commit, or the next run, publishes)
git clone -q -b main "$W/remote.git" "$W/newer" && echo "<!-- newer -->" >> "$W/newer/index.html" && git -C "$W/newer" -c user.name=t -c user.email=t@t commit -qam newer && git -C "$W/newer" push -q origin main
P0=$(ref gh-pages)
NEWDATA="node -e 'const fs=require(\"fs\"),f=\"data/feed/runs.json\";let r=[];try{r=JSON.parse(fs.readFileSync(f,\"utf8\"))}catch{}r.unshift({at:new Date().toISOString().replace(/\\.\\d+Z\$/,\"Z\"),req:1,fail:0,added:0,n:Math.random()});fs.writeFileSync(f,JSON.stringify(r));fs.writeFileSync(\"data/film/latest.json\",JSON.stringify(JSON.parse(fs.readFileSync(\"data/film/latest.json\",\"utf8\")).concat([])))' && $G_OK"
rc=$(run N GATHER_CMD="$NEWDATA")
[ "$rc" = 0 ] && [ "$(stage_of publish)" = skipped ] && grep -q "newer code" "$W/summary.md" && [ "$(ref gh-pages)" = "$P0" ] && ok "a run older than main does not publish its code over the site" || bad "older run published (exit $rc, publish $(stage_of publish))"

echo "Pipeline test: $([ $fails = 0 ] && echo "all passed" || echo "$fails failures")"
exit $((fails > 0))
