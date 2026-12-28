/* ============================================================
   choose.js (2.5): Choose Together. Everyone loses twenty minutes
   choosing: the TV proposes about 60 titles the house really has, each
   one swipes them on their own phone (a page of APL TV's server: no
   account, no app), and the TV shows the three everybody wants. OK
   plays one.

   First the simplest questions: movies or series, how long there is
   tonight (and the time it would end), a genre. The titles come from
   My List, this week's trends, the best rated, the newest and some
   taken at random (js/room.js pick): never a watched one, a hidden one,
   an adult one, nor one a kids profile does not have.

   The room (js/room.js) keeps "deck" (the titles, sealed), a slot per
   phone (its name and its answers, one sign a title) and "win". A phone
   that leaves, or whose network is cut, comes back where it was. The TV
   counts: it shows the winners once everybody there has finished, or
   when somebody asks for them.
   Opening it takes Supporter; the guests need nothing.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc, R = TV.room;
    if (!R) return;
    var N = 60, root = null, nav = null, stage = "", room = null, deck = null, folk = {}, on = [], kind = "movies", max = 0, genre = null, wins = [], told = false, shown = {}, busy = 0;
    var LONG = [0, 90, 120, 150];

    // each one a color of their own, in the order they came: the same on the TV and on their friends' phones (the page's hue())
    var tint = {}, COLORS = ["#0a84ff", "#ff375f", "#30d158", "#ff9f0a", "#bf5af2", "#64d2ff", "#ffd60a", "#ac8e68", "#5e5ce6", "#ff6482", "#66d4cf", "#a2845e"];
    function hue(id) { if (tint[id] === undefined) { tint[id] = Object.keys(tint).length; if (room) room.put("tint", tint); } return COLORS[tint[id] % 12]; }
    function badge(id, name, size) { return TV.profileBadge({ name: name, color: hue(id) }, size); }
    function dur(m) { return TV.runtime(m); }
    function cell(cls, html) { return el("div", cls, html); }

    /* ---------- the page ---------- */
    function build() {
        root = el("div", "choose");
        root.innerHTML = "<div class='choose__wall'></div><div class='choose__in'></div>";
        document.body.appendChild(root);
        nav = new TV.Nav({ onSelect: function (i, t) { if (t._run) t._run(); }, onBack: back, onLongPress: function (i, t) { if (t._long) t._long(); }, canHold: function (i) { return !!(nav.tiles[i] && nav.tiles[i]._long); } });
        TV.pushNav(nav);
        setTimeout(function () { if (root) root.classList.add("is-on"); }, 20);
    }
    function close() {
        if (!root) return;
        var r = root;
        TV.popNav(nav);
        root = null; nav = null; stage = "";
        r.classList.remove("is-on");
        setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 260);
    }
    function box() { var b = root.querySelector(".choose__in"); b.innerHTML = ""; return b; }
    function btn(label, run, cls, icon) { var b = el("div", "btn " + (cls || ""), (icon ? TV.icon(icon, 28) : "") + "<span>" + esc(label) + "</span>"); b._run = run; return b; }
    function back() {
        if (stage === "wins") { again(); return; }
        if (room && Object.keys(folk).length) {
            TV.alert({ title: T("Stop Choosing?"), message: T("Everyone's answers will be lost."), buttons: [{ label: T("Keep Choosing") }, { label: T("Stop"), danger: true, run: function () { stop(); close(); } }] });
            return;
        }
        stop(); close();
    }
    function stop() { if (room) room.end(0); room = null; deck = null; folk = {}; tint = {}; on = []; wins = []; told = false; busy++; }

    /* ---------- 1. what, how long, which genre ---------- */
    function open(k) {
        if (!TV.supporter()) { TV.becomeSupporter(T("Choose Together")); return; }
        if (root) return;
        if (!R.can()) { TV.toast(T("This screen cannot encrypt your data, so it cannot use this."), true); return; }
        var last = TV.pref("choose") || {};
        kind = k || (last.kind === "series" ? "series" : "movies"); max = LONG.indexOf(last.max) >= 0 ? last.max : 0; genre = null;
        build(); setup();
    }
    function setup(at) {
        stage = "setup";
        var b = box(), tiles = [], go;
        root.className = root.className.replace(/ ?is-(setup|room|wins)/g, "") + " is-setup";
        b.appendChild(cell("choose__title", esc(T("Choose Together"))));
        b.appendChild(cell("choose__sub", esc(T("The TV proposes titles you have. Each of you swipes them on a phone, and the TV shows the ones you all want to watch."))));
        function row(name, list) {
            var r = cell("choose__row"), l = cell("choose__chips");
            r.appendChild(cell("choose__head", esc(name)));
            list.forEach(function (x) { var c = el("div", "chip" + (x.on ? " is-current" : ""), esc(x.label)); c._run = x.run; l.appendChild(c); tiles.push(c); });
            r.appendChild(l); b.appendChild(r);
        }
        function set(fn) { return function () { var i = nav.index; fn(); TV.setPref("choose", { kind: kind, max: max }); setup(i); }; }
        row(T("What to Watch"), [{ label: T("Movies"), on: kind === "movies", run: set(function () { if (kind !== "movies") genre = null; kind = "movies"; }) },
                                 { label: T("Series"), on: kind === "series", run: set(function () { if (kind !== "series") genre = null; kind = "series"; }) }]);
        // the time it would end: now, ten minutes to choose, and the film
        if (kind === "movies") row(T("Time You Have"), LONG.map(function (m) {
            return { label: m ? T("{time}  ·  done by {t}", { time: dur(m), t: TV.hhmm(Date.now() + (m + 10) * 60000) }) : T("Any Length"), on: max === m, run: set(function () { max = m; }) };
        }));
        row(T("Genre"), [{ label: genre ? genre.name : T("All Genres"), on: true, run: chooseGenre }]);
        go = btn(T("Show the QR Code"), start, "btn--primary", "phone");
        b.appendChild(cell("choose__go")).appendChild(go);
        tiles.push(go);
        nav.setTiles(tiles, at === undefined ? tiles.length - 1 : Math.min(at, tiles.length - 1));
    }
    function chooseGenre() {
        TV.meta.genres(kind === "movies" ? "movie" : "tv").then(function (l) {
            if (stage !== "setup") return;
            // the real genres (a number), not the services and collections
            l = l.filter(function (g) { return typeof g.id === "number"; });
            TV.menu(T("Genre"), [{ label: T("All Genres"), check: !genre, focus: !genre, run: function () { genre = null; setup(nav.index); } }].concat(l.map(function (g) {
                var me = genre && genre.id === g.id;
                return { label: g.name, check: me, focus: me, run: function () { genre = g; setup(nav.index); } };
            })));
        });
    }

    /* ---------- 2. the QR code, who is there, how far they are ---------- */
    var people = null, state = null, winBtn = null, tiles2 = [], bars = {};
    function start() {
        var my = ++busy;
        if (!D.catalog()) { TV.toast(T("Your playlists are still loading.")); return; }
        wait(T("One moment…"));
        R.make("choose").then(function (ref) {
            if (my !== busy || !root) { R.over(ref); return; }
            room = R.enter(ref, { put: heard, who: function (l) { on = l; draw2(); }, state: function (s) { if (s === "gone" && root && stage !== "wins") { TV.toast(T("This room has ended."), true); stop(); close(); } else if (state) state.classList.toggle("is-off", s === "off"); } });
            stage2();
            propose({});
        }, function (e) { if (my !== busy || !root) return; setup(); TV.alert({ title: T("Choose Together"), message: R.why(e) }); });
    }
    function wait(text) { var b = box(); b.appendChild(cell("choose__wait", TV.spinner(72) + "<div>" + esc(text) + "</div>")); stage = "wait"; nav.setTiles([]); }
    function stage2() {
        var b = box(), left = cell("choose__qr"), right = cell("choose__folk"), qr = cell("choose__code"), row = cell("choose__btns");
        stage = "room"; bars = {}; told = false;
        root.className = root.className.replace(/ ?is-(setup|room|wins)/g, "") + " is-room";
        qr.appendChild(TV.qr.canvas(room.link("choose"), 520));
        left.appendChild(qr);
        left.appendChild(cell("choose__scan", "<b>" + esc(T("Scan it with your phone's camera")) + "</b><span>" + esc(T("Free for everyone: no app, no account.")) + "</span>"));
        right.appendChild(cell("choose__title", esc(T("Choose Together"))));
        right.appendChild(state = cell("choose__sub"));
        right.appendChild(people = cell("choose__list"));
        winBtn = btn(T("See the Winners"), finish, "btn--primary", "star");
        var other = btn(T("Other Titles"), function () { propose(allSeen()); }, "", "restart");
        row.appendChild(winBtn); row.appendChild(other);
        // this screen is a phone or a computer: its owner votes here too, in its browser
        tiles2 = [winBtn, other];
        if (TV.TOUCH) { var here = btn(T("Vote Here Too"), function () { if (!TV.openSite(room.link("choose"))) TV.toast(T("Scan the QR code with another phone."), true); }, "", "phone"); row.appendChild(here); tiles2.push(here); }
        right.appendChild(row);
        b.appendChild(left); b.appendChild(right);
        nav.setTiles(tiles2, 0);
        draw2();
    }
    function allSeen() { (deck && deck.l || []).forEach(function (x) { shown[x.it.id] = 1; }); return shown; }
    // the titles: found, then sealed in the room
    function propose(not) {
        var my = ++busy, r = room;
        deck = null; told = false;
        draw2();
        R.pick({ kind: kind, n: N, genre: genre && genre.id, max: kind === "movies" ? max : 0, not: not }).then(function (l) {
            if (my !== busy || room !== r || !r) return;
            if (!l.length && Object.keys(not).length) { shown = {}; propose({}); return; }
            if (!l.length) { stop(); setup(); TV.alert({ title: T("Choose Together"), message: T("Nothing in your playlists fits. Try a longer time or another genre.") }); return; }
            deck = { r: TV.uid(), l: l };
            TV.log("choose: " + l.length + " " + kind + " proposed");
            r.del("win"); r.del("play");
            r.put("deck", { r: deck.r, k: kind, l: l.map(function (x) {
                var m = x.m || {}, rate = m.imdb || m.tmdb || +x.it.rating || 0, plot = String(m.overview || x.it.plot || "");
                return { t: m.title || x.it.title || x.it.name, y: m.year || x.it.year || 0, m: kind === "movies" ? m.runtime || 0 : 0, s: kind === "series" ? m.seasons || 0 : 0, g: (m.genres || []).slice(0, 2).join(", "),
                         r: rate ? Math.round(rate * 10) : 0, p: R.tmdbPath(m.poster), o: plot.length > 260 ? plot.slice(0, 257).replace(/\s+\S*$/, "") + "…" : plot };
            }) });
            wall(l);
            draw2();
        });
    }
    // behind the page, dim: a picture (without words) of one of the titles proposed, another one every 15 s
    var wallT = null;
    function wall(l) {
        var pics = l.map(function (x) { return x.m && x.m.backdrop; }).filter(Boolean), n = 0, box = root && root.querySelector(".choose__wall");
        clearInterval(wallT);
        if (TV.SMALL || !pics.length || !box) return;
        function next() {
            var im = new Image(), u = TV.sized(pics[n++ % pics.length], "w1280");
            im.onload = function () {
                if (!root || !box.parentNode) return;
                var i = el("i"), old = box.lastChild;
                i.style.backgroundImage = TV.cssUrl(u);
                box.appendChild(i);
                setTimeout(function () { i.className = "is-on"; }, 30);
                setTimeout(function () { if (old && old.parentNode) old.parentNode.removeChild(old); }, 1500);
            };
            im.src = u;
        }
        next();
        if (!TV.pref("reduceMotion")) wallT = setInterval(function () { if (!root) { clearInterval(wallT); return; } if (stage === "room") next(); }, 15000);
    }
    function heard(k, o) {
        if (k.indexOf("m:") !== 0 || !o) return;
        var id = k.slice(2), was = folk[id];
        folk[id] = { n: String(o.n || "").slice(0, 20) || T("Guest"), v: deck && o.r === deck.r ? String(o.v || "") : "", d: !!o.d && !!deck && o.r === deck.r };
        if (!was) TV.sound.tick();
        TV.keyAt = Date.now();                                       // somebody is there: no screen saver over the vote
        draw2(id);
        if (stage === "room") check();
    }
    function done(id) { return deck ? folk[id].v.replace(/0/g, "").length : 0; }
    function here(id) { return on.indexOf(id) >= 0; }
    function draw2(only) {
        if (stage !== "room" || !people) return;
        var ids = Object.keys(folk).filter(function (id) { return folk[id].n && (here(id) || done(id)); }), n = deck ? deck.l.length : 0, agreed = common();
        state.innerHTML = esc(!deck ? T("Choosing titles for you…") : !ids.length ? T("Best with two people or more. Alone works too.") : agreed ? (agreed > 1 ? T("{n} titles everyone wants so far", { n: agreed }) : T("One title everyone wants so far")) : T("{n} titles to swipe: right for yes, left for no.", { n: n }));
        if (!ids.length) {
            bars = {};
            people.innerHTML = "<div class='choose__none'><i></i><i></i><i></i><span>" + esc(T("People who join show up here.")) + "</span></div>";
        } else {
            if (people.querySelector(".choose__none")) { people.innerHTML = ""; bars = {}; }
            ids.forEach(function (id) {
                var f = folk[id], b = bars[id], d = done(id), text;
                if (!b) {
                    b = bars[id] = cell("choose__one", "<span class='choose__face'>" + badge(id, f.n, 64) + "</span><span class='choose__who'><b></b><i><u></u></i></span><em></em>");
                    people.appendChild(b);
                }
                b.querySelector("b").textContent = f.n;
                b.querySelector("u").style.transform = "scaleX(" + (n ? d / n : 0) + ")";
                text = !here(id) ? T("Has left") : f.d ? T("Done") : d + " / " + n;
                b.querySelector("em").textContent = text;
                b.querySelector("em").dir = /^\d/.test(text) ? "ltr" : "";
                b.classList.toggle("is-gone", !here(id)); b.classList.toggle("is-done", f.d);
            });
            Object.keys(bars).forEach(function (id) { if (ids.indexOf(id) < 0) { people.removeChild(bars[id]); delete bars[id]; } });
        }
        people.classList.toggle("is-many", ids.length > 5);
        winBtn.classList.toggle("is-off", !anyYes());
    }

    /* ---------- the count ---------- */
    function voters() { return Object.keys(folk).filter(function (id) { return done(id) > 0; }); }
    function anyYes() { return !!deck && voters().some(function (id) { return folk[id].v.indexOf("1") >= 0; }); }
    // the titles every voter there said yes to
    function common() {
        var v = voters(), n = 0;
        if (!deck || v.length < 2) return 0;
        for (var i = 0; i < deck.l.length; i++) if (v.every(function (id) { return folk[id].v.charAt(i) === "1"; })) n++;
        return n;
    }
    /* The three winners: the most yes, then the fewest no (someone who has not seen a title yet is not against it), then
       the best rated */
    function count() {
        var v = voters();
        return deck.l.map(function (x, i) {
            var yes = [], no = 0;
            v.forEach(function (id) { var a = folk[id].v.charAt(i); if (a === "1") yes.push(id); else if (a === "2") no++; });
            return { i: i, it: x.it, m: x.m, yes: yes, no: no, rate: x.m && (x.m.imdb || x.m.tmdb) || 0, all: v.length > 1 && yes.length === v.length };
        }).filter(function (w) { return w.yes.length; }).sort(function (a, b) { return b.yes.length - a.yes.length || a.no - b.no || b.rate - a.rate; }).slice(0, 3);
    }
    // everybody there has finished: the winners by themselves, a moment later (who left does not keep the others waiting)
    function check() {
        var ids = Object.keys(folk).filter(here);
        if (told || !deck || !ids.length || !ids.every(function (id) { return folk[id].d; })) return;
        told = true;
        setTimeout(function () { if (stage === "room" && told) { if (anyYes()) finish(); else nobody(); } }, 900);
    }
    function nobody() {
        TV.alert({ title: T("Nobody Said Yes"), message: T("Not one title was wanted. Shall the TV propose others?"), buttons: [{ label: T("Other Titles"), run: function () { propose(allSeen()); } }, { label: T("Stop"), run: function () { stop(); close(); } }] });
    }

    /* ---------- 3. the winners ---------- */
    function finish() {
        if (!anyYes()) { TV.sound.edge(); return; }
        wins = count(); told = true;
        room.put("win", { r: deck.r, l: wins.map(function (w) { return { i: w.i, y: w.yes.map(function (id) { return folk[id].n; }), all: w.all }; }) });
        TV.log("choose: " + voters().length + " voted, " + wins.length + " winners");
        TV.sound.chime();
        stage = "wins";
        root.className = root.className.replace(/ ?is-(setup|room|wins)/g, "") + " is-wins";
        var b = box(), row = cell("choose__wins"), btns = cell("choose__btns"), tiles = [];
        b.appendChild(cell("choose__title", esc(wins.length > 1 ? T("The Winners") : T("The Winner"))));
        if (voters().length < 2) b.querySelector(".choose__title").textContent = T("Your Picks");
        b.appendChild(cell("choose__sub", esc(T("OK on a poster plays it. Hold OK for its page."))));
        wins.forEach(function (w, n) {
            var m = w.m || {}, c = cell("choose__win" + (n ? "" : " is-first")), p = w.m && w.m.poster || "", bits = [], one = voters().length < 2;
            if (m.year || w.it.year) bits.push(m.year || w.it.year);
            if (kind === "movies" && m.runtime) bits.push(T("ends at {t}", { t: TV.hhmm(Date.now() + m.runtime * 60000) }));
            else if (kind === "series" && m.seasons) bits.push(m.seasons > 1 ? T("{n} seasons", { n: m.seasons }) : T("1 season"));
            c.innerHTML = "<div class='choose__poster'><span>" + esc(m.title || w.it.title || w.it.name) + "</span><i style=\"background-image:" + esc(TV.cssUrl(TV.sized(p, "w500"))).replace(/&quot;/g, "'") + "\"></i></div>" +
                "<div class='choose__name'>" + (wins.length > 1 ? "<b>" + (n + 1) + "</b>" : "") + "<span>" + esc(m.title || w.it.title || w.it.name) + "</span></div><div class='choose__meta'>" + esc(bits.join("  ·  ")) + "</div>" +
                (one ? "" : "<div class='choose__yes'>" + (w.all ? "<strong>" + esc(T("Everyone")) + "</strong>" : "") + "<span>" + w.yes.slice(0, 6).map(function (id) { return badge(id, folk[id].n, 44); }).join("") + "</span></div>" +
                "<div class='choose__names'>" + esc(w.yes.map(function (id) { return folk[id].n; }).join(", ")) + "</div>");
            c._run = function () { play(w); };
            c._long = function () { TV.detail.open(w.it); };
            row.appendChild(c); tiles.push(c);
        });
        b.appendChild(row);
        var more = btn(T("Keep Choosing"), again, "", "phone"), other = btn(T("Other Titles"), function () { stage2(); propose(allSeen()); }, "", "restart");
        btns.appendChild(more); btns.appendChild(other); b.appendChild(btns);
        nav.setTiles(tiles.concat([more, other]), 0);
    }
    // back to the phones: their answers are kept
    function again() { if (room) room.del("win"); stage2(); told = true; }
    function play(w) {
        var it = w.it, r = room;
        if (r) { r.put("play", { r: deck.r, i: w.i }); r.end(2500); }
        room = null; stop(); close();
        if (it.kind === "movie") { TV.detail.play(it, 0); return; }
        // a series: its first episode (nobody has begun it: js/room.js pick)
        D.seriesInfo(it).then(function (info) {
            var ss = info && info.seasons || {}, k = Object.keys(ss).map(Number).filter(function (n) { return n > 0 && ss[n].length; }).sort(function (a, b) { return a - b; })[0], e = k && ss[k][0];
            if (e) TV.detail.playVersion(it, { season: e.season, episode: e.episode }, 0); else TV.detail.open(it);
        }, function () { TV.detail.open(it); });
    }

    TV.choose = {
        open: open, isOpen: function () { return !!root; },
        // a row of Settings (js/settings.js), beside Watch Together
        row: function () { return { label: T("Choose Together"), acc: "chevron", icon: TV.supporter() ? "thumbsUp" : "lock", desc: T("Each of you swipes titles you have on a phone, and the TV shows the ones you all want to watch."), run: function () { open(); } }; },
        debug: function () { return { stage: stage, room: room && room.ref, deck: deck && { r: deck.r, n: deck.l.length, l: deck.l.map(function (x) { return (x.m && x.m.title) || x.it.title || x.it.name; }) }, folk: folk, on: on, wins: wins.map(function (w) { return { t: w.m && w.m.title, i: w.i, yes: w.yes.length, all: w.all }; }) }; }
    };
})(window);
