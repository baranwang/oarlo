#!/bin/sh
# Installs the oarlo command line (macOS, Linux): curl -fsSL https://oarlo.baran.wang/install.sh | sh
# Puts `oarlo` in ~/.local/bin (OARLO_BIN to change it) from the latest release of
# github.com/baranwang/oarlo, after checking its SHA-256.
set -eu

base="${OARLO_BASE_URL:-https://github.com/baranwang/oarlo/releases/latest/download}"
bin="${OARLO_BIN:-$HOME/.local/bin}"

case "$(uname -s)-$(uname -m)" in
  Darwin-*) name=macos-universal ;;
  Linux-x86_64) name=linux-x86_64 ;;
  Linux-aarch64 | Linux-arm64) name=linux-arm64 ;;
  *) echo "oarlo: no build for $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
file="oarlo-$name.tar.gz"
curl -fsSL "$base/$file" -o "$tmp/$file"
curl -fsSL "$base/$file.sha256" -o "$tmp/$file.sha256"

want="$(cut -d' ' -f1 "$tmp/$file.sha256")"
if command -v sha256sum >/dev/null 2>&1; then got="$(sha256sum "$tmp/$file" | cut -d' ' -f1)"
else got="$(shasum -a 256 "$tmp/$file" | cut -d' ' -f1)"; fi
[ -n "$want" ] && [ "$want" = "$got" ] || { echo "oarlo: the download does not match its checksum" >&2; exit 1; }

tar -xzf "$tmp/$file" -C "$tmp"
mkdir -p "$bin"
install -m 755 "$tmp/oarlo" "$bin/oarlo"
echo "Installed oarlo to $bin/oarlo"
case ":$PATH:" in *":$bin:"*) ;; *) echo "Add it to your PATH:  export PATH=\"$bin:\$PATH\"" ;; esac
