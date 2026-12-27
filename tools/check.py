#!/usr/bin/env python3
"""Checks run before every package and on every push (GitHub Actions).

- every script parses (node --check), the app's and the helper service's;
- every text shown in the interface (TV.t("...")) has its French, Spanish, Polish, Italian and Portuguese translations (app/js/lang-*.js);
- the version is the same in app/config.xml, app/js/app.js and app/service/service.js;
- no personal file is tracked by git (keys, development log, fonts, sounds, certificates).
"""
import glob
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "app")
errors = []


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


# ---- scripts ----
scripts = sorted(glob.glob(os.path.join(APP, "js", "*.js"))) + [os.path.join(APP, "service", "service.js"), os.path.join(ROOT, "alexa-skill", "lambda", "index.js")]
# (2.4.3) *.min.js: the light copies TVs download by themselves (tools/make-update-pack.js), made from the others
scripts = [s for s in scripts if not s.endswith((".local.js", ".min.js"))]
# (2.5.9) what Samsung's store package has in place of the helper (tools/make-samsung.py): the same rules
scripts += sorted(glob.glob(os.path.join(ROOT, "samsung", "js", "*.js")))
for s in scripts:
    r = subprocess.run(["node", "--check", s], capture_output=True, text=True)
    if r.returncode != 0:
        errors.append("syntax: %s\n%s" % (os.path.relpath(s, ROOT), r.stderr.strip()))

# ---- (2.1.3) the oldest screens: Samsung TVs of 2018 (Tizen 4.0) run the app on Chromium 56 and the helper on Node 4 ----
# (Tizen 5.5 too: Node 4.4, whose Buffer.from broke the helper at load in 2.0). These are missing there; js/core.js and
# service.js give a few others themselves (a stable sort, Buffer.from/alloc, URL, a stream's destroy).
TOO_NEW_APP = {".padStart(": "Chromium 57", ".padEnd(": "Chromium 57", ".finally(": "Chromium 63", "new ResizeObserver": "Chromium 64",
               "AbortController": "Chromium 66", ".trimStart(": "Chromium 66", ".trimEnd(": "Chromium 66", ".flat(": "Chromium 69",
               ".flatMap(": "Chromium 69", ".toggleAttribute(": "Chromium 69", "globalThis": "Chromium 71", "queueMicrotask(": "Chromium 71",
               "Object.fromEntries(": "Chromium 73", ".matchAll(": "Chromium 73", "Promise.allSettled(": "Chromium 76",
               ".replaceAll(": "Chromium 85", "structuredClone(": "Chromium 98"}
TOO_NEW_SVC = dict(TOO_NEW_APP, **{"Object.values(": "Node 7", "Object.entries(": "Node 7", ".includes(": "Node 6 for arrays (indexOf)",
                                   "util.promisify": "Node 8", "fs.promises": "Node 10",
                                   # (2.4.2) LG webOS 4 runs the helper on Node 0.12 (a recording answered 500 there)
                                   "Object.assign(": "Node 4, LG webOS 4 has Node 0.12", ".startsWith(": "Node 4, LG webOS 4 has Node 0.12",
                                   ".endsWith(": "Node 4, LG webOS 4 has Node 0.12", ".find(": "Node 4, LG webOS 4 has Node 0.12",
                                   ".findIndex(": "Node 4, LG webOS 4 has Node 0.12"})
for s in scripts:
    if "alexa-skill" in s or s.endswith("build.js"):
        continue
    _txt = read(s)
    for _call, _since in (TOO_NEW_SVC if "service" in s else TOO_NEW_APP).items():
        if _call in _txt:
            errors.append("%s uses %s (%s): too new for the oldest TVs (Samsung Tizen 4.0, LG webOS 4), keep to ES5" % (os.path.relpath(s, ROOT), _call.strip(".("), _since))

# ---- translations ----
keys = []
for s in scripts:
    if s.endswith(("lang-fr.js", "lang-es.js", "lang-ca.js", "lang-pl.js", "lang-it.js", "lang-pt.js", "lang-ptpt.js", "lang-de.js", "lang-tr.js", "lang-ar.js", "lang-zh.js", "hant.js", "qr.js")) or "service" in s or "alexa-skill" in s:
        continue
    for m in re.finditer(r'\bT\(\s*"((?:[^"\\]|\\.)*)"', read(s)):
        if m.group(1) not in keys:
            keys.append(m.group(1))
# every text in French, Spanish, Polish, Italian and Portuguese (German and Turkish are filled in later, English until then)
for _lang, _file in (("French", "lang-fr.js"), ("Spanish", "lang-es.js"), ("Polish", "lang-pl.js"), ("Italian", "lang-it.js"), ("Portuguese", "lang-pt.js")):
    _have = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:', read(os.path.join(APP, "js", _file)), re.M))
    missing = [k for k in keys if k not in _have]
    if missing:
        errors.append("%s translation missing for %d texts:\n  %s" % (_lang, len(missing), "\n  ".join(missing)))

# Portugal's texts lie over Brazil's (js/i18n.js): every one of them must still be a text of lang-pt.js
_txt = lambda f: set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:', read(os.path.join(APP, "js", f)), re.M))
_gone = _txt("lang-ptpt.js") - _txt("lang-pt.js")
if _gone:
    errors.append("lang-ptpt.js: %d texts are not in lang-pt.js:\n  %s" % (len(_gone), "\n  ".join(sorted(_gone))))

# (3.6) and Catalan's over Spanish's
_gone = _txt("lang-ca.js") - _txt("lang-es.js")
if _gone:
    errors.append("lang-ca.js: %d texts are not in lang-es.js:\n  %s" % (len(_gone), "\n  ".join(sorted(_gone))))

# ---- version ----
v_config = re.search(r'<widget[^>]*\sversion="([^"]+)"', read(os.path.join(APP, "config.xml"))).group(1)
v_app = re.search(r'TV\.VERSION = "([^"]+)"', read(os.path.join(APP, "js", "app.js"))).group(1)
v_svc = re.search(r'VERSION = "([^"]+)"', read(os.path.join(APP, "service", "service.js"))).group(1)
if not (v_config == v_app == v_svc):
    errors.append("versions differ: config.xml %s, app.js %s, service.js %s" % (v_config, v_app, v_svc))
# (2.0) the service's loader compares a downloaded copy with the installed version: the same number
_vl = re.search(r'vcmp\(meta\.version, "([^"]+)"\)', read(os.path.join(APP, "service", "service.js")))
if _vl and _vl.group(1) != v_svc:
    errors.append("service.js: its update loader says %s, VERSION is %s" % (_vl.group(1), v_svc))

# ---- automatic updates: app/version.json and app/js/build.js match the code (tools/make-build.py) ----
import importlib.util, json as _json
_spec = importlib.util.spec_from_file_location("make_build", os.path.join(ROOT, "tools", "make-build.py"))
_mb = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_mb)
try:
    _cur = _json.load(open(os.path.join(APP, "version.json"), encoding="utf-8"))
    _v, _manifest, _build_js = _mb.build(_cur.get("notes", ""))
    if any(x.endswith(".min.js") for x in _cur.get("scripts", [])):       # the public branch after a release: the light list
        _langs = [x for x in _mb.SCRIPTS if x.startswith("js/lang-")]
        _x = "." + re.sub(r"[^\d]+", "-", _cur["version"]) + ".min.js"
        _tvs = [x for x in _mb.SCRIPTS if x not in _mb.PHONE_ONLY]                  # (2.5) a TV's list leaves out the phones' own files
        # (2.5) the languages' one file takes the place of the first of them, as tools/make-update-pack.js writes it
        def _light(l): return ["js/langs" + _x if x == _langs[0] else x if ".local." in x else x[:-3] + _x for x in l if x not in _langs[1:]]
        _want, _wantp = _light(_tvs), _light(_mb.SCRIPTS)
        _gone = [x for x in _wantp if ".local." not in x and not os.path.exists(os.path.join(APP, x))]
        if _cur["scripts"] != _want or _cur.get("phone_scripts") != _wantp or _gone:
            errors.append("app/version.json's light files are not this version's: run python tools/make-build.py, then node tools/make-update-pack.js")
        _cur["scripts"] = _tvs
        _cur["phone_scripts"] = _mb.SCRIPTS
        def _sum(path):                                                    # as sumOf in js/updater.js: UTF-16 units, 32 bits
            _b = open(path, encoding="utf-8", newline="").read().encode("utf-16-le")
            _h = 0
            for _i in range(0, len(_b), 2):
                _h = (_h * 31 + _b[_i] + _b[_i + 1] * 256) & 0xFFFFFFFF
            _o = ""
            while True:
                _h, _r = divmod(_h, 36)
                _o = "0123456789abcdefghijklmnopqrstuvwxyz"[_r] + _o
                if not _h:
                    return "%d.%s" % (len(_b) // 2, _o)
        _bad = [x for x, s in _cur.pop("sums", {}).items() if not os.path.exists(os.path.join(APP, x)) or _sum(os.path.join(APP, x)) != s]
        if _bad:
            errors.append("app/version.json's sums do not match " + ", ".join(_bad[:5]) + ": run node tools/make-update-pack.js")
    _css = read(os.path.join(APP, _mb.STYLES[-1]))
    if _mb.COMPAT_BEGIN not in _css or _css[_css.index(_mb.COMPAT_BEGIN):] != _mb.compat_css():
        errors.append("the generated spacing at the end of " + _mb.STYLES[-1] + " is out of date: run python tools/make-build.py")
    if _cur != _manifest or read(os.path.join(APP, "js", "build.js")) != _build_js:
        errors.append("app/version.json or app/js/build.js is out of date: run python tools/make-build.py --notes \"...\"")
    if _mb.scenes():
        errors.append("the sum of " + ", ".join(_mb.scenes()) + " in js/store3d.js is out of date: run python tools/make-build.py")
    if _mb.parts():
        errors.append("the sum of " + ", ".join(_mb.parts()) + " in the script that reads it is out of date: run python tools/make-build.py")
except (OSError, ValueError) as e:
    errors.append("app/version.json missing or broken (" + str(e) + "): run python tools/make-build.py")

# ---- the phone pages' lock: the same in the app (app/js/helper.js) and in its helper (service.js, the pages it serves) ----
def _lanbox(path):
    m = re.search(r"^( *)function lanBox\(\) \{\n.*?^\1\}$", read(path), re.S | re.M)
    return "\n".join(l.strip() for l in m.group(0).split("\n")) if m else None
_lb_app, _lb_svc = _lanbox(os.path.join(APP, "js", "helper.js")), _lanbox(os.path.join(APP, "service", "service.js"))
if not _lb_app or _lb_app != _lb_svc:
    errors.append("lanBox (the phone pages' lock) differs between app/js/helper.js and app/service/service.js: copy one into the other, then run node tools/lanbox-check.js")

# ---- (2.5.9) YouTube's player: the helper's page and the accounts server's (/yt, for the package without a helper) run the same script ----
def _ytscript(path):
    m = re.search(r"^function ytScript\(\) \{\n.*?^\}$", read(path), re.S | re.M) if os.path.exists(path) else None
    return m.group(0) if m else None
_yt_svc, _yt_acc = _ytscript(os.path.join(APP, "service", "service.js")), _ytscript(os.path.join(ROOT, "tools", "account", "worker.js"))
if os.path.exists(os.path.join(ROOT, "tools", "account", "worker.js")) and (not _yt_svc or _yt_svc != _yt_acc):
    errors.append("ytScript (YouTube's player) differs between app/service/service.js and tools/account/worker.js: copy the first into the second")

# ---- the servers' scripts parse too (ES modules, which node --check reads only under the name .mjs) ----
for _w in (os.path.join(ROOT, "tools", "account", "worker.js"), os.path.join(ROOT, "tools", "data", "worker.js"), os.path.join(ROOT, "tools", "relay", "worker.js")):
    if os.path.exists(_w):
        _r = subprocess.run(["node", "--input-type=module", "--check"], input=read(_w), capture_output=True, text=True, encoding="utf-8")
        if _r.returncode != 0:
            errors.append("syntax: %s\n%s" % (os.path.relpath(_w, ROOT), _r.stderr.strip()[:600]))

# ---- nothing left by a merge: a line of seven "=" in a style sheet silently takes the next rule away ----
for _f in sorted(glob.glob(os.path.join(APP, "js", "*.js")) + glob.glob(os.path.join(APP, "css", "*.css")) + glob.glob(os.path.join(ROOT, "tools", "*", "*.js")) + glob.glob(os.path.join(ROOT, "tools", "*", "*.mjs")) + [os.path.join(APP, "service", "service.js")]):
    if _f.endswith(".min.js"):
        continue
    if re.search(r"^(<<<<<<<|=======|>>>>>>>)( |$)", read(_f), re.M):
        errors.append("a merge's mark was left in " + os.path.relpath(_f, ROOT))
for _f in glob.glob(os.path.join(APP, "css", "*.css")):
    _c = re.sub(r"/\*.*?\*/", "", read(_f), flags=re.S)
    if _c.count("{") != _c.count("}"):
        errors.append("a brace is missing in " + os.path.relpath(_f, ROOT))

# ---- no em dash in the app (its maker's rule): not in a text, not written as — or &mdash; ----
_dash = []
for _root in [APP, os.path.join(ROOT, "android", "app", "src", "main"), os.path.join(ROOT, "webos"), os.path.join(ROOT, "desktop"), os.path.join(ROOT, "samsung")]:
    for _dir, _subs, _files in os.walk(_root):
        _subs[:] = [d for d in _subs if d not in ("node_modules", "assets", "build", "dist")]
        for _f in _files:
            if not _f.endswith((".js", ".html", ".css", ".java", ".kt", ".xml", ".json", ".mjs")) or _f.endswith(".local.js"):
                continue
            try:
                _t = read(os.path.join(_dir, _f))
            except Exception:
                continue
            if "—" in _t or "\\u2014" in _t or "&mdash;" in _t:
                _dash.append(os.path.relpath(os.path.join(_dir, _f), ROOT))
if _dash:
    errors.append("em dash found (use a colon, a comma or two sentences): " + ", ".join(_dash))

# ---- personal files ----
try:
    tracked = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True).stdout.split()
except OSError:
    tracked = []
personal = re.compile(r"(\.local\.js$|\.p12$|\.pwd$|\.wgt$|^app/fonts/.+\.(otf|ttf)$|^app/sounds/.+\.wav$)", re.I)
leaks = [f for f in tracked if personal.search(f)]
if leaks:
    errors.append("personal files tracked by git: " + ", ".join(leaks))
if not re.search(r'^\s*tmdb: "",$', read(os.path.join(APP, "js", "keys.example.js")), re.M):
    errors.append('app/js/keys.example.js must keep its line \'    tmdb: "",\' (APL Launcher Setup and Apps2Samsung fill it in)')

# (2.4.5) the MKV reader in the helper is the copy of tools/mkv/mkv.js
import subprocess
_mk = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "mkv", "embed.py"), "--check"], capture_output=True, text=True)
if _mk.returncode:
    errors.append((_mk.stderr or _mk.stdout).strip())

if errors:
    print("\n\n".join(errors))
    sys.exit(1)
print("all checks passed (version %s, %d scripts, %d texts translated)" % (v_config, len(scripts), len(keys)))
