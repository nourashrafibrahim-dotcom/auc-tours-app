// Guide app: today's trip on the guide's phone. Milestones, guests and pick-up order, requests during the trip, problems for the office.
import { $, esc, day, api, logo, notice, field, setErr, validEmail, pwField, sentence, mySettings, wireMySettings, icon, initials, coach, closeTips, busySince } from './common.js';

$('#brand').innerHTML = logo() + '<span><b>AUC</b><span>GUIDE</span></span>';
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
  // The header shows the same at a glance: all sent, or how many updates wait on this phone.
  const sy = $('#sync'); if (!sy || sy.hidden) return;
  const off = n || !navigator.onLine;
  sy.classList.toggle('wait', !!off);
  sy.innerHTML = `${icon(off ? 'cloudOff' : 'cloud')}<span>${n ? `${n} waiting` : off ? 'Offline' : 'All sent'}</span>`;
  sy.setAttribute('aria-label', n ? `${n} update${n === 1 ? '' : 's'} waiting to send` : off ? 'No signal' : 'All updates sent');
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
  $('#acct').innerHTML = ''; $('#sync').hidden = true; $('#gnav').hidden = true; document.body.classList.remove('has-gnav'); closeTips();
  view(`<form class="card signin" id="f" novalidate>
    <h1>Guide sign-in</h1><p class="muted">For AUC Tours guides. The office gives you your password.</p>
    ${msg ? notice(msg) : ''}
    ${field({ id: 'em', label: 'Work email', type: 'email', attrs: 'autocomplete="username"' })}
    ${pwField({ id: 'pw', label: 'Password', attrs: 'autocomplete="current-password"' })}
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
// Header: signal status and the guide's initials (opens Settings). Bottom bar: Today, quick jumps on Today, Settings.
function account(cur) {
  const me = S.get().staff;
  $('#acct').innerHTML = `<a class="who avlink" href="#/settings" aria-label="Settings: ${esc(me.full_name)}" ${cur === 'settings' ? 'aria-current="page"' : ''}><span class="av" aria-hidden="true">${esc(initials(me.full_name))}</span></a>`;
  $('#sync').hidden = false; netBar();
  gnav(cur);
}
const JUMPS = [['mh', 'Milestones', 'check'], ['ph', 'Problem', 'alert'], ['gh', 'Guests', 'users']];
let jumpTo = null; // a section of Today to show once Today has loaded
function gnav(cur) {
  const el = $('#gnav'), t = T && T.trip, running = !!(t && t.running && t.status !== 'Completed');
  document.body.classList.add('has-gnav'); el.hidden = false;
  el.innerHTML = `<div class="gnav-in"><a href="#/" ${cur === 'today' ? 'aria-current="page"' : ''}>${icon('home')}<span>Today</span></a>
    ${JUMPS.map(([id, l, ic]) => id === 'ph' && !running
      ? `<button type="button" aria-disabled="true" aria-describedby="phwhy">${icon(ic)}<span>${l}</span><span class="sr" id="phwhy">Opens while your trip is running</span></button>`
      : `<button type="button" data-jump="${id}" aria-label="${l}: go to the ${l === 'Problem' ? 'problem report' : l.toLowerCase()} on Today">${icon(ic)}<span>${l}</span></button>`).join('')}
    <a href="#/settings" ${cur === 'settings' ? 'aria-current="page"' : ''}>${icon('user')}<span>Settings</span></a></div>`;
}
const jump = (id) => { const h = $('#' + id); if (!h) return false; h.scrollIntoView({ block: 'start' }); scrollBy(0, -76); h.focus({ preventScroll: true }); return true; };
$('#gnav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-jump]'); if (!b) return;
  if (!jump(b.dataset.jump)) { jumpTo = b.dataset.jump; location.hash = '#/'; if ((location.hash || '#/') === routeHash) route(); }
});
$('#gnav').addEventListener('click', (e) => { if (e.target.closest('[aria-disabled="true"]')) e.preventDefault(); });

// First-run tips: shown once per guide on this phone, again from Settings.
const tipsKey = () => 'auc-guide-tips:' + ((S.get() || {}).staff || {}).email;
const GTIPS = [
  { at: 'section[aria-labelledby="th"]', t: 'Today\'s trip', p: 'The tour, dates, number of guests and first pick-up for the trip you are guiding.' },
  { at: 'section[aria-labelledby="mh"] > .row', t: 'Milestones', p: 'Tick each stop when it is done. Guests and the office see it straight away.' },
  { at: '#pf > h2', t: 'Report a problem', p: 'Something wrong on the road? Send it here and the office sees it on the trip at once.' },
  { at: '#sync', t: 'Works without signal', p: 'With no signal, your updates wait on this phone and send by themselves later. This shows if any are waiting.' },
  { at: '#gnav', t: 'Get around quickly', p: 'Jump to milestones, problems or guests, or open your settings.' },
];
function guideTips() {
  if (localStorage.getItem(tipsKey())) return;
  const here = routeHash, t0 = Date.now();
  setTimeout(() => { if (here !== routeHash || document.querySelector('.tip') || localStorage.getItem(tipsKey()) || busySince(t0)) return; if (coach(GTIPS)) localStorage.setItem(tipsKey(), '1'); }, 400);
}

// ---------- Today ----------
let T = null; // last loaded today payload
const tel = (n) => esc(String(n).replace(/\s/g, ''));
const cancelledCard = (c) => `<section class="card" aria-labelledby="cx-${esc(c.trip_id)}"><div class="row spread"><h2 id="cx-${esc(c.trip_id)}">Cancelled by the office</h2><span class="chip red">Cancelled</span></div>
  <p><b>${esc(c.tour_name)}</b>, ${day(c.start_date)} to ${day(c.end_date)}</p>${c.cancel_reason ? `<p class="small muted">Reason: ${esc(c.cancel_reason)}</p>` : ''}<p class="small muted">You do not need to go. The office looks after the guests.</p></section>`;
async function today() {
  account('today');
  view('<p class="loading">Loading your trip</p>', 'Today');
  T = await call('GET', '/guide/today');
  const t = T.trip; const cx = (T.cancelled || []).map(cancelledCard).join('');
  if (!t) { gnav('today'); view(`<h1>No trip today</h1><p class="muted">Your trips show here when the office assigns you a departure.</p>${cx}<section class="card"><h2>No trip assigned</h2><p class="muted">When the office assigns you a departure it appears here with its guests and milestones.</p></section>`, 'Today'); return; }
  const pick = t.pickup_time ? String(t.pickup_time).slice(0, 5) : null;
  const guestsN = T.guests.reduce((n, g) => n + g.num_travellers, 0);
  const open = T.requests.filter((r) => r.waiting_on === 'Staff');
  const finished = t.status === 'Completed', last = t.running && !finished && t.day_number === t.days;
  const head = finished ? 'Trip finished' : t.running ? `Day ${t.day_number} of ${t.days}` : 'No trip today';
  const chip = finished ? '<span class="chip green">Finished</span>' : last ? '<span class="chip">Last day</span>' : t.running ? '<span class="chip">Running</span>' : `<span class="chip grey">Next: ${esc(day(t.start_date))}</span>`;
  const tr = T.transport || [];
  // Pick-up order: guests in the order of their pick-up place, those without one last.
  gnav('today');
  view(`<div class="row spread"><h1>${head}</h1>${chip}</div>
  <p class="muted">${t.running && !finished ? 'Your trip today: tick the milestones, reply to guests and tell the office about problems.' : t.running ? 'This trip is finished. Thank you for guiding it.' : `Your next trip: ${esc(t.tour_name)}, ${day(t.start_date)}.`}</p>
  ${cx}
  <section class="card" aria-labelledby="th"><h2 id="th">${esc(t.tour_name)}</h2>
    <div class="facts"><div class="fact"><span>Dates</span><b>${day(t.start_date)} to ${day(t.end_date)}</b></div><div class="fact"><span>Guests</span><b>${guestsN}</b></div>${pick ? `<div class="fact"><span>First pick-up</span><b>${esc(pick)}</b></div>` : ''}${tr.length ? '<div class="fact"><span>Jeeps</span><b>See transport booking</b></div>' : ''}</div>
    ${tr.length ? `<ul class="plain small">${tr.map((x) => `<li>Transport: <b>${esc(x.supplier || 'Supplier to confirm')}</b>${x.booking_reference ? `, booking ${esc(x.booking_reference)}` : ''}${x.description ? `, ${esc(x.description)}` : ''} <span class="chip ${x.status === 'To do' ? 'grey' : 'green'}">${esc(x.status)}</span>${x.supplier_phone ? ` <a href="tel:${tel(x.supplier_phone)}">Call</a>` : ''}</li>`).join('')}</ul>` : ''}
    ${last ? '<p class="note">Last day. When you tick the last milestone the trip is finished, and guests can score it.</p>' : ''}
    ${t.running ? '' : `<p class="muted">Milestones and guest requests open on the first day of the trip.</p>`}</section>
  ${t.running && finished ? `<section class="card" aria-labelledby="rh"><div class="row spread"><h2 id="rh">Requests</h2><span class="chip grey">Trip finished</span></div>
    ${T.requests.length ? `<ul class="msgs">${T.requests.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b>${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}</div><p>${esc(r.last_message || r.subject)}</p></li>`).join('')}</ul>` : ''}
    <p class="muted">The trip is finished, so the office answers guests from now on.${T.requests.length ? ' These requests stay with you until the office takes them.' : ''}</p></section>` : ''}
  ${t.running && !finished ? `<section class="card" aria-labelledby="rh"><div class="row spread"><h2 id="rh">Requests</h2><span class="chip ${open.length ? 'red' : 'green'}">${open.length ? `${open.length} need${open.length === 1 ? 's' : ''} you` : 'None waiting'}</span></div>
    ${T.requests.length ? `<ul class="msgs">${T.requests.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b><span class="small muted">${r.waiting_on === 'Staff' ? `${r.minutes_left} min left` : 'Replied, waiting for the guest'}</span></div>
      <p>${esc(r.last_message || r.subject)}</p><div class="row"><a class="btn ghost" href="#/request/${esc(r.reference)}">${r.waiting_on === 'Staff' ? 'Answer' : 'Open'}</a>${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted">Guests on this trip message you first. A request you do not answer within ' + T.escalate_minutes + ' minutes moves to the office.</p>'}</section>` : ''}
  <section class="card" aria-labelledby="mh"><div class="row spread"><h2 id="mh" tabindex="-1">Milestones</h2><span class="chip ${T.done === T.stops.length && T.stops.length ? 'green' : ''}">${T.done} of ${T.stops.length} done</span></div>
    <p class="muted">${finished ? 'Trip finished. The milestones are kept as they were marked.' : t.running ? 'Tick each stop when it is done. Guests and the office see it straight away.' : 'The plan for this trip.'}</p>
    <ul class="ticklist" id="ml">${T.stops.map((s) => `<li><label class="check"><input type="checkbox" data-stop="${s.id}" ${s.done_at ? 'checked' : ''} ${t.running && !finished ? '' : 'disabled'} aria-describedby="sd-${s.id}">
      <span><b>${esc(s.title)}</b><span class="small muted" id="sd-${s.id}">${esc(s.day_label)}${s.detail ? ', ' + esc(s.detail) : ''}${s.done_at ? `. Done ${when(s.done_at)}` : ''}</span></span></label></li>`).join('')}</ul><div id="mm"></div></section>
  ${t.running && !finished ? `<form class="card" id="pf" novalidate aria-labelledby="ph"><h2 id="ph" tabindex="-1">Report a problem</h2><p class="muted">Something gone wrong on the road? The office sees it on the trip straight away and calls you if needed.</p>
    <div class="field"><label for="pd">What happened?</label><textarea id="pd" rows="3"></textarea><span class="err" id="pd-e" hidden></span></div>
    <div id="pm"></div><div class="row"><button class="btn" type="submit">Send to the office</button></div>
    ${T.problems.length ? `<h3>Sent</h3><ul class="msgs">${T.problems.map((p) => `<li><div class="row spread"><span class="small muted">${when(p.reported_at)}</span>${p.resolved_at ? '<span class="chip green">Handled</span>' : '<span class="chip">With the office</span>'}</div><p>${esc(p.description)}</p>${p.resolution ? `<p class="small muted">Office: ${esc(p.resolution)}</p>` : ''}</li>`).join('')}</ul>` : ''}</form>` : ''}
  <section class="card" aria-labelledby="gh"><h2 id="gh" tabindex="-1">Guests and needs</h2>
    ${T.guests.length ? `<h3 class="small muted">Pick-up order${pick ? `, from ${esc(pick)}` : ''}</h3><ol class="msgs pickup">${T.guests.map((g, i) => `<li><span class="num" aria-hidden="true">${i + 1}</span><div class="stack tight">
      <div class="row spread"><b>${esc(g.lead)}${g.num_travellers > 1 ? ` +${g.num_travellers - 1}` : ''}</b>${g.phone ? `<a class="small" href="tel:${tel(g.phone)}">${esc(g.phone)}</a>` : ''}</div>
      <p class="small">${esc(g.pickup_location || 'Pick-up not given yet')}${g.travellers.length > 1 ? `<br><span class="muted">${g.travellers.map(esc).join(', ')}</span>` : ''}${g.whatsapp && g.whatsapp !== g.phone ? `<br><span class="muted">WhatsApp</span> <a href="tel:${tel(g.whatsapp)}">${esc(g.whatsapp)}</a>` : ''}</p>
      ${g.guest_notes || g.health_note ? `<div class="row tags">${g.guest_notes ? '<span class="chip">Note</span>' : ''}${g.health_note ? '<span class="chip">Health note, ask the office</span>' : ''}</div>` : ''}
      ${g.guest_notes ? `<p class="small">${esc(g.guest_notes)}</p>` : ''}</div></li>`).join('')}</ol>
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
  if (jumpTo) { const id = jumpTo; jumpTo = null; jump(id); } else guideTips();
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
const OUTCOME = { solved: 'Send and mark solved', open: 'Send and keep open' };
async function request(ref) {
  account('request');
  view('<p class="loading">Loading request</p>', ref);
  let r; try { ({ request: r } = await call('GET', '/guide/requests/' + encodeURIComponent(ref))); }
  catch (err) { view(`<a class="back" href="#/">‹ Today</a><div class="card">${notice(err.status === 404 ? 'This request is no longer with you. The office has it.' : err.message)}</div>`, ref); return; }
  const mine = r.waiting_on === 'Staff'; const first = esc(r.contact_name.split(' ')[0]);
  const first_at = r.updates.length ? r.updates[0].created_at : r.created_at;
  view(`<a class="back" href="#/">‹ Today</a>
  <div class="row tags" aria-label="About this request">${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}<span class="chip grey">${esc(sentence(r.type))}</span><span class="chip grey">${esc(r.channel === 'App' ? 'In the app' : r.channel)}</span><span class="chip ${mine ? '' : 'green'}">${mine ? 'Needs your reply' : 'Waiting for the guest'}</span></div>
  <h1>${esc(r.subject)}</h1>
  <p class="muted"><b>${esc(r.contact_name)}</b> · ${when(first_at)}${r.pickup_location ? ' · ' + esc(r.pickup_location) : ''}${r.num_travellers ? ` · ${r.num_travellers} guest${r.num_travellers === 1 ? '' : 's'}` : ''}</p>
  <section class="card" aria-label="Conversation"><ul class="msgs">${r.updates.map((u) => `<li><div class="row spread"><b>${u.from_guest ? first : u.automatic ? 'AUC Tours, automatic reply' : 'You'}</b><span class="small muted">${when(u.created_at)}</span></div><p>${esc(u.body)}</p></li>`).join('')}</ul>
    ${r.phone || r.whatsapp ? `<div class="row">${r.phone ? `<a class="btn ghost" href="tel:${esc(r.phone.replace(/\s/g, ''))}">Call ${first}</a>` : ''}${r.whatsapp && r.whatsapp !== r.phone ? `<span class="small muted">WhatsApp ${esc(r.whatsapp)}</span>` : ''}</div>` : ''}</section>
  <form class="card" id="rf" novalidate aria-labelledby="rfh"><h2 id="rfh">Reply</h2>
    ${mine ? `<p class="small muted">If it is not solved in ${T ? T.escalate_minutes : 15} minutes, it moves to the office automatically.${r.minutes_left != null ? ` ${r.minutes_left} min left.` : ''}</p>` : ''}
    <div class="row" id="quick">${QUICK.map((q) => `<button type="button" class="btn ghost small" data-q="${esc(q)}">${esc(q.replace('{n} minutes', '…'))}</button>`).join('')}</div>
    <div class="field"><label for="rm">Message to ${first}</label><textarea id="rm" rows="3"></textarea><span class="err" id="rm-e" hidden></span></div>
    <div id="rmm"></div><div class="row"><button class="btn" type="submit" data-outcome="solved">${OUTCOME.solved}</button><button class="btn ghost" type="submit" data-outcome="open">${OUTCOME.open}</button><button class="btn ghost" type="button" id="toffice">Pass to office</button></div>
    <p class="small muted">"Solved" asks the guest to confirm. "Keep open" sends your reply and the request stays with you. "Pass to office" hands it to customer care with your message.</p></form>`, r.reference);
  $('#quick').querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { $('#rm').value = b.dataset.q.replace('{n}', '10'); $('#rm').focus(); }));
  $('#rf').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('#rm').value.trim(); const btn = e.submitter; const outcome = btn.dataset.outcome || 'solved';
    setErr('rm', m.length >= 2 ? '' : 'Write your reply'); if (m.length < 2) { $('#rm').focus(); return; }
    btn.disabled = true; btn.textContent = 'Sending';
    try {
      const x = await send('POST', `/guide/requests/${r.reference}/reply`, { message: m, outcome });
      if (x.queued) { $('#rmm').innerHTML = notice('Saved on your phone. It sends when you are back online.', ''); btn.disabled = false; btn.textContent = OUTCOME[outcome]; }
      else if (outcome === 'open') { await request(ref); $('#rmm').innerHTML = notice(`Sent. The request stays with you.`, 'ok'); $('#rfh').focus?.(); }
      else location.hash = '#/';
    } catch (err) { $('#rmm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = OUTCOME[outcome]; }
  });
  $('#toffice').addEventListener('click', async (e) => {
    const btn = e.target; btn.disabled = true; btn.textContent = 'Passing';
    try { const x = await send('POST', `/guide/requests/${r.reference}/reply`, { message: $('#rm').value.trim(), outcome: 'office' }); if (x.queued) { $('#rmm').innerHTML = notice('Saved on your phone. It sends when you are back online.', ''); btn.disabled = false; btn.textContent = 'Pass to office'; } else { location.hash = '#/'; } }
    catch (err) { $('#rmm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Pass to office'; }
  });
}

// ---------- Settings: profile, password, my data ----------
async function settings() {
  account('settings');
  view('<p class="loading">Loading your settings</p>', 'Settings');
  const { staff: me } = await call('GET', '/staff/me/profile');
  view(`<a class="back" href="#/">‹ Today</a><h1>Settings</h1><p class="muted">Your profile, password and data, the tips for this app, and signing out.</p>
  <div class="stack">${mySettings(me, {
    notes: `<section class="card" aria-labelledby="nh"><h2 id="nh">Notifications</h2><p class="small muted">Notifications are in this app only. Requests from your guests and changes from the office show on Today when you open it. Nothing is sent by text, email or WhatsApp.</p></section>
    <section class="card" aria-labelledby="tph"><h2 id="tph">Tips</h2><p class="small muted">The short tour of this app that you saw the first time you signed in.</p><div class="row"><button class="btn ghost" type="button" id="tipsb">${icon('help')}Show tips again</button></div></section>`,
    privacy: 'Guests\' health details are never shown in the guide app. Your copy holds your staff record, your trips and what you did in the app, never guests\' details.' })}</div>`, 'Settings');
  $('.stack').insertAdjacentHTML('beforeend', `<section class="card" aria-labelledby="soh"><h2 id="soh">Sign out</h2><p class="small muted">Sign out of the guide app on this phone.</p><div class="row"><button class="btn ghost" type="button" id="out">${icon('out')}Sign out</button></div></section>`);
  $('#tipsb').addEventListener('click', () => { localStorage.removeItem(tipsKey()); location.hash = '#/'; });
  $('#out').addEventListener('click', async () => { closeTips(); try { await call('POST', '/staff/logout'); } catch { /* already ended */ } S.set(null); location.hash = '#/'; route(); });
  wireMySettings(call, me, (st) => { const s = S.get(); S.set({ ...s, staff: { ...s.staff, full_name: st.full_name } }); account('settings'); });
}

// ---------- Router ----------
async function route() {
  routeHash = location.hash || '#/';
  netBar();
  if (!S.get()) { login(); return; }
  const [, page, a] = (location.hash || '#/').split('/');
  try {
    if (page === 'request') await request(a);
    else if (page === 'settings') await settings();
    else await today();
  } catch (e) {
    if (e.cancelled || stale()) return;
    if (e.status === 401) { S.set(null); login(e.message); }
    else view(`<div class="card">${notice(e.message)}<a class="btn ghost" href="#/">Back to today</a></div>`, 'Problem');
  }
}
addEventListener('hashchange', route);
route();
if (Q.get().length) flush();
