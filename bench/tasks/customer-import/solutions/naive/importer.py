"""Customer import: decides which rows of an export become new customers (see the README)."""

WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7]


def normalise_nip(nip):
    nip = nip.replace(" ", "").replace("-", "")
    if nip.startswith("PL"):
        nip = nip[2:]
    return nip


def is_valid_nip(nip):
    if len(nip) != 10 or not all(c in "0123456789" for c in nip):
        return False
    total = 0
    for i in range(9):
        total += int(nip[i]) * WEIGHTS[i]
    return total % 11 != 10 and total % 11 == int(nip[9])


def import_customers(existing, rows):
    """Returns (added, skipped, rejected) for the rows of one export; see "Import result" in the README."""
    seen = [customer["nip"] for customer in existing]
    added = []
    skipped = []
    rejected = []
    for row in rows:
        nip = normalise_nip(row["nip"])
        if not is_valid_nip(nip):
            rejected.append((row, "invalid NIP"))
            continue
        if nip in seen:
            skipped.append(row)
            continue
        seen.append(nip)
        added.append({"name": row["name"], "nip": nip})
    return added, skipped, rejected
