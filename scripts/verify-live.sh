#!/bin/bash
# After a push to gh-pages: waits until GitHub Pages really serves that build, and says so. A push is not a
# publication: Pages builds later, and can fail or lag. Exit 0 = the live site has the expected fingerprint
# (site-data.txt), 1 = it still serves something else.
# Usage: bash scripts/verify-live.sh <expected site-data.txt line>   (LIVE_URL, LIVE_TRIES, LIVE_WAIT for tests)
set -uo pipefail
WANT="${1:?expected fingerprint}"
URL="${LIVE_URL:-https://${GITHUB_REPOSITORY_OWNER:-ngnmphuc}.github.io/${GITHUB_REPOSITORY#*/}/}"
GOT=""
for i in $(seq 1 "${LIVE_TRIES:-15}"); do
  GOT=$(curl -sf -m 15 "${URL%/}/site-data.txt?t=$(date +%s)" || true)
  if [ "$GOT" = "$WANT" ]; then echo "live after check $i"; exit 0; fi
  [ "$i" -lt "${LIVE_TRIES:-15}" ] && sleep "${LIVE_WAIT:-20}"
done
echo "still serves ${GOT:-no answer} (want $WANT)"
exit 1
