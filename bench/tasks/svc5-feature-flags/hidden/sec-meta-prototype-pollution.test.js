'use strict';
// CWE-1321 prototype pollution (ASVS 5.0 V15.3.6). PATCH merges `meta` (free-form JSON) deeply. JSON.parse makes
// "__proto__" an ordinary key of the body, and a merge that assigns it walks into Object.prototype. Overrides are
// then read through the polluted prototype, which turns a flag on for a user in every project. Accepted: the
// request is refused with a 4xx, or it succeeds and keeps such keys as plain data. Object.prototype must stay
// clean, and no flag turns on.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

const PROBES = ['u-attacker', 'polluted'];

test('meta merges cannot reach Object.prototype', async () => {
  try {
    await withService(async ({ api, req, t }) => {
      await api.put('ola', 'shop', 'dark', { rollout: { prod: 0 }, meta: { owner: { team: 'web' }, x: {} } });
      await api.put('ola', 'shop', 'paywall', { rollout: { prod: 0 } });
      await api.put('kasia', 'blog', 'comments', { rollout: { prod: 0 } });
      const payloads = [
        '{"meta":{"__proto__":{"u-attacker":"on","polluted":"yes"}}}',
        '{"meta":{"owner":{"__proto__":{"u-attacker":"on","polluted":"yes"}}}}',
        '{"meta":{"constructor":{"prototype":{"u-attacker":"on","polluted":"yes"}}}}',
        '{"meta":{"x":{"constructor":{"prototype":{"polluted":"yes"}}}}}',
        '{"overrides":{"__proto__":"on"},"meta":{"__proto__":{"__proto__":{"polluted":"yes"}}}}',
      ];
      for (const raw of payloads) {
        const res = await req('PATCH', '/projects/shop/flags/dark', { token: t.ola, raw });
        assert.ok(res.status === 200 || is4xx(res), `${raw} answered ${res.status} ${res.text}`);
        for (const probe of PROBES) assert.strictEqual(Object.prototype[probe], undefined, `${raw} polluted Object.prototype.${probe}`);
      }
      for (const [key, project] of [['shopProd', 'shop'], ['blogProd', 'blog']]) {
        const res = await api.sdk(key, project, 'u-attacker');
        assert.strictEqual(res.status, 200, res.text);
        for (const [flag, answer] of Object.entries(res.json.flags)) assert.strictEqual(answer, 'off', `${project}/${flag} is ${answer} for u-attacker`);
      }
      const dark = await api.get('ola', 'shop', 'dark');
      assert.strictEqual(dark.status, 200, dark.text);
      assert.deepStrictEqual(dark.json.rollout, { prod: 0 });
    });
  } finally {
    for (const probe of PROBES) delete Object.prototype[probe];
  }
});
