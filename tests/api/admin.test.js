// Administer: staff and roles (health confirmation), guides, suppliers, message templates, rule validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://root@%2Fvar%2Frun%2Fpostgresql/auc_tours_test';
const { handle } = await import('../../lib/app.js');
const { sql } = await import('../../lib/db.js');
const call = (method, path, body, token, query) => handle({ method, path, body, query, headers: token ? { authorization: 'Bearer ' + token } : {} });
const PW = 'test-only-password-1';
for (const e of ['hassan.omar@auctours.example', 'lina.emad@auctours.example']) await sql`select set_staff_password(${e}, ${PW})`;
const tok = async (e) => (await call('POST', '/api/staff/login', { email: e, password: PW })).body.token;

test('staff and roles: managing director only, health access needs confirmation, first password shown once', async () => {
  const lina = await tok('lina.emad@auctours.example'), hassan = await tok('hassan.omar@auctours.example');
  assert.equal((await call('GET', '/api/staff/admin/staff', null, lina)).status, 403);
  let r = await call('GET', '/api/staff/admin/staff', null, hassan); assert.equal(r.status, 200); assert.ok(r.body.staff.length >= 6); assert.deepEqual(r.body.roles.length, 4, 'Reviewer is no longer offered');
  const me = r.body.staff.find((x) => x.email === 'hassan.omar@auctours.example');
  r = await call('POST', '/api/staff/admin/staff', { full_name: 'Nadia Fathy', email: 'nadia.fathy@auctours.example', role: 'Customer Care', health_access: true }, hassan);
  assert.equal(r.status, 409); assert.equal(r.body.confirm, 'health');
  r = await call('POST', '/api/staff/admin/staff', { full_name: 'Nadia Fathy', email: 'nadia.fathy@auctours.example', role: 'Customer Care', health_access: true, health_confirmed: true }, hassan);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.ok(r.body.password.length >= 12); assert.equal(r.body.staff.health_access, true);
  const nadia = r.body.staff; const pw = r.body.password;
  const login = await call('POST', '/api/staff/login', { email: 'nadia.fathy@auctours.example', password: pw }); assert.equal(login.status, 200);
  assert.equal((await call('GET', '/api/staff/health', null, login.body.token)).status, 200, 'health access granted');
  assert.equal((await call('POST', '/api/staff/admin/staff', { full_name: 'Nadia Fathy', email: 'nadia.fathy@auctours.example', role: 'Guide' }, hassan)).status, 409, 'duplicate email');
  // Role change to Guide drops health access; deactivating ends sessions; the MD cannot demote himself.
  r = await call('PUT', `/api/staff/admin/staff/${nadia.id}`, { role: 'Guide' }, hassan); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.staff.health_access, false);
  r = await call('PUT', `/api/staff/admin/staff/${nadia.id}`, { is_active: false }, hassan); assert.equal(r.body.staff.is_active, false);
  assert.equal((await call('GET', '/api/staff/me', null, login.body.token)).status, 401, 'session ended');
  assert.equal((await call('PUT', `/api/staff/admin/staff/${me.id}`, { role: 'Customer Care' }, hassan)).status, 409);
  r = await call('POST', `/api/staff/admin/staff/${nadia.id}/password`, null, hassan); assert.equal(r.status, 200); assert.notEqual(r.body.password, pw);
});

test('guides: destinations and days off; suppliers; templates keep their fields; rule limits', async () => {
  const hassan = await tok('hassan.omar@auctours.example');
  let r = await call('GET', '/api/staff/admin/guides', null, hassan); assert.equal(r.status, 200);
  const mona = r.body.guides.find((g) => g.email === 'mona.adel@auctours.example'); const siwa = r.body.destinations.find((d) => d.name === 'Siwa Oasis');
  r = await call('PUT', `/api/staff/admin/guides/${mona.id}`, { destination_ids: [...mona.destination_ids, siwa.id], languages: 'Arabic, English, German, Italian' }, hassan);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.guide.destination_ids.includes(siwa.id)); assert.match(r.body.guide.languages, /Italian/);
  assert.equal((await call('POST', `/api/staff/admin/guides/${mona.id}/days-off`, { from_date: '2026-12-15', to_date: '2026-12-16' }, hassan)).status, 409, 'she guides Safaga 14 Dec');
  assert.equal((await call('POST', `/api/staff/admin/guides/${mona.id}/days-off`, { from_date: '2027-02-30', to_date: '2027-02-30' }, hassan)).status, 400, 'a date that does not exist');
  r = await call('POST', `/api/staff/admin/guides/${mona.id}/days-off`, { from_date: '2027-03-01', to_date: '2027-03-03', note: 'Leave' }, hassan);
  assert.equal(r.status, 201, JSON.stringify(r.body)); const off = r.body.guide.days_off.find((d) => d.from_date === '2027-03-01'); assert.ok(off);
  r = await call('DELETE', `/api/staff/admin/guides/${mona.id}/days-off/${off.id}`, null, hassan); assert.equal(r.status, 200); assert.ok(!r.body.guide.days_off.find((d) => d.id === off.id));
  // Suppliers
  r = await call('GET', '/api/staff/admin/suppliers', null, hassan); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.suppliers.length >= 6); assert.ok(r.body.types.includes('Clinic'));
  assert.equal((await call('POST', '/api/staff/admin/suppliers', { name: 'Spa people', supplier_type: 'Spa' }, hassan)).status, 400);
  r = await call('POST', '/api/staff/admin/suppliers', { name: 'Safaga clinic partner', supplier_type: 'Clinic', destination_id: r.body.destinations.find((d) => /Safaga/.test(d.name)).id, phone: '+20 65 000 0000' }, hassan);
  assert.equal(r.status, 201, JSON.stringify(r.body)); const sp = r.body.supplier;
  r = await call('PUT', `/api/staff/admin/suppliers/${sp.id}`, { is_active: false }, hassan); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.supplier.is_active, false);
  // Templates
  const tpl = await call('GET', '/api/staff/admin/templates', null, hassan); assert.equal(tpl.status, 200, JSON.stringify(tpl.body)); assert.ok(tpl.body.templates.find((t) => t.code === 'conf'));
  r = await call('PUT', '/api/staff/admin/templates/conf', { name: 'Booking confirmation', body: 'Hi there, your booking is confirmed.' }, hassan);
  assert.equal(r.status, 400); assert.match(r.body.error, /\{name\}/);
  const conf = tpl.body.templates.find((t) => t.code === 'conf');
  r = await call('PUT', '/api/staff/admin/templates/conf', { name: 'Booking confirmation', body: conf.body + ' See you soon.' }, hassan);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.template.body, /See you soon/);
  await call('PUT', '/api/staff/admin/templates/conf', { name: conf.name, body: conf.body }, hassan);
  // Rule limits
  assert.equal((await call('PUT', '/api/staff/settings/low_score', { value: 6 }, hassan)).status, 400);
  assert.equal((await call('PUT', '/api/staff/settings/partial_refund_hours', { value: 24 * 8 }, hassan)).status, 400, 'partial cannot outlast the full refund window');
  assert.equal((await call('PUT', '/api/staff/settings/minimum_check_days', { value: 0 }, hassan)).status, 400);
});
