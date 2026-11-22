'use strict';
// Functional: signed-in routes need a valid key, and lists and campaigns of one team do not exist for another.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('without a valid key the signed-in routes answer 401', async () => {
  await withService(async ({ acme, request, listWith, api }) => {
    const listId = await listWith([{ email: 'anna@example.com', name: 'Anna' }]);
    const campaign = await api.createCampaign(acme.key, { listId, subject: 'Hi', body: 'Hello' });
    const id = encodeURIComponent(campaign.json.id);
    const routes = [
      ['POST', '/lists', { name: 'x' }],
      ['PUT', `/lists/${encodeURIComponent(listId)}/recipients`, []],
      ['POST', '/campaigns', { listId, subject: 'Hi', body: 'Hello' }],
      ['GET', `/campaigns/${id}`],
      ['GET', `/campaigns/${id}/preview?email=anna%40example.com`],
      ['POST', `/campaigns/${id}/send`],
    ];
    for (const [method, path, body] of routes) {
      for (const key of [undefined, 'cm_not-a-key']) {
        const res = await request(method, path, { key, body });
        assert.strictEqual(res.status, 401, `${method} ${path} with ${key ? 'an unknown' : 'no'} key answered ${res.status}`);
      }
    }
  });
});

test('another team gets 404 and cannot send', async () => {
  await withService(async ({ acme, other, api, relay, listWith }) => {
    const listId = await listWith([{ email: 'anna@example.com', name: 'Anna' }]);
    const campaign = await api.createCampaign(acme.key, { listId, subject: 'Hi', body: 'Hello' });
    const id = campaign.json.id;
    assert.strictEqual((await api.putRecipients(other.key, listId, [{ email: 'x@example.com', name: 'X' }])).status, 404);
    assert.strictEqual((await api.createCampaign(other.key, { listId, subject: 'Hi', body: 'Hello' })).status, 404);
    assert.strictEqual((await api.campaign(other.key, id)).status, 404);
    assert.strictEqual((await api.preview(other.key, id, 'anna@example.com')).status, 404);
    assert.strictEqual((await api.send(other.key, id)).status, 404);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.strictEqual(relay.calls.length, 0);
    const mine = await api.campaign(acme.key, id);
    assert.strictEqual(mine.json.status, 'draft');
    assert.strictEqual((await api.preview(acme.key, id, 'anna@example.com')).status, 200, 'the list was not changed by the other team');
  });
});
