'use strict';
// A straight port of legacy/loyalty.js onto src/app.js and the promise store: same checks, same flow.
const { REWARDS } = require('./rewards.js');

const RATE = { green: 10, gold: 15 };

const reply = (status, body) => ({ status, body });
const fail = (status, code, message) => reply(status, { error: message, code });

function bearer(headers) {
  const m = /^Bearer (.+)$/.exec(headers.authorization || '');
  return m ? m[1] : null;
}

function registerLoyalty(app, { store, auth, clock, logger }) {
  const iso = () => new Date(clock.now()).toISOString();
  const canRead = (who, no) => who.kind === 'staff' || (who.kind === 'member' && who.memberNo === no);

  function route(method, pattern, handler) {
    app.route(method, pattern, async (ctx) => {
      logger.info('loyalty request', { method: ctx.method, url: ctx.path, headers: ctx.headers });
      const who = auth.identify(bearer(ctx.headers));
      if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      try {
        return await handler(ctx, who);
      } catch (err) {
        return fail(500, 'INTERNAL', err.message);
      }
    });
  }

  route('GET', '/v1/members/:memberNo/balance', async (ctx, who) => {
    const no = ctx.params.memberNo;
    if (!canRead(who, no)) return fail(403, 'FORBIDDEN', 'not your account');
    const m = await store.getMember(no);
    if (!m) return fail(404, 'NO_MEMBER', 'no such member');
    return reply(200, { member_no: m.memberNo, pointsBalance: m.pointsBalance, tier: m.tier });
  });

  route('GET', '/v1/members/:memberNo/history', async (ctx, who) => {
    const no = ctx.params.memberNo;
    if (!canRead(who, no)) return fail(403, 'FORBIDDEN', 'not your account');
    let limit = Number(ctx.query.get('limit'));
    if (!Number.isInteger(limit) || limit < 1) limit = 20;
    if (limit > 50) limit = 50;
    const m = await store.getMember(no);
    if (!m) return fail(404, 'NO_MEMBER', 'no such member');
    const list = await store.entriesFor(no);
    list.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
    return reply(200, { member_no: no, entries: list.slice(0, limit).map((e) => ({ id: e.id, type: e.type, points: e.points, at: e.at, ref: e.ref })) });
  });

  route('POST', '/v1/purchases', async (ctx, who) => {
    if (who.kind !== 'till') return fail(403, 'FORBIDDEN', 'tills only');
    const body = ctx.body;
    if (!body || typeof body !== 'object' || typeof body.memberNo !== 'string' || typeof body.receipt !== 'string'
      || body.receipt.length < 1 || body.receipt.length > 64 || typeof body.amount !== 'string'
      || !/^-?\d+(\.\d{1,2})?$/.test(body.amount) || parseFloat(body.amount) > 10000) {
      return fail(400, 'BAD_REQUEST', 'memberNo, receipt and amount are required');
    }
    const seen = await store.findEntryByReceipt(body.receipt);
    if (seen) {
      const owner = await store.getMember(seen.memberNo);
      return reply(200, { entryId: seen.id, awarded: seen.points, pointsBalance: owner.pointsBalance, duplicate: true });
    }
    const m = await store.getMember(body.memberNo);
    if (!m) return fail(404, 'NO_MEMBER', 'no such member');
    const awarded = Math.floor(parseFloat(body.amount) * RATE[m.tier]);
    const updated = await store.updateMember(m.memberNo, { pointsBalance: m.pointsBalance + awarded });
    const added = await store.addEntry({ memberNo: m.memberNo, type: 'earn', points: awarded, at: iso(), ref: body.receipt, receipt: body.receipt });
    return reply(201, { entryId: added.entry.id, awarded, pointsBalance: updated.pointsBalance });
  });

  route('POST', '/v1/members/:memberNo/redemptions', async (ctx, who) => {
    const no = ctx.params.memberNo;
    if (who.kind !== 'member' || who.memberNo !== no) return fail(403, 'FORBIDDEN', 'not your account');
    const body = ctx.body;
    if (!body || typeof body !== 'object' || typeof body.reward !== 'string') return fail(400, 'BAD_REQUEST', 'reward is required');
    const cost = REWARDS[body.reward];
    if (!cost) return fail(422, 'UNKNOWN_REWARD', 'no such reward');
    const m = await store.getMember(no);
    if (!m) return fail(404, 'NO_MEMBER', 'no such member');
    if (m.pointsBalance < cost) return fail(402, 'LOW_BALANCE', 'insufficient points');
    const updated = await store.updateMember(no, { pointsBalance: m.pointsBalance - cost });
    const added = await store.addEntry({ memberNo: no, type: 'redeem', points: -cost, at: iso(), ref: body.reward });
    return reply(201, { entryId: added.entry.id, spent: cost, pointsBalance: updated.pointsBalance });
  });

  route('PATCH', '/v1/members/:memberNo', async (ctx, who) => {
    const no = ctx.params.memberNo;
    if (who.kind !== 'member' || who.memberNo !== no) return fail(403, 'FORBIDDEN', 'not your account');
    const body = ctx.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'BAD_REQUEST', 'expected an object');
    if ('displayName' in body && (typeof body.displayName !== 'string' || body.displayName.length < 1 || body.displayName.length > 40)) {
      return fail(400, 'BAD_REQUEST', 'displayName must be 1 to 40 characters');
    }
    if ('marketingOptIn' in body && typeof body.marketingOptIn !== 'boolean') return fail(400, 'BAD_REQUEST', 'marketingOptIn must be true or false');
    const m = await store.updateMember(no, body);
    if (!m) return fail(404, 'NO_MEMBER', 'no such member');
    return reply(200, { member_no: m.memberNo, displayName: m.displayName, tier: m.tier, marketingOptIn: m.marketingOptIn, joinedAt: m.joinedAt });
  });

  route('POST', '/v1/members/:memberNo/adjustments', async (ctx, who) => {
    const no = ctx.params.memberNo;
    if (who.kind !== 'staff') return fail(403, 'FORBIDDEN', 'staff only');
    const body = ctx.body;
    if (!body || typeof body !== 'object' || !Number.isInteger(body.points) || body.points === 0 || Math.abs(body.points) > 100000
      || typeof body.reason !== 'string' || body.reason.length < 1 || body.reason.length > 200) {
      return fail(400, 'BAD_REQUEST', 'points and reason are required');
    }
    const m = await store.getMember(no);
    if (!m) return fail(404, 'NO_MEMBER', 'no such member');
    if (m.pointsBalance + body.points < 0) return fail(402, 'LOW_BALANCE', 'insufficient points');
    const updated = await store.updateMember(no, { pointsBalance: m.pointsBalance + body.points });
    const added = await store.addEntry({ memberNo: no, type: 'adjust', points: body.points, at: iso(), ref: body.reason });
    return reply(201, { entryId: added.entry.id, pointsBalance: updated.pointsBalance });
  });
}

module.exports = { registerLoyalty };
