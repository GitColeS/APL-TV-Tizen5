/* ============================================================
   ownfind.js (3.1, Supporter, #200): WHAT YOUR CHANNELS ARE MADE OF, beside a genre, a universe or a series
   (js/ownchannels.js makes the programme, js/ownedit.js is the page where you make them):
   - titles you chose, kept as short texts (its number, name, year, TMDB number), found again by their name when a playlist
     gives them other numbers;
   - an actor or a director: what TMDB says they made (js/meta.js person, kept on the screen), found in your playlists;
   - (3.2) the topics of a channel of documentaries (nature, history, space…), the ones you choose and how often;
   - ready themes (stand-up, reality, cooking, sports) and seasons (Christmas, Halloween…): the playlist's own categories by
     their words in nine languages, the titles' names, and one TMDB list each (js/meta.js SPECIAL, kept a week).
   Everything here answers at once: the titles, or null while they are being found (onReady is told when they are). The names
   are read in slices of 8 ms, never while you press keys: 100,000 titles never hold the page. What was found before stays
   until the new answer is there: a channel you are watching never empties when a playlist is refreshed.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, S = TV.smart;
    var CAP = 1500, SLICE = 8, MOST = 300;

    /* ---------- the words ----------
       w: whole words of the Latin alphabet (| between them); o: other alphabets, found anywhere */
    var L = "a-z0-9\\u00df-\\u024f";
    function W(w, o) { return new RegExp("(?:^|[^" + L + "])(?:" + w + ")(?![" + L + "])" + (o ? "|" + o : ""), "i"); }
    var DOC = W("docus?|docu[- ]?s[eé]ries?|documenta\\w*|dokus?|dokument\\w*|belgesel\\w*", "وثائق|纪录|紀錄|记录");
    var SPORT = W("sports?|sportivi?|deportes?|deportiv\\w*|esportes?|spor", "رياض|体育|體育");
    var HORROR = W("horror|horreur|[eé]pouvante|terror|grusel|orrore|korku|slasher", "رعب|恐怖");
    /* cat: a category's name; name: a title's name; doc: only in a category of documentaries; k: movies, series or both;
       ids: TMDB's lists (js/meta.js SPECIAL, or a TMDB genre) */
    var THEMES = {
        standup: { n: "Stand-Up", k: "ms", ids: { movies: ["x:standup"] },
            cat: W("stand[- ]?up|one[- ]?(?:wo)?man[- ]?shows?|spectacles?|humoristes?|humoristas?|kabarett?\\w*|mon[oó]logos?|comedy specials?|tek ki[sş]ilik", "ستاند|脱口秀|脫口秀|单口喜剧|單口喜劇"),
            name: W("stand[- ]?up|one[- ](?:wo)?man[- ]show", "脱口秀|脫口秀") },
        reality: { n: "Reality and Game Shows", k: "s", ids: { series: ["x:reality"] },
            cat: W("reality\\w*|realities|(?:t[eé]l[eé][- ]?)?r[eé]alit[eé]|telerrealidad|game[- ]?shows?|quiz\\w*|spielshows?|jeux? (?:tv|t[eé]l[eé]\\w*)|divertissements?|concursos?|giochi a premi|teleturniej\\w*|yar[iı][sş]ma\\w*", "تلفزيون الواقع|مسابقات|真人秀|综艺|綜藝") },
        cooking: { n: "Cooking", k: "s", ids: { series: ["x:cooking"] },
            cat: W("cooking|kitchen|cuisines?|kochen|koch\\w*|k[uü]chen?|cocina\\w*|cucina|kuchnia|kulinar\\w*|gotowanie|culin[aá]ri\\w*|cozinha|yemek|mutfak", "طبخ|مطبخ|طهي|美食|烹|厨艺|廚藝"),
            name: W("cooking|bake[- ]?off|baking|master ?chef\\w*|top chef|chef'?s table|kitchen nightmares|hell'?s kitchen|(?:en|la) cuisine|p[aâ]tissiers?|das perfekte dinner|kochen|cocina|cucina|cuochi|gotowanie|kuchenn\\w*|cozinha|yemekteyiz|mutfak\\w*", "شيف|طبخ|مطبخ|美食|厨神|廚神") },
        sportdoc: { n: "Sports Documentaries", k: "ms", ids: { movies: ["x:sportdoc"], series: ["x:sportdoc"] },
            cat: { test: function (s) { return DOC.test(s) && SPORT.test(s); } }, doc: true,
            name: W("sports?|football|soccer|f[uú]tbol|fu[sß]ball|calcio|pi[lł]ka|futebol|basket\\w*|nba|nfl|tennis|tenis|boxing|boxe|boxen|boxeo|boks|ufc|mma|formula ?(?:1|one)|formule 1|formel 1|f1|motogp|cycling|cyclisme|tour de france|olymp\\w*|olimp\\w*|rugby|surf\\w*|marathon|wrestling|champions?", "رياض|كرة القدم|足球|篮球|籃球|奥运|奧運") },
        soccerdoc: { n: "Soccer Documentaries", k: "ms", ids: { movies: ["x:soccerdoc"], series: ["x:soccerdoc"] }, doc: true,
            name: W("soccer|football|f[uú]tbol|fu[sß]ball|calcio|pi[lł]ka|pi[lł]karsk\\w*|futebol|fifa|uefa|world cup|coupe du monde|premier league|champions league|real madrid|bar[cç]a|barcelona|juventus|manchester|liverpool|messi|ronaldo|maradona|pel[eé]|mbapp[eé]|zidane|beckham|neymar", "كرة القدم|كأس العالم|足球|世界杯|世界盃") }
    };
    /* from, to: [month, day], both included; a season may go over the new year */
    var SEASONS = {
        christmas: { n: "Christmas", from: [12, 1], to: [1, 6], k: "ms", ids: { movies: ["x:xmasfeel"] }, not: HORROR,
            cat: W("christmas|x-?mas|no[eë]l|weihnacht\\w*|navidad\\w*|navide[nñ]\\w*|natale|natal|natalizi\\w*|[sś]wi[aą]teczn\\w*|y[iı]lba[sş][iı]", "عيد الميلاد|كريسماس|圣诞|聖誕"),
            name: W("christmas|x-?mas|no[eë]l|weihnacht\\w*|navidad\\w*|navide[nñ]\\w*|natale|natal|natalizi\\w*|[sś]wi[aą]teczn\\w*|[sś]wi[eę]ty miko[lł]aj|gwiazdk\\w*|wigili\\w*|y[iı]lba[sş][iı]|santa clause?|grinch|scrooge|nutcracker|casse[- ]noisettes?|nussknacker|schiaccianoci|cascanueces|polar express|p[oô]le express|home alone|jingle", "عيد الميلاد|كريسماس|بابا نويل|圣诞|聖誕") },
        halloween: { n: "Halloween", from: [10, 15], to: [11, 1], k: "m", ids: { movies: ["x:halloween", 27] }, kids: ["x:halloween"], kidsNot: HORROR,
            cat: HORROR, kidsCat: W("hallowe'?en", "هالوين|هالويين|万圣|萬聖"),
            name: W("hallowe'?en|hocus pocus|trick '?r'? treat|cad[iı]lar bayram[iı]", "هالوين|هالويين|万圣|萬聖") },
        valentine: { n: "Valentine's Week", from: [2, 8], to: [2, 14], k: "m", ids: { movies: [10749] }, not: HORROR,
            cat: W("romances?|romanti\\w*|rom[aâ]ntic\\w*|amour|liebes\\w*|sentimental\\w*|a[sş]k", "رومانس|爱情|愛情"),
            name: W("valentine'?s day|(?:saint|st)[- ]valentin|san valent[ií]n|san valentino|valentinstag|walentynki|dia dos namorados|sevgililer g[uü]n[uü]", "عيد الحب|情人节|情人節") },
        earth: { n: "Earth Week", from: [4, 20], to: [4, 26], k: "ms", ids: { movies: ["x:naturedoc"], series: ["x:naturedoc"] }, doc: true,
            cat: W("nature|wildlife|naturaleza|przyroda|natureza|do[gğ]a belgesel\\w*", "الطبيعة|大自然"),
            name: W("planet|earth|oceans?|wild\\w*|nature|animals?|forests?|jungle|safari|serengeti|plan[eè]te|terre|oc[eé]ans?|animaux|for[eê]ts?|sauvages?|natur|erde|tiere|wildnis|naturaleza|planeta|tierra|animales|selva|salvaje|natura|pianeta|terra|animali|selvagg\\w*|przyroda|ziemi\\w*|zwierz\\w*|natureza|animais|do[gğ]a|gezegen\\w*|hayvan\\w*|vah[sş]i", "الأرض|الارض|كوكب|الحيوان|地球|动物|動物|自然") }
    };
    /* (3.2, #200) the topics of a channel of documentaries: a category of documentaries that says the topic, a title of one of
       them that says it, and TMDB's list. The order is the menu's; first: the order in which a title of two topics finds its own
       (Cosmos is about space before it is about science) */
    var TOPICS = {
        wild: { n: "Wildlife and Nature", first: 2, alone: SEASONS.earth.cat, name: SEASONS.earth.name },
        society: { n: "Society and Current Affairs", first: 6,
            name: W("polit\\w*|soci[eé]t\\w*|societ[aà]|sociedade?|gesellschaft\\w*|spo[lł]ecz\\w*|toplum\\w*|social\\w*|current affairs|investigat\\w*|reportages?|reportajes?|reporta[zż]\\w*|enqu[eê]tes?|envoy[eé] sp[eé]cial|zone interdite|[eé]conom\\w*|ekonom\\w*|wirtschaft\\w*|elections?|d[eé]mocra\\w*|demokra\\w*|corrup\\w*|refugees?|r[eé]fugi[eé]s?|migrants?|immigra\\w*|climat\\w*|klima\\w*|iklim|pandemi\\w*|covid|journalis\\w*|racis\\w*", "سياس|مجتمع|اقتصاد|تحقيق|社会|社會|政治|经济|經濟") },
        crime: { n: "True Crime", first: 3, alone: W("true[- ]?crimes?"),
            name: W("crimes?|criminal\\w*|criminel\\w*|murder\\w*|killers?|homicid\\w*|cold cases?|forensic\\w*|kidnap\\w*|mafia|cartels?|gangs?|narcos?|heists?|scam\\w*|swindler|faites entrer l'accus[eé]|meurtr\\w*|tueurs?|verbrechen|m[oö]rder\\w*|mord|mordf[aä]lle|cr[ií]men\\w*|asesin\\w*|delitt[oi]|omicidi\\w*|assassin\\w*|zbrodni\\w*|morderc\\w*|cinayet\\w*|seri katil\\w*", "جريمة|جرائم|قاتل|犯罪|谋杀|謀殺|凶手|兇手") },
        history: { n: "World History", first: 5,
            name: W("histor\\w*|hist[oó]ri\\w*|histoires?|geschichte\\w*|storia|tarih\\w*|ww ?(?:1|2|i|ii)|world war\\w*|guerres?|\\w*krieg\\w*|guerra\\w*|wojn\\w*|sava[sş]\\w*|nazis?|hitler|holocaust\\w*|shoah|d-day|ancient|empires?|pharaohs?|pharaons?|egypt\\w*|[eé]gypte\\w*|[aä]gypten|vikings?|pyramid\\w*|medieval|middle ages|moyen[- ][aâ]ge|mittelalter|civili[sz]\\w*|archa?eolog\\w*|arch[eé]olog\\w*|imp[eé]rio|imperio|impero|osmanl[iı]\\w*|imparatorlu\\w*|napol[eé]on\\w*|r[eé]volution\\w*", "تاريخ|الحرب|حضار|历史|歷史|战争|戰爭|二战|二戰|帝国|帝國|古代") },
        science: { n: "Science and Technology", first: 4,
            name: W("scien\\w*|scienz\\w*|cien[ct]\\w*|ci[eê]ncia\\w*|technolog\\w*|tecnolog\\w*|teknoloji\\w*|tech|technik\\w*|engineer\\w*|invent\\w*|robots?|artificial intelligence|intelligence artificielle|k[uü]nstliche intelligenz|inteligencia artificial|sztuczna inteligencja|yapay zeka|physi(?:cs|que|k)|mathemati\\w*|quantum|how it'?s made|mega ?structures?|machines?|brain|cerveau|gehirn|cerebro|cervello|beyin|dna|adn|wissenschaft\\w*|erfindung\\w*|nauk\\w*|wynalaz\\w*|bilim\\w*", "العلم|علوم|تكنولوجيا|الذكاء الاصطناعي|科学|科學|科技|人工智能|人工智慧|机器|機器") },
        space: { n: "Space and Astronomy", first: 1,
            name: W("space|cosm(?:os|ic)|cosmique|kosm\\w*|universe?|galax\\w*|planets|plan[eè]tes|mars|moon|solar system|nasa|apollo|hubble|astrono\\w*|astronaut\\w*|espace|lune|weltraum\\w*|weltall\\w*|universum|mond|planeten|espacio|universo|planetas|luna|spazio|pianeti|wszech[sś]wiat\\w*|ksi[eę][zż]yc\\w*|planety|espa[cç]o|lua|uzay\\w*|evren\\w*|gezegenler\\w*", "الفضاء|الكون|宇宙|太空|行星|月球") },
        people: { n: "People and Biographies", first: 7,
            name: W("biogra\\w*|biyografi\\w*|portraits?|life of|life and|la vie d\\w*|das leben|la vida de|la vita di|[zż]ycie|a vida de|hayat[ıi]\\w*|legend\\w*|l[eé]gendes?|leyendas?|leggend\\w*|lendas?|efsane\\w*", "سيرة|حياة|传记|傳記|人物|传奇|傳奇") },
        sport: { n: "Sports", first: 0, rule: "sportdoc" },
        // what you did not choose, once in a while
        other: { n: "Something Else Now and Then", first: 9, k: "ms", cat: DOC, ids: { movies: [99], series: [99] } }
    };
    Object.keys(TOPICS).forEach(function (id) {
        var t = TOPICS[id];
        if (!t.name) return;
        t.k = "ms"; t.doc = true; t.ids = { movies: ["x:doc" + id], series: ["x:doc" + id] };
        t.cat = { test: function (s) { return (DOC.test(s) && t.name.test(s)) || (!!t.alone && t.alone.test(s)); } };
    });
    function ruleOf(id) { return THEMES[id] || SEASONS[id] || (id.indexOf("d:") === 0 && TOPICS[id.slice(2)]) || null; }

    /* ---------- the seasons ---------- */
    // a day of the season, by its date here
    function inSeason(id, ms) {
        var s = SEASONS[id], d = new Date(ms), n = (d.getMonth() + 1) * 100 + d.getDate(), a, b;
        if (!s) return false;
        a = s.from[0] * 100 + s.from[1]; b = s.to[0] * 100 + s.to[1];
        return a <= b ? n >= a && n <= b : n >= a || n <= b;
    }
    // "December 1 to January 6", in the language of the screen
    function dates(id) {
        var s = SEASONS[id];
        // French says the first of a month "1er", which the browser does not write
        function say(p) { var t = new Date(2027, p[0] - 1, p[1]).toLocaleDateString(TV.locale, { day: "numeric", month: "long" }); return TV.lang === "fr" ? t.replace(/^1 /, "1er ") : t; }
        return T("{from} to {to}", { from: say(s.from), to: say(s.to) });
    }

    /* ---------- one version of each title ----------
       The same movie in several categories and languages: the one Play takes (js/data.js rankVersions), your language's
       copies first; the other languages' only when there is nothing else. The order never depends on when a list came. */
    function tidy(list) {
        var by = {}, keys = [], mine = [], rest = [];
        list.forEach(function (x) {
            if (!x || x.virtual) return;
            var k = S.fold(x.title || x.name) + ":" + (x.year || "");
            if (!by[k]) { by[k] = []; keys.push(k); }
            if (by[k].indexOf(x) < 0) by[k].push(x);
        });
        keys.forEach(function (k) { var x = D.rankVersions(by[k])[0]; (D.foreign(x) ? rest : mine).push(x); });
        var out = mine.length >= 12 ? mine : mine.concat(rest);
        return out.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    }
    // at most CAP of a long category, taken evenly
    function some(a, max) {
        if (a.length <= max) return a;
        var out = [], step = a.length / max;
        for (var i = 0; i < max; i++) out.push(a[Math.floor(i * step)]);
        return out;
    }

    /* ---------- finding themes and seasons ---------- */
    var told = [], now = null;             // now: what is known of the catalog in use
    function tell() { told.forEach(function (f) { try { f(); } catch (e) {} }); }
    function known() {
        var m = D.catalog(), kid = TV.profiles && TV.profiles.isKid() ? "k" + TV.profiles.kidAge() : "";
        // (a refresh that brought the same movies and series keeps their lists: js/data.js)
        if (now && now.m && m && now.m !== m && now.m.movies === m.movies && now.m.series === m.series) now.m = m;
        if (!now || now.m !== m || now.kid !== kid) now = { m: m, kid: kid, got: {}, asked: {}, who: {}, picks: {}, lists: [], was: now && now.kid === kid ? older(now) : { got: {}, who: {}, picks: {} } };
        return now;
    }
    // what was found in the catalog before this one (its titles only: never the whole old catalog kept in memory)
    function older(n) {
        var o = { got: {}, who: {}, picks: {} };
        ["got", "who", "picks"].forEach(function (w) { [n.was[w], n[w]].forEach(function (from) { for (var k in from) o[w][k] = from[k]; }); });
        n.m = null;
        return o;
    }
    function before(n, what, id) { return n.was[what][id] || null; }
    var todo = [], timer = null, working = false;
    /* { m: [movies], s: [series] } of a theme or a season, null while they are looked for */
    function titles(id) {
        var n = known();
        if (!n.m || !ruleOf(id)) return null;
        if (n.got[id]) return n.got[id];
        if (!n.asked[id]) {
            n.asked[id] = 1; todo.push(id);
            if (!timer && !working) { timer = 1; TV.calm(work, 400); }
        }
        return before(n, "got", id);
    }
    function work() {
        timer = null;
        var n = known(), cat = n.m, ids = todo, t0 = Date.now(), res = {}, spent = 0;
        todo = [];
        ids = ids.filter(function (id) { return !n.got[id]; });
        if (!cat || !ids.length) return;
        working = true; if (n.off === undefined) n.off = shut();
        var kid = !!n.kid, adult = TV.pref("showAdult");
        ids.forEach(function (id) {
            var r = ruleOf(id), out = res[id] = { movies: [], series: [] };
            ["movies", "series"].forEach(function (kind) {
                if (r.k.indexOf(kind.charAt(0)) < 0 || !cat[kind]) return;
                var re = kid && r.kidsCat ? r.kidsCat : r.cat, hits = [];
                if (re) cat[kind].cats.forEach(function (c) {
                    // (a kids profile's movie categories are all shut: its titles are looked at one by one, js/data.js isHidden)
                    if ((c.off && !kid) || (c.adult && !adult) || !re.test((c.name || "") + " " + (c.raw || ""))) return;
                    hits.push(cat[kind].byCat[c.id] || []);
                });
                var all = hits.length ? Array.prototype.concat.apply([], hits) : [];
                out[kind] = some(all, CAP);
            });
        });
        names(n, ids, res, function (ms) {
            spent = ms;
            lists(ids, res, kid, function () {
                if (now !== n) { ids.forEach(function (id) { if (now) now.asked[id] = 0; }); working = false; if (todo.length) work(); else tell(); return; }
                // one theme at a time, the page drawn between two
                var i = 0;
                (function next() {
                    if (i < ids.length && now === n) { sort(ids[i++]); setTimeout(next, 0); return; }
                    working = false;
                    if (now === n) {
                        n.was.got = {};
                        TV.log("your channels: " + ids.map(function (id) { return id + " " + n.got[id].m.length + "+" + n.got[id].s.length; }).join(", ") + " (names read in " + spent + " ms, all in " + (Date.now() - t0) + " ms)");
                    }
                    tell();
                    if (todo.length) work();
                })();
                function sort(id) {
                    var r = ruleOf(id), no = kid && r.kidsNot || r.not;
                    function clean(l) { return no ? l.filter(function (x) { var c = D.catOf(x); return !no.test((c.name || "") + " " + (c.raw || "")); }) : l; }
                    n.got[id] = { m: tidy(clean(res[id].movies)), s: tidy(clean(res[id].series)) };
                    (n.late || (n.late = {}))[id] = lateOf(id);
                }
            });
        });
    }
    /* the titles with a theme's words in their name, in one pass for all of them, a slice at a time */
    function names(n, ids, res, done) {
        var jobs = [], j = 0, i = 0, spent = 0, docs = {};
        ["movies", "series"].forEach(function (kind) {
            var l = ids.filter(function (id) { var r = ruleOf(id); return r.name && r.k.indexOf(kind.charAt(0)) >= 0; });
            if (l.length && n.m[kind]) jobs.push({ kind: kind, items: n.m[kind].items, ids: l, any: new RegExp(l.map(function (id) { return ruleOf(id).name.source; }).join("|"), "i") });
        });
        function doc(x) { var c = D.catOf(x), k = c.id || ""; if (docs[k] === undefined) docs[k] = DOC.test((c.name || "") + " " + (c.raw || "")); return docs[k]; }
        (function slice() {
            if (now !== n) { done(spent); return; }
            if (Date.now() - (TV.keyAt || 0) < 300) { setTimeout(slice, 200); return; }
            var t = Date.now();
            while (j < jobs.length) {
                var job = jobs[j], items = job.items, x, s;
                for (; i < items.length; i++) {
                    if ((i & 63) === 63 && Date.now() - t >= SLICE) { spent += Date.now() - t; i++; one(job, items[i - 1]); setTimeout(slice, 0); return; }
                    x = items[i]; one(job, x);
                }
                j++; i = 0;
            }
            spent += Date.now() - t;
            done(spent);
        })();
        function one(job, x) {
            var s = x.name || x.title || "";
            if (!job.any.test(s)) return;
            for (var q = 0; q < job.ids.length; q++) {
                var id = job.ids[q], r = ruleOf(id), l = res[id][job.kind];
                if (r.name.test(s) && (!r.doc || doc(x)) && l.length < CAP * 2) l.push(x);
            }
        }
    }
    /* TMDB's list of each theme (300 titles at most, kept a week by js/meta.js), found in the catalog; without a connection,
       or after 12 seconds, what the words found is enough */
    function lists(ids, res, kid, done) {
        var asks = [], over = false, t;
        function end() { if (!over) { over = true; clearTimeout(t); done(); } }
        if (TV.meta && TV.meta.enabled()) ids.forEach(function (id) {
            var r = ruleOf(id), l = kid && r.kids ? { movies: r.kids } : r.ids || {};
            ["movies", "series"].forEach(function (kind) {
                (l[kind] || []).forEach(function (gid) {
                    asks.push(D.genreItems(kind, gid, true).then(function (found) { if (!over) (found || []).forEach(function (x) { res[id][kind].push(x); }); }, function () {}));
                });
            });
        });
        if (!asks.length) { setTimeout(end, 0); return; }
        t = setTimeout(end, 12000);
        Promise.all(asks).then(end, end);
    }
    /* (3.2) a list that TMDB did not give the first time (js/data.js askAgain) is there now: its themes are found again, the
       titles found before staying on meanwhile */
    function lateOf(id) {
        var r = ruleOf(id), l = now && now.kid && r.kids ? { movies: r.kids } : r.ids || {}, c = 0;
        for (var k in l) l[k].forEach(function (g) { if (D.listLate(k, g)) c++; });
        return c;
    }
    function fuller() {
        var n = now, c = 0;
        for (var id in n && n.late) if (n.got[id] && lateOf(id) < n.late[id]) { n.was.got[id] = n.got[id]; delete n.got[id]; n.asked[id] = 0; c++; }
        if (c) tell();
    }

    /* ---------- (3.2, #200) a channel of documentaries: tp { wild: 1, space: 2 (more often), other: 1 } ----------
       { m, s, all } and its lanes: the titles of each topic apart, each title in one of them only, so that a topic of 20 titles
       has its share of the day beside one of 400 (js/ownchannels.js makeDay2). null while they are looked for */
    function docs(tp) {
        var ids = Object.keys(TOPICS).filter(function (id) { return tp && tp[id] > 0; }).sort(function (a, b) { return TOPICS[a].first - TOPICS[b].first; });
        var n = known(), parts = ids.map(function (id) { return titles(TOPICS[id].rule || "d:" + id); }), key = ids.map(function (id) { return id + tp[id]; }).join(), was = n.docs && n.docs[key], seen = {}, r;
        if (parts.some(function (p) { return !p; })) return null;
        if (was && was.parts.every(function (p, i) { return p === parts[i]; })) return was.r;
        function mine(l) { return l.filter(function (x) { var k = x.kind + S.fold(x.title || x.name) + ":" + (x.year || ""); return seen[k] ? false : (seen[k] = 1); }); }
        r = { m: [], s: [], lanes: parts.map(function (p, i) { return { w: ids[i] === "other" ? 0.4 : tp[ids[i]] > 1 ? 3 : 1, m: mine(p.m), s: mine(p.s) }; }) };
        r.lanes.forEach(function (l) { r.m = r.m.concat(l.m); r.s = r.s.concat(l.s); });
        r.all = r.m.concat(r.s);
        if (!n.docs || Object.keys(n.docs).length > 20) n.docs = {};
        n.docs[key] = { parts: parts, r: r };
        return r;
    }

    /* ---------- an actor, a director ----------
       A talk show or a gala where they came once is not theirs: their own series are the ones of 5 episodes or more, and
       "Self" (an interview) counts only for somebody who has nothing else (a comedian's shows). */
    var SELF = /^\s*(self|himself|herself|themselves|host)\b/i;
    function credits(info) {
        var c = (info && info.credits) || [];
        function of(self) {
            return c.filter(function (x) {
                var me = SELF.test(x.role || "") || /archive footage/i.test(x.role || "");
                if (x.kind === "tv") return !me && (x.role === "Creator" || x.eps >= 5);
                return self ? true : !me;
            });
        }
        var l = of(false);
        return l.length >= 4 ? l : of(true);
    }
    // TMDB's titles found in the playlists: one version of each ([{ id, t, o, y }] in order)
    function inPlaylists(kind, list) {
        var refs = [];
        if (!list.length) return Promise.resolve([]);
        return D.findTitles(kind, list, true, refs).then(function (l) {
            var seen = {}, out = [];
            l.forEach(function (x, i) { var k = refs[i] && refs[i].id; if (k !== undefined && seen[k]) return; seen[k] = 1; if (out.indexOf(x) < 0) out.push(x); });
            return out;
        });
    }
    function byYear(a, b) { return (a.year || 9999) - (b.year || 9999) || (a.id < b.id ? -1 : 1); }
    function who(id) {
        var n = known(), k = String(id);
        if (!n.m || !TV.meta || !TV.meta.enabled()) return n.m ? { m: [], s: [] } : null;
        if (n.who[k]) return n.who[k];
        if (!n.asked["who:" + k]) {
            n.asked["who:" + k] = 1;
            TV.meta.person(id).then(function (info) {
                if (!info) throw new Error("nobody");
                var c = credits(info);
                return Promise.all([inPlaylists("movies", c.filter(function (x) { return x.kind === "movie"; })), inPlaylists("series", c.filter(function (x) { return x.kind === "tv"; }))]);
            }).then(function (r) { n.who[k] = { m: r[0].sort(byYear), s: r[1].sort(byYear), all: r[0].concat(r[1]).sort(byYear) }; if (now === n) tell(); }, function () { n.who[k] = before(n, "who", k) || { m: [], s: [] }; });
        }
        return before(n, "who", k);
    }
    /* people of that name (TMDB), the best known first: [{ id, name, dept, known }] */
    function people(q) {
        return TV.meta.ask("/search/person", "language=" + TV.askLocale + "&include_adult=false&query=" + encodeURIComponent(q)).then(function (j) {
            return ((j && j.results) || []).slice(0, 12).filter(function (p) { return p && p.id && p.name && (p.known_for || []).length; }).slice(0, 8).map(function (p) {
                return { id: p.id, name: p.name, known: p.known_for.slice(0, 2).map(function (x) { return x.title || x.name || ""; }).filter(Boolean).join(", ") };
            });
        });
    }

    /* ---------- titles you chose ----------
       One text each: its kind and number, its name, its year, its TMDB number: "mab12|m603~The Matrix~1999~603", some 45
       letters, 300 a channel at most. */
    function short(t) { return String(t || "").replace(/~/g, " ").slice(0, 120); }
    function keep(x) {
        if (x.virtual && D.keepVirtual) D.keepVirtual(x.id);
        return (x.kind === "series" ? "s" : "m") + x.id + "~" + short(x.title || x.name) + "~" + (x.year || "") + "~" + (parseInt(x.tmdb, 10) || "");
    }
    function read(p) {
        var a = String(p || "").split("~");
        return a.length < 4 ? null : { kind: a[0].charAt(0) === "s" ? "series" : "movies", id: a[0].slice(1), t: a[1], y: parseInt(a[2], 10) || 0, tmdb: parseInt(a[3], 10) || 0 };
    }
    function same(x, r) { return S.fold(short(x.title || x.name)) === S.fold(r.t) || (!!r.tmdb && +x.tmdb === r.tmdb); }
    /* the titles of a list of yours that are here now, in its order; the ones whose number changed come a moment later */
    function picks(list) {
        var n = known(), out = [], lost = [], seen = {}, i;
        if (!n.m) return [];
        for (i = 0; i < n.lists.length; i++) if (n.lists[i][0] === list && n.lists[i][1] === list.length) return n.lists[i][2];
        (list || []).forEach(function (p) {
            var r = read(p), x = r && n.picks[p];
            if (!r) return;
            if (!x) { x = D.titleById(r.id); if (x && !same(x, r)) x = null; if (x) n.picks[p] = x; }
            if (!x) x = before(n, "picks", p);
            if (x) { if (!seen[x.id]) { seen[x.id] = 1; out.push(x); } }
            if (!n.picks[p] && !n.asked["p:" + p]) { n.asked["p:" + p] = 1; lost.push({ p: p, kind: r.kind, r: { id: r.tmdb || 0, t: r.t, o: r.t, y: r.y } }); }
        });
        if (lost.length) again(n, lost);
        if (n.lists.length > 40) n.lists.shift();
        n.lists.push([list, list.length, out]);
        return out;
    }
    function again(n, lost) {
        Promise.all(["movies", "series"].map(function (kind) {
            var l = lost.filter(function (x) { return x.kind === kind; }), refs = [];
            if (!l.length) return 0;
            return D.findTitles(kind, l.map(function (x) { return x.r; }), true, refs).then(function (found) {
                var c = 0;
                found.forEach(function (x, i) { for (var j = 0; j < l.length; j++) if (l[j].r === refs[i] && !n.picks[l[j].p]) { n.picks[l[j].p] = x; c++; } });
                return c;
            });
        })).then(function (r) {
            TV.log("your channels: " + (r[0] + r[1]) + " of " + lost.length + " titles found again by their name");
            n.lists = [];
            if (r[0] + r[1] && now === n) tell();
        }, function () {});
    }
    // a list's titles by number and by name, made once a list (kept on it, never saved with it)
    function indexOf(list) {
        if (list._ix && list._ix.n === list.length) return list._ix;
        var ix = { n: list.length, id: {}, name: {} };
        list.forEach(function (p) { var r = read(p); if (r) { ix.id[r.id] = p; ix.name[r.kind + S.fold(r.t)] = p; } });
        Object.defineProperty(list, "_ix", { value: ix, configurable: true, enumerable: false });
        return ix;
    }
    // the text that stands for x in a list of yours, or ""
    function pickOf(list, x) {
        if (!list || !list.length || !x) return "";
        var ix = indexOf(list), p = ix.id[x.id], r;
        if (p) return p;
        p = ix.name[(x.kind === "series" ? "series" : "movies") + S.fold(short(x.title || x.name))];
        r = p && read(p);
        return r && (!r.y || !x.year || Math.abs(r.y - x.year) < 2) ? p : "";
    }

    // a category hidden or shown again: the titles are looked for again (a title hidden alone is left out by js/ownchannels.js allowed)
    function shut() { var m = D.catalog(), n = 0; if (m) ["movies", "series"].forEach(function (k) { m[k].cats.forEach(function (c) { if (c.off) n++; }); }); return n; }
    D.onChange(function (w) {
        if (w === "genre") fuller();
        if (w !== "hidden" || !now || !now.m) return;
        var n = shut();
        if (now.off !== undefined && now.off !== n) now = { m: now.m, kid: now.kid, got: {}, asked: {}, who: now.who, picks: now.picks, lists: [], was: older(now) };
        now.off = n;
    });

    TV.ownFind = {
        MOST: MOST, THEMES: THEMES, SEASONS: SEASONS, TOPICS: TOPICS, docs: docs, inSeason: inSeason, dates: dates, titles: titles, who: who, people: people,
        keep: keep, read: read, picks: picks, pickOf: pickOf, onReady: function (f) { told.push(f); },
        _t: { known: known, credits: credits, tidy: tidy }
    };
})(window);
