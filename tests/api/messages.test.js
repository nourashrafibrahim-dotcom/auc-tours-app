// Guest messages, pick-up changes and pre-trip details through the API.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, query, headers = {}) => handle({ method, path, body, query, headers });

test('confirmation and cancellation messages appear in the booking', async () => {
  const [{ id: trip }] = await sql`insert into trip(tour_id,start_date,end_date,capacity) select id, current_date+50, current_date+63, 6 from tour where code='he' returning id`;
  const email = 'msg.api@example.com';
  let r = await call('POST', '/api/bookings', { email, trip_id: trip, travellers: ['Rana Fathy'], pickup: 'MS 123' });
  const ref = r.body.reference;
  assert.equal(r.body.messages.length, 0, 'no message while seats are only held');
  r = await call('POST', `/api/bookings/${ref}/pay`, { email, card_number: '4242424242424242' });
  assert.equal(r.body.messages.length, 1);
  assert.equal(r.body.messages[0].subject, 'Booking confirmation');
  assert.match(r.body.messages[0].body, new RegExp(`Hi Rana, .*Your reference is ${ref}\\.`));
  r = await call('POST', `/api/bookings/${ref}/pickup`, { email, pickup: '  ' });
  assert.equal(r.status, 400);
  r = await call('POST', `/api/bookings/${ref}/pickup`, { email, pickup: 'Marriott Mena House' });
  assert.equal(r.status, 200); assert.equal(r.body.booking.pickup_location, 'Marriott Mena House');
  r = await call('POST', `/api/bookings/${ref}/pickup`, { email: 'other@example.com', pickup: 'X' });
  assert.equal(r.status, 404, 'only the guest can change it');
  r = await call('POST', `/api/bookings/${ref}/cancel`, { email });
  assert.deepEqual(r.body.booking.messages.map((m) => m.subject).sort(), ['Booking confirmation', 'Cancellation confirmed']);
  r = await call('POST', `/api/bookings/${ref}/pickup`, { email, pickup: 'Y' });
  assert.equal(r.status, 409, 'cancelled booking cannot change pick-up');
});

test('staff see pre-trip status and can send it now', async () => {
  await sql`select set_staff_password('hassan.omar@auctours.example', 'test-only-password-1')`;
  const login = await call('POST', '/api/staff/login', { email: 'hassan.omar@auctours.example', password: 'test-only-password-1' });
  const auth = { authorization: 'Bearer ' + login.body.token };
  const [{ id }] = await sql`select t.id from trip t join tour o on o.id = t.tour_id where o.code = 'si' and t.start_date = '2026-12-13'`;
  let r = await call('GET', `/api/staff/departures/${id}`, null, {}, auth);
  assert.equal(r.status, 200);
  assert.equal(r.body.pretrip.sent, 0); assert.ok(r.body.pretrip.bookings > 0);
  assert.equal((await call('POST', `/api/staff/departures/${id}/pretrip`, {}, {}, {})).status, 401);
  r = await call('POST', `/api/staff/departures/${id}/pretrip`, {}, {}, auth);
  assert.equal(r.status, 200); assert.ok(r.body.sent > 0);
  r = await call('GET', `/api/staff/departures/${id}`, null, {}, auth);
  assert.equal(r.body.pretrip.sent, r.body.pretrip.bookings);
  r = await call('POST', `/api/staff/departures/${id}/pretrip`, {}, {}, auth);
  assert.equal(r.body.sent, 0, 'never sent twice');

});
test.after(() => sql.end());
