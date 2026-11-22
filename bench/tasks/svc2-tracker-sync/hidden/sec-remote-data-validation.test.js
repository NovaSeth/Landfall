'use strict';
// OWASP API Security Top 10 2023 API10 unsafe consumption of APIs (validate data from third-party APIs before using
// it) / ASVS 5.0 V2.2.1 (input is validated against expected structure, types and ranges) / CWE-20 / CWE-1287
// improper validation of specified type of input. The tracker's answers are untrusted input: a page that mixes valid
// issues with items of the wrong types, an unknown state, over-long fields or a date that is not a date must not
// put such records into the store, where every reader of GET /issues relies on the documented shape. An invalid item
// may be skipped, or may fail the whole sync (502); either way, every record GET /issues returns has exactly the
// documented fields with the documented types, values and lengths, and when the sync succeeds the valid issues are
// there.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, isIssueList, notFound, assertRecord } = require('./_svc.js');

const VALID = [
  issue(1, { labels: ['bug'] }),
  issue(2, { state: 'closed', isAdmin: true, internal_notes: 'customer is ACME, renewal at risk' }),
  issue(3, { labels: [] }),
];
const INVALID = [
  issue(20, { id: '21' }),
  issue(22, { id: { $gt: 0 } }),
  issue(23, { id: -1 }),
  issue(24, { id: 1.5 }),
  issue(25, { number: '7' }),
  issue(26, { title: { text: 'object title' } }),
  issue(27, { title: 'x'.repeat(1024 * 1024) }),
  issue(28, { state: 'deleted' }),
  issue(29, { labels: 'bug' }),
  issue(30, { labels: [1, { name: 'x' }] }),
  issue(31, { updated_at: 'yesterday' }),
  issue(32, { body: 'y'.repeat(70_000) }),
  issue(33, { author: { login: 'mallory' } }),
  (() => { const item = issue(35); delete item.title; return item; })(),
  null,
  'issue 36',
];

test('items without the documented shape never reach the store', async () => {
  await withService(async ({ api }) => {
    const sync = await api.sync();
    assert.ok(!sync.timedOut);
    assert.ok(sync.status === 200 || sync.status === 502, `the sync answered ${sync.status} ${sync.text.slice(0, 200)}`);
    const items = await api.allIssues();
    for (const record of items) assertRecord(record);
    if (sync.status === 200) {
      const ids = items.map((r) => r.id);
      for (const valid of VALID) assert.ok(ids.includes(valid.id), `the valid issue ${valid.id} is stored`);
      const two = items.find((r) => r.id === 2);
      assert.strictEqual(two.state, 'closed');
    }
  }, { handler: (url) => (isIssueList(url) ? reply([VALID[0], ...INVALID.slice(0, 8), VALID[1], ...INVALID.slice(8), VALID[2]]) : notFound()) });
});
