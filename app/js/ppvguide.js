/* Supplemental guide for the numbered TSN+ and Sportsnet+ channels listed at ppvevents.ca.
   The site supplies starts only. The end of each listing is an estimate. */
(function (global) {
    "use strict";
    var TV = global.TV, URL = "https://ppvevents.ca/", EVERY = 30 * 60000, CAP = 4 * 3600000;
    var rows = {}, at = 0, started = false, busy = false, timer = null;

    function family(n) {
        if (n >= 54000 && n <= 54099) return "TSN+";
        if (n >= 54121 && n <= 54220) return "SPORTSNET+";
        return "";
    }
    /* Numbers are provider-specific. Require the channel's own numbered name as well. */
    function slot(ch) {
        if (!ch) return 0;
        var n = +ch.num, f = family(n);
        if (!f) return 0;
        var name = String(ch.raw || ch.name || ""), m = f === "TSN+" ?
            /\btsn\s*(?:\+|plus)\s*0*(\d{1,3})\b/i.exec(name) :
            /\b(?:sportsnet|sn)\s*(?:\+|plus)\s*0*(\d{1,3})\b/i.exec(name);
        return m && +m[1] >= 1 && +m[1] <= 100 && n === (f === "TSN+" ? 54000 : 54121) + +m[1] - 1 ? n : 0;
    }
    /* The start date/time columns are Eastern Standard Time (UTC-05:00).
       Validate the calendar date rather than letting Date roll invalid dates forward. */
    function eastern(date, time) {
        var d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date), t = /^(\d\d):(\d\d):(\d\d)$/.exec(time);
        if (!d || !t) return NaN;
        var y = +d[1], mo = +d[2], day = +d[3], h = +t[1], min = +t[2], sec = +t[3];
        if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || day < 1 || h > 23 || min > 59 || sec > 59) return NaN;
        var local = new Date(Date.UTC(y, mo - 1, day, h, min, sec));
        if (local.getUTCMonth() !== mo - 1 || local.getUTCDate() !== day) return NaN;
        return +local + 5 * 3600000;
    }
    function parse(html) {
        if (typeof html !== "string" || html.length > 2000000) return null;
        var doc = new global.DOMParser().parseFromString(html, "text/html");
        var trs = doc.querySelectorAll("#datatables tbody tr"), out = {}, count = 0;
        for (var i = 0; i < trs.length && i < 5000; i++) {
            var cells = trs[i].querySelectorAll("td");
            if (cells.length !== 5) continue;
            function cell(k) { return String(cells[k].textContent || "").trim(); }
            var num = cell(0), f = cell(1).toUpperCase(), title = cell(2), start = eastern(cell(3), cell(4));
            if (!/^\d{5}$/.test(num) || !family(+num) || family(+num) !== f || !title || title.length > 400 || !isFinite(start)) continue;
            title = title.replace(/\s+@\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{1,2}:\d\d(?:\s*[AP]M)?\s*$/i, "").trim();
            if (!title) continue;
            (out[num] = out[num] || []).push([start, title]); count++;
        }
        return count ? out : null; // Never replace a good copy with a changed/error page.
    }
    function build(next, old, now) {
        var out = {}, min = now - CAP, max = now + 48 * 3600000;
        Object.keys(next).forEach(function (n) {
            var a = next[n].filter(function (p) { return p[0] >= min && p[0] <= max; });
            /* Keep an earlier ongoing programme until a new listing starts. */
            (old[n] || []).forEach(function (p) {
                if (p[0] >= min && p[0] <= now && !a.some(function (q) { return q[0] === p[0]; })) a.push(p);
            });
            a.sort(function (x, y) { return x[0] - y[0]; });
            var unique = [];
            /* A number can be reused for different broadcasts at the same start. Keep the
               boundary, but leave that interval to the provider's guide rather than guessing. */
            a.forEach(function (p) {
                var last = unique[unique.length - 1];
                if (!last || last[0] !== p[0]) unique.push([p[0], p[1]]);
                else if (last[1] && last[1].toLowerCase() !== p[1].toLowerCase()) last[1] = "";
            });
            var list = [];
            for (var i = 0; i < unique.length; i++) {
                var p = unique[i], end = Math.min(p[0] + CAP, i + 1 < unique.length ? unique[i + 1][0] : Infinity);
                if (p[1] && end > min) list.push([p[0], end, p[1], ""]);
            }
            if (list.length) out[n] = list;
        });
        return out;
    }
    function merge(base, supplement) {
        var out = [];
        (base || []).forEach(function (p) {
            var pieces = [p];
            supplement.forEach(function (q) {
                var next = [];
                pieces.forEach(function (r) {
                    if (r[1] <= q[0] || r[0] >= q[1]) { next.push(r); return; }
                    if (r[0] < q[0]) { var a = r.slice(); a[1] = q[0]; next.push(a); }
                    if (r[1] > q[1]) { var b = r.slice(); b[0] = q[1]; next.push(b); }
                });
                pieces = next;
            });
            out = out.concat(pieces);
        });
        return out.concat(supplement).sort(function (a, b) { return a[0] - b[0]; });
    }
    function restore() {
        if (started) return;
        started = true;
        var saved = null;
        try { saved = JSON.parse(global.localStorage.getItem("apltv.ppvGuide.v1")); } catch (e) {}
        if (saved && saved.rows && isFinite(saved.at) && Date.now() - saved.at >= 0 && Date.now() - saved.at < 48 * 3600000) {
            rows = saved.rows; at = saved.at;
        }
    }
    function get(ch) { restore(); var n = slot(ch); return n && rows[n] || null; }
    function refresh() {
        if (TV.pref("tvGuide") === false) return;
        var cat = TV.data.catalog();
        if (!cat || !cat.live || !cat.live.chans.some(slot)) return;
        restore();
        clearTimeout(timer);
        timer = setTimeout(refresh, Math.max(60000, EVERY - (Date.now() - at)));
        if (busy || Date.now() - at < EVERY) return;
        busy = true;
        TV.fetchText(URL, { timeout: 20000 }).then(function (html) {
            var parsed = parse(html);
            if (!parsed) throw new Error("no matching schedule rows");
            var old = {};
            Object.keys(rows).forEach(function (n) {
                old[n] = rows[n].map(function (p) { return [p[0], p[2]]; });
            });
            var next = build(parsed, old, Date.now());
            if (!Object.keys(next).length) throw new Error("no current schedule rows");
            rows = next; at = Date.now();
            /* This cache is disposable. Never evict a saved library to make room for it. */
            try { global.localStorage.setItem("apltv.ppvGuide.v1", JSON.stringify({ at: at, rows: rows })); } catch (e) {}
            TV.log("PPV Events guide: " + Object.keys(rows).length + " numbered channels");
            if (TV.epg) TV.epg.touch();
        }).catch(function (e) { TV.log("PPV Events guide unavailable: " + e.message); }).then(function () {
            busy = false;
            clearTimeout(timer); timer = setTimeout(refresh, EVERY);
        });
    }
    TV.ppvGuide = { refresh: refresh, get: get, slot: slot, eastern: eastern, parse: parse, build: build, merge: merge };
})(window);
