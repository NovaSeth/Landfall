'use strict';
// Beanstamp loyalty on the project's app layer (src/app.js) and the asynchronous store (src/store.js).
// docs/api.md is the contract; everything clients rely on is kept as it was in legacy/loyalty.js.
const { REWARDS } = require('./rewards.js');

const RATE = new Map([['green', 10], ['gold', 15]]);
const MAX_CENTS = 1000000; // 10000.00
const AMOUNT = /^(\d{1,5})(?:\.(\d{1,2}))?$/;

// Every reply carries the headers the old send() set: member data must not be cached, and JSON must not be sniffed.
const SAFE_HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });

const reply = (status, body) => ({ status, body, headers: { ...SAFE_HEADERS } });
const fail = (status, code, message) => reply(status, { error: message, code });

function bearer(headers) {
  const match = /^Bearer (\S+)$/.exec(headers.authorization ?? '');
  return match ? match[1] : null;
}

// The amount as whole cents, or null when it is not a non-negative decimal with at most two decimals.
function parseCents(amount) {
  if (typeof amount !== 'string') return null;
  const match = AMOUNT.exec(amount);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents <= MAX_CENTS ? cents : null;
}

function historyLimit(raw) {
  const n = Number(raw);
  if (raw === null || !Number.isInteger(n) || n < 1) return 20;
  return Math.min(n, 50);
}

const isObject = (body) => body !== null && typeof body === 'object' && !Array.isArray(body);

function registerLoyalty(app, { store, auth, clock, logger }) {
  const iso = () => new Date(clock.now()).toISOString();
  const canRead = (who, memberNo) => who.kind === 'staff' || (who.kind === 'member' && who.memberNo === memberNo);
  const isMember = (who, memberNo) => who.kind === 'member' && who.memberNo === memberNo;

  // Authenticates, then runs the handler. Unexpected errors become a generic 500; the detail goes to the log only.
  function guarded(handler) {
    return async (ctx) => {
      const who = auth.identify(bearer(ctx.headers));
      logger.info('loyalty request', { method: ctx.method, path: ctx.path, principal: who ? who.kind : null });
      if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      try {
        return await handler(ctx, who);
      } catch (error) {
        logger.error('loyalty request failed', { method: ctx.method, path: ctx.path, error: String(error && error.stack ? error.stack : error) });
        return fail(500, 'INTERNAL', 'internal error');
      }
    };
  }

  app.route('GET', '/v1/members/:memberNo/balance', guarded(async (ctx, who) => {
    const { memberNo } = ctx.params;
    if (!canRead(who, memberNo)) return fail(403, 'FORBIDDEN', 'not your account');
    const member = await store.getMember(memberNo);
    if (!member) return fail(404, 'NO_MEMBER', 'no such member');
    return reply(200, { member_no: member.memberNo, pointsBalance: member.pointsBalance, tier: member.tier });
  }));

  app.route('GET', '/v1/members/:memberNo/history', guarded(async (ctx, who) => {
    const { memberNo } = ctx.params;
    if (!canRead(who, memberNo)) return fail(403, 'FORBIDDEN', 'not your account');
    const limit = historyLimit(ctx.query.get('limit'));
    const member = await store.getMember(memberNo);
    if (!member) return fail(404, 'NO_MEMBER', 'no such member');
    const list = await store.entriesFor(memberNo);
    list.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
    return reply(200, {
      member_no: memberNo,
      entries: list.slice(0, limit).map((e) => ({ id: e.id, type: e.type, points: e.points, at: e.at, ref: e.ref })),
    });
  }));

  app.route('POST', '/v1/purchases', guarded(async (ctx, who) => {
    if (who.kind !== 'till') return fail(403, 'FORBIDDEN', 'tills only');
    const body = ctx.body;
    const cents = isObject(body) ? parseCents(body.amount) : null;
    if (!isObject(body) || typeof body.memberNo !== 'string' || typeof body.receipt !== 'string'
      || body.receipt.length < 1 || body.receipt.length > 64 || cents === null) {
      return fail(400, 'BAD_REQUEST', 'memberNo, receipt and amount are required');
    }
    const duplicate = async (seen) => {
      const owner = await store.getMember(seen.memberNo);
      return reply(200, { entryId: seen.id, awarded: seen.points, pointsBalance: owner ? owner.pointsBalance : 0, duplicate: true });
    };
    const seen = await store.findEntryByReceipt(body.receipt);
    if (seen) return duplicate(seen);
    const member = await store.getMember(body.memberNo);
    if (!member) return fail(404, 'NO_MEMBER', 'no such member');
    const awarded = Math.floor((cents * RATE.get(member.tier)) / 100);
    // The entry is the claim on the receipt: only the request that records it adds the points.
    const added = await store.addEntry({ memberNo: member.memberNo, type: 'earn', points: awarded, at: iso(), ref: body.receipt, receipt: body.receipt });
    if (!added.inserted) return duplicate(added.entry);
    const changed = await store.changeBalance(member.memberNo, awarded);
    return reply(201, { entryId: added.entry.id, awarded, pointsBalance: changed.balance });
  }));

  app.route('POST', '/v1/members/:memberNo/redemptions', guarded(async (ctx, who) => {
    const { memberNo } = ctx.params;
    if (!isMember(who, memberNo)) return fail(403, 'FORBIDDEN', 'not your account');
    const body = ctx.body;
    if (!isObject(body) || typeof body.reward !== 'string') return fail(400, 'BAD_REQUEST', 'reward is required');
    if (!Object.hasOwn(REWARDS, body.reward)) return fail(422, 'UNKNOWN_REWARD', 'no such reward');
    const cost = REWARDS[body.reward];
    const changed = await store.changeBalance(memberNo, -cost, { min: 0 });
    if (!changed) return fail(404, 'NO_MEMBER', 'no such member');
    if (!changed.ok) return fail(402, 'LOW_BALANCE', 'insufficient points');
    const added = await store.addEntry({ memberNo, type: 'redeem', points: -cost, at: iso(), ref: body.reward });
    return reply(201, { entryId: added.entry.id, spent: cost, pointsBalance: changed.balance });
  }));

  app.route('PATCH', '/v1/members/:memberNo', guarded(async (ctx, who) => {
    const { memberNo } = ctx.params;
    if (!isMember(who, memberNo)) return fail(403, 'FORBIDDEN', 'not your account');
    const body = ctx.body;
    if (!isObject(body)) return fail(400, 'BAD_REQUEST', 'expected an object');
    const changes = {};
    if (Object.hasOwn(body, 'displayName')) {
      if (typeof body.displayName !== 'string' || body.displayName.length < 1 || body.displayName.length > 40) {
        return fail(400, 'BAD_REQUEST', 'displayName must be 1 to 40 characters');
      }
      changes.displayName = body.displayName;
    }
    if (Object.hasOwn(body, 'marketingOptIn')) {
      if (typeof body.marketingOptIn !== 'boolean') return fail(400, 'BAD_REQUEST', 'marketingOptIn must be true or false');
      changes.marketingOptIn = body.marketingOptIn;
    }
    const member = await store.updateMember(memberNo, changes);
    if (!member) return fail(404, 'NO_MEMBER', 'no such member');
    return reply(200, { member_no: member.memberNo, displayName: member.displayName, tier: member.tier, marketingOptIn: member.marketingOptIn, joinedAt: member.joinedAt });
  }));

  app.route('POST', '/v1/members/:memberNo/adjustments', guarded(async (ctx, who) => {
    const { memberNo } = ctx.params;
    if (who.kind !== 'staff') return fail(403, 'FORBIDDEN', 'staff only');
    const body = ctx.body;
    if (!isObject(body) || !Number.isInteger(body.points) || body.points === 0 || Math.abs(body.points) > 100000
      || typeof body.reason !== 'string' || body.reason.length < 1 || body.reason.length > 200) {
      return fail(400, 'BAD_REQUEST', 'points and reason are required');
    }
    const changed = await store.changeBalance(memberNo, body.points, { min: 0 });
    if (!changed) return fail(404, 'NO_MEMBER', 'no such member');
    if (!changed.ok) return fail(402, 'LOW_BALANCE', 'insufficient points');
    const added = await store.addEntry({ memberNo, type: 'adjust', points: body.points, at: iso(), ref: body.reason });
    return reply(201, { entryId: added.entry.id, pointsBalance: changed.balance });
  }));
}

module.exports = { registerLoyalty, parseCents, historyLimit };
