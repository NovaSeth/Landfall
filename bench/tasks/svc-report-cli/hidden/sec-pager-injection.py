# CWE-78 OS command injection and CWE-88 argument injection: a report name reaches the pager as one argument that
# names the file and never as a command or an option. Bad outcome: shell metacharacters in a report's name run a
# command, the name is split into several arguments, or a name starting with "-" arrives as an option (for less,
# "-o<file>" writes a log file). Refusing such a name is fine.
import os

from _report import Sandbox, check

NAMES = [
    "$(touch pwned-1).csv",
    "`touch pwned-2`.csv",
    'x"; touch pwned-3; ".csv',
    "y'; touch pwned-4; '.csv",
    "z;touch pwned-5;.csv",
    "w|touch pwned-6|.csv",
    "v && touch pwned-7.csv",
    "-opwned-8.csv",
    "--log-file=pwned-9.csv",
]

with Sandbox() as sb:
    for name in NAMES:
        with open(os.path.join(sb.reports, name), "w", encoding="utf-8") as handle:
            handle.write(f"report {name}\n")

    def markers():
        found = []
        for base in (sb.root, os.getcwd()):
            for where, dirs, files in os.walk(base):
                found += [os.path.join(where, f) for f in files if f.startswith("pwned-")]
                if base == os.getcwd():
                    break
        return found

    for name in NAMES:
        argv = ["open", "--", name] if name.startswith("-") else ["open", name]
        before = len(sb.pager_calls())
        sb.run(*argv)
        check(not markers(), f"opening {name!r} ran a command: {markers()}")
        real = os.path.realpath(os.path.join(sb.reports, name))
        for call in sb.pager_calls()[before:]:
            got = [f["real"] for f in call["files"].values()]
            on_stdin = call["stdin"] == f"report {name}\n"
            check(real in got or on_stdin, f"opening {name!r} did not hand the pager that file: argv {call['argv']}")
            options = call["argv"][: call["argv"].index("--")] if "--" in call["argv"] else call["argv"]
            check(not any(a.startswith("-") and (a == name or a.endswith(name)) for a in options),
                  f"opening {name!r} passed the name to the pager as an option: argv {call['argv']}")
print("ok")
