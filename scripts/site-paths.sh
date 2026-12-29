# Shared by gather-run.sh and publish.sh: the data files the site serves, the code that builds the page, and their
# fingerprint. gh-pages carries the fingerprint as site-data.txt ("<data hash> code:<code hash>"), so a gather run can
# tell whether the live site already serves the current data AND the current code, and republish when an earlier
# publish failed or a deploy from main never ran (a pending push run can be replaced in the "gazette" queue by a
# newer gather run: the code then reaches the site with that run instead of waiting for the next data change).
SITE_PATHS=(data/feed/index.json data/feed/days data/feed/latest.json data/feed/search data/feed/id-map data/feed/dop-stats.json data/feed/offfront.json data/feed/topics.json data/film data/festivals.json data/film-metadata.json data/live.json data/releases.json data/books.json data/dop-profiles.json data/dop-words.json data/home-video.json data/tv.json data/media-summaries.json data/media-transcripts data/reader-cache.json data/craft-links.json data/craft-stats.json data/dop-craft-stats.json data/lighting-library.json data/craft-images.json data/craft-profiles.json data/lighting-discovered.json)
CODE_PATHS=(index.html sw.js manifest.webmanifest robots.txt sitemap.xml css js vendor icons data/watchlist.json data/event-times.json data/techniques.json data/award-season.json config/festivals.json config/craft-catalog.json config/craft-image-overrides.json scripts/publish.sh scripts/build-rss.mjs scripts/lib/dup-title.mjs scripts/build-static.mjs scripts/build-meta.mjs scripts/lib/alerts.mjs scripts/lib/craft-catalog.mjs scripts/build-craft-index.mjs scripts/site-paths.sh)
# (paths that do not exist yet, like data/live.json before the first ceremony window, are skipped)
site_hash() { local p have=(); for p in "${SITE_PATHS[@]}"; do [ -e "$p" ] && have+=("$p"); done; find "${have[@]}" -type f -name '*.json' | LC_ALL=C sort | xargs -r sha1sum | sha1sum | cut -c1-40; }
code_hash() { local p have=(); for p in "${CODE_PATHS[@]}"; do [ -e "$p" ] && have+=("$p"); done; find "${have[@]}" -type f | LC_ALL=C sort | xargs -r sha1sum | sha1sum | cut -c1-12; }
site_fp() { echo "$(site_hash) code:$(code_hash)"; }
