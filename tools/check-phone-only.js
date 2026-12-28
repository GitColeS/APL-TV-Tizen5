/* (2.5) Proves that what only phones and computers use (tools/make-build.py PHONE_ONLY: js/downloads.js) is not in what a TV gets.
     node tools/check-phone-only.js [a built folder or a .ipk/.wgt/.apk/.zip ...]
   Always checks the source rules (the TVs' script list, the Samsung copy's exclude, the guards of make-package.sh, the webOS rule,
   the web build's filter) and every package or folder given: a Samsung (.wgt) or LG (.ipk) one must not hold the file nor name it,
   an Android or computer one must hold it. Exit 1 on the first failure. */
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");
const ROOT = path.join(__dirname, "..");
let bad = 0;
const say = (ok, m) => { console.log((ok ? "ok    " : "FAIL  ") + m); if (!ok) bad++; };
const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const PHONE = ["js/downloads.js"];
const TAR = process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "tar";            // bsdtar reads .ipk (ar) and .zip too

// 1. the lists the generator writes
const ver = JSON.parse(rd("app/version.json")), bt = rd("app/js/build.js"), bj = JSON.parse(bt.slice(bt.indexOf("{"), bt.lastIndexOf("}") + 1));
for (const f of PHONE) {
    say(!ver.scripts.includes(f), "version.json scripts (what a TV downloads in an update) has no " + f);
    say(!bj.scripts.includes(f), "js/build.js scripts (what a TV loads) has no " + f);
    say((ver.phone_scripts || []).includes(f) && (bj.phone_scripts || []).includes(f), "the phones' list (phone_scripts) has " + f);
    say(!/downloads/.test(rd("app/index.html")), "index.html does not name " + f);
}
// 2. the packaging rules
const pk = rd("tools/make-package.sh");
say(/--exclude 'downloads\.js'/.test(pk), "make-package.sh (Samsung, and tizen4) leaves downloads.js out of the copy");
say(/js\/downloads\[\.\]js/.test(pk) && /mentions \"downloads\"|grep -q -i downloads|downloads/.test(pk), "make-package.sh stops the build if the .wgt holds it or build.js names it");
say(/downloads\.js/.test(rd("tools/make-webos.py")), "make-webos.py skips downloads.js");
say(/downloads\.js/.test(rd("web/build.js")), "web/build.js leaves it out (the web version does not offer it)");
say(/phone_scripts/.test(rd("tools/make-android.py")) && /phone_scripts/.test(rd("desktop/build.js")), "the Android and computer builds use the phones' list");

// 3. what was given
function names(p) {
    if (fs.statSync(p).isDirectory()) {
        const out = []; (function walk(d) { for (const n of fs.readdirSync(d)) { const f = path.join(d, n); fs.statSync(f).isDirectory() ? walk(f) : out.push(path.relative(p, f).replace(/\\/g, "/")); } })(p); return out;
    }
    const r = cp.spawnSync(TAR, ["-tf", p], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status === 0) return r.stdout.split(/\r?\n/).filter(Boolean);
    const z = cp.spawnSync("unzip", ["-Z1", p], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (z.status === 0) return z.stdout.split(/\r?\n/).filter(Boolean);
    throw new Error("cannot list " + p);
}
function readIn(p, n, list) {
    if (fs.statSync(p).isDirectory()) return fs.readFileSync(path.join(p, n), "utf8");
    const z = cp.spawnSync("unzip", ["-p", p, n], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (z.status === 0) return z.stdout;
    const r = cp.spawnSync(TAR, ["-xOf", p, n], { encoding: "utf8", maxBuffer: 1 << 28 });
    return r.stdout || "";
}
for (const p of process.argv.slice(2)) {
    const list = names(p), tv = /\.(wgt|ipk)$/i.test(p) || /webos|tizen|samsung/i.test(p);
    const has = list.filter((n) => /(^|\/)js\/downloads\.js$/.test(n));
    // an .ipk holds the app in a data archive: look inside its tar too
    let inner = [];
    if (/\.ipk$/i.test(p)) {
        const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "ipk-")); cp.spawnSync(TAR, ["-xf", p, "-C", tmp]);
        const data = fs.readdirSync(tmp).find((n) => /^data\./.test(n));
        if (data) { const d = names(path.join(tmp, data)); inner = d.filter((n) => /(^|\/)js\/downloads\.js$/.test(n)); const bn = d.find((n) => /js\/build\.js$/.test(n)); if (bn) { const t = cp.spawnSync(TAR, ["-xOf", path.join(tmp, data), bn], { encoding: "utf8" }).stdout.split('"phone_scripts"')[0]; say(t.length > 100 && !/downloads/.test(t), p + ": js/build.js (the TV's list) does not name downloads (" + d.length + " files in the package)"); } }
        fs.rmSync(tmp, { recursive: true, force: true });
    }
    if (tv) say(!has.length && !inner.length, p + ": TV package, js/downloads.js " + (has.length || inner.length ? "IS THERE" : "not in it"));
    else say(has.length > 0, p + ": phone or computer package holds js/downloads.js");
    if (!tv) { const bn = list.find((n) => /js\/build\.js$/.test(n)); if (bn) { const t = readIn(p, bn); say(/js\/downloads\.js/.test(t), p + ": its build.js loads downloads.js"); } }
}
console.log(bad ? bad + " check(s) failed" : "phone-only checks passed");
process.exit(bad ? 1 : 0);
