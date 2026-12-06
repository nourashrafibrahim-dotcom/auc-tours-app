-- Step 24: rule fixes from the 6 Dec audit against the write-up (BR6, BR10, BR13, Maps 1, 3, 4).
-- Paste into the Supabase SQL Editor and Run.

-- Map 4 step 9: a departure gets a go-ahead. It is given automatically on the check date when the minimum is met,
-- or by the managing director ("Run anyway"). Only a departure with a go-ahead (status Confirmed) starts.
alter table trip add column if not exists go_ahead_at timestamptz;
alter table trip add column if not exists go_ahead_by uuid references staff(id);

-- BR6: the automatic acknowledgement is stored as part of the request's history.
alter table request_update add column if not exists automatic boolean not null default false;

-- Map 1 steps 12-13: an itinerary can change more than once, so that message may repeat; every other message goes once per booking.
alter table guest_message drop constraint if exists guest_message_booking_id_template_code_key;
create unique index if not exists guest_message_once on guest_message(booking_id, template_code) where template_code <> 'itin';
create or replace function add_guest_message(p_booking uuid, p_code text) returns void
language sql as $$
  insert into guest_message(booking_id, template_code, subject, body)
  select p_booking, m.code, m.name, render_message(p_booking, p_code)
  from message_template m where m.code = p_code
  on conflict (booking_id, template_code) where template_code <> 'itin' do nothing
$$;

-- BR10 / UC6: the survey after every trip; Map 4 step 17: a larger refund the managing director approved.
insert into message_template(code, name, audience, body, required_fields)
  select 'survey', 'How was your trip?', 'Guest', 'Hi {name}, welcome back from {tour}. How was it? Score your trip in My trip, it takes a minute.', array['name','tour']::text[]
  where not exists (select 1 from message_template where code = 'survey');
insert into message_template(code, name, audience, body, required_fields)
  select 'xrefund', 'Larger refund approved', 'Guest', 'Hi {name}, our managing director approved a larger refund for {tour} on {date}. In total we have refunded {refund} to your card.', array['name','tour','date','refund']::text[]
  where not exists (select 1 from message_template where code = 'xrefund');

create or replace function confirm_trips() returns int language plpgsql as $$
declare n int;
begin
  update trip t set status = 'Confirmed', go_ahead_at = now()
    from minimum_check m
    where m.trip_id = t.id and t.status = 'Open' and current_date >= m.check_date and m.state = 'Minimum met';
  get diagnostics n = row_count; return n;
end $$;

create or replace function send_surveys() returns int language plpgsql as $$
declare n int;
begin
  select count(*) into n from (
    select add_guest_message(b.id, 'survey') from booking b join trip t on t.id = b.trip_id
    where t.status = 'Completed' and b.status = 'Confirmed' and t.end_date >= current_date - 14
      and not exists (select 1 from feedback f where f.booking_id = b.id)
      and not exists (select 1 from guest_message g where g.booking_id = b.id and g.template_code = 'survey')) s;
  return n;
end $$;

-- Trips start only with a go-ahead; they finish by the calendar; finished trips ask for a score.
create or replace function tick_trips() returns int language plpgsql as $$
declare n int;
begin
  perform confirm_trips();
  update trip set status = 'Running'
    where status = 'Confirmed' and start_date <= current_date and end_date >= current_date;
  get diagnostics n = row_count;
  update trip set status = 'Completed'
    where status in ('Confirmed','Running') and end_date < current_date;
  perform send_surveys();
  return n;
end $$;

-- Map 3 steps 13-15: pre-trip details only for departures that are going ahead.
create or replace function send_pretrip(p_trip uuid default null) returns int
language plpgsql as $$
declare n int;
begin
  perform confirm_trips();
  with due as (
    select b.id from booking b join trip t on t.id = b.trip_id
    where b.status = 'Confirmed' and t.status in ('Confirmed','Running')
      and (case when p_trip is null then t.start_date = current_date + 1 else t.id = p_trip end)
      and not exists (select 1 from guest_message g where g.booking_id = b.id and g.template_code = 'pre'))
  select count(*) into n from (select add_guest_message(id, 'pre') from due) s;
  return n;
end $$;

-- Every timed rule in one call, for the schedule below and for pages that want everything up to date.
create or replace function run_timed_rules() returns void language plpgsql as $$
begin
  perform expire_holds();
  perform settle_cancelled_trips();
  perform tick_trips();
  perform escalate_requests();
  perform send_pretrip();
end $$;

-- Run them every 5 minutes where the database offers a scheduler (Supabase: pg_cron). Pages still run them on open.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'auc-timed-rules';
    perform cron.schedule('auc-timed-rules', '*/5 * * * *', 'select run_timed_rules()');
  end if;
end $$;

-- Departures that already met their minimum on or after the check date get their go-ahead now.
select confirm_trips() as departures_confirmed;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
