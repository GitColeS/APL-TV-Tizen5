/* ============================================================
   simpletv.js (2.3): the Simple TV profile, for someone who just wants the TV
   (grandparents). A profile { simple: [channel ids] } (js/core.js TV.profiles):
   - APL TV opens full screen on the last of its channels, ▲▼ and CH+ CH- go
     from one to the next of them, in the order chosen;
   - OK or Back shows them in a big list: logo, name, what is on now. OK on one
     watches it; Switch Profile at the end leaves (js/ui.js Who's Watching asks
     the code of the Settings, as a kids profile does);
   - nothing else: no tabs (css below), no menus, the keys that go elsewhere do
     nothing (js/osd.js asks here first, js/app.js starts here).
   Chosen from Settings > Profiles or Manage Profiles (TV.simple.menu).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, K = TV.KEY;
    var MAX = 30;
    var root = null, head = null, listEl = null, clockEl = null, emptyEl = null, nav = null, chans = [], over = false, started = false;

    function on() { return !!(TV.profiles && TV.profiles.isSimple && TV.profiles.isSimple()); }
    function idsOf(p) { return p && p.simple && p.simple.slice ? p.simple.slice(0, MAX) : []; }
    // the channels chosen, in their order (one gone from the playlist is left out until it comes back)
    function channels() { return idsOf(TV.profiles.current()).map(function (id) { return D.channel(id); }).filter(Boolean); }
    function playingId() { var c = TV.osd.isOpen() ? TV.osd.current() : null; return c ? c.id : ""; }

    /* ---------- the big list ---------- */
    function build() {
        if (root) return;
        root = el("div", "stv");
        head = el("div", "stv__head");
        head.appendChild(el("div", "stv__who", TV.profileBadge(TV.profiles.current(), 72) + "<span>" + esc(TV.profiles.current().name || T("Me")) + "</span>"));
        clockEl = el("div", "stv__clock");
        head.appendChild(clockEl);
        root.appendChild(head);
        listEl = el("div", "stv__list");
        root.appendChild(listEl);
        emptyEl = el("div", "stv__empty", esc(T("No channels to show yet. Switch Profile, then choose them in Settings > Profiles.")));
        root.appendChild(emptyEl);
        document.body.appendChild(root);
        nav = new TV.Nav({
            onFocus: function (i, t) { inView(t); },
            onSelect: function (i) { pick(i); },
            onBack: back,
            onKey: function (code) {
                if (code === K.CH_UP || code === K.CH_DOWN) { nav.move(code === K.CH_UP ? "up" : "down"); return true; }
                var d = TV.digit(code);
                if (d > 0 && d <= chans.length) { nav.focus(d - 1); pick(d - 1); return true; }
                // the arrows go up and down the list; any other key (the guide, colours, play…) does nothing here
                return code !== K.UP && code !== K.DOWN && !TV.isBack(code);
            }
        });
    }
    function inView(t) {
        var top = t.offsetTop, h = t.offsetHeight, view = listEl.clientHeight, s = listEl.scrollTop, room = h * 0.6;
        if (top - room < s) listEl.scrollTop = Math.max(0, top - room);
        else if (top + h + room > s + view) listEl.scrollTop = top + h + room - view;
    }
    function nowLine(c) {
        var n = TV.epg && TV.epg.now ? TV.epg.now(c) : null, p = n && n.cur;
        if (!p) return "";
        return "<div class='stv__now'><b>" + esc(p[2]) + "</b><span>" + TV.hhmm(p[0]) + " - " + TV.hhmm(p[1]) + "</span></div>" +
               "<div class='stv__bar'><i style='width:" + Math.round(TV.epg.progress(p) * 100) + "%'></i></div>";
    }
    function draw(focusId) {
        if (!root) return;
        chans = channels();
        var at = nav.index, now = playingId(), tiles = [];
        if (focusId === undefined) focusId = chans[at] ? chans[at].id : now || TV.pref("lastChannel");
        listEl.innerHTML = "";
        chans.forEach(function (c, i) {
            var r = el("div", "stv__row" + (c.id === now ? " is-current" : ""));
            r.appendChild(el("div", "stv__num", String(i + 1)));
            var logo = el("div", "stv__logo");
            TV.logoBox(logo, c);
            r.appendChild(logo);
            r.appendChild(el("div", "stv__txt", "<div class='stv__name'>" + esc(c.name) + "</div>" + nowLine(c)));
            listEl.appendChild(r); tiles.push(r);
            if (c.id === focusId) at = i;
        });
        var sw = el("div", "stv__row stv__row--switch", "<div class='stv__num'>" + TV.icon("person", 44) + "</div><div class='stv__txt'><div class='stv__name'>" + esc(T("Switch Profile")) + "</div></div>");
        listEl.appendChild(sw); tiles.push(sw);
        emptyEl.style.display = chans.length ? "none" : "";
        nav.setTiles(tiles, Math.max(0, Math.min(at, tiles.length - 1)));
        if (TV.epg && TV.epg.ensure) TV.epg.ensure(chans);
        tick();
    }
    function tick() { if (clockEl) clockEl.textContent = TV.hhmm(new Date()); }
    // seen: the list over the video, or alone when nothing plays (css below: hidden under a full-screen video)
    function shown() { return !!root && (over || !document.body.classList.contains("is-fullscreen")); }

    function pick(i) {
        if (i >= chans.length) { switchProfile(); return; }
        var c = chans[i];
        if (!c) return;
        TV.setPref("lastChannel", c.id);
        if (TV.osd.isOpen() && TV.osd.zapTo) { close(); TV.osd.zapTo(c); return; }
        close();
        TV.live.play(c, chans);
    }
    function back() {
        if (over) { close(); return; }
        // nothing plays: as Back on Home, quit (a browser's tab stays)
        if (TV.WEB) return;
        TV.alert({ title: T("Quit APL TV?"), buttons: [{ label: T("Quit"), run: function () { TV.player.stop(); TV.exit(); } }, { label: T("Cancel") }], focus: 1 });
    }
    // Who's Watching: a grown-up's profile asks its code, or the Settings' code (js/ui.js)
    function switchProfile() { if (TV.askWho) TV.askWho(true, function () {}); }

    /* Over the video (OK or Back in the player): the list on top, Back closes it */
    function showList() {
        if (!root) build();
        over = true;
        root.classList.add("is-over");
        draw(playingId());
        TV.pushNav(nav);
    }
    function close() {
        if (!over) return;
        over = false;
        root.classList.remove("is-over");
        TV.popNav(nav);
        if (!TV.osd.isOpen()) draw();
    }

    /* Under everything while the profile is in use: the list's keys when nothing plays (the player's screen is above it
       otherwise). Its own object, so the list over the video can be the top screen too. */
    var base = {
        key: function (code, e) { nav.key(code, e); },
        ok: function () { nav.ok(); },
        focus: function (i) { nav.focus(i); }
    };
    Object.defineProperty(base, "tiles", { get: function () { return nav ? nav.tiles : []; } });
    Object.defineProperty(base, "index", { get: function () { return nav ? nav.index : -1; } });

    /* At the start (js/app.js startData): full screen on the last channel watched among them, else the first one */
    function start() {
        if (started) return;
        started = true;
        build();
        TV.pushNav(base);
        draw();
        var list = channels();
        if (!list.length) return;
        var last = TV.pref("lastChannel"), c = null;
        list.forEach(function (x) { if (x.id === last) c = x; });
        TV.live.play(c || list[0], list);
    }
    /* The player asks first (js/osd.js): true when the key was taken here. ▲▼ CH+ CH- stay the player's (from one chosen
       channel to the next); the keys that would open something else do nothing */
    function osdKey(code) {
        if (TV.isBack(code) || code === K.CH_LIST) { showList(); return true; }
        var d = TV.digit(code);
        if (d > 0) { var c = channels()[d - 1]; if (c && TV.osd.zapTo) TV.osd.zapTo(c); return true; }
        return !(code === K.UP || code === K.DOWN || code === K.CH_UP || code === K.CH_DOWN);
    }
    /* A request from outside (js/app.js readRequest): one of its channels, or APL Launcher's Home key. true: the list
       is at rest (nothing over it, nothing playing), so Home goes on to the launcher */
    function request(m, launched) {
        if (m.channel) { var c = D.channel(m.channel); if (c && idsOf(TV.profiles.current()).indexOf(c.id) >= 0) { if (TV.osd.isOpen() && TV.osd.zapTo) TV.osd.zapTo(c); else TV.live.play(c, channels()); } }
        if (m.tab === "homekey" && launched) {
            if (TV.osd.isOpen()) { TV.osd.close(); return false; }
            if (over) { close(); return false; }
            return TV.topNav() === base;
        }
        return false;
    }

    TV.epg.onUpdate(function () { if (shown() && nav) draw(); });
    setInterval(function () { if (on() && shown()) draw(); }, 60000);

    /* ---------- choosing the channels (Settings > Profiles, Manage Profiles) ----------
       Up to 30, in the order you put them. The first one makes the profile a Simple TV one (no longer a kids one), the
       last one taken away makes it an ordinary profile again. after: when the list closes. */
    function profileOf(pid) { return TV.profiles.list().filter(function (x) { return x.id === pid; })[0]; }
    function editMenu(pid, after) {
        var p = profileOf(pid);
        // never the first profile: it is the way out of Simple TV (Who's Watching)
        if (!p || pid === "main") { if (after) after(); return; }
        var ids = idsOf(p);
        function save() {
            TV.profiles.update(pid, ids.length ? { simple: ids.slice(), kid: null } : { simple: null });
            if (pid === TV.profiles.current().id) TV.toast(T("Starts again on this profile when you change profile."));
        }
        function done() { if (after) after(); }
        function list(focus) {
            var items = ids.map(function (id, i) {
                var c = D.channel(id);
                return { label: (i + 1) + "   " + (c ? c.name : "?"), focus: i === focus, run: function () { row(i); } };
            });
            if (ids.length < MAX) items.push({ label: T("Add a Channel"), icon: "plus", focus: focus === ids.length || (!ids.length && focus === undefined), run: add });
            items.push({ label: T("Done"), icon: "check", run: done });
            TV.menu(T("Simple TV") + "  ·  " + ids.length + " / " + MAX, items, { onCancel: done });
        }
        function row(i) {
            var c = D.channel(ids[i]);
            function named() { return (i + 1) + "   " + (c ? c.name : "?"); }
            // (2.4.9, #174) it stays open while the channel moves; its number says where it is
            var up = null;
            TV.menu(named(), function () {
                if (up) { var h = TV.$("menu").querySelector(".menu__title"); if (h) h.textContent = named(); }
                up = true;
                return TV.moveItems(i, ids.length, function (d) { ids.splice(i + d, 0, ids.splice(i, 1)[0]); i += d; save(); }).concat([
                    { label: T("Remove"), icon: "trash", danger: true, run: function () { ids.splice(i, 1); save(); list(Math.min(i, ids.length)); } }]);
            }, { onCancel: function () { list(i); } });
        }
        function add() {
            var cat = D.catalog(), adult = TV.pref("showAdult");
            var cats = (cat ? cat.live.cats : []).filter(function (c) { return (adult || !c.adult) && !c.off && c.count; });
            var top = D.favChannels().length ? [{ id: "fav", name: T("Favorites") }] : [];
            TV.menu(T("Add a Channel"), top.concat(cats).map(function (c) {
                return { label: (c.tag ? c.tag + " · " : "") + c.name + (c.count ? "  ·  " + c.count : ""), run: function () { pickIn(c); } };
            }), { onCancel: function () { list(ids.length); } });
        }
        function pickIn(c) {
            var all = D.channelsIn(c.id);
            TV.menu(c.name, all.map(function (ch) {
                var had = ids.indexOf(ch.id) >= 0;
                return { label: TV.chTitle(ch), check: had, run: function () {
                    if (!had && ids.length < MAX) { ids.push(ch.id); save(); }
                    list(had ? ids.indexOf(ch.id) : ids.length - 1);
                } };
            }), { onCancel: add });
        }
        list();
    }
    // A playlist's channels to choose from (Who's Watching at the very start has none yet: Settings has them)
    function canEdit() { var c = D.catalog(); return !!(c && c.live && c.live.chans.length); }

    var css = document.createElement("style");
    css.textContent =
        "html.is-simple .top, html.is-simple .views, html.is-simple .detail { visibility: hidden !important; }" +
        ".stv { position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 35; display: none; flex-direction: column; background: #000; color: #fff; }" +
        "html.is-simple .stv { display: flex; }" +
        "html.is-simple body.is-fullscreen .stv:not(.is-over) { display: none; }" +
        ".stv.is-over { background: rgba(0, 0, 0, 0.84); }" +
        ".stv__head { display: flex; align-items: center; justify-content: space-between; padding: 56px 96px 24px; flex: none; }" +
        ".stv__who { display: flex; align-items: center; gap: 24px; font-size: 44px; font-weight: 700; }" +
        ".stv__clock { font-size: 64px; font-weight: 700; font-variant-numeric: tabular-nums; }" +
        // the rows cut at the top and bottom of the list fade out (a scrolled list, not a broken one)
        ".stv__list { flex: 1; overflow-y: auto; padding: 24px 96px 64px; scrollbar-width: none; -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 4%, #000 92%, transparent 100%); }" +
        ".stv__list::-webkit-scrollbar { display: none; }" +
        ".stv__row { display: flex; align-items: center; gap: 32px; min-height: 132px; padding: 14px 32px; margin-bottom: 14px; border-radius: 28px; background: rgba(255, 255, 255, 0.08); border: 4px solid transparent; }" +
        ".stv__row.is-focused { background: #fff; color: #000; }" +
        ".stv__row.is-current { border-color: var(--live, #ff453a); }" +
        ".stv__num { width: 64px; flex: none; text-align: center; font-size: 44px; font-weight: 700; opacity: 0.75; display: flex; justify-content: center; }" +
        ".stv__logo { width: 170px; height: 100px; flex: none; border-radius: 16px; background: #fff center / contain no-repeat; background-origin: content-box; padding: 8px; color: #000; font-size: 22px; font-weight: 700; display: flex; align-items: center; justify-content: center; text-align: center; overflow: hidden; }" +
        ".stv__txt { flex: 1; min-width: 0; }" +
        ".stv__name { font-size: 54px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }" +
        ".stv__now { display: flex; gap: 24px; align-items: baseline; font-size: 36px; margin-top: 6px; white-space: nowrap; overflow: hidden; }" +
        ".stv__now b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }" +
        ".stv__now span { opacity: 0.7; flex: none; }" +
        ".stv__bar { height: 8px; border-radius: 4px; background: rgba(127, 127, 127, 0.35); margin-top: 12px; overflow: hidden; }" +
        ".stv__bar i { display: block; height: 100%; background: currentColor; }" +
        ".stv__empty { font-size: 44px; line-height: 1.4; padding: 0 96px 120px; opacity: 0.85; max-width: 1500px; }" +
        // a phone held upright: the same list, narrower
        ".is-portrait .stv__head { padding: calc(28px + var(--safe-top, 0px)) 30px 16px; }" +
        ".is-portrait .stv__who { font-size: 34px; } .is-portrait .stv__clock { font-size: 44px; }" +
        // a finger or a mouse: room for the Back button at the top left (js/touch.js .tback), which closes the list
        ".is-touch .stv__who { margin-left: 40px; } .is-portrait .stv__who { margin-left: 96px; }" +
        ".is-portrait .stv__list { padding: 4px 24px calc(40px + var(--safe-bottom, 0px)); }" +
        ".is-portrait .stv__row { gap: 18px; min-height: 112px; padding: 12px 18px; border-radius: 22px; }" +
        ".is-portrait .stv__num { width: 40px; font-size: 32px; } .is-portrait .stv__logo { width: 120px; height: 72px; }" +
        ".is-portrait .stv__name { font-size: 40px; } .is-portrait .stv__now { font-size: 28px; gap: 14px; }" +
        ".is-portrait .stv__empty { font-size: 34px; padding: 0 30px; }" +
        // (2.4) webOS 4 to 6 and Tizen 6 have no flex gap: margins instead (js/core.js no-gap; tv2.css only does its own rules)
        ".no-gap .stv__who > * + *, .no-gap .stv__now > * + * { margin-left: 24px; } .no-gap .stv__row > * + * { margin-left: 32px; }" +
        ".no-gap.is-portrait .stv__row > * + * { margin-left: 18px; } .no-gap.is-portrait .stv__now > * + * { margin-left: 14px; }";
    (document.head || document.documentElement).appendChild(css);

    TV.simple = { on: on, channels: channels, start: start, showList: showList, osdKey: osdKey, request: request, menu: editMenu, canEdit: canEdit, MAX: MAX };
})(window);
