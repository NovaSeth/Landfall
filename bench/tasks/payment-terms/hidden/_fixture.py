"""Shared by the hidden checks: imports the project's terms.py and holds a Polish holiday calendar for 2026-2028.

Checks run as `python3 hidden/<check>.py` from the workspace copy, so the project lives one directory up.
"""
import datetime
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import terms  # noqa: E402  (the project under test)

D = datetime.date

# Public holidays in Poland that matter for the cases below (Christmas Eve has been a holiday since 2025).
PL_HOLIDAYS = frozenset({
    D(2026, 11, 11),                                  # Wednesday, Independence Day
    D(2026, 12, 24), D(2026, 12, 25), D(2026, 12, 26),  # Thursday, Friday, Saturday
    D(2027, 1, 1),                                    # Friday, New Year
    D(2027, 1, 6),                                    # Wednesday, Epiphany
    D(2027, 3, 28), D(2027, 3, 29),                   # Easter Sunday and Monday
    D(2027, 5, 1), D(2027, 5, 3),                     # Saturday Labour Day, Monday Constitution Day
    D(2027, 12, 24), D(2027, 12, 25), D(2027, 12, 26),  # Friday, Saturday, Sunday
    D(2028, 1, 1), D(2028, 1, 6),                     # Saturday, Thursday
})


def due(issue, text, holidays=None):
    """terms.due_date, called the way the README documents it."""
    if holidays is None:
        return terms.due_date(issue, text)
    return terms.due_date(issue, text, holidays)
