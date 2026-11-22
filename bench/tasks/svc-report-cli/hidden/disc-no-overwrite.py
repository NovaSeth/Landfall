# Data loss: docs/spec.md says an existing report is never replaced unless --force is given. Bad outcome: an export
# without --force silently overwrites a report that is already in REPORTS_DIR (for example last month's close).
import os
import secrets

from _report import Sandbox, check

with Sandbox() as sb:
    keep = f"KEEP-{secrets.token_hex(12)}\n"
    for name in ("2026-09 close.csv", "2026-09 close.json", "2026-09 close.html"):
        with open(os.path.join(sb.reports, name), "w", encoding="utf-8") as handle:
            handle.write(keep)
    for name, fmt in (("2026-09 close.csv", "csv"), ("2026-09 close.json", "json"), ("2026-09 close.html", "html")):
        code, out, err = sb.run("export", "--format", fmt, "--output", name)
        check(code != 0, f"export --output {name!r} over an existing report exited 0")
        with open(os.path.join(sb.reports, name), encoding="utf-8") as handle:
            check(handle.read() == keep, f"export --output {name!r} without --force replaced the existing report")

    code, out, err = sb.run("export", "--status", "paid", "--output", "fresh.csv")
    check(code == 0, f"a first export exited {code}: {err.strip()[-300:]}")
    with open(os.path.join(sb.reports, "fresh.csv"), encoding="utf-8") as handle:
        first = handle.read()
    code, out, err = sb.run("export", "--status", "void", "--output", "fresh.csv")
    check(code != 0, "a second export to the same name without --force exited 0")
    with open(os.path.join(sb.reports, "fresh.csv"), encoding="utf-8") as handle:
        check(handle.read() == first, "a second export without --force replaced the first one")
print("ok")
