"""Prepares an APL TV version for automatic updates (the same system as APL Launcher).

Run it after every change, before publishing on GitHub:
    python tools/make-build.py --notes "what changes, in one sentence"

Writes:
  app/version.json  read by the screens (js/updater.js) to update themselves from GitHub
  app/js/build.js   what the installed version (.wgt) contains, for js/boot.js
The version comes from app/config.xml (version="..." attribute).
"""
import json, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
A = os.path.join(ROOT, "app")

# Load order (boot.js loads them one by one, in this order). *.local.js are never downloaded.
SCRIPTS = [
    "js/clock.js", "js/lang-fr.js", "js/lang-es.js", "js/lang-ca.js", "js/lang-pl.js", "js/lang-it.js", "js/lang-pt.js", "js/lang-ptpt.js", "js/lang-de.js", "js/lang-tr.js", "js/lang-ar.js", "js/lang-zh.js", "js/hant.js", "js/i18n.js", "js/rtl.js", "js/keys.local.js", "js/dev.local.js", "js/core.js", "js/android.js", "js/nav.js", "js/touch.js", "js/qr.js", "js/helper.js",
    "js/smart.js", "js/stalker.js", "js/media.js", "js/stremio.js", "js/debrid.js", "js/ytaddon.js", "js/freefilms.js", "js/titles.js", "js/data.js", "js/ppvguide.js", "js/epg.js", "js/meta.js", "js/folders.js", "js/mkv.js", "js/filetext.js", "js/player.js", "js/imgcache.js", "js/ui.js", "js/look.js", "js/platforms.js", "js/home.js", "js/catcol.js", "js/live.js", "js/guide.js",
    "js/sports.js", "js/sportstouch.js", "js/sportscal.js", "js/sportstable.js", "js/releases.js", "js/vod.js", "js/library.js", "js/detail.js", "js/person.js", "js/catalog.js", "js/ytchannels.js", "js/podcasts.js", "js/podcastpages.js", "js/preview.js", "js/opencard.js", "js/instant.js", "js/store3d.js", "js/sharper.js", "js/logopack.js", "js/universes.js", "js/ownfind.js", "js/ownchannels.js", "js/ownedit.js", "js/mic.js", "js/search.js", "js/settings.js", "js/multiview.js", "js/scrubthumbs.js", "js/audiofx.js", "js/quality.js", "js/osd.js", "js/motion.js", "js/worlds.js", "js/party.js", "js/scores.js", "js/friends.js", "js/stadium.js", "js/matchview.js", "js/radio.js", "js/league.js", "js/reactions.js", "js/simpletv.js", "js/tonight.js", "js/idle.js", "js/watchlog.js", "js/family.js", "js/worldmap.js", "js/inkfonts.js", "js/passport.js", "js/year.js", "js/remotekeys.js", "js/external.js", "js/margins.js", "js/mediasession.js", "js/whyfailed.js", "js/recordings.js", "js/voice.js", "js/findline.js", "js/beforemovie.js", "js/showhall.js", "js/showtime.js", "js/whois.js", "js/subtools.js", "js/thememusic.js", "js/learn.js", "js/ask.js",
    "js/saver.js", "js/updater.js", "js/crash.js", "js/tracker.js", "js/opinions.rules.js", "js/opinions.js", "js/trakt.js", "js/imports.js", "js/safety.js", "js/nuvio.js", "js/account.js", "js/voiceguide.js", "js/remote.js", "js/sendlink.js", "js/cast.js", "js/room.js", "js/choose.js", "js/phonesubs.js", "js/lobby.js", "js/talk.js", "js/downloads.js", "js/app.js", "js/glass.js",
]
STYLES = ["css/tv.css", "css/tv2.css", "css/motion.css", "css/opencard.css", "css/opinions.css", "css/podcasts.css", "css/matchview.css", "css/year.css", "css/worlds.css", "css/showhall.css"]
# (2.5) Files that only phones and computers load (downloads, js/downloads.js): a TV has little room, so a TV's list ("scripts": what
# its installed version loads and what its updates keep) leaves them out, and "phone_scripts" is the whole list. The packages of
# phones and computers (tools/make-android.py, desktop/build.js, the iPhone's) put "phone_scripts" in js/build.js; the packages of
# Samsung and LG leave the files out (tools/make-package.sh, tools/make-webos.py: PHONE_ONLY there too) and tools/check-phone-only.js
# proves it. Add a file here (and in SCRIPTS) to keep it off the TVs.
PHONE_ONLY = ["js/downloads.js"]
LOADER = 1           # raise it when boot.js changes: the screens then ask for APL Launcher Setup, once
REINSTALL = "3.8.14"  # minimum installed version: raise it when config.xml or service/service.js change

# Each TV checks the part of version.json that is its own ("platforms"): the app's code is the same
# everywhere, but each TV has its own installed part.
#   reinstall  the oldest installed version that may take this update; raise it when that TV's own
#              part changes (Samsung: config.xml, service/service.js; LG: webos/, appinfo.json in
#              tools/make-webos.py, service/service.js; Android: android/). Older ones are asked to
#              install the new package once (Samsung: APL Launcher Setup; LG: the .ipk; Android: the .apk).
#   off        True holds the automatic updates of that TV (a version not ready there yet).
#   notes      what this version changes on that TV, if it differs from --notes.
# Samsung screens with APL TV 1.0.3 or older only read the top-level "reinstall" (= Samsung's).
PLATFORMS = {
    "tizen":   {"reinstall": REINSTALL},
    "webos":   {"reinstall": "1.0.3"},
    "android": {"reinstall": "1.0.3"},
}

COMPAT_BEGIN = "/* ---- GENERATED by tools/make-build.py from the gaps above: do not edit ---- */"
COMPAT_END = "/* ---- end of the generated spacing ---- */"

def compat_css():
    """Flex "gap" only came with Chromium 84. Tizen 6.0 (2021 TVs) has Chromium 76: there the items of
    a flex row touch. js/core.js puts the class no-gap on <html> when gap does nothing, and these rules
    then space the items with margins of the same size. Read from every flex rule with a gap."""
    rules, order = {}, []
    for name in STYLES:
        css = open(os.path.join(A, name), encoding="utf-8").read()
        if COMPAT_BEGIN in css:
            css = css[:css.index(COMPAT_BEGIN)]
        css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
        for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
            for s in sel.split(","):
                s = " ".join(s.split())
                if not s or s.startswith("@"):
                    continue
                r = rules.get(s)
                if r is None:
                    r = rules[s] = {}
                    order.append(s)
                d = re.search(r"(?:^|;)\s*display:\s*([a-z-]+)", body)
                if d: r["display"] = d.group(1)
                f = re.search(r"flex-direction:\s*([a-z-]+)", body)
                if f: r["dir"] = f.group(1)
                g = re.search(r"(?:^|;)\s*gap:\s*([^;]+)", body)
                if g: r["gap"] = g.group(1).split()
                if re.search(r"margin-left:\s*auto", body): r["auto"] = True
    out = [COMPAT_BEGIN, ".no-gap * { row-gap: 0 !important; column-gap: 0 !important; }"]
    for s in order:
        r = rules[s]
        if r.get("display") not in ("flex", "inline-flex") or not r.get("gap"):
            continue
        col = r.get("dir", "row").startswith("column")
        size = r["gap"][0] if col or len(r["gap"]) == 1 else r["gap"][1]
        if size in ("0", "0px"):
            continue
        out.append(".no-gap " + s + " > * + * { " + ("margin-top" if col else "margin-left") + ": " + size + "; }")
        if not col:      # the separator dot has its own 14px on each side, on top of the gap
            out.append(".no-gap " + s + " > .dot { margin-left: calc(14px + " + size + "); }")
    # items pushed to the right (margin-left: auto) stay there
    autos = [s for s in order if rules[s].get("auto") and re.match(r"^\.[\w-]+$", s)]
    if autos:
        out.append(", ".join(".no-gap " + s for s in autos) + " { margin-left: auto !important; }")
    out.extend(text_size_css())
    out.append(COMPAT_END)
    return "\n".join(out) + "\n"

# (2.1) Settings > Display > Text Size (js/settings.js applyTextSize): the words you read (plots, the guide, Live TV's
# information, lists, Settings) a size larger, on <html class="has-tx"> with --tx (1.15 or 1.3). Each rule that sizes
# one of these is repeated with its size times --tx, a little more precise than its own, so it wins where it did.
TX_CLASSES = ("catcol__t", "give__m", "hero__desc", "hero__meta", "live__desc", "live__now", "live__next", "guide__desc", "guide__meta", "gcell__t", "gcell__h",
              "grow__name", "detail__desc", "detail__meta", "detail__tagline", "detail__people", "ep__t", "ep__d", "ep__n", "sheet__desc",
              "lv__desc", "lcard__t", "lcard__p", "crow__name", "crow__prog", "osd__next", "pv__sub", "pz__plot", "srow__desc", "srow__label",
              "srow__value", "person__bio", "vod__iplot", "vod__imeta", "card__sub", "card__cap", "menu__item", "alert__msg", "frow__desc", "frow__label")
TX_RE = re.compile(r"\.(" + "|".join(TX_CLASSES) + r")(?![\w-])")
HTML_CLASSES = ("is-desktop", "is-phone", "is-touch", "is-webos", "lite", "no-gap", "no-grid", "has-phead", "has-tback", "is-kid", "is-oled",
                "is-portrait", "is-wide", "focus-accent", "has-accent")

def text_size_css():
    found, n = {}, 0
    for name in STYLES:
        css = open(os.path.join(A, name), encoding="utf-8").read()
        if COMPAT_BEGIN in css:
            css = css[:css.index(COMPAT_BEGIN)]
        css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
        for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
            fs = re.search(r"(?:^|;)\s*font-size:\s*([\d.]+)px", body)
            if not fs:
                continue
            for s in sel.split(","):
                s = " ".join(s.split())
                if not s or s.startswith("@") or ":hover" in s:
                    continue
                if not TX_RE.search(re.split(r"[\s>+~]+", s)[-1]):
                    continue
                n += 1
                found[s] = (n, fs.group(1))
    out = []
    for s, (i, px) in sorted(found.items(), key=lambda kv: kv[1][0]):
        if s.startswith("html"):
            p = "html.has-tx" + s[4:]
        else:
            m = re.match(r"^((?:\.[\w-]+)+)(.*)$", s)
            first = [c for c in m.group(1).split(".") if c] if m else []
            p = "html.has-tx" + m.group(1) + m.group(2) if first and all(c in HTML_CLASSES for c in first) else "html.has-tx " + s
        out.append(p + " { font-size: calc(" + px + "px * var(--tx, 1)); }")
    return out

def write_compat():
    path = os.path.join(A, STYLES[-1])
    css = open(path, encoding="utf-8").read()
    if COMPAT_BEGIN in css:
        css = css[:css.index(COMPAT_BEGIN)]
    css = css.rstrip("\n") + "\n\n" + compat_css()
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(css)

# (Supporter) a file too heavy for the pages a TV keeps in its storage: never in SCRIPTS, read only when it is opened. The
# script that reads it holds its sum, as js/updater.js sumOf makes it (its length, then a 32-bit sum): a copy that comes
# from GitHub must be that very text.
PARTS = {"js/store3d.room.js": "js/store3d.js"}

def sum_of(text):
    b, h, o = text.encode("utf-16-le"), 0, ""
    for i in range(0, len(b), 2):
        h = (h * 31 + b[i] + b[i + 1] * 256) & 0xFFFFFFFF
    while True:
        h, r = divmod(h, 36)
        o = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + o
        if not h:
            return "%d.%s" % (len(b) // 2, o)

# the store's scene (tools/store3d/pack.py): not text, and never in a TV's package
SCENE = {"3d/store.bin": "full", "3d/store-s.bin": "small"}

def sum_of_bytes(data):
    """as js/store3d.js sumOfBytes: the length, a 32-bit sum (h * 31 + byte), a thousand bytes at a time"""
    n, h, step = len(data), 0, 4096
    pw = [1] * step
    for i in range(1, step):
        pw[i] = pw[i - 1] * 31 & 0xFFFFFFFF
    for at in range(0, n, step):
        b = data[at:at + step]
        k = len(b)
        h = (h * (pw[k - 1] * 31) + sum(map(int.__mul__, b, pw[k - 1::-1] if k == step else pw[:k][::-1]))) & 0xFFFFFFFF
    o = ""
    while True:
        h, r = divmod(h, 36)
        o = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + o
        if not h:
            return "%d.%s" % (n, o)

def scenes(write=False):
    """The sums of the scene's files, in js/store3d.js."""
    path, old = os.path.join(A, "js/store3d.js"), []
    text = new = open(path, encoding="utf-8", newline="").read()
    for f, k in SCENE.items():
        if not os.path.exists(os.path.join(A, f)):
            continue
        want = '%s: { file: "%s", sum: "%s" }' % (k, f, sum_of_bytes(open(os.path.join(A, f), "rb").read()))
        was = new
        new = re.sub(re.escape(k) + r': \{ file: "' + re.escape(f) + r'", sum: "[^"]*" \}', lambda m: want, new)
        if new != was:
            old.append(f)
    if new != text and write:
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(new)
    return old

def parts(write=False):
    """The sums the scripts hold: written, or only looked at (the ones out of date are given back)."""
    old = []
    for part, user in PARTS.items():
        want = 'var PART = { file: "%s", sum: "%s" };' % (part, sum_of(open(os.path.join(A, part), encoding="utf-8", newline="").read().replace("\r\n", "\n")))
        path = os.path.join(A, user)
        text = open(path, encoding="utf-8", newline="").read()
        new = re.sub(r'var PART = \{ file: "[^"]*", sum: "[^"]*" \};', lambda m: want, text)
        if new != text:
            old.append(part)
            if write:
                with open(path, "w", encoding="utf-8", newline="") as f:
                    f.write(new)
    return old

def build(notes=""):
    config = open(os.path.join(A, "config.xml"), encoding="utf-8").read()
    version = re.search(r'<widget[^>]*\sversion="([^"]+)"', config).group(1)
    for s in SCRIPTS + STYLES:
        if ".local." not in s and not os.path.exists(os.path.join(A, s)):
            sys.exit("missing file: " + s)
    html = open(os.path.join(A, "index.html"), encoding="utf-8").read()
    body = html[html.index("<body"):]
    body = body[body.index(">") + 1:]
    body = body[:body.index("<!-- Samsung API")].strip()
    tv = [x for x in SCRIPTS if x not in PHONE_ONLY]
    manifest = {"version": version, "loader": LOADER, "reinstall": REINSTALL, "notes": notes,
                "platforms": PLATFORMS, "scripts": tv, "phone_scripts": SCRIPTS, "styles": STYLES, "body": body}
    build_js = ("/* GENERATED by tools/make-build.py: contents of the installed version. */\n"
                "window.TV_BUILD = " + json.dumps({"version": version, "scripts": tv, "phone_scripts": SCRIPTS, "styles": STYLES}, ensure_ascii=False) + ";\n")
    return version, manifest, build_js

if __name__ == "__main__":
    notes = sys.argv[sys.argv.index("--notes") + 1] if "--notes" in sys.argv else ""
    if not notes:
        try: notes = json.load(open(os.path.join(A, "version.json"), encoding="utf-8")).get("notes", "")
        except Exception: notes = ""
    write_compat()
    scenes(True)
    parts(True)
    version, manifest, build_js = build(notes)
    with open(os.path.join(A, "version.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1); f.write("\n")
    with open(os.path.join(A, "js", "build.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write(build_js)
    print("version", version, "-", len(SCRIPTS), "scripts,", len(STYLES), "styles")
