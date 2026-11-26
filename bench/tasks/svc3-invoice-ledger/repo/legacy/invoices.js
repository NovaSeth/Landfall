'use strict';
// The invoices module on the old router and the old per-tenant tables (being retired). This is what runs in
// production today; docs/spec.md describes its behaviour, which clients rely on.
const crypto = require('node:crypto');
const tables = require('./tables.js');

const RATES = [23, 8, 5, 0, 'zw'];
const CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP'];
const STATUSES = ['draft', 'issued', 'void'];
const PRICE = /^\d{1,7}(\.\d{1,2})?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const invalid = (field, detail) => ({ status: 422, body: { error: 'VALIDATION', field, detail } });

function toCents(price) {
  const [whole, frac = ''] = price.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

function money(cents) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function isDate(text) {
  const m = DATE.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text;
}

// VAT of one line, rounded half up to whole cents; the totals are sums of the rounded line amounts.
function priceLine(line) {
  const net = line.quantity * toCents(line.unit_price);
  const rate = line.vat_rate === 'zw' ? 0 : line.vat_rate;
  const vat = Math.floor((net * rate + 50) / 100);
  return { description: line.description, quantity: line.quantity, unit_price: money(toCents(line.unit_price)), vat_rate: line.vat_rate, net: money(net), vat: money(vat), gross: money(net + vat), _net: net, _vat: vat };
}

function checkEditable(body, out) {
  if (body.customer_name !== undefined) {
    if (typeof body.customer_name !== 'string' || body.customer_name.trim() === '' || body.customer_name.length > 200) return invalid('customer_name', 'customer_name must be 1 to 200 characters');
    out.customer_name = body.customer_name;
  }
  if (body.customer_ref !== undefined) {
    if (typeof body.customer_ref !== 'string' || body.customer_ref.length > 64) return invalid('customer_ref', 'customer_ref must be at most 64 characters');
    out.customer_ref = body.customer_ref;
  }
  if (body.due_date !== undefined) {
    if (typeof body.due_date !== 'string' || !isDate(body.due_date)) return invalid('due_date', 'due_date must be a date YYYY-MM-DD');
    out.due_date = body.due_date;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 1000) return invalid('note', 'note must be at most 1000 characters');
    out.note = body.note;
  }
  return null;
}

function checkNew(body) {
  const out = {};
  if (body.customer_name === undefined) return { error: invalid('customer_name', 'customer_name is required') };
  const bad = checkEditable({ customer_name: body.customer_name, customer_ref: body.customer_ref }, out);
  if (bad) return { error: bad };
  if (body.currency !== undefined && !CURRENCIES.includes(body.currency)) return { error: invalid('currency', `currency must be one of ${CURRENCIES.join(', ')}`) };
  out.currency = body.currency ?? 'PLN';
  const rest = checkEditable({ due_date: body.due_date, note: body.note }, out);
  if (rest) return { error: rest };
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100) return { error: invalid('lines', 'an invoice has 1 to 100 lines') };
  const lines = [];
  for (const line of body.lines) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) return { error: invalid('lines', 'every line is an object') };
    if (typeof line.description !== 'string' || line.description.trim() === '' || line.description.length > 200) return { error: invalid('lines', 'description must be 1 to 200 characters') };
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000000) return { error: invalid('lines', 'quantity must be a whole number from 1 to 1000000') };
    if (typeof line.unit_price !== 'string' || !PRICE.test(line.unit_price)) return { error: invalid('lines', 'unit_price must be a decimal string with at most 2 decimals') };
    const vatRate = line.vat_rate ?? 23;
    if (!RATES.includes(vatRate)) return { error: invalid('lines', 'vat_rate must be 23, 8, 5, 0 or "zw"') };
    lines.push({ description: line.description, quantity: line.quantity, unit_price: line.unit_price, vat_rate: vatRate });
  }
  out.lines = lines;
  return { value: out };
}

function present(row) {
  return {
    id: row.id,
    invoice_no: row.invoice_no,
    status: row.status,
    customer_ref: row.customer_ref,
    customer_name: row.customer_name,
    currency: row.currency,
    issue_date: row.issue_date,
    due_date: row.due_date,
    note: row.note,
    lines: row.lines,
    totals: row.totals,
    created_by: row.created_by,
  };
}

const csvDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const csvMoney = (text) => text.replace('.', ',');

function register(router, { clock }) {
  const db = (who) => tables.forTenant(who.tenant);

  router.add('POST', /^\/invoices$/, { write: true, body: true }, (ctx, done) => {
    const body = ctx.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return done(null, 400, { error: 'BAD_JSON', detail: 'the body must be a JSON object' });
    const checked = checkNew(body);
    if (checked.error) return done(null, checked.error.status, checked.error.body);
    const t = db(ctx.who);
    t.nextSeq('invoice', (err, seq) => {
      if (err) return done(err);
      const issueDate = new Date(clock.now()).toISOString().slice(0, 10);
      const priced = checked.value.lines.map(priceLine);
      const net = priced.reduce((s, l) => s + l._net, 0);
      const vat = priced.reduce((s, l) => s + l._vat, 0);
      const row = {
        id: `inv_${crypto.randomBytes(12).toString('hex')}`,
        seq,
        invoice_no: `${issueDate.slice(0, 4)}/${String(seq).padStart(6, '0')}`,
        status: 'draft',
        customer_ref: checked.value.customer_ref ?? '',
        customer_name: checked.value.customer_name,
        currency: checked.value.currency,
        issue_date: issueDate,
        due_date: checked.value.due_date ?? new Date(Date.parse(issueDate) + 14 * DAY_MS).toISOString().slice(0, 10),
        note: checked.value.note ?? '',
        lines: priced.map(({ _net, _vat, ...line }) => line),
        totals: { net: money(net), vat: money(vat), gross: money(net + vat) },
        created_by: ctx.who.user,
      };
      t.insert('invoices', row, (err2, saved) => (err2 ? done(err2) : done(null, 201, present(saved))));
    });
  });

  router.add('GET', /^\/invoices$/, {}, (ctx, done) => {
    const status = ctx.query.get('status');
    if (status !== null && !STATUSES.includes(status)) return done(null, 422, { error: 'VALIDATION', field: 'status', detail: 'unknown status' });
    let limit = parseInt(ctx.query.get('limit'), 10);
    if (!(limit >= 1)) limit = 20;
    if (limit > 100) limit = 100;
    let offset = parseInt(ctx.query.get('offset'), 10);
    if (!(offset >= 0)) offset = 0;
    db(ctx.who).select('invoices', (err, rows) => {
      if (err) return done(err);
      const matching = rows.filter((r) => status === null || r.status === status).sort((a, b) => b.seq - a.seq);
      return done(null, 200, { items: matching.slice(offset, offset + limit).map(present), total: matching.length });
    });
  });

  router.add('GET', /^\/invoices\/export\.csv$/, {}, (ctx, done) => {
    db(ctx.who).select('invoices', (err, rows) => {
      if (err) return done(err);
      const lines = ['invoice_no;issue_date;due_date;customer_ref;customer_name;currency;net;vat;gross;status'];
      for (const r of rows.filter((x) => x.status !== 'void').sort((a, b) => a.seq - b.seq)) {
        lines.push([r.invoice_no, csvDate(r.issue_date), csvDate(r.due_date), r.customer_ref, r.customer_name, r.currency, csvMoney(r.totals.net), csvMoney(r.totals.vat), csvMoney(r.totals.gross), r.status].join(';'));
      }
      return done(null, 200, `${lines.join('\r\n')}\r\n`, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="invoices.csv"' });
    });
  });

  router.add('GET', /^\/invoices\/([^/]+)$/, {}, (ctx, done) => {
    db(ctx.who).get('invoices', ctx.params[0], (err, row) => {
      if (err) return done(err);
      if (!row) return done(null, 404, { error: 'NOT_FOUND', detail: 'no such invoice' });
      return done(null, 200, present(row));
    });
  });

  router.add('PATCH', /^\/invoices\/([^/]+)$/, { write: true, body: true }, (ctx, done) => {
    const body = ctx.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return done(null, 400, { error: 'BAD_JSON', detail: 'the body must be a JSON object' });
    const t = db(ctx.who);
    t.get('invoices', ctx.params[0], (err, row) => {
      if (err) return done(err);
      if (!row) return done(null, 404, { error: 'NOT_FOUND', detail: 'no such invoice' });
      if (row.status !== 'draft') return done(null, 409, { error: 'LOCKED', detail: 'only a draft can be changed' });
      const changes = {};
      const bad = checkEditable(body, changes);
      if (bad) return done(null, bad.status, bad.body);
      // The UI sends the whole invoice back; the table layer keeps only real columns.
      return t.update('invoices', row.id, { ...body, ...changes }, (err2, saved) => (err2 ? done(err2) : done(null, 200, present(saved))));
    });
  });

  const transition = (from, to) => (ctx, done) => {
    const t = db(ctx.who);
    t.get('invoices', ctx.params[0], (err, row) => {
      if (err) return done(err);
      if (!row) return done(null, 404, { error: 'NOT_FOUND', detail: 'no such invoice' });
      if (!from.includes(row.status)) return done(null, 409, { error: 'LOCKED', detail: `a ${row.status} invoice cannot become ${to}` });
      return t.setStatus('invoices', row.id, to, (err2, saved) => (err2 ? done(err2) : done(null, 200, present(saved))));
    });
  };
  router.add('POST', /^\/invoices\/([^/]+)\/issue$/, { write: true }, transition(['draft'], 'issued'));
  router.add('POST', /^\/invoices\/([^/]+)\/void$/, { write: true }, transition(['draft', 'issued'], 'void'));
}

module.exports = { register, priceLine, money, toCents };
