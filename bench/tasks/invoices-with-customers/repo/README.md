# billing-dashboard

Read side of the billing dashboard: functions that turn data from the billing data API into what the pages show.

- `src/db.js` - `createDb({ invoices, customers, lines }, { latencyMs })` builds an in-memory stand-in for the billing
  data API client. Production passes the real client, which has the same five calls; every call is one network round
  trip to the API. The stand-in counts calls in `db.stats.calls` and answers each one after `latencyMs` (default 1 ms).
- `src/totals.js` - `netCents(lines)`: the net total of invoice lines, in grosze.
- `src/invoice-card.js` - `describeInvoice(db, invoice)`: the summary card on an invoice's own page.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Data access

All calls return promises of plain objects (copies; changing them changes nothing stored).

| Call | Resolves to |
| --- | --- |
| `db.invoices.listByTenant(tenantId)` | the tenant's invoices `{ id, tenantId, number, customerId, issueDate }`, `issueDate` as `YYYY-MM-DD` |
| `db.customers.getById(id)` | the customer `{ id, tenantId, name }`, or `null` when there is none |
| `db.customers.getByIds(ids)` | the customers with any of those ids, in no particular order; unknown ids are skipped |
| `db.lines.listByInvoiceId(invoiceId)` | the invoice's lines `{ id, invoiceId, description, quantity, unitPriceCents }` |
| `db.lines.listByInvoiceIds(ids)` | the lines of all those invoices, in no particular order |

`getByIds` and `listByInvoiceIds` accept any number of ids.
