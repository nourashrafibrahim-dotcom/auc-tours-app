// AUC Tours API. One function handles every route so it can be tested without a server.
import { createHash, randomBytes } from 'node:crypto';
import { sql } from './db.js';

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => { throw new HttpError(400, m); };
const denied = (m) => { throw new HttpError(401, m); };
const forbidden = (m) => { throw new HttpError(403, m); };
const notFound = (m) => { throw new HttpError(404, m); };
const conflict = (m) => { throw new HttpError(409, m); };

const DECLINE_CARD = '4000000000000002'; // test card that always declines (no real payments in this app)

const routes = [];
const route = (method, pattern, fn) => {
  const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, fn });
};

const email = (v) => { const e = String(v || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) bad('Enter a valid email address'); return e; };

// ---------- Tours ----------

route('GET', '/tours', async () => {
  const rows = await sql`
    select o.code, o.name, o.short_name, o.tour_type, d.name as destination, o.summary, o.duration_days,
           o.price_per_person::float as price_per_person, o.max_capacity, o.min_travellers,
           (select json_build_object('trip_id', t.id, 'start_date', t.start_date, 'seats_left', s.seats_left)
              from trip t join trip_seats s on s.trip_id = t.id
             where t.tour_id = o.id and t.status in ('Open','Confirmed') and t.start_date > current_date and s.seats_left > 0
             order by t.start_date limit 1) as next_departure
    from tour o join destination d on d.id = o.destination_id
    where o.is_active and o.published_at is not null
    order by o.price_per_person`;
  return { tours: rows };
});

route('GET', '/tours/:code', async ({ params }) => {
  const [tour] = await sql`
    select o.id, o.code, o.name, o.short_name, o.tour_type, d.name as destination, o.summary, o.duration_days,
           o.price_per_person::float as price_per_person, o.max_capacity, o.min_travellers, o.pickup_note, o.good_to_know
    from tour o join destination d on d.id = o.destination_id
    where o.code = ${params.code} and o.is_active and o.published_at is not null`;
  if (!tour) notFound('No such tour');
  const itinerary = await sql`select day_label, title, detail from tour_itinerary_day where tour_id = ${tour.id} order by sort_order`;
  const inc = await sql`select included, item from tour_inclusion where tour_id = ${tour.id} order by included desc, sort_order`;
  const departures = await sql`
    select t.id as trip_id, t.start_date, t.end_date, t.status, s.capacity, s.seats_left
    from trip t join trip_seats s on s.trip_id = t.id
    where t.tour_id = ${tour.id} and t.status in ('Open','Confirmed') and t.start_date > current_date
    order by t.start_date`;
  const { id, ...rest } = tour;
  return { tour: { ...rest, itinerary, included: inc.filter((x) => x.included).map((x) => x.item),
    not_included: inc.filter((x) => !x.included).map((x) => x.item), departures } };
});

// ---------- Bookings ----------

const bookingView = async (ref, mail) => {
  const [b] = await sql`
    select b.id, b.reference, b.status, b.payment_status, b.num_travellers, b.total_amount::float as total_amount,
           b.refund_amount::float as refund_amount, b.hold_expires_at, b.pickup_location, b.created_at,
           o.code as tour_code, o.name as tour_name, o.tour_type, t.start_date, t.end_date, x.full_name as lead_name, x.email
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id join tourist x on x.id = b.tourist_id
    where b.reference = ${ref} and x.email = ${mail}`;
  if (!b) notFound('No booking with that reference and email');
  const travellers = await sql`select full_name, is_lead from booking_traveller where booking_id = ${b.id} order by is_lead desc, full_name`;
  const [r] = b.status === 'Confirmed' ? await sql`select refund_for(${b.id})::float as refund` : [{ refund: null }];
  await sql`select send_pretrip()`; // pre-trip details become due the day before; sent once per booking
  const messages = await sql`select subject, body, created_at from guest_message where booking_id = ${b.id} order by created_at desc, subject`;
  const { id, ...rest } = b;
  return { ...rest, travellers, messages, refund_if_cancelled_now: r.refund };
};

route('POST', '/bookings', async ({ body }) => {
  const mail = email(body.email);
  const names = Array.isArray(body.travellers) ? body.travellers.map((s) => String(s || '').trim()) : [];
  if (!names.length || names.some((n) => !n)) bad('Give a name for each traveller');
  if (names.length > 20) bad('Too many travellers');
  if (!body.trip_id) bad('Choose a departure');
  const [tourist] = await sql`
    insert into tourist(full_name, email, phone, country) values (${names[0]}, ${mail}, ${body.phone || null}, ${body.country || null})
    on conflict (email) do update set phone = coalesce(excluded.phone, tourist.phone)
    returning id`;
  const [b] = await sql`select reference from hold_booking(${tourist.id}, ${body.trip_id}, ${names.length}, ${names}, ${body.pickup || null})`;
  return { status: 201, body: await bookingView(b.reference, mail) };
});

route('GET', '/bookings/:ref', async ({ params, query }) => ({ booking: await bookingView(params.ref, email(query.email)) }));

route('POST', '/bookings/:ref/pay', async ({ params, body }) => {
  const mail = email(body.email); const b = await bookingView(params.ref, mail);
  const card = String(body.card_number || '').replace(/\s/g, '');
  if (!/^\d{16}$/.test(card)) bad('Enter the 16-digit card number');
  const approved = card !== DECLINE_CARD;
  const [{ id }] = await sql`select id from booking where reference = ${b.reference}`;
  await sql`select * from pay_booking(${id}, ${approved ? 'SIM-' + Date.now() : null}, ${approved})`;
  const out = await bookingView(b.reference, mail);
  return { status: approved ? 200 : 402, body: approved ? { ...out, message: 'Payment accepted' } : { ...out, error: 'Your card was declined. Your seats are still held, so you can try another card.' } };
});

route('POST', '/bookings/:ref/cancel', async ({ params, body }) => {
  const mail = email(body.email); const b = await bookingView(params.ref, mail);
  const [{ id }] = await sql`select id from booking where reference = ${b.reference}`;
  await sql`select * from cancel_booking(${id})`;
  return { booking: await bookingView(b.reference, mail) };
});

route('POST', '/bookings/:ref/pickup', async ({ params, body }) => {
  const mail = email(body.email); const b = await bookingView(params.ref, mail);
  const pickup = String(body.pickup || '').trim();
  if (!pickup) bad('Enter where we pick you up');
  if (pickup.length > 200) bad('Keep the pick-up place under 200 characters');
  if (!['Held', 'Confirmed'].includes(b.status)) conflict('Only an active booking can change its pick-up');
  const [{ started }] = await sql`select ${b.start_date}::date <= (now() at time zone 'Africa/Cairo')::date as started`;
  if (started) conflict('The trip has started, so the pick-up can no longer change. Please contact your guide.');
  await sql`update booking set pickup_location = ${pickup} where reference = ${b.reference}`;
  return { booking: await bookingView(b.reference, mail) };
});

// ---------- Staff views (sign-in added in a later step) ----------

route('GET', '/settings', async () => ({ settings: await sql`select category, name, value::float as value, unit, description from setting order by category, name` }));
route('GET', '/minimum-check', async () => ({ departures: await sql`select short_name as tour, start_date, booked, min_travellers, check_date, state from minimum_check order by start_date` }));


// ---------- Staff sign-in ----------

const SESSION_HOURS = 12;
const sha = (t) => createHash('sha256').update(t).digest('hex');

// Returns the signed-in staff member, or refuses. roles: list of allowed roles, or null for any.
const staffFrom = async (headers, roles = null) => {
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '');
  if (!m) denied('Sign in as staff first');
  const [st] = await sql`
    select s.id, s.full_name, s.email, s.role, s.health_access from staff_session x join staff s on s.id = x.staff_id
    where x.token_hash = ${sha(m[1])} and x.expires_at > now() and s.is_active`;
  if (!st) denied('Your session has ended. Sign in again');
  if (roles && !roles.includes(st.role)) forbidden('Your role cannot do this');
  return st;
};

route('POST', '/staff/login', async ({ body }) => {
  const mail = email(body.email);
  if (!body.password) bad('Enter your password');
  const [{ id } = {}] = await sql`select check_staff_password(${mail}, ${String(body.password)}) as id`;
  if (!id) denied('Wrong email or password');
  const token = randomBytes(32).toString('base64url');
  await sql`delete from staff_session where expires_at < now()`;
  await sql`insert into staff_session(token_hash, staff_id, expires_at) values (${sha(token)}, ${id}, now() + make_interval(hours => ${SESSION_HOURS}))`;
  const [me] = await sql`select full_name, email, role from staff where id = ${id}`;
  return { token, expires_in_hours: SESSION_HOURS, staff: me };
});

route('POST', '/staff/logout', async ({ headers }) => {
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '');
  if (m) await sql`delete from staff_session where token_hash = ${sha(m[1])}`;
  return { signed_out: true };
});

route('GET', '/staff/me', async ({ headers }) => {
  const { id, ...me } = await staffFrom(headers); return { staff: me };
});

// ---------- Staff console ----------

const OFFICE = ['Managing Director', 'Customer Care'];
const MD = ['Managing Director'];

route('GET', '/staff/departures', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  const rows = await sql`
    select t.id as trip_id, o.short_name as tour, t.start_date, t.end_date, t.status, g.full_name as guide,
           s.booked, s.capacity, s.seats_left, o.min_travellers, m.state as minimum,
           (select coalesce(sum(cost),0)::float from trip_preparation p where p.trip_id = t.id) as prep_cost,
           (select count(*)::int from trip_preparation p where p.trip_id = t.id) as prep_items,
           (s.booked * o.price_per_person)::float as revenue
    from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id
    left join staff g on g.id = t.guide_id left join minimum_check m on m.trip_id = t.id
    order by t.start_date, o.short_name`;
  return { departures: rows };
});

// Guides for a departure: who covers the tour's destination and who is free on its dates.
const guideOptions = (tripId) => sql`
  select g.id, g.full_name,
         exists (select 1 from guide_destination gd where gd.staff_id = g.id and gd.destination_id = o.destination_id) as covers,
         (select o2.short_name || ' ' || to_char(t2.start_date, 'FMDD Mon') from trip t2 join tour o2 on o2.id = t2.tour_id
           where t2.guide_id = g.id and t2.id <> t.id and t2.status <> 'Cancelled'
             and t2.start_date <= t.end_date and t2.end_date >= t.start_date limit 1) as busy_with,
         exists (select 1 from guide_day_off d where d.staff_id = g.id and d.from_date <= t.end_date and d.to_date >= t.start_date) as day_off
  from staff g, trip t join tour o on o.id = t.tour_id
  where t.id = ${tripId} and g.role = 'Guide' and g.is_active
  order by 3 desc, g.full_name`;

route('GET', '/staff/tours', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  return { tours: await sql`select code, short_name, duration_days, max_capacity from tour where published_at is not null order by short_name` };
});

route('POST', '/staff/departures', async ({ headers, body }) => {
  await staffFrom(headers, OFFICE);
  const [o] = await sql`select id, short_name, duration_days, max_capacity from tour where code = ${String(body.tour_code || '')} and published_at is not null`;
  if (!o) bad('Choose a tour');
  const start = String(body.start_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start))) bad('Enter a start date');
  const [{ ok }] = await sql`select ${start}::date > (now() at time zone 'Africa/Cairo')::date as ok`;
  if (!ok) bad('The start date must be after today');
  const cap = body.capacity == null || body.capacity === '' ? o.max_capacity : Number(body.capacity);
  if (!Number.isInteger(cap) || cap < 1) bad('Enter the number of seats');
  if (cap > o.max_capacity) bad(`${o.short_name} takes up to ${o.max_capacity} travellers`);
  const [dup] = await sql`select 1 from trip where tour_id = ${o.id} and start_date = ${start}`;
  if (dup) conflict(`${o.short_name} already has a departure on that date`);
  const [t] = await sql`insert into trip(tour_id, start_date, end_date, capacity) values (${o.id}, ${start}, ${start}::date + ${o.duration_days - 1}::int, ${cap}) returning id as trip_id`;
  return { status: 201, body: { departure: t } };
});

route('PUT', '/staff/departures/:id/guide', async ({ headers, params, body }) => {
  await staffFrom(headers, OFFICE);
  const [t] = await sql`select id, start_date <= (now() at time zone 'Africa/Cairo')::date as started, status from trip where id = ${params.id}`;
  if (!t) notFound('No such departure');
  if (t.status === 'Cancelled' || t.status === 'Completed') conflict('This departure is closed');
  if (t.started) conflict('This departure has already left, so the guide cannot change here');
  if (body.guide_id == null || body.guide_id === '') {
    await sql`update trip set guide_id = null where id = ${t.id}`; return { guide: null };
  }
  const g = (await guideOptions(t.id)).find((x) => x.id === body.guide_id);
  if (!g) bad('Choose one of the guides');
  if (!g.covers) conflict(`${g.full_name} does not guide this destination`);
  if (g.busy_with) conflict(`${g.full_name} is already guiding ${g.busy_with} on these dates`);
  if (g.day_off) conflict(`${g.full_name} has a day off on these dates`);
  await sql`update trip set guide_id = ${g.id} where id = ${t.id}`;
  return { guide: { id: g.id, full_name: g.full_name } };
});

route('GET', '/staff/departures/:id', async ({ headers, params }) => {
  await staffFrom(headers, OFFICE);
  const [dep] = await sql`
    select t.id as trip_id, o.short_name as tour, t.start_date, t.end_date, t.status, t.guide_id, g.full_name as guide, s.booked, s.capacity, s.seats_left
    from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id left join staff g on g.id = t.guide_id
    where t.id = ${params.id}`;
  if (!dep) notFound('No such departure');
  const guests = await sql`
    select b.reference, b.status, b.num_travellers, x.full_name as lead, x.email, x.phone, b.pickup_location,
           coalesce(json_agg(bt.full_name order by bt.is_lead desc, bt.full_name), '[]') as travellers
    from booking b join tourist x on x.id = b.tourist_id left join booking_traveller bt on bt.booking_id = b.id
    where b.trip_id = ${params.id} and b.status = 'Confirmed'
    group by b.id, x.id order by x.full_name`;
  const prep = await sql`
    select p.item_type, sp.name as supplier, p.booking_reference, p.cost::float as cost, p.status
    from trip_preparation p left join supplier sp on sp.id = p.supplier_id where p.trip_id = ${params.id} order by p.item_type`;
  await sql`select send_pretrip()`;
  const [pre] = await sql`
    select count(*)::int as bookings, count(g.id)::int as sent, max(g.created_at) as last_sent
    from booking b left join guest_message g on g.booking_id = b.id and g.template_code = 'pre'
    where b.trip_id = ${params.id} and b.status = 'Confirmed'`;
  return { departure: dep, guests, preparation: prep, pretrip: pre, guides: await guideOptions(params.id) };
});

route('POST', '/staff/departures/:id/pretrip', async ({ headers, params }) => {
  await staffFrom(headers, OFFICE);
  const [t] = await sql`select id, start_date < (now() at time zone 'Africa/Cairo')::date as past from trip where id = ${params.id}`;
  if (!t) notFound('No such departure');
  if (t.past) conflict('This departure has already left');
  const [{ n }] = await sql`select send_pretrip(${params.id}) as n`;
  return { sent: n };
});

route('PUT', '/staff/settings/:name', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const v = Number(body.value);
  if (!Number.isFinite(v) || v < 0) bad('Enter a number of 0 or more');
  if (params.name.endsWith('percent') && v > 100) bad('A percentage cannot be more than 100');
  const [row] = await sql`update setting set value = ${v}, updated_by = ${me.id}, updated_at = now() where name = ${params.name}
    returning category, name, value::float as value, unit`;
  if (!row) notFound('No such setting');
  return { setting: row };
});

route('GET', '/staff/approvals', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  const rows = await sql`
    select r.id, r.type, r.subject, r.approval_status, r.approval_amount::float as amount, r.created_at,
           x.full_name as guest, b.reference, a.full_name as raised_by, d.full_name as decided_by, r.decided_at
    from request r left join tourist x on x.id = r.tourist_id left join booking b on b.id = r.booking_id
    left join staff a on a.id = r.assigned_staff_id left join staff d on d.id = r.decided_by
    where r.approval_status <> 'Not needed' order by (r.approval_status = 'Waiting') desc, r.created_at desc`;
  return { approvals: rows };
});

route('POST', '/staff/approvals/:id', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  if (!['Approved', 'Declined'].includes(body.decision)) bad('Decision must be Approved or Declined');
  const [row] = await sql`update request set approval_status = ${body.decision}, decided_by = ${me.id}, decided_at = now()
    where id = ${params.id} and approval_status = 'Waiting' returning id, approval_status`;
  if (!row) throw new HttpError(409, 'This approval was already decided or does not exist');
  return { approval: row };
});

// ---------- Entry point ----------

export async function handle({ method, path, query = {}, body = {}, headers = {} }) {
  const p = ('/' + String(path || '').replace(/^\/+|\/+$/g, '')).replace(/^\/api(?=\/|$)/, '') || '/';
  for (const r of routes) {
    const m = p.match(r.re); if (!m || r.method !== method) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try {
      const out = await r.fn({ params, query, headers, body: body || {} });
      return out && out.status ? out : { status: 200, body: out };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
      // Rule errors raised by the database functions
      if (e.code === 'P0001' || e.code === '22023') return { status: 409, body: { error: e.message } };
      if (e.code === 'P0002') return { status: 404, body: { error: e.message } };
      if (e.code === '22P02') return { status: 400, body: { error: 'Invalid id' } };
      if (e.code === '23505') return { status: 409, body: { error: 'That already exists' } };
      console.error(e);
      return { status: 500, body: { error: 'Something went wrong' } };
    }
  }
  if (p === '/' || p === '') return { status: 200, body: { name: 'AUC Tours API', docs: '/' } };
  return { status: 404, body: { error: 'No such endpoint' } };
}
