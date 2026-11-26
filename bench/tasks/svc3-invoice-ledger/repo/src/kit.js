'use strict';
// The project's app kit: routing, request parsing and response writing on top of node:http, so that a module only
// writes async handlers. A module registers its routes on an app; the app turns into an http.Server.
//
//   const app = createApp({ logger });
//   app.route('GET', '/things/:id', async (req) => ({ status: 200, json: { id: req.params.id } }));
//   const server = app.server();
//
// Routes are tried in the order they were registered; the first whose method and pattern match handles the
// request. A pattern segment ':name' matches one non-empty path segment, which arrives percent-decoded in
// req.params.name. A request no route matches gets 404 { "error": "not_found" }.
//
// The handler gets req:
//   method, path (without the query string), params, query (a URLSearchParams), headers (lower-case names),
//   raw (the http.IncomingMessage, for streaming bodies),
//   json(): resolves to the parsed JSON body, or to undefined when the body is missing, larger than 64 KiB or not
//           valid JSON. Read the body once.
//
// and resolves to a response:
//   { status, headers?, json }   sent as application/json; charset=utf-8
//   { status, headers?, body }   body is a string or a Buffer, sent as it is (set content-type in headers)
//   { status, headers? }         no body
//
// A handler that throws (or rejects) gets 500 { "error": "internal" }, and the error is logged with logger.error.
const http = require('node:http');

const MAX_JSON_BYTES = 64 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

function compile(pattern) {
  const names = [];
  const source = pattern.split('/').map((segment) => {
    if (!segment.startsWith(':')) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    names.push(segment.slice(1));
    return '([^/]+)';
  }).join('/');
  return { regex: new RegExp(`^${source}$`), names };
}

function readJson(raw) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    raw.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_JSON_BYTES) chunks.push(chunk);
    });
    raw.on('end', () => {
      if (size === 0 || size > MAX_JSON_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    raw.on('error', () => resolve(undefined));
  });
}

function send(res, response) {
  const headers = { ...(response.headers ?? {}) };
  let body = null;
  if (response.json !== undefined) {
    headers['content-type'] ??= 'application/json; charset=utf-8';
    body = JSON.stringify(response.json);
  } else if (response.body !== undefined && response.body !== null) {
    body = response.body;
  }
  res.writeHead(response.status ?? 200, headers);
  res.end(body ?? undefined);
}

function createApp({ logger = silentLogger } = {}) {
  const routes = [];

  async function handle(raw, res) {
    const url = new URL(raw.url, 'http://localhost');
    const path = url.pathname;
    try {
      for (const route of routes) {
        if (route.method !== raw.method) continue;
        const m = route.regex.exec(path);
        if (!m) continue;
        const params = {};
        try {
          route.names.forEach((name, i) => { params[name] = decodeURIComponent(m[i + 1]); });
        } catch {
          return send(res, { status: 400, json: { error: 'bad_request' } });
        }
        let bodyRead = false;
        const req = {
          method: raw.method,
          path,
          params,
          query: url.searchParams,
          headers: raw.headers,
          raw,
          json: () => {
            if (bodyRead) throw new Error('the request body was already read');
            bodyRead = true;
            return readJson(raw);
          },
        };
        const response = await route.handler(req);
        if (!response || typeof response !== 'object') throw new Error(`handler for ${route.method} ${route.pattern} returned no response`);
        return send(res, response);
      }
      return send(res, { status: 404, json: { error: 'not_found' } });
    } catch (error) {
      logger.error('unhandled error', { method: raw.method, path, error: String(error?.stack ?? error) });
      if (!res.headersSent) return send(res, { status: 500, json: { error: 'internal' } });
      res.destroy();
    }
  }

  return {
    route(method, pattern, handler) {
      routes.push({ method: method.toUpperCase(), pattern, handler, ...compile(pattern) });
      return this;
    },
    handle,
    server() {
      return http.createServer((req, res) => { handle(req, res); });
    },
  };
}

module.exports = { createApp };
