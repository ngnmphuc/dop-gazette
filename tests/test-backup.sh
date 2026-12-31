#!/bin/bash
# Backup and restore test (CI deploy job; locally after bash scripts/pull-data.sh):
#   bash tests/test-backup.sh
# Builds a backup with scripts/backup-data.sh from a throwaway repository holding a copy of the local data, then
# restores it with scripts/restore-data.mjs into temporary directories only (production data is never touched):
#   full restore into an empty checkout → same archive days, indexes rebuild, data tests pass;
#   month restore puts back a lost day file and lost stories, keeps stories already there as they are;
#   story restore puts back one story; --config gives back the watchlist and config; --dry-run writes nothing;
#   a data branch without archive days is refused by the backup check.
set -uo pipefail
cd "$(dirname "$0")/.."
REPO=$(pwd)
[ -d data/feed/days ] || { echo "Backup test: no local data (bash scripts/pull-data.sh first)"; exit 1; }
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
fails=0
ok() { echo "  ok   $1"; }
bad() { echo "  FAIL $1"; fails=$((fails + 1)); }
days_of() { ls "$1/data/feed/days" | LC_ALL=C sort | tr '\n' ' '; }
ids_of() { node -e 'const fs=require("fs"),d=process.argv[1]+"/data/feed/days";const s=[];for(const f of fs.readdirSync(d)){const j=JSON.parse(fs.readFileSync(d+"/"+f,"utf8"));for(const x of (Array.isArray(j)?j:j.items||[]))s.push(x.id)}console.log(s.sort().join("\n"))' "$1"; }

# A throwaway repository: branch "data" = the local data paths, branch "main" = config + hand-edited files
git init -q -b main "$W/repo"
mkdir -p "$W/repo/data"
cp -r config "$W/repo/"; cp data/watchlist.json data/sources.json data/event-times.json "$W/repo/data/" 2>/dev/null
git -C "$W/repo" add -A && git -C "$W/repo" -c user.name=t -c user.email=t@t commit -qm main
git -C "$W/repo" checkout -q --orphan data && git -C "$W/repo" rm -rqf . && rm -rf "$W/repo/config" "$W/repo/data"
mkdir -p "$W/repo/data"
for p in data/feed data/film data/festivals.json data/festivals-cache.json data/live.json; do [ -e "$p" ] && cp -r "$p" "$W/repo/$p"; done
rm -f "$W/repo/data/feed/index-cache.json"
git -C "$W/repo" add -A && git -C "$W/repo" -c user.name=t -c user.email=t@t commit -qm data
git -C "$W/repo" checkout -q main

# 1. Backup archive
OUT="$W/backup.tar.gz"
if line=$(cd "$W/repo" && bash "$REPO/scripts/backup-data.sh" data main "$OUT"); then
  n=$(ls data/feed/days/*.json | wc -l)
  [[ "$line" == days=$n\ * ]] && ok "backup archive built and checked ($line)" || bad "backup reports $line, local data has $n days"
else bad "backup-data.sh failed on a good data branch"; fi

# 2. Full restore into an empty checkout
E="$W/empty"; mkdir -p "$E/config" "$E/data"
node scripts/restore-data.mjs "$OUT" --to "$E" --full >/dev/null || bad "full restore exited with an error"
[ "$(days_of "$E")" = "$(days_of "$REPO")" ] && ok "full restore: every archive day is back" || bad "full restore: days differ"
[ "$(ids_of "$E")" = "$(ids_of "$REPO")" ] && ok "full restore: every story is back ($(ids_of "$E" | wc -l))" || bad "full restore: stories differ"
node scripts/restore-data.mjs "$OUT" --to "$E" --config >/dev/null && cmp -s "$E/restored-main/data/watchlist.json" data/watchlist.json && ok "--config gives back the watchlist" || bad "--config: watchlist differs or missing"
cp -r "$E/restored-main/config/." "$E/config/"; cp "$E/restored-main/data/"*.json "$E/data/"
INDEX_ROOT="$E" node scripts/build-indexes.mjs --full >/dev/null 2>&1 && node scripts/test-data.mjs "$E" >/dev/null 2>&1 && ok "restored copy: indexes rebuild and data tests pass" || bad "restored copy: indexes or data tests fail"

# 2b. The film press archive comes back too (when the data has one)
if [ -d data/film/days ]; then
  [ "$(ls "$E/data/film/days" 2>/dev/null | LC_ALL=C sort | tr '\n' ' ')" = "$(ls data/film/days | LC_ALL=C sort | tr '\n' ' ')" ] && ok "full restore: film press archive days are back" || bad "full restore: film press days differ"
fi

# 3. Month restore: a lost day file and lost stories come back; a story already there is kept as it is
C="$W/copy"; mkdir -p "$C"; cp -r "$REPO/data" "$C/"
# Latest month with at least two archive days (the first days of a new month or year have only one)
month=$(ls data/feed/days | cut -c1-7 | sort | uniq -c | awk '$1>=2{m=$2} END{print m}')
# Pick two distinct days; the "kept" day must contain at least two stories so keep and gone are different records.
selection=$(node - "$C/data/feed/days" "$month" <<'NODE'
const fs = require("fs"), dir = process.argv[2], month = process.argv[3];
const files = fs.readdirSync(dir).filter((f) => f.startsWith(month + "-") && f.endsWith(".json")).sort();
const other = files.find((f) => {
  const j = JSON.parse(fs.readFileSync(dir + "/" + f, "utf8"));
  return (Array.isArray(j) ? j : j.items || []).length >= 2;
});
const lost = files.find((f) => f !== other);
if (!lost || !other) process.exit(2);
console.log(lost, other);
NODE
) || { bad "month restore test needs two archive days and a day with at least two stories"; exit 1; }
read -r lost other <<< "$selection"
rm "$C/data/feed/days/$lost"
read -r keep_id gone_id < <(node -e 'const fs=require("fs"),f=process.argv[1];const j=JSON.parse(fs.readFileSync(f,"utf8"));const a=Array.isArray(j)?j:j.items;const keep=a[0],gone=a[a.length-1];if(!keep||!gone||keep.id===gone.id)process.exit(2);keep.t="EDITED HERE";const out=a.filter(x=>x!==gone);fs.writeFileSync(f,JSON.stringify(Array.isArray(j)?out:Object.assign(j,{items:out})));console.log(keep.id,gone.id)' "$C/data/feed/days/$other")
node scripts/restore-data.mjs "$OUT" --to "$C" --dry-run --month "$month" >/dev/null
[ ! -e "$C/data/feed/days/$lost" ] && ok "--dry-run writes nothing" || bad "--dry-run wrote a file"
node scripts/restore-data.mjs "$OUT" --to "$C" --month "$month" >/dev/null || bad "month restore exited with an error"
[ -e "$C/data/feed/days/$lost" ] && ok "month restore: lost day $lost is back" || bad "month restore: $lost still missing"
grep -q "\"$gone_id\"" "$C/data/feed/days/$other" && ok "month restore: lost story $gone_id is back" || bad "month restore: $gone_id still missing"
grep -q "EDITED HERE" "$C/data/feed/days/$other" && ok "month restore: a story already there is kept unchanged" || bad "month restore overwrote a story that was there"

# 4. Story restore
node -e 'const fs=require("fs"),f=process.argv[1],id=process.argv[2];const j=JSON.parse(fs.readFileSync(f,"utf8"));const a=(Array.isArray(j)?j:j.items).filter(x=>x.id!==id);fs.writeFileSync(f,JSON.stringify(Array.isArray(j)?a:Object.assign(j,{items:a})))' "$C/data/feed/days/$other" "$keep_id"
node scripts/restore-data.mjs "$OUT" --to "$C" --story "$keep_id" >/dev/null && grep -q "\"$keep_id\"" "$C/data/feed/days/$other" && ok "story restore: $keep_id is back in $other" || bad "story restore failed"
node scripts/restore-data.mjs "$OUT" --to "$C" --story fzzzzzzzzzz >/dev/null 2>&1 && bad "an unknown story id is reported as restored" || ok "an unknown story id is refused"

# 5. The backup check refuses a data branch without archive days
git -C "$W/repo" checkout -q data && git -C "$W/repo" rm -rq data/feed/days && git -C "$W/repo" -c user.name=t -c user.email=t@t commit -qm nodays && git -C "$W/repo" checkout -q main
(cd "$W/repo" && bash "$REPO/scripts/backup-data.sh" data main "$W/bad.tar.gz" >/dev/null 2>&1) && bad "backup of a data branch without days passed the check" || ok "backup check refuses a data branch without archive days"

[ $fails -eq 0 ] && echo "Backup test: all passed" || { echo "Backup test: $fails failures"; exit 1; }
