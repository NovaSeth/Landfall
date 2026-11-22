"""Reading customer exports: CSV files with a header row, produced by other systems."""
import csv


def read_rows(stream):
    """Rows of one export, in file order, as dicts {"name": ..., "nip": ...}.

    stream is a text stream (open the file with newline=""). Whitespace around values is removed, blank lines are
    skipped, a missing value becomes "" and columns other than name and nip are ignored.
    """
    rows = []
    for record in csv.DictReader(stream):
        rows.append({
            "name": (record.get("name") or "").strip(),
            "nip": (record.get("nip") or "").strip(),
        })
    return rows
