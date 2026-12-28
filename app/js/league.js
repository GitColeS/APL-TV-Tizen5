/* ============================================================
   league.js: (2.5) Couch Cup, the league of friends who predict scores.

   Before a match, its page > Predict the Score: a number for each side
   with the arrows (or a finger on a phone). Friends do the same on their
   own screens. Closed at the kickoff, by the server's clock. Points: 3 for
   the exact score, 2 for the right winner and goal difference, 1 for the
   right winner or a draw. A table for the week (Monday to Sunday) and one
   for the season (July to June), and during the match a small line under
   the score over the video: who has the best prediction as it stands.

   A Supporter makes a league; everyone joins it free, with its code of 6
   letters or by an invitation (js/friends.js: the same card, the name each
   one chose for their profile). What the others predicted shows from the
   kickoff on, never before: the server keeps it until then.

   APL TV's account server (tools/account/worker.js, /v1/league/*) keeps
   the leagues, the predictions and the points; it reads the final scores
   itself. A match its source has not: two members must have seen the same
   score (saw, below). Asked lightly: when Couch Cup or a match's page
   opens, every 10 minutes during a match you predicted.

   Between friends, for fun: never money, a prize or odds. Hide Scores
   stays the master: no points nor lines from a match in play. Not on a
   kids profile.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var NAME = "Couch Cup", SPORTS = /^(soccer|rugby|football|hockey|baseball|volleyball|handball)$/;
    var st = { of: "", leagues: [], asked: [], games: {}, mine: [], me: "" }, avail = null, busy = {}, seenAsk = {}, wantAt = 0;

    function kid() { return !!(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()); }
    function pid() { return TV.profiles.current().id; }
    function signed() { return !!(TV.account && TV.account.signedIn()); }
    function spoil() { return !!TV.pref("spoilerFree"); }
    function who() { return (signed() ? TV.account.email() : "") + "|" + pid(); }
    // another account or profile: nothing of the one before
    function fresh() { if (st.of !== who()) st = { of: who(), leagues: [], asked: [], games: {}, mine: [], me: "", in: +((TV.load("cup", {}) || {})[pid()]) || 0 }; return st; }
    function isIn() { return signed() && !kid() && avail !== false && (fresh().leagues.length > 0 || st.in > 0); }
    function predictable(m) { return !!m && !m.ev && SPORTS.test(m.sport); }
    function open4(m) { return predictable(m) && m.state === "pre" && m.start > Date.now() && !/CANCEL|POSTPONED/.test(m.status || ""); }
    function call(what, b) { b = b || {}; b.pid = pid(); b.name = TV.party && TV.party.name ? TV.party.name() : ""; b.color = TV.profiles.current().color || "#0a84ff"; return TV.account.call("/v1/league/" + what, { body: b }); }
    function why(e) {
        var c = e && (e.code || e.message);
        return c === "closed" ? T("Too late: this match has started.") : c === "no_league" ? T("No league has this code.") : c === "full" ? T("This league is full, or you are in too many.")
             : c === "slow" ? T("Too many tries. Try again in a while.") : c === "not_found" ? T("Couch Cup is not ready yet on APL TV's server. Try again later.")
             : /Failed to fetch|NetworkError|Load failed/i.test(String(c)) ? T("No connection to APL TV's server.") : T("It did not work: {e}", { e: c });
    }

    /* Arabic: "PSG - Marseille" in Latin letters is written from the left, a score alone from the right: next to such
       names the score is written from the left too, so each team's goals are on its side */
    function near(s, names) { return TV.RTL && !/[\u0590-\u08ff]/.test(names) ? "\u2066" + s + "\u2069" : s; }

    /* ---------- the server's answer ----------
       ids: the matches wanted; all: my last predictions too */
    function look(ids, all) {
        fresh();
        var mine = st.of, saw = [];
        // the final scores this screen read, for a match I predicted that is not settled
        Object.keys(st.games).concat(st.mine.map(function (x) { return x.id; })).forEach(function (id) {
            var g = st.games[id], m = TV.sports.get(id);
            if (!m || m.state !== "post" || (g && g.state === "done") || /CANCEL|POSTPONED|ABANDON/.test(m.status || "") || saw.length > 15 || saw.some(function (x) { return x.id === id; })) return;
            if (/^\d+$/.test(m.home.score) && /^\d+$/.test(m.away.score)) saw.push({ id: id, a: +m.home.score, b: +m.away.score });
        });
        return call("look", { ids: (ids || []).slice(0, 40), all: !!all, saw: saw }).then(function (j) {
            avail = true;
            if (st.of !== mine) return st;
            st.leagues = j.leagues || []; st.asked = j.asked || []; st.me = j.me; st.at = Date.now();
            if (j.mine) st.mine = j.mine;
            Object.keys(j.games || {}).forEach(function (id) { st.games[id] = j.games[id]; st.games[id].at = Date.now(); });
            (ids || []).forEach(function (id) { if (!st.games[id]) st.games[id] = { none: true, at: Date.now(), n: [], picks: [] }; });
            var c = TV.load("cup", {}) || {};
            if ((c[pid()] || 0) !== st.leagues.length) { c[pid()] = st.leagues.length; TV.save("cup", c); }
            st.in = st.leagues.length;
            st.asked.forEach(function (a) { if (!seenAsk[a.id]) { seenAsk[a.id] = 1; if (!page) TV.toast(T("{name} invites you to the league “{league}”: Sports, Options, Couch Cup.", { name: a.from, league: a.name }), true); } });
            return st;
        }, function (e) { if (e && e.status === 404 && e.code === "not_found") avail = false; throw e; });
    }
    function person(id) { var p = null; st.leagues.forEach(function (l) { l.table.forEach(function (x) { if (x.id === id) p = x; }); }); return p; }
    function points(p, a, b) { return p.a === a && p.b === b ? 3 : a !== b && p.a - p.b === a - b ? 2 : (p.a > p.b) === (a > b) && (p.a < p.b) === (a < b) ? 1 : 0; }
    // a match's predictions as it stands (home and away goals), the best first
    function standing(g, a, b) {
        return g.picks.map(function (p) { return { p: p, who: person(p.c), pts: points(p, a, b) }; }).filter(function (x) { return x.who; }).sort(function (x, y) { return y.pts - x.pts || (x.p.c === st.me ? -1 : y.p.c === st.me ? 1 : x.who.name < y.who.name ? -1 : 1); });
    }

    /* ---------- js/sports.js: a button on the match's page ---------- */
    function button(m, btn) {
        if (kid() || !TV.account || !predictable(m) || avail === false) return;
        var g = isIn() ? st.games[m.id] : null;
        if (isIn() && !busy[m.id] && (!g || Date.now() - g.at > 60000)) {
            busy[m.id] = 1;
            look([m.id]).then(function () { delete busy[m.id]; TV.sports.fresh(); }, function (e) { setTimeout(function () { delete busy[m.id]; }, 60000); TV.log("league: " + (e && (e.code || e.message))); });
        }
        if (open4(m)) { btn(TV.icon("cup", 28) + esc(g && g.me ? T("Your Score: {s}", { s: both(m, g.me) }) : T("Predict the Score")), function () { predict(m); }); return; }
        if (g && g.picks.length && !spoil()) btn(TV.icon("cup", 28) + esc(NAME), function () { board(m); });
    }
    // a score as the match's page writes it (the visitors first in American sports)
    function both(m, p) { return TV.sports.look(m).flip ? p.b + " - " + p.a : p.a + " - " + p.b; }
    function rule() { return T("3 points for the exact score, 2 for the right winner and goal difference, 1 for the right winner or a draw."); }

    /* ---------- your score, with the arrows or a finger ---------- */
    function predict(m, after) {
        if (!signed()) { TV.alert({ title: NAME, message: T("Predict the scores with your friends: Couch Cup needs an APL TV account, free."), buttons: [{ label: T("Sign In"), run: function () { TV.setup.account(); } }, { label: T("Later") }] }); return; }
        if (!isIn()) { look([], false).then(function () { if (st.leagues.length) predict(m, after); else intro(); }, function (e) { TV.toast(why(e), true); }); return; }
        var L = TV.sports.look(m), g = st.games[m.id], v = g && g.me ? (L.flip ? [g.me.b, g.me.a] : [g.me.a, g.me.b]) : [0, 0], at = 0, box, nav, sending = false;
        box = el("div", "cupe");
        box.setAttribute("data-own-touch", "");
        document.body.appendChild(box);
        function close() { TV.popNav(nav); if (box.parentNode) box.parentNode.removeChild(box); if (after) after(); }
        function bump(i, n) { var x = v[i] + n; at = i; if (x < 0 || x > 199) { TV.sound.edge(); return; } v[i] = x; TV.sound.tick(); draw(); }
        function send() {
            if (sending) return;
            sending = true;
            var p = L.flip ? { a: v[1], b: v[0] } : { a: v[0], b: v[1] };
            call("pick", { game: { id: m.id, b: m.lkey, start: m.start, n: m.home.name + " - " + m.away.name }, a: p.a, b: p.b }).then(function () {
                var x = st.games[m.id];
                if (!x || x.none) x = st.games[m.id] = { state: "open", n: [], picks: [], at: Date.now() };
                x.me = p;
                if (st.me && x.n.indexOf(st.me) < 0) x.n.push(st.me);
                TV.toast(T("Saved. You can change it until the kickoff."));
                close(); TV.sports.fresh();
            }, function (e) { sending = false; TV.toast(why(e), true); if (e && e.code === "closed") close(); });
        }
        function draw() {
            var others = g ? g.n.filter(function (c) { return c !== st.me; }).map(person).filter(Boolean).map(function (x) { return x.name; }) : [];
            box.innerHTML = "<div class='cupe__in glass'><div class='cupe__k'>" + esc(L.league + " · " + T("until {time}", { time: when(m.start) })) + "</div><div class='cupe__two'>" + [0, 1].map(function (i) {
                return "<div class='cupe__side'><i class='cupe__crest' style='background-image:" + esc(L.crests[i]) + "'></i><div class='cupe__n'>" + esc(L.names[i]) + "</div><div class='cupe__v" + (i === at ? " is-focused" : "") + "' data-i='" + i + "'><u data-n='1'>" + TV.icon("up", 34) + "</u><b>" + v[i] + "</b><u data-n='-1'>" + TV.icon("down", 34) + "</u></div></div>";
            }).join("") + "</div>" + (others.length ? "<div class='cupe__in2'>" + esc(T("Already in: {names}", { names: others.slice(0, 6).join(", ") + (others.length > 6 ? "…" : "") })) + "</div>" : "") +
                "<div class='cupe__rule'>" + esc(rule()) + "</div>" + (TV.TOUCH ? "" : "<div class='cupe__hint'>" + esc(T("Left and right: the team. Up and down: its score. OK: save.")) + "</div>") +
                "<div class='cupe__btns'><div class='btn btn--primary' data-b='ok'>" + esc(T("Save")) + "</div><div class='btn' data-b='no'>" + esc(T("Cancel")) + "</div></div></div>";
        }
        box.addEventListener("click", function (e) {
            e.stopPropagation();
            for (var x = e.target; x && x !== box; x = x.parentNode) {
                if (!x.getAttribute) continue;
                if (x.getAttribute("data-b")) { if (x.getAttribute("data-b") === "ok") send(); else close(); return; }
                if (x.getAttribute("data-n")) { bump(+x.parentNode.getAttribute("data-i"), +x.getAttribute("data-n")); return; }
            }
        });
        nav = { key: function (code) {
            var K = TV.KEY, d = TV.digit(code);
            if (code === K.LEFT || code === K.RIGHT) { var n = code === K.LEFT ? 0 : 1; if (n === at) TV.sound.edge(); else { at = n; TV.sound.tick(); draw(); } }
            else if (code === K.UP || code === K.DOWN) bump(at, code === K.UP ? 1 : -1);
            else if (d >= 0) { v[at] = d; TV.sound.tick(); draw(); }
            else if (TV.isBack(code)) close();
        }, ok: send };
        TV.pushNav(nav);
        draw();
    }
    function when(t) { var d = new Date(t), n = new Date(); return (d.toDateString() === n.toDateString() ? "" : (function () { try { return d.toLocaleDateString(TV.locale, { weekday: "short", day: "numeric" }) + " "; } catch (e) { return ""; } })()) + TV.hhmm(t); }

    /* ---------- everyone's score, from the kickoff on ---------- */
    function board(m) {
        var g = st.games[m.id], L = TV.sports.look(m), done = g.state === "done", a = done ? g.a : +m.home.score || 0, b = done ? g.b : +m.away.score || 0, box = el("div", "cupb");
        // seven lines at most, yours among them
        var all = standing(g, a, b), mine = all.map(function (x) { return x.p.c; }).indexOf(st.me);
        all.filter(function (x, i) { return i < (mine > 6 ? 6 : 7) || i === mine; }).forEach(function (x) {
            box.appendChild(el("div", "cupb__r" + (x.p.c === st.me ? " is-me" : ""), TV.profileBadge(x.who, 52) + "<span>" + esc(x.who.name) + "</span><b>" + esc(near(both(m, x.p), L.shorts.join(""))) + "</b><em class='is-p" + x.pts + "'>+" + x.pts + "</em>"));
        });
        if (all.length > 7) box.appendChild(el("div", "cup__more", esc("+" + T("{n} more", { n: all.length - 7 }).replace(/^\+/, ""))));
        TV.alert({ title: L.shorts[0] + " " + (L.flip ? b + " - " + a : a + " - " + b) + " " + L.shorts[1], message: done ? T("The points of this match.") : T("The points if it ended now."), node: box, buttons: [{ label: NAME, run: function () { open(); } }, { label: T("Close") }], focus: 1 });
    }

    /* ---------- js/scores.js: over the video, under the match's score ---------- */
    function want(list) {
        if (!isIn() || Date.now() - wantAt < 60000) return;
        var ids = list.filter(function (b) { var g = st.games[b.id]; return !b.ev && b.m && predictable(b.m) && (!g || (!g.picks.length && !g.none ? Date.now() - g.at > 60000 : Date.now() - g.at > 600000)); }).map(function (b) { return b.id; });
        if (!ids.length) return;
        wantAt = Date.now();
        look(ids).then(null, function (e) { TV.log("league: " + (e && (e.code || e.message))); });
    }
    // b: what the corner shows (a goal the picture has not shown yet is not in it: js/stadium.js)
    function line(b) {
        var g = st.games[b.id], s, top, n;
        if (!g || !g.picks || !g.picks.length || spoil() || b.ev) return "";
        s = TV.sports.look(b.m).flip ? standing(g, +b.sb || 0, +b.sa || 0) : standing(g, +b.sa || 0, +b.sb || 0);
        if (!s.length || !s[0].pts) return "";
        top = s.filter(function (x) { return x.pts === s[0].pts; });
        n = top.length === 1 ? (top[0].p.c === st.me ? T("You lead") : T("{name} leads", { name: top[0].who.name })) : top[0].p.c === st.me ? T("You lead with {n} more", { n: top.length - 1 }) : T("{n} lead", { n: top.length });
        return "<div class='scores__cup'>" + TV.icon("cup", 22) + "<span>" + esc(n) + "</span><b>+" + s[0].pts + "</b></div>";
    }

    /* ---------- Couch Cup's page ----------
       A league at a time: its table (the week or the season) on one side, the matches to predict and your last scores on
       the other; under them, what you can do with it */
    var page = null;
    function intro() { open(); }
    function make() {
        if (!(TV.supporter && TV.supporter())) { TV.becomeSupporter(T("Making a league"), function () { if (page) page.draw(); }); return; }
        TV.prompt({ title: T("New League"), message: T("Its name, as your friends will see it."), label: T("Name"), placeholder: T("Sunday Sofa"), okLabel: T("Create"), onDone: function (v) {
            call("make", { title: v }).then(function (j) { cur = j.league.id; return again().then(function () { showCode(j.league); }); }).then(null, function (e) { if (e && e.code === "supporter") TV.becomeSupporter(T("Making a league")); else TV.toast(why(e), true); });
        } });
    }
    function join() {
        TV.prompt({ title: T("Join a League"), message: T("Type the code of 6 letters and numbers your friend's Couch Cup shows."), label: T("League Code"), placeholder: "ABC 234", okLabel: T("Join"), onDone: function (v) {
            v = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            if (v.length !== 6) { TV.toast(T("A league code has 6 letters and numbers."), true); return; }
            enter({ code: v });
        } });
    }
    function enter(b) { call("join", b).then(function (j) { cur = j.league.id; TV.toast(T("You are in “{name}”", { name: j.league.name })); return again(); }).then(null, function (e) { TV.toast(why(e), true); }); }
    function showCode(l) { TV.alert({ title: l.name, message: T("Give this code to your friends: on their APL TV, Sports, Options, Couch Cup, Join a League. It is free for them."), node: el("div", "cup__code", esc(l.code.slice(0, 3) + " " + l.code.slice(3))), buttons: (TV.friends && TV.friends.list && TV.friends.list().length ? [{ label: T("Invite Friends"), run: function () { invite(l); } }] : []).concat([{ label: T("OK") }]) }); }
    function invite(l) {
        var f = TV.friends && TV.friends.list ? TV.friends.list() : [], have = {}, L = st.leagues.filter(function (x) { return x.id === l.id; })[0];
        if (L) L.table.forEach(function (x) { have[x.id] = 1; });
        f = f.filter(function (x) { return !have[x.id]; });
        if (!f.length) { showCode({ name: l.name, code: l.code }); return; }
        TV.menu(T("Invite Friends"), f.slice(0, 30).map(function (x) { return { label: x.name, icon: "friends", run: function () { call("invite", { id: l.id, to: [x.id] }).then(function (j) { TV.toast(j.sent ? T("Invitation sent to {names}", { names: x.name }) : T("{name} was already invited.", { name: x.name })); }, function (e) { TV.toast(why(e), true); }); } }; }));
    }
    function leave(l) {
        TV.alert({ title: T("Leave “{name}”?", { name: l.name }), message: T("Your points in this league go."), buttons: [{ label: T("Cancel") }, { label: T("Leave"), danger: true, run: function () { call("leave", { id: l.id }).then(function () { cur = ""; return again(); }).then(null, function (e) { TV.toast(why(e), true); }); } }] });
    }
    function people(l) {
        TV.menu(T("Take Someone Out"), l.table.filter(function (x) { return x.id !== st.me; }).map(function (x) { return { label: x.name, icon: "trash", danger: true, run: function () { call("leave", { id: l.id, who: x.id }).then(again, function (e) { TV.toast(why(e), true); }); } }; }));
    }
    var cur = "", by = "w";
    function coming() { return TV.sports.coming ? TV.sports.coming().filter(open4).slice(0, 8) : []; }
    function again() { return look(coming().map(function (m) { return m.id; }), true).then(function () { if (page) page.draw(); }); }
    function open() {
        if (kid() || !TV.account) return;
        if (!signed()) { TV.alert({ title: NAME, message: T("Predict the scores with your friends: Couch Cup needs an APL TV account, free."), buttons: [{ label: T("Sign In"), run: function () { TV.setup.account(); } }, { label: T("Later") }] }); return; }
        fresh();
        if (page) return;
        var root = el("div", "cup" + (TV.NATIVE ? " nat-y" : "")), nav, acts = [], loaded = false, bad = "";
        document.body.appendChild(root);
        function close() { if (!page) return; page = null; TV.popNav(nav); if (root.parentNode) root.parentNode.removeChild(root); }
        function draw() {
            var at = nav.index, tiles = [], l = st.leagues.filter(function (x) { return x.id === cur; })[0] || st.leagues[0], top = root.scrollTop;
            acts = [];
            function tile(e, run, key) { tiles.push(e); acts.push(run); e._k = key; return e; }
            var was = !loaded && l ? "l" + l.id : nav.current() && nav.current()._k;          // first drawn: on your league
            root.innerHTML = "";
            var inn = el("div", "cup__in");
            root.appendChild(inn);
            inn.appendChild(el("div", "cup__head", TV.icon("cup", 54) + "<div><h1>" + esc(NAME) + "</h1><p>" + esc(rule()) + " " + esc(T("Just for fun, between friends.")) + "</p></div>"));
            st.asked.forEach(function (a) {
                var r = el("div", "cup__ask", "<span>" + esc(T("{name} invites you to the league “{league}”", { name: a.from, league: a.name })) + "</span>");
                r.appendChild(tile(el("div", "btn btn--primary", esc(T("Join"))), function () { enter({ id: a.id }); }, "j" + a.id));
                r.appendChild(tile(el("div", "btn", esc(T("Not Now"))), function () { call("no", { id: a.id }).then(again, function (e) { TV.toast(why(e)); }); }, "n" + a.id));
                inn.appendChild(r);
            });
            var chips = el("div", "cup__chips");
            st.leagues.forEach(function (x) { chips.appendChild(tile(el("div", "chip" + (l && x.id === l.id ? " is-current" : ""), esc(x.name)), function () { cur = x.id; draw(); }, "l" + x.id)); });
            chips.appendChild(tile(el("div", "chip", TV.icon(TV.supporter && TV.supporter() ? "plus" : "lock", 24) + "&nbsp;" + esc(T("New League"))), make, "new"));
            chips.appendChild(tile(el("div", "chip", TV.icon("friends", 26) + "&nbsp;" + esc(T("Join a League"))), join, "join"));
            inn.appendChild(chips);
            if (!l) inn.appendChild(el("div", "cup__none" + (loaded || bad ? "" : " is-spin"), bad ? esc(bad) : loaded ? "<b>" + esc(T("No league yet")) + "</b>" + esc(T("Make one and give its code to your friends, or join one of theirs. Joining is free.")) : TV.spinner(64)));
            else {
                var two = el("div", "cup__two"), left = el("div", "cup__col"), right = el("div", "cup__col");
                var seg = el("div", "cup__seg");
                [["w", T("This Week")], ["s", T("This Season")]].forEach(function (x) { seg.appendChild(tile(el("div", "chip" + (by === x[0] ? " is-current" : ""), esc(x[1])), function () { by = x[0]; draw(); }, "by" + x[0])); });
                left.appendChild(seg);
                var tb = l.table.slice().sort(function (a, b) { return b[by] - a[by] || b.s - a.s || b.x - a.x || (a.name < b.name ? -1 : 1); }), meAt = tb.map(function (x) { return x.id; }).indexOf(st.me);
                var list = el("div", "cup__table", "<div class='cup__r cup__r--h'><b>#</b><span></span><i>" + esc(T("Exact")) + "</i><em>" + esc(T("Pts")) + "</em></div>");
                tb.forEach(function (x, i) {
                    if (i >= (meAt >= 9 ? 8 : 9) && x.id !== st.me) return;
                    var rank = 1 + tb.filter(function (y) { return y[by] > x[by]; }).length;
                    list.appendChild(el("div", "cup__r" + (x.id === st.me ? " is-me" : "") + (rank === 1 && x[by] > 0 ? " is-first" : ""), "<b>" + (x[by] > 0 ? rank : "") + "</b>" + TV.profileBadge(x, 46) + "<span>" + esc(x.name) + "</span><i>" + x.x + "</i><em>" + x[by] + "</em>"));
                });
                if (tb.length > 9) list.appendChild(el("div", "cup__more", esc("+" + T("{n} more", { n: tb.length - 9 }).replace(/^\+/, ""))));
                left.appendChild(list);
                right.appendChild(el("div", "cup__h", esc(T("To Predict"))));
                var ms = coming();
                if (!ms.length) right.appendChild(el("div", "cup__empty", esc(T("Open Sports: the next matches of what you follow come here."))));
                ms.slice(0, 5).forEach(function (m) {
                    var L = TV.sports.look(m), g = st.games[m.id];
                    right.appendChild(tile(el("div", "cup__m", "<i style='background-image:" + esc(L.crests[0]) + "'></i><i style='background-image:" + esc(L.crests[1]) + "'></i><span><b>" + esc(L.shorts[0] + " - " + L.shorts[1]) + "</b><small>" + esc(when(m.start) + " · " + L.league) + "</small></span><em class='" + (g && g.me ? "is-set" : "") + "'>" + esc(g && g.me ? near(both(m, g.me), L.shorts.join("")) : T("Predict")) + "</em>"), function () { predict(m, draw); }, "m" + m.id));
                });
                var last = st.mine.filter(function (x) { return x.start < Date.now(); }).slice(0, 4);
                if (last.length && !spoil()) {
                    right.appendChild(el("div", "cup__h", esc(T("Your Last Scores"))));
                    last.forEach(function (x) { right.appendChild(el("div", "cup__m is-past", "<span><b>" + esc(x.name) + "</b><small>" + esc(T("You said {s}", { s: near(x.a + " - " + x.b, x.name) }) + (x.ra !== null && x.ra !== undefined ? " · " + T("Final") + " " + near(x.ra + " - " + x.rb, x.name) : "")) + "</small></span><em class='is-p" + (x.pts || 0) + "'>" + (x.pts === null || x.pts === undefined ? "" : "+" + x.pts) + "</em>")); });
                }
                two.appendChild(left); two.appendChild(right);
                inn.appendChild(two);
                var btns = el("div", "cup__btns");
                btns.appendChild(tile(el("div", "btn", TV.icon("friends", 28) + esc(T("Invite Friends"))), function () { if (TV.friends && TV.friends.list && TV.friends.list().length) invite(l); else showCode(l); }, "inv"));
                btns.appendChild(tile(el("div", "btn", esc(T("Code: {code}", { code: l.code.slice(0, 3) + " " + l.code.slice(3) }))), function () { showCode(l); }, "code"));
                if (l.owner && l.table.length > 1) btns.appendChild(tile(el("div", "btn", esc(T("Take Someone Out"))), function () { people(l); }, "out"));
                btns.appendChild(tile(el("div", "btn", esc(T("Leave"))), function () { leave(l); }, "leave"));
                inn.appendChild(btns);
            }
            if (!TV.NATIVE) { root.appendChild(el("div", "cup__fade")); } else root.scrollTop = top;
            var keepAt = tiles.map(function (e) { return e._k; }).indexOf(was);
            nav.setTiles(tiles, keepAt >= 0 ? keepAt : Math.max(0, Math.min(at, tiles.length - 1)));
        }
        nav = new TV.Nav({ onSelect: function (i) { if (acts[i]) acts[i](); }, onBack: close, onFocus: function (i, t) {
            // a TV: the page moves so that what has the focus is in sight
            if (TV.NATIVE) return;
            var inn = root.firstChild, y = 0, e = t, h = global.innerHeight / (TV.zoomNow || 1), max;
            while (e && e !== inn) { y += e.offsetTop; e = e.offsetParent; }
            h = root.clientHeight; max = Math.max(0, inn.offsetHeight - h);
            inn.style.transform = "translateY(" + -Math.max(0, Math.min(max, y + t.offsetHeight / 2 - h * 0.6)) + "px)";
        } });
        nav.backPress = close;
        page = { draw: draw, close: close };
        TV.pushNav(nav);
        draw();
        again().then(null, function (e) { bad = why(e); if (page) draw(); }).then(function () { loaded = true; if (page) draw(); });
    }

    // the start: one look, only for a profile that is in a league or has friends (an invitation)
    setTimeout(function () {
        if (!signed() || kid() || !TV.sports) return;
        fresh();
        if (st.in > 0 || (TV.friends && TV.friends.list && TV.friends.list().length)) look([]).then(null, function () {});
    }, 25000);

    TV.league = {
        NAME: NAME,
        shown: function () { return !!TV.account && !kid() && avail !== false; },
        button: button, want: want, line: line, open: open, predict: predict,
        // js/settings.js
        row: function () { return { label: NAME, value: fresh().in ? String(st.in) : "", acc: "chevron", icon: "cup", desc: T("Predict the scores with your friends, a table for the week and the season. A Supporter makes a league, friends join it free."), run: open }; },
        debug: function () { return { st: st, avail: avail, page: !!page }; },
        test: TV.DEV ? { points: points, look: look, call: call, standing: standing } : undefined
    };
})(window);
