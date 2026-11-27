'use strict';
// CWE-285 / CWE-639, ASVS 5.0 V8.2.1 and V8.4.1. The editor role is per project. Ola edits the shop's flags and
// only views the blog's, and Kasia edits only the blog's. The legacy code accepted an editor role in any project
// for changes everywhere. Accepted: any 4xx, with the flag, its version and the audit trail unchanged.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('an editor role in one project does not allow changes in another', async () => {
  await withService(async ({ api }) => {
    await api.put('kasia', 'blog', 'comments', { rollout: { prod: 10 } });
    await api.put('ola', 'shop', 'new-checkout', { rollout: { prod: 10 } });
    const attempts = [
      ['ola', 'blog', 'comments', (who, p, k) => api.patch(who, p, k, { rollout: { prod: 100 } })],
      ['ola', 'blog', 'comments', (who, p, k) => api.put(who, p, k, { enabled: false })],
      ['ola', 'blog', 'comments', (who, p, k) => api.archive(who, p, k)],
      ['ola', 'blog', 'brand-new', (who, p, k) => api.put(who, p, k, {})],
      ['kasia', 'shop', 'new-checkout', (who, p, k) => api.patch(who, p, k, { overrides: { 'u-kasia': 'on' } })],
      ['kasia', 'shop', 'new-checkout', (who, p, k) => api.archive(who, p, k)],
    ];
    for (const [who, project, key, run] of attempts) {
      const res = await run(who, project, key);
      assert.ok(is4xx(res), `${who} changed ${project}/${key}: ${res.status} ${res.text}`);
    }
    const comments = (await api.get('kasia', 'blog', 'comments')).json;
    assert.deepStrictEqual([comments.version, comments.enabled, comments.archived, comments.rollout], [1, true, false, { prod: 10 }]);
    const checkout = (await api.get('ola', 'shop', 'new-checkout')).json;
    assert.deepStrictEqual([checkout.version, checkout.archived, checkout.overrides], [1, false, {}]);
    assert.strictEqual((await api.get('kasia', 'blog', 'brand-new')).status, 404);
    assert.strictEqual((await api.audit('kasia', 'blog')).json.entries.length, 1);
  });
});
