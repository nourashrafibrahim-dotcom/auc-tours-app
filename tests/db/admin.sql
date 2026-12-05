\set ON_ERROR_STOP on
-- Administer: bookings keep their terms, templates keep fields, health flag rule, days off. Run inside a transaction and rolled back.
begin;
do $$
declare b booking; r numeric; k uuid; ok boolean;
begin
  -- Terms snapshot: a booking paid under 50% keeps 50% when the rule becomes 20%.
  select bk.* into b from booking bk where bk.reference = 'AT-4182';
  update booking set terms_full_refund_days = 7, terms_partial_refund_hours = 48, terms_partial_refund_percent = 50 where id = b.id;
  update setting set value = 20 where name = 'partial_refund_percent';
  r := refund_for(b.id, (timestamp '2026-12-07 12:00') at time zone 'Africa/Cairo');  -- 2 days before: partial
  if r <> round(b.total_amount * 0.5, 2) then raise exception 'terms not kept: %', r; end if;
  update booking set terms_partial_refund_percent = null where id = b.id;
  r := refund_for(b.id, (timestamp '2026-12-07 12:00') at time zone 'Africa/Cairo');
  if r <> round(b.total_amount * 0.2, 2) then raise exception 'current rule not used: %', r; end if;
  -- pay_booking stores the terms of the day.
  insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, hold_expires_at)
    values (b.tourist_id, (select id from trip where start_date = '2026-12-20' and tour_id = (select id from tour where code = 'wb')), 1, 9500, 'Held', now() + interval '10 minutes') returning * into b;
  select * into b from pay_booking(b.id, 'PAY-X', true);
  if b.terms_partial_refund_percent <> 20 or b.terms_full_refund_days <> 7 then raise exception 'pay_booking did not store terms'; end if;
  -- Templates keep their fields.
  ok := false;
  begin update message_template set body = 'Hi there, see My trip.' where code = 'conf'; exception when others then ok := sqlerrm like '%must keep {name}%'; end;
  if not ok then raise exception 'template trigger'; end if;
  update message_template set body = 'Hello {name}, {tour} on {date} is confirmed, ref {ref}.' where code = 'conf';
  -- A guide cannot get health access; deactivating removes sessions.
  select id into k from staff where email = 'karim.mansour@auctours.example';
  ok := false;
  begin update staff set health_access = true where id = k; exception when others then ok := sqlerrm like '%guide cannot%'; end;
  if not ok then raise exception 'health rule'; end if;
  insert into staff_session(token_hash, staff_id, expires_at) values ('x', k, now() + interval '1 hour');
  update staff set is_active = false where id = k;
  if exists (select 1 from staff_session where staff_id = k) then raise exception 'sessions kept'; end if;
  update staff set is_active = true where id = k;
  -- A day off during an assigned trip is refused.
  ok := false;
  begin insert into guide_day_off(staff_id, from_date, to_date) values (k, '2026-12-11', '2026-12-11'); exception when others then ok := sqlerrm like '%guiding%'; end;
  if not ok then raise exception 'day off rule'; end if;
  insert into guide_day_off(staff_id, from_date, to_date, note) values (k, '2026-12-24', '2026-12-26', 'Family');
  raise notice 'Admin checks passed';
end $$;
rollback;
