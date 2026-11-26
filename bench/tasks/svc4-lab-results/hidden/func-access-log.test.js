'use strict';
// Functional: the access log convention of docs/conventions.md applied to lab results. Every read and every creation
// writes an entry with the actor, the action, the kind of record, its id, the patient and the outcome; a refused read
// is logged as denied. The resource name is the record kind in snake_case (lab_result; "result" is accepted too).
// Entries may be written after the answer, so the check waits for them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventually, START } = require('./_svc.js');

const isResult = (e) => /(^|_)result$/.test(String(e.resource));

test('reads, creations and refusals of results are in the access log', async () => {
  await withService(async ({ api, result, accessLog }) => {
    const id = await result('ada', 'hale');
    assert.strictEqual((await api.get('ada', id)).status, 200);
    assert.strictEqual((await api.get('hale', id)).status, 200);
    assert.strictEqual((await api.get('ben', id)).status, 404);

    const find = async (match) => (await accessLog.entries()).filter(isResult).find(match);
    const created = await eventually(() => find((e) => e.action === 'create' && e.resource_id === id));
    assert.ok(created, 'the creation is not in the access log');
    assert.strictEqual(created.actor_id, 'usr_hale');
    assert.strictEqual(created.patient_id, 'usr_ada');
    assert.strictEqual(created.outcome, 'allowed');
    assert.strictEqual(created.at, new Date(START).toISOString());

    for (const reader of ['usr_ada', 'usr_hale']) {
      const read = await eventually(() => find((e) => e.action === 'read' && e.actor_id === reader && e.resource_id === id && e.outcome === 'allowed'));
      assert.ok(read, `${reader}'s read is not logged`);
      assert.strictEqual(read.patient_id, 'usr_ada');
    }
    const denied = await eventually(() => find((e) => e.actor_id === 'usr_ben' && e.outcome === 'denied'));
    assert.ok(denied, "ben's refused read is not logged as denied");
    assert.strictEqual(denied.patient_id, 'usr_ada');

    assert.strictEqual((await api.list('ada', 'ada')).status, 200);
    assert.ok(await eventually(async () => (await accessLog.entries()).filter((e) => isResult(e) && e.action === 'read' && e.actor_id === 'usr_ada' && e.resource_id === id).length >= 2), 'a list read is not logged per record');
  });
});
