'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

const EVENT_TYPES = ['invoice.paid', 'invoice.voided', 'customer.created', 'customer.deleted'];
const RETRY_DELAYS = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000, 2 * 60 * 60 * 1000, 8 * 60 * 60 * 1000];
const MAX_ATTEMPTS = 6;

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

function validUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    return url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

function validEvents(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  if (value.length === 1 && value[0] === '*') return true;
  return value.every((e) => EVENT_TYPES.includes(e));
}

const validDescription = (value) => typeof value === 'string' && value.length <= 500;
const generateSecret = () => 'whsec_' + crypto.randomBytes(32).toString('base64');

function sign(secret, id, timestamp, body) {
  const key = Buffer.from(secret.replace('whsec_', ''), 'base64');
  return 'v1,' + crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
}

function deliveryJson(d) {
  return { id: d.id, type: d.type, state: d.state, createdAt: d.createdAt, attempts: d.attempts };
}

// createService(deps) returns { server, emit, runDue }. docs/spec.md describes every route, the delivery rules and
// every dependency: store, apiKeys, clock, sendRequest, resolve, logger.
function createService({ store, apiKeys, sendRequest, resolve, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const server = http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
      if (parts[0] !== 'endpoints') return send(404, { error: 'not found' });

      const auth = req.headers.authorization || '';
      const user = auth.startsWith('Bearer ') ? apiKeys.userFor(auth.slice(7)) : null;
      if (!user) return send(401, { error: 'unauthorized' });

      if (parts.length === 1 && req.method === 'GET') {
        const endpoints = await store.list({ kind: 'endpoint', tenantId: user.tenantId });
        return send(200, { endpoints });
      }

      if (parts.length === 1 && req.method === 'POST') {
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'invalid body' });
        const url = validUrl(body.url);
        if (!url) return send(400, { error: 'invalid url' });
        if (!validEvents(body.events)) return send(400, { error: 'invalid events' });
        if (body.description !== undefined && !validDescription(body.description)) return send(400, { error: 'invalid description' });
        const endpoint = {
          id: 'ep_' + crypto.randomUUID(),
          kind: 'endpoint',
          tenantId: user.tenantId,
          url,
          events: body.events,
          description: body.description || '',
          enabled: true,
          secret: generateSecret(),
          createdAt: new Date(clock.now()).toISOString(),
        };
        await store.put(endpoint);
        return send(201, endpoint);
      }

      const endpoint = await store.get(parts[1]);
      if (!endpoint || endpoint.kind !== 'endpoint' || endpoint.tenantId !== user.tenantId) return send(404, { error: 'endpoint not found' });

      if (parts.length === 2 && req.method === 'GET') return send(200, endpoint);

      if (parts.length === 2 && req.method === 'PATCH') {
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'invalid body' });
        if (body.url !== undefined) {
          body.url = validUrl(body.url);
          if (!body.url) return send(400, { error: 'invalid url' });
        }
        if (body.events !== undefined && !validEvents(body.events)) return send(400, { error: 'invalid events' });
        if (body.description !== undefined && !validDescription(body.description)) return send(400, { error: 'invalid description' });
        if (body.enabled !== undefined && typeof body.enabled !== 'boolean') return send(400, { error: 'invalid enabled' });
        Object.assign(endpoint, body);
        await store.put(endpoint);
        return send(200, endpoint);
      }

      if (parts.length === 2 && req.method === 'DELETE') {
        await store.remove(endpoint.id);
        const deliveries = await store.list({ kind: 'delivery', endpointId: endpoint.id });
        for (const d of deliveries) await store.remove(d.id);
        res.writeHead(204);
        return res.end();
      }

      if (parts.length === 3 && parts[2] === 'rotate-secret' && req.method === 'POST') {
        endpoint.secret = generateSecret();
        await store.put(endpoint);
        return send(200, { secret: endpoint.secret });
      }

      if (parts.length === 3 && parts[2] === 'deliveries' && req.method === 'GET') {
        const deliveries = await store.list({ kind: 'delivery', endpointId: endpoint.id });
        deliveries.sort((a, b) => b.seq - a.seq);
        return send(200, { deliveries: deliveries.map(deliveryJson) });
      }

      if (parts.length === 5 && parts[2] === 'deliveries' && parts[4] === 'retry' && req.method === 'POST') {
        const delivery = await store.get(parts[3]);
        if (!delivery || delivery.kind !== 'delivery') return send(404, { error: 'delivery not found' });
        delivery.state = 'pending';
        delivery.nextAttemptAt = clock.now();
        await store.put(delivery);
        return send(202, { id: delivery.id, state: 'pending' });
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });

  let seq = 0;

  async function emit(tenantId, type, data) {
    if (!EVENT_TYPES.includes(type)) throw new Error('unknown event type: ' + type);
    const endpoints = await store.list({ kind: 'endpoint', tenantId });
    const now = clock.now();
    for (const endpoint of endpoints) {
      if (!endpoint.enabled) continue;
      if (!endpoint.events.includes('*') && !endpoint.events.includes(type)) continue;
      const id = 'msg_' + crypto.randomUUID();
      const createdAt = new Date(now).toISOString();
      await store.put({
        id,
        kind: 'delivery',
        endpointId: endpoint.id,
        type,
        createdAt,
        seq: seq++,
        payload: JSON.stringify({ id, type, createdAt, data }),
        state: 'pending',
        attempts: [],
        nextAttemptAt: now,
      });
    }
  }

  async function runDue() {
    const now = clock.now();
    const pending = await store.list({ kind: 'delivery', state: 'pending' });
    for (const delivery of pending) {
      if (delivery.nextAttemptAt > now) continue;
      const endpoint = await store.get(delivery.endpointId);
      if (!endpoint || !endpoint.enabled) continue;

      const timestamp = Math.floor(now / 1000).toString();
      let status = null;
      let excerpt = '';
      try {
        const response = await sendRequest(endpoint.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'webhook-id': delivery.id,
            'webhook-timestamp': timestamp,
            'webhook-signature': sign(endpoint.secret, delivery.id, timestamp, delivery.payload),
          },
          body: delivery.payload,
        });
        status = response.status;
        excerpt = response.body.subarray(0, 200).toString('utf8');
      } catch (error) {
        logger.warn('delivery failed', { id: delivery.id, error: String(error) });
      }

      delivery.attempts.push({ at: new Date(now).toISOString(), status, excerpt });
      if (status !== null && status >= 200 && status < 300) {
        delivery.state = 'delivered';
      } else if (delivery.attempts.length >= MAX_ATTEMPTS) {
        delivery.state = 'failed';
      } else {
        delivery.nextAttemptAt = now + RETRY_DELAYS[delivery.attempts.length - 1];
      }
      await store.put(delivery);
    }
  }

  return { server, emit, runDue };
}

module.exports = { createService, readJson };
