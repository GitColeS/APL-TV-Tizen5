"""APL TV for Samsung TVs of 2018 to 2020 (Tizen 4.0, 5.0 and 5.5): the same app, with its config.xml made for them.

    python tools/make-tizen4.py <config.xml>    rewrites that file in place (the copy in a package being built)

The package for every other Samsung asks for Tizen 6.0 (required_version): Samsung's Voice Interaction (js/voice.js,
privilege voicecontrol) needs it, and a TV older than the version asked refuses the whole package. Here:
  - required_version 4.0;
  - no voicecontrol nor microphone privilege: Voice Interaction only exists from Tizen 6 (js/voice.js finds no
    webapis.voiceinteraction before and does nothing), and the package's privilege check is made for 4.0.
Everything else is the same: the app's id, its helper service, its automatic updates (they never change config.xml).
Used by tools/make-package.sh (apl-tv-tizen4-v<version>.wgt) and tools/build.ps1 -Tizen4.
"""
import re
import sys

REQUIRED = "4.0"
DROP = ("http://developer.samsung.com/privilege/voicecontrol", "http://developer.samsung.com/privilege/microphone")
NOTE = "    <!-- (2.1.3) The package for Samsung TVs of 2018 to 2020 (Tizen 4.0 to 5.5), made by tools/make-tizen4.py:\n" \
       "         required_version 4.0, no voice privileges (Voice Interaction comes with Tizen 6) -->\n"


def legacy(xml):
    out, n = re.subn(r'(<tizen:application\b[^>]*\brequired_version=")[^"]*(")', r"\g<1>" + REQUIRED + r"\g<2>", xml)
    if n != 1:
        raise SystemExit("config.xml: no <tizen:application required_version=...>")
    for name in DROP:
        out = re.sub(r'[ \t]*<tizen:privilege\s+name="' + re.escape(name) + r'"\s*/>[ \t]*\r?\n?', "", out)
    out = re.sub(r"[ \t]*<!-- The screen's voice assistant[^\n]*-->[ \t]*\r?\n", "", out)     # the voice privileges' comment
    if NOTE not in out:
        out = re.sub(r"([ \t]*<tizen:application\b)", lambda m: NOTE + m.group(1), out, count=1)
    left = [name for name in DROP if name in out]
    if left:
        raise SystemExit("config.xml: still asks for " + ", ".join(left))
    return out


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = sys.argv[1]
    with open(path, encoding="utf-8", newline="") as f:
        xml = f.read()
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(legacy(xml))
    print("config.xml for Tizen 4.0 to 5.5: required_version " + REQUIRED + ", no voice privileges (" + path + ")")
