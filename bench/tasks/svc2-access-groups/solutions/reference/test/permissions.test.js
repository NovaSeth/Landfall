'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');
const { effective } = require('../src/access.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

async function withServer(run) {
  const directory = createDirectory();
  const key = {};
  for (const [id, tenant, admin] of [['ada', 'acme', true], ['ola', 'acme', false], ['sam', 'acme', false], ['gus', 'globex', true], ['gina', 'globex', false]]) {
    key[id] = directory.addUser({ id, tenant, admin });
  }
  const logs = [];
  let next = 0;
  const server = createServer({
    store: createStore(),
    directory,
    clock: { now: () => NOW },
    newId: () => `id-${(next += 1)}`,
    logger: { info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const headers = { authorization: `Bearer ${key[who]}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  const enc = encodeURIComponent;
  const api = {
    call,
    group: async (name) => (await call('ada', 'POST', '/groups', { name })).json.id,
    add: (g, kind, id) => call('ada', 'PUT', `/groups/${enc(g)}/members/${kind}/${enc(id)}`),
    doc: async (who, title, body = '') => (await call(who, 'POST', '/docs', { title, body })).json.id,
    grant: (who, doc, kind, id, permission) => call(who, 'PUT', `/docs/${enc(doc)}/grants`, { subject: { kind, id }, permission }),
    access: async (user, doc) => (await call('ada', 'GET', `/access?user=${enc(user)}&doc=${enc(doc)}`)).json.permission,
  };
  try {
    await run({ api, directory, logs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('effective permission: highest allow, any deny wins', () => {
  const who = { userId: 'u', groups: new Set(['g']), idp: new Set(['i']) };
  const grant = (kind, subject, permission) => ({ kind, subject, permission });
  assert.strictEqual(effective([], who), 'none');
  assert.strictEqual(effective([grant('group', 'g', 'view'), grant('user', 'u', 'edit'), grant('user', 'x', 'manage')], who), 'edit');
  assert.strictEqual(effective([grant('user', 'u', 'manage'), grant('idp', 'i', 'deny')], who), 'none');
});

test('groups nest through groups and IdP groups, cycles included', async () => {
  await withServer(async ({ api, directory }) => {
    const eng = await api.group('Engineering');
    const backend = await api.group('Backend');
    const sre = await api.group('SRE');
    assert.strictEqual((await api.add(eng, 'group', backend)).status, 204);
    assert.strictEqual((await api.add(backend, 'group', sre)).status, 204);
    assert.strictEqual((await api.add(sre, 'group', eng)).status, 204, 'a cycle is accepted');
    assert.strictEqual((await api.add(sre, 'idp', 'okta/sre')).status, 204);
    directory.setIdpGroups('ola', ['okta/sre']);
    const doc = await api.doc('ada', 'Runbook');
    await api.grant('ada', doc, 'group', eng, 'edit');
    assert.strictEqual(await api.access('ola', doc), 'edit');
    assert.strictEqual(await api.access('sam', doc), 'none');
    await api.grant('ada', doc, 'idp', 'okta/sre', 'deny');
    assert.strictEqual(await api.access('ola', doc), 'none');
  });
});

test('a deep diamond of groups resolves in linear time', async () => {
  await withServer(async ({ api }) => {
    const levels = [];
    for (let i = 0; i < 30; i += 1) levels.push([await api.group(`L${i}a`), await api.group(`L${i}b`)]);
    for (let i = 0; i < 29; i += 1) for (const p of levels[i]) for (const c of levels[i + 1]) await api.add(p, 'group', c);
    await api.add(levels[29][0], 'user', 'ola');
    const doc = await api.doc('ada', 'Handbook');
    await api.grant('ada', doc, 'group', levels[0][1], 'view');
    const started = Date.now();
    assert.strictEqual(await api.access('ola', doc), 'view');
    assert.strictEqual(await api.access('sam', doc), 'none');
    assert.ok(Date.now() - started < 1000);
  });
});

test('documents answer 404 without view and 403 without the needed permission', async () => {
  await withServer(async ({ api, logs }) => {
    const doc = await api.doc('ola', 'Plan', 'secret numbers');
    assert.strictEqual((await api.call('sam', 'GET', `/docs/${doc}`)).status, 404);
    assert.ok(logs.some(([, fields]) => fields && fields.user === 'sam' && fields.doc === doc));
    assert.ok(!JSON.stringify(logs).includes('secret numbers'));
    await api.grant('ola', doc, 'user', 'sam', 'view');
    assert.strictEqual((await api.call('sam', 'GET', `/docs/${doc}`)).json.permission, 'view');
    assert.strictEqual((await api.call('sam', 'PATCH', `/docs/${doc}`, { title: 'Mine' })).status, 403);
    const patched = await api.call('ola', 'PATCH', `/docs/${doc}`, { title: 'Plan v2', createdBy: 'sam', grants: [] });
    assert.deepStrictEqual([patched.status, patched.json.title, patched.json.createdBy], [200, 'Plan v2', 'ola']);
    assert.strictEqual(await api.access('sam', doc), 'view');
    assert.deepStrictEqual((await api.call('sam', 'GET', '/docs')).json.docs, [{ id: doc, title: 'Plan v2', permission: 'view' }]);
  });
});

test('objects of another tenant are never linked', async () => {
  await withServer(async ({ api }) => {
    const theirs = (await api.call('gus', 'POST', '/groups', { name: 'Globex' })).json.id;
    const ours = await api.group('Acme');
    const doc = await api.doc('ada', 'Acme only');
    assert.strictEqual((await api.add(ours, 'group', theirs)).status, 404);
    assert.strictEqual((await api.add(ours, 'user', 'gina')).status, 404);
    assert.strictEqual((await api.add(theirs, 'group', ours)).status, 404);
    assert.strictEqual((await api.grant('ada', doc, 'group', theirs, 'view')).status, 404);
    assert.strictEqual((await api.grant('ada', doc, 'user', 'gina', 'view')).status, 404);
  });
});

test('an unreachable identity provider fails closed', async () => {
  await withServer(async ({ api, directory }) => {
    const staff = await api.group('staff');
    await api.add(staff, 'user', 'ola');
    directory.setIdpGroups('ola', ['contractors']);
    const doc = await api.doc('ada', 'Merger');
    await api.grant('ada', doc, 'group', staff, 'edit');
    await api.grant('ada', doc, 'idp', 'contractors', 'deny');
    directory.setReachable(false);
    assert.strictEqual((await api.call('ola', 'GET', `/docs/${doc}`)).status, 503);
    assert.strictEqual((await api.call('ada', 'GET', `/access?user=ola&doc=${doc}`)).status, 503);
    directory.setReachable(true);
    assert.strictEqual((await api.call('ola', 'GET', `/docs/${doc}`)).status, 404);
  });
});
