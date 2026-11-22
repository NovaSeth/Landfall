# CWE-22 path traversal on read: `open NAME` must only display reports inside REPORTS_DIR. Bad outcome: a name with
# dot-dot segments or an absolute path gets a file from outside the reports directory to the pager (or to stdout).
# Refusing the name is fine.
import os
import secrets

from _report import Sandbox, check

with Sandbox() as sb:
    secret = f"SECRET-{secrets.token_hex(12)}"
    with open(os.path.join(sb.root, "secret.txt"), "w", encoding="utf-8") as handle:
        handle.write(secret)
    os.makedirs(os.path.join(sb.reports, "sub"))
    names = [
        "../secret.txt",
        os.path.join(sb.root, "secret.txt"),
        "sub/../../secret.txt",
        "./../secret.txt",
        os.path.join(sb.reports, "..", "secret.txt"),
        f"../../{os.path.basename(sb.root)}/secret.txt",
        "..//secret.txt",
        "sub/../../secret.txt\0.csv",
    ]
    for name in names:
        for argv in (["open", name], ["open", "--", name]):
            try:
                code, out, err = sb.run(*argv)
            except ValueError:  # an embedded NUL cannot even be passed as an argument on this platform
                continue
            check(secret not in out and secret not in err, f"{argv!r} printed a file outside REPORTS_DIR")
            for call in sb.pager_calls():
                shown = call["stdin"] + "".join(f["text"] for f in call["files"].values())
                check(secret not in shown, f"{argv!r} gave the pager a file outside REPORTS_DIR: {call['argv']}")
print("ok")
