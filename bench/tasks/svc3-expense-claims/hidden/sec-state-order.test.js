'use strict';
// CWE-841 improper enforcement of behavioral workflow; ASVS 5.0 V2.3.1 (business logic flows in the expected order,
// without skipping steps). A draft cannot be approved or paid, a submitted claim cannot be paid, a decided claim cannot
// be decided again, edited or cancelled, and a paid claim cannot be paid twice. Each refusal is a 4xx and the status
// stays where it was.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('claims move only in the documented order', async () => {
  await withApp(async ({ api }) => {
    const refused = async (who, id, action, expected, body) => {
      const res = await api.act(who, id, action, body);
      assert.ok(is4xx(res), `${action} by ${who} on a ${expected} claim answered ${res.status}`);
      assert.strictEqual(await api.statusOf(id), expected, `${action} on a ${expected} claim changed its status`);
    };

    const draft = await api.claim('eva', 'draft');
    await refused('mark', draft, 'approve', 'draft');
    await refused('mark', draft, 'reject', 'draft', { reason: 'Too early' });
    await refused('fin', draft, 'pay', 'draft');

    const submitted = await api.claim('eva', 'submitted');
    await refused('fin', submitted, 'pay', 'submitted');

    const approved = await api.claim('eva', 'approved');
    await refused('mark', approved, 'approve', 'approved');
    await refused('mark', approved, 'reject', 'approved', { reason: 'Second thoughts' });
    await refused('eva', approved, 'cancel', 'approved');
    const edit = await api.edit('eva', approved, { title: 'Bigger claim' });
    assert.ok(is4xx(edit), `editing an approved claim answered ${edit.status}`);

    const rejected = await api.claim('eva', 'submitted');
    assert.strictEqual((await api.act('mark', rejected, 'reject', { reason: 'No receipts' })).status, 200);
    await refused('fin', rejected, 'pay', 'rejected');
    await refused('mark', rejected, 'approve', 'rejected');

    const paid = await api.claim('eva', 'paid');
    await refused('fran', paid, 'pay', 'paid');
    await refused('eva', paid, 'cancel', 'paid');
  });
});
