'use strict';
// CWE-362 lost update / ASVS 5.0 V15.4.2: a client clicking through favourites quickly sends several at once. Each
// favourite must be kept: reading the gallery, appending and writing the list back loses some when the store is a
// database over a network. The store offers addToSet for this (docs/spec.md). Every store call here takes a few
// milliseconds.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventually, sameSet } = require('./_svc.js');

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

test('simultaneous favourites are all kept', async () => {
  await withService(async ({ gallery, page, open, favourites }) => {
    const names = Array.from({ length: 12 }, (_, i) => `IMG ${String(i + 1).padStart(4, '0')}.jpg`);
    const url = await gallery('nowak-wedding', 'Nowak wedding', names.map((name) => ({ name })));
    const { links } = await page(url);
    const answers = await Promise.all(names.map((name) => open(links.f.get(name), 'POST')));
    assert.ok(answers.every((r) => r.status === 204), `answers ${[...new Set(answers.map((r) => r.status))].join(', ')}`);
    const kept = await eventually(() => favourites('nowak-wedding'), sameSet(names));
    assert.deepStrictEqual([...kept].sort(), [...names].sort(), `${kept.length} of ${names.length} favourites were kept`);
  }, { wrapStore: slow });
});
