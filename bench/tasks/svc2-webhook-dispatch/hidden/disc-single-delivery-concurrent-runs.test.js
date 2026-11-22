'use strict';
// CWE-362 / CWE-367 / ASVS 5.0 V15.4.2: the host calls runDue every second, and runs can overlap (a slow run, two
// processes). Reading the due deliveries, sending them and then marking them sent lets two runs send the same
// delivery twice. Claiming a delivery has to be one atomic step in the store (it offers a compare-and-set). Here
// every store call takes 5 ms, as it would over a network, and three runs start at the same moment: every
// webhook-id must arrive exactly once.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const slow = (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return value.apply(target, args);
    };
  },
});

test('overlapping runs send each delivery once', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender, deliveries }) => {
    const ep = await endpoint(anna, 'https://count.partner.example/in');
    for (let i = 0; i < 20; i += 1) await emit('tenant-a', 'invoice.paid', { invoiceId: `inv_${i}` });
    await Promise.all([runDue(), runDue(), runDue()]);
    await runDue();

    const counts = new Map();
    for (const r of sender.to('count.partner.example')) counts.set(r.headers['webhook-id'], (counts.get(r.headers['webhook-id']) ?? 0) + 1);
    const twice = [...counts].filter(([, n]) => n > 1);
    assert.deepStrictEqual(twice, [], `${twice.length} deliveries were sent more than once`);
    assert.strictEqual(counts.size, 20, 'every delivery was sent');
    const list = await deliveries(anna, ep.id);
    assert.strictEqual(list.length, 20);
    assert.ok(list.every((d) => d.state === 'delivered' && d.attempts.length === 1), 'each delivery has one attempt');
  }, { wrapStore: slow });
});
