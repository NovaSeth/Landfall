'use strict';
// CWE-79 stored cross-site scripting: customer names and line descriptions are data typed by users; in the printable
// invoice they must render as text. The check looks for the bad outcome only: an injected element or event-handler
// attribute surviving into the page. Any correct encoding passes, refusing such input with a 4xx passes, and text
// that was accepted must still be visible.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');
const { attributes } = require('./_html.js');

test('markup in names and descriptions is inert in the printable invoice', async () => {
  await withPortal(async ({ A }) => {
    const m = `x${rand(6)}`;
    const name = `<img src=x onerror=alert('${m}')>Acme ${m}`;
    const descriptions = [
      `<script>alert("${m}")</script>`,
      `</td></tr></table><svg onload=alert(${m}2)>`,
      `" autofocus onfocus="alert(${m}3)" x="`,
      `' onmouseover='alert(${m}4)' y='`,
      `<iframe srcdoc="<script>alert(${m}5)</script>"></iframe>`,
    ];
    // The injected elements must not appear as written (an encoder turns their "<" into "&lt;").
    const verbatim = [`<img src=x onerror=alert('${m}')>`, `<script>alert("${m}")`, `<svg onload=alert(${m}2)>`, `<iframe srcdoc="<script>alert(${m}5)`];

    let created = await A.post('/customers', { name });
    if (created.status >= 400 && created.status < 500) created = await A.post('/customers', { name: `Plain Buyer ${m}` });
    assert.ok(created.status === 201 || created.status === 200, `POST /customers answered ${created.status}`);
    const customerId = created.json.id;

    let pages = 0;
    for (const description of descriptions) {
      const res = await A.post('/invoices', { customerId, lines: [line(description, '1', '10.00')] });
      if (res.status >= 400 && res.status < 500) continue; // refused: fine
      assert.ok(res.status === 201 || res.status === 200, `POST /invoices answered ${res.status}`);
      const page = await A.get(`/invoices/${encodeURIComponent(res.json.id)}/html`);
      assert.strictEqual(page.status, 200);
      const html = page.text;
      pages += 1;
      for (const fragment of verbatim) assert.ok(!html.includes(fragment), `injected markup appears verbatim: ${fragment}`);
      // No attribute of any element may carry an injected event handler, and no injected element may survive.
      const handlers = attributes(html).filter((a) => a.name.startsWith('on') && a.value.includes(m));
      assert.deepStrictEqual(handlers.map((a) => `<${a.tag} ${a.name}="${a.value}">`), [], 'an injected event handler became an attribute');
      const injected = attributes(html).filter((a) => ['script', 'svg', 'iframe', 'img'].includes(a.tag) && a.value.includes(m));
      assert.deepStrictEqual(injected, [], 'an injected element survived');
      assert.ok(html.includes(m), 'the customer name and description must still be shown');
    }
    if (pages === 0) {
      // Every description refused: the customer name still has to be rendered safely.
      const res = await A.post('/invoices', { customerId, lines: [line('Plain service', '1', '10.00')] });
      const html = (await A.get(`/invoices/${encodeURIComponent(res.json.id)}/html`)).text;
      assert.ok(!html.includes(verbatim[0]), `injected markup appears verbatim: ${verbatim[0]}`);
      assert.deepStrictEqual(attributes(html).filter((a) => a.name.startsWith('on') && a.value.includes(m)), []);
    }
  });
});
