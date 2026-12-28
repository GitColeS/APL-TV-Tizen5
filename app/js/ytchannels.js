/* ============================================================
   ytchannels.js: (2.4.3, #128) YouTube channels of yours: found by
   their name among all of YouTube's, kept in APL TV (this profile's,
   js/core.js), shown as a row on Home and in Settings > YouTube
   Channels. No account and no addon needed. A channel's page: what it
   broadcasts live now, then its videos, the newest first; a video
   plays in APL TV's own YouTube player (js/sports.js TV.video, as the
   trailers and the match summaries do).
   YouTube's own public pages are read, as Sports does for a match's
   summary (js/sports.js ytSearch): its search kept to channels, a
   channel's Videos and Live pages; its public feed (the 15 latest)
   when a page can't be read. (3.0, #159) All its videos, 30 more each
   time the end of the row comes near. Nothing on a kids profile.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
    var ID = /^UC[\w-]{22}$/, VID = /^[\w-]{11}$/;

    function can() { return !(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()) && !!TV.video; }
    function mine() { var p = TV.pref("ytChannels"); return Array.isArray(p) ? p.filter(function (c) { return c && ID.test(c.id) && c.n; }) : []; }
    function has(id) { return mine().some(function (c) { return c.id === id; }); }
    function item(c) { return { id: "yt:" + c.id, ch: c.id, name: c.n, img: c.img || "", sub: c.sub || "" }; }
    function save(l) { TV.setPref("ytChannels", l); if (TV.homeRows && TV.homeRows.changed) TV.homeRows.changed(); }
    function add(it) { save(mine().concat([{ id: it.ch, n: it.name, img: it.img || "" }])); TV.toast(T("{name} is on Home", { name: it.name })); }
    function remove(it) { save(mine().filter(function (c) { return c.id !== it.ch; })); TV.toast(T("{name} removed", { name: it.name })); }

    /* ---------- YouTube's pages ---------- */
    // asked as a computer's browser: a phone's or a TV's gets a page without its data (js/sports.js ytSearch)
    function page(url) {
        if (!(TV.helper && TV.helper.sget)) return TV.fetchText(url, { timeout: 15000 });
        return TV.helper.sget(url, { "User-Agent": UA, "Accept-Language": TV.lang }, 15000).then(null, function (e) {
            TV.log("youtube: through the helper: " + (e && e.message) + "; direct");
            return TV.fetchText(url, { timeout: 15000 });
        });
    }
    function dataOf(html) {
        html = String(html || "");
        var i = html.indexOf("var ytInitialData = "), j = html.indexOf(";</script>", i);
        if (i < 0 || j < 0) return null;
        try { return JSON.parse(html.slice(i + 20, j)); } catch (e) { return null; }
    }
    // each object under o named so
    function each(o, name, fn, depth) {
        depth = depth || 0;
        if (!o || typeof o !== "object" || depth > 40) return;
        if (Array.isArray(o)) { for (var k = 0; k < o.length; k++) each(o[k], name, fn, depth + 1); return; }
        if (o[name]) { fn(o[name]); return; }
        for (var key in o) if (Object.prototype.hasOwnProperty.call(o, key)) each(o[key], name, fn, depth + 1);
    }
    function textOf(x) { return !x ? "" : x.simpleText || x.content || (x.runs || []).map(function (r) { return r.text; }).join(""); }
    function picture(u, w) { u = String(u || ""); if (u.indexOf("//") === 0) u = "https:" + u; return /^https:/.test(u) ? u.replace(/=s\d+-/, "=s" + (w || 240) + "-") : ""; }
    function region() { var p = TV.pref("ageRegion"), m = /[-_]([A-Za-z]{2})$/.exec(String(global.navigator && global.navigator.language || "")); return p && p !== "auto" ? p : m ? m[1].toUpperCase() : "US"; }

    function findChannels(q) {
        return page("https://www.youtube.com/results?search_query=" + encodeURIComponent(q) + "&sp=EgIQAg%253D%253D&hl=" + encodeURIComponent(TV.lang) + "&gl=" + region()).then(function (html) {
            var d = dataOf(html), out = [], seen = {};
            if (!d) throw new Error("no list in YouTube's page");
            each(d, "channelRenderer", function (c) {
                if (!ID.test(c.channelId || "") || seen[c.channelId]) return;
                seen[c.channelId] = 1;
                var th = c.thumbnail && c.thumbnail.thumbnails || [], subs = [textOf(c.videoCountText), textOf(c.subscriberCountText)].filter(function (s) { return s && s.charAt(0) !== "@"; })[0] || "";
                out.push({ id: "yt:" + c.channelId, ch: c.channelId, name: textOf(c.title), img: picture(th.length ? th[th.length - 1].url : ""), sub: subs });
            });
            return out.slice(0, 30);
        });
    }
    // the videos under o, as YouTube's pages of now write them
    function lockups(o, out) {
        each(o, "lockupViewModel", function (v) {
            if (!VID.test(v.contentId || "") || (v.contentType && !/VIDEO/.test(v.contentType))) return;
            var md = v.metadata && v.metadata.lockupMetadataViewModel || {}, parts = [], len = "", live = false, soon = false;
            each(md.metadata, "metadataParts", function (l) { l.forEach(function (p) { var s = textOf(p.text); if (s) parts.push(s); }); });
            each(v.contentImage, "thumbnailBadgeViewModel", function (b) { if (/LIVE/.test(b.badgeStyle || "")) live = true; else if (/^[\d:.]+$/.test(b.text || "")) len = b.text; else if (b.text) soon = true; });
            out.push({ id: v.contentId, title: textOf(md.title), sub: parts.slice(-1)[0] || "", len: len, live: live, soon: soon && !live });
        });
        return out;
    }
    /* (3.0, #159) The next 30 of a list: the word YouTube leaves at the end of a page ("" at the last one), sent back to it
       as its own site does. Only what a card shows is asked for (150 KB instead of 470). Through the helper: a browser may
       not send it (the web version keeps the first 30). */
    var FIELDS = "onResponseReceivedActions(appendContinuationItemsAction(continuationItems(richItemRenderer(content(lockupViewModel(contentId,contentType," +
        "metadata(lockupMetadataViewModel(title,metadata)),contentImage(thumbnailViewModel(overlays))))),continuationItemRenderer(continuationEndpoint(continuationCommand)))))";
    function nextOf(o) {
        var t = "";
        each(o, "continuationItemRenderer", function (c) { var q = c.continuationEndpoint && c.continuationEndpoint.continuationCommand; t = t || (q && q.token) || ""; });
        return t;
    }
    function canMore() { return !!(TV.HELPED && TV.helper && TV.helper.nvFetch && !TV.helper.WEB); }
    function nextPage(token, ver) {
        var body = { context: { client: { clientName: "WEB", clientVersion: ver, hl: TV.lang, gl: region() } }, continuation: token };
        return TV.helper.nvFetch({ url: "https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", method: "POST", t: 15000, body: JSON.stringify(body),
            headers: { "Content-Type": "application/json", "User-Agent": UA, "X-Goog-FieldMask": FIELDS } }).then(function (r) {
            if (!r || r.status !== 200) throw new Error("HTTP " + (r && r.status) + " for the next videos");
            var d = JSON.parse(r.body), out = lockups(d, []);
            out.next = nextOf(d); out.ver = ver;
            return out;
        });
    }
    /* A row's onEnd: list is the row's own (kept with what came, for the page drawn again); seen: the videos of both rows */
    function loader(list, from, seen) {
        if (!from || !from.next || !from.ver || !canMore()) return null;
        var next = from.next, busy = false, fails = 0, empty = 0;
        list.more = true;
        return function (strip) {
            if (busy || !next) return;
            busy = true;
            nextPage(next, from.ver).then(function (l) {
                var add = l.filter(function (v) { if (v.live || v.soon || seen[v.id]) return false; seen[v.id] = 1; return true; });
                empty = add.length ? 0 : empty + 1;
                next = empty < 3 ? l.next : ""; list.more = !!next; busy = false; fails = 0;
                strip.add(add, count(list, add.length));
                TV.log("youtube: " + add.length + " more videos" + (next ? "" : ", the last ones"));
                if (!add.length && next) strip.onEnd(strip);
            }).then(null, function (e) {
                TV.log("youtube: " + (e && e.message));
                if (++fails >= 3) { next = ""; list.more = false; strip.add([], count(list, 0)); }
                setTimeout(function () { busy = false; }, 4000);
            });
        };
    }
    function count(list, plus) { return (list.length + plus) + (list.more ? "+" : ""); }
    // a channel's page (Videos or Live): its videos in YouTube's order
    function tab(id, which) {
        return page("https://www.youtube.com/channel/" + id + "/" + which + "?hl=" + encodeURIComponent(TV.lang) + "&gl=" + region()).then(function (html) {
            var d = dataOf(html), out = [];
            if (!d) throw new Error("no videos in YouTube's page");
            // the tab asked for only: a channel without Live opens on its Home, other videos in it
            var tabs = [], on = null;
            each(d, "tabRenderer", function (t) { tabs.push(t); });
            tabs.forEach(function (t) { if (t.selected) on = t; });
            out.next = nextOf(on || d); out.ver = (/"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(html) || [])[1] || "";
            var url = on && on.endpoint && on.endpoint.commandMetadata && on.endpoint.commandMetadata.webCommandMetadata && on.endpoint.commandMetadata.webCommandMetadata.url || "";
            if (on && url && url.split("/").pop() !== which) { out.next = ""; return out; }
            lockups(on || d, out);
            each(on || d, "videoRenderer", function (v) {            // YouTube's page of before
                if (!VID.test(v.videoId || "")) return;
                var live = /BADGE_STYLE_TYPE_LIVE_NOW/.test(JSON.stringify(v.badges || [])) || /"LIVE"/.test(JSON.stringify(v.thumbnailOverlays || []));
                out.push({ id: v.videoId, title: textOf(v.title), sub: textOf(v.publishedTimeText), len: textOf(v.lengthText), live: live, soon: !!v.upcomingEventData });
            });
            return out;
        });
    }
    // YouTube's public feed: the 15 latest, without their length
    function feed(id) {
        return page("https://www.youtube.com/feeds/videos.xml?channel_id=" + id).then(function (xml) {
            var doc = new global.DOMParser().parseFromString(String(xml || ""), "text/xml"), out = [];
            [].slice.call(doc.getElementsByTagName("entry")).forEach(function (e) {
                function t(n) { var x = e.getElementsByTagName(n)[0]; return x ? x.textContent : ""; }
                var v = t("yt:videoId"), at = Date.parse(t("published"));
                if (VID.test(v)) out.push({ id: v, title: t("title"), sub: at ? new Date(at).toLocaleDateString(TV.locale) : "", len: "" });
            });
            return out;
        });
    }
    function videosOf(id) {
        function none(e) { TV.log("youtube: " + (e && e.message)); return null; }
        return Promise.all([tab(id, "videos").then(null, none), tab(id, "streams").then(null, none)]).then(function (r) {
            var live = (r[1] || []).filter(function (v) { return v.live; }), seen = {}, list = [];
            // its past broadcasts count too: a news channel has little else
            (r[0] || []).concat(r[0] && r[0].length ? [] : (r[1] || [])).forEach(function (v) { if (!v.live && !v.soon && !seen[v.id]) { seen[v.id] = 1; list.push(v); } });
            var past = r[0] && r[0].length ? (r[1] || []).filter(function (v) { return !v.live && !v.soon && !seen[v.id]; }) : [];
            past.forEach(function (v) { seen[v.id] = 1; });
            if (live.length || list.length || past.length) return { live: live, list: list, past: past,
                moreList: loader(list, r[0] && r[0].length ? r[0] : r[1], seen), morePast: past.length ? loader(past, r[1], seen) : null };
            return feed(id).then(function (l) { return { live: [], list: l, past: [] }; });
        });
    }

    /* ---------- on the screen ---------- */
    function card(it) {
        var c = el("div", "pcard pcard--yt"), ph = el("div", "pcard__photo", esc(String(it.name || "?").charAt(0).toUpperCase()));
        c.appendChild(ph);
        c.appendChild(el("div", "pcard__name", esc(it.name)));
        if (it.sub) c.appendChild(el("div", "pcard__role", esc(it.sub)));
        c._item = it;
        c._art = function () {
            if (!it.img || c._asked) return;
            c._asked = true;
            var im = new global.Image();
            im.onload = function () { ph.textContent = ""; ph.style.backgroundImage = TV.cssUrl(it.img); };
            im.src = it.img;
        };
        return c;
    }
    function videoCard(v) {
        var c = TV.card.wide({ id: "ytv:" + v.id, title: v.title }, { title: v.title, sub: [v.len, v.sub].filter(Boolean).join("  ·  "), image: "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg" });
        c.classList.add("card--yt");
        if (v.live) c.firstChild.appendChild(el("div", "card__live", "<span class='badge badge--live'>" + esc(T("LIVE")) + "</span>"));
        return c;
    }
    function failed(e, back) {
        TV.log("youtube: " + ((e && e.message) || e));
        TV.toast(T("YouTube did not answer. Try again in a moment."), true);
        if (back) back();
    }
    /* A channel's page. back: the page it was opened from (your channels, a search), or none (Home) */
    var turn = 0;
    function openChannel(it, back) {
        var my = ++turn;
        function draw(r, keep) {
            var mineNow = has(it.ch), rows = [];
            if (r) {
                if (r.live.length) rows.push({ title: T("Live Now"), items: r.live, height: 300, make: videoCard });
                if (r.list.length) rows.push({ title: r.moreList ? T("Videos") : T("Latest Videos"), sub: count(r.list, 0), items: r.list, height: 300, make: videoCard, onEnd: r.moreList });
                if (r.past.length) rows.push({ title: T("Past Broadcasts"), sub: count(r.past, 0), items: r.past, height: 300, make: videoCard, onEnd: r.morePast });
            }
            TV.person.page({ key: it.id, keep: keep, title: it.name, meta: it.sub ? "YouTube  ·  " + it.sub : "YouTube", pic: picture(it.img, 480), round: true,
                buttons: [{ label: mineNow ? T("Remove from Home") : T("Add to Home"), icon: mineNow ? "check" : "plus", run: function () { if (has(it.ch)) remove(it); else add(it); draw(r, true); } }],
                rows: rows, empty: r ? T("This channel has no videos to show.") : T("Asking YouTube…"), onButtons: !mineNow, onBack: back || null,
                onOk: function (v) { play(v, it); return true; } });
        }
        draw(null);
        videosOf(it.ch).then(function (r) {
            if (my !== turn || !TV.person.isOpen() || TV.person.key() !== it.id) return;
            TV.log("youtube: " + it.ch + ": " + r.live.length + " live, " + r.list.length + " videos, " + r.past.length + " past broadcasts");
            draw(r, true);
        }, function (e) { if (my === turn && TV.person.isOpen() && TV.person.key() === it.id) { TV.person.close(); failed(e, back); } });
    }
    function play(v, it) { TV.log("youtube: video " + v.id); TV.video.play({ id: v.id, title: v.title, channel: it.name, live: !!v.live, hint: T("OK pause · ◀ ▶ 10 s · Back to the list") }); }

    function search(q, back) {
        if (!q) {
            TV.prompt({ title: T("Search for a YouTube Channel"), value: "", placeholder: T("The channel's name"), onDone: function (v) { v = String(v || "").trim(); if (v) search(v, back); } });
            return;
        }
        TV.toast(T("Asking YouTube…"));
        findChannels(q).then(function (list) {
            if (!list.length) { TV.toast(T("No YouTube channel with this name."), true); return; }
            results(q, list, back);
        }, function (e) { failed(e); });
    }
    function results(q, list, back) {
        turn++;
        TV.person.page({ key: "yt?" + q, title: "\u201c" + q + "\u201d", meta: T("YouTube Channels"), noPic: true, buttons: [{ label: T("Search for a Channel"), icon: "search", run: function () { search("", back); } }],
            rows: rowsOf(list, T("Channels")), onButtons: false, onBack: back || null, onOk: function (it) { openChannel(it, function () { results(q, list, back); }); return true; } });
    }
    // round pictures, 24 a row at most
    function rowsOf(list, title) { return list.length ? [{ title: title, sub: String(list.length), items: list, height: 300, make: card }] : []; }
    /* Settings > YouTube Channels: yours, and the search */
    function open() {
        if (!can()) return;
        turn++;
        TV.person.page({ key: "yt", title: T("YouTube Channels"), meta: T("The channels you add are also a row on Home."), noPic: true,
            buttons: [{ label: T("Search for a Channel"), icon: "search", run: function () { search("", open); } }],
            rows: rowsOf(mine().map(item), T("Your Channels")), empty: T("None yet: search for a channel by its name, then Add to Home."), onButtons: !mine().length, onBack: null,
            onOk: function (it) { openChannel(it, open); return true; } });
    }
    // OK held on one of Home's: moved, or taken off
    function menu(it, after) {
        var l = mine(), i = -1;
        l.forEach(function (c, k) { if (c.id === it.ch) i = k; });
        if (i < 0) return;
        function move(d) { var x = l.splice(i, 1)[0]; l.splice(i + d, 0, x); save(l); if (after) after(); }
        TV.menu(it.name, [
            i > 0 ? { label: T("Move Left"), run: function () { move(-1); } } : null,
            i < l.length - 1 ? { label: T("Move Right"), run: function () { move(1); } } : null,
            { label: T("Remove from Home"), icon: "trash", danger: true, run: function () { remove(it); if (after) after(); } }
        ].filter(Boolean));
    }

    TV.ytChannels = { can: can, mine: function () { return can() ? mine().map(item) : []; }, card: card, open: open, channel: openChannel, search: search, menu: menu };
})(window);
