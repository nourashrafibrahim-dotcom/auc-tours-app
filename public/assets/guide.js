// Guide app: today's trip on the guide's phone. Milestones, guests and pick-up order, requests during the trip, problems for the office.
import { $, esc, day, api, LOGO, notice, field, setErr, validEmail } from './common.js';

$('#brand').innerHTML = LOGO + '<span><b>AUC</b><span>GUIDE</span></span>';
const app = $('#app');
const S = { get: () => JSON.parse(localStorage.getItem('auc-guide') || 'null'), set: (v) => v ? localStorage.setItem('auc-guide', JSON.stringify(v)) : localStorage.removeItem('auc-guide') };
const call = (m, p, b) => api(m, p, b, (S.get() || {}).token);
const when = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
let routeHash = '';
const stale = () => (location.hash || '#/') !== routeHash;
const view = (html, title) => { if (stale()) return; app.innerHTML = html; document.title = title + ' · AUC Tours guide'; app.focus({ preventScroll: true }); window.scrollTo(0, 0); };

// ---------- Offline: updates that fail for lack of signal wait in the phone and are sent when it is back ----------
const Q = { get: () => JSON.parse(localStorage.getItem('auc-guide-queue') || '[]'), set: (v) => localStorage.setItem('auc-guide-queue', JSON.stringify(v)) };
let sending = false;
function netBar() {
  const n = Q.get().length, el = $('#net');
  el.hidden = n === 0 && navigator.onLine;
  el.textContent = n ? `No signal. ${n} update${n === 1 ? '' : 's'} saved, ${n === 1 ? 'it sends' : 'they send'} when you are back online.` : 'No signal. Updates you make now are saved and sent when you are back online.';
}
async function flush() {
  if (sending) return; sending = true;
  try {
    let q = Q.get();
    while (q.length) {
      try { await call(q[0].m, q[0].p, q[0].b); } catch (e) { if (e.status === 0) break; /* refused by the server: drop it */ }
      q = q.slice(1); Q.set(q); netBar();
    }
  } finally { sending = false; }
  if (!Q.get().length && S.get() && location.hash.length < 3) route();
}
// Sends now; if there is no connection, keeps it for later and reports success to the caller.
async function send(m, p, b) {
  try { return await call(m, p, b); }
  catch (e) { if (e.status !== 0) throw e; Q.set([...Q.get(), { m, p, b }]); netBar(); return { queued: true }; }
}
addEventListener('online', () => { netBar(); flush(); }); addEventListener('offline', netBar);
setInterval(() => { if (Q.get().length) flush(); }, 30000);

// ---------- Sign in ----------
function login(msg) {
  $('#acct').innerHTML = '';
  view(`<form class="card signin" id="f" novalidate>
    <h1>Guide sign-in</h1><p class="muted">For AUC Tours guides. The office gives you your password.</p>
    ${msg ? notice(msg) : ''}
    ${field({ id: 'em', label: 'Work email', type: 'email', attrs: 'autocomplete="username"' })}
    ${field({ id: 'pw', label: 'Password', type: 'password', attrs: 'autocomplete="current-password"' })}
    <div id="msg"></div><button class="btn" type="submit">Sign in</button></form>`, 'Guide sign-in');
  $('#em').focus();
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#em').value.trim(), password = $('#pw').value;
    setErr('em', validEmail(email) ? '' : 'Enter your work email'); setErr('pw', password ? '' : 'Enter your password');
    if (!validEmail(email) || !password) return;
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Signing in';
    try {
      const r = await api('POST', '/staff/login', { email, password });
      if (r.staff.role !== 'Guide') { await api('POST', '/staff/logout', null, r.token); throw new Error('This app is for guides. Office staff use the staff console.'); }
      S.set({ token: r.token, staff: r.staff }); location.hash = '#/'; route();
    } catch (err) { $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Sign in'; }
  });
}
function account() {
  const me = S.get().staff;
  $('#acct').innerHTML = `<span class="small muted who">${esc(me.full_name)}</span><button type="button" class="linkbtn" id="out">Sign out</button>`;
  $('#out').addEventListener('click', async () => { try { await call('POST', '/staff/logout'); } catch { /* already ended */ } S.set(null); location.hash = '#/'; route(); });
}

// ---------- Today ----------
let T = null; // last loaded today payload
async function today() {
  account();
  view('<p class="loading">Loading your trip</p>', 'Today');
  T = await call('GET', '/guide/today');
  const t = T.trip;
  if (!t) { view(`<h1>Today</h1><section class="card"><h2>No trip assigned</h2><p class="muted">When the office assigns you a departure it appears here with its guests and milestones.</p></section>`, 'Today'); return; }
  const pick = t.pickup_time ? String(t.pickup_time).slice(0, 5) : null;
  const guestsN = T.guests.reduce((n, g) => n + g.num_travellers, 0);
  const open = T.requests.filter((r) => r.waiting_on === 'Staff');
  view(`<div class="row spread"><h1>${t.running ? `Day ${t.day_number} of ${t.days}` : 'Next trip'}</h1><span class="chip ${t.status === 'Completed' ? 'green' : t.running ? '' : 'grey'}">${esc(t.status === 'Completed' ? 'Finished' : t.running ? 'Running' : day(t.start_date))}</span></div>
  <section class="card" aria-labelledby="th"><h2 id="th">${esc(t.tour_name)}</h2>
    <div class="facts"><div class="fact"><span>Dates</span><b>${day(t.start_date)} to ${day(t.end_date)}</b></div><div class="fact"><span>Guests</span><b>${guestsN}</b></div>${pick ? `<div class="fact"><span>First pick-up</span><b>${esc(pick)}</b></div>` : ''}</div>
    ${t.running ? '' : `<p class="muted">Milestones and guest requests open on the first day of the trip.</p>`}</section>
  ${t.running ? `<section class="card" aria-labelledby="rh"><div class="row spread"><h2 id="rh">Requests</h2><span class="chip ${open.length ? 'red' : 'green'}">${open.length ? `${open.length} need${open.length === 1 ? 's' : ''} you` : 'None waiting'}</span></div>
    ${T.requests.length ? `<ul class="msgs">${T.requests.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b><span class="small muted">${r.waiting_on === 'Staff' ? `${r.minutes_left} min left` : 'Replied, waiting for the guest'}</span></div>
      <p>${esc(r.last_message || r.subject)}</p><div class="row"><a class="btn ghost" href="#/request/${esc(r.reference)}">${r.waiting_on === 'Staff' ? 'Answer' : 'Open'}</a>${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted">Guests on this trip message you first. A request you do not answer within ' + T.escalate_minutes + ' minutes moves to the office.</p>'}</section>` : ''}
  <section class="card" aria-labelledby="mh"><div class="row spread"><h2 id="mh">Milestones</h2><span class="chip ${T.done === T.stops.length && T.stops.length ? 'green' : ''}">${T.done} of ${T.stops.length} done</span></div>
    <p class="muted">${t.running ? 'Tick each stop when it is done. Guests and the office see it straight away.' : 'The plan for this trip.'}</p>
    <ul class="ticklist" id="ml">${T.stops.map((s) => `<li><label class="check"><input type="checkbox" data-stop="${s.id}" ${s.done_at ? 'checked' : ''} ${t.running || t.status === 'Completed' ? '' : 'disabled'} aria-describedby="sd-${s.id}">
      <span><b>${esc(s.title)}</b><span class="small muted" id="sd-${s.id}">${esc(s.day_label)}${s.detail ? ', ' + esc(s.detail) : ''}${s.done_at ? `. Done ${when(s.done_at)}` : ''}</span></span></label></li>`).join('')}</ul><div id="mm"></div></section>
  ${t.running ? `<form class="card" id="pf" novalidate aria-labelledby="ph"><h2 id="ph">Report a problem</h2><p class="muted">Something gone wrong on the road? The office sees it on the trip straight away and calls you if needed.</p>
    <div class="field"><label for="pd">What happened?</label><textarea id="pd" rows="3"></textarea><span class="err" id="pd-e" hidden></span></div>
    <div id="pm"></div><div class="row"><button class="btn" type="submit">Send to the office</button></div>
    ${T.problems.length ? `<h3>Sent</h3><ul class="msgs">${T.problems.map((p) => `<li><div class="row spread"><span class="small muted">${when(p.reported_at)}</span>${p.resolved_at ? '<span class="chip green">Handled</span>' : '<span class="chip">With the office</span>'}</div><p>${esc(p.description)}</p>${p.resolution ? `<p class="small muted">Office: ${esc(p.resolution)}</p>` : ''}</li>`).join('')}</ul>` : ''}</form>` : ''}
  <section class="card" aria-labelledby="gh"><h2 id="gh">Guests and pick-up</h2>
    ${T.guests.length ? `<ul class="msgs">${T.guests.map((g) => `<li><div class="row spread"><b>${esc(g.lead)}${g.num_travellers > 1 ? ` +${g.num_travellers - 1}` : ''}</b>${g.phone ? `<a class="small" href="tel:${esc(g.phone.replace(/\\s/g, ''))}">${esc(g.phone)}</a>` : ''}</div>
      <p class="small">${esc(g.pickup_location || 'Pick-up not given yet')}${g.travellers.length > 1 ? `<br><span class="muted">${g.travellers.map(esc).join(', ')}</span>` : ''}</p>${g.guest_notes ? `<p class="small note">${esc(g.guest_notes)}</p>` : ''}
      ${g.health_note ? '<span class="chip">Health note, ask the office</span>' : ''}</li>`).join('')}</ul>
      <p class="small muted">Health details stay with trained office staff. You only see that a guest has a note.</p>` : '<p class="muted">No confirmed guests yet.</p>'}</section>`, 'Today');
  app.querySelectorAll('#ml input').forEach((cb) => cb.addEventListener('change', async () => {
    cb.disabled = true;
    try {
      const r = await send('POST', '/guide/milestones', { trip_id: t.trip_id, stop_id: cb.dataset.stop, done: cb.checked });
      $('#mm').innerHTML = r.queued ? notice('Saved on your phone. It sends when you are back online.', '') : '';
      if (!r.queued) { T.stops = r.stops; T.done = r.done; T.trip.status = r.trip_status; await today(); $('#mh').focus?.(); return; }
    } catch (err) { cb.checked = !cb.checked; $('#mm').innerHTML = notice(err.message); }
    cb.disabled = false;
  }));
  const pf = $('#pf');
  if (pf) pf.addEventListener('submit', async (e) => {
    e.preventDefault(); const what = $('#pd').value.trim();
    setErr('pd', what.length >= 5 ? '' : 'Say what happened'); if (what.length < 5) { $('#pd').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { const r = await send('POST', '/guide/problems', { trip_id: t.trip_id, description: what }); if (r.queued) { $('#pm').innerHTML = notice('Saved on your phone. It sends when you are back online.', ''); $('#pd').value = ''; btn.disabled = false; btn.textContent = 'Send to the office'; } else { await today(); $('#pm').innerHTML = notice('Sent. The office sees it on the trip now.', 'ok'); $('#ph').focus?.(); } }
    catch (err) { $('#pm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send to the office'; }
  });
}

// ---------- One request ----------
const QUICK = ['On my way, {n} minutes', 'I will call you now', 'The jeep is at the hotel entrance'];
async function request(ref) {
  account();
  view('<p class="loading">Loading request</p>', ref);
  let r; try { ({ request: r } = await call('GET', '/guide/requests/' + encodeURIComponent(ref))); }
  catch (err) { view(`<a class="back" href="#/">‹ Today</a><div class="card">${notice(err.status === 404 ? 'This request is no longer with you. The office has it.' : err.message)}</div>`, ref); return; }
  const mine = r.waiting_on === 'Staff';
  view(`<a class="back" href="#/">‹ Today</a>
  <div class="row spread"><h1>${esc(r.contact_name)}</h1>${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : `<span class="chip ${mine ? '' : 'green'}">${mine ? 'Needs your reply' : 'Waiting for the guest'}</span>`}</div>
  <p class="muted">${esc(r.subject)}${r.pickup_location ? ' · ' + esc(r.pickup_location) : ''}${r.phone ? ` · <a href="tel:${esc(r.phone.replace(/\\s/g, ''))}">Call ${esc(r.contact_name.split(' ')[0])}</a>` : ''}</p>
  <section class="card"><ul class="msgs">${r.updates.map((u) => `<li><div class="row spread"><b>${u.from_guest ? esc(r.contact_name.split(' ')[0]) : u.automatic ? 'AUC Tours, automatic reply' : 'You'}</b><span class="small muted">${when(u.created_at)}</span></div><p>${esc(u.body)}</p></li>`).join('')}</ul></section>
  <form class="card" id="rf" novalidate aria-labelledby="rfh"><h2 id="rfh">Reply</h2>
    ${mine ? `<p class="small muted">If it is not solved in ${T ? T.escalate_minutes : 15} minutes, it moves to the office automatically.</p>` : ''}
    <div class="row" id="quick">${QUICK.map((q) => `<button type="button" class="btn ghost small" data-q="${esc(q)}">${esc(q.replace('{n} minutes', '…'))}</button>`).join('')}</div>
    <div class="field"><label for="rm">Message to ${esc(r.contact_name.split(' ')[0])}</label><textarea id="rm" rows="3"></textarea><span class="err" id="rm-e" hidden></span></div>
    <div id="rmm"></div><div class="row"><button class="btn" type="submit">Send and mark solved</button><button class="btn ghost" type="button" id="toffice">Pass to office</button></div>
    <p class="small muted">"Solved" asks the guest to confirm. "Pass to office" hands it to customer care with your message.</p></form>`, r.reference);
  $('#quick').querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { $('#rm').value = b.dataset.q.replace('{n}', '10'); $('#rm').focus(); }));
  $('#rf').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('#rm').value.trim();
    setErr('rm', m.length >= 2 ? '' : 'Write your reply'); if (m.length < 2) { $('#rm').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { const x = await send('POST', `/guide/requests/${r.reference}/reply`, { message: m, outcome: 'solved' }); if (x.queued) { $('#rmm').innerHTML = notice('Saved on your phone. It sends when you are back online.', ''); btn.disabled = false; btn.textContent = 'Send and mark solved'; } else { location.hash = '#/'; } }
    catch (err) { $('#rmm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send and mark solved'; }
  });
  $('#toffice').addEventListener('click', async (e) => {
    const btn = e.target; btn.disabled = true; btn.textContent = 'Passing';
    try { const x = await send('POST', `/guide/requests/${r.reference}/reply`, { message: $('#rm').value.trim(), outcome: 'office' }); if (x.queued) { $('#rmm').innerHTML = notice('Saved on your phone. It sends when you are back online.', ''); btn.disabled = false; btn.textContent = 'Pass to office'; } else { location.hash = '#/'; } }
    catch (err) { $('#rmm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Pass to office'; }
  });
}

// ---------- Router ----------
async function route() {
  routeHash = location.hash || '#/';
  netBar();
  if (!S.get()) { login(); return; }
  const [, page, a] = (location.hash || '#/').split('/');
  try {
    if (page === 'request') await request(a);
    else await today();
  } catch (e) {
    if (e.status === 401) { S.set(null); login(e.message); }
    else view(`<div class="card">${notice(e.message)}<a class="btn ghost" href="#/">Back to today</a></div>`, 'Problem');
  }
}
addEventListener('hashchange', route);
route();
if (Q.get().length) flush();
