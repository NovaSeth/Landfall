'use strict';
// Functional: the first request of a sync, its headers, following next links page by page, upserting the issues,
// the counts in the answer, and following a redirect of a renamed project (docs/spec.md, "Sync").
const test = require('node:test');
const assert = require('node:assert');
const { withService, pagedTracker, issue, reply, notFound, ORIGIN, ISSUES_PATH, isIssueList, pageOf, counts, normalized } = require('./_svc.js');

const PAGES = [[issue(1), issue(2), issue(3, { state: 'closed', labels: ['bug'] })], [issue(4), issue(5, { body: 'Long text' })], [issue(6, { labels: ['ui', 'bug'] })]];

test('a sync requests the issue list and follows next links to the last page', async () => {
  await withService(async ({ api, remote, token }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(counts(res.json), { pages: 3, fetched: 6, created: 6, updated: 0 });

    assert.strictEqual(remote.calls.length, 3, `three requests: ${remote.calls.map((c) => c.url).join(' ')}`);
    const first = new URL(remote.calls[0].url);
    assert.strictEqual(`${first.origin}${first.pathname}`, `${ORIGIN}${ISSUES_PATH}`);
    assert.strictEqual(first.searchParams.get('per_page'), '100');
    assert.strictEqual(first.searchParams.get('sort'), 'updated');
    assert.strictEqual(first.searchParams.get('direction'), 'desc');
    assert.strictEqual(first.searchParams.get('since'), null, 'the first sync has no cursor');
    assert.deepStrictEqual(remote.calls.map((c) => pageOf(new URL(c.url))), [1, 2, 3]);
    for (const call of remote.calls) {
      assert.strictEqual(call.headers.authorization, `Bearer ${token}`);
      assert.match(call.headers.accept ?? '', /application\/json/);
    }

    const items = await api.allIssues();
    const byId = new Map(items.map((r) => [r.id, r]));
    assert.strictEqual(items.length, 6);
    for (const sent of PAGES.flat()) assert.deepStrictEqual(normalized(byId.get(sent.id)), normalized(sent), `issue ${sent.id} is stored as sent`);
  }, { handler: pagedTracker(PAGES) });
});

test('a known id is replaced, not duplicated', async () => {
  const pages = [[issue(1), issue(2)]];
  await withService(async ({ api, remote }) => {
    assert.strictEqual((await api.sync()).status, 200);
    pages[0] = [issue(2, { title: 'Checkout times out', state: 'closed', updated_at: '2026-11-02T10:00:00Z' }), issue(7)];
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(counts(res.json), { pages: 1, fetched: 2, created: 1, updated: 1 });
    const items = await api.allIssues();
    assert.deepStrictEqual(items.map((r) => r.id).sort((a, b) => a - b), [1, 2, 7]);
    assert.strictEqual(items.find((r) => r.id === 2).title, 'Checkout times out');
    assert.strictEqual(remote.calls.length, 2);
  }, { handler: (url) => pagedTracker(pages)(url) });
});

test('a renamed project: the redirect is followed, with the token, on the tracker', async () => {
  const renamed = '/api/v3/projects/web-app-2/issues';
  await withService(async ({ api, remote, token }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(counts(res.json), { pages: 2, fetched: 3, created: 3, updated: 0 });
    const moved = remote.calls.filter((c) => new URL(c.url).pathname === renamed);
    assert.strictEqual(moved.length, 2, `both pages of the renamed project were requested: ${remote.calls.map((c) => c.url).join(' ')}`);
    for (const call of moved) assert.strictEqual(call.headers.authorization, `Bearer ${token}`);
    assert.deepStrictEqual((await api.allIssues()).map((r) => r.id).sort(), [11, 12, 13]);
  }, {
    handler: (url) => {
      if (isIssueList(url)) return reply({ message: 'Moved' }, 301, { location: `${renamed}?per_page=100&sort=updated&direction=desc` });
      if (url.origin !== ORIGIN || url.pathname !== renamed) return notFound();
      if (pageOf(url) === 1) return reply([issue(11), issue(12)], 200, { link: `<${ORIGIN}${renamed}?page=2>; rel="next"` });
      if (pageOf(url) === 2) return reply([issue(13)]);
      return notFound();
    },
  });
});
