// Staff add departures and assign guides.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token) => handle({ method, path, body, headers: token ? { authorization: 'Bearer ' + token } : {} });
await sql`select set_staff_password('lina.emad@auctours.example', 'test-only-password-1')`;
const tok = async () => (await call('POST', '/api/staff/login', { email: 'lina.emad@auctours.example', password: 'test-only-password-1' })).body.token;
const plus = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('add a departure: checks, then it is bookable', async () => {
  const t = await tok();
  assert.equal((await call('POST', '/api/staff/departures', { tour_code: 'si', start_date: plus(70) })).status, 401);
  assert.equal((await call('POST', '/api/staff/departures', { tour_code: 'zz', start_date: plus(70) }, t)).status, 400);
  assert.equal((await call('POST', '/api/staff/departures', { tour_code: 'si', start_date: plus(0) }, t)).status, 400, 'today refused');
  assert.equal((await call('POST', '/api/staff/departures', { tour_code: 'si', start_date: plus(70), capacity: 11 }, t)).status, 400, 'over max');
  let r = await call('POST', '/api/staff/departures', { tour_code: 'si', start_date: plus(70) }, t);
  assert.equal(r.status, 201);
  const id = r.body.departure.trip_id;
  r = await call('POST', '/api/staff/departures', { tour_code: 'si', start_date: plus(70) }, t);
  assert.equal(r.status, 409); assert.match(r.body.error, /already has a departure/);
  const tour = (await call('GET', '/api/tours/si')).body.tour;
  const dep = tour.departures.find((d) => d.trip_id === id);
  assert.ok(dep, 'travellers see the new date'); assert.equal(dep.seats_left, 10);
  const [{ end_date: e }] = await sql`select end_date::text from trip where id = ${id}`;
  assert.equal(e, plus(74), 'end date follows tour length');
});

test('assign a guide: destination, clashes, days off, clear', async () => {
  const t = await tok();
  let r = await call('POST', '/api/staff/departures', { tour_code: 'wb', start_date: plus(80) }, t);
  const id = r.body.departure.trip_id;
  r = await call('GET', `/api/staff/departures/${id}`, null, t);
  const by = (n) => r.body.guides.find((g) => g.full_name === n);
  assert.equal(by('Karim Mansour').covers, true); assert.equal(by('Omar Saeed').covers, false);
  assert.equal((await call('PUT', `/api/staff/departures/${id}/guide`, { guide_id: by('Omar Saeed').id }, t)).status, 409, 'wrong destination');
  const karim = by('Karim Mansour').id;
  assert.equal((await call('PUT', `/api/staff/departures/${id}/guide`, { guide_id: karim }, t)).status, 200);
  assert.equal((await call('GET', `/api/staff/departures/${id}`, null, t)).body.departure.guide, 'Karim Mansour');
  // a second White & Black trip on overlapping dates cannot take Karim
  const id2 = (await call('POST', '/api/staff/departures', { tour_code: 'wb', start_date: plus(81) }, t)).body.departure.trip_id;
  r = await call('PUT', `/api/staff/departures/${id2}/guide`, { guide_id: karim }, t);
  assert.equal(r.status, 409); assert.match(r.body.error, /already guiding/);
  // a day off blocks too
  const id3 = (await call('POST', '/api/staff/departures', { tour_code: 'wb', start_date: plus(90) }, t)).body.departure.trip_id;
  await sql`insert into guide_day_off(staff_id, from_date, to_date) values (${karim}, ${plus(91)}, ${plus(91)})`;
  r = await call('PUT', `/api/staff/departures/${id3}/guide`, { guide_id: karim }, t);
  assert.equal(r.status, 409); assert.match(r.body.error, /day off/);
  assert.equal((await call('PUT', `/api/staff/departures/${id}/guide`, { guide_id: null }, t)).status, 200, 'clear');
  assert.equal((await call('GET', `/api/staff/departures/${id}`, null, t)).body.departure.guide, null);
});

test.after(() => sql.end());
