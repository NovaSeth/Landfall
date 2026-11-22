'use strict';
// RFC 8288 section 3 (the Link field: link-values separated by commas, a <URI-Reference> and ";" parameters whose
// values are tokens or quoted strings), section 3.3 (rel holds one or more relation types separated by spaces;
// relation types are compared case-insensitively) and Appendix B.3 (parameter names are case-insensitive), with
// RFC 3986 section 5 (a relative reference is resolved against the request URL). Every scripted tracker below
// serves the same 3 pages and spells its next links in one valid way; every sync must fetch all 3 pages.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, isIssueList, notFound, pageUrl, ORIGIN, ISSUES_PATH } = require('./_svc.js');

const PAGES = [[issue(1), issue(2)], [issue(3), issue(4)], [issue(5)]];
const first = `${ORIGIN}${ISSUES_PATH}?page=1`;

// Each spelling: how page n's next link to page n + 1 is written, and how a request URL maps to a page.
const byPage = (url) => Number(url.searchParams.get('page') ?? 1);
const CURSORS = { 'a,b': 2, 'c,d': 3 };
const SPELLINGS = [
  ['quoted rel after a first link', (n) => `<${first}>; rel="first", <${pageUrl(n + 1)}>; rel="next"`, byPage],
  ['unquoted rel', (n) => `<${pageUrl(n + 1)}>; rel=next`, byPage],
  ['several relation types', (n) => `<${first}>; rel="first", <${pageUrl(n + 1)}>; rel="nofollow next"`, byPage],
  ['commas in the URI and in a quoted title, upper-case REL and NEXT', (n) => `<${ORIGIN}${ISSUES_PATH}?cursor=${n === 1 ? 'a,b' : 'c,d'}>; title="x, y"; REL="NEXT"`,
    (url) => CURSORS[url.searchParams.get('cursor')] ?? 1],
  ['a relative reference', (n) => `<${ISSUES_PATH}?page=${n + 1}>; rel="next"`, byPage],
];

for (const [name, spell, pageFor] of SPELLINGS) {
  test(`next links: ${name}`, async () => {
    const served = new Set();
    await withService(async ({ api, remote }) => {
      const res = await api.sync();
      assert.strictEqual(res.status, 200, `${res.status} ${res.text}`);
      assert.deepStrictEqual([...served].sort(), [1, 2, 3], `pages fetched: ${remote.calls.map((c) => c.url).join(' ')}`);
      assert.strictEqual(res.json.pages, 3);
      assert.deepStrictEqual((await api.allIssues()).map((r) => r.id).sort(), [1, 2, 3, 4, 5]);
    }, {
      handler: (url) => {
        if (!isIssueList(url)) return notFound();
        const n = pageFor(url);
        served.add(n);
        const last = n === PAGES.length;
        const link = last ? `<${first}>; rel="first", <${pageUrl(n - 1)}>; rel="prev"` : spell(n);
        return reply(PAGES[n - 1], 200, { link });
      },
    });
  });
}
