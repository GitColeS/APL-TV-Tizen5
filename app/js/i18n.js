/* ============================================================
   i18n.js: interface language (same system as APL Launcher).
   The app is written in English; js/lang-fr.js holds the French,
   js/lang-es.js the Spanish, js/lang-pl.js the Polish, js/lang-it.js the
   Italian, js/lang-de.js the German and js/lang-tr.js the Turkish, keyed
   by the English text.
   TV.t("Live TV") -> "TV en direct" in French, "TV na żywo" in Polish.
   "context|Text" tells apart two meanings of one English word.
   The language follows the screen's, unless Settings picks one.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV = global.TV || {};
    // (2.5.1, #184) an update downloaded by itself keeps the languages packed (tools/make-update-pack.js): only the one in use is read
    var TABLES = { fr: "TV_LANG_FR", es: "TV_LANG_ES", pl: "TV_LANG_PL", it: "TV_LANG_IT", pt: "TV_LANG_PT", de: "TV_LANG_DE", tr: "TV_LANG_TR", ar: "TV_LANG_AR", zh: "TV_LANG_ZH" };

    /* (2.1.3, #116) each profile its own language: the profile in use's (js/core.js PER_PREF), else the one of the
       first profile, which every profile had until then. Read before core.js, so from the storage itself. */
    function stored(key) {
        try { var v = JSON.parse(global.localStorage.getItem("apltv." + key) || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
    }
    function saved() {
        var who = null;
        try { who = JSON.parse(global.localStorage.getItem("apltv.profileNow") || "null"); } catch (e) {}
        var mine = who && who !== "main" ? stored("prefs@" + who) : {};
        return Object.prototype.hasOwnProperty.call(mine, "language") ? mine.language : stored("prefs").language;
    }
    /* (2.5.8) Traditional Chinese (Hong Kong and its Cantonese, Taiwan, Macau): the Simplified text of js/lang-zh.js, turned
       into it on the screen by the small table of js/hant.js. For the rest of the app the language is still "zh"
       (its titles, its categories, its channels); TV.hant says which writing, TV.langKey tells the two apart */
    function traditional(l) { return !/hans/.test(l) && /hant|^yue|[-_](tw|hk|mo)\b/.test(l); }
    /* Portuguese of Portugal (and of Angola, Mozambique, Cape Verde…): js/lang-ptpt.js over js/lang-pt.js, which is Brazil's.
       As for Traditional Chinese, the language stays "pt" for the rest of the app; TV.langKey ("pt-pt") tells the two apart */
    /* (3.6) Catalan: js/lang-ca.js over js/lang-es.js, the same way. For the rest of the app the language is "es" (the titles, the
       channels and the public guides of Spain); TV.langKey ("ca") tells the two apart. A text not in Catalan yet is in Spanish */
    function european(l) { return /^pt[-_](pt|ao|mz|cv|gw|st|tl)\b/.test(l); }
    function screenLanguage() {
        var l = String((global.navigator && (global.navigator.language || global.navigator.userLanguage)) || "en").toLowerCase();
        if (/^(zh|yue)\b/.test(l) && traditional(l)) return "zh-hant";
        if (european(l)) return "pt-pt";
        if (/^ca\b/.test(l)) return "ca";
        return l.indexOf("fr") === 0 ? "fr" : l.indexOf("es") === 0 ? "es" : l.indexOf("pl") === 0 ? "pl" : l.indexOf("it") === 0 ? "it" : l.indexOf("pt") === 0 ? "pt" : l.indexOf("de") === 0 ? "de" : l.indexOf("tr") === 0 ? "tr" : l.indexOf("ar") === 0 ? "ar" : l.indexOf("zh") === 0 ? "zh" : "en";
    }

    // the language a choice of Settings gives ("auto", or one APL TV doesn't have: the screen's)
    function langFor(choice) { return choice === "en" || choice === "zh-hant" || choice === "pt-pt" || choice === "ca" || TABLES[choice] ? choice : screenLanguage(); }
    var langKey = langFor(saved()), hant = langKey === "zh-hant", portugal = langKey === "pt-pt", catalan = langKey === "ca", lang = hant ? "zh" : portugal ? "pt" : catalan ? "es" : langKey;
    var toHant = hant && global.TV_HANT ? (function (H) {
        var c = {}, w = {}, i, p = H.w.split("|"), names = [];
        for (i = 0; i + 1 < H.c.length; i += 2) c[H.c.charAt(i)] = H.c.charAt(i + 1);
        for (i = 0; i + 1 < p.length; i += 2) { w[p[i]] = p[i + 1]; names.push(p[i]); }
        names.sort(function (a, b) { return b.length - a.length; });
        var re = new RegExp(names.join("|") + "|[\u3400-\u9fff]", "g");
        return function (s) { return String(s).replace(re, function (m) { return w[m] || c[m] || m; }); };
    })(global.TV_HANT) : function (s) { return s; };
    var hantSaid = {};
    var table = (TABLES[lang] && global[TABLES[lang]]) || {};
    if (portugal || catalan) (function (own) { Object.keys(own).forEach(function (k) { table[k] = own[k]; }); })((portugal ? global.TV_LANG_PTPT : global.TV_LANG_CA) || {});
    /* Arabic (js/rtl.js): a run of the remote's arrows, a web address or a file's name keeps its own order inside the line */
    if (lang === "ar") Object.keys(table).forEach(function (k) { table[k] = String(table[k]).replace(/[◀▶▲▼](?: ?[◀▶▲▼])*|https?:\/\/\S*|\.[a-z][a-z0-9]{1,4}\b|[A-Z]{2}\|/g, "\u2066$&\u2069"); });
    /* French: the space before : ? ! ; » and after « never breaks (a Samsung M8 began a line with ": personne…") */
    if (lang === "fr") Object.keys(table).forEach(function (k) { table[k] = String(table[k]).replace(/ ([:?!;»])/g, " $1").replace(/« /g, "« "); });

    /* (2.0) "Hold OK" means nothing with a mouse or a finger: on a computer it reads "right-click" (js/touch.js opens the
       same menu), on a phone or a tablet "touch and hold" (a Steam Deck keeps "OK": its buttons). Done here, in every
       language, so no text has to be written three times. */
    var HOLD = {
        en: { mouse: [[/(^|· )OK(?=: )/g, "$1Click"], [/Hold OK on /g, "Right-click "], [/hold OK on /g, "right-click "], [/Hold OK/g, "Right-click"], [/hold OK/g, "right-click"], [/with OK held/g, "with a right-click"], [/OK held on it/g, "right-click on it"], [/(^|· )OK held on/g, "$1A right-click on"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Tap"], [/Hold OK on /g, "Touch and hold "], [/hold OK on /g, "touch and hold "], [/Hold OK/g, "Touch and hold"], [/hold OK/g, "touch and hold"], [/with OK held/g, "with a long touch"], [/OK held on it/g, "touch and hold it"], [/(^|· )OK held on/g, "$1A long touch on"]] },
        fr: { mouse: [[/(^|· )OK(?=[   ]:)/g, "$1Clic"], [/(^|· )OK maintenu/g, "$1Clic droit"], [/avec OK maintenu/g, "avec un clic droit"], [/OK maintenu/g, "clic droit"], [/Maintiens OK/g, "Fais un clic droit"], [/maintiens OK/g, "fais un clic droit"]],
              touch: [[/(^|· )OK(?=[   ]:)/g, "$1Toucher"], [/(^|· )OK maintenu/g, "$1Appui long"], [/avec OK maintenu/g, "avec un appui long"], [/OK maintenu/g, "appui long"], [/Maintiens OK/g, "Appuie longuement"], [/maintiens OK/g, "appuie longuement"]] },
        es: { mouse: [[/(^|· )OK(?=: )/g, "$1Clic"], [/(^|· )Mantén OK/g, "$1Clic derecho"], [/Mantén OK/g, "Haz clic derecho"], [/mantén OK/g, "haz clic derecho"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Toca"], [/Mantén OK/g, "Mantén pulsado"], [/mantén OK/g, "mantén pulsado"]] },
        ca: { mouse: [[/(^|· )OK(?=: )/g, "$1Clic"], [/(^|· )Mantén premut OK(?=:)/g, "$1Clic dret"], [/Mantén premut OK/g, "Fes clic dret"], [/mantén premut OK/g, "fes clic dret"], [/mantenint premut OK/g, "amb un clic dret"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Toca"], [/([Mm])antén premut OK/g, "$1antén premut"], [/mantenint premut OK/g, "mantenint premut"]] },
        it: { mouse: [[/(^|· )OK(?=: )/g, "$1Clic"], [/(^|· )Tieni premuto OK/g, "$1Clic destro"], [/Tieni premuto OK/g, "Fai clic destro"], [/tieni premuto OK/g, "fai clic destro"], [/tenendo premuto OK/g, "con un clic destro"], [/Tenere premuto OK/g, "Il clic destro"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Tocca"], [/([Tt])ieni premuto OK/g, "$1ieni premuto"], [/([Tt])en(ere|endo) premuto OK/g, "$1en$2 premuto"]] },
        pt: { mouse: [[/(^|· )OK(?=: )/g, "$1Clique"], [/(^|· )Segure OK(?=:)/g, "$1Botão direito"], [/Segure OK/g, "Clique com o botão direito"], [/segure OK/g, "clique com o botão direito"], [/mantém OK/g, "clica com o botão direito"], [/segurando OK/g, "com o botão direito"], [/Segurar OK/g, "O botão direito"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Toque"], [/Segure OK/g, "Toque e segure"], [/segure OK/g, "toque e segure"], [/mantém OK/g, "toca e mantém"], [/segurando OK/g, "tocando e segurando"], [/Segurar OK/g, "Tocar e segurar"]] },
        "pt-pt": { mouse: [[/(^|· )OK(?=: )/g, "$1Clique"], [/(^|· )Mantenha OK premido(?=:)/g, "$1Botão direito"], [/Mantenha OK premido/g, "Clique com o botão direito"], [/mantenha OK premido/g, "clique com o botão direito"], [/mantendo OK premido/g, "com o botão direito"], [/Manter OK premido/g, "O botão direito"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Toque"], [/Mantenha OK premido/g, "Toque sem soltar"], [/mantenha OK premido/g, "toque sem soltar"], [/mantendo OK premido/g, "tocando sem soltar"], [/Manter OK premido/g, "Tocar sem soltar"]] },
        pl: { mouse: [[/(^|· )OK(?=: )/g, "$1Klik"], [/(^|· )Przytrzymaj OK(?=:)/g, "$1Prawy przycisk"], [/Przytrzymaj na nim OK/g, "Kliknij go prawym przyciskiem"], [/przytrzymaj na nim OK/g, "kliknij go prawym przyciskiem"], [/przytrzymując OK/g, "klikając prawym przyciskiem"], [/Przytrzymanie OK/g, "Kliknięcie prawym przyciskiem"], [/Przytrzymaj OK/g, "Kliknij prawym przyciskiem"], [/przytrzymaj OK/g, "kliknij prawym przyciskiem"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Dotknij"], [/([Pp])rzytrzymaj na nim OK/g, "$1rzytrzymaj go"], [/przytrzymując OK/g, "przytrzymując"], [/Przytrzymanie OK/g, "Przytrzymanie"], [/([Pp])rzytrzymaj OK/g, "$1rzytrzymaj"]] },
        de: { mouse: [[/(^|· )OK(?=: )/g, "$1Klick"], [/(^|· )OK halten(?=:)/g, "$1Rechtsklick"], [/\(OK halten\)/g, "(Rechtsklick)"], [/[Hh]alte OK auf (.+?) gedrückt/g, "Rechtsklick auf $1"], [/halte OK gedrückt/g, "mach einen Rechtsklick"], [/([Mm])it gehaltener OK-Taste/g, "$1it einem Rechtsklick"], [/OK auf einem gedrückt halten/g, "Rechtsklick auf einen"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Tippen"], [/(^|· )OK halten(?=:)/g, "$1Lange tippen"], [/\(OK halten\)/g, "(lange tippen)"], [/[Hh]alte OK auf (.+?) gedrückt/g, function (m, w) { return "Tippe lange auf " + w.replace(/\beinem\b/g, "einen").replace(/\beiner\b/g, "eine"); }], [/halte OK gedrückt/g, "tippe lange"], [/([Mm])it gehaltener OK-Taste/g, "$1it langem Tippen"], [/OK auf einem gedrückt halten/g, "lange auf einen tippen"]] },
        // (2.4) Turkish: "OK'yi / OK'e / OK'a basılı tutun", "…tutarak", "…tutunca"
        tr: { mouse: [[/(^|· )OK(?=: )/g, "$1Tıklama"], [/(^|· )OK'(?:yi|ye|e|a) basılı tutun(?=:)/g, "$1Sağ tıklama"], [/OK'(?:yi|ye|e|a) basılı tutarak/g, "sağ tıklayarak"], [/OK'(?:yi|ye|e|a) basılı tutunca/g, "sağ tıklayınca"], [/OK'(?:yi|ye|e|a) basılı tutun/g, "sağ tıklayın"]],
              touch: [[/(^|· )OK(?=: )/g, "$1Dokunma"], [/(^|· )OK'(?:yi|ye|e|a) basılı tutun(?=:)/g, "$1Uzun dokunma"], [/OK'(?:yi|ye|e|a) basılı tut/g, "basılı tut"]] },
        // Arabic: "اضغط مطوّلًا على OK فوق…", "OK مطوّلًا:"
        ar: { mouse: [[/(^|· )OK(?=: )/g, "$1نقرة"], [/اضغط مطوّلًا على OK/g, "انقر بالزر الأيمن"], [/بالضغط المطوّل على OK/g, "بالنقر بالزر الأيمن"], [/OK مطوّلًا/g, "الزر الأيمن"]],
              touch: [[/(^|· )OK(?=: )/g, "$1لمسة"], [/اضغط مطوّلًا على OK/g, "المس مطوّلًا"], [/بالضغط المطوّل على OK/g, "باللمس المطوّل"], [/OK مطوّلًا/g, "لمسة مطوّلة"]] },
        // (2.5.7, #194) Chinese: "OK：全屏", "长按 OK：选项", "在频道上长按 OK"
        zh: { mouse: [[/(^|· )OK(?=[:：])/g, "$1点击"], [/长按 OK 选择/g, "右键点击"], [/(?:长按|按住) OK/g, "右键点击"]],
              touch: [[/(^|· )OK(?=[:：])/g, "$1点按"], [/长按 OK 选择/g, "长按"], [/(?:长按|按住) OK/g, "长按"]] }
    };
    var holdWay;
    function holdMode() {
        if (holdWay === undefined && TV.PLATFORM) {
            var deck = global.APLDesktop && (global.APLDesktop.deck || global.APLDesktop.steamDeck);
            holdWay = TV.DESKTOP || (TV.WEB && !TV.PHONE) ? (deck ? null : "mouse") : TV.TOUCH ? "touch" : null;
        }
        return holdWay;
    }
    function forHands(s, english) {
        var m = holdMode(), of = HOLD[english ? "en" : portugal ? "pt-pt" : catalan ? "ca" : lang], rules = m && of && of[m];
        if (!rules || s.indexOf("OK") < 0) return s;
        for (var i = 0; i < rules.length; i++) s = s.replace(rules[i][0], rules[i][1]);
        return s;
    }
    TV.forHands = forHands;

    function t(text, vars) {
        var known = Object.prototype.hasOwnProperty.call(table, text);
        var s = known ? table[text] : String(text).replace(/^[a-z]+\|/, "");
        if (typeof s === "string" && s.indexOf("OK") >= 0) s = forHands(s, !known);         // (a text not translated yet: its English)
        if (hant && known) s = hantSaid[text] || (hantSaid[text] = toHant(s));               // (before the names put in it: a channel keeps its own)
        if (vars) {
            s = String(s).replace(/\{(\w+)\}/g, function (m, k) {
                return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
            });
        }
        return s;
    }

    TV.t = t;
    TV.lang = lang;
    TV.langKey = langKey;
    TV.hant = hant;
    TV.toHant = toHant;
    TV.langFor = langFor;          // (2.1.3) js/app.js: a profile chosen at the start in another language starts again in it
    TV.locale = lang === "fr" ? "fr-FR" : lang === "es" ? (catalan ? "ca-ES" : "es-ES") : lang === "pl" ? "pl-PL" : lang === "it" ? "it-IT" : lang === "pt" ? (portugal ? "pt-PT" : "pt-BR") : lang === "de" ? "de-DE" : lang === "tr" ? "tr-TR" : lang === "ar" ? "ar-EG-u-nu-latn" : hant ? (/^(yue|zh)\b.*[-_](hk|mo)\b|^yue/i.test(String(global.navigator && global.navigator.language || "")) || !/[-_]tw\b/i.test(String(global.navigator && global.navigator.language || "")) ? "zh-HK" : "zh-TW") : lang === "zh" ? "zh-CN" : "en-US";
    /* (3.1, crash report 413) The language as TMDB and APL TV's server are asked for it: without the "Latin digits" of Arabic,
       which the server refused (400). Every Arabic screen then took it for down, and did all of its work itself */
    TV.askLocale = catalan ? "es-ES" : TV.locale.replace(/-u-.*$/, "");          // (3.6) few titles are in Catalan there
    try { document.documentElement.lang = hant ? "zh-Hant" : portugal ? "pt-PT" : catalan ? "ca" : lang; } catch (e) {}
})(window);
