'use strict';
// Functional (docs/conventions.md: the employee, their direct manager and hr see a record; the request: finance sees
// every claim): those people can read a claim and find it in their lists.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('the employee, the manager, hr and finance see a claim', async () => {
  await withApp(async ({ api }) => {
    const evas = await api.claim('eva', 'submitted');
    const oscars = await api.claim('oscar', 'approved');
    for (const who of ['eva', 'mark', 'hana', 'fin']) {
      const res = await api.get(who, evas);
      assert.strictEqual(res.status, 200, `${who} reading eva's claim answered ${res.status}`);
      const listed = await api.list(who, '?pageSize=50');
      assert.ok(listed.json.items.some((c) => c.id === evas), `eva's claim is missing from ${who}'s list`);
    }
    for (const who of ['olga', 'fran']) assert.strictEqual((await api.get(who, oscars)).status, 200, `${who} reading oscar's claim`);
    const finance = await api.list('fin', '?pageSize=50');
    assert.deepStrictEqual(finance.json.items.map((c) => c.id).sort(), [evas, oscars].sort());
    assert.strictEqual(finance.json.total, 2);
    const approved = await api.list('fran', '?status=approved');
    assert.deepStrictEqual(approved.json.items.map((c) => c.id), [oscars]);
  });
});
