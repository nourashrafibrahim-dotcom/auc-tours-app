// Console UX pass of 6 Dec: the Database page and the Reviewer sign-in are retired, whose turn it is (S-03),
// pick-up and trip day on requests (S-05), templates that suit the request (S-18), one log form for calls and messages (S-19).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
const U = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); // keeps this file's data apart from parallel runs
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example', 'reviewer@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

test('reviewer: the sign-in is refused with a clear message, the account stays inactive, the role is not offered', async () => {
  const r = await call('POST', '/api/staff/login', { email: 'reviewer@auctours.example', password: PW });
  assert.equal(r.status, 403); assert.equal(r.body.error, 'This account has no console access.');
  assert.equal((await call('POST', '/api/staff/login', { email: 'reviewer@auctours.example', password: 'wrong-password-1' })).status, 401, 'a wrong password says nothing about the account');
  assert.equal((await sql`select is_active from staff where email = 'reviewer@auctours.example'`)[0].is_active, false);
  const md = await tok('hassan.omar@auctours.example');
  const a = await call('GET', '/api/staff/admin/staff', null, md);
  assert.ok(!a.body.roles.includes('Reviewer'));
  assert.equal((await call('POST', '/api/staff/admin/staff', { full_name: 'New Reviewer', email: `rev.${U}@auctours.example`, role: 'Reviewer' }, md)).status, 400);
  const lina = a.body.staff.find((s) => s.email === 'lina.emad@auctours.example');
  assert.equal((await call('PUT', `/api/staff/admin/staff/${lina.id}`, { role: 'Reviewer' }, md)).status, 400);
});

test('database browser is gone', async () => {
  const md = await tok('hassan.omar@auctours.example');
  for (const p of ['/api/staff/db', '/api/staff/db/booking']) assert.equal((await call('GET', p, null, md)).status, 404, p);
});

test('queue: whose turn it is, pick-up, travellers and trip day; a guide\'s keep-open reply is still open, not "Guest replied"', async () => {
  const lina = await tok('lina.emad@auctours.example');
  let r = await call('GET', '/api/staff/queue', null, lina); assert.equal(r.status, 200);
  for (const q of r.body.requests) {
    assert.ok(['Closed', 'With the manager', 'Waiting for the guest', 'Replied', 'New', 'Guest replied', 'Guide replied, still open', 'Replied, still open'].includes(q.turn), q.turn);
    assert.ok('last_by' in q && 'pickup_location' in q && 'num_travellers' in q && 'trip_day' in q && 'takes_over_at' in q);
    if (q.status !== 'Closed' && !q.first_response_at && q.approval_status !== 'Waiting' && q.waiting_on === 'Staff') assert.equal(q.turn, 'New', q.reference);
  }
  // A guest on a running trip writes; the trip's guide answers with "Send and keep open".
  const [guide] = await sql`insert into staff(full_name, email, role) values ('Console Guide', ${`console.guide.${U}@auctours.example`}, 'Guide') returning id, email`;
  await sql`select set_staff_password(${guide.email}, ${PW})`;
  const gt = await tok(guide.email);
  // Its own copy of White & Black, so this never meets other tests' departures.
  const [{ id: tour }] = await sql`insert into tour(code, name, short_name, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, published_at)
    select ${'cn' + U}, name || ' (console ' || ${U} || ')', short_name || ' console ' || ${U}, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, now()
    from tour where code = 'wb' returning id`;
  const [t] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status, guide_id)
    values (${tour}, (now() at time zone 'Africa/Cairo')::date - 1, (now() at time zone 'Africa/Cairo')::date + 1, 14, 'Running', ${guide.id}) returning id`;
  assert.ok(t, 'a fresh running departure');
  const [x] = await sql`insert into tourist(full_name, email) values ('Console Guest', ${`console.${U}@example.com`}) returning id, email`;
  const [b] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location)
    values (${x.id}, ${t.id}, 2, 20000, 'Confirmed', 'Paid', ${'PAY-C' + U}, 'Mena House hotel') returning reference`;
  r = await call('POST', '/api/requests', { name: 'Console Guest', email: x.email, topic: 'Problem during my trip', message: 'The jeep has not come to the hotel yet.', booking_reference: b.reference });
  const ref = r.body.reference;
  let q = (await call('GET', '/api/staff/queue', null, lina)).body.requests.find((y) => y.reference === ref);
  assert.equal(q.turn, 'New'); assert.equal(q.last_by, 'guest');
  assert.equal(q.pickup_location, 'Mena House hotel'); assert.equal(q.num_travellers, 2); assert.equal(q.trip_day, 2); assert.equal(q.trip_days, 3);
  r = await call('POST', `/api/guide/requests/${ref}/reply`, { message: 'The driver is five minutes away.', outcome: 'open' }, gt); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.request.turn, 'Guide replied, still open'); assert.equal(r.body.request.last_by, 'guide'); assert.ok(r.body.request.takes_over_at, 'the guide sees when the office takes over');
  q = (await call('GET', '/api/staff/queue', null, lina)).body.requests.find((y) => y.reference === ref);
  assert.equal(q.turn, 'Guide replied, still open'); assert.equal(q.last_by, 'guide'); assert.ok(q.takes_over_at);
  // The guest answers: now it is the guest's turn that shows.
  await sql`insert into request_update(request_id, from_guest, body, created_at) select id, true, 'Thank you, he is here.', clock_timestamp() from request where reference = ${ref}`;
  q = (await call('GET', '/api/staff/queue', null, lina)).body.requests.find((y) => y.reference === ref);
  assert.equal(q.turn, 'Guest replied'); assert.equal(q.last_by, 'guest');
  await sql`update trip set guide_id = null, status = 'Completed', end_date = current_date - 1 where id = ${t.id}`;
  await sql`update request set status = 'Closed', waiting_on = 'Nobody', closed_at = now() where reference = ${ref}`;
});

test('templates: a request only offers the replies that suit it; recovery replies only on recovery and survey cases', async () => {
  const lina = await tok('lina.emad@auctours.example');
  const all = (await call('GET', '/api/staff/queue', null, lina)).body.requests;
  const rec = all.find((q) => q.type === 'Recovery' || q.from_survey), other = all.find((q) => q.type !== 'Recovery' && !q.from_survey);
  if (rec) {
    const t = (await call('GET', `/api/staff/queue/${rec.reference}`, null, lina)).body.request.templates.map((x) => x.code);
    assert.ok(t.includes('qsorry'), 'recovery offers the apology for a poor trip');
  }
  const t = (await call('GET', `/api/staff/queue/${other.reference}`, null, lina)).body.request.templates.map((x) => x.code);
  assert.ok(!t.includes('qsorry')); assert.ok(t.length >= 1);
});

test('log a call or message: one form for every way a guest reaches us, with its channel and priority', async () => {
  const lina = await tok('lina.emad@auctours.example');
  let r = await call('POST', '/api/staff/calls', { name: 'Walk In', phone: '+20 100 555 1212', topic: 'Question about a trip', message: 'Asked about the Siwa trip in March.', outcome: 'Follow up', channel: 'WhatsApp', priority: 'High' }, lina);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.channel, 'WhatsApp');
  let [q] = await sql`select channel, priority, first_response_at, call_outcome, waiting_on, status from request where reference = ${r.body.reference}`;
  assert.equal(q.channel, 'WhatsApp'); assert.equal(q.priority, 'High'); assert.equal(q.first_response_at, null, 'a logged message still waits for our first reply');
  assert.equal(q.call_outcome, null); assert.equal(q.waiting_on, 'Staff');
  r = await call('POST', '/api/staff/calls', { name: 'Caller', phone: '+20 100 555 3434', topic: 'Question about a trip', message: 'Asked for the pick-up time.', outcome: 'Answered' }, lina);
  assert.equal(r.body.channel, 'Phone');
  [q] = await sql`select channel, call_outcome, status, first_response_at from request where reference = ${r.body.reference}`;
  assert.equal(q.channel, 'Phone'); assert.equal(q.call_outcome, 'Answered'); assert.equal(q.status, 'Closed'); assert.ok(q.first_response_at);
  const u = await sql`select body from request_update where request_id = (select id from request where reference = ${r.body.reference})`;
  assert.ok(u.some((x) => x.body.startsWith('Answered on the call')));
  for (const channel of ['App', 'Guide', 'Pigeon']) assert.equal((await call('POST', '/api/staff/calls', { name: 'X Y', phone: '+20 100 555 0000', topic: 'Question about a trip', message: 'Hello there.', outcome: 'Answered', channel }, lina)).status, 400, channel);
});

test.after(() => sql.end());
