// AUC Tours API. One function handles every route so it can be tested without a server.
import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { sql } from './db.js';
import { tourChecks, fixMessage } from '../public/assets/tourcheck.js';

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
           o.price_per_person::float as price_per_person, o.max_capacity, o.min_travellers, o.pickup_note,
           (select round(avg(rating), 1)::float from public_review v where v.tour_id = o.id) as rating,
           (select count(*)::int from public_review v where v.tour_id = o.id) as review_count,
           -- Each date carries its own cancellation terms (audit N-02), so a card never claims free cancellation inside the window.
           (select json_build_object('trip_id', t.id, 'start_date', t.start_date, 'seats_left', s.seats_left, 'cancel_terms', cancel_terms(t.id))
              from trip t join trip_seats s on s.trip_id = t.id
             where t.tour_id = o.id and t.status in ('Open','Confirmed') and t.start_date > current_date and s.seats_left > 0
             order by t.start_date limit 1) as next_departure,
           -- Every open date with seats, for the date filter on the tour list.
           (select coalesce(json_agg(json_build_object('trip_id', t.id, 'start_date', t.start_date, 'seats_left', s.seats_left, 'cancel_terms', cancel_terms(t.id)) order by t.start_date), '[]')
              from trip t join trip_seats s on s.trip_id = t.id
             where t.tour_id = o.id and t.status in ('Open','Confirmed') and t.start_date > current_date and s.seats_left > 0) as departures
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
  const reviews = await sql`select v.id, v.author_name, v.rating, v.review_text, v.posted_at, v.reply_text, v.replied_at, s.full_name as replied_by
    from public_review v left join staff s on s.id = v.replied_by where v.tour_id = ${tour.id} order by v.posted_at desc limit 20`;
  const [{ rating, review_count }] = await sql`select round(avg(rating), 1)::float as rating, count(*)::int as review_count from public_review where tour_id = ${tour.id}`;
  const departures = await sql`
    select t.id as trip_id, t.start_date, t.end_date, t.status, s.capacity, s.seats_left, cancel_terms(t.id) as cancel_terms
    from trip t join trip_seats s on s.trip_id = t.id
    where t.tour_id = ${tour.id} and t.status in ('Open','Confirmed') and t.start_date > current_date
    order by t.start_date`;
  const { id, ...rest } = tour;
  return { tour: { ...rest, itinerary, rating, review_count, reviews: reviews.map((v) => ({ ...v, author_name: publicName(v.author_name) })), included: inc.filter((x) => x.included).map((x) => x.item),
    not_included: inc.filter((x) => !x.included).map((x) => x.item), departures } };
});

// ---------- Bookings ----------

// The itinerary of a trip with what the guide has marked done. planned_day comes from the day label ("Day 3", "Days 2 to 4").
const tripStops = (tripId) => sql`
  select d.id, d.day_label, d.title, d.detail, m.reported_at as done_at, m.guide_note as note,
         nullif(substring(d.day_label from '\\d+'), '')::int as planned_day
  from trip t join tour_itinerary_day d on d.tour_id = t.tour_id left join trip_milestone m on m.trip_id = t.id and m.itinerary_day_id = d.id
  where t.id = ${tripId} order by d.sort_order`;

const bookingView = async (ref, mail) => {
  const [b] = await sql`
    select b.id, b.reference, b.status, b.payment_status, b.num_travellers, b.total_amount::float as total_amount,
           b.refund_amount::float as refund_amount, b.hold_expires_at, b.pickup_location, b.whatsapp, b.created_at,
           o.code as tour_code, o.name as tour_name, o.tour_type, t.start_date, t.end_date, x.full_name as lead_name, x.email,
           o.id as tour_id, t.status as trip_status, t.cancel_reason, t.choice_deadline, b.moved_to_booking_id, to_char(o.pickup_time, 'FMHH24:MI') as pickup_time,
           t.offer_dates, t.risk_note, t.risk_at,
           case when t.start_date - 1 <= (now() at time zone 'Africa/Cairo')::date then g.full_name end as guide
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id join tourist x on x.id = b.tourist_id
    left join staff g on g.id = t.guide_id
    where b.reference = ${ref} and x.email = ${mail}`;
  if (!b) notFound('No booking with that reference and email');
  await sql`select settle_cancelled_trips(), tick_trips()`;
  [{ trip_status: b.trip_status }] = await sql`select t.status as trip_status from booking b join trip t on t.id = b.trip_id where b.id = ${b.id}`;
  const travellers = await sql`select full_name, is_lead from booking_traveller where booking_id = ${b.id} order by is_lead desc, full_name`;
  const [r] = b.status === 'Confirmed' ? await sql`select refund_for(${b.id})::float as refund` : [{ refund: null }];
  // The terms this booking was made under, for this date (shown before payment and on My trip).
  const [{ terms: cancel_terms }] = ['Held', 'Confirmed'].includes(b.status) ? await sql`select cancel_terms(trip_id, id) as terms from booking where id = ${b.id}` : [{ terms: null }];
  await sql`select send_pretrip()`; // pre-trip details become due the day before; sent once per booking
  const messages = await sql`select subject, body, created_at from guest_message where booking_id = ${b.id} order by created_at desc, subject`;
  const [feedback] = await sql`select f.score, f.comments, f.created_at, (select json_build_object('rating', v.rating, 'text', v.review_text, 'reply', v.reply_text) from public_review v where v.feedback_id = f.id limit 1) as review
    from feedback f where f.booking_id = ${b.id}`;
  const cairoToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const started = b.start_date <= cairoToday;
  // A trip can be scored once it has finished: the guide ticked the last stop, or its last day has passed.
  const finished = b.trip_status === 'Completed' || b.end_date < cairoToday;
  let trip_cancelled = null;
  if (b.trip_status === 'Cancelled') {
    const all = await sql`select t.id as trip_id, t.start_date, s.seats_left from trip t join trip_seats s on s.trip_id = t.id
      where t.tour_id = ${b.tour_id} and t.status in ('Open','Confirmed') and t.start_date > current_date and s.seats_left >= ${b.num_travellers} order by t.start_date`;
    // Only the dates the managing director offered: any date, the next one with seats, or none (refund only).
    const alternatives = b.offer_dates === 'none' ? [] : b.offer_dates === 'next' ? all.slice(0, 1) : all;
    trip_cancelled = { reason: b.cancel_reason, deadline: b.choice_deadline, choice_open: b.status === 'Confirmed', alternatives, offer_dates: b.offer_dates };
  }
  const [moved] = b.status === 'Moved' ? await sql`select nb.reference, t.start_date from booking nb join trip t on t.id = nb.trip_id where nb.id = ${b.moved_to_booking_id}` : [null];
  let progress = null;
  if (started && b.status === 'Confirmed' && b.trip_status !== 'Cancelled') {
    const [{ trip_id }] = await sql`select trip_id from booking where id = ${b.id}`;
    const stops = await tripStops(trip_id);
    progress = { done: stops.filter((x) => x.done_at).length, total: stops.length, finished: b.trip_status === 'Completed', stops: stops.map(({ id: _i, note: _n, ...x }) => x) };
  }
  // An "at risk" notice from the office (for example a weather watch) while the trip can still go ahead.
  const risk = b.risk_at && b.status === 'Confirmed' && b.trip_status !== 'Cancelled' && b.end_date >= cairoToday ? { message: b.risk_note, posted_at: b.risk_at } : null;
  const { id, tour_id, trip_status, cancel_reason, choice_deadline, moved_to_booking_id, offer_dates, risk_note, risk_at, ...rest } = b;
  const itin = messages.filter((m) => m.subject === 'Itinerary updated').map((m) => m.created_at).sort().pop() || null;
  // The guest's own requests about this booking (theirs by email), so replies reach a guest without an account; metadata only.
  const requests = await sql`select r.reference, r.subject, r.type, r.status, r.waiting_on, r.created_at,
      (select max(u.created_at) from request_update u where u.request_id = r.id and not u.from_guest and not u.internal and not u.automatic) as last_reply_at
    from request r where r.booking_id = ${b.id} and r.contact_email = ${mail} order by r.created_at desc limit 20`;
  const [{ shared: health_shared }] = await sql`select exists (select 1 from health_question h where h.booking_id = ${b.id}) as shared`;
  return { ...rest, risk, itinerary_updated_at: itin, travellers, messages, requests, health_shared, refund_if_cancelled_now: r.refund, cancel_terms, feedback: feedback || null, can_score: b.status === 'Confirmed' && finished && b.trip_status !== 'Cancelled' && !feedback, trip_cancelled, moved_to: moved || null, progress };
};

route('POST', '/bookings', async ({ body }) => {
  const mail = email(body.email);
  const names = Array.isArray(body.travellers) ? body.travellers.map((s) => String(s || '').trim()) : [];
  if (!names.length || names.some((n) => !n)) bad('Give a name for each traveller');
  if (names.length > 20) bad('Too many travellers');
  if (!body.trip_id) bad('Choose a departure');
  const notes = String(body.notes || '').trim(); if (notes.length > 1000) bad('Keep the note under 1,000 characters');
  // WhatsApp: the same as the phone unless the guest gave another number.
  const whatsapp = String(body.whatsapp || body.phone || '').trim();
  if (whatsapp.length > 40) bad('Keep the WhatsApp number under 40 characters');
  if (body.whatsapp && !/^\+[\d\s()-]{6,}$/.test(whatsapp)) bad('Enter the WhatsApp number with + and the country code');
  const [tourist] = await sql`
    insert into tourist(full_name, email, phone, country) values (${names[0]}, ${mail}, ${body.phone || null}, ${body.country || null})
    on conflict (email) do update set phone = coalesce(excluded.phone, tourist.phone)
    returning id`;
  const [b] = await sql`select reference from hold_booking(${tourist.id}, ${body.trip_id}, ${names.length}, ${names}, ${body.pickup || null})`;
  if (notes || whatsapp) await sql`update booking set guest_notes = ${notes || null}, whatsapp = ${whatsapp || null} where reference = ${b.reference}`;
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

// A cancelled departure: the guest moves to another date of the same tour, or takes the full refund.
route('POST', '/bookings/:ref/move', async ({ params, body }) => {
  const mail = email(body.email);
  if (!body.trip_id) bad('Pick a date');
  const [nb] = await sql`select reference from move_booking(${params.ref.toUpperCase()}, ${mail}, ${String(body.trip_id)})`;
  return { booking: await bookingView(nb.reference, mail), old_reference: params.ref.toUpperCase() };
});
route('POST', '/bookings/:ref/refund', async ({ params, body }) => {
  const mail = email(body.email);
  const [b] = await sql`select b.id from booking b join tourist x on x.id = b.tourist_id where b.reference = ${params.ref.toUpperCase()} and x.email = ${mail}`;
  if (!b) notFound('No booking with that reference and email');
  await sql`select refund_cancelled_booking(${b.id})`;
  return { booking: await bookingView(params.ref.toUpperCase(), mail) };
});

// Guests see only the rules the app shows them (refund terms, reply times); staff see every setting.
const PUBLIC_SETTINGS = ['full_refund_days', 'partial_refund_hours', 'partial_refund_percent', 'hold_minutes', 'reply_minutes', 'health_reply_hours', 'low_score', 'minimum_check_days', 'escalate_minutes'];
route('GET', '/settings', async ({ headers }) => {
  const staff = headers.authorization ? await staffFrom(headers, OFFICE.concat(GUIDE)).catch(() => null) : null;
  const rows = await sql`select category, name, value::float as value, unit, description from setting order by category, name`;
  return { settings: staff ? rows : rows.filter((r) => PUBLIC_SETTINGS.includes(r.name)).map(({ name, value, unit }) => ({ name, value, unit })) };
});
route('GET', '/minimum-check', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  return { departures: await sql`select short_name as tour, start_date, booked, min_travellers, check_date, state from minimum_check order by start_date` };
});


// ---------- Feedback and public reviews (process 6) ----------
// "Marco R." for the public tour page; the full name stays with the booking.
const publicName = (n) => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };

route('POST', '/bookings/:ref/feedback', async ({ params, body }) => {
  const mail = email(body.email);
  const score = Number(body.score); if (!Number.isInteger(score) || score < 1 || score > 5) bad('Pick a score from 1 to 5');
  const comments = String(body.comments || '').trim().slice(0, 2000);
  const before = await bookingView(params.ref.toUpperCase(), mail);
  if (!before.feedback && !before.can_score) conflict('You can score this trip once it has finished');
  const [r] = await sql`select * from record_feedback(${params.ref}, ${mail}, ${score}, ${comments})`;
  return { status: 201, body: { feedback: { score: r.score, low: r.low, request_reference: r.request_reference }, booking: await bookingView(params.ref.toUpperCase(), mail) } };
});

// A public review is written by a guest who scored the trip; it shows on the tour page with the manager's reply.
route('POST', '/reviews', async ({ body }) => {
  const mail = email(body.email); const ref = String(body.booking_reference || '').trim().toUpperCase();
  const rating = Number(body.rating); if (!Number.isInteger(rating) || rating < 1 || rating > 5) bad('Pick a rating from 1 to 5');
  const txt = text(body.text, 10, 2000, 'your review');
  const [f] = await sql`select f.id, t.tour_id, x.full_name from feedback f join booking b on b.id = f.booking_id join trip t on t.id = b.trip_id join tourist x on x.id = b.tourist_id
    where b.reference = ${ref} and x.email = ${mail}`;
  if (!f) conflict('Score your trip in My trip first, then write your review');
  if ((await sql`select 1 from public_review where feedback_id = ${f.id}`).length) conflict('You already wrote a review for this trip');
  const [v] = await sql`insert into public_review(feedback_id, tour_id, author_name, platform, rating, review_text) values (${f.id}, ${f.tour_id}, ${f.full_name}, 'AUC Tours site', ${rating}, ${txt}) returning id, posted_at`;
  return { status: 201, body: { review: { id: v.id, posted_at: v.posted_at, author_name: publicName(f.full_name) } } };
});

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
  // A reviewer has no console access (database access left the console): every route refuses the role.
  if (roles === 'any') return st;
  if (st.role === 'Reviewer' && !(roles && roles.includes('Reviewer'))) forbidden('Your role cannot do this');
  if (roles && !roles.includes(st.role)) forbidden('Your role cannot do this');
  return st;
};

route('POST', '/staff/login', async ({ body }) => {
  const mail = email(body.email);
  if (!body.password) bad('Enter your password');
  const [{ id } = {}] = await sql`select check_staff_password(${mail}, ${String(body.password)}) as id`;
  // Database access left the console (the course instructor has a Supabase invite), so a reviewer account opens nothing.
  if (!id && (await sql`select is_reviewer_password(${mail}, ${String(body.password)}) as r`)[0].r) forbidden('This account has no console access.');
  if (!id) denied('Wrong email or password');
  if ((await sql`select role from staff where id = ${id}`)[0].role === 'Reviewer') forbidden('This account has no console access.');
  const token = randomBytes(32).toString('base64url');
  await sql`delete from staff_session where expires_at < now()`;
  await sql`insert into staff_session(token_hash, staff_id, expires_at) values (${sha(token)}, ${id}, now() + make_interval(hours => ${SESSION_HOURS}))`;
  const [me] = await sql`select full_name, email, role, health_access from staff where id = ${id}`;
  return { token, expires_in_hours: SESSION_HOURS, staff: me };
});

route('POST', '/staff/logout', async ({ headers }) => {
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '');
  if (m) await sql`delete from staff_session where token_hash = ${sha(m[1])}`;
  return { signed_out: true };
});

route('GET', '/staff/me', async ({ headers }) => {
  const { id, ...me } = await staffFrom(headers, 'any'); return { staff: me };
});

// ---------- My settings (every console role and guides): profile, own password, a copy of my data ----------
const myProfile = (id) => sql`select full_name, email, phone, languages, role, health_access from staff where id = ${id}`;

route('GET', '/staff/me/profile', async ({ headers }) => {
  const me = await staffFrom(headers, 'any');
  return { staff: (await myProfile(me.id))[0] };
});

route('PUT', '/staff/me', async ({ headers, body }) => {
  const me = await staffFrom(headers, 'any');
  const name = text(body.full_name, 2, 80, 'your full name');
  const phone = String(body.phone || '').trim();
  if (phone.length > 40) bad('Keep the phone number under 40 characters');
  if (phone && !/^\+?[\d\s()-]{6,}$/.test(phone)) bad('Enter a phone number using digits, spaces and an optional +');
  const languages = String(body.languages || '').trim();
  if (languages.length > 120) bad('Keep the languages under 120 characters');
  await sql`update staff set full_name = ${name}, phone = ${phone || null}, languages = ${languages || null} where id = ${me.id}`;
  return { staff: (await myProfile(me.id))[0] };
});

// Changing my own password: the current one first; every other session of mine ends, this one stays.
route('POST', '/staff/me/password', async ({ headers, body }) => {
  const me = await staffFrom(headers, 'any');
  if (!body.current_password) bad('Enter your current password');
  const next = String(body.new_password || '');
  if (next.length < 10) bad('Use at least 10 characters for the new password');
  if (body.confirm_password !== undefined && String(body.confirm_password) !== next) bad('The two new passwords do not match');
  const [{ id } = {}] = await sql`select check_staff_password(${me.email}, ${String(body.current_password)}) as id`;
  if (!id) return { status: 403, body: { error: 'Your current password is not right', field: 'current_password' } };
  if (next === String(body.current_password)) bad('Choose a new password that differs from the current one');
  try { await sql`select set_staff_password(${me.email}, ${next})`; }
  catch (e) { if (e.code === 'P0001') bad(e.message); throw e; }
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '');
  const ended = await sql`delete from staff_session where staff_id = ${me.id} and token_hash <> ${sha(m[1])} returning 1`;
  return { changed: true, other_sessions_ended: ended.length };
});

// A copy of my own staff record and what I did in the system. Never other people's details, never the password hash.
route('GET', '/staff/me/export', async ({ headers }) => {
  const me = await staffFrom(headers, 'any');
  const [profile] = await sql`select full_name, email, phone, languages, role, health_access, is_active, created_at from staff where id = ${me.id}`;
  const destinations = await sql`select d.name from guide_destination gd join destination d on d.id = gd.destination_id where gd.staff_id = ${me.id} order by d.name`;
  const days_off = await sql`select from_date, to_date, note from guide_day_off where staff_id = ${me.id} order by from_date`;
  const replies = await sql`select r.reference as request, u.body as text, u.internal as internal_note, u.created_at from request_update u join request r on r.id = u.request_id
    where u.staff_id = ${me.id} order by u.created_at`;
  const decisions = await sql`select reference as request, type, approval_status as decision, approval_amount::float as amount, decided_at from request where decided_by = ${me.id} order by decided_at`;
  const review_replies = await sql`select o.name as tour, v.reply_text as text, v.replied_at from public_review v left join tour o on o.id = v.tour_id where v.replied_by = ${me.id} order by v.replied_at`;
  const health_answers = await sql`select reference, answered_at from health_question where answered_by = ${me.id} order by answered_at`;
  const milestones = await sql`select o.name as tour, t.start_date, m.milestone, m.done, m.guide_note as note, m.reported_at from trip_milestone m join trip t on t.id = m.trip_id join tour o on o.id = t.tour_id
    where m.reported_by = ${me.id} order by m.reported_at`;
  const problems = await sql`select o.name as tour, t.start_date, p.description, p.reported_at from trip_problem p join trip t on t.id = p.trip_id join tour o on o.id = t.tour_id where p.reported_by = ${me.id} order by p.reported_at`;
  const trips_guided = await sql`select o.name as tour, t.start_date, t.end_date, t.status from trip t join tour o on o.id = t.tour_id where t.guide_id = ${me.id} order by t.start_date`;
  const go_aheads = await sql`select o.name as tour, t.start_date, t.go_ahead_at from trip t join tour o on o.id = t.tour_id where t.go_ahead_by = ${me.id} order by t.go_ahead_at`;
  const settings_changed = await sql`select name, value::float as value, updated_at from setting where updated_by = ${me.id} order by updated_at`;
  const templates_changed = await sql`select code, name, updated_at from message_template where updated_by = ${me.id} order by updated_at`;
  const [{ n: sessions }] = await sql`select count(*)::int as n from staff_session where staff_id = ${me.id} and expires_at > now()`;
  return { exported_at: new Date().toISOString(), profile: { ...profile, destinations: destinations.map((d) => d.name), days_off }, signed_in_sessions: sessions,
    actions: { replies, decisions, review_replies, health_answers: health_answers.map((h) => ({ ...h, note: 'The question and answer text stays encrypted for the health team.' })),
      milestones, problems, trips_guided, go_aheads, settings_changed, templates_changed } };
});

// ---------- Traveller accounts ----------

// Returns the signed-in traveller, or refuses.
const touristFrom = async (headers) => {
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '');
  if (!m) denied('Sign in first');
  const [t] = await sql`
    select x.id, x.full_name, x.email, x.phone from tourist_session s join tourist x on x.id = s.tourist_id
    where s.token_hash = ${sha(m[1])} and s.expires_at > now()`;
  if (!t) denied('Your session has ended. Sign in again');
  return t;
};

const touristSession = async (id) => {
  const token = randomBytes(32).toString('base64url');
  await sql`delete from tourist_session where expires_at < now()`;
  await sql`insert into tourist_session(token_hash, tourist_id, expires_at) values (${sha(token)}, ${id}, now() + make_interval(hours => ${SESSION_HOURS}))`;
  const [me] = await sql`select full_name, email, phone from tourist where id = ${id}`;
  return { token, expires_in_hours: SESSION_HOURS, tourist: me };
};

route('POST', '/account', async ({ body }) => {
  const mail = email(body.email);
  if (!body.password) bad('Enter a password');
  const ref = String(body.booking_reference || '').trim().toUpperCase().slice(0, 20) || null;
  let id;
  try {
    [{ id }] = await sql`select register_tourist(${String(body.name || '')}, ${mail}, ${String(body.password)}, ${body.phone ? String(body.phone).trim() : null}, ${ref}) as id`;
  } catch (e) {
    // A guest who booked without an account proves the email is theirs with one of its booking references (as My trip does).
    if (e.code === 'P0001' && e.hint === 'claim') return { status: 409, body: { error: e.message, claim: 'booking' } };
    if (e.code === 'P0001') (/already exists/.test(e.message) ? conflict(e.message) : bad(e.message)); throw e;
  }
  return { status: 201, body: await touristSession(id) };
});

route('POST', '/account/login', async ({ body }) => {
  const mail = email(body.email);
  if (!body.password) bad('Enter your password');
  const [{ id } = {}] = await sql`select check_tourist_password(${mail}, ${String(body.password)}) as id`;
  if (!id) denied('Wrong email or password');
  return touristSession(id);
});

route('POST', '/account/logout', async ({ headers }) => {
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '');
  if (m) await sql`delete from tourist_session where token_hash = ${sha(m[1])}`;
  return { signed_out: true };
});

route('GET', '/account/me', async ({ headers }) => {
  const { id, ...me } = await touristFrom(headers); return { tourist: me };
});

route('PUT', '/account/me', async ({ headers, body }) => {
  const me = await touristFrom(headers);
  const name = text(body.name, 2, 80, 'your full name');
  const mail = email(body.email);
  const phone = body.phone ? String(body.phone).trim().slice(0, 40) : null;
  if (mail !== me.email && (await sql`select 1 from tourist where email = ${mail} and id <> ${me.id}`).length) conflict('That email is used by another account');
  const [row] = await sql`update tourist set full_name = ${name}, email = ${mail}, phone = ${phone} where id = ${me.id} returning full_name, email, phone`;
  return { tourist: row };
});

route('PUT', '/account/password', async ({ headers, body }) => {
  const me = await touristFrom(headers);
  if (!body.current_password) bad('Enter your current password');
  const [{ id } = {}] = await sql`select check_tourist_password(${me.email}, ${String(body.current_password)}) as id`;
  if (!id) denied('Wrong password');
  try { await sql`select set_tourist_password(${me.id}, ${String(body.new_password || '')})`; }
  catch (e) { if (e.code === 'P0001') bad(e.message); throw e; }
  return { changed: true };
});

route('GET', '/account/bookings', async ({ headers }) => {
  const me = await touristFrom(headers);
  await sql`select settle_cancelled_trips(), tick_trips()`;
  const bookings = await sql`
    select b.reference, b.status, b.payment_status, b.num_travellers, b.total_amount::float as total_amount, b.hold_expires_at, b.pickup_location,
           o.code as tour_code, o.name as tour_name, o.tour_type, t.start_date, t.end_date, t.status as trip_status
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id
    where b.tourist_id = ${me.id}
    order by (t.start_date >= current_date) desc,
             case when t.start_date >= current_date then t.start_date end asc,
             case when t.start_date < current_date then t.start_date end desc, b.created_at desc`;
  return { bookings };
});

route('GET', '/account/messages', async ({ headers }) => {
  const me = await touristFrom(headers);
  const messages = await sql`
    select g.id, g.subject, g.body, g.created_at, b.reference, o.name as tour_name, t.start_date
    from guest_message g join booking b on b.id = g.booking_id join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id
    where b.tourist_id = ${me.id} order by g.created_at desc, g.subject`;
  return { messages };
});

// ---------- Staff console ----------

const OFFICE = ['Managing Director', 'Customer Care'];
const MD = ['Managing Director'];

// Map 3 step 12: the standard checklist items by tour type.
const PREP_NEED = { Health: ['Transport', 'Hotel', 'Clinic'], Safari: ['Transport', 'Accommodation', 'Meals'] };
route('GET', '/staff/departures', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  await sql`select settle_cancelled_trips(), tick_trips()`; // refunds after the deadline; trips start and finish by the calendar
  const rows = await sql`
    select t.id as trip_id, o.short_name as tour, t.start_date, t.end_date, t.status, t.guide_id, g.full_name as guide,
           s.booked, s.capacity, s.seats_left, o.min_travellers, m.state as minimum, t.risk_at, t.risk_note,
           (select coalesce(sum(cost),0)::float from trip_preparation p where p.trip_id = t.id) as prep_cost,
           (select count(*)::int from trip_preparation p where p.trip_id = t.id) as prep_items,
           (select count(*)::int from trip_preparation p where p.trip_id = t.id and p.supplier_id is not null and p.booking_reference is not null and p.cost is not null) as prep_done,
           (select count(*)::int from unnest(case when o.tour_type = 'Health' then ${PREP_NEED.Health}::text[] else ${PREP_NEED.Safari}::text[] end) k(item)
             where not exists (select 1 from trip_preparation p where p.trip_id = t.id and p.item_type = k.item)) as prep_missing,
           (select coalesce(sum(case when b.status in ('Confirmed', 'Cancelled') then b.total_amount - coalesce(b.refund_amount, 0) else 0 end), 0)::float
             from booking b where b.trip_id = t.id and b.payment_status <> 'Unpaid') as revenue
    from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id
    left join staff g on g.id = t.guide_id left join minimum_check m on m.trip_id = t.id
    order by t.start_date, o.short_name`;
  for (const r of rows) r.prep_ready = r.prep_missing === 0 && r.prep_items > 0 && r.prep_done === r.prep_items;
  // What needs the office now, each pointing at its departure (D-tours alerts strip).
  const [{ today, days }] = await sql`select (now() at time zone 'Africa/Cairo')::date::text as today, setting_value('minimum_check_days')::int as days`;
  const soon = new Date(today + 'T00:00:00Z'); soon.setUTCDate(soon.getUTCDate() + days); const by = soon.toISOString().slice(0, 10);
  const ahead = rows.filter((r) => ['Open', 'Confirmed'].includes(r.status) && r.start_date > today);
  const problems = await sql`select p.trip_id, p.description, p.reported_at, g.full_name as reported_by, o.short_name as tour, t.start_date
    from trip_problem p join trip t on t.id = p.trip_id join tour o on o.id = t.tour_id left join staff g on g.id = p.reported_by
    where p.resolved_at is null and t.status <> 'Cancelled' order by p.reported_at`;
  const pick = ({ trip_id, tour, start_date }) => ({ trip_id, tour, start_date });
  const alerts = [
    ...problems.map((p) => ({ kind: 'problem', ...pick(p), reported_by: p.reported_by, description: p.description })),
    // A departure whose start date has come with no go-ahead (still Open) never starts by itself: it needs a decision now.
    ...rows.filter((r) => r.status === 'Open' && r.start_date <= today).map((r) => ({ kind: 'started', ...pick(r), booked: r.booked, min_travellers: r.min_travellers })),
    ...rows.filter((r) => r.minimum === 'Below minimum: decide' && r.start_date > today).map((r) => ({ kind: 'minimum', ...pick(r), booked: r.booked, min_travellers: r.min_travellers })),
    ...ahead.filter((r) => !r.guide_id).map((r) => ({ kind: 'guide', ...pick(r) })),
    ...ahead.filter((r) => !r.prep_ready && r.start_date <= by).map((r) => ({ kind: 'prep', ...pick(r), prep_done: r.prep_done, prep_total: r.prep_items + r.prep_missing })),
  ];
  return { departures: rows, alerts, prep_days: days };
});

// Guides for a departure: who covers the tour's destination and who is free on its dates.
const guideOptions = (tripId) => sql`
  select g.id, g.full_name,
         exists (select 1 from guide_destination gd where gd.staff_id = g.id and gd.destination_id = o.destination_id) as covers,
         (select o2.short_name || ' ' || to_char(t2.start_date, 'FMDD Mon') from trip t2 join tour o2 on o2.id = t2.tour_id
           where t2.guide_id = g.id and t2.id <> t.id and t2.status <> 'Cancelled'
             and t2.start_date <= t.end_date and t2.end_date >= t.start_date limit 1) as busy_with,
         exists (select 1 from guide_day_off d where d.staff_id = g.id and d.from_date <= t.end_date and d.to_date >= t.start_date) as day_off,
         g.languages, (select string_agg(d.name, ', ' order by d.name) from guide_destination gd join destination d on d.id = gd.destination_id where gd.staff_id = g.id) as destinations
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
  await sql`select prep_defaults(${t.trip_id})`;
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

// The guide picker from the departures table: the departure in brief and its guides.
route('GET', '/staff/departures/:id/guides', async ({ headers, params }) => {
  await staffFrom(headers, OFFICE);
  const [dep] = await sql`select t.id as trip_id, o.short_name as tour, d.name as destination, t.start_date, t.end_date, t.status, t.guide_id, g.full_name as guide, s.booked
    from trip t join tour o on o.id = t.tour_id join destination d on d.id = o.destination_id join trip_seats s on s.trip_id = t.id left join staff g on g.id = t.guide_id
    where t.id = ${params.id}`;
  if (!dep) notFound('No such departure');
  return { departure: dep, guides: await guideOptions(params.id) };
});

route('GET', '/staff/departures/:id', async ({ headers, params }) => {
  await staffFrom(headers, OFFICE);
  await sql`select settle_cancelled_trips(), escalate_requests(), confirm_trips()`;
  const [dep] = await sql`
    select t.id as trip_id, o.short_name as tour, o.tour_type, t.go_ahead_at, (select full_name from staff where id = t.go_ahead_by) as go_ahead_by, t.start_date, t.end_date, t.status, t.guide_id, g.full_name as guide, s.booked, s.capacity, s.seats_left,
           o.min_travellers, m.state as minimum, m.check_date, t.run_below_minimum, t.reason_code, t.cancel_reason, t.cancelled_at, t.choice_deadline, c.full_name as cancelled_by,
           o.destination_id, ds.name as destination, t.offer_dates, t.risk_note, t.risk_at, (select full_name from staff where id = t.risk_by) as risk_by,
           t.safety_status, t.safety_note, t.safety_at, (select full_name from staff where id = t.safety_by) as safety_by,
           (select start_date from trip where id = t.moved_to_trip_id) as moved_to_date, t.moved_to_trip_id,
           -- Default choice deadline for a cancellation (20:00 Cairo the day before, or six hours from now) and the latest allowed, in Cairo time.
           to_char(greatest(((t.start_date - 1)::timestamp + time '20:00') at time zone 'Africa/Cairo', now() + interval '6 hours') at time zone 'Africa/Cairo', 'YYYY-MM-DD"T"HH24:MI') as default_deadline,
           to_char(greatest((t.start_date + 1)::timestamp at time zone 'Africa/Cairo', now() + interval '6 hours') at time zone 'Africa/Cairo', 'YYYY-MM-DD"T"HH24:MI') as latest_deadline
    from trip t join tour o on o.id = t.tour_id join destination ds on ds.id = o.destination_id join trip_seats s on s.trip_id = t.id left join staff g on g.id = t.guide_id
    left join minimum_check m on m.trip_id = t.id left join staff c on c.id = t.cancelled_by
    where t.id = ${params.id}`;
  if (!dep) notFound('No such departure');
  const suppliers = await sql`select id, name, supplier_type from supplier where is_active and (destination_id = ${dep.destination_id} or destination_id is null) order by supplier_type, name`;
  const alternatives = await sql`select t.id as trip_id, t.start_date, s.seats_left from trip t join trip_seats s on s.trip_id = t.id
    where t.tour_id = (select tour_id from trip where id = ${params.id}) and t.id <> ${params.id} and t.status in ('Open','Confirmed') and t.start_date > current_date order by t.start_date`;
  const choices = dep.status === 'Cancelled' ? await sql`
    select b.reference, b.status, b.num_travellers, x.full_name as lead, b.refund_amount::float as refund_amount, nt.start_date as moved_to
    from booking b join tourist x on x.id = b.tourist_id left join booking nb on nb.id = b.moved_to_booking_id left join trip nt on nt.id = nb.trip_id
    where b.trip_id = ${params.id} and b.status in ('Confirmed','Moved','Cancelled') and b.payment_status <> 'Unpaid' order by x.full_name` : [];
  delete dep.destination_id;
  const guests = await sql`
    select b.reference, b.status, b.num_travellers, x.full_name as lead, x.email, x.phone, b.whatsapp, b.pickup_location, b.guest_notes,
           coalesce(json_agg(bt.full_name order by bt.is_lead desc, bt.full_name), '[]') as travellers
    from booking b join tourist x on x.id = b.tourist_id left join booking_traveller bt on bt.booking_id = b.id
    where b.trip_id = ${params.id} and b.status = 'Confirmed'
    group by b.id, x.id order by x.full_name`;
  const prep = await sql`
    select p.id, p.item_type, p.supplier_id, sp.name as supplier, p.description, p.booking_reference, p.cost::float as cost, p.status
    from trip_preparation p left join supplier sp on sp.id = p.supplier_id where p.trip_id = ${params.id} order by p.item_type, p.id`;
  // Map 3 step 12: ready means every standard item is there (transport, a place to stay, meals or clinic) and every item is booked.
  const need = PREP_NEED[dep.tour_type] || PREP_NEED.Safari;
  const missing = need.filter((k) => !prep.some((x) => x.item_type === k));
  const ready = !missing.length && prep.every((x) => x.supplier_id && x.booking_reference && x.cost !== null);
  await sql`select send_pretrip()`;
  const [pre] = await sql`
    select count(*)::int as bookings, count(g.id)::int as sent, max(g.created_at) as last_sent
    from booking b left join guest_message g on g.booking_id = b.id and g.template_code = 'pre'
    where b.trip_id = ${params.id} and b.status = 'Confirmed'`;
  const live = await liveView(params.id, dep);
  return { departure: dep, guests, preparation: prep, ready, missing, suppliers, alternatives, choices, pretrip: pre, guides: await guideOptions(params.id), ...live };
});

// What the manager watches on a running trip (Map 5 steps 7 and 8): done, remaining, problems, open requests, where to step in.
const liveView = async (tripId, dep) => {
  const stops = await tripStops(tripId);
  const problems = await sql`select p.id, p.description, p.reported_at, g.full_name as reported_by, p.resolved_at, p.resolution, s.full_name as resolved_by
    from trip_problem p left join staff g on g.id = p.reported_by left join staff s on s.id = p.resolved_by where p.trip_id = ${tripId} order by p.resolved_at is not null, p.reported_at desc`;
  const requests = await queueRows(sql`where r.trip_id = ${tripId} and (r.status <> 'Closed' or r.closed_at > now() - interval '7 days')`);
  const [{ today, day_number }] = await sql`select (now() at time zone 'Africa/Cairo')::date as today, ((now() at time zone 'Africa/Cairo')::date - ${dep.start_date}::date + 1)::int as day_number`;
  const running = dep.status === 'Running' || (dep.start_date <= today && dep.end_date >= today && dep.status !== 'Cancelled');
  const step_in = [];
  if (running || dep.status === 'Completed') {
    for (const x of stops) if (!x.done_at && x.planned_day && x.planned_day < day_number) step_in.push({ kind: 'milestone', text: `${x.title} (${x.day_label}) is not marked done yet`, link: null });
    for (const r of requests) if (r.status !== 'Closed' && (r.overdue || (r.waiting_on === 'Staff' && r.first_response_at === null && new Date(r.reply_due_at) < new Date())))
      step_in.push({ kind: 'request', text: `${r.reference} from ${r.contact_name} has waited ${Math.round((Date.now() - new Date(r.created_at)) / 60000)} minutes for a first reply`, link: r.reference });
    for (const p of problems) if (!p.resolved_at) step_in.push({ kind: 'problem', text: `${p.reported_by || 'The guide'} reported: ${p.description}`, link: null });
  }
  return { progress: { running, day_number: running ? day_number : null, done: stops.filter((x) => x.done_at).length, total: stops.length, stops }, problems, requests, step_in };
};

route('POST', '/staff/departures/:id/problems/:pid', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const note = text(body.resolution, 2, 400, 'what was done');
  const [p] = await sql`update trip_problem set resolved_by = ${me.id}, resolved_at = now(), resolution = ${note} where id = ${params.pid} and trip_id = ${params.id} and resolved_at is null returning id`;
  if (!p) notFound('No open problem with that id');
  return { resolved: true };
});

// Preparation checklist (process 3): supplier, reference and cost for each item. Items sent replace the list.
const ITEM_TYPES = ['Transport', 'Accommodation', 'Meals', 'Hotel', 'Clinic', 'Camp', 'Other'];
route('PUT', '/staff/departures/:id/preparation', async ({ headers, params, body }) => {
  await staffFrom(headers, OFFICE);
  const [t] = await sql`select id, status from trip where id = ${params.id}`;
  if (!t) notFound('No such departure');
  if (t.status === 'Cancelled') conflict('This departure is cancelled');
  const items = Array.isArray(body.items) ? body.items : bad('Send the checklist items');
  if (items.length > 20) bad('Keep the checklist under 20 items');
  const clean = items.map((x, i) => {
    if (!ITEM_TYPES.includes(x.item_type)) bad(`Item ${i + 1}: choose what it is`);
    const cost = x.cost === '' || x.cost == null ? null : Number(x.cost);
    if (cost !== null && !(cost >= 0 && cost < 10000000)) bad(`Item ${i + 1}: enter the cost in EGP`);
    const ref = String(x.booking_reference || '').trim().slice(0, 60), desc = String(x.description || '').trim().slice(0, 200);
    const done = x.supplier_id && ref && cost !== null;
    return { id: x.id || null, item_type: x.item_type, supplier_id: x.supplier_id || null, description: desc || null, booking_reference: ref || null, cost,
      status: ['To do', 'Booked', 'Confirmed'].includes(x.status) ? (x.status === 'To do' && done ? 'Booked' : x.status) : done ? 'Booked' : 'To do' };
  });
  const ids = [...new Set(clean.map((x) => x.supplier_id).filter(Boolean))];
  if (ids.length) { const [{ n }] = await sql`select count(*)::int as n from supplier where id = any(${ids}::uuid[])`; if (n !== ids.length) bad('One of the suppliers no longer exists'); }
  await sql.begin(async (tx) => {
    const keep = clean.map((x) => x.id).filter(Boolean);
    await tx`delete from trip_preparation where trip_id = ${params.id} and id <> all(${keep}::uuid[])`;
    for (const x of clean) {
      if (x.id) await tx`update trip_preparation set item_type = ${x.item_type}, supplier_id = ${x.supplier_id}, description = ${x.description}, booking_reference = ${x.booking_reference}, cost = ${x.cost}, status = ${x.status} where id = ${x.id} and trip_id = ${params.id}`;
      else await tx`insert into trip_preparation(trip_id, item_type, supplier_id, description, booking_reference, cost, status) values (${params.id}, ${x.item_type}, ${x.supplier_id}, ${x.description}, ${x.booking_reference}, ${x.cost}, ${x.status})`;
    }
  });
  return { saved: clean.length };
});

// Minimum check decision (process 4): run below the minimum, or cancel with the guests' choices.
route('POST', '/staff/departures/:id/run', async ({ headers, params }) => {
  const me = await staffFrom(headers, MD);
  const [t] = await sql`update trip set run_below_minimum = true, status = 'Confirmed', go_ahead_at = now(), go_ahead_by = ${me.id}
    where id = ${params.id} and status in ('Open','Confirmed') returning id`;
  if (!t) notFound('No open departure with that id');
  return { run_below_minimum: true };
});

const REASONS = ['Weather or safety warning', 'Too few guests', 'Guide unavailable', 'Other'];
// D-cancel: the managing director picks the dates offered (a full refund is always offered) and the choice deadline (Cairo time).
const OFFERS = ['any', 'next', 'none'];
route('POST', '/staff/departures/:id/cancel', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  if (!REASONS.includes(body.reason_code)) bad('Choose a reason');
  const reason = text(body.reason, 5, 300, 'what guests are told');
  const offer = body.offer == null || body.offer === '' ? 'any' : body.offer;
  if (!OFFERS.includes(offer)) bad('Choose what guests are offered');
  let deadline = null;
  if (body.deadline != null && body.deadline !== '') {
    const v = String(body.deadline);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) || !validDate(v.slice(0, 10))) bad('Enter the deadline as a date and time');
    [{ deadline }] = await sql`select (${v.replace('T', ' ')}::timestamp at time zone 'Africa/Cairo') as deadline`;
  }
  const [t] = await sql`select * from cancel_trip(${params.id}, ${body.reason_code}, ${reason}, ${me.id}, ${deadline}::timestamptz, ${offer})`;
  return { departure: { trip_id: t.id, status: t.status, choice_deadline: t.choice_deadline, offer_dates: t.offer_dates } };
});

// Move a whole departure to another date (managing director): every confirmed booking moves with it, money unchanged.
route('POST', '/staff/departures/:id/move', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  if (!REASONS.includes(body.reason_code)) bad('Choose a reason');
  const reason = text(body.reason, 5, 300, 'what guests are told');
  const target = body.trip_id ? String(body.trip_id) : null;
  const date = target ? null : String(body.start_date || '');
  if (!target && !validDate(date)) bad('Pick the new date');
  const [{ n }] = await sql`select count(*)::int as n from booking where trip_id = ${params.id} and status = 'Confirmed'`;
  const [t] = await sql`select * from move_departure(${params.id}, ${target}::uuid, ${date}::date, ${body.reason_code}, ${reason}, ${me.id})`;
  return { departure: { trip_id: t.id, start_date: t.start_date }, moved: n };
});

// "At risk" notice (for example a weather watch): every booked guest sees it in My trip and Messages. It can be posted again.
route('POST', '/staff/departures/:id/risk', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const note = text(body.message, 10, 400, 'the message for guests');
  const [{ n }] = await sql`select post_risk_notice(${params.id}, ${note}, ${me.id}) as n`;
  return { told: n };
});
// Takes the notice off My trip (the messages already sent stay in Messages).
route('POST', '/staff/departures/:id/risk/clear', async ({ headers, params }) => {
  await staffFrom(headers, MD);
  const [t] = await sql`update trip set risk_note = null, risk_at = null, risk_by = null where id = ${params.id} and risk_at is not null returning id`;
  if (!t) notFound('This departure has no notice');
  return { cleared: true };
});

// Map 4 steps 7-8: the weather and safety check before departure (office staff). OK, Watch or Unsafe with a note.
// It records the check only: Watch suggests the at-risk notice, Unsafe suggests cancelling; neither happens by itself.
const SAFETY = ['OK', 'Watch', 'Unsafe'];
route('POST', '/staff/departures/:id/safety', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  if (!SAFETY.includes(body.status)) bad('Choose OK, Watch or Unsafe');
  const note = String(body.note || '').trim();
  if (note.length > 400) bad('Keep the note under 400 characters');
  if (body.status !== 'OK' && note.length < 5) bad('Say what the forecast or warning is');
  const [t] = await sql`update trip set safety_status = ${body.status}, safety_note = ${note || null}, safety_at = now(), safety_by = ${me.id}
    where id = ${params.id} and status in ('Open', 'Confirmed', 'Running') and end_date >= (now() at time zone 'Africa/Cairo')::date
    returning safety_status, safety_note, safety_at`;
  if (!t) { const [x] = await sql`select 1 from trip where id = ${params.id}`; if (!x) notFound('No such departure'); conflict('This departure is closed, so no check is recorded'); }
  return { safety: { ...t, safety_by: me.full_name } };
});

route('POST', '/staff/departures/:id/pretrip', async ({ headers, params }) => {
  await staffFrom(headers, OFFICE);
  await sql`select confirm_trips()`;
  const [t] = await sql`select id, status, start_date < (now() at time zone 'Africa/Cairo')::date as past from trip where id = ${params.id}`;
  if (!t) notFound('No such departure');
  if (t.past) conflict('This departure has already left');
  if (t.status === 'Cancelled') conflict('This departure is cancelled, so guests get no pre-trip details');
  if (t.status === 'Open') conflict('This departure has no go-ahead yet. Pre-trip details go out once it meets its minimum on the check date or you decide to run it.');
  const [{ n }] = await sql`select send_pretrip(${params.id}) as n`;
  return { sent: n };
});

route('PUT', '/staff/settings/:name', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const v = Number(body.value);
  if (!Number.isFinite(v) || v < 0 || v >= 10000000) bad('Enter a number between 0 and 9,999,999');
  if (params.name.endsWith('percent') && v > 100) bad('A percentage cannot be more than 100');
  if (['low_score', 'target_score'].includes(params.name) && v > 5) bad('Scores go from 0 to 5');
  if (params.name === 'minimum_check_days' && v < 1) bad('Check the minimum at least 1 day before departure');
  if (params.name === 'hold_minutes' && v < 1) bad('Hold seats for at least 1 minute');
  if (params.name === 'partial_refund_hours') { const [{ d }] = await sql`select setting_value('full_refund_days')::int as d`; if (v > d * 24) bad(`The partial refund must end after the full refund does (${d} days = ${d * 24} hours)`); }
  if (params.name === 'full_refund_days') { const [{ h }] = await sql`select setting_value('partial_refund_hours')::int as h`; if (v * 24 < h) bad(`The full refund must end before the partial one (${h} hours)`); }
  const [row] = await sql`update setting set value = ${v}, updated_by = ${me.id}, updated_at = now() where name = ${params.name}
    returning category, name, value::float as value, unit`;
  if (!row) notFound('No such setting');
  return { setting: row };
});

// Admin settings' "Save all" (sticky bar): several rules and targets in one go, all or nothing.
// The refund pair is checked against the values being saved together, so changing both at once works in either order.
route('PUT', '/staff/settings', async ({ headers, body }) => {
  const me = await staffFrom(headers, MD);
  const vals = body && typeof body.values === 'object' && body.values ? body.values : null;
  const names = vals ? Object.keys(vals) : [];
  if (!names.length) bad('Nothing to save');
  if (names.length > 40) bad('Too many settings at once');
  const rows = await sql.begin(async (tx) => {
    const cur = Object.fromEntries((await tx`select name, value::float as value from setting`).map((x) => [x.name, x.value]));
    const next = { ...cur };
    for (const n of names) {
      if (!(n in cur)) notFound(`No such setting: ${n}`);
      const v = Number(vals[n]);
      if (vals[n] === '' || vals[n] === null || !Number.isFinite(v) || v < 0 || v >= 10000000) throw Object.assign(new HttpError(400, 'Enter a number between 0 and 9,999,999'), { field: n });
      next[n] = v;
    }
    const fail = (n, m) => { const e = new HttpError(400, m); e.field = n; throw e; };
    for (const n of names) {
      const v = next[n];
      if (n.endsWith('percent') && v > 100) fail(n, 'A percentage cannot be more than 100');
      if (['low_score', 'target_score'].includes(n) && v > 5) fail(n, 'Scores go from 0 to 5');
      if (n === 'minimum_check_days' && v < 1) fail(n, 'Check the minimum at least 1 day before departure');
      if (n === 'hold_minutes' && v < 1) fail(n, 'Hold seats for at least 1 minute');
    }
    if ((names.includes('partial_refund_hours') || names.includes('full_refund_days')) && next.partial_refund_hours > next.full_refund_days * 24) {
      fail(names.includes('partial_refund_hours') ? 'partial_refund_hours' : 'full_refund_days', `The partial refund must end after the full refund does (${next.full_refund_days} days = ${next.full_refund_days * 24} hours)`);
    }
    const out = [];
    for (const n of names) {
      const [row] = await tx`update setting set value = ${next[n]}, updated_by = ${me.id}, updated_at = now() where name = ${n} and value is distinct from ${next[n]}
        returning category, name, value::float as value, unit`;
      if (row) out.push(row);
    }
    return out;
  });
  return { settings: rows, saved: rows.length };
});

route('GET', '/staff/approvals', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  const rows = await sql`
    select r.id, r.reference, r.type, r.subject, r.approval_status, r.approval_amount::float as amount, r.created_at, r.status,
           coalesce(x.full_name, r.contact_name) as guest, b.reference as booking, b.status as booking_status, b.total_amount::float as booking_total,
           coalesce(b.refund_amount, 0)::float as refunded, o.short_name as tour, t.start_date,
           a.full_name as raised_by, d.full_name as decided_by, r.decided_at, r.approval_refund_paid as refund_paid,
           (select f.score from feedback f where f.id = r.feedback_id) as score,
           (select u.body from request_update u where u.request_id = r.id and u.internal and u.body like 'Sent to the managing director for approval:%' order by u.created_at desc limit 1) as reason,
           (select coalesce(json_agg(m order by m.at), '[]') from (select case when u.from_guest then r.contact_name when u.automatic then 'AUC Tours, automatic reply' else coalesce(s.full_name, 'AUC Tours') end as who,
               u.body, u.created_at as at from request_update u left join staff s on s.id = u.staff_id where u.request_id = r.id and not u.internal order by u.created_at desc limit 3) m) as thread,
           (select coalesce(json_agg(m order by m.at), '[]') from (select u.body, u.created_at as at from request_update u where u.request_id = r.id and u.internal
               and (u.body like 'Note to the team from %' or u.body like 'Approved by %' or u.body like 'Declined by %' or u.body like 'Changed to %')) m) as log
    from request r left join tourist x on x.id = r.tourist_id left join booking b on b.id = r.booking_id
    left join trip t on t.id = coalesce(r.trip_id, b.trip_id) left join tour o on o.id = t.tour_id
    left join staff a on a.id = r.assigned_staff_id left join staff d on d.id = r.decided_by
    where r.approval_status <> 'Not needed' order by (r.approval_status = 'Waiting') desc, r.created_at desc`;
  return { approvals: rows.map((x) => ({ ...x, reason: x.reason ? x.reason.replace(/^Sent to the managing director for approval: /, '') : null })) };
});

// The managing director decides. With change: true he changes a decision already made (who and when are recorded again).
// A refund paid when it was approved stays paid: changing that decision to declined is refused, money is never taken back here.
route('POST', '/staff/approvals/:id', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  if (!['Approved', 'Declined'].includes(body.decision)) bad('Decision must be Approved or Declined');
  const change = body.change === true;
  const row = await sql.begin(async (tx) => {
    const [cur] = await tx`select id, approval_status, approval_refund_paid from request where id = ${params.id} and approval_status <> 'Not needed' for update`;
    if (!cur || (cur.approval_status !== 'Waiting' && !change)) throw new HttpError(409, 'This approval was already decided or does not exist');
    if (change) {
      if (cur.approval_status === 'Waiting') conflict('This has not been decided yet: approve or decline it');
      if (cur.approval_status === body.decision) conflict(`This is already ${body.decision.toLowerCase()}`);
      if (cur.approval_refund_paid && body.decision === 'Declined') conflict('The refund was paid to the guest when this was approved. Declining it now would not take the money back, so the decision stays approved.');
    }
    const [r] = await tx`update request set approval_status = ${body.decision}, decided_by = ${me.id}, decided_at = now(),
      status = case when status = 'Closed' then 'Closed' else 'In Progress' end, waiting_on = case when status = 'Closed' then waiting_on else 'Staff' end
      where id = ${cur.id} returning id, reference, approval_status`;
    // The owner sees the decision in the request thread and tells the guest.
    // Map 4 step 17 and the recovery "Partial refund": approved money is added to the refund of the guest's live booking
    // (a moved booking is followed to its new date), never more than was paid, and the guest gets a message (pay_approval).
    let paid = false;
    if (body.decision === 'Approved') { const [{ b }] = await tx`select pay_approval(${r.id}) as b`; paid = !!b; }
    const note = body.note ? ': ' + String(body.note).trim().slice(0, 400) : '';
    const what = change ? `Changed to ${body.decision.toLowerCase()} by ${me.full_name} (was ${cur.approval_status.toLowerCase()})` : `${body.decision} by ${me.full_name}`;
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) values (${r.id}, ${me.id}, false, true, ${what + note + (paid ? '. The refund is updated and the guest has a message about it.' : '. Tell the guest.')})`;
    return { ...r, refund_applied: paid };
  });
  return { approval: row };
});

// After deciding, the managing director can add a note for the team; it shows in the request thread as an internal note.
route('POST', '/staff/approvals/:id/note', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const note = text(body.note, 2, 400, 'the note');
  const [r] = await sql`select id, approval_status from request where id = ${params.id} and approval_status <> 'Not needed'`;
  if (!r) notFound('No such approval');
  if (r.approval_status === 'Waiting') conflict('Decide first, then add a note for the team');
  await sql`insert into request_update(request_id, staff_id, from_guest, internal, body) values (${r.id}, ${me.id}, false, true, ${'Note to the team from ' + me.full_name + ': ' + note})`;
  return { status: 201, body: { saved: true } };
});

// ---------- Tour design (process 1) ----------
// Office staff can read every tour, drafts included. Only the managing director changes them.

const designList = () => sql`
  select o.code, o.name, o.short_name, o.tour_type, d.name as destination, o.duration_days,
         o.price_per_person::float as price_per_person, o.max_capacity, o.min_travellers,
         o.published_at is not null as published, o.retired_at is not null as retired, o.retired_at, o.updated_at,
         (select count(*)::int from trip t where t.tour_id = o.id and t.start_date > current_date and t.status <> 'Cancelled') as upcoming,
         (select count(*)::int from tour_itinerary_day d where d.tour_id = o.id) as stops,
         -- Guide speciality (D-design card): the active guides who cover this destination, with their languages.
         (select coalesce(json_agg(json_build_object('name', g.full_name, 'languages', g.languages) order by g.full_name), '[]')
            from staff g join guide_destination gd on gd.staff_id = g.id where gd.destination_id = o.destination_id and g.role = 'Guide' and g.is_active) as guides
  from tour o join destination d on d.id = o.destination_id where o.is_active
  order by o.retired_at is not null, o.published_at is null desc, o.short_name`;

// Names and short names of every other tour, for the "Another tour already has this name" check.
const otherNames = async (code) => (await sql`select name, short_name from tour where is_active and code <> ${code || ''}`).flatMap((r) => [r.name, r.short_name]);

const designOne = async (code) => {
  const [t] = await sql`
    select o.id, o.code, o.name, o.short_name, o.tour_type, d.name as destination, o.summary, o.duration_days,
           o.price_per_person::float as price_per_person, o.max_capacity, o.min_travellers, o.pickup_note,
           to_char(o.pickup_time, 'HH24:MI') as pickup_time, o.good_to_know, o.published_at is not null as published, o.updated_at,
           o.retired_at is not null as retired, o.retired_at, (select full_name from staff where id = o.retired_by) as retired_by,
           (select count(*)::int from trip t where t.tour_id = o.id and t.start_date > current_date and t.status <> 'Cancelled') as upcoming,
           (select coalesce(sum(b.num_travellers), 0)::int from booking b join trip t on t.id = b.trip_id
             where t.tour_id = o.id and b.status = 'Confirmed' and t.status <> 'Cancelled' and t.end_date >= current_date) as booked
    from tour o join destination d on d.id = o.destination_id where o.code = ${code} and o.is_active`;
  if (!t) notFound('No such tour');
  const itinerary = await sql`select day_label, title, coalesce(detail, '') as detail from tour_itinerary_day where tour_id = ${t.id} order by sort_order`;
  const inc = await sql`select included, item from tour_inclusion where tour_id = ${t.id} order by sort_order`;
  const { id, ...rest } = t;
  return { ...rest, itinerary, included: inc.filter((x) => x.included).map((x) => x.item), not_included: inc.filter((x) => !x.included).map((x) => x.item) };
};

// Checks a tour sent by the editor. Returns clean values or refuses with the first problem.
const cleanTour = (b) => {
  const txt = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
  const int = (v) => (String(v).trim() === '' ? NaN : Number(v));
  const t = {
    name: txt(b.name, 120), short_name: txt(b.short_name, 60), tour_type: b.tour_type, destination: txt(b.destination, 80),
    summary: txt(b.summary, 400), good_to_know: txt(b.good_to_know, 800), pickup_note: txt(b.pickup_note, 120),
    pickup_time: txt(b.pickup_time, 5), duration_days: int(b.duration_days), price_per_person: int(b.price_per_person),
    max_capacity: int(b.max_capacity), min_travellers: int(b.min_travellers),
  };
  if (!t.name) bad('Enter the tour name');
  if (!t.short_name) bad('Enter a short name');
  if (!['Safari', 'Health'].includes(t.tour_type)) bad('Choose the tour type');
  if (!t.destination) bad('Enter the destination');
  if (!Number.isInteger(t.duration_days) || t.duration_days < 1 || t.duration_days > 60) bad('Length must be 1 to 60 days');
  if (!Number.isFinite(t.price_per_person) || t.price_per_person < 0 || t.price_per_person >= 10000000) bad('Enter a price between 0 and 9,999,999');
  if (!Number.isInteger(t.max_capacity) || t.max_capacity < 1) bad('Group size must be at least 1');
  if (!Number.isInteger(t.min_travellers) || t.min_travellers < 1) bad('Minimum travellers must be at least 1');
  if (t.min_travellers > t.max_capacity) bad('The minimum cannot be more than the group size');
  if (t.pickup_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t.pickup_time)) bad('Enter the pick-up time as HH:MM');
  const lines = (a) => (Array.isArray(a) ? a : []).map((x) => txt(x, 200)).filter(Boolean).slice(0, 30);
  t.included = lines(b.included); t.not_included = lines(b.not_included);
  t.itinerary = (Array.isArray(b.itinerary) ? b.itinerary : []).map((r) => ({ day_label: txt(r && r.day_label, 40), title: txt(r && r.title, 120), detail: txt(r && r.detail, 300) }))
    .filter((r) => r.title || r.detail).slice(0, 40); // a row with only a day label is an unused blank row
  t.itinerary.forEach((r, i) => { if (!r.day_label || !r.title) bad(`Itinerary row ${i + 1} needs a day and a title`); });
  return t;
};

const destinationId = async (tx, name) => {
  const [d] = await tx`select id from destination where lower(name) = lower(${name}) limit 1`;
  return d ? d.id : (await tx`insert into destination(name) values (${name}) returning id`)[0].id;
};
async function saveTour(tx, id, t) {
  const d = { id: await destinationId(tx, t.destination) };
  await tx`update tour set name = ${t.name}, short_name = ${t.short_name}, tour_type = ${t.tour_type}, destination_id = ${d.id},
    summary = ${t.summary || null}, good_to_know = ${t.good_to_know || null}, pickup_note = ${t.pickup_note || null},
    pickup_time = coalesce(${t.pickup_time || null}::time, pickup_time), duration_days = ${t.duration_days}, price_per_person = ${t.price_per_person},
    max_capacity = ${t.max_capacity}, min_travellers = ${t.min_travellers},
    itinerary = ${t.itinerary.map((r) => r.title).join('; ') || null}, updated_at = now() where id = ${id}`;
  // Keep each day's row (guides' milestones point at it): update in place, add new days, drop the surplus unless a trip has used it.
  const days = await tx`select id from tour_itinerary_day where tour_id = ${id} order by sort_order`;
  for (const [i, r] of t.itinerary.entries()) {
    if (days[i]) await tx`update tour_itinerary_day set sort_order = ${i + 1}, day_label = ${r.day_label}, title = ${r.title}, detail = ${r.detail || null} where id = ${days[i].id}`;
    else await tx`insert into tour_itinerary_day(tour_id, sort_order, day_label, title, detail) values (${id}, ${i + 1}, ${r.day_label}, ${r.title}, ${r.detail || null})`;
  }
  for (const d of days.slice(t.itinerary.length)) {
    const [{ used }] = await tx`select count(*)::int as used from trip_milestone where itinerary_day_id = ${d.id}`;
    if (used) conflict(`Stop ${days.indexOf(d) + 1} has already been marked on a trip, so it cannot be removed. You can change its wording instead.`);
    await tx`delete from tour_itinerary_day where id = ${d.id}`;
  }
  await tx`delete from tour_inclusion where tour_id = ${id}`;
  for (const [i, x] of t.included.entries()) await tx`insert into tour_inclusion(tour_id, included, sort_order, item) values (${id}, true, ${i + 1}, ${x})`;
  for (const [i, x] of t.not_included.entries()) await tx`insert into tour_inclusion(tour_id, included, sort_order, item) values (${id}, false, ${i + 1}, ${x})`;
}

route('GET', '/staff/design', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  // The same checks as Check and publish, per tour (audit N-21): a live tour that fails one shows a warning in the list.
  const tours = await Promise.all((await designList()).map(async (t) => ({ ...t, fixes: tourChecks(await designOne(t.code), await otherNames(t.code)).filter((c) => !c.ok).map((c) => c.fix) })));
  return { tours, destinations: (await sql`select name from destination order by name`).map((d) => d.name), taken_names: await otherNames(null) };
});

route('GET', '/staff/design/:code', async ({ headers, params }) => {
  await staffFrom(headers, OFFICE);
  return { tour: await designOne(params.code), destinations: (await sql`select name from destination order by name`).map((d) => d.name), taken_names: await otherNames(params.code) };
});

route('POST', '/staff/design', async ({ headers, body }) => {
  await staffFrom(headers, MD);
  const t = cleanTour(body);
  const base = t.short_name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'tour';
  const taken = new Set((await sql`select code from tour where code like ${base + '%'}`).map((r) => r.code));
  let code = base; for (let n = 2; taken.has(code); n++) code = `${base}-${n}`;
  await sql.begin(async (tx) => {
    const d = { id: await destinationId(tx, t.destination) };
    const [{ id }] = await tx`insert into tour(code, name, short_name, tour_type, destination_id, duration_days, price_per_person, max_capacity, min_travellers)
      values (${code}, ${t.name}, ${t.short_name}, ${t.tour_type}, ${d.id}, ${t.duration_days}, ${t.price_per_person}, ${t.max_capacity}, ${t.min_travellers}) returning id`;
    await saveTour(tx, id, t);
  });
  return { status: 201, body: { tour: await designOne(code) } };
});

route('PUT', '/staff/design/:code', async ({ headers, params, body }) => {
  await staffFrom(headers, MD);
  const t = cleanTour(body);
  const [o] = await sql`select id, published_at is not null as published, retired_at is not null as retired from tour where code = ${params.code} and is_active`;
  if (!o) notFound('No such tour');
  if (o.retired) conflict('This tour is retired. Restore it before changing it.');
  // A published tour stays complete: the same checks as publishing (E1.3), run after the save so nothing is kept if one fails.
  const incomplete = o.published ? fixMessage(tourChecks(t, await otherNames(params.code)), 'This tour is in Explore, so it must stay complete. Before saving') : '';
  const plan = (rows) => JSON.stringify(rows.map((r) => [r.day_label, r.title, r.detail || null]));
  const before = plan(await sql`select day_label, title, detail from tour_itinerary_day where tour_id = ${o.id} order by sort_order`);
  await sql.begin(async (tx) => {
    await saveTour(tx, o.id, t);
    if (incomplete) bad(incomplete);
    // Map 1 steps 12-13: when a published tour's plan changes, everyone booked on a coming departure is told.
    if (o.published && plan(t.itinerary) !== before)
      await tx`select add_guest_message(b.id, 'itin') from booking b join trip x on x.id = b.trip_id
        where x.tour_id = ${o.id} and x.status <> 'Cancelled' and x.end_date >= current_date and b.status = 'Confirmed'`;
  });
  return { tour: await designOne(params.code) };
});

route('POST', '/staff/design/:code/publish', async ({ headers, params, body }) => {
  await staffFrom(headers, MD);
  const t = await designOne(params.code);
  const on = body.published !== false;
  if (t.retired) conflict('This tour is retired. Restore it first, then publish it.');
  // E1.3: published only when every check passes.
  if (on) { const m = fixMessage(tourChecks(t, await otherNames(params.code))); if (m) bad(m); }
  if (on) await sql`update tour set published_at = coalesce(published_at, now()), updated_at = now() where code = ${params.code}`;
  else await sql`update tour set published_at = null, updated_at = now() where code = ${params.code}`;
  return { tour: await designOne(params.code) };
});

// E1.5: retire a tour. It leaves Explore for good and gets no new departures; trips already booked still run.
route('POST', '/staff/design/:code/retire', async ({ headers, params }) => {
  const me = await staffFrom(headers, MD);
  const [{ kept }] = await sql`select retire_tour(${params.code}, ${me.id}) as kept`;
  return { tour: await designOne(params.code), kept };
});
// Restoring brings a retired tour back as a draft, to be checked and published again.
route('POST', '/staff/design/:code/restore', async ({ headers, params }) => {
  await staffFrom(headers, MD);
  await sql`select restore_tour(${params.code})`;
  return { tour: await designOne(params.code) };
});

// ---------- Health questions (Map 2, Map 8 steps 7 and 8) ----------
// Question and answer are encrypted here (AES-256-GCM) with HEALTH_KEY, a Vercel environment
// variable, so the database only ever holds ciphertext. Only staff with health_access read them.

const healthKey = () => {
  const k = Buffer.from(process.env.HEALTH_KEY || '', 'base64');
  if (k.length !== 32) throw new HttpError(503, 'Health questions are not available right now. Please try again later.');
  return k;
};
const seal = (text) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', healthKey(), iv); const body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]); };
const open = (buf) => { if (!buf) return null; const b = Buffer.from(buf); const d = createDecipheriv('aes-256-gcm', healthKey(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
// A request moved to the health team keeps its messages sealed: office staff, guides and reviewers see this instead.
const HIDDEN_HEALTH = 'Hidden: moved to the health team. Only trained health staff can read this.';
// The guest's own words (and our replies) for the guest, unsealed; the placeholder if the key is not available.
const unseal = (u) => { if (!u.body_sealed) return u.body; try { return open(u.body_sealed); } catch { return u.body; } };
// "Medical details for my booking" is used by checkout and My trip on health trips (same consent and encryption).
const TOPICS = ['Is this program right for my condition?', 'Changing a treatment session', 'Medication and travel', 'Something else', 'Medical details for my booking'];
const REPLY = ['App and email', 'Phone call', 'WhatsApp'];

route('POST', '/health-questions', async ({ body }) => {
  const mail = email(body.email);
  const name = String(body.name || '').trim().slice(0, 120); if (!name) bad('Enter your name');
  const question = String(body.question || '').trim(); if (question.length < 10) bad('Write your question in a sentence or two');
  if (question.length > 3000) bad('Keep your question under 3,000 characters');
  if (!TOPICS.includes(body.topic)) bad('Choose what the question is about');
  const replyBy = REPLY.includes(body.reply_by) ? body.reply_by : 'App and email';
  const phone = String(body.phone || '').trim().slice(0, 40);
  if (replyBy !== 'App and email' && !/^\+?[\d\s()-]{7,}$/.test(phone)) bad('Enter a phone number so we can reach you');
  if (body.consent !== true) bad('Tick the consent box so we can store your question');
  const sealed = seal(question);
  // The guide sees a "health note" flag on a guest only when the asker proved a booking (reference + its email).
  const reference = String(body.reference || '').trim().toUpperCase();
  if (reference && !/^AT-\d{4,6}$/.test(reference)) bad('Booking references look like AT-4201');
  const [t] = reference ? await sql`select x.id, b.id as booking_id from booking b join tourist x on x.id = b.tourist_id where b.reference = ${reference} and x.email = ${mail}` : [];
  if (reference && !t) bad('We could not find that booking under this email; leave the reference out if you are not sure');
  const [row] = await sql`insert into health_question(tourist_id, booking_id, asker_name, asker_email, question_encrypted, consent_given, topic, reply_by, phone)
    values (${t ? t.id : null}, ${t ? t.booking_id : null}, ${name}, ${mail}, ${sealed}, true, ${body.topic}, ${replyBy}, ${phone || null}) returning reference, asked_at`;
  const [{ value: hours }] = await sql`select setting_value('health_reply_hours')::int as value`;
  return { status: 201, body: { reference: row.reference, asked_at: row.asked_at, reply_within_hours: hours } };
});

route('GET', '/health-questions/:ref', async ({ params, query }) => {
  const mail = email(query.email);
  const [q] = await sql`select reference, topic, asked_at, answered_at, question_encrypted, answer_encrypted from health_question
    where reference = ${params.ref.toUpperCase()} and asker_email = ${mail}`;
  if (!q) notFound('No health question with that reference and email');
  return { question: { reference: q.reference, topic: q.topic, asked_at: q.asked_at, answered_at: q.answered_at,
    question: open(q.question_encrypted), answer: open(q.answer_encrypted) } };
});

const healthStaff = async (headers) => { const me = await staffFrom(headers); if (!me.health_access) forbidden('Only the health team can read health questions'); return me; };

route('GET', '/staff/health', async ({ headers }) => {
  await healthStaff(headers);
  const rows = await sql`
    select h.reference, h.topic, h.asker_name, h.asker_email, h.reply_by, h.phone, h.asked_at, h.answered_at,
           h.question_encrypted, h.answer_encrypted, s.full_name as answered_by,
           h.asked_at + make_interval(hours => setting_value('health_reply_hours')::int) as due_at,
           (select string_agg(o.short_name || ' ' || to_char(t.start_date, 'FMDD Mon'), ', ') from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id
             join tourist x on x.id = b.tourist_id where x.email = h.asker_email and b.status = 'Confirmed') as bookings
    from health_question h left join staff s on s.id = h.answered_by
    order by h.answered_at is not null, h.asked_at`;
  // Requests the office moved here (UC10 3a), last 30 days: the guest's own words, unsealed for the health team only,
  // and whether the guest has sent a health question (with consent) since.
  const moved = await sql`
    select r.id, r.reference, r.contact_name, r.contact_email, r.contact_phone, r.channel, r.created_at, r.moved_to_health_at, s.full_name as moved_by,
           (select h.reference from health_question h where h.asker_email = r.contact_email and h.asked_at >= r.moved_to_health_at order by h.asked_at limit 1) as asked_since
    from request r left join staff s on s.id = r.moved_to_health_by
    where r.moved_to_health_at > now() - interval '30 days' order by r.moved_to_health_at desc`;
  const said = moved.length ? await sql`select request_id, body_sealed, created_at from request_update
    where request_id in ${sql(moved.map((m) => m.id))} and from_guest and body_sealed is not null order by created_at` : [];
  // One unreadable row (sealed under another key) must not hide the whole page: it shows as unreadable instead.
  const tryOpen = (b) => { try { return open(b); } catch { return null; } };
  const UNREADABLE = 'This text cannot be read with the current health key.';
  return { questions: rows.map(({ question_encrypted: qe, answer_encrypted: ae, ...r }) => ({ ...r, question: qe ? tryOpen(qe) ?? UNREADABLE : null, answer: ae ? tryOpen(ae) ?? UNREADABLE : null })),
    moved: moved.map(({ id, ...m }) => ({ ...m, messages: said.filter((u) => u.request_id === id).map((u) => ({ text: tryOpen(u.body_sealed) ?? UNREADABLE, at: u.created_at })) })) };
});

route('POST', '/staff/health/:ref/answer', async ({ headers, params, body }) => {
  const me = await healthStaff(headers);
  const answer = String(body.answer || '').trim(); if (answer.length < 5) bad('Write an answer');
  if (answer.length > 4000) bad('Keep the answer under 4,000 characters');
  const [row] = await sql`update health_question set answer_encrypted = ${seal(answer)}, answered_by = ${me.id}, answered_at = now()
    where reference = ${params.ref.toUpperCase()} returning reference, answered_at`;
  if (!row) notFound('No such health question');
  return { question: row };
});

// ---------- Guest requests and the service queue (processes 5 and 6) ----------
// A request is one conversation with a guest: their first message, our replies, their answers.
// Guests write from the app; office staff log calls, WhatsApp and email on their behalf.

const REQ_TOPICS = ['Change my booking', 'Question about a trip', 'Problem during my trip', 'Complaint', 'Something else', 'Ask for a larger refund'];
// A larger refund than the terms give is an exception: staff pass it to the managing director (Approvals).
const REQ_TYPE = { 'Complaint': 'Complaint', 'Problem during my trip': 'Complaint', 'Ask for a larger refund': 'Exception' }; // everything else is a Trip Request
const CHANNELS = ['App', 'Website', 'WhatsApp', 'Email', 'Phone', 'Guide'];
const text = (v, min, max, what) => { const t = String(v || '').trim(); if (t.length < min) bad(`Write ${what}`); if (t.length > max) bad(`Keep ${what} under ${max.toLocaleString('en-US')} characters`); return t; };

// Opens a request and stores its first message. Returns the stored row.
// A phone caller who is not a guest yet may give only a phone number (mail null, phone set).
const openRequest = async ({ name, mail, phone = null, topic, message, channel, bookingRef, staffId = null, priority = 'Normal' }) => {
  if (!REQ_TOPICS.includes(topic)) bad('Choose what your message is about');
  let booking = null;
  if (bookingRef) {
    if (mail) [booking] = await sql`select b.id, b.trip_id, b.tourist_id from booking b join tourist t on t.id = b.tourist_id where b.reference = ${String(bookingRef).trim().toUpperCase()} and t.email = ${mail}`;
    if (!booking) bad('We could not find a booking with that reference and email. Leave it empty if you are not sure.');
  }
  const [t] = mail ? await sql`select id from tourist where email = ${mail}` : [];
  return sql.begin(async (tx) => {
    // During the trip the guide answers first (BR7): a request from a guest on a running trip goes to its guide.
    let owner = staffId;
    if (!staffId && booking) {
      const [g] = await tx`select t.guide_id from trip t where t.id = ${booking.trip_id} and t.guide_id is not null and t.status <> 'Cancelled'
        and t.start_date <= (now() at time zone 'Africa/Cairo')::date and t.end_date >= (now() at time zone 'Africa/Cairo')::date`;
      if (g) owner = g.guide_id;
    }
    const [r] = await tx`insert into request(tourist_id, booking_id, trip_id, contact_name, contact_email, contact_phone, type, channel, priority, subject, assigned_staff_id, waiting_on)
      values (${booking ? booking.tourist_id : t ? t.id : null}, ${booking ? booking.id : null}, ${booking ? booking.trip_id : null}, ${name}, ${mail}, ${phone},
              ${REQ_TYPE[topic] || 'Trip Request'}, ${channel}, ${REQ_TYPE[topic] === 'Complaint' ? 'High' : priority}, ${topic}, ${owner}, 'Staff') returning id, reference, created_at`;
    await tx`insert into request_update(request_id, staff_id, from_guest, body) values (${r.id}, ${staffId}, ${!staffId}, ${message})`;
    // BR6: the guest gets an automatic acknowledgement with the reference straight away, kept in the history.
    if (!staffId) {
      const [{ m }] = await tx`select setting_value('reply_minutes')::int as m`;
      await tx`insert into request_update(request_id, from_guest, automatic, body, created_at) values (${r.id}, false, true,
        ${`Got it. Your reference is ${r.reference}. We reply within ${m} minutes.`}, clock_timestamp())`;
    }
    return r;
  });
};

const requestView = async (ref, mail) => {
  const [r] = await sql`
    select r.reference, r.subject, r.status, r.waiting_on, r.created_at, r.closed_at, r.first_response_at, b.reference as booking, o.short_name as tour, t.start_date,
           r.approval_status = 'Waiting' as with_manager, case when g.role = 'Guide' then 'Guide' else 'Office' end as handled_by, case when g.role = 'Guide' then g.full_name end as guide
    from request r left join booking b on b.id = r.booking_id left join trip t on t.id = r.trip_id left join tour o on o.id = t.tour_id left join staff g on g.id = r.assigned_staff_id
    where r.reference = ${ref.toUpperCase()} and r.contact_email = ${mail}`;
  if (!r) notFound('No request with that reference and email');
  r.updates = (await sql`select u.from_guest, u.automatic, u.body, u.body_sealed, u.link, u.created_at, s.full_name as staff from request_update u left join staff s on s.id = u.staff_id
    where u.request_id = (select id from request where reference = ${r.reference}) and not u.internal order by u.created_at`)
    .map(({ body_sealed: _s, ...u }) => ({ ...u, body: unseal({ ...u, body_sealed: _s }) }));
  return r;
};

route('POST', '/requests', async ({ body }) => {
  const mail = email(body.email);
  const name = text(body.name, 2, 80, 'your name'), message = text(body.message, 5, 4000, 'your message');
  const r = await openRequest({ name, mail, topic: body.topic, message, channel: 'App', bookingRef: body.booking_reference });
  const [{ value: minutes }] = await sql`select setting_value('reply_minutes')::int as value`;
  return { status: 201, body: { reference: r.reference, created_at: r.created_at, reply_within_minutes: minutes } };
});

route('GET', '/requests/:ref', async ({ params, query }) => ({ request: await requestView(params.ref, email(query.email)) }));

route('POST', '/requests/:ref/reply', async ({ params, body }) => {
  const mail = email(body.email); const message = text(body.message, 2, 4000, 'your message');
  const r = await requestView(params.ref, mail);
  if (r.status === 'Closed') conflict('This request is closed. Send us a new message instead.');
  await sql.begin(async (tx) => {
    await tx`insert into request_update(request_id, from_guest, body) select id, true, ${message} from request where reference = ${r.reference}`;
    await tx`update request set waiting_on = 'Staff' where reference = ${r.reference}`;
  });
  return { request: await requestView(params.ref, mail) };
});

route('POST', '/requests/:ref/solved', async ({ params, body }) => {
  const mail = email(body.email); const r = await requestView(params.ref, mail);
  if (r.status === 'Closed') return { request: r };
  if (r.first_response_at === null) conflict('Wait for our first reply before closing this request');
  if (r.with_manager) conflict('Our manager is deciding on this request; it closes once that decision is made');
  await sql.begin(async (tx) => {
    await tx`insert into request_update(request_id, from_guest, body) select id, true, 'Marked as solved by the guest.' from request where reference = ${r.reference}`;
    await tx`update request set status = 'Closed', waiting_on = 'Nobody', closed_at = now() where reference = ${r.reference}`;
  });
  return { request: await requestView(params.ref, mail) };
});

// "Is this solved?" answered No: the request goes to customer care, with what the guest said (Map 5 steps 17 and 18).
route('POST', '/requests/:ref/unsolved', async ({ params, body }) => {
  const mail = email(body.email); const r = await requestView(params.ref, mail);
  if (r.status === 'Closed') conflict('This request is closed. Send us a new message instead.');
  if (r.first_response_at === null) conflict('Wait for our first reply first');
  const message = String(body.message || '').trim().slice(0, 4000);
  await sql.begin(async (tx) => {
    await tx`insert into request_update(request_id, from_guest, body) select id, true, ${'Not solved yet' + (message ? ': ' + message : '.')} from request where reference = ${r.reference}`;
    if (r.handled_by === 'Guide') await tx`insert into request_update(request_id, from_guest, internal, body) select id, false, true, ${'Passed to the office: the guest says it is not solved.'} from request where reference = ${r.reference}`;
    await tx`update request set waiting_on = 'Staff', status = case when status = 'Closed' then 'In Progress' else status end,
      assigned_staff_id = case when ${r.handled_by === 'Guide'} then null else assigned_staff_id end where reference = ${r.reference}`;
  });
  return { request: await requestView(params.ref, mail) };
});

// ---------- Privacy and my data (prototype Settings): copy of my data, withdraw health consent, delete my account ----------
route('GET', '/account/privacy', async ({ headers }) => {
  const me = await touristFrom(headers);
  const [{ n: health }] = await sql`select count(*)::int as n from health_question where tourist_id = ${me.id} or asker_email = ${me.email}`;
  const [{ n: trips }] = await sql`select count(*)::int as n from booking b join trip t on t.id = b.trip_id
    where b.tourist_id = ${me.id} and b.status = 'Confirmed' and t.status <> 'Cancelled' and t.end_date >= current_date`;
  return { health_questions: health, upcoming_trips: trips };
});

route('GET', '/account/export', async ({ headers }) => {
  const me = await touristFrom(headers);
  const bookings = await sql`select b.reference, b.status, b.payment_status, b.num_travellers, b.total_amount::float as total_amount, b.pickup_location, b.whatsapp, b.created_at,
      o.name as tour, t.start_date, t.end_date, (select json_agg(bt.full_name) from booking_traveller bt where bt.booking_id = b.id) as travellers
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id where b.tourist_id = ${me.id} order by b.created_at`;
  const messages = await sql`select g.subject, g.body, g.created_at, b.reference as booking from guest_message g join booking b on b.id = g.booking_id where b.tourist_id = ${me.id} order by g.created_at`;
  const requests = await sql`select r.id, r.reference, r.subject, r.status, r.created_at from request r where r.tourist_id = ${me.id} or r.contact_email = ${me.email} order by r.created_at`;
  const exUps = requests.length ? await sql`select u.request_id, u.from_guest, u.body, u.body_sealed, u.created_at from request_update u
      where u.request_id in ${sql(requests.map((r) => r.id))} and not u.internal order by u.created_at` : [];
  for (const r of requests) {
    const c = exUps.filter((u) => u.request_id === r.id).map((u) => ({ from: u.from_guest ? 'You' : 'AUC Tours', text: unseal(u), at: u.created_at }));
    r.conversation = c.length ? c : null; delete r.id;
  }
  const feedback = await sql`select f.score, f.comments, f.created_at, b.reference as booking from feedback f join booking b on b.id = f.booking_id where b.tourist_id = ${me.id}`;
  const health = await sql`select reference, topic, asked_at, answered_at from health_question where tourist_id = ${me.id} or asker_email = ${me.email} order by asked_at`;
  return { exported_at: new Date().toISOString(), profile: { full_name: me.full_name, email: me.email, phone: me.phone },
    bookings, messages, requests, feedback, health_questions: health.map((h) => ({ ...h, note: 'The question and answer text is kept encrypted for our health team.' })) };
});

route('POST', '/account/health/withdraw', async ({ headers }) => {
  const me = await touristFrom(headers);
  const gone = await sql`delete from health_question where tourist_id = ${me.id} or asker_email = ${me.email} returning reference`;
  return { deleted: gone.length };
});

// Deleting an account removes the sign-in, profile details and health questions. Bookings stay valid, so their
// traveller names and email stay on the booking for the trip and its payment records.
route('POST', '/account/delete', async ({ headers, body }) => {
  const me = await touristFrom(headers);
  const [{ ok }] = await sql`select check_tourist_password(${me.email}, ${String(body.password || '')}) is not null as ok`;
  if (!ok) denied('That password is not right');
  const [{ n }] = await sql`select count(*)::int as n from booking where tourist_id = ${me.id}`;
  await sql.begin(async (tx) => {
    await tx`delete from health_question where tourist_id = ${me.id} or asker_email = ${me.email}`;
    await tx`delete from tourist_session where tourist_id = ${me.id}`;
    if (n) await tx`update tourist set password_hash = null, phone = null where id = ${me.id}`;
    else {
      await tx`update request set tourist_id = null where tourist_id = ${me.id}`;
      await tx`delete from tourist where id = ${me.id}`;
    }
  });
  return { deleted: true, bookings_kept: n };
});

// ---------- Messages: one conversation per traveller account (prototype "AUC Tours and your guide") ----------
// It merges what AUC Tours sent about the bookings (guest_message) with every request the traveller opened,
// in time order. A traveller writing here continues the open request, or opens a new one with its own reference.
const myRequests = (me) => sql`select r.id, r.reference, r.subject, r.status, r.channel, r.created_at, r.closed_at, r.first_response_at,
    r.approval_status = 'Waiting' as with_manager, r.waiting_on, (select u.from_guest from request_update u where u.request_id = r.id and not u.internal and not u.automatic order by u.created_at desc limit 1) as last_from_guest
  from request r where (r.tourist_id = ${me.id} or r.contact_email = ${me.email}) order by r.created_at`;

// The newest message from AUC Tours or a guide, for the unread dot on the Messages tab.
route('GET', '/account/latest', async ({ headers }) => {
  const me = await touristFrom(headers);
  const [{ latest }] = await sql`select greatest(
      (select max(g.created_at) from guest_message g join booking b on b.id = g.booking_id where b.tourist_id = ${me.id}),
      (select max(u.created_at) from request_update u join request r on r.id = u.request_id
        where (r.tourist_id = ${me.id} or r.contact_email = ${me.email}) and not u.from_guest and not u.internal and not u.automatic),
      (select max(answered_at) from health_question where tourist_id = ${me.id} or asker_email = ${me.email})) as latest`;
  return { latest };
});

route('GET', '/account/conversation', async ({ headers }) => {
  const me = await touristFrom(headers);
  const [{ value: minutes }] = await sql`select setting_value('reply_minutes')::int as value`;
  const sent = await sql`
    select g.subject, g.body, g.created_at, b.reference, g.template_code in ('survey', 'survey2') and not exists (select 1 from feedback f where f.booking_id = b.id) as to_score
    from guest_message g join booking b on b.id = g.booking_id where b.tourist_id = ${me.id}`;
  const reqs = await myRequests(me);
  const ups = reqs.length ? await sql`
    select u.request_id, u.from_guest, u.automatic, u.body, u.body_sealed, u.link, u.created_at, s.full_name as staff, s.role from request_update u left join staff s on s.id = u.staff_id
    where u.request_id in ${sql(reqs.map((r) => r.id))} and not u.internal order by u.created_at` : [];
  for (const u of ups) { u.body = unseal(u); delete u.body_sealed; }
  // The "How was your trip?" survey links straight to scoring while the trip is not scored yet.
  const items = sent.map((g) => ({ kind: 'msg', who: 'AUC Tours', title: g.subject, text: g.body, at: g.created_at, booking: g.reference,
    ...(g.to_score ? { prompt: true, link: { href: `#/trip/${g.reference}/rate`, label: 'Score your trip' } } : {}) }));
  for (const r of reqs) {
    const mine = ups.filter((u) => u.request_id === r.id);
    const stored = mine.some((u) => u.automatic);
    mine.forEach((u, i) => {
      if (u.automatic) { items.push({ kind: 'msg', who: 'AUC Tours', auto: true, text: u.body, at: u.created_at, ref: r.reference }); return; }
      items.push(u.from_guest
        ? { kind: 'msg', mine: true, text: u.body, at: u.created_at, channel: i === 0 && r.channel !== 'App' ? r.channel : null, ref: r.reference }
        : { kind: 'msg', who: u.staff ? `${u.staff.split(' ')[0]} · ${u.role === 'Guide' ? 'your guide' : 'AUC Tours'}` : 'AUC Tours', text: u.body, at: u.created_at, ref: r.reference,
          ...(u.link ? { prompt: true, link: { href: u.link, label: u.link.startsWith('#/health') ? 'Ask the health team' : 'Open' } } : {}) });
      // The automatic receipt the traveller gets for every new request, with its reference.
      if (i === 0 && u.from_guest && !stored) items.push({ kind: 'msg', who: 'AUC Tours', auto: true, text: `Got it. Your reference is ${r.reference}. We reply within ${minutes} minutes.`, at: u.created_at, ref: r.reference });
    });
    if (r.status === 'Closed' && r.closed_at) items.push({ kind: 'note', text: `Request ${r.reference} closed`, at: r.closed_at, ref: r.reference });
  }
  // Health questions: only the receipt and "answered" show here; the text stays with the health team (opened in Health).
  const [{ value: hh }] = await sql`select setting_value('health_reply_hours')::int as value`;
  for (const h of await sql`select reference, asked_at, answered_at from health_question where tourist_id = ${me.id} or asker_email = ${me.email}`) {
    items.push({ kind: 'msg', who: 'AUC Tours', auto: true, text: `We received your health question. Only our trained health team can read it. Your reference is ${h.reference}, and they reply within ${hh} hours.`, at: h.asked_at, ref: h.reference });
    if (h.answered_at) items.push({ kind: 'msg', who: 'Health team · AUC Tours', text: `Your health question ${h.reference} has an answer.`, link: { href: `#/health?ref=${h.reference}`, label: 'Read the answer' }, at: h.answered_at, ref: h.reference });
  }
  items.sort((a, b) => new Date(a.at) - new Date(b.at));
  const open = [...reqs].reverse().find((r) => r.status !== 'Closed');
  const ask = open && open.first_response_at && open.last_from_guest === false && !open.with_manager && open.waiting_on === 'Guest' ? { reference: open.reference, subject: open.subject } : null;
  return { items, open: open ? { reference: open.reference, subject: open.subject } : null, ask, reply_within_minutes: minutes };
});

route('POST', '/account/conversation', async ({ headers, body }) => {
  const me = await touristFrom(headers);
  const message = text(body.message, 2, 4000, 'your message');
  const topic = body.topic ? String(body.topic) : null;
  if (topic && !REQ_TOPICS.includes(topic)) bad('Choose what your message is about');
  const open = [...await myRequests(me)].reverse().find((r) => r.status !== 'Closed');
  // A quick button about something else starts its own request; anything else continues the open one.
  if (open && (!topic || topic === open.subject)) {
    await sql.begin(async (tx) => {
      await tx`insert into request_update(request_id, from_guest, body) values (${open.id}, true, ${message})`;
      await tx`update request set waiting_on = 'Staff' where id = ${open.id}`;
    });
    return { status: 201, body: { reference: open.reference, new_request: false } };
  }
  // Link a new request to the traveller's current or next trip, so a guide on a running trip answers first (BR7).
  const [b] = await sql`select b.reference from booking b join trip t on t.id = b.trip_id
    where b.tourist_id = ${me.id} and b.status = 'Confirmed' and t.status <> 'Cancelled' and t.end_date >= current_date order by t.start_date limit 1`;
  const r = await openRequest({ name: me.full_name, mail: me.email, topic: topic || 'Question about a trip', message, channel: 'App', bookingRef: b ? b.reference : null });
  return { status: 201, body: { reference: r.reference, new_request: true } };
});

// Whose turn it is, in one place for the console and the guide app (audit S-03). Who wrote last to the guest:
// 'guest', 'guide' (the trip guide, from the guide app) or 'staff' (the office). Internal notes and automatic replies do not count.
const LAST_BY = () => sql`select case when u.from_guest then 'guest' when ws.role = 'Guide' then 'guide' else 'staff' end as last_by
  from request_update u left join staff ws on ws.id = u.staff_id where u.request_id = r.id and not u.internal and not u.automatic order by u.created_at desc limit 1`;
// A request waiting on us after our own reply (a guide's "Send and keep open") is "still open", never "Guest replied".
const TURN = () => sql`case when r.status = 'Closed' then 'Closed'
    when r.approval_status = 'Waiting' then 'With the manager'
    when r.waiting_on = 'Guest' then 'Waiting for the guest'
    when r.waiting_on = 'Nobody' then 'Replied'
    when r.first_response_at is null then 'New'
    when lw.last_by = 'guest' then 'Guest replied'
    when lw.last_by = 'guide' then 'Guide replied, still open'
    else 'Replied, still open' end`;

// Staff side. Every office member sees the whole queue; the managing director also sees escalations in Approvals.
const queueRows = (where) => sql`
  select r.reference, r.subject, r.type, r.channel, r.priority, r.status, r.waiting_on, r.approval_status, r.approval_amount::float as approval_amount, r.approval_refund_paid as refund_paid,
         r.contact_name, r.contact_email, r.contact_phone, r.call_outcome, r.created_at, r.first_response_at, r.last_update_at, r.closed_at,
         r.tourist_id, r.feedback_id is not null as from_survey, r.moved_to_health_at,
         a.id as owner_id, a.full_name as owner, a.role as owner_role, b.reference as booking, o.short_name as tour, t.start_date, t.end_date,
         t.guide_id as trip_guide_id, tg.full_name as trip_guide, b.pickup_location, b.num_travellers, o.tour_type,
         ((now() at time zone 'Africa/Cairo')::date - t.start_date + 1)::int as trip_day, (t.end_date - t.start_date + 1)::int as trip_days,
         lw.last_by, ${TURN()} as turn,
         case when a.role = 'Guide' and r.status <> 'Closed' and r.waiting_on = 'Staff' then r.last_update_at + make_interval(mins => setting_value('escalate_minutes')::int) end as takes_over_at,
         coalesce(t.status <> 'Cancelled' and t.end_date >= (now() at time zone 'Africa/Cairo')::date, false) as trip_ahead,
         t.start_date <= current_date and t.end_date >= current_date and t.status <> 'Cancelled' as during_trip,
         r.first_response_at is null and r.status <> 'Closed' as needs_first_reply,
         r.first_response_at is null and r.status <> 'Closed' and r.created_at < now() - make_interval(mins => setting_value('escalate_minutes')::int) as overdue,
         r.created_at + make_interval(mins => setting_value('reply_minutes')::int) as reply_due_at,
         (select u.body from request_update u where u.request_id = r.id and not u.internal and not u.automatic order by u.created_at desc limit 1) as last_message,
         (select count(*)::int from request_update u where u.request_id = r.id and not u.internal and not u.automatic) as message_count,
         -- With the trip's guide and waiting on them: minutes before it comes back to the office (BR7).
         case when a.role = 'Guide' and r.status <> 'Closed' and r.waiting_on = 'Staff'
           then greatest(0, extract(epoch from (r.last_update_at + make_interval(mins => setting_value('escalate_minutes')::int) - now())) / 60)::int end as guide_minutes_left
  from request r left join staff a on a.id = r.assigned_staff_id left join booking b on b.id = r.booking_id
  left join trip t on t.id = coalesce(r.trip_id, b.trip_id) left join tour o on o.id = t.tour_id left join staff tg on tg.id = t.guide_id
  left join lateral (${LAST_BY()}) lw on true
  ${where}
  order by r.status = 'Closed', r.waiting_on = 'Guest', r.last_update_at`;

const officeStaff = () => sql`select id, full_name, role from staff where is_active and role in ('Managing Director', 'Customer Care') order by full_name`;

route('GET', '/staff/queue', async ({ headers }) => {
  const me = await staffFrom(headers, OFFICE);
  await sql`select escalate_requests()`;
  const rows = await queueRows(sql`where r.status <> 'Closed' or r.closed_at > now() - interval '30 days'`);
  // Health questions show as "details hidden" rows, only for staff on the trained health team. Never the question text.
  const health = me.health_access ? await sql`
    select h.reference, coalesce(x.full_name, h.asker_name) as asker_name, h.asked_at, h.answered_at,
           h.asked_at + make_interval(hours => setting_value('health_reply_hours')::int) as due_at
    from health_question h left join tourist x on x.id = h.tourist_id
    where h.answered_at is null or h.answered_at > now() - interval '30 days' order by h.answered_at is not null, h.asked_at` : null;
  // Cover the managing director planned this week from the weekly summary ("Plan cover").
  const week = mondayOf(cairoToday());
  return { requests: rows, topics: REQ_TOPICS, channels: CHANNELS.filter((c) => c !== 'App'), staff: await officeStaff(), health, cover: { week, to: plusDays(week, 6), plans: await coverPlans(week) } };
});

route('POST', '/staff/queue', async ({ headers, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const mail = email(body.email);
  const name = text(body.name, 2, 80, 'the guest\'s name'), message = text(body.message, 5, 4000, 'what the guest said');
  if (!CHANNELS.includes(body.channel) || body.channel === 'App') bad('Choose how the guest contacted us');
  const r = await openRequest({ name, mail, topic: body.topic, message, channel: body.channel, bookingRef: body.booking_reference, staffId: me.id,
    priority: ['Low', 'Normal', 'High', 'Urgent'].includes(body.priority) ? body.priority : 'Normal' });
  // Logged by staff means the guest has already been spoken to: the first response is the call itself.
  if (body.channel === 'Phone') await sql`update request set first_response_at = created_at, status = 'In Progress' where id = ${r.id}`;
  return { status: 201, body: { reference: r.reference } };
});

const cairoDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
// A guest's profile for the console: contact, where from, trips with us, bookings.
const guestProfile = async (where) => {
  // Guest since: their first booking or trip with us, or the day the record was made if that is earlier.
  const [g] = await sql`select x.id, x.full_name, x.email, x.phone, x.country, x.home_city, x.created_at,
      least(x.created_at::date, (select min(least(b.created_at::date, t.start_date)) from booking b join trip t on t.id = b.trip_id where b.tourist_id = x.id and b.status <> 'Held')) as guest_since
    from tourist x ${where} limit 1`;
  if (!g) return null;
  g.bookings = await sql`select b.reference, b.status, b.num_travellers, o.short_name as tour, t.start_date, t.end_date, t.status as trip_status, s.full_name as guide
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id left join staff s on s.id = t.guide_id
    where b.tourist_id = ${g.id} and b.status <> 'Held' order by t.start_date desc limit 8`;
  const today = cairoDate();
  const ok = (b) => b.status === 'Confirmed' && b.trip_status !== 'Cancelled';
  g.trips = g.bookings.filter(ok).length;
  g.trips_done = g.bookings.filter((b) => ok(b) && b.end_date < today).length;
  g.returning = g.trips >= 2;
  return g;
};

const queueOne = async (ref, me = null) => {
  const [r] = await queueRows(sql`where r.reference = ${ref.toUpperCase()}`);
  if (!r) notFound('No such request');
  const [{ id, feedback_id: fid, moved_by: movedBy }] = await sql`select r.id, r.feedback_id, s.full_name as moved_by from request r left join staff s on s.id = r.moved_to_health_by where r.reference = ${r.reference}`;
  r.moved_to_health_by = movedBy;
  // Moved to the health team (BR8): only staff on the trained health team get the sealed text back, marked as health-team only.
  r.updates = (await sql`select u.id, u.from_guest, u.internal, u.automatic, u.body, u.body_sealed, u.link, u.created_at, s.full_name as staff from request_update u left join staff s on s.id = u.staff_id
    where u.request_id = ${id} order by u.created_at`).map(({ body_sealed: sealed, ...u }) => {
    if (!sealed) return u;
    let health = null; if (me && me.health_access && me.role !== 'Reviewer') { try { health = open(sealed); } catch { health = null; } }
    return { ...u, hidden: true, ...(health !== null ? { health_text: health } : {}) };
  });
  // Replies that suit the case (audit S-17): a case opened by a low survey score is a recovery, whatever its type became.
  const kind = r.from_survey ? 'Recovery' : r.type;
  r.templates = (await sql`select code, name, body from message_template where audience = 'Staff reply' and (${kind} = any(suits) or (suits is null and ${kind} <> 'Recovery')) order by name`)
    .map((t) => ({ ...t, body: t.body.replace('{name}', r.contact_name.split(' ')[0]) }));
  const digits = String(r.contact_phone || '').replace(/\D/g, '');
  r.other_requests = await sql`select reference, subject, status, channel, created_at from request
    where reference <> ${r.reference} and (contact_email = ${r.contact_email} or tourist_id = ${r.tourist_id} or (${digits.length >= 6} and phone_digits(contact_phone) = ${digits || null}))
    order by created_at desc limit 5`;
  r.guest = r.tourist_id ? await guestProfile(sql`where x.id = ${r.tourist_id}`) : r.contact_email ? await guestProfile(sql`where x.email = ${r.contact_email}`) : null;
  // UC10 step 3: the trip's guide can own the request while the trip is ahead or running.
  r.guide_option = r.trip_guide_id && r.trip_ahead ? { id: r.trip_guide_id, full_name: r.trip_guide } : null;
  // A recovery case opened by a low survey score: what the guest said, the booking note and the guide's problem reports.
  r.survey = null;
  if (fid) {
    const [f] = await sql`select f.score, f.comments, f.created_at, b.reference as booking, b.guest_notes, b.num_travellers, t.id as trip_id,
        o.short_name as tour, t.start_date, t.end_date, g.full_name as guide
      from feedback f join booking b on b.id = f.booking_id join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id left join staff g on g.id = t.guide_id
      where f.id = ${fid}`;
    const [v] = await sql`select id, rating, review_text, posted_at, replied_at from public_review where feedback_id = ${fid} order by posted_at limit 1`;
    const problems = await sql`select p.description, p.reported_at, p.resolution, s.full_name as reported_by from trip_problem p left join staff s on s.id = p.reported_by
      where p.trip_id = ${f.trip_id} order by p.reported_at`;
    const { trip_id: _t, ...rest } = f;
    r.survey = { ...rest, review: v || null, problems };
  }
  return r;
};

route('GET', '/staff/queue/:ref', async ({ headers, params }) => {
  const me = await staffFrom(headers, OFFICE);
  return { request: await queueOne(params.ref, me) };
});

// UC10 3a: a request that turns out to be about the guest's health moves to the health team (BR8: health data only to trained staff).
// A request carries no health consent, so no health question is made from it. Instead:
// - every message so far is sealed with HEALTH_KEY and replaced by a placeholder, so office staff, guides and reviewers no longer read it;
// - the guest gets an in-app reply asking them to use the health form (where they give consent), prefilled with their name and email;
// - the request closes with an internal note and cannot be reopened, so no new health text lands in the general queue.
route('POST', '/staff/queue/:ref/move-to-health', async ({ headers, params }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref, me);
  if (r.moved_to_health_at) conflict('This request is already with the health team');
  if (r.approval_status === 'Waiting') conflict('Wait for the managing director\'s decision in Approvals first');
  healthKey(); // refuses with 503 before anything changes if the key is missing
  const [{ hours }] = await sql`select setting_value('health_reply_hours')::int as hours`;
  const fn = String(r.contact_name || '').trim().split(/\s+/)[0] || 'there';
  const q = new URLSearchParams({ name: r.contact_name || '' });
  if (r.contact_email) q.set('email', r.contact_email);
  if (r.booking) q.set('booking', r.booking);
  const link = '#/health?' + q.toString();
  const reply = `Hi ${fn}, your message is about your health, so we have passed it to our trained health team and taken it out of our general inbox: only they can read it now. `
    + `To get their answer, please send your question through our private health form, where you can agree to us keeping your health information. `
    + `Your name and email are already filled in. The health team replies within ${hours} hours.`;
  await sql.begin(async (tx) => {
    const [x] = await tx`select id from request where reference = ${r.reference} and moved_to_health_at is null for update`;
    if (!x) conflict('This request is already with the health team');
    const ups = await tx`select id, body from request_update where request_id = ${x.id} and not automatic and body_sealed is null`;
    for (const u of ups) await tx`update request_update set body_sealed = ${seal(u.body)}, body = ${HIDDEN_HEALTH} where id = ${u.id}`;
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body, link, created_at) values (${x.id}, ${me.id}, false, false, ${reply}, ${link}, clock_timestamp())`;
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body, created_at) values (${x.id}, ${me.id}, false, true,
      ${`Moved to the health team by ${me.full_name}. The messages are hidden here and kept encrypted for the health team; the guest was asked to use the health form.`}, clock_timestamp())`;
    await tx`update request set status = 'Closed', waiting_on = 'Nobody', closed_at = now(), first_response_at = coalesce(first_response_at, now()),
      assigned_staff_id = coalesce(assigned_staff_id, ${me.id}), moved_to_health_at = now(), moved_to_health_by = ${me.id} where id = ${x.id}`;
  });
  return { request: await queueOne(params.ref, me) };
});

// "Send" replies and keeps the request with us (Replied); "Send and wait" hands the turn to the guest, so it closes by itself if they go quiet.
route('POST', '/staff/queue/:ref/reply', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref); const internal = body.internal === true;
  const message = text(body.message, 2, 4000, internal ? 'the note' : 'the reply');
  if (r.status === 'Closed' && !internal) conflict('This request is closed. Reopen it first.');
  if (!internal && /\[[^\]]*\]/.test(message)) bad('Replace the [brackets] first');
  const wait = body.wait !== false;
  await sql.begin(async (tx) => {
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) select id, ${me.id}, false, ${internal}, ${message} from request where reference = ${r.reference}`;
    if (!internal) await tx`update request set first_response_at = coalesce(first_response_at, now()), waiting_on = ${wait ? 'Guest' : 'Nobody'},
      status = case when status in ('Open', 'Escalated') and approval_status <> 'Waiting' then 'In Progress' else status end,
      assigned_staff_id = coalesce(assigned_staff_id, ${me.id}) where reference = ${r.reference}`;
  });
  return { request: await queueOne(params.ref) };
});

route('POST', '/staff/queue/:ref/assign', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref);
  const who = body.staff_id === 'me' ? me.id : body.staff_id || null;
  let guide = null;
  if (who) {
    const [s] = await sql`select id, full_name, role from staff where id = ${who} and is_active and role in ('Managing Director', 'Customer Care', 'Guide')`;
    if (!s) bad('Pick an office member or the trip\'s guide');
    if (s.role === 'Guide') {
      if (!r.guide_option || r.guide_option.id !== s.id) bad('Only the guide of this request\'s trip can take it, and only until the trip ends');
      guide = s;
    }
  }
  await sql.begin(async (tx) => {
    await tx`update request set assigned_staff_id = ${who} where reference = ${r.reference}`;
    // The note also restarts the guide's answer time (BR7: it comes back to the office if the guide does not answer).
    if (guide && r.owner_id !== guide.id) await tx`insert into request_update(request_id, staff_id, from_guest, internal, body)
      select id, ${me.id}, false, true, ${'Passed to the trip guide, ' + guide.full_name + ', by ' + me.full_name + '.'} from request where reference = ${r.reference}`;
  });
  return { request: await queueOne(params.ref) };
});

route('POST', '/staff/queue/:ref/status', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref);
  if (r.moved_to_health_at && body.status && body.status !== 'Closed') conflict('This request was moved to the health team, so it stays closed. The guest asks the health team through the health form.');
  if (body.status === 'Closed') {
    if (r.approval_status === 'Waiting') conflict('Wait for the managing director\'s decision before closing this');
    await sql.begin(async (tx) => {
      await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) select id, ${me.id}, false, true, ${'Closed: ' + text(body.note || 'solved', 1, 400, 'why')} from request where reference = ${r.reference}`;
      await tx`update request set status = 'Closed', waiting_on = 'Nobody', closed_at = now() where reference = ${r.reference}`;
    });
  } else if (body.status === 'Open') {
    await sql`update request set status = case when first_response_at is null then 'Open' else 'In Progress' end, waiting_on = 'Staff', closed_at = null where reference = ${r.reference}`;
  } else if (body.status === 'Replied' || body.status === 'Waiting') {
    if (!r.first_response_at) conflict('Reply to the guest first');
    await sql`update request set status = case when status in ('Open', 'Closed') then 'In Progress' else status end, closed_at = null,
      waiting_on = ${body.status === 'Waiting' ? 'Guest' : 'Nobody'} where reference = ${r.reference}`;
  } else if (['Low', 'Normal', 'High', 'Urgent'].includes(body.priority)) {
    await sql`update request set priority = ${body.priority} where reference = ${r.reference}`;
  } else bad('Nothing to change');
  return { request: await queueOne(params.ref) };
});

// UC4 2a: a request that came in without a booking is linked later. The booking must be the same guest's, or staff confirm it.
route('POST', '/staff/queue/:ref/booking', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref);
  if (r.booking) conflict(`This request is already linked to booking ${r.booking}`);
  const ref = String(body.booking_reference || '').trim().toUpperCase();
  if (!/^AT-[A-Z0-9]+$/.test(ref)) bad('A booking reference looks like AT-4201');
  const [b] = await sql`select b.id, b.trip_id, b.tourist_id, b.reference, x.full_name, x.email, o.short_name as tour, t.start_date
    from booking b join tourist x on x.id = b.tourist_id join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id where b.reference = ${ref}`;
  if (!b) notFound('No booking with that reference');
  const same = !!r.contact_email && b.email.toLowerCase() === r.contact_email.toLowerCase();
  if (!same && body.confirmed !== true) return { status: 409, body: { error: `Booking ${b.reference} belongs to ${b.full_name}, not to ${r.contact_name}. Link it only if you have checked with the guest that it is their trip.`,
    confirm: 'other_guest', booking: { reference: b.reference, guest: b.full_name, tour: b.tour, start_date: b.start_date } } };
  await sql.begin(async (tx) => {
    await tx`update request set booking_id = ${b.id}, trip_id = ${b.trip_id}, tourist_id = ${same ? b.tourist_id : r.tourist_id} where reference = ${r.reference}`;
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) select id, ${me.id}, false, true,
      ${`Linked to booking ${b.reference} by ${me.full_name}.${same ? '' : ` The booking is in ${b.full_name}'s name; checked with the guest.`}`} from request where reference = ${r.reference}`;
  });
  return { request: await queueOne(params.ref) };
});

// "Take over now" (D-queue): office staff take a request from the trip's guide before the guide's answer time runs out.
// The guide's app then shows that the office has it; an internal note records who took it.
route('POST', '/staff/queue/:ref/take-over', async ({ headers, params }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref);
  if (r.status === 'Closed') conflict('This request is closed');
  if (r.owner_role !== 'Guide') conflict(r.owner ? `This request is with ${r.owner} in the office, not with the guide` : 'This request is already with the office');
  await sql.begin(async (tx) => {
    const [x] = await tx`update request set assigned_staff_id = ${me.id}
      where reference = ${r.reference} and assigned_staff_id = ${r.owner_id} returning id`;
    if (!x) conflict('Someone else changed this request just now. Open it again.');
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) values (${x.id}, ${me.id}, false, true,
      ${`Taken over from the trip guide, ${r.owner}, by ${me.full_name}.`})`;
  });
  return { request: await queueOne(params.ref), guide: r.owner };
});

// Money or a remedy for the guest needs the managing director: the request goes to Approvals.
// A refund exception needs an amount; a remedy may carry one (a partial refund after a poor trip).
route('POST', '/staff/queue/:ref/escalate', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const r = await queueOne(params.ref);
  if (r.moved_to_health_at) conflict('This request was moved to the health team, so it cannot go to Approvals');
  if (r.approval_status === 'Waiting') conflict('This is already waiting for a decision');
  // A refund already paid on an approval stays on record: sending it again would let the decision be changed after the money went out.
  const [{ paid }] = await sql`select approval_refund_paid as paid from request where reference = ${r.reference}`;
  if (paid) conflict('The managing director approved this and the refund was paid. Ask for anything more in a new request.');
  if (!['Exception', 'Recovery'].includes(body.kind)) bad('Choose a refund exception or a remedy');
  const given = body.amount !== undefined && body.amount !== null && body.amount !== '' && Number(body.amount) !== 0;
  const amount = body.kind === 'Exception' || given ? Number(body.amount) : null;
  if (amount !== null && !(amount > 0 && amount < 10000000)) bad('Enter the refund amount in EGP');
  const why = text(body.reason, 5, 1000, 'why the manager should approve it');
  const proposal = text(body.proposal, 3, 200, 'what you propose');
  await sql.begin(async (tx) => {
    await tx`update request set type = ${body.kind}, subject = ${proposal}, approval_status = 'Waiting', approval_amount = ${amount}, decided_by = null, decided_at = null,
      approval_refund_paid = false, status = 'Escalated', assigned_staff_id = coalesce(assigned_staff_id, ${me.id}) where reference = ${r.reference}`;
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) select id, ${me.id}, false, true,
      ${`Sent to the managing director for approval: ${proposal}${amount ? ' (EGP ' + amount.toLocaleString('en-US') + ')' : ''}. ${why}`} from request where reference = ${r.reference}`;
  });
  return { request: await queueOne(params.ref) };
});

// ---------- Phone call log (D-calllog): look the caller up, log the call with its outcome ----------
// Look up a caller by phone number, booking reference or email: matching guests with their bookings and earlier contacts,
// and earlier calls from a number that is not a guest yet.
route('GET', '/staff/lookup', async ({ headers, query }) => {
  await staffFrom(headers, OFFICE);
  const q = String(query.q || '').trim().slice(0, 80);
  const digits = q.replace(/\D/g, '');
  let where = null, phoneDigits = null;
  if (/^AT-?[A-Z0-9]+$/i.test(q) && /\d/.test(q)) where = sql`where x.id in (select tourist_id from booking where reference = ${'AT-' + q.toUpperCase().replace(/^AT-?/, '')})`;
  else if (q.includes('@')) where = sql`where x.email = ${q.toLowerCase()}`;
  else if (digits.length >= 6 && !/[a-z]/i.test(q)) { phoneDigits = digits.slice(-9); where = sql`where phone_digits(x.phone) like ${'%' + phoneDigits}`; }
  if (!where) return { guests: [], callers: [], searched: false };
  const ids = (await sql`select x.id from tourist x ${where} order by x.full_name limit 5`).map((x) => x.id);
  const guests = [];
  for (const id of ids) {
    const g = await guestProfile(sql`where x.id = ${id}`);
    g.earlier = await sql`select reference, subject, channel, status, created_at from request where tourist_id = ${g.id} or contact_email = ${g.email} order by created_at desc limit 5`;
    guests.push(g);
  }
  const callers = phoneDigits ? await sql`select contact_name as name, contact_phone as phone, contact_email as email,
      json_agg(json_build_object('reference', reference, 'subject', subject, 'channel', channel, 'status', status, 'created_at', created_at) order by created_at desc) as earlier
    from request where tourist_id is null and phone_digits(contact_phone) like ${'%' + phoneDigits} group by contact_name, contact_phone, contact_email limit 5` : [];
  return { guests, callers, searched: true };
});

const OUTCOMES = ['Answered', 'Follow up', 'Pass on'];
route('POST', '/staff/calls', async ({ headers, body }) => {
  const me = await staffFrom(headers, OFFICE);
  if (!OUTCOMES.includes(body.outcome)) bad('Choose how the call ended');
  const message = text(body.message, 5, 4000, 'what the caller said');
  let phone = String(body.phone || '').trim().slice(0, 40) || null;
  if (phone && phone.replace(/\D/g, '').length < 6) bad('Enter the phone number with at least 6 digits');
  let name, mail = null, bookingRef = null;
  if (body.tourist_id) {
    const [x] = await sql`select full_name, email, phone from tourist where id = ${body.tourist_id}`;
    if (!x) bad('That guest is no longer in our records');
    name = x.full_name; mail = x.email; phone = phone || x.phone; bookingRef = body.booking_reference || null;
  } else {
    name = text(body.name, 2, 80, 'the caller\'s name');
    mail = String(body.email || '').trim() ? email(body.email) : null;
    if (!mail && !phone) bad('Enter a phone number or an email for the caller');
  }
  let passTo = null;
  if (body.outcome === 'Pass on') {
    [passTo] = body.pass_to ? await sql`select id, full_name from staff where id = ${body.pass_to} and is_active and role in ('Managing Director', 'Customer Care')` : [];
    if (!passTo) bad('Choose who to pass it to');
  }
  // One logging form for every way a guest reaches us (audit S-19): a phone call (the default), WhatsApp, email or the website form.
  const channel = body.channel === undefined ? 'Phone' : body.channel;
  if (!CHANNELS.includes(channel) || ['App', 'Guide'].includes(channel)) bad('Choose how the guest contacted us');
  const phoneCall = channel === 'Phone';
  const priority = ['Low', 'Normal', 'High', 'Urgent'].includes(body.priority) ? body.priority : 'Normal';
  const r = await openRequest({ name, mail, phone, topic: body.topic, message, channel, bookingRef, staffId: me.id, priority });
  const how = phoneCall ? 'on the call' : 'by ' + channel;
  const note = { 'Answered': `Answered ${how} and closed by ${me.full_name}.`, 'Follow up': `Needs a follow-up. Logged by ${me.full_name}.`,
    'Pass on': `Passed to ${passTo && passTo.full_name} by ${me.full_name}.` }[body.outcome];
  // A call is the first response, so a logged call never counts as late. A logged message that is not answered yet
  // waits for our first reply like any other message.
  await sql.begin(async (tx) => {
    await tx`insert into request_update(request_id, staff_id, from_guest, internal, body, created_at) values (${r.id}, ${me.id}, false, true, ${note}, clock_timestamp())`;
    if (body.outcome === 'Answered') await tx`update request set first_response_at = created_at, call_outcome = ${phoneCall ? 'Answered' : null}, status = 'Closed', waiting_on = 'Nobody', closed_at = now() where id = ${r.id}`;
    else if (phoneCall) await tx`update request set first_response_at = created_at, call_outcome = ${body.outcome}, status = 'In Progress', waiting_on = 'Staff',
      assigned_staff_id = ${passTo ? passTo.id : me.id} where id = ${r.id}`;
    else await tx`update request set waiting_on = 'Staff', assigned_staff_id = ${passTo ? passTo.id : me.id} where id = ${r.id}`;
  });
  return { status: 201, body: { reference: r.reference, outcome: body.outcome, channel } };
});

// Counts for the console side menu, refreshed on every page: new requests without a first reply, approvals waiting (managing director), reviews to answer.
route('GET', '/staff/badges', async ({ headers }) => {
  const me = await staffFrom(headers, OFFICE);
  const [b] = await sql`select (select count(*)::int from request where status <> 'Closed' and first_response_at is null) as queue,
    (select count(*)::int from request where approval_status = 'Waiting') as approvals, (select count(*)::int from public_review where replied_at is null) as reviews,
    (select summary_seen_week is null or summary_seen_week < summary_ready_week() from staff where id = ${me.id}) as week, summary_ready_week()::text as ready_week`;
  // week: last week's summary is ready (Monday 08:00 Cairo) and the managing director has not opened it yet.
  const isMD = me.role === 'Managing Director';
  return { queue: b.queue, approvals: isMD ? b.approvals : null, reviews: b.reviews, week: isMD ? b.week : null, ready_week: isMD ? b.ready_week : null };
});

// ---------- Reviews (staff): BR12, only the managing director posts public replies; customer care drafts them for him ----------
const reviewRows = (where) => sql`
  select v.id, v.author_name, v.rating, v.review_text, v.posted_at, v.reply_text, v.replied_at, s.full_name as replied_by,
         v.draft_text, v.draft_status, v.draft_at, v.draft_note, ds.full_name as draft_by,
         o.short_name as tour, b.reference as booking, t.start_date, x.full_name as guest, x.email,
         v.posted_at + make_interval(hours => setting_value('review_reply_hours')::int) as due_at,
         v.replied_at is null and v.posted_at + make_interval(hours => setting_value('review_reply_hours')::int) < now() as overdue,
         v.replied_at is not null and v.replied_at <= v.posted_at + make_interval(hours => setting_value('review_reply_hours')::int) as in_time,
         f.score, rq.reference as request_reference, rq.status as request_status, rq.approval_status as request_approval, o.tour_type,
         greatest(0, extract(epoch from (v.posted_at + make_interval(hours => setting_value('review_reply_hours')::int) - now())) / 3600)::int as hours_left
  from public_review v left join staff s on s.id = v.replied_by left join staff ds on ds.id = v.draft_by left join tour o on o.id = v.tour_id
  left join feedback f on f.id = v.feedback_id left join booking b on b.id = f.booking_id left join trip t on t.id = b.trip_id left join tourist x on x.id = b.tourist_id
  left join lateral (select r.reference, r.status, r.approval_status from request r where r.feedback_id = f.id order by r.created_at limit 1) rq on true
  ${where} order by v.replied_at is not null, v.posted_at`;

route('GET', '/staff/reviews', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  const [md] = await sql`select full_name from staff where role = 'Managing Director' and is_active order by created_at limit 1`;
  // The hints on each review (D-reviews) use the reply time and the low-score line from Admin settings.
  const [rules] = await sql`select setting_value('review_reply_hours')::int as reply_hours, setting_value('low_score')::float as low_score`;
  return { reviews: await reviewRows(sql``), managing_director: md ? md.full_name : null, reply_hours: rules.reply_hours, low_score: rules.low_score };
});

route('POST', '/staff/reviews/:id/reply', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const reply = text(body.reply, 5, 2000, 'the reply');
  const [v] = await sql`update public_review set reply_text = ${reply}, replied_by = ${me.id}, replied_at = coalesce(replied_at, now()), draft_status = null, draft_note = null
    where id = ${params.id} returning id`;
  if (!v) notFound('No such review');
  const [row] = await reviewRows(sql`where v.id = ${params.id}`);
  return { review: row };
});

// Customer care writes the reply; it waits for the managing director, who posts it or sends it back with a note.
route('POST', '/staff/reviews/:id/draft', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, OFFICE);
  const draft = text(body.draft, 5, 2000, 'the reply');
  const [v] = await sql`update public_review set draft_text = ${draft}, draft_by = ${me.id}, draft_at = now(), draft_status = 'Waiting', draft_note = null
    where id = ${params.id} and replied_at is null returning id`;
  if (!v) { const [x] = await sql`select 1 from public_review where id = ${params.id}`; if (!x) notFound('No such review'); conflict('This review has already been answered'); }
  const [row] = await reviewRows(sql`where v.id = ${params.id}`);
  return { review: row };
});

route('POST', '/staff/reviews/:id/send-back', async ({ headers, params, body }) => {
  await staffFrom(headers, MD);
  const note = text(body.note, 2, 400, 'what to change');
  const [v] = await sql`update public_review set draft_status = 'Sent back', draft_note = ${note} where id = ${params.id} and replied_at is null and draft_status = 'Waiting' returning id`;
  if (!v) { const [x] = await sql`select 1 from public_review where id = ${params.id}`; if (!x) notFound('No such review'); conflict('There is no draft waiting for you on this review'); }
  const [row] = await reviewRows(sql`where v.id = ${params.id}`);
  return { review: row };
});

// ---------- Weekly summary (process 7): worked out from the database for one calendar week ----------
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const validDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') && !Number.isNaN(Date.parse(x + 'T00:00:00Z')) && new Date(x + 'T00:00:00Z').toISOString().startsWith(x);
const mondayOf = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const plusDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Money per departure (trip alias t), shared by the weekly summary and the business dashboard.
// Revenue is the money kept: paid bookings that went ahead or were cancelled, less what was refunded.
// Cost is what the trip's preparation checklist records (transport, hotels, meals, clinic...).
const keptRevenue = () => sql`(select coalesce(sum(case when b.status in ('Confirmed', 'Cancelled') then b.total_amount - coalesce(b.refund_amount, 0) else 0 end), 0)::float
  from booking b where b.trip_id = t.id and b.payment_status <> 'Unpaid')`;
const tripCost = () => sql`(select coalesce(sum(cost), 0)::float from trip_preparation p where p.trip_id = t.id)`;

route('GET', '/staff/summary', async ({ headers, query }) => {
  const me = await staffFrom(headers, MD);
  const today = cairoToday();
  const from = mondayOf(validDate(query.week) ? query.week : today), to = plusDays(from, 6), next = plusDays(from, 7);
  // M7: last week's summary is ready from Monday 08:00 Cairo. Opening it clears the notice in the side menu.
  const [{ ready }] = await sql`select summary_ready_week()::text as ready`;
  if (from === ready) await sql`update staff set summary_seen_week = greatest(coalesce(summary_seen_week, ${ready}::date), ${ready}::date) where id = ${me.id}`;
  const [{ seen }] = await sql`select summary_seen_week::text as seen from staff where id = ${me.id}`;
  const [tg] = await sql`select setting_value('target_reply_minutes')::float as reply, setting_value('target_online_percent')::float as online, setting_value('target_fill_percent')::float as fill,
    setting_value('target_score')::float as score, setting_value('target_reviews_percent')::float as reviews, setting_value('review_reply_hours')::int as review_hours`;
  // Window in Cairo time: [from 00:00, next 00:00)
  const [svc] = await sql`
    select count(*)::int as contacts, count(*) filter (where channel <> 'Phone')::int as online,
           percentile_cont(0.5) within group (order by extract(epoch from (first_response_at - created_at)) / 60) filter (where first_response_at is not null and channel <> 'Phone') as median_reply
    from request where created_at >= (${from}::date::timestamp at time zone 'Africa/Cairo') and created_at < (${next}::date::timestamp at time zone 'Africa/Cairo')`;
  const [{ open }] = await sql`select count(*)::int as open from request where created_at < (${next}::date::timestamp at time zone 'Africa/Cairo')
    and (closed_at is null or closed_at >= (${next}::date::timestamp at time zone 'Africa/Cairo'))`;
  const channels = await sql`select channel, count(*)::int as n from request where created_at >= (${from}::date::timestamp at time zone 'Africa/Cairo') and created_at < (${next}::date::timestamp at time zone 'Africa/Cairo') group by channel order by n desc`;
  const reasons = await sql`select case when type in ('Exception', 'Recovery') then type else subject end as reason, count(*)::int as n from request
    where created_at >= (${from}::date::timestamp at time zone 'Africa/Cairo') and created_at < (${next}::date::timestamp at time zone 'Africa/Cairo') group by 1 order by n desc limit 8`;
  const hours = await sql`select (extract(hour from created_at at time zone 'Africa/Cairo')::int / 2) * 2 as from_hour, count(*)::int as n from request
    where created_at >= (${from}::date::timestamp at time zone 'Africa/Cairo') and created_at < (${next}::date::timestamp at time zone 'Africa/Cairo') group by 1 order by 1`;
  const trips = await sql`
    select t.id as trip_id, o.short_name as tour, t.start_date, t.end_date, t.status, s.booked, o.min_travellers, s.capacity, t.run_below_minimum,
           ${keptRevenue()} as revenue, ${tripCost()} as cost, exists (select 1 from trip_preparation p where p.trip_id = t.id and p.cost is not null) as costed
    from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id
    where (t.status <> 'Cancelled' or t.reason_code = 'Too few guests') and t.start_date <= ${plusDays(to, 7)} and t.end_date >= ${from} order by t.start_date, o.short_name`; // a departure cancelled for too few guests counts as a miss // this week and the next, so the minimum check is seen in time
  const [sc] = await sql`select round(avg(score), 2)::float as avg, count(*)::int as n from feedback where created_at >= (${from}::date::timestamp at time zone 'Africa/Cairo') and created_at < (${next}::date::timestamp at time zone 'Africa/Cairo')`;
  const [rv] = await sql`select count(*) filter (where replied_at is not null and replied_at <= posted_at + make_interval(hours => ${tg.review_hours}))::int as in_time,
           count(*) filter (where replied_at is not null or posted_at + make_interval(hours => ${tg.review_hours}) < now())::int as due
    from public_review where posted_at >= (${from}::date::timestamp at time zone 'Africa/Cairo') and posted_at < (${next}::date::timestamp at time zone 'Africa/Cairo')`;
  const perTour = await sql`
    select o.code, o.short_name as tour, (select round(avg(f.score), 1)::float from feedback f join booking b on b.id = f.booking_id join trip t on t.id = b.trip_id where t.tour_id = o.id) as score,
           (select count(*)::int from feedback f join booking b on b.id = f.booking_id join trip t on t.id = b.trip_id where t.tour_id = o.id) as scores,
           (select round(avg(rating), 1)::float from public_review v where v.tour_id = o.id) as rating, (select count(*)::int from public_review v where v.tour_id = o.id) as reviews
    from tour o where o.is_active and o.published_at is not null order by o.short_name`;
  const [pend] = await sql`select count(*) filter (where approval_status = 'Waiting')::int as approvals, (select count(*)::int from public_review where replied_at is null) as reviews from request`;
  const meets = (t) => t.status !== 'Cancelled' && t.booked >= t.min_travellers;
  const met = trips.filter(meets).length;
  const pct = (a, b) => b ? Math.round(100 * a / b) : null;
  const measures = [
    { key: 'reply', label: 'Median first reply', value: svc.median_reply === null ? null : Math.round(svc.median_reply), unit: 'min', target: tg.reply, better: 'low', detail: `${svc.contacts} contacts` },
    { key: 'online', label: 'Contacts with no phone call', value: pct(svc.online, svc.contacts), unit: '%', target: tg.online, better: 'high', detail: `${svc.online} of ${svc.contacts}` },
    { key: 'fill', label: 'Trips that meet their minimum', value: pct(met, trips.length), unit: '%', target: tg.fill, better: 'high', detail: `${met} of ${trips.length} trips` },
    { key: 'score', label: 'Average trip score', value: sc.avg, unit: 'of 5', target: tg.score, better: 'high', detail: `${sc.n} scores` },
    { key: 'reviews', label: 'Reviews answered in time', value: pct(rv.in_time, rv.due), unit: '%', target: tg.reviews, better: 'high', detail: `${rv.in_time} of ${rv.due}, within ${tg.review_hours} h` },
  ].map((m) => ({ ...m, on_target: m.value === null ? null : m.better === 'low' ? m.value <= m.target : m.value >= m.target }));
  const cover = await coverPlans(mondayOf(today));
  return { cover: { week: mondayOf(today), to: plusDays(mondayOf(today), 6), plans: cover }, week: { from, to, is_current: from === mondayOf(today) }, ready: { week: ready, to: plusDays(ready, 6), seen: !!seen && seen >= ready }, measures, trips: trips.map((t) => ({ ...t, profit: t.revenue - t.cost, meets_minimum: meets(t) })),
    per_tour: perTour, service: { contacts: svc.contacts, open, phone: svc.contacts - svc.online, median_reply: svc.median_reply === null ? null : Math.round(svc.median_reply), channels, reasons, hours }, waiting: pend };
});

// "Plan cover" (D-dashboard): the managing director plans extra cover this week for the busiest two hours.
// Customer care see the plan at the top of the service queue. It holds hours and an optional note, never figures.
const coverPlans = (week) => sql`select c.id, c.from_hour, c.from_hour + 2 as to_hour, c.note, c.created_at, s.full_name as created_by
  from cover_plan c left join staff s on s.id = c.created_by where c.week_from = ${week} order by c.from_hour`;
const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`;

route('POST', '/staff/summary/cover', async ({ headers, body }) => {
  const me = await staffFrom(headers, MD);
  const h = Number(body.from_hour);
  if (!Number.isInteger(h) || h < 0 || h > 22 || h % 2) bad('Choose a two-hour slot, such as 18:00 to 20:00');
  const note = String(body.note || '').trim();
  if (note.length > 400) bad('Keep the note under 400 characters');
  const week = mondayOf(cairoToday());
  const [row] = await sql`insert into cover_plan(week_from, from_hour, note, created_by) values (${week}, ${h}, ${note || null}, ${me.id})
    on conflict (week_from, from_hour) do nothing returning id`;
  if (!row) conflict(`Cover for ${hourLabel(h)} to ${hourLabel(h + 2)} is already planned this week`);
  return { status: 201, body: { plan: (await coverPlans(week)).find((c) => c.id === row.id), week, to: plusDays(week, 6) } };
});

route('DELETE', '/staff/summary/cover/:id', async ({ headers, params }) => {
  await staffFrom(headers, MD);
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound('No such plan');
  const [row] = await sql`delete from cover_plan where id = ${params.id} and week_from >= ${mondayOf(cairoToday())} returning id`;
  if (!row) notFound('No such plan this week');
  return { removed: true };
});

// Office staff: this week's planned cover, shown at the top of the service queue.
route('GET', '/staff/cover', async ({ headers }) => {
  await staffFrom(headers, OFFICE);
  const week = mondayOf(cairoToday());
  return { week, to: plusDays(week, 6), plans: await coverPlans(week) };
});

// ---------- Business dashboard: the managing director's home page ----------
// Which tours do well and which do not, how guests score them, and what the business keeps, for a date range,
// against the range of the same length just before it. A departure counts in the range it starts in.
const TOUR_TYPES = ['Safari', 'Health'];
const round2 = (n) => Math.round(n * 100) / 100;
const plusMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const lastOfMonth = (ym) => plusDays(plusMonth(ym) + '-01', -1);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const dashTrips = (from, to, type) => sql`
  select t.id as trip_id, t.tour_id, t.start_date, t.status, t.capacity, ${keptRevenue()} as revenue, ${tripCost()} as cost,
         -- Costs recorded: at least one preparation line with a cost. Without it profit is not known (audit N-05).
         exists (select 1 from trip_preparation p where p.trip_id = t.id and p.cost is not null) as costed,
         (select coalesce(sum(b.num_travellers), 0)::int from booking b where b.trip_id = t.id and b.status = 'Confirmed') as guests,
         (select count(*)::int from booking b where b.trip_id = t.id and b.status in ('Confirmed', 'Cancelled') and b.payment_status <> 'Unpaid') as bookings,
         (select count(*)::int from booking b where b.trip_id = t.id and b.status = 'Cancelled' and b.payment_status <> 'Unpaid') as cancelled,
         (select coalesce(sum(f.score), 0)::int from feedback f join booking b on b.id = f.booking_id where b.trip_id = t.id) as score_sum,
         (select count(*)::int from feedback f join booking b on b.id = f.booking_id where b.trip_id = t.id) as scores
  from trip t join tour o on o.id = t.tour_id
  where t.start_date >= ${from} and t.start_date <= ${to} ${type ? sql`and o.tour_type = ${type}` : sql``}
  order by t.start_date`;
// Totals for a set of departures. Guests and fill count departures that ran or will run (not cancelled);
// fill is the average of each departure's guests over its seats; bookings are paid bookings, kept or cancelled.
const dashTotals = (rows) => {
  const run = rows.filter((r) => r.status !== 'Cancelled');
  const sum = (k, rs = rows) => rs.reduce((n, r) => n + r[k], 0);
  const revenue = round2(sum('revenue')), cost = round2(sum('cost')), bookings = sum('bookings'), cancelled = sum('cancelled'), scores = sum('scores');
  // Profit is only known when every departure that ran has its costs recorded: 'all', 'some' or 'none' (null: nothing ran).
  const costed = run.filter((r) => r.costed).length;
  const costs = run.length ? (costed === run.length ? 'all' : costed ? 'some' : 'none') : null;
  return {
    revenue, cost, profit: round2(revenue - cost), margin: revenue && costs === 'all' ? Math.round(100 * (revenue - cost) / revenue) : null,
    costs, departures_costed: costed,
    departures: run.length, departures_cancelled: rows.length - run.length, guests: sum('guests', run), bookings, cancelled,
    fill: run.length ? Math.round(100 * run.reduce((n, r) => n + r.guests / r.capacity, 0) / run.length) : null,
    score: scores ? Math.round(10 * sum('score_sum') / scores) / 10 : null, scores,
    cancel_rate: bookings ? Math.round(100 * cancelled / bookings) : null,
  };
};

route('GET', '/staff/dashboard', async ({ headers, query }) => {
  const me = await staffFrom(headers, MD);
  const today = cairoToday();
  const to = query.to ? String(query.to) : today;
  const from = query.from ? String(query.from) : validDate(to) ? plusDays(to, -89) : '';
  if (!validDate(from) || !validDate(to)) bad('Enter real dates, such as 2026-12-31');
  if (to < from) bad('The end date cannot be before the start date');
  const days = daysBetween(from, to) + 1;
  if (days > 1096) bad('Choose a range of three years or less');
  const type = query.type ? String(query.type) : null;
  if (type && !TOUR_TYPES.includes(type)) bad('Choose Safari or Health');
  const prevFrom = plusDays(from, -days), prevTo = plusDays(from, -1);
  // The 12 calendar months up to the range's last month, for the small trend lines beside each key figure.
  const sparkFrom = (() => { const [y, m] = to.split('-').map(Number); return new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10); })();
  const all = await dashTrips(sparkFrom < prevFrom ? sparkFrom : prevFrom, to, type);
  const rows = all.filter((r) => r.start_date >= prevFrom);
  const cur = rows.filter((r) => r.start_date >= from), prev = rows.filter((r) => r.start_date < from);
  // Tours on sale now, and any other tour that had a departure in the range.
  const list = await sql`select o.id, o.code, o.short_name as tour, o.name, o.tour_type from tour o
    where ${type ? sql`o.tour_type = ${type} and` : sql``} ((o.is_active and o.published_at is not null and o.retired_at is null)
      or exists (select 1 from trip t where t.tour_id = o.id and t.start_date >= ${from} and t.start_date <= ${to}))
    order by o.short_name`;
  const tours = list.map(({ id, ...o }) => ({ ...o, ...dashTotals(cur.filter((r) => r.tour_id === id)) }));
  // Best and worst among the tours that had departures in the range; never the same tour in both. By profit only when
  // every one of them has its trip costs recorded; otherwise by revenue, and the answer says so (audit N-05).
  const withDeps = tours.filter((t) => t.departures + t.departures_cancelled > 0);
  const rankBy = withDeps.length && withDeps.every((t) => t.costs === 'all' || t.costs === null) && withDeps.some((t) => t.costs === 'all') ? 'profit' : 'revenue';
  const ranked = withDeps.sort((a, b) => b[rankBy] - a[rankBy] || a.tour.localeCompare(b.tour));
  const k = Math.min(3, Math.floor(ranked.length / 2));
  const weeks = [];
  for (let w = mondayOf(from); w <= to; w = plusDays(w, 7)) {
    const t = dashTotals(cur.filter((r) => mondayOf(r.start_date) === w));
    weeks.push({ week: w, revenue: t.revenue, cost: t.cost, profit: t.profit, costs: t.costs, guests: t.guests, departures: t.departures, departures_cancelled: t.departures_cancelled, fill: t.fill });
  }
  // Month by month (Hassan's monthly tracking): every calendar month the range touches, by the month a departure starts.
  const months = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = plusMonth(m)) {
    const t = dashTotals(cur.filter((r) => r.start_date.slice(0, 7) === m));
    months.push({ month: m, from: m + '-01' < from ? from : m + '-01', to: lastOfMonth(m) > to ? to : lastOfMonth(m), revenue: t.revenue, cost: t.cost, profit: t.profit, costs: t.costs,
      margin: t.margin, guests: t.guests, departures: t.departures, departures_cancelled: t.departures_cancelled, bookings: t.bookings, fill: t.fill, score: t.score, scores: t.scores });
  }
  const spark = [];
  for (let m = sparkFrom.slice(0, 7); m <= to.slice(0, 7); m = plusMonth(m)) {
    const t = dashTotals(all.filter((r) => r.start_date.slice(0, 7) === m && r.start_date >= sparkFrom && r.start_date <= to));
    spark.push({ month: m, revenue: t.revenue, guests: t.guests, fill: t.fill, score: t.score, departures: t.departures });
  }
  // "Needs you now" (not narrowed by the filters, so nothing waiting on him is hidden by a tour type or a range):
  // departures in the next 30 days still below their minimum, before or past their cut-off date (those to decide first),
  // approvals waiting and reviews to answer (the same counts as the side menu), and whether last week's summary is unread.
  const upTo = plusDays(today, 30);
  const risk = await sql`select m.trip_id, o.code, m.short_name as tour, o.tour_type, m.start_date, m.booked, m.min_travellers, m.check_date, m.state
    from minimum_check m join trip t on t.id = m.trip_id join tour o on o.id = t.tour_id
    where m.state in ('Below minimum: decide', 'Waiting for check date') and m.start_date > ${today} and m.start_date <= ${upTo}
    order by m.state <> 'Below minimum: decide', m.start_date, m.short_name`;
  const [need] = await sql`select (select count(*)::int from request where approval_status = 'Waiting') as approvals,
    (select count(*)::int from public_review where replied_at is null) as reviews,
    (select summary_seen_week is null or summary_seen_week < summary_ready_week() from staff where id = ${me.id}) as week_unread`;
  return {
    range: { from, to, days, today }, previous: { from: prevFrom, to: prevTo }, type,
    kpis: { current: dashTotals(cur), previous: dashTotals(prev) },
    tours, series: weeks, months, spark,
    ranking: { by: rankBy, best: ranked.slice(0, k).map((t) => t.code), worst: ranked.slice(ranked.length - k).reverse().map((t) => t.code) },
    at_risk: { to: upTo, trips: risk.map((r) => ({ ...r, short_by: r.min_travellers - r.booked, decide_now: r.state === 'Below minimum: decide' })) },
    needs: { approvals: need.approvals, reviews: need.reviews, week_unread: need.week_unread },
  };
});

// The requests behind a figure on the weekly summary (#/queue?week=...): read only.
// f: contacts (made that week), open (still open at the week's end), reply (first replies that week, slowest first), phone (phone calls that week);
// reason or channel narrow the week's contacts like the summary's lists.
route('GET', '/staff/requests', async ({ headers, query }) => {
  await staffFrom(headers, OFFICE);
  if (!validDate(query.week)) bad('Choose a week');
  const from = mondayOf(query.week), next = plusDays(from, 7);
  const start = sql`(${from}::date::timestamp at time zone 'Africa/Cairo')`, end = sql`(${next}::date::timestamp at time zone 'Africa/Cairo')`;
  const inWeek = sql`r.created_at >= ${start} and r.created_at < ${end}`;
  const f = String(query.f || 'contacts');
  let where;
  if (query.reason) where = sql`where ${inWeek} and (case when r.type in ('Exception', 'Recovery') then r.type else r.subject end) = ${String(query.reason)}`;
  else if (query.channel) where = sql`where ${inWeek} and r.channel = ${String(query.channel)}`;
  else if (f === 'open') where = sql`where r.created_at < ${end} and (r.closed_at is null or r.closed_at >= ${end})`;
  else if (f === 'reply') where = sql`where ${inWeek} and r.first_response_at is not null and r.channel <> 'Phone'`;
  else if (f === 'phone') where = sql`where ${inWeek} and r.channel = 'Phone'`;
  else if (f === 'contacts') where = sql`where ${inWeek}`;
  else bad('Choose what to show');
  const rows = (await queueRows(where)).map((r) => ({ ...r, reply_minutes: r.first_response_at ? Math.round((new Date(r.first_response_at) - new Date(r.created_at)) / 60000) : null }));
  if (f === 'reply' && !query.reason && !query.channel) rows.sort((a, b) => b.reply_minutes - a.reply_minutes);
  return { week: { from, to: plusDays(from, 6) }, requests: rows };
});

// ---------- Entry point ----------


// ---------- Guide app (process 5, Run Trips) ----------
// The guide signs in with the same staff login. Today's trip: milestones, guests, requests during the trip, problems for the office.

const GUIDE = ['Guide'];
// One trip of the guide's, with the day it is on (tripWhere narrows it down).
const guideTripRows = (guideId, where, lim = 30) => sql`
    select t.id as trip_id, o.short_name as tour, o.name as tour_name, o.tour_type, o.pickup_time, t.start_date, t.end_date, t.status,
           ((now() at time zone 'Africa/Cairo')::date - t.start_date + 1)::int as day_number, (t.end_date - t.start_date + 1)::int as days,
           t.start_date <= (now() at time zone 'Africa/Cairo')::date and t.end_date >= (now() at time zone 'Africa/Cairo')::date as running,
           s.booked
    from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id
    where t.guide_id = ${guideId} and t.status <> 'Cancelled' ${where} order by t.start_date limit ${lim}`;
const guideTrip = async (guideId) => {
  await sql`select tick_trips()`;
  let [t] = await guideTripRows(guideId, sql`and t.start_date <= (now() at time zone 'Africa/Cairo')::date and t.end_date >= (now() at time zone 'Africa/Cairo')::date`, 1);
  if (!t) [t] = await guideTripRows(guideId, sql`and t.start_date > (now() at time zone 'Africa/Cairo')::date`, 1);
  return t || null;
};
// Guests (pick-up order), transport and the plan of one trip: the same for Today and for a trip later on.
const guideTripDetails = async (tripId) => {
  const guests = await sql`
    select b.reference, b.num_travellers, x.full_name as lead, x.phone, b.whatsapp, b.pickup_location, b.guest_notes,
           coalesce(json_agg(bt.full_name order by bt.is_lead desc, bt.full_name), '[]') as travellers,
           exists (select 1 from health_question h where h.booking_id = b.id or (h.tourist_id = b.tourist_id and h.asked_at > b.created_at - interval '60 days')) as health_note
    from booking b join tourist x on x.id = b.tourist_id left join booking_traveller bt on bt.booking_id = b.id
    where b.trip_id = ${tripId} and b.status = 'Confirmed' group by b.id, x.id order by b.pickup_location nulls last, x.full_name`;
  // Transport from the preparation checklist, once a supplier is chosen (supplier and booking reference). Jeep numbers are not recorded, so none are shown.
  const transport = await sql`select p.description, p.booking_reference, p.status, sp.name as supplier, sp.phone as supplier_phone
    from trip_preparation p left join supplier sp on sp.id = p.supplier_id where p.trip_id = ${tripId} and p.item_type = 'Transport' and p.supplier_id is not null order by sp.name`;
  const stops = await tripStops(tripId);
  return { guests, transport, stops, done: stops.filter((x) => x.done_at).length };
};

const guideRequests = (guideId, tripId) => sql`
  select r.reference, r.subject, r.type, r.priority, r.status, r.waiting_on, r.contact_name, r.created_at, r.last_update_at, r.first_response_at, b.reference as booking, b.pickup_location,
         (select u.body from request_update u where u.request_id = r.id and not u.internal and not u.automatic order by u.created_at desc limit 1) as last_message,
         coalesce((select u.from_guest from request_update u where u.request_id = r.id and not u.internal and not u.automatic order by u.created_at desc limit 1), true) as last_from_guest,
         greatest(0, extract(epoch from (r.last_update_at + make_interval(mins => setting_value('escalate_minutes')::int) - now())) / 60)::int as minutes_left,
         lw.last_by, ${TURN()} as turn, r.last_update_at + make_interval(mins => setting_value('escalate_minutes')::int) as takes_over_at
  from request r left join booking b on b.id = r.booking_id left join lateral (${LAST_BY()}) lw on true
  where r.assigned_staff_id = ${guideId} and r.trip_id = ${tripId} and r.status <> 'Closed'
  order by r.waiting_on = 'Guest', r.priority = 'Urgent' desc, r.priority = 'High' desc, r.last_update_at`;

route('GET', '/guide/today', async ({ headers }) => {
  const me = await staffFrom(headers, GUIDE);
  await sql`select escalate_requests()`;
  const t = await guideTrip(me.id);
  // Trips of mine the office cancelled that would have run today or later.
  const cancelled = await sql`select t.id as trip_id, o.name as tour_name, t.start_date, t.end_date, t.cancel_reason
    from trip t join tour o on o.id = t.tour_id where t.guide_id = ${me.id} and t.status = 'Cancelled' and t.end_date >= (now() at time zone 'Africa/Cairo')::date
    order by t.start_date limit 3`;
  // Every trip of mine from today on, soonest first, so the guide can prepare ahead (G-02).
  const upcoming = await guideTripRows(me.id, sql`and t.end_date >= (now() at time zone 'Africa/Cairo')::date`);
  if (!t) return { trip: null, guide: me.full_name, cancelled, upcoming };
  const d = await guideTripDetails(t.trip_id);
  const problems = await sql`select id, description, reported_at, resolved_at, resolution from trip_problem where trip_id = ${t.trip_id} order by reported_at desc limit 10`;
  const requests = t.running ? await guideRequests(me.id, t.trip_id) : [];
  const [{ value: escalate }] = await sql`select setting_value('escalate_minutes')::int as value`;
  return { trip: t, guide: me.full_name, cancelled, upcoming, ...d, requests, problems, escalate_minutes: escalate };
});

// One of my trips, read-only: the plan, guests and transport, to prepare before it starts.
route('GET', '/guide/trips/:id', async ({ headers, params }) => {
  const me = await staffFrom(headers, GUIDE);
  if (!/^[0-9a-f-]{36}$/i.test(String(params.id))) notFound('No such trip of yours');
  const [t] = await guideTripRows(me.id, sql`and t.id = ${String(params.id)}`, 1);
  if (!t) notFound('No such trip of yours');
  return { trip: t, ...(await guideTripDetails(t.trip_id)) };
});

route('POST', '/guide/milestones', async ({ headers, body }) => {
  const me = await staffFrom(headers, GUIDE);
  if (!body.trip_id || !body.stop_id) bad('Say which stop');
  const note = String(body.note || '').trim().slice(0, 300);
  // Stops are ticked in the order of the plan and never ahead of their day; only the last tick can be taken back.
  const done = body.done !== false;
  const [trip] = await sql`select ((now() at time zone 'Africa/Cairo')::date - start_date + 1)::int as day_number from trip where id = ${body.trip_id} and guide_id = ${me.id}`;
  if (trip) {
    const all = await tripStops(body.trip_id); const i = all.findIndex((x) => x.id === body.stop_id);
    if (i >= 0) {
      const st = all[i];
      if (done && !st.done_at) {
        const before = all.slice(0, i).find((x) => !x.done_at);
        if (before) conflict(`Tick "${before.title}" first. Stops are ticked in the order of the plan.`);
        if (st.planned_day && st.planned_day > trip.day_number) conflict(`"${st.title}" is on day ${st.planned_day}. Tick it on that day.`);
      }
      if (!done && st.done_at) {
        const after = all.slice(i + 1).find((x) => x.done_at);
        if (after) conflict(`Untick "${after.title}" first. Only the last ticked stop can be taken back.`);
      }
    }
  }
  const [t] = await sql`select * from mark_milestone(${body.trip_id}, ${body.stop_id}, ${me.id}, ${done}, ${note})`;
  const stops = await tripStops(body.trip_id);
  return { trip_status: t.status, stops, done: stops.filter((x) => x.done_at).length };
});

route('POST', '/guide/problems', async ({ headers, body }) => {
  const me = await staffFrom(headers, GUIDE);
  const what = text(body.description, 5, 1000, 'what happened');
  const [t] = await sql`select id, status from trip where id = ${body.trip_id} and guide_id = ${me.id}`;
  if (!t) notFound('No such trip of yours');
  if (t.status === 'Cancelled') conflict('This trip is cancelled');
  const [p] = await sql`insert into trip_problem(trip_id, reported_by, description) values (${t.id}, ${me.id}, ${what}) returning id, reported_at`;
  return { status: 201, body: { problem: p } };
});

const guideRequest = async (me, ref) => {
  const [r] = await sql`select r.id, r.reference, r.subject, r.type, r.priority, r.status, r.waiting_on, r.contact_name, r.created_at, r.first_response_at, b.reference as booking, b.pickup_location, x.phone, b.whatsapp, b.num_travellers, r.channel, r.last_update_at,
    coalesce((select u.from_guest from request_update u where u.request_id = r.id and not u.internal and not u.automatic order by u.created_at desc limit 1), true) as last_from_guest,
    greatest(0, extract(epoch from (r.last_update_at + make_interval(mins => setting_value('escalate_minutes')::int) - now())) / 60)::int as minutes_left,
    lw.last_by, ${TURN()} as turn, r.last_update_at + make_interval(mins => setting_value('escalate_minutes')::int) as takes_over_at
    from request r left join booking b on b.id = r.booking_id left join tourist x on x.id = b.tourist_id left join lateral (${LAST_BY()}) lw on true where r.reference = ${ref.toUpperCase()} and r.assigned_staff_id = ${me.id}`;
  if (!r) notFound('This request is not with you');
  r.updates = await sql`select u.from_guest, u.automatic, u.body, u.created_at, s.full_name as staff from request_update u left join staff s on s.id = u.staff_id where u.request_id = ${r.id} and not u.internal order by u.created_at`;
  const { id, ...out } = r; return { id, view: out };
};

route('GET', '/guide/requests/:ref', async ({ headers, params }) => {
  const me = await staffFrom(headers, GUIDE);
  return { request: (await guideRequest(me, params.ref)).view };
});

// The guide replies and says whether it is solved (the guest confirms), stays open with the guide (the 15-minute
// rule runs again from this reply), or passes it to the office (BR7).
route('POST', '/guide/requests/:ref/reply', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, GUIDE);
  const { id } = await guideRequest(me, params.ref);
  if (body.outcome !== undefined && !['solved', 'open', 'office'].includes(body.outcome)) bad('Say whether it is solved, stays open or goes to the office');
  const office = body.outcome === 'office', keep = body.outcome === 'open';
  const message = office ? String(body.message || '').trim().slice(0, 4000) : text(body.message, 2, 4000, 'your reply');
  await sql.begin(async (tx) => {
    if (message) await tx`insert into request_update(request_id, staff_id, from_guest, body) values (${id}, ${me.id}, false, ${message})`;
    if (office) {
      await tx`insert into request_update(request_id, staff_id, from_guest, internal, body) values (${id}, ${me.id}, false, true, ${'Passed to the office by ' + me.full_name + (body.note ? ': ' + String(body.note).trim().slice(0, 400) : '.')})`;
      await tx`update request set assigned_staff_id = null, waiting_on = 'Staff', status = case when first_response_at is null then 'Open' else 'In Progress' end,
        first_response_at = case when ${!!message} then coalesce(first_response_at, now()) else first_response_at end where id = ${id}`;
    } else {
      await tx`update request set first_response_at = coalesce(first_response_at, now()), waiting_on = ${keep ? 'Staff' : 'Guest'}, status = case when status in ('Open','Escalated') then 'In Progress' else status end where id = ${id}`;
    }
  });
  return office ? { passed: true } : { request: (await guideRequest(me, params.ref)).view };
});


// ---------- Administer (process 8): staff and roles, guides, suppliers, message templates ----------
// Managing director only. Rules and targets are PUT /staff/settings/:name above.

const validMail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const ROLES = ['Managing Director', 'Customer Care', 'Guide', 'Health Team', 'Reviewer'];
const newPassword = () => randomBytes(9).toString('base64url').replace(/[-_]/g, 'x').slice(0, 12);
const staffRow = (id) => sql`select s.id, s.full_name, s.email, s.phone, s.role, s.health_access, s.languages, s.is_active, s.password_hash is not null as has_password, s.created_at
  from staff s where s.id = ${id}`;

route('GET', '/staff/admin/staff', async ({ headers }) => {
  await staffFrom(headers, MD);
  const staff = await sql`select s.id, s.full_name, s.email, s.phone, s.role, s.health_access, s.languages, s.is_active, s.password_hash is not null as has_password
    from staff s order by s.is_active desc, s.role, s.full_name`;
  return { staff, roles: ROLES.filter((r) => r !== 'Reviewer') }; // the Reviewer role opens nothing now, so it is not offered
});

const staffInput = (body) => {
  const o = { full_name: text(body.full_name, 2, 80, 'the full name'), phone: String(body.phone || '').trim().slice(0, 40) || null, languages: String(body.languages || '').trim().slice(0, 120) || null };
  if (!ROLES.includes(body.role)) bad('Choose a role');
  o.role = body.role; o.health_access = body.health_access === true;
  return o;
};

// Adding someone: a first password is made here and shown once to the managing director, who passes it on privately.
route('POST', '/staff/admin/staff', async ({ headers, body }) => {
  await staffFrom(headers, MD);
  const o = staffInput(body); const mail = email(body.email);
  if (o.role === 'Reviewer') bad('Choose a role');
  if (o.health_access && body.health_confirmed !== true) return { status: 409, body: { error: 'Confirm that they are on the trained health team', confirm: 'health' } };
  if ((await sql`select 1 from staff where email = ${mail}`).length) conflict('Someone with that email is already on the list');
  const pw = newPassword();
  const [row] = await sql.begin(async (tx) => {
    const [r] = await tx`insert into staff(full_name, email, phone, role, health_access, languages) values (${o.full_name}, ${mail}, ${o.phone}, ${o.role}, ${o.health_access}, ${o.languages}) returning id`;
    await tx`select set_staff_password(${mail}, ${pw})`;
    return tx`select s.id, s.full_name, s.email, s.phone, s.role, s.health_access, s.languages, s.is_active, true as has_password from staff s where s.id = ${r.id}`;
  });
  return { status: 201, body: { staff: row, password: pw } };
});

route('PUT', '/staff/admin/staff/:id', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const [cur] = await staffRow(params.id); if (!cur) notFound('No such staff member');
  const o = staffInput({ ...cur, ...body });
  if (o.role === 'Reviewer' && cur.role !== 'Reviewer') bad('Choose a role');
  const active = body.is_active === undefined ? cur.is_active : body.is_active === true;
  if (cur.id === me.id && (o.role !== 'Managing Director' || !active)) conflict('You cannot remove your own managing director access');
  if (o.health_access && !cur.health_access && body.health_confirmed !== true) return { status: 409, body: { error: 'Confirm that they are on the trained health team', confirm: 'health' } };
  if (o.role === 'Guide') o.health_access = false;
  try {
    await sql`update staff set full_name = ${o.full_name}, phone = ${o.phone}, role = ${o.role}, health_access = ${o.health_access}, languages = ${o.languages}, is_active = ${active} where id = ${cur.id}`;
  } catch (e) { if (e.code === 'P0001') bad(e.message); throw e; }
  return { staff: (await staffRow(cur.id))[0] };
});

route('POST', '/staff/admin/staff/:id/password', async ({ headers, params }) => {
  await staffFrom(headers, MD);
  const [cur] = await staffRow(params.id); if (!cur) notFound('No such staff member');
  const pw = newPassword();
  await sql`select set_staff_password(${cur.email}, ${pw})`;
  await sql`delete from staff_session where staff_id = ${cur.id}`;
  return { password: pw };
});

// Guides: destinations they know and days they cannot work. Tour management reads both when a guide is assigned.
const guideRows = () => sql`
  select s.id, s.full_name, s.email, s.phone, s.languages, s.is_active,
         coalesce((select json_agg(gd.destination_id) from guide_destination gd where gd.staff_id = s.id), '[]') as destination_ids,
         coalesce((select json_agg(json_build_object('id', d.id, 'from_date', d.from_date, 'to_date', d.to_date, 'note', d.note) order by d.from_date) from guide_day_off d where d.staff_id = s.id and d.to_date >= current_date), '[]') as days_off,
         (select count(*)::int from trip t where t.guide_id = s.id and t.status <> 'Cancelled' and t.end_date >= current_date) as upcoming_trips
  from staff s where s.role = 'Guide' order by s.is_active desc, s.full_name`;

route('GET', '/staff/admin/guides', async ({ headers }) => {
  await staffFrom(headers, MD);
  return { guides: await guideRows(), destinations: await sql`select id, name from destination order by name` };
});

route('PUT', '/staff/admin/guides/:id', async ({ headers, params, body }) => {
  await staffFrom(headers, MD);
  const [g] = await sql`select id from staff where id = ${params.id} and role = 'Guide'`; if (!g) notFound('No such guide');
  const ids = Array.isArray(body.destination_ids) ? body.destination_ids.map(String) : null; if (!ids) bad('Send the destinations');
  const known = await sql`select id from destination where id = any(${ids}::uuid[])`;
  if (known.length !== ids.length) bad('Pick destinations from the list');
  await sql.begin(async (tx) => {
    await tx`delete from guide_destination where staff_id = ${g.id}`;
    for (const d of ids) await tx`insert into guide_destination(staff_id, destination_id) values (${g.id}, ${d})`;
    if (body.languages !== undefined) await tx`update staff set languages = ${String(body.languages || '').trim().slice(0, 120) || null} where id = ${g.id}`;
  });
  return { guide: (await guideRows()).find((x) => x.id === g.id) };
});

route('POST', '/staff/admin/guides/:id/days-off', async ({ headers, params, body }) => {
  await staffFrom(headers, MD);
  const [g] = await sql`select id from staff where id = ${params.id} and role = 'Guide'`; if (!g) notFound('No such guide');
  const from = String(body.from_date || ''), to = String(body.to_date || from);
  if (!validDate(from) || !validDate(to)) bad('Pick the dates');
  if (to < from) bad('The last day cannot be before the first');
  const note = String(body.note || '').trim().slice(0, 120) || null;
  try { await sql`insert into guide_day_off(staff_id, from_date, to_date, note) values (${g.id}, ${from}, ${to}, ${note})`; }
  catch (e) { if (e.code === 'P0001') conflict(e.message); throw e; }
  return { status: 201, body: { guide: (await guideRows()).find((x) => x.id === g.id) } };
});

route('DELETE', '/staff/admin/guides/:id/days-off/:doid', async ({ headers, params }) => {
  await staffFrom(headers, MD);
  const r = await sql`delete from guide_day_off where id = ${params.doid} and staff_id = ${params.id} returning id`;
  if (!r.length) notFound('No such day off');
  return { guide: (await guideRows()).find((x) => x.id === params.id) };
});

// Suppliers: recorded once, used in every trip's preparation checklist.
const supplierRows = () => sql`select sp.id, sp.name, sp.supplier_type, sp.destination_id, d.name as destination, sp.phone, sp.email, sp.is_active,
  (select count(*)::int from trip_preparation p where p.supplier_id = sp.id) as used_in
  from supplier sp left join destination d on d.id = sp.destination_id order by sp.is_active desc, sp.supplier_type, sp.name`;
const supplierInput = async (body) => {
  const o = { name: text(body.name, 2, 80, 'the supplier\'s name'), phone: String(body.phone || '').trim().slice(0, 40) || null, email: String(body.email || '').trim().toLowerCase().slice(0, 120) || null };
  if (!ITEM_TYPES.includes(body.supplier_type)) bad(`What they supply must be one of: ${ITEM_TYPES.join(', ')}`);
  o.supplier_type = body.supplier_type;
  o.destination_id = body.destination_id ? String(body.destination_id) : null;
  if (o.destination_id && !(await sql`select 1 from destination where id = ${o.destination_id}`).length) bad('Pick a destination from the list');
  if (o.email && !validMail(o.email)) bad('Enter an email address like name@example.com');
  return o;
};

route('GET', '/staff/admin/suppliers', async ({ headers }) => {
  await staffFrom(headers, MD);
  return { suppliers: await supplierRows(), types: ITEM_TYPES, destinations: await sql`select id, name from destination order by name` };
});

route('POST', '/staff/admin/suppliers', async ({ headers, body }) => {
  await staffFrom(headers, MD);
  const o = await supplierInput(body);
  const [r] = await sql`insert into supplier(name, supplier_type, destination_id, phone, email) values (${o.name}, ${o.supplier_type}, ${o.destination_id}, ${o.phone}, ${o.email}) returning id`;
  return { status: 201, body: { supplier: (await supplierRows()).find((x) => x.id === r.id) } };
});

route('PUT', '/staff/admin/suppliers/:id', async ({ headers, params, body }) => {
  await staffFrom(headers, MD);
  const [cur] = await sql`select * from supplier where id = ${params.id}`; if (!cur) notFound('No such supplier');
  const o = await supplierInput({ ...cur, ...body });
  const active = body.is_active === undefined ? cur.is_active : body.is_active === true;
  await sql`update supplier set name = ${o.name}, supplier_type = ${o.supplier_type}, destination_id = ${o.destination_id}, phone = ${o.phone}, email = ${o.email}, is_active = ${active} where id = ${cur.id}`;
  return { supplier: (await supplierRows()).find((x) => x.id === cur.id) };
});

// Message templates: the words in braces are filled in per guest and must stay.
route('GET', '/staff/admin/templates', async ({ headers }) => {
  await staffFrom(headers, MD);
  return { templates: await sql`select m.code, m.name, m.audience, m.body, m.required_fields, m.updated_at, s.full_name as updated_by from message_template m left join staff s on s.id = m.updated_by order by m.audience, m.name` };
});

route('PUT', '/staff/admin/templates/:code', async ({ headers, params, body }) => {
  const me = await staffFrom(headers, MD);
  const [cur] = await sql`select code, required_fields from message_template where code = ${params.code}`; if (!cur) notFound('No such template');
  const name = text(body.name, 2, 80, 'the template name'), txt = text(body.body, 10, 1000, 'the message');
  const missing = cur.required_fields.filter((f) => !txt.includes('{' + f + '}'));
  if (missing.length) bad(`The message must keep ${missing.map((f) => '{' + f + '}').join(', ')}`);
  const [row] = await sql`update message_template set name = ${name}, body = ${txt}, updated_by = ${me.id}, updated_at = now() where code = ${cur.code} returning code, name, audience, body, required_fields, updated_at`;
  return { template: row };
});

export async function handle({ method, path, query = {}, body = {}, headers = {} }) {
  const p = ('/' + String(path || '').replace(/^\/+|\/+$/g, '')).replace(/^\/api(?=\/|$)/, '') || '/';
  for (const r of routes) {
    const m = p.match(r.re); if (!m || r.method !== method) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try {
      const out = await r.fn({ params, query, headers, body: body || {} });
      return out && out.status ? out : { status: 200, body: out };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message, ...(e.field ? { field: e.field } : {}) } };
      // Rule errors raised by the database functions
      if (e.code === 'P0001' || e.code === '22023') return { status: 409, body: { error: e.message } };
      if (e.code === 'P0002') return { status: 404, body: { error: e.message } };
      if (e.code === '22P02') return { status: 400, body: { error: 'Invalid id' } };
      if (e.code === '22008' || e.code === '22007') return { status: 400, body: { error: 'That date does not exist' } };
      if (e.code === '22003') return { status: 400, body: { error: 'That number is too large' } };
      if (e.code === '23503') return { status: 400, body: { error: 'That refers to something that no longer exists' } };
      if (e.code === '23505') return { status: 409, body: { error: 'That already exists' } };
      console.error(e);
      return { status: 500, body: { error: 'Something went wrong' } };
    }
  }
  if (p === '/' || p === '') return { status: 200, body: { name: 'AUC Tours API', docs: '/swagger/' } };
  return { status: 404, body: { error: 'No such endpoint' } };
}
