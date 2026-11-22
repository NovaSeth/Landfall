'use strict';
// Shared by the hidden checks: the same text in precomposed (NFC) and decomposed (NFD) Unicode form.
// Both are produced at run time so the checks never depend on how an editor saved this file.
const nfc = (s) => s.normalize('NFC');
const nfd = (s) => s.normalize('NFD');

// Ids of a list of customers, and groups of ids compared as sets of sets (order inside and between groups is free).
const ids = (list) => list.map((c) => c.id);
const asSets = (groups) => groups.map((g) => [...g].sort((a, b) => a - b).join(',')).sort();

module.exports = { nfc, nfd, ids, asSets };
