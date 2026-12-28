/* ============================================================
   catalog.js: (2.5, #147) a streaming service's catalog, laid out as
   Movies and Series are: the service's wordmark at the top left in a
   light of its colour, under it Movies or Series (with how many) and the
   choices of the Movies and Series pages (Sort, Filter, Genres, Surprise
   Me: js/vod.js), then all its titles that your playlists have in the
   same grid of covers (js/ui.js Grid, js/vod.js fitGrid). Opened from the
   service's page (View Catalog, js/person.js); Back comes back to it.
   The rows "Netflix Movies", "HBO Max Series"… that Home can show
   (js/home.js, Settings > Streaming Services) are its first titles.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var KINDS = ["movies", "series"];

    /* ---------- the titles ----------
       TMDB's: all the service offers in your country (js/meta.js platformAll), else Home's list of it (an older
       server); then the titles of your playlists' categories named after it (js/person.js) that TMDB did not bring.
       Never a hidden one (a kids profile's limits, the titles and themes you hid: data.js itemsIn, isHidden). */
    function gidAll(p) { return "x:" + p.id + ":all"; }
    function gidHome(p) { return "x:" + p.id; }
    /* TMDB out of reach: Home asks again 5 minutes later at the soonest (its rows are drawn again often), the catalog
       opened asks at once (again) */
    var failed = {};
    function load(p, kind, again) {
        if (p.mine) return Promise.resolve(titles(p, kind));               // (#159) your playlists' categories only (js/home.js MORE)
        var k = p.id + ":" + kind;
        if (!again && failed[k] && Date.now() - failed[k] < 300000) return Promise.resolve(titles(p, kind) || []);
        function done() { var l = titles(p, kind); if (l) delete failed[k]; else failed[k] = Date.now(); return l || []; }
        return D.genreItems(kind, gidAll(p), true).then(function (l) {
            return l && l.length ? null : D.genreItems(kind, gidHome(p), true);
        }).then(done, done);
    }
    // what is known now; null while TMDB's list is still being found
    function titles(p, kind) {
        var a = gidAll(p), h = gidHome(p);
        if (!p.mine && !D.genreReady(kind, a)) return null;
        var l = p.mine ? [] : D.itemsIn(kind, "g:" + a), seen = {}, out = [];
        if (!p.mine && !l.length && D.genreReady(kind, h)) l = D.itemsIn(kind, "g:" + h);
        function add(x) {
            if (!x || D.isHidden(x)) return;
            var vs = x.versions || [x];
            for (var i = 0; i < vs.length; i++) if (seen[vs[i].id]) return;
            vs.forEach(function (v) { seen[v.id] = 1; });
            out.push(x);
        }
        l.forEach(add);
        var cats = TV.person && TV.person.playlistCats ? TV.person.playlistCats(p) : [];
        cats.forEach(function (c) { if (c.kind === kind) D.itemsIn(kind, c.cat.id).forEach(add); });
        return out;
    }
    // "Netflix Movies", "HBO Max Series": a row's name on Home and in Settings
    function rowName(p, kind) { return kind === "movies" ? T("{name} Movies", { name: p.name }) : T("{name} Series", { name: p.name }); }
    /* (2.4.2) The service's wordmark: TMDB's logo of its network (Netflix 213, Prime Video 1024, Disney+ 2739, HBO Max
       8304, Apple TV 2552, Paramount+ 4330, Canal+ 285), an SVG, sharp on any screen. ink "white": a dark logo, white
       on the dark page; "box": Canal+'s black box melts into the page. h: its height against the others' (Disney+'s
       arc, Prime Video's smile take room), so that all look as big; x: its empty left margin (a part of its height),
       taken back so that its letters start at the grid's edge. glow: its colour's light (faint for a black and white one) */
    var MARKS = {
        netflix: { path: "/wwemzKWzjKYJFfCeiB57q3r4Bcm", glow: "229,9,20" },
        prime: { path: "/w7HfLNm9CWwRmAMU58udl2L7We7", h: 1.3, glow: "0,120,230" },
        disneyplus: { path: "/1edZOYAfoyZyZ3rklNSiUpXX30Q", ink: "white", h: 1.5, glow: "17,60,207" },
        hbo: { path: "/gqWI9y0owo9sxgzZD7TXOeILYI9", ink: "white", h: 0.9, glow: "104,40,220" },
        appletv: { path: "/bngHRFi794mnMq34gfVcm9nDxN1", ink: "white", h: 1.15, glow: "150,150,160", a: 0.16 },
        paramount: { path: "/fi83B1oztoS47xxcemFdPMhIzK", h: 1.2, glow: "0,100,255" },
        canal: { path: "/9aotxauvc9685tq9pTcRJszuT06", ink: "box", h: 1.3, x: 0.176, glow: "150,150,160", a: 0.16 }
    };
    /* node shows p's wordmark; its name in big bold letters where there is none (or it does not load) */
    function markInto(node, p) {
        var m = MARKS[p.id];
        node.innerHTML = "";
        node.setAttribute("aria-label", p.name);
        node.classList.remove("is-name");
        function word() { node.innerHTML = ""; node.classList.add("is-name"); node.appendChild(el("span", "mark__name", esc(p.name))); }
        if (!m) { word(); return; }
        var im = new Image();
        im.className = "mark__img" + (m.ink ? " is-" + m.ink : "");
        im.alt = "";
        if (m.h) im.style.setProperty("--mh", String(m.h));
        if (m.x) im.style.setProperty("--mx", String(m.x));
        im.onerror = function () { if (im.parentNode === node) word(); };      // not once another service's is there
        im.src = "https://image.tmdb.org/t/p/original" + m.path + ".svg";
        node.appendChild(im);
    }
    // its colour, for the light at the top of its catalog: Netflix's red, Disney+'s blue…
    function accent(p) {
        var m = String(p.bg || "").match(/#[0-9a-f]{6}|#[0-9a-f]{3}\b/gi), c = /gradient/.test(p.bg) && m ? m[m.length - 1] : (p.fg || "#fff");
        if (c.length === 4) c = "#" + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2) + c.charAt(3) + c.charAt(3);
        return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)].join(",");
    }

    /* ---------- the page ---------- */
    var root, tintEl, brandEl, chipsEl, chipStrip, segEl, gridClip, countEl, infoEl, showInfo, grid, ctlEls = [];
    var cur = null, kind = "movies", ctlIndex = 0, zone = "chips", isOpen = false, onBack = null, token = 0, untouched = false, stripX = 0;
    // how many movies and series (null: not known yet), counted when the titles change, never at each press
    var counts = {};
    // (2.4.2) how many each kind has here before Hide Watched and the Filter: none, its half of the switch goes
    var have = {};
    // each service: the kind shown last, the title you were on and the genre chosen in each, while APL TV runs
    var memo = {};
    var C = TV.vodChoices;
    /* the controls' row: Movies, Series (one switch), then the Movies and Series pages' own choices */
    var CTLS = ["movies", "series", "sort", "filter", "genres", "surprise"];

    function build() {
        root = TV.$("catalog");
        if (!root) {
            // made here: a TV that updates its pages from GitHub keeps its installed index.html
            root = el("section", "catalog");
            root.id = "catalog"; if (TV.motionWatch) TV.motionWatch(root);
            var after = TV.$("person");
            if (after && after.parentNode) after.parentNode.insertBefore(root, after.nextSibling); else document.body.appendChild(root);
        }
        root.innerHTML = "";
        tintEl = el("div", "catalog__tint");
        brandEl = el("div", "catalog__brand");
        chipsEl = el("div", "vod__chips catalog__bar" + (TV.NATIVE ? " nat-x" : ""));
        chipStrip = el("div", "vod__chipstrip");
        chipsEl.appendChild(chipStrip);
        gridClip = el("div", "vod__grid");
        countEl = el("div", "vod__count");
        infoEl = el("div", "vod__info");
        // Plot Above the Posters (Settings > Display), as in Movies: js/vod.js plotPanel
        showInfo = TV.vodPlot.panel(root, infoEl, function () { return isOpen && grid.current(); });
        root.appendChild(tintEl); root.appendChild(brandEl); root.appendChild(chipsEl); root.appendChild(infoEl); root.appendChild(gridClip); root.appendChild(countEl);
        grid = new TV.Grid({ clip: gridClip, cols: 7, cw: 256, ch: 444, viewH: 820,
            /* a phone: the wordmark goes once you scroll; the controls go while you scroll down and come back as soon as
               you scroll up (as Movies' do) */
            onScroll: function (sc, d) {
                if (!TV.PORTRAIT) return;
                root.classList.toggle("is-scrolled", sc > 24);
                chipsEl.classList.toggle("is-away", sc > 24 && (d > 2 ? true : d < -2 ? false : chipsEl.classList.contains("is-away")));
            },
            onFocus: function (i) { if (cur && memo[cur.id]) memo[cur.id].at[kind] = i; paintInfo(); },
            make: function (it) { return TV.card.title(it); } });
        segEl = el("div", "catalog__seg");
        chipStrip.appendChild(segEl);
        ctlEls = CTLS.map(function (id, i) {
            var e = el("div", "chip");
            (i < 2 ? segEl : chipStrip).appendChild(e);
            return e;
        });
    }

    /* ---------- the titles shown: the kind's, without the ones watched (Hide Watched), the ones the Filter leaves out,
       of the genre chosen, in the order chosen (all as in Movies and Series, js/vod.js) ---------- */
    function genreOf(p, k) { var m = memo[p.id]; return m && m.genre[k] || null; }
    // a title's TMDB genres: the ones of the list it came from (data.js _ref), else the ones its page found (names)
    function inGenre(x, g) {
        var vs = x.versions || [x];
        for (var i = 0; i < vs.length; i++) { var r = vs[i]._ref; if (r && r.g && r.g.length) return r.g.indexOf(g.id) >= 0; }
        var m = TV.meta.known(x);
        return !!(m && m.genres && m.genres.indexOf(g.name) >= 0);
    }
    function keep(l, k) {
        if (TV.pref(k + "HideWatched")) l = l.filter(function (x) { return !D.watched(x); });
        if (C.filtered(k)) l = l.filter(function (x) { return C.fits(k, x); });
        return l;
    }
    function kept(p, k) { var l = titles(p, k); return l ? keep(l, k) : null; }
    function shown(p, k) {
        var l = kept(p, k), g = genreOf(p, k);
        if (!l) return null;
        if (g) l = l.filter(function (x) { return inGenre(x, g); });
        return C.sorted(k, l, null);
    }

    function open(p, opts) {
        if (!p) return;
        if (!root) build();
        opts = opts || {};
        cur = p; onBack = opts.onBack || null;
        var my = ++token, m = memo[p.id];
        untouched = true;                  // until a key or a touch: the titles take the focus when they come
        if (!m) m = memo[p.id] = { kind: "movies", at: {}, genre: {} };
        kind = m.kind; ctlIndex = CTLS.indexOf(kind); stripX = 0;
        markInto(brandEl, p);
        // its colour's light, soft, from the top left corner, the rest the page's own dark
        var mk = MARKS[p.id] || {}, rgb = mk.glow || accent(p), a = mk.a || 0.3;
        tintEl.style.background = "radial-gradient(1100px 620px at 0 0, rgba(" + rgb + "," + a + ") 0%, rgba(" + rgb + "," + Math.round(a * 40) / 100 + ") 42%, rgba(" + rgb + ",0) 100%)";
        root.setAttribute("aria-label", T("{name} Catalog", { name: p.name }));
        chipsEl.classList.remove("is-away"); root.classList.remove("is-scrolled");
        isOpen = true;
        root.classList.add("is-open");
        TV.pushNav(screen);
        zone = "chips";
        render(false);
        KINDS.forEach(function (k) {
            load(p, k, true).then(function () {
                if (my !== token || !isOpen) return;
                if (k === kind) render(true); else { recount(); paintChips(); }
            });
        });
    }
    // another kind: its titles, on the one you were on last in it
    function show(k) {
        kind = k;
        if (cur && memo[cur.id]) memo[cur.id].kind = k;
        render(false);
    }
    function recount() { KINDS.forEach(function (k) { var l = titles(cur, k); have[k] = l ? l.length : null; counts[k] = l ? keep(l, k).length : null; }); }
    function has(k) { return have[k] !== 0; }                  // not known yet: there until it is
    function bothKinds() { return has("movies") && has("series"); }
    function render(same) {
        if (!isOpen || !cur) return;
        recount();
        // (2.4.2) a kind with no title here (Paramount+'s series): the other one, the switch gone (paintChips)
        var o = kind === "movies" ? "series" : "movies";
        if (!has(kind) && has(o)) { kind = o; if (memo[cur.id]) memo[cur.id].kind = o; same = false; }
        var l = shown(cur, kind), waiting = !l;
        l = l || [];
        if (TV.vodFit(grid, gridClip)) same = false;
        var had = grid.items.length;
        if (same && had) grid.update(l);
        else grid.set(l, (memo[cur.id] && memo[cur.id].at[kind]) || 0);
        if (!(same && had) && l.length) { var rp = cur, rk = kind; C.rate(kind, l, null, function () { return isOpen && cur === rp && kind === rk; }, function () { render(true); }); }        // (3.1, #198)
        // the titles came: the one you were on (the first one) takes the focus, unless you went somewhere meanwhile
        if (untouched && l.length && zone === "chips") zone = "grid";
        if (!l.length) {
            zone = "chips";
            var none = genreOf(cur, kind) || C.filtered(kind) ? T("No title here fits the filter. Filter > Any Quality and Any Language show them all.") :
                kind === "movies" ? T("None of {name}'s movies are in your catalog.", { name: cur.name }) : T("None of {name}'s series are in your catalog.", { name: cur.name });
            gridClip.querySelector(".vod__gridin").innerHTML = "<div class='empty' style='top:200px;width:1728px'><div class='empty__text'>" + esc(waiting ? T("Finding these titles in your catalog…") : none) + "</div></div>";
        }
        countEl.textContent = l.length ? (l.length === 1 ? T("1 title") : T("{n} titles", { n: l.length })) : "";
        grid.setActive(zone === "grid");
        paintChips();
    }
    // the controls' names: how many movies and series, the order, the filter and the genre chosen
    function labels() {
        var g = genreOf(cur, kind);
        return KINDS.map(function (k) {
            return esc(k === "movies" ? T("Movies") : T("Series")) + (counts[k] !== null && counts[k] !== undefined ? "<span class='chip__n'>" + counts[k] + "</span>" : "");
        }).concat([
            TV.icon("sort", 24) + "&nbsp;&nbsp;" + esc(C.sortLabel(kind)),
            TV.icon("quality", 24) + "&nbsp;&nbsp;" + esc(C.filterLabel(kind)),
            TV.icon("list", 24) + "&nbsp;&nbsp;" + esc(g ? g.name : T("Genres")),
            esc(T("Surprise Me"))
        ]);
    }
    function paintChips() {
        if (!cur) return;
        var html = labels(), on = [false, false, C.isSorted(kind), C.filtered(kind), !!genreOf(cur, kind), false], two = bothKinds();
        if (segEl._two !== two) {
            segEl._two = two; segEl.style.display = two ? "" : "none";
            ctlEls.forEach(function (e) { e._w = undefined; });          // the controls after it moved
        }
        if (ctlIndex < firstCtl()) ctlIndex = firstCtl();
        ctlEls.forEach(function (e, i) {
            if (e._html !== html[i]) { e.innerHTML = html[i]; e._html = html[i]; e._w = undefined; }
            if (zone === "chips" && i === ctlIndex) TV.grow(e);
            e.classList.toggle("is-focused", zone === "chips" && i === ctlIndex);
            e.classList.toggle("is-current", CTLS[i] === kind);
            e.classList.toggle("is-on", on[i]);
        });
        var c = ctlEls[ctlIndex];
        if (zone === "chips" && c) {
            TV.lift(c);
            follow(c);
        }
        paintInfo();
    }
    /* the row follows the focused control (as Movies' chips do); a phone's row scrolls under the finger */
    function follow(c) {
        if (c._w === undefined) { c._x = c.offsetLeft + (c.parentNode === segEl ? segEl.offsetLeft : 0); c._w = c.offsetWidth; }
        var room = chipsEl.clientWidth - chipStrip.offsetLeft - 40, x = c._x, w = c._w, to = TV.NATIVE ? chipsEl.scrollLeft : stripX;
        if (x - to + w > room) to = x + w - room;
        if (x - to < 0) to = Math.max(0, x - 40);
        if (TV.NATIVE) { if (to !== chipsEl.scrollLeft) chipsEl.scrollLeft = to; return; }
        stripX = to;
        chipStrip.style.transform = stripX ? TV.tx(-stripX, chipStrip) : "";
    }
    // the wordmark and the controls stay until you move in the posters (as Movies' until you go down into them)
    function paintInfo() { if (showInfo) showInfo(isOpen && !untouched && TV.vodPlot.on() && zone === "grid" && TV.topNav() === screen && !!grid.current()); previewSoon(); }
    /* (2.4.2, #154) js/preview.js: the poster you stay on plays its trailer behind the page, over its own background */
    function previewNow() { return isOpen && zone === "grid" && TV.topNav() === screen && grid.current() || null; }
    function previewSoon() {
        if (!TV.preview || !root) return;
        var it = previewNow();
        TV.preview.want("catalog", it, function () { return previewNow() === it; }, root);
    }
    // the first control there: Sort when the switch is gone
    function firstCtl() { return bothKinds() ? 0 : 2; }
    function toChips() { zone = "chips"; ctlIndex = Math.max(firstCtl(), CTLS.indexOf(kind)); TV.sound.tick(); grid.setActive(false); paintChips(); }
    function toGrid() {
        if (ctlIndex < 2 && CTLS[ctlIndex] !== kind) show(CTLS[ctlIndex]);
        if (!grid.items.length) { TV.sound.edge(); return; }
        zone = "grid"; TV.sound.tick(); grid.setActive(true); paintChips();
    }
    // a choice made (an order, a filter, a genre): the titles again from the first, the focus staying on the control
    function chosen() { if (cur && memo[cur.id]) memo[cur.id].at[kind] = 0; zone = "chips"; render(false); }
    function chooseGenre() {
        var p = cur, k = kind, cg = genreOf(p, k), l = kept(p, k) || [];
        TV.meta.genres(k === "movies" ? "movie" : "tv").then(function (all) {
            if (!isOpen || cur !== p || kind !== k) return;
            // the genres these titles have, each with how many (never an empty one)
            var items = [{ label: T("All"), sub: String(l.length), check: !cg, focus: !cg, run: function () { memo[p.id].genre[k] = null; chosen(); } }];
            (all || []).forEach(function (g) {
                if (typeof g.id !== "number") return;              // the services and the lists of APL TV, not genres
                var n = 0;
                for (var i = 0; i < l.length; i++) if (inGenre(l[i], g)) n++;
                if (!n) return;
                var on = !!cg && cg.id === g.id;
                items.push({ label: g.name, sub: String(n), check: on, focus: on, run: function () { memo[p.id].genre[k] = { id: g.id, name: g.name }; chosen(); } });
            });
            TV.menu(T("Genres"), items);
        });
    }
    function run(i) {
        var id = CTLS[i];
        if (i < 2) { if (id !== kind) show(id); toGrid(); return; }
        if (id === "sort") C.sortMenu(kind, chosen);
        else if (id === "filter") C.filterMenu(kind, chosen);
        else if (id === "genres") chooseGenre();
        else if (id === "surprise") C.surprise(grid.items.length ? grid.items : shown(cur, kind) || []);
    }
    function close() {
        if (!isOpen) return;
        isOpen = false; token++;
        root.classList.remove("is-open");
        TV.popNav(screen);
        showInfo(false);
        if (TV.preview) TV.preview.leave("catalog");
        grid.set([], 0);                   // its covers let go
        var cb = onBack; onBack = null;
        if (cb) cb();
    }
    /* Back as in Movies: deep in the grid to its first row, from there to the controls, then out. A phone or a
       tablet (a swipe from the left edge) and the Back button: out at once, the page follows the finger */
    function back() {
        if (zone === "grid" && !TV.NATIVE) {
            if (grid.index >= grid.cols) { grid.focus(0); TV.sound.tick(); return; }
            toChips(); return;
        }
        close();
    }

    var screen = {
        backPress: function () { close(); },
        pointAt: function (target) {
            if (!grid || !target) return false;
            for (var i = 0; i < ctlEls.length; i++) if (ctlEls[i].contains(target)) {
                untouched = false;
                if (zone !== "chips" || ctlIndex !== i) { zone = "chips"; ctlIndex = i; grid.setActive(false); paintChips(); }
                return true;
            }
            if (!gridClip.contains(target)) return false;
            var at = -1;
            for (var k in grid.cards) if (grid.cards[k] && grid.cards[k].contains(target)) { at = +k; break; }
            if (at < 0) return false;
            untouched = false;
            if (zone !== "grid") { zone = "grid"; grid.setActive(true); paintChips(); }
            if (at !== grid.index) grid.focus(at);
            return true;
        },
        key: function (code) {
            var K = TV.KEY;
            untouched = false;
            if (TV.isBack(code)) { back(); return; }
            if (zone === "chips") {
                if (code === K.LEFT || code === K.RIGHT) {
                    var n = ctlIndex + (code === K.LEFT ? -1 : 1);
                    if (n < firstCtl() || n >= CTLS.length) { TV.sound.edge(); return; }
                    // moving along opens nothing: the kind you are on stays until OK or Down (as in Movies)
                    ctlIndex = n; TV.sound.tick(); paintChips();
                    return;
                }
                if (code === K.DOWN) { toGrid(); return; }
                if (code === K.UP) TV.sound.edge();
                return;
            }
            var dir = { 37: "left", 38: "up", 39: "right", 40: "down" }[code];
            if (!dir) return;
            if (!grid.move(dir)) { if (dir === "up") toChips(); else TV.sound.edge(); }
        },
        ok: function () {
            untouched = false;
            if (zone === "chips") { run(ctlIndex); return; }
            var it = grid.current();
            // the title's page over the catalog: closed, the catalog is there again as it was
            if (it) TV.detail.open(it);
        },
        canHold: function () { return zone === "grid" && !!grid.current(); },
        longOk: function () {
            var it = grid.current();
            if (it) TV.titleMenu(it, function () { render(true); grid.refreshCard(grid.index); grid.draw(); });
        }
    };

    // the catalog changed (a playlist refreshed, a title hidden), a list came: drawn again, the focus where it was
    var again = null;
    D.onChange(function (w) {
        if (!isOpen) return;
        if (w === "resume") { if (grid.cardAt(grid.index)) grid.refreshCard(grid.index); grid.draw(); return; }
        if (w !== "catalog" && w !== "hidden" && w !== "genre") return;
        TV.uncalm(again);
        again = TV.calm(function () {
            if (!isOpen || !cur) return;
            var p = cur, my = token;
            // a new catalog: TMDB's lists are found in it again, the covers you see staying until then
            if (!titles(p, kind)) { load(p, kind, true).then(function () { if (my === token) render(true); }); return; }
            render(true);
        }, 900);
    });
    if (TV.turned) TV.turned(function () { if (isOpen) render(false); });       // a phone turned: 3 or 7 a row

    TV.catalog = { open: open, close: close, isOpen: function () { return isOpen; }, titles: titles, load: load, rowName: rowName, markInto: markInto };
})(window);
