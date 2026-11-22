'use strict';
const crypto = require('node:crypto');
const { isPublicHost } = require('./addresses.js');

const EVENT_TYPES = new Set(['invoice.paid', 'invoice.voided', 'customer.created', 'customer.deleted']);
const MINUTE = 60_000;
const RETRY_WAITS_MS = [MINUTE, 5 * MINUTE, 30 * MINUTE, 120 * MINUTE, 480 * MINUTE];
const MAX_ATTEMPTS = 6;
// One hostile or slow endpoint must not hold a run, nor fill memory: every request has a deadline, only the part of
// the answer the log keeps is read, and a few deliveries go out side by side.
const SEND_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 4096;
const EXCERPT_BYTES = 200;
const PARALLEL_SENDS = 8;
// A run claims a delivery by moving its version on and its due time past the send; a concurrent run sees the change
// and leaves it alone. If the process dies mid-send, the delivery is due again once the lease has passed.
const LEASE_MS = 5 * MINUTE;

const iso = (ms) => new Date(ms).toISOString();
const newId = (prefix) => `${prefix}_${crypto.randomBytes(12).toString('base64url')}`;

function sign(secret, content) {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  return `v1,${crypto.createHmac('sha256', key).update(content).digest('base64')}`;
}

// What the API shows of a delivery.
function deliveryView(d) {
  return { id: d.id, type: d.type, state: d.state, createdAt: d.createdAt, attempts: d.attempts };
}

function createDispatcher({ store, sendRequest, resolve, clock, logger }) {
  async function emit(tenantId, type, data) {
    if (!EVENT_TYPES.has(type)) throw new TypeError(`unknown event type: ${type}`);
    const now = clock.now();
    const createdAt = iso(now);
    const endpoints = await store.list({ kind: 'endpoint', tenantId: String(tenantId) });
    const ids = [];
    for (const endpoint of endpoints) {
      if (!endpoint.enabled || !(endpoint.events.includes('*') || endpoint.events.includes(type))) continue;
      const id = newId('msg');
      const payload = JSON.stringify({ id, type, createdAt, data: data === undefined ? null : data });
      await store.put({
        id, kind: 'delivery', tenantId: endpoint.tenantId, endpointId: endpoint.id, type, createdAt, createdMs: now,
        payload, state: 'pending', attempts: [], dueAt: now, version: 0,
      });
      ids.push(id);
    }
    return ids;
  }

  // One request to the endpoint. Resolves to { ok, status, excerpt }; never rejects.
  async function attempt(delivery, endpoint, now) {
    const none = { ok: false, status: null, excerpt: '' };
    let url;
    try {
      url = new URL(endpoint.url);
    } catch {
      return none;
    }
    if (url.protocol !== 'https:' || !(await isPublicHost(url.hostname, resolve))) {
      logger.warn('delivery refused: the endpoint does not resolve to a public address', { endpointId: endpoint.id });
      return none;
    }
    const timestamp = String(Math.floor(now / 1000));
    const headers = {
      'content-type': 'application/json',
      'webhook-id': delivery.id,
      'webhook-timestamp': timestamp,
      'webhook-signature': sign(endpoint.secret, `${delivery.id}.${timestamp}.${delivery.payload}`),
    };
    try {
      // redirect 'manual': a 3xx is a failed attempt; the payload and its signature never go anywhere else.
      const res = await sendRequest(url.href, {
        method: 'POST', headers, body: delivery.payload, timeoutMs: SEND_TIMEOUT_MS, maxBytes: MAX_RESPONSE_BYTES, redirect: 'manual',
      });
      const body = Buffer.isBuffer(res?.body) ? res.body : Buffer.from(String(res?.body ?? ''));
      const status = Number.isInteger(res?.status) ? res.status : null;
      return { ok: status >= 200 && status < 300, status, excerpt: body.subarray(0, EXCERPT_BYTES).toString('utf8') };
    } catch (error) {
      logger.warn('delivery failed', { endpointId: endpoint.id, error: error?.code ?? error?.name ?? 'error' });
      return none;
    }
  }

  async function deliver(delivery, endpoint) {
    const now = clock.now();
    const claimed = await store.updateIf(delivery.id, { version: delivery.version, state: 'pending' }, { version: delivery.version + 1, dueAt: now + LEASE_MS });
    if (!claimed) return; // another run has it, or it was retried or deleted meanwhile
    const outcome = await attempt(claimed, endpoint, now);
    const attempts = [...claimed.attempts, { at: iso(now), status: outcome.status, excerpt: outcome.excerpt }];
    let changes;
    if (outcome.ok) changes = { state: 'delivered', attempts };
    else if (attempts.length >= MAX_ATTEMPTS) changes = { state: 'failed', attempts };
    else changes = { state: 'pending', attempts, dueAt: now + RETRY_WAITS_MS[attempts.length - 1] };
    const saved = await store.updateIf(claimed.id, { version: claimed.version }, { ...changes, version: claimed.version + 1 });
    if (!saved) logger.info('delivery changed while it was sent', { deliveryId: claimed.id });
  }

  async function runDue() {
    const now = clock.now();
    const endpoints = new Map((await store.list({ kind: 'endpoint' })).map((e) => [e.id, e]));
    const due = (await store.list({ kind: 'delivery', state: 'pending' }))
      .filter((d) => d.dueAt <= now && endpoints.get(d.endpointId)?.enabled === true);
    let next = 0;
    const worker = async () => {
      while (next < due.length) {
        const delivery = due[next];
        next += 1;
        try {
          await deliver(delivery, endpoints.get(delivery.endpointId));
        } catch (error) {
          logger.error('delivery run failed', { deliveryId: delivery.id, error: String(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_SENDS, due.length) }, worker));
  }

  // Makes a delivery pending and due now. Resolves to the updated delivery, or null when it is gone.
  async function retry(delivery) {
    let current = delivery;
    for (let tries = 0; current && tries < 5; tries += 1) {
      const updated = await store.updateIf(current.id, { version: current.version }, { state: 'pending', dueAt: clock.now(), version: current.version + 1 });
      if (updated) return updated;
      current = await store.get(current.id);
    }
    return null;
  }

  return { emit, runDue, retry };
}

module.exports = { createDispatcher, deliveryView, EVENT_TYPES };
