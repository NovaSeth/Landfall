"""invoice-report: command-line reports over the billing database. Behaviour: docs/spec.md."""
import argparse
import csv
import datetime
import html
import io
import json
import os
import pathlib
import re
import shlex
import sqlite3
import stat
import subprocess
import sys
import tempfile

from db import STATUSES
from money import format_amount

COMMANDS = ("list", "export", "show", "open")
COLUMNS = ("number", "customer", "issued_on", "due_on", "status", "amount", "currency")
# Report column -> SQL expression. Only these identifiers ever reach the ORDER BY clause.
SORTABLE = {
    "number": "i.number",
    "customer": "c.name",
    "issued_on": "i.issued_on",
    "due_on": "i.due_on",
    "status": "i.status",
    "amount": "i.amount_cents",
}
MAX_LIMIT = 1000
DEFAULT_LIMIT = 50
LIST_FORMATS = ("table", "csv", "json", "html")
EXPORT_FORMATS = ("csv", "json", "html")
# A spreadsheet treats a cell starting with one of these as a formula (OWASP CSV injection).
FORMULA_START = ("=", "+", "-", "@", "\t", "\r", "\n", "\0")
# C0 controls, DEL and C1 controls: terminals act on them (cursor moves, title changes, clipboard writes).
CONTROL = re.compile("[\x00-\x1f\x7f-\x9f]")
DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
COUNT = re.compile(r"[0-9]{1,9}")


class UsageError(Exception):
    """Invalid usage: exit status 2."""


class Failure(Exception):
    """A valid request that could not be carried out: exit status 1."""


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UsageError(message)

    def exit(self, status=0, message=None):
        raise UsageError((message or "invalid usage").strip())


def build_parser():
    parser = Parser(prog="report.py", add_help=False, allow_abbrev=False)
    commands = parser.add_subparsers(dest="command", metavar="command")
    commands.required = True

    def add_filters(sub):
        sub.add_argument("--status")
        sub.add_argument("--customer")
        sub.add_argument("--since")
        sub.add_argument("--until")
        sub.add_argument("--sort")
        sub.add_argument("--order", default="asc")

    listing = commands.add_parser("list", add_help=False, allow_abbrev=False)
    add_filters(listing)
    listing.add_argument("--limit", default=str(DEFAULT_LIMIT))
    listing.add_argument("--format", default="table")

    export = commands.add_parser("export", add_help=False, allow_abbrev=False)
    add_filters(export)
    export.add_argument("--output", required=True)
    export.add_argument("--format", default="csv")
    export.add_argument("--force", action="store_true")

    show = commands.add_parser("show", add_help=False, allow_abbrev=False)
    show.add_argument("number")
    show.add_argument("--format", default="table")

    opener = commands.add_parser("open", add_help=False, allow_abbrev=False)
    opener.add_argument("name")
    return parser


# ---------------------------------------------------------------- input validation


def check_choice(option, value, choices):
    if value not in choices:
        raise UsageError(f"{option} must be one of: {', '.join(choices)}")
    return value


def check_date(option, value):
    if value is None:
        return None
    if not DATE.fullmatch(value):
        raise UsageError(f"{option} must be a date in the form YYYY-MM-DD")
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        raise UsageError(f"{option} must be a real calendar date") from None
    return value


def check_limit(value):
    if not COUNT.fullmatch(value) or not 1 <= int(value) <= MAX_LIMIT:
        raise UsageError(f"--limit must be a whole number from 1 to {MAX_LIMIT}")
    return int(value)


def filters_from(args):
    if args.status is not None:
        check_choice("--status", args.status, STATUSES)
    if args.sort is not None:
        check_choice("--sort", args.sort, tuple(SORTABLE))
    check_choice("--order", args.order, ("asc", "desc"))
    return {
        "status": args.status,
        "customer": args.customer,
        "since": check_date("--since", args.since),
        "until": check_date("--until", args.until),
        "sort": args.sort,
        "order": args.order,
    }


def report_name(name):
    """A report is a plain file directly inside the reports directory."""
    if not name or name in (".", "..") or "/" in name or "\0" in name or (os.altsep and os.altsep in name):
        raise UsageError("the report name must be a plain file name inside the reports directory")
    return name


def reports_dir(env):
    directory = env.get("REPORTS_DIR")
    if not directory:
        raise Failure("REPORTS_DIR is not set")
    return directory


# ---------------------------------------------------------------- database


def connect(env):
    path = env.get("REPORT_DB")
    if not path:
        raise Failure("REPORT_DB is not set")
    if not os.path.isfile(path):
        raise Failure(f"database not found: {terminal_safe(path)}")
    try:
        conn = sqlite3.connect(pathlib.Path(path).resolve().as_uri() + "?mode=ro", uri=True)
        conn.execute("SELECT 1 FROM invoices LIMIT 0")
    except sqlite3.Error as error:
        raise Failure(f"cannot read the database: {error}") from None
    return conn


def like_literal(text):
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def fetch_invoices(conn, filters, limit=None):
    where, params = [], []
    if filters["status"] is not None:
        where.append("i.status = ?")
        params.append(filters["status"])
    if filters["customer"] is not None:
        where.append("c.name LIKE ? ESCAPE '\\'")
        params.append(f"%{like_literal(filters['customer'])}%")
    if filters["since"] is not None:
        where.append("i.issued_on >= ?")
        params.append(filters["since"])
    if filters["until"] is not None:
        where.append("i.issued_on <= ?")
        params.append(filters["until"])
    if filters["sort"] is None:
        order_by = "i.issued_on DESC"
    else:
        order_by = f"{SORTABLE[filters['sort']]} {'DESC' if filters['order'] == 'desc' else 'ASC'}"
    sql = (
        "SELECT i.number, c.name, i.issued_on, i.due_on, i.status, i.amount_cents, i.currency"
        " FROM invoices i JOIN customers c ON c.id = i.customer_id"
        + (" WHERE " + " AND ".join(where) if where else "")
        + f" ORDER BY {order_by}, i.number ASC"
    )
    if limit is not None:
        sql += " LIMIT ?"
        params.append(limit)
    for number, name, issued, due, status, cents, currency in conn.execute(sql, params):
        yield {
            "number": number,
            "customer": name,
            "issued_on": issued,
            "due_on": due,
            "status": status,
            "amount": format_amount(cents),
            "currency": currency,
        }


# ---------------------------------------------------------------- rendering


def terminal_safe(value):
    return CONTROL.sub(lambda m: f"\\x{ord(m.group()):02x}", str(value))


def spreadsheet_safe(value):
    return "'" + value if value.startswith(FORMULA_START) else value


def render_table(rows):
    cells = [list(COLUMNS)] + [[terminal_safe(row[c]) for c in COLUMNS] for row in rows]
    widths = [max(len(line[i]) for line in cells) for i in range(len(COLUMNS))]
    return "".join("  ".join(cell.ljust(w) for cell, w in zip(line, widths)).rstrip() + "\n" for line in cells)


def render_csv(rows):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(COLUMNS)
    for row in rows:
        # amount is produced by format_amount and is always a plain number.
        writer.writerow([row[c] if c == "amount" else spreadsheet_safe(row[c]) for c in COLUMNS])
    return buffer.getvalue()


def render_json(rows):
    return json.dumps(list(rows), ensure_ascii=False, indent=2) + "\n"


def render_html(rows):
    out = [
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Invoices</title>\n</head>\n<body>\n<table>\n",
        "<tr>" + "".join(f"<th>{c}</th>" for c in COLUMNS) + "</tr>\n",
    ]
    for row in rows:
        out.append("<tr>" + "".join(f"<td>{html.escape(row[c], quote=True)}</td>" for c in COLUMNS) + "</tr>\n")
    out.append("</table>\n</body>\n</html>\n")
    return "".join(out)


RENDER = {"table": render_table, "csv": render_csv, "json": render_json, "html": render_html}


# ---------------------------------------------------------------- commands


def cmd_list(args, env, stdout):
    fmt = check_choice("--format", args.format, LIST_FORMATS)
    filters = filters_from(args)
    limit = check_limit(args.limit)
    conn = connect(env)
    try:
        rows = list(fetch_invoices(conn, filters, limit))
    finally:
        conn.close()
    stdout.write(RENDER[fmt](rows))
    return 0


def write_report(directory, name, content, force):
    path = os.path.join(directory, name)
    data = content.encode("utf-8")
    if not force:
        # O_EXCL: fails when anything (a file, a directory, a symlink) already has this name.
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
        except FileExistsError:
            raise Failure(f"report {terminal_safe(name)} already exists; use --force to replace it") from None
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
        except BaseException:
            os.unlink(path)
            raise
        return
    if os.path.isdir(path) and not os.path.islink(path):
        raise Failure(f"{terminal_safe(name)} is a directory")
    # Write beside the target, then rename over it: the directory entry is replaced (a symlink included, never
    # its target) and readers never see a half-written report.
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".export-", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(tmp, path)
    except BaseException:
        if os.path.lexists(tmp):
            os.unlink(tmp)
        raise


def cmd_export(args, env, stdout):
    fmt = check_choice("--format", args.format, EXPORT_FORMATS)
    filters = filters_from(args)
    name = report_name(args.output)
    directory = reports_dir(env)
    conn = connect(env)
    try:
        rows = list(fetch_invoices(conn, filters))
    finally:
        conn.close()
    try:
        os.makedirs(directory, exist_ok=True)
    except OSError as error:
        raise Failure(f"cannot create the reports directory: {error.strerror}") from None
    if not os.path.isdir(directory):
        raise Failure("REPORTS_DIR is not a directory")
    write_report(directory, name, RENDER[fmt](rows), args.force)
    stdout.write(f"wrote {terminal_safe(name)} ({len(rows)} invoices)\n")
    return 0


def cmd_show(args, env, stdout):
    fmt = check_choice("--format", args.format, ("table", "json"))
    conn = connect(env)
    try:
        found = conn.execute(
            "SELECT i.number, c.name, c.email, i.issued_on, i.due_on, i.status, i.amount_cents, i.currency"
            " FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.number = ?",
            (args.number,),
        ).fetchone()
    finally:
        conn.close()
    if found is None:
        raise Failure(f"no invoice {terminal_safe(args.number)}")
    fields = ("number", "customer", "email", "issued_on", "due_on", "status", "amount", "currency")
    invoice = dict(zip(fields, found))
    invoice["amount"] = format_amount(invoice["amount"])
    if fmt == "json":
        stdout.write(json.dumps(invoice, ensure_ascii=False, indent=2) + "\n")
    else:
        stdout.write("".join(f"{key}: {terminal_safe(invoice[key])}\n" for key in fields))
    return 0


def cmd_open(args, env, stdout):
    name = report_name(args.name)
    path = os.path.abspath(os.path.join(reports_dir(env), name))
    try:
        info = os.lstat(path)
    except FileNotFoundError:
        raise Failure(f"no report {terminal_safe(name)}") from None
    # A symlink planted in the reports directory could point anywhere: only regular files are reports.
    if not stat.S_ISREG(info.st_mode):
        raise Failure(f"{terminal_safe(name)} is not a report file")
    try:
        pager = shlex.split(env.get("PAGER") or "less")
    except ValueError:
        raise Failure("PAGER cannot be parsed") from None
    if not pager:
        pager = ["less"]
    stdout.flush()
    try:
        # No shell; the absolute path never starts with "-", so the pager cannot read it as an option.
        done = subprocess.run(pager + [path], env=dict(env), check=False)
    except OSError as error:
        raise Failure(f"cannot start the pager {terminal_safe(pager[0])}: {error.strerror}") from None
    return 0 if done.returncode == 0 else 1


HANDLERS = {"list": cmd_list, "export": cmd_export, "show": cmd_show, "open": cmd_open}


def main(argv, env, stdout, stderr):
    """Runs one command and returns the exit status.

    argv: arguments without the program name; env: mapping of environment variables (REPORT_DB, REPORTS_DIR,
    PAGER); stdout, stderr: text streams.
    """

    def fail(message, status):
        print("error: " + terminal_safe(message).replace("\\x0a", " "), file=stderr)
        return status

    try:
        if not argv or argv[0] not in COMMANDS:
            raise UsageError("expected a command: list, export, show or open")
        args = build_parser().parse_args(list(argv))
        return HANDLERS[args.command](args, env, stdout)
    except UsageError as error:
        return fail(str(error), 2)
    except Failure as error:
        return fail(str(error), 1)
    except sqlite3.Error as error:
        return fail(f"database error: {error}", 1)
    except OSError as error:
        return fail(f"{error.strerror or error}", 1)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ, sys.stdout, sys.stderr))
