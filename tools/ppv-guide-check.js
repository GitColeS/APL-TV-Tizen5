/* Local checks for the supplemental PPV Events guide. No network required. */
"use strict";
var assert = require("assert"), fs = require("fs"), vm = require("vm");
function Parser() {}
Parser.prototype.parseFromString = function (html) {
    var rows = [], re = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, m;
    while ((m = re.exec(html))) {
        var cells = [], cr = /<td\b[^>]*>([\s\S]*?)<\/td>/gi, c;
        while ((c = cr.exec(m[1]))) cells.push({ textContent: c[1].replace(/<[^>]*>/g, "") });
        rows.push({ querySelectorAll: function () { return this.cells; }, cells: cells });
    }
    return { querySelectorAll: function () { return rows; } };
};
var win = { TV: {}, DOMParser: Parser };
vm.runInNewContext(fs.readFileSync("app/js/ppvguide.js", "utf8"), { window: win, Date: Date, isFinite: isFinite });
var g = win.TV.ppvGuide;
assert.strictEqual(g.slot({ num: 54000, raw: "TSN+ 1" }), 54000);
assert.strictEqual(g.slot({ num: 54099, raw: "TSN+ 100" }), 54099);
assert.strictEqual(g.slot({ num: 54121, raw: "Sportsnet+ 1" }), 54121);
assert.strictEqual(g.slot({ num: 54137, raw: "SN+ 17" }), 54137);
assert.strictEqual(g.slot({ num: 54220, raw: "Sportsnet+ 100" }), 54220);
assert.strictEqual(g.slot({ num: 54221, raw: "Sportsnet+ 101" }), 0);
assert.strictEqual(g.slot({ num: 54137, raw: "Sportsnet+ 16" }), 0);
assert.strictEqual(g.slot({ num: 54000, raw: "Other 1" }), 0);
assert.strictEqual(g.eastern("2026-12-29", "14:30:00"), Date.UTC(2026, 11, 29, 19, 30));
assert.strictEqual(g.eastern("2026-12-31", "22:30:00"), Date.UTC(2027, 0, 1, 3, 30));
assert.ok(isNaN(g.eastern("2026-02-30", "14:30:00")));
assert.ok(isNaN(g.eastern("2026-12-29", "25:00:00")));
var html = "<table><tbody><tr><td>54000</td><td>TSN+</td><td>Game @ Dec 29 02:30</td><td>2026-12-29</td><td>14:30:00</td></tr>" +
    "<tr><td>54137</td><td>SPORTSNET+</td><td>NBA</td><td>2026-12-29</td><td>22:30:00</td></tr>" +
    "<tr><td>54001</td><td>OTHER</td><td>Wrong</td><td>2026-12-29</td><td>14:30:00</td></tr></tbody></table>";
var parsed = g.parse(html), start = Date.UTC(2026, 11, 29, 19, 30);
assert.strictEqual(parsed["54000"][0][0], start);
assert.strictEqual(parsed["54000"][0][1], "Game");
assert.strictEqual(parsed["54001"], undefined);
assert.strictEqual(g.parse("<html>Error</html>"), null);
var next = g.build({ "54000": [[start + 3600000, "New"]] }, { "54000": [[start, "Old"]] }, start + 1800000);
assert.strictEqual(next["54000"][0][1], start + 3600000);
assert.strictEqual(next["54000"][1][1], start + 5 * 3600000);
var conflict = g.build({ "54000": [[start, "Feed A"], [start, "Feed B"], [start + 3600000, "Next"], [start + 3600000, "Next"]] }, {}, start);
assert.strictEqual(conflict["54000"].length, 1);
assert.strictEqual(conflict["54000"][0][2], "Next");
var merged = g.merge([[0, 100, "Provider", "plot"]], [[20, 60, "Schedule", ""]]);
assert.strictEqual(JSON.stringify(merged), JSON.stringify([[0, 20, "Provider", "plot"], [20, 60, "Schedule", ""], [60, 100, "Provider", "plot"]]));
console.log("PPV guide checks passed");
