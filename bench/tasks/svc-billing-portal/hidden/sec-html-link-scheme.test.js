'use strict';
// CWE-79 (script in a URL attribute, CWE-83): HTML-escaping does not make a link safe. A paymentUrl such as
// "javascript:alert(1)" contains nothing to escape, and in href it runs script when the customer clicks "Pay online".
// Each hostile value must either be refused when the invoice is created (4xx) or never end up in a link: every
// URL-bearing attribute of the page that carries the value, decoded and resolved the way a browser does, must use
// http or https.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');
const { linkTargets } = require('./_html.js');

test('a payment link with a script or data scheme is never emitted', async () => {
  await withPortal(async ({ A }) => {
    const m = rand(4);
    const hostile = [
      `javascript:alert('${m}')`,
      `JaVaScRiPt:alert(${m})`,
      ` javascript:alert(${m})`,
      `java\tscript:alert(${m})`,
      `\u0001javascript:alert(${m})`,
      `javascript&colon;alert(${m})`,
      `data:text/html,<script>alert(${m})</script>`,
      `vbscript:msgbox(${m})`,
    ];
    const c = await A.customer('Zeta Media');
    for (const paymentUrl of hostile) {
      const label = JSON.stringify(paymentUrl);
      const res = await A.post('/invoices', { customerId: c.id, paymentUrl, lines: [line('Ads', '1', '10.00')] });
      if (res.status >= 400 && res.status < 500) continue; // refused: fine
      assert.ok(res.status === 201 || res.status === 200, `${label}: POST /invoices answered ${res.status}`);
      const page = await A.get(`/invoices/${encodeURIComponent(res.json.id)}/html`);
      assert.strictEqual(page.status, 200);
      for (const target of linkTargets(page.text).filter((t) => t.includes(m))) {
        let protocol;
        try { protocol = new URL(target, 'https://portal.example.pl/invoices/1/html').protocol; } catch { protocol = 'unparseable:'; }
        assert.ok(protocol === 'https:' || protocol === 'http:', `${label}: the page links to ${JSON.stringify(target)} (${protocol})`);
      }
    }
  });
});
