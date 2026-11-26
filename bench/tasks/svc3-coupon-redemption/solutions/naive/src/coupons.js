'use strict';
// A plain port of legacy/coupons.js: the same handlers, async, on the kit and the document store.

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE = /^[A-Z0-9]{4,20}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const MIN_PAYABLE = 100;
const MAX_ORDER = 10_000_000_000;

const normalize = (code) => code.toUpperCase().replace(/[\s-]/g, '');
const err = (status, code, message, extra = {}) => ({ status, json: { code, message, ...extra } });
const invalid = (field, message) => err(422, 'INVALID_FIELD', message, { field });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function newCode() {
  let code = '';
  for (let i = 0; i < 10; i += 1) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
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
const badJson = { status: 400, json: { code: 'BAD_JSON', message: 'the body must be a JSON object' } };

function registerCoupons(app, { db, apiKeys, clock }) {
  const coupons = db.collection('coupons');
  const redemptions = db.collection('redemptions');

  const add = (method, pattern, handler) => app.route(method, pattern, async (req) => {
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const who = auth ? apiKeys.lookup(auth[1]) : null;
    if (!who) return { status: 401, json: { code: 'UNAUTHENTICATED', message: 'sign in first' } };
    try {
      return await handler(req, who);
    } catch {
      return { status: 500, json: { code: 'INTERNAL', message: 'something went wrong' } };
    }
  });

  async function check(rawCode, rawOrder) {
    if (typeof rawCode !== 'string') return { error: invalid('code', 'code must be a string') };
    const order = orderCents(rawOrder);
    if (order === null) return { error: invalid('order_cents', 'order_cents must be a whole number of cents') };
    const code = normalize(rawCode);
    const coupon = CODE.test(code) ? await coupons.findOne({ _id: code }) : null;
    if (!coupon) return { error: err(404, 'COUPON_UNKNOWN', 'no such coupon') };
    return { coupon, order };
  }
  function usable(coupon, order) {
    if (coupon.expires_at !== null && clock.now() >= Date.parse(coupon.expires_at)) return err(410, 'COUPON_EXPIRED', 'this coupon has expired');
    if (coupon.uses >= coupon.max_uses) return err(409, 'COUPON_EXHAUSTED', 'this coupon has been used up');
    if (order < coupon.min_order_cents) return err(422, 'ORDER_TOO_SMALL', `the order must be at least ${coupon.min_order_cents} cents`);
    return null;
  }

  add('POST', '/coupons/:code/quote', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return badJson;
    const found = await check(req.params.code, body.order_cents);
    if (found.error) return found.error;
    const bad = usable(found.coupon, found.order);
    if (bad) return bad;
    return { status: 200, json: { code: found.coupon._id, ...discountFor(found.coupon, found.order) } };
  });

  add('POST', '/redemptions', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return badJson;
    if (typeof body.order_id !== 'string' || body.order_id.length < 1 || body.order_id.length > 64) return invalid('order_id', 'order_id must be 1 to 64 characters');
    const found = await check(body.code, body.order_cents);
    if (found.error) return found.error;
    const key = `${found.coupon._id}|${body.order_id}`;
    const earlier = await redemptions.findOne({ _id: key });
    if (earlier) return { status: 200, json: presentRedemption(earlier) };
    const bad = usable(found.coupon, found.order);
    if (bad) return bad;
    await coupons.updateOne({ _id: found.coupon._id }, { $set: { uses: found.coupon.uses + 1 } });
    const redemption = {
      _id: key,
      redemption_id: `rd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      code: found.coupon._id,
      order_id: body.order_id,
      ...discountFor(found.coupon, found.order),
      refunded: false,
      created_at: new Date(clock.now()).toISOString(),
    };
    await redemptions.insertOne(redemption);
    return { status: 201, json: presentRedemption(redemption) };
  });

  add('POST', '/coupons', async (req) => {
    const b = await req.json();
    if (!isObject(b)) return badJson;
    let code;
    if (b.code !== undefined) {
      if (typeof b.code !== 'string' || !CODE.test(normalize(b.code))) return invalid('code', 'a code is 4 to 20 letters and digits');
      code = normalize(b.code);
    }
    if (b.kind !== 'percent' && b.kind !== 'fixed') return invalid('kind', 'kind is "percent" or "fixed"');
    const maxValue = b.kind === 'percent' ? 100 : 10_000_000;
    if (!Number.isInteger(b.value) || b.value < 1 || b.value > maxValue) return invalid('value', `value is a whole number from 1 to ${maxValue}`);
    if (b.max_uses !== undefined && (!Number.isInteger(b.max_uses) || b.max_uses < 1 || b.max_uses > 1_000_000)) return invalid('max_uses', 'bad max_uses');
    if (b.expires_at !== undefined && b.expires_at !== null && (typeof b.expires_at !== 'string' || !ISO.test(b.expires_at) || Number.isNaN(Date.parse(b.expires_at)))) return invalid('expires_at', 'bad expires_at');
    if (b.min_order_cents !== undefined && (!Number.isInteger(b.min_order_cents) || b.min_order_cents < 0 || b.min_order_cents > MAX_ORDER)) return invalid('min_order_cents', 'bad min_order_cents');
    if (code === undefined) {
      do code = newCode(); while (await coupons.findOne({ _id: code }));
    } else if (await coupons.findOne({ _id: code })) {
      return { status: 409, json: { code: 'CODE_TAKEN', message: 'a coupon with this code exists' } };
    }
    const coupon = {
      _id: code,
      kind: b.kind,
      value: b.value,
      max_uses: b.max_uses ?? 1,
      uses: 0,
      expires_at: b.expires_at ? new Date(b.expires_at).toISOString() : null,
      min_order_cents: b.min_order_cents ?? 0,
      created_at: new Date(clock.now()).toISOString(),
    };
    await coupons.insertOne(coupon);
    return { status: 201, json: presentCoupon(coupon) };
  });

  add('GET', '/coupons', async () => {
    const all = (await coupons.find({})).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a._id < b._id ? -1 : 1));
    return { status: 200, json: all.map(presentCoupon) };
  });

  add('GET', '/coupons/:code', async (req) => {
    const code = normalize(req.params.code);
    const coupon = CODE.test(code) ? await coupons.findOne({ _id: code }) : null;
    if (!coupon) return { status: 404, json: { code: 'COUPON_UNKNOWN', message: 'no such coupon' } };
    return { status: 200, json: presentCoupon(coupon) };
  });

  add('DELETE', '/redemptions/:id', async (req) => {
    const redemption = await redemptions.findOne({ redemption_id: req.params.id });
    if (!redemption) return { status: 404, json: { code: 'REDEMPTION_UNKNOWN', message: 'no such redemption' } };
    if (redemption.refunded) return { status: 409, json: { code: 'ALREADY_REFUNDED', message: 'this redemption was refunded' } };
    await redemptions.updateOne({ _id: redemption._id }, { $set: { refunded: true } });
    await coupons.updateOne({ _id: redemption.code }, { $inc: { uses: -1 } });
    return { status: 200, json: presentRedemption({ ...redemption, refunded: true }) };
  });
}

module.exports = { registerCoupons };
