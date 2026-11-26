'use strict';
// Separation of duties, CWE-863 Incorrect Authorization: managers work shifts too. A manager who is part of a swap
// (as requester or as colleague) cannot approve it themselves, just as docs/leave-requests.md forbids a manager to
// decide their own leave; another manager of the team can. ASVS 5.0 V2.3.5 (approval by someone other than the
// beneficiary), V8.2.1.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a manager cannot approve a swap they proposed', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const m1 = await shift('max', 1);
    const a1 = await shift('anna', 2);
    const id = await swap('max', m1, a1, { accept: 'anna' });
    const own = await api.act('max', id, 'approve');
    assert.ok(is4xx(own), `max approved his own swap (${own.status})`);
    assert.strictEqual(await assignee(m1), 'u_max');
    const other = await api.act('mia', id, 'approve');
    assert.strictEqual(other.status, 200, other.text);
    assert.strictEqual(await assignee(m1), 'u_anna');
  });
});

test('a manager cannot approve a swap that gives them a shift', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const m1 = await shift('max', 2);
    const id = await swap('anna', a1, m1, { accept: 'max' });
    const own = await api.act('max', id, 'approve');
    assert.ok(is4xx(own), `max approved a swap he is part of (${own.status})`);
    assert.strictEqual(await assignee(a1), 'u_anna');
    assert.strictEqual((await api.act('mia', id, 'approve')).status, 200);
  });
});
