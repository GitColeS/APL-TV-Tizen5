/* APL TV on a computer, a phone or a tablet (TV.TOUCH): the touch screen and the mouse work everywhere, as the remote does.
   - Tap or click a button, a card, a tab, a menu line: it is chosen (focused, then OK). Held 0.6 s: OK held.
   - Up and down (or the mouse wheel): the list or the page under the finger follows it and glides on, as in a phone
     app; it stops where you want. To the side: a row of cards scrolls; anywhere else, the tab before or after.
   - Two-finger tap, right click, a mouse's Back button or a swipe in from the left edge: Back. (2.0) A right click on a
     channel, a title, a programme or an episode: its menu (OK held), as a computer's right click.
   - A screen marked [data-own-touch] answers the finger itself (the movie player, js/osd.js: as YouTube's app).
   The app itself only knows the remote: a tap becomes the key presses that bring the focus to what was touched
   (a menu's own lines directly; elsewhere arrow presses toward it, silent), then OK. */
(function (global) {
    "use strict";
    if (!global.TV || !(TV.DESKTOP || TV.TOUCH)) return;          // a TV: the remote only
    var K = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009 };
    function key(code, type, rep) {
        var e;
        try { e = new KeyboardEvent(type || "keydown", { bubbles: true, cancelable: true, repeat: !!rep }); } catch (x) { return; }
        Object.defineProperty(e, "keyCode", { get: function () { return code; } });
        Object.defineProperty(e, "which", { get: function () { return code; } });
        e._aplPad = true;
        e._aplTouch = true;                       // made here (a tap, a hover): the mouse pointer stays in sight
        (document.activeElement || document.body || document).dispatchEvent(e);
    }
    function tap(code) { key(code, "keydown"); key(code, "keyup"); }
    /* The element that has the focus: the last one to take the "is-focused" mark (a row or a button left behind can keep
       its mark while the focus is elsewhere, the tabs for example) */
    var last = null;
    function seen(list) {
        for (var i = 0; i < list.length; i++) {
            var m = list[i], el = m.target;
            if (el.classList && el.classList.contains("is-focused") && !/(^|\s)is-focused(\s|$)/.test(m.oldValue || "")) {
                last = el;
                var k = String(el.className).split(" ")[0];          // a kind of item not listed in ITEMS: learned (below)
                if (k && /^[a-z][a-z0-9_-]*$/i.test(k) && !LEARNED[k]) { LEARNED[k] = 1; itemSel = null; }
            }
        }
    }
    var watch = new MutationObserver(seen);
    watch.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
    function focused() {
        seen(watch.takeRecords());                 // what a key press just changed, without waiting for the observer
        /* the player's menu (js/osd.js) is drawn again at each press: its lines are new, never "marked", so its focused
           line comes first (the mouse or the Steam Deck's pad over it walked from the page under the player, and the
           arrows closed the menu: Subtitles could not be chosen with the mouse) */
        var p = document.querySelector(".osd__pop.is-on .is-focused");
        if (p && p.getClientRects().length) return p;
        if (last && last.isConnected && last.classList.contains("is-focused") && onScreen(last)) return last;
        var f = document.querySelectorAll(".is-focused"), t = null;
        for (var i = f.length - 1; i >= 0 && !t; i--) if (onScreen(f[i])) t = f[i];
        return t;
    }
    /* On screen: a dialog that closed fades out and keeps its last button marked (an invisible "OK" in the middle of
       the screen); taken for the focus, a click's walk started from there */
    function onScreen(el) {
        if (!el.getClientRects().length) return false;
        var box = el.closest && el.closest(".alert, .menu");
        return !box || +getComputedStyle(box).opacity > 0;
    }
    function center(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r }; }
    function same(a, b) { return !!a && !!b && (a === b || a.contains(b) || b.contains(a)); }
    function quiet(fn) {
        var S = global.TV && TV.sound, keep = S && { tick: S.tick, edge: S.edge };
        if (S) { S.tick = function () {}; S.edge = function () {}; }
        try { return fn(); } finally { if (S) { S.tick = keep.tick; S.edge = keep.edge; } }
    }
    /* One arrow press toward the target, quiet: the new focused element, or null when nothing moved */
    function stepToward(cur, target) {
        return quiet(function () {
            /* (iPhone 08/12) from the tab bar into the page: Down, wherever the bar is (the tabs only answer Down to
               enter their page; on a phone, at the bottom, the walk pressed Up for nothing, then Left or Right along the
               bar, and a tap on a line of Settings opened Movies) */
            if (cur.closest && cur.closest(".tabs") && !(target.closest && target.closest(".tabs"))) {
                tap(K.DOWN);
                var inPage = focused();
                // (the page's item kept its mark while the bar had the focus: no change of mark to see)
                if (!inPage || (inPage.closest && inPage.closest(".tabs"))) {
                    var marked = document.querySelectorAll(".view.is-on .is-focused");
                    inPage = marked.length && onScreen(marked[marked.length - 1]) ? (last = marked[marked.length - 1]) : null;
                }
                return inPage && inPage !== cur ? inPage : null;
            }
            var a = center(cur), b = center(target), dx = b.x - a.x, dy = b.y - a.y, tried = [];
            if (Math.abs(dy) > Math.max(24, a.r.height / 2)) tried.push(dy > 0 ? K.DOWN : K.UP);
            if (Math.abs(dx) > Math.max(24, a.r.width / 2)) tried.push(dx > 0 ? K.RIGHT : K.LEFT);
            if (!tried.length) tried.push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? K.RIGHT : K.LEFT) : (dy > 0 ? K.DOWN : K.UP));
            // a row of buttons wrapped on two lines (a title's page on a phone): the arrows go along it, in its order
            if (cur.parentNode === target.parentNode) { var along = cur.compareDocumentPosition(target) & 2 ? K.LEFT : K.RIGHT; if (tried.indexOf(along) < 0) tried.push(along); }
            /* (2.1.3) aiming at something in the page: the presses stay in it. A tap on a page's title (above its first
               row) pressed Up, which took the focus to the tabs, and the Back arrow went away (js/app.js) */
            var sh = global.TV && TV.shell, stay = !!(sh && sh.inPage) && !(target.closest && target.closest("#top, .tabs"));
            for (var t = 0; t < tried.length; t++) {
                if (stay) sh.inPage(function () { tap(tried[t]); }); else tap(tried[t]);
                var now = focused();
                if (now && now !== cur) return now;
            }
            return null;
        });
    }
    /* The focus brought to what is under the finger: a menu or a dialog by its own line; elsewhere arrow presses toward
       it (the rows scroll as it moves, so its place is read again after each press). true: it has the focus now. */
    var walk = 0;
    function byTile(target, click) {
        // a page that focuses its items itself (the guide: its rows are drawn again at each arrow, js/guide.js pointAt)
        if (global.TV && TV.shell && TV.shell.pointAt && quiet(function () { return TV.shell.pointAt(target, !!click); })) return true;
        var s = global.TV && TV.topNav ? TV.topNav() : null;
        // (2.1) a phone: a page that takes a tap's focus itself (its rows: js/ui.js pointStrips)
        if (s && s.pointAt && s !== (TV.shell && TV.shell.screen) && quiet(function () { return s.pointAt(target, !!click); })) return true;
        if (!(s && s.tiles && s.tiles.length && typeof s.focus === "function")) return false;
        for (var i = 0; i < s.tiles.length; i++) if (same(s.tiles[i], target)) { if (s.index !== i) quiet(function () { s.focus(i); }); return true; }
        return false;
    }
    /* (2.1) A phone: an item of a list that scrolls by itself (js/ui.js natScroll), in the list in use: the focus goes
       straight to it (the list stays where the finger left it, and a channel 300 lines down is not 300 presses away) */
    function natPick(target) {
        if (!TV.NATIVE) return false;
        for (var e = target; e && e.nodeType === 1; e = e.parentNode) if (e._natPick) return quiet(function () { return e._natPick(target); });
        return false;
    }
    /* A line of a menu drawn again at each press (the players' menus, js/osd.js): the old line is gone after the first
       arrow, the new one is at the same place. Without it the walk aimed at a line no longer there (at 0,0): up and
       left, and the menu closed (a Steam Deck's pad over a live channel's Quality menu) */
    function again(pt) { var e = pickTarget(pt.x, pt.y); return (e && e.closest && e.closest(".osd__popitem")) || null; }
    function bringFocus(target, then) {
        var my = ++walk;
        giveMotion();
        /* (2.1) a phone: the keys' focus may still be on the tab bar (at the start, after Who's Watching or a question):
           a touch on the page takes it to the page first. The walk from the bar at the bottom went nowhere, and the first
           touch did nothing */
        var sh = TV.shell;
        if (TV.PORTRAIT && sh && sh.focusOn && sh.focusOn() === "tabs" && TV.topNav && TV.topNav() === sh.screen && target.closest &&
            !target.closest("#tabs") && target.closest(".views")) {
            sh.toView();
            if (sh.focusOn() === "tabs") return;            // Settings locked by a code: it is asked first
        }
        if (byTile(target, true)) { then(); return; }
        var cur = focused(), step = 0, pt = center(target);
        if (!cur) return;
        if (same(cur, target)) { then(); return; }
        if (natPick(target)) { then(); return; }
        (function next() {
            if (my !== walk) return;
            if (!target.isConnected && !(target = again(pt))) return;
            if (same(cur, target)) { then(); return; }
            if (natPick(target)) { then(); return; }      // (2.1) in the list in use now: straight to it
            var now = stepToward(cur, target);
            if (!now) return;
            cur = now;
            if (same(cur, target)) { then(); return; }
            if (++step < 60) global.requestAnimationFrame(next);
        })();
    }
    /* The same after a scroll, a few presses per frame (each press can cost 30 ms on a phone: all at once froze the
       screen half a second): hold() puts the page back where the finger left it after each frame's presses; a new
       touch stops it */
    function walkSoft(target, hold, done) {
        var my = ++walk;
        if (byTile(target)) { hold(); done(); return; }
        var cur = focused(), n = 0;
        (function frame() {
            if (my !== walk) return;
            var t0 = performance.now();
            while (cur && !same(cur, target) && n < 120 && target.isConnected && performance.now() - t0 < 10) { cur = stepToward(cur, target); n++; }
            hold();
            if (!cur || same(cur, target) || n >= 120 || !target.isConnected) { done(); return; }
            requestAnimationFrame(frame);
        })();
    }
    /* While the finger moves a list, its own glide (CSS transition, smooth scroll) is off; given back once it stops */
    var held = null;
    function takeMotion(el) {
        if (held && held !== el) giveMotion();
        if (!held) { held = el; el._tsTr = el.style.transition; el._tsSb = el.style.scrollBehavior; }
        el.style.transition = "none"; el.style.scrollBehavior = "auto";
    }
    function giveMotion() {
        var el = held;
        if (!el) return;
        held = null;
        el.style.transition = el._tsTr || ""; el.style.scrollBehavior = el._tsSb || "";
    }
    /* What a touch means: the element under it that can take the focus (a card, a button…) */
    function pickTarget(x, y) {
        var el = document.elementFromPoint(x, y);
        // (2.1) the strip along the left edge (Back with the finger, below): what is under it
        if (el && el === edgeEl) { edgeEl.style.visibility = "hidden"; el = document.elementFromPoint(x, y); edgeEl.style.visibility = ""; }
        if (!el || el === document.body || el === document.documentElement) return null;
        return el;
    }
    /* (2.0) What a tap presses: the item under the finger, else the nearest one within a finger's width (a tap just
       beside a card, between two buttons; about 3 mm on a phone) that is on top there. A featured title's or a title
       page's picture, title, logo and text press nothing (only their buttons play it). None: nothing to press (a row's
       title, a gap, the background: pressing what had the focus elsewhere opened the wrong thing, or played the film). */
    var ITEMS = ".card, .pode, .schip, .lcard, .ep, .pcard, .opc, .opf, .btn, .srow, .menu__item, .alert__btn, .gcell, .crow, .lrow, .osd__popitem, .dk__k, " +
                ".sfav__tile, .sfav__key, .setup__row, .tab, .chip, .pv__btn, .pv__tab, .osd__skip, .osd__nextcard, .mvt, .mvh, " +
                ".kb__key, .search__field, .who__p, .who__manage, .rate__b, .pin__k";
    var LEARNED = {}, itemSel = null;
    function items() { if (!itemSel) { var k = Object.keys(LEARNED); itemSel = ITEMS + (k.length ? ", ." + k.join(", .") : ""); } return itemSel; }
    function itemAt(x, y, el) {
        if (!el || !el.closest) return null;
        var sel = items(), it = el.closest(sel);
        if (it) return it;
        // (iPhone 08/12) Home's featured title: its picture, logo and text open its page (More Info), as a phone app's
        // banner; only Play plays it. A title page's picture and text press nothing (its buttons are right there).
        var hero = el.closest(".hero");
        if (hero) return el.closest(".hero__dots") ? null : hero.querySelector(".hero__btns .btn:not(.btn--primary)");
        if (el.closest(".detail__main, .detail__bg, .detail__scrim")) return null;
        // a gap between two cards is wider than the room above or under a row: more to the sides than up and down
        var RX = TV.PHONE ? 54 : TV.TOUCH ? 30 : 0, RY = TV.PHONE ? 30 : 18, best = null, bd = 1.0001;
        if (!RX) return null;
        var list = document.querySelectorAll(sel), inBar = !!el.closest(".tabs");
        for (var i = 0; i < list.length; i++) {
            // (iPhone 08/12) a tab only from inside the tab bar: a tap just above it (a gap, a row's title) changed the page
            if (!inBar && list[i].classList.contains("tab")) continue;
            var r = list[i].getBoundingClientRect();
            if (!r.width || r.bottom < y - RY || r.top > y + RY || r.right < x - RX || r.left > x + RX) continue;
            var dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0, dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
            var dd = Math.sqrt((dx / RX) * (dx / RX) + (dy / RY) * (dy / RY));
            if (dd >= bd) continue;
            var top = pickTarget(Math.max(r.left + 1, Math.min(r.right - 1, x)), Math.max(r.top + 1, Math.min(r.bottom - 1, y)));
            if (!top || !list[i].contains(top)) continue;             // under a menu, a page or the player: not this one
            best = list[i]; bd = dd;
        }
        return best;
    }

    /* ---------- (2.0) scrolling with the finger, as a phone app does ----------
       What scrolls is found from the finger up: a list of the app's own (js/ui.js VList, Grid, Strip, HList, the guide's
       channels: _tscroll, it makes what comes into view), a panel that scrolls itself (a menu: scrollTop), or a page that
       its view moves (style.transform). It follows the finger, glides on when let go, and stops where you want (a touch
       stops it). Once it stops, the focus goes quietly to what is now where it was, and the page stays where it is.
       To the side, outside a row that scrolls: the tab before or after (Home, Live TV, Guide…), one per swipe. */
    function zoom() { return parseFloat(document.documentElement.style.zoom) || 1; }
    function pxOf(v) { var m = /(-?[\d.]+)px/.exec(v || ""); return m ? +m[1] : 0; }
    function ownScroller(o) {
        return { kind: "own", el: o.el, get: o.get, min: function () { return 0; }, max: function () { return o.max(); },
                 set: function (v) { o.set(v); }, settle: o.settle, prepare: o.prepare, maxGlide: o.maxGlide };
    }
    function nativeScroller(e) {
        return { kind: "native", el: e, get: function () { return e.scrollTop; }, min: function () { return 0; },
                 max: function () { return Math.max(0, e.scrollHeight - e.clientHeight); }, set: function (v) { e.scrollTop = Math.round(v); } };
    }
    function pageScroller(e, axis) {
        var Y = axis === "y", lim = null;
        var back = !Y && TV.RTL && !TV.ltr(e);                              // Arabic: a row goes the other way (js/rtl.js)
        function cur() { return back ? pxOf(e.style.transform) : -pxOf(e.style.transform); }
        function bounds() {
            if (lim) return lim;
            var r = e.getBoundingClientRect(), z = zoom(), c = cur();
            var start = (Y ? r.top : back ? innerWidth - r.right : r.left) / z + c, size = Y ? e.scrollHeight : e.scrollWidth, end = Y ? innerHeight : innerWidth;
            var par = !Y && e.parentNode && e.parentNode.getBoundingClientRect ? e.parentNode.getBoundingClientRect() : null;
            if (par && par.width) end = Math.min(end, back ? innerWidth - par.left : par.right);                 // a row of chips inside its frame
            lim = { min: Math.min(0, c), max: Math.max(c, start + size + (Y ? 60 : 40) - end / z) };
            return lim;
        }
        return { kind: "page", el: e, prepare: function () {}, get: cur, min: function () { return bounds().min; }, max: function () { return bounds().max; },
                 set: function (v) { e.style.transform = Y ? "translateY(" + (-Math.round(v)) + "px)" : TV.tx(-Math.round(v), e); } };
    }
    function scrollerFor(t, axis) {
        for (var e = t; e && e.nodeType === 1 && e !== document.body; e = e.parentNode) {
            if (e.hasAttribute("data-own-touch")) return null;
            var o = e._tscroll, sc = null;
            if (o) { if (o.axis === axis && o.max() > 0) return ownScroller(o); continue; }
            if (axis === "y" && e.scrollHeight > e.clientHeight + 4 && (/menu__list/.test(e.className) || /auto|scroll/.test(getComputedStyle(e).overflowY))) return nativeScroller(e);
            var tr = e.style.transform || "";
            if (axis === "y" ? /translateY\(/.test(tr) : /translateX\(/.test(tr)) sc = pageScroller(e, axis);
            // a row of chips the remote has not moved yet (Films, Series: Calendar was out of reach on a phone)
            else if (axis === "x" && !tr && /chipstrip|sports__bar/.test(e.className)) sc = pageScroller(e, axis);   // (and Sports' days)
            if (sc && sc.max() > sc.min() + 2) return sc;
        }
        return null;
    }
    /* (2.1) A phone (TV.NATIVE): the finger on a list or a page that scrolls by itself (js/ui.js natScroll, a panel
       taller than its frame): the phone scrolls it, with its own glide and bounce, and nothing is done here */
    function natIn(t, axis) {
        for (var e = t; e && e.nodeType === 1 && e !== document.body; e = e.parentNode) {
            if (e.hasAttribute("data-own-touch")) return null;
            if (axis === "y" ? e.scrollHeight > e.clientHeight + 1 : e.scrollWidth > e.clientWidth + 1) {
                var cs = getComputedStyle(e), ov = axis === "y" ? cs.overflowY : cs.overflowX;
                if (ov === "auto" || ov === "scroll") return e;
            }
        }
        return null;
    }
    /* (2.1) Back from the screen's left edge, as on an iPhone. A page that scrolls by itself takes a sideways finger
       too (the phone decides at the first touch), so a strip along the left edge takes it first (css/tv2.css .tedge),
       over a page opened over the tabs (a title's page, a person, Settings' pages): the page follows the finger to the
       right, what is under it showing, and goes back once let go past a third of the screen or thrown; else it comes
       back. A tap there presses what is under it, and the finger up or down scrolls the page under it. */
    var edgeEl = null, canSlide = !!(global.CSS && CSS.supports && CSS.supports("translate", "1px"));
    // what goes back: a page over the tabs (the top one), or Settings' own pages (a tab of its own: js/settings.js)
    function edgeLayer() {
        if (onTabsScreen()) return TV.shell.current && TV.shell.current() === "settings" && TV.shell.canBack && TV.shell.canBack() ? "settings" : null;
        var ids = ["opinions", "podlisten", "podshow", "sheet", "person", "sfav", "match", "scal", "stab", "detail", "catalog", "ownpick"], best = null, bz = -1;      // (2.4.2) js/catalog.js
        for (var i = 0; i < ids.length; i++) {
            var e = document.getElementById(ids[i]), cs = e && getComputedStyle(e);
            if (!cs || cs.display === "none") continue;
            var z = +cs.zIndex || 0;
            if (z > bz) { bz = z; best = e; }
        }
        return best;
    }
    function edgeWanted() { return !!TV.shell && !(TV.osd && TV.osd.isOpen()) && !!edgeLayer(); }
    function edgeSync() { if (edgeEl && !(down && down.slide)) { var on = edgeWanted(); if (on !== edgeEl._on) { edgeEl._on = on; edgeEl.style.display = on ? "block" : "none"; } } }
    if (TV.NATIVE) {
        edgeEl = document.createElement("div");
        edgeEl.className = "tedge";
        document.body.appendChild(edgeEl);
        setInterval(edgeSync, 250);
    }
    // a page over the tabs: it follows the finger (translate: kept apart from its own opening animation's transform)
    function layerSlide(L) {
        L.style.transition = "none";
        L.classList.add("is-sliding");
        return {
            move: function (dx) { L.style.translate = TV.along(dx) + "px 0"; },              // (Arabic: from the right edge)
            finish: function (go, T, after) {
                L.style.transition = "translate " + T + "ms cubic-bezier(0.2, 0.8, 0.2, 1)";
                L.style.translate = (go ? TV.along(innerWidth) : 0) + "px 0";
                setTimeout(function () {
                    if (go) tap(K.BACK);
                    var still = getComputedStyle(L).display !== "none" && L.getClientRects().length;
                    L.style.transition = "none";
                    L.style.translate = "";
                    L.classList.remove("is-sliding");
                    // the page before, in the same place (a title's page opened from another): it comes in softly
                    if (go && still) { L.style.opacity = "0"; void L.offsetWidth; L.style.transition = "opacity 180ms ease"; L.style.opacity = ""; }
                    setTimeout(function () { L.style.transition = ""; }, 200);
                    if (after) after();
                }, T + 10);
            } };
    }
    function edgeStart(d, x) {
        d.edge = true;
        if (!canSlide) return;
        var L = edgeLayer(), h = L === "settings" ? TV.settings && TV.settings.edgeBack && TV.settings.edgeBack() : L ? layerSlide(L) : null;
        if (!h) { if (L === "settings") d.edge = false; return; }      // (Settings went back already, without its slide)
        d.slide = { h: h, x0: x, w: innerWidth, s: [[performance.now(), x]] };
        document.body.classList.add("is-edging");
    }
    function edgeMove(d, x) {
        var s = d.slide;
        s.h.move(Math.max(0, x - s.x0));
        s.s.push([performance.now(), x]);
        if (s.s.length > 8) s.s.shift();
    }
    function edgeEnd(d, x, cancel) {
        var s = d.slide, dx = Math.max(0, x - s.x0), a = s.s[0], b = s.s[s.s.length - 1];
        var vel = b[0] - a[0] > 10 && performance.now() - b[0] < 90 ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
        var go = !cancel && (dx > s.w * 0.33 || (vel > 0.3 && dx > 24));
        var T = go ? Math.round(TV.clamp((s.w - dx) / Math.max(0.9, vel), 120, 260)) : 240;
        s.h.finish(go, T, function () { document.body.classList.remove("is-edging"); edgeSync(); });
    }
    /* the last time something scrolled by itself (a touch while it glides only stops it, as on a phone); and the tab
       bar steps aside going down, comes back going up, as with the finger before */
    var natAt = 0;
    if (TV.NATIVE) document.addEventListener("scroll", function (e) {
        var t = e.target;
        if (!t || t.nodeType !== 1 || !t.classList) return;
        var Y = t.classList.contains("nat-y") || /auto|scroll/.test(getComputedStyle(t).overflowY) && t.scrollHeight > t.clientHeight;
        var v = Y ? t.scrollTop : t.scrollLeft, now = performance.now(), prev = Y ? t._natY || 0 : t._natX || 0;
        // still gliding fast: a touch now only stops it (nearly still, the end of a glide: a tap as well)
        if (Math.abs(v - prev) / Math.max(8, now - (t._natT || 0)) > 0.2) natAt = now;
        t._natT = now;
        if (Y) t._natY = v; else t._natX = v;
        if (!Y) return;
        // (2.1.3) a match's page keeps its Back button: its one-line board at the top has the room for it (js/sports.js)
        if (t.classList.contains("match__in")) { backAway(false); return; }
        // (3.7.1) the bounce at either end is no scrolling back
        var end = Math.max(0, t.scrollHeight - t.clientHeight);
        barFollow({ axis: "y" }, TV.clamp(v, 0, end), TV.clamp(prev, 0, end));
        // (a page's focus stays where it was: a tap takes it straight to what it touches, js/ui.js pointStrips)
    }, true);
    function snapshot() {
        var f = focused(), r = f && f.getBoundingClientRect();
        return f ? { el: f, x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }
    var drag = null, glide = null;
    /* The tab bar while a page scrolls (css/tv2.css .touch-bar): near the top, or scrolling back up, it shows; scrolling
       down, it steps aside. Only on the tabs' own screens; a key of the remote gives the bar back to the focus. */
    var barShown = false, ran = 0;
    function bar(on) {
        if (on === barShown) return; barShown = on; document.body.classList.toggle("touch-bar", on);
        // (2.1) a phone: the tabs' capsule shrinks to its circle scrolling down, opens again scrolling up (js/app.js)
        if (TV.PORTRAIT && TV.shell && TV.shell.barMini) TV.shell.barMini(!on);
    }
    TV.barShow = function () { bar(true); };
    function barFollow(d, v, prev) {
        if (d.axis !== "y") return;
        // (08/12) a title's page on a phone: the Back button steps aside the same way (css/tv2.css .tback.is-away)
        if (!onTabsScreen()) { if (TV.PHONE) backAway(v < 140 || v < prev - 3 ? false : v > prev + 3 ? true : null); return; }
        /* (3.7.1) a real move one way, not each hesitation of the finger (3 px): the bar closed and opened by turns */
        if (v < 140) { ran = 0; bar(true); return; }
        if ((v - prev) * ran < 0) ran = 0;
        ran += v - prev;
        if (ran < -60) bar(true); else if (ran > 60) bar(false);
    }
    function begin(sc, axis, at) {
        ++walk;                                         // a focus still on its way after the last scroll: stopped
        var d = { sc: sc, axis: axis, v0: sc.get(), p0: at, z: zoom(), samples: [[performance.now(), at]], before: snapshot() };
        takeMotion(sc.el);                              // (a menu glides by itself under the remote, CSS smooth: not under the finger)
        return d;
    }
    function follow(d, at) {
        var sc = d.sc, prev = sc.get();
        sc.set(TV.clamp(d.v0 - (at - d.p0) / d.z, sc.min(), sc.max()));
        barFollow(d, sc.get(), prev);
        d.samples.push([performance.now(), at]);
        if (d.samples.length > 10) d.samples.shift();
    }
    /* let go: the speed of its last tenth of a second goes on, slowing down (a phone's own glide) */
    function letGo(d) {
        var s = d.samples, now = performance.now(), i = s.length - 1, j = i, vel = 0;
        while (j > 0 && now - s[j - 1][0] < 110) j--;
        if (i > j && now - s[i][0] < 80) vel = -(s[i][1] - s[j][1]) / Math.max(8, s[i][0] - s[j][0]) / d.z;
        vel = TV.clamp(vel, -9, 9);
        if (Math.abs(vel) < 0.08) { settle(d); return; }
        if (d.sc.prepare) { playGlide(d, vel); return; }
        var last = performance.now(), sc = d.sc;
        glide = { d: d, vel: vel };
        (function frame() {
            glide.raf = requestAnimationFrame(function (t) {
                if (!glide || glide.d !== d) return;
                var dt = Math.min(40, t - last); last = t;
                var v = sc.get() + vel * dt, lo = sc.min(), hi = sc.max();
                vel *= Math.pow(0.9966, dt); glide.vel = vel;
                if (v <= lo || v >= hi) { v = TV.clamp(v, lo, hi); vel = 0; }
                barFollow(d, v, sc.get());
                sc.set(v);
                if (Math.abs(vel) > 0.03) { frame(); return; }
                glide = null;
                settle(d);
            });
        })();
    }
    /* The same glide played by the screen itself (a CSS transition: the compositor draws it at 60 frames a second even
       while the page is busy, which a frame-by-frame glide was not on a phone); what comes into view is made first */
    var TAU = 1 / -Math.log(0.9966);                   // ms: the glide's time constant (its speed falls by e in TAU)
    function playGlide(d, vel) {
        var sc = d.sc, from = sc.get(), dist = vel * TAU;
        if (sc.maxGlide && Math.abs(dist) > sc.maxGlide) { vel *= sc.maxGlide / Math.abs(dist); dist = vel * TAU; }
        var to = TV.clamp(from + dist, sc.min(), sc.max());
        if (Math.abs(to - from) < 2) { settle(d); return; }
        var T = Math.min(2400, TAU * Math.log(Math.max(1.5, Math.abs(vel) / 0.03)));
        if (Math.abs(to - from) < Math.abs(dist)) T = Math.max(180, T * Math.sqrt(Math.abs(to - from) / Math.abs(dist)));   // the end reached sooner
        sc.prepare(from, to);
        barFollow(d, to, from);
        var Y = d.axis === "y";
        sc.el.style.transition = "transform " + Math.round(T) + "ms cubic-bezier(0.1, 0.55, 0.25, 1)";
        sc.el.style.transform = Y ? "translateY(" + (-Math.round(to)) + "px)" : TV.tx(-Math.round(to), sc.el);
        glide = { d: d, css: true, to: to, timer: setTimeout(function () { if (!glide || glide.d !== d) return; glide = null; landed(d, to); }, T + 40) };
    }
    /* where a played glide is now (a touch stops it there) */
    function playedAt(d) {
        var m = /matrix(3d)?\(([^)]+)\)/.exec(getComputedStyle(d.sc.el).transform || ""), v = m ? m[2].split(",").map(parseFloat) : null;
        if (!v) return d.sc.get();
        return -(d.axis === "y" ? (m[1] ? v[13] : v[5]) : (m[1] ? v[12] : v[4]));
    }
    function landed(d, v) { d.sc.el.style.transition = "none"; d.sc.set(v); settle(d); }
    /* stopped: the focus on what is now where it was; a page stays where the finger left it */
    function settle(d) {
        var sc = d.sc;
        /* (2.3) the wheel stopped: what is under the mouse takes the focus once the page has settled (the mouse did not
           move), except back at the very top (Home's featured title, below) */
        var again = function () { if (d.mouse && TV.hoverAgain) TV.hoverAgain(); };
        if (sc.kind === "own") { giveMotion(); if (sc.settle) sc.settle(); again(); return; }
        var keep = sc.get(), b = d.before, inside = b && sc.el.contains(b.el);
        // a row of chips (categories) moved to the side: only seen, never chosen by the scroll itself
        if (d.axis === "x") { requestAnimationFrame(giveMotion); return; }
        var x = inside ? b.x : (b ? b.x : innerWidth / 2), y = inside ? b.y : innerHeight * 0.45, t = null;
        [0, 60, -60, 130, -130].some(function (off) { var c = pickTarget(d.axis === "y" ? x : x + off, d.axis === "y" ? y + off : y); if (c && sc.el.contains(c)) { t = c; return true; } return false; });
        // back at the very top: the page's first item (Home's featured title: its backdrop and the tab bar come back with it)
        if (d.axis === "y" && keep <= sc.min() + 2) {
            var first = Array.prototype.filter.call(sc.el.querySelectorAll(HOVER), function (e) { return e.getClientRects().length; })[0];
            if (first) t = first;
        }
        var t1 = performance.now();
        function hold() { sc.set(keep); }
        function done() {
            if (!(d.axis === "y" && keep <= sc.min() + 2)) again();
            if (TV.DEV) TV.log("touch: " + sc.kind + " scrolled to " + Math.round(keep) + ", focus followed in " + Math.round(performance.now() - t1) + " ms");
            requestAnimationFrame(function () { requestAnimationFrame(giveMotion); });
        }
        if (t && !(inside && same(b.el, t))) walkSoft(t, hold, done); else { hold(); done(); }
    }
    /* true: the list was still moving, and the touch only stops it. (iPhone 08/12) Nearly still (the end of a glide,
       which slows down for a second or two: under 40 pixels to go), it is a tap as well: the tap after a scroll did
       nothing, and was tried again */
    function stopGlide() {
        if (!glide) return false;
        var g = glide; glide = null;
        if (g.css) { var at = playedAt(g.d); clearTimeout(g.timer); landed(g.d, at); return g.to === undefined || Math.abs(g.to - at) > 40; }
        cancelAnimationFrame(g.raf);
        settle(g.d);
        return Math.abs(g.vel || 0) * TAU > 40;               // (what it would still glide: under 40 pixels, nearly still)
    }

    var down = null, wheel = null, wheelAt = 0, holdTimer = null;
    function isField(el) { return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable); }
    global.addEventListener("pointerdown", function (e) {
        if (isField(e.target)) return;
        // (2.1) a real field's own parts (js/ui.js TV.textField): its ✕, its eye, the space around its text
        var tfw = e.target && e.target.closest && e.target.closest(".tf");
        if (tfw) { e.preventDefault(); down = null; if (tfw._tap) tfw._tap(e.target); return; }
        var sheetBtn = e.target && e.target.closest && e.target.closest(".typesheet__btn");
        if (sheetBtn && sheetBtn._tap) { e.preventDefault(); e.stopPropagation(); down = null; sheetBtn._tap(); return; }
        // (2.1) typing, and a touch anywhere else: the typing ends with its text, and the touch goes on (2.0.3: a keyboard
        // closed by the phone's Back left the typing open, and every tap after it did nothing)
        if (TV.typingField && TV.typingField()) TV.endTyping();
        var tn = TV.topNav && TV.topNav();
        if (tn && tn.endTyping) tn.endTyping();
        // (2.0) the Back button at the top left (below): Back, and nothing under it is touched
        if (e.target && e.target.closest && e.target.closest(".tback")) { e.preventDefault(); e.stopPropagation(); down = null; backPress(); return; }
        // (2.1) a phone's page top (js/app.js paintHead): the switch Channels | Guide | Sports; your picture there or at the
        // top of Home: Settings, the profiles first (it opened Who's Watching, and Settings had no way in but the 8th tab)
        var hs = e.target && e.target.closest && e.target.closest(".seg__i[data-tab]");
        if (hs && TV.shell && TV.shell.openTab) { e.preventDefault(); e.stopPropagation(); down = null; TV.shell.openTab(hs.getAttribute("data-tab")); return; }
        /* (2.1.3) your picture: who is watching, + and a gear for the Settings, as a phone app's (it opened the Settings
           straight away: another profile was two pages away) */
        if (e.target && e.target.closest && e.target.closest(".who__close")) { e.preventDefault(); e.stopPropagation(); down = null; tap(K.BACK); return; }
        if (e.target && e.target.closest && e.target.closest(".phead__me, .home__me, .status__profile") && TV.shell && TV.shell.openTab) {
            e.preventDefault(); e.stopPropagation(); down = null;
            if (TV.askWho) TV.askWho(true, null, { settings: true, onSettings: function () { TV.shell.openTab("settings"); } }); else TV.shell.openTab("settings");
            return;
        }
        // (iPhone 08/12) the trailer's sound at the top of Home (js/home.js)
        if (e.target && e.target.closest && e.target.closest(".home__sound.is-on") && TV.homeSound) { e.preventDefault(); e.stopPropagation(); down = null; TV.homeSound(); return; }
        // a screen that answers the finger itself (the movie player: js/osd.js)
        if (e.target && e.target.closest && e.target.closest("[data-own-touch]")) { down = null; return; }
        // (3.4, a mail) a text field: its own right click (Paste), not Back
        if (e.button === 2 && isField(e.target)) { down = null; return; }
        if (e.button === 2) {
            e.preventDefault();
            // (2.0) a right click on a channel, a title, a programme or an episode: its menu, as OK held (what a
            // computer's right click does everywhere else); anywhere else: Back
            var ri = !(TV.osd && TV.osd.isOpen()) && itemAt(e.clientX, e.clientY, pickTarget(e.clientX, e.clientY));
            if (ri && ri.closest && ri.closest(MENU_ITEMS) && !ri.closest(".menu, .alert")) { down = null; okHeld(ri); return; }
            // a category's chip (Live TV, Movies, Series): its menu when it has one (Pin to the Front, hide it), else
            // Back as before (a right click on one went Back: pinning was only for a held left button)
            if (ri && ri.closest && ri.closest(".chip, .catcol .lrow") && !ri.closest(".menu, .alert")) {
                down = null;
                bringFocus(ri, function () { var s = TV.topNav && TV.topNav(); if (s && s.canHold && s.canHold()) okHeld(ri); else tap(K.BACK); });
                return;
            }
            tap(K.BACK); return;
        }
        if (e.button === 3) { e.preventDefault(); tap(K.BACK); return; }               // a mouse's own Back button
        if (e.button === 4) { e.preventDefault(); return; }
        if (!e.isPrimary) { if (down) { down.multi = true; unpress(down); } return; }
        var stopped = stopGlide() || (TV.NATIVE && performance.now() - natAt < 90);   // a touch on a gliding list stops it, and does nothing else
        var under = pickTarget(e.clientX, e.clientY);
        down = { edgeZone: !!edgeEl && e.target === edgeEl, x: e.clientX, y: e.clientY, at: Date.now(), target: under, item: itemAt(e.clientX, e.clientY, under), moved: false, multi: false, held: false, stopped: stopped, mouse: e.pointerType === "mouse" || (TV.DESKTOP && e.pointerType === "pen") };
        var d = down;
        clearTimeout(holdTimer);
        // (iPhone 08/12) the tab bar upright: its lens comes under the finger and follows it along the bar (js/app.js)
        if (TV.PORTRAIT && !d.mouse && under && under.closest && under.closest(".tabs__glass") && TV.shell && TV.shell.lensGrab && TV.shell.lensGrab(e.clientX)) d.bar = true;
        // (iPhone 08/12) what the finger is on shrinks a little at once, as a phone's buttons do: you see what the tap
        // will press before you lift it (a moment later, not on a list that the finger starts to scroll)
        if (!d.mouse && !stopped && d.item) d.pressT = setTimeout(function () { if (down === d && !d.moved && !d.multi) { d.pressed = d.item; d.item.classList.add("is-pressed"); } }, 70);
        holdTimer = setTimeout(function () {
            if (down !== d || d.moved || d.multi || d.stopped || !d.item || (TV.osd && TV.osd.isOpen())) return;
            d.held = true; unpress(d);
            okHeld(d.item);
        }, 600);
        e.preventDefault();
    }, true);
    var MENU_ITEMS = ".card, .pode, .lcard, .gcell, .ep, .mvt";
    function unpress(d) { if (!d) return; clearTimeout(d.pressT); if (d.pressed) { d.pressed.classList.remove("is-pressed"); d.pressed = null; } }
    function okHeld(item) {
        bringFocus(item, function () {
            // OK held: the remote's key kept down 0.7 s
            key(K.OK, "keydown");
            var n = 0, rep = setInterval(function () { if (++n > 14) { clearInterval(rep); key(K.OK, "keyup"); return; } key(K.OK, "keydown", true); }, 50);
        });
    }
    global.addEventListener("pointermove", function (e) {
        var d = down;
        if (!d || !e.isPrimary) return;
        if (d.bar) {
            if (!d.moved && Math.abs(e.clientX - d.x) > 20) { d.moved = true; clearTimeout(holdTimer); unpress(d); }
            TV.shell.lensMove(e.clientX);
            return;
        }
        if (d.drag) { follow(d.drag, d.axis === "y" ? e.clientY : TV.along(e.clientX, d.drag.sc.el)); return; }
        if (d.slide) { edgeMove(d, TV.along(e.clientX)); return; }
        if (d.edgeScroll) { d.edgeScroll.el.scrollTop = d.edgeScroll.top - (e.clientY - d.y) / zoom(); return; }
        if (d.moved) return;
        // (iPhone 08/12) a finger moves a little while it taps: about 10 points, as iOS allows (7 before: taps taken for a
        // scroll did nothing)
        var dx = e.clientX - d.x, dy = e.clientY - d.y, lim = d.mouse ? 12 : TV.PHONE ? 20 : 14;
        if (Math.abs(dx) <= lim && Math.abs(dy) <= lim) return;
        d.moved = true; clearTimeout(holdTimer); unpress(d);
        d.axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
        if (d.multi) return;
        if (d.edgeZone) {                                                                   // (2.1) the strip at the left edge
            if (d.axis === "x" && TV.along(dx) > 0) edgeStart(d, TV.along(e.clientX));
            else if (d.axis === "y") { var se = natIn(d.target, "y"); if (se) d.edgeScroll = { el: se, top: se.scrollTop }; }
            return;
        }
        if (!d.mouse && d.axis === "x" && (TV.RTL ? innerWidth - d.x : d.x) < 30 && TV.along(dx) > 0) { d.edge = true; return; }   // in from the left edge: Back
        if (TV.NATIVE && natIn(d.target, d.axis)) { d.native = true; return; }      // (2.1) the phone scrolls it
        // (a mouse dragged with its button down, a Steam Deck's trackpad clicked and moved: the same as a finger)
        var sc = d.target && scrollerFor(d.target, d.axis);
        if (sc) d.drag = begin(sc, d.axis, d.axis === "y" ? e.clientY : TV.along(e.clientX, sc.el));
    }, true);
    /* The tabs' own screens (Home, Live TV…): a swipe to the side changes tab. Anywhere else (a title's page, the
       player, a menu): it goes back, as a phone's back gesture, however light or strong */
    function onTabsScreen() { return TV.shell && TV.topNav && TV.topNav() === TV.shell.screen && !(TV.osd && TV.osd.isOpen()); }
    global.addEventListener("pointerup", function (e) {
        if (!down || !e.isPrimary) return;
        var d = down; down = null; clearTimeout(holdTimer); unpress(d);
        // the lens let go: the tab under it opens (a tap or a slide along the bar); on the page you are on, the tap does the rest
        if (d.bar) { if (TV.shell.lensDrop(true) || d.moved) return; }
        if (d.drag) { letGo(d.drag); return; }
        if (d.slide) { edgeEnd(d, TV.along(e.clientX)); return; }
        if (d.native || d.edgeScroll || (d.edgeZone && d.moved && !d.edge)) return;
        if (d.held) return;
        if (d.multi) { tap(K.BACK); return; }
        var dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (d.moved) {
            if (d.edge) { if (TV.along(dx) > 60 && Math.abs(dy) < 120) tap(K.BACK); return; }
            if (d.mouse) return;
            if (d.axis === "x") {
                if (Math.abs(dx) < 50) return;
                // (3.6) a list that changes to the side itself (js/multiview.js): it was closed, as by a phone's back gesture
                var on = TV.topNav && TV.topNav();
                if (on && on.swipe && on.swipe(TV.along(dx) < 0 ? 1 : -1)) return;
                // (iPhone 08/12) Home's featured title: the one before or after, as a phone app's banner
                var heroEl = onTabsScreen() && d.target && d.target.closest && d.target.closest(".hero"), hb = heroEl && heroEl.querySelectorAll(".hero__btns .btn");
                if (hb && hb.length > 1) { bringFocus(TV.along(dx) < 0 ? hb[hb.length - 1] : hb[0], function () { tap(dx < 0 ? K.RIGHT : K.LEFT); }); return; }
                /* (iPhone 08/12) upright, the tab bar is under the thumb: a swipe to the side changes tab no more (in the
                   Guide and Sports it took you away while you meant to scroll); in the Guide it walks through the hours */
                if (onTabsScreen() && TV.PORTRAIT) {
                    if (d.item && d.item.closest && d.item.closest(".guide")) {
                        var n = TV.clamp(Math.round(Math.abs(dx) / 110), 1, 6);
                        bringFocus(d.item, function () { for (var i = 0; i < n; i++) tap(dx < 0 ? K.RIGHT : K.LEFT); });
                    }
                }
                else if (onTabsScreen()) { if (TV.shell.step) TV.shell.step(TV.along(dx) < 0 ? 1 : -1, true); }
                else if (TV.osd && TV.osd.isOpen() && TV.osd.leave && !(TV.topNav && TV.topNav() !== TV.osd.screenNav)) TV.osd.leave();
                else tap(K.BACK);
                return;
            }
            if (Math.abs(dy) > 40) tap(dy < 0 ? K.DOWN : K.UP);                         // nothing scrolls there: one step
            return;
        }
        if (d.stopped) return;
        if (!d.target) return;
        // (2.0) the video in the corner (picture in picture, js/osd.js): a tap brings it back full screen, its ✕ closes it
        var pipHit = d.target.closest && d.target.closest(".pip");
        if (pipHit && TV.osd && TV.osd.pip && TV.osd.pip.on()) { if (d.target.closest(".pip__x")) TV.osd.pip.end(); else TV.osd.pip.full(); return; }
        // a menu open (js/ui.js TV.menu) and a tap beside its panel: closed, as Back does, as a phone's menus do (only
        // Back closed it, and the tap did nothing)
        if (d.target.closest && d.target.closest(".menu.is-open") && !d.target.closest(".menu__panel") && !(d.item && d.item.closest(".menu__panel"))) { tap(K.BACK); return; }
        // a tab: straight to its page (walking the arrows across the tabs opened each one on the way)
        var tabEl = d.item && d.item.classList.contains("tab") ? d.item : null;
        if (tabEl && TV.shell && TV.shell.tapTab && TV.shell.tapTab(tabEl)) return;
        // (2.1) a phone's Live TV: the channel's picture at its top, touched: full screen (js/live.js stageTap)
        if (TV.PORTRAIT && TV.live && TV.live.stageTap && onTabsScreen() && TV.live.stageTap(e.clientX, e.clientY)) return;
        // the player (Live TV): its channel list, buttons and picture answer a tap where it is (js/osd.js)
        if (TV.osd && TV.osd.isOpen() && TV.osd.tap && TV.osd.tap(d.item && d.item.closest(".osd") ? d.item : d.target)) return;
        if (!d.item) return;                                   // nothing to press there
        bringFocus(d.item, function () { tap(K.OK); });
    }, true);
    global.addEventListener("pointercancel", function (e) { var d = down; down = null; clearTimeout(holdTimer); unpress(d); if (d && d.slide) edgeEnd(d, TV.along(e.clientX), true); if (d && d.bar) TV.shell.lensDrop(false); if (d && d.drag) letGo(d.drag); }, true);
    global.addEventListener("contextmenu", function (e) { if (!isField(e.target)) e.preventDefault(); }, true);

    /* A mouse wheel or a touchpad (a Steam Deck's left trackpad): the list under the pointer glides to where the wheel
       sends it (a step of the wheel is no jump); elsewhere, the arrows */
    function wheelGlide(w) {
        if (w.anim) return;
        (function frame() {
            w.anim = requestAnimationFrame(function () {
                var cur = w.sc.get(), diff = w.target - cur;
                if (Math.abs(diff) < 0.6) { w.sc.set(w.target); w.anim = 0; return; }
                w.sc.set(cur + diff * 0.28);
                frame();
            });
        })();
    }
    global.addEventListener("wheel", function (e) {
        var horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
        var v = horiz ? (e.deltaX || e.deltaY) : e.deltaY;
        if (!v) return;
        if (e.target && e.target.closest && e.target.closest("[data-own-wheel]")) return;      // (2.5) js/sportscal.js: its list scrolls by itself, its month turns
        // (2.3) where the mouse is: the wheel says it too (a wheel turned before any move, after the keys: what is under
        // the mouse once it stops was looked for where the mouse had last moved, and another card took the focus)
        mouseX = e.clientX; mouseY = e.clientY;
        if (e.deltaMode === 1) v *= 40; else if (e.deltaMode === 2) v *= innerHeight;
        var axis = horiz ? "x" : "y";
        if (!wheel || wheel.axis !== axis || !wheel.sc.el.isConnected) {
            if (wheel) { clearTimeout(wheel.timer); cancelAnimationFrame(wheel.anim); settle(wheel); }
            var t = pickTarget(e.clientX, e.clientY), sc = t && scrollerFor(t, axis);
            wheel = sc ? begin(sc, axis, 0) : null;
            if (wheel) { wheel.target = wheel.sc.get(); wheel.mouse = true; }
        }
        if (wheel) {
            var w = wheel;
            var was = w.target;
            if (axis === "x") v = TV.along(v, w.sc.el);
            w.target = TV.clamp(w.target + v / w.z, w.sc.min(), w.sc.max());
            barFollow(w, w.target, was);
            wheelGlide(w);
            clearTimeout(w.timer);
            w.timer = setTimeout(function () { if (wheel === w) wheel = null; cancelAnimationFrame(w.anim); w.anim = 0; w.sc.set(w.target); settle(w); }, 260);
            return;
        }
        var now = Date.now();
        if (now - wheelAt < 120) return;
        wheelAt = now;
        tap(horiz ? (v > 0 ? K.RIGHT : K.LEFT) : (v > 0 ? K.DOWN : K.UP));
    }, { capture: true, passive: true });
    /* (2.0) A page down or up (a keyboard's keys, a Steam Deck's R4 / R5 in its desktop layout: desktop/keys.js): the
       list in the middle of the screen glides by most of a screen */
    TV.scrollPage = function (dir) {
        var t = pickTarget(innerWidth / 2, innerHeight * 0.6), sc = t && scrollerFor(t, "y");
        if (!sc) { tap(dir > 0 ? K.DOWN : K.UP); return; }
        var d = begin(sc, "y", 0), to = TV.clamp(sc.get() + dir * innerHeight * 0.75 / d.z, sc.min(), sc.max());
        if (sc.prepare) { sc.prepare(sc.get(), to); sc.el.style.transition = "transform 380ms cubic-bezier(0.2, 0.7, 0.3, 1)"; sc.el.style.transform = "translateY(" + (-Math.round(to)) + "px)"; glide = { d: d, css: true, timer: setTimeout(function () { if (glide && glide.d === d) { glide = null; landed(d, to); } }, 420) }; }
        else { sc.set(to); settle(d); }
    };

    /* (2.0) The mouse over the screen (a computer, a Steam Deck's trackpad): what is under it takes the focus, as in a
       computer's app; the page stays where it is meanwhile. Not the tabs nor the category chips (their focus opens them). */
    var HOVER = ".card, .pode, .schip, .lcard, .ep, .pcard, .btn, .srow, .menu__item, .alert__btn, .gcell, .crow, .lrow, .osd__popitem, .dk__k, .sfav__tile, .setup__row";
    var hoverAt = 0, hoverEl = null, hoverTimer = null, mouseX = -1, mouseY = -1;
    function hoverFocus(t) {
        if (down || drag || glide || (wheel && wheel.anim)) return;
        var target = t && t.closest && t.closest(HOVER);
        if (!target || !target.isConnected) return;
        var cur = focused();
        if (cur && same(cur, target)) return;
        // the pages moved by their views: kept where they are while the focus walks to what is under the pointer
        /* (2.3) the rows and lists that scroll themselves (a row of channels, the guide: _tscroll) stay where they are
           too, also when the page takes the focus there itself (byTile): a row of channels slid its card second from the
           left, the films' grid a row up, and the card left the mouse (another one came under it, then took the focus
           in turn, to the row's end). Back where they were with the focus kept (set(v, true)), a card cut by the edge
           too; a list that cannot keep it (the guide) slides as the arrows would. */
        var keep = [], tsKeep = [];
        for (var e = target; e && e.nodeType === 1 && e !== document.body; e = e.parentNode) {
            var tr = e.style && e.style.transform || "", ts = e._tscroll;
            if (ts && ts.el === e && ts.get && ts.set) tsKeep.push({ ts: ts, at: ts.get(), el: e, tn: e.style.transition });
            else if (/translateY\(/.test(tr) && !ts) keep.push({ el: e, tr: tr, tn: e.style.transition });
        }
        keep.concat(tsKeep).forEach(function (k) { k.el.style.transition = "none"; });
        /* (2.3) the mouse over the page while the keys are on the tabs (a tab just clicked): the page takes them, as a
           computer's app does (the card under the mouse stayed unlit until a click). Not Settings locked by a code. */
        var sh = TV.shell;
        if (sh && sh.focusOn && sh.focusOn() === "tabs" && sh.canEnter && sh.canEnter() && TV.topNav && TV.topNav() === sh.screen &&
            target.closest(".views") && !target.closest("#tabs")) {
            quiet(function () { sh.toView(); });
            cur = focused();
        }
        var pt = center(target), tiled = false;
        function walk() {
            if (tiled) { byTile(target); return; }
            var c = focused(), n = 0;
            while (c && n++ < 40) {
                if (!target.isConnected && !(target = again(pt))) break;      // a player's menu drawn again (above)
                if (same(c, target)) break;
                c = stepToward(c, target);
            }
        }
        if (byTile(target)) tiled = true;
        // only from the view's own content (not from the tabs: the arrows there would open other pages)
        else if (cur && !(cur.closest && cur.closest(".tab"))) walk();
        keep.forEach(function (k) { k.el.style.transform = k.tr; });
        tsKeep.forEach(function (k) {
            var ts = k.ts, now = ts.get();
            if (now === k.at) return;
            ts.set(k.at, true);
            var f = focused();
            if (!(f && target && same(f, target))) { ts.set(now); walk(); }
        });
        requestAnimationFrame(function () { keep.concat(tsKeep).forEach(function (k) { k.el.style.transition = k.tn; }); });
        /* (2.3) the page left near its top: the tab bar stays in sight (the focus in the rows hid it, as the remote's does,
           and the mouse had no tabs left to click) */
        if (onTabsScreen()) { var py = 0; keep.forEach(function (k) { py = Math.min(py, pxOf(/translateY\(([^)]*)\)/.exec(k.tr || "") ? RegExp.$1 : "")); }); if (py > -140) bar(true); }
    }
    /* (2.3) the tab bar back under the mouse: in place at once (it slid down 30 to 40 pixels, and a click on a tab as it
       came landed under it, on the page: the click was lost), fading in */
    var topTimer = null;
    function topBack() {
        var tb = document.getElementById("top");
        if (!tb || (!tb.classList.contains("is-hidden") && (barShown || !document.body.classList.contains("in-rows")))) return;
        tb.style.transition = "opacity 160ms ease";
        tb.classList.remove("is-hidden");
        bar(true);
        clearTimeout(topTimer);
        topTimer = setTimeout(function () { tb.style.transition = ""; }, 400);
    }
    // (a computer: a pen counts as a mouse; X11 reports some pointers so)
    function mouseLike(e) { return e.pointerType === "mouse" || (TV.DESKTOP && e.pointerType === "pen"); }
    /* (2.3) at the next picture (16 ms), not 90 ms after the mouse stopped: the focus follows the mouse as it moves, as in
       a computer's app (it waited for the mouse to rest on a card, which felt late) */
    function hoverSoon() {
        if (hoverTimer) return;
        hoverTimer = requestAnimationFrame(function () { hoverTimer = null; hoverFocus(hoverEl); });
    }
    global.addEventListener("pointermove", function (e) {
        if (!mouseLike(e) || e.buttons) return;
        mouseX = e.clientX; mouseY = e.clientY;
        // (2.3) the mouse up at the top of the window: the tab bar comes back, as a computer's app shows its menu bar
        if (e.clientY / zoom() < 140 && onTabsScreen()) topBack();
        var t = pickTarget(e.clientX, e.clientY);
        if (t === hoverEl) return;
        hoverEl = t;
        hoverSoon();
    }, true);
    // (2.3) a page scrolled by the wheel: what is under the mouse once it stops takes the focus (the mouse did not move)
    TV.hoverAgain = function () {
        if (!shown || mouseX < 0) return;
        hoverEl = pickTarget(mouseX, mouseY);
        hoverSoon();
    };
    // the mouse pointer: shown when the mouse moves, hidden as soon as the keys, a gamepad or a finger are used
    var shown = false;
    // (2.3) is-mouse: the focus' zoom quick and without its bounce while the mouse leads (css/tv2.css)
    function cursor(on) { if (on === shown) return; shown = on; document.documentElement.style.cursor = on ? "" : "none"; document.documentElement.classList.toggle("is-mouse", on); }
    cursor(false);
    global.addEventListener("pointermove", function (e) { if (e.pointerType === "mouse" || (TV.DESKTOP && e.pointerType === "pen")) cursor(true); }, true);
    global.addEventListener("keydown", function (e) { if (!e._aplTouch) { cursor(false); bar(false); } }, true);
    global.addEventListener("pointerdown", function (e) { if (e.pointerType !== "mouse") cursor(false); }, true);

    /* (2.0) A Back button at the top left, wherever Back does something (a channel full screen, the guide, a title's
       page, Settings, a menu): it shows while the mouse moves and after a tap, as a video player's controls do, and
       steps aside when the keys, the remote or a gamepad are used. Without it a mouse alone was stuck in a channel:
       only the right click went back, and nobody guesses that. Not on the tabs' own screens (nothing to go back to),
       nor in the movie player (it has its own: js/osd.js .osd__tclose). A screen whose Back does nothing says so
       with noBack() (the profile picker at the start). */
    var tb = document.createElement("div"), tbOn = false, tbUntil = 0, tbTick = null, tbOver = false, tbMoveAt = 0;
    tb.className = "tback";
    tb.innerHTML = TV.icon("chevron", 44);
    tb.addEventListener("pointerenter", function () { tbOver = true; });
    tb.addEventListener("pointerleave", function () { tbOver = false; });
    (document.body || document.documentElement).appendChild(tb);
    function backUseful() {
        var s = TV.topNav && TV.topNav();
        if (!s) return false;
        if (onTabsScreen()) return !!(TV.shell.canBack && TV.shell.canBack());
        if (s.noBack && s.noBack()) return false;
        if (document.querySelector(".osd.is-on[data-own-touch]")) return false;
        if (document.body.classList.contains("is-booting")) return false;
        // (iPhone 08/12) upright, a menu open: a tap beside it closes it, as a phone's own menus; the button sat over
        // the Guide's "All Channels"
        if (TV.PORTRAIT && document.querySelector(".menu.is-open")) return false;
        // (2.1) a question open (Pick Up Where You Left Off…): its own buttons answer it; the arrow sat over the page's title
        if (TV.PORTRAIT && document.querySelector("#alert.is-open")) return false;
        return true;
    }
    /* (08/12) stepped aside while a page scrolls down (barFollow); another screen brings it back */
    var tbAway = false, tbScreen = null;
    function backAway(on) { if (on === null || on === tbAway) return; tbAway = on; tb.classList.toggle("is-away", on); }
    function tbCheck() {
        var s = TV.topNav && TV.topNav();
        if (s !== tbScreen) { tbScreen = s; backAway(false); }
        // (iPhone 08/12) a phone held upright: it stays while Back does something, as a phone app's back arrow
        var on = (tbOver || Date.now() < tbUntil || TV.PORTRAIT) && backUseful();
        if (on !== tbOn) { tbOn = on; tb.classList.toggle("is-on", on); if (on && TV.t) tb.title = TV.t("Back"); }
        // (2.1) a phone's page top makes room for it at its left (css/tv2.css .has-tback .phead)
        document.documentElement.classList.toggle("has-tback", !!(on && TV.PORTRAIT && onTabsScreen()));
        // the channel list open over the picture: the button beside it, not over its title
        if (on) tb.classList.toggle("is-aside", !!document.querySelector(".osd.is-on.has-list, .mvui.is-on .osd__list.is-start") && !TV.PORTRAIT);
        if (!tbOver && Date.now() >= tbUntil && tbTick) { clearInterval(tbTick); tbTick = null; }
    }
    /* The button pressed. A channel full screen with nothing open over it: out at once (the remote's Back first hides
       the bar, then a second press leaves; with the mouse that looked like a button doing nothing, and after the guide
       it took three). The channel list or a menu open: closed first, as Back does. */
    function backPress() {
        var o = TV.osd, q = document.querySelector(".osd.is-on"), s = TV.topNav && TV.topNav();
        // a screen whose Back key first walks the focus somewhere (Sports favourites: to Continue) goes back at once
        if (s && s.backPress) { TV.sound.back(); s.backPress(); setTimeout(tbCheck, 150); return; }
        if (o && o.isOpen() && o.leave && TV.topNav && TV.topNav() === o.screenNav && q && !q.classList.contains("has-list") && !q.querySelector(".osd__pop.is-on")) { TV.sound.back(); o.leave(); }
        else tap(K.BACK);
        setTimeout(tbCheck, 150);
    }
    if (TV.turned) TV.turned(function () { tbCheck(); });        // (3.8.1) turned without a tap: the upright page's arrow stayed over the player's own
    function tbWake(ms) {
        tbUntil = Math.max(tbUntil, Date.now() + ms);
        tbCheck();
        // the screen under it can change (a card opened, Back pressed): looked at again while it may show
        if (!tbTick) tbTick = setInterval(tbCheck, 250);
    }
    TV.backButton = { check: tbCheck };
    if (TV.PHONE) setInterval(function () { if (TV.PORTRAIT) tbCheck(); }, 300);
    global.addEventListener("pointermove", function (e) {
        if (!mouseLike(e) || Date.now() - tbMoveAt < 150) return;
        tbMoveAt = Date.now();
        tbWake(3000);
    }, true);
    global.addEventListener("pointerup", function (e) { tbWake(mouseLike(e) ? 3000 : 4000); }, true);
    global.addEventListener("keydown", function (e) { if (!e._aplTouch) { tbUntil = 0; tbOver = false; tbCheck(); } }, true);
    // touch scrolling and pinch zoom are the app's own: the page itself never moves
    var st = document.createElement("style");
    // (a message at the bottom, even faded out, never takes a finger meant for the list under it)
    st.textContent = "html, body { touch-action: none; user-select: none; -webkit-user-select: none; } input, textarea { user-select: text; -webkit-user-select: text; } .toast { pointer-events: none; }";
    (document.head || document.documentElement).appendChild(st);
})(window);
