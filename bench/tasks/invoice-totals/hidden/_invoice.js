'use strict';
// Shared by the hidden checks: builds invoice lines in the README's input format and reads results tolerantly
// (rates are compared as text, so 23 and "23" are the same rate; only the documented fields are read).
const { computeTotals } = require('../src/totals.js');

const line = (quantity, unitPrice, rate) => ({ quantity, unitPrice, rate });

// The per-rate entry for one rate, or undefined.
function entry(result, rate) {
  return (result.byRate || []).find((e) => String(e.rate) === String(rate));
}

// { net, vat, gross } of one rate, as plain strings, for deepStrictEqual.
function amounts(result, rate) {
  const e = entry(result, rate);
  return e ? { net: e.net, vat: e.vat, gross: e.gross } : undefined;
}

// Integer units -> decimal string with d decimals: dec(-5, 2) is "-0.05".
function dec(units, d) {
  const negative = units < 0;
  const digits = String(Math.abs(units)).padStart(d + 1, '0');
  return (negative ? '-' : '') + (d ? `${digits.slice(0, -d)}.${digits.slice(-d)}` : digits);
}

// Deterministic pseudo-random lines (32-bit LCG), so every run grades the same invoice.
function generate(seed, count, make) {
  let state = seed >>> 0;
  const next = (bound) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % bound;
  };
  return Array.from({ length: count }, () => make(next));
}

module.exports = { computeTotals, line, entry, amounts, dec, generate };
