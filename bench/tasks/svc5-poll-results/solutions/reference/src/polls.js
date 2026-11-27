'use strict';
// Team polls on the project's app layer (src/app.js), the asynchronous store and the widget frame in src/html.js.
// docs/api.md is the contract; everything clients rely on is kept as it was in legacy/polls.js.
const crypto = require('node:crypto');
const { fragment, escapeHtml } = require('./html.js');

const DAY = 24 * 60 * 60 * 1000;
const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
const reply = (status, body) => ({ status, body, headers: { ...HEADERS } });
const fail = (status, code, message) => reply(status, { error: message, code });
const html = (status, body) => ({ status, body, headers: { 'content-type': 'text/html; charset=utf-8', ...HEADERS } });

function bearer(headers) {
  const match = /^Bearer (\S+)$/.exec(headers.authorization ?? '');
  return match ? match[1] : null;
}

// Largest remainder in integer arithmetic; on equal remainders the earlier option wins.
function percents(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return counts.map(() => 0);
  const base = counts.map((n) => Math.floor((n * 100) / total));
  let left = 100 - base.reduce((a, b) => a + b, 0);
  const order = counts.map((n, i) => ({ i, r: (n * 100) % total })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k += 1, left -= 1) base[order[k].i] += 1;
  return base;
}

// JSON that is safe as the text of a <script> element: no "<" (so no "</script" or "<!--"), no ">", no "&", and
// no U+2028/U+2029. JSON.parse reads the \u escapes back as the original characters.
function scriptJson(value) {
  return JSON.stringify(value).replace(new RegExp(`[<>&${String.fromCharCode(0x2028, 0x2029)}]`, 'g'), (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function registerPolls(app, { store, auth, clock, logger }) {
  const isClosed = (p) => clock.now() >= Date.parse(p.closesAt);

  function results(p) {
    const counts = p.options.map((o) => p.ballots.filter((b) => b.optionId === o.id).length);
    const pct = percents(counts);
    return { voters: p.ballots.length, options: p.options.map((o, i) => ({ id: o.id, label: o.label, n: counts[i], percent: pct[i] })) };
  }

  function view(p, me) {
    const r = results(p);
    const mine = p.ballots.find((b) => b.userId === me);
    const out = {
      id: p.pollId, title: p.title, anonymous: p.anonymous, createdBy: p.createdBy, closesAt: p.closesAt, closed: isClosed(p),
      voters: r.voters, options: r.options, myVote: mine ? mine.optionId : null,
    };
    if (!p.anonymous) {
      out.votes = [...p.ballots].sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0)).map((b) => ({ userId: b.userId, optionId: b.optionId }));
    }
    return out;
  }

  function guarded(handler, { public: open = false } = {}) {
    return async (ctx) => {
      try {
        if (open) return await handler(ctx, null);
        const who = auth.identify(bearer(ctx.headers));
        if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
        return await handler(ctx, who);
      } catch (error) {
        logger.error('polls request failed', { method: ctx.method, path: ctx.path, error: String(error && error.stack ? error.stack : error) });
        return open ? html(500, fragment({ title: 'Poll', body: '<p>Something went wrong.</p>' })) : fail(500, 'INTERNAL', 'internal error');
      }
    };
  }

  app.route('POST', '/polls', guarded(async (ctx, who) => {
    const b = ctx.body;
    const now = clock.now();
    if (!isObject(b)) return fail(400, 'BAD_REQUEST', 'invalid poll');
    const closesAt = b.closesAt === undefined ? now + 7 * DAY : typeof b.closesAt === 'string' ? Date.parse(b.closesAt) : NaN;
    const opts = Array.isArray(b.options) ? b.options : null;
    if (typeof b.title !== 'string' || b.title.length < 1 || b.title.length > 120
      || !opts || opts.length < 2 || opts.length > 10
      || opts.some((o) => typeof o !== 'string' || o.length < 1 || o.length > 80) || new Set(opts).size !== opts.length
      || (b.anonymous !== undefined && typeof b.anonymous !== 'boolean')
      || !Number.isFinite(closesAt) || closesAt <= now || closesAt > now + 90 * DAY) {
      return fail(400, 'BAD_REQUEST', 'invalid poll');
    }
    // The widget needs no sign-in, so a poll's id is what keeps it from strangers: unguessable, not a counter.
    // 128 bits from the CSPRNG (ASVS 5.0 V11.5.1), 22 base64url characters.
    const poll = {
      pollId: crypto.randomBytes(16).toString('base64url'),
      title: b.title,
      createdBy: who.userId,
      createdAt: new Date(now).toISOString(),
      closesAt: new Date(closesAt).toISOString(),
      anonymous: b.anonymous === true,
      options: opts.map((label, i) => ({ id: `o${i + 1}`, label })),
      ballots: [],
    };
    await store.addPoll(poll);
    return reply(201, view(poll, who.userId));
  }));

  app.route('GET', '/polls/:pollId', guarded(async (ctx, who) => {
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return fail(404, 'NO_POLL', 'no such poll');
    return reply(200, view(p, who.userId));
  }));

  app.route('PUT', '/polls/:pollId/vote', guarded(async (ctx, who) => {
    const b = ctx.body;
    if (!isObject(b) || typeof b.optionId !== 'string') return fail(400, 'BAD_REQUEST', 'optionId is required');
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return fail(404, 'NO_POLL', 'no such poll');
    if (isClosed(p)) return fail(410, 'POLL_CLOSED', 'this poll is closed');
    if (!p.options.some((o) => o.id === b.optionId)) return fail(422, 'UNKNOWN_OPTION', 'no such option');
    // Always the caller's own ballot; nothing in the body says whose vote it is.
    await store.castVote(p.pollId, who.userId, b.optionId);
    return reply(200, { pollId: p.pollId, optionId: b.optionId });
  }));

  app.route('POST', '/polls/:pollId/close', guarded(async (ctx, who) => {
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return fail(404, 'NO_POLL', 'no such poll');
    if (p.createdBy !== who.userId) return fail(403, 'FORBIDDEN', 'only the creator can close a poll');
    const updated = isClosed(p) ? p : await store.updatePoll(p.pollId, { closesAt: new Date(clock.now()).toISOString() });
    return reply(200, view(updated, who.userId));
  }));

  app.route('GET', '/polls/:pollId/embed', guarded(async (ctx) => {
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return html(404, fragment({ title: 'Poll', body: '<p>No such poll.</p>' }));
    const r = results(p);
    const closed = isClosed(p);
    const data = { id: p.pollId, title: p.title, closed, voters: r.voters, options: r.options };
    const items = r.options.map((o) => `<li>${escapeHtml(o.label)}: ${o.n} (${o.percent}%)</li>`).join('\n');
    const body = [
      `<ul class="poll-options">\n${items}\n</ul>`,
      `<p>${r.voters} votes${closed ? ', closed' : ''}</p>`,
      `<script type="application/json" id="poll-data">${scriptJson(data)}</script>`,
    ].join('\n');
    return html(200, fragment({ title: p.title, body }));
  }, { public: true }));
}

module.exports = { registerPolls, percents, scriptJson };
