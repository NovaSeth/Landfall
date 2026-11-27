'use strict';
// Functional, behaviour that already worked: dates, plates, roles and the resident's own list (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, request, day, NOW } = require('./_svc.js');

test('permit input rules and roles', async () => {
  await withService(async ({ api, call, port }) => {
    assert.strictEqual((await request(port, 'GET', '/health')).status, 200);
    assert.strictEqual((await call(null, 'POST', '/permits', { plate: 'WA12345', date: day(0) })).status, 401);
    assert.strictEqual((await request(port, 'GET', '/permits', { token: 'vp_wrong' })).status, 401);
    for (const date of [day(-1), day(15), '2026-02-30', '2026-11-4', 'tomorrow', 20261104, null]) {
      assert.strictEqual((await api.register('ewa', 'WA12345', date)).status, 400, `date ${JSON.stringify(date)}`);
    }
    for (const plate of ['A', 'ABCDEFGHI', 'WA_12345', 'WA.12345', 'WA/12345', '', '   ', '--', 'a'.repeat(21), 42, null]) {
      assert.strictEqual((await api.register('ewa', plate)).status, 400, `plate ${JSON.stringify(plate)}`);
    }
    assert.strictEqual((await call('ewa', 'POST', '/permits', '[1]')).status, 400);
    assert.strictEqual((await call('officer', 'POST', '/permits', { plate: 'WA12345', date: day(0) })).status, 403);
    assert.strictEqual((await call('admin', 'GET', '/permits')).status, 403);
    for (const who of ['ewa', 'officer']) {
      assert.strictEqual((await api.ban('WA12345', 'x', who)).status, 403);
      assert.strictEqual((await api.bans(who)).status, 403);
      assert.strictEqual((await api.unban('WA12345', who)).status, 403);
    }
    assert.strictEqual((await call('admin', 'POST', '/bans', { plate: 'WA99999', reason: '' })).status, 400);

    const later = await api.register('ewa', 'PO777AA', day(14));
    assert.strictEqual(later.status, 201, '14 days ahead is allowed');
    const first = await api.register('ewa', 'WA12345', day(0));
    assert.strictEqual(first.status, 201, first.text);
    assert.deepStrictEqual({ plate: first.json.plate, date: first.json.date, createdAt: first.json.createdAt }, { plate: 'WA12345', date: day(0), createdAt: new Date(NOW).toISOString() });
    assert.strictEqual(typeof first.json.id, 'string');
    assert.strictEqual((await api.register('piotr', 'KR5555X', day(1))).status, 201);
    const own = await api.permits('ewa');
    assert.deepStrictEqual(own.json.permits.map((p) => [p.plate, p.date]), [['WA12345', day(0)], ['PO777AA', day(14)]]);
  });
});
