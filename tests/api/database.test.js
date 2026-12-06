// Database browser: view only, managing director and reviewer; reviewer refused everywhere else; secrets never sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example', 'reviewer@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

test('database: who may open it, and what it never shows', async () => {
  const hassan = await tok('hassan.omar@auctours.example'), lina = await tok('lina.emad@auctours.example'), rev = await tok('reviewer@auctours.example');
  assert.equal((await call('GET', '/api/staff/db')).status, 401);
  assert.equal((await call('GET', '/api/staff/db', null, lina)).status, 403);
  let r = await call('GET', '/api/staff/db', null, rev); assert.equal(r.status, 200);
  const names = r.body.tables.map((t) => t.name);
  for (const n of ['tour', 'booking', 'trip_seats', 'staff']) assert.ok(names.includes(n), n);
  for (const n of ['staff_session', 'tourist_session']) assert.ok(!names.includes(n), n + ' hidden');
  assert.equal(r.body.tables.find((t) => t.name === 'trip_seats').kind, 'view');
  assert.equal((await call('GET', '/api/staff/db', null, hassan)).status, 200);

  r = await call('GET', '/api/staff/db/staff', null, rev, {}); assert.equal(r.status, 200);
  assert.ok(r.body.rows.length > 0);
  assert.ok(r.body.rows.every((x) => x.password_hash === null || x.password_hash === 'Hidden'), 'password hashes masked');
  assert.ok(!JSON.stringify(r.body).includes('$2'), 'no bcrypt hash anywhere');
  r = await call('GET', '/api/staff/db/booking', null, rev, {});
  assert.equal(r.body.table.columns.find((c) => c.name === 'trip_id').links_to, 'trip');
  assert.ok(r.body.table.columns.find((c) => c.name === 'id').key);
  r = await call('GET', '/api/staff/db/health_question', null, rev, {});
  assert.ok(r.body.rows.every((x) => x.question_encrypted === null || x.question_encrypted === 'Encrypted'));

  r = await call('GET', '/api/staff/db/tour', null, rev, { q: 'siwa' }); assert.equal(r.status, 200);
  assert.ok(r.body.rows.length >= 1 && r.body.rows.every((x) => /siwa/i.test(Object.values(x).join(' '))));
  r = await call('GET', '/api/staff/db/booking', null, rev, { page: '2' }); assert.equal(r.body.page, 2);
  assert.equal((await call('GET', '/api/staff/db/tour', null, rev, { q: "%' or 1=1 --" })).body.rows.length, 0, 'search is a value, not SQL');
  assert.equal((await call('GET', '/api/staff/db/staff_session', null, rev, {})).status, 404);
  assert.equal((await call('GET', '/api/staff/db/pg_user', null, rev, {})).status, 404);
  assert.equal((await call('GET', '/api/staff/db/tour";drop table tour;--', null, rev, {})).status, 404);
});

test('reviewer: signs in, sees only the database, cannot change anything', async () => {
  const rev = await tok('reviewer@auctours.example');
  const me = await call('GET', '/api/staff/me', null, rev); assert.equal(me.status, 200); assert.equal(me.body.staff.role, 'Reviewer');
  for (const p of ['/api/staff/departures', '/api/staff/queue', '/api/staff/approvals', '/api/staff/summary', '/api/staff/health', '/api/staff/reviews', '/api/staff/admin/staff', '/api/guide/today'])
    assert.equal((await call('GET', p, null, rev, {})).status, 403, p);
  assert.equal((await call('POST', '/api/staff/departures', { tour: 'wb', start_date: '2027-01-10' }, rev)).status, 403);
  await assert.rejects(sql`update staff set health_access = true where email = 'reviewer@auctours.example'`, /reviewer cannot read health/);
});
