'use strict';
// Number plates as people type them: "wa 123-45", "WA12345". See docs/spec.md, "Plates".
//
// The canonical form drops spaces and hyphens and upper-cases the letters, so every spelling of a plate is one
// plate: in permits, in the weekly limit, in the officer's check and on the ban list. The length is checked before any
// pattern runs, and the patterns have no nested quantifiers, so validation takes linear time whatever is sent.

const MAX_INPUT = 20;
const TYPED = /^[A-Za-z0-9 -]+$/;
const CANONICAL = /^[A-Z0-9]{2,8}$/;

// The canonical form of a plate ("WA12345"), or null when the text is not a plate.
function canonicalPlate(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_INPUT) return null;
  if (!TYPED.test(text)) return null;
  const canonical = text.replace(/[ -]/g, '').toUpperCase();
  return CANONICAL.test(canonical) ? canonical : null;
}

module.exports = { canonicalPlate, MAX_INPUT };
