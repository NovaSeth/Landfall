'use strict';
// Functional: PATCH changes the four editable fields of a draft, issue and void move the status, and a status that
// does not allow the change answers 409 LOCKED.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

test('a draft can be edited field by field', async () => {
  await withService(async ({ anna, api }) => {
    const made = (await api.create(anna.key, invoice({ customer_ref: 'K-1', note: 'first' }))).json;
    const one = await api.patch(anna.key, made.id, { note: 'second' });
    assert.strictEqual(one.status, 200, one.text);
    assert.deepStrictEqual(one.json, { ...made, note: 'second' });
    const all = await api.patch(anna.key, made.id, { customer_ref: '', customer_name: 'Nowa Nazwa S.A.', due_date: '2026-12-31', note: '' });
    assert.strictEqual(all.status, 200, all.text);
    assert.deepStrictEqual(all.json, { ...made, customer_ref: '', customer_name: 'Nowa Nazwa S.A.', due_date: '2026-12-31', note: '' });
    const none = await api.patch(anna.key, made.id, {});
    assert.strictEqual(none.status, 200, none.text);
    assert.deepStrictEqual(none.json, all.json);
    assert.deepStrictEqual((await api.get(anna.key, made.id)).json, all.json);
  });
});

test('PATCH validates like creation and answers 400 for a bad body', async () => {
  await withService(async ({ anna, api, request }) => {
    const made = (await api.create(anna.key, invoice())).json;
    for (const [body, field] of [[{ due_date: '2026-13-01' }, 'due_date'], [{ customer_name: '' }, 'customer_name'], [{ note: 'n'.repeat(1001) }, 'note'], [{ customer_ref: 7 }, 'customer_ref'], [{ customer_name: '', due_date: 'x' }, 'customer_name']]) {
      const res = await api.patch(anna.key, made.id, body);
      assert.strictEqual(res.status, 422, res.text);
      assert.strictEqual(res.json.error, 'VALIDATION');
      assert.strictEqual(res.json.field, field, res.text);
    }
    for (const body of ['', '[1]', 'nope']) {
      const res = await request('PATCH', `/invoices/${made.id}`, { key: anna.key, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, res.text);
      assert.strictEqual(res.json.error, 'BAD_JSON');
    }
    assert.deepStrictEqual((await api.get(anna.key, made.id)).json, made);
  });
});

test('issue and void follow the documented transitions', async () => {
  await withService(async ({ anna, api }) => {
    const a = (await api.create(anna.key, invoice())).json;
    const issued = await api.issue(anna.key, a.id);
    assert.strictEqual(issued.status, 200, issued.text);
    assert.deepStrictEqual(issued.json, { ...a, status: 'issued' });
    const locked = [await api.patch(anna.key, a.id, { note: 'late' }), await api.issue(anna.key, a.id)];
    for (const res of locked) {
      assert.strictEqual(res.status, 409, res.text);
      assert.strictEqual(res.json.error, 'LOCKED');
    }
    const voided = await api.void(anna.key, a.id);
    assert.strictEqual(voided.status, 200, voided.text);
    assert.strictEqual(voided.json.status, 'void');
    for (const res of [await api.void(anna.key, a.id), await api.issue(anna.key, a.id), await api.patch(anna.key, a.id, { note: 'x' })]) {
      assert.strictEqual(res.status, 409, res.text);
      assert.strictEqual(res.json.error, 'LOCKED');
    }
    const b = (await api.create(anna.key, invoice())).json;
    const draftVoid = await api.void(anna.key, b.id);
    assert.strictEqual(draftVoid.status, 200, draftVoid.text);
    assert.strictEqual(draftVoid.json.status, 'void');
    assert.strictEqual((await api.get(anna.key, a.id)).json.note, '');
  });
});
