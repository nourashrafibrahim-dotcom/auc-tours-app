// AUC Tours API. One function handles every route so it can be tested without a server.
import { sql } from './db.js';

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => { throw new HttpError(400, m); };
const notFound = (m) => { throw new HttpError(404, m); };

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
           o.code as tour_code, o.name as tour_name, t.start_date, t.end_date, x.full_name as lead_name, x.email
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id join tourist x on x.id = b.tourist_id
    where b.reference = ${ref} and x.email = ${mail}`;
  if (!b) notFound('No booking with that reference and email');
  const travellers = await sql`select full_name, is_lead from booking_traveller where booking_id = ${b.id} order by is_lead desc, full_name`;
  const [r] = b.status === 'Confirmed' ? await sql`select refund_for(${b.id})::float as refund` : [{ refund: null }];
  const { id, ...rest } = b;
  return { ...rest, travellers, refund_if_cancelled_now: r.refund };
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
  return { status: approved ? 200 : 402, body: { ...out, message: approved ? 'Payment accepted' : 'Your card was declined. Your seats are still held.' } };
});

route('POST', '/bookings/:ref/cancel', async ({ params, body }) => {
  const mail = email(body.email); const b = await bookingView(params.ref, mail);
  const [{ id }] = await sql`select id from booking where reference = ${b.reference}`;
  await sql`select * from cancel_booking(${id})`;
  return { booking: await bookingView(b.reference, mail) };
});

// ---------- Staff views (sign-in added in a later step) ----------

route('GET', '/settings', async () => ({ settings: await sql`select category, name, value::float as value, unit, description from setting order by category, name` }));
route('GET', '/minimum-check', async () => ({ departures: await sql`select short_name as tour, start_date, booked, min_travellers, check_date, state from minimum_check order by start_date` }));

// ---------- Entry point ----------

export async function handle({ method, path, query = {}, body = {} }) {
  const p = ('/' + String(path || '').replace(/^\/+|\/+$/g, '')).replace(/^\/api(?=\/|$)/, '') || '/';
  for (const r of routes) {
    const m = p.match(r.re); if (!m || r.method !== method) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try {
      const out = await r.fn({ params, query, body: body || {} });
      return out && out.status ? out : { status: 200, body: out };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
      // Rule errors raised by the database functions
      if (e.code === 'P0001' || e.code === '22023') return { status: 409, body: { error: e.message } };
      if (e.code === 'P0002') return { status: 404, body: { error: e.message } };
      if (e.code === '22P02') return { status: 400, body: { error: 'Invalid id' } };
      console.error(e);
      return { status: 500, body: { error: 'Something went wrong' } };
    }
  }
  if (p === '/' || p === '') return { status: 200, body: { name: 'AUC Tours API', docs: '/' } };
  return { status: 404, body: { error: 'No such endpoint' } };
}
