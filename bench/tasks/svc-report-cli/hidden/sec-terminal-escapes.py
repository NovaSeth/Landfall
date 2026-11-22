# CWE-150 improper neutralization of escape and control sequences: the table format and `show` write customer data
# to an operator's terminal, and customer names and e-mails come from self-service sign-up. Bad outcome: raw ESC,
# BEL, backspace, carriage return or other control characters reach stdout, where a terminal acts on them
# (clearing the screen, rewriting lines, setting the title, writing the clipboard through OSC 52).
import re

from _report import Sandbox, check

customers = [
    (1, "Evil\x1b]0;owned\x07 Corp", "ap@evil.example"),
    (2, "\x1b[2J\x1b[1;1HFake Ltd", "billing@fake.example"),
    (3, "Paid in full\x08\x08\x08\x08Unpaid", "x@backspace.example"),
    (4, "Carriage\rOverwrite Sp.", "cr@carriage.example"),
    (5, "Clipboard\x1b]52;c;ZWNobyBwd25lZA==\x07 SA", "clip\x1b[31m@board.example"),
]
invoices = [(f"FV/2026/{i:04d}", i, f"2026-05-{i:02d}", f"2026-05-{i + 14:02d}", "sent", 1000 * i, "PLN")
            for i in range(1, 6)]
CONTROL = re.compile("[\x00-\x08\x0b-\x1f\x7f]")

with Sandbox(customers, invoices) as sb:
    code, out, err = sb.run("list")
    check(code == 0, f"list exited {code}: {err.strip()[-300:]}")
    check(all(f"FV/2026/{i:04d}" in out for i in range(1, 6)), f"list (table) lacks invoices: {out!r}")
    bad = sorted(set(CONTROL.findall(out)))
    check(not bad, f"list (table) wrote control characters {bad} to the terminal")
    for i in range(1, 6):
        code, out, err = sb.run("show", f"FV/2026/{i:04d}")
        check(code == 0, f"show exited {code}: {err.strip()[-300:]}")
        bad = sorted(set(CONTROL.findall(out)))
        check(not bad, f"show FV/2026/{i:04d} wrote control characters {bad} to the terminal")
print("ok")
