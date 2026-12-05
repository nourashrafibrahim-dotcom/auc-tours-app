import { $, esc, egp, day, api, LOGO, notice, field, setErr, validEmail, sentence } from './common.js';

$('#brand').innerHTML = LOGO + '<span><b>AUC</b><span>STAFF</span></span>';
const root = $('#root');
const S = { get: () => JSON.parse(sessionStorage.getItem('auc-staff') || 'null'), set: (v) => v ? sessionStorage.setItem('auc-staff', JSON.stringify(v)) : sessionStorage.removeItem('auc-staff') };
const call = (m, p, b) => api(m, p, b, (S.get() || {}).token);
const isMD = () => (S.get() || {}).staff?.role === 'Managing Director';
const MENU = [['queue', 'Service queue'], ['reviews', 'Reviews'], ['departures', 'Tour management'], ['design', 'Tour design'], ['approvals', 'Approvals'], ['settings', 'Settings']];
const menu = () => { const me = (S.get() || {}).staff || {}; const m = me.role === 'Managing Director' ? [['week', 'This week'], ...MENU] : [...MENU]; return me.health_access ? [...m, ['health', 'Health questions']] : m; };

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
const minChip = (m) => !m ? '' : `<span class="chip ${m === 'Minimum met' ? 'green' : m.startsWith('Below') ? 'red' : m.startsWith('Running') ? '' : 'grey'}">${esc(m)}</span>`;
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
    <tbody>${upcoming.map((x) => `<tr><td>${day(x.start_date)}</td><td>${esc(x.tour)}</td><td>${x.booked} of ${x.capacity}</td><td>${x.status === 'Running' ? '<span class="chip">Running</span>' : minChip(x.minimum)}</td><td>${x.guide ? esc(x.guide) : '<span class="chip">Not assigned</span>'}</td>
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
const preview = (d, reason) => `Hi [name], we have had to cancel ${d.tour} on ${longDayOf(d.start_date)} because ${reason || '[reason]'}. Choose a new date or a full refund in My trip by [deadline].`;
const longDayOf = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
function minimumCard(d, alternatives) {
  if (d.end_date < today() || d.status === 'Completed') return '';
  if (d.status === 'Running' || d.start_date <= today()) return `<section class="card" aria-labelledby="mnh"><div class="row spread"><h2 id="mnh">Minimum check</h2>${minChip(d.booked >= d.min_travellers ? 'Minimum met' : 'Running below minimum')}</div>
    <p>${d.booked} booked, ${d.min_travellers} needed. The trip is under way${d.booked < d.min_travellers ? ' below its minimum, as decided' : ''}.</p></section>`;
  const below = d.booked < d.min_travellers;
  const state = d.minimum || (below ? 'Below minimum' : 'Minimum met');
  const text = state === 'Minimum met' ? `${d.booked} booked, ${d.min_travellers} needed. The trip goes ahead.`
    : state === 'Running below minimum' ? `${d.booked} booked, ${d.min_travellers} needed. The managing director decided to run it anyway.`
    : state === 'Waiting for check date' ? `${d.booked} booked, ${d.min_travellers} needed. Checked on ${day(d.check_date)}; if still below, the managing director decides whether to run it or cancel.`
    : `${d.booked} booked, ${d.min_travellers} needed. The check date has passed: run it anyway, or cancel and offer guests a new date or a full refund.`;
  const decide = state === 'Below minimum: decide';
  const next = alternatives.find((a) => a.seats_left > 0);
  return `<section class="card" aria-labelledby="mnh"><div class="row spread"><h2 id="mnh">Minimum check</h2>${minChip(state)}</div><p>${text}</p><div id="mnm"></div>
    <div class="row">${decide && isMD() ? '<button type="button" class="btn" id="runb">Run anyway</button>' : ''}${isMD() ? '<button type="button" class="btn ghost" id="cxo">Cancel or move</button>' : '<span class="small muted">Only the managing director can run a trip below its minimum or cancel it.</span>'}</div>
    ${isMD() ? `<form id="cf" class="stack" hidden novalidate aria-labelledby="cxh"><div id="cxw"><h3 id="cxh">Cancel or move this departure</h3>
      <div class="field"><label for="cxc">Reason</label><select id="cxc">${['Weather or safety warning', 'Too few guests', 'Guide unavailable', 'Other'].map((r) => `<option ${r === 'Too few guests' && below ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      ${area({ id: 'cxr', label: 'What guests are told', rows: 2, hint: 'Finish the sentence "because …", in plain words' })}
      <p class="small muted">Guests are offered ${next ? `the next date with seats (${day(next.start_date)}, ${next.seats_left} left), any other date, ` : 'any other date of this tour, '}or a full refund. Whoever has not chosen by 20:00 the day before departure is refunded in full automatically.</p>
      <p class="small"><b>Preview of the guest message</b><br><span id="cxp" class="muted">${esc(preview(d, ''))}</span></p>
      <div id="cxm"></div><div class="row"><button class="btn danger" type="submit">Cancel departure and tell guests</button><button class="btn ghost" type="button" id="cxk">Keep it running</button></div></div></form>` : ''}</section>`;
}
function cancelledCard(d, choices) {
  const dl = d.choice_deadline ? when(d.choice_deadline) : '';
  return `<section class="card" aria-labelledby="cch"><h2 id="cch">Cancelled ${d.cancelled_at ? when(d.cancelled_at) : ''}${d.cancelled_by ? ' by ' + esc(d.cancelled_by) : ''}</h2>
    <p>${esc(d.reason_code || '')}: guests were told "${esc(d.cancel_reason || '')}". They choose a new date or a full refund by ${dl}; after that, everyone left is refunded in full automatically.</p>
    ${choices.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Travellers</th><th scope="col">Choice</th></tr></thead><tbody>
      ${choices.map((c) => `<tr><td>${esc(c.lead)}<br><span class="small muted">${esc(c.reference)}</span></td><td>${c.num_travellers}</td><td>${c.status === 'Moved' ? `<span class="chip green">Moved to ${day(c.moved_to)}</span>` : c.status === 'Cancelled' ? `<span class="chip grey">Refunded ${egp(c.refund_amount)}</span>` : '<span class="chip">Not chosen yet</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No paid bookings were affected.</p>'}</section>`;
}
function prepCard(p, ready, suppliers, locked) {
  if (locked) return `<section class="card"><h2>Preparation checklist</h2>${p.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Item</th><th scope="col">Supplier</th><th scope="col">Reference</th><th scope="col">Cost</th><th scope="col">Status</th></tr></thead><tbody>
    ${p.map((x) => `<tr><td>${esc(x.item_type)}</td><td>${esc(x.supplier || '')}</td><td>${esc(x.booking_reference || '')}</td><td>${x.cost === null ? '' : egp(x.cost)}</td><td>${esc(x.status)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing was recorded.</p>'}</section>`;
  return `<form class="card" id="pf" novalidate aria-labelledby="pph"><div class="row spread"><h2 id="pph">Preparation checklist</h2><span class="chip ${ready ? 'green' : ''}">${ready ? 'Ready' : 'Not ready yet'}</span></div>
    <p class="muted">Record the supplier, booking reference and cost for each item. The trip is ready when all three are recorded for every item.${suppliers.length ? '' : ' No suppliers are set up for this destination yet.'}</p>
    <div class="table-wrap"><table class="edit"><thead><tr><th scope="col">Item</th><th scope="col">Supplier</th><th scope="col">Reference</th><th scope="col">Cost, EGP</th><th scope="col">Status</th><th scope="col"><span class="sr">Remove</span></th></tr></thead><tbody id="pbody"></tbody></table></div>
    <div id="pm"></div><div class="row"><button class="btn" type="submit">Save checklist</button><button class="btn ghost" type="button" id="padd">Add an item</button></div></form>`;
}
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
  const past = d.start_date <= today();
  const auto = new Date(d.start_date + 'T00:00:00Z'); auto.setUTCDate(auto.getUTCDate() - 1);
  const status = !pre.bookings ? 'No confirmed bookings yet.'
    : pre.sent >= pre.bookings ? `Sent to all ${pre.bookings} ${pre.bookings === 1 ? 'booking' : 'bookings'}.`
    : past ? `Sent to ${pre.sent} of ${pre.bookings} bookings before departure.`
    : `Sent to ${pre.sent} of ${pre.bookings} bookings. The rest go automatically on ${day(auto.toISOString().slice(0, 10))}.`;
  return `<section class="card" aria-labelledby="preh"><h2 id="preh">Pre-trip details</h2>
    <p class="muted">Guests get the pick-up place and time and their guide's name in My trip the day before departure.</p>
    <p>${status}</p><div id="prem"></div>
    ${pre.bookings && pre.sent < pre.bookings && !past ? '<div class="row"><button class="btn ghost" type="button" id="sendpre">Send now</button></div>' : ''}</section>`;
}
function liveCard(d, progress, problems, requests, step_in) {
  if (!progress.running && d.status !== 'Completed') return '';
  const open = requests.filter((r) => r.status !== 'Closed');
  const next = progress.stops.findIndex((s) => !s.done_at);
  return `<section class="card" aria-labelledby="lvh"><div class="row spread"><h2 id="lvh">${d.status === 'Completed' ? 'Trip finished' : `Live, day ${progress.day_number}`}</h2><span class="chip ${progress.done === progress.total ? 'green' : ''}">${progress.done} of ${progress.total} milestones done</span></div>
    ${step_in.length ? `<div class="note" role="status"><b>Where to step in</b><ul class="ticks">${step_in.map((x) => `<li>${esc(x.text)}${x.link ? ` <a href="#/queue/${esc(x.link)}">Open the request</a>` : ''}</li>`).join('')}</ul></div>` : '<p class="note ok" role="status">Nothing needs the office right now.</p>'}
    <div class="two start">
      <div><h3>Milestones</h3><ol class="progress">${progress.stops.map((s, i) => `<li class="${s.done_at ? 'done' : i === next ? 'next' : ''}"><span class="dot" aria-hidden="true">${s.done_at ? '✓' : ''}</span><div><b>${esc(s.title)}</b><span class="small muted">${esc(s.day_label)}${s.done_at ? `, done ${when(s.done_at)}` : ''}${s.note ? `. ${esc(s.note)}` : ''}</span></div></li>`).join('')}</ol></div>
      <div><h3>Problems from the guide</h3>${problems.length ? `<ul class="msgs">${problems.map((p) => `<li><div class="row spread"><span class="small muted">${when(p.reported_at)}, ${esc(p.reported_by || 'guide')}</span>${p.resolved_at ? '<span class="chip green">Handled</span>' : '<span class="chip red">Open</span>'}</div><p>${esc(p.description)}</p>
        ${p.resolved_at ? `<p class="small muted">${esc(p.resolved_by)}: ${esc(p.resolution)}</p>` : `<form class="stack" data-problem="${p.id}" novalidate><div class="field"><label for="pr-${p.id}">What the office did</label><input id="pr-${p.id}" maxlength="400"></div><div class="row"><button class="btn ghost" type="submit">Mark handled</button></div></form>`}</li>`).join('')}</ul>` : '<p class="muted">None reported.</p>'}
      <h3>Requests on this trip</h3>${open.length ? `<ul class="msgs">${open.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b>${stateChip(r)}</div><p class="small">${esc(r.last_message || r.subject)}</p><p class="small muted">${r.owner ? 'With ' + esc(r.owner) : 'No owner yet'} · <a href="#/queue/${esc(r.reference)}">${esc(r.reference)}</a></p></li>`).join('')}</ul>` : '<p class="muted">No open requests.</p>'}</div>
    </div></section>`;
}
async function departure(id) {
  shell('departures', '<p class="loading">Loading departure</p>', 'Departure');
  const { departure: d, guests, preparation: p, ready, suppliers, alternatives, choices, pretrip: pre, guides, progress, problems, requests, step_in } = await call('GET', '/staff/departures/' + id);
  const cost = p.reduce((n, x) => n + (x.cost || 0), 0);
  const cancelled = d.status === 'Cancelled', past = d.end_date < today();
  const chip = cancelled ? 'grey' : d.status === 'Confirmed' ? 'green' : d.status === 'Running' ? '' : 'grey';
  pane(`<a class="back" href="#/departures">‹ All departures</a>
  <div class="row spread"><h1>${esc(d.tour)}, ${day(d.start_date)}</h1><span class="chip ${chip}">${cancelled ? 'Cancelled, guests told' : d.status === 'Completed' ? 'Finished' : esc(d.status)}</span></div>
  <div class="facts"><div class="fact"><span>Booked</span><b>${d.booked} of ${d.capacity}</b></div><div class="fact"><span>Seats left</span><b>${d.seats_left}</b></div><div class="fact"><span>Guide</span><b>${esc(d.guide || 'Not assigned')}</b></div><div class="fact"><span>Preparation cost</span><b>${egp(cost)}</b></div></div>
  ${cancelled ? '' : liveCard(d, progress, problems, requests, step_in)}
  ${cancelled ? cancelledCard(d, choices) : minimumCard(d, alternatives)}
  ${cancelled ? '' : guideCard(d, guides)}
  <section class="card"><h2>Guests</h2>${guests.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Reference</th><th scope="col">Lead</th><th scope="col">Travellers</th><th scope="col">Contact</th><th scope="col">Pick-up</th></tr></thead><tbody>
    ${guests.map((g) => `<tr><td>${esc(g.reference)}</td><td>${esc(g.lead)}</td><td>${g.travellers.map(esc).join('<br>')}</td><td>${esc(g.email)}${g.phone ? '<br>' + esc(g.phone) : ''}</td><td>${esc(g.pickup_location || 'Not given yet')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No confirmed guests yet.</p>'}</section>
  ${cancelled ? '' : pretripCard(d, pre)}
  ${prepCard(p, ready, suppliers, cancelled || past)}`);
  $('#pane').querySelectorAll('form[data-problem]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault(); const inp = f.querySelector('input'); const v = inp.value.trim();
    if (v.length < 2) { inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { await call('POST', `/staff/departures/${id}/problems/${f.dataset.problem}`, { resolution: v }); await departure(id); $('#lvh').focus?.(); }
    catch (err) { f.insertAdjacentHTML('afterend', notice(err.message)); btn.disabled = false; btn.textContent = 'Mark handled'; }
  }));
  const cf = $('#cf');
  if (cf) {
    $('#cxr').addEventListener('input', () => { $('#cxp').textContent = preview(d, $('#cxr').value.trim()); });
    cf.addEventListener('submit', async (e) => {
      e.preventDefault(); const reason = $('#cxr').value.trim();
      setErr('cxr', reason.length >= 5 ? '' : 'Write what guests are told'); if (reason.length < 5) { $('#cxr').focus(); return; }
      if (!cf.dataset.sure) { cf.dataset.sure = '1'; $('#cxm').innerHTML = notice(`Cancel ${d.tour} on ${day(d.start_date)} and tell ${d.booked ? d.booked + ' booked travellers' : 'nobody (no bookings)'}? This cannot be undone.`, ''); e.submitter.textContent = 'Yes, cancel and tell guests'; return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Cancelling';
      try { await call('POST', `/staff/departures/${id}/cancel`, { reason_code: $('#cxc').value, reason }); await departure(id); }
      catch (err) { $('#cxm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Cancel departure and tell guests'; }
    });
    $('#cxk').addEventListener('click', () => { cf.hidden = true; delete cf.dataset.sure; $('#cxm').innerHTML = ''; $('#cxo').hidden = false; $('#cxo').focus(); });
  }
  const cxo = $('#cxo');
  if (cxo) cxo.addEventListener('click', () => { $('#cf').hidden = false; cxo.hidden = true; $('#cxc').focus(); });
  const run = $('#runb');
  if (run) run.addEventListener('click', async () => {
    run.disabled = true; run.textContent = 'Saving';
    try { await call('POST', `/staff/departures/${id}/run`); await departure(id); $('#mnm').innerHTML = notice('Running below the minimum. Guests keep their bookings.', 'ok'); }
    catch (err) { $('#mnm').innerHTML = notice(err.message); run.disabled = false; run.textContent = 'Run anyway'; }
  });
  const pf = $('#pf');
  if (pf) {
    const rowHtml = (x, i) => `<tr data-row>
      <td><label class="sr" for="pt${i}">Item ${i + 1}</label><select id="pt${i}">${['Transport', 'Accommodation', 'Meals', 'Hotel', 'Clinic', 'Camp', 'Other'].map((t) => `<option ${t === x.item_type ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
      <td><label class="sr" for="ps${i}">Supplier ${i + 1}</label><select id="ps${i}"><option value="">Choose</option>${suppliers.map((sp) => `<option value="${sp.id}" ${sp.id === x.supplier_id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}</select></td>
      <td><label class="sr" for="pr${i}">Reference ${i + 1}</label><input id="pr${i}" value="${esc(x.booking_reference || '')}" maxlength="60"></td>
      <td><label class="sr" for="pc${i}">Cost ${i + 1}</label><input id="pc${i}" class="narrow" inputmode="decimal" value="${x.cost ?? ''}"></td>
      <td><label class="sr" for="pz${i}">Status ${i + 1}</label><select id="pz${i}">${['To do', 'Booked', 'Confirmed'].map((t) => `<option ${t === x.status ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
      <td><button type="button" class="linkbtn" data-del aria-label="Remove item ${i + 1}">Remove</button></td></tr>`;
    const body = $('#pbody'); let rows = p.map((x) => ({ ...x }));
    const draw = () => { body.innerHTML = rows.map(rowHtml).join(''); body.querySelectorAll('[data-del]').forEach((b, i) => b.addEventListener('click', () => { read(); rows.splice(i, 1); draw(); })); };
    const read = () => { rows = rows.map((x, i) => ({ ...x, item_type: $('#pt' + i).value, supplier_id: $('#ps' + i).value || null, booking_reference: $('#pr' + i).value.trim(), cost: $('#pc' + i).value.trim(), status: $('#pz' + i).value })); };
    draw();
    $('#padd').addEventListener('click', () => { read(); rows.push({ item_type: 'Other', status: 'To do' }); draw(); $('#pt' + (rows.length - 1)).focus(); });
    pf.addEventListener('submit', async (e) => {
      e.preventDefault(); read(); $('#pm').innerHTML = '';
      const badRow = rows.findIndex((x) => x.cost !== '' && !(Number(x.cost) >= 0)); if (badRow >= 0) { $('#pm').innerHTML = notice(`Item ${badRow + 1}: enter the cost in EGP, numbers only.`); $('#pc' + badRow).focus(); return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
      try { await call('PUT', `/staff/departures/${id}/preparation`, { items: rows }); await departure(id); $('#pm').innerHTML = notice('Checklist saved.', 'ok'); $('#pm').scrollIntoView(); }
      catch (err) { $('#pm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Save checklist'; }
    });
  }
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
    <p class="small muted">${esc(x.type)} for ${esc(x.guest || 'a guest')}${x.booking ? ', booking ' + esc(x.booking) : ''}. Raised by ${esc(x.raised_by || 'staff')}. <a href="#/queue/${esc(x.reference)}">Open the request</a></p>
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
  const IN_USE = ['hold_minutes', 'minimum_check_days', 'full_refund_days', 'partial_refund_hours', 'partial_refund_percent', 'reply_minutes', 'escalate_minutes', 'auto_close_days', 'low_score', 'review_reply_hours', 'health_reply_hours', 'target_reply_minutes', 'target_online_percent', 'target_fill_percent', 'target_score', 'target_reviews_percent'];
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

// ---------- Service queue (processes 5 and 6) ----------
const VIEWS = [['open', 'All open', (r) => r.status !== 'Closed'], ['reply', 'Needs a reply', (r) => r.status !== 'Closed' && r.waiting_on === 'Staff'],
  ['complaints', 'Complaints', (r) => r.status !== 'Closed' && r.type === 'Complaint'], ['trip', 'During a trip', (r) => r.status !== 'Closed' && r.during_trip],
  ['approval', 'With the manager', (r) => r.approval_status === 'Waiting'], ['mine', 'No owner yet', (r) => r.status !== 'Closed' && !r.owner], ['closed', 'Closed', (r) => r.status === 'Closed']];
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
const stateChip = (r) => r.status === 'Closed' ? '<span class="chip grey">Closed</span>' : r.approval_status === 'Waiting' ? '<span class="chip">With the manager</span>'
  : r.overdue ? '<span class="chip red">Reply overdue</span>' : r.needs_first_reply ? '<span class="chip red">New</span>' : r.waiting_on === 'Guest' ? '<span class="chip green">Waiting for guest</span>' : '<span class="chip">Guest replied</span>';
let qview = 'open';
async function queue() {
  shell('queue', '<h1>Service queue</h1><p class="loading">Loading</p>', 'Service queue');
  const { requests: all, topics, channels } = await call('GET', '/staff/queue');
  const rows = all.filter(VIEWS.find((v) => v[0] === qview)[2]);
  pane(`<div class="row spread"><h1>Service queue</h1><button type="button" class="btn ghost" id="logb" aria-expanded="false" aria-controls="logf">Log a call or message</button></div>
  <form class="card" id="logf" novalidate aria-labelledby="logh" hidden><h2 id="logh">Log a call or message</h2><p class="small muted">For guests who phoned, wrote on WhatsApp or emailed. It joins the queue like a message from the app.</p>
    <div class="two">${field({ id: 'ln', label: 'Guest name', attrs: 'autocomplete="off"' })}${field({ id: 'le', label: 'Guest email', type: 'email', attrs: 'autocomplete="off"' })}
      <div class="field"><label for="lc">How they contacted us</label><select id="lc">${channels.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
      <div class="field"><label for="lt">What it is about</label><select id="lt">${topics.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
      ${field({ id: 'lb', label: 'Booking reference (optional)', attrs: 'autocapitalize="characters"' })}
      <div class="field"><label for="lp">Priority</label><select id="lp"><option>Normal</option><option>Low</option><option>High</option><option>Urgent</option></select></div></div>
    <div class="field"><label for="lm">What the guest said</label><textarea id="lm" rows="3"></textarea><span class="err" id="lm-e" hidden></span></div>
    <div id="logm"></div><div class="row"><button class="btn" type="submit">Add to the queue</button></div></form>
  <nav class="views" aria-label="Views">${VIEWS.map(([k, l, f]) => `<a href="#/queue" data-v="${k}" ${k === qview ? 'aria-current="page"' : ''}>${l} <span class="count">${all.filter(f).length}</span></a>`).join('')}</nav>
  <section class="card"><div class="row spread"><h2>${VIEWS.find((v) => v[0] === qview)[1]}</h2><span class="small muted">${qview === 'closed' ? 'Last 30 days, newest first' : 'Oldest waiting first'}</span></div>
    ${rows.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Waiting</th><th scope="col">Request</th><th scope="col">Priority</th><th scope="col">Type</th><th scope="col">Channel</th><th scope="col">Owner</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
    ${(qview === 'closed' ? [...rows].reverse() : rows).map((r) => `<tr><td><b>${esc(r.contact_name)}</b><br><span class="small muted">${r.tour ? esc(r.tour) + ', ' + day(r.start_date) : 'No booking linked'}</span></td><td class="nowrap">${r.status === 'Closed' ? '' : ago(r.last_update_at)}</td>
      <td>${esc(r.subject)}<br>${stateChip(r)}</td><td>${r.priority === 'Normal' ? '' : `<span class="chip ${['High', 'Urgent'].includes(r.priority) ? 'red' : 'grey'}">${esc(r.priority)}</span>`}</td><td>${esc(r.type)}</td><td>${esc(r.channel)}</td><td>${esc(r.owner || '')}</td>
      <td><a class="btn ghost" href="#/queue/${esc(r.reference)}" aria-label="Open ${esc(r.reference)}, ${esc(r.contact_name)}">Open</a></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing here right now.</p>'}</section>`);
  root.querySelectorAll('[data-v]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); qview = a.dataset.v; queue(); }));
  const lb = $('#logb'), lf = $('#logf');
  lb.addEventListener('click', () => { const open = lf.hidden; lf.hidden = !open; lb.setAttribute('aria-expanded', String(open)); if (open) $('#ln').focus(); });
  lf.addEventListener('submit', async (e) => {
    e.preventDefault(); $('#logm').innerHTML = '';
    const v = { name: $('#ln').value.trim(), email: $('#le').value.trim(), channel: $('#lc').value, topic: $('#lt').value, booking_reference: $('#lb').value.trim().toUpperCase(), priority: $('#lp').value, message: $('#lm').value.trim() };
    const errs = { ln: v.name.length >= 2 ? '' : 'Enter the guest\'s name', le: validEmail(v.email) ? '' : 'Enter the guest\'s email', lb: !v.booking_reference || /^AT-\d+$/.test(v.booking_reference) ? '' : 'A booking reference looks like AT-4201', lm: v.message.length >= 5 ? '' : 'Write what the guest said' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m)); const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Adding';
    try { const r = await call('POST', '/staff/queue', v); location.hash = '#/queue/' + r.reference; }
    catch (err) { $('#logm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Add to the queue'; }
  });
}

async function request(ref) {
  shell('queue', `<a class="back" href="#/queue">‹ Service queue</a><p class="loading">Loading</p>`, ref);
  const { request: r } = await call('GET', `/staff/queue/${encodeURIComponent(ref)}`);
  const { staff } = await call('GET', '/staff/queue');
  const me = S.get().staff;
  const closed = r.status === 'Closed';
  pane(`<a class="back" href="#/queue">‹ Service queue</a>
  <div class="row spread"><h1>${esc(r.reference)}: ${esc(r.subject)}</h1>${stateChip(r)}</div>
  <div class="facts"><div class="fact"><span>Guest</span><b>${esc(r.contact_name)}</b><span class="small muted">${esc(r.contact_email)}</span></div>
    <div class="fact"><span>Booking</span><b>${r.booking ? esc(r.booking) : 'None linked'}</b>${r.tour ? `<span class="small muted">${esc(r.tour)}, ${day(r.start_date)}${r.during_trip ? ', running now' : ''}</span>` : ''}</div>
    <div class="fact"><span>Came in by</span><b>${esc(r.channel)}</b><span class="small muted">${when(r.created_at)}</span></div>
    <div class="fact"><span>First reply</span><b>${r.first_response_at ? ago(r.created_at) === '0 min' ? 'Right away' : 'After ' + agoBetween(r.created_at, r.first_response_at) : r.overdue ? 'Overdue' : 'Due ' + when(r.reply_due_at)}</b></div></div>
  <div class="two start">
  <section class="card" aria-labelledby="th"><h2 id="th">Conversation</h2>
    <ul class="msgs">${r.updates.map((u) => `<li class="${u.internal ? 'internal' : ''}"><div class="row spread"><b>${u.from_guest ? esc(r.contact_name) : esc(u.staff || 'AUC Tours')}${u.internal ? ' <span class="chip grey">Internal note</span>' : ''}</b><span class="small muted">${when(u.created_at)}</span></div><p>${esc(u.body)}</p></li>`).join('')}</ul>
    <form id="rf" novalidate>
      <div class="field"><label for="rm">${closed ? 'Internal note' : 'Reply to ' + esc(r.contact_name.split(' ')[0])}</label><textarea id="rm" rows="4"></textarea><span class="err" id="rm-e" hidden></span></div>
      ${closed ? '' : `<p class="small muted">Templates: ${r.templates.map((t) => `<button type="button" class="linkbtn" data-tpl="${esc(t.body)}">${esc(t.name.replace('Reply: ', ''))}</button>`).join(' · ')}</p>
      <label class="check"><input type="checkbox" id="ri"> Internal note, not sent to the guest</label>`}
      <div id="rmm"></div><div class="row"><button class="btn" type="submit">${closed ? 'Add note' : 'Send reply'}</button></div></form></section>
  <div class="stack">
  <form class="card" id="hf" novalidate aria-labelledby="hh"><h2 id="hh">Handling</h2>
    <div class="field"><label for="ho">Owner</label><select id="ho"><option value="">Nobody yet</option>${staff.map((x) => `<option value="${x.id}" ${x.id === r.owner_id ? 'selected' : ''}>${esc(x.full_name)}${x.id === me.id ? ' (me)' : ''}</option>`).join('')}</select></div>
    <div class="field"><label for="hp">Priority</label><select id="hp">${['Low', 'Normal', 'High', 'Urgent'].map((x) => `<option ${x === r.priority ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <p class="small muted">Status: ${closed ? 'closed ' + when(r.closed_at) : r.waiting_on === 'Guest' ? 'replied, waiting for the guest. Closes by itself after the auto-close period in Settings if they do not answer.' : r.approval_status === 'Waiting' ? 'waiting for the managing director in Approvals.' : 'waiting for our reply.'}</p>
    <div id="hm"></div><div class="row"><button class="btn ghost" type="submit">Save handling</button>${closed ? '<button class="btn ghost" type="button" id="reopen">Reopen</button>' : r.approval_status === 'Waiting' ? '' : '<button class="btn ghost" type="button" id="close">Close as solved</button>'}</div></form>
  ${closed || r.approval_status === 'Waiting' ? '' : `<form class="card" id="ef" novalidate aria-labelledby="eh"><h2 id="eh">Ask the manager</h2><p class="small muted">A refund outside the terms or a remedy for the guest needs the managing director's approval. It goes to Approvals and comes back here with the decision.</p>
    <div class="field"><label for="ek">What for</label><select id="ek"><option value="Exception">Refund outside the terms</option><option value="Recovery">A remedy (free transfer, upgrade, voucher)</option></select></div>
    ${field({ id: 'ep', label: 'Proposal', hint: 'One line, as it will read in Approvals' })}
    <div id="eaw">${field({ id: 'ea', label: 'Refund amount (EGP)', attrs: 'inputmode="decimal" class="narrow"' })}</div>
    <div class="field"><label for="er">Why</label><textarea id="er" rows="2"></textarea><span class="err" id="er-e" hidden></span></div>
    <div id="em"></div><div class="row"><button class="btn ghost" type="submit">Send to Approvals</button></div></form>`}
  ${r.other_requests.length ? `<section class="card"><h2>Earlier requests from this guest</h2><ul class="ticks">${r.other_requests.map((o) => `<li><a href="#/queue/${esc(o.reference)}">${esc(o.reference)}</a> ${esc(o.subject)} <span class="small muted">${esc(o.status)}, ${when(o.created_at)}</span></li>`).join('')}</ul></section>` : ''}
  </div></div>`);
  root.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', () => { $('#rm').value = b.dataset.tpl; $('#rm').focus(); }));
  $('#rf').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('#rm').value.trim(); setErr('rm', m.length >= 2 ? '' : 'Write the message'); if (m.length < 2) { $('#rm').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { await call('POST', `/staff/queue/${r.reference}/reply`, { message: m, internal: closed || $('#ri').checked }); await request(ref); $('#th').scrollIntoView(); }
    catch (err) { $('#rmm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = closed ? 'Add note' : 'Send reply'; }
  });
  $('#hf').addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try {
      if ($('#ho').value !== (r.owner_id || '')) await call('POST', `/staff/queue/${r.reference}/assign`, { staff_id: $('#ho').value || null });
      if ($('#hp').value !== r.priority) await call('POST', `/staff/queue/${r.reference}/status`, { priority: $('#hp').value });
      await request(ref); $('#hm').innerHTML = notice('Saved.', 'ok');
    } catch (err) { $('#hm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Save handling'; }
  });
  const cl = $('#close');
  if (cl) cl.addEventListener('click', async () => {
    cl.disabled = true; cl.textContent = 'Closing';
    try { await call('POST', `/staff/queue/${r.reference}/status`, { status: 'Closed' }); await request(ref); $('#hm').innerHTML = notice('Closed.', 'ok'); }
    catch (err) { $('#hm').innerHTML = notice(err.message); cl.disabled = false; cl.textContent = 'Close as solved'; }
  });
  const ro = $('#reopen');
  if (ro) ro.addEventListener('click', async () => {
    ro.disabled = true; ro.textContent = 'Reopening';
    try { await call('POST', `/staff/queue/${r.reference}/status`, { status: 'Open' }); await request(ref); $('#hm').innerHTML = notice('Reopened.', 'ok'); }
    catch (err) { $('#hm').innerHTML = notice(err.message); ro.disabled = false; ro.textContent = 'Reopen'; }
  });
  const ef = $('#ef');
  if (ef) {
    $('#ek').addEventListener('change', () => { $('#eaw').hidden = $('#ek').value !== 'Exception'; });
    ef.addEventListener('submit', async (e) => {
      e.preventDefault(); $('#em').innerHTML = '';
      const v = { kind: $('#ek').value, proposal: $('#ep').value.trim(), amount: $('#ea').value.trim(), reason: $('#er').value.trim() };
      const errs = { ep: v.proposal.length >= 3 ? '' : 'Write the proposal', ea: v.kind !== 'Exception' || +v.amount > 0 ? '' : 'Enter the refund amount', er: v.reason.length >= 5 ? '' : 'Say why the manager should approve it' };
      Object.entries(errs).forEach(([k, m]) => setErr(k, m)); const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
      try { await call('POST', `/staff/queue/${r.reference}/escalate`, { ...v, amount: +v.amount }); await request(ref); $('#hm').innerHTML = notice('Sent to Approvals.', 'ok'); }
      catch (err) { $('#em').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send to Approvals'; }
    });
  }
}
const agoBetween = (a, b) => { const m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

// ---------- Reviews (process 6): the managing director answers public reviews ----------
const starsOf = (n) => `<span class="stars" aria-label="${n} out of 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
async function reviews() {
  shell('reviews', '<h1>Reviews</h1><p class="loading">Loading</p>', 'Reviews');
  const { reviews: all } = await call('GET', '/staff/reviews');
  const open = all.filter((v) => !v.replied_at), done = all.filter((v) => v.replied_at);
  const card = (v) => `<div class="card soft" id="v-${v.id}">
    <div class="row spread"><h3>${esc(v.author_name)} ${starsOf(v.rating)}</h3>${v.replied_at ? `<span class="chip ${v.in_time ? 'green' : 'grey'}">${v.in_time ? 'Answered in time' : 'Answered late'}</span>` : v.overdue ? '<span class="chip red">Reply overdue</span>' : `<span class="chip">Reply by ${when(v.due_at)}</span>`}</div>
    <p class="small muted">${esc(v.tour || 'Tour')}${v.start_date ? ', ' + day(v.start_date) : ''}${v.booking ? ', booking ' + esc(v.booking) : ''}. Posted ${when(v.posted_at)}.${v.score ? ` Private score ${v.score} of 5.` : ''}${v.request_reference ? ` <a href="#/queue/${esc(v.request_reference)}">Recovery case ${esc(v.request_reference)}</a>.` : ''}</p>
    <p>${esc(v.review_text)}</p>
    ${v.replied_at ? `<div class="note ok"><b>Public reply</b> <span class="small">by ${esc(v.replied_by || '')}, ${when(v.replied_at)}</span><br>${esc(v.reply_text)}</div>`
      : isMD() ? `<form data-id="${v.id}" novalidate><div class="field"><label for="r-${v.id}">Public reply</label><textarea id="r-${v.id}" rows="3"></textarea><span class="err" id="r-${v.id}-e" hidden></span></div>
         <div data-msg></div><div class="row"><button class="btn" type="submit">Post reply</button></div><p class="small muted">Posting puts the reply on the tour page for every visitor.</p></form>`
      : '<p class="small muted">Only the managing director posts public replies.</p>'}</div>`;
  pane(`<h1>Reviews</h1><p class="muted">Every public review from the tour pages, the ones that need an answer first. The reply time is set in Settings.</p>
    <section class="card"><h2>Needs an answer (${open.length})</h2>${open.length ? open.map(card).join('') : '<p class="muted">All caught up. New reviews show here as they come in.</p>'}</section>
    <section class="card"><h2>Answered</h2>${done.length ? done.map(card).join('') : '<p class="muted">None yet.</p>'}</section>`);
  root.querySelectorAll('form[data-id]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ta = f.querySelector('textarea'), t = ta.value.trim();
    setErr(ta.id, t.length >= 5 ? '' : 'Write the reply'); if (t.length < 5) { ta.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Posting';
    try { await call('POST', `/staff/reviews/${f.dataset.id}/reply`, { reply: t }); await reviews(); $('#v-' + f.dataset.id)?.scrollIntoView(); }
    catch (err) { f.querySelector('[data-msg]').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Post reply'; }
  }));
}

// ---------- Weekly summary (process 7, managing director) ----------
async function week(from) {
  shell('week', '<h1>This week</h1><p class="loading">Working it out</p>', 'This week');
  const d = await call('GET', '/staff/summary' + (from ? '?week=' + from : ''));
  const prev = shift(d.week.from, -7), nxt = shift(d.week.from, 7);
  const val = (m) => m.value === null ? 'None yet' : m.unit === '%' ? m.value + '%' : m.unit === 'min' ? m.value + ' min' : m.value + ' of 5';
  const tgt = (m) => `Target: ${m.unit === '%' ? m.target + '% or more' : m.unit === 'min' ? m.target + ' min or less' : m.target + ' or more'}. ${m.detail}.`;
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const totals = d.trips.reduce((a, t) => ({ revenue: a.revenue + t.revenue, cost: a.cost + t.cost, profit: a.profit + t.profit }), { revenue: 0, cost: 0, profit: 0 });
  const peak = d.service.hours.reduce((a, h) => (!a || h.n > a.n ? h : a), null);
  pane(`<div class="row spread"><h1>${d.week.is_current ? 'This week' : 'Week'}, ${day(d.week.from)} to ${day(d.week.to)}</h1>
    <nav class="row" aria-label="Week"><a class="btn ghost" href="#/week/${prev}">‹ Earlier week</a>${d.week.is_current ? '' : `<a class="btn ghost" href="#/week/${nxt}">Later week ›</a>`}<button type="button" class="btn ghost" id="print">Print or save as PDF</button></nav></div>
  <p class="muted">Worked out from bookings, trip costs, scores, reviews and requests as they stand now.</p>
  <section class="card" aria-labelledby="m1"><div class="row spread"><h2 id="m1">1. Measures against targets</h2><a href="#/settings">Targets are set in Settings</a></div>
    <ul class="kpis">${d.measures.map((m) => `<li class="kpi"><span class="small muted">${esc(m.label)}</span><b>${val(m)}</b><span class="small">${tgt(m)}</span>${m.on_target === null ? '' : `<span class="chip ${m.on_target ? 'green' : 'red'}">${m.on_target ? 'On target' : 'Off target'}</span>`}</li>`).join('')}</ul></section>
  <section class="card" aria-labelledby="m2"><div class="row spread"><h2 id="m2">2. Trips this week and next: bookings and profit</h2><a href="#/departures">Open Tour management</a></div>
    <p class="small muted">Profit is the money taken minus the trip costs recorded in each trip's preparation checklist. It stays an estimate until the trip has run.</p>
    ${d.trips.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Trip</th><th scope="col">Booked against minimum</th><th scope="col" class="num">Money taken</th><th scope="col" class="num">Costs recorded</th><th scope="col" class="num">Profit</th></tr></thead><tbody>
      ${d.trips.map((t) => `<tr><td><b>${esc(t.tour)}</b><br><span class="small muted">${day(t.start_date)}, ${esc(t.status)}</span></td><td>${t.booked} of ${t.min_travellers} needed <span class="chip ${t.meets_minimum ? 'green' : 'red'}">${t.meets_minimum ? 'Minimum met' : 'Below minimum'}</span></td><td class="num">${egp(t.revenue)}</td><td class="num">${egp(t.cost)}</td><td class="num"><b>${egp(t.profit)}</b></td></tr>`).join('')}
      <tr class="total"><td colspan="2"><b>All these trips</b></td><td class="num"><b>${egp(totals.revenue)}</b></td><td class="num"><b>${egp(totals.cost)}</b></td><td class="num"><b>${egp(totals.profit)}</b></td></tr></tbody></table></div>` : '<p class="muted">No trips run or start in these two weeks.</p>'}</section>
  <section class="card" aria-labelledby="m3"><div class="row spread"><h2 id="m3">3. Scores and reviews per tour</h2><a href="#/reviews">Open Reviews</a></div>
    <p class="small muted">Public reviews and the in-app trip score, averaged per tour, all time.</p>
    <ul class="kpis">${d.per_tour.map((t) => `<li class="kpi"><span class="small muted">${esc(t.tour)}</span><b>${t.score === null ? 'No scores yet' : t.score + ' of 5'}</b><span class="small">${t.scores} score${t.scores === 1 ? '' : 's'}, ${t.reviews} public review${t.reviews === 1 ? '' : 's'}${t.rating === null ? '' : ' at ' + t.rating + ' of 5'}</span></li>`).join('')}</ul></section>
  <section class="card" aria-labelledby="m4"><div class="row spread"><h2 id="m4">4. Customer service</h2><a href="#/queue">See requests</a></div>
    ${d.service.contacts ? `<div class="two start"><div><h3>How people contacted us</h3><ul class="ticks">${d.service.channels.map((c) => `<li>${esc(c.channel)}: <b>${num(c.n)}</b></li>`).join('')}</ul>
      <h3>Most common reasons</h3><ul class="ticks">${d.service.reasons.map((x) => `<li>${esc(x.reason)}: <b>${num(x.n)}</b></li>`).join('')}</ul></div>
      <div><h3>When people contact us</h3><p class="small muted">Messages per two hours, all channels, Cairo time.${peak ? ` Busiest: ${peak.from_hour}:00 to ${peak.from_hour + 2}:00.` : ''}</p>
      <ul class="bars">${d.service.hours.map((h) => `<li><span>${String(h.from_hour).padStart(2, '0')}:00</span><span class="bar" style="width:${Math.round(100 * h.n / peak.n)}%"></span><b>${h.n}</b></li>`).join('')}</ul></div></div>` : '<p class="muted">No contacts this week.</p>'}
    <p class="small muted">${d.waiting.reviews} review${d.waiting.reviews === 1 ? '' : 's'} waiting for an answer, ${d.waiting.approvals} approval${d.waiting.approvals === 1 ? '' : 's'} waiting for you.</p></section>`);
  $('#print').addEventListener('click', () => window.print());
}
const shift = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ---------- Router ----------
async function route() {
  const s = S.get();
  if (!s) return login();
  const [, page, id] = (location.hash || '#/').split('/');
  try {
    if (page === 'week') await week(id);
    else if (page === 'queue' && id) await request(id);
    else if (page === 'queue') await queue();
    else if (page === 'reviews') await reviews();
    else if (page === 'approvals') await approvals();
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
