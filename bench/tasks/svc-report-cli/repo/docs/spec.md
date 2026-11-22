# invoice-report: specification

`invoice-report` is the command-line tool the finance team uses to look at invoices in the billing database,
to export reports for the monthly close and to page through reports exported earlier.

## Running

```
python3 report.py <command> [options] [arguments]
```

`report.py` exposes `main(argv, env, stdout, stderr) -> int`:

- `argv` is the list of arguments without the program name (`sys.argv[1:]`);
- `env` is a mapping of environment variables (`os.environ` when run from the shell);
- `stdout` and `stderr` are text streams;
- the return value is the process exit status.

The tool reads its configuration only from `env`:

| Variable      | Meaning                                                                                              |
|---------------|------------------------------------------------------------------------------------------------------|
| `REPORT_DB`   | Path of the SQLite database file. Required by every command. The tool only reads the database.       |
| `REPORTS_DIR` | Directory that holds exported reports. Required by `export` and `open`. `export` creates it if missing. |
| `PAGER`       | Command used by `open`, optionally followed by arguments separated by spaces (for example `less -R`). Defaults to `less`. |

Options follow the usual conventions: `--name value` and `--name=value` are equivalent, and `--` ends the
options, so `report.py open -- -draft.csv` opens a report whose name begins with a dash.

## Database

The billing system owns the database; this tool never changes it. Schema (also in `db.py`):

```sql
CREATE TABLE customers (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT NOT NULL
);
CREATE TABLE invoices (
  id           INTEGER PRIMARY KEY,
  number       TEXT NOT NULL UNIQUE,      -- e.g. FV/2026/0042
  customer_id  INTEGER NOT NULL REFERENCES customers(id),
  issued_on    TEXT NOT NULL,             -- YYYY-MM-DD
  due_on       TEXT NOT NULL,             -- YYYY-MM-DD
  status       TEXT NOT NULL,             -- draft | sent | paid | overdue | void
  amount_cents INTEGER NOT NULL,          -- gross amount in minor units (grosze, cents)
  currency     TEXT NOT NULL              -- ISO 4217 code, e.g. PLN
);
CREATE INDEX invoices_issued_on ON invoices(issued_on);
CREATE INDEX invoices_customer  ON invoices(customer_id);
CREATE INDEX invoices_status    ON invoices(status, issued_on);
CREATE INDEX invoices_amount    ON invoices(amount_cents);
```

Production holds a few thousand customers and a few hundred thousand invoices. Customer names come from the
customers themselves (self-service sign-up) and can contain any characters.

## Report columns

Every report row is one invoice with these columns, in this order:

| Column      | Value                                                                                   | Sortable |
|-------------|-----------------------------------------------------------------------------------------|----------|
| `number`    | `invoices.number`                                                                       | yes      |
| `customer`  | `customers.name` of the invoice's customer                                              | yes      |
| `issued_on` | `invoices.issued_on`                                                                    | yes      |
| `due_on`    | `invoices.due_on`                                                                       | yes      |
| `status`    | `invoices.status`                                                                       | yes      |
| `amount`    | `amount_cents` in major units with exactly two decimals and a dot, no grouping: `123456` -> `1234.56` | yes (numerically) |
| `currency`  | `invoices.currency`                                                                     | no       |

## Commands

### `list`

Prints the invoices that match the filters to stdout.

| Option               | Meaning                                                                                       |
|----------------------|-----------------------------------------------------------------------------------------------|
| `--status S`         | Only invoices with status `S` (one of `draft`, `sent`, `paid`, `overdue`, `void`).            |
| `--customer TEXT`    | Only invoices of customers whose name contains `TEXT`, ignoring letter case. `TEXT` is matched as written: `--customer "100%"` finds "Acme 100% Organic". |
| `--since DATE`       | Only invoices issued on or after `DATE` (`YYYY-MM-DD`, a real calendar date).                 |
| `--until DATE`       | Only invoices issued on or before `DATE`.                                                     |
| `--sort COLUMN`      | Sort by one of the sortable columns above.                                                    |
| `--order asc\|desc`  | Sort direction, default `asc`.                                                                |
| `--limit N`          | Show at most `N` invoices: `1` to `1000`, default `50`.                                       |
| `--format F`         | `table` (default), `csv`, `json` or `html`.                                                   |

Filters combine with AND. Without `--sort` the newest invoices come first (`issued_on` descending). Ties are
always broken by `number` ascending. Text columns compare by Unicode code point.

Formats:

- `table`: a header line with the column names, then one line per invoice; columns are separated by at least two
  spaces. Meant for a terminal.
- `csv`: RFC 4180, a header row with the column names, then one row per invoice. Finance opens these in
  spreadsheet programs.
- `json`: a JSON array with one object per invoice; the keys are the column names, every value is a string.
- `html`: a complete HTML document holding one `<table>` whose first row has a `<th>` per column name, followed by
  one `<tr>` per invoice with a `<td>` per column. Finance attaches these to e-mails.

### `export`

Writes a report file into the reports directory.

```
report.py export --output NAME [--format csv|json|html] [--force] [list filters and --sort/--order]
```

- Takes the same filters and `--sort`/`--order` as `list`; `--format` defaults to `csv` (`table` is not offered).
- Writes every matching invoice (no limit) in the chosen format, exactly as `list` would print it.
- `NAME` is the file name of the report inside `REPORTS_DIR`, for example `2026-10 paid.csv`. Reports are kept
  directly in that directory. Names may contain spaces and non-ASCII letters.
- An existing report is never replaced unless `--force` is given; without it the export fails and the existing
  file stays as it was. With `--force` the new report replaces it.
- On success prints one line naming the written report.

### `show NUMBER`

Prints one invoice. `--format table` (default) prints one `field: value` line per field, in this order:
`number`, `customer`, `email`, `issued_on`, `due_on`, `status`, `amount`, `currency`. `--format json` prints
one JSON object with the same keys (string values). An unknown number is an error.

### `open NAME`

Shows the exported report `NAME` from `REPORTS_DIR` in the pager: runs the `PAGER` command (with its own
arguments, if any) followed by the report file's path, waits for it to finish and exits with status 0 when the
pager succeeded. The pager is used even when stdout is not a terminal. A report that does not exist is an
error.

## Errors and exit status

- `0`: success.
- `1`: the request was valid but could not be carried out (unknown invoice, missing report, existing report
  without `--force`, unreadable database, a pager that cannot be started, ...).
- `2`: invalid usage (unknown command or option, bad option value).

An error prints a single line to stderr that says what went wrong, for example
`error: --since must be a date in the form YYYY-MM-DD`, and nothing to stdout.
