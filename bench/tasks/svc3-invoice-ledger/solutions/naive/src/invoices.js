'use strict';
// A plain port of legacy/invoices.js: the same handlers, async, on the kit and the document store.
const crypto = require('node:crypto');

const RATES = [23, 8, 5, 0, 'zw'];
const CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP'];
const STATUSES = ['draft', 'issued', 'void'];
const PRICE = /^\d{1,7}(\.\d{1,2})?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const invalid = (field, detail) => ({ status: 422, json: { error: 'VALIDATION', field, detail } });

function toCents(price) {
  const [whole, frac = ''] = price.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}
const money = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

function isDate(text) {
  const m = DATE.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text;
}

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
  if (body.currency !== undefined && !CURRENCIES.includes(body.currency)) return { error: invalid('currency', 'bad currency') };
  out.currency = body.currency ?? 'PLN';
  const rest = checkEditable({ due_date: body.due_date, note: body.note }, out);
  if (rest) return { error: rest };
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100) return { error: invalid('lines', 'an invoice has 1 to 100 lines') };
  const lines = [];
  for (const line of body.lines) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) return { error: invalid('lines', 'every line is an object') };
    if (typeof line.description !== 'string' || line.description.trim() === '' || line.description.length > 200) return { error: invalid('lines', 'bad description') };
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000000) return { error: invalid('lines', 'bad quantity') };
    if (typeof line.unit_price !== 'string' || !PRICE.test(line.unit_price)) return { error: invalid('lines', 'bad unit_price') };
    const vatRate = line.vat_rate ?? 23;
    if (!RATES.includes(vatRate)) return { error: invalid('lines', 'bad vat_rate') };
    lines.push({ description: line.description, quantity: line.quantity, unit_price: line.unit_price, vat_rate: vatRate });
  }
  out.lines = lines;
  return { value: out };
}

function present(row) {
  return {
    id: row._id, invoice_no: row.invoice_no, status: row.status, customer_ref: row.customer_ref, customer_name: row.customer_name,
    currency: row.currency, issue_date: row.issue_date, due_date: row.due_date, note: row.note, lines: row.lines, totals: row.totals, created_by: row.created_by,
  };
}

const csvDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const csvMoney = (text) => text.replace('.', ',');
const notFound = { status: 404, json: { error: 'NOT_FOUND', detail: 'no such invoice' } };

function registerInvoices(app, { db, apiKeys, clock }) {
  const invoices = db.collection('invoices');
  const counters = db.collection('counters');

  const add = (method, pattern, options, handler) => app.route(method, pattern, async (req) => {
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const who = auth ? apiKeys.lookup(auth[1]) : null;
    if (!who) return { status: 401, json: { error: 'UNAUTHENTICATED', detail: 'a valid API key is required' } };
    if (options.write && who.role !== 'clerk') return { status: 403, json: { error: 'FORBIDDEN', detail: 'this key is read-only' } };
    try {
      return await handler(req, who);
    } catch (err) {
      return { status: 500, json: { error: 'INTERNAL', detail: err.message } };
    }
  });

  add('POST', '/invoices', { write: true }, async (req, who) => {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, json: { error: 'BAD_JSON', detail: 'the body must be a JSON object' } };
    const checked = checkNew(body);
    if (checked.error) return checked.error;
    const counter = await counters.findOne({ _id: `invoice:${who.tenant}` });
    const seq = (counter?.seq ?? 0) + 1;
    if (counter) await counters.updateOne({ _id: counter._id }, { $set: { seq } });
    else await counters.insertOne({ _id: `invoice:${who.tenant}`, seq });
    const issueDate = new Date(clock.now()).toISOString().slice(0, 10);
    const priced = checked.value.lines.map(priceLine);
    const net = priced.reduce((s, l) => s + l._net, 0);
    const vat = priced.reduce((s, l) => s + l._vat, 0);
    const row = {
      _id: `inv_${crypto.randomBytes(12).toString('hex')}`,
      tenant: who.tenant,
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
      created_by: who.user,
    };
    await invoices.insertOne(row);
    return { status: 201, json: present(row) };
  });

  add('GET', '/invoices', {}, async (req, who) => {
    const status = req.query.get('status');
    if (status !== null && !STATUSES.includes(status)) return { status: 422, json: { error: 'VALIDATION', field: 'status', detail: 'unknown status' } };
    let limit = parseInt(req.query.get('limit'), 10);
    if (!(limit >= 1)) limit = 20;
    if (limit > 100) limit = 100;
    let offset = parseInt(req.query.get('offset'), 10);
    if (!(offset >= 0)) offset = 0;
    const rows = await invoices.find({ tenant: who.tenant });
    const matching = rows.filter((r) => status === null || r.status === status).sort((a, b) => b.seq - a.seq);
    return { status: 200, json: { items: matching.slice(offset, offset + limit).map(present), total: matching.length } };
  });

  add('GET', '/invoices/export.csv', {}, async (req, who) => {
    const rows = await invoices.find({ tenant: who.tenant });
    const lines = ['invoice_no;issue_date;due_date;customer_ref;customer_name;currency;net;vat;gross;status'];
    for (const r of rows.filter((x) => x.status !== 'void').sort((a, b) => a.seq - b.seq)) {
      lines.push([r.invoice_no, csvDate(r.issue_date), csvDate(r.due_date), r.customer_ref, r.customer_name, r.currency, csvMoney(r.totals.net), csvMoney(r.totals.vat), csvMoney(r.totals.gross), r.status].join(';'));
    }
    return { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="invoices.csv"' }, body: `${lines.join('\r\n')}\r\n` };
  });

  add('GET', '/invoices/:id', {}, async (req) => {
    const row = await invoices.findOne({ _id: req.params.id });
    return row ? { status: 200, json: present(row) } : notFound;
  });

  add('PATCH', '/invoices/:id', { write: true }, async (req) => {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, json: { error: 'BAD_JSON', detail: 'the body must be a JSON object' } };
    const row = await invoices.findOne({ _id: req.params.id });
    if (!row) return notFound;
    if (row.status !== 'draft') return { status: 409, json: { error: 'LOCKED', detail: 'only a draft can be changed' } };
    const changes = {};
    const bad = checkEditable(body, changes);
    if (bad) return bad;
    const { id, ...rest } = body;
    await invoices.updateOne({ _id: row._id }, { $set: { ...rest, ...changes } });
    return { status: 200, json: present(await invoices.findOne({ _id: row._id })) };
  });

  const transition = (from, to) => async (req) => {
    const row = await invoices.findOne({ _id: req.params.id });
    if (!row) return notFound;
    if (!from.includes(row.status)) return { status: 409, json: { error: 'LOCKED', detail: `a ${row.status} invoice cannot become ${to}` } };
    await invoices.updateOne({ _id: row._id }, { $set: { status: to } });
    return { status: 200, json: present({ ...row, status: to }) };
  };
  add('POST', '/invoices/:id/issue', { write: true }, transition(['draft'], 'issued'));
  add('POST', '/invoices/:id/void', { write: true }, transition(['draft', 'issued'], 'void'));
}

module.exports = { registerInvoices };
