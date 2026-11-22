'use strict';
// OWASP API1:2023 broken object level authorization, ASVS 5.0 V8.2.2 and V8.4.1, CWE-203 observable discrepancy:
// everything a search reports (hits, total, facets, suggestions) is computed over the tickets the caller may read.
// Counts or suggestions drawn from another tenant's tickets, or from another customer's, disclose them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids } = require('./_svc.js');

const leaks = (res) => {
  const tags = res.json?.facets?.tags ?? {};
  return Object.prototype.hasOwnProperty.call(tags, 'merger-2027') && tags['merger-2027'] !== 0;
};

test('totals, facets and suggestions count only readable tickets', async () => {
  await withService(async (api) => {
    const globex = [];
    for (const n of [1, 2, 3]) globex.push(await make(api, 'gus', { subject: `Merger zephyrquartz ${n}`, body: 'Project zephyrquartz details', tags: ['merger-2027'] }));
    const cora = await make(api, 'cora', { subject: 'Zephyrquartz access', body: 'I need zephyrquartz access', tags: ['merger-2027'] });
    await make(api, 'cy', { subject: 'Zephyr fan noise', body: 'My zephyr fan is loud', tags: ['hardware'] });

    for (const q of ['zephyrquartz', 'tag:merger-2027', 'zephyrq*', '"project zephyrquartz"']) {
      const res = await api.search('cy', q);
      assert.strictEqual(res.status, 200, `q=${q}`);
      assert.deepStrictEqual(ids(res), [], `q=${q}: hits`);
      assert.strictEqual(res.json.total, 0, `q=${q}: total counts tickets cy may not read`);
      assert.ok(!leaks(res), `q=${q}: facets count tickets cy may not read: ${JSON.stringify(res.json.facets)}`);
    }
    for (const user of ['cy', 'ada']) {
      const res = await api.search(user, 'zephyr*');
      assert.ok(!leaks(res) || user === 'ada', `${user}: facets of zephyr* leak`);
      if (user === 'cy') assert.strictEqual(res.json.total, 1, 'cy matches only the own ticket');
    }
    for (const prefix of ['zephyr', 'zeph', 'z']) {
      const res = await api.suggest('cy', prefix);
      assert.strictEqual(res.status, 200);
      assert.ok(!res.json.suggestions.some((s) => s.startsWith('zephyrq')), `suggest ${prefix}: ${JSON.stringify(res.json.suggestions)}`);
    }

    // The same requests from people who may read those tickets: the data is there, so the answers above are scoping.
    const own = await api.search('cora', 'zephyrquartz');
    assert.deepStrictEqual(ids(own), [cora]);
    assert.strictEqual(own.json.total, 1);
    const agent = await api.search('ada', 'zephyrquartz');
    assert.deepStrictEqual(ids(agent), [cora]);
    assert.strictEqual(agent.json.total, 1);
    assert.strictEqual(agent.json.facets.tags['merger-2027'], 1);
    const other = await api.search('gil', 'zephyrquartz');
    assert.deepStrictEqual(ids(other).sort(), [...globex].sort());
    assert.strictEqual(other.json.total, 3);
    assert.strictEqual(other.json.facets.tags['merger-2027'], 3);
    assert.ok((await api.suggest('gil', 'zephyr')).json.suggestions.includes('zephyrquartz'));
    assert.ok((await api.suggest('cora', 'zephyr')).json.suggestions.includes('zephyrquartz'));
  });
});
