// Guide app: today's trip on the guide's phone. Milestones, guests and pick-up order, requests during the trip, problems for the office.
import { $, esc, day, api, logo, notice, field, setErr, validEmail, pwField, sentence, mySettings, wireMySettings, icon, initials, coach, closeTips, busySince, watch, keepTyping } from './common.js';

$('#brand').innerHTML = logo() + '<span><b>AUC</b><span>GUIDE</span></span>';
const app = $('#app');
const S = { get: () => JSON.parse(localStorage.getItem('auc-guide') || 'null'), set: (v) => v ? localStorage.setItem('auc-guide', JSON.stringify(v)) : localStorage.removeItem('auc-guide') };
const call = (m, p, b) => api(m, p, b, (S.get() || {}).token);
// ---------- Saved copy: the last trip, guests and requests this phone loaded, for when there is no signal ----------
// Kept for the signed-in guide only and removed on sign-out. Health details are never in it (the API never sends them).
const C = {
  all: () => { const v = JSON.parse(localStorage.getItem('auc-guide-copy') || 'null'); return v && v.who === ((S.get() || {}).staff || {}).email ? v : { who: ((S.get() || {}).staff || {}).email, items: {} }; },
  get: (k) => C.all().items[k] || null,
  put: (k, data) => { const v = C.all(); v.items[k] = { at: new Date().toISOString(), data }; try { localStorage.setItem('auc-guide-copy', JSON.stringify(v)); } catch { /* phone storage full: the app still works online */ } },
  clear: () => localStorage.removeItem('auc-guide-copy'),
};
// Loads from the office; without signal, from the copy saved on this phone ({ data, savedAt }).
async function load(path) {
  try { const data = await call('GET', path); C.put(path, data); return { data, savedAt: null }; }
  catch (e) { const hit = e.status === 0 && C.get(path); if (hit) return { data: hit.data, savedAt: hit.at }; throw e; }
}
const savedLine = (at) => { if (!at) return ''; const d = new Date(at), same = d.toDateString() === new Date().toDateString();
  return `<p class="note offline-copy" role="status" id="stale"><b>Offline, showing what was saved at ${when(at)}${same ? '' : ' on ' + d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' })}.</b> Ticks and messages you send now wait on this phone and go out when the signal is back.</p>`; };
// The app's own files stay on the phone too, so it opens without signal (network first, see /guide-sw.js).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/guide-sw.js', { scope: '/guide' }).catch(() => { /* the app still works online */ });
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
  $('#acct').innerHTML = `<a class="who avlink" href="#/settings" aria-label="Settings and profile: ${esc(me.full_name)}" ${cur === 'settings' ? 'aria-current="page"' : ''}><span class="av" aria-hidden="true">${esc(initials(me.full_name))}</span></a>`;
  $('#sync').hidden = false; netBar();
  gnav(cur);
}
const JUMPS = [['mh', 'Milestones', 'check'], ['ph', 'Problem', 'alert'], ['gh', 'Guests', 'users']];
let jumpTo = null; // a section of Today to show once Today has loaded
function gnav(cur) {
  const el = $('#gnav');
  document.body.classList.add('has-gnav'); el.hidden = false;
  el.innerHTML = `<div class="gnav-in"><a href="#/" ${cur === 'today' ? 'aria-current="page"' : ''}>${icon('home')}<span>Today</span></a>
    ${JUMPS.map(([id, l, ic]) => `<button type="button" data-jump="${id}" aria-label="${l}: go to the ${l === 'Problem' ? 'problem report' : l.toLowerCase()} on Today">${icon(ic)}<span>${l}</span></button>`).join('')}</div>`;
}
const jump = (id) => { const h = $('#' + id); if (!h) return false; h.scrollIntoView({ block: 'start' }); scrollBy(0, -76); h.focus({ preventScroll: true }); return true; };
$('#gnav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-jump]'); if (!b) return;
  if (!jump(b.dataset.jump)) { jumpTo = b.dataset.jump; location.hash = '#/'; if ((location.hash || '#/') === routeHash) route(); }
});

// First-run tips: shown once per guide on this phone, again from Settings.
const tipsKey = () => 'auc-guide-tips:' + ((S.get() || {}).staff || {}).email;
const GTIPS = [
  { at: 'section[aria-labelledby="th"]', t: 'Today\'s trip', p: 'The tour, dates, number of guests and first pick-up for the trip you are guiding.' },
  { at: 'section[aria-labelledby="mh"] > .row', t: 'Milestones', p: 'Tick each stop when it is done. Guests and the office see it straight away.' },
  { at: '#pf > h2', t: 'Report a problem', p: 'Something wrong on the road? Send it here and the office sees it on the trip at once.' },
  { at: '#sync', t: 'Works without signal', p: 'With no signal, your updates wait on this phone and send by themselves later. This shows if any are waiting.' },
  { at: '#gnav', t: 'Get around quickly', p: 'Jump to milestones, the problem report or guests.' },
  { at: '#acct', t: 'Your profile and settings', p: 'Tap your initials for your profile, password, tips and signing out.' },
];
function guideTips() {
  if (localStorage.getItem(tipsKey())) return;
  const here = routeHash, t0 = Date.now();
  setTimeout(() => { if (here !== routeHash || document.querySelector('.tip') || localStorage.getItem(tipsKey()) || busySince(t0)) return; if (coach(GTIPS)) localStorage.setItem(tipsKey(), '1'); }, 400);
}

// ---------- Today ----------
let T = null; // last loaded today payload
let saved = null; // when Today shows the copy saved on this phone, the time it was saved
const tel = (n) => esc(String(n).replace(/\s/g, ''));
const first = (n) => esc(String(n || '').split(' ')[0]);
const cancelledCard = (c) => `<section class="card" aria-labelledby="cx-${esc(c.trip_id)}"><div class="row spread"><h2 id="cx-${esc(c.trip_id)}">Cancelled by the office</h2><span class="chip red">Cancelled</span></div>
  <p><b>${esc(c.tour_name)}</b>, ${day(c.start_date)} to ${day(c.end_date)}</p>${c.cancel_reason ? `<p class="small muted">Reason: ${esc(c.cancel_reason)}</p>` : ''}<p class="small muted">You do not need to go. The office looks after the guests.</p></section>`;
// Ticks waiting on this phone for a signal: stop id -> ticked or not.
const pendingTicks = () => Object.fromEntries(Q.get().filter((x) => x.p === '/guide/milestones').map((x) => [x.b.stop_id, x.b.done !== false]));
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const daysUntil = (iso) => Math.round((new Date(iso + 'T12:00:00Z') - new Date(cairoToday() + 'T12:00:00Z')) / 86400000);
const tripChip = (t) => t.status === 'Completed' ? '<span class="chip green">Finished</span>' : t.running ? `<span class="chip">Today, day ${t.day_number} of ${t.days}</span>`
  : `<span class="chip grey">${daysUntil(t.start_date) === 1 ? 'Tomorrow' : `In ${daysUntil(t.start_date)} days`}</span>`;
// The plan, one group per day (G-07). Days with stops still to tick stay open; finished days fold away with their count.
// Stops are ticked in the order of the plan, each on or after its day; only the last tick can be taken back (the API checks the same).
// Where the trip stands: a bar for the whole trip and the next stop to tick, with its own button.
function progressHtml(stops, pend, dayNow) {
  const isDone = (x) => x.id in pend ? pend[x.id] : !!x.done_at;
  const n = stops.filter(isDone).length, nx = stops.find((x) => !isDone(x)), pc = stops.length ? Math.round(n / stops.length * 100) : 0;
  const r = nx && tickRule(stops, nx, dayNow, pend);
  return `<div class="tprog"><div class="tbar" role="progressbar" aria-label="Trip progress" aria-valuemin="0" aria-valuemax="${stops.length}" aria-valuenow="${n}" aria-valuetext="${n} of ${stops.length} stops done"><span style="width:${pc}%"></span></div>
    ${nx ? `<div class="tnext"><span class="small muted">Next stop${nx.planned_day ? `, day ${nx.planned_day}` : ''}</span><b>${esc(nx.title)}</b>
      ${r.can ? `<button type="button" class="btn" id="tickNext" data-stop="${nx.id}">${icon('check')}Mark done</button>` : `<span class="small muted">${esc(r.why)}. Today's stops are all done.</span>`}</div>`
      : '<p class="small"><b>Every stop is done.</b> The trip is complete.</p>'}</div>`;
}
function tickRule(stops, st, dayNow, pend = {}) {
  const isDone = (x) => x.id in pend ? pend[x.id] : !!x.done_at;
  const i = stops.indexOf(st), next = stops.findIndex((x) => !isDone(x)), last = stops.map(isDone).lastIndexOf(true);
  if (isDone(st)) return i === last ? { can: true } : { can: false, why: '' };
  if (i !== next) return { can: false, why: `After "${stops[next].title}"` };
  if (st.planned_day && dayNow && st.planned_day > dayNow) return { can: false, next: true, why: `Opens on day ${st.planned_day}` };
  return { can: true, next: true };
}
function planHtml(stops, o = {}) {
  const pend = o.editable ? pendingTicks() : {};
  const groups = [];
  stops.forEach((st) => { const k = st.planned_day ? 'Day ' + st.planned_day : st.day_label; let g = groups.find((x) => x.k === k); if (!g) { g = { k, n: st.planned_day, stops: [] }; groups.push(g); } g.stops.push(st); });
  return groups.map((g) => {
    const isDone = (st) => st.id in pend ? pend[st.id] : !!st.done_at;
    const done = g.stops.filter(isDone).length, all = done === g.stops.length, isToday = o.dayNow && g.n === o.dayNow;
    const open = o.openAll || (o.editable ? !all || isToday : g.n === 1 || groups.length <= 3);
    // The day label only when it says more than the group heading ("Days 2 to 4" under "Day 2"), never "Day 1" twice (N-15).
    const sub = (st) => [st.day_label && st.day_label !== g.k ? esc(st.day_label) : '', st.detail ? esc(st.detail) : ''].filter(Boolean).join(', ');
    // Read only (a trip not running yet): a plain list, no checkboxes and no "0 of 3 done" (N-15). A finished trip keeps its done times.
    if (!o.editable) return `<details class="gday" ${open ? 'open' : ''}><summary><span class="gday-t"><b>${esc(g.k)}</b></span><span class="small muted">${o.showDone ? `${done} of ${g.stops.length} done` : `${g.stops.length} stop${g.stops.length === 1 ? '' : 's'}`}</span></summary>
      <ul class="planlist">${g.stops.map((st) => `<li><b>${esc(st.title)}</b>${sub(st) || (o.showDone && st.done_at) ? `<span class="small muted">${[sub(st), o.showDone && st.done_at ? `Done ${when(st.done_at)}` : ''].filter(Boolean).join('. ')}</span>` : ''}</li>`).join('')}</ul></details>`;
    return `<details class="gday" ${open ? 'open' : ''}><summary><span class="gday-t"><b>${esc(g.k)}</b>${isToday ? '<span class="chip">Today</span>' : ''}</span><span class="small muted">${done} of ${g.stops.length} done</span></summary>
      <ul class="ticklist">${g.stops.map((st) => { const p = st.id in pend; const on = isDone(st); const r = tickRule(stops, st, o.dayNow, pend);
        const line = [sub(st), st.done_at && !p && on ? `Done ${when(st.done_at)}` : '', p ? 'Saved on this phone, sends when you are back online' : '', r.why].filter(Boolean).join('. ');
        return `<li class="${[p ? 'pending' : '', r.next ? 'next' : '', !r.can ? 'locked' : ''].filter(Boolean).join(' ')}"><label class="check"><input type="checkbox" data-stop="${st.id}" ${on ? 'checked' : ''} ${r.can ? '' : 'disabled'} aria-describedby="sd-${st.id}">
        <span><b>${esc(st.title)}</b>${r.next ? ' <span class="chip">Next</span>' : ''}<span class="small muted" id="sd-${st.id}">${line}</span>
        ${p ? '<span class="chip pend">Waiting to send</span>' : ''}</span></label></li>`; }).join('')}</ul></details>`;
  }).join('');
}
// Guests in pick-up order with a full-size call button each (G-03). Health details never reach the guide app.
function guestsHtml(guests, pick) {
  if (!guests.length) return '<p class="muted">No confirmed guests yet.</p>';
  const n = guests.reduce((x, g) => x + g.num_travellers, 0);
  return `<h3 class="small muted">${n} guest${n === 1 ? '' : 's'} in ${guests.length} booking${guests.length === 1 ? '' : 's'}. Pick-up order${pick ? `, from ${esc(pick)}` : ''}</h3><ol class="msgs pickup">${guests.map((g, i) => `<li><span class="num" aria-hidden="true">${i + 1}</span><div class="stack tight">
      <b>${esc(g.lead)}${g.num_travellers > 1 ? ` +${g.num_travellers - 1}` : ''}</b>
      <p class="small">${esc(g.pickup_location || 'Pick-up not given yet')}${g.travellers.length > 1 ? `<br><span class="muted">${g.travellers.map(esc).join(', ')}</span>` : ''}</p>
      ${g.guest_notes || g.health_note ? `<div class="row tags">${g.guest_notes ? '<span class="chip">Note</span>' : ''}${g.health_note ? '<span class="chip">Health note, ask the office</span>' : ''}</div>` : ''}
      ${g.guest_notes ? `<p class="small">${esc(g.guest_notes)}</p>` : ''}
      ${g.phone || g.whatsapp ? `<div class="row callrow">${g.phone ? `<a class="btn ghost call" href="tel:${tel(g.phone)}" aria-label="Call ${esc(g.lead)}, ${esc(g.phone)}">${icon('phone')}Call ${first(g.lead)}</a>` : ''}${g.whatsapp && g.whatsapp !== g.phone ? `<a class="btn ghost call" href="tel:${tel(g.whatsapp)}" aria-label="Call ${esc(g.lead)} on their WhatsApp number, ${esc(g.whatsapp)}">${icon('phone')}WhatsApp number</a>` : ''}</div>
        <p class="small muted">${esc(g.phone || g.whatsapp)}</p>` : '<p class="small muted">No phone number given.</p>'}</div></li>`).join('')}</ol>
      <p class="small muted">Health details stay with trained office staff. You only see that a guest has a note.</p>`;
}
const transportHtml = (tr) => tr.length ? `<ul class="plain small">${tr.map((x) => `<li>Transport: <b>${esc(x.supplier || 'Supplier to confirm')}</b>${x.booking_reference ? `, booking ${esc(x.booking_reference)}` : ''}${x.description ? `, ${esc(x.description)}` : ''} <span class="chip ${x.status === 'To do' ? 'grey' : 'green'}">${esc(x.status)}</span>${x.supplier_phone ? `<div class="row callrow"><a class="btn ghost call" href="tel:${tel(x.supplier_phone)}">${icon('phone')}Call ${esc(x.supplier || 'transport')}</a></div>` : ''}</li>`).join('')}</ul>` : '';
// A request is the guide's to answer when the guest wrote last; after a "keep open" reply it waits, and the office takes over at the time shown.
const needsMe = (r) => r.waiting_on === 'Staff' && r.last_from_guest !== false;
const takeover = (r) => when(new Date(Date.now() + (r.minutes_left || 0) * 60000).toISOString());
const reqState = (r) => r.waiting_on === 'Guest' ? 'Replied, waiting for the guest' : needsMe(r) ? `${r.minutes_left} min left` : `You replied, still open. Office takes over at ${takeover(r)}`;
const tripsLink = () => { const n = (T && T.upcoming || []).length; return n > 1 ? `<a class="btn ghost" href="#/trips">${icon('calendar')}All my trips (${n})</a>` : ''; };

// Today refreshes itself while open: new guest messages and office replies show without leaving the page.
const todaySig = (d) => JSON.stringify([d.trip && d.trip.status, (d.requests || []).map((r) => [r.reference, r.last_message, r.waiting_on, r.minutes_left > 0]), (d.problems || []).map((p) => [p.id, p.resolved_at]), (d.cancelled || []).length]);
async function today(quiet = false) {
  if (!quiet) { account('today'); view('<p class="loading">Loading your trip</p>', 'Today'); }
  const r = await load('/guide/today'); T = r.data; saved = r.savedAt;
  paintToday();
  if (quiet) return;
  const g = ++gen; let sig = todaySig(T);
  watch({ every: 8000, current: () => g === gen && !stale(), check: async () => {
    if (Q.get().length || saved || app.querySelector('#ml li:not(.locked) input:disabled')) return; // ticks still sending, or offline
    const n = await call('GET', '/guide/today'); const ns = todaySig(n);
    if (ns === sig || g !== gen) return; sig = ns; C.put('/guide/today', n); T = n;
    await keepTyping(['#pd'], () => paintToday());
  } });
}
function paintToday() {
  const t = T.trip; const cx = (T.cancelled || []).map(cancelledCard).join('');
  if (!t) { gnav('today'); view(`<h1>No trip today</h1><p class="muted">Your trips show here when the office assigns you a departure.</p>${savedLine(saved)}${cx}<section class="card"><h2>No trip assigned</h2><p class="muted">When the office assigns you a departure it appears here with its guests and milestones.</p></section><section class="card" aria-labelledby="ph"><h2 id="ph" tabindex="-1">Report a problem</h2><p class="muted">Opens while you are guiding a trip.</p></section>`, 'Today'); return; }
  const pick = t.pickup_time ? String(t.pickup_time).slice(0, 5) : null;
  const guestsN = T.guests.reduce((n, g) => n + g.num_travellers, 0);
  const open = T.requests.filter(needsMe);
  const finished = t.status === 'Completed', last = t.running && !finished && t.day_number === t.days;
  const head = finished ? 'Trip finished' : t.running ? `Day ${t.day_number} of ${t.days}` : 'No trip today';
  const chip = finished ? '<span class="chip green">Finished</span>' : last ? '<span class="chip">Last day</span>' : t.running ? '<span class="chip">Running</span>' : `<span class="chip grey">Next: ${esc(day(t.start_date))}</span>`;
  const tr = T.transport || [];
  const pt = pendingTicks(), pend = Object.keys(pt).length;
  const live = t.running && !finished;
  // Ticks waiting to send count as done here too, the same as in each day's count (audit N-16).
  const doneNow = live ? T.stops.filter((st) => (st.id in pt ? pt[st.id] : !!st.done_at)).length : T.done;
  gnav('today');
  view(`<div class="row spread"><h1>${head}</h1>${chip}</div>
  <p class="muted">${live ? 'Your trip today: tick the milestones, reply to guests and tell the office about problems.' : t.running ? 'This trip is finished. Thank you for guiding it.' : `Your next trip: ${esc(t.tour_name)}, ${day(t.start_date)}. Check the plan and guests before you leave.`}</p>
  ${savedLine(saved)}
  ${cx}
  <section class="card" aria-labelledby="th"><h2 id="th">${esc(t.tour_name)}</h2>
    <div class="facts"><div class="fact"><span>Dates</span><b>${day(t.start_date)} to ${day(t.end_date)}</b></div><div class="fact"><span>Guests</span><b>${guestsN}</b></div>${pick ? `<div class="fact"><span>First pick-up</span><b>${esc(pick)}</b></div>` : ''}${tr.length ? '<div class="fact"><span>Jeeps</span><b>See transport booking</b></div>' : ''}</div>
    ${transportHtml(tr)}
    ${last ? '<p class="note">Last day. When you tick the last milestone the trip is finished, and guests can score it.</p>' : ''}
    ${t.running ? '' : `<p class="muted">Milestones and guest requests open on the first day of the trip.</p>`}
    ${tripsLink() ? `<div class="row">${tripsLink()}</div>` : ''}</section>
  ${t.running && finished ? `<section class="card" aria-labelledby="rh"><div class="row spread"><h2 id="rh">Requests</h2><span class="chip grey">Trip finished</span></div>
    ${T.requests.length ? `<ul class="msgs">${T.requests.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b>${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}</div><p>${esc(r.last_message || r.subject)}</p></li>`).join('')}</ul>` : ''}
    <p class="muted">The trip is finished, so the office answers guests from now on.${T.requests.length ? ' These requests stay with you until the office takes them.' : ''}</p></section>` : ''}
  ${live ? `<section class="card" aria-labelledby="rh"><div class="row spread"><h2 id="rh">Requests</h2><span class="chip ${open.length ? 'red' : 'green'}">${open.length ? `${open.length} need${open.length === 1 ? 's' : ''} you` : 'None waiting'}</span></div>
    ${T.requests.length ? `<ul class="msgs">${T.requests.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b><span class="small muted">${reqState(r)}</span></div>
      <p>${esc(r.last_message || r.subject)}</p><div class="row"><a class="btn ${needsMe(r) ? '' : 'ghost'}" href="#/request/${esc(r.reference)}">${needsMe(r) ? 'Answer' : 'Open'}</a>${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted">Guests on this trip message you first. A request you do not answer within ' + T.escalate_minutes + ' minutes moves to the office.</p>'}</section>` : ''}
  <section class="card" aria-labelledby="mh"><div class="row spread"><h2 id="mh" tabindex="-1">Milestones</h2><span class="row tight"><span class="chip ${doneNow === T.stops.length && T.stops.length ? 'green' : ''}">${doneNow} of ${T.stops.length} done</span>${pend ? `<span class="chip pend">${pend} waiting to send</span>` : ''}</span></div>
    <p class="muted">${finished ? 'Trip finished. The milestones are kept as they were marked.' : t.running ? 'Tick each stop when it is done, in the order of the plan. Guests and the office see it straight away. Ticked one by mistake? Untick the last one.' : `The plan for this trip, day by day. Ticking opens when the trip starts on ${esc(day(t.start_date))}.`}</p>
    ${live ? progressHtml(T.stops, pt, t.day_number) : ''}
    <div id="ml">${planHtml(T.stops, { editable: live, showDone: finished, dayNow: t.running ? t.day_number : null })}</div><div id="mm"></div></section>
  ${live ? `<form class="card" id="pf" novalidate aria-labelledby="ph"><h2 id="ph" tabindex="-1">Report a problem</h2><p class="muted">Something gone wrong on the road? The office sees it on the trip straight away and calls you if needed.</p>
    <div class="field"><label for="pd">What happened?</label><textarea id="pd" rows="3"></textarea><span class="err" id="pd-e" hidden></span></div>
    <div id="pm"></div><div class="row"><button class="btn" type="submit">Send to the office</button></div>
    ${T.problems.length ? `<h3>Sent</h3><ul class="msgs">${T.problems.map((p) => `<li><div class="row spread"><span class="small muted">${when(p.reported_at)}</span>${p.resolved_at ? '<span class="chip green">Handled</span>' : '<span class="chip">With the office</span>'}</div><p>${esc(p.description)}</p>${p.resolution ? `<p class="small muted">Office: ${esc(p.resolution)}</p>` : ''}</li>`).join('')}</ul>` : ''}</form>` : `<section class="card" aria-labelledby="ph"><h2 id="ph" tabindex="-1">Report a problem</h2><p class="muted">${finished ? 'The trip is finished. For anything still open, call the office.' : `Opens when the trip starts on ${esc(day(t.start_date))}. Before then, call the office about anything urgent.`}</p></section>`}
  <section class="card" aria-labelledby="gh"><h2 id="gh" tabindex="-1">Guests and needs</h2>${guestsHtml(T.guests, pick)}</section>`, 'Today');
  $('#tickNext')?.addEventListener('click', (e) => { const cb = app.querySelector(`#ml input[data-stop="${e.currentTarget.dataset.stop}"]`); if (cb && !cb.disabled) { e.currentTarget.disabled = true; cb.click(); } });
  app.querySelectorAll('#ml input').forEach((cb) => cb.addEventListener('change', async () => {
    cb.disabled = true;
    try {
      const r = await send('POST', '/guide/milestones', { trip_id: t.trip_id, stop_id: cb.dataset.stop, done: cb.checked });
      if (r.queued) { paintToday(); $('#mm').innerHTML = notice('Saved on your phone. It sends when you are back online.', ''); return; }
      T.stops = r.stops; T.done = r.done; T.trip.status = r.trip_status; C.put('/guide/today', T); await today(); $('#mh').focus?.(); return;
    } catch (err) { cb.checked = !cb.checked; $('#mm').innerHTML = notice(err.message); if ($('#tickNext')) $('#tickNext').disabled = false; }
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

// ---------- My trips: every trip of mine from today on, today first (G-02), each with its plan and guests ----------
async function trips() {
  account('trips');
  view('<p class="loading">Loading your trips</p>', 'My trips');
  const r = await load('/guide/today'); T = r.data;
  const list = T.upcoming || [];
  const months = [];
  list.forEach((t) => { const m = new Date(t.start_date + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); let g = months.find((x) => x.m === m); if (!g) { g = { m, trips: [] }; months.push(g); } g.trips.push(t); });
  view(`<a class="back" href="#/">‹ Today</a><div class="row spread"><h1>My trips</h1><span class="chip grey">${list.length} trip${list.length === 1 ? '' : 's'}</span></div>
  <p class="muted">Every trip the office assigned you, soonest first. Open one to see its plan and guest list before you go.</p>
  ${savedLine(r.savedAt)}
  ${list.length ? `<label class="search"><span class="sr">Search my trips</span><input id="tq" type="search" placeholder="Search by tour or date" autocomplete="off"></label><p class="small muted" id="tcount" role="status"></p>
  ${months.map((g) => `<section class="stack" aria-label="${esc(g.m)}"><h2 class="small muted mhead">${esc(g.m)}</h2><ul class="tlist plain-list">${g.trips.map((t) => `<li data-q="${esc((t.tour_name + ' ' + day(t.start_date) + ' ' + day(t.end_date)).toLowerCase())}"><a class="trip-card" href="${t.running ? '#/' : '#/trip/' + esc(t.trip_id)}">
      <span class="row spread nowrap"><b>${esc(t.tour_name)}</b>${tripChip(t)}</span>
      <span class="small muted">${day(t.start_date)} to ${day(t.end_date)} · ${t.booked} guest${t.booked === 1 ? '' : 's'} booked</span>${icon('down').replace('class="ic"', 'class="ic chev"')}</a></li>`).join('')}</ul></section>`).join('')}`
    : '<section class="card"><h2>No trips yet</h2><p class="muted">When the office assigns you a departure it appears here.</p></section>'}`, 'My trips');
  const q = $('#tq');
  if (q) { const run = () => { const v = q.value.trim().toLowerCase(); let n = 0; app.querySelectorAll('[data-q]').forEach((li) => { const hit = !v || li.dataset.q.includes(v); li.hidden = !hit; if (hit) n++; });
    app.querySelectorAll('section[aria-label]').forEach((sec) => { sec.hidden = ![...sec.querySelectorAll('[data-q]')].some((li) => !li.hidden); });
    $('#tcount').textContent = v ? `${n} of ${list.length} trips` : ''; }; q.addEventListener('input', run); }
}
async function tripView(id) {
  account('trips'); // no bottom-bar tab is "current" on another trip's page (N-15)
  view('<p class="loading">Loading the trip</p>', 'Trip');
  const r = await load('/guide/trips/' + encodeURIComponent(id)); const { trip: t, guests, stops, transport } = r.data;
  if (t.running && t.status !== 'Completed') { location.hash = '#/'; return; }
  const pick = t.pickup_time ? String(t.pickup_time).slice(0, 5) : null;
  const n = guests.reduce((x, g) => x + g.num_travellers, 0);
  view(`<a class="back" href="#/trips">‹ My trips</a><div class="row spread"><h1>${esc(t.tour_name)}</h1>${tripChip(t)}</div>
  <p class="muted">${t.status === 'Completed' ? 'A trip you guided. The plan and guests as they were.' : 'Read only: the plan and guest list to prepare. Milestones and requests open on the first day.'}</p>
  ${savedLine(r.savedAt)}
  <section class="card" aria-labelledby="th"><h2 id="th">Trip</h2>
    <div class="facts"><div class="fact"><span>Dates</span><b>${day(t.start_date)} to ${day(t.end_date)}</b></div><div class="fact"><span>Guests</span><b>${n}</b></div>${pick ? `<div class="fact"><span>First pick-up</span><b>${esc(pick)}</b></div>` : ''}</div>
    ${transportHtml(transport || [])}</section>
  <section class="card" aria-labelledby="mh"><div class="row spread"><h2 id="mh">Plan</h2><span class="chip grey">${stops.length} stops</span></div>
    <div id="ml">${planHtml(stops, { editable: false, showDone: t.status === 'Completed' })}</div></section>
  <section class="card" aria-labelledby="gh"><h2 id="gh">Guests and needs</h2>${guestsHtml(guests, pick)}</section>`, t.tour_name);
}

// ---------- One request ----------
const QUICK = [['On my way, 5 minutes', '5 min'], ['On my way, 10 minutes', '10 min'], ['On my way, 20 minutes', '20 min']];
const QUICK2 = ['I will call you now', 'The jeep is at the hotel entrance'];
const OUTCOME = { solved: 'Send and mark solved', open: 'Send and keep open' };
const reqSig = (r) => JSON.stringify([r.updates.length, r.status, r.waiting_on]);
async function request(ref, quiet = false) {
  if (!quiet) { account('request'); view('<p class="loading">Loading request</p>', ref); }
  let r, savedAt = null;
  try { const x = await load('/guide/requests/' + encodeURIComponent(ref)); r = x.data.request; savedAt = x.savedAt; }
  catch (err) { if (err.cancelled) throw err; view(`<a class="back" href="#/">‹ Today</a><div class="card">${notice(err.status === 404 ? 'This request is no longer with you. The office has it.' : err.status === 0 ? 'No signal, and this request was not saved on this phone yet. Open it again when you have signal.' : err.message)}</div>`, ref); return; }
  const mine = needsMe(r); const name = first(r.contact_name);
  const first_at = r.updates.length ? r.updates[0].created_at : r.created_at;
  view(`<a class="back" href="#/">‹ Today</a>
  <div class="row tags" aria-label="About this request">${r.priority === 'High' || r.priority === 'Urgent' ? `<span class="chip red">${esc(r.priority)}</span>` : ''}<span class="chip grey">${esc(sentence(r.type))}</span><span class="chip grey">${esc(r.channel === 'App' ? 'In the app' : r.channel)}</span><span class="chip ${mine ? '' : 'green'}">${mine ? 'Needs your reply' : r.waiting_on === 'Staff' ? 'You replied, still open' : 'Waiting for the guest'}</span></div>
  <h1>${esc(r.subject)}</h1>
  <p class="muted"><b>${esc(r.contact_name)}</b> · ${when(first_at)}${r.pickup_location ? ' · ' + esc(r.pickup_location) : ''}${r.num_travellers ? ` · ${r.num_travellers} guest${r.num_travellers === 1 ? '' : 's'}` : ''}</p>
  <p class="small muted" id="refs">Request ${esc(r.reference)}${r.booking ? ` · booking ${esc(r.booking)}` : ''}</p>
  ${savedLine(savedAt)}
  <section class="card" aria-label="Conversation"><ul class="msgs">${r.updates.map((u) => `<li><div class="row spread"><b>${u.from_guest ? name : u.automatic ? 'AUC Tours, automatic reply' : 'You'}</b><span class="small muted">${when(u.created_at)}</span></div><p>${esc(u.body)}</p></li>`).join('')}</ul>
    ${r.phone || r.whatsapp ? `<div class="row callrow">${r.phone ? `<a class="btn ghost call" href="tel:${tel(r.phone)}">${icon('phone')}Call ${name}</a>` : ''}${r.whatsapp && r.whatsapp !== r.phone ? `<a class="btn ghost call" href="tel:${tel(r.whatsapp)}">${icon('phone')}WhatsApp number</a>` : ''}</div>` : ''}</section>
  <form class="card" id="rf" novalidate aria-labelledby="rfh"><h2 id="rfh">Reply</h2>
    ${mine ? `<p class="small muted">If it is not solved in ${T ? T.escalate_minutes : 15} minutes, it moves to the office automatically.${r.minutes_left != null ? ` ${r.minutes_left} min left.` : ''}</p>`
      : r.waiting_on === 'Staff' ? `<p class="small muted">You replied and kept it open. If it is not solved by ${takeover(r)}, the office takes over with the whole conversation.</p>` : ''}
    <div class="stack tight"><span class="small muted" id="qmh">On my way, in</span><div class="row" id="quick" role="group" aria-labelledby="qmh">${QUICK.map(([q, l]) => `<button type="button" class="btn ghost small" data-q="${esc(q)}" aria-label="${esc(q)}">${esc(l)}</button>`).join('')}</div>
    <div class="row">${QUICK2.map((q) => `<button type="button" class="btn ghost small" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>
    <div class="field"><label for="rm">Message to ${name}</label><textarea id="rm" rows="3"></textarea><span class="err" id="rm-e" hidden></span></div>
    <div id="rmm"></div><div class="row"><button class="btn" type="submit" data-outcome="solved">${OUTCOME.solved}</button><button class="btn ghost" type="submit" data-outcome="open">${OUTCOME.open}</button><button class="btn ghost" type="button" id="toffice">Pass to office</button></div>
    <p class="small muted">"Solved" asks the guest to confirm. "Keep open" sends your reply and the request stays with you. "Pass to office" hands it to customer care with your message.</p></form>`, r.reference);
  app.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { $('#rm').value = b.dataset.q; $('#rm').focus(); }));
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
  });  // New messages from the guest show by themselves while the request is open; what the guide is typing stays.
  if (quiet || savedAt) return;
  const g = ++gen; let sig = reqSig(r);
  watch({ current: () => g === gen && !stale() && !!$('#rf'), check: async () => {
    if (app.querySelector('#rf button:disabled')) return; // a reply is being sent
    const n = (await call('GET', '/guide/requests/' + encodeURIComponent(ref))).request; const ns = reqSig(n);
    if (ns === sig || g !== gen) return; sig = ns;
    await keepTyping(['#rm'], () => request(ref, true));
  } });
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
  $('#out').addEventListener('click', async () => { closeTips(); try { await call('POST', '/staff/logout'); } catch { /* already ended */ } C.clear(); S.set(null); location.hash = '#/'; route(); });
  wireMySettings(call, me, (st) => { const s = S.get(); S.set({ ...s, staff: { ...s.staff, full_name: st.full_name } }); account('settings'); });
}

// ---------- Router ----------
// Each page load gets a number, so a page's live refresh stops as soon as the guide opens another page (or the same one again).
let gen = 0;
async function route() {
  routeHash = location.hash || '#/'; gen++;
  netBar();
  if (!S.get()) { login(); return; }
  const [, page, a] = (location.hash || '#/').split('/');
  try {
    if (page === 'request') await request(a);
    else if (page === 'trips') await trips();
    else if (page === 'trip' && a) await tripView(a);
    else if (page === 'settings') await settings();
    else await today();
  } catch (e) {
    if (e.cancelled || stale()) return;
    if (e.status === 401) { C.clear(); S.set(null); login(e.message); }
    else view(`<div class="card">${notice(e.message)}<a class="btn ghost" href="#/">Back to today</a></div>`, 'Problem');
  }
}
addEventListener('hashchange', route);
route();
if (Q.get().length) flush();
