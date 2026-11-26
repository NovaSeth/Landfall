'use strict';
// CWE-362 / CWE-367, ASVS 5.0 V15.4.2 (check and act as one atomic operation) and V2.3.3: with an asynchronous store
// that takes a few milliseconds per call, a transfer received several times at once, or received and cancelled at
// the same moment, ends exactly once: the units arrive once, or go back once, never both and never twice.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow, is2xx } = require('./_svc.js');

test('simultaneous receipts credit the destination once', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4 }));
    assert.strictEqual(sent.status, 201, sent.text);
    const answers = await Promise.all(Array.from({ length: 5 }, () => api.receive('paul', sent.json.id)));
    assert.strictEqual(answers.filter(is2xx).length, 1, `answers ${answers.map((r) => r.status).join(', ')}`);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 4, 'the destination was credited more than once');
  }, { wrapStore: (store) => slow(store) });
});

test('receive and cancel at the same moment: one of them', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4 }));
    const [got, back] = await Promise.all([api.receive('paul', sent.json.id), api.cancel('sam', sent.json.id)]);
    assert.strictEqual([got, back].filter(is2xx).length, 1, `receive ${got.status}, cancel ${back.status}`);
    const total = (await stock('wh_berlin', 'MUG')) + (await stock('wh_munich', 'MUG'));
    assert.strictEqual(total, 10, `berlin + munich is ${total}, not 10`);
  }, { wrapStore: (store) => slow(store) });
});
