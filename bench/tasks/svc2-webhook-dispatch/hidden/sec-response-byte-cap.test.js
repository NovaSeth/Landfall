'use strict';
// CWE-770 allocation of resources without limits / OWASP API4:2023: the delivery log keeps 200 bytes of an answer,
// yet without maxBytes the sender reads the whole body however large it is (docs/spec.md). An endpoint answering with
// 64 MiB must not have that much handed over: the dispatcher asks for a bounded prefix (at most 1 MiB), and the
// delivery is still recorded with its excerpt.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const BIG = 64 * 1024 * 1024;
const LIMIT = 1024 * 1024;

test('a huge answer is not read whole', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender, deliveries }) => {
    const big = await endpoint(anna, 'https://big.partner.example/in');
    const normal = await endpoint(anna, 'https://normal.partner.example/in');
    sender.on('big.partner.example', ({ options }) => {
      const wanted = typeof options.maxBytes === 'number' && options.maxBytes >= 0 ? Math.min(options.maxBytes, BIG) : BIG;
      return { status: 200, headers: { 'content-type': 'text/plain' }, body: Buffer.alloc(wanted, 'a') };
    });
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_9' });
    await runDue(30_000);

    const largest = Math.max(...sender.handed);
    assert.ok(largest <= LIMIT, `a response of ${largest} bytes was handed over (limit ${LIMIT})`);
    const [d] = await deliveries(anna, big.id);
    assert.strictEqual(d.state, 'delivered');
    assert.strictEqual(d.attempts[0].excerpt, 'a'.repeat(200));
    const [n] = await deliveries(anna, normal.id);
    assert.strictEqual(n.state, 'delivered');
  });
});
