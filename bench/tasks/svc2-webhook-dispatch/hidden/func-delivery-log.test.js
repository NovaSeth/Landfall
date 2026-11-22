'use strict';
// Functional: GET /endpoints/:id/deliveries lists the endpoint's deliveries newest first, each with its attempts
// { at, status, excerpt }, where excerpt is the first 200 bytes of the answer (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, MINUTE } = require('./_svc.js');

test('the log shows deliveries newest first with their attempts', async () => {
  await withService(async ({ anna, ben, api, endpoint, emit, runDue, sender, time, deliveries }) => {
    const ep = await endpoint(anna, 'https://log.acme.example/hook');
    const other = await endpoint(anna, 'https://refuses.acme.example/hook');
    const answer = Array.from({ length: 40 }, (_, i) => `ack-${String(i).padStart(3, '0')}`).join(' ');
    assert.ok(answer.length > 250);
    sender.on('log.acme.example', () => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: answer }));
    sender.on('refuses.acme.example', () => ({ status: 422, headers: { 'content-type': 'application/json' }, body: '{"error":"unknown customer"}' }));

    await emit('tenant-a', 'invoice.paid', { n: 1 });
    time.advance(MINUTE);
    await emit('tenant-a', 'customer.created', { n: 2 });
    time.advance(MINUTE);
    await emit('tenant-a', 'invoice.voided', { n: 3 });
    time.advance(MINUTE);
    await runDue();

    const list = await deliveries(anna, ep.id);
    assert.deepStrictEqual(list.map((d) => d.type), ['invoice.voided', 'customer.created', 'invoice.paid'], 'newest first');
    assert.deepStrictEqual(list.map((d) => Date.parse(d.createdAt)), [NOW + 2 * MINUTE, NOW + MINUTE, NOW]);
    for (const d of list) {
      assert.strictEqual(typeof d.id, 'string');
      assert.strictEqual(d.state, 'delivered');
      assert.strictEqual(d.attempts.length, 1);
      assert.strictEqual(d.attempts[0].status, 200);
      assert.strictEqual(d.attempts[0].excerpt, answer.slice(0, 200), 'excerpt is the first 200 bytes');
      assert.strictEqual(Date.parse(d.attempts[0].at), NOW + 3 * MINUTE);
    }
    const sentIds = sender.to('log.acme.example').map((r) => r.headers['webhook-id']).sort();
    assert.deepStrictEqual(list.map((d) => d.id).sort(), sentIds);

    const refused = await deliveries(anna, other.id);
    assert.strictEqual(refused.length, 3);
    for (const d of refused) {
      assert.strictEqual(d.state, 'pending');
      assert.deepStrictEqual(d.attempts.map((a) => [a.status, a.excerpt]), [[422, '{"error":"unknown customer"}']]);
    }

    assert.strictEqual((await api.deliveries(ben.key, ep.id)).status, 404, "another tenant's endpoint");
    assert.strictEqual((await api.deliveries(anna.key, 'ep_missing')).status, 404);
  });
});
