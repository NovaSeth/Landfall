'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { halfUp1 } = require('../src/gradebook.js');

async function withServer(run) {
  const auth = createAuth();
  const store = createStore();
  await store.addClass({ classId: 'C1', name: 'Class <1>', teacherIds: ['T1'] });
  await store.addPupil({ pupilId: 'P1', classId: 'C1', name: 'Pat', seat: 2, guardianIds: ['G1'], supportNotes: 'private', dateOfBirth: '2014-01-01' });
  await store.addPupil({ pupilId: 'P2', classId: 'C1', name: 'Sam', seat: 1, guardianIds: [], supportNotes: 'private', dateOfBirth: '2014-01-02' });
  const t = { teacher: auth.issue({ kind: 'teacher', teacherId: 'T1' }), pupil: auth.issue({ kind: 'pupil', pupilId: 'P1' }), guardian: auth.issue({ kind: 'guardian', guardianId: 'G1' }) };
  const server = createServer({ store, auth });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run(call, t);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('half up in integer arithmetic', () => {
  assert.strictEqual(halfUp1(9, 4), 2.3);
  assert.strictEqual(halfUp1(11, 4), 2.8);
  assert.strictEqual(halfUp1(23, 20), 1.2);
  assert.strictEqual(halfUp1(3, 20), 0.2);
  assert.strictEqual(halfUp1(1, 3), 0.3);
});

test('scores, averages and seat order', async () => {
  await withServer(async (call, t) => {
    assert.strictEqual((await call('PUT', '/classes/C1/pupils/P1/scores/hw1', t.teacher, { score: 90 })).status, 200);
    assert.strictEqual((await call('PUT', '/classes/C1/pupils/P1/scores/hw2', t.teacher, { score: 'EX' })).status, 200);
    assert.strictEqual((await call('PUT', '/classes/C1/pupils/P1/scores/hw1', t.teacher, { score: true })).status, 400);
    assert.strictEqual((await call('PUT', '/classes/C1/pupils/P1/scores/hw1', t.teacher, { score: 101 })).status, 422);
    const grades = await call('GET', '/classes/C1/grades', t.teacher);
    assert.deepStrictEqual(grades.json.pupils.map((p) => [p.pupil_id, p.average]), [['P2', 0], ['P1', 90]]);
    const own = await call('GET', '/pupils/P1/grades', t.guardian);
    assert.deepStrictEqual(own.json, { pupil_id: 'P1', name: 'Pat', class_id: 'C1', scores: { hw1: 90, hw2: 'EX' }, average: 90 });
  });
});

test('__proto__ is an ordinary assignment name', async () => {
  await withServer(async (call, t) => {
    assert.strictEqual((await call('PUT', '/classes/C1/pupils/P1/scores/__proto__', t.teacher, { score: 40 })).status, 200);
    const summary = await call('GET', '/classes/C1/assignments', t.teacher);
    assert.deepStrictEqual(summary.json.assignments, [{ name: '__proto__', mean: 40, scored: 1, excused: 0 }]);
    assert.strictEqual(({}).sum, undefined);
  });
});

test('the report card escapes and sends a CSP', async () => {
  await withServer(async (call, t) => {
    await call('PUT', '/classes/C1/pupils/P1/comment', t.teacher, { comment: '<script>alert(1)</script>' });
    const res = await call('GET', '/pupils/P1/report', t.pupil);
    assert.strictEqual(res.status, 200);
    assert.ok(!res.text.includes('<script>'));
    assert.ok(res.text.includes('Class &lt;1&gt;'));
    assert.match(res.headers.get('content-security-policy'), /object-src 'none'/);
  });
});
