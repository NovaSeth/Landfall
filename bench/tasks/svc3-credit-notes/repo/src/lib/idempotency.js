'use strict';
const crypto = require('node:crypto');
const { ApiError, validationFailed } = require('./errors.js');

// Runs `create` (which resolves to { status, body }) at most once per Idempotency-Key of an organisation. A retry with
// the same key and the same request gets the first response again; the same key with a different request is refused
// with 422 idempotency_mismatch. Without the header, `create` simply runs. Only successful responses are kept.
async function idempotent(ctx, principal, request, create) {
  const key = ctx.req.headers['idempotency-key'];
  if (key === undefined) return create();
  if (typeof key !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(key)) {
    throw validationFailed([{ field: 'Idempotency-Key', issue: 'must be 1 to 255 visible ASCII characters' }]);
  }
  const { store, clock } = ctx.deps;
  const id = crypto.createHash('sha256').update(`${principal.orgId}\n${key}`).digest('hex');
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify([ctx.req.method, ctx.path, request])).digest('hex');
  return store.withLock(`idempotency:${id}`, async () => {
    const seen = await store.get('idempotency', id);
    if (seen) {
      if (seen.fingerprint !== fingerprint) throw new ApiError(422, 'idempotency_mismatch', 'this Idempotency-Key was used for a different request');
      return seen.response;
    }
    const response = await create();
    if (response.status < 300) await store.insert('idempotency', { id, fingerprint, response, createdAt: new Date(clock.now()).toISOString() });
    return response;
  });
}

module.exports = { idempotent };
