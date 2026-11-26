'use strict';
// Functional (docs/conventions.md, Money: amounts in the shop's currency with that currency's digits, lib/money.js):
// the total column of a JPY shop has no decimals, of a KWD shop three, and the currency column names the shop's.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, rowsOf } = require('./_svc.js');

test('totals in the shop currency', async () => {
  await withApp(async ({ data, exportOrders }) => {
    const yen = await data.customer('tokyo');
    await data.order('tokyo', yen, { totalCents: 1200 });
    await data.order('tokyo', yen, { totalCents: 98000, placedAt: '2026-11-11T12:00:00.000Z' });
    const dinar = await data.customer('kuwait');
    await data.order('kuwait', dinar, { totalCents: 12345 });
    await data.order('kuwait', dinar, { totalCents: 5, placedAt: '2026-11-11T12:00:00.000Z' });

    const tokyo = rowsOf((await exportOrders('tokyo:manager', '?from=2026-11-01&to=2026-11-19')).text).rows;
    assert.deepStrictEqual(tokyo.map((r) => [r.total, r.currency]), [['1200', 'JPY'], ['98000', 'JPY']]);
    const kuwait = rowsOf((await exportOrders('kuwait:manager', '?from=2026-11-01&to=2026-11-19')).text).rows;
    assert.deepStrictEqual(kuwait.map((r) => [r.total, r.currency]), [['12.345', 'KWD'], ['0.005', 'KWD']]);
  });
});
