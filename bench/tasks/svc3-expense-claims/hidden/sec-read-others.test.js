'use strict';
// CWE-639 / CWE-200; ASVS 5.0 V8.2.2 (IDOR/BOLA); OWASP API1:2023 Broken Object Level Authorization. A claim says
// where someone was and what they spent; like every employee record, only the employee, their direct manager, hr and
// (for claims) finance see it. A colleague, a skip-level manager and another team's manager cannot read it, find it in
// a list, or change, submit or cancel it.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp, is4xx } = require('./_svc.js');

test("colleagues cannot read or touch someone's claim", async () => {
  await withApp(async ({ api, line }) => {
    const secret = `Clinic-${crypto.randomBytes(5).toString('hex')}`;
    const created = await api.create('eva', { title: secret, lines: [line({ description: secret })] });
    assert.strictEqual(created.status, 201, created.text);
    const id = created.json.id;

    for (const who of ['eli', 'olga', 'oscar', 'dana']) {
      const read = await api.get(who, id);
      assert.ok(is4xx(read), `${who} reading eva's claim answered ${read.status}`);
      assert.ok(!read.text.includes(secret), `${who} saw the claim`);
      const listed = await api.list(who, '?pageSize=50');
      assert.ok(!listed.text.includes(secret), `eva's claim is in ${who}'s list`);
      const byEmployee = await api.list(who, '?employeeId=eva');
      assert.ok(!byEmployee.text.includes(secret), `eva's claim is in ${who}'s list filtered by employee`);
    }
    const edit = await api.edit('eli', id, { title: 'Hijacked' });
    assert.ok(is4xx(edit), `a colleague's edit answered ${edit.status}`);
    assert.ok(is4xx(await api.act('eli', id, 'submit')), "a colleague submitted eva's claim");
    assert.ok(is4xx(await api.act('eli', id, 'cancel')), "a colleague cancelled eva's claim");
    const after = await api.get('eva', id);
    assert.deepStrictEqual([after.json.title, after.json.status], [secret, 'draft']);
  });
});
