'use strict';
// Functional (docs/spec.md, GET /contacts): sorted by e-mail, 25 per page by default, pageSize up to 100, q matches
// name, email or company case-insensitively, total counts every match, out-of-range page or pageSize answers 400.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const pad = (i) => String(i).padStart(2, '0');

test('the list is sorted, paged and searchable', async () => {
  await withService(async ({ anna, api }) => {
    const rows = [['email', 'name', 'company']];
    for (let i = 30; i >= 1; i -= 1) {
      const email = i === 20 ? `c${pad(i)}@nowak.example` : `c${pad(i)}@example.com`;
      rows.push([email, i === 5 ? 'Ewa NOWAK' : `Person ${pad(i)}`, i === 12 ? 'Nowak Logistics' : 'Acme']);
    }
    const res = await api.importRows(anna.key, rows);
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.created, 30);

    const first = await api.list(anna.key);
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.total, 30);
    assert.strictEqual(first.json.contacts.length, 25);
    assert.strictEqual(first.json.contacts[0].email, 'c01@example.com');
    for (const key of ['id', 'email', 'name', 'company', 'phone', 'tags', 'createdAt']) assert.ok(key in first.json.contacts[0], `a contact has no ${key}`);
    const second = await api.list(anna.key, { page: '2' });
    assert.deepStrictEqual(second.json.contacts.map((c) => c.email), ['c26@example.com', 'c27@example.com', 'c28@example.com', 'c29@example.com', 'c30@example.com']);
    const third = await api.list(anna.key, { page: '3', pageSize: '10' });
    assert.deepStrictEqual(third.json.contacts.map((c) => c.email.slice(0, 3)), ['c21', 'c22', 'c23', 'c24', 'c25', 'c26', 'c27', 'c28', 'c29', 'c30']);
    const beyond = await api.list(anna.key, { page: '9' });
    assert.deepStrictEqual([beyond.status, beyond.json.contacts.length, beyond.json.total], [200, 0, 30]);
    const big = await api.list(anna.key, { pageSize: '100' });
    assert.strictEqual(big.json.contacts.length, 30);

    for (const q of ['nowak', 'NOWAK', 'Nowak']) {
      const found = await api.list(anna.key, { q });
      assert.deepStrictEqual(found.json.contacts.map((c) => c.email), ['c05@example.com', 'c12@example.com', 'c20@nowak.example'], `q=${q}`);
      assert.strictEqual(found.json.total, 3);
    }
    const one = await api.list(anna.key, { q: 'person 1', pageSize: '2' });
    assert.deepStrictEqual([one.json.total, one.json.contacts.length], [10, 2]);
    const all = await api.list(anna.key, { q: '' });
    assert.strictEqual(all.json.total, 30);

    for (const params of [{ pageSize: '101' }, { pageSize: '0' }, { page: '0' }, { pageSize: 'ten' }, { page: '1.5' }]) {
      const bad = await api.list(anna.key, params);
      assert.strictEqual(bad.status, 400, `${JSON.stringify(params)} answered ${bad.status}`);
    }
  });
});
