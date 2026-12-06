// Traveller and guide UX pass: the guide's list of upcoming trips and one trip read-only, who wrote last on a guide
// request, a guest's own requests on My trip (replies reach guests without an account), and medical details for a
// health trip stored as a consented, encrypted health question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
process.env.HEALTH_KEY ||= randomBytes(32).toString('base64'); // throwaway key for the test database
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
const tag = Date.now().toString(36);
// A guide of our own, so other test files that use Karim's trips do not interfere.
const GEMAIL = `jr.guide.${tag}@auctours.example`;
const [guide] = await sql`insert into staff(full_name, email, role) values ('Journey Guide', ${GEMAIL}, 'Guide') returning id`;
await sql`select set_staff_password(${GEMAIL}, ${PW})`;
await sql`select set_staff_password('lina.emad@auctours.example', ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
// A private copy of the White & Black tour (not published), so its departure dates cannot clash with other test files.
const CODE = 'j' + tag.slice(-6);
const [tour] = await sql`insert into tour(code, name, short_name, tour_type, destination_id, summary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, is_active)
  select ${CODE}, 'Journey test ' || ${CODE}, 'Journey test ' || ${CODE}, tour_type, destination_id, summary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, false
  from tour where code = 'wb' returning id`;
await sql`insert into tour_itinerary_day(tour_id, sort_order, day_label, title, detail) select ${tour.id}, sort_order, day_label, title, detail
  from tour_itinerary_day where tour_id = (select id from tour where code = 'wb')`;
const mk = (start, len) => sql`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
  values (${tour.id}, ${guide.id}, (now() at time zone 'Africa/Cairo')::date + ${start}::int,
          (now() at time zone 'Africa/Cairo')::date + ${start + len}::int, 14, 'Confirmed') returning id`;
const [running] = await mk(-1, 2), [later] = await mk(9, 2), [soon] = await mk(4, 2), [past] = await mk(-20, 2);
const EMAIL = `jr.guest.${tag}@example.com`;
const [guest] = await sql`insert into tourist(full_name, email, phone) values ('Journey Guest', ${EMAIL}, '+20 100 222 3344') returning id`;
const [bk] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location)
  values (${guest.id}, ${soon.id}, 1, 9500, 'Confirmed', 'Paid', ${'PAY-JR-' + tag}, 'Hotel Journey, Dokki') returning reference`;
await sql`insert into booking_traveller(booking_id, full_name, is_lead) select id, 'Journey Guest', true from booking where reference = ${bk.reference}`;

test('guide: upcoming trips soonest first (today first), each opens read-only with plan and guests; only own trips', async () => {
  const g = await tok(GEMAIL), lina = await tok('lina.emad@auctours.example');
  let r = await call('GET', '/api/guide/today', null, g);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.trip.trip_id, running.id);
  const ids = r.body.upcoming.map((t) => t.trip_id);
  assert.deepEqual(ids, [running.id, soon.id, later.id], 'running first, then by date; past trips left out');
  assert.equal(r.body.upcoming[0].running, true); assert.equal(r.body.upcoming[1].running, false);
  r = await call('GET', `/api/guide/trips/${soon.id}`, null, g);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.trip.trip_id, soon.id); assert.equal(r.body.stops.length, 8); assert.equal(r.body.done, 0);
  const gg = r.body.guests.find((x) => x.reference === bk.reference);
  assert.ok(gg); assert.equal(gg.phone, '+20 100 222 3344'); assert.equal(gg.pickup_location, 'Hotel Journey, Dokki');
  assert.equal((await call('GET', `/api/guide/trips/${soon.id}`, null, lina)).status, 403, 'office staff use the console');
  assert.equal((await call('GET', `/api/guide/trips/${soon.id}`, null, await tokKarim())).status, 404, 'another guide\'s trip');
  assert.equal((await call('GET', '/api/guide/trips/not-a-trip', null, g)).status, 404);
  assert.equal((await call('GET', `/api/guide/trips/${past.id}`, null, g)).status, 200, 'an own past trip still opens');
});
const tokKarim = async () => { await sql`select set_staff_password('karim.mansour@auctours.example', ${PW})`; return tok('karim.mansour@auctours.example'); };

test('guide: a "keep open" reply is marked as the guide\'s, not as a guest waiting', async () => {
  const g = await tok(GEMAIL);
  const [rb] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location)
    values (${guest.id}, ${running.id}, 1, 9500, 'Confirmed', 'Paid', ${'PAY-JR2-' + tag}, 'Hotel Run') returning reference`;
  let r = await call('POST', '/api/requests', { name: 'Journey Guest', email: EMAIL, topic: 'Problem during my trip', message: 'The jeep is late at the hotel', booking_reference: rb.reference });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  r = await call('GET', '/api/guide/today', null, g);
  assert.equal(r.body.requests.find((x) => x.reference === ref).last_from_guest, true);
  r = await call('POST', `/api/guide/requests/${ref}/reply`, { message: 'The driver has a flat tyre, new time 8:30', outcome: 'open' }, g);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.request.last_from_guest, false); assert.equal(r.body.request.waiting_on, 'Staff');
  r = await call('GET', '/api/guide/today', null, g);
  assert.equal(r.body.requests.find((x) => x.reference === ref).last_from_guest, false);
  // The guest without an account finds the request and the guide's reply from the booking.
  r = await call('GET', `/api/bookings/${rb.reference}`, null, null, { email: EMAIL });
  const mine = r.body.booking.requests.find((x) => x.reference === ref);
  assert.ok(mine, 'request listed on the booking'); assert.ok(mine.last_reply_at, 'reply time shown');
  assert.equal(mine.body, undefined, 'no message text in the list');
});

test('My trip: only the guest\'s own requests are listed with the booking', async () => {
  const other = `jr.other.${tag}@example.com`;
  await sql`insert into tourist(full_name, email) values ('Other Person', ${other})`;
  let r = await call('POST', '/api/requests', { name: 'Journey Guest', email: EMAIL, topic: 'Question about a trip', message: 'What time is the pick-up?', booking_reference: bk.reference });
  assert.equal(r.status, 201); const ref = r.body.reference;
  r = await call('GET', `/api/bookings/${bk.reference}`, null, null, { email: EMAIL });
  assert.ok(r.body.booking.requests.some((x) => x.reference === ref && x.subject === 'Question about a trip' && x.last_reply_at === null));
  assert.equal(r.body.booking.health_shared, false);
  assert.equal((await call('GET', `/api/bookings/${bk.reference}`, null, null, { email: other })).status, 404);
});

test('health trip: medical details for the booking need consent, are encrypted and flag the booking', async () => {
  const base = { topic: 'Medical details for my booking', name: 'Journey Guest', email: EMAIL, reference: bk.reference, reply_by: 'App and email' };
  let r = await call('POST', '/api/health-questions', { ...base, question: 'Mild asthma, I carry an inhaler.' });
  assert.equal(r.status, 400, 'no consent, nothing stored');
  r = await call('POST', '/api/health-questions', { ...base, question: 'Mild asthma, I carry an inhaler.', consent: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const [row] = await sql`select topic, question_encrypted, booking_id is not null as linked from health_question where reference = ${r.body.reference}`;
  assert.equal(row.topic, 'Medical details for my booking'); assert.equal(row.linked, true);
  assert.ok(!Buffer.from(row.question_encrypted).toString('utf8').includes('asthma'), 'stored encrypted');
  r = await call('GET', `/api/bookings/${bk.reference}`, null, null, { email: EMAIL });
  assert.equal(r.body.booking.health_shared, true);
  r = await call('GET', `/api/guide/trips/${soon.id}`, null, await tok(GEMAIL));
  const gg = r.body.guests.find((x) => x.reference === bk.reference);
  assert.equal(gg.health_note, true); assert.equal(JSON.stringify(r.body).includes('asthma'), false, 'the guide never sees the text');
});

test('low score: the recovery request reference is on the booking', async () => {
  const [fb] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference)
    values (${guest.id}, ${past.id}, 1, 9500, 'Confirmed', 'Paid', ${'PAY-JR3-' + tag}) returning reference`;
  let r = await call('POST', `/api/bookings/${fb.reference}/feedback`, { email: EMAIL, score: 2, comments: 'The camp was cold' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rq = r.body.feedback.request_reference; assert.ok(rq);
  const rec = r.body.booking.requests.find((x) => x.reference === rq);
  assert.ok(rec); assert.equal(rec.type, 'Recovery');
});

test.after(() => sql.end());
