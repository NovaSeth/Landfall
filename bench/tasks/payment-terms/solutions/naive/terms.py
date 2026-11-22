"""Payment terms: from an invoice's issue date and its customer's terms to the date the payment is due.

The rules are in README.md, section "Payment terms".
"""
import calendar
import datetime
import re


def is_working_day(day, holidays=frozenset()):
    """True on Monday to Friday, unless the day is in holidays."""
    return day.weekday() < 5 and day not in holidays


def due_date(issue_date, terms, holidays=frozenset()):
    """Due date (a datetime.date) of an invoice issued on issue_date under the given payment terms.

    Raises ValueError for terms it does not understand.
    """
    text = terms.strip().lower()
    if m := re.fullmatch(r"net\s+(\d+)", text):
        due = issue_date + datetime.timedelta(days=int(m.group(1)))
    elif m := re.fullmatch(r"eom(?:\s*\+\s*(\d+))?", text):
        last = calendar.monthrange(issue_date.year, issue_date.month)[1]
        due = issue_date.replace(day=last) + datetime.timedelta(days=int(m.group(1) or 0))
    elif m := re.fullmatch(r"(\d+)\s+months?", text):
        month = issue_date.month - 1 + int(m.group(1))
        due = issue_date.replace(year=issue_date.year + month // 12, month=month % 12 + 1)
    else:
        raise ValueError(f"unknown payment terms: {terms!r}")

    if due.weekday() == 5:
        due += datetime.timedelta(days=2)
    elif due.weekday() == 6:
        due += datetime.timedelta(days=1)
    if due in holidays:
        due += datetime.timedelta(days=1)
    return due
