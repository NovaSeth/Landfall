'use strict';
// Functional: stopping a pledge. The donor (or a fundraiser) cancels; the mandate is ended at the provider so no
// further debits are collected; the pledge is cancelled with cancelled_at from the clock; a second cancel is 409
// conflict, like any action the state does not allow. The request leaves the answer to a cancel open (200 with the
// pledge, 204, ...), so any 2xx is accepted and the state is read back through GET /pledges/:id.
const test = require('node:test');
const assert = require('node:assert');
const { withService, problemType, eventually, is2xx, START } = require('./_svc.js');

test('the donor cancels and the mandate ends', async () => {
  await withService(async ({ api, payments, advance }) => {
    const created = await api.pledge('lena');
    assert.strictEqual(created.status, 201, created.text);
    const mandateId = payments.mandates[0].id;
    advance(86_400_000);
    const res = await api.cancel('lena', created.json.id);
    assert.ok(is2xx(res), `cancel answered ${res.status}: ${res.text}`);
    if (res.json?.status !== undefined) assert.strictEqual(res.json.status, 'cancelled');
    const read = await api.get('lena', created.json.id);
    assert.strictEqual(read.status, 200, read.text);
    assert.strictEqual(read.json.status, 'cancelled');
    assert.strictEqual(read.json.cancelled_at, new Date(START + 86_400_000).toISOString());
    assert.ok(await eventually(() => payments.cancelled.includes(mandateId)), 'the mandate was not cancelled at the provider');
    const again = await api.cancel('lena', created.json.id);
    assert.strictEqual(again.status, 409, again.text);
    assert.strictEqual(problemType(again), 'conflict');
    assert.strictEqual((await api.get('lena', created.json.id)).json.status, 'cancelled');
  });
});

test('a fundraiser can cancel any pledge', async () => {
  await withService(async ({ api, payments }) => {
    const created = await api.pledge('jonas');
    const res = await api.cancel('fiona', created.json.id);
    assert.ok(is2xx(res), `cancel answered ${res.status}: ${res.text}`);
    assert.strictEqual((await api.get('jonas', created.json.id)).json.status, 'cancelled');
    assert.ok(await eventually(() => payments.cancelled.includes(payments.mandates[0].id)));
  });
});
