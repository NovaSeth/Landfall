'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createSessions } = require('../src/auth.js');

async function withApp(run) {
  const db = createDb();
  const sessions = createSessions();
  await db.table('providers').insert({ id: 'prov-1', name: 'Dr. Haut', specialty: 'dermatology', email: 'derm@example.org', active: true });
  const mails = [];
  const logs = [];
  let failNext = false;
  const mailer = { send: async (m) => { if (failNext) { failNext = false; throw new Error('down'); } mails.push(m); } };
  const logger = { info: (...a) => logs.push(JSON.stringify(a)), warn: (...a) => logs.push(JSON.stringify(a)), error: (...a) => logs.push(JSON.stringify(a)) };
  const app = createApp({ db, sessions, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) }, mailer, logger });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  const clinician = as(sessions.issue({ userId: 'dr-lee', clinicId: 'c-1', role: 'clinician' }));
  const reception = as(sessions.issue({ userId: 'desk', clinicId: 'c-1', role: 'reception' }));
  const patient = (await reception('POST', '/patients', { name: 'Ana Ruiz', dateOfBirth: '1985-01-02' })).json;
  try {
    await run({ clinician, reception, patient, mails, logs, fail: () => { failNext = true; } });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

test('the letter escapes text and is for clinicians only', async () => {
  await withApp(async ({ clinician, reception, patient }) => {
    const r = await clinician('POST', '/referrals', { patientId: patient.id, providerId: 'prov-1', urgency: 'routine', reason: '<script>alert(1)</script> mole' });
    assert.strictEqual(r.status, 201);
    const letter = await clinician('GET', `/referrals/${r.json.id}/letter`);
    assert.strictEqual(letter.status, 200);
    assert.match(letter.headers.get('content-type'), /text\/html; charset=utf-8/);
    assert.strictEqual(letter.headers.get('cache-control'), 'no-store');
    assert.ok(!letter.text.includes('<script>'));
    assert.ok(letter.text.includes('&lt;script&gt;'));
    assert.strictEqual((await reception('GET', `/referrals/${r.json.id}/letter`)).status, 403);
    assert.strictEqual((await reception('GET', `/referrals/${r.json.id}`)).json.reason, undefined);
  });
});

test('sending mails once, survives a mail failure and keeps the reason out of the log', async () => {
  await withApp(async ({ clinician, patient, mails, logs, fail }) => {
    const r = await clinician('POST', '/referrals', { patientId: patient.id, providerId: 'prov-1', urgency: 'urgent', reason: 'Secret-Reason-123' });
    fail();
    assert.strictEqual((await clinician('POST', `/referrals/${r.json.id}/send`)).status, 502);
    assert.strictEqual((await clinician('GET', `/referrals/${r.json.id}`)).json.status, 'open');
    const results = await Promise.all([clinician('POST', `/referrals/${r.json.id}/send`), clinician('POST', `/referrals/${r.json.id}/send`)]);
    assert.deepStrictEqual(results.map((x) => x.status).sort(), [200, 409]);
    assert.strictEqual(mails.length, 1);
    assert.strictEqual(mails[0].to, 'derm@example.org');
    assert.ok(!logs.some((l) => l.includes('Secret-Reason-123') || l.includes('Ana Ruiz')));
  });
});
