// "Check and publish" for a tour (Map 1 steps 8 and 9, stories E1.1 to E1.3).
// The staff console shows these checks live while the tour is edited; the API refuses to publish until all pass.

// "Day 1" -> [1, 1], "Days 2 to 4" -> [2, 4]; null when the label has no day number.
export const dayRange = (label) => { const n = String(label || '').match(/\d+/g); return n ? [Number(n[0]), Number(n[n.length - 1])] : null; };

const blank = (v) => !String(v == null ? '' : v).trim();

// t: the tour as the editor sends it. otherNames: names and short names of every other tour.
export function tourChecks(t, otherNames = []) {
  const name = String(t.name || '').trim(), short = String(t.short_name || '').trim();
  const taken = new Set(otherNames.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean));
  const dup = [name, short].some((x) => x && taken.has(x.toLowerCase()));
  const num = (v) => (blank(v) ? NaN : Number(v));
  const len = num(t.duration_days), price = num(t.price_per_person), min = num(t.min_travellers), max = num(t.max_capacity);
  const okLen = Number.isInteger(len) && len >= 1;
  const stops = (Array.isArray(t.itinerary) ? t.itinerary : []).filter((r) => r && (!blank(r.title) || !blank(r.detail)));
  const days = stops.map((r) => dayRange(r.day_label));
  const named = stops.length > 0 && stops.every((r, i) => !blank(r.title) && days[i]);
  const first = days[0], last = days[days.length - 1];
  const inOrder = named && days.every((d, i) => d[0] >= 1 && d[0] <= d[1] && (!okLen || d[1] <= len) && (i === 0 || d[0] >= days[i - 1][0]));
  const covered = okLen && named && len <= 60 && Array.from({ length: len }, (_, i) => i + 1).every((n) => days.some((d) => d[0] <= n && n <= d[1]));
  const included = (Array.isArray(t.included) ? t.included : []).some((x) => !blank(x));
  return [
    { key: 'name', ok: name.length >= 3 && !!short && !dup, label: dup ? 'Another tour already has this name' : 'The tour has a name and a short name', fix: dup ? 'give it a name no other tour has' : 'enter the name and the short name' },
    { key: 'summary', ok: !blank(t.summary), label: 'A summary is written for Explore', fix: 'write a summary' },
    { key: 'length', ok: okLen, label: 'Length is at least 1 day', fix: 'set the length in days' },
    { key: 'price', ok: Number.isFinite(price) && price > 0, label: 'A price per person is set', fix: 'set the price per person' },
    { key: 'group', ok: Number.isInteger(min) && min >= 1 && Number.isInteger(max) && max >= min, label: max < min ? 'The minimum is above the group size' : 'Group size is at least the minimum', fix: 'make the group size at least the minimum' },
    { key: 'stops', ok: named, label: 'Every itinerary stop has a day and a name', fix: 'give every itinerary stop a day and a name' },
    { key: 'first', ok: !!first && first[0] === 1, label: 'The first stop is on day 1', fix: 'start the itinerary on day 1' },
    { key: 'last', ok: !!last && okLen && last[1] === len, label: `The last stop, the return, is on the last day (day ${okLen ? len : '?'})`, fix: `put the return on the last day${okLen ? ` (day ${len})` : ''}` },
    { key: 'order', ok: inOrder, label: 'Stops run in day order, inside the tour length', fix: 'put the stops in day order, inside the tour length' },
    { key: 'days', ok: covered, label: 'Every day of the tour has at least one stop', fix: 'give every day of the tour at least one stop' },
    { key: 'pickup', ok: !blank(t.pickup_note), label: 'Where it starts (pick-up) is filled in', fix: 'fill in where it starts' },
    { key: 'included', ok: included, label: 'What is included is listed', fix: 'list what is included' },
  ];
}

// "Before publishing, fix 2 things: write a summary and list what is included."
export const fixMessage = (checks, lead = 'Before publishing') => {
  const f = checks.filter((c) => !c.ok).map((c) => c.fix);
  if (!f.length) return '';
  return `${lead}, fix ${f.length} ${f.length === 1 ? 'thing' : 'things'}: ${f.length > 1 ? f.slice(0, -1).join(', ') + ' and ' + f[f.length - 1] : f[0]}.`;
};
