import { $, esc, egp, day, longDay, api as apiRaw, LOGO, notice, field, setErr, validEmail } from './common.js';
// Requests belong to the page that started them: leaving the page cancels them, so a slow page never paints over the next one.
let pageCtrl = new AbortController();
const api = (m, p, b) => apiRaw(m, p, b, undefined, pageCtrl.signal);

$('#brand').innerHTML = LOGO + '<span><b>AUC</b><span>TOURS</span></span>';
const app = $('#app');
let timer = null;

let routeHash = '';
const stale = () => (location.hash || '#/') !== routeHash;
const view = (html, title) => { if (stale()) return; app.innerHTML = html; document.title = title ? title + ' · AUC Tours' : 'AUC Tours'; app.focus({ preventScroll: true }); window.scrollTo(0, 0); };
const fail = (e) => view(`<div class="card">${notice(e.message)}<a class="btn ghost" href="#/">Back to all tours</a></div>`, 'Problem');
const stars = (n) => `<span class="stars" aria-label="${n} out of 5">${'★'.repeat(Math.round(n))}${'☆'.repeat(5 - Math.round(n))}</span>`;
const saved = { get: () => JSON.parse(sessionStorage.getItem('auc-booking') || 'null'), set: (v) => sessionStorage.setItem('auc-booking', JSON.stringify(v)) };

// ---------- Explore ----------
async function explore() {
  view('<h1>Explore tours</h1><p class="loading">Loading tours</p>', 'Explore tours');
  const { tours } = await api('GET', '/tours');
  view(`<section aria-labelledby="h"><div class="row spread"><h1 id="h">Explore tours</h1><p class="muted">Prices are per person, in Egyptian pounds.</p></div></section>
  ${tours.length ? '' : '<p class="card muted">No tours are open for booking right now. Please check back soon.</p>'}
  <div class="grid">${tours.map((t) => `
    <article class="card">
      <span class="chip ${t.tour_type === 'Health' ? 'green' : ''}">${t.tour_type === 'Health' ? 'Health trip' : 'Desert safari'}</span>
      <h2>${esc(t.name)}</h2>
      <p class="muted">${esc(t.summary)}</p>
      <div class="facts"><div class="fact"><span>Length</span><b>${t.duration_days} days</b></div><div class="fact"><span>Group</span><b>Up to ${t.max_capacity}</b></div></div>
      ${t.review_count ? `<p class="small">${stars(t.rating)} ${t.rating} from ${t.review_count} review${t.review_count === 1 ? '' : 's'}</p>` : ''}
      <p class="small">${t.next_departure ? `Next date with seats: <b>${day(t.next_departure.start_date)}</b>, ${t.next_departure.seats_left} left` : 'No dates with seats right now'}</p>
      <div class="row spread"><span class="price">${egp(t.price_per_person)}</span><a class="btn" href="#/tour/${esc(t.code)}">View tour</a></div>
    </article>`).join('')}</div>`, 'Explore tours');
}

// ---------- Tour page ----------
async function tour(code) {
  view('<p class="loading">Loading tour</p>', 'Tour');
  const { tour: t } = await api('GET', '/tours/' + encodeURIComponent(code));
  view(`<a class="back" href="#/">‹ All tours</a>
  <section class="card" aria-labelledby="h">
    <span class="chip ${t.tour_type === 'Health' ? 'green' : ''}">${esc(t.destination)}</span>
    <h1 id="h">${esc(t.name)}</h1>
    <p class="muted">${esc(t.summary)}</p>
    <div class="facts"><div class="fact"><span>Length</span><b>${t.duration_days} days</b></div><div class="fact"><span>Group</span><b>Up to ${t.max_capacity}</b></div><div class="fact"><span>Starts</span><b>${esc(t.pickup_note)}</b></div></div>
    <div class="row spread"><span class="price">${egp(t.price_per_person)} <span class="small muted">per person</span></span></div>
  </section>
  <section class="card" aria-labelledby="d"><h2 id="d">Pick a date</h2>
    ${t.departures.length ? `<div class="dates" role="radiogroup" aria-labelledby="d">${t.departures.map((d) => `
      <button type="button" class="date" role="radio" aria-checked="false" data-trip="${d.trip_id}" ${d.seats_left ? '' : 'disabled'}
        aria-label="${day(d.start_date)}, ${d.seats_left ? d.seats_left + ' seats left' : 'full'}"><span>${day(d.start_date).split(' ')[0]}</span><b>${day(d.start_date).split(' ').slice(1).join(' ')}</b><span>${d.seats_left ? d.seats_left + ' seats left' : 'Full'}</span></button>`).join('')}</div>`
      : '<p class="muted">No dates are open yet. Check back soon.</p>'}
    <div class="row"><button class="btn" type="button" id="book" disabled aria-describedby="bk-h">Book this date</button><span class="small muted" id="bk-h">Pick a date first</span></div>
  </section>
  <section class="card" aria-labelledby="i"><h2 id="i">Itinerary</h2>
    <ol class="steps">${t.itinerary.map((s) => `<li><span class="muted">${esc(s.day_label)}</span><div><b>${esc(s.title)}</b><span class="muted">${esc(s.detail || '')}</span></div></li>`).join('')}</ol></section>
  ${t.included.length || t.not_included.length ? `<div class="two">
    <section class="card" aria-labelledby="inc"><h2 id="inc">Included</h2><ul class="ticks">${t.included.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>
    <section class="card" aria-labelledby="exc"><h2 id="exc">Not included</h2><ul class="ticks">${t.not_included.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section></div>` : ''}
  ${t.good_to_know ? `<section class="card" aria-labelledby="k"><h2 id="k">Good to know</h2><p>${esc(t.good_to_know)}</p></section>` : ''}
  <section class="card" aria-labelledby="rv"><div class="row spread"><h2 id="rv">Reviews</h2>${t.review_count ? `<span class="small">${stars(t.rating)} ${t.rating} from ${t.review_count}</span>` : ''}</div>
    ${t.reviews.length ? `<ul class="msgs">${t.reviews.map((v) => `<li><div class="row spread"><b>${esc(v.author_name)} ${stars(v.rating)}</b><span class="small muted">${day(v.posted_at.slice(0, 10))}</span></div><p>${esc(v.review_text)}</p>
      ${v.reply_text ? `<div class="note ok"><b>Reply from AUC Tours</b><br>${esc(v.reply_text)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="muted">No reviews yet. Guests can write one after their trip.</p>'}</section>
  ${t.tour_type === 'Health' ? `<section class="card" aria-labelledby="hq"><h2 id="hq">Questions about your health?</h2><p class="muted">Ask our health team before you book. Only trained health staff read it.</p><div class="row"><a class="btn ghost" href="#/health">Ask a health question</a></div></section>` : ''}`, t.short_name);
  app.querySelectorAll('.date').forEach((b) => b.addEventListener('click', () => {
    app.querySelectorAll('.date').forEach((x) => x.setAttribute('aria-checked', 'false'));
    b.setAttribute('aria-checked', 'true');
    const a = $('#book'); a.disabled = false; a.dataset.go = `#/book/${code}/${b.dataset.trip}`;
    $('#bk-h').textContent = b.getAttribute('aria-label');
  }));
  $('#book').addEventListener('click', (e) => { if (e.currentTarget.dataset.go) location.hash = e.currentTarget.dataset.go; });
}

// ---------- Checkout ----------
async function checkout(code, tripId) {
  view('<p class="loading">Loading</p>', 'Your details');
  const { tour: t } = await api('GET', '/tours/' + encodeURIComponent(code));
  const dep = t.departures.find((d) => d.trip_id === tripId);
  if (!dep) return view(`<div class="card">${notice('That date is no longer open. Pick another date.')}<a class="btn ghost" href="#/tour/${esc(code)}">Back to the tour</a></div>`);
  const max = Math.min(dep.seats_left, 8);
  const names = (n) => Array.from({ length: n }, (_, i) => field({ id: 'tn' + i, label: i ? `Traveller ${i + 1}, full name` : 'Your full name (lead traveller)', attrs: 'autocomplete="' + (i ? 'off' : 'name') + '"' })).join('');
  view(`<a class="back" href="#/tour/${esc(code)}">‹ Back to the tour</a>
  <h1>Your details</h1>
  <div class="two start">
  <form class="card" id="f" novalidate>
    <fieldset><legend>Who is travelling</legend>
      <div class="field"><label for="n">Number of travellers</label><select id="n">${Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select><span class="hint">${dep.seats_left} seats left on this date</span></div>
      <div id="names" class="stack">${names(1)}</div></fieldset>
    <fieldset><legend>How we reach you</legend>
      ${field({ id: 'em', label: 'Email', type: 'email', hint: 'You need it to find your booking. We also use it to contact you about your trip.', attrs: 'autocomplete="email" required' })}
      <p class="small muted">How we use your details: <a href="#/privacy">privacy notice</a>.</p>
      ${field({ id: 'ph', label: 'Phone (optional)', type: 'tel', attrs: 'autocomplete="tel"' })}</fieldset>
    <fieldset><legend>Pick-up</legend>
      ${field({ id: 'pk', label: t.tour_type === 'Health' ? 'Flight number or arrival time (optional)' : 'Your hotel in Cairo (optional)', hint: 'You can add or change it later in My trip' })}</fieldset>
    <div id="msg"></div>
    <button class="btn" type="submit">Hold my seats and pay</button>
    <p class="small muted">Seats are held for you while you pay.</p>
  </form>
  <aside class="card" aria-labelledby="s"><h2 id="s">Your trip</h2><div class="summary">
    <div><span>${esc(t.short_name)}</span></div><div><span class="muted">Date</span><b>${day(dep.start_date)}</b></div>
    <div><span class="muted">Price per person</span><span>${egp(t.price_per_person)}</span></div>
    <div class="total"><span>Total</span><span id="tot">${egp(t.price_per_person)}</span></div></div></aside></div>`, 'Your details');
  $('#n').addEventListener('change', (e) => { const n = +e.target.value; const keep = [...app.querySelectorAll('#names input')].map((i) => i.value); $('#names').innerHTML = names(n); keep.slice(0, n).forEach((v, i) => { $('#tn' + i).value = v; }); $('#tot').textContent = egp(n * t.price_per_person); });
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = +$('#n').value; let ok = true;
    const travellers = Array.from({ length: n }, (_, i) => { const v = $('#tn' + i).value.trim(); setErr('tn' + i, v ? '' : 'Enter this traveller\'s full name'); if (!v) ok = false; return v; });
    const email = $('#em').value.trim(); setErr('em', validEmail(email) ? '' : 'Enter an email address like name@example.com'); if (!validEmail(email)) ok = false;
    if (!ok) { app.querySelector('[aria-invalid="true"]').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Holding your seats';
    try {
      const b = await api('POST', '/bookings', { email, trip_id: tripId, travellers, phone: $('#ph').value.trim() || null, pickup: $('#pk').value.trim() || null });
      saved.set({ ref: b.reference, email }); location.hash = '#/pay/' + b.reference;
    } catch (err) { $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Hold my seats and pay'; }
  });
}

// ---------- Pay ----------
const luhn = (n) => [...n].reverse().reduce((t, c, i) => { let d = +c; if (i % 2) { d *= 2; if (d > 9) d -= 9; } return t + d; }, 0) % 10 === 0;
const expOk = (v) => { const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(v); if (!m || +m[1] < 1 || +m[1] > 12) return false; const now = new Date(); return 2000 + +m[2] > now.getFullYear() || (2000 + +m[2] === now.getFullYear() && +m[1] >= now.getMonth() + 1); };
async function pay(ref) {
  const s = saved.get();
  if (!s || s.ref !== ref) return view(`<div class="card">${notice('This payment page has expired. Find your booking in My trip.')}<a class="btn ghost" href="#/trip">Go to My trip</a></div>`);
  view('<p class="loading">Loading payment</p>', 'Payment');
  const { booking: b } = await api('GET', `/bookings/${ref}?email=${encodeURIComponent(s.email)}`);
  if (b.status === 'Confirmed') { location.hash = '#/done/' + ref; return; }
  if (b.status !== 'Held') return view(`<div class="card">${notice('Your seat hold ran out, so the seats were released. Please book again.')}<a class="btn ghost" href="#/tour/${esc(b.tour_code)}">Back to the tour</a></div>`);
  view(`<h1>Payment</h1>
  <div class="two start">
  <form class="card" id="f" novalidate>
    <p class="note" role="timer" aria-live="off">Seats held for <b id="left">..:..</b>. After that they go back on sale.</p>
    <fieldset>
      <legend>Card details</legend>
      ${field({ id: 'nm', label: 'Name on card', attrs: 'autocomplete="cc-name"' })}
      ${field({ id: 'cn', label: 'Card number', attrs: 'inputmode="numeric" autocomplete="cc-number" maxlength="19"' })}
      <div class="pair">
      ${field({ id: 'ex', label: 'Expiry date', hint: 'MM/YY', attrs: 'inputmode="numeric" autocomplete="cc-exp" maxlength="5"' })}
      ${field({ id: 'cv', label: 'Security code', hint: '3 or 4 digits on the back', attrs: 'inputmode="numeric" autocomplete="cc-csc" maxlength="4"' })}</div></fieldset>
    <div id="msg">${b.payment_status === 'Declined' ? notice('Your last card was declined. Your seats are still held. Try another card.') : ''}</div>
    <button class="btn" type="submit">Pay ${egp(b.total_amount)}</button>
    <p class="small muted">By paying you accept our <a href="#/terms">booking terms</a>, including the cancellation terms shown on this page's date.</p>
  </form>
  <aside class="card"><h2>Booking ${esc(b.reference)}</h2><div class="summary"><div><span>${esc(b.tour_name)}</span></div><div><span class="muted">Date</span><b>${day(b.start_date)}</b></div><div><span class="muted">Travellers</span><span>${b.num_travellers}</span></div><div class="total"><span>Total</span><span>${egp(b.total_amount)}</span></div></div></aside></div>`, 'Payment');
  const end = new Date(b.hold_expires_at).getTime();
  const tick = () => { const ms = end - Date.now(); if (ms <= 0) { clearInterval(timer); route(); return; } const m = Math.floor(ms / 60000), sec = Math.floor(ms / 1000) % 60; const el = $('#left'); if (el) el.textContent = m + ':' + String(sec).padStart(2, '0'); };
  tick(); timer = setInterval(tick, 1000);
  $('#cn').addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 16); e.target.value = d.replace(/(\d{4})(?=\d)/g, '$1 '); });
  $('#ex').addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; });
  $('#cv').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const card = $('#cn').value.replace(/\s/g, ''), name = $('#nm').value.trim(), exp = $('#ex').value.trim(), cvc = $('#cv').value.trim();
    const errs = {
      nm: name ? '' : 'Enter the name shown on the card',
      cn: /^\d{16}$/.test(card) && luhn(card) ? '' : 'Enter the 16-digit card number shown on your card',
      ex: expOk(exp) ? '' : 'Enter a future expiry date as MM/YY',
      cv: /^\d{3,4}$/.test(cvc) ? '' : 'Enter the 3 or 4-digit security code',
    };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Paying';
    try { await api('POST', `/bookings/${ref}/pay`, { email: s.email, card_number: card }); clearInterval(timer); location.hash = '#/done/' + ref; }
    catch (err) { $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Pay ' + egp(b.total_amount); }
  });
}

// ---------- Confirmation ----------
async function done(ref) {
  const s = saved.get(); if (!s || s.ref !== ref) { location.hash = '#/trip'; return; }
  view('<p class="loading">Loading your booking</p>', 'Booked');
  const { booking: b } = await api('GET', `/bookings/${ref}?email=${encodeURIComponent(s.email)}`);
  view(`<section class="card" aria-labelledby="h">${notice('Payment accepted. Your booking is confirmed.', 'ok')}
    <h1 id="h">You're going to ${esc(b.tour_name.split(',')[0])}</h1>
    <div class="facts"><div class="fact"><span>Reference</span><b>${esc(b.reference)}</b></div><div class="fact"><span>Date</span><b>${longDay(b.start_date)}</b></div><div class="fact"><span>Paid</span><b>${egp(b.total_amount)}</b></div></div>
    <h2>What happens next</h2><ul class="ticks"><li>Keep your reference ${esc(b.reference)}. You need it with your email to find this booking.</li><li>Your guide's name and pick-up details arrive in My trip the day before.</li><li>You can cancel in My trip. The refund depends on how close to the trip you cancel.</li></ul>
    <div class="row"><a class="btn" href="#/trip">Open My trip</a><a class="btn ghost" href="#/">Explore more tours</a></div></section>`, 'Booked');
}

// ---------- My trip ----------
let RULES = null;
const rules = async () => RULES || (RULES = Object.fromEntries((await api('GET', '/settings')).settings.map((x) => [x.name, x.value])));
async function trip() {
  try { await rules(); } catch { /* the hint falls back to a general line */ }
  const s = saved.get() || {};
  view(`<h1>My trip</h1>
  <form class="card" id="f" novalidate><fieldset><legend>Find your booking</legend><div class="two">
    ${field({ id: 'rf', label: 'Booking reference', value: s.ref || '', hint: 'It starts with AT- and is on your confirmation page', attrs: 'autocapitalize="characters"' })}
    ${field({ id: 'em', label: 'Email used to book', type: 'email', value: s.email || '', attrs: 'autocomplete="email"' })}</div></fieldset>
    <div id="msg"></div><div class="row"><button class="btn" type="submit">Find booking</button></div></form>
  <div id="res" class="stack"></div>`, 'My trip');
  const find = async () => {
    const ref = $('#rf').value.trim().toUpperCase(), email = $('#em').value.trim();
    setErr('rf', ref ? '' : 'Enter your booking reference'); setErr('em', validEmail(email) ? '' : 'Enter the email you booked with');
    if (!ref || !validEmail(email)) { app.querySelector('[aria-invalid="true"]').focus(); return; }
    $('#msg').innerHTML = ''; $('#res').innerHTML = '<p class="loading">Finding your booking</p>';
    const btn = $('#f button[type=submit]'); btn.disabled = true; btn.textContent = 'Finding';
    try { const { booking: b } = await api('GET', `/bookings/${encodeURIComponent(ref)}?email=${encodeURIComponent(email)}`); saved.set({ ref, email }); show(b, email); }
    catch (err) { $('#res').innerHTML = ''; $('#msg').innerHTML = notice(err.status === 404 ? 'We could not find a booking with that reference and email. Check both and try again.' : err.message); }
    btn.disabled = false; btn.textContent = 'Find booking';
  };
  $('#f').addEventListener('submit', (e) => { e.preventDefault(); find(); });
  if (s.ref && s.email) find();
}
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
const started = (b) => b.start_date <= new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
function pickupCard(b) {
  const label = b.tour_type === 'Health' ? 'Flight number or arrival time' : 'Your hotel in Cairo';
  if (!['Confirmed', 'Held'].includes(b.status) || b.trip_cancelled) return '';
  if (started(b)) return b.pickup_location ? `<section class="card" aria-labelledby="ph"><h2 id="ph">Pick-up</h2><p>${esc(b.pickup_location)}</p></section>` : '';
  return `<form class="card" id="pf" aria-labelledby="ph" novalidate><h2 id="ph">Pick-up</h2>
    ${field({ id: 'pu', label, value: b.pickup_location || '', hint: b.pickup_location ? 'Change it any time before the trip starts' : 'Not given yet. Add it so your guide knows where to meet you.' })}
    <div id="pum"></div><div class="row"><button class="btn ghost" type="submit">Save pick-up</button></div></form>`;
}
function cancelledTripCard(b) {
  if (b.status === 'Moved' && b.moved_to) return `<section class="card" aria-labelledby="mvh"><h2 id="mvh">Moved to ${day(b.moved_to.start_date)}</h2><p>Your new booking reference is <b>${esc(b.moved_to.reference)}</b>. Open it to see your trip.</p>
    <div class="row"><button class="btn" type="button" id="mvgo">Open my new booking</button></div></section>`;
  const c = b.trip_cancelled; if (!c) return '';
  if (!c.choice_open) return '';
  return `<section class="card" aria-labelledby="cxh"><h2 id="cxh">Your trip cannot go ahead</h2>
    <p>We are sorry: ${esc(b.tour_name)} on ${longDay(b.start_date)} is cancelled because ${esc(c.reason || 'of circumstances beyond our control')}. Choose what suits you by <b>${when(c.deadline)}</b>. If you do not choose, we refund you in full automatically.</p>
    <h3>Move to another date</h3>
    ${c.alternatives.length ? `<div class="dates" role="radiogroup" aria-label="New date">${c.alternatives.map((a) => `<button type="button" class="date" role="radio" aria-checked="false" data-trip="${a.trip_id}" aria-label="${day(a.start_date)}, ${a.seats_left} seats left"><span>${day(a.start_date).split(' ')[0]}</span><b>${day(a.start_date).split(' ').slice(1).join(' ')}</b><span>${a.seats_left} seats left</span></button>`).join('')}</div>
      <div class="row"><button class="btn" type="button" id="mv" disabled>Move my booking</button><span class="small muted" id="mv-h">Pick a date first</span></div>` : '<p class="muted">No other dates have room for your group right now.</p>'}
    <h3>Or get your money back</h3><p class="small muted">The full ${egp(b.total_amount)} goes back to your card.</p>
    <div id="rfx"><button class="btn ghost" type="button" id="rf1">Full refund</button></div><div id="cxm"></div></section>`;
}
function progressCard(b) {
  const p = b.progress; if (!p || !p.total) return '';
  const next = p.stops.findIndex((s) => !s.done_at);
  const guide = p.finished ? 'Your trip is complete. We hope you loved it.' : `${p.done} of ${p.total} stops done${next >= 0 ? `. Next: ${esc(p.stops[next].title)}` : ''}.`;
  return `<section class="card" aria-labelledby="prh"><div class="row spread"><h2 id="prh">Trip progress</h2><span class="chip ${p.finished ? 'green' : ''}">${p.finished ? 'Finished' : `${p.done} of ${p.total}`}</span></div>
    <p class="muted">${guide} Your guide updates this as you go.</p>
    <ol class="progress">${p.stops.map((s, i) => `<li class="${s.done_at ? 'done' : i === next ? 'next' : ''}"><span class="dot" aria-hidden="true">${s.done_at ? '✓' : ''}</span><div><b>${esc(s.title)}</b><span class="small muted">${esc(s.day_label)}${s.done_at ? `, done ${when(s.done_at)}` : i === next ? ', next' : ''}</span></div></li>`).join('')}</ol></section>`;
}
function feedbackCard(b) {
  const f = b.feedback;
  if (f) return `<section class="card" aria-labelledby="fh"><h2 id="fh">Your score</h2><p>${stars(f.score)} You scored this trip <b>${f.score} of 5</b>.${f.comments ? ` <span class="muted">${esc(f.comments)}</span>` : ''}</p>
    ${f.score <= (RULES ? RULES.low_score : 2) ? '<p class="small muted">We are sorry it was not what you hoped for. Our manager will contact you personally.</p>' : ''}
    ${f.review ? `<h3>Your public review</h3><p>${stars(f.review.rating)} ${esc(f.review.text)}</p>${f.review.reply ? `<div class="note ok"><b>Reply from AUC Tours</b><br>${esc(f.review.reply)}</div>` : '<p class="small muted">It is on the tour page. Our manager replies to every review.</p>'}`
      : `<form id="vf" novalidate aria-labelledby="vh"><h3 id="vh">Share your trip with other travellers</h3><p class="small muted">Your review appears on the tour page with your first name. We invite every guest, whatever the score.</p>
         <fieldset class="field"><legend>Rating</legend><div class="scores" id="vr" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="score" role="radio" aria-checked="false" data-n="${n}" aria-label="${n} of 5">${n}</button>`).join('')}</div><span class="err" id="vr-e" hidden></span></fieldset>
         <div class="field"><label for="vt">Your review</label><textarea id="vt" rows="3"></textarea><span class="err" id="vt-e" hidden></span></div>
         <div id="vm"></div><div class="row"><button class="btn ghost" type="submit">Publish review</button></div></form>`}</section>`;
  if (!b.can_score) return '';
  return `<form class="card" id="sf" novalidate aria-labelledby="fh"><h2 id="fh">How was your trip?</h2>
    <fieldset class="field"><legend>Your score</legend><div class="scores" id="sc" role="radiogroup" aria-label="Your score">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="score" role="radio" aria-checked="false" data-n="${n}" aria-label="${n} of 5">${n}</button>`).join('')}</div>
      <span class="hint">1 is poor, 5 is excellent. If something went wrong, our manager will contact you personally.</span><span class="err" id="sc-e" hidden></span></fieldset>
    <div class="field"><label for="scm">Anything to tell us? (optional)</label><textarea id="scm" rows="3"></textarea></div>
    <div id="sm"></div><div class="row"><button class="btn" type="submit">Send my score</button></div></form>`;
}
function pickScore(form) {
  let v = 0;
  form.querySelectorAll('.score').forEach((b) => b.addEventListener('click', () => { form.querySelectorAll('.score').forEach((x) => x.setAttribute('aria-checked', 'false')); b.setAttribute('aria-checked', 'true'); v = +b.dataset.n; }));
  return () => v;
}
function show(b, email) {
  const chip = { Confirmed: b.trip_cancelled ? 'red' : 'green', Held: '', Cancelled: 'grey', Moved: 'grey' }[b.status];
  $('#res').innerHTML = `<section class="card" aria-labelledby="bh">
    <div class="row spread"><h2 id="bh">${esc(b.tour_name)}</h2><span class="chip ${chip}">${esc(b.status === 'Held' ? 'Waiting for payment' : b.status === 'Confirmed' && b.trip_cancelled ? 'Trip cancelled' : b.status)}</span></div>
    <div class="facts"><div class="fact"><span>Reference</span><b>${esc(b.reference)}</b></div><div class="fact"><span>Dates</span><b>${day(b.start_date)} to ${day(b.end_date)}</b></div><div class="fact"><span>Paid</span><b>${egp(b.total_amount)}</b></div></div>
    <h3>Travellers</h3><ul class="ticks">${b.travellers.map((t) => `<li>${esc(t.full_name)}${t.is_lead ? ' <span class="muted">(lead)</span>' : ''}</li>`).join('')}</ul>
    ${b.status === 'Cancelled' ? notice(`Cancelled. Refund: ${egp(b.refund_amount)}.`, b.refund_amount > 0 ? 'ok' : '') : ''}
    ${b.status === 'Held' ? `<a class="btn" href="#/pay/${esc(b.reference)}">Finish payment</a>` : ''}
  </section>
  ${pickupCard(b)}
  ${progressCard(b)}
  ${b.messages.length ? `<section class="card" aria-labelledby="mh"><h2 id="mh">Messages</h2>
    <ul class="msgs">${b.messages.map((m) => `<li><div class="row spread"><b>${esc(m.subject)}</b><span class="small muted">${when(m.created_at)}</span></div><p>${esc(m.body)}</p></li>`).join('')}</ul></section>` : ''}
  ${cancelledTripCard(b)}
  ${feedbackCard(b)}
  <section class="card" aria-labelledby="hh"><h2 id="hh">Need help with this booking?</h2><p>Message us about dates, pick-up or anything on the trip. We reply within minutes during the day and you can follow the answer here.</p>
    <div class="row"><a class="btn ghost" href="#/help?ref=${esc(b.reference)}">Message us</a>${b.tour_type === 'Health' ? '<a class="btn ghost" href="#/health">Ask a health question</a>' : ''}</div></section>
  ${b.status === 'Confirmed' && !started(b) && !b.trip_cancelled ? `<section class="card" aria-labelledby="ch"><h2 id="ch">Cancel your booking</h2>
    <p>If you cancel now you get back <b>${egp(b.refund_if_cancelled_now)}</b>${b.refund_if_cancelled_now < b.total_amount ? ` of ${egp(b.total_amount)}` : ', the full amount'}.</p>
    <p class="small muted">${RULES ? `Full refund ${RULES.full_refund_days} days or more before pick-up, ${RULES.partial_refund_percent}% until ${RULES.partial_refund_hours} hours before, then no refund.` : 'The refund depends on how close to the trip you cancel.'}</p>
    <div id="cx"><button class="btn ghost" type="button" id="c1">Cancel this booking</button></div></section>` : ''}`;
  const mvgo = $('#mvgo');
  if (mvgo) mvgo.addEventListener('click', () => { saved.set({ ref: b.moved_to.reference, email }); $('#rf').value = b.moved_to.reference; $('#f').requestSubmit(); });
  const mv = $('#mv');
  if (mv) {
    app.querySelectorAll('#res .date').forEach((x) => x.addEventListener('click', () => { app.querySelectorAll('#res .date').forEach((y) => y.setAttribute('aria-checked', 'false')); x.setAttribute('aria-checked', 'true'); mv.disabled = false; mv.dataset.trip = x.dataset.trip; $('#mv-h').textContent = x.getAttribute('aria-label'); }));
    mv.addEventListener('click', async () => {
      mv.disabled = true; mv.textContent = 'Moving';
      try { const r = await api('POST', `/bookings/${b.reference}/move`, { email, trip_id: mv.dataset.trip }); saved.set({ ref: r.booking.reference, email }); $('#rf').value = r.booking.reference; show(r.booking, email); $('#bh').focus?.(); }
      catch (err) { $('#cxm').innerHTML = notice(err.message); mv.disabled = false; mv.textContent = 'Move my booking'; }
    });
  }
  const rf1 = $('#rf1');
  if (rf1) rf1.addEventListener('click', () => {
    $('#rfx').innerHTML = `${notice(`Refund ${egp(b.total_amount)} and cancel ${b.reference}? This cannot be undone.`, '')}<div class="row"><button class="btn danger" type="button" id="rf2">Yes, refund me</button><button class="btn ghost" type="button" id="rf3">Go back</button></div>`;
    $('#rf3').addEventListener('click', () => show(b, email)); $('#rf2').focus();
    $('#rf2').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Refunding';
      try { const r = await api('POST', `/bookings/${b.reference}/refund`, { email }); show(r.booking, email); }
      catch (err) { $('#cxm').innerHTML = notice(err.message); e.target.disabled = false; e.target.textContent = 'Yes, refund me'; }
    });
  });
  const sf = $('#sf');
  if (sf) { const score = pickScore(sf); sf.addEventListener('submit', async (e) => {
    e.preventDefault(); const n = score(); setErr('sc', n ? '' : 'Pick a score from 1 to 5'); if (!n) { sf.querySelector('.score').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { const r = await api('POST', `/bookings/${b.reference}/feedback`, { email, score: n, comments: $('#scm').value.trim() }); show(r.booking, email); $('#fh').focus?.(); }
    catch (err) { $('#sm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send my score'; }
  }); }
  const vf = $('#vf');
  if (vf) { const rating = pickScore(vf); vf.addEventListener('submit', async (e) => {
    e.preventDefault(); const n = rating(), t = $('#vt').value.trim();
    setErr('vr', n ? '' : 'Pick a rating from 1 to 5'); setErr('vt', t.length >= 10 ? '' : 'Write a sentence or two about your trip');
    if (!n || t.length < 10) { (n ? $('#vt') : vf.querySelector('.score')).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Publishing';
    try { await api('POST', '/reviews', { email, booking_reference: b.reference, rating: n, text: t }); const r = await api('GET', `/bookings/${b.reference}?email=${encodeURIComponent(email)}`); show(r.booking, email); $('#fh').focus?.(); }
    catch (err) { $('#vm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Publish review'; }
  }); }
  const pf = $('#pf');
  if (pf) pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#pu').value.trim(); setErr('pu', v ? '' : 'Enter where we pick you up'); if (!v) { $('#pu').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { const r = await api('POST', `/bookings/${b.reference}/pickup`, { email, pickup: v }); show(r.booking, email); $('#pum').innerHTML = notice('Pick-up saved.', 'ok'); }
    catch (err) { $('#pum').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Save pick-up'; }
  });
  const c1 = $('#c1');
  if (c1) c1.addEventListener('click', () => {
    $('#cx').innerHTML = `${notice(`Cancel ${b.reference} and get ${egp(b.refund_if_cancelled_now)} back? This cannot be undone.`, '')}<div id="cxm"></div>
      <div class="row"><button class="btn danger" type="button" id="c2">Yes, cancel</button><button class="btn ghost" type="button" id="c3">Keep my booking</button></div>`;
    $('#c3').addEventListener('click', () => show(b, email)); $('#c2').focus();
    $('#c2').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Cancelling';
      try { const r = await api('POST', `/bookings/${b.reference}/cancel`, { email }); show(r.booking, email); }
      catch (err) { $('#cxm').innerHTML = notice(err.message); e.target.disabled = false; e.target.textContent = 'Yes, cancel'; }
    });
  });
}

// ---------- Health questions ----------
const TOPICS = ['Is this program right for my condition?', 'Changing a treatment session', 'Medication and travel', 'Something else'];
async function health() {
  let hours = 24; try { const r = await rules(); hours = r.health_reply_hours || 24; } catch { /* keep 24 */ }
  const s = saved.get() || {};
  view(`<h1>Ask our health team</h1>
  <p class="muted">Only our trained health staff read your question. Most questions are answered within ${hours} hours.</p>
  <div class="two start">
  <form class="card" id="hf" novalidate aria-labelledby="hfh"><h2 id="hfh">Ask a health question</h2>
    <fieldset><legend>Your question</legend>
      <div class="field"><label for="ht">What is it about?</label><select id="ht"><option value="">Choose one</option>${TOPICS.map((x) => `<option>${esc(x)}</option>`).join('')}</select><span class="err" id="ht-e" hidden></span></div>
      <div class="field"><label for="hq">Your question</label><textarea id="hq" rows="5" aria-describedby="hq-h"></textarea><span class="hint" id="hq-h">Please do not attach medical reports. If we need them, the health team will tell you how to share them safely.</span><span class="err" id="hq-e" hidden></span></div></fieldset>
    <fieldset><legend>How we reach you</legend>
      ${field({ id: 'hn', label: 'Your name', attrs: 'autocomplete="name"' })}
      ${field({ id: 'he', label: 'Email', type: 'email', value: s.email || '', attrs: 'autocomplete="email"' })}
      ${field({ id: 'hb', label: 'Booking reference (optional)', value: s.ref || '', hint: 'If you have booked, add the AT- reference so your guide knows to check with the office', attrs: 'autocapitalize="characters"' })}
      <div class="field"><label for="hr">How should we reply?</label><select id="hr"><option value="App and email">Here, with your reference and email</option><option value="Phone call">Phone call</option><option value="WhatsApp">WhatsApp</option></select></div>
      <div id="hpw" hidden>${field({ id: 'hp', label: 'Phone number', type: 'tel', attrs: 'autocomplete="tel"' })}</div></fieldset>
    <fieldset><legend>Your health information</legend>
      <p class="small">It is stored as sensitive data, seen only by trained health staff, and used only to answer you and plan your trip. You can ask us to delete it at any time.</p>
      <label class="check"><input type="checkbox" id="hc"> I agree that AUC Tours stores my health information for this purpose (<a href="#/privacy">privacy notice</a>).</label><span class="err" id="hc-e" hidden></span></fieldset>
    <div id="hm"></div><button class="btn" type="submit">Send to the health team</button></form>
  <form class="card" id="lf" novalidate aria-labelledby="lfh"><h2 id="lfh">Check your answer</h2>
    ${field({ id: 'lr', label: 'Question reference', hint: 'It starts with HQ- and is shown when you send your question', attrs: 'autocapitalize="characters"' })}
    ${field({ id: 'le', label: 'Email you used', type: 'email', value: s.email || '', attrs: 'autocomplete="email"' })}
    <div id="lm"></div><div class="row"><button class="btn ghost" type="submit">Check answer</button></div></form></div>`, 'Health question');
  $('#hr').addEventListener('change', (e) => { $('#hpw').hidden = e.target.value === 'App and email'; });
  $('#hf').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#hm').innerHTML = '';
    const v = { topic: $('#ht').value, question: $('#hq').value.trim(), name: $('#hn').value.trim(), email: $('#he').value.trim(), reply_by: $('#hr').value, phone: $('#hp').value.trim(), consent: $('#hc').checked, reference: $('#hb').value.trim().toUpperCase() };
    const errs = { hb: !v.reference || /^AT-\d+$/.test(v.reference) ? '' : 'A booking reference looks like AT-4201', ht: v.topic ? '' : 'Choose what your question is about', hq: v.question.length >= 10 ? '' : 'Write your question in a sentence or two', hn: v.name ? '' : 'Enter your name',
      he: validEmail(v.email) ? '' : 'Enter an email address like name@example.com', hp: v.reply_by === 'App and email' || /^\+?[\d\s()-]{7,}$/.test(v.phone) ? '' : 'Enter a phone number so we can reach you',
      hc: v.consent ? '' : 'Tick the box so we can store your question' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try {
      const r = await api('POST', '/health-questions', v);
      $('#hf').innerHTML = `<h2 id="hfh">Question sent</h2>${notice(`Your reference is ${r.reference}. Only the health team can read your question.`, 'ok')}
        <p>We reply within ${r.reply_within_hours} hours${v.reply_by === 'App and email' ? '. Check your answer here with your reference and email.' : ` by ${v.reply_by === 'WhatsApp' ? 'WhatsApp' : 'phone'}.`}</p>
        <div class="row"><a class="btn ghost" href="#/">Back to tours</a></div>`;
      $('#lr').value = r.reference; $('#le').value = v.email; $('#hfh').focus?.();
    } catch (err) { $('#hm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send to the health team'; }
  });
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#lm').innerHTML = '';
    const ref = $('#lr').value.trim(), em = $('#le').value.trim();
    setErr('lr', ref ? '' : 'Enter your question reference'); setErr('le', validEmail(em) ? '' : 'Enter the email you used');
    if (!ref || !validEmail(em)) return;
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Checking';
    try {
      const { question: q } = await api('GET', `/health-questions/${encodeURIComponent(ref)}?email=${encodeURIComponent(em)}`);
      $('#lm').innerHTML = `<div class="stack"><p class="small muted">${esc(q.topic || '')}</p><p><b>Your question:</b> ${esc(q.question)}</p>
        ${q.answer ? `<div class="note ok"><b>Answer from the health team</b><br>${esc(q.answer)}</div>` : notice('No answer yet. The health team will reply soon.', '')}</div>`;
    } catch (err) { $('#lm').innerHTML = notice(err.status === 404 ? 'We could not find a question with that reference and email. Check both and try again.' : err.message); }
    btn.disabled = false; btn.textContent = 'Check answer';
  });
}

// ---------- Help: message us and follow a request ----------
const REQ_TOPICS = ['Change my booking', 'Question about a trip', 'Problem during my trip', 'Complaint', 'Something else'];
async function help(ref) {
  let minutes = 15; try { const r = await rules(); minutes = r.reply_minutes || 15; } catch { /* keep 15 */ }
  const s = saved.get() || {}; const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  view(`<h1>Help</h1>
  <p class="muted">Message us about a booking, a trip or anything else. We reply here within ${minutes} minutes during the day, and you get a reference so you can follow it.</p>
  <div class="two start">
  <form class="card" id="rf" novalidate aria-labelledby="rfh"><h2 id="rfh">Message us</h2>
    <fieldset><legend>Your message</legend>
      <div class="field"><label for="rt">What is it about?</label><select id="rt"><option value="">Choose one</option>${REQ_TOPICS.map((x) => `<option ${q.get('topic') === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><span class="err" id="rt-e" hidden></span></div>
      <div class="field"><label for="rm">Your message</label><textarea id="rm" rows="5"></textarea><span class="err" id="rm-e" hidden></span></div></fieldset>
    <fieldset><legend>Who you are</legend>
      ${field({ id: 'rn', label: 'Your name', attrs: 'autocomplete="name"' })}
      ${field({ id: 're', label: 'Email', type: 'email', value: s.email || '', attrs: 'autocomplete="email"' })}
      ${field({ id: 'rb', label: 'Booking reference (optional)', value: q.get('ref') || s.ref || '', hint: 'If your message is about a booking, add its AT- reference', attrs: 'autocapitalize="characters"' })}</fieldset>
    <div id="rmsg"></div><button class="btn" type="submit">Send message</button>
    <p class="small muted">Health questions go to our health team instead: <a href="#/health">ask a health question</a>.</p></form>
  <form class="card" id="ff" novalidate aria-labelledby="ffh"><h2 id="ffh">Follow a request</h2>
    ${field({ id: 'fr', label: 'Request reference', value: ref || s.rq || '', hint: 'It starts with RQ- and is shown when you send a message', attrs: 'autocapitalize="characters"' })}
    ${field({ id: 'fe', label: 'Email you used', type: 'email', value: s.email || '', attrs: 'autocomplete="email"' })}
    <div id="fm"></div><div class="row"><button class="btn ghost" type="submit">Show request</button></div><div id="fres" class="stack"></div></form></div>`, 'Help');
  $('#rf').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#rmsg').innerHTML = '';
    const v = { topic: $('#rt').value, message: $('#rm').value.trim(), name: $('#rn').value.trim(), email: $('#re').value.trim(), booking_reference: $('#rb').value.trim().toUpperCase() };
    const errs = { rt: v.topic ? '' : 'Choose what your message is about', rm: v.message.length >= 5 ? '' : 'Write your message', rn: v.name.length >= 2 ? '' : 'Enter your name',
      re: validEmail(v.email) ? '' : 'Enter an email address like name@example.com', rb: !v.booking_reference || /^AT-\d+$/.test(v.booking_reference) ? '' : 'A booking reference looks like AT-4201' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try {
      const r = await api('POST', '/requests', v);
      saved.set({ ...s, email: v.email, rq: r.reference });
      $('#rf').innerHTML = `<h2 id="rfh">Message sent</h2>${notice(`Your reference is ${r.reference}. We reply within ${r.reply_within_minutes} minutes during the day.`, 'ok')}
        <p>Come back to this page with your reference and email to read our reply and answer it.</p><div class="row"><button class="btn ghost" type="button" id="rfo">Show my request</button></div>`;
      $('#fr').value = r.reference; $('#fe').value = v.email; $('#rfh').focus?.();
      $('#rfo').addEventListener('click', () => $('#ff').requestSubmit());
    } catch (err) { $('#rmsg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send message'; }
  });
  $('#ff').addEventListener('submit', async (e) => { e.preventDefault(); await follow(); });
  if ((ref || s.rq) && s.email) await follow();
}
async function follow() {
  const ref = $('#fr').value.trim().toUpperCase(), em = $('#fe').value.trim(); $('#fm').innerHTML = '';
  setErr('fr', ref ? '' : 'Enter your request reference'); setErr('fe', validEmail(em) ? '' : 'Enter the email you used');
  if (!ref || !validEmail(em)) { $(ref ? '#fe' : '#fr').focus(); return; }
  const btn = $('#ff button[type=submit]'); btn.disabled = true; btn.textContent = 'Finding';
  try { const { request: r } = await api('GET', `/requests/${encodeURIComponent(ref)}?email=${encodeURIComponent(em)}`); showRequest(r, em); }
  catch (err) { $('#fres').innerHTML = ''; $('#fm').innerHTML = notice(err.status === 404 ? 'We could not find a request with that reference and email. Check both and try again.' : err.message); }
  btn.disabled = false; btn.textContent = 'Show request';
}
function showRequest(r, em) {
  const who = r.handled_by === 'Guide' ? `your guide ${r.guide}` : 'our team';
  const state = r.status === 'Closed' ? ['Closed', 'grey'] : r.waiting_on === 'Guest' ? ['Replied, your turn', 'green'] : r.first_response_at ? [`With ${r.handled_by === 'Guide' ? 'your guide' : 'our team'}`, ''] : [`Waiting for ${r.handled_by === 'Guide' ? 'your guide' : 'our reply'}`, ''];
  $('#fres').innerHTML = `<section aria-labelledby="rqh"><div class="row spread"><h3 id="rqh">${esc(r.reference)}: ${esc(r.subject)}</h3><span class="chip ${state[1]}">${state[0]}</span></div>
    ${r.booking ? `<p class="small muted">About booking ${esc(r.booking)}${r.tour ? ', ' + esc(r.tour) + ' on ' + day(r.start_date) : ''}.${r.status !== 'Closed' && r.handled_by === 'Guide' ? ` During your trip ${who} answers first.` : ''}</p>` : ''}
    <ul class="msgs">${r.updates.map((u) => `<li><div class="row spread"><b>${u.from_guest ? 'You' : esc(u.staff || 'AUC Tours')}</b><span class="small muted">${when(u.created_at)}</span></div><p>${esc(u.body)}</p></li>`).join('')}</ul>
    ${r.status === 'Closed' ? `<div id="fam"></div><p class="small muted">This request is closed. <a href="#/help">Send a new message</a> if you need anything else.</p>`
      : `${r.waiting_on === 'Guest' && r.first_response_at ? `<div class="note" id="fq"><b>Is this solved?</b><div class="row"><button class="btn" type="button" id="fsolved">Yes, thanks</button><button class="btn ghost" type="button" id="fnot">Not yet</button></div></div>` : ''}
         <div class="field"><label for="fa">Your answer</label><textarea id="fa" rows="3"></textarea><span class="err" id="fa-e" hidden></span></div><div id="fam"></div>
         <div class="row"><button class="btn ghost" type="button" id="fsend">Send answer</button>${r.first_response_at && !(r.waiting_on === 'Guest') && !r.with_manager ? '<button class="btn ghost" type="button" id="fsolved">This is solved</button>' : ''}</div>`}</section>`;
  const send = $('#fsend');
  if (send) send.addEventListener('click', async () => {
    const m = $('#fa').value.trim(); setErr('fa', m.length >= 2 ? '' : 'Write your answer'); if (m.length < 2) { $('#fa').focus(); return; }
    send.disabled = true; send.textContent = 'Sending';
    try { const x = await api('POST', `/requests/${r.reference}/reply`, { email: em, message: m }); showRequest(x.request, em); $('#fam').innerHTML = notice('Answer sent.', 'ok'); $('#fam').scrollIntoView({ block: 'nearest' }); }
    catch (err) { $('#fam').innerHTML = notice(err.message); send.disabled = false; send.textContent = 'Send answer'; }
  });
  const solved = $('#fsolved');
  if (solved) solved.addEventListener('click', async () => {
    const was = solved.textContent; solved.disabled = true; solved.textContent = 'Closing';
    try { const x = await api('POST', `/requests/${r.reference}/solved`, { email: em }); showRequest(x.request, em); $('#fam').innerHTML = notice('Thank you. This request is now closed.', 'ok'); }
    catch (err) { $('#fam').innerHTML = notice(err.message); solved.disabled = false; solved.textContent = was; }
  });
  const not = $('#fnot');
  if (not) not.addEventListener('click', async () => {
    not.disabled = true; not.textContent = 'Sending';
    try { const x = await api('POST', `/requests/${r.reference}/unsolved`, { email: em, message: $('#fa').value.trim() }); showRequest(x.request, em); $('#fam').innerHTML = notice(r.handled_by === 'Guide' ? 'Our customer care team takes it from here. You do not need to repeat yourself.' : 'Our team will come back to you.', 'ok'); }
    catch (err) { $('#fam').innerHTML = notice(err.message); not.disabled = false; not.textContent = 'Not yet'; }
  });
}

// ---------- Router ----------
// ---------- About pages: contact, booking terms, privacy. Figures come from the live settings. ----------
const CONTACT = { phone: '+20 2 2795 1234', email: 'hello@auctours.example', hours: 'Sunday to Thursday, 9:00 to 18:00 Cairo time' };
async function contact() {
  let r = {}; try { r = await rules(); } catch { /* the page still reads without the figures */ }
  view(`<h1>Contact us</h1><p class="muted">AUC Tours, Cairo, Egypt. Desert safaris and health trips.</p>
  <div class="two start">
  <section class="card" aria-labelledby="c1"><h2 id="c1">Fastest: message us in the app</h2>
    <p>We reply within ${r.reply_minutes || 15} minutes during office hours, and you can follow every request with its reference.</p>
    <div class="row"><a class="btn" href="#/help">Message us</a><a class="btn ghost" href="#/health">Ask a health question</a></div>
    <p class="small muted">Health questions go to our health team and are answered within ${r.health_reply_hours || 24} hours.</p></section>
  <section class="card" aria-labelledby="c2"><h2 id="c2">Phone, WhatsApp and email</h2>
    <p><b>Phone and WhatsApp:</b> <a href="tel:${CONTACT.phone.replace(/\s/g, '')}">${CONTACT.phone}</a></p>
    <p><b>Email:</b> <a href="mailto:${CONTACT.email}">${CONTACT.email}</a></p>
    <p><b>Office hours:</b> ${CONTACT.hours}</p>
    <p class="small muted">On the trip your guide answers first. If the guide cannot reply within ${r.escalate_minutes || 15} minutes, the office takes over.</p></section></div>
  <section class="card" aria-labelledby="c3"><h2 id="c3">Your data</h2><p>To get a copy of your data, or to have it deleted, email us from the address you booked with. We do it within 30 days. See the <a href="#/privacy">privacy notice</a>.</p></section>`, 'Contact');
}
async function terms() {
  let r = {}; try { r = await rules(); } catch { /* fall back to general wording */ }
  const n = (k, d) => r[k] ?? d;
  view(`<h1>Booking terms</h1><p class="muted">The rules that apply to every booking, in plain words. The figures are the ones in force today; the cancellation terms shown when you pay are the ones that apply to your booking.</p>
  <section class="card" aria-labelledby="t1"><h2 id="t1">1. Booking and payment</h2>
    <p>Choosing a date holds your seats for ${n('hold_minutes', 15)} minutes while you pay. Your booking is confirmed only when the card payment goes through; you then get a reference (AT-) and a confirmation message under My trip.</p>
    <p>Prices are per person in Egyptian pounds and include what the tour page lists under "Included".</p></section>
  <section class="card" aria-labelledby="t2"><h2 id="t2">2. Cancelling your booking</h2>
    <p>Cancel from My trip at any time before the trip starts. You get a full refund ${n('full_refund_days', 7)} days or more before pick-up, ${n('partial_refund_percent', 50)}% up to ${n('partial_refund_hours', 48)} hours before pick-up, and no refund after that.</p>
    <p>The terms shown when you paid stay yours even if we change them later. Refunds go back to the card you paid with and reach it within 10 working days.</p></section>
  <section class="card" aria-labelledby="t3"><h2 id="t3">3. If we cancel or move a trip</h2>
    <p>We may cancel a departure for weather or safety, because too few guests have booked (we decide ${n('minimum_check_days', 7)} days before departure), or because no guide is available.</p>
    <p>You then choose in the app: move to another date of the same tour at no extra cost, or take a full refund. If you have not chosen by the deadline we give you, we refund you in full automatically.</p></section>
  <section class="card" aria-labelledby="t4"><h2 id="t4">4. Who can travel</h2>
    <p>Each tour page says who it is not suitable for, for example during pregnancy or with a serious back condition. Health trips start with a doctor's check-in, and the doctor can advise against a session.</p>
    <p>Travellers are responsible for the travel documents and insurance they need.</p></section>
  <section class="card" aria-labelledby="t5"><h2 id="t5">5. Changes on the day</h2>
    <p>Pick-up times and places are confirmed in the pre-trip message the day before departure. If weather or road conditions force a change of route, the guide decides, with your safety first.</p></section>
  <section class="card" aria-labelledby="t6"><h2 id="t6">6. Feedback and reviews</h2>
    <p>After the trip we ask you to score it. If you post a public review on our tour page we show it with the name you give and the date, and we may reply.</p></section>
  <section class="card" aria-labelledby="t7"><h2 id="t7">7. Law</h2><p>These terms are governed by the laws of Egypt. Questions: <a href="#/contact">contact us</a>.</p></section>`, 'Booking terms');
}
async function privacy() {
  view(`<h1>Privacy notice</h1><p class="muted">What we keep about you, why, who sees it and for how long.</p>
  <section class="card" aria-labelledby="p1"><h2 id="p1">What we collect</h2>
    <p>Your name, email, phone number if you give it, the names of the people travelling with you, your hotel or pick-up place, and the messages you send us.</p>
    <p>Card details are handled by the payment provider. We keep only the payment reference, never the card number.</p></section>
  <section class="card" aria-labelledby="p2"><h2 id="p2">Why</h2>
    <p>To run your booking, reach you about your trip, answer your requests and improve the tours. We do not send marketing unless you ask for it.</p></section>
  <section class="card" aria-labelledby="p3"><h2 id="p3">Health information</h2>
    <p>If you ask our health team a question, it is stored only with your consent, encrypted, and seen only by trained health staff. Your guide sees only that you have a note to discuss with the office, never what it says.</p>
    <p>You can withdraw consent and have it deleted at any time: <a href="#/contact">contact us</a>.</p></section>
  <section class="card" aria-labelledby="p4"><h2 id="p4">Who sees what</h2>
    <p>Office staff see bookings and messages. Your guide sees the guest list for the trip, the pick-up place and the phone number you gave. Outside AUC Tours, only the suppliers who run the trip get what they need, for example the camp or hotel gets the names of your party.</p></section>
  <section class="card" aria-labelledby="p5"><h2 id="p5">How long</h2>
    <p>Booking records for 5 years for accounting. Messages and requests for 2 years. Health questions until you withdraw consent, or 2 years after the trip.</p></section>
  <section class="card" aria-labelledby="p6"><h2 id="p6">Your rights</h2>
    <p>Ask for a copy of your data or for it to be deleted, and we do it within 30 days. Email <a href="mailto:${CONTACT.email}">${CONTACT.email}</a> from the address you booked with.</p>
    <p>We follow Egypt's Personal Data Protection Law No. 151 of 2020.</p></section>
  <section class="card" aria-labelledby="p7"><h2 id="p7">This app</h2>
    <p>It keeps your email and booking reference on your own device so My trip opens faster. There are no tracking cookies.</p></section>`, 'Privacy notice');
}

async function route() {
  clearInterval(timer);
  const [, page, a, b] = (location.hash || '#/').split('?')[0].split('/');
  routeHash = location.hash || '#/';
  pageCtrl.abort(); pageCtrl = new AbortController();
  document.querySelectorAll('[data-nav]').forEach((n) => n.removeAttribute('aria-current'));
  const cur = page === 'trip' ? 'trip' : page === 'help' ? 'help' : (!page ? 'explore' : null); if (cur) document.querySelector(`[data-nav="${cur}"]`).setAttribute('aria-current', 'page');
  try {
    if (!page) await explore();
    else if (page === 'tour') await tour(a);
    else if (page === 'book') await checkout(a, b);
    else if (page === 'pay') await pay(a);
    else if (page === 'done') await done(a);
    else if (page === 'trip') await trip();
    else if (page === 'health') await health();
    else if (page === 'help') await help(a || '');
    else if (page === 'contact') await contact();
    else if (page === 'terms') await terms();
    else if (page === 'privacy') await privacy();
    else view(`<div class="card"><h1>Page not found</h1><a class="btn ghost" href="#/">Go to all tours</a></div>`, 'Not found');
  } catch (e) { if (!e.cancelled) fail(e); }
}
addEventListener('hashchange', route);
route();
