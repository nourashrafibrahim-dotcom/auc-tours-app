// Click-through for the fixes from the code review and the re-audit of 6 Dec: account claim with a booking reference,
// health consent label, no WhatsApp or email promises, staff "Keep me signed in" and console date, health data in the
// database browser, "Started without a go-ahead", weather and safety check, no at-risk notice on a running trip,
// checklist item width, This week (run-anyway label, last week's summary), approvals paying a refund on a trip that ran,
// queue links, priority and "Take over now", guest since, review draft hint, guide app on a finished trip, stale pages.
// Usage: node tests/e2e/flows_fixes.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql,
// the staff passwords in E2E_MD_PW, E2E_CC_PW, E2E_GD_PW, E2E_RV_PW and TEST_DB (as in tests/run-all.sh).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1440, h = 900) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p; };
const call = async (method, path, body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const staffToken = async (email, pw) => (await call('POST', '/staff/login', { email, password: pw })).body.token;
const signIn = async (pg, email, pw, keep = false) => { await pg.goto(base + '/staff.html'); await pg.waitForSelector('#em'); await pg.fill('#em', email); await pg.fill('#pw', pw); if (keep) await pg.check('#keep'); await pg.click('#f button[type=submit]'); await pg.waitForSelector('.side'); };
// Fixtures only a past date needs (the API never makes a departure that starts today).
const psql = (q) => execFileSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-d', process.env.TEST_DB || 'auc_tours_test', '-c', q], { encoding: 'utf8' });
const U = Date.now().toString(36);
const MD_PW = process.env.E2E_MD_PW, CC_PW = process.env.E2E_CC_PW, GD_PW = process.env.E2E_GD_PW, RV_PW = process.env.E2E_RV_PW;

try {
  const md = await staffToken('hassan.omar@auctours.example', MD_PW), gd = await staffToken('karim.mansour@auctours.example', GD_PW);

  // ---------- Traveller: Create account for an email that booked as a guest ----------
  const t = await newPage(390, 844); await t.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  const si = (await call('GET', '/tours/si')).body.tour;
  const email = `claim.${U}@example.com`;
  const bk = await call('POST', '/bookings', { email, trip_id: si.departures.find((d) => d.seats_left >= 1).trip_id, travellers: ['Claire Guest'], phone: '+20 100 444 5555' });
  await call('POST', `/bookings/${bk.body.reference}/pay`, { email, card_number: '4242 4242 4242 4242' });
  await t.goto(base + '/#/create'); await t.waitForSelector('#an');
  ok('WhatsApp hint is about the trip, not updates', (await t.textContent('#aph-h')).includes('guide or our office can call or message you during your trip'));
  await t.fill('#an', 'Someone Else'); await t.fill('#ae', email); await t.fill('#ap', 'claim-pass-123'); await t.click('#af button[type=submit]');
  await t.waitForSelector('#claimw:not([hidden])');
  ok('sign-up asks for a booking reference', (await t.textContent('#am')).includes('You have booked with us before. Enter one of your booking references to set up your account.') && await t.isVisible('#abr'));
  ok('no account was made', await t.evaluate(() => !localStorage.getItem('auc-account')));
  await t.screenshot({ path: shots + '/f1-create-claim.png', fullPage: true });
  await t.fill('#abr', 'AT-4182'); await t.click('#af button[type=submit]'); await t.waitForSelector('#abr-e:not([hidden])');
  ok('another guest\'s reference is refused under the field', (await t.textContent('#abr-e')).includes('does not match'));
  await t.fill('#abr', bk.body.reference.toLowerCase()); await t.click('#af button[type=submit]'); await t.waitForFunction(() => !!localStorage.getItem('auc-account'));
  await t.waitForSelector(`text=${bk.body.reference}`);
  ok('the right reference opens the account with the booking', (await t.textContent('#app')).includes(bk.body.reference));
  await t.evaluate(() => localStorage.removeItem('auc-account'));
  await t.goto(base + '/#/create'); await t.waitForSelector('#an');
  await t.fill('#an', 'Claire Guest'); await t.fill('#ae', email); await t.fill('#ap', 'claim-pass-456'); await t.click('#af button[type=submit]'); await t.waitForSelector('#am .note');
  ok('an existing account says sign in instead, with a link', (await t.textContent('#am')).includes('An account with this email already exists. Sign in instead.') && (await t.locator('#am a[href^="#/signin"]').count()) === 1 && await t.isHidden('#claimw'));
  // Help and health: no promise of WhatsApp or email replies; the consent label reads as one sentence.
  await t.goto(base + '/#/help'); await t.waitForSelector('#still');
  ok('Help: we reply in the app', (await t.textContent('#app')).includes('We reply in the app, and you get a reference') && !(await t.textContent('#app')).includes('on WhatsApp or by email'));
  await t.goto(base + '/#/health'); await t.waitForSelector('#hc');
  const lab = await t.evaluate(() => { const l = document.querySelector('#hc').closest('label'); const s = l.querySelector(':scope > span'); return { kids: l.children.length, link: !!(s && s.querySelector('a[href="#/privacy"]')), h: s ? s.getBoundingClientRect().height : 0, top: s ? s.getBoundingClientRect().top - document.querySelector('#hc').getBoundingClientRect().top : 99 }; });
  ok('health consent label is one text block with the link inline', lab.kids === 2 && lab.link && lab.h < 80 && Math.abs(lab.top) < 10, JSON.stringify(lab));
  await t.locator('#hc').scrollIntoViewIfNeeded(); await t.screenshot({ path: shots + '/f2-health-consent.png' });

  // ---------- Staff sign-in: keep me signed in, console date ----------
  const s = await newPage();
  await s.goto(base + '/staff.html'); await s.waitForSelector('#keep');
  ok('sign-in has "Keep me signed in", unticked', await s.isVisible('#keep') && !(await s.isChecked('#keep')) && (await s.textContent('label:has(#keep)')).includes('Keep me signed in on this computer'));
  ok('header says Staff console and today', /^Staff console · \w{3} \d{1,2} \w{3}$/.test((await s.textContent('.consoleday')).trim()), await s.textContent('.consoleday'));
  await s.screenshot({ path: shots + '/f3-staff-signin.png' });
  await signIn(s, 'reviewer@auctours.example', RV_PW);
  ok('unticked: this tab only', await s.evaluate(() => !!sessionStorage.getItem('auc-staff') && !localStorage.getItem('auc-staff')));
  // Database browser: the reviewer never sees who asked a health question or what about.
  const hq = await call('POST', '/health-questions', { topic: 'Medication and travel', question: 'Can I travel with insulin?', name: 'Hidden Asker', email: `hidden.${U}@example.com`, consent: true });
  ok('a health question to hide', hq.status === 201, JSON.stringify(hq.body));
  await s.goto(base + '/staff.html#/database/health_question'); await s.waitForSelector('.dbrows');
  const dbText = await s.textContent('.dbrows');
  ok('reviewer: asker and topic hidden', dbText.includes('Health team only') && !dbText.includes('Hidden Asker') && !dbText.includes('Medication and travel') && dbText.includes(hq.body.reference));
  await s.screenshot({ path: shots + '/f4-db-health-masked.png', fullPage: true });
  await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em');
  await signIn(s, 'hassan.omar@auctours.example', MD_PW, true);
  ok('ticked: kept on this computer', await s.evaluate(() => !!localStorage.getItem('auc-staff') && !sessionStorage.getItem('auc-staff')));

  // ---------- This week: last week's summary is New until opened; run-anyway label ----------
  const deps = (await call('GET', '/staff/departures', null, md)).body.departures;
  const soon = deps.find((d) => d.minimum && d.minimum.startsWith('Below') && d.status === 'Open' && (new Date(d.start_date) - Date.now()) < 12 * 864e5);
  if (soon) await call('POST', `/staff/departures/${soon.trip_id}/run`, null, md);
  await s.goto(base + '/staff.html#/week'); await s.waitForSelector('#headline');
  ok('This week shows New in the menu', (await s.locator('.side a[data-k="week"] .badge').count()) === 1 && (await s.textContent('.side a[data-k="week"] .badge')).includes('New'));
  ok('the page points to last week\'s summary', await s.isVisible('#ready') && (await s.textContent('#ready')).includes('Last week\'s summary is ready'));
  if (soon) ok('run-anyway trip: "Running below minimum, as decided"', (await s.textContent(`tr:has(a[href="#/departures/${soon.trip_id}"])`)).includes('Running below minimum, as decided') && !(await s.textContent(`tr:has(a[href="#/departures/${soon.trip_id}"])`)).includes('Below minimum'));
  else ok('a departure below its minimum within two weeks', false);
  await s.screenshot({ path: shots + '/f5-week-new.png', fullPage: true });
  await s.click('#ready a'); await s.waitForFunction(() => !document.querySelector('#ready') && document.querySelector('#headline'));
  await s.waitForFunction(() => !document.querySelector('.side a[data-k="week"] .badge'));
  ok('opening last week\'s summary clears New', (await s.locator('.side a[data-k="week"] .badge').count()) === 0);

  // ---------- Tour management: a departure that started without a go-ahead ----------
  psql(`insert into trip(tour_id, start_date, end_date, capacity, status) select id, (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date + 4, 10, 'Open' from tour where code = 'si';
    insert into tourist(full_name, email) values ('Late Guest', 'late.${U}@example.com');
    insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference)
      select x.id, t.id, 1, 15900, 'Confirmed', 'Paid', 'PAY-LATE-${U}' from tourist x, trip t join tour o on o.id = t.tour_id
      where x.email = 'late.${U}@example.com' and o.code = 'si' and t.start_date = (now() at time zone 'Africa/Cairo')::date;`);
  await s.goto(base + '/staff.html#/departures'); await s.waitForSelector('.alerts');
  const al = s.locator('.alerts li:has-text("Started without a go-ahead: decide now")');
  ok('alert: Started without a go-ahead: decide now', (await al.count()) === 1);
  await s.screenshot({ path: shots + '/f6-alert-started.png', fullPage: true });
  await al.locator('a').click(); await s.waitForSelector('#mnh');
  ok('departure page: decide now, with Run anyway', (await s.textContent('.card:has(#mnh)')).includes('Started without a go-ahead') && (await s.locator('#runb').count()) === 1);
  ok('no at-risk notice once the start date has come', (await s.locator('#rkh').count()) === 0 && !(await s.textContent('#pane')).includes('while you decide whether it runs'));
  await s.click('#cxo'); ok('moving is offered only before the start date', await s.isDisabled('input[name="cxa"][value="move"]'));
  await s.screenshot({ path: shots + '/f7-started-departure.png', fullPage: true });
  // Running trip (fixture): no "Trip at risk".
  const running = deps.find((d) => d.guide === 'Karim Mansour' && d.start_date < new Date().toISOString().slice(0, 10) && d.end_date >= new Date().toISOString().slice(0, 10));
  await s.goto(base + `/staff.html#/departures/${running.trip_id}`); await s.waitForSelector('#sff');
  ok('running trip: no "Trip at risk" card', (await s.locator('#rkh').count()) === 0 && (await s.locator('#sff').count()) === 1);

  // ---------- Weather and safety check (customer care) and the checklist item width ----------
  const c = await newPage();
  await signIn(c, 'lina.emad@auctours.example', CC_PW);
  const future = deps.find((d) => d.status === 'Open' && d.start_date > new Date().toISOString().slice(0, 10) && (!soon || d.trip_id !== soon.trip_id));
  await c.goto(base + `/staff.html#/departures/${future.trip_id}`); await c.waitForSelector('#sff');
  ok('safety check card, not checked yet', (await c.textContent('.card:has(#sfh) .chip')).includes('Not checked yet'));
  await c.check('input[name="sfs"][value="Watch"]'); await c.click('#sff button[type=submit]');
  ok('Watch needs a note', await c.isVisible('#sfn-e'));
  await c.fill('#sfn', 'Sandstorm watch from the weather service for the first day'); await c.click('#sff button[type=submit]'); await c.waitForSelector('#sfm .note.ok');
  const sf = await c.textContent('.card:has(#sfh)');
  ok('Watch saved with who and when, suggests the at-risk notice', sf.includes('Watch, checked') && sf.includes('by Lina Emad') && sf.includes('ask the managing director to post the at-risk notice'));
  await c.locator('#sff').scrollIntoViewIfNeeded(); await c.screenshot({ path: shots + '/f8-safety-watch.png' });
  await c.selectOption('#pt0', 'Accommodation');
  const sel = await c.evaluate(() => { const x = document.querySelector('#pt0'); return { w: x.getBoundingClientRect().width }; });
  ok('checklist item select fits "Accommodation"', sel.w >= 165, JSON.stringify(sel));
  await c.locator('#pf').scrollIntoViewIfNeeded(); await c.screenshot({ path: shots + '/f9-checklist-item.png' });

  // ---------- Queue: booking link, High priority, take over from the guide; guest since; review hint ----------
  await c.goto(base + '/staff.html#/queue'); await c.waitForSelector('#qlist table');
  const r1 = c.locator('tr:has(a[aria-label^="Open RQ-7301,"])'), r2 = c.locator('tr:has(a[aria-label^="Open RQ-7302,"])');
  ok('seeded approvals show their trip', !(await r1.textContent()).includes('No booking linked') && !(await r2.textContent()).includes('No booking linked'));
  ok('seeded refund and remedy are High', (await r1.textContent()).includes('High') && (await r2.textContent()).includes('High'));
  const road = (await call('GET', '/guide/today', null, gd)).body;
  const roadRef = road.guests[0].reference;
  const rq = await call('POST', '/requests', { name: 'Road Guest', email: 'road.guest@example.com', topic: 'Problem during my trip', message: 'The jeep has not come to the hotel yet.', booking_reference: roadRef });
  await c.goto(base + '/staff.html#/queue'); await c.click('[data-v="trip"]'); await c.waitForSelector(`[data-take="${rq.body.reference}"]`);
  const row = c.locator(`tr:has([data-take="${rq.body.reference}"])`);
  ok('during the trip: the guide\'s answer countdown', /Trip guide, \d+ min left to answer/.test(await row.textContent()));
  await c.screenshot({ path: shots + '/f10-queue-take-over.png', fullPage: true });
  await c.click(`[data-take="${rq.body.reference}"]`); ok('take over asks first', (await c.textContent(`[data-take="${rq.body.reference}"]`)).includes('Yes, take it from Karim'));
  await c.click(`[data-take="${rq.body.reference}"]`); await c.waitForSelector('#qm .note.ok');
  ok('taken over: confirmation names the guide', (await c.textContent('#qm')).includes(`You now own ${rq.body.reference}. Karim sees in the guide app that the office has it.`) && (await c.locator(`[data-take="${rq.body.reference}"]`).count()) === 0);
  await c.goto(base + '/staff.html#/queue/RQ-7301'); await c.waitForSelector('#gh');
  const since = await c.textContent('.card:has(#gh) dl');
  ok('guest since her first booking, not the account date', /Guest since\s*\w{3} 20 Oct/.test(since), since);
  await c.goto(base + '/staff.html#/reviews'); await c.waitForSelector('#pane h1:not(:has(+ .loading))');
  await c.waitForSelector('[id^="d-"][id$="-h"]', { timeout: 10000 }).catch(() => {});
  const hint = c.locator('[id^="d-"][id$="-h"]').first();
  if (await hint.count()) ok('review draft hint names the managing director from data', (await hint.textContent()).includes('until Hassan posts it') && !(await hint.textContent()).includes('for him'));
  else ok('a review to draft', false);
  // Stale page: leaving Approvals at once never paints its result over the next page.
  await c.goto(base + '/staff.html#/approvals'); await c.evaluate(() => { location.hash = '#/settings'; });
  await c.waitForSelector('#pane .note'); await c.waitForTimeout(800);
  ok('the page left behind does not paint over the next one', (await c.textContent('#pane')).includes('Only the managing director can open Admin settings'));

  // ---------- Approvals: a refund on a trip that ran is paid ----------
  await s.goto(base + '/staff.html#/approvals'); await s.waitForSelector('.alist');
  await s.click('.atitle:text("Partial refund after a poor trip")'); await s.waitForSelector('#adet');
  ok('approval says what approving pays', (await s.textContent('#adet')).includes('Approving adds EGP 2,400 to the refund on booking AT-4103'));
  await s.screenshot({ path: shots + '/f11-approval-refund.png', fullPage: true });
  await s.click('#adet [data-dd="Approved"]'); await s.waitForSelector('#amsg .note.ok');
  ok('approved: the refund is paid and the guest told', (await s.textContent('#amsg')).includes('The refund is paid and the guest has a message about it'));

  // ---------- Traveller My trip during the trip, then the guide app on a finished trip ----------
  const m = await newPage(390, 844); await m.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  await m.goto(base + '/#/trip'); await m.waitForSelector('#rf'); await m.fill('#rf', roadRef); await m.fill('#em', 'road.guest@example.com'); await m.click('#f button[type=submit]'); await m.waitForSelector('#guide');
  ok('My trip during the trip: no "evening before"', !(await m.textContent('#guide')).includes('evening before') && (await m.textContent('#guide')).includes('With you on the trip'));
  await call('POST', '/requests', { name: 'Road Guest', email: 'road.guest@example.com', topic: 'Question about a trip', message: 'Can we stop for photos at the crystal mountain?', booking_reference: roadRef });
  for (const st of road.stops) if (!st.done_at) await call('POST', '/guide/milestones', { trip_id: road.trip.trip_id, stop_id: st.id, done: true }, gd);
  const g = await newPage(390, 844);
  await g.goto(base + '/guide.html'); await g.waitForSelector('#em'); await g.fill('#em', 'karim.mansour@auctours.example'); await g.fill('#pw', GD_PW); await g.click('button[type=submit]'); await g.waitForSelector('#ml');
  ok('guide: trip finished', (await g.textContent('h1')) === 'Trip finished' && (await g.textContent('.card:has(#mh) > p.muted')).includes('Trip finished'));
  ok('guide: milestones read-only', await g.$$eval('#ml input', (els) => els.length > 0 && els.every((e) => e.disabled)));
  ok('guide: no Report a problem', (await g.locator('#pf').count()) === 0);
  ok('guide: requests without actions', (await g.locator('#rh').count()) === 1 && (await g.locator('a[href^="#/request/"]').count()) === 0);
  await g.screenshot({ path: shots + '/f12-guide-finished.png', fullPage: true });
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0]); }
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
