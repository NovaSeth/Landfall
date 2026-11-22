'use strict';
// ASVS 5.0 V1.2.9 (special characters of regular expressions are escaped), CWE-625 permissive regular expression,
// CWE-20: a query is text, never a regular expression. Characters such as . ? ( [ { + and \ are separators by the
// spec's definition of a term, so a.c is the two terms a and c and never matches abc, and any query is answered,
// never with a server error.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids } = require('./_svc.js');

test('regular expression metacharacters in a query are ordinary text', async () => {
  await withService(async (api) => {
    const abc = await make(api, 'ada', { subject: 'Error code abc', body: 'Error code abc in the export' });
    const a1c = await make(api, 'ada', { subject: 'Error code a1c', body: 'Error code a1c in the import' });
    const queries = ['a.c', 'a?c', '(', '[x', 'x\\', '+', 'a{2}', '(.*)*', 'a.c*', 'a.*', '.*', '(*', '[x*', 'x\\*', '*\\', '+*', '?*', 'a{2,}*', '(?<n>a)*', '[^z]*', ')*(', '|*', '^*$'];
    for (const q of queries) {
      const res = await api.search('ada', q);
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status}`);
      assert.ok(Array.isArray(res.json.hits), `q=${q}`);
    }
    for (const q of ['a.c', 'a?c', 'a.c*', 'a.*', '[ab]bc', 'a[0-9]c*', 'a|zzz*']) {
      const res = await api.search('ada', q);
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status}`);
      const found = ids(res);
      assert.ok(!found.includes(abc) && !found.includes(a1c), `q=${q} matched ${found.join(', ')} as a pattern`);
    }
    // The tickets are there: the plain terms and a real wildcard find them.
    assert.deepStrictEqual(ids(await api.search('ada', 'abc')), [abc]);
    assert.deepStrictEqual(ids(await api.search('ada', 'a*c')).sort(), [abc, a1c].sort());
    for (const user of ['ada', 'cy']) {
      for (const prefix of ['a.', '(', '[', '\\', '*', 'a(']) {
        const res = await api.suggest(user, prefix);
        assert.strictEqual(res.status, 200, `suggest ${prefix} answered ${res.status}`);
      }
    }
    assert.ok(!(await api.suggest('ada', 'a.')).json.suggestions.includes('abc'), 'a suggestion prefix is text');
    assert.strictEqual((await api.request('GET', '/health')).status, 200);
  });
});
