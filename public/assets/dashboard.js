// ---------- Business dashboard: the managing director's home page ----------
// Which tours do well and which do not, how guests score them, and what the business keeps.
// The weekly service summary ("This week") stays its own page and is linked from here.
import { $, esc, egp, day, notice, setErr } from './common.js';

const PRESETS = [['month', 'This month'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['12m', 'Last 12 months'], ['year', 'This year'], ['custom', 'Custom']];
const BYS = [['week', 'By week'], ['month', 'By month']];
const TYPES = [['', 'All tours'], ['Safari', 'Safari'], ['Health', 'Health']];
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const plus = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const validIso = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') && !Number.isNaN(Date.parse(x + 'T00:00:00Z')) && new Date(x + 'T00:00:00Z').toISOString().startsWith(x);
const num = (n) => Number(n || 0).toLocaleString('en-US');
const pct = (n) => n === null ? 'None yet' : n + '%';
const short = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const withYear = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// Axis amounts: in full under 10,000, compact above (20K, 1.5M).
const compact = (n) => { const a = Math.abs(n); return a >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : a >= 1e4 ? +(n / 1e3).toFixed(0) + 'K' : num(n); };

let sortBy = { key: 'profit', dir: -1 };
let sortChosen = false; // until someone sorts, the table follows the ranking (profit, or revenue while costs are missing)
let showTable = false;
let showMonthTable = false; // Month by month: a chart first, the full table on request
let refocus = null; // the control the person used, focused again after the page repaints
let last = null; // the last data drawn, for redrawing the chart when the window changes size

// The filters live in the address: #/dashboard?p=month|30|90|12m|year or ?from=...&to=..., plus &type=Safari|Health and &by=month.
function filters(qs) {
  const u = new URLSearchParams(qs), today = cairoToday();
  const type = ['Safari', 'Health'].includes(u.get('type')) ? u.get('type') : '';
  const by = u.get('by') === 'month' ? 'month' : 'week';
  let p = u.get('p') || (u.get('from') || u.get('to') ? 'custom' : '90');
  if (!PRESETS.some(([k]) => k === p)) p = '90';
  if (p === 'month') return { p, type, by, from: today.slice(0, 8) + '01', to: today };
  if (p === '30') return { p, type, by, from: plus(today, -29), to: today };
  // The last 12 months: this month and the 11 whole months before it.
  if (p === '12m') { const [y, m] = today.split('-').map(Number), s0 = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10); return { p, type, by, from: s0, to: today }; }
  if (p === 'year') return { p, type, by, from: today.slice(0, 4) + '-01-01', to: today };
  if (p === 'custom') return { p, type, by, from: u.get('from') || plus(today, -89), to: u.get('to') || today };
  return { p, type, by, from: plus(today, -89), to: today };
}
const hashOf = (f) => '#/dashboard?' + new URLSearchParams({ ...(f.p === 'custom' ? { from: f.from, to: f.to } : { p: f.p }), ...(f.type ? { type: f.type } : {}), ...(f.by === 'month' ? { by: 'month' } : {}) });
const monthName = (ym, len = 'long') => new Date(ym + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: len, year: 'numeric', timeZone: 'UTC' });
// Costs and profit say plainly when trip costs are missing (audit N-05): never a 100% margin that only means "no costs yet".
const lastDay = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
const NOCOST = '<span class="muted">Not recorded</span>';
const profitKnown = (x) => x.costs === 'all';
const go = (f, focusId) => { refocus = focusId; const h = hashOf(f); if (location.hash === h) refocus = null; location.hash = h; };

// ---------- Change against the previous period, in words (never colour alone) ----------
function change(cur, prev, kind, betterUp = true) {
  if (cur === null || prev === null) return { text: 'No earlier figures', cls: 'flat' };
  let diff, size;
  if (kind === 'points') { diff = cur - prev; size = `${Math.abs(diff)} point${Math.abs(diff) === 1 ? '' : 's'}`; }
  else if (kind === 'score') { diff = Math.round(10 * (cur - prev)) / 10; size = Math.abs(diff).toFixed(1); }
  else {
    diff = cur - prev;
    if (prev === 0) return diff === 0 ? { text: 'No change', cls: 'flat' } : { text: 'No earlier figures', cls: 'flat' }; // not "growth" from nothing (audit N-05)
    size = Math.round(Math.abs(100 * diff / Math.abs(prev))) + '%';
  }
  if (diff === 0) return { text: 'No change', cls: 'flat' };
  return { text: `${diff > 0 ? 'Up' : 'Down'} ${size}`, cls: (diff > 0) === betterUp ? 'good' : 'bad', arrow: diff > 0 ? '▲' : '▼' };
}

function tiles(d) {
  const c = d.kpis.current, p = d.kpis.previous, vs = `on the previous ${d.range.days} days`;
  const list = [
    ['Revenue kept', egp(c.revenue), change(c.revenue, p.revenue, 'amount'), 'Paid, less refunds'],
    c.costs === 'none' ? ['Profit', 'Costs not recorded', { text: 'Not known yet', cls: 'flat' }, 'Record trip costs in each departure\'s preparation checklist']
      : c.costs === 'some' ? ['Profit', egp(c.profit), { text: 'Some costs missing', cls: 'flat' }, `Costs recorded for ${c.departures_costed} of ${c.departures} departures, so this is too high`]
      : ['Profit', egp(c.profit), profitKnown(p) ? change(c.profit, p.profit, 'amount') : { text: 'No earlier figures', cls: 'flat' }, c.margin === null ? 'No revenue yet' : `${c.margin}% margin, after ${egp(c.cost)} costs`],
    ['Departures run', num(c.departures), change(c.departures, p.departures, 'amount'), c.departures_cancelled ? `${c.departures_cancelled} cancelled` : 'None cancelled'],
    ['Guests', num(c.guests), change(c.guests, p.guests, 'amount'), 'On departures that ran'],
    ['Bookings', num(c.bookings), change(c.bookings, p.bookings, 'amount'), 'Paid bookings'],
    ['Average fill', pct(c.fill), change(c.fill, p.fill, 'points'), 'Seats taken per departure'],
    ['Average guest score', c.score === null ? 'None yet' : `${c.score.toFixed(1)} of 5`, change(c.score, p.score, 'score'), `${num(c.scores)} score${c.scores === 1 ? '' : 's'} from guests`],
    ['Cancellation rate', pct(c.cancel_rate), change(c.cancel_rate, p.cancel_rate, 'points', false), `${num(c.cancelled)} of ${num(c.bookings)} bookings`],
  ];
  return `<ul class="dash-kpis" aria-label="Key figures">${list.map(([l, v, ch, sub]) => `<li class="dash-kpi"><span class="small muted">${l}</span><b>${v}</b>
    <span class="delta ${ch.cls}">${ch.arrow ? `<span aria-hidden="true">${ch.arrow}</span> ` : ''}${ch.text}${ch.arrow ? `<span class="sr"> ${vs}</span>` : ''}</span><span class="small muted">${sub}</span></li>`).join('')}</ul>`;
}

// ---------- Revenue and profit by week: inline SVG line chart, one axis (EGP), crosshair and table view ----------
const nice = (max) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)), f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
const G = { H: 260, L: 56, R: 8, T: 14, B: 34 };
// A column with a 4px rounded data end, square at the zero baseline (downwards for a loss).
const column = (x, y0, y1, w) => {
  const h = Math.abs(y1 - y0); if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  return y1 < y0 ? `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
};
// tr: { series: [{ label, head, revenue, profit, guests, departures }], by: 'week' | 'month', pro: whether profit is drawn }
const geom = (series, width, pro = true) => {
  const w = Math.max(320, width), pw = w - G.L - G.R, n = series.length, slot = pw / n;
  const gw = Math.min(pro ? 50 : 32, slot * 0.72), bw = pro ? Math.max(1, (gw - 2) / 2) : gw;
  return { w, pw, n, slot, gw, bw, x0: (i) => G.L + i * slot + (slot - gw) / 2, cx: (i) => G.L + (i + 0.5) * slot };
};
function trendSvg(tr, width) {
  const series = tr.series, { H, L, R, T, B } = G, g = geom(series, width, tr.pro), ph = H - T - B;
  const hi = Math.max(0, ...series.map((s) => Math.max(s.revenue, tr.pro ? s.profit : 0))), lo = Math.min(0, ...series.map((s) => (tr.pro ? s.profit : 0)));
  const step = nice((hi - lo) / 4 || 1), top = Math.ceil(hi / step) * step || step, bot = Math.floor(lo / step) * step;
  const y = (v) => T + ph - (v - bot) / (top - bot) * ph;
  const ticks = []; for (let v = bot; v <= top + step / 2; v += step) ticks.push(v);
  const every = Math.max(1, Math.ceil(g.n / Math.max(2, Math.floor(g.pw / 64))));
  return `<svg width="${g.w}" height="${H}" viewBox="0 0 ${g.w} ${H}" aria-hidden="true" focusable="false">
    <rect class="band" x="0" y="${T}" width="${g.slot}" height="${ph}" rx="4" visibility="hidden"/>
    ${ticks.map((v) => `<line class="grid${v === 0 ? ' zero' : ''}" x1="${L}" x2="${g.w - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`).join('')}
    ${series.map((s, i) => i % every ? '' : `<text class="tick" x="${g.cx(i)}" y="${H - 10}" text-anchor="middle">${esc(s.label)}</text>`).join('')}
    ${series.map((s, i) => `<path class="col rev" d="${column(g.x0(i), y(0), y(s.revenue), g.bw)}"/>${tr.pro ? `<path class="col pro" d="${column(g.x0(i) + g.bw + 2, y(0), y(s.profit), g.bw)}"/>` : ''}`).join('')}
    <line class="grid zero" x1="${L}" x2="${g.w - R}" y1="${y(0)}" y2="${y(0)}"/>
  </svg>`;
}
// The chart's figures by week or by month (Hassan's monthly tracking). Profit is drawn only where costs are recorded.
function trendOf(d, by) {
  const series = by === 'month' ? d.months.map((m) => ({ ...m, label: monthName(m.month, 'short'), head: monthName(m.month) }))
    : d.series.map((w) => ({ ...w, label: short(w.week), head: `Week of ${withYear(w.week)}` }));
  return { series, by, pro: d.kpis.current.costs !== 'none' };
}
function trendSummary(d, tr) {
  const s = tr.series, c = d.kpis.current, unit = tr.by === 'month' ? 'month' : 'week';
  if (!s.some((x) => x.departures || x.revenue || x.profit)) return `Revenue${tr.pro ? ' and profit' : ''} by ${unit}: no departures in this range.`;
  const best = s.reduce((a, x) => (x.revenue > a.revenue ? x : a), s[0]);
  return `Column chart of revenue kept${tr.pro ? ' and profit' : ''} by ${unit}, ${s.length} ${unit}${s.length === 1 ? '' : 's'} from ${s[0].head.replace(/^Week of /, '')}. Revenue kept totals ${egp(c.revenue)}${tr.pro ? ` and profit ${egp(c.profit)}` : ''}. The best ${unit} for revenue is ${best.head.replace(/^Week of /, 'the week of ')} with ${egp(best.revenue)}.`;
}
function drawTrend(d, tr) {
  const box = $('#trend'); if (!box) return;
  box.innerHTML = trendSvg(tr, box.clientWidth);
  const svg = box.querySelector('svg'), tip = $('#trendtip'), g = geom(tr.series, box.clientWidth, tr.pro), n = g.n;
  let at = -1;
  const show = (i) => {
    at = Math.max(0, Math.min(n - 1, i)); const s = tr.series[at], band = svg.querySelector('.band');
    band.setAttribute('x', G.L + at * g.slot); band.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const head = document.createElement('div'); head.className = 'tt-h'; head.textContent = s.head; tip.append(head);
    for (const [k, label, cls] of [['revenue', 'Revenue kept', 'rev'], ...(tr.pro ? [['profit', 'Profit', 'pro']] : [])]) {
      const row = document.createElement('div'); row.className = 'tt-r';
      const key = document.createElement('span'); key.className = 'key ' + cls; key.setAttribute('aria-hidden', 'true');
      const v = document.createElement('b'); v.textContent = egp(s[k]);
      const l = document.createElement('span'); l.textContent = label; row.append(key, v, l); tip.append(row);
    }
    const sub = document.createElement('div'); sub.className = 'tt-s'; sub.textContent = `${num(s.guests)} guest${s.guests === 1 ? '' : 's'}, ${num(s.departures)} departure${s.departures === 1 ? '' : 's'}`; tip.append(sub);
    tip.hidden = false;
    const right = G.L + (at + 1) * g.slot + 8;
    tip.style.left = (right + tip.offsetWidth > box.clientWidth ? Math.max(0, G.L + at * g.slot - 8 - tip.offsetWidth) : right) + 'px';
    $('#trendlive').textContent = `${s.head}: revenue kept ${egp(s.revenue)}${tr.pro ? `, profit ${egp(s.profit)}` : ''}, ${num(s.guests)} guests.`;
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
// Costs and profit cells for a week, a month or a tour: "None" with no departures, "Not recorded" without costs.
const costCell = (x) => !x.departures ? '<span class="muted">None</span>' : x.costs === 'none' ? NOCOST : x.costs === 'some' ? `${egp(x.cost)} <span class="small muted">(some missing)</span>` : egp(x.cost);
const profitCell = (x, bold) => !x.departures ? '<span class="muted">None</span>' : x.costs === 'none' ? '<span class="muted">Not known</span>' : `${bold ? '<b>' : ''}${egp(x.profit)}${bold ? '</b>' : ''}${x.costs === 'some' ? ' <span class="small muted">(too high)</span>' : ''}`;
const trendTable = (tr) => `<div class="table-wrap"><table class="dash-table"><caption class="sr">Revenue and profit by ${tr.by}</caption><thead><tr><th scope="col">${tr.by === 'month' ? 'Month' : 'Week starting'}</th><th scope="col" class="num">Revenue kept</th><th scope="col" class="num">Costs</th><th scope="col" class="num">Profit</th><th scope="col" class="num">Guests</th><th scope="col" class="num">Departures</th></tr></thead>
  <tbody>${tr.series.map((s) => `<tr><th scope="row">${esc(s.head.replace(/^Week of /, ''))}</th><td class="num">${egp(s.revenue)}</td><td class="num">${costCell(s)}</td><td class="num">${profitCell(s)}</td><td class="num">${num(s.guests)}</td><td class="num">${num(s.departures)}</td></tr>`).join('')}</tbody></table></div>`;

// ---------- Month by month (Hassan's monthly tracking): one row per calendar month of the range ----------
function monthTable(d) {
  const ms = d.months, sum = d.kpis.current;
  return `<div class="table-wrap"><table class="dash-table" id="monthtable"><caption class="sr">Figures per month, by the month each departure starts</caption>
    <thead><tr><th scope="col">Month</th><th scope="col" class="num">Departures</th><th scope="col" class="num">Guests</th><th scope="col" class="num">Fill</th><th scope="col" class="num">Revenue kept</th><th scope="col" class="num">Costs</th><th scope="col" class="num">Profit</th><th scope="col" class="num">Score</th></tr></thead>
    <tbody>${ms.map((m) => `<tr data-month="${esc(m.month)}"><th scope="row">${esc(monthName(m.month))}${m.from !== m.month + '-01' || m.to !== lastDay(m.month) ? `<span class="sub small muted">${short(m.from)} to ${short(m.to)} only</span>` : ''}</th>
      <td class="num">${num(m.departures)}${m.departures_cancelled ? ` <span class="small muted">(${m.departures_cancelled} cancelled)</span>` : ''}</td><td class="num">${num(m.guests)}</td><td class="num">${m.fill === null ? '<span class="muted">None</span>' : m.fill + '%'}</td>
      <td class="num">${egp(m.revenue)}</td><td class="num">${costCell(m)}</td><td class="num">${profitCell(m, true)}</td><td class="num">${m.score === null ? '<span class="muted">None</span>' : m.score.toFixed(1)}</td></tr>`).join('')}
      ${ms.length > 1 ? `<tr class="total"><th scope="row">All ${ms.length} months</th><td class="num">${num(sum.departures)}</td><td class="num">${num(sum.guests)}</td><td class="num">${sum.fill === null ? '<span class="muted">None</span>' : sum.fill + '%'}</td><td class="num">${egp(sum.revenue)}</td><td class="num">${costCell(sum)}</td><td class="num">${profitCell(sum, true)}</td><td class="num">${sum.score === null ? '<span class="muted">None</span>' : sum.score.toFixed(1)}</td></tr>` : ''}</tbody></table></div>`;
}

// Month by month as a chart: how full each month's departures were (bar), with guests and revenue beside it.
function monthChart(d) {
  const ms = d.months;
  if (!ms.some((m) => m.departures)) return '<p class="muted">No departures started in these months yet.</p>';
  const label = `How full departures were each month: ${ms.map((m) => `${monthName(m.month)} ${m.fill === null ? 'no departures' : `${m.fill}% full, ${m.guests} guest${m.guests === 1 ? '' : 's'}, ${egp(m.revenue)}`}`).join('; ')}.`;
  return `<ul class="dash-bars months" id="monthchart" role="img" aria-label="${esc(label)}">${ms.map((m) => `<li data-month="${esc(m.month)}"><span class="nm">${esc(monthName(m.month, 'short'))}${m.from !== m.month + '-01' || m.to !== lastDay(m.month) ? ' <span class="small muted">(part)</span>' : ''}</span>
    ${m.fill === null ? '<span class="track"></span><span class="val small muted">No departures</span>'
      : `<span class="track"><span class="fill" style="width:${Math.min(100, m.fill)}%"></span></span><span class="val"><b>${m.fill}% full</b> <span class="small muted">${num(m.guests)} guest${m.guests === 1 ? '' : 's'}, ${egp(m.revenue)}</span></span>`}</li>`).join('')}
    <li class="scale" aria-hidden="true"><span></span><span class="ticks">${[0, 25, 50, 75, 100].map((v) => `<span style="left:${v}%">${v}%</span>`).join('')}</span><span></span></li></ul>`;
}

// ---------- Tours table: every column sorts; best and lowest profit marked in words ----------
const COLS = [
  ['tour', 'Tour', 'text'], ['departures', 'Departures', 'num'], ['guests', 'Guests', 'num'], ['fill', 'Fill', 'num'], ['revenue', 'Revenue', 'num'],
  ['cost', 'Costs', 'num'], ['profit', 'Profit', 'num'], ['margin', 'Margin', 'num'], ['score', 'Score', 'num'], ['cancelled', 'Cancelled', 'num'],
];
// Profit and margin only count where costs are recorded; otherwise they sort as "no figure".
const sortVal = (t, k) => (k === 'profit' || k === 'margin') && !profitKnown(t) ? null : k === 'cost' && t.costs === 'none' ? null : t[k];
function sorted(tours) {
  const { key, dir } = sortBy;
  return [...tours].sort((a, b) => {
    const x = sortVal(a, key), y = sortVal(b, key);
    if (x === null && y === null) return a.tour.localeCompare(b.tour);
    if (x === null) return 1; if (y === null) return -1; // no figures go last either way
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || a.tour.localeCompare(b.tour);
  });
}
const RANK_CHIPS = { profit: ['Best profit', 'Lowest profit'], revenue: ['Most revenue', 'Least revenue'] };
function toursTable(d) {
  const best = d.ranking.best[0], worst = d.ranking.worst[0], [hiChip, loChip] = RANK_CHIPS[d.ranking.by] || RANK_CHIPS.profit;
  const cell = (t, k) => {
    if (k === 'margin') return t.margin === null ? `<span class="muted">${t.departures && !profitKnown(t) ? 'Not known' : 'None'}</span>` : t.margin + '%';
    if (k === 'fill') return t.fill === null ? '<span class="muted">None</span>' : t.fill + '%';
    if (k === 'score') return t.score === null ? '<span class="muted">None</span>' : `${t.score.toFixed(1)} <span class="small muted">(${t.scores})</span>`;
    if (k === 'cost') return costCell(t);
    if (k === 'profit') return profitCell(t, true);
    if (k === 'revenue') return egp(t.revenue);
    return num(t[k]);
  };
  return `<div class="table-wrap"><table class="dash-table" id="tourtable"><caption class="sr">Tours, sorted by ${COLS.find(([k]) => k === sortBy.key)[1].toLowerCase()}, ${sortBy.dir < 0 ? 'highest' : 'lowest'} first</caption>
    <thead><tr>${COLS.map(([k, l, t]) => `<th scope="col" class="${t === 'num' ? 'num' : ''}" aria-sort="${sortBy.key === k ? (sortBy.dir < 0 ? 'descending' : 'ascending') : 'none'}"><button type="button" class="sortbtn" data-sort="${k}" id="sort-${k}">${l}<span class="arr" aria-hidden="true">${sortBy.key === k ? (sortBy.dir < 0 ? '▼' : '▲') : '↕'}</span></button></th>`).join('')}</tr></thead>
    <tbody>${sorted(d.tours).map((t) => `<tr class="${t.code === best ? 'best' : t.code === worst ? 'worst' : ''}" data-code="${esc(t.code)}">
      <th scope="row"><a href="#/design/${esc(t.code)}">${esc(t.tour)}</a><span class="sub"><span class="small muted">${esc(t.tour_type)}</span>
        ${t.code === best ? `<span class="chip green">${hiChip}</span>` : t.code === worst ? `<span class="chip red">${loChip}</span>` : ''}</span></th>
      ${COLS.slice(1).map(([k]) => `<td class="num">${cell(t, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---------- Guest scores per tour: horizontal bars on a 0 to 5 scale ----------
function scoreBars(d) {
  const rows = [...d.tours].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.tour.localeCompare(b.tour));
  if (!rows.some((t) => t.scores)) return '<p class="muted">No guest scores for departures in this range yet. Guests score a trip in the app after it ends.</p>';
  const scored = rows.filter((t) => t.scores);
  const label = `Average guest score per tour, out of 5: ${scored.map((t) => `${t.tour} ${t.score.toFixed(1)} from ${t.scores} score${t.scores === 1 ? '' : 's'}`).join('; ')}.`;
  return `<ul class="dash-bars" role="img" aria-label="${esc(label)}">${rows.map((t) => `<li><span class="nm">${esc(t.tour)}</span>
    ${t.scores ? `<span class="track"><span class="fill" style="width:${(t.score / 5 * 100).toFixed(1)}%"></span></span><span class="val"><b>${t.score.toFixed(1)}</b> <span class="small muted">${t.scores} score${t.scores === 1 ? '' : 's'}</span></span>`
      : '<span class="track"></span><span class="val small muted">No scores yet</span>'}</li>`).join('')}
    <li class="scale" aria-hidden="true"><span></span><span class="ticks">${[0, 1, 2, 3, 4, 5].map((v) => `<span style="left:${v * 20}%">${v}</span>`).join('')}</span><span></span></li></ul>`;
}

function riskCard(d) {
  const r = d.at_risk.trips;
  return `<section class="card" aria-labelledby="dk-risk"><h2 id="dk-risk">Departures at risk</h2>
    <p class="small muted">Starting by ${day(d.at_risk.to)} with fewer guests than the tour's minimum.</p>
    ${r.length ? `<ul class="dash-risk">${r.map((t) => `<li><a href="#/departures/${t.trip_id}"><b>${esc(t.tour)}</b>, ${day(t.start_date)}</a>
      <span class="small">${num(t.booked)} of ${num(t.min_travellers)} booked, ${num(t.short_by)} short</span>
      ${t.decide_now ? '<span class="chip red">Decide now</span>' : `<span class="chip grey">Cut-off ${short(t.check_date)}</span>`}</li>`).join('')}</ul>`
      : '<p class="muted">No departure in the next 30 days is below its minimum.</p>'}
    <a class="small act" href="#/departures?min=1">See all below their minimum in Tour management</a></section>`;
}

function rankCard(d) {
  const by = Object.fromEntries(d.tours.map((t) => [t.code, t])), rev = d.ranking.by === 'revenue';
  const list = (codes) => `<ol class="dash-rank">${codes.map((c) => { const t = by[c]; return `<li><a href="#/design/${esc(c)}">${esc(t.tour)}</a><span><b>${egp(rev ? t.revenue : t.profit)}</b><span class="small muted"> ${rev ? 'revenue' : t.margin === null ? '' : t.margin + '% margin'}</span></span></li>`; }).join('')}</ol>`;
  return `<section class="card" aria-labelledby="dk-rank"><h2 id="dk-rank">Top and bottom tours</h2>
    <p class="small muted" id="rankby">${rev ? '<b>By revenue kept.</b> Trip costs are not recorded for every departure yet, so profit cannot be compared fairly.' : 'By profit on departures in this range.'}</p>
    ${d.ranking.best.length ? `<div class="two start"><div><h3>Doing best</h3>${list(d.ranking.best)}</div><div><h3>Doing least well</h3>${list(d.ranking.worst)}</div></div>`
      : '<p class="muted">At least two tours need departures in this range to compare them.</p>'}</section>`;
}

function filterBar(f, d) {
  return `<form class="dash-filters" id="dfilter" novalidate aria-label="Filters">
    <div class="field"><span class="lbl" id="dk-rl">Date range</span><div class="dseg" role="group" aria-labelledby="dk-rl">${PRESETS.map(([k, l]) => `<button type="button" class="segbtn" id="pre-${k}" data-preset="${k}" aria-pressed="${f.p === k}">${l}</button>`).join('')}</div></div>
    <div class="field"><label for="dtype">Tour type</label><select id="dtype">${TYPES.map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="dash-custom" id="dcustom" ${f.p === 'custom' ? '' : 'hidden'}>
      <div class="field"><label for="dfrom">From</label><input id="dfrom" type="date" value="${esc(f.from)}"><span class="err" id="dfrom-e" hidden></span></div>
      <div class="field"><label for="dto">To</label><input id="dto" type="date" value="${esc(f.to)}"><span class="err" id="dto-e" hidden></span></div>
      <button class="btn" type="submit" id="dapply">Show</button></div>
  </form>
  ${d ? `<p class="small muted" id="drange">${withYear(d.range.from)} to ${withYear(d.range.to)}${d.type ? `, ${d.type} tours only` : ''}. Compared with the ${d.range.days} days before, ${withYear(d.previous.from)} to ${withYear(d.previous.to)}. Departures count in the range they start in.</p>` : ''}`;
}

function page(d, f) {
  const c = d.kpis.current, none = !c.departures && !c.departures_cancelled, tr = trendOf(d, f.by);
  const plot = tr.series.some((x) => x.departures || x.revenue || x.profit), unit = f.by === 'month' ? 'month' : 'week';
  const costNote = c.costs === 'none' ? ' No trip costs are recorded for these departures yet, so only revenue is shown.' : c.costs === 'some' ? ` Trip costs are recorded for ${c.departures_costed} of ${c.departures} departures, so profit is too high where they are missing.` : '';
  return `<div class="dash" data-dash="${esc(location.hash)}">
  <div class="row spread phead"><h1>Dashboard</h1><a class="btn ghost" href="#/week">This week's service summary</a></div>
  <p class="muted">Which tours do well, how guests score them, and what the business keeps.</p>
  ${filterBar(f, d)}
  ${none ? `<p class="note" role="status" id="dempty">No departures started in this range${d.type ? ` for ${d.type} tours` : ''}. Choose a longer range to see figures.</p>` : ''}
  <section class="card" aria-labelledby="dk-k"><h2 id="dk-k" class="sr">Key figures</h2>${tiles(d)}</section>
  <div class="dash-grid">
    <section class="card" aria-labelledby="dk-t"><div class="row spread"><div><h2 id="dk-t">Revenue${tr.pro ? ' and profit' : ''} by ${unit}</h2><p class="small muted">EGP per ${unit}, by the ${unit} each departure starts.${costNote}</p></div>
      <div class="row"><div class="dseg" role="group" aria-label="Group the chart">${BYS.map(([k, l]) => `<button type="button" class="segbtn" id="by-${k}" data-by="${k}" aria-pressed="${f.by === k}">${l}</button>`).join('')}</div>
      ${plot ? `<button type="button" class="btn ghost small" id="ttoggle" aria-pressed="${showTable}" aria-controls="tview">${showTable ? 'Show as chart' : 'Show as table'}</button>` : ''}</div></div>
      ${plot && !showTable ? `<ul class="legend" aria-label="Legend"><li><span class="key rev" aria-hidden="true"></span>Revenue kept</li>${tr.pro ? '<li><span class="key pro" aria-hidden="true"></span>Profit</li>' : ''}</ul>` : ''}
      <div id="tview">${!plot ? '<p class="muted" id="tempty">No departures started in this range, so there is no trend to show yet.</p>' : showTable ? trendTable(tr) : `<div class="chartbox"><div id="trend" class="trend" tabindex="0" role="img" aria-label="${esc(trendSummary(d, tr))}" aria-describedby="trendhelp"></div><div id="trendtip" class="tooltip" hidden></div></div>
        <p class="small muted" id="trendhelp">Point at a ${unit}, or focus the chart and use the arrow keys, to read its figures.</p><p class="sr" id="trendlive" aria-live="polite"></p>`}</div></section>
    ${riskCard(d)}
  </div>
  <section class="card" aria-labelledby="dk-m"><div class="row spread"><div><h2 id="dk-m">Month by month</h2>
    <p class="small muted">How full departures were each month, with guests and revenue kept. ${showMonthTable ? 'Costs come from each departure\'s preparation checklist.' : 'Show as table for costs, profit and scores.'}</p></div>
    <button type="button" class="btn ghost small" id="mtoggle" aria-pressed="${showMonthTable}" aria-controls="mview">${showMonthTable ? 'Show as chart' : 'Show as table'}</button></div>
    <div id="mview">${showMonthTable ? monthTable(d) : monthChart(d)}</div></section>
  <section class="card" aria-labelledby="dk-tours"><div class="row spread"><h2 id="dk-tours">Tours</h2><a class="small act" href="#/design">Tour design</a></div>
    <p class="small muted">Departures that started in the range. Revenue is the money kept after refunds; costs come from each departure's preparation checklist${c.costs && c.costs !== 'all' ? ', and profit shows only where they are recorded' : ''}. Select a column heading to sort.</p>
    ${d.tours.length ? `<div id="tours">${toursTable(d)}</div>` : '<p class="muted">No tours on sale for this filter.</p>'}</section>
  <div class="dash-grid even">
    <section class="card" aria-labelledby="dk-s"><div class="row spread"><h2 id="dk-s">Guest scores per tour</h2><a class="small act" href="#/reviews">Reviews</a></div>
      <p class="small muted">Average score out of 5 that guests gave after their trip, for departures in this range.</p>${scoreBars(d)}</section>
    ${rankCard(d)}
  </div></div>`;
}

function wire(d, f, call) {
  // Filters: a preset or tour type applies at once; a custom range applies with Show.
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.preset;
    if (p === 'custom') { $('#dcustom').hidden = false; document.querySelectorAll('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); $('#dfrom').focus(); return; }
    go({ ...f, p }, b.id);
  }));
  $('#dtype').addEventListener('change', (e) => go({ ...f, type: e.target.value }, 'dtype'));
  $('#dfilter').addEventListener('submit', (e) => {
    e.preventDefault();
    const from = $('#dfrom').value, to = $('#dto').value;
    const errs = { dfrom: validIso(from) ? '' : 'Pick the first day', dto: !validIso(to) ? 'Pick the last day' : validIso(from) && to < from ? 'The last day cannot be before the first' : '' };
    Object.entries(errs).forEach(([k, m]) => setErr(k, m));
    const bad = Object.keys(errs).find((k) => errs[k]); if (bad) { $('#' + bad).focus(); return; }
    go({ ...f, p: 'custom', from, to }, 'dapply');
  });
  if (!d) return;
  const t = $('#ttoggle'); // swaps the chart for a table of the same figures
  if (t) t.addEventListener('click', () => { showTable = !showTable; $('#pane [data-dash]').outerHTML = page(d, f); wire(d, f, call); $('#ttoggle').focus(); });
  if (t && !showTable) drawTrend(d, trendOf(d, f.by));
  const mt = $('#mtoggle'); if (mt) mt.addEventListener('click', () => { showMonthTable = !showMonthTable; $('#pane [data-dash]').outerHTML = page(d, f); wire(d, f, call); $('#mtoggle').focus(); });
  // By week or by month: kept in the address, so the choice survives a reload and Back.
  document.querySelectorAll('[data-by]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.by !== f.by) go({ ...f, by: b.dataset.by }, b.id); }));
  wireSort(d);
}
function wireSort(d) {
  document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    sortBy = sortBy.key === k ? { key: k, dir: -sortBy.dir } : { key: k, dir: k === 'tour' ? 1 : -1 }; sortChosen = true;
    $('#tours').innerHTML = toursTable(d); wireSort(d); $('#sort-' + k).focus();
  }));
}

addEventListener('resize', () => { clearTimeout(wire.t); wire.t = setTimeout(() => { if (last && $('#trend')) drawTrend(last, trendOf(last, filters((location.hash.split('?')[1] || '')).by)); }, 150); });

// ctx: the console's shell, pane and page-scoped call, from staff.js.
export async function dashboard({ shell, pane, call }, qs) {
  const f = filters(qs);
  const host = document.querySelector('#pane [data-dash]');
  // A filter change keeps the page in place, dimmed, until the new figures arrive.
  if (host) host.classList.add('busy'); else shell('dashboard', '<h1>Dashboard</h1><p class="loading">Working it out</p>', 'Dashboard');
  let d;
  try { d = await call('GET', '/staff/dashboard?' + new URLSearchParams({ from: f.from, to: f.to, ...(f.type ? { type: f.type } : {}) })); }
  catch (err) {
    if (err.status !== 400) throw err;
    if (!pane(`<div class="dash" data-dash="${esc(location.hash)}"><h1>Dashboard</h1>${filterBar(f, null)}${notice(err.message)}</div>`)) return;
    wire(null, f, call); return;
  }
  last = d;
  if (!sortChosen) sortBy = { key: d.ranking.by === 'revenue' ? 'revenue' : 'profit', dir: -1 }; // the table opens in the ranking's order
  if (!pane(page(d, f))) return;
  wire(d, f, call);
  if (refocus) { const el = document.getElementById(refocus); refocus = null; if (el) el.focus(); }
}
