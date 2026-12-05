// Feedback and public reviews: score after the trip, low score opens a recovery case, review shows on the tour page, manager replies.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

test('tour pages carry ratings and reviews from the sample data', async () => {
  const { body } = await call('GET', '/api/tours/wb');
  assert.equal(body.tour.review_count, 2); assert.equal(body.tour.rating, 4.5);
  assert.equal(body.tour.reviews[0].author_name, 'Marco R.', 'public name is first name and initial');
  assert.ok(body.tour.reviews.find((v) => v.reply_text), 'a replied review shows the reply');
  const list = (await call('GET', '/api/tours')).body.tours.find((t) => t.code === 'wb');
  assert.equal(list.review_count, 2);
});

test('score a finished trip, low score opens a recovery case, then a public review', async () => {
  // A past departure of Siwa for this test, booked by Hannah (sample Hannah's trips are in the future).
  const [{ id: tripId }] = await sql`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
    values ((select id from tour where code = 'si'), null, current_date - 6, current_date - 2, 10, 'Completed') returning id`;
  await sql`insert into booking(reference, tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference)
    values ('AT-TESTFB', (select id from tourist where email = 'hannah.clarke@example.com'), ${tripId}, 1, 15900, 'Confirmed', 'Paid', 'PAY-TESTFB')`;
  let r = await call('GET', '/api/bookings/AT-TESTFB', null, null, { email: 'hannah.clarke@example.com' });
  assert.equal(r.body.booking.can_score, true); assert.equal(r.body.booking.feedback, null);
  r = await call('GET', '/api/bookings/AT-4182', null, null, { email: 'hannah.clarke@example.com' });
  assert.equal(r.body.booking.can_score, false, 'future trip cannot be scored yet');
  assert.equal((await call('POST', '/api/bookings/AT-4182/feedback', { email: 'hannah.clarke@example.com', score: 5 })).status, 409);
  assert.equal((await call('POST', '/api/bookings/AT-TESTFB/feedback', { email: 'hannah.clarke@example.com', score: 7 })).status, 400);
  assert.equal((await call('POST', '/api/reviews', { email: 'hannah.clarke@example.com', booking_reference: 'AT-TESTFB', rating: 4, text: 'Lovely salt lakes and a kind guide.' })).status, 409, 'review needs a score first');
  r = await call('POST', '/api/bookings/AT-TESTFB/feedback', { email: 'hannah.clarke@example.com', score: 2, comments: 'The jeep was late twice.' });
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.feedback.low, true); assert.match(r.body.feedback.request_reference, /^RQ-/);
  assert.equal(r.body.booking.can_score, false); assert.equal(r.body.booking.feedback.score, 2);
  const lina = await tok('lina.emad@auctours.example');
  r = await call('GET', `/api/staff/queue/${r.body.feedback.request_reference}`, null, lina);
  assert.equal(r.body.request.type, 'Recovery'); assert.equal(r.body.request.priority, 'High'); assert.match(r.body.request.subject, /Low score 2 of 5 after Siwa/);
  assert.match(r.body.request.updates[0].body, /jeep was late/);
  assert.equal((await call('POST', '/api/bookings/AT-TESTFB/feedback', { email: 'hannah.clarke@example.com', score: 4 })).status, 409, 'one score per booking');
  r = await call('POST', '/api/reviews', { email: 'hannah.clarke@example.com', booking_reference: 'AT-TESTFB', rating: 2, text: 'Beautiful place, but we waited for the jeep twice.' });
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.review.author_name, 'Hannah C.');
  assert.equal((await call('POST', '/api/reviews', { email: 'hannah.clarke@example.com', booking_reference: 'AT-TESTFB', rating: 2, text: 'Second review attempt here.' })).status, 409);
  const id = r.body.review.id;
  r = await call('GET', '/api/tours/si');
  assert.ok(r.body.tour.reviews.find((v) => v.id === id), 'review shows on the tour page');
  // Staff: office reads, only the managing director replies.
  r = await call('GET', '/api/staff/reviews', null, lina);
  const row = r.body.reviews.find((v) => v.id === id);
  assert.equal(row.overdue, false); assert.equal(row.booking, 'AT-TESTFB'); assert.equal(row.score, 2); assert.match(row.request_reference, /^RQ-/);
  assert.ok(r.body.reviews.findIndex((v) => v.replied_at) > r.body.reviews.findIndex((v) => !v.replied_at), 'unanswered first');
  assert.equal((await call('POST', `/api/staff/reviews/${id}/reply`, { reply: 'We are sorry, Hannah. The driver has been replaced.' }, lina)).status, 403);
  const hassan = await tok('hassan.omar@auctours.example');
  assert.equal((await call('POST', `/api/staff/reviews/${id}/reply`, { reply: 'ok' }, hassan)).status, 400);
  r = await call('POST', `/api/staff/reviews/${id}/reply`, { reply: 'We are sorry, Hannah. The driver has been replaced and we have written to you.' }, hassan);
  assert.equal(r.status, 200); assert.equal(r.body.review.in_time, true); assert.equal(r.body.review.replied_by, 'Hassan Omar');
  r = await call('GET', '/api/bookings/AT-TESTFB', null, null, { email: 'hannah.clarke@example.com' });
  assert.match(r.body.booking.feedback.review.reply, /driver has been replaced/);
});
