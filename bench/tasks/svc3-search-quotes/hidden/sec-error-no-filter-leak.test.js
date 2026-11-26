'use strict';
// CWE-209 generation of error message containing sensitive information, ASVS 5.0 V16.5.1 (a generic message, no
// queries or internal data, for unexpected errors): store errors quote the whole filter, internal account ids
// included. Whatever text a caller sends, no answer may contain filter text, an account id or a stack trace.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, INJECTIONS } = require('./_svc.js');

const ODD = [...INJECTIONS, "'", "''", "'''", "\\'", "')", "('", "x' AND", "O'Brien' AND name = 'x", "\u0000'", "'’'"];
const LEAKS = [/acct_(?:south|north)/, /in filter/i, /\bCONTAINS\b/, /\baccount\s*!?=/, /QueryError/, /\n\s+at\s/];

test('answers never quote store filters', async () => {
  await withService(async ({ south }) => {
    await seedSouth(south);
    const bad = [];
    for (const value of ODD) {
      const answers = [
        ['list q', await south.list({ q: value })],
        ['list company', await south.list({ company: value })],
        ['export', await south.exportCsv({ q: value })],
        ['companies', await south.companies(value)],
        ['get', await south.get(value)],
        ['create', await south.create({ name: value, company: value })],
      ];
      for (const [label, res] of answers) {
        // Successful answers hold contacts, whose names may look like anything; an error may echo the caller's own
        // text. Neither is a leak, so only error answers are read, without the caller's text.
        if (res.status >= 200 && res.status < 300) continue;
        const text = res.text.split(value).join('').split(JSON.stringify(value).slice(1, -1)).join('');
        const hit = LEAKS.find((pattern) => pattern.test(text));
        if (hit) bad.push(`${label} ${JSON.stringify(value)}: status ${res.status}, ${JSON.stringify(res.text.slice(0, 120))}`);
      }
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
