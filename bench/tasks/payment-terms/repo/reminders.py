"""Payment reminders: which open invoices are overdue on a given day."""
import terms


def overdue_invoices(invoices, today, holidays=frozenset(), due_date=None):
    """Split the open invoices into (overdue numbers, numbers that need manual review).

    invoices: dicts with "number", "issue_date" (datetime.date), "terms" (str or None) and "paid" (bool).
    An invoice is overdue when today is after its due date. When its terms cannot be read (due_date raises
    ValueError) it goes to manual review instead. due_date defaults to terms.due_date; tests pass their own.
    """
    due_date = due_date or terms.due_date
    overdue, review = [], []
    for invoice in invoices:
        if invoice["paid"]:
            continue
        try:
            due = due_date(invoice["issue_date"], invoice["terms"], holidays)
        except ValueError:
            review.append(invoice["number"])
            continue
        if today > due:
            overdue.append(invoice["number"])
    return overdue, review
