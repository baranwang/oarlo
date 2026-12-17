#!/usr/bin/env bash
# Gives a packaged Oarlo.app the Icon Composer icon (docs/design/icon/Oarlo.icon): compiled by
# actool into Assets.car (macOS 26 draws its Liquid Glass, light, dark, tinted and clear) and
# Oarlo.icns (earlier macOS), named in Info.plist, then signs the app again. nsh 0.9 only turns
# one PNG into AppIcon.icns, so this runs after `nsh package`, before notarizing.
# shortcut: a step after nsh package; drop it once nsh takes an .icon as "icon".
# Usage: scripts/macos-icon.sh <Oarlo.app> [signing identity]   (no identity: signed ad hoc)
set -euo pipefail
app=$1
identity=${2:--}
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
xcrun actool "$here/docs/design/icon/Oarlo.icon" --compile "$app/Contents/Resources" \
  --platform macosx --minimum-deployment-target 14.0 --app-icon Oarlo \
  --output-partial-info-plist "$tmp/icon.plist" --errors --warnings >/dev/null
plutil -replace CFBundleIconFile -string Oarlo "$app/Contents/Info.plist"
plutil -replace CFBundleIconName -string Oarlo "$app/Contents/Info.plist"
rm -f "$app/Contents/Resources/AppIcon.icns"
rm -r "$tmp"
# Only the outer bundle's seal changes: keep what nsh signed it with.
codesign --force --sign "$identity" --preserve-metadata=entitlements,requirements,flags,runtime \
  $([ "$identity" = - ] || echo --timestamp) "$app"
codesign --verify --strict "$app"
