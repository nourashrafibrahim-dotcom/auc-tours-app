// Prepare trips (checklist) and confirm or cancel trips (minimum decision, cancellation, guest choices).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const tripOf = async (code, date) => (await sql`select t.id from trip t join tour o on o.id = t.tour_id where o.code = ${code} and t.start_date = ${date}`)[0].id;

test('preparation checklist: defaults, edit, ready when all three are recorded', async () => {
  const lina = await tok('lina.emad@auctours.example');
  const id = await tripOf('si', '2027-01-10');
  let r = await call('GET', `/api/staff/departures/${id}`, null, lina);
  assert.equal(r.body.preparation.length, 3); assert.equal(r.body.ready, false); assert.ok(r.body.suppliers.length >= 1);
  assert.deepEqual(r.body.preparation.map((x) => x.item_type), ['Accommodation', 'Meals', 'Transport']);
  const sup = r.body.suppliers.find((x) => x.supplier_type === 'Transport');
  const items = r.body.preparation.map((x) => ({ ...x, supplier_id: sup.id, booking_reference: 'REF-' + x.item_type, cost: 1000 }));
  assert.equal((await call('PUT', `/api/staff/departures/${id}/preparation`, { items: [{ item_type: 'Spa' }] }, lina)).status, 400);
  r = await call('PUT', `/api/staff/departures/${id}/preparation`, { items: [...items, { item_type: 'Other', description: 'Permits', cost: 250 }] }, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', `/api/staff/departures/${id}`, null, lina);
  assert.equal(r.body.preparation.length, 4); assert.equal(r.body.ready, false, 'the permit item has no supplier or reference');
  assert.equal(r.body.preparation.find((x) => x.item_type === 'Meals').status, 'Booked', 'recorded items move to Booked');
  const extra = r.body.preparation.find((x) => x.item_type === 'Other');
  r = await call('PUT', `/api/staff/departures/${id}/preparation`, { items: r.body.preparation.filter((x) => x.id !== extra.id) }, lina);
  r = await call('GET', `/api/staff/departures/${id}`, null, lina);
  assert.equal(r.body.preparation.length, 3); assert.equal(r.body.ready, true);
  const list = (await call('GET', '/api/staff/departures', null, lina)).body.departures.find((d) => d.trip_id === id);
  assert.equal(list.prep_cost, 3000);
});

test('minimum decision: run anyway, or cancel with guest choices and automatic refunds', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  const run = await tripOf('si', '2026-12-20');
  assert.equal((await call('POST', `/api/staff/departures/${run}/run`, null, lina)).status, 403);
  let r = await call('POST', `/api/staff/departures/${run}/run`, null, hassan); assert.equal(r.status, 200);
  r = await call('GET', `/api/staff/departures/${run}`, null, lina); assert.equal(r.body.departure.run_below_minimum, true);
  // Cancel Safaga 14 Dec (Klaus AT-4120 + others). A Siwa date is not an alternative for a Safaga guest.
  const id = await tripOf('he', '2026-12-14');
  assert.equal((await call('POST', `/api/staff/departures/${id}/cancel`, { reason_code: 'Other', reason: 'x' }, hassan)).status, 400);
  r = await call('POST', `/api/staff/departures/${id}/cancel`, { reason_code: 'Guide unavailable', reason: 'our health guide is unwell' }, hassan);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.departure.choice_deadline);
  assert.equal((await call('POST', `/api/staff/departures/${id}/cancel`, { reason_code: 'Other', reason: 'again please' }, hassan)).status, 409);
  r = await call('GET', '/api/bookings/AT-4120', null, null, { email: 'klaus.becker@example.com' });
  const b = r.body.booking; assert.equal(b.trip_cancelled.choice_open, true); assert.match(b.trip_cancelled.reason, /unwell/);
  assert.ok(b.trip_cancelled.alternatives.length >= 1); assert.ok(b.messages.find((m) => /unwell/.test(m.body)), 'cancellation message in My trip');
  assert.equal((await call('POST', '/api/bookings/AT-4120/move', { email: 'klaus.becker@example.com', trip_id: run })).status, 409, 'other tour refused');
  const alt = b.trip_cancelled.alternatives[0].trip_id;
  r = await call('POST', '/api/bookings/AT-4120/move', { email: 'klaus.becker@example.com', trip_id: alt });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.notEqual(r.body.booking.reference, 'AT-4120'); assert.equal(r.body.booking.status, 'Confirmed');
  assert.ok(r.body.booking.messages.find((m) => m.subject === 'Booking confirmation'));
  r = await call('GET', '/api/bookings/AT-4120', null, null, { email: 'klaus.becker@example.com' });
  assert.equal(r.body.booking.status, 'Moved'); assert.equal(r.body.booking.moved_to.start_date, b.trip_cancelled.alternatives[0].start_date);
  // Staff see each guest's choice; the deadline passes and the rest are refunded.
  r = await call('GET', `/api/staff/departures/${id}`, null, lina);
  assert.equal(r.body.departure.status, 'Cancelled'); assert.ok(r.body.choices.find((c) => c.reference === 'AT-4120' && c.status === 'Moved'));
  const pending = r.body.choices.filter((c) => c.status === 'Confirmed'); assert.ok(pending.length >= 1);
  const [{ email: pe }] = await sql`select x.email from booking b join tourist x on x.id = b.tourist_id where b.reference = ${pending[0].reference}`;
  r = await call('POST', `/api/bookings/${pending[0].reference}/refund`, { email: pe });
  assert.equal(r.body.booking.status, 'Cancelled'); assert.equal(r.body.booking.refund_amount, r.body.booking.total_amount);
  await sql`update trip set choice_deadline = now() - interval '1 minute' where id = ${id}`;
  r = await call('GET', `/api/staff/departures/${id}`, null, lina);
  assert.equal(r.body.choices.filter((c) => c.status === 'Confirmed').length, 0, 'everyone settled at the deadline');
  assert.ok(r.body.choices.every((c) => c.status === 'Moved' || c.refund_amount > 0));
});
