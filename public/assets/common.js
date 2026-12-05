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
  let data = null; try { data = await r.json(); } catch { /* empty body */ }
  if (!r.ok) { const e = new Error((data && data.error) || 'Something went wrong. Please try again.'); e.status = r.status; e.data = data; throw e; }
  return data;
}

export const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="lg"><circle cx="32" cy="32" r="30"/></clipPath></defs><circle cx="32" cy="32" r="30" fill="#FBEFE5"/><g clip-path="url(#lg)"><circle cx="38" cy="30" r="13" fill="#E3B245"/><path d="M0 44 C 14 34, 28 34, 40 40 S 58 47, 64 42 L64 64 L0 64Z" fill="#D2773D"/><path d="M0 52 C 18 44, 32 46, 44 52 S 58 57, 64 54 L64 64 L0 64Z" fill="#1B2F56"/></g><circle cx="32" cy="32" r="30" fill="none" stroke="#1B2F56" stroke-width="2.5"/></svg>`;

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
