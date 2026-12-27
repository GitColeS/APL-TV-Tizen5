/* ============================================================
   ask.js (2.6): Ask APL TV. A sentence said or typed in normal words, in
   any of APL TV's 9 languages: "a heist movie from the 90s I haven't
   seen", "write bigger", "tell me when Lens plays", "why does this channel
   stutter?", "record the news tonight".
   - First here (understand): the most common sentences are read on the
     screen itself, from the words below. Free, instant, without a
     connection. It says yes only when it knows every word that counts.
   - Else our server (Supporter; tools/account/worker.js /v1/ask): it gets
     ONLY the sentence and its language, and a small model turns it into
     one order. Never a channel, a playlist, a title nor a history.
   - Either way the order is one of a closed list, checked field by field
     here (check) before anything happens: a strange answer does nothing.
     Then this screen does it: titles are looked for in your own playlists
     (TMDB's lists, matched here), a setting changes with Undo, a program
     of the guide gets a reminder or a recording, a problem gets an
     explanation written by us.
   Never reachable from here: adult content, playlists, passwords,
   profiles' codes, anything that deletes.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    function D() { return TV.data; }

    /* ---------- the closed list: the same as the server's (ASK_LISTS) ----------
       Each genre: TMDB's number for the movies, the series, its name; "k:" a keyword's; "x:" one of APL TV's own lists */
    var GENRES = {
        action: ["28", "10759", T("Action")], adventure: ["12", "10759", T("Adventure")], animation: ["16", "16", T("Animation")], comedy: ["35", "35", T("Comedy")],
        crime: ["80", "80", T("Crime")], documentary: ["99", "99", T("Documentary")], drama: ["18", "18", T("Drama")], family: ["10751", "10751|10762", T("Family")],
        fantasy: ["14", "10765", T("Fantasy")], history: ["36", "10768", T("History")], horror: ["27", "k:315058", T("Horror")], music: ["10402", "k:4344", T("Music")],
        mystery: ["9648", "9648", T("Mystery")], romance: ["10749", "k:9840", T("Romance")], scifi: ["878", "10765", T("Science Fiction")], thriller: ["53", "k:12565", T("Thriller")],
        war: ["10752", "10768", T("War")], western: ["37", "37", T("Western")], reality: ["", "10764", T("Reality TV")], anime: ["x", "x", T("Anime")]
    };
    // a story's subject: TMDB's keywords (checked one by one on a film that has it)
    var THEMES = {
        heist: ["10051", T("Heists")], truestory: ["9672", T("True Stories")], hero: ["9715", T("Superheroes")], christmas: ["207317", T("Christmas")], timetravel: ["4379|10854", T("Time Travel")],
        space: ["9882|3801", T("Outer Space")], zombie: ["12377|186565", T("Zombies")], vampire: ["3133", T("Vampires")], spy: ["470|4289", T("Spies")], dystopia: ["4565", T("End of the World")],
        killer: ["10714", T("Serial Killers")], prison: ["378|9777", T("Prison")], alien: ["9951|14909", T("Aliens")], dinosaur: ["12616", T("Dinosaurs")], shark: ["15097", T("Sharks")],
        pirate: ["12988", T("Pirates")], martial: ["779", T("Martial Arts")], boxing: ["209476", T("Boxing")], sports: ["6075", T("Sports")], mafia: ["10391|3149", T("Mafia")],
        court: ["33519|3012", T("Trials")], survival: ["10349", T("Survival")], disaster: ["10617|189411", T("Disasters")], bio: ["5565", T("Life Stories")], magic: ["2343|616", T("Magic")],
        roadtrip: ["7312|167043", T("Road Trips")], cooking: ["1918|18293", T("Cooking")], dog: ["15162", T("Dogs")], ww2: ["1956", T("World War II")], robot: ["310", T("Robots")]
    };
    // a mood: genres of the movies, of the series, a keyword, the lowest rating
    var MOODS = {
        funny: ["35", "35", "", 0, T("Funny")], scary: ["27", "", "315058", 0, T("Scary")], feelgood: ["", "35|10751", "275276", 0, T("Feel-Good")], sad: ["18", "18", "", 7.5, T("Moving")],
        exciting: ["28|53", "10759|80", "", 6.5, T("Exciting")], calm: ["10751|99", "99|10751", "", 7, T("Calm")], romantic: ["10749", "", "9840", 0, T("Romantic")], clever: ["9648|878", "9648", "", 7.5, T("Clever")]
    };
    var COUNTRY = "US GB FR DE IT ES PT BR PL TR MX AR CA AU BE NL SE DK NO FI IE CH AT GR RO CZ RU UA IN JP KR CN HK TH EG MA DZ TN LB SA IL IR ZA NG CO CL".split(" ");
    var WHEN = { now: T("Now"), tonight: T("Tonight"), tomorrow: T("Tomorrow") };

    /* The settings it can change: name, where the words are. v: its values in their order (up and down walk along them),
       "onoff", or "lang"; off: the value when nothing was chosen; after: what its row in Settings does next */
    function tabs() { if (TV.shell && TV.shell.retab) TV.shell.retab(); }
    function body(cls, key) { return function () { document.body.classList.toggle(cls, !!TV.pref(key)); }; }
    function page(k) { return function () { if (TV.settingsApply && TV.settingsApply[k]) TV.settingsApply[k](); }; }
    function subs() { if (TV.subtitles) TV.subtitles.apply(); }
    var SIZES = [["s", T("Small")], ["m", T("Normal")], ["l", T("Large")], ["xl", T("Extra Large")]];
    var SET = {
        textSize: { n: T("Text Size"), v: SIZES.slice(1), off: "m", after: page("textSize") },
        subSize: { n: T("Subtitles") + " · " + T("Size"), v: SIZES, after: subs },
        subColor: { n: T("Subtitles") + " · " + T("Color"), v: [["white", T("White")], ["yellow", T("Yellow")], ["cyan", T("Cyan")], ["green", T("Green")]], after: subs },
        subBg: { n: T("Subtitles") + " · " + T("Background"), v: [["outline", T("Outline")], ["shadow", T("Drop Shadow")], ["box", T("Translucent Box")], ["solid", T("Black Box")]], after: subs },
        subPos: { n: T("Subtitles") + " · " + T("Position"), v: [["low", T("Bottom")], ["mid", T("Slightly Higher")], ["high", T("A Little Higher")], ["higher", T("Higher")], ["top", T("Much Higher")]], after: subs },
        subLang: { n: T("Subtitles"), v: "lang", also: ["auto", "off"] },
        audioLang: { n: T("Audio Language"), v: "lang", also: ["auto", "orig"] },
        subDual: { n: T("Two Subtitles at Once"), v: "onoff" },
        subNeat: { n: T("Subtitles Without [Sounds]"), v: "onoff" },
        subBack: { n: T("Subtitles When Going Back"), v: "onoff" },
        sounds: { n: T("Interface Sounds"), v: "onoff" },
        motion: { n: T("Animations"), v: "onoff", after: page("motion") },
        reduceMotion: { n: T("Reduce Motion"), v: "onoff", after: body("reduce", "reduceMotion") },
        autoNext: { n: T("Autoplay Next Episode"), v: "onoff" },
        skipIntro: { n: T("Skip Intros"), v: [["button", T("Show a Button")], ["auto", T("Automatic")], ["off", T("Off")]] },
        leavePip: { n: T("Picture in Picture"), v: "onoff", no: function () { return !TV.osd.sysCan(); } },
        backToCorner: { n: T("Back Keeps Playing"), v: "onoff", no: function () { return TV.PHONE; } },
        autoPreview: { n: T("Automatic Preview"), v: "onoff" },
        liveKeep: { n: T("Keep Playing in the Channel List"), v: "onoff" },
        catsPlace: { n: T("Categories in Live TV"), v: [["top", T("Row at the Top")], ["left", T("Column on the Left")]], no: function () { return TV.PORTRAIT; }, after: function () { var c = TV.shell.current(); if (c === "live" || c === "guide") { TV.views[c].show(); if (TV.shell.focusOn() === "view") TV.views[c].enter(); } } },
        liveLook: { n: T("Channels in Live TV"), v: [["row", T("One Row")], ["list", T("List")], ["grid", T("Large Pictures")]], no: function () { return TV.PORTRAIT; }, after: function () { var c = TV.shell.current(); if (c === "live") { TV.views[c].show(); if (TV.shell.focusOn() === "view") TV.views[c].enter(); } } },
        trailerPreviews: { n: T("Trailer Previews"), v: "onoff", no: function () { return !TV.preview || TV.PORTRAIT; } },
        resumePrompt: { n: T("Pick Up Where You Left Off"), v: "onoff" },
        guideTab: { n: T("Guide Tab"), v: "onoff", after: tabs },
        sportsTab: { n: T("Sports Tab"), v: "onoff", after: tabs },
        spoilerFree: { n: T("Hide Scores"), v: "onoff", after: body("no-spoil", "spoilerFree") },
        sportsOverlay: { n: T("Scores Over the Video"), v: "onoff", after: scores },
        sportsAlert: { n: T("Reminder Before a Match"), v: "onoff", after: scores },
        timeFormat: { n: T("Time Format"), v: [["12", "12 h"], ["24", "24 h"]] },
        oledMode: { n: T("OLED Mode"), v: [["auto", T("Automatic")], ["on", T("On")], ["off", T("Off")]], no: function () { return !TV.saver; } },
        screenMargin: { n: T("Screen Margins"), v: [[0, T("None")], [2, "2 %"], [4, "4 %"], [6, "6 %"]], no: function () { return !(TV.margins && TV.margins.on()); } },
        topBar: { n: T("Top Bar"), v: [["words", T("Words")], ["icons", T("Icons")], ["both", T("Icons and Words")]], off: "words" },
        theme: { n: T("Theme"), v: [["night", T("Night")], ["graphite", T("Graphite")], ["ocean", T("Ocean")], ["violet", T("Violet")], ["forest", T("Forest")], ["wine", T("Wine")], ["amber", T("Amber")]], off: "night" },
        accent: { n: T("Accent Color"), v: [["blue", T("Blue")], ["indigo", T("Indigo")], ["purple", T("Purple")], ["pink", T("Pink")], ["red", T("Red")], ["orange", T("Orange")], ["yellow", T("Yellow")], ["green", T("Green")], ["mint", T("Mint")], ["graphite", T("Graphite")]], off: "blue" },
        vodInfo: { n: T("Plot Above the Posters"), v: "onoff", off: true, no: function () { return TV.PORTRAIT; } },
        searchSuggest: { n: T("Search Suggestions"), v: "onoff" },
        idleStop: { n: T("Stop Live TV When Idle"), v: [[0, T("Off")], [2, T("2 Hours")], [4, T("4 Hours")], [6, T("6 Hours")]] }
    };
    function scores() { if (TV.scores && TV.scores.changed) TV.scores.changed(); }
    var PAGES = {
        home: [T("Home"), tab("home")], live: [T("Live TV"), tab("live")], guide: [T("Guide"), tab("guide")], sports: [T("Sports"), tab("sports")], movies: [T("Movies"), tab("movies")],
        series: [T("Series"), tab("series")], search: [T("Search"), tab("search")], settings: [T("Settings"), tab("settings")],
        history: [T("Watch History"), set("history")], account: [T("APL TV Account"), set("account")], profiles: [T("Profiles"), function () { if (TV.profiles.visible().length < 2) return false; TV.askWho(true); }],
        mylist: [T("My List"), titles("mylist")], favorites: [T("Favorites"), function () { var f = D().favChannels(); if (!f.length) return false; show({ key: "ask:fav", title: T("Favorites"), rows: [{ title: T("Channels"), items: f.slice(0, 200), height: 290, make: function (c) { return TV.card.channel(c); } }], ok: function (c) { TV.live.play(c, f); } }); }],
        recordings: [T("Recordings"), function () { var l = TV.rec ? TV.rec.shown() : []; if (!l.length) return false; TV.menu(T("Recordings"), l.slice(0, 40).map(function (r) { return { label: r.title, sub: TV.rec.label(r), run: function () { TV.rec.play(r); } }; })); }],
        words: [T("My Words"), function () { if (!TV.learn) return false; TV.learn.open(); }], remote: [T("Remote"), function () { if (!TV.remote || !TV.remote.can()) return false; TV.remote.open(); }]
    };
    function tab(id) { return function () { if (TV.person.isOpen()) TV.person.close(); return TV.action("tab:" + id); }; }
    function set(name) { return function () { if (TV.person.isOpen()) TV.person.close(); if (!TV.shell.canEnter || TV.profiles.isKid()) return false; TV.views.settings.openPage(name); TV.shell.go("settings", true); }; }
    function titles(cat) { return function () { var a = D().itemsIn("movies", cat), b = D().itemsIn("series", cat); if (!a.length && !b.length) return false; found({ key: "ask:" + cat, title: T("My List"), meta: "" }, a, b); }; }

    /* What does not work, and what to do: written here, never by the model */
    var PROBLEMS = {
        stutter: [T("The picture stutters"), T("Most often the connection or the provider's server is too slow for this quality. Try another version of the channel or of the movie (Quality, in the player), then a cable instead of Wi-Fi. If everything stutters in the evening, it is the provider's server.")],
        black: [T("No picture"), T("The channel may be off right now: try another one. If only some stay black, your screen may not read their format: choose another version (Quality, in the player).")],
        nosound: [T("No sound"), T("In the player, open Audio and choose another track: some screens can't play DTS or Dolby TrueHD. Then check the volume, and the soundbar if you have one.")],
        async: [T("The sound and the picture are apart"), TV.ANDROID && global.APLAndroid && global.APLAndroid.audioDelay ? T("Settings, Playback, Sound Delay (AV Sync) moves the sound earlier or later. With a soundbar, look at its own delay too.")
            : T("Look for a sound delay (AV sync) in your TV's own settings, and in the soundbar's if you have one. If only one video does it, choose another version of it.")],
        blurry: [T("The picture is not sharp"), T("In the player, open Quality and choose a better version. A channel in SD stays soft on a big screen, and a slow connection lowers the quality by itself.")],
        nosubs: [T("No subtitles"), T("In the player, open Subtitles: the video's own come first, and Find Subtitles looks for others. A live channel has them only when it sends them.")],
        subslate: [T("Subtitles too early or too late"), T("In the player, open Subtitles, then Delay. Sync to a Line does it by ear: OK the moment you hear the words.")],
        noguide: [T("No TV guide"), T("Your provider may not send one for this channel. Settings, TV Guide: update it, or add a guide of your own. Hold OK on a channel to choose its guide.")],
        noplaylist: [T("A playlist does not load"), T("Open it in Settings: APL TV says there what is wrong. Check its address, and that your subscription has not ended.")],
        toomany: [T("Too many screens"), T("Your subscription plays on a set number of screens at once. Stop APL TV on another one, wait a minute, then try again.")],
        slow: [T("APL TV is slow"), T("Settings, Display: turn Light Mode or Reduce Motion on. Hiding the countries and categories you never watch helps a lot with a big playlist.")],
        nologo: [T("A channel's logo is missing"), T("Hold OK on the channel, then Change Logo: you can search one by name.")],
        norecord: [T("A recording does not work"), TV.NO_HELPER ? T("APL TV does not record on this TV.") : T("Recording needs a USB drive in the screen, and a channel that is not protected. The screen has to stay on.")],
        volume: [T("The volume"), T("APL TV leaves the volume to your TV: use the buttons of its remote.")]
    };

    /* ---------- check: an order, whoever made it, against the lists above ----------
       Gives a new object made only of what was recognized, or null: one unknown word anywhere, and nothing happens.
       said: the sentence, when the server made the order: a name in it can only be words of the sentence. */
    var FIELDS = { find: "kind genres themes mood from to min max country person like seen sort", set: "set val", go: "page", remind: "what when", record: "what when", follow: "what", explain: "problem", search: "what" };
    function own(o, k) { return typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k); }
    function check(o, said) {
        if (!o || typeof o !== "object" || Array.isArray(o) || !own(FIELDS, o.do)) return null;
        var may = " " + FIELDS[o.do] + " ", out = { do: o.do }, bad = false, k, year = new Date().getFullYear() + 1;
        for (k in o) if (k !== "do" && (!own(o, k) || may.indexOf(" " + k + " ") < 0)) return null;
        function has(f) { return o[f] !== undefined && o[f] !== null; }
        function one(f, list) { if (!has(f)) return; if (Array.isArray(list) ? list.indexOf(o[f]) < 0 : !own(list, o[f])) bad = true; else out[f] = o[f]; }
        function some(f, list, n) {
            if (!has(f)) return;
            var l = Array.isArray(o[f]) ? o[f] : null;
            if (!l || l.length > n || l.some(function (x) { return !own(list, x); })) { bad = true; return; }
            if (l.length) out[f] = l.slice();
        }
        function num(f, a, b) { if (!has(f)) return; if (typeof o[f] !== "number" || o[f] % 1 || o[f] < a || o[f] > b) bad = true; else out[f] = o[f]; }
        function name(f, need) {
            if (!has(f)) { if (need) bad = true; return; }
            var s = typeof o[f] === "string" ? o[f].replace(/\s+/g, " ").trim() : "";
            if (s.length < 2 || s.length > 60 || /[<>{}\[\]\\`|=;@\u0000-\u001f]|https?:|www\./i.test(s)) bad = true; else out[f] = s;
            if (said !== undefined && norm(s).split(" ").some(function (w) { return norm(said).indexOf(w) < 0; })) bad = true;
        }
        if (o.do === "find") {
            one("kind", ["movies", "series", "any"]); if (out.kind === "any") delete out.kind; some("genres", GENRES, 3); some("themes", THEMES, 2); one("mood", MOODS); num("from", 1900, year); num("to", 1900, year);
            num("min", 5, 600); num("max", 5, 600); one("country", COUNTRY); name("person"); name("like"); one("seen", ["no", "yes"]); one("sort", ["best", "new", "popular"]);
            if (out.from > out.to || out.min > out.max) bad = true;
            if (!Object.keys(out).some(function (f) { return f !== "do" && f !== "kind"; })) bad = true;
        } else if (o.do === "set") {
            one("set", SET);
            if (!bad && out.set) { out.val = valueOf(out.set, o.val); if (out.val === undefined) bad = true; } else bad = true;
        } else if (o.do === "go") { one("page", PAGES); if (!out.page) bad = true; }
        else if (o.do === "explain") { one("problem", PROBLEMS); if (!out.problem) bad = true; }
        else { name("what", true); if (o.do === "remind" || o.do === "record") one("when", WHEN); }
        return bad ? null : out;
    }
    // a setting's value said by the order: one of its own, or the next one up or down from the one it has. undefined: not one
    function valuesOf(k) {
        var s = SET[k];
        if (s.v === "onoff") return [[true, T("On")], [false, T("Off")]];
        if (s.v === "lang") return s.also.map(function (x) { return [x, x === "auto" ? (k === "subLang" ? T("Automatic") : T("Screen Language")) : x === "orig" ? T("Original Version") : T("Off")]; }).concat(TV.langs.list.map(function (c) { return [c, TV.langs.name(c)]; }));
        return s.v;
    }
    function nowOf(k) { var v = TV.pref(k); return v === undefined || v === null ? SET[k].off : v; }
    function valueOf(k, val) {
        var s = SET[k], l = valuesOf(k), i;
        if (typeof val !== "string") return undefined;
        if (s.v === "onoff") return val === "on" ? true : val === "off" ? false : undefined;
        if (val === "up" || val === "down") {
            if (s.v === "lang" || !/^(textSize|subSize|subPos|screenMargin)$/.test(k)) return undefined;
            for (i = 0; i < l.length; i++) if (l[i][0] === nowOf(k)) break;
            return l[Math.max(0, Math.min(l.length - 1, (i >= l.length ? 0 : i) + (val === "up" ? 1 : -1)))][0];
        }
        for (i = 0; i < l.length; i++) if (String(l[i][0]) === val) return l[i][0];
        return undefined;
    }
    function labelOf(k, v) { var l = valuesOf(k), i; for (i = 0; i < l.length; i++) if (l[i][0] === v) return l[i][1]; return String(v); }

    /* ---------- understood here, without the server ----------
       The words below, folded as Search folds them (js/smart.js: no accents, no capitals), all languages together: a
       word means one thing whatever the language. "*": any ending. The sentence is read once for each kind of order;
       it is that order only when every word of it was recognized or is one of SMALL's. */
    var L = {
        // small words that change nothing
        small: "a an the some any me i i m im want wanna would like d to of for please can could you show give find look watch see something anything thing things good nice that which is are was were it its s in at my your from by have has and or one about so very really put make set turn change switch use get let us there do does did be we ve ll just kind sort type more with on up out channel channels picture video app apl tv this these here now all year years lasts last long too " +
            "un une le la les l des du de d je j veux voudrais aimerais peux tu toi moi m te t il elle y s te plait vous plait svp montre montrez trouve trouver cherche donne mets mettre met regarder voir quelque chose qui que qu est sont c ce cette ces ca cela dans sur en au aux et ou avec pour mon ma mes ton ta tes tres bien bon bonne genre chaine chaines image fais faire passe truc trucs regarde as avez as annee an dure durent trop toute tout " +
            "uno una unos unas el las los lo del al quiero quisiera puedes mi muestra muestrame busca buscame encuentra dame pon poner ver algo es son y o con para por favor mis este esta estas estos muy buena bueno buenas buenos se canal canales imagen haz tienes sobre dura duran ano demasiado " +
            "ein eine einen einem einer der die das den dem des ich will mochte mocht wurde gern gerne kannst du mir mich zeig zeige such suche finde gib schau schauen sehen etwas was ist sind im auf und oder mit fur von aus bitte mein meine meinen guter gute guten gutes mach mache stell stelle sender bild es er sie zum zur am wir uber hast dauert jahr jahre zu " +
            "il gli i lo di della dell all nell sull dall dei degli delle dello voglio vorrei puoi mostra mostrami cerca cercami trova trovami dammi metti mettere vedere guardare qualcosa che e sono nel nella sul su per favore mio mia miei mie molto bello bella canale canali immagine fai questo questa hai dura anno troppo " +
            "jakis jakas jakies jakiegos ja chce chcialbym chcialabym mozesz pokaz znajdz szukaj daj wlacz obejrzec zobaczyc ogladac cos co jest sa w we na lub z ze dla prosze moj moja moje dobry dobra dobre kanal kanaly obraz ten ta to te sie mi do o od po ustaw zrob masz trwa roku rok za " +
            "um uma uns umas os as da dos das no nos nas eu quero queria gostaria pode voce me mostre mostra ache encontre procure busque coloque coloca colocar assistir ver algum alguma coisa em na com meu minha meus minhas bom boa bons muito imagem canais faca deixe tem ano sobre " +
            "bir bu su o ben bana benim istiyorum isterim ister misin lutfen goster bul ara ver izle izlemek seyler sey bir sey ne ve veya ile icin da cok iyi guzel olan olsun yap kanal kanali goruntu mi mu var suren hakkinda yil " +
            "اريد ابغي عايز اعرض اظهر ابحث عن جد لي شيء شي من في علي الي مع هذا هذه التي تي الذي ذي لو سمحت هل ان ما هو هي جيد جيده قناه صوره اجعل ضع و ثلاثه",
        movies: "movie*|film|films|filme|filmy|filmow|filmu|filmes|filmler|filmlerini?|filmleri|filmi|filmini|pelicula*|peli|pelis|cine|cinema|kino|sinema|فيلم|فلم|افلام",
        series: "series|serie|serien|serial|seriale|serialu|serialow|show|shows|tv show*|dizi*|seriado*|مسلسل*",
        // genres and moods
        "g:animation": "animated|animation movie*|cartoon*|dessin* anime*|film* d animation|film* animation|dibujos animados|pelicula* de animacion|animacion|zeichentrick*|animationsfilm*|cartoni animati|cartone animato|film* d animazione|kreskowk*|animowan*|desenho* animado*|animacao|cizgi film*|animasyon*|كرتون|رسوم متحركه",
        "g:anime": "anime|animes|انمي",
        "g:scifi": "sci fi|scifi|science fiction|sf|ciencia ficcion|ficcao cientifica|fantascien*|bilim kurgu|fantastyk* naukow*|خيال علمي",
        "g:action": "action|accion|actionfilm*|aktion|azione|akcji|akcja|acao|aksiyon|اكشن|حركه",
        "g:adventure": "adventure*|aventure*|aventura*|abenteuer*|avventur*|przygod*|macera*|مغامر*",
        "g:comedy": "comed*|funny|hilarious|make me laugh|makes me laugh|laugh|drole*|marrant*|rigolo*|rire|comique*|gracios*|divertid*|reir|komod*|lustig*|witzig*|lachen|commedi*|divertent*|ridere|komedi*|smieszn*|zabawn*|engracad*|rir|komik*|guldur*|كوميد*|مضحك*",
        "g:crime": "crime*|policier*|polar|polars|policiac*|krimi|krimis|crimen*|poliziesc*|kryminal*|policiais|policial|polisiye|جريمه|بوليسي*",
        "g:documentary": "documentar*|docu|docus|dokumentar*|dokumental*|dokument|belgesel*|وثائقي*",
        "g:drama": "drama|dramas|drame*|dramat*|dramma*|dramen|دراما*",
        "g:family": "family|famil*|rodzin*|aile|kids|children|enfants|les petits|ninos|kinder|bambini|dzieci|criancas|cocuk*|عائل*|اطفال",
        "g:fantasy": "fantasy|fantastique*|fantasia|fantastic*|fantastico|fantasty*|fantastik|فانتازيا",
        "g:history": "historical|historique*|historic*|historisch*|storic*|historyczn*|tarihi|تاريخي*",
        "g:horror": "horror*|scary|horreur*|epouvante|qui font peur|qui fait peur|faire peur|peur|terror|miedo|grusel*|grauen|orrore|paura|przeraz*|straszn*|assustador*|medo|korku*|رعب|مخيف*",
        "g:music": "musical|musicals|music|musique|musicale*|musikfilm*|musica|muzyczn*|muzikal*|موسيق*",
        "g:mystery": "mystery|mysteries|mystere*|misterio*|misteri*|mystery|tajemnic*|gizem*|غموض",
        "g:romance": "romanti*|romanty*|romance*|romances|love story|love stories|histoire* d amour|d amour|de amor|liebes*|d amore|milosn*|ask filmi|ask filmleri|romantik|رومانسي*|حب",
        "g:thriller": "thriller*|suspens*|spannend*|gerilim*|dreszczow*|تشويق|اثاره",
        "t:ww2": "world war (ii|2|two)|ww2|(seconde|deuxieme|2e|2eme) guerre mondiale|segunda guerra mundial|zweite* weltkrieg*|2 weltkrieg*|seconda guerra mondiale|ii wojn* swiatow*|(drugiej|druga) wojn* swiatow*|(ikinci|2|ii) dunya savas*|حرب عالميه ثانيه",
        "g:war": "war|guerre|guerra|krieg|kriegsfilm*|wojenn*|wojnie|savas|حرب|حربي*",
        "g:western": "western*|cowboy*|kovboy*|ويسترن",
        "g:reality": "reality|tele realite|telerealite",
        "t:heist": "heist*|robber*|bank robber*|casse|braquage*|cambriolage*|atraco*|robos? de banco*|raububerfall*|bankuberfall*|bankraub*|rapina|rapine|napad*|napadzie|skok na bank|assalto*|roubo*|soygun*|سطو|سرقه",
        "t:truestory": "(based on )?(a )?true stor*|(tiree?s? d )?(une )?histoire* vraie*|faits reels|(basad* en )?hecho* real*|historia* real*|wahre* (begebenheit*|geschichte*)|storia vera|storie vere|prawdziw* histori*|fatos reais|gercek (bir )?(hikaye*|olay*)( dayanan| dayali)?|yasanmis|قصه حقيقيه",
        "t:hero": "superhero*|super hero*|super heros|superheld*|supereroi|supereroe|superbohater*|super heroi*|super kahraman*|ابطال خارق*",
        "t:christmas": "christmas|xmas|noel|navid*|weihnacht*|natal*|swiateczn*|swieta|yilbasi|عيد ميلاد",
        "t:timetravel": "time travel*|voyage* dans le temps|viaje* en el tiempo|zeitreise*|viaggi* nel tempo|podroz* w czasie|viagen* no tempo|zaman yolculug*|سفر عبر زمن",
        "t:space": "space|outer space|espace|espacio|weltraum*|weltall|spazio|kosmos*|kosmic*|espaco|uzay|uzayda|فضاء",
        "t:zombie": "zombi*|zumbi*|زومبي", "t:vampire": "vampir*|مصاص* دماء",
        "t:spy": "spy|spies|espion*|espia*|spion*|agentenfilm*|spie|spia|szpieg*|casus*|ajan*|جاسوس*|تجسس",
        "t:dystopia": "dystopi*|distopi*|post apocal*|postapocal*|apocal*|apokal*|end of the world|fin du monde",
        "t:killer": "serial killer*|tueu* en serie|asesin* en serie|serienmorder*|serienkiller*|seryjn* morder*|assassin* em serie|seri katil*|سفاح*",
        "t:prison": "prison*|carcel*|gefangnis*|knast*|prigione*|carcere|wiezien*|prisao|hapishane*|سجن",
        "t:alien": "alien*|extraterrestre*|ausserirdisch*|kosmit*|obcych|uzayli*",
        "t:dinosaur": "dinosau*|dinozaur*|dinozor*|ديناصور*", "t:shark": "shark*|requin*|tiburon*|haie|haifilm*|hai film*|squalo|squali|rekin*|tubar*|kopekbalig*|kopek balig*|قروش|قرش",
        "t:pirate": "pirate*|pirata*|pirat|piraten*|pirati|piraci|korsan*|قراصنه", "t:martial": "martial art*|arts martiaux|artes marciales|artes marciais|kampfkunst*|arti marziali|sztuk* walki|dovus|kung fu|karate|فنون قتال*",
        "t:boxing": "boxing|boxe|boxeo|boxen|boxfilm*|pugilato|boks*|ملاكمه", "t:mafia": "mafia*|gangster*|مافيا|عصابات",
        "t:survival": "survival|survie|supervivencia|uberleben*|sopravvivenza|przetrwani*|sobrevivencia|hayatta kalma|بقاء", "t:disaster": "disaster*|catastroph*|catastrof*|katastroph*|katastrof*|desastre*|felaket*|كوارث",
        "t:bio": "biopic*|biograph*|biograf*|biyografi*|سيره ذاتيه", "t:magic": "magic|magie|magia|zauber*|sorcier*|wizard*|witch*|buyucu*|سحر",
        "t:sports": "sport|sports|deporte*|deportiv*|sportfilm*|sportif|sportiv*|sportow*|esporte*|spor|رياض*", "t:robot": "robot*|روبوت*",
        "m:feelgood": "feel good|feelgood|qui (fait|font) du bien|para levantar el animo|wohlfuhl*",
        // what was said around it
        unseen: "(that |which )?i (have not|haven t|havent|ve not|have never|ve never|never|didn t|did not) (seen|watched|watch|see)( yet)?|not (yet )?(seen|watched)|unseen|unwatched|(que |qu )?(je |j )?(n )?(ai |a )?(pas|jamais) (encore )?(vu|vus|vue|regarde)|pas encore vu*|(que )?(aun |todavia )?no (he|hemos) visto( aun| todavia)?|(que )?nunca (he visto|vi)|sin ver|(den |die |das )?(ich )?(noch )?(nicht|nie) (gesehen|gesehn)( habe| hab)?|(che )?non ho (ancora |mai )?vist*|mai vist*|(ktorego |ktorych |ktorej )?(jeszcze )?nie (widzialem|widzialam|ogladalem|ogladalam)|(que )?(eu )?(ainda )?nao (vi|assisti)|(que )?nunca (vi|assisti)|(daha once )?izlemedigim|(daha once )?gormedigim|izlenmemis|لم (اشاهدها|اشاهده|اشاهد|اره|ارها)( بعد)?|ما شفت*",
        seen: "(that )?i (have )?already (seen|watched)|(que j ai )?deja vu*|(que )?ya (he visto|vi)|schon gesehen|(che ho )?gia visto|juz widzial*|(que )?ja (vi|assisti)|zaten izledigim",
        best: "best|top rated|highest rated|meilleur*|mieux note*|mejor*|beste|besten|bester|bestbewertet*|miglior*|najleps*|melhor*|en iyi*|افضل|احسن",
        fresh: "new|newest|recent|latest|nouveau*|nouvel|nouvelle*|recent*|nuev*|reciente*|neu|neue|neuen|neuer|neues|neuest*|nuov*|recenti|nowe|nowy|nowa|najnowsz*|novo|novos|nova|novas|yeni*|جديد*|حديث*",
        old: "old|ancien*|vieux|vieil*|viej*|antigu*|alt|alte|alten|alter|vecchi*|stary|stare|starych|antig*|velho*|eski*|قديم*",
        shorter: "under|less than|shorter than|below|at most|max|maximum|moins (de|d)|de moins (de|d)|pas plus (de|d)|inferieur* a|menos de|de menos de|por debajo de|unter|weniger als|kurzer als|hochstens|maximal|meno di|sotto i|al massimo|ponizej|mniej niz|krotsz* niz|do|menos de|com menos de|abaixo de|ate|اقل من|تحت",
        longer: "over|more than|longer than|at least|plus (de|d)|de plus (de|d)|mas de|de mas de|uber|langer als|mehr als|mindestens|piu di|oltre|powyzej|wiecej niz|dluzsz* niz|mais de|com mais de|acima de|اكثر من|اطول من",
        brief: "short|court|courts|courte|courtes|corto|corta|cortos|cortas|kurz|kurze|kurzer|kurzen|kurzes|breve|brevi|krotki*|curto|curta|curtos|kisa|قصير*",
        after: "after|since|apres|depuis|despues (de|del)|desde|nach|seit|dopo( il)?|dal|po|od|depois (de|do)|بعد|منذ", before: "before|avant|antes (de|del)|vor|prima (di|del)|przed|antes (de|do)|قبل",
        // the settings' words
        text: "text|texts|texte|textes|texto|textos|testo|testi|letter|letters|lettre|lettres|letra|letras|schrift*|schreib*|buchstabe*|ecris|ecrire|ecriture|escrib*|escrev*|write|writing|scriv*|scritt*|caratter*|tekst*|pisz|liter|liter[yao]*|czcionk*|font*|yazi|yazilar*|yaziyi|yaz|metin|metni|نص|نصوص|خط|كتابه|اكتب|حروف",
        subs: "(subtitle*|sous titre*|soustitre*|subtitulo*|untertitel*|sottotitol*|napis*|legenda*|altyazi*|alt yazi*|captions?|ترجمه)( text| letters| letras)?",
        bigger: "bigger|larger|big|large|bigger please|increase|enlarge|plus (gros*|grand*)|agrandi*|grossi*|mas grande*|aumenta*|agranda*|grosser*|vergrosser*|piu grand*|ingrandi*|wieksz*|powieksz*|maior*|aumente|aumentar|buyuk|daha buyuk|buyut*|اكبر|كبر|تكبير",
        smaller: "smaller|small|reduce|decrease|plus petit*|reduis*|mas peque*|kleiner*|verkleiner*|piu piccol*|riduci|mniejsz*|zmniejsz*|menor*|diminu*|kucuk|daha kucuk|kucult*|اصغر|صغر|تصغير",
        on: "on|turn on|switch on|enable|activate|active|activer|activa|activar|activate|ein|einschalten|aktivier*|attiva|attivare|accendi|wlacz|ative|ativar|liga|ligar|ligue|ac|acar|etkinlestir|شغل|فعل|تشغيل",
        toosmall: "too small|trop petit*|demasiado peque*|muy peque*|zu klein|troppo piccol*|za mal*|(muito|demasiado) peque*|cok kucuk|صغير* جدا", toobig: "too big|too large|trop (gros*|grand*)|demasiado grande*|zu gross|troppo grand*|za duz*|muito grande*|cok buyuk|كبير* جدا",
        off: "off|turn off|switch off|disable|stop|remove|no more|without|desactive*|desactiver|coupe|couper|enleve*|enlever|arrete*|sans|plus de|quita|quitar|desactiva*|apaga*|sin|ausschalten|deaktivier*|ohne|disattiva*|spegni|togli|senza|wylacz*|bez|desative|desativar|desliga*|desligue|tire|sem|kapat*|عطل|اوقف|ايقاف|اطفئ|بدون",
        auto: "automatic|automatically|by itself|auto|automatique*|tout seul|automaticamente|automatico|automatisch|von selbst|da solo|automatyczn*|sozinho|otomatik|kendiliginden|تلقائيا|تلقائي",
        play: "play|playing|start|starting|lance*|enchaine*|demarre*|reproduc*|reproducir|abspiel*|starte*|riproduc*|avvia*|odtwarza*|reproduz*|toque|oynat*|baslat*",
        audio: "audio|sound|spoken language|son|bande son|langue|langue audio|sonido|idioma|idioma de audio|sprache|ton|tonspur|lingua|lingua audio|jezyk|jezyk dzwieku|idioma do audio|som|ses|ses dili|صوت|لغه( صوت)?",
        orig: "original version|original language|vo|version originale|version original|originalversion|originalton|o ton|versione originale|lingua originale|wersj* oryginaln*|oryginaln*|versao original|orijinal*|لغه اصليه",
        nextep: "next episode*|episode* suivant*|(el )?siguiente episodio|proximo episodio|(die )?nachste folge|nachste episode|(l )?episodio successivo|prossimo episodio|nastepn* odcin*|proximo episodio|sonraki bolum*|حلقه تاليه",
        intro: "intro|intros|generique*|opening*|cabecera*|vorspann*|sigla|sigle|czolowk*|abertura*|jenerik*|مقدمه",
        skip: "skip|passe|passer|saute*|salta*|saltar|omite|omitir|uberspring*|pomij*|pomin|pule|pular|atla*|gec|تخطي|تخط",
        menusound: "(menu|interface|key|button|navigation) sounds?|sons? (de l interface|du menu|des menus|des touches)|sonidos? (del menu|de la interfaz)|menu(tone|toene|klange)|tastentone|suoni (del menu|dell interfaccia)|dzwiek* (menu|interfejsu)|sons (do menu|da interface)|menu sesleri|اصوات قائمه",
        motion: "animation|animations|animacion|animaciones|animationen|animazion*|animacje|animacji|animacoes|animasyon*|حركات",
        sportstab: "sports? tab|onglet sports?|pestana( de)? deportes|sport tab|scheda sport|zakladk* sport*|aba( de)? esportes|spor sekmesi*", guidetab: "guide tab|onglet guide|pestana( de)? guia|guide tab|scheda guida|aba( do)? guia|rehber sekmesi*",
        scores: "scores?|results?|resultats?|ergebnisse|risultat*|wynik*|resultado*|placar*|marcador*|skor*|نتائج", hide: "hide|(i )?(do not|don t|dont) want to see|(je )?(ne )?(veux|voudrais) pas voir|no quiero ver|nicht sehen|non voglio vedere|nie chce widziec|nao quero ver|gormek istemiyorum|masque*|cache*|cacher|oculta*|esconde*|verberg*|versteck*|ausblenden|nascond*|ukryj*|esconda*|oculte*|gizle*|اخف|اخفاء",
        clock: "clock|time|time format|format|horloge|heure|affichage|reloj|hora|formato|uhr|uhrzeit|zeitformat|orologio|ora|formato orario|zegar*|format czasu|relogio|formato de hora|saat|saat bicimi|ساعه|نظام",
        two: "two|both|2|deux|les deux|dos|zwei|due|dwa|dwoch|duas|dois|iki|اثنين", atonce: "at once|at the same time|together|a la fois|en meme temps|a la vez|al mismo tiempo|gleichzeitig|auf einmal|insieme|contemporaneamente|naraz|jednoczesnie|ao mesmo tempo|ayni anda|في نفس وقت",
        "c:yellow": "yellow|jaune*|amarill*|gelb*|giall*|zolt*|amarel*|sari|اصفر|صفراء", "c:white": "white|blanc*|blanco*|weiss*|bianc*|bial*|branc*|beyaz|ابيض|بيضاء", "c:green": "green|vert*|verde*|grun*|zielon*|yesil|اخضر|خضراء",
        // languages and countries: [language|country]
        "l:fr|FR": "french|franca*|frances*|franzosisch*|franzose*|francusk*|fransiz*|فرنسي*", "l:en|": "english|anglais*|ingles|inglesa*|englisch*|inglese|inglesi|angielsk*|ingiliz*|انجليزي*",
        "l:es|ES": "spanish|espagnol*|espanol*|spanisch*|spagnol*|hiszpansk*|espanhol*|ispanyol*|اسباني*", "l:de|DE": "german|allemand*|aleman*|deutsch*|tedesc*|niemieck*|alemao|alemaes|alema|alman*|الماني*|ماني*",
        "l:it|IT": "italian*|italien*|wlosk*|ital*|ايطالي*", "l:pt|PT": "portuguese|portugais*|portugues*|portugiesisch*|portoghes*|portugalsk*|portekiz*|برتغالي*", "l:pl|PL": "polish|polonais*|polac*|polnisch*|polacc*|polsk*|polones*|polonya*|lehce|بولندي*",
        "l:tr|TR": "turkish|turc|turcs|turque*|turco*|turca*|turche|turkisch*|tureck*|turk|turkce|تركي*", "l:ar|": "arabic|arabe|arabisch*|arabo|araba|arabsk*|arapca|عربي*", "l:ja|JP": "japan*|japon*|giappones*|ياباني*", "l:ko|KR": "korean*|coreen*|corean*|koreansk*|kore|koreli|كوري*",
        "l:ru|RU": "russian|russe|russes|ruso|rusa|russisch*|russo|russa|rosyjsk*|rusca|rus|روسي*", "l:hi|IN": "indian|indien*|indio*|hindi|bollywood|indisch*|indyjsk*|indian*|hint|هندي*",
        "l:|US": "american*|americain*|amerikan*|amerykansk*|امريكي*", "l:|GB": "british|britannique*|britanic*|britisch*|brytyjsk*|بريطاني*", "l:|BR": "brazilian*|bresilien*|brasilen*|brasilian*|brasileir*|brazylijsk*|brezilya|برازيلي*", "l:|MX": "mexican*|mexicain*|mexikan*|messican*|meksyk*|meksika|مكسيكي*",
        "l:|EG": "egyptian*|egyptien*|egipci*|agyptisch*|egizian*|egipsk*|misir|مصري*", "l:sv|SE": "swedish|suedois*|suec*|schwedisch*|svedes*|szwedzk*|isvec*",
        // pages
        open: "open|go|ouvre|ouvrir|va|aller|affiche|abre|abrir|ve|ir|offne|offnen|geh|gehe|zu|apri|aprire|vai|otworz|idz|przejdz|ac|abra|vamos|git|goster|افتح|اذهب",
        "p:home": "home|home page|accueil|page d accueil|inicio|startseite|strona glowna|pagina inicial|ana sayfa|رئيسيه|صفحه رئيسيه", "p:live": "live tv|live|tv en direct|(les )?chaines|(los )?canales|tv en vivo|(die )?sender|kanale|(i )?canali|tv in diretta|kanaly|telewizja|(os )?canais|tv ao vivo|kanallar|canli tv|قنوات|بث مباشر",
        "p:guide": "guide|tv guide|(le )?guide tv|(le )?programme tv|guia|guia tv|guia de tv|programmfuhrer|tv programm|fernsehprogramm|guida|guida tv|przewodnik|program tv|rehber|tv rehberi|yayin akisi|دليل|دليل برامج", "p:sports": "sport|sports|deportes|esportes|spor|رياضه",
        "p:settings": "settings|reglages|parametres|ajustes|configuracion|einstellungen|impostazioni|ustawienia|configuracoes|ayarlar*|اعدادات", "p:history": "history|watch history|historique|historial|verlauf|cronologia|historia ogladania|historico|izleme gecmisi|gecmis|سجل( مشاهده)?",
        "p:mylist": "my list|ma liste|mi lista|meine liste|(la )?mia lista|moja lista|moja liste|minha lista|listem|قائمتي", "p:favorites": "favorites|favourites|(mes |les )?favoris|favoritos|favoriten|preferiti|ulubione|favoriler|favorilerim|مفضله",
        "p:recordings": "recordings|enregistrements|grabaciones|aufnahmen|registrazioni|nagrania|gravacoes|kayitlar|kayitlarim|تسجيلات", "p:profiles": "profile|profiles|profil|profils|perfil|perfiles|profili|profilo|perfis|profiller|ملفات شخصيه",
        "p:words": "my words|mes mots|mis palabras|meine worter|(le )?mie parole|moje slowa|moja slowka|minhas palavras|kelimelerim|كلماتي", "p:account": "account|my account|compte|mon compte|cuenta|mi cuenta|konto|mein konto|conta|minha conta|hesap|hesabim|حساب|حسابي",
        "p:search": "search|recherche|buscar|suche|ricerca|szukaj|busca|arama|بحث",
        // a program: be told, record, follow
        remind: "(tell|warn|notify|alert) me (when|if|before)|remind me( when| about| of| that)?|let me know (when|if)|previen* moi (quand|si|des que|lorsque)|rappelle moi( quand)?|avertis moi (quand|si)|dis moi quand|avisame( cuando| si)?|recuerdame( cuando)?|(sag|gib) mir (bescheid )?(wenn|wann|sobald)|erinner* mich( an| wenn)?|benachrichtig* mich wenn|avvisami( quando| se)?|ricordami( quando| di)?|(powiadom|zawiadom) mnie( kiedy| gdy| jak)?|przypomnij mi( kiedy| gdy| o)?|daj mi znac (kiedy|gdy|jak)|(me )?avise( me)?( quando| se)?|me avisa quando|(me )?lembre( me)?( quando| de)?|haber ver|hatirlat|ذكرني( ب| عندما)?|اخبرني عندما|نبهني عندما|اعلمني عندما",
        airs: "plays|play|is playing|is on|comes on|starts|joue|jouent|passe|passent|commence|commencent|juega|juegan|juegue|jueguen|empieza|empiece|sale|spielt|spielen|lauft|kommt|beginnt|gioca|giocano|inizia|gra|graja|leci|zaczyna|joga|jogam|jogar|jogarem|comeca|comecar|passa|(maci )?(oynadiginda|oynayinca|basladiginda|baslayinca|oynarken)|mac yapinca|يلعب|تلعب|يبدا|تبدا",
        record: "record|enregistre*|enregistrer|graba|grabar|grabame|nimm|aufnehmen|aufzeichnen|zeichne|registra|registrare|nagraj|nagrywaj|grave|gravar|kaydet|kaydeder|سجل",
        follow: "follow|suivre|suis l equipe|sigue a|seguir (a|al)|folge|folgen|segui( la| il)?|sledz|obserwuj|siga( o)?|takip et|تابع",
        tonight: "tonight|this evening|ce soir|esta noche|heute abend|stasera|questa sera|dzis wieczorem|dzisiaj wieczorem|hoje a noite|esta noite|bu aksam|bu gece|ليله|مساء|هذا مساء", tomorrow: "tomorrow|demain|manana|morgen|domani|jutro|amanha|yarin|غدا", now: "right now|maintenant|ahora|jetzt|adesso|teraz|agora|simdi|الان|لان",
        search: "search( for)?|find|play|watch|cherche*|recherche|mets|lance|regarder|busca|buscar|pon|suche( nach)?|such|cerca|metti|szukaj|znajdz|procure|procurar|busque|assistir|ara|ابحث عن|شاهد", like: "(something |movies? |films? |series )?(like|similar to)|(quelque chose |films? |series? )?(comme|du genre de|dans le genre de)|(algo |peliculas? )?(como|parecid* a)|(etwas |filme? )?(wie|ahnlich wie)|(qualcosa |film )?(come|simile a)|(cos |film* )?(jak|podobn* do)|(algo |filmes? )?(como|parecid* com)|مثل",
        withp: "with|starring|avec|con|mit|z udzialem|com|مع",
        event: "(next )?(game*|match*|episode*)|(prochain* )?match*|(proximo )?partido*|(nachste* )?spiel*|(prossima )?partit*|(nastepn* )?mecz*|(proximo )?jogo*|maci|macini|مباراه|مباريات",
        why: "why|pourquoi|por que|porque|warum|wieso|weshalb|perche|dlaczego|czemu|neden|niye|لماذا|ليش",
        // problems
        "e:async": "out of sync|not in sync|sound (is )?(late|early|delayed|behind)|son (est )?(decale|en retard|en avance)|decalage du son|sonido desfasado|desincronizad*|ton (ist )?(versetzt|verzogert)|nicht synchron|asynchron|audio (e )?(sfasato|fuori sincrono)|fuori sincrono|dzwiek (jest )?(opoznion*|niezsynchronizowan*)|som (esta )?(atrasado|adiantado)|fora de sincronia|ses (senkron* degil|gecikiyor|geride)|صوت متاخر|صوت غير متزامن",
        "e:subslate": "subtitle* (are |is )?(late|early|out of sync|delayed)|sous titres (sont )?(en retard|en avance|decales)|subtitulos (van |estan )?(tarde|adelantados|desfasados|atrasados)|untertitel (sind |kommen )?(zu spat|zu fruh|versetzt)|sottotitoli (sono )?(in ritardo|in anticipo|sfasati)|napisy (sa )?(opoznion*|spoznion*|za pozno|za wczesnie)|legendas (estao )?(atrasadas|adiantadas)|altyazi* (gec geliyor|gecikiyor|kaymis|kayik)|ترجمه متاخره",
        "e:nosound": "no (sound|audio)|(there is )?no sound|(je |j |il )?(n )?(y )?(ai |a )?(pas|plus|aucun) (de )?son|(no hay|sin) (sonido|audio)|no se oye( nada)?|(es gibt )?kein* ton|(non c e|nessun) (audio|suono)|non si sente( niente| nulla)?|(nie ma|brak) dzwieku|nic nie slychac|(nao tem|sem|nao ha) (som|audio)|ses (yok|gelmiyor|cikmiyor)|لا (يوجد )?صوت|ما في صوت",
        "e:black": "black screen|(picture|screen|image) is (all )?black|(image|ecran) (est )?(toute? )?noire?|imagen (esta |se ve )?(en )?negr*|bild (ist |bleibt )?schwarz|(obraz|ekran) (jest )?czarny|tela (esta |fica )?preta|ekran (siyah|karardi)|no (picture|image|video)|ecran noir|(je |j |il )?(n )?(y )?(ai |a )?(pas|plus|aucune) (d )?image|pantalla negra|sin imagen|no hay imagen|schwarzer bildschirm|kein bild|schermo nero|nessuna immagine|non si vede( niente| nulla)?|czarny ekran|(brak|nie ma) obrazu|tela preta|sem imagem|siyah ekran|goruntu yok|شاشه سوداء|لا (توجد )?صوره",
        "e:stutter": "stutter*|choppy|lags?|lagging|laggy|freez*|is frozen|buffer*|jerk*|keeps? (stopping|cutting)|saccade*|rame|ramer|fige|freeze|charge sans arret|coupe tout le temps|se corta|entrecorta*|se congela|se traba|va a tirones|ruckel*|hangt|stockt|bleibt stehen|va a scatti|si blocca|scatta|zacina|przycina|tnie|trava|travando|engasga|takiliyor|donuyor|kasiyor|يتقطع|تتقطع|تقطيع|يتجمد|يعلق",
        "e:blurry": "blurry|blurred|pixelated|not sharp|floue?s?|pixelise*|borros*|pixelad*|unscharf|verschwommen|pixelig|sfocat*|sgranat*|rozmazan*|niewyrazn*|embacad*|desfocad*|borrad*|bulanik|net degil|ضبابي*|غير واضح*",
        "e:slow": "(apl tv |the app |app )?(is )?(so |too |very )?slow|(l appli )?(est )?(trop |tres |si )?lente?|(va |es )?(muy |tan )?lent[oa]|(ist )?(so |zu |sehr )?langsam|(e )?(troppo |molto |cosi )?lent[oa]|(jest )?(tak |za |bardzo )?wolno|wolna|(esta )?(muito |tao )?lent[oa]|(cok )?yavas|بطيء*",
        "e:volume": "volume|louder|quieter|turn (it|the sound) (up|down)|plus fort|moins fort|(monte|baisse|augmente|diminue) (le )?(son|volume)|volumen|mas alto|mas bajo|lauter|leiser|lautstarke|alza(re)? il volume|abbassa(re)? il volume|glosniej|ciszej|glosnosc|mais alto|mais baixo|sesi (ac|kis|yukselt|azalt)|ارفع صوت|اخفض صوت"
    };
    var RE = {}, SMALL = null;
    // "*": any ending; a word is a run between spaces
    function rx(k) { return RE[k] || (RE[k] = new RegExp("(^| )(?:" + L[k].replace(/\*/g, "[^ ]*") + ")(?= |$)", "g")); }
    function small(w) {
        if (!SMALL) { SMALL = {}; L.small.split(" ").forEach(function (x) { SMALL[x] = 1; }); }
        return SMALL[w] === 1;
    }
    // Arabic: the article and what sticks to it off each word, its digits as ours
    var AR = /[\u0600-\u06ff]/, AR_PRE = /^(وال|بال|فال|كال|لل|ال)(?=[\u0600-\u06ff]{2})/;
    function norm(s) {
        s = String(s || "").replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x660); });
        s = TV.smart.fold(s);
        return AR.test(s) ? s.split(" ").map(function (w) { return AR.test(w) ? w.replace(AR_PRE, "") : w; }).join(" ") : s;
    }
    /* One reading of the sentence: take(word group) takes it out and says whether it was there; left(): what no group
       took, without the small words */
    function Read(text) { this.took = this.keys = ""; this.said = String(text || "").trim(); this.rest = norm(text).replace(/^(show( me| us)?|t as pas|tu (n )?as pas|(vous n )?avez vous pas|vous avez pas|no tienes)(?= )/, ""); }      // ("show me": not a TV show)
    Read.prototype.take = function (k) {
        var hit = "", r = rx(k);
        r.lastIndex = 0;
        this.rest = this.rest.replace(r, function (m) { hit = hit || m.trim(); return " \u0001"; });
        if (hit) { this.took += " " + hit; this.keys += " " + k; }
        return hit;
    };
    // the groups "g:", "t:"...: which of them were said (in the order of L), n at most
    Read.prototype.each = function (pre, n) {
        var out = [], k;
        for (k in L) if (k.indexOf(pre) === 0 && out.length < n && this.take(k)) out.push(k.slice(pre.length));
        return out;
    };
    Read.prototype.num = function (re, fn) { var ok = false; this.rest = this.rest.replace(re, function () { var a = arguments; if (fn.apply(null, a) === false) return a[0]; ok = true; return " \u0001"; }); return ok; };
    Read.prototype.left = function () { return this.rest.split(/[ \u0001]+/).filter(function (w) { return w && !small(w); }); };
    // the words nobody took, as the person wrote them: one run of them, the small ones at its ends off
    Read.prototype.name = function () {
        var runs = this.rest.split("\u0001").map(function (r) {
            var w = r.split(" ").filter(Boolean);
            while (w.length && small(w[0])) w.shift();
            while (w.length && small(w[w.length - 1])) w.pop();
            return w;
        }).filter(function (w) { return w.length; });
        if (runs.length !== 1 || runs[0].length > 6) return "";
        var want = runs[0].join(" "), o = this.said.split(/\s+/), i, j, f;
        // (the second time, "l'Inter": the name without what is stuck to it)
        for (var stuck = 0; stuck < 2; stuck++) for (i = 0; i < o.length; i++) for (j = i; j < o.length && j < i + 7; j++) {
            f = o.slice(i, j + 1).join(" ");
            if (stuck) f = f.replace(/^[A-Za-z]{1,5}['\u2019]/, "");
            if (norm(f) === want) return f.replace(/^[^\w\u00c0-\uffff]+|[?!.,;:\u061f"\u00bb\u201d]+$/g, "");
        }
        return want;
    };
    var DEC = { 2: 1920, 3: 1930, 4: 1940, 5: 1950, 6: 1960, 7: 1970, 8: 1980, 9: 1990, 0: 2000, 1: 2010 };
    var WORDDEC = [[1980, /(^| )(the )?(eighties|annees quatre vingts?|ochenta|oitenta|achtzigern?( jahre)?|anni ottanta|lat osiemdziesiatych|seksenler|ثمانينات)(?= |$)/g], [1990, /(^| )(the )?(nineties|annees quatre vingt dix|noventa|neunzigern?( jahre)?|anni novanta|lat dziewiecdziesiatych|doksanlar|تسعينات)(?= |$)/g],
                   [1970, /(^| )(the )?(seventies|annees soixante dix|setenta|siebzigern?( jahre)?|anni settanta|lat siedemdziesiatych|yetmisler|سبعينات)(?= |$)/g], [1960, /(^| )(the )?(sixties|annees soixante|sesenta|sessenta|sechzigern?( jahre)?|anni sessanta|lat szescdziesiatych|ستينات)(?= |$)/g]];
    var MIN_W = "(?:minutes?|mins?|mn|minuten|minuti|minutos?|minut|minuty|dakika|dakikadan|dakikanin|dakikalik|dk|دقيقه|دقائق)", HOUR_W = "(?:hours?|h|hr|hrs|heures?|horas?|stunden?|std|ore|ora|godzin[ay]?|saat|saatten|saatlik|ساعه|ساعات)";
    var N_W = { one: 1, an: 1, une: 1, una: 1, uma: 1, un: 1, eine: 1, einer: 1, einen: 1, bir: 1, two: 2, deux: 2, dos: 2, zwei: 2, due: 2, dwie: 2, dwoch: 2, duas: 2, iki: 2, three: 3, trois: 3, tres: 3, drei: 3, tre: 3, trzy: 3, uc: 3 };

    // the figures: seen or not, years, a length
    function readFigures(r, o) {
        var n = 0, dir = "";
        if (r.take("unseen")) o.seen = "no"; else if (r.take("seen")) o.seen = "yes";
        // years: a decade, two years, a year with a word before it
        WORDDEC.slice(1, 3).concat(WORDDEC.slice(0, 1), WORDDEC.slice(3)).forEach(function (d) { if (!o.from && r.num(d[1], function () { return true; })) { o.from = d[0]; o.to = d[0] + 9; } });
        if (!o.from) r.num(/(^| )(?:the |les |los |las |die |der |den |gli |i |os |anos |annees |anni |lat |lata |jaren |sene )*(19|20)?([0-9])0 ?(?:s|er|ern|ies|lar|lardan|larin|ler|lerden|lerin|jahre|jahren|yillar|yillari|yillarin)( jahre[n]?| yillar\w*)?(?= |$)/g, function (a, b, c, d) { o.from = c ? +(c + d + "0") : DEC[d]; o.to = o.from + 9; });
        if (!o.from) r.num(/(^| )(?:annees|anos|los|los anos|anni|gli anni|lat|lata|os anos|سنوات) (19|20)?([0-9])0(?= |$)/g, function (a, b, c, d) { o.from = c ? +(c + d + "0") : DEC[d]; o.to = o.from + 9; });
        if (!o.from) r.num(/(^| )(?:between|entre|zwischen|tra il|tra|fra|miedzy|بين)? ?((?:19|20)\d\d) (?:and|et|y|und|e|e il|a|to|bis|do|ve|و) ?((?:19|20)\d\d)(?: arasi\w*)?(?= |$)/g, function (a, b, c, d) { o.from = Math.min(+c, +d); o.to = Math.max(+c, +d); });
        if (!o.from) r.num(/(^| )((?:19|20)\d\d)(?: (?:sonrasi|sonra|ten sonra|den sonra|dan sonra))(?= |$)/g, function (a, b, c) { o.from = +c; });
        if (!o.from) r.num(/(^| )((?:19|20)\d\d)(?: (?:oncesi|den once|dan once|ten once))(?= |$)/g, function (a, b, c) { o.to = +c - 1; });
        if (!o.from && !o.to && /(^| )(19|20)\d\d(?= |$)/.test(r.rest)) {
            dir = r.take("after") ? "a" : r.take("before") ? "b" : "";
            r.num(/(^| )((?:19|20)\d\d)(?= |$)/g, function (a, b, c) { if (n++) return false; if (dir !== "b") o.from = +c; if (dir !== "a") o.to = dir === "b" ? +c - 1 : +c; });
        }
        // the length
        var m = 0;
        r.num(new RegExp("(^| )(\\d) ?h ?(\\d\\d)(?= |$)", "g"), function (a, b, c, d) { m = +c * 60 + +d; });
        if (!m) r.num(new RegExp("(^| )(?:(\\d{1,2})|(" + Object.keys(N_W).join("|") + ")) ?" + HOUR_W + "(?= |$)", "g"), function (a, b, c, d) { m = (c ? +c : N_W[d]) * 60; });
        if (!m) r.num(/(^| )ساعتين(?= |$)/g, function () { m = 120; });
        if (!m) r.num(new RegExp("(^| )(\\d{2,3}) ?" + MIN_W + "(?= |$)", "g"), function (a, b, c) { m = +c; });
        if (m) {
            if (r.take("longer") || r.num(/(^| )(uzun|fazla)(?= |$)/g, function () { return true; })) o.min = m;
            else if (r.take("shorter") || r.take("brief") || r.num(/(^| )(altinda|az)(?= |$)/g, function () { return true; })) o.max = m;
            else { o.min = Math.max(5, m - 10); o.max = m + 10; }
        }
        return o;
    }
    function readFind(r) {
        var o = readFigures(r, { do: "find" }), k, i;
        if (!o.max && !o.min && r.take("brief")) o.max = 95;
        k = r.each("m:", 1); if (k.length) o.mood = k[0];
        k = r.each("t:", 2); if (k.length) o.themes = k;
        k = r.each("g:", 3); if (k.length) o.genres = k;
        for (k in L) if (k.indexOf("l:") === 0 && k.split("|")[1] && !o.country && r.take(k)) o.country = k.split("|")[1];
        if (r.take("best")) o.sort = "best"; else if (r.take("fresh")) o.sort = "new";
        if (r.take("old") && !o.to) o.to = new Date().getFullYear() - 40;
        r.take("tonight");
        i = r.take("movies") || /film/.test(r.took); k = r.take("series");          // ("Horrorfilme": one word)
        o.kind = i && k ? "any" : i ? "movies" : k ? "series" : "any";
        return o;
    }
    var TRY = {
        explain: function (r) {
            var why = r.take("why"), p = r.each("e:", 1)[0];
            if (!p) return null;
            // "a slow movie" is a wish, "the app is slow" is not
            if (p === "slow" && !why && !/(^| )(app|apl|appli|application|aplicacion|aplicativo|applicazione|aplikacja|uygulama|تطبيق)(?= |$)/.test(norm(r.said))) return null;
            return { do: "explain", problem: p, _left: r.left().length <= (why ? 4 : 1) ? 0 : 1 };
        },
        go: function (r) {
            r.take("open");
            var p = r.each("p:", 1)[0] || (r.take("movies") ? "movies" : r.take("series") ? "series" : "");
            return p ? { do: "go", page: p } : null;
        },
        set: function (r, lang) {
            var o = { do: "set" }, k, c, off, on;
            if (r.take("menusound")) o.set = "sounds";
            else if (r.take("intro")) { if (!r.take("skip")) return null; o.set = "skipIntro"; r.take("auto"); o.val = r.take("off") ? "off" : "auto"; return o; }
            else if (r.take("nextep")) { o.set = "autoNext"; r.take("play"); if (r.take("off")) o.val = "off"; if (r.take("auto") && !o.val) o.val = "on"; if (!o.val && r.take("on")) o.val = "on"; r.take("play"); return o.val ? o : null; }
            else if (r.take("sportstab")) o.set = "sportsTab";
            else if (r.take("guidetab")) o.set = "guideTab";
            else if (r.take("scores")) { if (!r.take("hide")) return null; return { do: "set", set: "spoilerFree", val: "on" }; }
            else if (r.take("subs")) {
                if (r.take("two")) { r.take("atonce"); off = r.take("off"); r.take("on"); return { do: "set", set: "subDual", val: off ? "off" : "on" }; }
                if (r.take("toosmall") || !r.take("toobig") && r.take("bigger")) return { do: "set", set: "subSize", val: "up" };
                if (/toobig/.test(r.keys) || r.take("smaller")) return { do: "set", set: "subSize", val: "down" };
                c = r.each("c:", 1)[0]; if (c) return { do: "set", set: "subColor", val: c };
                for (k in L) if (k.indexOf("l:") === 0 && k.charAt(2) !== "|" && r.take(k)) { r.take("on"); return { do: "set", set: "subLang", val: k.slice(2, 4) }; }
                off = r.take("off"); on = r.take("on");
                return off ? { do: "set", set: "subLang", val: "off" } : on ? { do: "set", set: "subLang", val: lang } : null;
            } else if (r.num(/(^| )(12|24) ?(?:h|hours?|hour|heures?|horas?|stunden|ore|godzin\w*|saat|saatlik|ساعه)?(?= |$)/g, function (a, b, n) { o.val = n; })) { if (!r.take("clock")) return null; o.set = "timeFormat"; return o; }
            else if (r.take("text")) { o.set = "textSize"; o.val = r.take("toosmall") ? "up" : r.take("toobig") ? "down" : r.take("bigger") ? "up" : r.take("smaller") ? "down" : ""; return o.val ? o : null; }
            else if (r.take("motion")) o.set = "motion";
            else {
                if (r.take("orig")) { r.take("audio"); r.take("movies"); r.take("series"); return { do: "set", set: "audioLang", val: "orig" }; }
                if (!r.take("audio")) return null;
                for (k in L) if (k.indexOf("l:") === 0 && k.charAt(2) !== "|" && r.take(k)) return { do: "set", set: "audioLang", val: k.slice(2, 4) };
                return null;
            }
            off = r.take("off") || r.take("hide"); on = r.take("on");
            o.val = off ? "off" : on ? "on" : "";
            return o.val ? o : null;
        },
        program: function (r) {
            var o = { do: r.take("remind") ? "remind" : r.take("follow") ? "follow" : r.take("record") ? "record" : "" }, w;
            if (!o.do) return null;
            if (o.do !== "follow") { w = r.take("tonight") ? "tonight" : r.take("tomorrow") ? "tomorrow" : r.take("now") ? "now" : ""; if (w) o.when = w; r.take("airs"); }
            r.take("event");
            o.what = r.name();
            if (!o.what || o.what.split(/\s+/).length > 4) return null;
            o._left = 0;
            return o;
        },
        find: function (r) {
            var o, who, m;
            // "Dark gibi bir dizi": in Turkish, the name comes first
            m = /^(.+?) gibi(?= |$)/.exec(r.rest);
            if (m) { who = new Read(r.said); who.rest = m[1]; r.rest = r.rest.slice(m[0].length); o = readFind(r); o.like = who.name(); if (o.like && !readsAsWords(m[1])) { o._left = r.left().length; return o; } r = new Read(r.said); }
            // "something like Dark", "a movie with Tom Hanks": a name after it, everything before it understood
            m = (rx("like").lastIndex = 0, rx("like").exec(r.rest));
            if (m && r.rest.slice(m.index + m[0].length).trim()) {
                var before = new Read(""); before.rest = r.rest.slice(0, m.index);
                o = readFind(before); o._left = before.left().length;
                var after = new Read(r.said); after.rest = r.rest.slice(m.index + m[0].length); readFigures(after, o); o.like = after.name();
                if (!o._left && o.like && o.like.split(/\s+/).length <= 5 && !readsAsWords(after.rest)) return o;
            }
            if (m) r.take("like");
            o = readFind(r);
            if (r.left().length) {
                m = (rx("withp").lastIndex = 0, rx("withp").exec(r.rest));
                if (m) {
                    who = new Read(r.said); who.rest = r.rest.slice(m.index + m[0].length); r.rest = r.rest.slice(0, m.index);
                    o._left = r.left().length; o.person = who.name();
                    if (!o.person || o.person.split(/\s+/).length < 2 || o.person.split(/\s+/).length > 4) { delete o.person; o._left = 1; }
                }
            }
            return check(clean(o)) ? o : null;
        },
        search: function (r) {
            if (!r.take("search")) return null;
            r.take("movies"); r.take("series");
            var w = r.name();
            return w && w.split(/\s+/).length < 5 ? { do: "search", what: w, _left: 0 } : null;
        }
    };
    // a name made only of words we know ("something like a comedy") is no name
    function readsAsWords(s) { var r = new Read(""); r.rest = s; readFind(r); return !r.left().length; }
    function clean(o) { var c = {}, k; for (k in o) if (k !== "_left") c[k] = o[k]; if (c.kind === "any") delete c.kind; return c; }
    /* { order, sure }: the order this sentence is, null when none; sure: every word of it was understood. Unsure ones
       (a wish with a word nobody knows) are for the server, or done with what was understood when there is none. */
    function understand(text, lang) {
        var part = null, k, r, o, left;
        lang = lang || TV.lang || "en";
        text = String(text || "").slice(0, 160);
        if (norm(text).length < 2) return { order: null, sure: false };
        var order = ["explain", "go", "set", "program", "find", "search"];
        for (var i = 0; i < order.length; i++) {
            k = order[i];
            r = new Read(text);
            o = TRY[k](r, lang);
            if (!o) continue;
            left = o._left !== undefined ? o._left : r.left().length;
            o = check(clean(o));
            if (!o) continue;
            if (!left) {
                // "find Heat": no wish in it, a title; "find me a comedy": a wish
                return { order: o, sure: true };
            }
            if (k === "find" && !part) part = o;
        }
        return { order: part, sure: false };
    }

    /* ---------- in words: what was understood, in one line ---------- */
    // the sentence in its language's own quotation marks
    var MARKS = { fr: "\u00ab\u00a0|\u00a0\u00bb", es: "\u00ab|\u00bb", ar: "\u00ab|\u00bb", de: "\u201e|\u201c", pl: "\u201e|\u201d" };
    function quoted(s) { return (MARKS[TV.lang] || "\u201c|\u201d").split("|").join(s); }
    function sayIt(o) {
        var out = [];
        if (o.do === "find") {
            if (o.kind && o.kind !== "any") out.push(o.kind === "movies" ? T("Movies") : T("Series"));
            (o.themes || []).forEach(function (t) { out.push(THEMES[t][1]); });
            (o.genres || []).forEach(function (g) { out.push(GENRES[g][2]); });
            if (o.mood) out.push(MOODS[o.mood][4]);
            if (o.like) out.push(T("Like “{title}”", { title: o.like }));
            if (o.person) out.push(T("With {name}", { name: o.person }));
            if (o.country) out.push(country(o.country));
            if (o.from && o.to) out.push(o.from === o.to ? String(o.from) : o.from + " - " + o.to); else if (o.from) out.push(T("Since {y}", { y: o.from })); else if (o.to) out.push(T("Until {y}", { y: o.to }));
            if (o.max && o.min) out.push(T("{a} to {b} min", { a: o.min, b: o.max })); else if (o.max) out.push(T("Up to {n} min", { n: o.max })); else if (o.min) out.push(T("At least {n} min", { n: o.min }));
            if (o.seen) out.push(o.seen === "no" ? T("Not Watched Yet") : T("Already Watched"));
            if (o.sort === "best") out.push(T("Best Rated")); else if (o.sort === "new") out.push(T("Newest"));
        } else if (o.do === "set") out.push(SET[o.set].n + ": " + labelOf(o.set, o.val));
        else if (o.do === "go") out.push(PAGES[o.page][0]);
        else if (o.do === "explain") out.push(PROBLEMS[o.problem][0]);
        else { out.push(o.what); if (o.when) out.push(WHEN[o.when]); }
        return out.join("  \u00b7  ");
    }
    function country(c) { try { if (global.Intl && global.Intl.DisplayNames) return new global.Intl.DisplayNames([TV.locale], { type: "region" }).of(c); } catch (e) {} return (TV.epg && TV.epg.countryName && TV.epg.countryName(c)) || c; }

    /* ---------- doing it ---------- */
    function kid() { return !!(TV.profiles && TV.profiles.isKid()); }
    function locked() { return kid() || !!(TV.settingsCode() && !(TV.settingsOpenUntil > Date.now())); }
    function run(o, said) {
        TV.log("ask: " + o.do + (o.set ? " " + o.set : "") + (o.page ? " " + o.page : "") + (o.problem ? " " + o.problem : ""));       // never the sentence
        if (o.do === "find") { find(o, said); return; }
        if (o.do === "set") { change(o); return; }
        if (o.do === "explain") { explain(o.problem); return; }
        if (o.do === "search") { if (TV.person.isOpen()) TV.person.close(); TV.shell.go("search", true); TV.search.ask(o.what); return; }
        if (o.do === "go") {
            if (kid() && /^(settings|history|account|profiles|remote|sports)$/.test(o.page) || PAGES[o.page][1]() === false) TV.toast(T("“{page}” has nothing to show here.", { page: PAGES[o.page][0] }));
            return;
        }
        program(o);
    }
    function change(o) {
        var s = SET[o.set], was = TV.pref(o.set), had = nowOf(o.set);
        if (locked()) { TV.toast(T("The settings are locked on this profile."), true); return; }
        if (s.no && s.no()) { TV.toast(T("This screen does not have that setting.")); return; }
        function put(v) { TV.setPref(o.set, v); if (s.after) s.after(); again(); }
        if (had === o.val) { TV.alert({ title: s.n, message: T("Already set to “{value}”.", { value: labelOf(o.set, o.val) }) }); return; }
        put(o.val);
        TV.alert({ title: s.n, message: labelOf(o.set, had) + (TV.RTL ? "  \u2190  " : "  \u2192  ") + labelOf(o.set, o.val) + (/^sub(Lang|Dual)$|^audioLang$/.test(o.set) ? "\n\n" + T("For the next movie or episode you start.") : ""),
            buttons: [{ label: T("OK") }, { label: T("Undo"), run: function () { put(was === undefined ? had : was); TV.toast(T("{setting}: {value} again", { setting: s.n, value: labelOf(o.set, had) })); } }] });
    }
    // the page behind shows the new value (Settings' rows)
    function again() { if (TV.shell && TV.shell.current && TV.shell.current() === "settings" && TV.settingsApply && TV.settingsApply.redraw) TV.settingsApply.redraw(); }
    // what the player saw of the last video, when it can tell something about the problem
    function facts(p) {
        var s = TV.player && TV.player.current && TV.player.current() ? TV.player.stats() || {} : {}, out = [];
        if (!/^(stutter|blurry|black|nosound)$/.test(p)) return "";
        if (s.w) out.push(s.w + " \u00d7 " + s.h);
        if (+s.vbitrate > 0) out.push(T("Video Bitrate") + " " + (s.vbitrate / 1e6).toFixed(1) + " Mb/s");
        if (+s.bandwidth > 0) out.push(T("Connection Speed") + " " + (s.bandwidth / 1e6).toFixed(0) + " Mb/s");
        if (+s.dropped > 0) out.push(T("Dropped Frames") + " " + s.dropped);
        return out.length ? "\n\n" + T("What plays now: {facts}", { facts: out.join("  \u00b7  ") }) : "";
    }
    function explain(p) {
        var x = PROBLEMS[p], b = [{ label: T("OK") }];
        if (p === "slow" && !locked() && !TV.pref("reduceMotion")) b.push({ label: T("Reduce Motion"), run: function () { change({ do: "set", set: "reduceMotion", val: true }); } });
        if (p === "stutter" && !locked() && (TV.TIZEN || (TV.ANDROID && global.APLAndroid && global.APLAndroid.canBuffer)) && TV.pref("liveBuffer") !== "long")
            b.push({ label: T("Live Buffer") + ": " + T("Long"), run: function () { TV.setPref("liveBuffer", "long"); TV.toast(T("Live Buffer") + ": " + T("Long")); } });
        TV.alert({ title: x[0], message: x[1] + facts(p), buttons: b });
    }

    /* ---------- titles, in your own playlists ---------- */
    // TMDB's own filter for a wish (nothing of you in it: not what you saw, nor what you have)
    function query(kind, o) {
        var tv = kind === "tv", q = [], g = [], kw = [], d = tv ? "first_air_date" : "primary_release_date", mood = o.mood && MOODS[o.mood];
        (o.genres || []).forEach(function (n) {
            var v = GENRES[n][tv ? 1 : 0];
            if (v === "x") { g.push("16"); q.push("with_original_language=ja"); } else if (v.indexOf("k:") === 0) kw.push(v.slice(2)); else if (v) g.push(v); else g.push("none");
        });
        if (g.indexOf("none") >= 0) return null;                          // no movie is reality TV
        (o.themes || []).forEach(function (n) { kw.push(THEMES[n][0]); });
        if (mood) { if (mood[tv ? 1 : 0]) g.push(mood[tv ? 1 : 0]); if (mood[2] && (tv || !mood[0])) kw.push(mood[2]); }
        // TMDB reads "," as and, "|" as or, never both: with several groups, the first of each
        function all(l) { return l.length === 1 ? l[0] : l.map(function (x) { return x.split("|")[0]; }).join(","); }
        if (g.length) q.push("with_genres=" + all(g));
        if (kw.length) q.push("with_keywords=" + all(kw));
        if (o.from) q.push(d + ".gte=" + o.from + "-01-01");
        if (o.to) q.push(d + ".lte=" + o.to + "-12-31");
        if (o.min || o.max) q.push("with_runtime.gte=" + (o.min || (tv ? 5 : 40)));
        if (o.max) q.push("with_runtime.lte=" + o.max);
        if (o.country) q.push("with_origin_country=" + o.country);
        if (o._who && !tv) q.push("with_people=" + o._who.id);
        if (mood && mood[3]) q.push("vote_average.gte=" + mood[3]);
        q.push("sort_by=" + (o.sort === "best" ? "vote_average.desc" : o.sort === "new" ? d + ".desc" : "popularity.desc"));
        q.push("vote_count.gte=" + (o._who ? 5 : o.sort === "best" ? (tv ? 150 : 400) : tv ? 20 : 50), "include_adult=false");
        if (o.sort === "new") q.push(d + ".lte=" + new Date().toISOString().slice(0, 10));
        return q.join("&");
    }
    function lists(o) {
        var M = TV.meta, kinds = o.kind === "movies" ? ["movie"] : o.kind === "series" ? ["tv"] : ["movie", "tv"];
        function brief(r) { return { id: r.id, t: r.title || r.name || "", o: r.original_title || r.original_name || "", y: parseInt(String(r.release_date || r.first_air_date || "").slice(0, 4), 10) || 0, v: r.vote_average || 0, n: r.vote_count || 0 }; }
        function fits(r) { return !(o.from && r.y < o.from) && !(o.to && r.y > o.to); }
        if (o.like) return M.searchTitles(o.like).then(function (l) {
            var f = TV.smart.fold, want = f(o.like), hit = l.filter(function (x) { return f(x.t) === want || f(x.o || "") === want; })[0] || l[0];
            if (!hit) return [];
            var k = hit.kind === "series" ? "tv" : "movie";
            o._like = hit.t;
            return Promise.all([1, 2].map(function (p) { return M.ask("/" + k + "/" + hit.id + "/recommendations", "language=" + TV.askLocale + "&page=" + p); })).then(function (r) {
                return [{ kind: k, list: r[0].results.concat(r[1].results).map(brief).filter(fits) }];
            });
        });
        var who = !o.person ? Promise.resolve(null) : M.ask("/search/person", "language=" + TV.askLocale + "&query=" + encodeURIComponent(o.person)).then(function (j) {
            var f = TV.smart.fold, w = f(o.person).split(" "), p = (j.results || []).filter(function (x) { var n = " " + f(x.name) + " "; return w.every(function (y) { return n.indexOf(" " + y + " ") >= 0; }); })[0];
            if (!p) { var e = new Error("nobody"); e.nobody = true; throw e; }
            return p;
        });
        return who.then(function (p) {
            o._who = p;
            return Promise.all(kinds.map(function (k) {
                // a person's series: TMDB's lists don't take a person for them, their own page has them
                if (p && k === "tv") return M.person(p.id).then(function (x) { return { kind: k, list: ((x && x.credits) || []).filter(function (c) { return c.kind === "tv" && fits(c) && !(o.genres || o.themes || o.min || o.max); }).sort(function (a, b) { return b.pop - a.pop; }) }; });
                var q = query(k, o);
                return q ? M.listOf("/discover/" + k, "language=" + TV.askLocale + "&" + q, 8, false).then(function (l) { return { kind: k, list: l }; }) : { kind: k, list: [] };
            }));
        });
    }
    /* Without TMDB (no connection to it): the year in the catalog, and the words of the playlist's own categories */
    function fromCatalog(o) {
        var words = (o.genres || []).map(function (g) { return "g:" + g; }).concat((o.themes || []).map(function (t) { return "t:" + t; })), cat = D().catalog();
        if (o.person || o.like || o.country || o.min || o.max || o.mood) return null;
        return ["movies", "series"].map(function (k) {
            if (!cat || !cat[k] || (o.kind && o.kind !== "any" && o.kind !== k)) return [];
            return D().itemsIn(k, "all").filter(function (x) {
                if ((o.from && !(x.year >= o.from)) || (o.to && !(x.year && x.year <= o.to))) return false;
                var c = words.length ? norm((D().catOf(x) || {}).name) : "";
                return words.every(function (w) { rx(w).lastIndex = 0; return rx(w).test(c); });
            }).slice(0, 200);
        });
    }
    var turn = 0;
    function find(o, said) {
        var my = ++turn, line = { key: "ask:" + my, title: said ? quoted(said) : T("Ask APL TV"), meta: sayIt(o) };
        show({ key: line.key, title: line.title, meta: line.meta, empty: T("Looking in your playlists…"), rows: [] });
        function mine() { return my === turn && TV.person.isOpen() && TV.person.key() === line.key; }
        function keep(l) {
            var seen = {};
            return l.filter(function (x) {
                var k = x._ref ? x._ref.id : x.id, w = x.kind === "series" ? !!(D().resumeOf(x.id) || {}).done : D().watched(x);
                if (seen[k] || D().isHidden(x) || (!TV.pref("showAdult") && (D().catOf(x) || {}).adult) || (o.seen === "no" && w) || (o.seen === "yes" && !w)) return false;
                seen[k] = 1;
                return true;
            }).slice(0, 80);
        }
        (TV.meta && TV.meta.enabled() ? lists(o).then(function (l) {
            return Promise.all(["movie", "tv"].map(function (k) {
                var x = l.filter(function (y) { return y.kind === k; })[0];
                return x && x.list.length ? D().findTitles(k === "movie" ? "movies" : "series", x.list) : [];
            }));
        }) : Promise.reject(new Error("no TMDB"))).then(null, function (e) {
            if (e && e.nobody) throw e;
            var l = fromCatalog(o);
            if (!l) throw e;
            return l;
        }).then(function (r) {
            if (!mine()) return;
            if (o._like && o._like !== o.like) { o.like = o._like; line.meta = sayIt(clean2(o)); }
            var a = keep(r[0]), b = keep(r[1]);
            TV.log("ask: " + a.length + " movies, " + b.length + " series");
            found(line, a, b);
        }, function (e) {
            if (!mine()) return;
            TV.log("ask: " + ((e && e.message) || e));
            // "with lots of dogs" was no name: the server knows, or what else was understood
            if (e && e.nobody && said && !o._sent) {
                var part = clean2(o); delete part.person;
                part = check(part);
                TV.person.close();
                if (TV.supporter()) send(said, part); else half(part, said);
                return;
            }
            show({ key: line.key, title: line.title, meta: line.meta, rows: [], empty: e && e.nobody ? T("TMDB knows nobody called {name}.", { name: o.person }) : T("The lists of movies can't be reached right now. Try again in a moment.") });
        });
    }
    function clean2(o) { var c = {}, k; for (k in o) if (k.charAt(0) !== "_") c[k] = o[k]; return c; }
    function found(line, a, b) {
        show({ key: line.key, title: line.title, meta: line.meta, empty: T("Nothing like that in your playlists."),
            // Back from a title: these results again
            ok: function (it) { TV.person.close(); TV.detail.open(it, { onClose: function () { found(line, a, b); } }); },
            rows: [{ title: T("Movies"), sub: String(a.length), items: a }, { title: T("Series"), sub: String(b.length), items: b }], onRows: a.length + b.length > 0 });
    }
    // a page in the frame of an actor's page (js/person.js): what was asked, what was understood, the rows
    function show(o) {
        TV.person.page({ key: o.key, title: o.title, meta: o.meta || "", noPic: true, empty: o.empty, rows: o.rows || [], onButtons: !o.onRows, onBack: null,
            buttons: o.buttons || [{ label: T("Ask Something Else"), icon: micKind() ? "mic" : "keyboard", run: function () { listen(); } }],
            onOk: o.ok ? function (it) { o.ok(it); return true; } : null });
    }

    /* ---------- a program of the guide, a team ---------- */
    function program(o) {
        var isRec = o.do === "record", what = o.what, now = Date.now(), d = new Date();
        if (kid() && o.do !== "remind") { TV.toast(T("Not on a kids profile.")); return; }
        if (isRec && (!TV.rec || !TV.HELPED)) { explain("norecord"); return; }
        d.setHours(0, 0, 0, 0);
        var day = d.getTime(), w = o.when === "tonight" ? [day + 18 * 3600000, day + 28 * 3600000] : o.when === "tomorrow" ? [day + 24 * 3600000, day + 50 * 3600000] : o.when === "now" ? [now - 6 * 3600000, now + 60000] : [now - 3 * 3600000, now + 14 * 86400000];
        var guide = o.do === "follow" || TV.pref("tvGuide") === false || !TV.epg ? Promise.resolve([]) : new Promise(function (done) {
            var seen = {}, first = D().favChannels().concat(D().recentChannels()).filter(function (c) { if (seen[c.id]) return false; seen[c.id] = 1; return true; });
            var all = first.concat(D().channelsIn("all").filter(function (c) { return !seen[c.id]; })), rank = {};
            all.forEach(function (c, i) { rank[c.id] = i < first.length ? 0 : 1; });
            var t = setTimeout(function () { done([]); }, 12000);
            TV.epg.searchProgrammes(what, all, function (l) {
                clearTimeout(t);
                done(l.filter(function (x) { return x.p[0] >= w[0] && x.p[0] <= w[1] && (isRec || x.p[0] > now); }).sort(function (a, b) { return (rank[a.ch.id] || 0) - (rank[b.ch.id] || 0) || a.p[0] - b.p[0]; }).slice(0, 8));
            });
        });
        // a team: told 15 minutes before each of its matches (Sports' own reminder), wherever it is shown
        var team = isRec || kid() || TV.pref("sportsTab") === false || !TV.sports || !TV.sports.find ? Promise.resolve([]) : TV.sports.find(what).then(function (l) { var f = TV.smart.fold(what); return l.filter(function (t) { return (" " + TV.smart.fold(t.name) + " ").indexOf(" " + f + " ") >= 0; }).slice(0, 4); }, function () { return []; });
        TV.toast(T("Looking for “{what}”…", { what: what }));
        Promise.all([guide, team]).then(function (r) {
            var items = [];
            r[1].forEach(function (t) { items.push({ label: t.name + (/\.w\./.test(t.l) ? "  \u00b7  " + T("Women") : ""), sub: T("Follow: a message before each match"), icon: "sports", run: function () { TV.sports.follow(t); TV.setPref("sportsAlert", true); scores(); TV.toast(T("You follow {team}: you'll be told 15 minutes before its matches.", { team: t.name }), true); } }); });
            r[0].forEach(function (x) {
                var go = (isRec ? TV.rec.items(x.ch, x.p) : TV.reminders.has(x.ch, x.p) ? [] : TV.reminders.items(x.ch, x.p))[0];
                if (go) items.push({ label: x.p[2], sub: x.ch.name + "  \u00b7  " + TV.dayName(new Date(x.p[0])) + " " + TV.hhmm(x.p[0]), icon: isRec ? "rec" : "bell", run: go.run });
            });
            if (!items.length) {
                TV.alert({ title: quoted(what), message: o.do === "follow" ? T("No team with this name in Sports.") : T("Nothing with these words in your TV guide{when}.", { when: o.when ? " (" + WHEN[o.when] + ")" : "" }), buttons: [{ label: T("OK") }, { label: T("Search"), run: function () { run({ do: "search", what: what }); } }] });
                return;
            }
            TV.menu(o.do === "follow" ? T("Follow a Team") : isRec ? T("Record") : T("Remind Me"), items);
        });
    }

    /* ---------- the sentence ---------- */
    var busy = false;
    function ask(said) {
        if (!can()) return;
        said = String(said || "").replace(/\s+/g, " ").trim().slice(0, 160);
        if (said.length < 2 || busy) return;
        var u = understand(said);
        if (u.sure) { run(u.order, said); return; }
        if (!TV.supporter()) { half(u.order, said); return; }
        send(said, u.order);
    }
    // part: what was understood here, used when the server can't answer
    function send(said, part) {
        busy = true;
        TV.toast(T("Thinking…"));
        server(said).then(function (o) { busy = false; if (o) { o._sent = 1; run(o, said); } else lost(said, part); }, function (e) {
            busy = false;
            TV.log("ask: the server " + ((e && (e.code || e.message)) || "failed"));
            var c = e && e.code;
            if (c === "day") TV.toast(T("That's all the questions for today. The simple ones still work."), true);
            else if (c === "supporter") { TV.account.refreshPlan(true); half(part, said); return; }
            if (part) run(part, said); else if (c !== "day") lost(said, null);
        });
    }
    // ONLY the sentence and its language leave. The answer: the same check as any other order
    function server(said) {
        return TV.account.call("/v1/ask", { body: { q: said, lang: TV.lang } }).then(function (j) { return j && typeof j === "object" ? check(j.order, said) : null; });
    }
    /* Not every word understood, and no server: a Supporter's screen asks it. What was understood can be looked for as
       it is */
    function half(o, said) {
        var b = [{ label: T("Become a Supporter"), run: function () { TV.becomeSupporter(T("Asking anything in your own words")); } }];
        if (o) b.unshift({ label: T("Look for This"), run: function () { run(o, said); } });
        else b.push({ label: T("Search"), run: function () { run({ do: "search", what: said.slice(0, 60) }); } });
        TV.alert({ title: quoted(said), message: (o ? T("I understood only this: {what}.", { what: sayIt(o) }) : T("I did not understand this one.")) + "\n\n" + T("The simple sentences are free. With Supporter, you ask in your own words."), buttons: b });
    }
    function lost(said, o) {
        var b = [{ label: T("Search"), run: function () { run({ do: "search", what: said.slice(0, 60) }); } }, { label: T("Ask Something Else"), run: function () { listen(); } }];
        if (o) b.unshift({ label: T("Look for This"), run: function () { run(o, said); } });
        TV.alert({ title: quoted(said), message: o ? T("I understood only this: {what}.", { what: sayIt(o) }) : T("I did not understand this one. Nothing was changed."), buttons: b });
    }

    /* ---------- said or typed ---------- */
    function micKind() { var k = TV.mic ? TV.mic.kind() : ""; return k === "web" || k === "android" ? k : ""; }
    function typeIt() {
        if (TV.mic && TV.mic.kind() === "keyboard") TV.toast(T("Hold the microphone button of your remote, say what you are looking for, then let go."), true);
        TV.prompt({ title: T("Ask APL TV"), value: "", placeholder: T("A funny movie under 90 minutes"), onDone: function (v) { ask(v); } });
    }
    function listen() {
        var k = micKind(), words = el("div", "ask__heard", TV.icon("mic", 64) + "<span></span>"), close = null, over = false;
        if (!k) { typeIt(); return; }
        function end() { if (over) return; over = true; if (close) close(); }
        var ok = TV.mic.listen({ hold: false, onWords: function (w) { words.lastChild.textContent = w; }, onEnd: function (t, why) {
            end();
            if (t) { ask(t); return; }
            if (why === "not-allowed") TV.toast(T("The microphone is not allowed for APL TV here."), true);
            else if (!micKind()) { TV.toast(T("Voice search is not available here.")); typeIt(); } else if (why !== "cancel" && why !== "again" && why !== "aborted") TV.toast(T("Nothing heard. Try again."));
        } });
        if (!ok) { typeIt(); return; }
        if (k === "web") close = TV.alert({ title: T("Listening…"), node: words, buttons: [{ label: T("Type It"), run: function () { over = true; TV.mic.cancel(); typeIt(); } }], onCancel: function () { over = true; TV.mic.cancel(); } });
    }
    // sentences to try: each is understood here, so each one works for everybody
    var TRYS = [T("A funny movie under 90 minutes"), T("A horror movie I haven't seen"), T("The best heist movies"), T("Bigger text"), T("Subtitles bigger"), T("Why does the picture stutter?"), T("A French comedy from the 80s"), T("Skip the intros")];
    function card(it) {
        var c = el("div", "card card--channel card--recent"), art = el("div", "card__art");
        art.appendChild(el("div", "card__logo card__logo--txt is-ask", it.own ? TV.icon(it.icon, 44) + "<span>" + esc(it.name) + "</span>" : "<span>" + esc(it.name) + "</span>"));
        c.appendChild(art);
        c.appendChild(el("div", "card__cap", esc(it.name)));
        c._art = function () {};
        return c;
    }
    function tries() { return TRYS.map(function (s) { return { id: "ask:" + s, name: s, ask: true }; }); }
    function openPage() {
        turn++;
        var b = [];
        if (micKind()) b.push({ label: T("Say It"), icon: "mic", run: listen });
        b.push({ label: T("Type It"), icon: "keyboard", run: typeIt });
        show({ key: "ask", title: T("Ask APL TV"), meta: T("Say what you want to watch, what to change, or what does not work."), buttons: b, rows: [{ title: T("For Example"), items: tries(), height: 290, make: card }], ok: function (it) { ask(it.name); } });
    }
    // not on a kids profile: a child's sentences go nowhere, and the settings are not theirs
    function can() { return !(TV.simple && TV.simple.on()) && !kid(); }

    /* In Search (js/search.js): a row of examples while nothing is typed; a sentence typed there: one card after the
       titles found. none: Search found nothing */
    function searchRow(q, none) {
        if (!can()) return null;
        q = String(q || "").trim();
        if (!q) return { title: T("Ask APL TV"), items: [{ id: "ask:open", name: T("Say or Type It"), own: true, icon: "ask", open: true }].concat(tries().slice(0, 6)) };
        var u = q.split(/\s+/).length > 1 ? understand(q) : { order: null };
        // (a title with results needs nothing of this: a sentence not wholly understood is offered only when Search found nothing)
        if (!u.sure && (!none || (!u.order && q.split(/\s+/).length < 4))) return null;
        if (u.order && u.order.do === "search") return null;
        return { title: T("Ask APL TV"), items: [{ id: "ask:" + q, name: u.order ? sayIt(u.order) : q, own: true, icon: "ask", say: q }] };
    }
    function searchOk(it) { if (it.open) openPage(); else ask(it.say || it.name); }

    TV.ask = { open: openPage, ask: ask, can: can, row: searchRow, card: card, ok: searchOk, understand: understand, check: check, say: sayIt,
               lists: function () { return { genres: Object.keys(GENRES), themes: Object.keys(THEMES), mood: Object.keys(MOODS), country: COUNTRY, set: Object.keys(SET), page: Object.keys(PAGES), problem: Object.keys(PROBLEMS), values: function (k) { return SET[k].v; } }; } };
})(window);
