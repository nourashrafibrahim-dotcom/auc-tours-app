// End-to-end click-through of the traveller app and staff console (run against scripts/dev.js).
// Usage: node tests/e2e/flows.mjs [baseUrl] [shotsDir]. Staff passwords come from E2E_MD_PW and E2E_CC_PW.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1280, h = 900) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p; };
const seen = (pg) => pg.addInitScript(() => localStorage.setItem('auc-seen', '1')); // skip the Welcome screen on pages that do not test it
const p = await newPage(390, 844); // the traveller app is a phone app

// First visit: four intro slides, "What brings you here?", then Tours with first-run tips (as in the prototype)
await p.goto(base + '/'); await p.waitForSelector('.intro .dots');
ok('intro slides on first visit', p.url().endsWith('#/start/1') && (await p.textContent('.step-of')) === '1 of 4' && await p.isHidden('#tabs'));
await p.screenshot({ path: shots + '/1-intro.png', fullPage: true });
for (const n of [2, 3, 4]) { await p.click('.intro a.btn'); await p.waitForSelector(`.step-of:text("${n} of 4")`); }
ok('last slide says Get started', (await p.textContent('.intro a.btn')).includes('Get started'));
await p.click('.intro a.btn'); await p.waitForSelector('.choices');
ok('choice screen: 4 options, Continue locked', (await p.locator('.choice').count()) === 4 && await p.isDisabled('#go'));
await p.screenshot({ path: shots + '/1a-choose.png', fullPage: true });
await p.click('.choice:has-text("Plan a desert safari")'); ok('picking an option unlocks Continue', await p.isEnabled('#go'));
await p.click('#go'); await p.waitForSelector('.tcard'); await p.waitForSelector('.tip');
ok('safari choice opens Tours with tips', (await p.textContent('.tip')).includes('1 of 3') && await p.isVisible('#tabs'));
await p.screenshot({ path: shots + '/1c-tips.png' });
await p.click('.tip [data-t=next]'); await p.waitForSelector('.tip .tip-c:text("2 of 3")');
await p.click('.tip [data-t=skip]'); ok('Skip tips closes them', (await p.locator('.tip').count()) === 0 && await p.evaluate(() => localStorage.getItem('auc-tipset') === 'none'));
await p.click('.filter[data-f="all"]'); await p.waitForSelector('.tcard >> nth=2');
ok('explore shows 3 tours', (await p.locator('.tcard').count()) === 3 && (await p.textContent('#cnt')).includes('3 tours'));
ok('explore shows next seats for W&B', (await p.textContent('main')).includes('4 seats left') && (await p.textContent('main')).includes('Next: Thu 10 Dec'));
ok('intro not shown again', await p.evaluate(() => localStorage.getItem('auc-seen') === '1') && await p.isVisible('#tabs'));
await p.goto(base + '/#/'); await p.waitForSelector('.tcard'); ok('second visit opens Tours directly', !p.url().includes('#/start'));
await p.fill('#q', 'siwa'); ok('search narrows the list', (await p.locator('.tcard').count()) === 1 && (await p.textContent('#cnt')).includes('1 tour'));
await p.fill('#q', ''); await p.click('.filter[data-f="health"]'); ok('health filter shows the Safaga trip', (await p.locator('.tcard').count()) === 1 && (await p.textContent('.tcard')).includes('Safaga'));
await p.click('.filter[data-f="all"]'); ok('all filter restores the list', (await p.locator('.tcard').count()) === 3);
ok('cards show the pick-up', (await p.textContent('.tcard >> nth=0')).includes('pick-up') || (await p.textContent('.tcard >> nth=0')).includes('Pick-up'));
await p.click('#dbtn'); await p.waitForSelector('#calp:not([hidden]) .cd');
ok('date filter opens a calendar with tour days marked', (await p.getAttribute('#dbtn', 'aria-expanded')) === 'true' && (await p.locator('.cd.has').count()) >= 1);
while (!(await p.locator('.cd[data-d="2026-12-10"]').count())) await p.click('#cnx');
await p.click('.cd[data-d="2026-12-10"]'); await p.click('.cd[data-d="2026-12-12"]');
ok('range picked', (await p.locator('.cd.on').count()) === 3 && (await p.textContent('#chint')).includes('10 Dec to 12 Dec'));
await p.screenshot({ path: shots + '/1e-dates.png', fullPage: true });
await p.click('#cshow');
ok('only tours leaving in the range show', (await p.locator('.tcard').count()) === 1 && (await p.textContent('.tcard')).includes('White & Black') && (await p.textContent('#dbtn')).includes('10 Dec to 12 Dec'));
await p.click('#dbtn'); await p.click('#cclr'); ok('Clear shows every tour again', (await p.locator('.tcard').count()) === 3 && (await p.textContent('#dbtn')).includes('Any date'));
await p.screenshot({ path: shots + '/1b-tours.png', fullPage: true });

// Tour page, book button disabled until a date is picked
await p.click('.tcard >> nth=0'); await p.waitForSelector('#book');
ok('tour page title', (await p.textContent('#app h1')).includes('White & Black') && (await p.textContent('.top-title')).includes('White & Black'));
ok('book disabled before date', await p.isDisabled('#book') && (await p.textContent('#bk-h')).includes('pick a date'));
ok('full date disabled', await p.locator('.date[disabled]').count() >= 1);
await p.click('.date:not([disabled]) >> nth=-1');
ok('book enabled after date', await p.isEnabled('#book') && /\d/.test(await p.textContent('#bk-h')));
ok('itinerary has Day 2 stops', (await p.textContent('.days')).includes('Crystal Mountain'));
ok('tour page offers a question link', (await p.locator('a[href^="#/ask?topic="]').count()) === 1);
ok('back arrow goes to tours', (await p.getAttribute('[data-back]', 'href')) === '#/');
ok('book now bar stays on screen while scrolling', await p.evaluate(() => { window.scrollTo(0, 600); const r = document.querySelector('#book').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; }));
await p.click('[data-jump="rv"]'); await p.waitForTimeout(500);
ok('reviews link stays on the tour page', (await p.evaluate(() => location.hash)) === '#/tour/wb' && (await p.isVisible('#book')));
ok('tour header has help', (await p.locator('#top [aria-label="Help"]').count()) === 1);
await p.screenshot({ path: shots + '/2-tour.png', fullPage: true });
await p.click('#book'); await p.waitForSelector('#f');

// Checkout validation then success
await p.click('button[type=submit]');
ok('checkout shows name error', await p.isVisible('#tn0-e'));
ok('checkout shows email error', await p.isVisible('#em-e'));
ok('checkout shows phone error', await p.isVisible('#ph-e'));
await p.click('#plus');
ok('total updates for 2', (await p.textContent('#tot')).includes('19,000') && (await p.textContent('#ncount')) === '2' && await p.isVisible('#tn1'));
await p.click('#plus'); await p.click('#minus'); ok('stepper goes back to 2', (await p.textContent('#ncount')) === '2' && (await p.locator('#others input').count()) === 1);
await p.fill('#tn0', 'Test Lead'); await p.fill('#tn1', 'Test Second'); await p.fill('#em', 'e2e.guest@example.com'); await p.fill('#ph', '12345'); await p.fill('#pk', 'Hotel Nile');
await p.click('button[type=submit]'); ok('short phone refused', await p.isVisible('#ph-e') && (await p.locator('#cn').count()) === 0);
await p.selectOption('#cc', ''); await p.fill('#ph', '7700 900123'); await p.click('button[type=submit]'); ok('missing country code explained', (await p.textContent('#ph-e')).includes('country code'));
await p.selectOption('#cc', '+44'); await p.fill('#nt', 'Celebrating a birthday on day 2.');
await p.screenshot({ path: shots + '/3-checkout.png', fullPage: true });
await p.click('button[type=submit]'); await p.waitForSelector('#cn');
ok('pay page shows timer', /\d+:\d\d/.test(await p.textContent('#left')));
await p.click('button[type=submit]'); ok('empty card form shows 5 errors', (await p.locator('.err:not([hidden])').count()) === 5 && await p.isVisible('#agree-e'));
await p.fill('#nm', 'Test Guest'); await p.fill('#ex', '1230'); ok('expiry formats as MM/YY', (await p.inputValue('#ex')) === '12/30'); await p.fill('#cv', '123'); await p.check('#agree');
await p.fill('#cn', '4242 4242 4242 4241'); await p.click('button[type=submit]'); ok('bad card number refused in browser', await p.isVisible('#cn-e'));
await p.fill('#cn', '4000 0000 0000 0002'); await p.click('button[type=submit]'); await p.waitForSelector('.note.bad');
ok('no test-card hint on checkout', !(await p.textContent('main')).includes('4000'));
ok('declined card message', (await p.textContent('.note.bad')).includes('declined') && await p.isVisible('#cn-e'));
ok('declined card keeps the other fields', (await p.inputValue('#nm')).length > 0 && (await p.inputValue('#cn')) === '');
await p.screenshot({ path: shots + '/4-pay-declined.png', fullPage: true });
await p.fill('#nm', 'Test Guest'); await p.fill('#ex', '1230'); await p.fill('#cv', '123'); await p.check('#agree');
await p.fill('#cn', '4242 4242 4242 4242'); await p.click('button[type=submit]'); await p.waitForSelector('text=Payment received');
const ref = ((await p.textContent('#res')).match(/AT-\d+/) || [''])[0];
ok('confirmation shows reference', /^AT-\d+$/.test(ref) && p.url().includes('#/trip/' + ref), ref);
ok('my trip shows the itinerary', (await p.textContent('#ith')) === 'Your itinerary' && (await p.textContent('#res')).includes('Crystal Mountain'));
ok('my trip header has help', (await p.locator('#top [aria-label="Help"]').count()) === 1);
await p.screenshot({ path: shots + '/5-paid.png', fullPage: true });

// My trip: shows booking, messages, pick-up, cancel with confirm
ok('my trip finds booking', (await p.textContent('#res')).includes(ref) && (await p.textContent('#bh')).includes('White & Black'));
ok('my trip shows confirmation message', (await p.textContent('.msgs')).includes('Booking confirmation') && (await p.textContent('.msgs')).includes(ref));
await p.click('text=All messages'); await p.waitForURL(/#\/messages/); await p.waitForSelector('h1.h-page:text("Messages")'); await p.waitForSelector('.msgs');
ok('messages tab shows the confirmation', (await p.textContent('.msgs')).includes('Booking confirmation') && (await p.textContent('main')).includes(ref));
await p.screenshot({ path: shots + '/5b-messages.png', fullPage: true });
await p.click('#tabs [data-nav="trip"]'); await p.waitForSelector('#rf'); await p.waitForSelector('.trip-card');
ok('guest my trips remembers the booking', (await p.textContent('.trip-card')).includes(ref) && (await p.inputValue('#em')) === 'e2e.guest@example.com');
await p.click('.trip-card'); await p.waitForSelector('#bh');
ok('pick-up shown for editing', (await p.inputValue('#pu')) === 'Hotel Nile');
await p.fill('#pu', ''); await p.click('text=Save pick-up'); ok('empty pick-up refused', await p.isVisible('#pu-e'));
await p.fill('#pu', 'Cairo Marriott, Zamalek'); await p.click('text=Save pick-up'); await p.waitForSelector('text=Pick-up saved');
ok('pick-up saved', (await p.inputValue('#pu')) === 'Cairo Marriott, Zamalek');
await p.click('#wtb'); ok('What to bring opens the tour list', await p.isVisible('#wtbl') && (await p.textContent('#wtbl')).includes('Warm layers') && (await p.getAttribute('#wtb', 'aria-expanded')) === 'true');
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#cal')]);
ok('Add to calendar gives a calendar file', dl.suggestedFilename() === `AUC-Tours-${ref}.ics`);
await p.click('#c1'); await p.waitForSelector('#c2');
ok('cancel asks to confirm', (await p.textContent('#cx')).includes('cannot be undone'));
await p.screenshot({ path: shots + '/6-cancel-confirm.png', fullPage: true });
await p.click('#c3'); ok('keep booking returns', await p.isVisible('#c1'));
await p.click('#c1'); await p.click('#c2'); await p.waitForSelector('text=cancelled, refund');
ok('cancel shows refund', (await p.textContent('#res')).includes('19,000'));
ok('cancellation message', (await p.textContent('.msgs')).includes('Cancellation confirmed'));
ok('full refund: no larger-refund request offered', (await p.locator('#lr').count()) === 0 && (await p.locator('#cal').count()) === 0);
ok('cancelled booking has no pick-up card', (await p.locator('#ph').count()) === 0 && (await p.locator('#c1').count()) === 0);
await p.screenshot({ path: shots + '/6b-cancelled-messages.png', fullPage: true });

// My trips wrong email
await p.goto(base + '/#/trip'); await p.waitForSelector('#rf');
await p.fill('#rf', ref); await p.fill('#em', 'someone@example.com'); await p.click('text=Find booking'); await p.waitForSelector('.note.bad');
ok('wrong email refused politely', (await p.textContent('#msg')).includes('could not find'));

// Health question: consent and phone rules, send, then the health team answers
await p.goto(base + '/#/tour/he'); await p.waitForSelector('a[href="#/health"]');
ok('health tour offers the health team link', (await p.textContent('a[href="#/health"]')).includes('health team'));
await p.click('a[href="#/health"]'); await p.waitForSelector('#hf');
ok('health page shows the program card', (await p.textContent('#app')).includes('Black sand therapy') && (await p.textContent('#app')).includes('Next start'));
ok('health Send waits for consent', await p.isDisabled('#hs') && (await p.textContent('#hs-r')).includes('Tick the consent box'));
await p.check('#hc'); await p.click('text=Send to the health team'); ok('health form validation', await p.isVisible('#ht-e') && await p.isEnabled('#hs') && await p.isHidden('#hs-r'));
await p.selectOption('#ht', 'Medication and travel'); await p.fill('#hq', 'I take blood pressure tablets. Can I join the sand sessions?');
await p.fill('#hn', 'E2E Guest'); await p.fill('#he', 'e2e.guest@example.com');
await p.selectOption('#hr', 'WhatsApp'); ok('phone appears for WhatsApp', !(await p.isHidden('#hpw')));
await p.click('text=Send to the health team'); ok('phone required for WhatsApp', await p.isVisible('#hp-e'));
await p.selectOption('#hr', 'App and email'); await p.check('#hc'); await p.click('text=Send to the health team'); await p.waitForSelector('text=Question sent');
const hqRef = (await p.inputValue('#lr')); ok('health reference HQ-', /^HQ-\d+$/.test(hqRef), hqRef);
await p.click('text=Check answer'); await p.waitForSelector('#lm .note'); ok('no answer yet', (await p.textContent('#lm')).includes('No answer yet'));
await p.screenshot({ path: shots + '/13-health-question.png', fullPage: true });

// Unknown page and bad tour
await p.goto(base + '/#/nowhere'); await p.waitForSelector('#app h1'); ok('unknown page', (await p.textContent('#app h1')).includes('not found') && (await p.textContent('.top-title')) === 'Not found');
await p.goto(base + '/#/tour/zz'); await p.waitForSelector('.note'); ok('bad tour code', (await p.textContent('main')).includes('No such tour'));

// Phone size: layout, then an account (create, sign in, book while signed in, My trips, Messages, Settings, about pages, sign out)
const m = await newPage(390, 844); await m.goto(base + '/#/tour/si'); await m.waitForSelector('.date');
ok('phone no horizontal scroll', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await m.screenshot({ path: shots + '/7-phone-tour.png', fullPage: true });
await m.goto(base + '/'); await m.waitForSelector('.intro');
await m.click('#skip'); await m.waitForSelector('.tcard');
ok('Skip on the intro opens Tours as a guest, with no tips', !(await m.evaluate(() => localStorage.getItem('auc-account'))) && (await m.locator('.tip').count()) === 0);
await m.goto(base + '/#/start/choose'); await m.waitForSelector('#have'); await m.click('#have'); await m.waitForSelector('#af');
ok('sign in page has no name field', (await m.locator('#an').count()) === 0 && await m.isHidden('#tabs'));
await m.click('[role=tab]:has-text("Create account")'); await m.waitForSelector('#an');
await m.click('#af button[type=submit]'); ok('create account validates', await m.isVisible('#an-e') && await m.isVisible('#ae-e') && await m.isVisible('#ap-e'));
await m.fill('#an', 'E2E Account'); await m.fill('#ae', 'e2e.account@example.com'); await m.fill('#ap', 'short'); await m.click('#af button[type=submit]');
ok('short password refused', (await m.textContent('#ap-e')).includes('8 characters'));
await m.fill('#ap', 'e2e-pass-123'); await m.fill('#aph', '+20 100 555 0100'); await m.click('#af button[type=submit]'); await m.waitForSelector('text=No trips yet');
ok('new account lands on empty My trips', (await m.locator('.trip-card').count()) === 0 && (await m.getAttribute('#tabs [data-nav="trip"]', 'aria-current')) === 'page');
await m.screenshot({ path: shots + '/7b-account-empty.png', fullPage: true });
await m.click('[aria-label="Settings and profile"]'); await m.waitForSelector('#out'); await m.click('#out'); await m.waitForSelector('#w-explore');
ok('sign out opens the Welcome screen', await m.evaluate(() => !localStorage.getItem('auc-account')) && (await m.textContent('#app')).includes('Sign in or create an account') && await m.isHidden('#tabs'));
await m.screenshot({ path: shots + '/1d-welcome.png', fullPage: true });
await m.click('#w-explore'); await m.waitForSelector('.tcard'); ok('Welcome Explore tours opens Tours', (await m.locator('.tcard').count()) === 3);
await m.goto(base + '/#/signin'); await m.waitForSelector('#af');
await m.fill('#ae', 'e2e.account@example.com'); await m.fill('#ap', 'wrong-pass-123'); await m.click('#af button[type=submit]'); await m.waitForSelector('#am .note.bad');
ok('wrong account password', (await m.textContent('#am')).includes('Wrong email or password'));
await m.fill('#ap', 'e2e-pass-123'); await m.click('#af button[type=submit]'); await m.waitForSelector('text=No trips yet');
ok('sign in opens My trips', await m.evaluate(() => !!localStorage.getItem('auc-account')));
// book while signed in
await m.goto(base + '/#/tour/wb'); await m.waitForSelector('.date'); await m.click('.date:not([disabled]) >> nth=-1'); await m.click('#book'); await m.waitForSelector('#f');
ok('checkout prefilled from the account', (await m.inputValue('#tn0')) === 'E2E Account' && (await m.inputValue('#em')) === 'e2e.account@example.com' && (await m.getAttribute('#em', 'readonly')) !== null && (await m.inputValue('#ph')) === '+20 100 555 0100');
await m.click('button[type=submit]'); await m.waitForSelector('#cn');
await m.fill('#cn', '4242 4242 4242 4242'); await m.fill('#ex', '1230'); await m.fill('#cv', '123'); await m.fill('#nm', 'E2E Account'); await m.check('#agree');
await m.click('button[type=submit]'); await m.waitForSelector('text=Payment received');
const accRef = ((await m.textContent('#res')).match(/AT-\d+/) || [''])[0];
ok('signed-in booking confirmed', /^AT-\d+$/.test(accRef) && (await m.textContent('#res')).includes('1 traveller'), accRef);
await m.click('[data-back]'); await m.waitForSelector('.trip-card');
ok('booking appears in My trips list', (await m.locator('.trip-card').count()) === 1 && (await m.textContent('.trip-card')).includes(accRef) && (await m.textContent('.trip-card')).includes('Booked'));
await m.screenshot({ path: shots + '/7c-my-trips.png', fullPage: true });
await m.waitForSelector('#tabs [data-nav="messages"].dot'); ok('new confirmation shows an unread dot on Messages', (await m.getAttribute('#tabs [data-nav="messages"]', 'aria-label')) === 'Messages, new message');
await m.click('.trip-card'); await m.waitForSelector('#bh');
ok('trip card opens the trip', (await m.textContent('#res')).includes(accRef) && (await m.locator('#pf').count()) === 1);
await m.click('#tabs [data-nav="messages"]'); await m.waitForSelector('#cf');
ok('opening Messages clears the dot', !(await m.getAttribute('#tabs [data-nav="messages"]', 'class')).includes('dot'));
ok('messages is one conversation with the confirmation', (await m.textContent('.top-title')) === 'AUC Tours and your guide' && (await m.textContent('.thread')).includes('Booking confirmation') && (await m.textContent('.thread')).includes(accRef));
await m.click('#cf .send'); ok('empty message refused', await m.isVisible('#mt-e'));
await m.click('[data-q="1"]'); ok('quick button starts the message', (await m.inputValue('#mt')).startsWith('I would like to change my booking'));
await m.fill('#mt', 'I would like to change my booking to a later date, please.'); await m.click('#cf .send');
await m.waitForSelector('.bub.me:has-text("later date, please")');
const convRef = ((await m.textContent('.thread')).match(/RQ-\d+/) || [''])[0];
ok('sent message gets a reference', /^RQ-\d+$/.test(convRef) && (await m.textContent('.thread')).includes('Your reference is ' + convRef), convRef);
await m.fill('#mt', 'Any Sunday works for me.'); await m.click('#cf .send'); await m.waitForSelector('.bub.me:has-text("Any Sunday")');
ok('follow-up joins the same request', ((await m.textContent('.thread')).match(/RQ-\d+/g) || []).filter((x) => x !== convRef).length === 0);
if (process.env.E2E_CC_PW) {
  const call = async (method, path, body, token) => { const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  const { token } = await call('POST', '/staff/login', { email: 'lina.emad@auctours.example', password: process.env.E2E_CC_PW });
  await call('POST', `/staff/queue/${convRef}/reply`, { message: 'Done: you are now on Sunday 20 Dec.' }, token);
  await m.reload(); await m.waitForSelector('#ask');
  ok('staff reply shows with "Is this solved?"', (await m.textContent('.thread')).includes('Lina · AUC Tours') && (await m.textContent('#ask')).includes(convRef));
  await m.screenshot({ path: shots + '/8-messages.png', fullPage: true });
  await m.click('#yes'); await m.waitForSelector(`.note-line:has-text("${convRef} closed")`);
  ok('Yes closes the request', (await m.locator('#ask').count()) === 0);
}
// settings: profile, about pages, sign out
await m.click('#tabs [data-nav="explore"]'); await m.waitForSelector('.tcard'); await m.click('[aria-label="Settings and profile"]'); await m.waitForSelector('#pf2');
await m.fill('#pn', 'Someone Else'); ok('unsaved changes are flagged', await m.isVisible('#pdirty') && await m.isVisible('#pcancel'));
await m.click('#pcancel'); ok('Cancel restores the profile', (await m.inputValue('#pn')) === 'E2E Account' && await m.isHidden('#pdirty'));
await m.fill('#pn', 'E'); await m.click('#pf2 button[type=submit]'); ok('profile name validates', await m.isVisible('#pn-e'));
await m.fill('#pn', 'E2E Account Two'); await m.fill('#pp', '+20 100 555 0101'); await m.click('#pf2 button[type=submit]'); await m.waitForSelector('#pm .note.ok');
ok('profile saved', await m.evaluate(() => JSON.parse(localStorage.getItem('auc-account')).me.full_name === 'E2E Account Two'));
await m.click('#pw button[type=submit]'); ok('password form validates', await m.isVisible('#cp-e') && await m.isVisible('#np-e'));
await m.screenshot({ path: shots + '/7d-settings.png', fullPage: true });
for (const [link, h1, text] of [['Contact us', 'Contact us', '+20 2 2795 1234'], ['Booking terms', 'Booking terms', 'full refund 7 days'], ['Privacy notice', 'Privacy notice', 'Law No. 151']]) {
  await m.click(`.menu >> text=${link}`); await m.waitForSelector(`#app h1:has-text("${h1}")`);
  ok(`${link} page opens`, (await m.textContent('#app h1')) === h1 && (await m.textContent('#app')).includes(text) && (await m.getAttribute('[data-back]', 'href')) === '#/settings');
  if (link === 'Privacy notice') await m.screenshot({ path: shots + '/2b-privacy.png', fullPage: true });
  await m.click('[data-back]'); await m.waitForSelector('#pf2');
}
await m.waitForSelector('#hc .small:not(:text("Checking"))');
ok('privacy: no health information shared', (await m.textContent('#hc')).includes('You have not shared any') && (await m.textContent('#nh')) === 'Notifications');
const [mydata] = await Promise.all([m.waitForEvent('download'), m.click('#dl')]);
const exported = JSON.parse(await (await import('node:fs/promises')).readFile(await mydata.path(), 'utf8'));
ok('download my data has profile and bookings', exported.profile.email === 'e2e.account@example.com' && exported.bookings.some((x) => x.reference === accRef) && Array.isArray(exported.requests));
await m.click('#d1'); await m.waitForSelector('#dp');
ok('delete asks to confirm and keeps the booking', (await m.textContent('#dx')).includes('booking stays valid') && (await m.textContent('#dx')).includes('cannot be undone'));
await m.click('#d3'); ok('keep my account returns', await m.isVisible('#d1'));
await m.click('#d1'); await m.click('#d2'); ok('delete needs the password', await m.isVisible('#dp-e'));
await m.fill('#dp', 'wrong-pass-999'); await m.click('#d2'); await m.waitForSelector('#dp-e:text("not right")'); ok('wrong password refused', true);
await m.screenshot({ path: shots + '/7e-delete.png', fullPage: true });
await m.fill('#dp', 'e2e-pass-123'); await m.click('#d2'); await m.waitForSelector('.intro');
ok('deleted account starts over at the intro', await m.evaluate(() => !localStorage.getItem('auc-account')) && m.url().endsWith('#/start/1'));
const relog = await (await fetch(base + '/api/account/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'e2e.account@example.com', password: 'e2e-pass-123' }) })).json();
ok('deleted account cannot sign in', !relog.token);
const kept = await (await fetch(base + `/api/bookings/${accRef}?email=e2e.account%40example.com`)).json();
ok('the booking stays valid after deleting the account', kept.booking && kept.booking.reference === accRef);
await m.goto(base + '/#/settings'); await m.waitForSelector('h2:has-text("Sign in to see your profile")');
ok('settings asks to sign in when signed out', (await m.locator('#pf2').count()) === 0 && (await m.locator('.menu a').count()) === 3);

// Staff console
const s = await newPage();
await s.goto(base + '/staff.html'); await s.waitForSelector('#em');
await s.click('button[type=submit]'); ok('staff empty fields', await s.isVisible('#em-e'));
await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', 'wrong-password'); await s.click('button[type=submit]'); await s.waitForSelector('.note.bad');
ok('staff wrong password', (await s.textContent('#msg')).includes('Wrong email or password'));
if (process.env.E2E_CC_PW) {
  await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('table');
  // Customer care now lands on the service queue; the departures are one click away.
  await s.waitForTimeout(800); if (await s.locator('.tip').count()) await s.keyboard.press('Escape'); // first-run tips
  await s.goto(base + '/staff.html#/departures'); await s.waitForSelector('tr:has-text("White & Black")');
  ok('lina sees departures', (await s.locator('tbody tr').count()) >= 10);
  await s.screenshot({ path: shots + '/8-staff-departures.png', fullPage: true });
  await s.click('tr:has-text("White & Black"):has-text("10 Dec") >> text=Open'); await s.waitForSelector('text=Guests');
  ok('departure guests 4 bookings', (await s.locator('.card:has(h2:text-is("Guests")) tbody tr').count()) === 4);
  ok('pre-trip card shows none sent', (await s.textContent('#preh + p + p')).includes('Sent to 0 of 4'));
  await s.click('#sendpre'); await s.waitForSelector('text=Sent to all 4 bookings');
  ok('send now sends to all', (await s.textContent('main')).includes('Sent to all 4 bookings') && (await s.locator('#sendpre').count()) === 0);
  await s.screenshot({ path: shots + '/9-staff-departure.png', fullPage: true });
  // add a departure, then assign a guide
  await s.click('text=‹ All departures'); await s.waitForSelector('#addf');
  await s.selectOption('#at', 'si'); ok('seats follow tour', (await s.inputValue('#ac')) === '10');
  await s.click('text=Add departure'); ok('date required', await s.isVisible('#ad-e'));
  const d60 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  await s.fill('#ad', d60); await s.fill('#ac', '11'); await s.click('text=Add departure'); ok('seats over max refused', (await s.textContent('#ac-e')).includes('up to 10'));
  await s.fill('#ac', '8'); await s.click('text=Add departure'); await s.waitForSelector('#gf');
  ok('new departure opens', (await s.textContent('h1')).startsWith('Siwa Oasis') && (await s.textContent('.facts')).includes('0 of 8'));
  const opts = await s.locator('#gf .choice').allTextContents(); // the guide picker lists guides with destinations and languages
  ok('only Siwa guides offered', opts.some((o) => o.includes('Omar Saeed')) && !opts.some((o) => o.includes('Karim')), opts.join('|'));
  await s.click('#gf .choice:has-text("Omar Saeed")'); await s.click('text=Save guide'); await s.waitForSelector('text=Guide saved');
  ok('guide saved', (await s.textContent('.facts')).includes('Omar Saeed'));
  await s.screenshot({ path: shots + '/9b-staff-new-departure.png', fullPage: true });
  await s.goto(base + '/#/tour/si'); await s.waitForSelector('.date');
  ok('travellers see the new date', (await s.locator('.date').allTextContents()).some((x) => x.includes('8 seats left')));
  await s.goto(base + '/staff.html#/departures'); await s.waitForSelector('#addf');
  await s.click('text=Approvals'); await s.waitForSelector('text=Waiting');
  ok('lina cannot decide', (await s.locator('[data-d]').count()) === 0);
  ok('lina has no Admin settings', (await s.locator('.side >> text=Admin settings').count()) === 0);
  await s.evaluate(() => { location.hash = '#/settings'; }); await s.waitForSelector('text=Only the managing director can open');
  ok('lina cannot open Admin settings by address', (await s.textContent('#pane')).includes('Only the managing director'));
  await s.click('.side >> text=Tour design'); await s.waitForSelector('#pane article');
  ok('lina sees tours but cannot create', (await s.locator('text=New tour').count()) === 0);
  await s.click('#pane article >> text=View >> nth=0'); await s.waitForSelector('#tf');
  ok('lina tour form read-only', await s.isDisabled('#tn') && (await s.locator('text=Save changes').count()) === 0);
  await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#pw'); ok('sign out', true);
}
if (process.env.E2E_MD_PW) {
  await s.fill('#em', 'hassan.omar@auctours.example'); await s.fill('#pw', process.env.E2E_MD_PW); await s.click('button[type=submit]'); await s.waitForSelector('table');
  await s.click('text=Approvals'); await s.waitForSelector('[data-d]');
  const before = await s.locator('[data-d="Approved"]').count();
  await s.click('[data-d="Approved"] >> nth=0'); await s.waitForSelector('text=Approved.');
  ok('hassan approves one', (await s.locator('[data-d="Approved"]').count()) === before - 1);
  await s.screenshot({ path: shots + '/10-staff-approvals.png', fullPage: true });
  await s.click('.side >> text=Admin settings'); await s.waitForSelector('#rulesf');
  // One sticky "Save all" bar for every rule and target (changed from a save button per card).
  await s.fill('#s-partial_refund_percent', '150'); await s.click('#ssave');
  ok('settings validation', await s.isVisible('#s-partial_refund_percent-e'));
  await s.fill('#s-partial_refund_percent', '55'); await s.click('#ssave'); await s.waitForFunction(() => document.querySelector('#stxt').textContent.startsWith('Saved'));
  await s.fill('#s-partial_refund_percent', '50'); await s.click('#ssave'); await s.waitForFunction(() => document.querySelector('#stxt').textContent.startsWith('Saved'));
  ok('settings save', true);
  await s.screenshot({ path: shots + '/11-staff-settings.png', fullPage: true });
  // Staff and roles: health access needs the confirmation, first password shown once
  await s.click('.views >> text=Staff and roles'); await s.waitForSelector('#addf');
  await s.click('#addf button[type=submit]'); ok('add staff validation', await s.isVisible('#an-e') && await s.isVisible('#ae-e'));
  await s.fill('#an', 'Nour Test'); await s.fill('#ae', 'nour.test@auctours.example'); await s.selectOption('#ar', 'Customer Care'); await s.check('#ah');
  await s.click('#addf button[type=submit]'); await s.waitForSelector('#ayes');
  ok('health access asks for confirmation', (await s.textContent('#am')).includes('trained health team'));
  await s.screenshot({ path: shots + '/30-admin-health-confirm.png', fullPage: true });
  await s.click('#ayes'); await s.waitForSelector('text=first password');
  ok('first password shown once', /password is [A-Za-z0-9]{12}/.test(await s.textContent('#addf')));
  await s.click('#again'); await s.waitForSelector('tr:has-text("Nour Test")');
  ok('new staff listed with health access', (await s.textContent('tr:has-text("Nour Test")')).includes('Yes'));
  await s.click('tr:has-text("Nour Test") >> text=Edit'); await s.waitForSelector('#ef');
  await s.click('#erm'); await s.waitForSelector('text=Yes, remove'); await s.click('#erm'); await s.waitForSelector('tr:has-text("Nour Test"):has-text("Removed")');
  ok('staff removed', true);
  // Guides: a day off during an assigned trip is refused
  await s.click('.views >> text=Guides'); await s.waitForSelector('form[data-guide]');
  ok('guides listed with destinations', (await s.locator('form[data-guide]').count()) >= 3);
  const karimForm = s.locator('form[data-guide]:has-text("Karim Mansour")');
  await karimForm.locator('input[type=date] >> nth=0').fill('2026-12-11'); await karimForm.locator('[data-addoff]').click(); await s.waitForSelector('text=change the guide in Tour management first');
  ok('day off during a trip refused', true);
  await karimForm.locator('input[type=date] >> nth=0').fill('2027-03-10'); await karimForm.locator('[data-addoff]').click(); await s.waitForSelector('text=10 Mar');
  ok('day off added', (await s.locator('form[data-guide]:has-text("Karim Mansour")').textContent()).includes('10 Mar'));
  await s.screenshot({ path: shots + '/31-admin-guides.png', fullPage: true });
  // Suppliers and templates
  await s.click('.views >> text=Suppliers'); await s.waitForSelector('#addf');
  await s.fill('#an', 'Siwa eco-lodge'); await s.selectOption('#at', 'Accommodation'); await s.selectOption('#ad', { label: 'Siwa Oasis' }); await s.click('#addf button[type=submit]');
  await s.waitForSelector('tr:has-text("Siwa eco-lodge")'); ok('supplier added', true);
  await s.click('.views >> text=Message templates'); await s.waitForSelector('form[data-code]');
  await s.fill('#tb0', 'Hello there.'); await s.click('form[data-code] >> nth=0 >> button[type=submit]');
  ok('template must keep fields', (await s.textContent('#tb0-e')).includes('must keep'));
  await s.screenshot({ path: shots + '/32-admin-templates.png', fullPage: true });
  await s.click('.side >> text=Tour management'); await s.waitForSelector('#addf');
  // Tour design: create a draft, publish needs content, then travellers see it
  await s.click('.side >> text=Tour design'); await s.waitForSelector('text=New tour');
  ok('design lists 3 tours', (await s.locator('#pane article').count()) === 3);
  await s.click('text=New tour'); await s.waitForSelector('#tf');
  await s.click('text=Create draft');
  ok('new tour validation', await s.isVisible('#tn-e') && await s.isVisible('#tp-e'));
  await s.fill('#tn', 'Fayoum Lakes, 1 night'); await s.fill('#ts', 'Fayoum Lakes'); await s.fill('#tdst', 'Fayoum');
  await s.fill('#tp', '4800'); await s.fill('#tdays', '2'); await s.fill('#tmax', '12'); await s.fill('#tmin', '14');
  await s.click('text=Create draft'); ok('min above group refused', (await s.textContent('#tmin-e')).includes('group size'));
  await s.fill('#tmin', '4'); await s.click('text=Create draft'); await s.waitForSelector('#pub');
  ok('draft created', (await s.textContent('h1')).includes('Fayoum Lakes'));
  await s.click('#pub'); await s.waitForSelector('#tm .note.bad');
  ok('publish needs content', (await s.textContent('#tm')).includes('Before publishing'));
  await s.fill('#tsum', 'Lakes, waterfalls and desert, two hours from Cairo.'); await s.fill('#tpn', 'Hotel pick-up in Cairo, 8:00'); await s.fill('#tpt', '08:00');
  await s.fill('#dl0', 'Day 1'); await s.fill('#dt0', 'Wadi El Rayan waterfalls');
  await s.click('#addrow'); await s.fill('#dt1', 'Back to Cairo'); ok('row added with next day', (await s.inputValue('#dl1')) === 'Day 2');
  await s.click('#addrow'); await s.click('[aria-label="Remove itinerary row 3"]'); ok('row removed', (await s.locator('[data-row]').count()) === 2);
  await s.fill('#tin', 'Guide\nCamp and dinner'); await s.click('text=Save changes'); await s.waitForSelector('text=Saved.');
  ok('tour saved', (await s.inputValue('#dt1')) === 'Back to Cairo');
  await s.click('#pub'); await s.waitForSelector('text=Published. Travellers');
  await s.screenshot({ path: shots + '/12-tour-design.png', fullPage: true });
  const v = await newPage(); await seen(v); await v.goto(base + '/'); await v.waitForSelector('.tcard');
  ok('travellers see the new tour', (await v.textContent('main')).includes('Fayoum Lakes'));
  await s.click('#pub'); await s.waitForSelector('text=Unpublished.');
  await v.reload(); await v.waitForSelector('.tcard');
  ok('unpublished tour hidden', !(await v.textContent('main')).includes('Fayoum Lakes'));
}
if (process.env.E2E_HT_PW) {
  await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em');
  await s.fill('#em', 'salma.nabil@auctours.example'); await s.fill('#pw', process.env.E2E_HT_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
  ok('health team sees the menu item', (await s.locator('.side >> text=Health questions').count()) === 1);
  await s.click('.side >> text=Health questions'); await s.waitForSelector('form[data-ref]');
  ok('question in the queue', (await s.textContent('#pane')).includes('blood pressure'));
  await s.fill(`#a-${hqRef}`, 'Yes, with a note from your doctor. Bring your tablets.'); await s.click(`form[data-ref="${hqRef}"] button[type=submit]`); await s.waitForSelector('text=Answered');
  await s.screenshot({ path: shots + '/14-staff-health.png', fullPage: true });
  await p.goto(base + '/#/health'); await p.waitForSelector('#lr'); await p.fill('#lr', hqRef); await p.fill('#le', 'e2e.guest@example.com');
  await p.click('text=Check answer'); await p.waitForSelector('text=Answer from the health team');
  ok('guest reads the answer', (await p.textContent('#lm')).includes('Bring your tablets'));
  await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#pw');
  await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
  ok('customer care has no health menu', (await s.locator('.side >> text=Health questions').count()) === 0);
}

// Guest requests and the service queue: My trip link, Message us, staff reply with a template, guest answers and closes
await p.goto(base + '/#/trip/' + ref); await p.waitForSelector('#bh');
ok('my trip offers help', (await p.locator(`.menu a[href$="&ref=${ref}"]`).count()) === 3);
await p.click('.menu >> text=Change my booking'); await p.waitForSelector('#rf');
ok('help page prefills the booking', (await p.inputValue('#rb')) === ref && (await p.inputValue('#rt')) === 'Change my booking');
ok('message us fills in the name from the booking', (await p.inputValue('#rn')) === 'Test Lead');
await p.fill('#rn', ''); await p.click('#rf button[type=submit]'); ok('message us validates', await p.isVisible('#rm-e') && await p.isVisible('#rn-e'));
await p.selectOption('#rt', ''); await p.click('#rf button[type=submit]'); ok('message us needs a topic', await p.isVisible('#rt-e'));
await p.selectOption('#rt', 'Change my booking'); await p.fill('#rm', 'Can we move to a later date?'); await p.fill('#rn', 'Test Lead');
await p.click('#rf button[type=submit]'); await p.waitForSelector('#rfo');
const rqRef = ((await p.textContent('#rf .note')).match(/RQ-\d+/) || [''])[0];
ok('request reference shown', /^RQ-\d+$/.test(rqRef), rqRef);
await p.click('#rfo'); await p.waitForSelector('#fsend');
ok('guest cannot close before a reply', (await p.locator('#fsolved').count()) === 0);
await p.screenshot({ path: shots + '/15-ask.png', fullPage: true });
// Help home: search, most asked, topics, message or call
await p.goto(base + '/#/help'); await p.waitForSelector('#hq');
ok('help home has most asked and 5 topics', (await p.locator('#faq ~ .faq .hitem').count()) === 3 && (await p.locator('#tops ~ .faq .hitem').count()) === 5 && (await p.textContent('#app')).includes('Or call us: +20 2 2795 1234') && (await p.textContent('#app')).includes('Phone line open'));
await p.click('summary:has-text("Can I cancel?")'); ok('a question opens with the live refund rule', (await p.textContent('details[open]')).includes('Free cancellation until 7 days before'));
await p.fill('#hq', 'camping'); ok('search keeps only matches, opened', (await p.locator('.hitem:not([hidden])').count()) === 2 && (await p.locator('.hitem[open]:not([hidden])').count()) === 2);
await p.fill('#hq', 'zzzz'); ok('no match offers to ask the team', await p.isVisible('#hnone') && (await p.getAttribute('#hnone a', 'href')) === '#/ask');
await p.screenshot({ path: shots + '/15-help.png', fullPage: true });
await p.fill('#hq', ''); ok('clearing search restores everything', (await p.locator('.hitem:not([hidden])').count()) === 8 && await p.isHidden('#hnone'));
await s.goto(base + '/staff.html#/queue'); await s.reload(); await s.waitForSelector('.views'); // customer care may already be on the queue
ok('queue lists the new request as New', (await s.textContent('#pane')).includes(rqRef.replace('RQ-', '')) || (await s.locator(`a[href="#/queue/${rqRef}"]`).count()) === 1);
await s.click('.views >> text=Needs a reply'); await s.waitForSelector('.views [aria-current="page"] >> text=Needs a reply');
await s.click('#logb'); ok('log form opens', await s.isVisible('#logf'));
await s.click('#logf button[type=submit]'); ok('log form validates', await s.isVisible('#ln-e'));
await s.click('#logb'); ok('log form closes', !(await s.isVisible('#logf')));
await s.screenshot({ path: shots + '/16-queue.png', fullPage: true });
await s.click(`a[href="#/queue/${rqRef}"]`); await s.waitForSelector('#rf');
ok('request shows the guest message', (await s.textContent('.msgs')).includes('later date'));
await s.click('[data-tpl] >> nth=2'); ok('template fills the reply', (await s.inputValue('#rm')).includes('Hi Test'));
await s.fill('#rm', 'Hi Test, yes. Which date suits you? Seats are open on the 17th.'); await s.click('#rf button[data-wait="1"]'); await s.waitForSelector('text=Waiting for guest');
ok('reply sets the owner', (await s.inputValue('#ho')) !== '');
await s.fill('#rm', 'Called the guest, no answer.'); await s.check('#ri'); await s.click('#rf button[type=submit]'); await s.waitForSelector('.msgs li.internal');
await s.selectOption('#hp', 'High'); await s.click('#hf button[type=submit]'); await s.waitForSelector('text=Saved.');
ok('priority saved', (await s.inputValue('#hp')) === 'High');
await s.screenshot({ path: shots + '/17-request.png', fullPage: true });
await p.goto(base + '/#/ask'); await p.waitForSelector('#fsolved'); // the page shows the saved request by itself
const thread = await p.textContent('#fres');
ok('guest sees the reply, not the note', thread.includes('17th') && !thread.includes('no answer'));
await p.fill('#fa', 'The 17th works, thanks.'); await p.click('#fsend'); await p.waitForSelector('text=The 17th works');
await p.click('#fsolved'); await p.waitForSelector('text=now closed');
ok('guest closed the request', (await p.textContent('#fres')).includes('This request is closed'));
await s.reload(); await s.waitForSelector('#rf');
ok('staff see it closed with a reopen button', (await s.locator('#reopen').count()) === 1 && (await s.textContent('#pane')).includes('Closed'));
// Escalate a logged call to Approvals and see it there
await s.click('.side >> text=Service queue'); await s.waitForSelector('#logb'); await s.click('#logb');
await s.fill('#ln', 'Sora Tanaka'); await s.fill('#le', 'sora.tanaka@example.com'); await s.selectOption('#lc', 'Phone'); await s.fill('#lm', 'Booked by mistake, wants a full refund.');
await s.click('#logf button[type=submit]'); await s.waitForSelector('#ef');
await s.fill('#ep', 'Full refund outside the terms'); await s.fill('#ea', '9500'); await s.fill('#er', 'Asked within the hour of booking.'); await s.click('#ef button[type=submit]'); await s.waitForSelector('text=Sent to Approvals');
ok('escalated request waits for the manager', (await s.textContent('#pane')).includes('With the manager'));
await s.click('.side >> text=Approvals'); await s.waitForURL(/#\/approvals/); await s.waitForSelector('#pane :text("Full refund outside the terms")', { timeout: 10000 }).catch(() => {});
// The pane can re-render once more after navigation, so wait for the content rather than reading it once.
ok('approvals list the escalation', await s.waitForFunction(() => (document.querySelector('#pane') || {}).textContent?.includes('Full refund outside the terms'), null, { timeout: 15000 }).then(() => true, () => false));

// Feedback and reviews: score a finished trip, publish a review, see it on the tour page, manager replies
await p.goto(base + '/#/trip'); await p.waitForSelector('#rf');
await p.fill('#rf', 'AT-4104'); await p.fill('#em', 'ana.lopez@example.com'); await p.click('#f button[type=submit]'); await p.waitForSelector('#ratego');
await p.click('#ratego'); await p.waitForSelector('#sf');
ok('Rate your trip is its own screen', (await p.textContent('.top-title')) === 'Your trip' && (await p.textContent('#res h1')).startsWith('How was your trip, Ana'));
await p.click('#sf button[type=submit]'); ok('score needed', await p.isVisible('#sc-e'));
await p.click('#sf .score[data-n="5"]'); await p.fill('#scm', 'Perfect night sky.'); await p.click('#sf button[type=submit]'); await p.waitForSelector('#vf');
ok('score saved and review invited', (await p.textContent('#res')).includes('5 of 5'));
await p.screenshot({ path: shots + '/18-score.png', fullPage: true });
ok('review rating starts at the score', await p.isChecked('#vf input[name=vr][value="5"]'));
await p.click('#vf button[type=submit]'); ok('review validates', await p.isVisible('#vt-e'));
await p.click('#vf .score[data-n="5"]'); await p.fill('#vt', 'The stars over the White Desert were unreal. Great guide.'); await p.click('#vf button[type=submit]'); await p.waitForSelector('text=Your public review');
ok('review published', (await p.textContent('#res')).includes('tour page'));
await p.goto(base + '/#/tour/wb'); await p.waitForSelector('#rv');
ok('tour page shows the review by first name', (await p.textContent('main')).includes('Ana L.') && (await p.textContent('main')).includes('stars over the White Desert'));
await p.screenshot({ path: shots + '/19-tour-reviews.png', fullPage: true });
await s.click('.side >> text=Reviews'); await s.waitForSelector('#pane >> text=Needs an answer');
ok('customer care reads reviews without a reply box', (await s.locator('form[data-id]').count()) === 0 && (await s.textContent('#pane')).includes('Ana Lopez'));
await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em');
await s.fill('#em', 'hassan.omar@auctours.example'); await s.fill('#pw', process.env.E2E_MD_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
await s.click('.side >> text=Reviews'); await s.waitForSelector('form[data-id]');
const ana = s.locator('.card.soft:has-text("Ana Lopez")'); const vf = ana.locator('form[data-id]'); await vf.locator('button[type=submit]').click(); ok('reply needed', (await s.locator('.err:not([hidden])').count()) >= 1);
await vf.locator('textarea').fill('Thank you, Ana. The night sky is our favourite part too.'); await vf.locator('button[type=submit]').click(); await s.waitForSelector('.card.soft:has-text("Ana Lopez") .note.ok');
ok('manager replied', (await s.textContent('#pane')).includes('favourite part'));
await s.screenshot({ path: shots + '/20-staff-reviews.png', fullPage: true });
await p.reload(); await p.waitForSelector('#rv');
ok('reply shows on the tour page', (await p.textContent('main')).includes('favourite part'));

// Weekly summary (managing director): measures, trips with profit, print button, earlier week
await s.click('.side >> text=This week'); await s.waitForSelector('.kpis');
const wk = await s.textContent('#pane');
ok('summary has 5 measures', (await s.locator('.kpis >> nth=0 >> .kpi').count()) === 5);
ok('summary trips show profit', wk.includes('Profit') && wk.includes('All these trips'));
ok('summary shows contacts', wk.includes('How people contacted us'));
await s.screenshot({ path: shots + '/21-this-week.png', fullPage: true });
await s.click('text=Earlier week'); await s.waitForSelector('text=Later week');
ok('earlier week opens', !(await s.textContent('#pane h1')).startsWith('This week'));
await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em');
await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
ok('customer care has no This week item', (await s.locator('.side >> text=This week').count()) === 0);

// Prepare a trip (checklist) and cancel a departure with guest choices (managing director)
await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em');
await s.fill('#em', 'hassan.omar@auctours.example'); await s.fill('#pw', process.env.E2E_MD_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
await s.click('.side >> text=Tour management'); await s.waitForSelector('tbody tr');
await s.click('tr:has-text("Siwa Oasis"):has-text("20 Dec") >> text=Open'); await s.waitForSelector('#pf');
ok('checklist not ready with blank items', (await s.textContent('#pf .chip')).includes('Not ready'));
ok('checklist has 3 default rows', (await s.locator('#pbody tr').count()) === 3);
for (let i = 0; i < 3; i++) { await s.selectOption(`#ps${i}`, { index: 1 }); await s.fill(`#pr${i}`, 'REF-' + i); await s.fill(`#pc${i}`, '1500'); }
await s.click('#padd'); ok('row added', (await s.locator('#pbody tr').count()) === 4);
await s.click('[aria-label="Remove item 4"]'); ok('row removed', (await s.locator('#pbody tr').count()) === 3);
await s.click('#pf button[type=submit]'); await s.waitForSelector('text=Checklist saved');
ok('checklist ready once recorded', (await s.textContent('#pf .chip')).includes('Ready') && (await s.textContent('.facts')).includes('4,500'));
await s.screenshot({ path: shots + '/22-checklist.png', fullPage: true });
const guestRef = (await s.textContent('.card:has(h2:text-is("Guests")) tbody tr >> nth=0 >> td >> nth=0')).trim();
const guestEmail = (await s.textContent('.card:has(h2:text-is("Guests")) tbody tr >> nth=0 >> td >> nth=3')).split('\n')[0].trim();
await s.click('#cxo'); await s.waitForSelector('#cxc');
await s.click('#cf button[type=submit]'); ok('reason text required', await s.isVisible('#cxr-e'));
await s.fill('#cxr', 'a sandstorm warning is in place'); ok('preview follows the reason', (await s.textContent('#cxp')).includes('sandstorm warning'));
await s.click('#cf button[type=submit]'); await s.waitForSelector('text=This cannot be undone');
await s.screenshot({ path: shots + '/23-cancel-confirm.png', fullPage: true });
await s.click('#cf button[type=submit]'); await s.waitForSelector('text=Cancelled, guests told');
ok('choices table shows guests not chosen', (await s.textContent('#pane')).includes('Not chosen yet'));
ok('cancelled departure locks the checklist', (await s.locator('#pf').count()) === 0);
await p.goto(base + '/#/trip'); await p.waitForSelector('#rf');
await p.fill('#rf', guestRef); await p.fill('#em', guestEmail); await p.click('#f button[type=submit]'); await p.waitForSelector('#updgo');
ok('guest sees the cancellation', (await p.textContent('#updgo')).includes("can't go ahead") && (await p.textContent('.msgs')).includes('Trip cancelled by AUC Tours'));
ok('guest cannot cancel or set pick-up now', (await p.locator('#c1').count()) === 0 && (await p.locator('#pf').count()) === 0);
await p.goto(base + '/#/'); await p.waitForSelector('#tal');
ok('Tours shows the trip update and My trips has a dot', (await p.textContent('#tal')).includes('is cancelled') && (await p.getAttribute('#tabs [data-nav="trip"]', 'class')).includes('dot'));
await p.click('#tal'); await p.waitForSelector('#cxh'); await p.goto(base + '/#/trip/' + guestRef); await p.waitForSelector('#updgo');
await p.click('#updgo'); await p.waitForSelector('#cxh');
ok('Trip update is its own screen with the reason', (await p.textContent('.top-title')) === 'Trip update' && (await p.textContent('#res')).includes('sandstorm warning') && (await p.locator('#res a:has-text("Talk to us first")').count()) === 1);
await p.screenshot({ path: shots + '/24-guest-cancelled.png', fullPage: true });
ok('move disabled before a date', await p.isDisabled('#mv'));
await p.click('#res .date >> nth=0'); await p.click('#mv'); await p.waitForFunction(() => location.hash.includes('?moved=1') && document.querySelector('#bh'));
const newRef = (p.url().match(/AT-\d+/) || [''])[0];
ok('moved booking has a new reference', /^AT-\d+$/.test(newRef) && newRef !== guestRef, newRef);
ok('new booking confirmed with messages', (await p.textContent('#res')).includes('Booked') && (await p.textContent('#res')).includes('Your booking moved to') && (await p.textContent('.msgs')).includes('Booking confirmation'));
await s.reload(); await s.waitForSelector('text=Cancelled, guests told');
ok('staff see the move', (await s.textContent('#pane')).includes('Moved to'));

// Run trips: guide app on a phone, request during the trip, office live view, My trip progress
const g = await newPage(390, 844);
await g.goto(base + '/guide.html'); await g.waitForSelector('#em');
await g.fill('#em', 'lina.emad@auctours.example'); await g.fill('#pw', process.env.E2E_CC_PW); await g.click('button[type=submit]'); await g.waitForSelector('.note.bad');
ok('guide app refuses office staff', (await g.textContent('#msg')).includes('for guides'));
await g.fill('#em', 'karim.mansour@auctours.example'); await g.fill('#pw', process.env.E2E_GD_PW); await g.click('button[type=submit]'); await g.waitForSelector('#ml');
ok('guide sees day 2 of 3', (await g.textContent('h1')).includes('Day 2 of 3'));
ok('guide sees guest pick-up', (await g.textContent('main')).includes('Hotel Nile, Garden City'));
ok('guide phone no horizontal scroll', await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await g.screenshot({ path: shots + '/25-guide-today.png', fullPage: true });
await g.check('#ml input >> nth=0'); await g.waitForSelector('text=1 of 8 done');
ok('milestone marked done', (await g.textContent('#ml')).includes('Done '));
// The guest writes during the trip: it goes to the guide (the fixture booking's reference comes from the guide API)
const gt = await (await fetch(base + '/api/staff/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'karim.mansour@auctours.example', password: process.env.E2E_GD_PW }) })).json();
const refFromGuide = [(await (await fetch(base + '/api/guide/today', { headers: { Authorization: 'Bearer ' + gt.token } })).json()).guests[0].reference];
await p.goto(base + '/#/ask'); await p.waitForSelector('#rf');
await p.selectOption('#rt', 'Problem during my trip'); await p.fill('#rm', 'The jeep has not come to the hotel yet'); await p.fill('#rn', 'Road Guest'); await p.fill('#re', 'road.guest@example.com');
await p.fill('#rb', refFromGuide[0]); await p.click('#rf button[type=submit]');
try { await p.waitForSelector('text=Message sent', { timeout: 10000 }); } catch { console.log('help form said: ' + (await p.textContent('#rf'))); throw new Error('message not sent'); }
await p.click('#rfo'); await p.waitForSelector('#rqh');
ok('guest told the guide answers first', (await p.textContent('#fres')).includes('your guide Karim Mansour answers first'));
await g.reload(); await g.waitForSelector('#ml');
ok('guide sees the request', (await g.textContent('main')).includes('1 needs you'));
await g.click('text=Answer'); await g.waitForSelector('#rm');
await g.click('[data-q] >> nth=0'); ok('quick reply fills the box', (await g.inputValue('#rm')).includes('On my way'));
await g.screenshot({ path: shots + '/26-guide-request.png', fullPage: true });
await g.click('#rf button[type=submit]'); await g.waitForSelector('#ml');
ok('request leaves the guide list once answered', (await g.textContent('main')).includes('None waiting'));
await p.click('#ff button[type=submit]'); await p.waitForSelector('#fq');
ok('guest asked "Is this solved?"', (await p.textContent('#fq')).includes('Is this solved'));
await p.screenshot({ path: shots + '/27-guest-is-this-solved.png', fullPage: true });
await p.fill('#fa', 'Still nobody at the hotel'); await p.click('#fnot'); await p.waitForSelector('text=customer care team takes it from here');
ok('not solved goes to the office', (await p.textContent('#fres')).includes('With our team'));
// Guide reports a problem; the office sees it under "Where to step in"
await g.fill('#pd', 'Jeep 2 has a flat tyre, 40 minutes delay'); await g.click('#pf button[type=submit]'); await g.waitForSelector('text=With the office');
await s.click('.side >> text=Tour management'); await s.waitForSelector('#addf'); await s.waitForSelector('tbody tr');
ok('running trip shows in the list', (await s.textContent('tbody')).includes('Running'));
await s.click('tr:has-text("Running") >> text=Open'); await s.waitForSelector('#lvh');
ok('office sees live day 2', (await s.textContent('#lvh')).includes('Live, day 2'));
ok('step in lists the problem and the request', (await s.textContent('#pane')).includes('flat tyre') && (await s.textContent('#pane')).includes('Where to step in'));
await s.screenshot({ path: shots + '/28-staff-live-trip.png', fullPage: true });
await s.fill('form[data-problem] input', 'Spare jeep sent from Bahariya'); await s.click('form[data-problem] button'); await s.waitForSelector('text=Handled');
ok('problem handled', (await s.textContent('#pane')).includes('Spare jeep sent'));
// The guest sees the progress in My trip
await p.goto(base + '/#/trip'); await p.waitForSelector('#rf');
await p.fill('#rf', refFromGuide[0]); await p.fill('#em', 'road.guest@example.com'); await p.click('#f button[type=submit]'); await p.waitForSelector('#prh');
ok('guest sees 1 of 8 stops done', (await p.textContent('#res')).includes('1 of 8'));
await p.screenshot({ path: shots + '/29-guest-progress.png', fullPage: true });
// Database browser: the reviewer sees only the database, view only; the managing director has it in his menu
const d = await newPage(1440, 900); await d.goto(base + '/staff.html');
await d.fill('#em', 'reviewer@auctours.example'); await d.fill('#pw', process.env.E2E_RV_PW); await d.click('button[type=submit]'); await d.waitForSelector('.dbtile');
ok('reviewer lands on Database', (await d.textContent('#pane h1')) === 'Database' && d.url().endsWith('#/database'));
ok('reviewer menu has only Database', (await d.locator('.side a').count()) === 1);
ok('sign-in tokens not listed', !(await d.textContent('#pane')).includes('staff_session'));
await d.screenshot({ path: shots + '/30-database-tables.png', fullPage: true });
await d.goto(base + '/staff.html#/departures'); await d.waitForSelector('.dbtile');
ok('reviewer sent back to Database from other pages', d.url().endsWith('#/database'));
await d.click('.dbtile:has-text("booking_traveller")'); await d.waitForSelector('table.dbrows');
ok('table shows columns and links', (await d.textContent('#pane')).includes('Links to') && (await d.locator('a:has-text("booking") >> nth=0').count()) > 0);
await d.click('.dbtile >> nth=0').catch(() => {});
await d.goto(base + '/staff.html#/database/staff'); await d.waitForSelector('table.dbrows');
ok('password hashes hidden', (await d.textContent('table.dbrows')).includes('Hidden') && !(await d.textContent('table.dbrows')).includes('$2'));
await d.goto(base + '/staff.html#/database/tour'); await d.waitForSelector('table.dbrows');
await d.fill('#dbq', 'Siwa'); await d.click('#dbs button[type=submit]'); await d.waitForSelector('#dbn:has-text("matching")');
ok('search filters rows', (await d.locator('table.dbrows tbody tr').count()) >= 1 && (await d.textContent('table.dbrows tbody')).includes('Siwa'));
await d.screenshot({ path: shots + '/31-database-table.png', fullPage: true });
await d.goto(base + '/staff.html#/database/booking'); await d.waitForSelector('table.dbrows');
const tl = d.locator('table.dbrows tbody tr >> nth=0 >> a[title^="Open in trip"]'); await tl.click(); await d.waitForSelector('h1:has-text("trip")'); await d.waitForSelector('table.dbrows');
ok('a link opens the row it points to', (await d.locator('table.dbrows tbody tr').count()) === 1);
await d.goto(base + '/staff.html#/database/booking'); await d.waitForSelector('nav[aria-label=Pages]');
await d.click('text=Next ›'); await d.waitForSelector('text=Page 2 of');
ok('paging works', (await d.textContent('#dbn')).startsWith('26 to'));
ok('no edit controls on Database', (await d.locator('#pane input:not(#dbq), #pane textarea, #pane select').count()) === 0);
await d.close();
await s.click('#acctb'); await s.click('#out').catch(() => {}); await s.waitForSelector('#em').catch(() => {});
await s.fill('#em', 'hassan.omar@auctours.example'); await s.fill('#pw', process.env.E2E_MD_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
ok('managing director has Database in the menu', (await s.locator('.side >> text=Database').count()) === 1);
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
