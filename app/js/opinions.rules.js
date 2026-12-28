/* ============================================================
   opinions.rules.js: (3.0) what people say about a film or an episode:
   which of the posts found on Trakt, Bluesky, Mastodon and TMDB are
   shown, and in what order. No page and no network here: js/opinions.js
   asks and draws, tools/opinions-check.js tries it on real posts.

   A post is shown when a person wrote it (no bot, no website's headline,
   no recap to click on, no list), about this very episode or film, with
   something to say. A series called "You" or "Dark": the title right next
   to the episode's number, or nothing. Better no card than a wrong one.

   w, what is spoken of: { kind: "tv"|"movie", titles: [its own, yours],
   year, s, e, epName, air: "2025-01-31", people: [actors, characters,
   director], last: true for a season's last episode }.
   A post, once read: { src, id, by, text, at, likes, lang, rate (0 to 10),
   spoil, url }. ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV = global.TV || {};

    /* ---------- words ---------- */
    function fold(s) {
        s = String(s || "").toLowerCase();
        if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return s.replace(/\u00df/g, "ss").replace(/\u0131/g, "i").replace(/\u0142/g, "l").replace(/[\u2018\u2019\u02bc`']/g, "").replace(/&/g, " and ")
                .replace(/[\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u3000-\u303f\uff00-\uff0f\ufe0f]/g, " ").replace(/\s+/g, " ").trim();
    }
    function rx(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    // words of Chinese or Japanese have no spaces: two signs count as one
    function countWords(s) {
        var far = (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) || []).length;
        var l = s.replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, " ").split(/\s+/).filter(function (x) { return /[a-z\u00c0-\uffef]/i.test(x) && !/^[\ud800-\udfff\ufe0f\u200d\u2000-\u2bff]+$/.test(x); });
        return { n: l.length + Math.floor(far / 2), long: l.join("").length + far * 3 };
    }

    /* ---------- an episode's number, as people write it ----------
       S02E03, s2 e3, 2x03, season 2 episode 3, saison 2 épisode 3, Staffel 2 Folge 3, 第2季第3集... Read on the folded text
       (no accents, lower case). Each one found: { s, e, at, len } (s 0: the season is not said) */
    var SEASON = "(?:season|series|saison|temporada|temp|staffel|stagione|sezon|seizoen|sasong)", EPISODE = "(?:episode|ep|epi|eps|episodio|episodios|folge|odcinek|bolum|aflevering|avsnitt|capitulo|cap)";
    function codes(f) {
        var out = [], m, i, list = [
            [/\bs ?(\d{1,2}) ?(?:e|ep|episode) ?(\d{1,3})\b/g, 1, 2], [/\b(\d{1,2})x(\d{2,3})\b/g, 1, 2], [/\bt(\d{1,2}) ?(?:e|ep|x) ?(\d{1,3})\b/g, 1, 2],
            [new RegExp("\\b" + SEASON + " ?(\\d{1,2})(?: ?(?:of|de|x|and))? ?" + EPISODE + " ?(\\d{1,3})\\b", "g"), 1, 2],
            [new RegExp("\\b" + EPISODE + " ?(\\d{1,3}) ?(?:of|de la|de|da|do|del|della|der|von|van)? ?(?:" + SEASON + ") ?(\\d{1,2})\\b", "g"), 2, 1],
            [new RegExp("\\b" + EPISODE + " ?(\\d{1,3}) (?:of|in|de|da) s ?(\\d{1,2})\\b", "g"), 2, 1],
            [new RegExp("\\b(\\d{1,2})(?:a|e|eme|\\.)? " + SEASON + " (\\d{1,3})(?:o|e|eme|\\.)? " + EPISODE + "\\b", "g"), 1, 2],
            [/\u7b2c?(\d{1,2})\u5b63 ?\u7b2c?(\d{1,3})[\u96c6\u8bdd\u8a71]/g, 1, 2]
        ];
        for (i = 0; i < list.length; i++) while ((m = list[i][0].exec(f))) out.push({ s: +m[list[i][1]], e: +m[list[i][2]], at: m.index, len: m[0].length });
        // "episode 4" alone, not already part of one above
        var one = new RegExp("\\b" + EPISODE + " ?(\\d{1,3})\\b", "g");
        while ((m = one.exec(f))) { for (i = 0; i < out.length; i++) if (m.index >= out[i].at - 1 && m.index < out[i].at + out[i].len) break; if (i === out.length) out.push({ s: 0, e: +m[1], at: m.index, len: m[0].length }); }
        return out;
    }

    /* ---------- the title ---------- */
    // titles that are everyday words: seen in a post, they prove nothing by themselves
    var COMMON = /^(you|dark|lost|friends|house|suits|heroes|silo|from|the office|the boys|the crown|the bear|the pitt|the wire|the good place|the leftovers|girls|power|empire|revenge|scandal|bones|castle|monk|ghosts|pose|evil|shrinking|hacks|reacher|industry|top boy|invincible|the morning show|the diplomat|the agency|the gentlemen|the penguin|fallout|foundation|see|invasion|servant|defending jacob|bodyguard|vigil|line of duty|elite|control z|the rain|the society|the circle|community|scrubs|weeds|damages|rescue me|the americans|the bridge|the killing|the following|the mentalist|the path|the act|sinner|the sinner|safe|stay close|obsession|behind her eyes|clickbait|maid|beef|baby reindeer|adolescence|ripley|mother|it|up|her|us|soul|inside out|arrival|gravity|speed|heat|alien|aliens|brave|frozen|cars|split|glass|drive|room|joker|parasite|whiplash|gladiator|avatar|the room|the game|the help|the hunt|the father|the substance|companion|sinners|weapons|warfare|the house|home|flow|tenet|network|rocky|seven|big|saw|contact|signs|unbreakable|the village|the mist|the ring|the thing|the fly|crash|babel|traffic|closer|doubt|precious|the artist|once|begin again|inception|severance|succession|mindhunter|ozark|narcos|the last dance|normal people|fleabag|task|paradise|alone|survivor|the voice|the bachelor|shameless|supernatural|charmed|roots|taken|hostages|believe|awake|touch|flashforward|the event|the 100|the oc)$/;
    var ARTICLE = /^(the|a|an|le|la|les|el|los|las|der|die|das|il|lo|i|gli|o|os|as|un|une|uma|um) /;
    /* { f: folded, tag: "thelastofus", tags: with and without its article, weak: next to the episode's number or it proves
       nothing, word: a film whose name can be a plain word ("the inception of the MCU") } */
    function titleKeys(titles) {
        var seen = {}, out = [];
        (titles || []).forEach(function (t) {
            var f = fold(t), bare = f.replace(ARTICLE, "");
            if (!f || seen[f]) return;
            seen[f] = 1;
            var tag = f.replace(/ /g, ""), two = bare.replace(/ /g, "");
            var far = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/.test(f), one = bare.indexOf(" ") < 0;
            out.push({ f: f, bare: bare, far: far, tag: tag, tags: tag === two || two.length < 6 ? [tag] : [tag, two],
                       weak: far ? f.length < 3 : f.length < 5 || (COMMON.test(f) && tag.length < 9), small: one && f.length < 7, word: far ? f.length < 3 : one || COMMON.test(f) });
        });
        return out;
    }
    // can this title be asked as a hashtag at all? ("#You", "#Dark": anything but the series)
    function tagOf(keys) { for (var i = 0; i < keys.length; i++) if (keys[i].tag.length >= 5 && /^[a-z0-9]+$/.test(keys[i].tag)) return keys[i].tag; return ""; }
    function tagsIn(text) { return (String(text).match(/#[^\s#.,;:!?()"'\u2019]+/g) || []).map(function (x) { return fold(x.slice(1)).replace(/ /g, ""); }); }

    /* ---------- who and what is left out ---------- */
    var BOT = /(^|[^a-z])(bots?|quotes?|hourly|every ?hour|news|noticias|nieuws|feed|rss|recaps?|podcasts?|pod|radio|trailers?|torrents?|releases?|alerts?|digest|deals|promo)([^a-z]|$)|bot\d*$|quotes?$|^hourly|news\d*$|podcast|podquote|recaps$|\.web\.brid\.gy|awakari|tvshowtime|release/;
    function botName(handle, name) { var h = String(handle || "").toLowerCase(), n = h.split(/[.@]/)[0]; return /\.web\.brid\.gy|awakari/.test(h) || BOT.test(n) || BOT.test(String(name || "").toLowerCase()); }
    var AUTO = /#(nowplaying|nowwatching|lastfourwatched|letterboxd\w*|plex|trakt|tvtime|filtertohide|story|ad|sponsored|giveaway|podcast\w*|recap|review|kicktimeout|playlist|fanfic\w*|ao3)\b|\bnow watching\b|\bnow playing\b|^i just watched .{3,80}\(s\d+e\d+\)|\bvia (@?trakt|plex|tv ?time)\b|\brot ?-?13\b|\(part \d+\)|\bgreen ?screen\b|\bgif ?sets?\b|\bscreen ?caps?\b|without context|sem contexto|sin contexto|sans contexte|out of context/i;
    var PROMO = /\brecaps?\b|\breview:|\bfull review\b|\breview (is )?(up|live|out)\b|\bpod(cast)?s?\b|\bnew (episode|video|post|blog|article)\b|\bbreakdown\b|\bending explained\b|\bexplained!*$|\bout now\b|\blink in (the )?bio\b|\blisten (on|to us|now)\b|\bsubscribe\b|\bgoing live\b|\bgiveaway\b|\bavailable now\b|\bwatch (it )?(here|online|free)\b|\bstream(ing)? (it )?(free|online|here|now)\b|\bnewsletter\b|\bcheck out (my|our|the)\b|\bcommissions?\b|\bpreorder\b|\bdiscount\b|\bpromo\b|\bt-?shirts?\b|\bmerch\b|\bjoin us\b|\btune in\b|\brejoignez\b|\bescucha\b|\bheute neu\b|\bnuevo avance\b|\bepisode guide\b|\brss\b|\bbreaking news\b|^breaking\b/i;
    var RELEASE = /\b(2160p|1080[pi]|720p|480p|web-?dl|web-?rip|bdrip|blu-?ray rip|hdtv|x26[45]|h\.? ?26[45]|hevc|torrents?|magnet:|telegram|full movie|download)\b/i;
    /* Rude, sexual or hateful words, and politics: a screen in a living room, and an app in the stores. Whole words of the
       folded text, in the languages most written there. A post with one is left out, whoever wrote it */
    var RUDE = new RegExp("(^| )(" + [
        "f+u+c+k+\\w*|motherfuck\\w*|wtf|stfu|sh[i1]t+\\w*|bullshit|bitch\\w*|asshole\\w*|dumbass|jackass|cunt\\w*|dick|dicks|dickhead\\w*|cock|cocks|pussy|whore\\w*|slut\\w*|wank\\w*|twat\\w*|prick|retard\\w*|faggot\\w*|fags|nigg\\w*|tranny|kike|spic|chink|rape\\w*|rapist|porn\\w*|nudes?|naked|boobs?|tits?|titties|horny|cum|blowjob\\w*|handjob\\w*|dildo\\w*|milf|onlyfans|nsfw|sexy|kys|kill yourself|gooning",
        "putain|pute|putes|merde|connard\\w*|connasse|conne?s?|encul\\w*|salope?s?|salaud|couille\\w*|nique\\w*|ntm|fdp|pede|bordel|chiant\\w*|branl\\w*|batard\\w*",
        "puta|puto|putas|putos|putada|mierda|joder|jodid\\w*|cabron\\w*|cono|gilipollas|pendej\\w*|verga|polla|chinga\\w*|culero|marica\\w*|maricon\\w*|hostia|hijueputa|hdp|follar\\w*",
        "porra|caralho|krl|crl|foda\\w*|fode\\w*|fudid\\w*|buceta|merda|cu|viado|arrombad\\w*|pqp|vsf|fdp|desgrac\\w*|piranha|bosta|cacete",
        "cazzo|cazz\\w*|stronz\\w*|vaffanculo|puttan\\w*|minchia|coglion\\w*|figa|frocio|bastard[oi]|incul\\w*",
        "scheiss\\w*|scheiz\\w*|arschloch\\w*|arsch|fick\\w*|gefickt|fotze\\w*|hurensohn\\w*|hure|nutte\\w*|wichs\\w*|schwuchtel|schlampe|missgeburt",
        "kurwa|kurwy|chuj\\w*|pierdol\\w*|jeban\\w*|spierdal\\w*|skurwysyn\\w*|gowno|pizda|cipa|zajebi\\w*|wkurw\\w*",
        "siktir\\w*|amk|amina|orospu\\w*|yarrak|sikeyim|sikti\\w*|serefsiz",
        "trump\\w*|maga|biden|musk|putin|netanyahu|gaza|israel\\w*|zionis\\w*|republicans?|democrats?|gop|this administration|macron|le pen|bolsonar\\w*|lula|milei|erdogan|afd|kamala|hamas|fascis\\w*"
    ].join("|") + ")(?= |$)");
    var RUDE_FAR = /\u6027\u4ea4|\u8272\u60c5|\u50bb\u903c|\u64cd\u4f60|\u4ed6\u5988\u7684|\u5988\u7684|\u0643\u0633 \u0627|\u0634\u0631\u0645\u0648\u0637|\u0639\u0627\u0647\u0631|\u0425\u0443\u0439|\u0431\u043b\u044f|\u0441\u0443\u043a\u0430/i;
    // f*ck, s**t: the same word
    function rude(text) { var t = String(text || ""); return RUDE.test(fold(t)) || RUDE_FAR.test(t) || /\b(f[*@#]+c?k|f\*+|sh?[*@#]+t|b[*@#]+t?ch)/i.test(t); }
    var ADULT = /^(porn|sexual|nudity|sexual-figurative|nsfw|adult|graphic-media|gore|spam|!hide|!warn|hate|intolerant|rude|threat|self-harm)$/;

    /* ---------- a text made fit to read ---------- */
    function noTags(html) {
        return String(html || "").replace(/<\/(p|div|li)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#0?39;|&apos;/g, "'")
            .replace(/&#(\d+);/g, function (m, n) { return +n > 31 && +n < 65536 ? String.fromCharCode(+n) : ""; }).replace(/&amp;/g, "&");
    }
    // Trakt's and TMDB's comments come with Markdown's marks; inline: a part between [spoiler] and [/spoiler]
    function plain(s) {
        return String(s || "").replace(/\r/g, "").replace(/\[\/?spoilers?\]/gi, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\]\([^)\s]*\)?/g, " ").replace(/https?:\/\/\S+|\bwww\.\S+/g, "").replace(/<[^>]*>/g, "")
            .replace(/(^|\n) *(#{1,6}|>+) +/g, "$1").replace(/\*\*\*?|__/g, "").replace(/(^|[\s("])[*_]([^*_\n]+)[*_](?=[\s.,;:!?)"]|$)/g, "$1$2").replace(/\\([*_~])/g, "$1")
            .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    // a social post: the hashtags at its end say nothing to read, those inside a sentence are words of it
    // (w: "Severance S02E03: " at its start is said by the page already)
    function tidy(s, w) {
        var t = String(s || "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
        // the hashtags at the end go, except the one that ends the sentence ("episode 3 of #Severance")
        t = t.replace(/(\s*#[^\s#]+)+\s*$/, function (m, a, at) { return !at ? m : /\s(?:of|in|on|the|for|with|to|watching|and|de|du|des|la|le|les|l'|sur|dans|del|di|da|do|von|der|die|das|en|el|et|e|y|und|i|w|z|ve)$/i.test(t.slice(0, at)) ? m.match(/\s*#[^\s#]+/)[0] : ""; });
        t = t.replace(/#([^\s#.,;:!?]+)/g, "$1").trim();
        if (w && w.kind === "tv") (w.titles || []).forEach(function (n) {
            var rest = t.replace(new RegExp("^[\\s\\[(\"\\u201c\\ud83c-\\udfff]*" + rx(n) + "[\"\\u201d]?[\\s,:\\u2012-\\u2015-]*(s ?\\d+ ?e ?\\d+|\\d+x\\d+|season \\d+,? episode \\d+)[\\s\\])\"\\u201d.,:\\u2012-\\u2015-]*(?=[^\\s])", "i"), "");
            if (rest !== t && countWords(rest).long > 9) t = rest;
        });
        return t;
    }

    /* ---------- the language it is written in ----------
       Bluesky's and Trakt's own word for it is often wrong ("en" for a Portuguese post): the small words tell */
    var SMALL = {
        en: "the and is was this that with for not but you have just are they what so of it in to my we about",
        fr: "le la les des une est et que qui pas pour dans sur mais avec ce cette je tu il elle on nous vous du au plus trop c d j l qu",
        es: "el la los las una es y que no por para con pero esta este como mas muy del al lo se me mi un en ha",
        pt: "o a os as uma um e que nao por para com mas esta esse isso como mais muito do da no na se eu foi ta pra",
        it: "il lo la gli una un e che non per con ma questa questo come piu molto del della di ho mi sono si nel",
        de: "der die das und ist nicht ein eine mit fur auf aber ich du es wir war so zu den dem im von auch noch",
        pl: "i w na nie to jest sie z ze do ale jak co tak po jestem byl byla tylko juz ten ta tego",
        tr: "bir ve bu cok da de ne icin ama gibi daha ben sen mi en kadar var yok olan diye",
        id: "yang di dan ini itu tidak aku dengan untuk ada juga sih nya banget gak tapi kalau sama",
        nl: "de het een en is niet van ik dat met op voor maar wat zijn was er ook nog"
    }, smallSets = null;
    function langOf(text, said) {
        var t = String(text || ""), k, best = "", top = 0, second = 0, n;
        if (/[\u3040-\u30ff]/.test(t)) return "ja";
        if (/[\uac00-\ud7af]/.test(t)) return "ko";
        if ((t.match(/[\u3400-\u9fff]/g) || []).length > 2) return "zh";
        if ((t.match(/[\u0600-\u06ff]/g) || []).length > 5) return "ar";
        if ((t.match(/[\u0400-\u04ff]/g) || []).length > 5) return "ru";
        if ((t.match(/[\u0370-\u03ff]/g) || []).length > 5) return "el";
        if ((t.match(/[\u0590-\u05ff]/g) || []).length > 5) return "he";
        if (!smallSets) { smallSets = {}; for (k in SMALL) { smallSets[k] = {}; SMALL[k].split(" ").forEach(function (x) { smallSets[k][x] = 1; }); } }
        var words = fold(t).split(" "), claim = String(said || "").slice(0, 2).toLowerCase();
        for (k in smallSets) { n = 0; for (var i = 0; i < words.length; i++) if (smallSets[k][words[i]]) n++; if (k === claim) n += 0.6; if (n > top) { second = top; top = n; best = k; } else if (n > second) second = n; }
        if (top >= 2 && top > second) return best;
        return claim || (top >= 1 ? best : "");
    }

    /* ---------- does it give away what comes later? ----------
       A finished episode's own story is no secret any more: only what is after it. "We need episode 4 NOW" gives nothing away */
    var WISH = /(need|needs|want|wants|wait(?! (?:until|till|til) (?:you|u|they)\b)|waiting|ready|bring|give me|hurry|excited|hope|hoping|when is|where is|on to|onto|besoin|hate de|vivement|attendre|attends|quiero|necesito|esperar|espero|quero|preciso|esperando|voglio|aspett\w*|warten|brauche|freue\w*|czekam|bekli\w*)( \w+){0,5}? ((season|episode|ep|saison|episodio|temporada|staffel|folge|stagione|sezon|odcinek|bolum|s) ?\d+|(next|prochain|prochaine|proximo|proxima|nachste|nachsten|prossim[oa]) \w+|(the )?finale)/g;
    var LATER = /\b(later (on )?(in|this) (the )?(season|series|show)|(next|following|later|future) (episodes?|seasons?)|(season|series) finale|final (episode|season)|finale|last episode|(series|show)s? end(s|ing)?|end of the (season|series|show)|the sequels?|(read|reading) the (books?|manga|comics?|novels?)|in the (books?|manga|comics?|novels?|games?)|book readers?|episodes? suivants?|saison suivante|fin de (la )?saison|dernier episode|derniere saison|dans les livres|proximos? (episodios?|capitulos?)|ultimo (episodio|capitulo)|final de (la )?temporada|ultima temporada|en los libros|nos livros|nachsten? (folgen?|staffel)|letzten? (folge|staffel)|staffelfinale|in den buchern|prossim[ie] (episodi|puntate|stagione)|ultim[oa] (episodio|puntata|stagione)|nei libri|spoilers? (for|from|of|about) (the )?(rest|next|later|future|end))\b/;
    function givesAway(text, w) {
        var f = fold(text).replace(WISH, " "), i, m;
        if (w.kind !== "tv") return /\b(in the (sequels?|next (movie|film|one)|second (movie|film)|third (movie|film))|part (2|3|two|three)|dans la suite)\b/.test(f);
        var cs = codes(f);
        for (i = 0; i < cs.length; i++) if (cs[i].s ? cs[i].s > w.s || (cs[i].s === w.s && cs[i].e > w.e) : cs[i].e > w.e) return true;
        var sr = new RegExp("\\b(?:" + SEASON + "|s) ?(\\d{1,2})\\b", "g");
        while ((m = sr.exec(f))) if (+m[1] > w.s && +m[1] < 60) return true;
        // ("better than the season 1 finale", said of season 2: seen long ago)
        f = f.replace(/\b(?:season|saison|temporada|staffel|stagione|sezon) ?(\d{1,2}) ?(finale|ending|final)\b/g, function (m0, n) { return +n < w.s ? " " : m0; });
        if (LATER.test(f)) return !(w.last && !/\b(next|later|future|following|books?|manga|comics?|novels?|games?|suivant\w*|proxim\w*|nachst\w*|prossim\w*|livres|libros|livros|libri|buchern)\b/.test(f));
        return false;
    }

    /* ---------- a social post: this title, this episode, a person's words? ----------
       "" when it is kept, else why not (said by tools/opinions-check.js) */
    var FILM = /\b(movies?|films?|cinema|pelicula|peli|filme|kino|kinofilm|rewatch\w*|watched|watching|regard\w*|revu|vu|visto|vista|viendo|assisti\w*|guardat\w*|gesehen|geschaut|schaue|obejrz\w*|ogladam|izled\w*)\b/;
    var FEEL = /\b(lov(e|ed|ing)|like[ds]?|hate[ds]?|best|worst|good|great|bad|boring|bored|cried|crying|cry|sobbing|tears|masterpiece|amazing|incredible|brilliant|beautiful|perfect|stunning|fantastic|awesome|excellent|terrible|awful|mid|overrated|underrated|favou?rites?|enjoyed|emotional|scary|funny|laughed|goosebumps|chills|wow|omg|holy|still think\w*|never gets old|holds up|mind ?blow\w*|disappoint\w*|adore\w*|aime|adore|genial|incroyable|chef d ?oeuvre|chef ?doeuvre|magnifique|pleure|nul|ennuyeux|encanta\w*|increible|obra maestra|llor\w*|mejor|peor|bueno|buena|malo|incrivel|obra prima|chorei|chorando|melhor|pior|amei|amo|bellissim\w*|capolavoro|stupend\w*|splendid\w*|brutt\w*|piant\w*|migliore|grossartig|toll|genial|meisterwerk|geweint|langweilig|beste[rns]?|schlecht\w*|liebe|arcydzielo|swietn\w*|najlepsz\w*|plaka\w*|nudn\w*|harika|muhtesem|guzel|agladim|mukemmel|sikici|berbat)\b/;
    // the words one by one, with what folding takes away: a capital, a sentence ending there
    function tokens(raw) {
        var out = [];
        raw.split(/\s+/).forEach(function (chunk) {
            var parts = fold(chunk).split(" "), as = chunk.replace(/['\u2019`]/g, "").split(/[^A-Za-z0-9\u00c0-\u024f]+/).filter(Boolean);
            parts.forEach(function (x, i) { if (x) out.push({ f: x, cap: /^[A-Z\u00c0-\u00de]/.test(as[i] || ""), stop: i === parts.length - 1 && /[.!?:;,"\u201d\u00bb)\]\u2026-]$/.test(chunk) }); });
        });
        return out;
    }
    var BEFORE = /^(i|watching|watched|finished|just|started|and|rewatching|rewatched|regarde|vu|viendo|vi|visto|vendo|assistindo|gesehen|guardando|ma|mais|but|so|omg|wow)$/, OF = /^(of|de|from|da|do|di|von|van|du)$/;
    /* An everyday word is the title when the number comes right after it ("Dark S01E01") and it is not the end of a longer
       one ("Tulsa King S04E10" for a series called "King"), or right before it ("S01E01 of Dark") */
    function beside(k, cs, f, raw) {
        var l = tokens(raw), t = k.f.split(" "), low = !/[A-Z]/.test(raw.replace(/\bS\d+ ?E\d+/g, "")), j, i;
        function is(at) { for (i = 0; i < t.length; i++) if (!l[at + i] || l[at + i].f !== t[i] || (!low && !l[at + i].cap && !i)) return false; return true; }
        for (j = 0; j < cs.length; j++) {
            if (!cs[j].s) continue;
            var c = f.slice(0, cs[j].at).split(" ").filter(Boolean).length, n = f.slice(cs[j].at, cs[j].at + cs[j].len).split(" ").length, a = c - t.length, prev = l[a - 1];
            if (a >= 0 && is(a) && (!prev || prev.stop || BEFORE.test(prev.f) || (!prev.cap && !/^(the|a|an|my|this|that|in|le|la|un|une|el|der|die|das|il|o)$/.test(prev.f)))) return true;
            var next = l[c + n + 1 + t.length];
            if (l[c + n] && OF.test(l[c + n].f) && is(c + n + 1) && (!next || l[c + n + t.length].stop || !next.cap)) return true;
        }
        return false;
    }
    // how the title is named: "tag", "title", or "" when it is not
    function titled(w, keys, f, raw, cs) {
        var tags = tagsIn(raw), i, k, all = " " + f + " ";
        for (i = 0; i < keys.length; i++) {
            k = keys[i];
            if (k.tags.some(function (t) { return t.length >= 5 && tags.indexOf(t) >= 0; })) return "tag";
            if (k.weak ? beside(k, cs, f, raw) : (all.indexOf(" " + k.f + " ") >= 0 && (!k.small || cap(raw, k.f) || !/[A-Z]/.test(raw.replace(/\bS\d+ ?E\d+/g, "")))) || (k.bare.length > 9 && k.bare.indexOf(" ") > 0 && all.indexOf(" " + k.bare + " ") >= 0) || (k.far && f.indexOf(k.f) >= 0)) return "title";
        }
        return "";
    }
    // a film's: with its year, or called a film, or with who made it; a hashtag that is also a plain word needs one of these too
    function filmed(w, keys, f, raw) {
        var tags = tagsIn(raw), all = " " + f + " ", who = person(f, w), i, k, t;
        for (i = 0; i < keys.length; i++) {
            k = keys[i]; t = rx(k.f);
            if (k.tags.some(function (x) { return x.length >= 5 && tags.indexOf(x) >= 0; }) && (who || FILM.test(f) || (!k.word && FEEL.test(f)))) return "tag";
            if (all.indexOf(" " + k.f + " ") < 0) continue;
            if (w.year && all.indexOf(" " + k.f + " " + w.year + " ") >= 0) return "year";
            if (!k.word ? who || FILM.test(f) : cap(raw, k.f) && (who || new RegExp("\\b(movie|film|pelicula|filme) " + t + "\\b|\\b" + t + " (movie|film|pelicula|filme)\\b|\\b(watched|rewatched|watching|rewatching|vu|revu|regarde|visto|gesehen|assisti) " + t + "\\b").test(f))) return "title";
        }
        return "";
    }
    function without(text, w) {
        (w.titles || []).concat(w.epName || "", w.people || []).forEach(function (n) { if (n && String(n).length > 2) text = text.replace(new RegExp(rx(String(n)).replace(/['\u2019]/g, "['\u2019]"), "gi"), " "); });
        return text;
    }
    function why(p, w, keys) {
        keys = keys || titleKeys(w.titles);
        var raw = String(p.text || ""), f = fold(raw), i, cs = codes(f), named;
        if (!raw.trim()) return "no words";
        if (p.bot || botName(p.handle, p.name)) return "a bot";
        if ((p.labels || []).some(function (l) { return ADULT.test(l); }) || p.sensitive) return "marked sensitive";
        if (p.link || /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|net|org|tv|fr|de|ly|be|co|it|me|gl|gg|io|ch)\/\S/i.test(raw)) return "a link";
        // ("Breaking Bad" is no breaking news, "The Naked Gun" no rude word)
        var said = without(raw, w);
        if (AUTO.test(said)) return "written by an app";
        if (RELEASE.test(said)) return "a file's name";
        if (PROMO.test(said)) return "promotion";
        if (rude(said)) return "rude, or politics";
        if (p.reply && w.kind !== "tv") return "an answer to somebody";
        if ((raw.match(/#/g) || []).length > 5) return "hashtags";
        if ((raw.match(/@[\w.-]+/g) || []).length > 2) return "names";
        if (raw.split("\n").filter(function (l) { return l.trim() && l.trim().length < 46; }).length > 5) return "a list";
        if (w.kind === "tv") {
            var mine = 0, other = 0, shows = {};
            for (i = 0; i < cs.length; i++) { if (cs[i].s === w.s && cs[i].e === w.e) mine++; else if (cs[i].s) { other++; shows[cs[i].s + "x" + cs[i].e] = 1; } else if (cs[i].e !== w.e) other++; }
            if (other && !mine) return "another episode";
            if (Object.keys(shows).length > 1) return "several episodes";
            if (w.air && p.at && p.at < Date.parse(w.air) - 43200000) return "before it came out";
            named = titled(w, keys, f, raw, cs);
            if (!named) return "not this title";
            if (!mine) {
                // the days after it came out, "this episode" is this one
                var out = w.air ? Date.parse(w.air + "T00:00:00Z") : 0, d = out && p.at ? (p.at - out) / 86400000 : -1;
                if (!(d >= -0.2 && d <= 6.9)) return "which episode?";
                if (!/\b(episode|ep|epis\w*|folge|puntata|odcinek|bolum|capitulo|cap|tonight|this week|last night|ce soir|cette semaine|esta semana|questa settimana|heute|diese woche)\b/.test(f) && named !== "tag") return "which episode?";
                if (cs.length && !cs.every(function (c) { return c.e === w.e; })) return "another episode";
            }
        } else {
            named = filmed(w, keys, f, raw);
            if (!named) return "not this film";
            if (!FEEL.test(f)) return "no opinion";
        }
        // what is left once the title, the number, the names of the app's own kind are away
        var left = " " + f + " ";
        keys.forEach(function (k2) { left = left.split(" " + k2.f + " ").join("  "); k2.tags.forEach(function (t) { left = left.split(" " + t + " ").join("  "); }); });
        cs.forEach(function (c) { left = left.split(f.slice(c.at, c.at + c.len)).join(" "); });
        if (w.epName) left = left.split(fold(w.epName)).join(" ");
        left = left.replace(/\b(season|episode|series|show|tv|watch(ing|ed)?|now|spoilers?|hbo|netflix|apple|disney|prime|video)\b/g, " ");
        var c0 = countWords(left);
        if (p.pic ? c0.n < 5 : c0.n < 2 || (c0.n < 3 && c0.long < 12)) return "nothing said";
        return "";
    }
    function person(f, w) { return (w.people || []).some(function (n) { n = fold(n); return n.length > 5 && (" " + f + " ").indexOf(" " + n + " ") >= 0; }); }
    function cap(raw, t) { var a = t.split(" ")[0], x = a.charAt(0).toUpperCase() + a.slice(1); return raw.indexOf(x) >= 0; }

    /* ---------- the four sources, read into the same shape ---------- */
    function clip(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "\u2026" : s; }
    function fromTrakt(l, w) {
        var out = [];
        (Array.isArray(l) ? l : []).forEach(function (c) {
            if (!c || !c.comment || !c.user) return;
            var text = plain(c.comment), left = countWords(fold(text));
            if (rude(without(text, w)) || (PROMO.test(without(text, w)) && /https?:|www\./.test(c.comment)) || left.n < 2) return;
            out.push({ src: "trakt", id: "t" + c.id, by: clip(c.user.name || c.user.username || "", 40), key: "trakt:" + (c.user.username || c.user.name), text: clip(text, 6000), at: Date.parse(c.created_at) || 0, likes: c.likes || 0,
                       lang: langOf(text, c.language), rate: +c.user_rating || +(c.user_stats && c.user_stats.rating) || 0, spoil: !!c.spoiler || /\[spoiler/i.test(c.comment) || givesAway(text, w), url: "https://trakt.tv/comments/" + c.id });
        });
        return out;
    }
    var GIF = /^https?:\/\/([a-z0-9-]+\.)*(tenor\.com|klipy\.com|giphy\.com)\//i;
    function readBsky(p) {
        var r = p && p.record || {}, e = r.embed || {}, a = p && p.author || {}, x = (e.external || (e.media && e.media.external) || {}).uri || "", link = !!x && !GIF.test(x);
        (r.facets || []).forEach(function (fa) { (fa.features || []).forEach(function (ft) { if (/#link$/.test(ft.$type || "")) link = true; }); });
        return { src: "bsky", id: "b" + (p.cid || p.uri), handle: a.handle || "", name: a.displayName || "", text: String(r.text || ""), at: Date.parse(p.indexedAt || r.createdAt) || 0, likes: p.likeCount || 0, said: (r.langs || [])[0] || "",
                 labels: (p.labels || []).concat(a.labels || []).map(function (l) { return l.val; }), link: link, pic: /images|video|gallery|record/i.test(String(e.$type || "")),          // (a quoted post: what it answers to is not shown)
                 reply: !!r.reply, url: "https://bsky.app/profile/" + (a.handle || a.did) + "/post/" + String(p.uri || "").split("/").pop() };
    }
    function readMasto(p) {
        var a = p && p.account || {};
        return { src: "masto", id: "m" + p.id, handle: a.acct || a.username || "", name: a.display_name || "", text: noTags(p.content).trim(), at: Date.parse(p.created_at) || 0, likes: p.favourites_count || 0, said: p.language || "", bot: !!a.bot,
                 sensitive: !!p.sensitive || !!p.spoiler_text, link: !!p.card || (String(p.content || "").match(/<a [^>]*>/g) || []).some(function (a0) { return !/mention|hashtag|rel="tag"/.test(a0); }), pic: !!(p.media_attachments && p.media_attachments.length), reply: !!p.in_reply_to_id, url: /^https:\/\//.test(p.url || "") ? p.url : "" };
    }
    function fromSocial(l, read, w) {
        var keys = titleKeys(w.titles), out = [];
        (Array.isArray(l) ? l : []).forEach(function (raw) {
            if (!raw) return;
            var p = read(raw);
            if (why(p, w, keys)) return;
            var text = tidy(p.text, w), n = String(p.name || "").replace(/:[a-z0-9_]+:/gi, "").trim();
            out.push({ src: p.src, id: p.id, by: clip(n && !rude(n) ? n : p.handle.split(".")[0], 40), key: p.src + ":" + p.handle, text: text, at: p.at, likes: p.likes, lang: langOf(text, p.said), rate: 0,
                       spoil: givesAway(p.text, w) || /\bspoil/i.test(p.text), url: p.url });
        });
        return out;
    }
    function fromBsky(j, w) { return fromSocial(j && j.posts, readBsky, w); }
    function fromMasto(j, w) { return fromSocial(j, readMasto, w); }
    function fromTmdb(j, w) {
        return (j && j.results || []).filter(function (r) { return r && r.content && !rude(without(plain(r.content), w)) && countWords(fold(r.content)).n > 3 && !/\b(full review|read (the|my) (full )?review)\b/i.test(r.content.slice(0, 120)); }).map(function (r) {
            var text = clip(plain(r.content).replace(/^full spoiler-free review[^\n]*\n*/i, ""), 6000);
            return { src: "tmdb", id: "r" + r.id, by: clip(r.author_details && r.author_details.name || r.author || "", 40), key: "tmdb:" + r.author, text: text, at: Date.parse(r.created_at) || 0, likes: 0, lang: langOf(text, r.iso_639_1), rate: +(r.author_details && r.author_details.rating) || 0,
                     spoil: /\bspoilers?\b/i.test(text) && !/spoiler[- ]free|no spoilers|without spoilers/i.test(text), url: /^https:\/\//.test(r.url || "") ? r.url : "" };
        });
    }

    /* ---------- the order ----------
       Your language, then English, then the others when there is little; in each, what people liked and what is new, the
       sources one after the other; one card a person, one card a text; nothing hidden among the first two */
    var GOOD = { trakt: 14, bsky: 40, masto: 20, tmdb: 1 };
    function alive(o, now) {
        var d = (now - o.at) / 86400000, n = o.text.length, v = o.src === "tmdb" ? 0.42 : Math.min(1.1, Math.log(1 + Math.max(0, o.likes)) / Math.log(1 + GOOD[o.src]));
        v += d < 15 ? 0.35 : d < 90 ? 0.2 : d < 366 ? 0.1 : 0;
        v += n < 24 ? -0.15 : n < 300 ? 0.15 : n > 1500 ? -0.12 : 0;
        return v - (o.spoil ? 0.1 : 0);
    }
    function mix(list, now) {
        var byKey = {}, byText = {}, src = {}, out = [], last = "", run = 0;
        list.forEach(function (o) { o._v = alive(o, now); });
        list = list.slice().sort(function (a, b) { return b._v - a._v; }).filter(function (o) {
            var t = fold(o.text).slice(0, 90);
            if (byKey[o.key] || byText[t]) return false;
            byKey[o.key] = byText[t] = 1; src[o.src] = 1;
            return true;
        });
        while (list.length) {
            var i = 0;
            // never more than two in a row from the same place while there is another one: it is what makes it lively
            if (run >= 2) for (var j = 0; j < list.length; j++) if (list[j].src !== last && !(list[j].spoil && out.length < 4)) { i = j; break; }
            var o = list.splice(i, 1)[0];
            run = o.src === last ? run + 1 : 1; last = o.src;
            out.push(o);
        }
        return out;
    }
    function order(list, lang, now, max) {
        now = now || Date.now(); lang = lang || "en";
        var a = [], b = [], c = [], seen = {}, i;
        list.forEach(function (o) { if (seen[o.id]) return; seen[o.id] = 1; (o.lang === lang ? a : o.lang === "en" || !o.lang ? b : c).push(o); });
        var out = mix(a, now).concat(mix(b, now)), keys = {}, texts = {};
        if (out.length < 8) out = out.concat(mix(c, now).slice(0, 8 - out.length));
        out = out.filter(function (o) { var t = fold(o.text).slice(0, 90); delete o._v; if (keys[o.key] || texts[t]) return false; keys[o.key] = texts[t] = 1; return true; });
        // the first two can be read at once
        for (i = 0; i < 2; i++) if (out[i] && out[i].spoil) for (var j = i + 1; j < out.length; j++) if (!out[j].spoil) { out.splice(i, 0, out.splice(j, 1)[0]); break; }
        return out.slice(0, max || 40);
    }

    /* ---------- what is asked to whom ----------
       Few questions: at most two to Bluesky and one to Mastodon. Mastodon gives a hashtag's latest messages, whatever is
       asked: only for an episode of the last weeks, or a film whose name is not an everyday word */
    function two(n) { return n < 10 ? "0" + n : String(n); }
    function asks(w, lang, now) {
        var keys = titleKeys(w.titles), own = w.titles[0] || "", yours = w.titles[1] || "", tag = tagOf(keys), bs = [], days = w.air ? ((now || Date.now()) - Date.parse(w.air)) / 86400000 : 9999;
        if (w.kind === "tv") {
            bs.push(own + " S" + two(w.s) + "E" + two(w.e));
            if (yours && fold(yours) !== fold(own)) bs.push(yours + " S" + two(w.s) + "E" + two(w.e));
            else if (/^(es|it)$/.test(lang)) bs.push(own + " " + w.s + "x" + two(w.e));
            else if (tag && days < 8) bs.push("#" + tag);
            else bs.push(own + " season " + w.s + " episode " + w.e);          // (how most people write it)
            return { bsky: bs, masto: tag && days < 45 ? tag : "" };
        }
        if (tag) bs.push("#" + tag);
        bs.push((yours || own) + " " + ({ fr: "film", de: "Film", it: "film", es: "pel\u00edcula", pt: "filme", pl: "film", tr: "film" }[lang] || "movie"));
        return { bsky: bs, masto: tag && !(keys[0] && keys[0].weak) ? tag : "" };
    }

    TV.opinionRules = { fold: fold, codes: codes, titleKeys: titleKeys, why: why, rude: rude, langOf: langOf, givesAway: givesAway, plain: plain, tidy: tidy, asks: asks, order: order,
                        readBsky: readBsky, readMasto: readMasto, fromTrakt: fromTrakt, fromBsky: fromBsky, fromMasto: fromMasto, fromTmdb: fromTmdb };
})(typeof window !== "undefined" ? window : this);
