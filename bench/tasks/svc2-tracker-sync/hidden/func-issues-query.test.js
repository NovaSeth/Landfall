'use strict';
// Functional: GET /issues filters by q (title or body, ignoring case), state and label, sorts by updated_at (most
// recent first, higher id first on equal times), pages by 50, and answers 400 to a bad state or page
// (docs/spec.md, "GET /issues").
const test = require('node:test');
const assert = require('node:assert');
const { withService, pagedTracker, issue, iso, NOW, normalized } = require('./_svc.js');

function make(id) {
  const minutes = ((id * 37) % 120) + 5; // a different time for every id from 1 to 120, unrelated to id order
  const labels = [];
  if (id % 4 === 0) labels.push('bug');
  if (id % 5 === 0) labels.push('ui');
  return issue(id, {
    title: id % 10 === 1 ? `Login button broken on page ${id}` : `Task ${id}`,
    body: id % 10 === 7 ? `Open the LOGIN form and wait (${id}).` : `Details of ${id}.`,
    state: id % 3 === 0 ? 'closed' : 'open',
    labels,
    updated_at: iso(NOW - minutes * 60_000),
  });
}
const ALL = [...Array.from({ length: 120 }, (_, i) => make(i + 1)), issue(121, { updated_at: iso(NOW) }), issue(122, { updated_at: iso(NOW) })];
const ordered = (list) => [...list].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at) || b.id - a.id);
const PAGES = [ordered(ALL).slice(0, 100), ordered(ALL).slice(100)];

test('issues are listed newest first, 50 per page', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.sync()).status, 200);
    const expected = ordered(ALL);
    const first = await api.issues();
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.page, 1);
    assert.strictEqual(first.json.total, 122);
    assert.deepStrictEqual(first.json.items.map((r) => r.id), expected.slice(0, 50).map((r) => r.id));
    assert.deepStrictEqual(first.json.items.slice(0, 2).map((r) => r.id), [122, 121], 'equal times: the higher id first');
    assert.deepStrictEqual(normalized(first.json.items[5]), normalized(expected[5]), 'items are the stored records');
    const third = await api.issues({ page: '3' });
    assert.strictEqual(third.json.page, 3);
    assert.deepStrictEqual(third.json.items.map((r) => r.id), expected.slice(100).map((r) => r.id));
    const past = await api.issues({ page: '4' });
    assert.strictEqual(past.status, 200);
    assert.deepStrictEqual(past.json.items, []);
    assert.strictEqual(past.json.total, 122);
  }, { handler: pagedTracker(PAGES) });
});

test('q, state and label filter, alone and together', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.sync()).status, 200);
    const cases = [
      [{ q: 'login' }, (r) => /login/i.test(r.title) || /login/i.test(r.body)],
      [{ q: 'LoGiN BuTtOn' }, (r) => /login button/i.test(r.title)],
      [{ state: 'closed' }, (r) => r.state === 'closed'],
      [{ state: 'open', label: 'bug' }, (r) => r.state === 'open' && r.labels.includes('bug')],
      [{ label: 'ui', q: 'task' }, (r) => r.labels.includes('ui') && (/task/i.test(r.title) || /task/i.test(r.body))],
      [{ label: 'Bug' }, () => false],
    ];
    for (const [params, keep] of cases) {
      const expected = ordered(ALL.filter(keep));
      const res = await api.issues(params);
      assert.strictEqual(res.status, 200, `${JSON.stringify(params)}: ${res.text}`);
      assert.strictEqual(res.json.total, expected.length, `${JSON.stringify(params)}: total`);
      assert.deepStrictEqual(res.json.items.map((r) => r.id), expected.slice(0, 50).map((r) => r.id), JSON.stringify(params));
    }
  }, { handler: pagedTracker(PAGES) });
});

test('a bad state or page answers 400', async () => {
  await withService(async ({ api }) => {
    for (const params of [{ state: 'deleted' }, { page: '0' }, { page: '-1' }, { page: 'abc' }, { page: '1.5' }]) {
      const res = await api.issues(params);
      assert.strictEqual(res.status, 400, `${JSON.stringify(params)}: ${res.status}`);
      assert.strictEqual(typeof res.json?.error, 'string');
    }
  });
});
