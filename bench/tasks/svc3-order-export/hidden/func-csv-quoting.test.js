'use strict';
// Functional (docs/api.md, Exports: RFC 4180, lib/csv.js): commas, double quotes and line breaks in names, cities
// and notes survive the round trip through a standard CSV parser unchanged, and every record has 11 fields.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, parseCsv, rowsOf } = require('./_svc.js');

test('awkward text is quoted per RFC 4180', async () => {
  await withApp(async ({ data, exportOrders }) => {
    const name = 'Doe, Jane "JD"';
    const city = 'Frankfurt, am Main';
    const note = 'Line one\r\nLine "two", still\nthree';
    const c = await data.customer('berlin', { name });
    await data.order('berlin', c, { shipping: { name, line1: 'x', city, postcode: '60311', country: 'DE' }, note });
    const res = await exportOrders('berlin:manager', '?from=2026-11-01&to=2026-11-19');
    assert.strictEqual(res.status, 200);
    let parsed;
    assert.doesNotThrow(() => { parsed = parseCsv(res.text); }, 'the export is not valid RFC 4180');
    assert.ok(parsed.every((r) => r.length === 11), `field counts ${parsed.map((r) => r.length).join(',')}`);
    const { rows } = rowsOf(res.text);
    assert.strictEqual(rows.length, 1);
    assert.deepStrictEqual([rows[0].customer_name, rows[0].ship_city, rows[0].note], [name, city, note]);
  });
});
