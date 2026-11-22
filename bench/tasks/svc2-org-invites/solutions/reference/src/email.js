'use strict';

// E-mail address syntax (RFC 5321 limits, the dot-atom form of RFC 5322 for the local part, LDH labels for the
// domain). Every pattern here is anchored and has no nested or overlapping quantifiers, and the length is checked
// first, so validation takes linear time whatever the input.
const LOCAL_CHAR = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function isEmail(value) {
  if (typeof value !== 'string' || value.length < 3 || value.length > 254) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || !LOCAL_CHAR.test(local)) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((label) => LABEL.test(label));
}

module.exports = { isEmail };
