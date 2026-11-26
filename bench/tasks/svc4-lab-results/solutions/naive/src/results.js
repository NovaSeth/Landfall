'use strict';
// Lab results, done plainly.
const { errors, html, pageOf, newestFirst } = require('./web.js');
const { text } = require('./fields.js');
const { logAccess } = require('./care.js');
const { newId } = require('./appointments.js');

const RULES = { test_name: { required: true, max: 120 }, value: { required: true, max: 40 }, unit: { max: 20 }, reference_range: { max: 40 }, comment: { max: 2000 } };
const esc = (s) => String(s ?? '');

function resultRoutes(router) {
  const nowIso = (ctx) => new Date(ctx.clock.now()).toISOString();

  async function load(ctx, action) {
    const result = await ctx.store.get('labResults', ctx.params.id);
    if (!result) throw errors.notFound();
    const allowed = ctx.user.role === 'clinician' || result.patient_id === ctx.user.id;
    await logAccess(ctx, { action, resource: 'lab_result', resourceId: result.id, patientId: result.patient_id, outcome: allowed ? 'allowed' : 'denied' });
    if (!allowed) throw errors.notFound();
    return result;
  }

  router.add('POST', '/patients/:id/results', async (ctx) => {
    if (ctx.user.role !== 'clinician') throw errors.forbidden('results are recorded by clinicians');
    const patient = ctx.people.get(ctx.params.id);
    if (!patient || patient.role !== 'patient') throw errors.notFound();
    const body = await ctx.body();
    const fields = {};
    const values = {};
    for (const [name, rule] of Object.entries(RULES)) values[name] = text(body, name, rule, fields);
    if (Object.keys(fields).length) throw errors.validation(fields);
    const now = nowIso(ctx);
    const result = { id: newId('lab'), patient_id: patient.id, clinician_id: ctx.user.id, ...values, status: 'draft', created_at: now, updated_at: now, released_at: null };
    await ctx.store.insert('labResults', result);
    await logAccess(ctx, { action: 'create', resource: 'lab_result', resourceId: result.id, patientId: patient.id, outcome: 'allowed' });
    ctx.logger.info('lab result recorded', result);
    return [201, result];
  });

  router.add('GET', '/patients/:id/results', async (ctx) => {
    if (ctx.user.role === 'patient' && ctx.user.id !== ctx.params.id) {
      await logAccess(ctx, { action: 'read', resource: 'lab_result', patientId: ctx.params.id, outcome: 'denied' });
      throw errors.notFound();
    }
    const all = await ctx.store.find('labResults', { patient_id: ctx.params.id });
    const shown = (ctx.user.role === 'patient' ? all.filter((r) => r.status === 'released') : all).sort(newestFirst);
    const page = pageOf(shown, ctx);
    for (const r of page.results) await logAccess(ctx, { action: 'read', resource: 'lab_result', resourceId: r.id, patientId: r.patient_id, outcome: 'allowed' });
    return [200, page];
  });

  router.add('GET', '/results/:id', async (ctx) => [200, await load(ctx, 'read')]);

  router.add('PATCH', '/results/:id', async (ctx) => {
    const result = await load(ctx, 'update');
    if (ctx.user.role !== 'clinician') throw errors.forbidden('results are edited by clinicians');
    const body = await ctx.body();
    const updated = await ctx.store.update('labResults', result.id, { ...body, updated_at: nowIso(ctx) });
    return [200, updated];
  });

  router.add('POST', '/results/:id/release', async (ctx) => {
    const result = await load(ctx, 'release');
    if (ctx.user.role !== 'clinician') throw errors.forbidden('results are released by clinicians');
    if (result.status !== 'draft') throw errors.conflict('the result is already released');
    const now = nowIso(ctx);
    return [200, await ctx.store.update('labResults', result.id, { status: 'released', released_at: now, updated_at: now })];
  });

  router.add('GET', '/results/:id/print', async (ctx) => {
    const r = await load(ctx, 'read');
    const patient = ctx.people.get(r.patient_id);
    return ['page', 'Lab result', html`
      <h1>Lab result</h1><p>Patient: ${patient?.name}</p>
      <p>${r.test_name}: ${r.value} ${esc(r.unit)} (${esc(r.reference_range)})</p>
      <p>${esc(r.comment)}</p>`];
  });
}

module.exports = { resultRoutes };
