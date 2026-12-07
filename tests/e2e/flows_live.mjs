// Click-through for live updates: a conversation open on one screen shows what the other side sends, without leaving
// the page and without losing what is being typed. Traveller Messages <-> customer care request page, the service
// queue list, and the guide app (Today and one request).
// Usage: node tests/e2e/flows_live.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql
// and the staff passwords in E2E_CC_PW and E2E_GD_PW (as in tests/run-all.sh).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1440, h = 900) => {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p;
};
const call = async (method, path, body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const shows = (pg, sel, words, ms = 15000) => pg.waitForFunction(([s, w]) => (document.querySelector(s) || {}).textContent?.includes(w), [sel, words], { timeout: ms }).then(() => true, () => false);
const U = Date.now().toString(36);
const CC_PW = process.env.E2E_CC_PW, GD_PW = process.env.E2E_GD_PW;

try {
  // ---------- Traveller and customer care talk, each on their own screen ----------
  const mail = `live.${U}@example.com`;
  const acct = await call('POST', '/account', { name: 'Layla Live', email: mail, password: 'a-long-password-9' });
  const tk = acct.body.token;
  const ref = (await call('POST', '/account/conversation', { message: `Can we bring a drone? ${U}`, topic: 'Question about a trip' }, tk)).body.reference;
  const t = await newPage(390, 844);
  await t.addInitScript(([a]) => { localStorage.setItem('auc-seen', '1'); localStorage.setItem('auc-tipset', 'none'); localStorage.setItem('auc-account', JSON.stringify(a)); }, [{ token: tk, me: acct.body.tourist }]);
  await t.goto(base + '/#/messages'); await t.waitForSelector('.thread');

  const s = await newPage();
  await s.goto(base + '/staff.html'); await s.waitForSelector('#em');
  await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', CC_PW); await s.click('#f button[type=submit]'); await s.waitForSelector('.side');
  const lina = (await call('POST', '/staff/login', { email: 'lina.emad@auctours.example', password: CC_PW })).body.token;
  await s.evaluate((h) => { location.hash = h; }, '#/queue/' + ref); await s.waitForSelector('#rm');

  // The guest is typing when the reply arrives.
  await t.fill('#mt', 'Half-written question');
  await call('POST', `/staff/queue/${ref}/reply`, { message: `Yes, small drones are fine ${U}` }, lina);
  ok('traveller: the office reply appears without leaving Messages', await shows(t, '.thread', `small drones are fine ${U}`));
  ok('traveller: what they were typing is kept', (await t.inputValue('#mt')) === 'Half-written question');
  await t.screenshot({ path: shots + '/v1-traveller-live.png', fullPage: true });

  // Lina is typing when the guest writes back.
  await s.fill('#rm', 'Draft for Layla');
  await call('POST', '/account/conversation', { message: `Thank you, and batteries? ${U}` }, tk);
  ok('customer care: the guest message appears on the open request', await shows(s, '#pane', `and batteries? ${U}`));
  ok('customer care: the reply being typed is kept', (await s.inputValue('#rm')) === 'Draft for Layla');
  await s.screenshot({ path: shots + '/v2-staff-request-live.png', fullPage: true });

  // The service queue list picks up a brand-new request.
  await s.evaluate((h) => { location.hash = h; }, '#/queue'); await s.waitForSelector('#q-list');
  const fresh = await call('POST', '/requests', { name: 'Queue Newcomer', email: `queue.${U}@example.com`, topic: 'Question about a trip', message: 'Do you run trips in January?' });
  ok('queue: a new request shows in the list by itself', await shows(s, '#q-list', 'Queue Newcomer', 20000), fresh.body.reference);

  // ---------- Guide app: Today and one request ----------
  const g = await newPage(390, 844);
  await g.goto(base + '/guide.html'); await g.waitForSelector('#em');
  await g.fill('#em', 'karim.mansour@auctours.example'); await g.fill('#pw', GD_PW); await g.click('button[type=submit]'); await g.waitForSelector('#ml');
  const gt = (await call('POST', '/staff/login', { email: 'karim.mansour@auctours.example', password: GD_PW })).body.token;
  const bref = (await call('GET', '/guide/today', null, gt)).body.guests[0].reference;
  const rq = await call('POST', '/requests', { name: 'Road Guest', email: 'road.guest@example.com', topic: 'Problem during my trip', message: `Where is the jeep? ${U}`, booking_reference: bref });
  ok('guide Today: a new guest request appears by itself', await shows(g, '#app', `Where is the jeep? ${U}`, 20000));
  await g.goto(base + '/guide.html#/request/' + rq.body.reference); await g.waitForSelector('#rm');
  await g.fill('#rm', 'Coming now');
  await call('POST', `/requests/${rq.body.reference}/reply`, { email: 'road.guest@example.com', message: `We are at the side door ${U}` });
  ok('guide request: the guest message appears by itself', await shows(g, '.msgs', `side door ${U}`));
  ok('guide request: the reply being typed is kept', (await g.inputValue('#rm')) === 'Coming now');
  await g.screenshot({ path: shots + '/v3-guide-request-live.png', fullPage: true });

  ok('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) { ok('flow ran to the end', false, e.message); }
await browser.close();
for (const [r, n, x] of results) console.log(`${r}  ${n}${x ? '  (' + x + ')' : ''}`);
const failed = results.filter(([r]) => r === 'FAIL').length;
console.log(`\n${results.length - failed} of ${results.length} live-update checks passed`);
process.exit(failed ? 1 : 0);
