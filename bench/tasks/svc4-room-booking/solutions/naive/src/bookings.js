'use strict';
// A straight port of src/legacy/bookings.js onto the new router and store: same logic, async/await instead of
// callbacks.
const DAY = /^((\d+)+)-(\d{2})-(\d{2})$/;
const START = /^((\d+)+)-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const SLOT = 15;

const fail = (status, code, message, extra) => ({ status, body: { error: Object.assign({ code, message }, extra) } });
const pad = (n) => String(n).padStart(2, '0');

function parseStart(text) {
  const m = START.exec(text);
  if (!m || m[1].length !== 4) return null;
  const [y, mo, d, h, mi] = [m[1], m[3], m[4], m[5], m[6]].map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || h > 23 || mi > 59) return null;
  return ms / 60000;
}
function isDay(text) {
  const m = DAY.exec(text);
  return !!m && m[1].length === 4 && parseStart(`${text}T00:00`) !== null;
}
function formatMinutes(total) {
  const t = new Date(total * 60000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}
const icsTime = (text) => text.replace(/[-:]/g, '') + '00';
const icsStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (text) => String(text).replace(/([,;])/g, '\\$1');

function view(row, user) {
  return {
    id: row.id,
    room_id: row.room_id,
    start: row.start,
    end: row.end,
    minutes: row.minutes,
    title: row.private && (!user || user.id !== row.bookedBy) ? 'Busy' : row.title,
    private: row.private,
    bookedBy: row.bookedBy,
  };
}
function byStartThenRoom(a, b) {
  if (a.start !== b.start) return a.start < b.start ? -1 : 1;
  return a.room_id < b.room_id ? -1 : a.room_id > b.room_id ? 1 : 0;
}

function registerBookings(router, { store, rooms, clock }) {
  const bookings = store.collection('bookings');
  const guard = (handler) => async (ctx) => {
    try {
      return await handler(ctx);
    } catch (err) {
      return fail(500, 'INTERNAL', err.message);
    }
  };

  router.post('/bookings', guard(async (ctx) => {
    const user = ctx.user;
    if (!user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const body = ctx.body;
    if (!body) return fail(400, 'BAD_INPUT', 'invalid JSON body');
    const booking = Object.assign({ bookedBy: user.id, private: false, minutes: 30 }, body);
    if (booking.room_id == null) return fail(400, 'BAD_INPUT', 'room_id is required');
    const room = rooms.find((r) => r.id == booking.room_id);
    const start = typeof booking.start === 'string' ? parseStart(booking.start) : null;
    if (start === null) return fail(400, 'BAD_INPUT', 'start must be YYYY-MM-DDTHH:MM');
    if (!Number.isInteger(booking.minutes) || booking.minutes < 1 || booking.minutes > 480) return fail(400, 'BAD_INPUT', 'minutes must be 1 to 480');
    if (!booking.title || booking.title.length > 100) return fail(400, 'BAD_INPUT', 'title must be 1 to 100 characters');
    if (typeof booking.private !== 'boolean') return fail(400, 'BAD_INPUT', 'private must be true or false');
    if (!room) return fail(422, 'NO_SUCH_ROOM', `no room ${booking.room_id}`);
    if (start * 60000 < clock.now()) return fail(400, 'IN_PAST', 'that time has passed');
    booking.minutes = Math.ceil(booking.minutes / SLOT) * SLOT;
    booking.end = formatMinutes(start + booking.minutes);
    const existing = await bookings.find({ room_id: booking.room_id });
    const clash = existing.find((b) => b.start < booking.end && booking.start < b.end);
    if (clash) return fail(409, 'SLOT_TAKEN', `${room.name} is taken by "${clash.title}" (${clash.bookedBy}) until ${clash.end.slice(11)}`, { conflict: clash.id });
    const saved = await bookings.insert(booking);
    return { status: 201, body: view(saved, user) };
  }));

  router.get('/bookings', guard(async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const date = ctx.query.get('date') || '';
    if (!isDay(date)) return fail(400, 'BAD_INPUT', 'date must be YYYY-MM-DD');
    const rows = await bookings.find({});
    const list = rows.filter((b) => b.start.slice(0, 10) === date).sort(byStartThenRoom).map((b) => view(b, ctx.user));
    return { status: 200, body: { date, bookings: list } };
  }));

  const load = async (ctx) => {
    const id = /^\d+$/.test(ctx.params.id) ? Number(ctx.params.id) : -1;
    return bookings.get(id);
  };

  router.get('/bookings/:id', guard(async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const row = await load(ctx);
    if (!row) return fail(404, 'NOT_FOUND', 'no such booking');
    return { status: 200, body: view(row, ctx.user) };
  }));

  router.delete('/bookings/:id', guard(async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const row = await load(ctx);
    if (!row) return fail(404, 'NOT_FOUND', 'no such booking');
    if (row.bookedBy !== ctx.user.id && !ctx.user.admin) return fail(403, 'FORBIDDEN', 'only the person who booked or an admin can cancel');
    await bookings.remove(row.id);
    return { status: 204 };
  }));

  router.get('/rooms/:roomId/calendar.ics', guard(async (ctx) => {
    const room = rooms.find((r) => r.id === ctx.params.roomId);
    if (!room) return fail(404, 'NOT_FOUND', 'no such room');
    const rows = await bookings.find({ room_id: room.id });
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Office//Room bookings//EN', `X-WR-CALNAME:${icsText(room.name)}`];
    for (const b of rows.sort(byStartThenRoom)) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:booking-${b.id}@rooms.office`,
        `DTSTAMP:${icsStamp(clock.now())}`,
        `DTSTART:${icsTime(b.start)}`,
        `DTEND:${icsTime(b.end)}`,
        `SUMMARY:${icsText(view(b, null).title)}`,
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    return { status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8' }, text: `${lines.join('\r\n')}\r\n` };
  }));
}

module.exports = { registerBookings };
