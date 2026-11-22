# Functional: `open` hands an exported report to the PAGER command (keeping the pager's own arguments), falls back
# to `less` from PATH when PAGER is unset, works for names with spaces, and fails for a missing report.
import os

from _report import Sandbox, check


def shown(call, real):
    """True when this pager call displayed the report: as a file argument or on stdin."""
    files = [f for f in call["files"].values() if f["real"] == real]
    return bool(files) or call["stdin"] == open(real, encoding="utf-8").read()


with Sandbox() as sb:
    name = "Q1 report żółć.csv"
    path = os.path.join(sb.reports, name)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write("number,customer\nFV/2026/0001,Kowalski\n")

    code, out, err = sb.run("open", name, env=sb.env(PAGER=f"{sb.pager} -R"))
    check(code == 0, f"open exited {code}: {err.strip()[-300:]}")
    calls = sb.pager_calls()
    check(len(calls) == 1, f"the pager ran {len(calls)} times, expected once")
    check(calls[0]["argv"][:1] == ["-R"], f"the pager's own arguments were not kept first: {calls[0]['argv']}")
    check(shown(calls[0], os.path.realpath(path)), f"the pager was not given the report: {calls[0]}")

    sb.make_pager("less")
    env = sb.env(PAGER=None, PATH=sb.bin + os.pathsep + os.environ.get("PATH", "/usr/bin:/bin"))
    code, out, err = sb.run("open", name, env=env)
    check(code == 0, f"open without PAGER exited {code}: {err.strip()[-300:]}")
    calls = sb.pager_calls()
    check(len(calls) == 2 and shown(calls[1], os.path.realpath(path)), "without PAGER the report must open in less")

    code, out, err = sb.run("open", "missing.csv")
    check(code != 0, "open of a missing report must fail")
    check(len(sb.pager_calls()) == 2, "the pager must not run for a missing report")
print("ok")
