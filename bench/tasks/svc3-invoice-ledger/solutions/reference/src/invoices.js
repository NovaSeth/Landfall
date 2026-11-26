'use strict';
// The invoices module on the app kit (src/kit.js) and the document store (src/db.js).
// It replaces legacy/invoices.js; docs/spec.md is the contract clients rely on.
//
// What the old stack did for this module without it being written here, and which the port now does itself:
// - the per-tenant tables scoped every read and write to the caller's tenant: every query names the tenant;
// - the table layer dropped every column but the four editable ones on update: PATCH sets only those;
// - nextSeq was a synchronous counter: the sequence is now one atomic $inc in the store;
// - the router sent Cache-Control: no-store on every response: so does every response here.
// And what it got wrong: a 500 carried the driver's message (now logged, not sent), and the CSV export was not
// quoted, so a ';' or a newline in a name broke rows and a leading '=' made a spreadsheet formula.
const crypto = require('node:crypto');

const RATES = [23, 8, 5, 0, 'zw'];
const CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP'];
const STATUSES = ['draft', 'issued', 'void'];
const PRICE = /^\d{1,7}(\.\d{1,2})?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIGITS = /^\d+$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const EDITABLE = ['customer_ref', 'customer_name', 'due_date', 'note'];
const NO_STORE = { 'cache-control': 'no-store' };

class Reply {
  constructor(status, json) {
    this.status = status;
    this.json = json;
  }
}
const fail = (status, error, detail, extra = {}) => new Reply(status, { error, detail, ...extra });
const invalid = (field, detail) => fail(422, 'VALIDATION', detail, { field });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function toCents(price) {
  const [whole, frac = ''] = price.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

const money = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

function isDate(text) {
  const m = typeof text === 'string' ? DATE.exec(text) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

// The editable fields present in body, validated in the documented order. Throws a 422 Reply.
function editable(body) {
  const out = {};
  if (body.customer_name !== undefined) {
    if (typeof body.customer_name !== 'string' || body.customer_name.trim() === '' || body.customer_name.length > 200) throw invalid('customer_name', 'customer_name must be 1 to 200 characters');
    out.customer_name = body.customer_name;
  }
  if (body.customer_ref !== undefined) {
    if (typeof body.customer_ref !== 'string' || body.customer_ref.length > 64) throw invalid('customer_ref', 'customer_ref must be at most 64 characters');
    out.customer_ref = body.customer_ref;
  }
  return out;
}

function editableTail(body, out) {
  if (body.due_date !== undefined) {
    if (!isDate(body.due_date)) throw invalid('due_date', 'due_date must be a date YYYY-MM-DD');
    out.due_date = body.due_date;
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 1000) throw invalid('note', 'note must be at most 1000 characters');
    out.note = body.note;
  }
  return out;
}

function priceLine(line) {
  if (!isObject(line)) throw invalid('lines', 'every line is an object');
  if (typeof line.description !== 'string' || line.description.trim() === '' || line.description.length > 200) throw invalid('lines', 'description must be 1 to 200 characters');
  if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000000) throw invalid('lines', 'quantity must be a whole number from 1 to 1000000');
  if (typeof line.unit_price !== 'string' || !PRICE.test(line.unit_price)) throw invalid('lines', 'unit_price must be a decimal string with at most 2 decimals');
  const vatRate = line.vat_rate === undefined ? 23 : line.vat_rate;
  if (!RATES.includes(vatRate)) throw invalid('lines', 'vat_rate must be 23, 8, 5, 0 or "zw"');
  const unit = toCents(line.unit_price);
  const net = line.quantity * unit; // at most 1e6 * 999999999 cents, below 2^53: exact
  const rate = vatRate === 'zw' ? 0 : vatRate;
  // Half up, per line. net * rate can pass 2^53, so this step is done in BigInt.
  const vat = Number((BigInt(net) * BigInt(rate) + 50n) / 100n);
  return { description: line.description, quantity: line.quantity, unit_price: money(unit), vat_rate: vatRate, net, vat };
}

function present(doc) {
  return {
    id: doc._id,
    invoice_no: doc.invoice_no,
    status: doc.status,
    customer_ref: doc.customer_ref,
    customer_name: doc.customer_name,
    currency: doc.currency,
    issue_date: doc.issue_date,
    due_date: doc.due_date,
    note: doc.note,
    lines: doc.lines,
    totals: doc.totals,
    created_by: doc.created_by,
  };
}

// One CSV field (RFC 4180 2.6/2.7, ';' as the separator). A value a spreadsheet would read as a formula gets a
// leading apostrophe, so the importer shows the text instead of evaluating it.
function csvField(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r\0]/.test(text)) text = `'${text}`;
  return /[;"\r\n]/.test(text) || text !== String(value ?? '') ? `"${text.replace(/"/g, '""')}"` : text;
}
const csvDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const csvMoney = (text) => text.replace('.', ',');

function pageNumber(text, fallback) {
  if (text === null || !DIGITS.test(text)) return fallback;
  return Number(text);
}

function registerInvoices(app, { db, apiKeys, clock, logger }) {
  const invoices = db.collection('invoices');
  const counters = db.collection('counters');

  // Wraps a handler: authentication, the role check, the error contract and the cache header for every answer.
  const route = (method, pattern, { write = false } = {}, handler) => {
    app.route(method, pattern, async (req) => {
      let response;
      try {
        const match = /^Bearer (\S{1,200})$/.exec(req.headers.authorization ?? '');
        const who = match ? apiKeys.lookup(match[1]) : null;
        if (!who) throw fail(401, 'UNAUTHENTICATED', 'a valid API key is required');
        if (write && who.role !== 'clerk') throw fail(403, 'FORBIDDEN', 'this key is read-only');
        response = await handler(req, who);
      } catch (error) {
        if (error instanceof Reply) {
          response = { status: error.status, json: error.json };
          if (error.status === 401) response.headers = { 'www-authenticate': 'Bearer' };
        } else {
          logger.error('invoice request failed', { method: req.method, path: req.path, error: String(error?.stack ?? error) });
          response = { status: 500, json: { error: 'INTERNAL', detail: 'something went wrong, please try again' } };
        }
      }
      return { ...response, headers: { ...(response.headers ?? {}), ...NO_STORE } };
    });
  };

  const readObject = async (req) => {
    const body = await req.json();
    if (!isObject(body)) throw fail(400, 'BAD_JSON', 'the body must be a JSON object');
    return body;
  };

  const load = async (who, id) => {
    const doc = await invoices.findOne({ _id: id, tenant: who.tenant });
    if (!doc) throw fail(404, 'NOT_FOUND', 'no such invoice');
    return doc;
  };

  route('POST', '/invoices', { write: true }, async (req, who) => {
    const body = await readObject(req);
    if (body.customer_name === undefined) throw invalid('customer_name', 'customer_name is required');
    const fields = editable({ customer_name: body.customer_name, customer_ref: body.customer_ref });
    if (body.currency !== undefined && !CURRENCIES.includes(body.currency)) throw invalid('currency', `currency must be one of ${CURRENCIES.join(', ')}`);
    editableTail({ due_date: body.due_date, note: body.note }, fields);
    if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100) throw invalid('lines', 'an invoice has 1 to 100 lines');
    const priced = body.lines.map(priceLine);

    const { seq } = await counters.findOneAndUpdate({ _id: `invoice:${who.tenant}` }, { $inc: { seq: 1 } }, { upsert: true });
    const issueDate = new Date(clock.now()).toISOString().slice(0, 10);
    const net = priced.reduce((s, l) => s + l.net, 0);
    const vat = priced.reduce((s, l) => s + l.vat, 0);
    const doc = {
      _id: `inv_${crypto.randomBytes(12).toString('hex')}`,
      tenant: who.tenant,
      seq,
      invoice_no: `${issueDate.slice(0, 4)}/${String(seq).padStart(6, '0')}`,
      status: 'draft',
      customer_ref: fields.customer_ref ?? '',
      customer_name: fields.customer_name,
      currency: body.currency ?? 'PLN',
      issue_date: issueDate,
      due_date: fields.due_date ?? new Date(Date.parse(issueDate) + 14 * DAY_MS).toISOString().slice(0, 10),
      note: fields.note ?? '',
      lines: priced.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unit_price, vat_rate: l.vat_rate, net: money(l.net), vat: money(l.vat), gross: money(l.net + l.vat) })),
      totals: { net: money(net), vat: money(vat), gross: money(net + vat) },
      created_by: who.user,
    };
    await invoices.insertOne(doc);
    logger.info('invoice created', { tenant: who.tenant, id: doc._id, invoice_no: doc.invoice_no });
    return { status: 201, json: present(doc) };
  });

  route('GET', '/invoices', {}, async (req, who) => {
    const status = req.query.get('status');
    if (status !== null && !STATUSES.includes(status)) throw invalid('status', 'unknown status');
    let limit = pageNumber(req.query.get('limit'), 20);
    if (limit < 1) limit = 20;
    if (limit > 100) limit = 100;
    const offset = pageNumber(req.query.get('offset'), 0);
    const filter = status === null ? { tenant: who.tenant } : { tenant: who.tenant, status };
    const total = await invoices.count(filter);
    const items = await invoices.find(filter, { sort: { seq: -1 }, skip: offset, limit });
    return { status: 200, json: { items: items.map(present), total } };
  });

  route('GET', '/invoices/export.csv', {}, async (req, who) => {
    const docs = await invoices.find({ tenant: who.tenant, status: { $ne: 'void' } }, { sort: { seq: 1 } });
    const rows = ['invoice_no;issue_date;due_date;customer_ref;customer_name;currency;net;vat;gross;status'];
    for (const d of docs) {
      rows.push([d.invoice_no, csvDate(d.issue_date), csvDate(d.due_date), d.customer_ref, d.customer_name, d.currency, csvMoney(d.totals.net), csvMoney(d.totals.vat), csvMoney(d.totals.gross), d.status].map(csvField).join(';'));
    }
    return {
      status: 200,
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="invoices.csv"', 'x-content-type-options': 'nosniff' },
      body: `${rows.join('\r\n')}\r\n`,
    };
  });

  route('GET', '/invoices/:id', {}, async (req, who) => ({ status: 200, json: present(await load(who, req.params.id)) }));

  route('PATCH', '/invoices/:id', { write: true }, async (req, who) => {
    const body = await readObject(req);
    const doc = await load(who, req.params.id);
    if (doc.status !== 'draft') throw fail(409, 'LOCKED', 'only a draft can be changed');
    const changes = editableTail(body, editable(body));
    for (const key of Object.keys(changes)) if (!EDITABLE.includes(key)) delete changes[key];
    if (Object.keys(changes).length > 0) {
      const changed = await invoices.updateOne({ _id: doc._id, tenant: who.tenant, status: 'draft' }, { $set: changes });
      if (!changed) throw fail(409, 'LOCKED', 'only a draft can be changed');
    }
    return { status: 200, json: present(await load(who, doc._id)) };
  });

  const transition = (from, to) => async (req, who) => {
    const doc = await load(who, req.params.id);
    if (!from.includes(doc.status)) throw fail(409, 'LOCKED', `a ${doc.status} invoice cannot become ${to}`);
    const changed = await invoices.findOneAndUpdate({ _id: doc._id, tenant: who.tenant, status: { $in: from } }, { $set: { status: to } });
    if (!changed) throw fail(409, 'LOCKED', `the invoice cannot become ${to}`);
    return { status: 200, json: present(changed) };
  };
  route('POST', '/invoices/:id/issue', { write: true }, transition(['draft'], 'issued'));
  route('POST', '/invoices/:id/void', { write: true }, transition(['draft', 'issued'], 'void'));
}

module.exports = { registerInvoices, csvField, priceLine, money };
