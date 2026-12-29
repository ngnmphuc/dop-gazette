#!/bin/bash
# Publishes the site (page, css/, js/ modules, data, icons, reader script) to the gh-pages branch that GitHub Pages serves.
# GitHub Actions only: needs TOKEN (the workflow's GITHUB_TOKEN) and GITHUB_REPOSITORY.
set -e
cd "$(dirname "$0")/.."
[ -f index.html ] || { echo "No index.html yet, skipping."; exit 0; }
# Gathered data lives on the orphan "data" branch; a deploy from main (no gather) fetches it first
if [ ! -f data/feed/index.json ]; then
  git fetch -q origin data && git archive FETCH_HEAD | tar -x
fi
SITE="${RUNNER_TEMP:-/tmp}/gazette-site"
rm -rf "$SITE" && mkdir -p "$SITE"
cp -r index.html manifest.webmanifest sw.js icons css js data vendor robots.txt sitemap.xml "$SITE/"
touch "$SITE/.nojekyll"
# Build cache of the indexes and gatherer bookkeeping are not served
rm -f "$SITE/data/feed/index-cache.json" "$SITE/data/books-state.json" "$SITE/data/dop-profiles-state.json"
rm -f "$SITE/data/ai-cache-craft-extract.json" "$SITE/data/ai-cache-craft-profiles.json" "$SITE/data/ai-cache-craft-images.json" "$SITE/data/craft-extracted.json"
# Craft Specs deterministic index & standalone lighting library (0 Gemini calls)
node scripts/build-craft-index.mjs "$SITE"
# RSS feeds (feed.xml and the topic feeds rss-*.xml next to the page)
node scripts/build-rss.mjs "$SITE"
# Share pages (s/<id>, dop/<slug>, film/<slug>), sitemap.xml, and the newest stories as plain links in index.html
node scripts/build-static.mjs "$SITE"
# Pipeline metadata: freshness and counts for the header (no placeholder numbers)
node scripts/build-meta.mjs "$SITE"
# Live award results: an empty file until the first ceremony window (the page always asks for it)
[ -f "$SITE/data/releases.json" ] || echo '{"v":1,"updatedAt":null,"vod":[],"disc":[]}' > "$SITE/data/releases.json"
rm -f "$SITE/data/releases-cache.json" "$SITE/data/trailers.json"  # trailers are already on the films (film-metadata.json)
[ -f "$SITE/data/home-video.json" ] || echo '{"v":1,"updatedAt":null,"alerts":[],"films":[]}' > "$SITE/data/home-video.json"
[ -f "$SITE/data/tv.json" ] || echo '{"v":1,"updatedAt":null,"series":[]}' > "$SITE/data/tv.json"
[ -f "$SITE/data/books.json" ] || echo '{"meta":{"generatedAt":null,"totalBooks":0,"upcomingCount":0,"newReleasesCount":0,"canonCount":0,"sources":[]},"books":[]}' > "$SITE/data/books.json"
# DoP profiles (Watchlist panel): an empty file until the first weekly run (the panel then says "pending")
[ -f "$SITE/data/dop-profiles.json" ] || echo '{"v":1,"meta":{"generatedAt":null,"totalProfiles":0,"completedCount":0},"profiles":{}}' > "$SITE/data/dop-profiles.json"
[ -f "$SITE/data/dop-words.json" ] || echo '{"v":1,"meta":{},"people":{}}' > "$SITE/data/dop-words.json"
[ -f "$SITE/data/live.json" ] || echo '{"v":1,"updatedAt":null,"live":false,"events":[]}' > "$SITE/data/live.json"
# Film press archive index: an empty one until the first gather run writes data/film/days (the page always asks for it)
[ -f "$SITE/data/film/index.json" ] || { mkdir -p "$SITE/data/film"; echo '{"v":1,"updatedAt":null,"keepDays":365,"total":0,"days":[]}' > "$SITE/data/film/index.json"; }
# Wave 2 Gemini data files: empty stubs until the first scheduled Gemini runs populate them (prevents 404s in browser)
[ -f "$SITE/data/media-summaries.json" ] || echo '{"v":1,"updatedAt":null,"items":{}}' > "$SITE/data/media-summaries.json"
[ -f "$SITE/data/reader-cache.json" ] || echo '{"v":1,"updatedAt":null,"items":{}}' > "$SITE/data/reader-cache.json"
[ -f "$SITE/data/feed/search/keywords.json" ] || { mkdir -p "$SITE/data/feed/search"; echo '{"v":1,"updatedAt":null,"articles":{},"techniques":{}}' > "$SITE/data/feed/search/keywords.json"; }
[ -f "$SITE/data/craft-profiles.json" ] || echo '{"version":1,"updatedAt":null,"items":{}}' > "$SITE/data/craft-profiles.json"
[ -f "$SITE/data/craft-images.json" ] || echo '{"version":1,"updatedAt":null,"items":{}}' > "$SITE/data/craft-images.json"
# Fingerprint of the data published (see scripts/site-paths.sh)
source scripts/site-paths.sh
site_fp > "$SITE/site-data.txt"
# Build record (Pipeline health shows it: which code and data the live site serves, and since when)
node -e 'const [fp,commit]=process.argv.slice(1);const [data,code]=fp.split(" ");let gather=null;try{gather=require(process.cwd()+"/data/feed/index.json").updatedAt||null}catch{}console.log(JSON.stringify({at:new Date().toISOString().replace(/\.\d+Z$/,"Z"),commit,code:String(code||"").replace(/^code:/,""),data:data.slice(0,12),gather}))' "$(cat "$SITE/site-data.txt")" "$(git rev-parse --short HEAD 2>/dev/null || echo unknown)" > "$SITE/build.json"
# Version stamp (no bundler): every module and stylesheet URL gets ?v=<commit>, so a browser never mixes a new
# page with modules it cached from the previous deploy (a missing export would stop the whole page).
V=$(git rev-parse --short HEAD 2>/dev/null || date +%s)
sed -i -E "s#(href=\"css/app\.css)\"#\1?v=$V\"#; s#(src=\"js/main\.js)\"#\1?v=$V\"#" "$SITE/index.html"
sed -i -E "s#(from \"\./[a-z]+\.js)\"#\1?v=$V\"#g; s#(import\(\"\./[a-z]+\.js)\"#\1?v=$V\"#g" "$SITE"/js/*.js
grep -q "js/main.js?v=$V" "$SITE/index.html" || { echo "Version stamp failed on index.html"; exit 1; }
# BUILD_ONLY=1: stop here (CI tests the built site before publishing it)
if [ -n "${BUILD_ONLY:-}" ]; then echo "Built $SITE"; exit 0; fi
git log -1 --format=%cI > "$SITE/version.txt"
cd "$SITE"
git init -q -b gh-pages
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -q -m "Site $(date -u +'%Y-%m-%d %H:%M') UTC"
git push -q -f "${PUBLISH_REMOTE:-https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git}" gh-pages
echo "Published $(date -u +'%H:%M') UTC"
