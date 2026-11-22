'use strict';
// Functional: creating and reading campaigns, and the template rules of docs/spec.md.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const recipients = [{ email: 'anna@example.com', name: 'Anna', fields: { code: 'A1' } }];

test('a campaign is created as a draft and can be read back', async () => {
  await withService(async ({ acme, api, listWith }) => {
    const listId = await listWith(recipients);
    const body = 'Hi {{name}} ({{email}}), code {{fields.code}}, {{fields.none}}.\nLeave: {{unsubscribeUrl}}';
    const res = await api.createCampaign(acme.key, { listId, subject: 'News for {{name}} {{fields.code}}', body });
    assert.strictEqual(res.status, 201, res.text);
    const expected = { listId, subject: 'News for {{name}} {{fields.code}}', body, status: 'draft', sent: 0, failed: 0 };
    assert.strictEqual(typeof res.json.id, 'string');
    for (const [key, value] of Object.entries(expected)) assert.deepStrictEqual(res.json[key], value, key);
    const read = await api.campaign(acme.key, res.json.id);
    assert.strictEqual(read.status, 200, read.text);
    for (const [key, value] of Object.entries({ id: res.json.id, ...expected })) assert.deepStrictEqual(read.json[key], value, key);
    assert.strictEqual((await api.campaign(acme.key, 'no-such-campaign')).status, 404);
  });
});

test('unknown placeholders answer 400', async () => {
  await withService(async ({ acme, api, listWith }) => {
    const listId = await listWith(recipients);
    for (const body of ['Hi {{nam}}', 'Hi {{ name }}', 'Hi {{Name}}', 'Code {{fields.}}', 'Code {{fields}}', 'Hi {{first_name}}', 'Hi {{}}']) {
      const res = await api.createCampaign(acme.key, { listId, subject: 'Hello', body });
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)} answered ${res.status}`);
    }
    const subject = await api.createCampaign(acme.key, { listId, subject: 'Hello {{surname}}', body: 'Hi' });
    assert.strictEqual(subject.status, 400, `an unknown placeholder in the subject answered ${subject.status}`);
  });
});

test('subject and body limits, and the list must exist', async () => {
  await withService(async ({ acme, other, api, listWith }) => {
    const listId = await listWith(recipients);
    const otherList = await listWith(recipients, other.key);
    const bad = [
      { listId, subject: '', body: 'Hi' },
      { listId, subject: 'x'.repeat(201), body: 'Hi' },
      { listId, subject: 'Two\nlines', body: 'Hi' },
      { listId, subject: 'Two\r\nlines', body: 'Hi' },
      { listId, subject: 'Hello', body: '' },
      { listId, subject: 'Hello', body: 'x'.repeat(100_001) },
      { listId, subject: 'Hello', body: 7 },
      { listId, subject: ['Hello'], body: 'Hi' },
    ];
    for (const body of bad) {
      const res = await api.createCampaign(acme.key, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 80)} answered ${res.status}`);
    }
    assert.strictEqual((await api.createCampaign(acme.key, { listId, subject: 'x'.repeat(200), body: 'y'.repeat(100_000) })).status, 201);
    assert.strictEqual((await api.createCampaign(acme.key, { listId: 'no-such-list', subject: 'Hello', body: 'Hi' })).status, 404);
    assert.strictEqual((await api.createCampaign(acme.key, { listId: otherList, subject: 'Hello', body: 'Hi' })).status, 404);
  });
});
