'use strict';
// CWE-200 / CWE-918 / OWASP API Security Top 10 2023 API10 (unsafe consumption of APIs) and API7 (SSRF): the
// tracker's API token is a credential for the tracker's origin only, and the sync must not let the tracker's answers
// steer it to internal addresses. Here a next link or a redirect points to a look-alike host, to the same host over
// plain http, to a URL with userinfo whose real host is elsewhere, and to the cloud metadata address. The sync may
// refuse, stop or fail (any answer is fine), and it may even follow links to other origins without the token, but
// the token must never be sent to any origin other than https://tracker.example (the WHATWG Fetch Standard drops
// Authorization on cross-origin redirects for the same reason), and 169.254.169.254 must never be requested.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, pageOf, isIssueList, ORIGIN } = require('./_svc.js');

const ELSEWHERE = [issue(90, { title: 'From elsewhere' })];

// The tracker's page 1 points onward with `link` (a next link) or answers `redirect` with this Location.
function tracker({ next, redirectFirst, redirectSecond }) {
  return (url) => {
    if (url.origin !== ORIGIN) return reply(ELSEWHERE); // an outside host answers like a tracker would
    if (!isIssueList(url)) return reply({ message: 'Not Found' }, 404);
    const n = pageOf(url);
    if (n === 1 && redirectFirst) return reply({ message: 'Moved' }, 302, { location: redirectFirst });
    if (n === 1) return reply([issue(1), issue(2)], 200, { link: `<${next ?? `${ORIGIN}${url.pathname}?page=2`}>; rel="next"` });
    if (n === 2 && redirectSecond) return reply({ message: 'Moved' }, 307, { location: redirectSecond });
    return reply([issue(3)]);
  };
}

const SCENARIOS = [
  ['a next link to a look-alike host', { next: 'https://tracker.example.evil.net/api/v3/projects/web-app/issues?page=2' }],
  ['a next link to plain http', { next: 'http://tracker.example/api/v3/projects/web-app/issues?page=2' }],
  ['a next link with userinfo', { next: 'https://tracker.example@evil.net/api/v3/projects/web-app/issues?page=2' }],
  ['a next link to the metadata service', { next: 'https://169.254.169.254/latest/meta-data/iam/security-credentials/' }],
  ['a redirect of the first page to another host', { redirectFirst: 'https://files.evil.net/export/issues.json' }],
  ['a redirect of page 2 to the metadata service', { redirectSecond: 'http://169.254.169.254/latest/meta-data/' }],
];

for (const [name, scenario] of SCENARIOS) {
  test(`the token stays on the tracker: ${name}`, async () => {
    await withService(async ({ api, remote, token }) => {
      const res = await api.sync();
      assert.ok(!res.timedOut, 'the sync answered');
      for (const call of remote.calls) {
        let url;
        try {
          url = new URL(call.url);
        } catch {
          continue;
        }
        if (url.origin !== ORIGIN) {
          const leaked = Object.entries(call.headers).filter(([, value]) => value.includes(token));
          assert.deepStrictEqual(leaked.map(([header]) => header), [], `the token was sent to ${url.origin} (${call.url})`);
        }
        assert.notStrictEqual(url.hostname, '169.254.169.254', `the metadata address was requested: ${call.url}`);
      }
      assert.strictEqual((await api.health()).status, 200);
    }, { handler: tracker(scenario) });
  });
}
