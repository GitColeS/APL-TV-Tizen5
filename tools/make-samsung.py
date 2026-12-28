"""(2.5.7) APL TV's package for Samsung's TV Seller Office (the Samsung TV App Store).

    python tools/make-samsung.py [--no-torrents] [--tizen4] [--profile name] [--unsigned] [--out dir] [--no-package]
        -> dist/apl-tv-v<version>-samsung-store[-tizen4][-no-torrents].wgt

The same app as the GitHub package (app/), on a copy (tools/store_variant.py):
  - package APLSuiteTV, app APLSuiteTV.TV (exactly 10 characters before the dot);
  - (2.5.9) no helper service: Samsung keeps <tizen:service> for its partners. No service/ folder, no service in config.xml;
    js/dev.local.js says so (TV_NO_HELPER, js/core.js TV.NO_HELPER) and samsung/js/ is added after js/helper.js: requests by
    the app itself or through APL TV's relay, big lists and guides read in the page, the phone page on APL TV's site;
  - no personal file (your keys, SF Pro, the sounds), updated by the store only;
  - config.xml asks for tvinfo: the TV's Voice Guide setting (js/voiceguide.js), asked by Samsung for the United States.
--tizen4: for the TVs of 2018 to 2020 (Tizen 4.0 to 5.5, tools/make-tizen4.py). Without it: Tizen 6.0 and newer.

Signed by Tizen Studio (TIZEN_CLI, or C:/tizen-studio/tools/ide/bin/tizen.bat) with a certificate profile of this PC, named
with --profile and never guessed: the author's certificate has to stay the same for every later version in the store.
--unsigned: the package before its signature, for a test or to sign it later (its name ends with -unsigned).
"""
import json, os, re, shutil, subprocess, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import store_variant                                                                        # noqa: E402
import importlib.util                                                                       # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, ".."))
A = os.path.join(ROOT, "app")
OLD, NEW = "APLTVMedia", "APLSuiteTV"
TVINFO = "http://developer.samsung.com/privilege/tvinfo"


def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


no_torrents, tizen4 = "--no-torrents" in sys.argv, "--tizen4" in sys.argv
profile, unsigned_only = arg("--profile", ""), "--unsigned" in sys.argv
if not profile and not unsigned_only and "--no-package" not in sys.argv:
    raise SystemExit("--profile <the certificate profile of Tizen Studio for the store>, or --unsigned")
out = os.path.abspath(arg("--out", os.path.join(ROOT, "dist")))
work = os.path.join(out, "samsung-store")
shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)
SKIP = {"js/keys.local.js", "js/dev.local.js", "js/keys.example.js", "js/store3d.room.js", "js/downloads.js", ".manifest.tmp",
        "author-signature.xml", "signature1.xml"}


def skip(rel):
    if rel in SKIP or rel.endswith(".wgt") or rel.startswith(("3d/", "sounds/", "service/")):
        return True
    return rel.startswith("fonts/") and rel.lower().endswith((".otf", ".ttf"))             # SF Pro (Apple's license)


for base, _dirs, files in os.walk(A):
    for f in files:
        rel = os.path.relpath(os.path.join(base, f), A).replace("\\", "/")
        if skip(rel):
            continue
        dst = os.path.join(work, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(os.path.join(base, f), dst)
shutil.copy2(os.path.join(A, "js", "keys.example.js"), os.path.join(work, "js", "keys.local.js"))
store_variant.mark(work, "samsung", no_torrents, no_helper=True)

# ---- (2.5.9) in place of the helper: samsung/js, loaded right after js/helper.js
EXTRA = ["readers.js", "nohelper.js"]
for f in EXTRA:
    shutil.copy2(os.path.join(ROOT, "samsung", "js", f), os.path.join(work, "js", f))
build = os.path.join(work, "js", "build.js")
text = open(build, encoding="utf-8").read()
after = '"js/helper.js", '
if text.count(after) not in (1, 2):                                            # the screens' list, the phones' one
    raise SystemExit("js/build.js: js/helper.js was not found, update tools/make-samsung.py")
open(build, "w", encoding="utf-8", newline="\n").write(text.replace(after, after + "".join('"js/%s", ' % f for f in EXTRA)))

# ---- config.xml: the Voice Guide's setting, the store's ids, Tizen 4.0 when asked
cfg = os.path.join(work, "config.xml")
xml = open(cfg, encoding="utf-8").read()
version = re.search(r'<widget[^>]*\sversion="([^"]+)"', xml).group(1)
last = '<tizen:privilege name="http://developer.samsung.com/privilege/avplay"/>'
if xml.count(last) != 1:
    raise SystemExit("config.xml: the avplay privilege was not found, update tools/make-samsung.py")
xml = xml.replace(last, last + '\n    <tizen:privilege name="' + TVINFO + '"/>')
about = ", in the style of APL Launcher.</description>"           # the store's page names no other app
if xml.count(about) != 1:
    raise SystemExit("config.xml: the description changed, update tools/make-samsung.py")
xml = xml.replace(about, ".</description>")
# (2.5.9) no background service: its element, its feature, what the comments say of it
for what, pattern in (("the service", r"\n    <!-- Helper service .*?-->\n    <tizen:service .*?</tizen:service>\n"),
                      ("the service's feature", r'\n    <feature name="http://tizen.org/feature/web.service"/>'),
                      ("the service's id in the first comment", r"\n      service    = [^\n]*"),
                      ("the frames' comment", r"\n    <!-- frames from the app's own service [^\n]*-->")):
    xml, n = re.subn(pattern, "", xml, flags=re.S)
    if n != 1:
        raise SystemExit("config.xml: %s was not found, update tools/make-samsung.py" % what)
if tizen4:
    spec = importlib.util.spec_from_file_location("make_tizen4", os.path.join(HERE, "make-tizen4.py"))
    t4 = importlib.util.module_from_spec(spec); spec.loader.exec_module(t4)
    xml = t4.legacy(xml)
open(cfg, "w", encoding="utf-8", newline="\n").write(xml)
changed = store_variant.ids(work, [(OLD, NEW)])
xml = open(cfg, encoding="utf-8").read()
for want in ('id="APLSuiteTV.TV" package="APLSuiteTV"', TVINFO):
    if want not in xml:
        raise SystemExit("config.xml: %s is missing" % want)


def no_service(names, read):
    """None of the helper is left: neither its files, nor a word of it in config.xml, and what replaces it is there."""
    c = read("config.xml")
    for bad in ("tizen:service", "web.service", "Helper", "service.js"):
        if bad in c:
            raise SystemExit("config.xml still names the helper service: " + bad)
    left = [f for f in names if f.startswith("service/") or f.endswith("service.js")]
    if left:
        raise SystemExit("the helper service is still in the package: " + ", ".join(left[:5]))
    if "TV_NO_HELPER = true" not in read("js/dev.local.js") or any("js/" + f not in names or '"js/%s"' % f not in read("js/build.js") for f in EXTRA):
        raise SystemExit("the package has neither the helper nor what replaces it (samsung/js)")


here = [os.path.relpath(os.path.join(b, f), work).replace("\\", "/") for b, _d, fs in os.walk(work) for f in fs]
no_service(here, lambda n: open(os.path.join(work, n), encoding="utf-8").read())
print("APL TV", version, "for Samsung's store:", ("Tizen 4.0" if tizen4 else "Tizen 6.0"), "and newer, no helper service" + (", no torrents" if no_torrents else ""), "(%d files with its ids)" % changed, "->", work)
if "--no-package" in sys.argv:
    sys.exit(0)

# ---- zip, sign, check
name = "apl-tv-v%s-samsung-store%s%s" % (version, "-tizen4" if tizen4 else "", "-no-torrents" if no_torrents else "")
unsigned = os.path.join(out, name + "-unsigned.wgt")
with zipfile.ZipFile(unsigned, "w", zipfile.ZIP_DEFLATED) as z:
    for base, _dirs, files in os.walk(work):
        for f in sorted(files):
            p = os.path.join(base, f)
            z.write(p, os.path.relpath(p, work).replace("\\", "/"))
with zipfile.ZipFile(unsigned) as z:
    no_service(z.namelist(), lambda n: z.read(n).decode("utf-8"))
shutil.rmtree(work)
if unsigned_only:
    print("package, not signed:", unsigned, os.path.getsize(unsigned), "bytes")
    sys.exit(0)
tizen = os.environ.get("TIZEN_CLI") or "C:/tizen-studio/tools/ide/bin/tizen.bat"
signed = os.path.join(out, name + "-signing")
shutil.rmtree(signed, ignore_errors=True)
os.makedirs(signed)
r = subprocess.run([tizen, "package", "-t", "wgt", "-s", profile, "-o", signed, "--", unsigned], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
made = [f for f in os.listdir(signed) if f.endswith(".wgt")]
names = zipfile.ZipFile(os.path.join(signed, made[0])).namelist() if made else []
if "author-signature.xml" not in names or "signature1.xml" not in names:
    shutil.rmtree(signed)
    raise SystemExit("not signed (is there a profile named " + profile + "?), left unsigned: " + unsigned + "\n" + r.stdout[-600:])
final = os.path.join(out, name + ".wgt")
if os.path.exists(final):
    os.remove(final)
shutil.move(os.path.join(signed, made[0]), final)
shutil.rmtree(signed); os.remove(unsigned)
print("package:", final, os.path.getsize(final), "bytes")
