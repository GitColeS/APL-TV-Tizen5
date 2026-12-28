/* ============================================================
   sportscal.js (2.5): the Sports calendar.
   Two questions only: "when do my teams play?" and "what is on that day,
   and on which channel?".
   - The month: numbers on an airy grid, and under a number one thing at
     most: the crest of the team yours plays (a ring once it is played:
     green, grey, red), or one to three dots (how busy your competitions
     are). Never a competition's logo.
   - The day beside it (a TV, a computer, a tablet, a phone sideways) or
     under it (a phone upright): your teams' matches, then a section per
     competition. It follows the focus, from what is known; the rest is
     read once the focus rests.
   - A line of crests over the month: one team at a time, its season only.
   - The next match, always written at the end of the title line.
   - A phone: the month folds into its week as the day's list goes up,
     and a swipe on it turns to the next one, the finger leading
     (js/sportstouch.js).
   What is read: each month once for all your competitions (js/sports.js
   month(), one request for twenty of them), your teams' schedules, and a
   day alone only for today, yesterday and the sports read day by day.
   The matches are js/sports.js' own objects (TV.sports.cal). ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, esc = TV.esc, K = TV.KEY, S = TV.sports.cal, snd = TV.sound, DAY = 86400000, MOST = 40, EASE = "ms cubic-bezier(0.2, 0.8, 0.2, 1)";
    // a list that scrolls by itself (a finger, a wheel); on a TV it is moved (transform)
    var NAT = !!(TV.NATIVE || TV.DESKTOP || TV.WEB);
    // zone: month, list, teams (the crests), top (the title line); at: the day (its midnight); who: one team or series, null: all
    var c = { open: false, el: null, at: 0, zone: "month", who: null, line: 0, act: false, topAt: 2, days: {}, got: {}, day: {}, sought: {}, fold: 0, rows: 6, mt: 0, dt: 0, ver: 0 };
    var g = {}, rows = [], pills = [], tops = [];                              // the sizes (layout), the day's lines, the crests, the title line's buttons

    function q(k) { return c.el.querySelector(".scal__" + k); }
    function all(e, k) { return [].slice.call(e.querySelectorAll(".scal__" + k)); }
    function mark(e, k, v) { e.classList.toggle("is-" + k, !!v); }
    function bit(k, html) { return "<span class='scal__" + k + "'>" + html + "</span>"; }
    function pic(u, k) { return "<i class='" + (k || "") + "' style='background-image:" + esc(u) + "'></i>"; }
    function write(e, html) { if (e._h !== html) { e._h = html; e.innerHTML = html; } }
    function shift(e, y) { e.style.transform = "translateY(" + y + "px)"; }
    function moving() { return !TV.pref("reduceMotion") && !TV.SMALL; }
    // a name in its own direction (a Latin one in an Arabic line, 67'); a score, the first side first in both directions
    function name(t) { return "<bdi" + (/[^\d\s:.+'-]/.test(t) ? "" : " dir='ltr'") + ">" + esc(String(t).trim()) + "</bdi>"; }
    function score(l, by) { return name(l[0]) + by + name(l[1]); }

    /* ---------- days ---------- */
    function midnight(t) { return new Date(t).setHours(0, 0, 0, 0); }
    function plus(t, n) { var d = new Date(t); return d.setDate(d.getDate() + n); }
    function firstOf(t, n) { var d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + (n || 0), 1).getTime(); }
    function ymOf(t) { var d = new Date(t); return String(d.getFullYear() * 100 + d.getMonth() + 1); }
    function today() { return S.dayStart(0); }
    function say(t, o) { try { return new Date(t).toLocaleDateString(TV.locale, o); } catch (e) { return ""; } }
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function when(t) { return cap(say(t, { weekday: "short" })) + " " + TV.hhmm(t); }
    function inRange(t) { return t >= firstOf(today(), -11) && t < firstOf(today(), 13); }
    // the week's first day where you live (the browser knows it, else Monday, Sunday in the United States and Brazil)
    var week0 = (function () {
        var l = String(global.navigator.language || ""), x = null;
        try { x = new global.Intl.Locale(l); x = x.getWeekInfo ? x.getWeekInfo() : x.weekInfo; } catch (e) {}
        return x && x.firstDay ? x.firstDay % 7 : /^(en-us|pt-br)/i.test(l) ? 0 : 1;
    })();
    function placeOf(t) { var n = (new Date(firstOf(t)).getDay() - week0 + 7) % 7 + new Date(t).getDate() - 1; return { col: n % 7, row: Math.floor(n / 7) }; }

    /* ---------- the matches, by day ---------- */
    function hush() { return !!TV.pref("spoilerFree"); }
    // a kids profile that has Sports: the scores and the times, no channel, nothing to watch, no reminder (js/profiles.js)
    function kid() { return !!(TV.profiles && TV.profiles.isKid()); }
    function bad(m) { return /CANCEL|POSTPONED|ABANDON/.test(m.status || ""); }
    function put(list, soft) {
        c.ver++;
        (list || []).forEach(function (x) {
            if (!S.wants(x)) return;
            var m = soft ? S.keepSoft(x) : S.keep(x), span = m.ev && m.ev.span, t = span ? midnight(m.ev.from) : m.start, n = 0, k;
            do { k = S.dayKey(t); (c.days[k] = c.days[k] || {})[m.id] = m; t = plus(t, 1); } while (span && t < m.ev.end && ++n < 20);          // a tournament: each of its days
        });
    }
    function each(fn) { Object.keys(c.days).some(function (d) { return Object.keys(c.days[d]).some(function (id) { return fn(c.days[d][id]); }); }); }
    function has(t, w) { return !!t && String(t.id) === String(w.id); }
    function plays(m, t) { return m.sport === t.s && (has(m.home, t) || has(m.away, t)); }
    function shows(m) { var w = c.who; return !w || (w.t ? plays(m, w.t) : m.lkey === w.l); }
    function yours(m) { return !!c.who || S.mine(m); }
    function of(t) {
        var k = S.dayKey(t), b = c.days[k] || {}, twins = false, out = Object.keys(b).map(function (id) { return b[id]; }).filter(function (m) {
            if (S.stale(m) || !shows(m) || !(m.ev && m.ev.span || S.dayKey(m.start) === k)) return false;          // (moved to another day since)
            twins = twins || m.src === "365" && S.mine(m);
            return true;
        });
        return (twins ? out.filter(function (m) { return !S.twin(m, out); }) : out).sort(S.byTime);
    }
    function stateOf(m) { return m.state === "in" ? 0 : m.state === "pre" ? 1 : 2; }
    function byState(a, b) { return stateOf(a) - stateOf(b) || S.byTime(a, b); }
    // the matches to come of the team shown (of all of yours) from that moment on; now: the ones in play too, first
    function ahead(after, most, now) {
        var seen = {}, k = c.ver + (c.who ? c.who.id : ""), up = [];
        if (c.upKey !== k) {                                                   // (gone through once for each arrival, not at each arrow)
            each(function (m) { if (!seen[m.id] && m.state !== "post" && shows(m) && yours(m) && S.alertable(m)) { seen[m.id] = 1; up.push(m); } });
            c.upKey = k; c.up = up.sort(S.byTime);
        }
        up = c.up.filter(function (m) { return !bad(m) && !S.stale(m) && (m.state === "in" ? now : m.state === "pre" && m.start >= after); });
        return (now ? up.sort(byState) : up).slice(0, most);
    }
    // your side of a match; won 2, drawn 1, lost 0, null: not played, or not told (Hide Scores)
    function side(m) { var w = c.who && c.who.t; return w ? (has(m.home, w) ? m.home : m.away) : S.fav(m.home, m.sport) ? m.home : S.fav(m.away, m.sport) ? m.away : null; }
    function outcome(m) {
        var a = side(m), b = a === m.home ? m.away : m.home, n;
        if (!a || m.state !== "post" || bad(m) || hush() || S.big(m)) return null;
        n = a.winner ? 1 : b.winner ? -1 : parseFloat(a.score) - parseFloat(b.score);
        return isNaN(n) ? null : n > 0 ? 2 : n < 0 ? 0 : 1;
    }
    function crest(t, m) { return S.bg(S.crest(t, m.sport), 80); }
    // what stands for a match in one picture: the team yours plays, the country of a race
    function face(m) { return !S.big(m) ? crest(side(m) === m.home ? m.away : m.home, m) : m.ev.ctry ? crest({ name: m.ev.ctry, logo: "" }, m) : ""; }
    function eventPic(m) { return face(m) || S.bg(S.logo(m.lkey), 80); }

    /* ---------- reading ---------- */
    function comps() {
        var out = [], seen = {};
        function take(sp, lg) { var k = sp.id + "/" + lg[0]; if (!seen[k] && S.shownSport(sp)) { seen[k] = 1; out.push({ sp: sp, lg: lg, k: k, day: !!sp.tsdb || !!(sp.all && sp.ev), far: S.is365(lg) }); } }
        S.sports.forEach(function (sp) { sp.leagues.forEach(function (lg) { if (S.follows(sp, lg)) take(sp, lg); }); });
        S.teamLeagues().concat(S.evLeagues()).forEach(function (x) { take(x.sp, x.lg); });
        return out;
    }
    // six at a time (two in Light Mode); alive(): false once you have moved on, and what was not asked yet is let go
    function pool(jobs, alive, done) {
        var i = 0, on = 0;
        (function next() {
            if (!c.open || !alive()) return;
            while (on < (TV.SMALL ? 2 : 6) && i < jobs.length) { on++; jobs[i++]().then(null, function () {}).then(function () { on--; next(); }); }
            if (!on) done();
        })();
    }
    function gather(p, then) { return p.then(function (l) { put(l); if (then) then(); soon(); }); }
    function askMonth(at) {
        var ym = ymOf(at), tok = ++c.mt, got = c.got[ym] = c.got[ym] || {}, now = Date.now(), jobs = [], part = [];
        function came(x) { return function () { got[x.k] = now; }; }
        function whole() { var l = part; part = []; if (l.length) jobs.push(function () { return Promise.all(l.map(function (x) { return gather(S.month(x.sp, x.lg, ym), came(x)).then(null, function () {}); })); }); }
        comps().forEach(function (x) {
            if (x.day || now - (got[x.k] || 0) < 600000) return;
            if (x.far) jobs.push(function () { return gather(S.range365(x.sp, x.lg, firstOf(at), firstOf(at, 1)), came(x)); });
            else if (part.push(x) === 20) whole();
        });
        whole();
        pool(jobs, function () { return tok === c.mt; }, function () { if (!got.all) { got.all = 1; soon(); } });
    }
    // the day the focus rests on: its scores (today, yesterday), the sports read day by day, the night before the month's first day
    var NIGHTS = { basketball: 1, hockey: 1, football: 1, baseball: 1 };
    function askDay(t) {
        var k = S.dayKey(t), near = t === today() || t === plus(today(), -1), jobs = [], tok = ++c.dt, on = {}, seen = {};
        if (Date.now() - (c.day[k] || 0) < (near ? 60000 : 1800000)) return;
        of(t).forEach(function (m) { on[m.lkey] = 1; });
        comps().forEach(function (x) {
            var one = x.sp.all && x.sp.ev;
            if (!x.day && !(near && on[x.k]) && !(NIGHTS[x.sp.id] && new Date(t).getDate() === 1)) return;
            if (x.far) { jobs.push(function () { return gather(S.range365(x.sp, x.lg, t, plus(t, 1))); }); return; }
            S.days(t, plus(t, 1)).forEach(function (d) {
                var id = (one ? x.sp.id : x.k) + d;
                if (!seen[id]) jobs.push(function () { return gather(S.league(x.sp, one ? null : x.lg, d)); });
                seen[id] = 1;
            });
        });
        pool(jobs, function () { return tok === c.dt; }, function () { c.day[k] = Date.now(); });
    }
    // nothing known ahead of a team without a schedule, of a series between two seasons: its competition, month after month
    function seek() {
        var w = c.who, n = 0, x;
        if (!w || c.sought[w.id] || ahead(Date.now(), 1).length) return;
        c.sought[w.id] = 1;
        x = comps().filter(function (y) { return y.k === (w.l || w.t.l) && !y.day && !y.far; })[0];
        (function next() {
            if (x && ++n < 12 && c.who === w && c.open && !ahead(Date.now(), 1).length) S.month(x.sp, x.lg, ymOf(firstOf(today(), n))).then(function (l) { put(l); soon(); next(); }, function () {});
        })();
    }
    function ask() { if (c.open) { askMonth(c.at); askDay(c.at); } }
    var rest = TV.debounce(ask, 350);
    var soon = TV.debounce(function () { TV.calm(function () { if (c.open) refresh(); }, 160); }, 120);
    function refresh() { all(c.pane, "d").forEach(function (e) { write(e, inCell(+e.getAttribute("data-d"))); }); drawTop(); drawDay(); drawMore(); seek(); tint(); }

    /* ---------- the sizes ---------- */
    function layout() {
        var r = c.el, W = r.clientWidth, H = r.clientHeight, ph = TV.PORTRAIT, wide = ph && TV.WIDE, s = ph ? TV.safe : { top: 38, right: 66, bottom: 26, left: 66 }, L = 30 + s.left, R = 30 + s.right, bottom = s.bottom + 14, y = s.top + (wide ? 14 : 10), gap = ph ? 56 : 84, w = 0, i;
        var x = document.createElement("canvas").getContext("2d");
        function px(k, n) { r.style.setProperty("--" + k, Math.round(n) + "px"); }
        g.side = !ph || W >= 1200;
        g.mw = Math.round(g.side ? (W - L - R - gap) * (ph ? 0.52 : 0.55) : W - L - R);
        px("l", L); px("r", R); px("tl", L + (wide ? 70 : ph ? 88 : 0)); px("mw", g.mw); px("dl", g.side ? L + g.mw + gap : 0);
        px("y0", y); y += wide ? 86 : 98; px("y1", y); y += wide ? 74 : 92; px("y2", y); y += 32; px("y3", y);
        g.ch = Math.floor(g.side ? Math.min(Math.max(116, g.mw / 7 * 1.06), (H - y - bottom) / 6) : TV.clamp(H * 0.069, 104, 114));
        i = g.ch < (ph ? 96 : 116);                                             // (a phone sideways: the crest beside its number)
        px("ch", g.ch); px("ca", i ? 36 : TV.clamp(g.ch - (ph ? 64 : 72), 36, 50)); px("cw", i ? 34 : TV.clamp(g.ch - (ph ? 82 : 88), 30, 42));
        px("py", g.side ? 0 : y + g.ch + 12);                                   // under the month: as tall as when it is folded, its place a move
        // a tablet upright: room under the month for what comes next
        px("ym", y + 6 * g.ch + 40); g.more = g.side ? Math.floor((H - y - 6 * g.ch - bottom - 100) / 144) : 0;
        mark(r, "side", g.side); mark(r, "under", !g.side); mark(r, "low", i); mark(r, "tall", g.more > 0);
        // the column of the times: as wide as your language's longest "Wed 20:45"
        x.font = "600 24px " + getComputedStyle(r).fontFamily;
        for (i = 1; i < 8; i++) w = Math.max(w, x.measureText(when(new Date(2026, 1, i, 22, 58))).width);
        px("hw", Math.max(132, w + 18));
    }

    /* ---------- the month ---------- */
    // some matches, many, a big day: beside the busiest day of that month (three competitions followed or a hundred)
    function dots(n, t) {
        var k = c.ver + ymOf(t) + (c.who ? c.who.id : ""), d = firstOf(t), top = 10;
        if (!n) return "";
        if (c.topKey !== k) { for (; ymOf(d) === ymOf(t); d = plus(d, 1)) top = Math.max(top, of(d).length); c.topKey = k; c.top = top; }
        return "<u class='scal__o'>" + (n > c.top * 0.33 ? "<s></s>" : "") + (n > c.top * 0.66 ? "<s></s>" : "") + "<s></s></u>";
    }
    // your teams in the order you chose them: under a day, the match of the first one
    function rankOf(m) { var n = 99; ((S.chosen() || {}).teams || []).forEach(function (t, i) { if (n === 99 && plays(m, t)) n = i; }); return n; }
    function inCell(t) {
        var l = of(t).filter(function (m) { return !bad(m); }), m = l.filter(yours).sort(function (a, b) { return S.alertable(b) - S.alertable(a) || rankOf(a) - rankOf(b) || S.byTime(a, b); })[0];
        var h = "<b>" + new Date(t).getDate() + "</b>", f = m && face(m), o, k, two;
        if (!f) return h + dots(l.length, t);
        o = outcome(m); k = o === null ? "" : ["is-lost", "is-drawn", "is-won"][o];
        h += pic(f, "scal__c " + k);
        if (!c.who) return h;
        two = S.sides(m);
        // ("Home" alone is the tab's name, translated so)
        return h + "<em class='" + k + "'>" + (S.big(m) ? (S.alertable(m) ? esc(S.title(m)) : "") : k ? score([two[0].score, two[1].score], "-") : esc(side(m) !== m.home ? T("Away") : TV.lang === "en" ? "Home" : T("At home"))) + "</em>";
    }
    function pane(t) {
        var p = TV.el("div", "scal__pane"), inn = TV.el("div", "scal__in", "<div class='scal__cur'></div>"), d = firstOf(t), now = today(), row = -1, at, wk, e;
        for (; ymOf(d) === ymOf(t); d = plus(d, 1)) {
            at = placeOf(d);
            if (at.row !== row) { row = at.row; wk = TV.el("div", "scal__wk"); wk.style.top = row * g.ch + "px"; inn.appendChild(wk); }
            e = TV.el("div", "scal__d" + (d === now ? " is-today" : d < now ? " is-past" : ""));
            e.setAttribute("data-d", d); TV.start(e, at.col * 100 / 7 + "%"); write(e, inCell(d)); wk.appendChild(e);
        }
        p.appendChild(inn);
        return p;
    }
    // the white square on a day of that month
    function point(p, t) {
        var at = placeOf(t), cur = p.querySelector(".scal__cur"), lit = c.zone === "month" || TV.PORTRAIT;          // (always on a phone: no focus there)
        all(p, "d").forEach(function (e) { var on = +e.getAttribute("data-d") === t; mark(e, "on", on); mark(e, "focused", on && lit); });
        cur.style.transform = "translate(" + (TV.RTL ? -1 : 1) * at.col * 100 + "%," + at.row * 100 + "%)"; mark(cur, "lit", lit);
    }
    function drawMonth(dir) {
        var box = q("month"), first = firstOf(c.at), part = c.fold / foldMax();
        c.rows = placeOf(plus(firstOf(first, 1), -1)).row + 1;
        c.pane = pane(first);
        if (dir && moving()) mark(c.pane, dir > 0 ? "next" : "prev", 1);
        box.innerHTML = ""; box.appendChild(c.pane);
        q("t").innerHTML = TV.lang === "zh" ? "<span>" + new Date(first).getFullYear() + "年</span><b>" + (new Date(first).getMonth() + 1) + "月</b>" : "<b>" + esc(cap(say(first, { month: "long" }))) + "</b> <span>" + new Date(first).getFullYear() + "</span>";
        setFold(part * foldMax());
        fit(); paint();
    }
    function paint() {
        point(c.pane, c.at);
        pills.forEach(function (x) { var on = same(x.w); mark(x.e, "on", on); mark(x.e, "focused", on && c.zone === "teams"); });
        all(c.el, "a").forEach(function (e) { mark(e, "focused", c.zone === "top" && tops[c.topAt] === e); });
        rows.forEach(function (x, j) { var on = c.zone === "list" && j === c.line; mark(x.e, "focused", on && !c.act); mark(x.e, "near", on && c.act); if (x.b) mark(x.b, "focused", on && c.act); });
    }
    function same(w) { return (w && w.id) === (c.who && c.who.id); }

    /* ---------- the title line: the month, and the next match in words ---------- */
    function drawTop() {
        var m = ahead(Date.now(), 1, true)[0], e = q("next"), two, sc, live, n;
        if (m) {
            two = S.sides(m); sc = scoresOf(m); live = m.state === "in"; n = (midnight(m.start) - today()) / DAY;
            write(e, bit("cc", S.big(m) ? pic(eventPic(m)) : pic(crest(two[0], m)) + pic(crest(two[1], m))) + bit("nt", "<span class='" + (live ? "is-live" : "") + "'>" + esc(live ? T("Live Now") : T("Next Match")) + "</span><b>" +
                (live && sc ? score(sc, " - ") + " \u00b7 " + name(S.status(m).text) : esc(cap(TV.PORTRAIT && (n < 0 || n > 1.1) ? say(m.start, { day: "numeric", month: "short" }) : S.dayLabel(m.start)) + ", " + TV.hhmm(m.start))) + "</b>"));
        }
        c.next = m; mark(e, "none", !m);
        fit();
        tops = all(c.el, "a").filter(function (x) { return x !== e || m; });
        c.topAt = Math.min(c.topAt, tops.length - 1);
    }
    // a long month ("Październik 2026") and a small phone: the crests go first, then the year
    function fit() { var e = q("top"); mark(e, "tight"); mark(e, "tighter"); mark(e, "tight", e.scrollWidth > e.clientWidth); mark(e, "tighter", e.scrollWidth > e.clientWidth); }

    /* ---------- one team at a time ---------- */
    function people() {
        var f = S.chosen() || { teams: [], leagues: [] }, FIELD = /^(racing|golf)$/, out = [{ w: null, name: T("All") }], seen = {};
        f.teams.forEach(function (t) { if (S.sportOf(t.s) && !FIELD.test(t.s)) out.push({ w: { id: t.s + ":" + t.id, t: t }, name: S.shown({ name: t.n }, false), logo: S.crest({ name: t.n, logo: t.logo }, t.s) }); });
        f.teams.filter(function (t) { return FIELD.test(t.s) && t.l; }).map(function (t) { return t.l; }).concat(f.leagues).forEach(function (k) {
            var sp = S.sportOf(k.split("/")[0]), lg = sp && sp.ev && S.shownSport(sp) && sp.leagues.filter(function (x) { return sp.id + "/" + x[0] === k; })[0];
            if (lg && !seen[k]) { seen[k] = 1; out.push({ w: { id: k, l: k }, name: T(lg[1]), logo: S.logo(k) }); }
        });
        return out.length > 1 ? out : [{ w: { id: "add" }, name: T("Follow a Team") }];
    }
    function drawTeams() {
        var box = q("pin");
        box.innerHTML = "";
        pills = people().map(function (x, i) {
            var e = TV.el("div", "scal__p" + (x.logo ? "" : " is-text"), (x.logo ? pic(S.bg(x.logo, 100)) : x.w && x.w.id === "add" ? TV.icon("star", 26) : "") + "<span>" + name(x.name) + "</span>");
            e.setAttribute("data-p", i); box.appendChild(e);
            return { w: x.w, e: e };
        });
        if (!pills.some(function (x) { return same(x.w); })) c.who = null;
    }
    function reveal() {
        var box = q("teams"), inn = box.firstChild, x = pills.filter(function (p) { return same(p.w); })[0], w = box.clientWidth, over, at = 0;
        mark(box, "over");
        over = inn.scrollWidth - w; mark(box, "over", over > 0);
        if (x && over > 0) at = TV.clamp(x.e.offsetLeft + x.e.offsetWidth / 2 - w / 2, 0, over);
        // the line starts on a whole crest, never in the middle of one
        if (at) pills.some(function (p) { var l = p.e.offsetLeft - 12; if (l < at - 1) return false; at = l; return true; });
        if (NAT) box.scrollLeft = TV.RTL ? -at : at; else inn.style.transform = TV.tx(-at, inn);
    }
    function choose(w) {
        if (w && w.id === "add") { S.setup(); return; }
        if (same(w)) return;
        c.who = w; c.line = 0; c.act = false;
        mark(c.el, "who", w);
        refresh(); reveal();
    }
    // the light behind takes the colour of the team, softly
    function tint() {
        var w = c.who && c.who.t, k = "", e = q("tint");
        if (w) each(function (m) { if (plays(m, w)) k = S.kit(has(m.home, w) ? m.home : m.away); return !!k; });
        if (k) e.style.backgroundImage = "radial-gradient(80% 90% at " + (TV.RTL ? 88 : 12) + "% 0%, " + S.rgba(k, 0.5) + " 0%, " + S.rgba(k, 0) + " 72%)";
        mark(e, "on", k);
    }

    /* ---------- the day ---------- */
    function scoresOf(m) { return m.state === "pre" || bad(m) || hush() || S.big(m) ? null : S.sides(m).map(function (t) { return String(t.score || 0); }); }
    function timeOf(m) {
        var t = S.status(m).text;
        return m.state === "in" ? bit("h is-live", name(hush() || t.length > 7 ? T("LIVE") : t)) : bit("h" + (m.state === "post" ? " is-done" : ""), esc(TV.hhmm(m.start)));
    }
    function button(m) {
        var live = m.state === "in" && !kid() && S.chans(m).length;
        return live || remind(m).length ? "<span class='scal__b " + (live ? "is-play" : belled(m) ? "is-set" : "") + "' data-b='1'>" + TV.icon(live ? "play" : "bell", 27) + "</span>" : "";
    }
    // where it is shown, or what happened to it
    function endOf(m) { return bad(m) ? S.status(m).text : m.state === "post" ? (hush() || S.big(m) ? T("Final") : "") : kid() ? "" : S.tv(m); }
    // yours: a crest and a name on two lines, then its channel and its competition. dated: a match of another day, its date with its time
    function big(m, dated) {
        var ev = S.big(m), two = S.sides(m), sc = scoresOf(m), tv = endOf(m), won = m.state === "post" && sc && (two[0].winner || two[1].winner);
        function line(t, i) { return bit("l" + (won && !t.winner ? " is-less" : ""), pic(crest(t, m)) + "<b>" + name(S.shown(t, false)) + "</b>" + (sc ? "<u>" + esc(sc[i]) + "</u>" : "")); }
        return (dated ? bit("h", "<b>" + esc(say(m.start, { day: "numeric", month: "short" })) + "</b><span>" + esc(when(m.start)) + "</span>") : timeOf(m)) +
            bit("two", (ev ? bit("l", pic(eventPic(m)) + "<b>" + name(m.ev.short) + "</b>") + bit("l is-less", "<i></i><b>" + esc(S.title(m)) + "</b>") : line(two[0], 0) + line(two[1], 1)) +
                bit("w", (tv ? "<b>" + name(tv) + "</b> \u00b7 " : "") + name(T(m.league[1]))));
    }
    function small(m, tv) {
        var sc = scoresOf(m), e = endOf(m);
        return timeOf(m) + bit("one", (!S.big(m) ? S.sides(m).map(function (t) { return S.shown(t, false); }) : m.ev.kind === "card" ? [m.ev.name] : [m.ev.short, S.title(m)]).map(name).join(" <s>-</s> ")) +
            (sc ? bit("s", "<b>" + esc(sc[0]) + "</b><s>-</s><b>" + esc(sc[1]) + "</b>") : e && e !== tv ? bit("e", name(e)) : "");
    }
    function count(t, l, ready) {
        var my = l.filter(yours).length, n = l.length - my, out = [], d = Math.round((t - today()) / DAY);
        if (Math.abs(d) < 2) out.push(S.dayLabel(t + DAY / 2));
        if (c.who) { if (l.length > 1) out.push(T("{n} matches", { n: l.length })); else if (d > 1) out.push(T("In {n} days", { n: d })); else if (l.length) out.push(T(l[0].league[1])); }
        else {
            if (my) out.push(my > 1 ? T("{n} matches of yours", { n: my }) : T("1 match of yours"));
            if (n && ready) out.push(my ? (n > 1 ? T("{n} others", { n: n }) : T("1 other")) : n > 1 ? T("{n} matches", { n: n }) : T("1 match"));
        }
        return out.join(" \u00b7 ");
    }
    function head(logo, title, tv) { return "<div class='scal__g'>" + (logo ? pic(S.bg(logo, 64)) : "") + "<span>" + esc(title) + "</span>" + (tv ? "<em>" + name(tv) + "</em>" : "") + "</div>"; }
    function drawDay() {
        var t = c.at, id = t + (c.who ? c.who.id : ""), l = of(t).sort(byState), others = l.filter(function (m) { return !yours(m); }), ready = c.who || (c.got[ymOf(t)] || {}).all, h = "", acts = [], by = {}, left = MOST, i, next = [], was, fresh, list = q("list"), box;
        function row(k, m, html, cls) { h += "<div class='scal__r" + cls + "' data-r='" + (acts.push({ k: k, m: m }) - 1) + "'>" + html + "</div>"; }
        if (l.length > others.length && !c.who) h += head("", T("My Teams"));
        l.forEach(function (m) { if (yours(m)) { row("m", m, big(m) + button(m), " is-big"); left--; } else (by[m.lkey] = by[m.lkey] || []).push(m); });
        // then the competitions, the biggest first; a channel that shows all of one is said once, beside its name
        Object.keys(by).sort(function (a, b) { return S.rank(by[a][0]) - S.rank(by[b][0]); }).forEach(function (k) {
            var x = by[k].slice(0, Math.max(0, left)), tv = x[1] ? endOf(x[0]) : "";
            if (!x.every(function (m) { return m.state === "pre" && endOf(m) === tv; })) tv = "";
            left -= x.length;
            if (x[0]) h += head(S.logo(k), T(x[0].league[1]), tv);
            x.forEach(function (m) { row("m", m, small(m, tv), ""); });
        });
        if (!ready) for (i = 0; i < 5; i++) h += "<div class='scal__k'><i></i><b style='width:" + (38 + i * 17 % 30) + "%'></b></div>";
        else if (!l.length) h += "<div class='scal__none'>" + esc(c.who ? T("No match that day") : T("No matches in your competitions that day.")) + "</div>";
        // a quiet day: what comes next
        if (ready && l.length < 4 && !(g.more > 0 && l.length)) next = ahead(Math.max(Date.now(), plus(t, 1)), l.length ? 4 - l.length : c.who ? 5 : 3);
        if (next.length) h += head("", T("Coming Up"));
        next.forEach(function (m) { row("go", m, big(m, true), " is-big"); });
        if (others.length) row("all", null, "<span>" + esc(T("Show Everything in Sports")) + "</span>" + TV.icon("chevron", 24), " is-all");
        q("dt").textContent = S.longDay(t); q("dc").textContent = count(t, l, ready);
        if (c.sig !== id + h) {
            was = (rows[c.line] || {}).m; fresh = c.sigOf !== id; c.sig = id + h; c.sigOf = id;
            box = TV.el("div", "scal__rows" + (fresh && moving() && !TV.isHeld() ? " is-new" : ""), h);
            list.innerHTML = ""; list.appendChild(box);
            if (fresh) list.scrollTop = c.y = 0; else if (!NAT) shift(box, -c.y);
            rows = all(box, "r").map(function (e, j) { acts[j].e = e; acts[j].b = e.querySelector(".scal__b"); return acts[j]; });
            // the same match keeps the focus, wherever it is now
            if (fresh) c.line = 0; else rows.forEach(function (x, j) { if (was && x.m === was) c.line = j; });
            c.line = Math.max(0, Math.min(c.line, rows.length - 1));
            if (c.act && !(rows[c.line] || {}).b) c.act = false;
            if (c.zone === "list") { if (rows.length) inSight(); else c.zone = "month"; }
        }
        S.find(l.slice(0, MOST).concat(next, c.next || []));
        paint();
    }
    function drawMore() {
        c.more = g.more > 0 ? ahead(Date.now(), g.more) : [];
        write(q("more"), c.more.length ? head("", T("Coming Up")) + c.more.map(function (m, i) { return "<div class='scal__r is-big' data-n='" + i + "'>" + big(m, true) + "</div>"; }).join("") : "");
    }
    // the line with the focus: near the middle, the first ones and the last ones at the edges
    function inSight() {
        var e = rows[c.line].e, list = q("list"), box = list.firstChild, h = list.clientHeight;
        c.y = c.line ? Math.round(TV.clamp(e.offsetTop + e.offsetHeight / 2 - h * 0.45, 0, Math.max(0, box.offsetHeight - h))) : 0;
        if (!NAT) shift(box, -c.y); else if (list.scrollTo) list.scrollTo({ top: c.y, behavior: moving() ? "smooth" : "auto" }); else list.scrollTop = c.y;
    }

    /* ---------- moves ---------- */
    function goTo(t, dir) {
        if (!inRange(t)) { snd.edge(); return false; }
        var other = ymOf(t) !== ymOf(c.at);
        c.at = t; c.line = 0; c.act = false;
        if (other) drawMonth(dir); else { paint(); setFold(c.fold, true); }
        if (TV.isHeld()) dayLater(); else { dayLater.cancel(); drawDay(); }
        rest();
        return true;
    }
    var dayLater = TV.debounce(function () { if (c.open) drawDay(); }, 140);
    // the month before or after: on today, else on its first day
    function beside(n) { var f = firstOf(c.at, n); return ymOf(f) === ymOf(today()) ? today() : f; }
    function turn(n) { if (goTo(beside(n), n)) snd.tick(); }
    function toMatch(m) { var t = midnight(m.start); c.zone = "month"; snd.select(); goTo(t, t > c.at ? 1 : -1); }
    function press(x, btn) {
        if (!x) return;
        if (x.k === "go") { toMatch(x.m); return; }
        snd.select();
        if (x.k === "all") { close(); S.show(c.at); }
        else if (!btn) TV.sports.open(x.m);
        else if (x.m.state === "in") S.watch(x.m);
        else { remind(x.m).forEach(function (b) { b.run(); }); drawDay(); }
    }
    /* A reminder on the match: the ones of the guide (js/guide.js), at its kickoff, on the first channel that shows it */
    function belled(m) { return TV.reminders.list().filter(function (r) { return r.s === m.start && r.t === S.label(m); })[0]; }
    function remind(m) {
        var r = belled(m), ch = r ? TV.data.channel(r.id) : S.chans(m)[0];
        return !ch || kid() || m.state !== "pre" || bad(m) ? [] : TV.reminders.items(ch, [m.start, m.start + 7200000, S.label(m)]).slice(0, 1);
    }
    function to(zone, act) {
        if (zone === "list" && !rows.length) { snd.edge(); return; }
        if (zone === "top") c.topAt = tops.length - 1;
        c.zone = zone; c.act = !!act; snd.tick();
        if (zone === "list") inSight(); else if (zone === "teams") reveal();
        paint();
    }
    // n: -1 for Left and Up, 1 for Right and Down
    var ZONES = {
        month: function (code, n) {
            var p = placeOf(c.at);
            if (code === K.RIGHT && p.col === 6) to("list");
            else if (code === K.UP && !p.row) to("teams");
            else if (goTo(plus(c.at, code === K.LEFT || code === K.RIGHT ? n : 7 * n), n)) snd.tick();
        },
        list: function (code, n) {
            if (code === K.LEFT) to(c.act ? "list" : "month");
            else if (code === K.RIGHT) { if (rows[c.line].b && !c.act) to("list", true); else snd.edge(); }
            else if (rows[c.line + n]) { c.line += n; to("list", c.act && rows[c.line].b); }
            else snd.edge();
        },
        teams: function (code, n) {
            var at = 0;
            if (code === K.DOWN || code === K.UP) { to(n > 0 ? "month" : "top"); return; }
            pills.forEach(function (x, i) { if (same(x.w)) at = i + n; });
            if (pills[at]) { snd.tick(); choose(pills[at].w); } else snd.edge();
        },
        top: function (code, n) {
            if (code === K.DOWN) to("teams");
            else if (code === K.UP || !tops[c.topAt + n]) snd.edge();
            else { c.topAt += n; snd.tick(); paint(); }
        }
    };
    function topPress(e) { var a = e.getAttribute("data-a"); if (a !== "next") turn(+a); else if (c.next) toMatch(c.next); }
    var screen = {
        key: function (code) {
            if (TV.isBack(code)) { snd.back(); if (c.zone === "month" || TV.PORTRAIT) close(); else { c.zone = "month"; c.act = false; paint(); } }
            else if (code === K.CH_UP || code === K.PAGE_UP) turn(-1);
            else if (code === K.CH_DOWN || code === K.PAGE_DOWN) turn(1);
            else if (code >= K.LEFT && code <= K.DOWN) ZONES[c.zone](code, code === K.LEFT || code === K.UP ? -1 : 1);
        },
        ok: function () {
            if (c.zone === "top") topPress(tops[c.topAt]);
            else if (c.zone === "teams") { if (pills[0].w) S.setup(); else if (c.next) toMatch(c.next); else to("month"); }
            else if (c.zone === "list") press(rows[c.line], c.act);
            else if (rows[0] && rows[0].k === "go") toMatch(rows[0].m);
            else to("list");
        },
        canHold: function () { return c.zone === "list" && !!rows[c.line] && rows[c.line].k === "m"; },
        longOk: function () { S.menu(rows[c.line].m); },
        backPress: function () { close(); }
    };

    /* ---------- a phone: the month folded (js/sportstouch.js: the finger and the mouse) ---------- */
    function foldMax() { return Math.max(1, (c.rows - 1) * g.ch); }
    // the month folded by px: its weeks go up under the letters and fade until yours is alone, the day comes up over them
    function setFold(px, glide) {
        var p = q("day"), k = glide && moving() ? "300" + EASE : "0s";
        c.fold = g.side ? 0 : TV.clamp(px, 0, foldMax());
        p.style.transition = "transform " + k;
        if (g.side) p.style.transform = ""; else shift(p, foldMax() - c.fold);
        foldPane(c.pane, placeOf(c.at).row, k);
    }
    function foldPane(p, row, k) {
        var part = c.fold / foldMax();
        p.firstChild.style.transition = "transform " + k; shift(p.firstChild, -part * row * g.ch);
        all(p, "wk").forEach(function (e, i) { e.style.transition = "opacity " + k; e.style.opacity = i === row ? 1 : 1 - part; });
    }
    /* ---------- opened, closed ---------- */
    function build() {
        var r = c.el = TV.el("section", "scal"), nat = NAT ? " is-nat" : "", d = "<div class='scal__", w = "", i;
        for (i = 1; i < 8; i++) w += "<span>" + esc(say(new Date(2026, 1, i + week0), { weekday: "narrow" })) + "</span>";          // (1 February 2026 is a Sunday)
        r.id = "scal"; r.setAttribute("data-own-touch", ""); if (NAT) r.setAttribute("data-own-wheel", "");
        r.innerHTML = d + "tint'></div>" + d + "top'><h1 class='scal__t'></h1>" + bit("ab", [-1, 1].map(function (n) { return "<span class='scal__a scal__ar" + (n < 0 ? " is-back" : "") + "' data-a='" + n + "'>" + TV.icon("chevron", 28) + "</span>"; }).join("")) +
            d + "a scal__next' data-a='next'></div></div>" + d + "teams" + nat + "'>" + d + "pin'></div></div>" + d + "wd'>" + w + "</div>" + d + "month'></div>" + d + "more'></div>" +
            d + "day'><s class='scal__grab'></s><h2 class='scal__dt'></h2><p class='scal__dc'></p>" + d + "list" + nat + "'></div></div>";
        document.body.appendChild(r);
        // what js/sportstouch.js needs of this page
        TV.calHands(r, { c: c, g: g, q: q, pane: pane, point: point, paint: paint, drawMonth: drawMonth, foldMax: foldMax, setFold: setFold, foldPane: foldPane, goTo: goTo, turn: turn, beside: beside, plus: plus, placeOf: placeOf, inRange: inRange,
                         moving: moving, press: press, toMatch: toMatch, topPress: topPress, line: function (i) { return rows[i]; }, team: function (i) { choose(pills[i].w); }, close: close, NAT: NAT, EASE: EASE });
    }
    function draw() { c.sig = ""; layout(); drawMonth(0); drawTop(); drawDay(); drawMore(); reveal(); }
    // from nothing known: opened, or other favourites chosen meanwhile
    function begin() {
        var f = JSON.stringify(S.chosen()) + (TV.profiles ? (TV.profiles.current() || {}).id : "");
        if (f !== c.favs) { c.favs = f; c.days = {}; c.got = {}; c.day = {}; c.sought = {}; c.who = null; }
        put(S.known(), true);
        drawTeams(); mark(c.el, "who", c.who); draw(); tint();
        S.evCheck().then(function () { if (c.open) { drawTeams(); paint(); reveal(); ask(); } });
        // your teams' schedules: their matches, and in which other competitions they play
        Promise.all((S.chosen() || { teams: [] }).teams.map(function (t) { return Promise.all([S.schedule(t), S.schedule(t, true)]).then(function (r) { put(r[0], true); put(r[1], true); soon(); }, function () {}); })).then(ask);
    }
    function open(t) {
        if (c.open) return;
        if (!c.el) build();
        c.open = true; c.at = midnight(t); c.zone = "month"; c.line = c.fold = 0; c.act = false; c.sigOf = "";
        mark(c.el, "open", 1);
        TV.pushNav(screen);
        begin();
    }
    function close() {
        if (!c.open) return;
        c.open = false;
        S.find([]);
        mark(c.el, "open");
        TV.popNav(screen);
        S.back();
    }
    // the screen turned, the window made another size
    function again() { if (c.open) draw(); }
    if (TV.turned) TV.turned(again);
    if (NAT) global.addEventListener("resize", TV.debounce(again, 200));
    TV.onPref(function (k) { if (k === "sportsFav" && c.open) begin(); });

    TV.sportsCal = { open: open, close: close, remind: remind, fresh: function () { if (c.open) soon(); } };
    if (TV.DEV) TV.sportsCal.debug = function () { return { c: c, g: g, rows: rows, goTo: goTo, choose: function (i) { choose(pills[i].w); }, fold: setFold }; };
})(window);
