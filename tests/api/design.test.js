// Tour design: managing director creates, edits and publishes tours.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token) => handle({ method, path, body, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
await sql`select set_staff_password('hassan.omar@auctours.example', ${PW})`;
await sql`select set_staff_password('lina.emad@auctours.example', ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

const draft = { name: 'Fayoum Lakes, 1 night', short_name: 'Fayoum Lakes', tour_type: 'Safari', destination: 'Fayoum',
  duration_days: 2, price_per_person: 4800, max_capacity: 12, min_travellers: 4 };

test('create, check, edit and publish a tour', async () => {
  const md = await tok('hassan.omar@auctours.example'), cc = await tok('lina.emad@auctours.example');
  assert.equal((await call('POST', '/api/staff/design', draft, cc)).status, 403, 'customer care cannot create');
  assert.equal((await call('POST', '/api/staff/design', { ...draft, min_travellers: 20 }, md)).status, 400, 'min above group');
  let r = await call('POST', '/api/staff/design', draft, md);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const code = r.body.tour.code;
  assert.equal(code, 'fayoum-lakes'); assert.equal(r.body.tour.published, false);
  assert.equal((await call('POST', '/api/staff/design', draft, md)).body.tour.code, 'fayoum-lakes-2', 'codes stay unique');
  await sql`delete from tour where code = 'fayoum-lakes-2'`; // a second tour with the same name could never be published
  assert.equal((await call('GET', `/api/tours/${code}`)).status, 404, 'drafts are hidden from travellers');
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md);
  assert.equal(r.status, 400); assert.match(r.body.error, /^Before publishing, fix \d+ things: write a summary, .*fill in where it starts and list what is included\.$/);
  r = await call('PUT', `/api/staff/design/${code}`, { ...draft, summary: 'Lakes and desert near Cairo.', pickup_note: 'Hotel pick-up in Cairo, 8:00', pickup_time: '08:00',
    itinerary: [{ day_label: 'Day 1', title: 'Wadi El Rayan', detail: 'Waterfalls' }, { day_label: 'Day 2', title: 'Back to Cairo' }],
    included: ['Guide', '', 'Camp'], not_included: ['Tips'] }, md);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.tour.itinerary.length, 2); assert.deepEqual([...r.body.tour.included], ['Guide', 'Camp']);
  assert.equal((await call('PUT', `/api/staff/design/${code}`, { ...draft, itinerary: [{ title: 'Wadi El Rayan' }] }, md)).status, 400, 'row needs a day');
  r = await call('POST', `/api/staff/design/${code}/publish`, {}, md);
  assert.equal(r.status, 200); assert.equal(r.body.tour.published, true);
  const pub = (await call('GET', `/api/tours/${code}`)).body.tour;
  assert.equal(pub.destination, 'Fayoum'); assert.equal(pub.price_per_person, 4800);
  assert.ok((await call('GET', '/api/staff/tours', null, md)).body.tours.some((t) => t.code === code), 'can now get departures');
  assert.equal((await call('PUT', `/api/staff/design/${code}`, { ...draft, summary: '' }, md)).status, 400, 'published tour keeps its summary');
  r = await call('POST', `/api/staff/design/${code}/publish`, { published: false }, md);
  assert.equal(r.body.tour.published, false);
  assert.equal((await call('GET', `/api/tours/${code}`)).status, 404);
  r = await call('GET', '/api/staff/design', null, cc);
  assert.equal(r.status, 200); assert.ok(r.body.tours.length >= 4); assert.ok(r.body.destinations.includes('Fayoum'));
});

test('editing an existing tour changes what travellers see', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const t = (await call('GET', '/api/staff/design/si', null, md)).body.tour;
  const r = await call('PUT', '/api/staff/design/si', { ...t, price_per_person: 16500 }, md);
  assert.equal(r.status, 200);
  assert.equal((await call('GET', '/api/tours/si')).body.tour.price_per_person, 16500);
  await call('PUT', '/api/staff/design/si', t, md);
});

test('an itinerary stop a guide has ticked keeps its row and cannot be removed', async () => {
  const md = await tok('hassan.omar@auctours.example');
  const t = (await call('GET', '/api/staff/design/si', null, md)).body.tour;
  const [day] = await sql`select d.id from tour_itinerary_day d join tour o on o.id = d.tour_id where o.code = 'si' order by d.sort_order desc limit 1`;
  const [trip] = await sql`select t.id from trip t join tour o on o.id = t.tour_id where o.code = 'si' order by t.start_date limit 1`;
  await sql`insert into trip_milestone(trip_id, itinerary_day_id, milestone, done) values (${trip.id}, ${day.id}, 'test tick', true)`;
  try {
    let r = await call('PUT', '/api/staff/design/si', { ...t, itinerary: t.itinerary.map((d, i) => i === t.itinerary.length - 1 ? { ...d, title: d.title + ' (reworded)' } : d) }, md);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok((await sql`select 1 from tour_itinerary_day where id = ${day.id}`).length, 'the ticked stop keeps its id');
    r = await call('PUT', '/api/staff/design/si', { ...t, itinerary: t.itinerary.slice(0, -1) }, md);
    assert.equal(r.status, 409); assert.match(r.body.error, /already been marked/);
    r = await call('PUT', '/api/staff/design/si', t, md); assert.equal(r.status, 200);
  } finally { await sql`delete from trip_milestone where milestone = 'test tick'`; }
});

test.after(() => sql.end());
