// Click-through of the service desk in the staff console: phone call log, request detail, queue search and Health view,
// side menu counts, recovery case, review drafts and approvals (filters, detail, note to the team, change a decision).
// Usage: node tests/e2e/flows_service.mjs [baseUrl] [shotsDir]. Staff passwords come from E2E_MD_PW and E2E_CC_PW.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:3000', shots = process.argv[3] || '/tmp/e2e';
mkdirSync(shots, { recursive: true });
const results = []; const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };
const browser = await chromium.launch();
const errors = [];
const newPage = async (w = 1440, h = 1000) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort()); return p; };
const api = async (method, path, body, token) => { const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const uniq = String(Date.now()).slice(-6);
const s = await newPage();
const signIn = async (email, pw) => {
  await s.goto(base + '/staff.html#/'); await s.waitForSelector('#em, #acctb');
  if (await s.locator('#acctb').count()) { await s.click('#acctb'); await s.click('#out'); await s.waitForSelector('#em'); }
  await s.fill('#em', email); await s.fill('#pw', pw); await s.click('button[type=submit]'); await s.waitForSelector('.side');
};
const pane = () => s.textContent('#pane');

// ---------- Customer care ----------
// A new guest message first, so the queue has something waiting for a first reply.
const mail = `ticket.${uniq}@example.com`;
const { body: made } = await api('POST', '/requests', { name: 'Tess Ticket', email: mail, topic: 'Question about a trip', message: 'Is the pick-up from my hotel included?' });
await signIn('lina.emad@auctours.example', process.env.E2E_CC_PW);
const lina = (await api('POST', '/staff/login', { email: 'lina.emad@auctours.example', password: process.env.E2E_CC_PW })).body.token;
await s.waitForSelector('.side .badge[data-badge="queue"]', { timeout: 5000 }).catch(() => {});
ok('Log a call is a button in the top bar, not a menu item', (await s.locator('#logcall[href="#/calls"]').count()) === 1 && (await s.locator('.side a[href="#/calls"]').count()) === 0);
ok('side menu shows the queue count', /\d+/.test(await s.textContent('.side a[href="#/queue"] .badge').catch(() => '')) && (await s.locator('.side a[href="#/approvals"] .badge').count()) === 0);

// Phone call log: look up a guest by number, save and log another
await s.click('#logcall'); await s.waitForSelector('#cq');
ok('call log opens with the lookup focused', (await s.evaluate(() => document.activeElement.id)) === 'cq' && (await s.textContent('h1')) === 'Log a call or message');
await s.fill('#cq', '07700 900123'); await s.waitForSelector('#cd :text("Hannah Clarke")');
ok('lookup by phone shows the guest, bookings and earlier contacts', (await s.textContent('#cd')).includes('AT-4182') && (await s.textContent('#cd')).includes('Earlier contacts') && (await s.textContent('#cd')).includes('Manchester'));
ok('the booking to link is picked', (await s.inputValue('#cb')) === 'AT-4182' && await s.isHidden('#cnew'));
await s.screenshot({ path: shots + '/s1-calllog-found.png', fullPage: true });
await s.click('#cf button[data-next="another"]'); ok('what they said is needed', await s.isVisible('#cm-e'));
await s.fill('#cm', 'Asked what to wear at the camp at night.'); await s.click('#cf button[data-next="another"]'); await s.waitForSelector('#cmsg .note.ok');
ok('save and log another resets the form', (await s.textContent('#cmsg')).includes('and closed') && (await s.inputValue('#cq')) === '' && (await s.evaluate(() => document.activeElement.id)) === 'cq');
// Someone who is not a guest yet
const phone = `+20 109 ${uniq.slice(0, 3)} ${uniq.slice(3)}9`;
await s.fill('#cq', phone); await s.waitForSelector('#cd :text("No guest with this number")');
ok('unknown number asks for the caller\'s name, number kept', await s.isVisible('#cnew') && (await s.inputValue('#cp')) === phone);
await s.check('[name=co][value="Pass on"]'); ok('pass on asks who', await s.isVisible('#cpt'));
await s.fill('#cm', 'Wants to know if Siwa runs in January.'); await s.click('#cf button[data-next="open"]');
ok('name and person are needed', await s.isVisible('#cn-e') && await s.isVisible('#cpt-e'));
await s.fill('#cn', 'Nadia Caller'); await s.selectOption('#cpt', { label: 'Hassan Omar, managing director' });
await s.screenshot({ path: shots + '/s2-calllog-new.png', fullPage: true });
await s.click('#cf button[data-next="open"]'); await s.waitForURL(/#\/queue\/RQ-/); await s.waitForSelector('#rf');
ok('saved call opens as a request passed on', (await pane()).includes('Nadia Caller') && (await pane()).includes('Not a guest yet') && (await s.$eval('#ho', (x) => x.selectedOptions[0].textContent)) === 'Hassan Omar');
ok('a logged call already has its first reply', (await s.textContent('.facts')).includes('Right away') && (await s.textContent('.facts')).includes('Phone'));

// Request detail: [brackets] check, plain Send, status, link a booking with confirmation, the trip guide as owner
await s.goto(base + '/staff.html#/queue/' + made.reference); await s.waitForSelector('#rf');
ok('header has priority and type chips', (await s.textContent('.chips')).includes('Normal') && (await s.textContent('.chips')).includes('Question') && (await s.textContent('.chips')).includes('New'));
await s.click('[data-tpl] >> nth=0'); await s.click('#rs1');
ok('template with [brackets] is blocked', (await s.textContent('#rm-e')) === 'Replace the [brackets] first');
await s.fill('#rm', 'Hi Tess, yes: pick-up from your Cairo hotel is included.'); await s.click('#rs1'); await s.waitForSelector('.chips :text("Replied")');
ok('plain Send marks it replied, not waiting', (await s.inputValue('#hs')) === 'Replied');
await s.selectOption('#hs', 'Waiting'); await s.click('#hf button[type=submit]'); await s.waitForSelector('text=Saved.');
ok('status select saves', (await s.textContent('.chips')).includes('Waiting for the guest'));
await s.click('[data-more="bf"]'); // Link to a booking sits under More actions (audit S-04)
await s.fill('#bref', 'AT-4182'); await s.click('#bf button[type=submit]'); await s.waitForSelector('#bok');
ok('another guest\'s booking needs a confirmation', (await s.textContent('#bconf')).includes('Hannah Clarke') && (await s.textContent('#bf button[type=submit]')) === 'Link anyway');
await s.click('#bf button[type=submit]'); ok('the box must be ticked', await s.isVisible('#bok-e'));
await s.check('#bok'); await s.click('#bf button[type=submit]'); await s.waitForSelector('text=Linked to booking AT-4182');
ok('booking linked', (await s.textContent('.facts')).includes('AT-4182') && (await s.locator('#bf').count()) === 0);
const guideOpt = s.locator('#ho option:has-text("(trip guide)")');
ok('the trip guide can be the owner', (await guideOpt.count()) === 1);
await s.selectOption('#ho', { label: (await guideOpt.textContent()).trim() }); await s.click('#hf button[type=submit]'); await s.waitForSelector('text=Saved.');
ok('owner is the guide', (await s.textContent('.chips')).includes('With guide') && (await pane()).includes('Passed to the trip guide'));
await s.screenshot({ path: shots + '/s3-request.png', fullPage: true });
// Guest profile card on a known guest's request
const { body: hc } = await api('POST', '/requests', { name: 'Hannah Clarke', email: 'hannah.clarke@example.com', topic: 'Something else', message: `Can we bring a cake? ${uniq}`, booking_reference: 'AT-4182' });
await s.goto(base + '/staff.html#/queue/' + hc.reference); await s.waitForSelector('#gh');
ok('guest card: from, trips with us, earlier requests', (await pane()).includes('Manchester, United Kingdom') && (await pane()).includes('Trips with us') && (await pane()).includes('Earlier requests'));

// Queue search
await s.click('.side a[href="#/queue"]'); await s.waitForSelector('#q-q');
await s.fill('#q-q', mail); ok('search by email finds the request', (await s.locator('#q-list tbody tr').count()) === 1 && (await s.textContent('#q-list')).includes('Tess Ticket'));
await s.fill('#q-q', hc.reference); ok('search by reference', (await s.locator('#q-list tbody tr').count()) === 1);
await s.fill('#q-q', 'zzzz-nothing'); ok('no match says so', (await s.textContent('#q-list')).includes('No requests match'));
await s.fill('#q-q', 'Hannah'); await s.screenshot({ path: shots + '/s4-queue-search.png', fullPage: true });
ok('no Health view without health access', (await s.locator('[data-v="health"]').count()) === 0);
await s.fill('#q-q', '');

// Recovery case from a low score
const fb = await api('POST', '/bookings/AT-4104/feedback', { email: 'ana.lopez@example.com', score: 2, comments: 'The jeep step was too high and nobody helped.' });
const recRef = fb.body.feedback && fb.body.feedback.request_reference;
ok('low score opens a recovery case', !!recRef, JSON.stringify(fb.body).slice(0, 120));
if (recRef) {
  await s.goto(base + '/staff.html#/queue/' + recRef); await s.waitForSelector('#mf');
  ok('recovery header shows the score and the trip', (await s.textContent('h1')) === 'Survey score 2 of 5: Ana Lopez' && (await pane()).includes('guide Karim Mansour'));
  ok('what she told us and why it happened', (await s.textContent('.quote')).includes('jeep step') && (await pane()).includes('Why it happened'));
  ok('call button disabled with a reason when no phone', await s.isDisabled('#mf button:has-text("Call Ana")') && (await pane()).includes('No phone number on file'));
  await s.check('[name=rem][value="refund"]'); ok('refund asks for an amount', await s.isVisible('#mra') && (await s.textContent('#mrb')) === 'Send for approval');
  await s.click('#mrb'); ok('amount and reason needed', await s.isVisible('#mra-e') && await s.isVisible('#mrw-e'));
  await s.fill('#mra', '1500'); await s.fill('#mrw', 'Booking note about steps was not acted on.');
  await s.screenshot({ path: shots + '/s5-recovery.png', fullPage: true });
  await s.click('#mrb'); await s.waitForSelector('text=Sent to Approvals.');
  ok('remedy goes to Approvals', (await pane()).includes('With the managing director in Approvals') && (await s.textContent('.chips')).includes('With the manager'));
}

// Reviews: customer care drafts, wording uses the managing director's name from the data
await s.click('.side a[href="#/reviews"]'); await s.waitForSelector('form[data-draft]');
const julie = s.locator('.card.soft:has-text("Julie Dubois")');
ok('draft button names the managing director', (await julie.locator('form[data-draft] button').textContent()) === 'Ask Hassan to post it' && (await s.locator('form[data-id]').count()) === 0);
await julie.locator('form[data-draft] button').click(); ok('draft needs text', (await julie.locator('.err:not([hidden])').count()) === 1);
await julie.locator('textarea').fill('Thank you, Julie. We have changed the hotel in Safaga for next season.'); await julie.locator('form[data-draft] button').click();
await s.waitForSelector('.card.soft:has-text("Julie Dubois") :text("Waiting for Hassan to post it")');
ok('draft waits for the managing director', (await s.locator('.card.soft:has-text("Julie Dubois") .chip:has-text("Draft waiting")').count()) === 1);
await s.screenshot({ path: shots + '/s6-reviews-draft.png', fullPage: true });

// Health view: an office member on the health team sees "details hidden" rows, never the question
const hassan = (await api('POST', '/staff/login', { email: 'hassan.omar@auctours.example', password: process.env.E2E_MD_PW })).body.token;
const linaId = (await api('GET', '/staff/admin/staff', null, hassan)).body.staff.find((x) => x.email === 'lina.emad@auctours.example').id;
await api('PUT', `/staff/admin/staff/${linaId}`, { health_access: true, health_confirmed: true }, hassan);
const hq = await api('POST', '/health-questions', { name: 'Health Asker', email: `hq.${uniq}@example.com`, topic: 'Something else', question: 'Is the hot sand safe after knee surgery last year?', consent: true });
await s.goto(base + '/staff.html#/queue'); await s.waitForSelector('[data-v="health"]');
await s.click('[data-v="health"]'); await s.waitForSelector('#q-list :text("details hidden")');
ok('Health view lists questions with details hidden', (await s.textContent('#q-list')).includes('Health Asker') && !(await pane()).includes('knee surgery'));
await s.screenshot({ path: shots + '/s7-queue-health.png', fullPage: true });
await s.click(`#q-list a[href="#/health/${hq.body.reference}"]`); await s.waitForSelector(`#q-${hq.body.reference}`);
ok('Open goes to that health question', (await s.evaluate(() => document.activeElement.id)) === 'q-' + hq.body.reference && (await s.textContent(`#q-${hq.body.reference}`)).includes('knee surgery'));
await api('PUT', `/staff/admin/staff/${linaId}`, { health_access: false }, hassan);

// ---------- Managing director ----------
await signIn('hassan.omar@auctours.example', process.env.E2E_MD_PW);
await s.waitForSelector('.side a[href="#/approvals"] .badge', { timeout: 5000 }).catch(() => {});
ok('approvals count in the menu for the managing director', /\d/.test(await s.textContent('.side a[href="#/approvals"] .badge').catch(() => '')));
await s.click('.side a[href="#/approvals"]'); await s.waitForSelector('#akind');
ok('approvals tabs with counts', (await s.locator('[data-tab]').count()) === 3 && (await s.textContent('[data-tab="Waiting"] .count')) !== '0');
await s.selectOption('#akind', 'Recovery'); await s.waitForSelector('#akind');
ok('type filter keeps remedies only', (await s.locator('.arow').count()) >= 1 && (await s.locator('.arow .chip:has-text("Refund exception")').count()) === 0);
await s.selectOption('#akind', 'all'); await s.waitForSelector('#asort'); await s.selectOption('#asort', 'amount'); await s.waitForSelector('.arow');
const amounts = await s.$$eval('.arow', (rows) => rows.map((r) => Number((r.querySelector('b') || { textContent: '0' }).textContent.replace(/[^\d.]/g, '')) || 0));
ok('largest amount first', amounts.every((a, i) => i === 0 || amounts[i - 1] >= a), amounts.join(','));
if (recRef) {
  await s.click(`.arow:has-text("Partial refund of EGP 1,500") .atitle`); await s.waitForSelector('#adet:has-text("Partial refund of EGP 1,500")');
  ok('detail pane: reason, request so far, booking, amount', (await s.textContent('#adet')).includes('Booking note about steps') && (await s.textContent('#adet')).includes('The request so far') && (await s.textContent('#adet')).includes('AT-4104') && (await s.textContent('#adet')).includes('EGP 1,500'));
  await s.screenshot({ path: shots + '/s8-approvals.png', fullPage: true });
  await s.click('#adet [data-dd="Approved"]'); await s.waitForSelector('text=Approved.');
  ok('approved from the detail pane, note offered', (await s.evaluate(() => document.activeElement.id)) === 'an' && (await s.textContent('#adet')).includes('Approved by Hassan Omar'));
  await s.click('#anf button[type=submit]'); ok('note needs text', await s.isVisible('#an-e'));
  await s.fill('#an', 'Lina, please call Ana before the refund goes out.'); await s.click('#anf button[type=submit]'); await s.waitForSelector('text=Note sent to the team');
  ok('note shows in the decisions and notes', (await s.textContent('#adet')).includes('Note to the team from Hassan Omar'));
  // Approving paid the refund, so the decision is locked: declining would not take the money back.
  ok('paid refund: decision cannot be changed to declined', await s.isDisabled('#adet [data-dd="Declined"]') && (await s.textContent('#alock')).includes('cannot be changed to declined'));
  await s.click('[data-tab="Approved"]'); await s.waitForSelector('[data-tab="Approved"][aria-current="page"]');
  ok('approved tab lists it', (await s.textContent('.alist')).includes('Partial refund of EGP 1,500'));
  await s.screenshot({ path: shots + '/s9-approvals-declined.png', fullPage: true });
}

// Reviews: the managing director sees the draft, sends it back, then posts it
await s.click('.side a[href="#/reviews"]'); await s.waitForSelector('[data-back]');
const jm = s.locator('.card.soft:has-text("Julie Dubois")');
ok('managing director sees the draft to post', (await jm.locator('form[data-id] textarea').inputValue()).includes('changed the hotel') && (await jm.textContent()).includes('Draft from Lina Emad'));
await s.screenshot({ path: shots + '/s10-reviews-md.png', fullPage: true });
await jm.locator('[data-back]').click(); await jm.locator('form[data-sb] textarea').fill('Say sorry for the photos first.'); await jm.locator('form[data-sb] button[type=submit]').click();
await s.waitForSelector('.card.soft:has-text("Julie Dubois") :text("You sent Lina\'s draft back")');
ok('sent back for changes', (await s.locator('.card.soft:has-text("Julie Dubois") .chip:has-text("Draft waiting")').count()) === 0);
await jm.locator('form[data-id] textarea').fill('Sorry about the photos, Julie. We have changed the hotel in Safaga for next season.'); await jm.locator('form[data-id] button[type=submit]').click();
await s.waitForSelector('.card.soft:has-text("Julie Dubois") .note.ok');
ok('managing director posts the reply', (await s.textContent('.card.soft:has-text("Julie Dubois") .note.ok')).includes('Sorry about the photos'));

ok('no page script errors', errors.length === 0, errors.join(' | '));
await browser.close();
for (const r of results) console.log(r.join('  '));
console.log(results.filter((r) => r[0] === 'PASS').length + ' of ' + results.length + ' passed');
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
