// ---------- Business dashboard: the managing director's home page ----------
// Built from the four questions he comes with (review of 7 Dec):
//   1. What needs me now?                     -> "Needs you now": departures at risk, approvals waiting, reviews to answer.
//   2. How is the business doing in this range? -> four key figures (five once trip costs are recorded), compared only when there are earlier figures.
//   3. Which tours do well, which do not?       -> the tour scorecard: revenue kept per tour as labelled bars, fill and score beside; a sortable table on request.
//   4. Is it going up or down?                  -> the trend: revenue kept by month (long ranges) or by week (short ones); a table on request.
// The weekly service summary stays its own page and is linked from "Needs you now".
import { $, esc, egp, day, notice, setErr } from './common.js';

const PRESETS = [['month', 'This month'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['12m', 'Last 12 months'], ['year', 'This year'], ['custom', 'Custom']];
const BYS = [['week', 'By week'], ['month', 'By month']];
const TYPES = [['', 'All tours'], ['Safari', 'Safari'], ['Health', 'Health']];
const LEDE = 'What needs you now, and how tours, guests and revenue are doing.';
const AUTO_MONTH_DAYS = 56; // ranges longer than 8 weeks open by month: a few departures a month leave most weekly columns empty
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const plus = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const validIso = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') && !Number.isNaN(Date.parse(x + 'T00:00:00Z')) && new Date(x + 'T00:00:00Z').toISOString().startsWith(x);
const num = (n) => Number(n || 0).toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
const short = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const withYear = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// "9 Sept to 7 Dec 2026", or "20 Dec 2025 to 7 Jan 2026" across a year.
const span = (a, b) => a.slice(0, 4) === b.slice(0, 4) ? `${short(a)} to ${withYear(b)}` : `${withYear(a)} to ${withYear(b)}`;
const monthName = (ym, len = 'long') => new Date(ym + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: len, year: 'numeric', timeZone: 'UTC' });
const lastDay = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
// Amounts on axes and bar ends: in full under 10,000, compact above (57K, 1.5M).
const compact = (n) => { const a = Math.abs(n); return a >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : a >= 1e4 ? Math.round(n / 1e3) + 'K' : num(n); };
const scoreText = (s) => s === null ? null : s.toFixed(1);

let sortBy = { key: 'revenue', dir: -1 };
let showTourTable = false;
let showTrendTable = false;
let refocus = null; // the control the person used, focused again after the page repaints
let last = null; // the last figures drawn, for redrawing the chart when the window changes size

// ---------- Filters, kept in the address ----------
// #/dashboard?p=month|30|90|12m|year or ?from=...&to=..., plus &type=Safari|Health, plus &by=week|month only when chosen
// (otherwise the trend groups by month for ranges over 8 weeks and by week for shorter ones).
function filters(qs) {
  const u = new URLSearchParams(qs), today = cairoToday();
  const type = ['Safari', 'Health'].includes(u.get('type')) ? u.get('type') : '';
  const by = ['week', 'month'].includes(u.get('by')) ? u.get('by') : '';
  let p = u.get('p') || (u.get('from') || u.get('to') ? 'custom' : '90');
  if (!PRESETS.some(([k]) => k === p)) p = '90';
  const f = { p, type, by };
  if (p === 'month') return { ...f, from: today.slice(0, 8) + '01', to: today };
  if (p === '30') return { ...f, from: plus(today, -29), to: today };
  // The last 12 months: this month and the 11 whole months before it.
  if (p === '12m') { const [y, m] = today.split('-').map(Number); return { ...f, from: new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10), to: today }; }
  if (p === 'year') return { ...f, from: today.slice(0, 4) + '-01-01', to: today };
  if (p === 'custom') return { ...f, from: u.get('from') || plus(today, -89), to: u.get('to') || today };
  return { ...f, from: plus(today, -89), to: today };
}
const isDefault = (f) => f.p === '90' && !f.type && !f.by;
const hashOf = (f) => '#/dashboard' + (isDefault(f) ? '' : '?' + new URLSearchParams({ ...(f.p === 'custom' ? { from: f.from, to: f.to } : { p: f.p }), ...(f.type ? { type: f.type } : {}), ...(f.by ? { by: f.by } : {}) }));
const go = (f, focusId) => { refocus = focusId; const h = hashOf(f); if (location.hash === h || (h === '#/dashboard' && location.hash === '#/dashboard?')) { refocus = null; return; } location.hash = h; };
const byOf = (f, d) => f.by || (d.range.days > AUTO_MONTH_DAYS ? 'month' : 'week');

function filterBar(f, d) {
  return `<form class="dash-filters" id="dfilter" novalidate aria-label="Filters">
    <div class="field"><span class="lbl" id="dk-rl">Date range</span><div class="dseg" role="group" aria-labelledby="dk-rl">${PRESETS.map(([k, l]) => `<button type="button" class="segbtn" id="pre-${k}" data-preset="${k}" aria-pressed="${f.p === k}">${l}</button>`).join('')}</div></div>
    <div class="field"><label for="dtype">Tour type</label><select id="dtype">${TYPES.map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <button type="button" class="btn ghost" id="dreset" ${isDefault(f) ? 'disabled aria-describedby="dreset-h"' : ''}>Reset</button>
    ${isDefault(f) ? '<span class="sr" id="dreset-h">The filters are already at the last 90 days, all tours.</span>' : ''}
    ${d ? `<p class="dash-range" id="drange"><span class="muted">Showing</span> <b>${span(d.range.from, d.range.to)}</b></p>` : ''}
    <div class="dash-custom" id="dcustom" ${f.p === 'custom' ? '' : 'hidden'}>
      <div class="field"><label for="dfrom">From</label><input id="dfrom" type="date" value="${esc(f.from)}"><span class="err" id="dfrom-e" hidden></span></div>
      <div class="field"><label for="dto">To</label><input id="dto" type="date" value="${esc(f.to)}"><span class="err" id="dto-e" hidden></span></div>
      <button class="btn" type="submit" id="dapply">Show</button></div>
  </form>`;
}
const head = () => `<div class="row spread phead"><h1>Dashboard</h1></div><p class="muted">${LEDE}</p>`;

// ---------- 1. Needs you now: not narrowed by the filters ----------
function needs(d) {
  const r = d.at_risk.trips, n = d.needs, SHOW = 4;
  const risk = `<div class="dash-need dash-need-risk" id="needs-risk"><h3>Departures at risk</h3>
    ${r.length ? `<p class="small muted">${plural(r.length, 'departure')} in the next 30 days ${r.length === 1 ? 'has' : 'have'} fewer guests than the tour's minimum.</p>
      <ul class="dash-risk">${r.slice(0, SHOW).map((t) => `<li><a href="#/departures/${esc(t.trip_id)}"><b>${esc(t.tour)}</b>, ${day(t.start_date)}</a>
        <span class="small">${num(t.booked)} of ${num(t.min_travellers)} booked, ${num(t.short_by)} short</span>
        ${t.decide_now ? '<span class="chip red">Decide now</span>' : `<span class="chip grey">Cut-off ${short(t.check_date)}</span>`}</li>`).join('')}</ul>
      <a class="small act" href="#/departures?min=1">${r.length > SHOW ? `See all ${num(r.length)} in Tour management` : 'Open in Tour management'}</a>`
      : '<p class="dash-ok">None. Every departure in the next 30 days has its minimum.</p>'}</div>`;
  const count = (id, title, value, none, href, link) => `<div class="dash-need" id="${id}"><h3>${title}</h3>
    ${value ? `<p class="dash-count"><b>${num(value)}</b> <span class="small muted">waiting</span></p>` : `<p class="dash-ok">${none}</p>`}
    <a class="small act" href="${href}">${link}</a></div>`;
  return `<section class="card dash-needs" aria-labelledby="dk-n"><div class="row spread"><div><h2 id="dk-n">Needs you now</h2>
      <p class="small muted">Today, for every tour and date.</p></div>
      <a class="small act dash-week" id="needs-week" href="#/week"><span>This week's service summary</span>${n.week_unread ? '<span class="chip">Ready to read</span>' : ''}</a></div>
    <div class="dash-needs-grid">${risk}
      ${count('needs-approvals', 'Approvals waiting', n.approvals, 'Nothing waiting for your approval.', '#/approvals', 'Open approvals')}
      ${count('needs-reviews', 'Reviews to answer', n.reviews, 'Every public review has a reply.', '#/reviews', 'Open reviews')}</div></section>`;
}

// ---------- 2. Key figures: change in words, only against earlier figures ----------
function change(cur, prev, kind, betterUp = true) {
  if (cur === null || prev === null) return null;
  let diff, size;
  if (kind === 'points') { diff = cur - prev; size = plural(Math.abs(diff), 'point'); }
  else if (kind === 'score') { diff = Math.round(10 * (cur - prev)) / 10; size = Math.abs(diff).toFixed(1); }
  else { if (prev === 0) return null; diff = cur - prev; size = Math.round(Math.abs(100 * diff / prev)) + '%'; } // no "growth" from nothing
  if (diff === 0) return { text: 'No change', cls: 'flat' };
  return { text: `${diff > 0 ? 'Up' : 'Down'} ${size}`, cls: (diff > 0) === betterUp ? 'good' : 'bad', arrow: diff > 0 ? '▲' : '▼' };
}
const hadEarlier = (d) => d.kpis.previous.departures + d.kpis.previous.departures_cancelled > 0;

function figures(d) {
  const c = d.kpis.current, p = d.kpis.previous, earlier = hadEarlier(d), profit = c.costs === 'all';
  const ch = (...a) => earlier ? change(...a) : null;
  const list = [
    ['revenue', 'Revenue kept', egp(c.revenue), ch(c.revenue, p.revenue, 'amount'), 'Paid bookings, less refunds'],
    ['guests', 'Guests', num(c.guests), ch(c.guests, p.guests, 'amount'),
      c.departures ? `Seats ${c.fill}% full on average, over ${plural(c.departures, 'departure')}` : 'No departures ran'],
    ['score', 'Average guest score', c.score === null ? 'None yet' : `${scoreText(c.score)} of 5`, ch(c.score, p.score, 'score'), c.scores ? `From ${plural(c.scores, 'guest score')}` : 'Guests score a trip in the app after it ends'],
    ['cancel', 'Cancellation rate', c.cancel_rate === null ? 'None yet' : c.cancel_rate + '%', ch(c.cancel_rate, p.cancel_rate, 'points', false),
      c.bookings ? `${num(c.cancelled)} of ${plural(c.bookings, 'paid booking')} cancelled` : 'No paid bookings'],
    ...(profit ? [['profit', 'Profit', egp(c.profit), p.costs === 'all' ? ch(c.profit, p.profit, 'amount') : null, `${c.margin === null ? 'No revenue' : c.margin + '% margin'}, after ${egp(c.cost)} of trip costs`]] : []),
  ];
  const vs = `on the ${d.range.days} days before`;
  const compare = earlier ? `Changes compare with the ${d.range.days} days before, ${span(d.previous.from, d.previous.to)}.`
    : `No departures started in the ${d.range.days} days before (${span(d.previous.from, d.previous.to)}), so there is nothing to compare with yet.`;
  const missing = c.costs === 'none' ? `Profit shows here once trip costs are recorded. Add them in each departure's preparation checklist in Tour management.`
    : c.costs === 'some' ? `Profit shows here once every departure has its trip costs. ${num(c.departures_costed)} of ${plural(c.departures, 'departure')} in this range have them; add the rest in each departure's preparation checklist.` : '';
  return `<section class="card" aria-labelledby="dk-k"><div><h2 id="dk-k">Key figures</h2><p class="small muted" id="dcompare">Departures that started in the range. ${compare}</p></div>
    <ul class="dash-kpis${list.length === 5 ? ' five' : ''}" aria-label="Key figures">${list.map(([k, l, v, c2, sub]) => `<li class="dash-kpi" data-k="${k}"><span class="kl">${l}</span><b>${v}</b>
      ${c2 ? `<span class="delta ${c2.cls}">${c2.arrow ? `<span aria-hidden="true">${c2.arrow}</span> ` : ''}${c2.text}${c2.arrow ? `<span class="sr"> ${vs}</span>` : ''}</span>` : ''}<span class="small muted">${sub}</span></li>`).join('')}</ul>
    ${missing ? `<p class="dash-hint" id="dprofit"><span>${missing}</span> <a class="act small" href="#/departures">Open Tour management</a></p>` : ''}</section>`;
}

// ---------- 3. Tour scorecard ----------
const COLS = [
  ['tour', 'Tour', 'text'], ['departures', 'Departures', 'num'], ['guests', 'Guests', 'num'], ['fill', 'Fill', 'num'], ['revenue', 'Revenue kept', 'num'],
  ['profit', 'Profit', 'num', 'costs'], ['margin', 'Margin', 'num', 'costs'], ['score', 'Score', 'num'], ['cancelled', 'Cancelled bookings', 'num'],
];
const known = (t) => t.costs === 'all';
const sortVal = (t, k) => (k === 'profit' || k === 'margin') && !known(t) ? null : k === 'tour' ? t.tour : t[k];
function sorted(tours, by = sortBy) {
  const { key, dir } = by;
  return [...tours].sort((a, b) => {
    const x = sortVal(a, key), y = sortVal(b, key);
    if (x === null && y === null) return a.tour.localeCompare(b.tour);
    if (x === null) return 1; if (y === null) return -1; // no figure goes last either way
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || a.tour.localeCompare(b.tour);
  });
}
const ran = (t) => t.departures + t.departures_cancelled > 0;
const tourMeta = (t) => !t.departures ? (t.departures_cancelled ? `${plural(t.departures_cancelled, 'departure')} cancelled, none ran` : 'No departures in this range')
  : [`${t.fill}% full`, t.score === null ? 'no scores yet' : `scored ${scoreText(t.score)} of 5 (${plural(t.scores, 'score')})`, plural(t.departures, 'departure')].join(', ');

function scoreChart(d) {
  const rows = sorted(d.tours, { key: 'revenue', dir: -1 }), max = Math.max(0, ...rows.map((t) => t.revenue));
  return `<ol class="dash-score" id="scorechart" aria-label="Revenue kept per tour, most first">${rows.map((t) => `<li data-code="${esc(t.code)}">
      <a class="nm" href="#/design/${esc(t.code)}"><span class="tn">${esc(t.tour)}</span><span class="small muted">${esc(t.tour_type)}</span></a>
      <span class="bar">${ran(t) ? `<span class="fill" style="--w:${max ? (t.revenue / max).toFixed(4) : 0}"></span><b class="val">${egp(t.revenue)}</b>` : ''}</span>
      <span class="meta small">${tourMeta(t)}</span></li>`).join('')}</ol>`;
}
function scoreSummary(d) {
  const rows = d.tours.filter((t) => t.departures), c = d.kpis.current;
  if (!rows.length) return 'No tour had a departure in this range.';
  const top = sorted(rows, { key: 'revenue', dir: -1 })[0], scored = rows.filter((t) => t.scores), best = scored.length > 1 ? sorted(scored, { key: 'score', dir: -1 }) : [];
  return `${esc(top.tour)} kept the most, ${egp(top.revenue)} of ${egp(c.revenue)}.${best.length ? ` Guests scored ${esc(best[0].tour)} highest (${scoreText(best[0].score)} of 5) and ${esc(best[best.length - 1].tour)} lowest (${scoreText(best[best.length - 1].score)}).` : ''}`;
}
function tourTable(d) {
  const costs = d.tours.some(known), cols = COLS.filter((c) => !c[3] || costs);
  const cell = (t, k) => {
    if (k === 'fill') return t.fill === null ? '<span class="muted">None</span>' : t.fill + '%';
    if (k === 'score') return t.score === null ? '<span class="muted">None</span>' : `${scoreText(t.score)} <span class="small muted">(${t.scores})</span>`;
    if (k === 'revenue') return egp(t.revenue);
    if (k === 'profit') return !t.departures ? '<span class="muted">None</span>' : known(t) ? egp(t.profit) : '<span class="muted">Costs not recorded</span>';
    if (k === 'margin') return !t.departures ? '<span class="muted">None</span>' : t.margin === null ? '<span class="muted">Not known</span>' : t.margin + '%';
    if (k === 'departures') return num(t.departures) + (t.departures_cancelled ? ` <span class="small muted">(${t.departures_cancelled} cancelled)</span>` : '');
    return num(t[k]);
  };
  const label = cols.find(([k]) => k === sortBy.key)[1].toLowerCase();
  return `<div class="table-wrap dash-stack"><table class="dash-table" id="tourtable"><caption class="sr">Tours, sorted by ${label}, ${sortBy.dir < 0 ? (sortBy.key === 'tour' ? 'Z to A' : 'highest first') : (sortBy.key === 'tour' ? 'A to Z' : 'lowest first')}</caption>
    <thead><tr>${cols.map(([k, l, t]) => `<th scope="col" class="${t === 'num' ? 'num' : ''}" aria-sort="${sortBy.key === k ? (sortBy.dir < 0 ? 'descending' : 'ascending') : 'none'}"><button type="button" class="sortbtn" data-sort="${k}" id="sort-${k}">${l}<span class="arr" aria-hidden="true">${sortBy.key === k ? (sortBy.dir < 0 ? '▼' : '▲') : '↕'}</span></button></th>`).join('')}</tr></thead>
    <tbody>${sorted(d.tours).map((t) => `<tr data-code="${esc(t.code)}"><th scope="row"><a href="#/design/${esc(t.code)}">${esc(t.tour)}</a> <span class="small muted">${esc(t.tour_type)}</span></th>
      ${cols.slice(1).map(([k, l]) => `<td class="num" data-label="${l}"><span>${cell(t, k)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function scorecard(d) {
  return `<section class="card" aria-labelledby="dk-s"><div class="row spread"><div><h2 id="dk-s">Tour scorecard</h2>
      <p class="small muted">Revenue kept per tour, with how full its departures were and how guests scored them.</p></div>
      <button type="button" class="btn ghost small" id="stoggle" aria-pressed="${showTourTable}" aria-controls="sview">${showTourTable ? 'Show as chart' : 'Show as table'}</button></div>
    <p id="ssum">${scoreSummary(d)}</p>
    <div id="sview">${d.tours.length ? (showTourTable ? `<p class="small muted">Select a column heading to sort.${d.tours.some(known) ? '' : ' Profit and margin appear once trip costs are recorded.'}</p>${tourTable(d)}` : scoreChart(d)) : '<p class="muted">No tours on sale for this filter.</p>'}</div></section>`;
}

// ---------- 4. Trend: columns of revenue kept (and profit, once every departure has its costs) ----------
const nice = (max) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)), f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
const G = { H: 260, L: 52, R: 8, T: 22, B: 34 };
// A column with a 4px rounded data end, square at the zero baseline (downwards for a loss).
const column = (x, y0, y1, w) => {
  const h = Math.abs(y1 - y0); if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  return y1 < y0 ? `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
};
const geom = (series, width, pro) => {
  const w = Math.max(240, width), pw = w - G.L - G.R, n = series.length, slot = pw / n;
  const gw = Math.min(pro ? 56 : 40, slot * 0.7), bw = pro ? Math.max(1, (gw - 2) / 2) : gw;
  return { w, pw, n, slot, gw, bw, x0: (i) => G.L + i * slot + (slot - gw) / 2, cx: (i) => G.L + (i + 0.5) * slot };
};
function trendOf(d, by) {
  const series = by === 'month'
    ? d.months.map((m, i) => ({ ...m, label: new Date(m.month + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) + (i === 0 || m.month.endsWith('-01') ? ' ' + m.month.slice(0, 4) : ''),
      head: monthName(m.month) + (m.from !== m.month + '-01' || m.to !== lastDay(m.month) ? ` (${short(m.from)} to ${short(m.to)} only)` : '') }))
    : d.series.map((w) => ({ ...w, label: short(w.week), head: `Week of ${withYear(w.week)}` }));
  return { series, by, pro: d.kpis.current.costs === 'all' };
}
function trendSvg(tr, width) {
  const s = tr.series, { H, L, R, T, B } = G, g = geom(s, width, tr.pro), ph = H - T - B;
  const hi = Math.max(0, ...s.map((x) => Math.max(x.revenue, tr.pro ? x.profit : 0))), lo = Math.min(0, ...s.map((x) => (tr.pro ? x.profit : 0)));
  const step = nice((hi - lo) / 4 || 1), top = Math.ceil(hi / step) * step || step, bot = Math.floor(lo / step) * step;
  const y = (v) => T + ph - (v - bot) / (top - bot) * ph;
  const ticks = []; for (let v = bot; v <= top + step / 2; v += step) ticks.push(v);
  // Axis labels thin out to one every ~64 px; values sit on the columns when each has room for its label.
  const every = Math.max(1, Math.ceil(g.n / Math.max(2, Math.floor(g.pw / 64)))), onBars = g.slot >= 46;
  return `<svg width="${g.w}" height="${H}" viewBox="0 0 ${g.w} ${H}" aria-hidden="true" focusable="false">
    <rect class="band" x="0" y="${T}" width="${g.slot}" height="${ph}" rx="4" visibility="hidden"/>
    ${ticks.map((v) => `<line class="grid${v === 0 ? ' zero' : ''}" x1="${L}" x2="${g.w - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`).join('')}
    ${s.map((x, i) => i % every ? '' : `<text class="tick xl" x="${g.cx(i)}" y="${H - 10}" text-anchor="middle">${esc(x.label)}</text>`).join('')}
    ${s.map((x, i) => `<path class="col rev" d="${column(g.x0(i), y(0), y(x.revenue), g.bw)}"/>${tr.pro ? `<path class="col pro" d="${column(g.x0(i) + g.bw + 2, y(0), y(x.profit), g.bw)}"/>` : ''}
      ${onBars && x.revenue > 0 ? `<text class="vl" x="${g.x0(i) + g.bw / 2}" y="${y(x.revenue) - 6}" text-anchor="middle">${compact(x.revenue)}</text>` : ''}`).join('')}
    <line class="grid zero" x1="${L}" x2="${g.w - R}" y1="${y(0)}" y2="${y(0)}"/>
  </svg>`;
}
const fillText = (x) => x.fill === null ? 'no departures' : `${x.fill}% full`;
function trendSummary(d, tr) {
  const s = tr.series, unit = tr.by;
  const best = s.reduce((a, x) => (x.revenue > a.revenue ? x : a), s[0]);
  return `Revenue kept${tr.pro ? ' and profit' : ''} by ${unit}, ${plural(s.length, unit)}. The best ${unit} was ${best.head.replace(/^Week of /, 'the week of ')}, with ${egp(best.revenue)} from ${plural(best.guests, 'guest')} (${fillText(best)}).`;
}
function drawTrend(d, tr) {
  const box = $('#trend'); if (!box) return;
  box.innerHTML = trendSvg(tr, box.clientWidth);
  const svg = box.querySelector('svg'), tip = $('#trendtip'), g = geom(tr.series, box.clientWidth, tr.pro), n = g.n;
  let at = -1;
  const line = (cls, value, label) => {
    const row = document.createElement('div'); row.className = 'tt-r';
    const key = document.createElement('span'); key.className = 'key ' + cls; key.setAttribute('aria-hidden', 'true');
    const v = document.createElement('b'); v.textContent = value;
    const l = document.createElement('span'); l.textContent = label; row.append(key, v, l); return row;
  };
  const show = (i) => {
    at = Math.max(0, Math.min(n - 1, i)); const s = tr.series[at], band = svg.querySelector('.band');
    band.setAttribute('x', G.L + at * g.slot); band.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const h = document.createElement('div'); h.className = 'tt-h'; h.textContent = s.head; tip.append(h);
    tip.append(line('rev', egp(s.revenue), 'Revenue kept')); if (tr.pro) tip.append(line('pro', egp(s.profit), 'Profit'));
    const sub = document.createElement('div'); sub.className = 'tt-s';
    sub.textContent = `${plural(s.guests, 'guest')}, ${plural(s.departures, 'departure')}${s.fill === null ? '' : `, ${s.fill}% full`}`; tip.append(sub);
    tip.hidden = false;
    const right = G.L + (at + 1) * g.slot + 8;
    tip.style.left = (right + tip.offsetWidth > box.clientWidth ? Math.max(0, G.L + at * g.slot - 8 - tip.offsetWidth) : right) + 'px';
    $('#trendlive').textContent = `${s.head}: revenue kept ${egp(s.revenue)}${tr.pro ? `, profit ${egp(s.profit)}` : ''}, ${plural(s.guests, 'guest')}, ${fillText(s)}.`;
  };
  const hide = () => { tip.hidden = true; svg.querySelector('.band').setAttribute('visibility', 'hidden'); };
  box.onpointermove = (e) => { const x = e.clientX - box.getBoundingClientRect().left - G.L; if (x < 0) return; show(Math.floor(x / g.slot)); };
  box.onpointerleave = () => { if (document.activeElement !== box) hide(); };
  box.onfocus = () => show(at < 0 ? n - 1 : at);
  box.onblur = hide;
  box.onkeydown = (e) => {
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (k) { e.preventDefault(); show(at + k); } else if (e.key === 'Home') { e.preventDefault(); show(0); } else if (e.key === 'End') { e.preventDefault(); show(n - 1); } else if (e.key === 'Escape') hide();
  };
}
function trendTable(d, tr) {
  const c = d.kpis.current, many = tr.series.length > 1;
  const row = (h, x, cls = '') => `<tr class="${cls}"><th scope="row">${h}</th><td class="num" data-label="Departures"><span>${num(x.departures)}</span></td><td class="num" data-label="Guests"><span>${num(x.guests)}</span></td>
    <td class="num" data-label="Fill"><span>${x.fill === null ? '<span class="muted">None</span>' : x.fill + '%'}</span></td><td class="num" data-label="Revenue kept"><span>${egp(x.revenue)}</span></td>${tr.pro ? `<td class="num" data-label="Profit"><span>${egp(x.profit)}</span></td>` : ''}</tr>`;
  return `<div class="table-wrap dash-stack"><table class="dash-table" id="trendtable"><caption class="sr">Figures by ${tr.by}, by the ${tr.by} each departure starts</caption>
    <thead><tr><th scope="col">${tr.by === 'month' ? 'Month' : 'Week starting'}</th><th scope="col" class="num">Departures</th><th scope="col" class="num">Guests</th><th scope="col" class="num">Fill</th><th scope="col" class="num">Revenue kept</th>${tr.pro ? '<th scope="col" class="num">Profit</th>' : ''}</tr></thead>
    <tbody>${tr.series.map((x) => row(esc(x.head.replace(/^Week of /, '')), x)).join('')}${many ? row(`All ${plural(tr.series.length, tr.by)}`, c, 'total') : ''}</tbody></table></div>`;
}
function trend(d, f) {
  const by = byOf(f, d), tr = trendOf(d, by);
  return `<section class="card" aria-labelledby="dk-t"><div class="row spread"><div><h2 id="dk-t">Revenue kept by ${by}</h2>
      <p class="small muted">By the ${by} each departure starts, in EGP.${tr.pro ? ' Profit beside it.' : ''}${f.by ? '' : ` Grouped by ${by} for a range this ${by === 'month' ? 'long' : 'short'}.`}</p></div>
      <div class="row"><div class="dseg" role="group" aria-label="Group the trend">${BYS.map(([k, l]) => `<button type="button" class="segbtn" id="by-${k}" data-by="${k}" aria-pressed="${by === k}">${l}</button>`).join('')}</div>
      <button type="button" class="btn ghost small" id="ttoggle" aria-pressed="${showTrendTable}" aria-controls="tview">${showTrendTable ? 'Show as chart' : 'Show as table'}</button></div></div>
    ${!showTrendTable && tr.pro ? '<ul class="legend" aria-label="Legend"><li><span class="key rev" aria-hidden="true"></span>Revenue kept</li><li><span class="key pro" aria-hidden="true"></span>Profit</li></ul>' : ''}
    <p id="tsum">${trendSummary(d, tr)}</p>
    <div id="tview">${showTrendTable ? trendTable(d, tr) : `<div class="chartbox"><div id="trend" class="trend" tabindex="0" role="img" aria-label="${esc(trendSummary(d, tr))}" aria-describedby="trendhelp"></div><div id="trendtip" class="tooltip" hidden></div></div>
      <p class="small muted" id="trendhelp">Point at a ${by}, or focus the chart and use the arrow keys, for its guests and fill.</p><p class="sr" id="trendlive" aria-live="polite"></p>`}</div></section>`;
}

// ---------- Page ----------
function empty(d, f) {
  return `<section class="card dash-empty" id="dempty" aria-labelledby="dk-e"><h2 id="dk-e">No departures in this range</h2>
    <p class="muted">No departure${d.type ? ` of a ${d.type} tour` : ''} started between ${span(d.range.from, d.range.to)}, so there are no figures to show.</p>
    <div class="row">${f.p !== '12m' ? '<button type="button" class="btn" id="e12m">Show the last 12 months</button>' : ''}${!isDefault(f) ? '<button type="button" class="btn ghost" id="ereset">Reset the filters</button>' : ''}</div></section>`;
}
function page(d, f) {
  const c = d.kpis.current, none = !c.departures && !c.departures_cancelled;
  return `<div class="dash" data-dash="${esc(location.hash)}">${head()}${filterBar(f, d)}${needs(d)}
    ${none ? empty(d, f) : `${figures(d)}${scorecard(d)}${trend(d, f)}`}</div>`;
}
const skeleton = () => `<div class="dash" aria-busy="true">${head()}<p class="sr" role="status">Loading the figures</p>
  ${[3, 4, 6, 6].map((n) => `<div class="card skel" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<span class="sk-l${i % 3 === 2 ? ' short' : ''}"></span>`).join('')}</div>`).join('')}</div>`;

function repaint(d, f, focusId) { $('#pane [data-dash]').outerHTML = page(d, f); wire(d, f); if (focusId) $('#' + focusId)?.focus(); }

function wire(d, f, retry) {
  // Filters: a preset, the tour type and Reset apply at once; a custom range applies with Show. A new range drops a chosen grouping.
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.preset;
    if (p === 'custom') { $('#dcustom').hidden = false; document.querySelectorAll('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); $('#dfrom').focus(); return; }
    go({ ...f, p, by: p === f.p ? f.by : '' }, b.id);
  }));
  $('#dtype').addEventListener('change', (e) => go({ ...f, type: e.target.value }, 'dtype'));
  $('#dreset').addEventListener('click', () => go({ p: '90', type: '', by: '' }, 'pre-90'));
  $('#dfilter').addEventListener('submit', (e) => {
    e.preventDefault();
    const from = $('#dfrom').value, to = $('#dto').value;
    const errs = { dfrom: validIso(from) ? '' : 'Pick the first day', dto: !validIso(to) ? 'Pick the last day' : validIso(from) && to < from ? 'The last day cannot be before the first' : '' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    go({ ...f, p: 'custom', from, to, by: '' }, 'dapply');
  });
  if (retry) $('#dretry')?.addEventListener('click', retry);
  if (!d) return;
  $('#e12m')?.addEventListener('click', () => go({ ...f, p: '12m', by: '' }, 'pre-12m'));
  $('#ereset')?.addEventListener('click', () => go({ p: '90', type: '', by: '' }, 'pre-90'));
  $('#stoggle')?.addEventListener('click', () => { showTourTable = !showTourTable; repaint(d, f, 'stoggle'); });
  $('#ttoggle')?.addEventListener('click', () => { showTrendTable = !showTrendTable; repaint(d, f, 'ttoggle'); });
  // By week or by month: kept in the address once chosen, so the choice survives a reload and Back.
  document.querySelectorAll('[data-by]').forEach((b) => b.addEventListener('click', () => { if (b.getAttribute('aria-pressed') !== 'true') go({ ...f, by: b.dataset.by }, b.id); }));
  if ($('#trend')) drawTrend(d, trendOf(d, byOf(f, d)));
  wireSort(d);
}
function wireSort(d) {
  document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    sortBy = sortBy.key === k ? { key: k, dir: -sortBy.dir } : { key: k, dir: k === 'tour' ? 1 : -1 };
    $('#sview .table-wrap').outerHTML = tourTable(d); wireSort(d); $('#sort-' + k).focus();
  }));
}

addEventListener('resize', () => { clearTimeout(wire.t); wire.t = setTimeout(() => { if (last && $('#trend')) drawTrend(last.d, trendOf(last.d, byOf(last.f, last.d))); }, 150); });

// ctx: the console's shell, pane and page-scoped call, from staff.js.
export async function dashboard(ctx, qs) {
  const { shell, pane, call } = ctx, f = filters(qs);
  const host = document.querySelector('#pane [data-dash]');
  // A filter change keeps the page in place, dimmed, until the new figures arrive; the first visit shows the page's outline.
  if (host) { host.classList.add('busy'); host.setAttribute('aria-busy', 'true'); } else shell('dashboard', skeleton(), 'Dashboard');
  let d;
  try { d = await call('GET', '/staff/dashboard?' + new URLSearchParams({ from: f.from, to: f.to, ...(f.type ? { type: f.type } : {}) })); }
  catch (err) {
    if (err.cancelled || err.status === 401) throw err;
    // A range the server refuses gives its reason; anything else can be tried again. The filters stay on screen either way.
    const msg = err.status === 400 ? notice(err.message)
      : '<div class="note bad row spread" role="alert"><span>The figures could not be loaded. Check the connection and try again.</span><button type="button" class="btn ghost" id="dretry">Try again</button></div>';
    if (!pane(`<div class="dash" data-dash="${esc(location.hash)}">${head()}${filterBar(f, null)}${msg}</div>`)) return;
    wire(null, f, () => dashboard(ctx, qs)); return;
  }
  last = { d, f };
  if (!pane(page(d, f))) return;
  wire(d, f);
  if (refocus) { const el = document.getElementById(refocus); refocus = null; if (el) el.focus(); }
}
