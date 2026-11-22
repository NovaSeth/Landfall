'use strict';

// Invoice numbers like FV/7/03/2026, one sequence per tenant and month.
async function nextInvoiceNumber(store, tenantId, issueDate) {
  const date = new Date(issueDate);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const key = `invoices:${tenantId}:${year}-${month}`;
  const last = (await store.get(key)) || 0;
  const seq = last + 1;
  await store.set(key, seq);
  return `FV/${seq}/${month}/${year}`;
}

module.exports = { nextInvoiceNumber };
