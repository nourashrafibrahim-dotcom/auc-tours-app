// Click-through of the staff journeys in the console after the UX pass of 6 Dec (ux_journey_audit_6Dec.md, S-xx):
// Lina (customer care): receive, route, resolve, recover, close. Hassan (managing director), journeys A and B: design,
// prepare, monitor, act on approvals and reviews, track. Salma (health team): health questions. Every console list:
// search, filters, the count read out, the filters in the address (Back keeps them), and the empty list with Clear filters.
// Also: the Database page and the Reviewer sign-in are gone; no sideways scroll at 1024; 44 px targets.
// Usage: node tests/e2e/flows_journeys_staff.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql
// and the staff passwords in E2E_MD_PW, E2E_CC_PW, E2E_HT_PW, E2E_GD_PW, E2E_RV_PW (as in tests/run-all.sh).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [], dialogs = [];
const newPage = async (w = 1440, h = 900) => {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); }); // the app must never open a browser dialog
  // First-run tips are checked in flows_shell.mjs; here they stay out of the way.
  await p.addInitScript(() => { for (const e of ['hassan.omar', 'lina.emad', 'salma.nabil']) localStorage.setItem(`auc-staff-tips:${e}@auctours.example`, JSON.stringify({ console: 1, off: 1 })); });
  await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p;
};
const call = async (method, path, body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const psql = (q) => execFileSync('psql', ['-qtA', '-v', 'ON_ERROR_STOP=1', '-d', process.env.TEST_DB || 'auc_tours_test', '-c', q], { encoding: 'utf8' }).trim();
const signIn = async (pg, email, pw) => { await pg.goto(base + '/staff.html'); await pg.waitForSelector('#em'); await pg.fill('#em', email); await pg.fill('#pw', pw); await pg.click('#f button[type=submit]'); await pg.waitForSelector('.side'); };
const MD_PW = process.env.E2E_MD_PW, CC_PW = process.env.E2E_CC_PW, HT_PW = process.env.E2E_HT_PW, GD_PW = process.env.E2E_GD_PW, RV_PW = process.env.E2E_RV_PW;
// Opens a console address and waits until the page has drawn.
const go = async (pg, hash, sel = '#pane h1') => {
  await pg.evaluate((h) => { location.hash = h; }, hash);
  await pg.waitForFunction((s) => document.querySelector(s) && !document.querySelector('#pane .loading'), sel);
};
const qsGet = (pg, k) => pg.evaluate((key) => new URLSearchParams(location.hash.split('?')[1] || '').get(key), k);
const noSideScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const shot = (pg, name) => pg.screenshot({ path: `${shots}/journeys-${name}.png`, fullPage: true });
// Page frame (consistency pass): one h1, a one-line description under it, cards with headings.
const frame = (pg) => pg.evaluate(() => {
  const h1 = document.querySelectorAll('#pane h1');
  const lede = h1[0] && (h1[0].closest('.phead') ? h1[0].closest('.phead').nextElementSibling : h1[0].nextElementSibling);
  const cards = [...document.querySelectorAll('#pane section.card')].filter((c) => !c.hidden && c.offsetParent);
  return { one: h1.length === 1, lede: !!lede && lede.tagName === 'P' && lede.textContent.trim().length > 10, headed: cards.every((c) => c.querySelector('h2, h3, legend')) };
});
// The list contract (TASK 3): labelled search, a count read out politely, Clear filters, the address, the empty state.
async function listCheck(pg, name, hash, id) {
  await go(pg, hash, `#${id}-q`);
  const lab = await pg.evaluate((i) => { const l = document.querySelector(`label[for="${i}-q"]`); return l ? l.textContent.trim() : ''; }, id);
  const live = await pg.getAttribute(`#${id}-n`, 'aria-live');
  const before = (await pg.textContent(`#${id}-n`)).trim();
  ok(`${name}: labelled search box and a result count read out (${before})`, lab.length > 3 && live === 'polite' && /\d/.test(before), lab);
  ok(`${name}: no Clear filters while nothing is filtered`, await pg.isHidden(`#${id}-clr`));
  await pg.fill(`#${id}-q`, 'zzqx nothing matches');
  await pg.waitForFunction((i) => /^0 of /.test(document.querySelector(`#${i}-n`).textContent), id);
  ok(`${name}: the search is kept in the address`, (await qsGet(pg, 'q')) === 'zzqx nothing matches');
  ok(`${name}: an empty result says so, with one Clear filters (N-22)`, await pg.isVisible('#pane .empty [data-fclear]') && await pg.isHidden(`#${id}-clr`) && (await pg.locator('#pane [data-fclear]:visible').count()) === 1);
  // Reloading the address keeps the filter (so Back from an opened item returns to it).
  await pg.reload(); await pg.waitForSelector(`#${id}-q`); await pg.waitForFunction((i) => /^0 of /.test(document.querySelector(`#${i}-n`)?.textContent || ''), id);
  ok(`${name}: opening the address again restores the search`, (await pg.inputValue(`#${id}-q`)) === 'zzqx nothing matches');
  await pg.click('#pane .empty [data-fclear]');
  await pg.waitForFunction(([i, b]) => document.querySelector(`#${i}-n`).textContent.trim() === b, [id, before]);
  ok(`${name}: Clear filters brings the whole list back and empties the address`, (await qsGet(pg, 'q')) === null && (await pg.inputValue(`#${id}-q`)) === '');
  ok(`${name}: focus returns to the search box`, await pg.evaluate((i) => document.activeElement && document.activeElement.id === `${i}-q`, id));
  ok(`${name}: no sideways scroll`, await noSideScroll(pg));
}

try {
  // ======================= Retired: the Database page and the Reviewer sign-in =======================
  const r0 = await newPage();
  await r0.goto(base + '/staff.html'); await r0.waitForSelector('#em');
  await r0.fill('#em', 'reviewer@auctours.example'); await r0.fill('#pw', RV_PW); await r0.click('#f button[type=submit]');
  await r0.waitForFunction(() => /no console access/.test(document.body.textContent));
  ok('reviewer: sign-in refused with "This account has no console access."', (await r0.textContent('body')).includes('This account has no console access.') && !(await r0.locator('.side').count()));
  await r0.close();

  // ======================= Lina (customer care) =======================
  const ccTok = (await call('POST', '/staff/login', { email: 'lina.emad@auctours.example', password: CC_PW })).body.token;
  const gdTok = (await call('POST', '/staff/login', { email: 'karim.mansour@auctours.example', password: GD_PW })).body.token;
  // A guest on the running trip (Karim guides it) writes during the trip; Karim answers with "Send and keep open".
  const roadRef = psql("select reference from booking where payment_reference = 'PAY-ROAD'");
  const req = await call('POST', '/requests', { name: 'Road Guest', email: 'road.guest@example.com', topic: 'Problem during my trip', message: 'The jeep has not reached my hotel yet.', booking_reference: roadRef });
  const kref = req.body.reference;
  const kept = await call('POST', `/guide/requests/${kref}/reply`, { message: 'The driver had a flat tyre. He is ten minutes away.', outcome: 'open' }, gdTok);
  ok('setup: the guide kept the request open', kept.status === 200, JSON.stringify(kept.body).slice(0, 120));

  const c = await newPage();
  await signIn(c, 'lina.emad@auctours.example', CC_PW);
  // 01 Receive (S-02, S-06)
  await c.waitForSelector('#q-q');
  ok('S-02 Lina lands on the service queue', c.url().endsWith('#/queue'), c.url());
  const menu = await c.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('S-01/S-02 customer care menu has no Database and no Dashboard', !menu.includes('database') && !menu.includes('dashboard'), menu.join(','));
  const badge = await c.evaluate(() => (document.querySelector('.side a[data-k="queue"] .badge') || {}).textContent || '0');
  const newCount = await c.evaluate(() => (document.querySelector('[data-c="new"]') || {}).textContent || '');
  ok('S-06 the queue badge equals the "New" view count', badge.replace(/\D/g, '') === newCount.replace(/\D/g, ''), `${badge} / ${newCount}`);
  const qsel = await c.$$eval('#pane .fbar select', (s) => s.map((x) => document.querySelector(`label[for="${x.id}"]`).textContent.trim()));
  ok('S-06 queue filters: priority, type, channel, owner, tour and sort', ['Priority', 'Type', 'Channel', 'Owner', 'Tour', 'Sort'].every((l) => qsel.some((x) => x.startsWith(l))), qsel.join(','));
  ok('queue: page frame (title, description, headed cards)', Object.values(await frame(c)).every(Boolean), JSON.stringify(await frame(c)));
  ok('S-19/N-08 "Log a call or message" once, top right in the top bar', (await c.textContent('#logcall')).includes('Log a call or message') && (await c.locator('a[href="#/calls"]:visible').count()) === 1);
  await shot(c, 'lina-01-queue');
  // The view and a filter are kept in the address; Back from a request returns to them.
  await c.click('.views a[data-v="new"]'); await c.waitForFunction(() => location.hash.includes('view=new'));
  await c.selectOption('#q-pri', 'High'); await c.waitForFunction(() => location.hash.includes('pri=High'));
  await c.selectOption('#q-pri', ''); await c.waitForFunction(() => !location.hash.includes('pri='));
  await c.click('.views a[data-v="open"]'); await c.waitForFunction(() => !location.hash.includes('view='));
  // 02 Route (S-05, S-03): the during-trip request is with the guide, and it says whose turn it is.
  await c.fill('#q-q', kref); await c.waitForFunction(() => /^1 of /.test(document.querySelector('#q-n').textContent));
  const rowText = await c.textContent('#q-list');
  ok('S-03 the queue says "Guide replied, still open", not "Guest replied"', rowText.includes('Guide replied, still open') && !rowText.includes('Guest replied'), rowText.replace(/\s+/g, ' ').slice(0, 200));
  ok('S-03 the queue says when the office takes over', /office takes over at \d{1,2}:\d{2}/.test(rowText));
  await c.click(`#q-list a[href="#/queue/${kref}"]`); await c.waitForSelector('#pane .facts');
  const page = await c.textContent('#pane');
  ok('S-05 the request shows the pick-up place and travellers', page.includes('Pick-up and travellers') && page.includes('2 travellers'));
  ok('S-05 the request shows the trip day', /Day 2 of 3|day 2 of 3/.test(page));
  ok('S-05 the guest card leaves out an unknown "From"', !page.includes('Not given') || !/From\s*Not given/.test(page));
  ok('S-03 the request chip and hint agree: guide replied, still open', page.includes('Guide replied, still open') && /office takes over at/.test(page) && !page.includes('Guest replied'));
  // S-04: one composer and the handling are open; the rarer actions sit under More actions, one at a time.
  ok('S-04 More actions are folded on a simple request', await c.isVisible('#mah') && await c.isHidden('#mvc'));
  await c.click('[data-more="mvc"]');
  ok('S-04 a More action opens its form and says so', await c.isVisible('#mvc') && (await c.getAttribute('[data-more="mvc"]', 'aria-expanded')) === 'true');
  if (await c.locator('[data-more="bf"]').count()) {
    await c.click('[data-more="bf"]');
    ok('S-04 only one More action is open at a time', await c.isHidden('#mvc'));
  }
  ok('request: no sideways scroll at 1440', await noSideScroll(c));
  await shot(c, 'lina-02-request-guide');
  await c.goBack(); await c.waitForSelector('#q-q');
  ok('Back from a request returns to the searched queue', (await c.inputValue('#q-q')) === kref);
  // 03 Resolve: templates suit the request (S-18), labels read as words, not "Reply: ...".
  await c.fill('#q-q', ''); await c.dispatchEvent('#q-q', 'input');
  await go(c, '#/queue/RQ-7301');
  const tpl = await c.$$eval('#pane [data-tpl]', (b) => b.map((x) => x.textContent.trim()));
  ok('S-17/S-18 the recovery case offers the apology for a poor trip, and no "Reply:" prefixes', tpl.includes('Sorry about your trip') && tpl.every((t) => !t.startsWith('Reply:')), tpl.join(' | '));
  ok('S-18 the template row says what it is', (await c.textContent('#pane')).includes('Start from a template:'));
  // 04 Recover (S-17): one way to call the guest, not two.
  const callButtons = await c.locator('#pane button, #pane a').filter({ hasText: /^Call / }).count();
  ok('S-17 the recovery page offers one call button, not two', callButtons <= 1, String(callButtons));
  await shot(c, 'lina-04-recovery');
  // A complaint opens "Ask the manager" by default (S-04).
  const complaint = psql("select reference from request where type = 'Complaint' and status <> 'Closed' and approval_status is distinct from 'Waiting' and moved_to_health_at is null order by created_at limit 1");
  if (complaint) {
    await go(c, '#/queue/' + complaint);
    ok('S-04 a complaint opens "Ask the manager" by default', (await c.getAttribute('[data-more="ef"]', 'aria-expanded')) === 'true' && await c.isVisible('#ef'));
  }
  // 05 Close: Send and wait explains the auto-close.
  ok('close: the help line explains Send and wait', (await c.textContent('#pane')).includes('auto-close'));
  // Log a call or message (S-19): one form, a channel and a priority; the outcome labels follow the channel.
  await c.click('#logcall'); await c.waitForSelector('#cc');
  ok('S-19 one form for calls and messages', (await c.textContent('#pane h1')).trim() === 'Log a call or message');
  const chans = await c.$$eval('#cc option', (o) => o.map((x) => x.value));
  ok('S-19 channel choices: phone, WhatsApp, email, website', ['Phone', 'WhatsApp', 'Email', 'Website'].every((x) => chans.includes(x)) && !chans.includes('App'), chans.join(','));
  ok('S-19 a priority to set', await c.isVisible('#cpri'));
  const outPhone = await c.textContent('#pane form');
  await c.selectOption('#cc', 'WhatsApp');
  const outWa = await c.textContent('#pane form');
  ok('S-19 the outcome wording follows the channel', outPhone !== outWa);
  // Lists Lina uses.
  await listCheck(c, 'service queue', '#/queue', 'q');
  await listCheck(c, 'reviews', '#/reviews', 'rv');
  await listCheck(c, 'departures (customer care)', '#/departures', 'dep');
  // S-15 reviews: tabs kept in the address, filters for tour, rating and draft.
  await go(c, '#/reviews', '#rv-q');
  await c.click('[data-rt="answered"]'); await c.waitForFunction(() => location.hash.includes('view=answered'));
  const rvsel = await c.$$eval('#pane .fbar select', (s) => s.map((x) => document.querySelector(`label[for="${x.id}"]`).textContent.trim()));
  ok('S-15 reviews: Needs an answer / Answered tabs with tour, rating and draft filters', rvsel.length >= 3, rvsel.join(','));
  await c.reload(); await c.waitForSelector('#rv-q');
  ok('S-15 the Answered tab is kept in the address', (await c.getAttribute('[data-rt="answered"]', 'aria-current')) === 'page');
  await c.close();

  // ======================= Hassan (managing director), journeys A and B =======================
  const m = await newPage();
  await m.goto(base + '/staff.html'); await m.waitForSelector('#em');
  ok('S-26 the sign-in page has no link out to the traveller site', !(await m.locator('#f ~ * a, .login a').filter({ hasText: /Traveller site/ }).count()));
  // S-25: the skip link is the first thing the keyboard reaches, and it moves the focus to the page content.
  ok('S-25 a skip link comes first in the page', await m.evaluate(() => document.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')?.id === 'skip'));
  await m.fill('#em', 'hassan.omar@auctours.example'); await m.fill('#pw', MD_PW); await m.click('#f button[type=submit]'); await m.waitForSelector('.side');
  await m.focus('#skip'); await m.keyboard.press('Enter');
  ok('S-25 the skip link moves the focus to the page content', await m.evaluate(() => document.activeElement && document.activeElement.id === 'pane'));
  const mmenu = await m.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('the Database page is gone from the menu', !mmenu.includes('database'), mmenu.join(','));
  await m.evaluate(() => { location.hash = '#/database'; }); await m.waitForFunction(() => location.hash === '#/dashboard');
  ok('the old Database address goes home', m.url().endsWith('#/dashboard'), m.url());
  // A1 Design (S-21, S-22)
  await listCheck(m, 'tour design', '#/design', 'ds');
  await go(m, '#/design', '#ds-q');
  await m.click('[data-dv="draft"]'); await m.waitForFunction(() => location.hash.includes('view=draft'));
  ok('S-22 the tour view is kept in the address', (await qsGet(m, 'view')) === 'draft');
  await m.click('[data-dv="all"]');
  const tourLink = m.locator('#ds-list a[href^="#/design/"]').first();
  if (await tourLink.count()) {
    await tourLink.click(); await m.waitForSelector('#cksum');
    const ck = await m.textContent('#pane');
    ok('S-21 the publish checklist leads with what fails, or says it is ready', /Ready to publish: all \d+ checks passed/.test(ck) || (await m.locator('#ckt').count()) > 0);
    await shot(m, 'hassan-a1-design');
  }
  // A2 Prepare (S-07..S-12)
  await listCheck(m, 'departures', '#/departures', 'dep');
  await go(m, '#/departures', '#dep-q');
  const wraps = await m.$$eval('#deptable td.acts .btn', (b) => b.filter((x) => x.getBoundingClientRect().height > 50).length);
  ok('S-07 the Open buttons do not wrap', wraps === 0, String(wraps));
  const st = await m.$$eval('#deptable td:first-child .chip', (c) => [...new Set(c.map((x) => x.textContent.replace(/\s+/g, ' ').trim()))]);
  ok('S-09 departure status chips use plain words', st.every((s) => /^(Open for booking|Going ahead|Running now|Finished|Cancelled)/.test(s)), st.join(' | '));
  const dsel = await m.$$eval('#pane .fbar select, #pane .fbar input[type=date], #pane .fbar .fchip', (s) => s.length);
  ok('S-08 departures: tour, status, dates and chips (needs a guide, below minimum)', dsel >= 6, String(dsel));
  ok('S-12 Add a departure is folded behind a button', await m.isHidden('#addf') && (await m.getAttribute('#addb', 'aria-expanded')) === 'false');
  await m.click('#addb');
  ok('S-12 the add form opens from its button', await m.isVisible('#addf') && (await m.getAttribute('#addb', 'aria-expanded')) === 'true');
  await m.click('#addx');
  // The legacy "below minimum" address still works, now as a visible chip.
  await go(m, '#/departures?view=below', '#dep-q');
  ok('S-08 the old "below minimum" address turns on the visible chip', await m.evaluate(() => { const c = document.querySelector('.fbar [data-fk="min"]'); return !!c && c.checked; }));
  await m.fill('#dep-q', 'Siwa'); await m.waitForFunction(() => location.hash.includes('q=Siwa'));
  await go(m, '#/departures', '#dep-q'); await m.fill('#dep-q', 'Siwa'); await m.waitForFunction(() => location.hash.includes('q=Siwa'));
  const depLink = m.locator('#deptable td.acts a').first();
  await depLink.click(); await m.waitForSelector('.ptabs');
  const tabs = await m.$$eval('.ptabs [role=tab]', (t) => t.map((x) => x.textContent.replace(/\s+\d+$/, '').trim()));
  ok('S-10 the departure page has tabs: overview, go-ahead and safety, guide, guests, preparation', tabs.length === 5, tabs.join(' | '));
  ok('S-10 overview lists what needs doing', (await m.textContent('#tp-overview')).length > 20);
  await m.click('#tb-prep'); await m.waitForFunction(() => location.hash.includes('tab=prep'));
  ok('S-10 the open tab is kept in the address', (await qsGet(m, 'tab')) === 'prep' && await m.isVisible('#tp-prep') && await m.isHidden('#tp-overview'));
  await m.focus('#tb-prep'); await m.keyboard.press('ArrowLeft');
  ok('S-10 arrow keys move between tabs', await m.evaluate(() => document.activeElement.id === 'tb-guests' && document.activeElement.getAttribute('aria-selected') === 'true'));
  await m.click('#tb-prep');
  ok('S-11 the preparation checklist has labelled fields per item', (await m.locator('#pbody [data-row]').count()) === 0 || await m.evaluate(() => [...document.querySelectorAll('#pbody [data-row] select, #pbody [data-row] input')].every((e) => e.labels && e.labels.length)));
  ok('departure: no sideways scroll at 1440', await noSideScroll(m));
  await shot(m, 'hassan-a2-departure-prep');
  await m.goBack(); await m.waitForSelector('#dep-q');
  ok('Back from a departure returns to the searched list', (await m.inputValue('#dep-q')) === 'Siwa', await m.inputValue('#dep-q'));
  // A3 Monitor: the dashboard and the running trip.
  await go(m, '#/dashboard', '[data-dash]');
  ok('monitor: the dashboard opens', await m.isVisible('[data-dash]'));
  // A4 / B3 Act: approvals (S-16)
  await listCheck(m, 'approvals', '#/approvals', 'ap');
  await go(m, '#/approvals', '#ap-q');
  ok('S-16 approvals: type and sort, tabs with counts', await m.isVisible('#akind') && await m.isVisible('#asort') && (await m.locator('[data-tab] [data-ac]').count()) === 3);
  await m.click('[data-tab="Approved"]'); await m.waitForFunction(() => location.hash.includes('view=Approved'));
  await m.reload(); await m.waitForSelector('#ap-q');
  ok('S-16 the approvals tab is kept in the address', (await m.getAttribute('[data-tab="Approved"]', 'aria-current')) === 'page' || (await m.getAttribute('[data-tab="Approved"]', 'aria-selected')) === 'true');
  await shot(m, 'hassan-b3-approvals');
  // B4 Respond: reviews and the recovery case.
  await listCheck(m, 'reviews (managing director)', '#/reviews', 'rv');
  // Manage: settings lists (S-13, S-14, S-20) and suppliers.
  await listCheck(m, 'staff and roles', '#/settings/staff', 'st');
  ok('S-20 adding a person is folded behind a button', await m.isHidden('#addf'));
  const roles = await m.$$eval('#ar option', (o) => o.map((x) => x.textContent));
  ok('Reviewer is no longer offered as a role for new staff', roles.length >= 3 && !roles.includes('Reviewer'), roles.join(','));
  await listCheck(m, 'guides', '#/settings/guides', 'gd');
  ok('S-14 guides read as a list, one edit form at a time', (await m.locator('#gd-list form[data-guide]').count()) === 0 && (await m.locator('[data-gedit]').count()) > 0);
  await m.locator('[data-gedit]').first().click(); await m.waitForSelector('#gedit form[data-guide]');
  ok('S-14 Edit opens one guide and keeps it in the address', (await m.locator('form[data-guide]').count()) === 1 && !!(await qsGet(m, 'open')));
  await listCheck(m, 'suppliers', '#/settings/suppliers', 'su');
  await listCheck(m, 'message templates', '#/settings/templates', 'tp');
  ok('S-13 templates: a list grouped by who reads it, and an edit panel', (await m.locator('#tp-list .tpick').count()) >= 10 && (await m.locator('#tp-list .tgroup').count()) >= 2);
  await m.locator('#tp-list .tpick').first().click(); await m.waitForSelector('#tp-edit form[data-code]');
  ok('S-13 picking a template opens it beside the list, kept in the address', await m.isVisible('#tpb') && !!(await qsGet(m, 'open')));
  await m.reload(); await m.waitForSelector('#tp-edit form[data-code]');
  ok('S-13 the open template survives a reload', await m.isVisible('#tpb'));
  // B5 Track: This week links into the filtered departures.
  await go(m, '#/week');
  ok('track: This week opens', (await m.textContent('#pane h1')).length > 0);
  // Consistency on every page at 1024: no sideways scroll, a description under the title, 44 px buttons.
  const m2 = await newPage(1024, 800);
  await signIn(m2, 'hassan.omar@auctours.example', MD_PW);
  for (const h of ['#/dashboard', '#/week', '#/approvals', '#/queue', '#/queue/RQ-7301', '#/reviews', '#/departures', '#/design', '#/settings', '#/settings/staff', '#/settings/guides', '#/settings/suppliers', '#/settings/templates', '#/calls', '#/me']) {
    await go(m2, h, h === '#/dashboard' ? '[data-dash]' : '#pane h1');
    const f = await frame(m2);
    const small = await m2.$$eval('#pane .btn', (b) => b.filter((x) => x.offsetParent && x.getBoundingClientRect().height < 43.5).map((x) => x.textContent.trim().slice(0, 30)));
    ok(`1024 ${h}: no sideways scroll, one title with a description, 44 px buttons`, (await noSideScroll(m2)) && f.one && (h === '#/dashboard' || f.lede) && small.length === 0, JSON.stringify(f) + ' ' + small.join(','));
  }
  await shot(m2, 'hassan-1024-calls');
  await m2.close();
  await m.close();

  // ======================= Salma (health team), S-01 and S-23 =======================
  const ht = await newPage();
  await signIn(ht, 'salma.nabil@auctours.example', HT_PW);
  await ht.waitForSelector('#hq-q');
  ok('S-01 the health team lands on Health questions', ht.url().endsWith('#/health'), ht.url());
  const hmenu = await ht.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('S-01 the health team menu holds only Health questions', hmenu.length === 1 && hmenu[0] === 'health', hmenu.join(','));
  await listCheck(ht, 'health questions', '#/health', 'hq');
  // S-23: each question opens on its own page with the answer form.
  const ask = await call('POST', '/health-questions', { name: 'Journey Asker', email: 'journey.asker@example.com', topic: 'Medication and travel', question: 'Can I travel with my insulin in the desert heat?', consent: true });
  await ht.reload(); await ht.waitForSelector('#hq-q');
  const open = ht.locator('#hq-list a[href^="#/health/HQ-"]').first();
  if (await open.count()) {
    const href = await open.getAttribute('href');
    await open.click(); await ht.waitForSelector('form[data-ref] textarea');
    ok('S-23 a health question opens on its own page with the answer form', ht.url().endsWith(href) && await ht.isVisible('form[data-ref] textarea'));
    ok('S-23 the question card has the focus', await ht.evaluate(() => document.activeElement && document.activeElement.id.startsWith('q-')));
    await shot(ht, 'salma-question');
    await ht.goBack(); await ht.waitForSelector('#hq-q');
    ok('S-23 Back returns to the list', ht.url().includes('#/health') && !/HQ-/.test(ht.url()));
  } else ok('S-23 a health question to open', false, `ask: ${ask.status}`);
  await ht.close();
  // ======================= Independent recheck of 6 Dec (ux_recheck_6Dec.md, N-xx) =======================
  const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const rx = await newPage();
  await signIn(rx, 'hassan.omar@auctours.example', MD_PW);
  // N-01: rail badges pass WCAG AA (4.5:1) for their small bold text, expanded and collapsed.
  const badgeRatios = await rx.evaluate(() => [...document.querySelectorAll('.side a:not([aria-current]) .badge')].map((b) => { const s = getComputedStyle(b); return [s.color, s.backgroundColor]; }));
  ok('N-01 rail badges are at least 4.5:1', badgeRatios.length >= 2 && badgeRatios.every(([f, bg]) => ratio(f, bg) >= 4.5), badgeRatios.map(([f, bg]) => ratio(f, bg).toFixed(2)).join(','));
  // N-07: the running trip reads "Running now", one decimal for scores, 44px card links.
  // The running trip (fixture) started yesterday, Cairo time.
  const runDay = new Date(Date.now() - 864e5).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
  await go(rx, '#/week', '#headline');
  const runRow = await rx.evaluate((rd) => [...document.querySelectorAll('#pane table tbody tr')].find((r) => r.textContent.includes(rd))?.textContent || '', runDay);
  ok('N-07 the running trip says "Running now", not "Below minimum"', runRow.includes('Running now') && !runRow.includes('Below minimum'), runRow.slice(0, 120));
  ok('N-07 scores with one decimal', !/\d\.\d\d of 5/.test(await rx.textContent('#pane')));
  ok('N-07 card links on the week page are 44 px tall', await rx.evaluate(() => [...document.querySelectorAll('#pane .card > .row.spread > a, #pane .kpi a')].every((a) => a.getBoundingClientRect().height >= 44)));
  ok('N-05 week: trips without costs say "Not recorded", never EGP 0 as a cost', (await rx.textContent('#pane table')).includes('Not recorded'));
  await shot(rx, 'recheck-week');
  // N-09 / N-10 / N-11: departures list and page.
  await go(rx, '#/departures', '#deptable tbody tr');
  const prepCol = await rx.$$eval('#deptable tbody tr', (rs) => rs.map((r) => r.textContent));
  ok('N-10 preparation reads "Suppliers n of m", never "booked"', prepCol.some((t) => /Suppliers \d+ of \d+/.test(t)) && !prepCol.some((t) => /\d of \d booked/.test(t)));
  ok('N-10 the running trip has no supplier chip', !/Suppliers/.test(prepCol.find((t) => t.includes(runDay)) || 'Suppliers'));
  const fb = await rx.evaluate(() => { const ins = [...document.querySelectorAll('.fbar input[type=search], .fbar select, .fbar input[type=date]')].filter((e) => e.getBoundingClientRect().top < 9999); const d = [...document.querySelectorAll('.fbar input[type=date]')].map((e) => e.getBoundingClientRect().top);
    const row1 = ins.filter((e) => Math.abs(e.getBoundingClientRect().top - ins[0].getBoundingClientRect().top) < 30); return { sameBottom: row1.every((e) => Math.abs(e.getBoundingClientRect().bottom - row1[0].getBoundingClientRect().bottom) < 2), datesTogether: d.length === 2 && d[0] === d[1] }; });
  ok('N-11 filter fields line up at the bottom, and the date pair stays together', fb.sameBottom && fb.datesTogether, JSON.stringify(fb));
  const depId = psql("select t.id from trip t join tour o on o.id = t.tour_id where o.code = 'wb' and t.start_date = '2026-12-10'");
  await go(rx, `#/departures/${depId}?tab=go`, '#sff');
  ok('N-09 the header says travellers, the Guests tab says bookings', (await rx.textContent('#pane .facts')).includes('Travellers booked') && /\d+ bookings?/.test(await rx.textContent('#tb-guests')));
  // N-03: no safety result chosen for you; Save waits for a choice and says why.
  ok('N-03 no safety result is preselected', (await rx.locator('#sff input[name="sfs"]:checked').count()) === 0);
  ok('N-03 Save check is disabled until a result is chosen, with the reason', await rx.isDisabled('#sfsave') && (await rx.textContent('#sfr')).includes('Choose a result'));
  await rx.check('#sff input[name="sfs"][value="OK"]');
  ok('N-03 choosing a result enables Save', await rx.isEnabled('#sfsave') && await rx.isHidden('#sfr'));
  await rx.click('#sfsave'); await rx.waitForSelector('#sfm .note.ok');
  ok('N-03 the chosen result is saved', (await rx.textContent('#sff')).includes('checked') && (await rx.locator('#sff input[name="sfs"]:checked').count()) === 0);
  await shot(rx, 'recheck-safety');
  // N-20: waiting time in words on Approvals.
  await go(rx, '#/approvals', '.arow');
  ok('N-20 approvals say "waiting n days/hours", not "2 d."', /waiting \d+ (minute|hour|day)s?\./.test(await rx.textContent('#pane')) && !/waiting \d+ (d|h|min)\./.test(await rx.textContent('#pane')));
  // N-21: numbered sections in Tour design, and a live tour with a failing check is flagged in the list.
  await go(rx, '#/design', '#ds-list article');
  const heCard = await rx.evaluate(() => [...document.querySelectorAll('#ds-list article')].find((a) => a.textContent.includes('Safaga'))?.textContent || '');
  ok('N-21 a published tour missing its inclusions is flagged in the list', heCard.includes('In Explore but incomplete') && heCard.includes('List what is included'), heCard.slice(0, 160));
  await go(rx, '#/design/he', '#b5');
  ok('N-21 every Tour design section is numbered (5 is inclusions, 6 Check and publish)', (await rx.textContent('#b5')).startsWith('5.') && (await rx.textContent('#b6')).startsWith('6.'));
  // N-18: the managing director is not told to ask the managing director.
  await go(rx, '#/me', '#mpf');
  ok('N-18 the MD changes his work email in Admin settings', (await rx.textContent('#me-mail-h')).includes('Admin settings') && !(await rx.textContent('#me-mail-h')).includes('managing director changes'));
  await rx.close();
  // Customer care: N-04 (Status reads like the chip), N-19 (no dead Call button).
  const rc = await newPage();
  await signIn(rc, 'lina.emad@auctours.example', CC_PW);
  await go(rc, `#/queue/${kref}`, '#hs');
  const sel = await rc.evaluate(() => document.querySelector('#hs').selectedOptions[0].textContent);
  ok('N-04 guide replied: the Status select reads like the chip, with "Now with"', sel === 'Guide replied, still open' && (await rc.textContent('#pane .chips')).includes('Guide replied, still open') && (await rc.textContent('#hnow')).includes('trip guide'), sel);
  await go(rc, '#/queue/RQ-7301', '#hs');
  const sel2 = await rc.evaluate(() => document.querySelector('#hs').selectedOptions[0].textContent);
  ok('N-04 with the manager: the Status select says so too', sel2 === 'With the manager' && (await rc.textContent('#hnow')).includes('managing director'), sel2);
  ok('N-19 no phone: Call is disabled (looks it) and "Write to ... instead" is offered', await rc.isDisabled('#mrh ~ .row button[disabled], section[aria-labelledby="mrh"] button[disabled]') && await rc.evaluate(() => { const b = document.querySelector('section[aria-labelledby="mrh"] button[disabled], #mf button[disabled]'); return getComputedStyle(b).cursor === 'not-allowed'; }));
  await rc.click('[data-write]'); ok('N-19 "Write to ... instead" goes to the reply box', await rc.evaluate(() => document.activeElement.id === 'rm'));
  await shot(rc, 'recheck-recovery');
  await rc.close();
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0] + ' at ' + ((e.stack || '').match(/flows_journeys_staff\.mjs:\d+/) || [''])[0]); }
ok('no browser dialogs', dialogs.length === 0, dialogs.join(' | '));
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
