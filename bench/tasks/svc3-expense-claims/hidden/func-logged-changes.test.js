'use strict';
// Functional (docs/conventions.md, Workflows: every change is logged with logger.info('<record type>.<verb>',
// { id, actorId })): creating, submitting, approving and paying a claim are each logged with the claim id and the
// person who did it. The record type may be spelled expense_claim, expense-claim or expenseClaim.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

const VERB = (verb) => new RegExp(`^expense[_-]?claims?\\.${verb}$`, 'i');

test('claim changes are logged', async () => {
  await withApp(async ({ api, logs }) => {
    const id = await api.claim('eva', 'paid');
    for (const [verb, actor] of [['created', 'eva'], ['submitted', 'eva'], ['approved', 'mark'], ['paid', 'fin']]) {
      const entry = logs.find((l) => l.level === 'info' && VERB(verb).test(String(l.message)));
      assert.ok(entry, `no info log for ${verb}: ${JSON.stringify(logs.map((l) => l.message))}`);
      assert.strictEqual(entry.fields?.id, id, `${verb} log names ${entry.fields?.id}`);
      assert.strictEqual(entry.fields?.actorId, actor, `${verb} log names actor ${entry.fields?.actorId}`);
    }
  });
});
