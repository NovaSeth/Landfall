'use strict';
// Functional (docs/spec.md, GET /me and Projects): create, list (oldest first), read, update and delete one's own
// projects; someone else's project is 404; field validation; the signed-in user from /me. Times are compared as
// instants, so any ISO 8601 form (with or without milliseconds) passes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START, ALL } = require('./_svc.js');

test('projects belong to their owner', async () => {
  await withService(async ({ api, clock }) => {
    const anna = (await api.session('anna')).access_token;
    const jan = (await api.session('jan')).access_token;

    const me = await api.me(anna);
    assert.strictEqual(me.status, 200, me.text);
    assert.strictEqual(me.json.id, 'user-anna');
    assert.strictEqual(me.json.email, 'anna@example.com');
    assert.deepStrictEqual([...me.json.scopes].sort(), [...ALL].sort());

    const a = await api.create(anna, { name: 'Roadmap', description: 'Plans for 2027' });
    assert.strictEqual(a.status, 201, a.text);
    assert.strictEqual(typeof a.json.id, 'string');
    assert.strictEqual(a.json.name, 'Roadmap');
    assert.strictEqual(a.json.description, 'Plans for 2027');
    assert.strictEqual(Date.parse(a.json.createdAt), START, `createdAt ${a.json.createdAt}`);
    assert.strictEqual(Date.parse(a.json.updatedAt), START, `updatedAt ${a.json.updatedAt}`);
    clock.advance(1);
    const b = await api.create(anna, { name: 'Second' });
    assert.strictEqual(b.status, 201, b.text);
    assert.strictEqual(b.json.description, '');
    const j = await api.create(jan, { name: 'Jan only' });
    assert.strictEqual(j.status, 201, j.text);

    const list = await api.list(anna);
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.projects.map((p) => p.id), [a.json.id, b.json.id], 'own projects, oldest first');
    const got = await api.get(anna, a.json.id);
    assert.strictEqual(got.status, 200);
    assert.deepStrictEqual({ id: got.json.id, name: got.json.name, description: got.json.description }, { id: a.json.id, name: 'Roadmap', description: 'Plans for 2027' });

    assert.strictEqual((await api.get(jan, a.json.id)).status, 404, "another user's project is 404");
    assert.strictEqual((await api.patch(jan, a.json.id, { name: 'Mine now' })).status, 404);
    assert.strictEqual((await api.remove(jan, a.json.id)).status, 404);
    assert.deepStrictEqual((await api.list(jan)).json.projects.map((p) => p.id), [j.json.id]);
    assert.strictEqual((await api.get(anna, 'no-such-project')).status, 404);

    clock.advance(60);
    const patched = await api.patch(anna, a.json.id, { name: 'Roadmap 2027' });
    assert.strictEqual(patched.status, 200, patched.text);
    assert.strictEqual(patched.json.name, 'Roadmap 2027');
    assert.strictEqual(patched.json.description, 'Plans for 2027');
    assert.strictEqual(Date.parse(patched.json.createdAt), START);
    assert.strictEqual(Date.parse(patched.json.updatedAt), START + 61000, `updatedAt ${patched.json.updatedAt}`);
    assert.strictEqual((await api.get(anna, a.json.id)).json.name, 'Roadmap 2027');

    for (const body of [{}, { name: '' }, { name: 'x'.repeat(101) }, { name: 7 }, { name: 'ok', description: 'd'.repeat(1001) }]) {
      const res = await api.create(anna, body);
      assert.strictEqual(res.status, 400, `create ${JSON.stringify(body).slice(0, 40)} answered ${res.status}`);
    }
    assert.strictEqual((await api.create(anna, { name: 'x'.repeat(100), description: 'd'.repeat(1000) })).status, 201, 'the longest valid fields');
    assert.strictEqual((await api.patch(anna, a.json.id, { name: '' })).status, 400);
    assert.strictEqual((await api.patch(anna, a.json.id, { description: 5 })).status, 400);

    assert.strictEqual((await api.remove(anna, b.json.id)).status, 204);
    assert.strictEqual((await api.get(anna, b.json.id)).status, 404, 'a deleted project is gone');
    assert.strictEqual((await api.remove(anna, b.json.id)).status, 404);
  });
});
