# Shared by gather-run.sh and publish.sh: the data files the site serves, and their fingerprint.
# gh-pages carries the fingerprint as site-data.txt, so a gather run can tell whether the live site already serves
# the current data (and republish when an earlier publish failed).
SITE_PATHS=(data/feed/index.json data/feed/days data/feed/latest.json data/feed/search data/feed/id-map data/feed/dop-stats.json data/feed/offfront.json data/feed/topics.json data/film data/festivals.json data/live.json)
# (paths that do not exist yet, like data/live.json before the first ceremony window, are skipped)
site_hash() { local p have=(); for p in "${SITE_PATHS[@]}"; do [ -e "$p" ] && have+=("$p"); done; find "${have[@]}" -type f -name '*.json' | LC_ALL=C sort | xargs -r sha1sum | sha1sum | cut -c1-40; }
