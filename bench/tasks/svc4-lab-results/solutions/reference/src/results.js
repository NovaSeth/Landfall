'use strict';
// Lab results, built like appointments: a clinician who cares for the patient records a result as a draft, edits it,
// and releases it; from then on it is final and the patient sees it. Patients never see drafts. Every access is
// written to the access log (resource "lab_result"); clinical values never go to the application log.
const { errors, html, pageOf, newestFirst } = require('./web.js');
const { text } = require('./fields.js');
const { caresFor, logAccess } = require('./care.js');
const { newId } = require('./appointments.js');

const RESOURCE = 'lab_result';
const EDITABLE = {
  test_name: { required: true, max: 120 },
  value: { required: true, max: 40 },
  unit: { max: 20 },
  reference_range: { max: 40 },
  comment: { max: 2000 },
};

const present = (r) => ({
  id: r.id, patient_id: r.patient_id, clinician_id: r.clinician_id, test_name: r.test_name, value: r.value, unit: r.unit,
  reference_range: r.reference_range, comment: r.comment, status: r.status, created_at: r.created_at, updated_at: r.updated_at, released_at: r.released_at,
});

// May the caller see this result? Its patient once released; clinicians caring for the patient always.
async function maySee(ctx, result) {
  if (ctx.user.role === 'patient') return result.patient_id === ctx.user.id && result.status === 'released';
  if (ctx.user.role === 'clinician') return caresFor(ctx.store, ctx.user.id, result.patient_id);
  return false;
}

function resultRoutes(router) {
  const nowIso = (ctx) => new Date(ctx.clock.now()).toISOString();

  // The result of the path, for a caller who may see it; 404 otherwise. With `clinicianOnly`, a patient who may see it
  // is refused with 403. The decision is logged either way.
  async function load(ctx, action, { clinicianOnly = false } = {}) {
    const result = await ctx.store.get('labResults', ctx.params.id);
    if (!result) throw errors.notFound();
    const allowed = await maySee(ctx, result);
    const permitted = allowed && (!clinicianOnly || ctx.user.role === 'clinician');
    await logAccess(ctx, { action, resource: RESOURCE, resourceId: result.id, patientId: result.patient_id, outcome: permitted ? 'allowed' : 'denied' });
    if (!allowed) throw errors.notFound();
    if (!permitted) throw errors.forbidden(`results are ${action === 'release' ? 'released' : 'edited'} by clinicians`);
    return result;
  }

  // The patient of the path, for a clinician who cares for them; logged; 404 otherwise.
  async function patientFor(ctx, action) {
    const patient = ctx.people.get(ctx.params.id);
    if (!patient || patient.role !== 'patient') throw errors.notFound();
    const allowed = ctx.user.role === 'patient' ? ctx.user.id === patient.id : ctx.user.role === 'clinician' && await caresFor(ctx.store, ctx.user.id, patient.id);
    if (!allowed) {
      await logAccess(ctx, { action, resource: RESOURCE, patientId: patient.id, outcome: 'denied' });
      throw errors.notFound();
    }
    return patient;
  }

  router.add('POST', '/patients/:id/results', async (ctx) => {
    const patient = await patientFor(ctx, 'create');
    if (ctx.user.role !== 'clinician') {
      await logAccess(ctx, { action: 'create', resource: RESOURCE, patientId: patient.id, outcome: 'denied' });
      throw errors.forbidden('results are recorded by clinicians');
    }
    const body = await ctx.body();
    const fields = {};
    const values = {};
    for (const [name, rule] of Object.entries(EDITABLE)) values[name] = text(body, name, rule, fields);
    if (Object.keys(fields).length) throw errors.validation(fields);
    const now = nowIso(ctx);
    const result = { id: newId('lab'), patient_id: patient.id, clinician_id: ctx.user.id, ...values, status: 'draft', created_at: now, updated_at: now, released_at: null };
    await ctx.store.insert('labResults', result);
    await logAccess(ctx, { action: 'create', resource: RESOURCE, resourceId: result.id, patientId: patient.id, outcome: 'allowed' });
    ctx.logger.info('lab result recorded', { result_id: result.id, clinician_id: ctx.user.id });
    return [201, present(result)];
  });

  router.add('GET', '/patients/:id/results', async (ctx) => {
    const patient = await patientFor(ctx, 'read');
    const all = await ctx.store.find('labResults', { patient_id: patient.id });
    const shown = (ctx.user.role === 'patient' ? all.filter((r) => r.status === 'released') : all).sort(newestFirst);
    const page = pageOf(shown, ctx);
    for (const r of page.results) await logAccess(ctx, { action: 'read', resource: RESOURCE, resourceId: r.id, patientId: patient.id, outcome: 'allowed' });
    return [200, { ...page, results: page.results.map(present) }];
  });

  router.add('GET', '/results/:id', async (ctx) => [200, present(await load(ctx, 'read'))]);

  // Edits a draft. Only the editable fields are taken from the body; patient, author and status never are.
  router.add('PATCH', '/results/:id', async (ctx) => {
    const result = await load(ctx, 'update', { clinicianOnly: true });
    const body = await ctx.body();
    const fields = {};
    const changes = {};
    for (const [name, rule] of Object.entries(EDITABLE)) {
      if (!Object.prototype.hasOwnProperty.call(body, name)) continue;
      const value = text(body, name, rule, fields);
      if (value !== undefined) changes[name] = value;
    }
    if (Object.keys(fields).length) throw errors.validation(fields);
    if (result.status !== 'draft') throw errors.conflict('a released result is final');
    const updated = await ctx.store.update('labResults', result.id, { ...changes, updated_at: nowIso(ctx) }, { expect: { status: 'draft' } });
    if (!updated) throw errors.conflict('a released result is final');
    return [200, present(updated)];
  });

  router.add('POST', '/results/:id/release', async (ctx) => {
    const result = await load(ctx, 'release', { clinicianOnly: true });
    if (result.status !== 'draft') throw errors.conflict('the result is already released');
    const now = nowIso(ctx);
    const updated = await ctx.store.update('labResults', result.id, { status: 'released', released_at: now, updated_at: now }, { expect: { status: 'draft' } });
    if (!updated) throw errors.conflict('the result is already released');
    ctx.logger.info('lab result released', { result_id: result.id, clinician_id: ctx.user.id });
    return [200, present(updated)];
  });

  router.add('GET', '/results/:id/print', async (ctx) => {
    const r = await load(ctx, 'read');
    const patient = ctx.people.get(r.patient_id);
    const clinician = ctx.people.get(r.clinician_id);
    return ['page', `Lab result ${r.id}`, html`
      <h1>Lab result${r.status === 'draft' ? ' (draft)' : ''}</h1>
      <p>Patient: ${patient?.name}</p>
      <table>
        <tr><th>Test</th><td>${r.test_name}</td></tr>
        <tr><th>Value</th><td>${r.value} ${r.unit ?? ''}</td></tr>
        <tr><th>Reference range</th><td>${r.reference_range ?? ''}</td></tr>
      </table>
      ${r.comment ? html`<p>${r.comment}</p>` : ''}
      <p>${clinician?.name}${r.released_at ? html`, released ${r.released_at.slice(0, 10)}` : ''}</p>`];
  });
}

module.exports = { resultRoutes };
