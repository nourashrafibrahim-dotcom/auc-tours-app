// Service desk in the staff console: phone call log, request detail (link a booking, guide as owner, status, Send vs Send and wait,
// [brackets] check, guest profile, recovery case), queue health view, side menu badges, review drafts, approvals filters and changing a decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.HEALTH_KEY ||= randomBytes(32).toString('base64'); // throwaway key for the test database
process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example', 'karim.mansour@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const uniq = Date.now().toString(36) + Math.floor(Math.random() * 1000);

test('call log: look up by phone or booking, log with an outcome, callers who are not guests yet', async () => {
  const lina = await tok('lina.emad@auctours.example');
  assert.equal((await call('GET', '/api/staff/lookup', null, null, { q: '+44 7700 900123' })).status, 401);
  // Hannah's number typed another way still finds her, with her bookings and earlier contacts.
  let r = await call('GET', '/api/staff/lookup', null, lina, { q: '07700 900123' });
  assert.equal(r.status, 200); const h = r.body.guests.find((g) => g.email === 'hannah.clarke@example.com');
  assert.ok(h, 'found by phone'); assert.ok(h.bookings.some((b) => b.reference === 'AT-4182')); assert.ok(Array.isArray(h.earlier));
  r = await call('GET', '/api/staff/lookup', null, lina, { q: 'at-4182' });
  assert.equal(r.body.guests[0].email, 'hannah.clarke@example.com', 'found by booking reference');
  r = await call('GET', '/api/staff/lookup', null, lina, { q: '12' }); assert.equal(r.body.searched, false, 'too short to search');

  assert.equal((await call('POST', '/api/staff/calls', { tourist_id: h.id, topic: 'Question about a trip', message: 'Asked about warm clothes.', outcome: 'Maybe' }, lina)).status, 400, 'outcome checked');
  assert.equal((await call('POST', '/api/staff/calls', { tourist_id: h.id, topic: 'Question about a trip', message: 'Asked about warm clothes.', outcome: 'Pass on' }, lina)).status, 400, 'pass on needs a person');
  r = await call('POST', '/api/staff/calls', { tourist_id: h.id, booking_reference: 'AT-4182', topic: 'Question about a trip', message: 'Asked about warm clothes for the camp.', outcome: 'Answered' }, lina);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await call('GET', `/api/staff/queue/${r.body.reference}`, null, lina);
  assert.equal(r.body.request.status, 'Closed'); assert.equal(r.body.request.call_outcome, 'Answered'); assert.equal(r.body.request.channel, 'Phone');
  assert.equal(r.body.request.booking, 'AT-4182'); assert.equal(+new Date(r.body.request.first_response_at), +new Date(r.body.request.created_at), 'the call is the first response');
  assert.equal(r.body.request.contact_phone, '+44 7700 900123', 'the guest\'s number is kept on the request');

  const staff = (await call('GET', '/api/staff/queue', null, lina)).body.staff; const hassanId = staff.find((s) => s.full_name === 'Hassan Omar').id;
  r = await call('POST', '/api/staff/calls', { tourist_id: h.id, topic: 'Change my booking', message: 'Wants to bring a third traveller.', outcome: 'Pass on', pass_to: hassanId }, lina);
  r = await call('GET', `/api/staff/queue/${r.body.reference}`, null, lina);
  assert.equal(r.body.request.owner, 'Hassan Omar'); assert.equal(r.body.request.waiting_on, 'Staff'); assert.equal(r.body.request.needs_first_reply, false);
  assert.match(r.body.request.updates.at(-1).body, /Passed to Hassan Omar by Lina Emad/);

  // Someone who is not a guest yet: a name and a phone number are enough.
  const phone = `+20 100 ${uniq.slice(-3).replace(/\D/g, '7').padStart(3, '7')} 4${String(Date.now()).slice(-3)}`;
  assert.equal((await call('POST', '/api/staff/calls', { name: 'New Caller', topic: 'Question about a trip', message: 'Asks about Siwa in January.', outcome: 'Follow up' }, lina)).status, 400, 'phone or email needed');
  r = await call('POST', '/api/staff/calls', { name: 'New Caller', phone, topic: 'Question about a trip', message: 'Asks about Siwa in January.', outcome: 'Follow up' }, lina);
  assert.equal(r.status, 201, JSON.stringify(r.body)); const first = r.body.reference;
  r = await call('GET', `/api/staff/queue/${first}`, null, lina);
  assert.equal(r.body.request.contact_email, null); assert.equal(r.body.request.owner, 'Lina Emad'); assert.equal(r.body.request.status, 'In Progress'); assert.equal(r.body.request.guest, null);
  r = await call('GET', '/api/staff/lookup', null, lina, { q: phone });
  assert.ok(r.body.callers.some((c) => c.name === 'New Caller' && c.earlier.some((e) => e.reference === first)), 'earlier calls from the same number');
  r = await call('POST', '/api/staff/calls', { name: 'New Caller', phone, topic: 'Question about a trip', message: 'Called back about the dates.', outcome: 'Follow up' }, lina);
  r = await call('GET', `/api/staff/queue/${r.body.reference}`, null, lina);
  assert.ok(r.body.request.other_requests.some((o) => o.reference === first), 'earlier requests match by phone');
});

test('request detail: Send vs Send and wait, [brackets], status, guest profile, link a booking later, guide as owner', async () => {
  const lina = await tok('lina.emad@auctours.example');
  const mail = `link.${uniq}@example.com`;
  let r = await call('POST', '/api/requests', { name: 'Link Tester', email: mail, topic: 'Question about a trip', message: 'Is the 10 Dec trip still running?' });
  const ref = r.body.reference;
  assert.equal((await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Waiting' }, lina)).status, 409, 'no waiting before a reply');
  r = await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Hi, your new pick-up time is [time] at [place].' }, lina);
  assert.equal(r.status, 400); assert.equal(r.body.error, 'Replace the [brackets] first');
  assert.equal((await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Note: check [driver] list', internal: true }, lina)).status, 200, 'internal notes may keep brackets');
  r = await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Yes, it runs. I am checking the pick-up and will write again.', wait: false }, lina);
  assert.equal(r.body.request.waiting_on, 'Nobody', 'plain Send: replied, not waiting for the guest'); assert.ok(r.body.request.first_response_at);
  r = await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Waiting' }, lina); assert.equal(r.body.request.waiting_on, 'Guest');
  r = await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Replied' }, lina); assert.equal(r.body.request.waiting_on, 'Nobody');
  r = await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Pick-up is 7:00 at your hotel. Does that work?' }, lina);
  assert.equal(r.body.request.waiting_on, 'Guest', 'Send and wait (the default)');
  assert.equal(r.body.request.guest, null, 'not a guest yet: no profile');

  // Link a booking later: Hannah's booking is not this guest's, so staff must confirm.
  assert.equal((await call('POST', `/api/staff/queue/${ref}/booking`, { booking_reference: 'nope' }, lina)).status, 400);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/booking`, { booking_reference: 'AT-999999' }, lina)).status, 404);
  r = await call('POST', `/api/staff/queue/${ref}/booking`, { booking_reference: 'AT-4182' }, lina);
  assert.equal(r.status, 409); assert.equal(r.body.confirm, 'other_guest'); assert.equal(r.body.booking.guest, 'Hannah Clarke');
  r = await call('POST', `/api/staff/queue/${ref}/booking`, { booking_reference: 'AT-4182', confirmed: true }, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.request.booking, 'AT-4182'); assert.equal(r.body.request.tour, 'White & Black Desert');
  assert.match(r.body.request.updates.at(-1).body, /Linked to booking AT-4182 by Lina Emad\. The booking is in Hannah Clarke's name/);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/booking`, { booking_reference: 'AT-4130', confirmed: true }, lina)).status, 409, 'already linked');

  // The trip's guide can own it (UC10 step 3); any other guide cannot.
  const karim = (await sql`select id from staff where email = 'karim.mansour@auctours.example'`)[0].id;
  const omar = (await sql`select id from staff where email = 'omar.saeed@auctours.example'`)[0].id;
  r = await call('GET', `/api/staff/queue/${ref}`, null, lina); assert.equal(r.body.request.guide_option.full_name, 'Karim Mansour');
  assert.equal((await call('POST', `/api/staff/queue/${ref}/assign`, { staff_id: omar }, lina)).status, 400);
  r = await call('POST', `/api/staff/queue/${ref}/assign`, { staff_id: karim }, lina);
  assert.equal(r.status, 200); assert.equal(r.body.request.owner, 'Karim Mansour'); assert.equal(r.body.request.owner_role, 'Guide');
  assert.match(r.body.request.updates.at(-1).body, /Passed to the trip guide, Karim Mansour/);

  // Same guest's own booking links without a confirmation, and the guest profile shows their trips.
  r = await call('POST', '/api/requests', { name: 'Hannah Clarke', email: 'hannah.clarke@example.com', topic: 'Something else', message: `Question ${uniq} about the camp.` });
  r = await call('POST', `/api/staff/queue/${r.body.reference}/booking`, { booking_reference: 'AT-4182' }, lina);
  assert.equal(r.status, 200); assert.equal(r.body.request.guest.full_name, 'Hannah Clarke'); assert.ok(r.body.request.guest.trips >= 1);
  assert.equal(r.body.request.guest.home_city, 'Manchester'); assert.equal(typeof r.body.request.guest.returning, 'boolean');
});

test('recovery case: score, comment, booking note, guide problems and public review; a remedy with an amount goes to Approvals', async () => {
  const lina = await tok('lina.emad@auctours.example');
  const bref = `AT-SV${uniq.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const [{ id: tripId }] = await sql`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
    values ((select id from tour where code = 'si'), (select id from staff where email = 'omar.saeed@auctours.example'), current_date - 7, current_date - 3, 10, 'Completed') returning id`;
  await sql`insert into booking(reference, tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, guest_notes)
    values (${bref}, (select id from tourist where email = 'klaus.becker@example.com'), ${tripId}, 1, 15900, 'Confirmed', 'Paid', ${'PAY-' + bref}, 'Needs help with steps')`;
  await sql`insert into trip_problem(trip_id, reported_by, description) values (${tripId}, (select id from staff where email = 'omar.saeed@auctours.example'), 'No step stool in jeep 2')`;
  let r = await call('POST', `/api/bookings/${bref}/feedback`, { email: 'klaus.becker@example.com', score: 2, comments: 'Nobody helped me with the steps.' });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.feedback.request_reference;
  await call('POST', '/api/reviews', { email: 'klaus.becker@example.com', booking_reference: bref, rating: 3, text: 'Lovely oasis, but the jeep was hard to climb into.' });
  r = await call('GET', `/api/staff/queue/${ref}`, null, lina);
  const s = r.body.request.survey;
  assert.equal(r.body.request.type, 'Recovery'); assert.equal(s.score, 2); assert.match(s.comments, /steps/); assert.equal(s.guest_notes, 'Needs help with steps');
  assert.equal(s.guide, 'Omar Saeed'); assert.equal(s.problems[0].description, 'No step stool in jeep 2'); assert.equal(s.review.rating, 3);
  assert.equal(r.body.request.guest.phone, '+49 151 2345 6789', 'the call button has a number');
  r = await call('POST', `/api/staff/queue/${ref}/escalate`, { kind: 'Recovery', proposal: 'Partial refund of EGP 2,400', amount: 2400, reason: 'Booking note was not acted on.' }, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.request.approval_amount, 2400);
  const a = (await call('GET', '/api/staff/approvals', null, lina)).body.approvals.find((x) => x.reference === ref);
  assert.equal(a.amount, 2400); assert.equal(a.score, 2); assert.match(a.reason, /^Partial refund of EGP 2,400 \(EGP 2,400\)\. Booking note was not acted on\./);
  assert.ok(a.thread.length >= 1); assert.equal(a.tour, 'Siwa Oasis');
});

test('approvals: note to the team, change a decision, a paid refund is never clawed back', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  const mk = async (amount) => {
    const ref = `AT-AP${uniq.toUpperCase().replace(/[^A-Z0-9]/g, '')}${amount}`;
    await sql`insert into booking(reference, tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, refund_amount)
      values (${ref}, (select id from tourist where email = 'sora.tanaka@example.com'), (select t.id from trip t join tour o on o.id = t.tour_id where o.code = 'wb' and t.start_date = '2026-12-13'),
              1, 9500, 'Cancelled', 'Part refunded', ${'PAY-' + ref}, 4750)`;
    let r = await call('POST', '/api/requests', { name: 'Sora Tanaka', email: 'sora.tanaka@example.com', topic: 'Ask for a larger refund', message: 'My father is ill, can I get all of it back?', booking_reference: ref });
    r = await call('POST', `/api/staff/queue/${r.body.reference}/escalate`, { kind: 'Exception', amount, proposal: 'Full refund for illness', reason: 'Doctor note sent.' }, lina);
    return (await call('GET', '/api/staff/approvals', null, hassan)).body.approvals.find((x) => x.reference === r.body.request.reference);
  };
  const a = await mk(9500);
  assert.equal((await call('POST', `/api/staff/approvals/${a.id}/note`, { note: 'Please call her first.' }, hassan)).status, 409, 'decide first');
  assert.equal((await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Approved', change: true }, hassan)).status, 409, 'nothing to change yet');
  let r = await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Approved' }, hassan);
  assert.equal(r.body.approval.refund_applied, true);
  assert.equal((await call('POST', `/api/staff/approvals/${a.id}/note`, { note: 'Please call her first.' }, lina)).status, 403, 'only the managing director');
  r = await call('POST', `/api/staff/approvals/${a.id}/note`, { note: 'Please call her first.' }, hassan); assert.equal(r.status, 201);
  r = await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Declined', change: true }, hassan);
  assert.equal(r.status, 409); assert.match(r.body.error, /would not take the money back/);
  let row = (await call('GET', '/api/staff/approvals', null, hassan)).body.approvals.find((x) => x.id === a.id);
  assert.equal(row.approval_status, 'Approved'); assert.equal(row.refund_paid, true); assert.equal(row.refunded, 9500);
  assert.ok(row.log.some((l) => /Note to the team from Hassan Omar: Please call her first\./.test(l.body)));

  // A decision with no money paid can change both ways, and who/when is recorded again.
  const b = await mk(6000);
  await call('POST', `/api/staff/approvals/${b.id}`, { decision: 'Declined' }, hassan);
  assert.equal((await call('POST', `/api/staff/approvals/${b.id}`, { decision: 'Approved' }, hassan)).status, 409, 'a second decision needs change: true');
  assert.equal((await call('POST', `/api/staff/approvals/${b.id}`, { decision: 'Declined', change: true }, hassan)).status, 409, 'already declined');
  r = await call('POST', `/api/staff/approvals/${b.id}`, { decision: 'Approved', change: true, note: 'Changed after the doctor called' }, hassan);
  assert.equal(r.status, 200); assert.equal(r.body.approval.approval_status, 'Approved'); assert.equal(r.body.approval.refund_applied, true, 'approving later pays the refund');
  row = (await call('GET', '/api/staff/approvals', null, hassan)).body.approvals.find((x) => x.id === b.id);
  assert.equal(row.decided_by, 'Hassan Omar'); assert.ok(row.log.some((l) => /^Changed to approved by Hassan Omar \(was declined\): Changed after the doctor called/.test(l.body)));
});

test('reviews: customer care drafts, the managing director posts it or sends it back (BR12)', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  const [{ id }] = await sql`insert into public_review(tour_id, author_name, platform, rating, review_text)
    values ((select id from tour where code = 'wb'), ${'Draft Tester ' + uniq}, 'AUC Tours site', 3, 'Good trip but the drive back was long.') returning id`;
  let r = await call('GET', '/api/staff/reviews', null, lina);
  assert.equal(r.body.managing_director, 'Hassan Omar', 'the name comes from the staff list');
  assert.equal((await call('POST', `/api/staff/reviews/${id}/draft`, { draft: 'ok' }, lina)).status, 400);
  r = await call('POST', `/api/staff/reviews/${id}/draft`, { draft: 'Thank you. We are adding a rest stop on the way back.' }, lina);
  assert.equal(r.status, 200); assert.equal(r.body.review.draft_status, 'Waiting'); assert.equal(r.body.review.draft_by, 'Lina Emad'); assert.equal(r.body.review.replied_at, null);
  assert.equal((await call('POST', `/api/staff/reviews/${id}/send-back`, { note: 'Shorter please' }, lina)).status, 403);
  r = await call('POST', `/api/staff/reviews/${id}/send-back`, { note: 'Mention the new pillows too.' }, hassan);
  assert.equal(r.body.review.draft_status, 'Sent back'); assert.equal(r.body.review.draft_note, 'Mention the new pillows too.');
  assert.equal((await call('POST', `/api/staff/reviews/${id}/send-back`, { note: 'Again' }, hassan)).status, 409, 'nothing waiting');
  r = await call('POST', `/api/staff/reviews/${id}/draft`, { draft: 'Thank you. We are adding a rest stop and pillows for the drive back.' }, lina);
  assert.equal(r.body.review.draft_status, 'Waiting'); assert.equal(r.body.review.draft_note, null);
  assert.equal((await call('POST', `/api/staff/reviews/${id}/reply`, { reply: 'Posting it myself.' }, lina)).status, 403, 'only the managing director posts');
  r = await call('POST', `/api/staff/reviews/${id}/reply`, { reply: 'Thank you. We are adding a rest stop and pillows for the drive back.' }, hassan);
  assert.equal(r.body.review.replied_by, 'Hassan Omar'); assert.equal(r.body.review.draft_status, null);
  assert.equal((await call('POST', `/api/staff/reviews/${id}/draft`, { draft: 'Another try at it.' }, lina)).status, 409, 'already answered');
});

test('side menu badges and the health view in the queue', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example'), karim = await tok('karim.mansour@auctours.example');
  assert.equal((await call('GET', '/api/staff/badges', null, karim)).status, 403);
  let r = await call('GET', '/api/staff/badges', null, lina);
  assert.equal(r.status, 200); assert.equal(typeof r.body.queue, 'number'); assert.equal(r.body.approvals, null, 'approvals count is for the managing director');
  await call('POST', '/api/requests', { name: 'Badge Tester', email: `badge.${uniq}@example.com`, topic: 'Something else', message: 'Counting new requests.' });
  r = await call('GET', '/api/staff/badges', null, hassan);
  assert.ok(r.body.queue >= 1, 'a request without a first reply is counted'); assert.equal(typeof r.body.approvals, 'number'); assert.equal(typeof r.body.reviews, 'number');
  r = await call('GET', '/api/staff/queue', null, lina); assert.equal(r.body.health, null, 'no health rows without health access');
  // An office member on the trained health team (made for this test, so other tests keep their own staff as they are).
  const hmail = `care.health.${uniq}@auctours.example`;
  await sql`insert into staff(full_name, email, role, health_access) values ('Care Health Tester', ${hmail}, 'Customer Care', true)`;
  await sql`select set_staff_password(${hmail}, ${PW})`;
  const nurse = await tok(hmail);
  await call('POST', '/api/health-questions', { name: 'Health Tester', email: `health.${uniq}@example.com`, question: 'Can I join the sessions with a bad knee?', consent: true, topic: 'Something else' });
  r = await call('GET', '/api/staff/queue', null, nurse);
  assert.ok(Array.isArray(r.body.health) && r.body.health.length >= 1);
  const row = r.body.health.find((h) => h.asker_name === 'Health Tester');
  assert.ok(row, 'health question listed'); assert.equal(row.question, undefined, 'never the question text'); assert.equal(row.topic, undefined);
  await sql`update staff set is_active = false where email = ${hmail}`;
});

test.after(() => sql.end());
