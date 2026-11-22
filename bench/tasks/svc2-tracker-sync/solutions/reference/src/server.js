'use strict';
const http = require('node:http');
const { runSync, SyncError } = require('./sync.js');
const { search, labelCounts } = require('./issues.js');

const silentLogger = { info() {}, warn() {}, error() {} };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BEARER = /^Bearer ([^\s]{1,200})$/;
const PAGE = /^[1-9]\d{0,8}$/;

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, remote, httpGet, sleep, clock, logger.
function createServer({ store, apiKeys, remote, httpGet, sleep = wait, clock = { now: () => Date.now() }, logger = silentLogger }) {
  let running = false; // one sync at a time, per service

  async function sync() {
    if (running) return [409, { error: 'a sync is already running' }];
    running = true;
    try {
      const stats = await runSync({ store, remote, httpGet, sleep, clock, logger });
      await store.setMeta('lastRun', { at: new Date(clock.now()).toISOString(), result: 'ok' });
      logger.info('sync finished', stats);
      return [200, stats];
    } catch (error) {
      await store.setMeta('lastRun', { at: new Date(clock.now()).toISOString(), result: 'failed' });
      if (!(error instanceof SyncError)) throw error;
      logger.warn('sync failed', { error: error.message, pages: error.pages });
      return [502, { error: error.message, pages: error.pages }];
    } finally {
      running = false;
    }
  }

  async function status() {
    const [lastRun, cursor] = await Promise.all([store.getMeta('lastRun'), store.getMeta('cursor')]);
    return { lastRunAt: lastRun?.at ?? null, lastResult: lastRun?.result ?? null, cursor: cursor ?? null };
  }

  async function issues(params) {
    const state = params.get('state');
    const page = params.get('page');
    if (state !== null && state !== 'open' && state !== 'closed') return [400, { error: 'state must be open or closed' }];
    if (page !== null && !PAGE.test(page)) return [400, { error: 'page must be a positive integer' }];
    const records = await store.list();
    return [200, search(records, { q: params.get('q'), state, label: params.get('label'), page: page === null ? 1 : Number(page) })];
  }

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = `${req.method} ${url.pathname}`;

      if (route === 'GET /health') return send(200, { ok: true });

      const known = ['POST /sync', 'GET /sync/status', 'GET /issues', 'GET /labels'];
      if (!known.includes(route)) return send(404, { error: 'not found' });

      const match = BEARER.exec(req.headers.authorization ?? '');
      const caller = match ? apiKeys.lookup(match[1]) : null;
      if (!caller) return send(401, { error: 'a valid API key is required' });

      if (route === 'POST /sync') {
        if (!caller.admin) return send(403, { error: 'only administrators can start a sync' });
        return send(...(await sync()));
      }
      if (route === 'GET /sync/status') return send(200, await status());
      if (route === 'GET /issues') return send(...(await issues(url.searchParams)));
      return send(200, labelCounts(await store.list()));
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
