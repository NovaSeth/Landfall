'use strict';
// Functional: the body rules of docs/api-conventions.md applied to POST /transfers. Malformed bodies are 400
// malformed_body; missing, mistyped and unknown fields are 400 validation_failed with every problem in details; a SKU
// outside the catalogue has issue unknown_sku; free text is at most 500 characters.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const fieldsOf = (res) => (res.json?.error?.details ?? []).map((d) => d.field);

test('malformed bodies', async () => {
  await withService(async ({ request, tokens }) => {
    for (const body of ['{', '[]', '7', 'null']) {
      const res = await request('POST', '/transfers', { token: tokens.sam, body });
      assert.strictEqual(res.status, 400, `body ${body}`);
      assert.strictEqual(res.json?.error?.code, 'malformed_body', res.text);
    }
  });
});

test('every invalid field is reported, unknown fields too', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const empty = await api.dispatch('sam', {});
    assert.strictEqual(empty.status, 400, empty.text);
    assert.strictEqual(empty.json.error.code, 'validation_failed');
    for (const field of ['from_warehouse_id', 'to_warehouse_id', 'sku', 'quantity']) assert.ok(fieldsOf(empty).includes(field), `${field} missing from ${JSON.stringify(empty.json.error.details)}`);

    const extra = await api.dispatch('sam', transfer({ status: 'received', created_by: 'usr_ines' }));
    assert.strictEqual(extra.status, 400, `unknown fields answered ${extra.status}`);
    assert.strictEqual(extra.json.error.code, 'validation_failed');
    for (const field of ['status', 'created_by']) {
      const detail = extra.json.error.details.find((d) => d.field === field);
      assert.strictEqual(detail?.issue, 'unknown', `${field}: ${JSON.stringify(extra.json.error.details)}`);
    }

    const unknownSku = await api.dispatch('sam', transfer({ sku: 'NOPE-1' }));
    assert.strictEqual(unknownSku.status, 400);
    assert.strictEqual(unknownSku.json.error.details.find((d) => d.field === 'sku')?.issue, 'unknown_sku', unknownSku.text);

    const longNote = await api.dispatch('sam', transfer({ note: 'x'.repeat(501) }));
    assert.strictEqual(longNote.status, 400);
    assert.ok(fieldsOf(longNote).includes('note'));

    const wrongTypes = await api.dispatch('sam', transfer({ sku: 42, to_warehouse_id: 'Munich' }));
    assert.strictEqual(wrongTypes.status, 400);
    assert.deepStrictEqual(fieldsOf(wrongTypes).sort(), ['sku', 'to_warehouse_id']);

    assert.strictEqual(await stock('wh_berlin', 'MUG'), 10, 'nothing moved');
    assert.strictEqual((await api.dispatch('sam', transfer({ note: 'x'.repeat(500) }))).status, 201);
  });
});
