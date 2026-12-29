/* ============================================================
   titles.js: (2.4.2) the movies and series of a playlist, kept small.
   Crash reports #152 to #307 (2.2.0 to 2.4.1): Samsung, LG and Android TVs
   closed APL TV with 200,000 to 1,270,000 titles, each a plain object of
   13 fields of about 420 bytes with its indexes (a Samsung page has some
   350 MB in all). A title here is the same object for the rest of the app
   (x.id, x.poster, x.title, x.rating, x.added… read as before), but holds
   only what can't be made again: its number, its name, its picture's file
   name (its folder kept once for the playlist), the place of its title in
   its name, its rating and date as small numbers. About 150 bytes.
     make = TV.titles.maker(srcId, "movies" | "series"); x = make(plain)
   Its id, poster, title, rating and added are read (and set) through the
   object's prototype; JSON.stringify gives the plain title (toJSON).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    var A0 = 1e9, SMI = 1073741823, MAXDIRS = 4000;

    /* "added", a time in seconds (1e9 to 2.07e9: 2001 to 2035) kept as a small integer (a negative one, which needs no
       box of its own); anything else as it is */
    function encA(a) { return typeof a !== "number" ? a : a % 1 === 0 && a >= A0 && a - A0 < SMI ? A0 - 1 - a : a < 0 ? [a] : a; }      // a date before 1970: as it is, in a box
    function decA(v) { return typeof v === "number" ? (v < 0 && v % 1 === 0 ? A0 - 1 - v : v) : Array.isArray(v) ? v[0] : v; }
    /* a rating with 3 decimals at most (6.47, 7.033) kept as an integer (thousandths); any other number as it is */
    function encR(r) {
        if (typeof r !== "number") return r;
        var s = Math.round(r * 1000);
        return s / 1000 === r && Math.abs(s) < SMI ? s : r;            // else kept as it is (never an integer then)
    }
    function decR(v) { return typeof v === "number" && v % 1 === 0 ? v / 1000 : v; }
    /* the title, where it is in the name ("FR - Avatar (2009)" -> "Avatar": its place and length, one integer), -1 for
       the name itself, else the text */
    function encT(name, t) {
        if (typeof t === "number") return [t];                         // never a number of its own (they mean a place)
        if (typeof t !== "string" || !t || typeof name !== "string") return t;
        if (t === name) return -1;
        var at = name.indexOf(t);
        return at >= 0 && t.length < 1024 && at < 1048576 ? at * 1024 + t.length : t;
    }
    /* A part of a text as a text of its own: a piece of a longer one keeps the whole one in memory (V8's sliced strings);
       read again it is made anew. Only for what is kept a long time. */
    function own(s) { return typeof s === "string" && s.length > 12 ? JSON.parse(JSON.stringify(s)) : s; }

    /* What a playlist's movies (or series) share: its id, its kind, the folders of its pictures */
    function Book(srcId, kind) {
        this.src = srcId;
        this.kind = kind === "series" ? "series" : "movie";
        this.srcp = srcId + "|";
        this.idp = srcId + (kind === "series" ? "|s" : "|m");
        this.dirs = [];
        this.dirIdx = {};
    }
    // a picture's address: its folder's place in dirs, and its file (-1 and the whole address when kept as it is)
    Book.prototype.dir = function (d) {
        var i = this.dirIdx[d];
        if (i !== undefined) return i;
        if (this.dirs.length >= MAXDIRS) return -1;      // a folder per picture: kept whole, no list of thousands of folders
        i = this.dirIdx[d] = this.dirs.length;
        this.dirs.push(own(d));
        return i;
    };

    function Movie(o, b) {
        this._b = b;
        this.sid = o.sid;
        this.name = o.name;
        this._t = encT(o.name, o.title);
        this.year = o.year;
        this.tmdb = o.tmdb;
        this._pd = -1; this._pf = o.poster;
        this.cat = o.cat;
        this._r = encR(o.rating);
        this._a = encA(o.added);
        this.ext = o.ext;
        this._i = undefined; this._vk = undefined; this._vs = null;
    }
    function Series(o, b) {
        this._b = b;
        this.seriesId = o.seriesId;
        this.name = o.name;
        this._t = encT(o.name, o.title);
        this.year = o.year;
        this._pd = -1; this._pf = o.poster;
        this.cat = o.cat;
        this._r = encR(o.rating);
        this._a = encA(o.added);
        this._bd = -1; this._bf = o.backdrop;
        this._i = undefined; this._vk = undefined; this._vs = null;
    }
    /* _i: what follows "<source>|" in its id when it isn't "m" (or "s") and its number; _vk: its name and year as
       js/data.js versionKey makes them, once asked; _vs: its versions (js/data.js groupVersions). Kept in the object
       itself: added later, each was a list of more fields (24 bytes and more a title) */
    // the fields a title may have besides these (kept as they are)
    var EXTRA = ["url", "eps", "srvDone", "_yp", "dur"];
    var MADE = { id: 1, src: 1, kind: 1, sid: 1, seriesId: 1, name: 1, title: 1, year: 1, tmdb: 1, poster: 1, cat: 1, rating: 1, added: 1, ext: 1, backdrop: 1, _hk: 1, _f: 1, _fn: 1, _fo: 1, _vi: 1 };

    function ownProp(o, k, v) { Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true }); }
    function pic(get, set) { return { get: get, set: set, enumerable: false, configurable: true }; }
    function rawTitle(x) { var t = x._t; return typeof t !== "number" ? (Array.isArray(t) ? t[0] : t) : t < 0 ? x.name : x.name.substr(Math.floor(t / 1024), t % 1024); }
    [Movie.prototype, Series.prototype].forEach(function (P) {
        var series = P === Series.prototype;
        Object.defineProperty(P, "versions", { get: function () { return this._vs; }, set: function (v) { this._vs = v; }, configurable: true });
        Object.defineProperty(P, "src", { get: function () { return this._b.src; }, set: function (v) { ownProp(this, "src", v); }, configurable: true });
        Object.defineProperty(P, "kind", { get: function () { return this._b.kind; }, set: function (v) { ownProp(this, "kind", v); }, configurable: true });
        Object.defineProperty(P, "id", {
            get: series ? function () { return this._i !== undefined ? this._b.srcp + this._i : this._b.idp + this.seriesId; }
                        : function () { return this._i !== undefined ? this._b.srcp + this._i : this._b.idp + this.sid; },
            set: function (v) { if (v !== this.id) ownProp(this, "id", v); }, configurable: true
        });
        Object.defineProperty(P, "title", {
            get: function () { var t = rawTitle(this); return TV.data && TV.data.tidyPortalTitle ? TV.data.tidyPortalTitle(this.src, t || this.name) : t; },
            set: function (v) { this._t = encT(this.name, v); }, configurable: true
        });
        Object.defineProperty(P, "rating", { get: function () { return decR(this._r); }, set: function (v) { this._r = encR(v); }, configurable: true });
        Object.defineProperty(P, "added", { get: function () { return decA(this._a); }, set: function (v) { this._a = encA(v); }, configurable: true });
        Object.defineProperty(P, "poster", pic(function () { var d = this._pd; return d < 0 ? this._pf : this._b.dirs[d] + this._pf; },
                                               function (v) { this._pd = -1; this._pf = v; }));
        if (series) Object.defineProperty(P, "backdrop", pic(function () { var d = this._bd; return d < 0 ? this._bf : this._b.dirs[d] + this._bf; },
                                                             function (v) { this._bd = -1; this._bf = v; }));
        // a plain copy, for JSON (a title written to the storage or sent somewhere is the same as before)
        P.toJSON = function () {
            var o = { id: this.id, src: this.src, kind: this.kind, name: this.name, title: rawTitle(this), year: this.year, poster: this.poster, cat: this.cat, rating: this.rating, added: this.added };
            if (series) { o.seriesId = this.seriesId; o.backdrop = this.backdrop; } else { o.sid = this.sid; o.tmdb = this.tmdb; o.ext = this.ext; }
            for (var k in this) if (Object.prototype.hasOwnProperty.call(this, k) && k.charAt(0) !== "_" && !(k in o)) o[k] = this[k];
            return o;
        };
    });

    /* A maker of one playlist's movies (kind "movies") or series ("series"): make(plain) gives the small title.
       make.pic(x, "poster", dirIndex, file): a picture given as its folder (from make.dir(folder)) and its file. */
    function maker(srcId, kind) {
        var b = new Book(srcId, kind), series = b.kind === "series", C = series ? Series : Movie;
        function split(x, f, v) {
            if (typeof v !== "string" || !v || v.length < 24) return;
            var k = v.lastIndexOf("/") + 1;
            if (k < 8 || k >= v.length) return;
            var d = b.dir(v.slice(0, k));
            if (d < 0) return;
            if (f === "poster") { x._pd = d; x._pf = own(v.slice(k)); } else { x._bd = d; x._bf = own(v.slice(k)); }
        }
        function make(o) {
            var x = new C(o, b), id = o.id, num = series ? o.seriesId : o.sid;
            split(x, "poster", o.poster);
            if (series) split(x, "backdrop", o.backdrop);
            if (id !== undefined && id !== b.idp + num) {
                id = String(id);
                if (id.indexOf(b.srcp) === 0) x._i = own(id.slice(b.srcp.length)); else ownProp(x, "id", id);
            }
            if (o.src !== undefined && o.src !== srcId) ownProp(x, "src", o.src);
            for (var i = 0; i < EXTRA.length; i++) { var v = o[EXTRA[i]]; if (v !== undefined) x[EXTRA[i]] = v; }
            if (series && o.tmdb !== undefined) x.tmdb = o.tmdb;
            if (!series && o.backdrop !== undefined) x.backdrop = o.backdrop;
            return x;
        }
        // a title made elsewhere (a Stalker portal's, an M3U's): every other field it has kept too
        make.any = function (o) {
            var x = make(o);
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k) && !MADE[k] && o[k] !== undefined && x[k] === undefined) x[k] = o[k];
            if (o.versions) x._vs = o.versions;
            return x;
        };
        make.book = b;
        make.dir = function (d) { return b.dir(d); };
        // a picture saved as its folder's place in the saved list's own folders (dirs) and its file
        make.pic = function (x, f, d, file) {
            if (f === "poster") { x._pd = d; x._pf = file; } else { x._bd = d; x._bf = file; }
        };
        return make;
    }
    function isSmall(x) { return x instanceof Movie || x instanceof Series; }

    /* ---------- a title by its id, without a text kept for each one ----------
       Each list of a playlist's titles (a catalog's movies or series) gets, the first time it is asked, a Map from its
       titles' numbers (the provider's own) to them: the ids themselves are not kept (36 bytes each). */
    // the key of a title in its list's Map: its number, or what follows "<source>|" in its id
    function canon(n) { return typeof n === "number" ? n : typeof n === "string" && /^[1-9]\d{0,8}$/.test(n) ? +n : n; }
    function keyOf(x) {
        if (isSmall(x) && x._i === undefined && !Object.prototype.hasOwnProperty.call(x, "id")) {
            var n = canon(x._b.kind === "series" ? x.seriesId : x.sid);
            return typeof n === "number" ? n : x._b.idp.slice(x._b.srcp.length) + n;
        }
        var id = String(x.id), bar = id.indexOf("|");
        return bar >= 0 ? id.slice(bar + 1) : id;
    }
    function indexOf(part) {
        if (part._ix && part._ix.n === part.items.length && part._ix.list === part.items) return part._ix.map;
        var map = new Map(), l = part.items;
        for (var i = 0; i < l.length; i++) map.set(keyOf(l[i]), l[i]);           // the last of the same id, as byId kept it
        try { Object.defineProperty(part, "_ix", { value: { map: map, n: l.length, list: l }, writable: true, configurable: true, enumerable: false }); } catch (e) { part._ix = { map: map, n: l.length, list: l }; }
        return map;
    }
    // id "<source>|m123": its title in that list
    function find(part, id) {
        if (!part || !part.items || id === undefined || id === null) return undefined;
        id = String(id);
        var bar = id.indexOf("|"), rest = bar >= 0 ? id.slice(bar + 1) : id, map = indexOf(part), x;
        var m = /^[a-z]([1-9]\d{0,8})$/.exec(rest);
        if (m) { x = map.get(+m[1]); if (x && x.id === id) return x; }
        x = map.get(rest);
        return x && x.id === id ? x : undefined;
    }
    /* The ids of a catalog's movies or series (merged: js/data.js rebuild): byId.get(id), byId.add(srcId, part) */
    function IdIndex() { this.parts = {}; this.n = 0; }
    IdIndex.prototype.add = function (srcId, part) { if (!this.parts[srcId]) this.n++; this.parts[srcId] = part; };
    IdIndex.prototype.get = function (id) {
        if (id === undefined || id === null) return undefined;
        id = String(id);
        var bar = id.indexOf("|"), p = bar > 0 ? this.parts[id.slice(0, bar)] : null;
        return p ? find(p, id) : undefined;
    };

    TV.titles = { rawTitle: rawTitle, maker: maker, isSmall: isSmall, own: own, find: find, IdIndex: IdIndex, keyOf: keyOf };
})(window);
