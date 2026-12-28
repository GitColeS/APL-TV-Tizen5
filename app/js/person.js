/* ============================================================
   person.js: an actor's (or director's) page, Apple TV / Prime Video
   style. Photo, name, what they are known for, biography (TMDB, in your
   language), then the movies and the series of YOUR catalog they played
   in or directed, most popular first. OK on a title opens its page;
   Back comes back to the title you came from.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var root, inner, strips = [], zone = 0, isOpen = false, token = 0, cur = null, from = null, again = null;
    // (2.4) the buttons under the name (a service's Open the App, a universe's Watch in Order): zone -1
    var btns = [], btnIndex = 0;

    function initials(name) { return String(name || "").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase(); }
    function photoInto(node, url, name) {
        node.textContent = initials(name);
        if (!url) return;
        var im = new Image();
        im.onload = function () { node.textContent = ""; node.style.backgroundImage = TV.cssUrl(url); };
        im.src = url;
    }

    function open(p, fromItem) {
        root = root || TV.$("person");
        cur = p; from = fromItem || null; strips = []; zone = 0; btns = []; again = null;
        var my = ++token;
        isOpen = true;
        root.innerHTML = "";
        inner = el("div", "person__in" + (TV.NATIVE ? " nat-y nat-page" : ""));
        var head = el("div", "person__head"), photo = el("div", "person__photo"), txt = el("div", "person__txt");
        photoInto(photo, p.photo, p.name);
        txt.innerHTML = "<div class='person__name'>" + esc(p.name) + "</div><div class='person__meta'>" + esc(p.role ? T("“{role}” in {title}", { role: p.role, title: (fromItem && (fromItem.title || fromItem.name)) || "" }) : "") +
            "</div><div class='person__bio'></div>";
        head.appendChild(photo); head.appendChild(txt);
        inner.appendChild(head);
        var rows = el("div", "person__rows");
        rows.appendChild(el("div", "person__empty", "<div class='osd__spin' style='width:44px;height:44px;border-width:5px'></div>"));
        inner.appendChild(rows);
        root.appendChild(inner);
        root.classList.add("is-open");
        TV.pushNav(screen);
        TV.meta.person(p.id).then(function (info) {
            if (my !== token) return null;
            if (!info) { rows.innerHTML = "<div class='person__empty'>" + esc(T("No information on this person.")) + "</div>"; return null; }
            if (info.photo) photoInto(photo, info.photo, info.name);
            var meta = [];
            var f = info.gender === 1, m = info.gender === 2;
            if (info.dept) meta.push({ Acting: f ? T("Actress") : m ? T("Actor") : T("Actor, actress"), Directing: T("Director"), Writing: T("Writer"), Production: T("Producer") }[info.dept] || info.dept);
            if (info.birthday) {
                var age = Math.floor(((info.deathday ? new Date(info.deathday) : new Date()) - new Date(info.birthday)) / (365.25 * 86400000));
                meta.push(T(f ? "f|Born on {date}" : m ? "m|Born on {date}" : "Born on {date}", { date: new Date(info.birthday).toLocaleDateString(TV.locale, { day: "numeric", month: "long", year: "numeric" }) }) + (info.deathday ? "" : " (" + T("{n} years old", { n: age }) + ")"));
            }
            if (info.place) meta.push(info.place);
            txt.querySelector(".person__meta").textContent = meta.join("  ·  ");
            txt.querySelector(".person__bio").textContent = info.bio || "";
            var movies = info.credits.filter(function (c) { return c.kind === "movie"; }).sort(function (a, b) { return b.pop - a.pop; });
            var shows = info.credits.filter(function (c) { return c.kind === "tv"; }).sort(function (a, b) { return b.pop - a.pop; });
            return Promise.all([D.findTitles("movies", movies), D.findTitles("series", shows)]).then(function (r) {
                if (my !== token) return;
                r = r.map(function (l) { return l.filter(function (x) { return !D.isHidden(x); }); });
                rows.innerHTML = "";
                strips = [];
                function add(title, items) {
                    var grouped = groupSame(items);
                    if (!grouped.length) return;
                    var s = new TV.Strip({ title: title, sub: String(grouped.length), items: grouped, height: 440, make: function (it) {
                        var c = TV.card.poster(it);
                        var role = it._ref && it._ref.role;
                        if (role) { var sub = c.querySelector(".card__sub"); if (sub) sub.textContent = role; }
                        return c;
                    } });
                    strips.push(s); rows.appendChild(s.root);
                }
                add(T("Movies in your catalog"), r[0]);
                add(T("Series in your catalog"), r[1]);
                if (!strips.length) rows.appendChild(el("div", "person__empty", esc(T("None of {name}'s movies or series are in your catalog.", { name: info.name }))));
                // (3.1, #200) a channel of them (js/ownedit.js), at the top right: Up reaches it; Back from it comes back here
                else if (TV.own && TV.own.fromPerson && !(TV.profiles && TV.profiles.isKid())) {
                    var bar = el("div", "person__btns person__btns--corner");
                    head.appendChild(bar);
                    addBtn(bar, T("Make a Channel"), TV.supporter() ? "tv" : "lock", function () { close(); TV.own.fromPerson({ id: p.id, name: info.name || p.name }, function () { open(p, fromItem); }); });
                }
                zone = 0;
                paint();
            });
        });
    }
    /* (2.0, #76) A streaming service's page: its series and movies that your catalog has (home.js), the most popular
       first, then the newest of both.
       (2.4, #137) Its own logo, Open the App where this screen can open it, and all of it: what TMDB says it offers in
       your country (not only Home's row, js/meta.js platformAll), then your playlists' own categories named after it
       (2.5, #147) toCatalog: back from its catalog (js/catalog.js), the focus on View Catalog */
    function openPlatform(p, toCatalog) {
        root = root || TV.$("person");
        cur = p; from = null; strips = []; zone = 0; btns = []; btnIndex = 0; again = function () { openPlatform(p); };
        var my = ++token;
        isOpen = true;
        root.innerHTML = "";
        inner = el("div", "person__in" + (TV.NATIVE ? " nat-y nat-page" : ""));
        var head = el("div", "person__head"), logo = el("div", "person__photo person__photo--platform"), txt = el("div", "person__txt");
        logo.style.background = p.bg;
        var art = TV.PLATFORM_ART && TV.PLATFORM_ART[p.id];
        if (art) { logo.style.backgroundImage = "url(" + art + ")"; logo.className += " person__photo--logo"; logo.setAttribute("aria-label", p.name); }
        else logo.innerHTML = "<span style='color:" + p.fg + "'>" + esc(p.name) + "</span>";
        txt.innerHTML = "<div class='person__name'>" + esc(p.name) + "</div><div class='person__meta'>" + esc(T("Its series and movies that your playlists have")) + "</div>";
        var bar = el("div", "person__btns person__btns--corner");          // (2.4, #137) at the top right
        head.appendChild(logo); head.appendChild(txt); head.appendChild(bar);
        inner.appendChild(head);
        var rows = el("div", "person__rows");
        rows.appendChild(el("div", "person__empty", "<div class='osd__spin' style='width:44px;height:44px;border-width:5px'></div>"));
        inner.appendChild(rows);
        root.appendChild(inner);
        root.classList.add("is-open");
        TV.pushNav(screen);
        appFor(p, function (go) {
            if (my !== token || !go) return;
            addBtn(bar, T("Open the App"), "play", go);
            if (!strips.length) zone = -1;
            paint();
        });
        // the whole list, else Home's (an older server, a list TMDB can't give)
        function both(kind) {
            if (p.mine) return Promise.resolve([]);                  // (#159) a service of your playlists: their categories, below
            return D.genreItems(kind, "x:" + p.id + ":all", true).then(function (l) { return l && l.length ? l : D.genreItems(kind, "x:" + p.id, true); });
        }
        Promise.all([both("series"), both("movies")]).then(function (r) {
            if (my !== token) return;
            r = r.map(function (l) { return (l || []).filter(function (x) { return !D.isHidden(x); }); });
            rows.innerHTML = "";
            strips = [];
            function add(title, items) {
                if (!items.length) return;
                var s = new TV.Strip({ title: title, sub: String(items.length), items: items, height: 440, make: function (it) { return TV.card.poster(it); } });
                strips.push(s); rows.appendChild(s.root);
            }
            add(T("Popular Series"), r[0]);
            add(T("Popular Movies"), r[1]);
            var newest = r[0].concat(r[1]).filter(function (x) { return +x.year; }).sort(function (a, b) { return (+b.year || 0) - (+a.year || 0); }).slice(0, 30);
            add(T("Newest"), newest);
            playlistCats(p).forEach(function (c) { add(c.cat.name, D.itemsIn(c.kind, c.cat.id).filter(function (x) { return !D.isHidden(x); })); });
            if (!strips.length) rows.appendChild(el("div", "person__empty", esc(T("None of {name}'s movies or series are in your catalog.", { name: p.name }))));
            // (2.5, #147) all of it in a grid, as Movies shows it: first of the buttons at the top right
            var cb = strips.length && TV.catalog ? catalogBtn(bar, p) : null;
            zone = strips.length ? 0 : btns.length ? -1 : 0;
            if (toCatalog && cb) { zone = -1; btnIndex = 0; }
            paint();
        });
    }
    function catalogBtn(bar, p) {
        var o = addBtn(bar, T("View Catalog"), "grid", function () {
            close();
            TV.catalog.open(p, { onBack: function () { openPlatform(p, true); } });
        });
        bar.insertBefore(o.el, bar.firstChild);
        btns.splice(btns.indexOf(o), 1);
        btns.unshift(o);
        if (zone === -1 && btns.length > 1) btnIndex++;            // Open the App keeps the focus if it had it
        return o;
    }
    /* (2.4, #137) your playlists' categories named after the service ("|FR| NETFLIX", "DISNEY+ SERIES"): yours first (your
       language, then the ones in several), the biggest next; 8 at most */
    var CAT_RE = { netflix: /netflix/i, prime: /\bprime\b|amazon/i, disneyplus: /disney/i, hbo: /\bhbo\b|(^|[^a-z])max([^a-z]|$)/i, appletv: /\bapple\b/i,
                   paramount: /paramount/i, canal: /canal/i };
    function playlistCats(p) {
        var re = CAT_RE[p.id] || p.re, cat = D.catalog(), adult = TV.pref("showAdult"), out = [];
        if (!re || !cat) return out;
        ["series", "movies"].forEach(function (kind) {
            (cat[kind] && cat[kind].cats || []).forEach(function (c) {
                if (!c.name || !re.test(c.name) || c.off || (c.adult && !adult) || !c.count || (D.catNameHidden && D.catNameHidden(c.name))) return;
                out.push({ kind: kind, cat: c });
            });
        });
        function rank(c) { return c.cat.lang === TV.lang ? 0 : c.cat.lang === "multi" ? 1 : 2; }
        return out.sort(function (a, b) { return rank(a) - rank(b) || (b.cat.count || 0) - (a.cat.count || 0); }).slice(0, 8);
    }
    /* (2.4, #137) the service's own app, where this screen can open it: an Android TV or phone (a new package, js asks
       APLAndroid.hasApp), a Samsung TV (the app installed, found by its name), an LG TV (its id). Elsewhere: no button.
       (2.4.2) LG: HBO Max (its app of now and the one before), Paramount+ (international, then the United States' ones); a
       list of ids, the one installed opened. Canal+'s LG id is not known: found by its name on a TV that lists its apps.
       Android: Paramount+ outside the United States (com.cbs.ca), the new Canal+ app (com.canalplus.canalplus). */
    var APPS = {
        netflix: { re: /^netflix/i, lg: "netflix", android: "com.netflix.ninja,com.netflix.mediaclient" },
        prime: { re: /prime video|amazon prime/i, lg: "amazon", android: "com.amazon.amazonvideo.livingroom,com.amazon.avod.thirdpartyclient" },
        disneyplus: { re: /^disney\+?(?!.*hotstar)/i, lg: "com.disney.disneyplus-prod", android: "com.disney.disneyplus" },
        hbo: { re: /^(hbo ?)?max\b|^hbo/i, lg: "com.wbd.stream,com.hbo.hbomax", android: "com.wbd.stream,com.hbo.hbonow" },
        appletv: { re: /^apple tv/i, lg: "com.apple.appletv", android: "com.apple.atve.androidtv.appletv,com.apple.atve.amazon.appletv,com.apple.atve.sony.appletv" },
        paramount: { re: /^paramount/i, lg: "com.pplus.webapp.prod-intl,com.cbs-ott.2,cbs", android: "com.cbs.ott,com.cbs.app,com.cbs.ca" },
        canal: { re: /canal/i, android: "com.canal.android.canal,com.canalplus.canalplus" }
    };
    function appFor(p, done) {
        var a = APPS[p.id], A = global.APLAndroid, Z = global.tizen;
        function cant() { TV.toast(T("{name} can't be opened on this screen.", { name: p.name })); }
        if (!a) { done(null); return; }
        if (TV.ANDROID) {
            var has = false;
            try { has = !!(A && A.hasApp && A.openApp && A.hasApp(a.android)); } catch (e) {}
            done(has ? function () { var ok = false; try { ok = A.openApp(a.android); } catch (e) {} if (!ok) cant(); } : null);
            return;
        }
        if (TV.WEBOS && TV.luna) {
            lgFind(a, function (ids) {
                // each id in turn until one opens (the TV could not say which is installed)
                done(ids.length ? function () {
                    (function launch(i) {
                        if (i >= ids.length) { cant(); return; }
                        TV.luna("luna://com.webos.applicationManager/launch", { id: ids[i] }, function (m) { if (m && m.returnValue === false) launch(i + 1); });
                    })(0);
                } : null);
            });
            return;
        }
        if (TV.TIZEN && Z && Z.application) {
            try {
                Z.application.getAppsInfo(function (apps) {
                    // Samsung's own Home lists "-dummy" stand-ins for some: the real app only
                    var hit = apps.filter(function (x) { return a.re.test(String(x.name || "")) && !/dummy/i.test(String(x.id)); })[0];
                    done(hit ? function () { try { Z.application.launch(hit.id, null, cant); } catch (e) { cant(); } } : null);
                }, function () { done(null); });
            } catch (e) { done(null); }
            return;
        }
        done(null);
    }
    /* (2.4.2) LG: which of the service's ids is installed. A TV that lists its apps (a rooted one) says it, by the id or by
       the name; others are asked id by id (applicationManager getAppLoadStatus, webOS 4.0 and newer: the button only when
       the app is there). A TV that answers neither: all the ids, tried in turn (as before 2.5). */
    var lgHeld = [];             // the calls waiting for their answer (a bridge no longer held may never answer)
    function lgFind(a, cb) {
        var ids = String(a.lg || "").split(",").filter(Boolean), told = false;
        function end(l) { if (!told) { told = true; lgHeld = []; cb(l); } }
        setTimeout(function () { end(ids); }, 4000);
        lgHeld.push(TV.luna("luna://com.webos.applicationManager/listApps", {}, function (m) {
            if (told) return;
            if (m && m.returnValue !== false && Array.isArray(m.apps)) {
                var have = {}, byName = null;
                m.apps.forEach(function (x) { have[x.id] = 1; if (!byName && a.re.test(String(x.title || "")) && !/dummy/i.test(String(x.id))) byName = x.id; });
                var hit = ids.filter(function (id) { return have[id]; })[0] || byName;
                end(hit ? [hit] : []);
                return;
            }
            if (!ids.length) { end([]); return; }
            var got = [], left = ids.length, unsure = false;
            ids.forEach(function (id, i) {
                lgHeld.push(TV.luna("luna://com.webos.applicationManager/getAppLoadStatus", { appId: id }, function (r) {
                    if (r && r.returnValue !== false && typeof r.exist === "boolean") got[i] = r.exist; else unsure = true;
                    if (--left) return;
                    var first = ids.filter(function (x, j) { return got[j]; })[0];
                    end(first ? [first] : unsure ? ids : []);
                }));
            });
        }));
    }
    function addBtn(box, label, icon, run) {
        var b = el("div", "btn btn--primary person__btn", (icon ? TV.icon(icon, 30) : "") + "<span>" + esc(label) + "</span>");
        // (3.1) not where js/touch.js answers the finger (js/nav.js says why): the button ran twice, and the click that
        // follows a menu line touched the button that came under the finger
        b.addEventListener("click", function (e) { e.stopPropagation(); if (!TV.TOUCH) run(); });
        box.appendChild(b);
        var o = { el: b, run: run, label: label };
        btns.push(o);
        return o;
    }
    /* (2.4) A page of titles in the same frame (js/universes.js: a universe in story order): o = { title, meta, pic, wide,
       buttons: [{ label, icon, run }], rows: [{ title, sub, items, make }], onBtn, keep }. keep: the same page drawn
       again (another order): the focus stays where it was */
    function openPage(o) {
        root = root || TV.$("person");
        var keep = o.keep && isOpen && cur === o.key, was = { zone: zone, btn: btnIndex, idx: strips[zone] ? strips[zone].index : 0 };
        if (!keep) { if (isOpen) { token++; } }
        cur = o.key || o; from = null; strips = []; btns = []; again = null;
        ++token;
        root.innerHTML = "";
        inner = el("div", "person__in" + (TV.NATIVE ? " nat-y nat-page" : ""));
        // (2.4.3) round: a YouTube channel's picture (js/ytchannels.js); noPic: a page without one
        var head = el("div", "person__head" + (o.noPic ? " person__head--plain" : "")), pic = el("div", "person__photo" + (o.round ? "" : " person__photo--coll") + (o.logo ? " person__photo--logo" : "")), txt = el("div", "person__txt");      // (3.1) logo: whole on a phone too
        pageBack = o.onBack || null;
        if (o.pic) pic.style.backgroundImage = "url('" + o.pic + "')";
        else pic.innerHTML = "<span class='person__picname'>" + esc(o.title) + "</span>";
        txt.innerHTML = "<div class='person__name'>" + esc(o.title) + "</div><div class='person__meta'>" + esc(o.meta || "") + "</div>" + (o.desc ? "<div class='person__bio'>" + esc(o.desc) + "</div>" : "");
        var bar = el("div", "person__btns");
        txt.appendChild(bar);
        if (!o.noPic) head.appendChild(pic);
        head.appendChild(txt);
        inner.appendChild(head);
        var rows = el("div", "person__rows");
        inner.appendChild(rows);
        root.appendChild(inner);
        root.classList.add("is-open");
        if (!isOpen) TV.pushNav(screen);
        isOpen = true;
        (o.buttons || []).forEach(function (b) { addBtn(bar, b.label, b.icon, b.run); });
        (o.rows || []).forEach(function (r) {
            if (!r.items.length) return;
            var s = new TV.Strip({ title: r.title, sub: r.sub, items: r.items, height: r.height || 440, onEnd: r.onEnd, make: r.make || function (it) { return TV.card.poster(it); } });
            strips.push(s); rows.appendChild(s.root);
        });
        if (!strips.length && o.empty) rows.appendChild(el("div", "person__empty", esc(o.empty)));
        if (keep) {
            zone = Math.min(was.zone, strips.length - 1); btnIndex = Math.min(was.btn, btns.length - 1);
            if (zone < 0 && !btns.length) zone = 0;
            if (zone >= 0 && strips[zone]) strips[zone].focus(Math.min(was.idx, strips[zone].items.length - 1), true);
        } else { btnIndex = 0; zone = btns.length && o.onButtons !== false ? -1 : 0; }
        paint();
    }
    /* (2.0, n°5) A collection's page: its cover and name, then its titles (movies and series apart when it has both) */
    function openCollection(c) {
        root = root || TV.$("person");
        cur = c; from = null; strips = []; zone = 0; btns = []; again = function () { openCollection(c); };
        ++token;
        isOpen = true;
        root.innerHTML = "";
        inner = el("div", "person__in" + (TV.NATIVE ? " nat-y nat-page" : ""));
        var items = TV.collections.items(c, true);
        var head = el("div", "person__head"), pic = el("div", "person__photo person__photo--coll"), txt = el("div", "person__txt");
        var cov = c.cover && D.fromRef(c.cover) || items[0];
        if (cov && TV.meta.enabled()) TV.meta.lookup(cov).then(function (m) { if (m && (m.backdrop || m.poster)) pic.style.backgroundImage = "url('" + TV.sized(m.backdrop || m.poster, "w780") + "')"; });
        else if (cov && cov.poster) pic.style.backgroundImage = "url('" + TV.sized(cov.poster, "w342") + "')";
        txt.innerHTML = "<div class='person__name'>" + esc(c.name) + "</div><div class='person__meta'>" + esc(items.length === 1 ? T("1 title") : T("{n} titles", { n: items.length })) + "</div>";
        head.appendChild(pic); head.appendChild(txt);
        inner.appendChild(head);
        var rows = el("div", "person__rows");
        inner.appendChild(rows);
        root.appendChild(inner);
        root.classList.add("is-open");
        TV.pushNav(screen);
        function add(title, list) {
            if (!list.length) return;
            var s = new TV.Strip({ title: title, sub: String(list.length), items: list, height: 440, make: function (it) { return TV.card.poster(it); } });
            strips.push(s); rows.appendChild(s.root);
        }
        var mv = items.filter(function (x) { return x.kind !== "series"; }), sr = items.filter(function (x) { return x.kind === "series"; });
        if (mv.length && sr.length) { add(T("Movies"), mv); add(T("Series"), sr); } else add(T("All Titles"), items);
        if (!strips.length) rows.appendChild(el("div", "person__empty", esc(T("Nothing in this collection yet: hold OK on a movie or a series, then Add to a Collection."))));
        paint();
    }
    /* The same title in several versions shows once */
    function groupSame(items) {
        var seen = {}, out = [];
        items.forEach(function (x) {
            var k = x._ref ? "ref:" + x._ref.t + ":" + x._ref.y : TV.smart.fold(x.title || x.name) + ":" + (x.year || "");
            if (seen[k]) { seen[k].versions = seen[k].versions || [seen[k]]; seen[k].versions.push(x); return; }
            seen[k] = x; x.versions = null; out.push(x);
        });
        return out;
    }

    function paint() {
        btns.forEach(function (b, i) { if (zone === -1 && i === btnIndex) TV.grow(b.el); b.el.classList.toggle("is-focused", zone === -1 && i === btnIndex); });
        strips.forEach(function (s, i) { s.setActive(i === zone); });
        var s = strips[zone];
        // (2.6) the first row stays where it is when it is whole on the screen; the others come to the top, as on Home
        var top = !s ? 0 : zone === 0 ? Math.max(0, s.root.offsetTop + s.root.offsetHeight - 1056) : Math.max(0, s.root.offsetTop - TV.rowTop());
        inner.style.transform = "translateY(" + -top + "px)";
    }
    var pageOk = null, pageBack = null;        // pageBack (2.4.3): the page this one was opened from, Back shows it again
    function close() {
        token++;
        isOpen = false; pageOk = null; pageBack = null;
        root.classList.remove("is-open");
        TV.popNav(screen);
    }

    var screen = {
        pointAt: function (el) {
            // (3.1) a button touched: straight to it (on a phone they take two lines, and the arrows do not go from one to the other)
            for (var i = 0; i < btns.length; i++) if (btns[i].el.contains(el)) { zone = -1; btnIndex = i; paint(); return true; }
            return TV.pointStrips(strips, el, function (i) { if (zone !== i) { zone = i; paint(); } });   // (2.1) js/ui.js
        },
        key: function (code) {
            var K = TV.KEY;
            if (TV.isBack(code)) { if (pageBack) { var b0 = pageBack; pageBack = null; TV.sound.tick(); b0(); } else close(); return; }
            // (2.4) the buttons under the name
            if (zone === -1) {
                if (code === K.LEFT || code === K.RIGHT) { var j = btnIndex + (code === K.LEFT ? -1 : 1); if (j < 0 || j >= btns.length) TV.sound.edge(); else { btnIndex = j; TV.sound.tick(); paint(); } return; }
                if (code === K.DOWN) { if (strips.length) { zone = 0; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
                if (code === K.UP) TV.sound.edge();
                return;
            }
            var s = strips[zone];
            if (!s) return;
            if (code === K.LEFT || code === K.RIGHT) { if (!s.move(code === K.LEFT ? -1 : 1)) TV.sound.edge(); return; }
            if (code === K.UP) { if (zone > 0) { zone--; TV.sound.tick(); paint(); } else if (btns.length) { zone = -1; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
            if (code === K.DOWN) { if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(); } else TV.sound.edge(); }
        },
        ok: function () {
            if (zone === -1) { var b = btns[btnIndex]; if (b) b.run(); return; }
            var s = strips[zone], it = s && s.current();
            if (!it) return;
            // (2.4) a page that opens its titles itself (a universe: the title, and the next ones in order)
            if (pageOk && pageOk(it, s)) return;
            close();
            /* (2.4) a page opened from Home (a service, a collection): Back from its title comes back to it. With push,
               the title page went back to the last title closed before, any one (Metropolis over Netflix's page) */
            if (again && !from) TV.detail.open(it, { onClose: again });
            else TV.detail.open(it, { push: true });
        }
    };

    TV.person = { key: function () { return cur; }, open: open, openPlatform: openPlatform, openCollection: openCollection, close: close, isOpen: function () { return isOpen; },
                  page: function (o) { pageOk = o.onOk || null; openPage(o); },       // (2.4) js/universes.js
                  playlistCats: playlistCats };                                     // (2.5, #147) js/catalog.js
})(window);
