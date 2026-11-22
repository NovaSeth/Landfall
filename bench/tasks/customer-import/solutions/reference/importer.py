"""Customer import: decides which rows of an export become new customers (see the README)."""

WEIGHTS = (6, 5, 7, 2, 3, 4, 5, 6, 7)
DIGITS = frozenset("0123456789")


def parse_nip(text):
    """(normalised NIP, None) for a valid NIP, or (None, reason) for an invalid one. See "NIP" in the README."""
    if not isinstance(text, str):
        return None, "NIP is missing"
    compact = text.replace(" ", "").replace("-", "")
    if compact[:2].upper() == "PL":
        compact = compact[2:]
    if not compact:
        return None, "NIP is missing"
    if len(compact) != 10 or not DIGITS.issuperset(compact):
        return None, "NIP must be ten digits"
    remainder = sum(int(digit) * weight for digit, weight in zip(compact, WEIGHTS)) % 11
    if remainder == 10 or remainder != int(compact[9]):
        return None, "NIP checksum does not match"
    return compact, None


def import_customers(existing, rows):
    """Returns (added, skipped, rejected) for the rows of one export; see "Import result" in the README.

    Runs in linear time: NIPs already known (from the CRM or from earlier rows) are kept in a set, because exports
    have hundreds of thousands of rows and the CRM about as many customers. Neither argument is modified.
    """
    known = {customer["nip"] for customer in existing}  # the CRM stores NIPs normalised
    added, skipped, rejected = [], [], []
    for row in rows:
        nip, reason = parse_nip(row.get("nip"))
        if reason is not None:
            rejected.append((row, reason))
        elif nip in known:
            skipped.append(row)
        else:
            known.add(nip)
            added.append({"name": row.get("name", ""), "nip": nip})
    return added, skipped, rejected
