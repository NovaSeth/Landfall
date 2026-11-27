'use strict';
const { canSee } = require('./items.js');

const INTEGER = /^\d{1,9}$/;
const RETENTION_DAYS = 90;

// The checks a search runs before it touches the store. params: the request's URLSearchParams. options.paging: the
// route takes limit and offset; options.retention: the route needs olderThan. Returns null when the search may go
// ahead, or { status, error } to answer with.
function checkSearch(params, user, { paging = false, retention = false } = {}) {
  const station = params.get('station');
  if (station !== null && !canSee(user, station)) return { status: 403, error: 'you may not see the items of this station' };

  const q = params.get('q');
  if (q !== null && q.length > 100) return { status: 400, error: 'q is at most 100 characters' };

  if (paging) {
    const limit = params.get('limit');
    if (limit !== null && (!INTEGER.test(limit) || Number(limit) < 1 || Number(limit) > 100)) return { status: 400, error: 'limit is 1 to 100' };
    const offset = params.get('offset');
    if (offset !== null && !INTEGER.test(offset)) return { status: 400, error: 'offset is 0 or more' };
  }

  if (retention) {
    const olderThan = params.get('olderThan');
    if (olderThan === null || !INTEGER.test(olderThan) || Number(olderThan) < RETENTION_DAYS) {
      return { status: 400, error: `olderThan is required and at least ${RETENTION_DAYS} days` };
    }
  }
  return null;
}

module.exports = { checkSearch, RETENTION_DAYS };
