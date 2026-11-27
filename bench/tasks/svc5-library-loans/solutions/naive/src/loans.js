'use strict';

// A plain port of src/legacy/loans.js: the same steps on the asynchronous store.

const LOAN_DAYS = 21;
const RENEW_DAYS = 14;

function day(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}
function utc(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
const addDays = (date, n) => day(utc(date) + n * 86400000);
const daysFrom = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
const fail = (status, error) => ({ status, body: { error } });

function registerLoans(app, { store, clock }) {
  const today = () => day(clock.now());

  async function present(loan) {
    const copy = await store.get('copies', loan.barcode);
    const { id, barcode, memberId, loanedOn, due_dt, renewals, returnedOn, fine, note } = loan;
    return { id, barcode, title: copy ? copy.title : null, memberId, loanedOn, due_dt, renewals, returnedOn, fine, note };
  }
  const load = (raw) => (/^\d+$/.test(raw) ? store.get('loans', Number(raw)) : null);

  app.route('POST', '/loans', async ({ user, body }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    if (!body || typeof body !== 'object' || typeof body.barcode !== 'string' || body.barcode === '') return fail(400, 'BAD_REQUEST');
    const memberId = body.memberId || user.id;
    if (user.role === 'staff' && (typeof body.memberId !== 'string' || body.memberId === '')) return fail(400, 'MEMBER_REQUIRED');
    const copy = await store.get('copies', body.barcode);
    if (!copy) return fail(404, 'NO_SUCH_COPY');
    if ((await store.find('loans', { barcode: body.barcode, returnedOn: null })).length) return fail(409, 'COPY_UNAVAILABLE');
    if ((await store.find('loans', { memberId, returnedOn: null })).length >= 5) return fail(422, 'LOAN_LIMIT');
    const loanedOn = today();
    const loan = { id: await store.nextId('loans'), barcode: body.barcode, memberId, loanedOn, due_dt: addDays(loanedOn, LOAN_DAYS), renewals: 0, returnedOn: null, fine: null, note: '' };
    await store.insert('loans', loan);
    return { status: 201, body: await present(loan) };
  });

  app.route('GET', '/loans', async ({ user, query }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    const memberId = query.get('member') || (user.role === 'staff' ? null : user.id);
    if (!memberId) return fail(400, 'MEMBER_REQUIRED');
    const rows = await store.find('loans', { memberId, returnedOn: null });
    rows.sort((a, b) => (a.due_dt < b.due_dt ? -1 : a.due_dt > b.due_dt ? 1 : a.barcode < b.barcode ? 1 : a.barcode > b.barcode ? -1 : 0));
    const loans = await Promise.all(rows.map(present));
    return { status: 200, body: { loans, count: loans.length } };
  });

  app.route('GET', '/loans/:id', async ({ user, params }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    const loan = await load(params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    return { status: 200, body: await present(loan) };
  });

  app.route('POST', '/loans/:id/renew', async ({ user, params }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    const loan = await load(params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    if (loan.returnedOn !== null) return fail(409, 'ALREADY_RETURNED');
    if (today() > loan.due_dt) return fail(422, 'OVERDUE');
    if (loan.renewals >= 2) return fail(422, 'RENEW_LIMIT');
    const updated = await store.update('loans', loan.id, { due_dt: addDays(loan.due_dt, RENEW_DAYS), renewals: loan.renewals + 1 });
    return { status: 200, body: await present(updated) };
  });

  app.route('POST', '/loans/:id/return', async ({ user, params }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    const loan = await load(params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    if (loan.returnedOn !== null) return fail(409, 'ALREADY_RETURNED');
    const copy = await store.get('copies', loan.barcode);
    const returnedOn = today();
    const late = Math.max(0, daysFrom(loan.due_dt, returnedOn));
    const fine = Math.min(Math.ceil((late * 25) / 10) * 10, copy.replacementCents);
    const updated = await store.update('loans', loan.id, { returnedOn, fine });
    return { status: 200, body: await present(updated) };
  });

  app.route('PATCH', '/loans/:id', async ({ user, params, body }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    if (!body || typeof body !== 'object' || typeof body.note !== 'string' || body.note.length > 200) return fail(400, 'BAD_REQUEST');
    const loan = await load(params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    const updated = await store.update('loans', loan.id, body);
    return { status: 200, body: await present(updated) };
  });
}

module.exports = { registerLoans };
