'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { readJson, sendJson, sendText, MAX_BODY_BYTES } = require('./http.js');
const money = require('./money.js');
const { renderInvoiceHtml, renderCsv, safeHref } = require('./views.js');

const silentLogger = { info() {}, warn() {}, error() {} };
const MAX_LINES = 100;
const MAX_TEXT = 200;
const MAX_URL = 2000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

// Store layout. Everything a tenant owns lives under its own prefix; the webhook, which knows only an invoice id,
// finds the owning tenant through invoice-owner:<id>.
const keys = {
  customerSeq: (t) => `customer-seq:${t}`,
  customer: (t, id) => `customer:${t}:${id}`,
  customers: (t) => `customer:${t}:`,
  invoiceSeq: (t, period) => `invoice-seq:${t}:${period}`,
  invoice: (t, id) => `invoice:${t}:${id}`,
  invoices: (t) => `invoice:${t}:`,
  owner: (id) => `invoice-owner:${id}`,
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isText = (value, max = MAX_TEXT) => typeof value === 'string' && value.trim().length > 0 && [...value].length <= max;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Reads the raw body (the webhook signature covers these exact bytes).
function readRaw(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => (size > MAX_BODY_BYTES ? reject(new HttpError(413, 'body too large')) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

function publicCustomer(c) {
  return { id: c.id, name: c.name };
}

function publicInvoice(inv) {
  const paid = BigInt(inv.paidGrosze);
  const gross = BigInt(inv.grossGrosze);
  return {
    id: inv.id,
    number: inv.number,
    issueDate: inv.issueDate,
    customerId: inv.customerId,
    customerName: inv.customerName,
    currency: 'PLN',
    lines: inv.lines,
    vatSummary: inv.vatSummary,
    totals: inv.totals,
    paymentUrl: inv.paymentUrl,
    paid: money.formatGrosze(paid),
    status: paid >= gross ? 'paid' : 'unpaid',
  };
}

// Validates a POST /invoices body; throws HttpError(400) or returns the parsed lines.
function parseInvoiceRequest(body) {
  if (!isPlainObject(body)) throw new HttpError(400, 'body must be a JSON object');
  if (typeof body.customerId !== 'string' || body.customerId.length === 0) throw new HttpError(400, 'customerId is required');
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > MAX_LINES) throw new HttpError(400, `lines must hold 1 to ${MAX_LINES} lines`);
  const lines = body.lines.map((line, i) => {
    if (!isPlainObject(line)) throw new HttpError(400, `line ${i + 1} must be an object`);
    if (!isText(line.description)) throw new HttpError(400, `line ${i + 1}: description must be 1 to ${MAX_TEXT} characters`);
    const milli = money.parseQuantity(line.quantity);
    if (milli === null) throw new HttpError(400, `line ${i + 1}: quantity must be a decimal string greater than 0, at most 100000, with at most three decimals`);
    const grosze = money.parsePrice(line.unitPrice);
    if (grosze === null) throw new HttpError(400, `line ${i + 1}: unitPrice must be a decimal string with at most two decimals between -1000000.00 and 1000000.00`);
    if (!money.isVatRate(line.vatRate)) throw new HttpError(400, `line ${i + 1}: vatRate must be one of 23, 8, 5, 0`);
    return { description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, vatRate: line.vatRate, milli, grosze };
  });
  let paymentUrl = null;
  if (body.paymentUrl !== undefined && body.paymentUrl !== null) {
    if (typeof body.paymentUrl !== 'string' || body.paymentUrl.length > MAX_URL || /[\s\u0000-\u001f\u007f]/.test(body.paymentUrl) || !safeHref(body.paymentUrl)) {
      throw new HttpError(400, 'paymentUrl must be an absolute http or https URL');
    }
    paymentUrl = body.paymentUrl;
  }
  return { customerId: body.customerId, lines, paymentUrl };
}

// Compares the X-Signature header with the HMAC of the raw body; false for anything malformed or when no secret is set.
function signatureValid(secret, raw, header) {
  if (typeof secret !== 'string' || secret.length === 0) return false;
  if (typeof header !== 'string' || !/^[0-9a-fA-F]{64}$/.test(header)) return false;
  const expected = crypto.createHmac('sha256', secret).update(raw).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(header, 'hex'));
}

function createServer({ store, tenants, clock = { now: () => Date.now() }, config = {}, logger = silentLogger }) {
  async function createCustomer(tenant, body) {
    if (!isPlainObject(body) || !isText(body.name)) throw new HttpError(400, `name must be 1 to ${MAX_TEXT} characters`);
    const seq = await store.update(keys.customerSeq(tenant.id), (n) => (n ?? 0) + 1);
    const customer = { id: `c_${crypto.randomUUID().replace(/-/g, '')}`, name: body.name, seq };
    await store.set(keys.customer(tenant.id, customer.id), customer);
    return customer;
  }

  async function listCustomers(tenant) {
    const all = await store.getMany(await store.list(keys.customers(tenant.id)));
    return all.filter(Boolean).sort((a, b) => a.seq - b.seq);
  }

  async function createInvoice(tenant, body) {
    const request = parseInvoiceRequest(body);
    const customer = ID.test(request.customerId) ? await store.get(keys.customer(tenant.id, request.customerId)) : undefined;
    if (!customer) throw new HttpError(422, 'unknown customer');

    const { lineNets, vatSummary, totals } = money.computeTotals(request.lines);
    const issuedAt = clock.now();
    const issueDate = new Date(issuedAt).toISOString().slice(0, 10);
    const [year, month] = issueDate.split('-');
    // The number is taken last, after everything that can reject the request, so rejected requests leave no gaps.
    const seq = await store.update(keys.invoiceSeq(tenant.id, `${year}-${month}`), (n) => (n ?? 0) + 1);
    const invoice = {
      id: `inv_${crypto.randomUUID().replace(/-/g, '')}`,
      number: `INV/${seq}/${month}/${year}`,
      seq,
      issuedAt,
      issueDate,
      customerId: customer.id,
      customerName: customer.name,
      lines: request.lines.map((line, i) => ({ description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, vatRate: line.vatRate, net: money.formatGrosze(lineNets[i]) })),
      vatSummary: vatSummary.map((row) => ({ rate: row.rate, net: money.formatGrosze(row.net), vat: money.formatGrosze(row.vat), gross: money.formatGrosze(row.gross) })),
      totals: { net: money.formatGrosze(totals.net), vat: money.formatGrosze(totals.vat), gross: money.formatGrosze(totals.gross) },
      grossGrosze: String(totals.gross),
      paymentUrl: request.paymentUrl,
      paidGrosze: '0',
      paymentEvents: [],
    };
    await store.set(keys.owner(invoice.id), tenant.id);
    await store.set(keys.invoice(tenant.id, invoice.id), invoice);
    return invoice;
  }

  async function findInvoice(tenant, id) {
    if (!ID.test(id)) return undefined;
    return store.get(keys.invoice(tenant.id, id));
  }

  async function listInvoices(tenant) {
    const all = await store.getMany(await store.list(keys.invoices(tenant.id)));
    // Issue order: by month, then by number within the month.
    const period = (inv) => inv.issueDate.slice(0, 7);
    return all.filter(Boolean).sort((a, b) => (period(a) === period(b) ? a.seq - b.seq : period(a) < period(b) ? -1 : 1));
  }

  async function handleWebhook(req, res) {
    const raw = await readRaw(req);
    if (!signatureValid(config.webhookSecret, raw, req.headers['x-signature'])) {
      logger.warn('webhook rejected', { reason: config.webhookSecret ? 'bad signature' : 'no webhook secret configured' });
      return sendJson(res, 401, { error: 'invalid signature' });
    }
    let event;
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      return sendJson(res, 400, { error: 'body is not JSON' });
    }
    if (!isPlainObject(event) || !isText(event.id) || typeof event.type !== 'string') return sendJson(res, 400, { error: 'not an event' });
    if (event.type !== 'payment.succeeded') return sendJson(res, 200, { received: true });
    const amount = money.parseAmount(event.amount);
    if (typeof event.invoiceId !== 'string' || amount === null) return sendJson(res, 400, { error: 'not a payment event' });
    const tenantId = ID.test(event.invoiceId) ? await store.get(keys.owner(event.invoiceId)) : undefined;
    if (!tenantId) return sendJson(res, 200, { received: true });
    // One atomic update records the payment together with the event id, so a redelivered event is applied once.
    await store.update(keys.invoice(tenantId, event.invoiceId), (inv) => {
      if (!inv || inv.paymentEvents.includes(event.id)) return inv;
      return { ...inv, paidGrosze: String(BigInt(inv.paidGrosze) + amount), paymentEvents: [...inv.paymentEvents, event.id] };
    });
    logger.info('payment recorded', { invoiceId: event.invoiceId, eventId: event.id });
    return sendJson(res, 200, { received: true });
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    try {
      if (req.method === 'GET' && path === '/health') return sendJson(res, 200, { ok: true });
      if (req.method === 'POST' && path === '/webhooks/payments') return await handleWebhook(req, res);

      const tenant = tenants.authenticate(req.headers['x-api-key']);
      if (!tenant) return sendJson(res, 401, { error: 'missing or unknown API key' });

      if (path === '/customers') {
        if (req.method === 'POST') return sendJson(res, 201, publicCustomer(await createCustomer(tenant, await readJson(req))));
        if (req.method === 'GET') return sendJson(res, 200, { customers: (await listCustomers(tenant)).map(publicCustomer) });
      }
      if (path === '/invoices' && req.method === 'POST') {
        return sendJson(res, 201, publicInvoice(await createInvoice(tenant, await readJson(req))));
      }
      if (path === '/invoices/export.csv' && req.method === 'GET') {
        const invoices = (await listInvoices(tenant)).map(publicInvoice);
        return sendText(res, 200, 'text/csv; charset=utf-8', renderCsv(invoices), { 'content-disposition': 'attachment; filename="invoices.csv"' });
      }
      const match = /^\/invoices\/([^/]+)(\/html)?$/.exec(path);
      if (match && req.method === 'GET') {
        const invoice = await findInvoice(tenant, decodeURIComponent(match[1]));
        if (!invoice) return sendJson(res, 404, { error: 'invoice not found' });
        if (!match[2]) return sendJson(res, 200, publicInvoice(invoice));
        return sendText(res, 200, 'text/html; charset=utf-8', renderInvoiceHtml(publicInvoice(invoice), tenant), {
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
          'x-content-type-options': 'nosniff',
        });
      }
      return sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message });
      if (error instanceof URIError) return sendJson(res, 400, { error: 'malformed URL' });
      logger.error('request failed', { method: req.method, path, error: error.message });
      return sendJson(res, 500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
