/* ============================================================
   glass.js: Apple's own Liquid Glass on an iPhone (iOS 26 and later).
   A page can blur what is behind a bar, never bend it as Apple's glass
   does. So the bar at the bottom, Search beside it and the Back button
   are drawn by iOS itself over the page (ios/Sources/Glass.swift): real
   glass, its lens under the finger, its light. The page still says what
   they are and where, and keeps its own bar, which is what everything
   else shows (an iPhone before iOS 26, Android, a browser) and what
   stays under a menu or a dialog, dimmed with the page.
   Settings > Display > Appearance > Glass: Frosted and Solid keep the
   page's own bar, as chosen.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, A = global.APLAndroid, I = global.APLiOS, H = document.documentElement;
    if (!TV || !TV.IOS || !A || typeof A.glass !== "function" || !I || !I.glass) return;

    // iOS's own symbols for the tabs (a media server's own tab: a server)
    var SF = { home: "house.fill", live: "play.tv.fill", guide: "calendar", sports: "sportscourt.fill", movies: "film.fill", series: "play.square.stack.fill", podcasts: "antenna.radiowaves.left.and.right", search: "magnifyingglass", settings: "gearshape.fill" };
    var last = "", queued = false, drawn = false, covered = false;

    /* (3.8.1) four tabs beside Search, what iOS's bar has room for on a phone held upright: with more of them (a media server's),
       its bubble lay over the next tab's name. The page's own bar then, which shares its room between any number */
    function tabsIn(cap) { return Array.prototype.filter.call(cap ? cap.querySelectorAll(".tab") : [], function (e) { return !e.classList.contains("tab--off"); }); }
    function wanted() { var g = TV.pref("glass"); return TV.PORTRAIT && g !== "solid" && g !== "frosted" && tabsIn(document.querySelector("#tabs .tabs__glass")).length < 5; }
    function box(e) { var r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(function (v) { return Math.round(v * 10) / 10; }); }
    // there, and nothing of the page over it (a menu, a dialog, a title's page, the player)
    function seen(e) {
        var r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, t;
        if (r.width < 4 || r.height < 4 || x < 0 || y < 0 || x > global.innerWidth || y > global.innerHeight) return false;
        t = document.elementFromPoint(x, y);
        if (t && (t === e || e.contains(t))) return true;
        covered = !!t && !TV.$("views").contains(t) && !TV.$("top").contains(t);
        return false;
    }
    /* (3.7.1) The bar stays open while a page scrolls, as iOS leaves it. It closed into a circle and opened again: an empty
       capsule with only the page's icon in it for half a second, closed in one go, and back and forth when the finger
       hesitated (an iPhone's screen recording). So "mini" is never asked of iOS any more */
    function state() {
        var o = { w: global.innerWidth, rtl: !!TV.RTL, on: false, back: null }, nav, cap, se, tabs, b, was;
        covered = false;
        if (!wanted()) return o;
        nav = TV.$("tabs"); cap = nav && nav.querySelector(".tabs__glass"); se = nav && nav.querySelector(".tab--search");
        if (cap && nav.classList.contains("is-split") && seen(cap)) {
            tabs = tabsIn(cap);
            // (3.8.1) sideways: the middle of the bar and Search, where the page has put its own (css/tv2.css .is-wide #tabs)
            if (TV.WIDE) { b = nav.getBoundingClientRect(); o.mid = Math.round(b.left + b.width / 2); }
            o.items = tabs.map(function (e) { var id = e.getAttribute("data-id") || ""; return { id: id, t: (e.querySelector(".tab__name") || {}).textContent || "", sf: SF[id] || "server.rack" }; });
            o.on = true; o.mini = false; o.sel = TV.shell.barSel();
            if (se && se.offsetWidth) { o.search = box(se); o.items.push({ id: "search", t: (se.querySelector(".tab__name") || {}).textContent || "", sf: SF.search }); }
        }
        b = document.querySelector(".tback.is-on"); was = covered;
        if (b && !b.classList.contains("is-away") && !document.body.classList.contains("is-edging") && seen(b)) o.back = box(b);
        covered = was;
        o.tint = getComputedStyle(H).getPropertyValue("--blue").trim() || "#0a84ff";
        return o;
    }
    function sync() {
        queued = false;
        var o = state(), s = JSON.stringify(o) + (covered ? "+" : "");
        if (s === last) return;
        last = s;
        /* the page's own bar steps aside when iOS says its glass is drawn (shown, below). (3.7.1) Under a menu or a dialog it
           stays aside: with its other icons, it took the glass's place for an instant each time something opened */
        if (!o.on && !(drawn && covered)) H.classList.remove("is-nglass");
        if (!o.back) H.classList.remove("is-nback");
        A.glass(JSON.stringify(o));
    }
    function soon() { if (!queued) { queued = true; global.requestAnimationFrame(sync); } }

    global.__aplGlass = function (what, arg) {
        if (what === "tab") { TV.shell.tapId(String(arg)); soon(); }
        else if (what === "open") { if (TV.barShow) TV.barShow(); soon(); }
        else if (what === "shown") {
            var o = JSON.parse(last.replace(/\+$/, "") || "{}");
            if (o.on && /bar/.test(arg)) { drawn = true; H.classList.add("is-nglass"); }
            else if (!(drawn && covered)) H.classList.remove("is-nglass");
            H.classList.toggle("is-nback", !!o.back && /back/.test(arg));
        }
    };

    // at once when something opens or closes over the page or a tab changes; else looked at 4 times a second
    ["pushNav", "popNav"].forEach(function (k) { var f = TV[k]; TV[k] = function () { var r = f.apply(TV, arguments); soon(); return r; }; });
    TV.onPref(function (k) { if (k === "glass" || k === "accent" || k === "theme") { if (k === "glass" && TV.shell) TV.shell.barMini(false); last = ""; soon(); } });
    global.addEventListener("resize", function () { last = ""; soon(); });
    var nav0 = TV.$("tabs");
    if (nav0 && global.MutationObserver) new global.MutationObserver(soon).observe(nav0, { attributes: true, attributeFilter: ["class"], subtree: true, childList: true });
    setInterval(sync, 250);
    TV.glassSync = soon;
    TV.glassBar = wanted;                                      // js/app.js barMini: this bar never closes
    TV.log("Liquid Glass: iOS's own (" + (I.system || "") + ")");
})(window);
