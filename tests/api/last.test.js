// Last prototype gaps: review hints data, "Plan cover" from the weekly summary, Admin "Save all",
// guide speciality on Tour design cards, and moving a request to the health team (UC10 3a, BR8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
process.env.HEALTH_KEY ||= randomBytes(32).toString('base64'); // throwaway key for the test database
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example', 'salma.nabil@auctours.example', 'karim.mansour@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const uniq = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

test('reviews carry what the hints need: reply time, low score line, hours left, the linked case and the tour type', async () => {
  const lina = await tok('lina.emad@auctours.example');
  assert.equal((await call('GET', '/api/staff/reviews')).status, 401);
  const r = await call('GET', '/api/staff/reviews', null, lina);
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.reply_hours, 'number'); assert.equal(typeof r.body.low_score, 'number');
  const open = r.body.reviews.filter((v) => !v.replied_at);
  assert.ok(open.length >= 1);
  for (const v of open) { assert.ok(Number.isInteger(v.hours_left) && v.hours_left >= 0); assert.ok(['Safari', 'Health'].includes(v.tour_type)); }
  // The seeded 2-of-5 review of the Safaga trip links its recovery case, with the case's state.
  const low = r.body.reviews.find((v) => v.rating === 2 && v.request_reference);
  assert.ok(low, 'a low review linked to its case');
  assert.ok(['Open', 'In Progress', 'Escalated', 'Closed'].includes(low.request_status));
  assert.ok(['Waiting', 'Approved', 'Declined', 'Not needed'].includes(low.request_approval));
});

test('plan cover: managing director only, one plan per two hours per week, customer care see it in the queue', async () => {
  const hassan = await tok('hassan.omar@auctours.example'), lina = await tok('lina.emad@auctours.example');
  await sql`delete from cover_plan where from_hour = 4`;
  assert.equal((await call('POST', '/api/staff/summary/cover', { from_hour: 4 }, lina)).status, 403);
  assert.equal((await call('POST', '/api/staff/summary/cover', { from_hour: 5 }, hassan)).status, 400, 'two-hour slots start on an even hour');
  assert.equal((await call('POST', '/api/staff/summary/cover', { from_hour: 24 }, hassan)).status, 400);
  assert.equal((await call('POST', '/api/staff/summary/cover', { from_hour: 4, note: 'x'.repeat(401) }, hassan)).status, 400);
  let r = await call('POST', '/api/staff/summary/cover', { from_hour: 4, note: `Lina and Nadia share it ${uniq}` }, hassan);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.plan.from_hour, 4); assert.equal(r.body.plan.to_hour, 6); assert.equal(r.body.plan.created_by, 'Hassan Omar');
  const id = r.body.plan.id;
  r = await call('POST', '/api/staff/summary/cover', { from_hour: 4 }, hassan);
  assert.equal(r.status, 409); assert.match(r.body.error, /04:00 to 06:00 is already planned/);
  // Customer care: in the queue and on its own route.
  r = await call('GET', '/api/staff/queue', null, lina);
  assert.ok(r.body.cover.plans.some((c) => c.id === id && c.note.includes(uniq)));
  r = await call('GET', '/api/staff/cover', null, lina);
  assert.equal(r.status, 200); assert.ok(r.body.plans.some((c) => c.id === id));
  assert.equal((await call('GET', '/api/staff/cover')).status, 401);
  // The weekly summary shows this week's plans, whichever week is open.
  r = await call('GET', '/api/staff/summary', null, hassan, { week: '2026-11-02' });
  assert.ok(r.body.cover.plans.some((c) => c.id === id)); assert.ok(r.body.cover.week >= r.body.week.from);
  assert.equal((await call('DELETE', `/api/staff/summary/cover/${id}`, null, lina)).status, 403);
  assert.equal((await call('DELETE', `/api/staff/summary/cover/${id}`, null, hassan)).status, 200);
  assert.equal((await call('DELETE', `/api/staff/summary/cover/${id}`, null, hassan)).status, 404);
  assert.equal((await call('DELETE', '/api/staff/summary/cover/not-an-id', null, hassan)).status, 404);
});

test('Admin "Save all": several settings at once, all or nothing, the refund pair checked together', async () => {
  const hassan = await tok('hassan.omar@auctours.example'), lina = await tok('lina.emad@auctours.example');
  const [cur] = await sql`select setting_value('target_fill_percent')::float as fill, setting_value('full_refund_days')::float as days, setting_value('partial_refund_hours')::float as hours`;
  assert.equal((await call('PUT', '/api/staff/settings', { values: { target_fill_percent: 70 } }, lina)).status, 403);
  assert.equal((await call('PUT', '/api/staff/settings', { values: {} }, hassan)).status, 400);
  assert.equal((await call('PUT', '/api/staff/settings', { values: { no_such_rule: 1 } }, hassan)).status, 404);
  let r = await call('PUT', '/api/staff/settings', { values: { target_fill_percent: 70, partial_refund_percent: 120 } }, hassan);
  assert.equal(r.status, 400); assert.equal(r.body.field, 'partial_refund_percent');
  const [after] = await sql`select setting_value('target_fill_percent')::float as fill`;
  assert.equal(after.fill, cur.fill, 'nothing saved when one value is wrong');
  r = await call('PUT', '/api/staff/settings', { values: { partial_refund_hours: cur.days * 24 + 1 } }, hassan);
  assert.equal(r.status, 400); assert.equal(r.body.field, 'partial_refund_hours');
  r = await call('PUT', '/api/staff/settings', { values: { target_fill_percent: '' } }, hassan);
  assert.equal(r.status, 400); assert.equal(r.body.field, 'target_fill_percent');
  // The same values again: accepted, nothing changes.
  r = await call('PUT', '/api/staff/settings', { values: { full_refund_days: cur.days, partial_refund_hours: cur.hours } }, hassan);
  assert.equal(r.status, 200); assert.equal(r.body.saved, 0);
  const target = cur.fill === 71 ? 72 : 71;
  r = await call('PUT', '/api/staff/settings', { values: { target_fill_percent: target } }, hassan);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.saved, 1); assert.equal(r.body.settings[0].value, target);
  await call('PUT', '/api/staff/settings', { values: { target_fill_percent: cur.fill } }, hassan);
});

test('Tour design cards list the guides who know the destination, with their languages', async () => {
  const lina = await tok('lina.emad@auctours.example');
  const r = await call('GET', '/api/staff/design', null, lina);
  assert.equal(r.status, 200);
  for (const t of r.body.tours) assert.ok(Array.isArray(t.guides));
  const withGuide = r.body.tours.find((t) => t.guides.length);
  assert.ok(withGuide, 'a seeded tour has a guide');
  assert.ok(withGuide.guides.every((g) => typeof g.name === 'string' && 'languages' in g));
  const [x] = await sql`select count(*)::int as n from staff g join guide_destination gd on gd.staff_id = g.id join tour o on o.destination_id = gd.destination_id
    where o.code = ${withGuide.code} and g.role = 'Guide' and g.is_active`;
  assert.equal(withGuide.guides.length, x.n);
});

test('move a request to the health team: text sealed for the health team, guest asked to use the health form, request closed for good', async () => {
  const lina = await tok('lina.emad@auctours.example'), salma = await tok('salma.nabil@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  const mail = `move.health.${uniq}@example.com`, words = `My heart condition flares in the heat ${uniq}, can I travel?`;
  let r = await call('POST', '/api/account', { name: 'Rania Fouad', email: mail, password: 'a-long-password-1' });
  assert.equal(r.status, 201, JSON.stringify(r.body)); const guest = r.body.token;
  r = await call('POST', '/api/account/conversation', { message: words, topic: 'Something else' }, guest);
  assert.equal(r.status, 201, JSON.stringify(r.body)); const ref = r.body.reference;
  await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Thanks, we are looking into it.', internal: false }, lina);

  assert.equal((await call('POST', `/api/staff/queue/${ref}/move-to-health`)).status, 401);
  const guideTok = await tok('karim.mansour@auctours.example');
  assert.equal((await call('POST', `/api/staff/queue/${ref}/move-to-health`, null, guideTok)).status, 403, 'guides cannot');
  r = await call('POST', `/api/staff/queue/${ref}/move-to-health`, null, lina);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const q = r.body.request;
  assert.equal(q.status, 'Closed'); assert.ok(q.moved_to_health_at); assert.equal(q.moved_to_health_by, 'Lina Emad');
  // Office staff (no health access) see placeholders only, never the words.
  assert.ok(!JSON.stringify(q).includes('heart condition'), 'no health text for office staff');
  assert.ok(q.updates.some((u) => u.hidden && /moved to the health team/i.test(u.body)));
  assert.ok(q.updates.some((u) => u.internal && u.body.startsWith('Moved to the health team by Lina Emad')));
  const reply = q.updates.find((u) => u.link);
  assert.ok(reply && !reply.internal && reply.link.startsWith('#/health?'));
  const link = new URLSearchParams(reply.link.split('?')[1]);
  assert.equal(link.get('name'), 'Rania Fouad'); assert.equal(link.get('email'), mail);
  // Nothing readable in the database either.
  const [db] = await sql`select count(*) filter (where u.body like '%heart condition%')::int as plain, count(*) filter (where u.body_sealed is not null)::int as sealed
    from request_update u join request x on x.id = u.request_id where x.reference = ${ref}`;
  assert.equal(db.plain, 0); assert.ok(db.sealed >= 2, 'the guest message and our earlier reply are sealed');
  // The queue list and approvals show no text; the database browser shows the sealed column as encrypted.
  r = await call('GET', '/api/staff/queue', null, lina);
  const row = r.body.requests.find((x) => x.reference === ref);
  assert.ok(row && !String(row.last_message).includes('heart'));
  // The health team reads it, marked as health-team only.
  r = await call('GET', `/api/staff/queue/${ref}`, null, salma);
  assert.equal(r.status, 403, 'Salma is on the health team but not office staff');
  r = await call('GET', '/api/staff/health', null, salma);
  const mv = r.body.moved.find((m) => m.reference === ref);
  assert.ok(mv && mv.messages.some((u) => u.text === words) && mv.asked_since === null && mv.moved_by === 'Lina Emad');
  assert.equal((await call('GET', '/api/staff/health', null, lina)).status, 403);
  await sql`update staff set health_access = true where email = 'lina.emad@auctours.example'`;
  try {
    r = await call('GET', `/api/staff/queue/${ref}`, null, lina);
    assert.ok(r.body.request.updates.some((u) => u.health_text === words));
  } finally { await sql`update staff set health_access = false where email = 'lina.emad@auctours.example'`; }
  // The guest still reads their own words and gets the reply with the health form button.
  r = await call('GET', '/api/account/conversation', null, guest);
  assert.ok(r.body.items.some((x) => x.mine && x.text === words));
  const ask = r.body.items.find((x) => x.link && x.link.href.startsWith('#/health?'));
  assert.ok(ask && ask.link.label === 'Ask the health team');
  r = await call('GET', `/api/requests/${ref}`, null, null, { email: mail });
  assert.ok(r.body.request.updates.some((u) => u.from_guest && u.body === words));
  assert.ok(r.body.request.updates.some((u) => u.link && u.link.startsWith('#/health')));
  assert.ok(!('body_sealed' in r.body.request.updates[0]));
  // Closed for good: no reopening, no Approvals, no second move. Notes can still be added.
  assert.equal((await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Open' }, lina)).status, 409);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/status`, { status: 'Waiting' }, lina)).status, 409);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/escalate`, { kind: 'Recovery', proposal: 'A voucher', reason: 'Long wait for an answer' }, lina)).status, 409);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/move-to-health`, null, lina)).status, 409);
  assert.equal((await call('POST', `/api/requests/${ref}/reply`, { email: mail, message: 'One more thing' })).status, 409);
  assert.equal((await call('POST', `/api/staff/queue/${ref}/reply`, { message: 'Checked with the health team', internal: true }, lina)).status, 200);
  // The guest's copy of their data includes their own words.
  r = await call('GET', '/api/account/export', null, guest);
  assert.ok(JSON.stringify(r.body.requests).includes(uniq));
  r = await call('POST', '/api/health-questions', { topic: 'Something else', question: 'My heart condition and the desert heat: is it safe?', name: 'Rania Fouad', email: mail, consent: true });
  assert.equal(r.status, 201);
  r = await call('GET', '/api/staff/health', null, salma);
  assert.match(r.body.moved.find((m) => m.reference === ref).asked_since, /^HQ-/);
  // A request waiting for the managing director is not moved until it is decided.
  r = await call('POST', '/api/account/conversation', { message: `Second question ${uniq}`, topic: 'Complaint' }, guest);
  const ref2 = r.body.reference;
  assert.equal((await call('POST', `/api/staff/queue/${ref2}/escalate`, { kind: 'Exception', amount: 100, proposal: 'Small refund', reason: 'Goodwill for the wait' }, lina)).status, 200);
  assert.equal((await call('POST', `/api/staff/queue/${ref2}/move-to-health`, null, hassan)).status, 409);
  assert.equal((await call('POST', '/api/staff/queue/RQ-0/move-to-health', null, lina)).status, 404);
});

test('move to the health team refuses before changing anything when the health key is missing', async () => {
  const lina = await tok('lina.emad@auctours.example');
  const r0 = await call('POST', '/api/requests', { name: 'Omar Fathy', email: `nokey.${uniq}@example.com`, topic: 'Something else', message: 'A question about my knees on the jeep.' });
  const ref = r0.body.reference;
  const key = process.env.HEALTH_KEY; process.env.HEALTH_KEY = '';
  try { assert.equal((await call('POST', `/api/staff/queue/${ref}/move-to-health`, null, lina)).status, 503); }
  finally { process.env.HEALTH_KEY = key; }
  const [x] = await sql`select moved_to_health_at, status from request where reference = ${ref}`;
  assert.equal(x.moved_to_health_at, null); assert.notEqual(x.status, 'Closed');
  const [u] = await sql`select count(*)::int as n from request_update u join request r on r.id = u.request_id where r.reference = ${ref} and u.body_sealed is not null`;
  assert.equal(u.n, 0);
});
