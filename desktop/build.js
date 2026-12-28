/* node build.js [--release]: www/ = the app's page (../app) for the computer.
   - the page's files, its helper (service/) and its pictures and fonts;
   - the players a computer needs (vendor/: hls.js and mpegts.js, Apache 2.0), the gamepad (js/gamepad.desktop.js) and the
     Dolby sound of movies (js/sound.desktop.js, js/sound/), put in index.html before the app's own scripts;
   - --release leaves out the files of this PC only (js/*.local.js: keys and test settings). */
"use strict";
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "app"), OUT = path.join(__dirname, "www");
const release = process.argv.includes("--release");

function rm(p) { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); }
function copy(from, to) {
    const st = fs.statSync(from);
    if (st.isDirectory()) {
        fs.mkdirSync(to, { recursive: true });
        for (const n of fs.readdirSync(from)) {
            if (release && /\.local\.js$/.test(n)) continue;
            if (n === "config.xml" || n === ".DS_Store") continue;
            copy(path.join(from, n), path.join(to, n));
        }
    } else fs.copyFileSync(from, to);
}
rm(OUT);
copy(SRC, OUT);

const vendor = path.join(OUT, "vendor");
fs.mkdirSync(vendor, { recursive: true });
const need = [
    ["hls.js/dist/hls.min.js", "hls.min.js"],
    ["mpegts.js/dist/mpegts.js", "mpegts.js"]
];
for (const [from, to] of need) fs.copyFileSync(require.resolve(from), path.join(vendor, to));
fs.copyFileSync(path.join(__dirname, "gamepad.js"), path.join(OUT, "js", "gamepad.desktop.js"));
fs.copyFileSync(path.join(__dirname, "keyboard.js"), path.join(OUT, "js", "keyboard.desktop.js"));
fs.copyFileSync(path.join(__dirname, "keys.js"), path.join(OUT, "js", "keys.desktop.js"));
// (3.0) the Dolby sound of movies: its page part, and what the page loads when a movie needs it (the rest runs beside main.js)
fs.copyFileSync(path.join(__dirname, "sound", "page.js"), path.join(OUT, "js", "sound.desktop.js"));
fs.mkdirSync(path.join(OUT, "js", "sound"), { recursive: true });
for (const f of ["ac3tables.js", "ac3.js", "worker.js", "player.js", "ts.js"]) fs.copyFileSync(path.join(__dirname, "sound", f), path.join(OUT, "js", "sound", f));

// the computer's scripts first: the app's own scripts find Hls, mpegts and the gamepad there
const idx = path.join(OUT, "index.html");
let html = fs.readFileSync(idx, "utf8");
const tags = '<script src="vendor/hls.min.js"></script>\n    <script src="vendor/mpegts.js"></script>\n    <script src="js/gamepad.desktop.js"></script>\n    <script src="js/keyboard.desktop.js"></script>\n    <script src="js/keys.desktop.js"></script>\n    <script src="js/sound/ts.js"></script>\n    <script src="js/sound.desktop.js"></script>\n    ';
const at = html.indexOf("<script");
if (at < 0) throw new Error("index.html: no script tag");
html = html.slice(0, at) + tags + html.slice(at);
fs.writeFileSync(idx, html);
// (2.5) the computer loads the files only phones and computers have (tools/make-build.py PHONE_ONLY): its list is the whole one
{
    const bp = path.join(OUT, "js", "build.js"), bt = fs.readFileSync(bp, "utf8"), bj = JSON.parse(bt.slice(bt.indexOf("{"), bt.lastIndexOf("}") + 1));
    if (bj.phone_scripts) { bj.scripts = bj.phone_scripts; delete bj.phone_scripts; }
    fs.writeFileSync(bp, bt.slice(0, bt.indexOf("{")) + JSON.stringify(bj) + ";\n");
}
const v = JSON.parse(fs.readFileSync(path.join(SRC, "version.json"), "utf8")).version;
console.log("www ready: APL TV " + v + (release ? " (release: no local files)" : " (with this PC's local files)"));
