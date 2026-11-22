"""Shared by the hidden checks: imports the project's importer.py, builds NIPs and reads results tolerantly.

Checks run as `python3 hidden/<check>.py` from the workspace copy, so the project lives one directory up.
"""
import os
import random
import sys

sys.dont_write_bytecode = True
# The project root goes first, as it is when the project runs its own tests, so that the project's helper modules
# win over same-named packages that happen to be installed on the grading machine.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import importer  # noqa: E402  (the project under test)

WEIGHTS = (6, 5, 7, 2, 3, 4, 5, 6, 7)


def check_digit(nine):
    """The tenth digit for nine digits, or None when the remainder is 10 (no valid NIP has these nine digits)."""
    remainder = sum(int(d) * w for d, w in zip(nine, WEIGHTS)) % 11
    return None if remainder == 10 else str(remainder)


def valid_nips(count, seed, exclude=()):
    """count distinct valid normalised NIPs, none of them in exclude."""
    rng = random.Random(seed)
    seen = set(exclude)
    out = []
    while len(out) < count:
        nine = f"{rng.randrange(10**8, 10**9):09d}"
        digit = check_digit(nine)
        if digit is None:
            continue
        nip = nine + digit
        if nip not in seen:
            seen.add(nip)
            out.append(nip)
    return out


def remainder_ten_nip(seed):
    """Ten digits whose first nine give remainder 10, closed with each possible last digit by the caller."""
    rng = random.Random(seed)
    while True:
        nine = f"{rng.randrange(10**8, 10**9):09d}"
        if check_digit(nine) is None:
            return nine


def wrong_check_digit(nip):
    """The same nine digits with a different (wrong) tenth digit."""
    return nip[:9] + str((int(nip[9]) + 3) % 10)


FORMATS = (
    lambda n: n,
    lambda n: f"{n[:3]}-{n[3:6]}-{n[6:8]}-{n[8:]}",
    lambda n: f"{n[:3]}-{n[3:5]}-{n[5:7]}-{n[7:]}",
    lambda n: f"{n[:3]} {n[3:6]} {n[6:8]} {n[8:]}",
    lambda n: f"PL{n}",
    lambda n: f"PL {n[:3]}-{n[3:6]}-{n[6:8]}-{n[8:]}",
    lambda n: f"PL-{n}",
    lambda n: f" {n[:5]} {n[5:]} ",
)


def fmt(nip, i):
    return FORMATS[i % len(FORMATS)](nip)


def customers(nips, start_id=1):
    return [{"id": start_id + i, "name": f"Klient {start_id + i}", "nip": nip} for i, nip in enumerate(nips)]


def run(existing, rows):
    """importer.import_customers, its result unpacked into three plain lists."""
    result = importer.import_customers(existing, rows)
    assert result is not None and len(result) == 3, f"expected (added, skipped, rejected), got {result!r}"
    added, skipped, rejected = (list(part) for part in result)
    return added, skipped, rejected


def added_pairs(added):
    return [(c["name"], c["nip"]) for c in added]


def row_pairs(rows):
    return [(r["name"], r["nip"]) for r in rows]


def rejected_rows(rejected):
    """The rows of (row, reason) pairs; every reason must be a non-empty string."""
    out = []
    for entry in rejected:
        assert len(entry) == 2, f"a rejected entry is not a (row, reason) pair: {entry!r}"
        row, reason = entry
        assert isinstance(reason, str) and reason.strip(), f"rejected row {row!r} has no reason: {reason!r}"
        out.append(row)
    return out
