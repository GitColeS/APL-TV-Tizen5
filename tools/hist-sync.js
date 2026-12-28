/* Keeps the parser of Bring Your History (app/js/imports.js, between /*HISTPARSER*\/ and /*END HISTPARSER*\/) and its copy in
   tools/account/worker.js (the phone's page) equal.  node tools/hist-sync.js         checks (exit 1 when they differ)
                                                       node tools/hist-sync.js --write writes the app's text into the worker */
var fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
var A = path.join(root, "app/js/imports.js"), W = path.join(root, "tools/account/worker.js");
var RX = /\/\*HISTPARSER\*\/[\s\S]*?\/\*END HISTPARSER\*\//;
function block(f) { var m = RX.exec(fs.readFileSync(f, "utf8")); if (!m) { console.error("no marker in " + f); process.exit(2); } return m[0]; }
function norm(s) { return s.replace(/^[ \t]+/gm, "").replace(/\r/g, ""); }
var a = block(A), w = block(W);
if (process.argv[2] === "--write") {
    var t = fs.readFileSync(W, "utf8");
    fs.writeFileSync(W, t.replace(RX, function () { return a.replace(/^    /gm, ""); }));
    console.log("worker.js: parser written");
} else if (norm(a) !== norm(w)) { console.error("hist-sync: the parser of app/js/imports.js and of tools/account/worker.js differ (node tools/hist-sync.js --write)"); process.exit(1); }
else console.log("hist-sync: equal");
