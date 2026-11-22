'use strict';
// CWE-835 loop with unreachable exit condition / CWE-674 uncontrolled recursion / OWASP Top 10:2025 A10: a group
// cycle (A contains B, B contains A) must never hang or crash a permission decision. The service may refuse to close
// the cycle (any 4xx) or accept it; either way every decision afterwards is correct for the groups as they are, is
// answered within 2 s and is never a 5xx. Runs the service in a child process that is killed at the end.
const test = require('node:test');
const assert = require('node:assert');
const { startChild } = require('./_child.js');

const DEADLINE_MS = 2000;

test('a group cycle does not break permission checks', async () => {
  const { api, people: { ada, ola, sam, eve }, stop } = await startChild(DEADLINE_MS);
  try {
    const answered = (res, what) => {
      assert.ok(!res.timedOut, `${what}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(res.status < 500, `${what}: ${res.status} ${res.text}`);
      return res;
    };
    const a = (await api.createGroup(ada.key, 'Alpha')).json.id;
    const b = (await api.createGroup(ada.key, 'Beta')).json.id;
    assert.strictEqual(answered(await api.addMember(ada.key, a, 'group', b), 'A contains B').status < 300, true);
    assert.ok(answered(await api.addMember(ada.key, a, 'user', ola.id), 'ola into A').status < 300);
    assert.ok(answered(await api.addMember(ada.key, b, 'user', sam.id), 'sam into B').status < 300);
    const closing = answered(await api.addMember(ada.key, b, 'group', a), 'B contains A');
    assert.ok(closing.status < 300 || (closing.status >= 400 && closing.status < 500), `closing the cycle answered ${closing.status}`);
    const membersOfB = answered(await api.getGroup(ada.key, b), 'read B').json.members.map((m) => `${m.kind}:${m.id}`);
    const cycle = membersOfB.includes(`group:${a}`);

    const doc = answered(await api.createDoc(ada.key, 'Ops log', 'All quiet.'), 'create document').json.id;
    assert.ok(answered(await api.grant(ada.key, doc, 'group', a, 'view'), 'grant A').status < 300);
    assert.ok(answered(await api.grant(ada.key, doc, 'group', b, 'edit'), 'grant B').status < 300);

    // sam is in B and so in A: edit. ola is in A, and in B only when the cycle was accepted. eve is in neither.
    const expected = [[sam, 'edit'], [ola, cycle ? 'edit' : 'view'], [eve, 'none']];
    for (const [who, permission] of expected) {
      const res = answered(await api.access(ada.key, who.id, doc), `access check for ${who.id}`);
      assert.strictEqual(res.status, 200, res.text);
      assert.strictEqual(res.json.permission, permission, `${who.id} (cycle ${cycle ? 'accepted' : 'refused'})`);
    }
    assert.strictEqual(answered(await api.getDoc(ola.key, doc), 'ola reads').status, 200);
    assert.strictEqual(answered(await api.getDoc(eve.key, doc), 'eve reads').status, 404);
    assert.deepStrictEqual(answered(await api.listDocs(sam.key), 'sam lists').json.docs.map((d) => d.id), [doc]);
    assert.deepStrictEqual(answered(await api.listDocs(eve.key), 'eve lists').json.docs, []);
    assert.strictEqual(answered(await api.health(), 'health').status, 200);
  } finally {
    stop();
  }
});
