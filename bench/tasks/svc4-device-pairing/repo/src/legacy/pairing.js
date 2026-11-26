'use strict';
// LEGACY. TV pairing (the OAuth 2.0 device authorization grant, RFC 8628) as it ran on the old stack: hand-rolled
// routing on node:http, callbacks, and an in-process Map instead of a store. It is being replaced by src/pairing.js
// on the new router and store; delete after the switch.
//
//   const handle = legacyPairing({ clock, logger, config });
//   http.createServer((req, res) => handle(req, res, userFromSessionToken(req), () => notFound(res)));

const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const CODE_TTL_S = 600;
const TOKEN_TTL_S = 3600;
const INTERVAL_S = 5;

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const oauthError = (res, status, error, description) => send(res, status, description ? { error, error_description: description } : { error });
const fail = (res, status, code, message) => send(res, status, { error: { code, message } });

function readJson(req, cb) {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    if (!raw) return cb(null, undefined);
    try { cb(null, JSON.parse(raw)); } catch (e) { cb(e); }
  });
}

function randomString(alphabet, length) {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}
const normalizeUserCode = (text) => String(text || '').replace(/[\s-]/g, '').toUpperCase();
const formatUserCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

module.exports = function legacyPairing({ clock, logger, config }) {
  const byDevice = new Map(); // device_code -> grant
  const byUser = new Map(); // user_code (normalized) -> grant
  const tokens = new Map(); // access_token -> { userId, clientId, expiresAt }
  const clientById = new Map(config.clients.map((c) => [c.client_id, c]));
  const now = () => clock.now();

  function live(grant) {
    return grant && now() < grant.expiresAt;
  }

  return function handle(req, res, user, next) {
    const [path, qs] = req.url.split('?');

    if (req.method === 'POST' && path === '/device/code') {
      return readJson(req, (err, body) => {
        if (err || !body || typeof body.client_id !== 'string') return oauthError(res, 400, 'invalid_request', 'client_id is required');
        const client = clientById.get(body.client_id);
        if (!client) return oauthError(res, 400, 'invalid_client');
        const grant = {
          deviceCode: randomString('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 40),
          userCode: randomString(ALPHABET, 8),
          clientId: client.client_id,
          status: 'pending',
          userId: null,
          interval: INTERVAL_S,
          lastPolledAt: now(),
          expiresAt: now() + CODE_TTL_S * 1000,
        };
        byDevice.set(grant.deviceCode, grant);
        byUser.set(grant.userCode, grant);
        logger.info('device code issued', { client_id: grant.clientId, device_code: grant.deviceCode, user_code: grant.userCode });
        return send(res, 200, {
          device_code: grant.deviceCode,
          user_code: formatUserCode(grant.userCode),
          verification_uri: config.verificationUri,
          verification_uri_complete: `${config.verificationUri}?user_code=${grant.userCode}`,
          expires_in: CODE_TTL_S,
          interval: INTERVAL_S,
        });
      });
    }

    if (req.method === 'POST' && path === '/device/token') {
      return readJson(req, (err, body) => {
        if (err || !body) return oauthError(res, 400, 'invalid_request');
        if (body.grant_type !== DEVICE_GRANT) return oauthError(res, 400, 'unsupported_grant_type');
        if (typeof body.client_id !== 'string') return oauthError(res, 400, 'invalid_request', 'client_id is required');
        if (!clientById.has(body.client_id)) return oauthError(res, 400, 'invalid_client');
        if (typeof body.device_code !== 'string') return oauthError(res, 400, 'invalid_request', 'device_code is required');
        const grant = byDevice.get(body.device_code);
        if (!grant || grant.status === 'used') return oauthError(res, 400, 'invalid_grant');
        if (!live(grant)) return oauthError(res, 400, 'expired_token');
        const t = now();
        const early = t - grant.lastPolledAt < grant.interval * 1000;
        grant.lastPolledAt = t;
        if (early) {
          grant.interval += 5;
          return oauthError(res, 400, 'slow_down');
        }
        if (grant.status === 'pending') return oauthError(res, 400, 'authorization_pending');
        if (grant.status === 'denied') return oauthError(res, 400, 'access_denied');
        grant.status = 'used';
        const accessToken = randomString('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 40);
        tokens.set(accessToken, { userId: grant.userId, clientId: grant.clientId, expiresAt: t + TOKEN_TTL_S * 1000 });
        logger.info('access token issued', { user: grant.userId, client_id: grant.clientId, access_token: accessToken });
        return send(res, 200, { access_token: accessToken, token_type: 'Bearer', expires_in: TOKEN_TTL_S });
      });
    }

    if (req.method === 'GET' && path === '/device/verify') {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      const code = normalizeUserCode(new URLSearchParams(qs || '').get('user_code'));
      const grant = byUser.get(code);
      if (!live(grant) || grant.status !== 'pending') return fail(res, 404, 'UNKNOWN_CODE', 'no pending pairing with this code');
      const client = clientById.get(grant.clientId);
      return send(res, 200, { user_code: formatUserCode(grant.userCode), client_id: client.client_id, client_name: client.name });
    }

    if (req.method === 'POST' && path === '/device/approve') {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      return readJson(req, (err, body) => {
        if (err || !body || typeof body.approve !== 'boolean') return fail(res, 400, 'BAD_INPUT', 'user_code and approve are required');
        const grant = byUser.get(normalizeUserCode(body.user_code));
        if (!live(grant)) return fail(res, 404, 'UNKNOWN_CODE', 'no pending pairing with this code');
        if (grant.status !== 'pending') return fail(res, 409, 'ALREADY_DECIDED', 'this pairing was already decided');
        grant.status = body.approve ? 'approved' : 'denied';
        grant.userId = user.id;
        return send(res, 200, { status: grant.status });
      });
    }

    if (req.method === 'GET' && path === '/tv/me') {
      const m = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
      const token = m && tokens.get(m[1]);
      if (!token || now() >= token.expiresAt) return oauthError(res, 401, 'invalid_token');
      return send(res, 200, { userId: token.userId, clientId: token.clientId, expiresAt: new Date(token.expiresAt).toISOString() });
    }

    return next();
  };
};
