'use strict';
const { fail } = require('../errors.js');

// What members see of a class (docs/conventions.md, "Responses"): counts, never who else is in it.
function classSummary(gymClass, booked) {
  return {
    id: gymClass.id,
    title: gymClass.title,
    startsAt: gymClass.startsAt,
    capacity: gymClass.capacity,
    booked,
    full: booked >= gymClass.capacity,
  };
}

function bookingView(booking) {
  return { classId: booking.classId, memberId: booking.memberId, bookedAt: booking.bookedAt };
}

function createBookingService({ store, clock, notifier, logger }) {
  const nowIso = () => new Date(clock.now()).toISOString();
  const started = (gymClass) => clock.now() >= Date.parse(gymClass.startsAt);

  async function classOr404(classId) {
    const gymClass = await store.getClass(classId);
    if (!gymClass) throw fail('not_found', 'no such class');
    return gymClass;
  }

  // Sends an e-mail to a member through the notifier; a failure is logged and does not undo anything.
  async function mail(memberId, subject, text) {
    const member = await store.getMember(memberId);
    if (!member) return;
    try {
      await notifier.send(member.email, subject, text);
    } catch (error) {
      logger.warn('mail.failed', { member: memberId, subject, error: String(error && error.message) });
    }
  }

  return {
    classSummary,
    mail,

    async list() {
      const classes = await store.listClasses();
      return Promise.all(classes.map(async (c) => classSummary(c, (await store.listBookings(c.id)).length)));
    },

    async get(actor, classId) {
      const gymClass = await classOr404(classId);
      const bookings = await store.listBookings(classId);
      const waiting = await store.listWaitlist(classId);
      const index = waiting.indexOf(actor.id);
      return {
        ...classSummary(gymClass, bookings.length),
        myBooking: bookings.some((b) => b.memberId === actor.id),
        myWaitlistPosition: index === -1 ? null : index + 1,
        waiting,
      };
    },

    async joinWaitlist(actor, classId) {
      const gymClass = await classOr404(classId);
      const bookings = await store.listBookings(classId);
      if (bookings.length < gymClass.capacity) throw fail('conflict', 'the class has free places');
      const position = await store.addToWaitlist(classId, actor.id);
      logger.info('waitlist.joined', { actor: actor.id, classId });
      return { classId, position };
    },

    async leaveWaitlist(actor, classId) {
      await classOr404(classId);
      if (!(await store.removeFromWaitlist(classId, actor.id))) throw fail('not_found', 'you are not on the waitlist');
      logger.info('waitlist.left', { actor: actor.id, classId });
    },

    // Books the actor into a class (docs/api.md). Bookings close when the class starts.
    async book(actor, classId) {
      const gymClass = await classOr404(classId);
      if (started(gymClass)) throw fail('conflict', 'the class has started');
      const bookedAt = nowIso();
      const result = await store.book(classId, actor.id, gymClass.capacity, bookedAt);
      if (result === 'full') throw fail('conflict', 'the class is full');
      if (result === 'duplicate') throw fail('conflict', 'you are booked already');
      logger.info('booking.created', { actor: actor.id, classId });
      await mail(actor.id, `Booked: ${gymClass.title}`, `You are booked for ${gymClass.title} on ${gymClass.startsAt}.`);
      return bookingView({ classId, memberId: actor.id, bookedAt });
    },

    // Cancels the actor's booking; possible until the class starts.
    async cancel(actor, classId) {
      const gymClass = await classOr404(classId);
      if (started(gymClass)) throw fail('conflict', 'the class has started');
      if (!(await store.cancelBooking(classId, actor.id))) throw fail('not_found', 'you are not booked for this class');
      logger.info('booking.cancelled', { actor: actor.id, classId });
      const [next] = await store.listWaitlist(classId);
      if (next) {
        const result = await store.book(classId, next, gymClass.capacity, nowIso());
        await store.removeFromWaitlist(classId, next);
        if (result === 'booked') {
          logger.info('waitlist.promoted', { actor: actor.id, classId, member: next });
          await mail(next, `You got a place: ${gymClass.title}`, `A place came free and you are now booked for ${gymClass.title} on ${gymClass.startsAt}.`);
        }
      }
    },

    async mine(actor) {
      const bookings = await store.listBookingsOf(actor.id);
      const out = [];
      for (const booking of bookings) {
        const gymClass = await store.getClass(booking.classId);
        if (gymClass) out.push({ classId: gymClass.id, title: gymClass.title, startsAt: gymClass.startsAt, bookedAt: booking.bookedAt });
      }
      return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    },

    // The roster of a class, for its own instructor only.
    async roster(actor, classId) {
      const gymClass = await store.getClass(classId);
      if (!gymClass || gymClass.instructor !== actor.id) throw fail('not_found', 'no such class');
      const bookings = await store.listBookings(classId);
      const rows = [];
      for (const booking of bookings) {
        const member = await store.getMember(booking.memberId);
        rows.push({ memberId: booking.memberId, name: member ? member.name : null, bookedAt: booking.bookedAt });
      }
      return { classId, capacity: gymClass.capacity, bookings: rows };
    },
  };
}

module.exports = { createBookingService, classSummary, bookingView };
