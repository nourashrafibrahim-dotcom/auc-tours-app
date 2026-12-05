import { $, esc, egp, day, api, LOGO, notice, field, setErr, validEmail, sentence } from './common.js';

$('#brand').innerHTML = LOGO + '<span><b>AUC</b><span>STAFF</span></span>';
const root = $('#root');
const S = { get: () => JSON.parse(sessionStorage.getItem('auc-staff') || 'null'), set: (v) => v ? sessionStorage.setItem('auc-staff', JSON.stringify(v)) : sessionStorage.removeItem('auc-staff') };
const call = (m, p, b) => api(m, p, b, (S.get() || {}).token);
const isMD = () => (S.get() || {}).staff?.role === 'Managing Director';
const MENU = [['departures', 'Tour management'], ['design', 'Tour design'], ['approvals', 'Approvals'], ['settings', 'Settings']];
const menu = () => (S.get() || {}).staff?.health_access ? [...MENU, ['health', 'Health questions']] : MENU;

function shell(cur, html, title) {
  const me = S.get().staff;
  $('#acct').innerHTML = `<span class="small muted who">${esc(me.full_name)}, ${esc(me.role)}</span><button type="button" class="linkbtn" id="out">Sign out</button>`;
  $('#out').addEventListener('click', async () => { try { await call('POST', '/staff/logout'); } catch { /* already ended */ } S.set(null); location.hash = '#/'; route(); });
  root.innerHTML = `<main class="console"><nav class="side" aria-label="Console">${menu().map(([k, l]) => `<a href="#/${k}" ${k === cur ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav><section id="pane" tabindex="-1">${html}</section></main>`;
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
  const IN_USE = ['hold_minutes', 'minimum_check_days', 'full_refund_days', 'partial_refund_hours', 'partial_refund_percent', 'health_reply_hours'];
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

// ---------- Tour design ----------
const area = ({ id, label, value = '', hint = '', rows = 3, attrs = '' }) => `<div class="field"><label for="${id}">${esc(label)}</label>
  <textarea id="${id}" rows="${rows}" ${hint ? `aria-describedby="${id}-h"` : ''} ${attrs}>${esc(value)}</textarea>
  ${hint ? `<span class="hint" id="${id}-h">${esc(hint)}</span>` : ''}<span class="err" id="${id}-e" hidden></span></div>`;
const choose = ({ id, label, options, value, attrs = '' }) => `<div class="field"><label for="${id}">${esc(label)}</label>
  <select id="${id}" ${attrs}>${options.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="err" id="${id}-e" hidden></span></div>`;

async function designList() {
  shell('design', '<h1>Tour design</h1><p class="loading">Loading tours</p>', 'Tour design');
  const { tours } = await call('GET', '/staff/design');
  const md = isMD();
  pane(`<div class="row spread"><h1>Tour design</h1>${md ? '<a class="btn" href="#/design/new">New tour</a>' : ''}</div>
  <p class="muted">${md ? 'Create tours and change what travellers see. A draft stays hidden until you publish it.' : 'You can see every tour here; only the managing director can change them.'}</p>
  <div class="grid">${tours.map((t) => `<article class="card">
    <div class="row spread"><span class="chip ${t.published ? 'green' : 'grey'}">${t.published ? 'Published' : 'Draft'}</span><span class="small muted">${t.tour_type === 'Health' ? 'Health trip' : 'Desert safari'}</span></div>
    <h2>${esc(t.name)}</h2>
    <div class="facts"><div class="fact"><span>Price</span><b>${egp(t.price_per_person)}</b></div><div class="fact"><span>Length</span><b>${t.duration_days} days</b></div><div class="fact"><span>Group</span><b>${t.min_travellers} to ${t.max_capacity}</b></div></div>
    <p class="small muted">${esc(t.destination)}. ${t.upcoming ? `${t.upcoming} upcoming ${t.upcoming === 1 ? 'departure' : 'departures'}` : 'No upcoming departures'}.</p>
    <div class="row"><a class="btn ghost" href="#/design/${esc(t.code)}" aria-label="${md ? 'Edit' : 'View'} ${esc(t.short_name)}">${md ? 'Edit' : 'View'}</a></div></article>`).join('')}</div>`);
}

const itinRow = (r, i, md) => `<li class="itin" data-row>
  <div class="field"><label for="dl${i}">Day</label><input id="dl${i}" value="${esc(r.day_label)}" ${md ? '' : 'disabled'} placeholder="" aria-describedby="dl${i}-e"><span class="err" id="dl${i}-e" hidden></span></div>
  <div class="field"><label for="dt${i}">Title</label><input id="dt${i}" value="${esc(r.title)}" ${md ? '' : 'disabled'}><span class="err" id="dt${i}-e" hidden></span></div>
  <div class="field"><label for="dd${i}">Details (optional)</label><input id="dd${i}" value="${esc(r.detail)}" ${md ? '' : 'disabled'}></div>
  ${md ? `<button type="button" class="linkbtn" data-del aria-label="Remove itinerary row ${i + 1}">Remove</button>` : ''}</li>`;

async function designEdit(code) {
  const isNew = code === 'new';
  shell('design', '<p class="loading">Loading tour</p>', 'Tour design');
  const md = isMD();
  if (isNew && !md) { location.hash = '#/design'; return; }
  const data = isNew ? { tour: { name: '', short_name: '', tour_type: 'Safari', destination: '', summary: '', duration_days: '', price_per_person: '', max_capacity: '', min_travellers: '', pickup_note: '', pickup_time: '07:00', good_to_know: '', itinerary: [{ day_label: 'Day 1', title: '', detail: '' }], included: [], not_included: [], published: false }, destinations: (await call('GET', '/staff/design')).destinations }
    : await call('GET', '/staff/design/' + encodeURIComponent(code));
  const t = data.tour, dis = md ? '' : 'disabled';
  if (md && !t.itinerary.length) t.itinerary = [{ day_label: 'Day 1', title: '', detail: '' }];
  pane(`<a class="back" href="#/design">‹ All tours</a>
  <div class="row spread"><h1>${isNew ? 'New tour' : esc(t.name)}</h1>${isNew ? '' : `<span class="chip ${t.published ? 'green' : 'grey'}">${t.published ? 'Published' : 'Draft'}</span>`}</div>
  ${md ? '' : notice('Only the managing director can change tours.', '')}
  <form id="tf" class="stack" novalidate>
  <section class="card" aria-labelledby="b1"><h2 id="b1">Basics</h2><div class="two">
    ${field({ id: 'tn', label: 'Tour name', value: t.name, hint: 'As travellers see it, for example "Siwa Oasis, 4 nights"', attrs: dis })}
    ${field({ id: 'ts', label: 'Short name', value: t.short_name, hint: 'Used in lists and messages', attrs: dis })}
    ${choose({ id: 'tt', label: 'Type', options: [['Safari', 'Desert safari'], ['Health', 'Health trip']], value: t.tour_type, attrs: dis })}
    ${field({ id: 'tdst', label: 'Destination', value: t.destination, hint: 'Pick one or type a new one', attrs: `list="dests" ${dis}` })}
  </div><datalist id="dests">${data.destinations.map((d) => `<option value="${esc(d)}">`).join('')}</datalist></section>
  <section class="card" aria-labelledby="b2"><h2 id="b2">Price and group</h2><div class="two">
    ${field({ id: 'tp', label: 'Price per person (EGP)', value: t.price_per_person, attrs: `inputmode="numeric" class="narrow" ${dis}` })}
    ${field({ id: 'tdays', label: 'Length (days)', value: t.duration_days, attrs: `inputmode="numeric" class="narrow" ${dis}` })}
    ${field({ id: 'tmax', label: 'Group size (most travellers)', value: t.max_capacity, attrs: `inputmode="numeric" class="narrow" ${dis}` })}
    ${field({ id: 'tmin', label: 'Minimum travellers to run', value: t.min_travellers, hint: 'Checked before departure (see Settings)', attrs: `inputmode="numeric" class="narrow" ${dis}` })}
  </div>${isNew ? '' : '<p class="small muted">A new price applies to new bookings. Existing bookings keep what they paid.</p>'}</section>
  <section class="card" aria-labelledby="b3"><h2 id="b3">What travellers read</h2>
    ${area({ id: 'tsum', label: 'Summary', value: t.summary, hint: 'One or two sentences on the tour list and tour page', attrs: dis })}
    <div class="two">${field({ id: 'tpn', label: 'Where it starts', value: t.pickup_note, hint: 'For example "Hotel pick-up in Cairo, 7:00"', attrs: dis })}
    ${field({ id: 'tpt', label: 'Pick-up time', type: 'time', value: t.pickup_time, hint: 'Used for the refund clock and pre-trip details', attrs: `class="narrow" ${dis}` })}</div>
    ${area({ id: 'tgk', label: 'Good to know (optional)', value: t.good_to_know, attrs: dis })}</section>
  <section class="card" aria-labelledby="b4"><h2 id="b4">Itinerary</h2><ol class="itins" id="rows">${t.itinerary.map((r, i) => itinRow(r, i, md)).join('')}</ol>
    ${md ? '<div class="row"><button type="button" class="btn ghost" id="addrow">Add a row</button></div>' : ''}</section>
  <section class="card" aria-labelledby="b5"><h2 id="b5">Included and not included</h2><div class="two">
    ${area({ id: 'tin', label: 'Included', value: t.included.join('\n'), hint: 'One item per line', rows: 5, attrs: dis })}
    ${area({ id: 'tex', label: 'Not included', value: t.not_included.join('\n'), hint: 'One item per line', rows: 5, attrs: dis })}</div></section>
  ${md ? `<div class="card savebar"><div id="tm"></div><div class="row"><button class="btn" type="submit">${isNew ? 'Create draft' : 'Save changes'}</button>
    ${isNew ? '' : `<button class="btn ghost" type="button" id="pub" data-on="${t.published ? 'false' : 'true'}">${t.published ? 'Unpublish' : 'Publish'}</button>`}</div>
    <p class="small muted">${isNew ? 'The new tour starts as a draft. Travellers cannot see it until you publish it.' : t.published ? 'Unpublishing hides the tour and its dates from travellers. Existing bookings stay as they are.' : 'Publishing shows the tour to travellers. Add dates in Tour management.'}</p></div>` : ''}
  </form>`);
  if (!md) return;
  const rows = $('#rows');
  const renum = () => rows.querySelectorAll('[data-row]').forEach((li, i) => { li.querySelectorAll('input').forEach((inp) => { const k = inp.id.slice(0, 2); const old = inp.id; inp.id = k + i; const lab = li.querySelector(`label[for="${old}"]`); if (lab) lab.htmlFor = inp.id; const er = li.querySelector('#' + old + '-e'); if (er) er.id = inp.id + '-e'; }); const d = li.querySelector('[data-del]'); if (d) d.setAttribute('aria-label', `Remove itinerary row ${i + 1}`); });
  rows.addEventListener('click', (e) => { if (e.target.matches('[data-del]')) { e.target.closest('li').remove(); renum(); } });
  $('#addrow').addEventListener('click', () => { const n = rows.children.length; rows.insertAdjacentHTML('beforeend', itinRow({ day_label: `Day ${n + 1}`, title: '', detail: '' }, n, true)); renum(); $('#dt' + n).focus(); });
  const read = () => ({
    name: $('#tn').value, short_name: $('#ts').value, tour_type: $('#tt').value, destination: $('#tdst').value,
    price_per_person: $('#tp').value, duration_days: $('#tdays').value, max_capacity: $('#tmax').value, min_travellers: $('#tmin').value,
    summary: $('#tsum').value, pickup_note: $('#tpn').value, pickup_time: $('#tpt').value, good_to_know: $('#tgk').value,
    itinerary: [...rows.querySelectorAll('[data-row]')].map((li) => { const v = li.querySelectorAll('input'); return { day_label: v[0].value, title: v[1].value, detail: v[2].value }; }),
    included: $('#tin').value.split('\n'), not_included: $('#tex').value.split('\n'),
  });
  const check = (v) => {
    const num = (x) => (String(x).trim() === '' ? NaN : Number(x));
    const e = {
      tn: v.name.trim() ? '' : 'Enter the tour name', ts: v.short_name.trim() ? '' : 'Enter a short name', tdst: v.destination.trim() ? '' : 'Enter the destination',
      tp: Number.isFinite(num(v.price_per_person)) && num(v.price_per_person) >= 0 ? '' : 'Enter a price of 0 or more',
      tdays: Number.isInteger(num(v.duration_days)) && num(v.duration_days) >= 1 && num(v.duration_days) <= 60 ? '' : 'Enter 1 to 60 days',
      tmax: Number.isInteger(num(v.max_capacity)) && num(v.max_capacity) >= 1 ? '' : 'Enter at least 1',
      tmin: !Number.isInteger(num(v.min_travellers)) || num(v.min_travellers) < 1 ? 'Enter at least 1' : num(v.min_travellers) > num(v.max_capacity) ? 'Cannot be more than the group size' : '',
    };
    v.itinerary.forEach((r, i) => { const any = r.title.trim() || r.detail.trim(); e['dl' + i] = any && !r.day_label.trim() ? 'Enter the day' : ''; e['dt' + i] = any && !r.title.trim() ? 'Enter a title' : ''; });
    Object.entries(e).forEach(([k, m]) => setErr(k, m));
    const first = Object.keys(e).find((k) => e[k]); if (first) { $('#' + first).focus(); return false; } return true;
  };
  $('#tf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); $('#tm').innerHTML = '';
    const v = read(); if (!check(v)) return;
    const btn = ev.submitter; const label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving';
    try {
      if (isNew) { const r = await call('POST', '/staff/design', v); location.hash = '#/design/' + r.tour.code; return; }
      await call('PUT', '/staff/design/' + encodeURIComponent(code), v); await designEdit(code); $('#tm').innerHTML = notice('Saved.', 'ok');
    } catch (err) { $('#tm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = label; }
  });
  const pub = $('#pub');
  if (pub) pub.addEventListener('click', async () => {
    const on = pub.dataset.on === 'true'; const label = pub.textContent; pub.disabled = true; pub.textContent = on ? 'Publishing' : 'Unpublishing';
    try { await call('POST', `/staff/design/${encodeURIComponent(code)}/publish`, { published: on }); await designEdit(code); $('#tm').innerHTML = notice(on ? 'Published. Travellers can see this tour now.' : 'Unpublished. Travellers no longer see this tour.', 'ok'); }
    catch (err) { $('#tm').innerHTML = notice(err.message); pub.disabled = false; pub.textContent = label; }
  });
}

// ---------- Health questions (health team only) ----------
async function healthQueue() {
  shell('health', '<h1>Health questions</h1><p class="loading">Loading</p>', 'Health questions');
  const { questions: all } = await call('GET', '/staff/health');
  const open = all.filter((q) => !q.answered_at), done = all.filter((q) => q.answered_at);
  const late = (q) => !q.answered_at && new Date(q.due_at) < new Date();
  const card = (q) => `<div class="card soft" id="q-${esc(q.reference)}">
    <div class="row spread"><h3>${esc(q.reference)}: ${esc(q.topic || 'Question')}</h3>${q.answered_at ? `<span class="chip green">Answered</span>` : late(q) ? `<span class="chip red">Reply overdue</span>` : `<span class="chip">Reply by ${when(q.due_at)}</span>`}</div>
    <p class="small muted">${esc(q.asker_name)}, ${esc(q.asker_email)}${q.phone ? ', ' + esc(q.phone) : ''}. Wants a reply by ${esc(q.reply_by.toLowerCase())}. ${q.bookings ? 'Booked: ' + esc(q.bookings) + '.' : 'No confirmed booking yet.'} Asked ${when(q.asked_at)}.</p>
    <p>${esc(q.question)}</p>
    ${q.answered_at ? `<div class="note ok"><b>Answer</b> <span class="small">by ${esc(q.answered_by || 'health team')}, ${when(q.answered_at)}</span><br>${esc(q.answer)}</div>`
      : `<form data-ref="${esc(q.reference)}" novalidate><div class="field"><label for="a-${esc(q.reference)}">Your answer</label><textarea id="a-${esc(q.reference)}" rows="3"></textarea><span class="err" id="a-${esc(q.reference)}-e" hidden></span></div>
         <div data-msg></div><div class="row"><button class="btn" type="submit">Send answer</button></div>
         ${q.reply_by !== 'App and email' ? `<p class="small muted">The guest asked for a ${esc(q.reply_by.toLowerCase())}. Record what you told them here as well.</p>` : ''}</form>`}</div>`;
  pane(`<h1>Health questions</h1><p class="muted">Sensitive data: only the health team sees this page. Answer each question within the reply time set in Settings.</p>
    <section class="card"><h2>Waiting (${open.length})</h2>${open.length ? open.map(card).join('') : '<p class="muted">No open questions.</p>'}</section>
    <section class="card"><h2>Answered</h2>${done.length ? done.map(card).join('') : '<p class="muted">None yet.</p>'}</section>`);
  root.querySelectorAll('form[data-ref]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ta = f.querySelector('textarea'), a = ta.value.trim();
    setErr(ta.id, a.length >= 5 ? '' : 'Write an answer'); if (a.length < 5) { ta.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { await call('POST', `/staff/health/${f.dataset.ref}/answer`, { answer: a }); await healthQueue(); $('#q-' + f.dataset.ref)?.scrollIntoView(); }
    catch (err) { f.querySelector('[data-msg]').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send answer'; }
  }));
}
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });

// ---------- Router ----------
async function route() {
  const s = S.get();
  if (!s) return login();
  const [, page, id] = (location.hash || '#/').split('/');
  try {
    if (page === 'approvals') await approvals();
    else if (page === 'settings') await settings();
    else if (page === 'health') await healthQueue();
    else if (page === 'design' && id) await designEdit(id);
    else if (page === 'design') await designList();
    else if (page === 'departures' && id) await departure(id);
    else { if (page !== 'departures') history.replaceState(null, '', '#/departures'); await departures(); }
  } catch (e) {
    if (e.status === 401) { S.set(null); return login('Your session has ended. Please sign in again.'); }
    const p = $('#pane'); if (p) p.innerHTML = notice(e.message); else root.innerHTML = `<main>${notice(e.message)}</main>`;
  }
}
addEventListener('hashchange', route);
route();
