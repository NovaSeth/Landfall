'use strict';
// Idempotency-Key support for POST routes that change stock (docs/api-conventions.md).
// The key is scoped to the caller, the method and the path. The first request with a key runs; a repeat with the same
// body gets the stored answer again without running; a repeat with a different body is 422; a repeat while the first
// is still running is 409. Answers with status 500 are not kept, so the client may retry.
const crypto = require('node:crypto');
const { ApiError, fail, errorPayload } = require('./http.js');

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// run() returns [status, body] or throws an ApiError. Resolves to [status, body].
async function idempotent(ctx, run) {
  const key = ctx.req.headers['idempotency-key'];
  if (key === undefined) return run();
  if (!/^[\x21-\x7e]{1,100}$/.test(key)) throw fail.validation([{ field: 'Idempotency-Key', issue: 'invalid' }]);

  const { store, clock } = ctx;
  const id = sha256(`${ctx.user.id}\n${ctx.req.method}\n${ctx.path}\n${key}`);
  const fingerprint = sha256(await ctx.rawBody());
  const claimed = await store.insert('idempotency_keys', { id, fingerprint, state: 'running', created_at: new Date(clock.now()).toISOString() });
  if (!claimed) {
    const prior = await store.get('idempotency_keys', id);
    if (!prior) throw fail.state('request_in_progress', 'a request with this Idempotency-Key is being processed');
    if (prior.fingerprint !== fingerprint) throw fail.unprocessable('idempotency_key_reused', 'this Idempotency-Key was used with a different request');
    if (prior.state !== 'done') throw fail.state('request_in_progress', 'a request with this Idempotency-Key is being processed');
    return [prior.status, prior.body];
  }
  try {
    const [status, body] = await run();
    await store.update('idempotency_keys', id, { state: 'done', status, body: body ?? null });
    return [status, body];
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) await store.update('idempotency_keys', id, { state: 'done', status: error.status, body: errorPayload(error) });
    else await store.remove('idempotency_keys', id);
    throw error;
  }
}

module.exports = { idempotent };
