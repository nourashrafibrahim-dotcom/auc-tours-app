// Click-through for the business dashboard, the managing director's home page (calm one-screen rebuild of 7 Dec):
// one screen with no page scroll at 1440x900 and 1280x800, the attention strip and its links, the period and tour type
// selects (figures and address change), four figures with 12-month trend lines and one comparison each, revenue by month
// (keyboard reading), the ranked tours, loading, empty and error states, the Details page (tables, sorting, profit note),
// no sideways scroll at 1024, 768 and 375, and Customer Care without a dashboard.
// Final screenshots: final-1440.png (the 1440x900 screen), final-1024.png, final-768.png, final-375.png, final-details.png.
// Usage: node tests/e2e/flows_dashboard.mjs [baseUrl] [shotsDir]. Needs a fresh database with tests/e2e/running_trip.sql
// and the staff passwords in E2E_MD_PW, E2E_CC_PW (as in tests/run-all.sh).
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
const signIn = async (pg, email, pw) => { await pg.goto(base + '/staff.html'); await pg.waitForSelector('#em'); await pg.fill('#em', email); await pg.fill('#pw', pw); await pg.click('#f button[type=submit]'); await pg.waitForSelector('.side'); };
const skipTips = async (pg) => { await pg.waitForTimeout(600); const b = pg.getByRole('button', { name: 'Skip tips' }); if (await b.count()) { await b.click(); await pg.waitForTimeout(400); } };
const MD_PW = process.env.E2E_MD_PW, CC_PW = process.env.E2E_CC_PW;
const tile = (pg, k) => pg.evaluate((k) => document.querySelector(`.dash-kpi[data-k="${k}"] b`)?.textContent, k);
const noDownScroll = (pg) => pg.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1);
const shot = async (pg, name, full = false) => { await pg.addStyleTag({ content: '.console, .console * { transition: none !important; }' }); await pg.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await pg.waitForTimeout(150); await pg.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); };
// Waits until the dashboard has repainted for a new address (the old page is dimmed, then replaced).
const settled = (pg) => pg.waitForFunction(() => { const d = document.querySelector('[data-dash]'); return d && d.dataset.dash === location.hash && !d.classList.contains('busy'); });
const setHash = async (pg, h) => { await pg.evaluate((h) => { location.hash = h; }, h); await settled(pg); };
const pick = async (pg, sel, value, hashPart) => { await pg.selectOption(sel, value); await pg.waitForFunction((x) => x === '' ? location.hash === '#/dashboard' : location.hash.includes(x), hashPart); await settled(pg); };
const noSideScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const small = (pg, sel) => pg.$$eval(sel, (els) => els.filter((e) => e.offsetParent).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.textContent.trim().slice(0, 30)));
const money = (t) => Number(String(t).replace(/[^\d.]/g, ''));


try {
  // ---------- Landing: one calm screen ----------
  const s = await newPage();
  await signIn(s, 'hassan.omar@auctours.example', MD_PW);
  await s.waitForSelector('[data-dash] .dash-kpis'); await s.waitForSelector('#mchart svg'); await skipTips(s);
  ok('managing director lands on the dashboard', s.url().endsWith('#/dashboard'), s.url());
  const menu = await s.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('Dashboard is the first menu entry, before This week', menu[0] === 'dashboard' && menu[1] === 'week', menu.join(','));
  ok('Dashboard is the current page in the menu', (await s.getAttribute('.side a[data-k="dashboard"]', 'aria-current')) === 'page');
  ok('1440x900: the whole dashboard fits the screen, no page scroll', await noDownScroll(s), String(await s.evaluate(() => document.documentElement.scrollHeight)));
  ok('order: header, attention strip, four figures, then revenue by month beside tours', JSON.stringify(await s.$$eval('.dash > *', (els) => els.map((e) => e.id || e.className.split(' ')[0])))
    === JSON.stringify(['dash-head', 'attention', 'dash-kpis', 'dash-row']), JSON.stringify(await s.$$eval('.dash > *', (els) => els.map((e) => e.id || e.className))));
  ok('header: one title, no description, no custom range, Reset or "Showing" sentence', (await s.locator('#pane h1').count()) === 1 && !(await s.locator('.dash p.muted, #dreset, #dfrom, #dcustom, #drange').count())
    && !(await s.textContent('[data-dash]')).includes('Showing'));
  ok('header: one period select with five choices, last 90 days by default', JSON.stringify(await s.$$eval('#dper option', (o) => o.map((x) => x.textContent))) === JSON.stringify(['This month', 'Last 30 days', 'Last 90 days', 'Last 12 months', 'This year'])
    && (await s.inputValue('#dper')) === '90');
  ok('header: one tour type select, labelled', (await s.inputValue('#dtype')) === '' && (await s.locator('label[for="dper"], label[for="dtype"]').count()) === 2);
  ok('header: a quiet Details link', (await s.getAttribute('#ddetails', 'href')) === '#/dashboard/details' && (await s.textContent('#ddetails')) === 'Details');
  ok('bottom row side by side at 1440', await s.evaluate(() => { const [a, b] = document.querySelectorAll('.dash-row > .card'); return Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) < 1 && a.getBoundingClientRect().right < b.getBoundingClientRect().left; }));

  // ---------- Attention strip ----------
  const att = await s.textContent('#attention');
  ok('attention: one line', await s.evaluate(() => document.querySelector('#attention').getBoundingClientRect().height < 50), att);
  ok('attention: the departure to decide, approvals and reviews, each a link', /1 departure needs your go-ahead decision/.test(att) && /\d+ approvals? waiting/.test(att) && /\d+ reviews? to answer/.test(att)
    && (await s.getAttribute('#att-risk', 'href')) === '#/departures?min=1' && (await s.getAttribute('#att-approvals', 'href')) === '#/approvals' && (await s.getAttribute('#att-reviews', 'href')) === '#/reviews', att);
  ok('colour only in the attention strip', await s.evaluate(() => { const bg = (e) => getComputedStyle(e).backgroundColor; return bg(document.querySelector('#attention')) !== bg(document.querySelector('.dash-kpi')); }));

  // ---------- Four figures ----------
  ok('four figures: revenue kept, guests, average fill, guest score', JSON.stringify(await s.$$eval('.dash-kpi', (ks) => ks.map((k) => k.dataset.k))) === '["revenue","guests","fill","score"]');
  ok('four figures in one row at 1440', await s.evaluate(() => new Set([...document.querySelectorAll('.dash-kpi')].map((k) => Math.round(k.getBoundingClientRect().top))).size === 1));
  const rev90 = await tile(s, 'revenue');
  ok('revenue kept is shown in EGP', /^EGP [\d,]+$/.test(rev90), rev90);
  const sparks = await s.$$eval('.dash-kpi svg.spark', (sv) => sv.map((x) => ({ role: x.getAttribute('role'), label: x.getAttribute('aria-label') || '', marks: x.querySelectorAll('path').length })));
  ok('each figure has a 12-month trend line with a short text summary', sparks.length === 4 && sparks.every((x) => x.role === 'img' && /last 12 months/.test(x.label) && x.marks >= 1), JSON.stringify(sparks));
  const cmps = await s.$$eval('.dash-kpi', (ks) => ks.map((k) => [k.children.length, k.querySelector('.cmp').textContent]));
  ok('each figure: label, number, line and one comparison line, nothing else', cmps.every(([n, c]) => n === 4 && (c === 'No earlier data' || /^(\+|−|No change|Up from none)/.test(c) || /^Profit EGP/.test(c))), JSON.stringify(cmps));
  // The fixture records no trip costs for the departures that ran: nothing about profit on the main screen.
  ok('no costs recorded: nothing about profit on the main screen', !/profit/i.test(await s.textContent('[data-dash]')));

  // ---------- Revenue by month ----------
  const chartLabel = await s.getAttribute('#mchart', 'aria-label');
  ok('revenue by month: role img with a short summary', (await s.getAttribute('#mchart', 'role')) === 'img' && /^Revenue kept by month, .+ Highest: .+, EGP/.test(chartLabel), chartLabel);
  ok('revenue by month: columns and light gridlines, no toggles or legend', (await s.locator('#mchart rect.col').count()) >= 1 && (await s.locator('#mchart line.grid').count()) >= 2 && !(await s.locator('.dash-row button, .legend').count()));
  await s.focus('#mchart'); await s.keyboard.press('End'); await s.keyboard.press('ArrowLeft');
  ok('revenue by month: the value on keyboard focus', await s.isVisible('#mtip') && /EGP [\d,]+/.test(await s.textContent('#mtip')) && /: EGP/.test(await s.textContent('#mlive')), await s.textContent('#mtip'));
  await s.keyboard.press('Escape');
  const box = await s.locator('#mchart').boundingBox(); await s.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
  ok('revenue by month: the value on hover', await s.isVisible('#mtip'));
  await s.mouse.move(0, 0); await s.locator('#pane').focus();

  // ---------- Tours ----------
  const rows = await s.$$eval('#tourlist li', (ls) => ls.map((l) => ({ v: l.querySelector('.tv').textContent, w: l.querySelector('.tb span').getBoundingClientRect().width, m: l.querySelector('.tm').textContent, href: l.querySelector('a').getAttribute('href') })));
  ok('tours: at most 5, most revenue first, a thin bar each', rows.length >= 1 && rows.length <= 5 && rows.every((r, i, a) => !i || money(a[i - 1].v) >= money(r.v)) && (rows.length < 2 || rows[0].w >= rows[1].w), JSON.stringify(rows));
  ok('tours: fill and score in small grey text', rows.every((r) => /% full · (score \d\.\d|no score yet)|Cancelled, none ran/.test(r.m)), rows.map((r) => r.m).join(' | '));
  ok('tours: each opens its tour, and All details opens the Details page', rows.every((r) => /^#\/design\/\w+$/.test(r.href)) && (await s.getAttribute('#dall', 'href')) === '#/dashboard/details');
  const tiny = await small(s, '[data-dash] select, [data-dash] a, [data-dash] .btn');
  ok('44 px targets: selects and every link', !tiny.length, tiny.join(','));
  ok('no em dash on the page', !(await s.textContent('[data-dash]')).includes('—'));
  await shot(s, 'final-1440');

  // ---------- Filters: in the address, figures change ----------
  await pick(s, '#dtype', 'Health', 'type=Health');
  const revH = await tile(s, 'revenue');
  ok('tour type: in the address, figures narrowed', s.url().endsWith('#/dashboard?type=Health') && money(revH) < money(rev90) && await s.evaluate(() => document.activeElement.id === 'dtype'), `${revH} vs ${rev90}`);
  ok('tour type: tours narrowed too', (await s.$$eval('#tourlist .tn', (t) => t.map((x) => x.textContent))).every((n) => !/White & Black|Siwa/.test(n)));
  await pick(s, '#dper', '12m', 'p=12m');
  ok('period: in the address with the type kept', s.url().endsWith('#/dashboard?p=12m&type=Health') && (await s.inputValue('#dper')) === '12m' && (await s.inputValue('#dtype')) === 'Health');
  await s.reload(); await s.waitForSelector('[data-dash] .dash-kpis'); await settled(s);
  ok('filters survive a reload', (await s.inputValue('#dper')) === '12m' && (await s.inputValue('#dtype')) === 'Health');
  ok('12 months: twelve months of revenue', (await s.getAttribute('#mchart', 'data-months')) === '12');
  await pick(s, '#dtype', '', 'p=12m'); await s.waitForFunction(() => location.hash === '#/dashboard?p=12m'); await settled(s);
  const rev12 = await tile(s, 'revenue');
  await pick(s, '#dper', 'month', 'p=month');
  const revMonth = await tile(s, 'revenue');
  ok('period: this month, then the last 12 months, change the figures', money(revMonth) <= money(rev90) && money(rev12) >= money(rev90) && money(revMonth) < money(rev12), `${revMonth} / ${rev90} / ${rev12}`);
  ok('a short range still shows a year of months', (await s.getAttribute('#mchart', 'data-months')) === '12');
  await s.goBack(); await settled(s);
  ok('Back returns to the previous filters', (await s.inputValue('#dper')) === '12m');
  await setHash(s, '#/dashboard');

  // ---------- Attention strip links ----------
  await s.click('#att-risk'); await s.waitForFunction(() => location.hash === '#/departures?min=1' && !document.querySelector('[data-dash]') && document.querySelector('#pane h1') && !document.querySelector('#pane .loading'));
  ok('attention: departures open in Tour management, below minimum', s.url().endsWith('#/departures?min=1'));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  await s.click('#att-approvals'); await s.waitForFunction(() => location.hash === '#/approvals' && !document.querySelector('[data-dash]') && document.querySelector('#pane h1') && !document.querySelector('#pane .loading'));
  ok('attention: approvals open', (await s.textContent('#pane h1')).includes('Approvals'));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  await s.click('#att-reviews'); await s.waitForFunction(() => location.hash === '#/reviews' && !document.querySelector('[data-dash]'));
  ok('attention: reviews open', s.url().endsWith('#/reviews'));
  await s.goBack(); await s.waitForSelector('[data-dash] #tourlist');
  const tn = await s.locator('#tourlist .tn').first().textContent();
  await s.locator('#tourlist a').first().click(); await s.waitForFunction(() => !document.querySelector('[data-dash]') && document.querySelector('#pane h1') && !document.querySelector('#pane .loading'));
  ok('a tour opens it in Tour design', /#\/design\/\w+/.test(s.url()) && (await s.textContent('#pane')).includes(tn), s.url());
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');

  // ---------- Nothing waiting, nothing in range, errors, loading (answers shaped in the browser) ----------
  const shape = (fn) => s.route('**/api/staff/dashboard*', async (r) => { const res = await r.fetch(); const d = await res.json(); fn(d); await r.fulfill({ response: res, json: d }); });
  await shape((d) => { d.at_risk.trips = []; d.needs = { approvals: 0, reviews: 0, week_unread: false }; });
  await setHash(s, '#/dashboard?p=30');
  ok('attention: no strip when nothing needs him', !(await s.locator('#attention').count()) && await s.isVisible('.dash-kpis'));
  await s.unroute('**/api/staff/dashboard*');
  await shape((d) => { d.tours.forEach((t) => Object.assign(t, { departures: 0, departures_cancelled: 0, revenue: 0 })); d.months.forEach((m) => { m.revenue = 0; }); d.spark.forEach((m) => { m.revenue = 0; }); });
  await setHash(s, '#/dashboard?p=month');
  ok('empty: short lines in place of the chart and the tours', (await s.textContent('.dash-row')).includes('No revenue in these months.') && (await s.textContent('.dash-row')).includes('No departures in this period.') && !(await s.locator('#mchart, #tourlist').count()));
  await s.unroute('**/api/staff/dashboard*');
  await s.route('**/api/staff/dashboard*', (r) => r.abort());
  await setHash(s, '#/dashboard?p=year');
  ok('error: a short message, Try again, the filters still there', (await s.textContent('.note.bad')).includes('could not be loaded') && await s.isVisible('#dretry') && await s.isVisible('#dper'));
  await s.unroute('**/api/staff/dashboard*');
  await s.click('#dretry'); await s.waitForSelector('[data-dash] .dash-kpis');
  ok('error: Try again loads the figures', await s.isVisible('.dash-kpis') && (await s.inputValue('#dper')) === 'year');
  await s.route('**/api/staff/dashboard*', async (r) => { await new Promise((ok2) => setTimeout(ok2, 700)); await r.continue(); });
  await s.evaluate(() => { location.hash = '#/week'; }); await s.waitForSelector('#headline');
  await s.evaluate(() => { location.hash = '#/dashboard'; }); await s.waitForSelector('.dash[aria-busy="true"] .skel');
  ok('loading: the outline of the page with its title, not a spinner', (await s.textContent('#pane h1')) === 'Dashboard' && (await s.locator('#pane .skel').count()) >= 4);
  await s.waitForSelector('[data-dash] .dash-kpis'); await s.unroute('**/api/staff/dashboard*');

  // ---------- Details page ----------
  await s.click('#ddetails'); await s.waitForSelector('[data-dash] #tourtable'); await settled(s);
  ok('details: its own address, same filters, Dashboard still current in the menu', s.url().endsWith('#/dashboard/details') && (await s.textContent('#pane h1')) === 'Details'
    && (await s.getAttribute('.side a[data-k="dashboard"]', 'aria-current')) === 'page' && (await s.inputValue('#dper')) === '90');
  ok('details: summary, departures at risk, tours and by month, each a card with a heading', JSON.stringify(await s.$$eval('.dash-details > .card h2', (h) => h.map((x) => x.textContent))) === '["Summary","Departures at risk","Tours","By month"]');
  const sum = await s.textContent('.dash-dl');
  ok('details: cancellation rate, bookings, departures run and cancelled', /Cancellation rate\d+%/.test(sum) && /Paid bookings\d+/.test(sum) && /Departures run\d+/.test(sum) && /Departures cancelled\d+/.test(sum), sum);
  ok('details: profit not known, a short note on how to get it', /ProfitNot known/.test(sum) && (await s.textContent('#dprofit')).includes('preparation checklist') && (await s.getAttribute('#dprofit a', 'href')) === '#/departures');
  ok('details: departures at risk, the one to decide first, each a link', (await s.locator('#risktable tbody tr').count()) >= 1 && (await s.textContent('#risktable tbody tr:first-child')).includes('Decide now')
    && (await s.locator('#risktable a[href^="#/departures/"]').count()) === (await s.locator('#risktable tbody tr').count()));
  ok('details: no costs or profit columns while costs are not recorded', !(await s.locator('#sort-cost, #sort-profit, #sort-margin').count()));
  ok('details: tours sorted by revenue, highest first', (await s.getAttribute('th:has(#sort-revenue)', 'aria-sort')) === 'descending');
  const names = () => s.$$eval('#tourtable tbody th a', (as) => as.map((a) => a.textContent));
  await s.click('#sort-tour');
  const az = await names();
  ok('details: sort by tour A to Z, focus kept', (await s.getAttribute('th:has(#sort-tour)', 'aria-sort')) === 'ascending' && JSON.stringify(az) === JSON.stringify([...az].sort((a, b) => a.localeCompare(b))) && await s.evaluate(() => document.activeElement.id === 'sort-tour'), az.join(','));
  await s.click('#sort-tour');
  ok('details: and Z to A', (await s.getAttribute('th:has(#sort-tour)', 'aria-sort')) === 'descending' && JSON.stringify(await names()) === JSON.stringify([...az].reverse()));
  await s.click('#sort-guests');
  const g = await s.$$eval('#tourtable tbody td[data-label="Guests"]', (t) => t.map((x) => Number(x.textContent)));
  ok('details: sort by guests, most first', JSON.stringify(g) === JSON.stringify([...g].sort((a, b) => b - a)), g.join(','));
  ok('details: a row per month with a total', (await s.locator('#monthtable tbody tr').count()) >= 2 && (await s.textContent('#monthtable tr.total')).includes('Total'));
  const tinyD = await small(s, '[data-dash] select, [data-dash] .sortbtn, [data-dash] .back');
  ok('details: 44 px targets', !tinyD.length, tinyD.join(','));
  await pick(s, '#dtype', 'Safari', 'type=Safari');
  ok('details: the filters keep the page', s.url().endsWith('#/dashboard/details?type=Safari') && (await s.textContent('#pane h1')) === 'Details' && (await s.textContent('#tourtable')).includes('White & Black') && !(await s.textContent('#tourtable')).includes('Safaga'));
  ok('details: no em dash', !(await s.textContent('[data-dash]')).includes('—'));
  await pick(s, '#dtype', '', 'details');
  await shot(s, 'final-details', true);
  await s.click('.dash .back'); await s.waitForSelector('[data-dash] #mchart svg');
  ok('details: back to the dashboard', s.url().endsWith('#/dashboard'));
  await s.click('#dall'); await s.waitForSelector('[data-dash] #tourtable');
  ok('All details opens the Details page at its tours', s.url().endsWith('#/dashboard/details') && await s.evaluate(() => document.activeElement.id === 'dk-tours'));
  await s.close();

  // ---------- 1280x800 ----------
  const l = await newPage(1280, 800);
  await signIn(l, 'hassan.omar@auctours.example', MD_PW); await l.waitForSelector('[data-dash] #mchart svg'); await skipTips(l);
  ok('1280x800: one screen, no page scroll', await noDownScroll(l), String(await l.evaluate(() => document.documentElement.scrollHeight)));
  await l.close();

  // ---------- 1024 wide ----------
  const m = await newPage(1024, 768);
  await signIn(m, 'hassan.omar@auctours.example', MD_PW); await m.waitForSelector('[data-dash] #mchart svg'); await skipTips(m);
  ok('1024: no sideways scroll', await noSideScroll(m), String(await m.evaluate(() => document.documentElement.scrollWidth)));
  ok('1024: still one screen', await noDownScroll(m), String(await m.evaluate(() => document.documentElement.scrollHeight)));
  ok('1024: chart fits its card', await m.evaluate(() => document.querySelector('#mchart svg').getBoundingClientRect().right <= document.querySelector('#mchart').getBoundingClientRect().right + 1));
  await shot(m, 'final-1024');
  await setHash(m, '#/dashboard/details');
  ok('1024 details: tables fit their cards', await m.evaluate(() => [...document.querySelectorAll('.dash .table-wrap')].every((w) => w.scrollWidth <= w.clientWidth + 1)) && await noSideScroll(m));
  await m.close();

  // ---------- 768 wide ----------
  const t = await newPage(768, 1024);
  await signIn(t, 'hassan.omar@auctours.example', MD_PW); await t.waitForSelector('[data-dash] #mchart svg'); await skipTips(t);
  ok('768: no sideways scroll, panels stacked', await noSideScroll(t) && await t.evaluate(() => { const [a, b] = document.querySelectorAll('.dash-row > .card'); return b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom; }));
  await shot(t, 'final-768', true);
  await t.close();

  // ---------- 375 wide (phone) ----------
  const p = await newPage(375, 812);
  await signIn(p, 'hassan.omar@auctours.example', MD_PW); await p.waitForSelector('[data-dash] #mchart svg'); await skipTips(p);
  ok('375: no sideways scroll', await noSideScroll(p), String(await p.evaluate(() => document.documentElement.scrollWidth)));
  ok('375: chart fits the screen', await p.evaluate(() => document.querySelector('#mchart svg').getBoundingClientRect().right <= innerWidth));
  ok('375: 44 px targets', (await small(p, '[data-dash] select, [data-dash] a')).length === 0, (await small(p, '[data-dash] select, [data-dash] a')).join(','));
  await shot(p, 'final-375', true);
  await setHash(p, '#/dashboard/details');
  ok('375 details: tables become stacked rows, nothing cut off', await p.evaluate(() => { const td = document.querySelector('#tourtable tbody td'); return [...document.querySelectorAll('.dash .table-wrap')].every((w) => w.scrollWidth <= w.clientWidth + 1) && getComputedStyle(td).display === 'flex'; }) && await noSideScroll(p));
  ok('375 details: sorting still works', await p.isVisible('#sort-tour') && (await (async () => { await p.click('#sort-tour'); return p.getAttribute('th:has(#sort-tour)', 'aria-sort'); })()) !== 'none');
  await shot(p, 'final-375-details', true);
  await p.close();

  // ---------- Customer care: no dashboard ----------
  const c = await newPage();
  await signIn(c, 'lina.emad@auctours.example', CC_PW);
  ok('customer care: no Dashboard in the menu', (await c.locator('.side a[data-k="dashboard"]').count()) === 0);
  await c.evaluate(() => { location.hash = '#/dashboard'; }); await c.waitForFunction(() => location.hash === '#/queue');
  ok('customer care: the address goes to her home page, the service queue', !(await c.locator('[data-dash]').count()));
  await c.evaluate(() => { location.hash = '#/dashboard/details'; }); await c.waitForFunction(() => location.hash === '#/queue');
  ok('customer care: no Details page either', !(await c.locator('[data-dash]').count()));
  await c.close();
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0]); }
ok('no browser dialogs', dialogs.length === 0, dialogs.join(' | '));
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
