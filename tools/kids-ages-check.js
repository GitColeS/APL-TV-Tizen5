/* node tools/kids-ages-check.js: (2.4, #135) a kids profile's films and series (app/js/meta.js kidPlan, kidMerge,
   certPick, certBadge), tried on TMDB's own ratings for France, the US, Germany and the UK (taken from TMDB on
   2026-12-20, a country missing when TMDB has none), with a TMDB "discover" played here: the same filters, 300 titles
   a list at most, as APL TV's server gives them. Hundreds of made-up titles with more votes fill the lists, so that a
   title found only because its list is short does not count. */
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "app", "js", "meta.js"), "utf8").split("\n");

// a declaration of meta.js at the top of its module ("    function x(" or "    var x ="), to the end of its braces
function grab(name) {
    const at = src.findIndex((l) => l.startsWith("    function " + name + "(") || l.startsWith("    var " + name + " ="));
    if (at < 0) throw new Error("no " + name + " in meta.js");
    let depth = 0, out = [];
    for (let i = at; i < src.length; i++) {
        out.push(src[i]);
        for (const ch of src[i].replace(/"(\\.|[^"\\])*"/g, "").replace(/'(\\.|[^'\\])*'/g, "")) { if (ch === "{" || ch === "[") depth++; else if (ch === "}" || ch === "]") depth--; }
        if (depth <= 0 && /[;}]\s*(\/\/.*)?$/.test(src[i])) break;
    }
    return out.join("\n");
}
let country = "FR";
const TV = { t: (s) => s };
const M = new Function("TV", "ageCountry", [
    "CERTS", "certsHere", "minAge", "certPick", "KID_YEARS", "yearsQs", "kidPlan", "kidMerge",
    "NEAR", "ANY", "rated", "inScale", "ageLabel", "esc0", "certBadge"
].map(grab).join("\n") + "\nreturn { CERTS: CERTS, certsHere: certsHere, certPick: certPick, kidPlan: kidPlan, kidMerge: kidMerge, certBadge: certBadge };")(TV, () => country);

// [TMDB id, kind, title, year, votes, popularity, genres, ratings per country]
const REAL = [
    [420809, "movie", "Maleficent: Mistress of Evil", 2019, 6725, 8.9, [10751, 14, 12], { DE: ["12"], FR: ["TP"], GB: ["PG"], US: ["PG"] }],
    [102651, "movie", "Maleficent", 2014, 14140, 10.8, [14, 12, 28, 10751, 10749], { DE: ["12", "6"], FR: ["TP"], GB: ["PG"], US: ["PG"] }],
    [10098, "movie", "The Kid", 1921, 2519, 4.3, [35, 18], { DE: ["0"], FR: ["TP"], GB: ["U"], US: ["NR"] }],
    [680, "movie", "Pulp Fiction", 1994, 31607, 35.6, [53, 80, 35], { DE: ["16"], FR: ["12"], GB: ["18"], US: ["R"] }],
    [862, "movie", "Toy Story", 1995, 21010, 26.7, [10751, 35, 16, 12], { DE: ["0"], FR: ["TP"], GB: ["PG"], US: ["G"] }],
    [155, "movie", "The Dark Knight", 2008, 37720, 54.7, [28, 53, 80], { DE: ["16"], FR: ["12"], GB: ["12", "12A"], US: ["PG-13"] }],
    [10494, "movie", "Perfect Blue", 1998, 3505, 13.8, [16, 53], { DE: ["16"], GB: ["18"], US: ["NR", "R"] }],
    [6538, "movie", "Charlie Wilson's War", 2007, 1785, 4.4, [35, 18, 36], { DE: ["12"], FR: ["TP"], GB: ["15"], US: ["R"] }],
    [176, "movie", "Saw", 2004, 10607, 12.3, [27, 9648, 80], { DE: ["18"], FR: ["16"], GB: ["18"], US: ["NC-17", "NR", "R"] }],
    [346648, "movie", "Paddington 2", 2017, 3035, 9.1, [12, 35, 10751], { DE: ["0"], FR: ["TP"], GB: ["PG"], US: ["PG"] }],
    [962, "movie", "The Gold Rush", 1925, 1958, 4.0, [12, 35, 18], { FR: ["TP"], GB: ["U"], US: ["NR"] }],
    [109445, "movie", "Frozen", 2013, 18209, 22.8, [16, 10751, 12, 14], { DE: ["0"], FR: ["TP"], GB: ["PG"], US: ["PG"] }],
    [293660, "movie", "Deadpool", 2016, 33851, 24.3, [28, 12, 35], { DE: ["16"], FR: ["16"], GB: ["15"], US: ["R"] }],
    [4607, "tv", "Lost", 2004, 5556, 112.3, [9648, 10759, 18], { DE: ["18", "16"], GB: ["15"], US: ["TV-14"], FR: ["NR", "10"] }],
    [82856, "tv", "The Mandalorian", 2019, 11480, 49.2, [10765, 10759], { US: ["TV-14"], FR: ["12"], DE: ["12"], GB: ["PG"] }],
    [1399, "tv", "Game of Thrones", 2011, 28373, 165.8, [10765, 18, 10759], { FR: ["16", "12"], US: ["TV-MA"], GB: ["18"], DE: ["16"] }],
    [80350, "tv", "New Amsterdam", 2018, 1140, 49.1, [18], { US: ["TV-14"], FR: ["10", "16"], DE: ["12"], GB: ["15"] }],
    [1063, "tv", "Samurai Champloo", 2004, 851, 18.9, [16, 10759, 35], { DE: ["16"], US: ["TV-MA"], GB: ["15"], FR: ["10"] }],
    [196454, "tv", "Queen Charlotte: A Bridgerton Story", 2023, 767, 7.5, [18], { US: ["TV-MA"], DE: ["12"], GB: ["15"], FR: ["12"] }],
    [95249, "tv", "Gossip Girl", 2021, 327, 10.3, [18, 9648], { US: ["TV-MA", "TV-14"], DE: ["16", "12"], FR: ["18", "10"] }],
    [1395, "tv", "Gossip Girl", 2007, 2400, 66.6, [18], { DE: ["12"], US: ["TV-14"], GB: ["15"], FR: ["10"] }],
    [82728, "tv", "Bluey", 2018, 772, 65.9, [16, 35, 10751, 10762], { US: ["TV-Y"], DE: ["0"], GB: ["U"] }],
    [50035, "tv", "Clarence", 2014, 360, 44.5, [16, 35], { US: ["TV-PG"], DE: ["6", "16"], FR: ["12", "16"] }],
    [1396, "tv", "Breaking Bad", 2008, 19355, 132.9, [18, 80], { DE: ["16"], GB: ["18"], US: ["TV-MA"], FR: ["16"] }],
    [66732, "tv", "Stranger Things", 2016, 22324, 101.7, [10759, 9648, 10765], { GB: ["15"], FR: ["16"], US: ["TV-14"], DE: ["16"] }],
    [387, "tv", "SpongeBob SquarePants", 1999, 3334, 28.4, [16, 35, 10751], { US: ["TV-Y7"], DE: ["6"], GB: ["U"], FR: ["TP"] }],
    [12225, "tv", "Peppa Pig", 2004, 777, 105.1, [16, 10762], { DE: ["0"], GB: ["U"], US: ["TV-Y", "TV-G"], FR: ["NR"] }]
].map((r) => ({ id: r[0], kind: r[1], t: r[2], y: r[3], n: r[4], pop: r[5], g: r[6], c: r[7] }));

// made-up family titles (2 a year before 1990, 9 after), for everyone everywhere: more votes than all the real ones, more
// popular than Maleficent: Mistress of Evil (not than Bluey or Peppa Pig, the most popular in TMDB's children's series)
const FILL = [];
for (const kind of ["movie", "tv"]) {
    for (let y = 1915; y <= 2026; y++) {
        for (let k = 0; k < (y < 1990 ? 2 : 9); k++) FILL.push({ id: 900000 + FILL.length, kind, t: "Filler " + FILL.length, y, n: 50000 + k, pop: 12 + k, g: kind === "tv" ? [35, 10762, 10751] : [35, 10751, 16], c: { FR: ["TP"], US: [kind === "tv" ? "TV-G" : "G"], DE: ["0"], GB: ["U"] } });
    }
}
const ALL = REAL.concat(FILL);

// TMDB's /discover/<kind>, played on ALL: what a list asks, at most 15 pages of 20
function discover(kind, filter, sort, pages) {
    const q = {};
    filter.split("&").forEach((kv) => { const i = kv.indexOf("="); if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
    const minVotes = kind === "movie" ? 80 : 30, dk = kind === "tv" ? "first_air_date" : "primary_release_date";
    const rows = ALL.filter((x) => {
        if (x.kind !== kind || x.n < minVotes) return false;
        if (q.certification_country) {
            const want = q.certification.split("|"), have = x.c[q.certification_country] || [];
            if (!have.some((v) => want.includes(v))) return false;
        }
        if (q.with_genres && !q.with_genres.split("|").some((g) => x.g.includes(+g))) return false;
        if (q.without_genres && q.without_genres.split("|").some((g) => x.g.includes(+g))) return false;
        if (q[dk + ".gte"] && x.y < parseInt(q[dk + ".gte"], 10)) return false;
        if (q[dk + ".lte"] && x.y > parseInt(q[dk + ".lte"], 10)) return false;
        return true;
    });
    rows.sort((a, b) => (sort === "popularity.desc" ? b.pop - a.pop : b.n - a.n));
    return rows.slice(0, (pages || 15) * 20).map((x) => ({ id: x.id, t: x.t, o: x.t, y: x.y, v: 7, n: x.n }));
}

// what meta.js asks for a profile (ageTitles and kidDeny, and the x:kids list), then what stays allowed
const KIDS_Q = { 7: { movie: "certification_country=US&certification=G&with_genres=10751|16", tv: "with_genres=10762&without_genres=80|27|10768" },
                 12: { movie: "certification_country=US&certification=G|PG&with_genres=10751|16|12", tv: "with_genres=10762|10751&without_genres=80|27|10768" },
                 15: { movie: "certification_country=US&certification=G|PG|PG-13&without_genres=27|53", tv: "certification_country=US&certification=TV-Y|TV-Y7|TV-G|TV-PG|TV-14&with_genres=10762|10751|16|10759&without_genres=80|27" } };
function profile(cc, age, kind, plan) {
    const here = M.certsHere(kind), pick = (c, a, above) => M.certPick(here[c] || [], c, a, above);
    const f = { mine: pick(cc, age), second: pick(cc === "US" ? "GB" : "US", age), over: pick(cc, age, true), usOver: cc === "US" ? "" : pick("US", age <= 7 ? 8 : 14, true) };
    const run = (p) => discover(kind, p.filter, p.sort, 15);
    const deny = [].concat(...M.kidPlan(kind, { over: f.over, usOver: f.usOver }).map(run));
    const allow = (plan || M.kidPlan)(kind, { mine: f.mine, second: f.second }).map(run);
    const ages = M.kidMerge(allow, deny), kids = M.kidMerge([discover(kind, KIDS_Q[age][kind], "popularity.desc", 8)], deny);
    const ok = new Set(), bad = new Set();
    ages.concat(kids).forEach((x) => (x.bad ? bad : ok).add(x.id));
    // a title marked "bad" comes before every allowed one (data.js gives it the catalog's copies of its name first)
    [ages, kids].forEach((l) => { let seenOk = false; l.forEach((x) => { if (!x.bad) seenOk = true; else if (seenOk) fail("a bad title after an allowed one"); }); });
    return { ok, bad };
}

let n = 0, bad = 0;
function fail(m) { bad++; console.log("FAIL " + m); }
function check(cc, age, kind, yes, no) {
    const r = profile(cc, age, kind), name = (id) => REAL.find((x) => x.id === id).t + " (" + id + ")";
    yes.forEach((id) => { n++; if (!r.ok.has(id)) fail(cc + " up to " + age + ": " + name(id) + " should be there"); });
    no.forEach((id) => { n++; if (r.ok.has(id)) fail(cc + " up to " + age + ": " + name(id) + " should be left out"); });
}

// France, 12 (#135): Maleficent: Mistress of Evil (Tous publics) was missing; series rated -16 or -18 were there
check("FR", 12, "movie", [420809, 102651, 10098, 862, 346648, 962, 109445, 155], [680, 6538, 10494, 176, 293660]);
check("FR", 12, "tv", [4607, 82856, 82728, 12225, 387, 1395], [1399, 80350, 1063, 196454, 95249, 1396, 66732, 50035]);
// France, 7 and 15
check("FR", 7, "movie", [862, 420809, 109445, 10098], [155, 680, 6538]);
check("FR", 7, "tv", [387, 82728, 12225], [4607, 82856, 1395, 1399]);
check("FR", 15, "tv", [4607, 82856, 1395], [66732, 1399, 95249, 1396]);
// United States, 12: The Kid and The Gold Rush are only "NR" there (the UK's U lets them in); PG-13 and TV-14 left out
check("US", 12, "movie", [10098, 962, 420809, 862], [155, 680, 10494, 176]);
check("US", 12, "tv", [82728, 387, 50035], [4607, 82856, 1399, 66732]);
// Germany, 12
check("DE", 12, "movie", [420809, 102651, 862, 10098], [155, 6538, 680]);
check("DE", 12, "tv", [82856, 82728], [4607, 95249, 196454, 50035]);

// before 2.4 (two lists of 300, the most voted and the most popular): Maleficent: Mistress of Evil was not there
n++;
const before = (kind, f) => [{ filter: f.mine, sort: "vote_count.desc" }, { filter: f.mine, sort: "popularity.desc" }];
if (profile("FR", 12, "movie", before).ok.has(420809)) fail("the made-up titles do not fill the lists: this check proves nothing");

// the age shown on a title (certBadge): The Kid, only "NR" in the US, is for all ages there (Canada's odd "R" was taken)
function badge(cc, c, kind) { country = cc; const one = {}; Object.keys(c).forEach((k) => { one[k] = c[k][0]; }); one._k = kind; return M.certBadge(one); }
n++; if (!/>G</.test(badge("US", { US: ["NR"], CA: ["R"], GB: ["U"], DE: ["0"], FR: ["TP"] }, "movie"))) fail("The Kid in the US: " + badge("US", { US: ["NR"], CA: ["R"], GB: ["U"], DE: ["0"], FR: ["TP"] }, "movie"));
n++; if (!/All Ages/.test(badge("FR", { FR: ["TP"], US: ["NR"] }, "movie"))) fail("The Kid in France");
n++; if (!/>-16</.test(badge("FR", { DE: ["16"], GB: ["18"], US: ["R"] }, "movie"))) fail("Perfect Blue in France (not rated there): " + badge("FR", { DE: ["16"], GB: ["18"], US: ["R"] }, "movie"));

console.log(bad ? bad + " of " + n + " checks failed" : "all " + n + " checks passed");
process.exit(bad ? 1 : 0);
