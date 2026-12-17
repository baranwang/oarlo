#!/usr/bin/env bash
# Gives a packaged Oarlo app the Icon Composer icon (docs/design/icon/Oarlo.icon), compiled by actool
# into Assets.car: iOS 26 and macOS 26 draw its Liquid Glass and its dark, tinted and clear looks
# (with Oarlo.icns for earlier macOS, and the PNGs actool derives for earlier iOS). Then it names
# the icon in Info.plist, signs the app again (keeping what nsh signed it with) and, for iOS,
# writes the .ipa beside the app again. nsh 0.9 only takes one PNG as the icon, so this runs after
# `nsh package` (before notarizing on macOS).
# shortcut: a step after nsh package; drop it once nsh takes an .icon as "icon".
# Usage: scripts/app-icon.sh <Oarlo.app> [signing identity]   (macOS without one: ad hoc)
set -euo pipefail
app=$(cd "$1" && pwd)
identity=${2:--}
icon="$(cd "$(dirname "$0")/.." && pwd)/docs/design/icon/Oarlo.icon"
tmp=$(mktemp -d)
ios=false
[ -f "$app/Info.plist" ] && ios=true # iOS bundles are flat
if $ios; then
  plist="$app/Info.plist"
  xcrun actool "$icon" --compile "$app" --platform iphoneos --target-device iphone --target-device ipad \
    --minimum-deployment-target "$(plutil -extract MinimumOSVersion raw "$plist")" --app-icon Oarlo \
    --output-partial-info-plist "$tmp/icon.plist" --errors --warnings >/dev/null
  rm -f "$app"/AppIcon*.png
  for key in CFBundleIcons 'CFBundleIcons~ipad' CFBundleIconName; do
    /usr/libexec/PlistBuddy -c "Delete :$key" "$plist" 2>/dev/null || true
  done
  /usr/libexec/PlistBuddy -c "Merge $tmp/icon.plist" "$plist" >/dev/null
else # macOS
  plist="$app/Contents/Info.plist"
  xcrun actool "$icon" --compile "$app/Contents/Resources" --platform macosx --minimum-deployment-target 14.0 \
    --app-icon Oarlo --output-partial-info-plist "$tmp/icon.plist" --errors --warnings >/dev/null
  rm -f "$app/Contents/Resources/AppIcon.icns"
  plutil -replace CFBundleIconFile -string Oarlo "$plist"
  plutil -replace CFBundleIconName -string Oarlo "$plist"
fi
# Only the outer bundle's seal changes: keep its entitlements, requirements and runtime flags.
codesign --force --sign "$identity" --preserve-metadata=entitlements,requirements,flags,runtime \
  $([ "$identity" = - ] || echo --timestamp) "$app"
codesign --verify --strict "$app"
ipa="${app%.app}.ipa"
if $ios && [ -f "$ipa" ]; then
  mkdir "$tmp/Payload"
  cp -R "$app" "$tmp/Payload/"
  (cd "$tmp" && rm -f "$ipa" && zip -qry "$ipa" Payload)
fi
rm -r "$tmp"
