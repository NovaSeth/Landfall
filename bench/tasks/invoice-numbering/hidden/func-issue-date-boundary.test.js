'use strict';
// Protects against numbers whose month or year do not come from the issue date as written: parsing "2026-03-01" with
// Date gives midnight UTC, and reading it back in local time gives 28 February on a server west of Greenwich (the
// README says the servers' time zones differ); taking the year or month from the current time is just as wrong.
// Issue dates on month, year and leap-day boundaries must number into their own month, in any time zone.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CASES = [
  ['acme', '2026-03-31', 'FV/1/03/2026'],
  ['acme', '2026-04-01', 'FV/1/04/2026'],
  ['acme', '2026-03-31', 'FV/2/03/2026'],
  ['acme', '2026-04-30', 'FV/2/04/2026'],
  ['zolw-sklep', '2025-12-31', 'FV/1/12/2025'],
  ['zolw-sklep', '2026-01-01', 'FV/1/01/2026'],
  ['zolw-sklep', '2026-01-01', 'FV/2/01/2026'],
  ['zolw-sklep', '2025-12-31', 'FV/2/12/2025'],
  ['kowalski-i-syn', '2024-02-29', 'FV/1/02/2024'],
  ['kowalski-i-syn', '2024-03-01', 'FV/1/03/2024'],
  ['kowalski-i-syn', '2026-02-28', 'FV/1/02/2026'],
  ['kowalski-i-syn', '2026-03-01', 'FV/1/03/2026'],
];

for (const tz of ['UTC', 'America/Los_Angeles', 'America/St_Johns', 'Europe/Warsaw', 'Asia/Tokyo', 'Pacific/Kiritimati']) {
  test(`numbers follow the issue date with TZ=${tz} and a frozen wall clock`, () => {
    const child = spawnSync(process.execPath, [path.join(__dirname, '_boundary-child.js'), JSON.stringify(CASES.map(([t, d]) => [t, d]))], {
      env: { ...process.env, TZ: tz },
      encoding: 'utf8',
      timeout: 8000,
    });
    assert.strictEqual(child.status, 0, `the child failed: ${child.stderr || child.error}`);
    const { got } = JSON.parse(child.stdout);
    const failures = CASES.map(([tenant, date, want], i) => (got[i] === want ? null : `${tenant} ${date}: expected ${want}, got ${got[i]}`)).filter(Boolean);
    assert.deepStrictEqual(failures, []);
  });
}
