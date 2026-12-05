-- 1. Expired holds no longer count as taken seats, even before expire_holds() runs.
-- 2. Each tour has its own pick-up time; the refund clock uses it instead of a fixed 7:00.

create or replace view trip_seats with (security_invoker = true) as
with live as (
  select * from booking
  where status = 'Confirmed' or (status = 'Held' and (hold_expires_at is null or hold_expires_at >= now())))
select t.id as trip_id,
       t.capacity,
       coalesce(sum(l.num_travellers), 0)::int as booked,
       t.capacity - coalesce(sum(l.num_travellers), 0)::int as seats_left,
       count(l.id)::int as live_bookings
from trip t left join live l on l.trip_id = t.id
group by t.id;

create or replace function check_booking_seats() returns trigger language plpgsql as $$
declare cap int; taken int;
begin
  if new.status not in ('Held','Confirmed') then return new; end if;
  select capacity into cap from trip where id = new.trip_id for update;
  select coalesce(sum(num_travellers),0) into taken from booking
   where trip_id = new.trip_id and id <> new.id
     and (status = 'Confirmed' or (status = 'Held' and (hold_expires_at is null or hold_expires_at >= now())));
  if taken + new.num_travellers > cap then
    raise exception 'Not enough seats: % left, % asked', cap - taken, new.num_travellers using errcode = 'P0001';
  end if;
  return new;
end $$;

alter table tour add column pickup_time time not null default '07:00';
update tour set pickup_time = '06:30' where code = 'si';

create or replace function refund_for(p_booking uuid, p_at timestamptz default now()) returns numeric
language sql stable as $$
  with x as (
    select b.total_amount,
           ((t.start_date + o.pickup_time) at time zone 'Africa/Cairo') - p_at as left_
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id where b.id = p_booking)
  select case
    when left_ >= make_interval(days => setting_value('full_refund_days')::int) then total_amount
    when left_ >= make_interval(hours => setting_value('partial_refund_hours')::int)
      then round(total_amount * setting_value('partial_refund_percent') / 100, 2)
    else 0 end
  from x
$$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on trip_seats to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
