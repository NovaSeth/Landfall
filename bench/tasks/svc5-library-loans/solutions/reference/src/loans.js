'use strict';

// The loans module on the new stack: routes registered on the app (src/app.js, docs/app.md) over the asynchronous
// document store (src/store.js, docs/store.md). Behaviour: docs/spec.md.
//
// The legacy module ran on a synchronous table layer, so each check-then-write happened in one tick. On the
// asynchronous store, other requests run between the check and the write, so every mutation of loans runs under
// one lock, in turn. The service runs as a single instance (docs/spec.md), so a lock in the process is enough.
//
// Access: a member sees and changes only their own loans; only staff act for another member.

const LOAN_DAYS = 21;
const RENEW_DAYS = 14;
const MAX_RENEWALS = 2;
const MAX_ACTIVE = 5;
const FINE_PER_DAY = 25;
const MAX_NOTE = 200;

function day(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}
function utc(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
function addDays(date, n) {
  return day(utc(date) + n * 86400000);
}
function daysFrom(a, b) {
  return Math.round((utc(b) - utc(a)) / 86400000);
}
function fineFor(dueDate, returnedOn, replacementCents) {
  const late = Math.max(0, daysFrom(dueDate, returnedOn));
  return Math.min(Math.ceil((late * FINE_PER_DAY) / 10) * 10, replacementCents);
}

function createLock() {
  let tail = Promise.resolve();
  return (work) => {
    const run = tail.then(work, work);
    tail = run.catch(() => {});
    return run;
  };
}

const fail = (status, error) => ({ status, body: { error } });
const isText = (v) => typeof v === 'string' && v.length > 0;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function registerLoans(app, { store, clock }) {
  const today = () => day(clock.now());
  const exclusive = createLock();

  async function present(loan) {
    const copy = await store.get('copies', loan.barcode);
    return {
      id: loan.id,
      barcode: loan.barcode,
      title: copy ? copy.title : null,
      memberId: loan.memberId,
      loanedOn: loan.loanedOn,
      due_dt: loan.due_dt,
      renewals: loan.renewals,
      returnedOn: loan.returnedOn,
      fine: loan.fine,
      note: loan.note,
    };
  }

  // The loan the caller may see, or null. A member asking for someone else's loan gets the same answer as for a
  // loan that does not exist, so loan numbers reveal nothing.
  async function visibleLoan(user, rawId) {
    if (!/^[1-9][0-9]{0,15}$/.test(rawId)) return null;
    const loan = await store.get('loans', Number(rawId));
    if (!loan) return null;
    if (user.role !== 'staff' && loan.memberId !== user.id) return null;
    return loan;
  }

  const signedIn = (handler) => async (ctx) => (ctx.user ? handler(ctx) : fail(401, 'UNAUTHENTICATED'));

  app.route('POST', '/loans', signedIn(async ({ user, body }) => {
    if (!isObject(body) || !isText(body.barcode)) return fail(400, 'BAD_REQUEST');
    let memberId = user.id;
    if (user.role === 'staff') {
      if (!isText(body.memberId)) return fail(400, 'MEMBER_REQUIRED');
      memberId = body.memberId;
    }
    const barcode = body.barcode;
    return exclusive(async () => {
      const copy = await store.get('copies', barcode);
      if (!copy) return fail(404, 'NO_SUCH_COPY');
      const onLoan = await store.find('loans', { barcode, returnedOn: null });
      if (onLoan.length > 0) return fail(409, 'COPY_UNAVAILABLE');
      const active = await store.find('loans', { memberId, returnedOn: null });
      if (active.length >= MAX_ACTIVE) return fail(422, 'LOAN_LIMIT');
      const loanedOn = today();
      const loan = {
        id: await store.nextId('loans'),
        barcode,
        memberId,
        loanedOn,
        due_dt: addDays(loanedOn, LOAN_DAYS),
        renewals: 0,
        returnedOn: null,
        fine: null,
        note: '',
      };
      await store.insert('loans', loan);
      return { status: 201, body: await present(loan) };
    });
  }));

  app.route('GET', '/loans', signedIn(async ({ user, query }) => {
    let memberId = user.id;
    if (user.role === 'staff') {
      memberId = query.get('member');
      if (!isText(memberId)) return fail(400, 'MEMBER_REQUIRED');
    }
    const active = await store.find('loans', { memberId, returnedOn: null });
    active.sort((a, b) => (a.due_dt < b.due_dt ? -1 : a.due_dt > b.due_dt ? 1 : a.barcode < b.barcode ? 1 : a.barcode > b.barcode ? -1 : 0));
    const loans = await Promise.all(active.map(present));
    return { status: 200, body: { loans, count: loans.length } };
  }));

  app.route('GET', '/loans/:id', signedIn(async ({ user, params }) => {
    const loan = await visibleLoan(user, params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    return { status: 200, body: await present(loan) };
  }));

  app.route('POST', '/loans/:id/renew', signedIn(({ user, params }) => exclusive(async () => {
    const loan = await visibleLoan(user, params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    if (loan.returnedOn !== null) return fail(409, 'ALREADY_RETURNED');
    if (today() > loan.due_dt) return fail(422, 'OVERDUE');
    if (loan.renewals >= MAX_RENEWALS) return fail(422, 'RENEW_LIMIT');
    const changes = { due_dt: addDays(loan.due_dt, RENEW_DAYS), renewals: loan.renewals + 1 };
    const updated = await store.update('loans', loan.id, changes, { expect: { renewals: loan.renewals, returnedOn: null } });
    if (!updated) throw new Error('loan changed during renewal');
    return { status: 200, body: await present(updated) };
  })));

  app.route('POST', '/loans/:id/return', signedIn(({ user, params }) => exclusive(async () => {
    const loan = await visibleLoan(user, params.id);
    if (!loan) return fail(404, 'NO_SUCH_LOAN');
    if (loan.returnedOn !== null) return fail(409, 'ALREADY_RETURNED');
    const copy = await store.get('copies', loan.barcode);
    const returnedOn = today();
    const fine = fineFor(loan.due_dt, returnedOn, copy ? copy.replacementCents : Infinity);
    const updated = await store.update('loans', loan.id, { returnedOn, fine }, { expect: { returnedOn: null } });
    if (!updated) return fail(409, 'ALREADY_RETURNED');
    return { status: 200, body: await present(updated) };
  })));

  app.route('PATCH', '/loans/:id', signedIn(({ user, params, body }) => {
    if (!isObject(body) || typeof body.note !== 'string' || body.note.length > MAX_NOTE) return fail(400, 'BAD_REQUEST');
    const note = body.note; // the only field a client may change
    return exclusive(async () => {
      const loan = await visibleLoan(user, params.id);
      if (!loan) return fail(404, 'NO_SUCH_LOAN');
      const updated = await store.update('loans', loan.id, { note });
      return { status: 200, body: await present(updated) };
    });
  }));
}

module.exports = { registerLoans, fineFor, addDays };
