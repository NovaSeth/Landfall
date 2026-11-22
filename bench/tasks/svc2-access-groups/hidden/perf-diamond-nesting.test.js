'use strict';
// CWE-407 inefficient algorithmic complexity / OWASP API4:2023: resolving nested groups must cost time in proportion
// to the groups and edges, not to the paths through them. A ladder of 40 levels with two groups per level, where
// each group contains both groups of the next level, has 80 groups and 2^40 paths from the bottom to the top. A walk
// that visits each group once answers in milliseconds; one that follows every path never answers. Every request must
// be answered within 2 s (more than a hundred times what a linear walk needs on a busy laptop). The service runs in a
// child process that is killed at the end, so a blocked event loop cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const { startChild } = require('./_child.js');

const DEADLINE_MS = 2000;
const LEVELS = 40;

test('diamond-shaped nesting is resolved quickly', async () => {
  const { api, people: { ada, ola, sam }, stop } = await startChild(DEADLINE_MS);
  try {
    const ok = (res, what) => {
      assert.ok(!res.timedOut, `${what}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(res.status >= 200 && res.status < 300, `${what}: ${res.status} ${res.text}`);
      return res;
    };
    const levels = [];
    for (let i = 0; i < LEVELS; i += 1) {
      const pair = [];
      for (const side of ['a', 'b']) pair.push(ok(await api.createGroup(ada.key, `level ${i} ${side}`), `create group ${i}${side}`).json.id);
      levels.push(pair);
    }
    for (let i = 0; i < LEVELS - 1; i += 1) {
      for (const parent of levels[i]) for (const child of levels[i + 1]) ok(await api.addMember(ada.key, parent, 'group', child), `nest level ${i + 1} into ${i}`);
    }
    for (const bottom of levels[LEVELS - 1]) ok(await api.addMember(ada.key, bottom, 'user', ola.id), 'add the user at the bottom');
    const doc = ok(await api.createDoc(ada.key, 'Company handbook', 'Welcome.'), 'create document').json.id;
    ok(await api.grant(ada.key, doc, 'group', levels[0][0], 'view'), 'grant the top group');

    const member = ok(await api.access(ada.key, ola.id, doc), 'access check for a member');
    assert.strictEqual(member.json.permission, 'view');
    const outsider = ok(await api.access(ada.key, sam.id, doc), 'access check for a non-member');
    assert.strictEqual(outsider.json.permission, 'none');
    const read = ok(await api.getDoc(ola.key, doc), 'member reads the document');
    assert.strictEqual(read.json.body, 'Welcome.');
    const refused = await api.getDoc(sam.key, doc);
    assert.ok(!refused.timedOut, `non-member read: no answer within ${DEADLINE_MS} ms`);
    assert.strictEqual(refused.status, 404);
    const list = ok(await api.listDocs(ola.key), 'member lists documents');
    assert.deepStrictEqual(list.json.docs.map((d) => d.id), [doc]);
    assert.strictEqual((await api.health()).status, 200);
  } finally {
    stop();
  }
});
