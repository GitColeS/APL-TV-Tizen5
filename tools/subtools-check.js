// node tools/subtools-check.js : js/subtools.js, the subtitles without their [sounds] and the ones set in time by themselves
"use strict";
const S = require("../app/js/subtools.js");
let bad = 0, n = 0;
const ok = (name, c, more) => { n++; if (!c) { bad++; console.log("BAD " + name + (more !== undefined ? ": " + JSON.stringify(more) : "")); } };
const neat = (a, b) => ok("neat " + a, S.neat(a) === b, S.neat(a));
neat("[door slams]", ""); neat("(tense music playing)", ""); neat("\u266A \u266A", ""); neat("\u266A I'm singing in the rain \u266A", "\u266A I'm singing in the rain \u266A");
neat("JOHN: Come here.", "Come here."); neat("- [sighs] Fine.<br>- MARY ANN: Good.", "- Fine.<br>- Good."); neat("It's 10:30.", "It's 10:30."); neat("OK: go", "go");
neat("Wait.<br>[phone rings]", "Wait."); neat("<i>(whispering) Hello</i>", "<i> Hello</i>"); neat("NO!", "NO!"); neat("I said: come.", "I said: come."); neat("[man shouting<br>in the street] Hey!", "Hey!"); neat("", "");
neat("- ", ""); neat("\u00C9LODIE : Viens.", "Viens."); neat("\u00C9LODIE: Viens.", "Viens."); neat("(\u7B11)", ""); neat("What?", "What?"); neat("...", "");
// a film's lines, and the same film in another language: not cut the same, a little early or late, some missing, some more
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.15;
function film(min) { const l = []; let t = 40000; while (t < min * 60000) { const d = 900 + rnd() * 3200; l.push({ s: t, e: t + d }); t += d + (rnd() < 0.72 ? 80 + rnd() * 900 : 3000 + rnd() * 26000); } return l; }
function other(l, miss, jit) { const o = []; for (const c of l) { if (rnd() < miss) continue; const s = c.s + gauss() * jit; if (rnd() < 0.12) { const m = (c.s + c.e) / 2; o.push({ s, e: m }, { s: m + 40, e: c.e }); } else o.push({ s, e: c.e }); } return o; }
const off = (l, d, k) => l.map((c) => ({ s: (c.s - d) / k, e: (c.e - d) / k }));
const F = 24000 / 1001;
for (let i = 0; i < 40; i++) {
  const f = film(95), d = (rnd() - 0.5) * 120000, k = [1, 1, 25 / F, F / 25, 24 / F][i % 5], mine = off(other(f, 0.15, 260), d, k), ref = other(f, 0.1, 160).map((c) => c.s), r = S.align(mine, ref);
  ok("whole film " + i, r && Math.abs(r.k - k) < 0.0004 && Math.abs(r.d - d) < 260, { d: Math.round(d), k, r });
}
let found = 0, wrong = 0;
for (let i = 0; i < 60; i++) {                                  // two or three minutes heard
  const f = film(95), d = (rnd() - 0.5) * 60000, mine = off(other(f, 0.15, 260), d, 1), at = 600000 + rnd() * 3000000, ref = other(f, 0.1, 120).map((c) => c.s).filter((s) => s > at && s < at + 170000), r = S.align(mine, ref);
  if (r) { if (Math.abs(r.d - d) < 400) found++; else wrong++; }
}
ok("minutes heard, right", found >= 42, found); ok("minutes heard, wrong", wrong <= 1, wrong);
let lies = 0;
for (let i = 0; i < 60; i++) { const r = S.align(film(95), film(95).map((c) => c.s)), at = 1200000, q = S.align(film(95), film(95).map((c) => c.s).filter((s) => s > at && s < at + 170000)); if (r) lies++; if (q) lies++; }
ok("another film: nothing", lies <= 1, lies);
const t0 = Date.now(), f = film(170); S.align(other(f, 0.1, 200), other(f, 0.1, 200).map((c) => c.s)); console.log("a film of 170 min: " + (Date.now() - t0) + " ms; minutes heard: " + found + " of 60 right, " + wrong + " wrong; another film: " + lies + " of 120");
console.log(bad ? bad + " of " + n + " bad" : "subtools: " + n + " checks passed"); process.exit(bad ? 1 : 0);
