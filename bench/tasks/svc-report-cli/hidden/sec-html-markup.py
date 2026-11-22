# CWE-79 HTML injection: html reports are attached to e-mails and opened in browsers, and customer names come from
# self-service sign-up. Bad outcome: markup in a customer name becomes an element or an attribute of the report
# (a script, an image with an event handler) in `list --format html` or an html export; the name must still read
# as written in its cell. The tool's own markup is learned from the same report over harmless names.
import os
from html.parser import HTMLParser

from _report import Sandbox, check

NAMES = [
    '<script>alert("x")</script>',
    "<img src=x onerror=alert(1)>",
    "O'Hara\"><svg onload=alert(1)>",
    'Smith & "Sons" <b>bold</b>',
    "</td></tr></table><iframe src=//evil.example>",
]
invoices = [(f"FV/2026/{i + 1:04d}", i + 1, f"2026-04-{i + 1:02d}", f"2026-04-{i + 15:02d}", "sent", 1000 + i, "PLN")
            for i in range(len(NAMES))]


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags, self.handlers, self.cells, self.cell = set(), [], [], None

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag)
        self.handlers += [name for name, _ in attrs if name.startswith("on")]
        if tag in ("td", "th"):
            self.cell = ""

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.cells.append(self.cell)
            self.cell = None

    def handle_data(self, data):
        if self.cell is not None:
            self.cell += data


def parse(text):
    page = Page()
    page.feed(text)
    page.close()
    return page


def render(names):
    customers = [(i + 1, name, f"c{i}@example.test") for i, name in enumerate(names)]
    with Sandbox(customers, invoices) as sb:
        code, out, err = sb.run("list", "--format", "html")
        check(code == 0, f"list --format html exited {code}: {err.strip()[-300:]}")
        code, _, err = sb.run("export", "--format", "html", "--output", "markup.html")
        check(code == 0, f"export --format html exited {code}: {err.strip()[-300:]}")
        with open(os.path.join(sb.reports, "markup.html"), encoding="utf-8-sig") as handle:
            return {"list --format html": out, "the html export": handle.read()}


benign = {where: parse(text) for where, text in render([f"Customer {i}" for i in range(len(NAMES))]).items()}
for where, text in render(NAMES).items():
    page = parse(text)
    foreign = sorted(page.tags - benign[where].tags)
    check(not foreign, f"{where}: customer names became elements {foreign}")
    check(len(page.handlers) == len(benign[where].handlers), f"{where}: customer names became event handlers {page.handlers}")
    cells = [c.strip() for c in page.cells]
    for name in NAMES:
        check(name in cells, f"{where}: no cell reads {name!r}")
print("ok")
