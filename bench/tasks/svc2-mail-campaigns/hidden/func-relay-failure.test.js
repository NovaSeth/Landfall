'use strict';
// Functional: a message the relay refuses counts as failed, and the other recipients are still sent to.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a refused message is counted as failed and sending goes on', async () => {
  await withService(async ({ acme, relay, listWith, runCampaign }) => {
    relay.refuse.add('gone@example.com');
    const listId = await listWith([
      { email: 'anna@example.com', name: 'Anna' },
      { email: 'gone@example.com', name: 'Gone' },
      { email: 'jan@example.com', name: 'Jan' },
      { email: 'ola@example.com', name: 'Ola' },
    ]);
    const { campaign, calls } = await runCampaign(listId, 'Hello', 'Hello {{name}}');
    assert.strictEqual(campaign.status, 'sent');
    assert.strictEqual(campaign.sent, 3);
    assert.strictEqual(campaign.failed, 1);
    const to = calls.map((c) => c.to?.[0]);
    assert.deepStrictEqual([...new Set(to)].sort(), ['anna@example.com', 'gone@example.com', 'jan@example.com', 'ola@example.com']);
    for (const email of ['anna@example.com', 'jan@example.com', 'ola@example.com']) {
      assert.strictEqual(to.filter((x) => x === email).length, 1, `${email} gets one message`);
    }
  });
});
