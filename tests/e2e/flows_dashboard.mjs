// Click-through for the business dashboard, the managing director's home page: landing, filters, sorting,
// the chart's table view and keyboard reading, links out, empty and error states, and no sideways scroll at 1024.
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
const MD_PW = process.env.E2E_MD_PW, CC_PW = process.env.E2E_CC_PW;
const tileValue = (pg, label) => pg.evaluate((l) => [...document.querySelectorAll('.dash-kpi')].find((k) => k.querySelector('span').textContent === l)?.querySelector('b').textContent, label);
// Waits until the dashboard has repainted for a new address (the old page is dimmed, then replaced).
const settled = (pg) => pg.waitForFunction(() => { const d = document.querySelector('[data-dash]'); return d && d.dataset.dash === location.hash && !d.classList.contains('busy'); });

try {
  // ---------- Landing ----------
  const s = await newPage();
  await signIn(s, 'hassan.omar@auctours.example', MD_PW);
  await s.waitForSelector('[data-dash] .dash-kpis');
  ok('managing director lands on the dashboard', s.url().endsWith('#/dashboard'), s.url());
  const menu = await s.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('Dashboard is the first menu entry, before This week', menu[0] === 'dashboard' && menu[1] === 'week', menu.join(','));
  ok('Dashboard is the current page in the menu', (await s.getAttribute('.side a[data-k="dashboard"]', 'aria-current')) === 'page');
  ok('eight key figures with a change in words', (await s.locator('.dash-kpi').count()) === 8 && (await s.locator('.dash-kpi .delta').allTextContents()).every((t) => /Up|Down|No change|No earlier figures|Not known yet|Some costs missing/.test(t)));
  ok('last 90 days is the default range', (await s.getAttribute('#pre-90', 'aria-pressed')) === 'true');
  const rev90 = await tileValue(s, 'Revenue kept');
  ok('revenue kept is shown in EGP', /^EGP [\d,]+/.test(rev90), rev90);
  ok('chart: an image with a summary', (await s.getAttribute('#trend', 'role')) === 'img' && (await s.getAttribute('#trend', 'aria-label')).includes('Revenue kept totals'));
  ok('chart: columns drawn', (await s.locator('#trend path.col.rev').count()) > 0);
  ok('departures at risk listed with links', (await s.locator('.dash-risk li a[href^="#/departures/"]').count()) >= 1);
  ok('tours table with a link per tour', (await s.locator('#tourtable tbody th a[href^="#/design/"]').count()) >= 3);
  // N-05: the fixture records no trip costs for these departures, so nothing claims a profit or a 100% margin.
  ok('N-05: no trip costs, so ranked by revenue and marked in words', (await s.locator('#tourtable .chip').allTextContents()).join('|') === 'Most revenue|Least revenue'
    && (await s.textContent('#rankby')).includes('By revenue kept') && (await s.textContent('#rankby')).includes('profit cannot be compared'));
  ok('N-05: Profit tile says costs are not recorded, no margin', (await tileValue(s, 'Profit')) === 'Costs not recorded' && !(await s.textContent('[data-dash]')).includes('100% margin'));
  ok('N-05: no green "Up from none": no earlier figures, neutrally', !(await s.textContent('.dash-kpis')).includes('from none') && (await s.locator('.dash-kpi .delta.flat', { hasText: 'No earlier figures' }).count()) >= 1
    && (await s.locator('.dash-kpi .delta.good', { hasText: 'No earlier figures' }).count()) === 0);
  const costCells = await s.$$eval('#tourtable tbody tr', (rs) => rs.map((r) => [r.children[1].textContent.trim(), r.children[5].textContent.trim(), r.children[6].textContent.trim(), r.children[7].textContent.trim()]));
  ok('N-05: empty costs read the same everywhere: "Not recorded", or "None" with no departures', costCells.every(([dep, cost, profit, margin]) => dep === '0' ? cost === 'None' && profit === 'None' : cost === 'Not recorded' && profit === 'Not known' && margin === 'Not known') && !costCells.some((c) => c[1] === 'EGP 0'), JSON.stringify(costCells));
  ok('N-05: chart shows revenue only and says why', (await s.locator('#trend path.col.pro').count()) === 0 && (await s.textContent('section[aria-labelledby="dk-t"]')).includes('No trip costs are recorded'));
  // N-06: 44px targets on the range buttons and the sort buttons.
  ok('N-06: date-range and sort buttons are at least 44 px', await s.evaluate(() => [...document.querySelectorAll('.segbtn, .sortbtn')].every((b) => { const r = b.getBoundingClientRect(); return r.height >= 44 && r.width >= 44; })));
  ok('N-06: card links are 44 px tall', await s.evaluate(() => [...document.querySelectorAll('[data-dash] a.act')].every((a) => a.getBoundingClientRect().height >= 44)));
  // Hassan's monthly tracking: a Month by month table, and the chart by month.
  ok('monthly: Month by month shows a chart first, a bar per month', (await s.locator('#monthchart li[data-month]').count()) >= 3 && (await s.getAttribute('#mtoggle', 'aria-pressed')) === 'false');
  await s.click('#mtoggle'); await s.waitForSelector('#monthtable');
  ok('monthly: Show as table gives the full table with a total, focus kept', (await s.locator('#monthtable tbody tr[data-month]').count()) >= 3 && (await s.textContent('#monthtable')).includes('All ') && await s.evaluate(() => document.activeElement.id === 'mtoggle'));
  await s.click('#by-month'); await s.waitForFunction(() => location.hash.includes('by=month')); await settled(s);
  ok('monthly: the chart groups by month, kept in the address', (await s.getAttribute('#by-month', 'aria-pressed')) === 'true' && (await s.textContent('#dk-t')) === 'Revenue by month' && (await s.getAttribute('#trend', 'aria-label')).includes('by month'));
  await s.focus('#trend'); await s.keyboard.press('End');
  ok('monthly: arrow keys read a month', /^[A-Z][a-z]+ \d{4}: revenue kept/.test(await s.textContent('#trendlive')), await s.textContent('#trendlive'));
  await s.click('#pre-month'); await s.waitForFunction(() => location.hash.includes('p=month')); await settled(s);
  ok('monthly: This month starts on the 1st', /^1 [A-Z]/.test(await s.textContent('#drange')) && (await s.locator('#monthtable tbody tr[data-month]').count()) === 1);
  await s.click('#pre-12m'); await s.waitForFunction(() => location.hash.includes('p=12m')); await settled(s);
  ok('monthly: Last 12 months lists 12 months, by month still on', (await s.locator('#monthtable tbody tr[data-month]').count()) === 12 && (await s.getAttribute('#by-month', 'aria-pressed')) === 'true');
  await s.screenshot({ path: shots + '/dash1b-monthly-1440.png', fullPage: true });
  await s.click('#by-week'); await s.waitForFunction(() => !location.hash.includes('by=month')); await settled(s);
  await s.click('#pre-90'); await s.waitForFunction(() => location.hash.includes('p=90')); await settled(s);
  ok('guest scores chart', (await s.locator('.dash-bars .fill').count()) >= 1 && (await s.getAttribute('.dash-bars', 'aria-label')).includes('out of 5'));
  await s.screenshot({ path: shots + '/dash1-landing-1440.png', fullPage: true });

  // ---------- Chart: keyboard reading and table view ----------
  await s.focus('#trend'); await s.keyboard.press('ArrowLeft');
  ok('chart: arrow keys show a week\'s figures', await s.isVisible('#trendtip') && (await s.textContent('#trendtip')).includes('Revenue kept') && (await s.textContent('#trendlive')).startsWith('Week of'));
  await s.screenshot({ path: shots + '/dash2-chart-tooltip.png' });
  const weeks = await s.evaluate(() => document.querySelectorAll('#trend .tick[text-anchor="middle"]').length);
  await s.click('#ttoggle');
  ok('table view: pressed, with one row per week', (await s.getAttribute('#ttoggle', 'aria-pressed')) === 'true' && (await s.locator('#tview tbody tr').count()) >= weeks && !(await s.isVisible('#trend')));
  ok('table view: focus stays on the toggle', await s.evaluate(() => document.activeElement.id === 'ttoggle'));
  await s.click('#ttoggle');
  ok('back to the chart', (await s.getAttribute('#ttoggle', 'aria-pressed')) === 'false' && await s.isVisible('#trend svg'));

  // ---------- Sorting ----------
  const names = () => s.$$eval('#tourtable tbody th a', (as) => as.map((a) => a.textContent));
  ok('sorted by revenue (no costs recorded), highest first', (await s.getAttribute('th:has(#sort-revenue)', 'aria-sort')) === 'descending');
  await s.click('#sort-tour');
  const byName = await names();
  ok('sort by tour name, A to Z', (await s.getAttribute('th:has(#sort-tour)', 'aria-sort')) === 'ascending' && byName.join() === [...byName].sort((a, b) => a.localeCompare(b)).join(), byName.join());
  await s.click('#sort-tour');
  ok('sort again reverses', (await names()).join() === [...byName].reverse().join() && (await s.getAttribute('th:has(#sort-tour)', 'aria-sort')) === 'descending');
  await s.click('#sort-score');
  const scores = await s.$$eval('#tourtable tbody tr', (rs) => rs.map((r) => r.children[8].textContent.trim()));
  ok('sort by score: highest first, no scores last', (await s.getAttribute('th:has(#sort-score)', 'aria-sort')) === 'descending' && scores[scores.length - 1] === 'None' && parseFloat(scores[0]) >= parseFloat(scores[1]), scores.join('|'));
  ok('focus stays on the sorted column', await s.evaluate(() => document.activeElement.id === 'sort-score'));

  // ---------- Filters ----------
  await s.selectOption('#dtype', 'Health'); await s.waitForFunction(() => location.hash.includes('type=Health')); await settled(s);
  const revH = await tileValue(s, 'Revenue kept');
  ok('tour type: Health changes the figures', revH !== rev90 && (await s.textContent('#drange')).includes('Health tours only'), `${rev90} -> ${revH}`);
  ok('tour type: only Health tours listed', (await s.$$eval('#tourtable tbody th .sub .muted', (x) => x.map((e) => e.textContent))).every((t) => t === 'Health'));
  ok('tour type: focus stays on the filter', await s.evaluate(() => document.activeElement.id === 'dtype'));
  await s.selectOption('#dtype', ''); await s.waitForFunction(() => !location.hash.includes('type=')); await settled(s);
  await s.click('#pre-30'); await s.waitForFunction(() => location.hash.includes('p=30')); await settled(s);
  ok('last 30 days: pressed and the range says 30 days', (await s.getAttribute('#pre-30', 'aria-pressed')) === 'true' && (await s.textContent('#drange')).includes('the 30 days before'));
  await s.click('#pre-year'); await s.waitForFunction(() => location.hash.includes('p=year')); await settled(s);
  ok('this year: starts on 1 January', (await s.textContent('#drange')).startsWith('1 Jan'));
  // Custom: checked in the page first.
  await s.click('#pre-custom');
  ok('custom: the dates show and take focus', await s.isVisible('#dfrom') && await s.evaluate(() => document.activeElement.id === 'dfrom'));
  await s.fill('#dfrom', '2026-11-20'); await s.fill('#dto', '2026-11-01'); await s.click('#dapply');
  ok('custom: last day before the first is refused in the page', (await s.textContent('#dto-e')).includes('cannot be before') && !s.url().includes('from='));
  await s.fill('#dto', '2026-12-06'); await s.click('#dapply'); await s.waitForFunction(() => location.hash.includes('from=2026-11-20')); await settled(s);
  const revC = await tileValue(s, 'Revenue kept');
  ok('custom range changes the figures', revC !== rev90 && (await s.textContent('#drange')).startsWith('20 Nov 2026 to 6 Dec 2026'), `${rev90} -> ${revC}`);
  // Empty range.
  await s.evaluate(() => { location.hash = '#/dashboard?from=2020-01-01&to=2020-01-31'; }); await settled(s);
  ok('empty range: says so, tables and charts say why', await s.isVisible('#dempty') && (await s.textContent('#tempty')).includes('no trend to show') && !(await s.locator('#ttoggle').count()) && (await s.textContent('section[aria-labelledby="dk-s"]')).includes('No guest scores') && (await s.textContent('section[aria-labelledby="dk-rank"]')).includes('At least two tours'));
  await s.screenshot({ path: shots + '/dash3-empty.png', fullPage: true });
  // A range the server refuses keeps the filters on screen.
  await s.evaluate(() => { location.hash = '#/dashboard?from=2019-01-01&to=2026-01-01'; }); await settled(s);
  ok('too long a range: the reason, with the filters still there', (await s.textContent('.note.bad')).includes('three years') && await s.isVisible('#dfilter'));

  // ---------- Links out ----------
  await s.evaluate(() => { location.hash = '#/dashboard'; }); await settled(s);
  await s.click('a[href="#/week"].btn'); await s.waitForSelector('#headline');
  ok('link to the weekly service summary', s.url().endsWith('#/week'));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  const tl = s.locator('#tourtable tbody th a').first(); const tn = await tl.textContent();
  await tl.click(); await s.waitForFunction(() => !document.querySelector('[data-dash]') && document.querySelector('#pane h1'));
  ok('tour link opens it in Tour design', /#\/design\/\w+/.test(s.url()) && (await s.textContent('#pane')).includes(tn), s.url());
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-risk');
  await s.locator('.dash-risk a').first().click(); await s.waitForFunction(() => !document.querySelector('[data-dash]') && /#\/departures\/[0-9a-f-]{36}/.test(location.hash) && !document.querySelector('#pane .loading'));
  ok('at-risk link opens the departure', /#\/departures\/[0-9a-f-]{36}/.test(s.url()));
  await s.close();

  // ---------- 1024 wide ----------
  const m = await newPage(1024, 800);
  await signIn(m, 'hassan.omar@auctours.example', MD_PW); await m.waitForSelector('[data-dash] #trend svg');
  ok('1024: no sideways scroll', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(await m.evaluate(() => document.documentElement.scrollWidth)));
  ok('1024: tours table fits its card', await m.evaluate(() => { const w = document.querySelector('#tours .table-wrap'); return w.scrollWidth <= w.clientWidth + 1; }));
  ok('1024: chart fits its card', await m.evaluate(() => document.querySelector('#trend svg').getBoundingClientRect().right <= document.querySelector('#trend').getBoundingClientRect().right + 1));
  await m.screenshot({ path: shots + '/dash4-1024.png', fullPage: true });
  await m.close();

  // ---------- Customer care: no dashboard ----------
  const c = await newPage();
  await signIn(c, 'lina.emad@auctours.example', CC_PW);
  ok('customer care: no Dashboard in the menu', (await c.locator('.side a[data-k="dashboard"]').count()) === 0);
  await c.evaluate(() => { location.hash = '#/dashboard'; }); await c.waitForFunction(() => location.hash === '#/queue');
  ok('customer care: the address goes to her home page, the service queue', !(await c.locator('[data-dash]').count()));
  await c.close();
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0]); }
ok('no browser dialogs', dialogs.length === 0, dialogs.join(' | '));
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
