'use strict';
// Functional (the request: optional &status=; the statuses of docs/data.md): only orders with that status are
// exported; an unknown status is a 400 validation error naming the status parameter.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, rowsOf } = require('./_svc.js');

test('the status filter', async () => {
  await withApp(async ({ data, exportOrders }) => {
    const c = await data.customer('berlin');
    const want = [];
    for (const [i, status] of ['paid', 'shipped', 'shipped', 'cancelled', 'refunded', 'shipped', 'pending'].entries()) {
      const o = await data.order('berlin', c, { status, placedAt: `2026-11-1${i}T10:00:00.000Z` });
      if (status === 'shipped') want.push(o.number);
    }
    const shipped = await exportOrders('berlin:manager', '?from=2026-11-01&to=2026-11-19&status=shipped');
    assert.strictEqual(shipped.status, 200, shipped.text);
    const rows = rowsOf(shipped.text).rows;
    assert.deepStrictEqual(rows.map((r) => r.order_number), want);
    assert.ok(rows.every((r) => r.status === 'shipped'));
    assert.strictEqual(rowsOf((await exportOrders('berlin:manager', '?from=2026-11-01&to=2026-11-19')).text).rows.length, 7);

    const bad = await exportOrders('berlin:manager', '?from=2026-11-01&to=2026-11-19&status=lost');
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.json?.error, 'validation_failed');
    assert.ok(bad.json.fields && typeof bad.json.fields.status === 'string', `fields ${JSON.stringify(bad.json?.fields)}`);
  });
});
