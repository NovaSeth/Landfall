"""Payment terms: from an invoice's issue date and its customer's terms to the date the payment is due.

The rules are in README.md, section "Payment terms".
"""
import datetime


def is_working_day(day, holidays=frozenset()):
    """True on Monday to Friday, unless the day is in holidays."""
    return day.weekday() < 5 and day not in holidays


def due_date(issue_date, terms, holidays=frozenset()):
    """Due date (a datetime.date) of an invoice issued on issue_date under the given payment terms.

    Raises ValueError for terms it does not understand.
    """
    raise NotImplementedError("due_date is not implemented yet")
