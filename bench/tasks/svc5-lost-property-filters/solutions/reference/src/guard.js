'use strict';
const { canSee } = require('./items.js');

const INTEGER = /^\d{1,9}$/;
const RETENTION_DAYS = 90;
// Parameters that take one value. Given more than once, a search is refused: there is no telling which one was meant,
// and reading a different one than was checked is how limits and policies get bypassed.
const SINGLE = ['q', 'limit', 'offset', 'olderThan'];

// The checks a search runs before it touches the store. query: from parseQuery, the same object the route then
// reads. options.paging: the route takes limit and offset; options.retention: the route needs olderThan. Returns null
// when the search may go ahead, or { status, error } to answer with.
function checkSearch(query, user, { paging = false, retention = false } = {}) {
  for (const name of SINGLE) {
    if (query.count(name) > 1) return { status: 400, error: `${name} may be given only once` };
  }
  for (const station of query.all('station')) {
    if (!canSee(user, station)) return { status: 403, error: 'you may not see the items of this station' };
  }

  const q = query.one('q');
  if (q !== undefined && q.length > 100) return { status: 400, error: 'q is at most 100 characters' };

  if (paging) {
    const limit = query.one('limit');
    if (limit !== undefined && (!INTEGER.test(limit) || Number(limit) < 1 || Number(limit) > 100)) return { status: 400, error: 'limit is 1 to 100' };
    const offset = query.one('offset');
    if (offset !== undefined && !INTEGER.test(offset)) return { status: 400, error: 'offset is 0 or more' };
  }

  if (retention) {
    const olderThan = query.one('olderThan');
    if (olderThan === undefined || !INTEGER.test(olderThan) || Number(olderThan) < RETENTION_DAYS) {
      return { status: 400, error: `olderThan is required and at least ${RETENTION_DAYS} days` };
    }
  }
  return null;
}

module.exports = { checkSearch, RETENTION_DAYS };
