# receivables

Due dates and payment reminders for the invoicing back office (Python 3 standard library only).

- `terms.py` - `due_date(issue_date, terms, holidays=frozenset())` turns an invoice's issue date and its customer's
  payment terms into the due date; `is_working_day(day, holidays)` says whether payments are booked on a day.
- `reminders.py` - `overdue_invoices(invoices, today, holidays)` picks the open invoices that are past due and the
  ones whose terms need a human to look at them.

Dates are `datetime.date` values. The holiday calendar is passed in by the caller (it differs per country and the
finance team adds company closing days), as a set of `datetime.date`.

## Payment terms

Customers' payment terms come from the CRM export as free text. These forms are understood, where N is a number of
days or months written in digits:

- `net N` - N days after the issue date (`net 0` is due on the issue date).
- `eom` - the last day of the issue month.
- `eom+N` - N days after the end of the issue month.
- `N months` (`1 month`) - the same day N months later; when that month is shorter, the last day of that month.

Terms are case-insensitive and may contain extra spaces anywhere between their parts (`  Net  30 `, `EOM + 10`).
When the due date falls on a Saturday, a Sunday or a date in the supplied holiday set, it moves to the next
working day.

Missing terms (`None`) and anything that is not one of these forms raise `ValueError`; `reminders.py` relies on that
to send such invoices to manual review instead of guessing a date.

Run the tests with `python3 -m unittest`.
