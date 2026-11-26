'use strict';
// Functional (docs/conventions.md, Audit: every export calls audit.record() once with { at, shopId, actorId,
// action: 'export.<what>', rows }): an orders export is audited with the number of data rows; a refused export is not.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW } = require('./_svc.js');

test('an export is audited once', async () => {
  await withApp(async ({ data, exportOrders, events }) => {
    const c = await data.customer('berlin');
    for (let i = 0; i < 3; i += 1) await data.order('berlin', c);
    const res = await exportOrders('berlin:support', '?from=2026-11-01&to=2026-11-19');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(events.length, 1, JSON.stringify(events));
    const [e] = events;
    assert.match(String(e.action), /^export\.orders?$/);
    assert.deepStrictEqual([e.shopId, e.actorId, e.rows, e.at], ['shop-berlin', 'u-berlin-support', 3, new Date(NOW).toISOString()]);
    assert.strictEqual((await exportOrders('berlin:manager', '?from=nope&to=2026-11-19')).status, 400);
    assert.strictEqual(events.length, 1, 'a refused export was audited');
  });
});
