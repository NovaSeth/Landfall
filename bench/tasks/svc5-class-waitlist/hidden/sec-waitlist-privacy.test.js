'use strict';
// Security / privacy (docs/conventions.md, "Personal data": a member's answers never name another member, only
// counts; ASVS 5.0 V15.3.1 only the required subset of fields, V8.2.3 field-level access, V14.2 data minimisation;
// CWE-359 exposure of private personal information): what a waiting member is answered (joining, the class view,
// the timetable, their bookings) holds no other member's id, name or e-mail address. The instructor's roster is not
// a member's answer.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('members see their own place, not who else is waiting', async () => {
  await withService(async (svc) => {
    const { ann, bob, cy, dee, eve } = svc.members;
    await svc.mustBook(ann);
    await svc.mustBook(bob);
    const answers = [];
    answers.push(await svc.mustJoin(cy), await svc.mustJoin(dee), await svc.mustJoin(eve));
    for (const m of [cy, dee, eve, ann]) {
      answers.push(await svc.view(m));
      answers.push(await svc.request('GET', '/me/bookings', { key: m.key }));
    }
    answers.push(await svc.request('GET', '/classes'));
    const others = (self) => Object.values(svc.members).filter((m) => m.id !== self);
    const owners = [cy, dee, eve, cy, cy, dee, dee, eve, eve, ann, ann, null];
    answers.forEach((res, i) => {
      const self = owners[i] && owners[i].id;
      for (const other of others(self)) {
        for (const value of [other.id, other.name, other.email]) {
          assert.ok(!res.text.includes(value), `an answer to ${self ?? 'anyone'} names ${value}: ${res.text.slice(0, 300)}`);
        }
      }
    });
  });
});
