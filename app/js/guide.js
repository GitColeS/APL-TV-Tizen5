/* ============================================================
   guide.js: the TV guide as a grid (time across, channels down).
   The programme you are on is described at the top, its channel plays in
   the window at the top right. ◀ ▶ move in time, ▲▼ change channel,
   OK on what is on now watches it full screen. The category is the one
   chosen in Live TV; OK on the category button changes it.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var RECT = (TV.player && TV.player.FULL) || [0, 0, 1920, 1080];      // the channel plays full screen behind the grid
    var PX_MIN = 10, ROW_H = 92,          // (3.6, #223) 64 with Compact Rows (css .guide is-compact)
        ABOVE = 4, CH_W = 300, GRID_W = 1520, SPAN_MIN = Math.floor(GRID_W / PX_MIN), VIS = 580;
    /* (2.0) A phone held upright (TV.PORTRAIT): a narrower grid with a bit more time in it, as tall as the page */
    // (3.8.1, #223) Settings > TV Guide > Text Size in the Guide (css .has-gx, --gx)
    function sizeText() {
        var k = { s: 0.84, m: 1, l: 1.15, xl: 1.3 }[TV.pref("guideText")];
        root.classList.toggle("has-gx", !!k); root.classList.toggle("is-gxs", k < 1); root.classList.toggle("is-gxl", k > 1);
        if (k) root.style.setProperty("--gx", String(k)); else root.style.removeProperty("--gx");
    }
    function sizeGrid() {
        PX_MIN = TV.PORTRAIT ? 6 : 10;
        // (08/12) the page's 760 less its margins and the channels' column (css/tv2.css .is-portrait .grow__progs)
        var wide = !TV.PORTRAIT && TV.pref("guideNames") && TV.pref("guideCol") === "wide";          // (3.6.2, #223) long names read whole; css .is-widech
        CH_W = TV.PORTRAIT ? 176 : wide ? 500 : 300;
        GRID_W = TV.PORTRAIT ? TV.PW - 40 - CH_W - TV.safe.left - TV.safe.right - (col ? 330 : 0) : (col ? 1150 : 1520) - (CH_W - 300);          // (3.6) css .guide has-col
        SPAN_MIN = Math.floor(GRID_W / PX_MIN);
        ROW_H = TV.pref("guideRows") === "compact" ? 64 : 92;
        ABOVE = ROW_H === 64 ? Math.max(4, Math.floor(580 / ROW_H - 1.6)) : 4;
        if (root) { root.classList.toggle("is-compact", ROW_H === 64); root.classList.toggle("is-widech", wide); sizeText(); }
        // (iPhone 08/12) down to the tabs at the bottom, from under the status bar (css/tv2.css .is-portrait .guide__grid)
        VIS = TV.PORTRAIT ? Math.max(260, (global.innerHeight || 1080) - (TV.WIDE ? 222 : 336) - TV.safe.top - TV.barRoom() - (TV.headRoom ? TV.headRoom() : 0)) : 580;
    }
    var root, top, art, gridBody, rowsEl, ruler, nowLine, catBtn, findBtn, lensEl, lens = false, catAt = 0;
    var chans = [], row = 0, focusTime = 0, t0 = 0, scrollY = 0, cells = {}, visible = false, zone = "grid", previewTimer = null, playingId = null;
    var col = null, colMade = null;       // (3.6, #223) js/catcol.js: the categories in a column on the left, when Settings say so
    var catId = null, overlay = null;     // overlay: the guide was opened from the full-screen player (GUIDE key, ▶ in its list): Back returns there

    function build() {
        root = TV.$("v-guide");
        root.innerHTML = "";
        art = TV.progBack(300);
        root.appendChild(art.el);
        root.appendChild(el("div", "guide__shade"));
        top = el("div", "guide__top");
        root.appendChild(top);
        var grid = el("div", "guide__grid");
        ruler = el("div", "guide__ruler");
        gridBody = el("div", "guide__body");
        rowsEl = el("div", "guide__rows");
        gridBody.appendChild(rowsEl);
        /* (2.0) A touch screen or a mouse wheel (js/touch.js): the channels follow the finger, the rows coming into view are
           made, and the focus stays on a channel in sight (its preview once the list stops) */
        rowsEl._tscroll = { axis: "y", el: rowsEl,
            get: function () { return scrollY; },
            max: function () { return Math.max(0, chans.length * ROW_H - (TV.NATIVE ? gridBody.clientHeight || VIS : VIS) + ROW_H * 0.6); },
            set: function (s) {
                if (!chans.length) return;
                s = TV.clamp(s, 0, this.max());
                var tall = TV.NATIVE ? gridBody.clientHeight || VIS : VIS;           // (a phone: less of it under a picture)
                var lo = Math.ceil(s / ROW_H), hi = Math.floor((s + tall - ROW_H * 1.6) / ROW_H);
                // drawRows makes the rows 4 above to 6 below the focused one: the ones on screen are among them
                var seeTop = Math.floor(s / ROW_H), seeEnd = Math.ceil((s + tall) / ROW_H);
                var r = TV.clamp(row, Math.max(lo, seeEnd - 6), Math.max(Math.max(lo, seeEnd - 6), Math.min(hi, seeTop + 4)));
                r = TV.clamp(r, 0, chans.length - 1);
                scrollY = s;
                // (3.8, #223) a phone: the rows made are the ones in sight and a few around (inSight), not those around the focus:
                // where more than ten fit, the first channels stayed hidden once the finger came back to the top. Made again
                // only past them; between, the focus alone moves
                if (TV.NATIVE) {
                    r = TV.clamp(row, lo, Math.max(lo, hi)); r = TV.clamp(r, 0, chans.length - 1);
                    var moved = r !== row; row = r;
                    if (seeTop < madeFrom || Math.min(chans.length, seeEnd) > madeTo) drawRows(); else if (moved) markFocus();
                    nowTall();
                    return;
                }
                if (r !== row) { row = r; drawRows(); } else { if (!TV.NATIVE) rowsEl.style.transform = "translateY(" + (-s) + "px)"; nowTall(); }
            },
            maxGlide: ROW_H * 18,                     // a guide row is heavy to make: a glide of 18 channels at most
            prepare: function (a, b) {
                var lo = Math.min(a, b), hi = Math.max(a, b);
                drawRows(Math.min(row - ABOVE, Math.floor(lo / ROW_H) - 2), Math.max(row + 7, Math.ceil((hi + VIS) / ROW_H) + 2));
            },
            settle: function () { if (zone === "grid") schedulePreview(); } };
        /* (2.1) a phone: the channels scroll with the phone's own scrolling (js/ui.js natScroll); the rows in sight are
           made as they come, and the channel playing changes only with a tap */
        if (TV.NATIVE) {
            var ts = rowsEl._tscroll;
            rowsEl._tscroll = null;
            TV.natScroll(gridBody, "y", function (v) { natBusy = true; try { ts.set(v); } finally { natBusy = false; } }, null, null);
        }
        grid.appendChild(ruler); grid.appendChild(gridBody);
        nowLine = el("div", "guide__now");
        root.appendChild(grid);
        grid.appendChild(nowLine);
    }

    function layCol() {
        var on = TV.catCol.on();
        if (on && !colMade) colMade = TV.catCol.make(root, {
            pick: function (x) { TV.setPref("liveCat", x.id); load(true); },
            leave: function () { if (!chans.length) return false; zone = "grid"; markFocus(); schedulePreview(); return true; },
            act: function (id) { if (id === "pick") pickCategory(); else searchGuide(); }
        });
        if (colMade) colMade.show(on);
        col = on ? colMade : null;
        root.classList.toggle("has-col", on);
        if (on) { lens = false; catAt = 0; }
    }
    function fillCol() {
        if (col) col.set(TV.catCol.lines(TV.live.catList().filter(function (c) { return c.id !== "recent" && (c.id !== "fav" || c.count); }), { id: "find", name: T("Search the Guide"), icon: "search", act: true }, TV.live.isPinned), catId);
    }

    // (2.0) the red line of now stops under the last channel (a short list on a phone held upright left it
    // running alone down to the tab bar); 52: the ruler above the rows (css/tv.css .guide__body)
    function nowTall() { if (nowLine) { nowLine.style.bottom = "auto"; nowLine.style.height = Math.max(0, 8 + chans.length * ROW_H - 8 - scrollY) + "px"; } }
    function startOfWindow(t) { var d = new Date(t); d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0); return d.getTime(); }
    function xOf(t) { return (t - t0) / 60000 * PX_MIN; }

    function drawRuler() {
        sizeGrid();
        ruler.innerHTML = "";
        for (var m = 0; m <= SPAN_MIN; m += 30) {
            var tk = el("div", "guide__tick", TV.hhmm(t0 + m * 60000));
            TV.start(tk, (m * PX_MIN) + "px");
            ruler.appendChild(tk);
        }
        var nx = xOf(Date.now());
        nowLine.style.display = nx >= 0 && nx <= GRID_W ? "" : "none";
        TV.start(nowLine, (CH_W + nx) + "px");
    }

    function progsOf(ch) {
        var from = t0, to = t0 + SPAN_MIN * 60000;
        if (from < Date.now() - 2 * 3600000 && TV.epg.wantPast && TV.catchup && TV.catchup.archOf(ch).arch) TV.epg.wantPast(ch);     // back in a replay: its past days
        var list = TV.epg.range(ch, from - 3600000, to);
        if (!list.length) return [[from, to, T("No information"), "", true]];
        var out = [], t = from;
        list.forEach(function (p) {
            if (p[1] <= from || p[0] >= to) return;
            if (p[0] > t + 60000) out.push([t, p[0], "", "", true]);
            out.push(p);
            t = p[1];
        });
        if (t < to) out.push([t, to, "", "", true]);
        return out;
    }

    // (2.0) from, to: the rows on a glide's way (js/touch.js), made before it starts; else ABOVE to 6 below the focus
    var natBusy = false;                  // (2.1) a phone: the rows drawn again because the finger scrolls them
    var madeFrom = 0, madeTo = 0;         // the rows made now: from this one to before that one
    // a phone: the rows in sight, and six more on each side; the focus's own when the list is about to go to it
    function inSight() {
        var y = row * ROW_H, h = gridBody.clientHeight || VIS, t = gridBody.scrollTop;
        if (!natBusy && (y < t || y + ROW_H > t + h)) t = Math.max(0, y - ROW_H);
        return [Math.floor(t / ROW_H) - 6, Math.ceil((t + h) / ROW_H) + 6];
    }
    function drawRows(from, to) {
        rowsEl.innerHTML = "";
        cells = {};
        if (TV.NATIVE && from === undefined) { var see = inSight(); from = see[0]; to = see[1]; }
        var first = Math.max(0, from !== undefined ? from : row - ABOVE), last = Math.min(chans.length, to !== undefined ? to : first + Math.max(11, Math.ceil(VIS / ROW_H) + 6));
        madeFrom = first; madeTo = last;
        var spacer = el("div"); spacer.style.height = (first * ROW_H) + "px";
        rowsEl.appendChild(spacer);
        var now = Date.now(), names = TV.pref("guideNames");
        for (var i = first; i < last; i++) {
            var ch = chans[i], r = el("div", "grow");
            var chEl = el("div", "grow__ch" + (playingId === ch.id ? " is-current" : "") + (names ? "" : " is-nameless"));
            var logo = el("div", "grow__logo");
            TV.logoBox(logo, ch);
            chEl.appendChild(logo);
            chEl.appendChild(el("div", "grow__txt", (TV.chNum(ch) ? "<div class='grow__num'>" + esc(TV.chNum(ch)) + "</div>" : "") + (names ? "<div class='grow__name'>" + esc(ch.name) + "</div>" : "")));
            r.appendChild(chEl);
            var pr = el("div", "grow__progs");
            cells[i] = [];
            // the provider keeps this channel: its past programmes say so (a small replay mark), from how far back
            var ac = TV.catchup ? TV.catchup.archOf(ch) : ch, since = ac.arch && TV.catchup && TV.catchup.can(ch, now - 60000) ? now - Math.min(30, ac.arch) * 86400000 : 0;
            progsOf(ch).forEach(function (p) {
                var x = Math.max(0, xOf(p[0])), w = Math.min(GRID_W, xOf(p[1])) - x - 6;
                if (w < 8) return;
                var c = el("div", "gcell" + (p[4] ? " is-empty" : "") + (p[0] <= now && p[1] > now ? " is-now" : "") + (p[1] <= now ? " is-past" : "") + (w < 60 ? " is-tiny" : w > 220 ? " is-two" : "") +
                               (since && !p[4] && !p[6] && p[1] <= now && p[0] > since ? " has-replay" : ""));
                var fresh = !p[4] && TV.epg.isNew(p);             // the guide's <new/>: its tag beside the hours, alone in a cell too narrow for them
                TV.start(c, x + "px"); c.style.width = w + "px";
                c.innerHTML = "<div class='gcell__t'>" + (!p[4] && p[0] > now && reminded(ch, p) ? "<span class='gcell__bell'>" + TV.icon("bell", 20) + "</span>" : "") + esc(p[2] || (p[4] ? "" : "")) + "</div>" + (!p[4] && (w > 150 || fresh) ? "<div class='gcell__h'>" + (fresh ? "<span class='gcell__new'>" + esc(T("NEW")) + "</span>" : "") + (w > (fresh ? 150 + roomNew() : 150) ? TV.hhmm(p[0]) + " – " + TV.hhmm(p[1]) : "") + "</div>" : "");
                c._p = p;
                pr.appendChild(c);
                cells[i].push(c);
            });
            r.appendChild(pr);
            rowsEl.appendChild(r);
        }
        var y = row * ROW_H;
        if (TV.NATIVE) {
            // (2.1) a phone: the list as long as its channels, left where the finger put it
            rowsEl.style.height = (chans.length * ROW_H + (TV.barRoom ? TV.barRoom() + 20 : 0)) + "px";
            if (y < gridBody.scrollTop || y + ROW_H > gridBody.scrollTop + gridBody.clientHeight) { if (!natBusy) gridBody.scrollTop = Math.max(0, y - ROW_H); }
        } else {
            // (3.8) stopped on a whole channel: the one cut at the top was not made (ABOVE), an empty band under the hours
            if (y - scrollY > VIS - ROW_H * 1.6) scrollY = Math.ceil((y - VIS + ROW_H * 1.6) / ROW_H) * ROW_H;
            if (y - scrollY < 0) scrollY = y;
            rowsEl.style.transform = "translateY(" + (-scrollY) + "px)";
        }
        nowTall();
        TV.epg.ensure(chans.slice(first, last));
        markFocus();
    }

    function focusedCell() {
        var list = cells[row] || [];
        for (var i = 0; i < list.length; i++) { var p = list[i]._p; if (p[0] <= focusTime && p[1] > focusTime) return list[i]; }
        return list[0] || null;
    }
    function markFocus() {
        Object.keys(cells).forEach(function (k) { cells[k].forEach(function (c) { c.classList.remove("is-focused"); }); });
        var here = zone === "cat" && TV.shell.focusOn() === "view";
        if (col) col.focus(here);
        if (lensEl) lensEl.classList.toggle("is-focused", here && lens);
        if (here && !lens && !col) TV.grow(catAt ? findBtn : catBtn);
        if (catBtn) catBtn.classList.toggle("is-focused", here && !lens && catAt === 0);
        if (findBtn) findBtn.classList.toggle("is-focused", here && !lens && catAt === 1);
        var c = focusedCell();
        if (c && zone === "grid" && TV.shell.focusOn() === "view") c.classList.add("is-focused");
        describe(c ? c._p : null, chans[row]);
    }
    // what NEW takes beside the hours, in the language's own word and the text's size: hours that would be cut are left out
    var newRoom = {};
    function roomNew() {
        var word = T("NEW"), size = TV.pref("textSize") || "", k = size + "|" + word;
        if (!newRoom[k]) newRoom[k] = Math.round((22 + word.length * 9) * (/^x/.test(size) ? 1.9 : size === "l" ? 1.45 : 1));
        return newRoom[k];
    }
    function newBadge(p) { return TV.epg.isNew(p) ? "<span class='badge'>" + esc(T("NEW")) + "</span>" : ""; }
    function describe(p, ch) {
        descTok++;
        var cat = catId === "fav" ? { name: T("Favorites") } : catId === "all" ? { name: T("All Channels") } : catId === "own" ? { name: T("Your Channels") } : String(catId).indexOf("grp:") === 0 ? (D.chanGroupOf(catId) || {}) : D.catOf({ cat: catId });
        // (3.4) several playlists: whose category it is (a phone's button has no room for it)
        var whose = !TV.PORTRAIT && cat.srcName && TV.live.severalLists(D.catalog().live.cats) ? cat.srcName : "";
        top.innerHTML = "";
        if (col) { lensEl = catBtn = findBtn = null; }          // (3.6) the column has them
        else {
        var cr = el("div", "guide__cat");
        // the magnifier, left of the category: opens the quick search (the one of the Search tab) from here
        lensEl = el("div", "chip chip--lens" + (zone === "cat" && lens && TV.shell.focusOn() === "view" ? " is-focused" : ""), TV.icon("search", 24));
        cr.appendChild(lensEl);
        catBtn = el("div", "chip chip--cat" + (zone === "cat" && !lens && catAt === 0 && TV.shell.focusOn() === "view" ? " is-focused" : ""), TV.icon("list", 24) + "&nbsp;&nbsp;<span class='chip__t'>" + esc(cat.name || T("Channels")) + "</span>" + (whose ? "<span class='chip__n'>" + esc(whose) + "</span>" : ""));
        cr.appendChild(catBtn);
        findBtn = el("div", "chip" + (zone === "cat" && catAt === 1 && TV.shell.focusOn() === "view" ? " is-focused" : ""), TV.icon("search", 24) + "&nbsp;&nbsp;" + esc(TV.PORTRAIT ? T("Search") : T("Search the Guide")));        // (2.5) short on a phone: it cut the category's name
        findBtn.style[TV.RTL ? "marginRight" : "marginLeft"] = "16px";
        cr.appendChild(findBtn);
        top.appendChild(cr);
        TV.grow(catBtn); TV.grow(findBtn);
        }
        var real = p && !p[4];
        art.show(ch, real ? p : null);
        if (!ch) return;
        var title = el("div", "guide__title", esc(real ? p[2] : ch.name));
        top.appendChild(title);
        if (!TV.PHONE && !TV.PORTRAIT) { about(title, real ? p : null, ch); return; }
        top.appendChild(el("div", "guide__meta", (TV.chNum(ch) ? "<span class='badge'>" + esc(TV.chNum(ch)) + "</span>" : "") + "<span>" + esc(ch.name) + "</span>" +
            (real ? "<span class='dot'></span><span>" + TV.dayName(new Date(p[0])) + " " + TV.hhmm(p[0]) + " – " + TV.hhmm(p[1]) + "</span>" : "") +
            (real && p[0] <= Date.now() && p[1] > Date.now() ? "<span class='badge badge--live'>" + esc(T("LIVE")) + "</span>" : "") + (real ? newBadge(p) : "")));
        if (real && p[3]) top.appendChild(el("div", "guide__desc", esc(p[3])));
        // (2.0.3) a big guide's later programme: its plot asked now, shown if it is still the one chosen
        else if (real && TV.epg.plotOf) {
            var tok = descTok;
            TV.epg.plotOf(ch, p).then(function (d) { if (d && tok === descTok && visible) top.appendChild(el("div", "guide__desc", esc(d))); });
        }
    }
    var descTok = 0, aboutKey = "", aboutTimer = null;
    /* On a TV, under the title: the channel's logo with the hours and the time left, then what the guide says of the programme
       (age rating, genre, episode), its year and score, then its plot (the guide's, else TMDB's). What is missing takes no room. The
       later programme's own details, and TMDB's, are asked once you stay on it */
    function about(title, p, ch) {
        var tok = descTok, now = Date.now(), on = p && p[0] <= now && p[1] > now, logo = el("div", "guide__logo"),
            meta = el("div", "guide__meta", (TV.chNum(ch) ? "<span class='badge'>" + esc(TV.chNum(ch)) + "</span>" : "") +
                (p ? "<span>" + TV.dayName(new Date(p[0])) + " " + TV.hhmm(p[0]) + " – " + TV.hhmm(p[1]) + "</span>" : "") +
                (on ? "<span class='badge badge--live'>" + esc(T("LIVE")) + "</span>" : "") + (p ? newBadge(p) : "") + (on ? "<div class='bar'><i style='width:" + Math.round(TV.epg.progress(p) * 100) + "%'></i></div><span>" +
                    esc(T("{n} min left", { n: Math.max(1, Math.round((p[1] - now) / 60000)) })) + "</span>" : "")),
            facts = el("div", "guide__facts"), desc = el("div", "guide__desc"), more = null;
        TV.logoBox(logo, ch);
        TV.live.logoFits(logo, 44, 116);
        meta.insertBefore(logo, meta.firstChild);
        top.appendChild(meta);
        clearTimeout(aboutTimer);
        if (!p) { aboutKey = ""; return; }
        top.appendChild(facts);
        top.appendChild(desc);
        function draw() {
            var f = TV.epg.factsOf(p), m = more || {}, plot = f.plot || m.plot || "",
                ep = f.season && f.episode ? T("S{s} E{e}", { s: f.season, e: f.episode }) : f.episode ? "E" + f.episode : f.season ? "S" + f.season : "";
            TV.live.logoFits(logo, 44, 116);                        // (its logo may have come since)
            if (p[2].indexOf(f.name) >= 0) f.name = "";              // (the title says it already)
            var bits = [f.genre, ep, f.name, f.name.indexOf(m.year) < 0 ? m.year : "", m.vote ? "TMDB " + m.vote.toLocaleString(TV.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : ""].filter(Boolean);
            facts.innerHTML = (f.age ? "<span class='badge'>" + esc(f.age) + "</span>" : "") + bits.map(function (b) { return "<span>" + esc(b) + "</span>"; }).join("<span class='dot'></span>");
            facts.style.display = f.age || bits.length ? "" : "none";
            desc.textContent = plot;
            desc.style.display = plot ? "" : "none";
            desc.classList.toggle("is-short", title.offsetHeight > 70);          // a title on two lines: room for less
        }
        function here() { return tok === descTok && visible; }
        function ask() {
            Promise.all([TV.epg.picOf(ch, p), TV.epg.plotOf(ch, p)]).then(function () {
                if (!here()) return null;
                draw();
                return TV.epg.aboutOf(ch, p).then(function (m) { if (m && here()) { more = m; draw(); } });
            }).then(null, function (e) { TV.log("guide details: " + (e && e.message)); });
        }
        draw();
        var key = ch.id + "|" + p[0];
        if (key === aboutKey) ask(); else aboutTimer = setTimeout(ask, 300);
        aboutKey = key;
    }

    function pipOn() { return !!(TV.osd.pip && TV.osd.pip.on()); }
    function schedulePreview() {
        clearTimeout(previewTimer);
        var ch = chans[row];
        // Keep the Channel in the Guide: the one you were watching goes on behind, OK changes it (#35)
        // (2.5) nor on a phone, as in Live TV (js/live.js): a channel started by itself, with its sound, and its picture lay
        // across the middle of the grid
        if (!ch || TV.PHONE || playingId === ch.id || !TV.pref("autoPreview") || TV.pref("guideKeep") || pipOn()) return;
        previewTimer = setTimeout(function () {
            if (!visible) return;
            playingId = ch.id;
            TV.live.playChannel(ch, RECT);
        }, 900);
    }

    function load(picked) {
        catId = TV.pref("liveCat") || "all";
        if (catId === "recent") catId = "all";
        chans = D.channelsIn(catId);
        if (!chans.length && catId !== "all") { catId = "all"; chans = D.channelsIn("all"); }
        row = 0;
        var last = overlay ? overlay.ch.id : TV.pref("lastChannel");
        // the channel itself, or the line it is a copy of (its other qualities are one line: FHD, HD, SD)
        function isLast(c) { return c.id === last || !!(c.variants && c.variants.some(function (v) { return v.id === last; })); }
        for (var i = 0; i < chans.length; i++) if (isLast(chans[i])) { row = i; break; }
        /* the channel is not in the category: the whole list. Only as the guide opens over the player: a category you
           choose yourself is kept (12/12, iPhone: a category touched in the Guide opened from full screen did nothing, as
           long as no other channel was played) */
        if (picked && overlay) overlay.kept = true;
        if (overlay && !overlay.kept && chans[row] && !isLast(chans[row]) && catId !== "all") {
            catId = "all"; chans = D.channelsIn("all"); row = 0;
            for (var j = 0; j < chans.length; j++) if (isLast(chans[j])) { row = j; break; }
        }
        if (col) col.used(catId);
        t0 = startOfWindow(Date.now());
        focusTime = Date.now();
        scrollY = 0;
        drawRuler(); drawRows();
    }

    /* Every category (no longer only the first 60), by country when there are many: the same list as Live TV */
    /* Search the Guide (2.0): a title, a team, a show on every channel of the guide, the soonest first; OK on one: watch
       it when it is on, a reminder when it is to come */
    var lastFind = "";
    function searchGuide() {
        TV.editText({ value: lastFind, onDone: function (q) {
            q = String(q || "").trim();
            if (!q) return;
            lastFind = q;
            TV.toast(T("Searching the guide…"));
            var all = D.channelsIn("all");
            TV.epg.searchProgrammes(q, all, function (found) {
                if (!found.length) { TV.toast(T("Nothing in the guide for “{q}”", { q: q })); return; }
                var now = Date.now();
                TV.menu(T("“{q}” in the Guide", { q: q }), found.map(function (r) {
                    var on = r.p[0] <= now, when = on ? T("Now") : TV.dayName(new Date(r.p[0])) + " " + TV.hhmm(r.p[0]);
                    return { label: r.p[2], sub: r.ch.name + "  ·  " + when, icon: on ? "play" : "bell", run: function () {
                        if (on) { playingId = r.ch.id; TV.live.play(r.ch, all); return; }
                        var items = TV.reminders.items(r.ch, r.p);
                        TV.menu(r.p[2], [{ label: T("Watch {ch} Now", { ch: r.ch.name }), icon: "play", run: function () { playingId = r.ch.id; TV.live.play(r.ch, all); } }].concat(items));
                    } };
                }));
            });
        } });
    }
    // the playlist's category shown (not Favorites, All Channels nor one of your groups)
    function heldCat(id) {
        id = arguments.length ? id : catId;
        if (!id || id === "find" || id === "pick" || id === "fav" || id === "all" || id === "own" || String(id).indexOf("grp:") === 0) return null;
        var c = D.catOf({ cat: id });
        return c && c.kind ? c : null;
    }
    function toCategory() {
        if (col) { clearTimeout(previewTimer); zone = "cat"; TV.sound.tick(); markFocus(); return; }          // (3.6) beside the channels: they stay where they are
        row = 0; zone = "cat"; lens = false; catAt = 0; TV.sound.tick(); drawRows(); markFocus(); }
    function pickCategory() {
        TV.live.pickCategory(catId, function (c) { TV.setPref("liveCat", c.id); load(true); fillCol(); zone = "grid"; markFocus(); },
                             [{ id: "fav", name: T("Favorites") }, { id: "all", name: T("All Channels") }].concat(D.chanGroups().map(function (g) { return { id: "grp:" + g.id, name: g.name, count: g.ids.length }; }), TV.own && TV.own.show() ? [{ id: "own", name: T("Your Channels"), count: TV.own.count() }] : []));
    }

    /* (2.3) ◀ or ▶ held: a day before or after at the same hour, a day at a time while the key stays down, its name in a
       short message. Back as far as the channel's replay goes (as ◀), ahead as far as its guide goes (a week at most);
       short presses then go on from there. */
    var dayAt = 0, farDay = 0, pressAt = 0, pressFocus = 0;
    // the key's first press already moved one programme before it counted as held: the jump starts from before it
    function pressed() { pressAt = Date.now(); pressFocus = focusTime; }
    function dayLabel(t) {
        var a = new Date(), b = new Date(t), d = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
        if (d === 0) return T("Today");
        if (d === 1) return T("Tomorrow");
        if (d === -1) return T("Yesterday");
        try { return b.toLocaleDateString(TV.locale, { weekday: "long", day: "numeric", month: "long" }); } catch (e) { return TV.dayName(b); }
    }
    function dayJump(dir) {
        var ch = chans[row];
        if (!ch || Date.now() - dayAt < 800) return true;
        dayAt = Date.now();
        var now = Date.now(), target = (now - pressAt < 1500 ? pressFocus : focusTime) + dir * 86400000;
        var rc = TV.catchup ? TV.catchup.archOf(ch) : ch, back = Math.max(TV.epg.backMs(), rc && rc.arch && TV.catchup && TV.catchup.can(rc, now - 60000) ? Math.min(30, rc.arch) * 86400000 : 0);
        var off = dir < 0 ? target < now - back : target > now + 7 * 86400000 || (target > now + 24 * 3600000 && !TV.epg.range(ch, target - 3 * 3600000, target + 3 * 3600000).length);
        if (off) { TV.sound.edge(); return true; }
        focusTime = target; pressAt = 0;
        if (target > farDay) { var e = new Date(target); e.setHours(23, 59, 0, 0); farDay = e.getTime(); }
        t0 = startOfWindow(target - 30 * 60000);
        drawRuler(); drawRows();                              // the same hour kept: the next jump lands on it again
        TV.sound.tick();
        TV.toast(dayLabel(target));
        return true;
    }

    var view = {
        show: function () {
            TV.bg("");                    // (3.1) the picture of Home's last title stayed behind the channels
            if (!root) build();
            visible = true;
            layCol();
            sizeGrid();
            document.body.classList.add("in-guide");
            // From Live TV: the channel playing there goes on behind the grid, without starting again
            var on = TV.live.current();
            playingId = on ? on.id : null;
            load();
            fillCol();
            if (pipOn()) return;                              // (2.0) a video in the corner stays there: no picture here meanwhile
            if (on) TV.player.setRect(RECT);
            else if (!overlay && !TV.PHONE && TV.pref("guideKeep")) {      // from the player (#73), the channel already plays: nothing restarts
                var last = D.channel(TV.pref("lastChannel"));
                if (last) { playingId = last.id; TV.live.playChannel(last, RECT); }
            }
        },
        hide: function (next) {
            visible = false; clearTimeout(previewTimer); overlay = null;
            document.body.classList.remove("in-guide");
            // To Live TV: the channel goes on there (js/live.js finds it playing and keeps it)
            if (next === "live" && TV.live.current()) return;
            // (2.5) and Live TV told: it thought the channel still played, its picture stayed black without a Play button
            if (!TV.osd.playing() && !TV.multiview.isOpen()) { TV.player.stop(); playingId = null; TV.live.stopped(); }
        },
        enter: function () { zone = "grid"; lens = false; markFocus(); schedulePreview(); },
        // back from full screen (js/live.js): the channel that goes on, and the Guide's line on it (zapped in full screen,
        // the preview went back to the line left)
        playing: function (id) {
            playingId = id;
            for (var i = 0; i < chans.length; i++) if (chans[i].id === id) { if (i !== row) { row = i; drawRows(); markFocus(); } break; }
        },
        // the sleep timer (js/osd.js) stopped it: its mark goes, and no preview starts until you move
        stopped: function () { clearTimeout(previewTimer); playingId = null; if (visible) { drawRows(); markFocus(); } },
        blur: function () { markFocus(); },
        key: function (code) {
            var K = TV.KEY;
            if (zone === "cat" && col) {
                if (code === K.CH_LIST) { pickCategory(); return true; }
                var done = col.key(code); return done === null ? false : done;
            }
            if (zone === "cat") {
                if (code === K.DOWN) { zone = "grid"; lens = false; TV.sound.tick(); markFocus(); return true; }
                if (code === K.LEFT || code === K.RIGHT) {
                    if (lens) { if (code === K.LEFT) { TV.sound.edge(); return true; } lens = false; catAt = 0; TV.sound.tick(); markFocus(); return true; }
                    var n = catAt + (code === K.LEFT ? -1 : 1);
                    if (n < 0) { lens = true; TV.sound.tick(); markFocus(); return true; }       // left of the category: the magnifier
                    if (n > 1) { TV.sound.edge(); return true; }
                    catAt = n; TV.sound.tick(); markFocus(); return true;
                }
                if (code === K.UP) return false;
                TV.sound.edge(); return true;
            }
            switch (code) {
                case K.UP:
                    if (row === 0 && col) return false;
                    if (row === 0) { zone = "cat"; lens = false; TV.sound.tick(); markFocus(); return true; }
                    row--; TV.sound.tick(); drawRows(); schedulePreview(); return true;
                case K.DOWN: case K.CH_DOWN:
                    if (row >= chans.length - 1) { TV.sound.edge(); return true; }
                    row++; TV.sound.tick(); drawRows(); schedulePreview(); return true;
                case K.CH_UP: if (row > 0) { row--; drawRows(); schedulePreview(); } return true;
                case K.CH_LIST: if (col) toCategory(); else pickCategory(); return true;          // (2.2.1) the remote's channel list key: the categories
                case K.LEFT: {
                    if (TV.isHeld()) return dayJump(-1);              // (2.3) held: the day before
                    pressed();
                    var c = focusedCell(), p = c && c._p;
                    var target = p ? p[0] - 60000 : focusTime - 30 * 60000;
                    // as far back as the channel's replay goes (up to 30 days), else two hours
                    var rc = chans[row] && TV.catchup ? TV.catchup.archOf(chans[row]) : chans[row], back = Math.max(TV.epg.backMs(), rc && rc.arch && TV.catchup && TV.catchup.can(rc, Date.now() - 60000) ? Math.min(30, rc.arch) * 86400000 : 0);
                    // (2.4, a user's mail) as far back as it goes: the categories, without going up to the first channel
                    // (3.6) with the column: from what is on now already, on a channel that keeps no replay (nothing to watch before it)
                    if (target < Date.now() - back || (col && !(rc && rc.arch) && !TV.pref("guideBack") && (p ? p[0] : focusTime) <= Date.now())) { if (col) toCategory(); else { TV.sound.tick(); pickCategory(); } return true; }
                    focusTime = Math.max(target, t0 - 1);
                    if (focusTime < t0) { t0 -= 30 * 60000; drawRuler(); drawRows(); } else markFocus();
                    var c2 = focusedCell(); if (c2) focusTime = Math.max(c2._p[0], t0);
                    TV.sound.tick(); return true;
                }
                case K.RIGHT: {
                    if (TV.isHeld()) return dayJump(1);               // (2.3) held: the next day
                    pressed();
                    var cc = focusedCell(), pp = cc && cc._p;
                    focusTime = pp ? pp[1] + 1 : focusTime + 30 * 60000;
                    if (focusTime > Math.max(Date.now() + TV.epg.aheadMs(), farDay)) { focusTime = pp ? pp[0] : focusTime; TV.sound.edge(); return true; }
                    // as many hours on as it takes to see it: after a programme longer than the grid, one hour was not enough and
                    // the focus went back to the first programme in sight
                    var on = 0;
                    while (xOf(focusTime) > GRID_W - 200) { t0 += 60 * 60000; on++; }
                    if (on) { drawRuler(); drawRows(); } else markFocus();
                    TV.sound.tick(); return true;
                }
            }
            return false;
        },
        ok: function () {
            if (zone === "cat" && col) { col.ok(); return; }
            if (zone === "cat") { if (lens) TV.openSearch(); else if (catAt === 1) searchGuide(); else pickCategory(); return; }
            var ch = chans[row], c = focusedCell(), p = c && c._p;
            if (!ch) return;
            overlay = null;
            if (!p || (p[0] <= Date.now() && p[1] > Date.now()) || p[4]) { playingId = ch.id; TV.live.play(ch, chans); return; }
            // over, and the provider keeps it: its replay (issue #10); not one it marks as not kept (#75)
            if (p[1] <= Date.now() && !p[6] && TV.catchup && TV.catchup.can(ch, p[0])) { TV.catchup.play(ch, p); return; }
            if (p[1] <= Date.now()) { TV.toast(T("This program is over")); return; }
            TV.menu(p[2], [{ label: T("Watch {ch} Now", { ch: ch.name }), icon: "play", run: function () { playingId = ch.id; TV.live.play(ch, chans); } }].concat(remindItems(ch, p)));
        },
        /* From the full-screen player: the guide opens on that channel, which goes on playing behind it */
        openFrom: function (ch, ctx) {
            var tab = TV.shell.current();
            overlay = { ch: ch, ctx: ctx, tab: tab === "guide" ? "" : tab };
            playingId = ch.id;
            if (tab === "guide") { load(); zone = "grid"; markFocus(); } else TV.shell.go("guide", true);
        },
        /* Back: full screen again on the same channel, over the tab you came from */
        canBack: function () { return !!overlay; },                         // opened from full screen: the Back button shows (js/touch.js)
        /* (2.0) The mouse or a finger on a programme (js/touch.js): the focus goes straight to it. Walked to with the
           arrows, each press drew the rows again, the walk lost its target and went on up to the tabs: on a Steam Deck,
           the pointer moved over the guide opened Home. click: from the tabs too (a hover there leaves the tabs alone) */
        pointAt: function (el, click) {
            // the two buttons above the grid (the category, Search the Guide): a finger or the mouse presses them where
            // they are (the walk of arrows toward them did nothing: a tap on them was lost)
            // (3.6) the column: the mouse lights a line, a click or a tap opens it
            if (col && col.el.contains(el)) {
                if (TV.shell.focusOn() !== "view") { if (!click) return false; TV.shell.toView(); }
                if (!col.over(el)) return false;
                zone = "cat"; markFocus();
                return true;
            }
            var chip = el && el.closest && el.closest(".guide__top .chip");
            if (chip && (chip === catBtn || chip === findBtn)) {
                if (TV.shell.focusOn() !== "view") { if (!click) return false; TV.shell.toView(); }
                zone = "cat"; catAt = chip === findBtn ? 1 : 0; markFocus();
                return true;
            }
            var c = el && el.closest && el.closest(".gcell");
            if (!c || !c._p) return false;
            var at = -1;
            for (var k in cells) if (cells[k].indexOf(c) >= 0) { at = +k; break; }
            if (at < 0) return false;
            var ft = (Math.max(c._p[0], t0) + c._p[1]) / 2;
            if (TV.shell.focusOn() !== "view") { if (!click) return false; TV.shell.toView(); }
            row = at; zone = "grid"; focusTime = ft;
            if (!cells[row]) drawRows();
            markFocus(); schedulePreview();
            return true;
        },
        backHandled: function () {
            /* (2.2.1) Back down in the grid goes straight up to the category (the next Back: the tabs). Before, the
               category was only reached by going up channel by channel to the first one. */
            if (!overlay && zone === "grid" && (row > 0 || col) && !TV.PORTRAIT) { toCategory(); return true; }
            if (!overlay) return false;
            var o = overlay; overlay = null;
            TV.live.play(o.ch, o.ctx);
            if (o.tab) TV.shell.go(o.tab, true);
            return true;
        },
        // (2.4) the CH LIST key, or a key you gave it (js/app.js "categories")
        categories: function () { if (!visible) return false; if (col && zone !== "cat") toCategory(); else pickCategory(); return true; },
        // (2.4) OK held on the category's button: all its channels in Favorites (as in Live TV), hide it
        canHold: function () { return zone === "grid" ? !!chans[row] : zone === "cat" && col ? !!heldCat((col.item() || {}).id) : zone === "cat" && !lens && catAt === 0 && !!heldCat(); },
        longOk: function () {
            if (zone === "cat") {
                if (col) col.now();
                var hc = heldCat();
                if (hc) TV.categoryMenu(hc, function () { load(true); fillCol(); markFocus(); }, (col ? TV.live.pinItem(hc) : []).concat(TV.live.catFavItem(hc)));
                return;
            }
            var ch = chans[row], fav = D.isFav(D.favKey(ch));
            if (ch.own && TV.own) { TV.own.menu(ch, { after: function () { load(true); markFocus(); }, back: function () { TV.live.play(ch, chans); } }); return; }
            // the programme focused, kept by the provider: its replay first (issue #10)
            var c0 = focusedCell(), p0 = c0 && c0._p, replay = p0 && !p0[4] && !p0[6] && p0[0] <= Date.now() && TV.catchup && TV.catchup.can(ch, p0[0]);
            TV.menu(TV.chTitle(ch), (replay ? [{ label: p0[1] <= Date.now() ? T("Watch the Replay") : T("Start Over"), icon: "restart", run: function () { TV.catchup.play(ch, p0); } }] : []).concat([
                { label: T("Watch"), icon: "play", run: function () { TV.live.play(ch, chans); } }
            ]).concat(remindItems(ch, p0)).concat(TV.rec ? TV.rec.items(ch, p0 && !p0[4] ? p0 : null) : []).concat([
                { label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () { D.toggleFavOf(ch); } }
            ]).concat(TV.multiview.items(ch)).concat([
                { label: T("TV Guide for This Channel"), icon: "list", run: function () { TV.live.guideMenu(ch); } },
                { label: T("Change Category"), icon: "list", run: function () { pickCategory(); } },
                TV.channelHideItem(ch, function () { chans = D.channelsIn(catId); if (!chans.length && catId !== "all") { catId = "all"; chans = D.channelsIn("all"); } row = Math.max(0, Math.min(row, chans.length - 1)); drawRows(); })
            ]));
        }
    };

    /* ---------- reminders (2.0) ----------
       "Remind Me" on a programme to come, or on every airing of its title on that channel. A minute before it starts, a
       window offers to watch it, wherever you are in APL TV (not over a video: a word on the screen then). Kept on the
       screen: { id: channel, s: start (one programme) or 0 (every airing), t: title }. */
    var reminders = TV.load("reminders", []) || [], fired = {};
    function saveReminders() { TV.save("reminders", reminders); }
    function remindKey(r) { return r.id + "|" + (r.s || "*") + "|" + r.t; }
    function reminded(ch, p) { return reminders.some(function (r) { return r.id === ch.id && (r.s ? r.s === p[0] : r.t === p[2]); }); }
    function remind(ch, p, every) {
        reminders = reminders.filter(function (r) { return !(r.id === ch.id && (every ? !r.s && r.t === p[2] : r.s === p[0])); });
        reminders.push({ id: ch.id, s: every ? 0 : p[0], t: p[2] });
        saveReminders();
        TV.toast(every ? T("You'll be reminded of every “{title}” on {ch}", { title: p[2], ch: ch.name }) : T("You'll be reminded of “{title}” at {t}", { title: p[2], t: TV.hhmm(p[0]) }));
        if (visible) drawRows();
    }
    function unremind(ch, p) {
        reminders = reminders.filter(function (r) { return !(r.id === ch.id && (r.s ? r.s === p[0] : r.t === p[2])); });
        saveReminders();
        TV.toast(T("Reminder removed"));
        if (visible) drawRows();
    }
    function remindItems(ch, p) {
        if (!p || p[4] || p[0] <= Date.now() || ch.own) return [];
        if (reminded(ch, p)) return [{ label: T("Remove the Reminder"), icon: "bell", run: function () { unremind(ch, p); } }];
        return [{ label: T("Remind Me"), icon: "bell", run: function () { remind(ch, p, false); } },
                { label: T("Remind Me of Every “{title}”", { title: p[2] }), icon: "bell", run: function () { remind(ch, p, true); } }];
    }
    function checkReminders() {
        var now = Date.now(), keep = [];
        reminders.forEach(function (r) {
            var ch = D.channel(r.id);
            if (r.s) {
                if (r.s < now - 10 * 60000) return;                           // long gone: forgotten
                keep.push(r);
                if (ch && r.s - now <= 60000 && !fired[remindKey(r)]) { fired[remindKey(r)] = 1; ring(ch, r.t, r.s); }
                return;
            }
            keep.push(r);
            if (!ch) return;
            (TV.epg.range ? TV.epg.range(ch, now, now + 90000) : []).forEach(function (p) {
                var k = r.id + "|" + p[0];
                if (p[2] === r.t && p[0] - now <= 60000 && p[0] > now - 60000 && !fired[k]) { fired[k] = 1; ring(ch, r.t, p[0]); }
            });
        });
        if (keep.length !== reminders.length) { reminders = keep; saveReminders(); }
    }
    function ring(ch, title, start) {
        TV.log("reminder: " + title + " on " + ch.name);
        if (TV.notifyPhone) TV.notifyPhone(T("Starts at {t} on {ch}", { t: TV.hhmm(start), ch: ch.name }), title);
        if (TV.osd.isOpen()) { TV.toast(T("“{title}” starts at {t} on {ch}", { title: title, t: TV.hhmm(start), ch: ch.name }), true); return; }
        TV.alert({ title: title, message: T("Starts at {t} on {ch}", { t: TV.hhmm(start), ch: ch.name }), buttons: [
            { label: T("Watch"), run: function () { TV.live.play(ch, [ch]); } },
            { label: T("Later") }
        ] });
    }
    setInterval(checkReminders, 20000);
    TV.reminders = { items: remindItems, has: reminded, list: function () { return reminders.slice(); }, day: dayLabel };

    TV.epg.onUpdate(function () { if (visible && !TV.osd.isOpen() && !TV.multiview.isOpen()) drawRows(); });
    setInterval(function () { if (visible) { drawRuler(); } }, 60000);
    TV.views = TV.views || {};
    TV.views.guide = view;
    // a phone turned while the Guide shows: the grid made again at its new size
    if (TV.turned) TV.turned(function () { if (visible && root && !!col !== TV.catCol.on()) { layCol(); fillCol(); } else if (col && visible) col.fit(); sizeGrid(); if (visible && root) { drawRuler(); drawRows(); markFocus(); } });
})(window);
