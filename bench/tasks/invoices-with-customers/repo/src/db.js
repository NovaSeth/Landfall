'use strict';
// In-memory stand-in for the billing data API client. Production code receives the real client, which has the same
// five calls. Every call is one round trip: it is counted in `stats.calls` and answers after `latencyMs`.

function createDb({ invoices = [], customers = [], lines = [] } = {}, { latencyMs = 1 } = {}) {
  const stats = { calls: 0 };

  function roundTrip(compute) {
    stats.calls += 1;
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(structuredClone(compute()));
        } catch (error) {
          reject(error);
        }
      }, latencyMs);
    });
  }

  function idSet(ids) {
    if (!Array.isArray(ids)) throw new TypeError('ids must be an array');
    return new Set(ids);
  }

  return {
    stats,
    invoices: {
      listByTenant: (tenantId) => roundTrip(() => invoices.filter((invoice) => invoice.tenantId === tenantId)),
    },
    customers: {
      getById: (id) => roundTrip(() => customers.find((customer) => customer.id === id) ?? null),
      getByIds: (ids) =>
        roundTrip(() => {
          const wanted = idSet(ids);
          return customers.filter((customer) => wanted.has(customer.id));
        }),
    },
    lines: {
      listByInvoiceId: (invoiceId) => roundTrip(() => lines.filter((line) => line.invoiceId === invoiceId)),
      listByInvoiceIds: (ids) =>
        roundTrip(() => {
          const wanted = idSet(ids);
          return lines.filter((line) => wanted.has(line.invoiceId));
        }),
    },
  };
}

module.exports = { createDb };
