// Persona journeys on a phone (390x844), end to end: Hannah (safari traveller), Klaus (health traveller) and Karim
// (guide), from personas/journeys.json, plus a check for each traveller (T-xx) and guide (G-xx) finding of the
// UX journey audit of 6 Dec: finished trip without "next" (T-01), name filled in and "your guide answers first" (T-02),
// replies reach a guest without an account (T-03), My trips shows the booking made on this device (T-04), health
// details with consent at checkout (T-05), recovery reference (T-06), rating filled in (T-07), one h1 (T-08),
// itinerary by day (T-09), 44px links (T-10), "On your trip now" (T-11), native score radios (T-12); the guide's
// trips list (G-02), call buttons (G-03), waiting ticks (G-04), 5/10/20 minute replies (G-05), Settings (G-06),
// milestones by day (G-07), references (G-08) and the app without signal (G-01, Playwright offline).
// Usage: node tests/e2e/flows_journeys_phone.mjs [baseUrl] [shotsDir]. Needs a fresh database with
// tests/e2e/running_trip.sql, the staff passwords in E2E_CC_PW and E2E_GD_PW, TEST_DB and HEALTH_KEY (as in tests/run-all.sh).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [], dialogs = [];
const newContext = async (w = 390, h = 844) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  return ctx;
};
const newPage = async (ctx) => {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  return p;
};
const call = async (method, path, body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const staffToken = async (email, pw) => (await call('POST', '/staff/login', { email, password: pw })).body.token;
const psql = (q) => execFileSync('psql', ['-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', process.env.TEST_DB || 'auc_tours_test', '-c', q], { encoding: 'utf8' }).trim();
const U = Date.now().toString(36);
const shot = (p, name, full = true) => p.screenshot({ path: `${shots}/j-${name}.png`, fullPage: full });
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const oneH1 = (p) => p.evaluate(() => document.querySelectorAll('h1').length === 1);
// Every visible button and link (not inline text links) is at least 44px tall.
const smallTargets = (p, scope = 'body') => p.evaluate((scope) => [...document.querySelectorAll(`${scope} a, ${scope} button, ${scope} select`)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest('.tip'); }).map((e) => `${e.tagName} "${(e.textContent || '').trim().slice(0, 30)}" ${Math.round(e.getBoundingClientRect().height)}`), scope);
const noEmDash = (p) => p.evaluate(() => !document.body.innerText.includes('\u2014'));
const skipTips = async (p) => { await p.waitForTimeout(500); while (await p.locator('.tip [data-t=skip], .tip [data-t=next]').count()) { const s = p.locator('.tip [data-t=skip]'); if (await s.count()) await s.click(); else await p.click('.tip [data-t=next]'); await p.waitForTimeout(150); } };
const travellerReady = (p) => p.waitForFunction(() => !document.querySelector('#app .loading'), null, { timeout: 15000 });
const CC = process.env.E2E_CC_PW, GD = process.env.E2E_GD_PW;

try {
  const lina = await staffToken('lina.emad@auctours.example', CC);
  const karimT = await staffToken('karim.mansour@auctours.example', GD);

  // =====================================================================================================
  // Hannah: discover, book, ask before the trip, travel (jeep late, guide answers), review
  // =====================================================================================================
  const hc = await newContext(); const h = await newPage(hc);
  // 01 Discover: first visit, intro, "Plan a desert safari", the tour list
  await h.goto(base + '/'); await h.waitForSelector('.intro');
  await shot(h, 't01-intro', false);
  for (let i = 0; i < 4; i++) await h.click('.intro a.btn');
  await h.waitForSelector('input[name=why]'); await h.check('input[value=safari]'); await h.click('#go');
  await h.waitForSelector('.tcard:not(.skel)'); await h.waitForTimeout(300);
  ok('hannah: Explore has a title and a line saying what it is for', (await h.textContent('.h-page')) === 'Tours from Cairo' && (await h.textContent('.lede')).includes('per person'));
  ok('hannah: safari tips explain the screen', await h.locator('.tip').count() === 1);
  await shot(h, 't02-explore-tip', false);
  await skipTips(h);
  ok('hannah: safari filter chosen from the first-run choice', (await h.getAttribute('.filter[data-f="safari"]', 'aria-pressed')) === 'true' && (await h.locator('.tcard').count()) === 2);
  await h.click('.filter[data-f="all"]');
  await h.selectOption('#ts', 'low');
  const prices = await h.$$eval('.tcard .pr', (els) => els.map((e) => +e.textContent.replace(/\D/g, '')));
  ok('search: sort by price, low to high', prices.length === 3 && prices.every((x, i) => !i || prices[i - 1] <= x), prices.join(','));
  await h.selectOption('#ts', 'high');
  const hi = await h.$$eval('.tcard .pr', (els) => els.map((e) => +e.textContent.replace(/\D/g, '')));
  ok('search: sort by price, high to low', hi.every((x, i) => !i || hi[i - 1] >= x));
  await h.selectOption('#ts', 'date');
  await h.fill('#q', 'white'); ok('search: by name narrows the list', (await h.locator('.tcard').count()) === 1 && (await h.textContent('#cnt')) === '1 tour');
  await h.fill('#q', 'safaga'); ok('search: by place', (await h.locator('.tcard').count()) === 1 && (await h.textContent('.tcard')).includes('Safaga'));
  await h.fill('#q', '');
  await h.click('.filter[data-f="health"]'); ok('filter: health trips only', (await h.locator('.tcard').count()) === 1);
  await h.click('.filter[data-f="all"]');
  // N-02: each card shows the real terms of its shown date, from the API's cancel_terms (live settings), never a blanket claim.
  const apiTours = (await call('GET', '/tours')).body.tours;
  const chipFor = (ct) => !ct ? '' : ct.refund_percent_now >= 100 ? 'Free cancellation until' : ct.refund_percent_now > 0 ? `${ct.partial_percent}% back if you cancel` : 'No refund if you cancel';
  const cards = await h.$$eval('.tcard', (els) => els.map((e) => [e.getAttribute('href').split('/').pop(), e.textContent]));
  ok('N-02: Explore cards show each date\'s own cancellation terms', cards.length === 3 && cards.every(([code, txt]) => { const t = apiTours.find((x) => x.code === code); const want = chipFor(t.next_departure && t.next_departure.cancel_terms); return want ? txt.includes(want) : !txt.includes('cancel'); })
    && cards.every(([code, txt]) => !/Free cancellation(?! until)/.test(txt)), JSON.stringify(cards.map(([c, t]) => [c, (t.match(/(Free cancellation[^\d]*\d+ \w+|\d+% back if you cancel|No refund if you cancel)/) || [''])[0]])));
  const wbTerms = apiTours.find((x) => x.code === 'wb').next_departure.cancel_terms;
  ok('N-02: "Free cancellation" only while that date\'s free window is open', apiTours.every((t) => !t.next_departure || (t.next_departure.cancel_terms.refund_percent_now === 100) === (new Date(t.next_departure.cancel_terms.free_until) >= Date.now())));
  ok('explore: no horizontal scroll, 44px targets', await noScroll(h) && (await smallTargets(h, '#app')).length === 0, (await smallTargets(h, '#app')).join(' | '));
  await shot(h, 't03-explore');
  await h.click('.tcard[href="#/tour/wb"]'); await h.waitForSelector('#book'); await skipTips(h);
  ok('T-08: the tour page has one h1', await oneH1(h));
  ok('T-09: itinerary under day headings', (await h.$$eval('#i ~ .days .dayh, .days .dayh', (els) => els.map((e) => e.textContent))).join(',') === 'Day 1,Day 2,Day 3' && (await h.locator('.days .steps li > span.muted').count()) === 0);
  await shot(h, 't04-tour');
  await h.goto(base + '/#/help'); await h.waitForSelector('#hq'); await h.fill('#hq', 'cancel');
  ok('help: FAQ search finds the cancellation answer', (await h.locator('.hitem:not([hidden])').count()) >= 1 && (await h.textContent('.hitem:not([hidden])')).toLowerCase().includes('cancel'));
  ok('T-08: help has one h1', await oneH1(h));
  // 02 Book: date, travellers, hold, terms, card, confirmation
  await h.goto(base + '/#/tour/wb'); await h.waitForSelector('.date:not([disabled])');
  await h.click('.date:not([disabled]) >> nth=0'); await h.click('#book'); await h.waitForSelector('#f'); await skipTips(h);
  ok('checkout: a safari has no health box, and points to a private health question', (await h.locator('#hd').count()) === 0 && (await h.locator('#lead a[href="#/health"]').count()) === 1);
  const tall = await h.evaluate(() => [...document.querySelectorAll('#f a')].map((a) => Math.round(a.getBoundingClientRect().height)));
  ok('T-10: links on checkout are 44px tall', tall.every((x) => x >= 44), tall.join(','));
  // N-02: the terms for the chosen date are on the checkout, before payment.
  const pol = await h.textContent('#policy');
  ok('N-02: checkout shows the chosen date\'s cancellation terms before payment', wbTerms.refund_percent_now >= 100 ? pol.includes(`Free cancellation until ${wbTerms.free_until_time}`) : pol.includes(`${wbTerms.partial_percent}% back if you cancel`) || pol.includes('No refund'), pol.slice(0, 120));
  ok('N-02: the terms sit before "Continue to payment"', await h.evaluate(() => !!(document.querySelector('#policy').compareDocumentPosition(document.querySelector('#f button[type=submit]')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  const HMAIL = `hannah.${U}@example.com`;
  await h.fill('#tn0', 'Hannah Becker'); await h.fill('#em', HMAIL); await h.selectOption('#cc', '+49'); await h.fill('#ph', '151 2345 6789');
  await shot(h, 't05-checkout');
  await h.click('#f button[type=submit]'); await h.waitForSelector('#cn');
  ok('N-02: the payment terms box names this booking\'s terms', (await h.textContent('label:has(#agree)')).includes(wbTerms.refund_percent_now >= 100 ? 'Free cancellation until' : `${wbTerms.partial_percent}% back`));
  await h.fill('#cn', '4242 4242 4242 4242'); await h.fill('#ex', '1230'); await h.fill('#cv', '123'); await h.fill('#nm', 'Hannah Becker'); await h.check('#agree');
  await shot(h, 't06-pay');
  await h.click('#f button[type=submit]'); await h.waitForSelector('text=Payment received');
  const href = ((await h.textContent('#res')).match(/AT-\d+/) || [''])[0];
  ok('hannah: booked and confirmed in the app', /^AT-\d+$/.test(href));
  await skipTips(h);
  ok('T-01: before the trip, the pick-up hint points to the pick-up card below', (await h.textContent('#bh ~ p, #res')).includes('add your hotel below') && (await h.locator('#pf').count()) === 1);
  ok('T-01: before the trip, help offers the pick-up time, not "my pick-up is late"', (await h.textContent('#hh ~ .menu')).includes('Ask about my pick-up time') && !(await h.textContent('#hh ~ .menu')).includes('pick-up is late'));
  await shot(h, 't07-mytrip-paid');
  // T-04: My trips shows the booking made on this device, with an offer to keep it with an account
  await h.click('#tabs [data-nav="trip"]'); await h.waitForSelector('.trip-card');
  ok('T-04: My trips shows the booking just made, without signing in', (await h.textContent('.trip-card')).includes(href) && (await h.textContent('.trip-card')).includes('Booked'));
  ok('T-04: offer to keep it with an account, prefilled', (await h.getAttribute('#keeph ~ .row a.btn', 'href')).includes(encodeURIComponent(HMAIL)) && (await h.textContent('#fh')) === 'Find another booking');
  ok('search: My trips has Upcoming and Past tabs', (await h.textContent('[data-tab="up"]')).includes('Upcoming (1)') && (await h.textContent('[data-tab="past"]')).includes('Past and cancelled (0)'));
  ok('my trips: one h1, 44px targets', await oneH1(h) && (await smallTargets(h, '#app')).length === 0, (await smallTargets(h, '#app')).join(' | '));
  await shot(h, 't08-mytrips-guest');
  // 03 Ask before the trip: pick-up time; name already filled in (T-02)
  await h.click('.trip-card'); await h.waitForSelector('#hh');
  await h.click('#hh ~ .menu a:has-text("Ask about my pick-up time")'); await h.waitForSelector('#rf');
  ok('T-02: name filled in from the booking', (await h.inputValue('#rn')) === 'Hannah Becker' && (await h.inputValue('#rb')) === href && (await h.inputValue('#re')) === HMAIL);
  ok('T-02: before the trip, the office replies', (await h.textContent('#askline')).includes('We reply here within'));
  ok('N-12: "Message us" is the page title once, not three times', (await h.evaluate(() => [...document.querySelectorAll('h1, h2, .top-title')].filter((e) => e.textContent.trim() === 'Message us').length)) === 1);
  await h.fill('#rm', 'What time is the hotel pick-up on the first morning?');
  await h.click('#rf button[type=submit]'); await h.waitForSelector('#rfo');
  const hrq = ((await h.textContent('#rf .note')).match(/RQ-\d+/) || [''])[0];
  ok('hannah: request acknowledged with a reference, first send works', /^RQ-\d+$/.test(hrq) && (await h.textContent('#rf')).includes('saved on this device'));
  await shot(h, 't09-ask-sent');
  // Customer care answers in the console (API here); Hannah sees it without an account (T-03)
  let r = await call('POST', `/staff/queue/${hrq}/reply`, { message: 'Hi Hannah, the jeep collects you at 7:00 from your hotel lobby.' }, lina);
  ok('lina: reply sent', r.status === 200, JSON.stringify(r.body).slice(0, 200));
  await h.goto(base + '/#/'); await h.waitForSelector('.tcard:not(.skel)');
  await h.waitForFunction(() => document.querySelector('#tabs [data-nav="messages"]').classList.contains('dot'), null, { timeout: 8000 }).catch(() => {});
  ok('T-03: Messages tab shows a new reply', (await h.getAttribute('#tabs [data-nav="messages"]', 'class') || '').includes('dot') && (await h.getAttribute('#tabs [data-nav="messages"]', 'aria-label')) === 'Messages, new message');
  await h.click('#tabs [data-nav="messages"]'); await h.waitForSelector('#yrh');
  ok('T-03: Messages lists the request with "New reply"', (await h.textContent('section[aria-labelledby="yrh"] .menu')).includes(hrq) && (await h.textContent('section[aria-labelledby="yrh"] .menu')).includes('New reply'));
  ok('messages: title and a line saying what it is for', (await h.textContent('.h-page')) === 'Messages' && (await h.locator('.lede').count()) === 1);
  await shot(h, 't10-messages-new-reply');
  await h.click(`section[aria-labelledby="yrh"] .menu a[href="#/ask/${hrq}"]`); await h.waitForSelector('#fres .msgs');
  ok('T-03: the reply opens without typing the reference', (await h.textContent('#fres')).includes('7:00 from your hotel lobby') && (await h.textContent('#app h1')) === 'Your request');
  // N-12: one title, the conversation first with the answer box under it, the lookup folded away, no second message form.
  ok('N-12: one "Your request" title (the top bar says Messages)', (await h.textContent('#top .top-title')) === 'Messages' && (await h.evaluate(() => [...document.querySelectorAll('h1, h2, .top-title')].filter((e) => e.textContent.trim() === 'Your request').length)) === 1);
  ok('N-12: the conversation comes first, the answer box under it', await h.evaluate(() => { const c = document.querySelector('#conv'), a = document.querySelector('#fa'); return !!c && c.contains(a) && c.querySelector('.msgs').compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING; }));
  ok('N-12: the lookup form is hidden once the request is loaded, and no new-message form', await h.isHidden('#ff') && (await h.locator('#rf').count()) === 0 && await h.isVisible('#fother') && await h.isVisible('#fmore a[href="#/ask"]'));
  const tallH = await h.evaluate(() => document.documentElement.scrollHeight);
  ok('N-12: the request page is short (under 1,300 px on a phone)', tallH < 1300, String(tallH));
  await h.click('#fother'); ok('N-12: "Find another request" opens the lookup', await h.isVisible('#ff') && (await h.getAttribute('#fother', 'aria-expanded')) === 'true' && await h.evaluate(() => document.activeElement.id === 'fr'));
  await h.click('#fother');
  await shot(h, 't11-request');
  await h.click('#fsolved'); await h.waitForSelector('text=This request is now closed');
  await h.click('#tabs [data-nav="messages"]'); await h.waitForSelector('#yrh');
  ok('T-03: once read, no new-reply mark', !(await h.textContent('section[aria-labelledby="yrh"] .menu')).includes('New reply') && !((await h.getAttribute('#tabs [data-nav="messages"]', 'class')) || '').includes('dot'));

  // 04 Travel: on the day, the jeep is late. Road Guest (fixture) is on Karim's running trip.
  const today = await call('GET', '/guide/today', null, karimT);
  const road = today.body.guests.find((g) => g.lead === 'Road Guest');
  const tc = await newContext(); const t = await newPage(tc);
  await t.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  await t.goto(base + '/#/trip'); await t.waitForSelector('#rf');
  await t.fill('#rf', road.reference); await t.fill('#em', 'road.guest@example.com'); await t.click('#f button[type=submit]'); await t.waitForSelector('#prh');
  ok('T-01: a running trip shows its next stop under day headings', (await t.textContent('section[aria-labelledby="prh"] > p')).includes('Next:') && (await t.locator('#res .dayh').count()) === 3);
  ok('T-01: on the trip, help offers "My pick-up is late"', (await t.textContent('#hh ~ .menu')).includes('My pick-up is late'));
  await shot(t, 't12-mytrip-running');
  await t.click('#tabs [data-nav="trip"]'); await t.waitForSelector('.trip-card');
  ok('T-11: a running trip is under "On your trip now"', (await t.textContent('#tab-up h2')) === 'On your trip now');
  await t.click('.trip-card'); await t.waitForSelector('#hh');
  await t.click('#hh ~ .menu a:has-text("My pick-up is late")'); await t.waitForSelector('#rf');
  ok('T-02: name filled in, and "your guide answers first"', (await t.inputValue('#rn')) === 'Road Guest' && (await t.textContent('#askline')).includes('your guide Karim answers first'));
  await shot(t, 't13-ask-late');
  await t.fill('#rm', 'Our jeep has not arrived at Hotel Nile. We are in the lobby.');
  await t.click('#rf button[type=submit]'); await t.waitForSelector('#rfo');
  const late = ((await t.textContent('#rf .note')).match(/RQ-\d+/) || [''])[0];
  ok('hannah: the first send works and says the guide answers first', /^RQ-\d+$/.test(late) && (await t.textContent('#rf .note')).includes('Your guide Karim answers first'));

  // =====================================================================================================
  // Karim: prepare (trips, plan, guests, a copy on the phone), receive, resolve, update offline, close
  // =====================================================================================================
  const kc = await newContext(); const k = await newPage(kc);
  await k.goto(base + '/guide.html'); await k.waitForSelector('#em');
  await k.fill('#em', 'karim.mansour@auctours.example'); await k.fill('#pw', GD); await k.click('button[type=submit]'); await k.waitForSelector('#ml');
  await k.waitForTimeout(600); if (await k.locator('.tip').count()) await k.keyboard.press('Escape');
  ok('G-07: milestones grouped by day, today marked', (await k.locator('#ml .gday').count()) === 3 && (await k.textContent('#ml .gday:nth-child(2) summary')).includes('Today'));
  ok('G-06: Settings is labelled in the bottom bar', (await k.textContent('#gnav a[href="#/settings"]')).trim() === 'Settings');
  const calls = await k.$$eval('#gh ~ .pickup a.btn.call, .pickup a.btn.call', (els) => els.map((e) => [e.getAttribute('href'), Math.round(e.getBoundingClientRect().height)]));
  ok('G-03: guests have 44px call buttons', calls.length >= 1 && calls.every(([hr, ht]) => hr.startsWith('tel:') && ht >= 44), JSON.stringify(calls));
  ok('karim: the late jeep request needs him', (await k.textContent('section[aria-labelledby="rh"] .msgs')).includes('Road Guest') && (await k.textContent('section[aria-labelledby="rh"] .chip')).includes('needs you'));
  ok('guide today: one h1, no horizontal scroll', await oneH1(k) && await noScroll(k));
  await shot(k, 'g01-today');
  // G-02: all his trips, today first, each opens read-only
  await k.click('a[href="#/trips"]'); await k.waitForSelector('#tq');
  const tl = await k.$$eval('.trip-card', (els) => els.map((e) => e.textContent));
  ok('G-02: trips list, today first, then by date', tl.length >= 5 && tl[0].includes('Today, day 2 of 3'), tl.length + ' ' + (tl[0] || '').replace(/\s+/g, ' ').slice(0, 80));
  await k.fill('#tq', '13 dec'); ok('search: guide trips by date', (await k.locator('li[data-q]:not([hidden])').count()) === 1);
  await k.fill('#tq', '');
  await shot(k, 'g02-trips');
  await k.click('li[data-q] >> nth=1'); await k.waitForSelector('#ml');
  ok('N-15: a read-only plan has no checkboxes and no "done" counts', (await k.locator('#ml input').count()) === 0 && (await k.locator('#ml .planlist li').count()) === 8 && !(await k.textContent('#ml')).includes('done'));
  ok('N-15: no repeated "Day 1," under the Day 1 heading', !/Day \d+,/.test(await k.textContent('#ml')));
  ok('N-15: no bottom-bar tab is current on another trip\'s page', (await k.locator('#gnav [aria-current="page"]').count()) === 0);
  ok('G-02: an upcoming trip opens read-only with plan and guests', (await k.locator('#ml .planlist li').count()) === 8 && (await k.textContent('#gh')) === 'Guests and needs' && (await k.textContent('.chip')).match(/In \d+ days|Tomorrow/) !== null);
  await shot(k, 'g03-trip-later');
  // Receive and resolve: the request with references (G-08), 5/10/20 minute replies (G-05), keep open
  await k.goto(base + '/guide.html#/request/' + late); await k.waitForSelector('#rf');
  ok('G-08: request and booking references shown', (await k.textContent('#refs')).includes(late) && (await k.textContent('#refs')).includes(road.reference));
  // N-17: the three quick replies look the same, also under the pointer.
  await k.hover('[data-q="On my way, 20 minutes"]');
  const borders = await k.$$eval('#quick [data-q]', (els) => els.map((e) => getComputedStyle(e).borderTopColor + '|' + getComputedStyle(e).filter));
  ok('N-17: the 20 min chip keeps its border on hover, like 5 and 10 min', new Set(borders).size === 1 && !borders[0].includes('brightness'), borders.join(' / '));
  await k.click('[data-q="On my way, 20 minutes"]');
  ok('G-05: quick reply with 20 minutes', (await k.inputValue('#rm')) === 'On my way, 20 minutes' && (await k.locator('#quick [data-q]').count()) === 3);
  await k.fill('#rm', 'The driver has a flat tyre. New pick-up 8:30, I will be there myself.');
  await shot(k, 'g04-request');
  await k.click('button[data-outcome="open"]'); await k.waitForSelector('text=Sent. The request stays with you.');
  ok('S-03 (guide app): after "keep open" the request says the guide replied', (await k.textContent('.tags')).includes('You replied, still open') && (await k.textContent('#rf')).includes('the office takes over'));
  await k.click('a.back'); await k.waitForSelector('#ml');
  ok('S-03 (guide app): Today does not ask him to reply again', (await k.textContent('section[aria-labelledby="rh"]')).includes('You replied, still open') && (await k.textContent('section[aria-labelledby="rh"] .chip')) === 'None waiting');
  // Hannah sees the guide's reply in Messages without an account
  await t.click('#tabs [data-nav="messages"]'); await t.waitForSelector('#yrh');
  ok('hannah: the guide\'s reply is marked new in Messages', (await t.textContent('section[aria-labelledby="yrh"] .menu')).includes(late) && (await t.textContent('section[aria-labelledby="yrh"] .menu')).includes('New reply'));
  await t.click(`a[href="#/ask/${late}"]`); await t.waitForSelector('#fres .msgs');
  ok('hannah: reads the new pick-up time', (await t.textContent('#fres')).includes('New pick-up 8:30'));
  // Update: the phone loses signal. Ticks wait on the phone (G-04); the app reopens from its copy (G-01).
  await k.evaluate(() => navigator.serviceWorker.ready);
  await kc.setOffline(true);
  await k.check('#ml input >> nth=0'); await k.waitForSelector('li.pending');
  ok('G-04: a tick without signal is marked waiting and counted apart', (await k.textContent('li.pending')).includes('Waiting to send') && (await k.textContent('section[aria-labelledby="mh"] .row')).includes('1 of 8 done') /* N-16: counted the same as in its day */ && (await k.textContent('section[aria-labelledby="mh"] .row')).includes('1 waiting to send'));
  ok('karim: the header says 1 update is waiting', (await k.textContent('#sync')).includes('1 waiting'));
  await shot(k, 'g05-offline-tick');
  await k.reload(); await k.waitForSelector('#ml', { timeout: 15000 }).catch(() => {});
  ok('G-01: reopening without signal shows the saved trip', (await k.locator('#ml .gday').count()) === 3 && (await k.locator('.pickup li').count()) >= 1);
  ok('G-01: with a clear "Offline, showing what was saved at" notice', /Offline, showing what was saved at \d\d:\d\d/.test(await k.textContent('#stale').catch(() => '')));
  ok('G-01: the waiting tick is still marked after reopening', (await k.locator('li.pending').count()) === 1);
  await shot(k, 'g06-offline-reload');
  await k.goto(base + '/guide.html#/trips'); await k.waitForSelector('.trip-card', { timeout: 15000 }).catch(() => {});
  ok('G-01: the trips list opens offline too', (await k.locator('.trip-card').count()) >= 5 && (await k.locator('#stale').count()) === 1);
  await kc.setOffline(false);
  await k.goto(base + '/guide.html#/'); await k.waitForSelector('#ml');
  await k.waitForFunction(() => document.querySelector('#sync') && document.querySelector('#sync').textContent.includes('All sent'), null, { timeout: 15000 }).catch(() => {});
  await k.reload(); await k.waitForSelector('#ml');
  ok('G-01/G-04: back online, the waiting tick is sent', (await k.textContent('#sync')).includes('All sent') && (await k.locator('li.pending').count()) === 0 && (await k.textContent('section[aria-labelledby="mh"] .row')).includes('1 of 8 done') && (await k.locator('#stale').count()) === 0);
  // Close: Karim marks the request solved; Hannah confirms
  await k.goto(base + '/guide.html#/request/' + late); await k.waitForSelector('#rf');
  await k.fill('#rm', 'Picked up at 8:30, all on board.'); await k.click('button[data-outcome="solved"]'); await k.waitForSelector('#ml');
  await t.goto(base + '/#/ask/' + late); await t.reload(); await t.waitForSelector('#fq');
  await t.click('#fsolved'); await t.waitForSelector('text=This request is now closed');
  ok('karim: the guest confirmed, no open request left', (await call('GET', '/guide/today', null, karimT)).body.requests.every((x) => x.reference !== late));

  // 05 Review: a finished trip (AT-4104, Ana Lopez) shows no "next" stop and no pick-up hint (T-01)
  const ac = await newContext(); const a = await newPage(ac);
  await a.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  await a.goto(base + '/#/trip'); await a.waitForSelector('#rf');
  await a.fill('#rf', 'AT-4104'); await a.fill('#em', 'ana.lopez@example.com'); await a.click('#f button[type=submit]'); await a.waitForSelector('#ratego');
  const res = await a.textContent('#res');
  ok('T-01: finished trip says when it finished, no "next", no "updates this"', (await a.textContent('section[aria-labelledby="prh"] > p')).includes('Trip finished on') && !res.includes(', next') && !res.includes('Next:') && !res.includes('updates this as you go'));
  ok('T-01: no "add your hotel below" on a finished trip', !res.includes('add your hotel below'));
  ok('T-01: help on a finished trip: "Something went wrong on my trip"', (await a.textContent('#hh ~ .menu')).includes('Something went wrong on my trip') && !(await a.textContent('#hh ~ .menu')).includes('pick-up is late'));
  ok('T-08: My trip has one h1', await oneH1(a));
  await shot(a, 't14-finished-trip');
  await a.click('#ratego'); await a.waitForSelector('#sf');
  ok('T-12: the score is a group of native radio buttons', (await a.locator('#sf input[type=radio][name=sc]').count()) === 5);
  await a.focus('#sf input[value="3"]'); await a.keyboard.press('ArrowRight');
  ok('T-12: arrow keys move the score', await a.isChecked('#sf input[value="4"]'));
  await a.click('#sf .score[data-n="5"]'); await a.fill('#scm', 'Wonderful stars.'); await a.click('#sf button[type=submit]'); await a.waitForSelector('#vf');
  ok('T-07: the review rating is filled in with the score', await a.isChecked('#vf input[name=vr][value="5"]'));
  await shot(a, 't15-review');
  await a.fill('#vt', 'Karim knew every rock. The White Desert at sunrise was unreal.'); await a.click('#vf button[type=submit]'); await a.waitForSelector('text=Your public review');
  ok('hannah: review published', (await a.textContent('#res')).includes('Your public review'));

  // =====================================================================================================
  // Klaus: ask the health team, book with consented health details, complain, recover, close
  // =====================================================================================================
  const xc = await newContext(); const x = await newPage(xc);
  await x.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  const KMAIL = `klaus.${U}@example.com`;
  await x.goto(base + '/#/tour/he'); await x.waitForSelector('#book'); await skipTips(x);
  await x.click('a[href="#/health"]'); await x.waitForSelector('#hf');
  await x.selectOption('#ht', 'Is this program right for my condition?');
  await x.fill('#hq', 'I have psoriasis on my knees. Is the black sand program right for me?');
  await x.fill('#hn', 'Klaus Meyer'); await x.fill('#he', KMAIL);
  ok('klaus: Send waits for consent and says why', await x.isDisabled('#hs') && await x.isVisible('#hs-r'));
  await x.check('#hc'); await x.click('#hs'); await x.waitForSelector('text=Question sent');
  ok('klaus 01: question sent with an HQ reference', /HQ-\d+/.test(await x.textContent('#hf')));
  // 02 Book with consent for medical details (T-05)
  await x.goto(base + '/#/tour/he'); await x.waitForSelector('.date:not([disabled])');
  await x.click('.date:not([disabled]) >> nth=0'); await x.click('#book'); await x.waitForSelector('#hd'); await skipTips(x);
  ok('T-05: health checkout has a private, optional health details box', (await x.textContent('#hd legend')).includes('Health details for our doctor') && !(await x.isChecked('#mdc')));
  await x.fill('#tn0', 'Klaus Meyer'); await x.fill('#em', KMAIL); await x.selectOption('#cc', '+49'); await x.fill('#ph', '170 111 2222');
  await x.fill('#md', 'Psoriasis on both knees. I take methotrexate weekly.');
  await x.click('#f button[type=submit]');
  ok('T-05: details are not sent without consent', await x.isVisible('#mdc-e') && (await x.locator('#cn').count()) === 0);
  await x.check('#mdc');
  await shot(x, 'k01-checkout-health');
  await x.click('#f button[type=submit]'); await x.waitForSelector('#cn');
  await x.fill('#cn', '4242 4242 4242 4242'); await x.fill('#ex', '1230'); await x.fill('#cv', '123'); await x.fill('#nm', 'Klaus Meyer'); await x.check('#agree');
  await x.click('#f button[type=submit]'); await x.waitForSelector('text=Payment received'); await skipTips(x);
  const kref = ((await x.textContent('#res')).match(/AT-\d+/) || [''])[0];
  ok('N-13: "Ask a health question" appears once on My trip', (await x.locator('#res a[href="#/health"]').count()) === 1, String(await x.locator('#res a[href="#/health"]').count()));
  ok('N-13: an airport pick-up asks for the flight, not where to meet', (await x.textContent('#pf')).includes('flight') && !(await x.textContent('#pf')).includes('knows where to meet you'));
  ok('T-05: My trip says the health details are shared, privately', (await x.textContent('#hdh')).includes('Health details') && (await x.textContent('section[aria-labelledby="hdh"]')).includes('Shared'));
  const sealed = psql(`select count(*) from health_question h join booking b on b.id = h.booking_id where b.reference = '${kref}' and h.topic = 'Medical details for my booking' and position('methotrexate'::bytea in h.question_encrypted) = 0`);
  ok('T-05: stored as a health question for the booking, encrypted', sealed === '1', sealed);
  await shot(x, 'k02-mytrip-health');
  // 03 Complain during the trip: a running health trip (fixture) goes to its guide first, flagged high, acknowledged with a reference
  psql(`insert into trip(tour_id, guide_id, start_date, end_date, capacity, status) select id, (select id from staff where email = 'mona.adel@auctours.example'), (now() at time zone 'Africa/Cairo')::date - 3, (now() at time zone 'Africa/Cairo')::date + 10, 8, 'Confirmed' from tour where code = 'he' on conflict do nothing`);
  const krun = psql(`with t as (select tr.id from trip tr join tour o on o.id = tr.tour_id where o.code = 'he' and tr.start_date = (now() at time zone 'Africa/Cairo')::date - 3),
    x as (select id from tourist where email = '${KMAIL}')
    insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference) select x.id, t.id, 1, 30000, 'Confirmed', 'Paid', 'PAY-K-${U}' from t, x returning reference`).split('\n')[0];
  psql(`insert into booking_traveller(booking_id, full_name, is_lead) select id, 'Klaus Meyer', true from booking where reference = '${krun}'`);
  // The running booking was not made on this device: Klaus finds it once, then it is remembered with the other one.
  await x.goto(base + '/#/trip'); await x.waitForSelector('#rf'); await x.fill('#rf', krun); await x.fill('#em', KMAIL); await x.click('#f button[type=submit]'); await x.waitForSelector('#hh');
  await x.goto(base + '/#/trip'); await x.waitForSelector('.trip-card');
  ok('T-04/T-11: both of Klaus\'s bookings on this device, the running one first', (await x.locator('#tab-up .trip-card').count()) === 2 && (await x.textContent('#tab-up h2')) === 'On your trip now');
  await shot(x, 'k03-mytrips-two');
  await x.goto(base + `/#/ask?topic=Complaint&ref=${krun}`); await x.waitForSelector('#rf');
  ok('klaus 03: name filled in, guide answers first', (await x.inputValue('#rn')) === 'Klaus Meyer' && (await x.textContent('#askline')).includes('your guide Mona answers first'), krun + ' / ' + (await x.inputValue('#rn')) + ' / ' + (await x.textContent('#askline')));
  await x.fill('#rm', 'My 10:00 treatment session was moved without telling me.');
  await x.click('#rf button[type=submit]'); await x.waitForSelector('#rfo');
  const kcx = ((await x.textContent('#rf .note')).match(/RQ-\d+/) || [''])[0];
  const kq = await call('GET', `/requests/${kcx}?email=${encodeURIComponent(KMAIL)}`);
  ok('klaus 03: acknowledged straight away with a reference, with his guide', kq.body.request.updates.some((u) => u.automatic && u.body.includes(kcx)) && kq.body.request.handled_by === 'Guide');
  ok('klaus 03: flagged high priority', psql(`select priority from request where reference = '${kcx}'`) === 'High');
  // 04 Recover: a finished health trip scored low opens a recovery case; the reference and time are shown (T-06)
  const kold = psql(`with t as (select tr.id from trip tr join tour o on o.id = tr.tour_id where o.code = 'he' and tr.status = 'Completed' order by tr.start_date limit 1),
    x as (select id from tourist where email = '${KMAIL}')
    insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference) select x.id, t.id, 1, 30000, 'Confirmed', 'Paid', 'PAY-K2-${U}' from t, x returning reference`).split('\n')[0];
  psql(`insert into booking_traveller(booking_id, full_name, is_lead) select id, 'Klaus Meyer', true from booking where reference = '${kold}'`);
  await x.goto(base + '/#/trip'); await x.waitForSelector('#rf'); await x.fill('#rf', kold); await x.fill('#em', KMAIL); await x.click('#f button[type=submit]'); await x.waitForSelector('#ratego');
  await x.click('#ratego'); await x.waitForSelector('#sf');
  await x.click('#sf .score[data-n="2"]'); await x.fill('#scm', 'Sessions moved twice and nobody told me.'); await x.click('#sf button[type=submit]'); await x.waitForSelector('#vf');
  const rec = ((await x.textContent('#res')).match(/RQ-\d+/) || [''])[0];
  ok('T-06: low score gives the recovery reference and a time frame', /^RQ-\d+$/.test(rec) && (await x.textContent('#res')).includes('we reply within 15 minutes'));
  ok('T-07: the review rating starts at his score', await x.isChecked('#vf input[name=vr][value="2"]'));
  await shot(x, 'k04-low-score');
  r = await call('POST', `/staff/queue/${rec}/reply`, { message: 'Dear Klaus, I am sorry. We refund one session and add a free session next winter.' }, lina);
  ok('lina: recovery reply sent', r.status === 200);
  // 05 Close: Klaus reads it in Messages and confirms
  await x.goto(base + '/#/messages'); await x.waitForSelector('#yrh');
  ok('klaus 05: recovery reply marked new in Messages, with the booking filter', (await x.textContent('section[aria-labelledby="yrh"] .menu')).includes(rec) && (await x.textContent('section[aria-labelledby="yrh"] .menu')).includes('New reply') && (await x.locator('[data-mf]').count()) >= 3);
  await shot(x, 'k05-messages');
  await x.click(`a[href="#/ask/${rec}"]`); await x.waitForSelector('#fq');
  await x.click('#fsolved'); await x.waitForSelector('text=This request is now closed');
  ok('klaus 05: confirms solved, the case closes', psql(`select status from request where reference = '${rec}'`) === 'Closed');

  // ---------- Every traveller screen at 390: one h1, 44px targets, no em dash, no sideways scroll; and at 1440 ----------
  const screens = ['#/', '#/tour/si', '#/trip', '#/messages', '#/help', '#/ask', '#/health', '#/settings', '#/contact', '#/terms', '#/privacy', `#/trip/${kref}`];
  for (const s of screens) {
    await x.goto(base + '/' + s); await travellerReady(x); await x.waitForTimeout(250); await skipTips(x);
    const small = await smallTargets(x, '#app');
    ok(`screen ${s}: one h1, 44px targets, no em dash, fits the phone`, await oneH1(x) && small.length === 0 && await noEmDash(x) && await noScroll(x), small.slice(0, 4).join(' | '));
    await shot(x, 's-' + (s.replace(/[#/]+/g, '-').replace(/^-|-$/g, '') || 'explore'));
  }
  const wc = await newContext(1440, 900); const w = await newPage(wc);
  await w.addInitScript(() => localStorage.setItem('auc-seen', '1'));
  for (const s of ['#/', '#/tour/wb', '#/trip']) {
    await w.goto(base + '/' + s); await travellerReady(w); await w.waitForTimeout(250);
    const fr = await w.evaluate(() => { const r = document.querySelector('.frame').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(innerWidth - r.right), w: Math.round(r.width) }; });
    ok(`N-14 1440 ${s}: a centred, wider column with the tabs under the header`, Math.abs(fr.l - fr.r) <= 2 && fr.w > 600 && fr.w <= 760
      && await w.evaluate(() => document.querySelector('#tabs').hidden || document.querySelector('#tabs').getBoundingClientRect().top < document.querySelector('#app').getBoundingClientRect().top), JSON.stringify(fr));
    await shot(w, 'w-' + (s.replace(/[#/]+/g, '-').replace(/^-|-$/g, '') || 'explore'), false);
  }
  // Guide screens: no em dash, 44px targets
  for (const s of ['#/', '#/trips', '#/settings']) {
    await k.goto(base + '/guide.html' + s); await k.waitForFunction(() => document.querySelector('#app h1') && !document.querySelector('#app .loading'), null, { timeout: 15000 });
    const small = await smallTargets(k, '#app');
    ok(`guide ${s}: one h1, 44px targets, no em dash, fits the phone`, await oneH1(k) && small.length === 0 && await noEmDash(k) && await noScroll(k), small.slice(0, 4).join(' | '));
  }
} catch (e) { ok('flow ran to the end', false, e.message.split('\n')[0]); for (const pg of browser.contexts().flatMap((c) => c.pages())) await pg.screenshot({ path: `${shots}/j-fail-${browser.contexts().indexOf(pg.context())}.png`, fullPage: true }).catch(() => {}); }
ok('no browser dialogs', dialogs.length === 0, dialogs.join(' | '));
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
