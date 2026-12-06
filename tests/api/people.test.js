// My settings for staff and guides (profile, own password, my data), guide Today (transport, last day, cancelled trips),
// guide "send and keep open", checkout WhatsApp number, and the "How was your trip?" message that links to scoring.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'people-test-pass-1';
const U = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); // keeps this file's data apart from parallel runs
const login = async (email, password = PW) => (await call('POST', '/api/staff/login', { email, password })).body.token;
let made = 0;
const newStaff = async (name, role) => {
  const email = `people.${role.split(' ')[0].toLowerCase()}${++made}.${U}@auctours.example`;
  const [s] = await sql`insert into staff(full_name, email, role) values (${name}, ${email}, ${role}) returning id, email`;
  await sql`select set_staff_password(${email}, ${PW})`;
  return s;
};
const today = (await sql`select (now() at time zone 'Africa/Cairo')::date::text as d`)[0].d;
const offset = (n) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('my settings: profile, password (current first, ends other sessions), any role including the reviewer', async () => {
  const cc = await newStaff('Rana Test', 'Customer Care');
  const a = await login(cc.email), b = await login(cc.email);
  assert.equal((await call('GET', '/api/staff/me/profile')).status, 401);
  let r = await call('GET', '/api/staff/me/profile', null, a); assert.equal(r.status, 200); assert.equal(r.body.staff.full_name, 'Rana Test'); assert.equal(r.body.staff.password_hash, undefined);
  assert.equal((await call('PUT', '/api/staff/me', { full_name: 'R' }, a)).status, 400);
  assert.equal((await call('PUT', '/api/staff/me', { full_name: 'Rana Test', phone: 'call me' }, a)).status, 400);
  r = await call('PUT', '/api/staff/me', { full_name: 'Rana Samir', phone: '+20 100 222 3333', languages: 'Arabic, English' }, a);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.staff.full_name, 'Rana Samir'); assert.equal(r.body.staff.phone, '+20 100 222 3333'); assert.equal(r.body.staff.email, cc.email, 'email unchanged');
  assert.equal((await call('PUT', '/api/staff/me', { full_name: 'Rana Samir', email: 'other@auctours.example', role: 'Managing Director' }, a)).body.staff.role, 'Customer Care', 'role and email cannot be changed here');
  // Password
  assert.equal((await call('POST', '/api/staff/me/password', { current_password: 'wrong-password-x', new_password: 'new-pass-people-1' }, a)).status, 403);
  assert.equal((await call('POST', '/api/staff/me/password', { current_password: PW, new_password: 'short' }, a)).status, 400);
  assert.equal((await call('POST', '/api/staff/me/password', { current_password: PW, new_password: 'new-pass-people-1', confirm_password: 'new-pass-people-2' }, a)).status, 400);
  assert.equal((await call('POST', '/api/staff/me/password', { current_password: PW, new_password: PW }, a)).status, 400, 'must differ');
  r = await call('POST', '/api/staff/me/password', { current_password: PW, new_password: 'new-pass-people-1', confirm_password: 'new-pass-people-1' }, a);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.other_sessions_ended, 1);
  assert.equal((await call('GET', '/api/staff/me', null, b)).status, 401, 'other session ended');
  assert.equal((await call('GET', '/api/staff/me', null, a)).status, 200, 'this session stays');
  assert.equal((await call('POST', '/api/staff/login', { email: cc.email, password: PW })).status, 401);
  assert.equal((await call('POST', '/api/staff/login', { email: cc.email, password: 'new-pass-people-1' })).status, 200);
  // The reviewer may change their own profile, but still nothing else.
  const rv = await newStaff('Rev Test', 'Reviewer'); const rt = await login(rv.email);
  assert.equal((await call('PUT', '/api/staff/me', { full_name: 'Rev Tester' }, rt)).status, 200);
  assert.equal((await call('GET', '/api/staff/me/export', null, rt)).status, 200);
  assert.equal((await call('GET', '/api/staff/departures', null, rt)).status, 403);
});

test('download my data: own record and own actions only, never password hashes or other people', async () => {
  const cc = await newStaff('Export Test', 'Customer Care'); const t = await login(cc.email);
  const other = await newStaff('Other Person', 'Health Team');
  const r1 = await call('POST', '/api/requests', { name: 'Export Guest', email: `export.guest.${U}@example.com`, topic: 'Question about a trip', message: 'Is there a vegetarian menu on the trip?' });
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal((await call('POST', `/api/staff/queue/${r1.body.reference}/reply`, { message: `Yes, every meal has one ${U}` }, t)).status, 200);
  await sql`insert into request_update(request_id, staff_id, from_guest, body) select id, ${other.id}, false, ${'Someone else wrote this ' + U} from request where reference = ${r1.body.reference}`;
  const r = await call('GET', '/api/staff/me/export', null, t);
  assert.equal(r.status, 200); const json = JSON.stringify(r.body);
  assert.equal(r.body.profile.email, cc.email);
  assert.ok(r.body.actions.replies.some((x) => x.text.includes(U) && x.request === r1.body.reference));
  assert.ok(!json.includes('Someone else wrote this'), 'no other staff member\'s actions');
  assert.ok(!json.includes('Other Person') && !json.includes(other.email), 'no other staff details');
  assert.ok(!json.includes('export.guest.') && !json.includes('Export Guest'), 'no guest details');
  assert.ok(!/password_hash|\$2[aby]\$/.test(json), 'no password hash');
  assert.equal((await call('GET', '/api/staff/me/export')).status, 401);
});

// A guide on the last day of a Siwa trip with a transport booking, a guest with a note and a WhatsApp number, and a cancelled trip later.
const guide = await newStaff('Guide People', 'Guide');
// Dates with no departure of that tour yet (a tour has one departure per start date).
const freeStart = async (code, from, step) => { for (let n = from; ; n += step) { if (!(await sql`select 1 from trip t join tour o on o.id = t.tour_id where o.code = ${code} and t.start_date = ${offset(n)}`).length) return n; } };
const runStart = await freeStart('si', -4, -1), cxStart = await freeStart('wb', 41, 1);
const [trip] = await sql`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
  values ((select id from tour where code = 'si'), ${guide.id}, ${offset(runStart)}, ${today}, 10, 'Confirmed') returning id`;
const [cx] = await sql`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status, cancel_reason)
  values ((select id from tour where code = 'wb'), ${guide.id}, ${offset(cxStart)}, ${offset(cxStart + 2)}, 14, 'Cancelled', 'Too few travellers') returning id`;
await sql`insert into trip_preparation(trip_id, supplier_id, item_type, booking_reference, cost, status, description)
  values (${trip.id}, (select id from supplier where name = 'Siwa road transfer partner'), 'Transport', 'TR-P1', 9000, 'Booked', '2 cars')`;
const GEMAIL = `people.guest.${U}@example.com`;
const [gt] = await sql`insert into tourist(full_name, email, phone) values ('People Guest', ${GEMAIL}, '+20 100 000 1111') returning id`;
const [gb] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location, guest_notes, whatsapp)
  values (${gt.id}, ${trip.id}, 1, 15900, 'Confirmed', 'Paid', 'PAY-P', 'Hotel People, Dokki', 'Vegetarian', '+44 7700 900111') returning id, reference`;
await sql`insert into booking_traveller(booking_id, full_name, is_lead) values (${gb.id}, 'People Guest', true)`;

test('guide today: last day, transport from the checklist, cancelled trips, guest needs and WhatsApp; settings for guides', async () => {
  const g = await login(guide.email);
  const r = await call('GET', '/api/guide/today', null, g);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.trip.trip_id, trip.id); assert.equal(r.body.trip.running, true); assert.equal(r.body.trip.day_number, r.body.trip.days, 'last day');
  assert.equal(r.body.transport.length, 1); assert.equal(r.body.transport[0].supplier, 'Siwa road transfer partner'); assert.equal(r.body.transport[0].booking_reference, 'TR-P1');
  assert.equal(r.body.transport[0].cost, undefined, 'the guide does not see costs');
  assert.deepEqual(r.body.cancelled.map((c) => c.trip_id), [cx.id]); assert.equal(r.body.cancelled[0].cancel_reason, 'Too few travellers');
  const guest = r.body.guests.find((x) => x.reference === gb.reference); assert.equal(guest.guest_notes, 'Vegetarian'); assert.equal(guest.whatsapp, '+44 7700 900111');
  assert.equal((await call('PUT', '/api/staff/me', { full_name: 'Guide People', phone: '+20 111 000 2222' }, g)).status, 200, 'guides edit their own profile');
  const ex = await call('GET', '/api/staff/me/export', null, g); assert.ok(ex.body.actions.trips_guided.some((x) => x.start_date && x.status === 'Cancelled'));
});

test('guide request: send and keep open stays with the guide, then moves to the office after the escalation time', async () => {
  const g = await login(guide.email);
  let r = await call('POST', '/api/requests', { name: 'People Guest', email: GEMAIL, topic: 'Problem during my trip', message: 'Where do we meet for the drive back?', booking_reference: gb.reference });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  assert.equal((await call('POST', `/api/guide/requests/${ref}/reply`, { message: 'Hello', outcome: 'later' }, g)).status, 400);
  r = await call('POST', `/api/guide/requests/${ref}/reply`, { message: 'At the hotel entrance, I will confirm the time', outcome: 'open' }, g);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.request.waiting_on, 'Staff'); assert.equal(r.body.request.status, 'In Progress');
  assert.ok(r.body.request.first_response_at); assert.ok(r.body.request.minutes_left > 0); assert.equal(r.body.request.channel, 'App');
  r = await call('GET', '/api/guide/today', null, g); assert.ok(r.body.requests.find((x) => x.reference === ref && x.waiting_on === 'Staff'));
  // Not solved within the escalation time: it moves to the office.
  await sql`update request set last_update_at = now() - interval '30 minutes' where reference = ${ref}`;
  await call('GET', '/api/guide/today', null, g);
  assert.equal((await call('GET', `/api/guide/requests/${ref}`, null, g)).status, 404);
  const [row] = await sql`select assigned_staff_id from request where reference = ${ref}`; assert.equal(row.assigned_staff_id, null);
  // Send and mark solved still waits on the guest.
  r = await call('POST', '/api/requests', { name: 'People Guest', email: GEMAIL, topic: 'Problem during my trip', message: 'Can I get more water?', booking_reference: gb.reference });
  r = await call('POST', `/api/guide/requests/${r.body.reference}/reply`, { message: 'Bringing it now', outcome: 'solved' }, g);
  assert.equal(r.body.request.waiting_on, 'Guest');
});

test('checkout: the WhatsApp number is the phone unless another one is given; staff see it', async () => {
  const { body: { tour } } = await call('GET', '/api/tours/wb');
  const dep = tour.departures.find((d) => d.seats_left >= 2); assert.ok(dep, 'a departure with seats');
  const base = { trip_id: dep.trip_id, travellers: ['Wa Test'], phone: '+20 100 333 4444' };
  assert.equal((await call('POST', '/api/bookings', { ...base, email: `wa.bad.${U}@example.com`, whatsapp: '0100 333' })).status, 400);
  let r = await call('POST', '/api/bookings', { ...base, email: `wa.same.${U}@example.com` });
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.whatsapp, '+20 100 333 4444');
  r = await call('POST', '/api/bookings', { ...base, email: `wa.other.${U}@example.com`, whatsapp: '+44 7700 900222' });
  assert.equal(r.status, 201); assert.equal(r.body.whatsapp, '+44 7700 900222');
  await sql`update booking set status = 'Cancelled' where reference in (select b.reference from booking b join tourist x on x.id = b.tourist_id where x.email like ${'wa.%.' + U + '@example.com'})`;
});

test('messages: the "How was your trip?" message links to scoring until the trip is scored', async () => {
  const email = `people.survey.${U}@example.com`;
  const acc = await call('POST', '/api/account', { name: 'Survey Guest', email, password: 'survey-pass-12' }); assert.equal(acc.status, 201, JSON.stringify(acc.body));
  const [t] = await sql`select id from tourist where email = ${email}`;
  const [old] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status) values ((select id from tour where code = 'he'), ${offset(-400 - Math.floor(Math.random() * 300))}, ${offset(-387)}, 8, 'Completed') returning id`;
  const [b] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference) values (${t.id}, ${old.id}, 1, 42000, 'Confirmed', 'Paid', 'PAY-S') returning id, reference`;
  await sql`select add_guest_message(${b.id}, 'survey')`;
  let r = await call('GET', '/api/account/conversation', null, acc.body.token);
  let s = r.body.items.find((x) => x.title === 'How was your trip?' && x.booking === b.reference);
  assert.ok(s, 'survey in the thread'); assert.equal(s.prompt, true); assert.equal(s.link.href, `#/trip/${b.reference}/rate`);
  assert.equal(r.body.items.filter((x) => x.title === 'How was your trip?' && x.booking === b.reference).length, 1, 'not duplicated');
  await sql`insert into feedback(booking_id, score) values (${b.id}, 5)`;
  r = await call('GET', '/api/account/conversation', null, acc.body.token);
  s = r.body.items.find((x) => x.title === 'How was your trip?' && x.booking === b.reference); assert.ok(s); assert.equal(s.link, undefined, 'no prompt once scored');
});

