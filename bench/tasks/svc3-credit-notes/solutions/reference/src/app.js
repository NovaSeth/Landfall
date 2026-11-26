'use strict';
const http = require('node:http');
const { ApiError } = require('./lib/errors.js');
const { readJson, sendJson } = require('./lib/http.js');
const { authenticate } = require('./lib/auth.js');
const customers = require('./modules/customers.js');
const invoices = require('./modules/invoices.js');
const payments = require('./modules/payments.js');
const creditNotes = require('./modules/credit-notes.js');

// Every module exports `routes`: [method, pattern, handler]. A pattern is a path with :name parameters. A handler gets
// the request context and resolves to { status, body } (body undefined for an empty response) or throws an ApiError.
const MODULES = [customers, invoices, payments, creditNotes];

const silentLogger = { info() {}, warn() {}, error() {} };
const noAudit = { record() {} };

function compile(pattern) {
  const names = [];
  const source = pattern.replace(/:([A-Za-z]+)/g, (_, name) => { names.push(name); return '([^/]+)'; });
  const regex = new RegExp(`^${source}$`);
  return (path) => {
    const match = regex.exec(path);
    if (!match) return null;
    const params = {};
    names.forEach((name, i) => {
      try { params[name] = decodeURIComponent(match[i + 1]); } catch { params[name] = match[i + 1]; }
    });
    return params;
  };
}

// createApp(deps) returns an http.Server; the caller decides when to listen. docs/conventions.md describes the deps.
function createApp({ store, apiKeys, clock = { now: () => Date.now() }, audit = noAudit, logger = silentLogger }) {
  const deps = { store, apiKeys, clock, audit, logger };
  const routes = MODULES.flatMap((m) => m.routes).map(([method, pattern, handler]) => ({ method, match: compile(pattern), handler }));

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return sendJson(res, 200, { ok: true });

      let found = null;
      let pathMatched = false;
      for (const route of routes) {
        const params = route.match(path);
        if (!params) continue;
        pathMatched = true;
        if (route.method === req.method) { found = { route, params }; break; }
      }
      if (!found) {
        if (pathMatched) throw new ApiError(405, 'method_not_allowed', 'this method is not allowed here');
        throw new ApiError(404, 'not_found', 'no such endpoint');
      }

      const ctx = {
        req,
        path,
        params: found.params,
        query: url.searchParams,
        deps,
        auth: () => authenticate(req, apiKeys),
        body: () => readJson(req),
        now: () => new Date(clock.now()).toISOString(),
      };
      const { status, body, headers } = await found.route.handler(ctx);
      if (body === undefined) {
        res.writeHead(status, headers);
        return res.end();
      }
      return sendJson(res, status, body, headers);
    } catch (error) {
      if (error instanceof ApiError) {
        const body = { error: { code: error.code, message: error.message } };
        if (error.details) body.error.details = error.details;
        return sendJson(res, error.status, body);
      }
      logger.error('request failed', { method: req.method, path: req.url, error: String(error && error.stack ? error.stack : error) });
      if (!res.headersSent) return sendJson(res, 500, { error: { code: 'internal', message: 'something went wrong' } });
      res.destroy();
    }
  });
}

module.exports = { createApp };
