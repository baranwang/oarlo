#!/usr/bin/env bash
# Imports the Apple signing identities (APPLE_CERTS_P12: a base64 .p12 holding "Apple Distribution"
# and "Developer ID Application", password APPLE_CERTS_PASSWORD) into a keychain of this CI run,
# and writes the App Store Connect API key (ASC_KEY_P8) where nsh and notarytool read it.
set -euo pipefail
kc="$RUNNER_TEMP/signing.keychain-db"
pw=$(openssl rand -hex 16)
security create-keychain -p "$pw" "$kc"
security set-keychain-settings -lut 21600 "$kc"
security unlock-keychain -p "$pw" "$kc"
echo "$APPLE_CERTS_P12" | base64 --decode > "$RUNNER_TEMP/certs.p12"
security import "$RUNNER_TEMP/certs.p12" -k "$kc" -P "$APPLE_CERTS_PASSWORD" -T /usr/bin/codesign -T /usr/bin/productbuild
security set-key-partition-list -S apple-tool:,apple: -s -k "$pw" "$kc" >/dev/null
security list-keychains -d user -s "$kc" $(security list-keychains -d user | tr -d '"')
rm "$RUNNER_TEMP/certs.p12"
printf '%s\n' "$ASC_KEY_P8" > "$RUNNER_TEMP/AuthKey.p8"
chmod 600 "$RUNNER_TEMP/AuthKey.p8" # asc refuses a key other users can read
echo "NSH_APP_STORE_PRIVATE_KEY=$RUNNER_TEMP/AuthKey.p8" >> "$GITHUB_ENV"
