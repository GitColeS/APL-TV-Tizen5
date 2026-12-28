/* ============================================================
   look.js: (2.0) Settings > Display > Appearance.

   The colours of APL TV: a theme for the background, an accent colour
   (ticks, progress bars, the cursor of the keyboard) and, if you like,
   the selection in that colour instead of white. How strong the glass
   of the panels is. Posters or landscape pictures for movies and series
   in the rows. The top bar in words, in icons, or both. A slow animated
   background behind the pages.

   Each profile can have its own theme and colours (core.js PER_PREF).
   The animated background is the screen's own choice (account.js
   DEVICE_PREFS): it never runs under a video, nor with Reduce Motion or
   Light Mode, and it moves only with the graphics chip (transform), so a
   slow TV pays nothing for it while it is hidden.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;

    // the background: three shades, light at the top left to dark at the bottom (Night is tv2.css's own .bg)
    var THEMES = [
        ["night", T("Night"), ["#2a3550", "#161c2b", "#0d1018"]],
        ["graphite", T("Graphite"), ["#3a3b40", "#1d1e22", "#0e0e10"]],
        ["ocean", T("Ocean"), ["#114a66", "#0a2536", "#06121a"]],
        ["violet", T("Violet"), ["#3f2d66", "#1f1734", "#0f0b19"]],
        ["forest", T("Forest"), ["#1f4a3a", "#10261e", "#08120e"]],
        ["wine", T("Wine"), ["#52202f", "#28101a", "#13080c"]],
        ["amber", T("Amber"), ["#4d3a1f", "#261c10", "#120d08"]]
    ];
    // Apple's colours (dark mode); fg: the text on a selection in that colour
    var ACCENTS = [
        ["blue", T("Blue"), "#0a84ff", "#fff"],
        ["indigo", T("Indigo"), "#5e5ce6", "#fff"],
        ["purple", T("Purple"), "#bf5af2", "#fff"],
        ["pink", T("Pink"), "#ff375f", "#fff"],
        ["red", T("Red"), "#ff453a", "#fff"],
        ["orange", T("Orange"), "#ff9f0a", "#1c1c1e"],
        ["yellow", T("Yellow"), "#ffd60a", "#1c1c1e"],
        ["green", T("Green"), "#30d158", "#1c1c1e"],
        ["mint", T("Mint"), "#63e6e2", "#1c1c1e"],
        ["graphite", T("Graphite"), "#98989d", "#1c1c1e"]
    ];
    var GLASS = [["clear", T("See-Through")], ["normal", T("Standard")], ["frosted", T("Frosted")], ["solid", T("Solid")]];
    var CARDS = [["poster", T("Posters")], ["landscape", T("Landscape")]];
    var CONT = [["wide", T("Pictures of the Episode")], ["poster", T("Posters")]];       // (2.4.7, Reddit)
    var EDGE = [["soft", T("Discreet")], ["white", T("White")]];                         // (2.4.9, #176)
    var BAR = [["words", T("Words")], ["icons", T("Icons")], ["both", T("Icons and Words")]];
    var ANIM = [["off", T("Off")], ["aurora", T("Aurora")], ["stars", T("Stars")]];

    function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i][0] === id) return list[i]; return list[0]; }
    function theme() { return find(THEMES, TV.pref("theme")); }
    // (2.6) the themes that dress the whole app first, then the plain colors (js/worlds.js)
    function themes() { return (TV.worlds && TV.worlds.can ? TV.worlds.list.map(function (w) { return [w.id, w.name]; }) : []).concat(THEMES); }
    /* they come with Supporter: a lock on them without it, and its window says what it is; taken there, the theme that
       was asked for is put on. A kids profile (own) sees only what it can have */
    function pickTheme(redraw, own) {
        var fan = !!(TV.worlds && TV.worlds.fan()), cur = TV.pref("theme") || "night";
        if (!fan && TV.worlds && TV.worlds.find(cur)) cur = "night";
        TV.menu(T("Theme"), themes().filter(function (t) { return fan || !own || !TV.worlds || !TV.worlds.find(t[0]); }).map(function (t) {
            var w = !fan && TV.worlds && TV.worlds.find(t[0]);
            function put() { TV.setPref("theme", t[0]); redraw(); }
            return { label: t[1], icon: w ? "lock" : undefined, sub: w ? "Supporter" : "", check: cur === t[0], focus: cur === t[0],
                run: w ? function () { TV.becomeSupporter(t[1], function () { if (TV.worlds.fan()) put(); else redraw(); }); } : put };
        }));
    }
    function accent() { return find(ACCENTS, TV.pref("accent")); }
    function glass() { return find(GLASS, TV.pref("glass") || "normal")[0]; }
    function anim() { return find(ANIM, TV.pref("animBg"))[0]; }
    // the animated background stays off where it would cost: Reduce Motion, Light Mode (js/core.js TV.SMALL)
    function animOn() { return anim() !== "off" && !TV.pref("reduceMotion") && !TV.SMALL; }

    var layer = null;
    function animLayer() {
        var bg = document.querySelector(".bg");
        if (!bg) return;
        var want = animOn() ? anim() : "";
        if (!want) { if (layer) { layer.parentNode && layer.parentNode.removeChild(layer); layer = null; } return; }
        if (!layer) {
            layer = el("div", "bg__anim");
            layer.innerHTML = "<i></i><i></i><i></i>";
            bg.appendChild(layer);       // last, under the pictures all the same (z-index -1): tv2.css hides it when one shows
        }
        layer.className = "bg__anim bg__anim--" + want;
    }

    function apply() {
        var h = document.documentElement, th = theme(), ac = accent(), g = glass();
        THEMES.forEach(function (t) { h.classList.toggle("theme-" + t[0], t[0] === th[0] && t[0] !== "night"); });
        if (th[0] !== "night") {
            h.style.setProperty("--theme-a", th[2][0]); h.style.setProperty("--theme-b", th[2][1]); h.style.setProperty("--theme-c", th[2][2]);
        }
        // (2.6) a theme that dresses the whole app (js/worlds.js) brings its own color: yours when you chose one
        if (TV.worlds && TV.worlds.on() && ac[0] === "blue") { h.style.removeProperty("--blue"); h.style.removeProperty("--accent-fg"); }
        else { h.style.setProperty("--blue", ac[2]); h.style.setProperty("--accent-fg", ac[3]); }
        h.classList.toggle("has-accent", ac[0] !== "blue");            // the progress bars in the colour (white with the default blue)
        h.classList.toggle("focus-accent", !!TV.pref("focusAccent"));
        GLASS.forEach(function (x) { h.classList.toggle("glass-" + x[0], x[0] === g && g !== "normal"); });
        var bar = find(BAR, TV.pref("topBar"))[0];
        h.classList.toggle("bar-icons", bar === "icons");
        h.classList.toggle("bar-both", bar === "both");
        h.classList.toggle("edge-white", TV.pref("cardEdge") === "white");
        // (2.4.7) the small movements of the pages (css/tv2.css .is-lively), on phones too now: not with Reduce Motion, nor in Light Mode
        h.classList.toggle("is-lively", !TV.pref("reduceMotion") && TV.pref("motion") !== false && !TV.SMALL);
        animLayer();
    }

    var KEYS = { cardEdge: 1, theme: 1, accent: 1, focusAccent: 1, glass: 1, topBar: 1, animBg: 1, reduceMotion: 1 };
    TV.onPref(function (k) {
        // the cards: Home made again the next time it shows, Movies and Series too
        if (k === "cardShape" || k === "cwCards" || k === "coverMarks") { ["home", "movies", "series"].forEach(function (v) { var x = TV.views && TV.views[v]; if (x && x.later) x.later(); else if (x && x.invalidate) x.invalidate(); }); return; }
        if (!KEYS[k]) return;
        apply();
        if (k === "topBar" && TV.shell && TV.shell.retab) TV.shell.retab();
    });
    // .bg is in the page from the start (index.html); the profile is known before the first drawing (js/app.js)
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();

    /* ---------- Settings > Display > Appearance (js/settings.js pushes it) ---------- */
    function preview() {
        var th = theme(), land = TV.pref("cardShape") === "landscape", bar = find(BAR, TV.pref("topBar"))[0];
        var bgc = "radial-gradient(120% 100% at 20% 0%, " + th[2][0] + " 0%, " + th[2][1] + " 48%, " + th[2][2] + " 100%)";
        var tabs = bar === "words" ? "<span class='lookprev__w'></span><span class='lookprev__w'></span><span class='lookprev__w'></span>"
                 : ["tv", "film", "calendar"].map(function (n) { return TV.icon(n, 22) + (bar === "both" ? "<span class='lookprev__w lookprev__w--s'></span>" : ""); }).join("");
        var cards = "";
        for (var i = 0; i < (land ? 2 : 3); i++) cards += "<i class='lookprev__card" + (land ? " is-land" : "") + (i === 0 ? " is-focused" : "") + "'></i>";
        return "<div class='lookprev' style='background:" + bgc + "'>" +
            (animOn() ? "<div class='bg__anim bg__anim--" + anim() + "'><i></i><i></i><i></i></div>" : "") +
            "<div class='lookprev__bar glass'>" + tabs + "</div>" +
            "<div class='lookprev__row'>" + esc(T("Selected")) + "</div>" +
            "<div class='lookprev__cards'>" + cards + "</div>" +
            "<div class='lookprev__prog'><i></i></div></div>";
    }
    // own: (2.4.9, #172) a kids profile's page: only what is kept on its profile, nothing the others would see change
    var OWN = { theme: 1, accent: 1, coverMarks: 1, openCards: 1, cardShape: 1, cwCards: 1, cardEdge: 1 };
    function page(push, choose, redraw, own) {
        function row(label, key, list, desc, def) {
            var cur = TV.pref(key) == null ? def : TV.pref(key);
            return { key: key, label: label, value: find(list, cur)[1], acc: "chevron", desc: desc,
                run: function () { choose(label, key, list.map(function (o) { return [o[0], o[1]]; })); } };
        }
        var rows = [
            { key: "theme", label: T("Theme"), value: find(TV.worlds && TV.worlds.fan() ? themes() : THEMES, TV.pref("theme") || "night")[1], acc: "chevron",
              desc: T("The first ones dress the whole app: their own scenery, covers, buttons and sounds. The others are colors for the background. Each profile can have its own."),
              run: function () { pickTheme(redraw, own); } },
            row(T("Accent Color"), "accent", ACCENTS, T("Ticks, progress bars, the keyboard's cursor and, if you like, the selection."), "blue"),
            { key: "focusAccent", label: T("Selection in the Accent Color"), value: TV.pref("focusAccent") ? T("On") : T("Off"),
              desc: T("The row, button or tab you are on in your accent color instead of white."),
              run: function () { TV.setPref("focusAccent", !TV.pref("focusAccent")); redraw(); } },
            row(T("Glass"), "glass", GLASS, T("How much of what is behind shows through the panels. Solid: no glass at all, the easiest to read."), "normal"),
            row(T("Movie and Series Cards"), "cardShape", CARDS, T("In the rows of Home, Movies and Series: the poster, or a wide picture of the movie with its title. Light Mode keeps the posters."), "poster"),
            // (2.5.5, #189) js/ui.js seenMark
            { key: "coverMarks", label: T("Watch Status"), value: TV.pref("coverMarks") === false ? T("Off") : T("On"),
              desc: T("At the bottom of a cover: Watched on a movie; on a series Completed, Up to Date, New Season, New Episode, or the episode you are at with a bar of what you watched."),
              run: function () { TV.setPref("coverMarks", TV.pref("coverMarks") === false); redraw(); } },
            // (3.0) js/opencard.js
            // (3.2, #211) Large
            { key: "openCards", label: T("Opening Cards"), value: !(TV.openCard && TV.openCard.wanted()) ? T("Off") : TV.pref("openCards") === "large" ? T("Large") : T("Standard"), acc: "chevron",
              desc: T("A poster you stay on opens into a wide picture and plays its trailer."),
              run: function () {
                  var now = TV.openCard.wanted() ? TV.pref("openCards") === "large" ? "large" : true : false;
                  TV.menu(T("Opening Cards"), [["large", T("Large")], [true, T("Standard")], [false, T("Off")]].map(function (o) {
                      return { label: o[1], check: now === o[0], focus: now === o[0], run: function () { TV.setPref("openCards", o[0]); redraw(); } };
                  }));
              } },
            row(T("Card Borders"), "cardEdge", EDGE, T("White: a white line around the card you are on, and a thin one around the others. Dark posters and logos stand out more, also from far away."), "soft"),
            row(T("Continue Watching"), "cwCards", CONT, T("In the Continue Watching row: the picture of the episode or the movie, or its poster."), "wide"),
            row(T("Top Bar"), "topBar", BAR, T("The tabs at the top in words, in icons (the name shows on the tab you are on), or both."), "words"),
            row(T("Animated Background"), "animBg", ANIM, TV.pref("reduceMotion") || TV.SMALL
                ? T("A slow movement behind the pages, never under a video. Off for now: Reduce Motion or Light Mode is on.")
                : T("A slow movement behind the pages, never under a video. Only on this screen."), "off")
        ];
        if (TV.PHONE || TV.PORTRAIT) rows = rows.filter(function (r) { return r.key !== "openCards"; });      // (no title is "selected" there)
        if (own) rows = rows.filter(function (r) { return OWN[r.key] || r.key === "focusAccent"; });
        return { title: T("Appearance"), icon: "star", desc: own ? T("Your colors and your cards.") : T("The colors of APL TV, its glass, its cards and its top bar."), preview: preview, rebuild: function () { return page(push, choose, redraw, own); }, rows: rows };
    }

    TV.look = { apply: apply, page: page, accent: function () { return accent()[2]; } };
})(window);
