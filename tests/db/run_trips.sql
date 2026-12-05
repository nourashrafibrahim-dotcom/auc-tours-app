\set ON_ERROR_STOP on
-- Run trips: milestones, trip status by calendar, guide escalation. Run inside a transaction and rolled back.
begin;
do $$
declare t trip; k uuid; stop uuid; r request; n int;
begin
  select id into k from staff where email = 'karim.mansour@auctours.example';
  -- A White & Black trip that started yesterday, led by Karim.
  insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
    values ((select id from tour where code = 'wb'), k, (now() at time zone 'Africa/Cairo')::date - 1, (now() at time zone 'Africa/Cairo')::date + 1, 14, 'Confirmed') returning * into t;
  perform tick_trips();
  if (select status from trip where id = t.id) <> 'Running' then raise exception 'tick_trips did not start the trip'; end if;
  if (select status from trip where start_date = '2026-11-26' and tour_id = t.tour_id) <> 'Completed' then raise exception 'past trip not Completed'; end if;
  -- Milestones: the guide marks stops; someone else cannot; the last stop finishes the trip.
  select id into stop from tour_itinerary_day where tour_id = t.tour_id and sort_order = 1;
  begin
    perform mark_milestone(t.id, stop, (select id from staff where email = 'omar.saeed@auctours.example'), true, null);
    raise exception 'wrong guide accepted';
  exception when others then if sqlerrm not like 'Only the guide%' then raise; end if; end;
  select * into t from mark_milestone(t.id, stop, k, true, 'All guests on board');
  if (select count(*) from trip_milestone where trip_id = t.id) <> 1 then raise exception 'milestone not saved'; end if;
  select * into t from mark_milestone(t.id, stop, k, true, null);
  if (select count(*) from trip_milestone where trip_id = t.id) <> 1 then raise exception 'milestone duplicated'; end if;
  if (select guide_note from trip_milestone where trip_id = t.id) <> 'All guests on board' then raise exception 'note lost'; end if;
  select * into t from mark_milestone(t.id, stop, k, false, null);
  if (select count(*) from trip_milestone where trip_id = t.id) <> 0 then raise exception 'undo failed'; end if;
  for stop in select id from tour_itinerary_day where tour_id = t.tour_id order by sort_order loop
    select * into t from mark_milestone(t.id, stop, k, true, null);
  end loop;
  if t.status <> 'Completed' then raise exception 'last milestone should finish the trip: %', t.status; end if;
  select * into t from mark_milestone(t.id, stop, k, false, null);
  if t.status <> 'Running' then raise exception 'undoing the last milestone should reopen the trip: %', t.status; end if;
  -- A guest request assigned to the guide with no reply after the escalation time passes to the office.
  insert into request(tourist_id, booking_id, trip_id, contact_name, contact_email, type, channel, subject, assigned_staff_id, waiting_on, created_at, last_update_at)
    values (null, null, t.id, 'Test Guest', 'test.guest@example.com', 'Trip Request', 'App', 'Problem during my trip', k, 'Staff', now() - interval '20 minutes', now() - interval '20 minutes') returning * into r;
  perform escalate_requests();
  select * into r from request where id = r.id;
  if r.assigned_staff_id is not null or r.status <> 'Escalated' then raise exception 'guide escalation: % %', r.assigned_staff_id, r.status; end if;
  if (select count(*) from request_update where request_id = r.id and internal and body like 'Passed to the office automatically%') <> 1 then raise exception 'escalation note missing'; end if;
  raise notice 'Run trips checks passed';
end $$;
rollback;
