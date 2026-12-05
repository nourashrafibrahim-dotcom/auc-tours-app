-- Booking rules as database functions, so every caller (API, console, tests) gets the same answer.
-- Values come from the setting table (Admin), never from code.

create function setting_value(p_name text) returns numeric language sql stable as $$
  select value from setting where name = p_name
$$;

-- Release holds whose time has run out.
create function expire_holds() returns int language plpgsql as $$
declare n int;
begin
  update booking set status = 'Cancelled', cancelled_at = now()
   where status = 'Held' and hold_expires_at < now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Step 1 of booking: hold seats for the Admin hold time.
create function hold_booking(p_tourist uuid, p_trip uuid, p_travellers int, p_names text[], p_pickup text default null)
returns booking language plpgsql as $$
declare t trip; price numeric; b booking; i int;
begin
  perform expire_holds();
  select * into t from trip where id = p_trip;
  if t.id is null then raise exception 'No such departure' using errcode = 'P0002'; end if;
  if t.status in ('Cancelled','Completed','Running') then raise exception 'This departure is not taking bookings' using errcode = 'P0001'; end if;
  if t.start_date <= current_date then raise exception 'This departure has already left' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_names,1),0) <> p_travellers then raise exception 'Give one name per traveller' using errcode = '22023'; end if;
  select price_per_person into price from tour where id = t.tour_id;
  insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, hold_expires_at, pickup_location)
  values (p_tourist, p_trip, p_travellers, price * p_travellers, 'Held',
          now() + make_interval(mins => setting_value('hold_minutes')::int), p_pickup)
  returning * into b;
  for i in 1..p_travellers loop
    insert into booking_traveller(booking_id, full_name, is_lead) values (b.id, p_names[i], i = 1);
  end loop;
  return b;
end $$;

-- Step 2: record the payment result. A declined card keeps the hold so the guest can retry.
create function pay_booking(p_booking uuid, p_payment_ref text, p_approved boolean) returns booking
language plpgsql as $$
declare b booking;
begin
  perform expire_holds();
  select * into b from booking where id = p_booking for update;
  if b.id is null then raise exception 'No such booking' using errcode = 'P0002'; end if;
  if b.status <> 'Held' then raise exception 'This booking is not waiting for payment (status %)', b.status using errcode = 'P0001'; end if;
  if not p_approved then
    update booking set payment_status = 'Declined' where id = b.id returning * into b;
    return b;
  end if;
  update booking set status = 'Confirmed', payment_status = 'Paid', payment_reference = p_payment_ref, hold_expires_at = null
   where id = b.id returning * into b;
  return b;
end $$;

-- Refund the guest gets if they cancel at p_at (Admin cancellation terms).
-- Full refund at full_refund_days or more before pick-up, partial_refund_percent until
-- partial_refund_hours before, then nothing. Pick-up time is taken as 7:00 Cairo on the start date.
create function refund_for(p_booking uuid, p_at timestamptz default now()) returns numeric
language sql stable as $$
  with x as (
    select b.total_amount,
           ((t.start_date + time '07:00') at time zone 'Africa/Cairo') - p_at as left_
    from booking b join trip t on t.id = b.trip_id where b.id = p_booking)
  select case
    when left_ >= make_interval(days => setting_value('full_refund_days')::int) then total_amount
    when left_ >= make_interval(hours => setting_value('partial_refund_hours')::int)
      then round(total_amount * setting_value('partial_refund_percent') / 100, 2)
    else 0 end
  from x
$$;

-- Guest cancels their own booking.
create function cancel_booking(p_booking uuid, p_at timestamptz default now()) returns booking
language plpgsql as $$
declare b booking; r numeric;
begin
  select * into b from booking where id = p_booking for update;
  if b.id is null then raise exception 'No such booking' using errcode = 'P0002'; end if;
  if b.status <> 'Confirmed' then raise exception 'Only a confirmed booking can be cancelled (status %)', b.status using errcode = 'P0001'; end if;
  r := refund_for(p_booking, p_at);
  update booking set status = 'Cancelled', cancelled_at = p_at, refund_amount = r,
         payment_status = case when r = 0 then payment_status when r >= total_amount then 'Refunded' else 'Part refunded' end
   where id = b.id returning * into b;
  return b;
end $$;

-- Minimum check (Map 2): departures inside the cut-off that are still below their minimum.
create view minimum_check with (security_invoker = true) as
select t.id as trip_id, o.short_name, t.start_date, s.booked, o.min_travellers,
       t.start_date - setting_value('minimum_check_days')::int as check_date,
       case when s.booked >= o.min_travellers then 'Minimum met'
            when current_date >= t.start_date - setting_value('minimum_check_days')::int then 'Below minimum: decide'
            else 'Waiting for check date' end as state
from trip t join tour o on o.id = t.tour_id join trip_seats s on s.trip_id = t.id
where t.status in ('Open','Confirmed');

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
    grant select on minimum_check to service_role;
  end if;
end $$;

-- The first setup's overbooking check used up AT-4201; new bookings start there as in the prototype.
select setval('booking_ref_seq', 4201, false) where not exists (select 1 from booking where reference = 'AT-4201');
