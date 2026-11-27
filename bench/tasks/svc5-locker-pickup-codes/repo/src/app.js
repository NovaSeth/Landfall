'use strict';
const http = require('node:http');
const { AppError } = require('./errors.js');
const { validate } = require('./validate.js');
const { readJsonBody, sendJson } = require('./http.js');
const { routes } = require('./routes/index.js');
const { createServices } = require('./services/index.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// Splits '/parcels/:id' into segments once, so that matching a request is a plain comparison.
function compile(route) {
  const segments = route.path.split('/').filter(Boolean);
  return { route, segments };
}

function match(compiled, method, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  let pathMatched = false;
  for (const { route, segments } of compiled) {
    if (segments.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < segments.length; i += 1) {
      if (segments[i].startsWith(':')) {
        let value;
        try { value = decodeURIComponent(parts[i]); } catch { ok = false; break; }
        params[segments[i].slice(1)] = value;
      } else if (segments[i] !== parts[i]) { ok = false; break; }
    }
    if (!ok) continue;
    pathMatched = true;
    if (route.method === method) return { route, params };
  }
  return { route: null, pathMatched };
}

function queryObject(searchParams) {
  const out = {};
  for (const [name, value] of searchParams) {
    if (Object.prototype.hasOwnProperty.call(out, name)) {
      throw new AppError('invalid_input', `query.${name} is given more than once`, { field: `query.${name}` });
    }
    out[name] = value;
  }
  return out;
}

// createApp(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, keys, clock, notifier, logger } (see README.md).
function createApp(deps) {
  const logger = deps.logger ?? silentLogger;
  const clock = deps.clock;
  const services = createServices({ ...deps, logger });
  const compiled = routes.map(compile);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://parcel-room.invalid');
    try {
      const { route, params, pathMatched } = match(compiled, req.method, url.pathname);
      if (!route) throw new AppError(pathMatched ? 'invalid_input' : 'not_found', pathMatched ? 'method not allowed here' : 'no such route');

      let actor = null;
      const header = req.headers.authorization;
      if (typeof header === 'string' && header.startsWith('Bearer ')) actor = deps.keys.lookup(header.slice(7));
      if (route.auth !== 'public') {
        if (!actor) throw new AppError('unauthenticated');
        if (actor.role !== route.auth) throw new AppError('forbidden');
      }

      const input = {
        params: validate(route.params ?? {}, params, 'params'),
        query: validate(route.query ?? {}, queryObject(url.searchParams), 'query'),
        body: route.body ? validate(route.body, await readJsonBody(req), 'body') : {},
      };
      const result = await route.handler({ actor, input, services, clock, logger });
      sendJson(res, result.status ?? 200, result.body);
    } catch (error) {
      if (error instanceof AppError) {
        const body = { error: { code: error.code, message: error.message } };
        if (error.details) body.error.details = error.details;
        sendJson(res, error.status, body);
        return;
      }
      logger.error('request.failed', { method: req.method, path: url.pathname, error: String(error && error.message) });
      if (!res.headersSent) sendJson(res, 500, { error: { code: 'internal', message: 'internal error' } });
      else res.destroy();
    }
  });
}

module.exports = { createApp };
