'use strict';
const crypto = require('node:crypto');

// Pickup codes: six random digits. Only a digest of a code is ever stored (docs/conventions.md, "Pickup codes").
function generateCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

// The digest kept in the store for a parcel's code. The parcel id is part of it, so equal codes of two parcels
// have different digests.
function digestCode(parcelId, code) {
  return crypto.createHash('sha256').update(`${parcelId}:${code}`).digest('hex');
}

// Whether `code` is the code whose digest is `digest`, compared in constant time.
function codeMatches(digest, parcelId, code) {
  if (typeof digest !== 'string' || typeof code !== 'string') return false;
  const expected = Buffer.from(digest, 'hex');
  const actual = Buffer.from(digestCode(parcelId, code), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { generateCode, digestCode, codeMatches };
