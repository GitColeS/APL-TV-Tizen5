/* ============================================================
   rtl.js (#160): Arabic, written and laid out from right to left.
   The app is made once, for left to right. In Arabic this file turns it
   over where it starts from, rather than in a hundred places:
   - the styles: left and right exchanged in every rule once (margins,
     corners, moves, the light of a gradient too), then the page's own
     direction does the rest (rows of buttons, lists, texts);
   - the places the code reads (offsetLeft, scrollLeft) are counted from
     the right edge, so a row's step, its first card, its end stay the
     same sums; what the code moves goes through TV.tx and TV.start;
   - the remote's Left and Right: "back" and "forward" for the code.
   The player (its time bar goes from left to right in Arabic too) and the
   multiview keep their way (ltr below).
   Any other language: nothing of this runs. ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV = global.TV || {}, H = document.documentElement;
    var RTL = TV.RTL = TV.lang === "ar";
    // the parts that keep left to right: by the start of their class names (their rules are left as they are), and in the page
    var KEEP = /\.wld|(^|[\s,>+~(])\.(osd|podbar|crow|pv|ytp|mv|mvt|mvui|rmt__pad|rmt__a|qr|lookprev|tpv|st|hall|bm|pz|wh|vsf|vsx|vs__neon|shp|shpc|boot__logo|boot__arrow|boot__mark|boot__tv)([_\-.\s:>,)]|$)/;
    var ZONE = "#osd, .osd, .pv, #mv, .mvui, .rmt__pad, .ltr";
    function ltr(e) { return !RTL || !!(e && e.closest && e.closest(ZONE)); }
    TV.ltr = ltr;
    // (2.5) between two genres: Arabic has its own comma
    TV.comma = RTL ? "\u060c " : ", ";
    // a move along a row, v being how far it has gone forward (el: the row, for the parts that keep their way)
    TV.tx = function (v, el) { return "translateX(" + (RTL && !ltr(el) ? -v : v) + "px)"; };
    // a place counted from the side the page starts at
    TV.start = function (el, v) { if (RTL && !ltr(el)) { el.style.right = v; el.style.left = v === "" ? "" : "auto"; } else el.style.left = v; };
    // a finger's or the mouse's place along a row, growing backward as from left to right
    TV.along = function (x, el) { return RTL && !ltr(el) ? -x : x; };
    // Left and Right of the remote are back and forward for the code: not in the player nor the multiview
    TV.mirrored = function () {
        if (!RTL) return false;
        if (TV.osd && TV.osd.isOpen && TV.osd.isOpen() && !(TV.osd.pip && TV.osd.pip.on())) return false;
        return !(TV.multiview && TV.multiview.isOpen && TV.multiview.isOpen());
    };
    if (!RTL) return;

    H.dir = "rtl";
    H.classList.add("is-rtl");

    /* ---------- the styles ---------- */
    var PAIRS = [["left", "right"], ["margin-left", "margin-right"], ["padding-left", "padding-right"],
                 ["border-left-width", "border-right-width"], ["border-left-style", "border-right-style"], ["border-left-color", "border-right-color"],
                 ["border-top-left-radius", "border-top-right-radius"], ["border-bottom-left-radius", "border-bottom-right-radius"]];
    // "a b c d" with calc() and var() kept whole
    function parts(v) {
        var out = [], d = 0, w = "";
        for (var i = 0; i < v.length; i++) {
            var c = v.charAt(i);
            if (c === "(") d++; else if (c === ")") d--;
            if (c === " " && !d) { if (w) out.push(w); w = ""; } else w += c;
        }
        if (w) out.push(w);
        return out;
    }
    function minus(v) {
        v = v.trim();
        if (/^-?[\d.]+(px|%|em|rem|vw|vh)?$/.test(v)) return /^-?0[a-z%]*$/.test(v) ? v : v.charAt(0) === "-" ? v.slice(1) : "-" + v;
        return "calc(-1 * (" + v.replace(/^calc/, "") + "))";
    }
    function move(v) {
        return v.replace(/translateX\(((?:[^()]|\([^()]*(?:\([^()]*\))*[^()]*\))+)\)/g, function (m, a) { return "translateX(" + minus(a) + ")"; })
                .replace(/translate(3d)?\(((?:[^(),]|\([^()]*(?:\([^()]*\))*[^()]*\))+)(,|\))/g, function (m, d3, a, end) { return "translate" + (d3 || "") + "(" + minus(a) + end; });
    }
    function light(v) {
        return v.replace(/to (left|right)/g, function (m, s) { return "to " + (s === "left" ? "right" : "left"); })
                .replace(/linear-gradient\((-?[\d.]+)deg/g, function (m, a) { return "linear-gradient(" + (360 - +a) % 360 + "deg"; })
                .replace(/at (-?[\d.]+)% /g, function (m, x) { return "at " + (100 - +x) + "% "; });
    }
    // (an extra bold a system font has no Arabic for: a serif came instead)
    function bold(s) { var w = +s.getPropertyValue("font-weight"); if (w > 700) s.setProperty("font-weight", "700", s.getPropertyPriority("font-weight")); }
    function side(v) { return v.replace(/\b(left|right)\b/g, function (s) { return s === "left" ? "right" : "left"; }); }
    function turn(s) {
        var v, p, i;
        bold(s);
        PAIRS.forEach(function (q) {
            var a = s.getPropertyValue(q[0]), b = s.getPropertyValue(q[1]);
            if (a === b) return;
            var pa = s.getPropertyPriority(q[0]), pb = s.getPropertyPriority(q[1]);
            if (b) s.setProperty(q[0], b, pb); else s.removeProperty(q[0]);
            if (a) s.setProperty(q[1], a, pa); else s.removeProperty(q[1]);
        });
        // written in one go with a var() in it: the browser keeps it whole
        ["margin", "padding", "inset"].forEach(function (k) {
            v = s.getPropertyValue(k);
            if (!v || v.indexOf("var(") < 0) return;
            p = parts(v);
            if (p.length === 4) s.setProperty(k, [p[0], p[3], p[2], p[1]].join(" "), s.getPropertyPriority(k));
        });
        v = s.getPropertyValue("border-radius");
        if (v && v.indexOf("var(") >= 0 && (p = parts(v)).length === 4) s.setProperty("border-radius", [p[1], p[0], p[3], p[2]].join(" "), s.getPropertyPriority("border-radius"));
        // a line cut with "…": a name in Latin letters is read, and cut, from its own side
        if (s.getPropertyValue("text-overflow") === "ellipsis" || s.getPropertyValue("-webkit-line-clamp")) s.setProperty("unicode-bidi", "plaintext");
        ["text-align", "float", "clear", "transform-origin", "background-position"].forEach(function (k) {
            v = s.getPropertyValue(k);
            if (!v) return;
            if (/\b(left|right)\b/.test(v)) s.setProperty(k, side(v), s.getPropertyPriority(k));
            else if (k !== "text-align" && /^-?[\d.]+% /.test(v)) s.setProperty(k, v.replace(/^(-?[\d.]+)%/, function (m, x) { return (100 - +x) + "%"; }), s.getPropertyPriority(k));
        });
        // (a prefixed name is the same property as the plain one: turned once only)
        v = s.getPropertyValue("transform");
        if (v && v.indexOf("translate") >= 0) s.setProperty("transform", move(v), s.getPropertyPriority("transform"));
        [["background-image", "background"], ["mask-image", "-webkit-mask-image", "-webkit-mask"]].forEach(function (names) {
            for (i = 0; i < names.length; i++) {
                v = s.getPropertyValue(names[i]);
                if (!v) continue;
                if (v.indexOf("gradient(") >= 0 && light(v) !== v) s.setProperty(names[i], light(v), s.getPropertyPriority(names[i]));
                return;
            }
        });
    }
    function rules(list) {
        for (var i = 0; list && i < list.length; i++) {
            var r = list[i];
            try {
                if (r.selectorText !== undefined) { if (!KEEP.test(r.selectorText)) turn(r.style); }
                else if (r.cssRules && r.type !== 5) rules(r.cssRules);              // @media, @supports, @keyframes (their steps below)
                if (r.keyText !== undefined && r.style) turn(r.style);
            } catch (e) {}
        }
    }
    function sheets() {
        [].forEach.call(document.styleSheets, function (s) {
            var n = s.ownerNode, l = null;
            if (!n || n._rtl) return;
            try { l = s.cssRules; } catch (e) {}
            if (l) { n._rtl = 1; rules(l); return; }
            // a file the page may not read as rules (file://): its text, in the page itself
            if (n.tagName !== "LINK" || n._asked) return;
            n._asked = 1;
            var x = new XMLHttpRequest();
            x.onload = function () { var st = document.createElement("style"); st.textContent = x.responseText; n.parentNode.insertBefore(st, n); n.parentNode.removeChild(n); sheets(); };
            try { x.open("GET", n.href, false); x.send(); } catch (e) { if (TV.log) TV.log("rtl: " + n.href.split("/").pop() + " not read"); }
        });
    }
    sheets();
    document.addEventListener("DOMContentLoaded", sheets);
    global.addEventListener("load", sheets);
    // Arabic letters join: no space between them; a line of Latin words keeps its own order; the player as it is
    var own = document.createElement("style");
    own._rtl = 1;
    own.textContent = ".is-rtl, .is-rtl * { letter-spacing: 0 !important; }\n" +
        ZONE.split(", ").map(function (z) { return ".is-rtl " + z; }).join(", ") + " { direction: ltr; text-align: left; }\n" +
        // (said once for the page: "start" would send a name in Latin letters to the other side)
        ".is-rtl body { text-align: right; }\n" +
        // a text in the other writing: read in its own way (the whole player, from left to right around it)
        ZONE.split(", ").map(function (z) { return ".is-rtl " + z + " *"; }).join(", ") + " { unicode-bidi: plaintext; }\n" +
        ".is-rtl .person__bio, .is-rtl .detail__desc, .is-rtl .hero__desc { unicode-bidi: plaintext; }\n" +
        // the shades drawn as pictures (css/tv.css): dark where the text is
        ".is-rtl .bg__scrim { transform: scaleX(-1); }\n" +
        // Arabic letters stand taller and go lower: a big title is not cut
        ".is-rtl .hero__title, .is-rtl .lv__title, .is-rtl .guide__title, .is-rtl .detail__title, .is-rtl .sh__title, .is-rtl .sh__team, .is-rtl .vod__ititle, .is-rtl .pv__title, .is-rtl .phead__title, .is-rtl .pz__title, .is-rtl .sfav__name, .is-rtl .lv__logo { line-height: 1.34; }\n" +
        ".is-rtl .is-sliding { box-shadow: 18px 0 44px rgba(0,0,0,0.5); }\n" +
        ".is-rtl .osd__tclose svg { transform: none; }\n" +
        // Live TV on a phone: Back is at the right, the clock goes to the left
        ".is-rtl.is-phone .osd:not(.osd--vod) .osd__clock { right: auto; left: 60px; }";
    (document.head || H).appendChild(own);

    /* ---------- the places the code reads ---------- */
    var OL = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft"), SL = Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft");
    if (OL && OL.get) Object.defineProperty(HTMLElement.prototype, "offsetLeft", { configurable: true, enumerable: true, get: function () {
        var v = OL.get.call(this), p = this.offsetParent;
        if (!p || ltr(this)) return v;
        return (p === document.body ? H.clientWidth || p.clientWidth : p.clientWidth) - v - this.offsetWidth;
    } });
    // counted from the right: today's engines give 0 there and go down below 0; the older ones (before 85) start at the end
    var old = null;
    function oldWay() {
        if (old !== null || !document.body) return !!old;
        var a = document.createElement("div");
        a.dir = "rtl"; a.style.cssText = "width:10px;height:10px;overflow:scroll;position:absolute;top:-99px";
        a.innerHTML = "<div style='width:40px;height:1px'></div>";
        document.body.appendChild(a);
        old = SL.get.call(a) > 0;
        document.body.removeChild(a);
        return old;
    }
    if (SL && SL.get && SL.set) Object.defineProperty(Element.prototype, "scrollLeft", { configurable: true, enumerable: true,
        get: function () { var v = SL.get.call(this); return !v && !old ? v : ltr(this) ? v : oldWay() ? this.scrollWidth - this.clientWidth - v : -v; },
        set: function (v) { SL.set.call(this, ltr(this) ? v : oldWay() ? this.scrollWidth - this.clientWidth - v : -v); } });
})(window);
