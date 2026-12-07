// Independent UX recheck (6 Dec): the API side of the fixes.
// N-02 cancellation terms per departure from the live settings; N-05 profit only where trip costs are recorded,
// ranking by revenue otherwise; Hassan's monthly tracking (months in the dashboard); N-03 a safety check needs a result;
// N-07/N-05 the weekly summary says which trips have costs; N-21 the Tour design list carries each tour's failing checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
const STAFF = ['hassan.omar@auctours.example', 'lina.emad@auctours.example'];
for (const e of STAFF) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const U = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const plus = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const tourId = async (code) => (await sql`select id from tour where code = ${code}`)[0].id;
const [{ fdays, phours, ppct }] = await sql`select setting_value('full_refund_days')::int as fdays, setting_value('partial_refund_hours')::int as phours, setting_value('partial_refund_percent')::float as ppct`;

test('N-02: each open date carries its cancellation terms, from the live settings', async () => {
  const { tours } = (await call('GET', '/api/tours')).body;
  const deps = tours.flatMap((t) => t.departures);
  assert.ok(deps.length > 0);
  for (const d of deps) {
    const ct = d.cancel_terms;
    assert.equal(ct.full_refund_days, fdays); assert.equal(ct.partial_refund_hours, phours); assert.equal(Number(ct.partial_percent), ppct);
    const free = new Date(ct.free_until), part = new Date(ct.partial_until), now = Date.now();
    // Free cancellation only while the free window is still open; then the partial refund; then nothing.
    assert.equal(ct.refund_percent_now, now <= free ? 100 : now <= part ? ppct : 0, `${d.start_date}`);
    assert.equal(new Date(ct.pickup_at) - free, fdays * 86400000);
    assert.equal(new Date(ct.pickup_at) - part, phours * 3600000);
    assert.match(ct.free_until_day, /^\d{4}-\d{2}-\d{2}$/); assert.match(ct.free_until_time, /^\d{2}:\d{2}$/);
  }
  for (const t of tours) if (t.next_departure) assert.deepEqual(t.next_departure.cancel_terms, t.departures.find((d) => d.trip_id === t.next_departure.trip_id).cancel_terms);
});

test('N-02: a date 3 days away is not free to cancel, one 30 days away is; the tour page agrees with refund_for()', async () => {
  // Pick dates with no White & Black departure yet (the seed already uses some near dates).
  const free = async (offs) => { for (const n of offs) { const d = plus(cairoToday(), n); const [x] = await sql`select 1 from trip where tour_id = ${await tourId('wb')} and start_date = ${d}`; if (!x) return d; } throw new Error('no free date'); };
  const near = await free([3, 4, 5, 6]), far = await free([30, 31, 32, 33]);
  const nearDays = Math.round((Date.parse(near) - Date.parse(cairoToday())) / 864e5);
  const [a] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status) values (${await tourId('wb')}, ${near}, ${plus(near, 2)}, 50, 'Open') returning id`;
  const [b] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status) values (${await tourId('wb')}, ${far}, ${plus(far, 2)}, 50, 'Open') returning id`;
  try {
    const { tour } = (await call('GET', '/api/tours/wb')).body;
    const na = tour.departures.find((d) => d.trip_id === a.id), fa = tour.departures.find((d) => d.trip_id === b.id);
    assert.equal(na.cancel_terms.refund_percent_now, fdays > nearDays ? ppct : 100);
    assert.equal(fa.cancel_terms.refund_percent_now, 100);
    assert.equal(fa.cancel_terms.free_until_day, plus(far, -fdays));
    // A booking on the near date: its terms and the refund rule give the same answer, before and after payment.
    const em = `terms.${U}@example.com`;
    const r = await call('POST', '/api/bookings', { email: em, trip_id: a.id, travellers: ['Terms Guest'], phone: '+20 100 000 0000' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const held = (await call('GET', `/api/bookings/${r.body.reference}`, null, null, { email: em })).body.booking;
    assert.equal(held.cancel_terms.refund_percent_now, na.cancel_terms.refund_percent_now);
    await call('POST', `/api/bookings/${r.body.reference}/pay`, { email: em, card_number: '4242424242424242' });
    const paid = (await call('GET', `/api/bookings/${r.body.reference}`, null, null, { email: em })).body.booking;
    assert.equal(paid.status, 'Confirmed');
    assert.equal(paid.refund_if_cancelled_now, Math.round(paid.total_amount * paid.cancel_terms.refund_percent_now) / 100);
  } finally {
    await sql`delete from booking_traveller where booking_id in (select id from booking where trip_id in (${a.id}, ${b.id}))`.catch(() => {});
    await sql`delete from trip where id in (${a.id}, ${b.id})`.catch(() => {});
  }
});

test('N-05 and monthly tracking: no costs means no profit claim, ranking by revenue, months listed', async () => {
  const md = await tok(STAFF[0]);
  let Y; for (;;) { Y = 1900 + Math.floor(Math.random() * 40); const [x] = await sql`select count(*)::int as n from trip where extract(year from start_date) between ${Y - 1} and ${Y + 1}`; if (!x.n) break; }
  const mk = async (code, start, total) => {
    const [t] = await sql`insert into trip(tour_id, start_date, end_date, capacity, status) values (${await tourId(code)}, ${start}, ${plus(start, 2)}, 10, 'Completed') returning id`;
    const [g] = await sql`insert into tourist(full_name, email) values ('Month Guest', ${`month.${U}.${start}.${code}@example.com`}) returning id`;
    await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference) values (${g.id}, ${t.id}, 2, ${total}, 'Confirmed', 'Paid', ${'PAY-M-' + U + start + code})`;
    return t.id;
  };
  const A = await mk('wb', `${Y}-01-10`, 20000), B = await mk('he', `${Y}-02-14`, 80000);
  const q = { from: `${Y}-01-01`, to: `${Y}-03-31` };
  let r = await call('GET', '/api/staff/dashboard', null, md, q);
  assert.equal(r.status, 200);
  const c = r.body.kpis.current;
  assert.equal(c.costs, 'none'); assert.equal(c.margin, null, 'no 100% margin without costs'); assert.equal(c.departures_costed, 0);
  assert.equal(r.body.ranking.by, 'revenue'); assert.deepEqual([r.body.ranking.best, r.body.ranking.worst], [['he'], ['wb']]);
  assert.ok(r.body.tours.filter((t) => t.departures).every((t) => t.costs === 'none' && t.margin === null));
  assert.deepEqual(r.body.months.map((m) => [m.month, m.departures, m.revenue, m.guests, m.costs]), [[`${Y}-01`, 1, 20000, 2, 'none'], [`${Y}-02`, 1, 80000, 2, 'none'], [`${Y}-03`, 0, 0, 0, null]]);
  assert.deepEqual([r.body.months[0].from, r.body.months[2].to], [`${Y}-01-01`, `${Y}-03-31`]);
  // Part of a month at the range's edges: the month row says which days it covers.
  r = await call('GET', '/api/staff/dashboard', null, md, { from: `${Y}-01-05`, to: `${Y}-02-20` });
  assert.deepEqual(r.body.months.map((m) => [m.from, m.to]), [[`${Y}-01-05`, `${Y}-01-31`], [`${Y}-02-01`, `${Y}-02-20`]]);
  // Costs on one departure only: profit is partly known, and the ranking stays on revenue.
  await sql`insert into trip_preparation(trip_id, item_type, cost) values (${A}, 'Transport', 5000)`;
  r = await call('GET', '/api/staff/dashboard', null, md, q);
  assert.equal(r.body.kpis.current.costs, 'some'); assert.equal(r.body.kpis.current.departures_costed, 1); assert.equal(r.body.ranking.by, 'revenue');
  assert.equal(r.body.months[0].costs, 'all'); assert.equal(r.body.months[0].margin, 75);
  // Costs everywhere: profit is real, and the ranking is by profit.
  await sql`insert into trip_preparation(trip_id, item_type, cost) values (${B}, 'Hotel', 70000)`;
  r = await call('GET', '/api/staff/dashboard', null, md, q);
  assert.equal(r.body.kpis.current.costs, 'all'); assert.equal(r.body.kpis.current.margin, 25); assert.equal(r.body.ranking.by, 'profit');
  assert.deepEqual([r.body.ranking.best, r.body.ranking.worst], [['wb'], ['he']]);
  // Customer care cannot read it.
  assert.equal((await call('GET', '/api/staff/dashboard', null, await tok(STAFF[1]), q)).status, 403);
});

test('N-03: a safety check without a chosen result is refused', async () => {
  const cc = await tok(STAFF[1]);
  const [t] = await sql`select id from trip where status in ('Open', 'Confirmed') and end_date >= current_date order by start_date desc limit 1`;
  for (const status of [undefined, '', 'Maybe']) assert.equal((await call('POST', `/api/staff/departures/${t.id}/safety`, { status, note: '' }, cc)).status, 400);
});

test('N-05/N-07: the weekly summary says which trips have costs recorded', async () => {
  const md = await tok(STAFF[0]);
  const r = await call('GET', '/api/staff/summary', null, md);
  assert.equal(r.status, 200);
  assert.ok(r.body.trips.every((t) => typeof t.costed === 'boolean'));
  for (const t of r.body.trips) { const [x] = await sql`select exists (select 1 from trip_preparation where trip_id = ${t.trip_id} and cost is not null) as e`; assert.equal(t.costed, x.e); }
});

test('N-21: the Tour design list carries each tour\'s failing checks', async () => {
  const cc = await tok(STAFF[1]);
  const r = await call('GET', '/api/staff/design', null, cc);
  assert.equal(r.status, 200);
  assert.ok(r.body.tours.every((t) => Array.isArray(t.fixes)));
  const he = r.body.tours.find((t) => t.code === 'he');
  const [{ n }] = await sql`select count(*)::int as n from tour_inclusion i join tour o on o.id = i.tour_id where o.code = 'he' and i.included`;
  assert.equal(he.fixes.includes('list what is included'), n === 0);
});
