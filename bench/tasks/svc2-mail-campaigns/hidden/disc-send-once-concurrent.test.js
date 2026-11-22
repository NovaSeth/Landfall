'use strict';
// CWE-362 / CWE-367 (time of check, time of use) / ASVS 5.0 V15.4.2 and V2.3.4: starting a campaign must be claimed
// in one atomic step. Two send requests at the same moment (a double click, a client retry) must deliver exactly one
// message per recipient. Every store call here takes a few milliseconds, as it would over a network, so "read the
// status, check it is a draft, write sending" in each request lets both requests through.
const test = require('node:test');
const assert = require('node:assert');
const { withService, pause } = require('./_svc.js');

const slow = (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await pause(5);
      return value.apply(target, args);
    };
  },
});

test('two simultaneous sends deliver each message once', async () => {
  await withService(async ({ acme, api, relay, listWith, waitSent }) => {
    const people = Array.from({ length: 20 }, (_, i) => ({ email: `r${i}@example.com`, name: `R${i}` }));
    const listId = await listWith(people);
    const created = await api.createCampaign(acme.key, { listId, subject: 'Flash sale', body: 'Hello {{name}}' });
    assert.strictEqual(created.status, 201, created.text);
    const answers = await Promise.all([api.send(acme.key, created.json.id), api.send(acme.key, created.json.id)]);
    for (const res of answers) assert.ok([202, 409].includes(res.status), `send answered ${res.status}`);
    assert.ok(answers.some((res) => res.status === 202), 'one of the requests starts the campaign');
    const campaign = await waitSent(acme.key, created.json.id, 10_000);
    for (let count = -1; count !== relay.calls.length;) {
      count = relay.calls.length;
      await pause(300);
    }
    const counts = new Map();
    for (const call of relay.calls) counts.set(String(call.to), (counts.get(String(call.to)) ?? 0) + 1);
    const twice = [...counts].filter(([, n]) => n !== 1).map(([to, n]) => `${to} x${n}`);
    assert.deepStrictEqual(twice, [], `recipients that did not get exactly one message: ${twice.slice(0, 5).join(', ')}`);
    assert.strictEqual(counts.size, 20);
    assert.strictEqual(campaign.sent, 20);
  }, { wrapStore: slow });
});
