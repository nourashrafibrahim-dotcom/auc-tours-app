// Click-through for the last prototype gaps: hints per review, "Plan cover" on This week, the sticky save bar in
// Admin settings (with the in-page leave question), approvals paging, resizable departure columns, moving a request
// to the health team, guide speciality on Tour design cards, and the security-code help on Pay.
// Usage: node tests/e2e/flows_last.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql
// and the staff passwords in E2E_MD_PW, E2E_CC_PW, E2E_HT_PW (as in tests/run-all.sh).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [], dialogs = [];
const newPage = async (w = 1440, h = 900) => {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); }); // the app must never open a browser dialog
  await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p;
};
const call = async (method, path, body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const staffToken = async (email, pw) => (await call('POST', '/staff/login', { email, password: pw })).body.token;
const signIn = async (pg, email, pw) => { await pg.goto(base + '/staff.html'); await pg.waitForSelector('#em'); await pg.fill('#em', email); await pg.fill('#pw', pw); await pg.click('#f button[type=submit]'); await pg.waitForSelector('.side'); };
const go = async (pg, hash, sel) => { await pg.evaluate((h) => { location.hash = h; }, hash); await pg.waitForSelector(sel); };
const U = Date.now().toString(36);
const MD_PW = process.env.E2E_MD_PW, CC_PW = process.env.E2E_CC_PW, HT_PW = process.env.E2E_HT_PW;

try {
  const cc = await staffToken('lina.emad@auctours.example', CC_PW);

  // ---------- Reviews: hints per review ----------
  const s = await newPage();
  await signIn(s, 'lina.emad@auctours.example', CC_PW);
  await go(s, '#/reviews', '.hints');
  const firstHint = s.locator('.hints').first();
  const ht = await firstHint.textContent();
  ok('review hint: time left within the reply time', /left to answer within the \d+-hour reply time|Overdue/.test(ht), ht.slice(0, 120));
  ok('review hint: a suggested opening', ht.includes('Suggested opening:'));
  const low = s.locator('.card.soft:has(.stars[aria-label="2 out of 5"])').first();
  ok('low review: hint links its recovery case', (await low.locator('.hints a[href^="#/queue/RQ-"]').count()) === 1 && (await low.locator('.hints').textContent()).includes('keep the case, any refund and any remedy private'));
  ok('health trip review: no health details in public', (await low.locator('.hints').textContent()).includes('say nothing about anyone\'s health in public'));
  await low.locator('[data-opening]').click();
  const draft = await low.locator('textarea').first().inputValue();
  ok('"Use this opening" puts the opening in the draft', draft.startsWith('Dear ') && draft.includes('sorry'), draft);
  ok('focus moves to the draft', await s.evaluate(() => document.activeElement.tagName === 'TEXTAREA'));
  await s.screenshot({ path: shots + '/l1-review-hints.png', fullPage: true });

  // ---------- Move a request to the health team (UC10 3a) ----------
  const gmail = `health.move.${U}@example.com`;
  const acct = await call('POST', '/account', { name: 'Nadia Samir', email: gmail, password: 'a-long-password-9' });
  const words = `I have asthma and wonder about the sand ${U}`;
  const req = await call('POST', '/account/conversation', { message: words, topic: 'Question about a trip' }, acct.body.token);
  const ref = req.body.reference;
  await go(s, '#/queue/' + ref, '#mvb');
  ok('move card: closed confirmation, aria-expanded false', (await s.getAttribute('#mvb', 'aria-expanded')) === 'false' && !(await s.isVisible('#mvc')));
  await s.click('#mvb');
  ok('move: confirmation inside the page', (await s.getAttribute('#mvb', 'aria-expanded')) === 'true' && await s.isVisible('#mvy') && (await s.textContent('#mvc')).includes('cannot be reopened'));
  await s.screenshot({ path: shots + '/l2-move-confirm.png', fullPage: true });
  await s.click('#mvn');
  ok('move: cancel closes the question', !(await s.isVisible('#mvc')));
  await s.click('#mvb'); await s.click('#mvy'); await s.waitForSelector('#movedn');
  const pageText = await s.textContent('#pane');
  ok('moved: note, closed, words hidden from office staff', pageText.includes('Moved to the health team') && !pageText.includes('asthma') && pageText.includes('Hidden: moved to the health team'));
  ok('moved: no reopen, status locked', (await s.locator('#reopen').count()) === 0 && await s.isDisabled('#hs'));
  ok('moved: the reply to the guest names the health form', pageText.includes('private health form'));
  await s.screenshot({ path: shots + '/l3-moved.png', fullPage: true });
  await go(s, '#/queue', '#q-list');
  await s.click('[data-v="closed"]'); await s.waitForSelector('#q-list');
  ok('queue: moved chip, no text', (await s.textContent('#q-list')).includes('Moved to the health team') && !(await s.textContent('#q-list')).includes('asthma'));

  // The guest: Messages has the reply with the health form button, prefilled.
  const t = await newPage(390, 844);
  await t.addInitScript(([a]) => { localStorage.setItem('auc-seen', '1'); localStorage.setItem('auc-tipset', 'none'); localStorage.setItem('auc-account', JSON.stringify(a)); }, [{ token: acct.body.token, me: acct.body.tourist }]);
  await t.goto(base + '/#/messages'); await t.waitForSelector('.thread');
  ok('guest: still sees their own words', (await t.textContent('.thread')).includes(words));
  const hb = t.locator('a.btn:has-text("Ask the health team")');
  ok('guest: "Ask the health team" button', (await hb.count()) === 1);
  await t.screenshot({ path: shots + '/l4-guest-messages.png', fullPage: true });
  // Signed out (guest without account), the link fills name and email.
  const t2 = await newPage(390, 844); await t2.addInitScript(() => { localStorage.setItem('auc-seen', '1'); localStorage.setItem('auc-tipset', 'none'); });
  const href = await hb.getAttribute('href');
  await t2.goto(base + '/' + href); await t2.waitForSelector('#hf');
  ok('health form prefilled with name and email', (await t2.inputValue('#hn')) === 'Nadia Samir' && (await t2.inputValue('#he')) === gmail && (await t2.textContent('main, #app')).includes('Our team passed your message'));
  ok('health form: question not prefilled', (await t2.inputValue('#hq')) === '');
  await t2.screenshot({ path: shots + '/l5-health-prefilled.png', fullPage: true });

  // The health team reads it on the Health questions page.
  if (HT_PW) {
    const h = await newPage();
    await signIn(h, 'salma.nabil@auctours.example', HT_PW);
    await go(h, '#/health?view=moved', '#mvq'); // moved requests have their own tab (audit S-23)
    const sec = await h.textContent('section:has(#mvq)');
    ok('health team: moved request with the guest\'s words', sec.includes(ref) && sec.includes('asthma') && sec.includes('No health question yet'));
    await h.screenshot({ path: shots + '/l6-health-moved.png', fullPage: true });
  }

  // ---------- Tour design cards: guide speciality ----------
  await go(s, '#/design', '.speciality');
  const wbCard = s.locator('article.card:has(.speciality:has-text("Karim Mansour"))').first();
  ok('design card: guides who know the destination, with languages', (await wbCard.count()) === 1 && (await wbCard.locator('.speciality').textContent()).includes('French'));
  await s.screenshot({ path: shots + '/l7-design-cards.png', fullPage: true });

  // ---------- Approvals paging (20 a page) ----------
  for (let i = 0; i < 23; i++) {
    const r = await call('POST', '/requests', { name: `Page Guest ${i}`, email: `page.${U}.${i}@example.com`, topic: 'Complaint', message: `The pick-up was late, request ${i}.` });
    await call('POST', `/staff/queue/${r.body.reference}/escalate`, { kind: i % 2 ? 'Exception' : 'Recovery', amount: i % 2 ? 100 + i : null, proposal: `Goodwill ${i}`, reason: 'Late pick-up on the first day' }, cc);
  }
  const m = await newPage();
  await signIn(m, 'hassan.omar@auctours.example', MD_PW);
  await go(m, '#/approvals', '.alist');
  ok('approvals: 20 on the first page', (await m.locator('.alist > li').count()) === 20 && (await m.textContent('#apage')).startsWith('1 to 20 of'));
  ok('approvals: Previous disabled on page 1', await m.isDisabled('[data-dir="prev"]'));
  await m.selectOption('#asort', 'amount'); await m.waitForSelector('#apage');
  await m.click('[data-dir="next"]'); await m.waitForSelector('#apage:has-text("page 2")');
  ok('approvals: Next keeps tab and sort', (await m.inputValue('#asort')) === 'amount' && (await m.getAttribute('[data-tab="Waiting"]', 'aria-current')) === 'page' && (await m.locator('.alist > li').count()) >= 1);
  ok('approvals: focus stays on the pager', await m.evaluate(() => !!document.activeElement.dataset.dir));
  await m.screenshot({ path: shots + '/l8-approvals-page2.png', fullPage: true });
  await m.click('[data-dir="prev"]'); await m.waitForSelector('#apage:has-text("page 1")');
  await m.selectOption('#akind', 'Exception'); await m.waitForSelector('.alist');
  ok('approvals: type filter keeps working with pages', (await m.locator('.alist .chip:has-text("Remedy")').count()) === 0);

  // ---------- This week: Plan cover ----------
  await go(m, '#/week', '#m4');
  ok('this week: cover box under the busiest hours', await m.isVisible('#cvb') && (await m.textContent('#cvb')).startsWith('Plan cover for '));
  await m.click('#cvb');
  ok('plan cover: form opens (aria-expanded)', (await m.getAttribute('#cvb', 'aria-expanded')) === 'true' && await m.isVisible('#cvn'));
  await m.fill('#cvn', `Lina takes the late slot ${U}`);
  await m.click('#cvf button[type=submit]'); await m.waitForSelector('#cvok .note');
  ok('plan cover: added to this week', (await m.textContent('#cvok')).startsWith('Added to this week: plan cover,') && (await m.textContent('#cvlist')).includes(U));
  ok('plan cover: the same slot cannot be planned twice', await m.isDisabled('#cvb') && await m.isVisible('#cvwhy'));
  await m.locator('#cover').screenshot({ path: shots + '/l9-plan-cover.png' });
  await go(s, '#/queue', '#q-list');
  ok('customer care see the planned cover in the queue', (await s.textContent('#coverq')).includes(U));
  await s.screenshot({ path: shots + '/l10-queue-cover.png' });

  // ---------- Admin settings: sticky save bar, leave question ----------
  await go(m, '#/settings', '#rulesf');
  ok('save bar: nothing to save at first', (await m.textContent('#stxt')) === 'No unsaved changes' && await m.isDisabled('#ssave'));
  await m.fill('#s-target_score', '4.2'); await m.fill('#s-reply_minutes', '12');
  ok('save bar: counts unsaved changes', (await m.textContent('#stxt')) === '2 unsaved changes' && !(await m.isDisabled('#ssave')));
  await m.evaluate(() => scrollTo(0, 0));
  const box = await m.locator('#sbar').boundingBox();
  ok('save bar stays visible at the bottom', box && box.y + box.height <= 900 && box.y > 600 && (await m.evaluate(() => getComputedStyle(document.querySelector('#sbar')).position)) === 'sticky');
  await m.screenshot({ path: shots + '/l11-admin-dirty.png' });
  await m.click('.side >> text=Tour management');
  await m.waitForSelector('#sleave:not([hidden])');
  ok('leaving asks inside the page', m.url().includes('#/settings') && (await m.textContent('#stxt')).includes('Leave without saving?') && dialogs.length === 0);
  await m.screenshot({ path: shots + '/l12-admin-leave.png' });
  await m.click('#sstay');
  ok('stay keeps the changes', (await m.inputValue('#s-target_score')) === '4.2' && await m.isVisible('#ssave'));
  await m.click('#sdisc');
  ok('discard puts the values back', (await m.textContent('#stxt')) === 'Changes discarded.' && (await m.inputValue('#s-reply_minutes')) !== '12');
  await m.fill('#s-partial_refund_hours', '9999'); await m.click('#ssave'); await m.waitForSelector('#smsg .note');
  ok('save all: refund pair checked, field marked', await m.isVisible('#s-partial_refund_hours-e'));
  await m.click('#sdisc');
  const was = await m.inputValue('#s-target_fill_percent');
  await m.fill('#s-target_fill_percent', String(+was === 70 ? 71 : 70)); await m.click('#ssave');
  await m.waitForFunction(() => document.querySelector('#stxt').textContent.startsWith('Saved'));
  ok('save all saves', true);
  await m.fill('#s-target_fill_percent', was);
  await m.click('.views >> text=Guides'); await m.waitForSelector('#sleave:not([hidden])');
  await m.click('#sgo'); await m.waitForSelector('#gd-list [data-gedit]');
  ok('leave without saving goes on', m.url().endsWith('#/settings/guides'));
  await go(m, '#/settings', '#rulesf');
  ok('left changes were not saved', (await m.inputValue('#s-target_fill_percent')) !== was);

  // ---------- Tour management: resizable columns ----------
  await go(m, '#/departures', '#deptable');
  const width = (i) => m.$eval(`#deptable thead th:nth-child(${i})`, (th) => Math.round(th.getBoundingClientRect().width));
  const w0 = await width(2);
  await m.focus('#deptable thead th:nth-child(2) .colgrip');
  await m.keyboard.press('ArrowRight'); await m.keyboard.press('ArrowRight'); await m.keyboard.press('ArrowRight');
  const w1 = await width(2);
  ok('keyboard: arrow keys widen a column', w1 >= w0 + 40, `${w0} -> ${w1}`);
  ok('resize is announced', (await m.textContent('#colsay')).startsWith('Tour column,'));
  const g = await m.locator('#deptable thead th:nth-child(4) .colgrip').boundingBox();
  const w4 = await width(4);
  await m.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await m.mouse.down(); await m.mouse.move(g.x + g.width / 2 + 80, g.y + g.height / 2, { steps: 5 }); await m.mouse.up();
  ok('pointer: dragging the header edge widens a column', (await width(4)) >= w4 + 60, `${w4} -> ${await width(4)}`);
  await m.screenshot({ path: shots + '/l13-departures-resized.png' });
  await m.reload(); await m.waitForSelector('#deptable');
  ok('widths remembered after reload', Math.abs((await width(2)) - w1) <= 2 && await m.isVisible('#colreset'));
  await m.click('#colreset');
  ok('reset column widths', !(await m.isVisible('#colreset')) && (await m.evaluate(() => localStorage.getItem('auc-cols-departures'))) === null);

  // ---------- Pay: security-code help ----------
  const p = await newPage(390, 844);
  const wb = (await call('GET', '/tours/wb')).body.tour;
  const pmail = `cvc.${U}@example.com`;
  const bk = await call('POST', '/bookings', { email: pmail, trip_id: wb.departures.find((d) => d.seats_left >= 1).trip_id, travellers: ['Card Tester'], phone: '+20 100 111 2222' });
  await p.addInitScript(([r, e]) => { localStorage.setItem('auc-seen', '1'); localStorage.setItem('auc-tipset', 'none'); localStorage.setItem('auc-booking', JSON.stringify({ ref: r, email: e })); }, [bk.body.reference, pmail]);
  await p.goto(base + '/#/pay/' + bk.body.reference); await p.waitForSelector('#cvhelp');
  ok('security code help: a labelled toggle, closed', (await p.getAttribute('#cvhelp', 'aria-expanded')) === 'false' && (await p.getAttribute('#cvhelp', 'aria-label')) === 'What is the security code?' && !(await p.isVisible('#cvinfo')));
  await p.focus('#cvhelp'); await p.keyboard.press('Enter');
  ok('security code help opens by keyboard', (await p.getAttribute('#cvhelp', 'aria-expanded')) === 'true' && (await p.textContent('#cvinfo')).includes('3 digits printed on the back'));
  const hbx = await p.locator('#cvhelp').boundingBox();
  ok('help toggle is a 44px target', hbx.width >= 44 && hbx.height >= 44);
  ok('pay page: no horizontal scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({ path: shots + '/l14-pay-cvc-help.png', fullPage: true });
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0]); }
ok('no browser dialogs', dialogs.length === 0, dialogs.join(' | '));
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
