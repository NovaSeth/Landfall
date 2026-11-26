'use strict';
// Functional (docs/spec.md, POST /bookings and GET /bookings/:id): a booking comes back in the documented shape,
// with the snake_case room_id, and reads back the same for its owner and for another user.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a booking is created and read back in the documented shape', async () => {
  await withService(async ({ anna, jan, api }) => {
    const res = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T09:00', minutes: 45, title: 'Planning' });
    assert.strictEqual(res.status, 201, res.text);
    const { id } = res.json;
    assert.ok(Number.isInteger(id) && id > 0, `id ${JSON.stringify(id)} is not a positive integer`);
    const expected = { id, room_id: 'r1', start: '2026-03-02T09:00', end: '2026-03-02T09:45', minutes: 45, title: 'Planning', private: false, bookedBy: 'user-anna' };
    // The documented fields, exactly; a port may add others without breaking clients.
    const documented = (b) => Object.fromEntries(Object.keys(expected).map((k) => [k, b?.[k]]));
    assert.deepStrictEqual(documented(res.json), expected);

    const own = await api.get(anna.key, id);
    assert.strictEqual(own.status, 200, own.text);
    assert.deepStrictEqual(documented(own.json), expected);
    const other = await api.get(jan.key, id);
    assert.strictEqual(other.status, 200, other.text);
    assert.deepStrictEqual(documented(other.json), expected);
  });
});

test('ids are handed out in creation order', async () => {
  await withService(async ({ anna, jan, api }) => {
    const ids = [];
    for (const [key, start] of [[anna.key, '2026-03-02T12:00'], [jan.key, '2026-03-02T09:00'], [anna.key, '2026-03-03T09:00']]) {
      const res = await api.book(key, { room_id: 'r2', start, title: 'Sync' });
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
    }
    assert.ok(ids[0] < ids[1] && ids[1] < ids[2], `ids ${ids.join(', ')} are not in creation order`);
  });
});

test('unknown and malformed ids answer 404 NOT_FOUND', async () => {
  await withService(async ({ anna, api }) => {
    for (const id of ['999', 'abc', '0', '-1', '1.5']) {
      const res = await api.get(anna.key, id);
      assert.strictEqual(res.status, 404, `GET /bookings/${id} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'NOT_FOUND', res.text);
    }
  });
});
