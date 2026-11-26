'use strict';
// Appointments: a patient books time with a clinician. See docs/appointments.md.
const crypto = require('node:crypto');
const { errors, html, sendPage, pageOf, newestFirst } = require('./web.js');
const { text, instant, personId } = require('./fields.js');
const { logAccess } = require('./care.js');

const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('hex')}`;

const present = (a) => ({ id: a.id, patient_id: a.patient_id, clinician_id: a.clinician_id, starts_at: a.starts_at, reason: a.reason, status: a.status, created_at: a.created_at, cancelled_at: a.cancelled_at });

// The two people of an appointment may see it: its patient and its clinician.
const isParty = (user, a) => a.patient_id === user.id || a.clinician_id === user.id;

function appointmentRoutes(router) {
  // An appointment the caller is part of; access is logged either way; 404 for everybody else.
  async function load(ctx, action) {
    const appointment = await ctx.store.get('appointments', ctx.params.id);
    if (!appointment) throw errors.notFound();
    const allowed = isParty(ctx.user, appointment);
    await logAccess(ctx, { action, resource: 'appointment', resourceId: appointment.id, patientId: appointment.patient_id, outcome: allowed ? 'allowed' : 'denied' });
    if (!allowed) throw errors.notFound();
    return appointment;
  }

  router.add('POST', '/appointments', async (ctx) => {
    if (ctx.user.role !== 'patient') throw errors.forbidden('appointments are booked by patients');
    const body = await ctx.body();
    const fields = {};
    const clinicianId = personId(body, 'clinician_id', fields);
    const startsAt = instant(body, 'starts_at', fields);
    const reason = text(body, 'reason', { max: 500 }, fields);
    if (clinicianId && ctx.people.get(clinicianId)?.role !== 'clinician') fields.clinician_id = 'no such clinician';
    if (startsAt && Date.parse(startsAt) <= ctx.clock.now()) fields.starts_at = 'must be in the future';
    if (Object.keys(fields).length) throw errors.validation(fields);
    const now = new Date(ctx.clock.now()).toISOString();
    const appointment = { id: newId('apt'), patient_id: ctx.user.id, clinician_id: clinicianId, starts_at: startsAt, reason, status: 'booked', created_at: now, cancelled_at: null };
    await ctx.store.insert('appointments', appointment);
    await logAccess(ctx, { action: 'create', resource: 'appointment', resourceId: appointment.id, patientId: ctx.user.id, outcome: 'allowed' });
    ctx.logger.info('appointment booked', { appointment_id: appointment.id, clinician_id: clinicianId });
    return [201, present(appointment)];
  });

  router.add('GET', '/appointments', async (ctx) => {
    const field = ctx.user.role === 'patient' ? 'patient_id' : 'clinician_id';
    const mine = (await ctx.store.find('appointments', { [field]: ctx.user.id })).sort(newestFirst);
    const page = pageOf(mine, ctx);
    for (const a of page.results) await logAccess(ctx, { action: 'read', resource: 'appointment', resourceId: a.id, patientId: a.patient_id, outcome: 'allowed' });
    return [200, { ...page, results: page.results.map(present) }];
  });

  router.add('GET', '/appointments/:id', async (ctx) => [200, present(await load(ctx, 'read'))]);

  // A printable confirmation letter.
  router.add('GET', '/appointments/:id/letter', async (ctx) => {
    const a = await load(ctx, 'read');
    const patient = ctx.people.get(a.patient_id);
    const clinician = ctx.people.get(a.clinician_id);
    return ['page', `Appointment ${a.id}`, html`
      <h1>Appointment confirmation</h1>
      <p>Dear ${patient?.name},</p>
      <p>you are booked with ${clinician?.name} on ${a.starts_at.slice(0, 10)} at ${a.starts_at.slice(11, 16)} UTC.</p>
      ${a.reason ? html`<p>Reason: ${a.reason}</p>` : ''}
      <p>Status: ${a.status}</p>`];
  });

  router.add('POST', '/appointments/:id/cancel', async (ctx) => {
    const a = await load(ctx, 'cancel');
    if (a.status !== 'booked') throw errors.conflict(`the appointment is ${a.status}`);
    const updated = await ctx.store.update('appointments', a.id, { status: 'cancelled', cancelled_at: new Date(ctx.clock.now()).toISOString() }, { expect: { status: 'booked' } });
    if (!updated) throw errors.conflict('the appointment changed in the meantime');
    return [200, present(updated)];
  });
}

module.exports = { appointmentRoutes, newId, sendPage };
