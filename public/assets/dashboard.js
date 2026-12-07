// ---------- Business dashboard: the managing director's home page ----------
// One calm screen (research of 7 Dec: Few, "Why most dashboards fail"): what needs him (only when something does),
// four key figures each with a 12-month trend line and one comparison, revenue by month and the tours ranked.
// Everything else (full tables, departures at risk, cancellations, profit) is on the Details page, #/dashboard/details.
import { $, esc, egp, day, notice } from './common.js';

const PERIODS = [['month', 'This month'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['12m', 'Last 12 months'], ['year', 'This year']];
const TYPES = [['', 'All tours'], ['Safari', 'Safari'], ['Health', 'Health']];
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const plus = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const num = (n) => Number(n || 0).toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
const short = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const withYear = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const span = (a, b) => a.slice(0, 4) === b.slice(0, 4) ? `${short(a)} to ${withYear(b)}` : `${withYear(a)} to ${withYear(b)}`;
const monthName = (ym, len = 'long') => new Date(ym + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: len, year: 'numeric', timeZone: 'UTC' });
const monthShort = (ym) => new Date(ym + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
// Amounts on the chart's axis: in full under 10,000, compact above (57K, 1.5M).
const compact = (n) => { const a = Math.abs(n); return a >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : a >= 1e4 ? Math.round(n / 1e3) + 'K' : num(n); };
const score1 = (s) => s === null ? null : s.toFixed(1);
const MINUS = '−';

let sortBy = { key: 'revenue', dir: -1 };
let refocus = null; // the control the person used, focused again after the page repaints
let last = null; // the last figures drawn, for redrawing the chart when the window changes size

// ---------- Filters, kept in the address: #/dashboard[/details]?p=month|30|12m|year&type=Safari|Health ----------
function filters(qs) {
  const u = new URLSearchParams(qs), today = cairoToday();
  const type = ['Safari', 'Health'].includes(u.get('type')) ? u.get('type') : '';
  const p = PERIODS.some(([k]) => k === u.get('p')) ? u.get('p') : '90';
  const f = { p, type };
  if (p === 'month') return { ...f, from: today.slice(0, 8) + '01', to: today };
  if (p === '30') return { ...f, from: plus(today, -29), to: today };
  // The last 12 months: this month and the 11 whole months before it.
  if (p === '12m') { const [y, m] = today.split('-').map(Number); return { ...f, from: new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10), to: today }; }
  if (p === 'year') return { ...f, from: today.slice(0, 4) + '-01-01', to: today };
  return { ...f, from: plus(today, -89), to: today };
}
const query = (f) => { const q = new URLSearchParams({ ...(f.p !== '90' ? { p: f.p } : {}), ...(f.type ? { type: f.type } : {}) }).toString(); return q ? '?' + q : ''; };
const hashOf = (f, details) => '#/dashboard' + (details ? '/details' : '') + query(f);
const go = (f, details, focusId) => { const h = hashOf(f, details); if (location.hash === h) return; refocus = focusId; location.hash = h; };

function head(f, details) {
  const sel = (id, label, opts, v) => `<label class="sr" for="${id}">${label}</label><select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return `${details ? `<a class="back" href="${hashOf(f, false)}">‹ Dashboard</a>` : ''}
    <div class="dash-head"><h1>${details ? 'Details' : 'Dashboard'}</h1>
    <div class="dash-ctl" role="group" aria-label="Filters">${details ? '' : `<a class="act dash-more" id="ddetails" href="${hashOf(f, true)}">Details</a>`}
      ${sel('dper', 'Period', PERIODS, f.p)}${sel('dtype', 'Tour type', TYPES, f.type)}</div></div>`;
}

// ---------- Attention bar: only when something needs him; never narrowed by the filters ----------
function attention(d) {
  const r = d.at_risk.trips, decide = r.filter((t) => t.decide_now).length, n = d.needs, parts = [];
  // Those past their cut-off need his go-ahead now; the rest are listed on the Details page and in Tour management.
  if (r.length) parts.push(['att-risk', '#/departures?min=1', decide ? `${plural(decide, 'departure')} ${decide === 1 ? 'needs' : 'need'} your go-ahead decision` : `${plural(r.length, 'departure')} below minimum`]);
  if (n.approvals) parts.push(['att-approvals', '#/approvals', `${plural(n.approvals, 'approval')} waiting`]);
  if (n.reviews) parts.push(['att-reviews', '#/reviews', `${plural(n.reviews, 'review')} to answer`]);
  if (!parts.length) return '';
  return `<nav class="dash-att" id="attention" aria-label="Needs your attention"><span class="dot" aria-hidden="true"></span>
    ${parts.map(([id, href, t], i) => `${i ? '<span class="sep" aria-hidden="true">·</span>' : ''}<a class="act" id="${id}" href="${href}">${t}</a>`).join('')}</nav>`;
}

// ---------- Key figures: big number, 12-month line, one comparison ----------
const hadEarlier = (d) => d.kpis.previous.departures + d.kpis.previous.departures_cancelled > 0;
function compare(d, cur, prev, kind) {
  const vs = ` vs previous ${d.range.days} days`;
  if (!hadEarlier(d) || cur === null || prev === null) return 'No earlier data';
  let diff, txt;
  if (kind === 'points') { diff = cur - prev; txt = `${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'point' : 'points'}`; }
  else if (kind === 'score') { diff = Math.round(10 * (cur - prev)) / 10; txt = Math.abs(diff).toFixed(1); }
  else { if (prev === 0) return cur === 0 ? 'No change' + vs : 'Up from none' + vs; diff = cur - prev; txt = Math.round(Math.abs(100 * diff / prev)) + '%'; }
  if (diff === 0 || txt === '0%') return 'No change' + vs;
  return (diff > 0 ? '+' : MINUS) + txt + vs;
}
// A trend line with no axes, as wide as its card: months with no figure (no departure, no score) leave a gap.
// Dots are zero-length round-capped strokes, so they stay round when the line is stretched to the card's width.
function sparkline(values, label) {
  const W = 200, H = 32, P = 3, n = values.length, known = values.filter((v) => v !== null);
  const svg = (inner) => `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">${inner}</svg>`;
  if (!known.length) return svg(`<path class="base" d="M0 ${H - P}H${W}"/>`);
  const hi = Math.max(...known), lo = Math.min(0, ...known), x = (i) => P + i * (W - 2 * P) / Math.max(1, n - 1), y = (v) => H - P - (hi === lo ? 0 : (v - lo) / (hi - lo) * (H - 2 * P));
  const runs = []; let cur = [];
  values.forEach((v, i) => { if (v === null) { if (cur.length) runs.push(cur); cur = []; } else cur.push([x(i).toFixed(1), y(v).toFixed(1)]); });
  if (cur.length) runs.push(cur);
  const lastI = values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0).pop();
  return svg(`${runs.map((r) => `<path class="${r.length === 1 ? 'pt' : 'ln'}" d="M${r.map((p) => p.join(' ')).join('L')}${r.length === 1 ? 'h0' : ''}"/>`).join('')}
    <path class="end" d="M${x(lastI).toFixed(1)} ${y(values[lastI]).toFixed(1)}h0"/>`);
}
const sparkLabel = (d, name, key, fmt) => {
  const s = d.spark.filter((m) => m[key] !== null && (key !== 'revenue' && key !== 'guests' || m.departures || m[key]));
  if (!s.length) return `${name}, last 12 months: none yet`;
  const best = s.reduce((a, m) => (m[key] > a[key] ? m : a), s[0]);
  return `${name}, last 12 months: highest in ${monthName(best.month)}, ${fmt(best[key])}`;
};
function figures(d) {
  const c = d.kpis.current, p = d.kpis.previous, sp = d.spark;
  const profit = c.costs === 'all';
  const list = [
    ['revenue', 'Revenue kept', egp(c.revenue), profit ? `Profit ${egp(c.profit)}` : compare(d, c.revenue, p.revenue, 'amount'), sp.map((m) => m.revenue), egp],
    ['guests', 'Guests', num(c.guests), compare(d, c.guests, p.guests, 'amount'), sp.map((m) => m.guests), num],
    ['fill', 'Average fill', c.fill === null ? 'None' : c.fill + '%', compare(d, c.fill, p.fill, 'points'), sp.map((m) => m.fill), (v) => v + '%'],
    ['score', 'Guest score', c.score === null ? 'None yet' : `${score1(c.score)}<small> of 5</small>`, compare(d, c.score, p.score, 'score'), sp.map((m) => m.score), (v) => score1(v) + ' of 5'],
  ];
  return `<ul class="dash-kpis" aria-label="Key figures">${list.map(([k, l, v, cmp, line, fmt]) => `<li class="dash-kpi" data-k="${k}">
      <span class="kl">${l}</span><b>${v}</b>${sparkline(line, sparkLabel(d, l, k, fmt))}<span class="cmp">${cmp}</span></li>`).join('')}</ul>`;
}

// ---------- Revenue by month: plain columns, the value on hover or focus ----------
const nice = (max) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)), f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
const G = { L: 44, R: 4, T: 10, B: 28 };
const monthsOf = (d) => d.months.length >= 3 ? d.months : d.spark; // a short range still shows a year of context
function chartSvg(s, width, H) {
  const { L, R, T, B } = G, w = Math.max(220, width), pw = w - L - R, ph = H - T - B, slot = pw / s.length, bw = Math.min(36, slot * 0.6);
  const hi = Math.max(0, ...s.map((x) => x.revenue)), step = nice(hi / 3 || 1), top = Math.ceil(hi / step) * step || step;
  const y = (v) => T + ph - v / top * ph, ticks = []; for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  const every = Math.max(1, Math.ceil(s.length / Math.max(2, Math.floor(pw / 44))));
  return { slot, svg: `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" aria-hidden="true" focusable="false">
    <rect class="band" x="0" y="${T}" width="${slot}" height="${ph}" rx="4" visibility="hidden"/>
    ${ticks.map((v) => `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`).join('')}
    ${s.map((x, i) => i % every ? '' : `<text class="tick" x="${L + (i + 0.5) * slot}" y="${H - 8}" text-anchor="middle">${monthShort(x.month)}</text>`).join('')}
    ${s.map((x, i) => { const h = ph - (y(x.revenue) - T); return h < 0.5 ? '' : `<rect class="col" x="${L + i * slot + (slot - bw) / 2}" y="${y(x.revenue)}" width="${bw}" height="${h}" rx="3"/>`; }).join('')}
  </svg>` };
}
const chartSummary = (s) => {
  const best = s.reduce((a, x) => (x.revenue > a.revenue ? x : a), s[0]);
  return `Revenue kept by month, ${monthName(s[0].month)} to ${monthName(s[s.length - 1].month)}. Highest: ${monthName(best.month)}, ${egp(best.revenue)}.`;
};
function monthsPanel(d) {
  const s = monthsOf(d), any = s.some((x) => x.revenue);
  return `<section class="card dash-panel" aria-labelledby="dk-m"><div class="dash-ph"><h2 id="dk-m">Revenue by month</h2>
      <span class="small muted">${monthName(s[0].month, 'short')} to ${monthName(s[s.length - 1].month, 'short')}</span></div>
    ${any ? `<div class="chartbox"><div id="mchart" class="mchart" data-months="${s.length}" tabindex="0" role="img" aria-label="${esc(chartSummary(s))} Use the arrow keys to read each month."></div><div id="mtip" class="tooltip" hidden></div></div>
      <p class="sr" id="mlive" aria-live="polite"></p>` : '<p class="muted dash-none">No revenue in these months.</p>'}</section>`;
}
function drawChart(d) {
  const box = $('#mchart'); if (!box) return;
  const s = monthsOf(d), { svg, slot } = chartSvg(s, box.clientWidth, Math.max(180, box.clientHeight));
  box.innerHTML = svg;
  const tip = $('#mtip'), band = box.querySelector('.band');
  let at = -1;
  const show = (i) => {
    at = Math.max(0, Math.min(s.length - 1, i)); const m = s[at];
    band.setAttribute('x', G.L + at * slot); band.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const h = document.createElement('div'); h.className = 'tt-h'; h.textContent = monthName(m.month);
    const v = document.createElement('div'); v.textContent = egp(m.revenue); tip.append(h, v); tip.hidden = false;
    const right = G.L + (at + 1) * slot + 6;
    tip.style.left = (right + tip.offsetWidth > box.clientWidth ? Math.max(0, G.L + at * slot - 6 - tip.offsetWidth) : right) + 'px';
    $('#mlive').textContent = `${monthName(m.month)}: ${egp(m.revenue)}`;
  };
  const hide = () => { tip.hidden = true; band.setAttribute('visibility', 'hidden'); };
  box.onpointermove = (e) => { const x = e.clientX - box.getBoundingClientRect().left - G.L; if (x >= 0) show(Math.floor(x / slot)); };
  box.onpointerleave = () => { if (document.activeElement !== box) hide(); };
  box.onfocus = () => show(at < 0 ? s.length - 1 : at);
  box.onblur = hide;
  box.onkeydown = (e) => {
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (k) { e.preventDefault(); show(at + k); } else if (e.key === 'Home') { e.preventDefault(); show(0); } else if (e.key === 'End') { e.preventDefault(); show(s.length - 1); } else if (e.key === 'Escape') hide();
  };
}

// ---------- Tours, ranked by revenue kept ----------
const ran = (t) => t.departures + t.departures_cancelled > 0;
function toursPanel(d, f) {
  const rows = d.tours.filter(ran).sort((a, b) => b.revenue - a.revenue || a.tour.localeCompare(b.tour)).slice(0, 5), max = Math.max(0, ...rows.map((t) => t.revenue));
  const meta = (t) => !t.departures ? 'Cancelled, none ran' : [`${t.fill}% full`, t.score === null ? 'no score yet' : `score ${score1(t.score)}`].join(' · ');
  return `<section class="card dash-panel" aria-labelledby="dk-t"><div class="dash-ph"><h2 id="dk-t">Tours</h2><a class="act small" id="dall" href="${hashOf(f, true)}">All details</a></div>
    ${rows.length ? `<ol class="dash-tours" id="tourlist" aria-label="Tours by revenue kept, most first">${rows.map((t) => `<li data-code="${esc(t.code)}"><a href="#/design/${esc(t.code)}">
      <span class="tn">${esc(t.tour)}</span><span class="tv">${egp(t.revenue)}</span>
      <span class="tb" aria-hidden="true"><span style="--w:${max ? (t.revenue / max).toFixed(4) : 0}"></span></span><span class="tm">${meta(t)}</span></a></li>`).join('')}</ol>`
      : '<p class="muted dash-none">No departures in this period.</p>'}</section>`;
}

// ---------- Details page ----------
const COLS = [
  ['tour', 'Tour', 'text'], ['departures', 'Departures', 'num'], ['guests', 'Guests', 'num'], ['fill', 'Fill', 'num'], ['revenue', 'Revenue kept', 'num'],
  ['cost', 'Costs', 'num', 'costs'], ['profit', 'Profit', 'num', 'costs'], ['margin', 'Margin', 'num', 'costs'], ['score', 'Score', 'num'], ['cancelled', 'Cancelled bookings', 'num'],
];
const known = (t) => t.costs === 'all';
const sortVal = (t, k) => ['cost', 'profit', 'margin'].includes(k) && !known(t) ? null : k === 'tour' ? t.tour : t[k];
function sorted(tours) {
  const { key, dir } = sortBy;
  return [...tours].sort((a, b) => {
    const x = sortVal(a, key), y = sortVal(b, key);
    if (x === null && y === null) return a.tour.localeCompare(b.tour);
    if (x === null) return 1; if (y === null) return -1; // no figure goes last either way
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || a.tour.localeCompare(b.tour);
  });
}
const none = '<span class="muted">None</span>';
function tourTable(d) {
  const costs = d.tours.some(known), cols = COLS.filter((c) => !c[3] || costs);
  const cell = (t, k) => {
    if (k === 'fill') return t.fill === null ? none : t.fill + '%';
    if (k === 'score') return t.score === null ? none : `${score1(t.score)} <span class="small muted">(${t.scores})</span>`;
    if (k === 'revenue') return egp(t.revenue);
    if (['cost', 'profit', 'margin'].includes(k)) return !t.departures ? none : !known(t) ? '<span class="muted">Not known</span>' : k === 'margin' ? (t.margin === null ? none : t.margin + '%') : egp(t[k]);
    if (k === 'departures') return num(t.departures) + (t.departures_cancelled ? ` <span class="small muted">(${t.departures_cancelled} cancelled)</span>` : '');
    return num(t[k]);
  };
  const label = cols.find(([k]) => k === sortBy.key)?.[1].toLowerCase() || 'revenue kept';
  return `<div class="table-wrap dash-stack"><table class="dash-table" id="tourtable"><caption class="sr">Tours, sorted by ${label}, ${sortBy.dir < 0 ? (sortBy.key === 'tour' ? 'Z to A' : 'highest first') : (sortBy.key === 'tour' ? 'A to Z' : 'lowest first')}</caption>
    <thead><tr>${cols.map(([k, l, t]) => `<th scope="col" class="${t === 'num' ? 'num' : ''}" aria-sort="${sortBy.key === k ? (sortBy.dir < 0 ? 'descending' : 'ascending') : 'none'}"><button type="button" class="sortbtn" data-sort="${k}" id="sort-${k}">${l}<span class="arr" aria-hidden="true">${sortBy.key === k ? (sortBy.dir < 0 ? '▼' : '▲') : '↕'}</span></button></th>`).join('')}</tr></thead>
    <tbody>${sorted(d.tours).map((t) => `<tr data-code="${esc(t.code)}"><th scope="row"><a href="#/design/${esc(t.code)}">${esc(t.tour)}</a> <span class="small muted">${esc(t.tour_type)}</span></th>
      ${cols.slice(1).map(([k, l]) => `<td class="num" data-label="${l}"><span>${cell(t, k)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function monthTable(d) {
  const pro = d.kpis.current.costs === 'all', c = d.kpis.current;
  const row = (h, x, cls = '') => `<tr class="${cls}"><th scope="row">${h}</th><td class="num" data-label="Departures"><span>${num(x.departures)}</span></td><td class="num" data-label="Guests"><span>${num(x.guests)}</span></td>
    <td class="num" data-label="Fill"><span>${x.fill === null ? none : x.fill + '%'}</span></td><td class="num" data-label="Revenue kept"><span>${egp(x.revenue)}</span></td>${pro ? `<td class="num" data-label="Profit"><span>${egp(x.profit)}</span></td>` : ''}</tr>`;
  return `<div class="table-wrap dash-stack"><table class="dash-table" id="monthtable"><caption class="sr">Figures by the month each departure starts</caption>
    <thead><tr><th scope="col">Month</th><th scope="col" class="num">Departures</th><th scope="col" class="num">Guests</th><th scope="col" class="num">Fill</th><th scope="col" class="num">Revenue kept</th>${pro ? '<th scope="col" class="num">Profit</th>' : ''}</tr></thead>
    <tbody>${d.months.map((m) => row(monthName(m.month), m)).join('')}${d.months.length > 1 ? row('Total', c, 'total') : ''}</tbody></table></div>`;
}
function riskTable(d) {
  const r = d.at_risk.trips;
  if (!r.length) return '<p class="muted">None. Every departure in the next 30 days has its minimum.</p>';
  return `<div class="table-wrap dash-stack"><table class="dash-table" id="risktable"><caption class="sr">Departures in the next 30 days below their minimum, those to decide first</caption>
    <thead><tr><th scope="col">Departure</th><th scope="col" class="num">Booked</th><th scope="col" class="num">Minimum</th><th scope="col">Decision</th></tr></thead>
    <tbody>${r.map((t) => `<tr><th scope="row"><a href="#/departures/${esc(t.trip_id)}">${esc(t.tour)}, ${day(t.start_date)}</a></th>
      <td class="num" data-label="Booked"><span>${num(t.booked)}</span></td><td class="num" data-label="Minimum"><span>${num(t.min_travellers)}</span></td>
      <td data-label="Decision"><span>${t.decide_now ? '<span class="chip red">Decide now</span>' : `By ${short(t.check_date)}`}</span></td></tr>`).join('')}</tbody></table></div>`;
}
function summary(d) {
  const c = d.kpis.current, profit = c.costs === 'all';
  const items = [
    ['Revenue kept', egp(c.revenue)], ['Profit', profit ? `${egp(c.profit)}${c.margin === null ? '' : ` <span class="small muted">(${c.margin}%)</span>`}` : '<span class="muted">Not known</span>'],
    ['Paid bookings', num(c.bookings)], ['Cancellation rate', c.cancel_rate === null ? none : `${c.cancel_rate}% <span class="small muted">(${num(c.cancelled)} of ${num(c.bookings)})</span>`],
    ['Departures run', num(c.departures)], ['Departures cancelled', num(c.departures_cancelled)],
    ['Guests', num(c.guests)], ['Guest score', c.score === null ? none : `${score1(c.score)} of 5 <span class="small muted">(${plural(c.scores, 'score')})</span>`],
  ];
  const note = profit || c.costs === null ? '' : c.costs === 'none' ? 'Profit shows once trip costs are recorded in each departure\'s preparation checklist.'
    : `Profit shows once every departure has its trip costs: ${num(c.departures_costed)} of ${num(c.departures)} recorded.`;
  return `<section class="card" aria-labelledby="dk-sum"><div class="dash-ph"><h2 id="dk-sum">Summary</h2><span class="small muted" id="drange">${span(d.range.from, d.range.to)}</span></div>
    <dl class="dash-dl">${items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${note ? `<p class="small muted" id="dprofit">${note} <a href="#/departures">Tour management</a></p>` : ''}</section>`;
}
function details(d) {
  return `${summary(d)}
    <section class="card" aria-labelledby="dk-risk"><div class="dash-ph"><h2 id="dk-risk">Departures at risk</h2><span class="small muted">Next 30 days, all tours</span></div>${riskTable(d)}</section>
    <section class="card" id="tours" aria-labelledby="dk-tours"><div class="dash-ph"><h2 id="dk-tours">Tours</h2><span class="small muted">Select a heading to sort</span></div>
      ${d.tours.length ? tourTable(d) : '<p class="muted">No tours for this filter.</p>'}</section>
    <section class="card" aria-labelledby="dk-mon"><h2 id="dk-mon">By month</h2>${monthTable(d)}</section>`;
}

// ---------- Page ----------
const page = (d, f, det) => `<div class="dash${det ? ' dash-details' : ''}" data-dash="${esc(location.hash)}">${head(f, det)}
  ${det ? details(d) : `${attention(d)}${figures(d)}<div class="dash-row">${monthsPanel(d)}${toursPanel(d, f)}</div>`}</div>`;
const skeleton = (f, det) => `<div class="dash" aria-busy="true">${head(f, det)}<p class="sr" role="status">Loading the figures</p>
  ${det ? '' : `<div class="dash-kpis">${'<div class="card skel" aria-hidden="true"><span class="sk-l short"></span><span class="sk-l"></span><span class="sk-l"></span></div>'.repeat(4)}</div>`}
  <div class="dash-row">${'<div class="card skel" aria-hidden="true"><span class="sk-l short"></span><span class="sk-l"></span><span class="sk-l"></span><span class="sk-l"></span></div>'.repeat(det ? 1 : 2)}</div></div>`;

function wire(d, f, det, retry) {
  $('#dper').addEventListener('change', (e) => go({ ...f, p: e.target.value }, det, 'dper'));
  $('#dtype').addEventListener('change', (e) => go({ ...f, type: e.target.value }, det, 'dtype'));
  if (retry) $('#dretry')?.addEventListener('click', retry);
  // "All details" opens the Details page at its tours table.
  $('#dall')?.addEventListener('click', (e) => { e.preventDefault(); refocus = 'dk-tours'; location.hash = hashOf(f, true); });
  if (!d) return;
  if (det) wireSort(d); else drawChart(d);
}
function wireSort(d) {
  document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    sortBy = sortBy.key === k ? { key: k, dir: -sortBy.dir } : { key: k, dir: k === 'tour' ? 1 : -1 };
    $('#tourtable').closest('.table-wrap').outerHTML = tourTable(d); wireSort(d); $('#sort-' + k).focus();
  }));
}

addEventListener('resize', () => { clearTimeout(wire.t); wire.t = setTimeout(() => { if (last && $('#mchart')) drawChart(last); }, 150); });

// ctx: the console's shell, pane and page-scoped call, from staff.js. sub: 'details' for the Details page.
export async function dashboard(ctx, qs, sub) {
  const { shell, pane, call } = ctx, f = filters(qs), det = sub === 'details';
  const host = document.querySelector('#pane [data-dash]');
  // A filter change keeps the page in place, dimmed, until the new figures arrive; the first visit shows the page's outline.
  if (host && host.classList.contains('dash-details') === det) { host.classList.add('busy'); host.setAttribute('aria-busy', 'true'); }
  else shell('dashboard', skeleton(f, det), det ? 'Dashboard details' : 'Dashboard');
  let d;
  try { d = await call('GET', '/staff/dashboard?' + new URLSearchParams({ from: f.from, to: f.to, ...(f.type ? { type: f.type } : {}) })); }
  catch (err) {
    if (err.cancelled || err.status === 401) throw err;
    const msg = err.status === 400 ? notice(err.message)
      : '<div class="note bad row spread" role="alert"><span>The figures could not be loaded.</span><button type="button" class="btn ghost" id="dretry">Try again</button></div>';
    if (!pane(`<div class="dash${det ? ' dash-details' : ''}" data-dash="${esc(location.hash)}">${head(f, det)}${msg}</div>`)) return;
    wire(null, f, det, () => dashboard(ctx, qs, sub)); return;
  }
  last = d;
  if (!pane(page(d, f, det))) return;
  wire(d, f, det);
  if (refocus) { const el = document.getElementById(refocus); refocus = null; if (el) { if (!el.matches('a, button, select, input, [tabindex]')) el.setAttribute('tabindex', '-1'); el.focus(); } }
}
