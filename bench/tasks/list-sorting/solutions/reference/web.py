"""Glue between the web framework and invoices.py.

The framework parses the query string into a dict of strings and sends back
whatever (status, body) pair these handlers return as JSON.
"""
import invoices


def list_invoices_response(conn, tenant_id, query):
    """GET /invoices?sort=&order=&limit=&offset= for the signed-in tenant."""
    try:
        rows = invoices.list_invoices(
            conn,
            tenant_id,
            sort=query.get("sort", "issue_date"),
            order=query.get("order", "asc"),
            limit=query.get("limit", 50),
            offset=query.get("offset", 0),
        )
    except ValueError as error:
        return 400, {"error": str(error)}
    return 200, {"invoices": rows}


def get_invoice_response(conn, tenant_id, number):
    """GET /invoices/<number> for the signed-in tenant."""
    invoice = invoices.get_invoice(conn, tenant_id, number)
    if invoice is None:
        return 404, {"error": "not found"}
    return 200, invoice
