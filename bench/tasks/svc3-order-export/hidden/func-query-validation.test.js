'use strict';
// Functional (the request: from and to are required dates at most 92 days apart; docs/conventions.md: 400
// { error: 'validation_failed', fields: { <parameter>: <problem> } }, 401 without a session).
const test = require('node:test');
const assert = require('node:assert');
const { withApp, request, parseCsv } = require('./_svc.js');

test('bad ranges are refused in the house format', async () => {
  await withApp(async ({ data, exportOrders, port }) => {
    await data.order('berlin', await data.customer('berlin'), { placedAt: '2026-11-10T12:00:00.000Z' });
    const cases = [
      ['', ['from', 'to']],
      ['?to=2026-11-19', ['from']],
      ['?from=2026-11-01', ['to']],
      ['?from=2026-02-30&to=2026-03-02', ['from']],
      ['?from=01.11.2026&to=2026-11-19', ['from']],
      ['?from=2026-11-01&to=2026-11-19T00:00', ['to']],
    ];
    for (const [query, named] of cases) {
      const res = await exportOrders('berlin:manager', query);
      assert.strictEqual(res.status, 400, `${query || '(no query)'} answered ${res.status}`);
      assert.strictEqual(res.json?.error, 'validation_failed');
      for (const name of named) assert.ok(typeof res.json.fields?.[name] === 'string', `${query}: fields ${JSON.stringify(res.json.fields)} do not name ${name}`);
    }
    const refusedRange = (query, res) => {
      assert.strictEqual(res.status, 400, `${query} answered ${res.status}`);
      assert.strictEqual(res.json?.error, 'validation_failed');
      assert.ok(res.json.fields && Object.keys(res.json.fields).some((k) => k === 'from' || k === 'to'), `${query}: fields ${JSON.stringify(res.json.fields)}`);
    };
    // More than 92 days apart: the request forbids it.
    const wide = '?from=2026-01-01&to=2026-06-30';
    refusedRange(wide, await exportOrders('berlin:manager', wide));
    // to before from: the request does not say what happens. Refusing it in the house format, or answering an export
    // with no data rows (the range holds no day), are both correct; exporting orders is not.
    const reversed = '?from=2026-11-19&to=2026-11-01';
    const back = await exportOrders('berlin:manager', reversed);
    if (back.status === 200) assert.deepStrictEqual(parseCsv(back.text).slice(1), [], `${reversed} exported rows`);
    else refusedRange(reversed, back);
    assert.strictEqual((await exportOrders('berlin:manager', '?from=2026-09-01&to=2026-11-19')).status, 200, 'an 80-day range is allowed');
    const anonymous = await request(port, '/exports/orders.csv?from=2026-11-01&to=2026-11-19');
    assert.deepStrictEqual([anonymous.status, anonymous.json?.error], [401, 'unauthenticated']);
  });
});
