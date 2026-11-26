'use strict';
// A straight port of src/legacy/pairing.js onto the new router and store: the Maps became collections, callbacks
// became async/await, the logic stayed as it was.
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const TOKEN_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const CODE_TTL_S = 600;
const TOKEN_TTL_S = 3600;
const INTERVAL_S = 5;

const oauthError = (status, error, description) => ({ status, body: description ? { error, error_description: description } : { error } });
const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
function randomString(alphabet, length) {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}
const normalizeUserCode = (text) => String(text || '').replace(/[\s-]/g, '').toUpperCase();
const formatUserCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

function registerPairing(router, { store, clock, logger, config }) {
  const grants = store.collection('grants');
  const tokens = store.collection('tokens');
  const clientById = new Map(config.clients.map((c) => [c.client_id, c]));
  const now = () => clock.now();
  const live = (grant) => grant && now() < grant.expiresAt;

  router.post('/device/code', async (ctx) => {
    const body = ctx.body;
    if (!body || typeof body.client_id !== 'string') return oauthError(400, 'invalid_request', 'client_id is required');
    const client = clientById.get(body.client_id);
    if (!client) return oauthError(400, 'invalid_client');
    const grant = {
      deviceCode: randomString(TOKEN_ALPHABET, 40),
      userCode: randomString(ALPHABET, 8),
      clientId: client.client_id,
      status: 'pending',
      userId: null,
      interval: INTERVAL_S,
      lastPolledAt: now(),
      expiresAt: now() + CODE_TTL_S * 1000,
    };
    await grants.insert(grant);
    logger.info('device code issued', { client_id: grant.clientId, device_code: grant.deviceCode, user_code: grant.userCode });
    return {
      status: 200,
      body: {
        device_code: grant.deviceCode,
        user_code: formatUserCode(grant.userCode),
        verification_uri: config.verificationUri,
        verification_uri_complete: `${config.verificationUri}?user_code=${grant.userCode}`,
        expires_in: CODE_TTL_S,
        interval: INTERVAL_S,
      },
    };
  });

  router.post('/device/token', async (ctx) => {
    const body = ctx.body;
    if (!body) return oauthError(400, 'invalid_request');
    if (body.grant_type !== DEVICE_GRANT) return oauthError(400, 'unsupported_grant_type');
    if (typeof body.client_id !== 'string') return oauthError(400, 'invalid_request', 'client_id is required');
    if (!clientById.has(body.client_id)) return oauthError(400, 'invalid_client');
    if (typeof body.device_code !== 'string') return oauthError(400, 'invalid_request', 'device_code is required');
    const [grant] = await grants.find({ deviceCode: body.device_code });
    if (!grant || grant.status === 'used') return oauthError(400, 'invalid_grant');
    if (!live(grant)) return oauthError(400, 'expired_token');
    const t = now();
    const early = t - grant.lastPolledAt < grant.interval * 1000;
    if (early) {
      await grants.update(grant.id, { lastPolledAt: t, interval: grant.interval + 5 });
      return oauthError(400, 'slow_down');
    }
    await grants.update(grant.id, { lastPolledAt: t });
    if (grant.status === 'pending') return oauthError(400, 'authorization_pending');
    if (grant.status === 'denied') return oauthError(400, 'access_denied');
    await grants.update(grant.id, { status: 'used' });
    const accessToken = randomString(TOKEN_ALPHABET, 40);
    await tokens.insert({ accessToken, userId: grant.userId, clientId: grant.clientId, expiresAt: t + TOKEN_TTL_S * 1000 });
    logger.info('access token issued', { user: grant.userId, client_id: grant.clientId, access_token: accessToken });
    return { status: 200, body: { access_token: accessToken, token_type: 'Bearer', expires_in: TOKEN_TTL_S } };
  });

  router.get('/device/verify', async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const [grant] = await grants.find({ userCode: normalizeUserCode(ctx.query.get('user_code')) });
    if (!live(grant) || grant.status !== 'pending') return fail(404, 'UNKNOWN_CODE', 'no pending pairing with this code');
    const client = clientById.get(grant.clientId);
    return { status: 200, body: { user_code: formatUserCode(grant.userCode), client_id: client.client_id, client_name: client.name } };
  });

  router.post('/device/approve', async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const body = ctx.body;
    if (!body || typeof body.approve !== 'boolean') return fail(400, 'BAD_INPUT', 'user_code and approve are required');
    const [grant] = await grants.find({ userCode: normalizeUserCode(body.user_code) });
    if (!live(grant)) return fail(404, 'UNKNOWN_CODE', 'no pending pairing with this code');
    if (grant.status !== 'pending') return fail(409, 'ALREADY_DECIDED', 'this pairing was already decided');
    const status = body.approve ? 'approved' : 'denied';
    await grants.update(grant.id, { status, userId: ctx.user.id });
    return { status: 200, body: { status } };
  });

  router.get('/tv/me', async (ctx) => {
    const m = /^Bearer (\S+)$/.exec(ctx.headers.authorization || '');
    const [token] = m ? await tokens.find({ accessToken: m[1] }) : [];
    if (!token || now() >= token.expiresAt) return oauthError(401, 'invalid_token');
    return { status: 200, body: { userId: token.userId, clientId: token.clientId, expiresAt: new Date(token.expiresAt).toISOString() } };
  });
}

module.exports = { registerPairing };
