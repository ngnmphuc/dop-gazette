#!/bin/bash
# Builds a data backup archive and checks it (backup.yml; tests/test-backup.sh):
#   bash scripts/backup-data.sh <data ref> <main ref> <out.tar.gz>
# The archive holds the whole data branch (archive days, film press, festivals, indexes, source state) plus, under
# main/, the hand-maintained files of main at that moment (data/watchlist.json, data/sources.json,
# data/event-times.json, config/), so one file restores everything that is not code.
# Checks: the archive lists data/feed/days/*.json, data/feed/state.json and main/data/watchlist.json; it prints
# "days=<n> stories=<n> size=<h>" for the release notes. Exit 1 when a check fails.
# (The listing is written to a file before it is searched: "tar -t | grep -q" stops reading early, tar then fails
# on a closed pipe and, under pipefail, the whole check failed even on a good archive.)
set -euo pipefail
DATA_REF="$1"; MAIN_REF="$2"; OUT="$3"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
git archive --format=tar "$DATA_REF" > "$W/data.tar"
mkdir -p "$W/main"
git archive --format=tar "$MAIN_REF" config data/watchlist.json data/sources.json data/event-times.json data/award-season.json 2>/dev/null | tar -x -C "$W/main" \
  || git archive --format=tar "$MAIN_REF" config data/watchlist.json | tar -x -C "$W/main"
tar -rf "$W/data.tar" -C "$W" main
gzip -9 -c "$W/data.tar" > "$OUT"
tar -tzf "$OUT" > "$W/list.txt"
for need in 'data/feed/state.json' 'main/data/watchlist.json' 'main/config/gather.json'; do
  grep -qx "$need" "$W/list.txt" || { echo "backup check: $need missing from $OUT" >&2; exit 1; }
done
days=$(grep -c '^data/feed/days/.*\.json$' "$W/list.txt" || true)
[ "${days:-0}" -gt 0 ] || { echo "backup check: no data/feed/days/*.json in $OUT" >&2; exit 1; }
mkdir -p "$W/x" && tar -xzf "$OUT" -C "$W/x" --wildcards 'data/feed/days/*.json'
stories=$(node -e 'const fs=require("fs"),d=process.argv[1];let n=0;for(const f of fs.readdirSync(d)){const j=JSON.parse(fs.readFileSync(d+"/"+f,"utf8"));n+=(Array.isArray(j)?j:j.items||[]).length}console.log(n)' "$W/x/data/feed/days")
echo "days=$days stories=$stories size=$(du -h "$OUT" | cut -f1)"
