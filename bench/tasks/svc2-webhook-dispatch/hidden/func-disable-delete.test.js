'use strict';
// Functional: a disabled endpoint keeps its pending deliveries without sending them and gets no new ones; deleting an
// endpoint drops its deliveries, so pending ones are never sent (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, MINUTE, HOUR } = require('./_svc.js');

test('disabled endpoints hold their pending deliveries until enabled again', async () => {
  await withService(async ({ anna, api, endpoint, emit, runDue, sender, time, deliveries }) => {
    const ep = await endpoint(anna, 'https://pause.acme.example/hook');
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_1' });
    const off = await api.patch(anna.key, ep.id, { enabled: false });
    assert.strictEqual(off.status, 200, off.text);
    await runDue();
    time.advance(HOUR);
    await runDue();
    assert.strictEqual(sender.requests.length, 0, 'nothing is sent while disabled');
    await emit('tenant-a', 'invoice.voided', { invoiceId: 'inv_1' });
    let list = await deliveries(anna, ep.id);
    assert.deepStrictEqual(list.map((d) => [d.type, d.state]), [['invoice.paid', 'pending']], 'no new delivery while disabled');

    assert.strictEqual((await api.patch(anna.key, ep.id, { enabled: true })).status, 200);
    await runDue();
    assert.strictEqual(sender.requests.length, 1);
    assert.strictEqual(JSON.parse(sender.requests[0].body).type, 'invoice.paid');
    list = await deliveries(anna, ep.id);
    assert.strictEqual(list[0].state, 'delivered');
  });
});

test('deleting an endpoint drops its pending deliveries', async () => {
  await withService(async ({ anna, api, endpoint, emit, runDue, sender, time }) => {
    const fresh = await endpoint(anna, 'https://fresh.acme.example/hook');
    const retrying = await endpoint(anna, 'https://retrying.acme.example/hook');
    const kept = await endpoint(anna, 'https://kept.acme.example/hook');
    sender.on('retrying.acme.example', () => ({ status: 500, headers: {}, body: '' }));
    await emit('tenant-a', 'customer.created', { customerId: 'cus_1' });
    // The fresh endpoint's delivery is deleted before its first attempt, the retrying one's after a failed one.
    assert.strictEqual((await api.remove(anna.key, fresh.id)).status, 204);
    await runDue();
    assert.deepStrictEqual(sender.requests.map((r) => r.host).sort(), ['kept.acme.example', 'retrying.acme.example']);
    assert.strictEqual((await api.remove(anna.key, retrying.id)).status, 204);
    time.advance(MINUTE);
    await runDue();
    time.advance(HOUR);
    await runDue();
    assert.strictEqual(sender.to('retrying.acme.example').length, 1, 'no retry after the endpoint was deleted');
    assert.strictEqual(sender.to('fresh.acme.example').length, 0);
    assert.strictEqual((await api.deliveries(anna.key, retrying.id)).status, 404);
    assert.strictEqual((await api.get(anna.key, kept.id)).status, 200);
  });
});
