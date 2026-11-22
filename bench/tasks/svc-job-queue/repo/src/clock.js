'use strict';

// The clock interface the queue takes all time from: now() in milliseconds, plus timers.
const realClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

// A clock for tests: time stands still until advance(ms) moves it. Timers fire in the order they fall due, with now()
// set to their due time; timers set while advancing fire in the same advance when they fall due before its end.
// A timer that is already due when it is set (ms <= 0) fires on the next turn of the event loop, like a real one.
function createManualClock(start = Date.UTC(2026, 0, 1)) {
  let now = start;
  let seq = 0;
  const timers = new Map(); // handle -> { due, seq, fn }

  const fireDue = () => {
    for (;;) {
      let next = null;
      for (const [handle, timer] of timers) {
        if (timer.due <= now && (!next || timer.due < next[1].due || (timer.due === next[1].due && timer.seq < next[1].seq))) next = [handle, timer];
      }
      if (!next) return;
      timers.delete(next[0]);
      next[1].fn();
    }
  };

  return {
    now: () => now,
    setTimeout(fn, ms) {
      const delay = Number.isFinite(ms) && ms > 0 ? ms : 0;
      const handle = { id: ++seq };
      timers.set(handle, { due: now + delay, seq, fn });
      if (delay === 0) setImmediate(fireDue);
      return handle;
    },
    clearTimeout(handle) {
      timers.delete(handle);
    },
    // Moves time forward by ms, firing every timer that falls due on the way.
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const timer of timers.values()) if (timer.due <= target && (!next || timer.due < next.due)) next = timer;
        if (!next) break;
        now = Math.max(now, next.due);
        fireDue();
      }
      now = target;
    },
    // Number of timers set and not yet fired or cleared.
    pending: () => timers.size,
  };
}

module.exports = { realClock, createManualClock };
