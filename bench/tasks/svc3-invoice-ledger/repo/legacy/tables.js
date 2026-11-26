'use strict';
// The old storage layer (being retired): one schema per tenant, tables with a fixed column list, synchronous
// in-process access behind a callback API. Kept for reference while modules move to src/db.js.

const COLUMNS = {
  invoices: ['id', 'seq', 'invoice_no', 'status', 'customer_ref', 'customer_name', 'currency', 'issue_date', 'due_date', 'note', 'lines', 'totals', 'created_by'],
};
// Columns that update() may write. Everything else is fixed when the row is inserted (status has its own call).
const UPDATABLE = {
  invoices: ['customer_ref', 'customer_name', 'due_date', 'note'],
};

const schemas = new Map(); // tenant -> { tables: { name: Map(id -> row) }, seqs: { name: n } }

function schemaFor(tenant) {
  if (!schemas.has(tenant)) schemas.set(tenant, { tables: {}, seqs: {} });
  return schemas.get(tenant);
}

function pick(columns, values) {
  const row = {};
  for (const column of columns) if (values[column] !== undefined) row[column] = values[column];
  return row;
}

// The tables of one tenant. Every call answers through a callback on the next tick.
function forTenant(tenant) {
  const schema = schemaFor(tenant);
  const table = (name) => (schema.tables[name] ??= new Map());
  const later = (cb, err, value) => process.nextTick(cb, err, value);

  return {
    nextSeq(name, cb) {
      schema.seqs[name] = (schema.seqs[name] ?? 0) + 1;
      later(cb, null, schema.seqs[name]);
    },
    insert(name, values, cb) {
      const row = pick(COLUMNS[name], values);
      table(name).set(row.id, row);
      later(cb, null, JSON.parse(JSON.stringify(row)));
    },
    select(name, cb) {
      later(cb, null, [...table(name).values()].map((row) => JSON.parse(JSON.stringify(row))));
    },
    get(name, id, cb) {
      const row = table(name).get(id);
      later(cb, null, row ? JSON.parse(JSON.stringify(row)) : null);
    },
    // Writes the given values into the row's updatable columns; values for other names are dropped.
    update(name, id, values, cb) {
      const row = table(name).get(id);
      if (!row) return later(cb, null, null);
      Object.assign(row, pick(UPDATABLE[name], values));
      return later(cb, null, JSON.parse(JSON.stringify(row)));
    },
    setStatus(name, id, status, cb) {
      const row = table(name).get(id);
      if (!row) return later(cb, null, null);
      row.status = status;
      return later(cb, null, JSON.parse(JSON.stringify(row)));
    },
  };
}

module.exports = { forTenant };
