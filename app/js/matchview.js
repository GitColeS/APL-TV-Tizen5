/* ============================================================
   matchview.js: (3.0, Supporter) Match View. While a match in play is on
   the channel, the picture goes to two thirds of the screen and the match
   is beside and under it: its moments, its lineups, its numbers, the other
   matches. The channel never stops.

   - The picture is the player's own, moved by TV.player.hold: a zap, a
     pause, another server open there too while it is held. On a TV it is
     BEHIND the page: the page has a hole at its very place (.mvw__hole),
     and both move together, step by step, when it opens and closes.
   - What it says comes from ESPN's page of the match, read every 25 s while
     it is open, never when it is closed.
   - Nothing before the picture: a channel late on the stadium (js/stadium.js)
     or behind live gets the match as it was then (asOf below). Hide Scores
     hides it until it is asked for, as on the match's page.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var EVERY = 25000, IN = 300, OUT = 200, KEEP_MOMENTS = 40;
    function cal() { return TV.sports && TV.sports.cal; }

    /* ---------- the match as ESPN gives it (nothing of the screen here: tools/matchview-check.js runs it alone) ----------
       read() gives { at, state, name, clock, per, score: [home, away], ev, ticks, stats, line, people }.
       ev, one a moment, in their order: { id, k, t: when it happened (ms, 0: not said), min, per, side: "h" | "a", who, also, sh, sa: the score after it, n: its points } */
    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function ms(v) { return Date.parse(v || "") || 0; }
    var SCORES = { goal: 1, pen: 1, og: 1, td: 1, fg: 1, sf: 1, pts: 1, "try": 1, conv: 1, dg: 1 };
    function kindOf(ty, scoring) {
        if (/own goal/i.test(ty)) return "og";
        if (/red card/i.test(ty)) return "red";             // ("Yellow Red Card": the second yellow)
        if (/yellow/i.test(ty)) return "yellow";
        if (/substitution/i.test(ty)) return "sub";
        if (/^halftime$/i.test(ty)) return "ht";
        if (/^end regular time$/i.test(ty)) return "end";
        if (/^try|penalty try/i.test(ty)) return "try";
        if (/^conversion/i.test(ty)) return "conv";
        if (/drop goal/i.test(ty)) return "dg";
        if (/^penalty/i.test(ty) && (scoring || /scored|goal/i.test(ty))) return "pen";
        if (scoring || /^goal/i.test(ty)) return "goal";
        return "";
    }
    function people(e) { return (e.participants || []).map(function (p) { return p.athlete ? p.athlete.displayName || "" : ""; }); }
    // the score a goal's own sentence says: "Goal! 1. FC Köln 2, Schalke 04 1. ..." (the home side is always first)
    function said(text) {
        var m = /(?:^|\. ?)(?:Goal! ?)?([^.!]*(?:\. [^.!]*?)?) (\d+), (.+?) (\d+)\./.exec(String(text || "").replace(/^Own Goal by [^.]*\. ?/i, ""));
        return m ? [+m[2], +m[4]] : null;
    }
    function read(j, m) {
        var hid = String(m.home.id), aid = String(m.away.id), comp = (j.header && j.header.competitions && j.header.competitions[0]) || {}, st = comp.status || {}, ty = st.type || {};
        var o = { at: Date.now(), state: ty.state || m.state, name: ty.name || m.status, clock: st.displayClock || "", per: +st.period || 0, score: null, ev: [], ticks: [], stats: [], line: null, people: null };
        var H = null, A = null, names = {};
        (comp.competitors || []).forEach(function (c) { if (String(c.id) === hid) H = c; else if (String(c.id) === aid) A = c; });
        if (H && A && o.state !== "pre") o.score = [num(H.score), num(A.score)];
        function side(t) { var id = t ? String(t.id) : ""; return id === hid ? "h" : id === aid ? "a" : ""; }
        // who is who, where a play says its players by number only
        ((j.boxscore && j.boxscore.players) || []).forEach(function (t) { (t.statistics || []).forEach(function (g) { (g.athletes || []).forEach(function (p) { if (p.athlete) names[p.athlete.id] = p.athlete.displayName || ""; }); }); });
        if ((j.keyEvents || []).length || m.sport === "soccer" || m.sport === "rugby") moments(o, (j.keyEvents || []).length ? j.keyEvents : comp.details || [], side);
        else if ((j.scoringPlays || []).length) drives(o, j, side);
        else plays(o, j.plays || [], side, names, m.sport);
        o.stats = stats(j, m, hid, aid);
        o.line = lineups(j, hid);
        o.people = players(j, m, hid);
        return o;
    }
    // football and rugby: every moment said by itself
    function moments(o, list, side) {
        var h = 0, a = 0;
        list.forEach(function (e, i) {
            var ty = (e.type && e.type.text) || "", k = e.redCard ? "red" : e.ownGoal ? "og" : e.penaltyKick ? "pen" : kindOf(ty, e.scoringPlay), who = people(e), s = side(e.team), after = null;
            if (!k) return;
            if (SCORES[k] && !e.shootout) {
                after = e.homeScore !== undefined ? [num(e.homeScore), num(e.awayScore)] : said(e.text);
                // an own goal: on the side that gains it
                if (after && k === "og") s = after[0] > h ? "h" : after[1] > a ? "a" : s;
                if (!after) after = s === "h" ? [h + 1, a] : [h, a + 1];
                h = after[0]; a = after[1];
            }
            o.ev.push({ id: String(e.id || i), k: k, t: ms(e.wallclock), min: (e.clock && e.clock.displayValue) || "", per: 0, side: s, who: who[0] || "", also: k === "sub" || k === "goal" ? who[1] || "" : "", sh: h, sa: a, so: !!e.shootout });
        });
    }
    // American football: each score, dated by the play of the drive it ends
    function drives(o, j, side) {
        var when = {};
        ((j.drives && j.drives.previous) || []).concat(j.drives && j.drives.current ? [j.drives.current] : []).forEach(function (d) { (d.plays || []).forEach(function (p) {
            when[p.id] = ms(p.wallclock);
            tick(o, p);
        }); });
        o.ticks.sort(function (a, b) { return a[0] - b[0]; });
        j.scoringPlays.forEach(function (p) {
            var ab = (p.type && p.type.abbreviation) || "", x = String(p.text || ""), n = /^(.+?) (?:-?\d+) (?:Yd|Yard)/i.exec(x) || /^([A-Z][^\d(]+?) (?:for|pass|recovered|return)/.exec(x);
            o.ev.push({ id: String(p.id), k: ab === "TD" ? "td" : ab === "FG" ? "fg" : ab === "SF" ? "sf" : "pts", t: when[p.id] || ms(p.wallclock), min: (p.clock && p.clock.displayValue) || "", per: (p.period && p.period.number) || 0,
                        side: side(p.team), who: n ? n[1] : "", also: "", sh: num(p.homeScore), sa: num(p.awayScore) });
        });
    }
    function tick(o, p) { var t = ms(p.wallclock); if (t) o.ticks.push([t, (p.period && p.period.number) || 0, (p.clock && p.clock.displayValue) || "", num(p.homeScore), num(p.awayScore)]); }
    // basketball, hockey, baseball: the plays that score
    function plays(o, list, side, names, sport) {
        list.slice(-160).forEach(function (p) { tick(o, p); });
        list.forEach(function (p, i) {
            if (!p.scoringPlay) return;
            var ps = p.participants || [], who = "", also = [], per = p.period || {};
            ps.forEach(function (x, n) {
                var name = (x.athlete && (x.athlete.displayName || names[x.athlete.id])) || "";
                if (x.type === "assister") also.push(name); else if (!who && (x.type === "scorer" || x.type === "batter" || (!x.type && !n))) who = name;
            });
            o.ev.push({ id: String(p.id || i), k: sport === "hockey" ? "goal" : "pts", t: ms(p.wallclock), min: (p.clock && p.clock.displayValue) || "", per: per.number || 0, half: per.type || "", side: side(p.team), who: who,
                        also: also.filter(Boolean).join(", "), sh: num(p.homeScore), sa: num(p.awayScore), n: num(p.scoreValue), so: /shootout/i.test((p.shotInfo && p.shotInfo.abbreviation) || "") });
        });
        o.ev = o.ev.slice(-KEEP_MOMENTS);
    }

    /* ---------- the numbers: ten at most, the ones a viewer reads ---------- */
    var ROWS = {
        soccer: [["possessionPct", "Possession", "%"], ["totalShots", "Shots"], ["shotsOnTarget", "Shots on Target"], ["wonCorners", "Corners"], ["passPct", "Pass Accuracy", "%"], ["totalPasses", "Passes"], ["foulsCommitted", "Fouls"], ["offsides", "Offsides"], ["saves", "Saves"], ["yellowCards", "Yellow Cards"]],
        basketball: [["fieldGoalPct", "Field Goals", "%"], ["threePointFieldGoalPct", "Three-Pointers", "%"], ["freeThrowPct", "Free Throws", "%"], ["totalRebounds", "Rebounds"], ["assists", "Assists"], ["steals", "Steals"], ["blocks", "Blocks"], ["turnovers", "Turnovers"], ["pointsInPaint", "Points in the Paint"], ["fastBreakPoints", "Fast Break Points"]],
        football: [["possessionTime", "Possession"], ["totalYards", "Total Yards"], ["netPassingYards", "Passing Yards"], ["rushingYards", "Rushing Yards"], ["firstDowns", "First Downs"], ["thirdDownEff", "Third Downs"], ["redZoneAttempts", "Red Zone"], ["totalPenaltiesYards", "Penalty Yards"], ["turnovers", "Turnovers"]],
        hockey: [["shotsTotal", "Shots"], ["hits", "Hits"], ["blockedShots", "Blocked Shots"], ["faceoffPercent", "Faceoffs Won", "%"], ["powerPlayGoals", "Power Play Goals"], ["penaltyMinutes", "Penalty Minutes"], ["takeaways", "Takeaways"], ["giveaways", "Giveaways"]],
        baseball: [["hits", "Base Hits"], ["homeRuns", "Home Runs"], ["walks", "Walks"], ["strikeouts", "Strikeouts"], ["runnersLeftOnBase", "Left on Base"], ["errors", "Errors"]]
    };
    // "31:20" is a time, "6-12" is six out of twelve
    function size(v) {
        var p = /^(\d+):(\d\d)$/.exec(v), q = /^(\d+)[-\/](\d+)$/.exec(v);
        return p ? +p[1] * 60 + +p[2] : q ? (+q[2] ? +q[1] / +q[2] : 0) : num(v);
    }
    function stats(j, m, hid, aid) {
        var bt = (j.boxscore && j.boxscore.teams) || [], by = {}, out = [], rows = ROWS[m.sport];
        if (bt.length !== 2) return out;
        bt.forEach(function (t) {
            var o = {};
            // baseball: the numbers are in groups (batting, pitching, fielding); batting's own "hits" first
            (t.statistics || []).forEach(function (s) { if (s.stats) s.stats.forEach(function (x) { if (o[x.name] === undefined && (s.name === "batting" || x.name === "errors")) o[x.name] = x; }); else if (o[s.name] === undefined) o[s.name] = s; });
            by[String(t.team && t.team.id)] = o;
        });
        var H = by[hid], A = by[aid];
        if (!H || !A) return out;
        // a sport without a list here: the first ones ESPN gives, by its own names
        if (!rows) rows = Object.keys(H).slice(0, 8).map(function (k) { return [k, H[k].label || H[k].displayName || k, "", true]; });
        rows.forEach(function (r) {
            var a = H[r[0]], b = A[r[0]], x, y;
            if (!a || !b || a.displayValue === undefined || b.displayValue === undefined) return;
            x = String(a.displayValue); y = String(b.displayValue);
            if (r[0] === "passPct" && num(x) <= 1 && num(y) <= 1) { x = String(Math.round(num(x) * 100)); y = String(Math.round(num(y) * 100)); }      // (0.84)
            if (r[0] === "totalPenaltiesYards") { x = x.replace(/^.*-/, ""); y = y.replace(/^.*-/, ""); }
            out.push({ n: r[1], own: !!r[3], h: x, a: y, u: r[2] || "", hv: size(x), av: size(y) });
        });
        return out.some(function (s) { return s.hv || s.av; }) ? out : [];        // not a page of zeros before the start
    }

    /* ---------- the lineups ----------
       Football: ESPN says the formation ("4-2-3-1") and each one's post ("CD-L"): how far up the field the post is, then
       how far to the side, and the eleven fall into the formation's lines. Anything that does not fit: a list. */
    function post(a) {
        var b = String(a || "").toUpperCase().split("-"), p = b[0], s = b[1];
        var far = p === "G" || p === "GK" ? 0 : /^(CD|LB|RB|SW|D|LWB|RWB|WB|CB)$/.test(p) ? 1 : /^DM$/.test(p) ? 2 : /^(CM|LM|RM|M)$/.test(p) ? 3 : /^AM$/.test(p) ? 4 : /^(F|CF|LF|RF|S|ST|LW|RW|W)$/.test(p) ? 5 : -1;
        var wide = /^(LB|LWB|LM|LF|LW)$/.test(p) ? -2 : /^(RB|RWB|RM|RF|RW)$/.test(p) ? 2 : s === "L" ? -1 : s === "R" ? 1 : 0;
        return far < 0 ? null : [far, wide];
    }
    function pitch(form, xi) {
        var lines = String(form || "").split("-").map(Number), sum = 0, ok = xi.length === 11 && lines.length > 1, out = [], i = 0;
        lines.forEach(function (n) { sum += n; if (!(n > 0 && n < 7)) ok = false; });
        if (!ok || sum !== 10) return null;
        var l = xi.map(function (p, n) { return { p: p, at: post(p.pos), n: n }; });
        if (l.some(function (x) { return !x.at; })) return null;
        l.sort(function (a, b) { return a.at[0] - b.at[0] || a.n - b.n; });
        if (l[0].at[0] !== 0 || l[1].at[0] === 0) return null;
        [1].concat(lines).forEach(function (n) {
            out.push(l.slice(i, i + n).sort(function (a, b) { return a.at[1] - b.at[1] || a.n - b.n; }).map(function (x) { return x.p; }));
            i += n;
        });
        return out;
    }
    function lineups(j, hid) {
        var out = {}, n = 0;
        (j.rosters || []).forEach(function (r) {
            var list = r.roster || [], s = String(r.team && r.team.id) === hid ? "h" : "a", go;
            if (list.length < 11) return;
            function p(x) { return { n: x.jersey || "", name: (x.athlete && (x.athlete.displayName || x.athlete.shortName)) || "", pos: (x.position && x.position.abbreviation) || "", inn: !!x.subbedIn }; }
            // rugby says no starter: they are the numbers up to 15
            go = list.some(function (x) { return x.starter; }) ? function (x) { return x.starter; } : function (x) { return +x.jersey > 0 && +x.jersey < 16; };
            var xi = list.filter(go).map(p), rows = pitch(r.formation, xi);
            if (!rows) xi.sort(function (a, b) { return a.n - b.n; });
            if (!xi.length) return;
            out[s] = { f: r.formation || "", rows: rows, xi: xi, bench: list.filter(function (x) { return !go(x); }).map(p) };
            n++;
        });
        return n === 2 ? out : null;
    }
    /* The players' own numbers, where a sport has them: [group, its columns, how to find a line of it] */
    var GROUPS = {
        basketball: [["", ["MIN", "PTS", "REB", "AST"], 0]],
        football: [["Passing", ["C/ATT", "YDS", "TD", "INT"], "passing"], ["Rushing", ["CAR", "YDS", "TD"], "rushing"], ["Receiving", ["REC", "YDS", "TD"], "receiving"]],
        hockey: [["", ["G", "A", "SOG", "TOI"], "forwards"], ["", ["G", "A", "SOG", "TOI"], "defenses"], ["Goalies", ["SV", "GA", "SV%"], "goalies"]],
        baseball: [["Batting", ["H-AB", "R", "RBI", "HR"], "batting"], ["Pitching", ["IP", "H", "ER", "K"], "pitching"]]
    };
    function players(j, m, hid) {
        var G = GROUPS[m.sport], out = { h: [], a: [] };
        if (!G) return null;
        ((j.boxscore && j.boxscore.players) || []).forEach(function (t) {
            var s = String(t.team && t.team.id) === hid ? "h" : "a", st = t.statistics || [];
            G.forEach(function (g) {
                var x = g[2] === 0 ? st[0] : st.filter(function (y) { return (y.name || y.type) === g[2]; })[0], at, rows;
                if (!x) return;
                at = g[1].map(function (c) { return (x.labels || x.names || []).indexOf(c); });
                rows = (x.athletes || []).filter(function (p) { return !p.didNotPlay && p.athlete && (p.stats || []).length; }).map(function (p) { return { name: p.athlete.displayName || "", v: at.map(function (i) { return i < 0 ? "" : String(p.stats[i] === undefined ? "" : p.stats[i]); }) }; });
                if (!rows.length) return;
                // hockey: its attack and its defense in one list
                if (!g[0] && out[s].length && out[s][out[s].length - 1].t === "") { out[s][out[s].length - 1].rows = out[s][out[s].length - 1].rows.concat(rows); return; }
                out[s].push({ t: g[0], c: g[1], rows: rows });
            });
        });
        return out.h.length && out.a.length ? out : null;
    }

    /* ---------- the match as it was when the picture was made ----------
       l: what was read, oldest first. d: how late the picture is (ms). -> { d: what may be said now, next: when more may be
       said (0: nothing is waiting) }.
       A reading older than the delay is safe. A newer one is too when each of its moments says when it happened and all are
       old enough: nothing took place since. Else its late moments are left out, the score is the one of the last moment that
       stays, and the numbers wait. A match whose moments say no time shows no score until its first reading is old enough. */
    function asOf(l, d, now) {
        var last = l[l.length - 1], x = now - d, base = null, next = 0, i;
        if (!last || !(d > 0)) return { d: last || null, next: 0 };
        for (i = 0; i < l.length; i++) if (l[i].at <= x) base = l[i]; else { next = l[i].at + d; break; }
        if (base === last) return { d: last, next: 0 };
        var dated = last.ev.every(function (e) { return e.t > 0; }), ticks = last.ticks.filter(function (t) { return t[0] <= x; }), tk = ticks[ticks.length - 1];
        if (dated && last.state === "in" && last.ev.every(function (e) { return e.t <= x; }) && ticks.length === last.ticks.length) return { d: last, next: 0 };
        var had = {}, o = {}, k, seen;
        for (k in last) o[k] = last[k];
        if (base) base.ev.forEach(function (e) { had[e.id] = 1; });
        o.ev = last.ev.filter(function (e) { if (e.t ? e.t <= x : had[e.id]) return true; if (e.t && (!next || e.t + d < next)) next = e.t + d; return false; });
        seen = o.ev.filter(function (e) { return SCORES[e.k]; }).pop();
        // the score of the last play the picture has shown, of its last goal, else of the last safe reading; 0-0 gives nothing away
        if (last.score) o.score = tk ? [tk[3], tk[4]] : dated && last.ev.length ? (seen ? [seen.sh, seen.sa] : [0, 0]) : base ? base.score : last.score[0] + last.score[1] ? null : [0, 0];
        if (tk && ticks.length !== last.ticks.length) { o.per = tk[1]; o.clock = tk[2]; o.name = "STATUS_IN_PROGRESS"; } else if (base) { o.per = base.per; o.clock = base.clock; o.name = base.name; }
        o.state = base ? base.state : last.state === "post" ? "in" : last.state;
        if (!base && last.state === "post" && !tk) { o.name = "STATUS_IN_PROGRESS"; o.clock = ""; }
        o.stats = base ? base.stats : [];
        o.people = base ? base.people : null;
        return { d: o, next: next };
    }
    // the tabs of a match: only those with something in them
    function sections(d, others) {
        var out = [];
        if (d && d.ev.some(function (e) { return e.k !== "end"; })) out.push("time");
        if (d && (d.line || d.people)) out.push("line");
        if (d && d.stats.length) out.push("stats");
        if (others) out.push("other");
        return out;
    }

    /* ---------- the places: the picture, the board under it, the panel beside it ----------
       In the page's own pixels, for a TV, a computer's window, a phone upright (one under the other) and lying down. */
    function places() {
        var F = (TV.player && TV.player.FULL) || [0, 0, 1920, 1080], W = F[2], H = F[3], s = TV.safe || { top: 0, right: 0, bottom: 0, left: 0 }, p, w, h, l, r, pw, foot, gap;
        if (TV.PORTRAIT && !TV.WIDE) {
            h = Math.round(W * 9 / 16);
            p = { W: W, H: H, up: true, pic: [0, s.top, W, h], board: [0, s.top + h, W, 150], panel: [24, s.top + h + 150, W - 48, H - s.top - h - 150], rad: 0 };
        } else {
            l = TV.WIDE ? Math.max(24, s.left) : 48; r = TV.WIDE ? Math.max(24, s.right) : 48;
            pw = TV.WIDE ? 470 : 540; foot = TV.WIDE ? 150 : 330; gap = TV.WIDE ? 26 : 36;
            var top = TV.WIDE ? Math.max(18, s.top) : 48;
            w = Math.min(W - l - r - gap - pw, Math.floor((H - top - foot) * 16 / 9));
            w -= w % 16; h = w * 9 / 16;
            p = { W: W, H: H, up: false, wide: !!TV.WIDE, pic: [l, top, w, h], board: [l, top + h, w, H - top - h], panel: [l + w + gap, top, W - l - w - gap - r, H - top - (TV.WIDE ? 0 : 36)], rad: TV.WIDE ? 16 : 22 };
        }
        // Arabic: the picture on the right, the panel on the left
        if (TV.RTL) ["pic", "board", "panel"].forEach(function (k) { p[k][0] = W - p[k][0] - p[k][2]; });
        return p;
    }
    function px(e, r) { e.style.left = r[0] + "px"; e.style.top = r[1] + "px"; e.style.width = r[2] + "px"; e.style.height = r[3] + "px"; }

    /* ---------- open ---------- */
    var v = null;          // the view open: { m, ch, tab, y, ... }
    function fan() { return !!(TV.supporter && TV.supporter()); }
    function kid() { return !!(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()); }
    function on() { return TV.pref("sportsTab") !== false && !kid() && !(TV.simple && TV.simple.on && TV.simple.on()); }
    function hidden() { return !!TV.pref("spoilerFree") && !(v && TV.sports.shown(v.m.id)); }
    function late() { var d = TV.stadium && TV.stadium.late ? TV.stadium.late() : null; return Math.max(0, d === null ? (TV.osd.lateBy ? TV.osd.lateBy() : 0) : d); }
    // the matches in play this channel shows: the one its guide names before those a network only may have
    var scouted = [];
    function here(ch) {
        var l = ch && on() && TV.sports && TV.sports.liveOn ? TV.sports.liveOn(ch) : [], had = {}, sure;
        if (!ch || !on() || !cal()) return [];
        // (a Sunday of twelve matches: js/sports.js looks for the channels of eight, the others are asked below)
        l.forEach(function (m) { had[m.id] = 1; });
        l = l.concat(scouted.concat(cal().known()).filter(function (m) { return !had[m.id] && (had[m.id] = 1) && m.state === "in" && cal().chans(m).some(function (c) { return c.id === ch.id; }); })).filter(function (m) { return !m.ev; });
        sure = l.filter(function (m) {
            var w = TV.sports.where(m.id), k, i;
            if (w) for (k in w.langs) for (i = 0; i < w.langs[k].length; i++) if (w.langs[k][i].ch.id === ch.id && w.langs[k][i].how !== "rights") return true;
            return false;
        });
        return sure.length ? sure : l;
    }
    // asked by the player's bar each time it is drawn: kept two seconds
    var memo = { id: "", at: 0, n: 0 };
    function offered() {
        var ch = TV.osd && TV.osd.current();
        if (!ch || v) return false;
        if (memo.id !== ch.id || Date.now() - memo.at > 2000) memo = { id: ch.id, at: Date.now(), n: here(ch).length };
        return memo.n > 0;
    }
    function ask() {
        var ch = TV.osd.current(), l = here(ch);
        if (!l.length) return;
        if (!fan()) { TV.becomeSupporter(T("Match View")); return; }
        // several matches a network may be showing here: you say which
        if (l.length > 1) TV.menu(T("Match View"), l.slice(0, 8).map(function (m) { return { label: cal().label(m), sub: T(m.league[1]), run: function () { start(m, true); } }; }));
        else start(l[0], true);
    }
    // the match's page (js/sports.js): the channel first, then the match beside it
    function fromPage(m, play) {
        if (!fan()) { TV.becomeSupporter(T("Match View")); return; }
        play();
        setTimeout(function () { if (TV.osd.isOpen() && !v) start(m, false); }, 60);
    }

    var root = null, hole, board, panel, tabsEl, body, inn, stateEl, glowA, glowB;
    function build() {
        root = el("div", "mvw");
        root.id = "mvw";
        root.setAttribute("data-own-touch", ""); root.setAttribute("data-own-wheel", "");
        hole = el("div", "mvw__hole"); stateEl = el("div", "mvw__state"); hole.appendChild(stateEl);
        glowA = el("i", "mvw__glow"); glowB = el("i", "mvw__glow");
        board = el("div", "mvw__board");
        panel = el("div", "mvw__panel"); tabsEl = el("div", "mvw__tabs"); body = el("div", "mvw__body"); inn = el("div", "mvw__in");
        body.appendChild(inn); panel.appendChild(tabsEl); panel.appendChild(body);
        [glowA, glowB, hole, board, panel].forEach(function (e) { root.appendChild(e); });
        document.body.appendChild(root);
        root.addEventListener("click", function (e) { if (v && TV.TOUCH) touched(e.target); });
        // (scrolled by a finger or a wheel, not by our own keys)
        body.addEventListener("scroll", function () { if (v && TV.TOUCH && Date.now() - TV.keyAt > 500) { v.y = body.scrollTop; edges(); } });
    }
    function put() {
        var g = v.g = places(), F = g.pic;
        root.classList.toggle("is-up", g.up); root.classList.toggle("is-low", !!g.wide);
        root.style.width = g.W + "px"; root.style.height = g.H + "px";
        px(hole, F); hole.style.borderRadius = g.rad + "px";
        px(board, g.board); px(panel, g.panel);
        // the two teams' light, under the picture and beside it: never on it
        px(glowA, g.up ? [0, g.H - 420, g.W, 420] : [0, F[1] + F[3], g.W, g.H - F[1] - F[3]]);
        px(glowB, g.up ? [0, 0, 0, 0] : TV.RTL ? [0, 0, F[0], F[1] + F[3]] : [F[0] + F[2], 0, g.W - F[0] - F[2], F[1] + F[3]]);
        var o = TV.$("osd") || document.querySelector(".osd");
        if (o) { px(o, F); o.style.right = o.style.bottom = "auto"; }
        v.y = 0; slide(0, true);
    }
    function osdBack() { var o = TV.$("osd") || document.querySelector(".osd"); if (o) ["left", "top", "width", "height", "right", "bottom"].forEach(function (k) { o.style[k] = ""; }); }

    /* From the whole screen to its place, and back: one curve for the picture and for the page around it. At each step the
       picture's rectangle is made of whole pixels, and the page is moved so that its hole is exactly there. A player that
       is slow to move its picture (more than two steps late) goes to the end at once: never a picture that lags. */
    var run = null;
    function lively() { return !TV.PHONE && !TV.LOW_RAM && !!(TV.motion && TV.motion.on && TV.motion.on()); }
    function step(k) {
        // (a computer's window of another shape: from the picture in it, not from its black bars)
        var P = v.g.pic, W = v.g.W, H = v.g.H, w = Math.min(W, H * 16 / 9), F = [(W - w) / 2, (H - w * 9 / 16) / 2, w], r = [0, 1, 2].map(function (i) { return Math.round(F[i] + (P[i] - F[i]) * k); }), s = r[2] / P[2];
        r.push(Math.round(P[3] * s));
        root.style.transform = k >= 1 ? "" : "translate(" + (r[0] - P[0] * s) + "px," + (r[1] - P[1] * s) + "px) scale(" + s + ")";
        TV.player.hold(k >= 1 ? P : r);
    }
    function move(from, to, time, done) {
        var t0 = 0, slow = 0;
        if (run) cancelAnimationFrame(run.id);
        var my = run = { id: 0 };
        root.classList.add("is-moving");
        step(from);
        function end() { run = null; root.classList.remove("is-moving"); step(to); done(); }
        (function frame() {
            my.id = requestAnimationFrame(function (now) {
                if (run !== my || !v) return;
                if (!t0) t0 = now;
                var t = Math.min(1, (now - t0) / time), at = Date.now();
                if (t >= 1 || slow > 1) { end(); return; }
                step(from + (to - from) * (1 - Math.pow(1 - t, 4)));          // cubic-bezier(0.25, 1, 0.5, 1), the app's own rest
                if (Date.now() - at > 24) slow++;
                frame();
            });
        })();
    }

    function start(m, glide) {
        if (v || !TV.osd.isOpen() || !TV.player.hold) return;
        if (!root) build();
        v = { m: m, ch: TV.osd.current(), tab: "", zone: "tabs", row: 0, y: 0, snaps: [], oth: [], told: {}, html: {}, fails: 0 };
        document.body.classList.add("has-mvw");
        if (TV.PHONE && TV.videoTurn) TV.videoTurn(false);          // the phone as it is held: upright, the match is under the picture
        root.classList.add("is-on");
        put(); draw();
        TV.pushNav(nav);
        v.beat = setInterval(beat, 500);
        load();
        if (glide && lively()) move(0, 1, IN, function () {}); else step(1);
        TV.log("match view: " + cal().label(m) + (late() ? ", " + Math.round(late() / 1000) + " s behind" : ""));
    }
    // the picture whole again. now: the player goes too, or another channel comes: at once
    function close(now) {
        if (v && v.off && now) v.gone();
        if (!v || v.off) return;
        var x = v;
        x.off = true; x.gone = gone;
        clearInterval(x.beat); clearTimeout(x.timer); clearTimeout(x.wait); clearTimeout(x.cheer);
        TV.popNav(nav);
        if (x.asked && cal()) cal().find([]);              // js/sports.js looks for these matches' channels no more
        function gone() {
            if (v !== x) return;
            if (run) { cancelAnimationFrame(run.id); run = null; root.classList.remove("is-moving"); }
            v = null;
            root.classList.remove("is-on"); root.style.transform = "";
            document.body.classList.remove("has-mvw");
            osdBack();
            TV.player.hold(null);
            if (TV.PHONE && TV.videoTurn && TV.osd.isOpen()) TV.videoTurn(true);
        }
        if (now || !lively()) gone(); else move(1, 0, OUT, gone);
    }

    /* ---------- what is read, while it is open ---------- */
    function url(m) { return cal().api + m.lkey + "/summary?event=" + encodeURIComponent(m.id.slice(m.id.indexOf(":") + 1)); }
    function hasPage(m) { var sp = cal().sportOf(m.sport); return m.src !== "365" && !(sp && sp.ev); }
    function load() {
        var x = v, m = v.m;
        clearTimeout(v.timer);
        if (TV.pageHidden && TV.pageHidden()) { again(); return; }
        function mine() { return v === x && !x.off && x.m === m; }
        function again() { if (mine()) x.timer = setTimeout(load, (TV.SMALL ? 40000 : EVERY) * Math.min(4, 1 + x.fails)); }
        (hasPage(m) ? cal().json(url(m), { timeout: 15000 }) : Promise.resolve(null)).then(function (j) {
            if (!mine()) return;
            x.fails = 0; x.asOnce = true;
            if (j) { x.snaps.push(read(j, m)); trim(x.snaps); }
        }, function (e) { if (mine()) { x.fails++; x.asOnce = true; TV.log("match view: " + e.message); } }).then(function () { if (!mine()) return; draw(); again(); });
        others(mine);
    }
    // only what the delay may still ask for
    function trim(l) { var x = Date.now() - late(), i = 0; while (i < l.length - 1 && l[i + 1].at <= x) i++; if (i) l.splice(0, i); if (l.length > 14) l.shift(); }

    /* The other matches: the same competition's around now; none there: the ones in play that Sports has read */
    function others(mine) {
        var C = cal(), m = v.m, x = v, now = Date.now(), sp = C.sportOf(m.sport), jobs;
        if (!sp) return;
        jobs = C.is365(m.league) ? [C.range365(sp, m.league, C.dayStart(0), C.dayStart(1))] : C.days(now - 5 * 3600000, now + 8 * 3600000).map(function (d) { return C.league(sp, sp.all ? null : m.league, d); });
        Promise.all(jobs.map(function (p) { return p.then(null, function () { return []; }); })).then(function (ls) {
            if (!mine()) return;
            var seen = {}, l = [];
            ls.forEach(function (a) { (a || []).forEach(function (o) {
                if (seen[o.id] || o.ev || o.lkey !== m.lkey || Math.abs(o.start - now) > 12 * 3600000 || /CANCEL|POSTPONED/.test(o.status)) return;
                seen[o.id] = 1;
                if (o.id === m.id) { if (!hasPage(m)) { x.m.state = o.state; x.m.status = o.status; x.m.clock = o.clock; x.m.home.score = o.home.score; x.m.away.score = o.away.score; } } else l.push(o);
            }); });
            if (!l.length) l = scouted.concat(C.known()).filter(function (o) { return !seen[o.id] && (seen[o.id] = 1) && o.state === "in" && !o.ev && o.id !== m.id; });
            l.sort(function (a, b) { return rank(a) - rank(b) || a.start - b.start; });
            l = l.slice(0, 24);
            x.oth.push({ at: Date.now(), l: l.map(brief) }); trim(x.oth);
            if (l.length && !x.asked) { x.asked = true; C.find(l); }
            draw();
        });
    }
    function rank(m) { return m.state === "in" ? 0 : m.state === "pre" ? 1 : 2; }
    function brief(m) { var L = TV.sports.look(m); return { m: m, id: m.id, n: L.shorts, c: L.crests, s: L.scores.map(function (s) { return String(s || "0"); }), st: L.st.text, live: !!L.st.live, pre: m.state === "pre" }; }
    function othersNow() {
        var l = v.oth, d = late(), x = Date.now() - d, i;
        if (!l.length) return null;
        for (i = l.length - 1; i >= 0; i--) if (l[i].at <= x) return { l: l[i].l, ok: true };
        return { l: l[0].l, ok: false };          // read less than the delay ago: the matches, not their scores yet
    }

    // twice a second: the channel, the player, a moment whose time has come
    function beat() {
        var ch = TV.osd.current(), l;
        if (!TV.osd.isOpen()) { close(true); return; }
        if (ch && v.ch && ch.id !== v.ch.id) {
            l = v.next && v.next.id === ch.id ? [v.next.m] : here(ch);
            v.next = null;
            if (!l.length) { close(); TV.osd.screenNav.key(TV.KEY.INFO); return; }          // the new channel has no match: whole, with its bar
            v.ch = ch; other(l[0]);
        }
        l = TV.player.state() === "PAUSED";
        if (l !== v.paused) { v.paused = l; stateEl.innerHTML = l ? TV.icon("pause", 58) : ""; }
        if (v.next2 && Date.now() >= v.next2) draw();
        else if (v.tab === "other" && ++v.n2 % 4 === 0) draw();          // their channels, found one by one
    }
    // another match, the view as it is
    function other(m) {
        if (m.id === v.m.id) return;
        clearTimeout(v.timer); clearTimeout(v.cheer);
        v.m = m; v.snaps = []; v.oth = []; v.told = {}; v.asOnce = false; v.asked = false; v.known = false; v.chose = false; v.zone = "tabs"; v.row = 0; v.tab = ""; v.html = {}; v.cheerFor = v.fresh = "";
        slide(0, true); draw(); load();
    }

    /* ---------- drawn ---------- */
    function lastName(n) {
        var w = String(n || "").split(" ");
        if (w.length > 2 && /^(de|da|di|do|dos|das|del|della|van|von|der|den|le|la|el|al|du|mac|mc|ten|ter|ben|bin|saint|st\.?)$/i.test(w[w.length - 2])) return w.slice(-2).join(" ");
        if (w.length > 1 && /^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w[w.length - 1])) return w.slice(-2).join(" ");
        return w[w.length - 1];
    }
    function rgb(c) { var n = parseInt(String(c || "").replace("#", ""), 16); return isNaN(n) ? [120, 128, 145] : [n >> 16 & 255, n >> 8 & 255, n & 255]; }
    function lum(c) { return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; }
    // a club's color that shows on a dark page: a navy is made lighter
    function lit(c) { var r = rgb(c), k = lum(r) < 74 ? (74 - lum(r)) / 200 + 0.12 : 0; return r.map(function (x) { return Math.round(x + (255 - x) * k); }); }
    function css(c, a) { return "rgba(" + c.join(",") + "," + a + ")"; }
    function bg(u) { return "style='background-image:" + esc(u) + "'"; }
    // a minute, a clock: never turned around in Arabic
    function ltr(t) { return /\d/.test(t) ? "<span class='mvw__ltr'>" + esc(t) + "</span>" : esc(t); }
    function dash() { return "<i class='mvw__dash'></i>"; }
    // where a moment is in the match: "67'", "Q3 4:12", "P2 4:41", an inning
    function whenOf(e, sport) {
        if (!e.per) return ltr(e.min);
        if (sport === "baseball") return esc(T("Inning {n}", { n: e.per }));
        var p = sport === "hockey" ? (e.per > 3 ? T("OT") : T("P{n}", { n: e.per })) : e.per > 4 ? T("OT") : T("Q{n}", { n: e.per });
        return esc(p) + "<br>" + ltr(e.min);
    }
    // the match as it may be said now, in the shape js/sports.js reads its status from
    function shownAs(d) {
        var c = {}, k, m = v.m;
        for (k in m) c[k] = m[k];
        if (d) { c.state = d.state; c.status = d.name; c.clock = d.clock; c.period = d.per; }
        return c;
    }
    function draw() {
        if (!v || v.off) return;
        var n = asOf(v.snaps, late(), Date.now()), d = n.d, L = TV.sports.look(shownAs(d)), oth = othersNow(), hide = hidden(), tabs, sig, flip = L.flip, sc;
        v.next2 = n.next; v.d = d; v.L = L;
        // the score: ESPN's page, else its competition's board (365Scores has no page), never with a delay: that one is of now
        sc = d && d.score || (late() || (!d && hasPage(v.m)) || (d ? d.state : v.m.state) === "pre" ? null : [num(v.m.home.score), num(v.m.away.score)]);
        if (sc) sc = flip ? [sc[1], sc[0]] : sc.slice();
        v.sc = sc; v.cs = [lit(L.colors[0]), lit(L.colors[1])];
        cheer(d);
        drawBoard(L, sc, hide, d);
        // (the match's own page first: never the other matches shown for a second because their board was quicker)
        tabs = v.asOnce ? sections(d, !!(oth && oth.l.length)) : [];
        if (tabs.indexOf(v.tab) < 0 || (!v.chose && tabs[0] !== v.tab)) { v.tab = tabs[0] || ""; v.zone = "tabs"; v.y = 0; slide(0, true); }
        v.tabs = tabs;
        drawTabs();
        sig = v.tab === "time" ? (hide ? ask2() : timeline(d)) : v.tab === "line" ? (d.line ? field(d, hide) : table(d.people, hide)) : v.tab === "stats" ? (hide ? ask2() : numbers(d.stats)) : v.tab === "other" ? list(oth) :
            v.asOnce && !tabs.length ? "<div class='mvw__note'>" + esc(T("Nothing more about this match yet.")) + "</div>" : "<div class='mvw__wait'><i class='osd__spin'></i></div>";
        if (sig !== v.html.body) { v.html.body = sig; inn.innerHTML = sig; v.was = v.tab; slide(v.y, true); }
        focus();
    }
    // a goal since the last look: the score answers, then its row comes in
    function cheer(d) {
        var l = d ? d.ev.filter(function (e) { return SCORES[e.k]; }) : [], e = l[l.length - 1], first = !v.known;
        if (!d) return;
        v.known = true;
        if (e && !v.told[e.id] && !first) {
            v.fresh = e.id; v.cheerFor = e.side; v.cheerWord = /^(soccer|hockey)$/.test(v.m.sport) ? T("Goal!") : "";
            clearTimeout(v.cheer);
            v.cheer = setTimeout(function () { v.cheerFor = v.fresh = ""; draw(); }, 6000);
        }
        l.forEach(function (x) { v.told[x.id] = 1; });
    }
    function drawBoard(L, sc, hide, d) {
        var two = L.flip ? ["a", "h"] : ["h", "a"], cheers = hide ? "" : v.cheerFor, h, big = sc && Math.max(String(sc[0]).length, String(sc[1]).length) > 2;
        function team(i) {
            var by = !hide && d ? scorers(d, two[i]) : "";
            return "<div class='mvw__team is-" + (i ? "r" : "l") + "'><i class='mvw__crest" + (cheers === two[i] ? " is-up" : "") + "' " + bg(L.crests[i]) + "></i><div class='mvw__name'><b>" + esc(v.g.up || v.g.wide ? L.shorts[i] : L.names[i]) + "</b>" + (by ? "<small>" + by + "</small>" : "") + "</div></div>";
        }
        function digit(i) { return "<b class='" + (hide ? "is-hid" : "") + (cheers === two[i] ? " is-up" : "") + "'>" + (sc && !hide ? esc(String(sc[i])) : "") + "</b>"; }          // (hidden: not even written, a big number blurred can still be read)
        h = "<div class='mvw__comp'>" + esc(L.league) + "</div><div class='mvw__row'>" + team(0) + "<div class='mvw__mid'><div class='mvw__score" + (big ? " is-big" : "") + "'>" + (sc ? digit(0) + dash() + digit(1) : dash()) + "</div>" +
            "<div class='mvw__min" + (L.st.live ? " is-live" : "") + (cheers && v.cheerWord ? " is-goal" : "") + "'>" + ltr(cheers && v.cheerWord ? v.cheerWord : L.st.text) + "</div></div>" + team(1) + "</div>";
        if (h !== v.html.board) { v.html.board = h; board.innerHTML = h; }
        h = L.colors.join();
        if (h !== v.html.glow) {
            v.html.glow = h;
            var a = css(v.cs[TV.RTL ? 1 : 0], 0.3), b = css(v.cs[TV.RTL ? 0 : 1], 0.26);
            // (written for left to right: these are the screen's own sides)
            glowA.style.backgroundImage = "radial-gradient(56% 100% at 0% 100%, " + a + " 0%, rgba(7,8,13,0) 100%), radial-gradient(56% 100% at 100% 100%, " + b + " 0%, rgba(7,8,13,0) 100%)";
            glowB.style.backgroundImage = "radial-gradient(100% 46% at " + (TV.RTL ? 0 : 100) + "% 0%, " + css(v.cs[1], 0.16) + " 0%, rgba(7,8,13,0) 100%)";
        }
    }
    // under each name, who scored: football and hockey only (a basketball game has a hundred of them)
    function scorers(d, side) {
        var by = {}, order = [];
        if (v.g.up || v.g.wide || !/^(soccer|hockey)$/.test(v.m.sport)) return "";
        d.ev.forEach(function (e) {
            if (!SCORES[e.k] || e.side !== side || e.so || !e.who) return;
            var n = lastName(e.who);
            if (!by[n]) { by[n] = []; order.push(n); }
            by[n].push((e.per ? T("P{n}", { n: e.per }) + " " : "") + e.min + (e.k === "pen" ? " " + T("(pen.)") : e.k === "og" ? " " + T("(o.g.)") : ""));
        });
        return order.slice(0, 3).map(function (n) { return "<span>" + esc(n + " " + by[n].join(", ")) + "</span>"; }).join("");
    }
    var TAB = { time: ["clock", "Timeline"], line: ["shirt", "Lineups"], stats: ["bars", "Stats"], other: ["grid", "Other Matches"] };
    function tabName(k) { return k === "line" && v.d && !v.d.line ? T("Players") : T(TAB[k][1]); }
    function drawTabs() {
        var h = v.tabs.map(function (k) { return "<div class='mvw__tab" + (k === v.tab ? " is-current" : "") + "' data-k='" + k + "' aria-label='" + esc(tabName(k)) + "'>" + TV.icon(TAB[k][0], 30) + (k === v.tab ? "<span>" + esc(tabName(k)) + "</span>" : "") + "</div>"; }).join("");
        if (h !== v.html.tabs) { v.html.tabs = h; tabsEl.innerHTML = h; }
    }
    function ask2() { return "<div class='mvw__ask'>" + TV.icon("eye", 54) + "<div class='btn mvw__f' data-act='show'>" + esc(T("Show the Score")) + "</div></div>"; }

    // the moments, the newest first
    function timeline(d) {
        var m = v.m, L = v.L, two = L.flip ? { a: 0, h: 1 } : { h: 0, a: 1 }, ball = cal().icon(m.sport).replace('width="64" height="64"', 'width="32" height="32"'), per = 0, out = [], many = m.sport === "basketball";
        var WORD = { td: "Touchdown", fg: "Field Goal", sf: "Safety", "try": "Try", conv: "Conversion", dg: "Drop Goal" };
        d.ev.forEach(function (e) {
            var i = two[e.side], goal = SCORES[e.k], main = lastName(e.who), more = "", ic, chip = "";
            if (e.k === "end") return;
            if (e.k === "ht") { out.push("<div class='mvw__sep'>" + esc(T("Halftime")) + "</div>"); return; }
            if (many && e.per !== per) { if (per) out.push("<div class='mvw__sep'>" + esc(T("End of {p}", { p: per > 4 ? T("OT") : T("Q{n}", { n: per }) })) + "</div>"); per = e.per; }
            if (e.k === "sub") more = e.also ? T("for {name}", { name: lastName(e.also) }) : "";
            else if (e.k === "pen") more = m.sport === "rugby" ? T("Penalty") : T("(pen.)");
            else if (e.k === "og") more = T("(o.g.)");
            else if (WORD[e.k]) more = T(WORD[e.k]);
            else if (goal && e.also) more = e.also.split(", ").map(lastName).join(", ");
            if (!main) { main = more; more = ""; }
            ic = e.k === "yellow" ? "<i class='mvw__card'></i>" : e.k === "red" ? "<i class='mvw__card is-red'></i>" : e.k === "sub" ? TV.icon("swap", 28) : e.k === "pts" ? "<em class='mvw__ltr'>+" + (e.n || "") + "</em>" : ball;
            // (the order of the two scores is the board's)
            if (goal && !e.so) chip = "<span class='mvw__sc'>" + (L.flip ? e.sa + dash() + e.sh : e.sh + dash() + e.sa) + "</span>";
            out.push("<div class='mvw__ev" + (goal ? many ? " is-pts" : " is-goal" : "") + (e.id === v.fresh && lively() ? " is-new" : "") + "'" + (goal && !many && i !== undefined ? " style='background-color:" + css(v.cs[i], 0.24) + "'" : "") + ">" +
                "<div class='mvw__at'>" + whenOf(e, m.sport) + "</div><div class='mvw__ic'>" + ic + "</div><div class='mvw__tx'><b>" + esc(main) + "</b>" + (more ? "<small>" + esc(more) + "</small>" : "") + "</div>" + chip +
                (i === undefined ? "" : "<i class='mvw__c' " + bg(L.crests[i]) + "></i>") + "</div>");
        });
        return "<div class='mvw__evs'>" + out.reverse().join("") + "</div>";
    }
    // two sides of a bar in the teams' colors
    function numbers(l) {
        var L = v.L;
        return "<div class='mvw__sh'><i " + bg(L.crests[0]) + "></i><i " + bg(L.crests[1]) + "></i></div>" + l.map(function (s) {
            var a = L.flip ? s.av : s.hv, b = L.flip ? s.hv : s.av, at = L.flip ? s.a : s.h, bt = L.flip ? s.h : s.a, sum = a + b, w = sum ? Math.max(3, Math.min(97, Math.round(100 * a / sum))) : 50;
            return "<div class='mvw__st'><div><b class='" + (a >= b ? "is-more" : "") + "'>" + esc(figure(at, s.u)) + "</b><span>" + esc(s.own ? s.n : T(s.n)) + "</span><b class='" + (b >= a ? "is-more" : "") + "'>" + esc(figure(bt, s.u)) + "</b></div>" +
                "<p><i style='width:" + w + "%;background:" + css(v.cs[0], sum ? 1 : 0.3) + "'></i><i style='width:" + (100 - w) + "%;background:" + css(v.cs[1], sum ? 1 : 0.3) + "'></i></p></div>";
        }).join("");
    }
    /* The field, seen from above: the first team attacks down, the other up. What happened to each one is on him: a goal, a
       card, an arrow for the one who went off. Without a formation: the two lists side by side. */
    function marks(d, hide) {
        var o = {};
        function of(n) { return o[n] || (o[n] = { g: 0, c: "", out: false }); }
        d.ev.forEach(function (e) {
            if (!e.who || e.so) return;
            if (v.m.sport === "rugby" ? e.k === "try" : e.k === "goal" || e.k === "pen") { if (!hide) of(e.who).g++; }
            else if (e.k === "yellow" || e.k === "red") of(e.who).c = e.k === "red" || of(e.who).c ? "red" : "yellow";
            else if (e.k === "sub") { of(e.who).inn = e.min; if (e.also) of(e.also).out = true; }
        });
        return o;
    }
    function badges(k) {
        if (!k) return "";
        return (k.c ? "<i class='mvw__card" + (k.c === "red" ? " is-red" : "") + "'></i>" : "") + (k.g ? "<i class='mvw__b'>" + cal().icon(v.m.sport).replace('width="64" height="64"', 'width="22" height="22"') + (k.g > 1 ? k.g : "") + "</i>" : "") + (k.out ? "<i class='mvw__off'>" + TV.icon("down", 18) + "</i>" : "");
    }
    /* ESPN's "49.1" and its sign as the language writes them: "49,1 %" in French; "6-13" and "28:14" stay as they are */
    function figure(t, u) {
        t = String(t);
        if (!/^\d+(\.\d+)?$/.test(t)) return t + u;
        var n = t.indexOf(".") < 0 ? 0 : t.split(".")[1].length;
        try { return u === "%" ? (+t / 100).toLocaleString(TV.locale, { style: "percent", minimumFractionDigits: n, maximumFractionDigits: n }) : (+t).toLocaleString(TV.locale, { minimumFractionDigits: n, maximumFractionDigits: n }) + u; }
        catch (e) { return t + u; }
    }
    function field(d, hide) {
        var L = v.L, two = L.flip ? ["a", "h"] : ["h", "a"], ks = marks(d, hide), both = d.line[two[0]].rows && d.line[two[1]].rows, W = v.g.panel[2], H = Math.max(780, Math.min(816, v.g.panel[3] - 180)), h = "", tight;
        if (!both) {
            return "<div class='mvw__two'>" + two.map(function (k, i) {
                return "<div>" + head(i, d.line[k].f) + d.line[k].xi.map(function (p) { return man(p, ks); }).join("") + bench(d.line[k], ks, true) + "</div>";
            }).join("") + "</div>";
        }
        tight = d.line[two[0]].rows.length > 5 || d.line[two[1]].rows.length > 5;
        two.forEach(function (k, i) {
            var rows = d.line[k].rows, n = rows.length, c = v.cs[i], ink = lum(c) > 150 ? "#101319" : "#fff";
            h += "<div class='mvw__fh is-" + (i ? "b" : "t") + "'><i " + bg(L.crests[i]) + "></i><b>" + esc(d.line[k].f) + "</b></div>";
            rows.forEach(function (r, ri) {
                var y = 50 + ri * (H / 2 - 50 - 44) / (n - 1), stepX = Math.min(W / r.length, W * 0.3);
                r.forEach(function (p, pi) {
                    var x = (pi - (r.length - 1) / 2) * stepX * (i ? 1 : -1) + W / 2;          // the first team looks at you: its left is on the right
                    h += "<div class='mvw__p' style='left:" + Math.round(x - 70) + "px;top:" + Math.round((i ? H - y : y) - 36) + "px'><u style='background:" + css(c, 1) + ";color:" + ink + "'>" + esc(p.n) + badges(ks[p.name]) + "</u><span>" + esc(lastName(p.name)) + "</span></div>";
                });
            });
        });
        return "<div class='mvw__field" + (tight ? " is-tight" : "") + "' style=\"height:" + H + "px;background-image:" + grass(W, H) + "\">" + h + "</div>" +
            "<div class='mvw__two'>" + two.map(function (k, i) { return "<div>" + bench(d.line[k], ks, false, i) + "</div>"; }).join("") + "</div>";
    }
    function grass(W, H) {
        var m = 7, c = W / 2, bw = W * 0.4, sw = W * 0.2, bh = 92, sh = 34;
        var s = "<rect x='" + m + "' y='" + m + "' width='" + (W - 2 * m) + "' height='" + (H - 2 * m) + "' rx='15'/><path d='M" + m + " " + H / 2 + "H" + (W - m) + "'/><circle cx='" + c + "' cy='" + H / 2 + "' r='62'/>" +
            [[m, 1], [H - m, -1]].map(function (e) { return "<path d='M" + (c - bw / 2) + " " + e[0] + "v" + bh * e[1] + "h" + bw + "v" + -bh * e[1] + "M" + (c - sw / 2) + " " + e[0] + "v" + sh * e[1] + "h" + sw + "v" + -sh * e[1] + "'/>"; }).join("");
        return "url('data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='" + W + "' height='" + H + "' fill='none' stroke='#fff' stroke-opacity='0.2' stroke-width='2'>" + s + "</svg>").replace(/'/g, "%27") + "'),linear-gradient(180deg,#1c4a33 0%,#17402c 50%,#1c4a33 100%)";
    }
    function head(i, f) { return "<div class='mvw__h'><i " + bg(v.L.crests[i]) + "></i><b>" + esc(f || v.L.shorts[i]) + "</b></div>"; }
    function man(p, ks) { var k = ks[p.name]; return "<div class='mvw__m'><b>" + esc(p.n) + "</b><span>" + esc(lastName(p.name)) + "</span>" + (k && k.inn ? "<i class='mvw__off is-in'>" + TV.icon("up", 18) + "</i>" : "") + badges(k) + "</div>"; }
    function came(ks, p) { return ks[p.name] && ks[p.name].inn ? 1 : 0; }          // the ones who came on first
    function bench(l, ks, bare, i) { return l.bench.length ? (bare ? "<div class='mvw__sep'>" + esc(T("Substitutes")) + "</div>" : head(i, T("Substitutes"))) + l.bench.slice().sort(function (a, b) { return came(ks, b) - came(ks, a) || a.n - b.n; }).map(function (p) { return man(p, ks); }).join("") : ""; }
    // the players' numbers: one team, then the other
    function table(pp, hide) {
        var L = v.L;
        if (hide) return ask2();
        return (L.flip ? ["a", "h"] : ["h", "a"]).map(function (k, i) {
            return head(i, L.names[i]) + pp[k].map(function (g) {
                return "<div class='mvw__tr is-head'><span>" + esc(g.t ? T(g.t) : "") + "</span>" + g.c.map(function (c) { return "<em>" + esc(c) + "</em>"; }).join("") + "</div>" + g.rows.map(function (r) {
                    return "<div class='mvw__tr'><span>" + esc(r.name) + "</span>" + r.v.map(function (x) { return "<em>" + esc(x) + "</em>"; }).join("") + "</div>";
                }).join("");
            }).join("");
        }).join("");
    }
    // the other matches: OK on one goes to its channel, and its match takes the place of this one
    function list(o) {
        var no = !o.ok;
        v.rows = o.l;
        return o.l.map(function (b) {
            var ch = cal().chans(b.m)[0], score = !b.pre && !no;
            function side(i) { return "<div><i " + bg(b.c[i]) + "></i><span>" + esc(b.n[i]) + "</span>" + (score ? "<b class='spoil'>" + esc(b.s[i]) + "</b>" : "") + "</div>"; }
            return "<div class='mvw__o mvw__f" + (ch ? "" : " is-off") + "'><div class='mvw__os'>" + side(0) + side(1) + "</div><div class='mvw__ot" + (b.live ? " is-live" : "") + "'>" + ltr(no && !b.pre ? "" : b.st) + (ch ? TV.icon("play", 26) : "") + "</div></div>";
        }).join("");
    }

    /* ---------- the remote, the finger ---------- */
    function rows() { return inn.querySelectorAll(".mvw__f"); }
    function focus() {
        var l = rows(), t = tabsEl.querySelector(".is-current"), i;
        if (v.zone === "rows" && !l.length) v.zone = "tabs";
        if (v.row >= l.length) v.row = Math.max(0, l.length - 1);
        if (t) t.classList.toggle("is-focused", v.zone === "tabs");
        for (i = 0; i < l.length; i++) l[i].classList.toggle("is-focused", v.zone === "rows" && i === v.row);
        root.classList.toggle("is-in", v.zone === "rows");
    }
    // the section's own scrolling: a finger's on a phone, a wheel's on a computer, a move on a TV
    function high() { return Math.max(0, inn.offsetHeight - body.clientHeight); }
    function slide(y, still) {
        if (!v) return;
        v.y = Math.max(0, Math.min(high(), y));
        if (TV.TOUCH) { if (!still || !v.y) { try { body.scrollTo({ top: v.y, behavior: still || !lively() ? "auto" : "smooth" }); } catch (e) { body.scrollTop = v.y; } } }
        else { inn.style.transition = still || !lively() ? "none" : ""; inn.style.transform = v.y ? "translateY(" + -Math.round(v.y) + "px)" : ""; }
        edges();
    }
    function edges() { body.classList.toggle("is-more", v.y < high() - 4); body.classList.toggle("is-past", v.y > 4); }
    function toRow(i) {
        var l = rows(), e = l[i], h = body.clientHeight, top;
        if (!e) return false;
        v.zone = "rows"; v.row = i;
        top = e.offsetTop;
        if (top - 20 < v.y) slide(top - 20); else if (top + e.offsetHeight + 40 > v.y + h) slide(top + e.offsetHeight + 40 - h);
        focus();
        return true;
    }
    function toTab(k) {
        if (k === v.tab || v.tabs.indexOf(k) < 0) return;
        var on = v.tabs.indexOf(k) > v.tabs.indexOf(v.tab);
        v.tab = k; v.zone = "tabs"; v.row = 0; v.n2 = 0; v.chose = true;
        draw(); slide(0, true);
        if (!lively()) return;
        inn.classList.remove("is-next", "is-prev"); void inn.offsetWidth;
        inn.classList.add(on ? "is-next" : "is-prev");
        setTimeout(function () { inn.classList.remove("is-next", "is-prev"); }, 340);
    }
    function pop() { var o = document.querySelector(".osd.is-on"); return !!o && /has-(pop|list)/.test(o.className); }          // the player's own menu (audio, quality) is over it
    function reveal() { TV.sports.shown(v.m.id, true); v.zone = "tabs"; draw(); slide(0, true); }
    function act() {
        var l = rows(), e = l[v.row], b, ch;
        if (!e) return;
        if (e.getAttribute("data-act") === "show") { reveal(); return; }
        b = v.rows && v.rows[v.row]; ch = b && cal().chans(b.m)[0];
        if (!ch) { TV.sound.edge(); TV.toast(b && b.pre ? T("No channel yet for this match.") : T("No channel of your lists shows this match, according to your provider's TV guide.")); return; }
        if (v.ch && ch.id === v.ch.id) { other(b.m); return; }
        v.next = { id: ch.id, m: b.m };
        TV.osd.zapTo(ch);
    }
    var nav = {
        key: function (code) {
            var K = TV.KEY, O = TV.osd.screenNav, i = v ? v.tabs.indexOf(v.tab) : -1, d;
            if (!v || v.off) return;
            if (pop()) { O.key(code); return; }
            if (TV.isBack(code)) { if (v.zone === "rows") { v.zone = "tabs"; slide(0); focus(); } else close(); return; }
            if (code === K.LEFT || code === K.RIGHT) {
                d = (code === K.RIGHT) === !TV.RTL ? 1 : -1;          // (the player keeps Left and Right as they are: turned here in Arabic)
                if (!v.tabs[i + d]) { TV.sound.edge(); return; }
                TV.sound.tick(); toTab(v.tabs[i + d]); return;
            }
            if (code === K.DOWN) {
                if (v.zone === "rows" ? toRow(v.row + 1) : toRow(0)) { TV.sound.tick(); return; }
                if (v.y >= high() - 2) { TV.sound.edge(); return; }
                TV.sound.tick(); slide(v.y + Math.round(body.clientHeight * 0.6)); return;
            }
            if (code === K.UP) {
                if (v.zone === "rows") { TV.sound.tick(); if (!v.row) { v.zone = "tabs"; slide(0); focus(); } else toRow(v.row - 1); return; }
                if (v.y < 2) { TV.sound.edge(); return; }
                TV.sound.tick(); slide(v.y - Math.round(body.clientHeight * 0.6)); return;
            }
            // these pages need the whole screen: the picture first
            if (code === K.CH_LIST || code === K.GUIDE) { close(true); O.key(code); return; }
            if (code === K.INFO) return;
            // zapping, a number, pause: the channel's own, as without the match (beat: the new channel's match)
            O.key(code);
        },
        ok: function () {
            if (!v || v.off) return;
            if (pop()) { TV.osd.screenNav.ok(); return; }
            if (v.zone === "rows") { act(); return; }
            if (toRow(0)) { if (rows()[0].getAttribute("data-act")) act(); return; }
            TV.osd.screenNav.longOk();          // nothing to choose here: the channel's own menu (audio, quality, Stadium Mode)
        },
        longOk: function () { if (v && !v.off) TV.osd.screenNav.longOk(); },
        canHold: function () { return !!v && !v.off && !pop(); },
        backPress: function () { close(); }
    };
    function touched(t) {
        var c = t && t.closest, l, i;
        if (!c) return;
        if (pop()) return;
        if (c.call(t, ".mvw__hole")) { close(); return; }
        if ((l = c.call(t, ".mvw__tab"))) { toTab(l.getAttribute("data-k")); return; }
        if ((l = c.call(t, ".mvw__f"))) { i = Array.prototype.indexOf.call(rows(), l); v.zone = "rows"; v.row = i; focus(); act(); }
    }
    function laid() { if (!v || v.off || run) return; put(); v.html = {}; draw(); step(1); }
    if (TV.turned) TV.turned(laid);
    global.addEventListener("resize", function () { if (v) setTimeout(laid, 90); });

    /* ---------- its button in the player's bar and menu ---------- */
    if (TV.osd && TV.osd.addButton) TV.osd.addButton({ id: "matchview", modes: ["live"], icon: function () { return fan() ? "matchview" : "lock"; }, label: function () { return T("Match View"); }, show: function (m) { return m === "live" && offered(); }, run: ask });
    /* Sports not opened since APL TV started: no match is known yet. A channel that looks like sport asks for the boards of
       what you follow (js/sports.js pulse: nothing without favorites, one kind of board each time, and none read twice in
       45 s), four times in a row on a new channel, then once a minute until its match is found, then every five: it ends one day. */
    var SPORTY = /sport|foot|soccer|league|liga|ligue|serie a|bundes|premier|espn|bein|dazn|tnt|eleven|arena|match|nba|nfl|nhl|mlb|rugby|basket|hockey|calcio|f[uú]tbol|futebol|\bvs?\.?\b/i;
    var asked = { id: "", at: 0, had: false, n: 0 };
    setInterval(function () {
        if (v || !on() || !TV.osd.isOpen() || TV.osd.vodNow() || !TV.sports || !TV.sports.pulse) return;
        var ch = TV.osd.current(), has, now = Date.now(), n;
        if (!ch) return;
        if (asked.id !== ch.id) { asked.id = ch.id; asked.n = 0; asked.had = here(ch).length > 0; }
        has = here(ch).length > 0;
        if (has !== asked.had) { asked.had = has; memo.at = 0; TV.osd.iconsChanged(); }
        if (now - asked.at < (has ? 300000 : asked.n < 4 ? 4000 : 60000) || (TV.pageHidden && TV.pageHidden())) return;
        n = TV.epg && TV.epg.now(ch);
        if (!SPORTY.test([ch.name, (TV.data.catOf(ch) || {}).name, n && n.cur && n.cur[2]].join(" "))) return;
        asked.at = now; asked.n++;
        TV.sports.pulse().then(function (p) {
            scouted = ((p && p.live) || []).map(function (x) { return x.m; });
            if (scouted.length > 8 && !v) cal().find(scouted.slice(8, 40));
        }, function () {});
    }, 5000);

    TV.matchview = { open: ask, fromPage: fromPage, on: on, close: close, isOpen: function () { return !!v; }, left: function () { close(true); },
                     pure: { read: read, asOf: asOf, sections: sections, pitch: pitch }, debug: function () { return { v: v, places: places, step: step, load: load, draw: draw, start: start }; } };
})(window);
