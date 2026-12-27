/* ============================================================
   live.js: Live TV, in the style of the Apple TV app's live channels.
   The channel you are on plays FULL SCREEN behind the interface. Its
   programme is written in large at the top left (logo, title, time left,
   what comes next, plot). At the bottom, on clear glass: the categories
   (Favorites, Recent, All, then yours, your language first) and the
   channel cards, with what comes next on the channel below them.
   - ◀ ▶ channels, ▲ categories. Staying on a channel switches the picture
     behind to it; OK: full screen (the same stream, nothing restarts).
   - OK held: favorites, multiview, quality. Number keys: a channel number.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var FULL = (TV.player && TV.player.FULL) || [0, 0, 1920, 1080];     // the page's size (a computer's window, a phone upright)
    // (2.0) a phone held upright: the channel plays at the top under the tabs, as in a phone app; its programme, the
    // categories and the channels under it (css/tv2.css .is-portrait .lv__…)
    // (iPhone 08/12) upright, the channel at the very top, under the status bar (the tabs went to the bottom)
    /* (iPhone 08/12) the phone layout: upright, the channel across the top under the status bar; sideways (TV.WIDE), at the
       left, 56 % of the room between the island and the home bar's side (css/tv2.css --lvw) */
    /* (3.8.1) in Arabic the page is mirrored, the picture is not: turned here, or it played under the list */
    function rectNow() { var r = placeNow(); return TV.RTL && r !== FULL ? [(TV.PORTRAIT ? TV.PW : 1920) - r[0] - r[2], r[1], r[2], r[3]] : r; }
    function placeNow() {
        if (!TV.PORTRAIT) return listOn && stage ? [stage.offsetLeft, stage.offsetTop, stage.offsetWidth, stage.offsetHeight] : FULL;
        // (2.1) under the page's top (Channels | Guide | Sports and your picture: js/app.js paintHead)
        var top = TV.safe.top + (TV.headRoom ? TV.headRoom() : 0);
        if (TV.WIDE) {
            /* (2.5) and no taller than what leaves the programme's name and its times above the tab bar (on a phone they were
               under it); its text too when there is room (css html.lv-short) */
            var free = (FULL[3] || 1080) - top - TV.barRoom() - 104, vw = Math.round((TV.PW - TV.safe.left - TV.safe.right) * 0.56), root = document.documentElement;
            vw = Math.max(360, Math.min(vw, Math.round(free * 16 / 9)));
            root.style.setProperty("--lvw", vw + "px");
            root.classList.toggle("lv-short", free - vw * 9 / 16 < 74);
            return [TV.safe.left, top, vw, Math.round(vw * 9 / 16)];
        }
        // (3.6.2, #223) a foldable open or a tablet upright: at the right of the categories (css .is-roomy --colx)
        if (TV.ROOMY && col) { var cx = TV.safe.left + 354, cw = TV.PW - cx - TV.safe.right - 30; return [cx, top + 8, cw, Math.round(cw * 9 / 16)]; }
        return [0, top, TV.PW, Math.round(TV.PW * 9 / 16)];
    }
    var root, back, stage, hero, wait, chipStrip, cardsBox, nextBox, hint, cards, chipEls = [], cats = [], catIndex = 0, chipScroll = 0, lens = false, lensEl = null;
    var zone = "cards", playing = null, playOpts = null, visible = false, built = false, previewTimer = null, chipTimer = null;

    function build() {
        root = TV.$("v-live");
        root.innerHTML = "";
        back = TV.progBack();
        root.appendChild(back.el);
        root.appendChild(el("div", "lv__scrim"));
        stage = el("div", "lv__stage");          // (iPhone 08/12) upright, nothing playing yet: the channel's logo where its picture goes
        root.appendChild(stage);
        wait = el("div", "lv__wait is-hidden", "<div class='osd__spin'></div>");
        root.appendChild(wait);
        hero = el("div", "lv__hero");
        root.appendChild(hero);
        var chips = el("div", "lv__chips" + (TV.NATIVE ? " nat-x" : ""));   // (2.1) a phone: the row scrolls itself
        chipStrip = el("div", "lv__chipstrip");
        chips.appendChild(chipStrip);
        root.appendChild(chips);
        cardsBox = el("div", "lv__cards");
        var inner = el("div", "lv__cardin");
        cardsBox.appendChild(inner);
        root.appendChild(cardsBox);
        nextBox = el("div", "lv__next");
        root.appendChild(nextBox);
        hint = el("div", "lv__hint", esc(T("OK: full screen · Hold OK: favorites, multiview")));
        root.appendChild(hint);
        cards = rowCards = new TV.HList({ clip: cardsBox, inner: inner, step: 336, viewW: 1728, render: renderCard, onFocus: onCardFocus,
            onWindow: function (a, b) { for (var i = a; i < b; i++) { var c = rowCards.items[i]; if (c) TV.prefetchLogo(c.logo); } wantPics(); } });
        rowBox = cardsBox;
        built = true;
    }

    /* (3.6.2, #239, asked by Upper2810) The channels as a wall of large pictures instead of one row under the program: Settings >
       Playback > Channels in Live TV. Four across and three down (three across, larger, beside the column of categories), what
       comes next on the one you are on at the foot. OK plays it full screen; nothing plays by itself while you look (the
       pictures hide it), and a channel you come back from goes on behind them, dimmed. Not in the phone layout. The page uses
       "cards" for either: the same names in both (js/ui.js HList and Grid) */
    var rowCards = null, rowBox = null, grid = null, gridBox = null, gridOn = false;
    function gridWanted() { return TV.pref("liveLook") === "grid" && !TV.PORTRAIT; }
    function makeGrid() {
        gridBox = el("div", "lv__cards is-grid");
        root.insertBefore(gridBox, nextBox);
        grid = new TV.Grid({ clip: gridBox, cols: 4, cw: 438, ch: 257, viewH: 771, make: renderCard, onFocus: onCardFocus });
        grid.lead = 1;                        // the row you are on in the middle: the one before stays in sight
        var draw = grid.draw, move = grid.move;
        grid.draw = function () {
            draw.call(grid); wantPics();
            // Down held through hundreds of channels: the cards left far behind go at once (they went when the remote rested)
            var c = grid.cols, a = (Math.floor(grid.scroll / grid.ch) - 2) * c, b = a + (gridRows() + 4) * c, far = Object.keys(grid.cards);
            if (far.length > 60) far.forEach(function (k) { if (+k < a || +k >= b) { grid.inner.removeChild(grid.cards[k]); delete grid.cards[k]; } });
        };
        grid.focus = function (i, silent) {
            if (!grid.items.length) return;
            grid.index = TV.clamp(i, 0, grid.items.length - 1); grid.draw();
            if (!silent) onCardFocus(grid.index, grid.current());
        };
        // "left", "down"…: the arrows; a number: CH+ and CH-, a whole screen of channels
        grid.move = function (d) {
            if (typeof d === "string") return move.call(grid, d);
            var i = TV.clamp(grid.index + d * grid.cols * gridRows(), 0, grid.items.length - 1);
            if (i === grid.index) return false;
            grid.focus(i); TV.sound.tick();
            return true;
        };
        grid.setActive = function (on) { grid.active = on; var c = grid.cards[grid.index]; if (c) c.classList.toggle("is-focused", on); };
        grid.refresh = function () { grid.inner.innerHTML = ""; grid.cards = {}; grid.marked = -1; grid.draw(); };
    }
    function gridRows() { return Math.max(1, Math.round(grid.viewH / grid.ch)); }
    /* (3.8.1, #223) The channels one under the other on a TV, a computer or a tablet held sideways: Settings > Playback >
       Channels in Live TV > List. Each on its line, its name whole on two when it is long, what is on and since when; at their
       right the picture of the one you are on, its program and what comes next (css/tv2.css .has-list) */
    var listOn = false;
    // the channel plays in a box of the page, not behind it
    function boxed() { return TV.PORTRAIT || listOn; }
    // the wall or the row, and the size of its cards (css/tv2.css .is-grid); true: not as before, the channels are put in it again
    function layGrid() {
        var on = gridWanted(), was = gridOn, w, h, top, rows;
        listOn = TV.pref("liveLook") === "list" && !TV.PORTRAIT;
        root.classList.toggle("has-list", listOn);
        if (on && !grid) makeGrid();
        gridOn = on;
        root.classList.toggle("has-grid", on);
        if (on) {
            w = col ? 469 : 438; h = col ? 274 : 257; top = col ? 150 : 222;
            rows = Math.max(2, Math.floor((Math.max(1080, root.clientHeight || 0) - top - 73) / h));
            nextBox.style.top = top + rows * h - 3 + "px";       // under the last row (a tablet has room for four)
            gridBox.style.height = rows * h + 8 + "px";          // 16 px above the first row and under the last, for the card you are on
            if (grid.cw !== w || grid.viewH !== rows * h) {
                grid.cols = col ? 3 : 4; grid.cw = w; grid.ch = h; grid.viewH = rows * h;
                grid.set(grid.items, grid.index);
            }
        }
        else nextBox.style.top = "";
        if (on === was) return false;
        var old = cards;
        cards = on ? grid : rowCards; cardsBox = on ? gridBox : rowBox;
        old.setActive(false); old.set([]);
        infoFor = null; hero.classList.remove("is-out"); nextBox.classList.remove("is-out");
        return true;
    }
    /* The picture of what is on now, on the cards on screen only and once the row is still: the row holds hundreds of
       channels, and a move must stay light. A phone held upright keeps its small logos (.is-down) */
    var picJob = null;
    function wantPics() {
        TV.uncalm(picJob);
        picJob = TV.calm(function () {
            if (!cards || cards.vert) return;
            var a = Math.floor(cards.scroll / cards.step), b = Math.ceil((cards.scroll + cards.viewW) / cards.step);
            if (gridOn) {
                a = Math.floor(grid.scroll / grid.ch) * grid.cols; b = Math.ceil((grid.scroll + grid.viewH) / grid.ch) * grid.cols - 1;
                for (var i = a; i <= b + grid.cols && i < grid.items.length; i++) TV.prefetchLogo(grid.items[i].logo);
            }
            for (var k in cards.cards) if (+k >= a && +k <= b && cards.cards[k]._pic) cards.cards[k]._pic();
        }, 340);
    }
    /* (2.0, iPhone 08/12) a phone held upright: the channels one under the other down to the tabs, as phone apps list
       them (css/tv2.css .is-portrait .lcard), the remote's Up and Down moving in them; sideways, the row of cards */
    function shapeCards() {
        if (gridOn) return false;
        var tall = boxed(), h = cardsBox.clientHeight;
        var step = listOn ? 94 : tall ? 128 : 336, view = listOn ? Math.max(376, h || 840) : tall ? Math.max(256, (h || 700) - 20) : col ? 1384 : 1728;
        if (cards.vert === tall && cards.step === step && cards.viewW === view) return false;
        cards.vert = tall; cards.step = step; cards.viewW = view; cards.lead = listOn ? 3 : 1;
        cardsBox.classList.toggle("is-down", tall);
        return true;
    }

    /* (3.6, #223) the categories in a column on the left (js/catcol.js), when Settings say so: the row of buttons leaves its place
       to it, and the channels start on its right */
    var col = null, colMade = null;
    function layCol() {
        var on = TV.catCol.on();
        if (on && !colMade) colMade = TV.catCol.make(root, {
            pick: function (x) { catIndex = catAt(x.id); loadCategory(); },
            leave: function () { if (!cards.items.length) return false; zone = "cards"; cards.setActive(true); paintChips(); return true; },
            act: function (id) { if (id === "pick") chooseCategory(); else TV.openSearch(); }
        });
        if (colMade) colMade.show(on);
        col = on ? colMade : null;
        root.classList.toggle("has-col", on);
        if (on) lens = false;
    }
    function catAt(id) { for (var i = 0; i < cats.length; i++) if (cats[i].id === id) return i; return catIndex; }
    function toCol() { zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); }

    /* ---------- categories ---------- */
    function categories() {
        var cat = D.catalog(), adult = TV.pref("showAdult");
        var list = [
            { id: "fav", name: T("Favorites"), count: D.favIds().length },
            { id: "recent", name: T("Recent"), count: (TV.load("recent", []) || []).length },
            { id: "all", name: T("All Channels"), count: 0 }
        ];
        D.chanGroups().forEach(function (g) { list.push({ id: "grp:" + g.id, name: g.name, count: g.ids.length, mine: true }); });   // your own groups
        // (2.0, #48) the categories you pinned come first, in the order you pinned them
        var pins = pinned(), shown = (cat ? cat.live.cats : []).filter(function (c) { return (adult || !c.adult) && !c.off; }), byId = {};
        shown.forEach(function (c) { byId[c.id] = c; list[2].count += c.count; });
        pins.forEach(function (id) { if (byId[id]) list.push(byId[id]); });
        shown.forEach(function (c) { if (pins.indexOf(c.id) < 0) list.push(c); });
        // first: every category in a list (a big account has hundreds: too many to scroll through here)
        // (Supporter) Your Channels: movies and series as channels (js/ownchannels.js), after your own groups
        if (TV.own && TV.own.show()) list.splice(3 + D.chanGroups().length, 0, { id: "own", name: T("Your Channels"), count: TV.own.count(), own: true });
        list.unshift({ id: "pick", name: T("Categories"), count: 0 });
        return list;
    }
    function pinned() { var p = TV.pref("pinnedCats"); return Array.isArray(p) ? p : []; }
    function isPinned(c) { return !!c && pinned().indexOf(c.id) >= 0; }
    function setPinned(c, on) {
        var p = pinned().filter(function (id) { return id !== c.id; });
        if (on) p.push(c.id);
        TV.setPref("pinnedCats", p);
    }
    /* Every category of your channels in a vertical list, by country or region when there are many.
       Used by Live TV (its first chip), the Guide, and Movies and Series (kindKey "movies" or "series", after their
       genres). top: entries first (Favorites…); onPick(category) */
    function pickCategory(currentId, onPick, top, kindKey, title) {
        var cat = D.catalog(), adult = TV.pref("showAdult"), S = TV.smart, k = kindKey || "live";
        var all = (cat ? cat[k].cats : []).filter(function (c) { return (adult || !c.adult) && !c.off && (k === "live" || !D.catNameHidden(c.name)); });
        function item(c) {
            return { label: (c.tag ? c.tag + " · " : "") + c.name + (c.count ? "  ·  " + c.count : ""), check: c.id === currentId, focus: c.id === currentId,
                     run: function () { onPick(c); } };
        }
        top = top || [];
        /* (2.4, Reddit) a long list: a category found by a few letters of its name (a big provider's hundreds of movie
           categories took minutes of scrolling, country after country) */
        function find() {
            TV.prompt({ title: T("Find a Category"), placeholder: T("A few letters of its name"), value: "", onDone: function (v) {
                var fold = S && S.fold ? S.fold : function (x) { return String(x || "").toLowerCase(); }, q = fold(v).replace(/\s+/g, " ").trim();
                if (!q) return;
                var hits = all.filter(function (c) { return fold((c.tag ? c.tag + " " : "") + c.name + " " + (c.raw || "")).indexOf(q) >= 0; });
                if (!hits.length) { TV.toast(T("No category has “{q}” in its name.", { q: String(v).trim() })); return; }
                TV.menu(T("Categories with “{q}”", { q: String(v).trim() }), hits.map(item));
            } });
        }
        var finder = all.length > 12 ? [{ label: T("Find a Category"), icon: "search", run: find }] : [];
        /* (3.4, r/APLSuite) several playlists: each one's categories under its name (two playlists with a "Sports" each
           gave two "Sports", and nothing said whose) */
        var lists = [], inList = {};
        all.forEach(function (c) { var n = "n" + (c.srcName || ""); if (!inList[n]) { inList[n] = { name: c.srcName || "", cats: [] }; lists.push(inList[n]); } inList[n].cats.push(c); });
        var rows = finder.concat(top.map(item)), inTop = top.some(function (t) { return t.id === currentId; });
        lists.forEach(function (l) {
            if (lists.length > 1 && l.name) rows.push({ header: l.name });
            if (all.length <= 40) { rows = rows.concat(l.cats.map(item)); return; }
            var groups = [], by = {}, curGroup = null;
            l.cats.forEach(function (c) {
                var g = c.grp || "";
                if (!by[g]) { by[g] = { id: g, name: D.groupLabel ? D.groupLabel(g) : g && S && S.groupName ? S.groupName(g) : T("Other Categories"), cats: [] }; groups.push(by[g]); }
                by[g].cats.push(c);
                if (c.id === currentId) curGroup = g;
            });
            var other = by[""];
            if (other) groups.splice(groups.indexOf(other), 1);
            rows = rows.concat(groups.map(function (g) {
                return { label: g.name + "  ·  " + g.cats.length, check: g.id === curGroup, focus: g.id === curGroup && !inTop,
                         run: function () { TV.menu(g.name, g.cats.map(item)); } };
            }));
            /* (3.6, #223) the categories of no country, last: listed there, no longer behind a line of their own (a provider
               that writes no country had all of them one press further) */
            if (other) { if (groups.length) rows.push({ header: other.name }); rows = rows.concat(other.cats.map(item)); }
        });
        TV.menu(title || T("Category"), rows);
    }
    /* (3.4) The name of a playlist in a row of categories, before its own (each time the playlist changes along the row);
       none when they all come from the same one. Live TV's, and the provider's categories in Movies and Series */
    function severalLists(list) { var f = ""; return list.some(function (c) { if (!c.srcName) return false; if (!f) f = c.srcName; return c.srcName !== f; }); }
    function listMarks(list) {
        var on = severalLists(list), last = "";
        return function (c) {
            if (!on || !c.srcName || c.srcName === last) return null;
            last = c.srcName;
            return el("div", "chips__src", esc(last));
        };
    }
    /* (2.0) The chips made again only when what they show changed (coming back to Live TV made them all again) */
    var chipsSig = "";
    function buildChips() {
        if (col) { col.set(TV.catCol.lines(cats, { id: "find", name: T("Search"), icon: "search", act: true }, isPinned), cats[catIndex] && cats[catIndex].id); return; }
        var sig = cats.map(function (c) { return c.id + ":" + c.count + ":" + c.name + ":" + (c.srcName || "") + (isPinned(c) ? ":p" : ""); }).join("|");
        if (sig === chipsSig && chipEls.length) return;
        chipsSig = sig;
        chipStrip.innerHTML = "";
        // the magnifier, left of the categories: opens the quick search (the one of the Search tab) from here
        lensEl = el("div", "chip chip--lens", TV.icon("search", 24));
        chipStrip.appendChild(lensEl);
        lens = false;
        var mark = listMarks(cats);
        chipEls = cats.map(function (c) {
            var from = mark(c);
            if (from) chipStrip.appendChild(from);
            var icon = c.id === "fav" ? TV.icon("star", 22) + "&nbsp;&nbsp;" : c.id === "pick" ? TV.icon("list", 22) + "&nbsp;&nbsp;" : c.mine || c.own ? TV.icon("tv", 22) + "&nbsp;&nbsp;" :
                       isPinned(c) ? TV.icon("pin", 22) + "&nbsp;&nbsp;" : "";
            var e = el("div", "chip", icon + (c.tag ? "<span class='lrow__flag'>" + esc(c.tag) + "</span>" : "") + esc(c.name) + (c.count ? "<span class='chip__n'>" + c.count + "</span>" : ""));
            chipStrip.appendChild(e);
            return e;
        });
    }
    function paintChips() {
        var focusOn = zone === "chips" && TV.shell.focusOn() === "view";
        if (col) { col.focus(focusOn); return; }
        if (lensEl) lensEl.classList.toggle("is-focused", focusOn && lens);
        chipEls.forEach(function (e, i) {
            if (focusOn && !lens && i === catIndex) TV.grow(e);
            e.classList.toggle("is-focused", focusOn && !lens && i === catIndex);
            e.classList.toggle("is-current", i === catIndex);
        });
        var c = lens ? lensEl : chipEls[catIndex];
        if (c) TV.lift(c);
        if (c) {
            var x = c.offsetLeft, w = c.offsetWidth;
            if (x - chipScroll + w > 1650) chipScroll = x + w - 1650;
            if (x - chipScroll < 0) chipScroll = Math.max(0, x - 30);
            chipStrip.style.transform = TV.tx(-chipScroll, chipStrip);
        }
    }
    /* (2.5.7, #84) The channels' names and logos may have changed since the cards were drawn (renamed here or from your
       phone, a logo chosen, a refresh): the same channels, so the same objects, but not the same cards */
    var stale = false;
    D.onChange(function (w) { if (w === "catalog") stale = true; });
    function loadCategory(keepId) {
        var c = cats[catIndex];
        if (!c || c.id === "pick") return;
        TV.setPref("liveCat", c.id);
        if (col) col.used(c.id);
        var items = D.channelsIn(c.id), idx = 0;
        var want = keepId || (playing && playing.id);
        if (want) for (var i = 0; i < items.length; i++) if (items[i].id === want || (items[i].variants && items[i].variants.some(function (v) { return v.id === want; }))) { idx = i; break; }
        // (2.0) the same channels as on screen (back to Live TV): the cards stay, only the focus moves
        var had = cards.items, same = had.length === items.length && had.length > 0;
        for (var k = 0; same && k < items.length; k++) if (had[k] !== items[k]) same = false;
        if (!same) cards.set(items, idx);
        else { if (stale) cards.refresh(); cards.focus(idx, true); }
        stale = false;
        cards.setActive(zone === "cards" && TV.shell.focusOn() === "view");
        var old = cardsBox.querySelector(".lv__empty");
        if (old) old.parentNode.removeChild(old);
        if (!items.length) cardsBox.appendChild(el("div", "lv__empty", esc(c.id === "fav" ? T("No favorites yet: hold OK on a channel to add it.") : c.id === "own" ? T("Your Channels are made from your movies and series.") : T("No channels here."))));
        TV.epg.ensure(around(idx));
        showInfo(cards.current());
        infoFor = cards.current();          // so the header follows when the guide arrives after (view.refresh)
        schedulePreview(cards.current());
    }

    // the channels whose programs are asked: those near the one you are on, or a whole screen of the wall
    function around(i) {
        if (!gridOn) return cards.items.slice(Math.max(0, i - 3), i + (listOn ? 12 : 8));
        var a = Math.max(0, Math.floor(grid.scroll / grid.ch) * grid.cols);
        return grid.items.slice(a, a + grid.cols * (gridRows() + 1));
    }

    /* ---------- channel cards ---------- */
    function renderCard(ch) {
        if (!ch) return el("div", "lcard");          // a row asked while the list was changing (a report: live.js:130)
        if (TV.mark) TV.mark("card");
        var c = el("div", "lcard" + (playing && playing.id === ch.id ? " is-playing" : "") + (D.isFav(D.favKey(ch)) ? " is-fav" : "")), art = el("div", "lcard__art"), logo = el("div", "lcard__logo" + (String(ch.name).length > 40 ? " is-xlong" : String(ch.name).length > 24 ? " is-long" : ""));
        TV.logoBox(logo, ch);
        var pic = el("div", "lcard__pic");
        art.appendChild(pic);
        if (TV.chNum(ch)) art.appendChild(el("span", "lcard__num", TV.chNum(ch)));
        if (ch.q && ch.q !== "SD") art.appendChild(el("span", "lcard__q", esc(ch.q)));
        art.appendChild(logo);
        var n = TV.epg.now(ch), cur = n && n.cur;
        var b = el("div", "lcard__bar"); b.innerHTML = "<i style='width:" + Math.round(TV.epg.progress(cur) * 100) + "%'></i>";
        if (!cur) b.style.display = "none";
        art.appendChild(b);
        if (D.isFav(D.favKey(ch))) art.appendChild(el("div", "lcard__fav", TV.icon("star", 22)));
        c.appendChild(art);
        var words = gridOn ? art : c;                 // (3.6.2) the wall: its words on its picture
        words.appendChild(el("div", "lcard__t", esc(ch.name)));
        function said(x) { return x ? (listOn ? "<b>" + TV.hhmm(x[0]) + "</b>&nbsp; " : "") + esc(x[2]) : "&nbsp;"; }
        var p = el("div", "lcard__p", said(cur));
        words.appendChild(p);
        // (22/12) a phone's list: the number and the quality at the end of the line, never over its small logo (css .is-down)
        c.appendChild(el("div", "lcard__side", (ch.q && ch.q !== "SD" ? "<b>" + esc(ch.q) + "</b>" : "") + (TV.chNum(ch) ? "<span>" + esc(TV.chNum(ch)) + "</span>" : "")));
        c._pt = cur ? cur[2] : "";
        c.classList.toggle("has-prog", !!cur);
        c._item = ch;                                 // (2.5, #129) its channel, for "Select <name>" (js/voice.js)
        // New guide data or a minute later: only the programme line and its bar change, the card stays
        c._update = function () {
            var n2 = TV.epg.now(ch), cur2 = n2 && n2.cur, t = cur2 ? cur2[2] : "";
            if (t !== c._pt) { c._pt = t; p.innerHTML = said(cur2); }
            b.style.display = cur2 ? "" : "none";
            c.classList.toggle("has-prog", !!cur2);
            if (cur2) b.firstChild.style.width = Math.round(TV.epg.progress(cur2) * 100) + "%";
        };
        /* The programme's picture (js/epg.js artOf, as on Home: TV.card.channel), the logo then small in the corner; none, or
           one that does not load: the logo alone, as before. Asked again only when the programme or its picture changes */
        c._pic = function () {
            if (!TV.epg.artOf) return;
            var n3 = TV.epg.now(ch), p3 = n3 && n3.cur, key = p3 ? p3[0] + "|" + p3[2] + "|" + (p3[5] || "") : "";
            if (key === pic._key) return;
            pic._key = key;
            function show(url) {
                TV.later(function () {
                    if (pic._key !== key) return;
                    pic.style.backgroundImage = url ? TV.cssUrl(url) : "";
                    art.classList.toggle("has-pic", !!url);
                });
            }
            if (!p3) { show(""); return; }
            TV.epg.artOf(ch, p3).then(function (url) {
                if (pic._key !== key) return;
                if (!url) { show(""); return; }
                var im = new Image();
                im.onload = function () { show(url); };
                im.onerror = function () { show(""); };
                im.src = url;
            }, function () { show(""); });
        };
        return c;
    }
    var infoTimer = null, infoFor = null, refreshJob = null;
    function onCardFocus(i, ch) {
        TV.uncalm(infoTimer);
        if (infoFor !== ch) { hero.classList.add("is-out"); nextBox.classList.add("is-out"); }
        infoTimer = TV.calm(function () {
            showInfo(ch);
            infoFor = ch;
            hero.classList.remove("is-out"); nextBox.classList.remove("is-out");
            TV.epg.ensure(around(i));
        }, 260);
        schedulePreview(ch);
        // (3.0) js/instant.js: its link asked before OK
        if (TV.instant && !TV.PHONE) TV.instant.want("live", ch && ch.id, function () { return { url: D.streamUrl(ch), item: ch }; }, function () { return visible && zone === "cards" && cards.items[cards.index] === ch && !TV.osd.isOpen(); });
    }

    /* ---------- the programme, at the top left ---------- */
    /* (2.5) the logo's box as wide as the logo: a square one left a hole of 140 px before LIVE */
    var logoW = {};
    function logoFits(box, high, max) {
        var m = /^url\("?(.+?)"?\)$/.exec(box.style.backgroundImage || ""), u = m && m[1], im;
        function set() { var h = high || (TV.PORTRAIT ? 54 : 76); box.style.width = Math.ceil(Math.min(max || (TV.PORTRAIT ? 200 : 220), h * logoW[u])) + "px"; }
        if (!u) return;
        if (logoW[u]) { set(); return; }
        im = new Image();
        im.onload = function () { if (im.naturalHeight > 0) { if (Object.keys(logoW).length > 500) logoW = {}; logoW[u] = im.naturalWidth / im.naturalHeight; set(); } };
        im.src = u;
    }
    function showInfo(ch) {
        if (TV.mark) TV.mark("info");
        var on = ch && TV.epg.now(ch);
        back.show(ch, !gridOn && !listOn && on && on.cur);
        if (!ch) { hero.innerHTML = ""; nextBox.innerHTML = ""; return; }
        var n = TV.epg.now(ch), cur = n && n.cur, now = Date.now();
        var logo = el("div", "lv__logo");
        TV.logoBox(logo, ch);
        hero.innerHTML = "";
        if (stage && boxed()) {
            stage.innerHTML = "";
            var big = el("div", "lv__stagelogo");
            TV.logoBox(big, ch);
            stage.appendChild(big);
            if (!listOn || TV.TOUCH) stage.appendChild(el("div", "lv__stageplay", TV.icon("play", 44)));
        }
        var brand = el("div", "lv__brand");
        brand.appendChild(logo);
        logoFits(logo);
        brand.appendChild(el("span", "badge badge--live", esc(T("LIVE"))));
        if (TV.chNum(ch)) brand.appendChild(el("span", "badge", TV.chNum(ch)));
        if (D.isFav(D.favKey(ch))) brand.appendChild(el("span", "", "<span style='color:#ffd60a;display:flex'>" + TV.icon("star", 28) + "</span>"));
        hero.appendChild(brand);
        hero.appendChild(el("div", "lv__title", esc(cur ? cur[2] : ch.name)));
        if (cur) hero.appendChild(el("div", "lv__meta", "<span>" + TV.hhmm(cur[0]) + " – " + TV.hhmm(cur[1]) + "</span><div class='bar'><i style='width:" + Math.round(TV.epg.progress(cur) * 100) + "%'></i></div><span>" +
            esc(T("{n} min left", { n: Math.max(1, Math.round((cur[1] - now) / 60000)) })) + "</span>"));
        else hero.appendChild(el("div", "lv__meta", "<span>" + esc(ch.name) + "</span>"));
        if (cur && cur[3]) hero.appendChild(el("div", "lv__desc", esc(cur[3])));
        // What comes next on this channel (under the wall of pictures: whose it is and what is left of its program first)
        nextBox.innerHTML = "";
        if (gridOn) nextBox.appendChild(el("div", "lv__nextitem is-who", "<b>" + esc(ch.name) + "</b>" + (cur ? "<span>" + TV.hhmm(cur[0]) + " – " + TV.hhmm(cur[1]) + " · " + esc(T("{n} min left", { n: Math.max(1, Math.round((cur[1] - now) / 60000)) })) + "</span>" : "")));
        TV.epg.range(ch, now, now + 8 * 3600000).filter(function (p) { return p[0] > now; }).slice(0, 4).forEach(function (p) {
            nextBox.appendChild(el("div", "lv__nextitem", "<b>" + TV.hhmm(p[0]) + "</b><span>" + esc(p[2]) + "</span>"));
        });
        // no program cut by the edge
        while (gridOn && nextBox.children.length > 2 && nextBox.scrollWidth > nextBox.clientWidth + 1) nextBox.removeChild(nextBox.lastChild);
    }

    /* ---------- the picture behind ---------- */
    function schedulePreview(ch) {
        clearTimeout(previewTimer);
        // (2.0) a video in the corner (picture in picture) goes on while you look through the channels: no preview meanwhile
        if (!ch || !visible || !TV.pref("autoPreview") || (playing && playing.id === ch.id) || (TV.osd.pip && TV.osd.pip.on())) return;
        /* (2.1.3) a phone: nothing plays by itself. A category tapped put the focus on its first channel, and 0.8 s later
           that channel played at the top, its sound too, the page changing under the finger (12/12); a tap plays one */
        if (TV.PHONE || gridOn) return;
        previewTimer = setTimeout(function () { if (visible) playChannel(ch, rectNow()); }, 800);
    }
    function markPlaying() {
        if (root) root.classList.toggle("has-play", !!playing);
        if (!cards) return;
        for (var k in cards.cards) { var it = cards.items[k]; cards.cards[k].classList.toggle("is-playing", !!(playing && it && it.id === playing.id)); }
    }
    /* url: another address for the channel (timeshift: the helper's copy of it); more: callbacks of the caller too */
    /* (2.0) The last picture of the channels you watch, for their cards on Home (Recently Watched Channels): taken
       12 s after the picture comes, then every 90 s, and when you leave for another channel; kept for the last 30
       channels. Not in a Private Session. Android (and LG when the stream allows it): Samsung can't read its video. */
    var shotTimer = null, shotMem = {};
    TV.shots = {
        take: function (ch) {
            if (!ch || TV.privateSession || !TV.player.snapshot) return;
            TV.player.snapshot(function (img) { if (img) TV.shots.keep(ch.id, img); });
        },
        keep: function (id, img) {
            shotMem[id] = img;
            TV.idb.set("shot:" + id, { at: Date.now(), img: img });
            var ids = (TV.load("shotIds", []) || []).filter(function (x) { return x !== id; });
            ids.unshift(id);
            ids.slice(30).forEach(function (x) { TV.idb.del("shot:" + x); delete shotMem[x]; });
            TV.save("shotIds", ids.slice(0, 30));
        },
        get: function (id) {
            if (shotMem[id]) return Promise.resolve(shotMem[id]);
            if ((TV.load("shotIds", []) || []).indexOf(id) < 0) return Promise.resolve(null);
            return TV.idb.get("shot:" + id).then(function (x) { if (x && x.img) { shotMem[id] = x.img; return x.img; } return null; }, function () { return null; });
        }
    };
    /* (2.0) A backup channel (n°144): a channel that cuts out or does not start is taken over by the same channel
       (its key: name and language, and the same country) from another of your playlists, else another copy of it in
       the same one, the closest quality first (no 4K where it does not play). Each copy once, until you choose a
       channel again; a toast says it. */
    var backup = { tried: {} };
    function backupOf(ch) {
        var cat = D.catalog(), k = ch.key || "", kn = k.replace(/^[^:]*:/, ""), kl = k.replace(/:.*$/, "");
        if (!cat || kn.length < 2) return null;
        var S = TV.smart, r = S.qualityRank(ch.q), uhd = !TV.canUhd || TV.canUhd(), cc = D.catOf(ch).ctag || "", best = null, top = -1e9;
        cat.live.chans.forEach(function (x) {
            if (backup.tried[x.id]) return;
            // one playlist says the language ("FR| ARTE"), the other not ("Arte HD" under France): the same name in the same country
            var xk = x.key || "", loose = xk !== k;
            if (loose && (xk.replace(/^[^:]*:/, "") !== kn || (kl && xk.replace(/:.*$/, "")) || !cc)) return;
            var ct = D.catOf(x), q = S.qualityRank(x.q);
            if (loose && ct.ctag !== cc) return;
            if ((ct.adult && !TV.pref("showAdult")) || (q === 4 && !uhd)) return;
            if (cc && ct.ctag && ct.ctag !== cc) return;                // the same name in another country: another channel
            var score = (x.src !== ch.src ? 100 : 0) - Math.abs(q - r) * 2 - (q > r ? 1 : 0);
            if (score > top) { top = score; best = x; }
        });
        return best;
    }
    // (2.1) a channel started again (its backup, MPEG-TS for HLS): at the size its picture has now, not the one it began with
    function rectAgain(rect) { return TV.osd && TV.osd.isOpen() ? FULL : visible && boxed() && !(TV.multiview && TV.multiview.isOpen()) ? rectNow() : rect; }
    function takeOver(ch, rect, more) {
        var next = backupOf(ch);
        if (!next) return false;
        var s = next.src !== ch.src && D.sources().filter(function (x) { return x.id === next.src; })[0];
        TV.log("channel " + ch.name + " cut out: " + next.name + " " + (next.q || "") + " from " + (s ? s.name : "the same playlist") + " takes over");
        // (3.8.1) said once its picture is there: it was said for a copy that did not play either, then for the next one
        var first = more.first || ch.name, tell = s ? T("{name} cut out: the same channel from {source} takes over", { name: first, source: s.name }) : T("{name} cut out: another copy of it takes over", { name: first });
        // (a tick later: the player that failed has finished telling it before the next one starts)
        // (2.1) at the size the picture has now: full screen since (a phone's copy came back in the small picture of the page)
        setTimeout(function () {
            if (playing !== ch) return;
            playChannel(next, rectAgain(rect), null, { onError: more.onError, onTime: more.ts ? more.onTime0 : more.onTime, backup: true, waited: true, first: first, tell: tell });
        }, 0);
        return true;
    }
    // (3.8.1) this channel's copy to wait for: another of the same playlist, whose provider still counts the channel just left
    function wait4(ch) { var n = TV.player.stillCounted() && backupOf(ch); return !!n && n.src === ch.src; }
    var quiet = null;
    function playChannel(ch, rect, url, more) {
        if (!built) build();
        if (TV.audiofx) TV.audiofx.channel(ch);                       // (2.5) this channel's kept volume, before its sound starts
        if (playing && playing.id !== ch.id && TV.player.state() === "PLAYING") TV.shots.take(playing);
        playing = ch;
        markPlaying();
        wait.classList.remove("is-hidden");
        more = more || {};
        // (2.3) a channel playing without sound behind Sports' banner (more.quiet): in your recent channels once you watch it
        if (more.quiet) quiet = ch; else if (!more.backup) quiet = null;
        if (quiet !== ch && !ch.own) {
            D.pushRecent(ch.id);
            if (!TV.privateSession) TV.setPref("lastChannel", ch.id);
        }
        if (!more.backup) backup = { tried: {} };          // (a channel chosen by you: every copy of it may take over again)
        backup.tried[ch.id] = 1;
        // (Supporter) Your Channels: what is on now, opened at its minute (js/ownchannels.js); it asks again with more.own set
        if (ch.own && TV.own && !more.own) { TV.own.begin(ch, rect || FULL, function (r) { if (playing !== ch) return; more.own = r; playChannel(ch, rect, r.url, more); }, function () { wait.classList.add("is-hidden"); }); return; }
        var own = more.own || null;
        var addr = String(url || D.streamUrl(ch)), seen = false, srvTried = more.srvTried || {}, asked = false, waited = !!more.waited;
        /* (3.8.1) It doesn't start: is it the account? Its end is said at once, with its date, and nothing else is tried: every
           copy of the channel was, one after the other, "another copy takes over" each time, on an account that had ended */
        function askAccount() {
            if (asked || own || !D.accountEnded) return;
            asked = true;
            D.accountEnded(ch).then(function (no) {
                if (!no || playing !== ch || (seen && TV.player.state() === "PLAYING" && !TV.player.isBuffering())) return;
                if (more.onError && more.onError("HTTP 401") === true) return;
                TV.player.stop();
                playing = null; markPlaying();
                wait.classList.add("is-hidden");
                if (TV.osd.playing()) TV.osd.error(no, "", T("Ask your provider about it.")); else TV.toast(no + " " + T("Ask your provider about it."), true);
            });
        }
        /* (2.1.3) a playlist with backup servers: the same channel from the next one, before another copy of it */
        function fromBackup() {
            var again = playing === ch && D.urlAgain && D.urlAgain(ch, addr, srvTried);
            if (!again) return false;
            TV.toast(T("{name}: its server doesn't answer, a backup server is tried", { name: (D.sourceOf(ch) || {}).name || ch.name }), true);
            setTimeout(function () {
                if (playing !== ch) return;
                playChannel(ch, rectAgain(rect), again, { onError: more.onError, onTime: more.ts ? more.onTime0 : more.onTime, backup: true, waited: waited, srv: true, srvTried: srvTried, first: more.first, tell: more.tell });
            }, 0);
            return true;
        }
        /* An Xtream channel in HLS that never started (a provider without HLS): the same channel in MPEG-TS after two
           tries, not the player's five (20 s). When it plays, the account's channels go back to MPEG-TS, unless you
           chose HLS yourself in Settings. (2.4, #127) that playlist's channels only, on this screen: another playlist
           keeps its own format */
        function tryTs(later) {
            var src = D.sourceOf(ch);
            if (url || seen || !src || src.type !== "xtream" || !/\.m3u8(\?|$)/i.test(addr) || D.liveFormatOf(src).mine) return false;
            var go = function () {
                if (playing !== ch || seen) return;
                TV.log("channel " + ch.name + ": HLS failed, MPEG-TS tried");
                var back = false;
                playChannel(ch, rectAgain(rect), addr.replace(/\.m3u8(\?|$)/i, ".ts$1"), { onError: more.onError, backup: true, ts: true, waited: waited, onTime0: more.onTime, first: more.first, tell: more.tell, onTime: function (ms) {
                    if (!back && D.liveFormatOf(src).f === "m3u8") { D.setLiveFormatAuto(src, "ts"); TV.toast(T("HLS does not play with this provider: back to MPEG-TS"), true); }
                    back = true;
                    if (more.onTime) more.onTime(ms);
                } });
            };
            // from onReconnect: after the player has closed the stream that failed (js/player.js reconnect)
            if (later) setTimeout(go, 0); else go();
            return true;
        }
        // (2.4, #139) Samsung: the cushion this channel needs, and what tells it comes unevenly (timeshift's copy aside)
        var even = TV.TIZEN && (!url || more.ts || more.srv);
        TV.player.play(addr, playOpts = { shapeKey: "live:" + ch.id,
            live: !own, one: +((D.sourceOf(ch) || {}).account || {}).max === 1, waited: waited, src: ch.src, start: own ? own.start : 0, rect: rect || FULL,
            // (3.8.1, report 471) going back in a channel known to be 4K, whatever its name: in 4K mode at once (each press opened the picture twice)
            uhd: ch.q === "4K" || !!url && !own && TV.player.known4k(D.streamUrl(ch)),
            onEnded: own ? function () { TV.own.ended(ch, own); } : null,
            buf: even ? LIVE_BUF[bufLevel(ch)] : null,
            onHiccup: even ? function (why) { hiccup(ch, why, rect); } : null,
            onBuffering: function (b) { if (TV.osd.playing()) TV.osd.buffering(b); else wait.classList.toggle("is-hidden", !b); },
            onPlaying: function () { wait.classList.add("is-hidden"); if (TV.osd.playing()) TV.osd.buffering(false); if (own && !own.said) { own.said = 1; TV.own.started(ch, own); } },
            // the picture moves: no spinner left, in Live TV or full screen
            onTime: function (ms) { if (own) TV.own.time(ch, own); if (!seen && more.tell) TV.toast(more.tell, true); seen = true; if (!wait.classList.contains("is-hidden")) wait.classList.add("is-hidden"); if (TV.osd.playing()) TV.osd.buffering(false); if (even) hiccupFree(ch); if (more.onTime) more.onTime(ms); },
            onReconnect: function (n) {
                if (even && seen && hiccup(ch, "reconnect", rect)) return;
                askAccount();
                if (n >= 2 && n < 4 && !more.waited && wait4(ch)) { waited = true; if (TV.osd.playing()) TV.osd.buffering(true); else wait.classList.remove("is-hidden"); return; }          // (3.8.1)
                if (n >= 2 && tryTs(true)) return;
                if (n >= 2 && fromBackup()) return;
                if (n >= 2 && (!url || more.ts || more.srv) && playing === ch && takeOver(ch, rect, more)) return;           // (2.0) n°144
                if (TV.osd.playing()) TV.osd.buffering(true); else wait.classList.remove("is-hidden");
            },
            onError: function (e) {
                TV.log("channel " + ch.name + " failed: " + e);
                askAccount();
                if (own && TV.own.failed(ch, own, e)) return;
                if (more.onError && more.onError(e) === true) return;
                if (tryTs()) return;
                if (!/^HTTP 401/.test(String(e)) && fromBackup()) return;
                if ((!url || more.ts || more.srv) && playing === ch && takeOver(ch, rect, more)) return;      // (2.0) n°144
                wait.classList.add("is-hidden");
                // (2.1.2) no more "your provider still counts the video you just left" for a channel (js/player.js LEFT_DELAYS)
                // (2.1.3, #97) a computer without the decoder for this channel's format: said so (js/player.js codecInfo)
                var ck = TV.player.codecInfo && TV.player.codecInfo(e), hint = ck ? TV.osd.codecHint(ck) : undefined;
                /* (2.3) a browser: a provider's server that doesn't let a web page read its video (no CORS) looks like a
                   channel that never answers; said as such, with where it plays */
                if (!ck && TV.WEB && !seen && /^(HLS (manifest|level|frag)Load|TS (NetworkError|Exception)|video error [24]\b)/.test(String(e))) hint = T("Your provider may not let a web browser play its channels: try this one in the APL TV app, on your TV, phone or computer.");
                // (3.4, #221) a computer whose player never reached the server (js/player.js deskWhy)
                var net = TV.osd.netHint(e);
                if (net) hint = net;
                // (2.3) the provider's refusal said as it is: in use elsewhere, gone, its server's trouble
                var code = +((/^HTTP (\d{3})/.exec(String(e)) || [])[1] || 0);
                var msg = ck ? T("This channel can't play on a computer.")
                    : net ? T("This computer can't reach the video's server.")
                    // (2.4) only in 4K, and 4K is off on this screen since APL TV closed during one (js/player.js TV.noUhd)
                    : /^UHD_BLOCKED/.test(String(e)) ? T("This channel is only in 4K, and 4K is off on this screen since APL TV closed during a 4K picture. Settings > Playback turns it back on.")
                    : code === 401 ? T("Your provider refuses this channel: your subscription may have ended.")
                    : code === 403 ? T("Your provider refused this channel: your account may be in use on another screen, or its subscription may have ended.")
                    : code === 429 || code === 458 || code === 509 ? T("Too many screens are using your account right now: stop one of them, then try again.")
                    : code === 404 || code === 410 ? T("This channel is no longer at this address. Refresh the playlist in Settings > Playlists, or try again later.")
                    : code >= 500 ? T("Your provider's server has a problem with this channel right now. Try again later.")
                    : T("This channel is not available right now.");
                if (TV.osd.playing()) TV.osd.error(msg, String(e), hint);          // (in the corner too: it says it and closes)
                else TV.toast(hint ? msg + " " + hint : msg, true);
            }
        });
        var mine = TV.player.current();
        clearTimeout(shotTimer);
        shotTimer = setTimeout(function tick() {
            if (TV.player.current() !== mine || playing !== ch) return;
            if (seen && TV.player.state() === "PLAYING" && !TV.player.isBuffering()) TV.shots.take(ch);
            shotTimer = setTimeout(tick, 90000);
        }, 12000);
    }

    function fullScreen(ch, ctx, here) {
        if (!built) build();
        /* (2.4, #96) another player chosen in Settings (js/external.js): it takes the channel, and the one playing here
           stops (a provider's account often allows one connection). here: it couldn't, the channel plays here */
        if (!here && TV.external && TV.external.on() && !(TV.party && TV.party.active()) && !TV.multiview.isOpen() &&
            TV.external.live(ch, function () { fullScreen(ch, ctx, true); })) {
            if (playing && !TV.osd.playing()) { TV.player.stop(); playing = null; markPlaying(); }
            return;
        }
        // the same channel opened again after it was stopped (from Home, the Guide…): it starts again
        // (2.4.7) automatic timeshift: the player opens it itself, once full screen (js/osd.js tsAuto)
        var kept = TV.osd.tsAutoCan && TV.osd.tsAutoCan(ch);
        if (kept) { playing = ch; markPlaying(); }
        else if (!playing || playing.id !== ch.id || TV.player.state() === "NONE") playChannel(ch, FULL);
        else {
            TV.player.setRect(FULL);
            if (quiet === ch) { quiet = null; D.pushRecent(ch.id); if (!TV.privateSession) TV.setPref("lastChannel", ch.id); }      // (2.3)
        }
        if (!ctx) ctx = visible && cards.items.length ? cards.items : (D.isFav(ch.id) ? D.favChannels() : D.channelsIn(ch.cat));
        // (2.6) no picture yet: the page leaves at once for the player's loading sign (css/tv.css). It plays already: it fades off it
        document.body.classList.toggle("is-tuning", !wait.classList.contains("is-hidden"));
        TV.osd.live(ch, ctx, function onClose(last) {
            // (2.4) the corner closed with Stop (js/osd.js pipEnd): nothing plays any more, nothing is kept playing
            if (TV.player.state() === "NONE") { playing = null; markPlaying(); if (last) select(last.id); return; }
            // Back from full screen: the interface comes back over the same picture
            if (last) { playing = last; select(last.id); markPlaying(); }
            /* (2.1) back to the TV Guide it was opened from: the channel goes on behind the grid when the Guide keeps one
               (Keep the Channel in the Guide, or Automatic Preview). It stopped, and only Settings and back brought it (Reddit). */
            var toGuide = !visible && last && document.body.classList.contains("in-guide") && (TV.pref("guideKeep") || TV.pref("autoPreview"));
            if (toGuide) { TV.player.setRect(FULL); if (TV.views.guide && TV.views.guide.playing) TV.views.guide.playing(last.id); }
            // (2.4.9, #177) or the channel stops with the player, picture and sound, if you asked so (Keep Playing in the Channel List)
            else if (!visible || TV.pref("liveKeep") === false) { TV.player.stop(); playing = null; markPlaying(); }
            else if (boxed()) TV.player.setRect(rectNow());
        }, function onZap(c) { playing = c; });
        if (kept && !TV.osd.tsAuto(ch)) playChannel(ch, FULL);
    }
    function select(id) {
        for (var i = 0; i < cards.items.length; i++) if (cards.items[i].id === id) { cards.focus(i, true); showInfo(cards.items[i]); return; }
    }
    /* Every category in a list: its first chip, and (2.4) the CH LIST key from anywhere (js/app.js "categories") */
    function chooseCategory() {
        pickCategory(TV.pref("liveCat"), function (c) {
            for (var i = 0; i < cats.length; i++) if (cats[i].id === c.id) { catIndex = i; break; }
            loadCategory();
            zone = cards.items.length ? "cards" : "chips"; cards.setActive(zone === "cards"); paintChips();
        }, cats.filter(function (x) { return x.id === "fav" || x.id === "recent" || x.id === "all" || x.mine || isPinned(x); }));
    }
    /* (2.4) PRE-CH outside the player (js/app.js "previous-channel", the mail of a user): the channel played before the
       one playing now (in Live TV's window, the Guide's), or the last one watched when nothing plays, full screen. The
       player has its own (js/osd.js recall). Two versions of one channel count as one. */
    function recall() {
        var now = playing && TV.player.state() !== "NONE" ? playing : null, list = D.recentChannels(), prev = null;
        function same(a, b) { return a.id === b.id || (!!a.key && a.key === b.key && a.cat === b.cat) || !!(b.variants && b.variants.some(function (v) { return v.id === a.id; })); }
        for (var i = 0; i < list.length && !prev; i++) if (!now || !same(list[i], now)) prev = list[i];
        if (!prev) { TV.sound.edge(); TV.toast(T("No channel before this one yet")); return true; }
        TV.sound.select();
        TV.log("previous channel: " + prev.name);
        fullScreen(prev);
        return true;
    }

    /* ---------- menus ---------- */
    /* A channel renamed from its menu ("": the provider's name again): the chips, the cards and the header follow */
    function renamed(ch, v) {
        var id = ch.id, had = !!ch.orig;
        if (!v && !had) return;
        D.renameChannel(ch.variants ? ch.variants.map(function (x) { return x.id; }) : id, v);
        var now = D.channel(id);
        TV.toast(now && now.orig ? T("Now “{name}”", { name: now.name }) : T("The provider's name is back"));
        cats = categories(); buildChips(); paintChips(); loadCategory(id);
        if (TV.pushShelf) TV.pushShelf();                    // APL Launcher's Last Channel and channel row
    }
    /* (Reddit) A channel's logo changed from its menu ("": the provider's again): the cards follow */
    function logoSet(ch, url) {
        D.setChannelLogo(ch.variants ? ch.variants.map(function (x) { return x.id; }) : ch.id, url);
        TV.toast(url ? T("New logo for “{name}”", { name: ch.name }) : T("The provider's logo is back"));
        cats = categories(); buildChips(); paintChips(); loadCategory(ch.id);
        if (TV.pushShelf) TV.pushShelf();
    }
    /* (2.4.2, #151) Change Logo: found by a name (the public guides' logos, your playlists' other channels), or an
       image's address typed */
    function logoMenu(ch) {
        function byAddress() {
            TV.prompt({ title: T("Change Logo"), message: T("The address of an image (PNG or JPEG) to show for this channel."),
                value: ch.ologo !== undefined ? ch.logo : "", placeholder: "https://…", url: true, onDone: function (v) {
                    if (!/^https?:\/\/\S{3,500}$/i.test(v)) { TV.toast(T("This isn't an image address")); return; }
                    logoSet(ch, v);
                } });
        }
        if (!TV.epg.findLogos) { byAddress(); return; }
        TV.menu(T("Change Logo"), [
            { label: T("Search by Name"), icon: "search", sub: T("The logos of the public TV guides and of your playlists"), run: function () {
                TV.prompt({ title: T("Search by Name"), value: ch.name, onDone: function (q) { q = String(q || "").trim(); if (q) logoFind(ch, q); } });
            } },
            // (2.4.7, Reddit) your own packs (js/logopack.js): the ones named as the channel, or any other name typed
            TV.logoPacks && TV.logoPacks.list().length ? { label: T("Your Logo Packs"), icon: "grid", sub: TV.logoPacks.list().map(function (p) { return TV.logoPacks.nameOf(p.url); }).join(", "), run: function () { logoPack(ch, ch.name); } } : null,
            { label: T("Enter an Address"), icon: "link", run: byAddress }
        ].filter(Boolean));
    }
    /* The logos of your packs for a name; none, or not the right ones: another name */
    function logoPack(ch, q) {
        TV.toast(T("Searching…"));
        function other() { TV.prompt({ title: T("Search by Name"), value: q, onDone: function (v) { v = String(v || "").trim(); if (v) logoPack(ch, v); } }); }
        // the channel's name as it is, then without its quality and country ("UK: BBC One FHD")
        var names = [q].concat(ch.name === q ? [String(ch.cname || "").trim()] : []).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
        TV.logoPacks.find(names[0], 48).then(function (l) { return l.length || !names[1] ? l : TV.logoPacks.find(names[1], 48); }).then(function (l) {
            if (!l.length) { TV.toast(T("No logo found for “{name}”", { name: q })); other(); return; }
            TV.menu(T("Logos for “{name}”", { name: q }), [{ label: T("Another Name"), icon: "search", run: other }].concat(l.map(function (x, i) {
                return { label: x.label, sub: x.sub, img: x.url, check: x.url === ch.logo, focus: i === 0, run: function () { logoSet(ch, x.url); } };
            })));
        });
    }
    function hostOf(u) { var m = /^https?:\/\/([^\/?#:]+)/i.exec(u || ""); return m ? m[1].replace(/^www\./, "") : ""; }
    function logoFind(ch, q) {
        TV.toast(T("Searching…"));
        var S = TV.smart, words = S.fold(q).split(/\s+/).filter(Boolean), mine = [], seen = {}, cat = D.catalog();
        // the same channel in your playlists with a logo (another category, another playlist)
        (cat ? cat.live.chans : []).forEach(function (c) {
            if (mine.length >= 12 || c.id === ch.id) return;
            var u = c.logo, f;
            if (!u || !/^https?:\/\//i.test(u) || seen[u]) return;
            f = S.fold(c.name);
            for (var i = 0; i < words.length; i++) if (f.indexOf(words[i]) < 0) return;
            var s = D.sourceOf(c);
            seen[u] = 1;
            mine.push({ url: u, label: c.name, sub: s && s.name ? T("From your playlist {name}", { name: s.name }) : T("From your playlist") });
        });
        TV.epg.findLogos(ch, q).then(function (found) {
            var list = [];
            found.forEach(function (x) {
                if (seen[x.url]) return;
                seen[x.url] = 1;
                list.push({ url: x.url, label: x.ccs.map(TV.epg.countryName).join(", "), sub: T("From the public TV guides") + "  ·  " + hostOf(x.url) });
            });
            list = list.concat(mine).slice(0, 24);
            // only the logos this screen shows (a dead address is left out), 8 s at most
            return new Promise(function (res) {
                var left = list.length, ok = [], t = setTimeout(function () { res(ok); }, 8000);
                if (!left) { clearTimeout(t); res(ok); return; }
                list.forEach(function (x, i) {
                    TV.loadLogo(x.url, function (a) { if (a) ok[i] = x; if (--left === 0) { clearTimeout(t); res(ok); } });
                });
            });
        }).then(function (ok) {
            ok = ok.filter(Boolean);
            if (!ok.length) { TV.toast(T("No logo found for “{name}”", { name: q })); return; }
            TV.menu(T("Logos for “{name}”", { name: q }), ok.map(function (x) {
                return { label: x.label, sub: x.sub, img: x.url, check: x.url === ch.logo, run: function () { logoSet(ch, x.url); } };
            }));
        });
    }
    function channelMenu(ch) {
        if (ch.own && TV.own) {
            // (#206) in Favorites: moved like the others
            var here = cards.items || [], k = here.indexOf(ch), mv = cats[catIndex] && cats[catIndex].id === "fav" && TV.pref("chanOrder") !== "az"
                ? TV.moveItems(k, here.length, function (d) { if (D.moveFav(ch.id, d)) loadCategory(ch.id); }, "chevron") : null;
            TV.own.menu(ch, { move: mv, after: function () { cats = categories(); buildChips(); paintChips(); loadCategory(); }, back: function () { fullScreen(ch); } });
            return;
        }
        TV.menu(TV.chTitle(ch), function () { return channelItems(ch); }); }
    // (2.4.9, #174) made again after each Move Up or Move Down: the menu stays open on it
    function channelItems(ch) {
        var at = -1, shown = cards.items || [];
        shown.forEach(function (x, k) { if (x.id === ch.id) at = k; });
        var fav = D.isFav(D.favKey(ch)), inFav = cats[catIndex] && cats[catIndex].id === "fav";
        var items = [
            { label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () {
                var on = D.toggleFavOf(ch);
                TV.toast(on ? T("“{name}” added to Favorites", { name: ch.name }) : T("“{name}” removed from Favorites", { name: ch.name }));
                cats = categories(); buildChips(); paintChips();
                if (inFav) loadCategory(); else { cards.refresh(); showInfo(cards.current()); }
            } },
            { label: T("Full Screen"), icon: "tv", run: function () { fullScreen(ch); } }
        ].concat(TV.multiview.items(ch)).concat(TV.rec ? TV.rec.items(ch, null) : []);      // (2.0, #80) record it
        // (2.3) a phone: this channel on the TV (js/remote.js)
        var toTv = TV.remote && TV.remote.item({ ch: ch });
        if (toTv) items.splice(1, 0, toTv);
        items.splice(1, 0, { label: T("Add to a Group"), icon: "plus", run: function () { groupMenu(ch); } },
                              { label: T("TV Guide for This Channel"), icon: "list", run: function () { guideMenu(ch); } },
                              // your own name for it, everywhere (issue #6); the provider's typed back: no name of yours
                              { label: T("Rename"), icon: "pencil", run: function () {
                                  TV.prompt({ title: T("Rename"), value: ch.name, placeholder: ch.orig || ch.name, onDone: function (v) {
                                      renamed(ch, v === (ch.orig || ch.name) ? "" : v);
                                  } });
                              } });
        // (Reddit) your own logo for it: an image's address (http or https); the provider's back from the same menu
        // (2.4.2, #151) or one found by its name (logoMenu)
        items.splice(4, 0, { label: T("Change Logo"), icon: "link", run: function () { logoMenu(ch); } });
        if (ch.ologo !== undefined) items.splice(5, 0, { label: T("Provider's Logo"), icon: "restart", run: function () { logoSet(ch, ""); } });
        if (ch.orig) items.splice(4, 0, { label: T("Provider's Name: {name}", { name: ch.orig }), icon: "restart", run: function () { renamed(ch, ""); } });
        // (2.3) js/friends.js: this channel with friends, each on the same channel of their own playlists
        if (TV.friends && TV.friends.canInvite()) items.splice(2, 0, { label: T("Watch With a Friend"), icon: "friends", run: function () { TV.friends.inviteChannel(ch); } });
        var az = TV.pref("chanOrder") === "az";            // A to Z: no order of yours to change
        if (inFav && fav && !az) {
            items = items.concat(TV.moveItems(at, shown.length, function (d) { if (D.moveFav(ch.id, d)) loadCategory(ch.id); }, "chevron"));
        }
        var curCat = cats[catIndex];
        if (curCat && curCat.mine) {
            var gid = curCat.id.replace(/^grp:/, "");
            items.push({ label: T("Remove from “{group}”", { group: curCat.name }), icon: "trash", run: function () { D.toggleChanGroup(gid, ch.id); afterGroups(); } });
            if (!az) {
                items = items.concat(TV.moveItems(at, shown.length, function (d) { if (D.moveInChanGroup(gid, ch.id, d)) loadCategory(ch.id); }, "chevron"));
            }
        }
        // hidden: the card goes, the next one takes its place (in Favorites or a group of yours it stays, with Show Again)
        items.push(TV.channelHideItem(ch, function () {
            var list = cards.items, i = list.indexOf(ch), next = list[i + 1] || list[i - 1];
            cats = categories(); buildChips(); paintChips();
            loadCategory(inFav || (curCat && curCat.mine) ? ch.id : next && next.id);
        }));
        if (ch.variants && ch.variants.length > 1) items.push({ label: T("Quality"), icon: "quality", run: function () {
            TV.menu(T("Quality"), ch.variants.map(function (v) {
                return { label: (v.q || T("Standard")) + "  ·  " + (v.raw || v.name), check: playing && playing.id === v.id, run: function () { fullScreen(v); } };
            }));
        } });
        return items;
    }
    /* The channel's TV guide: automatic, a channel of the provider's guide, or another channel's programmes */
    function guideMenu(ch) {
        var cur = TV.epg.chosen(ch), S = TV.smart;
        function done(msg) { TV.toast(msg); if (cards) { cards.refresh(); showInfo(cards.current()); } }
        var items = [{ label: T("Automatic"), check: !cur, run: function () { TV.epg.setChannelGuide(ch, null); done(T("TV guide: automatic")); } }];
        if (TV.epg.hasGuideList()) items.push({ label: T("Find It in the Guide"), icon: "search", check: !!(cur && cur.id), run: function () {
            TV.prompt({ title: T("Find It in the Guide"), value: ch.name, onDone: function (q) {
                var found = TV.epg.guideSearch(q);
                if (!found.length) { TV.toast(T("Nothing in the guide for “{q}”", { q: q })); return; }
                TV.menu(T("TV Guide for This Channel"), found.map(function (g) {
                    // (2.4.2, #151) which guide it is in (its playlist, the guide's site): the same name in several guides
                    return { label: g.name + (g.name !== g.id ? "  ·  " + g.id : ""), sub: TV.epg.guideFrom ? TV.epg.guideFrom(g.src) : "", check: !!(cur && cur.id === g.id && (cur.src || ch.src) === g.src), run: function () {
                        TV.epg.setChannelGuide(ch, { src: g.src, id: g.id });
                        TV.toast(T("Updating the TV guide…"));
                        TV.epg.loadAll(true).then(function () { done(T("TV guide updated")); });
                    } };
                }));
            } });
        } });
        items.push({ label: T("Same as Another Channel"), icon: "tv", check: !!(cur && cur.ch), run: function () {
            // channels with programmes whose name looks like this one (the HD version of a 4K channel…)
            var me = S.fold(ch.name).replace(/\b(uhd|fhd|hd|sd|4k|hevc|backup|raw)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim(), first = me.split(" ")[0] || me, list = [];
            (D.catalog() ? D.catalog().live.chans : []).forEach(function (c) {
                if (c.id === ch.id || list.length >= 200 || !TV.epg.has(c)) return;
                var f = S.fold(c.name);
                if (first && f.indexOf(first) >= 0) list.push(c);
            });
            list.sort(function (a, b) { return Math.abs(a.name.length - ch.name.length) - Math.abs(b.name.length - ch.name.length); });
            if (!list.length) { TV.toast(T("No channel with a guide has a name like this one.")); return; }
            TV.menu(T("Same as Another Channel"), list.slice(0, 40).map(function (c) {
                var p = TV.epg.now(c);
                return { label: c.name + (p && p.cur ? "  ·  " + p.cur[2] : ""), check: !!(cur && cur.ch === c.id), run: function () { TV.epg.setChannelGuide(ch, { ch: c.id }); done(T("TV guide: the one of {name}", { name: c.name })); } };
            }));
        } });
        // (2.3) its guide an hour or more off: moved for this channel (over its playlist's own setting)
        var sh = TV.epg.guideShift(ch);
        items.push({ label: T("Guide Time Shift"), icon: "calendar", sub: sh === null ? T("Automatic") : TV.shiftLabel(sh), run: function () {
            var list = [{ label: T("Automatic"), sub: T("The playlist's setting"), check: sh === null, run: function () { TV.epg.setGuideShift(ch, null); done(T("Guide time shift: automatic")); } }];
            [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].forEach(function (h) {
                list.push({ label: TV.shiftLabel(h), check: sh === h, run: function () { TV.epg.setGuideShift(ch, h); done(T("Guide time shift: {h}", { h: TV.shiftLabel(h) })); } });
            });
            TV.menu(T("Guide Time Shift"), list);
        } });
        TV.menu(T("TV Guide for This Channel"), items);
    }
    /* Your groups: add the channel to one, or to a new one */
    function groupMenu(ch) {
        var items = D.chanGroups().map(function (g) {
            var on = D.posInGroup(g.ids, ch.id) >= 0;
            return { label: g.name, check: on, run: function () {
                var now = D.toggleChanGroup(g.id, ch.id);
                TV.toast(now ? T("“{name}” added to {group}", { name: ch.name, group: g.name }) : T("“{name}” removed from {group}", { name: ch.name, group: g.name }));
                afterGroups(ch.id);
            } };
        });
        items.push({ label: T("New Group"), icon: "plus", run: function () {
            TV.prompt({ title: T("New Group"), placeholder: T("Sport, Kids, News…"), onDone: function (v) {
                var id = D.addChanGroup(v);
                D.toggleChanGroup(id, ch.id);
                TV.toast(T("“{name}” added to {group}", { name: ch.name, group: v }));
                afterGroups(ch.id);
            } });
        } });
        TV.menu(T("Add to a Group"), items);
    }
    /* (#206) OK held on a category: Live TV always opens on it, or on the last one used again */
    function startItem(c) {
        var on = TV.pref("liveStart") === c.id;
        return [{ label: on ? T("Open Live TV on the Last Category Used") : T("Always Open Live TV Here"), icon: "tv", run: function (done) {
            TV.setPref("liveStart", on ? "" : c.id);
            TV.toast(on ? T("Live TV opens on the last category used") : T("Live TV opens on “{name}”", { name: c.name })); done();
        } }];
    }
    function pinItem(c) {
        return [{ label: isPinned(c) ? T("Unpin") : T("Pin to the Front"), icon: "pin", run: function (done) {
            var on = !isPinned(c);
            setPinned(c, on);
            TV.toast(on ? T("“{name}” is pinned to the front", { name: c.name }) : T("“{name}” is no longer pinned", { name: c.name }));
            done();
        } }];
    }
    /* (2.2.1, asked by mail) OK held on a category: all its channels in Favorites at once, or out again */
    function catFavItem(c) {
        var ids = D.channelsIn(c.id).map(function (x) { return x.id; });
        if (!ids.length) return [];
        var out = ids.filter(function (id) { return !D.isFav(id); }), missing = out.length;
        // (2.4) one channel: said as one ("Add All 1 Channels to Favorites", "1 channels added")
        var one = function (id) { var c = ids.length === 1 || missing === 1 ? D.channel(id) : null; return c && c.name ? c : null; };
        if (!missing) return [{ label: ids.length === 1 ? T("Remove from Favorites") : T("Remove All from Favorites"), icon: "starLine", run: function (done) {
            var n = D.setFavs(ids, false), c = ids.length === 1 && one(ids[0]);
            TV.toast(c ? T("“{name}” removed from Favorites", { name: c.name }) : T("{n} channels removed from Favorites", { n: n })); done();
        } }];
        return [{ label: missing === 1 ? T("Add to Favorites") : T("Add All {n} Channels to Favorites", { n: missing }), icon: "star", run: function (done) {
            var n = D.setFavs(ids, true), c = missing === 1 && one(out[0]);
            TV.toast(c ? T("“{name}” added to Favorites", { name: c.name }) : T("{n} channels added to Favorites", { n: n })); done();
        } }];
    }
    function groupChipMenu(c) {
        var gid = c.id.replace(/^grp:/, ""), st = startItem(c)[0];
        TV.menu(c.name, [
            { label: st.label, icon: st.icon, run: function () { st.run(function () {}); } },
            { label: T("Rename"), icon: "keyboard", run: function () { TV.prompt({ title: T("Rename"), value: c.name, onDone: function (v) { D.renameChanGroup(gid, v); afterGroups(); } }); } },
            { label: T("Delete the Group"), icon: "trash", danger: true, run: function () {
                TV.alert({ title: T("Delete “{group}”?", { group: c.name }), message: T("Its channels stay in their categories."), buttons: [
                    { label: T("Cancel") }, { label: T("Delete"), danger: true, run: function () { D.deleteChanGroup(gid); afterGroups(); } }] });
            } }
        ]);
    }
    function afterGroups(keepId) {
        var cur = cats[catIndex] && cats[catIndex].id;
        cats = categories();
        var found = -1;
        for (var i = 0; i < cats.length; i++) if (cats[i].id === cur) { found = i; break; }
        if (found < 0) { catIndex = Math.min(catIndex, cats.length - 1); buildChips(); paintChips(); loadCategory(); return; }
        catIndex = found; buildChips(); paintChips();
        if (String(cur).indexOf("grp:") === 0) loadCategory(keepId); else { cards.refresh(); showInfo(cards.current()); }
    }
    /* A typed number: the channel with it in the playlist being watched first (two playlists both have a 3), then in any.
       Only one the lists show: the number of an adult channel or of a hidden one opened it, on a kids profile too */
    function findNumber(n, src) {
        var cat = D.catalog(), l = cat ? cat.live.chans : [], any = null;
        for (var i = 0; i < l.length; i++) if (l[i].num === n && listed(l[i])) { if (!src || l[i].src === src) return l[i]; any = any || l[i]; }
        return any;
    }
    // a hidden channel stays in your Favorites and your own groups: you put it there (js/data.js channelsIn)
    function listed(ch) {
        if (D.catOf(ch).adult && !TV.pref("showAdult")) return false;
        if (!D.isHidden(ch)) return true;
        return !TV.profiles.isKid() && (D.isFav(ch.id) || D.chanGroups().some(function (g) { return D.posInGroup(g.ids, ch.id) >= 0; }));
    }

    /* ---------- the screen ---------- */
    var view = {
        show: function () {
            TV.bg("");                    // (3.1) the picture of Home's last title stayed behind the channels
            if (TV.WIDE) rectNow();                      // the picture's width for this screen (css --lvw)
            if (!built) build();
            visible = true;
            document.body.classList.add("in-live");
            layCol(); layGrid();
            cats = categories();
            if (!col) buildChips();
            // (#206) the category you chose to open Live TV on, while it is there and nothing plays; else the last one used
            var want = TV.pref("liveStart"), there = want && !playing && (want !== "fav" || D.favIds().length) && cats.some(function (c) { return c.id === want; });
            if (!there) want = TV.pref("liveCat");
            if (want === "fav" && !D.favIds().length) want = null;
            /* after Categories: Favorites, or your first category. (2.5) Never Your Channels by itself: Live TV opened for the
               first time started on a movie, not on a channel of the playlist */
            for (catIndex = 4; cats[catIndex] && cats[catIndex].own;) catIndex++;
            catIndex = D.favIds().length ? 1 : Math.min(catIndex, cats.length - 1);
            for (var i = 0; i < cats.length; i++) if (cats[i].id === want) { catIndex = i; break; }
            zone = "cards";
            if (col) buildChips();
            paintChips();
            if (shapeCards()) cards.refresh();
            loadCategory(TV.pref("lastChannel"));
            this.blur();
        },
        hide: function (next) {
            visible = false;
            clearTimeout(previewTimer);
            document.body.classList.remove("in-live");
            // To the TV Guide: the channel goes on behind it, without stopping (js/guide.js takes it over)
            if (next === "guide" && current()) return;
            if (!TV.osd.playing() && !TV.multiview.isOpen()) { TV.player.stop(); playing = null; markPlaying(); }     // (a channel in the corner goes on)
        },
        enter: function () { lens = false; zone = cards.items.length ? "cards" : "chips"; cards.setActive(zone === "cards"); paintChips(); schedulePreview(cards.current()); },
        blur: function () { cards.setActive(false); paintChips(); },
        /* (2.1.2) a tap (js/touch.js byTile): the focus straight to the category or the channel it touches. It walked
           there with the arrows, one channel at a time up the list, at most 60: from a channel far down, a tap on a
           category did nothing, and it took several taps (an iPhone); each channel on the way was also asked for */
        pointAt: function (el) {
            if (!built) return false;
            if (col && col.over(el)) { zone = "chips"; cards.setActive(false); return true; }
            for (var i = 0; !col && i < chipEls.length; i++) if (chipEls[i] && chipEls[i].contains(el)) {
                if (zone !== "chips" || catIndex !== i) { clearTimeout(chipTimer); zone = "chips"; catIndex = i; cards.setActive(false); paintChips(); }
                return true;
            }
            if (!cardsBox.contains(el)) return false;
            var at = -1;
            for (var k in cards.cards) if (cards.cards[k] && cards.cards[k].contains(el)) { at = +k; break; }
            if (at < 0) return false;
            if (zone !== "cards") { zone = "cards"; cards.setActive(true); paintChips(); }
            if (at !== cards.index) cards.focus(at);
            return true;
        },
        key: function (code) {
            var K = TV.KEY, d = TV.digit(code);
            if (d >= 0) { TV.osd.number(d, function (num) { var at = cards && cards.current && cards.current(), ch = findNumber(num, at && at.src); if (ch) { select(ch.id); fullScreen(ch); } else TV.toast(T("No channel {n}", { n: num })); }); return true; }
            if (code === K.CH_UP || code === K.CH_DOWN) { lens = false; zone = "cards"; cards.setActive(true); paintChips(); if (!cards.move(code === K.CH_UP ? -1 : 1)) TV.sound.edge(); return true; }
            if (zone === "chips" && col) { var done = col.key(code); return done === null ? false : done; }
            if (zone === "chips") {
                if (code === K.LEFT || code === K.RIGHT) {
                    if (lens) { if (code === K.LEFT) TV.sound.edge(); else { lens = false; TV.sound.tick(); paintChips(); } return true; }
                    var n = catIndex + (code === K.LEFT ? -1 : 1);
                    if (n < 0 && lensEl) { lens = true; clearTimeout(chipTimer); TV.sound.tick(); paintChips(); return true; }
                    if (n < 0 || n >= cats.length) { TV.sound.edge(); return true; }
                    catIndex = n; TV.sound.tick(); paintChips();
                    clearTimeout(chipTimer);
                    chipTimer = setTimeout(function () { loadCategory(); }, 380);
                    return true;
                }
                if (code === K.DOWN) { if (cards.items.length) { lens = false; zone = "cards"; cards.setActive(true); paintChips(); TV.sound.tick(); } else TV.sound.edge(); return true; }
                if (code === K.UP) return false;
                return true;
            }
            if (gridOn && (code === K.UP || code === K.DOWN || code === K.LEFT || code === K.RIGHT)) {
                if (cards.move(code === K.UP ? "up" : code === K.DOWN ? "down" : code === K.LEFT ? "left" : "right")) return true;
                if (code === K.LEFT && col) toCol();
                else if (code === K.UP) { if (col) return false; zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); }
                else TV.sound.edge();
                return true;
            }
            if (cards.vert && (code === K.UP || code === K.DOWN || code === K.LEFT || code === K.RIGHT)) {     // the channels one under the other
                if (code === K.DOWN) { if (!cards.move(1)) TV.sound.edge(); return true; }
                if (code === K.LEFT && col) { toCol(); return true; }
                if (code === K.UP && !cards.index && listOn && col) return false;          // to the tabs, as from the row
                if (code === K.UP) { if (!cards.move(-1)) { zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); } return true; }
                TV.sound.edge(); return true;
            }
            switch (code) {
                case K.LEFT: if (!cards.move(-1)) { if (col) toCol(); else TV.sound.edge(); } return true;
                case K.RIGHT: if (!cards.move(1)) TV.sound.edge(); return true;
                case K.UP: if (col) return false; zone = "chips"; cards.setActive(false); paintChips(); TV.sound.tick(); return true;
                case K.DOWN: TV.sound.edge(); return true;
                case K.PLAY: case K.PLAYPAUSE: if (cards.current()) fullScreen(cards.current()); return true;
            }
            return false;
        },
        ok: function () {
            if (zone === "chips" && col) { col.ok(); return; }
            if (zone === "chips" && lens) { TV.openSearch(); return; }
            if (zone === "chips" && cats[catIndex] && cats[catIndex].id === "pick") { chooseCategory(); return; }
            if (zone === "chips") { clearTimeout(chipTimer); loadCategory(); if (cards.items.length) { zone = "cards"; cards.setActive(true); paintChips(); } return; }
            var ch = cards.current();
            // (iPhone 08/12) upright: a channel plays first in the picture at the top, as phone apps do; the same one again: full screen
            if (ch && (TV.PORTRAIT || (listOn && TV.TOUCH)) && !(playing && playing.id === ch.id && TV.player.state() !== "NONE")) { clearTimeout(previewTimer); playChannel(ch, rectNow()); return; }
            if (ch) fullScreen(ch);
        },
        canHold: function () { if (zone === "chips" && col) { var x = col.item(); return !!x && !x.act; } return zone === "cards" ? !!cards.current() : zone === "chips" && !lens && !!(cats[catIndex] && cats[catIndex].id !== "pick"); },          // (#206) Favorites, Recent and All Channels too: OK held on them opened nothing
        longOk: function () {
            if (zone === "chips" && col) { var x = col.item(); if (!x || x.act) return; col.now(); }
            if (zone === "chips" && !lens && cats[catIndex] && cats[catIndex].mine) { groupChipMenu(cats[catIndex]); return; }
            if (zone === "chips" && !lens && cats[catIndex] && cats[catIndex].own) { TV.own.manage(function () { afterGroups(); }); return; }
            if (zone === "chips" && !lens) {                 // OK held on a category: pin it to the front (#48), hide it, or its whole country
                var hc = cats[catIndex];
                // (#206) Favorites, Recent, All Channels: only where Live TV opens
                if (hc && !hc.kind) { if (hc.id !== "pick") TV.menu(hc.name, startItem(hc).map(function (x) { return { label: x.label, icon: x.icon, run: function () { x.run(function () {}); } }; })); return; }
                TV.categoryMenu(hc, function () {
                    var keep = hc && hc.id;
                    cats = categories();
                    catIndex = Math.min(catIndex, cats.length - 1);
                    for (var i = 0; i < cats.length; i++) if (cats[i].id === keep) { catIndex = i; break; }
                    buildChips(); paintChips(); loadCategory();
                }, startItem(hc).concat(pinItem(hc), catFavItem(hc)));
                return;
            }
            var ch = cards.current(); if (ch) channelMenu(ch);
        },
        refresh: function () {
            if (!visible || TV.osd.isOpen() || TV.multiview.isOpen() || !cards) return;
            TV.uncalm(refreshJob);
            refreshJob = TV.calm(function () {
                if (!visible || TV.osd.isOpen() || TV.multiview.isOpen()) return;
                if (TV.mark) TV.mark("refresh");
                for (var k in cards.cards) if (cards.cards[k]._update) cards.cards[k]._update();
                wantPics();
                if (infoFor === cards.current()) showInfo(cards.current());
            }, 500);
        },
        /* Back (#47, as in TiviMate): deep in a list, to its first channel; there, to All Channels; then out as before */
        backHandled: function () {
            if (col) { if (zone === "chips") return false; toCol(); return true; }          // (3.6) from the channels to the column, from there out
            if (zone === "chips") { zone = "cards"; cards.setActive(true); paintChips(); return true; }
            if (cards.items.length && cards.index > 0) { cards.focus(0); TV.sound.tick(); return true; }
            var all = -1;
            for (var i = 0; i < cats.length; i++) if (cats[i].id === "all") { all = i; break; }
            if (all >= 0 && catIndex !== all) {
                catIndex = all; clearTimeout(chipTimer); paintChips(); loadCategory();
                zone = cards.items.length ? "cards" : "chips"; cards.setActive(zone === "cards"); paintChips(); TV.sound.tick();
                return true;
            }
            return false;
        },
        playChannel: function (ch) { fullScreen(ch); }
    };

    TV.epg.onUpdate(function () { view.refresh(); });
    setInterval(function () { view.refresh(); }, 60000);
    TV.views = TV.views || {};
    /* (3.8.1) the picture under the page's top. After full screen on a phone the top came back once the picture was placed: it
       stayed 112 too high, under the switch (js/app.js headMoved calls this) */
    function place() { if (visible && playing && !TV.osd.isOpen() && !(TV.multiview && TV.multiview.isOpen())) TV.player.setRect(rectNow()); }
    view.relayout = place;
    TV.views.live = view;
    /* ---------- the provider's replay (catch-up): a past programme played from the provider's archive ----------
       Only for the channels the provider marks (Xtream's tv_archive, an M3U's catchup-days or catchup), within their
       days. Xtream: /timeshift/user/pass/{minutes}/{YYYY-MM-DD:HH-MM}/{id}.ts, in the server's own time. An M3U: its
       catchup type (default with catchup-source and its {utc} {start} {duration}… marks, append, shift, xc,
       flussonic), else an Xtream-like address guessed from the channel's (issue #10). */
    function pad2(n) { return (n < 10 ? "0" : "") + n; }
    function localOff(ms) { return -new Date(ms || Date.now()).getTimezoneOffset() * 60000; }
    function stamp(ms, off) { var d = new Date(ms + off); return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + ":" + pad2(d.getUTCHours()) + "-" + pad2(d.getUTCMinutes()); }
    function fill(tpl, start, end) {
        var now = Date.now(), sec = Math.floor(start / 1000), esec = Math.floor(end / 1000), dur = Math.max(60, esec - sec), d = new Date(start), e = new Date(end);
        function fmt(dt, f) {
            return f.replace(/Y/g, dt.getFullYear()).replace(/m/g, pad2(dt.getMonth() + 1)).replace(/d/g, pad2(dt.getDate()))
                    .replace(/H/g, pad2(dt.getHours())).replace(/M/g, pad2(dt.getMinutes())).replace(/S/g, pad2(dt.getSeconds()));
        }
        return String(tpl)
            .replace(/\{(utc|start|utcend|end):([^}]+)\}/g, function (x, k, f) { return fmt(/end/.test(k) ? e : d, f); })
            .replace(/\$\{start\}|\{utc\}|\{start\}/g, sec).replace(/\$\{end\}|\{utcend\}|\{end\}/g, esec)
            .replace(/\$\{now\}|\$\{timestamp\}|\{lutc\}|\{now\}/g, Math.floor(now / 1000))
            .replace(/\{duration:(\d+)\}/g, function (x, k) { return Math.round(dur / (+k || 1)); }).replace(/\$\{duration\}|\{duration\}/g, dur)
            .replace(/\{offset:(\d+)\}/g, function (x, k) { return Math.round((now / 1000 - sec) / (+k || 1)); }).replace(/\$\{offset\}|\{offset\}/g, Math.round(now / 1000 - sec))
            .replace(/\{Y\}/g, d.getFullYear()).replace(/\{m\}/g, pad2(d.getMonth() + 1)).replace(/\{d\}/g, pad2(d.getDate()))
            .replace(/\{H\}/g, pad2(d.getHours())).replace(/\{M\}/g, pad2(d.getMinutes())).replace(/\{S\}/g, pad2(d.getSeconds()));
    }
    /* An Xtream server's replay has two addresses: /timeshift/<user>/<pass>/<min>/<start>/<id>.ts and
       /streaming/timeshift.php?... Some servers answer only one (Reddit: the replay never started; the provider closed
       the first and played the second). The one that played is kept for the playlist (tsFmt), the other is tried at
       once when the first is refused (playCatchup). */
    /* A channel shown as one row for its qualities (HD, FHD, 4K): the replay is often on one of them only (seen: 9665
       with 3 days, its FHD 9666 in the row without any). The version that has it plays the replay. */
    /* (2.4, #132, thanks heeeedi) a channel shown alone (Favorites, Recent, your groups) has no row of versions: its
       other versions are found (js/data.js variantsOf). The same channel only: one of its own category, or another
       category's with the same guide id (a country's other feed of the same name is another programme). The one that
       keeps the most days plays the replay. */
    /* (3.3, #218, thanks Upper2810) An FHD in a category of its own, with a guide id of its own ("M6 FHD" beside the TNT's
       "M6 HD"), had no replay: another category's version is the same channel too when both guides say the same programme now,
       or, one of them having no guide, when both are of the same country. Never when the two guides disagree. */
    function sameOne(ch, v) {
        if (v.cat === ch.cat || (!!v.epg && !!ch.epg && String(v.epg).toLowerCase() === String(ch.epg).toLowerCase())) return 2;
        var now = Date.now(), a = TV.epg.at(ch, now), b = TV.epg.at(v, now), x = a && a.cur, y = b && b.cur;
        if (x && y) return Math.abs(x[0] - y[0]) < 11 * 60000 && Math.abs(x[1] - y[1]) < 21 * 60000 ? 1 : 0;
        var ca = TV.epg.chanCountries(ch, D.catOf(ch)), cb = TV.epg.chanCountries(v, D.catOf(v));
        return ca[0] && ca[0] === cb[0] ? 1 : 0;
    }
    var arMemo = {}, arN = 0;            // channel id -> what archOf found (never on the channel itself: it is saved with your lists)
    function archOf(ch) {
        if (!ch || ch.arch || ch.own) return ch;
        var vs = ch.variants || (D.variantsOf ? D.variantsOf(ch) : []), best = null, how = 0;
        // (asked for each row the guide draws: what was found is kept a minute, for the same versions)
        if (!vs.length) return ch;
        var m = arMemo[ch.id];
        if (m && m.n === vs.length && m.v0 === vs[0] && Date.now() - m.at < 60000) return m.to || ch;
        for (var i = 0; i < vs.length; i++) {
            var v = vs[i], s = v.arch && v.id !== ch.id ? sameOne(ch, v) : 0;
            if (s && (!best || s > how || (s === how && v.arch > best.arch))) { best = v; how = s; }
        }
        if (++arN > 600) { arMemo = {}; arN = 1; }
        arMemo[ch.id] = { at: Date.now(), n: vs.length, v0: vs[0], to: best };
        return best || ch;
    }
    /* (3.2, #218: a channel whose replay never played while another's did) Its other versions with a replay of their own (its HD
       beside its FHD), the ones that keep the most days first: tried after the first one */
    function archsOf(ch, start) {
        var first = archOf(ch), vs = ch.variants || (D.variantsOf ? D.variantsOf(ch) : []);
        return vs.filter(function (v) {
            return v.id !== first.id && v.id !== ch.id && v.arch && sameOne(ch, v) && start > Date.now() - Math.min(30, v.arch) * 86400000;
        }).sort(function (a, b) { return b.arch - a.arch; });
    }
    function catchupUrl(ch, start, end, fmt) {
        ch = archOf(ch);
        var src = D.sourceOf(ch), mins = Math.max(1, Math.round((end - start) / 60000));
        if (!src || !ch.arch) return "";
        if (src.type === "xtream" && ch.sid) {
            var off = src.account && typeof src.account.tzOff === "number" ? src.account.tzOff : localOff(start), when = stamp(start, off);
            if ((fmt || src.tsFmt) === "php")
                return src.server + "/streaming/timeshift.php?username=" + encodeURIComponent(src.user) + "&password=" + encodeURIComponent(src.pass) +
                       "&stream=" + ch.sid + "&start=" + when + "&duration=" + mins;
            return src.server + "/timeshift/" + encodeURIComponent(src.user) + "/" + encodeURIComponent(src.pass) + "/" + mins + "/" + when + "/" + ch.sid + (fmt === "hls" ? ".m3u8" : ".ts");
        }
        var u = ch.url || "", t = String(ch.cx || "").toLowerCase(), cs = ch.cs || "", sec = Math.floor(start / 1000);
        if (!/^https?:\/\//i.test(u) || t === "none") return "";
        if (t === "shift") return u + (u.indexOf("?") >= 0 ? "&" : "?") + "utc=" + sec + "&lutc=" + Math.floor(Date.now() / 1000);
        if (t === "append") return cs ? u + fill(cs, start, end) : "";
        if (/^(flussonic|fs|flussonic-hls|flussonic-ts)$/.test(t)) {
            var dsec = Math.max(60, Math.floor((end - start) / 1000));
            if (/\/[^\/]+\.m3u8(\?|$)/i.test(u)) return u.replace(/\/([^\/]+)\.m3u8(\?|$)/i, "/$1-" + sec + "-" + dsec + ".m3u8$2");
            return u.replace(/\/(mpegts|[^\/]+\.ts)(\?|$)/i, "/timeshift_abs-" + sec + ".ts$2");
        }
        if (cs) return /^https?:\/\//i.test(cs) ? fill(cs, start, end) : u + fill(cs, start, end);
        // an Xtream panel's M3U (catchup="xc", or nothing said): the address it would have
        var x = /^(https?:\/\/[^\/]+)\/(?:live\/)?([^\/]+)\/([^\/]+)\/(\d+)(?:\.\w+)?(\?.*)?$/i.exec(u);
        return x ? x[1] + "/timeshift/" + x[2] + "/" + x[3] + "/" + mins + "/" + stamp(start, localOff(start)) + "/" + x[4] + ".ts" : "";
    }
    function canCatchup(ch, start) {
        ch = archOf(ch);
        var days = ch && ch.arch ? Math.min(30, ch.arch) : 0, now = Date.now();
        return !!days && start < now - 30000 && start > now - days * 86400000 && !!catchupUrl(ch, start, start + 3600000);
    }
    /* (3.4, #218, asked by Upper2810) The program after p on this channel, when it can be watched from its start too (the one
       on now included), or null: the live channel is next */
    function replayAfter(ch, p) {
        var l = TV.epg.range(ch, p[1] - 300000, p[1] + 1800000), i, x;
        for (i = 0; i < l.length; i++) {
            x = l[i];
            if (!x[4] && x[0] > p[0] && x[0] >= p[1] - 300000) return !x[6] && canCatchup(ch, x[0]) ? { ep: x, label: TV.hhmm(x[0]) + "  " + (x[2] || ch.name) } : null;
        }
        return null;
    }
    /* (3.8.1, #244, asked by Upper2810) The program before p, when it can be watched too, or null */
    function replayBefore(ch, p) {
        var l = TV.epg.range(ch, p[0] - 1800000, p[0]), i, x;
        for (i = l.length - 1; i >= 0; i--) {
            x = l[i];
            if (!x[4] && x[0] < p[0] && x[1] >= p[0] - 300000) return !x[6] && canCatchup(ch, x[0]) ? x : null;
        }
        return null;
    }
    // p: [start, end, title]; played like a movie (seeking, pause), from its start
    // at: seconds into the program; flow: reached by going back in the channel, the programs follow each other (js/osd.js tsReplay)
    function playCatchup(ch, p, onClose, at, flow) {
        var url = catchupUrl(ch, p[0], p[1]);
        if (!url) { TV.toast(T("This channel has no replay.")); return; }
        var day = new Date(p[0]).toLocaleDateString(TV.locale, { weekday: "long", day: "numeric", month: "long" });
        // an Xtream server's other replay address, tried at once if this one is refused; the one that plays is kept
        var ac = archOf(ch), src = D.sourceOf(ac), alts = [];
        TV.log("replay: " + ch.name + " from " + new Date(p[0]).toISOString() + ", " + Math.round((p[1] - p[0]) / 60000) + " min, " + (src && src.type) + (src && src.tsFmt === "php" ? " (timeshift.php)" : "") + ", " + ac.arch + " days kept" + (ac.id === ch.id ? "" : " by " + (ac.raw || ac.name)));
        if (src && src.type === "xtream" && ac.sid) {
            var other = src.tsFmt === "php" ? "path" : "php";
            alts.push({ url: catchupUrl(ch, p[0], p[1], other), fmt: other });
        }
        // (3.2, #218) then its other versions that keep a replay, then the first one's HLS address (some servers give only that one)
        archsOf(ch, p[0]).slice(0, 2).forEach(function (v) { var u = catchupUrl(v, p[0], p[1]); if (u) alts.push({ url: u, by: v }); });
        if (src && src.type === "xtream" && ac.sid) alts.push({ url: catchupUrl(ch, p[0], p[1], "hls"), hls: true });
        // (2.4, #132) the version whose replay plays, when it is another one (a favorite's FHD, its HD keeps the archive)
        var named = ac === ch ? ch.name : ac.name === ch.name && ac.q ? ac.name + " " + ac.q : ac.name;
        var o = { url: url, item: { id: "replay:" + ch.id, name: p[2] || ch.name, kind: "replay" }, title: p[2] || ch.name, sub: named + " · " + day + " · " + TV.hhmm(p[0]),
                     start: at || 0, noResume: true, from: p[0], to: p[1], onClose: function () { if (onClose && !o.goesOn) onClose(); }, alts: alts, rounds: 2,
                     nextWord: T("Next Program"), toLive: !!onClose, findNext: function () { return replayAfter(ch, p); }, onEpisode: function (x) { playCatchup(ch, x, onClose, 0, flow); }, flow: !!flow,
                     findPrev: function () { return replayBefore(ch, p); }, onPrev: function (x, sec) { playCatchup(ch, x, onClose, Math.max(0, Math.round((Math.min(x[1], p[0]) - x[0]) / 1000) - sec), true); },
                     onAlt: function (a, e) { TV.log("replay: " + (a.by ? (a.by.raw || a.by.name) + "'s" : a.hls ? "its .m3u8" : a.fmt === "php" ? "/streaming/timeshift.php" : "/timeshift/") + " tried, the address before did not play (" + String(e).slice(0, 80) + ")"); },
                     onAltPlays: function (a) { if (a.fmt && src && src.tsFmt !== (a.fmt === "php" ? "php" : undefined)) { D.updateSource(src.id, { tsFmt: a.fmt === "php" ? "php" : "" }); TV.log("replay: this server's address kept"); } } };
        o.next = o.findNext();
        TV.osd.vod(o);
    }
    TV.catchup = { url: catchupUrl, can: canCatchup, play: playCatchup, archOf: archOf };

    /* Android: the sound goes on but the picture stays still (Player.java says it after 5 s).
       - The first time on a channel, or just after the box woke up: the channel starts again as it is. Each standby
         of a KickPi box froze the picture once and turned the account to HLS, which its provider does not have.
       - Frozen again within 2 minutes, on an Xtream account's MPEG-TS: HLS for the account's channels (a Fire TV froze
         MPEG-TS channels that were fine in HLS), unless you chose the format yourself in Settings, the account says it
         has no HLS, or HLS already failed with this provider (js/live.js playChannel goes back to MPEG-TS then).
       - Still frozen, or already HLS (a 4K stream a Fire TV Stick cannot keep up with): the channel's next lower
         quality, and 4K no longer comes first on this device. */
    /* An Xtream channel in MPEG-TS whose picture froze (Android) or came unevenly (Samsung, below): its playlist's
       channels in HLS, on this screen. Not when you chose the format (here or for the playlist), when HLS did not play
       with this playlist before, or when its account doesn't offer HLS. (2.4, #127) that playlist only: it was all of
       them, by the setting for every playlist */
    function toHls(ch, rect, say) {
        var src = D.sourceOf(ch), lf = D.liveFormatOf(src), formats = (src && src.account && src.account.formats) || [];
        if (!src || src.type !== "xtream" || ch.url || lf.f === "m3u8" || lf.mine || lf.auto || TV.pref("noAutoHls")) return false;
        if (formats.length && formats.indexOf("m3u8") < 0) return false;
        D.setLiveFormatAuto(src, "m3u8");
        TV.log("channel " + ch.name + ": " + src.name + " goes to HLS on this screen");
        TV.toast(say);
        playChannel(ch, rect);
        return true;
    }

    /* (2.4, #139) Samsung: a live channel whose stream comes unevenly (the picture raced to catch the sound up, jumped
       back, or stopped for a second) gets a bigger cushion: 3 s before it starts as before (a quick start), then 6 s,
       then 10 s. Each channel keeps its own on this screen, one step back after 30 minutes without a hiccup. An Xtream
       channel in MPEG-TS that still hiccups with 6 s goes to HLS, as Android's frozen picture does. Settings › Playback ›
       Live Buffer: Automatic, Short (always 3 s), Long (always 10 s). */
    var LIVE_BUF = [[3, 8], [6, 12], [10, 15]], hic = { id: null, at: [], good: 0 };
    function bufMem() { return TV.load("liveBuf", {}) || {}; }
    function bufAuto() { var p = TV.pref("liveBuffer"); return p !== "short" && p !== "long"; }
    function bufLevel(ch) {
        var p = TV.pref("liveBuffer");
        if (p === "short") return 0;
        if (p === "long") return 2;
        var m = bufMem()[ch.id];
        return m && Date.now() - m.at < 30 * 86400000 ? m.l : 0;
    }
    function setBufLevel(ch, l) {
        var m = bufMem(), k = Object.keys(m);
        delete m[ch.id];
        if (k.length > 300) delete m[k[0]];                // the oldest one (kept in the order they were set)
        if (l > 0) m[ch.id] = { l: l, at: Date.now() };
        TV.save("liveBuf", m);
    }
    // true: the channel was started again in HLS
    function hiccup(ch, why, rect) {
        var cur = TV.player.current();
        if (playing !== ch || !cur || cur.opts !== playOpts) return false;
        var now = Date.now();
        if (hic.id !== ch.id) hic = { id: ch.id, at: [], good: now };
        hic.at = hic.at.filter(function (t) { return now - t < 600000; });
        hic.at.push(now); hic.good = now;
        var l = bufLevel(ch);
        TV.log("live hiccup on " + ch.name + ": " + why + " (" + hic.at.length + " in 10 min, cushion " + LIVE_BUF[l][0] + " s)");
        if (hic.at.length < 2 || !bufAuto()) return false;
        hic.at = [];
        // 6 s were not enough for an MPEG-TS channel: its playlist in HLS (a short wait rather than a race)
        if (l >= 1 && toHls(ch, rect, T("Uneven picture: switching to {quality}", { quality: "HLS" }))) return true;
        if (l >= 2) return false;
        setBufLevel(ch, l + 1);
        playOpts.buf = LIVE_BUF[l + 1];
        TV.log("live cushion for " + ch.name + ": " + LIVE_BUF[l + 1][0] + " s from now on");
        // taken by the player when it opens the stream: opened again now (a reconnect already on its way takes it)
        if (why !== "reconnect" && TV.player.reopen) TV.player.reopen();
        return false;
    }
    // 30 minutes without a hiccup: one step back toward the quick start, for the next time
    function hiccupFree(ch) {
        if (hic.id !== ch.id) { hic = { id: ch.id, at: [], good: Date.now() }; return; }
        if (Date.now() - hic.good < 1800000) return;
        hic.good = Date.now();
        var l = bufAuto() ? bufLevel(ch) : 0;
        if (l > 0) { setBufLevel(ch, l - 1); TV.log("live cushion for " + ch.name + ": back to " + LIVE_BUF[l - 1][0] + " s next time"); }
    }

    var frozeAt = {};
    TV.player.onVideoStall = function (dropped) {
        var ch = playing;
        TV.log("picture frozen" + (ch ? " on " + ch.name + " " + (ch.q || "") : "") + " (" + dropped + " frames dropped)");
        if (!ch) return;
        if (TV.osd && TV.osd.tsAgain && TV.osd.tsAgain(ch)) return;            // (2.5.7) paused live TV: from the same place, not live
        var cur = TV.player.current(), rect = (cur && cur.opts && cur.opts.rect) || FULL, now = Date.now();
        var again = frozeAt[ch.id] && now - frozeAt[ch.id] < 120000;
        frozeAt[ch.id] = now;
        if (!again || now - TV.player.backAt() < 60000) { TV.log("picture frozen: " + ch.name + " starts again"); playChannel(ch, rect); return; }
        if (toHls(ch, rect, T("Picture frozen: switching to {quality}", { quality: "HLS" }))) return;
        var group = null;
        D.channelsIn(ch.cat).forEach(function (x) { if (x.id === ch.id || (x.variants && x.variants.some(function (v) { return v.id === ch.id; }))) group = x; });
        var S = TV.smart, all = (group && group.variants) || [], r = S.qualityRank(ch.q), next = null;
        all.forEach(function (v) { if (!next && v.id !== ch.id && S.qualityRank(v.q) < r) next = v; });
        if (ch.q === "4K" && TV.noUhd) { TV.noUhd(); D.regroup(); }
        if (!next) { takeOver(ch, rect, {}); return; }                                    // (2.0) n°144
        TV.toast(T("Picture frozen: switching to {quality}", { quality: next.q || T("Standard") }));
        playChannel(next, rect);
    };
    /* The channel the player is on right now, opened here (not a replay, a movie or another stream since) */
    function current() { var c = TV.player.current(); return playing && c && c.opts === playOpts ? playing : null; }
    /* (2.1) a phone: a tap on the channel's picture at the top of the page plays it full screen, as YouTube's (it did
       nothing: only OK on its line did) */
    function stageTap(x, y) {
        if (!visible || !boxed()) return false;
        var r = rectNow();
        if (x < r[0] || x > r[0] + r[2] || y < r[1] || y > r[1] + r[3]) return false;
        var ch = playing || (cards && cards.current());
        if (!ch) return false;
        TV.sound.select(); TV.haptic("select");
        fullScreen(ch);
        return true;
    }
    if (TV.turned) TV.turned(function () { if (visible && TV.WIDE) rectNow(); });
    TV.live = { logoFits: logoFits, logosAgain: function () { if (built && cards) cards.refresh(); },          // (2.5.2) js/epg.js: a logo pack came or went
        stageTap: stageTap, current: current, playingNow: function () { return playing; }, play: function (ch, ctx) { fullScreen(ch, ctx); }, findNumber: findNumber, playChannel: function (ch, rect, url, more) { playChannel(ch, rect, url, more); },
        // (2.3) js/sports.js: the channel behind its banner stopped (not one you watch)
        stopped: function () { if (!TV.osd.playing()) { clearTimeout(previewTimer); playing = null; markPlaying(); } },          // (2.5) js/guide.js stopped it, or the sleep timer (js/osd.js)
        release: function () { if (quiet && playing === quiet && !TV.osd.playing()) { TV.player.stop(); playing = null; markPlaying(); } quiet = null; }, pickCategory: pickCategory, listMarks: listMarks, severalLists: severalLists, guideMenu: guideMenu,
        // (3.1, #200) js/ownedit.js: one of Your Channels came or went (a season, a theme found, one made)
        regroup: function (changed) { if (!built || !visible || !changed()) return; var c = cats[catIndex], x = cards.current(); afterGroups(); if (c && c.own) loadCategory(x && x.id); },
        recall: recall, categories: function () { if (!built || !visible) return false; if (col && zone !== "chips") toCol(); else chooseCategory(); return true; }, catFavItem: catFavItem, pinItem: pinItem, isPinned: isPinned, catList: categories };          // (2.4) the Guide's category held: all its channels in Favorites
    // a phone turned while Live TV shows: the picture at the top (upright) or behind everything (sideways)
    /* (3.8.1) a phone turned sideways while a channel plays at the top of the page: full screen, as YouTube's (it stayed small
       beside the list, under the tabs); turned upright again, the list is back under it. Back while it is held sideways gives
       the list sideways. Not a tablet nor a foldable open: sideways is how their list is read */
    function upright() { return TV.PORTRAIT && !TV.WIDE && !TV.ROOMY; }
    var up = upright();
    if (TV.turned) TV.turned(function () {
        var was = up;
        up = upright();
        if (was && !up && !TV.ROOMY && built && visible && playing && TV.PHONE && TV.turnsFree && TV.turnsFree() && !TV.osd.playing() && TV.player.state() !== "NONE" &&
            !(TV.multiview && TV.multiview.isOpen()) && TV.shell.focusOn() === "view" && TV.topNav() === TV.shell.screen) {
            TV.osd.byTurn(true);
            fullScreen(playing);
            TV.osd.byTurn(false);
        } else if (!was && up && TV.osd.byTurn()) TV.osd.leave();
        if (built && visible && !!col !== TV.catCol.on()) { layCol(); buildChips(); paintChips(); } else if (col && visible) col.fit();
        if (built && visible) { var at = cards.current(); if (layGrid()) { shapeCards(); loadCategory(at && at.id); } }
        place();
        if (built && shapeCards()) cards.refresh();
    });
})(window);
