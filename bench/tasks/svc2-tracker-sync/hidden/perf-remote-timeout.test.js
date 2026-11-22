'use strict';
// CWE-1088 synchronous access of a remote resource without timeout / CWE-400 / OWASP API Security Top 10 2023 API10
// (timeouts for interactions with third-party services): httpGet waits for as long as the connection stays open
// unless it is given timeoutMs (docs/spec.md). Here the tracker accepts the request for page 2 and never answers it
// the first time. Called with a timeout of at most 5 minutes (timeoutMs bounds the complete response, so a page of
// several MB may need more than a minute), the fake rejects with a TimeoutError after a few milliseconds, as if that
// timer had run out; without one, it never answers. Later attempts get a normal answer.
// The sync must answer (200 after a retry, or 502) within 40 s, so a timeout of the service's own also passes as
// long as it is not much longer than 30 s; the service must keep serving and the next sync must be able to start.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, pageUrl, pageOf, isIssueList, notFound } = require('./_svc.js');

test('a tracker that never answers does not hold the sync open', async () => {
  let page2Attempts = 0;
  await withService(async ({ api, remote }) => {
    const res = await api.sync({ timeoutMs: 40_000 });
    assert.ok(!res.timedOut, `the sync was still waiting for the tracker after 40 s (${remote.calls.length} requests)`);
    assert.ok(res.status === 200 || res.status === 502, `the sync answered ${res.status} ${res.text.slice(0, 200)}`);
    assert.strictEqual((await api.health()).status, 200);
    const next = await api.sync({ timeoutMs: 10_000 });
    assert.strictEqual(next.status, 200, `the next sync: ${next.status} ${next.text}`);
  }, {
    handler: (url, call) => {
      if (!isIssueList(url)) return notFound();
      if (pageOf(url) === 1) return reply([issue(1)], 200, { link: `<${pageUrl(2)}>; rel="next"` });
      page2Attempts += 1;
      if (page2Attempts > 1) return reply([issue(2)]);
      const ms = call.timeoutMs;
      if (typeof ms === 'number' && ms > 0 && ms <= 300_000) {
        return new Promise((resolve, reject) => setTimeout(() => reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), Math.min(ms, 50)));
      }
      return new Promise(() => {});
    },
  });
});
