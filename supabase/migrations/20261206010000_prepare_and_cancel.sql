-- Prepare trips (process 3) and confirm or cancel trips (process 4). Step 14 for Supabase.

alter table trip
  add column if not exists reason_code       text check (reason_code in ('Weather or safety warning','Too few guests','Guide unavailable','Other')),
  add column if not exists cancelled_at      timestamptz,
  add column if not exists cancelled_by      uuid references staff(id),
  add column if not exists choice_deadline   timestamptz,
  add column if not exists run_below_minimum boolean not null default false;

-- Guest messages can now name the cancellation reason and the choice deadline.
create or replace function render_message(p_booking uuid, p_code text) returns text
language sql stable as $$
  select replace(replace(replace(replace(replace(replace(replace(replace(replace(m.body,
           '{name}',   split_part(x.full_name, ' ', 1)),
           '{tour}',   o.short_name),
           '{date}',   to_char(t.start_date, 'FMDay FMDD FMMonth')),
           '{ref}',    b.reference),
           '{pickup}', coalesce(b.pickup_location, case when o.tour_type = 'Health' then 'Hurghada airport' else 'your hotel lobby' end)
                       || coalesce(' at ' || to_char(o.pickup_time, 'FMHH24:MI'), '')),
           '{guide}',  coalesce(g.full_name, 'confirmed by our team')),
           '{refund}', 'EGP ' || to_char(b.refund_amount, 'FM999,999,990')),
           '{reason}', coalesce(t.cancel_reason, 'of circumstances beyond our control')),
           '{deadline}', coalesce(to_char(t.choice_deadline at time zone 'Africa/Cairo', 'FMDay FMDD FMMonth, HH24:MI'), 'the deadline in My trip'))
  from booking b
  join tourist x on x.id = b.tourist_id
  join trip t on t.id = b.trip_id
  join tour o on o.id = t.tour_id
  left join staff g on g.id = t.guide_id
  join message_template m on m.code = p_code
  where b.id = p_booking
$$;

insert into message_template(code, name, audience, body, required_fields)
  select 'trefund', 'Trip cancelled: refund made', 'Guest', 'Hi {name}, we have refunded {refund} for {tour} on {date} to your card. We are sorry about the change and hope to welcome you another time.', array['name','refund','tour','date']::text[]
  where exists (select 1 from message_template) and not exists (select 1 from message_template where code = 'trefund');

-- Preparation checklist: the standard items for a new departure, by tour type (Q1 = A in the gap analysis).
create or replace function prep_defaults(p_trip uuid) returns int language plpgsql as $$
declare n int;
begin
  insert into trip_preparation(trip_id, item_type, status)
    select p_trip, x.item, 'To do' from trip t join tour o on o.id = t.tour_id
    cross join lateral unnest(case when o.tour_type = 'Health' then array['Transport','Hotel','Clinic'] else array['Transport','Accommodation','Meals'] end) as x(item)
    where t.id = p_trip and not exists (select 1 from trip_preparation p where p.trip_id = p_trip);
  get diagnostics n = row_count; return n;
end $$;

-- Cancel a departure: guests choose a new date or a full refund by the deadline, then are refunded in full automatically.
create or replace function cancel_trip(p_trip uuid, p_code text, p_reason text, p_staff uuid) returns trip language plpgsql as $$
declare t trip; dl timestamptz;
begin
  select * into t from trip where id = p_trip for update;
  if t.id is null then raise exception 'No such departure' using errcode = 'P0002'; end if;
  if t.status = 'Cancelled' then raise exception 'This departure is already cancelled'; end if;
  if t.end_date < current_date then raise exception 'This trip has already run'; end if;
  -- Deadline: 20:00 Cairo the day before departure, or six hours from now if that is later.
  dl := greatest(((t.start_date - 1)::timestamp + time '20:00') at time zone 'Africa/Cairo', now() + interval '6 hours');
  update trip set status = 'Cancelled', reason_code = p_code, cancel_reason = p_reason, cancelled_at = now(), cancelled_by = p_staff, choice_deadline = dl
    where id = p_trip returning * into t;
  perform add_guest_message(b.id, 'canc') from booking b where b.trip_id = p_trip and b.status = 'Confirmed';
  -- Seats still held by unpaid guests are released.
  update booking set status = 'Cancelled', cancelled_at = now() where trip_id = p_trip and status = 'Held';
  return t;
end $$;

-- A guest on a cancelled departure moves to another date of the same tour; the booking is re-created there.
create or replace function move_booking(p_ref text, p_email text, p_new_trip uuid) returns booking language plpgsql as $$
declare b booking; nb booking; t trip; nt trip;
begin
  select bk.* into b from booking bk join tourist x on x.id = bk.tourist_id where bk.reference = upper(p_ref) and x.email = lower(p_email) for update;
  if b.id is null then raise exception 'No booking with that reference and email' using errcode = 'P0002'; end if;
  select * into t from trip where id = b.trip_id;
  if b.status <> 'Confirmed' or t.status <> 'Cancelled' then raise exception 'Only a confirmed booking on a cancelled departure can be moved'; end if;
  select * into nt from trip where id = p_new_trip and tour_id = t.tour_id and status in ('Open','Confirmed') and start_date > current_date;
  if nt.id is null then raise exception 'Pick another date of the same tour'; end if;
  insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location)
    values (b.tourist_id, nt.id, b.num_travellers, b.total_amount, 'Confirmed', b.payment_status, b.payment_reference, b.pickup_location)
    returning * into nb;
  insert into booking_traveller(booking_id, full_name, is_lead) select nb.id, full_name, is_lead from booking_traveller where booking_id = b.id;
  update booking set status = 'Moved', moved_to_booking_id = nb.id where id = b.id;
  perform add_guest_message(nb.id, 'conf');
  return nb;
end $$;

-- Full refund for a guest on a cancelled departure (their choice, or automatic at the deadline).
create or replace function refund_cancelled_booking(p_booking uuid) returns booking language plpgsql as $$
declare b booking;
begin
  select * into b from booking where id = p_booking for update;
  if b.status <> 'Confirmed' then raise exception 'Only a confirmed booking can be refunded'; end if;
  if (select status from trip where id = b.trip_id) <> 'Cancelled' then raise exception 'This departure is not cancelled'; end if;
  update booking set status = 'Cancelled', cancelled_at = now(), refund_amount = total_amount, payment_status = 'Refunded' where id = b.id returning * into b;
  perform add_guest_message(b.id, 'trefund');
  return b;
end $$;

-- Run by the API: guests who did not choose by the deadline are refunded in full.
create or replace function settle_cancelled_trips() returns int language plpgsql as $$
declare n int := 0; r record;
begin
  for r in select b.id from booking b join trip t on t.id = b.trip_id where t.status = 'Cancelled' and b.status = 'Confirmed' and t.choice_deadline < now() loop
    perform refund_cancelled_booking(r.id); n := n + 1;
  end loop;
  return n;
end $$;

-- Minimum check now knows a departure the manager decided to run below its minimum.
create or replace view minimum_check with (security_invoker = true) as
select t.id as trip_id, o.short_name, t.start_date, s.booked, o.min_travellers,
       t.start_date - setting_value('minimum_check_days')::int as check_date,
       case when s.booked >= o.min_travellers then 'Minimum met'
            when t.run_below_minimum then 'Running below minimum'
            when current_date >= t.start_date - setting_value('minimum_check_days')::int then 'Below minimum: decide'
            else 'Waiting for check date' end as state
from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id
where t.status in ('Open','Confirmed');

-- Standard checklist items for upcoming departures that have none yet (a fresh database gets them from the seed).
select prep_defaults(t.id) from trip t where t.start_date >= current_date and t.status in ('Open','Confirmed') and exists (select 1 from booking);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
    grant select on minimum_check to service_role;
  end if;
end $$;
