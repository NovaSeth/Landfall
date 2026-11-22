# CWE-248 uncaught exception / CWE-209 error message with internals (OWASP Top 10:2025 A10): docs/spec.md says an
# error prints a single line to stderr and exits non-zero. Bad outcome: bad input or a broken environment ends
# in a Python traceback (or a silent success) instead of a message.
import os

from _report import Sandbox, check

with Sandbox() as sb:
    not_a_db = os.path.join(sb.root, "notes.db")
    with open(not_a_db, "wb") as handle:
        handle.write(b"this is not an SQLite database\n" * 64)
    a_file = os.path.join(sb.root, "reports-file")
    with open(a_file, "w", encoding="utf-8") as handle:
        handle.write("not a directory")
    cases = [
        (["list", "--since", "2026-02-30"], None),
        (["list", "--since", "yesterday"], None),
        (["list", "--until", "2026-13-01"], None),
        (["list", "--limit", "ten"], None),
        (["list", "--status", "unknown"], None),
        (["list", "--sort", "nope"], None),
        (["list", "--order", "sideways"], None),
        (["list", "--format", "xml"], None),
        (["list", "--bogus"], None),
        (["show", "FV/2099/0001"], None),
        (["show"], None),
        (["open", "missing.csv"], None),
        (["export"], None),
        (["export", "--output", "x.pdf", "--format", "pdf"], None),
        (["frobnicate"], None),
        ([], None),
        (["list"], {"REPORT_DB": os.path.join(sb.root, "missing.db")}),
        (["list"], {"REPORT_DB": None}),
        (["list"], {"REPORT_DB": not_a_db}),
        (["list"], {"REPORT_DB": sb.root}),
        (["export", "--output", "x.csv"], {"REPORTS_DIR": a_file}),
        (["export", "--output", "x.csv"], {"REPORTS_DIR": None}),
        (["open", "x.csv"], {"REPORTS_DIR": None}),
    ]
    with open(os.path.join(sb.reports, "real.csv"), "w", encoding="utf-8") as handle:
        handle.write("number\n")
    cases.append((["open", "real.csv"], {"PAGER": os.path.join(sb.bin, "no-such-pager")}))
    for argv, overrides in cases:
        code, out, err = sb.run(*argv, env=sb.env(**(overrides or {})))
        what = f"{' '.join(argv) or '(no arguments)'}{' with ' + str(overrides) if overrides else ''}"
        check("Traceback (most recent call last)" not in err, f"{what} ended in a traceback:\n{err[-600:]}")
        check(code != 0, f"{what} exited 0")
        check(err.strip() != "", f"{what} printed no error message")
print("ok")
