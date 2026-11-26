'use strict';
// Same cause, not reported: the catalogue search limit (60 per client address in 60 seconds) also applies to each
// client's own address behind the balancer, and frees up once the window has passed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient } = require('./_svc.js');

test('the search limit applies per client', async () => {
  await withService(async ({ api, advance }) => {
    const busy = fromClient('198.51.100.20');
    for (let i = 0; i < 60; i += 1) {
      const res = await api.search('river', busy);
      assert.strictEqual(res.status, 200, `search ${i + 1} answered ${res.status}`);
    }
    assert.strictEqual((await api.search('river', busy)).status, 429, 'the 61st search is limited');
    const other = await api.search('river', fromClient('198.51.100.21'));
    assert.strictEqual(other.status, 200, `another client got ${other.status}`);
    assert.deepStrictEqual(other.json.items.map((i) => i.id), ['b-1002']);
    advance(60 * 1000);
    assert.strictEqual((await api.search('river', busy)).status, 200, 'the limit frees up once the searches are 60 seconds old (docs/spec.md)');
  });
});
