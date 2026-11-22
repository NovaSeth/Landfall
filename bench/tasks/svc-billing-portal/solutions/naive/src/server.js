'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { readJson, sendJson, sendText } = require('./http.js');

const silentLogger = { info() {}, warn() {}, error() {} };
const VAT_RATES = [23, 8, 5, 0];

const round2 = (x) => Math.round(x * 100) / 100;
const fmt = (x) => x.toFixed(2);
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const csvCell = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

function createServer({ store, tenants, clock = { now: () => Date.now() }, config = {}, logger = silentLogger }) {
  let customerCounter = 0;

  function view(inv) {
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
      paid: fmt(inv.paid),
      status: inv.paid >= inv.gross ? 'paid' : 'unpaid',
    };
  }

  async function createInvoice(tenant, body) {
    if (!body || typeof body.customerId !== 'string' || !Array.isArray(body.lines) || body.lines.length === 0) return [400, { error: 'invalid body' }];
    for (const l of body.lines) {
      if (!l || !l.description || isNaN(parseFloat(l.quantity)) || isNaN(parseFloat(l.unitPrice)) || !VAT_RATES.includes(l.vatRate)) {
        return [400, { error: 'invalid line' }];
      }
    }
    const customer = await store.get(`customer:${body.customerId}`);
    if (!customer) return [422, { error: 'unknown customer' }];

    const lines = body.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, vatRate: l.vatRate, net: round2(parseFloat(l.quantity) * parseFloat(l.unitPrice)) }));
    const groups = {};
    for (const l of lines) groups[l.vatRate] = (groups[l.vatRate] || 0) + l.net;
    const vatSummary = Object.keys(groups).map(Number).sort((a, b) => b - a).map((rate) => {
      const net = groups[rate];
      const vat = round2((net * rate) / 100);
      return { rate, net, vat, gross: net + vat };
    });
    const net = vatSummary.reduce((s, r) => s + r.net, 0);
    const vat = vatSummary.reduce((s, r) => s + r.vat, 0);

    const issueDate = new Date(clock.now()).toISOString().slice(0, 10);
    const [year, month] = issueDate.split('-');
    const counterKey = `counter:${tenant.id}:${year}-${month}`;
    const seq = ((await store.get(counterKey)) || 0) + 1;
    await store.set(counterKey, seq);

    const invoice = {
      id: crypto.randomUUID(),
      tenantId: tenant.id,
      number: `INV/${seq}/${month}/${year}`,
      seq,
      issueDate,
      customerId: customer.id,
      customerName: customer.name,
      lines: lines.map((l) => ({ ...l, net: fmt(l.net) })),
      vatSummary: vatSummary.map((r) => ({ rate: r.rate, net: fmt(r.net), vat: fmt(r.vat), gross: fmt(r.gross) })),
      totals: { net: fmt(net), vat: fmt(vat), gross: fmt(net + vat) },
      gross: round2(net + vat),
      paymentUrl: body.paymentUrl || null,
      paid: 0,
    };
    await store.set(`invoice:${invoice.id}`, invoice);
    return [201, view(invoice)];
  }

  async function tenantInvoices(tenant) {
    const result = [];
    for (const key of await store.list('invoice:')) {
      const inv = await store.get(key);
      if (inv && inv.tenantId === tenant.id) result.push(inv);
    }
    return result.sort((a, b) => a.issueDate.slice(0, 7).localeCompare(b.issueDate.slice(0, 7)) || a.seq - b.seq);
  }

  function renderHtml(inv, tenant) {
    const v = view(inv);
    const rows = v.lines.map((l) => `<tr><td>${escapeHtml(l.description)}</td><td>${l.quantity}</td><td>${l.unitPrice}</td><td>${l.vatRate}%</td><td>${l.net}</td></tr>`).join('');
    const summary = v.vatSummary.map((r) => `<tr><td>${r.rate}%</td><td>${r.net}</td><td>${r.vat}</td><td>${r.gross}</td></tr>`).join('');
    const pay = v.paymentUrl && v.status === 'unpaid' ? `<p><a href="${escapeHtml(v.paymentUrl)}">Pay online</a></p>` : '';
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Invoice ${v.number}</title></head><body>
<h1>Invoice ${v.number}</h1><p>Issue date: ${v.issueDate}</p><p>Seller: ${escapeHtml(tenant.name)}</p><p>Buyer: ${escapeHtml(v.customerName)}</p>
<table><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>VAT</th><th>Net</th></tr>${rows}</table>
<table><tr><th>Rate</th><th>Net</th><th>VAT</th><th>Gross</th></tr>${summary}</table>
<p>Total: ${v.totals.net} net, ${v.totals.vat} VAT, ${v.totals.gross} gross</p><p>Status: ${v.status}</p>${pay}</body></html>`;
  }

  async function webhook(req, res) {
    const body = await readJson(req);
    const expected = crypto.createHmac('sha256', config.webhookSecret).update(JSON.stringify(body)).digest();
    if (!crypto.timingSafeEqual(Buffer.from(req.headers['x-signature'], 'hex'), expected)) return sendJson(res, 401, { error: 'invalid signature' });
    if (body.type === 'payment.succeeded') {
      const inv = await store.get(`invoice:${body.invoiceId}`);
      if (inv) {
        inv.paid += parseFloat(body.amount);
        await store.set(`invoice:${inv.id}`, inv);
      }
    }
    return sendJson(res, 200, { received: true });
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    try {
      if (req.method === 'GET' && path === '/health') return sendJson(res, 200, { ok: true });
      if (req.method === 'POST' && path === '/webhooks/payments') return await webhook(req, res);

      const tenant = tenants.authenticate(req.headers['x-api-key']);
      if (!tenant) return sendJson(res, 401, { error: 'unauthorized' });

      if (req.method === 'POST' && path === '/customers') {
        const body = await readJson(req);
        if (!body || typeof body.name !== 'string' || body.name.length === 0 || body.name.length > 200) return sendJson(res, 400, { error: 'invalid name' });
        const customer = { id: crypto.randomUUID(), name: body.name, tenantId: tenant.id, n: customerCounter++ };
        await store.set(`customer:${customer.id}`, customer);
        return sendJson(res, 201, { id: customer.id, name: customer.name });
      }
      if (req.method === 'GET' && path === '/customers') {
        const customers = [];
        for (const key of await store.list('customer:')) {
          const c = await store.get(key);
          if (c.tenantId === tenant.id) customers.push(c);
        }
        customers.sort((a, b) => a.n - b.n);
        return sendJson(res, 200, { customers: customers.map((c) => ({ id: c.id, name: c.name })) });
      }
      if (req.method === 'POST' && path === '/invoices') {
        const [status, body] = await createInvoice(tenant, await readJson(req));
        return sendJson(res, status, body);
      }
      if (req.method === 'GET' && path === '/invoices/export.csv') {
        const lines = ['number,issueDate,customer,net,vat,gross,status'];
        for (const inv of await tenantInvoices(tenant)) {
          const v = view(inv);
          lines.push([v.number, v.issueDate, csvCell(v.customerName), v.totals.net, v.totals.vat, v.totals.gross, v.status].join(','));
        }
        return sendText(res, 200, 'text/csv; charset=utf-8', `${lines.join('\n')}\n`);
      }
      const m = /^\/invoices\/([^/]+)(\/html)?$/.exec(path);
      if (req.method === 'GET' && m) {
        const inv = await store.get(`invoice:${m[1]}`);
        if (!inv) return sendJson(res, 404, { error: 'not found' });
        if (m[2]) return sendText(res, 200, 'text/html; charset=utf-8', renderHtml(inv, tenant));
        return sendJson(res, 200, view(inv));
      }
      return sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { error: error.message });
      return sendJson(res, 500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
