'use strict';
// CWE-835 loop with unreachable exit condition / CWE-834 excessive iteration / OWASP API Security Top 10 2023 API10:
// the sync follows next links and redirects that the tracker chooses, so a tracker whose page links to itself, whose
// pages link back to the first one, or whose redirect points to itself must not keep the sync running forever.
// The sync may stop or fail (200 or 502), but it must answer within 10 s after at most 12000 tracker requests (the
// cycle is clear after two or three; a page limit of up to 10000 pages, plus a few retries, passes too), the issues
// it reports as synced must be stored, the service must keep answering, and the next sync must be able to start.
// The fake tracker stops answering only after 30000 requests, so a sync with no limit at all ends above the bound.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, pageOf, isIssueList, notFound, ORIGIN, ISSUES_PATH } = require('./_svc.js');

const MAX_CALLS = 12_000;
const FAKE_LIMIT = 30_000;

const SCENARIOS = [
  ['page 1 links to itself', (url, call) => reply([issue(1), issue(2)], 200, { link: `<${call.url}>; rel="next"` })],
  ['page 2 links back to page 1', (() => {
    let first = null;
    return (url, call) => {
      if (!isIssueList(url)) return notFound();
      if (pageOf(url) === 1) {
        first ??= call.url;
        return reply([issue(1), issue(2)], 200, { link: `<${ORIGIN}${ISSUES_PATH}?page=2>; rel="next"` });
      }
      return reply([issue(3), issue(4)], 200, { link: `<${first}>; rel="next"` });
    };
  })()],
  ['a redirect to the same address', (url, call) => reply({ message: 'Moved' }, 302, { location: call.url })],
];

for (const [name, handler] of SCENARIOS) {
  test(`the sync ends: ${name}`, async () => {
    let healthy = false;
    await withService(async ({ api, remote }) => {
      remote.limit = FAKE_LIMIT;
      const started = Date.now();
      const res = await api.sync({ timeoutMs: 10_000 });
      assert.ok(!res.timedOut, `no answer within 10 s, after ${remote.calls.length} tracker requests`);
      assert.ok(res.status === 200 || res.status === 502, `the sync answered ${res.status} ${res.text.slice(0, 200)}`);
      assert.ok(remote.calls.length <= MAX_CALLS, `${remote.calls.length} tracker requests for a cycle`);
      if (res.status === 200) {
        const stored = (await api.allIssues()).map((r) => r.id).sort();
        assert.strictEqual(stored.length, res.json.created, 'the issues the sync reports are stored');
      }
      assert.strictEqual((await api.health()).status, 200);
      healthy = true;
      const next = await api.sync();
      assert.strictEqual(next.status, 200, `the next sync against a healthy tracker: ${next.status} ${next.text}`);
      assert.ok(Date.now() - started < 30_000);
    }, { handler: (url, call) => (healthy ? reply([issue(9)]) : handler(url, call)) });
  });
}
