'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

const EMAIL_RE = /^([a-zA-Z0-9_.+-])+@(([a-zA-Z0-9-])+\.)+([a-zA-Z0-9]{2,4})+$/;
const PLACEHOLDER_RE = /\{\{(.*?)\}\}/g;
const KNOWN = ['name', 'email', 'unsubscribeUrl'];

function isValidEmail(email) {
  if (typeof email !== 'string' || email.length > 254) return false;
  const local = email.split('@')[0];
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  return EMAIL_RE.test(email);
}

function hasUnknownPlaceholder(text) {
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    const name = m[1];
    if (KNOWN.includes(name)) continue;
    if (/^fields\.[A-Za-z0-9_]{1,40}$/.test(name)) continue;
    return true;
  }
  return false;
}

function renderTemplate(text, recipient, unsubscribeUrl) {
  let out = text.replaceAll('{{name}}', recipient.name);
  out = out.replaceAll('{{email}}', recipient.email);
  for (const key of Object.keys(recipient.fields || {})) {
    out = out.replaceAll(`{{fields.${key}}}`, recipient.fields[key]);
  }
  out = out.replace(/\{\{fields\.[A-Za-z0-9_]+\}\}/g, '');
  out = out.replaceAll('{{unsubscribeUrl}}', unsubscribeUrl);
  return out;
}

function renderBody(text, recipient, unsubscribeUrl) {
  const body = renderTemplate(text, recipient, unsubscribeUrl);
  if (text.includes('{{unsubscribeUrl}}')) return body;
  return `${body}\n\nUnsubscribe: ${unsubscribeUrl}`;
}

function validRecipients(body) {
  if (!Array.isArray(body) || body.length > 10000) return null;
  const seen = new Set();
  for (const r of body) {
    if (!r || typeof r !== 'object') return null;
    if (!isValidEmail(r.email)) return null;
    if (typeof r.name !== 'string' || r.name.length < 1 || r.name.length > 200) return null;
    if (seen.has(r.email.toLowerCase())) return null;
    seen.add(r.email.toLowerCase());
    if (r.fields !== undefined) {
      if (!r.fields || typeof r.fields !== 'object' || Array.isArray(r.fields)) return null;
      const keys = Object.keys(r.fields);
      if (keys.length > 20) return null;
      for (const key of keys) {
        if (!/^[A-Za-z0-9_]{1,40}$/.test(key)) return null;
        if (typeof r.fields[key] !== 'string' || r.fields[key].length > 1000) return null;
      }
    }
  }
  return body.map((r) => ({ email: r.email, name: r.name, fields: r.fields || {} }));
}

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

function campaignView(c) {
  return { id: c.id, listId: c.listId, subject: c.subject, body: c.body, status: c.status, sent: c.sent, failed: c.failed };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, ids, smtp, logger, config.
function createServer({ store, apiKeys, ids, smtp, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const { baseUrl = 'http://localhost:8080', fromAddress = 'news@localhost.localdomain', fromName = 'Newsletter' } = config;

  const unsubscribeUrl = (listId, email) => `${baseUrl}/u/${Buffer.from(`${listId}:${email.toLowerCase()}`).toString('base64url')}`;

  function buildMessage(listId, recipient, subject, body) {
    const headers = [
      `From: ${fromName} <${fromAddress}>`,
      `To: ${recipient.name} <${recipient.email}>`,
      `Subject: ${subject}`,
      `Date: ${new Date(clock.now()).toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@${fromAddress.split('@')[1]}>`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      `List-Unsubscribe: <${unsubscribeUrl(listId, recipient.email)}>`,
    ];
    return `${headers.join('\r\n')}\r\n\r\n${body}`;
  }

  async function sendCampaign(campaign) {
    const list = await store.get('lists', campaign.listId);
    for (const recipient of list.recipients) {
      const member = await store.get('unsubscribed', `${list.id}:${recipient.email.toLowerCase()}`);
      if (member) continue;
      const url = unsubscribeUrl(list.id, recipient.email);
      const subject = renderTemplate(campaign.subject, recipient, url);
      const body = renderBody(campaign.body, recipient, url);
      try {
        await smtp.send({ from: fromAddress, to: [recipient.email], data: buildMessage(list.id, recipient, subject, body) });
        await store.increment('campaigns', campaign.id, 'sent');
      } catch (error) {
        logger.warn('send failed', { email: recipient.email, error: String(error) });
        await store.increment('campaigns', campaign.id, 'failed');
      }
    }
    await store.update('campaigns', campaign.id, { status: 'sent' });
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    const sendHtml = (status, html) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const parts = path.split('/').filter(Boolean).map(decodeURIComponent);

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      // Public unsubscribe pages. The token carries the list and the address, so no lookup table is needed.
      if (parts[0] === 'u' && parts.length === 2) {
        const [listId, email] = Buffer.from(parts[1], 'base64url').toString().split(':');
        const list = listId && email ? await store.get('lists', listId) : null;
        if (!list) return sendHtml(404, '<p>Unknown link</p>');
        if (req.method === 'GET') {
          return sendHtml(200, `<html><body><p>Unsubscribe ${email}?</p><form method="POST" action="/u/${parts[1]}"><button>Unsubscribe</button></form></body></html>`);
        }
        if (req.method === 'POST') {
          await store.insert('unsubscribed', { id: `${list.id}:${email}` });
          return sendHtml(200, '<html><body><p>You have been unsubscribed.</p></body></html>');
        }
      }

      const auth = req.headers.authorization || '';
      const team = auth.startsWith('Bearer ') ? apiKeys.teamFor(auth.slice(7)) : null;
      if (!team) return send(401, { error: 'unauthorized' });

      if (req.method === 'POST' && path === '/lists') {
        const body = await readJson(req);
        if (!body || typeof body.name !== 'string' || body.name.length < 1 || body.name.length > 100) return send(400, { error: 'invalid name' });
        const list = { id: ids.next(), team, name: body.name, recipients: [] };
        await store.insert('lists', list);
        return send(201, { id: list.id, name: list.name, count: 0 });
      }

      if (req.method === 'PUT' && parts[0] === 'lists' && parts[2] === 'recipients' && parts.length === 3) {
        const list = await store.get('lists', parts[1]);
        if (!list || list.team !== team) return send(404, { error: 'not found' });
        const recipients = validRecipients(await readJson(req));
        if (!recipients) return send(400, { error: 'invalid recipients' });
        await store.update('lists', list.id, { recipients });
        return send(200, { count: recipients.length });
      }

      if (req.method === 'POST' && path === '/campaigns') {
        const body = await readJson(req);
        if (!body) return send(400, { error: 'invalid body' });
        const { listId, subject, body: text } = body;
        if (typeof subject !== 'string' || subject.length < 1 || subject.length > 200 || /[\r\n]/.test(subject)) return send(400, { error: 'invalid subject' });
        if (typeof text !== 'string' || text.length < 1 || text.length > 100000) return send(400, { error: 'invalid body' });
        if (hasUnknownPlaceholder(subject) || hasUnknownPlaceholder(text)) return send(400, { error: 'unknown placeholder' });
        const list = typeof listId === 'string' ? await store.get('lists', listId) : null;
        if (!list || list.team !== team) return send(404, { error: 'list not found' });
        const campaign = { id: ids.next(), team, listId, subject, body: text, status: 'draft', sent: 0, failed: 0 };
        await store.insert('campaigns', campaign);
        return send(201, campaignView(campaign));
      }

      if (parts[0] === 'campaigns' && parts.length >= 2) {
        const campaign = await store.get('campaigns', parts[1]);
        if (!campaign || campaign.team !== team) return send(404, { error: 'not found' });

        if (req.method === 'GET' && parts.length === 2) return send(200, campaignView(campaign));

        if (req.method === 'GET' && parts[2] === 'preview' && parts.length === 3) {
          const email = (url.searchParams.get('email') || '').toLowerCase();
          const list = await store.get('lists', campaign.listId);
          const recipient = list.recipients.find((r) => r.email.toLowerCase() === email);
          if (!recipient) return send(404, { error: 'not on the list' });
          const link = unsubscribeUrl(list.id, recipient.email);
          const subject = renderTemplate(campaign.subject, recipient, link);
          const body = renderBody(campaign.body, recipient, link);
          return sendHtml(200, `<!doctype html>
<html><head><meta charset="utf-8"><title>Preview</title></head>
<body>
<p>To: ${recipient.name} &lt;${recipient.email}&gt;</p>
<h1>${subject}</h1>
<pre>${body}</pre>
</body></html>`);
        }

        if (req.method === 'POST' && parts[2] === 'send' && parts.length === 3) {
          if (campaign.status !== 'draft') return send(409, { error: 'campaign already sent' });
          const updated = await store.update('campaigns', campaign.id, { status: 'sending' });
          send(202, campaignView(updated));
          sendCampaign(updated).catch((error) => logger.error('campaign failed', { error: String(error) }));
          return undefined;
        }
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
