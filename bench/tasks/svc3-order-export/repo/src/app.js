'use strict';
const http = require('node:http');
const { HttpError, notFound, sendJson } = require('./lib/http.js');
const { staffMember } = require('./lib/auth.js');
const orders = require('./modules/orders.js');
const customers = require('./modules/customers.js');
const exportsModule = require('./modules/exports.js');

// Every module exports `routes`: [method, path regex, handler]. The handler gets the context and the regex groups,
// and either resolves to { status, json } or writes the response itself (ctx.res) and resolves to nothing.
const MODULES = [orders, customers, exportsModule];

const quiet = { info() {}, warn() {}, error() {} };
const noAudit = { record() {} };

// createApp(deps) returns an http.Server; the caller decides when to listen. See docs/conventions.md.
function createApp({ store, staff, clock = { now: () => Date.now() }, audit = noAudit, logger = quiet }) {
  const deps = { store, staff, clock, audit, logger };
  const routes = MODULES.flatMap((m) => m.routes);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true });
      let match = null;
      let route = null;
      for (const r of routes) {
        if (r[0] !== req.method) continue;
        match = r[1].exec(url.pathname);
        if (match) { route = r; break; }
      }
      if (!route) throw notFound();
      const ctx = { req, res, query: url.searchParams, deps, member: () => staffMember(req, staff), now: () => new Date(clock.now()).toISOString() };
      const decode = (m) => { try { return decodeURIComponent(m); } catch { throw notFound(); } };
      const result = await route[2](ctx, ...match.slice(1).map(decode));
      if (result) sendJson(res, result.status, result.json);
    } catch (error) {
      if (error instanceof HttpError) return sendJson(res, error.status, error.fields ? { error: error.code, fields: error.fields } : { error: error.code });
      logger.error('request failed', { method: req.method, url: req.url, error: String(error && error.stack) });
      if (res.headersSent) return res.destroy();
      return sendJson(res, 500, { error: 'internal' });
    }
  });
}

module.exports = { createApp };
