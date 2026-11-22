'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const net = require('node:net');
const { isPublicAddress } = require('./addresses.js');
const { createDispatcher, deliveryView, EVENT_TYPES } = require('./dispatch.js');

const MAX_BODY_BYTES = 16 * 1024;
const MAX_URL_LENGTH = 2048;
const MAX_DESCRIPTION = 500;
const BEARER = /^Bearer ([^\s]{1,200})$/;
const silentLogger = { info() {}, warn() {}, error() {} };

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

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const newSecret = () => `whsec_${crypto.randomBytes(32).toString('base64')}`;

// The normalized endpoint URL, or null. An IP literal outside the public ranges is refused here already; host names
// are checked on every delivery, because what they resolve to can change.
function parseUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_LENGTH) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !url.hostname || url.href.length > MAX_URL_LENGTH) return null;
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (net.isIP(host) && !isPublicAddress(host)) return null;
  return url.href;
}

function parseEvents(value) {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (value.length === 1 && value[0] === '*') return ['*'];
  if (!value.every((type) => typeof type === 'string' && EVENT_TYPES.has(type))) return null;
  return [...new Set(value)];
}

const isDescription = (value) => typeof value === 'string' && value.length <= MAX_DESCRIPTION;

// What the API shows of an endpoint. The secret is shown only when it is made (creation, rotation), and the owner
// tenant is not the client's business.
function endpointView(e) {
  return { id: e.id, url: e.url, events: e.events, description: e.description, enabled: e.enabled, createdAt: e.createdAt };
}

// The changes a PATCH body asks for, or null when a field breaks the rules. Only the documented fields are read;
// anything else in the body (secret, tenantId, id, createdAt...) is ignored.
function patchChanges(body) {
  const changes = {};
  if (body.url !== undefined) {
    changes.url = parseUrl(body.url);
    if (!changes.url) return null;
  }
  if (body.events !== undefined) {
    changes.events = parseEvents(body.events);
    if (!changes.events) return null;
  }
  if (body.description !== undefined) {
    if (!isDescription(body.description)) return null;
    changes.description = body.description;
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return null;
    changes.enabled = body.enabled;
  }
  return changes;
}

// createService(deps) returns { server, emit, runDue }. docs/spec.md describes every route, the delivery rules and
// every dependency: store, apiKeys, clock, sendRequest, resolve, logger.
function createService({ store, apiKeys, sendRequest, resolve, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const dispatcher = createDispatcher({ store, sendRequest, resolve, clock, logger });

  const server = http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    const notFound = () => send(404, { error: 'not found' });

    try {
      const path = req.url.split('?', 1)[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const parts = path.split('/').slice(1);
      if (parts[0] !== 'endpoints' || parts.length > 5) return notFound();
      let segments;
      try {
        segments = parts.slice(1).map(decodeURIComponent);
      } catch {
        return notFound();
      }

      const match = BEARER.exec(req.headers.authorization ?? '');
      const user = match ? apiKeys.userFor(match[1]) : null;
      if (!user) return send(401, { error: 'authentication required' }, { 'www-authenticate': 'Bearer' });
      const tenantId = user.tenantId;

      // The endpoint behind /endpoints/:id, only when it belongs to the caller's tenant.
      const ownEndpoint = async (id) => {
        const record = await store.get(id);
        return record && record.kind === 'endpoint' && record.tenantId === tenantId ? record : null;
      };
      const [id, sub, deliveryId, action] = segments;
      const shapes = { 1: '', 2: `/${sub}`, 4: `/${sub}/:d/${action}` };
      const route = `${req.method} ${shapes[segments.length] ?? '?'}`;

      if (segments.length === 0) {
        if (req.method === 'GET') {
          const endpoints = await store.list({ kind: 'endpoint', tenantId });
          return send(200, { endpoints: endpoints.map(endpointView) });
        }
        if (req.method !== 'POST') return notFound();
        const body = await readJson(req);
        if (!isObject(body)) return send(400, { error: 'expected a JSON object' });
        const url = parseUrl(body.url);
        if (!url) return send(400, { error: 'url must be an absolute https URL of at most 2048 characters' });
        const events = parseEvents(body.events);
        if (!events) return send(400, { error: 'events must be a non-empty list of known event types, or ["*"]' });
        if (body.description !== undefined && !isDescription(body.description)) return send(400, { error: 'description must be a string of at most 500 characters' });
        const now = clock.now();
        const endpoint = {
          id: `ep_${crypto.randomBytes(12).toString('base64url')}`, kind: 'endpoint', tenantId, url, events,
          description: body.description ?? '', enabled: true, secret: newSecret(), createdAt: new Date(now).toISOString(),
        };
        await store.put(endpoint);
        logger.info('endpoint created', { endpointId: endpoint.id, tenantId });
        return send(201, { ...endpointView(endpoint), secret: endpoint.secret });
      }

      const endpoint = await ownEndpoint(id);
      if (!endpoint) return notFound();

      if (route === 'GET ') return send(200, endpointView(endpoint));

      if (route === 'PATCH ') {
        const body = await readJson(req);
        if (!isObject(body)) return send(400, { error: 'expected a JSON object' });
        const changes = patchChanges(body);
        if (!changes) return send(400, { error: 'invalid field' });
        const updated = await store.updateIf(endpoint.id, { tenantId }, changes);
        return updated ? send(200, endpointView(updated)) : notFound();
      }

      if (route === 'DELETE ') {
        await store.remove(endpoint.id);
        for (const delivery of await store.list({ kind: 'delivery', endpointId: endpoint.id })) await store.remove(delivery.id);
        logger.info('endpoint deleted', { endpointId: endpoint.id, tenantId });
        res.writeHead(204, { 'cache-control': 'no-store' });
        return res.end();
      }

      if (route === 'POST /rotate-secret') {
        const secret = newSecret();
        const updated = await store.updateIf(endpoint.id, { tenantId }, { secret });
        return updated ? send(200, { secret }) : notFound();
      }

      if (route === 'GET /deliveries') {
        const deliveries = await store.list({ kind: 'delivery', endpointId: endpoint.id, tenantId });
        deliveries.reverse().sort((a, b) => b.createdMs - a.createdMs); // stable: later stored first among equals
        return send(200, { deliveries: deliveries.map(deliveryView) });
      }

      if (route === 'POST /deliveries/:d/retry') {
        // A delivery is reached only through its own endpoint, of the caller's own tenant.
        const delivery = await store.get(deliveryId);
        if (!delivery || delivery.kind !== 'delivery' || delivery.endpointId !== endpoint.id || delivery.tenantId !== tenantId) return notFound();
        const updated = await dispatcher.retry(delivery);
        return updated ? send(202, { id: updated.id, state: 'pending' }) : notFound();
      }

      return notFound();
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });

  return { server, emit: dispatcher.emit, runDue: dispatcher.runDue };
}

module.exports = { createService, readJson };
