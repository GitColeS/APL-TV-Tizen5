/* ============================================================
   vod.js: Movies and Series.
   A row at the top (Sort, New, Top Rated, My List, then the genres and the
   provider's categories in one list), the covers below in 7 columns, with
   the IMDb rating on each cover as soon as it is known. OK opens the
   title's page, OK held adds it to My List.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, S = TV.smart;

    /* (2.0, n°80) Series > Calendar: the next episode of each series you watch or keep in My List, in the order of their
       dates (TMDB's), for the coming 60 days; a series with none coming but one out these last 7 days shows that one.
       Asked again when those series change, else every 30 minutes; TMDB's answers are kept 12 hours (js/meta.js) */
    var cal = { at: 0, sig: "", items: [], info: {}, asking: null, cbs: [] };
    function calendar(done) {
        var seen = {}, series = D.recentlyWatched("series").slice(0, 40).concat(D.itemsIn("series", "mylist").slice(0, 40))
            .filter(function (x) { if (!x || seen[x.id]) return false; seen[x.id] = 1; return true; });
        // (2.3, #123) and Trakt's calendar (js/trakt.js): the series you follow there, watched here or in another app
        var tl = TV.trakt && TV.trakt.list ? TV.trakt.list("cal") : null, tmdb = TV.meta.enabled();
        var sig = series.map(function (x) { return x.id; }).join(",") + "|" + (tl ? tl.at : "");
        if (cal.sig === sig && Date.now() - cal.at < 30 * 60000) return false;
        if (cal.asking === sig) { cal.cbs.push(done); return true; }
        cal.asking = sig; cal.cbs = [done];
        var found = [], i = 0, day = 86400000;
        function next() {
            if (i >= series.length) return Promise.resolve();
            var it = series[i++];
            return TV.meta.lookup(it).then(function (m) { return m && m.tmdbId ? TV.meta.airing(m.tmdbId) : null; }).then(function (a) {
                if (!a) return;
                var now = Date.now(), lt = a.last && a.last.date ? Date.parse(a.last.date + "T12:00:00") : 0, nt = a.next && a.next.date ? Date.parse(a.next.date + "T12:00:00") : 0;
                if (nt && nt >= now - day && nt - now <= 60 * day) found.push({ it: it, when: nt, ep: a.next, isNew: false, cc: a.cc });
                else if (lt && now - lt <= 7 * day) found.push({ it: it, when: lt, ep: a.last, isNew: true, cc: a.cc });
            }, function () {}).then(next);
        }
        Promise.all(tmdb ? [next(), next(), next()] : []).then(function () {
            if (!tl) return;
            return TV.trakt.titles("cal").then(function (l) {
                // per series, as TMDB's: its next episode in the coming 60 days, else its last one of these 7 days
                var have = {}, best = {}, now = Date.now();
                found.forEach(function (f) { have[f.it.id] = 1; });
                l.forEach(function (x) {
                    var it = x.it, r = x.ref, f = best[it.id], soon = r.when >= now - day && r.when - now <= 60 * day, past = !soon && r.when < now && now - r.when <= 7 * day;
                    if (have[it.id] || (!soon && !past)) return;
                    if (!f || (soon && (f.isNew || r.when < f.when)) || (past && f.isNew && r.when > f.when)) best[it.id] = { it: it, when: r.when, ep: { s: r.s, e: r.e }, isNew: past };
                });
                Object.keys(best).forEach(function (k) { found.push(best[k]); });
            });
        }).then(function () {
            var cbs = cal.cbs, info = {};
            found.sort(function (a, b) { return a.when - b.when; });
            found.forEach(function (f) { info[f.it.id] = f; });
            cal = { at: Date.now(), sig: sig, items: found.map(function (f) { return f.it; }), info: info, asking: null, cbs: [] };
            cbs.forEach(function (cb) { try { cb(); } catch (e) {} });
        });
        return true;
    }
    // "Tomorrow · S2 E5", "Friday · S1 E8", "12 Dec · S3 E1"
    // (3.6, #209) TMDB has one day per episode, the one of the series' own country: said when it isn't yours, "12 Dec (US) · S3 E1"
    function calLabel(f) {
        var ep = T("S{s} E{e}", { s: f.ep.s, e: f.ep.e }), d = new Date(f.when), now = new Date();
        var days = Math.floor((f.when - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
        var when = days === 0 ? T("Today") : days === 1 ? T("Tomorrow") : days === -1 ? T("Yesterday") : days > 1 && days < 7 ? d.toLocaleDateString(TV.locale, { weekday: "long" })
                 : d.toLocaleDateString(TV.locale, { day: "numeric", month: "short" });
        return when.charAt(0).toUpperCase() + when.slice(1) + (f.cc && f.cc !== TV.meta.watchRegion() ? " (" + f.cc + ")" : "") + " · " + ep;
    }

    /* (2.1, asked on Reddit) The plot of the poster you are on, at the top, as Netflix and tvOS show it: once you
       are down in the posters, the tabs and the categories go away and the title, its details and its plot take
       their place (the grid does not move); Up from the first row brings them back. A TV only (a finger opens the
       title, a phone has no poster "selected"). Settings > Display > Plot Above the Posters turns it off.
       (2.4.2) Movies, Series and a streaming service's catalog (js/catalog.js) */
    // (2.3) nor while the mouse leads (a computer, the web): the tabs and the categories stay where it can reach them
    function plotOn() { return !TV.PORTRAIT && TV.pref("vodInfo") !== false && !document.documentElement.classList.contains("is-mouse"); }
    // root shows (has-info) the plot of current() in infoEl: the function returned turns it on or off
    function plotPanel(root, infoEl, current) {
        var infoFor = null;
        var soon = TV.debounce(function () {
            var it = root.classList.contains("has-info") && current();
            if (!it || it === infoFor) return;
            infoFor = it;
            infoEl.innerHTML = "<div class='vod__ititle'>" + esc(it.title || it.name || "") + "</div><div class='vod__imeta'>" +
                (it.year ? "<span>" + esc(String(it.year)) + "</span>" : "") + "</div><div class='vod__iplot'>" + esc(it.plot || "") + "</div>";
            var meta = infoEl.children[1], plot = infoEl.children[2];
            if (TV.motion) TV.motion.fresh(infoEl);
            TV.meta.lookup(it).then(function (m) {
                if (!m || infoFor !== it) return;
                var bits = [];
                if (m.imdb) bits.push(TV.meta.imdbBadge(m.imdb));
                if (m.year || it.year) bits.push("<span>" + esc(String(m.year || it.year)) + "</span>");
                if (m.genres && m.genres.length) bits.push("<span>" + esc(m.genres.slice(0, 2).join(TV.comma)) + "</span>");
                if (m.runtime && it.kind === "movie") bits.push("<span>" + esc(TV.runtime(m.runtime)) + "</span>");
                if (m.seasons) bits.push("<span>" + esc(m.seasons > 1 ? T("{n} seasons", { n: m.seasons }) : T("1 season")) + "</span>");
                meta.innerHTML = bits.join("<span class='dot'></span>");
                TV.trimDots(meta);
                if (m.overview) plot.textContent = m.overview;
            }, function () {});
        }, 150);
        return function (on) { root.classList.toggle("has-info", on); if (on) soon(); else infoFor = null; };
    }

    /* (2.4.2) The grid's columns and its covers' size for this screen, for Movies and Series and a streaming service's
       catalog (js/catalog.js). true: they changed (the grid is drawn again from its start) */
    function fitGrid(grid, gridClip) {
        // (2.0) js/look.js: the wide pictures, 4 a row instead of 7 posters
        // (2.0, iPhone 08/12) a phone held upright: 3 posters (2 wide pictures) a row in its 760, as tall as the screen
        // (sideways or a wider screen in the phone layout: as many as its width holds, the grid centred between the island's sides)
        var land = TV.card.land(), tall = TV.PORTRAIT, room = TV.PW - 60 - TV.safe.left - TV.safe.right;
        var cw = land ? (tall ? 360 : 456) : (tall ? 240 : 256), cols = tall ? Math.max(land ? 2 : 3, Math.floor((room + 18) / cw)) : (land ? 4 : 7);
        /* (2.1) a phone: the posters grow a little to fill the width, so the grid lines up with the page's title and
           its categories on both sides (sideways, centred, it began 71 px further in than they did) */
        var gw = 0, gh = 0;
        if (tall) { cw = Math.floor((room + 18) / cols); gw = cw - 18; gh = Math.round(gw * (land ? 192 / 342 : 1.5)); }
        TV.start(grid.inner, tall ? Math.round(30 + TV.safe.left + (room - (cols * cw - 18)) / 2) + "px" : "");
        grid.inner.style.setProperty("--gw", gw ? gw + "px" : "");
        grid.inner.style.setProperty("--gh", gh ? gh + "px" : "");
        /* (2.1) a phone: the posters start under the categories (the grid's own top is theirs, css/tv2.css) and the
           last row stops above the tab bar (it ended under it) */
        var clipH = gridClip.clientHeight || ((global.innerHeight || 1080) - TV.safe.top - (TV.headRoom ? TV.headRoom() : 0) + 96 - 140);
        grid.viewH = tall ? Math.max((land ? 262 : 440) * 1.15, clipH - (grid.inner.offsetTop || 126) - TV.barRoom() - 10) : 820;
        var ch = land ? (tall ? gh + 70 : 290) : (tall ? gh + 107 : 444);
        if (grid.cols === cols && grid.cw === cw && grid.ch === ch) return false;
        grid.cols = cols; grid.cw = cw; grid.ch = ch; grid.inner.classList.toggle("is-land", land);
        return true;
    }

    /* ---------- (2.4.2) Sort, Filter, Hide Watched and Surprise Me ----------
       Movies' and Series' (key: "movies" or "series", the choices kept for each), shared with a streaming service's
       catalog (js/catalog.js), which keeps the same choices */
    function sortsOf() { return [["default", T("Default Order")], ["added", T("Recently Added")], ["az", T("A to Z")], ["year", T("Year, Newest First")], ["rating", T("Rating, Best First")]].concat(TV.meta.enabled() ? [["imdb", T("IMDb Rating, Highest First")], ["imdblow", T("IMDb Rating, Lowest First")]] : []); }
    function sortOf(key) { var s = TV.pref(key + "Sort"); return s && s !== "default" ? s : "default"; }
    // the Sort chip's name: Sort, or the order chosen
    function sortLabel(key) {
        var sort = sortOf(key), one = sortsOf().filter(function (s) { return s[0] === sort; })[0];
        if (sort === "default" || !one) return T("Sort");
        // (2.1.2) a phone: the sort's first words only ("Rating", not "Rating, Best First"): the whole name made the
        // chip as wide as half the screen (an iPhone); the menu says the rest
        return TV.PORTRAIT ? one[1].split(/[,，،]/)[0] : one[1];
    }
    // the titles in the order chosen; a ranking (Top 100, the trends: id) keeps its rank
    function sortedBy(key, list, id) {
        var how = sortOf(key);
        if (id === "top" || id === "trend") return list;
        if (how === "default" || list.length < 2) return list;
        var rows = list.map(function (x, i) {
            var v;
            if (how === "az") v = S.fold(x.title || x.name);
            else if (how === "year") v = x.year || (TV.meta.known(x) || {}).year || (x._ref && x._ref.y) || 0;
            // (2.4.2) else TMDB's own score of the title, which a service's catalog has for all its titles
            else if (how === "rating") { var m = TV.meta.known(x); v = (m && parseFloat(m.imdb)) || x.rating || (x._ref && x._ref.v) || 0; }
            // (3.1, #198) IMDb's own ratings and nothing else; the titles without one after all the others, both ways
            else if (how === "imdb") v = TV.meta.imdbOf(x) || 0;
            else if (how === "imdblow") v = -(TV.meta.imdbOf(x) || 99);
            else v = x.added || 0;
            return { x: x, v: v, i: i };
        });
        rows.sort(how === "az" ? function (a, b) { return a.v < b.v ? -1 : a.v > b.v ? 1 : a.i - b.i; }
                               : function (a, b) { return (b.v - a.v) || (a.i - b.i); });
        return rows.map(function (r) { return r.x; });
    }
    /* (3.1, #198) The ratings of a list sorted by IMDb that are not known yet, asked in the background; draw() each time some
       came, once the remote is still (alive(): that list is still the one shown) */
    function rateSoon(key, list, id, alive, draw) {
        var how = sortOf(key), job = null, all;
        if (!TV.meta.imdbFill) return;
        // (3.8.1) the Top 100, in IMDb's order whatever the sort (js/data.js byRating): in one go, once every rating is there
        if (id === "top") {
            all = TV.data.topAll(key);
            TV.meta.imdbFill(all, alive, function () {
                TV.uncalm(job); job = TV.calm(function () { if (alive()) draw(); }, all.every(TV.meta.imdbKnown) ? 600 : 4000);          // (one may never come: no network)
            });
            return;
        }
        if ((how !== "imdb" && how !== "imdblow") || id === "trend") return;
        function here() { var h = sortOf(key); return (h === "imdb" || h === "imdblow") && alive(); }
        var n = TV.meta.imdbFill(list, here, function () { TV.uncalm(job); job = TV.calm(function () { if (here()) draw(); }, 1200); });
        if (n > 20) TV.toast(T("Finding the IMDb ratings: the order completes itself in a moment."));
    }
    /* Sort By: the orders, then extra (Jump to a Letter), then Hide Watched. after("sort" or "hide") once one is chosen */
    function sortMenu(key, after, extra) {
        var cur = sortOf(key), hide = !!TV.pref(key + "HideWatched");
        TV.menu(T("Sort By"), sortsOf().map(function (s) {
            return { label: s[1], check: s[0] === cur, run: function () { TV.setPref(key + "Sort", s[0]); after("sort"); } };
        }).concat(extra || []).concat([{ label: T("Hide Watched"), sub: hide ? T("On") : T("Off"), icon: "eyeOff", check: hide, run: function () {
            TV.setPref(key + "HideWatched", !hide);
            after("hide");
            if (TV.views && TV.views.home && TV.views.home.invalidate) TV.views.home.invalidate();     // (2.4) Home's rows follow it
        } }]));
    }
    /* (2.0, #71) Filter: the quality and the audio language of the versions your playlists have (data.js versionInfo).
       A title stays when one of its versions fits both. Kept for Movies and for Series apart. */
    function filterOf(key) { var f = TV.pref(key + "Filter"); return f && typeof f === "object" ? f : {}; }
    function filtered(key) { var f = filterOf(key); return !!(f.res || f.lang); }
    function langLabel(l) { return l === "vost" ? T("Original, Subtitled") : l === "multi" ? T("Several Languages") : TV.langs ? TV.langs.name(l) : l; }
    function filterLabel(key) {
        var f = filterOf(key), bits = [];
        if (f.res) bits.push(f.res === 2160 ? "4K" : f.res + "p+");
        if (f.lang) bits.push(langLabel(f.lang));
        return bits.length ? bits.join(" · ") : T("Filter");
    }
    function fitsVersion(key, v) {
        var f = filterOf(key), vi = D.versionInfo(v);
        if (f.res && vi.res < f.res) return false;
        if (f.lang === "vost") return vi.sub;
        return !f.lang || vi.lang === f.lang || vi.lang === "multi";
    }
    function fitsFilter(key, x) { return !filtered(key) || (x.versions || [x]).some(function (v) { return fitsVersion(key, v); }); }
    // the Filter menu: after() once a quality or a language is chosen
    function filterMenu(key, after) {
        var f = filterOf(key), cat = D.catalog(), langs = {}, items = [];
        (cat ? cat[key].cats : []).forEach(function (c) { if (c.lang && !c.off && c.count) langs[c.lang] = (langs[c.lang] || 0) + c.count; });
        var order = Object.keys(langs).filter(function (l) { return l !== "multi"; }).sort(function (a, b) { return (b === TV.lang) - (a === TV.lang) || langs[b] - langs[a]; });
        if (langs.multi) order.push("multi");
        function set(o) {
            var n = { res: f.res || 0, lang: f.lang || "" }, k;
            for (k in o) n[k] = o[k];
            TV.setPref(key + "Filter", n.res || n.lang ? n : null);
            after();
        }
        items.push({ header: T("Quality") });
        items.push({ label: T("Any Quality"), check: !f.res, run: function () { set({ res: 0 }); } });
        [[2160, "4K"], [1080, T("1080p and Up")], [720, T("HD and Up")]].forEach(function (r) { items.push({ label: r[1], check: f.res === r[0], run: function () { set({ res: r[0] }); } }); });
        items.push({ header: T("Sound") });
        items.push({ label: T("Any Language"), check: !f.lang, run: function () { set({ lang: "" }); } });
        order.concat(["vost"]).forEach(function (l) { items.push({ label: langLabel(l), check: f.lang === l, run: function () { set({ lang: l }); } }); });
        TV.menu(T("Filter"), items);
    }
    /* Surprise Me (2.0, Netflix's Play Something): one of these titles, one you haven't watched when there is one, its
       page opened */
    function surpriseIn(l) {
        var fresh = l.filter(function (x) { return !D.watched(x) && !(TV.likes.of(x.id) < 0); }), pool = fresh.length ? fresh : l;
        if (!pool.length) { TV.sound.edge(); return; }
        TV.sound.select();
        TV.detail.open(pool[Math.floor(Math.random() * pool.length)]);
    }

    // Top 100: the rank on the cover, the first of its marks (3.8.1: it lay over 4K and the language)
    function ranked(card, n) {
        var no = el("b", "card__no" + (n < 4 ? " is-p" + n : ""), String(n)), tags = card.querySelector(".card__tags");
        if (!tags) { card.querySelector(".card__art").appendChild(no); return; }
        tags.classList.remove("has-new");                          // (the IMDb mark has its corner back: "New Episode" is under the rank)
        tags.insertBefore(no, tags.firstChild);
    }
    function make(kind, viewId) {
        var root, chipsEl, chipStrip, gridClip, countEl, infoEl, grid, chips = [], chipEls = [], chipIndex = 0, chipScroll = 0, zone = "grid", visible = false, catId = null, loadTimer = null, dirty = true, lens = false, lensEl = null;
        var genreList = null, coverStale = false, showInfo = null;
        var key = kind === "movies" ? "movies" : "series", soon = kind === "movies";          // soon: its calendar is js/releases.js's

        function build() {
            root = TV.$(viewId);
            root.innerHTML = "";
            chipsEl = el("div", "vod__chips" + (TV.NATIVE ? " nat-x" : ""));   // (2.1) a phone: the row scrolls itself
            chipStrip = el("div", "vod__chipstrip");
            chipsEl.appendChild(chipStrip);
            gridClip = el("div", "vod__grid");
            countEl = el("div", "vod__count");
            infoEl = el("div", "vod__info");
            showInfo = plotPanel(root, infoEl, function () { return visible && grid.current(); });
            root.appendChild(chipsEl); root.appendChild(infoEl); root.appendChild(gridClip); root.appendChild(countEl);
            grid = new TV.Grid({ clip: gridClip, cols: 7, cw: 256, ch: 444, viewH: 820, onFocus: function (i, it) { bgFor(it); paintInfo(); askMore(); },
                /* (2.1) a phone: the categories float over the posters (css/tv2.css), go away while you scroll down and
                   come back as soon as you scroll up, as Netflix's do */
                onScroll: function (sc, d) {
                    if (d > 0) askMore();
                    if (!TV.PORTRAIT) return;
                    var away = sc > 24 && (d > 2 ? true : d < -2 ? false : chipsEl.classList.contains("is-away"));
                    chipsEl.classList.toggle("is-away", away);
                },
                // (2.0) Top 100: each cover with its rank
                make: function (it, i) {
                    // (2.0, n°80) the Calendar: each cover with the day of its episode
                    var ep = catId === "calendar" && !soon && cal.info[it.id], f = catId === "calendar" && (ep || (TV.releases && TV.releases.info(it))), said = f && (ep ? calLabel(ep) : TV.releases.label(it));
                    if (f) {
                        if (TV.card.land() && !it.soon) return TV.card.wide(it, { sub: said });
                        var p = TV.card.poster(it), s = p.querySelector(".card__sub");
                        p._said = said;                 // (3.1) js/opencard.js: said there too
                        if (it.soon && TV.releases.isWaiting(it.soon)) p.querySelector(".card__art").appendChild(el("div", "card__wait", TV.icon("bell", 24)));
                        if (s) { s.textContent = said; s.className += " is-cal" + (f.isNew ? " is-new" : ""); }
                        return p;
                    }
                    var c = TV.card.title(it); if (catId === "top") ranked(c, i + 1); return c; } });
        }
        var bgFor = TV.debounce(function (it) {
            return;                                     // fixed backdrop in the grid: smoother on the screen
            if (!visible || !it || zone !== "grid") return;
            if (it.backdrop) TV.bg(it.backdrop, "dark");
            TV.meta.lookup(it).then(function (m) { if (m && m.backdrop && grid.current() === it && visible) TV.bg(m.backdrop, "dark"); });
        }, 500);

        /* Sort, New, Top Rated, My List, then ONE chip for the rest: the genres (TMDB) and the provider's categories in a
           vertical list, like Live TV's Categories (a row of 30 chips to scroll through was too long). The chip shows
           the genre or category you are on. */
        // (2.1, #95) All has its own chip now (it was only in Genres > Provider's Categories): not one of the list's
        function inList(id) { return !!id && ["sort", "filter", "all", "recent", "top", "mylist", "watched", "genres", "surprise", "together", "calendar", "universes", "store"].indexOf(String(id)) < 0; }
        // Filter (filterMenu, above), kept for this kind
        function filterOn() { return filtered(key); }
        function filterName() { return filterLabel(key); }
        function fitsOne(v) { return fitsVersion(key, v); }
        function fits(x) { return fitsFilter(key, x); }
        function chooseFilter() {
            filterMenu(key, function () { buildChips(); chipIndex = 1; load(catId); zone = "chips"; grid.setActive(false); paintChips(); });
        }
        // one of the provider's categories of THIS kind (a movie category and a series one can share their number)
        function catIn(id) {
            var cat = D.catalog(), l = cat ? cat[key].cats : [];
            for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
            return null;
        }
        function nameOf(id) {
            if (id === "g:x:premium") return T("IMAX and Dolby");
            if (String(id).indexOf("g:") === 0) { var g = (genreList || []).filter(function (x) { return "g:" + x.id === id; })[0]; return g ? g.name : ""; }
            if (id === "all") return T("All");
            var c = catIn(id);
            return c && c.name ? c.name : "";
        }
        // a category that is still there and shown (a genre always is; one of the provider's may have gone or been hidden)
        function exists(id) { var c; return !inList(id) || String(id).indexOf("g:") === 0 || id === "all" || !!((c = catIn(id)) && c.name && !c.off); }
        function buildChips() {
            var sort = sortNow(), sortName = sortLabel(key);
            // (2.0) the genre or category right after Sort; Top 100: TMDB's best rated with many votes, in their rank
            var cur = TV.pref(key + "Cat"), here = inList(cur) ? nameOf(cur) : "";
            /* (2.1, #95) All right after the list's chip: one press back to every title after a genre, New, Top 100 or My
               List (the choice is kept after a restart, and the way back was hidden in Provider's Categories) */
            /* (2.2.1, #124 #125) Settings > Display > Categories in Movies and Series: the provider's own categories in this
               row, in their order (the one set on the phone too), instead of APL TV's (Provider's) or after them (Both).
               The list's chip stays at the end for the genres and every category. */
            var mode = catMode(), prov = mode === "apl" ? [] : provChips();
            if (prov.length && provHas(cur)) here = "";
            var listChip = { id: "genres", name: here || (genreList && genreList.length ? T("Genres") : T("Categories")) };
            if (mode === "provider" && prov.length) {
                chips = [{ id: "sort", name: sortName }, { id: "filter", name: filterName() }, { id: "all", name: T("All") }, { id: "recent", name: T("New") }, { id: "mylist", name: T("My List") }]
                    .concat(prov).concat([listChip]);
            } else {
                chips = [{ id: "sort", name: sortName }, { id: "filter", name: filterName() }, listChip,
                         { id: "all", name: T("All") }, { id: "recent", name: T("New") }, { id: "top", name: T("Top 100") }, { id: "mylist", name: T("My List") }];
                if (kind === "series" && (TV.meta.enabled() || (TV.trakt && TV.trakt.list && TV.trakt.list("cal")))) chips.push({ id: "calendar", name: T("Calendar") });
                if (kind === "movies" && TV.releases && TV.releases.can()) chips.push({ id: "calendar", name: T("Calendar") });          // (2.6) js/releases.js
                if (D.recentlyWatched(key).length) chips.push({ id: "watched", name: T("Recently Watched") });
                chips.push({ id: "surprise", name: T("Surprise Me") });
                if (TV.choose && TV.room.can()) chips.push({ id: "together", name: T("Choose Together") });      // (2.5) js/choose.js
                // (2.4) the universes with this kind of title in your playlists (js/universes.js): a list, then a universe's page
                if (TV.universes && TV.universes.has(kind)) chips.push({ id: "universes", name: T("Universes") });
                else if (TV.universes && !TV.universes.fresh() && !uniAsked) { uniAsked = true; TV.universes.ready(function () { uniAsked = false; if (visible && TV.universes.has(kind)) { var keep = chips[chipIndex] && chips[chipIndex].id; buildChips(); selectChip(keep); paintChips(); } }); }
                chips = chips.concat(prov);
            }
            if (TV.store3d && TV.store3d.can()) chips.splice(mode === "provider" && prov.length ? 5 : chips.length - prov.length, 0, { id: "store", name: T("Video Store") });       // js/store3d.js
            if (!genreList) TV.meta.genres(kind === "movies" ? "movie" : "tv").then(function (l) { genreList = l; if (visible) { var keep = chips[chipIndex] && chips[chipIndex].id; buildChips(); selectChip(keep); paintChips(); } });
            chipStrip.innerHTML = "";
            // the magnifier, left of the chips: opens the quick search (the one of the Search tab) from here
            lensEl = el("div", "chip chip--lens", TV.icon("search", 26));
            chipStrip.appendChild(lensEl);
            lens = false;
            var mark = TV.live.listMarks(chips);
            chipEls = chips.map(function (c) {
                var from = mark(c);
                if (from) chipStrip.appendChild(from);
                var e = el("div", "chip" + ((c.id === "sort" && sort !== "default") || (c.id === "filter" && filterOn()) ? " is-on" : ""),
                    (c.id === "together" ? TV.icon(TV.supporter() ? "thumbsUp" : "lock", 24) + "&nbsp;&nbsp;" : c.id === "sort" ? TV.icon("sort", 24) + "&nbsp;&nbsp;" : c.id === "genres" ? TV.icon("list", 24) + "&nbsp;&nbsp;" : c.id === "filter" ? TV.icon("quality", 24) + "&nbsp;&nbsp;" : c.id === "store" ? TV.icon(TV.store3d.icon(), 24) + "&nbsp;&nbsp;" : "") +
                    (c.tag ? "<span class='lrow__flag'>" + esc(c.tag) + "</span>" : "") + esc(c.name));
                chipStrip.appendChild(e);
                return e;
            });
            selectChip(TV.pref(key + "Cat") || firstCat());
        }
        /* (2.2.1, #124 #125) the provider's categories as chips: the ones shown (not hidden, nor adult unless allowed), in the
           provider's order or yours; 150 at most (the list's chip has them all) */
        function catMode() { var m = TV.pref("vodCatMode"); return m === "provider" || m === "both" ? m : "apl"; }
        function provChips() {
            var cat = D.catalog(), adult = TV.pref("showAdult");
            return (cat ? cat[key].cats : []).filter(function (c) { return c.name && (adult || !c.adult) && !c.off && !D.catNameHidden(c.name) && c.count !== 0; })
                .slice(0, 150).map(function (c) { return { id: c.id, name: c.name, tag: c.tag, srcName: c.srcName, prov: true }; });
        }
        function provHas(id) { for (var i = 0; i < chips.length; i++) if (chips[i].prov && chips[i].id === id) return true; return catMode() !== "apl" && provChips().some(function (c) { return c.id === id; }); }
        function chipOf(id) { for (var i = 0; i < chips.length; i++) if (chips[i].id === id) return i; return -1; }
        /* (2.1, #95) what opens when nothing was chosen yet: All (New before); still New on a big playlist, where all its
           titles in one list (up to 300,000) weigh on a TV's memory each time the page is drawn */
        function firstCat() { return D.big && D.big() ? "recent" : "all"; }
        function selectChip(want) {
            if (inList(want) && chipOf(want) < 0) want = "genres";     // a genre or a category: its chip is the list's (or its own, #124)
            chipIndex = 0;                                     // by default All or New (firstCat), never Sort nor Filter
            var first = firstCat();
            for (var j = 0; j < chips.length; j++) if (chips[j].id === first) { chipIndex = j; break; }
            for (var i = 0; i < chips.length; i++) if (chips[i].id === want && want !== "sort") { chipIndex = i; break; }
        }
        /* The list: the genres, then the provider's categories (by country when there are many, as in Live TV) */
        function openGenres() {
            var cur = catId;
            function pick(id) {
                load(id); buildChips(); paintChips();
                if (grid.items.length) { zone = "grid"; grid.setActive(true); paintChips(); }
            }
            function provider() {
                TV.live.pickCategory(cur, function (c) { pick(c.id); }, [{ id: "all", name: T("All") }], key, T("Provider's Categories"));
            }
            if (!genreList || !genreList.length) { provider(); return; }
            var mine = String(cur).indexOf("g:") === 0;
            // (2.1, #95) All first: every title again, whatever genre or category you were on
            // (2.4, Reddit) the provider's categories right after it, not under twenty genres
            TV.menu(T("Genres"), [{ label: T("All"), check: cur === "all", focus: cur === "all", run: function () { pick("all"); } },
                                  { label: T("Provider's Categories"), icon: "list", focus: inList(cur) && !mine, run: provider }].concat([{ id: "x:premium", name: T("IMAX and Dolby") }].concat(genreList).map(function (g) {
                var id = "g:" + g.id;
                return { label: g.name, check: id === cur, focus: id === cur, run: function () { pick(id); } };
            })));
        }

        /* Sort (first chip): the same titles in another order, for every category. Remembered for Movies and Series apart
           (sortMenu, above) */
        function sortNow() { return sortOf(key); }
        function sorted(list, id) { return sortedBy(key, list, id); }
        function chooseSort() {
            sortMenu(key, function (what) {
                if (what === "sort") { buildChips(); chipIndex = 0; }
                load(catId); zone = "chips"; grid.setActive(false); paintChips();
            }, grid.items.length > 24 && catId !== "top" && catId !== "trend" ? [{ label: T("Jump to a Letter"), icon: "sort", run: jumpLetter }] : []);
        }
        /* (2.0) Jump to a letter: the list goes A to Z, then the letters it has, OK on one goes to its first title */
        function jumpLetter() {
            if (sortNow() !== "az") { TV.setPref(key + "Sort", "az"); buildChips(); load(catId); }
            var firsts = [], seen = {};
            grid.items.forEach(function (x, i) {
                var f = S.fold(x.title || x.name || "").charAt(0).toUpperCase();
                if (!/[A-Z]/.test(f)) f = "#";
                if (!seen[f]) { seen[f] = 1; firsts.push([f, i]); }
            });
            TV.menu(T("Jump to a Letter"), firsts.map(function (p) {
                return { label: p[0] === "#" ? T("# 0–9 and others") : p[0], run: function () { zone = "grid"; grid.setActive(true); grid.focus(p[1]); paintChips(); } };
            }));
        }
        // Surprise Me: a title of the category you are on (surpriseIn, above)
        function surprise() { surpriseIn(grid.items.length ? grid.items : D.itemsIn(key, "recent")); }
        function paintChips() {
            var here = zone === "chips" && TV.shell.focusOn() === "view";
            if (lensEl) lensEl.classList.toggle("is-focused", lens && here);
            chipEls.forEach(function (e, i) {
                if (i === chipIndex && !lens && here) TV.grow(e);
                e.classList.toggle("is-focused", i === chipIndex && !lens && here);
                e.classList.toggle("is-current", chips[i].id === catId || (chips[i].id === "genres" && inList(catId) && chipOf(catId) < 0));
            });
            var c = lens ? lensEl : chipEls[chipIndex];
            if (c) TV.lift(c);
            /* The row follows the focused chip only while the chips have the focus. Reading a chip's place right after
               the grid was built forced the layout of the whole page: Movies froze 1.9 s on the M8 when it opened. Its
               place is kept once read (the chips are built again when they change). */
            if (c && zone === "chips") {
                if (c._w === undefined) { c._x = c.offsetLeft; c._w = c.offsetWidth; }
                var x = c._x, w = c._w;
                if (x - chipScroll + w > 1700) chipScroll = x + w - 1700;
                if (x - chipScroll < 0) chipScroll = Math.max(0, x - 40);
                chipStrip.style.transform = TV.tx(-chipScroll, chipStrip);
            }
            showCurrentChip();
            paintInfo();
        }
        /* (2.1) a phone: the row of categories shows the one you are on, once for each category (My List, kept from the
           last time, was off the screen on the right: nothing said what the page showed). The finger moves the row
           after that (js/touch.js reads the same transform) */
        var shownCat = null;
        function showCurrentChip() {
            if (!TV.PORTRAIT || !visible || catId === shownCat) return;
            var cur = chipEls.filter(function (e) { return e.classList.contains("is-current"); })[0], vw = chipsEl.clientWidth - 2 * chipStrip.offsetLeft;
            if (!cur || vw <= 0) return;
            shownCat = catId;
            var m = /translateX\((-?[\d.]+)px\)/.exec(chipStrip.style.transform || ""), now = TV.NATIVE ? chipsEl.scrollLeft : m ? (TV.RTL ? 1 : -1) * parseFloat(m[1]) : 0, to = now;
            if (cur.offsetLeft + cur.offsetWidth - now > vw) to = cur.offsetLeft + cur.offsetWidth - vw;
            if (cur.offsetLeft - now < 0) to = cur.offsetLeft;
            // (2.5) from the start of a button, never from its middle
            if (to > 0) { var all = chipStrip.children, first = all[0].offsetLeft, q; for (q = 0; q < all.length; q++) if (all[q].offsetLeft - first >= to - 1) { to = all[q].offsetLeft - first; break; } }
            to = TV.clamp(to, 0, Math.max(0, chipStrip.offsetWidth - vw));
            if (to !== now) { if (TV.NATIVE) chipsEl.scrollLeft = Math.round(to); else chipStrip.style.transform = TV.tx(-Math.round(to), chipStrip); }
        }

        /* (2.1, asked on Reddit) The plot of the poster you are on, at the top (plotPanel, above): once you are down in
           the posters, the tabs and the categories go away and the title, its details and its plot take their place */
        function paintInfo() {
            if (!root) return;
            var on = visible && plotOn() && zone === "grid" && TV.shell.focusOn() === "view" && !!grid.current();
            showInfo(on);
            if (TV.shell.topAway) TV.shell.topAway(on);
            previewSoon();
        }
        /* (2.4.2, #154) js/preview.js: the poster you stay on plays its trailer behind the page */
        function previewNow() { return visible && zone === "grid" && TV.shell.focusOn() === "view" && TV.topNav() === TV.shell.screen && grid.current() || null; }
        function previewSoon() {
            if (!TV.preview) return;
            var it = previewNow(), still = function () { return previewNow() === it; };
            // (3.0) js/opencard.js, as on Home
            if (TV.openCard && TV.openCard.want(key, it, still, grid.cards[grid.index], grid)) { TV.preview.leave(key); return; }
            TV.preview.want(key, it, still);
        }
        // the provider's category you are on, when the list's chip is the one focused (OK held: hide it)
        function provCat() {
            var c = chips[chipIndex];
            if (c && c.prov) { var p = catIn(c.id); return p && p.kind ? p : null; }
            if (!c || c.id !== "genres" || !inList(catId) || String(catId).indexOf("g:") === 0 || catId === "all") return null;
            var o = catIn(catId);
            return o && o.kind ? o : null;
        }
        function waiting(id) {
            if (id === "g:x:premium") return false;
            if (String(id).indexOf("g:") === 0) return !D.genreReady(key, id.slice(2));
            return id === "top" && !D.topReady(key);
        }
        function load(id, keep) {
            keep = keep && id === catId && grid.items.length;
            if (id === "sort" || id === "filter" || id === "genres" || id === "surprise" || id === "together" || id === "universes" || id === "store") return;
            catId = id;
            TV.setPref(key + "Cat", id);
            var isCal = id === "calendar";
            var calAgain = function () { if (visible && catId === "calendar") load("calendar", true); };
            if (isCal) (soon ? TV.releases.load : calendar)(calAgain);
            if (isCal && !soon && TV.releases) TV.releases.loadSeries(calAgain);          // (3.1, #209) then the new series to come
            var t0 = Date.now(), raw = isCal ? (soon ? TV.releases.items() : cal.items.concat(TV.releases ? TV.releases.series().filter(function (x) { return !cal.info[x.id]; }) : [])) : filterOn() && (id === "recent" || id === "new") && D.newestFitting ? D.newestFitting(key, id, fitsOne) : D.itemsIn(key, id), t1 = Date.now(), items = isCal ? raw : sorted(raw, id);
            if (Date.now() - t0 > 150 || TV.DEV) TV.log("vod " + key + " " + id + ": " + items.length + " titles, found in " + (t1 - t0) + " ms, sorted (" + sortNow() + ") in " + (Date.now() - t1) + " ms");
            // Hide Watched (2.0): the titles you watched are left out, but never from Recently Watched or My List
            if (TV.pref(key + "HideWatched") && id !== "watched" && id !== "mylist" && !isCal) items = items.filter(function (x) { return !D.watched(x); });
            if (filterOn() && !isCal) items = items.filter(fits);
            // (2.4.2) the columns and the covers' size (fitGrid, above)
            if (fitGrid(grid, gridClip)) keep = false;
            if (keep) grid.update(items); else grid.set(items, 0);
            if (!keep && !isCal) rateSoon(key, items, id, function () { return visible && catId === id; }, function () { load(id, true); });
            grid.setActive(zone === "grid" && TV.shell.focusOn() === "view");
            
            if (!items.length) {
                gridClip.querySelector(".vod__gridin").innerHTML = "<div class='empty' style='top:200px;width:1728px'><div class='empty__text'>" +
                    esc(emptyText(id)) + "</div></div>";
            }
            paintChips();
            if (!keep) moreTries = 0;
            askMore(true);
        }
        /* (3.6, #226) An addon's catalog comes a page at a time (js/data.js nextPage): the next one is asked four rows before
           the end. The titles join at the end, so the ones you see don't move; in another order than the addon's (Sort),
           once you stop pressing keys. again: asked by the page itself, six times at most (a filter may leave none of them) */
        var moreTries = 0;
        function askMore(again) {
            if (!visible || (catId !== "all" && !inList(catId)) || String(catId).indexOf("g:") === 0) return;
            if (!again) moreTries = 0;
            var rows = Math.ceil(grid.items.length / grid.cols), at = Math.max(Math.floor(grid.index / grid.cols), Math.floor((grid.scroll + grid.viewH) / grid.ch)), id = catId;
            if (rows - at > 4 || moreTries >= 6) return;
            if (D.nextPage(key, id, function (n) {
                if (!visible) { dirty = dirty || !!n; return; }
                if (!n || id !== catId) askMore(true);
                else if (sortNow() === "default" || !grid.items.length) load(id, true);
                else refreshSoon();
            })) moreTries++;
        }

        function emptyText(id) {
            if (id === "mylist") return T("Nothing here yet: hold OK on a title to add it to My List.");
            if (id === "g:x:premium") return (TV.NO_TORRENTS ? T("Your playlists name no title in IMAX or Dolby.") : T("Your playlists name no title in IMAX or Dolby. Stremio addons with a debrid service (Torrentio, Comet, MediaFusion) give such versions: they show on a title's page, in Versions."));
            if (id === "watched") return T("What you watch will appear here.");
            if (id === "calendar" && soon) return TV.releases.asking() ? T("Finding the movies to come…") : T("No movie to come was found. Try again later.");
            if (id === "calendar") return cal.asking || (TV.releases && TV.releases.askingSeries()) ? T("Finding the next episodes of your series…") : T("No episode of your series in the coming two months. The series you watch or keep in My List show here.");
            if (filterOn()) return T("No title here fits the filter. Filter > Any Quality and Any Language show them all.");
            var cat = D.catalog();
            if (cat && !cat[key].items.length) return kind === "movies" ? T("No movies came from your playlists yet. APL TV asks your provider again by itself.") : T("No series came from your playlists yet. APL TV asks your provider again by itself.");
            if (waiting(id)) return T("Finding these titles in your catalog…");
            // (2.0) a kids profile: its categories are shut by the profile, not in Settings (which it can't open)
            return D.offCats() && !TV.profiles.isKid() ? T("Nothing here. Some countries or categories are hidden: Settings, Countries and Categories.") : T("Nothing here.");
        }

        /* A genre (Netflix, Anime…) or Top Rated still being found in the background grows while you browse it:
           the new titles join once you stop pressing keys, and you stay on the title you were on
           (before, the whole list started over from the first title: "it keeps jumping up"). */
        var refreshJob = null;
        function refreshSoon() {
            TV.uncalm(refreshJob);
            refreshJob = TV.calm(function () {
                if (!visible) { dirty = true; return; }
                if (!grid.items.length) { load(catId); return; }        // was showing "Finding these titles…"
                var t0 = Date.now();
                load(catId, true);              // (3.1) with Hide Watched and the filter, which this forgot
                TV.log("vod " + key + " " + catId + " drawn again when its titles came, in " + (Date.now() - t0) + " ms");
            }, 1200);
        }

        /* keep: the same category drawn again (a title hidden, the playlist refreshed): you stay where you were */
        function render(keep) {
            dirty = false;
            if (!D.catalog() || !D.sources().length) {
                chipStrip.innerHTML = ""; grid.set([], 0);
                gridClip.querySelector(".vod__gridin").innerHTML = "<div class='empty' style='top:160px;width:1728px'><div class='empty__title'>" + esc(T("No playlist yet")) +
                    "</div><div class='empty__text'>" + esc(T("Add one in Settings.")) + "</div></div>";
                return;
            }
            buildChips();
            var want = TV.pref(key + "Cat") || firstCat();
            load(want !== "sort" && want !== "genres" && exists(want) ? want : firstCat(), keep);
        }

        var view = {
            show: function () {
                if (!root) build();
                visible = true;
                if (dirty) render(true); else { paintChips(); if (coverStale) grid.refreshCard(grid.index); grid.draw(); }
                coverStale = false;
                TV.bg("", "dark");
            },
            hide: function () { visible = false; if (TV.openCard) TV.openCard.leave(key); if (TV.preview) TV.preview.leave(key); TV.meta.clearQueue(); TV.$("bg").classList.remove("is-dark"); },
            enter: function () { zone = grid.items.length ? "grid" : "chips"; lens = false; paintChips(); grid.setActive(zone === "grid"); },
            /* Back (#56): deep in the grid, to its first row; on the first row, up to the categories (My List, New…);
               there, out to the tabs as before */
            backHandled: function () {
                if (zone !== "grid") return false;
                if (grid.index >= grid.cols) { grid.focus(0); TV.sound.tick(); return true; }
                zone = "chips"; lens = false; TV.sound.tick(); grid.setActive(false); paintChips(); return true;
            },
            blur: function () { grid.setActive(false); paintChips(); },
            /* (2.1.2) a tap (js/touch.js byTile): the focus straight to the category or the title it touches. It walked
               there with the arrows, a row at a time up the grid, at most 60: from far down, a tap on Top 100 or Sort did
               nothing until it was tapped again (an iPhone) */
            pointAt: function (el) {
                if (!grid) return false;
                for (var i = 0; i < chipEls.length; i++) if (chipEls[i] && chipEls[i].contains(el)) {
                    if (zone !== "chips" || chipIndex !== i) { zone = "chips"; chipIndex = i; grid.setActive(false); paintChips(); }
                    return true;
                }
                if (!gridClip.contains(el)) return false;
                var at = -1;
                for (var k in grid.cards) if (grid.cards[k] && grid.cards[k].contains(el)) { at = +k; break; }
                if (at < 0) return false;
                if (zone !== "grid") { zone = "grid"; grid.setActive(true); paintChips(); }
                if (at !== grid.index) grid.focus(at);
                return true;
            },
            key: function (code) {
                var K = TV.KEY;
                if (zone === "chips") {
                    if (code === K.LEFT || code === K.RIGHT) {
                        if (lens) { if (code === K.LEFT) TV.sound.edge(); else { lens = false; TV.sound.tick(); paintChips(); } return true; }
                        var n = chipIndex + (code === K.LEFT ? -1 : 1);
                        if (n < 0 && lensEl) { lens = true; TV.sound.tick(); paintChips(); return true; }
                        if (n < 0 || n >= chips.length) { TV.sound.edge(); return true; }
                        // moving along the row opens nothing: the category you are on stays until OK or Down
                        // (before, each category passed loaded itself, so going back to Sort left yours)
                        chipIndex = n; TV.sound.tick(); paintChips();
                        return true;
                    }
                    if (code === K.DOWN) {
                        var c = lens ? null : chips[chipIndex];
                        lens = false;
                        if (c && c.id !== "sort" && c.id !== "filter" && c.id !== "genres" && c.id !== "surprise" && c.id !== "together" && c.id !== "universes" && c.id !== "store" && c.id !== catId) load(c.id);     // Genres: down to the one you are on
                        if (grid.items.length) { zone = "grid"; TV.sound.tick(); paintChips(); grid.setActive(true); } else TV.sound.edge();
                        return true;
                    }
                    if (code === K.UP) return false;
                    return true;
                }
                var dir = { 37: "left", 38: "up", 39: "right", 40: "down" }[code];
                if (!dir) return false;
                if (!grid.move(dir)) {
                    if (dir === "up") { zone = "chips"; lens = false; TV.sound.tick(); grid.setActive(false); paintChips(); }
                    else TV.sound.edge();
                }
                return true;
            },
            ok: function () {
                if (zone === "chips" && lens) { TV.openSearch(); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "sort") { clearTimeout(loadTimer); chooseSort(); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "filter") { clearTimeout(loadTimer); chooseFilter(); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "genres") { clearTimeout(loadTimer); openGenres(); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "surprise") { surprise(); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "together") { TV.choose.open(key); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "universes") { TV.universes.menu(kind); return; }
                if (zone === "chips" && chips[chipIndex] && chips[chipIndex].id === "store") { TV.store3d.open(key); return; }
                if (zone === "chips") { clearTimeout(loadTimer); lens = false; load(chips[chipIndex].id); if (grid.items.length) { zone = "grid"; grid.setActive(true); paintChips(); } return; }
                var it = grid.current();
                if (it && it.soon) { TV.releases.open(it, function () { load(catId, true); grid.refreshCard(grid.index); }); return; }
                if (it) TV.detail.open(it);
            },
            canHold: function () { return zone === "grid" ? !!grid.current() : zone === "chips" && !lens && !!provCat(); },
            longOk: function () {
                if (zone === "chips") {             // OK held on the list's chip, on one of the provider's categories: hide it, or its whole country
                    TV.categoryMenu(provCat(), function () {
                        buildChips(); load(exists(catId) ? catId : "recent"); zone = "chips"; paintChips();
                    });
                    return;
                }
                var it = grid.current();
                if (it && it.soon) { TV.releases.open(it, function () { load(catId, true); grid.refreshCard(grid.index); }); return; }
                TV.titleMenu(it, function () { load(catId, true); grid.refreshCard(grid.index); grid.draw(); });
            },
            // (2.4, #84) a refreshed catalog drawn again once the remote is still: the covers never move under a press
            invalidate: function () {
                dirty = true;
                if (!visible) return;
                TV.uncalm(invJob);
                invJob = TV.calm(function () { if (dirty && visible) render(true); }, 900);
            }
        };
        var invJob = null, uniAsked = false;
        TV.onPref(function (k) { if (k === "vodCatMode") view.invalidate(); });
        D.onChange(function (w) {
            if (w === "catalog" || w === "hidden") view.invalidate();
            else if (w === "resume") { if (catId === "watched") dirty = true; else coverStale = true; }
            else if ((w === "top" && catId === "top") || (w === "genre" && String(catId).indexOf("g:") === 0)) { if (visible) refreshSoon(); else dirty = true; }
            else if (w === "more") { if (visible) refreshSoon(); else dirty = true; }        // (2.4.2) a category's other titles, read from the saved copy
        });
        if (TV.turned) TV.turned(function () { if (root) view.invalidate(); });      // a phone turned: 4 or 7 a row
        return view;
    }

    TV.views = TV.views || {};
    TV.views.movies = make("movies", "v-movies");
    TV.views.series = make("series", "v-series");
    TV.vodFit = fitGrid;                            // (2.4.2) js/catalog.js
    TV.vodPlot = { on: plotOn, panel: plotPanel };  // (2.4.2) js/catalog.js
    TV.vodChoices = { sortLabel: sortLabel, sorted: sortedBy, rate: rateSoon, sortMenu: sortMenu, isSorted: function (key) { return sortOf(key) !== "default"; },
                      filterLabel: filterLabel, filtered: filtered, fits: fitsFilter, filterMenu: filterMenu, surprise: surpriseIn };     // (2.4.2) js/catalog.js
})(window);
