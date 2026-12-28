"""What a TV store's package changes in a copy of app/ (Samsung TV Seller Office, LG Seller Lounge): used by
tools/make-samsung.py and tools/make-webos.py --store, on the copy only, never on app/ itself.

  - its own ids: a store's app never shares the id of the one people install from GitHub (another signature, another
    updater), and both can stay on the same TV;
  - js/dev.local.js says which store it is (TV_STORE, js/core.js TV.STORE): no update from GitHub (the store brings the
    versions it tried), no price nor link to buy, no Homebrew Channel;
  - with no_torrents (TV_NO_TORRENTS, js/core.js TV.NO_TORRENTS): no torrent engine, no debrid service;
  - with no_helper (TV_NO_HELPER, js/core.js TV.NO_HELPER): no background service in the package (Samsung keeps them for its
    partners); samsung/js/nohelper.js does what it can in its place.
"""
import os

TEXT = (".js", ".xml", ".html", ".json")


def ids(folder, pairs):
    """Every id of the GitHub package replaced in the files of this copy. Gives back how many files changed."""
    n = 0
    for base, _dirs, files in os.walk(folder):
        for f in files:
            if not f.endswith(TEXT):
                continue
            path = os.path.join(base, f)
            with open(path, encoding="utf-8", newline="") as h:
                old = h.read()
            new = old
            for a, b in pairs:
                new = new.replace(a, b)
            if new != old:
                n += 1
                with open(path, "w", encoding="utf-8", newline="") as h:
                    h.write(new)
    for base, _dirs, files in os.walk(folder):
        for f in files:
            if f.endswith(TEXT):
                with open(os.path.join(base, f), encoding="utf-8") as h:
                    text = h.read()
                for a, _b in pairs:
                    if a in text:
                        raise SystemExit("%s still holds %s" % (os.path.join(base, f), a))
    return n


def mark(app_dir, store, no_torrents, no_helper=False):
    with open(os.path.join(app_dir, "js", "dev.local.js"), "w", encoding="utf-8", newline="\n") as h:
        h.write('/* store build (tools/store_variant.py) */\nwindow.TV_STORE = "%s";\n%s%s' % (
            store, "window.TV_NO_TORRENTS = true;\n" if no_torrents else "", "window.TV_NO_HELPER = true;\n" if no_helper else ""))
