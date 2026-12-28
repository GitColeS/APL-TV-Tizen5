"""Copies tools/mkv/mkv.js into app/service/service.js (the function makeMKV): the TV's helper updates itself as one
signed file, so it cannot require a second one. Run after each change of tools/mkv/mkv.js; tools/check.py checks it.

    python tools/mkv/embed.py [--check]
"""
import os, sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SVC = os.path.join(ROOT, "app", "service", "service.js")
A, B = "/* >>> tools/mkv/mkv.js (tools/mkv/embed.py, not edited here) */\n", "/* <<< tools/mkv/mkv.js */\n"


def made():
    src = open(os.path.join(ROOT, "tools", "mkv", "mkv.js"), encoding="utf-8").read()
    svc = open(SVC, encoding="utf-8").read()
    if svc.count(A) != 1 or svc.count(B) != 1:
        sys.exit("service.js: the marks of tools/mkv/mkv.js were not found")
    i, j = svc.index(A) + len(A), svc.index(B)
    return svc, svc[:i] + src.rstrip("\n") + "\n" + svc[j:]


if __name__ == "__main__":
    old, new = made()
    if "--check" in sys.argv:
        sys.exit(0 if old == new else "service.js: its copy of tools/mkv/mkv.js is old, run python tools/mkv/embed.py")
    if old != new:
        open(SVC, "w", encoding="utf-8", newline="\n").write(new)
    print("service.js: tools/mkv/mkv.js in place")
