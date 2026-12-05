// Health questions: asked with consent, stored encrypted, read and answered only by the health team.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
process.env.HEALTH_KEY ||= randomBytes(32).toString('base64'); // throwaway key for the test database
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['salma.nabil@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;
const ask = { topic: 'Medication and travel', question: 'I take blood pressure tablets. Can I join the sand sessions?', name: 'Klaus Becker', email: 'klaus.becker@example.com', consent: true };

test('ask, store encrypted, answer, read the answer', async () => {
  assert.equal((await call('POST', '/api/health-questions', { ...ask, consent: false })).status, 400, 'consent needed');
  assert.equal((await call('POST', '/api/health-questions', { ...ask, reply_by: 'WhatsApp' })).status, 400, 'phone needed for WhatsApp');
  let r = await call('POST', '/api/health-questions', ask);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.match(r.body.reference, /^HQ-\d+$/); assert.equal(r.body.reply_within_hours, 24);
  const ref = r.body.reference;
  const [raw] = await sql`select question_encrypted from health_question where reference = ${ref}`;
  assert.ok(!Buffer.from(raw.question_encrypted).toString('utf8').includes('blood pressure'), 'database holds ciphertext only');
  assert.equal((await call('GET', `/api/health-questions/${ref}`, null, null, { email: 'other@example.com' })).status, 404);
  r = await call('GET', `/api/health-questions/${ref}`, null, null, { email: ask.email });
  assert.equal(r.body.question.question, ask.question); assert.equal(r.body.question.answer, null);
  const lina = await tok('lina.emad@auctours.example');
  assert.equal((await call('GET', '/api/staff/health', null, lina)).status, 403, 'customer care cannot read health questions');
  const salma = await tok('salma.nabil@auctours.example');
  r = await call('GET', '/api/staff/health', null, salma);
  assert.equal(r.status, 200); const q = r.body.questions.find((x) => x.reference === ref);
  assert.equal(q.question, ask.question); assert.match(q.bookings, /Safaga/, 'shows the asker\'s confirmed trips');
  assert.equal((await call('POST', `/api/staff/health/${ref}/answer`, { answer: '' }, salma)).status, 400);
  r = await call('POST', `/api/staff/health/${ref}/answer`, { answer: 'Yes, with your doctor\'s note. Bring your tablets.' }, salma);
  assert.equal(r.status, 200);
  r = await call('GET', `/api/health-questions/${ref.toLowerCase()}`, null, null, { email: ask.email });
  assert.match(r.body.question.answer, /doctor's note/);
});

test('no key, no health questions', async () => {
  const k = process.env.HEALTH_KEY; delete process.env.HEALTH_KEY;
  const r = await call('POST', '/api/health-questions', ask);
  process.env.HEALTH_KEY = k;
  assert.equal(r.status, 503);
});

test.after(() => sql.end());
