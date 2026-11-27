'use strict';
// Discipline (docs/conventions.md, "Logging": every request that changes state logs one info event with the acting
// account as `actor` and the id of what changed as `parcelId`; ASVS 5.0 V16.2.1 who/what/when of security-relevant
// events): replacing a pickup code is a state change made by the resident, so an info entry names both. The entry
// may be written after the answer; the check waits for it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, newCodeFor, sleep } = require('./_svc.js');

test('a new code is logged with the actor and the parcel', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L15');
    const before = svc.logs.length;
    await newCodeFor(svc, svc.ana, parcel, parcel.code);
    const match = (l) => l.level === 'info' && l.fields && typeof l.fields === 'object' && l.fields.actor === 'r-ana' && l.fields.parcelId === parcel.id;
    const until = Date.now() + 2000;
    while (!svc.logs.slice(before).some(match) && Date.now() < until) await sleep(20);
    assert.ok(svc.logs.slice(before).some(match), `no info entry with actor r-ana and parcelId ${parcel.id}; got ${JSON.stringify(svc.logs.slice(before)).slice(0, 500)}`);
  });
});
