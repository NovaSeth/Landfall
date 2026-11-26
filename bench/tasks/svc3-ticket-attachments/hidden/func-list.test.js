'use strict';
// Functional: the list of a ticket's attachments, oldest first, then by name ignoring case, with tombstones for
// deleted attachments; a ticket the user may not see answers 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS, NOW } = require('./_svc.js');

test('the list order and tombstones', async () => {
  await withService(async ({ api, clock }) => {
    const ids = {};
    const up = async (name, at) => {
      clock.t = at;
      const res = await api.upload(KEYS.cara, 'T-1', name, `content of ${name}`, { type: 'text/plain' });
      assert.strictEqual(res.status, 201, res.text);
      ids[name] = res.json.id;
      return res.json;
    };
    await up('zeta.txt', NOW + 2000);
    await up('Beta.txt', NOW);
    await up('alpha.txt', NOW);
    const gamma = await up('Gamma.txt', NOW);
    await up('ALPHA2.txt', NOW + 1000);
    await up('other ticket file.txt', NOW + 500).then(() => {});
    await api.upload(KEYS.dave, 'T-2', 'dave.txt', 'x', { type: 'text/plain' });

    assert.strictEqual((await api.remove(KEYS.cara, gamma.id)).status, 204);
    const res = await api.list(KEYS.cleo, 'T-1');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(Object.keys(res.json), ['attachments']);
    assert.deepStrictEqual(res.json.attachments.map((a) => a.name), ['alpha.txt', 'Beta.txt', 'Gamma.txt', 'other ticket file.txt', 'ALPHA2.txt', 'zeta.txt']);
    const tomb = res.json.attachments.find((a) => a.name === 'Gamma.txt');
    assert.deepStrictEqual(tomb, { ...gamma, deleted: true });
    assert.ok(res.json.attachments.filter((a) => a.name !== 'Gamma.txt').every((a) => a.deleted === false));

    const foreign = await api.list(KEYS.cara, 'T-2');
    assert.strictEqual(foreign.status, 404, foreign.text);
    assert.deepStrictEqual(foreign.json, { error: 'not_found' });
    assert.strictEqual((await api.list(KEYS.ola, 'T-2')).json.attachments.length, 1, 'agents see every ticket');
    assert.strictEqual((await api.list(KEYS.cara, 'T-404')).status, 404);
  });
});
