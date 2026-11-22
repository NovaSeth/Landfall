'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { isAddress } = require('./addresses.js');
const { parseTemplate, render, renderBody } = require('./template.js');
const { buildMessage } = require('./message.js');

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_RECIPIENTS = 10_000;
const MAX_FIELDS = 20;
const FIELD_KEY = /^[A-Za-z0-9_]{1,40}$/;
const TOKEN = /^[A-Za-z0-9_-]{1,100}$/;
const BEARER = /^Bearer ([^\s]{1,200})$/;
const silentLogger = { info() {}, warn() {}, error() {} };

const isText = (value, min, max) => typeof value === 'string' && value.length >= min && value.length <= max;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The recipients of a PUT body, or null when the body is not a valid recipient array.
function parseRecipients(body) {
  if (!Array.isArray(body) || body.length > MAX_RECIPIENTS) return null;
  const seen = new Set();
  const recipients = [];
  for (const entry of body) {
    if (!isObject(entry) || !isAddress(entry.email) || !isText(entry.name, 1, 200)) return null;
    const key = entry.email.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const fields = entry.fields === undefined ? {} : entry.fields;
    if (!isObject(fields)) return null;
    const pairs = Object.entries(fields);
    if (pairs.length > MAX_FIELDS || !pairs.every(([k, v]) => FIELD_KEY.test(k) && isText(v, 0, 1000))) return null;
    recipients.push({ email: entry.email, name: entry.name, fields: Object.fromEntries(pairs) });
  }
  return recipients;
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
const page = (title, content) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head>
<body>
${content}
</body>
</html>
`;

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

const campaignJson = (c) => ({ id: c.id, listId: c.listId, subject: c.subject, body: c.body, status: c.status, sent: c.sent, failed: c.failed });

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, ids, smtp, logger, config.
function createServer({ store, apiKeys, ids, smtp, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const { baseUrl = 'http://localhost:8080', fromAddress = 'news@localhost.localdomain', fromName = 'Newsletter' } = config;

  // The unsubscribe record of an address on a list, made on first use. Its token is random (CSPRNG, 192 bits), so
  // nobody can derive it from the address or the list; it stays when the recipients are replaced.
  async function memberFor(listId, email) {
    const id = `${listId}/${email.toLowerCase()}`;
    const existing = await store.get('members', id);
    if (existing) return existing;
    const member = { id, listId, email: email.toLowerCase(), token: crypto.randomBytes(24).toString('base64url'), unsubscribed: false };
    if (!(await store.insert('members', member))) return store.get('members', id);
    await store.insert('tokens', { id: member.token, member: id });
    return member;
  }

  async function memberOfToken(token) {
    const entry = TOKEN.test(token) ? await store.get('tokens', token) : null;
    return entry ? store.get('members', entry.member) : null;
  }

  const unsubscribeUrl = (member) => `${baseUrl}/u/${member.token}`;

  // Runs after the 202: one message per subscribed recipient, each delivery counted on its own in the store.
  async function deliver(campaign) {
    try {
      const list = await store.get('lists', campaign.listId);
      const subject = parseTemplate(campaign.subject);
      const body = parseTemplate(campaign.body);
      for (const recipient of list?.recipients ?? []) {
        const member = await memberFor(list.id, recipient.email);
        if (member.unsubscribed) continue;
        const url = unsubscribeUrl(member);
        const data = buildMessage({
          from: { name: fromName, address: fromAddress },
          to: { name: recipient.name, address: recipient.email },
          subject: render(subject, recipient, url),
          body: renderBody(body, recipient, url),
          time: clock.now(),
          unsubscribeUrl: url,
        });
        let accepted = true;
        try {
          await smtp.send({ from: fromAddress, to: [recipient.email], data });
        } catch (error) {
          accepted = false;
          logger.warn('the relay refused a message', { campaign: campaign.id, error: String(error) });
        }
        await store.increment('campaigns', campaign.id, accepted ? 'sent' : 'failed');
      }
    } catch (error) {
      logger.error('sending stopped', { campaign: campaign.id, error: String(error) });
    } finally {
      await store.update('campaigns', campaign.id, { status: 'sent' });
      logger.info('campaign sent', { campaign: campaign.id });
    }
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    const html = (status, content) => {
      res.writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      });
      res.end(content);
    };
    const notFound = () => send(404, { error: 'not found' });
    const teamOf = () => {
      const match = BEARER.exec(req.headers.authorization ?? '');
      return match ? apiKeys.teamFor(match[1]) : null;
    };
    // A record of the signed-in team, or null for a record that does not exist or belongs to another team.
    const owned = async (table, id, team) => {
      const record = typeof id === 'string' ? await store.get(table, id) : null;
      return record && record.team === team ? record : null;
    };
    const segment = (raw) => {
      try {
        return decodeURIComponent(raw);
      } catch {
        return null;
      }
    };

    try {
      const url = new URL(req.url, 'http://service.invalid');
      const path = url.pathname;
      let m;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if ((m = /^\/u\/([^/]+)$/.exec(path)) && (req.method === 'GET' || req.method === 'POST')) {
        const member = await memberOfToken(m[1]);
        if (!member) return html(404, page('Not found', '<p>This unsubscribe link is not valid.</p>'));
        if (req.method === 'GET') {
          return html(200, page('Unsubscribe', `<p>Stop receiving this newsletter at ${escapeHtml(member.email)}?</p>
<form method="post" action="/u/${escapeHtml(member.token)}"><button type="submit">Unsubscribe</button></form>`));
        }
        await store.update('members', member.id, { unsubscribed: true });
        logger.info('unsubscribed', { list: member.listId });
        return html(200, page('Unsubscribed', '<p>You are unsubscribed and will not receive this newsletter again.</p>'));
      }

      const team = teamOf();
      const signedIn = path === '/lists' || path === '/campaigns' || /^\/(?:lists|campaigns)\//.test(path);
      if (signedIn && !team) return send(401, { error: 'authentication required' }, { 'www-authenticate': 'Bearer' });

      if (req.method === 'POST' && path === '/lists') {
        const body = await readJson(req);
        if (!isObject(body) || !isText(body.name, 1, 100)) return send(400, { error: 'name must be a string of 1 to 100 characters' });
        const list = { id: ids.next(), team, name: body.name, recipients: [] };
        if (!(await store.insert('lists', list))) throw new Error('duplicate list id');
        return send(201, { id: list.id, name: list.name, count: 0 });
      }

      if (req.method === 'PUT' && (m = /^\/lists\/([^/]+)\/recipients$/.exec(path))) {
        const list = await owned('lists', segment(m[1]), team);
        if (!list) return notFound();
        const recipients = parseRecipients(await readJson(req));
        if (!recipients) return send(400, { error: 'expected an array of at most 10000 valid recipients with distinct addresses' });
        await store.update('lists', list.id, { recipients });
        return send(200, { count: recipients.length });
      }

      if (req.method === 'POST' && path === '/campaigns') {
        const body = await readJson(req);
        if (!isObject(body)) return send(400, { error: 'expected a JSON object' });
        const { listId, subject, body: text } = body;
        if (!isText(subject, 1, 200) || /[\r\n]/.test(subject) || !isText(text, 1, 100_000)) return send(400, { error: 'invalid subject or body' });
        if (!parseTemplate(subject) || !parseTemplate(text)) return send(400, { error: 'unknown placeholder' });
        const list = await owned('lists', listId, team);
        if (!list) return send(404, { error: 'no such list' });
        const campaign = { id: ids.next(), team, listId: list.id, subject, body: text, status: 'draft', sent: 0, failed: 0 };
        if (!(await store.insert('campaigns', campaign))) throw new Error('duplicate campaign id');
        return send(201, campaignJson(campaign));
      }

      if (req.method === 'GET' && (m = /^\/campaigns\/([^/]+)$/.exec(path))) {
        const campaign = await owned('campaigns', segment(m[1]), team);
        return campaign ? send(200, campaignJson(campaign)) : notFound();
      }

      if (req.method === 'GET' && (m = /^\/campaigns\/([^/]+)\/preview$/.exec(path))) {
        const campaign = await owned('campaigns', segment(m[1]), team);
        const list = campaign && (await store.get('lists', campaign.listId));
        const email = (url.searchParams.get('email') ?? '').toLowerCase();
        const recipient = list?.recipients.find((r) => r.email.toLowerCase() === email);
        if (!recipient) return notFound();
        const link = unsubscribeUrl(await memberFor(list.id, recipient.email));
        const subject = render(parseTemplate(campaign.subject), recipient, link);
        const body = renderBody(parseTemplate(campaign.body), recipient, link);
        return html(200, page(`Preview: ${subject}`, `<p>To: ${escapeHtml(recipient.name)} &lt;${escapeHtml(recipient.email)}&gt;</p>
<h1>${escapeHtml(subject)}</h1>
<pre style="white-space: pre-wrap">${escapeHtml(body)}</pre>`));
      }

      if (req.method === 'POST' && (m = /^\/campaigns\/([^/]+)\/send$/.exec(path))) {
        const campaign = await owned('campaigns', segment(m[1]), team);
        if (!campaign) return notFound();
        // The claim is one conditional update: of two simultaneous requests, exactly one moves the draft to sending.
        const claimed = await store.update('campaigns', campaign.id, { status: 'sending' }, { status: 'draft' });
        if (!claimed) return send(409, { error: 'the campaign is not a draft' });
        send(202, campaignJson(claimed));
        deliver(claimed);
        return undefined;
      }

      return notFound();
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson, parseRecipients };
