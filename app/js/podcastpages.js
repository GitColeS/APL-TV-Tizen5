/* ============================================================
   podcastpages.js: (3.0) the pages of the podcasts (js/podcasts.js
   reads the feeds, keeps your place and plays the sound):
   - Podcasts, a tab: Continue, New Episodes, Your Shows, then shows to
     start with by theme; a search, and a show by its address;
   - a show's page: its art and what it is, its episodes;
   - the listening screen. Back leaves it and the sound goes on; a phone
     then has a small bar over its tabs.
   An episode with a picture plays in the app's own player (js/osd.js).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc, P = TV.podcasts, K = TV.KEY;

    /* ---------- the words ---------- */
    function two(n) { return (n < 10 ? "0" : "") + n; }
    function hms(s) { s = Math.max(0, Math.floor(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ":" + two(m) : m) + ":" + two(s % 60); }
    function times(v) { return String(v).replace(".", /^(fr|es|it|pl|de|pt)/.test(TV.locale || "") ? "," : ".") + "\u00d7"; }
    // small: on a card, the month in its short form
    function day(ms, small) {
        if (!ms) return "";
        var d = new Date(ms), n = new Date(), days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
        if (days === 0) return T("Today");
        if (days === 1) return T("Yesterday");
        try { return d.toLocaleDateString(TV.locale, d.getFullYear() === n.getFullYear() || days < 180 ? { day: "numeric", month: small ? "short" : "long" } : { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; }
    }
    function lasts(s) { return s ? TV.runtime(Math.max(1, Math.round(s / 60))) : ""; }
    /* Where an episode is, in a few words: { icon, text, part (0 to 1), done } */
    function stateOf(ep) {
        var now = P.now(), p = P.place(ep), len, left;
        if (now && now.ep.i === ep.i) return { icon: P.playing() ? "speaker" : "pause", text: P.playing() ? T("Playing") : T("Paused"), part: now.len ? Math.min(1, now.pos / now.len) : 0, on: true };
        if (p && p.x) return { icon: "check", text: T("Played"), part: 0, done: true };
        len = p && p.d || ep.l;
        if (p && p.t >= 15) { left = len ? Math.max(1, Math.round((len - p.t) / 60)) : 0; return { icon: "play", text: left ? T("{n} min left", { n: left }) : T("Resume"), part: len ? Math.min(1, p.t / len) : 0.05, begun: true }; }
        return { icon: "play", text: lasts(len) || T("Play"), part: 0 };
    }
    function tag(t) { return "<b class='podtag'>" + esc(t) + "</b>"; }
    function join(l) { return l.filter(Boolean).join("<span class='dot'></span>"); }
    function px(n) { return TV.PHONE ? Math.round(n * 1.3) : n; }

    /* ---------- the cards ---------- */
    // plain: in a row that says it already
    function plainCard(s) { return showCard(s, true); }
    function showCard(s, plain) {
        var c = el("div", "card card--pod"), art = el("div", "card__art", "<div class='card__fallback'>" + esc(s.n) + "</div>");
        if (plain !== true && s.th && s.th.indexOf("v") >= 0) art.appendChild(el("div", "card__tags", "<span class='card__tag'>" + esc(T("Video")) + "</span>"));
        c.appendChild(art);
        c.appendChild(el("div", "card__cap", esc(s.n)));
        c.appendChild(el("div", "card__sub", esc(s.by || "")));
        c._art = function () { P.art(art, s.im, px(300)); };
        return c;
    }
    // an episode: its art at the side, what is left of it; its bar follows while it plays (paintCard)
    function epCard(x) {
        var c = el("div", "card card--podep"), art = el("div", "card__art"), pic = el("div", "podep__pic", "<div class='card__fallback'>" + esc(x.show.n) + "</div>"), st = stateOf(x.ep);
        art.appendChild(pic);
        art.appendChild(el("div", "podep__x", "<div class='podep__s'>" + esc(x.show.n) + "</div><div class='podep__t'>" + esc(x.ep.t) + "</div><div class='podep__m'></div>"));
        art.appendChild(el("div", "podep__bar", "<i></i>"));
        c.appendChild(art);
        c._x = x;
        c._art = function () { P.art(pic, x.ep.im || x.show.im, px(220), function (ok) { if (!ok && x.ep.im && x.show.im) P.art(pic, x.show.im, px(220)); }); };
        paintCard(c, st);
        return c;
    }
    function paintCard(c, st) {
        var x = c._x, m = c.querySelector(".podep__m"), b = c.querySelector(".podep__bar");
        st = st || stateOf(x.ep);
        var h = st.on || st.begun || st.done ? TV.icon(st.icon, 20) + "<span>" + esc(st.text) + "</span>" : "<span>" + join([esc(day(x.ep.d, true)), esc(lasts(x.ep.l))]) + "</span>";
        if (x.ep.v && !st.on) h += tag(T("Video"));
        if (m._h !== h) { m._h = h; m.innerHTML = h; }
        b.style.display = st.part ? "" : "none";
        b.firstChild.style.width = Math.round(st.part * 1000) / 10 + "%";
    }

    /* ---------- an episode opened ---------- */
    function open(x, how) {
        var ep = x.ep, sh = x.show, now = P.now();
        if (how && ep.u && ep.v) P.setListens(sh, how === "a");
        if (!how && now && now.ep.i === ep.i) { listen(); return; }
        if (ep.v && (how === "v" || !ep.u || (!how && !P.listens(sh.id)))) { watch(x); return; }
        P.play(sh, ep);
        listen();
    }
    /* With its picture: the app's player, which keeps a movie's place by its title; here it is kept with the podcasts */
    function watch(x) {
        var ep = x.ep, sh = x.show, now = P.now(), p = P.place(ep), at = now && now.ep.i === ep.i ? now.pos : p && !p.x ? p.t : 0, len = p && p.d || ep.l || 0, saved = Date.now(), t = null;
        P.stop();
        leave();
        if (len && at > len - 20) at = 0;
        P.setPlace(sh, ep, at, len, false);
        function note() {
            var v = TV.osd.vodNow && TV.osd.vodNow();
            if (!v || v.item !== o.item) return;
            var s = TV.player.position() || 0, d = TV.player.duration() || 0;
            if (d > 0) len = d;
            if (s > 1) at = s;
            if (Date.now() - saved > 15000) { saved = Date.now(); P.setPlace(sh, ep, at, len, false); }
        }
        var o = { url: ep.v, title: ep.t, sub: sh.n, noResume: true, start: at, item: { id: "rec:pod:" + ep.i, kind: "podcast", name: ep.t, title: ep.t, poster: ep.im || sh.im || "" },
            onClose: function () {
                clearInterval(t);
                document.body.classList.remove("in-podvideo");
                P.setPlace(sh, ep, at, len, !!o.ended || (len > 60 && at > len - Math.max(20, len * 0.02)));
                if (show) { drawSide(); repaintShow(); }
                again("place"); P.homeLater();
            } };
        TV.osd.vod(o);
        document.body.classList.add("in-podvideo");              // the picture is behind the pages: this show's steps aside for it
        t = setInterval(note, 1000);
    }
    /* OK held on an episode. from: the row it is in (its show is one press away) */
    function epMenu(x, inShow) {
        var ep = x.ep, st = stateOf(ep), p = P.place(ep), l = [];
        if (ep.u && ep.v) { l.push({ label: T("Watch"), icon: "tv", run: function () { open(x, "v"); } }); l.push({ label: T("Listen"), icon: "headphones", run: function () { open(x, "a"); } }); }
        else l.push({ label: st.begun ? T("Resume") : T("Play"), icon: "play", run: function () { open(x); } });
        if (st.begun) l.push({ label: T("Start Over"), icon: "restart", run: function () { P.setPlace(x.show, ep, 0, ep.l, false); open(x); } });
        if (!inShow) l.push({ label: T("Go to Show"), icon: "podcast", run: function () { openShow(x.show); } });
        l.push(p && p.x ? { label: T("Mark as Unplayed"), icon: "eye", run: function () { P.mark(x.show, ep, false); } } : { label: T("Mark as Played"), icon: "check", run: function () { var n = P.now(); if (n && n.ep.i === ep.i) P.stop(); P.mark(x.show, ep, true); } });
        if (ep.ds) l.push({ label: T("About"), icon: "info", run: function () { TV.alert({ title: ep.t, message: ep.ds }); } });
        TV.menu(ep.t, l);
    }
    function showMenu(s) {
        var on = P.follows(s.id);
        TV.menu(s.n, [{ label: T("Open"), icon: "podcast", run: function () { openShow(s); } }, { label: on ? T("Unfollow") : T("Follow"), icon: on ? "close" : "plus", run: function () { follow(s); } }]);
    }
    function follow(s) { var on = !P.follows(s.id); P.follow(s, on); TV.toast(on ? T("Following {name}", { name: s.n }) : T("No longer following {name}", { name: s.n })); return on; }

    /* ---------- a search, an address ---------- */
    function search() {
        TV.prompt({ title: T("Search Podcasts"), value: "", placeholder: T("A show's name"), onDone: function (v) { v = String(v || "").trim(); if (v) find(v); } });
    }
    function find(q) {
        TV.toast(T("Searching…"));
        P.search(q).then(function (l) {
            if (!l.length) { TV.toast(T("No podcast with this name."), true); return; }
            // a page of them, read down as a grid
            var rows = [], n = TV.PORTRAIT ? 10 : 6;
            for (var i = 0; i < l.length && i < 36; i += n) rows.push({ title: "", items: l.slice(i, i + n), height: TV.PORTRAIT ? 312 : 370, make: showCard });
            TV.person.page({ key: "pod?" + q, title: "\u201c" + q + "\u201d", meta: T("Podcasts") + "  \u00b7  " + P.directory.name, noPic: true, buttons: [{ label: T("New Search"), icon: "search", run: search }],
                rows: rows, onButtons: false, onOk: function (s) { openShow(s); return true; } });
        }, function () { TV.toast(T("The podcast directory did not answer. Try again in a moment."), true); });
    }
    function address() {
        TV.prompt({ title: T("Add by Address"), message: T("A podcast's address (RSS), or a list of podcasts (OPML)."), value: "", placeholder: TV.REAL_TYPE ? "https://" : "https:// (RSS, OPML)", url: true, onDone: function (v) {
            v = String(v || "").trim();
            if (!v || /^https?:\/\/$/.test(v)) return;
            TV.toast(T("Loading…"));
            P.byAddress(v).then(function (r) {
                if (r.show) { openShow(r.show); return; }
                TV.alert({ title: T("{n} podcasts in this list", { n: r.list.length }), message: r.list.slice(0, 6).map(function (s) { return s.n; }).join(", ") + (r.list.length > 6 ? "\u2026" : ""),
                    buttons: [{ label: T("Follow All"), run: function () { P.followAll(r.list); P.refresh(3600000); } }, { label: T("Cancel") }] });
            }, function (e) { TV.log("podcast: address: " + (e && e.message)); TV.toast(T("No podcast found at this address."), true); });
        } });
    }

    /* ---------- the tab ---------- */
    var root, page, btnsEl, rowsEl, btns = [], strips = [], zone = 0, bi = 0, visible = false, dirty = true, sig = "";
    function build() {
        root = TV.$("v-podcasts");
        root.innerHTML = "";
        page = el("div", "podc" + (TV.NATIVE ? " nat-y nat-page" : ""));
        btnsEl = el("div", "podc__btns"); rowsEl = el("div", "rows");
        page.appendChild(btnsEl); page.appendChild(rowsEl);
        // (3.6) a wheel or a finger moves the page without the focus: the rows below have their pictures too
        ["wheel", "touchstart"].forEach(function (n) { page.addEventListener(n, function () { strips.forEach(function (s) { if (s.far) { s.far = false; s.lazy(); } }); }, { passive: true }); });
        root.appendChild(page);
    }
    function rowsNow() {
        var out = [], a = P.begun(), b = P.news(), c = P.mine();
        if (a.length) out.push({ id: "go", title: T("Continue"), items: a, ep: true });
        if (b.length) out.push({ id: "new", title: T("New Episodes"), items: b, ep: true });
        if (c.length) out.push({ id: "mine", title: T("Your Shows"), items: c });
        P.discover().forEach(function (r) { out.push({ id: r.title, title: r.title, items: r.items, video: r.video }); });
        return out;
    }
    function render() {
        if (!page) build();
        dirty = false;
        var rows = rowsNow(), now = rows.map(function (r) { return r.id + ":" + r.items.map(function (x) { return x.id; }).join(","); }).join("|") + "|" + TV.langKey + P.kid();
        if (now === sig && strips.length) { repaint(); return; }                    // the same rows: only where each episode is
        sig = now;
        // what had the focus keeps it, wherever its row is now
        var was = strips[zone], id = was && was.current() && was.current().id, y = TV.NATIVE ? page.scrollTop : 0, at = {};
        strips.forEach(function (s) { at[s.rid] = s.index; });
        btnsEl.innerHTML = ""; btns = [];
        if (!P.kid()) [["search", T("Search"), search], ["plus", T("Add by Address"), address]].forEach(function (b) {
            var e = el("div", "btn", TV.icon(b[0], 28) + "<span>" + esc(b[1]) + "</span>");
            btnsEl.appendChild(e); btns.push({ el: e, run: b[2] });
        });
        rowsEl.innerHTML = ""; strips = [];
        var tv = !TV.NATIVE && !TV.DESKTOP && !TV.WEB;
        rows.forEach(function (r) {
            var s = new TV.Strip({ title: r.title, items: r.items, far: tv, height: r.ep ? (TV.PORTRAIT ? 206 : 236) : (TV.PORTRAIT ? 312 : 370), make: r.ep ? epCard : r.video ? plainCard : showCard });
            s.rid = r.id; s.eps = !!r.ep;
            strips.push(s); rowsEl.appendChild(s.root);
        });
        if (was) {
            zone = Math.max(0, Math.min(zone, strips.length - 1));
            strips.forEach(function (s, i) { if (s.rid === was.rid) zone = i; });
            strips.forEach(function (s, i) {
                var k = at[s.rid] || 0;
                if (i === zone && id) s.items.forEach(function (x, j) { if (x.id === id) k = j; });
                if (k) s.focus(Math.min(k, s.items.length - 1), true);
            });
        } else zone = btns.length ? -1 : 0;
        if (zone < 0 && !btns.length) zone = 0;
        if (y) page.scrollTop = y;
    }
    // only: each second, the episode that plays
    function repaint(only) { var n = only && P.now(); strips.forEach(function (s) { if (s.eps) s.cards.forEach(function (c) { if (c._x && (!n || c._x.ep.i === n.ep.i)) paintCard(c); }); }); }
    function paint(active) {
        if (!page) return;
        if (active === undefined) active = visible && TV.shell.focusOn() === "view";
        btns.forEach(function (b, i) { var on = active && zone === -1 && i === bi; if (on) TV.grow(b.el); b.el.classList.toggle("is-focused", on); });
        // (3.6) on a TV, the pictures of the rows you see and of the next one: all of them at once was 460 MB of covers
        strips.forEach(function (s, i) { if (s.far && i <= Math.max(0, zone) + 2) { s.far = false; s.lazy(); } });
        strips.forEach(function (s, i) { s.setActive(active && i === zone); });
        var s = zone >= 0 && strips[zone], top = !s ? 0 : zone === 0 ? Math.max(0, s.root.offsetTop + s.root.offsetHeight - 1040) : Math.max(0, s.root.offsetTop - TV.rowTop());
        document.body.classList.toggle("in-rows", top > 0 && visible && TV.shell.focusOn() === "view");
        page.style.transform = "translateY(" + -top + "px)";
    }
    // something changed: drawn at once when this page is in front, else when it comes back
    function again(what) {
        if (!visible) { dirty = true; return; }
        if (what === "time" || what === "sound") { repaint(what === "time"); return; }
        if (TV.topNav() !== TV.shell.screen) { dirty = true; repaint(); return; }
        render(); paint();
    }
    var view = {
        show: function () {
            if (!page) build();
            visible = true;
            TV.bg("", "", true);
            P.ready().then(function () { if (visible) { render(); paint(); } P.refresh(3600000); });
            if (strips.length) { render(); paint(); }
        },
        hide: function () { visible = false; document.body.classList.remove("in-rows"); },
        enter: function () { if (!strips.length) render(); paint(true); },
        blur: function () { zone = btns.length ? -1 : 0; bi = 0; paint(false); },
        toTop: function () { zone = btns.length ? -1 : 0; if (page) page.scrollTop = 0; paint(); },
        relayout: function () { if (!page) return; sig = ""; render(); paint(); },
        pointAt: function (e) {
            for (var i = 0; i < btns.length; i++) if (btns[i].el.contains(e)) { zone = -1; bi = i; paint(true); return true; }
            return TV.pointStrips(strips, e, function (k) { if (zone !== k) { zone = k; paint(true); } });
        },
        key: function (code) {
            var s = strips[zone], d = code === K.LEFT ? -1 : 1, first = btns.length ? -1 : 0;
            if (code === K.UP) { if (zone <= first) return false; zone--; TV.sound.tick(); paint(true); return true; }
            if (code === K.DOWN) { if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(true); } else TV.sound.edge(); return true; }
            if (code !== K.LEFT && code !== K.RIGHT) return false;
            if (zone === -1) { if (bi + d < 0 || bi + d >= btns.length) TV.sound.edge(); else { bi += d; TV.sound.tick(); paint(true); } }
            else if (!s || !s.move(d)) TV.sound.edge();
            return true;
        },
        ok: function () {
            if (zone === -1) { if (btns[bi]) btns[bi].run(); return; }
            var s = strips[zone], x = s && s.current();
            if (x) { if (s.eps) open(x); else openShow(x); }
        },
        canHold: function () { return zone >= 0 && !!strips[zone] && !!strips[zone].current(); },
        longOk: function () { var s = strips[zone], x = s && s.current(); if (x) { if (s.eps) epMenu(x); else showMenu(x); } },
        backHandled: function () { return false; }
    };
    TV.views = TV.views || {};
    TV.views.podcasts = view;

    /* ---------- a show's page ---------- */
    var show = null;
    function layer(id, cls) {
        var r = document.getElementById(id);
        if (!r) { r = el("div", cls); r.id = id; document.body.appendChild(r); if (TV.motionWatch) TV.motionWatch(r); }
        r.innerHTML = "";
        return r;
    }
    function openShow(s) {
        if (show) closeShow(true);
        var r = layer("podshow", "pods"), me = show = { s: s, root: r, f: null, eps: [], btns: [], bi: 0, side: true, bad: false };
        var side = me.sideEl = el("div", "pods__side"), art = el("div", "pods__art", "<div class='card__fallback'>" + esc(s.n) + "</div>"), txt = el("div", "pods__txt");
        side.appendChild(art); side.appendChild(txt);
        var clip = me.clip = el("div", "pods__list");
        r.appendChild(side); r.appendChild(clip);
        me.list = new TV.VList({ clip: clip, rowH: TV.PORTRAIT ? (TV.WIDE ? 150 : 176) : 156, render: epRow, viewH: TV.PORTRAIT ? 900 : 1080, top: TV.PORTRAIT ? 0 : 96 });
        me.txt = txt;
        r.classList.toggle("is-tall", !!TV.PORTRAIT);
        r.classList.add("is-open");
        TV.pushNav(showScreen);
        P.art(art, s.im, px(480), function (ok) { if (!ok && me === show) art.classList.add("is-bare"); });
        drawSide();
        P.load(s, { cached: function (f) { got(me, f); } }).then(function (f) { got(me, f); }, function () { if (me === show && !me.f) { me.bad = true; drawSide(); drawList(); } });
        drawList();
    }
    function got(me, f) {
        if (me !== show) return;
        if (!me.s.im && f.im) { me.s.im = f.im; P.art(me.root.querySelector(".pods__art"), f.im, px(480)); }
        var at = me.list.current(), i = 0;
        me.f = f; me.bad = false;
        me.eps = f.eps.filter(function (e) { return !P.kid() || !e.x; });
        drawSide();
        if (at) me.eps.forEach(function (e, k) { if (e.i === at.i) i = k; });
        drawList(i);
    }
    // what its first button does: the episode begun last, else the newest one not played yet
    function next() {
        var best = null, at = 0, first = null;
        show.eps.forEach(function (e) { var p = P.place(e); if (p && !p.x && (p.t >= 15 || (P.now() && P.now().ep.i === e.i)) && p.at > at) { best = e; at = p.at; } if (!first && !(p && p.x)) first = e; });
        return best ? { ep: best, begun: true } : first || show.eps[0] ? { ep: first || show.eps[0] } : null;
    }
    function drawSide() {
        var me = show, s = me.s, f = me.f, n = me.eps.length ? next() : null, on = P.follows(s.id);
        me.txt.innerHTML = "<div class='pods__name'>" + esc(s.n || (f && f.n) || "") + "</div><div class='pods__by'>" + join([esc((f && f.by) || s.by || ""), f && f.x ? tag(T("Explicit")) : ""]) + "</div>";
        var bar = el("div", "pods__btns");
        me.btns = [];
        function add(icon, label, run, main) {
            var b = el("div", "btn" + (main ? " btn--primary" : ""), TV.icon(icon, 28) + "<span>" + esc(label) + "</span>");
            bar.appendChild(b); me.btns.push({ el: b, run: run });
        }
        if (n) add("play", n.begun ? T("Resume") : T("Latest Episode"), function () { var x = next(); if (x) open({ show: s, ep: x.ep }); }, true);
        if (me.bad) add("refresh", T("Try Again"), function () { openShow(s); }, true);
        if (!me.bad || on) add(on ? "check" : "plus", on ? T("Following") : T("Follow"), function () { follow(s); drawSide(); });
        me.txt.appendChild(bar);
        if (f && f.ds) { var d = el("div", "pods__ds", esc(f.ds)); me.txt.appendChild(d); }
        me.bi = Math.min(me.bi, me.btns.length - 1);
        focusSide();
    }
    function focusSide() { var me = show; me.btns.forEach(function (b, i) { var on = me.side && i === me.bi; if (on) TV.grow(b.el); b.el.classList.toggle("is-focused", on); }); }
    function drawList(i) {
        var me = show, l = me.list, y = TV.NATIVE ? me.clip.scrollTop : l.scroll;
        if (TV.PORTRAIT) { me.root.appendChild(me.sideEl); l.top = me.sideEl.offsetHeight + 6; }
        l.set(me.eps, i || 0);
        if (TV.PORTRAIT) { l.inner.appendChild(me.sideEl); l.inner.style.height = l.top + me.eps.length * l.rowH + TV.safe.bottom + (TV.podRoom || 0) + 40 + "px"; }
        if (!me.eps.length) {
            var w = el("div", "pods__wait", me.bad ? esc(T("This podcast did not answer. Try again in a moment.")) : me.f ? esc(T("No episodes to show.")) : "<div class='osd__spin'></div>");
            w.style.top = (TV.PORTRAIT ? l.top + 30 : 440) + "px";
            l.inner.appendChild(w);
        }
        // a phone: its art is the top of this list, seen first; drawn again, it stays where the finger left it
        if (TV.PORTRAIT) { l.scroll = y; if (TV.NATIVE) me.clip.scrollTop = y; l.free = true; l.draw(); l.free = false; }
        l.setActive(!me.side);
    }
    function epRow(ep) {
        var r = el("div", "pode"), st = stateOf(ep);
        r.innerHTML = "<div class='pode__x'><div class='pode__k'>" + join([esc(day(ep.d))]) + (ep.v ? tag(T("Video")) : "") + (ep.x ? tag(T("Explicit")) : "") + "</div><div class='pode__t'>" + esc(ep.t) + "</div><div class='pode__d'>" + esc(ep.ds || "") + "</div></div><div class='pode__go'></div>";
        r._ep = ep;
        paintRow(r, st);
        return r;
    }
    function paintRow(r, st) {
        st = st || stateOf(r._ep);
        var g = r.lastChild, h = TV.icon(st.icon, 22) + (st.part ? "<u><i style='width:" + Math.round(st.part * 100) + "%'></i></u>" : "") + "<span>" + esc(st.text) + "</span>";
        r.classList.toggle("is-done", !!st.done); r.classList.toggle("is-on", !!st.on);
        if (g._h !== h) { g._h = h; g.innerHTML = h; }
    }
    function repaintShow(only) { var n = only && P.now(); if (show) for (var k in show.list.rows) if (!n || show.list.rows[k]._ep.i === n.ep.i) paintRow(show.list.rows[k]); }
    function closeShow(quiet) {
        var me = show;
        if (!me) return;
        show = null;
        TV.popNav(showScreen);
        if (!quiet) { me.root.classList.remove("is-open"); if (visible && dirty && TV.topNav() === TV.shell.screen) { render(); paint(); } }
    }
    var showScreen = {
        pointAt: function (e) {
            var me = show, i;
            if (!me) return false;
            for (i = 0; i < me.btns.length; i++) if (me.btns[i].el.contains(e)) { me.side = true; me.bi = i; me.list.setActive(false); focusSide(); return true; }
            for (i in me.list.rows) if (me.list.rows[i].contains(e)) { me.side = false; focusSide(); me.list.active = true; if (+i !== me.list.index) me.list.focus(+i); else me.list.mark(); return true; }
            return false;
        },
        key: function (code) {
            var me = show, l = me.list;
            if (TV.isBack(code)) { TV.sound.back(); closeShow(); return; }
            if (me.side) {
                var d = code === K.UP || (TV.PORTRAIT && code === K.LEFT) ? -1 : code === K.DOWN || (TV.PORTRAIT && code === K.RIGHT) ? 1 : 0;
                if ((TV.PORTRAIT ? code === K.DOWN : code === K.RIGHT)) { if (me.eps.length) { me.side = false; focusSide(); l.setActive(true); TV.sound.tick(); } else TV.sound.edge(); return; }
                if (!d || me.bi + d < 0 || me.bi + d >= me.btns.length) { TV.sound.edge(); return; }
                me.bi += d; TV.sound.tick(); focusSide();
                return;
            }
            if ((!TV.PORTRAIT && code === K.LEFT) || (TV.PORTRAIT && code === K.UP && l.index === 0)) { me.side = true; l.setActive(false); focusSide(); TV.sound.tick(); return; }
            if (code === K.UP || code === K.DOWN) { if (!l.move(code === K.UP ? -1 : 1)) TV.sound.edge(); } else TV.sound.edge();
        },
        ok: function () { var me = show; if (me.side) { if (me.btns[me.bi]) me.btns[me.bi].run(); } else if (me.list.current()) open({ show: me.s, ep: me.list.current() }); },
        canHold: function () { return !!show && !show.side && !!show.list.current(); },
        longOk: function () { var e = show && !show.side && show.list.current(); if (e) epMenu({ show: show.s, ep: e }, true); }
    };

    /* ---------- the listening screen ---------- */
    var L = null, hinted = false;
    function listen() {
        var n = P.now();
        if (!n || L) return;
        var r = layer("podlisten", "podl"), x = L = { root: r, id: n.ep.i, z: 1, i: 1, btns: [] };
        r.innerHTML = "<div class='podl__bg'></div><div class='podl__in'><div class='podl__art'><div class='card__fallback'>" + esc(n.show.n) + "</div></div><div class='podl__x'>" +
            "<div class='podl__show'>" + esc(n.show.n) + "</div><div class='podl__t'>" + esc(n.ep.t) + "</div><div class='podl__c'></div>" +
            "<div class='podbar' dir='ltr' data-own-touch='1'><div class='podbar__t'><i></i></div><b class='podbar__k'></b><span class='podbar__a'></span><span class='podbar__b'></span></div>" +
            "<div class='podbar__row' dir='ltr'><div class='podbar__btns'></div><div class='podbar__more'></div></div></div></div>";
        x.bar = r.querySelector(".podbar"); x.fill = r.querySelector(".podbar__t i"); x.knob = r.querySelector(".podbar__k"); x.a = r.querySelector(".podbar__a"); x.b = r.querySelector(".podbar__b"); x.c = r.querySelector(".podl__c");
        var main = r.querySelector(".podbar__btns"), more = r.querySelector(".podbar__more");
        function add(box, cls, html, run) { var b = el("div", "btn " + cls, html); box.appendChild(b); x.btns.push({ el: b, run: run }); return b; }
        add(main, "btn--round podbar__skip", TV.icon("rotateBack", 46) + "<em>15</em>", function () { P.seek(-15); }).setAttribute("aria-label", T("Back {n} seconds", { n: 15 }));
        x.play = add(main, "btn--round podbar__play", TV.icon("pause", 44), function () { P.toggle(); });
        add(main, "btn--round podbar__skip", TV.icon("rotateFwd", 46) + "<em>30</em>", function () { P.seek(30); }).setAttribute("aria-label", T("Forward {n} seconds", { n: 30 }));
        x.speed = add(more, "podbar__speed", "", speeds);
        if (n.ep.v) add(more, "", TV.icon("tv", 28) + "<span>" + esc(T("Watch")) + "</span>", function () { open({ show: n.show, ep: n.ep }, "v"); });
        x.more = more; x.addMore = add;
        P.art(r.querySelector(".podl__art"), n.ep.im || n.show.im, px(620), function (ok) {
            if (x !== L) return;
            if (!ok && n.ep.im && n.show.im) { P.art(r.querySelector(".podl__art"), n.show.im, px(620), function (k) { if (k && x === L) light(r); }); return; }
            if (ok) light(r);
        });
        drag(x);
        r.classList.add("is-open");
        TV.pushNav(listenScreen);
        paintListen(true); focusListen();
    }
    /* The light of the page: the art again, 7 dots wide and made large (a blur costs a TV too much) */
    function light(r) {
        var pic = r.querySelector(".podl__art .pod__pic"), a = document.createElement("canvas"), b = document.createElement("canvas"), g;
        a.width = a.height = 7; b.width = 64; b.height = 36;
        try {
            a.getContext("2d").drawImage(pic, 0, 0, 7, 7);
            g = b.getContext("2d"); g.imageSmoothingEnabled = true; if ("imageSmoothingQuality" in g) g.imageSmoothingQuality = "high";
            g.drawImage(a, 0.5, 0.5, 6, 6, 0, 0, 64, 36);
        } catch (e) { return; }
        var box = r.querySelector(".podl__bg");
        box.innerHTML = ""; box.appendChild(b); box.classList.add("is-on");
    }
    function paintListen(all) {
        var x = L, n = P.now();
        if (!x || !n) return;
        if (n.ep.i !== x.id) { leave(); listen(); return; }
        var pos = x.to !== undefined ? x.to : n.pos, part = n.len ? Math.min(1, pos / n.len) : 0, ch = n.ch, k = P.chapterAt(ch, pos), icon = P.playing() || (n.wait && !n.bad && !n.waits) ? "pause" : "play";
        x.fill.style.transform = "translateX(" + (part * 100 - 100).toFixed(2) + "%)";
        x.knob.style.left = (part * 100).toFixed(2) + "%";
        x.a.textContent = hms(pos); x.b.textContent = n.len ? "-" + hms(n.len - pos) : "";
        if (x.icon !== icon) { x.icon = icon; x.play.innerHTML = TV.icon(icon, 44); x.play.setAttribute("aria-label", icon === "play" ? T("Play") : T("Pause")); }
        x.root.classList.toggle("is-wait", !!n.wait && !n.bad);
        var sp = times(P.speed());
        if (x.sp !== sp) { x.sp = sp; x.speed.textContent = sp; x.speed.setAttribute("aria-label", T("Speed")); }
        if (ch && !x.ch) {
            x.ch = x.addMore(x.more, "", TV.icon("list", 28) + "<span>" + esc(T("Chapters")) + "</span>", chapters);
            all = true;
        }
        // where each chapter starts, along the bar
        if (all && ch && n.len) {
            var t = x.bar.firstChild;
            [].slice.call(t.querySelectorAll("s")).forEach(function (s) { t.removeChild(s); });
            ch.forEach(function (c) { if (c[0] > 5 && c[0] < n.len - 5) { var s = el("s"); s.style.left = (c[0] / n.len * 100).toFixed(2) + "%"; t.appendChild(s); } });
        }
        var say = n.bad ? T("This episode can't be played right now.") : ch && k >= 0 ? ch[k][1] : "";
        if (x.say !== say) { x.say = say; x.c.textContent = say; }
    }
    function focusListen() { var x = L; if (!x) return; x.bar.classList.toggle("is-focused", x.z === 0); x.btns.forEach(function (b, i) { var on = x.z === 1 && i === x.i; if (on) TV.grow(b.el); b.el.classList.toggle("is-focused", on); }); }
    function speeds() { var v = P.speed(); TV.menu(T("Speed"), P.SPEEDS.map(function (s) { return { label: times(s), check: s === v, focus: s === v, run: function () { P.setSpeed(s); paintListen(); } }; })); }
    function chapters() {
        var n = P.now(), l = n && n.ch, k = n ? P.chapterAt(l, n.pos) : -1;
        if (l) TV.menu(T("Chapters"), l.map(function (c, i) { return { label: hms(c[0]) + "   " + c[1], check: i === k, focus: i === k, run: function () { P.seek(c[0], true); P.toggle(true); } }; }));
    }
    /* The finger or the mouse on the bar: it follows, and the sound goes there once let go */
    function drag(x) {
        var b = x.bar, on = false;
        function at(e) { var r = b.firstChild.getBoundingClientRect(), n = P.now(); return n && n.len && r.width ? TV.clamp((e.clientX - r.left) / r.width, 0, 1) * n.len : undefined; }
        b.addEventListener("pointerdown", function (e) { on = true; x.to = at(e); try { b.setPointerCapture(e.pointerId); } catch (z) {} b.classList.add("is-held"); paintListen(); });
        b.addEventListener("pointermove", function (e) { if (on) { x.to = at(e); paintListen(); } });
        function up(e, no) { if (!on) return; on = false; var t = x.to; x.to = undefined; b.classList.remove("is-held"); if (!no && t !== undefined) P.seek(t, true); paintListen(); }
        b.addEventListener("pointerup", function (e) { up(e); });
        b.addEventListener("pointercancel", function (e) { up(e, true); });
    }
    function leave() {
        var x = L;
        if (!x) return;
        L = null;
        TV.popNav(listenScreen);
        x.root.classList.remove("is-open");
        if (visible && dirty && TV.topNav() === TV.shell.screen) { render(); paint(); }
        // said once: Back did not stop it
        if (!hinted && !TV.PORTRAIT && P.playing() && !TV.pref("podHint")) { hinted = true; TV.setPref("podHint", 1); TV.toast(T("It keeps playing while you browse.")); }
        mini();
    }
    var listenScreen = {
        pointAt: function (e) { for (var i = 0; L && i < L.btns.length; i++) if (L.btns[i].el.contains(e)) { L.z = 1; L.i = i; focusListen(); return true; } return false; },
        key: function (code) {
            var x = L, n = P.now();
            if (TV.isBack(code)) { TV.sound.back(); leave(); return; }
            // the bar and its buttons go from left to right in Arabic too, as in the player
            if (TV.mirrored() && (code === K.LEFT || code === K.RIGHT)) code = code === K.LEFT ? K.RIGHT : K.LEFT;
            if (code === K.UP) { if (x.z === 1) { x.z = 0; TV.sound.tick(); focusListen(); } else TV.sound.edge(); return; }
            if (code === K.DOWN) { if (x.z === 0) { x.z = 1; TV.sound.tick(); focusListen(); } else TV.sound.edge(); return; }
            if (code !== K.LEFT && code !== K.RIGHT) return;
            var d = code === K.LEFT ? -1 : 1;
            if (x.z === 0) { if (n) P.seek(d < 0 ? -15 : 30); return; }
            if (x.i + d < 0 || x.i + d >= x.btns.length) { TV.sound.edge(); return; }
            x.i += d; TV.sound.tick(); focusListen();
        },
        ok: function () { var x = L; if (x.z === 0) P.toggle(); else x.btns[x.i].run(); }
    };

    /* ---------- while you browse ----------
       A phone: a small bar over the tabs. A TV: a small sign beside the clock (its episode is first in Continue) */
    var bar = null, sign = null;
    function mini() {
        var n = P.now(), on = !!n && TV.PORTRAIT && !L, H = document.documentElement;
        if (!TV.PORTRAIT) {
            var st = TV.$("status");
            if (!sign && st) { sign = el("span", "podsign", TV.icon("podcast", 28)); st.insertBefore(sign, st.firstChild); }
            if (sign) sign.classList.toggle("is-on", !!n && P.playing());
        }
        if (on && !bar) {
            bar = el("div", "podm", "<div class='podm__p'></div><div class='podm__x'><b></b><span></span></div><div class='podm__b'></div><div class='podm__b'>" + TV.icon("close", 30) + "</div>");
            bar.setAttribute("data-own-touch", "1");
            var b = bar.querySelectorAll(".podm__b");
            b[0].addEventListener("click", function (e) { e.stopPropagation(); TV.haptic && TV.haptic(); P.toggle(); });
            b[1].addEventListener("click", function (e) { e.stopPropagation(); P.stop(); });
            bar.addEventListener("click", function () { listen(); });
            document.body.appendChild(bar);
        }
        TV.podRoom = on ? 104 : 0;
        H.classList.toggle("has-podm", on);
        if (!bar) return;
        bar.classList.toggle("is-on", on);
        if (!n) { bar._id = ""; return; }
        if (bar._id !== n.id) { bar._id = n.id; bar.querySelector(".podm__p").innerHTML = ""; P.art(bar.querySelector(".podm__p"), n.ep.im || n.show.im, 120); bar.querySelector("b").textContent = n.ep.t; bar.querySelector("span").textContent = n.show.n; }
        var ic = P.playing() || (n.wait && !n.waits && !n.bad) ? "pause" : "play", pb = bar.querySelector(".podm__b");
        if (pb._i !== ic) { pb._i = ic; pb.innerHTML = TV.icon(ic, 34); }
    }
    TV.turned(function () {
        var s = show && show.s, l = !!L;
        if (l) { L.root.classList.remove("is-open"); TV.popNav(listenScreen); L = null; }
        if (s) { closeShow(true); openShow(s); }
        if (l) listen();
        if (page) { sig = ""; dirty = true; if (visible) { render(); paint(); } }
        mini();
    });

    P.onChange(function (what) {
        if (what === "ended" && L) leave();
        paintListen();
        repaintShow(what === "time");
        if (what !== "time") mini();
        if (show && (what === "place" || what === "follow" || what === "start" || what === "ended" || what === "stop")) drawSide();
        again(what);
    });

    /* Home's row (js/home.js) and the app's search (js/search.js): only what is known here already, nothing asked */
    function home() { return P.on() ? P.begun().slice(0, 8).concat(P.news()).slice(0, 20) : []; }
    P.ready().then(function () { if (home().length) P.homeLater(); });

    TV.podcastPages = { open: open, openShow: openShow, epCard: epCard, showCard: showCard, epMenu: epMenu, showMenu: showMenu, home: home, listen: listen, listening: function () { return !!L; }, find: find, address: address };
})(window);
