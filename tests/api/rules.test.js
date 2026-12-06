// Rule fixes from the 6 Dec audit: BR6, BR10, BR13, Map 1 steps 12-13, Map 3 steps 12-15, Map 4 steps 9 and 17.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

// Its own published tour (a copy of the Health trip), so these tests never meet other tests' departures.
const CODE = 'rt' + Date.now().toString(36);
const [{ id: TOUR }] = await sql`insert into tour(code, name, short_name, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, published_at)
  select ${CODE}, name || ' (rules)', short_name || ' rules', tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, now()
  from tour where code = 'he' returning id`;
await sql`insert into tour_itinerary_day(tour_id, sort_order, day_label, title, detail) select ${TOUR}, sort_order, day_label, title, detail from tour_itinerary_day where tour_id = (select id from tour where code = 'he')`;
await sql`insert into tour_inclusion(tour_id, included, sort_order, item) select ${TOUR}, included, sort_order, item from tour_inclusion where tour_id = (select id from tour where code = 'he')`;
await sql`insert into tour_inclusion(tour_id, included, sort_order, item) values (${TOUR}, true, 99, 'Guide')`; // a published tour lists what is included
// A departure of that tour starting in `days` days, with `n` paid guests (each its own booking).
let seq = 0;
async function departure(days, n, status = 'Open', len = 3) {
  const [t] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status)
    values (${TOUR}, current_date + ${days}::int, current_date + ${days + len - 1}::int, 20, ${status}) returning id`;
  const refs = [];
  for (let i = 0; i < n; i++) {
    const mail = `rules${++seq}.${Date.now()}@example.com`;
    const [x] = await sql`insert into tourist(full_name, email) values (${'Rule Guest ' + seq}, ${mail}) returning id`;
    const [b] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference)
      values (${x.id}, ${t.id}, 1, 10000, 'Confirmed', 'Paid', ${'PAY-R' + seq}) returning id, reference`;
    refs.push({ id: b.id, ref: b.reference, email: mail });
  }
  return { id: t.id, bookings: refs };
}
const msgs = async (bookingId, code) => (await sql`select count(*)::int as n from guest_message where booking_id = ${bookingId} and template_code = ${code}`)[0].n;
const status = async (id) => (await sql`select status from trip where id = ${id}`)[0].status;

test('Map 4 step 9: go-ahead on the check date when the minimum is met; below it, only the managing director starts the trip', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const met = await departure(3, 4); // he minimum is lower than 4, check date (7 days before) has passed
  const low = await departure(-1, 0); // started yesterday, nobody booked, no decision
  await sql`select tick_trips()`;
  assert.equal(await status(met.id), 'Confirmed');
  const [g] = await sql`select go_ahead_at, go_ahead_by from trip where id = ${met.id}`; assert.ok(g.go_ahead_at); assert.equal(g.go_ahead_by, null);
  assert.equal(await status(low.id), 'Open', 'a trip below its minimum with no decision does not start by itself');
  const r = await call('GET', `/api/staff/departures/${low.id}`, null, md); assert.equal(r.body.departure.minimum, 'Below minimum: decide');
  assert.equal((await call('POST', `/api/staff/departures/${low.id}/pretrip`, null, md)).status, 409, 'no pre-trip details without a go-ahead');
  assert.equal((await call('POST', `/api/staff/departures/${low.id}/run`, null, md)).status, 200);
  const d = (await call('GET', `/api/staff/departures/${low.id}`, null, md)).body.departure;
  assert.equal(d.go_ahead_by, 'Hassan Omar'); await sql`select tick_trips()`; assert.equal(await status(low.id), 'Running');
});

test('Map 3 steps 13-15: pre-trip details only for departures going ahead, never for a cancelled one', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const go = await departure(1, 4), off = await departure(2, 4);
  await sql`select * from cancel_trip(${off.id}, 'Weather or safety warning', 'a sandstorm warning', (select id from staff where email = 'hassan.omar@auctours.example'))`;
  await sql`select send_pretrip()`; await sql`select send_pretrip(${off.id})`;
  assert.equal(await msgs(go.bookings[0].id, 'pre'), 1);
  assert.equal(await msgs(off.bookings[0].id, 'pre'), 0, 'cancelled trip: no pre-trip details');
  assert.equal((await call('POST', `/api/staff/departures/${off.id}/pretrip`, null, md)).status, 409);
});

test('BR10: a finished trip asks every guest for a score once', async () => {
  const done = await departure(-3, 2, 'Confirmed', 2); // ended yesterday
  await sql`select tick_trips()`; await sql`select tick_trips()`;
  assert.equal(await status(done.id), 'Completed');
  assert.equal(await msgs(done.bookings[0].id, 'survey'), 1);
  const v = await call('GET', `/api/bookings/${done.bookings[0].ref}`, null, null, { email: done.bookings[0].email });
  assert.ok(v.body.booking.messages.some((m) => m.subject === 'How was your trip?')); assert.equal(v.body.booking.can_score, true);
});

test('Map 4 step 17: an approved refund exception is paid and the guest is told', async () => {
  const lina = await tok('lina.emad@auctours.example'), md = await tok('hassan.omar@auctours.example');
  const dep = await departure(20, 1); const b = dep.bookings[0];
  await sql`update booking set status = 'Cancelled', cancelled_at = now(), refund_amount = 5000, payment_status = 'Part refunded' where id = ${b.id}`;
  let r = await call('POST', '/api/requests', { name: 'Rule Guest', email: b.email, topic: 'Ask for a larger refund', message: 'My mother fell ill, please refund the rest.', booking_reference: b.ref });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  r = await call('POST', `/api/staff/queue/${ref}/escalate`, { kind: 'Exception', amount: 4000, reason: 'Medical reason with a note', proposal: 'Refund 4,000 more, 9,000 in total' }, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = (await call('GET', '/api/staff/approvals', null, md)).body.approvals.find((x) => x.reference === ref);
  r = await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Approved' }, md); assert.equal(r.status, 200); assert.equal(r.body.approval.refund_applied, true);
  const [bk] = await sql`select refund_amount::float as refund, payment_status from booking where id = ${b.id}`;
  assert.equal(bk.refund, 9000); assert.equal(bk.payment_status, 'Part refunded');
  assert.equal(await msgs(b.id, 'xrefund'), 1);
});

test('BR13: revenue is what guests paid and kept; open requests are counted', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const dep = await departure(5, 2);
  await sql`update tour set price_per_person = price_per_person + 1000 where id = ${TOUR}`; // a later price change does not change what was paid
  const [x] = await sql`insert into tourist(full_name, email) values ('Held Guest', ${'held.' + Date.now() + '@example.com'}) returning id`;
  await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, hold_expires_at) values (${x.id}, ${dep.id}, 1, 10000, 'Held', now() + interval '10 minutes')`;
  const r = await call('GET', '/api/staff/summary', null, md, {});
  const row = r.body.trips.find((t) => t.trip_id === dep.id);
  assert.equal(row.revenue, 20000, 'two paid bookings of 10,000; the held seat is not money');
  assert.equal(typeof r.body.service.open, 'number');
  await sql`update tour set price_per_person = price_per_person - 1000 where id = ${TOUR}`;
});

test('Map 3 step 12: the checklist is ready only with every standard item', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const dep = await departure(30, 1); await sql`select prep_defaults(${dep.id})`;
  const sup = (await sql`select id from supplier limit 1`)[0].id;
  await sql`update trip_preparation set supplier_id = ${sup}, booking_reference = 'X-1', cost = 100, status = 'Booked' where trip_id = ${dep.id}`;
  let r = await call('GET', `/api/staff/departures/${dep.id}`, null, md); assert.equal(r.body.ready, true);
  await sql`delete from trip_preparation where trip_id = ${dep.id} and item_type = 'Clinic'`;
  r = await call('GET', `/api/staff/departures/${dep.id}`, null, md); assert.equal(r.body.ready, false); assert.deepEqual(r.body.missing, ['Clinic']);
});

test('Map 1 steps 12-13: changing a published itinerary tells booked guests, every time', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const dep = await departure(40, 1); const b = dep.bookings[0];
  const t = (await call('GET', `/api/staff/design/${CODE}`, null, md)).body.tour;
  const body = { ...t, itinerary: t.itinerary.map((d, i) => i === 0 ? { ...d, detail: (d.detail || '') + ' Bring a hat.' } : d) };
  assert.equal((await call('PUT', `/api/staff/design/${CODE}`, body, md)).status, 200);
  assert.equal(await msgs(b.id, 'itin'), 1);
  assert.equal((await call('PUT', `/api/staff/design/${CODE}`, body, md)).status, 200);
  assert.equal(await msgs(b.id, 'itin'), 1, 'saving without a change sends nothing');
  assert.equal((await call('PUT', `/api/staff/design/${CODE}`, t, md)).status, 200);
  assert.equal(await msgs(b.id, 'itin'), 2);
  const v = await call('GET', `/api/bookings/${b.ref}`, null, null, { email: b.email }); assert.ok(v.body.booking.itinerary_updated_at);
});
