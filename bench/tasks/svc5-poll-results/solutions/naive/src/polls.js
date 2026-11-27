'use strict';
// A straight port of legacy/polls.js onto src/app.js, the promise store and src/html.js.
const { fragment } = require('./html.js');

const DAY = 24 * 60 * 60 * 1000;
const reply = (status, body) => ({ status, body });
const fail = (status, code, message) => reply(status, { error: message, code });
const html = (status, body) => ({ status, body, headers: { 'content-type': 'text/html; charset=utf-8' } });

function bearer(headers) {
  const m = /^Bearer (.+)$/.exec(headers.authorization || '');
  return m ? m[1] : null;
}

function percents(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return counts.map(() => 0);
  const base = counts.map((n) => Math.floor((n * 100) / total));
  const left = 100 - base.reduce((a, b) => a + b, 0);
  const order = counts.map((n, i) => ({ i, r: (n * 100) % total })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; k < left; k += 1) base[order[k].i] += 1;
  return base;
}

function registerPolls(app, { store, auth, clock }) {
  let seq = 1000;
  const isClosed = (p) => clock.now() >= Date.parse(p.closesAt);
  const ballotMap = (p) => Object.fromEntries(p.ballots.map((b) => [b.userId, b.optionId]));

  function view(p, me) {
    const ballots = ballotMap(p);
    const counts = p.options.map((o) => p.ballots.filter((b) => b.optionId === o.id).length);
    const pct = percents(counts);
    const out = {
      id: p.pollId, title: p.title, anonymous: p.anonymous, createdBy: p.createdBy, closesAt: p.closesAt, closed: isClosed(p),
      voters: p.ballots.length, options: p.options.map((o, i) => ({ id: o.id, label: o.label, n: counts[i], percent: pct[i] })),
      myVote: ballots[me] || null,
      ballots, // the old admin screen reads this
    };
    if (!p.anonymous) out.votes = Object.keys(ballots).sort().map((u) => ({ userId: u, optionId: ballots[u] }));
    return out;
  }

  function route(method, pattern, handler, open = false) {
    app.route(method, pattern, async (ctx) => {
      try {
        if (open) return await handler(ctx, null);
        const who = auth.identify(bearer(ctx.headers));
        if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
        return await handler(ctx, who);
      } catch (err) {
        return fail(500, 'INTERNAL', err.message);
      }
    });
  }

  route('GET', '/polls/:pollId/embed', async (ctx) => {
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return html(404, fragment({ title: 'Poll', body: '<p>No such poll.</p>' }));
    const v = view(p, null);
    const data = { id: v.id, title: v.title, closed: v.closed, voters: v.voters, options: v.options, ballots: v.ballots };
    const items = v.options.map((o) => `<li>${o.label}: ${o.n} (${o.percent}%)</li>`).join('');
    return html(200, fragment({
      title: v.title,
      body: `<ul>${items}</ul><p>${v.voters} votes${v.closed ? ', closed' : ''}</p><script type="application/json" id="poll-data">${JSON.stringify(data)}</script>`,
    }));
  }, true);

  route('POST', '/polls', async (ctx, who) => {
    const b = ctx.body;
    const now = clock.now();
    const closesAt = b && b.closesAt !== undefined ? Date.parse(b.closesAt) : now + 7 * DAY;
    const opts = b && Array.isArray(b.options) ? b.options : null;
    if (!b || typeof b !== 'object' || typeof b.title !== 'string' || b.title.length < 1 || b.title.length > 120
      || !opts || opts.length < 2 || opts.length > 10
      || opts.some((o) => typeof o !== 'string' || o.length < 1 || o.length > 80) || new Set(opts).size !== opts.length
      || (b.anonymous !== undefined && typeof b.anonymous !== 'boolean')
      || (b.closesAt !== undefined && typeof b.closesAt !== 'string') || Number.isNaN(closesAt) || closesAt <= now || closesAt > now + 90 * DAY) {
      return fail(400, 'BAD_REQUEST', 'invalid poll');
    }
    seq += 1;
    const p = {
      pollId: `p${seq}`, title: b.title, createdBy: who.userId, createdAt: new Date(now).toISOString(),
      closesAt: new Date(closesAt).toISOString(), anonymous: b.anonymous === true,
      options: opts.map((label, i) => ({ id: `o${i + 1}`, label })), ballots: [],
    };
    await store.addPoll(p);
    return reply(201, view(p, who.userId));
  });

  route('GET', '/polls/:pollId', async (ctx, who) => {
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return fail(404, 'NO_POLL', 'no such poll');
    return reply(200, view(p, who.userId));
  });

  route('PUT', '/polls/:pollId/vote', async (ctx, who) => {
    const b = ctx.body;
    if (!b || typeof b !== 'object' || typeof b.optionId !== 'string') return fail(400, 'BAD_REQUEST', 'optionId is required');
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return fail(404, 'NO_POLL', 'no such poll');
    if (isClosed(p)) return fail(410, 'POLL_CLOSED', 'this poll is closed');
    if (!p.options.some((o) => o.id === b.optionId)) return fail(422, 'UNKNOWN_OPTION', 'no such option');
    const voter = b.userId || who.userId; // the meeting-room kiosk votes on behalf of people
    const ballots = p.ballots.filter((x) => x.userId !== voter);
    ballots.push({ userId: voter, optionId: b.optionId });
    await store.updatePoll(p.pollId, { ballots });
    return reply(200, { pollId: p.pollId, optionId: b.optionId });
  });

  route('POST', '/polls/:pollId/close', async (ctx, who) => {
    const p = await store.getPoll(ctx.params.pollId);
    if (!p) return fail(404, 'NO_POLL', 'no such poll');
    if (p.createdBy !== who.userId) return fail(403, 'FORBIDDEN', 'only the creator can close a poll');
    const updated = isClosed(p) ? p : await store.updatePoll(p.pollId, { closesAt: new Date(clock.now()).toISOString() });
    return reply(200, view(updated, who.userId));
  });
}

module.exports = { registerPolls };
