#!/bin/sh
# APL TV in its Flatpak: Chromium's own sandbox works there through zypak (part of Flathub's Electron base)
exec zypak-wrapper /app/apl-tv/apl-tv "$@"
