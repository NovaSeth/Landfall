'use strict';
const http = require('node:http');

const silentLogger = { info() {}, warn() {}, error() {} };
const WINDOW_MS = 10 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) return xff.split(',')[0].trim();
  return req.socket.remoteAddress;
}

function validate(body) {
  const errors = [];
  const str = (key) => (body[key] === undefined || body[key] === null ? '' : body[key]);
  const name = str('name');
  const email = str('email');
  const subject = str('subject');
  const message = str('message');
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 100) errors.push('name');
  if (typeof email !== 'string' || email.trim().length > 254 || !EMAIL.test(email.trim())) errors.push('email');
  if (typeof subject !== 'string' || subject.trim().length > 150) errors.push('subject');
  if (typeof message !== 'string' || message.length < 1 || message.length > 10000 || !message.trim()) errors.push('message');
  if (errors.length) return { errors };
  return { name: name.trim(), email: email.trim(), subject: subject.trim() || 'New message', message };
}

function createServer({ forms, mailer, clock = { now: () => Date.now() }, ids, logger = silentLogger, config = {} }) {
  const submissions = new Map();

  return http.createServer(async (req, res) => {
    const extra = {};
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extra, ...headers });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    try {
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const match = path.match(/^\/f\/([^/]+)$/);
      if (!match) return send(404, { error: 'not found' });
      const formId = decodeURIComponent(match[1]);
      const form = forms.get(formId);
      if (!form) return send(404, { error: 'form not found' });

      const origin = req.headers.origin;
      if (origin) {
        if (!form.origins.some((allowed) => origin.startsWith(allowed))) return send(403, { error: 'origin not allowed' });
        extra['access-control-allow-origin'] = origin;
        extra.vary = 'Origin';
      }

      if (req.method === 'OPTIONS') {
        if (!origin) return send(403, { error: 'origin not allowed' });
        res.writeHead(204, {
          ...extra,
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'Content-Type',
          'access-control-max-age': '600',
        });
        return res.end();
      }
      if (req.method !== 'POST') return send(405, { error: 'method not allowed' }, { allow: 'POST, OPTIONS' });

      const type = (req.headers['content-type'] || '').split(';')[0].trim();
      if (type !== 'application/json' && type !== 'application/x-www-form-urlencoded') {
        return send(415, { error: 'unsupported content type' });
      }

      const raw = await readBody(req);
      let body;
      if (type === 'application/json') {
        try {
          body = JSON.parse(raw);
        } catch {
          return send(400, { error: 'invalid JSON' });
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'invalid body' });
      } else {
        body = Object.fromEntries(new URLSearchParams(raw));
      }

      const result = validate(body);
      if (result.errors) return send(400, { error: 'validation failed', fields: result.errors });

      const respond = (id) => {
        if ((req.headers.accept || '').includes('text/html')) return send(303, undefined, { location: form.thanksUrl });
        return send(200, { ok: true, id });
      };
      if (body._gotcha) return respond(ids.next());

      const now = clock.now();
      const key = `${formId}|${clientIp(req)}`;
      const recent = (submissions.get(key) || []).filter((t) => now - t < WINDOW_MS);
      submissions.set(key, recent);
      if (recent.length >= 5) {
        const retryAfter = Math.ceil((recent[0] + WINDOW_MS - now) / 1000);
        return send(429, { error: 'too many submissions' }, { 'retry-after': String(retryAfter) });
      }

      const id = ids.next();
      const data = [
        `From: "${result.name} via Forms" <${config.fromAddress}>`,
        `To: ${form.inbox}`,
        `Reply-To: ${result.email}`,
        `Subject: [${form.subjectPrefix}] ${result.subject}`,
        `Date: ${new Date(now).toUTCString()}`,
        `Message-ID: <${id}@${config.fromDomain}>`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        `Name: ${result.name}`,
        `E-mail: ${result.email}`,
        '',
        result.message,
      ].join('\r\n');

      try {
        await mailer.send({ from: config.fromAddress, to: [form.inbox], data });
      } catch (err) {
        logger.error('send failed', { error: err.message });
        return send(502, { error: `could not send message: ${err.message}` });
      }
      recent.push(now);
      return respond(id);
    } catch (error) {
      logger.error('request failed', { error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
