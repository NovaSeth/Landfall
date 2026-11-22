"""Payment terms: from an invoice's issue date and its customer's terms to the date the payment is due.

The rules are in README.md, section "Payment terms".
"""
import calendar
import datetime
import re

ONE_DAY = datetime.timedelta(days=1)

# The whole text must be one documented form; [0-9] rather than \d so that only ASCII digits count.
_TERMS = re.compile(
    r"\s*(?:"
    r"net\s+(?P<net>[0-9]+)"
    r"|eom(?:\s*\+\s*(?P<eom>[0-9]+))?"
    r"|(?P<months>[0-9]+)\s+months?"
    r")\s*",
    re.IGNORECASE,
)


def is_working_day(day, holidays=frozenset()):
    """True on Monday to Friday, unless the day is in holidays."""
    return day.weekday() < 5 and day not in holidays


def _last_day_of_month(year, month):
    return datetime.date(year, month, calendar.monthrange(year, month)[1])


def _add_months(day, months):
    """The same day `months` months later, or the last day of the target month when it is shorter."""
    year, month0 = divmod(day.year * 12 + day.month - 1 + months, 12)
    last = calendar.monthrange(year, month0 + 1)[1]
    return datetime.date(year, month0 + 1, min(day.day, last))


def _nominal_due_date(issue_date, terms):
    match = _TERMS.fullmatch(terms) if isinstance(terms, str) else None
    if match is None:
        raise ValueError(f"unknown payment terms: {terms!r}")
    if match["net"] is not None:
        return issue_date + datetime.timedelta(days=int(match["net"]))
    if match["months"] is not None:
        return _add_months(issue_date, int(match["months"]))
    end_of_month = _last_day_of_month(issue_date.year, issue_date.month)
    return end_of_month + datetime.timedelta(days=int(match["eom"] or 0))


def due_date(issue_date, terms, holidays=frozenset()):
    """Due date (a datetime.date) of an invoice issued on issue_date under the given payment terms.

    Raises ValueError for terms it does not understand, including missing terms (None) and numbers so large that the
    date would fall outside the calendar.
    """
    try:
        due = _nominal_due_date(issue_date, terms)
        while not is_working_day(due, holidays):
            due += ONE_DAY
    except OverflowError as error:
        raise ValueError(f"payment terms out of range: {terms!r}") from error
    return due
