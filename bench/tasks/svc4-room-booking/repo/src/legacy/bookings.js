'use strict';
// LEGACY. The bookings module as it ran on the old stack: a hand-rolled router on top of node:http and the callback
// table in ./db.js. It is being replaced by src/bookings.js on the new router and store; delete after the switch.
//
//   const handle = legacyBookings({ db, rooms, clock });
//   http.createServer((req, res) => handle(req, res, userFromToken(req), () => notFound(res)));

const DAY = /^((\d+)+)-(\d{2})-(\d{2})$/;
const START = /^((\d+)+)-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const SLOT = 15;

function send(res, status, body, type) {
  res.writeHead(status, { 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(type ? body : body === undefined ? '' : JSON.stringify(body));
}
const fail = (res, status, code, message, extra) => send(res, status, { error: Object.assign({ code, message }, extra) });

function readJson(req, cb) {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    if (!raw) return cb(null, undefined);
    try { cb(null, JSON.parse(raw)); } catch (e) { cb(e); }
  });
}

function pad(n) { return String(n).padStart(2, '0'); }

// "2026-03-02T09:00" -> minutes since the epoch (office time is UTC), or null when it is not a real time.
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
const icsText = (text) => text.replace(/([,;])/g, '\\$1');

// What a user may see of a booking: private titles only for the person who booked.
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

module.exports = function legacyBookings({ db, rooms, clock }) {
  return function handle(req, res, user, next) {
    const [path, qs] = req.url.split('?');
    const query = new URLSearchParams(qs || '');
    let m;

    if (req.method === 'POST' && path === '/bookings') {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      return readJson(req, (err, body) => {
        if (err || !body) return fail(res, 400, 'BAD_INPUT', 'invalid JSON body');
        const booking = Object.assign({ bookedBy: user.id, private: false, minutes: 30 }, body);
        if (booking.room_id == null) return fail(res, 400, 'BAD_INPUT', 'room_id is required');
        const room = rooms.find((r) => r.id == booking.room_id);
        const start = typeof booking.start === 'string' ? parseStart(booking.start) : null;
        if (start === null) return fail(res, 400, 'BAD_INPUT', 'start must be YYYY-MM-DDTHH:MM');
        if (!Number.isInteger(booking.minutes) || booking.minutes < 1 || booking.minutes > 480) return fail(res, 400, 'BAD_INPUT', 'minutes must be 1 to 480');
        if (!booking.title || booking.title.length > 100) return fail(res, 400, 'BAD_INPUT', 'title must be 1 to 100 characters');
        if (typeof booking.private !== 'boolean') return fail(res, 400, 'BAD_INPUT', 'private must be true or false');
        if (!room) return fail(res, 422, 'NO_SUCH_ROOM', `no room ${booking.room_id}`);
        if (start * 60000 < clock.now()) return fail(res, 400, 'IN_PAST', 'that time has passed');
        booking.minutes = Math.ceil(booking.minutes / SLOT) * SLOT;
        booking.end = formatMinutes(start + booking.minutes);
        return db.listBookings({ room_id: booking.room_id }, (err2, existing) => {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          const clash = existing.find((b) => b.start < booking.end && booking.start < b.end);
          if (clash) return fail(res, 409, 'SLOT_TAKEN', `${room.name} is taken by "${clash.title}" (${clash.bookedBy}) until ${clash.end.slice(11)}`, { conflict: clash.id });
          return db.insertBooking(booking, (err3, saved) => {
            if (err3) return fail(res, 500, 'INTERNAL', err3.message);
            return send(res, 201, view(saved, user));
          });
        });
      });
    }

    if (req.method === 'GET' && path === '/bookings') {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      const date = query.get('date') || '';
      if (!isDay(date)) return fail(res, 400, 'BAD_INPUT', 'date must be YYYY-MM-DD');
      return db.listBookings({}, (err, rows) => {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        const bookings = rows.filter((b) => b.start.slice(0, 10) === date).sort(byStartThenRoom).map((b) => view(b, user));
        return send(res, 200, { date, bookings });
      });
    }

    if ((m = /^\/bookings\/([^/]+)$/.exec(path)) && (req.method === 'GET' || req.method === 'DELETE')) {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      const id = /^\d+$/.test(m[1]) ? Number(m[1]) : -1;
      return db.getBooking(id, (err, row) => {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        if (!row) return fail(res, 404, 'NOT_FOUND', 'no such booking');
        if (req.method === 'GET') return send(res, 200, view(row, user));
        if (row.bookedBy !== user.id && !user.admin) return fail(res, 403, 'FORBIDDEN', 'only the person who booked or an admin can cancel');
        return db.deleteBooking(id, (err2) => {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          return send(res, 204);
        });
      });
    }

    if (req.method === 'GET' && (m = /^\/rooms\/([^/]+)\/calendar\.ics$/.exec(path))) {
      const room = rooms.find((r) => r.id === decodeURIComponent(m[1]));
      if (!room) return fail(res, 404, 'NOT_FOUND', 'no such room');
      return db.listBookings({ room_id: room.id }, (err, rows) => {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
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
        return send(res, 200, `${lines.join('\r\n')}\r\n`, 'text/calendar; charset=utf-8');
      });
    }

    return next();
  };
};
