# customer-import

Brings customer lists exported from other systems (the old CRM, the e-shop, partners' spreadsheets) into our CRM.
Python 3.10+ standard library only.

- `export.py` - `read_rows(stream)` reads an export (CSV with a header row; the columns we use are `name` and `nip`)
  and returns its rows in file order as dicts `{"name": ..., "nip": ...}`, with whitespace around values removed.
- `importer.py` - `import_customers(existing, rows)` decides which rows become new customers.

Run the tests with `python3 -m unittest`.

## Customers

`existing` is the list of every customer in the CRM (currently about 200 000), each a dict
`{"id": int, "name": str, "nip": str}`. The CRM stores NIPs in normalised form (ten digits).

## NIP

The NIP is the Polish tax identification number. Exports write it in many ways: `5250001233`, `525-000-12-33`,
`525 000 12 33`, `PL5250001233`, `PL 525-000-12-33`.

- Normalisation: spaces and hyphens are ignored, and so is a `PL` prefix. The normalised form is the ten digits.
- After normalisation a NIP is exactly ten digits `0`-`9`; any other character or length makes it invalid.
- Checksum: multiply the first nine digits by the weights 6, 5, 7, 2, 3, 4, 5, 6, 7 and add the products up. The sum
  modulo 11 must equal the tenth digit. A remainder of 10 means the number is invalid (no NIP is ever issued with it).

Two NIPs are the same NIP when their normalised forms are equal.

## Import result

`import_customers(existing, rows)` returns a tuple `(added, skipped, rejected)` of three lists:

- `added` - the new customers to create, as dicts `{"name": <name from the row>, "nip": <normalised NIP>}`.
- `skipped` - rows whose NIP already belongs to an existing customer or to an earlier row of the same file.
- `rejected` - `(row, reason)` pairs for rows whose NIP is invalid; `reason` is a short message for the person
  running the import.

All three lists keep the order of the file, and `skipped` and `rejected` hold the rows as they were passed in.
`import_customers` only decides: the caller creates the added customers afterwards.
