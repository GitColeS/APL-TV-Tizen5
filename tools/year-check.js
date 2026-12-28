/* node tools/year-check.js: (3.0) the figures of Your Year (app/js/year.js, app/js/watchlog.js year), from a made-up history
   whose totals are known: 200 watches in a year, the edges of the year in five time zones, a series over New Year, a log
   packed and trimmed, little data, none, a kids profile. Nothing is asked of the network. */
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process"), A = path.join(__dirname, "..", "app", "js");
const ZONES = ["Pacific/Auckland", "Asia/Kolkata", "Europe/Paris", "America/New_York", "Pacific/Honolulu"];
let bad = 0, n = 0;
function is(what, got, want) { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.error("  WRONG " + what + ": " + JSON.stringify(got) + ", not " + JSON.stringify(want)); } }
const DAY = 86400000, MIN = 60000;

/* A screen of its own: its clock, its storage, the two files */
function screen(now, o) {
    o = o || {};
    const store = {}, ls = {}, prefs = { watchLog: true }, titles = o.titles || {};
    let clock = now;
    const FakeDate = class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } };
    const win = { performance: { now: () => 0 }, localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = v; } }, addEventListener() {}, Date: FakeDate, Image: function () {} };
    const TV = win.TV = {
        t: (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)), locale: "en-US", lang: "en", comma: ", ", el() { return {}; }, esc: (s) => s, log() {}, KEY: {}, Nav: function () {},
        debounce: (f) => f, hhmm: (d) => d.getHours() + ":00", icon: () => "",
        load: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, drop: (k) => { delete store[k]; },
        pref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; },
        profiles: { current: () => ({ id: o.kid ? "p2" : "main", color: "#0a84ff" }), isKid: () => !!o.kid },
        smart: { fold: (s) => String(s).toLowerCase() },
        data: { titleById: (id) => titles[id] || null, catOf: (x) => ({ adult: !!x.adult }), isHidden: (x) => !!x.hidden, catalog: () => null },
        meta: { enabled: () => false }
    };
    const doc = { addEventListener() {}, createElement: () => ({}), hidden: false };
    for (const f of ["watchlog.js", "year.js"]) new Function("window", "document", "Date", "setInterval", "setTimeout", "Element", fs.readFileSync(path.join(A, f), "utf8"))(win, doc, FakeDate, () => 0, () => 0, function () {});
    return { TV, W: TV.watchlog, Y: TV.year, store, set: (t) => { clock = t; }, tz: FakeDate };
}
const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h || 0, mi || 0).getTime();
function movie(id, name, year) { return { k: "m", item: { id: "v" + id, kind: "movie", title: name, year: year, tmdb: id } }; }
function series(id, name, year, s, e) { return { k: "s", item: { id: "s" + id, kind: "series", title: name, year: year, tmdb: id }, ep: { season: s, episode: e } }; }
// one watch, minute after minute, as the app notes it
function watch(S, w, from, mins, end) { for (let i = 0; i < mins; i++) S.W._add(w, from + i * MIN); if (end) S.W._add(w, from + mins * MIN, end); }

function run() {
    const zone = process.env.TZ;
    /* 1. two hundred watches, one or two an evening from January 3: 100 movies of 90 minutes (20 titles), 80 episodes of 45 (4 series), 20 evenings of
       live TV of 30, the log written and packed every evening, as in a real year */
    {
        const S = screen(at(2027, 1, 1, 12)); let want = [0, 0, 0], days = new Set(), months = Array(12).fill(0), week = Array(7).fill(0), hours = Array(24).fill(0);
        for (let i = 0; i < 200; i++) {
            const d = new Date(2027, 0, 3 + Math.floor(i * 1.7), 20), t = d.getTime(), k = i % 10;
            S.set(t);
            let mins, w, end;
            if (k < 5) { const m = (Math.floor(i / 10) * 5 + k) % 20, id = 100 + m; w = movie(id, "Movie " + id, 1950 + m * 4); mins = 90; end = "1"; want[1] += 90; }
            else if (k < 9) { const id = 500 + (k - 5); w = series(id, "Series " + id, 2010, 1, Math.floor(i / 10) + 1); mins = 45; end = "1." + (Math.floor(i / 10) + 1); want[2] += 45; }
            else { w = { k: "l", name: "News" }; mins = 30; want[0] += 30; }
            watch(S, w, t, mins, end);
            S.set(t + mins * MIN + MIN); S.W._pack(); S.W.flush();
            days.add(d.toDateString()); months[d.getMonth()] += mins; week[d.getDay()] += mins;
            hours[20] += Math.min(60, mins); if (mins > 60) hours[21] += mins - 60;
        }
        S.set(at(2027, 12, 20, 12));
        const F = S.Y._tally(S.Y._figures(2027));
        is("200 watches: minutes", F.min, want); is("200 watches: all of them", F.minutes, 100 * 90 + 80 * 45 + 20 * 30);
        is("200 watches: months", F.months, months); is("200 watches: days", F.days, days.size);
        is("200 watches: movies, series", [F.movies, F.series, F.titles], [20, 4, 24]); is("200 watches: episodes", F.eps, 80);
        is("200 watches: hours of the day", F.hours, hours); is("200 watches: days of the week", F.week, week);
        is("200 watches: the first title", [F.list[0].k, F.list[0].min], ["s", 900]); is("200 watches: a movie", F.list.filter((t) => t.k === "m").map((t) => t.min), Array(20).fill(450));
        is("200 watches: the channel", F.channel, { name: "News", min: 600 });
        is("200 watches: scenes", S.Y._plan(F).filter((x) => /^(open|time|one|five|when|channel|kind|card)$/.test(x)).length, S.Y._plan(F).length);
        is("the other year is empty", [S.Y._figures(2026).titles, S.Y._figures(2026).minutes], [0, 0]);
        is("the Moon", S.Y._compare({ minutes: 13200, days: 200 }), "Long enough to fly to the Moon 2 times."); is("no Moon yet", S.Y._compare({ minutes: 30 * 60, days: 9 }), "Long enough to fly from Paris to New York 3 times.");
        is("a few evenings", S.Y._compare({ minutes: 300, days: 4 }), "On 4 different days.");
    }
    /* 2. New Year's Eve: a movie from 23:30 to 0:30, here, whatever the zone; and a series over the two years */
    {
        const S = screen(at(2026, 12, 20, 12));
        watch(S, series(7, "Long One", 2020, 1, 1), at(2026, 12, 20, 13), 50, "1.1"); S.set(at(2026, 12, 20, 14)); S.W.flush();
        S.set(at(2026, 12, 31, 23)); watch(S, movie(1, "Midnight", 2000), at(2026, 12, 31, 23, 30), 60, "1"); S.set(at(2027, 1, 1, 0, 40)); S.W._pack(); S.W.flush();
        S.set(at(2027, 1, 5, 20)); watch(S, series(7, "Long One", 2020, 1, 2), at(2027, 1, 5, 20), 50, "1.2"); S.set(at(2027, 1, 5, 21)); S.W._pack(); S.W.flush();
        const a = S.Y._figures(2026), b = S.Y._figures(2027), of = (F, x) => (F.list.filter((t) => t.name === x)[0] || {}).min;
        is("midnight: each side", [a.minutes, b.minutes], [80, 80]); is("midnight: the movie", [of(a, "Midnight"), of(b, "Midnight")], [30, 30]);
        is("over two years: the series", [of(a, "Long One"), of(b, "Long One")], [50, 50]);
        is("midnight: hours", [a.hours[23], b.hours[0]], [30, 30]);
        is("midnight: its evening", a.week[4] + b.week[4], 60);          // Thursday's evening goes on after midnight
        /* the same in March, once the days of January are packed: still each its own */
        S.set(at(2027, 3, 20, 20)); watch(S, series(7, "Long One", 2020, 1, 3), at(2027, 3, 20, 20), 40, "1.3"); S.set(at(2027, 3, 20, 21)); S.W._pack(); S.W.flush();
        is("packed: the series", [of(S.Y._figures(2026), "Long One"), of(S.Y._figures(2027), "Long One")], [50, 90]);
        /* a part an older APL TV wrote (no r[10]) whose January is gone: not known, so nothing is said of it */
        const w = S.store.watchlog, sid = Object.keys(w)[0]; w[sid].t.s7 = w[sid].t.s7.slice(0, 10);
        is("an older part: not known", of(S.Y._figures(2027), "Long One"), null);
    }
    /* 3. before the minutes were noted: the history alone. A movie seen, one left at 40 minutes, one opened 3 minutes, an episode, one
       ticked by hand, an adult one, a hidden one, one of the year before */
    {
        const T = { a: { id: "a", kind: "movie", title: "Seen", year: 1999, tmdb: 11 }, b: { id: "b", kind: "movie", title: "Left", year: 2001 }, c: { id: "c", kind: "movie", title: "Opened", year: 2002 }, d: { id: "d", kind: "series", title: "Show", year: 2003, tmdb: 12 },
                    e: { id: "e", kind: "movie", title: "Ticked", year: 2004 }, f: { id: "f", kind: "movie", title: "Adult", adult: true }, g: { id: "g", kind: "movie", title: "Hidden", hidden: true }, h: { id: "h", kind: "movie", title: "Old", year: 2005 } };
        const S = screen(at(2026, 12, 25, 12), { titles: T }), done = (i, m, d) => ({ item: i, pos: m * 60, dur: m * 60, done: true, at: d });
        S.store.resume = { a: done("a", 100, at(2026, 6, 6, 22)), b: { item: "b", pos: 2400, dur: 6000, at: at(2026, 7, 1, 22) }, c: { item: "c", pos: 180, dur: 6000, at: at(2026, 7, 2, 22) }, "d|1": done("d", 50, at(2026, 8, 1, 21)), "d|2": done("d", 50, at(2026, 8, 2, 21)),
            d: { item: "d", ep: 3, pos: 0, dur: 0, series: true, upNext: true, at: at(2026, 8, 2, 21) }, e: Object.assign(done("e", 90, at(2026, 9, 1)), { manual: true }), f: done("f", 90, at(2026, 9, 2)), g: done("g", 90, at(2026, 9, 3)), h: done("h", 90, at(2025, 12, 31, 23, 59)), x: done("gone", 90, at(2026, 9, 3)) };
        const F = S.Y._figures(2026);
        is("history: titles", F.list.map((t) => [t.name, t.min, t.n]).sort(), [["Left", 40, 0], ["Seen", 100, 1], ["Show", 100, 2]]);
        is("history: figures", [F.movies, F.series, F.eps, F.minutes, F.days], [2, 1, 2, 243, 5]);
        is("history: the year before", S.Y._figures(2025).list.map((t) => t.name), ["Old"]);
        /* then the minutes are noted: what the log has is not counted twice */
        S.set(at(2026, 12, 26, 20)); watch(S, series(12, "Show", 2003, 1, 3), at(2026, 12, 26, 20), 50, "1.3"); S.set(at(2026, 12, 26, 21)); S.W.flush();
        S.store.resume["d|3"] = done("d", 50, at(2026, 12, 26, 20, 50));
        const G = S.Y._figures(2026);
        is("history and log: once", [G.minutes, G.eps, G.list[0].name, G.list[0].min, G.list[0].n], [293, 3, "Show", 150, 3]);
    }
    /* 4. nothing, and little */
    {
        const S = screen(at(2026, 12, 25, 12)), F = S.Y._tally(S.Y._figures(2026));
        is("nothing", [F.titles, F.minutes, F.list.length, F.genres.length, F.people.length], [0, 0, 0, 0, 0]); is("nothing: scenes", S.Y._plan(F), ["open", "kind", "card"]);
        watch(S, movie(1, "One", 2000), at(2026, 12, 25, 13), 95, "1"); S.set(at(2026, 12, 25, 15)); S.W.flush();
        is("one title: scenes", S.Y._plan(S.Y._tally(S.Y._figures(2026))), ["open", "one", "kind", "card"]);
    }
    /* 5. a kids profile: no hours, no channel, no kind of viewer */
    {
        const T = {}, S = screen(at(2026, 12, 25, 12), { kid: true, titles: T }); S.store["resume"] = {};
        for (let i = 1; i <= 8; i++) { T["k" + i] = { id: "k" + i, kind: "movie", title: "Kid " + i, year: 2010, tmdb: i, hidden: i > 6 }; S.store.resume["k" + i] = { item: "k" + i, pos: 6000, dur: 6000, done: true, at: at(2026, 10, i, 17) }; }
        const F = S.Y._tally(S.Y._figures(2026));
        F.channel = { name: "News", min: 9000 };
        is("kids: titles", F.titles, 6); is("kids: scenes", S.Y._plan(F), ["open", "one", "five", "card"]);
    }
    /* 6. the season */
    {
        const Y = screen(at(2026, 6, 1)).Y;
        is("season", [at(2026, 12, 14, 23, 59), at(2026, 12, 15), at(2026, 12, 31, 23, 59), at(2027, 1, 1), at(2027, 1, 31, 23, 59), at(2027, 2, 1), at(2027, 7, 1)].map(Y._season), [0, 2026, 2026, 2026, 2026, 0, 0]);
    }
    /* 6b. offered on Home in its season, until that year was seen; a year seen before does not hide the next one */
    {
        const S = screen(at(2026, 12, 20)), off = () => S.Y.offered();
        is("offered", off(), true); S.TV.setPref("yearSeen", 2025); is("offered: last year's was seen", off(), true); S.TV.setPref("yearSeen", 2026); is("offered: seen", off(), false);
        S.TV.setPref("yearSeen", 0); S.set(at(2027, 2, 2)); is("offered: February", off(), false); S.set(at(2027, 1, 2)); S.TV.setPref("watchLog", false); is("offered: the profile notes nothing", off(), false);
    }
    /* 6c. the kind of viewer follows from the figures */
    {
        const Y = screen(at(2026, 12, 20)).Y, F = (o) => Object.assign({ list: [], hours: Array(24).fill(0), week: Array(7).fill(0), min: [0, 0, 0], minutes: 6000, covered: 6000, movies: 9, series: 2, eps: 9, genres: [], countries: [], people: [], old: 0, dated: 9, sure: 1 }, o);
        const h = (a) => { const l = Array(24).fill(0); Object.keys(a).forEach((k) => { l[k] = a[k]; }); return l; };
        is("kind: night", [Y._kind(F({ hours: h({ 20: 3000, 23: 1500, 0: 1000, 4: 500 }), week: [857, 857, 857, 857, 857, 857, 858] })).id, Y._kind(F({ hours: h({ 20: 3000, 23: 1500, 0: 1000, 4: 500 }) })).why], ["night", "50% of your time was after 23:00."]);
        is("kind: morning", Y._kind(F({ hours: h({ 7: 3000, 20: 3000 }) })).why, "50% of your time was between 5:00 and 9:00.");
        is("kind: hours not known", Y._kind(F({ hours: h({ 23: 900 }), covered: 900 })).id, "movies");
        is("kind: old films", Y._kind(F({ old: 8, dated: 9 })).why, "8 titles from before 1980."); is("kind: live", Y._kind(F({ min: [5400, 300, 300] })).id, "live");
    }
    /* 7. a log too big for its place: the titles watched most keep their name, the others are still counted for their year */
    {
        const S = screen(at(2027, 1, 2, 12));
        for (let i = 0; i < 330; i++) { const t = at(2027, 1, 3 + i, 19); S.set(t); watch(S, movie(1000 + i, "A movie with quite a long name, number " + i, 1990), t, i < 3 ? 200 - i : 60, "1"); S.set(t + 4 * 3600000); S.W._pack(); S.W.flush(); }
        const F = S.Y._figures(2027), log = JSON.stringify(S.store.watchlog).length;
        is("a big year: titles", F.movies, 330); is("a big year: the first three", F.list.slice(0, 3).map((t) => t.id), [1000, 1001, 1002]); is("a big year: minutes", F.minutes, 200 + 199 + 198 + 327 * 60);
        is("a big year: hours", F.hours.reduce((a, b) => a + b), F.minutes); is("a big year: its place", log < 17000, true);
        S.Y._tally(F); is("a big year: old films, among those counted only", [F.more.m > 0, F.old, F.dated], [true, 0, 330]);
    }
    /* 8. two screens at the same moment: once */
    {
        const S = screen(at(2026, 12, 20, 20)); watch(S, movie(1, "Together", 2000), at(2026, 12, 20, 20), 60, "1"); S.set(at(2026, 12, 20, 22)); S.W.flush();
        const w = S.store.watchlog, sid = Object.keys(w)[0]; w.zzzzzz = JSON.parse(JSON.stringify(w[sid]));
        const F = S.Y._figures(2026); is("two screens: minutes", [F.minutes, F.hours[20]], [60, 60]);
    }
    if (bad) console.error(zone + ": " + bad + " of " + n + " wrong"); else console.log("  " + zone + ": " + n + " figures right");
    process.exit(bad ? 1 : 0);
}
if (process.env.YEAR_ZONE) run();
else {
    const fails = ZONES.filter((z) => cp.spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: z, YEAR_ZONE: "1" }), stdio: "inherit" }).status !== 0);
    if (fails.length) { console.error("year-check: wrong in " + fails.join(", ")); process.exit(1); }
    console.log("year-check: right in " + ZONES.length + " time zones");
}
