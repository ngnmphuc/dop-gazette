#!/bin/bash
# Puts files written by a weekly workflow into the newest commit of the orphan "data" branch: the first file is
# required, the others are added when present. Every other file of the branch is kept as it is; the branch stays one
# commit (like gather-run.sh saves it). Pushed with a lease on the commit it read; if a gather run saved meanwhile,
# the newer branch is read again and the files added on top (5 tries). Nothing is pushed when nothing changed.
# Usage: save-data-files.sh <tag> <file> [file…]   (tag names the update in the commit subject: "(<tag> <time>)")
# Test hook: SAVE_REMOTE (a local bare repository).
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE="${SAVE_REMOTE:-origin}"
TAG="$1"; shift
FILE="$1"
[ -f "$FILE" ] || { echo "::error::$FILE missing"; exit 1; }
git config user.name >/dev/null || git config user.name "github-actions[bot]"
git config user.email >/dev/null || git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
declare -a ADD=()
for f in "$@"; do
  # Older Home Video artifacts can contain an index built without the camera/lens archive.
  if [ "$TAG" = home-video ] && [ "$f" = data/film-metadata.json ]; then continue; fi
  if [ "$f" = data/media-transcripts ] && [ -d "$f" ]; then
    for file in "$f"/*.json; do
      [ -f "$file" ] && [ ! -L "$file" ] || continue
      [[ "$file" =~ ^data/media-transcripts/[a-zA-Z0-9_-]+\.json$ ]] || exit 1
      oid=$(git hash-object -w "$file")
      ADD+=("$oid,$file")
    done
  elif [ -f "$f" ]; then
    oid=$(git hash-object -w "$f")
    ADD+=("$oid,$f")
  elif [ -d "$f" ]; then
    echo "::error::Unsupported directory $f"; exit 1
  fi
done
TMPI="${RUNNER_TEMP:-/tmp}/$TAG-index"
for i in 1 2 3 4 5; do
  git fetch -q "$REMOTE" data
  OLD=$(git rev-parse FETCH_HEAD)
  rm -f "$TMPI"
  GIT_INDEX_FILE="$TMPI" git read-tree "$OLD"
  for a in "${ADD[@]}"; do GIT_INDEX_FILE="$TMPI" git update-index --add --cacheinfo "100644,$a"; done
  TREE=$(GIT_INDEX_FILE="$TMPI" git write-tree)
  if [ "$TREE" = "$(git rev-parse "$OLD^{tree}")" ]; then echo "$FILE unchanged on the data branch"; exit 0; fi
  NEW=$(git commit-tree "$TREE" -m "$(git log -1 --format=%s "$OLD" | sed -E 's/ \((books|dop-profiles|dop-words|home-video|tv) [^)]*\)$//; s/ \((books|dop-profiles|dop-words|home-video|tv) [^)]*\)$//; s/ \((books|dop-profiles|dop-words|home-video|tv) [^)]*\)$//') ($TAG $(date -u +'%Y-%m-%d %H:%M'))")
  if git push -q --force-with-lease="refs/heads/data:$OLD" "$REMOTE" "$NEW:refs/heads/data"; then echo "data branch ${OLD:0:7} → ${NEW:0:7} ($*)"; exit 0; fi
  echo "::warning::the data branch moved (a gather run saved): trying again on the newer commit ($i of 5)"; sleep $((i * 15))
done
echo "::error::could not save $FILE to the data branch after 5 tries"; exit 1
