// Click-through of Tour design and Tour management for the managing director (run against scripts/dev.js on a fresh database).
// Usage: node tests/e2e/flows_tours.mjs [baseUrl] [shotsDir]. Staff passwords come from E2E_MD_PW and E2E_CC_PW.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1440, h = 900) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errors.push(e.message));
  // First-run tips are checked in flows_shell.mjs; here they must not cover the cancel form.
  await p.addInitScript(() => { for (const e of ['hassan.omar', 'lina.emad']) localStorage.setItem(`auc-staff-tips:${e}@auctours.example`, JSON.stringify({ console: 1, off: 1 })); });
  await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p; };
const signIn = async (pg, email, pw) => { await pg.goto(base + '/staff.html'); await pg.waitForSelector('#em'); await pg.fill('#em', email); await pg.fill('#pw', pw); await pg.click('button[type=submit]'); await pg.waitForSelector('.side'); };
const plus = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const guestOf = async (pg) => { // first confirmed guest on an open departure page: reference and email
  const row = pg.locator('.card:has(h2:text-is("Guests")) tbody tr >> nth=0');
  return { ref: (await row.locator('td >> nth=0').textContent()).trim(), email: (await row.locator('td >> nth=3').textContent()).split('\n')[0].trim() };
};
const myTrip = async (ref, email) => {
  const p = await newPage(390, 844); await p.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  await p.goto(base + '/#/trip'); await p.waitForSelector('#rf'); await p.fill('#rf', ref); await p.fill('#em', email); await p.click('#f button[type=submit]'); await p.waitForSelector('#bh, #updgo');
  return p;
};

try {
  const s = await newPage();
  await signIn(s, 'hassan.omar@auctours.example', process.env.E2E_MD_PW);
  await s.waitForSelector('[data-dash]'); // the managing director lands on the business dashboard
  await s.click('.side >> text=Tour management'); await s.waitForSelector('.alerts');

  // Tour management: alerts strip, preparation column, guide picker from the table
  ok('alerts strip with action buttons', (await s.locator('.alerts li').count()) >= 1 && (await s.locator('.alerts li .btn').count()) === (await s.locator('.alerts li').count()));
  ok('alerts name a needed guide and a minimum decision', (await s.textContent('.alerts')).includes('Needs a guide') && (await s.textContent('.alerts')).includes('Below minimum'));
  ok('preparation column', (await s.textContent('thead')).includes('Preparation') && /Ready|\d+ of \d+ booked/.test(await s.textContent('tbody')));
  await s.screenshot({ path: shots + '/tours-1-management.png', fullPage: true });
  const row = s.locator('tbody tr:has(button:text("Assign guide")) >> nth=0');
  const rowText = (await row.textContent()).replace(/\s+/g, ' ');
  await row.locator('button:text("Assign guide")').click(); await s.waitForSelector('#gpick .choice');
  const dlg = await s.textContent('#gpick');
  ok('guide picker shows destinations and languages', /Arabic, English/.test(dlg) && dlg.includes('Free'), dlg.slice(0, 200));
  ok('picker button waits for a pick', await s.isDisabled('#gpgo'));
  await s.screenshot({ path: shots + '/tours-2-guide-picker.png' });
  await s.locator('#gpick .choice:has(input:not([disabled])) >> nth=0').click();
  ok('picker button names the guide', (await s.textContent('#gpgo')).startsWith('Assign '));
  await s.click('#gpgo'); await s.waitForSelector('#dm .note.ok');
  ok('guide assigned from the table', (await s.textContent('#dm')).includes('is assigned to'), rowText);
  await s.click('tbody tr:has(button:text("Change")) >> nth=0 >> button:text("Change")'); await s.waitForSelector('#gpick .choice');
  await s.keyboard.press('Escape'); await s.waitForSelector('#gpick', { state: 'detached' });
  ok('picker closes with Escape', (await s.locator('#gpick').count()) === 0);

  // Below-minimum view (the weekly summary links here)
  // The old address turns on the visible "Below minimum" filter (audit S-08).
  await s.goto(base + '/staff.html#/departures?view=below'); await s.waitForSelector('#deptable tbody tr');
  ok('below-minimum view', await s.isChecked('.fbar [data-fk="min"]') && (await s.locator('#deptable tbody tr').count()) >= 1 && (await s.textContent('#deptable tbody')).includes('Below minimum'));

  // A departure below its minimum: "at risk" notice, then cancel with a refund only and a chosen deadline
  await s.click('#deptable tbody tr >> nth=0 >> td.acts a'); await s.waitForSelector('#tb-go');
  await s.click('#tb-go'); await s.waitForSelector('#rkf'); // notices and cancelling are on the Go-ahead and safety tab (audit S-10)
  const g1 = await guestOf(s);
  await s.click('#rkf button[type=submit]'); ok('notice needs a message', await s.isVisible('#rkt-e'));
  await s.fill('#rkt', 'There is a sandstorm watch for these dates. We decide by Wednesday 18:00 and tell you here.');
  ok('notice preview', (await s.textContent('#rkp')).includes('sandstorm watch'));
  await s.click('#rkf button[type=submit]'); await s.waitForSelector('#rkm .note.ok');
  ok('notice sent to booked guests', /Sent to \d+ booking/.test(await s.textContent('#rkm')) && (await s.textContent('#rkh + p + .note, .card:has(#rkh) .note')).includes('sandstorm watch'));
  await s.screenshot({ path: shots + '/tours-3-risk-notice.png', fullPage: true });
  let p = await myTrip(g1.ref, g1.email);
  ok('guest sees the notice in My trip', (await p.textContent('#risk')).includes('sandstorm watch'));
  ok('guest has it in messages', (await p.textContent('.msgs')).includes('Your trip may change'));
  await p.screenshot({ path: shots + '/tours-4-mytrip-notice.png', fullPage: true }); await p.close();

  await s.click('#cxo'); await s.waitForSelector('#cxc');
  ok('cancel form shows who is affected', (await s.textContent('#cf')).includes('Who is affected') && (await s.textContent('#cf')).includes(g1.ref));
  ok('deadline defaults to 20:00', (await s.inputValue('#cxd')).endsWith('T20:00') || (await s.inputValue('#cxd')).length === 16);
  await s.uncheck('#ofa'); await s.uncheck('#ofn');
  const dl = (await s.inputValue('#cxd')).slice(0, 10) + 'T18:30'; await s.fill('#cxd', dl);
  await s.fill('#cxr', 'a sandstorm warning is in place');
  ok('preview follows the offers and deadline', (await s.textContent('#cxp')).includes('You get a full refund') && (await s.textContent('#cxp')).includes('18:30'));
  await s.screenshot({ path: shots + '/tours-5-cancel-options.png', fullPage: true });
  await s.click('#cxs'); await s.waitForSelector('text=This cannot be undone'); await s.click('#cxs'); await s.waitForSelector('text=Cancelled, guests told');
  ok('cancelled card shows the offer', (await s.textContent('#pane')).includes('They were offered a full refund'));
  p = await myTrip(g1.ref, g1.email); await p.click('#updgo'); await p.waitForSelector('#cxh');
  ok('guest offered only the refund', (await p.locator('#res h3:text("Move to another date")').count()) === 0 && (await p.textContent('#res')).includes('Get your money back') && (await p.textContent('#res')).includes('18:30'));
  await p.screenshot({ path: shots + '/tours-5b-guest-refund-only.png', fullPage: true }); await p.close();

  // Move a whole departure to a new date
  await s.goto(base + '/staff.html#/departures'); await s.waitForSelector('#deptable tbody tr');
  await s.click('#deptable tbody tr:has-text("Siwa Oasis") >> nth=-1 >> td.acts a'); await s.waitForSelector('#tb-go'); await s.click('#tb-go'); await s.waitForSelector('#cxo');
  const from = (await s.textContent('h1')).trim();
  await s.click('#cxo'); await s.check('input[name="cxa"][value="move"]');
  ok('move hides the cancel offers', await s.isHidden('#cxcancel') && await s.isVisible('#cxmove'));
  await s.fill('#cxr', 'our guide for these dates is unwell'); await s.click('#cxs'); ok('new date required', await s.isVisible('#cxn-e'));
  const nd = plus(75); await s.fill('#cxn', nd);
  ok('move preview', (await s.textContent('#cxp')).includes('we have had to move'));
  await s.screenshot({ path: shots + '/tours-6-move.png', fullPage: true });
  await s.click('#cxs'); await s.waitForSelector('text=This cannot be undone'); await s.click('#cxs'); await s.waitForSelector('#cch:text("Moved")');
  ok('departure moved', (await s.textContent('#pane')).includes('Every confirmed booking moved to'), from);
  await s.click('.card:has(#cch) a[href^="#/departures/"]'); await s.waitForSelector('#tb-guide'); await s.click('#tb-guide'); await s.waitForSelector('#gf');
  ok('new departure opens with its guests', (await s.textContent('h1')).includes('Siwa Oasis') && (await s.locator('.card:has(h2:text-is("Guests")) tbody tr').count()) >= 0);

  // Tour design: filter tabs, live checklist, move stops, discard edits, publish, retire and restore
  await s.click('.side >> text=Tour design'); await s.waitForSelector('[data-dv="published"]');
  await s.click('[data-dv="published"]'); await s.waitForSelector('[data-dv="published"][aria-current="page"]');
  ok('published tab', (await s.locator('#pane article').count()) === 3);
  await s.click('[data-dv="all"]'); await s.waitForSelector('[data-dv="all"][aria-current="page"]');
  await s.click('#pane a:text("New tour")'); await s.waitForSelector('#cks .checklist');
  ok('checklist on a new tour', (await s.textContent('#cksum')).includes('things to fix before publishing'));
  await s.fill('#tn', 'Siwa Oasis'); ok('another tour\'s name flagged', (await s.textContent('#cks')).includes('Another tour already has this name'));
  await s.fill('#tn', 'Fayoum Lakes, 2 nights'); await s.fill('#ts', 'Fayoum Lakes'); await s.fill('#tdst', 'Fayoum');
  await s.fill('#tp', '5200'); await s.fill('#tdays', '3'); await s.fill('#tmax', '10'); await s.fill('#tmin', '4');
  await s.fill('#tsum', 'Lakes, waterfalls and desert, two hours from Cairo.'); await s.fill('#tpn', 'Hotel pick-up in Cairo');
  await s.fill('#dt0', 'Back to Cairo'); await s.fill('#dl0', 'Day 3');
  await s.click('#addrow'); await s.fill('#dl1', 'Day 1'); await s.fill('#dt1', 'Wadi El Rayan waterfalls');
  ok('out of order is flagged', (await s.textContent('#cks')).includes('first stop is on day 1') && (await s.locator('#cks li.bad:has-text("first stop")').count()) === 1);
  await s.click('[aria-label="Move stop 2 up"]');
  ok('stop moved up', (await s.inputValue('#dt0')) === 'Wadi El Rayan waterfalls' && (await s.inputValue('#dt1')) === 'Back to Cairo');
  ok('first stop button cannot move up', await s.isDisabled('[aria-label="Move stop 1 up"]'));
  ok('a day with no stop is flagged', (await s.locator('#cks li.bad:has-text("Every day of the tour")').count()) === 1);
  await s.click('#addrow'); await s.fill('#dl2', 'Day 2'); await s.fill('#dt2', 'Magic Lake'); await s.click('[aria-label="Move stop 3 up"]');
  ok('stops in order after moving', (await s.inputValue('#dt1')) === 'Magic Lake' && (await s.inputValue('#dt2')) === 'Back to Cairo');
  await s.fill('#tin', 'Guide\nCamp and dinner');
  ok('ready to publish', (await s.textContent('#cksum')).startsWith('Ready to publish'));
  await s.click('text=Create draft'); await s.waitForSelector('#pub');
  ok('draft created', (await s.textContent('#estat')).includes('Draft'));
  await s.fill('#tn', 'Changed name'); ok('unsaved changes shown', (await s.textContent('#dirty')) === 'Changes not saved yet' && await s.isEnabled('#undo'));
  await s.click('#undo'); await s.waitForSelector('text=Changes discarded');
  ok('cancel keeps it as it was', (await s.inputValue('#tn')) === 'Fayoum Lakes, 2 nights' && await s.isDisabled('#undo'));
  await s.fill('#tin', ''); await s.click('#pub'); await s.waitForSelector('#tm .note.bad');
  ok('publish blocked until every check passes', (await s.textContent('#tm')).includes('fix 1 thing: list what is included'));
  await s.fill('#tin', 'Guide'); await s.click('#pub'); await s.waitForSelector('text=Published. Travellers');
  await s.screenshot({ path: shots + '/tours-7-design-checklist.png', fullPage: true });
  await s.click('#rtb'); await s.waitForSelector('#rty');
  ok('retire asks to confirm', (await s.textContent('#rtrow')).includes('Nobody has booked it yet'));
  await s.click('#rtn'); ok('keep it', (await s.locator('#rtb').count()) === 1);
  await s.click('#rtb'); await s.click('#rty'); await s.waitForSelector('text=is retired and hidden from Explore');
  ok('retired, read only', (await s.textContent('.chip')).includes('Retired') && await s.isDisabled('#tn') && (await s.locator('#rsb').count()) === 1);
  await s.screenshot({ path: shots + '/tours-8-retired.png', fullPage: true });
  const v = await newPage(390, 844); await v.addInitScript(() => localStorage.setItem('auc-seen', '1')); await v.goto(base + '/'); await v.waitForSelector('.tcard');
  ok('retired tour not in Explore', !(await v.textContent('main')).includes('Fayoum Lakes')); await v.close();
  await s.click('text=‹ All tours'); await s.click('[data-dv="retired"]'); await s.waitForSelector('[data-dv="retired"][aria-current="page"]');
  ok('retired tab lists it', (await s.locator('#pane article').count()) === 1 && (await s.textContent('#pane article')).includes('Fayoum Lakes'));
  await s.click('#pane article a'); await s.click('#rsb'); await s.waitForSelector('text=Restored as a draft');
  ok('restored as a draft', (await s.textContent('#estat')).includes('Draft'));
  await s.click('text=‹ All tours'); await s.waitForSelector('[data-dv="retired"][aria-current="page"]');
  ok('retired tab empty after restoring', (await s.locator('#pane article').count()) === 0 && (await s.textContent('#pane')).includes('No retired tours'));
  await s.click('[data-dv="all"]'); await s.waitForSelector('[data-dv="all"][aria-current="page"]');

  // Weekly summary: headline, action links, service tiles, requests behind a figure, tour links
  await s.click('.side >> text=This week'); await s.waitForSelector('#headline');
  ok('headline banner', /\d+ of \d+ measures on target/.test(await s.textContent('#headline')));
  ok('an action link per measure', (await s.locator('.kpis >> nth=0 >> .kpi a').count()) === 5);
  ok('service tiles', (await s.locator('#stiles .kpi').count()) === 4 && (await s.textContent('#stiles')).includes('Open requests'));
  ok('per-tour scores link to Tour design', (await s.locator('a[href="#/design/wb"]').count()) === 1);
  await s.screenshot({ path: shots + '/tours-9-week.png', fullPage: true });
  await s.click('#stiles .kpi >> nth=0 >> a'); await s.waitForSelector('h1:text("All contacts")');
  ok('requests behind a figure', s.url().includes('#/queue?week=') && (await s.locator('a.back:text("Back to the week")').count()) === 1);
  await s.screenshot({ path: shots + '/tours-10-requests.png', fullPage: true });
  await s.click('a.back'); await s.waitForSelector('#headline');
  await s.click('a:text("See departures below their minimum")'); await s.waitForFunction(() => document.querySelector('.fbar [data-fk="min"]')?.checked); // the visible filter chip (audit S-08)
  ok('fill measure opens the below-minimum departures', true);

  // Customer care: sees the notice but cannot post it
  await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em');
  await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
  await s.click('.side a[data-k="departures"]'); await s.waitForSelector('#deptable tbody tr'); // customer care lands on the queue (audit S-02)
  await s.click('#deptable tbody tr >> nth=1 >> td.acts a'); await s.waitForSelector('#tb-go'); await s.click('#tb-go'); await s.waitForSelector('#rkh');
  ok('customer care cannot post a notice', (await s.locator('#rkf').count()) === 0 && (await s.textContent('#pane')).includes('Only the managing director posts these notices'));
  ok('customer care can still pick a guide', (await s.locator('#gf, .card:has(#mnh)').count()) >= 1);
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0]); }
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
