// Shared helpers for the traveller app and the staff console.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const egp = (n) => 'EGP ' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const D = (iso) => new Date(iso + 'T12:00:00Z');
export const day = (iso) => D(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const longDay = (iso) => D(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Calls the API; throws an Error carrying the API's own message and status.
export async function api(method, path, body, token, signal) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  // Give up after 20 seconds so a stuck request never leaves a screen loading for ever.
  const ctl = new AbortController(); let late = false;
  const t = setTimeout(() => { late = true; ctl.abort(); }, 20000);
  if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
  let r;
  try { r = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal }); }
  catch (err) {
    if (late) { const e = new Error('This is taking longer than usual. Please try again.'); e.status = 0; e.retry = true; throw e; }
    if (err && err.name === 'AbortError') { const e = new Error('Cancelled'); e.status = -1; e.cancelled = true; throw e; }
    const e = new Error('No connection. Check your internet and try again.'); e.status = 0; e.retry = true; throw e;
  }
  finally { clearTimeout(t); }
  // The body can still be cut off by a page change (abort) after the headers arrived: that is a cancellation, never "no data".
  let data = null;
  try { data = await r.json(); }
  catch (err) {
    if (err && err.name === 'AbortError') {
      if (late) { const e = new Error('This is taking longer than usual. Please try again.'); e.status = 0; e.retry = true; throw e; }
      const e = new Error('Cancelled'); e.status = -1; e.cancelled = true; throw e;
    }
    /* empty body */
  }
  if (!r.ok) { const e = new Error((data && data.error) || 'Something went wrong. Please try again.'); e.status = r.status; e.data = data; throw e; }
  return data;
}

// Each copy gets its own clip id: a repeated id breaks the clip when the first copy is hidden.
let logoN = 0;
export const logo = () => { const id = 'lg' + (++logoN); return `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="${id}"><circle cx="32" cy="32" r="30"/></clipPath></defs><circle cx="32" cy="32" r="30" fill="#FBEFE5"/><g clip-path="url(#${id})"><circle cx="38" cy="30" r="13" fill="#E3B245"/><path d="M0 44 C 14 34, 28 34, 40 40 S 58 47, 64 42 L64 64 L0 64Z" fill="#D2773D"/><path d="M0 52 C 18 44, 32 46, 44 52 S 58 57, 64 54 L64 64 L0 64Z" fill="#1B2F56"/></g><circle cx="32" cy="32" r="30" fill="none" stroke="#1B2F56" stroke-width="2.5"/></svg>`; };

export const notice = (msg, kind = 'bad') => `<p class="note ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${esc(msg)}</p>`;

// Field markup: label above, hint and error under it.
export const field = ({ id, label, type = 'text', value = '', hint = '', attrs = '' }) => `
  <div class="field"><label for="${id}">${esc(label)}</label>
  <input id="${id}" name="${id}" type="${type}" value="${esc(value)}" ${hint ? `aria-describedby="${id}-h"` : ''} ${attrs}>
  ${hint ? `<span class="hint" id="${id}-h">${esc(hint)}</span>` : ''}<span class="err" id="${id}-e" hidden></span></div>`;

export function setErr(id, msg) {
  const i = document.getElementById(id), e = document.getElementById(id + '-e');
  if (!i || !e) return;
  i.setAttribute('aria-invalid', msg ? 'true' : 'false');
  e.hidden = !msg; e.textContent = msg || '';
  const d = [i.getAttribute('aria-describedby') || ''].join(' ').replace(id + '-e', '').trim();
  i.setAttribute('aria-describedby', msg ? (d + ' ' + id + '-e').trim() : d);
}
export const validEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v).trim());

// Clear a field's error as soon as the person changes it.
document.addEventListener('input', (e) => { if (e.target.getAttribute && e.target.getAttribute('aria-invalid') === 'true') setErr(e.target.id, ''); });
export const sentence = (t) => String(t || '').charAt(0) + String(t || '').slice(1).toLowerCase();

// Password field with a "Show" toggle (aria-pressed says whether the password is shown).
export const pwField = ({ id, label, hint = '', attrs = '' }) => `
  <div class="field"><label for="${id}">${esc(label)}</label>
  <div class="pwrow"><input id="${id}" name="${id}" type="password" ${hint ? `aria-describedby="${id}-h"` : ''} ${attrs}><button type="button" class="btn ghost small" data-pwshow="${id}" aria-pressed="false" aria-controls="${id}" aria-label="Show password">Show</button></div>
  ${hint ? `<span class="hint" id="${id}-h">${esc(hint)}</span>` : ''}<span class="err" id="${id}-e" hidden></span></div>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-pwshow]'); if (!b) return;
  const i = document.getElementById(b.dataset.pwshow); if (!i) return;
  const on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
});

// ---------- My settings (staff console and guide app): profile, own password, a copy of my data ----------
// me: { full_name, email, phone, languages, role }. o.languages shows the languages field; o.notes is extra cards (HTML).
export const mySettings = (me, o = {}) => `
  <form class="card" id="mpf" novalidate aria-labelledby="mph"><h2 id="mph">Profile</h2>
    <p class="small muted">${esc(me.full_name)}, ${esc(me.role)}</p>
    <div class="two">
    ${field({ id: 'mn', label: 'Full name', value: me.full_name, attrs: 'autocomplete="name"' })}
    <div class="field"><label for="me-mail">Work email</label><input id="me-mail" value="${esc(me.email)}" disabled aria-describedby="me-mail-h"><span class="hint" id="me-mail-h">Your sign-in. ${me.role === 'Managing Director' ? 'Change it in Admin settings, Staff and roles.' : 'The managing director changes it if needed.'}</span></div>
    ${field({ id: 'mp', label: 'Phone (optional)', type: 'tel', value: me.phone || '', attrs: 'autocomplete="tel"' })}
    ${o.languages ? field({ id: 'ml', label: 'Languages (optional)', value: me.languages || '', hint: 'For example Arabic, English, German' }) : ''}</div>
    <p class="small note" id="mdirty" hidden>Not saved yet. Your changes apply when you save.</p>
    <div id="mpm" aria-live="polite"></div><div class="row"><button class="btn" type="submit">Save changes</button><button class="btn ghost" type="button" id="mcancel" hidden>Cancel</button></div></form>
  <form class="card" id="mpw" novalidate aria-labelledby="mwh"><h2 id="mwh">Password</h2>
    <p class="small muted">Changing it signs you out on your other devices. You stay signed in here.</p>
    ${pwField({ id: 'mc', label: 'Current password', attrs: 'autocomplete="current-password"' })}
    ${pwField({ id: 'mw', label: 'New password', hint: 'At least 10 characters', attrs: 'autocomplete="new-password"' })}
    ${pwField({ id: 'mw2', label: 'New password again', attrs: 'autocomplete="new-password"' })}
    <div id="mwm" aria-live="polite"></div><div class="row"><button class="btn ghost" type="submit">Change password</button></div></form>
  ${o.notes || ''}
  <section class="card" aria-labelledby="mdh"><h2 id="mdh">Privacy and my data</h2>
    <p class="small muted">${esc(o.privacy || 'A copy of your staff record and what you did in the system, as a JSON file. It holds no other person\'s details.')}</p>
    <div class="row"><button class="btn ghost" type="button" id="mdl">Download my data</button></div><div id="mdm" aria-live="polite"></div></section>`;

export function wireMySettings(call, me, onSaved) {
  const keys = ['mn', 'mp', 'ml'].filter((k) => document.getElementById(k));
  const orig = { mn: me.full_name, mp: me.phone || '', ml: me.languages || '' };
  const dirty = () => { const d = keys.some((k) => $('#' + k).value !== orig[k]); $('#mdirty').hidden = !d; $('#mcancel').hidden = !d; if (d) $('#mpm').innerHTML = ''; };
  $('#mpf').addEventListener('input', dirty);
  $('#mcancel').addEventListener('click', () => { keys.forEach((k) => { $('#' + k).value = orig[k]; setErr(k, ''); }); dirty(); $('#mpm').innerHTML = notice('Changes discarded.', 'ok'); $('#mn').focus(); });
  $('#mpf').addEventListener('submit', async (e) => {
    e.preventDefault(); const name = $('#mn').value.trim(), phone = $('#mp').value.trim();
    const errs = { mn: name.length >= 2 ? '' : 'Enter your full name', mp: !phone || /^\+?[\d\s()-]{6,}$/.test(phone) ? '' : 'Use digits, spaces and an optional +' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try {
      const r = await call('PUT', '/staff/me', { full_name: name, phone, languages: $('#ml') ? $('#ml').value.trim() : me.languages });
      Object.assign(orig, { mn: r.staff.full_name, mp: r.staff.phone || '', ml: r.staff.languages || '' }); Object.assign(me, r.staff);
      dirty(); $('#mpm').innerHTML = notice('All changes saved.', 'ok'); onSaved(r.staff);
    } catch (err) { if (err.cancelled) return; $('#mpm').innerHTML = notice(err.message); }
    btn.disabled = false; btn.textContent = 'Save changes';
  });
  $('#mpw').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#mwm').innerHTML = '';
    const cur = $('#mc').value, next = $('#mw').value, again = $('#mw2').value;
    const errs = { mc: cur ? '' : 'Enter your current password', mw: next.length >= 10 ? '' : 'Use at least 10 characters', mw2: next.length < 10 || again === next ? '' : 'The two new passwords do not match' };
    if (!errs.mw && cur && next === cur) errs.mw = 'Choose a password that differs from the current one';
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Changing';
    try {
      const r = await call('POST', '/staff/me/password', { current_password: cur, new_password: next, confirm_password: again });
      ['mc', 'mw', 'mw2'].forEach((k) => { $('#' + k).value = ''; });
      $('#mwm').innerHTML = notice(r.other_sessions_ended ? `Password changed. You were signed out on ${r.other_sessions_ended} other device${r.other_sessions_ended === 1 ? '' : 's'}.` : 'Password changed.', 'ok');
    } catch (err) { if (err.cancelled) return; if (err.data && err.data.field === 'current_password') { setErr('mc', err.message); $('#mc').focus(); } else $('#mwm').innerHTML = notice(err.message); }
    btn.disabled = false; btn.textContent = 'Change password';
  });
  $('#mdl').addEventListener('click', async (e) => {
    const b = e.target; b.disabled = true; b.textContent = 'Preparing your data';
    try {
      const data = await call('GET', '/staff/me/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const l = document.createElement('a'); l.href = url; l.download = 'auc-tours-my-staff-data.json'; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      $('#mdm').innerHTML = notice('Your data was downloaded to this device.', 'ok');
    } catch (err) { if (!err.cancelled) $('#mdm').innerHTML = notice(err.message); }
    b.disabled = false; b.textContent = 'Download my data';
  });
}

// ---------- Icons: one line set for the staff console and guide app (24px, 2px stroke, as the traveller tabs) ----------
const ICONS = {
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/>',
  approve: '<path d="M9 11.5l2.5 2.5L20 5.5"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>',
  heart: '<path d="M20.4 5.6a5 5 0 0 0-7.1 0L12 6.9l-1.3-1.3a5 5 0 0 0-7.1 7.1L12 21l8.4-8.3a5 5 0 0 0 0-7.1z"/><path d="M7 12h2.5l1.5-2.5 2 5 1.5-2.5H17"/>',
  map: '<path d="M3 6.5v14l6-3 6 3 6-3v-14l-6 3-6-3z"/><path d="M9 3.5v14M15 6.5v14"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M20 12c0 1.7-3.6 3-8 3s-8-1.3-8-3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/>',
  phone: '<path d="M21.5 16.4v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.6 3.7 2 2 0 0 1 3.6 1.5h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L7.6 9.4a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 10l-2 2 2 2"/>',
  panelOpen: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M13 10l2 2-2 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  check: '<circle cx="12" cy="12" r="9.5"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  cloud: '<path d="M18 10h-1.3A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/><path d="M9 15l2 2 4-4"/>',
  cloudOff: '<path d="M22.6 17.6A5 5 0 0 0 18 10h-1.3A8 8 0 0 0 9.4 4.1M5 5a8 8 0 0 0 4 15h9a5 5 0 0 0 1.7-.3"/><path d="M1 1l22 22"/>',
  message: '<path d="M4 6h16v10H9l-5 4z"/>',
};
export const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[n] || ''}</svg>`;
// Initials for the account button: "Hassan Omar" gives "HO".
export const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';

// ---------- Coach marks (first-run tips): a spotlight on one real control at a time, as on the traveller app ----------
// steps: [{ at: selector, t: title, p: what it is for }]; steps whose element is not on screen are left out.
// onEnd(how): 'done' after the last tip, 'skip' for Skip or Esc, 'away' when the person leaves the page.
const shown = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
// Tips wait for a quiet moment: if the person clicks or types before a tip is due, it is left for a later page.
let lastAct = 0;
addEventListener('pointerdown', () => { lastAct = Date.now(); }, true);
addEventListener('keydown', () => { lastAct = Date.now(); }, true);
export const busySince = (t0) => lastAct > t0;
export const closeTips = () => { document.querySelectorAll('.tip, .tip-ring').forEach((e) => e.remove()); };
export function coach(steps, onEnd = () => {}) {
  const list = steps.filter((x) => shown(document.querySelector(x.at)));
  if (!list.length) return false;
  closeTips();
  const back = document.activeElement;
  let i = 0, done = false;
  const ring = document.createElement('span'); ring.className = 'tip-ring spot';
  const b = document.createElement('div'); b.className = 'tip'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-labelledby', 'tip-t'); b.setAttribute('aria-describedby', 'tip-p');
  const end = (how) => {
    if (done) return; done = true;
    ring.remove(); b.remove(); removeEventListener('hashchange', away); removeEventListener('resize', place);
    if (how !== 'away') (back && document.contains(back) && back !== document.body ? back : document.querySelector('#pane, #app'))?.focus({ preventScroll: true });
    onEnd(how);
  };
  const away = () => end('away');
  function place() {
    const el = document.querySelector(list[i].at); if (!el) return;
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight, sx = scrollX, sy = scrollY;
    const w = Math.min(320, W - 24); b.style.width = w + 'px';
    Object.assign(ring.style, { left: (r.left + sx - 6) + 'px', top: (r.top + sy - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' });
    const h = b.offsetHeight; b.classList.remove('up', 'down', 'right');
    if (r.left < W * 0.3 && r.width < 300 && r.right + 20 + w < W) { // a menu item on the left: the tip sits beside it
      const top = Math.min(Math.max(12, r.top + r.height / 2 - 28), H - h - 12);
      b.classList.add('right'); b.style.left = (r.right + sx + 18) + 'px'; b.style.top = (top + sy) + 'px';
      b.style.setProperty('--arrow', Math.max(12, Math.min(h - 24, r.top + r.height / 2 - top - 7)) + 'px'); return;
    }
    const left = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), W - w - 12);
    b.style.left = (left + sx) + 'px';
    b.style.setProperty('--arrow', Math.min(Math.max(16, r.left + r.width / 2 - left - 7), w - 30) + 'px');
    if (r.bottom + 18 + h < H || r.top - 18 - h < 0) { b.classList.add('down'); b.style.top = (r.bottom + sy + 18) + 'px'; }
    else { b.classList.add('up'); b.style.top = (r.top + sy - 18 - h) + 'px'; }
  }
  const show = () => {
    const x = list[i], el = document.querySelector(x.at), last = i === list.length - 1;
    if (!el) { end('away'); return; }
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center' });
    b.innerHTML = `<span class="tip-c">Tip ${i + 1} of ${list.length}</span><b id="tip-t">${esc(x.t)}</b><span id="tip-p">${esc(x.p)}</span>
      <span class="tip-f">${last ? '' : '<button type="button" class="linkbtn" data-t="skip">Skip tips</button>'}<span class="tip-sp"></span>${i ? '<button type="button" class="linkbtn" data-t="back">Back</button>' : ''}<button type="button" class="btn small" data-t="next">${last ? 'Done' : 'Next'}</button></span>`;
    place();
    b.querySelector('[data-t=next]').focus({ preventScroll: true });
  };
  b.addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (!t) return; if (t.dataset.t === 'skip') return end('skip'); if (t.dataset.t === 'back') { i = Math.max(0, i - 1); return show(); } if (i === list.length - 1) return end('done'); i++; show(); });
  b.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end('skip'); return; }
    if (e.key !== 'Tab') return; // focus stays in the tip while it is open
    const f = [...b.querySelectorAll('button')]; const at = f.indexOf(document.activeElement);
    e.preventDefault(); f[(at + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
  });
  document.body.append(ring, b);
  addEventListener('hashchange', away); addEventListener('resize', place);
  show();
  return true;
}

// ---------- Live refresh: chats and queues update by themselves while the page is open ----------
// Checks every few seconds while the tab is visible (and at once when it comes back), and stops when the page changes.
export function watch({ every = 5000, current, check }) {
  let busy = false, id = 0;
  const stop = () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  const tick = async () => {
    if (!current()) return stop();
    if (document.hidden || busy) return;
    busy = true; try { await check(); } catch { /* try again on the next tick */ } finally { busy = false; }
  };
  const vis = () => { if (!document.hidden) tick(); };
  id = setInterval(tick, every); document.addEventListener('visibilitychange', vis);
  return stop;
}
// Redraw a page without losing what the person is typing (text, focus, cursor) or, if asked, the scroll position.
export async function keepTyping(sels, render, { keepScroll = true } = {}) {
  const saved = sels.map((s) => { const el = document.querySelector(s); return el && { s, v: el.value, f: document.activeElement === el, a: el.selectionStart, b: el.selectionEnd }; }).filter(Boolean);
  const y = window.scrollY;
  await render();
  if (keepScroll) window.scrollTo(0, y);
  saved.forEach(({ s, v, f, a, b }) => { const el = document.querySelector(s); if (!el) return; if (v) { el.value = v; el.dispatchEvent(new Event('input')); } if (f) { el.focus({ preventScroll: true }); try { el.setSelectionRange(a, b); } catch { /* not a text field */ } } });
}
