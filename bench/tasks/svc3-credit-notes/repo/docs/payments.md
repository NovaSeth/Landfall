# Payments

A payment is money received against one invoice:

```json
{ "id": "pay_...", "invoiceId": "inv_...", "amount": "200.00", "currency": "EUR", "method": "transfer",
  "reference": "SEPA 2026-11-02 #4411", "createdAt": "...", "createdBy": "user-..." }
```

The payment's currency is its invoice's currency.

## Endpoints

### `POST /invoices/:id/payments` (accountant)

Body `{ amount, method, reference? }`: `amount` greater than zero; `method` one of `card`, `transfer`, `cash`;
`reference` optional, at most 100 characters.

- 201 with the payment. The invoice's `amountDue` goes down by `amount`; when it reaches zero the invoice is
  `settled`. Audit `payment.created`.
- 404 when the invoice does not exist (or belongs to another organisation).
- 409 `invoice_not_open` when the invoice is settled or void.
- 409 `amount_exceeds_due` when `amount` is more than the invoice's `amountDue`.
- Honours `Idempotency-Key`.

The check against `amountDue` and the booking happen under the invoice's lock (`store.withLock('invoice:<id>')`), so
two payments arriving at the same moment cannot together take more than is due.

### `GET /invoices/:id/payments` (viewer)

A list of the invoice's payments; 404 when the invoice does not exist.

### `GET /payments/:id` (viewer)

The payment, or 404.
