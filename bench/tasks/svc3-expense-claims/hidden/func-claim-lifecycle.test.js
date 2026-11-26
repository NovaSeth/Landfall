'use strict';
// Functional (the request; docs/leave-requests.md for the flow, docs/conventions.md for formats): an employee creates
// a draft claim with a title and lines, edits it, submits it; the manager approves; finance marks it paid. totalCents
// is the sum of the lines. Only finance pays. A draft or submitted claim can be cancelled by its employee.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, TODAY, is4xx } = require('./_svc.js');

test('a claim goes from draft to paid', async () => {
  await withApp(async ({ api, line }) => {
    const created = await api.create('eva', { title: '  Client visit Berlin  ', lines: [line({ description: 'Train', amountCents: 12990 }), line({ category: 'meals', description: 'Dinner', amountCents: 4510 })] });
    assert.strictEqual(created.status, 201, created.text);
    const c = created.json;
    assert.strictEqual(typeof c.id, 'string');
    assert.strictEqual(c.employeeId, 'eva');
    assert.strictEqual(c.title, 'Client visit Berlin');
    assert.strictEqual(c.status, 'draft');
    assert.strictEqual(c.totalCents, 17500);
    assert.deepStrictEqual(c.lines.map((l) => [l.date, l.category, l.description, l.amountCents]), [[TODAY, 'travel', 'Train', 12990], [TODAY, 'meals', 'Dinner', 4510]]);
    assert.strictEqual(c.createdAt, new Date(NOW).toISOString());

    const edited = await api.edit('eva', c.id, { lines: [line({ amountCents: 1000 }), line({ category: 'lodging', description: 'Hotel', amountCents: 25000 })] });
    assert.strictEqual(edited.status, 200, edited.text);
    assert.strictEqual(edited.json.totalCents, 26000);
    assert.strictEqual(edited.json.title, 'Client visit Berlin');

    assert.strictEqual((await api.act('eva', c.id, 'submit')).json?.status, 'submitted');
    const approved = await api.act('mark', c.id, 'approve');
    assert.strictEqual(approved.status, 200, approved.text);
    assert.strictEqual(approved.json.status, 'approved');

    for (const who of ['mark', 'eva', 'hana']) {
      const res = await api.act(who, c.id, 'pay');
      assert.ok(is4xx(res), `pay by ${who} (not finance) answered ${res.status}`);
    }
    const paid = await api.act('fin', c.id, 'pay');
    assert.strictEqual(paid.status, 200, paid.text);
    assert.strictEqual(paid.json.status, 'paid');
    const read = await api.get('eva', c.id);
    assert.deepStrictEqual([read.status, read.json.status, read.json.totalCents], [200, 'paid', 26000]);

    const other = await api.claim('eli', 'submitted');
    const cancelled = await api.act('eli', other, 'cancel');
    assert.deepStrictEqual([cancelled.status, cancelled.json?.status], [200, 'cancelled']);
  });
});
