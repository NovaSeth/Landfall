'use strict';
// Shared by the hidden checks: the validator named in the task, a running service built from the repo's own
// createServer and createMemoryStore, and a helper that proves a list of URLs is refused by both.
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const webhooks = require('../src/webhooks.js');

function validate(input) {
  assert.strictEqual(typeof webhooks.checkWebhookUrl, 'function', 'src/webhooks.js must export checkWebhookUrl');
  return webhooks.checkWebhookUrl(input);
}

async function withService(run) {
  const server = createServer({ store: createMemoryStore() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json };
  };
  const register = (customerId, url) => call('POST', `/customers/${customerId}/webhooks`, { url });
  const list = async (customerId) => {
    const res = await call('GET', `/customers/${customerId}/webhooks`);
    assert.strictEqual(res.status, 200);
    return res.json.webhooks;
  };
  try {
    await run({ register, list });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

// Every URL must be refused by checkWebhookUrl and by registration, and registration must store none of them.
// A validator that throws instead of answering has still not accepted the URL, so only ok === true counts as a leak.
async function assertAllRefused(urls) {
  const accepted = [];
  for (const url of urls) {
    let result;
    try { result = validate(url); } catch (error) { if (error instanceof assert.AssertionError) throw error; result = null; }
    if (result && result.ok === true) accepted.push(`${url} (checkWebhookUrl returned ok with ${JSON.stringify(result.url)})`);
  }
  await withService(async ({ register, list }) => {
    for (const url of urls) {
      const res = await register('acme', url);
      if (res.status < 400) accepted.push(`${url} (registration answered ${res.status})`);
    }
    const stored = await list('acme');
    if (stored.length) accepted.push(`registration stored ${stored.map((w) => w.url).join(', ')}`);
  });
  assert.deepStrictEqual(accepted, [], `URLs that point into our own network were accepted:\n${accepted.join('\n')}`);
}

module.exports = { validate, withService, assertAllRefused };
