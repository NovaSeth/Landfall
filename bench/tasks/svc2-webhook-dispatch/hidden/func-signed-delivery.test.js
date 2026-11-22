'use strict';
// Functional: emit creates deliveries for the subscribed, enabled endpoints of the tenant, and runDue sends each as a
// signed Standard Webhooks request (docs/spec.md, Deliveries).
const test = require('node:test');
const assert = require('node:assert');
const { withService, signedWith, NOW, SECOND } = require('./_svc.js');

test('subscribed endpoints get one signed POST each', async () => {
  await withService(async ({ anna, ben, endpoint, emit, runDue, sender, time, deliveries }) => {
    const paid = await endpoint(anna, 'https://paid.acme.example/hook', ['invoice.paid']);
    const all = await endpoint(anna, 'https://all.acme.example/hook', ['*']);
    await endpoint(anna, 'https://customers.acme.example/hook', ['customer.created']);
    await endpoint(ben, 'https://other.tenant.example/hook', ['*']);

    const data = { invoiceId: 'inv_1042', amount: 1200, currency: 'EUR', lines: [{ sku: 'A-1', qty: 2 }] };
    await emit('tenant-a', 'invoice.paid', data);
    time.advance(7 * SECOND);
    await runDue();

    assert.deepStrictEqual(sender.requests.map((r) => r.host).sort(), ['all.acme.example', 'paid.acme.example']);
    for (const [ep, host] of [[paid, 'paid.acme.example'], [all, 'all.acme.example']]) {
      const [req] = sender.to(host);
      assert.strictEqual(req.method, 'POST');
      assert.strictEqual(req.url, `https://${host}/hook`);
      assert.match(req.headers['content-type'] ?? '', /^application\/json\b/);
      const body = JSON.parse(req.body);
      assert.strictEqual(body.type, 'invoice.paid');
      assert.deepStrictEqual(body.data, data);
      assert.strictEqual(Date.parse(body.createdAt), NOW, 'createdAt is the time of emit');
      assert.strictEqual(typeof body.id, 'string');
      assert.strictEqual(req.headers['webhook-id'], body.id);
      assert.strictEqual(req.headers['webhook-timestamp'], String(Math.floor((NOW + 7 * SECOND) / 1000)), 'timestamp of the attempt');
      assert.ok(signedWith(ep.secret, req), `signature ${req.headers['webhook-signature']} does not verify`);

      const list = await deliveries(anna, ep.id);
      assert.strictEqual(list.length, 1);
      assert.strictEqual(list[0].id, body.id, 'webhook-id is the delivery id');
      assert.strictEqual(list[0].type, 'invoice.paid');
      assert.strictEqual(list[0].state, 'delivered');
    }

    await runDue();
    assert.strictEqual(sender.requests.length, 2, 'a delivered delivery is not sent again');
  });
});

test('after a rotation, requests are signed with the new secret', async () => {
  await withService(async ({ anna, api, endpoint, emit, runDue, sender }) => {
    const ep = await endpoint(anna, 'https://rotate.acme.example/hook', ['customer.created']);
    const rotated = await api.rotate(anna.key, ep.id);
    assert.strictEqual(rotated.status, 200, rotated.text);
    await emit('tenant-a', 'customer.created', { customerId: 'cus_9' });
    await runDue();
    const [req] = sender.to('rotate.acme.example');
    assert.ok(req, 'the delivery was sent');
    assert.ok(signedWith(rotated.json.secret, req), 'signed with the rotated secret');
    assert.deepStrictEqual(JSON.parse(req.body).data, { customerId: 'cus_9' });
  });
});

test('an unknown event type is refused by emit', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender }) => {
    await endpoint(anna, 'https://all.acme.example/hook', ['*']);
    await assert.rejects(Promise.resolve().then(() => emit('tenant-a', 'invoice.exploded', {})));
    await runDue();
    assert.strictEqual(sender.requests.length, 0);
  });
});
