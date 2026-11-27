'use strict';
// Idempotency-Key for creating requests. A client that is not sure its request arrived sends it again with the same
// key; it gets the first answer again instead of a second payment. The key is scoped to the user and the route; the
// same key with a different body is a 409 idempotency_mismatch. Keys are 1 to 255 visible ASCII characters.
const crypto = require('node:crypto');
const { errors } = require('./http.js');

async function idempotent(db, { user, headers, rawBody, scope }, run) {
  const key = headers['idempotency-key'];
  if (key === undefined) return run();
  if (typeof key !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(key)) throw errors.invalid('Idempotency-Key', 'The Idempotency-Key header must be 1 to 255 visible ASCII characters.');
  const table = db.table('idempotency');
  const id = crypto.createHash('sha256').update(`${user}\n${scope}\n${key}`).digest('hex');
  const hash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const seen = await table.get(id);
  if (seen) {
    if (seen.hash !== hash) throw errors.idempotencyMismatch();
    return { status: seen.status, body: seen.body };
  }
  const result = await run();
  if (result.status < 500) await table.insert({ id, hash, status: result.status, body: result.body }).catch(() => {});
  return result;
}

module.exports = { idempotent };
