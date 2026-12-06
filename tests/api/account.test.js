// Traveller account tests against the local test database.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token) => handle({ method, path, body, headers: token ? { authorization: 'Bearer ' + token } : {} });

const EMAIL = 'account.tester@example.com';
const PW = 'traveller-pass-1';

test('create an account, sign in, see and change the profile', async () => {
  let r = await call('POST', '/api/account', { name: 'Account Tester', email: EMAIL, password: 'short' });
  assert.equal(r.status, 400); assert.match(r.body.error, /at least 8/);
  r = await call('POST', '/api/account', { name: 'Account Tester', email: EMAIL, password: PW, phone: '+1 555 0100' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.ok(r.body.token.length > 30); assert.equal(r.body.expires_in_hours, 12);
  assert.deepEqual(r.body.tourist, { full_name: 'Account Tester', email: EMAIL, phone: '+1 555 0100' });
  r = await call('POST', '/api/account', { name: 'Account Tester', email: EMAIL.toUpperCase(), password: PW });
  assert.equal(r.status, 409); assert.match(r.body.error, /Sign in instead/);
  assert.equal((await call('POST', '/api/account/login', { email: EMAIL, password: 'wrong-password' })).status, 401);
  r = await call('POST', '/api/account/login', { email: EMAIL, password: PW });
  assert.equal(r.status, 200); const token = r.body.token;
  assert.equal((await call('GET', '/api/account/me')).status, 401);
  assert.equal((await call('GET', '/api/account/me', null, 'made-up-token')).status, 401);
  r = await call('GET', '/api/account/me', null, token);
  assert.equal(r.status, 200); assert.equal(r.body.tourist.full_name, 'Account Tester');
  r = await call('PUT', '/api/account/me', { name: 'Account Tester Jr', email: EMAIL, phone: '+1 555 0100' }, token);
  assert.equal(r.status, 200); assert.equal(r.body.tourist.full_name, 'Account Tester Jr');
  assert.equal((await call('PUT', '/api/account/me', { name: 'Account Tester Jr', email: 'hannah.clarke@example.com' }, token)).status, 409, 'email of another traveller');
  assert.equal((await call('PUT', '/api/account/password', { current_password: 'nope', new_password: 'another-pass-1' }, token)).status, 401);
  assert.equal((await call('PUT', '/api/account/password', { current_password: PW, new_password: 'another-pass-1' }, token)).body.changed, true);
  assert.equal((await call('POST', '/api/account/login', { email: EMAIL, password: 'another-pass-1' })).status, 200);
  await call('PUT', '/api/account/password', { current_password: 'another-pass-1', new_password: PW }, token);
});

test('bookings and messages of the signed-in traveller', async () => {
  const [{ id: trip }] = await sql`insert into trip(tour_id,start_date,end_date,capacity) select id, current_date+45, current_date+47, 4 from tour where code='wb' returning id`;
  const token = (await call('POST', '/api/account/login', { email: EMAIL, password: PW })).body.token;
  let r = await call('GET', '/api/account/bookings', null, token);
  assert.equal(r.status, 200); assert.equal(r.body.bookings.length, 0);
  r = await call('POST', '/api/bookings', { email: EMAIL, trip_id: trip, travellers: ['Account Tester Jr'] });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  assert.equal(r.body.guide, null, 'the guide is shown only from the day before the trip');
  r = await call('GET', '/api/account/bookings', null, token);
  assert.equal(r.body.bookings.length, 1); assert.equal(r.body.bookings[0].reference, ref);
  assert.equal(r.body.bookings[0].status, 'Held'); assert.equal(r.body.bookings[0].tour_code, 'wb'); assert.equal(r.body.bookings[0].total_amount, 9500);
  r = await call('GET', '/api/account/messages', null, token);
  assert.equal(r.status, 200); assert.ok(Array.isArray(r.body.messages)); assert.equal(r.body.messages.length, 0);
  r = await call('POST', `/api/bookings/${ref}/pay`, { email: EMAIL, card_number: '4242 4242 4242 4242' });
  assert.equal(r.status, 200);
  r = await call('GET', '/api/account/messages', null, token);
  assert.equal(r.body.messages.length, 1); assert.equal(r.body.messages[0].reference, ref); assert.ok(r.body.messages[0].subject);
  assert.equal((await call('GET', '/api/account/bookings')).status, 401);
});

test('a guest who booked before can create an account with one of their booking references and sees that booking', async () => {
  // Without proof the email is theirs, the guest's bookings stay closed (account takeover guard).
  let r = await call('POST', '/api/account', { name: 'Julie Dubois', email: 'julie.dubois@example.com', password: PW });
  assert.equal(r.status, 409); assert.equal(r.body.claim, 'booking'); assert.equal(r.body.token, undefined);
  r = await call('POST', '/api/account', { name: 'Julie Dubois', email: 'julie.dubois@example.com', password: PW, booking_reference: 'AT-4182' });
  assert.equal(r.status, 409, 'another guest\'s reference is no proof'); assert.equal(r.body.claim, 'booking');
  r = await call('POST', '/api/account', { name: 'Julie Dubois', email: 'julie.dubois@example.com', password: PW, booking_reference: 'at-4131' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const b = (await call('GET', '/api/account/bookings', null, r.body.token)).body.bookings;
  assert.ok(b.some((x) => x.reference === 'AT-4131'));
});

test('one conversation: write, follow up, staff reply, solved; larger refund is an exception', async () => {
  const token = (await call('POST', '/api/account/login', { email: EMAIL, password: PW })).body.token;
  assert.equal((await call('GET', '/api/account/conversation')).status, 401);
  assert.equal((await call('POST', '/api/account/conversation', { message: 'x' }, token)).status, 400);
  let r = await call('POST', '/api/account/conversation', { message: 'Is there parking at the pick-up point?' }, token);
  assert.equal(r.status, 201); assert.equal(r.body.new_request, true); const ref = r.body.reference;
  r = await call('POST', '/api/account/conversation', { message: 'Also, can I bring a sleeping bag?' }, token);
  assert.equal(r.body.reference, ref); assert.equal(r.body.new_request, false);
  r = await call('GET', '/api/account/conversation', null, token);
  const mine = r.body.items.filter((x) => x.ref === ref);
  assert.deepEqual(mine.map((x) => x.mine ? 'me' : x.auto ? 'receipt' : 'them'), ['me', 'receipt', 'me']);
  assert.equal(r.body.ask, null, 'no "Is this solved?" before a reply');
  const [{ id: sid }] = await sql`select id from staff where email = 'lina.emad@auctours.example'`;
  await sql`insert into request_update(request_id, staff_id, from_guest, body) select id, ${sid}, false, 'Yes, free parking.' from request where reference = ${ref}`;
  await sql`update request set first_response_at = now(), waiting_on = 'Guest' where reference = ${ref}`;
  r = await call('GET', '/api/account/conversation', null, token);
  assert.equal(r.body.ask.reference, ref); assert.ok(r.body.items.some((x) => x.who === 'Lina · AUC Tours'));
  r = await call('POST', '/api/account/conversation', { message: 'My pick-up is late.', topic: 'Problem during my trip' }, token);
  assert.equal(r.body.new_request, true, 'a quick button about something else opens its own request');
  await call('POST', `/api/requests/${ref}/solved`, { email: EMAIL });
  r = await call('GET', '/api/account/conversation', null, token);
  assert.ok(r.body.items.some((x) => x.kind === 'note' && x.text === `Request ${ref} closed`));
  r = await call('POST', '/api/requests', { name: 'Account Tester', email: EMAIL, topic: 'Ask for a larger refund', message: 'I was ill and could not travel.' });
  assert.equal(r.status, 201);
  const [q] = await sql`select type, subject from request where reference = ${r.body.reference}`;
  assert.deepEqual({ ...q }, { type: 'Exception', subject: 'Ask for a larger refund' });
});

test('sign-out ends the session', async () => {
  const token = (await call('POST', '/api/account/login', { email: EMAIL, password: PW })).body.token;
  assert.equal((await call('POST', '/api/account/logout', null, token)).body.signed_out, true);
  assert.equal((await call('GET', '/api/account/me', null, token)).status, 401);
});

test.after(() => sql.end());
