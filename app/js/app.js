/* ============================================================
   app.js: start-up and the tab bar.
   Tabs at the top, tvOS style: Home, Live TV, Guide, Movies, Series,
   Search, Settings. ▼ goes into the page, ▲ at its top comes back to the
   tabs. Back: from a page to its tab, from a tab to Home, from Home asks
   whether to quit.
   APL Launcher (or anything) can open a channel directly:
   app control data  channel=<channel id>  or  play=last.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    TV.VERSION = "3.8.1";
    // a store's package (TV.STORE): no price nor link to buy elsewhere, the stores' rule
    TV.DONATE = TV.STORE ? "" : "https://aplsuite.com/supporter";     // (2.2.1) the Supporter page (Settings > About, the note now and then), was Ko-fi
    var BASE = [
        { id: "home", sym: "home", label: T("Home") },
        { id: "live", sym: "tv", label: T("Live TV"), short: T("Live") },        // short: under its icon on a phone
        { id: "guide", sym: "calendar", label: T("Guide") },
        { id: "sports", sym: "sports", label: T("Sports") },
        { id: "movies", sym: "film", label: T("Movies") },
        { id: "series", sym: "series", label: T("Series") },
        { id: "podcasts", sym: "podcast", label: T("Podcasts") },            // (3.0) js/podcastpages.js
        { id: "search", icon: "search", label: T("Search") },
        { id: "settings", icon: "gear", label: T("Settings") }
    ];
    var TABS = BASE.slice(), mediaIds = "";
    /* (2.1) A phone: the bar at the bottom has the five places you go to most, as the Apple TV app's: Home, Live TV,
       Movies, Series, Search (and a media server's). The Guide and Sports go with Live TV, a switch at the top of those
       three pages; Settings and the profiles are behind your picture at the top right of every page (paintHead). Eight
       tabs side by side were too small for a finger, and their names cut. */
    var BAR = { home: 1, live: 1, movies: 1, series: 1, podcasts: 1, search: 1 }, LIVE_GROUP = { live: 1, guide: 1, sports: 1 }, BASE_IDS = {};
    BASE.forEach(function (t) { BASE_IDS[t.id] = 1; });
    /* (3.8.1) an iPhone: four places and Search, what iOS's bar has room for (its bubble is 72 points wide: with a fifth tab
       it lay over its neighbour's name). Podcasts are one more choice of Live TV's switch there */
    function inGroup(id) { return !!LIVE_GROUP[id] || (id === "podcasts" && !!TV.IOS && TV.PORTRAIT && !TV.ROOMY); }
    // (3.8.1, #223) the switch's place in the bar: Live TV's, or the TV Guide's when its tab is the only one (Settings)
    function groupTab() { return hasTab("live") ? "live" : "guide"; }
    function hasTab(id) { return TABS.some(function (t) { return t.id === id; }); }
    function inBar(t) { return !TV.PORTRAIT || (inGroup(t.id) ? t.id === groupTab() : !!BAR[t.id]) || !BASE_IDS[t.id]; }
    function barTab(id) { return TV.PORTRAIT && inGroup(id) ? groupTab() : id; }
    var tabEls = [], tabIndex = 0, focusOn = "tabs", current = null, prevTab = null;

    /* The tabs, with one per media server (Plex, Jellyfin, Emby: js/library.js) after Series */
    function buildTabs() {
        var media = TV.library ? TV.library.tabs() : [];
        mediaIds = media.map(function (t) { return t.id + "=" + t.label; }).join(",");
        // Settings > Display > Sports Tab off (#25): no Sports tab, and nothing of Sports ever loads (it loads when shown)
        var base = BASE.filter(function (t) { return t.id !== "sports" || TV.pref("sportsTab") !== false; });
        // little memory (core.js TV.SMALL): the TV guide off takes its tab away too
        if (TV.SMALL && TV.pref("tvGuide") === false) base = base.filter(function (t) { return t.id !== "guide"; });
        // Settings > Display > Guide Tab off (#48)
        if (TV.pref("guideTab") === false) base = base.filter(function (t) { return t.id !== "guide"; });
        // (3.8.1, #223) Settings > Display > Live TV and TV Guide: the TV Guide alone, by its whole name
        else if (TV.pref("liveTabs") === "guide" && base.some(function (t) { return t.id === "guide"; })) base = base.filter(function (t) { return t.id !== "live"; }).map(function (t) {
            return t.id === "guide" ? { id: "guide", sym: t.sym, label: T("TV Guide"), short: t.label } : t; });
        // (3.0) Settings > Display > Podcasts Tab off
        if (TV.pref("podcastsTab") === false) base = base.filter(function (t) { return t.id !== "podcasts"; });
        var after = base.map(function (t) { return t.id; }).indexOf("series") + 1;
        TABS = base.slice(0, after).concat(media, base.slice(after));
        var nav = TV.$("tabs");
        nav.innerHTML = "";
        // (2.1) a phone: the tabs in their capsule of glass, Search in its own circle beside it (iOS 26's bar)
        var group = TV.PORTRAIT ? el("div", "tabs__glass") : null;
        if (group) nav.appendChild(group);
        nav.classList.toggle("is-split", !!group);
        nav.classList.remove("is-mini");
        tabEls = TABS.map(function (t) {
            // (2.0) Settings > Display > Appearance > Top Bar (js/look.js): words, icons (the name shows on the tab you are on), or both
            var bar = TV.pref("topBar") || "words";
            // (2.0, iPhone 08/12) a phone held upright: the tabs at the bottom, as phone apps have them, each its icon over its name
            if (TV.PORTRAIT) {
                var pt = el("div", "tab" + (inBar(t) ? "" : " tab--off") + (t.id === "search" ? " tab--search" : ""), "<i class='tab__ic'>" + TV.icon(t.icon || t.sym || "grid", 30) + "</i><span class='tab__name'>" + esc(t.short || t.label) + "</span>");
                pt.setAttribute("data-id", t.id);
                (t.id === "search" ? nav : group).appendChild(pt);
                return pt;
            }
            var e = el("div", "tab", t.icon ? TV.icon(t.icon, 30) : bar === "words" ? esc(t.label) : TV.icon(t.sym || "grid", 30) + "<span class='tab__name'>" + esc(t.label) + "</span>");
            nav.appendChild(e);
            return e;
        });
        /* (iPhone 08/12) a phone: the bar in Liquid Glass (css/tv2.css), a lens of lighter glass gliding to the page you are
           on; past 8 tabs (a media server's), the icons alone */
        /* (2.1) the lens is back, as iOS 26's selection: the capsule of the page you are on, under the finger while it
           touches the bar (it stuck there and showed twice in 2.0: now let go on every way the touch ends, and the tab has
           no light of its own any more) */
        lens = null; lensAt = ""; barFit = "";
        if (group) { lens = el("i", "tabs__lens"); group.insertBefore(lens, group.firstChild); }
        nav.classList.toggle("is-many", TV.PORTRAIT && TABS.filter(inBar).length > 6);
        if (head) head._key = "";
        pipPill();
        fitTop();
    }
    var lens = null, lensAt = "", lensHeld = null, barFit = "", lensGap = 0, lensH = 0;
    /* (iPhone 08/12) The bar's geometry, as iOS 26's: the lens the same gap from the bar's edge all around, so at either
       end its round end sits inside the bar's own (concentric). Narrow tabs (8 on a phone): the end tabs are moved in
       until their middle is the middle of the bar's round end, and the lens is a circle on each tab; wide tabs (sideways,
       or fewer tabs): the lens is the tab's own width, a capsule. Before, the end tabs sat off the lens's middle and
       their name ran past its edge */
    /* (2.1) the capsule of the tabs (iOS 26): the same gap between its edge and the lens all around, the lens's radius
       the capsule's less that gap, so at either end the lens's round end follows the capsule's (concentric) */
    function fitBar() {
        var g = lens.parentNode, H = g.offsetHeight, W = g.offsetWidth;
        var key = W + "," + H;
        if (!H || !W || key === barFit) return;
        barFit = key;
        lensGap = Math.max(5, Math.round(H * 0.06)); lensH = H - 2 * lensGap;
        g.style.padding = lensGap + "px";
        lens.style.top = lens.style.bottom = lensGap + "px"; lens.style.borderRadius = lensH / 2 + "px";
    }
    /* Where the lens goes for a point of the bar (its middle there): a circle on a narrow tab, the tab's width on a wide
       one; never past the bar's inner edge */
    function lensBox(mid) {
        var g = lens.parentNode, e = tabAtX(mid);
        var w = Math.max(lensH, e ? e.offsetWidth : 0);
        // a tab's own place when the lens is on it (not the finger's): its round ends on the capsule's at either end
        var m = e && !lensHeld ? e.offsetLeft + e.offsetWidth / 2 : mid;
        return { w: w, x: TV.clamp(m - w / 2, lensGap, Math.max(lensGap, g.clientWidth - lensGap - w)) };
    }
    function inGlass(e) { return !!lens && e.parentNode === lens.parentNode; }
    function tabAtX(x) {
        var vis = tabEls.filter(function (e) { return e.offsetWidth && inGlass(e); });
        for (var i = 0; i < vis.length; i++) { var e = vis[i]; if (x >= e.offsetLeft && x < e.offsetLeft + e.offsetWidth) return e; }
        return !vis.length ? null : x < vis[0].offsetLeft ? vis[0] : vis[vis.length - 1];
    }
    /* (2.1) the lens on its way to a tab, stretched a moment as a drop of liquid glass (iOS 26); "scale", apart from
       the transform it glides with, both drawn by the GPU while the page under is built */
    function lensTo(e) {
        if (!lens || lensHeld) return;
        fitBar();
        var from = lensAt;
        lensPlace(lensBox(e.offsetLeft + e.offsetWidth / 2));
        lensAt = e.offsetLeft + "," + e.offsetWidth;
        if (from && from !== lensAt) lensStretch();
    }
    var goingT = 0;
    function lensStretch() {
        // on its way, a clearer drop of glass (css #tabs.is-going)
        var nav = lens.parentNode.parentNode;
        nav.classList.add("is-going"); clearTimeout(goingT); goingT = setTimeout(function () { nav.classList.remove("is-going"); }, 340);
        if (!lens.animate || TV.pref("reduceMotion")) return;
        try { lens.animate([{ scale: "1 1" }, { scale: "1.14 0.9", offset: 0.3 }, { scale: "0.97 1.03", offset: 0.65 }, { scale: "1 1" }], { duration: 520, easing: "ease-out" }); } catch (x) {}
    }
    function lensPlace(b, lifted) { lens.style.width = b.w + "px"; lens.style.transform = TV.tx(b.x, lens) + (lifted ? " scale(1.08)" : ""); lens.style.opacity = "1"; }
    function paintLens() {
        if (!lens || lensHeld) return;
        fitBar();
        var e = tabEls[TABS.map(function (t) { return t.id; }).indexOf(barTab(current))];
        // Search (its own circle), Settings (behind your picture), the capsule shrunk: no lens
        if (!e || !e.offsetWidth || !inGlass(e) || lens.parentNode.parentNode.classList.contains("is-mini")) { lens.style.opacity = "0"; lensAt = ""; return; }
        var at = e.offsetLeft + "," + e.offsetWidth;
        if (at === lensAt) return;
        // the first time (and after the screen turned) it is there at once; then it glides
        if (!lensAt) lens.style.transition = "none";
        lensPlace(lensBox(e.offsetLeft + e.offsetWidth / 2));
        if (!lensAt) { void lens.offsetWidth; lens.style.transition = ""; }
        lensAt = at;
    }
    /* (iPhone 08/12) The lens under the finger, as iOS 26's: touched anywhere on the bar it comes to the finger, a
       little bigger, and follows it the whole length of the bar; the tab it is on when the finger lets go opens
       (js/touch.js). x: the finger's clientX */
    function lensX(x) { var nav = lens.parentNode, r = nav.getBoundingClientRect(); return (TV.RTL ? r.right - x : x - r.left) * (nav.offsetWidth / (r.width || 1)); }
    var lensOver = null;
    function lensUnder(mid) {
        var e = tabAtX(mid);
        tabEls.forEach(function (t) { t.classList.toggle("is-under", t === e); });
        // each tab the lens comes onto: the phone's light tap, as iOS's own tab bars give (no sound: the user's choice)
        if (e !== lensOver) { if (lensOver) TV.haptic("select"); lensOver = e; }
        return e;
    }
    function lensGrab(x) {
        if (!lens || !lens.offsetHeight || lens.parentNode.parentNode.classList.contains("is-mini")) return false;
        fitBar();
        var mid = lensX(x);
        lensHeld = { mid: mid }; lensOver = null;
        TV.haptic("light");
        lens.parentNode.parentNode.classList.add("is-held");
        lens.style.transition = "transform 160ms cubic-bezier(0.25, 1.3, 0.4, 1), width 160ms ease, opacity 200ms ease";
        lensHeld = null; var b = lensBox(mid); lensHeld = { mid: mid };
        lensPlace(b, true);
        lensUnder(mid);
        return true;
    }
    function lensMove(x) {
        if (!lensHeld) return;
        var mid = lensX(x);
        lensHeld.mid = mid;
        lens.style.transition = "transform 60ms linear, width 160ms ease, opacity 200ms ease";
        lensPlace(lensBox(mid), true);
        lensUnder(mid);
    }
    /* go: open the tab under the lens (a tap, or the finger moved along the bar), straight from where the lens is; true
       when it opened one. Else (the touch cancelled, or on the page you are on) the lens goes back to its tab */
    function lensDrop(go) {
        if (!lensHeld) return false;
        var e = tabAtX(lensHeld.mid);
        lensHeld = null;
        lens.parentNode.parentNode.classList.remove("is-held");
        tabEls.forEach(function (t) { t.classList.remove("is-under"); });
        lens.style.transition = "";
        lensAt = "held";                                   // not "" (that would place it at once): it glides back
        if (go && e && !e.classList.contains("is-current") && TV.shell.tapTab(e)) return true;
        paintLens();
        return false;
    }
    if (TV.turned) TV.turned(function () { lensAt = ""; barFit = ""; setTimeout(paintLens, 120); });
    /* (2.1) As iOS 26's bars (Music, Photos, the Apple TV app): a page scrolled down, the capsule shrinks to a circle with
       its page's icon, Search stays; scrolled back up, or the circle touched, it opens again (js/touch.js barFollow).
       Not on Search (no tab of the capsule to show) */
    var miniT = 0;
    function barMini(on) {
        var nav = TV.$("tabs");
        if (!lens || !nav) return;
        var cur = tabEls[TABS.map(function (t) { return t.id; }).indexOf(barTab(current))];
        // (2.1.2) only for a tab the capsule shows: Settings' tab is hidden on a phone (tab--off), and scrolled there (a
        // playlist's form, typing in it) the capsule shrank to nothing, a 6-point sliver in the corner, the tabs gone
        on = !!on && !(TV.glassBar && TV.glassBar()) && TV.PORTRAIT && !!cur && inGlass(cur) && !cur.classList.contains("tab--off") && !lensHeld;
        if (on === nav.classList.contains("is-mini")) return;
        nav.classList.toggle("is-mini", on);
        clearTimeout(miniT);
        if (on) { lens.style.opacity = "0"; lensAt = ""; }
        // open again: the lens comes back on its tab once the capsule has its length again
        else miniT = setTimeout(function () { lensAt = ""; barFit = ""; paintLens(); }, 420);
    }
    /* (2.0) A video in the corner (picture in picture, js/osd.js). (2.1) Its pill at the end of the tabs is gone: it
       served no purpose and crowded the bar. Back from the tabs, or a touch or click on the video, brings it back full
       screen (the corner says so). */
    function pipOn() { return !!(TV.osd && TV.osd.pip && TV.osd.pip.on()); }
    function pipPill() {
        if (tabIndex >= TABS.length) tabIndex = Math.max(0, TABS.map(function (t) { return t.id; }).indexOf(current));
        paintTabs();
    }
    function paintTabs() {
        var cb = barTab(current);
        tabEls.forEach(function (e, i) {
            if (focusOn === "tabs" && i === tabIndex && !TV.PORTRAIT) TV.grow(e);                     // no wider than the space between two tabs
            e.classList.toggle("is-focused", focusOn === "tabs" && i === tabIndex && !TV.PORTRAIT);
            e.classList.toggle("is-current", TABS[i].id === cb);
        });
        if (TV.motion) TV.motion.tab(TV.$("tabs"), focusOn === "tabs" ? tabEls[tabIndex] : null);
        var pd = TV.$("profileDot");
        if (pd) pd.classList.toggle("is-focused", focusOn === "tabs" && tabIndex >= TABS.length && !TV.PORTRAIT);
        paintHead();
        paintLens();
    }
    function viewOf(id) { return TV.views[id]; }

    /* (2.1) A phone: the top of each page, as the Apple TV app's: its name in big letters at the left, your picture at
       the right (Settings, and the profiles in them). Live TV, the Guide and Sports: a switch between the three instead
       of the name. Home has its own top (js/home.js), Settings its own (js/settings.js). The pages start under it
       (css/tv2.css .has-phead, TV.headRoom). */
    var head = null, HEAD_H = 112;
    function paintHead() {
        var on = TV.PORTRAIT && !!current && current !== "home" && current !== "settings";
        var was = document.documentElement.classList.contains("has-phead");
        document.documentElement.classList.toggle("has-phead", on);
        if (!on) { if (head) head.classList.remove("is-on"); if (was) headMoved(); return; }
        if (!head) { head = el("div", "phead"); head.id = "phead"; document.body.appendChild(head); }
        var group = inGroup(current) ? TABS.filter(function (t) { return inGroup(t.id); }) : null;
        var key = current + "|" + (group ? group.map(function (t) { return t.id; }).join(",") : "") + "|" + TV.langKey;
        if (head._key !== key) {
            head._key = key;
            var t = TABS.filter(function (x) { return x.id === current; })[0];
            head.innerHTML = (group && group.length > 1
                ? "<div class='seg" + (group.length > 3 ? " seg--4" : "") + "'>" + group.map(function (g) {
                      return "<span class='seg__i" + (g.id === current ? " is-on" : "") + "' data-tab='" + g.id + "'>" + esc(g.id === "live" ? T("Channels") : g.label) + "</span>"; }).join("") + "</div>"
                : "<span class='phead__title'>" + esc(t ? t.label : "") + "</span>") +
                "<span class='phead__me' id='headMe'></span>";
            paintProfile();
        }
        head.classList.add("is-on");
        if (!was) headMoved();
    }
    // the pages under the top moved down or up: the ones laid out in figures follow (the video of Live TV, the Guide)
    function headMoved() { var v = current && viewOf(current); if (v && v.relayout) setTimeout(function () { v.relayout(); }, 0); }
    TV.headRoom = function () { return document.documentElement.classList.contains("has-phead") ? (TV.WIDE ? 84 : HEAD_H) : 0; };   // css/tv2.css --head-h

    var searchFrom = null;          // the tab the quick search was opened from (the magnifier, the remote's key): Back goes there
    function go(id, enter) {
        if (id === "live" && !hasTab("live")) id = "guide";          // (3.8.1, #223) its tab put away
        var i = TABS.map(function (t) { return t.id; }).indexOf(id);
        if (i < 0) return;
        if (id !== "search") searchFrom = null;
        tabIndex = i;
        if (current !== id) {
            prevTab = current;
            var old = current ? TV.$("v-" + current) : null, side = TABS.map(function (t) { return t.id; }).indexOf(prevTab);
            // (2.1) another page: the capsule opens again, as iOS's
            if (TV.PORTRAIT) { barMini(false); if (TV.barShow) TV.barShow(); }
            if (current && viewOf(current)) viewOf(current).hide(id);     // the next tab: Live TV and the Guide hand their channel over
            document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("is-on"); });
            TV.$("v-" + id).classList.add("is-on");
            current = id;
            paintHead();                                  // (2.1) a phone: the page's top first, the page laid out under it
            var t0 = Date.now();
            viewOf(id).show();
            if (TV.motion) TV.motion.page(TV.$("v-" + id), side < 0 ? 0 : i > side ? 1 : -1, old);          // (2.6) from the side of its tab
            if (TV.DEV) requestAnimationFrame(function () { requestAnimationFrame(function () { TV.log("page " + id + " shown in " + (Date.now() - t0) + " ms"); }); });
            if ((id !== "live" && id !== "guide") || TV.pref("startPlay") === "resume") TV.setPref("startTab", id === "settings" || id === "search" ? "home" : id);
        }
        // (2.0) Settings shut (a kids profile, or locked by a code): its page is not drawn behind the tab either
        // (resting on the tab showed a kid the account's e-mail and the playlists)
        TV.$("v-settings").classList.toggle("is-shut", id === "settings" && settingsShut());
        if (enter) toView(); else { focusOn = "tabs"; viewOf(id).blur(); }
        paintTabs();
        TV.$("top").classList.remove("is-hidden");
    }
    /* (2.4.9, #172) a kids profile: Settings is a small page of its own (js/settings.js kidPage: its Home, its colors, its
       cards), unless a grown-up said no on the profile's page. No code for it: nothing of the grown-ups is on it */
    function kidSpace() { return TV.profiles.isKid() && !TV.profiles.current().fixed; }
    function settingsShut() { if (kidSpace()) return false; return TV.profiles.isKid() || !!(TV.settingsCode() && !(TV.settingsOpenUntil > Date.now())); }
    function toView() {
        // (2.0) a kids profile: Settings is where you change profile (a grown-up's asks its code)
        // Who's Watching closed without a choice: back to the tab before (Settings stayed drawn behind it, a kid's
        // screen showing the account's e-mail and playlists)
        if (current === "settings" && TV.profiles.isKid() && !kidSpace()) { var was = prevTab; toTabs(); askWho(true, function () { if (current === "settings") go(was && was !== "settings" ? was : "home"); }); return; }
        // (2.0) Settings locked by a code (Settings > Privacy): asked once, then open for 10 minutes
        if (current === "settings" && !kidSpace() && TV.settingsCode() && !(TV.settingsOpenUntil > Date.now())) {
            toTabs();                                  // the page stays shut behind the code (keys stay on the tabs)
            TV.askPin({ title: T("Settings Are Locked"), message: T("Type the code to open them."),
                check: function (p) { return TV.pinHash(p) === TV.pref("settingsPin"); },
                onDone: function () { TV.settingsOpenUntil = Date.now() + 10 * 60000; toView(); } });
            return;
        }
        focusOn = "view";
        if (current === "settings") TV.$("v-settings").classList.remove("is-shut");
        paintTabs();
        viewOf(current).enter();
    }
    function toTabs() {
        focusOn = "tabs";
        TV.$("top").classList.remove("is-hidden");
        viewOf(current).blur();
        paintTabs();
    }

    var switchTimer = null;
    var inPage = 0;              // (2.1.3) a pointer walking the focus: the arrows stay in the page (TV.shell.inPage)
    var screen = {
        key: function (code) {
            var K = TV.KEY;
            if (focusOn === "tabs") {
                if (tabIndex >= TABS.length) {                // your picture in the clock's pill
                    if (code === K.LEFT) { tabIndex = TABS.length - 1; TV.sound.tick(); paintTabs(); clearTimeout(switchTimer); switchTimer = setTimeout(function () { go(TABS[tabIndex].id); }, 110); return; }
                    if (TV.isBack(code)) { go(current || "home"); return; }
                    if (code === K.DOWN) { tabIndex = Math.max(0, TABS.map(function (t) { return t.id; }).indexOf(barTab(current))); TV.sound.tick(); toView(); return; }
                    TV.sound.edge();
                    return;
                }
                if (code === K.LEFT || code === K.RIGHT) {
                    var n = tabIndex + (code === K.LEFT ? -1 : 1);
                    /* (2.1.3, #113) past the last tab, your picture: OK there shows Who's Watching, another profile at once,
                       as on an Apple TV (it took leaving APL TV and opening it again) */
                    if (n === TABS.length && TV.$("profileDot") && !TV.PORTRAIT) { clearTimeout(switchTimer); tabIndex = n; TV.sound.tick(); paintTabs(); return; }
                    if (n < 0 || n >= TABS.length) { TV.sound.edge(); return; }
                    tabIndex = n; TV.sound.tick(); paintTabs();
                    clearTimeout(switchTimer);
                    switchTimer = setTimeout(function () { go(TABS[tabIndex].id); }, 110);
                    return;
                }
                if (code === K.DOWN) { clearTimeout(switchTimer); if (current !== TABS[tabIndex].id) go(TABS[tabIndex].id); TV.sound.tick(); toView(); return; }
                // (2.1) a video in the corner: Back from the tabs, on any page, brings it back full screen
                if (TV.isBack(code)) { if (pipOn()) TV.osd.pip.full(); else if (current !== "home") go("home"); else askQuit(); return; }
                if (TV.digit(code) >= 0 || code === K.CH_UP || code === K.CH_DOWN) { go("live", true); viewOf(groupTab()).key(code); return; }
                return;
            }
            var v = viewOf(current);
            if (TV.isBack(code)) {
                if (v.backHandled && v.backHandled()) return;
                /* (2.1) a phone has no focus on the tabs: Back goes back at once, Settings to the page you came from,
                   any other page to Home, Home asks whether to quit (it took two presses, the first one doing nothing) */
                if (TV.PORTRAIT) {
                    if (current === "settings") { go(prevTab && prevTab !== "settings" ? prevTab : "home"); toView(); }
                    else if (current !== "home") { go("home"); toView(); }
                    else if (pipOn()) TV.osd.pip.full(); else askQuit();
                    return;
                }
                if (current === "search" && searchFrom && TABS.some(function (t) { return t.id === searchFrom; })) { var back = searchFrom; go(back, true); return; }
                toTabs();
                return;
            }
            var handled = v.key(code);
            /* (2.1.3) Up at the top of a page goes to the tabs, as on tvOS. Not on a phone held upright (its tab bar is at
               the bottom, under the thumb, with no focus of its own), nor when a finger or the mouse walks the focus
               (js/touch.js stepToward): a tap on a page's title pressed Up, the focus went to the tabs, and the Back
               arrow went away with it (on an iPhone, no way back but the tab bar) */
            if (!handled && code === K.UP && !TV.PORTRAIT && !inPage) { TV.sound.tick(); toTabs(); }
        },
        ok: function () {
            if (focusOn === "tabs" && tabIndex >= TABS.length) { TV.sound.select(); askWho(true); return; }
            if (focusOn === "tabs") { clearTimeout(switchTimer); if (current !== TABS[tabIndex].id) go(TABS[tabIndex].id); toView(); return; }
            viewOf(current).ok();
        },
        canHold: function () { var v = viewOf(current); return focusOn === "view" && !!v.longOk && (!v.canHold || v.canHold()); },
        onHoldStart: function () { var v = viewOf(current); if (focusOn === "view" && v.onHoldStart) v.onHoldStart(); },     // (2.4.2, #150) Search's microphone listens from the press
        longOk: function () { viewOf(current).longOk(); }
    };
    function askQuit() {
        if (TV.WEB) return;            // (2.3) a browser: nothing to quit, the tab stays
        if (TV.WEBOS && TV.STORE) { TV.player.stop(); TV.hide(); return; }      // (2.5.7) LG's store: Back on the first page shows the TV's Home, without a question
        TV.alert({ title: T("Quit APL TV?"), buttons: [{ label: T("Quit"), run: function () { TV.player.stop(); TV.exit(); } }, { label: T("Cancel") }], focus: 1 });
    }

    // a media server added or removed: its tab comes or goes
    D.onChange(function () {
        if (!TV.library || !tabEls.length) return;
        var now = TV.library.tabs().map(function (t) { return t.id + "=" + t.label; }).join(",");
        if (now === mediaIds) return;
        retab();
    });
    if (TV.turned) TV.turned(function () {
        if (tabEls.length) retab();                    // a phone turned: the tabs at the bottom or the top
        /* (2.4.2) back to the phone's layout after a video sideways, which had the TV's: Movies hid the tabs there (the plot
           above the posters, topAway), and the phone's layout never showed them again (no tabs after a film) */
        if (TV.PORTRAIT) TV.$("top").classList.remove("is-hidden");
    });
    /* The tabs drawn again (a media server, the Sports tab switched on or off); the one you were on stays focused */
    function retab() {
        var was = TABS[tabIndex] && TABS[tabIndex].id;
        buildTabs();
        var ids = TABS.map(function (t) { return t.id; });
        if (current && ids.indexOf(current) < 0) { go("home"); return; }
        tabIndex = Math.max(0, ids.indexOf(was));
        paintTabs();
    }

    /* (2.0) the gamepad's LB/RB (and a computer's Page keys are left alone): the tab before or after, the page staying
       where the focus was; Search and Settings are reached by the arrows */
    // noWrap (a swipe on a touch screen, js/touch.js): no tab after the last one, nor from Search or Settings
    function step(d, noWrap) {
        if (TV.topNav() !== screen) return false;
        var ids = TABS.map(function (t) { return t.id; }).filter(function (id) { return id !== "search" && id !== "settings"; });
        var i = ids.indexOf(current), n = ((i < 0 ? 0 : i) + d + ids.length) % ids.length;
        if (noWrap && (i < 0 || i + d < 0 || i + d >= ids.length)) { TV.sound.edge(); return false; }
        TV.sound.tick();
        var inView = focusOn === "view";
        go(ids[n]);
        paintTabs();
        if (inView) toView();
        return true;
    }
    TV.addHotkey(function (code) {
        if (code !== 1201 && code !== 1202 && code !== 1203) return false;
        if (code === 1203) {
            // the keyboard key: the search page (its keyboard), unless a text is being typed (desktop/keyboard.js has it)
            if (TV.keyboardOpen && TV.keyboardOpen()) return false;
            if (TV.topNav() === screen) { go("search"); paintTabs(); toView(); }
            return true;
        }
        // in the player: the channel down / up (the keys the TV's remote gives)
        if (TV.osd && TV.osd.isOpen()) { var k = new KeyboardEvent("keydown", { bubbles: true }); var c = code === 1201 ? TV.KEY.CH_DOWN : TV.KEY.CH_UP;
            Object.defineProperty(k, "keyCode", { get: function () { return c; } }); global.dispatchEvent(k); return true; }
        return step(code === 1201 ? -1 : 1) || true;
    });

    /* The quick search from any tab (the magnifier left of the filters, the yellow key of the remote): the Search tab with
       its one-row keyboard ready; Back returns to where you were. Only from a tab's own screen, never over a menu or a video; not on a phone (its own field). */
    var AREA = { movies: "movies", series: "series", live: "live", guide: "live" };      // the tabs whose quick search is theirs alone
    TV.openSearch = function () {
        if (TV.REAL_TYPE || TV.topNav() !== screen || !current || current === "search" || !TABS.some(function (t) { return t.id === "search"; })) return false;
        var from = current;
        if (TV.search && TV.search.scoped) TV.search.scoped(AREA[from] || "");
        TV.sound.select();
        go("search", true);
        searchFrom = from;
        return true;
    };
    /* Functions by name, for the remote's keys and for anything outside APL TV (Vetro, APL Launcher, a script): the name
       comes as the app control / launch parameter action=<name> (see readRequest), or TV.action("<name>") in the page.
       Keys: the table below, with your own on top (TV.mapKey, kept): any key of the remote can run any function. */
    var ACTIONS = {
        // the search key: in Movies, Series, Live TV or the Guide the quick search of that tab; on any other tab the main search
        // (its own tab); inside the Search tab the TV's own keyboard
        "search": function () { return current === "search" ? !!(TV.search && TV.search.keyboard()) : TV.openSearch(); },
        "last-channel": function () { var ch = D.channel(TV.pref("lastChannel")); if (!ch) return false; TV.live.play(ch); return true; },
        "home": function () { go("home", true); return true; },
        "ask": function () { if (!TV.ask || !TV.ask.can()) return false; TV.ask.open(); return true; },          // (2.6) js/ask.js
        // (2.4) PRE-CH outside the player: the channel watched before the one playing, or the last one, full screen
        // (in the player, js/osd.js recall)
        "previous-channel": function () { return !!(TV.live && TV.live.recall && TV.live.recall()); },
        // (2.4) the categories of the Guide when it shows, else of Live TV (the CH LIST key)
        "categories": function () {
            if (current === "guide" && TV.views.guide && TV.views.guide.categories) return TV.views.guide.categories();
            if (current !== "live") go("live", true);
            if (current === "guide") return !!(TV.views.guide.categories && TV.views.guide.categories());
            return !!(TV.live && TV.live.categories && TV.live.categories());
        }
    };
    // the yellow key, the search key; (2.4) PRE-CH, GUIDE and CH LIST outside the player too (they did nothing there)
    var KEYS_DEFAULT = { 405: "search", 170: "search", 10190: "previous-channel", 458: "tab:guide", 10073: "categories" };
    var KEYS_FIXED = { 13: 1, 27: 1, 8: 1, 37: 1, 38: 1, 39: 1, 40: 1, 10009: 1, 461: 1 };  // OK, Back, the arrows: never remapped
    TV.actions = function () { return Object.keys(ACTIONS).concat(TABS.map(function (t) { return "tab:" + t.id; })); };
    TV.action = function (name) {
        name = String(name || "").toLowerCase().replace(/^\s+|\s+$/g, "");
        var m = /^tab:(.+)$/.exec(name);
        if (m) { if (!TABS.some(function (t) { return t.id === m[1]; })) return false; go(m[1], true); return true; }
        var fn = ACTIONS[name];
        if (!fn) { TV.log("action: unknown " + name); return false; }
        TV.log("action: " + name);
        return !!fn();
    };
    /* Your own key: TV.mapKey(405, "tab:movies"); "" gives the key back (the default is off too), null the default again */
    TV.mapKey = function (code, name) {
        code = parseInt(code, 10);
        if (!code || KEYS_FIXED[code]) return false;
        var map = TV.pref("keymap") || {};
        if (name === null || name === undefined) delete map[code]; else map[code] = String(name);
        TV.setPref("keymap", map);
        return true;
    };
    TV.keyMap = function () { var o = {}, k, mine = TV.pref("keymap") || {}; for (k in KEYS_DEFAULT) o[k] = KEYS_DEFAULT[k]; for (k in mine) o[k] = mine[k]; return o; };
    // (2.4, #84) for Settings › Remote Buttons (js/remotekeys.js): a key's own function, and each function's name
    TV.keyDefault = function (code) { return KEYS_DEFAULT[code] || ""; };
    TV.actionLabel = function (name) {
        var m = /^tab:(.+)$/.exec(String(name || ""));
        if (m) { var t = TABS.filter(function (x) { return x.id === m[1]; })[0]; return t ? t.label : ""; }
        return { "search": T("Search"), "last-channel": T("Last Channel"), "previous-channel": T("Previous Channel"), "categories": T("Channel Categories"), "home": T("Home"), "ask": T("Ask APL TV") }[name] || "";
    };
    TV.addHotkey(function (code) {
        var name = TV.keyMap()[code];
        return !!name && !KEYS_FIXED[code] && TV.topNav() === screen && TV.action(name);          // not over a menu or a video
    });

    TV.shell = {
        screen: screen, go: go, toTabs: toTabs, toView: toView, step: step,
        focusOn: function () { return focusOn; },
        pages: function () { return TABS.filter(function (t) { return t.id !== "search" && t.id !== "settings"; }).map(function (t) { return { id: t.id, label: t.label }; }); },
        // (2.3) Home from the phone's remote (js/remote.js): APL TV's Home as the remote's Home key, never out to the launcher
        home: function () { if (!atRest()) homeKey(); },
        // (2.3) the page can take the keys without a question first (Settings locked by a code, a kid's profile): js/touch.js
        canEnter: function () { return !(current === "settings" && settingsShut()); },
        // (2.1.3) the arrow presses made by fn never take the focus up to the tabs (js/touch.js stepToward)
        inPage: function (fn) { inPage++; try { return fn(); } finally { inPage--; } },
        /* (2.1) a TV page scrolled down (Movies' posters, with the plot at the top): the tabs and the clock go away,
           as tvOS's do; they are back with the tabs' focus or another page */
        topAway: function (on) { TV.$("top").classList.toggle("is-hidden", !TV.PORTRAIT && !!on && focusOn === "view"); },     // (2.4.2) never on a phone's layout
        current: function () { return current; },
        // (2.0) in a tab's page, Back goes somewhere (a page of Settings, the guide over a channel): js/touch.js's Back button
        canBack: function () { var v = current && viewOf(current); return focusOn === "view" && !!(v && v.canBack && v.canBack()); },
        retab: function () { if (tabEls.length) retab(); },
        // (2.0) the pointer on an item a page focuses by itself (the guide's programmes): js/touch.js
        pointAt: function (el, click) { var v = current && viewOf(current); return TV.topNav() === screen && !!(v && v.pointAt && v.pointAt(el, click)); },
        // (2.0) a tab touched or clicked (js/touch.js): straight there, into its page (arrows across the tabs opened each one)
        // a tab by its name, and the one the bar shows (js/glass.js: an iPhone's bar drawn by iOS)
        tapId: function (id) { var i = TABS.map(function (t) { return t.id; }).indexOf(id); return i >= 0 && !!tabEls[i] && TV.shell.tapTab(tabEls[i]); },
        barSel: function () { return barTab(current); },
        lensGrab: lensGrab, lensMove: lensMove, lensDrop: lensDrop, barMini: barMini, supportNote: supportNote,
        // (2.1) a phone's top: the switch Channels | Guide | Sports, and your picture (Settings)
        openTab: function (id) {
            if (TV.topNav() !== screen || TABS.map(function (t) { return t.id; }).indexOf(id) < 0) return false;
            TV.sound.tick(); TV.haptic("select");
            if (id !== current) go(id); else { var v = viewOf(current); if (v && v.toTop) v.toTop(); }
            toView();
            return true;
        },
        tapTab: function (e) {
            var i = tabEls.indexOf(e);
            if (i < 0 || TV.topNav() !== screen) return false;
            // (2.1) the capsule shrunk to its circle: touched, it opens again (as iOS's), the page stays
            if (TV.$("tabs").classList.contains("is-mini") && inGlass(e)) { TV.haptic("light"); if (TV.barShow) TV.barShow(); barMini(false); return true; }
            TV.sound.tick(); TV.haptic("select");
            // (2.1) a phone: the lens leaves for the tab at once, and the page opens as it gets there; the lens no longer
            // waited for the page to be drawn (a third of a second on a Galaxy S7) and then jumped
            if (TABS[i].id !== current && TV.PORTRAIT && inGlass(e)) {
                tabEls.forEach(function (t) { t.classList.toggle("is-current", t === e); });
                lensTo(e);
                var id = TABS[i].id;
                // (most of its way first: building a page held the phone's drawing too, and the lens jumped)
                requestAnimationFrame(function () { setTimeout(function () { if (current !== id) go(id); toView(); }, 170); });
                return true;
            }
            if (TABS[i].id !== current) go(TABS[i].id); else {
                tabIndex = i; paintTabs(); var v = viewOf(current); if (v && v.toTop) v.toTop();
                // (2.1) a phone: its tab touched again, the page glides back to its top, as an iPhone's apps do
                var on = TV.NATIVE && document.querySelector(".view.is-on");
                if (on) Array.prototype.forEach.call(on.querySelectorAll(".nat-y, .sheet__listwrap"), function (n) {
                    if (n.scrollTop > 0) { if (n.scrollTo) n.scrollTo({ top: 0, behavior: "smooth" }); else n.scrollTop = 0; }
                });
            }
            toView();
            return true;
        },
        pipChanged: pipPill,
        refreshView: function () { if (current && TV.topNav() === screen) { var v = viewOf(current); if (v.show) v.show(); if (focusOn === "view") v.enter(); else v.blur(); paintTabs(); } }
    };

    /* ---------- opened by another app (APL Launcher's Top Shelf…) ---------- */
    /* LG (webOS): the same requests come as launch parameters, once ({"channel": "…"}, {"search": "…"}) */
    var webosSeen = "";
    function webosParams(p) {
        var S = global.webOSSystem || global.PalmSystem, txt = p ? JSON.stringify(p) : String(S && S.launchParams || "");
        if (!txt || txt === "{}" || txt === webosSeen) return {};
        webosSeen = txt;
        try { return typeof p === "object" && p ? p : (JSON.parse(txt) || {}); } catch (e) { return {}; }
    }
    /* A subscription ending within a week (or ended): said once a day at the start (#49), for each playlist that gives
       its end date (Xtream, Stalker) */
    function warnExpiry() {
        var now = Date.now(), said = TV.load("expSaid", {}) || {}, today = new Date().toDateString(), changed = false;
        D.sources().forEach(function (s) {
            var exp = s.account && s.account.exp;
            if (s.off || !D.forProfile(s) || !exp || exp - now > 7 * 86400000 || now - exp > 30 * 86400000 || said[s.id] === today) return;
            said[s.id] = today; changed = true;
            TV.log("subscription of " + s.name + " ends " + new Date(exp).toISOString().slice(0, 10));
            // (an ended one says so: "until 06/12" read on the 7th, its channels refused, looked like APL TV's fault)
            var d = { d: new Date(exp).toLocaleDateString(TV.locale) };
            TV.toast("“" + s.name + "” · " + (exp < now ? T("Subscription ended {d}", d) : T("Subscription ends {d}", d)), true);
        });
        if (changed) TV.save("expSaid", said);
    }
    /* What APL TV was opened with (a channel, a title, APL Launcher's profile…). Android's is read once: the start
       keeps it for readRequest. */
    var earlyReq = null;
    function requestNow(params) {
        var m = {};
        try {
            if (TV.WEBOS) m = webosParams(params);
            // Android: the Intent's extras, kept by MainActivity.java until read (once)
            else if (TV.ANDROID) { var a = global.APLAndroid; m = (a && a.request && JSON.parse(a.request() || "{}")) || {}; }
            else if (TV.TIZEN) {
                var req = global.tizen.application.getCurrentApplication().getRequestedAppControl();
                var data = (req && req.appControl && req.appControl.data) || [];
                data.forEach(function (d) { m[d.key] = d.value && d.value[0]; });
            }
        } catch (e) {}
        return m || {};
    }
    /* (2.0) APL Launcher says whose profile is on (profile: its id, profileName, profileColor): the APL TV profile that
       goes with it, made the first time; true when it was found or made */
    function launcherProfile(m) {
        if (!m || !m.profile) return null;
        var l = TV.profiles.list(), name = String(m.profileName || "").trim().slice(0, 40), p = null;
        l.forEach(function (x) { if (!p && x.launcher === String(m.profile)) p = x; });
        if (!p && name) l.forEach(function (x) { if (!p && !x.launcher && String(x.name || "").toLowerCase() === name.toLowerCase()) p = x; });
        // APL Launcher's first profile (always "p1": the screen's owner) is APL TV's first one, never linked yet: its
        // history stays theirs
        if (!p && String(m.profile) === "p1" && !l[0].launcher) p = l[0];
        if (!p && TV.profiles.canAdd()) p = TV.profiles.add({ name: name, color: /^#[0-9a-f]{6}$/i.test(m.profileColor || "") ? m.profileColor : undefined, launcher: String(m.profile) });
        // (2.0) a profile kept hidden while Supporter is off (the fourth and more): the screen's own profile instead
        if (!p || TV.profiles.hidden(p.id)) return null;
        var fix = {};
        if (p.launcher !== String(m.profile)) fix.launcher = String(m.profile);
        if (name && !p.name) fix.name = name;
        if (/^#[0-9a-f]{6}$/i.test(m.profileColor || "") && p.color !== m.profileColor) fix.color = m.profileColor;
        // (2.0) its Kids Profile (APL Launcher, OK held on a profile): "0", or the age 7, 12 or 15; the launcher decides
        // for the person it opened APL TV for (an older launcher sends nothing: APL TV's own setting stays)
        if (m.profileKid !== undefined && m.profileKid !== null && m.profileKid !== "") {
            var age = +m.profileKid || 0;
            if ([0, 7, 12, 15].indexOf(age) >= 0 && (+p.kid || 0) !== age) { fix.kid = age || false; p._kidChanged = true; TV.log("profile " + (p.name || p.id) + ": kids " + (age || "off") + " (APL Launcher)"); }
        }
        if (Object.keys(fix).length) TV.profiles.update(p.id, fix);
        return p;
    }
    /* (2.2.1) what the last request said, to tell a new one from the same one read again */
    var lastReqSig = "";
    function reqSig(m) {
        try { return JSON.stringify(Object.keys(m || {}).sort().map(function (k) { return [k, m[k]]; })); } catch (e) { return ""; }
    }
    function readRequest(params, launched) {
        try {
            var m = earlyReq || requestNow(params);
            earlyReq = null;
            lastReqSig = reqSig(m);
            // another profile of APL Launcher while APL TV was open (opened again by the launcher, not just back in
            // front: Samsung gives the same app control again then): it starts again on its own
            var lp = launched ? launcherProfile(m) : null;
            if (lp && (lp.id !== TV.profiles.current().id || lp._kidChanged) && D.catalog()) { TV.profiles.switchTo(lp.id); return true; }
            // (2.3) Simple TV (js/simpletv.js): one of its channels; APL Launcher's Home goes on to the launcher at rest
            if (TV.simple && TV.simple.on()) { if (TV.simple.request(m, launched)) toLauncher(m.back); return true; }
            if (m.channel) { var ch = D.channel(m.channel); if (ch) { TV.live.play(ch); return true; } }
            // From APL Launcher's Top Shelf: a title's page, or straight back into it
            var cat = D.catalog(), byId = function (id) { return cat && D.titleById(id); };
            if (m.title && byId(m.title)) { TV.detail.open(byId(m.title)); return true; }
            if (m.resume && byId(m.resume)) {
                var it = byId(m.resume), r = D.resumeOf(it.id);
                if (it.kind === "movie") TV.detail.play(it, r && !r.done ? r.pos : 0); else TV.detail.open(it, { resume: true });
                return true;
            }
            // (2.2) Home on the remote, sent here by APL Launcher while APL TV is in front (tab=homekey): only when opened
            // again while running, never at a start (an old request read again)
            // (2.5) shared from the Android Share menu: a link or a name, sent on to the TV
            if (m.share && TV.sendlink) { TV.sendlink.shared(m.share); return true; }
            if (m.tab === "homekey") { if (launched) homeKey(m.back); return true; }
            if (m.tab && TV.views[m.tab]) { go(m.tab, true); return true; }
            // a function by name (see TV.actions): action=search, action=tab:movies… (Vetro, a script: any key of the remote can run it)
            if (m.action && TV.action(m.action)) return true;
            // a page of Settings to add a source (APL Launcher, a test): settings=phone|media|plex|jellyfin|stremio
            if (m.settings && TV.setup && /^(phone|media|plex|jellyfin|stremio)$/.test(m.settings)) { TV.setup.media(m.settings); return true; }
            // A search asked from outside (voice, APL Launcher): search=<words>
            if (m.search && TV.voice) { TV.voice.search(String(m.search).slice(0, 80)); return true; }
            if (m.play === "last") { var last = D.channel(TV.pref("lastChannel")); if (last) { TV.live.play(last); return true; } }
        } catch (e) {}
        return false;
    }
    /* ---------- (2.2) Home on the remote, step by step (APL Launcher's "Home in APL TV") ----------
       APL Launcher hands Home over while APL TV is in front (Samsung: APL Overlay, LG: its Home page, Android: APL
       Launcher Home Button). Anywhere in APL TV, Home comes back to APL TV's Home page: the video goes on in the
       corner (picture in picture), the pages open over it close. Home on Home's page at rest: APL Launcher (back:
       its app id on Samsung and LG; on Android the task under APL TV, which is the launcher). Home twice stays the
       launcher's App Switcher. Without APL Launcher nothing of this happens: Home is the TV's. */
    function atRest() { return TV.topNav() === screen && current === "home" && !(TV.osd && TV.osd.isOpen()); }
    function homeKey(back) {
        if (atRest()) { toLauncher(back); return; }
        var player = TV.osd && TV.osd.isOpen();
        // Home's page first, under the player: Live TV and the Guide hand the channel to the player as they go
        if (current !== "home") go("home");
        if (player && !(TV.osd.pip && TV.osd.pip.start && TV.osd.pip.start())) { TV.log("home key: no corner here, the video stops"); TV.osd.close(); }
        // the pages over Home's (a title, a sheet, a menu): each closes as Back closes it; one that stays is left alone
        for (var n = 0; n < 8 && TV.topNav() !== screen; n++) {
            var s = TV.topNav();
            if (!s || !s.key || (TV.osd && s === TV.osd.screenNav)) break;
            try { s.key(TV.KEY.RETURN, { keyCode: TV.KEY.RETURN, preventDefault: function () {} }); } catch (e) { break; }
            if (TV.topNav() === s) break;
        }
        if (TV.topNav() === screen) go("home");
        TV.log("home key: APL TV's Home" + (player ? ", the video in the corner" : ""));
    }
    function toLauncher(back) {
        var id = /^[A-Za-z0-9._-]{3,80}$/.test(String(back || "")) ? String(back) : "", A = global.APLAndroid;
        TV.log("home key: Home at rest, to APL Launcher");
        try {
            if (TV.ANDROID) { if (A && A.background) A.background(); return; }
            if (!id) return;
            if (TV.WEBOS && TV.luna) { TV.luna("luna://com.webos.applicationManager/launch", { id: id }, function () {}); return; }
            if (TV.TIZEN) {
                var Z = global.tizen;
                // SkipReload: the launcher comes back as it was, without starting its page again
                Z.application.launchAppControl(new Z.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null,
                    [new Z.ApplicationControlData("SkipReload", ["Yes"])]), id, function () {}, function () { try { Z.application.launch(id); } catch (e) {} });
            }
        } catch (e) { TV.log("home key: " + e.message); }
    }

    /* Opened again while already in front (APL Launcher's Top Shelf, Home in APL TV): Tizen says so with "appcontrol".
       (2.2.1) On a Samsung M8 APL TV did nothing then (Home in APL TV, tab=movies): the request read may still be the
       one before for a moment, so it is read again until it changes (1 s at most, then taken as it is: the same request
       twice is still a request); and, in case the event doesn't come, a new request is looked for while APL TV is in
       front (a different one only: Home pressed twice needs the event, or APL Launcher's "at"). Said in the log. */
    function takeRequest(why) {
        var tries = 0;
        (function read() {
            var m = requestNow();
            if (reqSig(m) === lastReqSig && why === "event" && tries++ < 4) { setTimeout(read, 250); return; }
            TV.log("request (" + why + "): " + (Object.keys(m).filter(function (k) { return k !== "profileName"; }).map(function (k) { return k + "=" + String(m[k]).slice(0, 24); }).join(" ") || "none"));
            earlyReq = m;
            readRequest(undefined, true);
        })();
    }
    global.addEventListener("appcontrol", function () { setTimeout(function () { takeRequest("event"); }, 100); });
    if (TV.TIZEN) setInterval(function () {
        if (document.hidden || !lastReqSig || !TV.$("boot").classList.contains("is-hidden")) return;
        var sig = reqSig(requestNow());
        if (sig && sig !== lastReqSig) takeRequest("seen");
    }, 1500);
    // LG: opened again while running (its icon, a voice request): the new parameters, then to the front
    document.addEventListener("webOSRelaunch", function (e) {
        var S = global.webOSSystem || global.PalmSystem;
        try { if (S && S.activate) S.activate(); } catch (x) {}
        setTimeout(function () { readRequest(e && e.detail, true); }, 100);
    });
    document.addEventListener("visibilitychange", function () {
        if (!document.hidden) { if (!TV.WEBOS) setTimeout(readRequest, 200); TV.registerKeys(); }
        else pushShelf();
    });

    /* ---------- APL Launcher's Top Shelf ----------
       What you were watching and your channels, with the data to open each one here (app control
       "resume", "title", "channel"). Sent when you leave APL TV and every few minutes. */
    function pushShelf() {
        // APL Launcher: Samsung and LG screens through the helper service (/tmp/apltv-shelf.json), Android through
        // the app itself (ShelfProvider.java, a new .apk: an older one has no Bridge.shelf and gets nothing)
        var A = global.APLAndroid;
        var send = TV.ANDROID ? (A && A.shelf ? function (o) { A.shelf(JSON.stringify(o)); } : null)
                 : (TV.TIZEN || TV.WEBOS) && TV.helper && TV.helper.shelf ? TV.helper.shelf : null;
        if (!send || !D.catalog()) return;
        try {
            var cont = D.continueWatching().slice(0, 12).map(function (x) {
                var it = x.item, r = x.resume;
                return { title: it.title || it.name, sub: r.upNext ? T("Up Next") + " · " + (r.epLabel || "") : (r.epLabel || ""), kind: it.kind,
                         image: TV.sized(it.backdrop || it.poster || "", "w780"), poster: TV.sized(it.poster || "", "w342"),
                         progress: r.upNext || !r.dur ? 0 : Math.round(100 * r.pos / r.dur) / 100, data: { resume: it.id },
                         // (2.3) Android TV's Play Next row (HomeScreen.java): the minute and length (s), when, a wide picture or a poster
                         pos: Math.round(r.pos || 0), dur: Math.round(r.dur || 0), at: r.at || 0, next: !!r.upNext, wide: !!it.backdrop };
            });
            var favs = D.favChannels().filter(function (c) { return !c.own; });          // (Your Channels stay in APL TV)
            var chans = (favs.length ? favs : D.recentChannels()).slice(0, 16).map(function (c) {
                var n = TV.epg.now(c), cur = n && n.cur;
                // (2.3) start and end: Android's home screen and widget drop a programme that is over
                return { name: c.name, num: c.num, logo: c.logo || "", now: cur ? cur[2] : "", start: cur ? cur[0] : 0, end: cur ? cur[1] : 0, data: { channel: c.id } };
            });
            var watched = D.recentlyWatched().slice(0, 12).map(function (it) { return { title: it.title || it.name, kind: it.kind, poster: TV.sized(it.poster || "", "w342"), data: { title: it.id } }; });
            var lc = D.channel(TV.pref("lastChannel")), ln = lc && TV.epg.now(lc), lcur = ln && ln.cur;
            var last = lc ? { name: lc.name, num: lc.num, logo: lc.logo || "", now: lcur ? lcur[2] : "", progress: lcur ? Math.round(TV.epg.progress(lcur) * 100) / 100 : 0, data: { channel: lc.id } } : null;
            var shelfNow = { v: 1, app: "APLTVMedia.TV", at: Date.now(), lang: TV.lang, continueWatching: cont, lastChannel: last, channels: chans, recentlyWatched: watched,
                             favorites: !!favs.length };
            /* (2.3) Android's own home screen too (HomeScreen.java, HomeWidget.java): the same lists, whether the TV's
               Home shows them (Settings > Privacy) and the words of the phone widget in the screen's language */
            if (TV.ANDROID) {
                shelfNow.home = !TV.pref("homeOff");
                shelfNow.labels = { continueWatching: T("Continue Watching"), channels: favs.length ? T("Favorite Channels") : T("Recently Watched Channels"),
                                    empty: T("Your channels and what you're watching show up here.") };
            }
            send(shelfNow);
            /* (2.1.4, heeeedi's PR #109) APL Launcher's Top Shelf: a picture of what is on now for the last channel (the one
               the Favorite Channels row shows, js/ui.js card.channel), not just its small logo; a programme without one (the
               news, sport…) keeps the logo. Sent again once found: the first answer stays at once (Android's shelfNow, when
               APL TV leaves the screen) */
            if (last && lcur && TV.epg.artOf) TV.epg.artOf(lc, lcur).then(function (art) {
                if (!art) return;
                last.image = art; shelfNow.at = Date.now();
                send(shelfNow);
            }, function () {});
        } catch (e) { TV.log("shelf: " + e.message); }
    }
    setInterval(function () { if (!document.hidden) pushShelf(); }, 5 * 60 * 1000);
    TV.pushShelf = function () { clearTimeout(shelfSoon); shelfSoon = setTimeout(pushShelf, 1500); };
    TV.shelfNow = pushShelf;      // Android: MainActivity.java, when APL TV goes to the background
    var shelfSoon = null;
    var themesBuilt = false;
    D.onChange(function (w) { if (w === "catalog" && !themesBuilt && D.catalog()) { themesBuilt = true; setTimeout(D.buildThemes, 1500); } });
    setTimeout(pushShelf, 12000);
    // The title cache of the first versions is cleared once (titles are matched better now)
    setTimeout(function () {
        if (TV.load("pruned-meta-v4")) return;
        var n = 0;
        ["meta:v2:", "meta:v3:", "meta:v4:"].reduce(function (p, pre) { return p.then(function () { return TV.idb.prune(pre).then(function (c) { n += c; }); }); }, Promise.resolve())
            .then(function () { TV.log("old title cache cleared: " + n + " entries"); TV.save("pruned-meta-v4", 1); });
    }, 90000);

    /* ---------- "Pick up where you left off": the movie or episode at its minute, or the last channel ---------- */
    var asked = false;
    function busy() { return TV.osd.isOpen() || TV.detail.isOpen() || TV.player.state() !== "NONE"; }
    /* (2.0) A player that starts meanwhile (a title opened from the launcher's Top Shelf, a channel) closes the question:
       it stayed over the picture, and the remote no longer reached it */
    /* (2.1) The helper of a TV updated from 1.4 stays 1.4's: a helper from before 2.0 never updates itself, and big
       playlists and guides then fall back on the page (the crashes of #93, #98, #101). Installing APL TV once again
       brings the new one. Asked once for that helper, never over a picture or another question */
    /* (2.4.5, crash report #329) the same for a Samsung of 2018 to 2020 installed with 2.0 to 2.1.2: that version's helper
       doesn't start there at all (an old Node), so it never replaced itself either */
    setTimeout(function () { if (TV.TIZEN && TV.helperBroken) tellOldHelper("broken"); }, 60000);
    function tellOldHelper(v, android) {
        if (TV.pref("oldHelperTold") === String(v)) return;
        if (busy() || TV.topNav() !== screen || TV.$("alert").classList.contains("is-open")) { setTimeout(function () { tellOldHelper(v, android); }, 60000); return; }
        TV.setPref("oldHelperTold", String(v));
        TV.log("told: install APL TV once again (helper " + v + ")");
        dropIfBusy(TV.alert({ title: T("Install APL TV Once Again"),
            message: android ? T("This APL TV app is from before 2.0 and can't update itself, so big playlists are slower and APL TV can stop answering. Install the latest APL TV once, from aplsuite.com or its GitHub page.") : v === "broken" ? T("A part of APL TV can't start on this TV with the version that was installed, so big playlists and guides are slower and APL TV can close. Install APL TV once again the way you first installed it (APL Launcher Setup or Apps2Samsung). After that, it updates itself.") : T("A part of APL TV on this TV is still from before 2.0 and can't update itself, so big playlists and guides are slower and APL TV can close. Install APL TV once again the way you first installed it (APL Launcher Setup, Apps2Samsung, or its .ipk on LG). After that, it updates itself.") }));
    }
    /* (2.5.9, #84) An LG TV of little memory with APL TV's 4K version: 1080p proposed, once */
    function uhdHint(tries) {
        if (!TV.UHD_PAGE || !TV.AUTO_LIGHT || TV.STORE || TV.load("uhdHint", 0)) return;
        if (busy() || TV.topNav() !== screen || TV.$("alert").classList.contains("is-open")) { if (tries < 60) setTimeout(function () { uhdHint(tries + 1); }, 15000); return; }
        TV.save("uhdHint", 1);
        TV.log("told: 1080p is smoother on this TV");
        dropIfBusy(TV.settings.askUhd(false, true));
    }
    setTimeout(function () { uhdHint(0); }, 20000);
    /* (2.2.1) Now and then (one start after about 7 days of use), a word on what keeps APL TV going and the Supporter
       page as a code to scan. Only Close: on purpose, nothing switches it off. Never for a Supporter or Lifetime account,
       never on a kid's profile, during the first setup, over a picture or over another question (it waits, then gives up). */
    var usedAt = 0;
    ["pointerdown", "pointermove", "touchmove", "wheel", "keydown"].forEach(function (k) { document.addEventListener(k, function () { usedAt = Date.now(); }, true); });
    function supportNote(tries) {
        tries = tries || 0;
        if (!TV.DONATE || !TV.qr || (TV.supporter && TV.supporter()) || (TV.profiles && TV.profiles.isKid && TV.profiles.isKid())) return;
        if (TV.pref("setupDone") !== 1 || !D.sources().length) return;
        var st = TV.load("supportNote", null) || { day: "", days: 0 }, today = new Date().toDateString();
        if (st.day !== today) { st.day = today; st.days = (st.days || 0) + 1; TV.save("supportNote", st); }
        if (st.days < 7) return;
        if (busy() || TV.topNav() !== screen || TV.$("alert").classList.contains("is-open")) { if (tries < 30) setTimeout(function () { supportNote(tries + 1); }, 60000); return; }
        // (3.7.1) never under the finger or between two presses: it came up in the middle of a scroll
        if (Date.now() - usedAt < 6000) { setTimeout(function () { supportNote(tries); }, 3000); return; }
        st.days = 0; TV.save("supportNote", st);
        TV.log("support note shown");
        dropIfBusy(TV.supportCard());
    }
    function dropIfBusy(close) {
        var root = TV.$("alert"), box = root.firstChild, slow = Date.now() + 30000;
        // for as long as it is open (a channel started 36 s later stayed under it on a Samsung M8), slower after 30 s
        (function check() {
            if (!root.classList.contains("is-open") || root.firstChild !== box) return;
            if (busy()) { close(); return; }
            setTimeout(check, Date.now() > slow ? 2000 : 400);
        })();
    }
    function offerResume() {
        if (asked || !TV.pref("resumePrompt") || busy()) return;
        asked = true;
        var w = TV.load("lastWatch", null);
        if (!w || Date.now() - (w.at || 0) > 7 * 86400000) return;
        TV.save("lastWatch", null);                          // asked once
        var cat = D.catalog();
        if (w.kind === "vod") {
            var it = cat && D.titleById(w.item), r = it && D.resumeOf(w.key);       // (3.5) byId is read with get since 2.4.2: never asked again since then
            if (!it || !r || r.done || r.pos < 60) return;
            var label = (it.title || it.name) + (r.epLabel && it.kind !== "movie" ? " · " + r.epLabel : "");     // a movie's label is only its year
            dropIfBusy(TV.alert({ title: T("Pick up where you left off?"), message: label + "\n" + T("Stopped at {t}", { t: TV.runtime(Math.max(1, Math.floor(r.pos / 60))) }) + (r.dur ? " · " + T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) }) : ""),
                buttons: [
                    { label: T("Resume"), run: function () { goOn(it, w, r.pos); } },
                    { label: T("Not Now") }
                ] }));
        } else if (w.kind === "live") {
            var c = D.channel(w.id);
            if (!c) return;
            dropIfBusy(TV.alert({ title: T("Back to {name}?", { name: c.name }), message: T("The channel you were watching."),
                buttons: [{ label: T("Watch"), run: function () { TV.live.play(c); } }, { label: T("Not Now") }] }));
        }
    }

    // (3.8.1) an episode too starts at once (Resume opened the series' page, and Resume had to be pressed again there)
    function goOn(it, w, pos) {
        if (it.kind === "movie") TV.detail.play(it, pos);
        else if (w.s !== undefined) TV.detail.playVersion(it, { season: w.s, episode: w.e }, pos);
        else TV.detail.open(it, { resume: true });
    }
    /* (3.8.1, #223) Settings > Playback > When APL TV Opens: what was playing goes on by itself (a movie or an episode at its
       minute, a channel, a YouTube video), or the page of a movie or a series you chose. false: neither, the page you left */
    function takeUp(sp) {
        var id = /^title:(.+)$/.exec(sp || ""), it = id && D.titleById(id[1]), w, r;
        if (it) { TV.log("start on the page of " + (it.title || it.name)); TV.detail.open(it); return true; }
        if (sp !== "resume" || !(w = TV.load("lastWatch", null))) return false;
        TV.log("start where it was left: " + w.kind);
        if (w.kind === "live") { it = D.channel(w.id); if (it) TV.live.play(it); return !!it; }
        if (w.kind === "video") { if (!w.v || !TV.video) return false; TV.video.play(w.v); return true; }
        it = D.titleById(w.item); r = it && D.resumeOf(w.key);
        if (!it || (r && r.done)) return false;
        goOn(it, w, r ? r.pos : 0);
        return true;
    }

    /* ---------- (2.0) profiles ---------- */
    function askWho(cancel, onCancel, more) {
        TV.whoIsWatching(Object.assign({ canCancel: cancel, onCancel: onCancel, onPick: function (p) {
            if (p.id === TV.profiles.current().id) return;
            TV.profiles.switchTo(p.id);
        } }, more || {}));
    }
    TV.askWho = askWho;
    /* ---------- start-up ---------- */
    // Pick Up Where You Left Off is not offered over the channel APL TV opened on (Settings > Playback)
    function maybeResume() { if (!TV.startedOnChannel) offerResume(); }
    /* the profile's initial beside the clock */
    function paintProfile() {
        var st = TV.$("status"), b = TV.$("profileDot"), me = TV.$("homeMe");
        // (iPhone 08/12) a phone's Home shows the profile at its top right, one profile or several (js/home.js)
        if (me) me.innerHTML = TV.profileBadge(TV.profiles.current(), 84);
        var hm = TV.$("headMe");
        if (hm) hm.innerHTML = TV.profileBadge(TV.profiles.current(), 66);
        if (TV.profiles.visible().length < 2) { if (b) { b.parentNode.removeChild(b); fitTop(); } return; }
        if (!b) { b = el("span", "status__profile"); b.id = "profileDot"; st.insertBefore(b, st.firstChild); }
        b.innerHTML = TV.profileBadge(TV.profiles.current(), 38);
        fitTop();
    }
    /* (2.1) A TV: the tabs in the middle, unless they would run under the clock's pill on the right (a media server's
       tabs, a long language, the video in the corner's pill, a profile's picture: Polish with both ran 88 px under it).
       Then they start from the left, and if that is not enough the tabs come closer. Measured when the tabs or the
       pill change, never on a key */
    function fitTop() {
        if (TV.PORTRAIT) return;
        var top = TV.$("top"), nav = TV.$("tabs"), st = TV.$("status");
        if (!top || !nav || !st) return;
        top.classList.remove("is-tight", "is-tighter", "is-tightest");
        function hits() { var a = nav.getBoundingClientRect(), b = st.getBoundingClientRect(); return a.width > 0 && b.width > 0 && a.right > b.left - 24 && a.left < b.right + 24; }
        if (!hits()) return;
        top.classList.add("is-tight");
        if (hits()) top.classList.add("is-tighter");
        if (hits()) top.classList.add("is-tightest");          // (3.1) My Files too, in the Cinema's letters
    }
    TV.paintProfile = paintProfile;
    /* (2.4) Reddit: a playlist being read again (data.js busy), a small wheel in the clock's pill (Light Mode: still) */
    if (D.onBusy) D.onBusy(function (on) {
        var st = TV.$("status"), w = TV.$("busyDot");
        if (!st || TV.PORTRAIT) return;
        if (on && !w) {
            w = el("span", "status__busy"); w.id = "busyDot"; w.title = T("Updating your playlist…");
            w.innerHTML = TV.SMALL ? TV.icon("restart", 26) : TV.spinner(26);
            st.insertBefore(w, st.firstChild); fitTop();
        } else if (!on && w) { w.parentNode.removeChild(w); fitTop(); }
    });
    function boot() {
        TV.booting = true;                  // (3.6, #449) all the code ran: js/core.js gives a slow start more time
        TV.registerKeys();
        buildTabs();
        // the tabs' words are their own width once the font has come
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTop, function () {});
        TV.pushNav(screen);
        // (2.0) whose profile: APL Launcher's, or Who's Watching when several and you want it asked, then the playlists
        earlyReq = requestNow();
        // a profile already chosen during this run (Who's Watching, or a restart for another profile): it stays
        var lp = TV.profiles.wasPicked() ? null : launcherProfile(earlyReq);
        // (2.0) the profile of the last time, hidden since (Supporter off): the first one
        if (!lp && TV.profiles.hidden(TV.profiles.current().id)) { TV.profiles.use("main"); TV.log("profile hidden without Supporter: back to the first one"); }
        if (lp) { TV.profiles.use(lp.id); TV.profiles.picked(); TV.log("profile from APL Launcher: " + lp.id); }
        // (2.3) a Simple TV profile opens straight on its channels: leaving it is its list's Switch Profile
        if (!lp && TV.profiles.visible().length > 1 && TV.pref("whoAtStart") !== false && !TV.profiles.wasPicked() && !TV.profiles.isSimple()) {
            TV.$("boot").classList.add("is-hidden");
            /* (2.0) the version on screen works: a downloaded update is not set aside while you choose (boot.js gives it
               20 s to show something; Who's Watching left 20 s on screen put a good update aside, Android TV 07/12) */
            global.TV_BOOT_OK = true;
            TV.whoIsWatching({ onPick: function (p) { TV.profiles.use(p.id); TV.profiles.picked(); TV.$("boot").classList.remove("is-hidden"); startData(); } });
            return;
        }
        startData();
    }
    /* (2.4, #138) the guide kept from the last time, on screen with the Home page (not 1.5 s after it, filling in bit
       by bit): read before it is drawn, a second and a half at most */
    function warmGuide() {
        if (!TV.epg || !TV.epg.warm) return null;
        return Promise.race([TV.epg.warm(), new Promise(function (r) { setTimeout(r, 1500); })]).catch(function () {});
    }
    function startData() {
        var bootMsg = TV.$("bootMsg");
        setTimeout(function () { if (document.body.classList.contains("is-booting") && !bootMsg.textContent) bootMsg.textContent = T("Starting…"); }, 6000);
        TV.log("profile " + TV.profiles.current().id + (TV.profiles.isKid() ? " (kids, up to " + TV.profiles.kidAge() + ")" : ""));
        /* (2.1.3, #116) each profile its own language: the page was made in the language of the profile of the last time.
           The one chosen now (Who's Watching, APL Launcher's) speaks another: APL TV starts again in it, on this profile
           (once in a run for a language, so a storage that can't be written never makes it start again and again). */
        var want = TV.langFor ? TV.langFor(TV.pref("language")) : TV.langKey, again = "";
        try { again = global.sessionStorage.getItem("apltv.langAgain") || ""; } catch (e) {}
        if (want !== TV.langKey && again !== want) {
            TV.log("profile " + TV.profiles.current().id + " is in " + want + ", the page in " + TV.langKey + ": starting again");
            try { global.sessionStorage.setItem("apltv.langAgain", want); } catch (e) {}
            TV.profiles.picked();
            global.location.reload();
            return;
        }
        // (2.1.3, #114) each profile its own Sports tab: the tabs were drawn before the profile was chosen
        if (["sports", "podcasts"].some(function (id) { return TABS.some(function (t) { return t.id === id; }) !== (TV.pref(id + "Tab") !== false); })) retab();
        paintProfile();
        TV.log("APL TV " + TV.VERSION + (global.TV_UPDATE && global.TV_UPDATE.fromBundle ? " (downloaded update, installed " + global.TV_UPDATE.installed + ")" : "") + " starting, " + (TV.PREVIEW ? "preview" : "screen") + ", avplay " + (TV.player.native ? "yes" : "no") + (TV.UHD_PAGE ? ", drawn in 4K" : ""));
        if (TV.clock && (TV.clock.said() || TV.clock.how())) TV.log("clock: " + TV.clock.said() + (TV.clock.how() === "hand" ? " (" + TV.clock.shift() + " min chosen by hand)" : ""));   // (2.4.9)
        TV.heap("start");
        try { if (TV.DEV && navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(function (e) { TV.log("storage " + Math.round(e.usage / 1048576) + " MB used of " + Math.round(e.quota / 1048576) + " MB"); }); } catch (e) {}
        /* (2.1, #84) a playlist loading at the start says so on screen: this version works (boot.js set a downloaded
           update aside after 20 s of a big portal's loading, and the version installed loaded it all again) */
        // (2.5) js/downloads.js: no network and something downloaded: the page of Downloads first, not an error
        if (TV.downloads) TV.downloads.atStart().then(function (yes) { if (yes) TV.downloads.open({ boot: true }); });
        D.start(function (m) { bootMsg.textContent = m; global.TV_BOOT_OK = true; }).then(warmGuide).then(function () {
            D.loadKidTitles();
            var hasData = D.sources().length && D.catalog() && (D.catalog().live.chans.length || D.catalog().movies.items.length);
            var tab = TV.pref("startTab") || "home", always = /^tab:(.+)$/.exec(TV.pref("startPlay") || "");
            if (always) tab = always[1];                  // (3.6.2, #223) Settings > Playback > When APL TV Opens: always this page
            else if ((tab === "live" || tab === "guide") && TV.pref("startPlay") !== "resume") tab = "home";          // (3.8.1) kept for Where You Left Off only
            if (tab === "settings" || tab === "search" || !TV.views[tab] || !TABS.some(function (t) { return t.id === tab; })) tab = "home";
            go(hasData ? tab : "home", true);
            // (2.3) Simple TV: its channels full screen, nothing else offered (js/simpletv.js)
            var simple = !!(TV.simple && TV.simple.on());
            if (simple) TV.simple.start();
            // the first start (or the first after this update): how to show the playlist, then the rest
            function offers() {
                if (simple) return;
                if (TV.pref("setupDone") !== 1 && TV.playlistSetup) setTimeout(function () { TV.playlistSetup(function () { if (hasData) setTimeout(maybeResume, 800); }); }, 700);
                else if (hasData) setTimeout(maybeResume, 1200);
            }
            // a stop without warning last time (js/crash.js): its box comes first
            if (TV.crash) TV.crash.check(offers); else offers();
            setTimeout(function () { TV.$("boot").classList.add("is-hidden"); document.body.classList.remove("is-booting"); if (TV.worlds) TV.worlds.begin(); global.TV_BOOT_OK = true; }, 150);
            // (2.1) a Samsung or LG TV whose helper is still 1.4's (js/helper.js onOld): said once, a while after the start
            if (TV.helper && TV.helper.onOld) TV.helper.onOld(function (v) { setTimeout(function () { tellOldHelper(v); }, 20000); });
            /* (2.1) an Android box whose APL TV app is still 1.4's: the page is new, the app around it is not (a Shield on
               1.4.7 stopped answering four times with a big playlist, crash report). Said once too. */
            var inst = TV.updater && TV.updater.installed ? String(TV.updater.installed() || "") : "";
            if (TV.ANDROID && !TV.IOS && /^1\./.test(inst) && TV.pref("oldHelperTold") !== "apk " + inst) setTimeout(function () { tellOldHelper("apk " + inst, true); }, 20000);
            // (2.4.6) or an old one (js/updater.js APP_MIN, or after a freeze): once, when nothing plays and nothing else is asked
            else if (TV.ANDROID && TV.updater && TV.updater.oldApp) setTimeout(function tellSoon() {
                if (!TV.updater.oldApp()) return;
                if (busy() || TV.topNav() !== screen || TV.$("alert").classList.contains("is-open")) { setTimeout(tellSoon, 60000); return; }
                TV.updater.tellApp(false);
            }, 40000);
            var asked = simple || readRequest();
            // (2.0) a channel when APL TV opens (Settings > Playback): the last one or one you chose
            var sp = TV.pref("startPlay"), startCh = !asked && hasData && sp ? D.channel(sp === "last" ? TV.pref("lastChannel") : sp) : null;
            if (startCh) { TV.startedOnChannel = true; setTimeout(function () { TV.log("start on " + startCh.name); TV.live.play(startCh); }, 300); }
            else if (!asked && hasData && /^(resume$|title:)/.test(sp || "")) { TV.startedOnChannel = true; setTimeout(function () { if (!takeUp(sp)) { TV.startedOnChannel = false; } }, 300); }
            if (TV.voice && !simple) TV.voice.start();
            TV.heap("catalog loaded");
            setTimeout(function () { TV.epg.loadAll(); }, 1500);
            setTimeout(warnExpiry, 20000);
            setTimeout(supportNote, 45000);
        }, function (e) {
            TV.log("start failed: " + e.message);
            global.TV_BOOT_OK = true;
            go("home", true);
            TV.$("boot").classList.add("is-hidden");
        });
    }
    // Dev builds: start the helper early so the PC can read the log
    document.body.classList.toggle("reduce", !!TV.pref("reduceMotion"));       // (2.0) Reduce Motion
    if (TV.DEV && !TV.PREVIEW) setTimeout(function () { TV.helper.ready().catch(function () {}); }, 2000);
    /* Dev builds: smoothness meter. Every 10 s while keys are pressed: frames drawn, frames over 34 ms (a
       visible hitch at 60 Hz), the worst one, how long presses took to show, and the JavaScript memory. */
    if (TV.DEV) (function () {
        var last = 0, frames = 0, slow = 0, worst = 0, keys = [], active = 0, marks = [], causes = {}, slowList = [], win = null;
        TV.mark = function (name) { marks.push([Date.now(), name]); if (marks.length > 40) marks.shift(); };
        function frame(t) {
            if (last) {
                var d = t - last; frames++; if (d > worst) worst = d;
                if (win) { win.frames++; if (d > win.worst) win.worst = d; if (d > 34) { win.slow++; if (win.list.length < 16) win.list.push(Math.round(d) + "@" + (Date.now() - (TV.keyAt || 0)) + (TV.perfTag || "")); } }
                if (d > 34) {
                    slow++;
                    var now = Date.now(), why = "idle";
                    for (var i = marks.length - 1; i >= 0; i--) if (now - marks[i][0] < d + 60) { why = marks[i][1]; break; }
                    causes[why] = (causes[why] || 0) + 1;
                    if (slowList.length < 30) slowList.push(Math.round(d) + why);
                }
            }
            last = t;
            // (2.0) a phone: only while a test measures (a frame asked at every refresh kept the page drawing all the time,
            // even under a glide the screen plays by itself)
            if (TV.PHONE && !win) { running = false; last = 0; return; }
            requestAnimationFrame(frame);
        }
        var running = true;
        requestAnimationFrame(frame);
        TV.perf = { key: function (ms) { keys.push(ms); active = Date.now(); } };
        // a test's own measure: frames drawn between begin and end, the slow ones (over 34 ms) and the worst
        TV.perf.begin = function (label) {
            win = { label: label, t: performance.now(), frames: 0, slow: 0, worst: 0, list: [] };
            if (!running) { running = true; requestAnimationFrame(frame); }
        };
        TV.perf.end = function () {
            if (!win) return "";
            var dur = performance.now() - win.t, s = "perfwin " + win.label + ": " + Math.round(win.frames * 1000 / Math.max(1, dur)) + " fps (" + win.frames + " frames, " + Math.round(dur) + " ms), " +
                win.slow + " slow, worst " + Math.round(win.worst) + " ms" + (win.list.length ? " [" + win.list.join(" ") + "]" : "");
            win = null; TV.log(s); return s;
        };
        var longN = 0, longMs = 0, longList = [], clockGap = Date.now() - performance.now();
        try {
            new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { longN++; longMs += e.duration; if (longList.length < 20) { var at = Math.round(e.startTime + clockGap - TV.keyAt), lastMark = ""; for (var q = marks.length - 1; q >= 0; q--) if (marks[q][0] <= e.startTime + clockGap + 5) { lastMark = marks[q][1] + (Math.round(e.startTime + clockGap - marks[q][0])); break; } longList.push(Math.round(e.duration) + "@" + at + "(" + lastMark + ")"); } }); }).observe({ entryTypes: ["longtask"] });
        } catch (e) { TV.log("no long task observer: " + e.message); }
        setInterval(function () {
            if (Date.now() - active < 11000 && keys.length) {
                var sum = 0, max = 0; keys.forEach(function (k) { sum += k; if (k > max) max = k; });
                var mem = global.performance && performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + " MB" : "?";
                TV.log("perf: " + frames + " frames, " + slow + " slow, worst " + Math.round(worst) + " ms; " + keys.length + " keys, avg " + Math.round(sum / keys.length) + " ms, max " + max + " ms; slow after: " + JSON.stringify(causes) + " " + slowList.join(" ") + " | long tasks " + longN + " = " + Math.round(longMs) + " ms: " + longList.join(" "));
            }
            frames = slow = worst = 0; keys = []; causes = {}; slowList = []; longN = longMs = 0; longList = [];
        }, 10000);
    })();
    global.addEventListener("error", function (e) { if (!/^(Uncaught )?ResizeObserver loop/i.test(e.message || "")) TV.log("JS error: " + e.message + " @" + (e.filename || "").split("/").pop() + ":" + e.lineno); });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})(window);
