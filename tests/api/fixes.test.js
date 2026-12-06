// Fixes from the code review and the re-audit of 6 Dec: account claim, health data in the database browser,
// run-anyway departures, refunds on approval, retired tours, survey reminder, weekly summary notice,
// weather and safety check, "This week" minimum label, queue links, priority, guest since, take over from the guide.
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
let made = 0;
const newStaff = async (role, health = false) => {
  const email = `fixes.${role.split(' ')[0].toLowerCase()}${++made}.${U}@auctours.example`;
  const [s] = await sql`insert into staff(full_name, email, role, health_access) values (${'Fix ' + role + ' ' + made}, ${email}, ${role}, ${health}) returning id, email, full_name`;
  await sql`select set_staff_password(${email}, ${PW})`;
  return { ...s, token: await tok(email) };
};

// Its own published tour (a copy of White & Black), so these tests never meet other tests' departures.
const CODE = 'fx' + U;
const [{ id: TOUR }] = await sql`insert into tour(code, name, short_name, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, published_at)
  select ${CODE}, name || ' (fixes ' || ${U} || ')', short_name || ' fixes ' || ${U}, tour_type, destination_id, summary, itinerary, duration_days, price_per_person, max_capacity, min_travellers, pickup_note, pickup_time, now()
  from tour where code = 'wb' returning id`;
await sql`insert into tour_itinerary_day(tour_id, sort_order, day_label, title, detail) select ${TOUR}, sort_order, day_label, title, detail from tour_itinerary_day where tour_id = (select id from tour where code = 'wb')`;
let seq = 0;
// A departure of that tour starting in `days` days (negative: in the past) with `n` paid guests, each their own booking.
async function departure(days, n, status = 'Open', extra = {}) {
  const [t] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status, run_below_minimum, guide_id)
    values (${TOUR}, current_date + ${days}::int, current_date + ${days + 2}::int, 14, ${status}, ${!!extra.run}, ${extra.guide || null}) returning id`;
  const bookings = [];
  for (let i = 0; i < n; i++) {
    const mail = `fixes${++seq}.${U}@example.com`;
    const [x] = await sql`insert into tourist(full_name, email) values (${'Fix Guest ' + seq}, ${mail}) returning id`;
    const [b] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference)
      values (${x.id}, ${t.id}, 1, 10000, 'Confirmed', 'Paid', ${'PAY-F' + seq + U}) returning id, reference`;
    bookings.push({ id: b.id, ref: b.reference, email: mail, tourist: x.id });
  }
  return { id: t.id, bookings };
}
// A request from the guest about a booking, sent to Approvals with an amount, then approved by the managing director.
async function approve(b, kind, amount) {
  const md = await tok('hassan.omar@auctours.example'), lina = await tok('lina.emad@auctours.example');
  let r = await call('POST', '/api/requests', { name: 'Fix Guest', email: b.email, topic: kind === 'Exception' ? 'Ask for a larger refund' : 'Complaint', message: 'The hotel was nothing like the photos.', booking_reference: b.ref });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  r = await call('POST', `/api/staff/queue/${ref}/escalate`, { kind, amount, reason: 'Poor hotel, guest has photos', proposal: 'Partial refund' }, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = (await call('GET', '/api/staff/approvals', null, md)).body.approvals.find((x) => x.reference === ref);
  r = await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Approved' }, md); assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ref, id: a.id, paid: r.body.approval.refund_applied };
}
const booking = async (id) => (await sql`select status, payment_status, refund_amount::float as refund from booking where id = ${id}`)[0];
const msgs = async (id, code) => (await sql`select count(*)::int as n from guest_message where booking_id = ${id} and template_code = ${code}`)[0].n;

test('sign-up for an email that booked as a guest needs one of its booking references', async () => {
  const dep = await departure(50, 0, 'Open'); // this file's own tour, so the sample departures keep their numbers
  const email = `guest.claim.${U}@example.com`;
  let r = await call('POST', '/api/bookings', { email, trip_id: dep.id, travellers: ['Claim Guest'], phone: '+20 100 444 5555' });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  await call('POST', `/api/bookings/${ref}/pay`, { email, card_number: '4242 4242 4242 4242' });
  // Anyone who only knows the email gets no account and no session.
  r = await call('POST', '/api/account', { name: 'Someone Else', email, password: 'takeover-pass-1' });
  assert.equal(r.status, 409); assert.equal(r.body.claim, 'booking'); assert.equal(r.body.token, undefined);
  assert.match(r.body.error, /You have booked with us before\. Enter one of your booking references to set up your account\./);
  r = await call('POST', '/api/account', { name: 'Someone Else', email, password: 'takeover-pass-1', booking_reference: 'AT-4182' });
  assert.equal(r.status, 409, 'another guest\'s reference'); assert.equal(r.body.claim, 'booking'); assert.equal(r.body.token, undefined);
  assert.equal((await sql`select password_hash from tourist where email = ${email}`)[0].password_hash, null, 'no password was set');
  r = await call('POST', '/api/account', { name: 'Claim Guest', email, password: 'claim-guest-pass-1', booking_reference: ref.toLowerCase() });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const list = (await call('GET', '/api/account/bookings', null, r.body.token)).body.bookings; assert.ok(list.some((b) => b.reference === ref));
  // Once it has a password: sign in instead, with no claim prompt.
  r = await call('POST', '/api/account', { name: 'Claim Guest', email, password: 'claim-guest-pass-2', booking_reference: ref });
  assert.equal(r.status, 409); assert.equal(r.body.claim, undefined); assert.match(r.body.error, /already exists\. Sign in instead\./);
  // A brand-new email needs no reference.
  r = await call('POST', '/api/account', { name: 'New Person', email: `brand.new.${U}@example.com`, password: 'brand-new-pass-1' }); assert.equal(r.status, 201);
});

test('run anyway gives the go-ahead (also old decisions); a departure that started with no go-ahead is an alert', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const old = await departure(12, 1, 'Open', { run: true }); // "Run anyway" pressed before go-aheads existed
  await sql`select tick_trips()`;
  const [t] = await sql`select status, go_ahead_at from trip where id = ${old.id}`;
  assert.equal(t.status, 'Confirmed'); assert.ok(t.go_ahead_at);
  const late = await departure(0, 1, 'Open'); // start date is today, below the minimum, nobody decided
  const r = await call('GET', '/api/staff/departures', null, md);
  const a = r.body.alerts.filter((x) => x.trip_id === late.id);
  assert.deepEqual(a.map((x) => x.kind), ['started']); assert.equal(a[0].booked, 1);
  assert.equal(r.body.departures.find((x) => x.trip_id === late.id).status, 'Open', 'it never starts by itself');
  assert.equal((await call('POST', `/api/staff/departures/${late.id}/run`, null, md)).status, 200);
  await sql`select tick_trips()`;
  assert.equal((await sql`select status from trip where id = ${late.id}`)[0].status, 'Running');
  assert.ok(!(await call('GET', '/api/staff/departures', null, md)).body.alerts.some((x) => x.trip_id === late.id && x.kind === 'started'));
});

test('approved money is paid on a booking that was not cancelled; revenue subtracts it; a paid refund cannot go back to Approvals', async () => {
  const md = await tok('hassan.omar@auctours.example'), lina = await tok('lina.emad@auctours.example');
  const done = await departure(-10, 2, 'Completed'); const b = done.bookings[0];
  const a = await approve(b, 'Exception', 2400); // like Julie's partial refund after a poor trip
  assert.equal(a.paid, true);
  assert.deepEqual(await booking(b.id), { status: 'Confirmed', payment_status: 'Part refunded', refund: 2400 });
  assert.equal(await msgs(b.id, 'xrefund'), 1);
  const [m] = await sql`select body from guest_message where booking_id = ${b.id} and template_code = 'xrefund'`;
  assert.match(m.body, /approved a refund for .* In total we have refunded EGP 2,400 to your card\./);
  const dep = (await call('GET', '/api/staff/departures', null, md)).body.departures.find((x) => x.trip_id === done.id);
  assert.equal(dep.revenue, 20000 - 2400, 'departures list: money kept');
  const sum = (await call('GET', '/api/staff/summary', null, md, { week: (await sql`select (current_date - 10)::text as d`)[0].d })).body.trips.find((x) => x.trip_id === done.id);
  assert.equal(sum.revenue, 20000 - 2400, 'weekly summary: money kept');
  // The refund was paid, so the request cannot be sent to Approvals again (and then declined).
  let r = await call('POST', `/api/staff/queue/${a.ref}/escalate`, { kind: 'Exception', amount: 100, reason: 'Asking again for more', proposal: 'More' }, lina);
  assert.equal(r.status, 409); assert.match(r.body.error, /refund was paid/);
  assert.equal((await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Declined', change: true }, md)).status, 409);
  // A recovery "Partial refund" remedy with an amount is paid too, added to what was refunded, never more than was paid.
  const c = await approve(b, 'Recovery', 9000); assert.equal(c.paid, true);
  assert.deepEqual(await booking(b.id), { status: 'Confirmed', payment_status: 'Refunded', refund: 10000 });
  assert.equal(await msgs(b.id, 'xrefund'), 1, 'one message, updated');
  assert.match((await sql`select body from guest_message where booking_id = ${b.id} and template_code = 'xrefund'`)[0].body, /EGP 10,000/);
  // A remedy without money pays nothing.
  const other = done.bookings[1];
  r = await call('POST', '/api/requests', { name: 'Fix Guest', email: other.email, topic: 'Complaint', message: 'Late pick-up on day one.', booking_reference: other.ref });
  await call('POST', `/api/staff/queue/${r.body.reference}/escalate`, { kind: 'Recovery', reason: 'Late pick-up', proposal: 'Free transfer next time' }, lina);
  const ap = (await call('GET', '/api/staff/approvals', null, md)).body.approvals.find((x) => x.reference === r.body.reference);
  r = await call('POST', `/api/staff/approvals/${ap.id}`, { decision: 'Approved' }, md); assert.equal(r.body.approval.refund_applied, false);
  assert.equal((await booking(other.id)).refund, 0);
});

test('an approved refund on a moved booking goes to the live booking; a retired tour can still move a booked departure to a new date', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const dep = await departure(30, 1, 'Confirmed'); const b = dep.bookings[0];
  const r0 = await call('POST', `/api/staff/departures/${dep.id}/move`, { reason_code: 'Guide unavailable', reason: 'our guide is ill', start_date: (await sql`select (current_date + 33)::text as d`)[0].d }, md);
  assert.equal(r0.status, 200, JSON.stringify(r0.body));
  const [{ moved_to_booking_id: live }] = await sql`select moved_to_booking_id from booking where id = ${b.id}`; assert.ok(live);
  const a = await approve(b, 'Exception', 1500); assert.equal(a.paid, true);
  assert.equal((await booking(b.id)).refund, 0, 'the old booking stays as it was');
  assert.deepEqual(await booking(live), { status: 'Confirmed', payment_status: 'Part refunded', refund: 1500 });
  assert.equal(await msgs(live, 'xrefund'), 1);
  // Retired tour: its booked departure moves to a new date; no other new date can be added.
  const dep2 = await departure(40, 1, 'Confirmed');
  await sql`update tour set retired_at = now(), published_at = null where id = ${TOUR}`;
  try {
    const r = await call('POST', `/api/staff/departures/${dep2.id}/move`, { reason_code: 'Weather or safety warning', reason: 'a sandstorm warning', start_date: (await sql`select (current_date + 44)::text as d`)[0].d }, md);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await assert.rejects(sql`insert into trip(tour_id, start_date, end_date, capacity) values (${TOUR}, current_date + 60, current_date + 62, 10)`, /retired/);
  } finally { await sql`update tour set retired_at = null, published_at = now() where id = ${TOUR}`; }
});

test('UC6 1a: one survey reminder three days after the survey message', async () => {
  const done = await departure(-8, 2, 'Completed'); const [b, scored] = done.bookings;
  await sql`select tick_trips()`;
  assert.equal(await msgs(b.id, 'survey'), 1); assert.equal(await msgs(b.id, 'survey2'), 0, 'not yet');
  await sql`update guest_message set created_at = now() - interval '4 days' where booking_id in (${b.id}, ${scored.id}) and template_code = 'survey'`;
  await sql`insert into feedback(booking_id, score) values (${scored.id}, 5)`;
  await sql`select tick_trips()`; await sql`select tick_trips()`;
  assert.equal(await msgs(b.id, 'survey2'), 1, 'one reminder'); assert.equal(await msgs(scored.id, 'survey2'), 0, 'scored: no reminder');
  const v = await call('GET', `/api/bookings/${b.ref}`, null, null, { email: b.email });
  assert.ok(v.body.booking.messages.some((m) => m.subject === 'A reminder: how was your trip?'));
  await sql`select set_tourist_password(${b.tourist}, 'survey-pass-123')`;
  const acc = await call('POST', '/api/account/login', { email: b.email, password: 'survey-pass-123' });
  const items = (await call('GET', '/api/account/conversation', null, acc.body.token)).body.items.filter((x) => x.booking === b.ref && x.prompt);
  assert.equal(items.length, 2, 'survey and reminder both link to scoring'); assert.equal(items[1].link.href, `#/trip/${b.ref}/rate`);
});

test('M7: last week\'s summary shows as New for the managing director until opened', async () => {
  const md = await newStaff('Managing Director');
  let r = await call('GET', '/api/staff/badges', null, md.token); assert.equal(r.status, 200); assert.equal(r.body.week, true);
  const ready = r.body.ready_week; assert.match(ready, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(ready + 'T00:00:00Z').getUTCDay(), 1, 'a Monday');
  const lina = await tok('lina.emad@auctours.example');
  assert.equal((await call('GET', '/api/staff/badges', null, lina)).body.week, null, 'customer care has no summary');
  r = await call('GET', '/api/staff/summary', null, md.token, {}); assert.equal(r.body.ready.week, ready);
  if (r.body.week.from !== ready) { assert.equal(r.body.ready.seen, false); assert.equal((await call('GET', '/api/staff/badges', null, md.token)).body.week, true, 'opening this week is not enough'); }
  r = await call('GET', '/api/staff/summary', null, md.token, { week: ready }); assert.equal(r.body.ready.seen, true);
  assert.equal((await call('GET', '/api/staff/badges', null, md.token)).body.week, false);
  await sql`update staff set is_active = false where id = ${md.id}`;
});

test('weather and safety check: recorded by office staff with who and when; nothing else changes', async () => {
  const lina = await tok('lina.emad@auctours.example'), md = await tok('hassan.omar@auctours.example'), rev = await tok('reviewer@auctours.example');
  const dep = await departure(9, 1, 'Open');
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/safety`, { status: 'OK' }, rev)).status, 403);
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/safety`, { status: 'Stormy' }, lina)).status, 400);
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/safety`, { status: 'Watch' }, lina)).status, 400, 'Watch needs a note');
  let r = await call('POST', `/api/staff/departures/${dep.id}/safety`, { status: 'Watch', note: 'Sandstorm watch for Friday' }, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.safety.safety_by, 'Lina Emad');
  r = await call('GET', `/api/staff/departures/${dep.id}`, null, md);
  assert.equal(r.body.departure.safety_status, 'Watch'); assert.equal(r.body.departure.safety_note, 'Sandstorm watch for Friday'); assert.equal(r.body.departure.safety_by, 'Lina Emad'); assert.ok(r.body.departure.safety_at);
  assert.equal(r.body.departure.status, 'Open'); assert.equal(r.body.departure.risk_at, null, 'no notice is posted by itself');
  r = await call('POST', `/api/staff/departures/${dep.id}/safety`, { status: 'Unsafe', note: 'Road closed by the police' }, md); assert.equal(r.status, 200);
  assert.equal((await sql`select status from trip where id = ${dep.id}`)[0].status, 'Open', 'Unsafe does not cancel');
  await call('POST', `/api/staff/departures/${dep.id}/cancel`, { reason_code: 'Weather or safety warning', reason: 'the road is closed' }, md);
  assert.equal((await call('POST', `/api/staff/departures/${dep.id}/safety`, { status: 'OK' }, lina)).status, 409, 'closed departure');
});

test('This week: a departure run below its minimum is marked as decided', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const dep = await departure(2, 1, 'Open'); await call('POST', `/api/staff/departures/${dep.id}/run`, null, md);
  const t = (await call('GET', '/api/staff/summary', null, md, {})).body.trips.find((x) => x.trip_id === dep.id);
  assert.equal(t.meets_minimum, false); assert.equal(t.run_below_minimum, true);
});

test('queue: booking link from the booking, seeded approvals High, guest since the first trip, take over from the guide', async () => {
  const lina = await tok('lina.emad@auctours.example');
  let r = await call('GET', '/api/staff/queue', null, lina);
  for (const ref of ['RQ-7301', 'RQ-7302']) {
    const q = r.body.requests.find((x) => x.reference === ref);
    if (!q) continue; // closed by another test run
    assert.ok(q.booking && q.tour && q.start_date, `${ref} shows its booking's trip`);
    if (q.status !== 'Closed') assert.equal(q.priority, 'High', `${ref} is High`);
  }
  // A guest on a running trip writes: the trip's guide owns it, with the minutes left to answer.
  const [guide] = await sql`insert into staff(full_name, email, role) values ('Fix Guide', ${`fixes.guide.${U}@auctours.example`}, 'Guide') returning id, full_name`;
  const run = await departure(-1, 1, 'Running', { guide: guide.id }); const b = run.bookings[0];
  const past = await departure(-40, 0, 'Completed');
  await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, created_at) values (${b.tourist}, ${past.id}, 1, 10000, 'Confirmed', 'Paid', ${'PAY-OLD' + U}, now() - interval '50 days')`;
  r = await call('POST', '/api/requests', { name: 'Fix Guest', email: b.email, topic: 'Problem during my trip', message: 'The jeep has not come to the hotel yet.', booking_reference: b.ref });
  const ref = r.body.reference;
  r = await call('GET', '/api/staff/queue', null, lina);
  let q = r.body.requests.find((x) => x.reference === ref);
  assert.equal(q.owner, 'Fix Guide'); assert.equal(q.owner_role, 'Guide'); assert.ok(q.guide_minutes_left > 0 && q.guide_minutes_left <= 60, String(q.guide_minutes_left));
  const one = (await call('GET', `/api/staff/queue/${ref}`, null, lina)).body.request;
  assert.equal(one.guest.guest_since, (await sql`select (current_date - 50)::text as d`)[0].d, 'guest since the first booking, not the record');
  assert.equal((await call('POST', `/api/staff/queue/${ref}/take-over`, null, await tok('reviewer@auctours.example'))).status, 403);
  r = await call('POST', `/api/staff/queue/${ref}/take-over`, null, lina); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.request.owner, 'Lina Emad'); assert.equal(r.body.guide, 'Fix Guide'); assert.equal(r.body.request.guide_minutes_left, null);
  assert.ok(r.body.request.updates.some((u) => u.internal && u.body === 'Taken over from the trip guide, Fix Guide, by Lina Emad.'));
  assert.equal((await call('POST', `/api/staff/queue/${ref}/take-over`, null, lina)).status, 409, 'already with the office');
  q = (await sql`select assigned_staff_id from request where reference = ${ref}`)[0]; assert.notEqual(q.assigned_staff_id, guide.id);
  await sql`update trip set guide_id = null, status = 'Completed', end_date = current_date - 1 where id = ${run.id}`;
});

test('database browser: health question details only for the health team, never for the reviewer', async () => {
  const [h] = await sql`insert into health_question(asker_name, asker_email, question_encrypted, consent_given, topic, phone)
    values (${'Hidden Asker ' + U}, ${`hidden.${U}@example.com`}, '\\x00'::bytea, true, 'Medication and travel', '+20 100 777 8888') returning reference`;
  // Last in this file and removed at once: the row is not encrypted with the health tests' key, so it must not stay.
  try {
  const rev = await tok('reviewer@auctours.example'), md = await tok('hassan.omar@auctours.example');
  const healthMD = await newStaff('Managing Director', true);
  for (const t of [rev, md]) {
    const r = await call('GET', '/api/staff/db/health_question', null, t, { q: h.reference }); assert.equal(r.status, 200);
    const row = r.body.rows.find((x) => x.reference === h.reference); assert.ok(row);
    for (const c of ['asker_name', 'asker_email', 'topic', 'phone', 'reply_by']) assert.equal(row[c], 'Health team only', c);
    assert.equal(row.question_encrypted, 'Encrypted'); assert.equal(row.consent_given, 'true'); assert.ok(row.asked_at);
    assert.ok(r.body.table.columns.find((c) => c.name === 'topic').masked);
    assert.equal((await call('GET', '/api/staff/db/health_question', null, t, { q: 'Medication' })).body.rows.length, 0, 'hidden columns are not searched');
  }
  const r = await call('GET', '/api/staff/db/health_question', null, healthMD.token, { q: h.reference });
  const row = r.body.rows.find((x) => x.reference === h.reference);
  assert.equal(row.topic, 'Medication and travel'); assert.equal(row.asker_name, 'Hidden Asker ' + U); assert.equal(row.question_encrypted, 'Encrypted');
  await sql`update staff set is_active = false where id = ${healthMD.id}`;
  } finally { await sql`delete from health_question where reference = ${h.reference}`; }
});

test.after(() => sql.end());
