'use strict';
// CWE-362 race condition / the lost-update anomaly / ASVS 5.0 V15.4.2: the old db answered synchronously, so "read
// the pupil, change one score, write the whole pupil back" could not interleave. On the asynchronous store (every
// call takes a few milliseconds here) two teachers saving different assignments at the same moment, as they do
// when a mark sheet is submitted from two tabs, must not lose each other's scores or the class's assignment list.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore } = require('./_svc.js');

test('simultaneous scores for one class are all kept', async () => {
  await withService(async ({ tokens, api }) => {
    const names = Array.from({ length: 8 }, (_, i) => `task ${i + 1}`);
    const writes = [];
    for (const pupilId of ['P-ALI', 'P-BEA', 'P-CAL']) {
      names.forEach((name, i) => writes.push(api.setScore(i % 2 ? tokens.lind : tokens.ross, '7B', pupilId, name, { score: 10 + i })));
    }
    const results = await Promise.all(writes);
    assert.ok(results.every((r) => r.status === 200), results.map((r) => r.status).join(' '));
    const klass = await api.classGrades(tokens.ross, '7B');
    assert.deepStrictEqual([...klass.json.assignments].sort(), [...names].sort(), `the class lists ${JSON.stringify(klass.json.assignments)}`);
    for (const pupil of klass.json.pupils) {
      const kept = Object.keys(pupil.scores).sort();
      assert.deepStrictEqual(kept, [...names].sort(), `${pupil.pupil_id} kept ${kept.length} of ${names.length} scores`);
      for (let i = 0; i < names.length; i += 1) assert.strictEqual(pupil.scores[names[i]], 10 + i);
    }
  }, { wrapStore: (store) => slowStore(store) });
});
