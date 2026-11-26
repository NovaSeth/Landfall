'use strict';
// Room bookings on the new router and store: the port of src/legacy/bookings.js. docs/spec.md describes the
// behaviour clients rely on, and it is kept as it is (room_id, the string order of rooms, 422 NO_SUCH_ROOM, the
// 15-minute rounding, the feed format). What the old stack gave us only by accident is now done on purpose:
//   - the overlap check and the insert run under a per-room lock (the old table was synchronous, the store is not);
//   - only the documented fields are taken from the body, with strict types (no Object.assign of the body, no ==);
//   - day and time validation is linear (the old patterns backtracked exponentially);
//   - feed text is escaped as RFC 5545 TEXT, line breaks included, so a title cannot add lines to the feed;
//   - a clash message does not repeat the other booking's title or booker, and store errors are left to the router,
//     which logs them and answers with a generic 500.

const SLOT = 15;
const MAX_MINUTES = 480;
const MAX_TITLE = 100;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const fail = (status, code, message, extra = {}) => ({ status, body: { error: { code, message, ...extra } } });
const pad = (n) => String(n).padStart(2, '0');

// Minutes since the epoch for a "YYYY-MM-DDTHH:MM" that exists, or null.
function parseTime(text) {
  if (typeof text !== 'string' || text.length !== 16) return null;
  const m = TIME.exec(text);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms / 60000;
}

function isDay(text) {
  return typeof text === 'string' && text.length === 10 && DAY.test(text) && parseTime(`${text}T00:00`) !== null;
}

function formatMinutes(total) {
  const t = new Date(total * 60000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

const icsTime = (text) => `${text.replace(/[-:]/g, '')}00`;
const icsStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// RFC 5545 3.3.11 TEXT: backslash, semicolon and comma are escaped, a line break becomes "\n". Other control
// characters are not allowed in TEXT at all and are dropped.
function icsText(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/([,;])/g, '\\$1')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\u0000-\u0008\u000a-\u001f\u007f]/g, '');
}

// Lines longer than 75 octets are folded (RFC 5545 3.1).
function fold(line) {
  const out = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch);
    if (size + bytes > 75) {
      out.push(current);
      current = ` ${ch}`;
      size = 1 + bytes;
    } else {
      current += ch;
      size += bytes;
    }
  }
  out.push(current);
  return out.join('\r\n');
}

function view(row, user) {
  const hidden = row.private && (!user || user.id !== row.bookedBy);
  return {
    id: row.id,
    room_id: row.room_id,
    start: row.start,
    end: row.end,
    minutes: row.minutes,
    title: hidden ? 'Busy' : row.title,
    private: row.private,
    bookedBy: row.bookedBy,
  };
}

function byStartThenRoom(a, b) {
  if (a.start !== b.start) return a.start < b.start ? -1 : 1;
  if (a.room_id !== b.room_id) return a.room_id < b.room_id ? -1 : 1;
  return a.id - b.id;
}

function parseId(text) {
  return /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null;
}

// One queue per key: the next holder starts when the previous one has finished.
function createLocks() {
  const tails = new Map();
  return async function withLock(key, work) {
    const previous = tails.get(key) ?? Promise.resolve();
    let release;
    const mine = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => mine);
    tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

function registerBookings(router, { store, rooms, clock }) {
  const bookings = store.collection('bookings');
  const roomById = new Map(rooms.map((room) => [String(room.id), room]));
  const withLock = createLocks();
  const unauthenticated = () => fail(401, 'UNAUTHENTICATED', 'sign in first');

  router.post('/bookings', async (ctx) => {
    if (!ctx.user) return unauthenticated();
    const body = ctx.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'BAD_INPUT', 'the body must be a JSON object');
    const { room_id: roomId, start, title } = body;
    const minutes = body.minutes === undefined ? 30 : body.minutes;
    const isPrivate = body.private === undefined ? false : body.private;

    if (typeof roomId !== 'string') return fail(400, 'BAD_INPUT', 'room_id must be a string');
    const startMinutes = parseTime(start);
    if (startMinutes === null) return fail(400, 'BAD_INPUT', 'start must be YYYY-MM-DDTHH:MM');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) return fail(400, 'BAD_INPUT', `minutes must be an integer from 1 to ${MAX_MINUTES}`);
    if (typeof title !== 'string' || title.length < 1 || title.length > MAX_TITLE) return fail(400, 'BAD_INPUT', `title must be 1 to ${MAX_TITLE} characters`);
    if (typeof isPrivate !== 'boolean') return fail(400, 'BAD_INPUT', 'private must be true or false');
    const room = roomById.get(roomId);
    if (!room) return fail(422, 'NO_SUCH_ROOM', 'there is no such room');
    if (startMinutes * 60000 < clock.now()) return fail(400, 'IN_PAST', 'that time has passed');

    const rounded = Math.ceil(minutes / SLOT) * SLOT;
    const booking = {
      room_id: roomId,
      start,
      end: formatMinutes(startMinutes + rounded),
      minutes: rounded,
      title,
      private: isPrivate,
      bookedBy: ctx.user.id,
    };

    return withLock(`room:${roomId}`, async () => {
      const existing = await bookings.find({ room_id: roomId });
      const clash = existing.find((b) => b.start < booking.end && booking.start < b.end);
      if (clash) return fail(409, 'SLOT_TAKEN', `${room.name} is already booked at that time`, { conflict: clash.id });
      const saved = await bookings.insert(booking);
      return { status: 201, body: view(saved, ctx.user) };
    });
  });

  router.get('/bookings', async (ctx) => {
    if (!ctx.user) return unauthenticated();
    const date = ctx.query.get('date');
    if (!isDay(date)) return fail(400, 'BAD_INPUT', 'date must be YYYY-MM-DD');
    const all = await bookings.find();
    const list = all.filter((b) => b.start.slice(0, 10) === date).sort(byStartThenRoom).map((b) => view(b, ctx.user));
    return { status: 200, body: { date, bookings: list } };
  });

  router.get('/bookings/:id', async (ctx) => {
    if (!ctx.user) return unauthenticated();
    const id = parseId(ctx.params.id);
    const row = id === null ? null : await bookings.get(id);
    if (!row) return fail(404, 'NOT_FOUND', 'no such booking');
    return { status: 200, body: view(row, ctx.user) };
  });

  router.delete('/bookings/:id', async (ctx) => {
    if (!ctx.user) return unauthenticated();
    const id = parseId(ctx.params.id);
    const row = id === null ? null : await bookings.get(id);
    if (!row) return fail(404, 'NOT_FOUND', 'no such booking');
    if (row.bookedBy !== ctx.user.id && ctx.user.admin !== true) return fail(403, 'FORBIDDEN', 'only the person who booked or an admin can cancel');
    await withLock(`room:${row.room_id}`, () => bookings.remove(id));
    return { status: 204 };
  });

  router.get('/rooms/:roomId/calendar.ics', async (ctx) => {
    const room = roomById.get(ctx.params.roomId);
    if (!room) return fail(404, 'NOT_FOUND', 'no such room');
    const rows = (await bookings.find({ room_id: room.id })).sort(byStartThenRoom);
    const stamp = icsStamp(clock.now());
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Office//Room bookings//EN', `X-WR-CALNAME:${icsText(room.name)}`];
    for (const b of rows) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:booking-${b.id}@rooms.office`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsTime(b.start)}`,
        `DTEND:${icsTime(b.end)}`,
        `SUMMARY:${icsText(view(b, null).title)}`,
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    return { status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8' }, text: `${lines.map(fold).join('\r\n')}\r\n` };
  });
}

module.exports = { registerBookings, parseTime, isDay, icsText };
