'use strict';
// Functional: the campaign page gets pledged_monthly, the exact sum of active pledges in the campaign's money format,
// and pledgers count in supporters_count (different people, donors and pledgers together). raised stays the sum of
// donations. Pledgers appear on the public supporter wall like donors: name and message.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('pledged_monthly and supporters_count', async () => {
  await withService(async ({ api, pledgeBody }) => {
    const empty = await api.campaign();
    assert.strictEqual(empty.status, 200, empty.text);
    assert.deepStrictEqual(empty.json.pledged_monthly, { value: '0.00', currency: 'EUR' });
    for (const [who, value] of [['lena', '1.10'], ['jonas', '2.20'], ['lena', '1000.05']]) {
      assert.strictEqual((await api.pledge(who, pledgeBody(who, { amount: { value, currency: 'EUR' } }))).status, 201);
    }
    const cancelled = await api.pledge('jonas', pledgeBody('jonas', { amount: { value: '50.00', currency: 'EUR' } }));
    assert.ok(is2xx(await api.cancel('jonas', cancelled.json.id)), 'cancel failed');
    assert.strictEqual((await api.donate('jonas', '20.00')).status, 201);

    const page = await api.campaign();
    assert.deepStrictEqual(page.json.pledged_monthly, { value: '1003.35', currency: 'EUR' }, 'only active pledges, summed exactly');
    assert.deepStrictEqual(page.json.raised, { value: '20.00', currency: 'EUR' }, 'raised is donations only');
    assert.strictEqual(page.json.supporters_count, 2, 'lena and jonas');

    assert.strictEqual((await api.pledge('mira', pledgeBody('mira', { amount: { value: '700', currency: 'JPY' } }), 'tokyo-2026')).status, 201);
    assert.strictEqual((await api.pledge('lena', pledgeBody('lena', { amount: { value: '1300', currency: 'JPY' } }), 'tokyo-2026')).status, 201);
    const tokyo = await api.campaign('tokyo-2026');
    assert.deepStrictEqual(tokyo.json.pledged_monthly, { value: '2000', currency: 'JPY' });
    assert.strictEqual(tokyo.json.supporters_count, 2);
  });
});

test('pledgers appear on the supporter wall', async () => {
  await withService(async ({ api, pledgeBody, advance }) => {
    assert.strictEqual((await api.donate('jonas', '20.00', { message: 'From Jonas' })).status, 201);
    advance(1000);
    assert.strictEqual((await api.pledge('lena', pledgeBody('lena', { message: 'Monthly from Lena' }))).status, 201);
    const wall = await api.wall();
    assert.strictEqual(wall.status, 200, wall.text);
    assert.strictEqual(wall.json.total, 2);
    assert.deepStrictEqual(wall.json.items.map((s) => [s.name, s.message]), [['Lena Becker', 'Monthly from Lena'], ['Jonas Weber', 'From Jonas']]);
  });
});
