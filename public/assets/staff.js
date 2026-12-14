import { $, esc, egp, day, api, logo, notice, field, setErr, validEmail, sentence, pwField, mySettings, wireMySettings, icon, initials, coach, closeTips, busySince, watch, keepTyping } from './common.js';
import { tourChecks, fixMessage } from './tourcheck.js';
import { dashboard } from './dashboard.js';

$('#brand').innerHTML = logo() + '<span><b>AUC</b><span>STAFF</span></span>';
// Under the logo, as in the prototype: "Staff console · Sun 6 Dec" (Cairo's day).
$('#brand').insertAdjacentHTML('afterend', `<span class="small muted consoleday">Staff console · ${day(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }))}</span>`);
const root = $('#root');
// The sign-in lives in this tab only, unless the person ticks "Keep me signed in" (then on this computer until the 12-hour session ends).
const S = {
  get: () => JSON.parse(sessionStorage.getItem('auc-staff') || localStorage.getItem('auc-staff') || 'null'),
  set: (v, keep) => {
    if (!v) { sessionStorage.removeItem('auc-staff'); localStorage.removeItem('auc-staff'); return; }
    const kept = keep === undefined ? !!localStorage.getItem('auc-staff') : keep;
    (kept ? localStorage : sessionStorage).setItem('auc-staff', JSON.stringify(v));
    (kept ? sessionStorage : localStorage).removeItem('auc-staff');
  },
};
// Requests belong to the page that started them: leaving the page cancels them, so a slow page never paints over the next one.
let pageCtrl = new AbortController();
const call = (m, p, b) => api(m, p, b, (S.get() || {}).token, pageCtrl.signal);
const isMD = () => (S.get() || {}).staff?.role === 'Managing Director';
// Database access left the console (the course instructor has a Supabase invite instead), so a reviewer opens nothing.
const isReviewer = () => (S.get() || {}).staff?.role === 'Reviewer';
// The health team's role only opens Health questions (and their own settings); the office roles open the rest.
const isHealthOnly = () => (S.get() || {}).staff?.role === 'Health Team';
const home = () => isHealthOnly() ? '#/health' : isMD() ? '#/dashboard' : '#/queue'; // MD lands on the business dashboard, customer care on the service queue
// ---------- Navigation: every page in one list, grouped per role. The rail shows the groups; "Log a call or message" is a
// button in the top bar and the service queue, and the person's own settings are in the account menu. ----------
const PAGES = {
  dashboard: ['Dashboard', 'chart'], week: ['This week', 'calendar'], approvals: ['Approvals', 'approve'],
  queue: ['Service queue', 'inbox'], reviews: ['Reviews', 'star'], health: ['Health questions', 'heart'],
  departures: ['Tour management', 'map'], design: ['Tour design', 'pen'], settings: ['Admin settings', 'sliders'],
};
const NAV = {
  'Managing Director': [['Today', ['dashboard', 'week', 'approvals']], ['Customers', ['queue', 'reviews', 'health']], ['Tours', ['departures', 'design']], ['Manage', ['settings']]],
  'Customer Care': [['Today', ['queue', 'approvals']], ['Customers', ['reviews', 'health']], ['Tours', ['departures', 'design']]],
  'Health Team': [['Customers', ['health']]],
};
const nav = () => { const me = (S.get() || {}).staff || {}; return (NAV[me.role] || NAV['Customer Care']).map(([g, ks]) => [g, ks.filter((k) => k !== 'health' || me.health_access)]).filter(([, ks]) => ks.length); };
const menu = () => nav().flatMap(([, ks]) => ks);
const canLogCalls = () => ['Managing Director', 'Customer Care'].includes((S.get() || {}).staff?.role);
// Side menu counts: requests without a first reply, approvals waiting (managing director), reviews to answer. Fetched again on every page.
// week (managing director): last week's summary is ready from Monday 08:00 Cairo and not opened yet.
const BADGE = { queue: 'new, not answered yet', approvals: 'waiting for you', reviews: 'to answer' };
let badges = {}, badgeBusy = false;
const badgeSr = (k) => !badges[k] ? '' : k === 'week' ? ', last week\'s summary is ready' : `, ${badges[k]} ${BADGE[k]}`;
const badgeHtml = (k) => !badges[k] ? '' : ` <span class="badge" data-badge="${k}" aria-hidden="true">${k === 'week' ? 'New' : badges[k]}</span>`;
// Each rail item keeps its full name as its accessible name, the count included, so it reads the same when the rail shows icons only.
function paintBadges() { document.querySelectorAll('.side a[data-k]').forEach((a) => { const k = a.dataset.k; a.querySelector('.badge')?.remove(); if (badges[k]) a.insertAdjacentHTML('beforeend', badgeHtml(k)); a.setAttribute('aria-label', PAGES[k][0] + badgeSr(k)); }); }
// The menu counts stay current while the console is open.
setInterval(() => { if (!document.hidden && (S.get() || {}).token) refreshBadges(); }, 20000);
async function refreshBadges() {
  const me = (S.get() || {}).staff || {};
  if (badgeBusy || !['Managing Director', 'Customer Care'].includes(me.role)) return;
  badgeBusy = true;
  try { const b = await api('GET', '/staff/badges', null, (S.get() || {}).token); badges = { queue: b.queue, approvals: b.approvals, reviews: b.reviews, week: b.week }; paintBadges(); }
  catch { /* the counts are a convenience: the pages themselves show the numbers */ }
  finally { badgeBusy = false; }
}

// The rail: names and icons, or icons only (names as tooltips). The choice is kept in this browser; below 1100px wide it starts as icons.
const RAIL = 'auc-rail';
const railMin = () => { const v = localStorage.getItem(RAIL); return v ? v === 'icons' : innerWidth < 1100; };
const railToggle = (min) => `${icon(min ? 'panelOpen' : 'panel')}<span class="lbl">${min ? 'Expand menu' : 'Collapse menu'}</span>`;
function setRail(min) {
  const c = $('#console'), t = $('#railt'); if (!c || !t) return;
  c.classList.toggle('rail-min', min);
  t.setAttribute('aria-expanded', String(!min)); t.setAttribute('aria-label', min ? 'Expand menu' : 'Collapse menu'); t.innerHTML = railToggle(min);
}
matchMedia('(max-width: 1099px)').addEventListener('change', () => { if (!localStorage.getItem(RAIL)) setRail(railMin()); });
const railLink = (k, cur) => { const [l, ic] = PAGES[k]; return `<a href="#/${k}" data-k="${k}" aria-label="${esc(l + badgeSr(k))}" ${k === cur ? 'aria-current="page"' : ''}>${icon(ic)}<span class="lbl">${l}</span>${badgeHtml(k)}</a>`; };
const rail = (cur) => { const min = railMin(); return `<nav class="side" id="rail" aria-label="Console">
  ${nav().map(([g, ks], i) => `<div class="rail-g" role="group" aria-labelledby="rg${i}"><p class="rail-h" id="rg${i}">${g}</p>${ks.map((k) => railLink(k, cur)).join('')}</div>`).join('')}
  <div class="rail-foot"><button type="button" class="rail-t" id="railt" aria-controls="rail" aria-expanded="${!min}" aria-label="${min ? 'Expand menu' : 'Collapse menu'}">${railToggle(min)}</button></div></nav>`; };
function wireRail() {
  $('#railt').addEventListener('click', () => { const min = !$('#console').classList.contains('rail-min'); localStorage.setItem(RAIL, min ? 'icons' : 'names'); setRail(min); });
  // The page you are on, chosen again from the menu, loads afresh (new requests, new reviews), as the address does not change.
  $('#rail').addEventListener('click', (e) => { const l = e.target.closest('a[href^="#/"]'); if (l && !leaveGuard && l.getAttribute('href') === (location.hash || '#/')) { e.preventDefault(); route(); } });
  // Up and down arrows move through the rail, Home and End jump to its ends; Tab works as usual.
  $('#rail').addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...$('#rail').querySelectorAll('a, .rail-t')], at = items.indexOf(document.activeElement); if (at < 0) return;
    e.preventDefault();
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[to].focus();
  });
}

// Top bar: "Log a call or message" for everyone who takes calls, and the account menu (initials, name and role).
function header(cur) {
  const me = S.get().staff;
  $('#hacts').innerHTML = canLogCalls() ? `<a class="btn small" id="logcall" href="#/calls" ${cur === 'calls' ? 'aria-current="page"' : ''}>${icon('phone')}Log a call or message</a>` : '';
  $('#acct').innerHTML = `<button type="button" class="acct-b" id="acctb" aria-expanded="false" aria-controls="acctm" aria-label="Account: ${esc(me.full_name)}, ${esc(me.role)}">
    <span class="av" aria-hidden="true">${esc(initials(me.full_name))}</span><span class="acct-n" aria-hidden="true"><b>${esc(me.full_name)}</b><span>${esc(me.role)}</span></span>${icon('down')}</button>
    <div class="acct-m" id="acctm" hidden><div class="acct-who"><b>${esc(me.full_name)}</b><span class="small muted">${esc(me.role)}</span>${me.email ? `<span class="small muted">${esc(me.email)}</span>` : ''}</div>
      <a href="#/me" ${cur === 'me' ? 'aria-current="page"' : ''}>${icon('user')}My settings</a>
      <button type="button" id="tipsb">${icon('help')}Show tips again</button>
      <a href="/" target="_blank" rel="noopener">${icon('home')}Traveller site<span class="sr"> (opens in a new tab)</span></a>
      <div class="sep" role="separator"></div>
      <button type="button" id="out">${icon('out')}Sign out</button></div>`;
  const b = $('#acctb'), m = $('#acctm'), items = () => [...m.querySelectorAll('a, button')];
  const open = (v, focus = true) => { m.hidden = !v; b.setAttribute('aria-expanded', String(v)); if (v && focus) items()[0].focus(); };
  b.addEventListener('click', () => open(m.hidden));
  b.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); open(true); } });
  m.addEventListener('keydown', (e) => {
    const l = items(), at = l.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); open(false); b.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); l[(at + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); l[e.key === 'Home' ? 0 : l.length - 1].focus(); }
  });
  $('#acct').addEventListener('focusout', (e) => { if (!m.hidden && e.relatedTarget && !$('#acct').contains(e.relatedTarget)) open(false, false); });
  m.addEventListener('click', (e) => { if (e.target.closest('a')) open(false, false); });
  $('#tipsb').addEventListener('click', () => { open(false, false); localStorage.removeItem(tipsKey()); showConsoleTips(true); });
  $('#out').addEventListener('click', async () => { leaveGuard = null; closeTips(); try { await call('POST', '/staff/logout'); } catch { /* already ended */ } S.set(null); location.hash = '#/'; route(); });
}
document.addEventListener('click', (e) => { const m = $('#acctm'); if (m && !m.hidden && !e.target.closest('#acct')) { m.hidden = true; $('#acctb').setAttribute('aria-expanded', 'false'); } });

// ---------- First-run tips: per role, shown once per staff member (kept in this browser), again from the account menu ----------
const tipsKey = () => 'auc-staff-tips:' + (((S.get() || {}).staff || {}).email || '');
const tipsSeen = () => { try { return JSON.parse(localStorage.getItem(tipsKey()) || '{}') || {}; } catch { return {}; } };
const tipsMark = (k) => localStorage.setItem(tipsKey(), JSON.stringify({ ...tipsSeen(), [k]: 1 }));
const TIP = {
  dashboard: { at: '.side a[data-k="dashboard"]', t: 'Start with the dashboard', p: 'How bookings, revenue and service are doing, and what needs you today.' },
  approvals: { at: '.side a[data-k="approvals"]', t: 'Approvals wait for you', p: 'Refund exceptions and remedies only happen once you sign them off. The number shows how many are waiting.' },
  design: { at: '.side a[data-k="design"]', t: 'Design and publish tours', p: 'Build each tour day by day, set its price and publish it when the checks pass.' },
  settings: { at: '.side a[data-k="settings"]', t: 'Admin settings', p: 'Rules and targets, staff and roles, guides, suppliers and message templates, all in one place.' },
  queue: { at: '.side a[data-k="queue"]', t: 'Your service queue', p: 'Every guest request in one list. The number shows the new ones, not answered yet.' },
  call: { at: '#logcall', t: 'Took a call or a message? Log it', p: 'Each call, WhatsApp or email becomes a request with the guest attached, so nothing gets lost.' },
  reviews: { at: '.side a[data-k="reviews"]', t: 'Answer reviews', p: 'Public reviews from the tour pages, the ones that need an answer first.' },
  departures: { at: '.side a[data-k="departures"]', t: 'Tour management', p: 'Departures, guides and each trip\'s preparation, with what needs attention at the top.' },
  health: { at: '.side a[data-k="health"]', t: 'Health questions', p: 'Only trained staff see these. Answer each one within the reply time set by the managing director.' },
  question: { at: '#pane .fbar', t: 'Find a question', p: 'Search by name or reference, or switch between waiting, answered and moved. Open a question to read it and answer.' },
  rail: { at: '#railt', t: 'More room when you need it', p: 'Collapse the menu to icons. Point at an icon, or move to it with the keyboard, to see its name.' },
  account: { at: '#acctb', t: 'Your account', p: 'Your own settings, Show tips again and Sign out are here.' },
};
const consoleTips = () => {
  const me = (S.get() || {}).staff || {};
  const keys = me.role === 'Managing Director' ? ['dashboard', 'approvals', 'design', 'settings', 'rail', 'account']
    : me.role === 'Health Team' ? ['health', 'question', 'rail', 'account']
    : me.health_access ? ['queue', 'call', 'health', 'reviews', 'account'] : ['queue', 'call', 'reviews', 'departures', 'account'];
  return keys.map((k) => TIP[k]);
};
// Tips for one page, shown the first time the person opens it (after the first-run tips).
const PAGE_TIPS = {
  queue: [{ at: '.views', t: 'Views by whose turn it is', p: 'Needs a reply shows the requests waiting on us. The other views show new requests, complaints, trips running now, the manager\'s cases and closed requests.' },
    { at: '#q-q', t: 'Find a request fast', p: 'Search by reference, guest name, email or subject, then narrow down by priority, type, channel, owner or tour.' }],
  health: [{ at: '#hq-list a.btn', t: 'Open a question', p: 'Each question has its own page with who asked, how they want the reply and the time left.' }],
  request: [{ at: '[aria-label="Templates"]', t: 'Reply templates', p: 'Start a reply from a template, then replace the [brackets] before you send.' },
    { at: '#rs2', t: 'Send and wait', p: 'Hands the turn to the guest. The request closes by itself if they do not answer in time.' }],
};
function showConsoleTips(now) {
  if (!now && tipsSeen().console) return;
  const here = routeHash, t0 = Date.now();
  setTimeout(() => {
    if (here !== routeHash || document.querySelector('.tip') || (!now && (tipsSeen().console || busySince(t0)))) return;
    if (coach(consoleTips(), (how) => { if (how === 'skip') tipsMark('off'); })) tipsMark('console');
  }, now ? 0 : 400);
}
function pageTips(key) {
  const seen = tipsSeen(); if (!seen.console || seen.off || seen[key]) return;
  const here = routeHash, t0 = Date.now();
  setTimeout(() => {
    if (here !== routeHash || document.querySelector('.tip') || tipsSeen()[key] || busySince(t0)) return;
    if (coach(PAGE_TIPS[key], (how) => { if (how === 'skip') tipsMark('off'); })) tipsMark(key);
  }, 400);
}

// The hash the current route was started for; a page the user has already left must not paint over the new one.
let routeHash = '';
let leaveGuard = null; // set by a page with unsaved changes: (target hash) => true to stay and ask
const stale = () => (location.hash || '#/') !== routeHash;
function shell(cur, html, title) {
  if (stale()) return;
  header(cur);
  root.innerHTML = `<main class="console${railMin() ? ' rail-min' : ''}" id="console">${rail(cur)}<section id="pane" tabindex="-1">${html}</section></main>`;
  wireRail();
  document.title = title + ' · AUC Tours staff';
  $('#pane').focus({ preventScroll: true });
  refreshBadges();
  showConsoleTips();
}
// Paints the page; false when the person has already left it, so the page stops there and wires nothing.
const pane = (html) => { if (stale() || !$('#pane')) return false; $('#pane').innerHTML = html; return true; };
// A page opened from a button or tab on the same page (not through the address): its errors show in the page, like route() does.
const reopen = (page) => (...args) => page(...args).catch((e) => {
  if (e.cancelled || stale()) return;
  if (e.status === 401) { S.set(null); login('Your session has ended. Please sign in again.'); return; }
  const p = $('#pane'); if (p) p.innerHTML = notice(e.message);
});

// Skip link (audit S-25): the first stop for the keyboard, straight to the page content past the top bar and the menu.
document.body.insertAdjacentHTML('afterbegin', '<a class="skip" id="skip" href="#pane">Skip to content</a>');
$('#skip').addEventListener('click', (e) => { e.preventDefault(); const t = $('#pane') || $('#em'); if (t) t.focus(); });

// ---------- Lists: one filter bar for every console list ----------
// A search box with its label, filter selects and on/off chips, the number of results (announced), and Clear filters.
// The filters live in the address (#/page?q=...&tour=...). They replace the current history entry as they change, so Back
// from an opened item comes back to the same filtered list. A list with no results says so, with Clear filters.
const qsNow = () => new URLSearchParams((location.hash || '').split('?')[1] || '');
function setQs(obj) {
  const [path] = (location.hash || '#/').split('?');
  const u = new URLSearchParams(Object.entries(obj).filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false).map(([k, v]) => [k, v === true ? '1' : String(v)]));
  const h = path + (u.toString() ? '?' + u : '');
  if (h !== (location.hash || '#/')) { history.replaceState(null, '', h); routeHash = h; }
}
// f: { id, label, hint, selects: [{ k, label, options: [[value, text]] }], dates: [{ k, label }], chips: [{ k, label }], noun: ['request', 'requests'] }
// Reads its state from the address; f.keep() gives what else stays in the address (a view or tab).
function filterState(f) {
  const u = qsNow(), st = { q: u.get('q') || '' };
  (f.selects || []).forEach((x) => { const v = u.get(x.k) || ''; st[x.k] = x.options.some(([o]) => o === v) ? v : (x.options[0] || [''])[0]; });
  (f.dates || []).forEach((x) => { const v = u.get(x.k) || ''; st[x.k] = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; });
  (f.chips || []).forEach((x) => { st[x.k] = u.get(x.k) === '1'; });
  return st;
}
const filterBar = (f, st) => `<div class="fbar" role="search" aria-label="${esc(f.aria || 'Search and filter')}">
  <div class="field fsearch"><label for="${f.id}-q">${esc(f.label)}</label><span class="hint" id="${f.id}-qh">${esc(f.hint)}</span><input id="${f.id}-q" type="search" value="${esc(st.q)}" maxlength="80" autocomplete="off" aria-describedby="${f.id}-qh" aria-controls="${f.id}-list"></div>
  ${(f.selects || []).map((x) => `<div class="field"><label for="${x.id || f.id + '-' + x.k}">${esc(x.label)}</label><select id="${x.id || f.id + '-' + x.k}" data-fk="${x.k}" aria-controls="${f.id}-list">${x.options.map(([v, l]) => `<option value="${esc(v)}" ${v === st[x.k] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}
  ${(f.dates || []).length ? `<div class="fdates">${f.dates.map((x) => `<div class="field"><label for="${f.id}-${x.k}">${esc(x.label)}</label><input id="${f.id}-${x.k}" type="date" data-fk="${x.k}" value="${esc(st[x.k])}" class="narrowdate${st[x.k] ? '' : ' empty'}"></div>`).join('')}</div>` : ''}
  ${(f.chips || []).length ? `<fieldset class="fchips"><legend class="sr">Show only</legend>${f.chips.map((x) => `<label class="fchip"><input type="checkbox" data-fk="${x.k}" ${st[x.k] ? 'checked' : ''}><span>${esc(x.label)}</span></label>`).join('')}</fieldset>` : ''}
  <div class="fend"><span class="fcount" id="${f.id}-n" role="status" aria-live="polite"></span><button type="button" class="btn ghost small" id="${f.id}-clr" data-fclear hidden>Clear filters</button></div></div>`;
const filtersOn = (f, st) => !!st.q.trim() || (f.selects || []).some((x) => st[x.k] !== (x.options[0] || [''])[0]) || (f.dates || []).some((x) => st[x.k]) || (f.chips || []).some((x) => st[x.k]);
// What an empty filtered list shows: a plain sentence and Clear filters.
const noMatch = (f, what) => `<div class="empty" role="status"><p>${esc(what || `No ${f.noun[1]} match these filters.`)}</p><button type="button" class="btn ghost" data-fclear>Clear filters</button></div>`;
// paint(st) draws the list and returns [shown, total]. Wired once per page; Clear filters works from the bar and the empty list.
function wireFilters(f, st, paint) {
  const box = $('#pane');
  const draw = () => {
    const [n, total] = paint(st);
    const on = filtersOn(f, st);
    const c = $(`#${f.id}-n`); if (c) c.textContent = on ? `${n} of ${total} ${total === 1 ? f.noun[0] : f.noun[1]}` : `${total} ${total === 1 ? f.noun[0] : f.noun[1]}`;
    const b = $(`#${f.id}-clr`); if (b) b.hidden = !on || !!box.querySelector('.empty [data-fclear]'); // one Clear filters at a time (audit N-22): the empty list has its own
    // The item open beside the list (a guide, a template) stays open while the filters change.
    setQs({ open: qsNow().get('open') || '', ...(f.keep ? f.keep() : {}), q: st.q.trim(), ...Object.fromEntries((f.selects || []).map((x) => [x.k, st[x.k] === (x.options[0] || [''])[0] ? '' : st[x.k]])),
      ...Object.fromEntries((f.dates || []).map((x) => [x.k, st[x.k]])), ...Object.fromEntries((f.chips || []).map((x) => [x.k, st[x.k]])) });
  };
  const q = $(`#${f.id}-q`);
  if (q) q.addEventListener('input', () => { st.q = q.value; draw(); });
  box.querySelectorAll('.fbar [data-fk]').forEach((el) => el.addEventListener('change', () => { st[el.dataset.fk] = el.type === 'checkbox' ? el.checked : el.value; if (el.type === 'date') el.classList.toggle('empty', !el.value); draw(); }));
  box.addEventListener('click', (e) => {
    if (!e.target.closest('[data-fclear]')) return;
    st.q = ''; (f.selects || []).forEach((x) => { st[x.k] = (x.options[0] || [''])[0]; }); (f.dates || []).forEach((x) => { st[x.k] = ''; }); (f.chips || []).forEach((x) => { st[x.k] = false; });
    if (q) q.value = ''; box.querySelectorAll('.fbar [data-fk]').forEach((el) => { if (el.type === 'checkbox') el.checked = false; else el.value = st[el.dataset.fk]; });
    draw(); if (q) q.focus();
  });
  draw();
  return draw;
}
const has = (q, ...vals) => { const t = String(q || '').trim().toLowerCase(); return !t || vals.some((v) => String(v ?? '').toLowerCase().includes(t)); };
// Tabs inside a page (role tablist): arrow keys move between them, the panel follows, the choice is kept in the address.
function wireTabs(sel, onShow) {
  const tabs = [...document.querySelectorAll(sel + ' [role=tab]')];
  const show = (t, focus) => {
    tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; const p = document.getElementById(x.getAttribute('aria-controls')); if (p) p.hidden = !on; });
    if (focus) t.focus(); onShow(t.dataset.tab);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t, false));
    t.addEventListener('keydown', (e) => {
      const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; const j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : k ? (i + k + tabs.length) % tabs.length : -1;
      if (j < 0) return; e.preventDefault(); show(tabs[j], true);
    });
  });
  return (key) => { const t = tabs.find((x) => x.dataset.tab === key); if (t) show(t, false); };
}
// A page's header: its title, the one-line description under it, and its main action on the right.
const pageHead = (title, lede, action = '') => `<div class="row spread phead"><h1>${title}</h1>${action ? `<div class="row pacts">${action}</div>` : ''}</div><p class="muted">${lede}</p>`;

// ---------- Sign in ----------
function login(msg) {
  $('#acct').innerHTML = ''; $('#hacts').innerHTML = ''; closeTips();
  document.title = 'Staff sign-in · AUC Tours';
  root.innerHTML = `<main><form class="card signin" id="f" novalidate>
    <h1>Staff sign-in</h1><p class="muted">For AUC Tours staff. You see the screens for your role: customer care, tours or management. Health information is shown only to trained staff.</p>
    ${msg ? notice(msg) : ''}
    ${field({ id: 'em', label: 'Work email', type: 'email', attrs: 'autocomplete="username"' })}
    ${pwField({ id: 'pw', label: 'Password', attrs: 'autocomplete="current-password"' })}
    <label class="check"><input type="checkbox" id="keep"><span>Keep me signed in on this computer<br><span class="small muted">For your own computer only. You are signed out after 12 hours either way.</span></span></label>
    <div id="msg"></div><button class="btn" type="submit">Sign in</button></form></main>`;
  $('#em').focus();
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#em').value.trim(), password = $('#pw').value;
    setErr('em', validEmail(email) ? '' : 'Enter your work email'); setErr('pw', password ? '' : 'Enter your password');
    if (!validEmail(email) || !password) return;
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Signing in';
    try { const r = await api('POST', '/staff/login', { email, password }); S.set({ token: r.token, staff: r.staff }, $('#keep').checked); location.hash = home(); route(); }
    catch (err) { $('#msg').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Sign in'; }
  });
}

// ---------- Tour management ----------
const minChip = (m) => !m ? '' : `<span class="chip ${m === 'Minimum met' ? 'green' : m.startsWith('Below') || m.startsWith('Started') ? 'red' : m.startsWith('Running') ? '' : 'grey'}">${esc(m)}</span>`;
// Preparation column: "Ready" once every standard item is booked, otherwise how many are booked.
// Suppliers booked, never read as seats (audit N-10).
const prepChip = (x) => x.prep_ready ? '<span class="chip green">Ready</span>' : `<span class="chip grey nowrap">Suppliers ${x.prep_done} of ${x.prep_items + x.prep_missing}</span>`;
// The alerts strip (D-tours): what needs the office, each with a button to its departure.
const ALERT = {
  problem: (a) => ['red', 'Guide problem', `${esc(a.tour)}, ${day(a.start_date)}: ${esc(a.reported_by || 'the guide')} reported "${esc(a.description)}"`, 'Review'],
  started: (a) => ['red', 'Started without a go-ahead: decide now', `${esc(a.tour)}, ${day(a.start_date)} has started with no go-ahead (${a.booked} booked, ${a.min_travellers} needed). Run it or cancel it now.`, 'Decide'],
  minimum: (a) => ['red', 'Below minimum', `${esc(a.tour)}, ${day(a.start_date)} has ${a.booked} booked against a minimum of ${a.min_travellers}. Decide whether it runs.`, 'Decide'],
  guide: (a) => ['', 'Needs a guide', `${esc(a.tour)}, ${day(a.start_date)} has no guide yet.`, 'Assign guide'],
  prep: (a) => ['', 'Preparation', `${esc(a.tour)}, ${day(a.start_date)}: the checklist is not ready (${a.prep_done} of ${a.prep_total} booked).`, 'Open checklist'],
};
const canPickGuide = (x) => ['Open', 'Confirmed'].includes(x.status) && x.start_date > today();
// Resizable columns (D-tours): drag a header's right edge, or focus its handle and use the left and right arrow keys.
// Widths are kept in this browser (localStorage). The last column (actions) takes what is left.
const COL_MIN = 60, COL_MAX = 640, COL_STEP = 16;
function resizableColumns(table, key, reset) {
  const ths = [...table.querySelectorAll('thead th')], sizable = ths.slice(0, -1), wrap = table.parentElement;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { saved = {}; }
  const total = () => { const sum = ths.reduce((a, th) => a + (parseFloat(th.style.width) || th.getBoundingClientRect().width), 0); table.style.width = Math.max(sum, wrap.clientWidth) + 'px'; };
  // Fixed layout from the widths as they are drawn now, so one column changes without the others jumping.
  const fix = () => { if (table.style.tableLayout === 'fixed') return; const w = ths.map((th) => th.getBoundingClientRect().width); ths.forEach((th, i) => { if (i < sizable.length) th.style.width = Math.round(w[i]) + 'px'; }); ths[ths.length - 1].style.width = Math.max(90, Math.round(w[w.length - 1])) + 'px'; table.style.tableLayout = 'fixed'; total(); };
  const say = (th) => { $('#colsay').textContent = `${th.dataset.label} column, ${Math.round(parseFloat(th.style.width))} pixels wide`; };
  const store = () => { const o = {}; sizable.forEach((th, i) => { o[i] = Math.round(parseFloat(th.style.width)); }); localStorage.setItem(key, JSON.stringify(o)); reset.hidden = false; };
  const setW = (th, w) => { fix(); th.style.width = Math.min(COL_MAX, Math.max(COL_MIN, Math.round(w))) + 'px'; total(); };
  table.insertAdjacentHTML('beforebegin', '<p class="sr" id="colhelp">Drag to resize, or use the left and right arrow keys.</p><span class="sr" id="colsay" aria-live="polite"></span>');
  sizable.forEach((th, i) => {
    th.dataset.label = th.textContent.trim();
    th.insertAdjacentHTML('beforeend', `<button type="button" class="colgrip" aria-label="Resize the ${esc(th.dataset.label)} column" aria-describedby="colhelp"></button>`);
    const grip = th.lastElementChild;
    grip.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
      e.preventDefault(); fix();
      const w = parseFloat(th.style.width);
      setW(th, e.key === 'Home' ? COL_MIN : w + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? COL_STEP * 3 : COL_STEP)); store(); say(th);
    });
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); fix(); grip.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = parseFloat(th.style.width);
      const move = (m) => setW(th, w0 + m.clientX - x0);
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); store(); say(th); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    if (saved[i]) { fix(); th.style.width = Math.min(COL_MAX, Math.max(COL_MIN, +saved[i])) + 'px'; }
  });
  if (Object.keys(saved).length) { total(); reset.hidden = false; }
  reset.addEventListener('click', () => { localStorage.removeItem(key); ths.forEach((th) => { th.style.width = ''; }); table.style.tableLayout = ''; table.style.width = ''; reset.hidden = true; $('#colsay').textContent = 'Column widths reset'; table.querySelector('.colgrip')?.focus(); });
}
// What each departure status means (audit S-12), as a chip with its meaning for screen readers and on hover.
const DEP_STATUS = { Open: ['Open for booking', 'grey', 'Taking bookings, no go-ahead yet'], Confirmed: ['Going ahead', 'green', 'Has its go-ahead: it runs'],
  Running: ['Running now', '', 'On the road today'], Completed: ['Finished', 'grey', 'The trip has ended'], Cancelled: ['Cancelled', 'grey', 'Cancelled, guests told'] };
const depChip = (st) => { const [l, cl, why] = DEP_STATUS[st] || [st, 'grey', '']; return `<span class="chip ${cl}" title="${esc(why)}">${esc(l)}<span class="sr">: ${esc(why)}</span></span>`; };
const DEP_F = (tours) => ({ id: 'dep', aria: 'Search and filter departures', label: 'Search departures', hint: 'Tour or guide name', noun: ['departure', 'departures'],
  selects: [{ k: 'tour', label: 'Tour', options: [['', 'All tours'], ...tours.map((t) => [t, t])] },
    { k: 'status', label: 'Status', options: [['', 'Upcoming and running'], ['Open', 'Open for booking'], ['Confirmed', 'Going ahead'], ['Running', 'Running now'], ['Completed', 'Finished'], ['Cancelled', 'Cancelled'], ['all', 'All departures']] }],
  dates: [{ k: 'from', label: 'Starts from' }, { k: 'to', label: 'Starts by' }],
  chips: [{ k: 'guide', label: 'Needs a guide' }, { k: 'min', label: 'Below minimum' }, { k: 'risk', label: 'At risk' }, { k: 'prep', label: 'Preparation not ready' }] });
async function departures() {
  shell('departures', '<h1>Tour management</h1><p class="loading">Loading departures</p>', 'Tour management');
  const [{ departures: d, alerts, prep_days: prepDays }, { tours }] = await Promise.all([call('GET', '/staff/departures'), call('GET', '/staff/tours')]);
  const F = DEP_F([...new Set(d.map((x) => x.tour))].sort());
  if (qsNow().get('view') === 'below') setQs({ min: true }); // older links from the weekly summary
  const st = filterState(F);
  const below = (x) => !!x.minimum && x.minimum.startsWith('Below') && x.start_date > today(); // as the weekly summary's link always meant; started ones are in Needs attention
  const keep = (x) => (st.status === 'all' || (st.status ? x.status === st.status : !['Cancelled', 'Completed'].includes(x.status)))
    && (!st.tour || x.tour === st.tour) && (!st.from || x.start_date >= st.from) && (!st.to || x.start_date <= st.to)
    && (!st.guide || (!x.guide && canPickGuide(x))) && (!st.min || below(x)) && (!st.risk || !!x.risk_at) && (!st.prep || (!x.prep_ready && !['Cancelled', 'Completed'].includes(x.status)))
    && has(st.q, x.tour, x.guide);
  const base = (x) => st.status === 'all' || (st.status ? x.status === st.status : !['Cancelled', 'Completed'].includes(x.status));
  const rowOf = (x) => `<tr><td class="nowrap">${day(x.start_date)}<br>${depChip(x.status)}</td><td>${esc(x.tour)}${x.risk_at ? '<br><span class="chip">At risk: guests told</span>' : ''}</td><td class="nowrap">${x.booked} of ${x.capacity}</td>
      <td>${x.guide ? esc(x.guide) : x.status === 'Cancelled' ? '<span class="muted">None</span>' : '<span class="chip">Needs a guide</span>'}${canPickGuide(x) ? `<br><button type="button" class="linkbtn" data-pick="${x.trip_id}" aria-label="${x.guide ? 'Change guide for' : 'Assign a guide to'} ${esc(x.tour)}, ${day(x.start_date)}">${x.guide ? 'Change' : 'Assign guide'}</button>` : ''}</td>
      <td>${x.status === 'Running' ? '<span class="chip">Running</span>' : x.status === 'Open' && x.start_date <= today() ? minChip('Started without a go-ahead') : ['Cancelled', 'Completed'].includes(x.status) ? '' : minChip(x.minimum)}</td><td>${['Cancelled', 'Running', 'Completed'].includes(x.status) ? '' : prepChip(x)}</td>
      <td class="acts"><a class="btn ghost small" href="#/departures/${x.trip_id}" aria-label="Open ${esc(x.tour)}, ${day(x.start_date)}">Open</a></td></tr>`;
  if (!pane(`${pageHead('Tour management', 'Departures, guides, the minimum check and each trip\'s preparation in one place. Tours and prices are set in <a href="#/design">Tour design</a>.',
    `<button type="button" class="btn" id="addb" aria-expanded="false" aria-controls="addf">${icon('plus')}Add a departure</button>`)}
  <div id="dm"></div>
  <form class="card" id="addf" novalidate aria-labelledby="addh" hidden><div class="row spread"><h2 id="addh">Add a departure</h2><button type="button" class="btn ghost small" id="addx">Cancel</button></div>
    <div class="two">
      <div class="field"><label for="at">Tour</label><select id="at">${tours.map((t) => `<option value="${esc(t.code)}" data-max="${t.max_capacity}">${esc(t.short_name)}</option>`).join('')}</select><span class="err" id="at-e" hidden></span></div>
      ${field({ id: 'ad', label: 'Start date', type: 'date', attrs: `min="${tomorrow()}"` })}
      ${field({ id: 'ac', label: 'Seats', value: tours[0] ? tours[0].max_capacity : '', hint: tours[0] ? `Up to ${tours[0].max_capacity} for this tour` : '', attrs: 'inputmode="numeric" class="narrow"' })}
    </div><p class="small muted">Published tours only. Tours appear here once you publish them in Tour design. Next you pick a guide for it.</p><div id="addm"></div><div class="row"><button class="btn" type="submit">Add departure</button></div></form>
  <section class="card" aria-labelledby="alh"><div class="row spread"><h2 id="alh">Needs attention${alerts.length ? ` <span class="count">${alerts.length}</span>` : ''}</h2><span class="small muted">Checklists are flagged ${prepDays} days before departure</span></div>
    ${alerts.length ? `<ul class="alerts">${alerts.map((a) => { const [cl, kind, text, act] = ALERT[a.kind](a); return `<li><span><span class="chip ${cl}">${kind}</span><span>${text}</span></span>
      ${a.kind === 'guide' ? `<button type="button" class="btn ghost small" data-pick="${a.trip_id}">${act}</button>` : `<a class="btn ghost small" href="#/departures/${a.trip_id}${a.kind === 'prep' ? '?tab=prep' : a.kind === 'minimum' || a.kind === 'started' ? '?tab=go' : ''}" aria-label="${act}: ${esc(a.tour)}, ${day(a.start_date)}">${act}</a>`}</li>`; }).join('')}</ul>`
      : '<p class="note ok" role="status">Nothing needs you right now.</p>'}</section>
  <section class="card" aria-labelledby="dlh"><div class="row spread"><h2 id="dlh">Departures</h2><button type="button" class="linkbtn" id="colreset" hidden>Reset column widths</button></div>
    ${filterBar(F, st)}
    <div id="dep-list"><div class="table-wrap"><table id="deptable" class="resizable">
    <thead><tr><th scope="col">Date and status</th><th scope="col">Tour</th><th scope="col">Seats</th><th scope="col">Guide</th><th scope="col">Minimum</th><th scope="col">Preparation</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
    <tbody></tbody></table></div><div id="dep-empty"></div></div></section>`)) return;
  resizableColumns($('#deptable'), 'auc-cols-departures', $('#colreset'));
  wireFilters(F, st, () => {
    const rows = d.filter(keep);
    $('#deptable tbody').innerHTML = rows.map(rowOf).join('');
    $('#deptable').closest('.table-wrap').hidden = !rows.length;
    $('#dep-empty').innerHTML = rows.length ? '' : filtersOn(F, st) ? noMatch(F) : '<p class="muted">No departures are planned yet. Add one with Add a departure.</p>';
    return [rows.length, d.filter(base).length];
  });
  $('#pane').addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) guidePicker(b.dataset.pick, b, async (msg) => { await reopen(departures)(); $('#dm').innerHTML = notice(msg, 'ok'); }); });
  const addb = $('#addb'), addf = $('#addf');
  const openAdd = (open) => { addf.hidden = !open; addb.setAttribute('aria-expanded', String(open)); (open ? $('#at') : addb).focus(); };
  addb.addEventListener('click', () => openAdd(addf.hidden)); $('#addx').addEventListener('click', () => openAdd(false));
  const sel = $('#at'), seats = $('#ac');
  sel.addEventListener('change', () => { const m = sel.selectedOptions[0].dataset.max; seats.value = m; $('#ac-h').textContent = `Up to ${m} for this tour`; });
  addf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const start = $('#ad').value, cap = seats.value.trim(), max = +sel.selectedOptions[0].dataset.max;
    setErr('ad', !start ? 'Pick a start date' : start <= today() ? 'Pick a date after today' : '');
    setErr('ac', !/^\d+$/.test(cap) || +cap < 1 ? 'Enter the number of seats' : +cap > max ? `This tour takes up to ${max}` : '');
    const badf = $('#addf [aria-invalid="true"]'); if (badf) { badf.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Adding';
    try { const r = await call('POST', '/staff/departures', { tour_code: sel.value, start_date: start, capacity: +cap }); location.hash = `#/departures/${r.departure.trip_id}?tab=guide`; }
    catch (err) { $('#addm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Add departure'; }
  });
}

// Guide picker (D-tours): each guide who knows the destination, with destinations, languages and why someone cannot be picked.
const guideWhy = (g, cur) => g.busy_with ? `Busy: guiding ${g.busy_with}` : g.day_off ? 'Day off on these dates' : g.id === cur ? 'Assigned now' : 'Free';
const guideChoices = (dep, guides, name) => {
  const fit = guides.filter((g) => g.covers);
  return `<fieldset class="picks"><legend>Guides who know ${esc(dep.destination || 'this destination')}</legend>
    ${fit.length ? fit.map((g) => { const off = (g.busy_with || g.day_off) && g.id !== dep.guide_id; return `<label class="choice"><input type="radio" name="${name}" value="${g.id}" ${g.id === dep.guide_id ? 'checked' : ''} ${off ? 'disabled' : ''}>
      <span class="ct"><b>${esc(g.full_name)}</b><span class="small muted">${esc(g.destinations || 'No destinations set')}${g.languages ? ' · ' + esc(g.languages) : ''}</span></span><span class="small ${off ? '' : 'muted'}">${esc(guideWhy(g, dep.guide_id))}</span></label>`; }).join('')
      : '<p class="muted">No guide covers this destination yet. Set guides\' destinations in Admin settings.</p>'}
    ${dep.guide_id ? `<label class="choice"><input type="radio" name="${name}" value=""><span class="ct"><b>No guide for now</b><span class="small muted">The departure shows as needing a guide</span></span></label>` : ''}
  </fieldset><p class="small muted">Guides who do not know this destination are not listed. Busy guides and guides on a day off cannot be picked.</p>`;
};
async function guidePicker(tripId, opener, onSaved) {
  let dlg = $('#gpick'); if (dlg) dlg.remove();
  document.body.insertAdjacentHTML('beforeend', '<dialog class="picker" id="gpick" aria-labelledby="gph"><p class="loading">Loading guides</p></dialog>');
  dlg = $('#gpick'); dlg.showModal();
  dlg.addEventListener('close', () => { dlg.remove(); opener && opener.focus(); });
  let dep, guides;
  try { ({ departure: dep, guides } = await call('GET', `/staff/departures/${tripId}/guides`)); }
  catch (err) { if (err.cancelled) { dlg.close(); return; } dlg.innerHTML = `${notice(err.message)}<div class="row"><button type="button" class="btn ghost" id="gpx">Close</button></div>`; $('#gpx').addEventListener('click', () => dlg.close()); return; }
  const cur = dep.guide_id || '';
  dlg.innerHTML = `<form method="dialog" class="stack" id="gpf" novalidate><div class="row spread"><h2 id="gph">${cur ? 'Change the guide' : 'Assign a guide'}: ${esc(dep.tour)}, ${day(dep.start_date)}</h2>
    <button type="button" class="linkbtn" id="gpx" aria-label="Close">×</button></div>
    <p class="small muted">${dep.booked} ${dep.booked === 1 ? 'guest' : 'guests'} booked. The guide is told in the guide app.</p>
    ${guideChoices(dep, guides, 'gp')}<div id="gpm"></div>
    <div class="row"><button type="submit" class="btn" id="gpgo" disabled>Pick a guide</button><button type="button" class="btn ghost" id="gpc">Cancel</button></div></form>`;
  const go = $('#gpgo'), picked = () => (dlg.querySelector('input[name="gp"]:checked') || {}).value;
  const label = () => { const v = picked(); const g = guides.find((x) => x.id === v);
    go.disabled = v === undefined || v === cur; go.textContent = v === undefined ? 'Pick a guide' : v === cur ? (g ? `${g.full_name} is already assigned` : 'Pick a guide') : !v ? 'Remove the guide' : cur ? `Change to ${g.full_name}` : `Assign ${g.full_name}`; };
  label(); dlg.addEventListener('change', label);
  (dlg.querySelector('input[name="gp"]:checked:not(:disabled)') || dlg.querySelector('input[name="gp"]:not(:disabled)') || $('#gpc')).focus();
  $('#gpx').addEventListener('click', () => dlg.close()); $('#gpc').addEventListener('click', () => dlg.close());
  $('#gpf').addEventListener('submit', async (e) => {
    e.preventDefault(); const v = picked(); if (v === undefined || v === cur) return;
    go.disabled = true; go.textContent = 'Saving';
    try {
      const r = await call('PUT', `/staff/departures/${tripId}/guide`, { guide_id: v || null });
      opener = null; dlg.close();
      await onSaved(r.guide ? `${r.guide.full_name} ${cur ? 'now guides' : 'is assigned to'} ${dep.tour}, ${day(dep.start_date)}.` : `${dep.tour}, ${day(dep.start_date)} has no guide now.`);
    } catch (err) { $('#gpm').innerHTML = notice(err.message); label(); }
  });
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const tomorrow = () => { const t = new Date(today() + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
// "2026-12-09T20:00" (Cairo time, as typed) -> "Wednesday, 9 December, 20:00"
const cairoAt = (v) => v ? `${longDayOf(v.slice(0, 10))}, ${v.slice(11, 16)}` : '[deadline]';
// What guests are told: cancelled with a choice, cancelled with a refund only, or moved to a new date.
const preview = (d, reason, o = {}) => o.mode === 'move'
  ? `Hi [name], we have had to move ${d.tour} to ${o.to ? longDayOf(o.to) : '[new date]'} because ${reason || '[reason]'}. Your booking is now [new reference], at the same price, with nothing more to pay. See the details in My trip.`
  : o.offer === 'none'
    ? `Hi [name], we have had to cancel ${d.tour} on ${longDayOf(d.start_date)} because ${reason || '[reason]'}. You get a full refund: choose it in My trip, or we refund you in full automatically on ${cairoAt(o.deadline)}.`
    : `Hi [name], we have had to cancel ${d.tour} on ${longDayOf(d.start_date)} because ${reason || '[reason]'}. Choose a new date or a full refund in My trip by ${cairoAt(o.deadline)}.`;
const longDayOf = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
function minimumCard(d, alternatives, guests = []) {
  if ((d.end_date < today() && d.status !== 'Open') || d.status === 'Completed') return '';
  const started = d.status === 'Open' && d.start_date <= today();
  if (!started && (d.status === 'Running' || d.start_date <= today())) return `<section class="card" aria-labelledby="mnh"><div class="row spread"><h2 id="mnh">Minimum check</h2>${minChip(d.booked >= d.min_travellers ? 'Minimum met' : 'Running below minimum')}</div>
    <p>${d.booked} booked, ${d.min_travellers} needed. The trip is under way${d.booked < d.min_travellers ? ' below its minimum, as decided' : ''}.</p></section>`;
  const below = d.booked < d.min_travellers;
  const state = started ? 'Started without a go-ahead' : d.minimum || (below ? 'Below minimum' : 'Minimum met');
  const ga = d.go_ahead_at ? ` Go-ahead ${d.go_ahead_by ? 'by ' + esc(d.go_ahead_by) : 'given automatically on the check date'}, ${day(String(d.go_ahead_at).slice(0, 10))}.` : '';
  const text = started ? `${d.booked} booked, ${d.min_travellers} needed. The start date has come and this departure has no go-ahead, so it does not start and guests have no pre-trip details. Decide now: run it anyway, or cancel it and offer guests a new date or a full refund.`
    : state === 'Minimum met' ? `${d.booked} booked, ${d.min_travellers} needed. ${d.status === 'Confirmed' ? 'The trip goes ahead.' + ga : `It gets its go-ahead on ${day(d.check_date)}, the check date.`}`
    : state === 'Running below minimum' ? `${d.booked} booked, ${d.min_travellers} needed. The managing director decided to run it anyway.${ga}`
    : state === 'Waiting for check date' ? `${d.booked} booked, ${d.min_travellers} needed. Checked on ${day(d.check_date)}; if still below, the managing director decides whether to run it or cancel.`
    : `${d.booked} booked, ${d.min_travellers} needed. The check date has passed: run it anyway, or cancel and offer guests a new date or a full refund.`;
  const decide = state === 'Below minimum: decide' || started;
  const next = alternatives.find((a) => a.seats_left > 0);
  const room = alternatives.filter((a) => a.seats_left >= d.booked);
  return `<section class="card" aria-labelledby="mnh"><div class="row spread"><h2 id="mnh">Minimum check</h2>${minChip(state)}</div><p>${text}</p><div id="mnm"></div>
    <div class="row">${decide && isMD() ? '<button type="button" class="btn" id="runb">Run anyway</button>' : ''}${isMD() ? '<button type="button" class="btn ghost" id="cxo">Cancel or move</button>' : '<span class="small muted">Only the managing director can run a trip below its minimum or cancel it.</span>'}</div>
    ${isMD() ? `<form id="cf" class="stack" hidden novalidate aria-labelledby="cxh"><div id="cxw" class="stack"><h3 id="cxh">Cancel or move this departure</h3>
      <fieldset class="offer"><legend>What to do</legend>
        <label class="check"><input type="radio" name="cxa" value="cancel" checked><span>Cancel it and let each guest choose a new date or a full refund</span></label>
        <label class="check"><input type="radio" name="cxa" value="move" ${started ? 'disabled aria-describedby="cxa-h"' : ''}><span>Move everyone to another date${started ? '<br><span class="small muted" id="cxa-h">Only before the start date. Cancel instead and offer guests a new date.</span>' : ''}</span></label></fieldset>
      <div class="field"><label for="cxc">Reason</label><select id="cxc">${['Weather or safety warning', 'Too few guests', 'Guide unavailable', 'Other'].map((r) => `<option ${r === 'Too few guests' && below ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      ${area({ id: 'cxr', label: 'What guests are told', rows: 2, hint: 'Finish the sentence "because …", in plain words' })}
      <div id="cxcancel" class="stack"><fieldset class="offer"><legend>Offer guests</legend>
        <label class="check"><input type="checkbox" id="ofn" checked><span>Move to the next date with seats${next ? ` (${day(next.start_date)}, ${next.seats_left} ${next.seats_left === 1 ? 'seat' : 'seats'})` : ' (none has seats right now)'}</span></label>
        <label class="check"><input type="checkbox" id="ofa" checked><span>Pick any other date</span></label>
        <label class="check"><input type="checkbox" checked disabled><span>Full refund (always offered)</span></label></fieldset>
        ${field({ id: 'cxd', label: 'If a guest does not choose by', type: 'datetime-local', value: d.default_deadline, hint: 'Cairo time. Usually 20:00 the day before departure. After it, everyone who has not chosen is refunded in full automatically.', attrs: `max="${d.latest_deadline}"` })}</div>
      <div id="cxmove" class="stack" hidden>
        <div class="field"><label for="cxt">Move to</label><select id="cxt" aria-describedby="cxt-h"><option value="">A new date</option>${alternatives.map((a) => `<option value="${a.trip_id}" ${a.seats_left >= d.booked ? '' : 'disabled'}>${day(a.start_date)}, ${a.seats_left} ${a.seats_left === 1 ? 'seat' : 'seats'} left${a.seats_left >= d.booked ? '' : ' (not enough)'}</option>`).join('')}</select>
          <span class="hint" id="cxt-h">${room.length ? 'An existing departure with room for everyone, or a new date.' : 'No existing departure has room for everyone, so pick a new date.'}</span><span class="err" id="cxt-e" hidden></span></div>
        ${field({ id: 'cxn', label: 'New start date', type: 'date', attrs: `min="${tomorrow()}"` })}
        <p class="small muted">Every confirmed booking moves with the same price; nobody pays again. Guests get a message with their new booking reference. Pick a guide for the new date afterwards.</p></div>
      <div class="small"><b>Who is affected</b>${guests.length ? `<ul class="ticks">${guests.map((g) => `<li>${esc(g.lead)}${g.num_travellers > 1 ? ` +${g.num_travellers - 1}` : ''} <span class="muted">(${esc(g.reference)})</span></li>`).join('')}</ul>` : '<p class="muted">No confirmed bookings.</p>'}</div>
      <p class="small"><b>Preview of the guest message</b><br><span id="cxp" class="muted">${esc(preview(d, '', { deadline: d.default_deadline }))}</span></p>
      <div id="cxm"></div><div class="row"><button class="btn danger" type="submit" id="cxs">Cancel departure and tell guests</button><button class="btn ghost" type="button" id="cxk">Keep it running</button></div></div></form>` : ''}</section>`;
}
// "At risk" notice (D-mytrip watch banner): warn booked guests before deciding to run, move or cancel.
function riskCard(d, guests) {
  // Only while it can still be decided whether it runs: not once the trip has started or finished.
  if (['Cancelled', 'Completed', 'Running'].includes(d.status) || d.start_date <= today()) return '';
  const n = guests.length;
  return `<section class="card" aria-labelledby="rkh"><div class="row spread"><h2 id="rkh">Trip at risk</h2>${d.risk_at ? '<span class="chip">Guests told</span>' : ''}</div>
    <p class="muted">Warn booked guests early, for example of a weather watch, while you decide whether it runs. They see it in My trip and in Messages.</p>
    ${d.risk_at ? `<div class="note" role="status"><b>On My trip since ${when(d.risk_at)}${d.risk_by ? ', from ' + esc(d.risk_by) : ''}</b><br>${esc(d.risk_note)}</div>` : ''}
    ${isMD() ? `<form id="rkf" class="stack" novalidate>${area({ id: 'rkt', label: d.risk_at ? 'Send an update' : 'Message for booked guests', rows: 2, hint: 'Say what is happening and when you will decide. Up to 400 characters.', attrs: 'maxlength="400"' })}
      <p class="small"><b>Preview</b><br><span class="muted" id="rkp">Hi [name], an update about ${esc(d.tour)} on ${longDayOf(d.start_date)}: [your message]</span></p>
      <div id="rkm"></div><div class="row"><button class="btn" type="submit" ${n ? '' : 'disabled aria-describedby="rkn"'}>Send to ${n} ${n === 1 ? 'booking' : 'bookings'}</button>${d.risk_at ? '<button type="button" class="btn ghost" id="rkc">Take it off My trip</button>' : ''}${n ? '' : '<span class="small muted" id="rkn">Nobody has booked yet.</span>'}</div></form>`
      : '<p class="small muted">Only the managing director posts these notices.</p>'}</section>`;
}
// Weather and safety check before departure (Map 4 steps 7-8): recorded by the office; it suggests the next step but changes nothing by itself.
const SAFETY = { OK: ['green', 'OK', 'No warning for these dates.'], Watch: ['', 'Watch', 'A forecast or warning to keep an eye on.'], Unsafe: ['red', 'Unsafe', 'The trip cannot run safely as planned.'] };
function safetyNext(d) {
  const ahead = d.start_date > today();
  if (d.safety_status === 'Watch') return ahead ? (isMD() ? 'Suggested next step: warn booked guests with the at-risk notice below while you decide.' : 'Suggested next step: ask the managing director to post the at-risk notice for booked guests.')
    : 'Suggested next step: call the guide and agree what to change on the road.';
  if (d.safety_status === 'Unsafe') return isMD() ? (ahead || d.status === 'Open' ? 'Suggested next step: cancel or move this departure in the minimum check above. Nothing changes until you do.' : 'Suggested next step: call the guide now and decide whether to bring the group back.')
    : 'Suggested next step: tell the managing director now. Only they can cancel or move a departure.';
  return '';
}
function safetyCard(d) {
  if (!['Open', 'Confirmed', 'Running'].includes(d.status) || d.end_date < today()) return '';
  const s = SAFETY[d.safety_status];
  return `<form class="card" id="sff" novalidate aria-labelledby="sfh"><div class="row spread"><h2 id="sfh">Weather and safety check</h2>${s ? `<span class="chip ${s[0]}">${s[1]}</span>` : '<span class="chip grey">Not checked yet</span>'}</div>
    <p class="muted">Check the forecast and any road or safety warning for the trip's dates. Recording it does not change the trip or tell guests.</p>
    ${s ? `<div class="note ${d.safety_status === 'OK' ? 'ok' : d.safety_status === 'Unsafe' ? 'bad' : ''}" role="status"><b>${s[1]}, checked ${when(d.safety_at)}${d.safety_by ? ' by ' + esc(d.safety_by) : ''}</b>${d.safety_note ? `<br>${esc(d.safety_note)}` : ''}${safetyNext(d) ? `<br><span class="small">${esc(safetyNext(d))}</span>` : ''}</div>` : ''}
    <fieldset class="offer"><legend>${s ? 'Record a new check' : 'Result'}</legend>${Object.entries(SAFETY).map(([k, [, l, hint]]) => `<label class="check"><input type="radio" name="sfs" value="${k}" aria-describedby="sfr"><span><b>${l}</b><br><span class="small muted">${hint}</span></span></label>`).join('')}</fieldset>
    ${area({ id: 'sfn', label: 'What the forecast or warning says', rows: 2, hint: 'Needed for Watch and Unsafe. Up to 400 characters.', attrs: 'maxlength="400"' })}
    <div id="sfm"></div><div class="row"><button class="btn ghost" type="submit" id="sfsave" disabled aria-describedby="sfr">Save check</button><span class="small muted" id="sfr">Choose a result to save the check.</span></div></form>`;
}
const OFFER_TEXT = { any: 'a new date or a full refund', next: 'the next date with seats or a full refund', none: 'a full refund' };
function cancelledCard(d, choices) {
  const dl = d.choice_deadline ? when(d.choice_deadline) : '';
  return `<section class="card" aria-labelledby="cch"><h2 id="cch">${d.moved_to_trip_id ? 'Moved' : 'Cancelled'} ${d.cancelled_at ? when(d.cancelled_at) : ''}${d.cancelled_by ? ' by ' + esc(d.cancelled_by) : ''}</h2>
    ${d.moved_to_trip_id ? `<p>${esc(d.reason_code || '')}: guests were told "${esc(d.cancel_reason || '')}". Every confirmed booking moved to <a href="#/departures/${d.moved_to_trip_id}">${day(d.moved_to_date)}</a> at the same price.</p>`
      : `<p>${esc(d.reason_code || '')}: guests were told "${esc(d.cancel_reason || '')}". They were offered ${OFFER_TEXT[d.offer_dates] || OFFER_TEXT.any}, to choose by ${dl}; after that, everyone left is refunded in full automatically.</p>`}
    ${choices.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Travellers</th><th scope="col">Choice</th></tr></thead><tbody>
      ${choices.map((c) => `<tr><td>${esc(c.lead)}<br><span class="small muted">${esc(c.reference)}</span></td><td>${c.num_travellers}</td><td>${c.status === 'Moved' ? `<span class="chip green">Moved to ${day(c.moved_to)}</span>` : c.status === 'Cancelled' ? `<span class="chip grey">Refunded ${egp(c.refund_amount)}</span>` : '<span class="chip">Not chosen yet</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No paid bookings were affected.</p>'}</section>`;
}
function prepCard(p, ready, suppliers, locked, missing = []) {
  if (locked) return `<section class="card"><h2>Preparation checklist</h2>${p.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Item</th><th scope="col">Supplier</th><th scope="col">Reference</th><th scope="col">Cost</th><th scope="col">Status</th></tr></thead><tbody>
    ${p.map((x) => `<tr><td>${esc(x.item_type)}</td><td>${esc(x.supplier || '')}</td><td>${esc(x.booking_reference || '')}</td><td>${x.cost === null ? '' : egp(x.cost)}</td><td>${esc(x.status)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing was recorded.</p>'}</section>`;
  return `<form class="card" id="pf" novalidate aria-labelledby="pph"><div class="row spread"><h2 id="pph">Preparation checklist</h2><span class="chip ${ready ? 'green' : ''}">${ready ? 'Ready' : 'Not ready yet'}</span></div>
    <p class="muted">Record the supplier, booking reference and cost for each item. The trip is ready when all three are recorded for every item.${missing.length ? ` Still to add: ${esc(missing.join(', '))}.` : ''}${suppliers.length ? '' : ' No suppliers are set up for this destination yet.'}</p>
    <ol class="prep-items" id="pbody" aria-label="Checklist items"></ol>
    <div id="pm"></div><div class="row"><button class="btn" type="submit">Save checklist</button><button class="btn ghost" type="button" id="padd">Add an item</button></div></form>`;
}
function guideCard(d, guides) {
  if (d.start_date <= today() || ['Cancelled', 'Completed'].includes(d.status)) return '';
  return `<form class="card" id="gf" novalidate aria-labelledby="gh"><h2 id="gh">Guide</h2>
    ${guideChoices(d, guides, 'gs')}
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
        ${p.resolved_at ? `<p class="small muted">${esc(p.resolved_by)}: ${esc(p.resolution)}</p>` : `<form class="stack" data-problem="${p.id}" novalidate>${field({ id: `pr-${p.id}`, label: 'What the office did', attrs: 'maxlength="400"' })}<div class="row"><button class="btn ghost" type="submit">Mark handled</button></div></form>`}</li>`).join('')}</ul>` : '<p class="muted">None reported.</p>'}
      <h3>Requests on this trip</h3>${open.length ? `<ul class="msgs">${open.map((r) => `<li><div class="row spread"><b>${esc(r.contact_name)}</b>${stateChip(r)}</div><p class="small">${esc(r.last_message || r.subject)}</p><p class="small muted">${r.owner ? 'With ' + esc(r.owner) : 'No owner yet'} · <a href="#/queue/${esc(r.reference)}">${esc(r.reference)}</a></p></li>`).join('')}</ul>` : '<p class="muted">No open requests.</p>'}</div>
    </div></section>`;
}
// One departure, in tabs (audit S-10): Overview (what needs doing, the live trip, pre-trip details), Go-ahead and safety,
// Guide, Guests and Preparation. Each tab has at most one form and its own Save button; the tab is kept in the address.
const DEP_TABS = [['overview', 'Overview'], ['go', 'Go-ahead and safety'], ['guide', 'Guide'], ['guests', 'Guests'], ['prep', 'Preparation']];
async function departure(id) {
  shell('departures', '<p class="loading">Loading departure</p>', 'Departure');
  const { departure: d, guests, preparation: p, ready, missing, suppliers, alternatives, choices, pretrip: pre, guides, progress, problems, requests, step_in } = await call('GET', '/staff/departures/' + id);
  const cost = p.reduce((n, x) => n + (x.cost || 0), 0);
  const cancelled = d.status === 'Cancelled', past = d.end_date < today();
  // What needs doing, each pointing at its tab.
  const todo = [];
  const started = d.status === 'Open' && d.start_date <= today();
  if (!cancelled && (started || d.minimum === 'Below minimum: decide')) todo.push(['go', started ? 'Started without a go-ahead: decide now whether it runs' : `Below its minimum (${d.booked} of ${d.min_travellers}): decide whether it runs`]);
  if (!cancelled && ['Open', 'Confirmed'].includes(d.status) && d.start_date > today() && !d.safety_status) todo.push(['go', 'Record the weather and safety check']);
  if (!cancelled && ['Watch', 'Unsafe'].includes(d.safety_status) && !past) todo.push(['go', `Safety check says ${d.safety_status}: ${safetyNext(d).replace('Suggested next step: ', '').replace(/\.$/, '')}`]);
  if (!cancelled && !d.guide_id && d.start_date > today()) todo.push(['guide', 'Assign a guide']);
  if (!cancelled && !past && !ready) todo.push(['prep', `Finish the preparation checklist${missing.length ? `: add ${missing.join(', ')}` : ''}`]);
  const flag = { go: todo.some((t) => t[0] === 'go'), guide: todo.some((t) => t[0] === 'guide'), prep: todo.some((t) => t[0] === 'prep') };
  const want = qsNow().get('tab'), tab = DEP_TABS.some(([k]) => k === want) ? want : 'overview';
  const tabLabel = (k, l) => `${l}${k === 'guests' ? ` <span class="count">${guests.length} ${guests.length === 1 ? 'booking' : 'bookings'}</span>` : flag[k] ? '<span class="tflag" aria-hidden="true"></span><span class="sr"> (needs attention)</span>' : ''}`;
  const panel = (k, html) => `<div role="tabpanel" id="tp-${k}" aria-labelledby="tb-${k}" class="stack" ${k === tab ? '' : 'hidden'} tabindex="-1">${html}</div>`;
  const guestsHtml = `<section class="card" aria-labelledby="gsh"><div class="row spread"><h2 id="gsh">Guests</h2><span class="small muted">${guests.length} ${guests.length === 1 ? 'booking' : 'bookings'}, ${d.booked} ${d.booked === 1 ? 'traveller' : 'travellers'}</span></div>
    ${guests.length > 8 ? `<div class="field fsearch"><label for="gsq">Search guests</label><input id="gsq" type="search" autocomplete="off" aria-describedby="gsq-h" aria-controls="gstable"><span class="hint" id="gsq-h">Name or booking reference</span></div><p class="small muted" id="gsn" role="status" aria-live="polite"></p>` : ''}
    ${guests.length ? `<div class="table-wrap"><table id="gstable"><thead><tr><th scope="col">Reference</th><th scope="col">Lead</th><th scope="col">Travellers</th><th scope="col">Contact</th><th scope="col">Pick-up and notes</th></tr></thead><tbody>
    ${guests.map((g) => `<tr data-s="${esc([g.reference, ...g.travellers].join(' ').toLowerCase())}"><td>${esc(g.reference)}</td><td>${esc(g.lead)}</td><td>${g.travellers.map(esc).join('<br>')}</td><td>${esc(g.email)}${g.phone ? '<br>' + esc(g.phone) : ''}${g.whatsapp && g.whatsapp !== g.phone ? '<br>WhatsApp ' + esc(g.whatsapp) : ''}</td><td>${esc(g.pickup_location || 'Not given yet')}${g.guest_notes ? `<br><span class="small muted">Note: ${esc(g.guest_notes)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No confirmed guests yet.</p>'}</section>`;
  const overview = `${todo.length ? `<section class="card" aria-labelledby="tdh"><h2 id="tdh">What needs doing</h2><ul class="todo">${todo.map(([k, t]) => `<li><span>${esc(t)}</span><button type="button" class="btn ghost small" data-goto="${k}">Open ${esc(DEP_TABS.find((x) => x[0] === k)[1])}</button></li>`).join('')}</ul></section>`
      : cancelled ? '' : `<p class="note ok" role="status">${d.status === 'Completed' ? 'This trip has finished.' : 'Nothing needs doing on this departure right now.'}</p>`}
    ${cancelled ? cancelledCard(d, choices) : ''}
    ${cancelled || d.status === 'Open' ? '' : liveCard(d, progress, problems, requests, step_in)}
    ${cancelled ? '' : pretripCard(d, pre)}`;
  const go = cancelled ? '' : `${minimumCard(d, alternatives, guests)}${safetyCard(d)}${riskCard(d, guests)}`;
  const guideHtml = cancelled ? '' : guideCard(d, guides) || `<section class="card"><h2>Guide</h2><p>${d.guide ? `${esc(d.guide)} ${d.status === 'Completed' ? 'guided this trip.' : 'guides this trip.'}` : 'No guide was assigned.'}</p><p class="small muted">The guide can only be changed before the trip starts.</p></section>`;
  const tabs = DEP_TABS.filter(([k]) => !(cancelled && (k === 'go' || k === 'guide')));
  if (!pane(`<a class="back" href="#/departures">‹ All departures</a>
  <div class="row spread phead"><h1>${esc(d.tour)}, ${day(d.start_date)}</h1>${depChip(d.status)}</div>
  <p class="muted">${esc((DEP_STATUS[d.status] || [])[2] || '')}. Everything for this departure: the go-ahead, safety, guide, guests and preparation.</p>
  <div class="facts"><div class="fact"><span>Travellers booked</span><b>${d.booked} of ${d.capacity}</b></div><div class="fact"><span>Minimum travellers</span><b>${d.min_travellers}</b></div><div class="fact"><span>Seats left</span><b>${d.seats_left}</b></div><div class="fact"><span>Guide</span><b>${esc(d.guide || 'Not assigned')}</b></div><div class="fact"><span>Preparation cost</span><b>${p.some((x) => x.cost !== null && x.cost !== undefined) ? egp(cost) : 'Not recorded'}</b></div></div>
  <div class="ptabs" role="tablist" aria-label="Departure">${tabs.map(([k, l]) => `<button type="button" role="tab" id="tb-${k}" data-tab="${k}" aria-controls="tp-${k}" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}">${tabLabel(k, l)}</button>`).join('')}</div>
  ${panel('overview', overview)}${tabs.some(([k]) => k === 'go') ? panel('go', go) : ''}${tabs.some(([k]) => k === 'guide') ? panel('guide', guideHtml) : ''}
  ${panel('guests', guestsHtml)}${panel('prep', prepCard(p, ready, suppliers, cancelled || past, missing))}`)) return;
  const showTab = wireTabs('.ptabs', (k) => setQs({ tab: k === 'overview' ? '' : k }));
  if (!tabs.some(([k]) => k === tab)) showTab('overview');
  $('#pane').querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => { showTab(b.dataset.goto); $('#tb-' + b.dataset.goto).focus(); }));
  const gsq = $('#gsq');
  if (gsq) gsq.addEventListener('input', () => { const t = gsq.value.trim().toLowerCase(); let n = 0; $('#gstable').querySelectorAll('tbody tr').forEach((tr) => { const on = !t || tr.dataset.s.includes(t); tr.hidden = !on; n += on; }); $('#gsn').textContent = t ? `${n} of ${guests.length} bookings` : ''; });
  $('#pane').querySelectorAll('form[data-problem]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault(); const inp = f.querySelector('input'); const v = inp.value.trim();
    setErr(inp.id, v.length < 2 ? 'Say what the office did' : ''); if (v.length < 2) { inp.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { await call('POST', `/staff/departures/${id}/problems/${f.dataset.problem}`, { resolution: v }); await departure(id); $('#lvh').focus?.(); }
    catch (err) { f.insertAdjacentHTML('afterend', notice(err.message)); btn.disabled = false; btn.textContent = 'Mark handled'; }
  }));
  const cf = $('#cf');
  if (cf) {
    const mode = () => cf.querySelector('input[name="cxa"]:checked').value;
    const offer = () => $('#ofa').checked ? 'any' : $('#ofn').checked ? 'next' : 'none';
    const target = () => { return $('#cxt').value ? alternatives.find((a) => a.trip_id === $('#cxt').value).start_date : $('#cxn').value || ''; };
    const idle = () => mode() === 'move' ? 'Move departure and tell guests' : 'Cancel departure and tell guests';
    const draw = () => {
      const m = mode(); $('#cxcancel').hidden = m === 'move'; $('#cxmove').hidden = m !== 'move'; $('#cxn').closest('.field').hidden = !!$('#cxt').value;
      $('#cxp').textContent = preview(d, $('#cxr').value.trim(), { mode: m, offer: offer(), deadline: $('#cxd').value, to: target() });
      if (cf.dataset.sure) { delete cf.dataset.sure; $('#cxm').innerHTML = ''; }
      $('#cxs').textContent = idle();
    };
    cf.addEventListener('input', draw); cf.addEventListener('change', draw); draw();
    cf.addEventListener('submit', async (e) => {
      e.preventDefault(); const reason = $('#cxr').value.trim(), m = mode();
      setErr('cxr', reason.length >= 5 ? '' : 'Write what guests are told');
      if (m === 'move') { const to = target(); setErr('cxn', $('#cxt').value ? '' : !to ? 'Pick the new date' : to <= today() ? 'Pick a date after today' : to === d.start_date ? 'Pick a different date' : ''); }
      else setErr('cxd', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test($('#cxd').value) ? '' : 'Enter the date and time');
      const badf = cf.querySelector('[aria-invalid="true"]'); if (badf) { badf.focus(); return; }
      const btn = $('#cxs');
      if (!cf.dataset.sure) {
        cf.dataset.sure = '1';
        $('#cxm').innerHTML = notice(m === 'move' ? `Move ${d.tour} from ${day(d.start_date)} to ${day(target())} with ${d.booked ? d.booked + ' booked travellers' : 'nobody (no bookings)'}? This cannot be undone.`
          : `Cancel ${d.tour} on ${day(d.start_date)} and tell ${d.booked ? d.booked + ' booked travellers' : 'nobody (no bookings)'}? This cannot be undone.`, '');
        btn.textContent = m === 'move' ? 'Yes, move and tell guests' : 'Yes, cancel and tell guests'; return;
      }
      btn.disabled = true; btn.textContent = m === 'move' ? 'Moving' : 'Cancelling';
      try {
        if (m === 'move') {
          const r = await call('POST', `/staff/departures/${id}/move`, { reason_code: $('#cxc').value, reason, ...($('#cxt').value ? { trip_id: $('#cxt').value } : { start_date: $('#cxn').value }) });
          setQs({}); await departure(id); $('#cch').insertAdjacentHTML('afterend', notice(`${r.moved} ${r.moved === 1 ? 'booking' : 'bookings'} moved to ${day(r.departure.start_date)}. Guests have a message with their new reference.`, 'ok'));
        } else { await call('POST', `/staff/departures/${id}/cancel`, { reason_code: $('#cxc').value, reason, offer: offer(), deadline: $('#cxd').value }); setQs({}); await departure(id); } // the outcome card is on the overview
      } catch (err) { delete cf.dataset.sure; $('#cxm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = idle(); }
    });
    $('#cxk').addEventListener('click', () => { cf.hidden = true; delete cf.dataset.sure; $('#cxm').innerHTML = ''; $('#cxo').hidden = false; $('#cxo').focus(); });
  }
  const sff = $('#sff');
  // No result is preselected: Save stays off until someone chooses one (N-03).
  if (sff) sff.querySelectorAll('input[name="sfs"]').forEach((x) => x.addEventListener('change', () => { $('#sfsave').disabled = false; $('#sfr').hidden = true; }));
  if (sff) sff.addEventListener('submit', async (e) => {
    e.preventDefault(); const picked = sff.querySelector('input[name="sfs"]:checked'); if (!picked) { $('#sfr').hidden = false; return; }
    const st = picked.value, note = $('#sfn').value.trim();
    const err = st !== 'OK' && note.length < 5 ? 'Say what the forecast or warning is' : ''; setErr('sfn', err); if (err) { $('#sfn').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try { await call('POST', `/staff/departures/${id}/safety`, { status: st, note }); await departure(id); $('#sfm').innerHTML = notice('Check saved.', 'ok'); $('#sfh').scrollIntoView({ block: 'start' }); }
    catch (err2) { $('#sfm').innerHTML = notice(err2.message); btn.disabled = false; btn.textContent = 'Save check'; }
  });
  const rkf = $('#rkf');
  if (rkf) {
    $('#rkt').addEventListener('input', () => { $('#rkp').textContent = `Hi [name], an update about ${d.tour} on ${longDayOf(d.start_date)}: ${$('#rkt').value.trim() || '[your message]'}`; });
    rkf.addEventListener('submit', async (e) => {
      e.preventDefault(); const v = $('#rkt').value.trim();
      setErr('rkt', v.length >= 10 ? '' : 'Write a sentence or two for guests'); if (v.length < 10) { $('#rkt').focus(); return; }
      const btn = e.submitter; const label = btn.textContent; btn.disabled = true; btn.textContent = 'Sending';
      try { const r = await call('POST', `/staff/departures/${id}/risk`, { message: v }); await departure(id); $('#rkm').innerHTML = notice(`Sent to ${r.told} ${r.told === 1 ? 'booking' : 'bookings'}. They see it in My trip and Messages.`, 'ok'); $('#rkh').scrollIntoView({ block: 'start' }); }
      catch (err) { $('#rkm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = label; }
    });
    const rkc = $('#rkc');
    if (rkc) rkc.addEventListener('click', async () => {
      rkc.disabled = true; rkc.textContent = 'Removing';
      try { await call('POST', `/staff/departures/${id}/risk/clear`); await departure(id); $('#rkm').innerHTML = notice('Taken off My trip. The messages guests already have stay in Messages.', 'ok'); }
      catch (err) { $('#rkm').innerHTML = notice(err.message); rkc.disabled = false; rkc.textContent = 'Take it off My trip'; }
    });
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
    // Each item is a row of labelled fields that wraps on narrower screens (audit S-11), never cut off at the card edge.
    const rowHtml = (x, i) => `<li data-row class="prep-item"><span class="prep-n" aria-hidden="true">${i + 1}</span>
      <div class="field"><label for="pt${i}">Item <span class="sr">${i + 1}</span></label><select id="pt${i}" class="item">${['Transport', 'Accommodation', 'Meals', 'Hotel', 'Clinic', 'Camp', 'Other'].map((t) => `<option ${t === x.item_type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label for="ps${i}">Supplier <span class="sr">${i + 1}</span></label><select id="ps${i}"><option value="">Choose</option>${suppliers.map((sp) => `<option value="${sp.id}" ${sp.id === x.supplier_id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="pr${i}">Booking reference <span class="sr">${i + 1}</span></label><input id="pr${i}" value="${esc(x.booking_reference || '')}" maxlength="60"></div>
      <div class="field"><label for="pc${i}">Cost, EGP <span class="sr">${i + 1}</span></label><input id="pc${i}" inputmode="decimal" value="${x.cost ?? ''}"></div>
      <div class="field"><label for="pz${i}">Status <span class="sr">${i + 1}</span></label><select id="pz${i}">${['To do', 'Booked', 'Confirmed'].map((t) => `<option ${t === x.status ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <button type="button" class="btn ghost small" data-del aria-label="Remove item ${i + 1}">Remove</button></li>`;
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
    const v = (gf.querySelector('input[name="gs"]:checked') || {}).value;
    if (v === undefined) { $('#gm').innerHTML = notice('Pick a guide first.'); btn.disabled = false; btn.textContent = 'Save guide'; return; }
    try { await call('PUT', `/staff/departures/${id}/guide`, { guide_id: v || null }); await departure(id); $('#gm').innerHTML = notice('Guide saved.', 'ok'); }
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
// Tabs Waiting / Approved / Declined, a type filter and a sort; the detail pane shows why, the request so far and the decision.
// 20 to a page; Previous and Next keep the tab, type and sort.
const AP = { tab: 'Waiting', sel: null, page: 1 };
const AP_PAGE = 20;
const KIND = { Exception: 'Refund exception', Recovery: 'Remedy' };
const AP_F = { id: 'ap', aria: 'Search and filter approvals', label: 'Search approvals', hint: 'Guest, booking or request reference, or what it is for', noun: ['approval', 'approvals'],
  selects: [{ k: 'type', id: 'akind', label: 'Type', options: [['all', 'All types'], ['Exception', 'Refund exceptions'], ['Recovery', 'Remedies']] },
    { k: 'sort', id: 'asort', label: 'Sort', options: [['oldest', 'Oldest first'], ['amount', 'Largest amount']] }] };
const decidedLine = (x) => `${x.approval_status} by ${x.decided_by || 'the managing director'}${x.decided_at ? ', ' + when(x.decided_at) : ''}`;
async function approvals(msg, fromUrl) {
  shell('approvals', '<h1>Approvals</h1><p class="loading">Loading</p>', 'Approvals');
  if (fromUrl) { const v = qsNow().get('view'); AP.tab = ['Waiting', 'Approved', 'Declined'].includes(v) ? v : 'Waiting'; AP.sel = qsNow().get('open') || null; AP.page = 1; }
  const { approvals: all } = await call('GET', '/staff/approvals');
  const md = isMD();
  const st = filterState(AP_F);
  const matches = (x) => (st.type === 'all' || x.type === st.type) && has(st.q, x.guest, x.booking, x.reference, x.subject, x.raised_by);
  const count = (k) => all.filter((x) => x.approval_status === k && matches(x)).length;
  const row = (x, sel) => `<li class="arow ${sel && x.id === sel.id ? 'on' : ''}">
    <div class="row spread"><span class="chip ${x.type === 'Exception' ? '' : 'grey'}">${KIND[x.type] || esc(x.type)}</span>${x.amount ? `<b>${egp(x.amount)}</b>` : ''}</div>
    <button type="button" class="linkbtn atitle" data-sel="${x.id}" aria-pressed="${!!(sel && x.id === sel.id)}">${esc(x.subject)}</button>
    <p class="small muted">${esc(x.guest || 'A guest')}${x.booking ? ', booking ' + esc(x.booking) : ''}, ${esc(x.reference)}. Asked by ${esc(x.raised_by || 'staff')}, ${x.approval_status === 'Waiting' ? 'waiting ' + agoLong(x.created_at) : esc(decidedLine(x).replace(/^\w/, (c) => c.toLowerCase()))}.</p>
    ${md && x.approval_status === 'Waiting' ? `<div class="row"><button class="btn green small" type="button" data-id="${x.id}" data-d="Approved">Approve</button><button class="btn ghost small" type="button" data-id="${x.id}" data-d="Declined">Decline</button></div>` : ''}</li>`;
  const detail = (x) => {
    const facts = [['Guest', esc(x.guest || 'Not known')], ['Booking', x.booking ? `${esc(x.booking)}${x.booking_status ? ', ' + esc(x.booking_status.toLowerCase()) : ''}` : 'None linked'],
      ['Trip', x.tour ? `${esc(x.tour)}${x.start_date ? ', ' + day(x.start_date) : ''}` : 'None linked'], ['Amount', x.amount ? egp(x.amount) : 'No money involved'],
      ...(x.booking_total ? [['Paid for the booking', egp(x.booking_total) + (x.refunded ? `, ${egp(x.refunded)} refunded so far` : '')]] : []),
      ...(x.score ? [['Survey score', x.score + ' of 5']] : []), ['Asked by', esc(x.raised_by || 'staff')], ['Asked', when(x.created_at)]];
    const swap = x.approval_status === 'Approved' ? 'Declined' : 'Approved';
    const locked = x.approval_status === 'Approved' && x.refund_paid;
    return `<section class="card" id="adet" aria-labelledby="adh" tabindex="-1">
      <div class="row spread"><h2 id="adh">${esc(x.subject)}</h2><span class="chip ${x.approval_status === 'Approved' ? 'green' : x.approval_status === 'Declined' ? 'grey' : ''}">${x.approval_status === 'Waiting' ? 'Waiting for a decision' : esc(x.approval_status)}</span></div>
      <dl class="kv">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div><h3>Why</h3><p>${x.reason ? esc(x.reason) : 'No reason was written when this was sent. See the request below.'}</p>
        ${x.amount && x.approval_status === 'Waiting' ? `<p class="small muted">${x.booking ? `Approving adds ${egp(x.amount)} to the refund on booking ${esc(x.booking)} (on its new date if it was moved), never more than was paid, and the guest gets a message.` : 'No booking is linked, so the app cannot pay this: once approved, the request owner arranges the payment with the guest.'}</p>` : ''}</div>
      <div><div class="row spread"><h3>The request so far</h3><a href="#/queue/${esc(x.reference)}">Open ${esc(x.reference)}</a></div>
        ${x.thread.length ? `<ul class="msgs">${x.thread.map((m) => `<li><div class="row spread"><b>${esc(m.who)}</b><span class="small muted">${when(m.at)}</span></div><p>${esc(m.body)}</p></li>`).join('')}</ul>` : '<p class="muted">No messages with the guest yet.</p>'}</div>
      <div class="stack" aria-labelledby="adecide"><h3 id="adecide">Decision</h3>
        ${x.approval_status === 'Waiting' ? (md ? `<div class="row"><button class="btn green" type="button" data-dd="Approved">Approve</button><button class="btn ghost" type="button" data-dd="Declined">Decline</button></div><p class="small muted">After you decide, you can add a note for the team.</p>` : '<p class="muted">Waiting for the managing director.</p>')
          : `<p>${esc(decidedLine(x))}. ${x.refund_paid ? 'The refund was paid to the guest and they have a message about it.' : 'The request owner tells the guest.'}</p>
            ${md ? `<div class="row"><button class="btn ghost" type="button" data-dd="${swap}" data-change="1" ${locked ? 'disabled aria-describedby="alock"' : ''}>Change to ${swap.toLowerCase()}</button></div>
              ${locked ? '<p class="small muted" id="alock">The refund was already paid when this was approved, so the decision cannot be changed to declined: that would not take the money back.</p>' : ''}` : ''}`}
        <div id="amsg">${msg || ''}</div></div>
      ${x.log.length ? `<div><h3>Decisions and notes</h3><ul class="msgs">${x.log.map((l) => `<li class="internal"><span class="small muted">${when(l.at)}</span><p>${esc(l.body)}</p></li>`).join('')}</ul></div>` : ''}
      ${md && x.approval_status !== 'Waiting' ? `<form id="anf" novalidate><div class="field"><label for="an">Note to the team</label><textarea id="an" rows="2" aria-describedby="an-h"></textarea><span class="hint" id="an-h">Shows in the request for whoever handles it. The guest does not see it.</span><span class="err" id="an-e" hidden></span></div>
        <div id="anm"></div><div class="row"><button class="btn ghost" type="submit">Send note</button></div></form>` : ''}
    </section>`;
  };
  if (!pane(`${pageHead('Approvals', `Refund exceptions and remedies only happen with the managing director's sign-off.${md ? '' : ' You can see them here; only the managing director can decide.'}`)}
  <div id="msg"></div>
  <nav class="views" aria-label="Approvals">${[['Waiting', 'Waiting'], ['Approved', 'Approved'], ['Declined', 'Declined']].map(([k, l]) => `<a href="#/approvals" data-tab="${k}" ${k === AP.tab ? 'aria-current="page"' : ''}>${l} <span class="count" data-ac="${k}">${count(k)}</span></a>`).join('')}</nav>
  ${filterBar(AP_F, st)}
  <div class="split" id="ap-list"></div>`)) return;
  let list = [], sel = null;
  const paint = () => {
    list = all.filter((x) => x.approval_status === AP.tab && matches(x)).sort((x, y) => st.sort === 'amount' ? (y.amount || 0) - (x.amount || 0) : new Date(x.created_at) - new Date(y.created_at));
    const pages = Math.max(1, Math.ceil(list.length / AP_PAGE));
    AP.page = Math.min(Math.max(1, AP.page), pages);
    const shown = list.slice((AP.page - 1) * AP_PAGE, AP.page * AP_PAGE);
    sel = list.find((x) => x.id === AP.sel) || all.find((x) => x.id === AP.sel && matches(x)) || shown[0] || null;
    ['Waiting', 'Approved', 'Declined'].forEach((k) => { const c = $(`[data-ac="${k}"]`); if (c) c.textContent = count(k); });
    $('#ap-list').innerHTML = `<section class="card" aria-labelledby="alh"><h2 id="alh">${AP.tab} (${list.length})</h2>
      ${list.length ? `<ul class="alist">${shown.map((x) => row(x, sel)).join('')}</ul>` : filtersOn(AP_F, st) ? noMatch(AP_F) : `<p class="muted">${AP.tab === 'Waiting' ? 'Nothing is waiting for a decision.' : 'None here yet.'}</p>`}
      ${pages > 1 ? `<nav class="pager row spread" aria-label="Approval pages"><button type="button" class="btn ghost small" data-page="${AP.page - 1}" data-dir="prev" ${AP.page === 1 ? 'disabled' : ''}>‹ Previous</button>
        <span class="small muted" id="apage" aria-live="polite">${(AP.page - 1) * AP_PAGE + 1} to ${Math.min(AP.page * AP_PAGE, list.length)} of ${list.length}, page ${AP.page} of ${pages}</span>
        <button type="button" class="btn ghost small" data-page="${AP.page + 1}" data-dir="next" ${AP.page === pages ? 'disabled' : ''}>Next ›</button></nav>` : ''}</section>
      ${sel ? detail(sel) : `<section class="card"><p class="muted">${list.length ? 'Pick an approval to see the details.' : 'Nothing to show here.'}</p></section>`}`;
    wireDetail();
    return [list.length, all.filter((x) => x.approval_status === AP.tab).length];
  };
  AP_F.keep = () => ({ view: AP.tab === 'Waiting' ? '' : AP.tab, open: AP.sel || '' });
  const draw = wireFilters(AP_F, st, () => { AP.page = 1; return paint(); });
  root.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', (e) => {
    e.preventDefault(); AP.tab = t.dataset.tab; AP.sel = null; AP.page = 1;
    root.querySelectorAll('[data-tab]').forEach((x) => { if (x === t) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    draw();
  }));
  const box = $('#ap-list');
  box.addEventListener('click', async (e) => {
    const pg = e.target.closest('[data-page]');
    if (pg) { AP.page = +pg.dataset.page; AP.sel = null; const dir = pg.dataset.dir; paint(); setQs({ ...Object.fromEntries(qsNow()), open: '' }); ($(`[data-dir="${dir}"]:not([disabled])`) || $('[data-dir]:not([disabled])'))?.focus(); return; }
    const sl = e.target.closest('[data-sel]');
    if (sl) { AP.sel = sl.dataset.sel; paint(); setQs({ ...Object.fromEntries(qsNow()), open: AP.sel }); $('#adet')?.focus(); return; }
    const d = e.target.closest('[data-d]'); if (d) { decide(d, d.dataset.id, d.dataset.d, false); return; }
    const dd = e.target.closest('[data-dd]'); if (dd) decide(dd, sel.id, dd.dataset.dd, !!dd.dataset.change);
  });
  const decide = async (b, id, decision, change) => {
    const label = b.textContent; b.disabled = true; b.textContent = decision === 'Approved' ? 'Approving' : 'Declining';
    try {
      const r = await call('POST', '/staff/approvals/' + id, { decision, ...(change ? { change: true } : {}) });
      AP.sel = id; const done = decision === 'Approved' ? 'Approved.' : 'Declined.';
      setQs({ ...Object.fromEntries(qsNow()), open: id });
      await approvals(notice(`${done}${r.approval.refund_applied ? ' The refund is paid and the guest has a message about it.' : ''} Add a note for the team below if you like.`, 'ok'));
      $('#an')?.focus();
    } catch (err) { $(change || b.dataset.dd ? '#amsg' : '#msg').innerHTML = notice(err.message); b.disabled = false; b.textContent = label; }
  };
  function wireDetail() {
    const nf = $('#anf');
    if (nf) nf.addEventListener('submit', async (e) => {
      e.preventDefault(); const t = $('#an').value.trim(); setErr('an', t.length >= 2 ? '' : 'Write the note'); if (t.length < 2) { $('#an').focus(); return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
      try { await call('POST', `/staff/approvals/${sel.id}/note`, { note: t }); AP.sel = sel.id; await approvals(notice('Note sent to the team. It is in the request.', 'ok')); }
      catch (err) { $('#anm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send note'; }
    });
  }
}

// ---------- Settings ----------
// ---------- Admin settings (process 8): rules, staff and roles, guides, suppliers, message templates ----------
const ADMIN_VIEWS = [['rules', 'Rules and targets'], ['staff', 'Staff and roles'], ['guides', 'Guides'], ['suppliers', 'Suppliers'], ['templates', 'Message templates']];
const GROUP_NOTE = { 'Booking Rules': 'How long seats are held while a guest pays, and when the minimum is checked. Each tour\'s own minimum and group size are set in Tour design.',
  'Cancellation Rules': 'What a guest gets back when they cancel. Bookings already paid keep the terms shown when they paid.',
  'Response Targets': 'How fast guests, health questions and public reviews must get an answer. The queue, Reviews and the weekly summary use these.',
  'Service Rules': 'When a low score opens a recovery case, and when a request the guest stopped answering is closed.',
  'Targets': 'The goals the weekly summary measures each number against.' };
async function settings(view) {
  const v = ADMIN_VIEWS.find(([k]) => k === view) ? view : 'rules';
  shell('settings', '<h1>Admin settings</h1><p class="loading">Loading</p>', 'Admin settings');
  if (!isMD()) { if (!pane(`<h1>Admin settings</h1>${notice('Only the managing director can open Admin settings.')}`)) return; return; }
  const bar = `<h1>Admin settings</h1><p class="muted">The rules, people, suppliers and messages the system works by. A saved change applies from now on.</p>
    <nav class="views" aria-label="Admin areas">${ADMIN_VIEWS.map(([k, l]) => `<a href="#/settings/${k}" ${k === v ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
  if (v === 'rules') return adminRules(bar);
  if (v === 'staff') return adminStaff(bar);
  if (v === 'guides') return adminGuides(bar);
  if (v === 'suppliers') return adminSuppliers(bar);
  return adminTemplates(bar);
}
const okMsg = (el, t) => { el.innerHTML = notice(t, 'ok'); };
async function adminRules(bar) {
  // Only settings that a feature of this app uses. Others are added with their feature.
  const IN_USE = ['hold_minutes', 'minimum_check_days', 'full_refund_days', 'partial_refund_hours', 'partial_refund_percent', 'reply_minutes', 'escalate_minutes', 'auto_close_days', 'low_score', 'review_reply_hours', 'health_reply_hours', 'target_reply_minutes', 'target_online_percent', 'target_fill_percent', 'target_score', 'target_reviews_percent'];
  const all = (await call('GET', '/settings')).settings.filter((s) => IN_USE.includes(s.name));
  const groups = [...new Set(all.map((s) => s.category))];
  // One form, one sticky bar (D-admin): edits in any card count as unsaved changes until Save all or Discard.
  if (!pane(`${bar}<form id="rulesf" novalidate aria-label="Rules and targets"><div class="stack">${groups.map((g, gi) => `<section class="card" data-g="${gi}" aria-labelledby="g${gi}"><h2 id="g${gi}">${esc(sentence(g))}</h2><p class="muted">${esc(GROUP_NOTE[g] || '')}</p><div class="two">
    ${all.filter((s) => s.category === g).map((s) => field({ id: 's-' + s.name, label: s.description + (s.unit ? ` (${s.unit})` : ''), value: s.value, attrs: `inputmode="decimal" class="narrow" data-name="${s.name}"` })).join('')}</div></section>`).join('')}</div>
    <div class="stickybar" id="sbar"><div class="stack"><span class="row nowrap" role="status" id="sstat"><span class="dot" aria-hidden="true"></span><span id="stxt">No unsaved changes</span></span><div id="smsg"></div></div>
      <div class="row" id="sacts"><button type="button" class="btn ghost" id="sdisc" disabled>Discard</button><button class="btn" type="submit" id="ssave" disabled>Save all</button></div>
      <div class="row" id="sleave" hidden><button type="button" class="btn ghost" id="sstay">Stay on this page</button><button type="button" class="btn" id="sgo">Leave without saving</button></div></div></form>`)) return;
  const inputs = [...root.querySelectorAll('#rulesf input[data-name]')];
  const orig = Object.fromEntries(inputs.map((i) => [i.dataset.name, i.value]));
  const changed = () => inputs.filter((i) => i.value.trim() !== String(orig[i.dataset.name]));
  const barEl = $('#sbar');
  const paint = (note) => {
    const n = changed().length;
    inputs.forEach((i) => i.classList.toggle('changed', i.value.trim() !== String(orig[i.dataset.name])));
    barEl.classList.toggle('dirty', n > 0);
    $('#stxt').textContent = n ? `${n} unsaved ${n === 1 ? 'change' : 'changes'}` : note || 'No unsaved changes';
    $('#ssave').disabled = !n; $('#sdisc').disabled = !n;
    if (!n) { $('#sleave').hidden = true; $('#sacts').hidden = false; }
  };
  $('#rulesf').addEventListener('input', () => { $('#smsg').innerHTML = ''; paint(); });
  const check = (i) => {
    const n = Number(i.value), name = i.dataset.name;
    return i.value.trim() === '' || !Number.isFinite(n) || n < 0 ? 'Enter a number of 0 or more' : name.endsWith('percent') && n > 100 ? 'A percentage cannot be more than 100' : name.endsWith('score') && n > 5 ? 'Scores go from 0 to 5' : '';
  };
  $('#rulesf').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#smsg').innerHTML = '';
    const ch = changed(); if (!ch.length) return;
    let firstBad = null;
    ch.forEach((i) => { const m = check(i); setErr(i.id, m); if (m && !firstBad) firstBad = i; });
    if (firstBad) { firstBad.focus(); $('#smsg').innerHTML = notice('Check the highlighted settings.'); return; }
    const btn = $('#ssave'); btn.disabled = true; btn.textContent = 'Saving';
    const leaving = barEl.dataset.to;
    const sent = ch.map((i) => [i.dataset.name, i.value.trim()]); // what is saved, even if the person types on meanwhile
    try {
      await call('PUT', '/staff/settings', { values: Object.fromEntries(sent.map(([n, v]) => [n, Number(v)])) });
      sent.forEach(([n, v]) => { orig[n] = v; });
      btn.textContent = 'Save all'; paint('Saved. Applies from now on.');
      if (leaving) { leaveGuard = null; location.hash = leaving; }
    } catch (err) {
      btn.textContent = 'Save all'; paint();
      if (err.data && err.data.field && $('#s-' + err.data.field)) { setErr('s-' + err.data.field, err.message); $('#s-' + err.data.field).focus(); }
      $('#smsg').innerHTML = notice(err.message);
    }
  });
  $('#sdisc').addEventListener('click', () => { inputs.forEach((i) => { i.value = orig[i.dataset.name]; setErr(i.id, ''); }); $('#smsg').innerHTML = ''; paint('Changes discarded.'); });
  // Leaving with unsaved changes asks inside the page, in the bar (never a browser dialog).
  leaveGuard = (to) => {
    if (!changed().length) return false;
    barEl.dataset.to = to; $('#sacts').hidden = true; $('#sleave').hidden = false;
    const n = changed().length; $('#stxt').textContent = `You have ${n} unsaved ${n === 1 ? 'change' : 'changes'}. Leave without saving?`;
    $('#sgo').focus(); return true;
  };
  $('#sstay').addEventListener('click', () => { delete barEl.dataset.to; $('#sleave').hidden = true; $('#sacts').hidden = false; paint(); $('#ssave').focus(); });
  $('#sgo').addEventListener('click', () => { const to = barEl.dataset.to; leaveGuard = null; location.hash = to; });
}
const staffForm = (id, x, roles) => `<div class="two">
    ${field({ id: id + 'n', label: 'Full name', value: x.full_name || '', attrs: 'autocomplete="off"' })}
    ${x.id ? `<div class="field"><label for="${id}e">Work email</label><input id="${id}e" value="${esc(x.email)}" disabled></div>` : field({ id: id + 'e', label: 'Work email', type: 'email', attrs: 'autocomplete="off"' })}
    ${choose({ id: id + 'r', label: 'Role', options: roles.map((r) => [r, r]), value: x.role || 'Customer Care' })}
    ${field({ id: id + 'p', label: 'Phone (optional)', value: x.phone || '' })}
    ${field({ id: id + 'l', label: 'Languages (optional)', value: x.languages || '', hint: 'For guides, the languages they lead in' })}
  </div>
  <label class="check"><input type="checkbox" id="${id}h" ${x.health_access ? 'checked' : ''}><span><b>May read health questions</b><br><span class="small muted">Sensitive data. Only people on the trained health team.</span></span></label>
  <div id="${id}m"></div>`;
const readStaff = (id) => ({ full_name: $('#' + id + 'n').value.trim(), email: ($('#' + id + 'e') || {}).value, role: $('#' + id + 'r').value, phone: $('#' + id + 'p').value.trim(), languages: $('#' + id + 'l').value.trim(), health_access: $('#' + id + 'h').checked });
// Saves; on the health confirmation, shows the question once and resends with the answer.
async function saveStaff(method, path, body, id, btn, onDone) {
  const msg = $('#' + id + 'm'); const label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving';
  try { const r = await call(method, path, body); onDone(r); }
  catch (err) {
    if (err.data && err.data.confirm === 'health') {
      msg.innerHTML = `${notice('Health questions are sensitive data. Only people on the trained health team may see them.', '')}<div class="row"><button type="button" class="btn" id="${id}yes">Yes, they are on the health team. Save</button><button type="button" class="btn ghost" id="${id}no">Go back</button></div>`;
      $('#' + id + 'yes').addEventListener('click', () => saveStaff(method, path, { ...body, health_confirmed: true }, id, btn, onDone));
      $('#' + id + 'no').addEventListener('click', () => { msg.innerHTML = ''; $('#' + id + 'h').checked = false; });
    } else msg.innerHTML = notice(err.message);
  }
  btn.disabled = false; btn.textContent = label;
}
const STAFF_STATE = (x) => !x.is_active ? 'removed' : x.has_password ? 'active' : 'nopw';
async function adminStaff(bar) {
  const { staff, roles } = await call('GET', '/staff/admin/staff');
  const me = S.get().staff;
  const F = { id: 'st', aria: 'Search and filter staff', label: 'Search staff', hint: 'Name or work email', noun: ['person', 'people'],
    selects: [{ k: 'role', label: 'Role', options: [['', 'All roles'], ...[...new Set([...roles, ...staff.map((x) => x.role)])].map((r) => [r, r])] },
      { k: 'status', label: 'Status', options: [['', 'All'], ['active', 'Active'], ['nopw', 'No password yet'], ['removed', 'Removed']] }] };
  const st = filterState(F);
  if (!pane(`${bar}<section class="card" aria-labelledby="sth"><div class="row spread"><h2 id="sth">Staff and roles</h2><button type="button" class="btn" id="addb" aria-expanded="false" aria-controls="addf">${icon('plus')}Add a staff member</button></div>
    <p class="muted">Who works in the console, their role, and who may read guests' health questions. Guides use the guide app.</p>
    <form class="card soft" id="addf" novalidate aria-labelledby="adh" hidden><div class="row spread"><h3 id="adh">Add a staff member</h3><button type="button" class="btn ghost small" id="addx">Cancel</button></div>${staffForm('a', {}, roles)}
      <div class="row"><button class="btn" type="submit">Add and make a first password</button></div></form>
    ${filterBar(F, st)}
    <div class="table-wrap" id="st-wrap"><table id="st-list"><thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Health questions</th><th scope="col">Status</th><th scope="col"><span class="sr">Edit</span></th></tr></thead><tbody></tbody></table></div>
    <div id="st-empty"></div><div id="edit"></div></section>`)) return;
  wireFilters(F, st, () => {
    const rows = staff.filter((x) => (!st.role || x.role === st.role) && (!st.status || STAFF_STATE(x) === st.status) && has(st.q, x.full_name, x.email));
    $('#st-list tbody').innerHTML = rows.map((x) => `<tr data-id="${x.id}"><td><b>${esc(x.full_name)}</b><br><span class="small muted">${esc(x.email)}</span></td><td>${esc(x.role)}</td><td>${x.health_access ? '<span class="chip">Yes</span>' : '<span class="muted">No</span>'}</td>
      <td>${x.is_active ? (x.has_password ? '<span class="chip green">Active</span>' : '<span class="chip">No password yet</span>') : '<span class="chip grey">Removed</span>'}</td><td class="acts"><button type="button" class="btn ghost small" data-edit="${x.id}" aria-label="Edit ${esc(x.full_name)}">Edit</button></td></tr>`).join('');
    $('#st-wrap').hidden = !rows.length; $('#st-empty').innerHTML = rows.length ? '' : noMatch(F);
    return [rows.length, staff.length];
  });
  const addb = $('#addb'), addf = $('#addf');
  const openAdd = (open) => { addf.hidden = !open; addb.setAttribute('aria-expanded', String(open)); (open ? $('#an') : addb).focus(); };
  addb.addEventListener('click', () => openAdd(addf.hidden)); $('#addx').addEventListener('click', () => openAdd(false));
  addf.addEventListener('submit', async (e) => {
    e.preventDefault(); const v = readStaff('a');
    setErr('an', v.full_name.length >= 2 ? '' : 'Enter the full name'); setErr('ae', validEmail(v.email) ? '' : 'Enter their work email');
    const badf = $('#addf [aria-invalid="true"]'); if (badf) { badf.focus(); return; }
    await saveStaff('POST', '/staff/admin/staff', v, 'a', e.submitter, (r) => {
      addf.innerHTML = `<h3 id="adh" tabindex="-1">${esc(r.staff.full_name)} added</h3>${notice(`Their first password is ${r.password}. It is shown only now: pass it on privately and ask them to sign in with their work email.`, 'ok')}
        <div class="row"><a class="btn ghost" href="#/settings/staff" id="again">Back to the list</a></div>`;
      $('#again').addEventListener('click', (ev) => { ev.preventDefault(); reopen(settings)('staff'); }); $('#adh').focus();
    });
  });
  $('#st-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-edit]'); if (!b) return;
    const x = staff.find((y) => y.id === b.dataset.edit); const self = x.email === me.email;
    $('#edit').innerHTML = `<form id="ef" novalidate aria-labelledby="efh" class="card soft"><div class="row spread"><h3 id="efh">Edit ${esc(x.full_name)}</h3><button type="button" class="btn ghost small" id="efx">Close</button></div>${staffForm('e', x, x.role === 'Reviewer' ? [...roles, 'Reviewer'] : roles)}
      <div class="row"><button class="btn" type="submit">Save changes</button><button class="btn ghost" type="button" id="epw">New password</button>
      ${self ? '<span class="small muted">You cannot remove your own access.</span>' : `<button class="btn ghost" type="button" id="erm">${x.is_active ? 'Remove from staff' : 'Restore'}</button>`}</div></form>`;
    $('#ef').scrollIntoView({ block: 'nearest' }); $('#en').focus();
    $('#efx').addEventListener('click', () => { $('#edit').innerHTML = ''; b.focus(); });
    $('#ef').addEventListener('submit', async (e) => {
      e.preventDefault(); const v = readStaff('e'); setErr('en', v.full_name.length >= 2 ? '' : 'Enter the full name'); if (v.full_name.length < 2) { $('#en').focus(); return; }
      await saveStaff('PUT', '/staff/admin/staff/' + x.id, v, 'e', e.submitter, () => reopen(settings)('staff'));
    });
    $('#epw').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { const r = await call('POST', `/staff/admin/staff/${x.id}/password`); $('#em').innerHTML = notice(`New password for ${x.full_name}: ${r.password}. Shown only now; their open sessions are ended.`, 'ok'); }
      catch (err) { $('#em').innerHTML = notice(err.message); }
      e.target.disabled = false;
    });
    const rm = $('#erm');
    if (rm) rm.addEventListener('click', async (e) => {
      if (x.is_active && !e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Yes, remove'; $('#em').innerHTML = notice(`${x.full_name} will no longer be able to sign in. Their past work stays on record.`, ''); return; }
      await saveStaff('PUT', '/staff/admin/staff/' + x.id, { is_active: !x.is_active }, 'e', e.target, () => reopen(settings)('staff'));
    });
  });
}
// Guides (audit S-14): a table with search and a destination filter; one guide's form opens at a time under it.
async function adminGuides(bar) {
  const { guides, destinations } = await call('GET', '/staff/admin/guides');
  const F = { id: 'gd', aria: 'Search and filter guides', label: 'Search guides', hint: 'Name or language', noun: ['guide', 'guides'],
    selects: [{ k: 'dest', label: 'Knows', options: [['', 'Any destination'], ['none', 'No destination yet'], ...destinations.map((d) => [d.id, d.name])] },
      { k: 'status', label: 'Status', options: [['', 'All'], ['active', 'Active'], ['removed', 'Removed']] }] };
  const st = filterState(F);
  const destName = (g) => destinations.filter((d) => g.destination_ids.includes(d.id)).map((d) => d.name).join(', ');
  const nextOff = (g) => g.days_off.filter((x) => x.to_date >= today()).sort((x, y) => (x.from_date < y.from_date ? -1 : 1))[0];
  if (!pane(`${bar}<section class="card" aria-labelledby="gdh"><h2 id="gdh">Guides</h2>
    <p class="muted">What each guide knows and the days they cannot work. Tour management only offers guides who cover the destination and are free on the dates. Add a guide under Staff and roles.</p>
    ${filterBar(F, st)}
    <div class="table-wrap" id="gd-wrap"><table id="gd-list"><thead><tr><th scope="col">Guide</th><th scope="col">Destinations</th><th scope="col">Languages</th><th scope="col">Upcoming trips</th><th scope="col">Next day off</th><th scope="col"><span class="sr">Edit</span></th></tr></thead><tbody></tbody></table></div>
    <div id="gd-empty"></div></section><div id="gedit"></div>`)) return;
  wireFilters(F, st, () => {
    const rows = guides.filter((g) => (!st.dest || (st.dest === 'none' ? !g.destination_ids.length : g.destination_ids.includes(st.dest))) && (!st.status || (st.status === 'active') === !!g.is_active) && has(st.q, g.full_name, g.languages));
    $('#gd-list tbody').innerHTML = rows.map((g) => { const o = nextOff(g); return `<tr><td><b>${esc(g.full_name)}</b>${g.is_active ? '' : '<br><span class="chip grey">Removed</span>'}</td><td>${esc(destName(g)) || '<span class="chip">None yet</span>'}</td><td>${esc(g.languages || '')}</td>
      <td>${g.upcoming_trips ? `<span class="chip green">${g.upcoming_trips}</span>` : '<span class="muted">None</span>'}</td><td class="nowrap">${o ? day(o.from_date) + (o.to_date !== o.from_date ? ' to ' + day(o.to_date) : '') : '<span class="muted">None</span>'}</td>
      <td class="acts"><button type="button" class="btn ghost small" data-gedit="${g.id}" aria-label="Edit ${esc(g.full_name)}">Edit</button></td></tr>`; }).join('');
    $('#gd-wrap').hidden = !rows.length; $('#gd-empty').innerHTML = rows.length ? '' : noMatch(F);
    return [rows.length, guides.length];
  });
  const open = (id, focus) => {
    const g = guides.find((x) => x.id === id); if (!g) return;
    setQs({ ...Object.fromEntries(qsNow()), open: id });
    $('#gedit').innerHTML = `<form class="card" data-guide="${g.id}" novalidate aria-labelledby="ghx"><div class="row spread"><h2 id="ghx" tabindex="-1">${esc(g.full_name)}</h2><span class="row">${g.is_active ? `<span class="chip ${g.upcoming_trips ? 'green' : ''}">${g.upcoming_trips} upcoming ${g.upcoming_trips === 1 ? 'trip' : 'trips'}</span>` : '<span class="chip grey">Removed</span>'}<button type="button" class="btn ghost small" id="gclose">Close</button></span></div>
    <fieldset><legend>Destinations they know</legend><div class="checks">${destinations.map((d) => `<label class="check"><input type="checkbox" value="${d.id}" ${g.destination_ids.includes(d.id) ? 'checked' : ''}><span>${esc(d.name)}</span></label>`).join('')}</div></fieldset>
    ${field({ id: 'gl', label: 'Languages', value: g.languages || '' })}
    <div data-msg></div><div class="row"><button class="btn" type="submit">Save guide</button></div>
    <h3>Cannot work on</h3>${g.days_off.length ? `<ul class="ticks">${g.days_off.map((d) => `<li>${day(d.from_date)}${d.to_date !== d.from_date ? ' to ' + day(d.to_date) : ''}${d.note ? ` <span class="muted">(${esc(d.note)})</span>` : ''} <button type="button" class="btn ghost small" data-off="${d.id}" aria-label="Remove day off ${day(d.from_date)}">Remove</button></li>`).join('')}</ul>` : '<p class="muted">No days off recorded.</p>'}
    <div class="two">${field({ id: 'gf0', label: 'First day off', type: 'date' })}${field({ id: 'gt0', label: 'Last day off', type: 'date', hint: 'Leave empty for one day' })}${field({ id: 'gn0', label: 'Note (optional)' })}</div>
    <div data-offmsg></div><div class="row"><button class="btn ghost" type="button" data-addoff>Add days off</button></div></form>`;
    const f = $('#gedit form'), msg = f.querySelector('[data-msg]'), offmsg = f.querySelector('[data-offmsg]');
    if (focus) { f.scrollIntoView({ block: 'start' }); $('#ghx').focus({ preventScroll: true }); }
    $('#gclose').addEventListener('click', () => { $('#gedit').innerHTML = ''; setQs({ ...Object.fromEntries(qsNow()), open: '' }); $(`[data-gedit="${id}"]`)?.focus(); });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const ids = [...f.querySelectorAll('fieldset input:checked')].map((x) => x.value);
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
      try { await call('PUT', '/staff/admin/guides/' + id, { destination_ids: ids, languages: $('#gl').value.trim() }); g.destination_ids = ids; g.languages = $('#gl').value.trim(); okMsg(msg, ids.length ? 'Saved.' : 'Saved. With no destinations, this guide cannot be assigned to any departure.'); }
      catch (err) { msg.innerHTML = notice(err.message); }
      btn.disabled = false; btn.textContent = 'Save guide';
    });
    f.querySelector('[data-addoff]').addEventListener('click', async (e) => {
      const from = $('#gf0').value, to = $('#gt0').value || from; setErr('gf0', from ? '' : 'Pick the first day'); setErr('gt0', to >= from ? '' : 'The last day cannot be before the first');
      if (!from || to < from) return;
      e.target.disabled = true;
      try { await call('POST', `/staff/admin/guides/${id}/days-off`, { from_date: from, to_date: to, note: $('#gn0').value.trim() }); await settings('guides'); }
      catch (err) { offmsg.innerHTML = notice(err.message); e.target.disabled = false; }
    });
    f.querySelectorAll('[data-off]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; try { await call('DELETE', `/staff/admin/guides/${id}/days-off/${b.dataset.off}`); await settings('guides'); } catch (err) { offmsg.innerHTML = notice(err.message); b.disabled = false; }
    }));
  };
  $('#gd-list').addEventListener('click', (e) => { const b = e.target.closest('[data-gedit]'); if (b) open(b.dataset.gedit, true); });
  if (qsNow().get('open')) open(qsNow().get('open'), false);
}
const supplierForm = (id, x, types, destinations) => `<div class="two">
    ${field({ id: id + 'n', label: 'Name', value: x.name || '' })}
    ${choose({ id: id + 't', label: 'Supplies', options: types.map((t) => [t, t]), value: x.supplier_type || 'Transport' })}
    ${choose({ id: id + 'd', label: 'Where', options: [['', 'Anywhere'], ...destinations.map((d) => [d.id, d.name])], value: x.destination_id || '' })}
    ${field({ id: id + 'p', label: 'Phone (optional)', value: x.phone || '' })}
    ${field({ id: id + 'e', label: 'Email (optional)', type: 'email', value: x.email || '' })}</div><div id="${id}m"></div>`;
const readSupplier = (id) => ({ name: $('#' + id + 'n').value.trim(), supplier_type: $('#' + id + 't').value, destination_id: $('#' + id + 'd').value || null, phone: $('#' + id + 'p').value.trim(), email: $('#' + id + 'e').value.trim() });
async function adminSuppliers(bar) {
  const { suppliers, types, destinations } = await call('GET', '/staff/admin/suppliers');
  const F = { id: 'su', aria: 'Search and filter suppliers', label: 'Search suppliers', hint: 'Name, phone or email', noun: ['supplier', 'suppliers'],
    selects: [{ k: 'type', label: 'Supplies', options: [['', 'Everything'], ...types.map((t) => [t, t])] },
      { k: 'where', label: 'Where', options: [['', 'Any place'], ['any', 'Anywhere (not one place)'], ...destinations.map((d) => [d.id, d.name])] },
      { k: 'status', label: 'Status', options: [['', 'All'], ['active', 'Active'], ['off', 'Not used']] }] };
  const st = filterState(F);
  if (!pane(`${bar}<section class="card" aria-labelledby="suh"><div class="row spread"><h2 id="suh">Suppliers</h2><button type="button" class="btn" id="addb" aria-expanded="false" aria-controls="addf">${icon('plus')}Add a supplier</button></div>
    <p class="muted">The companies you book trips with. Record them once; pick them in each trip's preparation checklist.</p>
    <form class="card soft" id="addf" novalidate aria-labelledby="ash" hidden><div class="row spread"><h3 id="ash">Add a supplier</h3><button type="button" class="btn ghost small" id="addx">Cancel</button></div>${supplierForm('a', {}, types, destinations)}<div class="row"><button class="btn" type="submit">Add supplier</button></div></form>
    ${filterBar(F, st)}
    <div class="table-wrap" id="su-wrap"><table id="su-list"><thead><tr><th scope="col">Name</th><th scope="col">Supplies</th><th scope="col">Where</th><th scope="col">Used in</th><th scope="col">Status</th><th scope="col"><span class="sr">Edit</span></th></tr></thead><tbody></tbody></table></div>
    <div id="su-empty"></div><div id="edit"></div></section>`)) return;
  wireFilters(F, st, () => {
    const rows = suppliers.filter((x) => (!st.type || x.supplier_type === st.type) && (!st.where || (st.where === 'any' ? !x.destination_id : x.destination_id === st.where))
      && (!st.status || (st.status === 'active') === !!x.is_active) && has(st.q, x.name, x.phone, x.email));
    $('#su-list tbody').innerHTML = rows.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.phone || x.email ? `<br><span class="small muted">${esc([x.phone, x.email].filter(Boolean).join(' · '))}</span>` : ''}</td><td>${esc(x.supplier_type)}</td><td>${esc(x.destination || 'Anywhere')}</td><td>${x.used_in} ${x.used_in === 1 ? 'trip' : 'trips'}</td><td>${x.is_active ? '<span class="chip green">Active</span>' : '<span class="chip grey">Not used</span>'}</td>
      <td class="acts"><button type="button" class="btn ghost small" data-edit="${x.id}" aria-label="Edit ${esc(x.name)}">Edit</button></td></tr>`).join('');
    $('#su-wrap').hidden = !rows.length; $('#su-empty').innerHTML = rows.length ? '' : noMatch(F);
    return [rows.length, suppliers.length];
  });
  const save = async (method, path, id, btn, extra = {}) => {
    const v = { ...readSupplier(id), ...extra }; setErr(id + 'n', v.name.length >= 2 ? '' : 'Enter the supplier\'s name'); setErr(id + 'e', !v.email || validEmail(v.email) ? '' : 'Enter an email address like name@example.com');
    const badf = $('#' + id + 'n').closest('form').querySelector('[aria-invalid="true"]'); if (badf) { badf.focus(); return; }
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving';
    try { await call(method, path, v); await settings('suppliers'); } catch (err) { $('#' + id + 'm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = label; }
  };
  const addb = $('#addb'), addf = $('#addf');
  const openAdd = (open) => { addf.hidden = !open; addb.setAttribute('aria-expanded', String(open)); (open ? $('#an') : addb).focus(); };
  addb.addEventListener('click', () => openAdd(addf.hidden)); $('#addx').addEventListener('click', () => openAdd(false));
  addf.addEventListener('submit', (e) => { e.preventDefault(); save('POST', '/staff/admin/suppliers', 'a', e.submitter); });
  $('#su-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-edit]'); if (!b) return;
    const x = suppliers.find((y) => y.id === b.dataset.edit);
    $('#edit').innerHTML = `<form id="ef" novalidate class="card soft" aria-labelledby="efh"><div class="row spread"><h3 id="efh">Edit ${esc(x.name)}</h3><button type="button" class="btn ghost small" id="efx">Close</button></div>${supplierForm('e', x, types, destinations)}
      <div class="row"><button class="btn" type="submit">Save changes</button><button class="btn ghost" type="button" id="erm">${x.is_active ? 'Stop using' : 'Use again'}</button></div></form>`;
    $('#ef').scrollIntoView({ block: 'nearest' }); $('#en').focus();
    $('#efx').addEventListener('click', () => { $('#edit').innerHTML = ''; b.focus(); });
    $('#ef').addEventListener('submit', (e) => { e.preventDefault(); save('PUT', '/staff/admin/suppliers/' + x.id, 'e', e.submitter); });
    $('#erm').addEventListener('click', (e) => save('PUT', '/staff/admin/suppliers/' + x.id, 'e', e.target, { is_active: !x.is_active }));
  });
}
// Message templates (audit S-13): a searchable list grouped by who reads them, and one template open to edit beside it.
const TPL_GROUPS = [['Guest', 'Sent to guests'], ['Staff reply', 'Staff reply templates']];
async function adminTemplates(bar) {
  const { templates } = await call('GET', '/staff/admin/templates');
  const F = { id: 'tp', aria: 'Search and filter templates', label: 'Search templates', hint: 'Name or words in the message', noun: ['template', 'templates'],
    selects: [{ k: 'for', label: 'Who reads it', options: [['', 'Everyone'], ...TPL_GROUPS] }] };
  const st = filterState(F);
  let cur = templates.find((t) => t.code === qsNow().get('open')) || null;
  if (!pane(`${bar}<p class="muted">What the system sends to guests, and the replies staff start from. Words in braces are filled in for each guest, so they must stay. Square brackets mark what staff fill in by hand.</p>
    ${filterBar(F, st)}
    <div class="tsplit"><section class="card" aria-labelledby="tlh"><h2 id="tlh">Templates</h2><div id="tp-list"></div></section><div id="tp-edit"></div></div>`)) return;
  F.keep = () => ({ open: cur ? cur.code : '' });
  const editor = (focus) => {
    const t = cur;
    $('#tp-edit').innerHTML = !t ? '<section class="card"><p class="muted">Pick a template from the list to read and change it.</p></section>'
      : `<form class="card" data-code="${esc(t.code)}" novalidate aria-labelledby="tph"><div class="row spread"><h2 id="tph" tabindex="-1">${esc(t.name)}</h2><span class="chip ${t.audience === 'Guest' ? 'green' : ''}">${t.audience === 'Guest' ? 'Sent to guests' : 'Staff reply'}</span></div>
        ${field({ id: 'tpn', label: 'Name', value: t.name })}
        ${area({ id: 'tpb', label: 'Message', value: t.body, rows: 6, hint: t.required_fields.length ? 'Must keep: ' + t.required_fields.map((f) => '{' + f + '}').join(' ') : 'No fields to keep' })}
        <div data-msg></div><div class="row"><button class="btn" type="submit">Save template</button>${t.updated_by ? `<span class="small muted">Last changed by ${esc(t.updated_by)}, ${when(t.updated_at)}</span>` : ''}</div></form>`;
    if (!t) return;
    const f = $('#tp-edit form');
    if (focus) { f.scrollIntoView({ block: 'nearest' }); $('#tph').focus({ preventScroll: true }); }
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const body = $('#tpb').value.trim(), name = $('#tpn').value.trim();
      const missing = t.required_fields.filter((x) => !body.includes('{' + x + '}'));
      setErr('tpn', name.length >= 2 ? '' : 'Enter a name'); setErr('tpb', body.length < 10 ? 'Write the message' : missing.length ? 'The message must keep ' + missing.map((x) => '{' + x + '}').join(', ') : '');
      const badf = f.querySelector('[aria-invalid="true"]'); if (badf) { badf.focus(); return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving'; const msg = f.querySelector('[data-msg]');
      try { const r = await call('PUT', '/staff/admin/templates/' + t.code, { name, body }); Object.assign(t, { name: r.template.name, body: r.template.body }); $('#tph').textContent = t.name; draw(); okMsg(msg, 'Saved. New messages use it from now on.'); }
      catch (err) { msg.innerHTML = notice(err.message); }
      btn.disabled = false; btn.textContent = 'Save template';
    });
  };
  const draw = wireFilters(F, st, () => {
    const rows = templates.filter((t) => (!st.for || t.audience === st.for) && has(st.q, t.name, t.body));
    $('#tp-list').innerHTML = rows.length ? TPL_GROUPS.filter(([k]) => rows.some((t) => t.audience === k)).map(([k, l]) => `<h3 class="tgroup">${l} <span class="count">${rows.filter((t) => t.audience === k).length}</span></h3>
      <ul class="tplist">${rows.filter((t) => t.audience === k).map((t) => `<li><button type="button" class="tpick" data-tpl="${esc(t.code)}" aria-pressed="${!!cur && cur.code === t.code}"><b>${esc(t.name)}</b><span class="small muted">${esc(t.body.length > 90 ? t.body.slice(0, 87) + '…' : t.body)}</span></button></li>`).join('')}</ul>`).join('')
      : noMatch(F);
    return [rows.length, templates.length];
  });
  $('#tp-list').addEventListener('click', (e) => { const b = e.target.closest('[data-tpl]'); if (!b) return; cur = templates.find((t) => t.code === b.dataset.tpl); draw(); editor(true); });
  editor(false);
}

// ---------- Tour design ----------
const area = ({ id, label, value = '', hint = '', rows = 3, attrs = '' }) => `<div class="field"><label for="${id}">${esc(label)}</label>
  <textarea id="${id}" rows="${rows}" ${hint ? `aria-describedby="${id}-h"` : ''} ${attrs}>${esc(value)}</textarea>
  ${hint ? `<span class="hint" id="${id}-h">${esc(hint)}</span>` : ''}<span class="err" id="${id}-e" hidden></span></div>`;
const choose = ({ id, label, options, value, attrs = '' }) => `<div class="field"><label for="${id}">${esc(label)}</label>
  <select id="${id}" ${attrs}>${options.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="err" id="${id}-e" hidden></span></div>`;

// Tabs on the tour list (D-design): all, published, drafts, retired; with search and a type filter (audit S-22). Kept in the address.
const DVIEWS = [['all', 'All tours', () => true], ['published', 'Published', (t) => t.published], ['draft', 'Drafts', (t) => !t.published && !t.retired], ['retired', 'Retired', (t) => t.retired]];
let dview = 'all';
const tourState = (t) => t.retired ? ['Retired', 'red'] : t.published ? ['Published', 'green'] : ['Draft', 'grey'];
const DESIGN_F = { id: 'ds', aria: 'Search and filter tours', label: 'Search tours', hint: 'Name or destination', noun: ['tour', 'tours'],
  selects: [{ k: 'type', label: 'Type', options: [['', 'All types'], ['Safari', 'Desert safari'], ['Health', 'Health trip']] }], keep: () => ({ view: dview === 'all' ? '' : dview }) };
async function designList() {
  shell('design', '<h1>Tour design</h1><p class="loading">Loading tours</p>', 'Tour design');
  const { tours } = await call('GET', '/staff/design');
  const md = isMD();
  const v = qsNow().get('view'); dview = DVIEWS.some((x) => x[0] === v) ? v : 'all';
  const st = filterState(DESIGN_F);
  const fits = (t) => (!st.type || t.tour_type === st.type) && has(st.q, t.name, t.short_name, t.destination);
  const cardOf = (t) => { const [stt, cl] = tourState(t); return `<article class="card">
    <div class="row spread"><span class="chip ${cl}">${stt}</span><span class="small muted">${t.tour_type === 'Health' ? 'Health trip' : 'Desert safari'}</span></div>
    <h2>${esc(t.name)}</h2>
    <div class="facts"><div class="fact"><span>Price</span><b>${egp(t.price_per_person)}</b></div><div class="fact"><span>Length</span><b>${t.duration_days} ${t.duration_days === 1 ? 'day' : 'days'}</b></div><div class="fact"><span>Group</span><b>${t.min_travellers} to ${t.max_capacity}</b></div></div>
    ${t.fixes && t.fixes.length && !t.retired ? `<p class="note small ${t.published ? 'bad' : ''}" data-fixes><b>${t.published ? 'In Explore but incomplete' : 'Before publishing'}:</b> ${esc(capFirst(t.fixes.length > 1 ? t.fixes.slice(0, -1).join(', ') + ' and ' + t.fixes[t.fixes.length - 1] : t.fixes[0]))}.</p>` : ''}
    <p class="small muted">${esc(t.destination)}. ${t.stops} itinerary ${t.stops === 1 ? 'stop' : 'stops'}. ${t.upcoming ? `${t.upcoming} upcoming ${t.upcoming === 1 ? 'departure' : 'departures'}${t.retired ? ' still run' : ''}` : 'No upcoming departures'}.${t.retired ? ` Retired ${day(String(t.retired_at).slice(0, 10))}.` : ''}</p>
    <div class="speciality"><span class="small muted">Guides who know ${esc(t.destination)}</span>
      ${t.guides.length ? `<ul class="ticks small">${t.guides.map((g) => `<li><b>${esc(g.name)}</b>${g.languages ? `, ${esc(g.languages)}` : ''}</li>`).join('')}</ul>`
        : `<p class="small"><span class="chip">No guide covers it yet</span>${md ? ' <span class="muted">Add one in Admin settings, Guides.</span>' : ''}</p>`}</div>
    <div class="row"><a class="btn ghost" href="#/design/${esc(t.code)}" aria-label="${md && !t.retired ? 'Edit' : 'View'} ${esc(t.short_name)}">${md && !t.retired ? 'Edit' : 'View'}</a></div></article>`; };
  if (!pane(`${pageHead('Tour design', md ? 'Design each tour day by day, then publish it so travellers see it in Explore. Dates, guides and preparation for each trip are in <a href="#/departures">Tour management</a>.' : 'You can see every tour here; only the managing director can change them.',
    md ? `<a class="btn" href="#/design/new">${icon('plus')}New tour</a>` : '')}
  <nav class="views" aria-label="Tours">${DVIEWS.map(([k, l]) => `<a href="#/design" data-dv="${k}" ${k === dview ? 'aria-current="page"' : ''}>${l} <span class="count" data-dc="${k}"></span></a>`).join('')}</nav>
  ${filterBar(DESIGN_F, st)}
  <div id="ds-list"></div>
  <p class="small muted">Published tours show in the traveller app under Explore. Drafts and retired tours do not.</p>`)) return;
  const draw = wireFilters(DESIGN_F, st, () => {
    DVIEWS.forEach(([k, , f]) => { const c = $(`[data-dc="${k}"]`); if (c) c.textContent = tours.filter((t) => f(t) && fits(t)).length; });
    const inView = tours.filter(DVIEWS.find((x) => x[0] === dview)[2]), list = inView.filter(fits);
    $('#ds-list').innerHTML = list.length ? `<div class="grid">${list.map(cardOf).join('')}</div>`
      : filtersOn(DESIGN_F, st) ? noMatch(DESIGN_F) : `<p class="muted card">${dview === 'retired' ? 'No retired tours. A retired tour leaves Explore for good and is listed here.' : 'No tours here yet.'}</p>`;
    return [list.length, inView.length];
  });
  root.querySelectorAll('[data-dv]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); dview = a.dataset.dv;
    root.querySelectorAll('[data-dv]').forEach((x) => { if (x === a) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    draw();
  }));
}

const itinRow = (r, i, md) => `<li class="itin" data-row>
  <div class="field"><label for="dl${i}">Day</label><input id="dl${i}" value="${esc(r.day_label)}" ${md ? '' : 'disabled'} placeholder="" aria-describedby="dl${i}-e"><span class="err" id="dl${i}-e" hidden></span></div>
  <div class="field"><label for="dt${i}">Title</label><input id="dt${i}" value="${esc(r.title)}" ${md ? '' : 'disabled'}><span class="err" id="dt${i}-e" hidden></span></div>
  <div class="field"><label for="dd${i}">Details (optional)</label><input id="dd${i}" value="${esc(r.detail)}" ${md ? '' : 'disabled'}></div>
  ${md ? `<div class="row nowrap itin-acts"><button type="button" class="linkbtn" data-up aria-label="Move stop ${i + 1} up">↑</button><button type="button" class="linkbtn" data-down aria-label="Move stop ${i + 1} down">↓</button><button type="button" class="linkbtn" data-del aria-label="Remove itinerary row ${i + 1}">Remove</button></div>` : ''}</li>`;
// The "Check and publish" list (E1.1 to E1.3), the same checks the API runs.
// Only what is left to fix is listed; the checks that pass fold under one line (audit S-21).
let ckOpen = false;
const ckItem = (c) => `<li class="${c.ok ? 'ok' : 'bad'}"><span class="mark" aria-hidden="true">${c.ok ? '✓' : '!'}</span><span><span class="sr">${c.ok ? 'Passed: ' : 'To fix: '}</span>${esc(c.label)}</span></li>`;
const checkList = (cs) => { const bad = cs.filter((c) => !c.ok), good = cs.filter((c) => c.ok); return `<p class="${bad.length ? 'note' : 'note ok'}" id="cksum" role="status">${bad.length ? `${bad.length} ${bad.length === 1 ? 'thing' : 'things'} to fix before publishing` : `Ready to publish: all ${cs.length} checks passed`}</p>
  ${bad.length ? `<ul class="checklist">${bad.map(ckItem).join('')}</ul>` : ''}
  ${good.length ? `<div><button type="button" class="linkbtn disc" id="ckt" aria-expanded="${ckOpen}" aria-controls="ckpass">${ckOpen ? 'Hide' : 'Show'} the ${good.length} ${good.length === 1 ? 'check' : 'checks'} that pass</button>
    <ul class="checklist" id="ckpass" ${ckOpen ? '' : 'hidden'}>${good.map(ckItem).join('')}</ul></div>` : ''}`; };

async function designEdit(code) {
  const isNew = code === 'new';
  shell('design', '<p class="loading">Loading tour</p>', 'Tour design');
  if (isNew && !isMD()) { location.hash = '#/design'; return; }
  let data;
  if (isNew) { const l = await call('GET', '/staff/design'); data = { tour: { name: '', short_name: '', tour_type: 'Safari', destination: '', summary: '', duration_days: '', price_per_person: '', max_capacity: '', min_travellers: '', pickup_note: '', pickup_time: '07:00', good_to_know: '', itinerary: [{ day_label: 'Day 1', title: '', detail: '' }], included: [], not_included: [], published: false, retired: false }, destinations: l.destinations, taken_names: l.taken_names }; }
  else data = await call('GET', '/staff/design/' + encodeURIComponent(code));
  const t = data.tour, md = isMD() && !t.retired, dis = md ? '' : 'disabled';
  if (md && !t.itinerary.length) t.itinerary = [{ day_label: 'Day 1', title: '', detail: '' }];
  const [st, cl] = tourState(t);
  const estat = isNew ? 'Not saved yet' : t.retired ? `Retired ${day(String(t.retired_at).slice(0, 10))}${t.retired_by ? ' by ' + esc(t.retired_by) : ''}. Hidden from Explore; nobody new can book it.${t.upcoming ? ` Its ${t.upcoming} upcoming ${t.upcoming === 1 ? 'departure still runs' : 'departures still run'}.` : ''}`
    : t.published ? (t.upcoming ? 'Published. Travellers can see and book it.' : 'Published. Travellers can see it. Add dates in <a href="#/departures">Tour management</a> so they can book.') : 'Draft. Only staff can see it.';
  if (!pane(`<a class="back" href="#/design${dview === 'all' ? '' : '?view=' + dview}">‹ All tours</a>
  <div class="row spread"><h1>${isNew ? 'New tour' : esc(t.name)}</h1>${isNew ? '' : `<span class="chip ${cl}">${st}</span>`}</div>
  <p class="muted" id="estat">${estat}</p>
  ${isMD() ? '' : notice('Only the managing director can change tours.', '')}
  ${t.retired && isMD() ? `<section class="card" aria-labelledby="rsh"><h2 id="rsh">Retired tour</h2><p>To change or sell it again, restore it. It comes back as a draft, to be checked and published again.</p><div id="rsm"></div><div class="row"><button type="button" class="btn ghost" id="rsb">Restore as a draft</button></div></section>` : ''}
  <form id="tf" class="stack" novalidate>
  <section class="card" aria-labelledby="b1"><h2 id="b1">1. About the tour</h2><div class="two">
    ${field({ id: 'tn', label: 'Tour name', value: t.name, hint: 'As travellers see it, for example "Siwa Oasis, 4 nights"', attrs: dis })}
    ${field({ id: 'ts', label: 'Short name', value: t.short_name, hint: 'Used in lists and messages', attrs: dis })}
    ${choose({ id: 'tt', label: 'Type', options: [['Safari', 'Desert safari'], ['Health', 'Health trip']], value: t.tour_type, attrs: dis })}
    ${field({ id: 'tdst', label: 'Destination', value: t.destination, hint: 'Pick one or type a new one. Only guides who know it can be assigned.', attrs: `list="dests" ${dis}` })}
  </div><datalist id="dests">${data.destinations.map((d) => `<option value="${esc(d)}">`).join('')}</datalist></section>
  <section class="card" aria-labelledby="b2"><h2 id="b2">2. Length, price and group size</h2><div class="two">
    ${field({ id: 'tp', label: 'Price per person (EGP)', value: t.price_per_person, attrs: `inputmode="numeric" class="narrow" ${dis}` })}
    ${field({ id: 'tdays', label: 'Length (days)', value: t.duration_days, attrs: `inputmode="numeric" class="narrow" ${dis}` })}
    ${field({ id: 'tmax', label: 'Group size (most travellers)', value: t.max_capacity, hint: 'Seats per trip', attrs: `inputmode="numeric" class="narrow" ${dis}` })}
    ${field({ id: 'tmin', label: 'Minimum travellers to run', value: t.min_travellers, hint: 'Fewer by the check date: you decide to run or cancel', attrs: `inputmode="numeric" class="narrow" ${dis}` })}
  </div>${isNew ? '' : '<p class="small muted">A new price applies to new bookings. Existing bookings keep what they paid.</p>'}</section>
  <section class="card" aria-labelledby="b3"><h2 id="b3">3. Pick-up and what travellers read</h2>
    ${area({ id: 'tsum', label: 'Summary', value: t.summary, hint: 'One or two sentences on the tour list and tour page', attrs: dis })}
    <div class="two">${field({ id: 'tpn', label: 'Where it starts', value: t.pickup_note, hint: 'For example "Hotel pick-up in Cairo, 7:00"', attrs: dis })}
    ${field({ id: 'tpt', label: 'Pick-up time', type: 'time', value: t.pickup_time, hint: 'Used for the refund clock and pre-trip details', attrs: `class="narrow" ${dis}` })}</div>
    ${area({ id: 'tgk', label: 'Good to know (optional)', value: t.good_to_know, attrs: dis })}</section>
  <section class="card" aria-labelledby="b4"><h2 id="b4">4. Itinerary, day by day</h2>
    <p class="small muted">Each row is one stop. Guides tick them off during the trip and travellers follow along in My trip. The last stop is the return, on the last day.</p>
    <ol class="itins" id="rows">${t.itinerary.map((r, i) => itinRow(r, i, md)).join('')}</ol>
    ${md ? '<div class="row"><button type="button" class="btn ghost" id="addrow">Add a row</button></div>' : ''}</section>
  <section class="card" aria-labelledby="b5"><h2 id="b5">5. Included and not included</h2><div class="two">
    ${area({ id: 'tin', label: 'Included', value: t.included.join('\n'), hint: 'One item per line', rows: 5, attrs: dis })}
    ${area({ id: 'tex', label: 'Not included', value: t.not_included.join('\n'), hint: 'One item per line', rows: 5, attrs: dis })}</div></section>
  <section class="card" aria-labelledby="b6"><h2 id="b6">6. Check and publish</h2><div id="cks"></div></section>
  ${md ? `<div class="card savebar"><div id="tm"></div><div class="row"><button class="btn" type="submit" id="save">${isNew ? 'Create draft' : t.published ? 'Save and update Explore' : 'Save changes'}</button>
    ${isNew ? '' : `<button class="btn ghost" type="button" id="pub" data-on="${t.published ? 'false' : 'true'}">${t.published ? 'Unpublish, keep as draft' : 'Publish to Explore'}</button>`}
    <button class="btn ghost" type="button" id="undo" disabled aria-describedby="dirty">Cancel, keep it as it was</button><span class="small muted" id="dirty" role="status">No unsaved changes</span></div>
    <p class="small muted">${isNew ? 'The new tour starts as a draft. Travellers cannot see it until you publish it.' : t.published ? `Unpublishing hides the tour and its dates from travellers; it stays as a draft. ${t.booked ? `${t.booked} booked ${t.booked === 1 ? 'traveller sees' : 'travellers see'} a changed itinerary in My trip.` : ''}` : 'Publishing puts it in Explore once every check passes. Add its dates in Tour management.'}</p></div>` : ''}
  </form>
  ${md && !isNew ? `<section class="card" aria-labelledby="rth"><h2 id="rth">Retire this tour</h2>
    <p>It leaves Explore for good and gets no new dates. Trips already booked still run, and their travellers keep their bookings.</p><div id="rtm"></div>
    <div class="row" id="rtrow"><button type="button" class="btn ghost" id="rtb">Retire tour</button></div></section>` : ''}`)) return;
  // Read the form, as the API takes it.
  const rows = $('#rows');
  const read = () => ({
    name: $('#tn').value, short_name: $('#ts').value, tour_type: $('#tt').value, destination: $('#tdst').value,
    price_per_person: $('#tp').value, duration_days: $('#tdays').value, max_capacity: $('#tmax').value, min_travellers: $('#tmin').value,
    summary: $('#tsum').value, pickup_note: $('#tpn').value, pickup_time: $('#tpt').value, good_to_know: $('#tgk').value,
    itinerary: [...rows.querySelectorAll('[data-row]')].map((li) => { const v = li.querySelectorAll('input'); return { day_label: v[0].value, title: v[1].value, detail: v[2].value }; }),
    included: $('#tin').value.split('\n'), not_included: $('#tex').value.split('\n'),
  });
  const checks = () => tourChecks(read(), data.taken_names || []);
  const recheck = () => { $('#cks').innerHTML = checkList(checks()); };
  $('#cks').addEventListener('click', (e) => { if (!e.target.closest('#ckt')) return; ckOpen = !ckOpen; recheck(); $('#ckt').focus(); });
  recheck();
  if (t.retired && isMD()) $('#rsb').addEventListener('click', async () => {
    const b = $('#rsb'); b.disabled = true; b.textContent = 'Restoring';
    try { await call('POST', `/staff/design/${encodeURIComponent(code)}/restore`); await designEdit(code); $('#tm').innerHTML = notice('Restored as a draft. Check it and publish it when it is ready.', 'ok'); }
    catch (err) { $('#rsm').innerHTML = notice(err.message); b.disabled = false; b.textContent = 'Restore as a draft'; }
  });
  if (!md) return;
  const start = JSON.stringify(read());
  const dirty = () => JSON.stringify(read()) !== start;
  const mark = () => { const d = dirty(); $('#undo').disabled = !d; $('#dirty').textContent = d ? 'Changes not saved yet' : 'No unsaved changes'; };
  $('#tf').addEventListener('input', () => { recheck(); mark(); });
  $('#tf').addEventListener('change', () => { recheck(); mark(); });
  const renum = () => {
    const all = rows.querySelectorAll('[data-row]');
    all.forEach((li, i) => {
      li.querySelectorAll('input').forEach((inp) => { const k = inp.id.slice(0, 2); const old = inp.id; inp.id = k + i; const lab = li.querySelector(`label[for="${old}"]`); if (lab) lab.htmlFor = inp.id; const er = li.querySelector('#' + old + '-e'); if (er) er.id = inp.id + '-e'; });
      const d = li.querySelector('[data-del]'); if (d) d.setAttribute('aria-label', `Remove itinerary row ${i + 1}`);
      const u = li.querySelector('[data-up]'), w = li.querySelector('[data-down]');
      if (u) { u.setAttribute('aria-label', `Move stop ${i + 1} up`); u.disabled = i === 0; }
      if (w) { w.setAttribute('aria-label', `Move stop ${i + 1} down`); w.disabled = i === all.length - 1; }
    });
    recheck(); mark();
  };
  renum();
  rows.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const li = b.closest('li');
    if (b.matches('[data-del]')) { li.remove(); renum(); }
    else if (b.matches('[data-up]') && li.previousElementSibling) { li.parentNode.insertBefore(li, li.previousElementSibling); renum(); const u = li.querySelector('[data-up]'); (u.disabled ? li.querySelector('[data-down]') : u).focus(); }
    else if (b.matches('[data-down]') && li.nextElementSibling) { li.parentNode.insertBefore(li.nextElementSibling, li); renum(); const w = li.querySelector('[data-down]'); (w.disabled ? li.querySelector('[data-up]') : w).focus(); }
  });
  $('#addrow').addEventListener('click', () => { const n = rows.children.length; rows.insertAdjacentHTML('beforeend', itinRow({ day_label: `Day ${n + 1}`, title: '', detail: '' }, n, true)); renum(); $('#dt' + n).focus(); });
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
  // Not publishable yet: say how many things to fix and take the person to the list.
  const blocked = (lead) => { const m = fixMessage(checks(), lead); if (!m) return false; $('#tm').innerHTML = notice(m); $('#b6').scrollIntoView({ block: 'start' }); return true; };
  $('#tf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); $('#tm').innerHTML = '';
    const v = read(); if (!check(v)) return;
    if (t.published && blocked('This tour is in Explore, so it must stay complete. Before saving')) return;
    const btn = ev.submitter || $('#save'); const label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving';
    try {
      if (isNew) { const r = await call('POST', '/staff/design', v); location.hash = '#/design/' + r.tour.code; return; }
      await call('PUT', '/staff/design/' + encodeURIComponent(code), v); await designEdit(code); $('#tm').innerHTML = notice(t.published ? 'Saved. Explore shows the change now.' : 'Saved.', 'ok');
    } catch (err) { $('#tm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = label; }
  });
  $('#undo').addEventListener('click', async () => {
    if (isNew) { location.hash = '#/design'; return; }
    await reopen(designEdit)(code); if ($('#tm')) { $('#tm').innerHTML = notice('Changes discarded. The tour is as it was.', 'ok'); $('#save').focus(); }
  });
  const pub = $('#pub');
  if (pub) pub.addEventListener('click', async () => {
    const on = pub.dataset.on === 'true'; $('#tm').innerHTML = '';
    const v = read(); if (on && (!check(v) || blocked('Before publishing'))) return;
    const label = pub.textContent; pub.disabled = true; pub.textContent = on ? 'Publishing' : 'Unpublishing';
    try {
      if (on && dirty()) await call('PUT', '/staff/design/' + encodeURIComponent(code), v); // publish what is on screen
      await call('POST', `/staff/design/${encodeURIComponent(code)}/publish`, { published: on }); await designEdit(code);
      $('#tm').innerHTML = notice(on ? 'Published. Travellers can see this tour in Explore now.' : 'Unpublished. Travellers no longer see this tour; it is kept as a draft.', 'ok');
    } catch (err) { $('#tm').innerHTML = notice(err.message); pub.disabled = false; pub.textContent = label; }
  });
  // Retire (E1.5): confirm first, with how many booked travellers keep their trips.
  const retireIdle = () => { const r = $('#rtrow'); if (!r) return; r.innerHTML = '<button type="button" class="btn ghost" id="rtb">Retire tour</button>'; $('#rtb').addEventListener('click', retireAsk); };
  function retireAsk() {
    $('#rtrow').innerHTML = `<p class="note" role="alert">Retire ${esc(t.short_name)}? ${t.booked ? `${t.booked} ${t.booked === 1 ? 'traveller' : 'travellers'} already booked keep their trips.` : 'Nobody has booked it yet.'} Nobody new can book it.</p>
      <button type="button" class="btn danger" id="rty">Yes, retire it</button><button type="button" class="btn ghost" id="rtn">Keep it</button>`;
    $('#rty').focus();
    $('#rtn').addEventListener('click', () => { retireIdle(); $('#rtb').focus(); });
    $('#rty').addEventListener('click', async () => {
      const y = $('#rty'); y.disabled = true; y.textContent = 'Retiring';
      try { const r = await call('POST', `/staff/design/${encodeURIComponent(code)}/retire`); await designEdit(code); $('#estat').insertAdjacentHTML('afterend', notice(`${t.short_name} is retired and hidden from Explore. ${r.kept ? `${r.kept} booked ${r.kept === 1 ? 'traveller keeps' : 'travellers keep'} their trips.` : ''}`, 'ok')); }
      catch (err) { $('#rtm').innerHTML = notice(err.message); y.disabled = false; y.textContent = 'Yes, retire it'; }
    });
  }
  retireIdle();
}

// ---------- Health questions (health team only) ----------
// A list with search and views (Waiting, Answered, Moved from the queue), and a page per question (audit S-23).
const HVIEWS = [['waiting', 'Waiting'], ['answered', 'Answered'], ['moved', 'Moved from the queue']];
let hview = 'waiting';
const HEALTH_F = { id: 'hq', aria: 'Search health questions', label: 'Search questions', hint: 'Name, email or reference (HQ-...)', noun: ['question', 'questions'], keep: () => ({ view: hview === 'waiting' ? '' : hview }) };
const hLate = (q) => !q.answered_at && new Date(q.due_at) < new Date();
const hChip = (q) => q.answered_at ? '<span class="chip green">Answered</span>' : hLate(q) ? '<span class="chip red">Reply overdue</span>' : `<span class="chip">Reply by ${when(q.due_at)}</span>`;
async function healthQueue(ref, quiet = false) {
  if (!quiet) shell('health', '<h1>Health questions</h1><p class="loading">Loading</p>', 'Health questions');
  const { questions: all, moved = [] } = await call('GET', '/staff/health');
  if (ref) return healthOne(all, decodeURIComponent(ref).toUpperCase());
  const v = qsNow().get('view'); hview = HVIEWS.some((x) => x[0] === v) ? v : 'waiting';
  const st = filterState(HEALTH_F);
  const inView = (k) => k === 'moved' ? moved : all.filter((q) => (k === 'answered') === !!q.answered_at);
  const fits = (k, x) => k === 'moved' ? has(st.q, x.reference, x.contact_name, x.contact_email, x.asked_since) : has(st.q, x.reference, x.asker_name, x.asker_email, x.topic);
  if (!pane(`${pageHead('Health questions', 'Sensitive data: only the trained health team sees this page. Answer each question within the reply time set in Admin settings.')}
    <nav class="views" aria-label="Health questions">${HVIEWS.map(([k, l]) => `<a href="#/health" data-hv="${k}" ${k === hview ? 'aria-current="page"' : ''}>${l} <span class="count" data-hc="${k}"></span></a>`).join('')}</nav>
    ${filterBar(HEALTH_F, st)}
    <section class="card" aria-labelledby="hlh"><h2 id="hlh"></h2><div id="hq-list"></div></section>`)) return;
  const draw = wireFilters(HEALTH_F, st, () => {
    HVIEWS.forEach(([k]) => { const c = $(`[data-hc="${k}"]`); if (c) c.textContent = inView(k).filter((x) => fits(k, x)).length; });
    const rows = inView(hview).filter((x) => fits(hview, x));
    $('#hlh').innerHTML = hview === 'moved' ? '<span id="mvq">Moved from the service queue</span>' : HVIEWS.find((x) => x[0] === hview)[1];
    $('#hq-list').innerHTML = hview === 'moved' ? `<p class="small muted">Requests the office found to be about health, last 30 days. The guest was asked to send their question through the health form, where they give consent; answer it there. What they first wrote is below, for context only.</p>
      ${rows.length ? rows.map((m) => `<div class="card soft"><div class="row spread"><h3>${esc(m.reference)}: ${esc(m.contact_name)}</h3>${m.asked_since ? `<a class="chip green" href="#/health/${esc(m.asked_since)}">Sent ${esc(m.asked_since)}</a>` : '<span class="chip grey">No health question yet</span>'}</div>
        <p class="small muted">${esc(m.contact_email || m.contact_phone || '')}. Came in by ${esc(m.channel)}, ${when(m.created_at)}. Moved by ${esc(m.moved_by || 'the office')}, ${when(m.moved_to_health_at)}.</p>
        ${m.messages.map((u) => `<blockquote class="quote">${esc(u.text)}</blockquote>`).join('') || '<p class="muted small">The guest\'s words were logged by staff.</p>'}</div>`).join('') : st.q.trim() ? noMatch(HEALTH_F) : '<p class="muted">None.</p>'}`
      : rows.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Question</th><th scope="col">Guest</th><th scope="col">Asked</th><th scope="col">Status</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
        ${rows.map((q) => `<tr><td><b>${esc(q.reference)}</b><br><span class="small muted">${esc(q.topic || 'Question')}</span></td><td>${esc(q.asker_name)}<br><span class="small muted">${q.bookings ? 'Booked: ' + esc(q.bookings) : 'No confirmed booking yet'}</span></td>
          <td class="nowrap">${when(q.asked_at)}</td><td>${hChip(q)}</td><td class="acts"><a class="btn ${q.answered_at ? 'ghost' : ''} small" href="#/health/${esc(q.reference)}" aria-label="${q.answered_at ? 'Open' : 'Answer'} ${esc(q.reference)}, ${esc(q.asker_name)}">${q.answered_at ? 'Open' : 'Answer'}</a></td></tr>`).join('')}</tbody></table></div>`
      : st.q.trim() ? noMatch(HEALTH_F) : `<p class="muted">${hview === 'waiting' ? 'No questions waiting. New ones show here as they come in.' : 'None yet.'}</p>`;
    return [rows.length, inView(hview).length];
  });
  root.querySelectorAll('[data-hv]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); hview = a.dataset.hv;
    root.querySelectorAll('[data-hv]').forEach((x) => { if (x === a) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    draw();
  }));
  if (!quiet) pageTips('health');
  // New questions show up in the list by themselves.
  const hsig = (l) => JSON.stringify(l.map((x) => [x.reference, x.answered_at]));
  const here = location.hash, s0 = hsig(all), mark = $('#pane').firstElementChild;
  watch({ every: 10000, current: () => location.hash === here && document.body.contains(mark), check: async () => {
    const { questions: n } = await call('GET', '/staff/health');
    if (hsig(n) !== s0 && document.body.contains(mark)) await keepTyping(['#hq-q'], () => healthQueue(undefined, true));
  } });
}
function healthOne(all, ref) {
  const q = all.find((x) => x.reference === ref);
  if (!q) { pane(`<a class="back" href="#/health">‹ Health questions</a>${notice('No health question with that reference. It may have been deleted at the guest\'s request.')}`); return; }
  const nextWaiting = all.find((x) => !x.answered_at && x.reference !== ref);
  if (!pane(`<a class="back" href="#/health">‹ Health questions</a>
    <div class="row spread phead"><h1>${esc(q.reference)}: ${esc(q.topic || 'Question')}</h1>${hChip(q)}</div>
    <p class="muted">From ${esc(q.asker_name)}. Read it, answer it here, and the guest reads the answer in the app.</p>
    <div class="two start">
    <section class="card" id="q-${esc(q.reference)}" tabindex="-1" aria-labelledby="qh"><h2 id="qh">The question</h2>
      <blockquote class="quote">${esc(q.question)}</blockquote>
      ${q.answered_at ? `<div class="note ok"><b>Answer</b> <span class="small">by ${esc(q.answered_by || 'health team')}, ${when(q.answered_at)}</span><br>${esc(q.answer)}</div>`
        : `<form data-ref="${esc(q.reference)}" novalidate>${area({ id: `a-${esc(q.reference)}`, label: 'Your answer', rows: 6, hint: 'Plain words. The guest reads it in the app with their reference.' })}
         <div data-msg></div><div class="row"><button class="btn" type="submit">Send answer</button></div>
         ${q.reply_by !== 'App and email' ? `<p class="small muted">The guest asked for a ${esc(q.reply_by.toLowerCase())}. Record what you told them here as well.</p>` : ''}</form>`}
      ${q.answered_at && nextWaiting ? `<div class="row"><a class="btn ghost" href="#/health/${esc(nextWaiting.reference)}">Next waiting question: ${esc(nextWaiting.reference)}</a></div>` : ''}</section>
    <section class="card" aria-labelledby="qwh"><h2 id="qwh">Who asked</h2>
      ${kvList([['Name', esc(q.asker_name)], ['Email', esc(q.asker_email)], ['Phone', esc(q.phone || 'Not given')], ['Wants a reply by', esc(q.reply_by)], ['Booked', esc(q.bookings || 'No confirmed booking yet')], ['Asked', when(q.asked_at)], ['Reply due', q.answered_at ? 'Answered' : when(q.due_at)]])}</section></div>`)) return;
  const target = $('#q-' + q.reference); target.focus({ preventScroll: true });
  const f = root.querySelector('form[data-ref]');
  if (f) f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ta = f.querySelector('textarea'), a = ta.value.trim();
    setErr(ta.id, a.length >= 5 ? '' : 'Write an answer'); if (a.length < 5) { ta.focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
    try { await call('POST', `/staff/health/${f.dataset.ref}/answer`, { answer: a }); await healthQueue(f.dataset.ref); $('#q-' + f.dataset.ref)?.insertAdjacentHTML('afterbegin', notice('Answer sent. The guest reads it in the app.', 'ok')); }
    catch (err) { f.querySelector('[data-msg]').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send answer'; }
  });
}
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });

// ---------- Service queue (processes 5 and 6) ----------
const VIEWS = [['open', 'All open', (r) => r.status !== 'Closed'], ['new', 'New', (r) => r.needs_first_reply], ['reply', 'Needs a reply', (r) => r.status !== 'Closed' && r.waiting_on === 'Staff'],
  ['complaints', 'Complaints', (r) => r.status !== 'Closed' && r.type === 'Complaint'], ['trip', 'During a trip', (r) => r.status !== 'Closed' && r.during_trip],
  ['approval', 'With the manager', (r) => r.approval_status === 'Waiting'], ['mine', 'No owner yet', (r) => r.status !== 'Closed' && !r.owner], ['closed', 'Closed', (r) => r.status === 'Closed']];
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
// In a sentence, in words (audit N-20): "waiting 2 days", not "2 d.".
const agoLong = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)), [n, u] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.round(m / 60), 'hour'] : [Math.round(m / 1440), 'day']; return `${n} ${u}${n === 1 ? '' : 's'}`; };
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
// Whose turn it is, worded by the API in one place (audit S-03): "Guest replied" only when the guest wrote last.
const TURN_CL = { Closed: 'grey', 'With the manager': '', 'Waiting for the guest': 'green', Replied: 'green', New: 'red', 'Guest replied': '', 'Guide replied, still open': 'navy', 'Replied, still open': 'grey' };
const stateChip = (r) => r.moved_to_health_at ? '<span class="chip grey">Moved to the health team</span>'
  : r.overdue && r.status !== 'Closed' && r.approval_status !== 'Waiting' ? '<span class="chip red">Reply overdue</span>'
  : r.turn ? `<span class="chip ${TURN_CL[r.turn] ?? ''}">${esc(r.turn)}</span>`
  : r.status === 'Closed' ? '<span class="chip grey">Closed</span>' : r.approval_status === 'Waiting' ? '<span class="chip">With the manager</span>'
  : r.needs_first_reply ? '<span class="chip red">New</span>' : r.waiting_on === 'Guest' ? '<span class="chip green">Waiting for guest</span>' : '<span class="chip">Open</span>';
// With the trip guide: the time left for the guide, or, after the guide's "Send and keep open", when the office takes over.
const guideLine = (r) => r.owner_role !== 'Guide' || r.status === 'Closed' ? '' : r.turn === 'Guide replied, still open' && r.takes_over_at
  ? `Trip guide replied, still open. The office takes over at ${clock(r.takes_over_at)} unless it is solved.` : `Trip guide${r.guide_minutes_left != null ? `, ${r.guide_minutes_left} min left to answer` : ''}`;
const priChip = (p) => `<span class="chip ${['High', 'Urgent'].includes(p) ? 'red' : 'grey'}">${esc(p)}</span>`;
const TYPE_LABEL = { 'Trip Request': 'Question', 'Complaint': 'Complaint', 'Exception': 'Refund exception', 'Recovery': 'Recovery' };
const first = (n) => String(n || '').split(' ')[0];
const PRI_ORDER = { Urgent: 0, High: 1, Normal: 2, Low: 3 };
let qview = 'open';
async function queue(quiet = false) {
  if (!quiet) shell('queue', '<h1>Service queue</h1><p class="loading">Loading</p>', 'Service queue');
  const { requests: all, health, cover } = await call('GET', '/staff/queue');
  const me = S.get().staff;
  const views = health ? [...VIEWS.slice(0, 5), ['health', 'Health', null], ...VIEWS.slice(5)] : VIEWS;
  const v = qsNow().get('view'); qview = views.some((x) => x[0] === v) ? v : 'open';
  const uniq = (f) => [...new Set(all.map(f).filter(Boolean))].sort();
  const F = { id: 'q', aria: 'Search and filter requests', label: 'Search requests', hint: 'Reference, guest name, email, subject or booking', noun: ['request', 'requests'], keep: () => ({ view: qview === 'open' ? '' : qview }),
    selects: [{ k: 'pri', label: 'Priority', options: [['', 'Any priority'], ['Urgent', 'Urgent'], ['High', 'High'], ['Normal', 'Normal'], ['Low', 'Low']] },
      { k: 'type', label: 'Type', options: [['', 'Any type'], ...Object.entries(TYPE_LABEL)] },
      { k: 'ch', label: 'Channel', options: [['', 'Any channel'], ...uniq((r) => r.channel).map((c) => [c, c === 'App' ? 'In the app' : c])] },
      { k: 'owner', label: 'Owner', options: [['', 'Anyone'], ['me', 'Me'], ['none', 'No owner yet'], ['guide', 'A trip guide'], ...uniq((r) => r.owner_role !== 'Guide' && r.owner).filter((n) => n !== me.full_name).map((n) => ['p:' + n, n])] },
      { k: 'tour', label: 'Tour', options: [['', 'Any tour'], ['none', 'No booking linked'], ...uniq((r) => r.tour).map((t) => [t, t])] },
      { k: 'sort', label: 'Sort', options: [['', 'Oldest waiting first'], ['new', 'Newest first'], ['pri', 'Priority, then oldest']] }] };
  const st = filterState(F);
  const match = (r) => has(st.q, r.reference, r.contact_name, r.contact_email, r.subject, r.booking)
    && (!st.pri || r.priority === st.pri) && (!st.type || r.type === st.type) && (!st.ch || r.channel === st.ch)
    && (!st.owner || (st.owner === 'me' ? r.owner_id === me.id || r.owner === me.full_name : st.owner === 'none' ? !r.owner : st.owner === 'guide' ? r.owner_role === 'Guide' : r.owner === st.owner.slice(2)))
    && (!st.tour || (st.tour === 'none' ? !r.tour : r.tour === st.tour));
  const hmatch = (h) => has(st.q, h.reference, h.asker_name);
  const countOf = (k, f) => k === 'health' ? health.filter((h) => !h.answered_at && hmatch(h)).length : all.filter((r) => f(r) && match(r)).length;
  // "Log a call or message" sits in the top bar only (audit N-08: not twice on this page).
  if (!pane(`${pageHead('Service queue', 'Every guest request in one place, oldest waiting first. Open one to reply, change its status or pass it on.')}
  ${cover && cover.plans.length ? `<div class="note" id="coverq"><b>Extra cover planned this week (${day(cover.week)} to ${day(cover.to)}):</b>
    <ul class="ticks">${cover.plans.map((c) => `<li>${hh(c.from_hour)} to ${hh(c.to_hour)}, the busiest time for messages${c.note ? `. ${esc(first(c.created_by) || 'The managing director')} says: “${esc(c.note)}”` : ''}</li>`).join('')}</ul></div>` : ''}
  <nav class="views" aria-label="Views">${views.map(([k, l]) => `<a href="#/queue" data-v="${k}" ${k === qview ? 'aria-current="page"' : ''}>${l} <span class="count" data-c="${k}"></span></a>`).join('')}</nav>
  ${filterBar(F, st)}
  <section class="card" aria-labelledby="qh"><div class="row spread"><h2 id="qh"></h2><span class="small muted" id="qsub"></span></div>
    <div id="qm" tabindex="-1"></div><div id="q-list"></div></section>`)) return;
  const sorted = (rows) => qview === 'closed' ? [...rows].reverse() : st.sort === 'new' ? [...rows].sort((x, y) => new Date(y.created_at) - new Date(x.created_at))
    : st.sort === 'pri' ? [...rows].sort((x, y) => (PRI_ORDER[x.priority] - PRI_ORDER[y.priority]) || (new Date(x.last_update_at) - new Date(y.last_update_at))) : rows;
  const paintList = () => {
    views.forEach(([k, , f]) => { const c = root.querySelector(`[data-c="${k}"]`); if (c) c.textContent = countOf(k, f); });
    $('#qh').textContent = views.find((x) => x[0] === qview)[1];
    $('#qsub').textContent = qview === 'closed' ? 'Last 30 days, newest first' : st.sort === 'new' ? 'Newest first' : st.sort === 'pri' ? 'Priority, then oldest' : 'Oldest waiting first';
    root.querySelectorAll('.fbar select').forEach((x) => { x.disabled = qview === 'health'; });
    if (qview === 'health') {
      const rows = health.filter(hmatch);
      $('#q-list').innerHTML = rows.length ? `<p class="small muted">Only the trained health team sees these. The question itself is on the Health questions page.</p><div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Waiting</th><th scope="col">Request</th><th scope="col">Status</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
        ${rows.map((h) => `<tr><td><b>${esc(h.asker_name)}</b><br><span class="small muted">${esc(h.reference)}</span></td><td class="nowrap">${h.answered_at ? '' : ago(h.asked_at)}</td>
          <td>Health question, details hidden</td><td>${h.answered_at ? '<span class="chip green">Answered</span>' : new Date(h.due_at) < new Date() ? '<span class="chip red">Reply overdue</span>' : `<span class="chip">Reply by ${when(h.due_at)}</span>`}</td>
          <td class="acts"><a class="btn ghost small" href="#/health/${esc(h.reference)}" aria-label="Open health question ${esc(h.reference)}">Open</a></td></tr>`).join('')}</tbody></table></div>`
        : st.q.trim() ? noMatch(F, 'No health questions match that search.') : '<p class="muted">No health questions waiting.</p>';
      return [rows.length, health.length];
    }
    const inView = all.filter(VIEWS.find((x) => x[0] === qview)[2]), rows = inView.filter(match);
    $('#q-list').innerHTML = rows.length ? `<div class="table-wrap"><table class="qtable"><thead><tr><th scope="col">Guest</th><th scope="col">Waiting</th><th scope="col">Request</th><th scope="col">Priority</th><th scope="col">Type</th><th scope="col">Channel</th><th scope="col">Owner</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
    ${sorted(rows).map((r) => `<tr><td><b>${esc(r.contact_name)}</b><br><span class="small muted">${r.tour ? esc(r.tour) + ', ' + day(r.start_date) : 'No booking linked'}</span></td><td class="nowrap">${r.status === 'Closed' ? '' : ago(r.last_update_at)}</td>
      <td>${esc(r.subject)}<br>${stateChip(r)}</td><td>${r.priority === 'Normal' ? '<span class="muted small">Normal</span>' : priChip(r.priority)}</td><td>${esc(TYPE_LABEL[r.type] || r.type)}</td><td>${esc(r.channel === 'App' ? 'In the app' : r.channel)}</td><td>${esc(r.owner || '')}${r.owner_role === 'Guide' ? `<br><span class="small muted">${esc(guideLine(r))}</span>${r.status !== 'Closed' ? `<br><button type="button" class="btn ghost small" data-take="${esc(r.reference)}" data-guide="${esc(r.owner)}" aria-label="Take over ${esc(r.reference)} from ${esc(r.owner)}">Take over now</button>` : ''}` : r.owner ? '' : '<span class="muted small">No owner yet</span>'}</td>
      <td class="acts"><a class="btn ghost small" href="#/queue/${esc(r.reference)}" aria-label="Open ${esc(r.reference)}, ${esc(r.contact_name)}">Open</a></td></tr>`).join('')}</tbody></table></div>`
      : filtersOn(F, st) ? noMatch(F, st.q.trim() ? `No requests match “${st.q.trim()}” with these filters in this view.` : undefined) : `<p class="muted">${qview === 'closed' ? 'No requests were closed in the last 30 days.' : 'No requests here. New messages show here as they come in.'}</p>`;
    return [rows.length, inView.length];
  };
  const draw = wireFilters(F, st, paintList);
  // "Take over now": a request with the trip's guide comes to me straight away; the guide's app shows the office has it.
  $('#q-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-take]'); if (!b) return;
    const ref = b.dataset.take, guide = first(b.dataset.guide);
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Yes, take it from ${guide}`; return; }
    b.disabled = true; b.textContent = 'Taking over';
    try {
      await call('POST', `/staff/queue/${encodeURIComponent(ref)}/take-over`);
      const r = all.find((x) => x.reference === ref); if (r) Object.assign(r, { owner: me.full_name, owner_id: me.id, owner_role: me.role, guide_minutes_left: null });
      draw(); $('#qm').innerHTML = notice(`You now own ${ref}. ${guide} sees in the guide app that the office has it.`, 'ok'); $('#qm').focus?.();
    } catch (err) { if (err.cancelled) return; $('#qm').innerHTML = notice(err.message); b.disabled = false; b.textContent = 'Take over now'; delete b.dataset.sure; }
  });
  root.querySelectorAll('[data-v]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); qview = a.dataset.v;
    root.querySelectorAll('[data-v]').forEach((x) => { if (x === a) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    draw();
  }));
  if (!quiet) pageTips('queue');
  // New requests and replies show up in the list by themselves.
  const qsig = (l) => JSON.stringify(l.map((x) => [x.reference, x.status, x.last_update_at, x.waiting_on]));
  const here = location.hash, s0 = qsig(all), mark = $('#pane').firstElementChild;
  watch({ every: 10000, current: () => location.hash === here && document.body.contains(mark), check: async () => {
    const { requests: n } = await call('GET', '/staff/queue');
    if (qsig(n) !== s0 && document.body.contains(mark)) await keepTyping(['#q-q'], () => queue(true));
  } });
}

// ---------- Log a call or message (D-calllog): every call, WhatsApp or email becomes a request (audit S-19: one form) ----------
const telHref = (p) => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
const isPhone = (q) => q.replace(/\D/g, '').length >= 6 && !/[a-z@]/i.test(q);
const fromOf = (g) => [g.home_city, g.country].filter(Boolean).join(', ');
const LOG_CH = [['Phone', 'Phone call'], ['WhatsApp', 'WhatsApp'], ['Email', 'Email'], ['Website', 'Website form']];
async function calls() {
  shell('calls', '<h1>Log a call or message</h1><p class="loading">Loading</p>', 'Log a call or message');
  const { topics, staff } = await call('GET', '/staff/queue');
  const me = S.get().staff;
  if (!pane(`${pageHead('Log a call or message', 'Every call, WhatsApp or email becomes a request, so nothing a guest tells us gets lost. A logged call counts as our first reply.')}
  <div class="split">
  <form class="card" id="cf" novalidate aria-labelledby="ch"><h2 id="ch">Who got in touch</h2>
    <div class="field"><label for="cc">How they contacted us</label><select id="cc">${LOG_CH.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
    ${field({ id: 'cq', label: 'Phone number, email or booking reference', type: 'search', hint: 'We look up the guest as you type.', attrs: 'autocomplete="off" maxlength="80"' })}
    <div id="cguest"></div>
    <fieldset id="cnew" hidden><legend>Not a guest yet</legend><p class="small muted">Name, and a phone number or an email, so we can reach them again.</p>
      <div class="two">${field({ id: 'cn', label: 'Their name', attrs: 'autocomplete="off"' })}${field({ id: 'cp', label: 'Phone number', type: 'tel', attrs: 'autocomplete="off"' })}${field({ id: 'ce', label: 'Email (optional)', type: 'email', attrs: 'autocomplete="off"' })}</div></fieldset>
    <div class="two"><div class="field"><label for="ct">What is it about?</label><select id="ct" aria-describedby="ct-h">${topics.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <span class="hint" id="ct-h">Health questions go to the trained health team only: ask the guest to send theirs from Health questions in the AUC Tours app.</span></div>
      <div class="field"><label for="cpri">Priority</label><select id="cpri" aria-describedby="cpri-h"><option>Low</option><option selected>Normal</option><option>High</option><option>Urgent</option></select><span class="hint" id="cpri-h">Complaints are always high.</span></div></div>
    <div class="field"><label for="cm" id="cml">What did they say?</label><textarea id="cm" rows="4"></textarea><span class="err" id="cm-e" hidden></span></div>
    <fieldset><legend>Outcome</legend>
      <label class="check"><input type="radio" name="co" value="Answered" checked> <span id="co1">Answered on the call, close it</span></label>
      <label class="check"><input type="radio" name="co" value="Follow up"> <span><span id="co2">Needs a follow-up</span> <span class="small muted">(stays with you)</span></span></label>
      <label class="check"><input type="radio" name="co" value="Pass on"> Pass on to someone</label>
      <div class="field" id="cpw" hidden><label for="cpt">Pass it to</label><select id="cpt"><option value="">Choose a person</option>${staff.filter((x) => x.id !== me.id).map((x) => `<option value="${x.id}">${esc(x.full_name)}, ${esc(x.role.toLowerCase())}</option>`).join('')}</select><span class="err" id="cpt-e" hidden></span></div>
    </fieldset>
    <div id="cmsg"></div>
    <div class="row"><button class="btn" type="submit" data-next="open">Save request</button><button class="btn ghost" type="submit" data-next="another">Save and log another</button></div></form>
  <section class="card" aria-labelledby="cdh" id="cdet"><h2 id="cdh">Their details</h2><div id="cd" aria-live="polite"><p class="muted">Their bookings and earlier contacts show here once the number, email or booking is found.</p></div></section>
  </div>`)) return;
  const syncCh = () => { const ph = $('#cc').value === 'Phone'; $('#co1').textContent = ph ? 'Answered on the call, close it' : 'Already answered, close it'; $('#co2').textContent = ph ? 'Needs a follow-up' : 'Needs a reply or a follow-up'; $('#cml').textContent = ph ? 'What did they say?' : 'What did they write?'; };
  $('#cc').addEventListener('change', syncCh);
  let found = { guests: [], callers: [], searched: false }, pick = null, seq = 0, timer = null, cpTouched = false;
  const guestCard = (g) => `<div class="stack">
      <div class="row spread"><h3>${esc(g.full_name)}</h3>${g.returning ? '<span class="chip green">Returning guest</span>' : ''}</div>
      <dl class="kv">${[['From', esc(fromOf(g) || 'Not given')], ['Phone', g.phone ? `<a href="${telHref(g.phone)}">${esc(g.phone)}</a>` : 'Not given'], ['Email', esc(g.email)], ['Trips with us', g.trips]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <h3>Bookings</h3>${g.bookings.length ? `<ul class="ticks">${g.bookings.map((b) => `<li><b>${esc(b.reference)}</b> ${esc(b.tour)}, ${day(b.start_date)}${b.guide ? ', guide ' + esc(b.guide) : ''} <span class="small muted">${esc(b.status)}${b.trip_status === 'Cancelled' ? ', trip cancelled' : ''}</span></li>`).join('')}</ul>` : '<p class="muted">No bookings yet.</p>'}
      <h3>Earlier contacts</h3>${g.earlier.length ? `<ul class="ticks">${g.earlier.map((o) => `<li><a href="#/queue/${esc(o.reference)}">${esc(o.reference)}</a> ${esc(o.subject)} <span class="small muted">${esc(o.channel)}, ${when(o.created_at)}, ${esc(o.status.toLowerCase())}</span></li>`).join('')}</ul>` : '<p class="muted">None before this call.</p>'}</div>`;
  const paint = () => {
    const q = $('#cq').value.trim();
    const g = found.guests.find((x) => x.id === pick) || null;
    $('#cnew').hidden = !!g || (!found.searched && !$('#cn').value.trim());
    if (!g && isPhone(q) && !cpTouched) $('#cp').value = q;
    // Guest picker and booking choice go in the form; the profile goes in the side card.
    $('#cguest').innerHTML = found.guests.length ? `<fieldset><legend>${found.guests.length > 1 ? 'Which guest is calling?' : 'Guest found'}</legend>
        ${found.guests.map((x) => `<label class="check"><input type="radio" name="cg" value="${x.id}" ${x.id === pick ? 'checked' : ''}> <span>${esc(x.full_name)} <span class="small muted">${esc(x.email)}</span></span></label>`).join('')}
        <label class="check"><input type="radio" name="cg" value="" ${pick ? '' : 'checked'}> Someone else on this number</label></fieldset>
      ${g ? `<div class="field"><label for="cb">Booking this call is about</label><select id="cb"><option value="">No particular booking</option>${g.bookings.filter((b) => b.status === 'Confirmed').map((b, i) => `<option value="${esc(b.reference)}" ${i === 0 ? 'selected' : ''}>${esc(b.reference)}, ${esc(b.tour)}, ${day(b.start_date)}</option>`).join('')}</select></div>` : ''}` : '';
    root.querySelectorAll('[name=cg]').forEach((r) => r.addEventListener('change', () => { pick = r.value || null; paint(); }));
    const callers = found.callers.length ? `<h3>Earlier calls from this number</h3><ul class="ticks">${found.callers.map((c) => c.earlier.map((o) => `<li>${esc(c.name)}: <a href="#/queue/${esc(o.reference)}">${esc(o.reference)}</a> ${esc(o.subject)} <span class="small muted">${when(o.created_at)}</span></li>`).join('')).join('')}</ul>` : '';
    $('#cd').innerHTML = g ? guestCard(g) + callers
      : found.searched ? `<p class="note">${found.guests.length ? 'Pick the guest who is calling, or log it as someone else.' : /^AT-?\d/i.test(q) ? 'No booking with that reference. Check it with the caller, or log the call under their name and number.' : 'No guest with this number or email. Fill in their name below: the request is saved under the number.'}</p>${callers}`
      : '<p class="muted">Their bookings and earlier contacts show here once the number or booking is found.</p>';
  };
  const lookup = async () => {
    const q = $('#cq').value.trim(), n = ++seq;
    if (q.length < 4) { found = { guests: [], callers: [], searched: false }; pick = null; paint(); return; }
    try {
      const r = await call('GET', '/staff/lookup?q=' + encodeURIComponent(q));
      if (n !== seq) return; // an older answer arriving after a newer one
      found = r; pick = r.guests.length === 1 ? r.guests[0].id : r.guests.some((x) => x.id === pick) ? pick : null; paint();
    } catch (err) { if (!err.cancelled && n === seq) $('#cd').innerHTML = notice(err.message); }
  };
  $('#cq').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(lookup, 300); });
  $('#cp').addEventListener('input', () => { cpTouched = true; });
  root.querySelectorAll('[name=co]').forEach((r) => r.addEventListener('change', () => { $('#cpw').hidden = r.value !== 'Pass on' || !r.checked; if (!$('#cpw').hidden) $('#cpt').focus(); }));
  paint(); $('#cq').focus();
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#cmsg').innerHTML = '';
    const q = $('#cq').value.trim(), g = found.guests.find((x) => x.id === pick) || null, outcome = root.querySelector('[name=co]:checked').value;
    const v = { channel: $('#cc').value, priority: $('#cpri').value, topic: $('#ct').value, message: $('#cm').value.trim(), outcome, pass_to: outcome === 'Pass on' ? $('#cpt').value : undefined };
    if (g) Object.assign(v, { tourist_id: g.id, booking_reference: ($('#cb') || {}).value || undefined, phone: isPhone(q) ? q : undefined });
    else Object.assign(v, { name: $('#cn').value.trim(), phone: $('#cp').value.trim() || undefined, email: $('#ce').value.trim() || undefined });
    if (!g) $('#cnew').hidden = false;
    const errs = { cm: v.message.length >= 5 ? '' : 'Write what the guest said', cpt: outcome !== 'Pass on' || v.pass_to ? '' : 'Choose who to pass it to' };
    if (!g) Object.assign(errs, { cn: v.name.length >= 2 ? '' : 'Enter their name', cp: v.phone && v.phone.replace(/\D/g, '').length < 6 ? 'Enter the full phone number' : !v.phone && !v.email ? 'Enter a phone number or an email' : '', ce: v.email && !validEmail(v.email) ? 'Enter a valid email' : '' });
    Object.entries(errs).forEach(([k, m]) => setErr(k, m)); const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    const btn = e.submitter; const label = btn.textContent; root.querySelectorAll('#cf button[type=submit]').forEach((b) => { b.disabled = true; }); btn.textContent = 'Saving';
    try {
      const r = await call('POST', '/staff/calls', v);
      if (btn.dataset.next === 'open') { location.hash = '#/queue/' + r.reference; return; }
      $('#cf').reset(); found = { guests: [], callers: [], searched: false }; pick = null; cpTouched = false; $('#cpw').hidden = true; paint(); syncCh();
      $('#cmsg').innerHTML = `<p class="note ok" role="status">Saved as <a href="#/queue/${esc(r.reference)}">${esc(r.reference)}</a>${r.outcome === 'Answered' ? ' and closed' : ''}. Ready for the next one.</p>`;
      $('#cq').focus(); refreshBadges();
    } catch (err) { $('#cmsg').innerHTML = notice(err.message); }
    root.querySelectorAll('#cf button[type=submit]').forEach((b) => { b.disabled = false; }); btn.textContent = label;
  });
}


// ---------- Request detail (D-ticket) and recovery case (D-recovery) ----------
// The Open option reads the same as the state chip (audit N-04): "Guide replied, still open", "With the manager"...
const openLabel = (r) => !r.first_response_at ? 'New, not answered yet' : r.status !== 'Closed' && r.waiting_on === 'Staff' && r.turn && r.turn !== 'New' ? r.turn : 'Needs our reply';
// Whose turn it is now, in words, above the Status select.
const nowWith = (r, fn) => r.moved_to_health_at ? 'the health team' : r.status === 'Closed' ? 'nobody, it is closed' : r.approval_status === 'Waiting' ? 'the managing director, in Approvals'
  : r.waiting_on === 'Guest' ? fn : r.owner_role === 'Guide' ? (r.turn === 'Guide replied, still open' ? 'the trip guide, who replied and kept it open' : 'the trip guide') : r.waiting_on === 'Nobody' ? 'nobody, replied' : 'the office';
const STATUS_OPTS = (r) => [['Open', openLabel(r)], ['Replied', 'Replied'], ['Waiting', `Waiting for ${first(r.contact_name)}`], ['Closed', 'Solved, closed']];
const statusOf = (r) => r.status === 'Closed' ? 'Closed' : r.waiting_on === 'Guest' ? 'Waiting' : r.waiting_on === 'Nobody' ? 'Replied' : 'Open';
const kvList = (rows) => `<dl class="kv">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const callBtn = (r, g, k) => { const ph = (g && g.phone) || r.contact_phone; const n = first(r.contact_name);
  return ph ? `<a class="btn ghost" href="${telHref(ph)}" aria-label="Call ${esc(n)} on ${esc(ph)}">Call ${esc(n)}</a>` : `<button class="btn ghost" type="button" disabled aria-describedby="nocall${k}">Call ${esc(n)}</button><span class="small muted" id="nocall${k}">No phone number on file.</span><button class="btn ghost" type="button" data-write>Write to ${esc(n)} instead</button>`; };
async function request(ref, quiet = false) {
  if (!quiet) shell('queue', `<a class="back" href="#/queue">‹ Service queue</a><p class="loading">Loading</p>`, ref);
  const { request: r } = await call('GET', `/staff/queue/${encodeURIComponent(ref)}`);
  const { staff } = await call('GET', '/staff/queue');
  const me = S.get().staff;
  const closed = r.status === 'Closed', g = r.guest, sv = r.survey, fn = first(r.contact_name);
  const waitingMD = r.approval_status === 'Waiting', moved = !!r.moved_to_health_at;
  // Moved to the health team: the text is hidden from everyone but the trained health team (BR8).
  const bodyOf = (u) => !u.hidden ? `<p>${esc(u.body)}</p>` : u.health_text != null
    ? `<p><span class="chip">Health team only</span> ${esc(u.health_text)}</p>` : `<p class="muted"><i>${esc(u.body)}</i></p>`;
  const chips = `<div class="chips">${priChip(r.priority)}<span class="chip">${esc(TYPE_LABEL[r.type] || r.type)}</span>${r.from_survey ? '<span class="chip grey">Opened by the survey</span>' : ''}${r.during_trip ? '<span class="chip navy">During trip</span>' : ''}${r.owner_role === 'Guide' ? '<span class="chip">With guide</span>' : ''}${stateChip(r)}</div>`;
  const movedNote = moved ? `<p class="note" role="status" id="movedn" tabindex="-1"><b>Moved to the health team</b>${r.moved_to_health_by ? ' by ' + esc(r.moved_to_health_by) : ''}, ${when(r.moved_to_health_at)}. ${me.health_access ? 'You are on the health team, so you can read the messages below. ' : 'The messages are hidden here: only the trained health team can read them. '}${esc(fn)} was asked to use the health form. This request stays closed.</p>` : '';
  const thread = `${movedNote}<section class="card" aria-labelledby="th"><h2 id="th">Conversation</h2>
    <ul class="msgs">${r.updates.map((u) => `<li class="${u.internal ? 'internal' : ''}"><div class="row spread"><b>${u.from_guest ? esc(r.contact_name) : u.automatic ? 'AUC Tours, automatic reply' : esc(u.staff || 'AUC Tours')}${u.internal ? ' <span class="chip grey">Internal note</span>' : ''}</b><span class="small muted">${when(u.created_at)}</span></div>${bodyOf(u)}${u.link ? `<p class="small muted">With a button for ${esc(fn)}: Ask the health team (the health form, name and email filled in).</p>` : ''}</li>`).join('')}</ul>
    <form id="rf" novalidate>
      <div class="field"><label for="rm" id="rml">${closed ? 'Internal note' : 'Message to ' + esc(fn)}</label><textarea id="rm" rows="4" aria-describedby="rm-h"></textarea><span class="hint" id="rm-h">${closed ? 'Only staff see notes.' : 'Templates have [brackets]: replace them before you send.'}</span><span class="err" id="rm-e" hidden></span></div>
      ${closed || !r.templates.length ? '' : `<div class="row" role="group" aria-label="Templates"><span class="small muted">Start from a template:</span>${r.templates.map((t) => `<button type="button" class="btn ghost small" data-tpl="${esc(t.body)}">${esc(capFirst(t.name.replace(/^Reply:\s*/, '')))}</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="ri"> Internal note, not sent to the guest</label>`}
      <div id="rmm"></div><div class="row"><button class="btn" type="submit" data-wait="0" id="rs1">${closed ? 'Add note' : 'Send'}</button>${closed ? '' : `<button class="btn ghost" type="submit" data-wait="1" id="rs2">Send and wait for ${esc(fn)}</button>`}</div>
      ${closed ? '' : `<p class="small muted" id="rsh">Send keeps it with us. Send and wait hands the turn to ${esc(fn)}: it closes by itself after the auto-close period if they do not answer.</p>`}</form></section>`;
  const guestCard = `<section class="card" aria-labelledby="gh"><div class="row spread"><h2 id="gh">${esc(r.contact_name)}</h2>${g && g.returning ? '<span class="chip green">Returning guest</span>' : ''}</div>
    ${g ? kvList([...(fromOf(g) ? [['From', esc(fromOf(g))]] : []), ['Email', esc(g.email)], ['Phone', g.phone ? `<a href="${telHref(g.phone)}">${esc(g.phone)}</a>` : 'Not given'], ['Trips with us', g.trips], ['Guest since', day(String(g.guest_since || g.created_at).slice(0, 10))]])
      : `<p class="small muted">Not a guest yet: no account or booking under these details.</p>${kvList([['Email', esc(r.contact_email || 'Not given')], ['Phone', r.contact_phone ? `<a href="${telHref(r.contact_phone)}">${esc(r.contact_phone)}</a>` : 'Not given']])}`}
    ${sv ? kvList([['Score', sv.score + ' of 5'], ['Public review', sv.review ? `${sv.review.rating} of 5, ${day(String(sv.review.posted_at).slice(0, 10))}` : 'None'], ['Owner', esc(r.owner || 'Nobody yet')]]) : ''}
    ${g && g.bookings.length ? `<h3>Trips</h3><ul class="ticks">${g.bookings.map((b) => `<li>${esc(b.tour)}, ${day(b.start_date)} <span class="small muted">${esc(b.reference)}, ${esc(b.status.toLowerCase())}</span></li>`).join('')}</ul>` : ''}
    <h3>Earlier requests</h3>${r.other_requests.length ? `<ul class="ticks">${r.other_requests.map((o) => `<li><a href="#/queue/${esc(o.reference)}">${esc(o.reference)}</a> ${esc(o.subject)} <span class="small muted">${esc(o.status)}, ${when(o.created_at)}</span></li>`).join('')}</ul>` : '<p class="muted">None before this one.</p>'}
    ${sv ? '<p class="small muted">Public reviews are answered from Reviews.</p>' : ''}</section>`;
  const opts = STATUS_OPTS(r);
  const handling = `<form class="card" id="hf" novalidate aria-labelledby="hh"><h2 id="hh">Handling</h2>
    <div class="field"><label for="ho">Owner</label><select id="ho"><option value="">Nobody yet</option>${staff.map((x) => `<option value="${x.id}" ${x.id === r.owner_id ? 'selected' : ''}>${esc(x.full_name)}${x.id === me.id ? ' (me)' : ''}</option>`).join('')}
      ${r.guide_option ? `<option value="${r.guide_option.id}" ${r.guide_option.id === r.owner_id ? 'selected' : ''}>${esc(r.guide_option.full_name)} (trip guide)</option>` : r.owner_role === 'Guide' ? `<option value="${r.owner_id}" selected>${esc(r.owner)} (guide)</option>` : ''}</select>
      ${r.guide_option ? `<span class="hint">${r.owner_role === 'Guide' && r.status !== 'Closed' ? esc(guideLine(r)) + ' ' : ''}The trip guide answers in the guide app. If the guide does not answer in time, it comes back to the office by itself.</span>` : ''}</div>
    <p class="small" id="hnow"><b>Now with:</b> ${esc(nowWith(r, fn))}</p>
    <div class="field"><label for="hs">Status</label><select id="hs" aria-describedby="hs-h" ${moved ? 'disabled' : ''}>${opts.map(([v, l]) => `<option value="${v}" ${v === statusOf(r) ? 'selected' : ''} ${(v === 'Replied' || v === 'Waiting') && !r.first_response_at ? 'disabled' : ''} ${v === 'Closed' && waitingMD ? 'disabled' : ''}>${esc(l)}</option>`).join('')}</select>
      <span class="hint" id="hs-h">${moved ? 'Closed when it moved to the health team. It cannot be reopened.' : closed ? 'Closed ' + when(r.closed_at) + '.' : waitingMD ? 'Waiting for the managing director in Approvals: it can close once that is decided.' : !r.first_response_at ? 'Replied and Waiting open up after the first reply.' : `Closes when ${esc(fn)} confirms it is solved, or by itself after the auto-close period with no reply.`}</span></div>
    <div class="field"><label for="hp">Priority</label><select id="hp">${['Low', 'Normal', 'High', 'Urgent'].map((x) => `<option ${x === r.priority ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <div id="hm"></div><div class="row"><button class="btn ghost" type="submit">Save handling</button>${moved ? '' : closed ? '<button class="btn ghost" type="button" id="reopen">Reopen</button>' : waitingMD ? '' : '<button class="btn ghost" type="button" id="close">Close as solved</button>'}</div></form>`;
  const linkCard = r.booking ? '' : `<form class="more-f" id="bf" novalidate aria-labelledby="bh" hidden><h3 id="bh">Link to a booking</h3><p class="small muted">When the guest gives their booking reference later. It should be ${esc(fn)}'s own booking.</p>
    ${field({ id: 'bref', label: 'Booking reference', hint: 'Looks like AT-4201', attrs: 'autocapitalize="characters" autocomplete="off" class="narrow"' })}
    <div id="bconf"></div><div id="bm"></div><div class="row"><button class="btn ghost" type="submit">Link booking</button></div></form>`;
  const askOpen = r.type === 'Complaint';
  const askCard = closed || waitingMD || sv ? '' : r.refund_paid ? `<div class="more-f" id="ef" hidden><h3 id="eh">Ask the manager</h3><p class="small muted">The managing director approved ${r.approval_amount ? egp(r.approval_amount) : 'this'} and the refund was paid, so it cannot go back to Approvals. Log anything more as a new request.</p></div>` : `<form class="more-f" id="ef" novalidate aria-labelledby="eh" ${askOpen ? '' : 'hidden'}><h3 id="eh">Ask the manager</h3><p class="small muted">A refund outside the terms or a remedy for the guest needs the managing director's approval. It goes to Approvals and comes back here with the decision.</p>
    <div class="field"><label for="ek">What for</label><select id="ek"><option value="Exception">Refund outside the terms</option><option value="Recovery">A remedy (free transfer, upgrade, voucher)</option></select></div>
    ${field({ id: 'ep', label: 'Proposal', hint: 'One line, as it will read in Approvals' })}
    <div id="eaw">${field({ id: 'ea', label: 'Refund amount (EGP)', hint: 'Paid on top of any refund the guest already had, never more than they paid', attrs: 'inputmode="decimal" class="narrow"' })}</div>
    <div class="field"><label for="er">Why</label><textarea id="er" rows="2"></textarea><span class="err" id="er-e" hidden></span></div>
    <div id="em"></div><div class="row"><button class="btn ghost" type="submit">Send to Approvals</button></div></form>`;
  // UC10 3a: a request about the guest's health goes to the health team. Confirmed inside the page, never with a browser dialog.
  const moveCard = moved || waitingMD ? '' : `<div class="more-f" id="mvc" hidden aria-labelledby="mvh"><h3 id="mvh">About ${esc(fn)}'s health?</h3>
    <p class="small muted">Health questions are for the trained health team only. Moving this request hides its messages from the queue, asks ${esc(fn)} to send the question through the private health form (where they agree to us keeping it), and closes the request.</p>
    <div><div class="note"><b>Move ${esc(r.reference)} to the health team?</b><ul class="ticks small"><li>Every message in it is hidden here and kept encrypted for the health team.</li>
      <li>${esc(fn)} gets a message in the app with a link to the health form, their name and email filled in.</li><li>The request closes and cannot be reopened.</li></ul></div>
      <div id="mvm"></div><div class="row"><button type="button" class="btn" id="mvy">Yes, move it</button><button type="button" class="btn ghost" id="mvn">Cancel</button></div></div></div>`;
  // More actions (audit S-04): one reply composer and the handling stay open; the rarer actions open one at a time from here.
  const moreBtns = [linkCard && ['bf', 'Link to a booking'], askCard && ['ef', 'Ask the manager'], moveCard && ['mvc', 'Move to the health team']].filter(Boolean);
  const moreCard = moreBtns.length ? `<section class="card" aria-labelledby="mah"><h2 id="mah">More actions</h2>
    <div class="row more-b">${moreBtns.map(([k, l]) => `<button type="button" class="btn ghost small" ${k === 'mvc' ? 'id="mvb"' : ''} data-more="${k}" aria-expanded="${k === 'ef' && askOpen && askCard.startsWith('<form')}" aria-controls="${k}">${l}</button>`).join('')}</div>
    ${linkCard}${askCard}${moveCard}</section>` : '';
  // Recovery: why it happened, and the remedy choices. Money and add-ons go through Approvals like any other escalation.
  const recovery = sv ? `<section class="card" aria-labelledby="sth"><h2 id="sth">What ${esc(fn)} told us</h2>
      ${sv.comments ? `<blockquote class="quote">${esc(sv.comments)}</blockquote>` : '<p class="muted">No comment with the score.</p>'}
      <p class="small muted">Survey, ${when(sv.created_at)}.${sv.review ? ` Also posted ${sv.review.rating} of 5 on the tour page on ${day(String(sv.review.posted_at).slice(0, 10))}${sv.review.replied_at ? ', answered' : ', not answered yet'}. <a href="#/reviews">Open Reviews</a>` : ' No public review.'}</p></section>
    <section class="card" aria-labelledby="whh"><h2 id="whh">Why it happened</h2>
      ${sv.guest_notes || sv.problems.length ? `<ul class="ticks">${sv.guest_notes ? `<li>Their booking note said “${esc(sv.guest_notes)}”.</li>` : ''}${sv.problems.map((p) => `<li>${esc(p.reported_by || 'The guide')} reported on the trip: “${esc(p.description)}”${p.resolution ? `. Solved: ${esc(p.resolution)}` : ''}</li>`).join('')}</ul>`
        : '<p class="muted">No booking note and no problems reported by the guide on this trip. Ask the guest and the guide, and write what you find as an internal note.</p>'}</section>` : '';
  const remedy = !sv ? '' : waitingMD ? `<section class="card" aria-labelledby="mrh"><h2 id="mrh">Make it right</h2><p>With the managing director in Approvals: ${esc(r.subject)}${r.approval_amount ? ', ' + egp(r.approval_amount) : ''}.</p><div class="row">${callBtn(r, g, 'm')}</div></section>`
    : closed ? '' : `<form class="card" id="mf" novalidate aria-labelledby="mrh"><h2 id="mrh">Make it right</h2>
      <fieldset><legend class="sr">Remedy</legend>
        <label class="check"><input type="radio" name="rem" value="apology" checked> <span>An apology only <span class="small muted">(write it in the conversation)</span></span></label>
        <label class="check"><input type="radio" name="rem" value="call"> <span>Call ${esc(fn)} <span class="small muted">(say sorry and listen)</span></span></label>
        <label class="check"><input type="radio" name="rem" value="refund"> <span>Partial refund <span class="small muted">(needs the managing director's approval)</span></span></label>
        <div id="mraw" hidden>${field({ id: 'mra', label: 'Refund amount (EGP)', hint: 'Paid to the guest\'s card once the managing director approves it', attrs: 'inputmode="decimal" class="narrow"' })}</div>
        <label class="check"><input type="radio" name="rem" value="addon"> <span>A free add-on on the next trip <span class="small muted">(needs the managing director's approval)</span></span></label>
        <div id="mrdw" hidden>${field({ id: 'mrd', label: 'What add-on', hint: 'For example: a free airport transfer, or a room upgrade' })}</div></fieldset>
      <div class="field" id="mrww" hidden><label for="mrw">Why the manager should approve it</label><textarea id="mrw" rows="2"></textarea><span class="err" id="mrw-e" hidden></span></div>
      <div id="mrm"></div><div class="row"><button class="btn" type="submit" id="mrb">Save to the case</button>${callBtn(r, g, 'm')}</div></form>`;
  const head = sv ? `<a class="back" href="#/queue">‹ Service queue</a>${chips}
    <h1>Survey score ${sv.score} of 5: ${esc(r.contact_name)}</h1>
    <p class="muted">${esc(sv.tour)}, ${day(sv.start_date)} to ${day(sv.end_date)}${sv.guide ? ', guide ' + esc(sv.guide) : ''}. Booking ${esc(sv.booking)}, request ${esc(r.reference)}.</p>`
    : `<a class="back" href="#/queue">‹ Service queue</a>${chips}
    <h1>${esc(r.reference)}: ${esc(r.subject)}</h1>
    <p class="muted">Read the conversation, reply to ${esc(fn)} and keep the status up to date. Everything here stays on the guest's record.</p>
    <div class="facts"><div class="fact"><span>Guest</span><b>${esc(r.contact_name)}</b><span class="small muted">${esc(r.contact_email || r.contact_phone || '')}</span></div>
    <div class="fact"><span>Booking</span><b>${r.booking ? esc(r.booking) : 'None linked'}</b>${r.tour ? `<span class="small muted">${esc(r.tour)}, ${day(r.start_date)}${r.during_trip ? `, day ${r.trip_day} of ${r.trip_days}, running now` : ''}</span>` : ''}</div>
    ${r.booking ? `<div class="fact"><span>Pick-up and travellers</span><b>${esc(r.pickup_location || 'Pick-up not given yet')}</b><span class="small muted">${r.num_travellers} ${r.num_travellers === 1 ? 'traveller' : 'travellers'}${r.trip_guide ? ', guide ' + esc(r.trip_guide) : ', no guide yet'}</span></div>` : ''}
    <div class="fact"><span>Came in by</span><b>${esc(r.channel)}</b><span class="small muted">${when(r.created_at)}${r.call_outcome ? ', ' + esc(r.call_outcome.toLowerCase()) : ''}</span></div>
    <div class="fact"><span>First reply</span><b>${r.first_response_at ? agoBetween(r.created_at, r.first_response_at) === '0 min' ? 'Right away' : 'After ' + agoBetween(r.created_at, r.first_response_at) : r.overdue ? 'Overdue' : 'Due ' + when(r.reply_due_at)}</b></div></div>`;
  if (!pane(`${head}
  <div class="two start ticket">
  <div class="stack">${recovery}${thread}${remedy}</div>
  <div class="stack">${guestCard}${handling}${moreCard}</div></div>`)) return;
  // More actions: each button opens its own part, one at a time.
  root.querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    root.querySelectorAll('[data-more]').forEach((x) => { const on = x === b && open; x.setAttribute('aria-expanded', String(on)); const el = document.getElementById(x.dataset.more); if (el) el.hidden = !on; });
    if (open) (document.getElementById(b.dataset.more).querySelector('input, select, textarea, #mvy') || b).focus();
  }));
  const mvb = $('#mvb');
  if (mvb) {
    $('#mvn').addEventListener('click', () => { $('#mvc').hidden = true; mvb.setAttribute('aria-expanded', 'false'); mvb.focus(); });
    $('#mvy').addEventListener('click', async () => {
      const y = $('#mvy'); y.disabled = true; y.textContent = 'Moving';
      try { await call('POST', `/staff/queue/${r.reference}/move-to-health`); await request(ref); $('#movedn')?.focus?.(); $('#hm').innerHTML = notice(`Moved to the health team. ${fn} has a message with the health form.`, 'ok'); }
      catch (err) { $('#mvm').innerHTML = notice(err.message); y.disabled = false; y.textContent = 'Yes, move it'; }
    });
  }
  // Reply: templates, internal note, Send vs Send and wait, and the [brackets] check.
  root.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', () => { $('#rm').value = b.dataset.tpl; $('#rm').focus(); const i = $('#rm').value.indexOf('['); if (i >= 0) $('#rm').setSelectionRange(i, $('#rm').value.indexOf(']', i) + 1); }));
  const ri = $('#ri');
  if (ri) ri.addEventListener('change', () => { $('#rml').textContent = ri.checked ? 'Note for staff only' : 'Message to ' + fn; $('#rs1').textContent = ri.checked ? 'Save note' : 'Send'; $('#rs2').hidden = ri.checked; $('#rsh').hidden = ri.checked; });
  // No phone number: "Write to ... instead" goes to the reply box (audit N-19).
  $('#pane').querySelectorAll('[data-write]').forEach((b) => b.addEventListener('click', () => { const m = $('#rm'); if (m) { m.scrollIntoView({ block: 'center' }); m.focus(); } }));
  $('#rf').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('#rm').value.trim(); const internal = closed || (ri && ri.checked);
    const err = m.length < 2 ? 'Write the message' : !internal && /\[[^\]]*\]/.test(m) ? 'Replace the [brackets] first' : '';
    setErr('rm', err); if (err) { $('#rm').focus(); const i = m.indexOf('['); if (i >= 0 && m.length >= 2) $('#rm').setSelectionRange(i, m.indexOf(']', i) + 1); return; }
    const btn = e.submitter; const label = btn.textContent; btn.disabled = true; btn.textContent = internal ? 'Saving' : 'Sending';
    try { await call('POST', `/staff/queue/${r.reference}/reply`, { message: m, internal, wait: btn.dataset.wait === '1' }); await request(ref); $('#th').scrollIntoView(); }
    catch (err2) { $('#rmm').innerHTML = notice(err2.message); btn.disabled = false; btn.textContent = label; }
  });
  $('#hf').addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = e.submitter; btn.disabled = true; btn.textContent = 'Saving';
    try {
      if ($('#ho').value !== (r.owner_id || '')) await call('POST', `/staff/queue/${r.reference}/assign`, { staff_id: $('#ho').value || null });
      if ($('#hp').value !== r.priority) await call('POST', `/staff/queue/${r.reference}/status`, { priority: $('#hp').value });
      if ($('#hs').value !== statusOf(r)) await call('POST', `/staff/queue/${r.reference}/status`, { status: $('#hs').value });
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
  // UC4 2a: link a booking later; another guest's booking needs a confirmation first.
  const bf = $('#bf');
  if (bf) bf.addEventListener('submit', async (e) => {
    e.preventDefault(); $('#bm').innerHTML = '';
    const v = $('#bref').value.trim().toUpperCase(); setErr('bref', /^AT-[A-Z0-9]+$/.test(v) ? '' : 'A booking reference looks like AT-4201'); if (!/^AT-[A-Z0-9]+$/.test(v)) { $('#bref').focus(); return; }
    const confirmed = !!($('#bok') && $('#bok').checked);
    if ($('#bok') && !confirmed) { setErr('bok', 'Tick this once you have checked with the guest'); $('#bok').focus(); return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Linking';
    try { await call('POST', `/staff/queue/${r.reference}/booking`, { booking_reference: v, confirmed }); await request(ref); $('#hm').innerHTML = notice(`Linked to booking ${v}.`, 'ok'); }
    catch (err) {
      btn.disabled = false; btn.textContent = 'Link booking';
      if (err.data && err.data.confirm === 'other_guest') {
        const b = err.data.booking;
        $('#bconf').innerHTML = `<div class="note"><b>${esc(b.reference)}</b> is ${esc(b.guest)}'s booking: ${esc(b.tour)}, ${day(b.start_date)}.</div>
          <div class="field"><label class="check"><input type="checkbox" id="bok"> I have checked with ${esc(fn)} that this is their trip</label><span class="err" id="bok-e" hidden></span></div>`;
        btn.textContent = 'Link anyway'; $('#bok').focus();
      } else $('#bm').innerHTML = notice(err.message);
    }
  });
  if (bf) $('#bref').addEventListener('input', () => { $('#bconf').innerHTML = ''; bf.querySelector('button[type=submit]').textContent = 'Link booking'; });
  const ef = $('#ef');
  if (ef && ef.tagName === 'FORM') {
    $('#ek').addEventListener('change', () => { $('#eaw').hidden = $('#ek').value !== 'Exception'; });
    ef.addEventListener('submit', async (e) => {
      e.preventDefault(); $('#em').innerHTML = '';
      const v = { kind: $('#ek').value, proposal: $('#ep').value.trim(), amount: $('#ea').value.trim(), reason: $('#er').value.trim() };
      const errs = { ep: v.proposal.length >= 3 ? '' : 'Write the proposal', ea: v.kind !== 'Exception' || +v.amount > 0 ? '' : 'Enter the refund amount', er: v.reason.length >= 5 ? '' : 'Say why the manager should approve it' };
      Object.entries(errs).forEach(([k, m]) => setErr(k, m)); const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
      const btn = e.submitter; btn.disabled = true; btn.textContent = 'Sending';
      try { await call('POST', `/staff/queue/${r.reference}/escalate`, { ...v, amount: v.kind === 'Exception' ? +v.amount : null }); await request(ref); $('#hm').innerHTML = notice('Sent to Approvals.', 'ok'); }
      catch (err) { $('#em').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Send to Approvals'; }
    });
  }
  // Recovery remedies: an apology or a call is noted on the case; a refund or an add-on goes to Approvals.
  const mf = $('#mf');
  if (mf) {
    const sync = () => { const k = mf.querySelector('[name=rem]:checked').value; $('#mraw').hidden = k !== 'refund'; $('#mrdw').hidden = k !== 'addon'; $('#mrww').hidden = !['refund', 'addon'].includes(k); $('#mrb').textContent = ['refund', 'addon'].includes(k) ? 'Send for approval' : 'Save to the case'; };
    mf.querySelectorAll('[name=rem]').forEach((x) => x.addEventListener('change', sync));
    mf.addEventListener('submit', async (e) => {
      e.preventDefault(); $('#mrm').innerHTML = '';
      const k = mf.querySelector('[name=rem]:checked').value, amount = $('#mra').value.trim(), addon = $('#mrd').value.trim(), why = $('#mrw').value.trim();
      const errs = k === 'refund' ? { mra: +amount > 0 ? '' : 'Enter the refund amount', mrw: why.length >= 5 ? '' : 'Say why the manager should approve it' }
        : k === 'addon' ? { mrd: addon.length >= 3 ? '' : 'Say which add-on', mrw: why.length >= 5 ? '' : 'Say why the manager should approve it' } : {};
      Object.entries(errs).forEach(([x, m]) => setErr(x, m)); const bad = Object.keys(errs).find((x) => errs[x]); if (bad) { $('#' + bad).focus(); return; }
      const btn = e.submitter; const label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving';
      try {
        if (k === 'refund') await call('POST', `/staff/queue/${r.reference}/escalate`, { kind: 'Recovery', amount: +amount, proposal: `Partial refund of ${egp(+amount)} after a low score`, reason: why });
        else if (k === 'addon') await call('POST', `/staff/queue/${r.reference}/escalate`, { kind: 'Recovery', proposal: `Free add-on on the next trip: ${addon}`.slice(0, 200), reason: why });
        else await call('POST', `/staff/queue/${r.reference}/reply`, { internal: true, message: k === 'call' ? `Remedy: call ${fn} to say sorry and listen. No money or add-on.` : 'Remedy: an apology, no money or add-on.' });
        await request(ref); $('#hm').innerHTML = notice(['refund', 'addon'].includes(k) ? 'Sent to Approvals.' : 'Saved to the case.', 'ok');
        if (k === 'apology') { $('#rm').focus(); }
      } catch (err) { $('#mrm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = label; }
    });
  }
  if (!quiet) pageTips('request');
  // A guest's or guide's new message appears by itself; what is being typed stays.
  const rsig = (x) => JSON.stringify([x.updates.length, x.status, x.waiting_on, x.approval_status, x.assigned_staff_id, x.priority]);
  const here = location.hash, s0 = rsig(r), mark = $('#pane').firstElementChild;
  watch({ current: () => location.hash === here && document.body.contains(mark), check: async () => {
    const { request: n } = await call('GET', `/staff/queue/${encodeURIComponent(ref)}`);
    if (rsig(n) === s0 || !document.body.contains(mark)) return;
    // Busy in another form (More actions)? Offer the update instead of redrawing under them.
    const busy = [...document.querySelectorAll('#pane textarea, #pane input[type=text], #pane input[type=number], #pane input:not([type])')].some((x) => x.id !== 'rm' && x.value.trim()) || !!document.querySelector('#pane .more-b [aria-expanded=true]');
    if (!busy) return keepTyping(['#rm'], () => request(ref, true));
    if (!$('#liveup')) { $('#pane').insertAdjacentHTML('afterbegin', '<p class="note" id="liveup" role="status">This request has a new message or change. <button type="button" class="linkbtn" id="liveupb">Show it</button></p>'); $('#liveupb').addEventListener('click', () => keepTyping(['#rm'], () => request(ref, true))); }
  } });
}
const capFirst = (t) => String(t || '').charAt(0).toUpperCase() + String(t || '').slice(1);
const agoBetween = (a, b) => { const m = Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

// ---------- Reviews (process 6): BR12, only the managing director posts public replies; customer care drafts them ----------
const starsOf = (n) => `<span class="stars" aria-label="${n} out of 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
async function reviews() {
  shell('reviews', '<h1>Reviews</h1><p class="loading">Loading</p>', 'Reviews');
  const { reviews: all, managing_director: mdName, reply_hours: replyHours, low_score: lowScore } = await call('GET', '/staff/reviews');
  const mdFirst = first(mdName) || 'the managing director';
  const open = all.filter((v) => !v.replied_at), done = all.filter((v) => v.replied_at);
  const md = isMD();
  const area = (id, label, value, hint) => `<div class="field"><label for="${id}">${label}</label><textarea id="${id}" rows="3" ${hint ? `aria-describedby="${id}-h"` : ''}>${esc(value || '')}</textarea>${hint ? `<span class="hint" id="${id}-h">${hint}</span>` : ''}<span class="err" id="${id}-e" hidden></span></div>`;
  const mdBox = (v) => v.draft_status === 'Waiting'
    ? `<p class="note">Draft from ${esc(v.draft_by || 'customer care')}, ${when(v.draft_at)}. Not posted yet.</p>
       <form data-id="${v.id}" novalidate>${area('r-' + v.id, 'Public reply (draft, you can change it)', v.draft_text)}
         <div data-msg></div><div class="row"><button class="btn" type="submit">Post it now</button><button class="btn ghost" type="button" data-back="${v.id}" aria-expanded="false" aria-controls="sb-${v.id}">Send back for changes</button></div>
         <p class="small muted">Posting puts the reply on the tour page for every visitor.</p></form>
       <form data-sb="${v.id}" id="sb-${v.id}" novalidate hidden>${area('n-' + v.id, 'What should change?', '', `Goes back to ${esc(first(v.draft_by) || 'them')} with the draft.`)}
         <div data-msg></div><div class="row"><button class="btn ghost" type="submit">Send back</button></div></form>`
    : `${v.draft_status === 'Sent back' ? `<p class="small muted">You sent ${esc(first(v.draft_by))}'s draft back: “${esc(v.draft_note)}”</p>` : ''}
       <form data-id="${v.id}" novalidate>${area('r-' + v.id, 'Public reply', v.draft_status === 'Sent back' ? v.draft_text : '')}
         <div data-msg></div><div class="row"><button class="btn" type="submit">Post reply</button></div><p class="small muted">Posting puts the reply on the tour page for every visitor.</p></form>`;
  const careBox = (v) => `${v.draft_status === 'Waiting' ? `<p class="note">Waiting for ${esc(mdFirst)} to post it. Sent ${when(v.draft_at)}${v.draft_by ? ' by ' + esc(v.draft_by) : ''}.</p>`
      : v.draft_status === 'Sent back' ? `<p class="note bad" role="status">${esc(mdFirst)} sent it back: “${esc(v.draft_note)}”</p>` : ''}
    <form data-draft="${v.id}" novalidate>${area('d-' + v.id, v.draft_status === 'Waiting' ? 'Draft reply (not posted)' : 'Draft a public reply', v.draft_text, `Only ${esc(mdFirst)} posts public replies. Your draft waits in Reviews until ${esc(mdFirst)} posts it or sends it back.`)}
      <div data-msg></div><div class="row"><button class="btn" type="submit">${v.draft_status === 'Waiting' ? 'Update the draft' : `Ask ${esc(mdFirst)} to post it`}</button></div></form>`;
  // Hints per review (D-reviews): time left to answer, a suggested opening for the rating, and the private case behind a low score (UC13 1a).
  const opening = (v) => { const fn = first(v.author_name) || 'there', tour = v.tour || 'your trip';
    return v.rating >= 5 ? [`Thank you, ${fn}! We are so glad you enjoyed ${tour}.`, 'A short, warm thank-you is enough.']
      : v.rating === 4 ? [`Thank you, ${fn}, for your kind words about ${tour}.`, 'Thank them and say what you will do about the point they raised. Keep it short.']
      : v.rating === 3 ? [`Thank you for your honest review, ${fn}.`, 'Thank them for what went well and say what you are changing.']
      : [`Dear ${fn}, we are sorry your trip with us did not go as it should have.`, 'Apologise first, say what you are changing, and offer to talk privately. Do not mention refunds or remedies in public.']; };
  const hints = (v) => {
    const [open1, how] = opening(v);
    const time = v.overdue ? `<li><b>Overdue.</b> The reply time is ${replyHours} hours from posting; answer as soon as you can.</li>`
      : `<li><b>${v.hours_left < 1 ? 'Less than an hour' : v.hours_left === 1 ? '1 hour' : v.hours_left + ' hours'} left</b> to answer within the ${replyHours}-hour reply time.</li>`;
    const cs = v.request_reference ? `<li>${v.request_status === 'Closed' ? 'Their private case' : 'Their recovery case'} <a href="#/queue/${esc(v.request_reference)}">${esc(v.request_reference)}</a> ${v.request_status === 'Closed' ? 'is closed' : v.request_approval === 'Waiting' ? `is open, with a refund or remedy waiting for ${esc(mdFirst)} in Approvals` : 'is open'}. Say you are sorry in public; keep the case, any refund and any remedy private.</li>`
      : v.rating <= lowScore ? '<li>No private case is linked to this review. If you know the guest, follow up in the service queue.</li>' : '';
    const health = v.tour_type === 'Health' ? '<li>This is a health trip: say nothing about anyone\'s health in public.</li>' : '';
    return `<div class="note hints"><b>Before you reply</b><ul class="ticks small">${time}${cs}${health}<li>${esc(how)}</li></ul>
      <p class="small">Suggested opening: “${esc(open1)}”</p><div class="row"><button type="button" class="btn ghost small" data-opening="${v.id}" data-text="${esc(open1)}">Use this opening</button></div></div>`;
  };
  const card = (v) => `<div class="card soft" id="v-${v.id}">
    <div class="row spread"><h3>${esc(v.author_name)} ${starsOf(v.rating)}</h3>${v.replied_at ? `<span class="chip ${v.in_time ? 'green' : 'grey'}">${v.in_time ? 'Answered in time' : 'Answered late'}</span>` : `<span class="row">${v.draft_status === 'Waiting' ? '<span class="chip grey">Draft waiting</span>' : ''}${v.overdue ? '<span class="chip red">Reply overdue</span>' : `<span class="chip">Reply by ${when(v.due_at)}</span>`}</span>`}</div>
    <p class="small muted">${esc(v.tour || 'Tour')}${v.start_date ? ', ' + day(v.start_date) : ''}${v.booking ? ', booking ' + esc(v.booking) : ''}. Posted ${when(v.posted_at)}.${v.score ? ` Private score ${v.score} of 5.` : ''}${v.request_reference ? ` <a href="#/queue/${esc(v.request_reference)}">Recovery case ${esc(v.request_reference)}</a>.` : ''}</p>
    <p>${esc(v.review_text)}</p>
    ${v.replied_at ? `<div class="note ok"><b>Public reply</b> <span class="small">by ${esc(v.replied_by || '')}, ${when(v.replied_at)}</span><br>${esc(v.reply_text)}</div>` : hints(v) + (md ? mdBox(v) : careBox(v))}</div>`;
  const drafts = open.filter((v) => v.draft_status === 'Waiting').length;
  // Tabs Needs an answer / Answered, with search, tour and rating filters (audit S-15). Kept in the address.
  const tab = qsNow().get('view') === 'answered' ? 'answered' : 'open';
  let rtab = tab;
  const F = { id: 'rv', aria: 'Search and filter reviews', label: 'Search reviews', hint: 'Guest name, booking or words in the review', noun: ['review', 'reviews'], keep: () => ({ view: rtab === 'open' ? '' : rtab }),
    selects: [{ k: 'tour', label: 'Tour', options: [['', 'All tours'], ...[...new Set(all.map((v) => v.tour).filter(Boolean))].sort().map((t) => [t, t])] },
      { k: 'rating', label: 'Rating', options: [['', 'Any rating'], ['low', `${lowScore} stars or fewer`], ...[5, 4, 3, 2, 1].map((n) => [String(n), `${n} ${n === 1 ? 'star' : 'stars'}`])] },
      { k: 'draft', label: 'Draft', options: [['', 'With or without a draft'], ['waiting', 'Draft waiting to be posted'], ['back', 'Draft sent back'], ['none', 'No draft yet']] }] };
  const st = filterState(F);
  const fits = (v) => (!st.tour || v.tour === st.tour) && (!st.rating || (st.rating === 'low' ? v.rating <= lowScore : v.rating === +st.rating))
    && (!st.draft || (st.draft === 'waiting' ? v.draft_status === 'Waiting' : st.draft === 'back' ? v.draft_status === 'Sent back' : !v.draft_status))
    && has(st.q, v.author_name, v.guest, v.booking, v.review_text, v.tour);
  if (!pane(`${pageHead('Reviews', `Every public review from the tour pages, the ones that need an answer first. The reply time is set in Admin settings.${md && drafts ? ` ${drafts} draft${drafts === 1 ? '' : 's'} from customer care wait${drafts === 1 ? 's' : ''} for you.` : ''}`)}
    <nav class="views" aria-label="Reviews"><a href="#/reviews" data-rt="open" ${tab === 'open' ? 'aria-current="page"' : ''}>Needs an answer <span class="count" data-rc="open"></span></a><a href="#/reviews" data-rt="answered" ${tab === 'answered' ? 'aria-current="page"' : ''}>Answered <span class="count" data-rc="answered"></span></a></nav>
    ${filterBar(F, st)}
    <section class="card" aria-labelledby="rvh"><h2 id="rvh"></h2><div id="rv-list" class="stack"></div></section>`)) return;
  const draw = wireFilters(F, st, () => {
    $('[data-rc="open"]').textContent = open.filter(fits).length; $('[data-rc="answered"]').textContent = done.filter(fits).length;
    const inTab = rtab === 'open' ? open : done, rows = inTab.filter(fits);
    $('#rvh').textContent = rtab === 'open' ? 'Needs an answer' : 'Answered';
    $('#rv-list').innerHTML = rows.length ? rows.map(card).join('') : filtersOn(F, st) ? noMatch(F) : `<p class="muted">${rtab === 'open' ? 'All caught up. New reviews show here as they come in.' : 'None yet.'}</p>`;
    wireCards();
    return [rows.length, inTab.length];
  });
  root.querySelectorAll('[data-rt]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); rtab = a.dataset.rt;
    root.querySelectorAll('[data-rt]').forEach((x) => { if (x === a) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    draw();
  }));
  function wireCards() {
  const send = (sel, path, key, minMsg, busy) => root.querySelectorAll(sel).forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ta = f.querySelector('textarea'), t = ta.value.trim();
    setErr(ta.id, t.length >= 5 ? '' : minMsg); if (t.length < 5) { ta.focus(); return; }
    const id = f.dataset.id || f.dataset.draft || f.dataset.sb;
    const btn = e.submitter; const label = btn.textContent; btn.disabled = true; btn.textContent = busy;
    try {
      await call('POST', `/staff/reviews/${id}/${path}`, { [key]: t });
      if (path === 'reply') setQs({ view: 'answered' }); // the posted reply is now under Answered: show it there
      await reviews(); $('#v-' + id)?.scrollIntoView();
    }
    catch (err) { f.querySelector('[data-msg]').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = label; }
  }));
  send('form[data-id]', 'reply', 'reply', 'Write the reply', 'Posting');
  send('form[data-draft]', 'draft', 'draft', 'Write the reply', 'Sending');
  send('form[data-sb]', 'send-back', 'note', 'Say what should change', 'Sending back');
  // "Use this opening": puts the suggested first line at the start of the reply, keeping anything already written.
  root.querySelectorAll('[data-opening]').forEach((b) => b.addEventListener('click', () => {
    const ta = $('#r-' + b.dataset.opening) || $('#d-' + b.dataset.opening); if (!ta) return;
    const t = b.dataset.text, cur = ta.value.trim();
    if (!cur.startsWith(t)) ta.value = cur ? `${t} ${cur}` : t + ' ';
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  }));
  root.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => { const f = $('#sb-' + b.dataset.back); f.hidden = !f.hidden; b.setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) f.querySelector('textarea').focus(); }));
  }
}

// ---------- Weekly summary (process 7, managing director) ----------
// Where to act on each measure (D-dashboard): the requests behind the figure, the departures below their minimum, Tour design or Reviews.
const figHref = (from, q) => `#/queue?${new URLSearchParams({ week: from, ...q })}`;
const MEASURE_ACT = {
  reply: (w) => [figHref(w, { f: 'reply' }), 'See the slowest first replies'],
  online: (w) => [figHref(w, { f: 'phone' }), 'See the phone calls'],
  fill: () => ['#/departures?min=1', 'See departures below their minimum'],
  score: () => ['#/design', 'Change a tour in Tour design'],
  reviews: () => ['#/reviews', 'Answer reviews'],
};
async function week(from) {
  shell('week', '<h1>This week</h1><p class="loading">Working it out</p>', 'This week');
  const d = await call('GET', '/staff/summary' + (from ? '?week=' + from : ''));
  const w = d.week.from, prev = shift(w, -7), nxt = shift(w, 7);
  const val = (m) => m.value === null ? 'None yet' : m.unit === '%' ? m.value + '%' : m.unit === 'min' ? m.value + ' min' : Number(m.value).toFixed(1) + ' of 5'; // one decimal, as on the dashboard
  const tgtOf = (m) => m.unit === '%' ? m.target + '% or more' : m.unit === 'min' ? m.target + ' min or less' : m.target + ' or more';
  const tgt = (m) => `Target: ${tgtOf(m)}. ${m.detail}.`;
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const uncosted = d.trips.filter((t) => !t.costed && t.status !== 'Cancelled').length; // profit is not known for these (audit N-05)
  const totals = d.trips.reduce((a, t) => ({ revenue: a.revenue + t.revenue, cost: a.cost + t.cost, profit: a.profit + t.profit }), { revenue: 0, cost: 0, profit: 0 });
  const peak = d.service.hours.reduce((a, h) => (!a || h.n > a.n ? h : a), null);
  // Headline: how many measures are on target, and the one furthest off.
  const known = d.measures.filter((m) => m.on_target !== null), on = known.filter((m) => m.on_target);
  const gap = (m) => (m.better === 'low' ? m.value - m.target : m.target - m.value) / (m.target || 1);
  const worst = known.filter((m) => !m.on_target).sort((a, b) => gap(b) - gap(a))[0];
  // A trip under way (or over) is past deciding (audit N-07): it reads "Running now" or "Ran", never "Below minimum".
  const phase = (t) => t.status === 'Cancelled' ? null : t.status === 'Completed' || t.end_date < today() ? 'Ran' : t.status === 'Running' || t.start_date <= today() ? 'Running now' : null;
  const low = d.trips.filter((t) => !t.meets_minimum && !t.run_below_minimum && ['Open', 'Confirmed'].includes(t.status) && !phase(t)).length; // still to decide
  // The side menu's "New" goes once last week's summary is open; until then this page points to it.
  if (d.ready.seen && badges.week) { badges.week = false; paintBadges(); }
  const readyNote = !d.ready.seen && d.ready.week !== w ? `<p class="note" role="status" id="ready"><b>Last week's summary is ready.</b> ${day(d.ready.week)} to ${day(d.ready.to)}. <a href="#/week/${d.ready.week}">Open last week's summary</a></p>` : '';
  const headline = `<div class="note ${worst || low ? '' : 'ok'}" role="status" id="headline"><b>${on.length} of ${known.length} measures on target${known.length < d.measures.length ? ` (${d.measures.length - known.length} with no figures yet)` : ''}.</b>
    ${worst ? ` Biggest issue: ${esc(sentence(worst.label))} is ${val(worst)} against a target of ${tgtOf(worst)}. <a href="${MEASURE_ACT[worst.key](w)[0]}">${MEASURE_ACT[worst.key](w)[1]}</a>.` : ''}
    ${low ? ` ${low} ${low === 1 ? 'trip is' : 'trips are'} below the minimum. <a href="#/departures?min=1">Decide in Tour management</a>.` : ''}${!worst && !low ? ' Nothing needs you this week.' : ''}</div>`;
  const pctPhone = d.service.contacts ? Math.round(100 * d.service.phone / d.service.contacts) : null;
  const tiles = [
    ['Contacts this week', num(d.service.contacts), d.service.channels.map((c) => `${esc(c.channel)} ${num(c.n)}`).join(' · ') || 'None', { f: 'contacts' }],
    ['Open requests at the week\'s end', num(d.service.open), 'Not closed by Sunday midnight', { f: 'open' }],
    ['Median first reply', d.service.median_reply === null ? 'None yet' : d.service.median_reply + ' min', 'App, website, WhatsApp and email', { f: 'reply' }],
    ['Phone share', pctPhone === null ? 'None yet' : pctPhone + '%', `${num(d.service.phone)} of ${num(d.service.contacts)} contacts by phone`, { f: 'phone' }],
  ];
  if (!pane(`<div class="row spread phead"><h1>${d.week.is_current ? 'This week' : 'Week'}, ${day(d.week.from)} to ${day(d.week.to)}</h1>
    <nav class="row" aria-label="Week"><a class="btn ghost" href="#/week/${prev}">‹ Earlier week</a>${d.week.is_current ? '' : `<a class="btn ghost" href="#/week/${nxt}">Later week ›</a>`}<button type="button" class="btn ghost" id="print">Print or save as PDF</button></nav></div>
  <p class="muted">Worked out from bookings, trip costs, scores, reviews and requests as they stand now.</p>
  ${readyNote}${headline}
  <section class="card" aria-labelledby="m1"><div class="row spread"><h2 id="m1">1. Measures against targets</h2><a class="act" href="#/settings">Targets are set in Admin settings</a></div>
    <ul class="kpis">${d.measures.map((m) => { const [href, act] = MEASURE_ACT[m.key] ? MEASURE_ACT[m.key](w) : []; return `<li class="kpi"><span class="small muted">${esc(m.label)}</span><b>${val(m)}</b><span class="small">${tgt(m)}</span>${m.on_target === null ? '' : `<span class="chip ${m.on_target ? 'green' : 'red'}">${m.on_target ? 'On target' : 'Off target'}</span>`}${href ? `<a class="small act" href="${href}">${act}</a>` : ''}</li>`; }).join('')}</ul></section>
  <section class="card" aria-labelledby="m2"><div class="row spread"><h2 id="m2">2. Trips this week and next: bookings and profit</h2><a class="act" href="#/departures">Open Tour management</a></div>
    <p class="small muted">Profit is the money taken minus the trip costs recorded in each trip's preparation checklist. It stays an estimate until the trip has run.</p>
    ${d.trips.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Trip</th><th scope="col">Booked against minimum</th><th scope="col" class="num">Money taken</th><th scope="col" class="num">Costs recorded</th><th scope="col" class="num">Profit</th></tr></thead><tbody>
      ${d.trips.map((t) => `<tr><td><a href="#/departures/${t.trip_id}"><b>${esc(t.tour)}</b></a><br><span class="small muted">${day(t.start_date)}, ${esc(t.status)}</span></td><td>${t.booked} of ${t.min_travellers} needed ${phase(t) ? `<span class="chip ${phase(t) === 'Ran' ? 'grey' : 'navy'}">${phase(t)}</span>` : t.meets_minimum ? minChip('Minimum met') : t.run_below_minimum && t.status !== 'Cancelled' ? minChip('Running below minimum, as decided') : minChip('Below minimum')}</td><td class="num">${egp(t.revenue)}</td><td class="num">${t.costed ? egp(t.cost) : '<span class="muted">Not recorded</span>'}</td><td class="num">${t.costed ? `<b>${egp(t.profit)}</b>` : '<span class="muted">Not known</span>'}</td></tr>`).join('')}
      <tr class="total"><td colspan="2"><b>All these trips</b></td><td class="num"><b>${egp(totals.revenue)}</b></td><td class="num"><b>${egp(totals.cost)}</b></td><td class="num">${uncosted ? `<b>${egp(totals.profit)}</b><br><span class="small muted">${uncosted} trip${uncosted === 1 ? '' : 's'} without costs, so too high</span>` : `<b>${egp(totals.profit)}</b>`}</td></tr></tbody></table></div>` : '<p class="muted">No trips run or start in these two weeks.</p>'}</section>
  <section class="card" aria-labelledby="m3"><div class="row spread"><h2 id="m3">3. Scores and reviews per tour</h2><a class="act" href="#/reviews">Open Reviews</a></div>
    <p class="small muted">Public reviews and the in-app trip score, averaged per tour, all time. Open a tour to change, reprice or retire it.</p>
    <ul class="kpis">${d.per_tour.map((t) => `<li class="kpi"><a class="small" href="#/design/${esc(t.code)}" aria-label="${esc(t.tour)} in Tour design">${esc(t.tour)}</a><b>${t.score === null ? 'No scores yet' : t.score + ' of 5'}</b><span class="small">${t.scores} score${t.scores === 1 ? '' : 's'}, ${t.reviews} public review${t.reviews === 1 ? '' : 's'}${t.rating === null ? '' : ' at ' + t.rating + ' of 5'}</span></li>`).join('')}</ul></section>
  <section class="card" aria-labelledby="m4"><div class="row spread"><h2 id="m4">4. Customer service</h2><a class="act" href="#/queue">Open the service queue</a></div>
    <ul class="kpis" id="stiles">${tiles.map(([l, v, sub, q]) => `<li class="kpi"><span class="small muted">${l}</span><b>${v}</b><span class="small">${sub}</span><a class="small act" href="${figHref(w, q)}" aria-label="See the requests: ${esc(l)}">See the requests</a></li>`).join('')}</ul>
    ${d.service.contacts ? `<div class="two start"><div><h3>How people contacted us</h3><ul class="ticks">${d.service.channels.map((c) => `<li><a href="${figHref(w, { channel: c.channel })}">${esc(c.channel)}</a>: <b>${num(c.n)}</b></li>`).join('')}</ul>
      <h3>Most common reasons</h3><ul class="ticks">${d.service.reasons.map((x) => `<li><a href="${figHref(w, { reason: x.reason })}">${esc(x.reason)}</a>: <b>${num(x.n)}</b></li>`).join('')}</ul></div>
      <div><h3>When people contact us</h3><p class="small muted">Messages per two hours, all channels, Cairo time.${peak ? ` Busiest: ${peak.from_hour}:00 to ${peak.from_hour + 2}:00.` : ''}</p>
      <ul class="bars">${d.service.hours.map((h) => `<li><span>${String(h.from_hour).padStart(2, '0')}:00</span><span class="bar" style="width:${Math.round(100 * h.n / peak.n)}%"></span><b>${h.n}</b></li>`).join('')}</ul>
      ${coverBox(d, peak)}</div></div>` : '<p class="muted">No contacts this week.</p>'}
    <p class="small muted">${d.waiting.reviews} review${d.waiting.reviews === 1 ? '' : 's'} waiting for an answer (<a href="#/reviews">Open Reviews</a>), ${d.waiting.approvals} approval${d.waiting.approvals === 1 ? '' : 's'} waiting for you (<a href="#/approvals">Open Approvals</a>).</p></section>`)) return;
  $('#print').addEventListener('click', () => window.print());
  wireCover(d, from);
}
// "Plan cover" (D-dashboard): plan extra cover this week for the busiest two hours. Customer care see it at the top of the service queue.
const hh = (h) => String(h).padStart(2, '0') + ':00';
const coverList = (plans) => plans.length ? `<ul class="ticks" id="cvlist">${plans.map((c) => `<li><span><b>${hh(c.from_hour)} to ${hh(c.to_hour)}</b>${c.note ? `: ${esc(c.note)}` : ''} <span class="small muted">${esc(first(c.created_by) || '')}, ${when(c.created_at)}</span></span>
  <button type="button" class="linkbtn" data-uncover="${c.id}" aria-label="Remove the cover for ${hh(c.from_hour)} to ${hh(c.to_hour)}">Remove</button></li>`).join('')}</ul>` : '';
function coverBox(d, peak) {
  const plans = d.cover.plans, taken = plans.some((c) => c.from_hour === peak.from_hour);
  const slot = `${hh(peak.from_hour)} to ${hh(peak.from_hour + 2)}`;
  return `<div class="stack" id="cover" aria-labelledby="cvh"><h3 id="cvh">Cover this week, ${day(d.cover.week)} to ${day(d.cover.to)}</h3>
    ${coverList(plans) || '<p class="small muted" id="cvnone">No extra cover planned yet.</p>'}
    <div class="row"><button type="button" class="btn ghost" id="cvb" aria-expanded="false" aria-controls="cvf" ${taken ? 'disabled aria-describedby="cvwhy"' : ''}>Plan cover for ${slot}</button></div>
    ${taken ? `<p class="small muted" id="cvwhy">Cover for ${slot} is already planned this week.</p>` : ''}
    <form id="cvf" novalidate hidden><p class="small muted">The busiest two hours ${d.week.is_current ? 'so far this week' : 'that week'}. Customer care see the plan at the top of the service queue. Who works when is agreed with the team; see <a href="#/settings/staff">Staff and roles</a>.</p>
      <div class="field"><label for="cvn">Note to the team (optional)</label><textarea id="cvn" rows="2" maxlength="400" aria-describedby="cvn-h"></textarea><span class="hint" id="cvn-h">For example, who covers it or what to focus on.</span><span class="err" id="cvn-e" hidden></span></div>
      <div id="cvm"></div><div class="row"><button class="btn" type="submit" data-h="${peak.from_hour}">Add to this week</button><button class="btn ghost" type="button" id="cvx">Cancel</button></div></form>
    <div id="cvok" tabindex="-1"></div></div>`;
}
function wireCover(d, from) {
  const b = $('#cvb'), f = $('#cvf'); if (!b) return;
  const toggle = (open) => { f.hidden = !open; b.setAttribute('aria-expanded', String(open)); if (open) $('#cvn').focus(); else b.focus(); };
  b.addEventListener('click', () => toggle(f.hidden));
  $('#cvx').addEventListener('click', () => toggle(false));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = e.submitter, h = +btn.dataset.h;
    btn.disabled = true; btn.textContent = 'Adding';
    try {
      await call('POST', '/staff/summary/cover', { from_hour: h, note: $('#cvn').value.trim() });
      await week(from); $('#cvok').innerHTML = notice(`Added to this week: plan cover, ${hh(h)} to ${hh(h + 2)}. Customer care see it in the service queue.`, 'ok'); $('#cvok').focus();
    } catch (err) { $('#cvm').innerHTML = notice(err.message); btn.disabled = false; btn.textContent = 'Add to this week'; }
  });
  $('#cover').addEventListener('click', async (e) => {
    const x = e.target.closest('[data-uncover]'); if (!x) return;
    x.disabled = true; x.textContent = 'Removing';
    try { await call('DELETE', '/staff/summary/cover/' + x.dataset.uncover); await week(from); $('#cvok').innerHTML = notice('Cover removed.', 'ok'); $('#cvok').focus(); }
    catch (err) { $('#cvok').innerHTML = notice(err.message); x.disabled = false; x.textContent = 'Remove'; }
  });
}

// ---------- Requests behind a weekly-summary figure (#/queue?week=...): read only, kept apart from the service queue ----------
const FIGURES = { contacts: 'All contacts', open: 'Open at the end of the week', reply: 'First replies, slowest first', phone: 'Phone calls' };
async function queueFiltered(qs) {
  const u = new URLSearchParams(qs);
  const what = u.get('reason') ? `Reason: ${u.get('reason')}` : u.get('channel') ? `Channel: ${u.get('channel')}` : FIGURES[u.get('f') || 'contacts'] || 'Requests';
  shell('queue', '<h1>Requests</h1><p class="loading">Loading</p>', 'Requests');
  const { week: wk, requests: rows } = await call('GET', '/staff/requests?' + u.toString());
  if (!pane(`<a class="back" href="${isMD() ? `#/week/${wk.from}` : '#/queue'}">‹ ${isMD() ? 'Back to the week' : 'Service queue'}</a>
  <div class="row spread"><h1>${esc(what)}</h1><span class="muted">${day(wk.from)} to ${day(wk.to)}</span></div>
  <p class="muted">The requests behind this figure on the weekly summary. Open one to answer it in the service queue.</p>
  <section class="card"><div class="row spread"><h2>${rows.length} ${rows.length === 1 ? 'request' : 'requests'}</h2><a href="#/queue">Open the service queue</a></div>
    ${rows.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Guest</th><th scope="col">Made</th><th scope="col">Request</th><th scope="col">Channel</th><th scope="col">First reply</th><th scope="col"><span class="sr">Open</span></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(r.contact_name)}</b><br><span class="small muted">${r.tour ? esc(r.tour) + ', ' + day(r.start_date) : 'No booking linked'}</span></td><td class="nowrap">${when(r.created_at)}</td>
      <td>${esc(r.subject)}<br>${stateChip(r)}</td><td>${esc(r.channel)}</td><td class="nowrap">${r.reply_minutes === null ? '<span class="muted">Not yet</span>' : agoBetween(r.created_at, r.first_response_at)}</td>
      <td><a class="btn ghost" href="#/queue/${esc(r.reference)}" aria-label="Open ${esc(r.reference)}, ${esc(r.contact_name)}">Open</a></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No requests behind this figure.</p>'}</section>`)) return;
}
const shift = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ---------- Router ----------
// ---------- My settings (every role): profile, own password, a copy of my data ----------
async function mine() {
  shell('me', '<h1>My settings</h1><p class="loading">Loading your profile</p>', 'My settings');
  const { staff: me } = await call('GET', '/staff/me/profile');
  if (!pane(`<h1>My settings</h1><p class="muted">Your profile, password and data. Rules for the whole team are in Admin settings.</p>
  <div class="stack narrow-col">${mySettings(me, { languages: true,
    notes: `<section class="card" aria-labelledby="mnh"><h2 id="mnh">Notifications</h2><p class="small muted">Notifications are in the console only: new requests, approvals and reviews show in their pages when you open them. Nothing is sent by email, text or WhatsApp.</p></section>`,
    privacy: me.health_access ? 'A copy of your staff record and what you did in the system, as a JSON file. It holds no other person\'s details, and health answers are listed by reference only.' : undefined })}</div>`)) return;
  wireMySettings(call, me, (st) => { const s = S.get(); S.set({ ...s, staff: { ...s.staff, full_name: st.full_name } }); header('me'); });
}

async function route() {
  leaveGuard = null;
  const s = S.get();
  if (!s) return login();
  // A reviewer session from before database access left the console: it opens nothing now.
  if (isReviewer()) { S.set(null); return login('This account has no console access.'); }
  const [path, qs = ''] = (location.hash || '#/').split('?'); // the query carries a page's filters and tabs
  const [, page = '', id] = path.split('/');
  routeHash = location.hash || '#/';
  pageCtrl.abort(); pageCtrl = new AbortController();
  try {
    if (page === 'me') await mine();
    else if (page === 'dashboard' && isMD()) await dashboard({ shell, pane, call }, qs, id);
    else if (page === 'health') await healthQueue(id);
    else if (isHealthOnly()) { history.replaceState(null, '', '#/health'); routeHash = '#/health'; await healthQueue(); }
    else if (page === 'week') await week(id);
    else if (page === 'queue' && id) await request(id);
    else if (page === 'queue' && new URLSearchParams(qs).get('week')) await queueFiltered(qs);
    else if (page === 'queue') await queue();
    else if (page === 'calls') await calls();
    else if (page === 'reviews') await reviews();
    else if (page === 'approvals') await approvals(undefined, true);
    else if (page === 'settings') await settings(id);
    else if (page === 'design' && id) await designEdit(id);
    else if (page === 'design') await designList();
    else if (page === 'departures' && id) await departure(id);
    else if (page === 'departures') await departures();
    else { const to = home(); history.replaceState(null, '', to); routeHash = to; await route(); }
  } catch (e) {
    if (e.cancelled || stale()) return;
    if (e.status === 401) { S.set(null); return login('Your session has ended. Please sign in again.'); }
    const p = $('#pane'); if (p) p.innerHTML = notice(e.message); else root.innerHTML = `<main>${notice(e.message)}</main>`;
  }
}
// A page with unsaved changes (Admin settings, rules and targets) can hold the person on the page: it asks inside the page.
addEventListener('hashchange', () => {
  if (leaveGuard && (location.hash || '#/') !== routeHash) {
    const to = location.hash || '#/';
    if (leaveGuard(to)) { history.replaceState(null, '', routeHash); return; }
  }
  route();
});
route();
