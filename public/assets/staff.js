import { $, esc, egp, day, api, LOGO, notice, field, setErr, validEmail, sentence } from './common.js';

$('#brand').innerHTML = LOGO + '<span><b>AUC</b><span>STAFF</span></span>';
const root = $('#root');
const S = { get: () => JSON.parse(sessionStorage.getItem('auc-staff') || 'null'), set: (v) => v ? sessionStorage.setItem('auc-staff', JSON.stringify(v)) : sessionStorage.removeItem('auc-staff') };
const call = (m, p, b) => api(m, p, b, (S.get() || {}).token);
const isMD = () => (S.get() || {}).staff?.role === 'Managing Director';
const MENU = [['departures', 'Tour management'], ['approvals', 'Approvals'], ['settings', 'Settings']];

function shell(cur, html, title) {
  const me = S.get().staff;
  $('#acct').innerHTML = `<span class="small muted who">${esc(me.full_name)}, ${esc(me.role)}</span><button type="button" class="linkbtn" id="out">Sign out</button>`;
  $('#out').addEventListener('click', async () => { try { await call('POST', '/staff/logout'); } catch { /* already ended */ } S.set(null); location.hash = '#/'; route(); });
  root.innerHTML = `<main class="console"><nav class="side" aria-label="Console">${MENU.map(([k, l]) => `<a href="#/${k}" ${k === cur ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav><section id="pane" tabindex="-1">${html}</section></main>`;
  document.title = title + ' · AUC Tours staff';
  $('#pane').focus({ preventScroll: true });
}
const pane = (html) => { $('#pane').innerHTML = html; };

// ---------- Sign in ----------
function login(msg) {
  $('#acct').innerHTML = '';
  document.title = 'Staff sign-in · AUC Tours';
  root.innerHTML = `<main><form class="card signin" id="f" novalidate>
    <h1>Staff sign-in</h1><p class="muted">For AUC Tours customer care and management.</p>
    ${msg ? notice(msg) : ''}
    ${field({ id: 'em', label: 'Work email', type: 'email', attrs: 'autocomplete="username"' })}
    ${field({ id: 'pw', label: 'Password', type: 'password', attrs: 'autocomplete="current-password"' })}
    <div id="msg"></div><button class="btn" type="submit">Sign in</button></form></main>`;
  $('#em').focus();
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#em').value.trim(), password = $('#pw').value;
    setErr('em', validEmail(email) ? '' : 'Enter your work email'); setErr('pw', password ? '' : 'Enter your password');
    if (!validEmail(email) || !password) return;
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Signing in';
    try { const r = await api('POST', '/staff/login', { email, password }); S.set({ token: r.token, staff: r.staff }); location.hash = '#/departures'; route(); }
    catch (err) { $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Sign in'; }
  });
}

// ---------- Tour management ----------
const minChip = (m) => !m ? '' : `<span class="chip ${m === 'Minimum met' ? 'green' : m.startsWith('Below') ? 'red' : 'grey'}">${esc(m)}</span>`;
async function departures() {
  shell('departures', '<h1>Tour management</h1><p class="loading">Loading departures</p>', 'Tour management');
  const { departures: d } = await call('GET', '/staff/departures');
  const upcoming = d.filter((x) => x.status !== 'Cancelled' && x.status !== 'Completed');
  const { tours } = await call('GET', '/staff/tours');
  pane(`<div class="row spread"><h1>Tour management</h1><span class="muted">${upcoming.length} departures</span></div>
  <form class="card" id="addf" novalidate aria-labelledby="addh"><h2 id="addh">Add a departure</h2>
    <div class="two">
      <div class="field"><label for="at">Tour</label><select id="at">${tours.map((t) => `<option value="${esc(t.code)}" data-max="${t.max_capacity}">${esc(t.short_name)}</option>`).join('')}</select><span class="err" id="at-e" hidden></span></div>
      ${field({ id: 'ad', label: 'Start date', type: 'date', attrs: `min="${tomorrow()}"` })}
      ${field({ id: 'ac', label: 'Seats', value: tours[0] ? tours[0].max_capacity : '', hint: tours[0] ? `Up to ${tours[0].max_capacity} for this tour` : '', attrs: 'inputmode="numeric" class="narrow"' })}
    </div><div id="addm"></div><div class="row"><button class="btn" type="submit">Add departure</button></div></form>
  <section class="card"><h2>Departures</h2>${upcoming.length ? '' : '<p class="muted">No departures are planned yet.</p>'}<div class="table-wrap" ${upcoming.length ? '' : 'hidden'}><table>
    <thead><tr><th scope="col">Date</th><th scope="col">Tour</th><th scope="col">Seats</th><th scope="col">Minimum</th><th scope="col">Guide</th><th scope="col"><span class="sr">Open</span></th></tr></thead>
    <tbody>${upcoming.map((x) => `<tr><td>${day(x.start_date)}</td><td>${esc(x.tour)}</td><td>${x.booked} of ${x.capacity}</td><td>${minChip(x.minimum)}</td><td>${x.guide ? esc(x.guide) : '<span class="chip">Not assigned</span>'}</td>
      <td><a class="btn ghost" href="#/departures/${x.trip_id}" aria-label="Open ${esc(x.tour)}, ${day(x.start_date)}">Open</a></td></tr>`).join('')}</tbody></table></div></section>`);
  const sel = $('#at'), seats = $('#ac');
  sel.addEventListener('change', () => { const m = sel.selectedOptions[0].dataset.max; seats.value = m; $('#ac-h').textContent = `Up to ${m} for this tour`; });
  $('#addf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const start = $('#ad').value, cap = seats.value.trim(), max = +sel.selectedOptions[0].dataset.max;
    setErr('ad', !start ? 'Pick a start date' : start <= today() ? 'Pick a date after today' : '');
    setErr('ac', !/^\d+$/.test(cap) || +cap < 1 ? 'Enter the number of seats' : +cap > max ? `This tour takes up to ${max}` : '');
    const badf = $('#addf [aria-invalid="true"]'); if (badf) { badf.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Adding';
    try { const r = await call('POST', '/staff/departures', { tour_code: sel.value, start_date: start, capacity: +cap }); location.hash = '#/departures/' + r.departure.trip_id; }
    catch (err) { $('#addm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Add departure'; }
  });
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const tomorrow = () => { const t = new Date(today() + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
function guideCard(d, guides) {
  if (d.start_date <= today() || ['Cancelled', 'Completed'].includes(d.status)) return '';
  const fit = guides.filter((g) => g.covers);
  const why = (g) => g.busy_with ? ` (busy: ${g.busy_with})` : g.day_off ? ' (day off)' : '';
  return `<form class="card" id="gf" novalidate aria-labelledby="gh"><h2 id="gh">Guide</h2>
    <div class="field"><label for="gs">Guide for this departure</label>
    <select id="gs" aria-describedby="gs-h"><option value="">Not assigned</option>${fit.map((g) => `<option value="${g.id}" ${g.id === d.guide_id ? 'selected' : ''} ${(g.busy_with || g.day_off) && g.id !== d.guide_id ? 'disabled' : ''}>${esc(g.full_name + why(g))}</option>`).join('')}</select>
    <span class="hint" id="gs-h">${fit.length ? 'Only guides who cover this destination are listed. Busy guides cannot be picked.' : 'No guide covers this destination yet.'}</span></div>
    <div id="gm"></div><div class="row"><button class="btn ghost" type="submit">Save guide</button></div></form>`;
}
function pretripCard(d, pre) {
  const past = d.start_date < today();
  const auto = new Date(d.start_date + 'T00:00:00Z'); auto.setUTCDate(auto.getUTCDate() - 1);
  const status = !pre.bookings ? 'No confirmed bookings yet.'
    : pre.sent >= pre.bookings ? `Sent to all ${pre.bookings} ${pre.bookings === 1 ? 'booking' : 'bookings'}.`
    : `Sent to ${pre.sent} of ${pre.bookings} bookings. The rest go automatically on ${day(auto.toISOString().slice(0, 10))}.`;
  return `<section class="card" aria-labelledby="preh"><h2 id="preh">Pre-trip details</h2>
    <p class="muted">Guests get the pick-up place and time and their guide's name in My trip the day before departure.</p>
    <p>${status}</p><div id="prem"></div>
    ${pre.bookings && pre.sent < pre.bookings && !past ? '<div class="row"><button class="btn ghost" type="button" id="sendpre">Send now</button></div>' : ''}</section>`;
}
async function departure(id) {
  shell('departures', '<p class="loading">Loading departure</p>', 'Departure');
  const { departure: d, guests, preparation: p, pretrip: pre, guides } = await call('GET', '/staff/departures/' + id);
  const cost = p.reduce((n, x) => n + (x.cost || 0), 0);
  pane(`<a class="back" href="#/departures">‹ All departures</a>
  <div class="row spread"><h1>${esc(d.tour)}, ${day(d.start_date)}</h1><span class="chip ${d.status === 'Confirmed' ? 'green' : 'grey'}">${esc(d.status)}</span></div>
  <div class="facts"><div class="fact"><span>Booked</span><b>${d.booked} of ${d.capacity}</b></div><div class="fact"><span>Seats left</span><b>${d.seats_left}</b></div><div class="fact"><span>Guide</span><b>${esc(d.guide || 'Not assigned')}</b></div><div class="fact"><span>Preparation cost</span><b>${egp(cost)}</b></div></div>
  ${guideCard(d, guides)}
  <section class="card"><h2>Guests</h2>${guests.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Reference</th><th scope="col">Lead</th><th scope="col">Travellers</th><th scope="col">Contact</th><th scope="col">Pick-up</th></tr></thead><tbody>
    ${guests.map((g) => `<tr><td>${esc(g.reference)}</td><td>${esc(g.lead)}</td><td>${g.travellers.map(esc).join('<br>')}</td><td>${esc(g.email)}${g.phone ? '<br>' + esc(g.phone) : ''}</td><td>${esc(g.pickup_location || 'Not given yet')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No confirmed guests yet.</p>'}</section>
  ${pretripCard(d, pre)}
  <section class="card"><h2>Preparation checklist</h2>${p.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Item</th><th scope="col">Supplier</th><th scope="col">Reference</th><th scope="col">Cost</th><th scope="col">Status</th></tr></thead><tbody>
    ${p.map((x) => `<tr><td>${esc(x.item_type)}</td><td>${esc(x.supplier || '')}</td><td>${esc(x.booking_reference || '')}</td><td>${egp(x.cost)}</td><td>${esc(x.status)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing booked with suppliers yet.</p>'}</section>`);
  const gf = $('#gf');
  if (gf) gf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { await call('PUT', `/staff/departures/${id}/guide`, { guide_id: $('#gs').value || null }); await departure(id); $('#gm').innerHTML = notice('Guide saved.', 'ok'); }
    catch (err) { $('#gm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Save guide'; }
  });
  const sb = $('#sendpre');
  if (sb) sb.addEventListener('click', async () => {
    sb.disabled = true; sb.textContent = 'Sending';
    try { await call('POST', `/staff/departures/${id}/pretrip`); await departure(id); $('#preh').focus?.(); }
    catch (err) { $('#prem').innerHTML = notice(err.message); sb.disabled = false; sb.textContent = 'Send now'; }
  });
}

// ---------- Approvals ----------
async function approvals() {
  shell('approvals', '<h1>Approvals</h1><p class="loading">Loading</p>', 'Approvals');
  const { approvals: a } = await call('GET', '/staff/approvals');
  const waiting = a.filter((x) => x.approval_status === 'Waiting');
  pane(`<h1>Approvals</h1><p class="muted">Refund exceptions and remedies need the managing director's sign-off. ${isMD() ? '' : 'You can see them here; only the managing director can decide.'}</p>
  <div id="msg"></div>
  <section class="card"><h2>Waiting (${waiting.length})</h2>${waiting.length ? waiting.map((x) => `<div class="card soft">
    <div class="row spread"><h3>${esc(x.subject)}</h3>${x.amount ? `<b>${egp(x.amount)}</b>` : ''}</div>
    <p class="small muted">${esc(x.type)} for ${esc(x.guest || 'a guest')}${x.reference ? ', booking ' + esc(x.reference) : ''}. Raised by ${esc(x.raised_by || 'staff')}.</p>
    ${isMD() ? `<div class="row"><button class="btn green" data-id="${x.id}" data-d="Approved">Approve</button><button class="btn ghost" data-id="${x.id}" data-d="Declined">Decline</button></div>` : ''}</div>`).join('') : '<p class="muted">Nothing is waiting for a decision.</p>'}</section>
  <section class="card"><h2>Decided</h2>${a.filter((x) => x.approval_status !== 'Waiting').map((x) => `<p><span class="chip ${x.approval_status === 'Approved' ? 'green' : 'grey'}">${esc(x.approval_status)}</span> ${esc(x.subject)}, ${esc(x.guest || '')} <span class="small muted">by ${esc(x.decided_by || '')}</span></p>`).join('') || '<p class="muted">None yet.</p>'}</section>`);
  root.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => {
    const label = b.textContent; b.disabled = true; b.textContent = b.dataset.d === 'Approved' ? 'Approving' : 'Declining';
    try { await call('POST', '/staff/approvals/' + b.dataset.id, { decision: b.dataset.d }); await approvals(); $('#msg').innerHTML = notice(b.dataset.d === 'Approved' ? 'Approved.' : 'Declined.', 'ok'); }
    catch (err) { $('#msg').innerHTML = notice(err.message); b.disabled = false; b.textContent = label; }
  }));
}

// ---------- Settings ----------
async function settings() {
  shell('settings', '<h1>Settings</h1><p class="loading">Loading</p>', 'Settings');
  // Only settings that a feature of this app already uses. Others are added with their feature.
  const IN_USE = ['hold_minutes', 'minimum_check_days', 'full_refund_days', 'partial_refund_hours', 'partial_refund_percent'];
  const all = (await call('GET', '/settings')).settings.filter((s) => IN_USE.includes(s.name));
  const groups = [...new Set(all.map((s) => s.category))];
  const md = isMD();
  pane(`<h1>Settings</h1><p class="muted">${md ? 'Changes apply to new bookings and checks straight away.' : 'Only the managing director can change settings.'}</p>
  ${groups.map((g, gi) => `<form class="card" data-g="${gi}" novalidate><h2>${esc(sentence(g))}</h2><div class="two">
    ${all.filter((s) => s.category === g).map((s) => field({ id: 's-' + s.name, label: s.description + (s.unit ? ` (${s.unit})` : ''), value: s.value, attrs: `inputmode="decimal" class="narrow" data-name="${s.name}" ${md ? '' : 'disabled'}` })).join('')}</div>
    ${md ? `<div data-msg></div><div class="row"><button class="btn" type="submit">Save ${esc(g.toLowerCase())}</button></div>` : ''}</form>`).join('')}`);
  root.querySelectorAll('form[data-g]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = f.querySelector('[data-msg]'); msg.innerHTML = ''; const btn = e.submitter;
    let ok = true;
    for (const i of f.querySelectorAll('input')) {
      const v = Number(i.value);
      const bad = i.value.trim() === '' || !Number.isFinite(v) || v < 0 ? 'Enter a number of 0 or more' : (i.name.endsWith('percent') && v > 100 ? 'A percentage cannot be more than 100' : '');
      setErr(i.id, bad); if (bad) ok = false;
    }
    if (!ok) { f.querySelector('[aria-invalid="true"]').focus(); return; }
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving';
    try { for (const i of f.querySelectorAll('input')) await call('PUT', '/staff/settings/' + i.dataset.name, { value: Number(i.value) }); msg.innerHTML = notice('Saved.', 'ok'); }
    catch (err) { msg.innerHTML = notice(err.message); }
    btn.disabled = false; btn.textContent = label;
  }));
}

// ---------- Router ----------
async function route() {
  const s = S.get();
  if (!s) return login();
  const [, page, id] = (location.hash || '#/').split('/');
  try {
    if (page === 'approvals') await approvals();
    else if (page === 'settings') await settings();
    else if (page === 'departures' && id) await departure(id);
    else { if (page !== 'departures') history.replaceState(null, '', '#/departures'); await departures(); }
  } catch (e) {
    if (e.status === 401) { S.set(null); return login('Your session has ended. Please sign in again.'); }
    const p = $('#pane'); if (p) p.innerHTML = notice(e.message); else root.innerHTML = `<main>${notice(e.message)}</main>`;
  }
}
addEventListener('hashchange', route);
route();
