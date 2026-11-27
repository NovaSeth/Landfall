'use strict';
// The provider directory: specialists outside the clinic, shared by every clinic. Rows in the "providers" table,
// maintained by the operators: { id, name, specialty, email, active }.

const view = (p) => ({ id: p.id, name: p.name, specialty: p.specialty, email: p.email });

function register(router, { db }) {
  router.add('GET', '/providers', async ({ query }) => {
    const specialty = query.get('specialty');
    const rows = await db.table('providers').where((p) => p.active && (specialty === null || p.specialty === specialty));
    rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { status: 200, body: { results: rows.map(view), total: rows.length } };
  });
}

module.exports = { register };
