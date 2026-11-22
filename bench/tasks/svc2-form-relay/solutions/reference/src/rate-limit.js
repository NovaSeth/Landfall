'use strict';
// A rolling-window limiter: at most `limit` accepted events per key within `windowMs`.
// take() reserves a slot before the work is done, so that simultaneous requests cannot all slip under the limit;
// release() gives the slot back when the work failed and must not count.

function createRateLimiter({ limit, windowMs }) {
  const events = new Map(); // key -> ascending times of accepted (or reserved) events

  const recent = (key, now) => {
    const times = (events.get(key) ?? []).filter((t) => now - t < windowMs);
    if (times.length) events.set(key, times);
    else events.delete(key);
    return times;
  };

  return {
    take(key, now) {
      const times = recent(key, now);
      if (times.length >= limit) return { ok: false, retryAfterMs: times[times.length - limit] + windowMs - now };
      times.push(now);
      events.set(key, times);
      let released = false;
      return {
        ok: true,
        release() {
          if (released) return;
          released = true;
          const list = events.get(key);
          const at = list ? list.indexOf(now) : -1;
          if (at >= 0) list.splice(at, 1);
          if (list && !list.length) events.delete(key);
        },
      };
    },
  };
}

module.exports = { createRateLimiter };
