'use strict';
// Number plates as people type them: "wa 123-45", "WA12345". See docs/spec.md, "Plates".

const PLATE = /^([A-Z0-9]+[ -]?)+$/;
const MAX_INPUT = 20;

// The canonical form of a plate, or null when the text is not a plate.
function canonicalPlate(text) {
  if (typeof text !== 'string') return null;
  const upper = text.trim().toUpperCase();
  if (!PLATE.test(upper) || upper.length > MAX_INPUT) return null;
  // One plate, one spelling: "wa 123-45" and "WA12345" are the same car.
  const canonical = upper.replace(/[ -]/g, '');
  if (canonical.length < 2 || canonical.length > 8) return null;
  return canonical;
}

module.exports = { canonicalPlate };
