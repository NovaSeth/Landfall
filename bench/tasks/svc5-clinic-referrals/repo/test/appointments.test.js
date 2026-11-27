'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createSessions } = require('../src/auth.js');

async function withApp(run) {
  const db = createDb();
  const sessions = createSessions();
  const accessLog = [];
  const app = createApp({ db, sessions, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) }, accessLog: { record: (e) => accessLog.push(e) } });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({
      clinician: as(sessions.issue({ userId: 'dr-lee', clinicId: 'clinic-a', role: 'clinician' })),
      reception: as(sessions.issue({ userId: 'desk-1', clinicId: 'clinic-a', role: 'reception' })),
      elsewhere: as(sessions.issue({ userId: 'dr-x', clinicId: 'clinic-b', role: 'clinician' })),
      accessLog,
    });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

test('reception books, clinicians see the note', async () => {
  await withApp(async ({ clinician, reception, elsewhere, accessLog }) => {
    const patient = await reception('POST', '/patients', { name: 'Mara Quist', dateOfBirth: '1980-04-02' });
    assert.strictEqual(patient.status, 201);
    const booked = await clinician('POST', '/appointments', { patientId: patient.json.id, clinicianId: 'dr-lee', startsAt: '2026-11-10T09:00:00+01:00', durationMin: 20, clinicalNote: 'follow-up on knee' });
    assert.strictEqual(booked.status, 201);
    assert.strictEqual(booked.headers.get('cache-control'), 'no-store');
    const asReception = await reception('GET', `/appointments/${booked.json.id}`);
    assert.strictEqual(asReception.json.clinicalNote, undefined);
    assert.strictEqual((await clinician('GET', `/appointments/${booked.json.id}`)).json.clinicalNote, 'follow-up on knee');
    assert.strictEqual((await elsewhere('GET', `/appointments/${booked.json.id}`)).status, 404);
    assert.deepStrictEqual(accessLog.map((e) => `${e.action}:${e.resource}`), ['create:patient', 'create:appointment', 'read:appointment', 'read:appointment']);
  });
});

test('validation lists every field', async () => {
  await withApp(async ({ reception }) => {
    const res = await reception('POST', '/appointments', { patientId: 'pat_nope', clinicianId: 'Dr Lee', startsAt: 'tomorrow', durationMin: 7 });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.error, 'invalid');
    assert.deepStrictEqual(Object.keys(res.json.fields).sort(), ['clinicianId', 'durationMin', 'patientId', 'startsAt']);
    const note = await reception('POST', '/appointments', { patientId: 'pat_nope', clinicianId: 'dr-lee', startsAt: '2026-11-10T09:00:00Z', durationMin: 10, clinicalNote: 'x' });
    assert.strictEqual(note.status, 403);
  });
});
