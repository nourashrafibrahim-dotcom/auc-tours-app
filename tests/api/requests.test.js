// Guest requests and the service queue: message us, follow, staff reply, escalate to Approvals, close.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const guest = { name: 'Hannah Clarke', email: 'hannah.clarke@example.com', topic: 'Problem during my trip', message: 'The jeep has not come to the hotel yet.', booking_reference: 'AT-4182' };

test('guest writes, staff replies, guest answers and marks it solved', async () => {
  assert.equal((await call('POST', '/api/requests', { ...guest, topic: 'Nope' })).status, 400, 'topic checked');
  assert.equal((await call('POST', '/api/requests', { ...guest, booking_reference: 'AT-4120' })).status, 400, 'booking must belong to the email');
  let r = await call('POST', '/api/requests', guest);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.match(r.body.reference, /^RQ-\d+$/); assert.equal(r.body.reply_within_minutes, 15);
  const ref = r.body.reference;
  assert.equal((await call('GET', `/api/requests/${ref}`, null, null, { email: 'other@example.com' })).status, 404);
  r = await call('GET', `/api/requests/${ref.toLowerCase()}`, null, null, { email: guest.email });
  assert.equal(r.body.request.status, 'Open'); assert.equal(r.body.request.booking, 'AT-4182'); assert.equal(r.body.request.updates.length, 2);
  assert.match(r.body.request.updates[1].body, new RegExp(`Your reference is ${ref}`), 'BR6: automatic acknowledgement is stored');
  assert.equal((await call('POST', `/api/requests/${ref}/solved`, { email: guest.email })).status, 409, 'cannot close before a reply');

  assert.equal((await call('GET', '/api/staff/queue', null, null)).status, 401, 'the queue needs a staff sign-in');
  const lina = await tok('lina.emad@auctours.example');
  r = await call('GET', '/api/staff/queue', null, lina);
  assert.equal(r.status, 200); const row = r.body.requests.find((x) => x.reference === ref);
  assert.equal(row.type, 'Complaint'); assert.equal(row.priority, 'High', 'BR6: complaints are high priority'); assert.equal(row.needs_first_reply, true); assert.equal(row.overdue, false); assert.equal(row.tour, 'White & Black Desert');
  assert.ok(r.body.requests.findIndex((x) => x.reference === 'RQ-7301') < r.body.requests.findIndex((x) => x.reference === ref), 'oldest waiting first');

  r = await call('GET', `/api/staff/queue/${ref}`, null, lina);
  assert.equal(r.body.request.templates.length, 3); assert.match(r.body.request.templates[0].body, /Hi Hannah/);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'x' }, lina)).status, 400);
  r = await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Checking with the driver now.', internal: true }, lina);
  assert.equal(r.body.request.first_response_at, null, 'an internal note is not a reply');
  r = await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Sorry Hannah, the driver had a flat tyre. New pick-up 7:30.' }, lina);
  assert.equal(r.status, 200); assert.equal(r.body.request.status, 'In Progress'); assert.equal(r.body.request.waiting_on, 'Guest'); assert.equal(r.body.request.owner, 'Lina Emad');
  assert.ok(r.body.request.first_response_at);

  r = await call('GET', `/api/requests/${ref}`, null, null, { email: guest.email });
  assert.equal(r.body.request.updates.length, 3, 'guest does not see the internal note'); assert.equal(r.body.request.updates[2].staff, 'Lina Emad');
  r = await call('POST', `/api/requests/${ref}/reply`, { email: guest.email, message: 'Thanks, he is here.' });
  assert.equal(r.body.request.waiting_on, 'Staff');
  r = await call('POST', `/api/requests/${ref}/solved`, { email: guest.email });
  assert.equal(r.body.request.status, 'Closed');
  assert.equal((await call('POST', `/api/requests/${ref}/reply`, { email: guest.email, message: 'One more thing' })).status, 409);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Glad it worked out.' }, lina)).status, 409, 'closed requests take no replies');
  r = await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Open' }, lina);
  assert.equal(r.body.request.status, 'In Progress');
  r = await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Closed', note: 'solved on the phone' }, lina);
  assert.equal(r.body.request.status, 'Closed'); assert.ok(r.body.request.closed_at);
});

test('staff log a call, escalate it to Approvals, the manager decides', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  assert.equal((await call('POST', '/api/staff/queue', { name: 'Sora Tanaka', email: 'sora.tanaka@example.com', channel: 'App', topic: 'Change my booking', message: 'Move to 17 Dec' }, lina)).status, 400, 'staff log only outside channels');
  let r = await call('POST', '/api/staff/queue', { name: 'Sora Tanaka', email: 'sora.tanaka@example.com', channel: 'Phone', topic: 'Change my booking', message: 'Wants to move to 17 Dec.', priority: 'High' }, lina);
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  r = await call('GET', `/api/staff/queue/${ref}`, null, lina);
  assert.equal(r.body.request.status, 'In Progress', 'a logged call already has its first response'); assert.equal(r.body.request.priority, 'High'); assert.equal(r.body.request.owner, 'Lina Emad');
  r = await call('POST', `/api/staff/queue/${ref}/assign`, { staff_id: null }, lina); assert.equal(r.body.request.owner, null);
  r = await call('POST', `/api/staff/queue/${ref}/assign`, { staff_id: 'me' }, hassan); assert.equal(r.body.request.owner, 'Hassan Omar');
  assert.equal((await call('POST', `/api/staff/queue/${ref}/escalate`, { kind: 'Exception', reason: 'Booked by mistake, asked within the hour', proposal: 'Full refund' }, lina)).status, 400, 'amount needed');
  r = await call('POST', `/api/staff/queue/${ref}/escalate`, { kind: 'Exception', amount: 9500, reason: 'Booked by mistake, asked within the hour', proposal: 'Full refund outside the terms' }, lina);
  assert.equal(r.status, 200); assert.equal(r.body.request.approval_status, 'Waiting'); assert.equal(r.body.request.status, 'Escalated');
  assert.equal((await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Closed' }, lina)).status, 409, 'not before the decision');
  assert.equal((await call('POST', `/api/requests/${ref}/solved`, { email: 'sora.tanaka@example.com' })).status, 409, 'the guest cannot close it before the decision either');
  r = await call('GET', '/api/staff/approvals', null, hassan);
  const a = r.body.approvals.find((x) => x.reference === ref); assert.ok(a, 'escalation shows in Approvals'); assert.equal(a.amount, 9500);
  r = await call('POST', `/api/staff/approvals/${a.id}`, { decision: 'Approved', note: 'Once only' }, hassan);
  assert.equal(r.status, 200);
  r = await call('GET', `/api/staff/queue/${ref}`, null, lina);
  assert.equal(r.body.request.status, 'In Progress'); assert.equal(r.body.request.waiting_on, 'Staff');
  assert.match(r.body.request.updates.at(-1).body, /Approved by Hassan Omar: Once only/);
  r = await call('GET', `/api/requests/${ref}`, null, null, { email: 'sora.tanaka@example.com' });
  assert.equal(r.body.request.updates.length, 1, 'guest sees only the logged call, not the internal notes');
});
