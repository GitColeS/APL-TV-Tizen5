/* tidy-check.js (3.1, crash report #414): when memory is given back on Android (js/core.js TV.tidy). The app's own lines run
   here on a made-up clock:  node tools/tidy-check.js */
"use strict";
const fs = require("fs"), vm = require("vm"), src = fs.readFileSync(__dirname + "/../app/js/core.js", "utf8");
const a = src.indexOf("    var tidyAt = 0"), b = src.indexOf("    if (TV.ANDROID) [\"keydown\"", a);
if (a < 0 || b < 0) { console.log("FAIL  TV.tidy not found in js/core.js"); process.exit(1); }
let bad = 0, n = 0;
function is(what, got, want) { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("      " + what + ": " + JSON.stringify(got) + " (should be " + JSON.stringify(want) + ")"); } }
function screen(small, how) {
    how = how || {};
    let t = 1e6, id = 0, q = []; const done = [];
    const D = function () {}; D.now = () => t;
    const now = () => Math.round((t - 1e6) / 1000), logs = [];
    const box = { TV: { ANDROID: true, SMALL: small, log(m) { logs.push(m); }, helper: { guides: () => (now() < (how.guide || 0) ? 1 : 0) } }, global: { APLAndroid: how.now ? { tidyPage() { done.push(now()); return how.room !== true; }, tidy() { done.push("old"); } } : { tidy() { done.push(now()); } } }, document: { hidden: false }, Date: D,
        setTimeout(f, ms) { q.push({ id: ++id, at: t + ms, f }); return id; }, clearTimeout(i) { q = q.filter((x) => x.id !== i); } };
    vm.runInNewContext("(function () {" + src.slice(a, b) + "\nTV.touch = function () { touchedAt = Date.now(); }; })();", box);
    return { TV: box.TV, done, logs, to(s) { const end = 1e6 + s * 1000; for (;;) { q.sort((x, y) => x.at - y.at); if (!q.length || q[0].at > end) break; const x = q.shift(); t = x.at; x.f(); } t = end; } };
}
// the report's own times: a channel at 0 s, back to Sports at 17 s, a 4K channel at 32 s (its picture at 36), a key at 52 s
let s = screen(true);
s.TV.touch(); s.to(4); s.TV.tidy("behind the video", 12000); s.to(17); s.TV.touch(); s.to(32); s.TV.touch(); s.to(36); s.TV.tidy("behind the video", 12000); s.to(52);
is("a TV with little memory: behind the first video, then behind the 4K one", s.done, [16, 48]);
// zapping: not at each channel
s = screen(true); for (let i = 0; i < 10; i++) { s.to(i * 14); s.TV.touch(); s.TV.tidy("behind the video", 12000); } s.to(200);
is("a new channel every 14 s: 30 s apart at least", s.done.every((x, i) => !i || x - s.done[i - 1] >= 30), true);
// another device: 2 minutes apart, put off and not forgotten
s = screen(false); s.TV.touch(); s.TV.tidy("after the start", 35000); s.to(60); s.TV.touch(); s.TV.tidy("behind the video", 12000); s.to(400);
is("the others: the second one waits for its 2 minutes", s.done, [35, 155]);
s = screen(false); s.TV.touch(); s.TV.tidy("x", 12000); s.to(150); s.TV.touch(); s.to(153); s.TV.tidy("y", 1000); s.to(400);
is("a key just pressed: it waits", s.done, [12, 159]);
// (crash report #419) a guide being read for a minute, the lists read again at 23 s
s = screen(false, { guide: 60 }); s.TV.touch(); s.to(23); s.TV.tidy("the lists read again", 12000); s.to(300);
is("a package from before 3.1: after the guide, once", [s.done.length, s.done[0] >= 60 && s.done[0] <= 65], [1, true]);
s = screen(true, { guide: 600, now: true }); s.TV.touch(); s.to(23); s.TV.tidy("behind the video", 12000); s.to(300);
is("a package of 3.1: only the page, no need to wait", [s.done, s.logs.length], [[35], 1]);
s = screen(false, { now: true, room: true }); s.TV.touch(); s.to(23); s.TV.tidy("behind the video", 12000); s.to(300);
is("  room enough on the device: nothing done, nothing said", [s.done, s.logs.length], [[35], 0]);
console.log(bad ? "FAIL  " + bad + " of " + n : "tidy: " + n + " checks right"); process.exit(bad ? 1 : 0);
