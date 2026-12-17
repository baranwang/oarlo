#!/usr/bin/env bash
# Uploads files to the GitHub Release TAG, in the order given (packages before their manifests, so
# no app finds a manifest whose files are not there yet). "beta" is one prerelease, made on first
# use and given this build's notes each time; apps only take it through the beta channel.
# Usage: upload.sh <file>...   env: TAG, VERSION, GH_TOKEN
set -euo pipefail
if [ "$TAG" = beta ]; then
  notes="$VERSION · $(git log -1 --format='%h %s')"
  gh release view beta >/dev/null 2>&1 || gh release create beta --prerelease --title Beta --notes "$notes" --target "$GITHUB_SHA"
  gh release edit beta --notes "$notes"
fi
for f in "$@"; do gh release upload "$TAG" "$f" --clobber; done
