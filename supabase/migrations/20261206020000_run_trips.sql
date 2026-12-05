-- Run trips (process 5): the guide marks milestones done, reports problems, answers guests' requests
-- during the trip first; the office and the manager watch every running trip. Step 15 for Supabase.

-- Milestones: one row per itinerary stop done, so a stop can be marked once and unmarked.
alter table trip_milestone add column if not exists done boolean not null default true;
create unique index if not exists trip_milestone_stop_idx on trip_milestone(trip_id, itinerary_day_id) where itinerary_day_id is not null;

-- Problems a guide reports from the road; the office sees them on the trip and marks them handled.
create table if not exists trip_problem (
  id           uuid primary key default gen_random_uuid(),
  trip_id      uuid not null references trip(id) on delete cascade,
  reported_by  uuid references staff(id),
  description  text not null,
  reported_at  timestamptz not null default now(),
  resolved_by  uuid references staff(id),
  resolution   text,
  resolved_at  timestamptz
);
create index if not exists trip_problem_trip_idx on trip_problem(trip_id);
alter table trip_problem enable row level security;

-- Trips start and finish by the calendar (Cairo date): Confirmed -> Running on the start date, Running -> Completed after the end date.
create or replace function tick_trips() returns int language plpgsql as $$
declare n int;
begin
  update trip set status = 'Running'
    where status in ('Open','Confirmed') and start_date <= (now() at time zone 'Africa/Cairo')::date and end_date >= (now() at time zone 'Africa/Cairo')::date;
  get diagnostics n = row_count;
  update trip set status = 'Completed'
    where status in ('Open','Confirmed','Running') and end_date < (now() at time zone 'Africa/Cairo')::date;
  return n;
end $$;

-- The guide marks a stop done (or undoes it). The last stop done finishes the trip (Map 5 step 11).
create or replace function mark_milestone(p_trip uuid, p_stop uuid, p_staff uuid, p_done boolean, p_note text) returns trip language plpgsql as $$
declare t trip; total int; done_n int;
begin
  select * into t from trip where id = p_trip for update;
  if t.id is null then raise exception 'No such trip' using errcode = 'P0002'; end if;
  if t.guide_id is distinct from p_staff then raise exception 'Only the guide of this trip can mark its milestones'; end if;
  if t.status = 'Cancelled' then raise exception 'This trip is cancelled'; end if;
  if t.start_date > (now() at time zone 'Africa/Cairo')::date then raise exception 'This trip has not started yet'; end if;
  if not exists (select 1 from tour_itinerary_day d where d.id = p_stop and d.tour_id = t.tour_id) then raise exception 'No such stop on this tour'; end if;
  if p_done then
    insert into trip_milestone(trip_id, itinerary_day_id, reported_by, milestone, guide_note)
      select p_trip, p_stop, p_staff, d.title, nullif(p_note, '') from tour_itinerary_day d where d.id = p_stop
      on conflict (trip_id, itinerary_day_id) where itinerary_day_id is not null
      do update set reported_at = now(), reported_by = excluded.reported_by, guide_note = coalesce(excluded.guide_note, trip_milestone.guide_note), done = true;
  else
    delete from trip_milestone where trip_id = p_trip and itinerary_day_id = p_stop;
  end if;
  select count(*) into total from tour_itinerary_day where tour_id = t.tour_id;
  select count(*) into done_n from trip_milestone where trip_id = p_trip and itinerary_day_id is not null;
  if total > 0 and done_n = total and t.status <> 'Completed' then
    update trip set status = 'Completed' where id = p_trip;
  elsif done_n < total and t.status = 'Completed' and t.end_date >= (now() at time zone 'Africa/Cairo')::date then
    update trip set status = 'Running' where id = p_trip;
  end if;
  select * into t from trip where id = p_trip;
  return t;
end $$;

-- Escalation now also moves a request from the guide to the office when the guide has not replied in time (Map 5 step 15).
create or replace function escalate_requests() returns int language plpgsql as $$
declare n int; r record;
begin
  for r in select q.id, q.reference, g.full_name from request q join staff g on g.id = q.assigned_staff_id
           where g.role = 'Guide' and q.status <> 'Closed' and q.waiting_on = 'Staff'
             and q.last_update_at < now() - make_interval(mins => setting_value('escalate_minutes')::int)
             and (q.first_response_at is null or q.last_update_at > q.first_response_at) loop
    update request set assigned_staff_id = null, status = case when first_response_at is null then 'Escalated' else status end where id = r.id;
    insert into request_update(request_id, from_guest, internal, body)
      values (r.id, false, true, 'Passed to the office automatically: no reply from ' || r.full_name || ' within ' || setting_value('escalate_minutes')::int || ' minutes.');
  end loop;
  update request set status = 'Escalated'
    where status = 'Open' and first_response_at is null and waiting_on = 'Staff'
      and created_at < now() - make_interval(mins => setting_value('escalate_minutes')::int);
  get diagnostics n = row_count;
  update request set status = 'Closed', closed_at = now(), waiting_on = 'Nobody'
    where status <> 'Closed' and waiting_on = 'Guest' and approval_status <> 'Waiting'
      and last_update_at < now() - make_interval(days => setting_value('auto_close_days')::int);
  return n;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on trip_problem to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
