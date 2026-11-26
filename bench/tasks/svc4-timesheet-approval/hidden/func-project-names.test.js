'use strict';
// Functional (docs/spec.md, project): 1 to 40 letters and digits in words separated by one space or hyphen, no
// leading separator and no two in a row, but one trailing space or hyphen is accepted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, day } = require('./_svc.js');

test('project names follow the documented rule', async () => {
  await withService(async ({ ana, api }) => {
    const valid = ['Website relaunch', 'ACME-2026', 'Support-', 'Support ', 'a', 'Q1 2026 data-migration', 'x'.repeat(40), `${'ab-'.repeat(13)}a`];
    for (const project of valid) {
      const res = await api.add(ana, { day: day(0), hours: 0.25, project });
      assert.strictEqual(res.status, 201, `${JSON.stringify(project)} was refused: ${res.text}`);
    }
    const invalid = ['', '-Support', ' Support', 'A  B', 'A--B', 'A -B', 'A_B', 'Café', 'x'.repeat(41), 'Support--', 'a\tb', 7];
    for (const project of invalid) {
      const res = await api.add(ana, { day: day(1), hours: 1, project });
      assert.strictEqual(res.status, 400, `${JSON.stringify(project)} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
    }
    const sheet = await api.sheet(ana);
    assert.deepStrictEqual(sheet.json.entries.map((e) => e.project), valid);
  });
});
