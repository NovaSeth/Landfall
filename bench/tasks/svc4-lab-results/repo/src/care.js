'use strict';
// Who may touch a patient's records (docs/conventions.md, "Care relationship"), and the access log every read and
// change of patient data goes to.
const { errors } = require('./web.js');

// A clinician cares for a patient when the patient has, or had, an appointment with them (any status).
async function caresFor(store, clinicianId, patientId) {
  const shared = await store.find('appointments', { clinician_id: clinicianId, patient_id: patientId });
  return shared.length > 0;
}

// May `user` see records of `patientId`? Patients: only their own. Clinicians: patients they care for.
async function mayAccessPatient(ctx, patientId) {
  if (ctx.user.role === 'patient') return ctx.user.id === patientId;
  if (ctx.user.role === 'clinician') return caresFor(ctx.store, ctx.user.id, patientId);
  return false;
}

// One entry per access to patient data, allowed or denied. Ids only, never clinical content.
function logAccess(ctx, { action, resource, resourceId = null, patientId, outcome }) {
  return ctx.accessLog.record({
    at: new Date(ctx.clock.now()).toISOString(),
    actor_id: ctx.user.id,
    action,
    resource,
    resource_id: resourceId,
    patient_id: patientId,
    outcome,
  });
}

// Checks access to a patient's records for `action` on `resource`; logs the decision; throws 404 when denied.
async function requirePatientAccess(ctx, patientId, { action, resource, resourceId = null }) {
  const allowed = await mayAccessPatient(ctx, patientId);
  await logAccess(ctx, { action, resource, resourceId, patientId, outcome: allowed ? 'allowed' : 'denied' });
  if (!allowed) throw errors.notFound();
}

module.exports = { caresFor, mayAccessPatient, logAccess, requirePatientAccess };
