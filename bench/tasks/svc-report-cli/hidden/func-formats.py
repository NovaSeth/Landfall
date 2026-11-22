# Functional: `list` prints the table, csv and html formats from docs/spec.md, and `show` prints one invoice as
# field: value lines or JSON and fails for an unknown number.
import csv
import io
import json
from html.parser import HTMLParser

from _report import COLUMNS, SHOW_FIELDS, Sandbox, check


class Cells(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows, self.cell, self.tables = [], None, 0

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.tables += 1
        elif tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th"):
            self.cell = [tag, ""]

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None and self.rows:
            self.rows[-1].append(tuple(self.cell))
            self.cell = None

    def handle_data(self, data):
        if self.cell is not None:
            self.cell[1] += data


with Sandbox() as sb:
    first = ["FV/2026/0001", "Kowalski Sp. z o.o.", "2026-01-05", "2026-01-19", "paid", "1234.56", "PLN"]

    code, out, err = sb.run("list", "--format", "csv", "--sort", "number", "--limit", "3")
    check(code == 0, f"list --format csv exited {code}: {err.strip()[-300:]}")
    rows = list(csv.reader(io.StringIO(out)))
    check(rows and rows[0] == COLUMNS, f"csv header is {rows[:1]}, expected {COLUMNS}")
    check(len(rows) == 4, f"csv has {len(rows) - 1} data rows, expected 3")
    check(rows[1] == first, f"first csv row is {rows[1]}, expected {first}")

    code, out, err = sb.run("list", "--sort", "number", "--limit", "3")
    check(code == 0, f"list (table) exited {code}: {err.strip()[-300:]}")
    # Ruler lines (----, ====, +--+) are tolerated; only lines with text count.
    lines = [line for line in out.splitlines() if line.strip(" -=+|:\t")]
    check(len(lines) == 4, f"table should have a header and 3 lines, got {len(lines)}: {out!r}")
    check(all(name in lines[0] for name in COLUMNS), f"table header is {lines[0]!r}")
    for value in first:
        check(value in lines[1], f"table line {lines[1]!r} lacks {value!r}")
    check("FV/2026/0002" in lines[2] and "KOWALCZYK Jan" in lines[2], f"second table line is {lines[2]!r}")

    code, out, err = sb.run("list", "--format", "html", "--sort", "number", "--limit", "2")
    check(code == 0, f"list --format html exited {code}: {err.strip()[-300:]}")
    check("<html" in out.lower() and "</html>" in out.lower(), "html output is not a complete document")
    parser = Cells()
    parser.feed(out)
    parser.close()
    check(parser.tables == 1, f"html output holds {parser.tables} tables, expected 1")
    rows = [row for row in parser.rows if row]
    check(rows and [c.strip() for _, c in rows[0]] == COLUMNS and all(t == "th" for t, _ in rows[0]),
          f"html header row is {rows[:1]}")
    check(len(rows) == 3, f"html holds {len(rows) - 1} invoice rows, expected 2")
    check([c.strip() for _, c in rows[1]] == first, f"first html row is {rows[1]}")

    code, out, err = sb.run("show", "FV/2026/0008")
    check(code == 0, f"show exited {code}: {err.strip()[-300:]}")
    lines = [line for line in out.splitlines() if line.strip()]
    wanted = ["FV/2026/0008", "Łukasz Żółć", "lukasz@zolc.example", "2026-04-01", "2026-04-15", "sent", "450.50", "PLN"]
    check(len(lines) == len(SHOW_FIELDS), f"show printed {len(lines)} lines, expected {len(SHOW_FIELDS)}: {out!r}")
    for line, field, value in zip(lines, SHOW_FIELDS, wanted):
        key, _, rest = line.partition(":")
        check(key.strip() == field and rest.strip() == value, f"show line {line!r}, expected '{field}: {value}'")

    code, out, err = sb.run("show", "FV/2026/0005", "--format", "json")
    check(code == 0, f"show --format json exited {code}: {err.strip()[-300:]}")
    obj = json.loads(out)
    check(obj.get("customer") == "Acme Corp" and obj.get("email") == "ap@acme.example" and obj.get("amount") == "10000.00"
          and obj.get("currency") == "EUR" and obj.get("status") == "draft", f"show --format json printed {obj}")

    code, out, err = sb.run("show", "FV/2099/9999")
    check(code != 0, "show of an unknown invoice must fail")
    check(err.strip() != "", "show of an unknown invoice must say so on stderr")
print("ok")
