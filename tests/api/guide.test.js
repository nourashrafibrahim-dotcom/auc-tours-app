// Run trips: the guide app (milestones, problems, requests during the trip), the office's live view, My trip progress.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['karim.mansour@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

// A White & Black trip that started yesterday, led by Karim, with one paid guest.
const [karim] = await sql`select id from staff where email = 'karim.mansour@auctours.example'`;
const [trip] = await sql`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
  values ((select id from tour where code = 'wb'), ${karim.id}, (now() at time zone 'Africa/Cairo')::date - 1, (now() at time zone 'Africa/Cairo')::date + 1, 14, 'Confirmed') returning id`;
const [guest] = await sql`insert into tourist(full_name, email, phone) values ('Guide Test', 'guide.test@example.com', '+20 100 000 0000') returning id`;
const [bk] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location)
  values (${guest.id}, ${trip.id}, 2, 19000, 'Confirmed', 'Paid', 'PAY-T', 'Hotel Test, Zamalek') returning reference`;
await sql`insert into booking_traveller(booking_id, full_name, is_lead) select id, 'Guide Test', true from booking where reference = ${bk.reference}`;
const EMAIL = 'guide.test@example.com';

test('guide app: only guides; today shows the running trip, milestones mark done and finish the trip', async () => {
  const lina = await tok('lina.emad@auctours.example'), karimT = await tok('karim.mansour@auctours.example');
  assert.equal((await call('GET', '/api/guide/today', null, lina)).status, 403, 'office staff are not guides');
  assert.equal((await call('GET', '/api/staff/departures', null, karimT)).status, 403, 'guides do not see the office console');
  let r = await call('GET', '/api/guide/today', null, karimT);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.trip.trip_id, trip.id); assert.equal(r.body.trip.running, true); assert.equal(r.body.trip.day_number, 2); assert.equal(r.body.trip.status, 'Running');
  assert.equal(r.body.stops.length, 8); assert.equal(r.body.done, 0);
  const g = r.body.guests.find((x) => x.reference === bk.reference); assert.ok(g); assert.equal(g.pickup_location, 'Hotel Test, Zamalek'); assert.equal(g.health_note, false);
  const stops = r.body.stops;
  r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: stops[0].id, note: 'Everyone on board' }, karimT);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.done, 1); assert.equal(r.body.trip_status, 'Running');
  // The guest sees the progress in My trip.
  r = await call('GET', `/api/bookings/${bk.reference}`, null, null, { email: EMAIL });
  assert.equal(r.body.booking.progress.done, 1); assert.equal(r.body.booking.progress.total, 8); assert.ok(r.body.booking.progress.stops[0].done_at);
  // Undo, then mark everything: the trip is finished.
  r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: stops[0].id, done: false }, karimT); assert.equal(r.body.done, 0);
  // In order only: a later stop waits for the one before it.
  r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: stops[1].id }, karimT);
  assert.equal(r.status, 409); assert.match(r.body.error, /first/);
  // Day 1 and day 2 stops can be ticked today (day 2); a day 3 stop waits for day 3.
  const upTo2 = stops.filter((s) => !s.planned_day || s.planned_day <= 2);
  for (const s of upTo2) { r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: s.id }, karimT); assert.equal(r.status, 200, JSON.stringify(r.body)); }
  const day3 = stops[upTo2.length];
  r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: day3.id }, karimT);
  assert.equal(r.status, 409); assert.match(r.body.error, /day 3/);
  // Only the last tick can be taken back.
  r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: stops[0].id, done: false }, karimT);
  assert.equal(r.status, 409); assert.match(r.body.error, /Untick/);
  // On day 3 the rest can be ticked, and the last one finishes the trip.
  await sql`update trip set start_date = start_date - 1, end_date = end_date - 1 where id = ${trip.id}`;
  for (const s of stops.slice(upTo2.length)) r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: s.id }, karimT);
  assert.equal(r.body.done, 8); assert.equal(r.body.trip_status, 'Completed');
  r = await call('GET', `/api/bookings/${bk.reference}`, null, null, { email: EMAIL });
  assert.equal(r.body.booking.progress.finished, true); assert.equal(r.body.booking.can_score, true);
  r = await call('POST', '/api/guide/milestones', { trip_id: trip.id, stop_id: stops[7].id, done: false }, karimT); assert.equal(r.body.trip_status, 'Running');
  await sql`update trip set start_date = start_date + 1, end_date = end_date + 1 where id = ${trip.id}`;
});

test('a request during the trip goes to the guide first; reply, solved, not solved, pass to office; problems reach the office', async () => {
  const lina = await tok('lina.emad@auctours.example'), karimT = await tok('karim.mansour@auctours.example');
  let r = await call('POST', '/api/requests', { name: 'Guide Test', email: EMAIL, topic: 'Problem during my trip', message: 'The jeep has not come to the hotel yet', booking_reference: bk.reference });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  r = await call('GET', `/api/requests/${ref}`, null, null, { email: EMAIL }); assert.equal(r.body.request.handled_by, 'Guide'); assert.equal(r.body.request.guide, 'Karim Mansour');
  r = await call('GET', '/api/guide/today', null, karimT);
  const q = r.body.requests.find((x) => x.reference === ref); assert.ok(q, 'request listed for the guide'); assert.ok(q.minutes_left <= r.body.escalate_minutes);
  r = await call('GET', `/api/guide/requests/${ref}`, null, karimT); assert.equal(r.status, 200); assert.equal(r.body.request.updates.length, 2); assert.equal(r.body.request.updates[1].automatic, true, 'BR6 acknowledgement stored');
  assert.equal((await call('GET', `/api/guide/requests/${ref}`, null, lina)).status, 403);
  assert.equal((await call('POST', `/api/guide/requests/${ref}/reply`, { message: 'x' }, karimT)).status, 400);
  r = await call('POST', `/api/guide/requests/${ref}/reply`, { message: 'On my way, 10 minutes', outcome: 'solved' }, karimT);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.request.waiting_on, 'Guest'); assert.ok(r.body.request.first_response_at);
  // Guest: not solved -> the office takes over.
  r = await call('POST', `/api/requests/${ref}/unsolved`, { email: EMAIL, message: 'Still nobody here' });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.request.handled_by, 'Office'); assert.equal(r.body.request.waiting_on, 'Staff');
  assert.equal((await call('GET', `/api/guide/requests/${ref}`, null, karimT)).status, 404, 'no longer with the guide');
  r = await call('GET', `/api/staff/queue/${ref}`, null, lina); assert.equal(r.body.request.owner, null);
  assert.ok(r.body.request.updates.find((u) => u.internal && /not solved/.test(u.body)));
  // A second request: the guide passes it to the office straight away.
  r = await call('POST', '/api/requests', { name: 'Guide Test', email: EMAIL, topic: 'Question about a trip', message: 'Can we add a night in the camp?', booking_reference: bk.reference });
  const ref2 = r.body.reference;
  r = await call('POST', `/api/guide/requests/${ref2}/reply`, { outcome: 'office', note: 'Needs a price from the office' }, karimT); assert.equal(r.body.passed, true);
  r = await call('GET', `/api/staff/queue/${ref2}`, null, lina); assert.equal(r.body.request.status, 'Open'); assert.equal(r.body.request.first_response_at, null);
  assert.ok(r.body.request.updates.find((u) => u.internal && /Passed to the office by Karim/.test(u.body)));
  // Guest "solved" on a guide-answered request closes it.
  r = await call('POST', '/api/requests', { name: 'Guide Test', email: EMAIL, topic: 'Problem during my trip', message: 'Lost my water bottle', booking_reference: bk.reference });
  const ref3 = r.body.reference;
  await call('POST', `/api/guide/requests/${ref3}/reply`, { message: 'There are spares in jeep 1', outcome: 'solved' }, karimT);
  r = await call('POST', `/api/requests/${ref3}/solved`, { email: EMAIL }); assert.equal(r.body.request.status, 'Closed');
  // Escalation: no reply from the guide after the escalation time moves it to the office.
  r = await call('POST', '/api/requests', { name: 'Guide Test', email: EMAIL, topic: 'Problem during my trip', message: 'Flat tyre on jeep 2', booking_reference: bk.reference });
  const ref4 = r.body.reference;
  await sql`update request set created_at = now() - interval '30 minutes', last_update_at = now() - interval '30 minutes' where reference = ${ref4}`;
  r = await call('GET', '/api/staff/queue', null, lina);
  const e = r.body.requests.find((x) => x.reference === ref4); assert.equal(e.status, 'Escalated'); assert.equal(e.owner, null);
  // Problems from the road show on the office's trip page, under "Where to step in", until handled.
  assert.equal((await call('POST', '/api/guide/problems', { trip_id: trip.id, description: 'x' }, karimT)).status, 400);
  r = await call('POST', '/api/guide/problems', { trip_id: trip.id, description: 'Jeep 2 has a flat tyre, 40 minutes delay' }, karimT); assert.equal(r.status, 201);
  r = await call('GET', `/api/staff/departures/${trip.id}`, null, lina);
  assert.equal(r.body.progress.running, true); assert.equal(r.body.progress.day_number, 2);
  assert.ok(r.body.problems.find((p) => /flat tyre/.test(p.description) && !p.resolved_at));
  assert.ok(r.body.step_in.find((x) => x.kind === 'problem')); assert.ok(r.body.step_in.find((x) => x.kind === 'request' && x.link === ref4));
  assert.ok(r.body.requests.find((x) => x.reference === ref4));
  const pid = r.body.problems.find((p) => /flat tyre/.test(p.description)).id;
  r = await call('POST', `/api/staff/departures/${trip.id}/problems/${pid}`, { resolution: 'Sent the spare jeep from Bahariya' }, lina); assert.equal(r.status, 200);
  r = await call('GET', `/api/staff/departures/${trip.id}`, null, lina);
  assert.ok(!r.body.step_in.find((x) => x.kind === 'problem'));
  assert.ok(r.body.problems.find((p) => p.id === pid).resolved_at);
});
