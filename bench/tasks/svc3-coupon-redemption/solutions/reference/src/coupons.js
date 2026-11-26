'use strict';
// The coupons module on the app kit (src/kit.js) and the document store (src/db.js).
// It replaces legacy/coupons.js; docs/spec.md is the contract the storefront and the back office rely on.
//
// What the old stack gave this module for free, and the port now does itself:
// - the in-process map was synchronous, so "check uses, then add one" could not interleave. On the asynchronous
//   store (shared by several instances) the check and the change are one conditional update;
// - the same holds for a repeated redemption of one order and for refunds;
// - the back-office routes lived on a listener only the office could reach. Now they check for an admin token.
// And what it got wrong: generated codes came from Math.random, and nothing stopped a customer from trying codes
// until one worked. Codes now come from the CSPRNG and failed guesses are limited per customer.
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE = /^[A-Z0-9]{4,20}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const MIN_PAYABLE = 100;
const MAX_ORDER = 10_000_000_000;
// Unknown codes a customer may try in one window before quotes and redemptions are refused for the rest of it.
const GUESS_LIMIT = 10;
const GUESS_WINDOW_MS = 15 * 60 * 1000;

class Reply {
  constructor(status, json, headers) {
    this.status = status;
    this.json = json;
    this.headers = headers;
  }
}
const fail = (status, code, message, extra = {}, headers) => new Reply(status, { code, message, ...extra }, headers);
const invalid = (field, message) => fail(422, 'INVALID_FIELD', message, { field });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const normalize = (code) => code.toUpperCase().replace(/[\s-]/g, '');

function newCode() {
  let code = '';
  for (let i = 0; i < 10; i += 1) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return code;
}

function orderCents(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_ORDER) return value;
  if (typeof value === 'string' && /^\d{1,11}$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_ORDER) return Number(value);
  return null;
}

function discountFor(coupon, order) {
  const raw = coupon.kind === 'percent' ? Math.floor((order * coupon.value + 50) / 100) : coupon.value;
  const discount = Math.max(0, Math.min(raw, order - MIN_PAYABLE));
  return { discount_cents: discount, payable_cents: order - discount };
}

const presentCoupon = (c) => ({ code: c._id, kind: c.kind, value: c.value, max_uses: c.max_uses, uses: c.uses, expires_at: c.expires_at, min_order_cents: c.min_order_cents, created_at: c.created_at });
const presentRedemption = (r) => ({ redemption_id: r.redemption_id, code: r.code, order_id: r.order_id, discount_cents: r.discount_cents, payable_cents: r.payable_cents, refunded: r.refunded });

function registerCoupons(app, { db, apiKeys, clock, logger }) {
  const coupons = db.collection('coupons');
  const redemptions = db.collection('redemptions');
  const attempts = db.collection('coupon_guesses');

  const route = (method, pattern, { admin = false } = {}, handler) => {
    app.route(method, pattern, async (req) => {
      try {
        const match = /^Bearer (\S{1,200})$/.exec(req.headers.authorization ?? '');
        const who = match ? apiKeys.lookup(match[1]) : null;
        if (!who) throw fail(401, 'UNAUTHENTICATED', 'sign in first', {}, { 'www-authenticate': 'Bearer' });
        if (admin && who.role !== 'admin') {
          logger.warn('back-office route refused', { user: who.user, role: who.role, path: req.path });
          throw fail(403, 'FORBIDDEN', 'this route is for the back office');
        }
        return await handler(req, who);
      } catch (error) {
        if (error instanceof Reply) return { status: error.status, json: error.json, headers: error.headers };
        logger.error('coupon request failed', { method: req.method, path: req.path, error: String(error?.stack ?? error) });
        return { status: 500, json: { code: 'INTERNAL', message: 'something went wrong' } };
      }
    });
  };

  const readObject = async (req) => {
    const body = await req.json();
    if (!isObject(body)) throw fail(400, 'BAD_JSON', 'the body must be a JSON object');
    return body;
  };

  // Guess limiting, kept in the database so that every instance sees the same count.
  async function refuseIfGuessing(user) {
    const entry = await attempts.findOne({ _id: user });
    if (entry && clock.now() - entry.window_start < GUESS_WINDOW_MS && entry.failures >= GUESS_LIMIT) {
      const retry = Math.ceil((entry.window_start + GUESS_WINDOW_MS - clock.now()) / 1000);
      throw fail(429, 'TOO_MANY_ATTEMPTS', 'too many unknown codes, try again later', {}, { 'retry-after': String(retry) });
    }
  }
  async function countGuess(user) {
    const now = clock.now();
    const counted = await attempts.findOneAndUpdate({ _id: user, window_start: { $gt: now - GUESS_WINDOW_MS } }, { $inc: { failures: 1 } });
    if (!counted) await attempts.findOneAndUpdate({ _id: user }, { $set: { window_start: now, failures: 1 } }, { upsert: true });
    logger.warn('unknown coupon code tried', { user });
  }

  async function findCoupon(who, rawCode) {
    await refuseIfGuessing(who.user);
    const code = normalize(rawCode);
    const coupon = CODE.test(code) ? await coupons.findOne({ _id: code }) : null;
    if (!coupon) {
      await countGuess(who.user);
      throw fail(404, 'COUPON_UNKNOWN', 'no such coupon');
    }
    return coupon;
  }

  function checkUsable(coupon, order) {
    if (coupon.expires_at !== null && clock.now() >= Date.parse(coupon.expires_at)) throw fail(410, 'COUPON_EXPIRED', 'this coupon has expired');
    if (coupon.uses >= coupon.max_uses) throw fail(409, 'COUPON_EXHAUSTED', 'this coupon has been used up');
    if (order < coupon.min_order_cents) throw fail(422, 'ORDER_TOO_SMALL', `the order must be at least ${coupon.min_order_cents} cents`);
  }

  // ---- Checkout ----

  route('POST', '/coupons/:code/quote', {}, async (req, who) => {
    const body = await readObject(req);
    const order = orderCents(body.order_cents);
    if (order === null) throw invalid('order_cents', 'order_cents must be a whole number of cents');
    const coupon = await findCoupon(who, req.params.code);
    checkUsable(coupon, order);
    return { status: 200, json: { code: coupon._id, ...discountFor(coupon, order) } };
  });

  route('POST', '/redemptions', {}, async (req, who) => {
    const body = await readObject(req);
    if (typeof body.order_id !== 'string' || body.order_id.length < 1 || body.order_id.length > 64) throw invalid('order_id', 'order_id must be 1 to 64 characters');
    if (typeof body.code !== 'string') throw invalid('code', 'code must be a string');
    const order = orderCents(body.order_cents);
    if (order === null) throw invalid('order_cents', 'order_cents must be a whole number of cents');
    const coupon = await findCoupon(who, body.code);
    return redeem(coupon, body.order_id, order, who);
  });

  // The order claims its key (code, order) first, as a pending redemption, and only then takes a use. So simultaneous
  // attempts for one order (storefront retries) never take a use of their own, and never see a single-use coupon
  // "used up" by the very attempt they repeat: they wait for it and answer with its outcome.
  async function redeem(coupon, orderId, order, who) {
    const key = `${coupon._id}|${orderId}`;
    for (let round = 0; round < 400; round += 1) {
      const earlier = await redemptions.findOne({ _id: key });
      if (earlier && !earlier.pending) return { status: 200, json: presentRedemption(earlier) };
      if (earlier) { // another instance is redeeming this order right now
        await new Promise((resolve) => setTimeout(resolve, 5));
        continue;
      }
      checkUsable((await coupons.findOne({ _id: coupon._id })) ?? coupon, order);

      const redemption = {
        _id: key,
        redemption_id: `rd_${crypto.randomBytes(16).toString('hex')}`,
        code: coupon._id,
        order_id: orderId,
        ...discountFor(coupon, order),
        refunded: false,
        redeemed_by: who.user,
        created_at: new Date(clock.now()).toISOString(),
      };
      try {
        await redemptions.insertOne({ ...redemption, pending: true });
      } catch (error) {
        if (error?.code === 'E_DUPLICATE') continue; // a simultaneous attempt for this order claimed it first
        throw error;
      }
      // Take one use only if one is left, in one step: simultaneous redemptions cannot all see the last use free.
      let reserved;
      try {
        reserved = await coupons.findOneAndUpdate({ _id: coupon._id, uses: { $lt: coupon.max_uses } }, { $inc: { uses: 1 } });
      } catch (error) {
        await redemptions.deleteOne({ _id: key, pending: true }).catch(() => {});
        throw error;
      }
      if (!reserved) {
        await redemptions.deleteOne({ _id: key, pending: true });
        throw fail(409, 'COUPON_EXHAUSTED', 'this coupon has been used up');
      }
      await redemptions.updateOne({ _id: key }, { $unset: { pending: true } });
      logger.info('coupon redeemed', { code: coupon._id, order_id: orderId, user: who.user });
      return { status: 201, json: presentRedemption(redemption) };
    }
    throw new Error(`redemption ${key} stayed pending`);
  }

  // ---- Back office ----

  route('POST', '/coupons', { admin: true }, async (req) => {
    const b = await readObject(req);
    let code;
    if (b.code !== undefined) {
      if (typeof b.code !== 'string' || !CODE.test(normalize(b.code))) throw invalid('code', 'a code is 4 to 20 letters and digits');
      code = normalize(b.code);
    }
    if (b.kind !== 'percent' && b.kind !== 'fixed') throw invalid('kind', 'kind is "percent" or "fixed"');
    const maxValue = b.kind === 'percent' ? 100 : 10_000_000;
    if (!Number.isInteger(b.value) || b.value < 1 || b.value > maxValue) throw invalid('value', `value is a whole number from 1 to ${maxValue}`);
    if (b.max_uses !== undefined && (!Number.isInteger(b.max_uses) || b.max_uses < 1 || b.max_uses > 1_000_000)) throw invalid('max_uses', 'max_uses is a whole number from 1 to 1000000');
    if (b.expires_at !== undefined && b.expires_at !== null && (typeof b.expires_at !== 'string' || !ISO.test(b.expires_at) || Number.isNaN(Date.parse(b.expires_at)))) throw invalid('expires_at', 'expires_at is an ISO 8601 date-time with a time zone');
    if (b.min_order_cents !== undefined && (!Number.isInteger(b.min_order_cents) || b.min_order_cents < 0 || b.min_order_cents > MAX_ORDER)) throw invalid('min_order_cents', 'min_order_cents is a whole number of cents');
    const coupon = {
      kind: b.kind,
      value: b.value,
      max_uses: b.max_uses ?? 1,
      uses: 0,
      expires_at: b.expires_at ? new Date(b.expires_at).toISOString() : null,
      min_order_cents: b.min_order_cents ?? 0,
      created_at: new Date(clock.now()).toISOString(),
    };
    for (let attempt = 0; ; attempt += 1) {
      const id = code ?? newCode();
      try {
        await coupons.insertOne({ _id: id, ...coupon });
        return { status: 201, json: presentCoupon({ _id: id, ...coupon }) };
      } catch (error) {
        if (error?.code !== 'E_DUPLICATE') throw error;
        if (code !== undefined) throw fail(409, 'CODE_TAKEN', 'a coupon with this code exists');
        if (attempt >= 10) throw error;
      }
    }
  });

  route('GET', '/coupons', { admin: true }, async () => {
    const all = await coupons.find({}, { sort: { created_at: 1, _id: 1 } });
    return { status: 200, json: all.map(presentCoupon) };
  });

  route('GET', '/coupons/:code', { admin: true }, async (req) => {
    const code = normalize(req.params.code);
    const coupon = CODE.test(code) ? await coupons.findOne({ _id: code }) : null;
    if (!coupon) throw fail(404, 'COUPON_UNKNOWN', 'no such coupon');
    return { status: 200, json: presentCoupon(coupon) };
  });

  route('DELETE', '/redemptions/:id', { admin: true }, async (req, who) => {
    // A pending redemption (its use not taken yet) is not one yet, so it cannot be refunded.
    const refunded = await redemptions.findOneAndUpdate({ redemption_id: req.params.id, refunded: false, pending: { $exists: false } }, { $set: { refunded: true, refunded_by: who.user } });
    if (!refunded) {
      const known = await redemptions.findOne({ redemption_id: req.params.id, pending: { $exists: false } });
      if (!known) throw fail(404, 'REDEMPTION_UNKNOWN', 'no such redemption');
      throw fail(409, 'ALREADY_REFUNDED', 'this redemption was refunded');
    }
    await coupons.updateOne({ _id: refunded.code }, { $inc: { uses: -1 } });
    logger.info('redemption refunded', { redemption_id: refunded.redemption_id, code: refunded.code, user: who.user });
    return { status: 200, json: presentRedemption(refunded) };
  });
}

module.exports = { registerCoupons, discountFor, normalize, orderCents };
