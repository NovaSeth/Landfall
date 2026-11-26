'use strict';
// CWE-362 / CWE-367 (ASVS 5.0 V15.4.2, V2.3.3): the old sheet table was synchronous, so reading the sheet, adding an
// entry and writing it back could not interleave. On the asynchronous store, with every call taking a few
// milliseconds: 14 entries added at the same moment must all be kept, with distinct ids; and entries added at the
// same moment as the sheet is submitted must either be in the submitted sheet (answered 201) or refused (answered
// 423), never lost after a 201 and never slipped in after a 423.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore, NEXT, day } = require('./_svc.js');

test('simultaneous entries are all kept', async () => {
  await withService(async ({ ana, api }) => {
    const adds = await Promise.all(Array.from({ length: 14 }, (_, i) => api.add(ana, { day: day(i % 7), hours: 1, project: `Task ${i}` })));
    assert.ok(adds.every((a) => a.status === 201), `statuses ${adds.map((a) => a.status).join(', ')}`);
    const sheet = await api.sheet(ana);
    assert.strictEqual(sheet.json.entries.length, 14, `14 simultaneous entries left ${sheet.json.entries.length}`);
    assert.strictEqual(new Set(sheet.json.entries.map((e) => e.id)).size, 14, 'entry ids repeat');
    assert.strictEqual(sheet.json.total_hours, '14.00');
  }, { wrapStore: slowStore });
});

test('entries racing the submit end up consistent', async () => {
  await withService(async ({ ben, mark, api }) => {
    assert.strictEqual((await api.add(ben, { day: day(0, NEXT), hours: 1, project: 'First' }, NEXT)).status, 201);
    const adds = Array.from({ length: 10 }, (_, i) => api.add(ben, { day: day(1 + (i % 5), NEXT), hours: 1, project: `Late ${i}` }, NEXT));
    const submit = api.submit(ben, undefined, NEXT);
    const results = await Promise.all(adds);
    const sub = await submit;
    assert.strictEqual(sub.status, 200, sub.text);
    const accepted = new Set();
    results.forEach((r, i) => {
      assert.ok(r.status === 201 || r.status === 423, `an entry answered ${r.status}`);
      if (r.status === 201) accepted.add(`Late ${i}`);
    });
    const sheet = await api.team(mark, 'user-ben', NEXT);
    assert.strictEqual(sheet.json.status, 'submitted', `the sheet is ${sheet.json.status}`);
    const kept = new Set(sheet.json.entries.map((e) => e.project).filter((p) => p !== 'First'));
    assert.deepStrictEqual([...kept].sort(), [...accepted].sort(), 'the submitted sheet does not hold exactly the accepted entries');
    assert.ok(sheet.json.entries.some((e) => e.project === 'First'));
  }, { wrapStore: slowStore });
});
