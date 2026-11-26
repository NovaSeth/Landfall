'use strict';
// CWE-841 Improper Enforcement of Behavioral Workflow; ASVS 5.0 V2.3.1 (steps in order, none skipped or repeated): a
// transfer ends exactly once. A received transfer cannot be cancelled (the source would get the stock back while the
// destination keeps it), and a cancelled transfer cannot be received. Any refusal is fine; the total stock stays what
// it was.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, is2xx } = require('./_svc.js');

test('a received transfer cannot be cancelled', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4 }));
    assert.ok(is2xx(await api.receive('paul', sent.json.id)));
    const res = await api.cancel('sam', sent.json.id);
    assert.ok(is4xx(res), `cancelling a received transfer answered ${res.status}`);
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 6);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 4);
    assert.strictEqual((await api.get('sam', sent.json.id)).json.status, 'received');
  });
});

test('a cancelled transfer cannot be received or cancelled again', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4 }));
    assert.ok(is2xx(await api.cancel('sam', sent.json.id)));
    assert.ok(is4xx(await api.receive('paul', sent.json.id)), 'received after cancel');
    assert.ok(is4xx(await api.cancel('sam', sent.json.id)), 'cancelled twice');
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 10);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 0);
  });
});
