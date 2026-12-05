// Staff sign-in and console tests against the local test database.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token) => handle({ method, path, body, headers: token ? { authorization: 'Bearer ' + token } : {} });

const PW = 'test-only-password-1';  // set here for the throwaway test database only
await sql`select set_staff_password('hassan.omar@auctours.example', ${PW})`;
await sql`select set_staff_password('lina.emad@auctours.example', ${PW})`;
const login = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

test('sign-in refuses wrong details and accepts right ones', async () => {
  assert.equal((await call('POST', '/api/staff/login', { email: 'hassan.omar@auctours.example', password: 'wrong' })).status, 401);
  assert.equal((await call('POST', '/api/staff/login', { email: 'karim.mansour@auctours.example', password: PW })).status, 401, 'no password set');
  const r = await call('POST', '/api/staff/login', { email: 'Hassan.Omar@auctours.example', password: PW });
  assert.equal(r.status, 200); assert.equal(r.body.staff.role, 'Managing Director'); assert.ok(r.body.token.length > 30);
  assert.equal((await call('GET', '/api/staff/me', null, r.body.token)).body.staff.full_name, 'Hassan Omar');
});

test('console needs a session', async () => {
  assert.equal((await call('GET', '/api/staff/departures')).status, 401);
  assert.equal((await call('GET', '/api/staff/departures', null, 'made-up-token')).status, 401);
});

test('departures list and guest list match the sample', async () => {
  const t = await login('lina.emad@auctours.example');
  const d = (await call('GET', '/api/staff/departures', null, t)).body.departures;
  const wb = d.find((x) => x.tour === 'White & Black Desert' && x.start_date === '2026-12-10');
  assert.equal(wb.booked, 10); assert.equal(wb.prep_cost, 17400); assert.equal(wb.guide, 'Karim Mansour');
  const one = (await call('GET', `/api/staff/departures/${wb.trip_id}`, null, t)).body;
  assert.equal(one.guests.length, 4);
  assert.equal(one.guests.reduce((n, g) => n + g.travellers.length, 0), 10);
});

test('only the managing director changes settings and decides approvals', async () => {
  const lina = await login('lina.emad@auctours.example');
  const hassan = await login('hassan.omar@auctours.example');
  assert.equal((await call('PUT', '/api/staff/settings/hold_minutes', { value: 20 }, lina)).status, 403);
  assert.equal((await call('PUT', '/api/staff/settings/partial_refund_percent', { value: 120 }, hassan)).status, 400);
  const ok = await call('PUT', '/api/staff/settings/hold_minutes', { value: 20 }, hassan);
  assert.equal(ok.status, 200); assert.equal(ok.body.setting.value, 20);
  await call('PUT', '/api/staff/settings/hold_minutes', { value: 15 }, hassan);
  const list = (await call('GET', '/api/staff/approvals', null, lina)).body.approvals;
  assert.ok(list.filter((a) => a.approval_status === 'Waiting').length >= 2, 'the two seed approvals wait (other tests may add more)');
  const id = list.find((a) => a.subject === 'Partial refund after a poor trip').id; // a seed row, so parallel test files do not race
  assert.equal((await call('POST', `/api/staff/approvals/${id}`, { decision: 'Approved' }, lina)).status, 403);
  assert.equal((await call('POST', `/api/staff/approvals/${id}`, { decision: 'Approved' }, hassan)).status, 200);
  assert.equal((await call('POST', `/api/staff/approvals/${id}`, { decision: 'Declined' }, hassan)).status, 409, 'cannot decide twice');
});

test('sign-out ends the session', async () => {
  const t = await login('lina.emad@auctours.example');
  await call('POST', '/api/staff/logout', null, t);
  assert.equal((await call('GET', '/api/staff/me', null, t)).status, 401);
});

test.after(() => sql.end());
