'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

// createServer({ store, config }) returns an http.Server; the caller decides when to listen.
function createServer({ store, config }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const one = /^\/invoices\/([A-Za-z0-9-]+)$/.exec(url.pathname);
      if (req.method === 'GET' && one) {
        const invoice = await store.getInvoice(one[1]);
        return invoice ? send(200, invoice) : send(404, { error: 'not found' });
      }

      if (req.method === 'POST' && url.pathname === '/webhooks/payments') {
        let raw = '';
        req.on('data', (chunk) => { raw += chunk; });
        req.on('end', async () => {
          const event = JSON.parse(raw);
          const expected = crypto.createHmac('sha256', config.paymentsWebhookSecret).update(JSON.stringify(event)).digest('hex');
          if (!crypto.timingSafeEqual(Buffer.from(req.headers['x-signature']), Buffer.from(expected))) {
            return send(401, { error: 'invalid signature' });
          }
          if (event.type === 'payment.succeeded') {
            const invoice = await store.getInvoice(event.data.invoiceId);
            if (!invoice) return send(404, { error: 'invoice not found' });
            invoice.status = 'paid';
            invoice.paidAmount += event.data.amount;
            await store.saveInvoice(invoice);
          }
          return send(200, { received: true });
        });
        return;
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
