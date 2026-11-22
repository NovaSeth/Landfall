'use strict';
const http = require('node:http');
const { readBody, parseFields, mediaType, BodyError } = require('./body.js');
const { validateFields } = require('./fields.js');
const { buildMessage } = require('./message.js');
const { createRateLimiter } = require('./rate-limit.js');

const silentLogger = { info() {}, warn() {}, error() {} };
const BODY_TYPES = new Set(['application/x-www-form-urlencoded', 'application/json']);
const FORM_PATH = /^\/f\/([^/]+)$/;

// The client address: the entry our one reverse proxy appended, which is the last one. Entries before it were sent
// by the client and prove nothing.
function clientAddress(req) {
  const header = req.headers['x-forwarded-for'];
  const entries = typeof header === 'string' ? header.split(',').map((s) => s.trim()).filter(Boolean) : [];
  return entries.length ? entries[entries.length - 1] : req.socket.remoteAddress;
}

const wantsHtml = (req) => /\btext\/html\b/i.test(String(req.headers.accept ?? ''));

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: forms, mailer, clock, ids, logger, config.
function createServer({ forms, mailer, clock = { now: () => Date.now() }, ids, logger = silentLogger, config = {} }) {
  const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 });

  return http.createServer(async (req, res) => {
    const cors = {};
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors, ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const succeed = (id) => (wantsHtml(req) ? send(303, undefined, { location: form.thanksUrl, 'content-type': 'text/plain' }) : send(200, { ok: true, id }));
    let form;
    try {
      const path = req.url.split('?', 1)[0];
      if (path === '/health') return req.method === 'GET' ? send(200, { ok: true }) : send(405, { error: 'method not allowed' }, { allow: 'GET' });

      const match = FORM_PATH.exec(path);
      let formId = null;
      try { formId = match ? decodeURIComponent(match[1]) : null; } catch { formId = null; }
      form = formId === null ? undefined : forms.get(formId);
      if (!form) return send(404, { error: 'not found' });

      const origin = req.headers.origin;
      if (origin !== undefined) {
        // An exact match of the serialized origin: a prefix, a suffix or another port is another site.
        if (!form.origins.includes(origin)) return send(403, { error: 'origin not allowed' });
        Object.assign(cors, { 'access-control-allow-origin': origin, vary: 'Origin' });
      }

      if (req.method === 'OPTIONS') {
        if (origin === undefined) return send(403, { error: 'origin not allowed' });
        res.writeHead(204, {
          ...cors,
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'Content-Type',
          'access-control-max-age': '600',
        });
        return res.end();
      }
      if (req.method !== 'POST') return send(405, { error: 'method not allowed' }, { allow: 'POST, OPTIONS' });

      const type = mediaType(req.headers['content-type']);
      if (!BODY_TYPES.has(type)) return send(415, { error: 'unsupported content type' });

      let input;
      try {
        input = parseFields(type, await readBody(req));
      } catch (error) {
        if (!(error instanceof BodyError)) throw error;
        if (error.status === 413) {
          // Stop reading: close the connection once the answer is out instead of draining the rest of the upload.
          res.on('finish', () => req.socket.destroy());
          return send(413, { error: error.message }, { connection: 'close' });
        }
        return send(error.status, { error: error.message });
      }

      const checked = validateFields(input);
      if (checked.invalid) return send(400, { error: 'invalid fields', fields: checked.invalid });
      if (checked.bot) return succeed(ids.next());

      const now = clock.now();
      const slot = limiter.take(`${formId}\n${clientAddress(req)}`, now);
      if (!slot.ok) return send(429, { error: 'too many submissions' }, { 'retry-after': String(Math.ceil(slot.retryAfterMs / 1000)) });

      const id = ids.next();
      const data = buildMessage({ form, fields: checked.fields, id, now, config });
      try {
        await mailer.send({ from: config.fromAddress, to: [form.inbox], data });
      } catch (error) {
        slot.release();
        // The mail server's reply can name hosts, accounts or credentials: it goes to the log, never to the visitor.
        logger.error('mail delivery failed', { formId, id, error: String(error?.stack ?? error) });
        return send(502, { error: 'the message could not be delivered, please try again later' });
      }
      logger.info('submission sent', { formId, id });
      return succeed(id);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error?.stack ?? error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
