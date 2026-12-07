// Click-through for the console shell and guide app clarity: the navigation rail (collapse, expand, remembered,
// tooltips on hover and keyboard focus, arrow keys), the account menu, "Log a call" in the top bar, first-run tips per
// role (once per staff member, "Show tips again"), page descriptions, every page reachable from the menu for each role,
// and the guide app's tips and bottom bar. No horizontal scroll at 1024 and 1440 wide (390 on the guide's phone).
// Usage: node tests/e2e/flows_shell.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql
// and the staff passwords in E2E_MD_PW, E2E_CC_PW, E2E_HT_PW, E2E_GD_PW, E2E_RV_PW (as in tests/run-all.sh).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [], dialogs = [];
const newPage = async (w = 1440, h = 900) => {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p;
};
const signIn = async (pg, email, pw) => { await pg.goto(base + '/staff.html'); await pg.waitForSelector('#em'); await pg.fill('#em', email); await pg.fill('#pw', pw); await pg.click('#f button[type=submit]'); await pg.waitForSelector('.side'); };
const signOut = async (pg) => { await pg.click('#acctb'); await pg.click('#out'); await pg.waitForSelector('#em'); };
const loaded = (pg) => pg.waitForFunction(() => document.querySelector('#pane h1') && !document.querySelector('#pane .loading'), null, { timeout: 15000 });
// Opens a page from the rail and waits until that page (not the one before it) has finished loading.
const openFromMenu = async (pg, k) => {
  await pg.click(`.side a[data-k="${k}"]`);
  await pg.waitForFunction((k) => { const a = document.querySelector('.side a[aria-current="page"]'); return a && (k === 'dashboard' || (a.dataset.k === k && location.hash === '#/' + k)) && document.querySelector('#pane h1') && !document.querySelector('#pane .loading') && !document.querySelector('[data-dash].busy'); }, k, { timeout: 15000 });
  // Choosing the page you are on loads it again: wait for that to settle too.
  await pg.waitForTimeout(150); await pg.waitForFunction(() => !document.querySelector('#pane .loading') && !document.querySelector('[data-dash].busy'), null, { timeout: 15000 });
};
const noScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const tipText = (pg) => pg.textContent('.tip');
const waitTip = (pg) => pg.waitForSelector('.tip', { timeout: 4000 }).then(() => true, () => false);
// Steps through every tip with Next, then Done; returns the counts seen ("Tip 1 of 6" ...).
const walkTips = async (pg) => {
  const seen = [];
  for (let i = 0; i < 8 && await pg.locator('.tip').count(); i++) { seen.push((await pg.textContent('.tip-c')).trim()); await pg.click('.tip [data-t=next]'); await pg.waitForTimeout(80); }
  return seen;
};
// The page's one-line description sits right under its title.
const hasLede = (pg) => pg.evaluate(() => !!document.querySelector('#pane > h1 + p.muted, #pane > .row:has(> h1) + p.muted, #pane .phead + p.muted'));
// A page that failed to open shows only an error notice where the page should be.
const paneBroken = (pg) => pg.evaluate(() => { const p = document.querySelector('#pane'); return !p || !!p.querySelector(':scope > .note.bad:first-child'); });
const PW = { md: process.env.E2E_MD_PW, cc: process.env.E2E_CC_PW, ht: process.env.E2E_HT_PW, gd: process.env.E2E_GD_PW, rv: process.env.E2E_RV_PW };

try {
  // ---------- Managing director, 1440: first-run tips, then the rail ----------
  const m = await newPage();
  await signIn(m, 'hassan.omar@auctours.example', PW.md);
  ok('md: first-run tips start on first sign-in', await waitTip(m));
  ok('md: tip is a labelled dialog with a step counter', (await m.getAttribute('.tip', 'role')) === 'dialog' && (await m.textContent('.tip-c')).trim() === 'Tip 1 of 6' && (await m.locator('.tip-ring').count()) === 1);
  ok('md: focus moves into the tip', await m.evaluate(() => !!document.activeElement.closest('.tip')));
  ok('md: first tip points at the dashboard', (await tipText(m)).includes('dashboard'));
  await m.screenshot({ path: shots + '/sh01-md-tip.png' });
  await m.click('.tip [data-t=next]');
  ok('md: Next goes to tip 2', (await m.textContent('.tip-c')).trim() === 'Tip 2 of 6' && (await tipText(m)).includes('Approvals'));
  await m.click('.tip [data-t=back]');
  ok('md: Back goes to tip 1', (await m.textContent('.tip-c')).trim() === 'Tip 1 of 6');
  await m.keyboard.press('Tab'); await m.keyboard.press('Tab'); await m.keyboard.press('Tab');
  ok('md: Tab stays inside the tip', await m.evaluate(() => !!document.activeElement.closest('.tip')));
  const steps = await walkTips(m);
  ok('md: six tips, Done closes them', steps.length === 6 && steps[5] === 'Tip 6 of 6' && (await m.locator('.tip, .tip-ring').count()) === 0, steps.join(', '));
  await m.reload(); await m.waitForSelector('.side'); await m.waitForTimeout(1000);
  ok('md: tips show once', (await m.locator('.tip').count()) === 0);

  // Rail: expanded at 1440, grouped, active item marked by more than colour.
  ok('md 1440: rail starts expanded', (await m.getAttribute('#railt', 'aria-expanded')) === 'true' && !(await m.getAttribute('#console', 'class')).includes('rail-min') && await m.isVisible('.side a[data-k="departures"] .lbl'));
  ok('md: rail groups', JSON.stringify(await m.$$eval('.side .rail-h', (e) => e.map((x) => x.textContent))) === JSON.stringify(['Today', 'Customers', 'Tours', 'Manage']));
  ok('md: Dashboard is the first item, with an icon', (await m.getAttribute('.side a >> nth=0', 'data-k')) === 'dashboard' && (await m.locator('.side a[data-k="dashboard"] svg').count()) === 1);
  ok('md: every rail item has an icon and a name', await m.$$eval('.side a', (as) => as.every((a) => a.querySelector('svg.ic') && a.getAttribute('aria-label'))));
  ok('md: Log a phone call is not in the menu', (await m.locator('.side a[href="#/calls"]').count()) === 0 && await m.isVisible('#logcall'));
  const mark = await m.evaluate(() => { const a = document.querySelector('.side a[aria-current="page"]'); return a && getComputedStyle(a, '::before').content !== 'none' && getComputedStyle(a).fontWeight >= 700; });
  ok('md: active item has a side marker and bold text', mark);
  await m.waitForSelector('.side .badge', { timeout: 5000 }).catch(() => {});
  ok('md: counts show in the menu', (await m.locator('.side .badge').count()) >= 1);
  ok('md 1440: no horizontal scroll', await noScroll(m));
  await m.screenshot({ path: shots + '/sh02-md-1440-expanded.png' });

  // Collapse: remembered, tooltips on hover and on keyboard focus, badges still visible.
  await m.click('#railt');
  ok('collapse: aria-expanded false, icons only', (await m.getAttribute('#railt', 'aria-expanded')) === 'false' && (await m.getAttribute('#console', 'class')).includes('rail-min') && !(await m.isVisible('.side a[data-k="departures"] .lbl')));
  ok('collapse: focus stays on the toggle', await m.evaluate(() => document.activeElement.id === 'railt'));
  ok('collapse: items keep their names', await m.$$eval('.side a', (as) => as.every((a) => (a.getAttribute('aria-label') || '').length > 3)));
  ok('collapse: counts still visible', (await m.locator('.side .badge').count()) >= 1 && await m.locator('.side .badge').first().isVisible());
  await m.reload(); await m.waitForSelector('.side');
  ok('collapse is remembered', (await m.getAttribute('#railt', 'aria-expanded')) === 'false' && (await m.getAttribute('#console', 'class')).includes('rail-min'));
  await m.hover('.side a[data-k="reviews"]');
  await m.waitForTimeout(250);
  ok('tooltip on hover shows the full name', await m.isVisible('.side a[data-k="reviews"] .lbl') && (await m.textContent('.side a[data-k="reviews"] .lbl')) === 'Reviews');
  await m.screenshot({ path: shots + '/sh03-md-1440-collapsed-tooltip.png' });
  await m.mouse.move(900, 600);
  await m.focus('.side a[data-k="queue"]'); await m.keyboard.press('ArrowDown'); await m.waitForTimeout(250);
  ok('arrow keys move through the menu', await m.evaluate(() => document.activeElement.dataset.k === 'reviews'));
  ok('tooltip on keyboard focus', await m.isVisible('.side a[data-k="reviews"] .lbl'));
  await m.keyboard.press('ArrowUp'); await m.keyboard.press('ArrowUp');
  ok('arrow up moves back', await m.evaluate(() => document.activeElement.dataset.k === 'approvals'));
  // Waits for the new page itself: the address changes a moment before the page is drawn.
  await m.keyboard.press('Enter'); await m.waitForURL(/#\/approvals/); await m.waitForSelector('#ap-q'); await loaded(m);
  ok('Enter opens the page and marks it current', (await m.getAttribute('.side a[data-k="approvals"]', 'aria-current')) === 'page');
  await m.keyboard.press('Tab');
  await m.click('#railt');
  ok('expand again', (await m.getAttribute('#railt', 'aria-expanded')) === 'true' && await m.isVisible('.side a[data-k="approvals"] .lbl'));

  // Account menu: opens, focus inside, arrows, Esc closes and returns focus.
  await m.click('#acctb');
  ok('account menu opens with focus on its first item', (await m.getAttribute('#acctb', 'aria-expanded')) === 'true' && await m.isVisible('#acctm') && await m.evaluate(() => document.activeElement.getAttribute('href') === '#/me'));
  ok('account button: initials, name and role', (await m.textContent('#acctb .av')).trim() === 'HO' && (await m.textContent('#acctb')).includes('Managing Director'));
  ok('account menu: My settings, Show tips again, Sign out', await m.isVisible('#acctm a[href="#/me"]') && await m.isVisible('#tipsb') && await m.isVisible('#out'));
  await m.screenshot({ path: shots + '/sh04-md-account-menu.png' });
  await m.keyboard.press('ArrowDown');
  ok('arrow keys move in the account menu', await m.evaluate(() => document.activeElement.id === 'tipsb'));
  await m.keyboard.press('Escape');
  ok('Esc closes the account menu and returns focus', !(await m.isVisible('#acctm')) && (await m.getAttribute('#acctb', 'aria-expanded')) === 'false' && await m.evaluate(() => document.activeElement.id === 'acctb'));
  await m.click('#acctb'); await m.click('#pane h1');
  ok('a click outside closes the account menu', !(await m.isVisible('#acctm')));

  // Show tips again.
  await m.click('#acctb'); await m.click('#tipsb');
  ok('Show tips again starts the tips', await waitTip(m) && (await m.textContent('.tip-c')).trim() === 'Tip 1 of 6');
  await m.keyboard.press('Escape');
  ok('Esc skips the tips', (await m.locator('.tip, .tip-ring').count()) === 0);

  // Every page in the menu opens, with a one-line description, and no horizontal scroll at 1440.
  const mdPages = await m.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('md: every page in the menu, in groups', JSON.stringify(mdPages) === JSON.stringify(['dashboard', 'week', 'approvals', 'queue', 'reviews', 'departures', 'design', 'settings']), mdPages.join(','));
  for (const k of mdPages) {
    await openFromMenu(m, k);
    const st = [!(await paneBroken(m)), k === 'dashboard' || await hasLede(m), await noScroll(m)]; // the dashboard has no description line on purpose (one calm screen, 7 Dec)
    ok(`md: ${k} opens from the menu`, st.every(Boolean), `${await m.textContent('#pane h1')} ${st.join(' ')}`);
  }
  await openFromMenu(m, 'settings');
  for (const v of ['rules', 'staff', 'guides', 'suppliers', 'templates']) {
    await m.click(`.views a[href="#/settings/${v}"]`); await m.waitForURL(new RegExp('#/settings/' + v)); await loaded(m);
    ok(`md: Admin settings, ${v}`, !(await paneBroken(m)) && (await m.getAttribute('.side a[data-k="settings"]', 'aria-current')) === 'page');
  }
  await m.click('#logcall'); await m.waitForSelector('#cq');
  ok('md: Log a call opens the call log', (await m.textContent('#pane h1')) === 'Log a call or message' && await hasLede(m));
  await m.click('#acctb'); await m.click('#acctm a[href="#/me"]'); await m.waitForSelector('#mpf');
  ok('md: My settings from the account menu', (await m.textContent('#pane h1')) === 'My settings' && await hasLede(m));
  await m.click('.side a[data-k="queue"]'); await m.waitForSelector('#q-q');
  ok('service queue: Log a call or message shows once, in the top bar (N-08)', (await m.locator('#pane a[href="#/calls"]').count()) === 0 && (await m.locator('#logcall:visible').count()) === 1);

  // ---------- Managing director at 1024: starts as icons, no horizontal scroll ----------
  const m2 = await newPage(1024, 768);
  await signIn(m2, 'hassan.omar@auctours.example', PW.md);
  ok('md 1024: tips show on a new computer too', await waitTip(m2));
  const box = await m2.locator('.tip').boundingBox();
  ok('md 1024: the tip fits on screen', box.x >= 0 && box.y >= 0 && box.x + box.width <= 1024 && box.y + box.height <= 768);
  await m2.screenshot({ path: shots + '/sh05-md-1024-tip.png' });
  await m2.keyboard.press('Escape');
  ok('md 1024: rail starts collapsed', (await m2.getAttribute('#railt', 'aria-expanded')) === 'false');
  for (const k of ['departures', 'queue', 'design', 'week']) { await openFromMenu(m2, k); ok(`md 1024: ${k} has no horizontal scroll`, await noScroll(m2)); }
  await m2.screenshot({ path: shots + '/sh06-md-1024-collapsed.png' });
  await m2.click('#railt');
  ok('md 1024: expands on request', await m2.isVisible('.side a[data-k="week"] .lbl') && await noScroll(m2));
  await m2.screenshot({ path: shots + '/sh07-md-1024-expanded.png' });

  // ---------- Customer care: tips, page tips on the queue and a request ----------
  const c = await newPage();
  await signIn(c, 'lina.emad@auctours.example', PW.cc);
  ok('cc: tips start', await waitTip(c));
  ok('cc: first tip is the service queue', (await tipText(c)).includes('service queue') && (await c.textContent('.tip-c')).trim() === 'Tip 1 of 5');
  await c.click('.tip [data-t=next]');
  ok('cc: second tip is Log a call', (await tipText(c)).includes('Log it'));
  await c.screenshot({ path: shots + '/sh08-cc-tip-call.png' });
  ok('cc: five tips', (await walkTips(c)).length === 4);
  await openFromMenu(c, 'queue');
  ok('cc: the queue shows its own tip the first time', await waitTip(c) && (await tipText(c)).includes('whose turn it is'));
  await c.screenshot({ path: shots + '/sh09-cc-queue-tip.png' });
  await walkTips(c);
  const firstReq = c.locator('#q-list a[href^="#/queue/"]').first();
  if (await firstReq.count()) {
    await firstReq.click(); await c.waitForSelector('#rf');
    ok('cc: a request page shows the reply templates tip', await waitTip(c) && (await tipText(c)).includes('template'));
    await c.keyboard.press('Escape');
  }
  const ccPages = await c.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('cc: no admin pages in the menu', !ccPages.includes('settings') && !ccPages.includes('week') && !ccPages.includes('database') && ccPages.includes('queue'), ccPages.join(','));
  for (const k of ccPages) { await openFromMenu(c, k); ok(`cc: ${k} opens from the menu`, !(await paneBroken(c)) && await hasLede(c) && await noScroll(c)); }
  await c.click('#logcall'); await c.waitForSelector('#cq');
  ok('cc: Log a call reaches the call log', (await c.textContent('#pane h1')) === 'Log a call or message');
  await signOut(c); await c.fill('#em', 'lina.emad@auctours.example'); await c.fill('#pw', PW.cc); await c.click('#f button[type=submit]'); await c.waitForSelector('.side'); await c.waitForTimeout(1000);
  ok('cc: tips do not show at the next sign-in', (await c.locator('.tip').count()) === 0);
  await c.setViewportSize({ width: 1024, height: 768 }); await c.reload(); await c.waitForSelector('.side'); await loaded(c);
  ok('cc 1024: no horizontal scroll', await noScroll(c));
  await c.screenshot({ path: shots + '/sh10-cc-1024.png' });

  // ---------- Health team: only Health questions, own tips ----------
  if (PW.ht) {
    const h = await newPage();
    await signIn(h, 'salma.nabil@auctours.example', PW.ht);
    ok('health team lands on Health questions', h.url().includes('#/health') && (await h.textContent('#pane h1')) === 'Health questions');
    ok('health team: tips start', await waitTip(h) && (await tipText(h)).includes('Health questions'));
    await h.screenshot({ path: shots + '/sh11-ht-tip.png' });
    const n = (await walkTips(h)).length;
    ok('health team: 3 or 4 tips', n >= 3 && n <= 4, String(n));
    const htPages = await h.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
    ok('health team: menu has the pages the role can open', JSON.stringify(htPages) === '["health"]' && (await h.locator('#logcall').count()) === 0, htPages.join(','));
    await h.evaluate(() => { location.hash = '#/departures'; }); await loaded(h);
    ok('health team: other pages lead back to Health questions', h.url().includes('#/health') && !(await paneBroken(h)));
    ok('health team: no horizontal scroll', await noScroll(h));
  }

  // ---------- Reviewer: no console access since the Database page was retired (6 Dec) ----------
  if (PW.rv) {
    const r = await newPage(1024, 768);
    await r.goto(base + '/staff.html'); await r.waitForSelector('#em');
    await r.fill('#em', 'reviewer@auctours.example'); await r.fill('#pw', PW.rv); await r.click('#f button[type=submit]'); await r.waitForSelector('.note.bad');
    ok('reviewer: sign-in refused, no menu, no tips', (await r.textContent('#msg')).includes('This account has no console access.') && (await r.locator('.side, .tip').count()) === 0);
  }

  // ---------- Guide app on a phone ----------
  const g = await newPage(390, 844);
  await g.goto(base + '/guide.html'); await g.waitForSelector('#em');
  await g.fill('#em', 'karim.mansour@auctours.example'); await g.fill('#pw', PW.gd); await g.click('button[type=submit]'); await g.waitForSelector('#ml');
  ok('guide: tips start on first sign-in', await waitTip(g));
  ok('guide: first tip is today\'s trip', (await tipText(g)).includes('Today\'s trip') && (await g.textContent('.tip-c')).trim() === 'Tip 1 of 6');
  ok('guide: focus moves into the tip', await g.evaluate(() => !!document.activeElement.closest('.tip')));
  const gb = await g.locator('.tip').boundingBox();
  ok('guide: tip fits the phone screen', gb.x >= 0 && gb.x + gb.width <= 390);
  await g.screenshot({ path: shots + '/sh12-guide-tip.png' });
  const gsteps = await walkTips(g);
  ok('guide: milestones, problem, signal, bottom bar and profile tips', gsteps.length === 6, gsteps.join(', '));
  ok('guide: page description under the title', await g.evaluate(() => !!document.querySelector('#app .row:has(> h1) + p.muted')));
  ok('guide: bottom bar with icons', (await g.locator('#gnav svg').count()) === 4 && (await g.locator('#gnav a[href="#/settings"]').count()) === 0 && (await g.getAttribute('#gnav a[href="#/"]', 'aria-current')) === 'page');
  ok('guide: signal status in the header', (await g.textContent('#sync')).includes('All sent'));
  await g.click('#gnav [data-jump="gh"]');
  ok('guide: Guests jumps to the guest list', await g.evaluate(() => document.activeElement.id === 'gh'));
  ok('guide: no horizontal scroll', await noScroll(g));
  await g.screenshot({ path: shots + '/sh13-guide-today.png' });
  await g.click('#acct a[href="#/settings"]'); await g.waitForSelector('#tipsb');
  ok('guide: Settings from the profile in the header, with a description', (await g.getAttribute('#acct a[href="#/settings"]', 'aria-current')) === 'page' && (await g.textContent('#app h1')) === 'Settings' && await g.isVisible('#app h1 + p.muted'));
  await g.click('#gnav [data-jump="mh"]'); await g.waitForSelector('#ml');
  ok('guide: Milestones from another page opens Today at the milestones', await g.waitForFunction(() => document.activeElement.id === 'mh', null, { timeout: 5000 }).then(() => true, () => false));
  await g.click('#acct a[href="#/settings"]'); await g.waitForSelector('#tipsb');
  await g.screenshot({ path: shots + '/sh14-guide-settings.png' });
  await g.click('#tipsb'); await g.waitForSelector('#ml');
  ok('guide: Show tips again', await waitTip(g) && (await g.textContent('.tip-c')).trim() === 'Tip 1 of 6');
  await g.keyboard.press('Escape');
  ok('guide: Esc skips', (await g.locator('.tip').count()) === 0);
  await g.reload(); await g.waitForSelector('#ml'); await g.waitForTimeout(1000);
  ok('guide: tips show once', (await g.locator('.tip').count()) === 0);
  await g.click('#acct a[href="#/settings"]'); await g.waitForSelector('#out'); await g.click('#out'); await g.waitForSelector('#em');
  ok('guide: sign out from Settings', await g.isHidden('#gnav'));
} catch (e) { ok("flow ran to the end", false, e.message.split("\n").slice(0,4).join(" | ")); }
ok('no browser dialogs', dialogs.length === 0, dialogs.join(' | '));
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
