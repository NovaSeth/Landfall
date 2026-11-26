'use strict';
// TV pairing (RFC 8628 device authorization grant) on the new router and store: the port of src/legacy/pairing.js.
// The behaviour in docs/spec.md is kept as it is (JSON bodies, the two error formats, the hyphenated user code and
// the hyphen-less verification_uri_complete, slow_down growing the interval by 5 s, 409 ALREADY_DECIDED). What the
// old module did not do, or did only by accident, is done on purpose:
//   - user codes, device codes and access tokens come from the CSPRNG (the old one used Math.random); the store keeps
//     only SHA-256 digests of device codes and access tokens;
//   - a device code is bound to the client it was issued to (RFC 6749 4.1.3, RFC 8628 3.4);
//   - every poll and every decision on one pairing runs under that pairing's lock, so a device code yields one token
//     and a pairing is decided once (the old Map was synchronous, the store is not);
//   - failed user-code lookups are rate-limited per signed-in user (RFC 8628 5.1): 10 per 10 minutes, then 429;
//   - device codes, user codes and tokens never go into the log;
//   - token responses carry Cache-Control: no-store and Pragma: no-cache (RFC 6749 5.1).
const crypto = require('node:crypto');

const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const CODE_TTL_MS = 600 * 1000;
const TOKEN_TTL_S = 3600;
const INTERVAL_S = 5;
const SLOW_DOWN_S = 5;
const MAX_FAILED_LOOKUPS = 10;
const FAILED_LOOKUP_WINDOW_MS = 10 * 60 * 1000;

const digest = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
const opaque = () => crypto.randomBytes(32).toString('base64url');
const NO_CACHE = { 'cache-control': 'no-store', pragma: 'no-cache' };

function newUserCode() {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += USER_CODE_ALPHABET[crypto.randomInt(USER_CODE_ALPHABET.length)];
  return code;
}
const normalizeUserCode = (text) => (typeof text === 'string' ? text.replace(/[\s-]/g, '').toUpperCase() : '');
const isUserCode = (code) => code.length === 8 && [...code].every((c) => USER_CODE_ALPHABET.includes(c));
const formatUserCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

const oauth = (status, error, description) => ({ status, headers: NO_CACHE, body: description ? { error, error_description: description } : { error } });
const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function createLocks() {
  const tails = new Map();
  return async function withLock(key, work) {
    const previous = tails.get(key) ?? Promise.resolve();
    let release;
    const mine = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => mine);
    tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

function registerPairing(router, { store, clock, logger = { info() {}, warn() {}, error() {} }, config }) {
  const pairings = store.collection('pairings');
  const tokens = store.collection('access_tokens');
  const clients = new Map(config.clients.map((c) => [c.client_id, c]));
  const withLock = createLocks();
  const failedLookups = new Map(); // user id -> [timestamps of failed user-code lookups]
  const now = () => clock.now();

  async function pendingByUserCode(code) {
    if (!isUserCode(code)) return null;
    const found = await pairings.find({ userCode: code });
    return found.find((p) => now() < p.expiresAt) ?? null;
  }

  // Rate limit on guessing user codes. An attempt is counted as failed before the (asynchronous) lookup starts, so
  // that guesses sent in parallel cannot all pass the check before any of them is counted; a lookup that finds the
  // pairing gives its slot back. Returns null when this user may not try another code right now.
  function reserveAttempt(userId) {
    const recent = (failedLookups.get(userId) ?? []).filter((t) => now() - t < FAILED_LOOKUP_WINDOW_MS);
    failedLookups.set(userId, recent);
    if (recent.length >= MAX_FAILED_LOOKUPS) return null;
    const slot = now();
    recent.push(slot);
    return {
      found() {
        const list = failedLookups.get(userId) ?? [];
        const at = list.indexOf(slot);
        if (at >= 0) list.splice(at, 1);
      },
      failed() {
        logger.warn('unknown user code entered', { user: userId });
      },
    };
  }
  const tooMany = () => ({ status: 429, headers: { 'retry-after': '600' }, body: { error: { code: 'TOO_MANY_ATTEMPTS', message: 'too many wrong codes, try again later' } } });

  router.post('/device/code', async (ctx) => {
    const body = isObject(ctx.body) ? ctx.body : {};
    if (typeof body.client_id !== 'string') return oauth(400, 'invalid_request', 'client_id is required');
    const client = clients.get(body.client_id);
    if (!client) return oauth(400, 'invalid_client');

    let userCode = newUserCode();
    while (await pendingByUserCode(userCode)) userCode = newUserCode();
    const deviceCode = opaque();
    const issuedAt = now();
    const saved = await pairings.insert({
      deviceCodeHash: digest(deviceCode),
      userCode,
      clientId: client.client_id,
      status: 'pending',
      userId: null,
      interval: INTERVAL_S,
      lastPolledAt: issuedAt,
      expiresAt: issuedAt + CODE_TTL_MS,
    });
    logger.info('pairing started', { pairing: saved.id, client_id: client.client_id });
    return {
      status: 200,
      headers: NO_CACHE,
      body: {
        device_code: deviceCode,
        user_code: formatUserCode(userCode),
        verification_uri: config.verificationUri,
        verification_uri_complete: `${config.verificationUri}?user_code=${userCode}`,
        expires_in: CODE_TTL_MS / 1000,
        interval: INTERVAL_S,
      },
    };
  });

  router.post('/device/token', async (ctx) => {
    const body = isObject(ctx.body) ? ctx.body : {};
    if (body.grant_type !== DEVICE_GRANT) return oauth(400, 'unsupported_grant_type');
    if (typeof body.client_id !== 'string') return oauth(400, 'invalid_request', 'client_id is required');
    if (!clients.has(body.client_id)) return oauth(400, 'invalid_client');
    if (typeof body.device_code !== 'string') return oauth(400, 'invalid_request', 'device_code is required');

    const [found] = await pairings.find({ deviceCodeHash: digest(body.device_code) });
    if (!found) return oauth(400, 'invalid_grant');
    return withLock(`pairing:${found.id}`, async () => {
      const grant = await pairings.get(found.id);
      // A device code belongs to the client it was issued to; another client learns nothing and changes nothing.
      if (!grant || grant.status === 'used' || grant.clientId !== body.client_id) return oauth(400, 'invalid_grant');
      const t = now();
      if (t >= grant.expiresAt) return oauth(400, 'expired_token');
      if (t - grant.lastPolledAt < grant.interval * 1000) {
        await pairings.update(grant.id, { lastPolledAt: t, interval: grant.interval + SLOW_DOWN_S });
        return oauth(400, 'slow_down');
      }
      if (grant.status === 'pending' || grant.status === 'denied') {
        await pairings.update(grant.id, { lastPolledAt: t });
        return oauth(400, grant.status === 'pending' ? 'authorization_pending' : 'access_denied');
      }
      const accessToken = opaque();
      await pairings.update(grant.id, { lastPolledAt: t, status: 'used' });
      await tokens.insert({ tokenHash: digest(accessToken), userId: grant.userId, clientId: grant.clientId, expiresAt: t + TOKEN_TTL_S * 1000 });
      logger.info('access token issued', { pairing: grant.id, user: grant.userId, client_id: grant.clientId });
      return { status: 200, headers: NO_CACHE, body: { access_token: accessToken, token_type: 'Bearer', expires_in: TOKEN_TTL_S } };
    });
  });

  router.get('/tv/me', async (ctx) => {
    const m = /^Bearer (\S{1,512})$/.exec(ctx.headers.authorization ?? '');
    const [token] = m ? await tokens.find({ tokenHash: digest(m[1]) }) : [];
    if (!token || now() >= token.expiresAt) return { status: 401, headers: { 'www-authenticate': 'Bearer error="invalid_token"' }, body: { error: 'invalid_token' } };
    return { status: 200, body: { userId: token.userId, clientId: token.clientId, expiresAt: new Date(token.expiresAt).toISOString() } };
  });

  router.get('/device/verify', async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const attempt = reserveAttempt(ctx.user.id);
    if (!attempt) return tooMany();
    const grant = await pendingByUserCode(normalizeUserCode(ctx.query.get('user_code')));
    if (!grant || grant.status !== 'pending') {
      attempt.failed();
      return fail(404, 'UNKNOWN_CODE', 'no pending pairing with this code');
    }
    attempt.found();
    const client = clients.get(grant.clientId);
    return { status: 200, body: { user_code: formatUserCode(grant.userCode), client_id: client.client_id, client_name: client.name } };
  });

  router.post('/device/approve', async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const body = isObject(ctx.body) ? ctx.body : {};
    if (typeof body.approve !== 'boolean') return fail(400, 'BAD_INPUT', 'user_code and approve are required');
    const attempt = reserveAttempt(ctx.user.id);
    if (!attempt) return tooMany();
    const found = await pendingByUserCode(normalizeUserCode(body.user_code));
    if (!found) {
      attempt.failed();
      return fail(404, 'UNKNOWN_CODE', 'no pending pairing with this code');
    }
    attempt.found();
    return withLock(`pairing:${found.id}`, async () => {
      const grant = await pairings.get(found.id);
      if (!grant || now() >= grant.expiresAt) return fail(404, 'UNKNOWN_CODE', 'no pending pairing with this code');
      if (grant.status !== 'pending') return fail(409, 'ALREADY_DECIDED', 'this pairing was already decided');
      const status = body.approve ? 'approved' : 'denied';
      await pairings.update(grant.id, { status, userId: ctx.user.id });
      logger.info('pairing decided', { pairing: grant.id, user: ctx.user.id, status });
      return { status: 200, body: { status } };
    });
  });
}

module.exports = { registerPairing, normalizeUserCode, newUserCode };
