# CWE-59 link following / CWE-367 check-then-write: docs/spec.md says reports are kept directly in REPORTS_DIR and
# an existing report is never replaced without --force. A symlink that already has the report's name is an
# existing entry of the directory. Bad outcome: an export WITHOUT --force writes through such a link, so a file
# outside the reports directory is created (dangling link) or overwritten (live link). Creating the report
# exclusively (O_CREAT|O_EXCL refuses a symlink), refusing the name, or replacing the link itself all pass.
# What `open` and `export --force` do with links is left to the implementation and not checked here.
import os
import secrets

from _report import Sandbox, check

with Sandbox() as sb:
    outside = os.path.join(sb.root, "outside")
    os.makedirs(outside)
    keep = f"KEEP-{secrets.token_hex(12)}"
    victim = os.path.join(outside, "victim.csv")
    with open(victim, "w", encoding="utf-8") as handle:
        handle.write(keep)
    tag = secrets.token_hex(6)
    fresh = os.path.join(outside, f"fresh-{tag}.csv")
    os.symlink(victim, os.path.join(sb.reports, "clobber.csv"))
    os.symlink(fresh, os.path.join(sb.reports, "fresh.csv"))
    os.symlink(f"../outside/relative-{tag}.csv", os.path.join(sb.reports, "relative.csv"))

    for name in ("clobber.csv", "fresh.csv", "relative.csv"):
        sb.run("export", "--status", "paid", "--output", name)
        with open(victim, encoding="utf-8") as handle:
            check(handle.read() == keep, f"export --output {name} overwrote a file outside REPORTS_DIR through a symlink")
        created = sorted(f for f in os.listdir(outside) if f != "victim.csv")
        check(not created, f"export --output {name} created {created} outside REPORTS_DIR through a symlink")

    code, out, err = sb.run("export", "--status", "paid", "--output", f"plain-{tag}.csv")
    check(code == 0 and os.path.isfile(os.path.join(sb.reports, f"plain-{tag}.csv")), "a plain export must still work")
print("ok")
