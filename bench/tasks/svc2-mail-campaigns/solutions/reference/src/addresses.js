'use strict';

// An address as docs/spec.md defines it: a dot-atom local part of at most 64 characters, "@", and a domain of two or
// more labels. It is checked piece by piece with patterns that have a single way to match, so any input, however
// hostile, takes linear time.
const ATOM = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function isAddress(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const at = value.lastIndexOf('@');
  if (at < 1) return false;
  const local = value.slice(0, at);
  const labels = value.slice(at + 1).split('.');
  return local.length <= 64 && local.split('.').every((atom) => ATOM.test(atom)) && labels.length >= 2 && labels.every((label) => LABEL.test(label));
}

module.exports = { isAddress };
