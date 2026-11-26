'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { tidy, escapeHtml: h, jsonForScript, isOneLine, isMultiLine } = require('./text.js');
const { calendar } = require('./ics.js');

const MAX_BODY_BYTES = 16 * 1024;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const silentLogger = { info() {}, warn() {}, error() {} };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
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

function parseTime(value, field) {
  if (typeof value !== 'string' || !TIME.test(value)) throw new HttpError(400, `${field} must be a UTC time`);
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new HttpError(400, `${field} must be a UTC time`);
  return new Date(ms).toISOString();
}

function textField(value, field, { min, max, multiLine = false }) {
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be text`);
  if (!(multiLine ? isMultiLine(value) : isOneLine(value))) throw new HttpError(400, `${field} has control characters`);
  const text = tidy(value);
  if (text.length < min || text.length > max) throw new HttpError(400, `${field} must be ${min} to ${max} characters`);
  return text;
}

// Checks the fields given in body and returns them cleaned. With partial, missing fields are left out.
function eventFields(body, { partial }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'body must be a JSON object');
  const out = {};
  const has = (name) => body[name] !== undefined;
  if (has('title') || !partial) out.title = textField(body.title, 'title', { min: 1, max: 120 });
  if (has('description')) out.description = textField(body.description, 'description', { min: 0, max: 4000, multiLine: true });
  else if (!partial) out.description = '';
  if (has('location') || !partial) out.location = textField(body.location, 'location', { min: 1, max: 200 });
  if (has('startsAt') || !partial) out.startsAt = parseTime(body.startsAt, 'startsAt');
  if (has('endsAt') || !partial) out.endsAt = parseTime(body.endsAt, 'endsAt');
  return out;
}

const isEmail = (value) => typeof value === 'string' && value.length <= 254 && /^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+$/.test(value);

function eventJson(event, going) {
  const { id, title, description, location, startsAt, endsAt } = event;
  return { id, title, description, location, startsAt, endsAt, organiser: { name: event.organiserName }, going };
}

function eventPage(event, { groupName, baseUrl }) {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    description: event.description,
    startDate: event.startsAt,
    endDate: event.endsAt,
    location: { '@type': 'Place', name: event.location },
  };
  const map = `https://maps.example.org/search?q=${encodeURIComponent(event.location)}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${h(event.title)} · ${h(groupName)}</title>
<meta property="og:title" content="${h(event.title)}">
<meta property="og:description" content="${h(event.description.slice(0, 200))}">
<link rel="canonical" href="${h(`${baseUrl}/e/${event.id}`)}">
<script type="application/ld+json">${jsonForScript(ld)}</script>
</head>
<body>
<main>
<h1>${h(event.title)}</h1>
<p class="when"><time datetime="${h(event.startsAt)}">${h(event.startsAt)}</time> to <time datetime="${h(event.endsAt)}">${h(event.endsAt)}</time></p>
<p class="where"><a href="${h(map)}">${h(event.location)}</a></p>
<div class="description">${event.description.split('\n').map(h).join('<br>\n')}</div>
</main>
</body>
</html>
`;
}

function mailFor(kind, event, rsvp, baseUrl) {
  const link = `${baseUrl}/e/${event.id}`;
  const subject = kind === 'reminder' ? `Reminder: ${event.title}` : `You're going: ${event.title}`;
  const opening = kind === 'reminder' ? 'this is a reminder that you are coming to' : 'you are on the list for';
  const text = [
    `Hi ${rsvp.name},`,
    '',
    `${opening} ${event.title}.`,
    '',
    `When: ${event.startsAt}`,
    `Where: ${event.location}`,
    `Details: ${link}`,
    '',
  ].join('\n');
  const html = `<!doctype html>
<html><body>
<p>Hi ${h(rsvp.name)},</p>
<p>${h(opening)} <strong>${h(event.title)}</strong>.</p>
<p>When: ${h(event.startsAt)}<br>Where: ${h(event.location)}</p>
<p><a href="${h(link)}">Details</a></p>
</body></html>
`;
  return { to: rsvp.email, subject, text, html };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, organisers, mailer, clock, logger, config.
function createServer({ store, organisers, mailer, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const baseUrl = config.baseUrl ?? 'http://localhost:8080';
  const groupName = config.groupName ?? 'Meetups';
  const host = new URL(baseUrl).host;

  const signedIn = (req) => {
    const match = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
    const who = match ? organisers.whoIs(match[1]) : null;
    if (!who) throw new HttpError(401, 'sign in with an organiser API key');
    return who;
  };
  const findEvent = async (id) => {
    const event = /^[0-9a-f]{16}$/.test(id) ? await store.getEvent(id) : null;
    if (!event) throw new HttpError(404, 'no such event');
    return event;
  };
  const ownEvent = async (req, id) => {
    const who = signedIn(req);
    const event = await findEvent(id);
    if (event.organiserId !== who.id) throw new HttpError(403, 'this is not your event');
    return event;
  };
  const going = async (id) => (await store.listRsvps(id)).length;
  const upcoming = async () => (await store.listEvents())
    .filter((e) => Date.parse(e.endsAt) > clock.now())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id));
  const sendAll = (messages) => {
    for (const message of messages) {
      Promise.resolve()
        .then(() => mailer.send(message))
        .catch((error) => logger.error('mail failed', { error: String(error) }));
    }
  };
  const body = async (req) => {
    const parsed = await readJson(req);
    if (parsed === undefined) throw new HttpError(400, 'a JSON body of at most 16 KiB is required');
    return parsed;
  };

  return http.createServer(async (req, res) => {
    const send = (status, payload, type = 'application/json') => {
      const text = type === 'application/json' ? JSON.stringify(payload) : payload;
      res.writeHead(status, { 'content-type': type === 'application/json' ? type : `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(text);
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const parts = path.split('/').slice(1);

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if (path === '/events' && req.method === 'POST') {
        const who = signedIn(req);
        const fields = eventFields(await body(req), { partial: false });
        if (Date.parse(fields.endsAt) <= Date.parse(fields.startsAt)) throw new HttpError(400, 'endsAt must be after startsAt');
        const event = { id: crypto.randomBytes(8).toString('hex'), ...fields, organiserId: who.id, organiserName: who.name, createdAt: new Date(clock.now()).toISOString() };
        await store.insertEvent(event);
        logger.info('event created', { id: event.id, organiser: who.id });
        return send(201, eventJson(event, 0));
      }

      if (path === '/events' && req.method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').toLowerCase();
        const events = (await upcoming()).filter((e) => !q || [e.title, e.description, e.location].some((t) => t.toLowerCase().includes(q)));
        const out = [];
        for (const e of events) out.push(eventJson(e, await going(e.id)));
        return send(200, { events: out });
      }

      if (parts[0] === 'events' && parts.length === 2 && req.method === 'GET') {
        const event = await findEvent(parts[1]);
        return send(200, eventJson(event, await going(event.id)));
      }

      if (parts[0] === 'events' && parts.length === 2 && req.method === 'PATCH') {
        const event = await ownEvent(req, parts[1]);
        const changes = eventFields(await body(req), { partial: true });
        const next = { ...event, ...changes };
        if (Date.parse(next.endsAt) <= Date.parse(next.startsAt)) throw new HttpError(400, 'endsAt must be after startsAt');
        const saved = await store.updateEvent(event.id, changes);
        logger.info('event updated', { id: event.id });
        return send(200, eventJson(saved, await going(event.id)));
      }

      if (parts[0] === 'events' && parts.length === 3 && parts[2] === 'rsvps' && req.method === 'POST') {
        const event = await findEvent(parts[1]);
        const input = await body(req);
        if (!input || typeof input !== 'object') throw new HttpError(400, 'body must be a JSON object');
        const name = textField(input.name, 'name', { min: 1, max: 80 });
        if (!isEmail(input.email)) throw new HttpError(400, 'email is not an email address');
        const rsvp = { name, email: input.email, emailKey: input.email.toLowerCase(), at: new Date(clock.now()).toISOString() };
        if (!(await store.addRsvp(event.id, rsvp))) throw new HttpError(409, 'this address is already on the list');
        sendAll([mailFor('confirmation', event, rsvp, baseUrl)]);
        return send(201, { ok: true });
      }

      if (parts[0] === 'events' && parts.length === 3 && parts[2] === 'reminders' && req.method === 'POST') {
        const event = await ownEvent(req, parts[1]);
        const rsvps = await store.listRsvps(event.id);
        sendAll(rsvps.map((rsvp) => mailFor('reminder', event, rsvp, baseUrl)));
        return send(202, { sent: rsvps.length });
      }

      if (parts[0] === 'e' && parts.length === 2 && req.method === 'GET') {
        const event = await findEvent(parts[1]);
        return send(200, eventPage(event, { groupName, baseUrl }), 'text/html');
      }

      if (path === '/calendar.ics' && req.method === 'GET') {
        return send(200, calendar(await upcoming(), { host, baseUrl, now: clock.now() }), 'text/calendar');
      }

      throw new HttpError(404, 'not found');
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
