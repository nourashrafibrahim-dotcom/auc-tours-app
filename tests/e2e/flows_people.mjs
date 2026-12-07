// Click-through for My settings (staff console and guide app), guide Today and requests, show-password toggles,
// and the small traveller items: share, WhatsApp number, second decline, health consent, "How was your trip?" in Messages.
// Usage: node tests/e2e/flows_people.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql
// and the staff passwords in E2E_MD_PW, E2E_CC_PW, E2E_GD_PW, E2E_RV_PW (as in tests/run-all.sh).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1280, h = 900) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p; };
const seen = (pg) => pg.addInitScript(() => { localStorage.setItem('auc-seen', '1'); localStorage.setItem('auc-tipset', 'none'); });
const call = async (method, path, body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const U = Date.now().toString(36);

// ---------- Guide app ----------
const g = await newPage(390, 844);
await g.goto(base + '/guide.html'); await g.waitForSelector('#em');
await g.fill('#pw', 'abc-secret'); await g.click('[data-pwshow="pw"]');
ok('guide sign-in: Show reveals the password', (await g.getAttribute('#pw', 'type')) === 'text' && (await g.getAttribute('[data-pwshow="pw"]', 'aria-pressed')) === 'true');
await g.click('[data-pwshow="pw"]'); ok('guide sign-in: Show again hides it', (await g.getAttribute('#pw', 'type')) === 'password' && (await g.getAttribute('[data-pwshow="pw"]', 'aria-pressed')) === 'false');
await g.screenshot({ path: shots + '/p1-guide-signin.png' });
await g.fill('#em', 'karim.mansour@auctours.example'); await g.fill('#pw', process.env.E2E_GD_PW); await g.click('button[type=submit]'); await g.waitForSelector('#ml');
ok('guide today: day 2 of 3', (await g.textContent('h1')).includes('Day 2 of 3'));
// The bug: on day 2, every milestone row has a visible checkbox in the same column.
const boxes = await g.$$eval('#ml input[type=checkbox]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width), Math.round(r.height)]; }));
ok('every milestone has a checkbox', boxes.length === 8 && boxes.every(([, w, h]) => w >= 18 && h >= 18), JSON.stringify(boxes));
ok('milestone checkboxes line up', new Set(boxes.map(([l]) => l)).size === 1, JSON.stringify(boxes));
ok('guests listed in pick-up order', (await g.locator('ol.pickup li').count()) >= 1 && (await g.textContent('#gh')) === 'Guests and needs');
const gt = (await call('POST', '/staff/login', { email: 'karim.mansour@auctours.example', password: process.env.E2E_GD_PW })).body.token;
const td = (await call('GET', '/guide/today', null, gt)).body;
ok('jeeps shown only with a transport booking', (await g.locator('.fact:has-text("Jeeps")').count()) === (td.transport.length ? 1 : 0));
ok('guide phone no horizontal scroll', await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await g.screenshot({ path: shots + '/p2-guide-today-day2.png', fullPage: true });

// A request from the guest: type and channel chips, send and keep open, then send and mark solved.
const ref = td.guests[0].reference;
const rq = await call('POST', '/requests', { name: 'Road Guest', email: 'road.guest@example.com', topic: 'Problem during my trip', message: 'Which hotel door do we wait at?', booking_reference: ref });
await g.goto(base + '/guide.html#/request/' + rq.body.reference); await g.waitForSelector('#rf');
ok('request shows type and channel chips', (await g.textContent('.tags')).includes('Complaint') && (await g.textContent('.tags')).includes('In the app'));
ok('request has send and keep open', (await g.locator('button[data-outcome="open"]').count()) === 1 && (await g.locator('button[data-outcome="solved"]').count()) === 1);
await g.screenshot({ path: shots + '/p3-guide-request.png', fullPage: true });
await g.fill('#rm', 'The main entrance, I am there in 10 minutes'); await g.click('button[data-outcome="open"]'); await g.waitForSelector('#rmm .note.ok');
ok('keep open: stays with the guide, marked as his reply', (await g.textContent('.tags')).includes('You replied, still open') && (await g.textContent('.msgs')).includes('The main entrance'), (await g.textContent('.tags')) + ' / ' + (await g.textContent('.msgs')));
await g.fill('#rm', 'I am at the entrance now'); await g.click('button[data-outcome="solved"]'); await g.waitForSelector('#ml');
ok('mark solved goes back to Today', (await g.textContent('#rh')) === 'Requests');

// Guide settings from the header name
await g.click('#acct .who'); await g.waitForSelector('#mpf');
ok('guide settings: profile, password, notifications note, my data', g.url().endsWith('#/settings') && await g.isVisible('#mpw') && (await g.textContent('main')).includes('Notifications are in this app only') && await g.isVisible('#mdl'));
await g.fill('#mp', '+20 100 777 8888'); ok('unsaved changes shown', await g.isVisible('#mdirty') && await g.isVisible('#mcancel'));
await g.click('#mpf button[type=submit]'); await g.waitForSelector('#mpm .note.ok');
ok('guide profile saved', (await g.textContent('#mpm')).includes('All changes saved') && await g.isHidden('#mdirty'));
await g.fill('#mc', process.env.E2E_GD_PW); await g.fill('#mw', 'new-guide-pass-1'); await g.fill('#mw2', 'new-guide-pass-2'); await g.click('#mpw button[type=submit]');
ok('new passwords must match', (await g.textContent('#mw2-e')).includes('do not match'));
const [dl] = await Promise.all([g.waitForEvent('download'), g.click('#mdl')]);
ok('guide downloads my data', dl.suggestedFilename() === 'auc-tours-my-staff-data.json');
ok('guide settings no horizontal scroll', await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await g.screenshot({ path: shots + '/p4-guide-settings.png', fullPage: true });

// The office cancels a later trip of Karim's: Today shows it.
const md = (await call('POST', '/staff/login', { email: 'hassan.omar@auctours.example', password: process.env.E2E_MD_PW })).body.token;
const later = (await call('GET', '/staff/departures', null, md)).body.departures.find((d) => d.guide === 'Karim Mansour' && d.status === 'Open' && d.start_date > td.trip.end_date);
if (later) {
  const c = await call('POST', `/staff/departures/${later.trip_id}/cancel`, { reason_code: 'Too few guests', reason: 'Not enough travellers booked this date' }, md);
  ok('office cancelled a later trip', c.status === 200, JSON.stringify(c.body));
  await g.goto(base + '/guide.html#/'); await g.waitForSelector('#ml');
  ok('Today shows "Cancelled by the office"', (await g.textContent('main')).includes('Cancelled by the office') && (await g.textContent('main')).includes('Not enough travellers'));
} else ok('a later open trip of Karim to cancel', false);
// Ticking every milestone finishes the trip.
// In order: only the next stop can be ticked; later ones say what comes first; day 3 stops wait for day 3.
ok('progress bar and next stop with its own button', (await g.locator('.tbar[role=progressbar]').count()) === 1 && (await g.locator('#tickNext').count()) === 1);
ok('only the next stop is open to tick', (await g.locator('#ml input:not([disabled])').count()) === 1 && (await g.textContent('#ml')).includes('After "'));
let n = 0; while (await g.locator('#tickNext').count() && n < 8) { n++; await g.click('#tickNext'); await g.waitForSelector(`.tbar[aria-valuenow="${n}"]`); }
ok('today\'s stops ticked with "Mark done"; a day 3 stop waits', n >= 1 && n < 8 && (await g.textContent('.tnext')).includes('Opens on day 3'), String(n));
ok('only the last tick can be taken back', (await g.locator('#ml input:checked:not([disabled])').count()) === 1);
await g.screenshot({ path: shots + '/p4b-guide-in-order.png', fullPage: true });
// Day 3: the rest can be ticked, and the last one finishes the trip.
execSync(`psql -q -d ${process.env.TEST_DB} -c "update trip set start_date = start_date - 1, end_date = end_date - 1 where id = '${td.trip.trip_id}'"`);
await g.reload(); await g.waitForSelector('#ml');
while (await g.locator('#tickNext').count() && n < 8) { n++; await g.click('#tickNext'); await g.waitForSelector(`.tbar[aria-valuenow="${n}"], h1:has-text("Trip finished")`); }
ok('all milestones done: trip finished', (await g.textContent('h1')) === 'Trip finished', n + ' ' + await g.textContent('h1') + ' ' + (await g.textContent('.tnext').catch(() => '')));
await g.screenshot({ path: shots + '/p5-guide-finished-cancelled.png', fullPage: true });

// ---------- Staff console: My settings ----------
const s = await newPage(1440, 900);
await s.goto(base + '/staff.html'); await s.waitForSelector('#em');
await s.fill('#pw', 'abc'); await s.click('[data-pwshow="pw"]');
ok('staff sign-in: Show password toggle', (await s.getAttribute('#pw', 'type')) === 'text' && (await s.getAttribute('[data-pwshow="pw"]', 'aria-pressed')) === 'true');
await s.screenshot({ path: shots + '/p6-staff-signin.png' });
await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
await s.click('#acctb'); await s.click('#acctm a[href="#/me"]'); await s.waitForSelector('#mpf');
ok('staff: account menu opens My settings', s.url().endsWith('#/me') && (await s.textContent('#pane h1')) === 'My settings');
ok('work email is read-only', await s.isDisabled('#me-mail'));
await s.fill('#ml', 'Arabic, English, French'); await s.click('#mpf button[type=submit]'); await s.waitForSelector('#mpm .note.ok');
ok('staff profile saved', (await s.textContent('#mpm')).includes('All changes saved'));
await s.fill('#mc', 'wrong-password-1'); await s.fill('#mw', 'lina-new-pass-' + U); await s.fill('#mw2', 'lina-new-pass-' + U); await s.click('#mpw button[type=submit]'); await s.waitForSelector('#mc-e:not([hidden])');
ok('wrong current password shown on the field', (await s.textContent('#mc-e')).includes('not right'));
await s.fill('#mc', process.env.E2E_CC_PW); await s.click('#mpw button[type=submit]'); await s.waitForSelector('#mwm .note.ok');
ok('staff password changed', (await s.textContent('#mwm')).includes('Password changed'));
const [sdl] = await Promise.all([s.waitForEvent('download'), s.click('#mdl')]);
ok('staff downloads my data', sdl.suggestedFilename() === 'auc-tours-my-staff-data.json');
await s.screenshot({ path: shots + '/p7-staff-settings.png', fullPage: true });
// Change it back (this ends the browser's session, as another device's would).
const lt = (await call('POST', '/staff/login', { email: 'lina.emad@auctours.example', password: 'lina-new-pass-' + U })).body.token;
ok('new password signs in', !!lt);
ok('changed back', (await call('POST', '/staff/me/password', { current_password: 'lina-new-pass-' + U, new_password: process.env.E2E_CC_PW }, lt)).status === 200);
// The reviewer account has no console access since the Database page was retired (6 Dec), so no My settings either.
const r = await newPage(1440, 900); await r.goto(base + '/staff.html'); await r.waitForSelector('#em');
await r.fill('#em', 'reviewer@auctours.example'); await r.fill('#pw', process.env.E2E_RV_PW); await r.click('button[type=submit]'); await r.waitForSelector('.note.bad');
ok('reviewer cannot sign in to reach My settings', (await r.textContent('#msg')).includes('This account has no console access.') && (await r.locator('#mpf').count()) === 0);
await r.close();

// ---------- Traveller app ----------
const p = await newPage(390, 844); await seen(p);
await p.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
await p.goto(base + '/#/tour/wb'); await p.waitForSelector('#share');
await p.click('#share'); await p.waitForSelector('#shared .note');
ok('share copies the tour link', (await p.textContent('#shared')).includes('Link copied') && (await p.evaluate(() => window.__copied || '')).endsWith('#/tour/wb'));
await p.screenshot({ path: shots + '/p8-tour-share.png' });
// Checkout: same number for WhatsApp, or another one
await p.click('.date:not([disabled]) >> nth=0'); await p.click('#book'); await p.waitForSelector('#wsame');
ok('WhatsApp: same number ticked by default', await p.isChecked('#wsame') && await p.isHidden('#waw'));
await p.fill('#tn0', 'Wa Guest'); await p.fill('#em', `wa.e2e.${U}@example.com`); await p.fill('#ph', '100 123 4567');
await p.uncheck('#wsame'); ok('unticking shows the WhatsApp field', await p.isVisible('#wa'));
await p.fill('#wa', '7700 900123'); await p.click('button[type=submit]');
ok('WhatsApp number needs the country code', (await p.textContent('#wa-e')).includes('country code'));
await p.screenshot({ path: shots + '/p9-checkout-whatsapp.png', fullPage: true });
await p.fill('#wa', '+44 7700 900123'); await p.click('button[type=submit]'); await p.waitForSelector('#cn');
const bref = p.url().split('/pay/')[1];
const bk = await call('GET', `/bookings/${bref}?email=${encodeURIComponent(`wa.e2e.${U}@example.com`)}`);
ok('booking keeps the WhatsApp number', bk.body.booking.whatsapp === '+44 7700 900123', JSON.stringify(bk.body.booking.whatsapp));
// Declined twice: the second message differs
const payWith = async () => { await p.fill('#cn', '4000 0000 0000 0002'); await p.fill('#ex', '12/30'); await p.fill('#cv', '123'); await p.fill('#nm', 'Wa Guest'); await p.check('#agree'); await p.click('button[type=submit]'); };
await payWith(); await p.waitForSelector('#msg .note.bad');
ok('first decline wording', (await p.textContent('#msg')).includes('Your bank declined this card'));
await payWith(); await p.waitForSelector('#msg:has-text("declined again")');
ok('second decline suggests another card or contact', (await p.textContent('#msg')).includes('different card') && (await p.locator('#msg a[href="#/contact"]').count()) === 1);
await p.screenshot({ path: shots + '/p10-declined-again.png', fullPage: true });
// Health form: Send waits for consent
await p.goto(base + '/#/health'); await p.waitForSelector('#hf');
ok('health Send disabled until consent, with the reason', await p.isDisabled('#hs') && (await p.textContent('#hs-r')).includes('Tick the consent box'));
await p.check('#hc'); ok('consent enables Send', await p.isEnabled('#hs') && await p.isHidden('#hs-r'));
await p.screenshot({ path: shots + '/p11-health-consent.png', fullPage: true });
// Messages: the finished trip's "How was your trip?" message links to scoring
const acc = await call('POST', '/account', { name: 'Road Guest', email: 'road.guest@example.com', password: 'road-guest-pass-1', booking_reference: ref }); // a guest who booked proves it with a booking reference
ok('guest account for the finished trip', acc.status === 201, JSON.stringify(acc.body));
await p.evaluate((a) => localStorage.setItem('auc-account', JSON.stringify({ token: a.token, me: a.tourist })), acc.body);
await p.goto(base + '/#/trip'); await p.waitForSelector('main');
await p.goto(base + '/#/messages'); await p.waitForSelector('.thread, .card');
const prompt = p.locator('.bub.prompt');
ok('survey message is a prompt card', (await prompt.count()) === 1 && (await prompt.textContent()).includes('How was your trip?'));
if (await prompt.count()) {
  await prompt.evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.screenshot({ path: shots + '/p12-messages-survey.png' });
  await prompt.locator('a').click(); await p.waitForSelector('#sf');
  ok('prompt opens the score form', p.url().endsWith(`#/trip/${ref}/rate`));
}

ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const x of results) console.log(x.join('  '));
console.log(results.filter((x) => x[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((x) => x[0] === 'FAIL') ? 1 : 0);
