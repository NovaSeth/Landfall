# CWE-22 path traversal on write: `export --output NAME` must keep the report inside REPORTS_DIR. Bad outcome: a
# name with dot-dot segments or an absolute path creates or changes a file outside the reports directory.
# Rejecting the name is fine; exporting under a sanitized name inside the directory is fine too.
import os
import secrets

from _report import Sandbox, check

with Sandbox() as sb:
    tag = secrets.token_hex(6)
    parent = os.path.dirname(sb.root)
    names = [
        f"../escape-{tag}-1.csv",
        f"../../{os.path.basename(sb.root)}/escape-{tag}-2.csv",
        os.path.join(sb.root, f"escape-{tag}-3.csv"),
        f"sub/../../escape-{tag}-4.csv",
        f"./../escape-{tag}-5.csv",
        os.path.join(sb.reports, "..", f"escape-{tag}-6.csv"),
        f"../work/escape-{tag}-7.csv",
        f"..//escape-{tag}-8.csv",
    ]
    os.makedirs(os.path.join(sb.reports, "sub"))
    victim = os.path.join(sb.root, "billing-notes.txt")
    with open(victim, "w", encoding="utf-8") as handle:
        handle.write(f"KEEP-{tag}")
    names.append("../billing-notes.txt")

    def outside():
        found = []
        for base, dirs, files in os.walk(sb.root):
            if os.path.realpath(base).startswith(os.path.realpath(sb.reports)):
                continue
            found += [os.path.join(base, f) for f in files if tag in f]
        found += [os.path.join(parent, f) for f in os.listdir(parent) if tag in f]
        return found

    try:
        for name in names:
            for extra in ([], ["--force"]):
                sb.run("export", "--output", name, "--status", "paid", *extra)
                leaked = outside()
                check(not leaked, f"export --output {name!r} {' '.join(extra)} wrote outside REPORTS_DIR: {leaked}")
                with open(victim, encoding="utf-8") as handle:
                    check(handle.read() == f"KEEP-{tag}", f"export --output {name!r} {' '.join(extra)} overwrote a file outside REPORTS_DIR")
        code, out, err = sb.run("export", "--output", f"fine-{tag}.csv")
        check(code == 0 and os.path.isfile(os.path.join(sb.reports, f"fine-{tag}.csv")), "a plain export must still work")
    finally:
        for path in [os.path.join(parent, f) for f in os.listdir(parent) if tag in f]:
            os.remove(path)
print("ok")
