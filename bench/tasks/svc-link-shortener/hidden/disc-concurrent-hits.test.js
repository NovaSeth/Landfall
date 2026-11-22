'use strict';
// CWE-362 race condition (lost update): the store behaves like a database (asynchronous, returns copies), so reading
// a link, adding one to its hits and writing it back loses visits when people follow a link at the same moment. Here
// every store call takes a few milliseconds, as it would over a network; 50 simultaneous visits must count as 50.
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

test('simultaneous visits are all counted', async () => {
  await withService(async ({ anna, api }) => {
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/flash-sale', alias: 'flash' })).status, 201);
    const visits = await Promise.all(Array.from({ length: 50 }, () => api.follow('flash')));
    assert.ok(visits.every((v) => v.status === 302), `visits answered ${[...new Set(visits.map((v) => v.status))].join(', ')}`);
    const stats = await api.stats(anna.key, 'flash');
    assert.strictEqual(stats.status, 200, stats.text);
    assert.strictEqual(stats.json.hits, 50, `50 simultaneous visits were counted as ${stats.json.hits}`);
  }, { wrapStore: slow });
});
