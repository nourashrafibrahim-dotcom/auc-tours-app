// Business dashboard (managing director's home page): money kept, profit, guests, fill, scores and cancellations,
// per tour and by week, against the previous period of the same length; departures at risk in the next 30 days.
// The figures are checked twice: against numbers worked out by hand and against plain SQL over the same rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
const STAFF = ['hassan.omar@auctours.example', 'lina.emad@auctours.example', 'karim.mansour@auctours.example', 'reviewer@auctours.example'];
for (const e of STAFF) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const U = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// A quiet year far back that no other test uses, so the figures are ours alone.
let Y;
for (;;) { Y = 1950 + Math.floor(Math.random() * 60); const [x] = await sql`select count(*)::int as n from trip where extract(year from start_date) between ${Y - 1} and ${Y + 1}`; if (!x.n) break; }
const D = (md) => `${Y}-${md}`;
// The range: 14 days from the first Monday of March; the previous range is the 14 days before it.
const firstMonday = (() => { const d = new Date(Date.UTC(Y, 2, 1)); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
const plus = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const FROM = firstMonday, TO = plus(FROM, 13);

const tourId = async (code) => (await sql`select id from tour where code = ${code}`)[0].id;
const trip = async (code, start, capacity, status, reason = null) => (await sql`insert into trip(tour_id, start_date, end_date, capacity, status, reason_code)
  values (${await tourId(code)}, ${start}, ${plus(start, 2)}, ${capacity}, ${status}, ${reason}) returning id`)[0].id;
let n = 0;
const booking = async (tripId, people, total, status, pay, refund = 0, score = null) => {
  const email = `dash.${U}.${++n}@example.com`;
  const [t] = await sql`insert into tourist(full_name, email) values (${'Dash Guest ' + n}, ${email}) returning id`;
  const [b] = await sql`insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, refund_amount, payment_reference)
    values (${t.id}, ${tripId}, ${people}, ${total}, ${status}, ${pay}, ${refund}, ${'PAY-DASH-' + U + n}) returning id`;
  if (score) await sql`insert into feedback(booking_id, score) values (${b.id}, ${score})`;
  return b.id;
};
const cost = (tripId, item, amount) => sql`insert into trip_preparation(trip_id, item_type, cost) values (${tripId}, ${item}, ${amount})`;

// White & Black (Safari), 10 seats: 2 guests paid, 1 cancelled with half refunded, 1 more guest, 3 held unpaid (not counted).
const A = await trip('wb', plus(FROM, 1), 10, 'Completed');
await booking(A, 2, 19000, 'Confirmed', 'Paid', 0, 4);
await booking(A, 1, 9500, 'Cancelled', 'Part refunded', 4750);
await booking(A, 1, 9500, 'Confirmed', 'Paid', 0, 5);
await booking(A, 3, 28500, 'Held', 'Unpaid');
await cost(A, 'Transport', 5000); await cost(A, 'Meals', 2500.5);
// Safaga (Health), 8 seats: 2 guests, one score of 2, 30,000 of costs.
const B = await trip('he', plus(FROM, 8), 8, 'Completed');
await booking(B, 2, 84000, 'Confirmed', 'Paid', 0, 2);
await cost(B, 'Hotel', 30000);
// Siwa (Safari): cancelled for too few guests, the one booking refunded in full.
const C = await trip('si', plus(FROM, 10), 12, 'Cancelled', 'Too few guests');
await booking(C, 1, 12000, 'Cancelled', 'Refunded', 12000);
// The previous range: one White & Black departure, 4 guests, score 3, 10,000 of costs.
const P = await trip('wb', plus(FROM, -5), 10, 'Completed');
await booking(P, 4, 38000, 'Confirmed', 'Paid', 0, 3);
await cost(P, 'Transport', 10000);

test('only the managing director opens the dashboard', async () => {
  const [md, cc, guide, reviewer] = await Promise.all(STAFF.map(tok));
  assert.equal((await call('GET', '/api/staff/dashboard')).status, 401);
  assert.equal((await call('GET', '/api/staff/dashboard', null, cc)).status, 403, 'customer care');
  assert.equal((await call('GET', '/api/staff/dashboard', null, guide)).status, 403, 'guide');
  assert.equal(reviewer, undefined, 'the reviewer cannot sign in at all since 6 Dec');
  assert.equal((await call('GET', '/api/staff/dashboard', null, md)).status, 200);
});

test('dates and tour type are checked', async () => {
  const md = await tok(STAFF[0]);
  for (const q of [{ from: `${Y}-02-30`, to: TO }, { from: FROM, to: 'tomorrow' }, { from: '2026-1-5', to: '2026-02-01' }, { from: TO, to: FROM }, { from: '2020-01-01', to: '2026-01-01' }, { from: FROM, to: TO, type: 'Cruise' }]) {
    const r = await call('GET', '/api/staff/dashboard', null, md, q);
    assert.equal(r.status, 400, JSON.stringify(q)); assert.ok(r.body.error);
  }
  // No dates: the last 90 days to today (Cairo), against the 90 days before.
  const r = await call('GET', '/api/staff/dashboard', null, md);
  const [{ today }] = await sql`select (now() at time zone 'Africa/Cairo')::date::text as today`;
  assert.equal(r.body.range.to, today); assert.equal(r.body.range.days, 90); assert.equal(r.body.range.from, plus(today, -89));
  assert.equal(r.body.previous.to, plus(today, -90)); assert.equal(r.body.previous.from, plus(today, -179));
});

test('the figures add up, by hand and by SQL', async () => {
  const md = await tok(STAFF[0]);
  const r = await call('GET', '/api/staff/dashboard', null, md, { from: FROM, to: TO });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.previous, { from: plus(FROM, -14), to: plus(FROM, -1) });
  const c = r.body.kpis.current, p = r.body.kpis.previous;
  // By hand. Revenue kept: 19,000 + (9,500 - 4,750) + 9,500 on White & Black, 84,000 on Safaga, 12,000 - 12,000 on Siwa.
  assert.equal(c.revenue, 117250); assert.equal(c.cost, 37500.5); assert.equal(c.profit, 79749.5); assert.equal(c.margin, 68);
  assert.equal(c.departures, 2); assert.equal(c.departures_cancelled, 1);
  assert.equal(c.guests, 5, '3 on White & Black, 2 on Safaga; held and cancelled bookings do not count');
  assert.equal(c.bookings, 5); assert.equal(c.cancelled, 2); assert.equal(c.cancel_rate, 40);
  assert.equal(c.fill, 28, 'average of 3 of 10 and 2 of 8 seats');
  assert.equal(c.score, 3.7); assert.equal(c.scores, 3);
  assert.deepEqual({ revenue: p.revenue, cost: p.cost, profit: p.profit, guests: p.guests, fill: p.fill, score: p.score, bookings: p.bookings, cancel_rate: p.cancel_rate },
    { revenue: 38000, cost: 10000, profit: 28000, guests: 4, fill: 40, score: 3, bookings: 1, cancel_rate: 0 });
  // Per tour.
  const by = Object.fromEntries(r.body.tours.map((t) => [t.code, t]));
  assert.deepEqual([by.wb.departures, by.wb.guests, by.wb.fill, by.wb.revenue, by.wb.cost, by.wb.profit, by.wb.margin, by.wb.score, by.wb.scores, by.wb.cancelled], [1, 3, 30, 33250, 7500.5, 25749.5, 77, 4.5, 2, 1]);
  assert.deepEqual([by.he.departures, by.he.guests, by.he.fill, by.he.revenue, by.he.cost, by.he.profit, by.he.margin, by.he.score, by.he.scores, by.he.cancelled], [1, 2, 25, 84000, 30000, 54000, 64, 2, 1, 0]);
  assert.deepEqual([by.si.departures, by.si.departures_cancelled, by.si.revenue, by.si.profit, by.si.cancelled, by.si.fill], [0, 1, 0, 0, 1, null]);
  assert.deepEqual(r.body.ranking, { by: 'profit', best: ['he'], worst: ['si'] }); // every departure that ran has its costs
  // By week (Monday weeks): White & Black in the first, Safaga and Siwa in the second.
  assert.deepEqual(r.body.series.map((w) => [w.week, w.revenue, w.profit, w.guests, w.fill, w.departures_cancelled]), [[FROM, 33250, 25749.5, 3, 30, 0], [plus(FROM, 7), 84000, 54000, 2, 25, 1]]);
  // By month: the fill per month for the trend's tooltip and table.
  assert.deepEqual(r.body.months.map((m) => [m.month, m.fill, m.guests]), [[FROM.slice(0, 7), 28, 5]]);

  // The same figures straight from the tables.
  const [q] = await sql`
    with t as (select t.* from trip t where t.start_date between ${FROM} and ${TO})
    select (select sum(b.total_amount - b.refund_amount) from booking b join t on t.id = b.trip_id where b.status in ('Confirmed', 'Cancelled') and b.payment_status <> 'Unpaid')::float as revenue,
           (select sum(p.cost) from trip_preparation p join t on t.id = p.trip_id)::float as cost,
           (select sum(b.num_travellers) from booking b join t on t.id = b.trip_id where b.status = 'Confirmed' and t.status <> 'Cancelled')::int as guests,
           (select count(*) from booking b join t on t.id = b.trip_id where b.status in ('Confirmed', 'Cancelled') and b.payment_status <> 'Unpaid')::int as bookings,
           (select count(*) from booking b join t on t.id = b.trip_id where b.status = 'Cancelled' and b.payment_status <> 'Unpaid')::int as cancelled,
           (select round(avg(f.score), 1) from feedback f join booking b on b.id = f.booking_id join t on t.id = b.trip_id)::float as score,
           (select round(100 * avg(x.g::numeric / x.capacity)) from (select t.capacity, coalesce((select sum(num_travellers) from booking b where b.trip_id = t.id and b.status = 'Confirmed'), 0) as g from t where t.status <> 'Cancelled') x)::int as fill`;
  assert.deepEqual({ revenue: c.revenue, cost: c.cost, guests: c.guests, bookings: c.bookings, cancelled: c.cancelled, score: c.score, fill: c.fill },
    { revenue: q.revenue, cost: q.cost, guests: q.guests, bookings: q.bookings, cancelled: q.cancelled, score: q.score, fill: q.fill });
  assert.equal(c.profit, q.revenue - q.cost);

  // Tour type narrows everything.
  const s = await call('GET', '/api/staff/dashboard', null, md, { from: FROM, to: TO, type: 'Safari' });
  assert.equal(s.status, 200); assert.equal(s.body.type, 'Safari');
  assert.equal(s.body.kpis.current.revenue, 33250); assert.equal(s.body.kpis.current.guests, 3);
  assert.ok(s.body.tours.every((t) => t.tour_type === 'Safari')); assert.ok(!s.body.tours.find((t) => t.code === 'he'));
  // A range with nothing in it.
  const e = await call('GET', '/api/staff/dashboard', null, md, { from: D('07-01'), to: D('07-31') });
  assert.equal(e.body.kpis.current.departures, 0); assert.equal(e.body.kpis.current.revenue, 0); assert.equal(e.body.kpis.current.fill, null); assert.equal(e.body.kpis.current.score, null);
  assert.ok(e.body.series.every((w) => w.revenue === 0)); assert.deepEqual([e.body.ranking.best, e.body.ranking.worst], [[], []]);
});

test('departures at risk: below the minimum and starting within 30 days', async () => {
  const md = await tok(STAFF[0]);
  const [{ d }] = await sql`select ((now() at time zone 'Africa/Cairo')::date + 25)::text as d`;
  const R = await trip('wb', d, 10, 'Open');
  await booking(R, 1, 9500, 'Confirmed', 'Paid');
  const r = await call('GET', '/api/staff/dashboard', null, md);
  const mine = r.body.at_risk.trips.find((t) => t.trip_id === R);
  assert.ok(mine, 'listed');
  const [{ min }] = await sql`select min_travellers as min from tour where code = 'wb'`;
  assert.equal(mine.booked, 1); assert.equal(mine.short_by, min - 1); assert.equal(mine.decide_now, false); assert.equal(mine.state, 'Waiting for check date');
  assert.ok(r.body.at_risk.trips.every((t) => t.start_date <= r.body.at_risk.to && t.booked < t.min_travellers));
  // "Needs you now" is not narrowed by the filters: a Safari departure at risk still shows with Health chosen.
  const h = await call('GET', '/api/staff/dashboard', null, md, { type: 'Health' });
  assert.ok(h.body.at_risk.trips.find((t) => t.trip_id === R), 'not narrowed by the tour type');
  const old = await call('GET', '/api/staff/dashboard', null, md, { from: FROM, to: TO });
  assert.ok(old.body.at_risk.trips.find((t) => t.trip_id === R), 'not narrowed by the date range');
  // Those to decide now come first, then by start date.
  const order = r.body.at_risk.trips.map((t) => [t.decide_now ? 0 : 1, t.start_date].join(' '));
  assert.deepEqual(order, [...order].sort());
  // Once the minimum is met it is no longer at risk.
  await booking(R, min - 1, 9500 * (min - 1), 'Confirmed', 'Paid');
  const r2 = await call('GET', '/api/staff/dashboard', null, md);
  assert.ok(!r2.body.at_risk.trips.find((t) => t.trip_id === R));
  // Leave the shared database as it was for the other tests.
  await sql`update booking set status = 'Cancelled' where trip_id = ${R}`; await sql`update trip set status = 'Cancelled', reason_code = 'Other' where id = ${R}`;
});

test('needs you now: approvals waiting, reviews to answer and the unread weekly summary, as in the side menu', async () => {
  const md = await tok(STAFF[0]);
  const [r, b] = await Promise.all([call('GET', '/api/staff/dashboard', null, md), call('GET', '/api/staff/badges', null, md)]);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.needs).sort(), ['approvals', 'reviews', 'week_unread']);
  const [q] = await sql`select (select count(*)::int from request where approval_status = 'Waiting') as approvals, (select count(*)::int from public_review where replied_at is null) as reviews`;
  assert.equal(r.body.needs.approvals, q.approvals); assert.equal(r.body.needs.reviews, q.reviews);
  assert.equal(r.body.needs.week_unread, b.body.week, 'the same "ready to read" as the side menu');
  assert.equal(typeof r.body.needs.week_unread, 'boolean');
});

test('the 12-month trend lines: the twelve calendar months up to the range, narrowed by tour type', async () => {
  const md = await tok(STAFF[0]);
  const r = await call('GET', '/api/staff/dashboard', null, md, { from: FROM, to: TO });
  const s = r.body.spark;
  assert.equal(s.length, 12);
  assert.equal(s[0].month, `${Y - 1}-04`); assert.equal(s[11].month, `${Y}-03`);
  // The previous range's departure (5 days before the range) falls in February or March.
  const pMonth = plus(FROM, -5).slice(0, 7);
  const at = (m) => s.find((x) => x.month === m);
  assert.equal(at(`${Y}-03`).revenue, 117250 + (pMonth === `${Y}-03` ? 38000 : 0));
  assert.equal(at(`${Y}-02`).revenue, pMonth === `${Y}-02` ? 38000 : 0);
  if (pMonth === `${Y}-02`) assert.deepEqual([at(`${Y}-02`).guests, at(`${Y}-02`).fill, at(`${Y}-02`).score], [4, 40, 3]);
  else assert.deepEqual([at(`${Y}-03`).guests, at(`${Y}-03`).departures], [9, 3]);
  // Months with no departure: nothing kept, no fill and no score (a gap in the line, not a zero).
  for (const x of s.filter((x) => x.month < `${Y}-02`)) assert.deepEqual([x.revenue, x.guests, x.fill, x.score, x.departures], [0, 0, null, null, 0], x.month);
  // Tour type narrows the line too.
  const h = await call('GET', '/api/staff/dashboard', null, md, { from: FROM, to: TO, type: 'Health' });
  assert.equal(h.body.spark.find((x) => x.month === `${Y}-03`).revenue, 84000);
  assert.equal(h.body.spark.reduce((n, x) => n + x.revenue, 0), 84000);
});
