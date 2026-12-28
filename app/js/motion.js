/* ============================================================
   motion.js: (2.6) how APL TV moves from one screen to the next.

   One hand for everything. A thing that arrives fades in and comes to rest
   on one curve; a thing that leaves goes back the way it came, sooner. The
   same action always gives the same movement:
     another tab       the page in front fades, the next one comes from the
                       side of its tab, in one piece
     a page opened     its picture appears, its words rise to their place;
                       Back lets them down and shows the page before
     a menu, a window  it opens from just under its size
     Play              the page goes dark (a theme may close a curtain), the
                       film comes up, then only its controls
     the focus         the card grows, nothing else
   What does not change from one screen to the next (a theme's scenery, the
   tabs) does not move.

   Only transform and opacity, moved by the screen's own chip (animate()),
   on one or two layers, and nothing kept once it is over: a movement never
   waits for the page nor holds it back, the remote answers during it. Not
   with Reduce Motion nor in Light Mode (html.is-lively, js/look.js), nor on
   a screen too old for animate(). The same curve and times for the styles:
   css/motion.css.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, html = document.documentElement;
    var REST = "cubic-bezier(0.25, 1, 0.5, 1)", FADE = "cubic-bezier(0.33, 0, 0.4, 1)";
    var OUT_MS = 120, IN_MS = 300, RISE = 28, AFTER = 100, LATE = 180;          // AFTER, LATE (a page over another): the words of what comes wait until those of what goes are gone
    var can = !!(global.Element && Element.prototype.animate);

    function body() { return document.body.classList; }
    function on() { return can && html.classList.contains("is-lively") && !document.hidden; }
    function phone() { return html.classList.contains("is-phone"); }
    function edging() { return body().contains("is-edging"); }      // the page went with the finger already (js/touch.js)
    // what arrives: as the page has it once the movement is over
    function come(e, frames, ms, ease, wait) {
        if (!e) return null;
        try { return e.animate(frames, { duration: ms, easing: ease || REST, delay: wait || 0, fill: "backwards" }); } catch (x) { return null; }
    }
    // what leaves: held at its last frame until done() has put it away, so it never shows again for a frame
    function gone(e, frames, ms, ease, done) {
        var a = null, over = false;
        function end() { if (over) return; over = true; done(); if (a) try { a.cancel(); } catch (x) {} }
        try { a = e.animate(frames, { duration: ms, easing: ease || FADE, fill: "both" }); a.onfinish = end; } catch (x) {}
        setTimeout(end, ms + 120);
        return end;
    }

    /* ---------- a page opened, and Back ----------
       Their code only puts is-open on and off: seen here before the screen is drawn. kind 1: a page. 2: a menu */
    var KINDS = { detail: 1, person: 1, catalog: 1, ownpick: 1, sfav: 1, match: 1, dlpage: 1, sheet: 1, opinions: 1, podshow: 1, podlisten: 1, menu: 2 }, away = [];
    // its words and rows, in one piece (its picture and its shade stay where they are)
    function parts(root) {
        var l = [], c = root.children, i, t;
        for (i = 0; i < c.length; i++) {
            if (/__(bg|scrim|shade|pic)\b/.test(c[i].className) || !c[i].offsetHeight) continue;
            t = global.getComputedStyle(c[i]).transform;
            if (!t || t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)") l.push(c[i]);
        }
        return l;
    }
    function stay(root) { away = away.filter(function (l) { if (l.root !== root) return true; l.end(); return false; }); }       // opened again meanwhile
    function enter(root, kind) {
        stay(root);
        root._came = null;
        if (!on() || edging() || phone() || body().contains("is-booting")) return;       // (a phone's come from the side: css/tv2.css pushIn)
        if (kind === 2) {
            come(root, [{ opacity: 0 }, { opacity: 1 }], OUT_MS, FADE);
            come(root.firstElementChild, [{ transform: "translate(-50%, -50%) scale(0.95)" }, { transform: "translate(-50%, -50%) scale(1)" }], IN_MS);
            return;
        }
        root._came = come(root, [{ opacity: 0 }, { opacity: 1 }], 240, FADE);
        if (root.id === "detail") return;                       // its words come once they are known (css/motion.css is-arriving)
        parts(root).forEach(function (e) {
            come(e, [{ opacity: 0 }, { opacity: 1 }], IN_MS, FADE, LATE);
            come(e, [{ transform: "translateY(" + RISE + "px)" }, { transform: "translateY(0px)" }], IN_MS + 120, REST, LATE);
        });
    }
    function leave(root, kind) {
        stay(root);
        if (!on() || edging() || body().contains("is-fullscreen") || body().contains("is-booting")) return;
        root.classList.add("is-leaving");
        var l = { root: root }, held = [];
        // its words first, then its picture: the words of two pages are never seen one through the other
        function hold(e, frames, ms) { try { held.push(e.animate(frames, { duration: ms, easing: FADE, fill: "both" })); } catch (x) {} }
        if (kind === 2) hold(root.firstElementChild, [{ transform: "translate(-50%, -50%) scale(1)" }, { transform: "translate(-50%, -50%) scale(0.97)" }], OUT_MS);
        else if (phone()) hold(root, [{ transform: "none" }, { transform: TV.tx(70) }], 200);
        else (root.id === "detail" ? [].slice.call(root.querySelectorAll(".detail__main > *, .detail__section")) : parts(root)).forEach(function (e) { hold(e, [{ opacity: 1 }, { opacity: 0 }], OUT_MS); });
        l.end = gone(root, kind === 2 || phone() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], kind === 2 ? OUT_MS : phone() ? 200 : 280, FADE, function () {
            root.classList.remove("is-leaving");
            held.forEach(function (h) { try { h.cancel(); } catch (x) {} });
            away = away.filter(function (x) { return x !== l; });
        });
        away.push(l);
    }
    if (can && global.MutationObserver) {
        var watch = new MutationObserver(function (list) {
            var done = [];
            list.forEach(function (m) {
                var r = m.target, was = r._isOpen, now = r.classList.contains("is-open");
                if (done.indexOf(r) >= 0) return;
                done.push(r);
                r._isOpen = now;
                if (was && !now) leave(r, KINDS[r.id]); else if (now && !was) enter(r, KINDS[r.id]);
            });
        });
        TV.motionWatch = function (r) { if (r && !r._watched && KINDS[r.id]) { r._watched = true; r._isOpen = r.classList.contains("is-open"); watch.observe(r, { attributes: true, attributeFilter: ["class"] }); } };
        Object.keys(KINDS).forEach(function (id) { TV.motionWatch(document.getElementById(id)); });
    }
    // a picture that comes to rest (js/ui.js TV.bg: the banner's; js/detail.js: a title's). late: its page was there before it
    function settle(e, late) {
        if (!on()) return;
        come(e, [{ transform: "scale(1.04)" }, { transform: "scale(1)" }], 1100);
        if (late) come(e, [{ opacity: 0 }, { opacity: 1 }], IN_MS, FADE);
    }

    /* ---------- another tab: the page in front fades, the next one comes from the side of its tab (js/app.js go) ---------- */
    var going = null;
    function page(view, dir, old) {
        if (going) { going(); going = null; }
        if (!on() || !view) return;
        // (not from Live TV nor the Guide: the picture behind their page is the channel's, already gone)
        var cross = old && old !== view && !phone() && !/v-(live|guide)/.test(old.id) && !body().contains("is-booting");
        if (cross) {
            old.classList.add("is-going");
            going = gone(old, [{ opacity: 1 }, { opacity: 0 }], OUT_MS, FADE, function () { old.classList.remove("is-going"); });
        }
        // Live TV and the Guide shade the picture themselves: without them it is seen again with the next page, not before
        if (old && old !== view && /v-(live|guide)/.test(old.id)) ["bgImgA", "bgImgB"].forEach(function (id) {
            var e = document.getElementById(id);
            if (e) { e.classList.add("is-cut"); setTimeout(function () { e.classList.remove("is-cut"); }, AFTER + 40); }
        });
        come(view, [{ opacity: 0 }, { opacity: 1 }], IN_MS, FADE, cross ? AFTER : 0);
        come(view, [{ transform: TV.tx((dir || 0) * (phone() ? 28 : 56)) }, { transform: TV.tx(0) }], IN_MS + 120, REST, cross ? AFTER : 0);
    }

    /* ---------- the light under the tab you are on glides to the next one (js/app.js paintTabs) ---------- */
    var pill = null, pillOn = false, pillAt = 0;
    function tab(bar, e) {
        if (!bar || html.classList.contains("is-portrait")) return;
        if (!on()) { bar.classList.remove("has-pill"); return; }
        if (!pill || pill.parentNode !== bar) { pill = el("i", "tabs__pill"); pillOn = false; bar.insertBefore(pill, bar.firstChild); }
        bar.classList.add("has-pill");
        if (!e) { pill.classList.remove("is-on"); pillOn = false; return; }
        var g = parseFloat(e.style.getPropertyValue("--grow")) || 1.08, w = e.offsetWidth, h = e.offsetHeight, gw = w * g, gh = h * g;
        // to the next tab it glides; further (a color button, a page opened from elsewhere) it does not cross the words between
        var at = [].indexOf.call(bar.children, e), far = pillOn && Math.abs(at - pillAt) > 1;
        pillAt = at;
        if (far) { bar.classList.add("is-far"); setTimeout(function () { bar.classList.remove("is-far"); }, 60); }          // (for this move only)
        if (far) { pillOn = false; come(pill, [{ opacity: 0 }, { opacity: 1 }], 240, FADE); }
        if (!pillOn) { pill.style.transition = "none"; }
        pill.style.width = gw + "px"; pill.style.height = gh + "px";
        pill.style.transform = TV.tx(e.offsetLeft - (gw - w) / 2, bar) + " translateY(" + (e.offsetTop - (gh - h) / 2) + "px)";          // (3.1) TV.tx: from the right in Arabic
        if (!pillOn) { void pill.offsetWidth; pill.style.transition = ""; }
        pill.classList.add("is-on"); pillOn = true;
    }

    /* ---------- Play (js/osd.js vodPlay, js/player.js) ----------
       The page stays as it is while the dark, or a theme's curtain, comes over it (is-covering), and only then goes. The
       player's controls wait for the film (is-coming), or for a second and a half: a slow film shows its title. */
    var dark = null, veil = false, ready = false, coverT = null, waitT = null, spinT = null, giveT = null, blackAt = 0;
    function lift(e, ms) { if (e && e.parentNode) gone(e, [{ opacity: 1 }, { opacity: 0 }], ms, FADE, function () { if (e.parentNode) e.parentNode.removeChild(e); }); }
    function clear() {
        clearTimeout(coverT); clearTimeout(waitT); clearTimeout(spinT); clearTimeout(giveT);
        body().remove("is-covering"); body().remove("is-coming"); body().remove("is-slow");
        ready = veil = false;
    }
    function covered() { body().remove("is-covering"); coverT = null; if (ready) reveal(); }
    function reveal() {
        clearTimeout(giveT); clearTimeout(waitT); clearTimeout(spinT);
        ready = false;
        if (veil) { veil = false; TV.worlds.raise(); waitT = setTimeout(function () { body().remove("is-coming"); }, 800); return; }
        var d = dark; dark = null;
        if (d) lift(d, 420);
        waitT = setTimeout(function () { body().remove("is-coming"); }, 240);
    }
    function play(o) {
        if (!on() || (TV.showtime && TV.showtime.isOn())) return;          // (3.1) Showtime has its own opening: not a theme's curtain over it
        var again = Date.now() - blackAt < 300, page = !body().contains("is-fullscreen") && !again;           // (the next episode: from black to black)
        clear();
        if (dark && dark.parentNode) dark.parentNode.removeChild(dark);
        dark = null;
        veil = !!(TV.worlds && TV.worlds.curtain() && !(o && o.trailer));
        body().add("is-coming");
        if (page) body().add("is-covering");
        if (veil) coverT = setTimeout(covered, TV.worlds.drop());
        else {
            dark = el("div", "night"); document.body.appendChild(dark);
            if (!again) come(dark, [{ opacity: 0 }, { opacity: 1 }], 240, FADE);
            coverT = setTimeout(covered, 250);
            spinT = setTimeout(function () { body().add("is-slow"); }, 700);              // the player's own loading sign, alone
            waitT = setTimeout(function () { body().remove("is-coming"); }, 1500);
        }
        giveT = setTimeout(shown, 7000);                       // a film that does not come: what the player says is in front already
    }
    // the picture is there
    function shown() { if (coverT) { ready = true; return; } if (dark || veil) reveal(); }
    // a message instead of the film: it is seen at once, on black
    function stop() { var v = veil; clear(); if (v) TV.worlds.raise(true); }
    // the player closes: the page comes back from black, or from behind the curtain that was still down
    function home() {
        var v = veil, d = dark;
        clear(); dark = null;
        if (d && d.parentNode) d.parentNode.removeChild(d);
        if (v || (TV.worlds && TV.worlds.down && TV.worlds.down())) { TV.worlds.raise(true); return; }
        if (!on() || body().contains("has-pip")) return;
        if (TV.worlds && TV.worlds.aside && TV.worlds.aside()) return;
        // the channel goes on behind Live TV or the Guide: their page comes back over it
        if (body().contains("has-video") && (body().contains("in-live") || body().contains("in-guide"))) {
            ["views", "top"].forEach(function (id) { var e = document.getElementById(id); if (e) come(e, [{ opacity: 0 }, { opacity: 1 }], IN_MS, FADE); });
            return;
        }
        blackAt = Date.now();
        var n = el("div", "night night--front");
        document.body.appendChild(n);
        lift(n, IN_MS);
    }

    // other words in the same place (js/vod.js: the title of the poster you are on): they come, they do not jump
    function fresh(e) { if (on()) [].forEach.call(e.children, function (c) { come(c, [{ opacity: 0 }, { opacity: 1 }], 240, FADE); }); }
    /* How long the words of a page still wait (js/detail.js), counted from the first frame of its fade: a heavy page is drawn
       100 ms or more after the press, and its words came with those of the page before */
    function words(root) {
        if (!on() || phone() || edging() || body().contains("is-booting")) return 0;
        if (!root._isOpen) return LATE;                    // (opened just now: its fade has not begun)
        var a = root._came, t = document.timeline && document.timeline.currentTime;
        if (!a) return 0;
        return a.startTime === null || a.startTime === undefined || t === null ? (a.playState === "finished" || a.playState === "idle" ? 0 : LATE) : Math.max(0, LATE - (t - a.startTime));
    }

    TV.motion = { on: on, words: words, fresh: fresh, settle: settle, page: page, tab: tab, play: play, shown: shown, stop: stop, home: home };
})(window);
