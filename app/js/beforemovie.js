/* ============================================================
   beforemovie.js (3.1, #197): Before the Movie, the trailers of Showtime
   (js/showtime.js, js/showhall.js), as at the cinema.

   Settings > Playback > Before the Movie, and Showtime's own menu: off, one
   trailer (at first) or two. They come from your My List, then your Top
   Picks, then what everyone is watching: a film of your playlist first.
   Never the one you are about to watch, never one you have watched, never
   one a kids profile may not see, nor one for grown-ups before a film for
   everyone; and not one of the last ones shown.

   While it plays: Up adds it to My List (a film your playlists do not have:
   to the ones you wait for, js/releases.js), any other key goes on, Back
   goes to the film. A trailer that shows nothing after 4 seconds is left
   out by itself.

   YouTube's player is js/preview.js's, with all its limits (where it cannot
   play there is no option and no trailer). The film is opened only once the
   trailers are gone: a TV has one video decoder.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;
    var NO_PICTURE = 4000, WORDS = 2400, KEEP = 16;

    // not on a phone (upright, js/preview.js has none; and its screen turns for the film)
    function can() { return !!(TV.preview && TV.preview.frame && TV.preview.can()) && !TV.PHONE && !!(TV.meta && TV.meta.enabled && TV.meta.enabled()); }
    function count() { var n = +TV.pref("showTrailers"); return n === 0 || n === 2 ? n : 1; }
    // how many before this one: none in Watch Together (everyone's film starts together), nor with Reduce Motion or Light Mode
    function wanted() { return can() && !TV.SMALL && !TV.pref("reduceMotion") && !(TV.party && TV.party.active()) ? count() : 0; }
    function choices() { return [[0, T("Off")], [1, T("One Trailer")], [2, T("Two Trailers")]]; }
    function word() { return choices()[count()][1]; }

    /* ---------- which ones ---------- */
    function shown() { var l = TV.load("showTrailers", []); return Array.isArray(l) ? l : []; }
    function note(yt) { TV.save("showTrailers", [yt].concat(shown().filter(function (x) { return x !== yt; })).slice(0, KEEP)); }
    function titleOf(x) { return String(x.t || x.title || x.name || "").toLowerCase(); }
    /* pick(film, n): up to n of { yt, title, year, item (of your playlist) or out (js/releases.js's: not in it) } */
    function pick(film, n) {
        var out = [], old = [], used = {}, seen = shown(), kid = TV.profiles.isKid(), asked = 0, until = Date.now() + 9000;
        used[titleOf(film)] = 1;
        function mine(l) { return (l || []).filter(function (x) { return x && x.kind === "movie" && x.id !== film.id && !D.catOf(x).adult && !D.isHidden(x) && !D.watched(x); }).slice(0, 30); }
        function full() { return out.length >= n || asked >= 14 || Date.now() > until; }
        // one title after the other: its trailer, if it has one and it may be shown
        function each(l, family) {
            return l.reduce(function (p, x) {
                return p.then(function () {
                    var t = titleOf(x);
                    if (full() || used[t]) return;
                    used[t] = 1; asked++;
                    return TV.meta.lookup(x.kind ? x : { id: "show:" + x.id, kind: "movie", title: x.t, name: x.t, year: x.y }, x.kind ? undefined : x.id).then(function (m) {
                        if (!m || !m.trailer) return;
                        return Promise.all([TV.meta.trailerOk(m), family ? TV.meta.certs("movie", m.tmdbId).then(TV.meta.forAll) : true]).then(function (ok) {
                            if (!ok[0] || !ok[1]) return;
                            var r = { yt: m.trailer, title: m.title || x.title || x.t || x.name, year: m.year || x.year || x.y || "", item: x.kind ? x : null, out: x.kind ? null : x };
                            (seen.indexOf(r.yt) >= 0 ? old : out).push(r);
                        });
                    }).then(null, function () {});
                });
            }, Promise.resolve());
        }
        // a film for everyone: trailers for everyone (js/meta.js forAll: under 10 years, where it is rated)
        return TV.meta.allAges(film).then(null, function () { return false; }).then(function (family) {
            family = family === true;
            return each(mine(D.itemsIn("movies", "mylist")), family)
                .then(function () { return full() ? null : each(mine(TV.topPicks ? TV.topPicks() : []), family); })
                .then(function () { return full() ? null : each(mine(D.itemsIn("movies", "trend")), family); })
                // what your playlist does not have: not on a kids profile (its films are the ones it was given)
                .then(function () { return full() || kid ? null : TV.meta.trending("movie").then(function (l) { return each(l.slice(0, 20), family); }); });
        }).then(function () {
            // all of them shown already: the one shown the longest ago, never the last one
            old.sort(function (a, b) { return seen.indexOf(b.yt) - seen.indexOf(a.yt); });
            while (out.length < n && old.length && old[0].yt !== seen[0]) out.push(old.shift());
            return out.slice(0, n);
        });
    }

    /* ---------- playing them ----------
       reel(host, film, n): get() finds them and brings the first one, muted, behind the curtain; show(end) from the moment
       it may be seen; end() once they are all over; key(code), tap(what was touched), stop() */
    function reel(host, film, n) {
        var list = null, i = -1, cur = null, box = null, endFn = null, open = false, over = false, tick = null, F = TV.preview.frame;
        function get() {
            if (list || over) return;
            list = [];
            TV.ytPlaying = true;                                            // nothing heavy meanwhile (js/podcasts.js, js/saver.js)
            pick(film, n).then(function (l) {
                if (over) return;
                list = l; list.found = true;
                TV.log("before the movie: " + (l.length ? l.map(function (x) { return x.title; }).join(", ") : "no trailer found"));
                next();
            }, function () { list.found = true; next(); });
        }
        function next() {
            drop();
            if (over) return;
            i++;
            if (i >= list.length) { if (open) finish(); return; }
            make(list[i]);
        }
        function make(r) {
            if (!box) { box = el("div", "bm"); host.appendChild(box); document.documentElement.classList.add("bm-on"); }
            var w = cur = { r: r, f: document.createElement("iframe"), b: el("div", "bm__in"), at: Date.now(), on: false };
            w.b.appendChild(w.f); w.b.appendChild(bar(w)); box.appendChild(w.b);
            F.to(w.f, r.yt);
            /* the whole 16:9 picture on the screen, a little bigger: YouTube's marks are in its corners. (js/preview.js draws it
               35 % bigger behind a page: too much for a trailer you look at) */
            var W = box.offsetWidth, H = box.offsetHeight, wd = Math.round(Math.max(Math.min(W, H * 16 / 9), H > W ? 0 : W) * 1.13), ht = Math.round(wd * 9 / 16);
            w.f.style.width = wd + "px"; w.f.style.height = ht + "px"; w.f.style.marginLeft = -Math.round(wd / 2) + "px"; w.f.style.marginTop = -Math.round(ht / 2) + "px";
            clearInterval(tick);
            tick = setInterval(function () {
                if (cur !== w || !open || w.going) return;
                // counted from when it could be seen: what the curtain hides may take its time
                if (!w.playing && Date.now() - Math.max(w.at, w.from || 0) > NO_PICTURE) { TV.log("before the movie: no picture after 4 s, left out"); next(); }
            }, 200);
        }
        function bar(w) {
            var r = w.r, b = el("div", "bm__bar");
            b.innerHTML = "<div class='bm__what'><b>" + esc(r.title) + "</b>" + (r.year ? "<span>" + esc(String(r.year)) + "</span>" : "") + "</div><div class='bm__keys'><div class='bm__key bm__key--list'></div><div class='bm__key bm__key--skip'><i>OK</i>" + esc(T("Skip")) + "</div></div>";
            w.bar = b; mark(w);
            return b;
        }
        function kept(r) { return r.item ? D.inMyList(r.item.id) : TV.releases && TV.releases.isWaiting(r.out.id); }
        function mark(w) { var on = kept(w.r); w.bar.querySelector(".bm__key--list").innerHTML = "<i>" + TV.icon(on ? "check" : "up", 22) + "</i>" + esc(on ? T("My List") : T("Add to My List")); }
        function toggle() {
            var w = cur;
            if (!w || !w.on || w.going) return;
            if (w.r.item) { D.toggleMyList(w.r.item.id); TV.sound.select(); }
            else TV.releases.wait(w.r.out, !kept(w.r));
            mark(w); words(w);
        }
        // its name and the two keys, for a moment (again when My List changes)
        function words(w) { w.bar.classList.add("is-on"); clearTimeout(w.t); w.t = setTimeout(function () { w.bar.classList.remove("is-on"); }, 7000); }
        // seen once it is wanted, and what YouTube draws over its first two seconds (its title, a pause mark) is gone
        function see() {
            var w = cur;
            if (!w || w.on || !open || !w.playing) return;
            var left = WORDS - (Date.now() - w.playing);
            if (left > 0) { setTimeout(function () { if (cur === w) see(); }, left + 10); return; }
            w.on = true; note(w.r.yt);
            F.cmd(w.f, "unmute");
            w.b.classList.add("is-on");
            setTimeout(function () { if (cur === w) words(w); }, 700);
        }
        function said(ev) {
            var w = cur, m;
            if (!w || !w.f || ev.source !== w.f.contentWindow) return;
            try { m = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
            m = F.heard(m);
            if (!m) return;
            if (m.error !== undefined && m.error !== null) { TV.log("before the movie: YouTube refused a trailer (" + m.error + ")"); if (!w.going) next(); return; }
            if (m.muted === 1 && !w.told) { w.told = true; F.cmd(w.f, "play"); return; }
            if (m.state === 1 && !w.playing) { w.playing = Date.now(); see(); return; }
            // its end, before YouTube draws its own last screen
            if (w.playing && !w.going && ((m.d > 0 && m.t > 0 && m.d - m.t < 1.4) || m.state === 0)) leave();
        }
        // it goes to the black of the hall, then the next one
        function leave() {
            var w = cur;
            if (!w || w.going) return;
            w.going = true;
            F.cmd(w.f, "mute");
            w.b.classList.remove("is-on");
            setTimeout(function () { if (cur === w) next(); }, w.on ? 380 : 0);
        }
        function drop() {
            var w = cur;
            cur = null; clearInterval(tick);
            if (!w) return;
            clearTimeout(w.t);
            F.cmd(w.f, "mute"); F.cmd(w.f, "pause");
            try { w.f.src = "about:blank"; } catch (e) {}                    // its decoder at once: the film needs it
            if (w.b.parentNode) w.b.parentNode.removeChild(w.b);
        }
        function finish() { if (over) return; var fn = endFn; stop(); if (fn) fn(); }
        function stop() {
            if (over) return;
            over = true; endFn = null;
            drop();
            TV.ytPlaying = false;
            global.removeEventListener("message", said);
            document.removeEventListener("visibilitychange", hidden);
            document.documentElement.classList.remove("bm-on");
            if (box && box.parentNode) box.parentNode.removeChild(box);
            if (now === me) now = null;
        }
        // APL TV leaves the screen: it waits
        function away(yes) { if (cur && cur.playing) F.cmd(cur.f, yes ? "pause" : "play"); }
        function hidden() { away(!!document.hidden); }
        global.addEventListener("message", said);
        document.addEventListener("visibilitychange", hidden);
        var me = now = {
            get: get, stop: stop, finish: finish, away: away,
            show: function (end) {
                if (over) { end(); return; }
                endFn = end; open = true;
                if (cur) cur.from = Date.now();
                if (list && list.found && i >= list.length) { finish(); return; }
                see();
                // still looking for one (a slow network): the hall does not wait more than for a picture
                setTimeout(function () { if (open && !over && !cur && !(list && list.found)) finish(); }, NO_PICTURE);
            },
            key: function (code) { if (code === TV.KEY.UP) toggle(); else if (cur && cur.on) { TV.sound.tick(); leave(); } else if (cur) next(); else finish(); },
            tap: function (e) { var b = e.closest && e.closest(".bm__key--list"); if (!b) return false; toggle(); return true; },
            what: function () { return { list: (list || []).map(function (x) { return { title: x.title, yt: x.yt, mine: !!x.item }; }), i: i, on: !!(cur && cur.on), playing: !!(cur && cur.playing) }; }
        };
        return me;
    }
    var now = null;
    // Android: APL TV left the screen (js/preview.js: its page is not told); memory short: no trailer any more
    if (TV.blackbox && TV.blackbox.away) { var was = TV.blackbox.away; TV.blackbox.away = function (on) { if (now) now.away(!!on); return was.apply(this, arguments); }; }
    if (TV.onMemoryLow) TV.onMemoryLow(function () { if (!now) return ""; now.finish(); return "trailer before the movie"; });

    // Settings > Playback (js/settings.js)
    function row(choiceRow) {
        return can() && !TV.SMALL && TV.supporter && TV.supporter() ? choiceRow(T("Before the Movie"), "showTrailers", choices(), T("With Showtime, a trailer before your movie, as at the cinema: from your My List and your Top Picks first. OK skips it, Up adds it to My List.")) : null;
    }
    // Showtime's menu (js/showtime.js): its next choice each time
    function item() { return can() && !TV.SMALL && !TV.pref("reduceMotion") ? { label: T("Before the Movie") + "  ·  " + word(), icon: "film", next: function () { TV.setPref("showTrailers", (count() + 1) % 3); } } : null; }

    TV.beforeMovie = { can: can, wanted: wanted, reel: reel, row: row, item: item, _: { pick: pick, shown: shown, now: function () { return now; } } };
})(window);
