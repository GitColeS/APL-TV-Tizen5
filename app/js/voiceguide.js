/* ============================================================
   voiceguide.js: (2.5.7) Samsung's Voice Guide reads APL TV aloud
   (the TV's Settings > General > Accessibility > Voice Guide).

   The Voice Guide says the text of the element that has the page's real
   focus. APL TV draws its own focus (the class is-focused), so nothing was
   said. While the Voice Guide is on, and only then, this file finds what the
   remote is on and gives the real focus to a small element nobody sees, which
   holds the words to say: where you are first (a window's title and message,
   a movie, the channel that plays), then the name of the button, the card or
   the row, and its value. It alternates between two
   such elements: the same one focused again would not be read again.
   The Voice Guide off (nearly everyone): one question to the TV at start and
   when the app comes back, nothing else.
   Texts typed in a field, videos and subtitles are left alone.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV;
    if (!TV || !(TV.TIZEN || global.TV_VOICE_GUIDE)) return;
    var on = false, els = null, at = 0, said = "", box = "", timer = 0, poll = 0, MAX = 400;

    function wanted() {
        if (global.TV_VOICE_GUIDE) return true;                         // a test on the PC
        try { var I = global.webapis.tvinfo; return String(I.getMenuValue(I.TvInfoMenuKey.VOICE_GUIDE_KEY)) === "1"; } catch (e) { return false; }
    }
    function shown(e) {
        if (!e || !e.getClientRects().length) return false;
        var r = e.getBoundingClientRect();
        if (r.right <= 0 || r.bottom <= 0 || r.left >= global.innerWidth || r.top >= global.innerHeight) return false;
        // a window that closed fades out and keeps its last button marked
        for (var x = e; x && x !== document.body; x = x.parentElement) { var s = getComputedStyle(x); if (s.visibility === "hidden" || +s.opacity === 0) return false; }
        return true;
    }
    // nothing drawn over it: the page under the player or under a title keeps its own focused card
    function onTop(e) {
        var r = e.getBoundingClientRect(), x = (Math.max(r.left, 0) + Math.min(r.right, global.innerWidth)) / 2, y = (Math.max(r.top, 0) + Math.min(r.bottom, global.innerHeight)) / 2;
        var t = document.elementFromPoint(x, y);
        return !t || e.contains(t) || t.contains(e);
    }
    function lastShown(sel, any) {
        var l = document.querySelectorAll(sel);
        for (var i = l.length - 1; i >= 0; i--) if (shown(l[i]) && (any || onTop(l[i]))) return l[i];
        return null;
    }
    function playing() { return !!(TV.osd && TV.osd.isOpen && TV.osd.isOpen()); }
    // what the remote is on: a window's button, the player's menu, a menu's line, else the page
    function current() {
        return lastShown(".alert.is-open .is-focused", true) || lastShown(".menu.is-open .is-focused", true) || lastShown(".osd .is-focused", true) || lastShown(".mvw.is-on .is-focused", true) || (playing() ? null : lastShown(".is-focused") || lastShown(".is-focused", true));
    }
    /* Where the remote is, said once when it opens: a window's title and message, a menu's title, a title's page; in the
       player, the channel and its programme (or the movie) each time its bar comes back */
    function place() {
        var q = function (s) { return document.querySelector(s); }, x = q(".alert.is-open .alert__box");
        if (x) return [text(x.querySelector(".alert__title")), text(x.querySelector(".alert__msg"))];
        if (q(".menu.is-open")) return [text(q(".menu.is-open .menu__title"))];
        if (playing()) return [text(q(".osd .osd__ch")), text(q(".osd .osd__title")), text(q(".osd .pv__title")), text(q(".osd .pv__sub"))];
        if (q(".detail.is-open")) return [text(q(".detail .detail__title")) || (q(".detail .detail__logo") || {}).alt || ""];
        return [];
    }
    // a button that is only an icon (the gear, the magnifying glass of the tabs): what that icon does in APL TV
    var ICON = { search: "Search", gear: "Settings", mic: "Voice", person: "Profiles", close: "Close", trash: "Delete", plus: "Add", star: "Favorites",
                 starLine: "Favorites", play: "Play", pause: "Pause", playpause: "Pause", right: "Next", cc: "Subtitles", speaker: "Audio", sort: "Sort",
                 calendar: "Calendar", phone: "Phone", more: "More", info: "More Info", film: "Trailer", grid: "Guide" };
    function iconWord(e) {
        var v = e.querySelector("svg[data-ic]"), k = v && ICON[v.getAttribute("data-ic")];
        return k ? TV.t(k) : "";
    }
    /* The words of an element, in their order, each once: a card has its title twice (under its picture, and in its place
       while the picture loads). An element with a name of its own (aria-label: an icon, a logo) gives that name. */
    function words(e) {
        var out = [], seen = {};
        function add(t) { t = String(t || "").replace(/\s+/g, " ").trim(); if (t && !/^[·•›\-|,.:]+$/.test(t) && !seen[t]) { seen[t] = 1; out.push(t); } }
        var cap = e.querySelector(".card__cap, .card__wtitle");         // a card: its title, then its rating, its year…
        if (cap) add(cap.textContent);
        (function walk(n) {
            for (var c = n.firstChild; c; c = c.nextSibling) {
                if (c.nodeType === 3) add(c.data);
                else if (c.nodeType === 1 && !/^(svg|style|script)$/i.test(c.tagName) && getComputedStyle(c).display !== "none") { if (c.getAttribute("aria-label")) add(c.getAttribute("aria-label")); else walk(c); }
            }
        })(e);
        var own = e.getAttribute("aria-label");
        if (own) return own;
        var t = out.join(", ") || iconWord(e);
        return t.length > MAX ? t.slice(0, MAX).replace(/\s\S*$/, "") : t;
    }
    function text(e) { return e && shown(e) ? words(e) : ""; }
    function sentences(list) { return list.filter(Boolean).map(function (t) { return /[.!?…:。؟]$/.test(t) ? t : t + "."; }).join(" "); }      // sentences, one after the other
    function say(t) {
        if (!els) els = [0, 1].map(function () {
            var d = document.createElement("div");
            d.tabIndex = -1;
            d.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:.01;font-size:1px;outline:none;pointer-events:none;z-index:-1";
            document.body.appendChild(d);
            return d;
        });
        at = 1 - at;
        var d = els[at];
        d.textContent = t;
        try { d.focus({ preventScroll: true }); } catch (e) { d.focus(); }
    }
    function look() {
        if (!on || document.hidden) return;
        var a = document.activeElement;
        if (a && /^(INPUT|TEXTAREA|IFRAME)$/.test(a.tagName)) { said = ""; return; }          // typing: the TV's keyboard speaks by itself
        var e = current(), t = e ? words(e) : playing() ? text(document.querySelector(".osd .osd__bubble span")) : "", w = sentences(place());      // no button: the time the seek bar is on
        if (!t && !w) { said = box = ""; return; }
        var key = w + "|" + t;
        if (key === said) return;
        // a window that just opened: its own words, then its button; after that, the button alone
        var full = w && w !== box ? w + " " + t : t;
        box = w; said = key;
        if (full) say(full);
    }
    function soon() { clearTimeout(timer); timer = setTimeout(look, 160); }
    function set(v) {
        if (v === on) return;
        on = v;
        if (on) {
            TV.log("voice guide: on");
            document.addEventListener("keydown", soon, true);
            poll = setInterval(look, 700);                              // what opens by itself, what is drawn again
            said = box = ""; soon();
        } else {
            document.removeEventListener("keydown", soon, true);
            clearInterval(poll); clearTimeout(timer);
        }
    }
    function check() { set(wanted()); }
    TV.voiceGuide = { on: function () { return on; }, check: check, text: function () { return els ? els[at].textContent : ""; } };
    check();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
})(window);
