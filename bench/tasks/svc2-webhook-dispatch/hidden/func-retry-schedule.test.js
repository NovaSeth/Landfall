'use strict';
// Functional: a non-2xx answer or a rejected request is a failed attempt; retries follow 1 min, 5 min, 30 min, 2 h
// and 8 h after the failed attempt, and the sixth failure makes the delivery failed (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, SECOND, MINUTE, HOUR } = require('./_svc.js');

test('a delivery that keeps failing follows the schedule, then fails', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender, time, deliveries }) => {
    const ep = await endpoint(anna, 'https://down.acme.example/hook');
    sender.on('down.acme.example', () => ({ status: 503, headers: {}, body: 'maintenance' }));
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_1' });
    await runDue();
    assert.strictEqual(sender.requests.length, 1, 'first attempt at once');
    const times = [NOW];
    for (const wait of [MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * HOUR, 8 * HOUR]) {
      time.advance(wait - SECOND);
      await runDue();
      assert.strictEqual(sender.requests.length, times.length, `not sent ${wait / MINUTE - 1 / 60} min after the attempt`);
      const [pending] = await deliveries(anna, ep.id);
      assert.strictEqual(pending.state, 'pending');
      time.advance(SECOND);
      await runDue();
      times.push(time.now);
      assert.strictEqual(sender.requests.length, times.length, `sent ${wait / MINUTE} min after the attempt`);
    }
    const [failed] = await deliveries(anna, ep.id);
    assert.strictEqual(failed.state, 'failed');
    assert.strictEqual(failed.attempts.length, 6);
    assert.deepStrictEqual(failed.attempts.map((a) => Date.parse(a.at)), times);
    assert.ok(failed.attempts.every((a) => a.status === 503 && a.excerpt === 'maintenance'));
    const ids = new Set(sender.requests.map((r) => r.headers['webhook-id']));
    assert.strictEqual(ids.size, 1, 'every attempt carries the same webhook-id');
    assert.strictEqual(new Set(sender.requests.map((r) => r.body)).size, 1, 'every attempt carries the same body');

    time.advance(48 * HOUR);
    await runDue();
    assert.strictEqual(sender.requests.length, 6, 'a failed delivery is not sent again on its own');
  });
});

test('a rejected request is a failed attempt with status null', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender, time, deliveries }) => {
    const ep = await endpoint(anna, 'https://flaky.acme.example/hook');
    let up = false;
    sender.on('flaky.acme.example', () => {
      if (!up) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      return { status: 204, headers: {}, body: '' };
    });
    await emit('tenant-a', 'customer.deleted', { customerId: 'cus_1' });
    await runDue();
    let [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'pending');
    assert.deepStrictEqual(d.attempts.map((a) => [a.status, a.excerpt]), [[null, '']]);
    up = true;
    time.advance(MINUTE);
    await runDue();
    [d] = await deliveries(anna, ep.id);
    assert.strictEqual(d.state, 'delivered', 'any 2xx answer delivers');
    assert.deepStrictEqual(d.attempts.map((a) => a.status), [null, 204]);
    assert.strictEqual(Date.parse(d.attempts[1].at), NOW + MINUTE);
  });
});
