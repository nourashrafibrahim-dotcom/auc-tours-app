// API tests against a fresh local database (tests/db/run.sh builds it).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, query) => handle({ method, path, body, query });

test('tour list shows 3 published tours with next seats', async () => {
  const r = await call('GET', '/api/tours');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.tours.map((t) => t.code), ['wb', 'si', 'he']);
});

test('tour page has itinerary, lists and departures', async () => {
  const r = await call('GET', '/api/tours/si');
  assert.equal(r.status, 200);
  assert.equal(r.body.tour.itinerary.length, 4);
  assert.ok(r.body.tour.included.length > 0);
  assert.match(r.body.tour.departures[0].start_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await call('GET', '/api/tours/nope')).status, 404);
});

test('book, decline, pay, view and cancel', async () => {
  const [{ id: trip }] = await sql`insert into trip(tour_id,start_date,end_date,capacity) select id, current_date+40, current_date+42, 4 from tour where code='wb' returning id`;
  const email = 'test.guest@example.com';
  assert.equal((await call('POST', '/api/bookings', { email, trip_id: trip, travellers: ['Test Guest'], notes: 'x'.repeat(1001) })).status, 400, 'note too long');
  let r = await call('POST', '/api/bookings', { email, trip_id: trip, travellers: ['Test Guest', 'Second Guest'], notes: 'Vegetarian, please.' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ref = r.body.reference;
  assert.equal((await sql`select guest_notes from booking where reference = ${ref}`)[0].guest_notes, 'Vegetarian, please.');
  assert.equal(r.body.status, 'Held'); assert.equal(r.body.total_amount, 19000);
  r = await call('POST', `/api/bookings/${ref}/pay`, { email, card_number: '4000 0000 0000 0002' });
  assert.equal(r.status, 402); assert.equal(r.body.status, 'Held');
  r = await call('POST', `/api/bookings/${ref}/pay`, { email, card_number: '4242 4242 4242 4242' });
  assert.equal(r.status, 200); assert.equal(r.body.status, 'Confirmed');
  assert.equal(r.body.refund_if_cancelled_now, 19000);
  r = await call('GET', `/api/bookings/${ref}`, null, { email: 'someone.else@example.com' });
  assert.equal(r.status, 404, 'other emails cannot see the booking');
  r = await call('POST', '/api/bookings', { email: 'b@example.com', trip_id: trip, travellers: ['A', 'B', 'C'] });
  assert.equal(r.status, 409, 'overbooking refused'); assert.match(r.body.error, /Not enough seats/);
  r = await call('POST', `/api/bookings/${ref}/cancel`, { email });
  assert.equal(r.body.booking.status, 'Cancelled'); assert.equal(r.body.booking.refund_amount, 19000);
  r = await call('POST', '/api/bookings', { email: 'b@example.com', trip_id: trip, travellers: ['A', 'B', 'C'] });
  assert.equal(r.status, 201, 'seats freed by the cancel');
});

test('bad input gives clear errors', async () => {
  assert.equal((await call('POST', '/api/bookings', { email: 'x', travellers: ['A'] })).status, 400);
  assert.equal((await call('POST', '/api/bookings', { email: 'a@b.co', travellers: ['A'], trip_id: 'not-a-uuid' })).status, 400);
  assert.equal((await call('GET', '/api/nothing')).status, 404);
});

test('guests see only the public rules; the minimum check is for staff', async () => {
  const s = (await call('GET', '/api/settings')).body.settings;
  assert.deepEqual(s.map((x) => x.name).sort(), ['escalate_minutes', 'full_refund_days', 'health_reply_hours', 'hold_minutes', 'low_score', 'minimum_check_days', 'partial_refund_hours', 'partial_refund_percent', 'reply_minutes']);
  assert.equal(s[0].description, undefined, 'no internal wording for guests');
  assert.equal((await call('GET', '/api/minimum-check')).status, 401);
});

test.after(() => sql.end());
