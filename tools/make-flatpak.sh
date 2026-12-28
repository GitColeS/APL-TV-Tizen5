#!/usr/bin/env bash
# bash tools/make-flatpak.sh
#   -> dist/apl-tv-v<version>-linux-x86_64.flatpak: APL TV as a Flatpak in one file. Opened on a Steam Deck (desktop
#      mode) or any Linux with Flatpak, Discover or GNOME Software installs it, and the runtime it needs comes from
#      Flathub on its own; then "Add a Non-Steam Game" lists it for Game Mode.
# From the Linux build desktop/pack.js leaves in desktop/out ("node pack.js linux" first), with the files of
# packaging/flatpak. Needs flatpak and flatpak-builder, and from Flathub: org.freedesktop.Sdk//26.08,
# org.freedesktop.Platform//26.08 and org.electronjs.Electron2.BaseApp//26.08 (.github/workflows/release.yml installs them).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/desktop/out/APL TV-linux-x64"
[ -f "$APP/apl-tv" ] || { echo "no Linux build in $APP (node desktop/pack.js linux first)" >&2; exit 1; }
command -v flatpak-builder >/dev/null || { echo "flatpak-builder is required" >&2; exit 1; }
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT/app/version.json" | head -1)"
ICON="$ROOT/desktop/www/icon.png"; [ -f "$ICON" ] || ICON="$ROOT/app/icon.png"
OUT="$ROOT/dist/apl-tv-v$VERSION-linux-x86_64.flatpak"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp -R "$ROOT/packaging/flatpak/." "$WORK/"
cp -R "$APP" "$WORK/app"
cp "$ICON" "$WORK/icon.png"
# rights a Windows-made folder does not keep: the program and its helpers executable, the rest readable
find "$WORK/app" -type d -exec chmod 755 {} +
find "$WORK/app" -type f -exec chmod 644 {} +
chmod 755 "$WORK/app/apl-tv" "$WORK/app/chrome_crashpad_handler"
find "$WORK/app" -name '*.so' -exec chmod 755 {} +
find "$WORK/app" -name '*.so.*' -exec chmod 755 {} +
# Chromium's setuid sandbox helper is not used in a Flatpak (zypak does that job)
rm -f "$WORK/app/chrome-sandbox"
sed -i "s/@VERSION@/$VERSION/; s/@DATE@/$(date -u +%Y-%m-%d)/" "$WORK/com.knikt.apltv.metainfo.xml"

cd "$WORK"
flatpak-builder --disable-rofiles-fuse --force-clean --repo=repo build com.knikt.apltv.yml
mkdir -p "$ROOT/dist"
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo repo "$OUT" com.knikt.apltv
echo "package: $OUT $(wc -c < "$OUT") bytes"
