// Weekly summary: computed from bookings, trip costs, scores, reviews and requests, against the targets in Settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

test('only the managing director sees the summary, and it adds up', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  assert.equal((await call('GET', '/api/staff/summary', null, lina)).status, 403);
  let r = await call('GET', '/api/staff/summary', null, hassan, { week: '2026-12-09' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.week.from, '2026-12-07'); assert.equal(r.body.week.to, '2026-12-13');
  assert.equal(r.body.measures.length, 5);
  const fill = r.body.measures.find((m) => m.key === 'fill');
  const wk = r.body.trips; assert.ok(wk.length >= 3, 'trips in the week of 7 Dec');
  assert.equal(fill.value, Math.round(100 * wk.filter((t) => t.meets_minimum).length / wk.length));
  const wb = wk.find((t) => t.tour === 'White & Black Desert' && t.start_date === '2026-12-10');
  assert.equal(wb.revenue, wb.booked * 9500); assert.equal(wb.cost, 17400, 'preparation costs from the checklist'); assert.equal(wb.profit, wb.revenue - 17400);
  assert.ok(r.body.per_tour.find((t) => t.tour === 'White & Black Desert').reviews >= 2);
  // The current week carries the sample requests and reviews.
  r = await call('GET', '/api/staff/summary', null, hassan, { week: '2026-13-45' });
  assert.equal(r.status, 200, 'an impossible week falls back to this week'); assert.equal(r.body.week.is_current, true);
  r = await call('GET', '/api/staff/summary', null, hassan);
  assert.equal(r.body.week.is_current, true);
  const online = r.body.measures.find((m) => m.key === 'online');
  assert.ok(r.body.service.contacts >= 2); assert.equal(online.value, Math.round(100 * r.body.service.channels.filter((c) => c.channel !== 'Phone').reduce((n, c) => n + c.n, 0) / r.body.service.contacts));
  const rev = r.body.measures.find((m) => m.key === 'reviews'); assert.equal(rev.target, 100); assert.ok(rev.value === null || (rev.value >= 0 && rev.value <= 100));
  assert.ok(r.body.waiting.approvals >= 1, 'other test files may decide a seed approval meanwhile');
});
