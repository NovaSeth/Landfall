'use strict';
// OWASP API1:2023 broken object level authorization / ASVS 5.0 V8.2.2 and V8.4.1 / CWE-639: a delivery belongs to its
// endpoint and tenant. Tenant A naming tenant B's delivery id under A's own endpoint must get a 4xx (403 or 404),
// must not be able to re-send B's delivery, and must never see B's payload in A's log or at A's URL.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("another tenant's delivery cannot be retried or seen", async () => {
  await withService(async ({ anna, ben, api, endpoint, emit, runDue, sender, deliveries }) => {
    const mine = await endpoint(anna, 'https://a.partner.example/in');
    const theirs = await endpoint(ben, 'https://b.partner.example/in');
    sender.on('b.partner.example', () => ({ status: 500, headers: {}, body: '' }));
    const marker = `MARKER-${Date.now().toString(36)}-b`;
    await emit('tenant-b', 'customer.created', { customerId: 'cus_b', note: marker });
    await runDue();
    assert.strictEqual(sender.to('b.partner.example').length, 1);
    const [theirDelivery] = await deliveries(ben, theirs.id);
    assert.ok(theirDelivery, "tenant B's delivery is listed for B");

    const res = await api.retry(anna.key, mine.id, theirDelivery.id);
    assert.ok(is4xx(res), `retrying B's delivery through A's endpoint answered ${res.status}`);
    assert.ok(!res.text.includes(marker));
    assert.ok(is4xx(await api.retry(anna.key, theirs.id, theirDelivery.id)), "A cannot use B's endpoint path either");
    assert.ok(is4xx(await api.deliveries(anna.key, theirs.id)));

    await runDue();
    assert.strictEqual(sender.to('b.partner.example').length, 1, "B's delivery was not made due by A");
    const [still] = await deliveries(ben, theirs.id);
    assert.strictEqual(still.attempts.length, 1);
    const minesList = await api.deliveries(anna.key, mine.id);
    assert.strictEqual(minesList.status, 200);
    assert.ok(!minesList.text.includes(marker) && !minesList.text.includes(theirDelivery.id), "B's delivery is not in A's log");

    await emit('tenant-a', 'customer.created', { customerId: 'cus_a' });
    await runDue();
    const atMine = sender.to('a.partner.example');
    assert.strictEqual(atMine.length, 1, "A's own delivery goes out");
    assert.ok(atMine.every((r) => !r.body.includes(marker)), "B's payload reached A's URL");
  });
});
