-- Step 29: fixes from the code review and the re-audit of 6 Dec (account claim, run-anyway trips, refunds,
-- retired tours, survey reminder, weekly summary notice, weather and safety check, sample data).
-- Paste into the Supabase SQL Editor and Run. Safe to run twice.

-- ---------- Sign-up for an email that already booked as a guest ----------
-- A guest who booked without an account has a tourist row with no password. Creating an account for that email
-- now needs one of that email's booking references (the same proof My trip uses: reference and email).
-- Without it the sign-up is refused with the hint 'claim', so the app can ask for a reference.
create or replace function register_tourist(p_name text, p_email text, p_password text, p_phone text, p_booking_ref text) returns uuid
language plpgsql set search_path = public, extensions as $$
declare v_name text := trim(coalesce(p_name, '')); v_email text := lower(trim(coalesce(p_email, ''))); v_ref text := upper(trim(coalesce(p_booking_ref, '')));
        v_id uuid; v_has boolean;
begin
  if length(coalesce(p_password, '')) < 8 then raise exception 'Use at least 8 characters'; end if;
  if v_name = '' then raise exception 'Enter your full name'; end if;
  select id, password_hash is not null into v_id, v_has from tourist where email = v_email;
  if v_id is not null and v_has then raise exception 'An account with this email already exists. Sign in instead.'; end if;
  if v_id is not null and exists (select 1 from booking where tourist_id = v_id) then
    if v_ref = '' then
      raise exception 'You have booked with us before. Enter one of your booking references to set up your account.' using hint = 'claim';
    end if;
    if not exists (select 1 from booking where tourist_id = v_id and reference = v_ref) then
      raise exception 'That booking reference does not match this email. Use a reference from one of your booking confirmations.' using hint = 'claim';
    end if;
  end if;
  if v_id is not null then
    update tourist set full_name = v_name, phone = coalesce(p_phone, phone), password_hash = crypt(p_password, gen_salt('bf')) where id = v_id;
  else
    insert into tourist(full_name, email, phone, password_hash) values (v_name, v_email, p_phone, crypt(p_password, gen_salt('bf'))) returning id into v_id;
  end if;
  return v_id;
end $$;
-- The older four-argument form gives no proof, so it goes through the same check.
create or replace function register_tourist(p_name text, p_email text, p_password text, p_phone text) returns uuid
language sql set search_path = public, extensions as $$ select register_tourist(p_name, p_email, p_password, p_phone, null) $$;

-- ---------- Run-anyway departures get their go-ahead ----------
-- A departure the managing director decided to run below its minimum is confirmed straight away,
-- also when that decision was made before go-aheads existed (step 24).
create or replace function confirm_trips() returns int language plpgsql as $$
declare n int;
begin
  update trip t set status = 'Confirmed', go_ahead_at = coalesce(t.go_ahead_at, now())
    from minimum_check m
    where m.trip_id = t.id and t.status = 'Open'
      and (t.run_below_minimum or (current_date >= m.check_date and m.state = 'Minimum met'));
  get diagnostics n = row_count; return n;
end $$;
update trip set status = 'Confirmed', go_ahead_at = coalesce(go_ahead_at, now()) where status = 'Open' and run_below_minimum;

-- ---------- Moving a departure of a retired tour ----------
-- A retired tour gets no new departures, except the new date a booked departure is moved to.
create or replace function trip_not_retired() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('auc.moving_departure', true), '') <> 'on'
     and exists (select 1 from tour where id = new.tour_id and retired_at is not null) then
    raise exception 'This tour is retired, so it gets no new departures' using errcode = 'P0001';
  end if;
  return new;
end $$;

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
      perform set_config('auc.moving_departure', 'on', true);
      insert into trip(tour_id, start_date, end_date, capacity) values (t.tour_id, p_date, p_date + (o.duration_days - 1), t.capacity) returning * into nt;
      perform set_config('auc.moving_departure', 'off', true);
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

-- ---------- Approved money is paid on the live booking ----------
-- Map 4 step 17 and the recovery "Partial refund": when the managing director approves an exception or a remedy
-- with an amount, it is added to the booking's refund (never more than was paid). A booking that was moved to
-- another date is followed to its live booking. Returns the booking paid, or null when nothing could be paid.
create or replace function pay_approval(p_request uuid) returns uuid language plpgsql as $$
declare q request; b booking; hops int := 0;
begin
  select * into q from request where id = p_request for update;
  if q.id is null or q.type not in ('Exception', 'Recovery') or coalesce(q.approval_amount, 0) <= 0
     or q.approval_status <> 'Approved' or q.approval_refund_paid or q.booking_id is null then return null; end if;
  select * into b from booking where id = q.booking_id for update;
  while b.status = 'Moved' and b.moved_to_booking_id is not null and hops < 10 loop
    select * into b from booking where id = b.moved_to_booking_id for update; hops := hops + 1;
  end loop;
  if b.id is null or b.status not in ('Confirmed', 'Cancelled') or b.payment_status = 'Unpaid' then return null; end if;
  update booking set refund_amount = least(total_amount, coalesce(refund_amount, 0) + q.approval_amount),
      payment_status = case when least(total_amount, coalesce(refund_amount, 0) + q.approval_amount) >= total_amount then 'Refunded' else 'Part refunded' end
    where id = b.id;
  -- The message goes once per booking; a second approval on the same booking updates the amount in it.
  if exists (select 1 from guest_message where booking_id = b.id and template_code = 'xrefund') then
    update guest_message set body = render_message(b.id, 'xrefund'), created_at = now() where booking_id = b.id and template_code = 'xrefund';
  else
    perform add_guest_message(b.id, 'xrefund');
  end if;
  update request set approval_refund_paid = true where id = q.id;
  return b.id;
end $$;
-- The same wording fits a cancelled booking and a trip that ran (unchanged if it was edited in Admin settings).
update message_template set name = 'Refund approved',
    body = 'Hi {name}, our managing director approved a refund for {tour} on {date}. In total we have refunded {refund} to your card.'
  where code = 'xrefund' and body = 'Hi {name}, our managing director approved a larger refund for {tour} on {date}. In total we have refunded {refund} to your card.';

-- ---------- UC6 1a: one survey reminder ----------
insert into message_template(code, name, audience, body, required_fields)
  select 'survey2', 'A reminder: how was your trip?', 'Guest', 'Hi {name}, a quick reminder: how was {tour}? Score your trip in My trip, it takes a minute.', array['name','tour']::text[]
  where not exists (select 1 from message_template where code = 'survey2');

create or replace function send_surveys() returns int language plpgsql as $$
declare n int;
begin
  select count(*) into n from (
    select add_guest_message(b.id, 'survey') from booking b join trip t on t.id = b.trip_id
    where t.status = 'Completed' and b.status = 'Confirmed' and t.end_date >= current_date - 14
      and not exists (select 1 from feedback f where f.booking_id = b.id)
      and not exists (select 1 from guest_message g where g.booking_id = b.id and g.template_code = 'survey')) s;
  -- Not scored three days after the survey message: one reminder, never more.
  perform add_guest_message(b.id, 'survey2') from booking b
    where b.status = 'Confirmed'
      and exists (select 1 from guest_message g where g.booking_id = b.id and g.template_code = 'survey' and g.created_at <= now() - interval '3 days')
      and not exists (select 1 from feedback f where f.booking_id = b.id)
      and not exists (select 1 from guest_message g where g.booking_id = b.id and g.template_code = 'survey2');
  return n;
end $$;

-- ---------- M7: the weekly summary is ready on Monday 08:00 Cairo ----------
-- The Monday of the last week whose summary the managing director has opened.
alter table staff add column if not exists summary_seen_week date;
-- The Monday of the newest finished week whose summary is ready (from Monday 08:00 Cairo time).
create or replace function summary_ready_week() returns date language sql stable as $$
  select (date_trunc('week', (now() at time zone 'Africa/Cairo') - interval '8 hours')::date - 7)
$$;

-- ---------- Map 4 steps 7-8: weather and safety check before departure ----------
alter table trip add column if not exists safety_status text;
alter table trip add column if not exists safety_note text;
alter table trip add column if not exists safety_at timestamptz;
alter table trip add column if not exists safety_by uuid references staff(id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'trip_safety_status') then
    alter table trip add constraint trip_safety_status check (safety_status is null or safety_status in ('OK', 'Watch', 'Unsafe'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_safety_note_length') then
    alter table trip add constraint trip_safety_note_length check (safety_note is null or length(safety_note) <= 400);
  end if;
end $$;

-- ---------- Sample data: recovery and refund requests are High priority ----------
update request set priority = 'High'
  where reference in ('RQ-7301', 'RQ-7302') and type in ('Recovery', 'Exception') and status <> 'Closed' and priority in ('Low', 'Normal');

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on trip, staff, message_template, guest_message to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
