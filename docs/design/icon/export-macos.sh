#!/usr/bin/env bash
# The macOS PNG of Oarlo.icon for what can't read an .icon: `nsh run` (the Dock in development) and
# nsh's AppIcon.icns. Rendered by macOS itself, as the Dock draws the packaged app: actool compiles
# the icon into a bare bundle and NSWorkspace draws it at 1024 (the artwork on Apple's 824 grid).
# Packaged apps show Oarlo.icon itself (scripts/macos-icon.sh).
# Run from the repository root: docs/design/icon/export-macos.sh
set -euo pipefail
tmp=$(mktemp -d)
app="$tmp/Icon.app"
mkdir -p "$app/Contents/Resources" "$app/Contents/MacOS"
# An app with no executable gets the "can't open" badge drawn over its icon.
cp /usr/bin/true "$app/Contents/MacOS/Icon"
xcrun actool docs/design/icon/Oarlo.icon --compile "$app/Contents/Resources" --platform macosx \
  --minimum-deployment-target 14.0 --app-icon Oarlo --output-partial-info-plist "$tmp/icon.plist" \
  --errors --warnings >/dev/null
cp "$tmp/icon.plist" "$app/Contents/Info.plist"
plutil -insert CFBundleIdentifier -string "wang.baran.oarlo.icon-export.$$" "$app/Contents/Info.plist"
plutil -insert CFBundleExecutable -string Icon "$app/Contents/Info.plist"
plutil -insert CFBundlePackageType -string APPL "$app/Contents/Info.plist"
cat > "$tmp/draw.swift" <<'SWIFT'
import AppKit
let icon = NSWorkspace.shared.icon(forFile: CommandLine.arguments[1])
let side = 1024
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8,
  samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
icon.draw(in: NSRect(x: 0, y: 0, width: side, height: side))
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
SWIFT
swiftc -O "$tmp/draw.swift" -o "$tmp/draw"
"$tmp/draw" "$app" desktop/assets/appicon-macos.png
rm -r "$tmp"
