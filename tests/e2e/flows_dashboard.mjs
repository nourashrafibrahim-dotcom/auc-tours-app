// Click-through for the business dashboard, the managing director's home page (redesign of 7 Dec):
// landing, "Needs you now", four key figures compared only with earlier figures, every filter and Reset,
// the tour scorecard (chart, table, sorting), the trend (auto by week or month, keyboard reading, table),
// empty and error states, links out, no sideways scroll at 1024 and 375 (stacked tables, thinned axis labels),
// and Customer Care without a dashboard. Final screenshots: final-1440.png, final-768.png, final-375.png.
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
// Waits until the dashboard has repainted for a new address (the old page is dimmed, then replaced).
const settled = (pg) => pg.waitForFunction(() => { const d = document.querySelector('[data-dash]'); return d && d.dataset.dash === location.hash && !d.classList.contains('busy'); });
const setHash = async (pg, h) => { await pg.evaluate((h) => { location.hash = h; }, h); await settled(pg); };
const press = async (pg, sel, hashPart) => { await pg.click(sel); await pg.waitForFunction((x) => x === '' ? location.hash === '#/dashboard' : location.hash.includes(x), hashPart); await settled(pg); };
const noSideScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const small = (pg, sel) => pg.$$eval(sel, (els) => els.filter((e) => e.offsetParent).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.textContent.trim().slice(0, 30)));
const cairo = (n) => { const d = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Full-page shots resize the window for a moment, so the rail's width animation is switched off for them.
const fullShot = async (pg, name) => { await pg.addStyleTag({ content: '.console, .console * { transition: none !important; }' }); await pg.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await pg.waitForTimeout(150); await pg.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const money = (t) => Number(String(t).replace(/[^\d.]/g, ''));

try {
  // ---------- Landing ----------
  const s = await newPage();
  await signIn(s, 'hassan.omar@auctours.example', MD_PW);
  await s.waitForSelector('[data-dash] .dash-kpis'); await skipTips(s);
  ok('managing director lands on the dashboard', s.url().endsWith('#/dashboard'), s.url());
  const menu = await s.$$eval('.side a', (as) => as.map((a) => a.dataset.k));
  ok('Dashboard is the first menu entry, before This week', menu[0] === 'dashboard' && menu[1] === 'week', menu.join(','));
  ok('Dashboard is the current page in the menu', (await s.getAttribute('.side a[data-k="dashboard"]', 'aria-current')) === 'page');
  ok('page header: one title and a one-line description', (await s.locator('#pane h1').count()) === 1 && (await s.textContent('.dash > .phead + p.muted')).length > 20);
  ok('order: header, filters, needs you now, key figures, scorecard, trend', JSON.stringify(await s.$$eval('.dash > *', (els) => els.map((e) => e.id || e.querySelector('h2')?.id || e.className.split(' ')[0])))
    === JSON.stringify(['row', 'muted', 'dfilter', 'dk-n', 'dk-k', 'dk-s', 'dk-t']), JSON.stringify(await s.$$eval('.dash > *', (els) => els.map((e) => e.id || e.querySelector('h2')?.id || e.className))));
  ok('last 90 days is the default, Reset is off with a reason', (await s.getAttribute('#pre-90', 'aria-pressed')) === 'true' && await s.isDisabled('#dreset') && !!(await s.getAttribute('#dreset', 'aria-describedby')));
  ok('the applied range is written once', (await s.textContent('#drange')).includes('to ') && (await s.locator('#drange').count()) === 1, await s.textContent('#drange'));

  // ---------- Needs you now ----------
  ok('needs you: departures at risk, each a link to the departure', (await s.locator('#needs-risk .dash-risk a[href^="#/departures/"]').count()) >= 1);
  ok('needs you: one must be decided now, listed first', (await s.textContent('#needs-risk .dash-risk li:first-child .chip')) === 'Decide now');
  ok('needs you: approvals waiting, with a count and a link', /\d/.test(await s.textContent('#needs-approvals')) && (await s.getAttribute('#needs-approvals a', 'href')) === '#/approvals');
  ok('needs you: reviews to answer, with a count and a link', /\d/.test(await s.textContent('#needs-reviews')) && (await s.getAttribute('#needs-reviews a', 'href')) === '#/reviews');
  ok('needs you: the weekly service summary is a link here, not a button by the title', (await s.getAttribute('#needs-week', 'href')) === '#/week' && !(await s.locator('.phead .btn').count()));

  // ---------- Key figures ----------
  ok('four key figures: revenue kept, guests, score, cancellation rate', JSON.stringify(await s.$$eval('.dash-kpi', (ks) => ks.map((k) => k.dataset.k))) === '["revenue","guests","score","cancel"]');
  const rev90 = await tile(s, 'revenue');
  ok('revenue kept is shown in EGP', /^EGP [\d,]+/.test(rev90), rev90);
  ok('guests carry the fill', /% full/.test(await s.textContent('.dash-kpi[data-k="guests"]')));
  ok('no earlier figures: no comparison on any figure, one line says so', (await s.locator('.dash-kpi .delta').count()) === 0 && (await s.textContent('#dcompare')).includes('nothing to compare with yet')
    && !(await s.textContent('.dash-kpis')).includes('No earlier figures'));
  // The fixture records no trip costs for the departures that ran, so no profit figure and no margin.
  ok('no costs recorded: no Profit figure, one notice says how to get it', !(await s.locator('.dash-kpi[data-k="profit"]').count()) && (await s.textContent('#dprofit')).includes('preparation checklist')
    && (await s.getAttribute('#dprofit a', 'href')) === '#/departures' && !(await s.textContent('[data-dash]')).includes('100% margin'));

  // ---------- Tour scorecard ----------
  const bars = await s.$$eval('#scorechart li', (ls) => ls.map((l) => ({ v: l.querySelector('.val')?.textContent || '', w: l.querySelector('.fill')?.getBoundingClientRect().width || 0, meta: l.querySelector('.meta').textContent })));
  ok('scorecard: a bar per tour, most revenue first, value written on the bar', bars.length >= 3 && bars.filter((b) => b.v).every((b, i, a) => !i || money(a[i - 1].v) >= money(b.v)) && bars[0].w > bars[1].w, JSON.stringify(bars));
  ok('scorecard: fill and score beside each bar', /% full, scored \d\.\d of 5/.test(bars[0].meta) && bars.some((b) => b.meta.includes('No departures in this range')), bars.map((b) => b.meta).join(' | '));
  ok('scorecard: a text summary', (await s.textContent('#ssum')).includes('kept the most'));
  ok('scorecard: each tour links to Tour design', (await s.locator('#scorechart a.nm[href^="#/design/"]').count()) === bars.length);
  ok('one place per tour: no separate tours table, score bars or top and bottom lists', !(await s.locator('#tourtable, #monthchart, .dash-bars, .dash-rank').count()));
  await s.click('#stoggle'); await s.waitForSelector('#tourtable');
  ok('scorecard table: pressed, a row per tour, focus kept', (await s.getAttribute('#stoggle', 'aria-pressed')) === 'true' && (await s.locator('#tourtable tbody tr').count()) === bars.length && await s.evaluate(() => document.activeElement.id === 'stoggle'));
  ok('scorecard table: no Profit or Margin columns while no costs are recorded', !(await s.locator('#sort-profit, #sort-margin').count()) && (await s.textContent('#sview')).includes('appear once trip costs are recorded'));
  ok('scorecard table: sorted by revenue, highest first', (await s.getAttribute('th:has(#sort-revenue)', 'aria-sort')) === 'descending');
  const names = () => s.$$eval('#tourtable tbody th a', (as) => as.map((a) => a.textContent));
  await s.click('#sort-tour');
  const byName = await names();
  ok('sort by tour name, A to Z', (await s.getAttribute('th:has(#sort-tour)', 'aria-sort')) === 'ascending' && byName.join() === [...byName].sort((a, b) => a.localeCompare(b)).join(), byName.join());
  await s.click('#sort-tour');
  ok('sort again reverses', (await names()).join() === [...byName].reverse().join() && (await s.getAttribute('th:has(#sort-tour)', 'aria-sort')) === 'descending');
  await s.click('#sort-score');
  const scores = await s.$$eval('#tourtable tbody td[data-label="Score"]', (tds) => tds.map((t) => t.textContent.trim()));
  ok('sort by score: highest first, no scores last', (await s.getAttribute('th:has(#sort-score)', 'aria-sort')) === 'descending' && scores[scores.length - 1] === 'None' && parseFloat(scores[0]) >= parseFloat(scores[1]), scores.join('|'));
  ok('focus stays on the sorted column', await s.evaluate(() => document.activeElement.id === 'sort-score'));
  await s.click('#stoggle');
  ok('back to the scorecard chart', (await s.getAttribute('#stoggle', 'aria-pressed')) === 'false' && await s.isVisible('#scorechart'));

  // ---------- Trend ----------
  ok('trend: by month for a 90-day range, without a choice in the address', (await s.getAttribute('#by-month', 'aria-pressed')) === 'true' && (await s.textContent('#dk-t')) === 'Revenue kept by month' && !s.url().includes('by='));
  ok('trend: an image with a summary, columns drawn, values on the columns', (await s.getAttribute('#trend', 'role')) === 'img' && (await s.getAttribute('#trend', 'aria-label')).includes('The best month was')
    && (await s.locator('#trend path.col.rev').count()) > 0 && (await s.locator('#trend text.vl').count()) > 0);
  ok('trend: revenue only while costs are missing', (await s.locator('#trend path.col.pro').count()) === 0);
  await s.focus('#trend'); await s.keyboard.press('End'); await s.keyboard.press('ArrowLeft');
  ok('trend: arrow keys read a month with its guests and fill', /^[A-Z][a-z]+ \d{4}.*: revenue kept EGP [\d,]+, \d+ guests?, (\d+% full|no departures)\./.test(await s.textContent('#trendlive')), await s.textContent('#trendlive'));
  ok('trend: the tooltip shows guests and departures', await s.isVisible('#trendtip') && /guest.*departure/.test(await s.textContent('#trendtip')));
  await s.screenshot({ path: shots + '/dash2-chart-tooltip.png' });
  const nMonths = await s.$$eval('#trend path.col.rev', (p) => p.length);
  await s.click('#ttoggle');
  ok('trend table: pressed, a row per month and a total, focus kept', (await s.getAttribute('#ttoggle', 'aria-pressed')) === 'true' && (await s.locator('#trendtable tbody tr').count()) >= 3
    && (await s.textContent('#trendtable tr.total')).includes('All ') && await s.evaluate(() => document.activeElement.id === 'ttoggle') && !(await s.isVisible('#trend')), String(nMonths));
  ok('trend table: fill and guests per month', (await s.locator('#trendtable td[data-label="Fill"]').count()) >= 3 && (await s.locator('#trendtable td[data-label="Guests"]').count()) >= 3);
  await s.click('#ttoggle');
  ok('back to the trend chart', (await s.getAttribute('#ttoggle', 'aria-pressed')) === 'false' && await s.isVisible('#trend svg'));
  await fullShot(s, 'final-1440');

  // ---------- Filters: each one changes the figures and the address ----------
  await press(s, '#pre-30', 'p=30');
  ok('last 30 days: pressed, in the address, the range moves', (await s.getAttribute('#pre-30', 'aria-pressed')) === 'true' && (await s.textContent('#drange')).includes(new Date(cairo(-29) + 'T12:00:00Z').getUTCDate() + ' '));
  ok('trend: by week for a 30-day range', (await s.getAttribute('#by-week', 'aria-pressed')) === 'true' && (await s.textContent('#dk-t')) === 'Revenue kept by week');
  await press(s, '#by-month', 'by=month');
  ok('trend: choosing by month is kept in the address', (await s.getAttribute('#by-month', 'aria-pressed')) === 'true' && s.url().includes('by=month') && (await s.getAttribute('#trend', 'aria-label')).includes('by month'));
  ok('focus stays on the grouping', await s.evaluate(() => document.activeElement.id === 'by-month'));
  await press(s, '#pre-month', 'p=month');
  const revM = await tile(s, 'revenue');
  ok('this month: starts on the 1st, the figures change, a new range drops the chosen grouping', /^Showing 1 [A-Z]/.test(await s.textContent('#drange')) && revM !== rev90 && !s.url().includes('by='), `${rev90} -> ${revM}`);
  await press(s, '#pre-12m', 'p=12m');
  ok('last 12 months: 12 months in the trend, by month', (await s.getAttribute('#trend', 'aria-label')).includes('by month, 12 months'), await s.getAttribute('#trend', 'aria-label'));
  await press(s, '#pre-year', 'p=year');
  ok('this year: starts on 1 January', (await s.textContent('#drange')).includes('1 Jan'));
  await press(s, '#pre-90', '');
  await s.selectOption('#dtype', 'Health'); await s.waitForFunction(() => location.hash.includes('type=Health')); await settled(s);
  const revH = await tile(s, 'revenue');
  ok('tour type: Health changes the figures and the address', revH !== rev90 && s.url().includes('type=Health'), `${rev90} -> ${revH}`);
  ok('tour type: only Health tours in the scorecard', (await s.$$eval('#scorechart .nm .muted', (x) => x.map((e) => e.textContent))).every((t) => t === 'Health'));
  ok('tour type: focus stays on the filter', await s.evaluate(() => document.activeElement.id === 'dtype'));
  await s.selectOption('#dtype', ''); await s.waitForFunction(() => !location.hash.includes('type=')); await settled(s);
  // Custom: checked in the page first.
  await s.click('#pre-custom');
  ok('custom: the dates show and take focus', await s.isVisible('#dfrom') && await s.evaluate(() => document.activeElement.id === 'dfrom'));
  await s.fill('#dfrom', cairo(-5)); await s.fill('#dto', cairo(-20)); await s.click('#dapply');
  ok('custom: last day before the first is refused in the page', (await s.textContent('#dto-e')).includes('cannot be before') && !s.url().includes('from='));
  // A range with departures in the days before it: every figure now says how it changed, and against what.
  await s.fill('#dfrom', cairo(-10)); await s.fill('#dto', cairo(0)); await s.click('#dapply'); await s.waitForFunction((f) => location.hash.includes('from=' + f), cairo(-10)); await settled(s);
  const revC = await tile(s, 'revenue');
  ok('custom range changes the figures and the address', revC !== rev90 && s.url().includes('to=' + cairo(0)), `${rev90} -> ${revC}`);
  const deltas = await s.$$eval('.dash-kpi .delta', (d) => d.map((x) => x.textContent.trim()));
  ok('earlier figures: comparisons appear, in words, against a named period', deltas.length >= 2 && deltas.every((t) => /Up|Down|No change/.test(t)) && (await s.textContent('#dcompare')).includes('Changes compare with the 11 days before'), deltas.join(' | '));
  ok('comparisons name the period for screen readers', (await s.locator('.dash-kpi .delta .sr').count()) === (await s.locator('.dash-kpi .delta [aria-hidden="true"]').count()));
  // Reset: back to the last 90 days, all tours.
  ok('Reset is on once a filter is set', !(await s.isDisabled('#dreset')));
  await press(s, '#dreset', '');
  ok('Reset: last 90 days, all tours, same figures as at first', (await s.getAttribute('#pre-90', 'aria-pressed')) === 'true' && (await s.inputValue('#dtype')) === '' && (await tile(s, 'revenue')) === rev90 && await s.isDisabled('#dreset'));
  ok('Reset: focus on the default range', await s.evaluate(() => document.activeElement.id === 'pre-90'));

  // ---------- Empty and error states ----------
  await setHash(s, '#/dashboard?from=2020-01-01&to=2020-01-31');
  ok('empty range: says which range found nothing, with a way out', await s.isVisible('#dempty') && (await s.textContent('#dempty')).includes('1 Jan to 31 Jan 2020') && await s.isVisible('#e12m') && await s.isVisible('#ereset'));
  ok('empty range: no empty charts or zero figures', !(await s.locator('.dash-kpis, #scorechart, #trend').count()) && await s.isVisible('#needs-risk'));
  await s.screenshot({ path: shots + '/dash3-empty.png', fullPage: true });
  await press(s, '#e12m', 'p=12m');
  ok('empty range: Show the last 12 months', (await s.getAttribute('#pre-12m', 'aria-pressed')) === 'true' && await s.isVisible('.dash-kpis'));
  // A range the server refuses keeps the filters on screen.
  await setHash(s, '#/dashboard?from=2019-01-01&to=2026-01-01');
  ok('too long a range: the reason, with the filters still there', (await s.textContent('.note.bad')).includes('three years') && await s.isVisible('#dfilter'));
  // Loading: the first visit shows the page's outline, not a spinner.
  await s.route('**/api/staff/dashboard*', async (r) => { await new Promise((ok2) => setTimeout(ok2, 700)); await r.continue(); });
  await s.evaluate(() => { location.hash = '#/week'; }); await s.waitForSelector('#headline');
  await s.evaluate(() => { location.hash = '#/dashboard'; }); await s.waitForSelector('.dash[aria-busy="true"] .skel');
  ok('loading: the outline of the page with its title, not a spinner', (await s.textContent('#pane h1')) === 'Dashboard' && (await s.locator('#pane .skel').count()) >= 3);
  await s.waitForSelector('[data-dash] .dash-kpis'); await s.unroute('**/api/staff/dashboard*');

  // ---------- Links out ----------
  await s.click('#needs-week'); await s.waitForSelector('#headline');
  ok('needs you: the weekly service summary opens', s.url().endsWith('#/week'));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  await s.click('#needs-approvals a'); await s.waitForFunction(() => location.hash === '#/approvals' && !document.querySelector('[data-dash]') && document.querySelector('#pane h1') && !document.querySelector('#pane .loading'));
  ok('needs you: approvals opens', (await s.textContent('#pane h1')).includes('Approvals'));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  await s.click('#needs-reviews a'); await s.waitForFunction(() => location.hash === '#/reviews' && !document.querySelector('[data-dash]') && document.querySelector('#pane h1') && !document.querySelector('#pane .loading'));
  ok('needs you: reviews opens', s.url().endsWith('#/reviews'));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  const tl = s.locator('#scorechart a.nm').first(); const tn = await tl.locator('.tn').textContent();
  await tl.click(); await s.waitForFunction(() => !document.querySelector('[data-dash]') && document.querySelector('#pane h1') && !document.querySelector('#pane .loading'));
  ok('scorecard tour opens it in Tour design', /#\/design\/\w+/.test(s.url()) && (await s.textContent('#pane')).includes(tn), s.url());
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-risk');
  await s.locator('.dash-risk a').first().click(); await s.waitForFunction(() => !document.querySelector('[data-dash]') && /#\/departures\/[0-9a-f-]{36}/.test(location.hash) && !document.querySelector('#pane .loading'));
  ok('at-risk link opens the departure', /#\/departures\/[0-9a-f-]{36}/.test(s.url()));
  await s.goBack(); await s.waitForSelector('[data-dash] .dash-kpis');
  const tiny = await small(s, '[data-dash] .segbtn, [data-dash] .btn, [data-dash] .sortbtn');
  const lowLinks = await s.$$eval('[data-dash] a.act, [data-dash] .dash-risk a, [data-dash] a.nm', (as) => as.filter((a) => a.offsetParent && a.getBoundingClientRect().height < 43.5).map((a) => a.textContent.trim().slice(0, 30)));
  ok('44 px targets: range, grouping, toggles, links in cards', !tiny.length && !lowLinks.length, [...tiny, ...lowLinks].join(','));
  ok('no em dash on the page', !(await s.textContent('[data-dash]')).includes('—'));
  await s.close();

  // ---------- 1024 wide ----------
  const m = await newPage(1024, 800);
  await signIn(m, 'hassan.omar@auctours.example', MD_PW); await m.waitForSelector('[data-dash] #trend svg'); await skipTips(m);
  ok('1024: no sideways scroll', await noSideScroll(m), String(await m.evaluate(() => document.documentElement.scrollWidth)));
  ok('1024: trend fits its card', await m.evaluate(() => document.querySelector('#trend svg').getBoundingClientRect().right <= document.querySelector('#trend').getBoundingClientRect().right + 1));
  await m.click('#stoggle'); await m.waitForSelector('#tourtable');
  ok('1024: scorecard table fits its card', await m.evaluate(() => { const w = document.querySelector('#sview .table-wrap'); return w.scrollWidth <= w.clientWidth + 1; }));
  await m.click('#stoggle');
  await m.screenshot({ path: shots + '/dash4-1024.png', fullPage: true });
  await m.close();

  // ---------- 768 wide ----------
  const t = await newPage(768, 1000);
  await signIn(t, 'hassan.omar@auctours.example', MD_PW); await t.waitForSelector('[data-dash] #trend svg'); await skipTips(t);
  ok('768: no sideways scroll', await noSideScroll(t));
  await fullShot(t, 'final-768');
  await t.close();

  // ---------- 375 wide (phone) ----------
  const p = await newPage(375, 812);
  await signIn(p, 'hassan.omar@auctours.example', MD_PW); await p.waitForSelector('[data-dash] #trend svg'); await skipTips(p);
  ok('375: no sideways scroll', await noSideScroll(p), String(await p.evaluate(() => document.documentElement.scrollWidth)));
  await fullShot(p, 'final-375');
  ok('375: trend fits the screen', await p.evaluate(() => document.querySelector('#trend svg').getBoundingClientRect().right <= innerWidth));
  await setHash(p, '#/dashboard?p=90&by=week'); await p.waitForSelector('#trend svg');
  const axis = await p.evaluate(() => { const ls = [...document.querySelectorAll('#trend text.xl')].map((t) => t.getBoundingClientRect()); return { n: ls.length, weeks: Number(document.querySelector('#trend').getAttribute('aria-label').match(/(\d+) weeks/)?.[1] || 0), overlap: ls.some((r, i) => i && r.left < ls[i - 1].right + 2) }; });
  ok('375: week labels thin out and never run together', axis.n < Number(axis.weeks) && !axis.overlap, JSON.stringify(axis));
  await p.click('#stoggle'); await p.waitForSelector('#tourtable');
  ok('375: scorecard table becomes stacked rows, nothing cut off', await p.evaluate(() => { const w = document.querySelector('#sview .table-wrap'); const td = document.querySelector('#tourtable tbody td'); return w.scrollWidth <= w.clientWidth + 1 && getComputedStyle(td).display === 'flex' && getComputedStyle(td, '::before').content.includes('Departures'); }));
  ok('375: sorting still works from the stacked table', await p.isVisible('#sort-tour') && (await (async () => { await p.click('#sort-tour'); return p.getAttribute('th:has(#sort-tour)', 'aria-sort'); })()) === 'ascending');
  await p.click('#ttoggle'); await p.waitForSelector('#trendtable');
  ok('375: trend table stacked, nothing cut off', await p.evaluate(() => { const w = document.querySelector('#tview .table-wrap'); return w.scrollWidth <= w.clientWidth + 1; }) && await noSideScroll(p));
  ok('375: 44 px buttons', (await small(p, '[data-dash] .segbtn, [data-dash] .btn, [data-dash] .sortbtn')).length === 0, (await small(p, '[data-dash] .segbtn, [data-dash] .btn, [data-dash] .sortbtn')).join(','));
  await fullShot(p, 'dash5-375-tables');
  await p.close();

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
