/* ============================================================
   clock.js (2.4.9, Reddit): the time APL TV shows, right even when the
   TV gives its web apps a wrong one.
   Some Samsung TVs give their apps another time zone than their own
   clock (an hour off, the minutes right; Plex's clock is wrong on them
   too): the clock, the guide, Tonight, the days were all an hour off.
   What happens at a moment (a program, a match, a reminder) never was:
   only how it is written.
   Loaded first, before anything reads the time. Nothing is touched on a
   TV whose time is right. ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV = global.TV || {};
    var D0 = global.Date, P = D0.prototype, own = {}, S = 0, on = false, how = "", zone = "", seen = "";
    ["getTimezoneOffset", "getTime", "setTime"].forEach(function (k) { own[k] = P[k]; });

    // minutes east of UTC: as the web engine writes the time now
    function engineOff(t) { return -own.getTimezoneOffset.call(new D0(t)); }
    // the same for a zone by its name ("America/New_York"), by the engine's own table; null when it doesn't know it
    function zoneOff(z, t) {
        try {
            var m = new global.Intl.DateTimeFormat("en-US", { timeZone: z, hour12: false, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
                .format(new D0(t)).match(/\d+/g).map(Number);
            return Math.round((D0.UTC(m[2], m[0] - 1, m[1], m[3] % 24, m[4], m[5]) - t) / 900000) * 15;
        } catch (e) { return null; }
    }
    /* Samsung: the TV's own clock (tizen.time) next to the engine's. Its time is used only when it holds together: a real
       zone ("Region/City": never UTC, what a TV answers when it doesn't know), and either the engine agrees on that zone's
       time (it was simply using another zone), or both name the same zone and differ by an hour or two (its summer time) */
    function fromTv(t) {
        var tz = global.tizen && global.tizen.time, d, z, off, js = engineOff(t), mine = "";
        if (!tz || !tz.getCurrentDateTime || !tz.getLocalTimezone) return null;
        try {
            d = tz.getCurrentDateTime(); z = String(tz.getLocalTimezone() || "");
            off = Math.round((D0.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - t) / 900000) * 15;
        } catch (e) { return null; }
        if (isNaN(off) || Math.abs(off) > 14 * 60) return null;
        try { mine = global.Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
        var real = /^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(z) && !/^Etc\//.test(z), same = z === mine;
        var sure = off !== js && real && (same ? Math.abs(off - js) <= 120 : zoneOff(z, t) === off);
        seen = "the engine UTC" + sign(js) + ", the TV UTC" + sign(off) + (same ? ", the same zone" : ", another zone") + (off === js ? "" : sure ? ": the TV's used" : ": not sure, the engine's kept");
        return sure ? { shift: off - js, zone: z } : { shift: 0, zone: "" };
    }
    function sign(m) { var a = Math.abs(m); return (m < 0 ? "-" : "+") + Math.floor(a / 60) + (a % 60 ? ":" + (a % 60) : ""); }
    // chosen by hand (Settings > Display > Clock), in minutes: this screen's, read before js/core.js is there
    function byHand() {
        try { var p = JSON.parse(global.localStorage.getItem("apltv.prefs") || "{}") || {}; return typeof p.clockShift === "number" && Math.abs(p.clockShift) <= 14 * 60 ? p.clockShift : null; } catch (e) { return null; }
    }
    function work() {
        var h = byHand(), a = fromTv(D0.now());
        zone = h === null && a ? a.zone : "";
        how = h !== null ? "hand" : a && a.shift ? "tv" : "";
        S = h !== null ? h : a ? a.shift : 0;
        if (S && !on) install();
    }

    /* The page's Date, moved by S minutes: every page keeps writing the time as before */
    function moved(d) { return new D0(own.getTime.call(d) + S * 60000); }
    // a date written without its zone is a local one; "2026-12-21" alone is UTC, as the engines read it
    function isLocal(s) { return !/^\s*[+-]?\d{4,6}(-\d\d){0,2}\s*$/.test(s) && !/(Z|GMT|UTC|[+-]\d\d:?\d\d)\s*(\([^)]*\))?\s*$/i.test(s); }
    function read(s) { return D0.parse(s) - (isLocal(String(s)) ? S * 60000 : 0); }
    function install() {
        on = true;
        ["getFullYear", "getYear", "getMonth", "getDate", "getDay", "getHours", "getMinutes", "toString", "toDateString", "toTimeString"].forEach(function (k) {
            var f = P[k]; if (f) P[k] = function () { return f.call(moved(this)); };
        });
        ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].forEach(function (k) {
            var f = P[k]; P[k] = function (l, o) { return f.call(o && o.timeZone ? this : moved(this), l, o); };
        });
        ["setFullYear", "setYear", "setMonth", "setDate", "setHours", "setMinutes"].forEach(function (k) {
            var f = P[k]; if (f) P[k] = function () { var m = moved(this); f.apply(m, arguments); return own.setTime.call(this, own.getTime.call(m) - S * 60000); };
        });
        P.getTimezoneOffset = function () { return own.getTimezoneOffset.call(moved(this)) - S; };
        function Local(y, mo, d, h, mi, s, ms) {
            var n = arguments.length;
            if (!(this instanceof Local)) return new D0().toString();
            if (!n) return new D0();
            if (n === 1) return new D0(typeof y === "string" ? read(y) : y);
            return new D0(new D0(y, mo, d === undefined ? 1 : d, h || 0, mi || 0, s || 0, ms || 0).getTime() - S * 60000);
        }
        Local.prototype = P;
        Local.now = function () { return D0.now(); };
        Local.UTC = D0.UTC;
        Local.parse = read;
        P.constructor = Local;
        global.Date = Local;
    }

    try { work(); } catch (e) { S = 0; }
    // summer time, or a TV awake again days later: looked at again (its answer costs nothing)
    if (global.document && global.document.addEventListener) global.document.addEventListener("visibilitychange", function () { if (!global.document.hidden) try { work(); } catch (e) {} });

    TV.clock = {
        shift: function () { return S; },
        how: function () { return how; },              // "": as the engine says, "tv": the TV's own clock, "hand": yours
        zone: function () { return zone; },            // the TV's zone when it is not the engine's
        said: function () { return seen; },
        work: work,
        // the time it would be with that shift, null: automatic (Settings)
        at: function (min) { var a = min === null ? fromTv(D0.now()) : null, m = min === null ? (a ? a.shift : 0) : min; return new D0(D0.now() + (m - S) * 60000); }
    };
})(window);
