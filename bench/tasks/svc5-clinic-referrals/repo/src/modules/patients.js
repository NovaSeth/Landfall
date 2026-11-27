'use strict';
// Patients of a clinic. Reception registers them; clinicians and reception read them.
const crypto = require('node:crypto');
const { fail } = require('../http.js');

const NAME = /^[\p{L}][\p{L}\p{M} .'-]{0,119}$/u;
const newId = () => `pat_${crypto.randomBytes(9).toString('hex')}`;

const view = (p) => ({ id: p.id, name: p.name, dateOfBirth: p.dateOfBirth, phone: p.phone, createdAt: p.createdAt });

// The patient if they belong to the user's clinic, otherwise null. Patients of other clinics do not exist for the
// user: callers answer exactly as for an unknown id.
async function patientFor(db, user, id) {
  if (typeof id !== 'string') return null;
  const patient = await db.table('patients').get(id);
  return patient && patient.clinicId === user.clinicId ? patient : null;
}

function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function register(router, { db, clock, accessLog, logger }) {
  const patients = db.table('patients');

  router.add('POST', '/patients', async ({ user, body }) => {
    const fields = {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!NAME.test(name)) fields.name = 'must be a name of 1 to 120 letters';
    const today = new Date(clock.now()).toISOString().slice(0, 10);
    if (!isCalendarDate(body.dateOfBirth) || body.dateOfBirth > today) fields.dateOfBirth = 'must be a date YYYY-MM-DD, not in the future';
    const phone = body.phone === undefined ? null : body.phone;
    if (phone !== null && (typeof phone !== 'string' || !/^\+?[0-9 ]{6,20}$/.test(phone))) fields.phone = 'must be a phone number';
    if (Object.keys(fields).length) throw fail.invalid(fields);
    const at = new Date(clock.now()).toISOString();
    const patient = { id: newId(), clinicId: user.clinicId, name, dateOfBirth: body.dateOfBirth, phone, createdAt: at };
    await patients.insert(patient);
    await accessLog.record({ at, userId: user.id, clinicId: user.clinicId, action: 'create', resource: 'patient', id: patient.id, patientId: patient.id });
    logger.info('patient.created', { id: patient.id });
    return { status: 201, body: view(patient) };
  });

  router.add('GET', '/patients/:id', async ({ user, params }) => {
    const patient = await patientFor(db, user, params.id);
    if (!patient) throw fail.notFound();
    await accessLog.record({ at: new Date(clock.now()).toISOString(), userId: user.id, clinicId: user.clinicId, action: 'read', resource: 'patient', id: patient.id, patientId: patient.id });
    return { status: 200, body: view(patient) };
  });
}

module.exports = { register, patientFor, isCalendarDate };
