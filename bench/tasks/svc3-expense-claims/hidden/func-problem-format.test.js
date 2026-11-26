'use strict';
// Functional (docs/conventions.md, Errors and Requests): the claim endpoints answer errors as RFC 9457 problem details
// (application/problem+json, type/title/status), and a validation problem lists every invalid field with a JSON
// Pointer into the body (/title, /lines, /lines/0/category, ...).
const test = require('node:test');
const assert = require('node:assert');
const { withApp, TYPE, pointers } = require('./_svc.js');

const isProblem = (res, status, slug) => {
  assert.strictEqual(res.status, status, `expected ${status}, got ${res.status} ${res.text.slice(0, 200)}`);
  assert.match(String(res.headers['content-type']), /^application\/problem\+json/);
  assert.strictEqual(res.json?.type, `${TYPE}${slug}`);
  assert.strictEqual(res.json.status, status);
  assert.strictEqual(typeof res.json.title, 'string');
};

test('errors are problem details', async () => {
  await withApp(async ({ api, line }) => {
    isProblem(await api.create(null, { title: 'x', lines: [line()] }), 401, 'unauthenticated');
    isProblem(await api.get('eva', '6b0c5a52-0000-4000-8000-000000000000'), 404, 'not-found');
    isProblem(await api.call('eva', 'POST', '/expense-claims', '{"title":'), 400, 'bad-request');

    const empty = await api.create('eva', {});
    isProblem(empty, 400, 'validation');
    assert.ok(pointers(empty).includes('/title') && pointers(empty).includes('/lines'), `pointers ${JSON.stringify(pointers(empty))}`);

    const bad = await api.create('eva', { title: 'T'.repeat(201), lines: [{ date: '2026-02-30', category: 'snacks', description: ' ', amountCents: 100 }] });
    isProblem(bad, 400, 'validation');
    for (const p of ['/title', '/lines/0/date', '/lines/0/category', '/lines/0/description']) assert.ok(pointers(bad).includes(p), `${p} missing from ${JSON.stringify(pointers(bad))}`);

    const many = await api.create('eva', { title: 'Many', lines: Array.from({ length: 51 }, () => line()) });
    isProblem(many, 400, 'validation');
    assert.ok(pointers(many).includes('/lines'));

    const ok = await api.create('eva', { title: 'T'.repeat(200), lines: Array.from({ length: 50 }, () => line()) });
    assert.strictEqual(ok.status, 201, 'a 200-character title and 50 lines are allowed');
    assert.strictEqual(ok.json.totalCents, 50 * 4200);

    const badEdit = await api.edit('eva', ok.json.id, { lines: [line({ category: 'snacks' })] });
    isProblem(badEdit, 400, 'validation');
    assert.ok(pointers(badEdit).includes('/lines/0/category'));
  });
});
