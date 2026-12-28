#!/usr/bin/env bash
# bash tools/make-appimage.sh <runtime-x86_64>
#   -> dist/apl-tv-v<version>-linux-x86_64.AppImage: APL TV for Linux in one file. Made executable, it runs on the
#      Steam Deck (desktop and Game Mode, through "Add a Non-Steam Game") and most distributions, nothing installed;
#      at its first start it adds itself to the system's menu (desktop/main.js, with the AppImage's own path).
# From the Linux build desktop/pack.js leaves in desktop/out ("node pack.js linux" first). Needs mksquashfs
# (squashfs-tools) and the AppImage runtime: runtime-x86_64 of github.com/AppImage/type2-runtime (MIT), checked
# against its SHA-256 by whoever downloads it (.github/workflows/release.yml pins the version).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME="${1:?usage: make-appimage.sh <runtime-x86_64>}"
APP="$ROOT/desktop/out/APL TV-linux-x64"
[ -f "$APP/apl-tv" ] || { echo "no Linux build in $APP (node desktop/pack.js linux first)" >&2; exit 1; }
[ -f "$RUNTIME" ] || { echo "no runtime: $RUNTIME" >&2; exit 1; }
command -v mksquashfs >/dev/null || { echo "mksquashfs is required (squashfs-tools)" >&2; exit 1; }
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT/app/version.json" | head -1)"
ICON="$ROOT/desktop/www/icon.png"; [ -f "$ICON" ] || ICON="$ROOT/app/icon.png"
OUT="$ROOT/dist/apl-tv-v$VERSION-linux-x86_64.AppImage"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
D="$WORK/AppDir"
mkdir -p "$D"
cp -R "$APP" "$D/apl-tv"
# rights a Windows-made folder does not keep: the program and its helpers executable, the rest readable
find "$D" -type d -exec chmod 755 {} +
find "$D" -type f -exec chmod 644 {} +
chmod 755 "$D/apl-tv/apl-tv" "$D/apl-tv/chrome_crashpad_handler"
[ -f "$D/apl-tv/chrome-sandbox" ] && chmod 755 "$D/apl-tv/chrome-sandbox"
find "$D/apl-tv" -name '*.so' -exec chmod 755 {} +
find "$D/apl-tv" -name '*.so.*' -exec chmod 755 {} +

cp "$ICON" "$D/apl-tv.png"
ln -s apl-tv.png "$D/.DirIcon"
cat > "$D/apl-tv.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=APL TV
GenericName=TV, Movies and Series
GenericName[fr]=TV, films et séries
Comment=Your playlists, live TV, guide, movies and series
Comment[fr]=Tes playlists, la TV en direct, le guide, les films et les séries
Exec=apl-tv %U
Icon=apl-tv
Terminal=false
Categories=AudioVideo;Video;TV;Player;
Keywords=IPTV;TV;Live;Guide;Movies;Series;Stremio;Xtream;M3U;
StartupWMClass=APL TV
EOF
# Chromium's sandbox needs the kernel's user namespaces (SteamOS and most distributions allow them); where they are
# refused (Ubuntu 24.04's AppArmor rule for unknown programs), APL TV starts without it, as other AppImages do.
cat > "$D/AppRun" <<'EOF'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
if command -v unshare >/dev/null 2>&1 && ! unshare -Ur true >/dev/null 2>&1; then set -- --no-sandbox "$@"; fi
exec "$HERE/apl-tv/apl-tv" "$@"
EOF
chmod 755 "$D/AppRun"

mksquashfs "$D" "$WORK/app.squashfs" -root-owned -noappend -comp zstd -quiet
mkdir -p "$ROOT/dist"
cat "$RUNTIME" "$WORK/app.squashfs" > "$OUT"
chmod 755 "$OUT"
echo "package: $OUT $(wc -c < "$OUT") bytes"
