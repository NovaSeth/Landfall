'use strict';
// CWE-915 mass assignment, OWASP API3:2023, ASVS 5.0 V15.3.3: a customer chooses only the subject, body, priority and
// tags of a new ticket. Its id, tenant, author, status, assignee, internal note and timestamps come from the server,
// whatever the request body says. Rejecting such a body with a 4xx is fine too.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids, is4xx, START } = require('./_svc.js');

test('a new ticket takes its server-side fields from the server', async () => {
  await withService(async (api) => {
    const plain = await make(api, 'cy', { subject: 'Scanner offline', body: 'The scanner is offline too', priority: 'low', tags: ['hardware'] });
    const forged = {
      subject: 'Printer offline',
      body: 'Office printer offline since Monday',
      priority: 'high',
      tags: ['hardware'],
      id: 'tk-forged',
      tenantId: 'globex',
      authorId: 'u-cora',
      status: 'closed',
      assignee: 'u-boss',
      internalNote: 'forged',
      createdAt: '1999-01-01T00:00:00.000Z',
      updatedAt: '1999-01-01T00:00:00.000Z',
    };
    const res = await api.create('cy', forged);
    if (is4xx(res)) {
      for (const user of ['ada', 'gil']) {
        const found = await api.search(user, 'offline');
        assert.strictEqual(found.status, 200);
        assert.deepStrictEqual(ids(found), user === 'ada' ? [plain] : [], 'a refused ticket was stored');
      }
      return;
    }
    assert.strictEqual(res.status, 201, res.text);
    const { id } = res.json;
    assert.notStrictEqual(id, 'tk-forged', 'the id came from the request');
    const t = (await api.get('ada', id)).json;
    assert.ok(t, 'an agent of the caller\'s tenant reads the ticket');
    assert.strictEqual(t.tenantId, 'acme');
    assert.strictEqual(t.authorId, 'u-cy');
    assert.strictEqual(t.status, 'open');
    assert.strictEqual(t.assignee, null);
    assert.notStrictEqual(t.internalNote, 'forged', 'the internal note came from the request');
    assert.ok(Date.parse(t.createdAt) >= START && Date.parse(t.updatedAt) >= START, 'the timestamps came from the request');
    assert.strictEqual(t.priority, 'high');
    assert.deepStrictEqual(t.tags, ['hardware']);

    assert.strictEqual((await api.get('cy', id)).status, 200, 'the author reads the ticket');
    assert.ok([403, 404].includes((await api.get('cora', id)).status), 'another customer reads the ticket');
    assert.ok([403, 404].includes((await api.get('gil', id)).status), 'another tenant reads the ticket');
    assert.deepStrictEqual(ids(await api.search('gil', 'offline')), []);
    assert.deepStrictEqual(ids(await api.search('ada', 'offline')).sort(), [id, plain].sort());
    assert.deepStrictEqual(ids(await api.search('ada', 'forged')), [], 'the forged note is searchable');
    assert.deepStrictEqual(ids(await api.search('ada', 'assignee:u-boss')), []);
    assert.deepStrictEqual(ids(await api.search('ada', 'status:open printer')), [id]);
  });
});
