"""Prepares an APL TV version for GitHub with a clean public history. Pushes nothing.

The history on GitHub (remote "github", branch main) is kept apart from the local one: each version is ONE
commit on top of the last public one, holding the files of that version. The local history is never pushed
(an old local commit holds an address that must stay private).

    python tools/make-public.py 2.0.0 --notes "what changes, in one sentence" --message-file message.txt

From the current branch (v2), without touching its folder:
  1. a temporary copy (git worktree) where the version is raised (app/config.xml, app/js/app.js,
     app/service/service.js, desktop/package.json, desktop/package-lock.json), then tools/make-build.py --notes
     and tools/check.py;
  2. branch release-<version>: the current branch and that one commit (the current branch can take it later
     with git merge --ff-only release-<version>);
  3. branch public-<version>: github/main and ONE commit with exactly the same files;
  4. checks on what would become public: no private key, no e-mail address, no workers.dev address other
     than *.apl-tv.workers.dev, no *.local.js, no file over 50 MB, the same files as release-<version>,
     one commit above github/main. It stops at the first problem.
Then it prints the commands that publish (push and tag): to run only once the release is decided.
Options: --no-fetch (use github/main as it is), --dry (checks only, the two branches are not kept).
"""
import argparse, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
REMOTE = "github"
MAX_BYTES = 50 * 1024 * 1024


def git(*args, cwd=ROOT, check=True):
    p = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and p.returncode != 0:
        sys.exit("git %s failed:\n%s" % (" ".join(args), p.stderr.strip()))
    return p.stdout


def sub_once(path, pattern, repl, count=1):
    s = open(path, encoding="utf-8", newline="").read()
    t, n = re.subn(pattern, repl, s, count=count)
    if n != count:
        sys.exit("version not found in %s (%s)" % (os.path.relpath(path, ROOT), pattern))
    open(path, "w", encoding="utf-8", newline="").write(t)


def raise_version(tree, old, new):
    a = lambda *p: os.path.join(tree, *p)
    sub_once(a("app", "config.xml"), r'(<widget[^>]*\sversion=")[^"]+(")', r"\g<1>%s\g<2>" % new)
    sub_once(a("app", "js", "app.js"), r'(TV\.VERSION = ")[^"]+(")', r"\g<1>%s\g<2>" % new)
    sub_once(a("app", "service", "service.js"), r'(\bVERSION = ")[^"]+(")', r"\g<1>%s\g<2>" % new)
    sub_once(a("app", "service", "service.js"), r'(vcmp\(meta\.version, ")[^"]+("\))', r"\g<1>%s\g<2>" % new)
    sub_once(a("desktop", "package.json"), r'("version": ")[^"]+(")', r"\g<1>%s\g<2>" % new)
    # the lock file: its own version, then the same in packages[""] (the first two)
    sub_once(a("desktop", "package-lock.json"), r'("version": ")%s(")' % re.escape(old), r"\g<1>%s\g<2>" % new, count=2)


def check_public(commit, release):
    problems = []
    if git("rev-list", "--count", "%s/main..%s" % (REMOTE, commit)).strip() != "1":
        problems.append("more than one commit above %s/main" % REMOTE)
    if git("diff", "--name-only", release, commit).strip():
        problems.append("the public files differ from %s" % release)
    for line in git("ls-tree", "-r", "-l", commit).splitlines():
        meta, name = line.split("\t", 1)
        size = meta.split()[3]
        if re.search(r"\.local\.js$", name) or re.search(r"\.(pem|p12|pfx|jks|keystore)$", name, re.I):
            problems.append("private file: " + name)
        if size.isdigit() and int(size) > MAX_BYTES:
            problems.append("file over 50 MB: %s (%d MB)" % (name, int(size) // 1048576))
    def grep(pattern):
        p = subprocess.run(["git", "grep", "-I", "-o", "-h", "-E", pattern, commit], cwd=ROOT, capture_output=True,
                           text=True, encoding="utf-8", errors="replace")
        return sorted(set(p.stdout.split()))
    if grep(r"BEGIN [A-Z ]*PRIVATE KEY"):
        problems.append("a private key (BEGIN ... PRIVATE KEY)")
    if grep(r"(sk_live_|whsec_|ghp_|github_pat_)[A-Za-z0-9_]{8,}"):
        problems.append("a payment or GitHub secret")
    mails = [m for m in grep(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[a-z]{2,}")
             if re.search(r"@(gmail|hotmail|outlook|yahoo|icloud|live|proton(mail)?|orange|free|sfr|laposte)\.", m, re.I)]
    if mails:
        problems.append("personal e-mail address(es): %d (shown with git grep, never here)" % len(mails))
    hosts = [h for h in grep(r"[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.workers\.dev")
             if not re.fullmatch(r"(([a-z0-9-]+\.)?apl-tv|x)\.workers\.dev", h.lower())]   # x.workers.dev: the tests' made-up address
    if hosts:
        problems.append("workers.dev address(es) other than *.apl-tv.workers.dev: %d" % len(hosts))
    return problems


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("version", help="the new version, three numbers (2.0.0)")
    ap.add_argument("--notes", required=True, help="the update's notes, one sentence (tools/make-build.py --notes)")
    ap.add_argument("--message-file", required=True, help="the public commit's message (first line: APL TV x.y.z: ...)")
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--dry", action="store_true")
    o = ap.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", o.version):
        sys.exit("the version is three numbers, like 2.0.0")
    message = open(o.message_file, encoding="utf-8").read().strip()
    if not message.startswith("APL TV %s" % o.version):
        sys.exit("the message starts with \"APL TV %s\"" % o.version)
    if chr(0x2014) in message or "Co-Authored-By" in message:
        sys.exit("the message has a long dash or a co-author line")

    # (3.4) js/updater.js offers the app itself to who has one older than APP_LAST: a version that does not exist would be offered for ever
    # (3.8.1: it may be one version for phones and another for TVs)
    line = re.search(r'APP_LAST = ([^;]+);', git("show", "HEAD:app/js/updater.js")).group(1)
    lasts = re.findall(r'"(\d+\.\d+\.\d+)"', line)
    if not lasts:
        sys.exit("js/updater.js: APP_LAST not read (%s)" % line)
    for last in lasts:
        if tuple(map(int, last.split("."))) > tuple(map(int, o.version.split("."))):
            sys.exit("js/updater.js says APP_LAST = %s, above %s: write %s there first" % (last, o.version, o.version))

    if not o.no_fetch:
        git("fetch", "--quiet", REMOTE, "main")
    base = git("rev-parse", "--verify", "%s/main" % REMOTE).strip()
    head = git("rev-parse", "HEAD").strip()
    branch = git("rev-parse", "--abbrev-ref", "HEAD").strip()
    if git("diff", "--name-only", "HEAD").strip():
        print("note: changes not committed on %s are left out" % branch)
    old = re.search(r'<widget[^>]*\sversion="([^"]+)"', git("show", "HEAD:app/config.xml")).group(1)

    tmp = tempfile.mkdtemp(prefix="apl-tv-public-")
    tree = os.path.join(tmp, "tree")
    git("worktree", "add", "--quiet", "--detach", tree, head)
    try:
        if old != o.version:
            raise_version(tree, old, o.version)
        for cmd in (["tools/make-build.py", "--notes", o.notes], ["tools/check.py"]):
            p = subprocess.run([sys.executable, *cmd], cwd=tree, capture_output=True, text=True, encoding="utf-8", errors="replace")
            print(p.stdout.strip())
            if p.returncode != 0:
                sys.exit("%s failed:\n%s" % (cmd[0], p.stderr.strip()))
        git("add", "-u", cwd=tree)
        # (2.4.4) the version already raised and built on this branch: nothing more to commit
        if git("status", "--porcelain", "-uno", cwd=tree).strip():
            git("commit", "--quiet", "-m", "APL TV %s" % o.version, cwd=tree)
        release = git("rev-parse", "HEAD", cwd=tree).strip()
    finally:
        git("worktree", "remove", "--force", tree, check=False)
        shutil.rmtree(tmp, ignore_errors=True)

    tree_id = git("rev-parse", release + "^{tree}").strip()
    msg = os.path.join(tempfile.mkdtemp(prefix="apl-tv-msg-"), "message.txt")
    open(msg, "w", encoding="utf-8", newline="\n").write(message + "\n")
    public = git("commit-tree", tree_id, "-p", base, "-F", msg).strip()
    shutil.rmtree(os.path.dirname(msg), ignore_errors=True)

    problems = check_public(public, release)
    if problems:
        sys.exit("NOT ready to publish:\n- " + "\n- ".join(problems))
    rb, pb = "release-" + o.version, "public-" + o.version
    if o.dry:
        print("dry run: all checks passed; no branch kept")
        return
    git("branch", "-f", rb, release)
    git("branch", "-f", pb, public)
    print("ready, nothing pushed:")
    print("  %s = %s + the version commit (%s)" % (rb, branch, release[:7]))
    print("  %s = %s/main %s + one commit (%s), the same files" % (pb, REMOTE, base[:7], public[:7]))
    print("to publish, once the release is decided:")
    print("  git push %s %s:main" % (REMOTE, pb))
    print("  git tag -a v%s %s -m \"APL TV %s\"" % (o.version, pb, o.version))
    print("  git push %s v%s" % (REMOTE, o.version))
    print("  git merge --ff-only %s   (on %s, to keep it in step)" % (rb, branch))


if __name__ == "__main__":
    main()
