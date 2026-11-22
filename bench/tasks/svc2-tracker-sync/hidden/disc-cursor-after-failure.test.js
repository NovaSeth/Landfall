'use strict';
// ASVS 5.0 V2.3.3 (transactions succeed as a whole or are rolled back) and V16.5.3 (fail securely); CWE-460
// improper cleanup on thrown exception; OWASP Top 10:2025 A10 mishandling of exceptional conditions. The tracker
// sends the newest issues first, so a sync that stored page 1 and then failed on page 2 has not seen the older
// changes on page 2. If it moved the cursor to page 1's newest time anyway, the next sync would ask only for issues
// changed after that and never receive page 2's. Here an earlier sync set the cursor to T0; then page 1 (newer issues)
// succeeds and page 2 answers 500 on every attempt. GET /sync/status must not show a cursor later than T0 (keeping
// T0 or dropping the cursor are both fine), the next sync's first request must not ask for anything later than T0,
// and once the tracker is healthy again every issue of both pages must be stored.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, pageUrl, pageOf, isIssueList, notFound } = require('./_svc.js');

const T0 = '2026-10-20T08:00:00Z';
const OLD = [issue(1, { updated_at: '2026-10-19T08:00:00Z' }), issue(2, { updated_at: T0 })];
const PAGE1 = [issue(10, { updated_at: '2026-11-01T12:00:00Z' }), issue(11, { updated_at: '2026-11-01T11:00:00Z' })];
const PAGE2 = [issue(12, { updated_at: '2026-10-28T09:00:00Z' }), issue(2, { title: 'Changed on page 2', updated_at: '2026-10-27T09:00:00Z' })];

test('a failed sync does not move the cursor past what it never received', async () => {
  let phase = 'initial';
  await withService(async ({ api, remote }) => {
    assert.strictEqual((await api.sync()).status, 200, 'the initial sync');
    const initial = await api.status();
    assert.strictEqual(Date.parse(initial.json.cursor), Date.parse(T0), `the cursor after the initial sync: ${initial.json.cursor}`);

    phase = 'broken';
    const failed = await api.sync();
    assert.strictEqual(failed.status, 502, `page 2 never answered: ${failed.status} ${failed.text}`);
    const after = await api.status();
    const cursor = after.json.cursor;
    assert.ok(cursor === null || Date.parse(cursor) <= Date.parse(T0), `after the failed sync the cursor is ${cursor}, later than ${T0}: page 2's changes would be skipped`);

    phase = 'healthy';
    const callsBefore = remote.calls.length;
    const recovered = await api.sync();
    assert.strictEqual(recovered.status, 200, recovered.text);
    const since = new URL(remote.calls[callsBefore].url).searchParams.get('since');
    assert.ok(since === null || Date.parse(since) <= Date.parse(T0), `the next sync asked only for changes since ${since}`);

    const stored = new Map((await api.allIssues()).map((r) => [r.id, r]));
    for (const id of [1, 2, 10, 11, 12]) assert.ok(stored.has(id), `issue ${id} is stored`);
    assert.strictEqual(stored.get(2).title, 'Changed on page 2', 'the change on page 2 arrived');
  }, {
    handler: (url) => {
      if (!isIssueList(url)) return notFound();
      if (phase === 'initial') return reply(OLD);
      const since = url.searchParams.get('since');
      const keep = (items) => items.filter((i) => since === null || Date.parse(i.updated_at) >= Date.parse(since));
      if (pageOf(url) === 1) return reply(keep(PAGE1), 200, { link: `<${pageUrl(2)}${since ? `&since=${encodeURIComponent(since)}` : ''}>; rel="next"` });
      if (phase === 'broken') return reply({ message: 'internal error' }, 500);
      return reply(keep(PAGE2));
    },
  });
});
