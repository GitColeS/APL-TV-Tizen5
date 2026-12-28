/* ============================================================
   sportstable.js (2.5.2, #183): Sports > Standings.
   A competition's table, its top scorers and its top assists, without
   going through a match. The line at the top: the competition (OK opens
   the list: the ones you follow first), then the three pages; Down and
   Up read the page. The last competition seen comes back.
   From ESPN (standings, statistics) and 365Scores (its own competitions'
   table), as a match's page. Kept ten minutes. ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, esc = TV.esc, el = TV.el, S = TV.sports.cal, WEB = "https://site.api.espn.com/apis/";
    var page = null, kept = {};

    /* ---------- the competitions ---------- */
    // the cups played by rounds alone have no table; the national teams' and the European ones do
    var NO_TABLE = /\b(fa cup|carabao|shield|trophy|troph|copa del rey|copa do|supercopa|supercup|supercoppa|super cup|coppa|coupe|pokal|ta[çc]a|beker|puchar|friendlies|finalissima|intercontinental|all-star|playoffs?|konferenz)/i;
    var SPORTS = { soccer: 1, basketball: 1, hockey: 1, football: 1, baseball: 1, rugby: 1 };
    var HOME = { FR: "fra.1", MC: "fra.1", GB: "eng.1", IE: "eng.1", ES: "esp.1", IT: "ita.1", DE: "ger.1", AT: "ger.1", PT: "por.1", NL: "ned.1", BE: "bel.1", TR: "tur.1", CH: "sui.1", PL: "s365:153", US: "football/nfl", CA: "hockey/nhl", BR: "bra.1", MX: "mex.1", AR: "arg.1", SA: "ksa.1", GR: "gre.1" };
    function hasTable(sp, lg) { return !!SPORTS[sp.id] && !NO_TABLE.test(lg[1]) && !/w/.test(lg[2] || "") && !(sp.ev); }
    function each(fn) { S.sports.forEach(function (sp) { sp.leagues.forEach(function (lg) { if (hasTable(sp, lg)) fn(sp, lg, sp.id + "/" + lg[0]); }); }); }
    function byKey(k) { var r = null; each(function (sp, lg, id) { if (id === k) r = { sp: sp, lg: lg, key: id }; }); return r; }
    // the first one shown: your first team's own league, else your country's
    function first() {
        var f = S.chosen(), r = null, home = HOME[S.country()] || "eng.1"; if (home.indexOf("/") < 0) home = "soccer/" + home;
        ((f && f.teams) || []).some(function (t) { r = !t.nat && t.l ? byKey(t.s + "/" + t.l) : null; return !!r; });
        if (!r && f && f.leagues.length && f.leagues.indexOf(home) < 0) f.leagues.some(function (k) { r = byKey(k); return !!r; });
        return r || byKey(home) || byKey("soccer/eng.1");
    }

    /* ---------- what is read (at once: not behind the hundred requests of the Sports tab, js/sports.js limited) ---------- */
    function once(k, ask) {
        var c = kept[k];
        if (c && (c.p || Date.now() - c.at < 10 * 60000)) return c.p || Promise.resolve(c.d);
        c = kept[k] = { at: 0, d: c && c.d };
        c.p = ask().then(function (d) { kept[k] = { at: Date.now(), d: d }; return d; }, function (e) { TV.log("sports: " + k + ": " + (e && e.message)); kept[k] = null; if (c.d) { kept[k] = { at: Date.now() - 9 * 60000, d: c.d }; return c.d; } throw e; });
        return c.p;
    }
    // the columns of each sport: what is written over it, ESPN's name for it (the last one stands out)
    var COLS = {
        soccer: [["P", "gamesPlayed"], ["W", "wins"], ["D", "ties"], ["L", "losses"], ["GD", "pointDifferential"], ["Pts", "points"]],
        rugby: [["P", "gamesPlayed"], ["W", "gamesWon"], ["D", "gamesDrawn"], ["L", "gamesLost"], ["GD", "pointsDifference"], ["Pts", "points"]],
        hockey: [["P", "gamesPlayed"], ["W", "wins"], ["L", "losses"], ["=OTL", "otLosses"], ["GD", "pointDifferential"], ["Pts", "points"]],
        football: [["W", "wins"], ["L", "losses"], ["D", "ties"], ["=PCT", "winPercent"]],
        basketball: [["W", "wins"], ["L", "losses"], ["=GB", "gamesBehind"], ["=PCT", "winPercent"]],
        baseball: [["W", "wins"], ["L", "losses"], ["=GB", "gamesBehind"], ["=PCT", "winPercent"]]
    };
    var WORDS = { P: function () { return T("P"); }, W: function () { return T("W"); }, D: function () { return T("D"); }, L: function () { return T("L"); }, GD: function () { return T("GD"); }, Pts: function () { return T("Pts"); } };
    function word(k) { return WORDS[k] ? WORDS[k]() : k.slice(1); }
    // -> [{ title, cols: [names], rows: [{ rank, id, team, logo, v: [..], zone }] }]
    function tables(c) {
        return once("table " + c.key, function () { return S.is365(c.lg) ? from365(c) : fromEspn(c); });
    }
    // "Group A", "Eastern Conference", in your language
    function group(n) { var m = /^Group ([A-Z0-9]{1,2})$/.exec(n || ""); return m ? T("Group {x}", { x: m[1] }) : T(n || ""); }
    function fromEspn(c) {
        return S.json(WEB + "v2/sports/" + c.key + "/standings", { timeout: 15000 }).then(function (j) {
            var cols = COLS[c.sp.id], groups = (j.children && j.children.length ? j.children : [j]);
            return groups.map(function (g) {
                var en = (g.standings && g.standings.entries) || [];
                var rows = en.map(function (e, i) {
                    var by = {}, t = e.team || {};
                    (e.stats || []).forEach(function (s) { if (s.name && s.displayValue !== undefined) by[s.name] = String(s.displayValue); });
                    var n = parseInt(by.rank || by.playoffSeed, 10);
                    return { at: n > 0 ? n : i + 1, id: String(t.id || ""), team: t.shortDisplayName && c.sp.id !== "soccer" ? t.displayName || t.shortDisplayName : t.displayName || t.name || "", logo: (t.logos && t.logos[0] && t.logos[0].href) || "",
                             v: cols.map(function (x) { return by[x[1]] === undefined ? "" : by[x[1]]; }), zone: e.note ? S.zoneName(e.note.description || "") || (/round of|qualif|knockout/i.test(e.note.description || "") ? "q" : "") : "" };
                }).sort(function (a, b) { return a.at - b.at; });
                rows.forEach(function (r, i) { r.rank = String(i + 1); });
                var ours = c.sp.id === "soccer" && groups.length === 1 ? S.zones({ lkey: c.key }, rows.length) : [];
                if (ours.length) rows.forEach(function (r, i) { r.zone = ours[i] || ""; });
                return { title: groups.length > 1 ? group(g.name) : "", cols: cols.map(function (x) { return x[0]; }), rows: rows };
            }).filter(function (g) { return g.rows.length; });
        });
    }
    function from365(c) {
        return S.table365({ league: c.lg, lkey: c.key, sport: c.sp.id, home: { id: "" }, away: { id: "" }, state: "pre", every: true }).then(function (d) {
            return ((d && d.every) || []).map(function (t) {
                var cols = [["P", "gp"], ["W", "w"], ["D", "d"], ["L", "l"], ["GD", "gd"], ["Pts", "pts"]].filter(function (x) { return t.rows.some(function (r) { return r[x[1]] !== ""; }); });
                return { title: d.every.length > 1 ? group(t.title.split(" · ").slice(1).join(" · ")) : "", cols: cols.map(function (x) { return x[0]; }),
                         rows: t.rows.map(function (r, i) { return { rank: r.rank, id: r.id, team: r.team, logo: r.logo, v: cols.map(function (x) { return r[x[1]]; }), zone: (t.zones || [])[i] || "" }; }) };
            }).filter(function (t) { return t.rows.length; });
        });
    }
    // the players: { goals: [..], assists: [..] } of { rank, name, team, id, logo, games, n }
    function players(c) {
        return once("players " + c.key, function () {
            return S.json(S.api + c.key + "/statistics", { timeout: 15000 }).then(function (j) {
                var out = { goals: [], assists: [] };
                (j.stats || []).forEach(function (s) {
                    var to = s.name === "goalsLeaders" ? out.goals : s.name === "assistsLeaders" ? out.assists : null, last = null, rank = 0;
                    if (!to) return;
                    (s.leaders || []).forEach(function (x, i) {
                        var a = x.athlete || {}, t = a.team || {}, g = (a.statistics || []).filter(function (y) { return y.name === "appearances"; })[0], n = Math.round(+x.value || 0);
                        if (!a.displayName || !n) return;
                        if (n !== last) { rank = i + 1; last = n; }
                        to.push({ rank: String(rank), name: a.displayName, team: t.displayName || t.name || "", id: String(t.id || ""), logo: (t.logos && t.logos[0] && t.logos[0].href) || "", games: g ? String(g.displayValue) : "", n: String(n) });
                    });
                });
                return out;
            });
        });
    }

    /* ---------- the page ---------- */
    var PAGES = [["table", function () { return T("Table"); }], ["goals", function () { return T("Top Scorers"); }], ["assists", function () { return T("Top Assists"); }]];
    function pic(u) { return u ? "<i style='background-image:" + esc(S.bg(u, 60)) + "'></i>" : ""; }
    function fav(c, id) { return !!id && S.fav({ id: id }, c.sp.id); }
    function tableHtml(c, list) {
        var used = {};
        return list.map(function (g) {
            return "<div class='mtb'>" + (g.title ? "<div class='mtb__title'>" + esc(g.title) + "</div>" : "") + "<div class='mtb__row mtb__row--head'><b>#</b><span>" + esc(T("Team")) + "</span>" +
                g.cols.map(function (k, i) { return "<em" + (i === g.cols.length - 1 ? " class='mtb__pts'" : "") + ">" + esc(word(k)) + "</em>"; }).join("") + "</div>" +
                g.rows.map(function (r) {
                    if (r.zone) used[r.zone] = 1;
                    return "<div class='mtb__row" + (fav(c, r.id) ? " is-team" : "") + "'><b" + (r.zone ? " class='mtb__z mtb__z--" + r.zone + "'" : "") + ">" + esc(r.rank) + "</b><span>" + pic(r.logo) + "<bdi>" + esc(S.shown({ name: r.team }, true)) + "</bdi></span>" +
                        r.v.map(function (v, i) { return "<em" + (i === r.v.length - 1 ? " class='mtb__pts'" : "") + ">" + esc(v) + "</em>"; }).join("") + "</div>";
                }).join("") + "</div>";
        }).join("") + "<div class='mtb__legend'>" + Object.keys(S.zoneText).filter(function (z) { return used[z]; }).map(function (z) { return "<span><i class='mtb__z--" + z + "'></i>" + esc(T(S.zoneText[z])) + "</span>"; }).join("") + "</div>";
    }
    function playersHtml(c, list, goals) {
        return "<div class='mtb mtb--men'><div class='mtb__row mtb__row--head'><b>#</b><span>" + esc(T("sport|Player")) + "</span><em>" + esc(T("P")) + "</em><em class='mtb__pts'>" + esc(goals ? T("Goals") : T("Assists")) + "</em></div>" +
            list.map(function (p) {
                return "<div class='mtb__row" + (fav(c, p.id) ? " is-team" : "") + "'><b>" + esc(p.rank) + "</b><span>" + pic(p.logo) + "<u class='stab__n'><bdi>" + esc(p.name) + "</bdi><small><bdi>" + esc(S.shown({ name: p.team }, true)) + "</bdi></small></u></span><em>" + esc(p.games) + "</em><em class='mtb__pts'>" + esc(p.n) + "</em></div>";
            }).join("") + "</div>";
    }
    function open() {
        if (page) return;
        var at = byKey(TV.load("tableComp", "")) || first(), tab = "table", tok = 0, y = 0, tiles = [];
        var root = el("div", "cup stab" + (TV.NATIVE ? " nat-y" : "")), inn = el("div", "cup__in"), head = el("div", "cup__head stab__head"), bar = el("div", "cup__chips stab__bar"), body = el("div", "stab__body"), nav;
        root.id = "stab";
        inn.appendChild(head); inn.appendChild(bar); inn.appendChild(body); root.appendChild(inn);
        if (!TV.NATIVE) root.appendChild(el("div", "cup__fade"));
        document.body.appendChild(root);
        function move(to) {
            var max = Math.max(0, inn.offsetHeight - root.clientHeight), was = y;
            y = Math.max(0, Math.min(max, to));
            if (!TV.NATIVE) inn.style.transform = "translateY(" + (-y) + "px)"; else if (!to) root.scrollTop = 0;
            return y !== was;
        }
        // where the page is now: a wheel or a finger moved it (js/touch.js)
        function now() { var m = /translateY\((-?[\d.]+)px/.exec(inn.style.transform || ""); return m ? Math.max(0, -m[1]) : y; }
        function close() { if (!page) return; page = null; tok++; TV.popNav(nav); if (root.parentNode) root.parentNode.removeChild(root); S.back(); }
        function pages() { return at.sp.id === "soccer" && !S.is365(at.lg) ? PAGES : PAGES.slice(0, 1); }
        function drawBar(keep) {
            var logo = S.logo(at.key);
            head.innerHTML = (logo ? "<i class='stab__logo' style='background-image:" + esc(S.bg(logo, 160)) + "'></i>" : "") + "<div><h1>" + esc(T(at.lg[1])) + "</h1><p>" + esc(at.sp.id === "soccer" ? T(at.lg[3] || "Standings") : T(at.sp.label)) + "</p></div>";
            bar.innerHTML = "";
            tiles = [el("div", "chip stab__pick", TV.icon("list", 26) + "&nbsp;" + esc(T("Change Competition")))];
            if (pages().length > 1) pages().forEach(function (p, i) { tiles.push(el("div", "chip" + (p[0] === tab ? " is-current" : "") + (i ? "" : " stab__gap"), esc(p[1]()))); });
            tiles.forEach(function (t) { bar.appendChild(t); });
            nav.setTiles(tiles, keep === undefined ? Math.min(1, tiles.length - 1) : keep);
        }
        function show(t) {
            if (t === tab) return;
            tab = t;
            tiles.forEach(function (e, i) { if (i) e.classList.toggle("is-current", pages()[i - 1][0] === tab); });
            draw();
        }
        function draw() {
            var my = ++tok, c = at, k = tab, wait = setTimeout(function () { if (my === tok) body.innerHTML = "<div class='match__note is-spin'>" + TV.spinner(64) + "</div>"; }, 150);
            function put(h) { if (my !== tok) return; clearTimeout(wait); body.innerHTML = h || "<div class='cup__none'>" + esc(k === "table" ? T("No table for this competition right now.") : T("Nobody has scored in this competition yet.")) + "</div>"; }
            move(0);
            (k === "table" ? tables(c).then(function (l) { put(l.length ? tableHtml(c, l) : ""); }) : players(c).then(function (p) { put(p[k].length ? playersHtml(c, p[k], k === "goals") : ""); }))
                .then(null, function () { put("<div class='cup__none'>" + esc(T("ESPN doesn't answer right now. Try again in a moment.")) + "</div>"); });
        }
        function choose(c) { at = c; TV.save("tableComp", c.key); if (!pages().some(function (p) { return p[0] === tab; })) tab = "table"; drawBar(0); draw(); }
        // the list: yours, each with its country or its sport; the last line, all of them
        function pick(all) {
            var items = [];
            each(function (sp, lg, id) {
                if (!all && !S.follows(sp, lg)) return;
                items.push({ label: T(lg[1]), sub: sp.id === "soccer" ? T(lg[3] || "") : T(sp.label), check: id === at.key, focus: id === at.key, run: function () { choose({ sp: sp, lg: lg, key: id }); } });
            });
            if (!all) items.push({ label: T("All Competitions"), icon: "list", run: function () { pick(true); } });
            TV.menu(T("Change Competition"), items);
        }
        nav = new TV.Nav({
            onBack: close,
            onSelect: function (i) { TV.sound.select(); if (!i) pick(false); else show(pages()[i - 1][0]); },
            // the remote: the page follows the focus; a mouse passing over does nothing
            onFocus: function (i) { if (i && page && !TV.DESKTOP && !TV.TOUCH && !TV.WEB) show(pages()[i - 1][0]); },
            onEdge: function (dir) {
                if (dir !== "up" && dir !== "down") return false;
                y = now();
                if (!move(y + (dir === "down" ? 1 : -1) * Math.round(root.clientHeight * 0.4))) return false;
                TV.sound.tick();
                return true;
            }
        });
        nav.backPress = close;
        TV.pushNav(nav);
        drawBar();
        page = { close: close, draw: draw, at: function () { return at.key + " " + tab; }, choose: function (k) { var c = byKey(k); if (c) choose(c); return !!c; }, show: show };
        move(0); draw();
    }
    TV.sportsTable = { open: open, close: function () { if (page) page.close(); }, isOpen: function () { return !!page; } };
    TV.sportsTable.debug = function () { return page; };
})(window);
