#!/bin/bash
# Copies the newest gathered data (orphan "data" branch) into this checkout, for running or testing the scripts
# locally: data/feed, data/film, data/festivals.json, data/festivals-cache.json. These paths are ignored on main.
set -euo pipefail
cd "$(dirname "$0")/.."
git fetch -q origin data
rm -rf data/feed data/film data/festivals.json data/festivals-cache.json data/releases.json data/releases-cache.json data/books.json data/books-state.json data/dop-profiles.json data/home-video.json data/dop-profiles-state.json data/dop-words.json data/camera-lens.json data/film-metadata.json data/tv.json data/trailers.json data/techniques-auto.json
git archive FETCH_HEAD | tar -x
echo "Data from $(git log -1 --format='%h %cd' FETCH_HEAD)."
