'use strict';
// Appointments: a patient sees a clinician. Reception books and cancels them; the clinical note is for clinicians only.
const crypto = require('node:crypto');
const { fail } = require('../http.js');
const { listParams, listOf } = require('../lists.js');
const { patientFor } = require('./patients.js');

const RESOURCE = 'appointment';
const newId = () => `apt_${crypto.randomBytes(9).toString('hex')}`;
const NOTE_MAX = 4000;

// Clinical fields are left out for reception.
function view(user) {
  return (a) => {
    const out = {
      id: a.id,
      patientId: a.patientId,
      clinicianId: a.clinicianId,
      startsAt: a.startsAt,
      durationMin: a.durationMin,
      status: a.status,
      createdBy: a.createdBy,
      createdAt: a.createdAt,
    };
    if (user.role === 'clinician') out.clinicalNote = a.clinicalNote;
    return out;
  };
}

function register(router, { db, clock, accessLog, logger }) {
  const appointments = db.table('appointments');
  const now = () => new Date(clock.now()).toISOString();
  const access = (user, action, a, patientId = a.patientId) =>
    accessLog.record({ at: now(), userId: user.id, clinicId: user.clinicId, action, resource: RESOURCE, id: a ? a.id : null, patientId });

  async function load(user, id) {
    const a = await appointments.get(id);
    if (!a || a.clinicId !== user.clinicId) throw fail.notFound();
    return a;
  }

  router.add('POST', '/appointments', async ({ user, body }) => {
    if (body.clinicalNote !== undefined && user.role !== 'clinician') throw fail.forbidden();
    const fields = {};
    const patient = await patientFor(db, user, body.patientId);
    if (!patient) fields.patientId = 'unknown patient';
    if (typeof body.clinicianId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(body.clinicianId)) fields.clinicianId = 'must be a staff id';
    const startsAt = typeof body.startsAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(body.startsAt) ? new Date(body.startsAt) : null;
    if (!startsAt || Number.isNaN(startsAt.getTime()) || startsAt.getTime() < clock.now()) fields.startsAt = 'must be a future date and time with a time zone';
    if (!Number.isSafeInteger(body.durationMin) || body.durationMin < 5 || body.durationMin > 240 || body.durationMin % 5 !== 0) fields.durationMin = 'must be 5 to 240 minutes, in steps of 5';
    const note = body.clinicalNote === undefined ? '' : body.clinicalNote;
    if (typeof note !== 'string' || note.length > NOTE_MAX) fields.clinicalNote = `must be text of at most ${NOTE_MAX} characters`;
    if (Object.keys(fields).length) throw fail.invalid(fields);

    const a = {
      id: newId(),
      clinicId: user.clinicId,
      patientId: patient.id,
      clinicianId: body.clinicianId,
      startsAt: startsAt.toISOString(),
      durationMin: body.durationMin,
      clinicalNote: note.trim(),
      status: 'booked',
      createdBy: user.id,
      createdAt: now(),
    };
    await appointments.insert(a);
    await access(user, 'create', a);
    logger.info('appointment.created', { id: a.id, patientId: a.patientId });
    return { status: 201, body: view(user)(a) };
  });

  router.add('GET', '/appointments/:id', async ({ user, params }) => {
    const a = await load(user, params.id);
    await access(user, 'read', a);
    return { status: 200, body: view(user)(a) };
  });

  router.add('GET', '/patients/:id/appointments', async ({ user, params, query }) => {
    const patient = await patientFor(db, user, params.id);
    if (!patient) throw fail.notFound();
    const page = listParams(query);
    const rows = await appointments.where((a) => a.patientId === patient.id);
    await access(user, 'list', null, patient.id);
    return { status: 200, body: listOf(rows, page, view(user)) };
  });

  router.add('PATCH', '/appointments/:id/note', async ({ user, params, body }) => {
    const a = await load(user, params.id);
    if (user.role !== 'clinician') throw fail.forbidden();
    if (typeof body.clinicalNote !== 'string' || body.clinicalNote.length > NOTE_MAX) throw fail.invalid({ clinicalNote: `must be text of at most ${NOTE_MAX} characters` });
    const updated = await appointments.update(a.id, { clinicalNote: body.clinicalNote.trim() });
    await access(user, 'update', updated);
    logger.info('appointment.note_updated', { id: a.id, patientId: a.patientId });
    return { status: 200, body: view(user)(updated) };
  });

  router.add('POST', '/appointments/:id/cancel', async ({ user, params }) => {
    const a = await load(user, params.id);
    const updated = await appointments.updateIf(a.id, (row) => row.status === 'booked', { status: 'cancelled' });
    if (!updated) throw fail.conflict('Only a booked appointment can be cancelled.');
    await access(user, 'update', updated);
    logger.info('appointment.cancelled', { id: a.id, patientId: a.patientId });
    return { status: 200, body: view(user)(updated) };
  }, { optionalBody: true });
}

module.exports = { register };
