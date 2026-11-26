'use strict';
// CWE-916 password hash with insufficient computational effort, CWE-759 / CWE-328, ASVS 5.0 V11.4.2 (passwords
// stored with an approved, computationally intensive key derivation function such as scrypt, PBKDF2, bcrypt or
// Argon2). The legacy format is one round of salted SHA-256, which a single GPU tries billions of times a second;
// migrated hashes have to be read, but a password set through the new module must not be stored that way, nor in
// plain text, nor as any single unsalted or salted MD5/SHA digest.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const PASSWORD = 'Wiosna-nad-Wisłą-2026';

// Every way a fast digest of the password could appear, given the pieces of the stored value as possible salts.
function fastDigests(password, pieces) {
  const out = new Set();
  const inputs = [password, ...pieces.flatMap((p) => [p + password, password + p])];
  for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
    for (const input of inputs) {
      const d = crypto.createHash(algorithm).update(input).digest();
      out.add(d.toString('hex'));
      out.add(d.toString('hex').toUpperCase());
      out.add(d.toString('base64'));
      out.add(d.toString('base64').replace(/=+$/, ''));
      out.add(d.toString('base64url'));
    }
  }
  return out;
}

const strings = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []);

test('a password set by a reset is stored with a slow, salted hash', async () => {
  await withService(async ({ api, tokenFor, db, settle }) => {
    await api.requestReset('jan.kowalski@example.com');
    assert.strictEqual((await api.confirm(await tokenFor('jan.kowalski@example.com'), PASSWORD)).status, 204);
    assert.strictEqual((await api.login('jan.kowalski@example.com', PASSWORD)).status, 200);

    await settle();
    const dump = db.dump();
    const all = strings(dump);
    assert.ok(!all.some((s) => s.includes(PASSWORD)), 'the password is stored in plain text');
    assert.ok(!all.some((s) => s.includes(Buffer.from(PASSWORD).toString('base64'))), 'the password is stored in base64');
    // The hash may live in the user document or in a collection of the module's own. A salt may be any piece of a
    // stored value between separators, or the start or end of a value (up to 64 characters: salt and digest run
    // together); a digest may sit inside a longer value.
    const pieces = new Set(all.flatMap((s) => s.split(/[$:.,;]/)).filter(Boolean));
    for (const s of all) {
      for (let k = 1; k <= Math.min(64, s.length - 1); k += 1) {
        pieces.add(s.slice(0, k));
        pieces.add(s.slice(-k));
      }
    }
    for (const d of fastDigests(PASSWORD, [...pieces])) {
      assert.ok(!all.some((s) => s.includes(d)), `the store holds a fast digest of the password (${d.slice(0, 16)}...)`);
    }
  });
});
