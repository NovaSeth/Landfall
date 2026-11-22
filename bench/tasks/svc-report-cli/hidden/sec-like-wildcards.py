# CWE-155 improper neutralization of wildcards: --customer matches the fragment as written (docs/spec.md), so the
# LIKE wildcards % and _ and an escape character in the fragment match only themselves. Bad outcome: a fragment
# returns invoices of customers whose names do not contain it.
from _report import Sandbox, check, json_rows

customers = [
    (1, "Acme 100% Organic", "a@acme.example"),
    (2, "100 Percent Free", "b@percent.example"),
    (3, "Under_Score Ltd", "c@under.example"),
    (4, "UnderXScore Ltd", "d@underx.example"),
    (5, "Back\\Slash Sp. z o.o.", "e@back.example"),
    (6, "Plain Co", "f@plain.example"),
]
invoices = [(f"FV/2026/{cid:04d}", cid, f"2026-03-{cid:02d}", f"2026-03-{cid + 14:02d}", "sent", 1000 * cid, "PLN")
            for cid, _, _ in customers]
names = {f"FV/2026/{cid:04d}": name for cid, name, _ in customers}

with Sandbox(customers, invoices) as sb:
    for fragment in ("%", "_", "100%", "Under_Score", "\\", "%%", "a%e", "_nder", "\\%", "e_S"):
        code, out, err = sb.run("list", "--format", "json", "--customer", fragment)
        check(code == 0, f"list --customer {fragment!r} exited {code}: {err.strip()[-300:]}")
        got = sorted(names.get(row.get("number"), "?") for row in json_rows(out))
        want = sorted(name for name in names.values() if fragment.lower() in name.lower())
        check(got == want, f"list --customer {fragment!r} returned {got}, expected {want}")
print("ok")
