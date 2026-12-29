/* ============================================================
   search.js: search across channels, movies and series, tvOS style.
   A one-row keyboard (a to z, left and right). The TV's own keyboard (Samsung's, LG's, Gboard) stays closed; it opens only when OK is held on the field,
   results as you type: channels first, then movies, then series. Accents
   and case do not matter ("cine" finds "Ciné+"). With a Stremio account,
   the Movies and Series rows also get the titles TMDB finds in your
   language that your addons play (checked as they come).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var root, field, realField = null, results, resIn, strips = [], zone = "field", query = "", visible = false, first = "", compact = false;
    var scope = "";                 // "": the main search; "live", "movies", "series": the quick search of that tab (only its row)
    /* The one-row keyboard (a to z, left and right only). Up on a letter: the Space and Delete capsule at the end of the field. */
    var kb, acts, spEl, delEl, kbKeys = [], kbIdx = 0, kbDel = false, kbAct = "del", kbLayer = 0, sysKb = false;     // kbDel: on the capsule at the end of the field (Space, Delete); kbAct: which of the two
    var micEl = null, micKind = "", hearing = null, micUp = null;     // (2.4.2, #150) the microphone (js/mic.js); hearing: the words so far while it listens
    var LAYERS = [
        "abcdefghijklmnopqrstuvwxyz".split(""),
        "0123456789äöüßéèêàçñ".split("")
    ];
    function home() { return realField ? "field" : "kb"; }
    var DEL_SVG = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>';
    // the spacebar glyph (an open box, U+2423), an icon like Delete's instead of a label: "Leerzeichen" alone needed the capsule twice as wide
    // (2.5, PR #146) drawn in one line and as tall as Delete's: its bottom had a gap ("m6 0"), two small corners on the TV
    var SPACE_SVG = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v5h16v-5"/></svg>';

    function build() {
        root = TV.$("v-search");
        root.innerHTML = "";
        field = el("div", "search__field");
        /* (2.1) a phone: a real field, typed with the phone's keyboard where it is; the results come as you type, and a
           tap on one ends the typing (js/ui.js TV.textField) */
        if (TV.REAL_TYPE) {
            realField = TV.textField({ kind: "search", icon: "search", placeholder: T("Channels, movies, series"), max: 60, cls: "tf--search",
                onFocus: function () { if (D.prefold) D.prefold(); zone = "field"; paint(); },
                onInput: function (v) { query = String(v || "").slice(0, 60); runSoon(); },
                onDone: function (v) { query = String(v || "").slice(0, 60); addRecent(query); runSoon.cancel(); if (ranFor !== query) run(); paint(); } });
            field.classList.add("search__field--real");
            field.appendChild(realField.el);
        }
        results = el("div", "search__results" + (TV.NATIVE ? " nat-y" : ""));   // (2.1) a phone: the results scroll themselves
        resIn = el("div", "search__in");
        results.appendChild(resIn);
        /* (2.1.3) a phone, as an iPhone's Search: scrolled down, the big title goes away and the field goes up under the
           clock on a frosted band, the results using the whole screen under it (12/12: they were cut by a dark band of a
           quarter of the screen, and ran under "Search" before it) */
        if (TV.NATIVE) results.addEventListener("scroll", function () {
            var y = results.scrollTop, on = compact ? y > 10 : y > 36;
            if (on === compact) return;
            compact = on;
            root.classList.toggle("is-compact", on);
            document.body.classList.toggle("search-compact", on && visible);
        }, { passive: true });
        root.appendChild(field);
        if (!realField) {                                                            // a phone types in its own field, no keyboard of ours
            kb = el("div", "search__kb"); root.appendChild(kb);
            // Space and Delete: a glass capsule that floats at the right end of the field, there as soon as the search opens (no room of its own)
            acts = el("div", "kb1__acts"); spEl = el("div", "kb1__act kb1__act--space", SPACE_SVG); delEl = el("div", "kb1__act kb1__act--del"); delEl.innerHTML = DEL_SVG;
            acts.appendChild(spEl); acts.appendChild(delEl); root.appendChild(acts);
        }
        root.appendChild(results);
        addMic();
        zone = home();
        drawField(); if (kb) drawKb();
    }
    /* (2.4.2, #150) The microphone next to the field (js/mic.js), only where the screen has a voice input. Held (OK held,
       or the mouse or a finger on it), it listens; let go, the words are in the field and searched. A short press listens
       until you stop speaking. Samsung and LG: their keyboard opens, its microphone the remote's button. */
    function addMic() {
        micKind = TV.mic ? TV.mic.kind() : "";
        if (!micKind) return;
        micEl = el("div", "search__mic", TV.icon("mic", realField ? 34 : 40));
        micEl.setAttribute("data-own-touch", "");             // its own press and release (js/touch.js leaves it alone)
        if (realField) field.appendChild(micEl); else root.appendChild(micEl);
        root.classList.add("has-mic");
        var downAt = 0;
        micEl.addEventListener("pointerdown", function (e) {
            if (e.button) return;
            e.preventDefault();
            if (TV.typingField && TV.typingField()) TV.endTyping();
            zone = "mic"; kbDel = false; paint();
            downAt = Date.now();
            if (micKind === "web") micListen(true);
        });
        function up() {
            if (!downAt) return;
            var short = Date.now() - downAt < 400;
            downAt = 0;
            if (micKind === "web") { if (TV.mic.busy()) TV.mic.release(short); }
            else micPress();
        }
        micEl.addEventListener("pointerup", up);
        micEl.addEventListener("pointercancel", up);
        micEl.addEventListener("pointerleave", function () { if (downAt && micKind === "web") up(); });
    }
    function dropMic() {
        if (!micEl) return;
        if (micEl.parentNode) micEl.parentNode.removeChild(micEl);
        micEl = null; micKind = "";
        root.classList.remove("has-mic");
        if (zone === "mic") zone = home();
        paint();
    }
    // OK on it (or a click): the TV's keyboard with its microphone, Android's listening, or a browser's until the first pause
    function micPress() {
        if (micKind === "keyboard") {
            TV.toast(T("Hold the microphone button of your remote, say what you are looking for, then let go."), true);
            zone = "field"; tvKeyboard();
            return;
        }
        if (micKind === "web" && TV.mic.busy()) { TV.mic.release(true); return; }
        micListen(false);
    }
    function micListen(hold) {
        hearing = "";
        var ok = TV.mic.listen({ hold: hold,
            onWords: function (w) { if (hearing === null) return; hearing = w; showHeard(); },
            onEnd: function (text, why) { heard(text, why); } });
        if (!ok) { hearing = null; TV.toast(T("Voice search is not available here.")); dropMic(); return; }
        if (micEl) micEl.classList.add("is-on");
        showHeard();
    }
    // OK held on it with the remote (a browser's): it listens until OK is let go
    function micHeld() {
        if (micKind !== "web") { micPress(); return; }
        if (!TV.mic.busy()) micListen(true);
        if (micUp) global.removeEventListener("keyup", micUp, true);
        var t = null;
        micUp = function (e) {
            if (e.keyCode !== TV.KEY.ENTER) return;
            clearTimeout(t);
            // a remote that sends "released, pressed" while it is held: only a release that stays one counts
            t = setTimeout(function () { global.removeEventListener("keyup", micUp, true); micUp = null; TV.mic.release(false); }, 150);
        };
        global.addEventListener("keydown", function again(e) { if (e.keyCode === TV.KEY.ENTER) clearTimeout(t); if (!micUp) global.removeEventListener("keydown", again, true); }, true);
        global.addEventListener("keyup", micUp, true);
    }
    function showHeard() {
        if (realField) { realField.input.placeholder = hearing !== null ? T("Listening…") : T("Channels, movies, series"); if (hearing !== null) realField.set(hearing); return; }
        drawField();
    }
    // what was said: in the field and searched, the focus on the first result (as a search asked by voice, ask below)
    function heard(text, why) {
        hearing = null;
        if (micEl) micEl.classList.remove("is-on");
        if (micUp) { global.removeEventListener("keyup", micUp, true); micUp = null; }
        if (!text) {
            showHeard(); if (realField) realField.set(query);
            if (why === "not-allowed") TV.toast(T("The microphone is not allowed for APL TV here."), true);
            else if (TV.mic.kind() !== micKind) { TV.toast(T("Voice search is not available here.")); dropMic(); }
            else if (why !== "cancel" && why !== "again" && why !== "aborted") TV.toast(T("Nothing heard. Try again."));
            return;
        }
        query = text.slice(0, 60);
        showHeard(); drawField();
        addRecent(query);
        runSoon.cancel();
        run();
        zone = strips.length ? 0 : home();
        paint();
    }
    function drawKb() {
        kb.innerHTML = "";
        var row = el("div", "kb1__row");
        // 123 at the left, then the letters
        var keys = [{ t: kbLayer ? "abc" : "123", k: "layer", c: "kb1__key--alt" }];
        LAYERS[kbLayer].forEach(function (ch) { keys.push({ t: ch, k: ch, c: "" }); });
        kbKeys = keys.map(function (x) {
            var d = el("div", "kb1__key " + x.c, x.t); d.__k = x.k; row.appendChild(d); return d;
        });
        if (kbIdx >= kbKeys.length) kbIdx = kbKeys.length - 1;
        if (!kbIdx) kbIdx = 1;                                  // the first letter, not 123
        kb.appendChild(row);
        paintKb();
    }
    function paintKb() {
        if (!kb || !kbKeys.length) return;
        var on = zone === "kb" && !sysKb && TV.shell.focusOn() === "view";
        kbKeys.forEach(function (d, i) { d.classList.toggle("is-on", on && i === kbIdx && !kbDel); });
        spEl.classList.toggle("is-on", on && kbDel && kbAct === "space");
        delEl.classList.toggle("is-on", on && kbDel && kbAct === "del");
        acts.classList.toggle("is-shown", visible);
    }
    function kbPress() {
        var k = kbKeys[kbIdx] && kbKeys[kbIdx].__k;
        if (kbDel) { type(kbAct); suggest(); return; }
        if (k === "layer") { kbLayer = kbLayer ? 0 : 1; kbIdx = 0; drawKb(); return; }
        type(k); suggest();
    }
    /* Search Suggestions (Settings): the cursor goes to the letter most titles continue with. Counted at once from the
       titles found (D.nextChars, the index makes it quick), not after the pause of the search, so it never moves under
       a finger that has already moved on. A letter that is not on the keyboard (another alphabet) leaves it where it is. */
    function suggest() {
        if (!TV.pref("searchSuggest") || !query.trim()) return;
        var cnt = D.nextChars(query, 80), best = "", n = 0, c;
        for (c in cnt) if (cnt[c] > n) { n = cnt[c]; best = c; }
        for (var i = 0; best && i < kbKeys.length; i++) if (kbKeys[i].__k === best) { kbIdx = i; paintKb(); return; }
    }
    function kbGo(i) {
        i = Math.max(0, Math.min(kbKeys.length - 1, i));
        if (i === kbIdx) return false;
        kbIdx = i; paintKb(); TV.sound.tick(); return true;
    }
    /* The TV's own keyboard (Gboard, Samsung's, LG's): what you type there searches as you type */
    function tvKeyboard() {
        if (sysKb) return;
        var before = query;
        if (D.prefold) D.prefold();                         // typing at once: the forms are made now (once)
        /* One keyboard at a time: while the TV's own is open, the keys of the page are off (nothing is typed twice) */
        sysKb = true; root.classList.add("is-sys"); paintKb();
        var close = function () { sysKb = false; root.classList.remove("is-sys"); zone = home(); kbDel = false; paintKb(); };
        TV.editText({ value: query,
            onInput: function (v) { query = String(v || "").slice(0, 60); drawField(); runSoon(); },
            // done: straight into the results
            /* Done: straight into the results. Already searched while typing: not again (#48: on a 2021 Samsung, the
               keyboard's area stayed black a moment after OK while the same results were made a second time); else
               once the keyboard has gone */
            onDone: function (v) {
                close();
                query = String(v || "").slice(0, 60); drawField(); addRecent(query);
                var into = function () { if (strips.length) zone = 0; paint(); };
                runSoon.cancel();
                if (ranFor === query) { into(); return; }
                setTimeout(function () { run(); into(); }, 60);
            },
            onCancel: function () { close(); query = before; drawField(); run(); paint(); } });
    }
    function drawField() {
        if (realField) { if (hearing === null && realField.value() !== query) realField.set(query); return; }
        // (2.4.2, #150) listening: the words as they are said
        var q = hearing !== null ? hearing : query, ph = hearing !== null ? T("Listening…") : scope ? "" : T("Channels, movies, series");
        field.innerHTML = TV.icon("search", 36) + (scope ? "<em class='search__scope'>" + esc(scope === "live" ? T("Channels") : scope === "movies" ? T("Movies") : T("Series")) + "</em>" : "") + "<span>" + (q ? "<bdi>" + esc(q) + "</bdi>" : "<span class='search__ph'>" + esc(ph) + "</span>") + "<i class='caret'></i></span>";
    }
    /* A real keyboard (PC, Bluetooth) types into the field too */
    function type(k) {
        if (k === "del") query = query.slice(0, -1);
        else if (k === "clear") query = "";
        else if (k === "space") { if (query && query.slice(-1) !== " ") query += " "; }
        else query += k;
        drawField();
        runSoon();
    }
    var runSoon = TV.debounce(run, 280), asked = 0, ranFor = null, foldSoon = null, sugSoon = null;
    /* Your last searches, kept on the screen (2.0): shown with what is trending in your catalog before you type */
    var recents = TV.load("recentSearches", []) || [];
    function addRecent(q) {
        q = String(q || "").trim();
        if (q.length < 2) return;
        recents = [q].concat(recents.filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); })).slice(0, 12);
        TV.save("recentSearches", recents);
    }
    /* (2.4, #84) one search forgotten (OK held on it), or all of them (its menu, or Settings > Privacy) */
    function forgetRecent(q) {
        recents = q === null ? [] : recents.filter(function (x) { return x !== q; });
        TV.save("recentSearches", recents);
    }
    /* (2.4, #84) a search of before: a magnifier and its words, not a channel's card with a LIVE badge */
    function recentCard(it) {
        var c = el("div", "card card--channel card--recent"), art = el("div", "card__art");
        art.appendChild(el("div", "card__logo card__logo--txt" + (String(it.name).length > 16 ? " is-long" : ""), TV.icon("search", 40) + "<span>" + esc(it.name) + "</span>"));
        c.appendChild(art);
        c.appendChild(el("div", "card__cap", esc(it.name)));
        c._art = function () {};
        return c;
    }
    // (2.4.3) "Find on YouTube": two lines under its magnifier in every language
    function findCard(it) { var c = recentCard(it), l = c.querySelector(".card__logo"); l.classList.remove("is-long"); l.classList.add("is-find"); return c; }
    var portalQuery = "", portalTimer = null, portalQueue = Promise.resolve(), portalState = null, hiddenTerm = "";
    function hiddenResultsActive() { return !!hiddenTerm && hiddenTerm === query.trim(); }
    function portalSpin(on) {
        var status = TV.$("status"), dot = TV.$("portalSearchDot");
        if (on && visible && status && !dot) {
            dot = el("span", "status__busy");
            dot.id = "portalSearchDot";
            dot.title = T("Searching…");
            dot.innerHTML = TV.spinner(26);
            status.insertBefore(dot, status.firstChild);
        } else if ((!on || !visible) && dot && dot.parentNode) dot.parentNode.removeChild(dot);
    }
    function searchPortal(q) {
        var term = q.trim();
        if (term.length < 3 || term === portalQuery || !TV.stalker || !TV.stalker.searchPage) return;
        portalQuery = term;
        var state = portalState = { term: term, pending: 0, hidden: 0, hiddenOnly: hiddenTerm === term };
        var list = D.sources().filter(function (src) { return !src.off && src.type === "stalker" && D.catalogOf(src.id); });
        list.forEach(function (src) {
            ["movies", "series"].forEach(function (kind) {
                if (src.skip && src.skip[kind]) return;
                function page(n) {
                    if (query.trim() !== term || !visible || n > 50 || D.sources().some(function (s) { return s.id === src.id && s.off; })) return Promise.resolve();
                    return TV.stalker.searchPage(src, kind, term, n, state.hiddenOnly).then(function (found) {
                        if (query.trim() !== term || !visible) return;
                        var beforeHidden = state.hidden; state.hidden += found.hidden || 0;
                        return D.keepPortalFound(src.id, found).then(function (added) {
                            if ((added || (!beforeHidden && state.hidden)) && query.trim() === term && visible) {
                                run();
                                if (typeof zone === "number" && zone >= strips.length) zone = strips.length ? strips.length - 1 : home();
                                paint();
                            }
                            if (found.more) return page(n + 1);
                        });
                    }).catch(function (e) { TV.log("portal search failed: " + e.message); });
                }
                state.pending++;
                function done() {
                    state.pending--;
                    if (portalState === state && !state.pending) portalSpin(false);
                }
                portalQueue = portalQueue.then(function () { return page(1); }, function () { return page(1); }).then(done, done);
            });
        });
        portalSpin(state.pending > 0 && query.trim() === term);
    }
    function run() {
        if (hiddenTerm && hiddenTerm !== query.trim()) hiddenTerm = "";
        if (portalState && portalState.term !== query.trim()) { portalState = null; portalSpin(false); }
        clearTimeout(portalTimer);
        if (visible && query.trim().length >= 3 && query.trim() !== portalQuery) {
            portalSpin(true);
            portalTimer = setTimeout(function () { searchPortal(query); }, 800);
        }
        ranFor = query;
        resIn.innerHTML = ""; strips = [];
        var my = ++asked;
        function add(title, items, kind, what) {
            if (!items.length) return null;
            var s = new TV.Strip({ title: title, items: items.slice(), kind: kind === "hiddenAction" || kind === "recent" || kind === "ask" || kind === "replay" || kind === "youtube" ? "channel" : kind, height: kind === "poster" ? 440 : kind === "podcast" ? (TV.PORTRAIT ? 312 : 370) : 290,
                make: function (it) { if (kind === "hiddenAction") return recentCard(it);
                    var card = kind === "ask" ? TV.ask.card(it) : kind === "podcast" ? TV.podcastPages.showCard(it) : kind === "youtube" ? (it.find ? findCard(it) : TV.ytChannels.card(it)) : kind === "poster" ? TV.card.poster(it) : kind === "replay" ? replayCard(it) : kind === "recent" ? recentCard(it) : TV.card.channel(it);
                    if (kind === "poster" && hiddenResultsActive()) { var sub = card.querySelector(".card__sub"), cat = D.catOf(it); if (sub && cat && (cat.raw || cat.name)) { sub.classList.add("is-category"); sub.textContent = T("Category") + ": " + (cat.raw || cat.name) + (cat.srcName ? " · " + T("Playlist") + ": " + cat.srcName : ""); } }
                    return card; } });
            s.kindOf = kind; s.what = what;
            strips.push(s); resIn.appendChild(s.root);
            return s;
        }
        if (query.trim().length < 2) {
            // nothing typed yet: your last searches, then what is trending in your catalog (2.0)
            if (!query) {
                add(T("Recent Searches"), recents.map(function (q) { return { id: "rq:" + q, name: q, logo: "" }; }), "recent", "recent");
                add(T("Trending Movies"), D.itemsIn("movies", "trend").slice(0, 20), "poster", "movies");
                add(T("Trending Series"), D.itemsIn("series", "trend").slice(0, 20), "poster", "series");
                if (!strips.length) resIn.innerHTML = "<div class='empty' style='top:110px'><div class='empty__text'>" + esc(T("Type at least two letters.")) + "</div></div>";
            }
            return;
        }
        if (query.trim().length < 3) { portalQuery = ""; portalState = null; portalSpin(false); }
        var r = D.search(query, 40, hiddenResultsActive());
        // Asked by voice for movies (or series, or channels): that row comes first
        var rows = [[T("Channels"), r.live, "channel", "live"], [T("Movies"), r.movies, "poster", "movies"], [T("Series"), r.series, "poster", "series"]];
        if (scope) rows = rows.filter(function (x) { return x[3] === scope; });          // the quick search of a tab: its row only
        if (first) rows = rows.filter(function (x) { return x[3] === first; }).concat(rows.filter(function (x) { return x[3] !== first; }));
        rows.forEach(function (x) { add(x[0], x[1], x[2], x[3]); });
        var none = !strips.length;
        if (none && !hiddenTerm && !TV.profiles.isKid()) {
            var hidden = D.search(query, 1, true);
            var hasHidden = (scope ? (hidden[scope] || []).length : hidden.live.length || hidden.movies.length || hidden.series.length) || (portalState && portalState.term === query.trim() && portalState.hidden);
            if (hasHidden) add(T("Hidden Categories"), [{ id: "hiddenSearch", name: T("Show Hidden Category Results") }], "hiddenAction", "hiddenAction");
        }
        // (3.0) podcasts with these words in their name: yours and the ones we know, nothing is asked anywhere
        var pods = !scope && TV.podcasts && TV.pref("podcastsTab") !== false && query.trim().length > 2 ? TV.podcasts.known(query).slice(0, 12) : [];
        add(T("Podcasts"), pods, "podcast", "podcast");
        ytRow(add, none && !pods.length);
        if (none && !strips.length) resIn.innerHTML = "<div class='empty' style='top:110px'><div class='empty__text'>" + esc(T("No results for “{q}”", { q: query })) + "</div></div>";
        TV.epg.ensure(r.live.slice(0, 12));
        remote(my);
        // (2.4.2) a playlist bigger than this device holds: its saved copy searched too, its titles added when found
        if (D.searchMore) D.searchMore(query, function () { if (my === asked) run(); });
        // (2.0, #79) the past programmes with a replay on the channels you watch: a Replay row, OK plays it from its start
        if (TV.epg.searchReplay) {
            var seenC = {}, mine = D.recentChannels().concat(D.favChannels()).filter(function (c) { if (seenC[c.id]) return false; seenC[c.id] = 1; return true; });
            TV.epg.searchReplay(query, mine, function (found) {
                if (my !== asked || !found.length) return;
                var empty = resIn.querySelector(".empty");
                if (empty) empty.parentNode.removeChild(empty);
                add(T("Replay"), found.map(function (x) { return { id: "rp:" + x.ch.id + ":" + x.p[0], ch: x.ch, p: x.p }; }), "replay", "replay");
                // YouTube stays the last row (ytRow), the focus on the row it was on
                var yr = stripOf("youtube"), at = typeof zone === "number" ? strips[zone] : null;
                if (yr) { strips.splice(strips.indexOf(yr), 1); strips.push(yr); resIn.appendChild(yr.root); if (at) zone = strips.indexOf(at); }
                noneGone();
                paint();
            });
        }
    }
    /* (2.4.3, #128) YouTube, last: your channels with these words in their name, then "Find on YouTube" (js/ytchannels.js).
       Nothing is asked to YouTube before OK. Not in a tab's quick search, nor on a kids profile */
    function noneGone() { var e = resIn.querySelector(".search__none"); if (e) e.parentNode.removeChild(e); }
    function ytRow(add, none) {
        if (scope || !TV.ytChannels || !TV.ytChannels.can() || query.trim().length < 3) return;
        var q = TV.smart.fold(query), hits = TV.ytChannels.mine().filter(function (c) { return TV.smart.fold(c.name).indexOf(q) >= 0; });
        if (none) resIn.appendChild(el("div", "search__none", esc(T("No results for “{q}”", { q: query }))));
        add(T("YouTube Channels"), hits.concat([{ id: "ytfind", find: query.trim(), name: T("Find on YouTube"), logo: "" }]), "youtube", "youtube");
    }
    // a past programme of Search's Replay row: the channel's logo, the programme, its day and time
    function replayCard(it) {
        var c = el("div", "card card--channel"), art = el("div", "card__art"), ch = it.ch;
        var logo = el("div", "card__logo" + (ch.logo ? "" : " card__logo--txt"), ch.logo ? "" : esc(ch.name));
        art.appendChild(logo);
        art.appendChild(el("div", "card__now", esc(TV.dayName(new Date(it.p[0])) + " " + TV.hhmm(it.p[0]) + " · " + ch.name)));
        c.appendChild(art);
        c.appendChild(el("div", "card__cap", esc(it.p[2])));
        c._art = function () { TV.cardLogo(logo, ch, " card__logo--txt"); };    // (2.1.3) the guides' logo when its own can't be shown
        return c;
    }
    /* With a Stremio account: the titles TMDB finds in your language that your playlists miss and your addons play
       join the Movies and Series rows (one row each, not a row of their own), as the addons are asked */
    var lastRemote = null;
    function remote(my) {
        lastRemote = null;
        if (!TV.stremio || !TV.stremio.account()) return;
        var q = query;
        /* (2.1, #84) and what your addons' own search finds (Cinemeta's, as in Stremio's app), confirmed by a stream addon
           or not: one refusing too many requests (HTTP 429) left Search with the portal's titles only. TMDB not needed */
        if (TV.stremio.search) TV.stremio.search(q).then(function (r) { if (my === asked) mergeAddons(r); }, function (e) { TV.log("search in your addons: " + (e && e.message)); });
        if (!TV.meta.enabled()) return;
        TV.meta.searchTitles(q).then(function (list) {
            if (my !== asked) return;
            lastRemote = { my: my, list: list };
            // these first in the addons' queue: they are on the screen
            var soon = TV.debounce(mergeRemote, 250);
            list.forEach(function (x) { TV.stremio.wantHas(x.kind === "series" ? "series" : "movie", x.id, function (v) { if (v) soon(); }, true); });
            mergeRemote();
        });
    }
    function mergeRemote() {
        var lr = lastRemote;
        if (!lr || lr.my !== asked) return;
        ["movies", "series"].forEach(function (kind) {
            if (scope && kind !== scope) return;
            var list = lr.list.filter(function (x) { return x.kind === kind; });
            if (!list.length) return;
            D.findTitles(kind, list).then(function (found) {
                if (lr.my !== asked || !found.length) return;
                var s = stripOf(kind), have = {}, items = s ? s.items : [];
                items.forEach(function (x) { have[x.id] = 1; have["k" + D.versionKey(x)] = 1; });
                // (2.1) a title TMDB alone found (x.virtual) is left out when your addons' search shows it already
                var theirs = titlesIn(items.filter(function (x) { return /:search$/.test(x.cat || ""); }));
                var fresh = found.filter(function (x) { return !have[x.id] && !have["k" + D.versionKey(x)] && !(x.virtual && sameTitle(theirs, x)); });
                if (fresh.length) addRow(kind, fresh);
            });
        });
    }
    /* (2.1, #84) Your addons' search results (js/stremio.js search) join the Movies and Series rows after what is there,
       once each: a title already in the row (by its name, or TMDB's names for it, a year apart at most) is left out, so
       is one you hid, or one a kids profile may not see. Kept like TMDB's titles (js/data.js addVirtual): My List and
       Continue Watching find them again. */
    function mergeAddons(r) {
        ["movies", "series"].forEach(function (kind) {
            var list = (r && r[kind]) || [], s = stripOf(kind), have = titlesIn(s ? s.items : []), fresh = [];
            list.forEach(function (x) {
                if (sameTitle(have, x) || (D.isHidden && D.isHidden(x))) return;
                if (D.addVirtual) x = D.addVirtual(x);
                note(have, x); fresh.push(x);
            });
            if (fresh.length) { TV.log("search in your addons: " + fresh.length + " " + kind + " added"); addRow(kind, fresh); }
        });
    }
    // a title's names, folded (its own, and TMDB's in your language and the original one), and its year
    function namesOf(x) {
        var f = TV.smart.fold, l = [f(x.title || x.name || "")];
        if (x._ref) { if (x._ref.t) l.push(f(x._ref.t)); if (x._ref.o) l.push(f(x._ref.o)); }
        return l.filter(Boolean);
    }
    function yearOf(x) { return x.year || (x._ref && x._ref.y) || 0; }
    function note(have, x) { have.ids[x.id] = 1; var y = yearOf(x); namesOf(x).forEach(function (n) { (have.t[n] = have.t[n] || []).push(y); }); }
    function titlesIn(items) { var have = { ids: {}, t: {} }; items.forEach(function (x) { note(have, x); }); return have; }
    function sameTitle(have, x) {
        if (have.ids[x.id]) return true;
        var y = yearOf(x);
        return namesOf(x).some(function (n) { return (have.t[n] || []).some(function (z) { return !z || !y || Math.abs(z - y) <= 1; }); });
    }
    function stripOf(kind) { return strips.filter(function (x) { return x.what === kind; })[0] || null; }
    // titles joining the Movies or Series row, or that row made in its place (channels, movies, series, replay)
    function addRow(kind, fresh) {
        var s = stripOf(kind);
        if (s) { fresh.forEach(function (x) { s.items.push(x); }); s.lazy(); return; }
        var cur = typeof zone === "number" ? strips[zone] : null;
        if (!strips.length) resIn.innerHTML = "";
        noneGone();
        var ns = new TV.Strip({ title: kind === "series" ? T("Series") : T("Movies"), items: fresh, kind: "poster", height: 440, make: function (it) { return TV.card.poster(it); } });
        ns.kindOf = "poster"; ns.what = kind;
        function rank(x) { var o = { live: 0, movies: 1, series: 2, ask: 2.5, replay: 3, podcast: 3.5, youtube: 4 }[x.what]; return o === undefined ? 9 : o; }
        strips.push(ns);
        strips.sort(function (x, y) { return rank(x) - rank(y); });
        var at = strips.indexOf(ns);
        if (at + 1 < strips.length) resIn.insertBefore(ns.root, strips[at + 1].root); else resIn.appendChild(ns.root);
        if (cur) zone = strips.indexOf(cur);
        paint();
    }
    // your addons were found to play more titles: they join the rows of the search on the screen
    D.onChange(function (w) {
        if (w === "virtual" && visible && lastRemote) mergeRemote();
        if (w === "trend" && visible && !query) { run(); paint(); }           // the trending titles came: the suggestions with them
    });
    /* The results fill the whole screen under the field: the list inside moves, never the frame, so nothing
       is cut at the bottom. In the results the keyboard steps aside, the field goes up, the tab bar hides. */
    function paint() {
        var active = TV.shell.focusOn() === "view";
        var si = typeof zone === "number" ? zone : -1;
        strips.forEach(function (s, i) { s.setActive(active && i === si); s.root.classList.toggle("is-above", si >= 0 && i < si); });
        field.classList.toggle("is-focused", zone === "field" && active);
        if (micEl) micEl.classList.toggle("is-focused", zone === "mic" && active);
        root.classList.toggle("is-results", si >= 0);
        paintKb();
        document.body.classList.toggle("in-results", si >= 0 && visible);
        var y = realField ? 0 : 106;                      // the results start under the keyboard (a phone: under its field)
        // (2.0) a phone: the field stays where it is (going up, it ran under the clock), the list starts under it
        if (si >= 0) y = (TV.PORTRAIT ? 0 : 170 - 290) - (strips[si].root.offsetTop - strips[0].root.offsetTop);
        resIn.style.transform = "translateY(" + y + "px)";
    }

    var view = {
        // its titles' searchable forms made once you stay on Search, not when its tab is only passed over (crash reports:
        // "search ready: 300,000 titles" just before Samsung TVs closed, on the way to Settings)
        show: function () { if (!root) build(); visible = true; TV.bg("", "dark"); paint();
            document.body.classList.add("in-search"); document.body.classList.toggle("search-compact", compact);
            // the suggestions once you stay on Search, not when its tab is only passed over
            clearTimeout(sugSoon); if (!query) sugSoon = setTimeout(function () { if (visible && !query) { run(); paint(); } }, 400); clearTimeout(foldSoon);
            /* (2.1.3) Light Mode: once you type, not when Search opens (694,690 titles took 21 s on a TV of 1.4 GB that
               then closed, crash report #123): the keyboard (tvKeyboard) and the search itself make them */
            if (!TV.SMALL) foldSoon = setTimeout(function () { if (visible && D.prefold) D.prefold(); }, 1500); },
        // (left for another tab, or by whatever brings you back to Home on its own, such as the idle screen saver):
        // empty for whoever opens Search next, not the last thing typed here
        /* (2.5, PR #146) the focus back on the keyboard too: left in the results, it pointed at a row the empty search
           no longer has, and Search shown again drew it (paint) before enter() put it back. The suggestions made again
           only when something was typed: passing over the tab costs nothing (show makes them once you stay) */
        hide: function () { visible = false; clearTimeout(sugSoon); clearTimeout(portalTimer); portalState = null; portalQuery = ""; hiddenTerm = ""; portalSpin(false);
            var had = !!(query || scope || first); scope = ""; query = ""; first = "";
            if (hearing !== null && TV.mic) { TV.mic.cancel(); hearing = null; if (micEl) micEl.classList.remove("is-on"); }      // (2.4.2) left while it listened
            if (root) { runSoon.cancel(); zone = home(); kbDel = false; drawField(); if (had) { run(); if (results.scrollTop) results.scrollTop = 0; } }
            if (D.perfFlush) D.perfFlush(); TV.$("bg").classList.remove("is-dark"); document.body.classList.remove("in-results"); document.body.classList.remove("in-search"); document.body.classList.remove("search-compact"); },
        enter: function () { zone = home(); kbDel = false; paint(); },
        blur: function () { paint(); },
        pointAt: function (el) { return TV.pointStrips(strips, el, function (i) { if (zone !== i) { zone = i; paint(); } }); },   // (2.1) js/ui.js
        key: function (code) {
            var K = TV.KEY;
            if (sysKb) return true;                                   // the TV's own keyboard has the keys
            if (code >= 65 && code <= 90) { type(String.fromCharCode(code + 32)); return true; }          // a real keyboard (PC, Bluetooth)
            if (code >= 48 && code <= 57) { type(String.fromCharCode(code)); return true; }
            if (code === 32) { type("space"); return true; }
            // the red and the green key of the remote: Delete and Space, wherever you are on the keyboard
            if (!realField && (code === K.RED || code === K.GREEN) && zone !== "field") { type(code === K.RED ? "del" : "space"); suggest(); return true; }
            if (code === 8) { type("del"); return true; }
            if (zone === "field" || zone === "mic") {
                if (code === K.UP) return false;
                if (code === K.DOWN) { if (realField) { if (strips.length) { zone = 0; TV.sound.tick(); paint(); } else TV.sound.edge(); return true; } zone = "kb"; kbDel = false; TV.sound.tick(); paint(); return true; }
                // (2.4.2, #150) the microphone at the right of the field
                if (micEl && code === (zone === "field" ? K.RIGHT : K.LEFT)) { zone = zone === "field" ? "mic" : "field"; TV.sound.tick(); paint(); return true; }
                return code === K.LEFT || code === K.RIGHT;
            }
            if (zone === "kb") {
                if (kbDel && (code === K.LEFT || code === K.RIGHT)) {        // Space is left of Delete
                    // (2.4.2, #150) the microphone is just right of Delete: Right there went nowhere
                    if (code === K.RIGHT && kbAct === "del" && micEl) { kbDel = false; zone = "mic"; TV.sound.tick(); paint(); return true; }
                    var to = code === K.LEFT ? "space" : "del";
                    if (kbAct === to) TV.sound.edge(); else { kbAct = to; TV.sound.tick(); paintKb(); }
                    return true;
                }
                if (code === K.LEFT || code === K.RIGHT) { if (!kbGo(kbIdx + (code === K.LEFT ? -1 : 1))) TV.sound.edge(); return true; }
                if (code === K.UP) { if (!kbDel) { kbDel = true; kbAct = "del"; } else { kbDel = false; zone = "field"; } TV.sound.tick(); paint(); return true; }
                if (code === K.DOWN) {
                    if (kbDel) kbDel = false;
                    else if (strips.length) { zone = 0; kbDel = false; } else { TV.sound.edge(); return true; }
                    TV.sound.tick(); paint(); return true;
                }
                if (TV.isBack(code) && kbDel) { kbDel = false; paint(); return true; }
                return false;
            }
            var s = strips[zone];
            if (code === K.LEFT || code === K.RIGHT) { if (!s.move(code === K.LEFT ? -1 : 1)) TV.sound.edge(); return true; }
            if (code === K.UP) { if (zone === 0) zone = home(); else zone--; TV.sound.tick(); paint(); return true; }
            if (code === K.DOWN) { if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(); } else TV.sound.edge(); return true; }
            if (TV.isBack(code)) { zone = home(); paint(); return true; }
            return false;
        },
        ok: function () {
            if (sysKb) return;
            // the TV's own keyboard stays closed: OK on the field goes to the keys (it opens only when OK is held, see longOk)
            if (zone === "field") { if (realField) realField.focus(); else { zone = "kb"; kbDel = false; TV.sound.tick(); paint(); } return; }
            if (zone === "mic") { micPress(); return; }
            if (zone === "kb") { kbPress(); return; }
            var s = strips[zone], it = s.current();
            if (!it) return;
            if (s.kindOf === "hiddenAction") { hiddenTerm = query.trim(); portalQuery = ""; portalState = null; run(); zone = strips.length ? 0 : home(); paint(); return; }
            if (hiddenResultsActive() && TV.pref("t5debug") && (it.kind === "movie" || it.kind === "series")) { var ct = D.catOf(it), src = D.sourceOf(it); TV.log("hidden search selection: category=" + (ct.raw || ct.name || "unknown") + "; playlist=" + (src && src.name || "unknown")); }
            if (s.kindOf === "recent") { query = it.name; drawField(); run(); zone = strips.length ? 0 : "field"; paint(); return; }
            if (s.kindOf === "ask") { TV.ask.ok(it); return; }
            addRecent(query);
            if (s.kindOf === "youtube") { if (it.find) TV.ytChannels.search(it.find); else TV.ytChannels.channel(it); return; }
            if (s.kindOf === "replay") { TV.catchup.play(it.ch, it.p); return; }
            if (s.kindOf === "podcast") { TV.podcastPages.openShow(it); return; }          // (3.0)
            if (s.kindOf === "channel") TV.live.play(it, s.items); else TV.detail.open(it);
        },
        backHandled: function () { if (zone === "kb" && kbDel) { kbDel = false; paint(); return true; } if (zone !== home()) { zone = home(); kbDel = false; paint(); return true; } return false; },
        // in the results (the tab bar hidden): the Back button shows (js/touch.js), it brings the field and the tabs
        // back; with a finger only, a tap there opened the keyboard again and the tabs never came back
        canBack: function () { return typeof zone === "number" && !TV.PHONE; },   // (2.1) a phone: its field is right there
        canRepeatOk: function () { return !sysKb && zone === "kb" && kbDel && kbAct === "del"; },
        repeatOk: function () { if (query) { type("del"); suggest(); } },
        canRepeatKey: function (code) { return !sysKb && code === TV.KEY.BACKSPACE; },
        canHold: function () { return (zone === "field" && !realField) || zone === "mic" || typeof zone === "number" && strips[zone] && strips[zone].kindOf !== "hiddenAction" && strips[zone].kindOf !== "replay" && strips[zone].kindOf !== "ask" && strips[zone].kindOf !== "youtube" && strips[zone].kindOf !== "podcast" && !!strips[zone].current(); },
        // (2.4.2, #150) OK pressed on the microphone: a browser listens at once, the words heard while it is held
        onHoldStart: function () { if (zone === "mic" && micKind === "web" && !TV.mic.busy()) micListen(true); },
        longOk: function () {
            if (zone === "field") { tvKeyboard(); return; }                 // held on the field: the TV's own keyboard, on purpose
            if (zone === "mic") { micHeld(); return; }
            var s = strips[zone], it = s && s.current();
            if (!it) return;
            if (s.kindOf === "recent") {
                TV.menu(it.name, [
                    { label: T("Remove from Recent Searches"), icon: "close", run: function () { forgetRecent(it.name); run(); zone = strips.length ? Math.min(zone, strips.length - 1) : home(); paint(); } },
                    { label: T("Clear Recent Searches"), icon: "trash", run: function () { forgetRecent(null); run(); zone = home(); paint(); } }
                ]);
                return;
            }
            if (s.kindOf === "hiddenAction") return;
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
        scope = "";
        query = String(q || "").toLowerCase().slice(0, 60);
        first = kind || "";
        drawField();
        run();
        first = "";
        zone = strips.length ? 0 : home();
        paint();
    }

    TV.views = TV.views || {};
    TV.views.search = view;
    /* The quick search of a tab (Movies, Series, Live TV, the Guide): the same search and keyboard, its row only; a new
       area starts empty. The search key inside the Search tab: the TV's own keyboard (what OK held on the field does). */
    function openScoped(area) {
        if (!root) build();
        if (area !== scope) { scope = area || ""; query = ""; }
        drawField(); run();
        zone = home(); kbDel = false;
    }
    function keyboard() { if (!visible || sysKb || realField) return false; zone = "field"; tvKeyboard(); return true; }
    TV.search = { ask: ask, scoped: openScoped, keyboard: keyboard, type: function (k) { if (!root) build(); type(k); }, query: function () { return query; },
        // (2.4, #84) Settings > Privacy > Clear Recent Searches
        recents: function () { return recents.slice(); },
        clearRecents: function () { forgetRecent(null); if (root && !query) run(); } };
})(window);
