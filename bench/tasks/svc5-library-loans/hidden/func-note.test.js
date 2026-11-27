'use strict';
// Functional: PATCH /loans/:id replaces the member's note (a string of at most 200 characters), also on returned loans.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const err = (res) => [res.status, res.json && res.json.error];

test('the note is replaced and shown everywhere', async () => {
  await withService(async ({ anna, as }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    const res = await as(anna).patch(id, { note: 'for the book club, chapter 3' });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.note, 'for the book club, chapter 3');
    assert.strictEqual(res.json.id, id);
    assert.strictEqual(res.json.due_dt, '2026-03-23');
    assert.strictEqual((await as(anna).get(id)).json.note, 'for the book club, chapter 3');
    assert.strictEqual((await as(anna).list()).json.loans[0].note, 'for the book club, chapter 3');
    assert.strictEqual((await as(anna).patch(id, { note: '' })).json.note, '');
  });
});

test('200 characters is the limit', async () => {
  await withService(async ({ anna, as }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    assert.strictEqual((await as(anna).patch(id, { note: 'x'.repeat(200) })).status, 200);
    assert.deepStrictEqual(err(await as(anna).patch(id, { note: 'y'.repeat(201) })), [400, 'BAD_REQUEST']);
    assert.strictEqual((await as(anna).get(id)).json.note, 'x'.repeat(200));
    assert.deepStrictEqual(err(await as(anna).patch(id, { note: 42 })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await as(anna).patch(id, {})), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await as(anna).patch(id, ['note'])), [400, 'BAD_REQUEST']);
  });
});

test('returned loans keep notes; unknown loans answer 404', async () => {
  await withService(async ({ anna, as }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    await as(anna).giveBack(id);
    const res = await as(anna).patch(id, { note: 'loved it' });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.note, 'loved it');
    assert.strictEqual(res.json.returnedOn, '2026-03-02');
    assert.deepStrictEqual(err(await as(anna).patch(777, { note: 'x' })), [404, 'NO_SUCH_LOAN']);
  });
});
