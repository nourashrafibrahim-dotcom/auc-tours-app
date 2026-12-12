// Date-independent browser smoke test, against the CI-only local server.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2];
const shots = process.argv[3];
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch();
const errors = [];
const newPage = async (width, height) => {
  const p = await browser.newPage({ viewport: { width, height } });
  p.setDefaultTimeout(15000);
  p.on('pageerror', e => errors.push(e.message));
  await p.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  return p;
};
let traveller, staff;
try {
  traveller = await newPage(390, 844);
  await traveller.addInitScript(() => {
    localStorage.setItem('auc-seen', '1');
    localStorage.setItem('auc-tipset', 'none');
  });
  await traveller.goto(base + '/#/');
  await traveller.locator('.tcard').first().waitFor();
  await traveller.locator('.filter[data-f="all"]').click();
  await traveller.locator('.tcard').nth(2).waitFor();
  assert.equal(await traveller.locator('.tcard').count(), 3);
  await traveller.fill('#q', 'siwa');
  assert.equal(await traveller.locator('.tcard').count(), 1);
  await traveller.goto(base + '/#/tour/wb');
  await traveller.locator('#book').waitFor();
  assert.equal(await traveller.locator('#book').isDisabled(), true);
  await traveller.locator('.date:not([disabled])').last().click();
  assert.equal(await traveller.locator('#book').isEnabled(), true);
  await traveller.locator('#book').click();
  await traveller.locator('#tn0').waitFor();
  await traveller.locator('#f button[type=submit]').click();
  assert.equal(await traveller.locator('#tn0-e').isVisible(), true);
  await traveller.fill('#tn0', 'CI Smoke Guest');
  await traveller.fill('#em', 'ci.smoke@example.com');
  await traveller.selectOption('#cc', '+44');
  await traveller.fill('#ph', '7700 900123');
  await traveller.fill('#pk', 'Hotel Nile');
  await traveller.locator('#f button[type=submit]').click();
  await traveller.locator('#cn').waitFor();
  await traveller.fill('#nm', 'CI Smoke Guest');
  const expiry = String(new Date().getFullYear() + 3).slice(-2);
  await traveller.fill('#ex', '12' + expiry);
  await traveller.fill('#cv', '123');
  await traveller.check('#agree');
  // This app's existing test card exercises simulated payment only.
  await traveller.fill('#cn', '4242 4242 4242 4242');
  await traveller.locator('#f button[type=submit]').click();
  await traveller.waitForSelector('text=Payment received');
  assert.match(await traveller.locator('#res').textContent(), /AT-\d+/);
  await traveller.screenshot({ path: shots + '/traveller-confirmation.png' });
  console.log('PASS: browse, filter, validate checkout, simulated payment and confirmation');
  staff = await newPage(1440, 900);
  await staff.goto(base + '/staff.html');
  await staff.fill('#em', 'hassan.omar@auctours.example');
  await staff.fill('#pw', process.env.E2E_MD_PW);
  await staff.locator('#f button[type=submit]').click();
  await staff.locator('.side').waitFor();
  await staff.locator('#pane h1').waitFor();
  await staff.screenshot({ path: shots + '/staff-dashboard.png' });
  console.log('PASS: staff login and console navigation shell');
  assert.deepEqual(errors, [], 'uncaught browser errors');
} catch (e) {
  for (const [name, p] of [['traveller', traveller], ['staff', staff]]) {
    if (p) await p.screenshot({ path: shots + '/' + name + '-failure.png' }).catch(() => {});
  }
  throw e;
} finally {
  await browser.close();
}
