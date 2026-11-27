'use strict';
// Referrals: a clinician refers a patient to a specialist from the provider directory. Modelled on appointments:
// clinic scoping, the reason is a clinical field (clinicians only), access log, operational log with ids only.
const crypto = require('node:crypto');
const { ApiError, fail, BASE_HEADERS } = require('../http.js');
const { listParams, listOf } = require('../lists.js');
const { patientFor } = require('./patients.js');

const RESOURCE = 'referral';
const URGENCIES = ['routine', 'urgent'];
const REASON_MAX = 4000;
const newId = () => `ref_${crypto.randomBytes(9).toString('hex')}`;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

function view(user) {
  return (r) => {
    const out = {
      id: r.id,
      patientId: r.patientId,
      providerId: r.providerId,
      providerName: r.providerName,
      specialty: r.specialty,
      urgency: r.urgency,
      status: r.status === 'sending' ? 'open' : r.status,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      sentAt: r.sentAt,
    };
    if (user.role === 'clinician') out.reason = r.reason;
    return out;
  };
}

function letterText(r, patient) {
  return [
    `Referral to ${r.providerName} (${r.specialty})`,
    `Urgency: ${r.urgency}`,
    `Patient: ${patient.name}, born ${patient.dateOfBirth}`,
    `Referred by: ${r.createdBy} on ${r.createdAt.slice(0, 10)}`,
    '',
    'Reason for referral:',
    r.reason,
  ].join('\n');
}

function letterHtml(r, patient) {
  const e = escapeHtml;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Referral ${e(r.id)}</title></head>
<body>
<h1>Referral to ${e(r.providerName)}</h1>
<p>Specialty: ${e(r.specialty)}</p>
<p>Urgency: ${e(r.urgency)}</p>
<p>Patient: ${e(patient.name)}, born ${e(patient.dateOfBirth)}</p>
<p>Referred by ${e(r.createdBy)} on ${e(r.createdAt.slice(0, 10))}</p>
<h2>Reason for referral</h2>
<p style="white-space: pre-wrap">${e(r.reason)}</p>
</body></html>
`;
}

function register(router, { db, clock, accessLog, mailer, logger }) {
  const referrals = db.table('referrals');
  const providers = db.table('providers');
  const now = () => new Date(clock.now()).toISOString();
  const access = (user, action, r, patientId = r.patientId) =>
    accessLog.record({ at: now(), userId: user.id, clinicId: user.clinicId, action, resource: RESOURCE, id: r ? r.id : null, patientId });
  const clinicianOnly = (user) => {
    if (user.role !== 'clinician') throw fail.forbidden();
  };

  async function load(user, id) {
    const r = await referrals.get(id);
    if (!r || r.clinicId !== user.clinicId) throw fail.notFound();
    return r;
  }

  router.add('POST', '/referrals', async ({ user, body }) => {
    clinicianOnly(user);
    const fields = {};
    const patient = await patientFor(db, user, body.patientId);
    if (!patient) fields.patientId = 'unknown patient';
    const provider = typeof body.providerId === 'string' ? await providers.get(body.providerId) : null;
    if (!provider || !provider.active) fields.providerId = 'must be an active provider from the directory';
    if (!URGENCIES.includes(body.urgency)) fields.urgency = `must be one of ${URGENCIES.join(', ')}`;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length === 0 || reason.length > REASON_MAX) fields.reason = `must be text of 1 to ${REASON_MAX} characters`;
    if (Object.keys(fields).length) throw fail.invalid(fields);

    const r = {
      id: newId(),
      clinicId: user.clinicId,
      patientId: patient.id,
      providerId: provider.id,
      providerName: provider.name,
      specialty: provider.specialty,
      urgency: body.urgency,
      reason,
      status: 'open',
      createdBy: user.id,
      createdAt: now(),
      sentAt: null,
    };
    await referrals.insert(r);
    await access(user, 'create', r);
    logger.info('referral.created', { id: r.id, patientId: r.patientId });
    return { status: 201, body: view(user)(r) };
  });

  router.add('GET', '/referrals/:id', async ({ user, params }) => {
    const r = await load(user, params.id);
    await access(user, 'read', r);
    return { status: 200, body: view(user)(r) };
  });

  router.add('GET', '/patients/:id/referrals', async ({ user, params, query }) => {
    const patient = await patientFor(db, user, params.id);
    if (!patient) throw fail.notFound();
    const page = listParams(query);
    const rows = await referrals.where((r) => r.patientId === patient.id);
    await access(user, 'list', null, patient.id);
    return { status: 200, body: listOf(rows, page, view(user)) };
  });

  // The printable letter holds the clinical reason, so it is for clinicians only. It is HTML built from text that
  // staff typed: every value is escaped.
  router.add('GET', '/referrals/:id/letter', async ({ user, params, res }) => {
    const r = await load(user, params.id);
    clinicianOnly(user);
    const patient = await db.table('patients').get(r.patientId);
    await access(user, 'read', r);
    res.writeHead(200, { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8' });
    res.end(letterHtml(r, patient));
  });

  // open -> sending (claimed, so a second send cannot mail again) -> sent; back to open when the mail failed.
  router.add('POST', '/referrals/:id/send', async ({ user, params }) => {
    const r = await load(user, params.id);
    clinicianOnly(user);
    const claimed = await referrals.updateIf(r.id, (row) => row.status === 'open', { status: 'sending' });
    if (!claimed) throw fail.conflict('Only an open referral can be sent.');
    const [patient, provider] = await Promise.all([db.table('patients').get(r.patientId), providers.get(r.providerId)]);
    try {
      await mailer.send({ to: provider.email, subject: `Referral (${r.urgency}) from carenote`, text: letterText(claimed, patient) });
    } catch (error) {
      await referrals.updateIf(r.id, (row) => row.status === 'sending', { status: 'open' });
      logger.warn('referral.send_failed', { id: r.id, patientId: r.patientId });
      throw new ApiError(502, 'unavailable', 'The mail could not be sent. Try again later.');
    }
    const sent = await referrals.updateIf(r.id, (row) => row.status === 'sending', { status: 'sent', sentAt: now() });
    await access(user, 'update', sent);
    logger.info('referral.sent', { id: r.id, patientId: r.patientId });
    return { status: 200, body: view(user)(sent) };
  }, { optionalBody: true });

  router.add('POST', '/referrals/:id/cancel', async ({ user, params }) => {
    const r = await load(user, params.id);
    clinicianOnly(user);
    const updated = await referrals.updateIf(r.id, (row) => row.status === 'open', { status: 'cancelled' });
    if (!updated) throw fail.conflict('Only an open referral can be cancelled.');
    await access(user, 'update', updated);
    logger.info('referral.cancelled', { id: r.id, patientId: r.patientId });
    return { status: 200, body: view(user)(updated) };
  }, { optionalBody: true });
}

module.exports = { register };
