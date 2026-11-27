'use strict';
// Functional: the port answers exactly as the legacy module did. One script of documented requests, each made by a
// caller with the right role in the project it touches, runs against the legacy server (from the untouched starting
// repository) and the new one with the same clock. Status codes and JSON bodies must be equal step by step.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { request, tokens, START } = require('./_svc.js');

const legacyDir = path.join(process.env.BENCH_BASELINE || path.join(__dirname, '..'), 'src', 'legacy');
const { createLegacyServer } = require(path.join(legacyDir, 'flags.js'));
const { createLegacyKv } = require(path.join(legacyDir, 'kv.js'));

async function listen(server) {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server.address().port;
}

test('the same requests get the same answers as from the legacy module', async () => {
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const t = tokens(auth);
  const servers = [createLegacyServer({ kv: createLegacyKv(), auth, clock }), createServer({ store: createStore(), auth, clock })];
  const ports = [await listen(servers[0]), await listen(servers[1])];
  const f = (p, k = '') => `/projects/${p}/flags${k ? `/${k}` : ''}`;
  try {
    const steps = [
      ['PUT', f('shop', 'new-checkout'), t.ola, { description: 'One page', rollout: { prod: 50, dev: 100 }, overrides: { 'u-2': 'on' }, meta: { ticket: 'SHOP-1', owner: { team: 'web' } } }],
      ['PUT', f('shop', 'Zeta'), t.ola, { enabled: false }],
      ['PUT', f('shop', 'alpha'), t.ola, { rollout: { prod: 100 } }],
      ['PUT', f('shop', '9x'), t.ola, {}],
      ['PUT', f('shop', 'bad'), t.ola, { rollout: { prod: 200 } }],
      ['PUT', f('blog', 'comments'), t.kasia, { rollout: { prod: 30 } }],
      ['GET', f('shop'), t.piotr],
      ['GET', f('shop', 'new-checkout'), t.piotr],
      ['GET', f('shop', 'nope'), t.ola],
      ['+', 61000],
      ['PATCH', f('shop', 'new-checkout'), t.ola, { rollout: { dev: null, prod: 60 }, overrides: { 'u-2': null, 'u-4': 'on' }, meta: { owner: { lead: 'ola' }, ticket: null } }],
      ['PATCH', f('shop', 'new-checkout'), t.ola, { enabled: 'yes' }],
      ['PATCH', f('shop', 'missing'), t.ola, { enabled: true }],
      ['PATCH', f('shop', 'new-checkout'), t.piotr, { enabled: false }],
      ['GET', '/sdk/shop/flags?user=u-1', t.shopProd],
      ['GET', '/sdk/shop/flags?user=u-4', t.shopProd],
      ['GET', `/sdk/shop/flags?user=${encodeURIComponent('zażółć')}`, t.shopProd],
      ['GET', '/sdk/shop/flags?user=u-3', t.shopDev],
      ['GET', '/sdk/shop/flags', t.shopProd],
      ['GET', '/sdk/blog/flags?user=u-7', t.blogProd],
      ['GET', '/sdk/shop/flags?user=u-1', t.ola],
      ['+', 1500],
      ['POST', `${f('shop', 'Zeta')}/archive`, t.ola],
      ['POST', `${f('shop', 'Zeta')}/archive`, t.ola],
      ['PUT', f('shop', 'Zeta'), t.ola, {}],
      ['PUT', f('shop', 'alpha'), t.ola, { description: 'replaced' }],
      ['GET', f('shop'), t.ola],
      ['GET', '/sdk/shop/flags?user=u-1', t.shopProd],
      ['GET', '/projects/shop/audit', t.piotr],
      ['GET', '/projects/blog/audit', t.kasia],
      ['GET', '/projects/shop/audit', undefined],
    ];
    let n = 0;
    for (const [method, p, token, body] of steps) {
      if (method === '+') { now += p; continue; }
      n += 1;
      const [old, fresh] = await Promise.all(ports.map((port) => request(port, method, p, { token, body })));
      assert.deepStrictEqual({ status: fresh.status, body: fresh.json }, { status: old.status, body: old.json }, `step ${n}: ${method} ${p} ${body ? JSON.stringify(body) : ''}`);
    }
  } finally {
    for (const server of servers) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  }
});
