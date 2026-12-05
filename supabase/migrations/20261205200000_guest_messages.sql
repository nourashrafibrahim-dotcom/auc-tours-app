-- Step 8: guest messages. Paste into the Supabase SQL Editor and Run. Expect one row: confirmations_written (about 25).
-- Guest messages (Map 3 and Map 4: confirmation, pre-trip details, cancellation).
-- Messages are written from the Admin templates and shown to the guest in My trip.
-- Sending them by email needs an email provider; that is not part of this step.

create table guest_message (
  id             uuid primary key default gen_random_uuid(),
  booking_id     uuid not null references booking(id) on delete cascade,
  template_code  text not null references message_template(code),
  subject        text not null,
  body           text not null,
  created_at     timestamptz not null default now(),
  unique (booking_id, template_code)
);
create index guest_message_booking_idx on guest_message(booking_id);
alter table guest_message enable row level security;
grant select, insert, update, delete on guest_message to service_role;

-- Guest-side template for a guest's own cancellation (the 'canc' template is for trips AUC Tours cancels).
insert into message_template(code, name, audience, body, required_fields)
values ('gcanc', 'Cancellation confirmed', 'Guest',
        'Hi {name}, your booking {ref} for {tour} on {date} is cancelled. Your refund is {refund}. It goes back to the card you paid with.',
        array['name','ref','tour','date','refund'])
on conflict (code) do nothing;

-- The confirmation promised the guide's phone, which the app does not hold. Promise what it sends.
update message_template
   set body = 'Hi {name}, your booking for {tour} on {date} is confirmed. Your reference is {ref}. Your guide''s name and pick-up details arrive the day before.'
 where code = 'conf';

-- Fill a template for one booking. Unknown fields stay as they are.
create function render_message(p_booking uuid, p_code text) returns text
language sql stable as $$
  select replace(replace(replace(replace(replace(replace(replace(m.body,
           '{name}',   split_part(x.full_name, ' ', 1)),
           '{tour}',   o.short_name),
           '{date}',   to_char(t.start_date, 'FMDay FMDD FMMonth')),
           '{ref}',    b.reference),
           '{pickup}', coalesce(b.pickup_location, case when o.tour_type = 'Health' then 'Hurghada airport' else 'your hotel lobby' end)
                       || coalesce(' at ' || to_char(o.pickup_time, 'FMHH24:MI'), '')),
           '{guide}',  coalesce(g.full_name, 'confirmed by our team')),
           '{refund}', 'EGP ' || to_char(b.refund_amount, 'FM999,999,990'))
  from booking b
  join tourist x on x.id = b.tourist_id
  join trip t on t.id = b.trip_id
  join tour o on o.id = t.tour_id
  left join staff g on g.id = t.guide_id
  join message_template m on m.code = p_code
  where b.id = p_booking
$$;

create function add_guest_message(p_booking uuid, p_code text) returns void
language sql as $$
  insert into guest_message(booking_id, template_code, subject, body)
  select p_booking, m.code, m.name, render_message(p_booking, p_code)
  from message_template m where m.code = p_code
  on conflict (booking_id, template_code) do nothing
$$;

-- Confirmation when a booking becomes Confirmed; cancellation note when the guest cancels.
create function booking_messages() returns trigger
language plpgsql as $$
begin
  if new.status = 'Confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'Confirmed') then
    perform add_guest_message(new.id, 'conf');
  elsif new.status = 'Cancelled' and tg_op = 'UPDATE' and old.status = 'Confirmed' then
    perform add_guest_message(new.id, 'gcanc');
  end if;
  return new;
end $$;
create trigger booking_messages after insert or update of status on booking
  for each row execute function booking_messages();

-- Pre-trip details: for confirmed bookings on trips that start tomorrow (Cairo time) or on p_trip.
-- Safe to call often; each booking gets it once. Returns how many were added.
create function send_pretrip(p_trip uuid default null) returns int
language plpgsql as $$
declare n int;
begin
  with due as (
    select b.id from booking b join trip t on t.id = b.trip_id
    where b.status = 'Confirmed'
      and (case when p_trip is null
                then t.start_date = (now() at time zone 'Africa/Cairo')::date + 1
                else t.id = p_trip end)
      and not exists (select 1 from guest_message g where g.booking_id = b.id and g.template_code = 'pre'))
  select count(*) into n from (select add_guest_message(id, 'pre') from due) s;
  return n;
end $$;

-- Confirmation messages for bookings that were confirmed before this step.
select count(*) as confirmations_written from (select add_guest_message(id, 'conf') from booking where status = 'Confirmed') x;
