#!/bin/bash
# Publishes the site (page, data, icons, reader script) to the gh-pages branch that GitHub Pages serves.
# GitHub Actions only: needs TOKEN (the workflow's GITHUB_TOKEN) and GITHUB_REPOSITORY.
set -e
cd "$(dirname "$0")/.."
[ -f index.html ] || { echo "No index.html yet, skipping."; exit 0; }
SITE="${RUNNER_TEMP:-/tmp}/gazette-site"
rm -rf "$SITE" && mkdir -p "$SITE"
cp -r index.html manifest.webmanifest sw.js icons data vendor "$SITE/"
touch "$SITE/.nojekyll"
git log -1 --format=%cI > "$SITE/version.txt"
cd "$SITE"
git init -q -b gh-pages
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -q -m "Site $(date -u +'%Y-%m-%d %H:%M') UTC"
git push -q -f "https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git" gh-pages
echo "Published $(date -u +'%H:%M') UTC"
