# Shared by gather-run.sh and publish.sh: the data files the site serves, and their fingerprint.
# gh-pages carries the fingerprint as site-data.txt, so a gather run can tell whether the live site already serves
# the current data (and republish when an earlier publish failed).
SITE_PATHS=(data/feed/index.json data/feed/days data/feed/latest.json data/feed/search data/feed/id-map data/feed/dop-stats.json data/film data/festivals.json)
site_hash() { find "${SITE_PATHS[@]}" -type f -name '*.json' 2>/dev/null | LC_ALL=C sort | xargs -r sha1sum | sha1sum | cut -c1-40; }
