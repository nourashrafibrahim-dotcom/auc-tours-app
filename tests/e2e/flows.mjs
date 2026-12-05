// End-to-end click-through of the traveller app and staff console (run against scripts/dev.js).
// Usage: node tests/e2e/flows.mjs [baseUrl] [shotsDir]. Staff passwords come from E2E_MD_PW and E2E_CC_PW.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1280, h = 900) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p; };
const p = await newPage();

// Explore
await p.goto(base + '/'); await p.waitForSelector('article');
ok('explore shows 3 tours', (await p.locator('article').count()) === 3);
ok('explore shows next seats for W&B', (await p.textContent('main')).includes('4 left'));
await p.screenshot({ path: shots + '/1-explore.png', fullPage: true });

// Tour page, book button disabled until a date is picked
await p.click('text=View tour >> nth=0'); await p.waitForSelector('h1');
ok('tour page title', (await p.textContent('h1')).includes('White & Black'));
ok('book disabled before date', await p.isDisabled('#book'));
ok('full date disabled', await p.locator('.date[disabled]').count() >= 1);
await p.click('.date:not([disabled]) >> nth=-1');
ok('book enabled after date', await p.isEnabled('#book'));
await p.screenshot({ path: shots + '/2-tour.png', fullPage: true });
await p.click('#book'); await p.waitForSelector('#f');

// Checkout validation then success
await p.click('button[type=submit]');
ok('checkout shows name error', await p.isVisible('#tn0-e'));
ok('checkout shows email error', await p.isVisible('#em-e'));
await p.selectOption('#n', '2');
ok('total updates for 2', (await p.textContent('#tot')).includes('19,000'));
await p.fill('#tn0', 'Test Lead'); await p.fill('#tn1', 'Test Second'); await p.fill('#em', 'e2e.guest@example.com'); await p.fill('#pk', 'Hotel Nile');
await p.screenshot({ path: shots + '/3-checkout.png', fullPage: true });
await p.click('button[type=submit]'); await p.waitForSelector('#cn');
ok('pay page shows timer', /\d+:\d\d/.test(await p.textContent('#left')));
await p.click('button[type=submit]'); ok('empty card form shows 4 errors', (await p.locator('.err:not([hidden])').count()) === 4);
await p.fill('#nm', 'Test Guest'); await p.fill('#ex', '1230'); ok('expiry formats as MM/YY', (await p.inputValue('#ex')) === '12/30'); await p.fill('#cv', '123');
await p.fill('#cn', '4242 4242 4242 4241'); await p.click('button[type=submit]'); ok('bad card number refused in browser', await p.isVisible('#cn-e'));
await p.fill('#cn', '4000 0000 0000 0002'); await p.click('button[type=submit]'); await p.waitForSelector('.note.bad');
ok('no test-card hint on checkout', !(await p.textContent('main')).includes('4000'));
ok('declined card message', (await p.textContent('#msg')).includes('declined'));
await p.screenshot({ path: shots + '/4-pay-declined.png', fullPage: true });
await p.fill('#cn', '4242 4242 4242 4242'); await p.click('button[type=submit]'); await p.waitForSelector('text=Payment accepted');
const ref = (await p.textContent('.fact b')).trim();
ok('confirmation shows reference', /^AT-\d+$/.test(ref), ref);
await p.screenshot({ path: shots + '/5-done.png', fullPage: true });

// My trip: shows booking, cancel with confirm
await p.click('text=Open My trip'); await p.waitForSelector('#bh');
ok('my trip finds booking', (await p.textContent('#res')).includes(ref));
ok('my trip shows confirmation message', (await p.textContent('.msgs')).includes('Booking confirmation') && (await p.textContent('.msgs')).includes(ref));
ok('pick-up shown for editing', (await p.inputValue('#pu')) === 'Hotel Nile');
await p.fill('#pu', ''); await p.click('text=Save pick-up'); ok('empty pick-up refused', await p.isVisible('#pu-e'));
await p.fill('#pu', 'Cairo Marriott, Zamalek'); await p.click('text=Save pick-up'); await p.waitForSelector('text=Pick-up saved');
ok('pick-up saved', (await p.inputValue('#pu')) === 'Cairo Marriott, Zamalek');
await p.click('#c1'); await p.waitForSelector('#c2');
ok('cancel asks to confirm', (await p.textContent('#cx')).includes('cannot be undone'));
await p.screenshot({ path: shots + '/6-cancel-confirm.png', fullPage: true });
await p.click('#c3'); ok('keep booking returns', await p.isVisible('#c1'));
await p.click('#c1'); await p.click('#c2'); await p.waitForSelector('text=Cancelled. Refund');
ok('cancel shows refund', (await p.textContent('#res')).includes('19,000'));
ok('cancellation message', (await p.textContent('.msgs')).includes('Cancellation confirmed'));
ok('cancelled booking has no pick-up card', (await p.locator('#ph').count()) === 0);
await p.screenshot({ path: shots + '/6b-cancelled-messages.png', fullPage: true });

// My trip wrong email
await p.fill('#em', 'someone@example.com'); await p.click('text=Find booking'); await p.waitForSelector('.note.bad');
ok('wrong email refused politely', (await p.textContent('#msg')).includes('could not find'));

// Health question: consent and phone rules, send, then the health team answers
await p.goto(base + '/#/tour/he'); await p.waitForSelector('text=Ask a health question');
await p.click('text=Ask a health question'); await p.waitForSelector('#hf');
await p.click('text=Send to the health team'); ok('health form validation', await p.isVisible('#ht-e') && await p.isVisible('#hc-e'));
await p.selectOption('#ht', 'Medication and travel'); await p.fill('#hq', 'I take blood pressure tablets. Can I join the sand sessions?');
await p.fill('#hn', 'E2E Guest'); await p.fill('#he', 'e2e.guest@example.com');
await p.selectOption('#hr', 'WhatsApp'); ok('phone appears for WhatsApp', !(await p.isHidden('#hpw')));
await p.click('text=Send to the health team'); ok('phone required for WhatsApp', await p.isVisible('#hp-e'));
await p.selectOption('#hr', 'App and email'); await p.check('#hc'); await p.click('text=Send to the health team'); await p.waitForSelector('text=Question sent');
const hqRef = (await p.inputValue('#lr')); ok('health reference HQ-', /^HQ-\d+$/.test(hqRef), hqRef);
await p.click('text=Check answer'); await p.waitForSelector('#lm .note'); ok('no answer yet', (await p.textContent('#lm')).includes('No answer yet'));
await p.screenshot({ path: shots + '/13-health-question.png', fullPage: true });

// Unknown page and bad tour
await p.goto(base + '/#/nowhere'); await p.waitForSelector('h1'); ok('unknown page', (await p.textContent('h1')).includes('not found'));
await p.goto(base + '/#/tour/zz'); await p.waitForSelector('.note'); ok('bad tour code', (await p.textContent('main')).includes('No such tour'));

// Phone size
const m = await newPage(390, 844); await m.goto(base + '/#/tour/si'); await m.waitForSelector('.date');
ok('phone no horizontal scroll', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await m.screenshot({ path: shots + '/7-phone-tour.png', fullPage: true });

// Staff console
const s = await newPage();
await s.goto(base + '/staff.html'); await s.waitForSelector('#em');
await s.click('button[type=submit]'); ok('staff empty fields', await s.isVisible('#em-e'));
await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', 'wrong-password'); await s.click('button[type=submit]'); await s.waitForSelector('.note.bad');
ok('staff wrong password', (await s.textContent('#msg')).includes('Wrong email or password'));
if (process.env.E2E_CC_PW) {
  await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('table');
  ok('lina sees departures', (await s.locator('tbody tr').count()) >= 10);
  await s.screenshot({ path: shots + '/8-staff-departures.png', fullPage: true });
  await s.click('tbody tr >> nth=0 >> text=Open'); await s.waitForSelector('text=Guests');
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
  const opts = await s.locator('#gs option').allTextContents();
  ok('only Siwa guides offered', opts.some((o) => o.startsWith('Omar Saeed')) && !opts.some((o) => o.startsWith('Karim')), opts.join('|'));
  await s.selectOption('#gs', { label: 'Omar Saeed' }); await s.click('text=Save guide'); await s.waitForSelector('text=Guide saved');
  ok('guide saved', (await s.textContent('.facts')).includes('Omar Saeed'));
  await s.screenshot({ path: shots + '/9b-staff-new-departure.png', fullPage: true });
  await s.goto(base + '/#/tour/si'); await s.waitForSelector('.date');
  ok('travellers see the new date', (await s.locator('.date').allTextContents()).some((x) => x.includes('8 seats left')));
  await s.goto(base + '/staff.html#/departures'); await s.waitForSelector('#addf');
  await s.click('text=Approvals'); await s.waitForSelector('text=Waiting');
  ok('lina cannot decide', (await s.locator('[data-d]').count()) === 0);
  await s.click('.side >> text=Settings'); await s.waitForSelector('form[data-g]');
  ok('lina settings read-only', await s.isDisabled('#s-hold_minutes'));
  await s.click('.side >> text=Tour design'); await s.waitForSelector('#pane article');
  ok('lina sees tours but cannot create', (await s.locator('text=New tour').count()) === 0);
  await s.click('text=View >> nth=0'); await s.waitForSelector('#tf');
  ok('lina tour form read-only', await s.isDisabled('#tn') && (await s.locator('text=Save changes').count()) === 0);
  await s.click('#out'); await s.waitForSelector('#pw'); ok('sign out', true);
}
if (process.env.E2E_MD_PW) {
  await s.fill('#em', 'hassan.omar@auctours.example'); await s.fill('#pw', process.env.E2E_MD_PW); await s.click('button[type=submit]'); await s.waitForSelector('table');
  await s.click('text=Approvals'); await s.waitForSelector('[data-d]');
  const before = await s.locator('[data-d="Approved"]').count();
  await s.click('[data-d="Approved"] >> nth=0'); await s.waitForSelector('text=Approved.');
  ok('hassan approves one', (await s.locator('[data-d="Approved"]').count()) === before - 1);
  await s.screenshot({ path: shots + '/10-staff-approvals.png', fullPage: true });
  await s.click('.side >> text=Settings'); await s.waitForSelector('form[data-g]');
  await s.fill('#s-partial_refund_percent', '150'); await s.click('form:has(#s-partial_refund_percent) button[type=submit]');
  ok('settings validation', await s.isVisible('#s-partial_refund_percent-e'));
  await s.fill('#s-partial_refund_percent', '50'); await s.click('form:has(#s-partial_refund_percent) button[type=submit]'); await s.waitForSelector('text=Saved');
  ok('settings save', true);
  await s.screenshot({ path: shots + '/11-staff-settings.png', fullPage: true });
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
  const v = await newPage(); await v.goto(base + '/'); await v.waitForSelector('article');
  ok('travellers see the new tour', (await v.textContent('main')).includes('Fayoum Lakes'));
  await s.click('#pub'); await s.waitForSelector('text=Unpublished.');
  await v.reload(); await v.waitForSelector('article');
  ok('unpublished tour hidden', !(await v.textContent('main')).includes('Fayoum Lakes'));
}
if (process.env.E2E_HT_PW) {
  await s.click('#out'); await s.waitForSelector('#em');
  await s.fill('#em', 'salma.nabil@auctours.example'); await s.fill('#pw', process.env.E2E_HT_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
  ok('health team sees the menu item', (await s.locator('.side >> text=Health questions').count()) === 1);
  await s.click('.side >> text=Health questions'); await s.waitForSelector('form[data-ref]');
  ok('question in the queue', (await s.textContent('#pane')).includes('blood pressure'));
  await s.fill(`#a-${hqRef}`, 'Yes, with a note from your doctor. Bring your tablets.'); await s.click(`form[data-ref="${hqRef}"] button[type=submit]`); await s.waitForSelector('text=Answered');
  await s.screenshot({ path: shots + '/14-staff-health.png', fullPage: true });
  await p.goto(base + '/#/health'); await p.waitForSelector('#lr'); await p.fill('#lr', hqRef); await p.fill('#le', 'e2e.guest@example.com');
  await p.click('text=Check answer'); await p.waitForSelector('text=Answer from the health team');
  ok('guest reads the answer', (await p.textContent('#lm')).includes('Bring your tablets'));
  await s.click('#out'); await s.waitForSelector('#pw');
  await s.fill('#em', 'lina.emad@auctours.example'); await s.fill('#pw', process.env.E2E_CC_PW); await s.click('button[type=submit]'); await s.waitForSelector('.side');
  ok('customer care has no health menu', (await s.locator('.side >> text=Health questions').count()) === 0);
}
ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
