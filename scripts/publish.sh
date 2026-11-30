#!/bin/bash
# Publishes the site (page, data, icons, reader script) to the gh-pages branch that GitHub Pages serves.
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
cp -r index.html manifest.webmanifest sw.js icons data vendor robots.txt sitemap.xml "$SITE/"
touch "$SITE/.nojekyll"
# BUILD_ONLY=1: stop here (CI tests the built site before publishing it)
if [ -n "${BUILD_ONLY:-}" ]; then echo "Built $SITE"; exit 0; fi
git log -1 --format=%cI > "$SITE/version.txt"
cd "$SITE"
git init -q -b gh-pages
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -q -m "Site $(date -u +'%Y-%m-%d %H:%M') UTC"
git push -q -f "https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git" gh-pages
echo "Published $(date -u +'%H:%M') UTC"
