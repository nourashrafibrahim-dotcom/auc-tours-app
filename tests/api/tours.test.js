// Tour design and Tour management for the managing director: check and publish, retire and restore, alerts and preparation,
// guide picker, "at risk" notice, cancel with the MD's choices, move a whole departure, weekly summary links.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const md = await tok('hassan.omar@auctours.example'), cc = await tok('lina.emad@auctours.example');

// Each test gets its own published tour (a copy of White & Black Desert) so other test files never meet its departures.
const U = Date.now().toString(36);
let n = 0;
async function ownTour() {
  const code = `tt${U}${++n}`;
  const [{ id }] = await sql`insert into tour(code, name, short_name, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, published_at)
    select ${code}, ${'Test tour ' + code}, ${'Test ' + code}, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, now()
    from tour where code = 'wb' returning id`;
  await sql`insert into tour_itinerary_day(tour_id, sort_order, day_label, title, detail) select ${id}, sort_order, day_label, title, detail from tour_itinerary_day where tour_id = (select id from tour where code = 'wb')`;
  await sql`insert into tour_inclusion(tour_id, included, sort_order, item) select ${id}, included, sort_order, item from tour_inclusion where tour_id = (select id from tour where code = 'wb')`;
  return { id, code };
}
let seq = 0;
async function departure(tourId, days, guests, size = 1) {
  const [t] = await sql`insert into trip(tour_id, start_date, end_date, capacity) values (${tourId}, current_date + ${days}::int, current_date + ${days + 2}::int, 14) returning id`;
  const out = [];
  for (let i = 0; i < guests; i++) {
    const mail = `tours${++seq}.${U}@example.com`;
    const [x] = await sql`insert into tourist(full_name, email) values (${'Tour Guest ' + seq}, ${mail}) returning id`;
    const [b] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference)
      values (${x.id}, ${t.id}, ${size}, ${9500 * size}, 'Confirmed', 'Paid', ${'PAY-T' + seq}) returning id, reference`;
    await sql`insert into booking_traveller(booking_id, full_name, is_lead) values (${b.id}, ${'Tour Guest ' + seq}, true)`;
    out.push({ id: b.id, ref: b.reference, email: mail });
  }
  return { id: t.id, bookings: out };
}
const msgs = async (bookingId, code) => sql`select subject, body from guest_message where booking_id = ${bookingId} and template_code = ${code} order by created_at`;
const view = async (b) => (await call('GET', `/api/bookings/${b.ref}`, null, null, { email: b.email })).body.booking;

test('check and publish: every check must pass, in the API too (E1.1 to E1.3)', async () => {
  const draft = { name: `Fayoum Dunes ${U}, 2 nights`, short_name: `Fayoum Dunes ${U}`, tour_type: 'Safari', destination: 'Fayoum', duration_days: 3, price_per_person: 5200, max_capacity: 10, min_travellers: 4 };
  let r = await call('POST', '/api/staff/design', draft, md); assert.equal(r.status, 201, JSON.stringify(r.body));
  const code = r.body.tour.code;
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md);
  assert.equal(r.status, 400); assert.match(r.body.error, /^Before publishing, fix 8 things: write a summary, give every itinerary stop/);
  const full = { ...draft, summary: 'Dunes and lakes near Cairo.', pickup_note: 'Hotel pick-up in Cairo', included: ['Guide', 'Camp'],
    itinerary: [{ day_label: 'Day 1', title: 'Wadi El Rayan' }, { day_label: 'Day 2', title: 'Magic Lake' }] };
  r = await call('PUT', `/api/staff/design/${code}`, full, md); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md);
  assert.equal(r.status, 400); assert.match(r.body.error, /fix 2 things: put the return on the last day \(day 3\) and give every day of the tour at least one stop/);
  // Another tour's name
  r = await call('PUT', `/api/staff/design/${code}`, { ...full, short_name: 'Siwa Oasis', itinerary: [...full.itinerary, { day_label: 'Day 3', title: 'Back to Cairo' }] }, md);
  assert.equal(r.status, 200);
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md); assert.equal(r.status, 400); assert.match(r.body.error, /give it a name no other tour has/);
  // Out of day order
  const ok = { ...full, itinerary: [...full.itinerary, { day_label: 'Day 3', title: 'Back to Cairo' }] };
  await call('PUT', `/api/staff/design/${code}`, { ...ok, itinerary: [ok.itinerary[1], ok.itinerary[0], ok.itinerary[2]] }, md);
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md); assert.equal(r.status, 400); assert.match(r.body.error, /start the itinerary on day 1 and put the stops in day order/);
  await call('PUT', `/api/staff/design/${code}`, ok, md);
  assert.equal((await call('POST', `/api/staff/design/${code}/publish`, {}, cc)).status, 403);
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.tour.published, true);
  // A published tour stays complete
  r = await call('PUT', `/api/staff/design/${code}`, { ...ok, included: [] }, md);
  assert.equal(r.status, 400); assert.match(r.body.error, /must stay complete.*list what is included/);
  r = await call('GET', `/api/staff/design/${code}`, null, md);
  assert.ok(r.body.taken_names.includes('Siwa Oasis') && !r.body.taken_names.includes(draft.short_name), 'other tours\' names for the live check');
});

test('retire a tour: hidden for good, no new departures or bookings, booked trips still run, restore as a draft (E1.5)', async () => {
  const { id, code } = await ownTour();
  const dep = await departure(id, 20, 2, 2);
  assert.equal((await call('POST', `/api/staff/design/${code}/retire`, {}, cc)).status, 403, 'customer care cannot retire');
  let r = await call('POST', `/api/staff/design/${code}/retire`, {}, md);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.kept, 4, 'two bookings of two travellers keep their trips');
  assert.equal(r.body.tour.retired, true); assert.equal(r.body.tour.published, false); assert.equal(r.body.tour.retired_by, 'Hassan Omar');
  assert.equal((await call('GET', `/api/tours/${code}`)).status, 404, 'hidden from travellers');
  assert.ok(!(await call('GET', '/api/tours')).body.tours.some((t) => t.code === code));
  assert.ok(!(await call('GET', '/api/staff/tours', null, md)).body.tours.some((t) => t.code === code), 'not offered for new departures');
  assert.equal((await call('POST', '/api/staff/departures', { tour_code: code, start_date: '2027-06-01' }, md)).status, 400);
  // Nobody new can book its remaining departure; the booked guests keep theirs
  r = await call('POST', '/api/bookings', { email: `late.${U}@example.com`, travellers: ['Late Guest'], trip_id: dep.id });
  assert.equal(r.status, 409); assert.match(r.body.error, /no longer sold/);
  assert.equal((await view(dep.bookings[0])).status, 'Confirmed');
  assert.ok((await call('GET', '/api/staff/departures', null, md)).body.departures.some((d) => d.trip_id === dep.id), 'the departure stays in Tour management');
  // Listed separately, cannot be changed or published until restored
  r = await call('GET', '/api/staff/design', null, md); assert.equal(r.body.tours.find((t) => t.code === code).retired, true);
  const t = (await call('GET', `/api/staff/design/${code}`, null, md)).body.tour;
  assert.equal((await call('PUT', `/api/staff/design/${code}`, t, md)).status, 409);
  assert.equal((await call('POST', `/api/staff/design/${code}/publish`, {}, md)).status, 409);
  assert.equal((await call('POST', `/api/staff/design/${code}/retire`, {}, md)).status, 409, 'already retired');
  r = await call('POST', `/api/staff/design/${code}/restore`, {}, md);
  assert.equal(r.status, 200); assert.equal(r.body.tour.retired, false); assert.equal(r.body.tour.published, false, 'back as a draft');
  assert.equal((await call('POST', `/api/staff/design/${code}/restore`, {}, md)).status, 409);
  assert.equal((await call('POST', `/api/staff/design/${code}/publish`, {}, md)).status, 200, 'it passes the checks again');
});

test('Tour management: alerts, preparation column and the guide picker', async () => {
  const { id } = await ownTour();
  const soon = await departure(id, 3, 1); await sql`select prep_defaults(${soon.id})`;
  let r = await call('GET', '/api/staff/departures', null, cc); assert.equal(r.status, 200);
  const row = r.body.departures.find((d) => d.trip_id === soon.id);
  assert.equal(row.prep_ready, false); assert.equal(row.prep_done, 0); assert.equal(row.prep_items, 3);
  const mine = r.body.alerts.filter((a) => a.trip_id === soon.id).map((a) => a.kind).sort();
  assert.deepEqual(mine, ['guide', 'minimum', 'prep'], 'needs a guide, below its minimum after the check date, checklist not ready');
  const sup = (await sql`select id from supplier limit 1`)[0].id;
  await sql`update trip_preparation set supplier_id = ${sup}, booking_reference = 'T-1', cost = 100 where trip_id = ${soon.id}`;
  await sql`insert into trip_problem(trip_id, description) values (${soon.id}, 'Jeep tyre needs replacing')`;
  r = await call('GET', '/api/staff/departures', null, md);
  assert.equal(r.body.departures.find((d) => d.trip_id === soon.id).prep_ready, true);
  const kinds = r.body.alerts.filter((a) => a.trip_id === soon.id).map((a) => a.kind).sort();
  assert.deepEqual(kinds, ['guide', 'minimum', 'problem']);
  assert.equal(r.body.alerts.find((a) => a.kind === 'problem' && a.trip_id === soon.id).description, 'Jeep tyre needs replacing');
  // Guide picker: destinations, languages and why someone cannot be picked
  r = await call('GET', `/api/staff/departures/${soon.id}/guides`, null, cc); assert.equal(r.status, 200);
  const karim = r.body.guides.find((g) => g.full_name === 'Karim Mansour');
  assert.ok(karim.covers); assert.match(karim.destinations, /White & Black Desert/); assert.match(karim.languages, /French/);
  assert.equal(r.body.departure.destination, 'White & Black Desert');
  assert.equal((await call('GET', '/api/staff/departures/00000000-0000-0000-0000-000000000000/guides', null, cc)).status, 404);
  assert.equal((await call('GET', `/api/staff/departures/${soon.id}/guides`)).status, 401);
  await sql`delete from trip_problem where trip_id = ${soon.id}`;
});

test('"at risk" notice: every booked guest is told in My trip and Messages, as often as needed', async () => {
  const { id } = await ownTour();
  const dep = await departure(id, 6, 2);
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/risk`, { message: 'There is a sandstorm watch for these dates.' }, cc)).status, 403);
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/risk`, { message: 'Storm' }, md)).status, 400, 'too short');
  let r = await call('POST', `/api/staff/departures/${dep.id}/risk`, { message: 'There is a sandstorm watch for these dates. We tell you by Wednesday evening.' }, md);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.told, 2);
  r = await call('POST', `/api/staff/departures/${dep.id}/risk`, { message: 'The watch is still on. We decide tomorrow at noon.' }, md); assert.equal(r.body.told, 2);
  const m = await msgs(dep.bookings[0].id, 'risk');
  assert.equal(m.length, 2, 'posted twice, two messages'); assert.equal(m[0].subject, 'Your trip may change'); assert.match(m[0].body, /^Hi Tour, an update about Test .*: There is a sandstorm watch/);
  const b = await view(dep.bookings[0]);
  assert.equal(b.risk.message, 'The watch is still on. We decide tomorrow at noon.'); assert.ok(b.messages.some((x) => x.subject === 'Your trip may change'));
  const d = (await call('GET', `/api/staff/departures/${dep.id}`, null, md)).body.departure; assert.equal(d.risk_by, 'Hassan Omar');
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/risk/clear`, {}, md)).status, 200);
  assert.equal((await view(dep.bookings[0])).risk, null);
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/risk/clear`, {}, md)).status, 404);
});

test('cancel a departure with the deadline and offers the managing director chose', async () => {
  const { id } = await ownTour();
  const later = await departure(id, 40, 0), next = await departure(id, 30, 0);
  const a = await departure(id, 10, 1);
  const body = { reason_code: 'Weather or safety warning', reason: 'a sandstorm warning is in place' };
  assert.equal((await call('POST', `/api/staff/departures/${a.id}/cancel`, { ...body, offer: 'some' }, md)).status, 400);
  assert.equal((await call('POST', `/api/staff/departures/${a.id}/cancel`, { ...body, deadline: '2020-01-01T20:00' }, md)).status, 409, 'deadline in the past');
  assert.equal((await call('POST', `/api/staff/departures/${a.id}/cancel`, { ...body, deadline: '2099-01-01T20:00' }, md)).status, 409, 'deadline after the departure day');
  const [{ dl }] = await sql`select to_char(current_date + 5, 'YYYY-MM-DD') || 'T18:30' as dl`;
  let r = await call('POST', `/api/staff/departures/${a.id}/cancel`, { ...body, deadline: dl, offer: 'next' }, md);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.departure.offer_dates, 'next');
  const [{ cairo }] = await sql`select to_char(choice_deadline at time zone 'Africa/Cairo', 'YYYY-MM-DD"T"HH24:MI') as cairo from trip where id = ${a.id}`; assert.equal(cairo, dl, 'Cairo time');
  let v = await view(a.bookings[0]);
  assert.deepEqual(v.trip_cancelled.alternatives.map((x) => x.trip_id), [next.id], 'only the next date with seats');
  assert.equal((await call('POST', `/api/bookings/${a.bookings[0].ref}/move`, { email: a.bookings[0].email, trip_id: later.id })).status, 409, 'a date not offered');
  r = await call('POST', `/api/bookings/${a.bookings[0].ref}/move`, { email: a.bookings[0].email, trip_id: next.id }); assert.equal(r.status, 200, JSON.stringify(r.body));
  // Refund only: no dates, its own message
  const c = await departure(id, 12, 1);
  r = await call('POST', `/api/staff/departures/${c.id}/cancel`, { ...body, offer: 'none' }, md); assert.equal(r.status, 200);
  v = await view(c.bookings[0]); assert.deepEqual(v.trip_cancelled.alternatives, []); assert.equal(v.trip_cancelled.offer_dates, 'none');
  const [cm] = await msgs(c.bookings[0].id, 'cancr'); assert.match(cm.body, /You get a full refund/); assert.equal((await msgs(c.bookings[0].id, 'canc')).length, 0);
  assert.equal((await call('POST', `/api/bookings/${c.bookings[0].ref}/move`, { email: c.bookings[0].email, trip_id: next.id })).status, 409);
  // Earlier callers: no choices sent means the default deadline and any date
  const e = await departure(id, 14, 1);
  r = await call('POST', `/api/staff/departures/${e.id}/cancel`, body, md); assert.equal(r.body.departure.offer_dates, 'any');
  const [{ ok }] = await sql`select choice_deadline = ((start_date - 1)::timestamp + time '20:00') at time zone 'Africa/Cairo' as ok from trip where id = ${e.id}`; assert.ok(ok);
});

test('move a whole departure: every confirmed booking moves, money unchanged, guests told', async () => {
  const { id } = await ownTour();
  const dep = await departure(id, 15, 2, 2);
  const body = { reason_code: 'Guide unavailable', reason: 'our guide for these dates is unwell' };
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/move`, { ...body, start_date: '2099-01-01' }, cc)).status, 403, 'managing director only');
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/move`, { ...body, start_date: 'soon' }, md)).status, 400);
  const full = await departure(id, 22, 0); await sql`update trip set capacity = 3 where id = ${full.id}`;
  let r = await call('POST', `/api/staff/departures/${dep.id}/move`, { ...body, trip_id: full.id }, md);
  assert.equal(r.status, 409); assert.match(r.body.error, /Not enough seats/);
  const [{ d }] = await sql`select to_char(current_date + 25, 'YYYY-MM-DD') as d`;
  r = await call('POST', `/api/staff/departures/${dep.id}/move`, { ...body, start_date: d }, md);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.moved, 2); assert.equal(r.body.departure.start_date, d);
  const to = r.body.departure.trip_id;
  const nb = await sql`select b.id, b.total_amount::float as amount, b.payment_status, b.num_travellers from booking b where b.trip_id = ${to} and b.status = 'Confirmed'`;
  assert.equal(nb.length, 2); assert.ok(nb.every((x) => x.amount === 19000 && x.payment_status === 'Paid' && x.num_travellers === 2), 'same money, same group');
  const [mv] = await msgs(nb[0].id, 'tmove'); assert.match(mv.body, /because our guide for these dates is unwell\. Your booking is now AT-\d+, at the same price/);
  assert.equal((await msgs(nb[0].id, 'conf')).length, 0, 'one message about the move, not a second confirmation');
  const old = (await call('GET', `/api/staff/departures/${dep.id}`, null, md)).body;
  assert.equal(old.departure.status, 'Cancelled'); assert.equal(old.departure.moved_to_date, d); assert.ok(old.choices.every((c) => c.status === 'Moved' && c.moved_to === d));
  assert.equal((await view(dep.bookings[0])).status, 'Moved');
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/move`, { ...body, start_date: d }, md)).status, 409, 'a closed departure cannot move');
  // To an existing departure of the same tour
  const two = await departure(id, 16, 1);
  r = await call('POST', `/api/staff/departures/${two.id}/move`, { ...body, trip_id: to }, md); assert.equal(r.status, 200); assert.equal(r.body.departure.trip_id, to);
  const [{ booked }] = await sql`select booked from trip_seats where trip_id = ${to}`; assert.equal(booked, 5);
});

test('weekly summary: tour codes for links, service figures and the requests behind a figure', async () => {
  const [{ monday }] = await sql`select to_char(date_trunc('week', (now() at time zone 'Africa/Cairo'))::date, 'YYYY-MM-DD') as monday`;
  const mail = `summary.${U}@example.com`;
  await sql`insert into request(type, channel, subject, contact_name, contact_email) values ('Trip Request', 'Phone', ${'Phone figure ' + U}, 'Phone Guest', ${mail})`;
  await sql`insert into request(type, channel, subject, contact_name, contact_email, first_response_at, created_at) values ('Trip Request', 'Email', ${'Reply figure ' + U}, 'Mail Guest', ${mail}, now(), now() - interval '50 minutes')`;
  let r = await call('GET', '/api/staff/summary', null, md, { week: monday }); assert.equal(r.status, 200);
  assert.ok(r.body.per_tour.every((t) => t.code)); assert.equal(typeof r.body.service.phone, 'number'); assert.ok(r.body.service.phone >= 1);
  r = await call('GET', '/api/staff/requests', null, md, { week: monday, f: 'phone' });
  assert.equal(r.status, 200); assert.ok(r.body.requests.length >= 1 && r.body.requests.every((x) => x.channel === 'Phone'));
  r = await call('GET', '/api/staff/requests', null, md, { week: monday, reason: 'Phone figure ' + U }); assert.equal(r.body.requests.length, 1);
  r = await call('GET', '/api/staff/requests', null, md, { week: monday, channel: 'Email' }); assert.ok(r.body.requests.some((x) => x.subject === 'Reply figure ' + U));
  r = await call('GET', '/api/staff/requests', null, md, { week: monday, f: 'reply' });
  const mine = r.body.requests.find((x) => x.subject === 'Reply figure ' + U); assert.ok(mine.reply_minutes >= 49);
  assert.ok(r.body.requests.every((x, i, a) => i === 0 || a[i - 1].reply_minutes >= x.reply_minutes), 'slowest first');
  r = await call('GET', '/api/staff/requests', null, md, { week: monday, f: 'open' }); assert.ok(r.body.requests.some((x) => x.subject === 'Phone figure ' + U));
  assert.equal((await call('GET', '/api/staff/requests', null, md, { week: 'last week' })).status, 400);
  assert.equal((await call('GET', '/api/staff/requests', null, md, { week: monday, f: 'everything' })).status, 400);
  assert.equal((await call('GET', '/api/staff/requests', null, null, { week: monday })).status, 401);
  await sql`delete from request where contact_email = ${mail}`;
});

test.after(() => sql.end());
