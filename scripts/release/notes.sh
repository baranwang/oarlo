#!/usr/bin/env bash
# This release's notes, for update manifests: release-please's notes, or the beta's commit.
# Usage: notes.sh > notes.md   env: TAG, GH_TOKEN
set -euo pipefail
if [ "$TAG" = beta ]; then git log -1 --format='%s'; else gh release view "$TAG" --json body -q .body; fi
