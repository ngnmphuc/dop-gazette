#!/bin/bash
# Puts data/books.json (and data/books-state.json, the Google Books author cursor) into the newest commit of the orphan "data" branch (update-books.yml). Every other file of
# the branch is kept as it is; the branch stays one commit (like gather-run.sh saves it). Pushed with a lease on the
# commit it read; if a gather run saved meanwhile, the newer branch is read again and the file added on top (5 tries).
# Nothing is pushed when the file is unchanged. Test hook: SAVE_REMOTE (a local bare repository).
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE="${SAVE_REMOTE:-origin}"
FILE=data/books.json
[ -f "$FILE" ] || { echo "::error::$FILE missing"; exit 1; }
git config user.name >/dev/null || git config user.name "github-actions[bot]"
git config user.email >/dev/null || git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
BLOB=$(git hash-object -w "$FILE")
STATE=data/books-state.json; SBLOB=""; [ -f "$STATE" ] && SBLOB=$(git hash-object -w "$STATE")
TMPI="${RUNNER_TEMP:-/tmp}/books-index"
for i in 1 2 3 4 5; do
  git fetch -q "$REMOTE" data
  OLD=$(git rev-parse FETCH_HEAD)
  rm -f "$TMPI"
  GIT_INDEX_FILE="$TMPI" git read-tree "$OLD"
  GIT_INDEX_FILE="$TMPI" git update-index --add --cacheinfo "100644,$BLOB,$FILE"
  [ -n "$SBLOB" ] && GIT_INDEX_FILE="$TMPI" git update-index --add --cacheinfo "100644,$SBLOB,$STATE"
  TREE=$(GIT_INDEX_FILE="$TMPI" git write-tree)
  if [ "$TREE" = "$(git rev-parse "$OLD^{tree}")" ]; then echo "data/books.json unchanged on the data branch"; exit 0; fi
  NEW=$(git commit-tree "$TREE" -m "$(git log -1 --format=%s "$OLD" | sed 's/ (books [^)]*)$//') (books $(date -u +'%Y-%m-%d %H:%M'))")
  if git push -q --force-with-lease="refs/heads/data:$OLD" "$REMOTE" "$NEW:refs/heads/data"; then echo "data branch ${OLD:0:7} → ${NEW:0:7} (data/books.json)"; exit 0; fi
  echo "::warning::the data branch moved (a gather run saved): trying again on the newer commit ($i of 5)"; sleep $((i * 15))
done
echo "::error::could not save data/books.json to the data branch after 5 tries"; exit 1
