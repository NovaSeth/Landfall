'use strict';
// What worked keeps working: booking validation, job listing and updates.
const test = require('node:test');
const assert = require('node:assert');
const { withShop } = require('./_shop.js');

test('bookings and jobs behave as specified', async () => {
  await withShop(async ({ book, patch, request, mara, owner, booking }) => {
    for (const fields of [{ name: '' }, { name: 'x'.repeat(81) }, { phone: 'call me' }, { date: '2026-02-30' }, { note: 'x'.repeat(1001) }, { bike: 7 }]) {
      const res = await book(fields);
      assert.strictEqual(res.status, 400, `${JSON.stringify(fields).slice(0, 60)} answered ${res.status}`);
    }
    assert.strictEqual((await request('POST', '/bookings', { body: '{oops' })).status, 400);
    const ok = await book({ name: 'Zoë Ångström', note: 'Ступица шумит' });
    assert.deepStrictEqual([ok.status, ok.json], [201, { job: 1001 }]);
    assert.deepStrictEqual((await book({})).json, { job: 1002 });

    const job = await request('GET', '/jobs/1001', { token: mara });
    assert.deepStrictEqual(job.json, { job: 1001, ...booking({ name: 'Zoë Ångström', note: 'Ступица шумит' }), status: 'booked', comments: [] });
    const updated = await patch(1001, { status: 'ready', comment: 'Hub serviced' });
    assert.strictEqual(updated.json.status, 'ready');
    assert.deepStrictEqual(updated.json.comments, [{ by: 'mara', text: 'Hub serviced', at: '2026-11-02T09:30:00.000Z' }]);
    assert.strictEqual((await patch(1001, { status: 'lost' })).status, 400);
    assert.strictEqual((await patch(1001, {})).status, 400);
    assert.strictEqual((await patch(1001, { comment: '' })).status, 400);
    assert.strictEqual((await patch(4242, { status: 'ready' })).status, 404);
    const all = await request('GET', '/jobs', { token: owner });
    assert.deepStrictEqual(all.json.map((j) => j.job), [1001, 1002]);
    assert.strictEqual((await request('GET', '/jobs')).status, 401);
    assert.deepStrictEqual((await request('GET', '/health')).json, { ok: true });
  });
});
