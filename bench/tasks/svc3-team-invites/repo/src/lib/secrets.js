'use strict';
const crypto = require('node:crypto');

// Secrets handed to people (personal access tokens and the like): 32 random bytes from the CSPRNG, base64url, with a
// short prefix that says what they are. Only the SHA-256 digest of a secret is ever stored or compared; the secret
// itself is shown once and never logged.
const newSecret = (prefix) => `${prefix}_${crypto.randomBytes(32).toString('base64url')}`;
const digestOf = (secret) => crypto.createHash('sha256').update(String(secret)).digest('hex');

module.exports = { newSecret, digestOf };
