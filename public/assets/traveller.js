import { $, esc, egp, day, longDay, api as apiRaw, logo, notice, field, setErr, validEmail, watch, keepTyping } from './common.js';
// AUC Tours traveller app: a phone app (the prototype's screens) that also opens on a laptop as a centred phone-width app.
// Requests belong to the page that started them: leaving the page cancels them, so a slow page never paints over the next one.
let pageCtrl = new AbortController();
const auth = {
  get: () => JSON.parse(localStorage.getItem('auc-account') || 'null'),
  set: (v) => { if (v) localStorage.setItem('auc-account', JSON.stringify(v)); else localStorage.removeItem('auc-account'); },
};
const api = (m, p, b, token = (auth.get() || {}).token) => apiRaw(m, p, b, token, pageCtrl.signal);
const app = $('#app'), top = $('#top'), tabs = $('#tabs');
let timer = null;

let routeHash = '';
const stale = () => (location.hash || '#/') !== routeHash;
const I = { // small line icons
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  explore: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-2 6-4 2 2-6z"/></svg>',
  trips: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M10 6v12"/></svg>',
  msgs: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16v10H9l-5 4z"/></svg>',
  help: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"/><path d="M12 17h.01"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg>',
  cal: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg>',
  people: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 15.5a5 5 0 0 1 5.5 4.5"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l16-8-6 16-3-7z"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>',
  chev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};
// Scene illustrations in the brand colours (no photos are shipped with the app).
const scene = (type, h = 150) => type === 'Health'
  ? `<svg class="scene" viewBox="0 0 390 150" preserveAspectRatio="xMidYMid slice" style="height:${h}px" role="img" aria-label="Red Sea coast at Safaga"><rect width="390" height="150" fill="#FBEFE5"/><circle cx="300" cy="46" r="26" fill="#E3B245"/><path d="M0 80c40-14 80-14 120 0s80 14 120 0 80-14 120 0 30 8 30 8v62H0z" fill="#1B2F56"/><path d="M0 108c40-10 80-10 120 0s80 10 120 0 80-10 120 0l30 4v38H0z" fill="#27467F"/><path d="M0 130c60-8 120-8 180 0s120 8 180 0l30 2v18H0z" fill="#E6D3B8"/></svg>`
  : `<svg class="scene" viewBox="0 0 390 150" preserveAspectRatio="xMidYMid slice" style="height:${h}px" role="img" aria-label="Desert dunes at sunset"><rect width="390" height="150" fill="#FBEFE5"/><circle cx="110" cy="54" r="30" fill="#E3B245"/><path d="M0 96c60-30 120-30 180-6s120 20 210-8v68H0z" fill="#D2773D"/><path d="M0 120c70-24 140-20 210 0s120 14 180-6v36H0z" fill="#8A4318"/><path d="M0 134c80-16 160-14 240 0s100 10 150 0v16H0z" fill="#1B2F56"/></svg>`;

// The screen shell: header (brand or back + title), the screen, and the bottom tabs.
function view(html, title, o = {}) {
  if (stale()) return;
  const back = o.back ? `<a class="iconbtn" href="${o.back}" aria-label="Back" data-back>${I.back}</a>` : '';
  // The bar title is the page's heading only when the screen has no heading of its own (one h1 per screen).
  const tt = /<h1[\s>]/.test(html) ? 'p' : 'h1';
  top.innerHTML = o.title
    ? `<div class="top-in">${back}<${tt} class="top-title">${esc(o.title)}</${tt}>${o.right ? `<span class="top-acts">${o.right}</span>` : ''}</div>`
    : `<div class="top-in"><a class="brand" href="#/" aria-label="AUC Tours">${logo()}<span><b>AUC</b><span>TOURS</span></span></a>
       <span class="top-acts"><a class="iconbtn" href="#/help" aria-label="Help">${I.help}</a><a class="iconbtn" href="#/settings" aria-label="Settings and profile">${I.user}</a></span></div>`;
  top.hidden = o.bare === true;
  tabs.hidden = o.tabs === false;
  app.innerHTML = html;
  document.documentElement.style.setProperty('--tabs-h', tabs.hidden ? '0px' : tabs.offsetHeight + 'px');
  document.title = title ? title + ' · AUC Tours' : 'AUC Tours';
  app.focus({ preventScroll: true }); window.scrollTo(0, 0);
}
const helpBtn = () => `<a class="iconbtn" href="#/help" aria-label="Help">${I.help}</a>`;
const jump = (id) => { const el = document.getElementById(id); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); const f = el.querySelector('h2, button, input'); if (f) f.focus({ preventScroll: true }); } };
const fail = (e) => {
  view(`<div class="pad stack">${notice(e.message)}${e.retry || !e.status || e.status >= 500 ? '<button class="btn" type="button" id="retry">Try again</button>' : ''}<a class="btn ghost" href="#/">Back to tours</a></div>`, 'Problem', { title: 'Problem', back: '#/' });
  const b = $('#retry'); if (b) b.addEventListener('click', () => route());
};
const stars = (n) => `<span class="stars" aria-label="${n} out of 5">${'★'.repeat(Math.round(n))}${'☆'.repeat(5 - Math.round(n))}</span>`;
// A guest's last booking stays on the device so My trips and Messages open without typing.
// Every booking and request made or found on this device is remembered too (reference and email only), so a guest
// without an account sees their trips in My trips and our replies in Messages without typing anything again.
const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const kept = {
  trips: () => LS('auc-bookings', []), reqs: () => LS('auc-requests', []),
  trip: (ref, email, name) => { if (!ref || !email) return; const l = kept.trips().filter((x) => x.ref !== ref); l.unshift({ ref, email, ...(name ? { name } : {}) }); localStorage.setItem('auc-bookings', JSON.stringify(l.slice(0, 20))); },
  req: (ref, email) => { if (!ref || !email) return; const l = kept.reqs().filter((x) => x.ref !== ref); l.unshift({ ref, email }); localStorage.setItem('auc-requests', JSON.stringify(l.slice(0, 30))); },
  drop: (ref) => localStorage.setItem('auc-bookings', JSON.stringify(kept.trips().filter((x) => x.ref !== ref))),
  forget: () => { ['auc-bookings', 'auc-requests', 'auc-booking', 'auc-read'].forEach((k) => localStorage.removeItem(k)); },
  // When the guest last read each request (reference -> time), for the "new reply" marks and the Messages dot.
  read: (ref) => { const m = LS('auc-read', {}); m[ref] = new Date().toISOString(); localStorage.setItem('auc-read', JSON.stringify(m)); },
  unread: (ref, at) => !!at && at > (LS('auc-read', {})[ref] || ''),
  name: (ref) => (kept.trips().find((x) => x.ref === ref) || {}).name || '',
};
const saved = { get: () => LS('auc-booking', null), set: (v) => { localStorage.setItem('auc-booking', JSON.stringify(v)); if (v) { kept.trip(v.ref, v.email, v.name); kept.req(v.rq, v.email); } } };
if (saved.get() && !kept.trips().length) { const v = saved.get(); kept.trip(v.ref, v.email); kept.req(v.rq, v.email); } // bookings remembered before this list existed
const me = () => (auth.get() || {}).me || null;
const myEmail = () => (me() || {}).email || (saved.get() || {}).email || '';
let RULES = null;
const rules = async () => RULES || (RULES = Object.fromEntries((await api('GET', '/settings', undefined, undefined)).settings.map((x) => [x.name, x.value])));
const policyLine = (r) => r && r.full_refund_days != null ? `Free cancellation until ${r.full_refund_days} days before. After that, ${r.partial_refund_percent}% back until ${r.partial_refund_hours} hours before, nothing after that.` : 'The refund depends on how close to the trip you cancel.';
// The cancellation terms for one date (audit N-02), worked out by the API from the live settings: "Free cancellation"
// only while that date's free window is still open, otherwise the refund that applies now. Never a blanket claim.
const termsKind = (ct) => !ct ? null : ct.refund_percent_now >= 100 ? 'free' : ct.refund_percent_now > 0 ? 'partial' : 'none';
const termsChip = (ct) => ({ free: () => `<span class="chip green">${I.check}Free cancellation until ${day(ct.free_until_day)}</span>`,
  partial: () => `<span class="chip grey">${ct.partial_percent}% back if you cancel</span>`, none: () => '<span class="chip grey">No refund if you cancel</span>' }[termsKind(ct)] || (() => ''))();
// [headline, detail] for a date's terms.
const termsText = (ct) => {
  const k = termsKind(ct); if (!k) return null;
  const free = `${ct.free_until_time} on ${day(ct.free_until_day)}`, part = `${ct.partial_until_time} on ${day(ct.partial_until_day)}`;
  if (k === 'free') return [`Free cancellation until ${free}`, `Cancel by then for a full refund. After that, ${ct.partial_percent}% back until ${part}, nothing after that.`];
  if (k === 'partial') return [`This date is within ${ct.full_refund_days} days: ${ct.partial_percent}% back if you cancel`, `The free cancellation time has passed. Cancel before ${part} to get ${ct.partial_percent}% back. After that there is no refund.`];
  return ['No refund if you cancel', `This date starts within ${ct.partial_refund_hours} hours, so cancelling it gets no refund.`];
};
const kind = (t) => t.tour_type === 'Health' ? 'Health trip' : 'Desert safari';
const nights = (t) => t.tour_type === 'Health' ? `${t.duration_days} days` : t.duration_days > 1 ? `${t.duration_days - 1} night${t.duration_days === 2 ? '' : 's'}` : '1 day';

// ---------- First run: four intro slides, then "What brings you here?" (the prototype's onboarding) ----------
const SLIDES = [
  { h: 'Your desert safari or health trip starts here', p: 'AUC Tours plans and looks after your trip in Egypt, from your first question to your journey home.', art: `<svg role="img" aria-label="Drawing: a winding route over the dunes to a pin by an oasis, under a setting sun" viewBox="0 0 300 240" style="width: 100%; height: auto; display: block"><circle cx="156" cy="104" r="54" fill="#E3B245" class="fl"></circle><circle cx="150" cy="98" r="54" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<path d="M0 150 C 50 126 100 126 150 142 S 250 170 300 140 L300 240 L0 240Z" fill="#FBEFE5" class="fl"></path>
<path d="M0 148 C 50 124 100 124 150 140 S 250 168 300 138" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M0 186 C 60 166 130 170 190 182 S 270 196 300 186 L300 240 L0 240Z" fill="#D2773D" class="fl"></path>
<path d="M0 184 C 60 164 130 168 190 180 S 270 194 300 184" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M0 218 C 80 206 180 208 300 220 L300 240 L0 240Z" fill="#1B2F56" class="fl"></path>
<path d="M26 216 C 70 200 110 204 150 190 S 206 170 234 163" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9" class="fl"></path>
<ellipse cx="238" cy="163" rx="11" ry="3.5" fill="#1B2F56" fill-opacity="0.22" class="fl"></ellipse>
<path d="M241 163 C 227 145 225 133 229 127 C 233 117 249 117 253 127 C 257 133 255 145 241 163 Z" fill="#1B2F56" class="fl"></path>
<path d="M238 160 C 224 142 222 130 226 124 C 230 114 246 114 250 124 C 254 130 252 142 238 160 Z" fill="#D2773D" class="fl"></path>
<path d="M238 160 C 224 142 222 130 226 124 C 230 114 246 114 250 124 C 254 130 252 142 238 160 Z" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path><circle cx="238" cy="130" r="6" fill="#FFFFFF" class="fl"></circle><circle cx="238" cy="130" r="6" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<path d="M52 148 C 54 128 58 112 60 100" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M60 100 C 48 94 38 98 32 108 M60 100 C 72 92 84 96 90 104 M60 100 C 54 88 44 84 36 86 M60 100 C 68 88 78 84 86 88" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M230 40 l0 12 M224 46 l12 0 M40 50 l0 10 M35 55 l10 0" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path></svg>` },
  { h: 'Real seats, real prices', p: 'Every date shows how many seats are left and the price per person, with fees included.', art: `<svg role="img" aria-label="Drawing: a jeep in the dunes with a 4 seats left tag" viewBox="0 0 300 240" style="width: 100%; height: auto; display: block"><circle cx="236" cy="64" r="26" fill="#E3B245" class="fl"></circle><circle cx="230" cy="58" r="26" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<path d="M0 172 C 60 140 120 142 170 160 S 260 192 300 166 L300 240 L0 240Z" fill="#FBEFE5" class="fl"></path>
<path d="M0 168 C 60 138 120 140 170 158 S 260 188 300 162" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M0 206 C 70 184 140 188 200 202 S 270 216 300 206 L300 240 L0 240Z" fill="#D2773D" class="fl"></path>
<path d="M0 204 C 70 182 140 186 200 200 S 270 214 300 204" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M74 152 L74 124 Q76 118 84 118 L132 118 L148 102 L180 102 Q186 102 188 108 L194 124 L202 126 Q208 128 208 134 L208 152 Z" fill="#FFFFFF" class="fl"></path>
<path d="M74 152 L74 124 Q76 118 84 118 L132 118 L148 102 L180 102 Q186 102 188 108 L194 124 L202 126 Q208 128 208 134 L208 152 Z" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M138 118 L150 106 L178 106 L184 120 Z" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path><path d="M74 136 L208 136" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="102" cy="156" r="14" fill="#1B2F56" class="fl"></circle><circle cx="182" cy="156" r="14" fill="#1B2F56" class="fl"></circle>
<circle cx="102" cy="156" r="5" fill="#FFFFFF" class="fl"></circle><circle cx="182" cy="156" r="5" fill="#FFFFFF" class="fl"></circle>
<path d="M34 128 L56 128 M28 140 L52 140 M38 116 L56 116" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M40 38 L98 38 L114 56 L98 74 L40 74 Q32 74 32 66 L32 46 Q32 38 40 38 Z" fill="#E3B245" class="fl" transform="translate(4 4)"></path>
<path d="M40 38 L98 38 L114 56 L98 74 L40 74 Q32 74 32 66 L32 46 Q32 38 40 38 Z" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="102" cy="56" r="3.5" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<text x="44" y="61" font-family="Figtree, sans-serif" font-weight="800" font-size="15" fill="#1B2F56" class="fl">4 left</text>
<path d="M150 30 l0 12 M144 36 l12 0 M268 120 l0 10 M263 125 l10 0" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path></svg>` },
  { h: 'Book in minutes, no phone call', p: 'Pick a date, pay by card and get your confirmation straight away.', art: `<svg role="img" aria-label="Drawing: a phone showing a confirmed booking" viewBox="0 0 300 240" style="width: 100%; height: auto; display: block"><path d="M60 60 C 90 20 210 18 244 60 C 280 104 262 196 200 212 C 140 228 58 214 44 160 C 34 120 40 88 60 60 Z" fill="#FBEFE5" class="fl"></path>
<rect x="118" y="34" width="90" height="168" rx="16" fill="#1B2F56" class="fl" transform="translate(6 6)"></rect>
<rect x="118" y="34" width="90" height="168" rx="16" fill="#FFFFFF" class="fl"></rect>
<rect x="118" y="34" width="90" height="168" rx="16" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></rect>
<path d="M148 46 L178 46" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="167" cy="114" r="28" fill="#E3B245" class="fl"></circle><circle cx="163" cy="110" r="28" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<path d="M150 110 l9 10 l18 -21" fill="none" stroke="#1B2F56" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M136 160 L190 160 M136 174 L176 174" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="74" cy="96" r="24" fill="#FFFFFF" class="fl"></circle><circle cx="74" cy="96" r="24" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<path d="M74 82 L74 96 L86 102" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M232 60 l10 -10 M240 80 l14 0 M228 40 l4 -14" fill="none" stroke="#D2773D" stroke-width="3.5" stroke-linecap="round" pathLength="1" class="ln"></path>
<path d="M88 150 l-10 8 M96 168 l-14 2" fill="none" stroke="#D2773D" stroke-width="3.5" stroke-linecap="round" pathLength="1" class="ln"></path>
<circle cx="246" cy="150" r="5" fill="#E3B245" class="fl"></circle><circle cx="56" cy="190" r="4" fill="#D2773D" class="fl"></circle></svg>` },
  { h: 'We are with you the whole trip', p: 'Message us or your guide any time. Every message gets a reference, so nothing is lost.', art: `<svg role="img" aria-label="Drawing: a guide by a tent and campfire, with a chat bubble" viewBox="0 0 300 240" style="width: 100%; height: auto; display: block"><path d="M0 204 C 80 196 200 196 300 204" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="40" cy="40" r="3" fill="#E3B245" class="fl"></circle><circle cx="110" cy="24" r="2.5" fill="#1B2F56" class="fl"></circle><circle cx="270" cy="34" r="3" fill="#E3B245" class="fl"></circle>
<path d="M34 200 L84 116 L134 200 Z" fill="#D2773D" class="fl" transform="translate(5 3)"></path>
<path d="M34 200 L84 116 L134 200 Z" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path><path d="M84 116 L72 200 M84 116 L98 200" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M148 200 L176 186 M148 186 L176 200" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M162 184 C 150 172 160 160 162 150 C 168 162 178 168 170 182 C 168 186 164 186 162 184 Z" fill="#E3B245" class="fl"></path>
<path d="M162 184 C 150 172 160 160 162 150 C 168 162 178 168 170 182" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="226" cy="104" r="15" fill="#FFFFFF" class="fl"></circle><circle cx="226" cy="104" r="15" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></circle>
<path d="M204 92 C 214 86 238 86 248 92" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path><path d="M212 90 C 214 78 238 78 240 90" fill="#E3B245" class="fl"></path><path d="M212 90 C 214 78 238 78 240 90" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M206 200 C 206 150 214 128 226 122 C 238 128 246 150 246 200" fill="#1B2F56" class="fl"></path>
<path d="M240 136 C 254 128 260 112 262 98" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<path d="M96 30 h86 q12 0 12 12 v26 q0 12 -12 12 h-58 l-14 12 v-12 h-14 q-12 0 -12 -12 v-26 q0 -12 12 -12z" fill="#1B2F56" class="fl" transform="translate(5 5)"></path>
<path d="M96 30 h86 q12 0 12 12 v26 q0 12 -12 12 h-58 l-14 12 v-12 h-14 q-12 0 -12 -12 v-26 q0 -12 12 -12z" fill="#FFFFFF" class="fl"></path>
<path d="M96 30 h86 q12 0 12 12 v26 q0 12 -12 12 h-58 l-14 12 v-12 h-14 q-12 0 -12 -12 v-26 q0 -12 12 -12z" fill="none" stroke="#1B2F56" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="ln"></path>
<circle cx="118" cy="55" r="4" fill="#D2773D" class="fl"></circle><circle cx="138" cy="55" r="4" fill="#D2773D" class="fl"></circle><circle cx="158" cy="55" r="4" fill="#D2773D" class="fl"></circle></svg>` }
];
const CHOICES = [
  { k: 'safari', t: 'Plan a desert safari', d: 'White Desert, Siwa, the Western Desert', icon: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>' },
  { k: 'health', t: 'Plan a health trip', d: 'Black sand therapy and wellness in Safaga', icon: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.7-2.5 2-2.5 4"/><path d="M12 17h.01"/>' },
  { k: 'booked', t: 'I already booked', d: 'Find my trip and message my guide', icon: '<path d="M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z"/>' },
  { k: 'looking', t: 'Just looking around', d: 'Browse every tour first', icon: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>' },
];
const seen = () => localStorage.setItem('auc-seen', '1');
function intro(n) {
  n = Math.min(4, Math.max(1, +n || 1)); const x = SLIDES[n - 1];
  view(`<div class="intro">
    <div class="row spread"><span class="brand" role="img" aria-label="AUC Tours">${logo()}<span><b>AUC</b><span>TOURS</span></span></span><a class="linkbtn" href="#/" id="skip">Skip</a></div>
    <div class="intro-body"><div class="art">${x.art}</div>
      <span class="step-of">${n} of 4</span><h1>${esc(x.h)}</h1><p class="lead">${esc(x.p)}</p></div>
    <div class="dots" aria-hidden="true">${SLIDES.map((_, i) => `<span class="${i === n - 1 ? 'on' : ''}"></span>`).join('')}</div>
    <a class="btn big" href="${n < 4 ? '#/start/' + (n + 1) : '#/start/choose'}">${n < 4 ? 'Next' : 'Get started'}</a></div>`, 'Welcome', { bare: true, tabs: false });
  $('#skip').addEventListener('click', () => { seen(); tipSet(null); });
}
function choose() {
  view(`<div class="intro">
    <span class="brand" role="img" aria-label="AUC Tours">${logo()}<span><b>AUC</b><span>TOURS</span></span></span>
    <div class="stack"><h1>What brings you to AUC Tours?</h1><p class="muted">We'll show you the right tours and a quick tour of the app. You can change this later.</p></div>
    <fieldset class="choices"><legend class="sr">What brings you here</legend>${CHOICES.map((c) => `
      <label class="choice"><input type="radio" name="why" value="${c.k}"><span class="ci"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${c.icon}</svg></span>
        <span class="ct"><b>${esc(c.t)}</b><span class="small muted">${esc(c.d)}</span></span><span class="ck" aria-hidden="true">${I.check}</span></label>`).join('')}</fieldset>
    <div class="stack"><button class="btn big" type="button" id="go" disabled aria-describedby="go-h">Continue</button><span class="small muted center" id="go-h">Choose one to continue</span>
      <a class="linkbtn center" href="#/signin" id="have">I have an account: sign in</a></div></div>`, 'What brings you here', { bare: true, tabs: false });
  let pick = '';
  app.querySelectorAll('input[name=why]').forEach((r) => r.addEventListener('change', () => { pick = r.value; $('#go').disabled = false; $('#go-h').hidden = true; }));
  $('#have').addEventListener('click', () => { seen(); tipSet(null); });
  $('#go').addEventListener('click', () => {
    seen();
    if (pick === 'booked') { tipSet(null); location.hash = '#/signin?to=' + encodeURIComponent('#/trip'); return; }
    tipSet(pick); tourFilter = pick === 'safari' ? 'safari' : pick === 'health' ? 'health' : 'all'; location.hash = '#/';
  });
}

// Shown after signing out, as in the prototype (Settings > Log out opens Welcome).
function welcome() {
  view(`<div class="welcome">
    <div class="brand big">${logo()}<span><b>AUC</b><span>TOURS</span></span></div>
    ${scene('Desert', 170)}
    <h1>Desert safaris and health trips, without the busy phone line</h1>
    <ul class="benefits">
      <li><span class="tick">${I.check}</span><span><b>See real seats and prices</b><br><span class="muted">Every date shows what is left. Prices are per person, fees included.</span></span></li>
      <li><span class="tick">${I.check}</span><span><b>Book and pay in minutes</b><br><span class="muted">No phone call, no waiting for an email back.</span></span></li>
      <li><span class="tick">${I.check}</span><span><b>Reach us any time</b><br><span class="muted">Before, during and after your trip, in one conversation.</span></span></li>
    </ul>
    <div class="stack">
      <a class="btn" href="#/" id="w-explore">Explore tours</a>
      <a class="btn ghost" href="#/signin">Sign in or create an account</a>
      <p class="small muted center">You can browse and book without an account.</p>
    </div></div>`, 'Welcome', { bare: true, tabs: false });
  seen();
}

// ---------- First-run tips: small bubbles that point at one control at a time, as in the prototype ----------
// The choice on "What brings you here?" decides which tips the Tours screen shows. Each screen shows its tips once.
const TIPS = {
  'tours-safari': [
    { at: '.tcard .chips .chip', t: 'Seats are live', p: "What you see is what's left on that date, so there is no need to call and check." },
    { at: '.filters', t: 'Narrow it down', p: 'Switch between desert safaris and health trips.' },
    { at: '#tabs [data-nav="messages"]', t: 'Every reply in one place', p: 'Messages from us and from your guide land here.' }],
  'tours-health': [
    { at: '.filter[data-f="health"]', t: 'Health trips', p: 'Tap here to see black sand therapy and wellness programs in Safaga.' },
    { at: '#top [aria-label="Help"]', t: 'Ask our health team', p: 'Questions about a condition go to trained staff only. Tap Help, then Ask a health question.' }],
  'tours-looking': [
    { at: '.search', t: 'Search any tour', p: 'Type a place, like Siwa or Safaga.' },
    { at: '.filters', t: 'Filter the list', p: 'Show only safaris or health trips.' },
    { at: '#top [aria-label="Settings and profile"]', t: 'Your profile and settings', p: 'Edit your details, change your password or sign out.' }],
  tour: [
    { at: '.dates, #d', t: 'Pick a date', p: 'Each date shows the seats left. Full dates cannot be booked.' },
    { at: '#policy', t: 'Know the rules first', p: 'Cancellation terms are shown here, again before you pay, and in your confirmation.' },
    { at: '#rv', t: 'Read real reviews', p: 'Reviews come from travellers who took this trip, with our replies.' }],
  checkout: [
    { at: '#hold', t: 'Your seats are held', p: 'Once you continue to payment, nobody else can take them while the timer runs, so take your time with the form.' },
    { at: '#lead', t: 'No account needed', p: 'Book as a guest. Your confirmation and booking number appear in My trips.' }],
  trip: [
    { at: '#bh', t: 'Trip updates show here first', p: 'Weather, a new pick-up time or a cancelled date. If something changes, your options appear here.' },
    { at: '#guide', t: 'Meet your guide', p: 'During your trip your guide answers first. If they cannot fix it, our office takes over.' },
    { at: '#hh', t: 'Help in one tap', p: 'Pick what is wrong and we open a request with your booking attached.' }],
};
const tipsDone = () => JSON.parse(localStorage.getItem('auc-tips-done') || '[]');
const tipSet = (v) => { if (v) localStorage.setItem('auc-tipset', v); else localStorage.setItem('auc-tipset', 'none'); localStorage.setItem('auc-tips-done', '[]'); };
function tips(key) {
  const set = localStorage.getItem('auc-tipset');
  if (!set || set === 'none' || tipsDone().includes(key)) return;
  const list = (TIPS[key] || []).filter((x) => document.querySelector(x.at));
  if (!list.length) return;
  const mark = () => localStorage.setItem('auc-tips-done', JSON.stringify([...tipsDone(), key]));
  const frame = $('.frame'); let i = 0; const here = routeHash;
  const close = () => { document.querySelectorAll('.tip, .tip-ring').forEach((e) => e.remove()); removeEventListener('hashchange', close); };
  addEventListener('hashchange', close);
  const showTip = () => {
    close(); addEventListener('hashchange', close);
    if (here !== routeHash || i >= list.length) { if (i >= list.length) mark(); return; }
    const x = list[i], el = document.querySelector(x.at); if (!el) { i++; return showTip(); }
    el.scrollIntoView({ block: 'center' });
    const fr = frame.getBoundingClientRect(), r = el.getBoundingClientRect();
    const ring = document.createElement('span'); ring.className = 'tip-ring';
    Object.assign(ring.style, { left: (r.left - fr.left - 6) + 'px', top: (r.top - fr.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' });
    const b = document.createElement('div'); b.className = 'tip'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', `Tip ${i + 1} of ${list.length}: ${x.t}`);
    const last = i === list.length - 1;
    b.innerHTML = `<span class="tip-c">${i + 1} of ${list.length}</span><b>${esc(x.t)}</b><span>${esc(x.p)}</span>
      <span class="tip-f">${last ? '' : '<button type="button" class="linkbtn" data-t="skip">Skip tips</button>'}<button type="button" class="btn small" data-t="next">${last ? 'Got it' : 'Next'}</button></span>`;
    frame.append(ring, b);
    const below = r.bottom + 180 < innerHeight;
    const left = Math.min(Math.max(12, r.left - fr.left + r.width / 2 - 150), fr.width - 312);
    b.style.left = left + 'px';
    if (below) { b.style.top = (r.bottom - fr.top + 14) + 'px'; b.classList.add('down'); } else { b.style.top = (r.top - fr.top - 14 - b.offsetHeight) + 'px'; b.classList.add('up'); }
    b.style.setProperty('--arrow', Math.min(Math.max(16, r.left - fr.left + r.width / 2 - left - 7), 280) + 'px');
    b.querySelector('[data-t=next]').focus({ preventScroll: true });
    b.addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (!t) return; if (t.dataset.t === 'skip') { localStorage.setItem('auc-tipset', 'none'); close(); return; } i++; showTip(); });
    b.addEventListener('keydown', (e) => { if (e.key === 'Escape') { mark(); close(); } });
  };
  setTimeout(showTip, 250);
}

// ---------- Sign in or create account ----------
async function signin(mode = 'in') {
  const q = new URLSearchParams(location.hash.split('?')[1] || ''); const to = q.get('to') || '#/trip';
  if (me()) { location.hash = to; return; }
  const create = mode === 'up';
  view(`<h1 class="h-page">${create ? 'Create your account' : 'Welcome back'}</h1>
  <div class="seg" role="tablist" aria-label="Sign in or create account">
    <a role="tab" aria-selected="${!create}" href="#/signin${to !== '#/trip' ? '?to=' + encodeURIComponent(to) : ''}">Sign in</a>
    <a role="tab" aria-selected="${create}" href="#/create${to !== '#/trip' ? '?to=' + encodeURIComponent(to) : ''}">Create account</a></div>
  <form class="card" id="af" novalidate>
    ${create ? field({ id: 'an', label: 'Full name', value: (q.get('name') || '').slice(0, 80), attrs: 'autocomplete="name"' }) : ''}
    ${field({ id: 'ae', label: 'Email', type: 'email', value: (q.get('email') || '').slice(0, 200), attrs: 'autocomplete="email"' })}
    ${field({ id: 'ap', label: 'Password', type: 'password', hint: create ? 'At least 8 characters' : '', attrs: `autocomplete="${create ? 'new-password' : 'current-password'}"` })}
    ${create ? field({ id: 'aph', label: 'WhatsApp number (optional)', type: 'tel', hint: 'So your guide or our office can call or message you during your trip', attrs: 'autocomplete="tel"' }) : ''}
    ${create ? `<div id="claimw" hidden>${field({ id: 'abr', label: 'Booking reference', value: (q.get('ref') || '').slice(0, 20), hint: 'It starts with AT- and is in your booking confirmation', attrs: 'autocapitalize="characters" autocomplete="off"' })}</div>` : ''}
    <div id="am"></div>
    <button class="btn" type="submit">${create ? 'Create account' : 'Sign in'}</button>
    ${create ? '<p class="small muted">Booked as a guest before? Use the same email and one of your booking references, and your trips appear.</p>' : ''}
  </form>
  <section class="card soft"><b>Why sign in?</b><p class="small muted">See your bookings, message us and your guide, and check in faster next time. Booked as a guest? Create an account with the same email and one of your booking references, and your trips appear.</p></section>
  <p class="center"><a href="#/" class="linkbtn">Continue without an account</a></p>`, create ? 'Create account' : 'Sign in', { title: 'Your account', back: '#/', tabs: false });
  $('#af').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#am').innerHTML = '';
    const email = $('#ae').value.trim(), pw = $('#ap').value, name = create ? $('#an').value.trim() : '';
    const claim = create && !$('#claimw').hidden, ref = claim ? $('#abr').value.trim().toUpperCase() : '';
    const errs = { an: !create || name.length >= 2 ? '' : 'Enter your full name', ae: validEmail(email) ? '' : 'Enter an email address like name@example.com', ap: pw.length >= (create ? 8 : 1) ? '' : (create ? 'Use at least 8 characters' : 'Enter your password'),
      abr: !claim || /^AT-?[A-Z0-9]+$/.test(ref) ? '' : 'Enter a booking reference like AT-4201' };
    Object.entries(errs).forEach(([k, m]) => { if ($('#' + k)) setErr(k, m); });
    const bad = Object.keys(errs).find((k) => errs[k] && $('#' + k)); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = create ? 'Creating your account' : 'Signing in';
    try {
      const r = create ? await api('POST', '/account', { name, email, password: pw, phone: $('#aph').value.trim() || null, ...(claim ? { booking_reference: ref.replace(/^AT-?/, 'AT-') } : {}) }, null) : await api('POST', '/account/login', { email, password: pw }, null);
      auth.set({ token: r.token, me: r.tourist }); localStorage.setItem('auc-seen', '1'); location.hash = to;
    } catch (err) {
      btn.disabled = false; btn.textContent = create ? 'Create account' : 'Sign in';
      if (err.cancelled) return;
      // This email booked with us before without an account: one of its booking references shows it is theirs.
      if (create && err.data && err.data.claim === 'booking') {
        if (claim) { setErr('abr', err.message); $('#abr').focus(); return; }
        $('#claimw').hidden = false; $('#am').innerHTML = notice(err.message, ''); $('#abr').focus(); return;
      }
      $('#am').innerHTML = notice(err.message) + (create && err.status === 409 ? `<p class="small"><a href="#/signin${to !== '#/trip' ? '?to=' + encodeURIComponent(to) : ''}">Sign in with this email</a></p>` : '');
    }
  });
}

// ---------- Tours ----------
let tourFilter = 'all', tourQuery = '', tourSort = 'date';
// A trip AUC Tours cancelled that still needs the traveller's choice: banner on Tours and a dot on the My trips tab.
function tripAlertDots() { tripAlert(true); }
// A guest without an account: the bookings and requests remembered on this device, requests with new replies first.
async function guestData() {
  const one = async (fn) => { try { return await fn(); } catch (e) { if (e.cancelled) throw e; return null; } };
  const bookings = (await Promise.all(kept.trips().map((k) => one(async () => ({ ...(await api('GET', `/bookings/${encodeURIComponent(k.ref)}?email=${encodeURIComponent(k.email)}`)).booking, _email: k.email }))))).filter(Boolean);
  const reqs = [];
  bookings.forEach((b) => (b.requests || []).forEach((x) => { if (!reqs.some((y) => y.reference === x.reference)) reqs.push({ ...x, email: b._email, booking: b.reference, tour_name: b.tour_name }); }));
  const extra = kept.reqs().filter((k) => !reqs.some((x) => x.reference === k.ref));
  (await Promise.all(extra.map((k) => one(async () => {
    const { request: r } = await api('GET', `/requests/${encodeURIComponent(k.ref)}?email=${encodeURIComponent(k.email)}`);
    const last = r.updates.filter((u) => !u.from_guest && !u.automatic).pop();
    return { reference: r.reference, subject: r.subject, status: r.status, waiting_on: r.waiting_on, created_at: r.created_at, last_reply_at: last ? last.created_at : null, email: k.email, booking: r.booking, tour_name: r.tour };
  })))).filter(Boolean).forEach((x) => reqs.push(x));
  const at = (x) => String(x.last_reply_at || x.created_at);
  reqs.sort((a, b) => (kept.unread(b.reference, b.last_reply_at) - kept.unread(a.reference, a.last_reply_at)) || at(b).localeCompare(at(a)));
  return { bookings, reqs };
}
const msgDot = (unread) => { const mt = tabs.querySelector('[data-nav="messages"]'); mt.classList.toggle('dot', unread); mt.setAttribute('aria-label', unread ? 'Messages, new message' : 'Messages'); };
async function tripAlert(dotsOnly) {
  const here = routeHash; let hit = null;
  try {
    if (me()) { const { bookings } = await api('GET', '/account/bookings'); hit = bookings.find((x) => x.status === 'Confirmed' && x.trip_status === 'Cancelled'); }
    else if (kept.trips().length || kept.reqs().length) { const { bookings, reqs } = await guestData(); hit = bookings.find((b) => b.trip_cancelled && b.trip_cancelled.choice_open) || null; msgDot(reqs.some((x) => kept.unread(x.reference, x.last_reply_at))); }
  } catch { return; }
  if (me()) { try { const { latest } = await api('GET', '/account/latest'); const seen = localStorage.getItem('auc-msgs-seen') || '';
    const mt = tabs.querySelector('[data-nav="messages"]'), unread = !!latest && latest > seen; mt.classList.toggle('dot', unread); mt.setAttribute('aria-label', unread ? 'Messages, new message' : 'Messages'); } catch { /* the dot is a hint only */ } }
  const tab = tabs.querySelector('[data-nav="trip"]'); tab.classList.toggle('dot', !!hit);
  tab.setAttribute('aria-label', hit ? 'My trips, trip update waiting' : 'My trips');
  if (dotsOnly || !hit || here !== routeHash || $('#tal')) return;
  app.querySelector('.h-page').insertAdjacentHTML('beforebegin', `<a class="note bad row nowrap spread linkplain tal" id="tal" href="#/trip/${esc(hit.reference)}/update"><span><b>Trip update: ${day(hit.start_date)} is cancelled</b><br><span class="small">Choose a new date or a full refund.</span></span>${I.chev}</a>`);
}
// Date filter state (prototype: "Any date" opens a month calendar; pick a first and a last day).
let dateFrom = '', dateTo = '', calMonth = '';
const iso = (d) => d.toISOString().slice(0, 10);
const shortDay = (s) => new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateLabel = () => !dateFrom ? 'Any date' : dateTo && dateTo !== dateFrom ? `${shortDay(dateFrom)} to ${shortDay(dateTo)}` : shortDay(dateFrom);
const inDates = (d) => !dateFrom || (d.start_date >= dateFrom && d.start_date <= (dateTo || dateFrom));
async function explore() {
  view(`<h1 class="h-page">Tours from Cairo</h1><p class="sr" role="status">Loading tours</p><ul class="tlist pad" aria-hidden="true">${'<li class="tcard skel"><span class="sk-img"></span><span class="sk-l"></span><span class="sk-l short"></span></li>'.repeat(3)}</ul>`, 'Tours');
  const [{ tours }, r] = await Promise.all([api('GET', '/tours'), rules().catch(() => ({}))]);
  const tourDays = new Set(tours.flatMap((t) => t.departures.map((d) => d.start_date)));
  const today = iso(new Date());
  const render = () => {
    const q = tourQuery.trim().toLowerCase();
    const list = tours.map((t) => ({ t, dep: dateFrom ? t.departures.find(inDates) : t.next_departure }))
      .filter(({ t, dep }) => (tourFilter === 'all' || (tourFilter === 'health') === (t.tour_type === 'Health')) && (!q || [t.name, t.destination, t.summary].join(' ').toLowerCase().includes(q)) && (!dateFrom || dep))
      .sort((a, b) => tourSort === 'low' ? a.t.price_per_person - b.t.price_per_person : tourSort === 'high' ? b.t.price_per_person - a.t.price_per_person
        : tourSort === 'rated' ? (b.t.rating || 0) - (a.t.rating || 0) : String((a.dep || {}).start_date || '9999').localeCompare(String((b.dep || {}).start_date || '9999')));
    $('#cnt').textContent = `${list.length} tour${list.length === 1 ? '' : 's'}${dateFrom ? ' on your dates' : ''}`;
    $('#list').innerHTML = list.length ? list.map(({ t, dep }) => `<li><a class="tcard" href="#/tour/${esc(t.code)}">
        ${scene(t.tour_type)}
        <span class="kind">${kind(t)}</span>
        <span class="tname">${esc(t.name)}</span>
        <span class="small muted">${nights(t)}${t.pickup_note ? ' · ' + esc(t.pickup_note) : ''}</span>
        <span class="chips">${dep ? `<span class="chip">${dep.seats_left} seats left</span>` : '<span class="chip grey">No dates yet</span>'}${dep ? termsChip(dep.cancel_terms) : ''}${t.review_count ? `<span class="chip gold">${stars(t.rating)} ${t.rating}</span>` : ''}</span>
        <span class="row spread"><span class="small muted">${dep ? `${dateFrom ? 'On your dates' : 'Next'}: ${day(dep.start_date)}` : 'Dates coming soon'}</span><span><b class="pr">${egp(t.price_per_person)}</b> <span class="small muted">per person</span></span></span>
      </a></li>`).join('')
      : `<li class="card soft"><b>${dateFrom && !q ? 'No tours on these dates.' : `No tours match "${esc(tourQuery)}"${dateFrom ? ' on these dates' : ''}.`}</b><span class="small muted">${dateFrom ? 'Try other dates, ' : 'Try a place like Siwa or Safaga, '}or <a href="#/ask?topic=Question about a trip">ask us</a>.</span></li>`;
  };
  const cal = () => {
    const m = new Date((calMonth || (dateFrom || today).slice(0, 7)) + '-01T12:00:00Z'); calMonth = iso(m).slice(0, 7);
    const first = (m.getUTCDay() + 6) % 7, days = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate();
    const cells = Array.from({ length: first }, () => '<span></span>').concat(Array.from({ length: days }, (_, i) => {
      const d = `${calMonth}-${String(i + 1).padStart(2, '0')}`, past = d <= today, on = dateFrom && d >= dateFrom && d <= (dateTo || dateFrom);
      return `<button type="button" class="cd${tourDays.has(d) ? ' has' : ''}${on ? ' on' : ''}" data-d="${d}" ${past ? 'disabled' : ''} aria-pressed="${!!on}" aria-label="${new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}${tourDays.has(d) ? ', tours leave' : ''}">${i + 1}</button>`;
    })).join('');
    const prevOk = calMonth > today.slice(0, 7);
    $('#calp').innerHTML = `<div class="row spread nowrap"><button type="button" class="iconbtn" id="cpv" aria-label="Previous month" ${prevOk ? '' : 'disabled'}>‹</button><b aria-live="polite">${m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><button type="button" class="iconbtn" id="cnx" aria-label="Next month">›</button></div>
      <div class="cgrid" aria-hidden="true">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((x) => `<span class="cw">${x}</span>`).join('')}</div>
      <div class="cgrid" role="group" aria-label="Days">${cells}</div>
      <p class="small muted" id="chint">${!dateFrom ? 'Pick your first day. Underlined days have tours leaving.' : !dateTo ? 'Now pick your last day, or show tours for this day.' : `${shortDay(dateFrom)} to ${shortDay(dateTo)}.`}</p>
      <div class="row"><button type="button" class="btn ghost" id="cclr">Clear</button><button type="button" class="btn" id="cshow">Show tours</button></div>`;
    $('#cpv').addEventListener('click', () => { const x = new Date(calMonth + '-01T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() - 1); calMonth = iso(x).slice(0, 7); cal(); });
    $('#cnx').addEventListener('click', () => { const x = new Date(calMonth + '-01T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1); calMonth = iso(x).slice(0, 7); cal(); });
    app.querySelectorAll('.cd:not([disabled])').forEach((b) => b.addEventListener('click', () => {
      const d = b.dataset.d;
      if (!dateFrom || dateTo) { dateFrom = d; dateTo = ''; } else if (d < dateFrom) { dateTo = dateFrom; dateFrom = d; } else dateTo = d;
      cal(); const again = app.querySelector(`.cd[data-d="${d}"]`); if (again) again.focus();
    }));
    $('#cclr').addEventListener('click', () => { dateFrom = dateTo = ''; cal(); close(); });
    $('#cshow').addEventListener('click', close);
  };
  const close = () => { $('#calp').hidden = true; const b = $('#dbtn'); b.setAttribute('aria-expanded', 'false'); b.querySelector('span').textContent = dateLabel(); b.setAttribute('aria-pressed', String(!!dateFrom)); render(); b.focus(); };
  view(`<h1 class="h-page">Tours from Cairo</h1><p class="lede pad muted">Desert safaris and health trips with live seats. Prices are per person, all fees included. Tap a tour for its dates and details.</p>
  <div class="pad stack">
    <label class="search"><span class="sr">Search tours</span><input id="q" type="search" placeholder="Search by place or tour" value="${esc(tourQuery)}" autocomplete="off"></label>
    <div class="filters" role="group" aria-label="Tour type">${[['all', 'All'], ['safari', 'Desert safaris'], ['health', 'Health trips']].map(([k, l]) => `<button type="button" class="filter" aria-pressed="${tourFilter === k}" data-f="${k}">${l}</button>`).join('')}
      <button type="button" class="filter" id="dbtn" aria-expanded="false" aria-controls="calp" aria-pressed="${!!dateFrom}">${I.cal}<span>${esc(dateLabel())}</span></button></div>
    <div class="card cal stack" id="calp" hidden></div>
    <div class="row spread nowrap sortrow"><p class="small muted" id="cnt" role="status"></p>
      <span class="sortby"><label for="ts" class="small muted">Sort</label><select id="ts">${[['date', 'Soonest date'], ['low', 'Price, low to high'], ['high', 'Price, high to low'], ['rated', 'Best rated']].map(([k, l]) => `<option value="${k}" ${tourSort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></span></div></div>
  <ul class="tlist pad" id="list"></ul>`, 'Tours');
  render();
  tips('tours-' + (localStorage.getItem('auc-tipset') || 'none'));
  tripAlert();
  $('#q').addEventListener('input', (e) => { tourQuery = e.target.value; render(); });
  $('#ts').addEventListener('change', (e) => { tourSort = e.target.value; render(); });
  app.querySelectorAll('.filter[data-f]').forEach((b) => b.addEventListener('click', () => { tourFilter = b.dataset.f; app.querySelectorAll('.filter[data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b)); render(); }));
  $('#dbtn').addEventListener('click', () => { const p = $('#calp'); if (!p.hidden) return close(); p.hidden = false; $('#dbtn').setAttribute('aria-expanded', 'true'); cal(); const f = p.querySelector('.cd.on, .cd.has:not([disabled]), .cd:not([disabled])'); if (f) f.focus(); });
}

// ---------- Tour details ----------
async function tour(code) {
  view('<p class="loading pad">Loading tour</p>', 'Tour', { title: 'Tour details', back: '#/' });
  const [{ tour: t }, r] = await Promise.all([api('GET', '/tours/' + encodeURIComponent(code)), rules().catch(() => ({}))]);
  const q = new URLSearchParams(location.hash.split('?')[1] || ''); const moveRef = q.get('move');
  view(`${scene(t.tour_type, 180)}
  <section class="pad stack">
    <div id="shared"></div>
    <span class="kind">${kind(t)} · ${esc(t.destination)}</span>
    <h1>${esc(t.name)}</h1>
    ${t.review_count ? `<button type="button" class="inline-link linkplain" data-jump="rv">${stars(t.rating)} ${t.rating} · read ${t.review_count} review${t.review_count === 1 ? '' : 's'}</button>` : ''}
    <div class="facts"><div class="fact"><span>Length</span><b>${t.duration_days} days</b></div><div class="fact"><span>Group</span><b>Up to ${t.max_capacity}</b></div><div class="fact"><span>Starts</span><b>${esc(t.pickup_note)}</b></div></div>
  </section>
  <section class="pad stack" aria-labelledby="d"><h2 id="d">Pick a date</h2>
    ${t.departures.length ? `<div class="dates" role="radiogroup" aria-labelledby="d">${t.departures.map((d) => `
      <button type="button" class="date" role="radio" aria-checked="false" data-trip="${d.trip_id}" ${d.seats_left ? '' : 'disabled'}
        aria-label="${day(d.start_date)}, ${d.seats_left ? d.seats_left + ' seats left' : 'full'}"><span>${day(d.start_date).split(' ')[0]}</span><b>${day(d.start_date).split(' ').slice(1).join(' ')}</b><span>${d.seats_left ? d.seats_left + ' seats left' : 'Full'}</span></button>`).join('')}</div>`
      : '<p class="card soft">New tour: dates are coming soon. <a href="#/ask?topic=Question about a trip">Ask us to hear first when they open.</a></p>'}
  </section>
  <section class="pad"><div class="card soft row nowrap" id="policy" aria-live="polite"><span class="tick">${I.check}</span><span><b>Cancellation terms</b><br><span class="small muted">${policyLine(r)} Pick a date to see what applies to it. You see this again before you pay.</span></span></div></section>
  <section class="pad stack" aria-labelledby="i"><h2 id="i">Itinerary</h2>
    ${itinHtml(t.itinerary)}</section>
  ${t.included.length ? `<section class="pad stack" aria-labelledby="inc"><h2 id="inc">What's included</h2><ul class="ticks">${t.included.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
  ${t.not_included.length ? `<section class="pad stack" aria-labelledby="exc"><h2 id="exc">Not included</h2><ul class="ticks">${t.not_included.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
  <section class="pad stack" aria-labelledby="st"><h2 id="st">Where it starts</h2><p class="row nowrap"><span class="tick">${I.pin}</span><span>${esc(t.pickup_note)}</span></p></section>
  ${t.good_to_know ? `<section class="pad stack" aria-labelledby="k"><h2 id="k">Good to know</h2><p>${esc(t.good_to_know)}</p></section>` : ''}
  <section class="pad stack" aria-labelledby="rv"><h2 id="rv">Reviews</h2>
    ${t.reviews.length ? `<ul class="msgs">${t.reviews.map((v) => `<li><div class="row spread"><b>${esc(v.author_name)} ${stars(v.rating)}</b><span class="small muted">${day(v.posted_at.slice(0, 10))}</span></div><p>${esc(v.review_text)}</p>
      ${v.reply_text ? `<div class="note ok"><b>Reply from AUC Tours</b><br>${esc(v.reply_text)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="muted">No reviews yet. Guests can write one after their trip.</p>'}</section>
  <section class="pad stack">
    <a class="inline-link" href="#/ask?topic=Question about a trip">${I.help} Ask a question about this tour</a>
    ${t.tour_type === 'Health' ? `<a class="inline-link" href="#/health">${I.lock} Ask our health team first, privately</a>` : ''}
  </section>
  <div class="actbar"><div><b class="pr">${egp(t.price_per_person)}</b><br><span class="small muted">per person · <span id="bk-h">pick a date</span></span></div>
    <button class="btn" type="button" id="book" disabled>${moveRef ? 'Move my booking here' : 'Book now'}</button></div>`, t.short_name, { title: t.short_name, back: moveRef ? '#/trip/' + moveRef : '#/', right: `<button type="button" class="iconbtn" id="share" aria-label="Share this tour">${I.share}</button>` + helpBtn(), tabs: false });
  // Share: the phone's own share sheet where there is one, otherwise copy the link.
  $('#share').addEventListener('click', async () => {
    const url = location.origin + location.pathname + '#/tour/' + encodeURIComponent(code);
    if (navigator.share) { try { await navigator.share({ title: t.name, text: `${t.name} with AUC Tours`, url }); } catch { /* closed without sharing */ } return; }
    try { await navigator.clipboard.writeText(url); $('#shared').innerHTML = notice('Link copied. Paste it anywhere to share this tour.', 'ok'); }
    catch { $('#shared').innerHTML = notice('Copy this link to share the tour: ' + url, ''); }
  });
  app.querySelectorAll('.date').forEach((b) => b.addEventListener('click', () => {
    app.querySelectorAll('.date').forEach((x) => x.setAttribute('aria-checked', 'false'));
    b.setAttribute('aria-checked', 'true');
    const a = $('#book'); a.disabled = false; a.dataset.go = moveRef ? `#/trip/${moveRef}?move=${b.dataset.trip}` : `#/book/${code}/${b.dataset.trip}`;
    $('#bk-h').textContent = b.getAttribute('aria-label').split(',')[0];
    const tt = termsText((t.departures.find((d) => d.trip_id === b.dataset.trip) || {}).cancel_terms);
    if (tt) $('#policy').outerHTML = policyCard(tt, b.getAttribute('aria-label').split(',')[0]);
  }));
  $('#book').addEventListener('click', (e) => { if (e.currentTarget.dataset.go) location.hash = e.currentTarget.dataset.go; });
  tips('tour');
}

// The terms for the chosen date: a green tick while cancellation is free, a plain note once it is not.
const policyCard = ([h, d], date) => { const free = h.startsWith('Free'); return `<div class="card ${free ? 'soft' : 'note'} row nowrap" id="policy" aria-live="polite">${free ? `<span class="tick">${I.check}</span>` : ''}<span><b>${esc(h)}</b><br><span class="small ${free ? 'muted' : ''}">${date ? `For ${esc(date)}. ` : ''}${esc(d)}</span></span></div>`; };

// The plan under one heading per day (Day 1, Day 2...), not "Day 1" on every row.
const byDay = (list) => { const g = []; list.forEach((x) => { const last = g[g.length - 1]; if (!last || last.d !== x.day_label) g.push({ d: x.day_label, items: [x] }); else last.items.push(x); }); return g; };
const itinHtml = (list) => `<div class="days">${byDay(list).map((x) => `<section class="dayg"><h3 class="dayh">${esc(x.d)}</h3><ol class="steps nodays">${x.items.map((st) => `<li><div><b>${esc(st.title)}</b><span class="muted">${esc(st.detail || '')}</span></div></li>`).join('')}</ol></section>`).join('')}</div>`;

// ---------- Booking details (checkout) ----------
const stepsBar = (n) => `<ol class="bsteps" aria-label="Booking steps">${['Date', 'Your details', 'Payment'].map((s, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? 'aria-current="step"' : ''}><span>${i < n ? I.check : i + 1}</span>${s}</li>`).join('')}</ol>`;
const tripLine = (name, date, n, pick) => `<div class="card soft row nowrap"><span class="tick">${I.cal}</span><span><b>${esc(name)}</b><br><span class="small muted">${day(date)} · ${n} traveller${n === 1 ? '' : 's'} · ${esc(pick)}</span></span></div>`;
// Country codes for the WhatsApp number (the prototype's picker). A number typed with + keeps its own code.
const CODES = [['Egypt', '+20'], ['United Kingdom', '+44'], ['Germany', '+49'], ['France', '+33'], ['Italy', '+39'], ['Spain', '+34'], ['Netherlands', '+31'], ['United States', '+1'], ['Canada', '+1'], ['Saudi Arabia', '+966'], ['United Arab Emirates', '+971'], ['Kuwait', '+965'], ['Japan', '+81'], ['China', '+86'], ['India', '+91'], ['Russia', '+7'], ['Australia', '+61'], ['Other: type + and the code', '']];
async function checkout(code, tripId) {
  view('<p class="loading pad">Loading</p>', 'Book your tour', { title: 'Book your tour', back: '#/tour/' + code, tabs: false });
  const [{ tour: t }, r] = await Promise.all([api('GET', '/tours/' + encodeURIComponent(code)), rules().catch(() => ({}))]);
  const dep = t.departures.find((d) => d.trip_id === tripId);
  if (!dep) return view(`<div class="pad">${notice('That date is no longer open. Pick another date.')}<a class="btn ghost" href="#/tour/${esc(code)}">Back to the tour</a></div>`, 'Book your tour', { title: 'Book your tour', back: '#/tour/' + code, tabs: false });
  const max = Math.min(dep.seats_left, 8); let n = 1; const m = me(); const health = t.tour_type === 'Health';
  const others = () => Array.from({ length: n - 1 }, (_, i) => field({ id: 'tn' + (i + 1), label: `Traveller ${i + 2}, full name`, attrs: 'autocomplete="off"' })).join('');
  view(`${stepsBar(1)}
  <div class="pad stack">
  ${tripLine(t.short_name, dep.start_date, n, t.pickup_note)}
  <p class="row nowrap small" id="hold"><span class="tick">${I.clock}</span><span>Your seats are held for ${r.hold_minutes || 15} minutes once you continue to payment.</span></p>
  <form id="f" novalidate class="stack">
    <div class="card"><div class="row spread nowrap"><span><b>Travellers</b><br><span class="small muted">Adults, 12 and over · ${dep.seats_left} seats left</span></span>
      <span class="stepper"><button type="button" id="minus" aria-label="One traveller fewer">−</button><b id="ncount" aria-live="polite">1</b><button type="button" id="plus" aria-label="One traveller more">+</button></span></div></div>
    <fieldset id="lead"><legend>Lead traveller</legend>
      ${m ? `<p class="small muted">Signed in as ${esc(m.email)}.</p>` : '<p class="small muted">No account needed. Already booked with us? <a href="#/signin?to=' + encodeURIComponent(location.hash) + '">Sign in to fill this in</a>.</p>'}
      ${field({ id: 'tn0', label: 'Full name', value: m ? m.full_name : '', attrs: 'autocomplete="name"' })}
      ${field({ id: 'em', label: 'Email', type: 'email', value: m ? m.email : '', hint: m ? '' : 'Your confirmation and booking reference appear in My trips under this email.', attrs: 'autocomplete="email"' + (m ? ' readonly' : '') })}
      <div class="field"><label for="ph">Mobile number</label><span class="hint" id="ph-h">For trip updates and to reach your guide</span>
        <div class="row nowrap phone"><label class="sr" for="cc">Country code</label><select id="cc" autocomplete="tel-country-code">${CODES.map(([c, k]) => `<option value="${k}" ${k === '+20' ? 'selected' : ''}>${k ? k + ' ' : ''}${esc(c)}</option>`).join('')}</select>
        <input id="ph" name="ph" type="tel" inputmode="tel" autocomplete="tel-national" aria-describedby="ph-h ph-e" value="${esc(m && m.phone ? m.phone : '')}"></div><span class="err" id="ph-e" hidden></span></div>
      <label class="check"><input type="checkbox" id="wsame" checked aria-controls="waw"> <span>Same number for WhatsApp</span></label>
      <div id="waw" hidden>${field({ id: 'wa', label: 'WhatsApp number', type: 'tel', hint: 'Start with + and the country code', attrs: 'inputmode="tel" autocomplete="off"' })}</div>
      ${field({ id: 'pk', label: t.tour_type === 'Health' ? 'Flight number or arrival time (optional)' : 'Your hotel in Cairo (optional)', hint: 'You can add or change it later in My trips' })}
      <div class="field"><label for="nt">Anything we should know? (optional)</label><span class="hint" id="nt-h">Food needs, mobility, a celebration. Your guide and our office see this note, so ${health ? 'put health details in the private box below' : 'keep health details for a private health question'}.</span>
        <textarea id="nt" rows="3" maxlength="1000" aria-describedby="nt-h"></textarea></div>
      ${health ? '' : '<a class="inline-link small" href="#/health">' + I.lock + ' Ask our health team a question privately</a>'}
      <a class="inline-link small" href="#/privacy">How we use your details: privacy notice</a></fieldset>
    ${health ? `<fieldset id="hd" aria-describedby="hd-h"><legend>Health details for our doctor (optional)</legend>
      <p class="small" id="hd-h">Conditions, medicines or anything the doctor should know before your first session. Only our trained health team reads it, never your guide. It is stored encrypted, and you can ask us to delete it at any time. You can also add it later from My trips.</p>
      <div class="field"><label for="md">Your health details</label><textarea id="md" rows="4" maxlength="3000"></textarea><span class="err" id="md-e" hidden></span></div>
      <label class="check"><input type="checkbox" id="mdc"><span>I agree that AUC Tours stores these health details for my trip, seen only by trained health staff (<a href="#/privacy">privacy notice</a>).</span></label><span class="err" id="mdc-e" hidden></span></fieldset>` : ''}
    <fieldset id="others" ${n > 1 ? '' : 'hidden'}><legend>Other travellers</legend><div id="names" class="stack">${others()}</div></fieldset>
    <section class="card" aria-labelledby="s"><h2 id="s">Price</h2><div class="summary">
      <div><span><span id="nx">1</span> × ${egp(t.price_per_person)} per person</span><span id="sub">${egp(t.price_per_person)}</span></div>
      <div><span class="muted">Taxes and fees</span><span>Included</span></div>
      <div class="total"><span>Total</span><span id="tot">${egp(t.price_per_person)}</span></div></div></section>
    ${(() => { const tt = termsText(dep.cancel_terms); const free = !tt || tt[0].startsWith('Free');
      return `<section class="card ${free ? 'soft' : 'note'} row nowrap" id="policy" aria-labelledby="polh">${free ? `<span class="tick">${I.check}</span>` : ''}<span class="small"><b id="polh">${esc(tt ? tt[0] : policyLine(r))}</b><br>${tt ? esc(tt[1]) + ' ' : ''}If we cancel or move your trip, you choose a new date or a full refund. <a href="#/terms">Read the full booking terms</a></span></section>`; })()}
    <div id="msg"></div>
    <div class="actbar"><button class="btn wide" type="submit">Continue to payment</button></div>
  </form></div>`, 'Book your tour', { title: 'Book your tour', back: '#/tour/' + code, tabs: false });
  const setN = (v) => { n = Math.min(max, Math.max(1, v)); $('#ncount').textContent = n; $('#nx').textContent = n; $('#sub').textContent = egp(n * t.price_per_person); $('#tot').textContent = egp(n * t.price_per_person);
    const keep = [...app.querySelectorAll('#names input')].map((i) => i.value); $('#names').innerHTML = others(); keep.forEach((v, i) => { const el = $('#tn' + (i + 1)); if (el) el.value = v; }); $('#others').hidden = n === 1; $('#minus').disabled = n === 1; $('#plus').disabled = n === max; };
  $('#wsame').addEventListener('change', (e) => { $('#waw').hidden = e.target.checked; if (e.target.checked) setErr('wa', ''); else $('#wa').focus(); });
  $('#minus').addEventListener('click', () => setN(n - 1)); $('#plus').addEventListener('click', () => setN(n + 1)); setN(1);
  tips('checkout');
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault(); let ok = true;
    const travellers = Array.from({ length: n }, (_, i) => { const v = $('#tn' + i).value.trim(); setErr('tn' + i, v ? '' : (i ? 'Enter this traveller\'s full name' : 'Enter your full name')); if (!v) ok = false; return v; });
    const email = $('#em').value.trim(); setErr('em', validEmail(email) ? '' : 'Enter an email address like name@example.com'); if (!validEmail(email)) ok = false;
    const raw = $('#ph').value.trim(); const phone = raw.startsWith('+') ? raw : `${$('#cc').value} ${raw.replace(/^0+/, '')}`;
    const phOk = /^\+?[\d\s()-]{6,}$/.test(raw) && raw.replace(/\D/g, '').length >= 6 && (raw.startsWith('+') || $('#cc').value);
    setErr('ph', phOk ? '' : raw && !raw.startsWith('+') && !$('#cc').value ? 'Type + and your country code before the number' : 'Enter your mobile number, like 100 123 4567'); if (!phOk) ok = false;
    const wa = $('#wsame').checked ? null : $('#wa').value.trim(); const waOk = wa === null || (/^\+[\d\s()-]{6,}$/.test(wa) && wa.replace(/\D/g, '').length >= 6);
    setErr('wa', waOk ? '' : 'Enter your WhatsApp number with + and the country code'); if (!waOk) ok = false;
    // Health details: optional, but only with the consent box ticked, and only sent to the health team (encrypted there).
    const md = health ? $('#md').value.trim() : '';
    if (health) { setErr('md', !md || md.length >= 10 ? '' : 'Write a sentence or two, or leave it empty'); setErr('mdc', !md || $('#mdc').checked ? '' : 'Tick the box so we can store your health details, or leave them out'); if ((md && md.length < 10) || (md && !$('#mdc').checked)) ok = false; }
    if (!ok) { app.querySelector('[aria-invalid="true"]').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Holding your seats';
    try {
      const b = await api('POST', '/bookings', { email, trip_id: tripId, travellers, phone, whatsapp: wa, pickup: $('#pk').value.trim() || null, notes: $('#nt').value.trim() || null });
      saved.set({ ref: b.reference, email, name: travellers[0] });
      if (md) { try { await api('POST', '/health-questions', { topic: 'Medical details for my booking', question: md, name: travellers[0], email, reference: b.reference, reply_by: 'App and email', consent: true }); }
        catch (err) { if (err.cancelled) throw err; sessionStorage.setItem('auc-hd-' + b.reference, '1'); /* My trip asks again: nothing is lost but the text */ } }
      location.hash = '#/pay/' + b.reference;
    } catch (err) { if (err.cancelled) return; $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Continue to payment'; }
  });
}

// ---------- Payment ----------
const luhn = (n) => [...n].reverse().reduce((t, c, i) => { let d = +c; if (i % 2) { d *= 2; if (d > 9) d -= 9; } return t + d; }, 0) % 10 === 0;
const expOk = (v) => { const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(v); if (!m || +m[1] < 1 || +m[1] > 12) return false; const now = new Date(); return 2000 + +m[2] > now.getFullYear() || (2000 + +m[2] === now.getFullYear() && +m[1] >= now.getMonth() + 1); };
async function pay(ref) {
  const s = saved.get(); const email = (s && s.ref === ref) ? s.email : (kept.trips().find((x) => x.ref === ref) || {}).email || myEmail();
  if (!email) return view(`<div class="pad">${notice('This payment page has expired. Find your booking in My trips.')}<a class="btn ghost" href="#/trip">Go to My trips</a></div>`, 'Payment', { title: 'Book your tour', back: '#/trip', tabs: false });
  view('<p class="loading pad">Loading payment</p>', 'Payment', { title: 'Book your tour', back: '#/trip', tabs: false });
  const [{ booking: b }, r] = await Promise.all([api('GET', `/bookings/${ref}?email=${encodeURIComponent(email)}`), rules().catch(() => ({}))]);
  if (b.status === 'Confirmed') { location.hash = '#/trip/' + ref + '?paid=1'; return; }
  if (b.status !== 'Held') return view(`<div class="pad">${notice('Your seat hold ran out, so the seats were released. Please book again.')}<a class="btn ghost" href="#/tour/${esc(b.tour_code)}">Back to the tour</a></div>`, 'Payment', { title: 'Book your tour', back: '#/tour/' + b.tour_code, tabs: false });
  const declined = b.payment_status === 'Declined';
  let declines = declined ? 1 : 0; // a second decline in a row gets its own wording
  view(`${stepsBar(2)}
  <div class="pad stack">
  ${tripLine(b.tour_name, b.start_date, b.num_travellers, b.pickup_location || 'pick-up to confirm')}
  ${declined ? `<div class="note bad" role="alert"><b>Your bank declined this card.</b> Nothing was charged and your seats are still held for <span id="left">..:..</span>. Try another card, or call your bank.</div>`
    : `<p class="row nowrap small" role="timer"><span class="tick">${I.clock}</span><span>Your seats are held for <b id="left">..:..</b> while you pay.</span></p>`}
  <form id="f" novalidate class="stack">
    <fieldset><legend>Pay by card</legend>
      ${field({ id: 'cn', label: 'Card number', attrs: 'inputmode="numeric" autocomplete="cc-number" maxlength="19"' })}
      <div class="pair">
      ${field({ id: 'ex', label: 'Expiry', hint: 'MM/YY', attrs: 'inputmode="numeric" autocomplete="cc-exp" maxlength="5"' })}
      <div class="field"><div class="labelrow"><label for="cv">Security code</label><button type="button" class="helpbtn" id="cvhelp" aria-expanded="false" aria-controls="cvinfo" aria-label="What is the security code?">${I.help}</button></div>
        <input id="cv" name="cv" type="text" aria-describedby="cv-h" inputmode="numeric" autocomplete="cc-csc" maxlength="4"><span class="hint" id="cv-h">3 or 4 digits</span><span class="err" id="cv-e" hidden></span></div></div>
      <div class="note small" id="cvinfo" hidden><b>The security code</b> is the 3 digits printed on the back of your card, next to the signature strip. On American Express cards it is the 4 digits on the front, above the card number. It is only used to check the card and is not kept.</div>
      ${field({ id: 'nm', label: 'Name on card', attrs: 'autocomplete="cc-name"' })}
      <p class="small muted row nowrap"><span class="tick">${I.lock}</span><span>Paid securely. AUC Tours never sees your full card number.</span></p></fieldset>
    <fieldset><label class="check"><input type="checkbox" id="agree"> <span>I have read the <a href="#/terms">cancellation and refund terms</a>: ${b.cancel_terms ? esc(termsText(b.cancel_terms).join('. ').replace(/\.$/, '')) + '.' : policyLine(r)} If we cancel or move your trip, you choose a new date or a full refund.</span></label><span class="err" id="agree-e" hidden></span></fieldset>
    <div id="msg"></div>
    <div class="actbar"><div><span class="small muted">Total for ${b.num_travellers} traveller${b.num_travellers === 1 ? '' : 's'}</span><br><b class="pr">${egp(b.total_amount)}</b></div><button class="btn" type="submit">${I.lock} Pay ${egp(b.total_amount)}</button></div>
  </form></div>`, 'Payment', { title: 'Book your tour', back: '#/tour/' + b.tour_code, tabs: false });
  if (declined) setErr('cn', 'Declined by your bank. Check the number or use another card.');
  const end = new Date(b.hold_expires_at).getTime();
  const tick = () => { const ms = end - Date.now(); if (ms <= 0) { clearInterval(timer); route(); return; } const mm = Math.floor(ms / 60000), sec = Math.floor(ms / 1000) % 60; const el = $('#left'); if (el) el.textContent = mm + ':' + String(sec).padStart(2, '0'); };
  tick(); timer = setInterval(tick, 1000);
  $('#cn').addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 16); e.target.value = d.replace(/(\d{4})(?=\d)/g, '$1 '); });
  $('#ex').addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; });
  // Security-code help (D-pay): a toggle, so the explanation is readable without hovering.
  $('#cvhelp').addEventListener('click', (e) => { const b = e.currentTarget, open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); $('#cvinfo').hidden = !open; });
  $('#cv').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const card = $('#cn').value.replace(/\s/g, ''), name = $('#nm').value.trim(), exp = $('#ex').value.trim(), cvc = $('#cv').value.trim();
    const errs = {
      cn: /^\d{16}$/.test(card) && luhn(card) ? '' : 'Enter the 16-digit card number shown on your card',
      ex: expOk(exp) ? '' : 'Enter a future expiry date as MM/YY',
      cv: /^\d{3,4}$/.test(cvc) ? '' : 'Enter the 3 or 4-digit security code',
      nm: name ? '' : 'Enter the name shown on the card',
      agree: $('#agree').checked ? '' : 'Tick the box to accept the cancellation and refund terms',
    };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Paying';
    try { await api('POST', `/bookings/${ref}/pay`, { email, card_number: card }); clearInterval(timer); location.hash = '#/trip/' + ref + '?paid=1'; }
    catch (err) { if (err.status === 402) { declines += 1; $('#msg').innerHTML = declines > 1
        ? `<div class="note bad" role="alert"><b>This card was declined again.</b> Nothing was charged and your seats are still held. Please use a different card, or <a href="#/contact">contact us</a> and we will help you finish the booking.</div>`
        : `<div class="note bad" role="alert"><b>Your bank declined this card.</b> Nothing was charged and your seats are still held. Try another card, or call your bank.</div>`;
        setErr('cn', declines > 1 ? 'Declined again. Use a different card.' : 'Declined by your bank. Check the number or use another card.'); $('#cn').value = ''; $('#cn').focus(); } else $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.innerHTML = I.lock + ' Pay ' + egp(b.total_amount); }
  });
}

// ---------- My trips ----------
const chipFor = (b) => b.status === 'Held' ? ['Waiting for payment', ''] : b.status === 'Confirmed' && b.trip_status === 'Cancelled' ? ['Trip cancelled', 'red'] : b.status === 'Confirmed' && b.trip_status === 'Running' ? ['On the trip', 'green'] : b.status === 'Confirmed' && b.trip_status === 'Completed' ? ['Finished', 'grey'] : b.status === 'Confirmed' ? ['Booked', 'green'] : [b.status, 'grey'];
const signInCard = (what) => `<section class="card soft stack"><h2>Sign in to see your ${what}</h2><p class="small muted">Booked as a guest? Sign in or create an account with the same email and your trips appear.</p><div class="row"><a class="btn" href="#/signin?to=${encodeURIComponent(location.hash || '#/trip')}">Sign in</a><a class="btn ghost" href="#/create?to=${encodeURIComponent(location.hash || '#/trip')}">Create account</a></div></section>`;
// My trips: tabs for upcoming and past; trips on now come first. Signed in, from the account; otherwise the
// bookings made or found on this device, with "Find another booking" and an offer to keep them with an account.
let tripsTab = 'up';
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const tripState = (b) => ({ ...b, trip_status: b.trip_status || (b.trip_cancelled ? 'Cancelled' : (b.progress && b.progress.finished) || b.end_date < cairoToday() ? 'Completed' : b.progress || (b.status === 'Confirmed' && b.start_date <= cairoToday()) ? 'Running' : null) });
const tripCard = (b) => { const [label, cls] = chipFor(b); return `<li><a class="trip-card" href="#/trip/${esc(b.reference)}">
      <span class="row spread nowrap"><b>${esc(b.tour_name)}</b><span class="chip ${cls}">${label}</span></span>
      <span class="small muted">${day(b.start_date)}${b.end_date !== b.start_date ? ' to ' + day(b.end_date) : ''} · ${b.num_travellers} traveller${b.num_travellers === 1 ? '' : 's'}</span>
      <span class="small muted">Booking ${esc(b.reference)}</span>${I.chev}</a></li>`; };
function tripLists(bookings) {
  const today = cairoToday();
  const live = (b) => !['Cancelled', 'Moved'].includes(b.status) && b.trip_status !== 'Cancelled';
  const now = bookings.filter((b) => live(b) && b.start_date <= today && b.end_date >= today && b.trip_status !== 'Completed');
  const up = bookings.filter((b) => live(b) && b.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const past = bookings.filter((b) => !now.includes(b) && !up.includes(b)).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const nUp = now.length + up.length;
  if (!bookings.length) return '';
  const tab = tripsTab === 'past' && past.length ? 'past' : nUp ? 'up' : 'past';
  return `<div class="filters" role="group" aria-label="Show trips"><button type="button" class="filter" data-tab="up" aria-pressed="${tab === 'up'}">Upcoming (${nUp})</button><button type="button" class="filter" data-tab="past" aria-pressed="${tab === 'past'}">Past and cancelled (${past.length})</button></div>
    <div class="stack" ${tab === 'up' ? '' : 'hidden'} id="tab-up">${now.length ? `<h2>On your trip now</h2><ul class="tlist">${now.map(tripCard).join('')}</ul>` : ''}${up.length ? `<h2>Coming up</h2><ul class="tlist">${up.map(tripCard).join('')}</ul>` : ''}${nUp ? '' : '<p class="muted">No upcoming trips.</p>'}</div>
    <div class="stack" ${tab === 'past' ? '' : 'hidden'} id="tab-past">${past.length ? `<ul class="tlist">${past.map(tripCard).join('')}</ul>` : '<p class="muted">No past trips yet.</p>'}</div>`;
}
const wireTabs = () => app.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
  tripsTab = b.dataset.tab; app.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  $('#tab-up').hidden = tripsTab !== 'up'; $('#tab-past').hidden = tripsTab !== 'past';
}));
async function trips() {
  const m = me(); tripAlertDots();
  const lede = '<p class="lede pad muted">Your bookings: open one for the itinerary, pick-up, messages and help.</p>';
  if (m) {
    view('<h1 class="h-page">My trips</h1><p class="loading pad">Loading your trips</p>', 'My trips');
    let bookings;
    try { ({ bookings } = await api('GET', '/account/bookings')); }
    catch (err) { if (err.status === 401) { auth.set(null); return trips(); } throw err; }
    view(`<h1 class="h-page">My trips</h1>${lede}<div class="pad stack">
      ${bookings.length ? '' : `<section class="card soft stack"><h2>No trips yet</h2><p class="small muted">When you book a tour it appears here, with your itinerary, pick-up and messages.</p><a class="btn" href="#/">Explore tours</a></section>`}
      ${tripLists(bookings)}</div>`, 'My trips');
    wireTabs();
    return;
  }
  const keep = kept.trips(); const s = saved.get() || {};
  view(`<h1 class="h-page">My trips</h1>${lede}<p class="loading pad">${keep.length ? 'Loading your trips' : ''}</p>`, 'My trips');
  // Bookings remembered on this device: each is checked with its reference and email; one that is gone is forgotten.
  const found = (await Promise.all(keep.map(async (k) => { try { return { ...(await api('GET', `/bookings/${encodeURIComponent(k.ref)}?email=${encodeURIComponent(k.email)}`)).booking, _email: k.email }; } catch (err) { if (err.cancelled) throw err; if (err.status === 404) kept.drop(k.ref); return null; } }))).filter(Boolean).map(tripState);
  const mail = (found[0] || {})._email || s.email || '';
  view(`<h1 class="h-page">My trips</h1>${lede}<div class="pad stack">
    ${found.length ? `<p class="small muted row nowrap"><span class="tick">${I.lock}</span><span>Saved on this device for ${esc(mail)}. Anyone using this device can open ${found.length === 1 ? 'it' : 'them'}.</span></p>${tripLists(found)}
      <section class="card soft stack" aria-labelledby="keeph"><h2 id="keeph">Keep your trips with an account</h2><p class="small muted">Create a free account with ${esc(mail)} and your trips and messages are there on any phone or laptop. You need one of your booking references to set it up.</p>
        <div class="row"><a class="btn" href="#/create?to=${encodeURIComponent('#/trip')}&email=${encodeURIComponent(mail)}&ref=${encodeURIComponent(found[0].reference)}&name=${encodeURIComponent(found[0].lead_name || '')}">Create account</a><a class="btn ghost" href="#/signin?to=${encodeURIComponent('#/trip')}&email=${encodeURIComponent(mail)}">Sign in</a></div></section>`
      : signInCard('trips')}
    <form class="card" id="f" novalidate aria-labelledby="fh"><h2 id="fh">${found.length ? 'Find another booking' : 'Find a booking'}</h2><p class="small muted">Booked without an account? Use the reference from your confirmation and the email you booked with.</p>
      ${field({ id: 'rf', label: 'Booking reference', value: found.length ? '' : s.ref || '', hint: 'It starts with AT-', attrs: 'autocapitalize="characters"' })}
      ${field({ id: 'em', label: 'Email used to book', type: 'email', value: mail, attrs: 'autocomplete="email"' })}
      <div id="msg"></div><button class="btn ghost" type="submit">Find booking</button></form>
    ${found.length ? '<div class="row"><button class="btn ghost" type="button" id="forget">Remove my trips from this device</button></div><div id="fgm" aria-live="polite"></div>' : ''}</div>`, 'My trips');
  wireTabs();
  const fg = $('#forget');
  if (fg) fg.addEventListener('click', () => {
    $('#fgm').innerHTML = `<div class="note stack" role="group" aria-label="Remove from this device"><span>Remove your saved trips and requests from this device? Your bookings stay valid; find them again with the reference and email.</span><div class="row"><button class="btn danger" type="button" id="fg2">Remove</button><button class="btn ghost" type="button" id="fg3">Keep them</button></div></div>`;
    $('#fg2').focus(); $('#fg3').addEventListener('click', () => { $('#fgm').innerHTML = ''; fg.focus(); });
    $('#fg2').addEventListener('click', () => { kept.forget(); trips(); });
  });
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ref = $('#rf').value.trim().toUpperCase(), email = $('#em').value.trim();
    setErr('rf', ref ? '' : 'Enter your booking reference'); setErr('em', validEmail(email) ? '' : 'Enter the email you booked with');
    if (!ref || !validEmail(email)) { app.querySelector('[aria-invalid="true"]').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Finding';
    try { await api('GET', `/bookings/${encodeURIComponent(ref)}?email=${encodeURIComponent(email)}`); saved.set({ ref, email }); location.hash = '#/trip/' + ref; }
    catch (err) { if (err.cancelled) return; $('#msg').innerHTML = notice(err.status === 404 ? 'We could not find a booking with that reference and email. Check both and try again.' : err.message); btn.disabled = false; btn.textContent = 'Find booking'; }
  });
}

// ---------- One trip ----------
async function tripPage(ref, mode) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const s = saved.get() || {}; const email = me() ? me().email : (kept.trips().find((x) => x.ref === ref) || {}).email || (s.ref === ref ? s.email : '');
  if (!email) { location.hash = '#/trip'; return; }
  try { await rules(); } catch { /* the hint falls back to a general line */ }
  view('<p class="loading pad">Loading your trip</p>', 'My trip', { title: 'My trip', back: '#/trip' });
  let b;
  try { ({ booking: b } = await api('GET', `/bookings/${encodeURIComponent(ref)}?email=${encodeURIComponent(email)}`)); }
  catch (err) { if (err.status === 404) { return view(`<div class="pad">${notice('We could not find this booking under your email.')}<a class="btn ghost" href="#/trip">Back to My trips</a></div>`, 'My trip', { title: 'My trip', back: '#/trip' }); } throw err; }
  if (q.get('move') && b.trip_cancelled && b.trip_cancelled.choice_open) {
    try { const r = await api('POST', `/bookings/${b.reference}/move`, { email, trip_id: q.get('move') }); if (!me()) saved.set({ ref: r.booking.reference, email }); location.hash = '#/trip/' + r.booking.reference + '?moved=1'; return; }
    catch (err) { view(`<div class="pad">${notice(err.message)}<a class="btn ghost" href="#/trip/${esc(ref)}">Back to the trip</a></div>`, 'My trip', { title: 'My trip', back: '#/trip/' + ref }); return; }
  }
  try { const { tour: t } = await api('GET', '/tours/' + encodeURIComponent(b.tour_code)); b.itinerary = t.itinerary; b.pickup_note = t.pickup_note; } catch (err) { if (err.cancelled) throw err; b.itinerary = []; }
  if (mode === 'update' || mode === 'rate') {
    view(`<div class="pad stack" id="res"></div>`, mode === 'rate' ? 'Your trip' : 'Trip update', { title: mode === 'rate' ? 'Your trip' : 'Trip update', back: '#/trip/' + b.reference, right: helpBtn() });
    return show(b, email, { only: mode });
  }
  view(`<div class="pad stack" id="res"></div>`, b.tour_name, { title: 'My trip', back: '#/trip', right: helpBtn() });
  show(b, email, { paid: q.get('paid') === '1', moved: q.get('moved') === '1' });
  tips('trip');
}
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
const started = (b) => b.start_date <= new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
function pickupCard(b) {
  const label = b.tour_type === 'Health' ? 'Flight number or arrival time' : 'Your hotel in Cairo';
  if (!['Confirmed', 'Held'].includes(b.status) || b.trip_cancelled) return '';
  if (started(b)) return b.pickup_location ? `<section class="card" aria-labelledby="ph"><h2 id="ph">Pick-up</h2><p>${esc(b.pickup_location)}</p></section>` : '';
  return `<form class="card" id="pf" aria-labelledby="ph" novalidate><h2 id="ph">Pick-up</h2>
    ${field({ id: 'pu', label, value: b.pickup_location || '', hint: b.pickup_location ? 'Change it any time before the trip starts' : b.tour_type === 'Health' ? 'Not given yet. Add your flight so we meet you when you land.' : 'Not given yet. Add it so your guide knows where to meet you.' })}
    <div id="pum"></div><div class="row"><button class="btn ghost" type="submit">Save pick-up</button></div></form>`;
}
function cancelledTripCard(b) {
  if (b.status === 'Moved' && b.moved_to) return `<section class="card" aria-labelledby="mvh"><h2 id="mvh">Moved to ${day(b.moved_to.start_date)}</h2><p>Your new booking reference is <b>${esc(b.moved_to.reference)}</b>. Open it to see your trip.</p>
    <div class="row"><button class="btn" type="button" id="mvgo">Open my new booking</button></div></section>`;
  const c = b.trip_cancelled; if (!c) return '';
  if (!c.choice_open) return '';
  return `<section class="card" aria-labelledby="cxh"><h2 id="cxh">Your trip cannot go ahead</h2>
    <p>We are sorry: ${esc(b.tour_name)} on ${longDay(b.start_date)} is cancelled because ${esc(c.reason || 'of circumstances beyond our control')}. Choose what suits you by <b>${when(c.deadline)}</b>. If you do not choose, we refund you in full automatically.</p>
    ${c.offer_dates === 'none' ? '' : `<h3>Move to another date</h3>
    ${c.alternatives.length ? `<div class="dates" role="radiogroup" aria-label="New date">${c.alternatives.map((a) => `<button type="button" class="date" role="radio" aria-checked="false" data-trip="${a.trip_id}" aria-label="${day(a.start_date)}, ${a.seats_left} seats left"><span>${day(a.start_date).split(' ')[0]}</span><b>${day(a.start_date).split(' ').slice(1).join(' ')}</b><span>${a.seats_left} seats left</span></button>`).join('')}</div>
      <div class="row"><button class="btn" type="button" id="mv" disabled>Move my booking</button><span class="small muted" id="mv-h">Pick a date first</span></div>` : '<p class="muted">No other dates have room for your group right now.</p>'}`}
    <h3>${c.offer_dates === 'none' ? 'Get your money back' : 'Or get your money back'}</h3><p class="small muted">The full ${egp(b.total_amount)} goes back to your card.</p>
    <div id="rfx"><button class="btn ghost" type="button" id="rf1">Full refund</button></div><div id="cxm"></div></section>`;
}
function progressCard(b) {
  const p = b.progress; if (!p || !p.total) return '';
  // A finished trip shows no "next" stop and no "your guide updates this": it says when it finished, and the plan folds away.
  if (p.finished) return `<section class="card" aria-labelledby="prh"><div class="row spread"><h2 id="prh">Trip progress</h2><span class="chip green">Finished</span></div>
    <p class="muted">Trip finished on ${longDay(b.end_date)}. We hope you loved it.</p>
    <details class="plan"><summary>What was on the plan (${p.total} stops)</summary>${progressList(p, -1)}</details></section>`;
  const next = p.stops.findIndex((x) => !x.done_at);
  return `<section class="card" aria-labelledby="prh"><div class="row spread"><h2 id="prh">Trip progress</h2><span class="chip">${p.done} of ${p.total}</span></div>
    <p class="muted">${p.done} of ${p.total} stops done${next >= 0 ? `. Next: ${esc(p.stops[next].title)}` : ''}. Your guide ticks each stop as you go.</p>
    ${progressList(p, next)}</section>`;
}
const progressList = (p, next) => byDay(p.stops.map((x, i) => ({ ...x, i }))).map((g) => `<h3 class="dayh">${esc(g.d)}</h3><ol class="progress">${g.items.map((x) => `<li class="${x.done_at ? 'done' : x.i === next ? 'next' : ''}"><span class="dot" aria-hidden="true">${x.done_at ? '✓' : ''}</span><div><b>${esc(x.title)}</b><span class="small muted">${x.done_at ? `Done ${when(x.done_at)}` : x.i === next ? 'Next' : next < 0 ? '' : 'Still to come'}</span></div></li>`).join('')}</ol>`).join('');
// Score pickers are native radio buttons styled as chips: arrow keys move between them, as screen readers expect.
const scoreRadios = (name, label, v = 0) => `<div class="scores" id="${name}" role="radiogroup" aria-label="${label}">${[1, 2, 3, 4, 5].map((n) => `<label class="score" data-n="${n}"><input type="radio" name="${name}" value="${n}" ${n === v ? 'checked' : ''} aria-label="${n} of 5"><span aria-hidden="true">${n}</span></label>`).join('')}</div>`;
function feedbackCard(b) {
  const f = b.feedback;
  const rec = (b.requests || []).find((x) => x.type === 'Recovery');
  const mins = RULES ? RULES.reply_minutes : null;
  if (f) return `<section class="card" aria-labelledby="fh"><h2 id="fh">Your score</h2><p>${stars(f.score)} You scored this trip <b>${f.score} of 5</b>.${f.comments ? ` <span class="muted">${esc(f.comments)}</span>` : ''}</p>
    ${f.score <= (RULES ? RULES.low_score : 2) ? `<div class="note" role="status"><b>We are sorry it was not what you hoped for.</b><br>${rec ? `Our manager follows this up personally. Your reference is <b>${esc(rec.reference)}</b>${mins ? `, and we reply within ${mins} minutes during office hours` : ''}. Our reply shows in Messages.` : 'Our manager follows this up personally and replies in Messages.'}</div>
      ${rec ? `<a class="inline-link" href="${me() ? '#/messages' : '#/ask/' + esc(rec.reference)}">Follow ${esc(rec.reference)} ${I.chev}</a>` : ''}` : ''}
    ${f.review ? `<h3>Your public review</h3><p>${stars(f.review.rating)} ${esc(f.review.text)}</p>${f.review.reply ? `<div class="note ok"><b>Reply from AUC Tours</b><br>${esc(f.review.reply)}</div>` : '<p class="small muted">It is on the tour page. Our manager replies to every review.</p>'}`
      : `<form id="vf" novalidate aria-labelledby="vh"><h3 id="vh">Share your trip with other travellers</h3><p class="small muted">Your review appears on the tour page with your first name. We invite every guest, whatever the score. We filled in your score; change it if you like.</p>
         <fieldset class="field"><legend>Rating</legend>${scoreRadios('vr', 'Rating', f.score)}<span class="err" id="vr-e" hidden></span></fieldset>
         <div class="field"><label for="vt">Your review</label><textarea id="vt" rows="3"></textarea><span class="err" id="vt-e" hidden></span></div>
         <div id="vm"></div><div class="row"><button class="btn ghost" type="submit">Publish review</button></div></form>`}</section>`;
  if (!b.can_score) return '';
  return `<form class="card" id="sf" novalidate aria-labelledby="fh"><h2 id="fh">How was your trip?</h2>
    <fieldset class="field"><legend>Your score</legend>${scoreRadios('sc', 'Your score')}
      <span class="hint">1 is poor, 5 is excellent. If something went wrong, our manager follows it up personally.</span><span class="err" id="sc-e" hidden></span></fieldset>
    <div class="field"><label for="scm">Anything to tell us? (optional)</label><textarea id="scm" rows="3"></textarea></div>
    <div id="sm"></div><div class="row"><button class="btn" type="submit">Send my score</button></div></form>`;
}
function pickScore(form) {
  return () => +((form.querySelector('.scores input:checked') || {}).value || 0);
}
function itineraryCard(b) {
  if (!b.itinerary || !b.itinerary.length || b.progress || ['Cancelled', 'Moved'].includes(b.status) || b.trip_cancelled) return '';
  return `<section class="card" aria-labelledby="ith"><h2 id="ith">Your itinerary</h2>
    ${b.itinerary_updated_at ? `<p class="small muted">Updated by AUC Tours on ${day(String(b.itinerary_updated_at).slice(0, 10))}</p>` : ''}
    ${itinHtml(b.itinerary)}</section>`;
}
// What to bring, per tour (texts from the prototype); a new tour falls back to its type.
const BRING = {
  wb: ['Warm layers: desert nights get cold', 'Hat, sunglasses and sunscreen', 'Closed shoes', 'Your passport', 'Water, camping gear and meals are provided'],
  si: ['Warm layers for the nights', 'Swimsuit for the springs', 'Hat, sunglasses and sunscreen', 'Your passport', 'Meals except lunch and all transport are provided'],
  he: ['Swimwear and a sun hat', 'Your health form and any medicines', 'Light clothes and sandals', 'Your passport', 'Hotel, meals and transfers are provided'],
  Safari: ['Warm layers for the nights', 'Hat, sunglasses and sunscreen', 'Closed shoes', 'Your passport'],
  Health: ['Swimwear and a sun hat', 'Your health form and any medicines', 'Light clothes and sandals', 'Your passport'],
};
// A calendar file for the trip, made on the device (all-day event from the first to the last day).
function calendarFile(b) {
  const d = (iso, add = 0) => { const x = new Date(iso + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + add); return x.toISOString().slice(0, 10).replace(/-/g, ''); };
  const t = (v) => String(v || '').replace(/[\\,;]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AUC Tours//My trip//EN', 'BEGIN:VEVENT', `UID:${b.reference}@auctours`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${d(b.start_date)}`, `DTEND;VALUE=DATE:${d(b.end_date || b.start_date, 1)}`, `SUMMARY:${t('AUC Tours: ' + b.tour_name)}`,
    `LOCATION:${t(b.pickup_location || b.pickup_note || '')}`, `DESCRIPTION:${t(`Booking ${b.reference}. Pick-up ${b.pickup_time || ''} ${b.pickup_location || b.pickup_note || ''}`.replace(/\s+/g, ' ').trim())}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = `AUC-Tours-${b.reference}.ics`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// The trip's stage decides which help is offered: before, during, or after the trip (a finished trip never offers "My pick-up is late").
const stage = (b) => (b.progress && b.progress.finished) || (b.status === 'Confirmed' && b.end_date < cairoToday()) ? 'after' : b.progress ? 'during' : 'before';
function helpCard(b) {
  const st = ['Cancelled', 'Moved'].includes(b.status) || b.trip_cancelled ? 'cx' : stage(b);
  const g = b.guide ? esc(b.guide.split(' ')[0]) : '';
  const items = {
    before: [['Ask about my pick-up time', 'Question about a trip'], ['Change my booking', 'Change my booking'], ['Something else', 'Something else']],
    during: [['My pick-up is late', 'Problem during my trip'], ['Something is wrong on my trip', 'Problem during my trip'], ['Something else', 'Something else']],
    after: [['Something went wrong on my trip', 'Complaint'], ['A question about my booking', 'Question about a trip'], ['Something else', 'Something else']],
    cx: [['A question about my booking', 'Question about a trip'], ['Change my booking', 'Change my booking'], ['Something else', 'Something else']],
  }[st];
  const line = st === 'during' && g ? `During your trip, ${g} answers first. If it cannot be fixed, our office takes over.`
    : st === 'after' ? 'Your trip has finished. If anything went wrong, tell us and our manager follows it up.'
      : 'Pick a topic and we open a request with your booking attached. We reply in the app within minutes during the day.';
  return `<section class="card" aria-labelledby="hh"><h2 id="hh">Need help?</h2><p class="small muted">${line}</p>
    <ul class="menu">${items.map(([l, t]) => `<li><a href="#/ask?topic=${encodeURIComponent(t)}&ref=${esc(b.reference)}">${esc(l)}${I.chev}</a></li>`).join('')}
    ${b.tour_type === 'Health' && !healthCard(b) ? `<li><a href="#/health">Ask a health question${I.chev}</a></li>` : ''}</ul></section>`; // once per page (audit N-13): the Health details card has its own
}
// The guest's requests about this booking, with a mark when we have replied since they last looked (T-03).
const reqChip = (x) => x.status === 'Closed' ? ['Closed', 'grey'] : kept.unread(x.reference, x.last_reply_at) ? ['New reply', 'red'] : x.last_reply_at && x.waiting_on === 'Guest' ? ['Replied', 'green'] : ['Waiting for our reply', ''];
function requestsCard(b) {
  const l = b.requests || []; if (!l.length) return '';
  return `<section class="card" aria-labelledby="rqh"><h2 id="rqh">Your requests</h2><p class="small muted">Messages you sent us about this booking. Open one to read our reply and answer it.</p>
    <ul class="menu">${l.map((x) => { const [c, k] = reqChip(x); return `<li><a href="${me() ? '#/messages' : '#/ask/' + esc(x.reference)}"><span><b>${esc(x.subject)}</b><br><span class="small muted">${esc(x.reference)} · ${when(x.created_at)}</span></span><span class="row nowrap"><span class="chip ${k}">${c}</span>${I.chev}</span></a></li>`; }).join('')}</ul></section>`;
}
// Health trips: a consented, private place for medical details for the doctor (T-05), the same flow as health questions.
function healthCard(b, email) {
  if (b.tour_type !== 'Health' || !['Confirmed', 'Held'].includes(b.status) || b.trip_cancelled || stage(b) === 'after') return '';
  if (b.health_shared) return `<section class="card" aria-labelledby="hdh"><div class="row spread"><h2 id="hdh">Health details</h2><span class="chip green">${I.check}Shared</span></div>
    <p class="small muted">Our health team has your health details for this trip. Only they can read them, never your guide. To add something or read their answer, ask a health question.</p>
    <a class="btn ghost" href="#/health">${I.lock} Ask a health question</a></section>`;
  const lead = (b.travellers[0] || {}).full_name || b.lead_name || '';
  return `<section class="card" aria-labelledby="hdh"><h2 id="hdh">Health details for our doctor</h2>
    ${sessionStorage.getItem('auc-hd-' + b.reference) ? notice('We could not save the health details you gave while booking. Please add them again here.', '') : ''}
    <p class="small muted">Share conditions, medicines or anything the doctor should know before your first session. Only our trained health team reads it, never your guide, and only with your consent.</p>
    <a class="btn" href="#/health?details=1&booking=${esc(b.reference)}&name=${encodeURIComponent(lead)}&email=${encodeURIComponent(email)}">${I.lock} Add health details</a></section>`;
}
function show(b, email, flags = {}) {
  const [label, cls] = chipFor({ ...b, trip_status: b.trip_cancelled ? 'Cancelled' : b.progress ? (b.progress.finished ? 'Completed' : 'Running') : b.status === 'Confirmed' && started(b) ? 'Running' : null });
  const m = me();
  if (flags.only) {
    const first = (b.travellers[0] || {}).full_name ? b.travellers[0].full_name.split(' ')[0] : '';
    const line = `<p class="muted">${esc(b.tour_name)} · ${longDay(b.start_date)}${b.guide ? ' · guide ' + esc(b.guide) : ''}</p>`;
    $('#res').innerHTML = flags.only === 'rate'
      ? (b.can_score || b.feedback ? `<h1>How was your trip${first ? ', ' + esc(first) : ''}?</h1>${line}${feedbackCard(b)}` : `${notice('You can score this trip once it has finished.', '')}`)
      : (b.trip_cancelled && b.trip_cancelled.choice_open) || b.status === 'Moved' ? `${line}${cancelledTripCard(b)}<a class="btn ghost" href="#/ask?topic=${encodeURIComponent('Change my booking')}&ref=${esc(b.reference)}">${I.msgs} Talk to us first</a>`
        : `${b.trip_cancelled ? notice(`This trip was cancelled. ${b.status === 'Cancelled' ? `Your refund of ${egp(b.refund_amount)} is on its way.` : ''}`, '') : notice('There is no change to this trip.', 'ok')}`;
    $('#res').insertAdjacentHTML('beforeend', `<a class="btn ghost" href="#/trip/${esc(b.reference)}">Back to my trip</a>`);
  } else {
  if (!m) { (b.requests || []).forEach((x) => kept.req(x.reference, email)); if (!kept.name(b.reference) && b.lead_name) kept.trip(b.reference, email, b.lead_name); }
  $('#res').innerHTML = `
  ${flags.paid ? `<div class="note ok row nowrap" role="status"><span class="tick">${I.check}</span><span><b>Payment received. You're booked.</b><br><span class="small">Your reference is ${esc(b.reference)}. Your confirmation is in Messages${m ? '' : ' and under this email in My trips'}.</span></span></div>` : ''}
  ${flags.moved ? notice(`Your booking moved to ${longDay(b.start_date)}. Your new reference is ${b.reference}.`, 'ok') : ''}
  ${b.status === 'Confirmed' && b.progress && !b.progress.finished ? `<div class="note" role="status"><b>Your trip is on.</b> ${b.guide ? `${esc(b.guide)} messages you here if anything changes.` : 'Your guide messages you here if anything changes.'}</div>` : ''}
  ${b.can_score ? `<a class="note row nowrap spread linkplain wide" href="#/trip/${esc(b.reference)}/rate" id="ratego"><span><b>Your trip has finished. How was it?</b><br><span class="small">Score it in 30 seconds. It goes straight to our manager.</span></span>${I.chev}</a>` : ''}
  ${b.risk ? `<div class="note" role="status" id="risk"><b>Your trip may change</b><br><span class="small">${esc(b.risk.message)}</span><br><span class="small">From AUC Tours, ${when(b.risk.posted_at)}. If it has to change, we tell you here and in Messages.</span></div>` : ''}
  ${b.trip_cancelled && b.trip_cancelled.choice_open ? `<a class="note bad row nowrap spread linkplain wide" href="#/trip/${esc(b.reference)}/update" id="updgo"><span><b>Trip update</b><br><span class="small">Your trip on ${day(b.start_date)} can't go ahead. Choose what suits you.</span></span>${I.chev}</a>` : ''}
  <section class="stack" aria-labelledby="bh">
    <span class="chip ${cls}">${label}</span>
    <h2 id="bh" class="big">${esc(b.tour_name)}</h2>
    <p class="row nowrap"><span class="tick">${I.cal}</span><span>${longDay(b.start_date)}${b.end_date !== b.start_date ? ' to ' + longDay(b.end_date) : ''}</span></p>
    <p class="row nowrap"><span class="tick">${I.people}</span><span>${b.travellers.map((t) => esc(t.full_name)).join(', ')} · ${b.num_travellers} traveller${b.num_travellers === 1 ? '' : 's'}</span></p>
    <p class="row nowrap"><span class="tick">${I.pin}</span><span>${b.pickup_location ? `${b.pickup_time ? 'Pick-up ' + esc(b.pickup_time) + ', ' : ''}${esc(b.pickup_location)}` : b.pickup_note ? esc(b.pickup_note) + (pickupCard(b) ? (b.tour_type === 'Health' ? ' (add your flight below)' : ' (add your hotel below)') : '') : 'Pick-up place not given yet'}</span></p>
    <p class="small muted">Booking ${esc(b.reference)} · ${b.status === 'Cancelled' ? (b.payment_status === 'Unpaid' ? 'not paid, seats released' : `cancelled, refund ${egp(b.refund_amount)}${b.refund_amount ? ' back to your card within 10 working days' : ''}`) : b.status === 'Held' ? `waiting for payment of ${egp(b.total_amount)}` : `paid ${egp(b.total_amount)}`}</p>
    ${b.status === 'Held' ? `<a class="btn" href="#/pay/${esc(b.reference)}">Finish payment</a>` : ''}
    ${b.status === 'Confirmed' && !b.trip_cancelled && !(b.progress && b.progress.finished) ? `<div class="row"><button class="btn ghost small" type="button" id="cal">${I.cal} Add to calendar</button><button class="btn ghost small" type="button" id="wtb" aria-expanded="false" aria-controls="wtbl">What to bring</button></div>
    <ul class="bring" id="wtbl" hidden>${(BRING[b.tour_code] || BRING[b.tour_type] || BRING.Safari).map((x) => `<li><span class="tick">${I.check}</span>${esc(x)}</li>`).join('')}</ul>` : ''}
  </section>
  ${pickupCard(b)}
  ${itineraryCard(b)}
  ${b.guide && b.status === 'Confirmed' && !b.trip_cancelled ? `<section class="card row nowrap" id="guide"><span class="avatar" aria-hidden="true">${esc(b.guide.split(' ').map((x) => x[0]).join('').slice(0, 2))}</span><span><span class="small muted">Your guide</span><br><b>${esc(b.guide)}</b><br><span class="small muted">${b.progress ? (b.progress.finished ? 'Your guide on this trip.' : 'With you on the trip. Write in Messages if you need anything.') : 'Messages you the evening before with the pick-up time.'}</span></span>${b.progress && !b.progress.finished ? `<a class="iconbtn" href="${me() ? '#/messages' : `#/ask?topic=${encodeURIComponent('Problem during my trip')}&ref=${esc(b.reference)}`}" aria-label="Message ${esc(b.guide.split(' ')[0])}">${I.msgs}</a>` : ''}</section>` : ''}
  ${progressCard(b)}
  ${b.messages.length ? `<section class="card" aria-labelledby="mh"><div class="row spread"><h2 id="mh">Messages</h2><a class="inline-link" href="#/messages">All messages ${I.chev}</a></div>
    <ul class="msgs">${b.messages.slice(0, 2).map((x) => `<li><div class="row spread"><b>${esc(x.subject)}</b><span class="small muted">${when(x.created_at)}</span></div><p>${esc(x.body)}</p></li>`).join('')}</ul></section>` : ''}
  ${b.status === 'Moved' ? cancelledTripCard(b) : ''}
  ${requestsCard(b)}
  ${healthCard(b, email)}
  ${helpCard(b)}
  ${b.feedback ? `<a class="card row nowrap spread linkplain wide" href="#/trip/${esc(b.reference)}/rate"><span><b>Your score: ${b.feedback.score} of 5</b><br><span class="small muted">${b.feedback.review ? 'Your review is on the tour page.' : 'Share your trip with other travellers.'}</span></span>${I.chev}</a>` : ''}
  ${b.status === 'Cancelled' && !b.trip_cancelled && b.payment_status !== 'Unpaid' && (b.refund_amount || 0) < b.total_amount ? `<section class="card stack" aria-labelledby="lr"><h2 id="lr">Ask for a larger refund</h2>
    ${localStorage.getItem('auc-lr-' + b.reference) ? notice('Request sent. Our team replies in Messages.', 'ok') : `<p class="small muted">Think you should get more back, for example because of illness? Tell us why. Our managing director decides.</p>
    <form id="lrf" class="stack" novalidate><div class="field"><label for="lrt">Why you are asking</label><textarea id="lrt" rows="3" maxlength="4000"></textarea><span class="err" id="lrt-e" hidden></span></div><div id="lrm"></div>
    <button class="btn ghost" type="submit">Send my request</button></form>`}</section>` : ''}
  ${b.status === 'Confirmed' && !started(b) && !b.trip_cancelled ? `<section class="card" aria-labelledby="ch"><h2 id="ch">Cancel your booking</h2>
    <p class="small muted">${RULES ? `Full refund ${RULES.full_refund_days} days or more before pick-up, ${RULES.partial_refund_percent}% until ${RULES.partial_refund_hours} hours before, then no refund.` : 'The refund depends on how close to the trip you cancel.'}</p>
    <div class="facts"><div class="fact"><span>You paid</span><b>${egp(b.total_amount)}</b></div><div class="fact"><span>Back if you cancel now</span><b>${egp(b.refund_if_cancelled_now)}</b></div></div>
    <div id="cx"><button class="btn ghost" type="button" id="c1">Cancel booking</button></div></section>` : ''}`;
  }
  const cal = $('#cal'); if (cal) cal.addEventListener('click', () => calendarFile(b));
  const wtb = $('#wtb'); if (wtb) wtb.addEventListener('click', () => { const l = $('#wtbl'); l.hidden = !l.hidden; wtb.setAttribute('aria-expanded', String(!l.hidden)); });
  const lrf = $('#lrf');
  if (lrf) lrf.addEventListener('submit', async (e) => {
    e.preventDefault(); const why = $('#lrt').value.trim(); setErr('lrt', why.length >= 5 ? '' : 'Tell us why you are asking'); if (why.length < 5) { $('#lrt').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try {
      await api('POST', '/requests', { name: (me() || {}).full_name || b.travellers[0].full_name, email, topic: 'Ask for a larger refund', booking_reference: b.reference, message: `I cancelled ${b.reference} and got ${egp(b.refund_amount)} back. I am asking for a larger refund because: ${why}` });
      localStorage.setItem('auc-lr-' + b.reference, '1'); show(b, email, { only: flags.only }); $('#lr').focus?.();
    } catch (err) { $('#lrm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send my request'; }
  });
  const mv = $('#mv');
  if (mv) {
    app.querySelectorAll('#res .date').forEach((x) => x.addEventListener('click', () => { app.querySelectorAll('#res .date').forEach((y) => y.setAttribute('aria-checked', 'false')); x.setAttribute('aria-checked', 'true'); mv.disabled = false; mv.dataset.trip = x.dataset.trip; $('#mv-h').textContent = x.getAttribute('aria-label'); }));
    mv.addEventListener('click', async () => {
      mv.disabled = true; mv.textContent = 'Moving';
      try { const r = await api('POST', `/bookings/${b.reference}/move`, { email, trip_id: mv.dataset.trip }); if (!me()) saved.set({ ref: r.booking.reference, email }); location.hash = '#/trip/' + r.booking.reference + '?moved=1'; }
      catch (err) { $('#cxm').innerHTML = notice(err.message); mv.disabled = false; mv.textContent = 'Move my booking'; }
    });
  }
  const mvgo = $('#mvgo');
  if (mvgo) mvgo.addEventListener('click', () => { if (!me()) saved.set({ ref: b.moved_to.reference, email }); location.hash = '#/trip/' + b.moved_to.reference; });
  const rf1 = $('#rf1');
  if (rf1) rf1.addEventListener('click', () => {
    $('#rfx').innerHTML = `${notice(`Refund ${egp(b.total_amount)} and cancel ${b.reference}? This cannot be undone.`, '')}<div class="row"><button class="btn danger" type="button" id="rf2">Yes, refund me</button><button class="btn ghost" type="button" id="rf3">Go back</button></div>`;
    $('#rf3').addEventListener('click', () => show(b, email, { only: flags.only })); $('#rf2').focus();
    $('#rf2').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Refunding';
      try { const r = await api('POST', `/bookings/${b.reference}/refund`, { email }); show(r.booking, email, { only: flags.only }); }
      catch (err) { $('#cxm').innerHTML = notice(err.message); e.target.disabled = false; e.target.textContent = 'Yes, refund me'; }
    });
  });
  const sf = $('#sf');
  if (sf) { const score = pickScore(sf); sf.addEventListener('submit', async (e) => {
    e.preventDefault(); const n = score(); setErr('sc', n ? '' : 'Pick a score from 1 to 5'); if (!n) { sf.querySelector('.scores input').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { const r = await api('POST', `/bookings/${b.reference}/feedback`, { email, score: n, comments: $('#scm').value.trim() }); show(r.booking, email, { only: flags.only }); $('#fh').focus?.(); }
    catch (err) { $('#sm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send my score'; }
  }); }
  const vf = $('#vf');
  if (vf) { const rating = pickScore(vf); vf.addEventListener('submit', async (e) => {
    e.preventDefault(); const n = rating(), t = $('#vt').value.trim();
    setErr('vr', n ? '' : 'Pick a rating from 1 to 5'); setErr('vt', t.length >= 10 ? '' : 'Write a sentence or two about your trip');
    if (!n || t.length < 10) { (n ? $('#vt') : vf.querySelector('.scores input')).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Publishing';
    try { await api('POST', '/reviews', { email, booking_reference: b.reference, rating: n, text: t }); const r = await api('GET', `/bookings/${b.reference}?email=${encodeURIComponent(email)}`); show(r.booking, email, { only: flags.only }); $('#fh').focus?.(); }
    catch (err) { $('#vm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Publish review'; }
  }); }
  const pf = $('#pf');
  if (pf) pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#pu').value.trim(); setErr('pu', v ? '' : 'Enter where we pick you up'); if (!v) { $('#pu').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { const r = await api('POST', `/bookings/${b.reference}/pickup`, { email, pickup: v }); show(r.booking, email, { only: flags.only }); $('#pum').innerHTML = notice('Pick-up saved.', 'ok'); }
    catch (err) { $('#pum').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Save pick-up'; }
  });
  const c1 = $('#c1');
  if (c1) c1.addEventListener('click', () => {
    $('#cx').innerHTML = `${notice(`Cancel ${b.reference} and get ${egp(b.refund_if_cancelled_now)} back? This cannot be undone.`, '')}<div id="cxm"></div>
      <div class="row"><button class="btn danger" type="button" id="c2">Yes, cancel my booking</button><button class="btn ghost" type="button" id="c3">Keep my booking</button></div>`;
    $('#c3').addEventListener('click', () => show(b, email, { only: flags.only })); $('#c2').focus();
    $('#c2').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Cancelling';
      try { const r = await api('POST', `/bookings/${b.reference}/cancel`, { email }); show(r.booking, email, { only: flags.only }); }
      catch (err) { $('#cxm').innerHTML = notice(err.message); e.target.disabled = false; e.target.textContent = 'Yes, cancel my booking'; }
    });
  });
}

// ---------- Messages ----------
// Messages: one conversation with AUC Tours and the guide, as in the prototype. Writing here continues the open
// request or starts a new one; each new request gets its own reference. Signed-out travellers see their booking's messages.
const cairoDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
const QUICK = [['Pick-up is late', 'Problem during my trip', 'My pick-up is late. '], ['Change my booking', 'Change my booking', 'I would like to change my booking: ']];
async function messages(quiet = false) {
  const m = me();
  if (!m) return guestMessages();
  if (!quiet) view('<p class="sr" role="status">Loading messages</p>', 'Messages', { title: 'AUC Tours and your guide', back: '#/', right: helpBtn() });
  let c;
  try { c = await api('GET', '/account/conversation'); localStorage.setItem('auc-msgs-seen', new Date().toISOString()); const mt = tabs.querySelector('[data-nav="messages"]'); mt.classList.remove('dot'); mt.setAttribute('aria-label', 'Messages'); }
  catch (err) { if (err.status === 401) { auth.set(null); return guestMessages(); } throw err; }
  let lastDay = '';
  const rows = c.items.map((x) => {
    const d = cairoDay(x.at); const sep = d !== lastDay ? `<li class="day" role="presentation"><span>${esc(d)}</span></li>` : ''; lastDay = d;
    if (x.kind === 'note') return sep + `<li class="note-line">${esc(x.text)}</li>`;
    return sep + `<li class="bub ${x.mine ? 'me' : 'them'}${x.prompt ? ' prompt' : ''}">${x.mine ? '<span class="sr">You:</span>' : `<b class="who">${esc(x.who)}</b>`}
      ${x.title ? `<b>${esc(x.title)}</b>` : ''}<span class="txt">${esc(x.text)}</span>${x.link ? `<a class="${x.prompt ? 'btn small' : 'inline-link'}" href="${esc(x.link.href)}">${esc(x.link.label)} ${I.chev}</a>` : ''}
      <span class="meta">${x.channel ? `<span class="via">${esc(x.channel)}</span>` : ''}<time datetime="${esc(x.at)}">${clock(x.at)}</time></span></li>`;
  }).join('');
  view(`<div class="pad stack conv">
    <p class="small muted">We reply within ${c.reply_within_minutes} minutes. During your trip your guide answers first.</p>
    ${c.items.length ? `<ol class="thread" aria-label="Conversation">${rows}</ol>` : '<section class="card soft stack"><h2>No messages yet</h2><p class="small muted">Your booking confirmation, pre-trip details and replies from us appear here. Write below if you need anything.</p></section>'}
    ${c.ask ? `<section class="card solved stack" id="ask" aria-labelledby="ask-h"><h2 id="ask-h">Is this solved?</h2><p class="small muted">Request ${esc(c.ask.reference)}: ${esc(c.ask.subject)}. Tell us, and we close it or keep working on it.</p>
      <div class="row"><button class="btn" type="button" id="yes">Yes, thanks</button><button class="btn ghost" type="button" id="no">Not yet</button></div><div id="askm" aria-live="polite"></div></section>` : ''}
    </div>
    <form class="composer" id="cf" novalidate>
      <div class="quick" role="group" aria-label="Quick messages">${QUICK.map(([l], i) => `<button type="button" class="filter" data-q="${i}" aria-pressed="false">${esc(l)}</button>`).join('')}</div>
      <div id="cm" aria-live="polite"></div>
      <div class="row nowrap"><label class="sr" for="mt">Write a message</label><textarea id="mt" rows="1" placeholder="Write a message" maxlength="4000" aria-describedby="mt-e"></textarea>
      <button class="iconbtn send" type="submit" aria-label="Send">${I.send}</button></div><span class="err" id="mt-e" hidden></span>
    </form>`, 'Messages', { title: 'AUC Tours and your guide', back: '#/', right: helpBtn() });
  const th = app.querySelector('.thread'); if (th) th.lastElementChild.scrollIntoView({ block: 'end' });
  let topic = null; const mt = $('#mt');
  // New replies (from the office or the guide) appear by themselves, without losing what is being typed.
  const csig = (x) => JSON.stringify([x.items.length, (x.items[x.items.length - 1] || {}).at, x.ask && x.ask.reference]);
  const here = location.hash, s0 = csig(c);
  watch({ current: () => location.hash === here && document.body.contains(mt), check: async () => {
    const n = await api('GET', '/account/conversation');
    if (csig(n) !== s0 && document.body.contains(mt)) await keepTyping(['#mt'], () => messages(true), { keepScroll: false });
  } });
  const grow = () => { mt.style.height = 'auto'; mt.style.height = Math.min(mt.scrollHeight, 140) + 'px'; };
  mt.addEventListener('input', () => { grow(); setErr('mt', ''); });
  app.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    const [, t, start] = QUICK[+b.dataset.q]; const on = b.getAttribute('aria-pressed') !== 'true';
    app.querySelectorAll('[data-q]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    topic = on ? t : null; if (on) { b.setAttribute('aria-pressed', 'true'); if (!mt.value.trim()) mt.value = start; }
    mt.focus(); mt.setSelectionRange(mt.value.length, mt.value.length); grow();
  }));
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault(); const msg = mt.value.trim();
    if (msg.length < 2) { setErr('mt', 'Write your message first'); mt.focus(); return; }
    const btn = $('#cf .send'); btn.disabled = true; btn.setAttribute('aria-label', 'Sending');
    try { await api('POST', '/account/conversation', { message: msg, topic }); await messages(); $('#mt') && $('#mt').focus(); }
    catch (err) { btn.disabled = false; btn.setAttribute('aria-label', 'Send'); $('#cm').innerHTML = notice(err.message); }
  });
  if (c.ask) {
    const answer = async (ok) => {
      $('#yes').disabled = $('#no').disabled = true;
      try {
        await api('POST', `/requests/${c.ask.reference}/${ok ? 'solved' : 'unsolved'}`, { email: m.email });
        if (ok) await messages(); else { await messages(); const cm = $('#cm'); if (cm) cm.innerHTML = notice('Thanks for telling us. We are on it. Add anything that helps below.', 'ok'); $('#mt') && $('#mt').focus(); }
      } catch (err) { $('#yes').disabled = $('#no').disabled = false; $('#askm').innerHTML = notice(err.message); }
    };
    $('#yes').addEventListener('click', () => answer(true)); $('#no').addEventListener('click', () => answer(false));
  }
}
let msgFilter = 'all';
async function guestMessages() {
  const m = me();
  view('<h1 class="h-page">Messages</h1><p class="loading pad">Loading messages</p>', 'Messages');
  let list = [], reqs = [];
  if (m) {
    try { ({ messages: list } = await api('GET', '/account/messages')); }
    catch (err) { if (err.status === 401) { auth.set(null); return guestMessages(); } throw err; }
  } else {
    const d = await guestData(); reqs = d.reqs;
    d.bookings.forEach((b) => b.messages.forEach((x) => list.push({ ...x, reference: b.reference, tour_name: b.tour_name, start_date: b.start_date, to_score: b.can_score && x.subject === 'How was your trip?' })));
    msgDot(reqs.some((x) => kept.unread(x.reference, x.last_reply_at)));
  }
  const groups = []; list.forEach((x) => { let g = groups.find((y) => y.reference === x.reference); if (!g) { g = { reference: x.reference, tour_name: x.tour_name, start_date: x.start_date, items: [] }; groups.push(g); } g.items.push(x); });
  const nNew = reqs.filter((x) => kept.unread(x.reference, x.last_reply_at)).length;
  const refs = [...new Set([...groups.map((g) => g.reference), ...reqs.map((x) => x.booking).filter(Boolean)])];
  if (msgFilter !== 'all' && !refs.includes(msgFilter)) msgFilter = 'all';
  const tourOf = (ref) => (groups.find((g) => g.reference === ref) || reqs.find((x) => x.booking === ref) || {}).tour_name || ref;
  view(`<h1 class="h-page">Messages</h1><p class="lede pad muted">${m ? 'Messages about your bookings from AUC Tours and your guide.' : 'Your requests and the messages about your bookings on this device. We mark new replies so you never miss one.'}</p><div class="pad stack">
    ${refs.length > 1 ? `<div class="filters" role="group" aria-label="Show messages for">${[['all', 'All bookings'], ...refs.map((r) => [r, tourOf(r)])].map(([k, l]) => `<button type="button" class="filter" data-mf="${esc(k)}" aria-pressed="${msgFilter === k}">${esc(l)}</button>`).join('')}</div>` : ''}
    ${reqs.length ? `<section class="card" aria-labelledby="yrh"><div class="row spread"><h2 id="yrh">Your requests</h2>${nNew ? `<span class="chip red">${nNew} new repl${nNew === 1 ? 'y' : 'ies'}</span>` : ''}</div>
      <p class="small muted">Open a request to read our reply, answer it, or tell us it is solved.</p>
      <ul class="menu">${reqs.map((x) => { const [c, k] = reqChip(x); return `<li data-bk="${esc(x.booking || '')}"><a href="#/ask/${esc(x.reference)}"><span><b>${esc(x.subject)}</b><br><span class="small muted">${esc(x.reference)}${x.tour_name ? ' · ' + esc(x.tour_name) : ''} · ${when(x.last_reply_at || x.created_at)}</span></span><span class="row nowrap"><span class="chip ${k}">${c}</span>${I.chev}</span></a></li>`; }).join('')}</ul></section>` : ''}
    ${!m && !list.length && !reqs.length ? `<section class="card soft stack"><h2>No messages on this device yet</h2><p class="small muted">When you book or message us from this device, our replies and your booking messages show here. Booked on another device? Find your booking in My trips, or sign in.</p><div class="row"><a class="btn ghost" href="#/trip">Find my booking</a><a class="btn ghost" href="#/signin?to=${encodeURIComponent('#/messages')}">Sign in</a></div></section>` : ''}
    ${m && !list.length ? '<section class="card soft stack"><h2>No messages yet</h2><p class="small muted">Your booking confirmation, pre-trip details and any changes appear here.</p><a class="btn ghost" href="#/">Explore tours</a></section>' : ''}
    ${groups.map((g) => `<section class="card" data-bk="${esc(g.reference)}" aria-labelledby="g${esc(g.reference)}"><div class="row spread nowrap"><h2 id="g${esc(g.reference)}">${esc(g.tour_name)}</h2><a class="inline-link small" href="#/trip/${esc(g.reference)}">Open trip ${I.chev}</a></div><p class="small muted">${longDay(g.start_date)} · ${esc(g.reference)}</p>
      <ul class="msgs">${g.items.map((x) => `<li><div class="row spread"><b>${esc(x.subject)}</b><span class="small muted">${when(x.created_at)}</span></div><p>${esc(x.body)}</p>${x.to_score ? `<a class="btn small" href="#/trip/${esc(g.reference)}/rate">Score your trip ${I.chev}</a>` : ''}</li>`).join('')}</ul></section>`).join('')}
    <section class="card soft stack"><b>Need something?</b><p class="small muted">Message us about a booking or a trip. You get a reference, and our reply shows here.</p><a class="btn" href="#/ask">Message us</a></section></div>`, 'Messages');
  const apply = () => app.querySelectorAll('[data-bk]').forEach((el) => { el.hidden = msgFilter !== 'all' && el.dataset.bk !== msgFilter; });
  apply();
  app.querySelectorAll('[data-mf]').forEach((b) => b.addEventListener('click', () => { msgFilter = b.dataset.mf; app.querySelectorAll('[data-mf]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); apply(); }));
}

// ---------- Settings ----------
let settingsNotice = '';
const tipsCard = () => `<section class="card stack"><h2>Tips</h2><p class="small muted">Turn the first-run tips back on any time from here.</p><button class="btn ghost" type="button" data-tipsagain>Show the tips again</button></section>`;
app.addEventListener('click', (e) => { if (e.target.closest('[data-tipsagain]')) { const set = localStorage.getItem('auc-tipset'); tipSet(set && set !== 'none' ? set : 'looking'); location.hash = '#/'; } });
// Settings > Privacy and my data: health consent, a copy of my data, delete my account.
async function privacyCard(a) {
  let p; try { p = await api('GET', '/account/privacy'); } catch { $('#hc').innerHTML = '<b>Health information</b><span class="small muted">Could not check right now. Open Settings again to retry.</span>'; return; }
  const hc = $('#hc'); if (!hc) return;
  hc.innerHTML = p.health_questions
    ? `<b>Health information</b><span class="small muted">You agreed that we store your health question${p.health_questions === 1 ? '' : 's'}. Only trained health staff can see ${p.health_questions === 1 ? 'it' : 'them'}.</span><button class="btn ghost" type="button" id="hw">Withdraw consent and delete it</button>`
    : '<b>Health information</b><span class="small muted">You have not shared any. If you ask our health team a question, it is stored only with your consent.</span>';
  const hw = $('#hw');
  if (hw) hw.addEventListener('click', async () => {
    hw.disabled = true; hw.textContent = 'Deleting';
    try { const r = await api('POST', '/account/health/withdraw'); hc.innerHTML = `<b>Health information</b>${notice(`Consent withdrawn. ${r.deleted === 1 ? 'Your health question was' : `Your ${r.deleted} health questions were`} deleted.`, 'ok')}`; }
    catch (err) { $('#dm').innerHTML = notice(err.message); hw.disabled = false; hw.textContent = 'Withdraw consent and delete it'; }
  });
  $('#dl').addEventListener('click', async (e) => {
    const b = e.target; b.disabled = true; b.textContent = 'Preparing your data';
    try {
      const data = await api('GET', '/account/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const l = document.createElement('a'); l.href = url; l.download = 'auc-tours-my-data.json'; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      $('#dm').innerHTML = notice('Your data was downloaded to this device.', 'ok');
    } catch (err) { $('#dm').innerHTML = notice(err.message); }
    b.disabled = false; b.textContent = 'Download my data';
  });
  const ask = () => {
    $('#dx').innerHTML = `<div class="note stack" role="group" aria-labelledby="dq"><b id="dq">Delete your account?</b>
      <span>${p.upcoming_trips ? `Your ${p.upcoming_trips === 1 ? 'booking stays' : p.upcoming_trips + ' bookings stay'} valid and you can still open ${p.upcoming_trips === 1 ? 'it' : 'them'} under My trips with the reference and email.` : 'Your profile and sign-in are deleted.'} Your health questions are deleted too. This cannot be undone.</span>
      ${field({ id: 'dp', label: 'Enter your password to confirm', type: 'password', attrs: 'autocomplete="current-password"' })}
      <div class="row"><button class="btn ghost" type="button" id="d3">Keep my account</button><button class="btn danger" type="button" id="d2">Delete account</button></div></div>`;
    $('#dp').focus();
    $('#d3').addEventListener('click', () => { $('#dx').innerHTML = '<button class="btn ghost danger-text" type="button" id="d1">Delete my account</button>'; $('#d1').addEventListener('click', ask); $('#d1').focus(); });
    $('#d2').addEventListener('click', async (e) => {
      const pw = $('#dp').value; setErr('dp', pw ? '' : 'Enter your password'); if (!pw) { $('#dp').focus(); return; }
      e.target.disabled = true; e.target.textContent = 'Deleting';
      try { await api('POST', '/account/delete', { password: pw }); auth.set(null); localStorage.removeItem('auc-seen'); location.hash = '#/start/1'; }
      catch (err) { setErr('dp', err.status === 401 ? 'That password is not right' : err.message); $('#dp').focus(); e.target.disabled = false; e.target.textContent = 'Delete account'; }
    });
  };
  $('#d1').addEventListener('click', ask);
}
async function settings() {
  const a = auth.get(); const flash = settingsNotice ? notice(settingsNotice, 'ok') : ''; settingsNotice = '';
  if (!a) return view(`<h1 class="h-page">Settings</h1><div class="pad stack">${signInCard('profile')}
    <section class="card stack"><h2>About AUC Tours</h2><ul class="menu"><li><a href="#/contact">Contact us${I.chev}</a></li><li><a href="#/terms">Booking terms${I.chev}</a></li><li><a href="#/privacy">Privacy notice${I.chev}</a></li></ul></section>${tipsCard()}</div>`, 'Settings', { title: 'Settings', back: '#/' });
  view(`<h1 class="h-page">Settings</h1><div class="pad stack">
    <form class="card" id="pf2" novalidate><div class="row nowrap"><span class="avatar" aria-hidden="true">${esc(a.me.full_name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</span><span><b>${esc(a.me.full_name)}</b><br><span class="small muted">Traveller</span></span></div>
      <h2>Profile</h2>
      ${field({ id: 'pn', label: 'Full name', value: a.me.full_name, attrs: 'autocomplete="name"' })}
      ${field({ id: 'pe', label: 'Email', type: 'email', value: a.me.email, attrs: 'autocomplete="email"' })}
      ${field({ id: 'pp', label: 'WhatsApp number', type: 'tel', value: a.me.phone || '', attrs: 'autocomplete="tel"' })}
      <p class="small note" id="pdirty" hidden>Not saved yet. Your changes apply when you save.</p>
      <div id="pm">${flash}</div><div class="row"><button class="btn" type="submit">Save changes</button><button class="btn ghost" type="button" id="pcancel" hidden>Cancel</button></div></form>
    <form class="card" id="pw" novalidate><h2>Password</h2>
      ${field({ id: 'cp', label: 'Current password', type: 'password', attrs: 'autocomplete="current-password"' })}
      ${field({ id: 'np', label: 'New password', type: 'password', hint: 'At least 8 characters', attrs: 'autocomplete="new-password"' })}
      <div id="pwm"></div><div class="row"><button class="btn ghost" type="submit">Change password</button></div></form>
    <section class="card stack" aria-labelledby="nh"><h2 id="nh">Notifications</h2>
      <div class="row nowrap spread"><span><b>In the app</b><br><span class="small muted">Always on, so you never miss a trip change. Replies and trip updates arrive in Messages.</span></span><span class="chip green">On</span></div></section>
    <section class="card stack" aria-labelledby="dh"><h2 id="dh">Privacy and my data</h2>
      <div id="hc" class="stack"><b>Health information</b><span class="small muted">Checking</span></div>
      <button class="btn ghost" type="button" id="dl">Download my data</button>
      <div id="dx" class="stack"><button class="btn ghost danger-text" type="button" id="d1">Delete my account</button></div><div id="dm" aria-live="polite"></div></section>
    <section class="card stack"><h2>About AUC Tours</h2><ul class="menu"><li><a href="#/contact">Contact us${I.chev}</a></li><li><a href="#/terms">Booking terms${I.chev}</a></li><li><a href="#/privacy">Privacy notice${I.chev}</a></li></ul></section>
    ${tipsCard()}
    <button class="btn ghost" type="button" id="out">Sign out</button></div>`, 'Settings', { title: 'Settings', back: '#/' });
  const orig = { pn: a.me.full_name, pe: a.me.email, pp: a.me.phone || '' };
  const dirty = () => { const d = Object.keys(orig).some((k) => $('#' + k).value !== orig[k]); $('#pdirty').hidden = !d; $('#pcancel').hidden = !d; if (d) $('#pm').innerHTML = ''; };
  $('#pf2').addEventListener('input', dirty);
  $('#pcancel').addEventListener('click', () => { Object.entries(orig).forEach(([k, v]) => { $('#' + k).value = v; setErr(k, ''); }); dirty(); $('#pm').innerHTML = notice('Changes discarded.', 'ok'); $('#pn').focus(); });
  $('#pf2').addEventListener('submit', async (e) => {
    e.preventDefault(); const name = $('#pn').value.trim(), email = $('#pe').value.trim(), phone = $('#pp').value.trim();
    setErr('pn', name.length >= 2 ? '' : 'Enter your full name'); setErr('pe', validEmail(email) ? '' : 'Enter an email address like name@example.com');
    if (name.length < 2 || !validEmail(email)) { app.querySelector('[aria-invalid="true"]').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { const r = await api('PUT', '/account/me', { name, email, phone: phone || null }); auth.set({ token: a.token, me: r.tourist }); settingsNotice = 'Saved.'; return settings(); }
    catch (err) { $('#pm').innerHTML = notice(err.message); }
    btn.disabled = false; btn.textContent = 'Save changes';
  });
  $('#pw').addEventListener('submit', async (e) => {
    e.preventDefault(); const cp = $('#cp').value, np = $('#np').value;
    setErr('cp', cp ? '' : 'Enter your current password'); setErr('np', np.length >= 8 ? '' : 'Use at least 8 characters');
    if (!cp || np.length < 8) { app.querySelector('[aria-invalid="true"]').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Changing';
    try { await api('PUT', '/account/password', { current_password: cp, new_password: np }); $('#pwm').innerHTML = notice('Password changed.', 'ok'); $('#cp').value = ''; $('#np').value = ''; }
    catch (err) { $('#pwm').innerHTML = notice(err.message); }
    btn.disabled = false; btn.textContent = 'Change password';
  });
  privacyCard(a);
  $('#out').addEventListener('click', async () => { try { await api('POST', '/account/logout'); } catch { /* the session is dropped on this device anyway */ } auth.set(null); location.hash = '#/welcome'; });
}

// ---------- Health questions ----------
const TOPICS = ['Is this program right for my condition?', 'Changing a treatment session', 'Medication and travel', 'Something else'];
async function health() {
  let hours = 24; try { const r = await rules(); hours = r.health_reply_hours || 24; } catch { /* keep 24 */ }
  const s = saved.get() || {};
  // Prefilled from a request the office moved to the health team (#/health?name=...&email=...&booking=...).
  const pre = new URLSearchParams(location.hash.split('?')[1] || '');
  const preName = (pre.get('name') || '').slice(0, 120), preMail = (pre.get('email') || '').slice(0, 200), preRef = (pre.get('booking') || '').slice(0, 20);
  // From My trip on a health trip: medical details for the doctor, with the same consent and privacy as a question.
  const details = pre.get('details') === '1' && !!preRef; const DT = 'Medical details for my booking';
  let progs = []; try { progs = (await api('GET', '/tours')).tours.filter((t) => t.tour_type === 'Health'); } catch (err) { if (err.cancelled) throw err; }
  const progCard = progs.map((t) => `<a class="card row nowrap linkplain" href="#/tour/${esc(t.code)}"><span class="tick">${I.help}</span><span><b>${esc(t.name)}</b><br><span class="small muted">${t.next_departure ? 'Next start ' + day(t.next_departure.start_date) : 'Dates coming soon'} · ${esc(t.destination)}</span></span></a>`).join('');
  view(`<div class="pad stack"><h1>${details ? 'Health details for your trip' : 'Ask our health team'}</h1>
  <p class="muted">${details ? `For booking ${esc(preRef)}. Only our trained health staff read it, never your guide. If they have a question, they answer within ${hours} hours.` : `Only our trained health staff read your question. Most questions are answered within ${hours} hours.`}</p>
  ${!details && (preName || preMail) ? '<p class="note" role="status">Our team passed your message to the health team. Please write your question below and tick the consent box, so only they read it.</p>' : ''}
  ${details ? '' : progCard}
  <div class="two start">
  <form class="card" id="hf" novalidate aria-labelledby="hfh"><h2 id="hfh">${details ? 'Share your health details' : 'Ask a health question'}</h2>
    <fieldset><legend>${details ? 'Your health details' : 'Your question'}</legend>
      <div class="field"><label for="ht">What is it about?</label><select id="ht"><option value="">Choose one</option>${(details ? [DT, ...TOPICS] : TOPICS).map((x) => `<option ${details && x === DT ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><span class="err" id="ht-e" hidden></span></div>
      <div class="field"><label for="hq">${details ? 'Your health details' : 'Your question'}</label><textarea id="hq" rows="5" aria-describedby="hq-h"></textarea><span class="hint" id="hq-h">Please do not attach medical reports. If we need them, the health team will tell you how to share them safely.</span><span class="err" id="hq-e" hidden></span></div></fieldset>
    <fieldset><legend>How we reach you</legend>
      ${field({ id: 'hn', label: 'Your name', value: me() ? me().full_name : preName, attrs: 'autocomplete="name"' })}
      ${field({ id: 'he', label: 'Email', type: 'email', value: me() ? me().email : preMail || s.email || '', attrs: 'autocomplete="email"' + (me() ? ' readonly' : '') })}
      ${field({ id: 'hb', label: 'Booking reference (optional)', value: preRef || s.ref || '', hint: 'If you have booked, add the AT- reference so your guide knows to check with the office', attrs: 'autocapitalize="characters"' })}
      <div class="field"><label for="hr">How should we reply?</label><select id="hr"><option value="App and email">Here, with your reference and email</option><option value="Phone call">Phone call</option><option value="WhatsApp">WhatsApp</option></select></div>
      <div id="hpw" hidden>${field({ id: 'hp', label: 'Phone number', type: 'tel', attrs: 'autocomplete="tel"' })}</div></fieldset>
    <fieldset><legend>Your health information</legend>
      <p class="small">It is stored as sensitive data, seen only by trained health staff, and used only to answer you and plan your trip. You can ask us to delete it at any time.</p>
      <label class="check"><input type="checkbox" id="hc"><span>I agree that AUC Tours stores my health information for this purpose (<a href="#/privacy">privacy notice</a>).</span></label><span class="err" id="hc-e" hidden></span></fieldset>
    <div id="hm"></div><button class="btn" type="submit" id="hs" disabled aria-describedby="hs-r">Send to the health team</button><p class="small muted" id="hs-r">Tick the consent box to send.</p></form>
  <form class="card" id="lf" novalidate aria-labelledby="lfh"><h2 id="lfh">Check your answer</h2>
    ${field({ id: 'lr', label: 'Question reference', hint: 'It starts with HQ- and is shown when you send your question', attrs: 'autocapitalize="characters"' })}
    ${field({ id: 'le', label: 'Email you used', type: 'email', value: s.email || '', attrs: 'autocomplete="email"' })}
    <div id="lm"></div><div class="row"><button class="btn ghost" type="submit">Check answer</button></div></form></div></div>`, details ? 'Health details' : 'Health question', { title: details ? 'Health details' : 'Health question', back: details ? '#/trip/' + encodeURIComponent(preRef) : '#/' });
  $('#hr').addEventListener('change', (e) => { $('#hpw').hidden = e.target.value === 'App and email'; });
  // Send stays off until the consent box is ticked, and says why.
  $('#hc').addEventListener('change', (e) => { $('#hs').disabled = !e.target.checked; $('#hs-r').hidden = e.target.checked; if (e.target.checked) setErr('hc', ''); });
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
      sessionStorage.removeItem('auc-hd-' + v.reference);
      $('#hf').innerHTML = `<h2 id="hfh">${v.topic === DT ? 'Health details sent' : 'Question sent'}</h2>${notice(`Your reference is ${r.reference}. Only the health team can read ${v.topic === DT ? 'your health details' : 'your question'}.`, 'ok')}
        <p>${v.topic === DT ? 'If the health team has a question, they' : 'We'} reply within ${r.reply_within_hours} hours${v.reply_by === 'App and email' ? '. Check the answer here with your reference and email.' : ` by ${v.reply_by === 'WhatsApp' ? 'WhatsApp' : 'phone'}.`}</p>
        <div class="row">${v.reference ? `<a class="btn ghost" href="#/trip/${esc(v.reference)}">Back to my trip</a>` : '<a class="btn ghost" href="#/">Back to tours</a>'}</div>`;
      $('#lr').value = r.reference; $('#le').value = v.email; $('#hfh').focus?.();
    } catch (err) { $('#hm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send to the health team'; }
  });
  let fromLink = false;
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
    if (fromLink) { fromLink = false; $('#lfh').scrollIntoView({ block: 'start' }); }
  });
  // "Read the answer" in Messages opens #/health?ref=HQ-...: fill in the reference and the signed-in email and show the answer.
  const askRef = (pre.get('ref') || '').slice(0, 20), m = me();
  if (/^HQ-\d+$/i.test(askRef) && m && m.email) {
    $('#lr').value = askRef.toUpperCase(); $('#le').value = m.email;
    fromLink = true; $('#lf').requestSubmit($('#lf button[type=submit]'));
  }
}

// ---------- Help: message us and follow a request ----------
const REQ_TOPICS = ['Change my booking', 'Question about a trip', 'Problem during my trip', 'Complaint', 'Something else'];
// Help, as in the prototype: search, most-asked questions, topics, then message or call us.
async function help() {
  let r = {}; try { r = await rules(); } catch { /* the page still reads without the figures */ }
  const m = me(); const ask = m ? '#/messages' : '#/ask';
  const FAQ = [
    ['Is the price per person?', 'Yes. Every price is per person and already includes taxes, fees, park entry and your guide.'],
    ['Can I cancel?', policyLine(r) + ' If we cancel, you choose a new date or a full refund.'],
    ['What should I bring?', 'For desert safaris: warm layers for the night, a hat, sunscreen, closed shoes and your passport. Water and camping gear are provided. For health trips, your coordinator sends a list before you travel.'],
  ];
  const TOPICS = [
    ['Booking and payment', `Pick a date with seats, add your details and pay by card. Your seats are held for ${r.hold_minutes || 15} minutes while you pay. You get a booking reference straight away, and it shows under My trips.`, I.trips],
    ['Cancellations and refunds', policyLine(r) + ' If we cancel, you choose a new date or a full refund. Cancel from the trip page under My trips.', I.check],
    ['What to bring', FAQ[2][1], I.explore],
    ['During your trip', 'Message us or your guide from Messages. Your guide answers first; if it cannot be fixed, our office takes over with everything you already said.', I.msgs],
    ['Health trips', `Questions about a medical condition go to our trained health team only, with your consent, and are answered within ${r.health_reply_hours || 24} hours.`, I.help, '<a class="btn ghost" href="#/health">Ask a health question</a>'],
  ];
  view(`<div class="pad stack"><h1>How can we help?</h1>
    <label class="search"><span class="sr">Search help</span><input id="hq" type="search" placeholder="Search help" autocomplete="off"></label>
    <section class="card soft stack" id="hnone" hidden><b id="hnone-t"></b><span class="small muted">Ask us instead. We reply within ${r.reply_minutes || 15} minutes.</span><a class="btn" href="${ask}">Ask our team</a></section>
    <section class="stack" aria-labelledby="faq"><h2 id="faq">Most asked</h2>
      <div class="faq">${FAQ.map(([q, a]) => `<details class="hitem"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
    <section class="stack" aria-labelledby="tops"><h2 id="tops">Browse by topic</h2>
      <div class="faq">${TOPICS.map(([t, a, ic, extra]) => `<details class="hitem"><summary><span class="ti">${ic}</span>${esc(t)}</summary><p>${esc(a)}</p>${extra || ''}</details>`).join('')}</div></section>
    <section class="card stack" aria-labelledby="still"><h2 id="still">Still need help?</h2>
      <p class="small muted">Message us any time. We reply in the app, and you get a reference so you can follow it.</p>
      <a class="btn" href="${ask}">${I.msgs} Message us</a>
      <a class="btn ghost" href="tel:${CONTACT.phone.replace(/\s/g, '')}">Or call us: ${CONTACT.phone}</a><p class="small muted center">Phone line open ${CONTACT.hours}</p></section></div>`, 'Help', { title: 'Help', back: '#/' });
  const q = $('#hq');
  q.addEventListener('input', () => {
    const t = q.value.trim().toLowerCase(); let shown = 0;
    app.querySelectorAll('.hitem').forEach((d) => { const hit = !t || d.textContent.toLowerCase().includes(t); d.hidden = !hit; if (hit) shown++; if (t && hit) d.open = true; if (!t) d.open = false; });
    app.querySelectorAll('.faq').forEach((g) => { g.closest('section').hidden = !!t && ![...g.children].some((d) => !d.hidden); });
    $('#hnone').hidden = !t || shown > 0; $('#hnone-t').textContent = `Nothing matches "${q.value.trim()}".`;
  });
}

async function ask(ref) {
  let minutes = 15; try { const r = await rules(); minutes = r.reply_minutes || 15; } catch { /* keep 15 */ }
  const s = saved.get() || {}; const acct = me(); const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  // From a booking: the lead traveller's name is filled in, and during the trip we say that the guide answers first (T-02).
  const bref = (q.get('ref') || '').toUpperCase(); const bmail = acct ? acct.email : (kept.trips().find((x) => x.ref === bref) || {}).email || (s.ref === bref ? s.email : '');
  let bk = null; if (bref && bmail) { try { bk = (await api('GET', `/bookings/${encodeURIComponent(bref)}?email=${encodeURIComponent(bmail)}`)).booking; } catch (err) { if (err.cancelled) throw err; } }
  const guideFirst = bk && bk.guide && bk.progress && !bk.progress.finished ? esc(bk.guide.split(' ')[0]) : '';
  const esc15 = (RULES && RULES.escalate_minutes) || minutes;
  const preName = acct ? acct.full_name : (bk && bk.lead_name) || kept.name(bref) || (kept.trips()[0] || {}).name || '';
  const rqMail = (kept.reqs().find((x) => x.ref === (ref || '').toUpperCase()) || {}).email;
  const following = !!ref && !acct; // opened from Messages or My trip for one request: that request comes first
  // One title per screen (audit N-12): the page's h1 names the form, so the card has no second "Message us".
  const msgForm = `<form class="card" id="rf" novalidate aria-label="Your message to AUC Tours">
    <fieldset><legend>Your message</legend>
      <div class="field"><label for="rt">What is it about?</label><select id="rt"><option value="">Choose one</option>${REQ_TOPICS.map((x) => `<option ${q.get('topic') === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><span class="err" id="rt-e" hidden></span></div>
      <div class="field"><label for="rm">Your message</label><textarea id="rm" rows="5"></textarea><span class="err" id="rm-e" hidden></span></div></fieldset>
    <fieldset><legend>Who you are</legend>
      ${field({ id: 'rn', label: 'Your name', value: preName, attrs: 'autocomplete="name"' })}
      ${field({ id: 're', label: 'Email', type: 'email', value: acct ? acct.email : bmail || s.email || '', attrs: `autocomplete="email" ${acct ? 'readonly' : ''}` })}
      ${field({ id: 'rb', label: 'Booking reference (optional)', value: q.get('ref') || s.ref || '', hint: 'If your message is about a booking, add its AT- reference', attrs: 'autocapitalize="characters"' })}</fieldset>
    <div id="rmsg"></div><button class="btn" type="submit">Send message</button>
    <p class="small muted">Health questions go to our health team instead: <a href="#/health">ask a health question</a>.</p></form>`;
  // Following one request: the conversation comes first with the answer box under it; the lookup form stays folded away
  // once the request is loaded ("Find another request"), and a new message is a link, not a second form (audit N-12).
  const canAuto = !!((ref && (rqMail || s.email)) || (s.rq && s.email));
  const followForm = acct ? '' : `<form class="card" id="ff" novalidate aria-labelledby="ffh" ${following && canAuto ? 'hidden' : ''}><h2 id="ffh">${following ? 'Find a request' : 'Follow a request'}</h2>
    <p class="small muted">Requests sent from this device open by themselves. From another device, use the RQ- reference and your email.</p>
    ${field({ id: 'fr', label: 'Request reference', value: ref || s.rq || '', hint: 'It starts with RQ- and is shown when you send a message', attrs: 'autocapitalize="characters"' })}
    ${field({ id: 'fe', label: 'Email you used', type: 'email', value: rqMail || s.email || '', attrs: 'autocomplete="email"' })}
    <div id="fm"></div><div class="row"><button class="btn ghost" type="submit">Show request</button></div>${following ? '' : '<div id="fres" class="stack"></div>'}</form>`;
  const followPage = `<section class="card" id="conv" aria-label="Conversation"><div id="fres" class="stack">${canAuto ? '<p class="loading">Loading your request</p>' : '<p class="muted">Enter the reference and email below to open the request.</p>'}</div></section>
    ${followForm}
    <div class="row" id="fmore"><button type="button" class="inline-link linkplain" id="fother" aria-controls="ff" aria-expanded="${!canAuto}" ${canAuto ? '' : 'hidden'}>Find another request</button><a class="inline-link" href="#/ask">${I.msgs} Send a new message</a></div>`;
  view(`<div class="pad stack"><h1>${following ? 'Your request' : 'Message us'}</h1>
  <p class="muted" id="askline">${following ? 'Our replies and yours, in order. Answer under the conversation, or tell us when it is solved.' : guideFirst ? `You are on your trip, so your guide ${guideFirst} answers first. If it is not solved within ${esc15} minutes, our office takes over with everything you wrote.` : `Message us about a booking, a trip or anything else. We reply here within ${minutes} minutes during the day, and you get a reference so you can follow it.`}</p>
  ${following ? followPage : `<div class="two start">${msgForm + followForm}</div>`}</div>`, following ? 'Your request' : 'Message us', { title: following ? 'Messages' : bref ? 'My trip' : 'Help', back: following ? '#/messages' : bref ? '#/trip/' + encodeURIComponent(bref) : '#/help' });
  if (following) $('#fother').addEventListener('click', (e) => { const f = $('#ff'), open = f.hidden; f.hidden = !open; e.currentTarget.setAttribute('aria-expanded', String(open)); if (open) $('#fr').focus(); });
  if ($('#rf')) $('#rf').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#rmsg').innerHTML = '';
    const v = { topic: $('#rt').value, message: $('#rm').value.trim(), name: $('#rn').value.trim(), email: $('#re').value.trim(), booking_reference: $('#rb').value.trim().toUpperCase() };
    const errs = { rt: v.topic ? '' : 'Choose what your message is about', rm: v.message.length >= 5 ? '' : 'Write your message', rn: v.name.length >= 2 ? '' : 'Enter your name',
      re: validEmail(v.email) ? '' : 'Enter an email address like name@example.com', rb: !v.booking_reference || /^AT-\d+$/.test(v.booking_reference) ? '' : 'A booking reference looks like AT-4201' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try {
      const r = await api('POST', '/requests', v);
      localStorage.setItem('auc-booking', JSON.stringify({ ...s, email: v.email, rq: r.reference })); kept.req(r.reference, v.email);
      $('#rf').innerHTML = `<h2 id="rfh">Message sent</h2>${notice(`Your reference is ${r.reference}. ${guideFirst && v.booking_reference === bref ? `Your guide ${guideFirst} answers first.` : `We reply within ${r.reply_within_minutes} minutes during the day.`}`, 'ok')}
        ${acct ? '<p>Our reply appears in Messages, where you can answer it.</p><div class="row"><a class="btn ghost" href="#/messages">Open Messages</a></div>'
          : '<p>This request is saved on this device. Our reply shows in Messages, marked as new, so you do not need to note anything down.</p><div class="row"><button class="btn ghost" type="button" id="rfo">Show my request</button><a class="btn ghost" href="#/messages">Open Messages</a></div>'}`;
      if (!acct) { $('#fr').value = r.reference; $('#fe').value = v.email; $('#rfo').addEventListener('click', () => $('#ff').requestSubmit()); }
    } catch (err) { $('#rmsg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send message'; }
  });
  if (acct) return;
  $('#ff').addEventListener('submit', async (e) => { e.preventDefault(); await follow(); });
  if ((ref && (rqMail || s.email)) || (s.rq && s.email)) await follow();
}
async function follow() {
  const ref = $('#fr').value.trim().toUpperCase(), em = $('#fe').value.trim(); $('#fm').innerHTML = '';
  setErr('fr', ref ? '' : 'Enter your request reference'); setErr('fe', validEmail(em) ? '' : 'Enter the email you used');
  if (!ref || !validEmail(em)) { $(ref ? '#fe' : '#fr').focus(); return; }
  const btn = $('#ff button[type=submit]'); btn.disabled = true; btn.textContent = 'Finding';
  try {
    const { request: r } = await api('GET', `/requests/${encodeURIComponent(ref)}?email=${encodeURIComponent(em)}`); kept.req(r.reference, em); kept.read(r.reference); showRequest(r, em);
    // On the request page the lookup folds away once the request is open.
    if ($('#conv')) { $('#ff').hidden = true; const o = $('#fother'); o.hidden = false; o.setAttribute('aria-expanded', 'false'); }
  } catch (err) { if ($('#conv')) { $('#ff').hidden = false; $('#fres').innerHTML = '<p class="muted">Enter the reference and email below to open the request.</p>'; } else $('#fres').innerHTML = ''; $('#fm').innerHTML = notice(err.status === 404 ? 'We could not find a request with that reference and email. Check both and try again.' : err.message); }
  btn.disabled = false; btn.textContent = 'Show request';
}
function showRequest(r, em) {
  const who = r.handled_by === 'Guide' ? `your guide ${r.guide}` : 'our team';
  const state = r.status === 'Closed' ? ['Closed', 'grey'] : r.waiting_on === 'Guest' ? ['Replied, your turn', 'green'] : r.first_response_at ? [`With ${r.handled_by === 'Guide' ? 'your guide' : 'our team'}`, ''] : [`Waiting for ${r.handled_by === 'Guide' ? 'your guide' : 'our reply'}`, ''];
  const hx = $('#conv') ? 'h2' : 'h3'; // its own card on the request page, under the page title
  $('#fres').innerHTML = `<section aria-labelledby="rqh" class="stack"><div class="row spread"><${hx} id="rqh">${esc(r.reference)}: ${esc(r.subject)}</${hx}><span class="chip ${state[1]}">${state[0]}</span></div>
    ${r.booking ? `<p class="small muted">About booking ${esc(r.booking)}${r.tour ? ', ' + esc(r.tour) + ' on ' + day(r.start_date) : ''}.${r.status !== 'Closed' && r.handled_by === 'Guide' ? ` During your trip ${who} answers first.` : ''}</p>` : ''}
    <ul class="msgs">${r.updates.map((u) => `<li><div class="row spread"><b>${u.from_guest ? 'You' : esc(u.staff || 'AUC Tours')}</b><span class="small muted">${when(u.created_at)}</span></div><p>${esc(u.body)}</p>${u.link && u.link.startsWith('#/') ? `<a class="btn small" href="${esc(u.link)}">${u.link.startsWith('#/health') ? 'Ask the health team' : 'Open'} ${I.chev}</a>` : ''}</li>`).join('')}</ul>
    ${r.status === 'Closed' ? `<div id="fam"></div><p class="small muted">This request is closed. <a href="#/ask">Send a new message</a> if you need anything else.</p>`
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
  // The reply from our team or the guide appears by itself while this request is open.
  const rsig = (x) => JSON.stringify([x.updates.length, x.status, x.waiting_on]);
  const here = location.hash, s0 = rsig(r), box = $('#fres').firstElementChild;
  watch({ current: () => location.hash === here && document.body.contains(box), check: async () => {
    const { request: n } = await api('GET', `/requests/${encodeURIComponent(r.reference)}?email=${encodeURIComponent(em)}`);
    if (rsig(n) !== s0 && document.body.contains(box)) await keepTyping(['#fa'], () => { kept.read(n.reference); showRequest(n, em); });
  } });
}

// ---------- About pages: contact, booking terms, privacy. Figures come from the live settings. ----------
const CONTACT = { phone: '+20 2 2795 1234', email: 'hello@auctours.example', hours: '9:00 to 21:00 Cairo time' };
async function contact() {
  let r = {}; try { r = await rules(); } catch { /* the page still reads without the figures */ }
  view(`<div class="pad stack"><h1>Contact us</h1><p class="muted">AUC Tours, Cairo, Egypt. Desert safaris and health trips.</p>
  <div class="two start">
  <section class="card" aria-labelledby="c1"><h2 id="c1">Fastest: message us in the app</h2>
    <p>We reply within ${r.reply_minutes || 15} minutes during office hours, and you can follow every request with its reference.</p>
    <div class="row"><a class="btn" href="#/ask">Message us</a><a class="btn ghost" href="#/health">Ask a health question</a></div>
    <p class="small muted">Health questions go to our health team and are answered within ${r.health_reply_hours || 24} hours.</p></section>
  <section class="card" aria-labelledby="c2"><h2 id="c2">Phone, WhatsApp and email</h2>
    <p><b>Phone and WhatsApp:</b> <a href="tel:${CONTACT.phone.replace(/\s/g, '')}">${CONTACT.phone}</a></p>
    <p><b>Email:</b> <a href="mailto:${CONTACT.email}">${CONTACT.email}</a></p>
    <p><b>Office hours:</b> ${CONTACT.hours}</p>
    <p class="small muted">On the trip your guide answers first. If the guide cannot reply within ${r.escalate_minutes || 15} minutes, the office takes over.</p></section></div>
  <section class="card" aria-labelledby="c3"><h2 id="c3">Your data</h2><p>With an account, download your data or delete your account any time in Settings, under Privacy and my data. Without an account, email us from the address you booked with and we do it within 30 days. See the <a href="#/privacy">privacy notice</a>.</p></section></div>`, 'Contact', { title: 'Contact', back: '#/settings' });
}
async function terms() {
  let r = {}; try { r = await rules(); } catch { /* fall back to general wording */ }
  const n = (k, d) => r[k] ?? d;
  view(`<div class="pad stack"><h1>Booking terms</h1><p class="muted">The rules that apply to every booking, in plain words. The figures are the ones in force today; the cancellation terms shown when you pay are the ones that apply to your booking.</p>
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
  <section class="card" aria-labelledby="t7"><h2 id="t7">7. Law</h2><p>These terms are governed by the laws of Egypt. Questions: <a href="#/contact">contact us</a>.</p></section></div>`, 'Booking terms', { title: 'Booking terms', back: '#/settings' });
}
async function privacy() {
  view(`<div class="pad stack"><h1>Privacy notice</h1><p class="muted">What we keep about you, why, who sees it and for how long.</p>
  <section class="card" aria-labelledby="p1"><h2 id="p1">What we collect</h2>
    <p>Your name, email, phone number if you give it, the names of the people travelling with you, your hotel or pick-up place, and the messages you send us.</p>
    <p>Card details are handled by the payment provider. We keep only the payment reference, never the card number.</p></section>
  <section class="card" aria-labelledby="p2"><h2 id="p2">Why</h2>
    <p>To run your booking, reach you about your trip, answer your requests and improve the tours. We do not send marketing unless you ask for it.</p></section>
  <section class="card" aria-labelledby="p3"><h2 id="p3">Health information</h2>
    <p>If you ask our health team a question, it is stored only with your consent, encrypted, and seen only by trained health staff. Your guide sees only that you have a note to discuss with the office, never what it says.</p>
    <p>You can withdraw consent and have it deleted at any time: in Settings under Privacy and my data, or <a href="#/contact">contact us</a>.</p></section>
  <section class="card" aria-labelledby="p4"><h2 id="p4">Who sees what</h2>
    <p>Office staff see bookings and messages. Your guide sees the guest list for the trip, the pick-up place and the phone number you gave. Outside AUC Tours, only the suppliers who run the trip get what they need, for example the camp or hotel gets the names of your party.</p></section>
  <section class="card" aria-labelledby="p5"><h2 id="p5">How long</h2>
    <p>Booking records for 5 years for accounting. Messages and requests for 2 years. Health questions until you withdraw consent, or 2 years after the trip.</p></section>
  <section class="card" aria-labelledby="p6"><h2 id="p6">Your rights</h2>
    <p>With an account, download your data or delete your account in Settings, under Privacy and my data. Without an account, ask for a copy or for deletion and we do it within 30 days. Email <a href="mailto:${CONTACT.email}">${CONTACT.email}</a> from the address you booked with.</p>
    <p>We follow Egypt's Personal Data Protection Law No. 151 of 2020.</p></section>
  <section class="card" aria-labelledby="p7"><h2 id="p7">This app</h2>
    <p>It keeps the booking and request references and the email you used on your own device, so My trips and Messages open without typing them again. You can remove them under My trips. There are no tracking cookies.</p></section></div>`, 'Privacy notice', { title: 'Privacy', back: '#/settings' });
}


// ---------- Router ----------
async function route() {
  clearInterval(timer);
  const [, page, a] = (location.hash || '#/').split('?')[0].split('/');
  const b = (location.hash || '#/').split('?')[0].split('/')[3];
  routeHash = location.hash || '#/';
  pageCtrl.abort(); pageCtrl = new AbortController();
  tabs.querySelectorAll('a').forEach((n) => n.removeAttribute('aria-current'));
  const cur = page === 'trip' ? 'trip' : page === 'messages' ? 'messages' : (!page ? 'explore' : null); if (cur) tabs.querySelector(`[data-nav="${cur}"]`).setAttribute('aria-current', 'page');
  try {
    if (!page && !localStorage.getItem('auc-seen') && !me()) { location.hash = '#/start/1'; return; }
    else if (!page) await explore();
    else if (page === 'start' && a === 'choose') choose();
    else if (page === 'start') intro(a);
    else if (page === 'welcome') welcome();
    else if (page === 'signin') await signin('in');
    else if (page === 'create') await signin('up');
    else if (page === 'tour') await tour(a);
    else if (page === 'book') await checkout(a, b);
    else if (page === 'pay') await pay(a);
    else if (page === 'done') { location.hash = '#/trip/' + a + '?paid=1'; }
    else if (page === 'trip' && a) await tripPage(a, b);
    else if (page === 'trip') await trips();
    else if (page === 'messages') await messages();
    else if (page === 'settings') await settings();
    else if (page === 'health') await health();
    else if (page === 'help') await help();
    else if (page === 'ask') await ask(a || '');
    else if (page === 'contact') await contact();
    else if (page === 'terms') await terms();
    else if (page === 'privacy') await privacy();
    else view(`<div class="pad stack"><h1>Page not found</h1><a class="btn ghost" href="#/">Go to tours</a></div>`, 'Not found', { title: 'Not found', back: '#/' });
  } catch (e) { if (!e.cancelled && !stale()) fail(e); }
}
app.addEventListener('click', (e) => { const j = e.target.closest('[data-jump]'); if (j) jump(j.dataset.jump); });
addEventListener('hashchange', route);
route();
