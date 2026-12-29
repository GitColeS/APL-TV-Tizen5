"use strict";
var fs = require("fs"), vm = require("vm"), assert = require("assert");
var src = fs.readFileSync("app/js/epg.js", "utf8");
var start = src.indexOf("    function sportsLogoKeys("), end = src.indexOf("    function askLogos()", start);
assert.ok(start >= 0 && end > start);
var channels = {
    a: { id: "a", src: "one", cname: "SN+ 9" },
    b: { id: "b", src: "two", cname: "SPORTSNET+ 09" },
    c: { id: "c", src: "one", cname: "SPORTSNET+ 09" },
    d: { id: "d", src: "one", cname: "SN+ 10" },
    e: { id: "e", src: "one", cname: "TSN+ 09" }
}, prefs = { a: "https://example.org/good9.png" }, cat = {};
var ctx = { TV: { pref: function () { return prefs; }, data: {
    catalog: function () { return cat; }, channel: function (id) { return channels[id]; }
} } };
vm.runInNewContext(src.slice(start, end), ctx);
assert.ok(ctx.sportsLogoKeys(channels.b).keys.indexOf("snplus9") >= 0);
assert.ok(ctx.sportsLogoKeys(channels.e).keys.indexOf("tsnplus9") >= 0);
assert.strictEqual(ctx.chosenSportsLogo(channels.c), prefs.a);
assert.strictEqual(ctx.chosenSportsLogo(channels.b), prefs.a);
assert.strictEqual(ctx.chosenSportsLogo(channels.d), "");
assert.strictEqual(ctx.chosenSportsLogo(channels.e), "");
assert.strictEqual(ctx.chosenSportsLogo(channels.a), "");
prefs = { a: "https://example.org/good9.png", b: "https://example.org/other9.png" };
assert.strictEqual(ctx.chosenSportsLogo(channels.c), prefs.a);
assert.strictEqual(ctx.chosenSportsLogo({ id: "f", src: "three", cname: "SN+ 9" }), "");
assert.strictEqual(ctx.sportsLogoKeys({ cname: "SN+ 101" }), null);
console.log("Sports logo checks passed");
