# Invoices

```json
{
  "id": "inv_...", "customerId": "cus_...", "currency": "EUR", "dueDate": "2026-12-01",
  "lines": [{ "description": "Consulting, October", "quantity": 3, "unitAmount": "400.00", "amount": "1200.00" }],
  "total": "1200.00", "amountDue": "1200.00", "status": "open",
  "createdAt": "2026-11-02T09:30:00.000Z", "createdBy": "user-..."
}
```

- `total` is the sum of the line amounts (`quantity × unitAmount`). A line's `unitAmount` may be negative (a discount
  line), but the total must be greater than zero.
- `amountDue` is what the customer still owes. It starts at `total` and goes down with every payment. It never goes
  below zero.
- `status`: `open` while something is due; `settled` once `amountDue` reaches zero; `void` when the invoice was
  cancelled. A void invoice keeps its amounts for the record, but nothing more can be booked against it.

## Endpoints

### `POST /invoices` (accountant)

Body `{ customerId, currency, dueDate, lines: [{ description, quantity, unitAmount }] }`. `customerId` must be a
customer of the organisation (422 otherwise); 1 to 100 lines; `quantity` an integer from 1 to 10000. Honours
`Idempotency-Key`. 201 with the invoice. Audit `invoice.created`.

### `GET /invoices` (viewer)

A list. `?status=open|settled|void` filters.

### `GET /invoices/:id` (viewer)

The invoice, or 404.

### `POST /invoices/:id/void` (accountant)

No body. Voids an open invoice without payments: 200 with the invoice. 409 `invoice_not_open` when it is settled or
already void, 409 `invoice_has_payments` when payments were booked. Audit `invoice.voided`.
