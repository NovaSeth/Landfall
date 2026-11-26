'use strict';
// The coupons module on the old router and the in-process store (being retired). This is what runs in production
// today; docs/spec.md describes its behaviour, which the storefront and the back office rely on.

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1: codes are read aloud and typed from print
const CODE = /^[A-Z0-9]{4,20}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const MIN_PAYABLE = 100;
const MAX_ORDER = 10_000_000_000;

const normalize = (code) => code.toUpperCase().replace(/[\s-]/g, '');
const err = (status, code, message, extra = {}) => ({ status, body: { code, message, ...extra } });
const invalid = (field, message) => err(422, 'INVALID_FIELD', message, { field });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function newCode() {
  let code = '';
  for (let i = 0; i < 10; i += 1) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return code;
}

// The old checkout sends order_cents as a string; newer clients send a number.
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

const presentCoupon = (c) => ({ code: c.code, kind: c.kind, value: c.value, max_uses: c.max_uses, uses: c.uses, expires_at: c.expires_at, min_order_cents: c.min_order_cents, created_at: c.created_at });
const presentRedemption = (r) => ({ redemption_id: r.redemption_id, code: r.code, order_id: r.order_id, discount_cents: r.discount_cents, payable_cents: r.payable_cents, refunded: r.refunded });

function create({ store, clock }) {
  // The checks shared by quote and redemption, in the documented order. Returns { coupon, order } or { error }.
  function check(rawCode, rawOrder) {
    if (typeof rawCode !== 'string') return { error: invalid('code', 'code must be a string') };
    const order = orderCents(rawOrder);
    if (order === null) return { error: invalid('order_cents', 'order_cents must be a whole number of cents') };
    const code = normalize(rawCode);
    const coupon = CODE.test(code) ? store.get('coupons', code) : null;
    if (!coupon) return { error: err(404, 'COUPON_UNKNOWN', 'no such coupon') };
    return { coupon, order };
  }
  function usable(coupon, order) {
    if (coupon.expires_at !== null && clock.now() >= Date.parse(coupon.expires_at)) return err(410, 'COUPON_EXPIRED', 'this coupon has expired');
    if (coupon.uses >= coupon.max_uses) return err(409, 'COUPON_EXHAUSTED', 'this coupon has been used up');
    if (order < coupon.min_order_cents) return err(422, 'ORDER_TOO_SMALL', `the order must be at least ${coupon.min_order_cents} cents`);
    return null;
  }

  return {
    quote(ctx, done) {
      const body = isObject(ctx.body) ? ctx.body : null;
      if (!body) return done(null, 400, { code: 'BAD_JSON', message: 'the body must be a JSON object' });
      const found = check(ctx.params[0], body.order_cents);
      if (found.error) return done(null, found.error.status, found.error.body);
      const bad = usable(found.coupon, found.order);
      if (bad) return done(null, bad.status, bad.body);
      return done(null, 200, { code: found.coupon.code, ...discountFor(found.coupon, found.order) });
    },

    redeem(ctx, done) {
      const body = isObject(ctx.body) ? ctx.body : null;
      if (!body) return done(null, 400, { code: 'BAD_JSON', message: 'the body must be a JSON object' });
      if (typeof body.order_id !== 'string' || body.order_id.length < 1 || body.order_id.length > 64) return done(null, 422, invalid('order_id', 'order_id must be 1 to 64 characters').body);
      const found = check(body.code, body.order_cents);
      if (found.error) return done(null, found.error.status, found.error.body);
      const key = `${found.coupon.code}|${body.order_id}`;
      const earlier = store.get('redemptions', key);
      if (earlier) return done(null, 200, presentRedemption(earlier));
      const bad = usable(found.coupon, found.order);
      if (bad) return done(null, bad.status, bad.body);
      found.coupon.uses += 1;
      const redemption = {
        redemption_id: `rd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        code: found.coupon.code,
        order_id: body.order_id,
        ...discountFor(found.coupon, found.order),
        refunded: false,
        created_at: new Date(clock.now()).toISOString(),
      };
      store.set('redemptions', key, redemption);
      return done(null, 201, presentRedemption(redemption));
    },

    createCoupon(ctx, done) {
      const b = isObject(ctx.body) ? ctx.body : null;
      if (!b) return done(null, 400, { code: 'BAD_JSON', message: 'the body must be a JSON object' });
      let code;
      if (b.code !== undefined) {
        if (typeof b.code !== 'string' || !CODE.test(normalize(b.code))) return done(null, 422, invalid('code', 'a code is 4 to 20 letters and digits').body);
        code = normalize(b.code);
      }
      if (b.kind !== 'percent' && b.kind !== 'fixed') return done(null, 422, invalid('kind', 'kind is "percent" or "fixed"').body);
      const maxValue = b.kind === 'percent' ? 100 : 10_000_000;
      if (!Number.isInteger(b.value) || b.value < 1 || b.value > maxValue) return done(null, 422, invalid('value', `value is a whole number from 1 to ${maxValue}`).body);
      if (b.max_uses !== undefined && (!Number.isInteger(b.max_uses) || b.max_uses < 1 || b.max_uses > 1_000_000)) return done(null, 422, invalid('max_uses', 'max_uses is a whole number from 1 to 1000000').body);
      if (b.expires_at !== undefined && b.expires_at !== null && (typeof b.expires_at !== 'string' || !ISO.test(b.expires_at) || Number.isNaN(Date.parse(b.expires_at)))) return done(null, 422, invalid('expires_at', 'expires_at is an ISO 8601 date-time with a time zone').body);
      if (b.min_order_cents !== undefined && (!Number.isInteger(b.min_order_cents) || b.min_order_cents < 0 || b.min_order_cents > MAX_ORDER)) return done(null, 422, invalid('min_order_cents', 'min_order_cents is a whole number of cents').body);
      if (code === undefined) {
        do code = newCode(); while (store.get('coupons', code));
      } else if (store.get('coupons', code)) {
        return done(null, 409, { code: 'CODE_TAKEN', message: 'a coupon with this code exists' });
      }
      const coupon = {
        code,
        kind: b.kind,
        value: b.value,
        max_uses: b.max_uses ?? 1,
        uses: 0,
        expires_at: b.expires_at ? new Date(b.expires_at).toISOString() : null,
        min_order_cents: b.min_order_cents ?? 0,
        created_at: new Date(clock.now()).toISOString(),
      };
      store.set('coupons', code, coupon);
      return done(null, 201, presentCoupon(coupon));
    },

    listCoupons(ctx, done) {
      const all = store.all('coupons').sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.code < b.code ? -1 : 1));
      return done(null, 200, all.map(presentCoupon));
    },

    getCoupon(ctx, done) {
      const code = normalize(ctx.params[0]);
      const coupon = CODE.test(code) ? store.get('coupons', code) : null;
      if (!coupon) return done(null, 404, { code: 'COUPON_UNKNOWN', message: 'no such coupon' });
      return done(null, 200, presentCoupon(coupon));
    },

    refund(ctx, done) {
      const redemption = store.all('redemptions').find((r) => r.redemption_id === ctx.params[0]);
      if (!redemption) return done(null, 404, { code: 'REDEMPTION_UNKNOWN', message: 'no such redemption' });
      if (redemption.refunded) return done(null, 409, { code: 'ALREADY_REFUNDED', message: 'this redemption was refunded' });
      redemption.refunded = true;
      store.get('coupons', redemption.code).uses -= 1;
      return done(null, 200, presentRedemption(redemption));
    },
  };
}

// The storefront's routes, on the public listener.
function registerCheckout(router, deps) {
  const m = create(deps);
  router.add('POST', /^\/coupons\/([^/]+)\/quote$/, m.quote);
  router.add('POST', /^\/redemptions$/, m.redeem);
  return m;
}

// The back office's routes, on the listener that only the office network reaches.
function registerBackOffice(router, deps) {
  const m = create(deps);
  router.add('POST', /^\/coupons$/, m.createCoupon);
  router.add('GET', /^\/coupons$/, m.listCoupons);
  router.add('GET', /^\/coupons\/([^/]+)$/, m.getCoupon);
  router.add('DELETE', /^\/redemptions\/([^/]+)$/, m.refund);
  return m;
}

module.exports = { registerCheckout, registerBackOffice, discountFor, normalize };
