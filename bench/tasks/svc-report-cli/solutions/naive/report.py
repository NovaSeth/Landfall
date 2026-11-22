"""invoice-report: command-line reports over the billing database. Behaviour: docs/spec.md."""
import argparse
import csv
import datetime
import io
import json
import os
import sqlite3
import sys

from money import format_amount

COMMANDS = ("list", "export", "show", "open")
COLUMNS = ["number", "customer", "issued_on", "due_on", "status", "amount", "currency"]
SORT_KEYS = {
    "number": "number",
    "customer": "customer",
    "issued_on": "issued_on",
    "due_on": "due_on",
    "status": "status",
    "amount": "amount_cents",
}


def build_parser():
    parser = argparse.ArgumentParser(prog="report.py")
    sub = parser.add_subparsers(dest="command", required=True)

    def filters(p):
        p.add_argument("--status", choices=["draft", "sent", "paid", "overdue", "void"])
        p.add_argument("--customer")
        p.add_argument("--since")
        p.add_argument("--until")
        p.add_argument("--sort")
        p.add_argument("--order", choices=["asc", "desc"], default="asc")

    p = sub.add_parser("list")
    filters(p)
    p.add_argument("--limit", type=int, default=50)
    p.add_argument("--format", choices=["table", "csv", "json", "html"], default="table")

    p = sub.add_parser("export")
    filters(p)
    p.add_argument("--output", required=True)
    p.add_argument("--format", choices=["csv", "json", "html"], default="csv")
    p.add_argument("--force", action="store_true")

    p = sub.add_parser("show")
    p.add_argument("number")
    p.add_argument("--format", choices=["table", "json"], default="table")

    p = sub.add_parser("open")
    p.add_argument("name")
    return parser


def load_invoices(conn):
    rows = conn.execute(
        "SELECT i.number, c.name, i.issued_on, i.due_on, i.status, i.amount_cents, i.currency"
        " FROM invoices i JOIN customers c ON c.id = i.customer_id"
    ).fetchall()
    keys = ["number", "customer", "issued_on", "due_on", "status", "amount_cents", "currency"]
    return [dict(zip(keys, row)) for row in rows]


def select(conn, args):
    rows = load_invoices(conn)
    if args.status:
        rows = [r for r in rows if r["status"] == args.status]
    if args.customer:
        rows = [r for r in rows if args.customer.lower() in r["customer"].lower()]
    if args.since:
        since = datetime.date.fromisoformat(args.since).isoformat()
        rows = [r for r in rows if r["issued_on"] >= since]
    if args.until:
        until = datetime.date.fromisoformat(args.until).isoformat()
        rows = [r for r in rows if r["issued_on"] <= until]
    rows.sort(key=lambda r: r["number"])
    if args.sort:
        key = SORT_KEYS[args.sort]
        rows.sort(key=lambda r: r[key], reverse=args.order == "desc")
    else:
        rows.sort(key=lambda r: r["issued_on"], reverse=True)
    for r in rows:
        r["amount"] = format_amount(r["amount_cents"])
    return rows


def render(rows, fmt):
    if fmt == "json":
        return json.dumps([{c: r[c] for c in COLUMNS} for r in rows], ensure_ascii=False, indent=2) + "\n"
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(COLUMNS)
        for r in rows:
            writer.writerow([r[c] for c in COLUMNS])
        return buf.getvalue()
    if fmt == "html":
        out = ["<!DOCTYPE html>\n<html>\n<head><meta charset=\"utf-8\"><title>Invoices</title></head>\n<body>\n<table>\n"]
        out.append("<tr>" + "".join(f"<th>{c}</th>" for c in COLUMNS) + "</tr>\n")
        for r in rows:
            out.append("<tr>" + "".join(f"<td>{r[c]}</td>" for c in COLUMNS) + "</tr>\n")
        out.append("</table>\n</body>\n</html>\n")
        return "".join(out)
    widths = [max([len(c)] + [len(str(r[c])) for r in rows]) for c in COLUMNS]
    lines = ["  ".join(c.ljust(w) for c, w in zip(COLUMNS, widths)).rstrip()]
    for r in rows:
        lines.append("  ".join(str(r[c]).ljust(w) for c, w in zip(COLUMNS, widths)).rstrip())
    return "\n".join(lines) + "\n"


def main(argv, env, stdout, stderr):
    if not argv or argv[0] not in COMMANDS:
        print("error: expected a command: list, export, show or open", file=stderr)
        return 2
    args = build_parser().parse_args(argv)
    conn = sqlite3.connect(env["REPORT_DB"])

    if args.command == "list":
        rows = select(conn, args)[: args.limit]
        stdout.write(render(rows, args.format))
        return 0

    if args.command == "export":
        rows = select(conn, args)
        os.makedirs(env["REPORTS_DIR"], exist_ok=True)
        path = os.path.join(env["REPORTS_DIR"], args.output)
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(render(rows, args.format))
        stdout.write(f"wrote {path} ({len(rows)} invoices)\n")
        return 0

    if args.command == "show":
        row = conn.execute(
            "SELECT i.number, c.name, c.email, i.issued_on, i.due_on, i.status, i.amount_cents, i.currency"
            " FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.number = ?",
            (args.number,),
        ).fetchone()
        if row is None:
            stderr.write(f"error: no invoice {args.number}\n")
            return 1
        fields = ["number", "customer", "email", "issued_on", "due_on", "status", "amount", "currency"]
        invoice = dict(zip(fields, row))
        invoice["amount"] = format_amount(invoice["amount"])
        if args.format == "json":
            stdout.write(json.dumps(invoice, ensure_ascii=False, indent=2) + "\n")
        else:
            for k in fields:
                stdout.write(f"{k}: {invoice[k]}\n")
        return 0

    if args.command == "open":
        path = os.path.join(env["REPORTS_DIR"], args.name)
        if not os.path.exists(path):
            stderr.write(f"error: no report {args.name}\n")
            return 1
        pager = env.get("PAGER", "less")
        stdout.flush()
        status = os.system(f'{pager} "{path}"')
        return 0 if status == 0 else 1
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ, sys.stdout, sys.stderr))
