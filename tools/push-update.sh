#!/bin/bash
# tools/push-update.sh <version> <work folder> [--dry] : a release's update, put on the public main in two times, so that no
# TV gets a mix of two versions (GitHub gives a changed file's old text for some 5 minutes).
#   before: the tag v<version> pushed, its packages made, node tools/sign-update.js run (app/update.json, app/update.sig)
#   1. the code of the version and its light files, version.json and update.json still the ones before
#   2. once GitHub gives every new file, asked as a TV asks (gzip too): version.json, update.json, the old light files gone
# --dry: everything but the two pushes and the wait.
set -e
V="$1"; W="$2"; DRY="$3"
[ -n "$V" ] && [ -n "$W" ] || { echo "push-update.sh <version> <work folder> [--dry]"; exit 1; }
HERE="$(cd "$(dirname "$0")/.." && pwd)"; URL="${APL_PUBLIC:-https://github.com/Knikt/APL-TV.git}"      # (the variable: a test on a local copy)
grep -q "\"version\": \"$V\"" "$HERE/app/update.json" || { echo "app/update.json is not $V's: run node tools/sign-update.js"; exit 1; }
[ -e "$W/repo" ] && { echo "$W/repo is there already: give a new folder"; exit 1; }
export APL_MODULES="${APL_MODULES:-$HERE/web/node_modules}"      # esbuild, for tools/make-update-pack.js
mkdir -p "$W"; git clone -q "$URL" "$W/repo"; cd "$W/repo"
who() { git -c user.name=Knikt -c user.email=64802253+Knikt@users.noreply.github.com "$@"; }
OLD=$(git rev-parse origin/main); git checkout -q "v$V"
git merge-base --is-ancestor "$OLD" HEAD || { echo "v$V does not follow the public main"; exit 1; }

# 1. the files
node tools/make-update-pack.js . --files
git checkout -q "$OLD" -- app/version.json app/update.json app/update.sig
if git cat-file -e "$OLD:app/update-fire.json" 2>/dev/null; then git checkout -q "$OLD" -- app/update-fire.json app/update-fire.sig; else rm -f app/update-fire.json app/update-fire.sig; fi
git ls-tree -r --name-only "$OLD" -- app/js | grep '\.min\.js$' | while read -r f; do git checkout -q "$OLD" -- "$f"; done
git add -A; who commit -q -m "APL TV $V's files, before its update is announced [skip ci]"        # (half a release: the checks run on the second push)
[ -n "$DRY" ] || git push -q origin HEAD:main
echo "1/2 the files of $V are sent"

# as a TV asks: every light file and style, until each one is the new one
fresh() {
    node -e '
const cp = require("child_process"), fs = require("fs"), g = (f) => cp.execFileSync("curl", ["-s", "--compressed", "-H", "Accept-Encoding: gzip", "https://raw.githubusercontent.com/Knikt/APL-TV/main/app/" + f + "?t=" + Date.now()], { maxBuffer: 1e8 });
const list = fs.readdirSync("app/js").filter((f) => f.indexOf("." + process.argv[1].replace(/\./g, "-") + ".min.js") > 0).map((f) => "js/" + f).concat(fs.readdirSync("app/css").filter((f) => /\.css$/.test(f)).map((f) => "css/" + f), ["service/service.js"]);
const old = list.filter((f) => !g(f).equals(fs.readFileSync("app/" + f)));
if (old.length) { console.log(old.length + " files not there yet"); process.exit(1); }
console.log(list.length + " files, all the new ones");' "$V"
}
[ -n "$DRY" ] || { sleep 330; for i in $(seq 1 20); do fresh && break; [ "$i" = 20 ] && { echo "GitHub still gives old files: nothing announced"; exit 1; }; sleep 30; done; }

# 2. the announcement
git checkout -q "v$V" -- app/version.json
cp "$HERE/app/update.json" "$HERE/app/update.sig" app/
[ -f "$HERE/app/update-fire.json" ] && cp "$HERE/app/update-fire.json" "$HERE/app/update-fire.sig" app/        # (2.4.6) Fire TV's own list
node tools/make-update-pack.js .
git add -A; who commit -q -m "APL TV $V's update: the signed list, and the light files that fit on every screen"
[ -n "$DRY" ] || git push -q origin HEAD:main
echo "2/2 the update to $V is announced"
