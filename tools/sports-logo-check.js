"use strict";
var fs = require("fs"), vm = require("vm"), assert = require("assert");
var src = fs.readFileSync("app/js/epg.js", "utf8");
var start = src.indexOf("    function sportsLogoKeys("), end = src.indexOf("    function askLogos()", start);
assert.ok(start >= 0 && end > start);
var ctx = { nameHere: function (c) { return c.name; } };
vm.runInNewContext(src.slice(start, end), ctx);
function keys(name) { return ctx.sportsLogoKeys({ name: name }); }
assert.ok(keys("SPORTSNET+ 09").keys.indexOf("snplus9") >= 0);
assert.ok(keys("SN+ 9 HD").keys.indexOf("snplus09") >= 0);
assert.ok(keys("TSN+ 01").keys.indexOf("tsnplus1") >= 0);
assert.strictEqual(keys("SPORTSNET+ 100").fallback, "snplus10");
assert.strictEqual(keys("TSN+ 100").fallback, "tsnplus10");
assert.strictEqual(keys("TSN+ 101"), null);
assert.strictEqual(keys("Sportsnet One"), null);
console.log("Sports logo checks passed");
