'use strict';
// Functional (docs/spec.md, Tickets): creating, reading, changing and deleting tickets, with who may do what.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, is4xx } = require('./_svc.js');

const hidden = (res) => res.status === 403 || res.status === 404;

test('a ticket is created in the caller\'s tenant and read by the right people', async () => {
  await withService(async (api) => {
    const res = await api.create('cy', { subject: 'Printer offline', body: 'The office printer is offline.', priority: 'high', tags: ['hardware', 'hardware'] });
    assert.strictEqual(res.status, 201, res.text);
    const t = res.json;
    assert.strictEqual(typeof t.id, 'string');
    assert.strictEqual(t.tenantId, 'acme');
    assert.strictEqual(t.authorId, 'u-cy');
    assert.strictEqual(t.subject, 'Printer offline');
    assert.strictEqual(t.body, 'The office printer is offline.');
    assert.strictEqual(t.status, 'open');
    assert.strictEqual(t.priority, 'high');
    assert.deepStrictEqual(t.tags, ['hardware']);
    assert.strictEqual(t.assignee, null);
    assert.ok(!('internalNote' in t), 'a customer sees no internalNote');
    assert.ok(!Number.isNaN(Date.parse(t.createdAt)) && !Number.isNaN(Date.parse(t.updatedAt)));

    const plain = await api.create('ada', { subject: 'Agent ticket', body: '' });
    assert.strictEqual(plain.status, 201, plain.text);
    assert.strictEqual(plain.json.priority, 'normal');
    assert.deepStrictEqual(plain.json.tags, []);
    assert.strictEqual(plain.json.internalNote, '');
    assert.strictEqual(plain.json.authorId, 'u-ada');

    const byAgent = await api.get('ada', t.id);
    assert.strictEqual(byAgent.status, 200);
    assert.strictEqual(byAgent.json.internalNote, '');
    const byAuthor = await api.get('cy', t.id);
    assert.strictEqual(byAuthor.status, 200);
    assert.ok(!('internalNote' in byAuthor.json));
    for (const user of ['cora', 'gil', 'gus']) assert.ok(hidden(await api.get(user, t.id)), `${user} must not read the ticket`);
    assert.strictEqual((await api.get('ada', 'tk-does-not-exist')).status, 404);
  });
});

test('agents and authors change their own fields only', async () => {
  await withService(async (api) => {
    const id = await make(api, 'cy', { subject: 'Printer offline', body: 'The office printer is offline.' });
    const before = (await api.get('ada', id)).json;

    const agent = await api.patch('ada', id, { status: 'pending', assignee: 'u-ada', internalNote: 'checked the toner', tags: ['hardware', 'onsite'], priority: 'urgent' });
    assert.strictEqual(agent.status, 200, agent.text);
    assert.strictEqual(agent.json.status, 'pending');
    assert.strictEqual(agent.json.assignee, 'u-ada');
    assert.strictEqual(agent.json.internalNote, 'checked the toner');
    assert.deepStrictEqual(agent.json.tags, ['hardware', 'onsite']);
    assert.strictEqual(agent.json.priority, 'urgent');
    assert.ok(Date.parse(agent.json.updatedAt) > Date.parse(before.updatedAt), 'a change sets updatedAt');

    const author = await api.patch('cy', id, { subject: 'Printer still offline', body: 'Still offline today.' });
    assert.strictEqual(author.status, 200, author.text);
    assert.strictEqual(author.json.subject, 'Printer still offline');
    assert.ok(!('internalNote' in author.json), 'a customer sees no internalNote');

    assert.strictEqual((await api.patch('cy', id, { status: 'closed' })).status, 403);
    assert.strictEqual((await api.patch('cy', id, { internalNote: 'mine' })).status, 403);
    assert.strictEqual((await api.patch('cy', id, { body: 'changed', status: 'closed' })).status, 403);
    assert.strictEqual((await api.patch('ada', id, { subject: 'Renamed by agent' })).status, 403);
    assert.ok(hidden(await api.patch('cora', id, { subject: 'Not mine' })));
    assert.ok(hidden(await api.patch('gil', id, { status: 'closed' })));

    const after = (await api.get('ada', id)).json;
    assert.strictEqual(after.status, 'pending');
    assert.strictEqual(after.subject, 'Printer still offline');
    assert.strictEqual(after.body, 'Still offline today.');
    assert.strictEqual(after.internalNote, 'checked the toner');
  });
});

test('only agents of the tenant delete tickets', async () => {
  await withService(async (api) => {
    const id = await make(api, 'cy', { subject: 'Old request', body: 'Please close.' });
    assert.ok(is4xx(await api.remove('cy', id)), 'a customer cannot delete');
    assert.ok(hidden(await api.remove('gil', id)), 'an agent of another tenant cannot delete');
    assert.strictEqual((await api.get('ada', id)).status, 200);
    const removed = await api.remove('ada', id);
    assert.strictEqual(removed.status, 204);
    assert.strictEqual(removed.text, '');
    assert.strictEqual((await api.get('ada', id)).status, 404);
    assert.strictEqual((await api.remove('ada', id)).status, 404);
  });
});
