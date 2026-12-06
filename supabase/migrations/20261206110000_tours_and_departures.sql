-- Step 25: Tour design and Tour management for the managing director (finish list items 10, 18, 19).
-- Paste into the Supabase SQL Editor and Run. Safe to run twice.

-- ---------- Item 10 (Map 1 steps 4-5, E1.5): retire a tour ----------
-- A retired tour leaves Explore for good and gets no new departures or bookings. Trips already booked still run.
-- Restoring it brings it back as a draft, to be checked and published again.
alter table tour add column if not exists retired_at timestamptz;
alter table tour add column if not exists retired_by uuid references staff(id);

create or replace function booking_not_retired() returns trigger language plpgsql as $$
begin
  if new.status = 'Held' and exists (select 1 from trip t join tour o on o.id = t.tour_id where t.id = new.trip_id and o.retired_at is not null) then
    raise exception 'This tour is no longer sold' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists booking_not_retired on booking;
create trigger booking_not_retired before insert on booking for each row execute function booking_not_retired();

create or replace function trip_not_retired() returns trigger language plpgsql as $$
begin
  if exists (select 1 from tour where id = new.tour_id and retired_at is not null) then
    raise exception 'This tour is retired, so it gets no new departures' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trip_not_retired on trip;
create trigger trip_not_retired before insert on trip for each row execute function trip_not_retired();

-- Returns how many booked travellers keep their trips.
create or replace function retire_tour(p_code text, p_staff uuid) returns int language plpgsql as $$
declare o tour; n int;
begin
  select * into o from tour where code = p_code and is_active for update;
  if o.id is null then raise exception 'No such tour' using errcode = 'P0002'; end if;
  if o.retired_at is not null then raise exception 'This tour is already retired'; end if;
  update tour set retired_at = now(), retired_by = p_staff, published_at = null where id = o.id;
  select coalesce(sum(b.num_travellers), 0)::int into n from booking b join trip t on t.id = b.trip_id
    where t.tour_id = o.id and b.status = 'Confirmed' and t.status <> 'Cancelled' and t.end_date >= current_date;
  return n;
end $$;

create or replace function restore_tour(p_code text) returns void language plpgsql as $$
begin
  update tour set retired_at = null, retired_by = null where code = p_code and is_active and retired_at is not null;
  if not found then raise exception 'This tour is not retired'; end if;
end $$;

-- ---------- Item 19: "at risk" notice, choices on cancelling, moving a whole departure ----------
alter table trip add column if not exists risk_note text check (risk_note is null or length(risk_note) <= 400);
alter table trip add column if not exists risk_at timestamptz;
alter table trip add column if not exists risk_by uuid references staff(id);
-- What guests of a cancelled departure are offered besides the full refund: any date, the next date with seats, or no date.
alter table trip add column if not exists offer_dates text not null default 'any' check (offer_dates in ('any', 'next', 'none'));
-- A departure the managing director moved to another date points at it.
alter table trip add column if not exists moved_to_trip_id uuid references trip(id);

insert into message_template(code, name, audience, body, required_fields)
  select 'risk', 'Your trip may change', 'Guest', 'Hi {name}, an update about {tour} on {date}: {message}', array['name','tour','date','message']::text[]
  where not exists (select 1 from message_template where code = 'risk');
insert into message_template(code, name, audience, body, required_fields)
  select 'cancr', 'Trip cancelled by AUC Tours, refund', 'Guest', 'Hi {name}, we have had to cancel {tour} on {date} because {reason}. You get a full refund: choose it in My trip, or we refund you in full automatically on {deadline}.', array['name','tour','date','reason','deadline']::text[]
  where not exists (select 1 from message_template where code = 'cancr');
insert into message_template(code, name, audience, body, required_fields)
  select 'tmove', 'Your trip has a new date', 'Guest', 'Hi {name}, we have had to move {tour} to {date} because {why}. Your booking is now {ref}, at the same price, with nothing more to pay. See the details in My trip.', array['name','tour','date','ref','why']::text[]
  where not exists (select 1 from message_template where code = 'tmove');

-- The "at risk" notice can be posted more than once, like an itinerary change; every other message goes once per booking.
drop index if exists guest_message_once;
create unique index if not exists guest_message_once on guest_message(booking_id, template_code) where template_code not in ('itin', 'risk');
create or replace function add_guest_message(p_booking uuid, p_code text) returns void
language sql as $$
  insert into guest_message(booking_id, template_code, subject, body)
  select p_booking, m.code, m.name, render_message(p_booking, p_code)
  from message_template m where m.code = p_code
  on conflict (booking_id, template_code) where template_code not in ('itin', 'risk') do nothing
$$;

-- Tell every booked guest the departure may change (for example a weather watch). Returns how many bookings were told.
create or replace function post_risk_notice(p_trip uuid, p_text text, p_staff uuid) returns int language plpgsql as $$
declare t trip; n int;
begin
  select * into t from trip where id = p_trip for update;
  if t.id is null then raise exception 'No such departure' using errcode = 'P0002'; end if;
  if t.status not in ('Open', 'Confirmed', 'Running') or t.end_date < current_date then raise exception 'This departure is closed'; end if;
  update trip set risk_note = p_text, risk_at = now(), risk_by = p_staff where id = p_trip;
  insert into guest_message(booking_id, template_code, subject, body)
    select b.id, m.code, m.name, replace(render_message(b.id, 'risk'), '{message}', p_text)
    from booking b join message_template m on m.code = 'risk'
    where b.trip_id = p_trip and b.status = 'Confirmed';
  get diagnostics n = row_count;
  return n;
end $$;

-- Cancel a departure with the managing director's choices: the deadline for guests to choose and the dates offered.
-- A full refund is always offered. Whoever has not chosen by the deadline is refunded in full automatically.
create or replace function cancel_trip(p_trip uuid, p_code text, p_reason text, p_staff uuid, p_deadline timestamptz, p_offer text) returns trip language plpgsql as $$
declare t trip; dl timestamptz; latest timestamptz;
begin
  if p_offer is null or p_offer not in ('any', 'next', 'none') then raise exception 'Choose what guests are offered'; end if;
  select * into t from trip where id = p_trip for update;
  if t.id is null then raise exception 'No such departure' using errcode = 'P0002'; end if;
  if t.status = 'Cancelled' then raise exception 'This departure is already cancelled'; end if;
  if t.end_date < current_date then raise exception 'This trip has already run'; end if;
  -- Default: 20:00 Cairo the day before departure, or six hours from now if that is later.
  dl := greatest(((t.start_date - 1)::timestamp + time '20:00') at time zone 'Africa/Cairo', now() + interval '6 hours');
  if p_deadline is not null then
    latest := greatest(((t.start_date + 1)::timestamp at time zone 'Africa/Cairo'), dl);
    if p_deadline < now() + interval '1 hour' then raise exception 'Give guests at least an hour to choose'; end if;
    if p_deadline > latest then raise exception 'The deadline cannot be later than the end of the departure day'; end if;
    dl := p_deadline;
  end if;
  update trip set status = 'Cancelled', reason_code = p_code, cancel_reason = p_reason, cancelled_at = now(), cancelled_by = p_staff,
                  choice_deadline = dl, offer_dates = p_offer
    where id = p_trip returning * into t;
  perform add_guest_message(b.id, case when p_offer = 'none' then 'cancr' else 'canc' end) from booking b where b.trip_id = p_trip and b.status = 'Confirmed';
  -- Seats still held by unpaid guests are released.
  update booking set status = 'Cancelled', cancelled_at = now() where trip_id = p_trip and status = 'Held';
  return t;
end $$;

-- Earlier callers keep the old behaviour: default deadline, any date or a full refund.
create or replace function cancel_trip(p_trip uuid, p_code text, p_reason text, p_staff uuid) returns trip language sql as $$
  select * from cancel_trip(p_trip, p_code, p_reason, p_staff, null::timestamptz, 'any')
$$;

-- Whether a guest of a cancelled departure was offered this date.
create or replace function move_offered(p_booking uuid, p_new_trip uuid) returns boolean language sql stable as $$
  select case t.offer_dates when 'any' then true when 'none' then false
    else p_new_trip = (select t2.id from trip t2 join trip_seats s on s.trip_id = t2.id
                       where t2.tour_id = t.tour_id and t2.id <> t.id and t2.status in ('Open', 'Confirmed') and t2.start_date > current_date
                         and s.seats_left >= b.num_travellers order by t2.start_date limit 1) end
  from booking b join trip t on t.id = b.trip_id where b.id = p_booking
$$;

-- The same booking on another departure: same people, money and terms. The old booking is marked Moved.
create or replace function copy_booking_to(p_booking uuid, p_new_trip uuid) returns booking language plpgsql as $$
declare b booking; nb booking;
begin
  select * into b from booking where id = p_booking for update;
  insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location, guest_notes,
                      terms_full_refund_days, terms_partial_refund_hours, terms_partial_refund_percent)
    values (b.tourist_id, p_new_trip, b.num_travellers, b.total_amount, 'Confirmed', b.payment_status, b.payment_reference, b.pickup_location, b.guest_notes,
            b.terms_full_refund_days, b.terms_partial_refund_hours, b.terms_partial_refund_percent)
    returning * into nb;
  insert into booking_traveller(booking_id, full_name, is_lead) select nb.id, full_name, is_lead from booking_traveller where booking_id = b.id;
  update booking set status = 'Moved', moved_to_booking_id = nb.id where id = b.id;
  return nb;
end $$;

-- A guest on a cancelled departure moves to another date of the same tour, if that date was offered.
create or replace function move_booking(p_ref text, p_email text, p_new_trip uuid) returns booking language plpgsql as $$
declare b booking; nb booking; t trip; nt trip;
begin
  select bk.* into b from booking bk join tourist x on x.id = bk.tourist_id where bk.reference = upper(p_ref) and x.email = lower(p_email) for update;
  if b.id is null then raise exception 'No booking with that reference and email' using errcode = 'P0002'; end if;
  select * into t from trip where id = b.trip_id;
  if b.status <> 'Confirmed' or t.status <> 'Cancelled' then raise exception 'Only a confirmed booking on a cancelled departure can be moved'; end if;
  select * into nt from trip where id = p_new_trip and tour_id = t.tour_id and status in ('Open','Confirmed') and start_date > current_date;
  if nt.id is null then raise exception 'Pick another date of the same tour'; end if;
  if not move_offered(b.id, nt.id) then raise exception 'That date was not offered for this trip. Choose one of the dates in My trip or a full refund.'; end if;
  nb := copy_booking_to(b.id, nt.id);
  perform add_guest_message(nb.id, 'conf');
  return nb;
end $$;

-- The managing director moves a whole departure: every confirmed booking goes to another date of the same tour
-- (an existing departure or a new one), keeps its money, and the guest gets a message. The old departure closes.
create or replace function move_departure(p_trip uuid, p_target uuid, p_date date, p_code text, p_reason text, p_staff uuid) returns trip language plpgsql as $$
declare t trip; nt trip; o tour; need int; free int; r record; nb booking;
begin
  select * into t from trip where id = p_trip for update;
  if t.id is null then raise exception 'No such departure' using errcode = 'P0002'; end if;
  if t.status not in ('Open', 'Confirmed') or t.start_date <= current_date then raise exception 'Only a departure that has not started can be moved'; end if;
  select * into o from tour where id = t.tour_id;
  if p_target is not null then
    select * into nt from trip where id = p_target and tour_id = t.tour_id and id <> t.id and status in ('Open', 'Confirmed') and start_date > current_date for update;
    if nt.id is null then raise exception 'Pick another date of the same tour'; end if;
  else
    if p_date is null or p_date <= current_date then raise exception 'Pick a new date after today'; end if;
    if p_date = t.start_date then raise exception 'Pick a different date'; end if;
    select * into nt from trip where tour_id = t.tour_id and start_date = p_date for update;
    if nt.id is not null and nt.status not in ('Open', 'Confirmed') then raise exception 'That date has a departure that is closed. Pick another date.'; end if;
    if nt.id is null then
      insert into trip(tour_id, start_date, end_date, capacity) values (t.tour_id, p_date, p_date + (o.duration_days - 1), t.capacity) returning * into nt;
      perform prep_defaults(nt.id);
    end if;
  end if;
  select coalesce(sum(num_travellers), 0)::int into need from booking where trip_id = t.id and status = 'Confirmed';
  select seats_left into free from trip_seats where trip_id = nt.id;
  if need > free then raise exception 'Not enough seats on that date: % left, % needed', free, need; end if;
  for r in select id from booking where trip_id = t.id and status = 'Confirmed' order by created_at loop
    nb := copy_booking_to(r.id, nt.id);
    -- One message about the move, with the new reference, instead of a plain confirmation.
    delete from guest_message where booking_id = nb.id and template_code = 'conf';
    insert into guest_message(booking_id, template_code, subject, body)
      select nb.id, m.code, m.name, replace(render_message(nb.id, 'tmove'), '{why}', p_reason) from message_template m where m.code = 'tmove';
  end loop;
  update booking set status = 'Cancelled', cancelled_at = now() where trip_id = t.id and status = 'Held';
  update trip set status = 'Cancelled', reason_code = p_code, cancel_reason = p_reason, cancelled_at = now(), cancelled_by = p_staff, moved_to_trip_id = nt.id
    where id = t.id;
  return nt;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
