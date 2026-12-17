/* ============================================================
   search.js: search across channels, movies and series, tvOS style.
   OK on the field opens the TV's own keyboard (Samsung's, LG's, Gboard),
   results as you type: channels first, then movies, then series. Accents
   and case do not matter ("cine" finds "Ciné+"). With a Stremio account,
   the Movies and Series rows also get the titles TMDB finds in your
   language that your addons play (checked as they come).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    // Tizen 5 keeps the remote-operated keyboard as well as Samsung's native input.
    var remoteKeyboard = TV.TIZEN && !(TV.TIZEN_MAJOR >= 6), entry = remoteKeyboard ? "kb" : "field";
    var root, field, results, resIn, kbEl, kbNav, strips = [], zone = entry, query = "", visible = false, first = "";

    var ROWS = { qwerty: ["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm-"], azerty: ["1234567890", "azertyuiop", "qsdfghjklm", "wxcvbn'-"],
                 abc: ["1234567890", "abcdefghij", "klmnopqrst", "uvwxyz'-"],
                 /* Arabic, in the alphabet's order read from the right (alif next to Delete): the 28 letters; their
                    other forms (hamza and madda alef, taa marbuta, alef maqsura) are found by the plain ones (S.fold) */
                 arabic: ["1234567890", "\u0631\u0630\u062F\u062E\u062D\u062C\u062B\u062A\u0628\u0627", "\u0641\u063A\u0639\u0638\u0637\u0636\u0635\u0634\u0633\u0632", "\u064A\u0648\u0647\u0646\u0645\u0644\u0643\u0642"] };
    // the layout key's turn: your computer's layout, then ABC, then Arabic
    function computer() { return TV.lang === "fr" ? "azerty" : "qwerty"; }
    function nextLayout(l) { return l === "abc" ? "arabic" : l === "arabic" ? computer() : "abc"; }
    function layoutName(l) { return l === "abc" ? "ABC" : l === "arabic" ? "\u0639\u0631\u0628\u064A" : l.toUpperCase(); }
    function layout() { var l = TV.pref("kbLayout"); return ROWS[l] ? l : computer(); }

    function build() {
        root = TV.$("v-search");
        root.innerHTML = "";
        field = el("div", "search__field");
        results = el("div", "search__results");
        resIn = el("div", "search__in");
        results.appendChild(resIn);
        root.appendChild(field);
        if (remoteKeyboard) {
            root.classList.add("has-remote-keyboard");
            kbEl = el("div", "kb");
            root.appendChild(kbEl);
            kbNav = new TV.Nav({ cross: 20, onSelect: function (i, tile) { type(tile._k); } });
            drawKeys();
            kbNav.blur();
        }
        root.appendChild(results);
        drawField();
    }
    /* The keys, in four rows (figures, then the letters as on a computer's keyboard, or in alphabetical order);
       on the right Delete, Clear, Space and the TV's own keyboard; bottom left, the other layout */
    function drawKeys(keepOn) {
        var lay = layout(), tiles = [], focusAt = 0, sw = null, cur = kbNav.current(), was = cur && cur._k;
        var acts = [["del", "⌫ " + esc(T("Delete"))], ["clear", esc(T("Clear"))], ["space", esc(T("Space"))], ["tvkb", TV.icon("keyboard", 30) + "<span>" + esc(T("TV Keyboard")) + "</span>"]];
        kbEl.innerHTML = "";
        kbEl.className = "kb kb--" + lay;
        function key(k, label, cls, parent) { var t = el("div", "kb__key" + (cls ? " " + cls : ""), label); t._k = k; parent.appendChild(t); tiles.push(t); return t; }
        ROWS[lay].forEach(function (r, i) {
            var row = el("div", "kb__row");
            kbEl.appendChild(row);
            if (i === 3) sw = key("layout", esc(layoutName(nextLayout(lay))), "kb__key--alt", row);
            r.split("").forEach(function (k) { key(k, k.toUpperCase(), lay === "arabic" && i > 0 ? "kb__key--ar" : "", row); });
            key(acts[i][0], acts[i][1], "kb__key--act" + (acts[i][0] === "tvkb" ? " kb__key--tv" : ""), row);
        });
        if (keepOn === "layout") focusAt = tiles.indexOf(sw);
        else if (was) tiles.forEach(function (t, i) { if (t._k === was) focusAt = i; });
        kbNav.setTiles(tiles, focusAt);
    }
    /* The TV's own keyboard (Gboard, Samsung's, LG's): what you type there searches as you type */
    function tvKeyboard() {
        var before = query;
        TV.editText({ value: query,
            onInput: function (v) { query = String(v || "").slice(0, 60); drawField(); runSoon(); },
            // done: straight into the results
            /* Done: straight into the results. Already searched while typing: not again (#48: on a 2021 Samsung, the
               keyboard's area stayed black a moment after OK while the same results were made a second time); else
               once the keyboard has gone */
            onDone: function (v) {
                query = String(v || "").slice(0, 60); drawField();
                var into = function () { if (strips.length) zone = 0; paint(); };
                runSoon.cancel();
                if (ranFor === query) { into(); return; }
                setTimeout(function () { run(); into(); }, 60);
            },
            onCancel: function () { runSoon.cancel(); query = before; drawField(); run(); paint(); } });
    }
    var spinner, empty, pending = 0, portalScheduled = false;
    function updateStatus() {
        var current = visible && query === ranFor;
        var row = strips[zone];
        var edge = row && TV.shell.focusOn() === "view" &&
            (zone === strips.length - 1 || row.index === row.items.length - 1);
        spinner.style.display = current && pending && (!strips.length || edge) ? "block" : "none";
        if (empty) empty.style.display = current && !pending && !portalScheduled ? "" : "none";
    }
    // Only count requests once dispatched. Late replies belong to the previous query.
    function track(my, request) {
        pending++;
        updateStatus();
        function finish() {
            if (my !== asked) return;
            pending--;
            updateStatus();
        }
        return request.then(function (value) { finish(); return value; }, function (err) { finish(); throw err; });
    }
    function drawField() {
        field.innerHTML = TV.icon("search", 36) + "<span>" + (query ? "<bdi>" + esc(query) + "</bdi>" : "<span class='search__ph'>" + esc(T("Channels, movies, series")) + "</span>") + "<i class='caret'></i></span>";
        if (!spinner) spinner = el("div", "search__spinner", TV.spinner(40));
        field.appendChild(spinner);
        updateStatus();
    }
    /* A real keyboard (PC, Bluetooth) types into the field too */
    function type(k) {
        if (k === "tvkb") { tvKeyboard(); return; }
        if (k === "layout") {
            TV.setPref("kbLayout", nextLayout(layout()));
            drawKeys("layout"); paint();
            return;
        }
        if (zone !== entry) { zone = entry; paint(); }
        if (k === "del") query = query.slice(0, -1);
        else if (k === "clear") query = "";
        else if (k === "space") { if (query && query.slice(-1) !== " ") query += " "; }
        else query = (query + k).slice(0, 60);
        drawField();
        runSoon();
    }
    var runSoon = TV.debounce(run, 280), asked = 0, ranFor = null;
    function run() {
        pending = 0;
        empty = null;
        portalScheduled = false;
        if (typeof zone === "number" && ranFor !== query) { zone = entry; paint(); }
        ranFor = query;
        updateStatus();
        resIn.innerHTML = ""; strips = [];
        var my = ++asked;
        if (query.trim().length < 2) {
            if (!query) resIn.innerHTML = "<div class='empty' style='top:110px'><div class='empty__text'>" + esc(T("Type at least two letters.")) + "</div></div>";
            return;
        }
        var r = D.search(query, 40);
        function add(title, items, kind, what) {
            if (!items.length) return null;
            var s = new TV.Strip({ title: title, items: items.slice(), kind: kind, height: kind === "channel" ? 290 : 440,
                make: function (it) { return kind === "channel" ? TV.card.channel(it) : TV.card.poster(it); } });
            s.kindOf = kind; s.what = what;
            strips.push(s); resIn.appendChild(s.root);
            return s;
        }
        // Asked by voice for movies (or series, or channels): that row comes first
        var rows = [[T("Channels"), r.live, "channel", "live"], [T("Movies"), r.movies, "poster", "movies"], [T("Series"), r.series, "poster", "series"]];
        if (first) rows = rows.filter(function (x) { return x[3] === first; }).concat(rows.filter(function (x) { return x[3] !== first; }));
        rows.forEach(function (x) { add(x[0], x[1], x[2], x[3]); });
        if (!strips.length) resIn.innerHTML = "<div class='empty' style='top:110px'><div class='empty__text'>" + esc(T("No results for “{q}”", { q: query })) + "</div></div>";
        empty = resIn.querySelector(".empty");
        portalScheduled = query.trim().length >= 3 && D.sources().some(function (src) {
            return !src.off && src.type === "stalker";
        });
        updateStatus();
        TV.epg.ensure(r.live.slice(0, 12));
        remote(my);
        if (portalScheduled) portalSoon(my, query);
    }
    /* With a Stremio account: the titles TMDB finds in your language that your playlists miss and your addons play
       join the Movies and Series rows (one row each, not a row of their own), as the addons are asked */
    var lastRemote = null;
    function remote(my) {
        lastRemote = null;
        if (!TV.stremio || !TV.stremio.account() || !TV.meta.enabled()) return;
        var q = query;
        track(my, TV.meta.searchTitles(q).then(function (list) {
            if (my !== asked || query !== q) return;
            lastRemote = { my: my, list: list };
            // these first in the addons' queue: they are on the screen
            var soon = TV.debounce(mergeRemote, 250);
            list.forEach(function (x) { TV.stremio.wantHas(x.kind === "series" ? "series" : "movie", x.id, function (v) { if (v) soon(); }, true); });
            mergeRemote();
        })).catch(function () { TV.log("Title search unavailable"); });
    }
    function mergeRemote() {
        var lr = lastRemote;
        if (!lr || lr.my !== asked) return;
        ["movies", "series"].forEach(function (kind) {
            var list = lr.list.filter(function (x) { return x.kind === kind; });
            if (!list.length) return;
            D.findTitles(kind, list).then(function (found) {
                if (lr.my !== asked || !found.length) return;
                appendMatches(kind, found);
            });
        });
    }
    function appendMatches(kind, found) {
        var s = strips.filter(function (x) { return x.what === kind; })[0], have = {}, cards = {};
        (s ? s.items : []).forEach(function (x) { have[x.id] = 1; (x.versions || []).forEach(function (v) { have[v.id] = 1; }); cards["k" + D.versionKey(x)] = x; });
        // another copy of a title already there (the same name and year) is a version of its card, not a second card
        var fresh = found.filter(function (x) {
            if (have[x.id]) return false;
            have[x.id] = 1;
            var card = cards["k" + D.versionKey(x)];
            if (card) { card.versions = (card.versions || [card]).concat(x); return false; }
            cards["k" + D.versionKey(x)] = x;
            return true;
        });
        if (!fresh.length) return;
        if (s) { fresh.forEach(function (x) { s.items.push(x); }); s.grow(9); s.lazy(); updateStatus(); return; }      // drawn now, not at the next move
        // the row is new: in its place (channels, movies, series)
        var cur = typeof zone === "number" ? strips[zone] : null;
        if (!strips.length) { empty = null; resIn.innerHTML = ""; }
        var ns = new TV.Strip({ title: kind === "series" ? T("Series") : T("Movies"), items: fresh, kind: "poster", height: 440, make: function (it) { return TV.card.poster(it); } });
        ns.kindOf = "poster"; ns.what = kind;
        var order = { live: 0, movies: 1, series: 2 };
        strips.push(ns);
        strips.sort(function (x, y) { return order[x.what] - order[y.what]; });
        var at = strips.indexOf(ns);
        if (at + 1 < strips.length) resIn.insertBefore(ns.root, strips[at + 1].root); else resIn.appendChild(ns.root);
        if (cur) zone = strips.indexOf(cur);
        paint();
    }
    // After typing stops, per section: every page of the matches, a few at a time. Superseded searches stop.
    var PORTAL_PAGES = 20, PORTAL_AT_ONCE = 4;
    var portalQueue = Promise.resolve();
    var portalSoon = TV.debounce(function (my, q) {
        function current() { return visible && asked === my && query === q; }
        var term = TV.smart.fold(q);
        if (!current()) return;
        if (term.length < 3) { portalScheduled = false; updateStatus(); return; }
        D.sources().forEach(function (src) {
            if (src.off || src.type !== "stalker") return;
            ["movies", "series"].forEach(function (kind) {
                var catalog = D.catalogOf(src.id);
                if (!catalog || !catalog[kind].cats.some(function (c) { return !c.fromVod && !c.searchOnly && !c.off; })) return;
                function gone() { return !current() || D.catalogOf(src.id) !== catalog || D.sources().some(function (s) { return s.id === src.id && s.off; }); }
                /* The portal gives a few results at a time, newest added first: an older title can be far down the list.
                   All of them are read, never past PORTAL_PAGES. */
                var words = term.split(" ");
                function fetch(number) { return track(my, TV.stalker.browse(src, kind, null, number, q.trim())); }
                function take(page, number) {
                    if (gone() || !page) return;
                    var keep = { cats: page.series.cats || [], movies: [], series: [] };
                    ["movies", "series"].forEach(function (section) {
                        var hits = page[section].items.filter(function (it) {
                            var name = TV.smart.fold(it.name);
                            return words.every(function (w) { return name.indexOf(w) >= 0; }) && !D.isHidden(it);
                        });
                        if (TV.pref("t5debug")) TV.log("portal search: source=" + src.id + " section=" + section + " page=" + number + " returned=" + page[section].items.length + " visible=" + hits.length);
                        if (D.tidyFound) D.tidyFound(src.id, hits);
                        if (hits.length) appendMatches(section, hits);
                        keep[section] = hits;
                    });
                    if (D.keepFound) D.keepFound(src.id, keep);
                }
                // The first page says how many there are; the others are asked PORTAL_AT_ONCE, and shown in their order
                function rest(number, last) {
                    if (gone() || number > last) return;
                    var group = [], more = false;
                    for (var n = number; n <= last && group.length < PORTAL_AT_ONCE; n++) group.push({ n: n, page: fetch(n).catch(function () { return null; }) });
                    return group.reduce(function (before, g) {
                        return before.then(function () { return g.page; }).then(function (page) { take(page, g.n); more = !!(page && page.more); });
                    }, Promise.resolve()).then(function () { if (more) return rest(number + group.length, last); });
                }
                function read() {
                    if (gone()) return;
                    return fetch(1).then(function (page) {
                        take(page, 1);
                        if (page && page.more) return rest(2, Math.min(page.pages || PORTAL_PAGES, PORTAL_PAGES));
                    });
                }
                portalQueue = portalQueue.then(function () { return read(); }).catch(function () { TV.log("Stalker search unavailable for " + kind); });
            });
        });
        portalQueue.then(function () {
            if (my === asked) { portalScheduled = false; updateStatus(); }
        });
    }, 1100);
    // your addons were found to play more titles: they join the rows of the search on the screen
    D.onChange(function (w) { if (w === "virtual" && visible && lastRemote) mergeRemote(); });
    /* The results fill the whole screen under the field: the list inside moves, never the frame, so nothing
       is cut at the bottom. In the results the keyboard steps aside, the field goes up, the tab bar hides. */
    function paint() {
        updateStatus();
        var active = TV.shell.focusOn() === "view";
        var si = typeof zone === "number" ? zone : -1;
        strips.forEach(function (s, i) { s.setActive(active && i === si); s.root.classList.toggle("is-above", si >= 0 && i < si); });
        if (kbNav) { if (zone === "kb" && active) kbNav.refocus(); else kbNav.blur(); }
        field.classList.toggle("is-focused", zone === "field" && active);
        root.classList.toggle("is-results", si >= 0);
        document.body.classList.toggle("in-results", si >= 0 && visible);
        var y = 0;
        if (si >= 0) y = 170 - (remoteKeyboard ? 610 : 290) - (strips[si].root.offsetTop - strips[0].root.offsetTop);
        resIn.style.transform = "translateY(" + y + "px)";
    }

    var view = {
        show: function () { if (!root) build(); else if (kbEl && kbEl.className !== "kb kb--" + layout()) drawKeys(); visible = true; TV.bg("", "dark"); paint(); if (D.prefold) D.prefold(); },
        hide: function () { visible = false; runSoon.cancel(); portalSoon.cancel(); asked++; pending = 0; portalScheduled = false; updateStatus(); TV.$("bg").classList.remove("is-dark"); document.body.classList.remove("in-results"); },
        enter: function () { zone = entry; paint(); },
        blur: function () { paint(); },
        key: function (code) {
            var K = TV.KEY;
            if (code >= 65 && code <= 90) { type(String.fromCharCode(code + 32)); return true; }          // a real keyboard (PC, Bluetooth)
            if (code >= 48 && code <= 57) { type(String.fromCharCode(code)); return true; }
            if (code === 32) { type("space"); return true; }
            if (code === 8) { type("del"); return true; }
            if (zone === "kb") {
                if (code === K.UP && kbNav.neighbour("up") === -1) return false;
                if (code !== K.DOWN || kbNav.neighbour("down") !== -1) { kbNav.key(code); return true; }
                if (strips.length) { zone = 0; TV.sound.tick(); paint(); } else TV.sound.edge();
                return true;
            }
            if (zone === "field") {
                if (code === K.UP) return false;
                if (code === K.DOWN) { if (strips.length) { zone = 0; TV.sound.tick(); paint(); } else TV.sound.edge(); return true; }
                return code === K.LEFT || code === K.RIGHT;
            }
            var s = strips[zone];
            if (code === K.LEFT || code === K.RIGHT) { if (!s.move(code === K.LEFT ? -1 : 1)) TV.sound.edge(); updateStatus(); return true; }
            if (code === K.UP) { if (zone === 0) zone = entry; else zone--; TV.sound.tick(); paint(); return true; }
            if (code === K.DOWN) { if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(); } else TV.sound.edge(); return true; }
            if (TV.isBack(code)) { zone = entry; paint(); return true; }
            return false;
        },
        ok: function () {
            if (zone === "kb") { kbNav.ok(); return; }
            if (zone === "field") { tvKeyboard(); return; }
            var s = strips[zone], it = s.current();
            if (!it) return;
            if (s.kindOf === "channel") TV.live.play(it, s.items); else TV.detail.open(it);
        },
        backHandled: function () { if (zone !== entry) { zone = entry; paint(); return true; } return false; },
        canHold: function () { return typeof zone === "number" && strips[zone] && !!strips[zone].current(); },
        longOk: function () {
            var s = strips[zone], it = s && s.current();
            if (!it) return;
            if (s.kindOf === "channel") {
                var fav = D.isFav(it.id);
                TV.menu(it.name, [{ label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () { D.toggleFav(it.id); } },
                    TV.channelHideItem(it, function () { run(); paint(); })]);
            } else TV.titleMenu(it, function () { run(); paint(); });
        }
    };

    /* A search asked by voice ("search Dragon Ball movies"): the words typed in, the results shown at once
       with the asked kind first, the focus on the first result, ready to choose */
    function ask(q, kind) {
        if (!root) build();
        query = String(q || "").toLowerCase().slice(0, 60);
        first = kind || "";
        drawField();
        run();
        first = "";
        zone = strips.length ? 0 : entry;
        paint();
    }

    TV.views = TV.views || {};
    TV.views.search = view;
    TV.search = { ask: ask };
})(window);
