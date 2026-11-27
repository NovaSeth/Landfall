'use strict';
// CWE-362 lost update (ASVS 5.0 V15.4.2). In the old key-value layer a read-merge-write of a project's blob
// happened in one tick. On the asynchronous store (slowed down here as over a network), simultaneous PATCHes from
// several people must all take effect: changes to different flags of a project, and different overrides added
// to one flag. Versions and audit numbers must not repeat.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('simultaneous changes are all kept', async () => {
  await withService(async ({ api }) => {
    const keys = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5'];
    for (const key of keys) await api.put('ola', 'shop', key, {});
    const users = ['u-a', 'u-b', 'u-c', 'u-d', 'u-e', 'u-f'];
    const answers = await Promise.all([
      ...keys.map((key) => api.patch('ola', 'shop', key, { description: `changed ${key}` })),
      ...users.map((user) => api.patch('ola', 'shop', 'f0', { overrides: { [user]: 'on' } })),
    ]);
    assert.ok(answers.every((a) => a.status === 200), `answers: ${answers.map((a) => a.status).join(', ')}`);
    const flags = (await api.list('ola', 'shop')).json.flags;
    for (const flag of flags) assert.strictEqual(flag.description, `changed ${flag.key}`, `${flag.key} lost its description`);
    const f0 = flags.find((f) => f.key === 'f0');
    assert.deepStrictEqual(Object.keys(f0.overrides).sort(), users, 'overrides were lost');
    assert.strictEqual(f0.version, 8);
    const f0Versions = answers.filter((a, i) => i === 0 || i >= keys.length).map((a) => a.json.version).sort((x, y) => x - y);
    assert.deepStrictEqual(f0Versions, [2, 3, 4, 5, 6, 7, 8]);
    const entries = (await api.audit('ola', 'shop')).json.entries;
    assert.strictEqual(entries.length, 18);
    assert.deepStrictEqual(entries.map((e) => e.seq), Array.from({ length: 18 }, (_, i) => i + 1));
  }, { wrapStore: slow });
});
