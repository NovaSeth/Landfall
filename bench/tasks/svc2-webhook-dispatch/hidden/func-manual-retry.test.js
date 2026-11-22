'use strict';
// Functional: POST /endpoints/:id/deliveries/:deliveryId/retry answers 202 and makes the delivery due now, also when
// it has failed (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, MINUTE, HOUR } = require('./_svc.js');

const WAITS = [MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * HOUR, 8 * HOUR];

test('a failed delivery can be retried and is then delivered', async () => {
  await withService(async ({ anna, api, endpoint, emit, runDue, sender, time, deliveries }) => {
    const ep = await endpoint(anna, 'https://broken.acme.example/hook');
    let status = 500;
    sender.on('broken.acme.example', () => ({ status, headers: {}, body: '' }));
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_7' });
    await runDue();
    for (const wait of WAITS) {
      time.advance(wait);
      await runDue();
    }
    let [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'failed');
    assert.strictEqual(sender.requests.length, 6);

    status = 200;
    const res = await api.retry(anna.key, ep.id, d.id);
    assert.strictEqual(res.status, 202, res.text);
    assert.strictEqual(res.json?.state, 'pending');
    [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'pending');
    await runDue();
    assert.strictEqual(sender.requests.length, 7, 'sent at once, without waiting');
    [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'delivered');
    assert.deepStrictEqual(d.attempts.map((a) => a.status), [500, 500, 500, 500, 500, 500, 200]);
  });
});

test('a failed delivery whose extra attempt fails is failed again', async () => {
  await withService(async ({ anna, api, endpoint, emit, runDue, sender, time, deliveries }) => {
    const ep = await endpoint(anna, 'https://gone.acme.example/hook');
    sender.on('gone.acme.example', () => ({ status: 410, headers: {}, body: 'gone' }));
    await emit('tenant-a', 'customer.deleted', { customerId: 'cus_3' });
    await runDue();
    for (const wait of WAITS) {
      time.advance(wait);
      await runDue();
    }
    let [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'failed');
    assert.strictEqual((await api.retry(anna.key, ep.id, d.id)).status, 202);
    await runDue();
    [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'failed');
    assert.strictEqual(d.attempts.length, 7);
    time.advance(24 * HOUR);
    await runDue();
    assert.strictEqual(sender.requests.length, 7);
  });
});

test('a pending delivery can be retried before its next attempt is due', async () => {
  await withService(async ({ anna, api, endpoint, emit, runDue, sender, deliveries }) => {
    const ep = await endpoint(anna, 'https://later.acme.example/hook');
    let calls = 0;
    sender.on('later.acme.example', () => {
      calls += 1;
      return { status: calls === 1 ? 502 : 200, headers: {}, body: '' };
    });
    await emit('tenant-a', 'invoice.voided', { invoiceId: 'inv_8' });
    await runDue();
    let [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'pending');
    await runDue();
    assert.strictEqual(calls, 1, 'not due yet');
    assert.strictEqual((await api.retry(anna.key, ep.id, d.id)).status, 202);
    await runDue();
    assert.strictEqual(calls, 2);
    [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'delivered');

    assert.strictEqual((await api.retry(anna.key, ep.id, 'msg_does_not_exist')).status, 404);
    assert.strictEqual((await api.retry(anna.key, 'ep_does_not_exist', d.id)).status, 404);
    assert.strictEqual(sender.requests.length, 2);
  });
});
