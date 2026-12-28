/* (3.0) js/matchview.js proved without a screen: node tools/matchview-check.js
   On real ESPN answers (tools/matchview-samples.json: only the fields the app reads):
   1. each sport has the sections its data allows, and never an empty one;
   2. nothing is said before the picture: at every second of a match, with every delay, the score and the moments are
      those of that second minus the delay;
   3. closed, nothing is read again. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const S = JSON.parse(fs.readFileSync(path.join(__dirname, "matchview-samples.json"), "utf8"));
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log("  WRONG  " + what); } };
const copy = (o) => JSON.parse(JSON.stringify(o));

/* ---------- a screen that only counts what is asked of it ---------- */
let clock = Date.parse("2026-12-20T17:00:00Z"), timers = [], ids = 0, reads = 0, answer = null, delay = null, prefs = {}, screen = {}, rects = [];
function el() { const e = { style: {}, children: [], className: "", innerHTML: "", offsetHeight: 0, clientHeight: 900, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, appendChild(c) { this.children.push(c); return c; }, setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } }; return e; }
const add = (f, t, every) => { timers.push({ id: ++ids, f, at: clock + t, every: every ? t : 0 }); return ids; };
const win = { addEventListener() {}, setTimeout: (f, t) => add(f, t || 0), setInterval: (f, t) => add(f, t, true), clearTimeout: (i) => { timers = timers.filter((t) => t.id !== i); }, clearInterval: (i) => { timers = timers.filter((t) => t.id !== i); },
  requestAnimationFrame: (f) => add(() => f(clock), 16), cancelAnimationFrame: (i) => { timers = timers.filter((t) => t.id !== i); } };
class Clock extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
const wait = async (t) => { const end = clock + t; for (;;) { await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); const l = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!l) break; clock = Math.max(clock, l.at); if (l.every) l.at += l.every; else timers = timers.filter((x) => x !== l); l.f(); } clock = end; };
const L = (m) => ({ flip: m.sport !== "soccer" && m.sport !== "rugby", names: ["A", "B"], shorts: ["A", "B"], crests: ["none", "none"], colors: ["#cc0000", "#0000cc"], scores: ["0", "0"], st: { text: m.clock || "Live", live: true }, league: "L" });
let ch = { id: "c1", name: "Sport 1" }, onIt = [], live = true;
const TV = { t: (s, o) => s.replace(/\{(\w+)\}/g, (x, k) => (o && o[k] !== undefined ? o[k] : x)), el, esc: String, $: () => null, KEY: { INFO: 457, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 }, isBack: (c) => c === 27, icon: () => "<svg/>", pref: (k) => prefs[k], log() {}, pushNav(x) { screen.nav = x; }, popNav() { screen.nav = null; }, sound: { tick() {}, edge() {} }, toast() {}, supporter: () => true, data: { catOf: () => ({}) }, addHotkey() {},
  player: { FULL: [0, 0, 1920, 1080], hold: (r) => rects.push(r), state: () => "PLAYING" }, motion: { on: () => false }, stadium: { late: () => delay },
  osd: { isOpen: () => live, current: () => ch, lateBy: () => 0, vodNow: () => null, addButton(b) { screen.button = b; }, iconsChanged() {}, screenNav: { key() {}, ok() {}, longOk() {} } },
  sports: { liveOn: () => onIt, where: () => null, look: L, shown: () => false, pulse: () => Promise.resolve(), cal: { api: "x/", json: () => { reads++; return Promise.resolve(copy(answer)); }, sportOf: () => ({}), is365: () => false, days: () => ["20261220"], league: () => { reads++; return Promise.resolve([]); }, known: () => [], find() {}, chans: () => [], label: () => "A - B", icon: () => "<svg/>" } } };
win.TV = TV; win.window = win; win.document = { body: el(), querySelector: () => null, documentElement: el() };
const ctx = vm.createContext(Object.assign(win, { Date: Clock, Promise, console, isNaN, parseInt, parseFloat, encodeURIComponent, Math, JSON, String, Number, Array, Object, RegExp }));
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/js/matchview.js"), "utf8"), ctx);
const P = TV.matchview.pure, match = (k) => Object.assign({ id: S[k].m.lkey + ":1", state: "in", status: "", clock: "", period: 0, league: ["x", "L"], start: clock }, S[k].m);

/* ---------- 1. the sections ---------- */
const WANT = { football: "time,line,stats,other", nba: "time,line,stats,other", nfl: "time,line,stats,other", nhl: "time,line,stats,other", mlb: "time,line,stats,other", rugby: "time,line,other" };
const D = {};
for (const k in WANT) {
  const d = D[k] = P.read(copy(S[k].j), S[k].m);
  ok(P.sections(d, true).join() === WANT[k], k + ": sections " + P.sections(d, true) + " (wanted " + WANT[k] + ")");
  ok(!/other/.test(P.sections(d, false).join()), k + ": no other match, no tab for them");
  const last = d.ev.filter((e) => e.sh + e.sa > 0).pop();
  ok(last && last.sh === d.score[0] && last.sa === d.score[1], k + ": the last score of the moments " + JSON.stringify(last && [last.sh, last.sa]) + " is the match's " + d.score);
  ok(d.ev.every((e) => e.k !== "goal" || e.who), k + ": every goal has its player");
}
ok(P.sections(P.read({ header: { competitions: [{ status: { type: { state: "in", name: "STATUS_IN_PROGRESS" } }, competitors: [] }] } }, S.football.m), false).length === 0, "an empty answer: no tab at all");
ok(D.football.line.h.rows.map((r) => r.length).join() === "1,4,2,3,1", "football: 4-2-3-1 on the field, " + D.football.line.h.rows.map((r) => r.length));
ok(D.football.line.h.rows[1][0].pos === "LB" && D.football.line.h.rows[1][3].pos === "RB", "football: the left back on the left, the right back on the right");
ok(P.pitch("4-4-2", D.football.line.h.xi.slice(0, 10)) === null && P.pitch("4-4-3", D.football.line.h.xi) === null && P.pitch("", D.football.line.h.xi) === null, "ten players, a formation of eleven, none: no field");
ok(!D.rugby.line.h.rows && D.rugby.line.h.xi.length === 15, "rugby: fifteen in a list");
ok(D.nba.people.h[0].rows[0].v.length === 4 && +D.nba.people.h[0].rows[0].v[1] >= 0, "basketball: minutes, points, rebounds, assists");
ok(D.nfl.ev[0].k === "td" && D.nfl.ev[0].who === "Dak Prescott" && D.nfl.ev[0].t > 0, "American football: " + JSON.stringify(D.nfl.ev[0]));
ok(D.nhl.ev[0].also.split(", ").length === 2, "hockey: the two assists");
{ // an own goal goes to the side that gains it, whatever team ESPN puts on it; a goal of a club with a number in its name
  const j = copy(S.football.j); j.keyEvents = [{ id: 1, type: { text: "Own Goal" }, scoringPlay: true, team: { id: "360" }, clock: { displayValue: "9'" }, text: "Own Goal by Luke Shaw, Manchester United. Arsenal 1, Manchester United 0.", participants: [{ athlete: { displayName: "Luke Shaw" } }], wallclock: "2026-12-20T16:40:00Z" },
    { id: 2, type: { text: "Goal" }, scoringPlay: true, team: { id: "360" }, clock: { displayValue: "12'" }, text: "Goal! 1. FC Köln 1, Schalke 04 1. Somebody (Schalke 04) right footed shot.", participants: [{ athlete: { displayName: "Some Body" } }], wallclock: "2026-12-20T16:43:00Z" }];
  const e = P.read(j, S.football.m).ev;
  ok(e[0].k === "og" && e[0].side === "h" && e[0].sh === 1 && e[0].sa === 0, "own goal: " + JSON.stringify(e[0]));
  ok(e[1].sh === 1 && e[1].sa === 1, "numbers in the names: " + JSON.stringify([e[1].sh, e[1].sa]));
}

/* ---------- 2. the delay ----------
   The match is played again, its page read every 25 s as it was at that second. */
function pageAt(k, t) {
  const j = copy(S[k].j), before = (p) => Date.parse(p.wallclock) <= t, c = j.header.competitions[0];
  if (j.keyEvents) j.keyEvents = j.keyEvents.filter(before);
  if (j.plays) j.plays = j.plays.filter(before);
  if (j.scoringPlays) { const w = {}; j.drives.previous.forEach((d) => { d.plays.forEach((p) => { w[p.id] = Date.parse(p.wallclock); }); d.plays = d.plays.filter(before); }); j.scoringPlays = j.scoringPlays.filter((p) => w[p.id] <= t); }
  const s = truth(k, t); c.competitors.forEach((x) => { x.score = String(x.homeAway === "home" ? s[0] : s[1]); });
  c.status = { displayClock: "", period: 1, type: { name: "STATUS_IN_PROGRESS", state: "in" } };
  return j;
}
function truth(k, t) { const l = D[k].ticks.filter((x) => x[0] <= t), e = D[k].ev.filter((x) => x.t <= t && x.sh + x.sa > 0).pop(), tk = l[l.length - 1]; return e && (!tk || e.t > tk[0]) ? [e.sh, e.sa] : tk ? [tk[3], tk[4]] : [0, 0]; }
for (const k of ["football", "nba", "nfl", "nhl"]) for (const late of [0, 7000, 31000, 55000, 180000]) {
  const all = D[k].ev.filter((e) => e.t), from = all[Math.max(0, all.length - 12)].t - 120000, to = all[all.length - 1].t + 300000, snaps = [];
  let early = 0, wrong = 0, held = 0, blank = 0, steps = 0;
  for (let t = from; t < to; t += 1000) {
    if ((t - from) % 25000 === 0) { clock = t; snaps.push(P.read(pageAt(k, t), S[k].m)); }
    const r = P.asOf(snaps, late, t), d = r.d, x = t - late; steps++;
    if (d.ev.some((e) => e.t > x)) early++;
    const now = truth(k, x);
    if (!d.score) { blank++; continue; }
    if (d.score[0] > now[0] || d.score[1] > now[1]) wrong++;
    // no more than one reading behind the picture
    const old = truth(k, Math.min(x, t - 25000)); if (d.score[0] < old[0] || d.score[1] < old[1]) held++;
    if (r.next && r.next <= t) wrong++;
  }
  ok(!early && !wrong && !held, k + ", " + late / 1000 + " s late: " + early + " moments too early, " + wrong + " scores too early, " + held + " too old, of " + steps + " seconds");
  ok(blank < steps * 0.05 || late > 100000, k + ", " + late / 1000 + " s late: no score " + blank + " s of " + steps);
}
{ // moments that say no time: no score until the first reading is old enough
  const d = P.read(copy(S.rugby.j), S.rugby.m); d.at = 1000000; d.state = "in";
  ok(P.asOf([d], 30000, 1010000).d.score === null && !P.asOf([d], 30000, 1010000).d.ev.length && P.asOf([d], 30000, 1010000).next === 1030000, "undated: nothing said before the delay has passed");
  ok(P.asOf([d], 30000, 1030000).d.score.join() === d.score.join(), "undated: all of it after");
}

/* ---------- 3. open, then closed ---------- */
(async () => {
  clock = Date.parse("2026-12-20T18:00:00Z"); timers = timers.filter((t) => t.every); reads = 0; answer = pageAt("football", clock);
  await wait(60000); ok(reads === 0, "never opened: " + reads + " reads");
  onIt = [match("football")];
  ok(screen.button.show("live") && !screen.button.show("vod"), "the button: over a channel with a match, not over a film");
  screen.button.run(); await wait(1000);
  ok(TV.matchview.isOpen() && reads === 2, "open: the match and its competition read once, " + reads);
  ok(rects[rects.length - 1].join() === "48,48,1248,702", "the picture at its place: " + rects[rects.length - 1]);
  await wait(100000); ok(reads >= 8 && reads <= 10, "open 100 s: read every 25 s, " + reads);
  screen.nav.key(27); await wait(600); const at = reads;
  ok(!TV.matchview.isOpen() && rects[rects.length - 1] === null, "Back: the whole picture");
  await wait(600000); ok(reads === at, "closed ten minutes: " + (reads - at) + " reads");
  // the player closes under it; the channel changes to one without a match
  memo(); screen.button.show("live"); screen.button.run(); await wait(500); live = false; await wait(700); ok(!TV.matchview.isOpen(), "the player closed: closed too"); live = true;
  memo(); screen.button.run(); await wait(500); onIt = []; ch = { id: "c2", name: "News" }; await wait(700); ok(!TV.matchview.isOpen(), "another channel, no match: closed");
  const b = reads; await wait(300000); ok(reads === b, "and nothing is read after");
  prefs.sportsTab = false; onIt = [match("football")]; clock += 5000; ok(!screen.button.show("live"), "no Sports tab: no button");
  console.log(bad ? "matchview: " + bad + " of " + n + " wrong" : "matchview: " + n + " checks right");
  process.exit(bad ? 1 : 0);
})();
function memo() { clock += 5000; onIt = [match("football")]; }
