#!/usr/bin/env bash
# The numbers of this release run (docs/release.md §2-3), as `key=value` lines for $GITHUB_OUTPUT:
#   build         main's commit count (+ BUILD_OFFSET): one counter for every platform and OTA package
#   channel       release (release-please just tagged one) or beta (any other push to main)
#   version       the release's version; for beta, the version the open release PR proposes (else
#                 the next patch) with "-beta.<build>" (macOS, Android: semver prerelease)
#   store_version the same without a prerelease part (iOS takes digits only)
#   tag           the GitHub Release the files go to: the release's tag, or "beta"
#   phone_full    the phone needs a new app build (else an OTA package carries the release)
#   desktop_full  the same for the desktop
#   skip          nothing to build (a beta push that changed only docs)
# Inputs (env): RELEASED ("true" when release-please tagged), TAG, VERSION, BUILD_OFFSET.
set -euo pipefail

build=$(($(git rev-list --count HEAD) + ${BUILD_OFFSET:-0}))
out() { echo "$1=$2"; }

# Whether an app needs a new build between two commits: its native code, or a field of its
# nsh.json that the installed app reads (anything but version, build and the TSX's own theme and
# Tailwind tokens), or its icon. NSH's OTA carries only the TSX (nsh.dev/docs/ota-updates).
needs_build() { # <from> <to> <app dir> <native paths...>
  local from=$1 to=$2 dir=$3
  shift 3
  git diff --quiet "$from" "$to" -- "$@" "$dir/assets/appicon.png" mise.toml || return 0
  local strip='del(.version, .build, .theme, .tailwind)'
  [ "$(git show "$from:$dir/nsh.json" | jq -S "$strip")" != "$(git show "$to:$dir/nsh.json" | jq -S "$strip")" ]
}

if [ "${RELEASED:-}" = "true" ]; then
  out channel release
  out version "$VERSION"
  out store_version "$VERSION"
  out tag "$TAG"
  prev=$(git describe --tags --abbrev=0 --match 'v*' "$TAG^" 2>/dev/null || true)
  # The first release, and any app without "updater" (no OTA for builds made before it), is a full build.
  full() { [ -z "$prev" ] || ! jq -e .updater "$1/nsh.json" >/dev/null || needs_build "$prev" "$TAG" "$@"; }
  if full app app/ext; then out phone_full true; else out phone_full false; fi
  if full desktop desktop/ext bridge Cargo.lock; then out desktop_full true; else out desktop_full false; fi
  out skip false
else
  # The open release PR's branch (release-please names it by the target branch and the component).
  if git fetch -q origin release-please--branches--main--components--oarlo 2>/dev/null; then
    next=$(git show FETCH_HEAD:.release-please-manifest.json | jq -r '."."')
  else
    IFS=. read -r major minor patch < <(jq -r '."."' .release-please-manifest.json)
    next="$major.$minor.$((patch + 1))"
  fi
  out channel beta
  out version "$next-beta.$build"
  out store_version "$next"
  out tag beta
  out phone_full true
  out desktop_full true
  if git rev-parse -q --verify HEAD^ >/dev/null && git diff --quiet HEAD^ HEAD -- . ':!docs' ':!*.md'; then
    out skip true
  else
    out skip false
  fi
fi
out build "$build"
