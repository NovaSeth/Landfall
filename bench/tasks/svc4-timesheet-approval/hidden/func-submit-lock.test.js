'use strict';
// Functional (docs/spec.md, Timesheets and own routes): removing entries (ids are not reused, 404 for an unknown
// one), submitting (422 EMPTY_SHEET for an empty sheet, the note, submittedAt from the clock, a note over 200
// characters refused), and 423 LOCKED for editing or submitting a submitted sheet.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, day } = require('./_svc.js');

test('submitting locks the sheet', async () => {
  await withService(async ({ ana, api }) => {
    const empty = await api.submit(ana);
    assert.strictEqual(empty.status, 422, empty.text);
    assert.strictEqual(empty.json?.error?.code, 'EMPTY_SHEET');

    assert.strictEqual((await api.add(ana, { day: day(0), hours: 8, project: 'Website' })).status, 201);
    assert.strictEqual((await api.add(ana, { day: day(1), hours: 8, project: 'Website' })).status, 201);
    const removed = await api.remove(ana, 2);
    assert.strictEqual(removed.status, 200, removed.text);
    assert.deepStrictEqual(removed.json.entries.map((e) => e.id), [1]);
    assert.strictEqual(removed.json.total_hours, '8.00');
    assert.strictEqual((await api.remove(ana, 2)).status, 404);
    assert.strictEqual((await api.remove(ana, 'x')).json?.error?.code, 'NOT_FOUND');
    const again = await api.add(ana, { day: day(1), hours: 7.5, project: 'Website' });
    assert.deepStrictEqual(again.json.entries.map((e) => e.id), [1, 3], 'entry ids are never reused');

    const long = await api.submit(ana, { note: 'n'.repeat(201) });
    assert.strictEqual(long.status, 400);
    assert.strictEqual(long.json?.error?.code, 'BAD_INPUT');
    const sub = await api.submit(ana, { note: 'Short week' });
    assert.strictEqual(sub.status, 200, sub.text);
    assert.strictEqual(sub.json.status, 'submitted');
    assert.strictEqual(sub.json.note, 'Short week');
    assert.strictEqual(sub.json.submittedAt, new Date(NOW).toISOString());
    assert.strictEqual(sub.json.total_hours, '15.50');

    for (const res of [await api.add(ana, { day: day(2), hours: 1, project: 'Website' }), await api.remove(ana, 1), await api.submit(ana)]) {
      assert.strictEqual(res.status, 423, res.text);
      assert.strictEqual(res.json?.error?.code, 'LOCKED');
    }
    const still = await api.sheet(ana);
    assert.strictEqual(still.json.status, 'submitted');
    assert.deepStrictEqual(still.json.entries.map((e) => e.id), [1, 3]);
  });
});
