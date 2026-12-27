/* ============================================================
   ownedit.js (3.1, Supporter, #200): the screens of YOUR CHANNELS (js/ownchannels.js makes their programme, js/ownfind.js
   finds their titles):
   - the list of them (Settings > Live TV, OK held on the group) and the seasons;
   - "What goes in it?": five kinds of channel, then its page;
   - a channel's page, in the frame of a person's page (js/person.js page): what is on now and next, two or three choices,
     the titles coming up. A new one is what it will play from the first second: its number is drawn before it is created;
   - Choose the Titles: covers to check, from a search, My List, the ones you like, a universe;
   - Add to a Channel (a title's own menu, js/ui.js titleMenu and js/detail.js), and a channel's menu while it plays.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc, D = TV.data, O = TV.own, F = TV.ownFind;
    if (!O || !F) return;

    function count(n) { return n === 1 ? T("1 title") : T("{n} titles", { n: n }); }
    function isKid() { return !!(TV.profiles && TV.profiles.isKid()); }
    // making and changing are Supporter's; true: go on
    function mayMake(after) { if (TV.supporter()) return true; TV.becomeSupporter(T("Your own TV channels"), after); return false; }
    function roomLeft() { if (O.mine().length < O.MAX) return true; TV.toast(T("You can have up to {n} channels.", { n: O.MAX }), true); return false; }
    function isVod(x) { return !!x && (x.kind === "movie" || x.kind === "series") && !D.isHidden(x); }
    // a title once, whatever its versions
    function once(l) {
        var seen = {}, out = [];
        l.forEach(function (x) { if (!isVod(x)) return; var k = x.kind + TV.smart.fold(O.nameOf(x)) + ":" + (x.year || ""); if (!seen[k]) { seen[k] = 1; out.push(x); } });
        return out;
    }

    /* ---------- the list of your channels ----------
       from: { leave, back }: the player it was opened from: left before a page opens, taken back at the end */
    function manage(after, from, at) {
        O.want();
        from = from || {};
        function again(id) { manage(after, from, id); }
        function end() { if (from.left && from.back) from.back(); else if (after) after(); }
        var trying = O.trying(), today = trying && O.channels()[0], items = [];
        if (trying) items.push({ label: T("Your Channels is a Supporter feature"), icon: "lock", run: function () { TV.becomeSupporter(T("Your own TV channels"), again); } });
        items.push({ label: T("Make a Channel"), icon: trying ? "lock" : "plus", run: function () { make(again, from); } });
        function row(d) {
            var id = "own:" + d.id;
            items.push({ id: d.id, label: d.name, sub: d.off ? T("Hidden") : today && today.id === id ? T("Today's channel to try") : "", focus: at === d.id, run: function () { open(d, { from: from, after: function () { again(d.id); } }); } });
        }
        var mine = O.mine(), autos = O.autos();
        if (mine.length) { items.push({ header: T("Yours") }); mine.forEach(row); }
        items.push({ header: T("Made for You") });
        autos.forEach(row);
        items.push({ id: "seasons", label: T("Seasonal Channels"), sub: T("Christmas, Halloween…"), icon: trying ? "lock" : "calendar", focus: at === "seasons", run: function () { if (mayMake(again)) seasons(function () { again("seasons"); }); } });
        items.push({ label: TV.pref("ownHide") ? T("Show Your Channels") : T("Hide Your Channels"), icon: "eyeOff", run: function () {
            TV.setPref("ownHide", !TV.pref("ownHide")); O._t.bump();
            TV.toast(TV.pref("ownHide") ? T("Your Channels are hidden. Settings > Live TV brings them back.") : T("Your Channels are back"));
            end();
        } });
        var close = TV.menu(T("Your Channels"), items, { onCancel: end }), nav = TV.topNav();
        /* the ready themes are looked for the first time this list opens (or after a playlist changed): they join it when they
           are found, the focus staying on its channel */
        listed = { ids: autos.map(function (d) { return d.id; }).join(), nav: nav, redo: function () {
            var l = items.filter(function (x) { return !x.header; }), x = l[nav.index || 0];
            close(); manage(after, from, x && x.id);
        } };
    }
    var listed = null;
    function seasons(after, at) {
        TV.menu(T("Seasonal Channels"), Object.keys(F.SEASONS).filter(function (id) { return !isKid() || F.SEASONS[id].kids || id !== "halloween"; }).map(function (id) {
            var a = (O.state().a || {})[id] || {};
            return { label: T(F.SEASONS[id].n), sub: a.off ? T("Never") : a.keep ? T("All Year") : F.dates(id), focus: id === at, run: function () { when(id, function () { seasons(after, id); }); } };
        }), { onCancel: after });
    }
    function when(id, after) {
        var a = (O.state().a || {})[id] || {}, d = { id: "a:" + id, auto: true };
        function set(v) { return function () { O.change(d, v); if (after) after(); }; }
        TV.menu(T(F.SEASONS[id].n), [
            { label: T("In Season"), sub: F.dates(id), check: !a.off && !a.keep, focus: !a.off && !a.keep, run: set({ off: undefined, keep: undefined }) },
            { label: T("All Year"), check: !a.off && !!a.keep, focus: !a.off && !!a.keep, run: set({ off: undefined, keep: true }) },
            { label: T("Never"), check: !!a.off, focus: !!a.off, run: set({ off: true, keep: undefined }) }
        ], { onCancel: after });
    }

    /* ---------- a new channel ---------- */
    var draftPicks = null;                 // titles chosen for a channel that was not created: still there the next time
    function make(after, from) {
        if (!mayMake(after) || !roomLeft()) return;
        function back() { make(after, from); }
        function page(def) { open(def, { isNew: true, from: from, after: back, end: after }); }
        TV.menu(T("What goes in it?"), [
            { label: T("Titles You Choose"), icon: "grid", run: function () {
                var def = draftPicks || O.draft({ k: "", src: "pick", p: [], ord: "mix", name: "" });
                leave(from);
                choose(def, function (p) { def.p = p; draftPicks = p.length ? def : null; if (p.length) page(def); else back(); });
            } },
            { label: T("Genre and Years"), icon: "film", run: function () { genre("", function (g) { page(O.draft({ k: "ms", g: g, y: null, src: "all", ord: "mix", name: "" })); }, back); } },
            { label: T("Documentaries by Topic"), icon: "list", run: function () { topics({}, function (tp) { page(O.draft({ k: "", src: "doc", tp: tp, ord: "mix", name: "" })); }, back); } },
            { label: T("An Actor or a Director"), icon: "person", run: function () { person(function (p) { page(O.draft({ k: "", src: "who", who: p.id, wn: p.name, ord: "mix", name: "" })); }, back); } },
            { label: T("A Saga or a Universe"), icon: "globe", run: function () { universe(function (u) { page(O.draft({ k: "", src: "uni", uni: u.id, wn: u.name, ord: "seq", name: "" })); }, back); } },
            { label: T("One Series, All Day"), icon: "series", run: function () { series(function (t) { page(O.draft({ k: "", src: "series", ref: D.titleRef(t), wn: O.nameOf(t), ord: "seq", name: "" })); }, back); } }
        ], { onCancel: after });
    }
    function genre(now, pick, back) {
        TV.menu(T("Genre"), [["", "Any Genre"]].concat(O.GENRES).map(function (g) { return { label: T(g[1]), check: g[0] === now, focus: g[0] === now, run: function () { pick(g[0]); } }; }), { onCancel: back });
    }
    /* (3.2, #200) the topics of a channel of documentaries: OK adds one, OK again has it more often, OK once more takes it out.
       pick gets { wild: 1, space: 2 }; Back: without a change on the page of a channel, the menu before for a new one */
    function topics(now, pick, back) {
        var tp = mix(now, {}), one = function () { return Object.keys(tp).filter(function (id) { return id !== "other"; }).length > 0; };
        TV.menu(T("Topics"), function () {
            return [{ header: TV.TOUCH ? T("Tap again: more often") : T("OK again: more often") }].concat(Object.keys(F.TOPICS).map(function (id) {
                return { label: T(F.TOPICS[id].n), check: tp[id] > 0, tag: tp[id] > 1 ? T("More Often") : "", keep: true, run: function () {
                    var n = ((tp[id] || 0) + 1) % (id === "other" ? 2 : 3);
                    if (n) tp[id] = n; else delete tp[id];
                } };
            }), [{ label: T("Done"), off: !one(), run: function () { pick(tp); } }]);
        }, { onCancel: back });
    }
    function topicsName(tp) { var l = Object.keys(tp || {}).filter(function (id) { return id !== "other" && F.TOPICS[id]; }); return l.length === 1 ? T(F.TOPICS[l[0]].n) : T("{n} topics", { n: l.length }); }
    var YEARS = [["Any Year", null], ["1970s", [1970, 1979]], ["1980s", [1980, 1989]], ["1990s", [1990, 1999]], ["80s and 90s", [1980, 1999]], ["2000s", [2000, 2009]], ["2010s", [2010, 2019]], ["2020s", [2020, 2035]]];
    function yearsName(y) { for (var i = 1; i < YEARS.length; i++) if (y && YEARS[i][1][0] === y[0] && YEARS[i][1][1] === y[1]) return T(YEARS[i][0]); return y ? y.join(" - ") : T("Any Year"); }
    function person(pick, back) {
        TV.prompt({ title: T("An Actor or a Director"), placeholder: T("Name"), onDone: function (v) {
            v = String(v || "").trim();
            if (!v) { if (back) back(); return; }
            F.people(v).then(function (l) {
                if (!l.length) { TV.toast(T("No results for “{q}”", { q: v }), true); person(pick, back); return; }
                if (l.length === 1) { pick(l[0]); return; }
                TV.menu(T("An Actor or a Director"), l.map(function (p) { return { label: p.name, sub: p.known, icon: "person", run: function () { pick(p); } }; }), { onCancel: function () { person(pick, back); } });
            }, function () { TV.toast(T("No results for “{q}”", { q: v }), true); if (back) back(); });
        }, onCancel: back });
    }
    function universe(pick, back) {
        if (!TV.universes) return;
        TV.universes.ready(function () {
            var l = TV.universes.available();
            if (!l.length) { TV.toast(T("Nothing in your playlists fits this channel."), true); if (back) back(); return; }
            TV.menu(T("Universes"), l.map(function (x) { return { label: x.u.name, sub: count(x.list.length), run: function () { pick(x.u, x); } }; }), { onCancel: back });
        });
    }
    function series(pick, back) {
        function again() { series(pick, back); }
        var l = once((D.recentlyWatched("series") || []).concat((D.myList() || []).map(function (id) { return D.titleById(id); })).filter(function (t) { return t && t.kind === "series"; })).slice(0, 40);
        function find() {
            TV.prompt({ title: T("A Series"), placeholder: T("Name"), onDone: function (v) {
                v = String(v || "").trim();
                if (!v) { (l.length ? again : back || again)(); return; }
                var r = once(D.search(v, 40).series);
                if (!r.length) { TV.toast(T("No results for “{q}”", { q: v }), true); find(); return; }
                TV.menu(T("A Series"), r.slice(0, 40).map(function (t) { return { label: O.nameOf(t), sub: t.year ? String(t.year) : "", run: function () { pick(t); } }; }), { onCancel: find });
            }, onCancel: l.length ? again : back });
        }
        if (!l.length) { find(); return; }
        TV.menu(T("A Series"), [{ label: T("Search"), icon: "search", run: find }].concat(l.map(function (t) { return { label: O.nameOf(t), run: function () { pick(t); } }; })), { onCancel: back });
    }

    /* ---------- a channel's page ---------- */
    var cur = null;                        // the page shown: { d, o }
    function leave(from) { if (from && from.leave && !from.left) { from.left = true; from.leave(); } }
    /* o: { isNew, from, after: Back goes there, end: where Back goes once it is created } */
    function open(d, o) {
        leave(o.from); cur = { d: d, o: o }; draw(false);
        eps();
    }
    // a series all day: which episodes (their list asked once)
    function eps() { var c = cur, x = c.d.src === "series" ? D.fromRef(c.d.ref) : null; if (x && !x._ownEps) O.episodes(x).then(function () { if (cur === c && onPage()) draw(true); }, function () {}); }
    function onPage() { return !!cur && TV.person.isOpen() && TV.person.key() === "own:" + cur.d.id; }
    // the name proposed, from what goes in it
    function named(d) {
        if (d.name) return d.name;
        if (d.src === "series") return T("{show} All Day", { show: d.wn });
        if (d.src === "mylist") return T("My List");
        if (d.src === "doc") return Object.keys(d.tp || {}).filter(function (id) { return id !== "other"; }).length === 1 ? topicsName(d.tp) : T("Documentaries");
        return d.wn || O.genreName(d.g) || (d.y ? yearsName(d.y) : "") || T("My Channel");
    }
    // a very long name, cut: the line stays a line
    function brief(t) { return t.length > 46 ? t.slice(0, 44).replace(/[\s:,.]+\S{0,3}$/, "") + "…" : t; }
    function draw(keep) {
        var c = cur, d = c.d, o = c.o, name = named(d), fit = O.fits(d), l = fit ? O.coming(d, 16) : [];
        var line = !fit ? fit === null ? T("Finding these titles in your catalog…") : d.src === "all" ? T("Too few titles fit this channel: widen it.") : T("Nothing in your playlists fits this channel.")
            : l.length > 1 && l[1][8].x !== l[0][8].x ? T("Now: {a}, then {b}", { a: brief(l[0][2]), b: brief(l[1][2]) }) : l.length ? T("Now: {a}", { a: brief(l[0][2]) }) : T("Nothing in your playlists fits this channel.");
        TV.person.page({ key: "own:" + d.id, keep: keep, title: name, meta: line, logo: true, pic: O.logo(name, d.id).replace(/'/g, "%27"), buttons: buttons(d, o),
            rows: [{ title: T("Coming Up"), items: l.map(function (p, i) { return { p: p, now: !i }; }), make: function (it) {
                var card = TV.card.poster(it.p[8].x), sub = card.querySelector(".card__sub");
                // a series' episode, once its list is known ("House · S1 E3")
                var e = it.p[8].x.kind === "series" && it.p[2].indexOf(" · ") > 0 ? it.p[2].split(" · ").pop() : "";
                if (sub) sub.textContent = (it.now ? T("Now") : TV.hhmm(it.p[0])) + (e ? "  ·  " + e : "");
                return card;
            } }],
            onOk: function (it) { onTitle(it.p[8].x); return true; },
            onBack: function () { TV.person.close(); cur = null; if (o.after) o.after(); } });
    }
    // a change of the page's channel: kept at once, shown at once (a new one is only kept when it is created)
    function save(v) {
        var c = cur, k;
        if (!c) return;
        if (c.o.isNew) { for (k in v) if (v[k] === undefined) delete c.d[k]; else c.d[k] = v[k]; } else { O.change(c.d, v); c.d = O.defOf(c.d.id) || mix(c.d, v); }
        draw(true);
    }
    function mix(d, v) { var out = {}, k; for (k in d) out[k] = d[k]; for (k in v) out[k] = v[k]; return out; }
    function locked(run) { return function () { if (mayMake(function () { if (cur) draw(true); })) run(); }; }
    function buttons(d, o) {
        var b = [];
        function add(label, icon, run) { b.push({ label: label, icon: icon, run: run }); }
        if (o.isNew) add(T("Create"), "check", create);
        else if (d.off) add(T("Show This Channel"), "eye", function () { save({ off: undefined }); });
        else add(T("Watch"), "play", watch);
        function order(inOrder) { var seq = d.ord === "seq"; add(seq ? T("In Order") : T("Shuffle"), seq ? inOrder || "list" : "shuffle", locked(function () { save({ ord: seq ? "mix" : "seq" }); })); }
        if (!d.auto) {
            if (d.src === "pick") {
                add(count(d.p.length), "grid", locked(function () { TV.person.close(); choose(d, function (p) { if (o.isNew) { d.p = p; draftPicks = p.length ? d : null; } else if (p.join() !== d.p.join()) { O.change(d, { p: p }); cur.d = O.defOf(d.id) || d; } draw(false); }); }));
                if (d.p.length > 1) order();
            } else if (d.src === "who") { add(d.wn || "", "person", locked(function () { person(function (p) { rename({ who: p.id, wn: p.name }); }); })); order(); }
            else if (d.src === "doc") add(topicsName(d.tp), "list", locked(function () { topics(d.tp || {}, function (tp) { rename({ tp: tp }); }); }));
            else if (d.src === "uni") { add(d.wn || uniName(d.uni), "globe", locked(function () { universe(function (u) { rename({ uni: u.id, wn: u.name }); }); })); order(); }
            else if (d.src === "series") { add(d.wn || O.nameOf(D.fromRef(d.ref)) || T("A Series"), "series", locked(function () { series(function (t) { rename({ ref: D.titleRef(t), wn: O.nameOf(t) }); }); })); order(); }
            else {
                if (d.src === "all") {
                    add(O.genreName(d.g) || T("Any Genre"), "film", locked(function () { genre(d.g || "", function (g) { rename({ g: g }); }); }));
                    add(yearsName(d.y), "calendar", locked(function () { TV.menu(T("Years"), YEARS.map(function (y) { var on = String(y[1]) === String(d.y || null); return { label: T(y[0]), check: on, focus: on, run: function () { rename({ y: y[1] }); } }; })); }));
                }
                if (o.isNew || d.src === "mylist") add(kindName(d), "grid", locked(kinds));      // then in More: one line of buttons
            }
        } else if (F.SEASONS[d.th] && d.src === "theme") {
            var a = (O.state().a || {})[d.th] || {};
            add(a.off ? T("Never") : a.keep ? T("All Year") : T("In Season"), "calendar", locked(function () { when(d.th, function () { var s = (O.state().a || {})[d.th] || {}; cur.d = O.defOf(d.id) || mix(d, { off: s.off }); draw(true); }); }));
        }
        if (!o.isNew) add(T("More"), "more", more);
        return b;
        // what goes in it changed: a name that only said it changes too
        function rename(v) {
            var n = mix(d, v), was = d.name; n.name = d.name = "";
            var auto = !!was && was === named(d); d.name = was;
            if (auto) v.name = named(n);
            save(v);
        }
    }
    function uniName(id) { var l = TV.universes ? TV.universes.available() : [], i; for (i = 0; i < l.length; i++) if (l[i].u.id === id) return l[i].u.name; return T("A Saga or a Universe"); }
    function kindName(d) { return d.src === "mylist" ? T("My List") : T(d.k === "m" ? "Movies" : d.k === "s" ? "Series" : "Movies and Series"); }
    function kinds() {
        var d = cur.d;
        TV.menu(T("What goes in it?"), [["ms", "all", T("Movies and Series")], ["m", "all", T("Movies")], ["s", "all", T("Series")], ["ms", "mylist", T("My List")]].map(function (k) {
            var on = k[1] === d.src && (k[1] === "mylist" || k[0] === d.k);
            return { label: k[2], check: on, focus: on, run: function () { save({ k: k[0], src: k[1] }); } };
        }));
    }
    function primeName(d) { return !d.prime ? T("Prime Time") : d.prime.d.length > 1 ? T("Evenings") : T("Saturday Night"); }
    function prime() {
        var p = cur.d.prime, l = [
            { label: T("No"), sub: T("The same all day"), check: !p, focus: !p, run: function () { save({ prime: undefined }); } },
            { label: T("Evenings"), sub: T("From 8 pm, the best rated"), check: !!p && p.d.length > 1, run: function () { save({ prime: { d: [0, 1, 2, 3, 4, 5, 6], a: 20, b: 24 } }); } },
            { label: T("Saturday Night"), sub: T("Saturday from 8 pm, the best rated"), check: !!p && p.d.length === 1, run: function () { save({ prime: { d: [6], a: 20, b: 24 } }); } }
        ];
        l.forEach(function (x) { if (x.check) x.focus = true; });
        TV.menu(T("Prime Time"), l);
    }
    // (a season has its own "Never")
    function more() {
        var d = cur.d, items = [];
        if (!d.auto && d.src === "all") items.push({ label: T("What goes in it?"), sub: kindName(d), icon: "grid", run: locked(kinds) });
        if (!d.auto && (d.src === "all" || d.src === "mylist")) items.push({ label: T("Prime Time"), sub: d.prime ? primeName(d) : "", icon: "clock", run: locked(prime) });
        items.push({ label: T("Rename"), icon: "pencil", run: function () { TV.prompt({ title: T("Rename"), value: d.name, onDone: function (v) { v = String(v || "").trim().slice(0, 30); if (v) save({ name: v }); } }); } });
        if (d.no && d.no.length) items.push({ label: T("Put Back What You Took Out"), sub: count(d.no.length), icon: "restart", run: function () { save({ no: undefined }); } });
        if (!d.off && !F.SEASONS[d.th]) items.push({ label: T("Hide This Channel"), icon: "eyeOff", run: function () { save({ off: true }); } });
        if (!d.auto) items.push({ label: T("Delete This Channel"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Delete “{name}”?", { name: d.name }), message: T("Your titles stay where they are."), buttons: [{ label: T("Cancel") }, { label: T("Delete"), danger: true, run: function () {
                var o = cur.o;
                O.remove(d); TV.person.close(); cur = null; if (o.after) o.after();
            } }] });
        } });
        TV.menu(d.name, items);
    }
    function create() {
        var d = cur.d, o = cur.o, fit = O.fits(d);
        if (!fit) { TV.toast(fit === null ? T("Finding these titles in your catalog…") : T("Nothing in your playlists fits this channel."), true); return; }
        TV.prompt({ title: T("Name of the Channel"), placeholder: T("Friday Night Movies"), value: d.src === "pick" ? "" : named(d), okLabel: T("Create"), onDone: function (v) {
            d.name = String(v || "").trim().slice(0, 30) || named(d).slice(0, 30);
            if (!O.add(d)) return;
            if (draftPicks === d) draftPicks = null;
            TV.toast(T("“{name}” is in Your Channels", { name: d.name }));
            if (TV.pref("ownHide")) { TV.setPref("ownHide", false); O._t.bump(); }
            o.isNew = false; if (o.end) o.after = o.end;
            cur.d = O.defOf(d.id) || d;
            draw(false);
        } });
    }
    function watch() {
        var d = cur.d, l = O.channels(), ch = l.filter(function (c) { return c.own.id === d.id; })[0];
        if (!ch && !TV.supporter()) { mayMake(function () { if (cur) draw(true); }); return; }
        if (!ch) { TV.toast(T("Nothing in your playlists fits this channel."), true); return; }
        TV.person.close(); cur = null;
        TV.live.play(ch, l);
    }
    // OK on a title coming up: its page, or out of this channel
    function onTitle(x) {
        var c = cur, d = c.d, p = d.src === "pick" ? F.pickOf(d.p, x) : "", items = [{ label: T("More Info"), icon: "info", run: function () {
            TV.person.close();
            TV.detail.open(x, { onClose: function () { cur = c; draw(false); } });
        } }];
        if (d.src !== "series" && !d.single) items.push({ label: T("Take Out of This Channel"), icon: "trash", run: locked(function () {
            if (p) save({ p: d.p.filter(function (q) { return q !== p; }) });
            else save({ no: (d.no || []).concat([F.keep(x)]).slice(-100) });
        }) });
        TV.menu(O.nameOf(x), items);
    }
    /* something was found or changed elsewhere (a theme's titles, the episodes' lengths): the page and the list say it, once
       the keys rest. Live TV's group is made again when the channels of it are not the same any more */
    var soon = null, ids = "";
    O.onChange(function () {
        TV.uncalm(soon);
        soon = TV.calm(function () {
            soon = null;
            if (onPage()) draw(true);
            else if (listed && TV.topNav() === listed.nav) { if (O.autos().map(function (d) { return d.id; }).join() !== listed.ids) listed.redo(); }
            if (TV.live && TV.live.regroup) TV.live.regroup(function () {
                var now = O.show() ? O.channels().map(function (c) { return c.id + c.name; }).join() : "", was = ids;
                ids = now;
                return now !== was;
            });
        }, 250);
    });

    /* ---------- Choose the Titles: covers to check ---------- */
    var root, brandEl, chipsEl, strip, clip, grid, ctl = [], C = null, stripX = 0;
    function build() {
        root = el("section", "catalog ownpick");
        root.id = "ownpick"; if (TV.motionWatch) TV.motionWatch(root);
        var after = TV.$("person");
        if (after && after.parentNode) after.parentNode.insertBefore(root, after.nextSibling); else document.body.appendChild(root);
        brandEl = el("div", "catalog__brand", "<span class='mark__name'>" + esc(T("Choose the Titles")) + "</span>");
        chipsEl = el("div", "vod__chips catalog__bar" + (TV.NATIVE ? " nat-x" : ""));
        strip = el("div", "vod__chipstrip"); chipsEl.appendChild(strip);
        clip = el("div", "vod__grid");
        root.appendChild(brandEl); root.appendChild(chipsEl); root.appendChild(clip);
        grid = new TV.Grid({ clip: clip, cols: 7, cw: 256, ch: 444, viewH: 820,
            onScroll: function (sc, d) {
                if (!TV.PORTRAIT) return;
                root.classList.toggle("is-scrolled", sc > 24);
                chipsEl.classList.toggle("is-away", sc > 24 && (d > 2 ? true : d < -2 ? false : chipsEl.classList.contains("is-away")));
            },
            make: function (it) {
                var c = TV.card.title(it);
                c.querySelector(".card__art").appendChild(el("div", "ownpick__in", TV.icon("check", 30)));
                c.classList.toggle("is-in", !!F.pickOf(C && C.p, it));
                return c;
            } });
    }
    /* done(p): the titles chosen, when you leave */
    function choose(def, done) {
        if (!root) build();
        cur = cur || { d: def, o: {} };
        C = { p: (def.p || []).slice(), done: done, view: "", zone: "grid", at: 0 };
        brandEl.firstChild.textContent = T("Choose the Titles");
        chipsEl.classList.remove("is-away"); root.classList.remove("is-scrolled");
        stripX = 0; strip.style.transform = ""; if (TV.NATIVE) chipsEl.scrollLeft = 0;
        root.classList.add("is-open");
        TV.pushNav(screen);
        // where the titles are: the ones in it, else My List, else the ones you like, else a search
        var first = C.p.length ? "in" : ["my", "liked"].filter(function (v) { return titlesOf(v).length; })[0];
        view(first || "my");
        if (!first) { C.zone = "chips"; C.at = 0; paint(); }
    }
    function titlesOf(v) {
        if (v === "in") return F.picks(C.p).filter(isVod);
        if (v === "my") return once((D.myList() || []).map(function (id) { return D.titleById(id); }));
        if (v === "liked") { var l = TV.likes.all(); return once(Object.keys(l).filter(function (id) { return l[id].v > 0; }).sort(function (a, b) { return l[b].at - l[a].at; }).map(function (id) { return D.titleById(id); })); }
        if (v === "uni") return once(C.uni.list.map(function (x) { return x.item; }));
        if (v === "find") { var r = D.search(C.q, 60); return once(r.movies.concat(r.series)); }
        return [];
    }
    function view(v) {
        C.view = v; C.l = titlesOf(v);
        TV.vodFit(grid, clip);
        grid.set(C.l, 0);
        C.zone = C.l.length ? "grid" : "chips";
        if (!C.l.length) clip.querySelector(".vod__gridin").innerHTML = "<div class='empty' style='top:200px;width:1728px'><div class='empty__text'>" + esc(v === "find" ? T("No results for “{q}”", { q: C.q }) : T("Nothing here.")) + "</div></div>";
        controls();
        C.at = Math.max(0, ctl.map(function (c) { return c.id; }).indexOf(v));
        grid.setActive(C.zone === "grid");
        paint();
        if (v === "find" && D.searchMore) D.searchMore(C.q, function () { if (C && C.view === "find") { C.l = titlesOf("find"); grid.update(C.l); if (C.l.length && C.zone === "chips" && !clip.querySelector(".card")) view("find"); } });
    }
    function allIn() { return C.l.length > 0 && C.l.every(function (x) { return !!F.pickOf(C.p, x); }); }
    function controls() {
        var l = [{ id: "find", icon: "search", label: C.q || T("Search"), run: find }, { id: "my", label: T("My List") }, { id: "liked", icon: "thumbUp", label: T("I Like It") }];
        if (TV.universes) l.push({ id: "uni", icon: "globe", label: C.uni ? C.uni.u.name : T("Universes"), run: function () { universe(function (u, x) { C.uni = x; view("uni"); }, function () {}); } });
        l.push({ id: "in", label: T("In This Channel"), n: C.p.length });
        if (C.view !== "in" && C.view !== "find" && C.l.length > 1) l.push({ id: "all", icon: allIn() ? "" : "plus", label: allIn() ? T("Remove All") : T("Add All"), run: addAll });
        l.push({ id: "done", icon: "check", label: T("Done"), run: close });
        ctl = l;
        strip.innerHTML = "";
        l.forEach(function (c) {
            c.el = el("div", "chip" + (c.id === C.view ? " is-current" : "") + (c.id === "done" ? " ownpick__done" : ""), (c.icon ? TV.icon(c.icon, 24) + "&nbsp;&nbsp;" : "") + esc(c.label) + (c.n !== undefined ? "<span class='chip__n'>" + c.n + "</span>" : ""));
            strip.appendChild(c.el);
        });
        if (C.at >= l.length) C.at = l.length - 1;
    }
    function paint() {
        ctl.forEach(function (c, i) {
            var on = C.zone === "chips" && i === C.at;
            if (on) TV.grow(c.el);
            c.el.classList.toggle("is-focused", on);
        });
        var c = ctl[C.at] && ctl[C.at].el;
        if (C.zone !== "chips" || !c) return;
        TV.lift(c);
        var room = chipsEl.clientWidth - strip.offsetLeft - 40, x = c.offsetLeft, w = c.offsetWidth, to = TV.NATIVE ? chipsEl.scrollLeft : stripX;
        if (x - to + w > room) to = x + w - room;
        if (x - to < 0) to = Math.max(0, x - 40);
        if (TV.NATIVE) { if (to !== chipsEl.scrollLeft) chipsEl.scrollLeft = to; return; }
        stripX = to;
        strip.style.transform = to ? TV.tx(-to, strip) : "";
    }
    function find() {
        TV.prompt({ title: T("Search"), placeholder: T("A movie or a series"), value: "", onDone: function (v) { v = String(v || "").trim(); if (v && C) { C.q = v; view("find"); } } });
    }
    function put(x, on) {
        var p = F.pickOf(C.p, x);
        if (on && !p) {
            if (C.p.length >= F.MOST) { TV.toast(T("A channel holds up to {n} titles.", { n: F.MOST }), true); return false; }
            C.p = C.p.concat([F.keep(x)]);
        } else if (!on && p) C.p = C.p.filter(function (q) { return q !== p; });
        return true;
    }
    function marks() { for (var i in grid.cards) grid.cards[i].classList.toggle("is-in", !!F.pickOf(C.p, C.l[i])); }
    function addAll() {
        var on = !allIn();
        for (var i = 0; i < C.l.length; i++) if (!put(C.l[i], on)) break;
        marks(); controls(); paint();
    }
    function toggle() {
        var x = grid.current();
        if (!x || !put(x, !F.pickOf(C.p, x))) return;
        TV.sound.tick();
        marks();
        // the counts say it; the row is not made again at each cover (its own words did not change)
        var n = strip.querySelector(".chip__n"); if (n) n.textContent = C.p.length;
        var a = ctl.map(function (c) { return c.id; }).indexOf("all");
        if (a >= 0 && ctl[a].label !== (allIn() ? T("Remove All") : T("Add All"))) controls();
    }
    function close() {
        if (!C) return;
        var c = C; C = null;
        root.classList.remove("is-open");
        TV.popNav(screen);
        grid.set([], 0);
        c.done(c.p);
    }
    function runChip() { var c = ctl[C.at]; if (!c) return; if (c.run) c.run(); else view(c.id); }
    function toChips() { C.zone = "chips"; C.at = Math.max(0, ctl.map(function (c) { return c.id; }).indexOf(C.view)); TV.sound.tick(); grid.setActive(false); paint(); }
    var screen = {
        backPress: function () { close(); },
        pointAt: function (target) {
            if (!C || !target) return false;
            for (var i = 0; i < ctl.length; i++) if (ctl[i].el.contains(target)) { C.zone = "chips"; C.at = i; grid.setActive(false); paint(); return true; }
            for (var k in grid.cards) if (grid.cards[k].contains(target)) { C.zone = "grid"; grid.setActive(true); if (+k !== grid.index) grid.focus(+k); paint(); return true; }
            return false;
        },
        key: function (code) {
            var K = TV.KEY;
            if (TV.isBack(code)) { close(); return; }
            if (C.zone === "chips") {
                if (code === K.LEFT || code === K.RIGHT) { var n = C.at + (code === K.LEFT ? -1 : 1); if (n < 0 || n >= ctl.length) TV.sound.edge(); else { C.at = n; TV.sound.tick(); paint(); } }
                else if (code === K.DOWN && C.l.length) { C.zone = "grid"; TV.sound.tick(); grid.setActive(true); paint(); } else TV.sound.edge();
                return;
            }
            var dir = { 37: "left", 38: "up", 39: "right", 40: "down" }[code];
            if (dir && !grid.move(dir)) { if (dir === "up") toChips(); else TV.sound.edge(); }
        },
        ok: function () { if (C.zone === "chips") runChip(); else toggle(); }
    };
    if (TV.turned) TV.turned(function () { if (C) { var i = grid.index; TV.vodFit(grid, clip); grid.set(C.l, i); grid.setActive(C.zone === "grid"); } });       // a phone turned: 3 or 7 a row

    /* ---------- a title into a channel (js/ui.js titleMenu, js/detail.js) ---------- */
    function addItem(x, after) {
        if (!x || (x.kind !== "movie" && x.kind !== "series") || isKid()) return null;
        return { label: T("Add to a Channel"), icon: TV.supporter() ? "tv" : "lock", run: function () { addMenu(x, after); } };
    }
    function addMenu(x, after) {
        if (!mayMake(after)) return;
        function done() { if (after) after(); }
        function fresh() {
            if (!roomLeft()) return;
            TV.prompt({ title: T("Name of the Channel"), placeholder: T("Friday Night Movies"), okLabel: T("Create"), onDone: function (v) {
                var d = O.draft({ k: "", src: "pick", p: [F.keep(x)], ord: "mix", name: String(v || "").trim().slice(0, 30) || T("My Channel") });
                if (O.add(d)) TV.toast(T("“{name}” is in Your Channels", { name: d.name }));
                done();
            }, onCancel: done });
        }
        var l = O.mine().filter(function (d) { return d.src === "pick"; });
        if (!l.length) { fresh(); return; }
        TV.menu(T("Add to a Channel"), l.map(function (d) {
            var p = F.pickOf(d.p, x);
            return { label: d.name, sub: count(d.p.length), check: !!p, icon: p ? "check" : "tv", run: function () {
                if (!p && d.p.length >= F.MOST) { TV.toast(T("A channel holds up to {n} titles.", { n: F.MOST }), true); return; }
                O.change(d, { p: p ? d.p.filter(function (q) { return q !== p; }) : d.p.concat([F.keep(x)]) });
                TV.toast(p ? T("Removed from “{name}”", { name: d.name }) : T("Added to “{name}”", { name: d.name }));
                done();
            } };
        }).concat([{ label: T("New Channel"), icon: "plus", run: fresh }]), { onCancel: done });
    }
    // a person's page (js/person.js): their channel, made from there
    function fromPerson(p, back) {
        if (!mayMake(back) || !roomLeft()) return;
        open(O.draft({ k: "", src: "who", who: p.id, wn: p.name, ord: "mix", name: "" }), { isNew: true, after: back });
    }

    /* ---------- a channel's menu while it plays, or OK held on it (the app's menus for a real channel don't fit it) ----------
       o: { more, move, before: leave the player, back: play it again, after } */
    function menu(ch, o) {
        o = o || {};
        var items = [{ label: T("Watch From the Start"), icon: "restart", run: function () { if (o.before) o.before(); O.fromStart(ch, o.back); } }], fav = D.isFav(ch.id), from = o.before ? { leave: o.before, back: o.back } : {};
        if (o.more) items = items.concat(o.more);
        items.push({ label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () {
            var on = D.toggleFav(ch.id);
            TV.toast(on ? T("“{name}” added to Favorites", { name: ch.name }) : T("“{name}” removed from Favorites", { name: ch.name }));
            if (o.after) o.after();
        } });
        if (o.move) items = items.concat(o.move);
        items.push({ label: T("Change This Channel"), icon: "pencil", run: function () { open(O.defOf(ch.own.id) || ch.own, { from: from, after: function () { if (from.left && from.back) from.back(); else if (o.after) o.after(); } }); } });
        items.push({ label: T("Hide This Channel"), icon: "eyeOff", run: function () { O.change(ch.own, { off: true }); TV.toast(T("“{name}” is hidden. Your Channels brings it back.", { name: ch.name })); if (o.after) o.after(); } });
        items.push({ label: T("Your Channels"), icon: "list", run: function () { manage(o.after, from); } });
        TV.menu(TV.chTitle(ch), items);
    }

    O.manage = manage; O.make = make; O.menu = menu; O.addItem = addItem; O.addMenu = addMenu; O.fromPerson = fromPerson;
    O._e = { choose: choose, open: open, close: close, cur: function () { return cur; }, state: function () { return C; }, screen: screen };
})(window);
