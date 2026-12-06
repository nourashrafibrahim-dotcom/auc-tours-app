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
    <div class="field"><label for="me-mail">Work email</label><input id="me-mail" value="${esc(me.email)}" disabled aria-describedby="me-mail-h"><span class="hint" id="me-mail-h">Your sign-in. The managing director changes it if needed.</span></div>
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
