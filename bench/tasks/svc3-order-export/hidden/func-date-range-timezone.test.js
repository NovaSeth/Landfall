'use strict';
// Functional (the request: from/to are inclusive days in the shop's time zone; docs/conventions.md: times shown as
// YYYY-MM-DD HH:mm in the shop's time zone). New York leaves daylight saving time on 1 November 2026 at 06:00 UTC, so
// that day runs from 04:00 UTC to 05:00 UTC the next day (25 hours).
const test = require('node:test');
const assert = require('node:assert');
const { withApp, rowsOf } = require('./_svc.js');

test('days are the shop calendar days', async () => {
  await withApp(async ({ data, exportOrders }) => {
    const c = await data.customer('ny');
    const at = {};
    for (const [key, placedAt] of Object.entries({
      lastOfOctober: '2026-11-01T03:59:00.000Z', // 23:59 EDT on 31 October
      midnight: '2026-11-01T04:00:00.000Z', // 00:00 EDT on 1 November
      afterSwitch: '2026-11-01T06:30:00.000Z', // 01:30 EST
      lateEvening: '2026-11-02T04:30:00.000Z', // 23:30 EST on 1 November
      nextDay: '2026-11-02T05:00:00.000Z', // 00:00 EST on 2 November
    })) at[key] = (await data.order('ny', c, { placedAt })).number;

    const day = await exportOrders('ny:manager', '?from=2026-11-01&to=2026-11-01');
    assert.strictEqual(day.status, 200, day.text);
    const rows = rowsOf(day.text).rows;
    assert.deepStrictEqual(rows.map((r) => r.order_number), [at.midnight, at.afterSwitch, at.lateEvening]);
    assert.deepStrictEqual(rows.map((r) => r.placed_at), ['2026-11-01 00:00', '2026-11-01 01:30', '2026-11-01 23:30']);
    assert.ok(rows.every((r) => r.currency === 'USD'));

    const two = rowsOf((await exportOrders('ny:manager', '?from=2026-10-31&to=2026-11-01')).text).rows;
    assert.deepStrictEqual(two.map((r) => r.order_number), [at.lastOfOctober, at.midnight, at.afterSwitch, at.lateEvening]);
    assert.strictEqual(two[0].placed_at, '2026-10-31 23:59');
  });
});
