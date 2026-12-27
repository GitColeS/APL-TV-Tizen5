/* ============================================================
   sports.js: Sports, Apple Sports style.
   The matches of the day (yesterday's, tomorrow's), league by league:
   football, rugby, basketball, American football, ice hockey. Scores,
   minute, logos and team colours from ESPN's public scoreboards
   (site.api.espn.com: no key, the data of espn.com). Live matches first.
   OK on a match: its page, with the channels of YOUR lists that show it.
   They are found in your provider's TV guide (both teams named in a
   programme at the match's time) or in a channel's own name (event
   channels: "PSG vs OM 21:00"). Grouped by the channel's language (its
   country tag: FR|, UK:, ES -, AL…): yours first, Versions for the others.
   (2.3) Baseball (MLB); motor racing, tennis, golf, MMA and cricket from
   APL TV's data server (tools/data/worker.js, /v1/events) once it has
   them. The scores over a video: js/scores.js.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, S = TV.smart;
    var API = "https://site.api.espn.com/apis/site/v2/sports/";
    var US = /^en-us/i.test(String((global.navigator && global.navigator.language) || ""));
    // (#204, thanks weaponj) "Football" is the NFL in American English only: the other languages translate that word as soccer
    var US_WORDS = US && TV.lang === "en";

    /* The leagues, in the order of the page, grouped by country or region (the choice of favourites shows the groups).
       [ESPN's name, the name shown, kind: i national teams, w women, f friendlies, n new in 2.4.2 (only when chosen, or
       followed where you live: NEW_HERE), the group] */
    var SPORTS = [
        { id: "soccer", label: US_WORDS ? "Soccer" : "Football", leagues: [
            ["uefa.champions", "Champions League", "", "European Cups"], ["uefa.europa", "Europa League", "", "European Cups"],
            ["uefa.europa.conf", "Conference League", "", "European Cups"], ["uefa.super_cup", "UEFA Super Cup", "", "European Cups"],
            ["fifa.cwc", "Club World Cup", "", "European Cups"], ["fifa.intercontinental_cup", "Intercontinental Cup", "", "European Cups"],
            ["fifa.world", "World Cup", "i", "National Teams"], ["uefa.euro", "Euro", "i", "National Teams"], ["uefa.nations", "Nations League", "i", "National Teams"],
            ["fifa.worldq.uefa", "World Cup Qualifying", "i", "National Teams"], ["uefa.euroq", "Euro Qualifying", "i", "National Teams"],
            ["fifa.worldq.caf", "World Cup Qualifying (Africa)", "i", "National Teams"], ["fifa.worldq.conmebol", "World Cup Qualifying (South America)", "i", "National Teams"],
            ["fifa.worldq.concacaf", "World Cup Qualifying (North America)", "i", "National Teams"], ["fifa.worldq.afc", "World Cup Qualifying (Asia)", "i", "National Teams"],
            ["caf.nations", "Africa Cup of Nations", "i", "National Teams"], ["conmebol.america", "Copa América", "i", "National Teams"],
            ["concacaf.gold", "Gold Cup", "i", "National Teams"], ["afc.asian.cup", "Asian Cup", "i", "National Teams"],
            ["fifa.friendly", "International Friendlies", "if", "National Teams"],
            // (2.4.2) Reddit: more of the world (ESPN's own competitions)
            ["fifa.worldq.ofc", "World Cup Qualifying (Oceania)", "in", "National Teams"], ["concacaf.nations.league", "Concacaf Nations League", "in", "National Teams"],
            ["caf.nations_qual", "Africa Cup of Nations Qualifying", "in", "National Teams"], ["afc.cupq", "Asian Cup Qualifying", "in", "National Teams"],
            ["aff.championship", "ASEAN Championship", "in", "National Teams"], ["global.gulf_cup", "Arabian Gulf Cup", "in", "National Teams"],
            ["global.finalissima", "Finalissima", "in", "National Teams"], ["fifa.olympics", "Olympic Football Tournament", "in", "National Teams"],
            ["fifa.world.u20", "U-20 World Cup", "in", "National Teams"], ["uefa.euro_u21", "U-21 Euro", "in", "National Teams"],
            ["fra.1", "Ligue 1", "", "France"], ["fra.2", "Ligue 2", "", "France"], ["fra.coupe_de_france", "Coupe de France", "", "France"],
            ["fra.super_cup", "Trophée des Champions", "", "France"],
            ["eng.1", "Premier League", "", "England"], ["eng.2", "Championship", "", "England"], ["eng.3", "League One", "", "England"],
            ["eng.fa", "FA Cup", "", "England"], ["eng.league_cup", "Carabao Cup", "", "England"], ["eng.charity", "Community Shield", "", "England"],
            ["eng.4", "League Two", "n", "England"], ["eng.5", "National League", "n", "England"], ["eng.trophy", "EFL Trophy", "n", "England"],
            ["esp.1", "LaLiga", "", "Spain"], ["esp.2", "LaLiga 2", "", "Spain"], ["esp.copa_del_rey", "Copa del Rey", "", "Spain"], ["esp.super_cup", "Supercopa de España", "", "Spain"],
            ["ita.1", "Serie A", "", "Italy"], ["ita.2", "Serie B", "", "Italy"], ["ita.coppa_italia", "Coppa Italia", "", "Italy"], ["ita.super_cup", "Supercoppa Italiana", "", "Italy"],
            ["ger.1", "Bundesliga", "", "Germany"], ["ger.2", "2. Bundesliga", "", "Germany"], ["ger.dfb_pokal", "DFB-Pokal", "", "Germany"], ["ger.super_cup", "DFL-Supercup", "", "Germany"],
            ["por.1", "Liga Portugal", "", "Portugal"], ["por.taca.portugal", "Taça de Portugal", "", "Portugal"],
            ["ned.1", "Eredivisie", "", "Netherlands"], ["ned.cup", "KNVB Beker", "", "Netherlands"], ["ned.2", "Eerste Divisie", "n", "Netherlands"],
            ["bel.1", "Belgian Pro League", "", "Rest of Europe"], ["tur.1", "Süper Lig", "", "Rest of Europe"], ["sco.1", "Scottish Premiership", "", "Rest of Europe"],
            ["gre.1", "Greek Super League", "", "Rest of Europe"], ["sui.1", "Swiss Super League", "", "Rest of Europe"], ["aut.1", "Austrian Bundesliga", "", "Rest of Europe"],
            ["s365:153", "Ekstraklasa", "", "Rest of Europe"], ["s365:157", "Puchar Polski", "", "Rest of Europe"],   // not at ESPN: 365Scores, like the "s365:" leagues below
            ["den.1", "Danish Superliga", "", "Rest of Europe"], ["nor.1", "Eliteserien", "", "Rest of Europe"], ["swe.1", "Allsvenskan", "", "Rest of Europe"],
            ["rus.1", "Russian Premier League", "", "Rest of Europe"],
            ["tur.2", "TFF 1. Lig", "n", "Rest of Europe"], ["cze.1", "Czech First League", "n", "Rest of Europe"], ["rou.1", "SuperLiga (Romania)", "n", "Rest of Europe"],
            ["irl.1", "League of Ireland", "n", "Rest of Europe"],
            ["sco.2", "Scottish Championship", "n", "Rest of Europe"], ["sco.tennents", "Scottish Cup", "n", "Rest of Europe"], ["sco.cis", "Scottish League Cup", "n", "Rest of Europe"],
            ["usa.1", "MLS", "", "Americas"], ["mex.1", "Liga MX", "", "Americas"], ["bra.1", "Brasileirão", "", "Americas"], ["arg.1", "Liga Profesional (Argentina)", "", "Americas"],
            ["conmebol.libertadores", "Copa Libertadores", "", "Americas"], ["conmebol.sudamericana", "Copa Sudamericana", "", "Americas"],
            ["concacaf.champions", "Concacaf Champions Cup", "", "Americas"],
            ["concacaf.leagues.cup", "Leagues Cup", "n", "Americas"], ["usa.open", "U.S. Open Cup", "n", "Americas"], ["usa.usl.1", "USL Championship", "n", "Americas"],
            ["mex.2", "Liga de Expansión MX", "n", "Americas"], ["bra.2", "Brasileirão Série B", "n", "Americas"], ["bra.copa_do_brazil", "Copa do Brasil", "n", "Americas"],
            ["bra.camp.paulista", "Paulistão", "n", "Americas"], ["bra.camp.carioca", "Campeonato Carioca", "n", "Americas"], ["arg.copa", "Copa Argentina", "n", "Americas"],
            ["arg.2", "Primera Nacional (Argentina)", "n", "Americas"], ["col.1", "Liga BetPlay (Colombia)", "n", "Americas"], ["chi.1", "Liga de Primera (Chile)", "n", "Americas"],
            ["uru.1", "Liga AUF (Uruguay)", "n", "Americas"], ["per.1", "Liga 1 (Peru)", "n", "Americas"], ["ecu.1", "LigaPro (Ecuador)", "n", "Americas"],
            ["par.1", "Primera División (Paraguay)", "n", "Americas"], ["conmebol.recopa", "Recopa Sudamericana", "n", "Americas"],
            ["concacaf.central.american.cup", "Concacaf Central American Cup", "n", "Americas"], ["hon.1", "Liga Nacional (Honduras)", "n", "Americas"],
            ["crc.1", "Primera División (Costa Rica)", "n", "Americas"], ["gua.1", "Liga Nacional (Guatemala)", "n", "Americas"], ["slv.1", "Primera División (El Salvador)", "n", "Americas"],
            ["ksa.1", "Saudi Pro League", "", "Asia, Africa, Oceania"], ["jpn.1", "J1 League", "", "Asia, Africa, Oceania"], ["aus.1", "A-League", "", "Asia, Africa, Oceania"],
            ["afc.champions", "AFC Champions League", "", "Asia, Africa, Oceania"], ["caf.champions", "CAF Champions League", "", "Asia, Africa, Oceania"],
            ["ksa.kings.cup", "King's Cup (Saudi Arabia)", "n", "Asia, Africa, Oceania"], ["afc.cup", "AFC Champions League Two", "n", "Asia, Africa, Oceania"],
            ["caf.confed", "CAF Confederation Cup", "n", "Asia, Africa, Oceania"], ["chn.1", "Chinese Super League", "n", "Asia, Africa, Oceania"],
            ["ind.1", "Indian Super League", "n", "Asia, Africa, Oceania"], ["rsa.1", "South African Premiership", "n", "Asia, Africa, Oceania"],
            ["club.friendly", "Club Friendlies", "f", "Friendlies"],
            ["uefa.wchampions", "Women's Champions League", "w", "Women"], ["fifa.wwc", "Women's World Cup", "wi", "Women"], ["uefa.weuro", "Women's Euro", "wi", "Women"],
            ["fifa.friendly.w", "Women's International Friendlies", "wif", "Women"], ["fra.w.1", "Première Ligue", "w", "Women"], ["eng.w.1", "Women's Super League", "w", "Women"],
            ["esp.w.1", "Liga F", "w", "Women"], ["usa.nwsl", "NWSL", "w", "Women"],
            ["uefa.w.nations", "Women's Nations League", "wn", "Women"], ["eng.w.fa", "Women's FA Cup", "wn", "Women"], ["ned.w.1", "Vrouwen Eredivisie", "wn", "Women"],
            ["mex.w.1", "Liga MX Femenil", "wn", "Women"], ["aus.w.1", "A-League Women", "wn", "Women"], ["can.w.nsl", "Northern Super League", "wn", "Women"],
            ["conmebol.america.femenina", "Copa América Femenina", "win", "Women"], ["caf.w.nations", "Women's Africa Cup of Nations", "win", "Women"],
            ["afc.w.asian.cup", "Women's Asian Cup", "win", "Women"]
        ] },
        // Rugby: one request a day for every competition ("all"), each match placed in its league (a new one comes last)
        { id: "rugby", label: "Rugby", all: true, leagues: [
            ["17567", "Nations Championship", "i"], ["289234", "Test Matches", "i"], ["180659", "Six Nations", "i"], ["164205", "Rugby World Cup", "i"],
            ["244293", "Rugby Championship", "i"], ["270559", "Top 14"], ["271937", "Champions Cup"], ["272073", "Challenge Cup"], ["267979", "Premiership Rugby"],
            ["270557", "United Rugby Championship"], ["242041", "Super Rugby"], ["289237", "Women's Rugby World Cup", "wi"]
        ] },
        // "s365:…": the competitions ESPN doesn't have, from 365Scores (Europe's basketball, handball, volleyball, hockey)
        { id: "basketball", label: "Basketball", leagues: [["nba", "NBA"], ["s365:569", "EuroLeague"], ["s365:329", "EuroCup"], ["s365:38", "Betclic Élite"],
            ["s365:5835", "Pro B"], ["s365:14", "Liga ACB"], ["s365:19", "Lega Basket"], ["s365:27", "BBL"], ["s365:392", "PGE Basket Liga"],
            ["s365:6391", "Basketball Champions League"], ["wnba", "WNBA", "w"],
            ["mens-college-basketball", "NCAA Men's Basketball"], ["womens-college-basketball", "NCAA Women's Basketball", "w"],
            ["nba-development", "NBA G League", "n"], ["nbl", "NBL (Australia)", "n"], ["nbb", "NBB (Brazil)", "n"], ["fiba", "FIBA Basketball World Cup", "in"]] },     // (2.4) Reddit: every Division I game (ALL_GAMES)
        { id: "handball", label: "Handball", leagues: [["s365:6182", "Liqui Moly Starligue"], ["s365:542", "EHF Champions League"], ["s365:536", "Liga Asobal"],
            ["s365:6334", "EHF Euro", "i"], ["s365:644", "World Championship", "i"], ["s365:531", "International Matches", "i"]] },
        { id: "volleyball", label: "Volleyball", leagues: [["s365:5712", "Ligue A"], ["s365:5723", "SuperLega"], ["s365:5772", "Tauron Liga"], ["s365:5706", "CEV Champions League"],
            ["s365:5715", "Ligue A Women", "w"], ["s365:8093", "Tauron Liga Women", "w"]] },
        // college football: ESPN's FBS games (about 60 on a Saturday of the season)
        { id: "football", label: US_WORDS ? "Football" : "American Football", leagues: [["nfl", "NFL"], ["college-football", "College Football"], ["cfl", "CFL", "n"], ["ufl", "UFL", "n"]] },
        { id: "hockey", label: "Hockey", leagues: [["nhl", "NHL"], ["s365:636", "KHL"], ["s365:373", "SHL"], ["s365:370", "Liiga"], ["s365:379", "DEL"],
            ["s365:381", "National League"], ["s365:6180", "Champions Hockey League"], ["mens-college-hockey", "NCAA Men's Hockey", "n"], ["pwhl", "PWHL", "wn"]] },
        // (2.3) baseball: ESPN's MLB, its games read like the NBA's
        { id: "baseball", label: "Baseball", leagues: [["mlb", "MLB"], ["world-baseball-classic", "World Baseball Classic", "in"], ["caribbean-series", "Caribbean Series", "n"],
            ["college-baseball", "NCAA Baseball", "n"]] },
        /* (2.3) ev: from APL TV's data server only (/v1/events, tools/data/worker.js), shown once it has them (evOk). A race
           weekend is a card a session (practice, qualifying, the race), a tennis tournament or a golf one a card for its
           days, a fight night a card; the matches and fights of the players you follow a card each, like a club's */
        { id: "racing", label: "Motorsport", ev: true, leagues: [["f1", "Formula 1"], ["irl", "IndyCar"], ["nascar-premier", "NASCAR Cup Series"]] },
        { id: "tennis", label: "Tennis", ev: true, leagues: [["atp", "ATP"], ["wta", "WTA", "w"]] },
        { id: "golf", label: "Golf", ev: true, leagues: [["pga", "PGA Tour"], ["lpga", "LPGA Tour", "w"]] },
        { id: "mma", label: "MMA", ev: true, leagues: [["ufc", "UFC"], ["pfl", "PFL"]] },
        /* (2.4) Reddit: boxing and wrestling, not at ESPN nor 365Scores: TheSportsDB's free schedule (tsdb, below), read
           here, a card a fight night or a show, like MMA's */
        { id: "boxing", label: "Boxing", ev: true, tsdb: true, leagues: [["4445", "Boxing"]] },
        { id: "wrestling", label: "Wrestling", ev: true, tsdb: true, leagues: [["4444", "WWE"], ["4563", "AEW"]] },
        // cricket: every match of a day in one request, each placed in its competition (a national team's tour in International Cricket)
        { id: "cricket", label: "Cricket", ev: true, all: true, leagues: [["intl", "International Cricket", "i"], ["intlw", "Women's International Cricket", "wi"],
            ["8048", "Indian Premier League"], ["8044", "Big Bash League"], ["20921", "International League T20"]] }
    ];
    function kind(lg, k) { return String(lg[2] || "").indexOf(k) >= 0; }
    function sportOf(id) { for (var i = 0; i < SPORTS.length; i++) if (SPORTS[i].id === id) return SPORTS[i]; return null; }

    /* ---------- your favourites (FotMob style, chosen the first time Sports opens) ----------
       pref sportsFav: { sports: [ids], types: { men, women, friendly }, leagues: ["soccer/fra.1"…], teams: [{ s, l, id, n, logo, nat }] }
       or { skipped: 1 }: every league but the women's ones and the clubs' friendlies, as before. */
    var testFav = null, testCC = "";                                          // development tests only, never saved
    function fav() { if (testFav) return testFav; var f = TV.pref("sportsFav"); return f && typeof f === "object" ? f : null; }
    function chosen() { var f = fav(); return f && !f.skipped && f.leagues ? f : null; }
    /* (2.4.2) the new competitions (kind n) followed without a choice only where they are: the screen's country's, and
       its language's (nobody gets 200 competitions without asking) */
    var NEW_HERE = { US: "usa.open concacaf.leagues.cup usa.usl.1 concacaf.nations.league", MX: "mex.2 concacaf.leagues.cup concacaf.nations.league",
        CA: "cfl concacaf.leagues.cup concacaf.nations.league", BR: "bra.2 bra.copa_do_brazil bra.camp.paulista bra.camp.carioca nbb", AR: "arg.copa arg.2",
        CO: "col.1", CL: "chi.1", UY: "uru.1", PE: "per.1", EC: "ecu.1", PY: "par.1", HN: "hon.1 concacaf.central.american.cup", CR: "crc.1 concacaf.central.american.cup",
        GT: "gua.1 concacaf.central.american.cup", SV: "slv.1 concacaf.central.american.cup", GB: "eng.4 eng.5 sco.2 sco.tennents sco.cis", IE: "irl.1 eng.4 sco.tennents", TR: "tur.2", CZ: "cze.1", RO: "rou.1",
        NL: "ned.2", SA: "ksa.kings.cup afc.cup global.gulf_cup", AE: "afc.cup global.gulf_cup", QA: "afc.cup global.gulf_cup", KW: "global.gulf_cup",
        CN: "chn.1 afc.cup", IN: "ind.1 afc.cup", ZA: "rsa.1 caf.confed", EG: "caf.confed caf.nations_qual", MA: "caf.confed caf.nations_qual", DZ: "caf.confed caf.nations_qual",
        TN: "caf.confed caf.nations_qual", NG: "caf.nations_qual", AU: "nbl afc.cupq", NZ: "fifa.worldq.ofc", JP: "afc.cupq", KR: "afc.cupq" };
    function newHere(sp, lg) {
        return (" " + (NEW_HERE[viewerCountry()] || "") + " ").indexOf(" " + lg[0] + " ") >= 0;
    }
    function follows(sp, lg) {
        var f = chosen();
        if (!f) return !kind(lg, "w") && !kind(lg, "x") && lg[0] !== "club.friendly" && (!kind(lg, "n") || newHere(sp, lg));
        if (f.sports.indexOf(sp.id) < 0 || f.leagues.indexOf(sp.id + "/" + lg[0]) < 0) return false;
        if (kind(lg, "w") ? !f.types.women : !f.types.men) return false;
        return !kind(lg, "f") || !!f.types.friendly;
    }
    function favTeam(t, sport) {
        var f = chosen();
        if (!f || !t) return false;
        for (var i = 0; i < f.teams.length; i++) if (f.teams[i].s === sport && String(f.teams[i].id) === String(t.id)) return true;
        return false;
    }
    // twinFav: ESPN's matches that stand for a 365Scores club's (Lech Poznan in the Europa League), ESPN naming the club its own way
    var twinFav = {};
    function isFavMatch(m) { return !!twinFav[m.id] || favTeam(m.home, m.sport) || favTeam(m.away, m.sport) || evFav(m); }
    // (2.3) a race is yours when you follow one of its series' drivers; a golf tournament when one of yours is in its first ten
    function evFav(m) {
        var f = chosen(), ev = m.ev;
        if (!f || !ev || ev.kind === "duel") return false;
        if (ev.kind === "race") return f.teams.some(function (t) { return t.s === m.sport && t.l === m.lkey; });
        if (ev.kind === "golf") return ev.lead.some(function (p) { return favTeam({ id: p[0] }, m.sport); });
        return false;
    }
    var AWAY_FIRST = { basketball: 1, football: 1, hockey: 1, baseball: 1 };       // American sports write the visitors first

    /* ---------- the scores ---------- */
    var cache = {}, pending = {}, store = {}, logos = TV.load("sportsLogos", {}) || {};
    /* The French leagues' current logos (2024; public domain on Wikimedia Commons, drawn white for the dark screen):
       ESPN still has the old ones. In the code itself, so an automatic update brings them too. */
    var LOGO_NOW = {
        "soccer/fra.1": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAJ4AAADICAYAAAAZUliRAAAUnklEQVR42u2de4xV13XGf+veAQwMD2MwDDbGgA3Y1OZpnh5jk5S4Se0+IlVWX5HaqOpDaS1Vqhq1Sav8E7XqQ5WaRmqaRpHaJk4bt2qbSLZTOWZ4Y8AGY2rA5mXMw+Y1GDMwM3f3j72nXK7v4+xz9j33nHvXJ13NaObeu8/jO2vvvda31hIUCsAYMxGYB6wC1gJfF5FtzRpP9JJ3LNFuA+4CljiiPeKINx0YAHpFZG+zxu/SW9BRZLsTeAhYDawDFgMzq7z1DeBQM49FidfeRJsMzHHWrBdYDswCuht8dJuIXFXiKaISrQDcAyxzFm0V8AAwxeNrBoHNzT5WJV7+ydYDLCibPpcAMxLc21PA60o8RSXRut0mYCXwqLNu90aYPqNiP3BciadE63LEWlw2fS4CJjVpyM0iMqjE6zyiFYFpbm221pFtEdADjGry8APAtjTOU4mXDbKNBxa63ec6N33enwLRKnEYeFOJ175EG+vcGovdOm0VMB+4vcWHthO4qMRrL7JNBx520+ca4EFHvqxgGNgiIiUlXr6JdrubLkemzxXAbGB0Rg/5PLArrcGUeOGnzxXOqq3Euj2m5OQUDgJHlHj5cd6WT5+LgTtzejpbRWRAiZfd2OdctxnodbvPu4HxOT+1IWBLmgMq8RqTbST2ud5Nn8103rYKx7ERCyVei63afDd19ro1W0+GNwUhsBc4o8RrHel+EfgC1pk7uYNOfYuI3FDitYZ004A/xoaqOglXSClMVo6CUu7/8UmsvKjTcBjrSlHitcDajQI+26HXY5uI9CvxWoMHsDHTTkOJFNTGSrzaeBKbXdVpOA28psRrzTQ7DngqJ4d7DZv99WPgcoDvO0AKamPd1VbHCmyeQhZxA5sD8RqwA9jtiHcH8AJhwmTXlHjpWztx1q47Q4d1xlmibcBWYB/wnoiYsuPeiFUpJ8EgKYfJlHg3MQ3YSOt1cEcdCX6MFWOeEJEP66Qwrg8w7lFSDpMp8W5iFVaQ2Uq8DPyaiJyM+P7pwFLCqI3fb9VJFzp8mn06Aw/fCx6kwz0oc5KefppqYyXerZgFPNHiYxgAtnt+ZjUwLuG4F0hRbazEuxWPY6Xo5CVc5VIf1wUa95ASrzUhsqcyMM3udNYnKmZjVc5JsV1Erijx0se8QDvDpLvZzeVukghYHiDCYoC+Vt+ATiXeT5PcD5YU7wOvem6GHgWKCcc91aowGZ3sTnE38Cjw1bJrUOtVrPJzjFvgTyB5VpfPOmsSVnpPALXxKSVeynBT2/fdqx45q73AyuJfDEC8Pk/V7zzCiFQ3i8h1JV52yWlqkDJECuONGHKklQGSjD6kBWpjXeOFqbi5IcA66x1snWGf5UFvgFPwGleJlx3ciQ2zJcUuz3DVdGyKZVLsEJGLSrz8YRG2HgoJVb99IjLk8ZmHCFPgpy8rF1KJ54dekufXXnTaOh+sIXmY7CywR4mXv/XdmEDrrIPAW56NUNYSRm18TImXP9zvploCuFGue4oZlgRSG19V4pFL7d60FrhRlrfIfaPEy4gbpTfA9TqGv+q3l+Q9506QgTCZEs8fUwO5UfZgUwp9qoquDOS+OafEyx8eBu4L8D2bPN0oCwKN2+epglHikR03StLw4mX8w1UrSV616nyr1cZKvPgJ3+sCuTMOx1hXkne1sRIvHuYSxo2yxdOdMcPtaAmgNu5X4uUPIdwZ1/F3ZyzB1lfOvdpYiRcPjwW4Tu/i7854lOQtpU5hy14o8XK2vrsDqzYmgOr3Xc/WoKvTdt8o8ciUG2UuYdwoPsnT9xKmwsHmtGsbK/EI5ka5jeQ1hrfGWFcmzSbrj5EsrsRrMzfKkRiEJ0B47oASL3+Y7aZaAqhCLnuGyUKE53aKyAUlHrks2Di9BaqQh90aL6kbZVOWL64Sj7puFAlQY3h3DLVxd4Bk8d1KvPyt76YEVKOc9FQbh1hX7qdFtY2VeCR2o8wJ8D2veKpCZhJGbbwtS2pjJV50rAsw3fXHUKMsBe4iec29zVm/wEq85k13B/FQoxBObfxu1tTGSjwiJ9csC6QKuehB+AmECZO9KiJnlXj5w0qSq1GG8FeFBFMb5+EiK/E+jvUBprszPrXvHB4BppA8WXyXEi9/67upjgCJpztPNUoBK4NKSvhD+IfnlHgZwIPYOnQEUKMM49fo5ZFAYbKLSrz8YS3JCy5ejqEKCRUm25yXC63Eu7USfIietYfwqI1COLXxGTIeJlPiUdONsjxQDboLnn7DNQHGfR2P8JwSj7Zyo8RRhcwJpDbeklW1sRKPhm6UQgA1yq4Y2WQ9Cce9mmW1sRKvvhtlZSA3ynv4h8kKAYryHFDi5Q8LSF5iFt/kGmPMRMLJr84q8ehYN8rWGH7D+wMV5Skp8fI1zRaxamMClPJ/E/8WoN0BCL8jb9ddLR7cQ5iO1zs81SijsPIrCZDF9rYSL394hDBulFc8P9MTUG18RYmXv4Z6vbQmarCI5GGyG8CWPF77Trd4txMmarAX/6jBOpIXezydpzCZEu8m5mNdKQRwowx49sxYk3YxICUebZXUczXGdDeXMGGy3LlROp54zo0SqiPi/hhFeaaSvBjQtrxe/0KHu1GWtCCppxBofXeIDNY2VuJFszo9ATox+qpRJgXsXXFBiUdHdmI8G2NXeX+ADU0pi70rlHjRgvMhdpX78O+IuAYYT/KiPLvyfA861eItDLSr3Coi1zw3NOsCEf64Eo9cqlHGB2gh4Js8PRNYTIepjZV41up0EUaNcsRZHh/8BMlbvH9Ejt0onWzxZgWyOttF5Dz+MqixCcc9Sc7Uxko8i8UBrM4wnmoUFyZbGyhMdlqJRy7dKKNa4EYJVcx7c17DZB1LPGPMeMIkbb+Bv/hyBclby19ph/VdJ1q8B7CulBBW57qn7i9EUZ4381KUR4nHx9woE0kuvuyLoftbEeD4tzmrp8TLWW2U3kC1UXx3lfOw2r/EauM8h8k61eLNJEyJ2Z3Ydut45nVMIrm8fk+73IxCh7lR7iG5G8VLfOnWd6F6V5xQ4pHLTj1JNXAf4B+cv5MwMqjNIjLULjejC+3E6LurPBzDfyeOtAX3u1RJj6x8lcp+v07Ge5Mp8ahZKmJBixoPvwF8Cqv9K5aRrxrxSjV+DuJfDEiJlwGsBia3oBMjIvIROcz01zVeODeKBEjqOaCUUeJFxYxAFdV3O5eGQolH1IqbswPURunzbCGg6HDiPRbgPC/SJsF5JV4667tuwrhRDuDfQkDRwRZvIWEqbm7yUaMolHgrgTvogMbDSrzsTLMFt75L6kY5hn9tFEUHW7yQbpTTShUlXlQsI7kaBeCldshxQENm5EmNcgOYYYz5DDdrllQG8E3Z/6gRg6Wi7omU/b/yf5VigWH39yFszHYAOONTwSCLENq3NsoPCJPYU0tFQpWf1d4f5W9U+b5KpcqwI9854FdEZK9avOzhPmxiTzMe1FY/rGdpA6VKQd0oucM2Z/WUeBlsIbC+jdeufe2Q8FNQN0qukPu6eO1MvGUkr42SVeS+Ll5bEq+sU8/oNiXe1ry7UdrV4k0gTEWmLOJajLakSryUMBdb/LAdcTJGIUglXkpYha1T0o7Y204x40Kbre8eb2M3yqZ2qZvSbhYvVG2ULKIfW7MFJV72sJTkST1ZRdvUxWtH4vUCY9qUeDuAy0q8bCb1PNqmpDPY0hkG1eNlDndjix8OR7yR1JAi1fpbtZ9R328afN7UeT/YJPJX2+1pkjaxeJOx9VFGlZ1TqYHejQg3v0R1fVylaJMaolBT41Xr/aUqx3YNOKkqaIVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVCgIgHK20aN42bb92FsK6YBLSObuYKZY8UYswyr3h25aeUtjwrAXhF5MeFgS7Gy9C73nQZb+WjIEeQoNmfUpyviGGxG2RPYygGzsOmNo93xD7mSXv1YadFhrHx8q4ic9zz+2cAGYHyZamWo7HUeeDlKzqtr+PIYMLWGgqYI7BORN6t8dj6w3J3jyLUs749WKdUarqg2VapQ3RwUkddSINskbCGlde5+7cUY8w1TH/8QYOCvNRjjvx2Ron7f48aY7xljLho/DBtjdhpjft0YM9ZjvC80+N63jTF3RS2h5o6hHr5U47NfMmHx7+5BaAbZeowxTxlj/twYs8UYc6ls3G920VguPpSC4LQU8WTGA38A/B7xGg8XnHVcBnzaGPOHInI4wPH7qoNNzP+HrpCwCOghQB9c9yDfi00x3QCscbNQNX6ZLmfam41iBEJIhBP7C+A3Ax3PzwMzjTGfE5FDCVMEQtfNk5jX0RezsF0tTyQg3ELgM45si4Eoll+6UpK/FwPkzD4biHRUdHX8W2PMMyJyIcWNmsT8f+gcmduc9X8pgfL7W+46ek89xQwkFUmECgHPNunYfhL4jYTHX/AgXhLr2Ix7tdQ92HGwxm1MvR/SQkqZZsWE2+/fxrZYbxY+b4yZkwM3V6FJTQbjVk/dEDOltNCVA4u3CPipCGN8gG2GcgFbHV2Abmz22V0Riv08CXw9pkUupDTVNrpXg9jkoErLWvl7+SZmLDDdXT/fAuerSbDbLGYkf7fWxX7S+bzq4YfAnwCHgKtlJf1HOf/RF4FfajD2RmPM39doDRqFKCGn2rgWrw/407L3jjwQ5T/Lj2EYmyh+NMY9vddtJmITT7Jq8dxO9vEGn30beLaKW8RgIxcHjDG/5azfz9T5nofddH46hWrwca95o8+dE5G+lJYDk7HV58dUsfhTnSWtS7xCBkJzUqee8aIGn/1BI1+ciFwxxvyj2/bX2sVPd+6F0ylYvLjvafTZojGmkFIO7k63MRvtZs3yY/s7t/6r607Jcrx2HrYKFHUcz69E/K63sMWre+q4FnpS6n8hTSJeersfkQFsschqM1U/gRfFcX1wcR2w95UF/avhqptqo+ACtjlJvZ33lBSIl8SdkpdaN4WsuFMkQeuAevjQo4rSR9hgfj1MSmChOsrihWCmZHiNNzkCmQaI3hDvUoP33J6RVlNKvBb3/+qmcffsGxG/a8hNzbXwDnAgI1NtuxMvtc1F3As9PoIVG4q4GDbGmKEa1Tb/CfgO8ZuXZMWdQp7q42XB4tV6z9gInvphj9Db+DJ18uvAt4Hvi8iphDImnWrbpTCj2w2PjjB9Go9lxXWsd/+bwH8FUKTEIUWSqRa1eM2fiosRiRfVWTqMDSddFJFLgYWbae1qtRQt6ShauiKQyURd4xEvJhl6k9ZMizeck8qhmd5cSETJfBpFqU3KQtBaS49Gn5tujFlfJpKobGlfKtvdHxORq2rxPn5Rozi3hzN07IUUYrVEaLnwwzoPTsm9LgGfI3q4MZfEkybmGFSdat0O9m5u+gErJULlKYEjvxede2a/i0M2080hTbyfXRGd6RfQzUXVY0hi8eZi/XI9ZQSTCsJJxXqrgM3B/Tlgt+dUGzr0WGgyYd+hxQ2XuzJcsUAirr1MDUn2ihhjTqS6xN6kbMWabQzeEJF+tLNPzZ2e+ObjugTlpxNsIrqa7E5J4mwORcjdrb7fhRy0U/Kdah8kfi5ArU1CKeDmotUW7zrwGurHS5ydX/m+TxE/a6rWTTeBiSdNvGalBjPcEbfGU+LVudnGZ6p1zfQ+3YKHIC3peyNsA/7SHW+tDdtZPDPKOtHilTxvUBHYBJxzv1eLKKxsIHE3GRAJxMVxEXkeNGSW1OINe+YBXAa+bIwp1gljPQf8rCfZoxCvSGtEo7fczxSTfdqGeFJlGh2OmYgyXOuzxphSA2s3rCIBOrpRchSLF8d6SIzpvZ12tUq8CBuHQdItYlNKYPEKSqp8OpCp4qO70YSQnzQg3lCT13hKvixbPKefa1Q0e5TPTXTSomIM4pUCE0+n2owf37UIhQWLnuc7qkEkZLDJxNOpNuNTLdRPRwSbvNPlqWoe20BKfyMm8bp0V5tPi1ftYjdSUExwVi8qRrvPUCdrbTCm4HSUTrXtY/EuRCg5MdFjnAnUrxZwneqVCUIST3S6zf4a770IxOvxrMUyJUZJjChJ42NQtA3xDjfYYNxG4/p5VJS1rTfVXnHki0O8cTrVts9Ue4zGEu1PRulO4+K3Gxuc8xlsBapqU3CUaZyI+b1KvEAXqlk4hy01UQ8bgU9E+K4ngKcaWdgaDfcGIlyHVa6RHxGKTY7r8LzaSC6AhcaYZzz8VCNJMy9GaSpX70KLyJAx5kfAL9S5GROBvzHGfBXY7sYeyT4ruLXXKuAr1C97VgJ21JmCBxtcg6eB7xhjvgv8r1siFJ0l7AHmYyVZ62he64Q5xphf9sw1LgAXgf/xuF+pEG8D9evZVsN24OUIDuAoT/lL2JZHs+t8dj62w8xpbM7oYBnxxgP3RDjXY9i6KtRoZdDfwHXT5cj3tDuGEeKN49Zya5cckSc04X6uci9fbCLlHNtmrfH2uIsbInR2HPjXiG/vAR7AVnBfDDyETXWM8oA9JyK1dtGngH34VUTvcZatu8JP+DW3lswS9orIlbwTrwTscbHWULu4b2BzBZq5e/5WHfJfA/4jQLmMTS7ft5ihzcUwtoJ77ne1/Z7WIYrVOwR82XPq9jneL0ZoH/pvETY6NHBO/xW28nyWUg4uJTyvzBDvhLMgof1WzwF/VMPdkWTX/LvA8xHIfxbbPehSzLGeB14gWs/ZNC3eEZpXRSvV7o37qtSfazRGMcKNL4nIXwOfd7vGpNgCPCMi3466LBCR/wR+h8YRlWprxD9zkvxCxP69aRmK/SLyUcoGrdDlttLnA5X7EmBzDXNeawzBxmSj3vznjDHbgV8FPov1i3VHPL7L2ALb/wx8N05FUBH5F2PMEeD3sb7BaRHG/IqIvF62pvrA7ZBrXY8P67h1zgcuzbajScuXeve7X4wxi/ALtDfCW+U31IkvF2BjpLUO5ApwUESGPGvGzcDWSFnsCDgDG78d66zKkPvuc45wW4FXReQiyUvljnZjP4oNxU1xY153Y37gdq/7gB+NnJsxZox7/5g6D+9ZEXm7ypjzsK2vTLPuF2HKCC9scL/f/z/Q8gx3mLyuLgAAAABJRU5ErkJggg==",
        "soccer/fra.2": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKkAAADICAYAAACTfcHQAAAVtUlEQVR42u2deZBc1XXGf2dmpNG+IIQkVoFAIBAgxCaQxCabxRjHZRsTMPtix3ZsCoc4jh3HJIUdAsROgo0JJSc2OJS32NgERLCIQBKS0L4ggXZAC1qRRuuMRjMnf9yrQlKm3za3h36vz1c1VVPV3fe9fvfre889y3cEQ4dAVXsApwHnASOAIUA/oCtQ7/86+786oBao8X8H0Ars93/NwD6gEdgL7ALWAkuA2cAbwCoRac37sxOjT9nJ2Q/4BPAZ4Czg6MOIVw7sBt4FpgHPAhNFpNFmw3A4Obuo6k2qOktVW/XDwz5VfVFVr1PVOpsZwwGCDlLVJ1R1t1YOGlT1EVU90mbICDpMVf9XKxcTVHWwzVT1EnSoqk7TysfzqjrQZqw6t/iJmh+MV9X6PDzbGqNXEIJ2Bv4WGJej274ZuM5IWj24CbgrZ/dcD9zrXWRG0oKvoscDXwc65fD2LwCuMJIWm6A1wBeBYTn9Cp2Bj1e6/9RI2j4M87ZdnnEBcKSRtLi4ETg259/hBGCwkbSYW/0A4NMF+CpdgZOMpMXE5bhMpiJggJG0eKtoHXB1Tk/0baGXkbR4GITLCy0Kao2kxcOplW7HpUSzkbR4uMAfOIqCnZV8c5YEm94e7QRcEnDIhcDSFAtGK9ATuAzoEugeNhtJi4UTgDMDjdUKPIgr8UhD0suAiwORdC/wtpG0WDifcC6btcB0EWlOuZqPDHgiXwEsM5u0OFu9+BUs1Gl4HvBe2topfw+hsADYZiQtDvoDFwYcb4qItKT8zDG4kuhQ5sZ0EdlvJC0OTvZ/IbAdmJnhc2d5oobANmA+lqpXKFwE9A001jJ/qk+LsQHNjZXAW0bS4tijtcDogEPOBbakvIfugc2N+ZVujxpJ09uC5wW0BSdnkMAZhot2BfndAVNFRI2kxcFIXMw+BLb4lTQtzgX6BLqH9zPeg5G0gl1PYwnnV54PrMoQ6Rod0B5dBKw2khYHfXFO/FCYltaBj3N/nRPwHmbiok1GUorjejot0Fi7gNfIVk8Vyv21F5iRB3vUSJrOFgxVrLYaeJNs7q9QCSXr/XaPkbQ49uglhNNynQtszGCPjgn4td7A6ZcaSQuCowjnelKyhSEHA8MDfqfpIrLPSEqhXE+DCReGnJHxHo4KdA+NwPQ8TYCRNB6jCed6epOUaXFeJeViwhX9rcLp6htJC2KP9gRGEdb1lNbtcwRh3V+zcI58I2lBcBLhdJ6ayeZ6OpFw7q9W4LW8dSQxkhLregqliPw22dw+5xMu82pTXkKhRtLkrqcxAZ/RAmBdRvdXKCwFlhtJi4MjcKXLBHT7NJFe/mZkSHtURHYYSYuDMwkXhtzhG3+lxQjguED30AJMzeNEGEmJdD3VB8yAzxIKvZBwodB15KBUxEia3BbshkvNC7nVN2Rwf10U8B7m4EqojaQUJwv/FAK6fTJ87jjgjMA/lBYjaXGwFvhnwsjPrCOb22ckrlkugcKxr+d1MoykbUBE9orIY8BtOAEH2plxtDZjal5NwPTApUbSYpJ1Ak5y/Jf+dEzGUOiulPZob8KqlMzEOfKNpAUl6mrgC8ADpJdI3EO2rKdhhJM6V/9DUZvN6jj1f1JVF6fo37lYVftnuM59AXuIblTVoXl+7raSpltVnwWuByYk/MgcEdmcoU9pSAGIRVS4tKORNDxRlwCfA76LK6qL2mYnZ7jEsYQTJAMnALHPZq5KZXdU9RZVXVVim92kqiMyjHutqjYG2up3q+rVeX/WtpJmX1FbRORp4DPARNp2PWURX7iYsOHYxUZSI+tcXH/RH3JoF49ZuMSStPboRYEFct+zWTIcvP3frarrVbVZVa/LMMbpqro54Mn+80V4tqaZH3D7B8ar6grgHr/dkyEL/wjCifS+bjNjKKkj6qs8U1WFquqTAVfRyara1VZSQ6lVdTfZ9PjP+ZArU+3gZCCuFeQpAQUgXivKgzGSUlGtIHsHGusdciRIZiTNhw1bQ1g9/vk45TwjqYGQlQAjA2vh7zOSGkLiHMJl4e8gZ4JkRtJ8YAxhRdHeNJIaQtqjvQkrSDZdRPYYSQ1UqB5/MzClaA/ISPrhYwThBHIL5XoyklYOxgach/nAGiOpIaQ92g8nL0nAUGiTkdQQEsMrQBTNSGqgo3ozLSNnWvhG0srf6rsQNhQ6VUR2GkkNhzQAU9XBqnq+qmapSTqecHr8+ylQ1hOWT9ouYh7p7cixfqs+B5f9fmOG4c7GlS8TyPU030ha3dr5ZwMfB64BTufQnvOzMyYXjyJcVehCcqo9aiRtv5DupTghiGtou/Zoe5ZtVlV7EE6QrBWYKCKNNmvVRdArVPXXqrojpo5ovqoelWH8s1V1W6BaptWqemKR58NW0kPJMwy416+ePRJ8ZIaIbMq41fcJdNu/8Mp/RtKi18wDNwHfJl2d0eSM1wrleloD/NxmsPgEHaiqT2TQX1qvqidnuN6xqroo0Fb/HZvBKtjeVfV/MhJkgnfIp73mlQls3SRYqKrHVMM81VUxQS8A/o1sMosKTMl4oh4F9Gzn7TcB/yAi64ykxSXoSOAnOMc8GZM5ZmS4budArcmfAX5re2FxCXqaqs5p51Y7N6PraYi3ZduDOUV3OVHNsXtV7Qs8SvvLh2eRrcdTe1uTbwX+uugup6olqRdg+EvgYwHq2l/N2M1jNCAZr7sX+BsRecn2w+KS9BpVbQhwqt6Q0fXUV1VnZLzmflV9wPtYDUXd5lX11UC+yReypOap6oUZBXJbVPXRLO4u2+7zhRtxAgwESi5uyihI1o/0eaKPAN+u5gSSuipYRQcAdwT6QTaQQT1ZVetw+adp7NFdwEPAo0UsrjMcSpA7/JYZAnM96dPewyBVXZbiOu+q6k02e1Ww3Xvn+acDfs/ZZGskOxwYnPC9E4EbROQZo2d1bPfDCRPhOeB6eiWj62ks0CnmPetxYdrHRGSbUbN6SDqWcN08NvmVNO1q3pXoXqF7gOeA74vITKNkFZHUu2zGtMN5fjjmkq2R7BDgDNqOHk0CngQmich+o2P1raQDgbMCjvdaRvXkc3FKzuBcSsuBF4H/AuYWpUOIkTS7PTo40FgNZJCw8aHYk72Z8Brwiif7ZqOeAVX9bsDGXXNVdWAWkqrq8ara32bEVtLDyVEfMMIEMBPYSPqmY63Au0YzzE9a4rAyLHA3DzW6GEkJ3LgrlOtpIxmy8A1G0riS4VFAbcCe8bZlG0mDoj9hu3lMKVLjLiNpZeAUwqkn76RgjbuMpJWBUUCvQGMtp6DqyUbS4jSSnUO2rCeDkbQkjiVcI9lWXMFdq9HESErgRrKDAo21GVe6bDCSBlVkHku4KNo8YLVRxEgaEn0I63qaKiLNRhEjKRXaSLawjbuMpB8uziNcI9mVwFtGDyNpaHs0pOtpNhmyngxG0igchUsqCYEW4I/mesLySQPjbOCEQGM1AyN9B+VK+xELsBv4fTVVlBaFpGOAzoHG6gJ8o4K/6zzgWdvu82WP9iC6ZLhomCIi242k+cJJtF0yXES0AK/awSmf9ujAKpmvdbgkbCNpznAJ4bLwKx2zKXCj20KS1GvgV4s9qsD0apSBzPtKeibp2izmGdup0lBt3kl6Mc5lVA1YRZWGamty3o9+bBXN1TQRed9Imi8cD5xeRfboVLDYfd4wkg/U6oqOtbh6KyNpzjCaePXkomB+Nbqeck1SVe2D6+ZRNVt9NXcgyetKehpwapXMUaa2PEZSKiLrqRvV43p6w0iaPy38K6pojmaKyFYs6TlXOBKXmLwIp0Ff9EXkeaocQv5W0k5Azzzee1ab1DqTGAwGg8FgMBgMBoPBYDAYDAaDwWDAIk50mLJeP6Av0BUXUhSf6taM01B6X0R22LR3eEVvX6A7H4ThW4G9wDY/Jy2RJFXVOyNerwUWisjr7bzR7sBHcXH31oicyeUZxh4KjAMuxQnp9sXpQtUcNHaLfyhbgDeBycAkEVmb8lpD/HUOkP/wH/x+4OWk46rqKTjdAI1oLvGiiGwoIS90LS5EHEoB8KW0zyTiOY3DJaYP9fNef5A+ggL7PElX+vl4SUSWlRowDj8IcNPHquqiiGu0xvxY2nwQqvqIqq7L2B58qar+VZo236p6c8yYe1T1YynGuyNmvP2qenmJzw5W1bUaFl9p5zyf6Ofk3QzXXqOqD6rqoCypehqw5UzUa5riYYwDfgPcDxyd8X6GAg8BP1PVU1NkyRPqeyQcrz2vp8UobzZlIehHDpqT48jW3uhbwNOqelre80mvBX4GjAg05DWeqNUiMkFMi6GBGebkKuApwvTQGgeMV9UTc0lSb+s8Qvgq0QuBB1S1vspJegwpy3L8LvQI4fpn4W3Zb6lqXa5I6m/4L4BhZbrE9cAnq5ykvUgh6+7btt+PkzsKjc8BV+ZtJR2RgURp7MNOwO2q2rPKiXpRih3lLOBTZbqPLsBtqtq1Lkc+0E8l2FK24sotZgIbvOup3hvyVwKXxdTqj8a12plEcSpNG1IuRgf8mhsSvPdPgCMSHO5WAGtwbsBaXGO4IcS3NBoLnFGXo23oIzHveRv4CvBCW51DVHU88E3gaxF6pj09UYtC0qeAJ1OQ9ICvd3tCGfgxMW/bDXwP+KUnfbO/RndcWfoDOP95KQwAxuSFpMNiJMdbgX8Ukf8u+fRFtqvq3wPnEl1teraqiohoAUi6XkTeKGNH7JNiTK0nReR7bbzWBExT1fv8zndCRCHi6JocuUai6uzXAxNilwmRXcR37ji+QHKS5VTAHhiz1b+P85tGzcdi4nsADMsLSYfHvL4IpyefBAv8LznKJuuBgQQN3roTLbK2IuF8ROHompyUMJ8Y87aVKcp+twI7I17vUUXCvO1BT6J1GzbhGgnHYVPM6z1qcnJoGhDznndTjLcXaIywbed7g98QjbjmbrtwSSRJ5iMKnfJwcOrt/6IM9E0pxttf4uGtBh4Hnq5WReXAaE7op9YiyOz0jDk0NSdxmRz2UFoPa5jwDPAjEVli3EqM5cA7AXq6xh3uWvKw3XeP2VqagD0pxzzg0H8R+KyIfNkImg4iMhHnzH+qxPNPyq246FZTHkjaNSZKtD/CxozyBnwJuF5E/miUy0zUBcA9wGdxrqSWwxYCSRjhisLOupyQtC5mu09D0k3AHSKyxWgWhKj7gOdVdRouKeSruN5a3fy8xR2e4nJPN+RhJa2P2Tpa0khAikiTEbQsZN0mIj8ErgOe8B6S+hj3Yj3xGVTL63KioVoTExJtMZp0SOZ+ErIuVdUv4erN9iXIohoZc8idnQeSdkqwkrYaH9tEN1XtnbBieI/fukMQVf3pPy4/+E6gf0zgZXpdAeLPaiQtibuAq2N+5IKLDN1Lx7Ypvx64JeZwNQeYX1cAfYBWI2lJDCJZWccyXLk3HRTqvhxXBNk9Zl5/ISI76gogYKERD+NoXI5pmtr0WlxI78ci8naVkHk28F4HEnQ8LtssClOA3+W1sUMaol4EfCPDeLuB3+MSqasBs9pKFC8DQa/ChZ5PinnrNuBhEWmgAK3ESxLUl5xk7ZrXFFBvoNKx16+k5SbonwI/TUDQVuBfcNFAikJSIhJTzjWzNBar407i7a1PU9W7gR+RrKb/WeD7B6/sRSbpYMpX/lwkLMS5espB0M7e3PpX4gv2wIVWvyYiO/PebCzpweoc4vNQi642+A4u17Ym4ntOKEefKFXthit8vJ/4JJIDP5Y/F5F3KEBHPFLURe0ucaoXXGy5yDsJwH/gqjXrYuzvcnTRfhiXfJJ0Nb+zVNFgXY5P7gebLDUlJug5/n/ItMXbRj8grDRMJaJZRJp9Ek5H+UD7AY8Ctyf8yBLgHhGZQ46TnpMo1Ukbobl5EQ+yP67OaZCJJAdfQR8Dbkz4kbmeoHPJeWZ+HElrMmzbtRalKosN+mAKgs4C7haRhRSglfj+GJLWZvgeFkoNS9AanJjcFxN+ZDJwWxKC5mUlbY4hVC3ZRBC0WvoJdACu9qf4JIvFJODzIrKCFP3UKx2NMfmitcSX17ZFwBrjVpBV9DicplOvBG9/Abg9DUHzspI2xmTedyKZHy7N6mvpf8lxC06JMA7P+xV0fdoL5GE12RPjQqkjveJIpwR1U83Gv/iGHd7VFGcavQT8WRaC5oWku2IK7TqTXrupS4Iy6b1Gw1h8FFd0F4V5uEhS5tY7eSDpzhjCdMaJspJScKI+JlVvj3EwVqPrqpi37QC+maU/V95I2oDLLyRGbJWUasZRJsL2EqJmZqdyiPRjnNrhc8DE9l4oLyvpewk0RdPgOKKle9aVIOm+GE+DUF5N0ErC0UTLie/zqtv7C09S33dyZczbhiZtRuCToc+MIdPyEpWTexJ4GnpVEUl7x+xGK0JcKC++wjhJ7TNSrKZ9gFFEl0gviFjVG2NIej4VXBdPWBHdzjFemYaOImklCC/MjxG+HYArkU2Cq3BpfKWwxZ9IS9nHu2LGv0FVL02wog/HCX6VE+Wcuz4Jwtm7CKQOEoexqvp3KTtY7AP+U0RWBnogK3A5h6Mj3vNVVd0A/Mpr47cl6XIJLjpSH5P4sIrSBWJbie7INwj4iao+jgsBbuQDn2svXLXAVbhQYrMnUrns2FN9H9Y049f6H+rsmOYW3WLG6Q88pKo72rljN9YlbGl4YcqB1wK/DmiX7lTV54GLIxzHA3AaRLeq6jxgsydBDc7lNBzXx6l3zMrzbISxvwVXQXpWzC0PAf7Jr/6bcS60Gr/6DPD/zwL+AHynjKvd7cCtGXbXfxeRu2ifZGNv4OYA32FhXRnruN8OPOYfgC8QLdraCdeP/tKM11iMi46U+rE0quoc4BMk98f2LGGL/hgXNCh3aDrLKjazgnJVJ5Xr4DRVRPYGPuUvxpXEUsa81SdEZE3M+ybG2MdJ8DrwqwrNndjuV3kqJG9jek2ZwpjTy3TTT5Rx7N/gVIuT7BIvt+M6TcDjIrK7Qr0rS3EFfJWAjcCScjykZQlcRllX0w3AlyNO31nxW+A+T5wkorEP4xqcZcHLOHWUSsWcBBG+jsIqYE05SDpDRHaktI1qk9o4vnbpVpzCRXtVRnbgCvLSppDNAL6VYdvf61fRnQnturjnUlsGk2d2Qsmdmg7yjzfUBfzVHGieOrHEl2/wpGgt8XpTihX1DVW9AafVfjsugtQrRUb+WlwJw3gReSWj/uZPVbUR+Lr3HHRK8NHfHXYwa/I2oJZ4ns2UFqJt9XPXLZAkkOCk2men0MtqKFNAQvy4M0RERVWvCDhwCzDvgNDUYT7KEZ5Ipergl2TJN1TVo4ALgHE4J/1gXOpe7UGkbPKuoKXANE/QRSFEY1X1BFyb8kuB03GJF139dRtxbqt3cFGsn4vIW4ep/g2LIGmrf57b27huF5yMUJeAJN0DzBWRpgTf+2T/rMtFUgUWiMjW/wO//DR1377wMwAAAABJRU5ErkJggg=="
    };
    for (var lk in LOGO_NOW) logos[lk] = LOGO_NOW[lk];
    function pad(n) { return n < 10 ? "0" + n : String(n); }
    // ESPN's days are New York's: the one a time falls in
    function espnDay(t) { var d = new Date(t - 5 * 3600000); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()); }
    function dayStart(offset) { var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d.getTime(); }
    // What is shown: today, tomorrow, or what comes next (the two weeks after)
    function span() { if (dayOff === "next") return [dayStart(2), dayStart(16)]; if (dayOff === "past") return [dayStart(-7), dayStart(0)]; var f = dayStart(dayOff); return [f, dayStart(dayOff + 1)]; }
    function espnDaysIn(from, to) {
        var out = [], seen = {};
        for (var t = from - 3600000; t < to + 3600000; t += 6 * 3600000) { var d = espnDay(t); if (!seen[d]) { seen[d] = 1; out.push(d); } }
        return out;
    }

    var slots = 0, waiting = [];
    function limited(fn) {
        return new Promise(function (resolve, reject) {
            waiting.push(function () {
                slots++;
                fn().then(function (v) { slots--; pump(); resolve(v); }, function (e) { slots--; pump(); reject(e); });
            });
            pump();
        });
    }
    // twelve at a time: ESPN answers each in a fraction of a second, and six at a time made 173 requests take 23 s on an LG
    function pump() { while (slots < 12 && waiting.length) waiting.shift()(); }
    /* (2.0) The scoreboards through APL TV's data server (core.js TV.cloud): up to 16 in one request, each cut there to
       what is read here, in ESPN's own shape. A day of Sports asked ESPN about 170 times, 8 to 20 times more to download
       and read. A board the server has not (or the server down): ESPN itself, as before. */
    var batch = null;
    /* (2.0.1) What the screen asks ESPN itself (a league's days, its teams, a team's matches, a match's page, the team
       search). ESPN refusing it (403 "Access Denied": the screen's address is blocked, #92): the same through APL TV's
       data server, and from then on through it first. */
    var espnRefused = false;
    function espnJSON(url, opts) {
        function viaServer() { return TV.cloud.get("/v1/espn-get?u=" + encodeURIComponent(url), { timeout: (opts && opts.timeout) || 15000, noProxy: true }); }
        var server = TV.cloud && TV.cloud.ok();
        if (espnRefused && server) return viaServer().then(null, function () { return TV.fetchJSON(url, opts); });
        return TV.fetchJSON(url, opts).then(null, function (e) {
            // (2.5) or no answer at all: refused, then asked again through a helper that does not answer, the refusal itself is lost
            if (!e || (e.status && e.status !== 403) || !server) throw e;
            if (!e.status) return viaServer().then(null, function () { throw e; });
            if (!espnRefused) TV.log("sports: ESPN refuses this screen's address: its pages through APL TV's server");
            espnRefused = true;
            return viaServer().then(null, function () { throw e; });
        });
    }
    function espnBoard(key, direct) {
        if (!TV.cloud || !TV.cloud.ok()) return limited(direct);
        return new Promise(function (resolve, reject) {
            if (!batch) { batch = []; setTimeout(sendBatch, 40); }
            batch.push({ key: key, direct: direct, resolve: resolve, reject: reject });
        });
    }
    /* (2.4.2) A server with /v1/boards: the competitions of one day in one request (up to 120), the set sorted so the
       screens following the same ones ask the same address (one answer at the server's edge, and kept by the browser
       as long as the day allows). Before: 16 a request, 5 requests for a day of 70 competitions; 60 a request: the
       server asks ESPN 8 at a time, an answer within a few seconds */
    var BOARDS_MAX = 60;
    function boardsOk() { var k = TV.cloud.known(); return !!(k && k.boards); }
    function sendBatch() {
        var all = batch || [];
        batch = null;
        if (boardsOk()) {
            var byDay = {};
            all.forEach(function (it) { var at = it.key.lastIndexOf("/"), d = it.key.slice(at + 1); (byDay[d] = byDay[d] || []).push(it); });
            Object.keys(byDay).forEach(function (d) {
                var items = byDay[d].sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
                for (var i = 0; i < items.length; i += BOARDS_MAX) (function (part) {
                    function direct(it) { limited(it.direct).then(it.resolve, it.reject); }
                    limited(function () {
                        return TV.cloud.get("/v1/boards?d=" + d + "&l=" + part.map(function (it) { return encodeURIComponent(it.key.slice(0, it.key.lastIndexOf("/"))).replace(/%2F/g, "/"); }).join(","), { timeout: 25000, noProxy: true });
                    }).then(function (j) {
                        var r = (j && j.r) || {};
                        part.forEach(function (it) { var b = r[it.key.slice(0, it.key.lastIndexOf("/"))]; if (b && b.events) it.resolve(b); else direct(it); });
                    }, function (e) { TV.cloud.down(e); part.forEach(direct); });
                })(items.slice(i, i + BOARDS_MAX));
            });
            return;
        }
        for (var i = 0; i < all.length; i += 16) (function (items) {
            function direct(it) { limited(it.direct).then(it.resolve, it.reject); }
            limited(function () {
                return TV.cloud.get("/v1/espn?q=" + items.map(function (it) { return encodeURIComponent(it.key).replace(/%2F/g, "/"); }).join(","), { timeout: 20000, noProxy: true });
            }).then(function (j) {
                var r = (j && j.r) || {};
                items.forEach(function (it) { if (r[it.key] && r[it.key].events) it.resolve(r[it.key]); else direct(it); });
            }, function (e) {
                TV.cloud.down(e);
                items.forEach(direct);
            });
        })(all.slice(i, i + 16));
    }
    /* (2.3) The sports of people and fields (SPORTS' ev) come from APL TV's data server only, up to 16 boards a request
       (/v1/events). A server without them (the one before 2.3, /v1/info says so): those sports are simply not there.
       Asked when Sports opens (or the scores over the video), again after 30 minutes if it had none. */
    var evOk = null, evAt = 0, evP = null, evBatch = null, evWait = 0;
    function evCheck() {
        if (evP) return evP;
        if (evOk === true || (evOk === false && Date.now() - evAt < 30 * 60000) || !TV.cloud) return Promise.resolve(!!evOk);
        evAt = Date.now();
        evP = TV.cloud.info().then(function (j) { return !!(j && j.events); }, function () { return false; }).then(function (ok) {
            evP = null;
            var was = evOk;
            evOk = ok;
            if (ok && !was) {
                TV.log("sports: the data server has motorsport, tennis, golf, MMA and cricket");
                if ((was === false || evWait === 2) && visible && !loading) load(false);          // the page was drawn without them
            }
            if (setup.open && ok !== !!was) drawSetup();
            return ok;
        });
        return evP;
    }
    function shownSport(sp) { return !sp.ev || !!sp.tsdb || evOk === true; }
    function evAsk(key) {
        if (!evOk) return Promise.reject(new Error("not on the data server"));
        return new Promise(function (resolve, reject) {
            if (!evBatch) { evBatch = []; setTimeout(sendEvBatch, 40); }
            evBatch.push({ key: key, resolve: resolve, reject: reject });
        });
    }
    function sendEvBatch() {
        var all = evBatch || [];
        evBatch = null;
        for (var i = 0; i < all.length; i += 16) (function (items) {
            limited(function () {
                return TV.cloud.get("/v1/events?q=" + items.map(function (it) { return encodeURIComponent(it.key).replace(/%2F/g, "/"); }).join(","), { timeout: 20000, noProxy: true });
            }).then(function (j) {
                var r = (j && j.r) || {};
                items.forEach(function (it) { if (r[it.key]) it.resolve(r[it.key]); else if (CRICKET_DAY.test(it.key)) cricketDirect(it, "no board"); else it.reject(new Error("no board")); });
            }, function (e) { items.forEach(function (it) { if (CRICKET_DAY.test(it.key)) cricketDirect(it, e && e.message); else it.reject(e); }); });
        })(all.slice(i, i + 16));
    }
    /* (2.5, #84) Cricket's day the data server has not (ESPN refused it its page from 2.3 on: no cricket anywhere, an
       Indian viewer on LG saw none): ESPN's own panel of the day's matches, made here into the server's shape (its
       slimCricket, tools/data/worker.js): each match in its competition, a national team's tour in International Cricket */
    var CRICKET_DAY = /^cricket\/all\/(\d{8})$/, cricketSaid = false;
    function cricketDirect(it, why) {
        var d = CRICKET_DAY.exec(it.key)[1];
        limited(function () { return espnJSON(API + "cricket/scorepanel?dates=" + d, { timeout: 20000, noProxy: !TV.HELPED }); }).then(function (j) {
            var b = cricketBoard(j);
            if (!cricketSaid) { cricketSaid = true; TV.log("sports: cricket from ESPN itself (the data server: " + why + "), " + b.events.length + " matches on " + d); }
            it.resolve(b);
        }, function (e) { it.reject(e); });
    }
    function cricketBoard(j) {
        var events = [];
        function slimTeam(t) {
            if (!t) return t;
            var o = { id: t.id, displayName: t.displayName, name: t.name, shortDisplayName: t.shortDisplayName, location: t.location, color: t.color, alternateColor: t.alternateColor };
            if (t.logo) o.logo = t.logo; else if (t.logos && t.logos[0]) o.logos = [{ href: t.logos[0].href }];
            return o;
        }
        ((j && j.scores) || []).forEach(function (s) {
            var l = (s.leagues && s.leagues[0]) || {};
            (s.events || []).forEach(function (e) {
                var c = (e.competitions && e.competitions[0]) || {}, cl = c["class"] || {}, st = e.status || c.status || {}, ty = st.type || {};
                var intl = !!cl.internationalClassId && cl.internationalClassId !== "0";
                var women = (c.competitors || []).some(function (x) { return /\bwomen\b/i.test((x.team && x.team.displayName) || ""); });
                var ev = { id: e.id, date: e.date, status: { displayClock: st.displayClock, period: st.period, type: { state: ty.state, name: ty.name } }, sd: ty.shortDetail || "",
                    league: intl ? { id: women ? "intlw" : "intl", name: women ? "Women's International Cricket" : "International Cricket" } : { id: String(l.id || ""), name: l.name || l.abbreviation || "" },
                    note: [intl ? l.name : "", c.description].filter(Boolean).join(" · "),
                    competitions: [{ competitors: (c.competitors || []).map(function (x) {
                        return { homeAway: x.homeAway, score: String(x.score || "").replace(/\s*\([^)]*\)\s*$/, ""), winner: x.winner === true || x.winner === "true", team: slimTeam(x.team) };
                    }), broadcasts: [] }] };
                if (c.venue) ev.competitions[0].venue = { fullName: c.venue.fullName, address: c.venue.address && { city: c.venue.address.city } };
                events.push(ev);
            });
        });
        return { events: events };
    }

    /* (2.4) Boxing and wrestling: TheSportsDB's schedule (www.thesportsdb.com, its free key "123", 30 requests a minute,
       3 events a day a league), read here: a league's UTC day in one request, one request every 2.2 s, kept (a day gone
       12 h, one to come 3 h, today 20 min). Made into the data server's shape for readEv: a card a fight night or a show,
       "A vs B" its main fight. */
    var TSDB = "https://www.thesportsdb.com/api/v1/json/123/eventsday.php", tsdbMemo = {}, tsdbQ = [], tsdbBusy = false;
    function tsdbNext() {
        if (tsdbBusy || !tsdbQ.length) return;
        tsdbBusy = true;
        var job = tsdbQ.shift();
        // a browser: its "too many requests" (no CORS answer) not taken for a site to read through the relay for good
        TV.fetchJSON(job.url, { timeout: 15000, noProxy: !TV.HELPED }).then(job.ok, job.ko).then(function () { setTimeout(function () { tsdbBusy = false; tsdbNext(); }, 2200); });
    }
    function tsdbDay(id, d) {
        var k = id + "/" + d, c = tsdbMemo[k], now = Date.now(), t0 = Date.parse(d + "T00:00:00Z");
        var keep = t0 + 86400000 < now - 6 * 3600000 ? 12 * 3600000 : t0 > now ? 3 * 3600000 : 20 * 60000;
        if (c && c.p) return c.p;
        if (c && now - c.at < keep) return Promise.resolve(c.list);
        var p = new Promise(function (ok, ko) { tsdbQ.push({ url: TSDB + "?d=" + d + "&l=" + id, ok: ok, ko: ko }); tsdbNext(); }).then(function (j) {
            var list = (j && j.events) || [];
            tsdbMemo[k] = { at: Date.now(), list: list };
            return list;
        }, function (e) {
            tsdbMemo[k] = c && c.list ? { at: c.at, list: c.list } : null;
            if (c && c.list) return c.list;
            throw e;
        });
        tsdbMemo[k] = { at: c ? c.at : 0, list: c && c.list, p: p };
        return p;
    }
    function tsdbEvent(x, sp) {
        var t = Date.parse(String(x.strTimestamp || (x.dateEvent + "T" + (x.strTime || "00:00:00"))).replace(/(\+00:00)?$/, "Z")), now = Date.now();
        if (!t) return null;
        var name = String(x.strEvent || ""), done = /^(FT|AOT|AP|Match Finished)$/i.test(x.strStatus || "") || !!String(x.strResult || "").trim(), off = /^yes$/i.test(x.strPostponed || "");
        var st = off || done || now > t + 5 * 3600000 ? "post" : now >= t ? "in" : "pre";
        var vs = /^(.+?)\s+vs\.?\s+(.+)$/i.exec(name.replace(/^.*?:\s*/, "")), m = [];
        if (vs && sp.id === "boxing") m.push({ id: "f" + x.idEvent, t: new Date(t).toISOString(), st: st, sn: "", r: "", a: ["", vs[1], lastName(vs[1]), "", [], 0], b: ["", vs[2], lastName(vs[2]), "", [], 0] });
        return { id: "tsdb" + x.idEvent, kind: "card", name: name, short: name.replace(/\s*#\d+.*$/, "") || name, date: new Date(t).toISOString(), end: "", st: st,
                 sn: off ? "STATUS_POSTPONED" : st === "post" ? "STATUS_FINAL" : "", sd: "", loc: x.strVenue || "", city: String(x.strCity || "").split(",")[0], ctry: x.strCountry || "",
                 bc: x.strTVStation ? [x.strTVStation] : [], m: m, al: S.fold(name.replace(/\s*#\d+.*$/, "")) };
    }
    // an ESPN day (US Eastern) is the UTC day and the first hours of the next one
    function tsdbBoard(sp, lg, day) {
        var d0 = day.slice(0, 4) + "-" + day.slice(4, 6) + "-" + day.slice(6, 8), d1 = new Date(Date.parse(d0 + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
        return Promise.all([tsdbDay(lg[0], d0), tsdbDay(lg[0], d1)]).then(function (r) {
            var seen = {}, events = [];
            r[0].concat(r[1]).forEach(function (x) {
                var e = !seen[x.idEvent] && tsdbEvent(x, sp);
                seen[x.idEvent] = 1;
                if (e && espnDay(Date.parse(e.date)) === day) events.push(e);
            });
            return { events: events };
        });
    }

    function team(x) {
        var t = x.team || {};
        var sc = x.score && typeof x.score === "object" ? x.score.displayValue : x.score;        // a team's schedule: { value, displayValue }
        return { id: t.id, name: t.displayName || t.name || "", short: t.shortDisplayName || t.displayName || t.name || "", nick: t.name || "", loc: t.location || "",
                 logo: t.logo || (t.logos && t.logos[0] && t.logos[0].href) || "", color: t.color || "", alt: t.alternateColor || "",
                 score: sc === undefined || sc === null ? "" : String(sc), winner: !!x.winner };
    }
    /* "all": the league of a match, from its link (".../league/17567"); one ESPN has not been seen before keeps its name */
    function leagueOf(e, sp) {
        // (2.3) cricket: the competition as the data server names it
        if (e.league && e.league.id) return leagueBySlug(sp, String(e.league.id), e.league.name, true);
        var href = (e.links && e.links[0] && e.links[0].href) || "", m = /\/league\/(\d+)/.exec(href), id = m ? m[1] : "";
        for (var i = 0; i < sp.leagues.length; i++) if (sp.leagues[i][0] === id) return sp.leagues[i];
        var slug = (e.season && e.season.slug) || "", name = slug.replace(/-/g, " ").replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }) || sp.label;
        var lg = [id || slug || "other", name];
        sp.leagues.push(lg);
        return lg;
    }
    function readEvent(e, sp, lg) {
        if (e.kind) return readEv(e, sp, lg || leagueOf(e, sp));          // (2.3) a race, a tournament, a fight night
        if (!lg) lg = leagueOf(e, sp);
        var c = e.competitions && e.competitions[0];
        if (!c || !c.competitors || c.competitors.length !== 2) return null;
        var home = c.competitors[0].homeAway === "away" ? c.competitors[1] : c.competitors[0], away = home === c.competitors[0] ? c.competitors[1] : c.competitors[0];
        if (leftOut(home.team) || leftOut(away.team)) return null;
        var st = e.status || c.status || {}, ty = st.type || {}, bc = [], geo = [];
        (c.broadcasts || []).forEach(function (b) { (b.names || []).forEach(function (n) { if (n && bc.indexOf(n) < 0) bc.push(n); }); });
        // (2.4.2) ESPN's broadcasters and their country (the data server's, and ESPN's own answer): [name, "US"]
        (c.geoBroadcasts || []).forEach(function (g) { var n = g.media && g.media.shortName; if (n && g.region && geo.length < 8) geo.push([n, String(g.region).toUpperCase()]); });
        var start = Date.parse(e.date);
        if (!start) return null;
        return { id: sp.id + ":" + e.id, sport: sp.id, lkey: sp.id + "/" + lg[0], league: lg, start: start, state: ty.state || "pre", status: ty.name || "",
                 clock: st.displayClock || "", period: st.period || 0, home: team(home), away: team(away), venue: (c.venue && c.venue.fullName) || "", city: (c.venue && c.venue.address && c.venue.address.city) || "",
                 bc: bc.slice(0, 4), geo: geo, note: (c.notes && c.notes[0] && c.notes[0].headline) || e.note || "", detail: e.sd || "",
                 post: /^post/.test((e.season && e.season.slug) || "") || (e.seasonType && +e.seasonType.type === 3) || false };    // (2.4.1) the playoffs (period()); a team's schedule: seasonType
    }
    // (2.3) a board's matches: an event of a person's or a field's sport can be several (a session each, your players' matches)
    function readAll(j, sp, lg) {
        var out = [];
        ((j && j.events) || []).forEach(function (e) { var r = readEvent(e, sp, lg); if (r && r.length !== undefined) out = out.concat(r); else if (r) out.push(r); });
        return out;
    }
    /* ---------- (2.3) motor racing, tennis, golf, MMA (worker.js slimEvent) ----------
       Each one made into matches as the page knows them: "home" is the event, "away" its series, both named in a TV
       guide's title ("Formule 1 : Grand Prix d'Abu Dhabi", "UFC Fight Night: Adesanya vs Kopylov"); m.ev is what its card
       and its page show. A race weekend: a card a session. A tennis or golf tournament: one card on each of its days
       (ev.span). A fight night: one card. The matches and fights of the players you follow: a card each (ev.kind "duel"),
       the two players in place of the clubs. */
    var SERIES = { "racing/f1": "formula 1|formule 1|formel 1|formula uno|formula one|f1", "racing/irl": "indycar|indy car", "racing/nascar-premier": "nascar",
                   "tennis/atp": "tennis|atp", "tennis/wta": "tennis|wta", "golf/pga": "golf|pga tour|pga", "golf/lpga": "golf|lpga", "mma/ufc": "ufc|mma",
                   "mma/pfl": "pfl|professional fighters league", "boxing/4445": "boxing|boxe|boxen|boxeo|boks|pugilato",
                   "wrestling/4444": "wwe|raw|smackdown|nxt|catch|wrestling", "wrestling/4563": "aew|dynamite|collision|wrestling" };
    // a name's last words too ("Etihad Airways Abu Dhabi Grand Prix": "abu dhabi grand prix"; "Rolex Paris Masters": "paris masters")
    function tailOf(n) { var w = S.fold(n).split(" ").filter(Boolean); return [w.slice(-2).join(" "), w.slice(-3).join(" "), w.slice(-4).join(" ")].filter(function (x, i, a) { return x.length >= 6 && a.indexOf(x) === i; }).join("|"); }
    function person(p, sets, won) {
        return { id: String(p[0] || ""), name: p[1] || "", short: p[2] || p[1] || "", nick: "", loc: lastName(p[1] || ""), logo: p[3] || "", color: "", alt: "",
                 score: sets ? String(won) : "", winner: false, al: "" };
    }
    function readEv(e, sp, lg) {
        var start = Date.parse(e.date), lk = sp.id + "/" + lg[0], out = [], now = Date.now();
        if (!start) return out;
        var place = e.city || (String(e.loc || "").split(",").length > 2 ? String(e.loc).split(",").slice(-2, -1)[0] : "") || "";
        var title = String(e.name || "").replace(/\s+(pres\.|presented)\s.*$/i, ""), list = e.m || [];
        var info = { kind: e.kind, name: title, short: e.short || title, loc: e.loc || "", city: e.city || "", ctry: e.ctry || "", from: start, end: Date.parse(e.end) || start,
                     st: e.st, ses: e.ses || [], lead: e.lead || [], m: list, rd: e.rd || 0, lk: lk };
        var mainFight = e.kind === "card" && list.length ? list[list.length - 1] : null;
        function host() {
            return { id: "ev-" + e.id, name: title, short: info.short, nick: "", loc: String(place).trim(), logo: logos[lk] || "", color: "", alt: "", score: "", winner: false,
                     al: [tailOf(title), e.al || ""].concat(mainFight ? [lastName(mainFight.a[1]), lastName(mainFight.b[1])].map(S.fold) : []).filter(Boolean).join("|") };
        }
        function series() { return { id: "lg-" + lk, name: lg[1], short: lg[1], nick: "", loc: "", logo: logos[lk] || "", color: "", alt: "", score: "", winner: false, al: SERIES[lk] || "" }; }
        function match(id, t, st, sn, ev) {
            return { id: sp.id + ":" + id, sport: sp.id, lkey: lk, league: lg, start: t, state: st || "pre", status: sn || "", clock: "", period: 0, home: host(), away: series(),
                     venue: e.loc || "", city: e.city || "", bc: e.bc || [], note: "", ev: ev };
        }
        if (e.kind === "race") {
            info.ses.forEach(function (s, i) {
                var t = Date.parse(s.t);
                if (!t) return;
                var m = match(e.id + "-" + i, t, s.st, s.sn, info);
                m.sess = i;
                out.push(m);
            });
            return out;
        }
        // the matches and fights of the players you follow
        list.forEach(function (x) {
            if (!favTeam({ id: x.a[0] }, sp.id) && !favTeam({ id: x.b[0] }, sp.id)) return;
            var t = Date.parse(x.t) || start, sa = x.a[4] || [], sb = x.b[4] || [], wa = 0, wb = 0;
            for (var k = 0; k < Math.min(sa.length, sb.length); k++) { if (sa[k] > sb[k]) wa++; else if (sb[k] > sa[k]) wb++; }
            // a set being played is not won yet
            if (x.st === "in" && sa.length) { if (sa[sa.length - 1] > sb[sb.length - 1]) wa--; else if (sb[sb.length - 1] > sa[sa.length - 1]) wb--; }
            var tennis = sp.id === "tennis", a = person(x.a, tennis, Math.max(0, wa)), b = person(x.b, tennis, Math.max(0, wb));
            a.winner = !!x.a[5]; b.winner = !!x.b[5];
            out.push({ id: sp.id + ":" + x.id, sport: sp.id, lkey: lk, league: lg, start: t, state: x.st || "pre", status: x.sn || "", clock: x.clk || "", period: x.p || 0,
                       home: a, away: b, venue: e.loc || "", city: e.city || "", bc: e.bc || [], note: x.r || "", sets: tennis ? sa.map(function (v, k) { return [v, sb[k]]; }) : null,
                       ev: { kind: "duel", tour: info, r: x.r || "" } });
        });
        if (e.kind === "card") { out.push(match(e.id, start, e.st, e.sn, info)); return out; }
        // a tournament: the time of the match in play or of the next one (its channel is found at that hour), else its start
        var live = list.filter(function (x) { return x.st === "in"; }), next = list.filter(function (x) { return x.st === "pre" && Date.parse(x.t) > now - 3600000; })
            .sort(function (x, y) { return Date.parse(x.t) - Date.parse(y.t); })[0];
        var golfOn = e.kind === "golf" && e.st === "in" && !/complete|suspend|delay|postpone/i.test(e.sd || ""), st, at;
        if (live.length || golfOn) { st = "in"; at = now - 10 * 60000; }
        else if (next) { st = "pre"; at = Date.parse(next.t); }
        else if (e.st === "in") { st = "post"; at = now - 3600000; }          // the day's play is over (statusOf: its round, not Final)
        else { st = e.st; at = start; }
        info.span = true;
        info.live = live.length;
        out.push(match(e.id, at, st, e.sn, info));
        return out;
    }
    /* ---------- 365Scores: what ESPN doesn't have ----------
       webws.365scores.com (its site's own API, no key): a competition's games over a span in one request, the
       standings for the clubs, a club's fixtures. Logos from its image server. */
    var S365 = "https://webws.365scores.com/web/", TZ = "";
    try { TZ = (TV.clock && TV.clock.zone()) || global.Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    function is365(lg) { return !!lg && String(lg[0]).indexOf("s365:") === 0; }
    function q365() { return "appTypeId=5&langId=1&userCountryId=5" + (TZ ? "&timezoneName=" + encodeURIComponent(TZ) : ""); }
    function img365(kind, id, ver) { return "https://imagecache.365scores.com/image/upload/f_png,w_160,h_160,c_limit,q_auto:eco,dpr_1,d_" + kind + ":default1.png/v" + (ver || 1) + "/" + kind + "/" + id; }
    function dmy(t) { var d = new Date(t); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear(); }
    function team365(c) {
        var col = function (x) { x = String(x || "").replace("#", ""); return /^7f97ab$/i.test(x) ? "" : x; };
        return { id: "365-" + c.id, name: c.name || "", short: c.name || "", nick: c.name || "", loc: "", logo: img365("Competitors", c.id, c.imageVersion),
                 color: col(c.color), alt: col(c.awayColor), score: c.score >= 0 ? String(c.score) : "", winner: !!c.isWinner };
    }
    /* 365Scores' numbers of the competitions ESPN has: a 365Scores club's European matches (the Ekstraklasa's) go in
       the app's own competition (its name, the rights where you live), and ESPN's own match takes their place (espnTwin) */
    var ESPN_OF_365 = { 572: "uefa.champions", 573: "uefa.europa", 7685: "uefa.europa.conf", 472: "uefa.super_cup", 321: "club.friendly" };
    function league365(sp, compId, name) {
        for (var i = 0; i < sp.leagues.length; i++) if (sp.leagues[i][0] === "s365:" + compId) return sp.leagues[i];
        if (sp.id === "soccer" && ESPN_OF_365[compId]) return leagueBySlug(sp, ESPN_OF_365[compId], name);
        return leagueBySlug(sp, "s365:" + compId, name);
    }
    function read365(g, sp, lg) {
        var h = g.homeCompetitor, a = g.awayCompetitor, start = Date.parse(g.startTime);
        if (!h || !a || !start || leftOut(h) || leftOut(a)) return null;
        lg = lg || league365(sp, g.competitionId, g.competitionDisplayName);
        var st = g.statusGroup === 4 ? "post" : g.statusGroup === 3 ? "in" : "pre", txt = String(g.statusText || "");
        return { id: sp.id + ":365-" + g.id, sport: sp.id, lkey: sp.id + "/" + lg[0], league: lg, start: start, state: st, src: "365",
                 status: /postpon/i.test(txt) ? "STATUS_POSTPONED" : /cancel|abandon/i.test(txt) ? "STATUS_CANCELED" : "", live: g.shortStatusText || txt,
                 clock: g.gameTimeDisplay || "", period: 0, home: team365(h), away: team365(a), venue: "", bc: [], note: g.roundName && g.roundName !== "Round" ? g.roundName : "" };
    }
    /* A competition's games from one day to another (one request for the whole span) */
    function range365(sp, lg, from, to) {
        var k = sp.id + "/" + lg[0] + "/" + from + "/" + to, c = cache[k];
        if (c && Date.now() - c.at < (hot(c.list) ? 25000 : 10 * 60000)) return Promise.resolve(c.list);
        if (pending[k]) return pending[k];
        pending[k] = limited(function () {
            return TV.fetchJSON(S365 + "games/?" + q365() + "&competitions=" + lg[0].slice(5) + "&startDate=" + dmy(from) + "&endDate=" + dmy(to - 1), { timeout: 15000 });
        }).then(function (j) {
            var list = ((j && j.games) || []).map(function (g) { return read365(g, sp, lg); }).filter(Boolean);
            cache[k] = { at: Date.now(), list: list };
            delete pending[k];
            if (!logos[sp.id + "/" + lg[0]]) { logos[sp.id + "/" + lg[0]] = img365("Competitions", lg[0].slice(5), 1); TV.save("sportsLogos", logos); }
            return list;
        }, function (e) {
            delete pending[k];
            TV.log("sports: 365 " + lg[0] + ": " + e.message);
            if (c) return c.list;
            throw e;
        });
        return pending[k];
    }

    /* One league, one ESPN day. Kept: 30 min for a day without matches, 10 min, 30 s around a match in play */
    function hot(list) {
        var now = Date.now();
        for (var i = 0; i < list.length; i++) {
            var m = list[i];
            if (m.state === "in" || (m.state === "pre" && m.start - now < 20 * 60000 && now - m.start < 3 * 3600000)) return true;
        }
        return false;
    }
    // (2.4) college basketball: ESPN's board gives its few featured games; all of Division I asked of ESPN itself, by day
    var ALL_GAMES = { "basketball/mens-college-basketball": "&groups=50&limit=400", "basketball/womens-college-basketball": "&groups=50&limit=400" };
    function league(sp, lg, day) {
        var path = lg ? lg[0] : "all", k = sp.id + "/" + path + "/" + day, c = cache[k];
        if (c && Date.now() - c.at < (!c.list.length ? 30 * 60000 : hot(c.list) ? 25000 : 10 * 60000)) return Promise.resolve(c.list);
        if (pending[k]) return pending[k];
        function board() {
            return espnBoard(k, function () {
                return espnJSON(API + sp.id + "/" + path + "/scoreboard?dates=" + day, { timeout: 15000 });
            });
        }
        // all of Division I not read (a browser ESPN does not let read it): the featured games, as before
        pending[k] = (sp.tsdb ? tsdbBoard(sp, lg, day) : sp.ev ? evAsk(k) : ALL_GAMES[sp.id + "/" + path] ? limited(function () {
            return espnJSON(API + sp.id + "/" + path + "/scoreboard?dates=" + day + ALL_GAMES[sp.id + "/" + path], { timeout: 20000, noProxy: !TV.HELPED });
        }).then(null, board) : board()).then(function (j) {
            var list = readAll(j, sp, lg);
            cache[k] = { at: Date.now(), list: list };
            delete pending[k];
            // the logo drawn for a dark background, when ESPN has one
            var l0 = j && j.leagues && j.leagues[0], ls = (l0 && l0.logos) || [], href = "";
            ls.forEach(function (x) { if (!href || (x.rel && x.rel.indexOf("dark") >= 0)) href = x.href || href; });
            if (lg && href && !LOGO_NOW[sp.id + "/" + lg[0]] && logos[sp.id + "/" + lg[0]] !== href) { logos[sp.id + "/" + lg[0]] = href; TV.save("sportsLogos", logos); logoLearned(sp.id + "/" + lg[0], href); }
            return list;
        }, function (e) {
            delete pending[k];
            TV.log("sports: " + sp.id + "/" + path + " " + day + ": " + e.message);
            if (c) return c.list;
            throw e;
        });
        return pending[k];
    }
    /* One league, one month: ESPN gives a whole month in one answer (limit=500), where what comes next asked every
       day of every league one by one (up to 14 requests a competition, the screen waited for all of them) */
    function month(sp, lg, ym) {
        var k = sp.id + "/" + lg[0] + "/m" + ym, c = cache[k];
        if (c && Date.now() - c.at < (hot(c.list) ? 25000 : 10 * 60000)) return Promise.resolve(c.list);
        if (pending[k]) return pending[k];
        pending[k] = (sp.ev ? evAsk(sp.id + "/" + lg[0] + "/" + ym) : espnBoard(sp.id + "/" + lg[0] + "/" + ym, function () {
            return espnJSON(API + sp.id + "/" + lg[0] + "/scoreboard?dates=" + ym + "&limit=500", { timeout: 20000 });
        })).then(function (j) {
            var list = readAll(j, sp, lg);
            cache[k] = { at: Date.now(), list: list };
            delete pending[k];
            return list;
        }, function (e) {
            delete pending[k];
            TV.log("sports: " + sp.id + "/" + lg[0] + " " + ym + ": " + e.message);
            if (c) return c.list;
            throw e;
        });
        return pending[k];
    }
    function monthsIn(days) { var out = []; days.forEach(function (d) { var ym = d.slice(0, 6); if (out.indexOf(ym) < 0) out.push(ym); }); return out; }
    /* The same match keeps the same object: cards and the match page hold it */
    function keep(m) {
        var o = store[m.id];
        if (!o) { store[m.id] = m; if (m.state === "in") m.liveAt = Date.now(); return m; }
        // (2.4.1) when it ended, if it was seen in play minutes before (carried())
        if (o.state === "in" && m.state === "post" && !o.endAt && Date.now() - (o.liveAt || 0) < 10 * 60000) o.endAt = Date.now();
        for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) o[k] = m[k];
        if (o.state === "in") o.liveAt = Date.now();
        return o;
    }
    // A team's schedule says where a match is played: the same object stays, a fresher scoreboard is not overwritten
    function keepSoft(m) { return store[m.id] || keep(m); }
    function byTime(a, b) { return a.start - b.start || (a.home.name < b.home.name ? -1 : 1); }
    function isLive(m) { return m.state === "in"; }
    // still "to come" six hours after its start, neither postponed nor cancelled: ESPN never updated it
    function stale(m) { return m.state === "pre" && m.start < Date.now() - 6 * 3600000 && !/POSTPONED|CANCEL|DELAY|SUSPEND/.test(m.status || ""); }
    // A competition's place in the page's order (sports, then leagues as listed)
    function leagueRank(m) {
        for (var i = 0, n = 0; i < SPORTS.length; i++) {
            if (SPORTS[i].id !== m.sport) { n += SPORTS[i].leagues.length; continue; }
            var j = SPORTS[i].leagues.indexOf(m.league);
            return n + (j < 0 ? SPORTS[i].leagues.length : j);
        }
        return 9999;
    }
    function activeKey(m) { var sp = sportOf(m.sport); return !!sp && follows(sp, m.league); }
    /* A competition met in a team's schedule (PSG in the Champions League when only Ligue 1 is followed) */
    function leagueBySlug(sp, slug, name, named) {
        for (var i = 0; i < sp.leagues.length; i++) if (sp.leagues[i][0] === slug) return sp.leagues[i];
        var lg = named ? [slug, name || slug] : [slug, name || slug, "x"];       // (2.3) named: cricket's, as rugby's (shown when all are)
        sp.leagues.push(lg);
        return lg;
    }

    /* ---------- your teams: today's match, or the next one wherever it is played ---------- */
    var scheds = {};
    function scheduleUrl(t, past) {
        var sp = sportOf(t.s);
        if (String(t.id).indexOf("365-") === 0) return S365 + "games/" + (past ? "results" : "fixtures") + "/?" + q365() + "&competitors=" + String(t.id).slice(4);
        if (!sp || sp.all || sp.ev || !t.l) return "";                      // rugby: ESPN gives no team schedule (2.3: nor the players')
        return API + t.s + "/" + (t.s === "soccer" ? "all" : t.l.split("/")[1]) + "/teams/" + t.id + "/schedule" + (t.s === "soccer" && !past ? "?fixture=true" : "");
    }
    // past: the season's results (football's schedule gives the fixtures to come only)
    function schedule(t, past) {
        past = !!past && (t.s === "soccer" || String(t.id).indexOf("365-") === 0);
        var url = scheduleUrl(t, past), k = t.s + ":" + t.id + (past ? ":past" : ""), c = scheds[k];
        if (!url) return Promise.resolve([]);
        if (c && c.p) return c.p;
        if (c && Date.now() - c.at < 3 * 3600000) return Promise.resolve(c.list);
        var sp = sportOf(t.s), home = leagueBySlug(sp, t.l.split("/")[1], "");
        var p = limited(function () { return (url.indexOf(API) === 0 ? espnJSON : TV.fetchJSON)(url, { timeout: 15000 }); }).then(function (j) {
            if (j && j.games) return (scheds[k] = { at: Date.now(), list: j.games.map(function (g) { return read365(g, sp, null); }).filter(Boolean) }).list;
            var list = ((j && j.events) || []).map(function (e) {
                return readEvent(e, sp, e.league && e.league.slug ? leagueBySlug(sp, e.league.slug, e.league.name || e.league.abbreviation) : home);
            }).filter(Boolean);
            scheds[k] = { at: Date.now(), list: list };
            return list;
        }, function (e) {
            TV.log("sports: schedule of " + t.n + ": " + e.message);
            scheds[k] = { at: c ? c.at : 0, list: c ? c.list : [] };
            return scheds[k].list;
        });
        scheds[k] = { at: c ? c.at : 0, list: c ? c.list : [], p: p };
        return p;
    }
    // Your teams' matches in what is shown, wherever they are played (a calendar shows its days only)
    function myTeams(from, to, past) {
        var f = chosen();
        if (!f || !f.teams.length) return Promise.resolve([]);
        return Promise.all(f.teams.map(function (t) { return schedule(t, past); })).then(function (lists) {
            var out = [], seen = {};
            lists.forEach(function (list) {
                list.forEach(function (m) { if (m.start >= from && m.start < to && !seen[m.id]) { seen[m.id] = 1; out.push(m); } });
            });
            return out;
        });
    }
    /* Your teams' schedules, both ways (what comes, what was played), read once: they say where your teams play */
    function warmSchedules() {
        var f = chosen();
        if (!f || !f.teams.length) return Promise.resolve();
        return Promise.all(f.teams.map(function (t) { return Promise.all([schedule(t), schedule(t, true)]).then(null, function () { return null; }); }));
    }
    // The competitions where your teams play (PSG: Ligue 1, the Champions League, the Coupe de France; France: the Nations League, the qualifiers, friendlies)
    function teamLeagues() {
        var f = chosen(), seen = {}, out = [];
        if (!f) return out;
        f.teams.forEach(function (t) {
            var sp = sportOf(t.s);
            if (!sp || sp.all) return;
            [scheds[t.s + ":" + t.id], scheds[t.s + ":" + t.id + ":past"]].forEach(function (c) {
                ((c && c.list) || []).forEach(function (m) {
                    if (!m.league || seen[m.lkey] || Date.now() - m.start > 400 * 86400000) return;
                    seen[m.lkey] = 1;
                    out.push({ sp: sp, lg: m.league });
                });
            });
        });
        return out;
    }
    function hasTeams(sportId) { var f = chosen(); return !!f && f.teams.some(function (t) { return t.s === sportId; }); }
    // (2.3) the series and tours of the players and drivers you follow (they have no schedule of their own at ESPN)
    function evLeagues() {
        var f = chosen(), out = [], seen = {};
        if (!f) return out;
        f.teams.forEach(function (t) {
            var sp = sportOf(t.s);
            if (!sp || !sp.ev || sp.all || !shownSport(sp) || !t.l || seen[t.l]) return;
            seen[t.l] = 1;
            out.push({ sp: sp, lg: leagueBySlug(sp, String(t.l).split("/")[1], "") });
        });
        return out;
    }
    // (2.3) a tournament is there on every day it is played
    function outOf(m, from, to) { return m.ev && m.ev.span ? (m.ev.from >= to || m.ev.end <= from) : (m.start < from || m.start >= to); }
    /* (2.4.1) Today after midnight: last night's matches still in play, or over less than 2 hours ago, stay in it (and in
       Live Now) instead of vanishing at midnight. Those of the 6 hours before midnight are read, until 9 in the
       morning (nothing of the night is still going then); how long a match lasts is guessed by its sport, or known
       when it was seen ending (keep) */
    var NIGHT = 6 * 3600000, LASTS = { soccer: 2, rugby: 2, handball: 1.5, volleyball: 2, basketball: 2.5, hockey: 2.75, baseball: 3, football: 3.5, mma: 5, boxing: 5 };
    function nightFrom() { var d0 = dayStart(0); return Date.now() < d0 + 9 * 3600000 ? d0 - NIGHT : d0; }
    function endOf(m) { return m.endAt || m.start + (LASTS[m.sport] || 3) * 3600000; }
    function carried(m, from) {
        if (dayOff !== 0 || (m.ev && m.ev.span) || m.start >= from || m.start < nightFrom()) return false;
        if (m.state === "in") return true;
        return m.state === "post" && !/POSTPONED|CANCEL|ABANDON/.test(m.status || "") && endOf(m) > Date.now() - 2 * 3600000;
    }
    function outOfDay(m, from, to) { return outOf(m, from, to) && !carried(m, from); }

    /* ---------- how a match is going ---------- */
    /* (2.4.1) ESPN counts every period, overtimes included: hockey 3, NCAA men's basketball 2 halves (its 3rd is the
       first overtime; the women's play quarters), the rest 4 quarters; the 2nd overtime on is "2OT", but the NHL's
       season (not its playoffs) has one overtime, then a shootout (its period 5) */
    function regular(m) { return m.sport === "hockey" ? 3 : m.lkey === "basketball/mens-college-basketball" ? 2 : 4; }
    function period(m) {
        var p = m.period || 1, n = regular(m);
        if (m.sport === "hockey" && p === 5 && !m.post) return T("Shootout");
        if ((m.sport === "hockey" || m.sport === "basketball" || m.sport === "football") && p > n) return p - n > 1 ? T("{n}OT", { n: p - n }) : T("OT");
        if (m.sport === "hockey") return T("P{n}", { n: p });
        if (m.sport === "basketball" && n === 2) return T("H{n}", { n: p });
        if (m.sport === "basketball" || m.sport === "football") return T("Q{n}", { n: p });
        if (m.sport === "baseball") return T("Inning {n}", { n: p });          // (2.3)
        if (m.sport === "tennis") return T("Set {n}", { n: p });
        if (m.sport === "mma") return T("Round {n}", { n: p });
        return String(p);
    }
    /* 365Scores' short words are English ("P3", "Q2", "HT", "1st"): said as ESPN's are, the period in your language,
       the minute for football and handball */
    function live365(m) {
        var s = String(m.live || ""), c = String(m.clock || ""), p;
        if (/^(HT|Halftime)$/i.test(s)) return T("Halftime");
        if (/^(SO|Shootout|Pens?|Penalties)$/i.test(s)) return m.sport === "hockey" ? T("Shootout") : T("Penalties");
        if (m.sport === "soccer" || m.sport === "handball") return /^\d+(\.\d+)?$/.test(c) ? Math.ceil(parseFloat(c)) + "'" : c || T("Live");
        if ((p = /^P(\d)$/.exec(s))) s = T("P{n}", { n: p[1] });
        else if ((p = /^Q(\d)$/.exec(s))) s = T("Q{n}", { n: p[1] });
        else if ((p = /^OT(\d*)$/i.exec(s))) s = +p[1] > 1 ? T("{n}OT", { n: +p[1] }) : T("OT");          // (2.4.1)
        else if (m.sport === "volleyball" && (p = /^S(\d)$/.exec(s))) s = T("Set {n}", { n: p[1] });
        return c ? s + " · " + c : s || T("Live");
    }
    function statusOf(m) {
        var n = m.status, ev = m.ev;
        // (2.3) a race's session, a tournament's day, a fight night
        if (ev && ev.kind !== "duel" && !/POSTPONED|CANCEL/.test(n)) {
            if (m.state === "in") return { text: ev.kind === "golf" ? T("Round {n}", { n: ev.rd || 1 }) : ev.kind === "tour" && ev.live ? T("{n} live", { n: ev.live }) : T("Live"), live: true };
            if (m.state === "post" && ev.span && ev.st === "in") return { text: ev.kind === "golf" ? T("Round {n}", { n: ev.rd || 1 }) : evTitle(m) };
        }
        if (/POSTPONED/.test(n)) return { text: T("Postponed"), done: m.state === "post" };
        if (/CANCEL|ABANDON/.test(n)) return { text: T("Canceled"), done: true };
        if (m.state === "pre") return { text: TV.hhmm(m.start) };
        if (m.src === "365") return m.state === "in" ? { text: live365(m), live: true } : { text: T("Final"), done: true };
        if (m.state === "in") {
            if (/HALFTIME/.test(n)) return { text: T("Halftime"), live: true };
            if (/SHOOTOUT/.test(n)) return { text: m.sport === "hockey" ? T("Shootout") : T("Penalties"), live: true };      // (2.4.1) hockey's own word
            if (m.sport === "cricket") return { text: T("Live"), live: true };       // (2.3) its clock says nothing
            if (m.sport === "soccer" || m.sport === "rugby") return { text: m.clock || T("Live"), live: true };
            if (/END_PERIOD/.test(n)) return { text: T("End of {p}", { p: period(m) }), live: true };
            return { text: period(m) + (m.clock && !/^0(:00|\.0)?$/.test(m.clock) ? " · " + m.clock : ""), live: true };
        }
        if (/PEN/.test(n)) return { text: T("Final on penalties"), done: true };
        if (/AET|OVERTIME|_OT/.test(n)) return { text: T("Final after extra time"), done: true };
        return { text: T("Final"), done: true };
    }

    /* ---------- where to watch: the channels of your lists ----------
       Names are compared folded (lower case, no accents, words). A team is found by its names (ESPN's full and short
       ones, its city), the usual short forms of the big clubs, and for national teams the country's name in the
       languages of your channels (the screen's own list of countries, when it has one). Both teams must be named. */
    var STOP = { fc: 1, cf: 1, afc: 1, sc: 1, ac: 1, as: 1, ss: 1, ssc: 1, rc: 1, rcd: 1, ogc: 1, sv: 1, vfb: 1, vfl: 1, tsg: 1, bsc: 1, fk: 1, sk: 1,
                 cd: 1, ud: 1, sd: 1, ca: 1, club: 1, de: 1, del: 1, la: 1, le: 1, the: 1, "1": 1, "04": 1, "05": 1, "1899": 1, "1909": 1 };
    // Too common alone to name a team
    var GENERIC = { united: 1, city: 1, real: 1, athletic: 1, atletico: 1, sporting: 1, racing: 1, olympique: 1, stade: 1, union: 1, dynamo: 1, town: 1, county: 1,
                    rovers: 1, wanderers: 1, albion: 1, saint: 1, st: 1, red: 1, royal: 1, club: 1, sport: 1, football: 1, new: 1, san: 1, santa: 1, los: 1, nord: 1, sud: 1 };
    var CLUBS = {
        "paris saint germain": "psg|paris sg|paris st germain|paris saint germain", "marseille": "om|olympique de marseille|marsylia|olympique marsylia", "lyon": "ol|olympique lyonnais",
        "lille": "losc|lille osc", "saint etienne": "asse|st etienne", "lens": "rc lens", "monaco": "as monaco", "stade rennais": "rennes|stade rennais",
        "nice": "ogc nice|nicea|ogc nicea", "strasbourg": "rc strasbourg|racing strasbourg", "nantes": "fc nantes", "toulouse": "tfc", "brest": "stade brestois",
        "barcelona": "barca|barcelone|fc barcelone|fc barcelona", "real madrid": "real madrid|real madryt", "atletico madrid": "atletico de madrid|atletico madrid|atleti|atletico madryt",
        "bayern munich": "bayern|bayern munchen|bayern munich|fc bayern|bayern monachium", "borussia dortmund": "dortmund|bvb", "bayer leverkusen": "leverkusen",
        "rb leipzig": "leipzig|rb lipsk|lipsk", "internazionale": "inter|inter milan|inter milano|internazionale|inter mediolan", "ac milan": "milan|ac milan", "juventus": "juve|juventus",
        "napoli": "naples|napoli", "as roma": "roma|as rome", "lazio": "lazio rome|lazio rzym", "tottenham hotspur": "tottenham|spurs", "philadelphia 76ers": "sixers|76ers", "nottingham forest": "nottingham|nottm forest|forest",
        "manchester united": "man united|man utd|manchester united|manchester utd", "manchester city": "man city|manchester city",
        "sporting cp": "sporting portugal|sporting lisbonne|sporting lisbon|sporting cp|sporting lizbona", "fc porto": "porto", "psv eindhoven": "psv", "ajax": "ajax amsterdam",
        "galatasaray": "galatasaray", "fenerbahce": "fenerbahce", "olympiacos": "olympiakos|olympiakos pireus", "celtic": "celtic glasgow", "rangers": "glasgow rangers",
        "como": "come|como 1907", "sevilla": "seville|fc seville", "valencia": "valence", "athletic club": "bilbao|athletic bilbao", "genoa": "genes",
        "fc copenhagen": "copenhague|kopenhaga|fc kopenhaga", "club brugge": "bruges|fc bruges", "red star belgrade": "etoile rouge|etoile rouge de belgrade|crvena zvezda|crvena zvezda belgrad", "union st gilloise": "union saint gilloise|usg",
        "real betis": "betis|betis seville", "eintracht frankfurt": "francfort|eintracht francfort",
        // as Polish broadcasters write them (CANAL+ SPORT, Polsat Sport, TVP Sport); "koln" as the Bundesliga writes it
        "levski sofia": "lewski sofia|lewski", "slavia prague": "slavia praga", "sparta prague": "sparta praga", "dinamo zagreb": "dinamo zagrzeb",
        "shakhtar donetsk": "szachtar donieck|szachtar", "aek athens": "aek ateny", "fc cologne": "koln|fc koln|fc kolonia|kolonia", "werder bremen": "werder brema",
        // as German broadcasters write them (Sky, DAZN, RTL, Sportschau)
        "hamburg sv": "hamburger sv|hsv", "hamburger sv": "hsv", "borussia monchengladbach": "gladbach|monchengladbach|borussia m gladbach", "1 fc nuremberg": "nurnberg|fc nurnberg",
        "nuremberg": "nurnberg|fc nurnberg", "fc st pauli": "st pauli|sankt pauli", "hertha berlin": "hertha bsc|hertha", "schalke 04": "schalke", "preussen munster": "munster|preussen munster",
        "red bull salzburg": "salzburg|rb salzburg", "rapid vienna": "rapid wien", "austria vienna": "austria wien",
        "lech poznan": "lech"
    };
    // Rugby's national teams by their names
    var RUGBY = { "new zealand": "all blacks", "south africa": "springboks|boks", "australia": "wallabies", "argentina": "los pumas|pumas", "france": "xv de france",
        // the Top 14's clubs as their own channel and the league's write them ("Stade Rochelais - Aviron Bayonnais")
        "la rochelle": "stade rochelais|rochelais", "bayonne": "aviron bayonnais|bayonnais", "toulouse": "stade toulousain|toulousain", "stade toulousain": "toulousain",
        "clermont auvergne": "asm clermont|asm|clermont", "racing 92": "racing", "stade francais": "stade francais paris", "toulon": "rc toulon|rct",
        "castres olympique": "castres", "montpellier herault": "montpellier|mhr", "montpellier": "mhr", "lyon": "lou rugby|lou", "section paloise": "pau",
        "perpignan": "usap", "union bordeaux begles": "ubb|bordeaux begles", "bordeaux begles": "ubb|union bordeaux begles", "vannes": "rc vannes", "brive": "ca brive", "oyonnax": "oyonnax rugby" };
    // The UK's nations, not countries for the screen
    var NATIONS = {
        england: { fr: "Angleterre", es: "Inglaterra", it: "Inghilterra", pt: "Inglaterra", sq: "Anglia", nl: "Engeland", tr: "İngiltere", de: "England", ro: "Anglia", pl: "Anglia" },
        scotland: { fr: "Écosse", es: "Escocia", it: "Scozia", pt: "Escócia", sq: "Skocia", nl: "Schotland", tr: "İskoçya", de: "Schottland", ro: "Scoția", pl: "Szkocja" },
        wales: { fr: "Pays de Galles", es: "Gales", it: "Galles", pt: "País de Gales", sq: "Uellsi", nl: "Wales", tr: "Galler", de: "Wales", ro: "Țara Galilor", pl: "Walia" },
        "northern ireland": { fr: "Irlande du Nord", es: "Irlanda del Norte", it: "Irlanda del Nord", pt: "Irlanda do Norte", sq: "Irlanda e Veriut", nl: "Noord-Ierland", tr: "Kuzey İrlanda", de: "Nordirland", pl: "Irlandia Północna" },
        // the screen's list says "Palestinian Territories": the team is Palestine
        palestine: { en: "Palestine", fr: "Palestine", es: "Palestina", it: "Palestina", pt: "Palestina", sq: "Palestina", nl: "Palestina", tr: "Filistin", de: "Palästina", ar: "فلسطين", ro: "Palestina", pl: "Palestyna" }
    };
    /* Left out everywhere in Sports, his choice: Israel's national teams, its league and its clubs */
    var LEFT_OUT = /^(israel|maccabi |hapoel |beitar |bnei sakhnin|ihud bnei|ironi |m s ashdod|ms ashdod|f c ashdod|fc ashdod|sektzia|bnei yehuda|bnei reineh)/;
    function leftOut(t) { return !!t && LEFT_OUT.test(S.fold(t.name || t.displayName || "")); }
    // Screens without a list of countries (older Samsung): the French names at least
    var FR_NATIONS = { germany: "allemagne", spain: "espagne", italy: "italie", netherlands: "pays bas", belgium: "belgique", switzerland: "suisse", croatia: "croatie",
        denmark: "danemark", sweden: "suede", norway: "norvege", poland: "pologne", austria: "autriche", ireland: "irlande", "republic of ireland": "irlande", greece: "grece",
        turkiye: "turquie", turkey: "turquie", czechia: "tchequie|republique tcheque", hungary: "hongrie", romania: "roumanie", serbia: "serbie", russia: "russie",
        albania: "albanie", finland: "finlande", iceland: "islande", slovakia: "slovaquie", slovenia: "slovenie", "bosnia herzegovina": "bosnie herzegovine|bosnie",
        "north macedonia": "macedoine du nord", cyprus: "chypre", georgia: "georgie", armenia: "armenie", bulgaria: "bulgarie", lithuania: "lituanie", latvia: "lettonie",
        estonia: "estonie", brazil: "bresil", argentina: "argentine", colombia: "colombie", chile: "chili", peru: "perou", mexico: "mexique", "united states": "etats unis",
        usa: "etats unis", morocco: "maroc", algeria: "algerie", tunisia: "tunisie", egypt: "egypte", cameroon: "cameroun", "ivory coast": "cote d ivoire",
        "south africa": "afrique du sud", japan: "japon", "south korea": "coree du sud", "korea republic": "coree du sud", australia: "australie",
        "new zealand": "nouvelle zelande", "saudi arabia": "arabie saoudite", fiji: "fidji", namibia: "namibie", china: "chine", uruguay: "uruguay", portugal: "portugal",
        palestine: "palestine" };
    var ISO_FIX = { turkiye: "TR", czechia: "CZ", "czech republic": "CZ", "republic of ireland": "IE", "korea republic": "KR", "south korea": "KR", "korea dpr": "KP",
        usa: "US", "united states": "US", "ivory coast": "CI", "cote d ivoire": "CI", "bosnia herzegovina": "BA", "bosnia and herzegovina": "BA", "north macedonia": "MK",
        "dr congo": "CD", "congo dr": "CD", "cape verde": "CV", "cabo verde": "CV", "china pr": "CN", "chinese taipei": "TW", curacao: "CW", kosovo: "XK", gambia: "GM",
        "the gambia": "GM", eswatini: "SZ", palestine: "PS", syria: "SY", vietnam: "VN", russia: "RU", iran: "IR", bolivia: "BO", venezuela: "VE", tanzania: "TZ", moldova: "MD" };

    var regionNames = {}, isoOf = null;
    function names(lang) {
        if (!(lang in regionNames)) { try { regionNames[lang] = new global.Intl.DisplayNames([lang], { type: "region" }); } catch (e) { regionNames[lang] = null; } }
        return regionNames[lang];
    }
    function isoMap() {
        if (isoOf) return isoOf;
        isoOf = {};
        var en = names("en"), a, b, code, n;
        if (en) for (a = 0; a < 26; a++) for (b = 0; b < 26; b++) {
            code = String.fromCharCode(65 + a, 65 + b); n = "";
            try { n = en.of(code); } catch (e) {}
            if (n && n !== code) isoOf[S.fold(n)] = code;
        }
        for (var k in ISO_FIX) isoOf[k] = ISO_FIX[k];
        return isoOf;
    }
    /* German clubs by their own names: ESPN names them in English whatever the language ("Bayern Munich", "FC Cologne")
       and drops the umlauts ("Greuther Furth"). Only what is shown: t.name stays ESPN's (channels, favourites, flags). */
    var CLUB_LONG = { "bayern munich": "Bayern München", "fc cologne": "1. FC Köln", "hamburg sv": "Hamburger SV", "hertha berlin": "Hertha BSC",
        "vfl osnabruck": "VfL Osnabrück", "spvgg greuther furth": "SpVgg Greuther Fürth", "kaiserslautern": "1. FC Kaiserslautern",
        "mainz": "1. FSV Mainz 05", "st pauli": "FC St. Pauli", "schalke 04": "FC Schalke 04", "tsv eintracht braunschweig": "Eintracht Braunschweig" };
    /* ESPN's short names are a city ("Gladbach"), an initial and a city ("E Braunschweig", "D Dresden") or the whole name
       ("1. FC Nürnberg"): the city, as said in German. "Union Berlin" stays (Hertha is in Berlin too). */
    var CLUB_SHORT = { "fc cologne": "Köln", "tsv eintracht braunschweig": "Braunschweig", "dynamo dresden": "Dresden", "1 fc nurnberg": "Nürnberg",
        "spvgg greuther furth": "Fürth", "holstein kiel": "Kiel", "vfl osnabruck": "Osnabrück", "karlsruher sc": "Karlsruhe" };
    // "E Braunschweig": an initial from the full name before the city, elsewhere too: the city alone
    function shortOf(t) {
        var s = t.short || t.name, m = /^([A-Z])\.? (\S.{3,})$/.exec(s);
        if (m && s !== t.name && new RegExp("(^| )" + m[1] + "\\S+ .*" + m[2].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(t.name)) return m[2];
        return s;
    }
    /* A team's name on the screen: national teams in the screen's language ("Tchéquie", not "Czechia") */
    function shown(t, long) {
        var key = S.fold(t.name), iso = isoMap()[key], d = iso && names(TV.hant || TV.langKey === "pt-pt" || TV.langKey === "ca" ? TV.locale : TV.lang);
        if (NATIONS[key] && NATIONS[key][TV.lang]) return TV.hant ? TV.toHant(NATIONS[key][TV.lang]) : NATIONS[key][TV.lang];
        if (d && TV.lang !== "en") { try { var n = d.of(iso); if (n && n !== iso) return n; } catch (e) {} }
        if (long) return CLUB_LONG[key] || t.name;
        return CLUB_SHORT[key] || (t.short ? shortOf(t) : CLUB_LONG[key] || t.name);
    }
    var langsCache = null;
    function langsOfLists() {
        if (langsCache) return langsCache;
        var seen = { en: 1 }, out = ["en"], cat = D.catalog();
        seen[TV.lang] = 1; if (out.indexOf(TV.lang) < 0) out.push(TV.lang);
        (cat ? cat.live.cats : []).forEach(function (c) { var l = c.lang; if (l && l.length === 2 && !seen[l]) { seen[l] = 1; out.push(l); } });
        langsCache = out;
        return out;
    }
    function strip(s) { return S.fold(s).split(" ").filter(function (w) { return w && !STOP[w]; }).join(" "); }
    var aliasMemo = {};
    function aliases(t, sport) {
        var mk = sport + "|" + (t.name || "") + "|" + (t.short || "") + "|" + (t.loc || "") + "|" + (t.al || "");
        if (aliasMemo[mk]) return aliasMemo[mk];
        return (aliasMemo[mk] = aliasesOf(t, sport));
    }
    function aliasesOf(t, sport) {
        var out = [], key = S.fold(t.name);
        function add(s) { s = S.fold(s); if (s && s.length >= 2 && !GENERIC[s] && out.indexOf(s) < 0) out.push(s); }
        [t.name, t.short, t.loc].forEach(function (s) { add(s); add(strip(s)); });
        if (t.nick && t.nick !== t.loc && sport !== "soccer") add(t.nick);        // "Raptors", "Giants"
        // a club from 365Scores comes with its full name only ("Rakow Czestochowa"): its first word too, as titles write it ("Raków - Pogoń",
        // "ŚLEPSK MALOW SUWAŁKI" for Slepsk Suwalki)
        if ((sport === "soccer" || sport === "volleyball") && String(t.id).indexOf("365-") === 0) { var first = strip(t.name).split(" ")[0]; if (first.length >= 4) add(first); }
        var more = CLUBS[key] || CLUBS[S.fold(t.short)];
        if (more) more.split("|").forEach(add);
        if (t.al) t.al.split("|").forEach(add);                          // (2.3) an event's and a series' own ("f1", "ufc")
        if (sport === "rugby" && RUGBY[key]) RUGBY[key].split("|").forEach(add);
        var langs = langsOfLists(), iso = isoMap()[key];
        if (iso) langs.forEach(function (l) { var d = names(l); if (d) { try { add(d.of(iso)); } catch (e) {} } });
        if (NATIONS[key]) langs.forEach(function (l) { if (NATIONS[key][l]) add(NATIONS[key][l]); });
        if (!names("en") && FR_NATIONS[key]) FR_NATIONS[key].split("|").forEach(add);
        return out.filter(function (s) { return s.length >= 3 || (more && more.split("|").indexOf(s) >= 0) || (t.al && t.al.split("|").indexOf(s) >= 0); });
    }

    var foldMemo = {}, foldCount = 0;
    /* A channel's name folded once (kept on the channel, never saved): with 20 000 channels and the guide's titles, the
       shared memo below filled up and was emptied at every search, and every name was folded again */
    function chanFold(ch) { return ch._sf || (ch._sf = " " + S.fold(ch.raw || ch.name) + " "); }
    function folded(s) {
        var f = foldMemo[s];
        if (f === undefined) {
            if (++foldCount > 120000) { foldMemo = {}; foldCount = 0; }
            f = foldMemo[s] = " " + S.fold(s) + " ";
        }
        return f;
    }
    // Not the match itself
    var NOT_LIVE = / (resume|resumen|highlights|replay|rediffusion|rediff|differe|temps forts|best of|extended|debrief|apres match|post match|repeticion|sintesi|zusammenfassung|classic|classico del passato|skroty?|retransmisja|powtorka|wiederholung|tekrar) /;
    var SPORTY = / (foot|football|soccer|futbol|futebol|calcio|fussball|rugby|basket|basketball|nba|nfl|nhl|hockey|ligue|liga|league|premier|serie|bundesliga|champions|coupe|cup|copa|coppa|pokal|match|live|direct|en vivo|ao vivo|diretta|top 14|six nations|test match) /;

    /* Every alias, by its first word: a text only needs its own words looked up */
    function aliasInto(idx, m) {
        [[m.home, 1], [m.away, 2]].forEach(function (p) {
            aliases(p[0], m.sport).forEach(function (a) {
                var w = "w:" + a.split(" ")[0];
                (idx[w] = idx[w] || []).push({ a: " " + a + " ", m: m, side: p[1] });
            });
        });
    }
    function hits(f, idx) {
        var ws = f.split(" "), found = null, seen = {};
        for (var i = 0; i < ws.length; i++) {
            var w = ws[i];
            if (!w || seen[w]) continue;
            seen[w] = 1;
            var l = idx["w:" + w];
            if (!l) continue;
            for (var j = 0; j < l.length; j++) {
                var x = l[j];
                if (f.indexOf(x.a) < 0) continue;
                found = found || {};
                var r = found[x.m.id] || (found[x.m.id] = { m: x.m, side: 0 });
                r.side |= x.side;
            }
        }
        return found;
    }

    /* (2.4) Reddit (Flames): a programme or a channel naming one team only ("Flames Hockey", "NHL 07: Calgary Flames", a
       regional network's game). The match's when its words also say the sport or the competition, nothing names another
       match, and a guide's programme is on the air at the kickoff for 75 minutes at least. Not football's clubs (their
       own channels show replays all day), a national team, an event, nor a city alone. After the channels naming both. */
    var SPORT_W = { basketball: "basket|basketball|nba|wnba|ncaa|ncaab|baloncesto|pallacanestro|koszykowka", hockey: "hockey|nhl|eishockey|hokej|khl|shl|liiga|del",
                    football: "football|nfl|ncaa|ncaaf|college football", baseball: "baseball|mlb|beisbol", handball: "handball|balonmano|pallamano|pilka reczna",
                    volleyball: "volley|volleyball|voleibol|pallavolo|siatkowka" };
    var oneMemo = {};
    function oneOk(m) { return !m.ev && !kind(m.league, "i") && !!SPORT_W[m.sport]; }
    function sportSaid(f, m) {
        var re = oneMemo[m.lkey];
        if (!re) re = oneMemo[m.lkey] = new RegExp(" (" + SPORT_W[m.sport] + "|" + S.fold(m.league[1]).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ") ");
        return re.test(f);
    }
    // each side's names but its city, in an index of their own
    function oneInto(idx, m) {
        if (!oneOk(m)) return;
        [[m.home, 1], [m.away, 2]].forEach(function (p) {
            var city = S.fold(p[0].loc || "");
            aliases(p[0], m.sport).forEach(function (a) {
                if (a.length < 4 || a === city) return;
                var w = "w:" + a.split(" ")[0];
                (idx[w] = idx[w] || []).push({ a: " " + a + " ", m: m, side: p[1] });
            });
        });
    }
    // the one match a text names a side of (more: the text that may say the sport, a programme's description), or null
    function oneOf(f, idx, more) {
        var h = hits(f, idx), id, got = null;
        if (!h) return null;
        for (id in h) { if (got || h[id].side === 3) return null; got = h[id].m; }
        return got && (sportSaid(f, got) || (more && sportSaid(more(), got))) ? got : null;
    }

    /* ---------- (2.4, #141) the Konferenz: the matches of a competition at the same time, on one channel ----------
       Sky's and DAZN's Konferenz, Ligue 1's Multiplex, NFL RedZone, Goal Rush, Diretta Gol, Multi-Live, konferencja,
       carrusel. A slot: two matches of a competition or more kicking off within 10 minutes, not over, not cancelled.
       Its channel: a guide's programme on the air at the kickoff whose title (or its description's start) says so AND
       names the competition (the word alone: press conferences), else a channel named so, else the network that has
       it where you live (a guess). A card first in the competition's row (and in Live Now while it plays) when a
       channel is found; a match of the slot gets In the Konferenz on its page. */
    var CONF_RE = / (konferenz|multiplex|multi live|multilive|redzone|red zone|goal rush|diretta gol|whip around|whiparound|konferencja|carrusel|multi match|multimatch) /;
    var TV_CONF = { DE: { "soccer/ger.1": "DAZN*", "soccer/uefa.champions": "DAZN*", "soccer/ger.2": "SKY SPORT*", "soccer/ger.dfb_pokal": "SKY SPORT*" },
                    FR: { "soccer/fra.1": "LIGUE 1+*" }, US: { "football/nfl": "NFL REDZONE*|REDZONE*" } };
    // the names a guide gives the competitions, beside the app's own
    var CONF_NAMES = { "soccer/ger.1": "bundesliga|1 bundesliga", "soccer/ger.2": "2 bundesliga|zweite bundesliga|2 liga", "soccer/fra.1": "ligue 1|l1",
                       "soccer/eng.1": "premier league", "soccer/esp.1": "laliga|la liga", "soccer/ita.1": "serie a", "soccer/uefa.champions": "champions league|ligue des champions",
                       "soccer/s365:153": "ekstraklasa", "football/nfl": "nfl" };
    var confAll = null, confNow = [], confWhere = {};
    function confOn() { return TV.pref("sportsConf") !== false; }
    function confSlots(pool) {
        if (!confOn()) return [];
        var by = {}, out = [];
        pool.forEach(function (m) {
            if (m.ev || m.conf || (m.state !== "pre" && m.state !== "in") || /CANCEL|POSTPONED|ABANDON/.test(m.status)) return;
            (by[m.lkey] = by[m.lkey] || []).push(m);
        });
        Object.keys(by).forEach(function (k) {
            var l = by[k].sort(byTime), i = 0;
            while (i < l.length) {
                var j = i + 1;
                while (j < l.length && l[j].start - l[i].start <= 10 * 60000) j++;
                if (j - i >= 2) out.push({ id: "conf:" + k + ":" + l[i].start, conf: true, lkey: k, league: l[i].league, sport: l[i].sport, start: l[i].start, ms: l.slice(i, j) });
                i = j;
            }
        });
        return out;
    }
    function confNames(k, lg) { return ((CONF_NAMES[k] || "") + "|" + S.fold(lg[1])).split("|").filter(Boolean); }
    // the competition named in a folded text, a longer name that holds it taken out first ("2 bundesliga" is not "bundesliga")
    function confNamed(f, sl) {
        if (!confAll) { confAll = []; SPORTS.forEach(function (sp) { sp.leagues.forEach(function (lg) { confNames(sp.id + "/" + lg[0], lg).forEach(function (n) { if (confAll.indexOf(n) < 0) confAll.push(n); }); }); }); }
        return confNames(sl.lkey, sl.league).some(function (n) {
            var t = f;
            confAll.forEach(function (o) { if (o.length > n.length && (" " + o + " ").indexOf(" " + n + " ") >= 0) t = t.split(" " + o + " ").join(" "); });
            return t.indexOf(" " + n + " ") >= 0;
        });
    }
    function confOf(m) { for (var i = 0; i < confNow.length; i++) if (confNow[i].ms.indexOf(m) >= 0 || confNow[i].ms.some(function (x) { return x.id === m.id; })) return confNow[i]; return null; }
    function confChans(sl) { var w = sl && confWhere[sl.id]; return w && w.n && w.order.length ? (w.langs[w.order[0]] || []).map(function (x) { return x.ch; }) : []; }
    function confPlay(sl) { var l = confChans(sl); if (!l.length) return; closeMatch(); behindTake(); TV.live.play(l[0], l); }
    // OK held on its card: the Konferenz beside the matches' own channels, or recorded
    function confMenu(sl) {
        var l = confChans(sl), items = [], name = T("Konferenz") + " · " + T(sl.league[1]);
        if (!l.length) return;
        items.push({ label: T("Watch on {name}", { name: l[0].name }), icon: "play", run: function () { confPlay(sl); } });
        var mv = [{ ch: l[0], label: name }], seen = {};
        seen[l[0].id] = 1;
        sl.ms.forEach(function (m) { var c = chansOf(m).filter(function (x) { return !seen[x.id]; })[0]; if (c && mv.length < 4 && isLive(m)) { seen[c.id] = 1; mv.push({ ch: c, label: [mvLabel(m), c.name].filter(Boolean).join(" · ") }); } });
        if (mv.length > 1 && TV.multiview) items.push({ label: T("Watch the Konferenz in Multiview"), icon: "grid", run: function () { TV.multiview.open(mv); } });
        var rec = TV.rec ? TV.rec.matchItem(l[0], name, sl.start) : null;
        if (rec) items.push(rec);
        TV.menu(name, items);
    }
    function confCard(sl) {
        var c = el("div", "card mc mc--conf"), art = el("div", "card__art mc__art"), cap = el("div", "mc__cap"), sub = el("div", "mc__sub");
        c.appendChild(art); c.appendChild(cap); c.appendChild(sub);
        c._m = sl;
        c._update = function () {
            var live = sl.ms.filter(isLive).length, l = confChans(sl), w = confWhere[sl.id];
            var tick = sl.ms.filter(function (m) { return m.state !== "pre"; }).map(function (m) { var two = sides(m); return shown(two[0], false) + " " + (two[0].score || "0") + "-" + (two[1].score || "0") + " " + shown(two[1], false); }).join("  ·  ");
            var html = "<div class='mc__ev'><i style='background-image:" + esc(crestBg(logos[sl.lkey] || "", 160)) + "'></i><b>" + esc(T("Konferenz")) + "</b>" +
                (tick ? "<span class='spoil mc__tick'>" + esc(tick) + "</span>" : "<span>" + esc(TV.hhmm(sl.start)) + "</span>") + "</div>" +
                (live ? "<span class='mc__badge is-live'>" + esc(T("Live")) + "</span>" : "");
            var tv = w && w.guess ? w.net : l.length ? l[0].name : "";
            var subHtml = leagueLogo(sl, 40) + "<span>" + esc(T(sl.league[1])) + "</span>" + (tv ? "<b class='mc__dot'>·</b><span class='mc__tv is-on'>" + TV.icon("tv", 20) + esc(tv) + "</span>" : "");
            var sig = html + subHtml + live;
            if (sig === c._sig) return;
            c._sig = sig;
            art.style.background = "var(--mc-tex), linear-gradient(112deg, #2b2340 0%, #121620 100%)";
            art.innerHTML = html;
            cap.textContent = T("{n} matches · {l} live", { n: sl.ms.length, l: live });
            sub.innerHTML = subHtml;
        };
        c._update();
        return c;
    }

    function visibleChan(ch) {
        var ct = D.catOf(ch);
        return !!ct && !ct.off && (!ct.adult || TV.pref("showAdult"));
    }
    function ownLang(ch) {
        var t = S.channel(ch.raw || ch.name);
        if (t.lang) return t.lang;
        var ct = D.catOf(ch);
        return (ct && ct.lang) || bareLang(ct && (ct.raw || ct.name), true) || bareLang(t.name, false);
    }
    /* (2.1, #92) A country's code in capitals at the end of a name without a sign around it ("SPORT SE", a Swedish category:
       the lists read only "SE| SPORT", "SPORT [SE]"…), or at the start of a category's ("DK SPORT"): the language of its
       channels here, in Sports only (the category stays as it is everywhere else). Kept per name, never on the category
       (saved with the list) */
    var bareMemo = {}, bareN = 0;
    function bareLang(s, cat) {
        if (!s) return "";
        var l = cat ? bareMemo[s] : undefined;
        if (l !== undefined) return l;
        var m = /(?:^|\s)([A-Z]{2,3})$/.exec(String(s).replace(/[\s|:\-·]+$/, "")), code = m ? m[1] : "";
        if (!code && cat && (m = /^([A-Z]{2,3})\s+\S/.exec(String(s))) && !BARE_NOT_FIRST[m[1]]) code = m[1];
        l = code && !BARE_NOT[code] ? S.channel(code + "| x").lang : "";
        l = l && l !== "multi" ? l : "";
        if (cat) { if (++bareN > 3000) { bareMemo = {}; bareN = 1; } bareMemo[s] = l; }       // the categories' (a few hundred)
        return l;
    }
    /* a word more than a country there ("PPV IN"; "ESPN AR" is Argentina, not Arabic); at a name's start, the first word of
       a name ("AL JAZEERA", "SC FREIBURG") */
    var BARE_NOT = { IN: 1, AR: 1, SC: 1 }, BARE_NOT_FIRST = { AL: 1, AF: 1, IT: 1, NO: 1, DE: 1, ES: 1 };
    /* A channel with no language of its own (a "4K" category with no country, #38: Sky Sports Main Event 4K under
       "Other") takes the language of the channels of the same name that have one */
    var keyLangs = null, keyLangsOf = null;
    function langOf(ch) {
        var l = ownLang(ch);
        if (l) return l;
        var cat = D.catalog();
        if (keyLangsOf !== cat) {
            keyLangsOf = cat; keyLangs = {};
            var votes = {};
            ((cat && cat.live && cat.live.chans) || []).forEach(function (c) {
                var k = nameKey(c), cl = k && ownLang(c);
                if (!cl) return;
                [k, "~" + family(c)].forEach(function (kk) {
                    if (kk === "~") return;
                    var v = votes[kk] = votes[kk] || {};
                    v[cl] = (v[cl] || 0) + 1;
                });
            });
            Object.keys(votes).forEach(function (k) {
                var v = votes[k], best = "", n = 0;
                Object.keys(v).forEach(function (x) { if (v[x] > n) { best = x; n = v[x]; } });
                keyLangs[k] = best;
            });
        }
        var nk = nameKey(ch), fk = family(ch);
        return (nk && keyLangs[nk]) || (fk && keyLangs["~" + fk]) || "";
    }
    /* A channel's family: its first two words ("TNT SPORT ULTIMATE" in a 4K category with no country, #53: no channel of
       that exact name has a language, but TNT SPORT 1 to 4 are English) */
    function family(ch) {
        var w = folded(S.channel(ch.raw || ch.name).name || ch.name || "").replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(function (x) { return x && !/^\d+$/.test(x); });
        return w.length >= 2 ? w[0] + " " + w[1] : "";
    }
    // the name part of a channel's key ("en:skysportsmainevent" and ":skysportsmainevent" are the same channel)
    function nameKey(ch) { return String(ch.key || "").replace(/^[^:]*:/, ""); }

    /* ---------- who shows it, weeks ahead: the broadcaster ----------
       France, Ligue 1 and Ligue 2: the league's own site's API (ma-api.ligue1.fr, no key) gives each game week's
       matches with their French broadcasters ("Ligue 1+ 2", "beIN SPORTS MAX 7"), about a month ahead. The United
       States: ESPN's. The name is then looked for in your lists (Live TV), with or without a TV guide. */
    var LFP = "https://ma-api.ligue1.fr/championship-matches/championship/", LFP_CHAMP = { "soccer/fra.1": 1, "soccer/fra.2": 4 };
    var lfpWeeks = {}, lfpAt = TV.load("sportsLfpAt", {}) || {};           // a game week's first kickoff, per league and season
    function lfpSeason(t) { var d = new Date(t); return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; }
    function lfpName(side) { var c = side && side.clubIdentity; return (c && (c.displayName || c.shortName)) || ""; }
    function lfpWeek(c, season, gw) {
        var k = c + "/" + season + "/" + gw;
        if (!lfpWeeks[k]) lfpWeeks[k] = limited(function () { return TV.fetchJSON(LFP + c + "/game-week/" + gw + "?season=" + season, { timeout: 12000 }); }).then(function (j) {
            var list = ((j && j.matches) || []).map(function (x) {
                var b = (x.broadcasters && x.broadcasters.local) || [];
                return { t: Date.parse(x.date), h: lfpName(x.home), a: lfpName(x.away), tv: b.map(function (y) { return (y.name && (y.name["fr-FR"] || y.name["en-GB"])) || y.code || ""; }).filter(Boolean) };
            }).filter(function (x) { return x.t; });
            if (list.length) {
                var at = lfpAt[c + "/" + season] = lfpAt[c + "/" + season] || {};
                at[gw] = Math.min.apply(null, list.map(function (x) { return x.t; }));
                TV.save("sportsLfpAt", lfpAt);
            }
            return list;
        }, function (e) { delete lfpWeeks[k]; TV.log("sports: LFP " + k + ": " + e.message); return []; });
        return lfpWeeks[k];
    }
    // The game week of a kickoff: guessed from the weeks already seen (or the season's start), put right in a request or two
    function lfpFind(c, t, gw, tries) {
        var season = lfpSeason(t), W = 7 * 86400000;
        if (!gw) {
            var at = lfpAt[c + "/" + season] || {}, near = 0, best = Infinity;
            for (var g in at) { var dd = Math.abs(at[g] - t); if (dd < best) { best = dd; near = +g; } }
            gw = near ? near + Math.round((t - at[near]) / W) : Math.round((t - Date.UTC(season, 7, 15)) / W) - 2;
            gw = Math.max(1, Math.min(38, gw));
        }
        return lfpWeek(c, season, gw).then(function (list) {
            if (!list.length) return [];
            var ts = list.map(function (x) { return x.t; }), lo = Math.min.apply(null, ts), hi = Math.max.apply(null, ts);
            if (t >= lo - 12 * 3600000 && t <= hi + 12 * 3600000) return list;
            if (tries >= 4) return [];
            var step = Math.round((t - lo) / W) || (t < lo ? -1 : 1), next = Math.max(1, Math.min(38, gw + step));
            return next === gw ? [] : lfpFind(c, t, next, tries + 1);
        });
    }
    function sameClub(name, t) {
        var a = strip(name).split(" "), b = (" " + strip(t.name + " " + (t.short || "") + " " + (t.loc || "")) + " ");
        return a.some(function (w) { return w.length >= 3 && !GENERIC[w] && b.indexOf(" " + w + " ") >= 0; });
    }
    /* ---------- Canada: the NHL's own schedule ----------
       ESPN's scoreboard names only the US networks of an NHL game. api-web.nhle.com (the NHL's site API, no key)
       gives each game's broadcasters per country: national ones first, then the home and away teams' regional ones.
       Seven days in one request, from the date asked. */
    var NHL = "https://api-web.nhle.com/v1/schedule/", nhlWeeks = [];
    var NHL_CA = { SN: "Sportsnet", SN1: "Sportsnet One", "SN+": "Sportsnet+", SN360: "Sportsnet 360", SNE: "Sportsnet East", SNO: "Sportsnet Ontario",
                   SNP: "Sportsnet Pacific", SNW: "Sportsnet West", TVAS: "TVA Sports", TVAS2: "TVA Sports 2", TSN: "TSN", TSN1: "TSN1", TSN2: "TSN2",
                   TSN3: "TSN3", TSN4: "TSN4", TSN5: "TSN5", RDS: "RDS", RDS2: "RDS 2", CBC: "CBC", CITY: "Citytv", Prime: "Prime Video" };
    function nhlDay(t) { return new Date(t - 10 * 3600000).toISOString().slice(0, 10); }    // the game's date in the east (a 19:00 game is 00:00 UTC)
    function nhlWeek(day) {
        for (var i = 0; i < nhlWeeks.length; i++) if (day >= nhlWeeks[i].from && day <= nhlWeeks[i].to) return nhlWeeks[i].p;
        var w = { from: day, to: nhlDay(Date.parse(day + "T10:00:00Z") + 6 * 86400000) };
        w.p = limited(function () { return TV.fetchJSON(NHL + day, { timeout: 12000 }); }).then(function (j) {
            var out = [];
            ((j && j.gameWeek) || []).forEach(function (d) {
                (d.games || []).forEach(function (g) {
                    var tv = (g.tvBroadcasts || []).filter(function (b) { return b.countryCode === "CA"; }).sort(function (a, b) {
                        return (a.market === "N" ? 0 : 1) - (b.market === "N" ? 0 : 1) || (a.sequenceNumber || 0) - (b.sequenceNumber || 0);
                    }).map(function (b) { var n = String(b.network || "").trim(); return NHL_CA[n] || n; });
                    function side(x) { return x ? ((x.placeName && x.placeName["default"]) || "") + " " + ((x.commonName && x.commonName["default"]) || "") : ""; }
                    out.push({ t: Date.parse(g.startTimeUTC), h: side(g.homeTeam), a: side(g.awayTeam), tv: tv.filter(function (n, k) { return n && tv.indexOf(n) === k; }) });
                });
            });
            return out.filter(function (x) { return x.t; });
        }, function (e) { nhlWeeks.splice(nhlWeeks.indexOf(w), 1); TV.log("sports: NHL schedule " + day + ": " + e.message); return []; });
        nhlWeeks.push(w);
        return w.p;
    }

    // The official broadcasters of a match where you live
    function tvOf(m, mineOnly) { var cc = rights().cc; return (m.tv && m.tvCc === cc ? m.tv : null) || (cc === "US" && m.bc && m.bc.length ? m.bc : null) || exactOf(m, mineOnly); }   // another region in Settings: not the last one's
    var tvSoon = TV.debounce(function () { refreshShown(); findSoon(300); }, 500);
    function officialTv(list) {
        var cc = rights().cc;
        function take(m, l) {
            var hit = l.filter(function (x) { return Math.abs(x.t - m.start) < 15 * 60000 && (sameClub(x.h, m.home) || sameClub(x.a, m.away)); })[0];
            if (hit && hit.tv.length) { m.tv = hit.tv.slice(0, 4); m.tvCc = cc; tvSoon(); }
        }
        list.forEach(function (m) {
            if (m.tvAsked === cc) return;
            if ((cc === "FR" || cc === "MC") && LFP_CHAMP[m.lkey] && m.state === "pre") {
                m.tvAsked = cc;
                lfpFind(LFP_CHAMP[m.lkey], m.start, 0, 0).then(function (l) { take(m, l); });
            } else if (cc === "CA" && m.lkey === "hockey/nhl" && m.state !== "post") {
                m.tvAsked = cc;
                nhlWeek(nhlDay(m.start)).then(function (l) { take(m, l); });
            }
        });
    }
    /* ---------- (3.2) the exact channel, without your playlist's guide ----------
       Asked on Reddit from Turkey: on which channel is each match, "without depending on the EPG". The rights only said the
       network ("beIN SPORTS"). APL TV's server reads the public guides of 60 countries every 6 hours: their sports channels'
       programmes that name two teams ("#matches", up to 28 h ahead) and 365scores' channels of each match in 20 countries
       ("#tv", 6 days ahead) are two more names of a country's guide (tools/guides/compile.mjs). Asked for where you live,
       the countries you put first and those of your channels: countries' letters, nothing of your lists. The channel is
       then looked for in your lists by its name, in its own country. */
    var pubLists = {}, pubBusy = false, pubHit = {}, pubTv = {}, pubCc = {}, pubDays = 0;
    // mineOnly: those of your lists alone, when there are some
    function exactOf(m, mineOnly) {
        var p = pubTv[m.id], l = firstCcs().concat(rights().cc), i, x;
        if (p && p.start === m.start) for (i = 0; i < l.length; i++) if ((x = p.cc[l[i]])) return mineOnly && x.has ? x.n.slice(0, x.has) : x.n;
        return [];
    }
    // on a match's card: the channel your guide names, rather than its network ("beIN SPORTS 3", not "beIN SPORTS")
    function guideName(w) {
        var l = w && w.n && !w.guess ? w.langs[w.order[0]] || [] : [], i;
        for (i = 0; i < l.length; i++) if (l[i].how === "guide" || l[i].how === "tv") return l[i].ch.cname || l[i].ch.name;
        return "";
    }
    function pubAsk() {
        var k = TV.cloud && TV.cloud.known ? TV.cloud.known() : null, now = Date.now(), l;
        if (!k || !k.guides || !TV.cloud.ok() || pubBusy) return;
        l = [rights().cc].concat(firstCcs(), Object.keys(pubCc).sort(function (a, b) { return pubCc[b] - pubCc[a]; }));
        l = l.map(function (c) { return c === "MC" ? "FR" : c; }).filter(function (c, i, a) { return /^[A-Z]{2}$/.test(c) && a.indexOf(c) === i; }).slice(0, TV.SMALL || TV.LOW_RAM ? 2 : 6)
             .filter(function (c) { var p = pubLists[c]; return !p || now - p.at > (p.list.length ? 2 * 3600000 : 30 * 60000); });
        if (!l.length) return;
        pubBusy = true;
        function put(c, list) { pubLists[c] = { at: Date.now(), list: list }; }
        TV.cloud.post("/v1/guide", { many: l.map(function (c) { return { cc: c.toLowerCase(), names: ["#matches", "#tv"] }; }) }, 20000).then(function (j) {
            var n = 0;
            pubBusy = false;
            l.forEach(function (c, i) {
                var a = j && Array.isArray(j.many) && j.many[i], ch = (a && a.chans) || {}, list = [];
                ["#matches", "#tv"].forEach(function (nm) {
                    (Array.isArray(ch[nm]) ? ch[nm] : []).forEach(function (x) { if (x && x[0] && x[2] && x[3]) list.push({ s: x[0], e: x[1], t: String(x[2]), tv: String(x[3]).split("|"), at: nm === "#tv" }); });
                });
                n += list.length; put(c, list);
                list.forEach(function (x) { if (x.at) pubDays = Math.max(pubDays, x.s + 1); });
            });
            TV.log("sports: who shows each match, from the public guides: " + n + " for " + l.join(" "));
            if (n) findSoon(200);
        }, function (e) { pubBusy = false; l.forEach(function (c) { put(c, []); }); TV.log("sports: public guides' matches: " + (e && e.message)); });
    }
    // the programme that shows m: on the air a little before its kickoff (a replay starts later), or 365scores' own kickoff
    function pubShows(x, m) {
        return x.at ? Math.abs(x.s - m.start) < 20 * 60000 : x.s >= m.start - 95 * 60000 && x.s <= m.start + 12 * 60000 && x.e > m.start + 45 * 60000;
    }
    // A channel's name for the comparison: no quality, no spaces ("LIGUE1+ 2 FHD" = "Ligue 1+ 2")
    var QUALITY = / (uhd|fhd|hd|sd|4k|8k|hevc|h265|h264|50fps|60fps|1080p|720p|raw|vip|backup|direct|live|tv)(?= |$)/g;
    function tvKey(name) { return (" " + S.fold(name || "") + " ").replace(QUALITY, " ").replace(/ /g, ""); }

    /* Who has the rights where you live (2026-27), for the matches no guide reaches yet: the network and its
       channels in your lists. A name ending in * stands for all its channels (beIN SPORTS 1, 2, 3, MAX 4…). The
       exact channel comes from the LFP (Ligue 1, Ligue 2), then from the TV guide the day before. */
    var TV_UCL = "uefa.champions uefa.europa uefa.europa.conf uefa.super_cup";
    var TV_RIGHTS = {
        FR: [["CANAL+", "CANAL+ FOOT|CANAL+ SPORT*|CANAL+|CANAL+ PREMIER LEAGUE", TV_UCL + " eng.1 eng.league_cup rugby/270559"], ["DAZN", "DAZN*", "esp.1 ita.1"],
             ["beIN SPORTS", "BEIN SPORTS*", "ger.1 ger.dfb_pokal eng.fa fra.2 ita.coppa_italia esp.copa_del_rey basketball/nba handball/s365:6182 handball/s365:542"],
             ["Ligue 1+", "LIGUE 1+*|LIGUE1+*", "fra.1"], ["France Télévisions", "FRANCE 2|FRANCE 3|FRANCE 4", "fra.coupe_de_france rugby/180659 rugby/271937 rugby/272073"],
             ["TF1", "TF1", "rugby/17567 rugby/289234"]],
        GB: [["Sky Sports", "SKY SPORTS*", "eng.1 eng.2 eng.league_cup sco.1 ger.1"], ["TNT Sports", "TNT SPORTS*", TV_UCL + " ita.1 rugby/267979"],
             ["BBC", "BBC ONE|BBC TWO|BBC THREE", "eng.fa rugby/180659"], ["Premier Sports", "PREMIER SPORTS*", "esp.1"]],
        ES: [["Movistar Plus+", "M+*|MOVISTAR*", TV_UCL + " esp.1 esp.copa_del_rey ger.1"], ["DAZN", "DAZN*", "esp.1 eng.1 ita.1"]],
        IT: [["Sky Sport", "SKY SPORT*", TV_UCL + " eng.1 ger.1 ita.1"], ["DAZN", "DAZN*", "ita.1 esp.1"]],
        // Germany: the rights for 2026-27 (kicker.de, fussballdaten.de, tv-angebote.de, November 2026). Sky has the Bundesliga's Friday
        // and Saturday, DAZN its Sunday and the Konferenz (the guide says which); the Champions League is DAZN's (Amazon: Tuesday's top game)
        DE: [["DAZN", "DAZN*", "uefa.champions uefa.super_cup esp.1 ita.1 fra.1"], ["Sky Sport", "SKY SPORT*", "ger.1 ger.2 ger.dfb_pokal eng.1"],
             ["RTL", "RTL|RTL+|NITRO", "uefa.europa uefa.europa.conf"], ["Sat.1", "SAT.1", "ger.super_cup"]],
        US: [["NBC / Peacock", "NBC*|USA NETWORK|PEACOCK*", "eng.1"], ["CBS / Paramount+", "CBS*|PARAMOUNT*", TV_UCL + " ita.1"], ["ESPN", "ESPN*", "esp.1 ger.1"]],
        // Canada: the NHL's national networks (each game's own come from the NHL, see nhlWeek)
        CA: [["Sportsnet / TVA Sports", "SPORTSNET*|TVA SPORTS*", "hockey/nhl"]],
        // Poland: the rights confirmed for 2026-27 (satkurier.pl's list, October 2026)
        PL: [["CANAL+", "CANAL+ SPORT*|CANAL+ PREMIUM|CANAL+ EXTRA*", "uefa.champions eng.1 esp.1 s365:153"], ["Eleven Sports", "ELEVEN SPORTS*", "ger.1 ger.2 ita.1 fra.1"],
             ["Polsat Sport", "POLSAT SPORT*", "uefa.europa uefa.europa.conf ned.1 sco.1 ita.coppa_italia ksa.1 conmebol.libertadores conmebol.sudamericana volleyball/s365:5772 volleyball/s365:8093"],
             ["TVP", "TVP SPORT|TVP 1|TVP 2", "eng.fa eng.league_cup eng.2 eng.3 por.taca.portugal s365:157"]]
    };
    var TV_NATIONAL = { FR: [["TF1", "TF1|M6", "france"], ["L'Équipe / beIN SPORTS", "L'EQUIPE|BEIN SPORTS*", ""]], PL: [["TVP", "TVP 1|TVP SPORT|TVP 2", "poland"]],
                         DE: [["ARD / ZDF / RTL", "DAS ERSTE|ARD|ZDF|RTL", "germany"]] };
    var NATIONAL_LEAGUES = " uefa.nations fifa.worldq.uefa uefa.euroq fifa.friendly fifa.world uefa.euro ";
    function tvRights(m) {
        var cc = rights().cc, slug = m.lkey.indexOf("soccer/") === 0 ? m.lkey.slice(7) : m.lkey, list = TV_RIGHTS[cc === "MC" ? "FR" : cc] || [], i, r;
        if (NATIONAL_LEAGUES.indexOf(" " + slug + " ") >= 0 && TV_NATIONAL[cc]) {
            for (i = 0; i < TV_NATIONAL[cc].length; i++) {
                r = TV_NATIONAL[cc][i];
                if (!r[2] || S.fold(m.home.name) === r[2] || S.fold(m.away.name) === r[2]) return { net: r[0], pats: r[1].split("|") };
            }
        }
        // (2.4.2) the server's table when it came (many more countries), else this one
        if (rightsData()) { var l = rightsIn(cc === "MC" ? "FR" : cc, m); return l.length ? { net: l[0].net, pats: l[0].pats } : null; }
        for (i = 0; i < list.length; i++) if ((" " + list[i][2] + " ").indexOf(" " + slug + " ") >= 0) return { net: list[i][0], pats: list[i][1].split("|") };
        return null;
    }
    /* ---------- (2.4.2) Reddit: the likely channels, without a TV guide ----------
       Who shows a competition in each country (APL TV's server, tools/data/rights.json; TV_RIGHTS above until it has
       answered) and ESPN's broadcasters of each match (the United States'), looked for in YOUR lists by their names,
       each in its own country: a Turkish beIN SPORTS for the Süper Lig, not the French one. "beIN SPORTS 1 HD TR",
       "TR| BEIN SPORTS 2" and "Bein Sport 1 FHD" are the same network. The table comes whole, the same for everyone:
       nothing of your lists leaves the screen. */
    var rightsTable = null, rightsAsked = 0, byCc = null;
    function rightsData() {
        if (!rightsTable) { var c0 = TV.load("sportsRights", null); rightsTable = c0 && c0.rights ? c0 : { at: 0, rights: null }; }
        var k = TV.cloud && TV.cloud.known();
        if (k && k.rights && TV.cloud.ok() && Date.now() - rightsTable.at > 86400000 && Date.now() - rightsAsked > 30 * 60000) {
            rightsAsked = Date.now();
            TV.cloud.get("/v1/rights", { timeout: 15000, noProxy: true }).then(function (j) {
                if (!j || !j.rights || typeof j.rights !== "object") return;
                rightsTable = { at: Date.now(), rights: j.rights, season: j.season || "" };
                TV.save("sportsRights", rightsTable);
                TV.log("sports: who shows what, " + Object.keys(j.rights).length + " countries (" + (j.season || "") + ")");
                findSoon(500);
            }, function (e) { TV.log("sports: rights: " + (e && e.message)); });
        }
        return rightsTable.rights;
    }
    // { "TR": [{ net, pats, lg: " tur.1 eng.1 " }] }: a key naming several countries ("SA AE QA") is each of them
    function rightsByCc() {
        var src = rightsData();
        if (byCc && byCc.src === src) return byCc.map;
        var map = {};
        if (src) Object.keys(src).forEach(function (k) {
            (Array.isArray(src[k]) ? src[k] : []).forEach(function (r) {
                if (!r || !r.net || !r.chans) return;
                var x = { net: String(r.net), pats: String(r.chans).split("|"), lg: " " + String(r.leagues || "") + " " };
                k.split(" ").forEach(function (cc) { if (cc) (map[cc] = map[cc] || []).push(x); });
            });
        });
        else Object.keys(TV_RIGHTS).forEach(function (cc) { map[cc] = TV_RIGHTS[cc].map(function (r) { return { net: r[0], pats: r[1].split("|"), lg: " " + r[2] + " " }; }); });
        if (!map.MC && map.FR) map.MC = map.FR;
        byCc = { src: src, map: map };
        return map;
    }
    function rightsIn(cc, m) {
        var slug = m.lkey.indexOf("soccer/") === 0 ? m.lkey.slice(7) : m.lkey, out = [];
        (rightsByCc()[cc] || []).forEach(function (r) { if (r.lg.indexOf(" " + slug + " ") >= 0) out.push(r); });
        return out;
    }
    // ESPN's short names of the US networks, as the lists write them
    var ESPN_TV = { "USA Net": "USA NETWORK", Tele: "TELEMUNDO*", Universo: "UNIVERSO", CBSSN: "CBS SPORTS NETWORK|CBSSN", FS1: "FOX SPORTS 1|FS1", FS2: "FOX SPORTS 2|FS2",
                    Fox: "FOX|FOX SPORTS", NBC: "NBC", CBS: "CBS", ABC: "ABC", "ESPN+": "ESPN+*|ESPN PLUS*", "Paramount+": "PARAMOUNT+*", Peacock: "PEACOCK*",
                    "Apple TV": "MLS*|APPLE TV*", "ESPN Deportes": "ESPN DEPORTES", TUDN: "TUDN*", UniMas: "UNIMAS", Univision: "UNIVISION*", "TNT": "TNT|TNT SPORTS*", truTV: "TRUTV" };
    // a channel's name as a network's: no country tag nor quality, "sports" as "sport", no spaces ("beinsport1")
    function bcKey(name) {
        var f = (" " + S.fold(name || "") + " ").replace(QUALITY, " ").replace(/ (\d+)(?=[a-z])/g, " $1 ");
        f = f.replace(/(\S) ([a-z]{2}) +$/, "$1 ").replace(/ sports /g, " sport ");
        return f.replace(/ /g, "");
    }
    /* Your channels by that name, read once per playlist (kept with it: a second look costs nothing), each with its
       countries (its tag, its category's name; none: the screen's) */
    var bcIdx = null;
    function bcIndex(chans, cat) {
        if (bcIdx && bcIdx.cat === cat && bcIdx.n === chans.length) return bcIdx;
        var keys = {};
        chans.forEach(function (ch) {
            var k = bcKey(ch.cname || ch.name);
            if (k.length >= 2) (keys[k] = keys[k] || []).push(ch);
        });
        bcIdx = { cat: cat, n: chans.length, keys: keys, all: Object.keys(keys), pat: {}, cc: {} };
        return bcIdx;
    }
    function bcCcs(idx, ch) {
        var c = idx.cc[ch.id];
        if (c) return c;
        var l = TV.epg.chanCountries ? TV.epg.chanCountries(ch, D.catOf(ch) || {}) : [];
        return (idx.cc[ch.id] = l.length ? l.map(function (x) { return String(x).toUpperCase(); }) : [viewerCountry()]);
    }
    function bcFind(idx, p) {
        if (idx.pat[p]) return idx.pat[p];
        var star = p.slice(-1) === "*", k = bcKey(star ? p.slice(0, -1) : p), out = [];
        if (k.length >= 2) (star ? idx.all.filter(function (x) { return x.indexOf(k) === 0; }) : idx.keys[k] ? [k] : []).forEach(function (x) { out = out.concat(idx.keys[x]); });
        return (idx.pat[p] = out);
    }
    // a network has that channel (its names: "BEIN SPORTS*")
    function netHas(pats, ch) {
        var k = bcKey(ch.cname || ch.name);
        return pats.some(function (p) { var star = p.slice(-1) === "*", pk = bcKey(star ? p.slice(0, -1) : p); return pk.length >= 2 && (star ? k.indexOf(pk) === 0 : k === pk); });
    }
    // any country has the competition, or ESPN names a broadcaster: worth a look weeks ahead
    function hasLikely(m) {
        if (m.geo && m.geo.length) return true;
        var map = rightsByCc(), cc;
        for (cc in map) if (rightsIn(cc, m).length) return true;
        return false;
    }
    /* a network's channel given to one competition ("SKY SPORT BUNDESLIGA 1", "DAZN LALIGA"): never likely for
       another one (folded name: the competitions it shows) */
    var OWN_CHAN = [[/bundesliga/, "ger.1 ger.2 ger.super_cup"], [/laliga|la liga/, "esp.1 esp.2"], [/premier league/, "eng.1"], [/ligue ?1/, "fra.1"],
                    [/serie a\b/, "ita.1"], [/champions/, "uefa.champions"], [/europa/, "uefa.europa uefa.europa.conf"], [/ f1|formula/, ""], [/golf/, ""], [/tennis/, ""],
                    [/ nba|basket/, ""], [/ nfl/, "nfl"], [/ nhl/, "nhl"], [/cricket/, ""], [/ mlb/, "mlb"], [/racing|motogp/, ""]];
    function ownOther(ch, m) {
        var f = " " + S.fold(ch.cname || ch.name || "") + " ", slug = m.lkey.slice(m.lkey.indexOf("/") + 1);
        for (var i = 0; i < OWN_CHAN.length; i++) if (OWN_CHAN[i][0].test(f)) return (" " + OWN_CHAN[i][1] + " ").indexOf(" " + slug + " ") < 0;
        return false;
    }
    // the channels of your lists that likely show m: { ch, how: "rights" | "tv", net }, 16 at most
    function likelyOf(m, idx) {
        var out = [], seen = {}, scc = viewerCountry(), ccs = {};
        var want = firstCcs();                                  // (2.5.2, #185) the countries put first
        function at(cc) { var i = want.indexOf(cc); return i < 0 ? 99 : i; }
        function add(ch, net, how, pats, cc) { if (seen[ch.id] || out.length >= 16) return; seen[ch.id] = 1; out.push({ ch: ch, how: how, net: net, pats: pats, cc: cc }); }
        // ESPN's own broadcasters of the match: the US channels of that name
        (m.geo || []).forEach(function (g) {
            (ESPN_TV[g[0]] || g[0]).split("|").forEach(function (p) { bcFind(idx, p).forEach(function (ch) { if (bcCcs(idx, ch).indexOf(g[1]) >= 0) add(ch, g[0], "tv"); }); });
        });
        // the countries of your channels: the networks that have the competition in each
        idx.all.length && Object.keys(rightsByCc()).forEach(function (cc) { ccs[cc] = rightsIn(cc, m); });
        Object.keys(ccs).sort(function (a, b) { return at(a) - at(b) || (b === scc) - (a === scc); }).forEach(function (cc) {
            ccs[cc].forEach(function (r) {
                r.pats.forEach(function (p) { bcFind(idx, p).forEach(function (ch) { if (bcCcs(idx, ch).indexOf(cc) >= 0 && !ownOther(ch, m)) add(ch, r.net, "rights", r.pats, cc); }); });
            });
        });
        return out;
    }
    /* (2.5.5, #185) The network named for a match whose channels are not looked for yet (more than 17 days ahead: the calendar
       went back to the one where you live from there on): that of the countries put first, when your lists have it */
    function firstNet(m) {
        var cat = D.catalog(), idx = bcIdx && cat && bcIdx.cat === cat ? bcIdx : null, l = firstCcs(), i, hit;
        function mine(cc, r) { return !idx || r.pats.some(function (p) { return bcFind(idx, p).some(function (ch) { return bcCcs(idx, ch).indexOf(cc) >= 0 && !ownOther(ch, m); }); }); }
        for (i = 0; i < l.length; i++) { hit = rightsIn(l[i], m).filter(mine.bind(null, l[i]))[0]; if (hit) return hit; }
        return null;
    }
    function tvPat(p) { var star = p.slice(-1) === "*"; return { key: tvKey(star ? p.slice(0, -1) : p), star: star }; }
    var HOW = { guide: 3, tv: 3, name: 2, team: 1.5, rights: 1 };

    var where = {}, findTimer = null, findTok = 0, finding = false, findAt = 0;
    function findSoon(ms) { clearTimeout(findTimer); findTimer = setTimeout(findAll, ms || 300); }
    function guideEnd() { return Date.now() + 25 * 3600000; }         // the guide is read up to 26 h ahead (epg.js)
    /* The channels for every match still to come or in play, in small steps (the remote keeps answering) */
    var namedMemo = null, findDone = false;
    var calPool = [];                                                  // (2.5) the matches js/sportscal.js shows: their channels too, their score in play
    function findAll() {
        var cat = D.catalog(), tok = ++findTok;
        var seenIds = {}, pool = matches.concat(mine, ovPool, calPool, sheet.open && sheet.m ? [sheet.m] : []).filter(function (m) { if (seenIds[m.id]) return false; seenIds[m.id] = 1; return true; });
        var ms = pool.filter(function (m) {
            return m.state !== "post" && !/CANCEL|POSTPONED|ABANDON/.test(m.status) && (m.start < guideEnd() || m.start < pubDays || ((tvOf(m).length || tvRights(m) || hasLikely(m)) && (m.start < Date.now() + 17 * 86400000 || (sheet.open && sheet.m && sheet.m.id === m.id))) ||
                   (sheet.open && sheet.m && sheet.m.id === m.id && m.start < Date.now() + AHEAD_MS)) && Date.now() - m.start < 5 * 3600000;
        });
        /* (2.1.3) Light Mode: the channels of the matches in play or starting within 3 hours, and the match whose page is
           open; the others when you open them (134 matches through 27,000 channels took 84 s on a small Android TV,
           crash report #123) */
        if (TV.SMALL) ms = ms.filter(function (m) { return m.start < Date.now() + 3 * 3600000 || (sheet.open && sheet.m && sheet.m.id === m.id); });
        if (cat && sheet.open && sheet.m) aheadFor(sheet.m, cat);
        if (!cat || !ms.length) { ms.forEach(function (m) { where[m.id] = { langs: {}, order: [], n: 0 }; }); refreshShown(); return; }
        finding = true;
        var idx = {}, found = {}, chans = cat.live.chans.filter(visibleChan), now = Date.now(), tFind = now;
        ms.forEach(function (m) { found[m.id] = []; });
        // (2.4) one team named (oneOf), the Konferenz slots (#141)
        var idx1 = {}, slots = confSlots(pool), cfound = {}, cnets = {};
        slots.forEach(function (sl) { cfound[sl.id] = []; });
        var from = Infinity, to = 0;
        ms.forEach(function (m) { if (m.start < guideEnd()) { from = Math.min(from, m.start - 50 * 60000); to = Math.max(to, m.start + 3 * 3600000); } });
        // 0. the official broadcaster, by its name in your lists (weeks ahead, guide or not); in your language
        // the channels by their broadcaster's name: read once per playlist (21 000 names took a moment each time)
        if (!namedMemo || namedMemo.cat !== cat || namedMemo.n !== chans.length) {
            var nm = {};
            chans.forEach(function (ch) { var k = tvKey(ch.cname || ch.name); if (k) (nm[k] = nm[k] || []).push(ch); });
            namedMemo = { cat: cat, n: chans.length, named: nm };
        }
        var named = namedMemo.named, bidx = bcIndex(chans, cat), here = {};
        var keys = Object.keys(named), nets = {}, want = rights().cc === "US" ? "en" : TV.lang;
        function sliced(list, fn, done) {
            var k = 0;
            (function run() {
                if (tok !== findTok) return;
                var t0 = Date.now();
                for (; k < list.length && Date.now() - t0 < 10; k++) fn(list[k]);
                if (k < list.length) setTimeout(run, 0); else done();
            })();
        }
        function index(m) { aliasInto(idx, m); oneInto(idx1, m); }
        // (3.2) the public guides' matches among these
        var pubAll = [], pubMin = Infinity, pubMax = 0;
        ms.forEach(function (m) { pubMin = Math.min(pubMin, m.start - 95 * 60000); pubMax = Math.max(pubMax, m.start + 20 * 60000); });
        Object.keys(pubLists).forEach(function (cc) { pubLists[cc].list.forEach(function (x) { if (x.s >= pubMin && x.s <= pubMax) pubAll.push([cc, x]); }); });
        pubHit = {};
        function pubOne(o) {
            var ft = folded(o[1].t), h = o[1].at || !NOT_LIVE.test(ft) ? hits(ft, idx) : null, id;
            for (id in h || {}) if (h[id].side === 3 && pubShows(o[1], h[id].m)) (pubHit[id] = pubHit[id] || []).push(o);
        }
        function broadcaster(m) {
            // (3.2) the channel itself, named by its country's guide: sure, as your own guide's
            var pb = pubHit[m.id], byC = {};
            (pb || []).forEach(function (o) {
                o[1].tv.forEach(function (n) {
                    var mineToo = bcFind(bidx, n).filter(function (ch) { return bcCcs(bidx, ch).indexOf(o[0]) >= 0; }), l = byC[o[0]] = byC[o[0]] || [], k = bcKey(n);
                    mineToo.forEach(function (ch) { found[m.id].push({ ch: ch, how: "tv" }); });
                    if (!l.some(function (y) { return y.k === k; })) l.push({ n: n, k: k, has: mineToo.length ? 1 : 0 });
                });
            });
            // said on the match: yours first, then in the guide's order, three at most
            if (pb) {
                pubTv[m.id] = { start: m.start, cc: {} };
                Object.keys(byC).forEach(function (cc) {
                    var has = byC[cc].filter(function (y) { return y.has; });
                    pubTv[m.id].cc[cc] = { has: Math.min(3, has.length), n: has.concat(byC[cc].filter(function (y) { return !y.has; })).slice(0, 3).map(function (y) { return y.n; }) };
                });
            } else if (pubTv[m.id] && pubLists[rights().cc]) delete pubTv[m.id];
            var ok = function (ch) { var l = langOf(ch); return !l || l === want; };
            tvOf(m).forEach(function (n) { (named[tvKey(n)] || []).forEach(function (ch) { if (ok(ch)) found[m.id].push({ ch: ch, how: "tv" }); }); });
            // the network that has the competition where you live: its channels, until the guide says which one
            var r = tvRights(m);
            if (r) {
                nets[m.id] = r.net; here[m.id] = true;
                r.pats.map(tvPat).forEach(function (p) {
                    (p.star ? keys.filter(function (k) { return k.indexOf(p.key) === 0; }) : named[p.key] ? [p.key] : []).forEach(function (k) {
                        named[k].forEach(function (ch) { if (ok(ch)) found[m.id].push({ ch: ch, how: "rights", pats: r.pats }); });
                    });
                });
            }
            // (2.4.2) your channels of other countries: their own network for the competition, ESPN's broadcasters of the match
            var want1 = firstCcs(), over = false;
            likelyOf(m, bidx).forEach(function (x) {
                found[m.id].push({ ch: x.ch, how: x.how, pats: x.pats });
                if (x.how !== "rights") return;
                pubCc[x.cc] = (pubCc[x.cc] || 0) + 1;
                // (2.5.2) a country put first gives the network's name too, instead of the one where you live
                if (!over && want1.indexOf(x.cc) >= 0) { over = true; nets[m.id] = x.net; here[m.id] = x.cc === rights().cc; }
                if (!nets[m.id]) nets[m.id] = x.net;
            });
        }
        // (2.4, #141) the network that has a competition's Konferenz where you live, a guess until the guide says
        slots.forEach(function (sl) {
            var cc = rights().cc, pat = TV_CONF[cc === "AT" || cc === "CH" ? "DE" : cc === "MC" ? "FR" : cc];
            pat = pat && pat[sl.lkey];
            if (!pat) return;
            cnets[sl.id] = pat.split("|")[0].replace("*", "").trim();
            pat.split("|").map(tvPat).forEach(function (p) {
                (p.star ? keys.filter(function (k) { return k.indexOf(p.key) === 0; }) : named[p.key] ? [p.key] : []).forEach(function (k) {
                    named[k].forEach(function (ch) { cfound[sl.id].push({ ch: ch, how: "rights" }); });
                });
            });
        });
        // 1. the providers' event channels, named after the match
        var i = 0;
        function byName() {
            if (tok !== findTok) return;
            if (i === 0) publish(false);                        // the official broadcasters, shown at once
            var t0 = Date.now();
            for (; i < chans.length && Date.now() - t0 < 12; i++) {
                var ch = chans[i], cf = chanFold(ch), h = hits(cf, idx);
                // (2.4) a channel naming one team ("NHL 07: Calgary Flames"), a competition's Konferenz (#141)
                if (!h || !full(h)) { var o1 = oneOf(cf, idx1); if (o1 && found[o1.id] && Math.abs(o1.start - now) < 12 * 3600000) found[o1.id].push({ ch: ch, how: "team" }); }
                if (slots.length && CONF_RE.test(cf)) slots.forEach(function (sl) { if (Math.abs(sl.start - now) < 18 * 3600000 && confNamed(cf, sl)) cfound[sl.id].push({ ch: ch, how: "name" }); });
                if (!h) continue;
                for (var id in h) if (h[id].side === 3 && Math.abs(h[id].m.start - now) < 18 * 3600000) found[id].push({ ch: ch, how: "name" });
            }
            if (i < chans.length) { setTimeout(byName, 0); return; }
            guide();
        }
        // 2. the TV guide: a programme naming both teams, on the air at the match's start
        function guide() {
            // (2.1, #92) what the helper's copy of the guide gave for the match page (aheadFor)
            ms.forEach(function (m) { var a = ahead[m.id]; if (a && a.cat === cat && a.start === m.start) a.list.forEach(function (x) { found[m.id].push(x); }); });
            publish(false);                                     // the channels named after the match, shown before the guide is read
            var test = function (s, e) { return e > from && s < to && e - s < 8 * 3600000; }, groups = [], g = 0;
            // the guide read in slices (all of it at once: up to 2 s on the M8 with a big playlist)
            if (TV.epg.scanSlices) TV.epg.scanSlices(chans, test, function (gs) { if (tok !== findTok) return; groups = gs; step(); });
            else { groups = TV.epg.scan ? TV.epg.scan(chans, test) : []; step(); }
            function step() {
                if (tok !== findTok) return;
                var t0 = Date.now();
                for (; g < groups.length && Date.now() - t0 < 12; g++) {
                    var gr = groups[g];
                    for (var p = 0; p < gr.progs.length; p++) {
                        var pr = gr.progs[p], ft = folded(pr[2]), h = hits(ft, idx), len = pr[1] - pr[0];
                        if (NOT_LIVE.test(ft)) continue;
                        // (2.4) one team named, on the air at the kickoff for 75 minutes at least
                        if ((!h || !full(h)) && len >= 75 * 60000 && len < 8 * 3600000) {
                            var o1 = oneOf(ft, idx1, function () { return pr[3] ? folded(String(pr[3]).slice(0, 240)) : ""; });
                            if (o1 && found[o1.id] && pr[0] < o1.start + 60 * 60000 && pr[1] > o1.start + 5 * 60000) for (var c1 = 0; c1 < gr.chans.length; c1++) found[o1.id].push({ ch: gr.chans[c1], how: "team", prog: pr });
                        }
                        // (2.4, #141) a Konferenz of a competition with a slot, on the air at its kickoff
                        if (slots.length && len < 8 * 3600000 && (CONF_RE.test(ft) || (pr[3] && SPORTY.test(ft)))) {
                            var cft = pr[3] ? ft + folded(String(pr[3]).slice(0, 240)) : ft;
                            if (CONF_RE.test(cft)) slots.forEach(function (sl) {
                                if (pr[0] < sl.start + 60 * 60000 && pr[1] > sl.start + 5 * 60000 && confNamed(cft, sl)) for (var c2 = 0; c2 < gr.chans.length; c2++) cfound[sl.id].push({ ch: gr.chans[c2], how: "guide", prog: pr });
                            });
                        }
                        if (pr[3] && (!h || !full(h)) && (h || SPORTY.test(ft))) {
                            var both = hits(ft + folded(String(pr[3]).slice(0, 240)), idx);
                            if (both) h = both;
                        }
                        if (!h) continue;
                        for (var id in h) {
                            var m = h[id].m;
                            if (h[id].side !== 3 || !(pr[0] < m.start + 60 * 60000 && pr[1] > m.start + 5 * 60000)) continue;
                            for (var c = 0; c < gr.chans.length; c++) found[id].push({ ch: gr.chans[c], how: "guide", prog: pr });
                        }
                    }
                }
                if (g < groups.length) { setTimeout(step, 0); return; }
                finish();
            }
        }
        function full(h) { for (var id in h) if (h[id].side === 3) return true; return false; }
        /* (2.5, seen on a real playlist) an event channel of the right network, named after another match: "ESPN+ 140 : Georgia
           Southern @ Toledo" was offered for Toronto - Detroit, ESPN+ having the NHL. Today's matches first, then any
           "A @ B", "A vs B" in the name where neither team of this match is */
        var names = {}, EVENT = /\S{2,}\s+(?:@|vs?\.?|versus)\s+\S{2,}/i;
        function elsewhere(ch, m) {
            var n = names[ch.id];
            if (!n) { n = names[ch.id] = { h: hits(chanFold(ch), idx) || null, ev: EVENT.test(ch.raw || ch.name || "") }; n.full = !!n.h && full(n.h); }
            var mine = n.h && n.h[m.id];                          // (one side only: "New York" of another match)
            return !(mine && mine.side === 3) && (n.full || (n.ev && !mine));
        }
        function publish(last) {
            if (tok !== findTok) return;
            ms.forEach(function (m) {
                found[m.id] = found[m.id].filter(function (x) { return (x.how !== "rights" && x.how !== "tv") || !elsewhere(x.ch, m); });
                var l = found[m.id], sure = l.some(function (x) { return x.how === "guide" || x.how === "tv"; });
                // a step that found nothing yet for a match keeps what an earlier search had found for it
                if (!last && !l.length && where[m.id] && where[m.id].n) return;
                /* (2.4.2) the guide named the match: the likely channels after it, those of a network it did not name
                   only (the guide says beIN SPORTS 2: not beIN SPORTS 1 to 9 as well) */
                var sureL = sure ? l.filter(function (x) { return x.how !== "rights"; }) : l;
                if (sure) l.forEach(function (x) { if (x.how === "rights" && x.pats && !sureL.some(function (y) { return y.how !== "rights" && netHas(x.pats, y.ch); })) sureL.push(x); });
                where[m.id] = arrange(sureL);
                where[m.id].net = nets[m.id] || "";
                where[m.id].here = !!here[m.id];
                where[m.id].guess = !sure && l.some(function (x) { return x.how === "rights"; });
            });
            // (2.4, #141) the Konferenz slots: the same way
            confNow = slots;
            slots.forEach(function (sl) {
                var l = cfound[sl.id], sure = l.some(function (x) { return x.how !== "rights"; });
                if (!last && !l.length && confWhere[sl.id] && confWhere[sl.id].n) return;
                confWhere[sl.id] = arrange(sure ? l.filter(function (x) { return x.how !== "rights"; }) : l);
                confWhere[sl.id].net = cnets[sl.id] || "";
                confWhere[sl.id].guess = !sure && l.length > 0;
            });
            if (last && slots.length) TV.log("sports: Konferenz channels for " + slots.filter(function (sl) { return confWhere[sl.id].n; }).length + " of " + slots.length + " slots");
            if (slots.length && visible) drawConfSoon();
            refreshShown();
        }
        function finish() {
            finding = false; findDone = true; findAt = Date.now();
            if (visible && !behind.ch) behindCheck();
            publish(true);
            pubAsk();
            TV.log("sports: channels found for " + ms.filter(function (m) { return where[m.id].n; }).length + " of " + ms.length + " matches in " + (Date.now() - tFind) + " ms");
        }
        sliced(ms, index, function () { sliced(pubAll, pubOne, function () { sliced(ms, broadcaster, byName); }); });
    }
    /* (2.1, #92) The match page, for a kickoff the guide on the screen does not reach yet (a big playlist's keeps 12 hours,
       the others about a day; a Champions League evening looked at in the morning): your provider's guide as the helper
       keeps it, 3 days ahead, asked for the hour of the kickoff, titles only (js/epg.js ahead). A programme then whose
       title names both teams ("Liverpool - Porto | UEFA Champions League"), as the guide's step above finds them. Once per
       match and playlist, again after 30 minutes; nothing is asked when the guide here has those hours */
    var AHEAD_MS = 3 * 86400000, ahead = {}, aheadN = 0;
    function aheadFor(m, cat) {
        var now = Date.now(), kick = m.start, a = ahead[m.id];
        if (!TV.epg.ahead || m.state === "post" || /CANCEL|POSTPONED|ABANDON/.test(m.status) || kick > now + AHEAD_MS || kick + 60 * 60000 < now) return;
        if (a && a.cat === cat && a.start === kick && (a.busy || now - a.at < 30 * 60000)) return;
        if (++aheadN > 60) { ahead = {}; aheadN = 1; }
        a = ahead[m.id] = { cat: cat, start: kick, at: now, busy: true, list: [] };
        var idx = {}, idx1 = {}, asked = 0;
        aliasInto(idx, m);
        oneInto(idx1, m);
        TV.epg.ahead(cat.live.chans, kick + 5 * 60000, kick + 60 * 60000, visibleChan).then(function (groups) {
            groups.forEach(function (gr) {
                asked += gr.chans.length;
                gr.progs.forEach(function (pr) {
                    if (pr[1] - pr[0] >= 8 * 3600000 || !(pr[0] < kick + 60 * 60000 && pr[1] > kick + 5 * 60000)) return;
                    var ft = folded(pr[2]), h = !NOT_LIVE.test(ft) && hits(ft, idx), x = h && h[m.id];
                    if (x && x.side === 3) gr.chans.forEach(function (ch) { a.list.push({ ch: ch, how: "guide", prog: pr }); });
                    // (2.4) one team named (oneOf), the programme on the air at the kickoff for 75 minutes at least
                    else if (!NOT_LIVE.test(ft) && pr[1] - pr[0] >= 75 * 60000 && oneOf(ft, idx1, function () { return pr[3] ? folded(String(pr[3]).slice(0, 240)) : ""; }) === m) gr.chans.forEach(function (ch) { a.list.push({ ch: ch, how: "team", prog: pr }); });
                });
            });
        }, function () {}).then(function () {
            a.busy = false; a.at = Date.now();
            if (!asked) return;
            TV.log("sports: the helper's guide, " + asked + " channels at a kickoff in " + Math.round((kick - now) / 3600000) + " h: " + a.list.length + " show the match (" + (Date.now() - now) + " ms)");
            if (a.list.length && ahead[m.id] === a) findSoon(50);
        });
    }
    /* (2.1.3, #117) a channel's quality: its name's, else its category's ("Sky Sports Main Event" in a "4K" category) */
    function qOf(ch) {
        if (ch.q) return ch.q;
        var c = D.catOf(ch), t = String((c && (c.name || c.raw)) || "");
        return /\b(4K|UHD|2160P?)\b/i.test(t) ? "4K" : /\b(FHD|1080P?)\b/i.test(t) ? "FHD" : /\b(HD|720P?)\b/i.test(t) ? "HD" : "";
    }
    /* (2.4, #117) a copy without a mark: before its SD one. (2.5) What the player measured on that channel before the name's
       word (js/quality.js), and 50 or 60 frames a second a little ahead of 25 or 30 in the same quality (the name says
       "50 fps", or a stream measured it): a tenth of a step, never over a better quality */
    function qRank(ch) { var q = qOf(ch), i = TV.quality.chanInfo(ch, q); return (i.tier || (q ? S.qualityRank(q) : 1.5)) + (i.hfr ? 0.25 : 0); }
    // (2.5) the tier a channel is filtered by (Where to Watch of a match with more than six channels): 4K, 1080p, HD (720p and the unmarked), SD
    function qTier(ch) { var q = qOf(ch), i = TV.quality.chanInfo(ch, q); return i.tier || (q ? S.qualityRank(q) : 2); }
    /* One line per channel and quality, grouped by language, yours first */
    function arrange(list) {
        var byKey = {}, langs = {}, order = [], n = 0, now = Date.now();
        list.forEach(function (x) {
            // one line per channel and quality: its 4K beside its HD (#38), each the best way it was found
            var k = (x.ch.key || x.ch.id) + "|" + qOf(x.ch), o = byKey[k];
            if (!o || HOW[x.how] > HOW[o.how] || (HOW[x.how] === HOW[o.how] && qRank(x.ch) > qRank(o.ch))) byKey[k] = x;
        });
        /* (2.1.3, #117) the same channel in two qualities (its HD in the UK category, its 4K in a "4K" one) is one channel:
           what the guide says of one is true of the other, both in the same language, the best quality first. The 4K copy
           had no programme from the guide, so its 720p copy came first and played */
        var byName = {}, langFix = {};
        Object.keys(byKey).forEach(function (k) { var x = byKey[k], nk = tvKey(x.ch.cname || x.ch.name); (byName[nk] = byName[nk] || []).push(x); });
        Object.keys(byName).forEach(function (nk) {
            var all = byName[nk], ls = {};
            if (all.length < 2) return;
            all.forEach(function (x) { var l = langOf(x.ch); if (l) ls[l] = 1; });
            // a name in two languages ("Eurosport 1" French and German) is two channels: one group per language; a copy with
            // no language joins the only language there is
            var one = Object.keys(ls).length <= 1 ? Object.keys(ls)[0] || "" : null, groups = {};
            all.forEach(function (x) { var l = langOf(x.ch) || (one !== null ? one : "?" + keyOf(x)); (groups[l] = groups[l] || []).push(x); });
            Object.keys(groups).forEach(function (l) {
                var g = groups[l];
                if (g.length < 2) return;
                var best = g.slice().sort(function (a, b) { return HOW[b.how] - HOW[a.how] || (b.prog ? 1 : 0) - (a.prog ? 1 : 0); })[0];
                g.forEach(function (x) {
                    if (!x.prog && best.prog) byKey[keyOf(x)] = { ch: x.ch, how: best.how, prog: best.prog };
                    if (l && !langOf(x.ch)) langFix[keyOf(x)] = l;
                });
            });
        });
        function keyOf(x) { return (x.ch.key || x.ch.id) + "|" + qOf(x.ch); }
        Object.keys(byKey).forEach(function (k) {
            var x = byKey[k], l = langFix[k] || langOf(x.ch);
            if (!langs[l]) { langs[l] = []; order.push(l); }
            langs[l].push(x); n++;
        });
        order.forEach(function (l) {
            langs[l].sort(function (a, b) {
                var ao = a.prog && a.prog[0] <= now && a.prog[1] > now ? 1 : 0, bo = b.prog && b.prog[0] <= now && b.prog[1] > now ? 1 : 0;
                return bo - ao || HOW[b.how] - HOW[a.how] || qRank(b.ch) - qRank(a.ch) || (a.ch.num || 0) - (b.ch.num || 0);
            });
        });
        /* (2.1, #92) the screen's own language first (a Swedish TV: Swedish channels on top, though APL TV speaks English
           there, having no Swedish), then the interface's, then English. An English screen says less (many are left so):
           the interface's language leads then, as before */
        var sys = sysLang(), mine = sys && sys !== "en" ? sys : null;          // never "" (the channels with no language)
        // (2.1, #92) the language chosen in a match's Versions comes first of all, on every match (kept)
        var chose = TV.pref("sportsLang") || null;
        order.sort(function (a, b) { return (b === chose) - (a === chose) || (b === mine) - (a === mine) || (b === TV.lang) - (a === TV.lang) || (b === "en") - (a === "en") || langs[b].length - langs[a].length; });
        // (2.0, #69) your channels (Settings > Sports Channels) before every language, in your order, the best quality first:
        // the first one that has the match is the one OK plays
        var first = [];
        yourChannels().forEach(function (c) {
            var hit = [];
            order.forEach(function (l) { langs[l] = langs[l].filter(function (x) { if (tvKey(x.ch.cname || x.ch.name) === c.k) { hit.push(x); return false; } return true; }); });
            hit.sort(function (a, b) { return qRank(b.ch) - qRank(a.ch); });
            first = first.concat(hit);
        });
        // (2.5.2, #185) then the countries put first (Countries First): "the UK's channels for the Premier League", from anywhere
        var ccs = [];
        firstCcs().forEach(function (cc) {
            var hit = [], g = "cc:" + cc;
            order.forEach(function (l) { langs[l] = langs[l].filter(function (x) { if (tagCcs(x.ch).indexOf(cc) >= 0) { hit.push(x); return false; } return true; }); });
            if (!hit.length) return;
            hit.sort(function (a, b) {
                var ao = a.prog && a.prog[0] <= now && a.prog[1] > now ? 1 : 0, bo = b.prog && b.prog[0] <= now && b.prog[1] > now ? 1 : 0;
                return bo - ao || HOW[b.how] - HOW[a.how] || qRank(b.ch) - qRank(a.ch) || (a.ch.num || 0) - (b.ch.num || 0);
            });
            langs[g] = hit; ccs.push(g);
        });
        if (ccs.length || first.length) order = order.filter(function (l) { return langs[l].length; });
        order = ccs.concat(order);
        if (first.length) { langs.yours = first; order.unshift("yours"); }
        return { langs: langs, order: order, n: n };
    }
    /* (2.5.2, #185) Countries First: their channels come before the languages on every match, in the order chosen. A
       channel's countries: its own tag's, its category's ("UK| SPORTS") */
    function firstCcs() { var p = TV.pref("sportsCcs"); return Array.isArray(p) ? p.filter(function (c) { return /^[A-Z]{2}$/.test(c); }) : []; }
    function tagCcs(ch) { return (TV.epg.chanCountries ? TV.epg.chanCountries(ch, D.catOf(ch) || {}) : []).map(function (x) { return String(x).toUpperCase(); }); }
    function ccName(cc) { return TV.epg.countryName ? TV.epg.countryName(cc.toLowerCase()) : cc; }
    // the countries your playlists have channels of, the ones chosen first
    function ccMenu(at, then) {
        var mine = firstCcs(), n = {}, cat = D.catalog(), list;
        ((cat && cat.live && cat.live.cats) || []).forEach(function (c) { if (c.adult) return; var l = TV.epg.chanCountries({ name: "", raw: "" }, c); if (l[0]) { l = l[0].toUpperCase(); n[l] = (n[l] || 0) + (c.count || c.n || 1); } });
        list = mine.concat(Object.keys(n).filter(function (cc) { return mine.indexOf(cc) < 0; }).sort(function (a, b) { return ccName(a) < ccName(b) ? -1 : 1; }));
        function set(l, k) { TV.setPref("sportsCcs", l.length ? l : null); ccMenu(k, then); if (then) then(); }
        TV.menu(T("Countries First"), [{ label: T("Automatic"), sub: T("Your language's channels first"), check: !mine.length, focus: at === "", run: function () { set([], ""); } }].concat(list.map(function (cc) {
            var i = mine.indexOf(cc);
            return { label: ccName(cc), sub: i >= 0 && mine.length > 1 ? String(i + 1) : "", check: i >= 0, focus: at === cc, run: function () { set(i >= 0 ? mine.filter(function (x) { return x !== cc; }) : mine.concat(cc), cc); } };
        })));
    }
    function ccLine() { var l = firstCcs(); return l.length ? l.map(ccName).join(", ") : T("Automatic"); }
    function yourChannels() { var p = TV.pref("sportsChannels"); return Array.isArray(p) ? p.filter(function (c) { return c && c.k; }) : []; }
    // (2.1, #92) the screen's own language, as the channels' tags give it ("sv-SE" -> "sv"; Norwegian's nb and nn -> "no";
    // Croatian, Bosnian, Serbian -> "sr", the lists' EXYU)
    var SYS_AS = { nb: "no", nn: "no", hr: "sr", bs: "sr", sh: "sr", iw: "he" };
    function sysLang() {
        var l = String(global.navigator && (global.navigator.language || global.navigator.userLanguage) || "").slice(0, 2).toLowerCase();
        return SYS_AS[l] || (/^[a-z]{2}$/.test(l) ? l : "");
    }
    var LANGS = { fr: "French", en: "English", es: "Spanish", pt: "Portuguese", it: "Italian", de: "German", nl: "Dutch", sq: "Albanian", ar: "Arabic", tr: "Turkish",
                  pl: "Polish", ro: "Romanian", el: "Greek", ru: "Russian", sr: "Serbo-Croatian", hi: "Hindi", ur: "Urdu", fa: "Persian", sv: "Swedish", no: "Norwegian",
                  da: "Danish", fi: "Finnish", zh: "Chinese", ja: "Japanese", ko: "Korean", ku: "Kurdish", af: "Africa", multi: "Multi-Language" };
    // (2.4.3, #155) "*": every language's channels, in the order of the languages
    function langList(w, l) {
        if (!w || l === null) return [];
        return l === "*" ? w.order.reduce(function (a, x) { return a.concat(w.langs[x]); }, []) : w.langs[l] || [];
    }
    function langIn(w, ch) { for (var i = 0; w && i < w.order.length; i++) if (w.langs[w.order[i]].some(function (x) { return x.ch === ch; })) return w.order[i]; return ""; }
    function langName(l) { return l === "*" ? T("All Languages") : l === "yours" ? T("Your Channels") : /^cc:/.test(l || "") ? ccName(l.slice(3)) : LANGS[l] ? T(LANGS[l]) : l ? l.toUpperCase() : T("Other"); }
    // your channels changed: every match's channels arranged again
    TV.onPref(function (k) { if (k === "sportsChannels" || k === "sportsLang" || k === "sportsCcs") findSoon(200); });

    /* ---------- pictures and colours ---------- */
    function logo(u, w) {
        var m = /^https?:\/\/a\.espncdn\.com(\/i\/[^?#]+\.png)$/i.exec(u || "");
        return m ? "https://a.espncdn.com/combiner/i?img=" + m[1] + "&w=" + w + "&h=" + w : (u || "");
    }
    /* Dark logos on the dark screen (Tottenham's navy, Juventus' black): ESPN's own version drawn for a dark
       background when it has one (white), else a soft light halo behind. Each logo is looked at once (a 24 px copy,
       its lit pixels), the answer kept: "ok", "halo" or the dark-screen version's address. */
    var HALO = "radial-gradient(circle closest-side, rgba(255,255,255,0.95) 0, rgba(255,255,255,0.78) 58%, rgba(255,255,255,0.18) 86%, rgba(255,255,255,0) 100%)";
    var look = TV.load("sportsLogoLook2", {}) || {}, looking = {}, lookQueue = [], lookTimer = null;
    if (Object.keys(look).length > 4000) look = {};
    // each crest's own colour (its lit pixels' average): a crest the colour of its half gets another (colours())
    var tints = TV.load("sportsLogoTint", {}) || {}, tintTimer = null;
    if (Object.keys(tints).length > 4000) tints = {};
    function logoKey(u) { var m = /\/i\/[^?#&]+\.png/i.exec(u || ""); return m ? m[0] : String(u || ""); }
    function crestBg(u, w) {
        if (!u) return "none";
        var k = logoKey(u), a = look[k];
        if (a === undefined || !tints[k]) lookAt(u, k);
        if (a && a !== "ok" && a !== "halo") return TV.cssUrl(logo(a, w));
        return TV.cssUrl(logo(u, w)) + (a === "halo" ? ", " + HALO : "");
    }
    function lookAt(u, k) {
        if (looking[k] || !global.Image || !/^https?:/.test(u)) return;
        looking[k] = 1;
        lookQueue.push([u, k]);
        if (lookQueue.length === 1) setTimeout(lookNext, 300);
    }
    function lookNext() {
        var job = lookQueue[0];
        if (!job) return;
        function done(ans) {
            lookQueue.shift();
            if (ans) {
                look[job[1]] = ans;
                clearTimeout(lookTimer); lookTimer = setTimeout(function () { TV.save("sportsLogoLook2", look); }, 3000);
                if (ans !== "ok") repaintLogo(job[1], ans);
            }
            if (lookQueue.length) setTimeout(lookNext, 40);
        }
        darkness(logo(job[0], 64), function (d, tint) {
            if (tint && !tints[job[1]]) {
                tints[job[1]] = tint;
                // the tiles and the banner drawn again once the colours are known (only the tiles that change)
                clearTimeout(tintTimer);
                tintTimer = setTimeout(function () { TV.save("sportsLogoTint", tints); refreshShown(); if (strips[0] && strips[0].isHero) strips[0].draw(); }, 1200);
            }
            if (look[job[1]] !== undefined) { done(null); return; }        // only its colour was missing
            if (d === null) { done(null); return; }                         // unreadable: tried again next time the app starts
            if (!d) { done("ok"); return; }
            if (!/^https?:\/\/a\.espncdn\.com\/i\/.+\/500\/[^\/]+\.png$/i.test(job[0])) { done("halo"); return; }
            var alt = job[0].replace("/500/", "/500-dark/");
            darkness(logo(alt, 64), function (d2) { done(d2 === false ? alt : "halo"); });
        });
    }
    /* true: mostly too dark for the screen, false: fine, null: could not be read. A pixel is too dark when it stands
       out less than 1.8 times from the near-black background (navy, black, dark brown); a red or a green stands out */
    function darkness(src, cb) {
        var im = new global.Image(), fin = false, t = setTimeout(function () { end(null); }, 8000);
        function end(v, tint) { if (fin) return; fin = true; clearTimeout(t); cb(v, tint || null); }
        im.crossOrigin = "anonymous";
        im.onload = function () {
            try {
                var c = document.createElement("canvas"); c.width = c.height = 24;
                var x = c.getContext("2d"); x.drawImage(im, 0, 0, 24, 24);
                var px = x.getImageData(0, 0, 24, 24).data, n = 0, dark = 0, sr = 0, sg = 0, sb = 0;
                for (var i = 0; i < px.length; i += 4) {
                    if (px[i + 3] < 128) continue;
                    sr += px[i]; sg += px[i + 1]; sb += px[i + 2];
                    var l = 0.2126 * Math.pow(px[i] / 255, 2.2) + 0.7152 * Math.pow(px[i + 1] / 255, 2.2) + 0.0722 * Math.pow(px[i + 2] / 255, 2.2);
                    n++; if ((l + 0.05) / 0.054 < 1.8) dark++;
                }
                end(n < 20 ? false : dark / n > 0.55, n >= 20 ? [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)] : null);
            } catch (e) { end(null); }
        };
        im.onerror = function () { end(null); };
        im.src = src;
    }
    // the logos already on the screen, changed at once
    function repaintLogo(k, ans) {
        var els;
        try { els = document.querySelectorAll("[style*='" + k.replace(/[^A-Za-z0-9/._:?=&,-]/g, "") + "']"); } catch (e) { return; }
        for (var i = 0; i < els.length; i++) {
            var st = els[i].style.backgroundImage;
            if (!st || st.indexOf("gradient") >= 0) continue;
            els[i].style.backgroundImage = ans === "halo" ? st + ", " + HALO : st.split("/500/").join("/500-dark/");
        }
    }
    function rgba(hex, a) {
        var m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
        if (!m) return "rgba(70,76,92," + a + ")";
        var n = parseInt(m[1], 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
        if (r + g + b < 60) { r += 50; g += 50; b += 50; }                 // black: a little grey, or nothing shows
        return "rgba(" + r + "," + g + "," + b + "," + a + ")";
    }
    function awayFirst(m) { return !!AWAY_FIRST[m.sport] && m.src !== "365"; }
    function sides(m) { return awayFirst(m) ? [m.away, m.home] : [m.home, m.away]; }
    /* (2.4.1) The size of the scores' numbers: the longer of the two scores in characters, 1 (a goal), 2, 3 (basketball's
       100) or more (cricket's 307/6d). The tiles, the banner and the match's page draw 3 and more smaller, so a score
       never runs into a crest or the clock (98 over the Rockets' crest, 100 pushing the Raptors' out of the tile). */
    function scoreLen(two) { return Math.max(String(two[0].score || "0").length, String(two[1].score || "0").length); }
    function scoreCls(two) { var n = scoreLen(two); return n <= 1 ? " is-d1" : n === 2 ? " is-d2" : n === 3 ? " is-d3" : " is-long"; }

    /* ---------- the match cards ---------- */
    // A team that lost (a draw dims nobody)
    function result(t, m, st) { return st.done && (m.home.winner || m.away.winner) ? (t.winner ? " is-win" : " is-lose") : ""; }
    /* A match on another day than the one shown (a team's next match): its day with its time */
    function dayLabel(t) {
        var d0 = dayStart(0);
        if (t >= d0 && t < d0 + 86400000) return T("Today");
        if (t >= d0 + 86400000 && t < d0 + 2 * 86400000) return T("Tomorrow");
        if (t >= d0 - 86400000 && t < d0) return T("Yesterday");
        try { return new Date(t).toLocaleDateString(TV.locale, { weekday: "short", day: "numeric", month: "short" }); } catch (e) { return TV.dayName(new Date(t)); }
    }
    // Far ahead, the TV guide may not reach the match yet: nothing said rather than "not in your lists"
    function farAhead(m) { return m.start > Date.now() + 20 * 3600000; }
    /* A team's colour as a solid background under its crest: never so light the white crests vanish, never black */
    function shade(hex, k) {
        var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""), r = 58, g = 64, b = 82;
        if (m) { var n = parseInt(m[1], 16); r = n >> 16 & 255; g = n >> 8 & 255; b = n & 255; }
        var lum = 0.3 * r + 0.59 * g + 0.11 * b;
        if (lum > 175) k *= 0.5;                                                  // white, yellow: deeper
        if (lum < 24) { r += 40; g += 42; b += 50; }                              // black: a dark grey
        return "rgb(" + Math.round(r * k) + "," + Math.round(g * k) + "," + Math.round(b * k) + ")";
    }
    // Apple TV's Live & Upcoming cards: the two clubs' colours split on a slant
    function rgbOf(hex) { var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""), n = m ? parseInt(m[1], 16) : -1; return n < 0 ? null : [n >> 16 & 255, n >> 8 & 255, n & 255]; }
    function lum(c) { return c ? 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] : 0; }
    function far(x, y) { return !x || !y || Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) > 90; }
    /* The colours of a match: a black kit takes its second colour (Nice: red), and two alike (Italy and France, both
       blue) give the visitors their second one */
    /* A country's colours are its flag's, not ESPN's (Italy's kit is blue, its colour here green: France - Italy is
       blue against green). [main, second] by the country's code */
    var FLAG_COLORS = { FR: "0055A4 EF4135", IT: "009246 CE2B37", ES: "C60B1E FFC400", DE: "000000 DD0000", PT: "006600 DA291C", NL: "F36C21 21468B",
        BE: "EF3340 FDDA24", HR: "D7141A 171796", CH: "DA291C FFFFFF", AT: "ED2939 FFFFFF", DK: "C8102E FFFFFF", SE: "006AA7 FECC02", NO: "BA0C2F 00205B",
        FI: "002F6C FFFFFF", IS: "02529C DC1E35", IE: "169B62 FF883E", PL: "DC143C FFFFFF", CZ: "D7141A 11457E", SK: "0B4EA2 EE1C25", SI: "005CE5 ED1C24",
        HU: "CE2939 477050", RO: "FCD116 002B7F", BG: "00966E D62612", RS: "C6363C 0C4076", BA: "002395 FECB00", ME: "C40308 D3AE3B", MK: "D20000 FFE600",
        AL: "E41E20 000000", XK: "244AA5 D0A650", GR: "0D5EAF FFFFFF", TR: "E30A17 FFFFFF", UA: "0057B7 FFD700", GE: "FF0000 FFFFFF", AM: "D90012 0033A0",
        AZ: "00B5E2 EF3340", CY: "D57800 4E5B31", LV: "9E3039 FFFFFF", LT: "FDB913 006A44", EE: "0072CE 000000", LU: "00A1DE EF3340", MT: "CF142B FFFFFF",
        MD: "0046AE FFD200", BY: "C8313E 4AA657", RU: "0039A6 D52B1E", KZ: "00AFCA FEC50C", FO: "005EB8 EF303E", AD: "10069F FEDF00", SM: "5EB6E4 FFFFFF",
        LI: "002B7F CE1126", GI: "DA000C FFFFFF", MA: "C1272D 006233", DZ: "006233 D21034", TN: "E70013 FFFFFF", EG: "CE1126 000000", SN: "00853F FDEF42",
        CI: "F77F00 009E60", CM: "007A5E CE1126", NG: "008751 FFFFFF", GH: "006B3F FCD116", ML: "14B53A FCD116", BF: "EF2B2D 009E49", CD: "007FFF CE1021",
        ZA: "007749 FFB612", CV: "003893 CF2027", GN: "CE1126 009460", GA: "009E60 3A75C4", AO: "CC092F 000000", ZM: "198A00 EF7D00", BJ: "008751 FCD116",
        MR: "006233 D01C1F", LY: "000000 E70013", SD: "D21034 007229", KE: "006600 BB0000", TZ: "1EB53A 00A3DD", UG: "FCDC04 D90000", MG: "FC3D32 007E3A",
        US: "0A3161 B31942", CA: "D80621 FFFFFF", MX: "006847 CE1126", BR: "FEDF00 009C3B", AR: "74ACDF FFFFFF", UY: "5CBFEB FFFFFF", CO: "FCD116 003893",
        CL: "D52B1E 0039A6", PE: "D91023 FFFFFF", EC: "FFD100 034EA2", PY: "D52B1E 0038A8", BO: "007934 F9E300", VE: "FFCC00 00247D", CR: "002B7F CE1126",
        PA: "DA121A 005293", JM: "009B3A FED100", HN: "0073CF FFFFFF", SV: "0047AB FFFFFF", GT: "4997D0 FFFFFF", HT: "00209F D21034", CW: "002B7F F9E814",
        JP: "BC002D 1F2F98", KR: "CD2E3A 0047A0", KP: "ED1C27 024FA2", CN: "EE1C25 FFFF00", AU: "FFCD00 00843D", NZ: "000000 FFFFFF", SA: "006C35 FFFFFF",
        QA: "8A1538 FFFFFF", AE: "00732F FF0000", IR: "239F40 DA0000", IQ: "007A3D CE1126", JO: "007A3D CE1126", PS: "007A3D CE1126", SY: "CE1126 007A3D",
        LB: "ED1C24 00A651", OM: "DB161B 008000", BH: "CE1126 FFFFFF", KW: "007A3D CE1126", UZ: "1EB53A 0099B5", IN: "FF9933 138808", TH: "A51931 2D2A4A",
        VN: "DA251D FFFF00", ID: "FF0000 FFFFFF", MY: "010066 CC0001", FJ: "68BFE5 FFFFFF", WS: "002B7F CE1126", TO: "C10000 FFFFFF", PG: "CE1126 000000" };
    var NATION_COLORS = { england: "FFFFFF CF081F", scotland: "005EB8 FFFFFF", wales: "C8102E 00AB39", "northern ireland": "00A651 FFFFFF" };
    function kit(t) {
        var k = S.fold(t.name || ""), c = NATION_COLORS[k] || FLAG_COLORS[isoMap()[k] || FLAG_ISO[k] || ""];
        if (c && isNation(t)) { c = c.split(" "); return [c[0], c[1]]; }
        return [t.color, t.alt];
    }
    var FLAG_ISO = { "republic of ireland": "IE", ireland: "IE", "united states of america": "US", usa: "US", "bosnia herzegovina": "BA", "north macedonia": "MK", kosovo: "XK",
        turkiye: "TR", czechia: "CZ", "ivory coast": "CI", "cote d ivoire": "CI", "korea republic": "KR", "south korea": "KR", "dr congo": "CD", "cape verde": "CV", palestine: "PS" };
    function colours(a, b) {
        var ka = kit(a), kb = kit(b), ca = ka[0], cb = kb[0];
        if (lum(rgbOf(ca)) < 30 && lum(rgbOf(ka[1])) >= 30) ca = ka[1];
        if (lum(rgbOf(cb)) < 30 && lum(rgbOf(kb[1])) >= 30) cb = kb[1];
        if (!far(rgbOf(ca), rgbOf(cb)) && kb[1] && far(rgbOf(ca), rgbOf(kb[1]))) cb = kb[1];
        return [clear(a, ca, ka[1]), clear(b, cb, kb[1])];
    }
    /* Liverpool's red crest on Liverpool's red: the crest's own colour (looked at with its darkness) too close to the
       half behind it: the club's other colour, else a much deeper shade of the same one */
    function clear(t, c, alt) {
        var k = t && t.logo && logoKey(t.logo), seen = k && look[k], tint = k && tints[k], rc = rgbOf(c);
        if (seen === "halo") return c;                                      // on its light halo: it shows anyway
        if (seen && seen !== "ok") tint = [235, 235, 235];                 // drawn in its white version (Tottenham)
        if (!tint || !rc || far(rc, tint)) return c;
        if (alt && rgbOf(alt) && far(rgbOf(alt), tint) && lum(rgbOf(alt)) >= 30) return alt;
        var h = function (v) { v = Math.round(v * 0.42); return (v < 16 ? "0" : "") + v.toString(16); };
        return "#" + h(rc[0]) + h(rc[1]) + h(rc[2]);
    }
    function split(a, b, angle) { var cs = colours(a, b), c1 = shade(cs[0], 0.82), c2 = shade(cs[1], 0.82); return "linear-gradient(" + (angle || 112) + "deg, " + c1 + " 0%, " + c1 + " 50%, " + c2 + " 50%, " + c2 + " 100%)"; }
    function names2(m) { if (evBig(m)) return m.ev.short; var two = sides(m); return shown(two[0], false) + (awayFirst(m) ? " @ " : " \u2013 ") + shown(two[1], false); }
    /* (2.3) an event's card and page (not a duel's: those are drawn as a match): its session, its round, its main fight */
    function evBig(m) { return !!m.ev && m.ev.kind !== "duel"; }
    function sessName(n) {
        var x = /^FP(\d)$/i.exec(n || "");
        if (x) return T("Practice {n}", { n: x[1] });
        if (/^(SS|Sprint ?Shoot|Sprint ?Qual)/i.test(n)) return T("Sprint Qualifying");
        if (/^Sprint/i.test(n)) return T("Sprint");
        if (/^Qual/i.test(n)) return T("Qualifying");
        if (/^Prac/i.test(n)) return T("Practice");
        return /^Race$/i.test(n || "Race") ? T("Race") : n;
    }
    function byT(a, b) { return (Date.parse(a.t) || 0) - (Date.parse(b.t) || 0); }
    // a tournament's round of the day: the one in play, else the next, else the last played
    function dayRound(ev) {
        var l = ev.m.slice().sort(byT), x = l.filter(function (y) { return y.st === "in"; })[0] || l.filter(function (y) { return y.st === "pre"; })[0] || l[l.length - 1];
        return x ? x.r : "";
    }
    function evTitle(m) {
        var ev = m.ev, f;
        if (ev.kind === "race") return sessName((ev.ses[m.sess] || {}).n);
        if (ev.kind === "golf") return ev.rd ? T("Round {n}", { n: ev.rd }) : T(m.league[1]);
        if (ev.kind === "card") { f = ev.m[ev.m.length - 1]; return f ? lastName(f.a[1]) + " " + T("vs") + " " + lastName(f.b[1]) : T(m.league[1]); }
        return dayRound(ev) || T("Matches");
    }
    // its result so far: the session's first, the leader, the main fight's winner, a match in play
    function evLine(m) {
        var ev = m.ev, p, f;
        if (ev.kind === "race") { var s = ev.ses[m.sess] || {}; p = s.top && s.top[0]; return p && s.st !== "pre" ? "1. " + (p[2] || p[1]) : ""; }
        if (ev.kind === "golf") { p = ev.lead[0]; return p ? (p[2] || p[1]) + " " + p[4] : ""; }
        if (ev.kind === "card") { f = ev.m[ev.m.length - 1]; p = f && f.st === "post" ? (f.a[5] ? f.a : f.b[5] ? f.b : null) : null; return p ? T("{name} wins", { name: p[2] || p[1] }) : ""; }
        f = ev.m.filter(function (y) { return y.st === "in"; })[0];
        return f ? lastName(f.a[1]) + " " + T("vs") + " " + lastName(f.b[1]) : "";
    }
    function onAnotherDay(m) { var s = span(); return m.state === "pre" && (dayOff === "next" || m.start < s[0] || m.start >= s[1]) && !/CANCEL|POSTPONED/.test(m.status); }
    // dated: the row mixes days (My Teams in what comes next); a day's row says its time only
    function badge(m, dated) {
        var st = statusOf(m);
        if (m.state === "pre" && !/CANCEL|POSTPONED/.test(m.status) && (dated || (dayOff !== "next" && onAnotherDay(m)))) st.text = dayLabel(m.start) + " · " + TV.hhmm(m.start);
        return "<span class='mc__badge" + (st.live ? " is-live" : st.done ? " is-done" : "") + "'>" + esc(st.text) + "</span>";
    }
    function leagueLogo(m, size) { var u = logos[m.lkey]; return u ? "<i class='mc__lg' style='background-image:" + esc(crestBg(u, size || 48)) + "'></i>" : ""; }
    function makeCard(m, withLeague, dated) {
        var c = el("div", "card mc"), art = el("div", "card__art mc__art"), cap = el("div", "mc__cap"), sub = el("div", "mc__sub");
        c.appendChild(art); c.appendChild(cap); c.appendChild(sub);
        c._m = m;
        /* Apple TV's game tile: the two clubs' colours split on a slant, a jersey's mesh over them. Before the match
           the crests in their halves and the time in a dark capsule; in play and after, Apple's scoreboard across
           the tile (crest, score, the clock or "Final", score, crest), the loser's score dimmed, LIVE in its capsule. */
        c._update = function () {
            var st = statusOf(m), two = sides(m), w = where[m.id], bits = [], board = m.state !== "pre" && !/CANCEL|POSTPONED/.test(m.status);
            var cr = function (t, cls) { return "<i class='mc__crest" + cls + "' style='background-image:" + esc(crestBg(crest(t, m.sport), 160)) + "'></i>"; };
            /* the capsule between the scores: a short word as it is; the period and the clock on two lines ("QT2", "06:52");
               a long word smaller, on two lines if it must ("Terminé (t.a.b.)"). (2.4.1) The period and the clock always
               on two lines (the same in every tile of a row), and the room left depends on the scores (scoreCls,
               css/tv.css): a word on one line up to 12 letters next to goals, 9 next to two digits, 6 next to three.
               A match over says just "Final" when the rest has no room ("Endstand nach Verlängerung" next to
               basketball's three digits, "Elfmeterschießen" anywhere); its page says it all */
            var len = scoreLen(two), stx = String(st.text || "");
            if (st.done && (len >= 3 ? stx.length > 6 : /\S{11,}/.test(stx))) stx = T("Final");
            var dot = stx.indexOf(" · "), pill = dot > 0 ? "<span class='is-two'><em>" + esc(stx.slice(0, dot)) + "</em><em>" + esc(stx.slice(dot + 3)) + "</em></span>"
                : stx.length <= (len <= 1 ? 12 : len === 2 ? 9 : 6) ? "<span>" + esc(stx) + "</span>"
                : "<span class='is-long'>" + esc(stx) + "</span>";
            if (evBig(m)) board = false;                                    // (2.3) an event: its words, not a score
            var paintBg = "var(--mc-tex), " + (evBig(m) ? "linear-gradient(112deg, #232a3d 0%, #121620 100%)" : split(two[0], two[1], 110)), html = (evBig(m)
                    ? "<div class='mc__ev'><i style='background-image:" + esc(crestBg(logos[m.lkey] || "", 160)) + "'></i><b>" + esc(evTitle(m)) + "</b>" + (evLine(m) ? "<span class='spoil'>" + esc(evLine(m)) + "</span>" : "<span>" + esc(m.ev.city || "") + "</span>") + "</div>"
                    : board
                    ? "<div class='mc__board" + scoreCls(two) + "'>" + cr(two[0], "") + "<b class='" + result(two[0], m, st) + "'>" + esc(two[0].score || "0") + "</b>" + pill +
                      "<b class='" + result(two[1], m, st) + "'>" + esc(two[1].score || "0") + "</b>" + cr(two[1], "") + "</div>"
                    : cr(two[0], " mc__crest--a") + cr(two[1], " mc__crest--b")) +
                (board ? (st.live ? "<span class='mc__badge is-live'>" + esc(T("Live")) + "</span>" : "") : badge(m, dated)) +
                (isFavMatch(m) ? "<span class='mc__fav'>" + TV.icon("star", 20) + "</span>" : "");
            if (withLeague) bits.push(T(m.league[1])); else if (m.note) bits.push(m.note);
            // (2.4.2) a network's channels, the match not in the guide yet: "Likely on beIN SPORTS"
            var off = tvOf(m, true), tv = st.done ? "" : off.length ? off.slice(0, 2).join(", ") : w && w.net ? (w.guess && w.n ? T("Likely on {net}", { net: w.net }) : guideName(w) || w.net) : !w ? "" : w.n ? (w.n > 1 ? T("{n} channels", { n: w.n }) : T("1 channel")) : farAhead(m) ? "" : T("Not in your lists");
            var subHtml = (withLeague ? leagueLogo(m, 40) : "") + (bits.length ? "<span>" + esc(bits.join(" · ")) + "</span>" : "") + (bits.length && tv ? "<b class='mc__dot'>·</b>" : "") +
                (tv ? "<span class='mc__tv" + (w && w.n ? " is-on" : "") + "'>" + (w && w.n ? TV.icon("tv", 20) : "") + esc(tv) + "</span>" : "");
            /* the channels found, a refresh of the scores: each tile was made again from nothing (a screen of 120
               tiles froze 300 to 700 ms on the M8, and pressing ▼ then waited); now only what changed */
            var sig = paintBg + html + subHtml;
            if (sig === c._sig) return;
            c._sig = sig;
            art.style.background = paintBg;
            art.innerHTML = html;
            cap.textContent = names2(m);
            sub.innerHTML = subHtml;
        };
        c._update();
        return c;
    }

    /* ---------- the match's picture (Apple TV puts a photo behind a match) ----------
       After the match ESPN's photo of it (its report); otherwise the stadium's photo on Wikipedia (free pictures,
       credited on the screen), found by the venue's name and kept a month. Without one: the clubs' colours. */
    var venuePics = TV.load("sportsVenuePics", {}) || {}, venueAsk = {};
    if (Object.keys(venuePics).length > 400) venuePics = {};
    // { u, by } now, null: none, undefined: not known yet
    // a picture's arrival (already decoded when the browser has it): how long it took
    function seen(u, cb) {
        var im = new global.Image(), t = Date.now(), done = function () { cb(Date.now() - t); };
        im.src = u;
        if (im.decode) im.decode().then(done, done); else { im.onload = done; im.onerror = done; }
    }
    function photoNow(m) {
        var d = details[m.id] && details[m.id].d, v = venueKey(m), c = v && venuePics[v];
        if (m.state === "post" && d && d.photo) return { u: d.photo, by: T("Photo: ESPN") };
        if (!v) return null;
        if (!c) return undefined;
        return c.u ? { u: c.u.replace("/1920px-", "/1280px-"), by: T("Photo: Wikipedia") } : null;
    }
    var VENUE_WORD = / (stadium|stade|stadio|estadio|estadi|stadion|arena|park|parc|center|centre|field|ground|road|bowl|dome|garden|coliseum|velodrome) /;
    function venueKey(m) { return m.venue ? S.fold(m.venue + (m.city ? " " + m.city : "")) : ""; }
    function photoOf(m) {
        var v = m.venue, k = venueKey(m), c = k && venuePics[k];
        if (!k) return Promise.resolve(null);
        if (c && Date.now() - c.at < 30 * 86400000) return Promise.resolve(c.u ? { u: c.u, by: T("Photo: Wikipedia") } : null);
        if (venueAsk[k]) return venueAsk[k];
        var url = "https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=4&gsrsearch=" + encodeURIComponent(v + (m.city ? " " + m.city : "") + " stadium") +
                  "&prop=pageimages&piprop=thumbnail%7Cname&pithumbsize=1280&pilicense=free";
        venueAsk[k] = TV.fetchJSON(url, { timeout: 15000 }).then(function (j) {
            var q = j && j.query && j.query.pages, pages = [], u = "";
            var words = S.fold(v).split(" ").filter(function (w) { return w.length > 2 && !/^(stade|stadium|stadio|estadio|estadi|arena|park|parc|the|del|des|municipal)$/.test(w); });
            for (var id in q) if (Object.prototype.hasOwnProperty.call(q, id)) pages.push(q[id]);
            pages.sort(function (a, b) { return a.index - b.index; });
            /* a photo (not a logo, a map, a plan); the page that looks most like a venue: a venue's word in its title
               (stadium, arena, park…: 2, plus 2 with a word of the venue's name, plus 1 with it in the picture's name);
               without one, 1 for a word of the name; the search's order between equals ("Spectrum (arena)" loses to
               "Xfinity Mobile Arena", "Allianz" the company to "Juventus Stadium" for Turin's Allianz Stadium) */
            var best = -1;
            pages.forEach(function (p) {
                var t = S.fold(p.title), img = p.pageimage || "", fi = S.fold(img), src = p.thumbnail && p.thumbnail.source;
                if (!src || !/\.(jpe?g|webp)$/i.test(img) || /logo|map|plan|crest|badge|seat/i.test(img)) return;
                var named = words.some(function (w) { return t.indexOf(w) >= 0; }), pic = words.some(function (w) { return fi.indexOf(w) >= 0; });
                var sc = VENUE_WORD.test(" " + t + " ") ? 2 + (named ? 2 : 0) + (pic ? 1 : 0) : (named ? 1 : 0);
                if (sc > best) { best = sc; u = src; }
            });
            venuePics[k] = { at: Date.now(), u: u };
            TV.save("sportsVenuePics", venuePics);
            delete venueAsk[k];
            return u ? { u: u, by: T("Photo: Wikipedia") } : null;
        }, function () {
            venuePics[k] = { at: Date.now() - 29 * 86400000, u: "" };       // asked again tomorrow
            delete venueAsk[k];
            return null;
        });
        return venueAsk[k];
    }

    /* ---------- the banner: your teams' next match (Apple TV's MLS hero) ----------
       Your teams' match in play, else their next one; without favourites, what is live, else what comes next.
       ◀ ▶ past its buttons goes to the next one; it changes by itself every 10 s while you are elsewhere. */
    // How long until it starts; dated: the text says the day and the time already
    function countdown(m) {
        var d = m.start - Date.now(), d0 = dayStart(0), h = TV.hhmm(m.start), day = new Date(m.start);
        if (d <= 0) return { text: "" };
        if (d < 3600000) return { text: T("In {n} min", { n: Math.max(1, Math.round(d / 60000)) }) };
        if (m.start < d0 + 86400000) return { text: T("Today at {time}", { time: h }), dated: true };
        if (m.start < d0 + 2 * 86400000) return { text: T("Tomorrow at {time}", { time: h }), dated: true };
        day.setHours(0, 0, 0, 0);
        return { text: T("In {n} days", { n: Math.round((day.getTime() - d0) / 86400000) }) };
    }
    function longDay(t) { try { var s = new Date(t).toLocaleDateString(TV.locale, { weekday: "long", day: "numeric", month: "long" }); return s.charAt(0).toUpperCase() + s.slice(1); } catch (e) { return TV.dayName(new Date(t)); } }
    function featured() {
        var favs = mine.filter(ofSport).filter(function (m) { return m.state !== "post" && !stale(m) && !/CANCEL|POSTPONED/.test(m.status); });
        var list = favs.filter(isLive).concat(favs.filter(function (m) { return !isLive(m); }).sort(byTime)), ours = true;
        if (!list.length) {
            ours = false;
            var day = shownList().filter(function (m) { return !/CANCEL|POSTPONED/.test(m.status); });
            list = day.filter(isLive).concat(day.filter(function (m) { return m.state === "pre"; }).sort(byTime));
        }
        return { list: list.slice(0, 6), ours: ours };
    }
    function Hero(f) {
        this.root = el("div", "sh"); this.items = f.list; this.ours = f.ours; this.index = 0; this.active = false; this.t0 = Date.now();
        // every match of the banner: its photo asked and loaded now, so turning to it shows it at once
        this.items.forEach(function (m) { photoOf(m).then(function (p) { if (p) seen(p.u, function () {}); }); });
        this.key = "hero"; this.isHero = true; this.cards = [this];
        var self = this;
        this.nav = new TV.Nav({
            onSelect: function (i) { if (self.acts[i]) self.acts[i](); },
            onEdge: function (dir) { if ((dir === "left" || dir === "right") && self.items.length > 1) { self.go(dir === "left" ? -1 : 1); return true; } }
        });
        this._update = function () { self.draw(); };
        this.draw();
    }
    Hero.prototype.go = function (d) {
        this.index = (this.index + d + this.items.length) % this.items.length;
        TV.sound.tick();
        this.draw();
    };
    Hero.prototype.current = function () { return this.items[this.index]; };
    Hero.prototype.ahead = function () {
        var self = this;
        clearTimeout(this.aheadTimer);
        this.aheadTimer = setTimeout(function () {
            if (!visible || zone > 0 || strips[0] !== self) return;
            if (Date.now() - TV.keyAt < 900) { self.ahead(); return; }     // not while you move: a moment later
            for (var i = 0; i < self.items.length; i++) {
                var m = self.items[i];
                if (self.slides[m.id] || i === self.index) continue;
                // only its picture layer: the text and the buttons on screen stay as they are
                self.slideFor(m);
                self.near();
                self.ahead();                                               // the next one a moment later
                return;
            }
        }, 1200);
    };
    Hero.prototype.setActive = function (on) { this.active = on; if (on) this.nav.refocus(); else this.nav.blur(); this.near(); };
    /* A match's picture layer, made (or made again when its photo or score changed) without touching the text */
    Hero.prototype.slideFor = function (m) {
        var self = this, two = sides(m), score = m.state !== "pre" && !/CANCEL|POSTPONED/.test(m.status), ph = photoNow(m);
        if (ph === undefined) photoOf(m).then(function (p) { if (p && self.items[self.index] === m) self.draw(); });
        if (!this.slidesEl) {
            this.root.innerHTML = "<div class='sh__slides'></div><div class='sh__fg'></div>";
            this.slidesEl = this.root.firstChild; this.fgEl = this.root.lastChild; this.slides = {};
        }
        var vid = !!behind.ch && behind.m && behind.m.id === m.id;           // (2.3) its channel playing behind the banner
        var sk = m.id + "|" + (ph ? ph.u : "") + "|" + (score ? (two[0].score || "") + "-" + (two[1].score || "") : "") + (evBig(m) && score ? statusOf(m).text : "") + (vid ? "|v" : ""), sl = this.slides[m.id];
        if (!sl || sl._k !== sk) {
            var cs = colours(two[0], two[1]);
            var fresh = el("div", "sh__slide" + (ph ? " has-photo" : "") + (vid ? " is-video" : ""), (ph ? "<div class='sh__photo' style='background-image:" + esc(TV.cssUrl(ph.u)) + "'></div>"
                    : "<div class='sh__bg'><i style='background:" + esc(shade(cs[0], 0.82)) + "'></i><i class='sh__c2' style='background:" + esc(shade(cs[1], 0.82)) + "'></i></div><div class='sh__tex'></div>") +
                "<div class='sh__scrim'></div>" +
                (ph ? "" : evBig(m) ? "<div class='sh__board'><i class='sh__crest' style='background-image:" + esc(crestBg(logos[m.lkey] || "", 300)) + "'></i><div class='sh__vs'>" + esc(score ? statusOf(m).text : TV.hhmm(m.start)) + "</div></div>" :
                      "<div class='sh__board" + (score ? scoreCls(two) : "") + "'><i class='sh__crest' style='background-image:" + esc(crestBg(crest(two[0], m.sport), 300)) + "'></i>" +
                      (score ? "<div class='sh__score'>" + esc(two[0].score || "0") + "<i>–</i>" + esc(two[1].score || "0") + "</div>" : "<div class='sh__vs'>" + esc(TV.hhmm(m.start)) + "</div>") +
                      "<i class='sh__crest' style='background-image:" + esc(crestBg(crest(two[1], m.sport), 300)) + "'></i></div>"));
            fresh._k = sk;
            if (sl) { var old = sl; old.classList.remove("is-on"); setTimeout(function () { if (old.parentNode) old.parentNode.removeChild(old); }, 600); }
            this.slidesEl.appendChild(fresh);
            this.slides[m.id] = sl = fresh;
            void fresh.offsetWidth;                                         // so it fades in, not appears
        }
        return sl;
    };
    /* The match shown, and the ones that can come next. The graphics chip blends each of the six almost transparent
       pictures at every frame (7 of the 12 million pixels a frame drawn on Sports), too much for an LG G5: on LG only
       the next one (and the one before, while you are on the banner) stays ready, the others are not drawn (tv.css,
       .is-webos). The next one is made ready once the fade is over, never during a move. */
    Hero.prototype.near = function () {
        var self = this, n = this.items.length, cur = this.items[this.index];
        if (!cur || !this.slides) return;
        for (var sid in this.slides) if (Object.prototype.hasOwnProperty.call(this.slides, sid)) this.slides[sid].classList.toggle("is-on", sid === String(cur.id));
        clearTimeout(this.nearTimer);
        this.nearTimer = setTimeout(function () {
            var at = self.items[self.index], nx = n > 1 ? self.items[(self.index + 1) % n] : null, pv = n > 2 && self.active ? self.items[(self.index - 1 + n) % n] : null;
            if (!at || at !== cur) return;
            for (var id in self.slides) if (Object.prototype.hasOwnProperty.call(self.slides, id))
                self.slides[id].classList.toggle("is-near", !!(nx && id === String(nx.id)) || !!(pv && id === String(pv.id)));
        }, 650);
    };
    Hero.prototype.move = function (d) { this.nav.move(d < 0 ? "left" : "right"); return true; };
    Hero.prototype.draw = function () {
        var m = this.items[this.index], self = this;
        if (!m) return;
        var st = statusOf(m), two = sides(m), w = where[m.id], keepBtn = this.nav.index > 0 ? this.nav.index : 0;
        var cd = isLive(m) || st.done ? { text: st.text } : countdown(m), when = cd.text;
        var meta = [cd.dated ? "" : longDay(m.start) + " · " + TV.hhmm(m.start), m.venue].filter(Boolean).join(" · ");
        var list = w ? (w.langs[w.order[0]] || []) : [], soon = isLive(m) || m.start - Date.now() < 45 * 60000;
        // "TF1, France 2 · French · Also in English, Spanish"
        var tv = !w ? "" : w.n && w.guess ? (w.here ? T("On {net} where you live", { net: w.net }) : T("Likely on {net}", { net: w.net })) + " · " + list.slice(0, 2).map(function (x) { return x.ch.name; }).join(", ") + (list.length > 2 ? " +" + (list.length - 2) : "")
               : w.n ? list.slice(0, 3).map(function (x) { return x.ch.name; }).join(", ") + (list.length > 3 ? " +" + (list.length - 3) : "") + " · " + langName(w.order[0]) +
                                 (w.order.length > 1 ? " · " + T("Also in {langs}", { langs: w.order.slice(1, 4).map(langName).join(", ") }) : "")
                           : w.net ? T("On {net} where you live", { net: w.net }) : farAhead(m) ? T("The channel comes with your TV guide, the day before.") : T("Not in your lists");
        var score = m.state !== "pre" && !/CANCEL|POSTPONED/.test(m.status);
        /* Apple TV's hero: the whole width, under the menu and the tabs; the two clubs' colours on a slant with the
           jersey's mesh, the crests and the score or the time on the right, the text at the bottom left, one white
           capsule and a round glass button, the dots in the middle at the bottom. */
        var ph = photoNow(m);
        var pill = "<span class='sh__pill" + (isLive(m) ? " is-live" : "") + "'>" + esc(isLive(m) || st.done ? st.text : TV.hhmm(m.start)) + "</span>";
        var line = function (t) {
            return "<div class='sh__team'><i style='background-image:" + esc(crestBg(crest(t, m.sport), 120)) + "'></i><span>" + esc(shown(t, true)) + "</span>" +
                   (score ? "<b class='" + result(t, m, st) + "'>" + esc(t.score || "0") + "</b>" : "") + "</div>";
        };
        // "Today at 21:00 · Mohamed V Stadium", "In 3 days · Saturday 21 November · San Siro"
        var day = isLive(m) || st.done ? (st.done ? longDay(m.start) : "") : cd.dated ? when : [when, longDay(m.start)].filter(Boolean).join(" · ");
        meta = [day, m.venue].filter(Boolean).join(" · ");
        if (ph && TV.DEV && !this.told) { this.told = 1; var h0 = this.t0; seen(ph.u, function () { TV.log("sports: banner photo shown " + (Date.now() - h0) + " ms after the page"); }); }
        /* Each match of the banner has its picture on a layer of its own, painted once: turning to another one fades
           layers (redrawing the whole banner at each ◀ ▶ cost the M8 about 150 ms a press). The text above is
           written again, a small part of the screen. */
        this.slideFor(m);
        this.near();
        var fg = "<div class='sh__txt'><div class='sh__cap'>" + pill + leagueLogo(m, 64) + "<span>" + esc(T(m.league[1]) + (m.note ? " · " + m.note : "")) + "</span>" +
                (this.ours ? "<span class='sh__ours'>" + TV.icon("star", 22) + esc(T("My Teams")) + "</span>" : "") + "</div>" +
            (evBig(m) ? "<div class='sh__team'><i style='background-image:" + esc(crestBg(logos[m.lkey] || "", 120)) + "'></i><span>" + esc(m.ev.name) + "</span></div>" +
                        "<div class='sh__team sh__team--ev'><span>" + esc(evTitle(m)) + "</span>" + (evLine(m) ? "<b>" + esc(evLine(m)) + "</b>" : "") + "</div>"
                      : line(two[0]) + line(two[1])) +
            (meta ? "<div class='sh__meta'>" + esc(meta) + "</div>" : "") +
            "<div class='sh__tv'>" + (w && w.n ? TV.icon("tv", 26) : "") + "<span>" + esc(tv) + "</span></div>" +
            "<div class='sh__btns'></div></div>" +
            (this.items.length > 1 ? "<div class='sh__dots'>" + this.items.map(function (x, i) { return "<i" + (i === self.index ? " class='is-on'" : "") + "></i>"; }).join("") + "</div>" : "");
        // the other matches' layers made ahead, one at a time while you stay at the top of the page
        this.ahead();
        /* The scores' refresh every 30 s drew the banner again even when nothing in it had changed: its text
           (1920x800) and its buttons were painted again each time (an LG G5's graphics chip: 13 ms, and the buttons) */
        var sig = fg + "|" + m.id + "|" + (list.length && soon ? list.map(function (x) { return x.ch.id; }).join(",") : "");
        if (sig === this._sig && this.nav.tiles.length) return;
        this._sig = sig;
        this.fgEl.innerHTML = fg;
        var box = this.fgEl.querySelector(".sh__btns"), tiles = [];
        this.acts = [];
        function btn(html, run, cls) { var b = el("div", "btn " + cls, html); box.appendChild(b); tiles.push(b); self.acts.push(run); }
        // one capsule (watch it, else its page) and, next to "Watch", a round glass button for the page
        if (list.length && soon) {
            btn(TV.icon("play", 28) + "<span class='btn__t'>" + esc(T("Watch on {name}", { name: list[0].ch.name })) + "</span>", function () { var chs = list.map(function (x) { return x.ch; }); behindTake(); TV.live.play(chs[0], chs); }, "btn--primary");
            btn(TV.icon("info", 30), function () { openMatch(m); }, "btn--round sh__round");
        } else btn(TV.icon("info", 28) + esc(T("Match Details")), function () { openMatch(m); }, "btn--primary");
        this.nav.setTiles(tiles, Math.min(keepBtn, tiles.length - 1));
        if (!this.active) this.nav.blur();
    };

    /* ---------- the page ---------- */
    var root, page, barEl, rowsEl, msgEl, chipNav = null, chipDefs = [], strips = [], zone = -1, visible = false;
    var pageTop = 0;
    var dayOff = 0, sportId = "all", matches = [], mine = [], loadTok = 0, loading = false, failed = false, timer = null, shownSig = "";
    function build() {
        root = TV.$("v-sports");
        root.innerHTML = "";
        page = el("div", "sports" + (TV.NATIVE ? " nat-y nat-page" : ""));              // (2.1) a phone: the page scrolls itself (css/tv2.css .nat-page)
        barEl = el("div", "sports__bar" + (TV.NATIVE ? " nat-x" : ""));   // (2.1) a phone: the days scroll themselves
        rowsEl = el("div", "sports__rows");
        msgEl = el("div", "empty sports__msg");
        page.appendChild(barEl); page.appendChild(rowsEl); page.appendChild(msgEl);
        root.appendChild(page);
        chipNav = new TV.Nav({ onSelect: function (i) { pick(chipDefs[i]); } });
        // the banner turns by itself while you look elsewhere on the page
        // only while you see it (on the tabs above it), its next photo decoded before it shows: turning while you
        // were down in the rows made the M8 decode a photo when you came back up
        setInterval(function () {
            var h = strips[0];
            if (!visible || !h || !h.isHero || zone !== -1 || h.items.length < 2 || TV.topNav() !== TV.shell.screen || behind.ch) return;
            if (Date.now() - TV.keyAt < 2500) return;                   // you are moving along the chips: not now
            var next = (h.index + 1) % h.items.length, ph = photoNow(h.items[next]);
            var go = function () { if (zone === -1 && strips[0] === h && visible) { h.index = next; h.draw(); } };
            if (ph) seen(ph.u, go); else go();
        }, 10000);
    }
    function count(id) { return matches.filter(function (m) { return id === "all" || m.sport === id; }).length; }
    function drawBar() {
        var at = chipNav.current() ? chipNav.index : -1;
        // Your favourites first; then the calendar; then ONE chip for the sports (the one you are on), which opens them
        // in a list: eight chips of sports went off the screen
        chipDefs = [{ favs: true, label: T("Favorites") }, { day: "past", label: T("Results"), first: true }, { day: 0, label: T("Today") }, { day: 1, label: T("Tomorrow") }, { day: "next", label: T("Upcoming") },
                    { cal: true, label: isCalDay() ? shortDay(dayStart(dayOff)) : T("Calendar") }];
        if (TV.sportsTable) chipDefs.push({ table: true, label: T("Standings") });          // (2.5.2, #183)
        var sports = SPORTS.filter(function (sp) { return count(sp.id) > 0; });
        if (sportId !== "all" && !sports.some(function (sp) { return sp.id === sportId; })) sportId = "all";
        if (sports.length > 1) {
            var cur = sportId === "all" ? null : SPORTS.filter(function (sp) { return sp.id === sportId; })[0];
            chipDefs.push({ sports: true, label: cur ? T(cur.label) : T("All Sports"), n: cur ? count(cur.id) : 0, first: true });
        }
        chipDefs.push({ opts: true, label: T("Options"), first: true });          // (2.3) the scores over a video, the match behind the banner
        barEl.innerHTML = "";
        var tiles = chipDefs.map(function (d) {
            var on = d.cal ? isCalDay() : d.day !== undefined ? d.day === dayOff : false;
            var c = el("div", "chip" + (on ? " is-current" : "") + (d.sports && sportId !== "all" ? " is-on" : "") + (d.first ? " sports__gap" : ""), (d.favs ? TV.icon("star", 24) + "&nbsp;" : d.cal ? TV.icon("calendar", 26) + "&nbsp;" : d.sports ? TV.icon("list", 24) + "&nbsp;&nbsp;" : d.opts ? TV.icon("gear", 24) : d.table ? TV.icon("cup", 26) : "") + (d.opts || d.table ? "<span class='sports__lb" + (d.opts ? " is-o" : "") + "'>" + esc(d.label) + "</span>" : esc(d.label)) + (d.n ? "<span class='chip__n'>" + d.n + "</span>" : ""));
            barEl.appendChild(c);
            return c;
        });
        // (2.5.2) a TV: the line fits in every language: closer, Options its icon only, then Standings too
        barEl.classList.remove("is-tight"); barEl.classList.remove("is-tighter");
        if (!TV.NATIVE && !TV.PORTRAIT) ["is-tight", "is-tighter"].forEach(function (k) {
            var a = tiles[0], z = tiles[tiles.length - 1];
            if (Math.max(a.offsetLeft + a.offsetWidth, z.offsetLeft + z.offsetWidth) - Math.min(a.offsetLeft, z.offsetLeft) > barEl.clientWidth - 160) barEl.classList.add(k);
        });
        chipNav.setTiles(tiles, at >= 0 ? Math.min(at, tiles.length - 1) : 2);
        if (zone !== -1 || !active()) chipNav.blur();
    }
    function pick(d) {
        if (!d) return;
        TV.sound.select();
        if (d.favs) { openSetup(); return; }
        if (d.cal) { openCal(); return; }
        if (d.table) { TV.sportsTable.open(); return; }
        if (d.sports) { sportsMenu(); return; }
        if (d.opts) { optionsMenu("o"); return; }
        if (d.day !== undefined) { if (d.day === dayOff) return; dayOff = d.day; matches = []; mine = []; load(true); }
        drawBar();
    }
    /* The sports in a list, like Live TV's categories: All Sports, then the ones with matches, each with its count */
    function sportsMenu() {
        var list = [{ id: "all", label: T("All Sports"), n: count("all") }].concat(SPORTS.filter(function (sp) { return count(sp.id) > 0; })
            .map(function (sp) { return { id: sp.id, label: T(sp.label), n: count(sp.id) }; }));
        TV.menu(T("Sports"), list.map(function (x) {
            return { label: x.label + "  ·  " + x.n, check: x.id === sportId, focus: x.id === sportId, run: function () { chooseSport(x.id); } };
        }));
    }
    function chooseSport(id) { if (id === sportId) return; sportId = id; drawRows(); drawBar(); }
    function msg(t, spin) {
        msgEl.className = "empty sports__msg" + (spin ? " is-spin" : "");
        if (spin) msgEl.innerHTML = TV.spinner(76); else msgEl.textContent = t;
        msgEl.style.display = t || spin ? "" : "none";
    }
    function ofSport(m) { return sportId === "all" || m.sport === sportId; }
    function shownList() { return matches.filter(ofSport); }
    function signature(list) { return list.map(function (m) { return m.id + (isLive(m) ? "*" : ""); }).join(","); }
    function sigNow() { return signature(shownList()) + "|" + signature(mine.filter(ofSport)) + "|" + sportId + "|" + dayOff; }
    // In play first, then what comes, then what is over (hidden if you chose so)
    function rank(m) { return isLive(m) ? 0 : m.state === "pre" ? 1 : 2; }
    function byRank(a, b) { return rank(a) - rank(b) || byTime(a, b); }
    function drawRows() {
        var was = strips[zone], wasKey = was && was.key, wasId = was && was.current() && was.current().id;
        var list = shownList();
        var my = mine.filter(ofSport).sort(byRank);
        rowsEl.innerHTML = ""; strips = [];
        shownSig = sigNow();
        if (!list.length && !my.length) {
            if (loading) { msg("", true); zone = -1; paint(); return; }
            msg(failed ? T("The scores can't be reached right now. Check the connection, then try again.") :
                dayOff === 0 ? T("No matches today in these leagues.") : dayOff === "next" ? T("No matches coming up in your competitions.") : dayOff === "past" ? T("No results this week in your competitions.") : T("No matches that day in these leagues."));
            zone = -1; paint(); return;
        }
        msg("");
        var f = featured();
        if (f.list.length) { var h = new Hero(f); strips.push(h); rowsEl.appendChild(h.root); }
        if (dayOff === "past") my.sort(function (a, b) { return b.start - a.start; });
        if (my.length) addRow("mine", T("My Teams"), my, true, "", "star", dayOff === "next" || dayOff === "past");
        // What comes next: a calendar, one row a day
        if (dayOff === "next" || dayOff === "past") {
            var byDay = {}, keys = [], back = dayOff === "past";
            list.forEach(function (m) { var d = new Date(m.start); d.setHours(0, 0, 0, 0); var k = d.getTime(); if (!byDay[k]) { byDay[k] = []; keys.push(k); } byDay[k].push(m); });
            keys.sort(function (a, b) { return back ? b - a : a - b; }).forEach(function (k) {
                // the day's matches by the competitions' order (Ligue 1 before the friendlies), then by time
                var l = byDay[k].sort(function (a, b) { return leagueRank(a) - leagueRank(b) || byTime(a, b); });
                addRow("d" + k, longDay(k), l, true, l.length > 1 ? T("{n} matches", { n: l.length }) : T("1 match"));
            });
            restore(wasKey, wasId);
            return;
        }
        var live = list.filter(isLive), confs = confShown(list);
        // (2.4, #141) a Konferenz in play first in Live Now, every one first in its competition's row
        var liveConf = confs.filter(function (sl) { return sl.ms.some(isLive); });
        if (live.length) addRow("live", T("Live Now"), liveConf.concat(live), true, "", "live");
        var by = {};
        list.forEach(function (m) { if (activeKey(m)) (by[m.lkey] = by[m.lkey] || []).push(m); });
        SPORTS.forEach(function (sp) {
            sp.leagues.forEach(function (lg) {
                var k = sp.id + "/" + lg[0], l = by[k];
                if (!l) return;
                var n = l.length, nl = l.filter(isLive).length;
                addRow(k, T(lg[1]), confs.filter(function (sl) { return sl.lkey === k; }).concat(l.sort(byRank)), false, [sportId === "all" ? T(sp.label) : "", nl ? T("{n} live", { n: nl }) : n > 1 ? T("{n} matches", { n: n }) : T("1 match")].filter(Boolean).join(" · "), logos[k] || "");
            });
        });
        restore(wasKey, wasId);
    }
    // (2.4, #141) the Konferenz slots of the matches shown that have a channel; drawn again when one is found later
    var confSig = "";
    function confShown(list) {
        var out = !confOn() ? [] : confNow.filter(function (sl) { return confChans(sl).length && sl.ms.some(function (m) { return list.indexOf(m) >= 0; }); });
        confSig = out.map(function (sl) { return sl.id; }).join(",");
        return out;
    }
    function drawConfSoon() {
        if (dayOff === "next" || dayOff === "past") return;
        var now = confNow.filter(function (sl) { return confChans(sl).length; }).map(function (sl) { return sl.id; }).join(",");
        if (now !== confSig) TV.calm(function () { if (visible) drawRows(); }, 500);
    }
    // the same row and the same match as before, if still there
    function restore(wasKey, wasId) {
        if (zone >= 0) {
            var z = -1;
            strips.forEach(function (s, i) { if (s.key === wasKey) z = i; });
            zone = z >= 0 ? z : Math.min(zone, strips.length - 1);
            var s = strips[zone], at = -1;
            if (s && !s.isHero) { s.items.forEach(function (m, i) { if (m.id === wasId) at = i; }); if (at > 0) s.focus(at, true); }
        }
        paint();
    }
    /* A row; its title starts with the competition's logo, a star (My Teams) or a red dot (Live Now) */
    function addRow(key, title, items, withLeague, sub, mark, dated) {
        // Apple's metrics: 80 px from the edge, 40 px between the tiles (four 410 px tiles, the fifth peeking)
        var s = new TV.Strip({ title: title, sub: sub, items: items, kind: "match", height: 330, gap: 40, left: 80, make: function (m) { return m.conf ? confCard(m) : makeCard(m, withLeague, dated); },
                               onFocus: function (i, m) { prepare(m); } });
        s.key = key;
        var t = s.root.querySelector(".row__title");
        if (t && mark) {
            var i = el("i", "row__mark" + (mark === "live" ? " is-live" : mark === "star" ? " is-star" : ""), mark === "star" ? TV.icon("star", 26) : "");
            if (mark !== "live" && mark !== "star") i.style.backgroundImage = crestBg(mark, 64);
            t.insertBefore(i, t.firstChild);
        }
        strips.push(s);
        rowsEl.appendChild(s.root);
    }
    /* A tile looked at for a moment: its page made ready (the match's details and photo, the summary found), so it
       opens complete. Waits for the arrows to rest: holding ▶ along a row asks nothing. */
    var prepTimer = null;
    function prepare(m) {
        clearTimeout(prepTimer);
        prepTimer = setTimeout(function () {
            if (!m || m.conf) return;
            var done = m.state === "post" && !/CANCEL|POSTPONED/.test(m.status);
            if (done) summaryOf(m).then(function (d) { if (d && d.photo) seen(d.photo, function () {}); });
            photoOf(m).then(function (p) { if (p && !done) seen(p.u, function () {}); });
            if (done && !noSummary(m)) findVideo(m);
        }, 450);
    }
    /* (2.0) Hide Scores (Settings): scores, results and scorers blurred everywhere in Sports (body.no-spoil, tv2.css), a
       match's own shown on its page with Show the Score */
    var revealed = {};
    document.body.classList.toggle("no-spoil", !!TV.pref("spoilerFree"));
    function refreshShown() {
        if (visible) strips.forEach(function (s) { s.cards.forEach(function (c) { if (c._update) c._update(); }); });
        if (sheet.open) sheet.draw();
        if (calPool.length) TV.sportsCal.fresh();
    }
    function active() { return visible && TV.shell && TV.shell.focusOn() === "view" && TV.shell.current() === "sports" && TV.topNav() === TV.shell.screen; }
    function paint(on) {
        if (!chipNav) return;
        if (on === undefined) on = active();
        strips.forEach(function (s, i) { s.setActive(on && i === zone); });
        if (TV.DEV) TV.perfTag = "z" + zone;
        if (on && zone === -1) chipNav.refocus(); else chipNav.blur();
        /* Down in the rows, as Apple's focus moves: the page goes only as far as needed to show the row whole
           (the banner stays half seen above the first row). Bringing each row to the top made the step from the
           banner to the first row a 736 px jump, the M8 missing frames while drawing what came in.
           The row's place and height read once (reading them at every press laid the page out again first). */
        var s0 = zone > 0 && strips[zone], top = zone > 0 ? pageTop : 0;
        if (s0) {
            // (2.4.1) without the room a computer keeps below each row for the focused tile (css/tv2.css)
            if (s0._top === undefined) { s0._top = s0.root.offsetTop; s0._h = s0.root.offsetHeight - (parseFloat(getComputedStyle(s0.root).paddingBottom) || 0); }
            if (s0._top - top < 110) top = s0._top - 110;
            if (s0._top + s0._h - top > 1060) top = s0._top + s0._h - 1060;
        }
        pageTop = top;
        page.style.transform = "translateY(" + (-top) + "px)";
        page.classList.toggle("is-down", zone > 0);
        document.body.classList.toggle("in-rows", !!on && zone > 0);
    }

    /* A club from 365Scores (the Ekstraklasa) in a competition ESPN has: ESPN's own match, the one its competition
       shows, with its details and its score in play; 365Scores' copy only when ESPN has none */
    function sameTeam(a, b, sport) { var al = aliases(a, sport); return aliases(b, sport).some(function (s) { return al.indexOf(s) >= 0; }); }
    function espnTwin(m, lists) {
        if (m.src !== "365" || is365(m.league)) return null;
        for (var i = 0; i < lists.length; i++) {
            for (var j = 0; lists[i] && j < lists[i].length; j++) {
                var x = lists[i][j];
                if (x.src === "365" || x.lkey !== m.lkey || Math.abs(x.start - m.start) > 20 * 60000) continue;
                if (sameTeam(m.home, x.home, m.sport) || sameTeam(m.home, x.away, m.sport) || sameTeam(m.away, x.home, m.sport) || sameTeam(m.away, x.away, m.sport)) return x;
            }
        }
        return null;
    }
    /* The day's matches, every league at once (six requests at a time). quiet: a refresh, nothing redrawn
       unless a match came, went or started. */
    function load(fresh) {
        // (2.3) whether the data server has the sports of people and fields: known first, 3 s at most (evCheck loads again if later)
        if (evOk === null && !evWait) {
            var tk0 = ++loadTok;
            evWait = 1;
            if (fresh) msg("", true);
            return Promise.race([evCheck(), new Promise(function (r) { setTimeout(r, 3000); })]).then(function () { if (evOk === null) evWait = 2; if (tk0 === loadTok) return load(fresh); });
        }
        var tok = ++loadTok, sp0 = span(), from = sp0[0], to = sp0[1], jobs = [], ahead = dayOff === "next" || dayOff === "past" || isCalDay(), t0 = Date.now();
        var back = dayOff === 0 ? nightFrom() : from, days = espnDaysIn(back, to);        // (2.4.1) Today: last night's boards too (carried)
        loading = true;
        if (fresh) { failed = false; mine = []; drawRows(); }
        /* Drawn as the competitions answer: the first matches in a second or two, not after the last of 170 requests
           (the Sports tab looked empty for 20 s on a slow network). Once the remote rests, never in the middle of a move. */
        var doneLists = [], partialTimer = null, partialShown = 0;
        function partial(l) {
            if (!l || !fresh || tok !== loadTok) return;
            doneLists.push(l);
            if (partialTimer) return;
            partialTimer = setTimeout(function () {
                partialTimer = null;
                if (tok !== loadTok || !loading || (!visible && !sheet.open)) return;
                var seen = {}, out = [];
                doneLists.forEach(function (x) { x.forEach(function (m) {
                    if (seen[m.id] || outOfDay(m, from, to) || !(activeKey(m) || isFavMatch(m)) || stale(m)) return;
                    seen[m.id] = 1; out.push(keep(m));
                }); });
                if (out.length <= partialShown) return;
                partialShown = out.length;
                matches = out.sort(byTime);
                TV.calm(function () { if (tok === loadTok && loading && visible) { drawBar(); drawRows(); } }, 250);
            }, partialShown ? 900 : 300);
        }
        function track(p) { jobs.push(p); p.then(partial); }
        /* (2.5.2) Boxing and wrestling come from a site read one request every 2.2 s: every match waited for them before its
           channels were looked for (32 s, a day not seen yet). They join the page when they are there */
        function slowly(p, sp) {
            var late = false;
            p.then(function add(l) {
                if (!late || !l || !l.length || tok !== loadTok) return;
                if (loading) { setTimeout(function () { add(l); }, 500); return; }
                var seen = {}, more = [];
                matches.forEach(function (m) { seen[m.id] = 1; });
                l.forEach(function (m) { if (!seen[m.id] && !outOfDay(m, from, to) && (activeKey(m) || isFavMatch(m)) && !stale(m)) { seen[m.id] = 1; more.push(keep(m)); } });
                if (!more.length) return;
                matches = matches.concat(more).sort(byTime);
                mine = mine.concat(more.filter(isFavMatch));
                TV.calm(function () { if (tok === loadTok && visible) { drawBar(); drawRows(); findSoon(300); } }, 500);
            });
            return Promise.race([p, new Promise(function (r) { setTimeout(function () { late = true; r(fresh ? null : matches.filter(function (m) { return m.sport === sp.id; })); }, 2500); })]);
        }
        function ask(sp, lg) {
            if (is365(lg)) { track(range365(sp, lg, back, to).then(null, function () { return null; })); return; }
            if (!ahead || !lg || sp.tsdb) { days.forEach(function (d) { var p = league(sp, lg, d).then(null, function () { return null; }); track(sp.tsdb ? slowly(p, sp) : p); }); return; }     // (2.4) TheSportsDB: a day a request
            // what comes next, the results, a calendar's day: the month (or the two months) at once
            monthsIn(days).forEach(function (ym) { track(month(sp, lg, ym).then(null, function () { return null; })); });
        }
        var asked0 = {};
        SPORTS.forEach(function (sp) {
            if (!shownSport(sp)) return;
            if (sp.all) { if (sp.leagues.some(function (lg) { return follows(sp, lg); }) || hasTeams(sp.id)) ask(sp, null); return; }
            sp.leagues.forEach(function (lg) { if (follows(sp, lg)) { asked0[sp.id + "/" + lg[0]] = 1; ask(sp, lg); } });
        });
        // (2.3) the tours and series of the players you follow, followed or not
        evLeagues().forEach(function (x) { if (!asked0[x.sp.id + "/" + x.lg[0]]) { asked0[x.sp.id + "/" + x.lg[0]] = 1; ask(x.sp, x.lg); } });
        return warmSchedules().then(function () {
            teamLeagues().forEach(function (x) { if (!asked0[x.sp.id + "/" + x.lg[0]]) { asked0[x.sp.id + "/" + x.lg[0]] = 1; ask(x.sp, x.lg); } });
            return Promise.all([Promise.all(jobs), myTeams(back, to, to <= Date.now())]);
        }).then(function (r) {
            // your teams' matches of that day in a competition you don't follow: its scoreboard too, for the score in play
            var more = [], asked = {};
            r[1].forEach(function (m) {
                var sp = sportOf(m.sport), mdays = ahead ? [espnDay(m.start)] : days;
                if (!sp || sp.all || m.start < back || m.start >= to || activeKey(m)) return;
                if (is365(m.league)) { if (!asked[m.lkey]) { asked[m.lkey] = 1; more.push(range365(sp, m.league, back, to).then(null, function () { return null; })); } return; }
                if (ahead) {
                    var ym = espnDay(m.start).slice(0, 6);
                    if (!asked[m.lkey + ym]) { asked[m.lkey + ym] = 1; more.push(month(sp, m.league, ym).then(null, function () { return null; })); }
                    return;
                }
                mdays.forEach(function (d) {
                    if (asked[m.lkey + d]) return;
                    asked[m.lkey + d] = 1;
                    more.push(league(sp, m.league, d).then(null, function () { return null; }));
                });
            });
            return Promise.all(more).then(function (extra) { return { lists: r[0].concat(extra), mine: r[1] }; });
        }).then(function (r) {
            if (tok !== loadTok) return;
            var seen = {}, out = [], ok = 0;
            r.lists.forEach(function (l) {
                if (!l) return;
                ok++;
                l.forEach(function (m) {
                    if (seen[m.id] || outOfDay(m, from, to) || !(activeKey(m) || isFavMatch(m)) || stale(m)) return;
                    seen[m.id] = 1; out.push(keep(m));
                });
            });
            loading = false; failed = !ok && jobs.length > 0;
            matches = out.sort(byTime);
            if (fresh) TV.log("sports: " + out.length + " matches (" + dayOff + ") in " + (Date.now() - t0) + " ms, " + jobs.length + " requests");
            // My Teams: your teams' matches in what is shown (today's, tomorrow's, or the calendar's)
            var mid = {}, twins = r.mine.map(function (m) { return espnTwin(m, r.lists); });
            twinFav = {};
            twins.forEach(function (tw) { if (tw) twinFav[tw.id] = 1; });         // its tile and banner say it is yours (★)
            mine = out.filter(isFavMatch);
            mine.forEach(function (m) { mid[m.id] = 1; });
            r.mine.forEach(function (m, i) { var tw = twins[i]; if (tw) m = tw; if (!mid[m.id] && !outOfDay(m, from, to)) { mid[m.id] = 1; mine.push(tw ? keep(m) : keepSoft(m)); } });
            officialTv(matches.concat(mine));
            if (!visible && !sheet.open) return;
            var show = function () {
                if (!visible && !sheet.open) return;
                var changed = fresh || sigNow() !== shownSig;
                if (changed) { drawBar(); drawRows(); } else refreshShown();
                if (changed || !findDone) findSoon(fresh ? 300 : 1500);
            };
            // a refresh (not a day you chose): drawn once the remote rests, never in the middle of a move
            if (fresh) show(); else TV.calm(show, 500);
        });
    }
    function tick() {
        clearTimeout(timer);
        if (!visible && !sheet.open) return;
        timer = setTimeout(function () {
            if (dayStart(0) !== today) { today = dayStart(0); load(false); }
            else if (!(TV.osd.isOpen && TV.osd.isOpen())) refreshLive();      // (2.3) a video full screen: js/scores.js asks, once a minute
            tick();
        }, 30000);
    }
    var today = dayStart(0);
    /* Every 30 s while a match is in play (or about to start): only its competition's scoreboard asked again, the
       scores changed in place. Asking every followed competition again (117 in the test, 190 requests) and
       searching the channels each time froze the M8 for 2.7 s every 30 s. */
    function refreshLive() {
        var now = Date.now(), ask = {}, jobs = [];
        matches.concat(mine, calPool).forEach(function (m) {
            if (!(isLive(m) || (m.state === "pre" && m.start - now < 15 * 60000 && now - m.start < 3 * 3600000))) return;
            var sp = sportOf(m.sport), k = m.lkey + "|" + espnDay(m.start);
            if (!sp || ask[k]) return;
            ask[k] = 1;
            // (2.3) cricket: one scoreboard for all its competitions (the data server has no other)
            jobs.push((is365(m.league) ? range365(sp, m.league, nightFrom(), dayStart(1)) : league(sp, sp.ev && sp.all ? null : m.league, espnDay(m.start))).then(null, function () { return null; }));
        });
        if (!jobs.length) return;
        Promise.all(jobs).then(function (lists) {
            lists.forEach(function (l) { (l || []).forEach(function (m) { if (store[m.id]) keep(m); }); });
            TV.calm(function () {                                       // once the remote rests
                if (!visible && !sheet.open) return;
                if (sigNow() !== shownSig) { drawBar(); drawRows(); findSoon(1500); } else refreshShown();
            }, 500);
        });
    }

    /* ---------- a match's page, FotMob style ----------
       The board (crests, score, minute, the scorers under each team), the buttons (Watch on…, Versions, the video
       summary), then tabs: Where to Watch (your channels), Summary (goals, cards, changes), Stats, Lineups, Table.
       ESPN's match summary (site.api.espn.com …/summary?event=), kept 30 s in play, 10 min after. */
    var sheet = { open: false, m: null, lang: "", zone: "btns", nav: null, tabNav: null, strip: null, el: null, list: [], tab: "", body: null, tabs: [] };
    var details = {}, videos = {}, videoFound = {};
    function eventId(m) { return m.id.slice(m.id.indexOf(":") + 1); }
    function noSummary(m) { var sp = sportOf(m.sport); return !!(sp && sp.ev); }
    function summaryOf(m) {
        var c = details[m.id];
        // (2.3) the data server's sports: their page is drawn from the board itself (m.ev, a cricket match's score)
        if (noSummary(m)) { if (!c) c = details[m.id] = { at: Date.now(), d: { events: [], stats: [], lineups: [], form: [], table: null, scorers: { h: [], a: [] }, photo: "" } }; return Promise.resolve(c.d); }
        if (c && c.p) return c.p;
        if (c && Date.now() - c.at < (isLive(m) ? 30000 : 10 * 60000)) return Promise.resolve(c.d);
        // a 365Scores competition's match: no ESPN summary, but its table (table365)
        var p = (m.src === "365" ? table365(m) : limited(function () { return espnJSON(API + m.sport + "/" + m.league[0] + "/summary?event=" + eventId(m), { timeout: 15000 }); })
            .then(function (j) { return readSummary(j, m); })).then(function (d) {
            details[m.id] = { at: Date.now(), d: d };
            return details[m.id].d;
        }, function (e) {
            TV.log("sports: summary: " + e.message);
            details[m.id] = { at: Date.now(), d: c ? c.d : null };
            return details[m.id].d;
        });
        details[m.id] = { at: c ? c.at : 0, d: c ? c.d : null, p: p };
        return p;
    }
    /* A 365Scores competition's table, from its standings (what the club list reads too): the columns 365Scores
       shows for that sport (no draws in basketball, no points in the EuroLeague), the group of the two teams when
       there are groups (the KHL's conferences), and in football the places 365Scores colours (European places,
       relegation). Kept 10 minutes, one minute while the match is played. */
    var stand365 = {};
    function standings365(id, live) {
        var c = stand365[id];
        if (c && c.p) return c.p;
        if (c && Date.now() - c.at < (live ? 60000 : 10 * 60000)) return Promise.resolve(c.j);
        var p = limited(function () { return TV.fetchJSON(S365 + "standings/?" + q365() + "&competitions=" + id, { timeout: 15000 }); }).then(function (j) {
            stand365[id] = { at: Date.now(), j: j };
            return j;
        }, function (e) {
            TV.log("sports: 365 standings " + id + ": " + e.message);
            stand365[id] = { at: Date.now(), j: c ? c.j : null };
            return stand365[id].j;
        });
        stand365[id] = { at: c ? c.at : 0, j: c ? c.j : null, p: p };
        return p;
    }
    function zone365(name) {
        return /champions league/i.test(name) ? "ucl" : /europa league/i.test(name) ? "uel" : /conference league/i.test(name) ? "uecl" :
               /relegation play/i.test(name) ? "relpo" : /relegation/i.test(name) ? "rel" : "";
    }
    function table365(m) {
        if (!is365(m.league)) return Promise.resolve(null);
        return standings365(String(m.league[0]).slice(5), isLive(m)).then(function (j) {
            var st = j && j.standings && j.standings[0], rows = (st && st.rows) || [];
            if (!rows.length) return null;
            var ids = [String(m.home.id), String(m.away.id)], cols = {}, dest = {}, groupOf = {};
            (st.headers || []).forEach(function (h) { cols[h.key] = 1; });
            (st.destinations || []).forEach(function (x) { dest[x.num] = zone365(x.name || ""); });
            rows.forEach(function (r) { var id = "365-" + (r.competitor && r.competitor.id); if (r.groupNum != null && ids.indexOf(id) >= 0) groupOf[id] = r.groupNum; });
            var num = function (v) { return v == null || v === "" ? "" : String(Math.round(v)); };
            // one group's table (or the whole one), titled with the app's name of the competition and the group's
            function tableOf(group) {
                var mine = group == null ? rows : rows.filter(function (r) { return r.groupNum === group; }), title = T(m.league[1]);
                if (group != null) (st.groups || []).forEach(function (g) { if (g.num === group && g.name) title += " · " + T(g.name); });
                var t = { title: title, rows: mine.map(function (r, i) {
                    var c = r.competitor || {}, gd = Math.round(r.ratio || 0);
                    return { rank: num(r.position) || String(i + 1), id: "365-" + c.id, team: c.name || "", logo: img365("Competitors", c.id, c.imageVersion),
                             gp: num(r.gamePlayed), w: num(r.gamesWon), d: cols.gamesEven ? num(r.gamesEven) : "", l: num(r.gamesLost),
                             gd: cols.ratio ? (gd > 0 ? "+" + gd : String(gd)) : "", pts: cols.points ? num(r.points) : "" };
                }) };
                if (m.sport === "soccer") t.zones = mine.map(function (r) { return dest[r.destinationNum] || ""; });
                return t;
            }
            /* the two teams' group; two groups (a KHL match between its conferences): the home team's, then the visitors' */
            // (2.5.2) js/sportstable.js: every group, whoever plays
            if (m.every) return { every: (st.groups || []).length > 1 ? st.groups.map(function (g) { return tableOf(g.num); }) : [tableOf(null)] };
            var gh = groupOf[ids[0]], ga = groupOf[ids[1]], table = tableOf(gh != null ? gh : ga);
            if (gh != null && ga != null && ga !== gh) table.more = tableOf(ga);
            return { events: [], stats: [], lineups: [], form: [], table: table, scorers: { h: [], a: [] }, photo: "" };
        });
    }
    // "Arda Güler" → "Güler", "Kevin De Bruyne" → "De Bruyne"
    function lastName(n) {
        var w = String(n || "").split(" ");
        if (w.length > 2 && /^(de|da|di|do|dos|das|del|della|van|von|der|den|le|la|el|al|du|mac|mc|ten|ter|ben|bin)$/i.test(w[w.length - 2])) return w.slice(-2).join(" ");
        return w[w.length - 1];
    }
    var STAT_ROWS = [["possessionPct", "Possession", "%"], ["totalShots", "Shots"], ["shotsOnTarget", "Shots on Target"], ["wonCorners", "Corners"],
                     ["foulsCommitted", "Fouls"], ["yellowCards", "Yellow Cards"], ["redCards", "Red Cards"], ["offsides", "Offsides"], ["saves", "Saves"],
                     ["totalPasses", "Passes"], ["passPct", "Pass Accuracy", "%"]];
    function readSummary(j, m) {
        var out = { events: [], stats: [], lineups: [], table: null, scorers: { h: [], a: [] } }, hid = String(m.home.id), aid = String(m.away.id);
        // the match's photo, in ESPN's report (after the match): behind its page, Apple TV style
        var im0 = j.article && j.article.images && j.article.images[0];
        out.photo = im0 && im0.url && (im0.width || 1200) >= 800 ? im0.url : "";
        (j.keyEvents || []).forEach(function (e) {
            var ty = (e.type && e.type.text) || "", tid = e.team ? String(e.team.id) : "", k = "";
            var who = (e.participants || []).map(function (p) { return p.athlete ? p.athlete.displayName : ""; }).filter(Boolean), min = (e.clock && e.clock.displayValue) || "";
            if (/own goal/i.test(ty)) k = "og";
            else if (e.scoringPlay || /^goal|penalty - scored|^try|conversion|drop goal|penalty goal/i.test(ty)) k = /penalty/i.test(ty) && !/try/i.test(ty) ? "pen" : "goal";
            else if (/red card/i.test(ty)) k = "red";
            else if (/yellow card/i.test(ty)) k = "yellow";
            else if (/substitution/i.test(ty)) k = "sub";
            else if (/halftime/i.test(ty)) k = "ht";
            if (!k) return;
            var ev = { k: k, min: min, side: tid === hid ? "h" : tid === aid ? "a" : "", who: who, what: ty };
            out.events.push(ev);
            if ((k === "goal" || k === "pen" || k === "og") && ev.side) out.scorers[ev.side].push(lastName(who[0]) + " " + min + (k === "pen" ? " " + T("(pen.)") : k === "og" ? " " + T("(o.g.)") : ""));
        });
        var bt = (j.boxscore && j.boxscore.teams) || [];
        if (bt.length === 2) {
            var by = {};
            bt.forEach(function (t) { by[String(t.team && t.team.id)] = t.statistics || []; });
            var H = by[hid] || bt[0].statistics || [], A = by[aid] || bt[1].statistics || [];
            var val = function (list, name) { for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i]; return null; };
            var rows = m.sport === "soccer" ? STAT_ROWS : H.slice(0, 10).map(function (s) { return [s.name, s.label || s.displayName || s.name, "", true]; });
            rows.forEach(function (r) {
                var a = val(H, r[0]), b = val(A, r[0]);
                if (!a || !b || a.displayValue === undefined) return;
                out.stats.push({ label: r[3] ? r[1] : T(r[1]), h: String(a.displayValue), a: String(b.displayValue), unit: r[2] || "", hv: parseFloat(a.displayValue) || 0, av: parseFloat(b.displayValue) || 0 });
            });
        }
        (j.rosters || []).forEach(function (r) {
            var tid = String(r.team && r.team.id), list = r.roster || [];
            var p = function (x) { return { n: x.jersey || "", name: (x.athlete && (x.athlete.shortName || x.athlete.displayName)) || "", inn: !!x.subbedIn, out: !!x.subbedOut }; };
            if (list.length) out.lineups.push({ side: tid === hid ? "h" : "a", formation: r.formation || "", xi: list.filter(function (x) { return x.starter; }).map(p),
                                                bench: list.filter(function (x) { return !x.starter; }).map(p) });
        });
        var g = j.standings && j.standings.groups && j.standings.groups[0], en = g && g.standings && g.standings.entries;
        if (en && en.length) out.table = { title: g.header || "", rows: en.map(function (e, i) {
            var s = function (n) { var v = (e.stats || []).filter(function (x) { return x.name === n; })[0]; return v ? String(v.displayValue) : ""; };
            return { rank: s("rank") || String(i + 1), id: String(e.id || ""), team: e.team || "", gp: s("gamesPlayed"), w: s("wins"), d: s("ties"), l: s("losses"),
                     gd: s("pointDifferential"), pts: s("points") };
        }) };
        // each team's last five matches (the Form tab)
        out.form = (j.lastFiveGames || []).map(function (x) {
            var tid = String(x.team && x.team.id);
            return { side: tid === hid ? "h" : tid === aid ? "a" : "", games: (x.events || []).map(function (e) {
                var o = e.opponent || {};
                return { res: e.gameResult || "", opp: o.displayName || "", logo: o.logo || "", score: e.score || "", home: e.atVs === "vs", t: Date.parse(e.gameDate) || 0, comp: e.competitionName || "" };
            }) };
        }).filter(function (f) { return f.side && f.games.length; });
        return out;
    }

    /* ---------- the video summary: the official one, opened in TizenTube (Samsung), YouTube or SmartTube (Android), YouTube (LG) ----------
       YouTube's own search (no key), asked by the screen itself with its country: YouTube leaves out what can't be
       watched there (DAZN España's summaries in France, Sky's highlights outside the UK). Only verified channels of
       the official broadcasters and of the competitions are kept, never re-uploads: first the one that has the
       competition where you live (in France CANAL+ for the Champions League, DAZN for LaLiga and Serie A, Ligue 1's
       own channel, Téléfoot for Les Bleus), then the other broadcasters of your country, then the competition's own. */
    var VIDEO_WORD = { fr: "résumé", en: "highlights", es: "resumen", it: "highlights", de: "highlights", pt: "resumo", nl: "samenvatting", tr: "özet", sq: "highlights", pl: "skrót" };
    var UCL = "uefa.champions uefa.europa uefa.europa.conf uefa.super_cup", NATIONAL = "uefa.nations fifa.worldq.uefa uefa.euroq fifa.friendly fifa.world uefa.euro";
    /* [channels | separated, the competitions they show (football unless "sport/")]; checked on YouTube in France
       in November 2026, the other countries from their 2026-27 rights */
    var YT_RIGHTS = {
        FR: [["CANAL+ Sport|CANAL+ Foot", UCL + " eng.1 eng.league_cup"], ["DAZN France", "esp.1 ita.1"], ["beIN SPORTS France", "ger.1 ger.dfb_pokal eng.fa fra.2 basketball/nba"],
             ["Ligue 1 McDonald's|Ligue 1+", "fra.1"], ["Ligue 2 BKT", "fra.2"], ["France tv sport", "fra.coupe_de_france rugby/180659 rugby/271937 rugby/17567 rugby/289234"],
             ["Téléfoot|TF1|M6|L'ÉQUIPE", NATIONAL], ["TOP 14 - Officiel|CANAL+ Rugby", "rugby/270559"], ["NBA Extra - beIN SPORTS France", "basketball/nba"],
             ["RMC Sport|Eurosport France|Prime Video Sport France|CANAL+ Sport Afrique", ""]],
        BE: [["RTBF Sport|Sporza|VTM GO|RTL Sport|DAZN Belgique|DAZN Belgium|Pro League", UCL + " bel.1 " + NATIONAL], ["CANAL+ Sport|beIN SPORTS France|DAZN France|L'ÉQUIPE", ""]],
        CH: [["blue Sport|RTS Sport|SRF Sport|RSI Sport", UCL + " sui.1 " + NATIONAL], ["CANAL+ Sport|DAZN Deutschland|Sky Sport", ""]],
        ES: [["Movistar Plus+|Movistar Liga de Campeones|El Día Después por Movistar Plus", UCL + " ger.1 fra.1 esp.copa_del_rey"], ["LALIGA EA SPORTS|DAZN España", "esp.1 esp.2"],
             ["DAZN España", "eng.1 ita.1"], ["RTVE Deportes|Teledeporte|RTVE", NATIONAL + " esp.copa_del_rey"]],
        IT: [["Sky Sport|Prime Video Sport Italia|Sport Mediaset", UCL + " eng.1 ger.1"], ["DAZN Italia|Lega Serie A", "ita.1 ita.2 esp.1"], ["Rai Sport", NATIONAL + " ita.coppa_italia"]],
        // Germany: as the German results show them (November 2026): DAZN and Amazon the Champions League, Sky the Bundesliga's Friday and
        // Saturday, DAZN its Sunday, RTL the Europa and Conference League, ARD and ZDF the highlights and the national team
        DE: [["DAZN Deutschland|Prime Video Sport Deutschland", "uefa.champions uefa.super_cup esp.1 ita.1 fra.1 ger.1"],
             ["Sky Sport|Sky Sport Bundesliga", "ger.1 ger.2 ger.dfb_pokal eng.1"], ["RTL|RTL Sport|NITRO", "uefa.europa uefa.europa.conf ger.dfb_pokal ger.1 " + NATIONAL],
             ["Sportschau|sportstudio|ZDFsport|ARD|ZDF", "ger.1 ger.2 ger.dfb_pokal " + NATIONAL], ["Sat.1", "ger.super_cup"]],
        GB: [["Sky Sports Premier League|Sky Sports Football|Sky Sports", "eng.1 eng.2 eng.3 eng.league_cup sco.1 ger.1"], ["TNT Sports", UCL + " ita.1 rugby/267979"],
             ["BBC Sport|ITV Sport|Channel 4 Sport", "eng.fa " + NATIONAL + " rugby/180659"], ["Premier Sports", "esp.1"], ["EFL", "eng.2 eng.3"]],
        US: [["NBC Sports", "eng.1"], ["CBS Sports Golazo", UCL + " ita.1"], ["ESPN FC|ESPN", "esp.1 ger.1 eng.fa"], ["beIN SPORTS USA", "fra.1"], ["FOX Soccer|FOX Sports", NATIONAL],
             ["NBA on NBC|NBA on Prime|ESPN|NBC Sports", "basketball/nba"]],
        CA: [["TSN|Sportsnet", "basketball/nba hockey/nhl"]],
        PT: [["SPORT TV", UCL + " por.1 eng.1"], ["DAZN Portugal", "esp.1 ita.1 ger.1"], ["RTP Desporto", NATIONAL]],
        NL: [["Ziggo Sport", UCL + " esp.1"], ["ESPN NL|Eredivisie", "ned.1 ned.cup"], ["Viaplay Sport NL", "eng.1 ger.1"], ["NOS Sport", NATIONAL]],
        TR: [["beIN SPORTS Türkiye|beIN SPORTS Haber", "tur.1"], ["TRT Spor|tv8", UCL + " " + NATIONAL]],
        // Poland: the channels as YouTube's Polish results show them (November 2026)
        PL: [["CANAL+ SPORT", "uefa.champions eng.1 esp.1 s365:153"], ["ELEVEN SPORTS PL", "ger.1 ger.2 ita.1 fra.1"],
             ["Polsat Sport", "uefa.europa uefa.europa.conf ita.1 ned.1 sco.1 ita.coppa_italia volleyball/s365:5772"],
             ["TVP Sport", "uefa.champions s365:153 s365:157 eng.fa eng.league_cup eng.2 eng.3 por.taca.portugal ger.dfb_pokal " + NATIONAL]]
    };
    YT_RIGHTS.IE = YT_RIGHTS.GB; YT_RIGHTS.AT = YT_RIGHTS.DE; YT_RIGHTS.LU = YT_RIGHTS.BE; YT_RIGHTS.MC = YT_RIGHTS.FR;
    // The competitions' own channels (their summaries go where no broadcaster has them)
    var YT_OWN = ["UEFA", "FIFA", "LALIGA EA SPORTS", "Serie A", "Bundesliga", "Premier League", "Ligue 1 McDonald's", "Liga Portugal Betclic", "Eredivisie", "Major League Soccer",
                  "Saudi Pro League", "CONMEBOL Libertadores", "ESPN College Football", "Scottish Professional Football League", "Pro League", "Ekstraklasa TV", "NBA", "WNBA", "NFL", "NHL", "World Rugby", "Six Nations Rugby",
                  "TOP 14 - Officiel", "EPCR", "Gallagher Prem Rugby", "United Rugby Championship", "Super Rugby Pacific", "The FA", "EuroLeague", "EuroLeague Basketball",
                  "LNB", "Betclic ELITE", "EHF Champions League", "EHF", "Liqui Moly Starligue", "LNH", "CEV", "Champions Hockey League", "KHL", "IIHF"];
    /* Never a talk show (reactions, a debrief, the players' marks) nor the match live or in full; a word that says
       "summary" helps a little, YouTube's own order decides */
    var SUMMARY = / (resume|resumen|resumo|highlights?|sintesi|melhores momentos|samenvatting|ozet|zusammenfassung|alle tore|spielbericht|extended|temps forts|moments forts|skroty?) /;
    var NOT_SUMMARY = / (live|en direct|direct|en vivo|ao vivo|predictions?|pronostics?|previews?|avant match|conferences?|interviews?|reactions?|reagit|reagissent|watchalong|debats?|debrief|debriefe|analyses?|analysis|replay|integrale|full match|match complet|notes|podcast|compo|composition|shorts|na zywo|kulisy|od kuchni|studio|konferencja|wywiady?|reakcje|zapowiedz|livestream|pressekonferenz|stimmen|vorschau|ganzes spiel|vollstandiges spiel|konferenz|talk|reaktion|reaktionen|aufstellung|spielanalyse|doppelpass|canli|basin toplantisi|mac onu) /;
    // The names you would type ("Inter Côme", not "Internazionale Côme")
    var QUERY_NAME = { "internazionale": "Inter", "paris saint germain": "PSG", "borussia monchengladbach": "Gladbach", "wolverhampton wanderers": "Wolves" };
    function minutes(len) { var p = String(len || "").split(":").map(Number); return p.length === 3 ? p[0] * 60 + p[1] : p.length === 2 ? p[0] + p[1] / 60 : 0; }
    var DESK_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
    // Your country: the region of the screen's language ("fr-BE" -> BE), else your language's main country
    var SCREEN_CC = { sv: "SE", da: "DK", nb: "NO", nn: "NO", no: "NO", fi: "FI", is: "IS", nl: "NL", de: "DE", fr: "FR", es: "ES", it: "IT", pt: "PT", pl: "PL",
                      tr: "TR", el: "GR", ro: "RO", hu: "HU", cs: "CZ", sk: "SK", bg: "BG", hr: "HR", sr: "RS", sl: "SI", sq: "AL", et: "EE", lv: "LV", lt: "LT",
                      uk: "UA", ru: "RU", he: "IL", ja: "JP", ko: "KR" };
    function viewerCountry() {
        if (testCC) return testCC;
        var p = TV.pref("ageRegion");
        if (p && p !== "auto") return p;
        var nl = String(global.navigator && (global.navigator.language || global.navigator.userLanguage) || ""), m = nl.match(/[-_]([A-Za-z]{2})$/);
        /* (2.1, #92) the screen's region even when the interface speaks another language ("sv-SE" -> SE: APL TV has no
           Swedish, so its interface is English there, and the country was the UK); an English screen's region only with
           an English interface (a French interface on an "en-US" TV stays France) */
        var nlang = nl.slice(0, 2).toLowerCase();
        if (m && (nlang === TV.lang || nlang !== "en")) return m[1].toUpperCase();
        // a screen that gives its language without a region ("sv"): that language's country, before the interface's
        if (!m && nlang !== "en" && nlang !== TV.lang && SCREEN_CC[nlang]) return SCREEN_CC[nlang];
        return { fr: "FR", de: "DE", es: "ES", it: "IT", nl: "NL", pt: "PT", tr: "TR", en: "GB", sq: "AL", pl: "PL" }[TV.lang] || "US";
    }
    var rightsMemo = null;
    function rights() {
        var cc = viewerCountry(), byKey = {}, local = [], every = [];
        if (rightsMemo && rightsMemo.cc === cc) return rightsMemo;            // a new region in Settings: read again
        function add(list, x) { if (list.indexOf(x) < 0) list.push(x); }
        Object.keys(YT_RIGHTS).forEach(function (c) {
            YT_RIGHTS[c].forEach(function (r) {
                var chs = r[0].split("|").map(S.fold);
                chs.forEach(function (x) { add(every, x); if (c === cc) add(local, x); });
                if (c !== cc) return;
                r[1].split(" ").filter(Boolean).forEach(function (k) { var key = k.indexOf("/") > 0 ? k : "soccer/" + k; byKey[key] = (byKey[key] || []).concat(chs); });
            });
        });
        return (rightsMemo = { cc: cc, byKey: byKey, local: local, every: every, own: YT_OWN.map(S.fold) });
    }
    function runs(x) { return x && x.runs ? x.runs.map(function (r) { return r.text; }).join("") : (x && x.simpleText) || ""; }
    function readVideos(html) {
        var i = html.indexOf("var ytInitialData = "), j = html.indexOf(";</script>", i), data = null, out = [];
        if (i < 0 || j < 0) return out;
        try { data = JSON.parse(html.slice(i + 20, j)); } catch (e) { return out; }
        (function walk(o, depth) {
            if (!o || depth > 40 || out.length > 30 || typeof o !== "object") return;
            if (Array.isArray(o)) { for (var k = 0; k < o.length; k++) walk(o[k], depth + 1); return; }
            if (o.videoRenderer) {
                var v = o.videoRenderer, badges = JSON.stringify(v.ownerBadges || []);
                if (v.videoId) out.push({ id: v.videoId, title: runs(v.title), channel: runs(v.ownerText), verified: /VERIFIED/.test(badges), length: (v.lengthText && v.lengthText.simpleText) || "" });
                return;
            }
            for (var key in o) if (Object.prototype.hasOwnProperty.call(o, key)) walk(o[key], depth + 1);
        })(data, 0);
        return out;
    }
    /* The video you would pick yourself: YouTube's order, kept to the official channels, the one that has the
       competition where you live first (tier 3), the other broadcasters of your country (2), the competition's own or
       one of the two clubs' own, its title saying "highlights" (1), a broadcaster elsewhere (0). Both teams named,
       1:45 to 22 minutes (not a goal alone, not a talk show nor the match). */
    var LONG_DASH = new RegExp("[\u2013" + String.fromCharCode(8212) + "]", "g");      // "2 – 0" in a title is a score too
    function pickVideo(list, m) {
        var aH = aliases(m.home, m.sport), aA = aliases(m.away, m.sport), R = rights(), mine = R.byKey[m.lkey] || [], best = null, both = aH.concat(aA), good = [];
        // "Leeds United Official", "Chelsea Football Club", "Philadelphia 76ers": one of the two clubs' own channel ("h", "a")
        var club = function (ch) {
            for (var i = 0; i < both.length; i++) if (ch === both[i] || (both[i].length >= 4 && (" " + ch + " ").indexOf(" " + both[i] + " ") >= 0)) return i < aH.length ? "h" : "a";
            return "";
        };
        // a broadcaster's channel for one country: "Sky Sport DE" is Sky Sport
        var known = function (list, ch) { return list.indexOf(ch) >= 0 || (/ [a-z]{2}$/.test(ch) && list.indexOf(ch.slice(0, -3)) >= 0); };
        // where each name of a team is in the title: [start, end] of every one found
        var spans = function (f, al) { var out = []; for (var i = 0; i < al.length; i++) { var at = f.indexOf(" " + al[i] + " "); if (at >= 0) out.push([at, at + al[i].length + 2]); } return out; };
        /* (2.1.3) both teams named by two different words of the title: "Paris" alone named Paris Saint-Germain AND Paris FC,
           and "PSG 2-0 Lens" was taken for PSG - Paris FC (12/12: the video opened was another match) */
        var apart = function (sh, sa) { for (var i = 0; i < sh.length; i++) for (var j = 0; j < sa.length; j++) if (sh[i][1] <= sa[j][0] + 1 || sa[j][1] <= sh[i][0] + 1) return true; return false; };
        // the final score in the title ("2-0", "2 - 0", "(2-0)"): the right match, not the one before between the same clubs
        var sc = sides(m), sH = sc[0] && sc[0].score, sA = sc[1] && sc[1].score, done = m.state === "post" && sH !== undefined && sH !== "" && sA !== undefined && sA !== "";
        var scoreRe = done ? new RegExp("(^|[^0-9])(" + sH + "\\s*[-:]\\s*" + sA + "|" + sA + "\\s*[-:]\\s*" + sH + ")([^0-9]|$)") : null;
        list.forEach(function (v, i) {
            if (!v.verified) return;                                         // never a re-upload
            var f = " " + S.fold(v.title) + " ", ch = S.fold(v.channel), mins = minutes(v.length), side = club(ch);
            // both teams named; on a club's own channel the other one is enough ("Sixers Get Back in the Win Column vs. Raptors")
            var sh = spans(f, aH), sa = spans(f, aA);
            if (!(side === "h" || sh.length) || !(side === "a" || sa.length) || NOT_SUMMARY.test(f) || mins < 1.75 || mins > 22) return;
            if (!side && !apart(sh, sa)) return;
            // a finished match whose score the title gives otherwise: another match
            var tsc = /(^|[^0-9])(\d{1,2})\s*[-:]\s*(\d{1,2})([^0-9]|$)/.exec(v.title.replace(LONG_DASH, "-"));
            if (done && tsc && !scoreRe.test(v.title.replace(LONG_DASH, "-"))) return;
            /* (2.1.4) a club's own channel last: an official broadcaster elsewhere (0.6) before it (0.3). Before, a club's
               "highlights" counted as the competition's own and came before the broadcasters ("not the real official
               summary", 13/12) */
            var tier = known(mine, ch) ? 3 : known(R.local, ch) ? 2 : R.own.indexOf(ch) >= 0 ? 1 :
                       known(R.every, ch) ? 0.6 : side && SUMMARY.test(f) ? 0.3 : -1;
            if (tier < 0) return;
            // within a tier YouTube's order; "résumé" in the title gains three places, a question or a quote loses some
            var score = tier * 100 - i + (SUMMARY.test(f) ? 3 : 0) - (/\?/.test(v.title) ? 2 : 0) - (/["«»“”]/.test(v.title) ? 5 : 0) + (done && tsc ? 8 : 0);
            good.push({ v: v, tier: tier, score: score });
            if (!best || score > best.score) best = { v: v, tier: tier, score: score };
        });
        /* (2.1.3) the other good ones, best first: a video its channel keeps off other apps (YouTube's error 150, as
           the leagues' own) is followed by the next one in the app, before YouTube's app (12/12: Safari on an iPhone) */
        good.forEach(function (x) { x.v.tier = x.tier; });
        if (best) best.alts = good.filter(function (x) { return x.v !== best.v; }).sort(function (a, b) { return b.score - a.score; }).map(function (x) { return x.v; }).slice(0, 4);
        return best;
    }
    // One search: this week's videos, this month's for an older match, any date past a month
    function ytSearch(q, m) {
        var age = Date.now() - m.start, sp = age < 6 * 86400000 ? "EgQIAxAB" : age < 27 * 86400000 ? "EgQIBBAB" : "EgIQAQ%3D%3D", cc = rights().cc;
        var url = "https://www.youtube.com/results?search_query=" + encodeURIComponent(q) + "&sp=" + sp + "&hl=" + encodeURIComponent(TV.lang) + "&gl=" + encodeURIComponent(cc);
        /* Asked as a computer's browser: to a phone's or a TV's browser (Android's WebView…) YouTube sends its
           mobile page, whose results are not in the page */
        var p = TV.helper && TV.helper.sget ? TV.helper.sget(url, { "User-Agent": DESK_UA, "Accept-Language": TV.lang }, 15000).catch(function (e) {
                    TV.log("sports: video search through the helper: " + e.message + "; direct");
                    return TV.fetchText(url, { timeout: 15000 });
                }) : TV.fetchText(url, { timeout: 15000 });
        return p.then(function (html) { return readVideos(String(html || "")); });
    }
    function queryName(t) { return QUERY_NAME[S.fold(t.name)] || shown(t, true); }
    function findVideo(m) {
        if (videos[m.id]) return videos[m.id];
        // asked like you would ask YouTube yourself: the two teams, nothing else ("Italie France")
        var q = queryName(m.home) + " " + queryName(m.away), mine = rights().byKey[m.lkey] || [], n = 0, tq = Date.now();
        videos[m.id] = ytSearch(q, m).then(function (list) {
            n = list.length;
            var p = pickVideo(list, m);
            if (p && (p.tier === 3 || (!mine.length && p.tier >= 2))) return p;
            /* (2.3.4) a broadcaster of another country first (APL TV Web asks YouTube through its relay, whose results
               are another country's: beIN SPORTS USA for a French viewer): asked again in your language too */
            /* not the broadcaster of the competition among the first results: asked again with its name
               ("DAZN France Inter Côme"), else with the word "résumé"; the better of the two */
            var who = (YT_RIGHTS[rights().cc] || []).map(function (r) { return r[0].split("|")[0]; }).filter(function (x) { return mine.indexOf(S.fold(x)) >= 0; })[0];
            return ytSearch((who || VIDEO_WORD[TV.lang] || "highlights") + " " + q, m).then(function (l2) {
                n += l2.length;
                var p2 = pickVideo(l2, m);
                return p2 && (!p || p2.tier > p.tier) ? p2 : p;
            }, function () { return p; });
        }).then(function (p) {
            var v = p ? p.v : null;
            if (v && p.alts && p.alts.length) v.alts = p.alts;
            videoFound[m.id] = v;
            TV.log("sports: video summary " + (v ? v.id + " (" + v.channel + ")" + (v.alts ? ", " + v.alts.length + " more" : "") : "not found among " + n + " videos") + " [" + rights().cc + ", " + (Date.now() - tq) + " ms]");
            if (!v) delete videos[m.id];          // asked again next time (the video often comes an hour after the match)
            return v;
        }, function (e) { TV.log("sports: video search: " + e.message); delete videos[m.id]; return null; });
        return videos[m.id];
    }
    /* ---------- the video summary inside APL TV: YouTube's own player, on the helper's page ----------
       Starts in under a second, no other app, on Samsung, LG and Android alike. OK plays or pauses (gives the sound
       back when the screen started it muted), ◀ ▶ 10 s, Back closes. A video its channel keeps for YouTube, or a
       helper too old to have the page: TizenTube or the TV's YouTube app, as before. */
    var yt = { open: false, el: null, v: null, st: -1, t: 0, d: 0, muted: false, ok: false, timer: null, barTimer: null, pre: null }, ytFailed = {};
    /* (2.1.4) the channels that keep their videos off other apps (YouTube's error 101 or 150: Ligue 1's, LaLiga's,
       CANAL+'s, beIN's, seen 13/12), for 30 days: their summary opens in YouTube's app straight away, the official one */
    var noEmbed = TV.load("sportsNoEmbed", {}) || {};
    // v.noRefuse: a title's trailer (js/detail.js), not a broadcast channel - "channel" there is only the player's
    // subtitle ("Trailer", the same text for every title), never a real source whose embedding refusal says
    // anything about the next trailer. Remembering it as one would silently send every later trailer straight to
    // the other app, for 30 days, the first time any one trailer happened to have embedding disabled.
    function embedRefused(v) { var t = v && !v.noRefuse && v.channel && noEmbed[S.fold(v.channel)]; return !!t && Date.now() - t < 30 * 86400000; }
    function refusedBy(v) { if (!v || v.noRefuse || !v.channel) return; noEmbed[S.fold(v.channel)] = Date.now(); TV.save("sportsNoEmbed", noEmbed); }
    function mmss(s) { s = Math.max(0, Math.floor(s || 0)); var m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" : "") + r; }
    /* The player inside the app comes with APL TV 1.1's own install (Samsung: config.xml lets the frame in and the
       service has the page; LG: the service; Android: the page in the .apk). A screen still on an older install, with
       1.1 from the automatic updates: the YouTube app straight away, not 9 s of waiting first */
    /* (2.2.1) an Android box of 2.5 GB or less (or in Light Mode): YouTube's own app, not its player in a frame here (it
       closed APL TV on a box of 2 GB, crash report #176, twice), unless you ask for it (3.2, js/core.js TV.ytRoom) */
    function ytHere() { var U = global.TV_UPDATE; return TV.ytRoom() && (!U || !U.installed || U.cmp(U.installed, "1.1.0") >= 0); }
    function openVideo(v) {
        if (TV.osd && TV.osd.pip.on()) TV.osd.pip.end();  // the corner player's box would otherwise stay over this video
        if (!(TV.ytPage() && ytHere() && !ytFailed[v.id] && !embedRefused(v))) { openVideoApp(v); return; }
        if (!v.noRefuse && TV.lastSeen) TV.lastSeen({ kind: "video", v: { id: v.id, title: v.title || "", channel: v.channel || "", hint: v.hint || "" } });          // (3.8.1; not a trailer)
        if ((yt.pre && yt.pre.id === v.id) || !TV.helper.ready) { ytPlay(v); return; }
        /* The helper's page must answer first (#64: a TV where the helper never starts showed the browser's
           "connection refused" page in the frame until the 9 s timer gave up): the YouTube app straight away otherwise */
        TV.helper.ready().then(function () { ytPlay(v); }, function (e) {
            TV.log("sports: the helper does not answer (" + e.message + "), the video in the YouTube app");
            openVideoApp(v);
        });
    }
    function ytShell(v, cue) {
        if (!yt.el) {
            yt.el = el("section", "ytp");
            document.body.appendChild(yt.el);
            global.addEventListener("message", ytMessage);
        }
        TV.blackbox.yt(true);
        yt.el.innerHTML = "<iframe class='ytp__f' tabindex='-1' allow='autoplay; encrypted-media' src='" + esc(TV.ytPage() + "?v=" + encodeURIComponent(v.id) + (cue ? "&cue=1" : "")) + "'></iframe>" +
            "<div class='ytp__load'>" + TV.spinner(72) + "</div><div class='ytp__bar'><div class='ytp__title'>" + esc(v.title || "") + "</div><div class='ytp__sub'>" + esc(v.channel || "") + "</div>" +
            "<div class='ytp__line'><span class='ytp__now'>0:00</span><div class='ytp__track'><i></i></div><span class='ytp__len'></span></div><div class='ytp__hint'></div></div>";
    }
    /* Made ready ahead: on the summary's button for a moment, the player loads hidden (YouTube's player takes 3 s
       of the TV's time to start; while it did, the video stuttered). OK then only says "play". */
    var prepTimerYt = null;
    function ytPrepareSoon(v) {
        clearTimeout(prepTimerYt);
        prepTimerYt = setTimeout(function () {
            if (!v || yt.open || ytFailed[v.id] || embedRefused(v) || !TV.ytPage() || !ytHere() || (TV.helper.down && TV.helper.down()) || (yt.pre && yt.pre.id === v.id)) return;
            if (!sheet.open || sheet.zone !== "btns" || sheet.nav.index !== sheet.videoAt) return;
            ytShell(v, true);
            yt.el.className = "ytp is-pre";
            yt.pre = { id: v.id, ready: false, v: v };
            TV.log("sports: summary player made ready ahead: " + v.id);
        }, 700);
    }
    function ytDrop() {
        clearTimeout(prepTimerYt);
        if (!yt.pre || yt.open) return;
        var f = yt.el.querySelector(".ytp__f");
        if (f) f.src = "about:blank";
        yt.el.innerHTML = ""; yt.el.className = "ytp"; yt.pre = null;
        TV.blackbox.yt(false);
    }
    function ytPlay(v) {
        var ready = yt.pre && yt.pre.id === v.id;
        clearTimeout(prepTimerYt);
        if (!ready) { yt.pre = null; ytShell(v, false); }
        yt.v = v; yt.st = -1; yt.t = 0; yt.d = 0; yt.muted = false; yt.ok = !!(ready && yt.pre.ready); yt.open = true;
        yt.el.className = "ytp is-open is-bar";
        ytTurn(true);
        if (ready) { yt.pre = null; ytCmd("play"); }
        var fr = yt.el.querySelector(".ytp__f");
        if (fr) fr.onload = function () { TV.log("sports: summary page loaded in its frame"); };
        TV.pushNav(ytScreen);
        TV.ytPlaying = true;
        ytDraw(); ytBar();
        clearTimeout(yt.timer);
        // no answer from the page (a helper without it, no network): the TV's YouTube app instead
        yt.timer = setTimeout(function () { if (yt.open && !yt.ok) ytGiveUp("no answer"); }, 9000);
        TV.log("sports: video summary in the app: " + v.id + (ready ? " (ready ahead)" : ""));
    }
    function ytCmd(c, by) {
        var f = yt.el && yt.el.querySelector(".ytp__f");
        try { if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ apltvCmd: c, by: by || 0 }), "*"); } catch (e) {}
    }
    function ytMessage(ev) {
        var m;
        try { m = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
        if (!m || !m.apltvYt) return;
        // (08/12) only its own frame's (Home's trailer speaks the same way: js/home.js)
        var own = yt.el && yt.el.querySelector(".ytp__f");
        if (own && ev.source && ev.source !== own.contentWindow) return;
        if (!yt.open) {                                                     // made ready ahead: only its readiness
            if (yt.pre && m.ready) { yt.pre.ready = true; yt.d = m.d || 0; }
            if (yt.pre && m.error !== undefined) { ytFailed[yt.pre.id] = 1; if (m.error === 101 || m.error === 150) refusedBy(yt.pre.v); ytDrop(); }
            return;
        }
        if (m.note) { TV.log("sports: summary player: " + m.note); return; }
        if (m.error !== undefined) { ytGiveUp("error " + m.error); return; }
        if (m.ready) { yt.ok = true; clearTimeout(yt.timer); }
        if (m.muted !== undefined) { yt.muted = !!m.muted; ytBar(); }
        if (m.d) yt.d = m.d;
        if (m.t !== undefined) yt.t = m.t;
        if (m.state !== undefined) {
            if (m.state === 0 && yt.st === 1) { closeYt(); return; }            // the end: back to the match
            if (m.state === 1 && yt.st !== 1) { yt.el.classList.add("is-playing"); ytBar(); }   // the bar goes a few seconds after the start
            if (m.state === 2 && yt.st !== 2) ytBar();
            yt.st = m.state;
        }
        ytDraw();
    }
    function ytDraw() {
        if (!yt.el) return;
        var q = function (s) { return yt.el.querySelector(s); }, now = q(".ytp__now"), len = q(".ytp__len"), bar = q(".ytp__track i"), hint = q(".ytp__hint");
        // (2.4.3, #128) a live broadcast: YouTube counts from its first day (2,985 hours for a news channel)
        var live = !!(yt.v && yt.v.live);
        if (now) now.textContent = live ? T("LIVE") : mmss(yt.t);
        if (len) len.textContent = !live && yt.d ? mmss(yt.d) : "";
        if (bar) bar.style.width = live ? "100%" : yt.d ? Math.min(100, 100 * yt.t / yt.d).toFixed(2) + "%" : "0";
        if (hint) hint.textContent = yt.muted ? T("Press OK for the sound") : yt.st === 2 ? T("Paused · OK to play") : (yt.v && yt.v.hint) || T("OK pause · ◀ ▶ 10 s · Back to the match");
    }
    // the bar comes up with each press and goes after a few seconds, unless paused or muted
    function ytBar() {
        if (!yt.el) return;
        yt.el.classList.add("is-bar");
        clearTimeout(yt.barTimer);
        yt.barTimer = setTimeout(function () { if (yt.open && yt.st === 1 && !yt.muted) yt.el.classList.remove("is-bar"); }, 4000);
    }
    function ytGiveUp(why) {
        var v = yt.v;
        ytFailed[v.id] = 1;
        if (/error (101|150)/.test(why)) refusedBy(v);
        /* (2.1.3) kept off other apps by its channel (101, 150): the next good video of the same match, still in the app.
           (2.1.4) only one as official as it (the same tier: your country's broadcaster, the competition's own…); else
           this one in the YouTube app (TizenTube on Samsung). Before, Ligue 1's, LaLiga's, CANAL+'s or beIN's summary
           (all kept off other apps) gave way to a club's or another country's video ("other videos, not the official
           ones", 13/12) */
        var rest = /error (101|150)/.test(why) ? (v.alts || []).filter(function (x) { return !ytFailed[x.id] && (x.tier || 0) >= (v.tier || 0); }) : [];
        if (rest.length) {
            var next = rest[0];
            next.alts = rest.slice(1);
            TV.log("sports: video summary in the app: " + why + "; the next one: " + next.id + " (" + next.channel + ")");
            closeYt();
            setTimeout(function () { openVideo(next); }, 60);
            return;
        }
        TV.log("sports: video summary in the app: " + why + "; the YouTube app instead");
        closeYt();
        openVideoApp(v);
    }
    /* (2.0) a phone: the video sideways, as the movie player does (js/osd.js); held upright, the TV's 1920 frame ran
       off the 760 of the screen (a trailer on an iPhone, 08/12) */
    function ytTurn(on) { try { if (TV.PHONE && TV.videoTurn) TV.videoTurn(on); } catch (e) {} }
    function closeYt() {
        if (!yt.open) return;
        yt.open = false;
        ytTurn(false);
        TV.ytPlaying = false;
        TV.blackbox.yt(false);
        clearTimeout(yt.timer); clearTimeout(yt.barTimer);
        ytCmd("stop");
        var f = yt.el.querySelector(".ytp__f");
        if (f) f.src = "about:blank";
        yt.el.className = "ytp";
        setTimeout(function () { if (!yt.open) yt.el.innerHTML = ""; }, 300);
        TV.popNav(ytScreen);
    }
    var ytScreen = {
        key: function (code) {
            var K = TV.KEY;
            if (TV.isBack(code) || code === K.STOP) { TV.sound.tick(); closeYt(); return; }
            if (code === K.LEFT || code === K.RW) { ytCmd("seek", -10); yt.t = Math.max(0, yt.t - 10); ytDraw(); ytBar(); return; }
            if (code === K.RIGHT || code === K.FF) { ytCmd("seek", 10); yt.t = yt.d ? Math.min(yt.d, yt.t + 10) : yt.t + 10; ytDraw(); ytBar(); return; }
            if (code === K.PLAY) { ytCmd("play"); ytBar(); return; }
            if (code === K.PAUSE) { ytCmd("pause"); ytBar(); return; }
            if (code === K.PLAYPAUSE) { ytCmd("toggle"); ytBar(); return; }
            ytBar();
        },
        ok: function () { ytCmd("toggle"); ytBar(); },
        tiles: null
    };
    /* The same player for the rest of the app: a title's trailer (js/detail.js, #39). v: { id, title, channel, hint } */
    TV.video = { play: function (v) { openVideo(v); } };
    function openVideoApp(v) {
        var url = "https://www.youtube.com/watch?v=" + v.id, A = global.APLAndroid;
        if (TV.ANDROID) { if (!(A && A.openLink && A.openLink(url))) TV.toast(T("Install the new APL TV for Android to open videos.")); return; }
        if (TV.WEBOS && TV.luna) { TV.luna("luna://com.webos.applicationManager/launch", { id: "youtube.leanback.v4", params: { contentTarget: "https://www.youtube.com/tv?v=" + v.id } }, function () {}); return; }
        if (TV.TIZEN) { tizenVideo(v.id); return; }
        global.open(url, "_blank");
    }
    /* Samsung: TizenTube when it is installed (it opens YouTube's TV page with "v=…", without ads), else YouTube's app */
    function tizenVideo(id) {
        var Z = global.tizen;
        function launch(appId, payload, next) {
            try {
                Z.application.launchAppControl(new Z.ApplicationControl("http://tizen.org/appcontrol/operation/view", null, null, null, [new Z.ApplicationControlData("PAYLOAD", [payload])]), appId,
                    function () { TV.log("sports: video opened in " + appId); }, function (e) { TV.log("sports: " + appId + ": " + e.message); if (next) next(); else TV.toast(T("YouTube can't be opened on this screen.")); });
            } catch (e) { if (next) next(); else TV.toast(T("YouTube can't be opened on this screen.")); }
        }
        function youtube() { launch("111299001912", JSON.stringify({ values: "v=" + id })); }
        /* His TizenTube's service (always on) keeps the video for its page, which takes it at a cold start too (a first
           start doesn't hand its page the request); a TizenTube without it just doesn't answer */
        function handOver(done) {
            var x = new XMLHttpRequest(), fin = false, end = function () { if (!fin) { fin = true; done(); } };
            try { x.open("GET", "http://127.0.0.1:8100/apl-open?v=" + encodeURIComponent(id)); x.timeout = 1500; x.onload = end; x.onerror = end; x.ontimeout = end; x.send(); } catch (e) { end(); }
            setTimeout(end, 1800);
        }
        try {
            Z.application.getAppsInfo(function (apps) {
                var tt = apps.filter(function (a) { return /tizentube/i.test(a.id + " " + a.name); })[0];
                // "apl_v": his TizenTube opens it from inside (no account screen, its ad blocker ready); TizenTube's own "args" otherwise
                if (tt) handOver(function () { launch(tt.id, JSON.stringify({ args: "v=" + id, apl_v: id }), youtube); }); else youtube();
            }, youtube);
        } catch (e) { youtube(); }
    }

    function openMatch(m) {
        var r = TV.$("match");
        if (!r) return;
        ytDrop();
        if (behind.ch && behind.m && behind.m.id === m.id) behindTake(true);     // (2.3) its page: the match behind the banner with its sound
        sheet.m = m; sheet.lang = null; sheet.qf = ""; sheet.zone = "btns"; sheet.open = true; sheet.el = r; sheet.tab = ""; sheet.tabIndex = 0; sheet.t0 = Date.now(); sheet.told = {};
        r.innerHTML = "";
        r.classList.add("is-open");
        TV.pushNav(sheetScreen);
        sheet.draw(true);
        tick();
        // (2.1.3) Light Mode looks for the later matches' channels only when their page opens: at once, even mid-search
        if (!where[m.id] && (!finding || TV.SMALL) && m.state !== "post") findSoon(50);
        if (D.catalog()) aheadFor(m, D.catalog());       // (2.1, #92) a kickoff past the guide on the screen: the helper's copy
        summaryOf(m).then(function () { if (sheet.open && sheet.m === m) sheet.draw(); });
        if (m.state === "post" && !/CANCEL|POSTPONED/.test(m.status) && !noSummary(m)) setTimeout(function () {
            findVideo(m).then(function (v) { if (v && sheet.open && sheet.m === m) sheet.draw(); });
        }, 400);
    }
    function closeMatch() {
        if (!sheet.open) return;
        ytDrop();
        sheet.open = false;
        sheet.el.classList.remove("is-open");
        TV.popNav(sheetScreen);
        paint();
    }
    sheet.draw = function (first) {
        var tDraw = Date.now();
        sheet.drawOnce(first);
        if (TV.DEV) TV.log("sports: match page drawn in " + (Date.now() - tDraw) + " ms" + (first ? " (first)" : ""));
    };
    sheet.drawOnce = function (first) {
        var m = sheet.m, r = sheet.el, st = statusOf(m), two = sides(m), w = where[m.id], dc = details[m.id], d = dc && dc.d;
        var keepZone = sheet.zone, keepBtn = sheet.nav ? sheet.nav.index : 0, keepCh = sheet.strip ? sheet.strip.index : 0, keepLang = sheet.lang;
        // "" is a language too: Other, the channels with none (#53: Others chosen, English came back, as if nothing was)
        // (2.4.3, #155) every language's channels together at first, yours before; Versions shows one language only
        if (w && (sheet.lang === null || !langList(w, sheet.lang).length)) sheet.lang = w.order.length > 1 ? "*" : w.order.length ? w.order[0] : null;
        var list = langList(w, sheet.lang);
        // (2.5) more than six channels: a Quality button to keep the 4K ones, the 1080p ones, the HD ones; fewer: no filter at all
        sheet.qAll = list;
        if (list.length > 6 && sheet.qf) { var kept = list.filter(function (x) { return qBand(qTier(x.ch)) === sheet.qf; }); if (kept.length) list = kept; else sheet.qf = ""; }
        else if (list.length <= 6) sheet.qf = "";
        sheet.list = list;
        // (2.1.3) a phone: the page drawn again (a score, the summary found) stays where the finger left it
        var oldIn = TV.NATIVE && !first ? r.querySelector(".match__in") : null, keepTop = oldIn ? oldIn.scrollTop : 0;
        r.innerHTML = "";
        var bg = el("div", "match__bg");
        var cols = colours(two[0], two[1]);
        bg.style.background = "radial-gradient(70% 90% at 0% 30%, " + rgba(cols[0], 0.55) + " 0%, rgba(6,7,11,0) 70%), radial-gradient(70% 90% at 100% 30%, " +
            rgba(cols[1], 0.5) + " 0%, rgba(6,7,11,0) 70%), #06070b";
        // Apple TV's match page: a photo behind it (the match after it, else the stadium), darkened for the text
        var ph = photoNow(m);
        if (ph && !sheet.told[ph.u]) { sheet.told[ph.u] = 1; seen(ph.u, function (ms) { TV.log("sports: match photo shown " + (Date.now() - sheet.t0) + " ms after opening (" + ph.by + ")"); }); }
        if (ph) {
            bg.style.background = "#06070b";
            bg.innerHTML = "<i class='match__photo' style='background-image:" + esc(TV.cssUrl(ph.u)) + "'></i><i class='match__tint' style='background:radial-gradient(70% 90% at 0% 30%, " +
                rgba(cols[0], 0.42) + " 0%, rgba(6,7,11,0) 70%), radial-gradient(70% 90% at 100% 30%, " + rgba(cols[1], 0.38) + " 0%, rgba(6,7,11,0) 70%)'></i>";
        } else if (ph === undefined) photoOf(m).then(function (p) { if (p && sheet.open && sheet.m === m) sheet.draw(); });
        r.appendChild(bg);
        /* (2.1.3) a phone: the whole page scrolls under the finger, the board and its buttons with it (12/12: a tab's
           text scrolled alone, the board faded for good and its one-line copy stayed stuck at the top after going back up) */
        var inn = el("div", "match__in" + (TV.NATIVE ? " nat-y" : ""));
        r.appendChild(inn);
        inn.appendChild(el("div", "match__kicker", leagueLogo(m, 64) + "<span>" + esc([T(m.league[1]), m.note].filter(Boolean).join(" · ")) + "</span>"));
        var score = m.state !== "pre" && !/CANCEL|POSTPONED/.test(m.status);
        var board = el("div", "match__board");
        function side(t, k) {
            var goals = d ? d.scorers[t === m.home ? "h" : "a"] : [];
            return "<div class='match__side" + (score ? result(t, m, st) : "") + "'><i class='match__logo' style='background-image:" +
                esc(crestBg(crest(t, m.sport), 240)) + "'></i><div class='match__team'>" + esc(shown(t, true)) + "</div>" +
                (goals.length ? "<div class='match__goals'>" + goals.slice(0, 5).map(esc).join("<br>") + (goals.length > 5 ? "<br>+" + (goals.length - 5) : "") + "</div>" : "") + "</div>";
        }
        var day = dayStart(0), when = m.start >= day + 86400000 && m.start < day + 2 * 86400000 ? T("Tomorrow") : m.start >= day - 86400000 && m.start < day ? T("Yesterday") : m.start >= day && m.start < day + 86400000 ? T("Today") : longDay(m.start);
        board.innerHTML = evBig(m) ? "<div class='match__side match__side--ev'><i class='match__logo' style='background-image:" + esc(crestBg(logos[m.lkey] || "", 240)) + "'></i><div class='match__team'>" +
                esc(m.ev.name) + "</div><div class='match__evsub'>" + esc(evTitle(m)) + "</div></div><div class='match__mid'>" + (m.state === "pre" ? "<div class='match__time'>" + esc(TV.hhmm(m.start)) + "</div>" : "") +
                "<div class='match__st" + (st.live ? " is-live" : "") + "'>" + esc(st.live || st.done || m.state !== "pre" ? st.text : when) + "</div></div>"
            : side(two[0]) +
            "<div class='match__mid'>" + (score ? "<div class='match__score" + scoreCls(two) + "'>" + esc(two[0].score || "0") + "<span>–</span>" + esc(two[1].score || "0") + "</div>"
                                                : "<div class='match__time'>" + esc(TV.hhmm(m.start)) + "</div>") +
            "<div class='match__st" + (st.live ? " is-live" : "") + "'>" + esc(st.live || st.done ? st.text : when) + "</div></div>" + side(two[1]);
        inn.appendChild(board);
        // the same in one line, for reading a tab on the whole screen
        if (evBig(m)) r.appendChild(el("div", "match__mini", "<i style='background-image:" + esc(crestBg(logos[m.lkey] || "", 100)) + "'></i><span>" + esc(m.ev.short) + "</span><b>" + esc(evTitle(m)) + "</b>"));
        else r.appendChild(el("div", "match__mini", "<i style='background-image:" + esc(crestBg(crest(two[0], m.sport), 100)) + "'></i><span>" + esc(shown(two[0], true)) + "</span><b>" +
            esc(score ? (two[0].score || "0") + " – " + (two[1].score || "0") : TV.hhmm(m.start)) + "</b><span>" + esc(shown(two[1], true)) + "</span><i style='background-image:" +
            esc(crestBg(crest(two[1], m.sport), 100)) + "'></i>"));
        // the broadcasters where you live
        var bc = tvOf(m);
        if (sheet.el) sheet.el.classList.toggle("is-revealed", !!revealed[m.id]);
        var info = [m.venue].concat(bc.length ? [T("On TV: {list}", { list: bc.join(", ") })] : []).filter(Boolean);
        if (info.length) inn.appendChild(el("div", "match__info", esc(info.join(" · "))));
        // (2.3) a tennis match's sets
        if (m.sets && m.sets.length) inn.appendChild(el("div", "match__info spoil", esc(m.sets.map(function (x) { return x[0] + "-" + x[1]; }).join("  "))));

        // the buttons
        var btns = el("div", "match__btns"), tiles = [], acts = [];
        function btn(html, run, primary) { var b = el("div", "btn" + (primary ? " btn--primary" : ""), html); btns.appendChild(b); tiles.push(b); acts.push(run); }
        if (list.length) {
            btn(TV.icon("play", 28) + "<span class='btn__t'>" + esc(T("Watch on {name}", { name: list[0].ch.name })) + "</span>", function () { play(0); }, true);
            btn(TV.icon("speaker", 28) + esc(T("Versions") + " · " + langName(sheet.lang)), versions);
            // (3.0) js/matchview.js: the channel with the match beside it
            if (isLive(m) && !m.ev && TV.matchview && TV.matchview.on()) btn(TV.icon(TV.supporter() ? "matchview" : "lock", 28) + esc(T("Match View")), function () { TV.matchview.fromPage(m, function () { play(0); }); });
            if (sheet.qAll && sheet.qAll.length > 6) btn(TV.icon("quality", 28) + esc(T("Quality") + " · " + (sheet.qf ? qBandName(sheet.qf) : T("All"))), qualityFilter);
            if (isLive(m) && liveWithTv().some(function (x) { return x.id !== m.id; })) { var mi = mvItem(m); btn(TV.icon("grid", 28) + esc(mi.label), mi.run); }
        }
        // (2.4, #141) its competition's Konferenz, when a channel shows it
        var sl = !st.done && confOn() ? confOf(m) : null;
        if (sl && confChans(sl).length) btn(TV.icon("grid", 28) + esc(T("In the Konferenz")), function () { confPlay(sl); }, !list.length);
        var video = videoFound[m.id];
        if (video && !sheet.told.video) { sheet.told.video = 1; TV.log("sports: summary button " + (Date.now() - sheet.t0) + " ms after opening"); }
        sheet.videoAt = -1;
        if (video) { sheet.videoAt = tiles.length; btn(TV.icon("play", 28) + esc(T("Video Summary") + " · " + video.channel), function () { openVideo(video); }, !list.length); }
        if (TV.league) TV.league.button(m, btn);                   // (2.5) Couch Cup: your prediction, your friends'
        // (2.0) Hide Scores: the score of this match only, when you ask
        if (TV.pref("spoilerFree") && m.state !== "pre" && !revealed[m.id]) btn(TV.icon("eye", 28) + esc(T("Show the Score")), function () { revealed[m.id] = 1; sheet.el && sheet.el.classList.add("is-revealed"); TV.sound.select(); sheet.draw(); });
        if (!list.length && !st.done) bc.slice(0, 2).forEach(function (b) { btn(TV.icon("search", 28) + esc(T("Search “{name}”", { name: b })), function () { closeMatch(); TV.shell.go("search", true); TV.search.ask(b); }); });
        if (tiles.length) inn.appendChild(btns);

        // the tabs, then what the tab shows
        var tabs = [];
        if (!st.done && !/CANCEL|POSTPONED/.test(m.status)) tabs.push(["where", T("Where to Watch")]);
        if (d && d.events.length) tabs.push(["summary", T("Summary")]);
        if (d && d.stats.some(function (x) { return x.hv || x.av; })) tabs.push(["stats", T("Stats")]);      // not a page of zeros before the start
        if (d && d.lineups.length) tabs.push(["lineups", T("Lineups")]);
        if (d && d.form && d.form.length) tabs.push(["form", T("Form")]);
        if (d && d.table) tabs.push(["table", T("Table")]);
        // (2.3) a session's first ten and the weekend's sessions; a golf leaderboard; a tournament's matches by round; a card's fights
        if (evBig(m)) {
            var ses = m.ev.ses[m.sess];
            if (m.ev.kind === "race") { if (ses && ses.top.length && ses.st !== "pre") tabs.push(["results", T("Results")]); tabs.push(["sessions", T("Sessions")]); }
            else if (m.ev.kind === "golf") { if (m.ev.lead.length) tabs.push(["leaderboard", T("Leaderboard")]); }
            else if (m.ev.m.length) tabs.push(m.ev.kind === "card" ? ["fights", T("Fights")] : ["matches", T("Matches")]);
        }
        if (!dc || dc.p) { if (!tabs.length) tabs.push(["load", T("Loading…")]); }
        sheet.tabs = tabs;
        if (!tabs.some(function (t) { return t[0] === sheet.tab; })) sheet.tab = tabs.length ? tabs[0][0] : "";
        var tabRow = el("div", "match__tabs seg"), tabTiles = [];
        tabs.forEach(function (t) { var c = el("div", "chip" + (t[0] === sheet.tab ? " is-current" : ""), esc(t[1])); tabRow.appendChild(c); tabTiles.push(c); });
        if (tabs.length) inn.appendChild(tabRow);
        sheet.tabRow = tabs.length ? tabRow : null;
        var body = el("div", "match__body");
        inn.appendChild(body);
        sheet.body = body;
        sheet.strip = null;
        drawTab(body, m, d, w, list, st, keepLang === sheet.lang ? keepCh : 0);
        var sc = body.firstChild;
        if (!first && sc && sc.classList && sc.classList.contains("match__scroll")) {
            sc.classList.add("is-kept");
            if (sheet.y) { sc.style.transition = "none"; sc.style.transform = "translateY(" + (-sheet.y) + "px)"; void sc.offsetHeight; sc.style.transition = ""; }
        } else sheet.y = 0;
        // the sources (ESPN, 365Scores, the LFP, Wikipedia) are in Settings > Credits, not on the screen
        sheet.acts = acts;
        sheet.nav = new TV.Nav({ onSelect: function (i) { if (acts[i]) acts[i](); }, onFocus: function (i) { if (video && i === sheet.videoAt) ytPrepareSoon(video); else clearTimeout(prepTimerYt); } });
        sheet.nav.setTiles(tiles, first ? 0 : Math.min(keepBtn, Math.max(0, tiles.length - 1)));
        sheet.tabNav = new TV.Nav({});
        sheet.tabNav.setTiles(tabTiles, Math.max(0, tabs.map(function (t) { return t[0]; }).indexOf(sheet.tab)));
        sheet.zone = keepZone === "body" ? "body" : keepZone === "tabs" && tabTiles.length ? "tabs" : tiles.length ? "btns" : tabTiles.length ? "tabs" : "body";
        if (TV.NATIVE) {
            // the one-line board at the top once the big one has gone up under it, and the tabs held under it
            var mini = function () { r.classList.toggle("is-mini", board.offsetTop + board.offsetHeight / 2 - inn.scrollTop < TV.safe.top + 100); };
            inn.addEventListener("scroll", mini, { passive: true });
            if (keepTop) inn.scrollTop = keepTop;
            mini();
            tabIntoView();
        }
        sheet.paint();
    };
    // (2.1.3) a phone: the tab shown is in the row of tabs, not cut at its edge (12/12: "ésumé" … "Classemen")
    function tabIntoView() {
        var row = sheet.tabRow, c = row && row.querySelector(".is-current");
        if (!c || row.scrollWidth <= row.clientWidth) return;
        var x = c.offsetLeft, w = c.offsetWidth, view = row.clientWidth;
        if (x - 40 < row.scrollLeft) row.scrollLeft = Math.max(0, x - 40);
        else if (x + w + 40 > row.scrollLeft + view) row.scrollLeft = x + w + 40 - view;
    }
    /* The places of a table, in colour: the European cups, the play-offs, relegation (2026-27 rules, first divisions) */
    var ZONE_TEXT = { ucl: "Champions League", uel: "Europa League", uecl: "Conference League", q: "Next round", po: "Play-offs", rel: "Relegation", relpo: "Relegation play-off" };
    var ZONE_RULES = { "soccer/fra.1": "ucl ucl ucl ucl uel uecl|relpo rel rel", "soccer/eng.1": "ucl ucl ucl ucl ucl uel uecl|rel rel rel", "soccer/esp.1": "ucl ucl ucl ucl ucl uel uecl|rel rel rel",
        "soccer/ita.1": "ucl ucl ucl ucl uel uecl|rel rel rel", "soccer/ger.1": "ucl ucl ucl ucl uel uecl|relpo rel rel", "soccer/por.1": "ucl ucl uel uecl|relpo rel rel",
        "soccer/ned.1": "ucl ucl uel uecl|relpo rel rel", "soccer/bel.1": "ucl uel uecl", "soccer/tur.1": "ucl ucl uel uecl|rel rel rel rel", "soccer/fra.2": "q q po po po|relpo rel rel",
        "soccer/uefa.champions": "q*8 po*16", "soccer/uefa.europa": "q*8 po*16", "soccer/uefa.europa.conf": "q*8 po*16" };
    var RES_LETTER = { W: "W", D: "D", L: "L" };
    function tableZones(m, n) {
        var rule = ZONE_RULES[m.lkey], out = [];
        if (!rule) return out;
        var parts = rule.split("|"), expand = function (txt) { var l = []; txt.split(" ").filter(Boolean).forEach(function (x) { var p = x.split("*"); for (var i = 0; i < (+p[1] || 1); i++) l.push(p[0]); }); return l; };
        var top = expand(parts[0]), bottom = parts[1] ? expand(parts[1]) : [];
        top.forEach(function (z, i) { if (i < n) out[i] = z; });
        bottom.forEach(function (z, i) { var at = n - bottom.length + i; if (at >= top.length) out[at] = z; });
        return out;
    }
    /* (2.4) Reddit: how fresh your lists are under Where to Watch, and when one is being read again (data.js busy) */
    function listFresh() {
        if (D.busy && D.busy()) return T("Updating your playlist…");
        var at = 0;
        D.sources().forEach(function (x) { if (!x.off && x.at > at) at = x.at; });
        if (!at) return "";
        var min = Math.floor((Date.now() - at) / 60000);
        return T("Playlist updated: {when}", { when: min < 1 ? T("Just now") : min < 60 ? T("{n} min ago", { n: min }) : (at >= dayStart(0) ? "" : dayLabel(at) + " ") + TV.hhmm(at) });
    }
    function drawTab(body, m, d, w, list, st, keepCh) {
        var two = sides(m), t = sheet.tab, h = "";
        body.className = "match__body match__body--" + (t || "none");
        if (t === "where") {
            var reach = T("The channel comes with your TV guide, the day before.");
            if (list.length) {
                // (2.4.3) every channel shown is only a likely one: said in a line, under the network's name. A channel named after the
                // match among them (another language's): the likely ones are marked one by one instead
                var allGuess = !!(w && w.guess) && !list.some(function (x) { return x.how !== "rights"; });
                // (3.2) the public guides name the channel, and it isn't in your lists: said, before those of its network
                var gone = allGuess ? exactOf(m)[0] : "";
                if (allGuess) body.appendChild(el("div", "match__note match__note--top", esc(gone ? T("On {chan} where you live. That channel isn't in your lists.", { chan: gone }) : w.here ? T("{net} has this competition where you live: the match should be on one of its channels. The exact one comes with the TV guide, the day before.", { net: w.net }) :
                    T("{net} has this competition in these channels' country: the match should be on one of them. The exact one comes with the TV guide, the day before.", { net: w.net }))));
                // (2.4.2) the channels the guide names first, then the likely ones (a network that has the competition), marked
                var likely = {};
                list.forEach(function (x) { if (x.how === "rights") likely[x.ch.id] = 1; });
                sheet.strip = new TV.Strip({ title: allGuess ? (w.here ? w.net : T("Likely on {net}", { net: w.net })) : langName(sheet.lang), sub: list.length > 1 ? T("{n} channels", { n: list.length }) : T("1 channel"),
                    items: list.map(function (x) { return x.ch; }), kind: "channel", height: 270, make: function (ch) {
                        var c = TV.card.channel(ch), cap = likely[ch.id] && !allGuess && c.querySelector(".card__cap");
                        // (2.5) the quality this channel has (measured, else its name's), a quiet mark beside "Live": the other
                        // corner is the channel's own logo's, on a picture of the programme
                        var qi = TV.quality.chanInfo(ch, qOf(ch)), qa = c.querySelector(".card__art"), ql = c.querySelector(".card__live");
                        if (qa && qi.label) {
                            if (!ql) { ql = el("div", "card__live"); qa.appendChild(ql); }
                            ql.appendChild(el("span", "card__q", esc(qi.label + (qi.hfr && /p$/.test(qi.label) ? qi.hfr : ""))));
                        }
                        if (cap) cap.textContent = T("Likely") + " · " + ch.name;
                        // (2.4.3, #155) all the languages together: each channel's own under it
                        else if (sheet.lang === "*" && (cap = c.querySelector(".card__cap"))) {
                            var l = langIn(w, ch);
                            if (l === "yours" || /^cc:/.test(l || "")) l = langOf(ch);
                            if (l) cap.textContent = langName(l) + " · " + ch.name;
                        }
                        return c;
                    } });
                body.appendChild(sheet.strip.root);
                if (keepCh) sheet.strip.focus(Math.min(keepCh, list.length - 1), true);
                if (listFresh()) body.appendChild(el("div", "match__note match__note--fresh", esc(listFresh())));
                return;
            }
            var net = tvRights(m), exact = exactOf(m)[0];
            h = "<div class='match__note'>" + esc(exact ? T("On {chan} where you live. That channel isn't in your lists.", { chan: exact }) : net ? T("Shown on {net} where you live, but none of its channels is in your lists.", { net: net.net }) :
                !w ? (m.start >= guideEnd() ? reach : T("Looking in your TV guide…")) : farAhead(m) ? reach : T("No channel of your lists shows this match, according to your provider's TV guide.")) + "</div>" +
                (listFresh() ? "<div class='match__note match__note--fresh'>" + esc(listFresh()) + "</div>" : "");
        } else if (t === "summary") {
            var ball = sportIcon(m.sport).replace('width="64" height="64"', 'width="26" height="26"');
            // one line a moment: the home team's on the left, the visitors' on the right, the minute between
            h = "<div class='mev'>" + d.events.map(function (e) {
                if (e.k === "ht") return "<div class='mev__sep'>" + esc(T("Halftime")) + "</div>";
                var icon = e.k === "yellow" ? "<i class='mev__card'></i>" : e.k === "red" ? "<i class='mev__card is-red'></i>" : e.k === "sub" ? "<i class='mev__sub'>⇅</i>" : "<i class='mev__goal'>" + ball + "</i>";
                var txt = e.k === "sub" ? "<b>" + esc(lastName(e.who[0] || "")) + "</b>" + (e.who[1] ? " <small>" + esc(T("for {name}", { name: lastName(e.who[1]) })) + "</small>" : "")
                        : "<b>" + esc(lastName(e.who[0] || "")) + "</b>" + (e.k === "pen" ? " <small>" + esc(T("(pen.)")) + "</small>" : e.k === "og" ? " <small>" + esc(T("(o.g.)")) + "</small>" : "");
                var line = icon + "<span>" + txt + "</span>", first = awayFirst(m) ? "a" : "h";
                return "<div class='mev__row" + (e.k === "goal" || e.k === "pen" || e.k === "og" ? " is-goal" : "") + "'><div class='mev__l'>" + (e.side === first ? line : "") + "</div>" +
                       "<div class='mev__min'>" + esc(e.min) + "</div><div class='mev__r'>" + (e.side && e.side !== first ? line : "") + "</div></div>";
            }).join("") + "</div>";
        } else if (t === "stats") {
            var fi = awayFirst(m), sc = colours(two[0], two[1]), c0 = rgba(sc[0], 1), c1 = rgba(sc[1], 1);
            h = "<div class='mst'><div class='mst__head'><i style='background-image:" + esc(crestBg(crest(two[0], m.sport), 80)) + "'></i><span></span><i style='background-image:" +
                esc(crestBg(crest(two[1], m.sport), 80)) + "'></i></div>" + d.stats.map(function (s) {
                var l = fi ? s.av : s.hv, rr = fi ? s.hv : s.av, lt = fi ? s.a : s.h, rt = fi ? s.h : s.a, sum = l + rr || 1;
                return "<div class='mst__row'><b class='" + (l > rr ? "is-more" : "") + "'>" + esc(lt + s.unit) + "</b><div class='mst__mid'><span>" + esc(s.label) + "</span><div class='mst__bar'><i style='background:" + c0 + ";width:" +
                       Math.round(100 * l / sum) + "%'></i><i style='background:" + c1 + ";width:" + Math.round(100 * rr / sum) + "%'></i></div></div><b class='" + (rr > l ? "is-more" : "") + "'>" + esc(rt + s.unit) + "</b></div>";
            }).join("") + "</div>";
        } else if (t === "lineups") {
            var col = function (lu, tm) {
                if (!lu) return "<div class='mlu__col'></div>";
                var p = function (x) { return "<div class='mlu__p" + (x.out ? " is-out" : "") + (x.inn ? " is-in" : "") + "'><b>" + esc(x.n) + "</b><span>" + esc(x.name) + "</span></div>"; };
                return "<div class='mlu__col'><div class='mlu__head'><i style='background-image:" + esc(crestBg(crest(tm, m.sport), 80)) + "'></i><span>" + esc(shown(tm, true)) + "</span>" +
                       (lu.formation ? "<em>" + esc(lu.formation) + "</em>" : "") + "</div>" + lu.xi.map(p).join("") +
                       (lu.bench.length ? "<div class='mlu__sub'>" + esc(T("Substitutes")) + "</div>" + lu.bench.map(p).join("") : "") + "</div>";
            };
            var of = function (tm) { var k = tm === m.home ? "h" : "a"; return d.lineups.filter(function (x) { return x.side === k; })[0]; };
            h = "<div class='mlu'>" + col(of(two[0]), two[0]) + col(of(two[1]), two[1]) + "</div>";
        } else if (t === "table") {
            // FotMob's table: the places that qualify in colour, the crests, played / won / drawn / lost, goal difference, points
            var ids = [String(m.home.id), String(m.away.id)];
            var crestOf = function (id) { return m.sport === "soccer" && id ? "https://a.espncdn.com/i/teamlogos/soccer/500/" + id + ".png" : ""; };
            // the teams' table; a second one when they play in two groups (the visitors' conference)
            var oneTable = function (tb, first) {
                var zones = tb.zones || (first ? tableZones(m, tb.rows.length) : []), used = {};
                return "<div class='mtb'><div class='mtb__title'>" + esc(tb.title) + "</div><div class='mtb__row mtb__row--head'><b>#</b><span>" + esc(T("Team")) + "</span><em>" + esc(T("P")) + "</em>" +
                    "<em>" + esc(T("W")) + "</em><em>" + esc(T("D")) + "</em><em>" + esc(T("L")) + "</em><em>" + esc(T("GD")) + "</em><em class='mtb__pts'>" + esc(T("Pts")) + "</em></div>" +
                    tb.rows.map(function (rw, i) {
                        var z = zones[i], u = rw.logo || crestOf(rw.id);
                        if (z) used[z] = 1;
                        return "<div class='mtb__row" + (ids.indexOf(rw.id) >= 0 ? " is-team" : "") + "'><b" + (z ? " class='mtb__z mtb__z--" + z + "'" : "") + ">" + esc(rw.rank) + "</b><span>" +
                               (u ? "<i style='background-image:" + esc(crestBg(u, 60)) + "'></i>" : "") + esc(shown({ name: rw.team }, true)) + "</span><em>" + esc(rw.gp) + "</em><em>" + esc(rw.w) +
                               "</em><em>" + esc(rw.d) + "</em><em>" + esc(rw.l) + "</em><em>" + esc(rw.gd) + "</em><em class='mtb__pts'>" + esc(rw.pts) + "</em></div>";
                    }).join("") +
                    "<div class='mtb__legend'>" + Object.keys(ZONE_TEXT).filter(function (z) { return used[z]; }).map(function (z) { return "<span><i class='mtb__z--" + z + "'></i>" + esc(T(ZONE_TEXT[z])) + "</span>"; }).join("") + "</div></div>";
            };
            h = oneTable(d.table, true) + (d.table.more ? oneTable(d.table.more, false) : "");
        } else if (t === "form") {
            // each side's last five: won, drawn, lost, against whom, the score
            var fcol = function (tm) {
                var k = tm === m.home ? "h" : "a", f = d.form.filter(function (x) { return x.side === k; })[0];
                if (!f) return "<div class='mfo__col'></div>";
                var pills = f.games.slice(0, 5).map(function (g) { return "<i class='mfo__pill is-" + esc(g.res.toLowerCase()) + "'>" + esc(T(RES_LETTER[g.res] || g.res)) + "</i>"; }).join("");
                return "<div class='mfo__col'><div class='mfo__head'><i style='background-image:" + esc(crestBg(crest(tm, m.sport), 80)) + "'></i><span>" + esc(shown(tm, true)) + "</span><em>" + pills + "</em></div>" +
                    f.games.slice(0, 5).reverse().map(function (g) {          // the latest first
                        return "<div class='mfo__g'><i class='mfo__pill is-" + esc(g.res.toLowerCase()) + "'>" + esc(T(RES_LETTER[g.res] || g.res)) + "</i><b>" + esc(g.score) + "</b><span>" + esc(g.home ? T("vs") : "@") +
                               "</span><i class='mfo__crest' style='background-image:" + esc(crestBg(g.logo, 60)) + "'></i><strong>" + esc(shown({ name: g.opp }, false)) + "</strong><small>" +
                               esc(g.t ? shortDay(g.t) : "") + (g.comp ? " · " + esc(g.comp.replace(/^\d{4}(-\d{2,4})?\s+/, "")) : "") + "</small></div>";
                    }).join("") + "</div>";
            };
            h = "<div class='mfo'>" + fcol(two[0]) + fcol(two[1]) + "</div>";
        } else if (t === "results" || t === "leaderboard") {
            // (2.3) a session's first ten, a golf leaderboard's: place, flag, name (golf: the score, the holes played)
            var golf = t === "leaderboard", top = golf ? m.ev.lead : ((m.ev.ses[m.sess] || {}).top || []);
            h = "<div class='evl spoil'>" + top.map(function (p, i) {
                return "<div class='evl__row'><b>" + esc(golf ? p[6] || String(i + 1) : String(i + 1)) + "</b><i style='background-image:" + esc(crestBg(p[3], 60)) + "'></i><span>" + esc(p[1]) + "</span>" +
                       (golf ? "<em>" + esc(p[4]) + "</em><small>" + esc(p[5] ? T("Thru {n}", { n: p[5] }) : "") + "</small>" : "") + "</div>";
            }).join("") + "</div>";
        } else if (t === "sessions") {
            h = "<div class='evl'>" + m.ev.ses.map(function (x, i) {
                var p = x.top && x.top[0], at = Date.parse(x.t);
                return "<div class='evl__row" + (i === m.sess ? " is-on" : "") + "'><b class='evl__name'>" + esc(sessName(x.n)) + "</b><span>" + esc(at ? shortDay(at) + " · " + TV.hhmm(at) : "") + "</span>" +
                       "<em class='" + (x.st === "in" ? "is-live" : "spoil") + "'>" + esc(x.st === "in" ? T("Live") : x.st === "post" && p ? "1. " + (p[2] || p[1]) : "") + "</em></div>";
            }).join("") + "</div>";
        } else if (t === "matches" || t === "fights") {
            // (2.3) a tennis tournament by round, the latest first; a fight night in its card's order, the main fight first
            var list = t === "fights" ? m.ev.m.slice().reverse() : m.ev.m.slice().sort(function (a, b) { return byT(b, a); }), rounds = [], byR = {};
            list.forEach(function (x) { var r = t === "fights" ? "" : x.r || ""; if (!byR[r]) { byR[r] = []; rounds.push(r); } byR[r].push(x); });
            h = "<div class='evm'>" + rounds.map(function (r) {
                return (r ? "<div class='evm__round'>" + esc(r) + "</div>" : "") + byR[r].map(function (x) {
                    var at = Date.parse(x.t), done = x.st === "post";
                    var who = function (p) {
                        return "<div class='evm__p" + (done ? (p[5] ? " is-win" : " is-lose") : "") + "'><i style='background-image:" + esc(crestBg(p[3], 48)) + "'></i><span>" + esc(p[1]) + "</span>" +
                               "<em class='spoil'>" + esc((p[4] || []).join("  ")) + "</em></div>";
                    };
                    var stx = x.st === "in" ? (t === "fights" ? T("Round {n}", { n: x.p || 1 }) : T("Live")) : x.st === "pre" ? (at ? shortDay(at) + " · " + TV.hhmm(at) : "") :
                              t === "fights" && x.p ? T("Round {n}", { n: x.p }) + (x.clk ? " · " + x.clk : "") : T("Final");
                    return "<div class='evm__m'>" + (t === "fights" && x.r ? "<div class='evm__w'>" + esc(x.r) + "</div>" : "") + who(x.a) + who(x.b) +
                           "<div class='evm__st" + (x.st === "in" ? " is-live" : done ? " spoil" : "") + "'>" + esc(stx) + "</div></div>";
                }).join("");
            }).join("") + "</div>";
        } else if (t === "load") h = "<div class='match__note is-spin'>" + TV.spinner(64) + "</div>";
        body.innerHTML = h ? "<div class='match__scroll'>" + h + "</div>" : "";
    }
    /* The tab slides up or down by a third of the screen, never past its ends */
    function scrollBody(dy) {
        var sc = sheet.body && sheet.body.firstChild;
        if (!sc || !sc.classList || !sc.classList.contains("match__scroll")) return false;
        var max = Math.max(0, sc.offsetHeight - sheet.body.clientHeight + 40), y = Math.max(0, Math.min(max, (sheet.y || 0) + dy));
        if (y === (sheet.y || 0)) return false;
        sheet.y = y;
        sc.style.transform = "translateY(" + (-y) + "px)";
        return true;
    }
    sheet.paint = function () {
        var z = sheet.zone;
        if (z === "btns") sheet.nav.refocus(); else sheet.nav.blur();
        if (z === "tabs") sheet.tabNav.refocus(); else sheet.tabNav.blur();
        if (sheet.strip) sheet.strip.setActive(z === "body");
        sheet.body.classList.toggle("is-on", z === "body");
        // reading a tab: the page slides up to its tabs, the board fades into one line at the top
        // (2.0) a phone: the tabs under the clock and the Back button (at 104 they ran under both)
        // (2.1.3) a phone scrolls the whole page itself: never this sliding
        var reading = z === "body" && !TV.NATIVE, inn = sheet.el.querySelector(".match__in"), shift = reading && sheet.tabRow ? Math.max(0, sheet.tabRow.offsetTop - (TV.PORTRAIT ? 112 + TV.safe.top : 104)) : 0;
        sheet.el.classList.toggle("is-reading", reading);
        if (inn) inn.style.transform = shift ? "translateY(" + (-shift) + "px)" : "";
    };
    function showTab(i) {
        var t = sheet.tabs[i];
        if (!t || t[0] === sheet.tab) return;
        sheet.tab = t[0];
        sheet.tabNav.tiles.forEach(function (c, k) { c.classList.toggle("is-current", k === i); });
        var m = sheet.m, w = where[m.id], dc = details[m.id], list = langList(w, sheet.lang);
        sheet.strip = null;
        sheet.body.innerHTML = "";
        sheet.body.scrollTop = 0;
        sheet.y = 0;
        drawTab(sheet.body, m, dc && dc.d, w, list, statusOf(m), 0);
        if (TV.NATIVE) tabIntoView();
    }
    /* (2.0, n°9) Multiview from Live Now: a live match first (with its sound), then the others being played now, in the
       row's order, each on the first channel of its first language; never the same channel twice; four at most */
    function chansOf(m) { var w = where[m.id]; return w && w.n && w.order.length ? (w.langs[w.order[0]] || []).map(function (x) { return x.ch; }) : []; }
    function liveWithTv() {
        var row = null;
        strips.forEach(function (s) { if (s.key === "live") row = s; });
        return (row ? row.items : matches.filter(isLive)).filter(function (m) { return isLive(m) && chansOf(m).length; });
    }
    function mvLabel(m) { var two = sides(m); return two[0] && two[1] ? names2(m) : (m.name || ""); }      // as on its card
    function liveMultiview(first) {
        var seen = {}, out = [];
        [first].concat(liveWithTv()).forEach(function (m) {
            if (!m || out.length >= 4 || !isLive(m) || seen["m" + m.id]) return;
            seen["m" + m.id] = 1;
            var ch = chansOf(m).filter(function (c) { return !seen[c.id]; })[0];
            if (!ch) return;
            seen[ch.id] = 1;
            out.push({ ch: ch, label: [mvLabel(m), ch.name].filter(Boolean).join(" · ") });
        });
        if (!out.length) return;
        TV.log("sports: multiview of " + out.length + " live matches");
        TV.multiview.open(out);
    }
    function mvItem(m) {
        var n = liveWithTv().filter(function (x) { return x.id !== m.id; }).length;
        return { label: n ? T("Live Matches in Multiview") : T("Watch in Multiview"), icon: "grid", run: function () { closeMatch(); liveMultiview(m); } };
    }
    // OK held on a match card: its page, where to watch it, the multiview of the live matches
    function matchMenu(m) {
        var chans = chansOf(m), items = [{ label: T("Match Details"), icon: "info", run: function () { openMatch(m); } }];
        if (chans.length) items.push({ label: T("Watch on {name}", { name: chans[0].name }), icon: "play", run: function () { behindTake(); TV.live.play(chans[0], chans); } });
        if (isLive(m) && chans.length) items.push(mvItem(m));
        // (2.0, n°10) recorded to the drive, on its first channel
        var rec = TV.rec && chans.length && m.state !== "post" ? TV.rec.matchItem(chans[0], mvLabel(m), m.start) : null;
        if (rec) items.push(rec);
        TV.menu(mvLabel(m) || T("Sports"), items.concat(TV.sportsCal.remind(m)));
    }
    function play(i) {
        var list = sheet.list.map(function (x) { return x.ch; });
        if (list[i]) { behindTake(); TV.live.play(list[i], list); }
    }
    // (2.5) the bands of the filter: 4K, 1080p, HD (720p, and a channel with no mark), SD
    function qBand(t) { return t >= 4 ? "4K" : t >= 3 ? "FHD" : t >= 2 ? "HD" : "SD"; }
    function qBandName(b) { return b === "4K" ? "4K" : b === "FHD" ? "1080p" : b; }
    function qualityFilter() {
        var all = sheet.qAll || [], n = {};
        all.forEach(function (x) { var b = qBand(qTier(x.ch)); n[b] = (n[b] || 0) + 1; });
        var items = [{ label: T("All") + " · " + T("{n} channels", { n: all.length }), check: !sheet.qf, focus: !sheet.qf, run: function () { sheet.qf = ""; sheet.zone = "btns"; sheet.draw(); } }];
        ["4K", "FHD", "HD", "SD"].forEach(function (b) {
            if (!n[b]) return;
            items.push({ label: qBandName(b) + " · " + (n[b] > 1 ? T("{n} channels", { n: n[b] }) : T("1 channel")), check: sheet.qf === b, focus: sheet.qf === b, run: function () { sheet.qf = b; sheet.zone = "btns"; sheet.draw(); } });
        });
        TV.menu(T("Quality"), items);
    }
    function versions() {
        var w = where[sheet.m.id];
        if (!w) return;
        TV.menu(T("Versions"), (w.order.length > 1 ? ["*"] : []).concat(w.order).map(function (l) {
            var n = langList(w, l).length;
            return { label: langName(l) + " · " + (n > 1 ? T("{n} channels", { n: n }) : T("1 channel")), check: l === sheet.lang, focus: l === sheet.lang,
                     run: function () {
                         sheet.lang = l; sheet.zone = "btns"; sheet.tab = "where";
                         // (2.1, #92) a language chosen here is kept: first on every match from now on (not Your Channels, not Other)
                         if (l && l !== "yours" && l !== "*" && !/^cc:/.test(l) && TV.pref("sportsLang") !== l) { TV.setPref("sportsLang", l); TV.toast(T("{lang}: first on every match", { lang: langName(l) })); }
                         sheet.draw();
                     } };
        }));
    }
    var sheetScreen = {
        // the Back arrow on the screen (js/touch.js): the match closes at once (a finger on Statistics, then Back, only
        // went up to the tabs: two presses)
        backPress: function () { closeMatch(); },
        /* (2.1.3) a phone: the button or the tab under the finger, at once (the arrows' walk to it moved the page and
           its zones on the way); a channel of Where to Watch by its row */
        pointAt: function (el) {
            if (!TV.NATIVE || !sheet.open || !el) return false;
            var own = function (list) { for (var i = 0; i < list.length; i++) if (list[i].contains(el)) return i; return -1; };
            var i = own(sheet.nav.tiles);
            if (i >= 0) { sheet.zone = "btns"; if (sheet.nav.index !== i) sheet.nav.focus(i); sheet.paint(); return true; }
            var k = own(sheet.tabNav.tiles);
            if (k >= 0) { sheet.zone = "tabs"; if (sheet.tabNav.index !== k) sheet.tabNav.focus(k); showTab(k); sheet.paint(); return true; }
            return !!sheet.strip && TV.pointStrips([sheet.strip], el, function () { if (sheet.zone !== "body") { sheet.zone = "body"; sheet.paint(); } });
        },
        key: function (code) {
            var K = TV.KEY, z = sheet.zone, b = sheet.body, hasBtns = sheet.nav.tiles.length > 0, hasTabs = sheet.tabNav.tiles.length > 0;
            if (TV.isBack(code)) { if (z === "body" && hasTabs) { sheet.zone = "tabs"; TV.sound.tick(); sheet.paint(); return; } closeMatch(); return; }
            if (code === K.LEFT || code === K.RIGHT) {
                var dir = code === K.LEFT ? "left" : "right";
                if (z === "btns") sheet.nav.move(dir);
                else if (z === "tabs") { if (sheet.tabNav.move(dir)) showTab(sheet.tabNav.index); }
                else if (sheet.strip) { if (!sheet.strip.move(code === K.LEFT ? -1 : 1)) TV.sound.edge(); }
                else TV.sound.edge();
                return;
            }
            if (code === K.DOWN) {
                if (z === "btns") { if (hasTabs || sheet.strip || b.scrollHeight > b.clientHeight) { sheet.zone = hasTabs ? "tabs" : "body"; TV.sound.tick(); sheet.paint(); } else TV.sound.edge(); return; }
                if (z === "tabs") { sheet.zone = "body"; TV.sound.tick(); sheet.paint(); return; }
                if (!sheet.strip && scrollBody(300)) TV.sound.tick(); else TV.sound.edge();
                return;
            }
            if (code === K.UP) {
                if (z === "body") {
                    if (!sheet.strip && sheet.y > 0) { scrollBody(-300); TV.sound.tick(); return; }
                    sheet.zone = hasTabs ? "tabs" : hasBtns ? "btns" : "body"; TV.sound.tick(); sheet.paint(); return;
                }
                if (z === "tabs" && hasBtns) { sheet.zone = "btns"; TV.sound.tick(); sheet.paint(); return; }
                TV.sound.edge();
            }
        },
        ok: function () {
            if (sheet.zone === "btns") sheet.nav.ok();
            else if (sheet.zone === "tabs") { sheet.zone = "body"; TV.sound.tick(); sheet.paint(); }
            else if (sheet.strip) play(sheet.strip.index);
        },
        tiles: null
    };

    /* ---------- choosing your favourites, FotMob style ----------
       Four steps: what you follow (sports, men's / women's matches, friendlies), your competitions, your clubs, your
       national teams. Opened the first time you go into Sports (Later = every league, as before), then by ★ Favorites. */
    var teamLists = {};
    var teamCache = {};
    function teamsOf(sportId, slug) {
        var k = sportId + "/" + slug, evs = sportOf(sportId);
        if (evs && evs.tsdb) return Promise.resolve([]);                  // (2.4) boxing, wrestling: no list of fighters
        // (2.3) a tour's players, a series' drivers, the fighters and golfers of the events on now (the data server)
        if (evs && evs.ev && !evs.all) {
            if (!teamLists[k]) teamLists[k] = evAsk(k + "/players").then(function (j) {
                var out = ((j && j.players) || []).filter(function (x) { return x[0] && x[1]; }).map(function (x) { return { id: String(x[0]), name: x[1], short: x[2] || x[1], logo: x[3] || "" }; });
                if (sportId === "golf" || sportId === "mma") out.sort(function (a, b) { return a.name.localeCompare(b.name); });
                teamCache[k] = out;
                return out;
            }, function (e) { delete teamLists[k]; throw e; });
            return teamLists[k];
        }
        /* (2.3) cricket: the teams met in the days around (ESPN lists none), one request for the 16 days.
           (3.1, Reddit) A league out of its season had no team to choose (the IPL from June to March), and only the nations
           on tour were there: then 16 more days, of its last season or of the months before */
        if (evs && evs.ev) {
            if (!teamLists[k]) {
                var seen = {}, out = [], got = false, day = function (t) { return evAsk("cricket/all/" + espnDay(t + 12 * 3600000)).then(null, function () { return null; }); };
                var take = function (js) {
                    js.forEach(function (j) { if (j) got = true; readAll(j, evs, null).forEach(function (m) {
                        if (m.lkey !== k) return;
                        [m.home, m.away].forEach(function (t) { if (t.id && !seen[t.id] && !/^(tba|tbc|tbd)$/i.test(t.name)) { seen[t.id] = 1; out.push({ id: t.id, name: t.name, short: t.short, logo: t.logo }); } });
                    }); });
                };
                var near = [], season = { "8048": [3, 10, 10], "8044": [11, 27, 8], "20921": [11, 5, 6] }[slug] || [0, 0, 999];     // the nations: always, the ones not on tour now were missing
                for (var di = -10; di <= 5; di++) near.push(day(dayStart(di)));
                teamLists[k] = Promise.all(near).then(function (js) {
                    take(js);
                    if (out.length >= season[2]) return null;
                    var more = [], from = null, i;
                    if (season[1]) { from = new Date(new Date().getFullYear(), season[0], season[1]); if (from.getTime() > Date.now() - 12 * 86400000) from.setFullYear(from.getFullYear() - 1); }
                    for (i = 0; i < 16; i++) more.push(day(from ? new Date(from.getFullYear(), from.getMonth(), from.getDate() + i).getTime() : dayStart(-19 - i * 9)));
                    return Promise.all(more).then(take);
                }).then(function () {
                    if (!got) { delete teamLists[k]; throw new Error("no board"); }
                    out.sort(function (a, b) { return a.name.localeCompare(b.name); });
                    teamCache[k] = out;
                    return out;
                });
            }
            return teamLists[k];
        }
        if (String(slug).indexOf("s365:") === 0) {
            if (!teamLists[k]) teamLists[k] = limited(function () { return TV.fetchJSON(S365 + "standings/?" + q365() + "&competitions=" + slug.slice(5), { timeout: 15000 }); }).then(function (j) {
                var seen = {}, out = [];
                ((j && j.standings) || []).forEach(function (st) {
                    (st.rows || []).forEach(function (r) {
                        var c = r.competitor;
                        if (!c || seen[c.id] || leftOut(c)) return;
                        seen[c.id] = 1;
                        out.push({ id: "365-" + c.id, name: c.name || "", short: c.name || "", logo: img365("Competitors", c.id, c.imageVersion) });
                    });
                });
                out.sort(function (a, b) { return a.name.localeCompare(b.name); });
                teamCache[k] = out;
                return out;
            }, function (e) { delete teamLists[k]; throw e; });
            return teamLists[k];
        }
        if (!teamLists[k]) teamLists[k] = limited(function () { return espnJSON(API + sportId + "/" + slug + "/teams", { timeout: 15000 }); }).then(function (j) {
            var lg = j && j.sports && j.sports[0] && j.sports[0].leagues && j.sports[0].leagues[0];
            var list2 = ((lg && lg.teams) || []).map(function (x) {
                var t = x.team || {};
                return { id: String(t.id), name: t.displayName || t.name || "", short: t.shortDisplayName || t.displayName || t.name || "", logo: (t.logos && t.logos[0] && t.logos[0].href) || t.logo || "" };
            }).filter(function (t) { return !leftOut(t); });
            teamCache[k] = list2;
            return list2;
        }, function (e) { delete teamLists[k]; throw e; });
        return teamLists[k];
    }
    /* National teams by continent; the friendlies' list (about 200 countries) brings everyone else */
    var NATION_LISTS = {
        soccer: [["uefa.nations", "Europe"], ["caf.nations", "Africa"], ["afc.asian.cup", "Asia"], ["fifa.worldq.afc", "Asia"], ["conmebol.america", "South America"],
                 ["concacaf.gold", "North and Central America"], ["fifa.world", "Rest of the World"], ["fifa.friendly", "Rest of the World"]],
        rugby: [["180659", ""], ["244293", ""], ["289234", ""], ["17567", ""]]
    };
    var CONTINENTS = ["Europe", "Africa", "Asia", "South America", "North and Central America", "Rest of the World", ""];

    /* Countries keep their flag everywhere (his choice): rugby's national teams (FFR's rooster, the Springbok) show the
       flag football uses, found by the country's name in ESPN's lists of national teams (198 in the friendlies'). Kept. */
    var flags = TV.load("sportsFlags", null), flagsAsked = false;
    var FLAG_NAME = { "united states of america": "united states", usa: "united states", ireland: "republic of ireland" };
    function needFlags() {
        if (flags || flagsAsked) return;
        flagsAsked = true;
        Promise.all(["fifa.friendly", "uefa.nations"].map(function (slug) { return teamsOf("soccer", slug).then(null, function () { return []; }); })).then(function (lists) {
            var map = {}, n = 0;
            lists.forEach(function (l) { l.forEach(function (t) { if (t.logo && /\/countries\//.test(t.logo)) { map[S.fold(t.name)] = t.logo; n++; } }); });
            if (!n) { flagsAsked = false; return; }
            flags = map;
            TV.save("sportsFlags", map);
            refreshShown();
            if (setup.open && setup.step === 3) drawSetup();
        });
    }
    function isNation(t) { var k = S.fold(t.name); return !!(isoMap()[k] || NATIONS[k] || FR_NATIONS[k] || FLAG_NAME[k]); }
    /* A team's picture: its crest, or its flag for a country */
    function crest(t, sport) {
        if (sport !== "soccer" && t && isNation(t)) {
            var k = S.fold(t.name), f = flags && (flags[k] || flags[FLAG_NAME[k]]);
            if (f) return f;
            needFlags();
        }
        return (t && t.logo) || initials(t);
    }
    var initialsMemo = {};
    function initials(t) {
        if (!t || !t.name) return "";
        var key = t.name + "|" + (t.color || "");
        if (initialsMemo[key]) return initialsMemo[key];
        var words = S.fold(t.short || t.name).split(" ").filter(function (w) { return w && !STOP[w]; }), txt = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 3);
        var c = /^[0-9a-f]{6}$/i.test(t.color || "") ? "#" + t.color : "#3a3f4d";
        var svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='47' fill='" + c + "' stroke='rgba(255,255,255,0.85)' stroke-width='4'/>" +
                  "<text x='50' y='50' dy='0.35em' text-anchor='middle' font-family='sans-serif' font-weight='700' font-size='" + (txt.length > 2 ? 30 : 38) + "' fill='#fff'>" + txt.toUpperCase() + "</text></svg>";
        return (initialsMemo[key] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
    }
    var nationLists = {};
    function nationsOf(sportId) {
        if (nationLists[sportId]) return nationLists[sportId];
        var lists = NATION_LISTS[sportId];
        nationLists[sportId] = Promise.all(lists.map(function (x) { return teamsOf(sportId, x[0]).then(null, function () { return null; }); })).then(function (all) {
            var seen = {}, out = [];
            all.forEach(function (l, i) {
                (l || []).forEach(function (t) {
                    if (seen[t.id]) return;
                    seen[t.id] = 1;
                    out.push({ id: t.id, name: t.name, short: t.short, logo: t.logo, l: sportId + "/" + lists[i][0], g: lists[i][1] });
                });
            });
            if (all.some(function (l) { return !l; })) delete nationLists[sportId];          // asked again next time
            return out.sort(function (a, b) { return CONTINENTS.indexOf(a.g) - CONTINENTS.indexOf(b.g) || shown(a, true).localeCompare(shown(b, true), TV.locale); });
        });
        return nationLists[sportId];
    }
    // Ticked at first: what is followed most where you live
    var SUGGEST = ["uefa.champions", "uefa.europa", "uefa.europa.conf", "fifa.world", "uefa.euro", "uefa.nations", "fifa.worldq.uefa", "uefa.euroq", "fifa.friendly",
                   "eng.1", "esp.1", "ita.1", "ger.1", "nba", "nfl", "nhl", "180659", "164205", "17567", "289234"];
    var SUGGEST_LANG = { fr: ["fra.1", "fra.2", "fra.coupe_de_france", "270559", "271937", "fra.w.1", "s365:569", "s365:38", "s365:6182", "s365:542", "s365:5712"], en: ["eng.fa", "eng.league_cup", "267979", "sco.1", "eng.w.1"],
        es: ["esp.copa_del_rey", "esp.w.1"], pt: ["por.1"], it: ["ita.coppa_italia"], de: ["ger.dfb_pokal", "ger.2"], nl: ["ned.1"], tr: ["tur.1"], ar: ["ksa.1", "caf.nations"], pl: ["s365:153", "s365:157", "s365:5772", "s365:392"] };
    function draftOf() {
        var f = chosen();
        if (f) return JSON.parse(JSON.stringify(f));
        var want = SUGGEST.concat(SUGGEST_LANG[TV.lang] || []).concat(US ? ["college-football"] : []), leagues = [];
        // (2.4.2) and the new ones played where you live (NEW_HERE)
        SPORTS.forEach(function (sp) { sp.leagues.forEach(function (lg) { if (want.indexOf(lg[0]) >= 0 || (kind(lg, "n") && newHere(sp, lg))) leagues.push(sp.id + "/" + lg[0]); }); });
        return { sports: ["soccer", "rugby", "basketball"].concat(US ? ["football", "hockey"] : []), types: { men: 1, women: 0, friendly: 1 }, leagues: leagues, teams: [] };
    }
    /* (2.5) One drawing per sport, all of the same hand: Google's Material Symbols, rounded and solid (Apache License 2.0,
       https://github.com/google/material-design-icons), their paths as they are, on their 960-point square. The first ones, drawn
       here line by line, did not look alike and some could not be recognized (MMA, wrestling, handball). */
    var SPORT_ICONS = {
        soccer: 'M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm200-500 54-18 16-54q-32-48-77-82.5T574-786l-54 38v56l160 112Zm-400 0 160-112v-56l-54-38q-54 17-99 51.5T210-652l16 54 54 18Zm-42 308 46-4 30-54-58-174-56-20-40 30q0 65 18 118.5T238-272Zm242 112q26 0 51-4t49-12l28-60-26-44H378l-26 44 28 60q24 8 49 12t51 4Zm-90-200h180l56-160-146-102-144 102 54 160Zm332 88q42-50 60-103.5T800-494l-40-28-56 18-58 174 30 54 46 4Z',
        rugby: 'M306-100q-57 0-103-9t-65-29q-18-19-28-66t-10-106q0-115 40.5-220.5T252-708q71-71 177.5-111.5T654-860q57 0 103 9t65 29q18 19 28 66t10 106q0 115-40.5 220.5T708-252q-71 71-177.5 111.5T306-100ZM182-326q33-72 80-140.5T366-594q57-57 125.5-104T632-778q-91 3-178.5 37.5T310-650q-59 57-92.5 143T182-326Zm146 144q91-3 178.5-37.5T650-310q59-57 92.5-143T778-634q-33 72-80 140.5T594-366q-57 57-125.5 104T328-182Z',
        basketball: 'M82-521q5-51 21-96.5t44-85.5q35 36 58.5 83.5T236-521H82Zm642 0q7-51 30-98t59-83q28 39 44 85t21 96H724ZM147-258q-28-39-44-84.5T82-439h154q-7 51-30.5 98T147-258Zm666 0q-36-36-59-83t-30-98h154q-5 50-21 96t-44 85ZM317-521q-8-72-39-133t-81-110q48-48 109.5-77T439-878v357H317Zm204 0v-357q71 8 132.5 37T763-764q-51 48-81.5 109.5T643-521H521ZM439-82q-72-8-133-37.5T197-197q51-48 81.5-109T317-439h122v357Zm82 0v-357h122q8 72 38.5 133.5T763-196q-48 48-109.5 77T521-82Z',
        handball: 'm350-292-40 69q-8 14-24.5 18.5T255-208q-14-8-18.5-24.5T240-263l186-321q-38-39-57-89t-19-103q0-26 4.5-52.5T370-880q6-15 22-19.5t30 3.5q14 8 18.5 24t-.5 32q-5 15-7.5 30.5T430-778q0 53 26 99.5t74 74.5l90 52q62 36 91 103.5T740-322q0 27-5 53.5T720-217q-6 16-22 20.5t-31-3.5q-14-8-19-24t0-33q5-16 7.5-31.5T658-320q0-32-9-62t-29-56L388-39q-8 14-24.5 18.5T333-24q-14-8-18.5-24.5T318-79l100-173-68-40Zm290-308q-33 0-56.5-23.5T560-680q0-33 23.5-56.5T640-760q33 0 56.5 23.5T720-680q0 33-23.5 56.5T640-600ZM540-800q-26 0-43-18t-17-42q0-26 18-43t42-17q26 0 43 18t17 42q0 26-18 43t-42 17Z',
        volleyball: 'M864-592 520-791v-87q123 12 216 90.5T864-592ZM270-404v-416q39-23 82-38t89-20v375l-171 99Zm-154 89q-18-38-27-79.5T80-480q0-77 28-147.5T190-754v395l-74 44Zm176 187q-42-20-76-50t-60-68l325-188 171 99-360 207Zm189 48q-23 0-47-2.5T388-91l344-198 74 41q-57 78-142.5 123T481-80Zm364-236L520-503v-197l360 209q0 46-8 90t-27 85Z',
        football: 'M363-121q-47 5-113.5-2.5T148-148q-14-32-23.5-100T120-364l243 243Zm95-16L136-459q17-75 49.5-136.5T261-701q43-43 104.5-74.5T498-823l324 324q-16 74-47 136t-74 105q-45 44-107.5 75.5T458-137Zm-54-211 208-208q11-11 11-28t-11-28q-11-11-28-11t-28 11L348-404q-11 11-11 28t11 28q11 11 28 11t28-11Zm434-246L595-839q48-6 118 2t99 25q18 40 25 103.5t1 114.5Z',
        hockey: 'M80-200v-80q0-17 11.5-28.5T120-320h40v160h-40q-17 0-28.5-11.5T80-200Zm120 40v-160h160l34-78 64 140-34 76q-5 11-15 16.5t-21 5.5H200Zm680-40q0 17-11.5 28.5T840-160h-40v-160h40q17 0 28.5 11.5T880-280v80Zm-120 40H572q-11 0-21-5.5T536-182L293-714q-14-30 4-58t51-28q18 0 33 9.5t23 26.5l76 172 76-172q8-17 22.5-26.5T611-800q33 0 51.5 28t4.5 58L544-446l56 126h160v160Z',
        baseball: 'M167-231q-42-54-64.5-117.5T80-480q0-68 22.5-131.5T167-729q58 45 91 110.5T291-480q0 73-33 138.5T167-231ZM480-80q-72 0-137.5-24T223-174q69-57 108-136.5T370-480q0-90-39-169.5T223-786q54-46 119.5-70T480-880q72 0 137.5 24T737-786q-69 57-108 136.5T590-480q0 90 39 169.5T737-174q-54 46-119.5 70T480-80Zm313-151q-58-45-91-110.5T669-480q0-73 33-138.5T793-729q42 54 64.5 117.5T880-480q0 68-22.5 131.5T793-231Z',
        racing: 'M579-182H96q-5 0-9-4t-4-9q0-47 1.5-82.5T89-341h314q69 0 117.5-49T569-510q0-51-28.5-92.5T464-664l-134-53q54-30 113.5-45.5T567-778q128 0 219 86.5T877-480q0 125-86.5 211.5T579-182ZM102-420q20-71 59-133.5T254-664l180 73q26 11 41 33t15 48q0 38-25.5 64T401-420H102Z',
        tennis: 'M520-378q-97 0-142 11t-77 43L165-188q-11 11-27.5 11T109-188q-12-12-12-28.5t12-28.5l135-135q31-31 42.5-77.5T298-600q0-58 26-114t74-104q91-91 201-103t181 61q72 72 60 182T738-478q-48 48-104 74t-114 26ZM412-494q47 46 127 34t143-75q64-64 76.5-143.5T724-803q-48-48-125.5-36T456-763q-63 63-76.5 142.5T412-494ZM720-40q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113T720-40Z',
        golf: 'M480-320q-117 0-198.5-81.5T200-600q0-117 81.5-198.5T480-880q117 0 198.5 81.5T760-600q0 117-81.5 198.5T480-320Zm-80-280q17 0 28.5-11.5T440-640q0-17-11.5-28.5T400-680q-17 0-28.5 11.5T360-640q0 17 11.5 28.5T400-600Zm160 0q17 0 28.5-11.5T600-640q0-17-11.5-28.5T560-680q-17 0-28.5 11.5T520-640q0 17 11.5 28.5T560-600Zm-80-80q17 0 28.5-11.5T520-720q0-17-11.5-28.5T480-760q-17 0-28.5 11.5T440-720q0 17 11.5 28.5T480-680ZM440-80v-40q0-33-23.5-56.5T360-200h-40q-17 0-28.5-11.5T280-240q0-17 11.5-28.5T320-280h320q17 0 28.5 11.5T680-240q0 17-11.5 28.5T640-200h-40q-33 0-56.5 23.5T520-120v40h-80Z',
        mma: 'm500-480-18 362q-1 16-12.5 27T438-80q-16 0-27.5-11T398-118l-18-322-127-73-14 52 61 107q8 14 3.5 30T285-300q-14 8-30 4t-24-18l-70-121q-4-7-5-15t1-16l43-156 230-132-82-82q-11-11-11.5-27.5T348-892q11-11 28-11t28 11l119 118q14 14 11.5 33.5T515-711l-99 57 48 42 300-245q11-10 26.5-8.5T818-850q9 11 8.5 25T816-800L500-480ZM200-680q-33 0-56.5-23.5T120-760q0-33 23.5-56.5T200-840q33 0 56.5 23.5T280-760q0 33-23.5 56.5T200-680Z',
        boxing: 'M320-120q-17 0-28.5-11.5T280-160v-120h400v120q0 17-11.5 28.5T640-120H320Zm440-520v120q0 3-2 8l-30 152q-3 18-16.5 29T680-320H280q-18 0-31.5-11T232-360l-30-152q-2-5-2-8v-240q0-33 23.5-56.5T280-840h320q33 0 56.5 23.5T680-760v120q0-17 11.5-28.5T720-680q17 0 28.5 11.5T760-640Zm-380 80h120q25 0 42.5-17.5T560-620q0-25-17.5-42.5T500-680H380q-25 0-42.5 17.5T320-620q0 25 17.5 42.5T380-560Z',
        wrestling: 'M227-338v71q0 8-3 15.5t-9 13.5L85-108Q74-97 57-97t-28-11q-11-11-11-28t11-28l118-118-44-118q-7-18-3-41.5t23-42.5l132-132q12-12 26-18t31-6q17 0 31 6t26 18l80 78q27 27 66 42.5t84 15.5v80q-60 0-112-19t-90-57l-28-28-94 94 73 74q5 5 8 12.5t3 15.5v188q0 17-11.5 28.5T319-80q-17 0-28.5-11.5T279-120v-170l-52-48Zm452 38v180q0 17-11.5 28.5T639-80q-17 0-28.5-11.5T599-120v-223q0-8 3-15.5t9-13.5l72-68-24-140q-15 18-33 32t-39 26q-33-2-62.5-14T475-568q45-8 79.5-30.5T611-656l40-64q17-27 47-36.5t59 2.5l178 76q11 5 17.5 14.5T959-642v122q0 17-11.5 28.5T919-480q-17 0-28.5-11.5T879-520v-96l-72-28 102 515q4 19-8.5 34T867-80q-14 0-25.5-8.5T827-111l-64-269-84 80ZM459-620q-33 0-56.5-23.5T379-700q0-33 23.5-56.5T459-780q33 0 56.5 23.5T539-700q0 33-23.5 56.5T459-620Zm200-160q-33 0-56.5-23.5T579-860q0-33 23.5-56.5T659-940q33 0 56.5 23.5T739-860q0 33-23.5 56.5T659-780Z',
        cricket: 'M600-392 488-280q-12 12-28 12t-28-12L92-620q-12-12-12-27t12-27l112-112q12-12 29-12t29 12l338 338q12 12 12 28t-12 28Zm116 284L574-250l56-56 142 142q11 11 11 28t-11 28q-11 11-28 11t-28-11Zm24-492q-58 0-99-41t-41-99q0-58 41-99t99-41q58 0 99 41t41 99q0 58-41 99t-99 41Z'
    };
    function sportIcon(id) { return '<svg width="64" height="64" viewBox="0 -960 960 960" fill="currentColor"><path d="' + (SPORT_ICONS[id] || SPORT_ICONS.soccer) + '"/></svg>'; }

    /* Any club or country, by name: ESPN's own search (the one of its site; no key), Israel's clubs left out */
    var FIND_URL = "https://site.web.api.espn.com/apis/common/v3/search?limit=30&type=team&query=", finds = {};
    function findTeams(q) {
        q = S.fold(q).trim();
        if (finds[q]) return finds[q];
        finds[q] = espnJSON(FIND_URL + encodeURIComponent(q), { timeout: 12000 }).then(function (j) {
            return ((j && j.items) || []).filter(function (x) {
                var sp = sportOf(x.sport), lg = x.league || x.defaultLeagueSlug || "";
                if (x.type !== "team" || !sp || /^isr\./.test(lg) || leftOut(x)) return false;
                // football's clubs from any league (their schedule is one for all); elsewhere the leagues of Sports only (no American colleges)
                return sp.id === "soccer" || sp.all || sp.leagues.some(function (l) { return l[0] === lg; });
            }).map(function (x) {
                var lg = x.league || x.defaultLeagueSlug || "", u = (x.logos && x.logos[0] && x.logos[0].href) || "";
                return { id: String(x.id), name: x.displayName || x.name || "", short: x.shortDisplayName || x.displayName || x.name || "", logo: u, s: x.sport, l: x.sport + "/" + lg, nat: /\/countries\//.test(u) };
            });
        }, function (e) { delete finds[q]; TV.log("sports: search: " + e.message); return []; });
        return finds[q];
    }
    function leagueName(s, slug) {
        var sp = sportOf(s), lg = sp && sp.leagues.filter(function (x) { return x[0] === slug; })[0];
        return lg && !(kind(lg, "x") && lg[1] === slug) ? T(lg[1]) : "";
    }
    function wordStart(text, q) { return (" " + S.fold(text) + " ").indexOf(" " + q) >= 0; }

    var setup = { open: false, step: 0, d: null, sub: {}, nav: null, acts: [], grid: null, tok: 0, chipAt: -1, q: null, keepAt: -1, y: 0 };
    /* (2.4.2) only: the competitions alone (Settings > Sports Competitions), Cancel and Done; every sport there,
       men's and women's */
    function openSetup(only) {
        var r = TV.$("sfav");
        if (!r || setup.open) return;
        evCheck();                                                          // (2.3) its sports listed once known
        setup.el = r; setup.open = true; setup.step = only ? 1 : 0; setup.only = !!only; setup.d = draftOf(); setup.sub = {}; setup.q = null;
        if (only) {
            // nothing chosen yet: what Sports follows now ticked (not the suggestions), so Done alone changes nothing
            var ds = setup.d, none = !chosen();
            if (none) ds.leagues = [];
            SPORTS.forEach(function (sp) {
                if (!shownSport(sp)) return;
                if (ds.sports.indexOf(sp.id) < 0) ds.sports.push(sp.id);
                if (none) sp.leagues.forEach(function (lg) { if (follows(sp, lg)) ds.leagues.push(sp.id + "/" + lg[0]); });
            });
            ds.types = { men: 1, women: 1, friendly: 1 };
        }
        r.classList.add("is-open");
        TV.pushNav(setupScreen);
        drawSetup(true);
    }
    function closeSetup(save) {
        if (save && setup.only) {
            // the sports and kinds of what was ticked
            var dd = setup.d, ty = { men: 0, women: 0, friendly: 0 };
            dd.sports = dd.sports.filter(function (id) { return dd.leagues.some(function (k) { return k.indexOf(id + "/") === 0; }) || dd.teams.some(function (t) { return t.s === id; }); });
            SPORTS.forEach(function (sp) { sp.leagues.forEach(function (lg) { if (dd.leagues.indexOf(sp.id + "/" + lg[0]) < 0) return; if (kind(lg, "w")) ty.women = 1; else ty.men = 1; if (kind(lg, "f")) ty.friendly = 1; }); });
            if (dd.teams.length) ty.men = 1;
            dd.types = ty;
        }
        if (save) TV.setPref("sportsFav", setup.d);
        else if (!fav() && !setup.only) TV.setPref("sportsFav", { skipped: 1 });
        setup.open = false;
        setup.el.classList.remove("is-open");
        TV.popNav(setupScreen);
        if (save) { mine = []; matches = []; zone = -1; if (root) load(true); }
        paint();
    }
    function toggle(list, v) { var i = list.indexOf(v); if (i >= 0) list.splice(i, 1); else list.push(v); return i < 0; }
    function teamIndex(s, id) { var l = setup.d.teams; for (var i = 0; i < l.length; i++) if (l[i].s === s && String(l[i].id) === String(id)) return i; return -1; }
    function stepLeagues() {
        var d = setup.d, out = [];
        SPORTS.forEach(function (sp) {
            if (d.sports.indexOf(sp.id) < 0 || !shownSport(sp)) return;
            sp.leagues.forEach(function (lg) {
                if (kind(lg, "x") || (kind(lg, "w") ? !d.types.women : !d.types.men) || (kind(lg, "f") && !d.types.friendly)) return;
                out.push({ sp: sp, lg: lg, key: sp.id + "/" + lg[0] });
            });
        });
        return out;
    }
    function groupOf(x) { return x.lg[3] ? T(x.sp.label) + " · " + T(x.lg[3]) : T(x.sp.label); }
    /* Typing a search: the screen's letters (tvOS's line of keys) or the TV's own keyboard, results as you type */
    function typed(v) { setup.q = String(v || "").slice(0, 40); setup.keepAt = setup.nav ? setup.nav.index : 0; drawSetup(); }
    function tvKeys() {
        var before = setup.q;
        TV.editText({ value: setup.q || "", onInput: TV.debounce(function (v) { if (setup.open && setup.q !== null) typed(v); }, 350),
            onDone: function (v) { if (setup.open) typed(v); }, onCancel: function () { if (setup.open) typed(before); } });
    }
    var KEYS = "abcdefghijklmnopqrstuvwxyz";
    /* The choice, one screen per step. The list slides (tvOS): the focused line stays near the middle and the title
       goes up with the rest; the chips at the top jump straight to a country, a competition or the search. */
    function drawSetup(first) {
        var r = setup.el, d = setup.d, step = setup.step, tok = ++setup.tok;
        if (first) { setup.chipAt = -1; setup.q = null; setup.keepAt = -1; }
        var searching = setup.q !== null && step > 0;
        var TITLES = [[T("What do you follow?"), T("Your sports and the kind of matches. You can change all this later with ★ Favorites, at the top of Sports.")],
                      [T("Your competitions"), T("Sports shows only these. The ones followed most where you live are already ticked.")],
                      [T("Your clubs"), T("Their matches come first in My Teams, with their next match, even in another competition.")],
                      [T("Your national teams"), T("Their matches come first in My Teams too.")]];
        var FIND = ["", T("Find a competition"), T("Find a club"), T("Find a national team")];
        r.innerHTML = "";
        var inn = el("div", "sfav__in" + (setup.only ? " is-only" : ""));
        r.appendChild(inn);
        var steps = el("div", "sfav__steps");
        [T("Sports"), T("Competitions"), T("Clubs"), T("National Teams")].forEach(function (s, i) {
            steps.appendChild(el("div", "sfav__step" + (i === step ? " is-on" : i < step ? " is-done" : ""), "<b>" + (i < step ? TV.icon("check", 20) : i + 1) + "</b><span>" + esc(s) + "</span>"));
        });
        if (!setup.only) inn.appendChild(steps);
        var frame = el("div", "sfav__grid" + (TV.NATIVE ? " nat-y" : "")), list = el("div", "sfav__list"), foot = el("div", "sfav__foot");
        frame.appendChild(list); inn.appendChild(frame); inn.appendChild(foot);
        list.appendChild(el("h1", "sfav__title", esc(searching ? FIND[step] : TITLES[step][0])));
        if (searching) list.appendChild(el("div", "sfav__field", TV.icon("search", 34) + "<span>" + (setup.q ? esc(setup.q) : "<span class='sfav__ph'>" + esc(step === 1 ? T("A competition, a country") : step === 2 ? T("A club, a city") : T("A country")) + "</span>") + "<i class='caret'></i></span>"));
        else list.appendChild(el("p", "sfav__text", esc(TITLES[step][1])));
        var chipsEl = el("div", "sfav__chips" + (searching ? " sfav__kb" : "")), grid = el("div", "sfav__tiles");
        list.appendChild(chipsEl); list.appendChild(grid);
        setup.grid = grid; setup.list = list; setup.frame = frame; setup.frameH = 0; setup.y = 0; setup.lgTiles = {};
        var tiles = [], acts = [], chipTiles = [], firstOf = {};
        function tile(html, on, run, cls) {
            if (html.indexOf("sfav__sub") >= 0) cls = (cls ? cls + " " : "") + "has-sub";
            var t = el("div", "sfav__tile" + (cls ? " " + cls : "") + (on ? " is-on" : ""), html + "<span class='sfav__check'>" + TV.icon("check", 22) + "</span>");
            grid.appendChild(t); tiles.push(t);
            acts.push(function () { var now = run(); t.classList.toggle("is-on", !!now); TV.sound.select(); });
            return t;
        }
        function head(text) { if (firstOf[text] === undefined) firstOf[text] = tiles.length; grid.appendChild(el("div", "sfav__h", esc(text))); }
        function chip(html, on, run, cls) { var c = el("div", (cls || "chip") + (on ? " is-current" : ""), html); chipsEl.appendChild(c); chipTiles.push(c); tiles.push(c); acts.push(run); return c; }
        function art(u, size) { return "<i class='sfav__logo' style='background-image:" + esc(crestBg(u, size || 120)) + "'></i>"; }
        function name(text) { return "<span class='sfav__name'>" + esc(text) + "</span>"; }
        function sub(text) { return text ? "<span class='sfav__sub'>" + esc(text) + "</span>" : ""; }
        function empty(text) { grid.appendChild(el("div", "sfav__empty", esc(text))); }
        function waiting() { grid.appendChild(el("div", "sfav__empty is-spin", TV.spinner(64))); }
        function leagueTile(x, label) {
            var u = logos[x.key];
            setup.lgTiles[x.key] = tile((u ? art(u, 120) : "<i class='sfav__logo sfav__logo--icon'>" + sportIcon(x.sp.id) + "</i>") + name(T(x.lg[1])) + sub(label), d.leagues.indexOf(x.key) >= 0, function () {
                var on = toggle(d.leagues, x.key);
                // found by the search in a sport or a kind of matches not ticked yet: ticked with it
                if (on) { if (d.sports.indexOf(x.sp.id) < 0) d.sports.push(x.sp.id); if (kind(x.lg, "w")) d.types.women = 1; else d.types.men = 1; if (kind(x.lg, "f")) d.types.friendly = 1; }
                return on;
            });
        }
        function teamTile(t, s, l, nat, label) {
            tile(art(nat ? crest(t, s) : t.logo, 120) + name(shown(t, false)) + sub(label), teamIndex(s, t.id) >= 0, function () {
                var i = teamIndex(s, t.id);
                if (i >= 0) { d.teams.splice(i, 1); return false; }
                d.teams.push({ s: s, l: l, id: t.id, n: t.name, logo: t.logo, nat: nat ? 1 : 0 });
                if (d.sports.indexOf(s) < 0) d.sports.push(s);
                return true;
            });
        }
        function searchChip() { chip(TV.icon("search", 24) + "<span>" + esc(T("Search")) + "</span>", false, function () { TV.sound.select(); setup.q = ""; setup.keepAt = 0; drawSetup(); }, "chip sfav__find"); }
        function relist(fill, keep) { grid.innerHTML = ""; tiles.length = chipTiles.length; acts.length = chipTiles.length; fill(); finish(keep && setup.nav ? Math.min(setup.nav.index, chipTiles.length - 1) : startAt()); }

        if (searching) {
            KEYS.split("").forEach(function (k) { chip(k.toUpperCase(), false, function () { TV.sound.tick(); typed(setup.q + k); }, "sfav__key"); });
            chip(esc(T("Space")), false, function () { if (setup.q && setup.q.slice(-1) !== " ") typed(setup.q + " "); }, "sfav__key is-wide");
            chip("⌫", false, function () { typed(setup.q.slice(0, -1)); }, "sfav__key is-wide");
            chip(TV.icon("keyboard", 30), false, tvKeys, "sfav__key is-wide");
            var q = S.fold(setup.q || "").trim();
            if (q.length < 2) empty(T("Type at least two letters."));
            else if (step === 1) {
                // every competition of every sport: one found in a sport not ticked brings its sport along
                var hits = [];
                SPORTS.filter(shownSport).forEach(function (sp) {
                    sp.leagues.forEach(function (lg) {
                        if (kind(lg, "x")) return;
                        var x = { sp: sp, lg: lg, key: sp.id + "/" + lg[0] }, g = groupOf(x);
                        if (wordStart(T(lg[1]) + " " + lg[1] + " " + g, q)) { x.g = g; hits.push(x); }
                    });
                });
                hits.slice(0, 48).forEach(function (x) { leagueTile(x, x.g); });
                if (!hits.length) empty(T("No results for “{q}”", { q: setup.q }));
            } else {
                waiting();
                // a pause in the typing first: one request for the word, not one per letter
                setTimeout(function () {
                    if (tok !== setup.tok || !setup.open) return;
                    var jobs = [findTeams(setup.q)], sps = step === 3 ? ["soccer", "rugby"].filter(function (s) { return d.sports.indexOf(s) >= 0 || s === "soccer"; }) : [];
                    sps.forEach(function (s) { jobs.push(nationsOf(s).then(null, function () { return []; })); });
                    Promise.all(jobs).then(function (rs) {
                        if (tok !== setup.tok || !setup.open) return;
                        relist(function () {
                            var seen = {}, n = 0;
                            function put(t, s, l, nat, label) { var k = s + ":" + t.id; if (seen[k] || n >= 48) return; seen[k] = 1; n++; teamTile(t, s, l, nat, label); }
                            sps.forEach(function (s, i) { rs[i + 1].forEach(function (t) { if (wordStart(shown(t, true) + " " + t.name, q)) put(t, s, t.l, true, T(sportOf(s).label)); }); });
                            if (step === 2) Object.keys(teamCache).forEach(function (k) {
                                var s2 = k.split("/")[0], slug = k.slice(s2.length + 1), lgName = leagueName(s2, slug);
                                teamCache[k].forEach(function (t) { if (wordStart(t.name, q)) put(t, s2, k, false, T(sportOf(s2).label) + (lgName ? " · " + lgName : "")); });
                            });
                            rs[0].slice().sort(function (x, y) { return (d.sports.indexOf(x.s) < 0) - (d.sports.indexOf(y.s) < 0); }).forEach(function (t) {
                                if (!!t.nat !== (step === 3)) return;
                                var lgName = leagueName(t.s, t.l.split("/")[1]);
                                put(t, t.s, t.l, t.nat, T(sportOf(t.s).label) + (lgName ? " · " + lgName : ""));
                            });
                            if (!n) empty(T("No results for “{q}”", { q: setup.q }));
                        }, true);
                    });
                }, 400);
            }
        } else if (step === 0) {
            head(T("Sports"));
            SPORTS.filter(shownSport).forEach(function (sp) { tile("<i class='sfav__logo sfav__logo--icon'>" + sportIcon(sp.id) + "</i>" + name(T(sp.label)), d.sports.indexOf(sp.id) >= 0, function () { return toggle(d.sports, sp.id); }, "is-small"); });
            head(T("Matches"));
            [["men", T("Men's competitions")], ["women", T("Women's competitions")], ["friendly", T("Friendlies")]].forEach(function (x) {
                tile(name(x[1]), !!d.types[x[0]], function () { d.types[x[0]] = d.types[x[0]] ? 0 : 1; return !!d.types[x[0]]; }, "is-small is-text");
            });
        } else if (step === 1) {
            var all = stepLeagues(), groups = [], last = "";
            searchChip();
            // a chip per country or region, and per sport: straight to its competitions
            all.forEach(function (x) { var g = groupOf(x); if (g !== last) { last = g; groups.push([x.lg[3] ? T(x.lg[3]) : T(x.sp.label), g]); } });
            groups.forEach(function (gp) { chip(esc(gp[0]), false, function () { var at = firstOf[gp[1]]; if (at !== undefined && setup.nav) { TV.sound.tick(); setup.nav.focus(at); } }); });
            last = "";
            all.forEach(function (x) { var g = groupOf(x); if (g !== last) { last = g; head(g); } leagueTile(x, ""); });
            if (!all.length) empty(T("Choose a sport first."));
        } else {
            // Clubs: one competition at a time; national teams: football or rugby, by continent
            var opts = step === 2
                ? stepLeagues().filter(function (x) { return d.leagues.indexOf(x.key) >= 0 && !kind(x.lg, "i") && !kind(x.lg, "f"); }).map(function (x) { return { key: x.key, label: T(x.lg[1]), sp: x.sp.id, slug: x.lg[0] }; })
                : ["soccer", "rugby"].filter(function (s) { return d.sports.indexOf(s) >= 0; }).map(function (s) { return { key: s, label: T(sportOf(s).label), sp: s }; });
            var cur = opts.filter(function (o) { return o.key === setup.sub[step]; })[0] || opts[0];
            if (cur) setup.sub[step] = cur.key;
            searchChip();
            opts.forEach(function (o, i) { chip(esc(o.label), o === cur, function () { if (setup.sub[step] === o.key) return; setup.sub[step] = o.key; setup.chipAt = i + 1; TV.sound.select(); drawSetup(); }); });
            var n = d.teams.filter(function (t) { return step === 2 ? !t.nat : t.nat; }).length;
            if (n) chipsEl.appendChild(el("div", "sfav__count", esc(T("{n} chosen", { n: n }))));
            if (!cur) empty(step === 2 ? T("Choose a competition with clubs first, or search for a club.") : T("Football or rugby, first."));
            else {
                waiting();
                (step === 2 ? teamsOf(cur.sp, cur.slug) : nationsOf(cur.sp)).then(function (list2) {
                    if (tok !== setup.tok || !setup.open) return;
                    relist(function () {
                        var lastG = null;
                        list2.forEach(function (t) {
                            if (step === 3 && t.g !== lastG) { lastG = t.g; if (t.g) head(T(t.g)); }
                            teamTile(t, cur.sp, step === 2 ? cur.key : t.l, step === 3, "");
                        });
                        if (!list2.length) empty(T("The list can't be reached right now."));
                    });
                }, function () { if (tok === setup.tok) relist(function () { empty(T("The list can't be reached right now.")); }); });
            }
        }
        // Back, Later, Next / Done; Back (or ▲ at the top) goes straight to Continue, however long the list
        var btns = [];
        if (!searching) foot.appendChild(el("div", "sfav__hint", esc(T("Back: straight to “{b}”", { b: step < 3 && !setup.only ? T("Continue") : T("Done") }))));
        function btn(html, run, primary) { var b = el("div", "btn" + (primary ? " btn--primary" : ""), html); foot.appendChild(b); btns.push([b, run]); }
        if (searching) btn(esc(T("Back to the list")), function () { setup.q = null; drawSetup(); });
        else if (setup.only) btn(esc(T("Cancel")), function () { closeSetup(false); });
        else if (step > 0) btn(esc(T("Back")), function () { setup.step--; drawSetup(true); });
        else btn(esc(fav() && !fav().skipped ? T("Cancel") : T("Later")), function () { closeSetup(false); });
        if (step < 3 && !setup.only) btn(esc(T("Continue")) + TV.icon("chevron", 26), function () { setup.step++; drawSetup(true); }, true);
        else btn(TV.icon("check", 26) + esc(T("Done")), function () { closeSetup(true); }, true);
        function finish(at) {
            var all2 = tiles.concat(btns.map(function (b) { return b[0]; })), runs = acts.concat(btns.map(function (b) { return b[1]; }));
            if (setup.nav) setup.nav.blur();            // the list arrived after the buttons: one focus only (seen on the M8)
            setup.acts = runs;
            setup.layout = layoutOf(all2);
            setup.nav = new TV.Nav({ onSelect: function (i) { if (runs[i]) runs[i](); }, onFocus: function (i, t) { inView(t, i); }, onKey: moveIn });
            setup.nav.setTiles(all2, Math.max(0, Math.min(at, all2.length - 1)));
            setupScreen.tiles = all2;                   // the mouse of the PC preview (nav.js)
        }
        // typing: the key just pressed; a competition just chosen: its chip; otherwise the first tile
        function startAt() {
            if (searching) return setup.keepAt >= 0 && setup.keepAt < chipTiles.length ? setup.keepAt : 0;
            return setup.chipAt >= 0 ? setup.chipAt : chipTiles.length < tiles.length ? chipTiles.length : 0;
        }
        finish(startAt());
    }
    /* Moving in the choice: rows read once per drawing (the chips, the grid's lines, the buttons), so a press costs no
       layout work (each press measured 100 to 200 ms on the M8 with the screen's own search), and ▼ goes through every
       line of the grid before the buttons. */
    function layoutOf(all) {
        // across, from the side the page starts at (Arabic: the right)
        function mid(r) { return TV.RTL ? global.innerWidth - r.right + r.width / 2 : r.left + r.width / 2; }
        var g = setup.grid, lr = setup.list.getBoundingClientRect(), gl = mid(lr) - lr.width / 2, rows = [], at = [], tops = [], chips = [], cells = [], foot = [], line = null, top = null;
        all.forEach(function (t, i) { var p = t.parentNode; (p === g ? cells : p && p.classList && p.classList.contains("sfav__chips") ? chips : foot).push(i); });
        function edge(list) { if (!list.length) return; rows.push(list.map(function (i) { return { i: i, x: mid(all[i].getBoundingClientRect()) }; })); }
        edge(chips);
        cells.forEach(function (i) {
            var t = all[i];
            if (top === null || Math.abs(t.offsetTop - top) > 20) { line = []; rows.push(line); top = t.offsetTop; }
            line.push({ i: i, x: gl + t.offsetLeft + t.offsetWidth / 2 });
            tops[i] = [t.offsetTop, t.offsetHeight];                         // the sliding list is the tiles' offsetParent
        });
        edge(foot);
        rows.forEach(function (r, ri) { r.forEach(function (p, ci) { at[p.i] = [ri, ci]; }); });
        setup.listH = setup.list.offsetHeight;
        return { rows: rows, at: at, tops: tops, foot: foot };
    }
    function moveIn(code) {
        var K = TV.KEY, n = setup.nav, L = setup.layout, p = L && n && L.at[n.index];
        if (!p) return false;
        var row = L.rows[p[0]];
        if (code === K.LEFT || code === K.RIGHT) {
            var c = p[1] + (code === K.LEFT ? -1 : 1);
            if (c < 0 || c >= row.length) { TV.sound.edge(); return true; }
            n.focus(row[c].i); TV.sound.tick();
            return true;
        }
        if (code === K.UP || code === K.DOWN) {
            var next = L.rows[p[0] + (code === K.UP ? -1 : 1)], x = row[p[1]].x, best = null, go = L.foot && L.foot[L.foot.length - 1];
            // ▲ at the very top: the buttons at the bottom (Continue), not the long way down
            if (!next && code === K.UP && go !== undefined && L.foot.indexOf(n.index) < 0) { n.focus(go); TV.sound.tick(); return true; }
            if (!next) { TV.sound.edge(); return true; }
            next.forEach(function (q) { if (!best || Math.abs(q.x - x) < Math.abs(best.x - x)) best = q; });
            n.focus(best.i); TV.sound.tick();
            return true;
        }
        return false;
    }
    // A competition's logo known only now (the first scores arrive while the choice is open)
    function logoLearned(key, href) {
        var t = setup.open && setup.lgTiles && setup.lgTiles[key], old = t && t.querySelector(".sfav__logo");
        if (!old) return;
        old.className = "sfav__logo";
        old.textContent = "";
        old.style.backgroundImage = crestBg(href, 120);
    }
    function inView(t, i) {
        var row = t.parentNode;
        // the chips (or the keys): the row slides sideways to show the one focused, the list back at its top
        if (row && row.classList && row.classList.contains("sfav__chips")) {
            var x = t.offsetLeft, w = t.offsetWidth, view = row.clientWidth;
            if (x - 60 < row.scrollLeft) row.scrollLeft = Math.max(0, x - 60);
            else if (x + w + 60 > row.scrollLeft + view) row.scrollLeft = x + w + 60 - view;
            slide(0);
            return;
        }
        if (!setup.list || row !== setup.grid) return;
        // where the tile is, measured once (layoutOf): its line near the middle of the frame
        var c = setup.layout && setup.layout.tops[i], top = c ? c[0] : t.offsetTop, h = c ? c[1] : t.offsetHeight;
        var frameH = setup.frameH || (setup.frameH = setup.frame.clientHeight);
        // (2.0) a phone: the list moves only when the tile is out of sight (kept in the middle, the first tile slid the
        // page's title off the top of a phone held sideways)
        if (TV.PORTRAIT) { var at = setup.y || 0; if (top - 20 < at) slide(top - 20); else if (top + h + 20 > at + frameH) slide(top + h + 20 - frameH); return; }
        slide(top + h / 2 - frameH * 0.45);
    }
    function slide(y) {
        if (!setup.list) return;
        var frameH = setup.frameH || (setup.frameH = setup.frame.clientHeight), max = Math.max(0, (setup.listH || 0) - frameH);
        y = Math.round(Math.max(0, Math.min(max, y)));
        if (y === setup.y) return;
        setup.y = y;
        setup.list.style.transform = "translateY(" + (-y) + "px)";
    }
    var setupScreen = {
        key: function (code) {
            if (TV.isBack(code)) {
                // from the list, Back first goes to Continue (Done); pressed again there, it goes back as before
                var L = setup.layout, n = setup.nav, go = L && L.foot && L.foot[L.foot.length - 1];
                if (setup.q === null && n && go !== undefined && L.foot.indexOf(n.index) < 0) { n.focus(go); TV.sound.tick(); return; }
                if (setup.q !== null && setup.step > 0) { setup.q = null; drawSetup(); }
                else if (setup.step > 0) { setup.step--; drawSetup(true); }
                else closeSetup(false);
                return;
            }
            if (setup.nav) setup.nav.key(code);
        },
        ok: function () { if (setup.nav) setup.nav.ok(); },
        focus: function (i) { if (setup.nav) setup.nav.focus(i); },
        // (2.0) the Back button at the top left (js/touch.js): straight back a step, or out (not to Continue first)
        backPress: function () {
            if (setup.q !== null && setup.step > 0) { setup.q = null; drawSetup(); }
            else if (setup.step > 0) { setup.step--; drawSetup(true); }
            else closeSetup(false);
        },
        tiles: null
    };

    /* ---------- the calendar (js/sportscal.js, made again in 2.5) ----------
       A month beside its day; from there, a day shown whole on this page. */
    function isCalDay() { return typeof dayOff === "number" && dayOff !== 0 && dayOff !== 1; }
    function shortDay(t) { try { return new Date(t).toLocaleDateString(TV.locale, { weekday: "short", day: "numeric", month: "short" }); } catch (e) { return TV.dayName(new Date(t)); } }
    function dayKey(t) { var d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
    function openCal() { TV.sportsCal.open(typeof dayOff === "number" ? dayStart(dayOff) : dayStart(dayOff === "next" ? 2 : dayOff === "past" ? -1 : 0)); }
    // "Show Everything in Sports": that day on this page
    function showDay(t) {
        var off = Math.round((t - dayStart(0)) / 86400000);
        if (off !== dayOff) { dayOff = off; matches = []; mine = []; zone = -1; load(true); }
        drawBar();
        paint();
    }
    // where a match is shown, in a few letters: the channel the guide or the broadcaster names, else the network that has it where you live
    function whereShort(m) {
        var w = where[m.id], l = chansOf(m), r;
        if (l.length && !w.guess) return l[0].cname || l[0].name;
        if ((r = exactOf(m)[0])) return r;                    // (3.2)
        if (w && w.net) return w.net;
        if ((r = firstNet(m))) return r.net;
        r = tvOf(m)[0];
        return r || ((r = tvRights(m)) ? r.net : l.length ? l[0].cname || l[0].name : "");
    }

    /* ---------- (2.3) the scores over a video (js/scores.js asks) ----------
       While a video plays full screen: the matches you follow in play, and your teams' matches about to start. One
       request a minute at most: a batch of scoreboards from APL TV's data server (up to 16), a competition of 365Scores,
       or a team's schedule. First today's boards of what you follow, then only those with a match in play or about to
       start (your hot ones and the ones never read take turns). Nothing at all without favourites, nor on a kids profile. */
    var pul = { flip: 0, ids: "", tried: {} }, ovPool = [];
    function pulseOn() { var f = chosen(); return !!f && (f.leagues.length > 0 || f.teams.length > 0) && !(TV.profiles && TV.profiles.isKid()); }
    function followed(m) { return activeKey(m) || isFavMatch(m); }
    // a race weekend's alert: the race and the sprint, not the practice
    function alertable(m) { return !m.ev || m.ev.kind === "duel" || m.ev.kind === "golf" || (m.ev.kind === "race" && /^(Race|Sprint)$/i.test((m.ev.ses[m.sess] || {}).n || "")); }
    function teamGames(from, to) {
        var f = chosen(), out = [];
        (f ? f.teams : []).forEach(function (t) {
            var c = scheds[t.s + ":" + t.id];
            ((c && c.list) || []).forEach(function (m) { if (m.start >= from && m.start < to) out.push(m); });
        });
        return out;
    }
    // fast: (2.5) Stadium Mode (js/stadium.js) waits for a goal over the channel you watch: every 25 s
    function pulse(fast) {
        if (!pulseOn()) { ovPool = []; return Promise.resolve({ live: [], soon: [] }); }
        // whether the data server has its sports: this minute's request
        if (evOk === null || (evOk === false && Date.now() - evAt > 30 * 60000)) return evCheck().then(pulseRead, pulseRead);
        var now = Date.now(), days = espnDaysIn(now - 3 * 3600000, now + 30 * 60000), hotJobs = [], coldJobs = [], f = chosen(), seen = {};
        function sort(c, job) {
            if (!c) { coldJobs.push(job); return; }
            if (now - c.at > (fast ? 24500 : 45000) && c.list.some(function (m) { return followed(m) && (isLive(m) || (m.state === "pre" && m.start - now < 20 * 60000 && now - m.start < 3 * 3600000)); })) {
                // your teams' boards first, then the one read longest ago
                job.mine = c.list.some(function (m) { return isFavMatch(m) && (isLive(m) || m.state === "pre"); }) ? 0 : 1; job.at = c.at;
                hotJobs.push(job);
            }
        }
        function board(sp, lg) {
            var k = sp.id + "/" + (lg ? lg[0] : "all");
            if (!sp || seen[k] || !shownSport(sp)) return;
            seen[k] = 1;
            if (is365(lg)) { var a = nightFrom(), b = dayStart(1); sort(cache[k + "/" + a + "/" + b], { t: "365", run: function () { return range365(sp, lg, a, b); } }); return; }
            days.forEach(function (d) { sort(cache[k + "/" + d], { t: sp.ev ? "ev" : "espn", run: function () { return league(sp, lg, d); } }); });
        }
        SPORTS.forEach(function (sp) {
            if (sp.all) { if (sp.leagues.some(function (lg) { return follows(sp, lg); }) || hasTeams(sp.id)) board(sp, null); return; }
            sp.leagues.forEach(function (lg) { if (follows(sp, lg)) board(sp, lg); });
        });
        evLeagues().forEach(function (x) { board(x.sp, x.lg); });
        teamGames(now - 3 * 3600000, now + 30 * 60000).forEach(function (m) { var sp = sportOf(m.sport); if (sp && !sp.all && m.league) board(sp, m.league); });
        // your teams' next matches (their schedules, read every 3 hours)
        // (one that did not come: again after 15 minutes, not every minute)
        var miss = (f ? f.teams : []).filter(function (t) { var k = t.s + ":" + t.id, c = scheds[k]; return !!scheduleUrl(t) && !(c && (c.p || now - c.at < 3 * 3600000)) && !(now - (pul.tried[k] || 0) < 15 * 60000); });
        hotJobs.sort(function (a, b) { return a.mine - b.mine || a.at - b.at; });
        var order = pul.flip++ % 2 ? [coldJobs, hotJobs] : [hotJobs, coldJobs], jobs = order[0].length ? order[0] : order[1], step = null;
        if (jobs.length) step = jobs[0].t === "365" ? [jobs[0]] : jobs.filter(function (j) { return j.t === jobs[0].t; }).slice(0, 16);
        else if (miss.length) { pul.tried[miss[0].s + ":" + miss[0].id] = now; step = [{ run: function () { return schedule(miss[0]); } }]; }
        return Promise.all((step || []).map(function (j) { return j.run().then(null, function () { return null; }); })).then(pulseRead);
    }
    function pulseRead() {
        var now = Date.now(), days = espnDaysIn(now - 3 * 3600000, now + 30 * 60000), today = nightFrom() + "/" + dayStart(1), seen = {}, live = [], soon = [];
        function look(m) {
            if (seen[m.id] || /CANCEL|POSTPONED/.test(m.status) || !followed(m)) return;
            seen[m.id] = 1;
            if (isLive(m)) live.push(m);
            else if (m.state === "pre" && isFavMatch(m) && alertable(m) && m.start > now - 60000 && m.start - now <= 16 * 60000) soon.push(m);
        }
        Object.keys(cache).forEach(function (k) {
            var tail = k.split("/").slice(2).join("/");
            if (days.indexOf(tail) >= 0 || tail === today) cache[k].list.forEach(look);
        });
        teamGames(now - 3 * 3600000, now + 30 * 60000).forEach(look);
        function byFav(a, b) { return (isFavMatch(b) ? 1 : 0) - (isFavMatch(a) ? 1 : 0) || byTime(a, b); }
        live.sort(byFav); soon.sort(byTime);
        // their channels looked for now (once): OK on a goal plays at once
        ovPool = live.slice(0, 8).concat(soon);
        var ids = ovPool.map(function (m) { return m.id; }).join(",");
        if (ids !== pul.ids) { pul.ids = ids; if (ovPool.some(function (m) { return !where[m.id]; })) findSoon(2000); }
        return { live: live.map(brief), soon: soon.map(brief) };
    }
    // what the corner shows of a match: its names, its score, its minute (Hide Scores: js/scores.js shows no score)
    function brief(m) {
        var two = sides(m), st = statusOf(m), big = evBig(m);
        return { m: m, id: m.id, sport: m.sport, live: isLive(m), start: m.start, fav: isFavMatch(m), st: st.text, ev: big, league: T(m.league[1]),
                 a: big ? m.ev.short : shown(two[0], false), b: big ? evTitle(m) : shown(two[1], false), sa: big ? "" : String(two[0].score || (m.sport === "cricket" ? "" : "0")), sb: big ? "" : String(two[1].score || (m.sport === "cricket" ? "" : "0")),
                 fa: !big && favTeam(two[0], m.sport), fb: !big && favTeam(two[1], m.sport),           // (2.5) your team's side (js/stadium.js: the lights)
                 la: crestBg(big ? logos[m.lkey] || "" : crest(two[0], m.sport), 60), lb: big ? "" : crestBg(crest(two[1], m.sport), 60), line: big ? evLine(m) : "" };
    }
    /* (2.5) js/stadium.js: when each goal of a match really happened (ESPN's page of the match says it to the second):
       [{ t, h: the home side's }], [] for a match or a sport without */
    function goalTimes(m) {
        if (!m || m.src === "365" || m.ev) return Promise.resolve([]);
        return espnJSON(API + m.lkey + "/summary?event=" + encodeURIComponent(eventId(m)), { timeout: 15000 }).then(function (j) {
            var out = [], seen = {};
            [j.keyEvents, j.scoringPlays, j.plays].forEach(function (l) {
                (l || []).forEach(function (e) {
                    var t = e && e.scoringPlay !== false && (e.scoringPlay || l === j.scoringPlays) && Date.parse(e.wallclock || "");
                    if (!t || seen[t]) return;
                    seen[t] = 1;
                    out.push({ t: t, h: !!e.team && String(e.team.id) === String(m.home.id) });
                });
            });
            return out.sort(function (a, b) { return a.t - b.t; });
        }, function () { return []; });
    }
    // the matches in play this channel shows, of those already found in your lists
    function liveOn(ch) {
        var seen = {};
        return ch ? matches.concat(ovPool).filter(function (m) { if (seen[m.id] || !isLive(m)) return false; seen[m.id] = 1; return chansOf(m).some(function (c) { return c.id === ch.id || c.key === ch.key; }); }) : [];
    }
    // js/league.js: the next matches of what you follow, in the three days to come (what Sports has read)
    function coming() {
        var now = Date.now();
        return Object.keys(store).map(function (k) { return store[k]; }).filter(function (m) { return m.state === "pre" && m.start > now && m.start - now < 3 * 86400000 && followed(m); }).sort(function (a, b) { return (isFavMatch(b) ? 1 : 0) - (isFavMatch(a) ? 1 : 0) || byTime(a, b); });
    }
    // js/league.js: a match as its pages show it (its two sides in their order, their names, crests and colours)
    function look2(m) {
        var two = sides(m), cs = colours(two[0], two[1]);
        return { flip: awayFirst(m), names: [shown(two[0], true), shown(two[1], true)], shorts: [shown(two[0], false), shown(two[1], false)], crests: [crestBg(crest(two[0], m.sport), 160), crestBg(crest(two[1], m.sport), 160)],
                 colors: cs, scores: [two[0].score, two[1].score], st: statusOf(m), league: T(m.league[1]), label: names2(m) };
    }
    // a match's channels: the ones found, else looked for now (20 s at most)
    function channelsOf(m) {
        var w = where[m.id];
        if (w && w.n) return Promise.resolve(chansOf(m));
        if (!ovPool.some(function (x) { return x.id === m.id; })) ovPool.push(m);
        return new Promise(function (resolve) {
            var t0 = Date.now();
            findSoon(30);
            (function wait() {
                if ((Date.now() - t0 > 400 && !finding) || Date.now() - t0 > 20000) { resolve(chansOf(m)); return; }
                setTimeout(wait, 300);
            })();
        });
    }

    /* ---------- (2.3) the match behind the banner ----------
       A match you follow (else one of the banner's) live on one of your channels: that channel plays without sound
       behind the banner, as a channel does behind Live TV; Watch on its button, or its page, gives it its sound. It is
       the provider's one connection: never started while another video plays, stopped when you leave Sports. Not in
       Light Mode, on a 1 GB device, on a phone, nor where the sound can't be cut (Samsung's player). */
    var behind = { ch: null, m: null, timer: null, poll: null, off: false };
    function behindOk() { return !TV.SMALL && !TV.LOW_RAM && !TV.PHONE && !TV.PORTRAIT && !!TV.player.canMute && TV.player.canMute() && !!(TV.live && TV.live.playChannel); }
    function behindPick() {
        var h = strips[0];
        if (!visible || behind.off || TV.pref("sportsNoBehind") || !behindOk() || !h || !h.isHero || zone > 0 || sheet.open || (TV.profiles && TV.profiles.isKid())) return null;
        var best = null;
        h.items.forEach(function (m, i) {
            if (!isLive(m) || !chansOf(m).length) return;
            if (!best || (isFavMatch(m) && !isFavMatch(best.m))) best = { m: m, i: i, ch: chansOf(m)[0] };
        });
        return best;
    }
    function behindCheck(ms) {
        clearTimeout(behind.timer);
        behind.timer = setTimeout(function () {
            if (behind.ch) return;
            var b = behindPick();
            // nothing else playing: no channel, no corner, no multiview
            if (!b || TV.player.current() || TV.osd.playing() || (TV.multiview && TV.multiview.isOpen && TV.multiview.isOpen())) return;
            behind.ch = b.ch; behind.m = b.m;
            TV.player.setMuted(true);
            TV.live.playChannel(b.ch, null, null, { quiet: true, onError: function () { behindStop(); return true; } });
            document.body.classList.add("has-sbehind");
            var h = strips[0];
            if (h && h.isHero) { h.index = b.i; h.draw(); }
            TV.log("sports: " + b.ch.name + " behind the banner, without sound (" + names2(b.m) + ")");
            clearInterval(behind.poll);
            behind.poll = setInterval(function () {
                if (!behind.ch) return;
                if (TV.osd.playing() || (TV.multiview && TV.multiview.isOpen && TV.multiview.isOpen())) behindTake();
                else if (!visible) behindStop();
                else if (!TV.player.current()) behindTake();
            }, 1000);
        }, ms || 1200);
    }
    // its sound on: played full screen, or its page opened (it goes on, it is yours now)
    function behindTake(keep) {
        if (!behind.ch) return;
        TV.player.setMuted(false);
        if (keep) return;
        clearInterval(behind.poll);
        behind.ch = null; behind.m = null; behind.off = true;
        document.body.classList.remove("has-sbehind");
        if (strips[0] && strips[0].isHero) strips[0].draw();
    }
    function behindStop() {
        clearTimeout(behind.timer);
        if (!behind.ch) return;
        clearInterval(behind.poll);
        behind.ch = null; behind.m = null;
        document.body.classList.remove("has-sbehind");
        if (TV.live.release) TV.live.release(); else if (!TV.osd.playing()) TV.player.stop();
        TV.player.setMuted(false);
        if (strips[0] && strips[0].isHero) strips[0].draw();
    }
    // Sports' options (the chip at the end of the bar): the same switches as in Settings
    function optionsMenu(at) {
        function sw(label, on, key, flip) { return { label: label, sub: on ? T("On") : T("Off"), check: on, focus: at === key, run: function () { flip(); optionsMenu(key); } }; }
        var items = [
            sw(T("Scores Over the Video"), !!TV.pref("sportsOverlay"), "o", function () { TV.setPref("sportsOverlay", !TV.pref("sportsOverlay")); }),
            sw(T("Reminder Before a Match"), !!TV.pref("sportsAlert"), "a", function () { TV.setPref("sportsAlert", !TV.pref("sportsAlert")); })
        ];
        if (behindOk()) items.push(sw(T("Match Behind the Banner"), !TV.pref("sportsNoBehind"), "b", function () {
            TV.setPref("sportsNoBehind", !TV.pref("sportsNoBehind"));
            if (TV.pref("sportsNoBehind")) behindStop(); else { behind.off = false; behindCheck(300); }
        }));
        items.push({ label: T("Countries First"), sub: ccLine(), icon: "globe", focus: at === "c", run: function () { ccMenu(""); } });          // (2.5.2, #185)
        if (TV.league && TV.league.shown()) items.unshift({ label: TV.league.NAME, sub: T("Predict the scores with your friends"), icon: "friends", focus: at === "l", run: function () { TV.league.open(); } });       // (2.5)
        // (2.4, #141) the Konferenz cards and the button of its matches
        items.push(sw(T("Offer the Konferenz"), confOn(), "k", function () { TV.setPref("sportsConf", !confOn()); if (visible) drawRows(); }));
        items.push(sw(T("Hide Scores"), !!TV.pref("spoilerFree"), "h", function () {
            TV.setPref("spoilerFree", !TV.pref("spoilerFree"));
            document.body.classList.toggle("no-spoil", !!TV.pref("spoilerFree"));
        }));
        TV.menu(T("Options"), items);
    }

    /* ---------- the tab ---------- */
    var view = {
        show: function () {
            document.body.classList.add("in-sports");
            if (!root) build();
            visible = true;
            TV.bg("");
            if (dayStart(0) !== today) { today = dayStart(0); matches = []; }
            if (!matches.length) load(true); else { load(false); drawBar(); paint(); }
            tick();
            /* (2.1.3) Light Mode: not every guide when Sports opens (the provider's and the public ones: 60 to 95 s of work
               on a small Android TV, crash report #123). The start loads them as usual; a match's page asks the helper's
               guide for its own hour (aheadFor) */
            if (TV.epg.loadAll && !TV.SMALL) TV.epg.loadAll();
            behind.off = false;                                                 // (2.3) the match behind the banner, once its channel is found
            behindCheck(2500);
        },
        hide: function () { visible = false; tick(); behindStop(); document.body.classList.remove("in-rows"); document.body.classList.remove("in-sports"); },
        enter: function () {
            if (zone >= strips.length) zone = strips.length - 1;
            paint(true);
            // the first time: your favourites. (2.5.7) not over a question or a channel (on a slow start, "Back to {name}?" then
            // Watch: the choice of the sports covered the channel): the next time then
            if (!fav() && TV.topNav() === TV.shell.screen) openSetup();
        },
        blur: function () { zone = -1; paint(false); },
        pointAt: function (el) {
            /* (2.3) the banner's buttons under the mouse or a finger (its strip has no cards: TV.pointStrips stopped on it
               with an error, and the click did nothing) */
            var h = strips[0];
            if (h && h.isHero && h.root.contains(el)) {
                var at = -1;
                h.nav.tiles.forEach(function (t, i) { if (t.contains(el)) at = i; });
                if (at < 0) return false;
                if (zone !== 0) { zone = 0; paint(true); }
                h.nav.focus(at);
                return true;
            }
            return TV.pointStrips(strips, el, function (i) { if (zone !== i) { zone = i; paint(true); } });   // (2.1) js/ui.js
        },
        key: function (code) {
            var K = TV.KEY;
            if (code === K.UP) { if (zone === -1) return false; zone--; TV.sound.tick(); paint(true); return true; }
            if (code === K.DOWN) { if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(true); } else TV.sound.edge(); return true; }
            if (code === K.LEFT || code === K.RIGHT) {
                if (zone === -1) chipNav.move(code === K.LEFT ? "left" : "right");
                else if (!strips[zone].move(code === K.LEFT ? -1 : 1)) TV.sound.edge();
                return true;
            }
            return false;
        },
        ok: function () {
            if (zone === -1) { chipNav.ok(); return; }
            if (strips[zone] && strips[zone].isHero) { strips[zone].nav.ok(); return; }
            var m = strips[zone] && strips[zone].current();
            if (m) { TV.sound.select(); if (m.conf) confPlay(m); else openMatch(m); }           // (2.4, #141) a Konferenz plays at once
        },
        canHold: function () { return zone >= 0 && !!strips[zone] && !!strips[zone].current(); },
        longOk: function () { var m = strips[zone] && strips[zone].current(); if (m) { if (m.conf) confMenu(m); else matchMenu(m); } }
    };
    TV.epg.onUpdate(function () { if (visible || sheet.open) findSoon(1500); });
    D.onChange(function () { langsCache = null; aliasMemo = {}; if (visible || sheet.open) findSoon(1500); });

    TV.views = TV.views || {};
    TV.views.sports = view;
    TV.sports = { find: findTeams,
                  // (2.6) js/ask.js: a team found by its name, followed as from Sports' own page
                  follow: function (t) { var d = draftOf(); if (!d.teams.some(function (x) { return x.s === t.s && String(x.id) === String(t.id); })) d.teams.push({ s: t.s, l: t.l, id: t.id, n: t.name, logo: t.logo, nat: t.nat ? 1 : 0 }); if (d.sports.indexOf(t.s) < 0) d.sports.push(t.s); TV.setPref("sportsFav", d); mine = []; matches = []; },
                  open: openMatch, matches: function () { return matches; }, where: function (id) { return where[id]; }, channelKey: tvKey,
                  // (2.3) js/scores.js: the matches you follow in play and about to start, their channels; the switch of Settings
                  // (2.4.2) Settings > Sports Competitions: the competitions you follow, how many
                  countries: ccMenu, countriesLine: ccLine,          // (2.5.2, #185)
                  competitions: function () { openSetup(true); }, followed: function () { var f = chosen(); return f ? f.leagues.length : 0; },
                  goalTimes: goalTimes, liveOn: liveOn, look: look2, get: function (id) { return store[id] || null; }, kit: kit, coming: coming, fresh: function () { if (sheet.open) sheet.draw(); },     // (2.5) js/stadium.js, js/league.js
                  // (2.5) js/sportscal.js
                  cal: { json: espnJSON, api: API, table365: table365, zones: tableZones, zoneName: zone365, zoneText: ZONE_TEXT, country: viewerCountry,          // (2.5.2) js/sportstable.js
                         sports: SPORTS, chosen: chosen, follows: follows, shownSport: shownSport, sportOf: sportOf, evCheck: evCheck, teamLeagues: teamLeagues, evLeagues: evLeagues, schedule: schedule, month: month, league: league,
                         range365: range365, is365: is365, teams: teamsOf, known: function () { return Object.keys(store).map(function (k) { return store[k]; }); }, keep: keep, keepSoft: keepSoft, wants: followed, mine: isFavMatch, fav: favTeam, stale: stale, alertable: alertable,
                         twin: function (m, l) { var x = espnTwin(m, [l]); if (x) twinFav[x.id] = 1; return x; }, rank: leagueRank, byTime: byTime, sides: sides, shown: shown, crest: crest, bg: crestBg, logo: function (k) { return logos[k] || ""; },
                         icon: sportIcon, status: statusOf, title: evTitle, big: evBig, label: names2, kit: function (t) { var k = kit(t); return lum(rgbOf(k[0])) < 30 && k[1] ? k[1] : k[0]; }, rgba: rgba, dayStart: dayStart, dayKey: dayKey, days: espnDaysIn, longDay: longDay, dayLabel: dayLabel,
                         chans: chansOf, tv: whereShort, prog: function (m) { var w = where[m.id], x = w && w.n ? w.langs[w.order[0]][0] : null; return x && x.prog; }, menu: matchMenu, setup: openSetup, back: function () { paint(); }, show: showDay, watch: function (m) { var l = chansOf(m); behindTake(); TV.live.play(l[0], l); },
                         find: function (l) { var had = {}, more; calPool.forEach(function (m) { had[m.id] = 1; }); more = l.some(function (m) { return !had[m.id] && m.state !== "post" && m.start < Date.now() + 17 * 86400000; }); calPool = l; if (more) { officialTv(l); findSoon(300); } } },
                  // (3.0) js/matchview.js: Hide Scores: this match's score was asked for (its page's Show the Score too)
                  shown: function (id, yes) { if (yes) revealed[id] = 1; return !!revealed[id]; },
                  pulse: pulse, channels: channelsOf, behindOk: behindOk, behindOff: function () { if (TV.pref("sportsNoBehind")) behindStop(); else { behind.off = false; behindCheck(300); } } };
    /* Development builds: the test bench (other favourites, another country, a tab by name), nothing saved */
    if (TV.DEV) {
        TV.sports.test = function (o) {
            o = o || {};
            if (o.fav !== undefined) testFav = o.fav;
            if (o.cc !== undefined) { testCC = o.cc; rightsMemo = null; videos = {}; videoFound = {}; }
            if (o.reload) { matches = []; mine = []; zone = -1; if (root) { drawBar(); load(true); } }
            return "ok";
        };
        TV.sports.all = function () {
            var out = { sports: [], leagues: [] };
            SPORTS.forEach(function (sp) { out.sports.push(sp.id); sp.leagues.forEach(function (lg) { if (!kind(lg, "x")) out.leagues.push(sp.id + "/" + lg[0]); }); });
            return out;
        };
        // the days' chips, then the sports of the list (one chip for them now): the bench walks through them all
        TV.sports.chips = function () {
            var out = chipDefs.filter(function (d) { return !d.sports; }).map(function (d) { return d.label; });
            if (chipDefs.some(function (d) { return d.sports; })) { out.push(T("All Sports")); SPORTS.forEach(function (sp) { if (count(sp.id) > 0) out.push(T(sp.label)); }); }
            return out;
        };
        TV.sports.chip = function (label) {
            for (var i = 0; i < chipDefs.length; i++) if (!chipDefs[i].sports && chipDefs[i].label === label) { pick(chipDefs[i]); chipNav.focus(i); return "ok"; }
            if (label === T("All Sports")) { chooseSport("all"); return "ok"; }
            for (var j = 0; j < SPORTS.length; j++) if (T(SPORTS[j].label) === label && count(SPORTS[j].id) > 0) { chooseSport(SPORTS[j].id); return "ok"; }
            return "no " + label;
        };
        TV.sports.state = function () {
            return { day: dayOff, sport: sportId, zone: zone, n: matches.length, mine: mine.length, rows: strips.map(function (s) { return s.isHero ? "hero" : s.key + ":" + s.items.length; }),
                     loading: loading, open: sheet.open, tab: sheet.tab, video: sheet.m ? (videoFound[sheet.m.id] ? videoFound[sheet.m.id].channel : null) : null };
        };
        TV.sports.find = function (id) { return store[id] || null; };
        // (2.4, #141) the Konferenz slots and their channels
        TV.sports.confs = function () { return confNow.map(function (sl) { var w = confWhere[sl.id]; return { id: sl.id, n: sl.ms.length, live: sl.ms.filter(isLive).length, chans: confChans(sl).map(function (c) { return c.name + (c.q ? " " + c.q : ""); }), guess: !!(w && w.guess) }; }); };
        TV.sports.confMenu = function (i) { var sl = confNow.filter(function (x) { return confChans(x).length; })[i || 0]; if (sl) confMenu(sl); return sl ? sl.id : "none"; };
        TV.sports.close = function () { if (sheet.open) closeMatch(); TV.sportsCal.close(); return "ok"; };
    }
})(window);
