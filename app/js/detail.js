/* ============================================================
   detail.js: a movie's or a series' page, Apple TV style.
   The first screen: backdrop, the title's logo, IMDb rating, year,
   genres, runtime, the real plot (TMDB, in your language), the buttons,
   director and cast, all laid out one under the other (nothing can
   overlap, however long the plot is). Below, as you go down: seasons and
   episodes (watched ones ticked), the movie's saga, "More Like This"
   (TMDB's recommendations found in your catalog) and the cast.
   OK held: watched / not watched, hide this title.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var root, inner, bgEl, item = null, meta = null, btnNav = null, zone = "btns", zones = ["btns"], isOpen = false, token = 0;
    var seasons = {}, seasonKeys = [], infoErr = "", seasonIndex = 0, seasonEls = [], seasonRow = null, epStrip = null, tmdbTv = 0;
    var certInfo = null, mainEl, sectionEl, castStrip = null, castEl = null, extras = [], extraLists = {}, onCloseCb = null, history = [], lastClosed = null;
    var own = null, ownOn = false;

    /* (2.2, #104) Playlist Information First (an Xtream playlist's setting, off by default): the playlist's own values,
       field by field (its plot, genres, director, cast, runtime, year, rating, age rating, backdrop), from its list or
       from the title's own answer (get_vod_info, get_series_info); TMDB's only for what it lacks or gives unusable (a
       runtime of 0, an empty backdrop). The logo, the trailer and the rows below still come from TMDB. */
    function listOf(v, re) {
        var l = Array.isArray(v) ? v.map(function (x) { return x && typeof x === "object" ? x.name : x; }) : String(v || "").split(re || /\s*,\s*/);
        return l.map(function (x) { return String(x || "").trim(); }).filter(function (x) { return x.length > 1; });
    }
    function ownOf(i) {
        i = i || {};
        var o = {}, plot = String(i.plot || i.description || "").trim();
        if (plot.length > 3) o.overview = plot;
        var g = listOf(i.genre || i.genres, /\s*[,|\/]\s*/); if (g.length) o.genres = g;
        var d = listOf(i.director || i.directors); if (d.length) o.director = d;
        var c = listOf(i.cast || i.actors); if (c.length) o.cast = c;
        var secs = parseInt(i.duration_secs, 10) || 0, hms = /^(\d+):(\d\d)(?::(\d\d))?$/.exec(String(i.duration || "").trim());
        if (!secs && hms) secs = hms[3] !== undefined ? hms[1] * 3600 + hms[2] * 60 + +hms[3] : hms[1] * 60 + +hms[2];
        if (!secs && parseInt(i.episode_run_time, 10) > 0) secs = parseInt(i.episode_run_time, 10) * 60;
        if (secs >= 60) o.runtime = Math.round(secs / 60);
        var r = parseFloat(String(i.rating || "").replace(",", "."));
        if (r > 0 && r <= 10) o.rating = r;
        var y = parseInt(String(i.releasedate || i.releaseDate || i.release_date || i.year || "").slice(0, 4), 10);
        if (y > 1880 && y < 2100) o.year = y;
        var bd = Array.isArray(i.backdrop_path) ? i.backdrop_path[0] : i.backdrop_path;
        if (bd && /^https?:\/\//i.test(bd)) o.backdrop = bd;
        var age = String(i.age || i.mpaa_rating || i.certification || "").trim();
        if (age && age.length <= 12 && /[0-9A-Za-z]/.test(age)) o.age = age;
        return o;
    }
    // TMDB's page with the playlist's values over it
    function withOwn(m, it) {
        if (!ownOn) return m;
        var x = {}, o = own || {};
        Object.keys(m).forEach(function (k) { x[k] = m[k]; });
        x.title = it.title || it.name || m.title;
        ["overview", "genres", "director", "cast", "runtime", "backdrop"].forEach(function (k) { if (o[k]) x[k] = o[k]; });
        x.year = o.year || it.year || m.year;
        // its own rating with its own mark, not as IMDb's
        var rate = o.rating || it.rating;
        if (rate) { x.imdb = 0; x._rate = rate; }
        if (o.age) x._age = o.age;
        return x;
    }
    // the playlist's backdrop stays: TMDB's comes only when it has none
    function ownBg(it) { return ownOn && !!((own && own.backdrop) || it.backdrop); }

    function build() {
        root = TV.$("detail");
        root.innerHTML = "";
        bgEl = el("div", "detail__bg");
        root.appendChild(bgEl);
        root.appendChild(el("div", "detail__scrim"));
        inner = el("div", "detail__in" + (TV.NATIVE ? " nat-y nat-page" : ""));         // (2.1) a phone: the page scrolls itself (css/tv2.css .nat-page)
        root.appendChild(inner);
    }

    /* (2.0) A phone: the picture at 780 px (as the page's own, ui.js TV.bg), decoded in 270 ms on a Galaxy S7 at 1280.
       Only the last one asked is put: the playlist's picture then TMDB's a moment later were both decoded and drawn. */
    var bgTok = 0, bgUrl = "", openAt = 0;
    function setBg(url) {
        url = TV.sized(url, TV.PHONE ? "w780" : "w1280");
        var mine = ++bgTok;
        if (!url || url === bgUrl) return;
        var im = new Image();
        im.onload = function () {
            if (mine !== bgTok) return;
            if (!bgUrl && TV.motion && !TV.PORTRAIT) TV.motion.settle(bgEl, Date.now() - openAt > 120);      // (2.6) js/motion.js
            bgUrl = url;
            bgEl.style.backgroundImage = TV.cssUrl(url); var c = bgEl.querySelector("canvas"); if (c) bgEl.removeChild(c);
            // (iPhone 08/12) upright, the picture is a banner at the top of the page that scrolls with it (css/tv2.css .detail__in::before)
            root.style.setProperty("--dbg", TV.cssUrl(url));
        };
        im.src = url;
    }
    /* No backdrop (#49: a portal's series without TMDB, the page was all black): its poster behind, drawn small and
       stretched by the browser, blurred that way without a filter (cheap on an LG), darkened by the page's shade */
    function posterBg(url, my) {
        url = TV.sized(url, "w342");
        if (!url) return;
        var im = new Image();
        im.onload = function () {
            if (my !== token || bgEl.style.backgroundImage) return;
            var c = document.createElement("canvas"), w = 24, h = Math.max(1, Math.round(w * im.height / im.width));
            c.width = w; c.height = h; c.className = "detail__poster";
            try { c.getContext("2d").drawImage(im, 0, 0, w, h); } catch (e) { return; }
            var old = bgEl.querySelector("canvas"); if (old) bgEl.removeChild(old);
            bgEl.appendChild(c);
        };
        im.src = url;
    }

    function open(it, opts) {
        if (!root) build();
        opts = opts || {};
        // (2.5.8) a title of an addon's catalog that your playlists have too: theirs (js/data.js ownCopy)
        if (!opts.back && !opts.playEp) it = D.ownCopy(it);
        // Opened from an actor's page or from "More Like This": Back comes back to the title before
        if (opts.push && item && isOpen) history.push(item);
        else if (opts.push && item && !isOpen && lastClosed) history.push(lastClosed);
        else if (!opts.push && !opts.back) history = [];
        // a new title starts on its first button (Play): the button kept from the title before made OK play its trailer
        own = null; ownOn = !!(D.ownInfo && D.ownInfo(it));
        item = it; meta = null; certInfo = null; seasons = {}; seasonKeys = []; infoErr = ""; seasonIndex = 0; epStrip = null; castStrip = null; extras = []; extraLists = {}; zone = "btns"; tmdbTv = 0; btnNav = null;
        var my = ++token;
        stopSearch();
        // its Stremio versions asked again at each opening (from the cache, at once): Stream Filters changed since are applied
        it._sUrl = "";
        isOpen = true;
        metaTried = false; certTried = false; holdUntil = Date.now() + 600;
        inner.classList.add("is-waiting");
        setTimeout(function () { if (my === token) revealIfReady(); }, 620);
        root.classList.add("is-open");
        bgEl.style.backgroundImage = ""; bgUrl = ""; root.style.removeProperty("--dbg");
        setBg(it.backdrop || "");
        var oldC = bgEl.querySelector("canvas"); if (oldC) bgEl.removeChild(oldC);
        if (!it.backdrop && it.poster) posterBg(TV.meta.cover(it), my);
        inner.scrollTop = 0;
        draw();
        openAt = Date.now();
        TV.pushNav(screen);
        if (TV.themeMusic) TV.themeMusic.start(it);         // (2.6) js/thememusic.js
        // (2.4.7, #166) its trailer behind the page, as on Home (js/preview.js: Trailer Previews, its delay and its sound)
        if (TV.preview) TV.preview.want("detail", it, function () { return isOpen && item === it && TV.topNav() === screen; }, bgEl);
        var t0 = Date.now();
        // Stremio: a movie's streams join its Versions (a title of the playlist is found in Stremio by its IMDb id, from TMDB)
        stremioFor(it, null, my);
        // TMDB at once: usually already known from the covers, so the page is complete in its first frame
        TV.meta.lookup(it, (it._ref && it._ref.id) || it.tmdb).then(function (m) {
            if (my === token) { metaTried = true; if (!m || !m.tmdbId) { certTried = true; revealIfReady(); } }
            if (my === token && m && m.logo && !logoSeen[m.logo]) {
                var lim = new Image();
                lim.onload = lim.onerror = function () { logoSeen[m.logo] = lim.naturalWidth > 0 ? 1 : -1; if (my === token) { drawSoon(); revealIfReady(); } };
                lim.src = m.logo;
            }
            if (my === token && !m && !meta) stremioByName(it, my);
            if (my !== token || !m || meta) return;
            meta = m;
            stremioFor(it, m, my);
            if (it.kind === "series") tmdbTv = m.tmdbId;
            if (m.backdrop && !ownBg(it)) setBg(m.backdrop);
            drawSoon();
            loadExtras(my);
            if (TV.DEV) TV.log("detail complete in " + (Date.now() - t0) + " ms");
        });
        var provider = it.kind === "movie" ? D.vodInfo(it) : (TV.instant && TV.instant.info(it)) || D.seriesInfo(it);      // (3.0) asked before OK
        // (2.1) the provider did not answer (HTTP 502...): TMDB's page all the same, and for a series, why there are no
        // episodes and a button to ask again (the page stayed without them, nothing said)
        provider = provider.catch(function (e) {
            TV.log("detail: " + (e && e.message));
            if (my === token && it.kind === "series") { infoErr = (e && e.message) || "error"; drawSoon(); }
            return null;
        });
        provider.then(function (info) {
            if (my !== token) return null;
            var tmdbId = 0;
            if (ownOn && info && info.info) { own = ownOf(info.info); if (own.backdrop) setBg(own.backdrop); }
            if (it.kind === "movie" && info && info.info) {
                tmdbId = parseInt(info.info.tmdb_id, 10) || 0;
                it._plot = info.info.plot || info.info.description || "";
                it._dur = parseInt(info.info.duration_secs, 10) || 0;
                if (!it.backdrop && info.info.backdrop_path && info.info.backdrop_path[0]) { it.backdrop = info.info.backdrop_path[0]; setBg(it.backdrop); }
            }
            if (it.kind === "series" && info) {
                seasons = info.seasons || {};
                if (it._imdb) setTimeout(function () { addStremioEps(it, my); }, 0);
                seasonKeys = Object.keys(seasons).filter(function (k) { return seasons[k].length; }).sort(function (a, b) { return a - b; });
                tmdbId = parseInt(info.info && (info.info.tmdb || info.info.tmdb_id), 10) || 0;
                if (!it.plot && info.info && info.info.plot) it.plot = info.info.plot;
                var start = startEp();
                if (start) seasonKeys.forEach(function (k, i) { if (seasons[k].indexOf(start.ep) >= 0) seasonIndex = i; });
                // another version chosen during an episode (its sound in your language): the same episode, where it was
                if (opts.playEp) {
                    var want = opts.playEp, found = null;
                    seasonKeys.forEach(function (k, i) { (seasons[k] || []).forEach(function (e) { if (!found && (want.id != null ? String(e.id) === String(want.id) : +e.season === +want.season && +e.episode === +want.episode)) { found = e; seasonIndex = i; } }); });
                    opts.playEp = null;
                    if (found) setTimeout(function () { if (my === token) playEp(found, want.pos); }, 0);
                    else TV.toast(T("This episode is not in that version."));
                }
            }
            drawSoon();
            return meta && (!tmdbId || meta.tmdbId === tmdbId) ? meta : TV.meta.lookup(it, tmdbId);
        }).then(function (m) {
            if (my !== token || !m) return;
            var changed = m !== meta;
            meta = m;
            if (it.kind === "series") tmdbTv = m.tmdbId;
            if (changed && m.backdrop && !ownBg(it)) setBg(m.backdrop);
            if (changed) { drawSoon(); extraLists = {}; loadExtras(my); }
            stremioFor(it, m, my);
            if (it.kind === "series") enrichSeason();
        }).catch(function (e) { TV.log("detail: " + e.message); });
        onCloseCb = opts.onClose || null;
    }

    function close() {
        if (history.length) { var prev = history.pop(); token++; open(prev, { back: true }); return; }
        token++;
        stopSearch();
        lastClosed = item;
        isOpen = false;
        if (TV.themeMusic) TV.themeMusic.stop();
        if (TV.preview) TV.preview.leave("detail");
        if (TV.instant) TV.instant.leave("detail");
        root.classList.remove("is-open");
        TV.popNav(screen);
        if (onCloseCb) onCloseCb();
        if (TV.shell) TV.shell.refreshView();
    }

    /* ---------- the saga and "More Like This", found in your catalog ---------- */
    function makeVideo(v) {
        var c = el("div", "card card--video");
        c.innerHTML = "<div class='card__art' style=\"background-image:url('https://i.ytimg.com/vi/" + esc(v._yt) + "/mqdefault.jpg')\"><span class='card__play'>" + TV.icon("play", 34) + "</span></div>" +
            "<div class='card__t'>" + esc(v.title) + "</div><div class='card__s'>" + esc(T(v.type)) + "</div>";
        return c;
    }
    function loadExtras(my) {
        if (!meta || !meta.tmdbId) { certTried = true; revealIfReady(); return; }
        TV.meta.certs(item.kind === "series" ? "tv" : "movie", meta.tmdbId).then(function (c) {
            if (my !== token) return;
            certTried = true;
            if (c) { certInfo = c; drawSoon(); } else revealIfReady();
        }, function () { if (my === token) { certTried = true; revealIfReady(); } });
        var kind = item.kind === "series" ? "tv" : "movie", part = item.kind === "series" ? "series" : "movies", mine = D.versionKey(item);
        function oneEach(found) {
            var seen = {}, out = [];
            found.forEach(function (x) {
                if (D.versionKey(x) === mine || (x._ref && x._ref.id === meta.tmdbId) || D.isHidden(x) || (TV.pref("showAdult") ? false : D.catOf(x).adult)) return;
                var k = x._ref && x._ref.id ? "t" + x._ref.id : D.versionKey(x);
                if (seen[k]) return;
                seen[k] = 1; out.push(x);
            });
            return out;
        }
        if (kind === "movie" && meta.collection) TV.meta.collection(meta.collection.id).then(function (parts) {
            if (my !== token || !parts.length) return null;
            return D.findTitles(part, parts).then(function (found) {
                var l = oneEach(found);
                if (my !== token || !l.length) return;
                extraLists.saga = { title: meta.collection.name || T("The Saga"), items: l };
                drawSoon();
            });
        });
        // (2.0) the extras: making-of, behind the scenes, bloopers… played in the app's YouTube player
        TV.meta.trailerOk({ kind: kind, tmdbId: meta.tmdbId }).then(function (ok) { return ok ? TV.meta.extrasOf(kind, meta.tmdbId, meta) : []; }).then(function (list) {
            if (my !== token || !list.length) return;
            extraLists.bonus = { title: T("Extras"), items: list.map(function (v) { return { _yt: v.id, title: v.title, type: v.type }; }), video: true };
            drawSoon();
        });
        TV.meta.similar(kind, meta).then(function (list) {
            if (my !== token || !list.length) return null;
            // (2.0) well rated ones, one per saga, not this title's saga (its own row)
            list = TV.meta.goodOnes(list, 8, meta.title);
            return D.findTitles(part, list).then(function (found) {
                var l = oneEach(found).slice(0, 30);
                if (my !== token || !l.length) return;
                extraLists.similar = { title: T("More Like This"), items: l };
                drawSoon();
            });
        });
        // The director's other movies (a series: its creator's other series)
        var who = (meta.directors || [])[0];
        if (who && who.id) TV.meta.byPerson(who.id, kind).then(function (list) {
            if (my !== token || !list.length) return null;
            return D.findTitles(part, list).then(function (found) {
                var l = oneEach(found).slice(0, 30);
                if (my !== token || !l.length) return;
                extraLists.director = { title: kind === "movie" ? T("Directed by {name}", { name: who.name }) : T("From {name}", { name: who.name }), items: l };
                drawSoon();
            });
        });
    }

    /* ---------- where a series starts again: the episode in progress, or the next one after a watched one ---------- */
    function allEps() { var all = []; seasonKeys.forEach(function (k) { all = all.concat(seasons[k]); }); return all; }
    function startEp() {
        var r = D.resumeOf(item.id), ep = r && r.ep ? findEp(r.ep) || epByNum(r.sn, r.en) : null;
        if (!ep) return null;
        if (r.upNext) return { ep: ep, pos: 0, next: true };                 // set when the episode before was finished
        var er = D.resumeOf(item.id + "|" + ep.id);
        if (D.watched(item, ep)) { var n = nextEp(ep); return n ? { ep: n, pos: 0, next: true } : { ep: ep, pos: 0, next: false }; }
        return { ep: ep, pos: er ? er.pos : (r.pos || 0), next: false };
    }
    function seasonDone(k) { var l = seasons[k] || []; return l.length > 0 && l.every(function (e) { return D.watched(item, e); }); }

    /* ---------- drawing ---------- */
    // (2.4.7) the icon of the button just used gives a small bounce (css/tv2.css .is-lively)
    function popped() { var ic = inner.querySelector(".detail__btns .btn.is-focused svg"); if (ic) ic.classList.add("is-pop"); }
    var drawnAt = "";
    function placeOf() { var r = D.resumeOf(item.id); return r ? [r.at, r.pos, r.ep, r.done].join() : ""; }
    function draw() {
        var it = item, m = withOwn(meta || {}, item);
        drawnAt = placeOf();
        var keepZone = zone, keepBtn = btnNav ? btnNav.index : 0, keep = {};
        if (epStrip) keep.eps = epStrip.index;
        if (castStrip) keep.cast = castStrip.index;
        extras.forEach(function (x) { keep[x.id] = x.strip.index; });
        // (2.1.3) a phone: where the page was scrolled (each new detail drew it again, and it went back to its top)
        var keepY = TV.NATIVE ? inner.scrollTop : 0;
        // (2.4.7) drawn again while its lines come in (its logo, its age rating): they go on from where they were
        if (arriveAt) {
            var left = TV.motion ? TV.motion.words(root) : 0;
            if (left > 0) arriveAt = Date.now() + left;
            inner.style.setProperty("--late", Math.round(arriveAt - Date.now()) + "ms");
        }
        inner.innerHTML = "";

        // ---- the first screen: everything one under the other, anchored at the bottom ----
        mainEl = el("div", "detail__main");
        var title = el("div", "detail__title", esc(m.title || it.title || it.name));
        if (m.logo && logoSeen[m.logo] === 1) { var lg0 = el("img", "detail__logo"); lg0.src = m.logo; lg0.alt = m.title || it.title || it.name || ""; mainEl.appendChild(lg0); }
        else {
            mainEl.appendChild(title);
            if (m.logo && logoSeen[m.logo] !== -1) { var im = el("img", "detail__logo"); im.onload = function () { logoSeen[m.logo] = 1; if (title.parentNode) title.parentNode.replaceChild(im, title); }; im.src = m.logo; }
        }
        var bits = [];
        var age = m._age ? "<span class='age'>" + esc(m._age) + "</span>" : TV.meta.certBadge(certInfo);
        if (age) bits.push(age);
        if (m.imdb) bits.push(TV.meta.imdbBadge(m.imdb));
        else if (m._rate || it.rating) bits.push("<span>★ " + TV.meta.fmt(m._rate || it.rating) + "</span>");
        if (m.year || it.year) bits.push("<span>" + (m.year || it.year) + "</span>");
        if (m.genres && m.genres.length) bits.push("<span>" + esc(m.genres.join(TV.comma)) + "</span>");
        if (it.kind === "movie" && (m.runtime || it._dur)) bits.push("<span>" + esc(TV.runtime(m.runtime || Math.round(it._dur / 60))) + "</span>");
        if (it.kind === "series" && (seasonKeys.length || m.seasons)) { var n = seasonKeys.length || m.seasons; bits.push("<span>" + esc(n > 1 ? T("{n} seasons", { n: n }) : T("1 season")) + "</span>"); }
        var cat = D.catOf(it);
        if (cat.tag) bits.push("<span class='badge'>" + esc(cat.tag) + "</span>");
        if (it.kind === "movie" && D.watched(it)) bits.push("<span class='detail__seen'>" + TV.icon("check", 24) + esc(T("Watched")) + "</span>");
        mainEl.appendChild(el("div", "detail__meta", bits.join("<span class='dot'></span>")));
        TV.trimDots(mainEl.lastChild);
        if (m.tagline) mainEl.appendChild(el("div", "detail__tagline", esc(m.tagline)));
        var plot = m.overview || it._plot || it.plot || "", descEl = el("div", "detail__desc", esc(plot || (meta === null ? "" : T("No description available."))));
        /* (2.4.6, Reddit) a long synopsis stops after a few lines: Up from the buttons (or a tap) opens all of it. "More"
           only when some of it is hidden, measured once it is on the screen (clipDesc) */
        descFull = plot ? { title: m.title || it.title || it.name, text: plot, el: descEl } : null;
        mainEl.appendChild(descEl);

        var r = D.resumeOf(it.id), start = it.kind === "series" ? startEp() : null;
        if (it.kind === "movie" && r && r.dur && r.pos > D.BEGUN && !r.done) {
            mainEl.appendChild(el("div", "detail__progress", "<div class='bar'><i style='width:" + Math.round(100 * r.pos / r.dur) + "%'></i></div><span>" +
                esc(T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) })) + "</span>"));
        }
        if (start && !start.next && start.pos > D.BEGUN) {
            var er = D.resumeOf(it.id + "|" + start.ep.id);
            if (er && er.dur) mainEl.appendChild(el("div", "detail__progress", "<div class='bar'><i style='width:" + Math.round(100 * er.pos / er.dur) + "%'></i></div><span>" +
                esc(T("S{s} E{e}", { s: start.ep.season, e: start.ep.episode }) + " · " + T("{n} min left", { n: Math.max(1, Math.round((er.dur - er.pos) / 60)) })) + "</span>"));
        }
        var btnsEl = el("div", "detail__btns"), btns = [], acts = [];
        function add(cls, html, act) { var b = el("div", "btn" + (cls ? " " + cls : ""), html); btnsEl.appendChild(b); btns.push(b); acts.push(act); }
        if (it.kind === "movie") {
            if (r && r.pos > D.BEGUN && !r.done) {
                add("btn--primary", TV.icon("play", 28) + esc(T("Resume")), function () { play(it, r.pos); });
                add("", TV.icon("restart", 28) + esc(T("Start Over")), function () { play(it, 0); });
            } else add("btn--primary", TV.icon("play", 28) + esc(T("Play")), function () { play(it, 0); });
        } else {
            var first = start ? start.ep : firstEp();
            if (first) {
                var resuming = start && !start.next && start.pos > D.BEGUN;
                var label = resuming ? T("Resume S{s} E{e}", { s: first.season, e: first.episode }) : T("Play S{s} E{e}", { s: first.season, e: first.episode });
                add("btn--primary", TV.icon("play", 28) + esc(label), function () { playEp(first, resuming ? start.pos : 0); });
            } else if (infoErr) {
                mainEl.appendChild(el("div", "detail__err", esc(T("The episodes did not load: your provider's server did not answer."))));
                add("btn--primary", TV.icon("restart", 28) + esc(T("Try Again")), function () { open(it, { back: true, onClose: onCloseCb }); });
            }
        }
        // (2.5) js/downloads.js (a phone, a tablet, a computer; your own Jellyfin, Emby or Plex server only): this film, or the season shown
        if (TV.downloads) {
            if (it.kind === "movie") TV.downloads.offerMovie(it, add, drawSoon);
            else if (it.kind === "series" && seasonKeys.length) TV.downloads.offerSeason(it, seasonKeys[seasonIndex], seasons[seasonKeys[seasonIndex]], add, drawSoon);
        }
        var plVers = playlistVersions(it), stVers = it.kind === "movie" ? it._streams || [] : [], stOthers = it.kind === "movie" ? it._others || [] : [];
        // (2.0, n°25) or only one, with versions your stream filters left out (Versions shows them)
        /* (2.1.3, asked on Reddit) a series: Versions too, for the episode Play starts (your addons' streams for it, and the
           series' other copies in your playlists); it was only in each episode's menu, held down */
        var vEp = it.kind === "series" ? (start ? start.ep : firstEp()) : null, vUrl = vEp && TV.stremio && TV.stremio.account() ? epStremioUrl(vEp) : "";
        if (it.kind === "series" && (plVers.length > 1 || vUrl)) {
            add("", TV.icon("quality", 28) + esc(plVers.length > 1 && !vUrl ? T("Versions ({n})", { n: plVers.length }) : T("Versions")), function () { seriesVersions(it, plVers, vEp, vUrl); });
        } else if (plVers.length + stVers.length + stOthers.length > 1 || (it.kind === "movie" && it._sUrl && (it._hidden || []).length)) {
            add("", TV.icon("quality", 28) + esc(T("Versions ({n})", { n: plVers.length + stVers.length + stOthers.length })), function () { versionsMenu(it, plVers, stVers, stOthers); });
        }
        // the most wished for of all on Reddit (r/television): a long series you know by heart, any of its episodes
        if (it.kind === "series" && allEps().length >= MANY_EPS) add("", TV.icon("shuffle", 28) + esc(T("Random Episode")), function () {
            var e = randomEp(null);
            if (e) playEp(e, -1, null, { shuffle: true });
        });
        // (2.3) a phone: what Play starts, on the TV of the account (js/remote.js), at this phone's resume point
        if (TV.remote && TV.remote.canSend({ item: it })) {
            var tvEp = it.kind === "series" ? (start ? start.ep : firstEp()) : null, tvPos = it.kind === "movie" ? (r && r.pos > D.BEGUN && !r.done ? r.pos : 0) : (start && !start.next && start.pos > D.BEGUN ? start.pos : 0);
            if (it.kind === "movie" || tvEp) add("", TV.icon("toTv", 28) + esc(T("Watch on TV")), function () { TV.remote.watchOnTv({ item: it, ep: tvEp, pos: tvPos }); });
        }
        // its trailer, from TMDB, played inside the app (#39)
        // a store's package: only a title for all audiences has one (js/meta.js trailerOk), once its age rating is there
        if (m.trailer && TV.video && (!TV.STORE || TV.meta.forAll(certInfo))) add("", TV.icon("film", 28) + esc(T("Trailer")), function () {
            // (2.5, #181) a series: the season Play starts, when TMDB has a trailer of it
            var sn = it.kind === "series" && start && start.ep ? +start.ep.season : 0;
            if (!(sn > 1) || !m.tmdbId || !TV.meta.seasonTrailer) { trailer(m.trailer); return; }
            TV.meta.seasonTrailer(m.tmdbId, sn).then(function (k) { if (isOpen && item === it) trailer(k || m.trailer); });
        });
        function trailer(id) {
            TV.video.play({ id: id, title: m.title || it.title || it.name, channel: T("Trailer"), noRefuse: true, hint: T("OK pause · ◀ ▶ 10 s · Back to the title") });
        }
        // (2.6) js/showtime.js: as at the cinema, a curtain, a countdown, an intermission, a ticket (Supporter)
        if (TV.showtime) { var sEp = it.kind === "series" ? (start ? start.ep : firstEp()) : null; TV.showtime.offer(add, it, m, sEp, function (more) { if (sEp) playEp(sEp, -1, null, more); else play(it, 0, more); }); }
        // (2.3) js/friends.js: friends invited to watch it with you, each from their own playlists (it waits for them, paused)
        if (TV.friends && TV.friends.canInvite()) {
            var fEp = it.kind === "series" ? (start ? start.ep : firstEp()) : null;
            var fPos = it.kind === "movie" ? (r && r.pos > D.BEGUN && !r.done ? r.pos : 0) : (start && !start.next && start.pos > D.BEGUN ? start.pos : 0);
            if (it.kind === "movie" || fEp) add("", TV.icon("friends", 28) + esc(T("Watch With a Friend")), function () { TV.friends.inviteFor(it, fEp, fPos); });
        }
        // (2.5) js/party.js: in a party, this title (or its next episodes, or its whole saga) goes in the evening's list
        if (TV.party && TV.party.canQueue && TV.party.canQueue() && (it.kind === "movie" || allEps().length)) add("", TV.icon("list", 28) + esc(T("Watch Next")), function () {
            TV.party.pageMenu({ item: it, eps: it.kind === "movie" ? null : allEps(), start: start ? start.ep : null, saga: extraLists.saga ? [it].concat(extraLists.saga.items) : null });
        });
        // (2.0) every episode's rating in a grid, season by season
        // (2.0) the map of episode ratings: Supporter
        if (it.kind === "series" && m.tmdbId && m.seasons) add("", TV.icon(TV.supporter() ? "grid" : "lock", 28) + esc(T("Ratings")), function () {
            if (!TV.supporter()) { TV.becomeSupporter(T("The map of episode ratings")); return; }
            ratingsMap(it, m);
        });
        if (TV.opinions) TV.opinions.offer(add, it, it.kind === "series" ? allEps() : null, mainEl);          // (3.0) js/opinions.js: what people say, once it is watched
        var inl = D.inMyList(it.id);
        add("", TV.icon(inl ? "check" : "plus", 28) + esc(T("My List")), function () {
            var on = D.toggleMyList(it.id);
            TV.toast(on ? T("Added to My List") : T("Removed from My List"));
            draw(); popped();
        });
        /* (2.4.6, #168) watched without playing it: it was only in the menu of a held OK. A series: all of it, the season
           on the screen, or one of the others */
        if (it.kind === "movie" || seasonKeys.length) {
            var seenAll = it.kind === "movie" ? D.watched(it) : allEps().every(function (e) { return D.watched(it, e); });
            add("", TV.icon("eyeCheck", 28) + esc(seenAll ? T("Watched") : T("Mark as Watched")), function () {
                if (it.kind === "movie") { D.markWatched(it, null, !seenAll); TV.toast(seenAll ? T("Marked as unwatched") : T("Marked as watched")); draw(); popped(); return; }
                TV.menu(T("Mark as Watched"), [{ label: seenAll ? T("Mark Series as Unwatched") : T("Mark Series as Watched"), icon: "eyeCheck", run: function () { D.markWatched(it, allEps(), !seenAll); draw(); } }]
                    .concat(seasonKeys.length > 1 ? seasonKeys.map(function (k, i) {
                        var sd = seasonDone(k);
                        return { label: sd ? T("Mark Season {n} as Unwatched", { n: k }) : T("Mark Season {n} as Watched", { n: k }), check: sd, focus: false, run: function () { D.markWatched(it, seasons[k], !sd); draw(); } };
                    }) : []));
            });
        }
        // (2.0) like it or not: liked ones bring "Because You Liked" on Home, the others stay out of the suggestions
        // (2.4.7, #170) no rating of yours yet, and watched to the end: liked by itself (js/core.js TV.likes.auto)
        var mineLk = TV.likes.of(it.id), lk = mineLk || TV.likes.auto(it);
        add("", TV.icon(lk < 0 ? "thumbDown" : lk > 1 ? "thumbsUp" : "thumbUp", 28) + esc(lk < 0 ? T("I Don't Like It") : lk > 1 ? T("I Love It") : lk > 0 ? T("I Like It") : T("Rate")), function () {
            TV.rate({ title: m.title || it.title || it.name, value: mineLk, auto: !mineLk && lk > 0, onPick: function (v) { TV.likes.set(it.id, v, it.kind); draw(); popped(); } });
        });
        mainEl.appendChild(btnsEl);
        // (2.0) the premium formats this title has, among your playlist's versions and Stremio's
        var fm = {};
        plVers.forEach(function (v) { TV.formatsOf(v.name + " " + (D.catOf(v).name || "")).forEach(function (f) { fm[f] = 1; }); });
        stVers.forEach(function (x) { (x.formats || []).forEach(function (f) { fm[f] = 1; }); });
        var fl = Object.keys(fm).filter(function (f) { return f !== "HDR" || Object.keys(fm).length === 1; });
        if (fl.length) mainEl.insertBefore(el("div", "detail__formats", "<span>" + esc(T("Available in")) + "</span>" + fl.map(function (f) { return "<b class='fmt fmt--" + f.replace(/[^a-z0-9]/gi, "").toLowerCase() + "'>" + esc(f) + "</b>"; }).join("")), btnsEl);
        var people = [];
        if (m.director && m.director.length) people.push("<b>" + esc(it.kind === "series" ? T("Created by") : T("Director")) + "</b>  " + esc(m.director.join(", ")));
        if (m.cast && m.cast.length) people.push("<b>" + esc(T("Cast")) + "</b>  " + esc(m.cast.slice(0, 6).map(function (c) { return typeof c === "string" ? c : c.name; }).join(", ")));
        if (people.length) mainEl.appendChild(el("div", "detail__people", people.join("<br>")));
        inner.appendChild(mainEl);
        btnNav = new TV.Nav({ onSelect: function (i) { acts[i](); } });
        btnNav.setTiles(btns, Math.min(keepBtn, btns.length - 1));

        // ---- below: seasons and episodes, the saga, More Like This, the cast ----
        sectionEl = el("div", "detail__section");
        seasonEls = []; seasonRow = null; epStrip = null;
        if (it.kind === "series" && seasonKeys.length) {
            seasonRow = el("div", "detail__seasons" + (TV.NATIVE ? " nat-x" : ""));   // (2.1) a phone: the row scrolls itself
            seasonEls = seasonKeys.map(function (k) {
                var c = el("div", "chip", esc(T("Season {n}", { n: k })) + (seasonDone(k) ? "<span class='chip__seen'>" + TV.icon("check", 22) + "</span>" : ""));
                seasonRow.appendChild(c);
                return c;
            });
            sectionEl.appendChild(seasonRow);
            var eps = seasons[seasonKeys[seasonIndex]] || [];
            epStrip = new TV.Strip({ items: eps, height: 400, left: 0, width: 1728, gap: 32, make: makeEp, onFocus: function () { readySoon(); } });
            epStrip.root.className = "detail__eps";
            sectionEl.appendChild(epStrip.root);
            if (keep.eps >= 0 && keep.eps !== undefined) epStrip.focus(Math.min(keep.eps, eps.length - 1), true);
            else if (start) { var si = eps.indexOf(start.ep); if (si >= 0) epStrip.focus(si, true); }
        }
        extras = [];
        ["bonus", "saga", "similar", "director"].forEach(function (id) {
            var x = extraLists[id];
            if (!x || !x.items.length) return;
            var s = new TV.Strip({ title: x.title, items: x.items, height: x.video ? 330 : 440, left: 0, width: 1728, gap: x.video ? 32 : undefined,
                make: x.video ? makeVideo : function (t) { return TV.card.poster(t); } });
            s.root.classList.add("detail__row");
            sectionEl.appendChild(s.root);
            extras.push({ id: id, strip: s });
            if (keep[id] !== undefined) s.focus(Math.min(keep[id], x.items.length - 1), true);
        });
        castStrip = null; castEl = null;
        var castList = (m.cast || []).filter(function (c) { return c && typeof c === "object" && c.id; });
        if (castList.length) {
            castEl = el("div", "detail__cast");
            castEl.appendChild(el("div", "detail__h", esc(T("Cast & Crew"))));
            castStrip = new TV.Strip({ items: castList, height: 300, left: 0, width: 1728, gap: 26, make: makePerson });
            castStrip.root.className = "detail__caststrip";
            castEl.appendChild(castStrip.root);
            sectionEl.appendChild(castEl);
            if (keep.cast !== undefined) castStrip.focus(Math.min(keep.cast, castList.length - 1), true);
        }
        inner.appendChild(sectionEl);
        zones = ["btns"];
        clipDesc();
        /* (2.4.6) every button there can be (Resume, Start Over, Versions, Trailer, a friend, the list, watched, rate) is
           wider than a TV: on two lines then, the arrows go from one to the other (key) */
        if (!TV.PORTRAIT && !TV.WIDE) (function fit() {
            // measured from the first button to the last, against the page (1728): the row itself grows with its buttons
            var last = btns[btns.length - 1], w = last ? last.offsetLeft - btns[0].offsetLeft + last.offsetWidth : 0;
            if (!w) return;
            if (w > 1730) { btnsEl.classList.add("is-two"); btnNav.setTiles(btns, btnNav.index); if (zone !== "btns") btnNav.blur(); }
        })();
        if (seasonRow) zones.push("seasons");
        if (epStrip && epStrip.items.length) zones.push("eps");
        extras.forEach(function (x) { zones.push(x.id); });
        if (castStrip) zones.push("cast");
        zone = zones.indexOf(keepZone) >= 0 ? keepZone : "btns";
        if (keepY) inner.scrollTop = keepY;
        paint();
        revealIfReady();
    }
    function makeEp(ep) {
        var c = el("div", "ep"), art = el("div", "ep__art"), key = item.id + "|" + ep.id;
        var r = D.resumeOf(key);
        if (D.watched(item, ep)) { art.appendChild(el("div", "ep__seen", TV.icon("check", 20) + esc(T("Watched")))); c.classList.add("is-seen"); }
        else if (r && r.dur) { var b = el("div", "card__bar"); b.innerHTML = "<i style='width:" + Math.round(100 * Math.min(1, r.pos / r.dur)) + "%'></i>"; art.appendChild(b); }
        var dlm = TV.downloads ? TV.downloads.epMark(ep) : "";                  // (2.5) js/downloads.js: downloaded, or how far
        if (dlm) art.appendChild(el("div", "ep__dl", dlm));
        c.appendChild(art);
        c.appendChild(el("div", "ep__n", esc(T("Episode {n}", { n: ep.episode })) + (ep.dur ? " · " + esc(TV.runtime(Math.round(ep.dur / 60))) : "") + (ep.fromStremio ? " · Stremio" : "")));
        // (2.2, #104) Playlist Information First: the episode's own name and text, TMDB's only when it has none
        c.appendChild(el("div", "ep__t", esc((ownOn ? ep.title || ep._name : ep._name || ep.title) || T("Episode {n}", { n: ep.episode }))));
        c.appendChild(el("div", "ep__d", esc((ownOn ? ep.plot || ep._plot : ep._plot || ep.plot) || "")));
        c._art = function () {
            /* The provider's picture of the episode, then TMDB's, then the series' backdrop or poster rather than black (#49);
               (2.1.3, #111) the next one when a picture does not load or is a provider's "no picture" (a broken link left
               the episode empty, TMDB's picture of it known) */
            var list = [ep.image, ep._still, meta && meta.backdrop, item.backdrop, item.poster], tried = {};
            (function next(i) {
                var url = "";
                while (i < list.length && !url) { url = TV.sized(list[i++] || "", "w500"); if (tried[url]) url = ""; }
                if (!url) return;
                tried[url] = 1;
                var im = new Image();
                im.onerror = function () { next(i); };
                im.onload = function () {
                    if (im.naturalWidth < 60 || im.naturalHeight < 60) { next(i); return; }
                    TV.later(function () { art.style.backgroundImage = TV.cssUrl(url); });
                };
                im.src = url;
            })(0);
        };
        return c;
    }
    /* (2.0) Episode Ratings: each season's episodes in a grid coloured by their TMDB rating, like the heat maps fans
       make. ◀ ▲ ▼ ▶ move, the episode's name, rating and date are below, OK plays it when your playlist has it. */
    function rateText(v) { return v.toLocaleString(TV.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
    function rateColor(v) { return !v ? "#3a3d46" : v >= 9 ? "#146c2e" : v >= 8.5 ? "#1f8a3b" : v >= 8 ? "#3f9d3a" : v >= 7.5 ? "#8bb33a" : v >= 7 ? "#c4b72f" : v >= 6.5 ? "#e0a12b" : v >= 6 ? "#e07b28" : "#c8402e"; }
    function ratingsMap(it, m) {
        var host = TV.$("rmap");
        if (!host) { host = el("div", "rmap"); host.id = "rmap"; document.body.appendChild(host); }
        host.innerHTML = "<div class='rmap__box'><div class='rmap__title'>" + esc(T("Episode Ratings")) + "  ·  " + esc(m.title || it.title || it.name) + "</div><div class='rmap__wait'>" + TV.spinner(80) + "</div></div>";
        host.classList.add("is-open");
        var rows = [], at = { r: 0, c: 0 }, cells = [], info = null;
        var scr = {
            key: function (code) {
                var K = TV.KEY;
                if (TV.isBack(code)) { close(); return; }
                if (!rows.length) return;
                var r = at.r, c = at.c;
                if (code === K.LEFT) c--; else if (code === K.RIGHT) c++; else if (code === K.UP) r--; else if (code === K.DOWN) r++; else return;
                if (r < 0 || r >= rows.length) { TV.sound.edge(); return; }
                c = Math.max(0, Math.min(c, rows[r].eps.length - 1));
                if (c === at.c && r === at.r) { TV.sound.edge(); return; }
                at = { r: r, c: c }; TV.sound.tick(); paint();
            },
            ok: function () {
                var row = rows[at.r], e = row && row.eps[at.c];
                if (!e) return;
                var ep = null;
                seasonKeys.forEach(function (k) { (seasons[k] || []).forEach(function (x) { if (+x.season === row.s && +x.episode === e.n) ep = x; }); });
                if (!ep) { TV.sound.edge(); TV.toast(T("This episode is not in your playlist")); return; }
                close();
                var r = D.resumeOf(item.id + "|" + ep.id);
                playEp(ep, r && !r.done ? r.pos : 0);
            }
        };
        function close() { host.classList.remove("is-open"); host.innerHTML = ""; TV.popNav(scr); }
        TV.pushNav(scr);
        var n = Math.min(m.seasons || 0, 40), asks = [];
        for (var s = 1; s <= n; s++) asks.push(s);
        Promise.all(asks.map(function (s) { return TV.meta.season(m.tmdbId, s).then(function (x) { return { s: s, eps: x ? x.eps : {} }; }); })).then(function (all) {
            if (TV.topNav() !== scr) return;
            var today = new Date().toISOString().slice(0, 10);
            rows = all.map(function (x) {
                return { s: x.s, eps: Object.keys(x.eps).map(function (k) { var e = x.eps[k]; return { n: +k, v: e.vote, votes: e.votes, name: e.name, air: e.air }; })
                    .filter(function (e) { return e.air && e.air <= today; }).sort(function (a, b) { return a.n - b.n; }).slice(0, 60) };
            }).filter(function (x) { return x.eps.length; });
            if (!rows.length) { close(); TV.toast(T("No ratings for this series yet")); return; }
            var maxEp = 0;
            rows.forEach(function (x) { maxEp = Math.max(maxEp, x.eps.length); });
            // a phone held upright: the 1080 of its screen (with the TV's 1560 the seasons and the last episodes were cut off)
            var room = Math.min(1560, window.innerWidth - 150 - 4 * maxEp);
            var cw = Math.max(26, Math.min(86, Math.floor(room / maxEp))), ch = rows.length > 12 ? Math.max(30, Math.floor(640 / rows.length)) : 56;
            var h = "<div class='rmap__box'><div class='rmap__title'>" + esc(T("Episode Ratings")) + "  ·  " + esc(m.title || it.title || it.name) + "</div><div class='rmap__grid'>";
            h += "<div class='rmap__row rmap__head'><span class='rmap__s'></span>";
            for (var i = 1; i <= maxEp; i++) h += "<span style='width:" + cw + "px'>" + (cw >= 40 || i === 1 || i % 5 === 0 ? i : "") + "</span>";
            h += "</div>";
            rows.forEach(function (x, ri) {
                h += "<div class='rmap__row'><span class='rmap__s' style='height:" + ch + "px'>" + esc(T("S{n}", { n: x.s })) + "</span>";
                x.eps.forEach(function (e, ci) {
                    var seen = false;
                    (seasons[String(x.s)] || []).forEach(function (q) { if (+q.episode === e.n && D.watched(item, q)) seen = true; });
                    h += "<span class='rmap__c" + (seen ? " is-seen" : "") + "' data-r='" + ri + "' data-c='" + ci + "' style='width:" + cw + "px;height:" + ch + "px;background:" + rateColor(e.v) + "'>" +
                        (cw >= 52 && ch >= 40 && e.v ? rateText(e.v) : "") + "</span>";
                });
                h += "</div>";
            });
            h += "</div><div class='rmap__info'></div><div class='rmap__legend'>" +
                [9, 8, 7, 6, 5].map(function (v) { return "<span><i style='background:" + rateColor(v) + "'></i>" + (v === 5 ? "< 6" : v + "+") + "</span>"; }).join("") +
                "<span><i class='is-seenkey'></i>" + esc(T("Watched")) + "</span></div></div>";
            host.innerHTML = h;
            info = host.querySelector(".rmap__info");
            cells = [].slice.call(host.querySelectorAll(".rmap__c"));
            // starts on the best episode
            var best = -1;
            rows.forEach(function (x, ri) { x.eps.forEach(function (e, ci) { if (e.v > best) { best = e.v; at = { r: ri, c: ci }; } }); });
            paint();
        });
        function paint() {
            cells.forEach(function (c) { c.classList.toggle("is-on", +c.getAttribute("data-r") === at.r && +c.getAttribute("data-c") === at.c); });
            var x = rows[at.r], e = x && x.eps[at.c];
            if (!e || !info) return;
            var d = e.air ? new Date(e.air + "T12:00:00").toLocaleDateString(TV.locale, { day: "numeric", month: "long", year: "numeric" }) : "";
            info.innerHTML = "<b>" + esc(T("S{s} E{e}", { s: x.s, e: e.n })) + "  ·  " + esc(e.name || "") + "</b><span>" +
                esc([e.v ? "★ " + rateText(e.v) + " · " + T("{n} votes", { n: e.votes.toLocaleString(TV.locale) }) : T("Not rated yet"), d].filter(Boolean).join("  ·  ")) + "</span>";
        }
    }
    var drawFrame = 0;
    /* (2.1.3) The page held hidden a moment at its opening, until TMDB's details and the logo are known (600 ms at most):
       it was drawn a first time with the playlist's name, then again with the logo, the text and the people, and on a
       phone it flashed and jumped up and down (12/12). logoSeen: the logos already loaded, drawn at once. */
    var holdUntil = 0, metaTried = false, certTried = false, logoSeen = {};
    var arriveAt = 0, arriveTimer = null;
    function revealIfReady() {
        if (!inner.classList.contains("is-waiting")) return;
        var lg = meta && meta.logo;
        // the age rating too: it came 100 to 300 ms after the rest, and the line under the title grew to two lines
        if (Date.now() >= holdUntil || (metaTried && certTried && (!lg || logoSeen[lg]))) {
            inner.classList.remove("is-waiting");
            // (2.4.7) its words come up, once (css/motion.css)
            var wait = TV.motion ? Math.round(TV.motion.words(root)) : 0;
            arriveAt = Date.now() + wait; inner.style.setProperty("--late", wait + "ms"); inner.classList.add("is-arriving");
            clearTimeout(arriveTimer);
            arriveTimer = setTimeout(function () { arriveAt = 0; inner.classList.remove("is-arriving"); }, 900 + wait);
        }
    }
    function drawSoon() {
        if (drawFrame) return;
        drawFrame = requestAnimationFrame(function () { drawFrame = 0; if (isOpen) draw(); });
    }
    function makePerson(c) {
        var d = el("div", "pcard"), ph = el("div", "pcard__photo");
        ph.textContent = String(c.name || "").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase();
        d.appendChild(ph);
        d.appendChild(el("div", "pcard__name", esc(c.name)));
        d.appendChild(el("div", "pcard__role", esc(c.role || "")));
        d._art = function () {
            if (!c.photo) return;
            var im = new Image();
            im.onload = function () { ph.textContent = ""; ph.style.backgroundImage = TV.cssUrl(c.photo); };
            im.src = c.photo;
        };
        return d;
    }
    function enrichSeason() {
        var k = seasonKeys[seasonIndex];
        if (!tmdbTv || !k) return;
        var my = token;
        TV.meta.season(tmdbTv, k).then(function (s) {
            if (!s || my !== token) return;
            var changed = false;
            (seasons[k] || []).forEach(function (ep) {
                var x = s.eps[ep.episode];
                if (!x) return;
                ep._name = x.name; ep._plot = x.overview; if (x.still) ep._still = x.still; if (!ep.dur && x.runtime) ep.dur = x.runtime * 60;
                changed = true;
            });
            if (changed && seasonKeys[seasonIndex] === k) drawSoon();
        });
    }
    function extraOf(z) { for (var i = 0; i < extras.length; i++) if (extras[i].id === z) return extras[i]; return null; }
    function stripOf(z) { if (z === "eps") return epStrip; if (z === "cast") return castStrip; var x = extraOf(z); return x ? x.strip : null; }
    function topIn(e) { var y = 0; while (e && e !== inner) { y += e.offsetTop; e = e.offsetParent; } return y; }
    function paint() {
        if (zone === "btns") btnNav.refocus(); else btnNav.blur();
        if (descFull && descFull.more) descFull.more.classList.toggle("is-focused", zone === "desc");
        seasonEls.forEach(function (c, i) { c.classList.toggle("is-current", i === seasonIndex); if (zone === "seasons" && i === seasonIndex) TV.grow(c); c.classList.toggle("is-focused", zone === "seasons" && i === seasonIndex); });
        /* Many seasons (#49: 17 on a portal): the row follows the season chosen, the ones past the screen's edge came into
           view no more, and changing season seemed to change nothing */
        var sc = seasonEls[seasonIndex];
        if (seasonRow && sc) {
            var vw = TV.PORTRAIT ? TV.PW - 60 - TV.safe.left - TV.safe.right : 1728, x = Math.max(0, Math.min(sc.offsetLeft + sc.offsetWidth / 2 - vw / 2, seasonRow.scrollWidth - vw));
            seasonRow.style.transform = x > 0 ? TV.tx(-Math.round(x), seasonRow) : "";
        }
        if (epStrip) epStrip.setActive(zone === "eps");
        extras.forEach(function (x) { x.strip.setActive(zone === x.id); });
        if (castStrip) castStrip.setActive(zone === "cast");
        // the row in use comes up under the top of the screen; the first screen when on the buttons
        var target = zone === "seasons" || zone === "eps" ? seasonRow : zone === "cast" ? castEl : (extraOf(zone) ? extraOf(zone).strip.root : null);
        var y = target ? topIn(target) - (TV.PORTRAIT ? TV.safe.top + 110 : 110) : 0;
        /* (iPhone) a page that fits the screen no longer moves, and a long one stops at its end: back from an episode,
           the episodes went up under the Back button, over an empty screen */
        if (TV.PORTRAIT && y > 0) y = Math.min(y, Math.max(0, inner.offsetHeight - root.clientHeight));
        inner.style.transform = "translateY(" + (-Math.max(0, y)) + "px)";
        readySoon();
    }
    /* (3.0) js/instant.js: what Play (or the episode you are on) plays, made ready while you read the page */
    function readySoon() {
        if (!TV.instant || !isOpen || !item || (item.kind === "series" && !seasonKeys.length)) return;
        var it = item, st = it.kind !== "series" ? null : zone === "eps" && epStrip ? { ep: epStrip.current() } : startEp() || { ep: firstEp() }, ep = st && st.ep;
        if (it.kind === "series" && !ep) return;
        TV.instant.want("detail", it.id + (ep ? "|" + ep.id : ""), function () { return { url: ep ? epUrl(it, ep) : playUrl(it), item: it, begun: !!D.resumeOf(it.id) }; },
            function () { return isOpen && item === it && TV.topNav() === screen; });
    }

    // a season chosen: its episodes in the row under it
    function pickSeason(n) {
        if (n === seasonIndex && epStrip && epStrip.items === seasons[seasonKeys[n]]) { paint(); return; }
        seasonIndex = n;
        var eps = seasons[seasonKeys[seasonIndex]] || [];
        epStrip.items = eps; epStrip.index = 0; epStrip.scroll = 0; epStrip.build(); epStrip.focus(0, true);
        paint(); enrichSeason();
    }
    function firstEp() { var k = seasonKeys[0]; return k ? seasons[k][0] : null; }
    function findEp(id) { for (var i = 0; i < seasonKeys.length; i++) { var l = seasons[seasonKeys[i]]; for (var j = 0; j < l.length; j++) if (l[j].id === id) return l[j]; } return null; }
    // (2.3) a resume point kept with another playlist: its episode by season and number
    function epByNum(sn, en) { if (sn === undefined) return null; var l = seasons[sn] || seasons[String(sn)] || []; for (var j = 0; j < l.length; j++) if (+l[j].episode === +en) return l[j]; return null; }
    /* Random Episode: never one of the last ones it gave (kept while the app runs), specials left out, nor one that isn't
       out yet. The next one is picked at random too, and the place you are at in the series doesn't move (js/osd.js save) */
    var MANY_EPS = 20, lastRandom = [];
    function randomEp(now) {
        var all = allEps().filter(function (e) { return +e.season > 0 && !(e.released && Date.parse(e.released) > Date.now()); }), l;
        if (!all.length) all = allEps();
        l = all.filter(function (e) { return e !== now && lastRandom.indexOf(e.id) < 0; });
        if (!l.length) l = all.filter(function (e) { return e !== now; });
        var ep = l[Math.floor(Math.random() * l.length)] || null;
        if (ep) { lastRandom.push(ep.id); if (lastRandom.length > Math.min(40, all.length / 2)) lastRandom.shift(); }
        return ep;
    }
    function nextEp(ep) { var all = allEps(), i = all.indexOf(ep); return i >= 0 ? all[i + 1] || null : null; }

    /* ---------- the whole synopsis (2.4.6) ---------- */
    var descFull = null;
    function clipDesc() {
        var d = descFull;
        if (!d) return;
        function look() {
            if (descFull !== d || !d.el.parentNode) return;
            var clipped = d.el.scrollHeight > d.el.clientHeight + 4;
            if (clipped === !!d.clipped) return;
            d.clipped = clipped;
            if (clipped) { d.more = el("div", "detail__more", esc(T("More"))); d.el.parentNode.insertBefore(d.more, d.el.nextSibling); d.el.classList.add("has-more"); }
            else { if (d.more && d.more.parentNode) d.more.parentNode.removeChild(d.more); d.more = null; d.el.classList.remove("has-more"); }
            var at = zones.indexOf("desc");
            if (clipped && at < 0) zones.unshift("desc");
            else if (!clipped && at >= 0) { zones.splice(at, 1); if (zone === "desc") { zone = "btns"; paint(); } }
            if (d.more) d.more.classList.toggle("is-focused", zone === "desc");
        }
        if (d.el.isConnected !== false && d.el.clientHeight) look();
        requestAnimationFrame(look);
    }
    function readDesc() {
        var d = descFull;
        if (!d) return;
        var box = el("div", "synop", esc(d.text));
        TV.alert({ title: d.title, node: box, buttons: [{ label: T("Close") }] });
        TV.$("alert").firstChild.classList.add("alert__box--read");
        // longer than the screen: the arrows move it (a finger scrolls it by itself)
        var nav = TV.topNav();
        if (nav && nav.key) {
            var was = nav.key;
            nav.key = function (code) {
                var K = TV.KEY;
                if ((code === K.DOWN || code === K.UP) && box.scrollHeight > box.clientHeight + 4) { box.scrollTop += (code === K.DOWN ? 1 : -1) * Math.round(box.clientHeight * 0.6); TV.sound.tick(); return; }
                return was.apply(nav, arguments);
            };
        }
    }

    /* ---------- OK held ---------- */
    function titleMenu() {
        var it = item, items = [];
        if (it.kind === "movie") {
            var done = D.watched(it);
            items.push({ label: done ? T("Mark as Unwatched") : T("Mark as Watched"), icon: "eyeCheck", run: function () { D.markWatched(it, null, !done); draw(); } });
        } else if (seasonKeys.length) {
            var all = allEps(), allDone = all.every(function (e) { return D.watched(it, e); });
            items.push({ label: allDone ? T("Mark Series as Unwatched") : T("Mark Series as Watched"), icon: "eyeCheck", run: function () { D.markWatched(it, all, !allDone); draw(); } });
        }
        var oc = TV.own && TV.own.addItem ? TV.own.addItem(it) : null;             // (3.1, #200) js/ownedit.js
        if (oc) items.push(oc);
        items = items.concat(TV.kidsItems ? TV.kidsItems(it, null) : []);
        // (2.3) in a multiview tile beside channels (js/multiview.js)
        var mv = TV.multiview && TV.multiview.titleItem ? TV.multiview.titleItem(it, null, function () { close(); }) : null;
        if (mv) items.push(mv);
        items.push({ label: T("Hide This Title"), icon: "eyeOff", run: function () { hide(it); } });
        TV.menu(it.title || it.name, items);
    }
    function epMenu(ep) {
        if (!ep) return;
        var done = D.watched(item, ep), k = seasonKeys[seasonIndex], sd = seasonDone(k);
        var items = [
            { label: done ? T("Mark as Unwatched") : T("Mark as Watched"), icon: "eyeCheck", run: function () { D.markWatched(item, [ep], !done); draw(); } },
            { label: sd ? T("Mark Season {n} as Unwatched", { n: k }) : T("Mark Season {n} as Watched", { n: k }), icon: "eyeCheck", run: function () { D.markWatched(item, seasons[k], !sd); draw(); } }
        ];
        // (2.3) this episode in a multiview tile (js/multiview.js); a Stremio episode plays from Stremio there too
        var mvi = TV.multiview && TV.multiview.titleItem ? TV.multiview.titleItem(item, { ep: ep, url: ep.fromStremio || isStremio(ep) ? ep.url : seriesPrefers(item) && epStremioUrl(ep) || "" }, function () { close(); }) : null;
        if (mvi) items.push(mvi);
        var opi = TV.opinions && TV.opinions.item(item, ep);          // (3.0) js/opinions.js
        if (opi) items.push(opi);
        if (TV.downloads) TV.downloads.epItems(item, ep, drawSoon).forEach(function (x) { items.push(x); });          // (2.5) js/downloads.js
        // its versions: the playlist's, then the streams of your Stremio addons (the next episodes then take the same)
        var sUrl = TV.stremio && TV.stremio.account() ? epStremioUrl(ep) : "";
        // (2.0) shown as soon as one addon found something (3 s at most), then completed as the others answer: a slow
        // addon (WebStreamrMBG on the M8) kept the list closed 15 s
        if (sUrl) items.unshift({ label: T("Versions"), icon: "quality", run: function askVersions() {
            var shown = false, latest = null, timer;
            function open(r, pending) {
                if (!r || (pending && !r.playable.length && !(r.others || []).length)) return;
                epVersions(ep, sUrl, r.playable, r.others || [], shown, pending, askVersions, playlistVersions(item));
                shown = true;
            }
            TV.toast(T("Asking your addons…"));
            timer = setTimeout(function () { if (!shown) open(latest, true); }, 3000);
            TV.stremio.versions(sUrl, function (part) { latest = part; if (shown || part.playable.length) { clearTimeout(timer); open(part, true); } })
                .then(function (r) { clearTimeout(timer); open(r, false); }, function (e) { clearTimeout(timer); TV.toast(e.message); });
        } });
        // (2.3) a phone: this episode on the TV (js/remote.js)
        var toTv = TV.remote && TV.remote.item({ item: item, ep: ep, pos: 0 });
        if (toTv) items.unshift(toTv);
        TV.menu(T("S{s} E{e}", { s: ep.season, e: ep.episode }) + " · " + (ep._name || ep.title || ""), items);
    }
    var verMenu = null;          // the episode's Versions on screen: { url, close, keys } (filled as the addons answer)
    /* (2.1.3) a series' Versions button: the episode Play starts, its streams from your addons as they answer; without an
       addon, the series' copies in your playlists (VF, VOSTFR, another provider…) */
    function seriesVersions(it, pl, ep, sUrl) {
        if (!sUrl || !ep) { versionsMenu(it, pl, [], []); return; }
        var shown = false, latest = null, timer;
        function show(r, pending) {
            if (!r || (pending && !r.playable.length && !(r.others || []).length)) return;
            epVersions(ep, sUrl, r.playable, r.others || [], shown, pending, again, pl);
            shown = true;
        }
        function again() { seriesVersions(it, pl, ep, sUrl); }
        TV.toast(T("Asking your addons…"));
        timer = setTimeout(function () { if (!shown) show(latest || { playable: [], others: [] }, false); }, 3000);
        TV.stremio.versions(sUrl, function (part) { latest = part; if (shown || part.playable.length) { clearTimeout(timer); show(part, true); } })
            .then(function (r) { clearTimeout(timer); show(r, false); }, function (e) { clearTimeout(timer); if (pl.length > 1) versionsMenu(it, pl, [], []); else TV.toast(e.message); });
    }
    function epVersions(ep, sUrl, st, others, refresh, pending, again, pl) {
        others = others || [];
        var keep = null;
        if (refresh) {
            // drawn again only while it is still open, on the line you are on
            var root = TV.$("menu");
            if (!verMenu || verMenu.url !== sUrl || !root.classList.contains("is-open") || root.querySelector(".menu__list") !== verMenu.list) return;
            var all = [].slice.call(root.querySelectorAll(".menu__item")), fi = all.indexOf(root.querySelector(".menu__item.is-focused"));
            keep = fi >= 0 ? verMenu.keys[fi] : null;
            verMenu.close();
        }
        var it = item, fromPl = !ep.fromStremio && !isStremio(ep), pref = !fromPl || seriesPrefers(it), items = [];
        if (fromPl && pl && pl.length > 1) {
            // (2.1.3) the series' copies in your playlists: the one open, the others open the page on theirs
            var groups = {}, order = [];
            pl.forEach(function (v) { var n = srcName(v); if (!groups[n]) { groups[n] = []; order.push(n); } groups[n].push(v); });
            order.forEach(function (n) {
                items.push({ header: n });
                groups[n].forEach(function (v) {
                    var c = D.catOf(v), vc = TV.codecOf(v.name + " " + (c.name || "")), q = (String(v.name).match(/\b(4K|UHD|FHD|HD|MULTI|VOSTFR|VF|VO)\b/gi) || []).concat(vc ? [vc] : []).join(" ");
                    var lbl = [c.tag, q, c.name].filter(Boolean).join(" · ") || v.name;
                    items.push({ label: lbl, _key: "pl:" + v.id, check: v === it && !pref, focus: v === it && !pref, run: function () {
                        setSeriesPrefers(it, false); TV.stremio.forget(sUrl);
                        if (v === it) { TV.toast(T("Version changed: {name}", { name: lbl })); draw(); return; }
                        var vs = it.versions; v.versions = vs;
                        D.preferVersion(v);
                        token++;
                        open(v, { back: true, onClose: onCloseCb });
                        TV.toast(T("Version changed: {name}", { name: lbl }));
                    } });
                });
            });
        } else if (fromPl) {
            items.push({ header: srcName(it) });
            items.push({ label: T("S{s} E{e}", { s: ep.season, e: ep.episode }) + (ep._name || ep.title ? " · " + (ep._name || ep.title) : ""), check: !pref, focus: !pref, run: function () {
                setSeriesPrefers(it, false); TV.stremio.forget(sUrl);
                TV.toast(T("Version changed: {name}", { name: srcName(it) })); draw();
            } });
        }
        if (!st.length && !others.length && !fromPl) { if (!pending) TV.toast(T("Your Stremio addons found nothing that plays on a TV for this title.")); return; }
        var cur = st.length ? TV.stremio.chosen(sUrl) : null;
        addonItems(items, st, others, function (x, i) {
            var on = pref && (cur ? x.link === cur : i === 0);
            return { label: x.label, tag: x.ready ? T("Ready") : "", check: on, focus: on, run: function () {
                TV.stremio.choose(sUrl, x);
                if (fromPl) setSeriesPrefers(it, true);
                TV.toast(T("Version changed: {name}", { name: x.label }));
                draw();
            } };
        });
        if (pending) items.push({ header: T("Other addons are still searching…") });
        // (2.1.1, #84) the addons asked again: their links age
        else if (again) items.push({ label: T("Search Your Addons Again"), icon: "refresh", run: function () { TV.stremio.uncache(sUrl); setTimeout(again, 0); } });
        var keys = [];
        items.forEach(function (x) { if (x.header) return; var k = x._key || x.label; keys.push(k); if (keep) x.focus = k === keep; });
        verMenu = { url: sUrl, close: TV.menu(T("Versions"), items), keys: keys, list: TV.$("menu").querySelector(".menu__list") };
    }
    function hide(it) {
        TV.alert({ title: T("Hide “{name}”?", { name: it.title || it.name }), message: T("It will no longer appear anywhere in APL TV. You can bring it back in Settings, Hidden Titles."), buttons: [
            { label: T("Cancel") },
            { label: T("Hide"), run: function () { D.setHidden(it, true); TV.toast(T("“{name}” is hidden", { name: it.title || it.name })); history = []; close(); } }
        ] });
    }


    /* ---------- Stremio in every title's Versions ---------- */
    function isStremio(v) { return /^stremio:/.test(String((v && v.url) || "")); }
    /* The playlist's versions of a title (not the Stremio catalog's copy of it, whose streams come below) */
    function playlistVersions(it) {
        // (2.0) shown by a row that kept only this one: the others found in the playlists (D.versionsOf)
        if (!(it.versions && it.versions.length > 1) && !isStremio(it) && D.versionsOf) {
            var all = D.versionsOf(it);
            if (all.length > 1) { if (all.indexOf(it) < 0) all = [it].concat(all); it.versions = all; }
        }
        var vs = it.versions && it.versions.length ? it.versions : [it];
        return vs.filter(function (v) { return !isStremio(v); });
    }
    /* A title's Stremio address: its own (a title of your addons' catalogs), its Stremio copy among its versions, or its
       IMDb id from TMDB. A series: kept for its episodes (the IMDb id of the show). */
    function stremioFor(it, m, my) {
        if (!TV.stremio || !TV.stremio.account() || it !== item) return;
        if (m && m.imdbId && m.lang && TV.stremio.origLang) TV.stremio.origLang(m.imdbId, m.lang);       // (2.0) "Original Version" knows it
        if (it.kind === "series") {
            var sid = it.seriesId && /^tt\d+$/.test(it.seriesId) && isStremioSrc(it) ? it.seriesId : (m && m.imdbId) || "";
            if (sid && it._imdb !== sid) { it._imdb = sid; if (Object.keys(seasons).length) addStremioEps(it, my); }
            return;
        }
        var vs = it.versions || [], own = isStremio(it) ? it : vs.filter(isStremio)[0];
        var url = own ? own.url : m && m.imdbId ? TV.stremio.urlFor("movie", m.imdbId) : "";
        if (!url || it._sUrl === url) return;
        it._sUrl = url; it._streams = null; it._others = null;
        askVersionsOf(it, url, my);
    }
    /* As each addon answers: the slowest one does not hold the others back. (2.5.9, #84) The page is drawn again only when
       an answer brought something, once every 1.5 s at most until the last one: 28 providers drew it 28 times */
    var leaveSearch = null, lateDraw = 0;
    function askVersionsOf(it, url, my) {
        var n = -1, end = false;
        function got(r) {
            if (my !== token) return;
            it._streams = r.playable; it._others = r.others || []; it._hidden = r.hidden || [];
            var c = it._streams.length + "/" + it._others.length + "/" + it._hidden.length, first = n === -1;
            if (c === n && !end) return;
            n = c;
            if (first || end) { clearTimeout(lateDraw); lateDraw = 0; drawSoon(); }
            else if (!lateDraw) lateDraw = setTimeout(function () { lateDraw = 0; if (my === token) drawSoon(); }, 1500);
        }
        stopSearch();
        leaveSearch = function () { TV.stremio.leave(url, got); };
        TV.stremio.versions(url, got).then(function (r) { end = true; got(r); },
            function (e) { TV.log("stremio versions: " + e.message); if (my !== token) return; it._streams = []; it._others = []; drawSoon(); });
    }
    function stopSearch() { var f = leaveSearch; leaveSearch = null; clearTimeout(lateDraw); lateDraw = 0; if (f) f(); }
    /* TMDB gave nothing (no answer from this TV, no key, or no sure match): the title's IMDb id from Stremio's own
       catalog, by its name and year, so its Stremio versions still come (#58) */
    function stremioByName(it, my) {
        if (!TV.stremio || !TV.stremio.account() || !TV.stremio.imdbByName || it !== item || isStremio(it)) return;
        var t = TV.smart.title(it.name || it.title);
        TV.stremio.imdbByName(it.kind === "series" ? "series" : "movie", t.title || it.title, t.year || it.year).then(function (id) {
            if (id && my === token && !meta) stremioFor(it, { imdbId: id }, my);
        });
    }
    function isStremioSrc(it) { var s = D.sourceOf(it); return !!s && s.type === "stremio"; }
    function srcName(v) { var s = D.sourceOf(v); return (s && s.name) || T("Playlist"); }
    /* A stream the screen cannot play by itself: said so, with what to do */
    /* A stream this TV cannot play: a torrent without Stremio's app on the TV (install it), a link needing headers */
    function othersItems(list) {
        return list.map(function (x) {
            return { label: x.label + " · " + (x.why === "torrent" ? (TV.NO_HELPER ? T("Debrid Service") : T("Install Stremio")) : T("Needs a Streaming Server")), run: function () {
                TV.alert({ title: x.why === "torrent" ? T("A Torrent") : T("A Protected Link"),
                           message: TV.NO_HELPER ? T("On this TV, torrents play through a debrid service: Settings › Add a Playlist › Debrid Service.") : T("To play torrents, install the Stremio app on this TV (APL TV then uses its torrent engine), or add a debrid service in Settings › Add a Playlist.") });
            } };
        });
    }
    /* (2.5.5, #84) each addon's versions under its own name, what this screen can't play by itself at the end of its addon's.
       (2.5.9, #84) its 5 best ones, the others behind a line: 300 or 400 in one list was too long to go through */
    var BEST = 5;
    function addonItems(items, st, others, make) {
        var rest = TV.stremio.byAddon(others);
        function group(name, list) {
            // the one chosen is always in sight
            var on = list.filter(function (o, i) { return o.check && i >= BEST; }), short = list.length > BEST + 1 ? list.slice(0, BEST).concat(on) : list, left = list.length - short.length;
            items.push({ header: name });
            short.forEach(function (o) { items.push(o); });
            if (left) items.push({ label: T("{n} More", { n: left }), icon: "chevron", _key: name + "\nmore", run: function () { TV.menu(name, list); } });
        }
        function cant(r) { return othersItems(r.list.map(function (e) { return { label: e.label, why: e.x.why }; })); }
        TV.stremio.byAddon(st).forEach(function (g) {
            var list = g.list.map(function (e) { var o = make(e.x, e.i); o.label = e.label; o._key = g.name + "\n" + e.x.label; return o; });
            rest = rest.filter(function (r) { if (r.name !== g.name) return true; list = list.concat(cant(r)); return false; });
            group(g.name, list);
        });
        rest.forEach(function (r) { group(r.name, cant(r)); });
    }
    function versionsMenu(it, pl, st, others) {
        others = others || [];
        var items = [], url = it._sUrl, pref = url && TV.stremio.prefers(url), cur = url && st.length ? TV.stremio.chosen(url) : "";
        var groups = {}, order = [];
        pl.forEach(function (v) { var n = srcName(v); if (!groups[n]) { groups[n] = []; order.push(n); } groups[n].push(v); });
        order.forEach(function (n) {
            if (st.length || order.length > 1) items.push({ header: n });
            groups[n].forEach(function (v) {
                var c = D.catOf(v), vc = TV.codecOf(v.name + " " + (c.name || "")), q = (String(v.name).match(/\b(4K|UHD|FHD|HD|MULTI|VOSTFR|VF|VO)\b/gi) || []).concat(TV.formatsOf(v.name + " " + (c.name || "")), vc ? [vc] : []).join(" ");
                // (2.5, #148) a version whose file this TV can't play, known since it was tried (js/mkv.js): said under it
                var no = TV.mkv && TV.mkv.cantOf ? TV.mkv.cantOf(D.vodUrl(v)) : null;
                items.push({ label: [c.tag, q, c.name].filter(Boolean).join(" · ") || v.name, check: v === item && !pref, focus: v === item && !pref,
                             sub: no ? (no.what === "start" ? T("It doesn't start on this TV") : no.what === "sound" ? T("Its sound ({format}) doesn't play on this TV", { format: no.codec }) : T("Dolby Vision only: the colors may look wrong on this TV")) : "", run: function () {
                    if (url) TV.stremio.forget(url);
                    if (v === item) { if (pref) { TV.toast(T("Version changed: {name}", { name: n })); draw(); } return; }
                    // the page opens again on this version: its own links, remembered for next time
                    var vs = it.versions; v.versions = vs;
                    D.preferVersion(v);
                    token++;
                    open(v, { back: true, onClose: onCloseCb });
                    TV.toast(T("Version changed: {name}", { name: [c.tag, q].filter(Boolean).join(" · ") || c.name || v.name }));
                } });
            });
        });
        addonItems(items, st, others, function (x, i) {
            var on = cur ? (pref || !pl.length) && x.link === cur : pref ? TV.stremio.isPick(url, x) : !pl.length && i === 0;
            return { label: x.label, tag: x.ready ? T("Ready") : "", check: on, focus: on, run: function () {
                // chosen, not played: Play then plays it (and next time too)
                TV.stremio.choose(url, x);
                TV.toast(T("Version changed: {name}", { name: x.label }));
                draw();
            } };
        });
        // (2.0, n°25) what your stream filters left out: there all the same, to play one anyway
        var hid = it._hidden || [];
        if (hid.length && url) items.push({ label: T("Left Out by Your Filters ({n})", { n: hid.length }), icon: "eyeOff", run: function () {
            TV.menu(T("Left Out by Your Filters ({n})", { n: hid.length }), hid.map(function (x) {
                return x.link ? { label: x.label, run: function () { TV.stremio.choose(url, x); TV.toast(T("Version changed: {name}", { name: x.label })); draw(); } }
                              : othersItems([x])[0];
            }));
        } });
        // (2.1.1, #84) the addons asked again: their links age (a source gone since the last time)
        if (url) items.push({ label: T("Search Your Addons Again"), icon: "refresh", run: function () {
            var my = token;
            TV.stremio.uncache(url); it._streams = null; it._others = null; it._hidden = null;
            TV.toast(T("Asking your addons…")); drawSoon();
            askVersionsOf(it, url, my);
        } });
        TV.menu(T("Versions"), items);
    }
    /* Play: the playlist's version, unless a Stremio one was chosen for this title, or the playlist has none */
    function playUrl(it) {
        if (it._sUrl && (TV.stremio.prefers(it._sUrl) || !playlistVersions(it).length)) return it._sUrl;
        return D.vodUrl(it);
    }
    // (3.0) an episode's address: Stremio chosen for this series (or an episode only Stremio has), else the playlist's
    function epUrl(it, ep) { return (ep.fromStremio || isStremio(ep) ? ep.url : seriesPrefers(it) && epStremioUrl(ep)) || D.vodUrl(it, ep); }
    /* A series of the playlist: an episode's Stremio address, and whether Stremio was chosen for this series */
    function epStremioUrl(ep) {
        if (isStremio(ep)) return ep.url;
        return item && item._imdb && TV.stremio ? TV.stremio.urlFor("series", item._imdb + ":" + ep.season + ":" + ep.episode) : "";
    }
    function seriesPrefs() { return TV.load("stremioSeries", {}) || {}; }
    function seriesPrefers(it) { return !!seriesPrefs()[it.id]; }
    function setSeriesPrefers(it, on) {
        var p = seriesPrefs(), k = Object.keys(p);
        if (on) { if (k.length > 300) delete p[k[0]]; p[it.id] = 1; } else delete p[it.id];
        TV.save("stremioSeries", p);
    }
    /* The episodes your playlist misses, from Stremio (a whole season too): they play from Stremio */
    function addStremioEps(it, my) {
        TV.stremio.episodes(it._imdb).then(function (list) {
            if (my !== token || it !== item || !list.length) return;
            var have = {}, added = 0;
            Object.keys(seasons).forEach(function (k) { seasons[k].forEach(function (e) { have[(+e.season) + ":" + (+e.episode)] = 1; }); });
            var now = Date.now();
            list.forEach(function (e) {
                if (have[e.season + ":" + e.episode] || (e.released && Date.parse(e.released) > now)) return;
                e.fromStremio = true;
                (seasons[e.season] = seasons[e.season] || []).push(e);
                added++;
            });
            if (!added) return;
            Object.keys(seasons).forEach(function (k) { seasons[k].sort(function (a, b) { return a.episode - b.episode; }); });
            var cur = seasonKeys[seasonIndex];
            seasonKeys = Object.keys(seasons).filter(function (k) { return seasons[k].length; }).sort(function (a, b) { return a - b; });
            seasonIndex = Math.max(0, seasonKeys.indexOf(cur));
            drawSoon();
        });
    }

    /* ---------- playing ---------- */
    function play(it, start, more) {
        var title = (meta && meta.title) || it.title || it.name, url = playUrl(it);
        /* (2.0) a version that doesn't play: the other copies of your playlists tried by themselves, at once */
        // (2.4, #143) the others in the order Play takes them (js/data.js rankVersions), and the one that plays remembered
        var vs = D.rankVersions ? D.rankVersions(playlistVersions(it)) : playlistVersions(it), tried = [it.id];
        // (2.5, #148) uhd: whether that version is 4K itself (an HD one was opened in Samsung's 4K mode after a 4K one)
        var alts = vs.map(function (v) { return { url: D.vodUrl(v), label: v.name || srcName(v), id: v.id, uhd: /\b(4K|UHD|2160P?)\b/i.test((v.name || "") + " " + (D.catOf(v).name || "")) }; })
            .filter(function (a, i, l) { return a.url && a.url !== url && l.map(function (x) { return x.url; }).indexOf(a.url) === i; }).slice(0, 4);
        var o = { url: url, item: it, title: title, sub: it.year ? String(it.year) : "", resumeKey: it.id, start: start || 0, alts: alts.length ? alts : null,
                     onAlt: function (a, why) {
                         tried.push(a.id);
                         // (2.5, #148) a version whose file this TV can't play (js/player.js cantHere): said why
                         var nh = /^NOT_SUPPORTED_HERE (sound|picture|start) (.+)$/.exec(String(why || ""));
                         TV.toast(nh ? (nh[1] === "start" ? T("This version doesn't start on this TV: trying another one ({name})", { name: a.label }) : nh[1] === "sound" ? T("This version's sound ({format}) doesn't play on this TV: trying another one ({name})", { format: nh[2], name: a.label })
                                                          : T("This version is in Dolby Vision only, which this TV doesn't show: trying another one ({name})", { name: a.label }))
                                     : T("This version doesn't play: trying another one ({name})", { name: a.label }));
                         TV.log("version fallback: " + a.label);
                     },
                     onAltPlays: function (a) { if (D.versionWorked && url === D.vodUrl(it)) D.versionWorked(it, a.id, tried.slice(0, tried.indexOf(a.id))); },
                     onClose: function () { if (isOpen) draw(); } };
        // (2.4) js/universes.js: the next title of the universe after this one (next, onEpisode, nextWord)
        if (more) for (var k in more) o[k] = more[k];
        TV.osd.vod(o);
    }
    function playEp(ep, start, via, more) {
        var it = item, title = (meta && meta.title) || it.title || it.name;
        var sub = T("S{s} E{e}", { s: ep.season, e: ep.episode }) + ((ep._name || ep.title) ? " · " + (ep._name || ep.title) : "");
        var any = !!(more && more.shuffle), key = it.id + "|" + ep.id, n = any ? randomEp(ep) : nextEp(ep), all = allEps(), p = any ? null : all[all.indexOf(ep) - 1] || null;
        function label(e) { return T("S{s} E{e}", { s: e.season, e: e.episode }) + ((e._name || e.title) ? " · " + (e._name || e.title) : ""); }
        // -1: from the very beginning, whatever the resume point says (Continue Watching, Start Over)
        if (start === -1) start = 0;
        else if (!start) { var r = D.resumeOf(key); if (r && !r.done && r.pos > D.BEGUN) start = r.pos; }
        var url = via || epUrl(it, ep);
        TV.osd.vod({ external: more && more.external, shuffle: any, nextWord: any ? T("Random Episode") : "", url: url, item: it, ep: ep, title: title, sub: sub, resumeKey: key, start: start || 0,
            imdb: (meta && meta.imdbId) || it._imdb || (/^tt\d+$/.test(it.seriesId || "") ? it.seriesId : ""),
            next: n ? { ep: n, label: label(n) } : null,
            prev: p ? { ep: p, label: label(p) } : null,
            // (2.4, #122) another player (js/external.js): the next episodes as its playlist, from the playlist's own files
            rest: function () { return any ? [] : all.slice(all.indexOf(ep) + 1).filter(function (e) { return !e.fromStremio && !isStremio(e); }).map(function (e) { return { url: D.vodUrl(it, e), title: title + " · " + label(e) }; }); },
            onEpisode: function (e) { if (any) playEp(e, -1, null, { shuffle: true }); else playEp(e, 0); },
            // (2.0) 2 minutes before the end: the next episode's Stremio versions asked, and its file's start fetched by
            // the torrent engine, so it starts at once (it waited for every addon, 15 s for a slow one)
            onNearEnd: n ? function () { prepareEp(it, n); } : null,
            onClose: function () { if (isOpen) draw(); } });
    }
    function prepareEp(it, ep) {
        var url = ep.fromStremio || isStremio(ep) ? ep.url : seriesPrefers(it) && epStremioUrl(ep);
        if ((!url || !TV.stremio) && TV.instant) TV.instant.next(D.vodUrl(it, ep), it);      // (3.0) a portal's, your server's
        if (!url || !TV.stremio) return;
        TV.log("next episode prepared: S" + ep.season + "E" + ep.episode);
        TV.stremio.resolve(url).then(function (link) { if (TV.mkv && TV.mkv.wanted(link, {})) TV.mkv.read(link); }, function () {});
    }

    var screen = {
        // the Back arrow on the screen (js/touch.js): the page closes at once; a finger that touched a card lower down
        // doesn't walk back to the buttons first as the remote does (that took two presses)
        backPress: function () { close(); },
        // (2.1) a phone: a tap on an episode, an extra or a face takes the focus straight there (js/ui.js pointStrips)
        pointAt: function (el) {
            /* (2.1.3, iPhone) a button or a season: the focus straight to it. The arrows' walk toward it went through the
               buttons in between (they flashed), and on a phone held upright, where the buttons are on two lines, Right
               from Play went down to Trailer, Up came back to Play, and Versions never opened */
            var b = btnNav ? btnNav.tiles.indexOf(btnNav.tiles.filter(function (t) { return t.contains(el); })[0]) : -1;
            if (descFull && descFull.clipped && descFull.el.parentNode.contains(el) && (descFull.el.contains(el) || descFull.more && descFull.more.contains(el))) { zone = "desc"; paint(); return true; }
            if (b >= 0) { var was = zone; zone = "btns"; if (btnNav.index !== b) btnNav.focus(b); if (was !== "btns") paint(); return true; }
            for (var si = 0; si < seasonEls.length; si++) if (seasonEls[si].contains(el)) { zone = "seasons"; pickSeason(si); return true; }
            var list = [], ids = [];
            if (epStrip) { list.push(epStrip); ids.push("eps"); }
            extras.forEach(function (x) { list.push(x.strip); ids.push(x.id); });
            if (castStrip) { list.push(castStrip); ids.push("cast"); }
            return TV.pointStrips(list, el, function (i) { if (zone !== ids[i]) { zone = ids[i]; paint(); } });
        },
        key: function (code) {
            var K = TV.KEY, zi = zones.indexOf(zone);
            // (2.1) a phone's Back leaves at once, as its arrow does: the walk back to the buttons is for the remote
            if (TV.isBack(code)) { if (zone !== "btns" && zone !== "desc" && !TV.PHONE) { zone = "btns"; paint(); return; } close(); return; }
            // the buttons on two lines (a phone held upright): up and down go between their lines first
            if (zone === "btns" && btnNav && (code === K.UP || code === K.DOWN) && btnNav.neighbour(code === K.UP ? "up" : "down") !== -1) { btnNav.key(code); return; }
            if (code === K.DOWN) { if (zi < zones.length - 1) { zone = zones[zi + 1]; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
            if (code === K.UP) { if (zi > 0) { zone = zones[zi - 1]; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
            if (zone === "btns") { btnNav.key(code); return; }
            if (zone === "seasons") {
                if (code === K.LEFT || code === K.RIGHT) {
                    var n = seasonIndex + (code === K.LEFT ? -1 : 1);
                    if (n < 0 || n >= seasonKeys.length) { TV.sound.edge(); return; }
                    TV.sound.tick(); pickSeason(n);
                }
                return;
            }
            var s = stripOf(zone);
            if (s && (code === K.LEFT || code === K.RIGHT)) { if (!s.move(code === K.LEFT ? -1 : 1)) TV.sound.edge(); }
        },
        ok: function () {
            if (zone === "desc") { readDesc(); return; }
            if (zone === "btns") { btnNav.ok(); return; }
            if (zone === "seasons") { if (zones.indexOf("eps") >= 0) { zone = "eps"; paint(); } return; }
            if (zone === "cast") { var who = castStrip && castStrip.current(); if (who) TV.person.open(who, item); return; }
            if (zone === "eps") { var ep = epStrip && epStrip.current(); if (ep) playEp(ep, 0); return; }
            var x = extraOf(zone), t = x && x.strip.current();
            if (t && t._yt) { TV.video.play({ id: t._yt, title: t.title, channel: T(t.type), noRefuse: true, hint: T("OK pause · ◀ ▶ 10 s · Back to the title") }); return; }
            if (t) open(t, { push: true });
        },
        canHold: function () { var x = extraOf(zone), t = x && x.strip.current(); return zone === "btns" || zone === "eps" || (!!x && !(t && t._yt)); },
        longOk: function () {
            if (zone === "eps") { epMenu(epStrip && epStrip.current()); return; }
            var x = extraOf(zone);
            if (x) { var t = x.strip.current(); if (t) TV.titleMenu(t, function () { extraLists = {}; loadExtras(token); drawSoon(); }); return; }
            titleMenu();
        }
    };

    // your Stremio addons were found to play more titles: the rows under the title are made again
    D.onChange(function (w) { if (w === "virtual" && isOpen && meta) { extraLists = {}; loadExtras(token); } });
    // (3.8, Reddit) a page left open while the title went on on another screen: Resume kept the place it was drawn with
    D.onChange(function (w) { if (w === "resume" && isOpen && item && drawnAt !== placeOf()) drawSoon(); });

    TV.detail = { open: open, close: close, urlOf: playUrl, isOpen: function () { return isOpen; },
        play: function (it, start, more) { if (it.kind === "movie") { it = D.ownCopy(it); item = it; meta = null; TV.meta.lookup(it).then(function (m) { meta = m; }); play(it, start, more); } else open(it); },
        /* Another version of what is playing (its sound in your language): the movie, or the same episode, at that moment */
        playVersion: function (v, ep, pos) {
            if (v.kind === "movie" || !ep) { item = v; meta = null; TV.meta.lookup(v).then(function (m) { meta = m; }); play(v, pos); if (isOpen) draw(); return; }
            open(v, { back: true, playEp: { season: ep.season, episode: ep.episode, pos: pos } });
        } };
})(window);
