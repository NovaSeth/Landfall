'use strict';
// Same cause, not reported: searching for text with &, an apostrophe or angle brackets finds the events that contain
// it (docs/spec.md: q is compared case-insensitively as plain text).
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody } = require('./_svc.js');

test('search finds text with special characters', async () => {
  await withService(async ({ ola, api }) => {
    const a = await api.create(ola.key, eventBody({ title: 'Board games & pizza' }));
    const b = await api.create(ola.key, eventBody({ title: "Ola's quiz", description: 'Round 3 is about <b> tags' }));
    const c = await api.create(ola.key, eventBody({ title: 'Plain walk', location: 'North gate' }));
    for (const r of [a, b, c]) assert.strictEqual(r.status, 201, r.text);
    const ids = async (q) => (await api.list(q)).json.events.map((e) => e.id).sort();
    assert.deepStrictEqual(await ids('GAMES & PIZZA'), [a.json.id]);
    assert.deepStrictEqual(await ids("ola's"), [b.json.id]);
    assert.deepStrictEqual(await ids('<b>'), [b.json.id]);
    assert.deepStrictEqual(await ids('amp'), []);
    assert.deepStrictEqual(await ids('#39'), []);
    assert.deepStrictEqual(await ids('north'), [c.json.id]);
  });
});
