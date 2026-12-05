-- Administer the system (process 8): rules that bookings keep from the day they paid, staff and roles,
-- guides' availability, suppliers, message templates that keep their fields. Step 17 for Supabase.

-- Existing bookings keep the cancellation terms shown when they paid (Map 8 step 9, BR4).
alter table booking
  add column if not exists terms_full_refund_days      int,
  add column if not exists terms_partial_refund_hours  int,
  add column if not exists terms_partial_refund_percent numeric;

create or replace function pay_booking(p_booking uuid, p_payment_ref text, p_approved boolean) returns booking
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
  update booking set status = 'Confirmed', payment_status = 'Paid', payment_reference = p_payment_ref, hold_expires_at = null,
    terms_full_refund_days = setting_value('full_refund_days')::int,
    terms_partial_refund_hours = setting_value('partial_refund_hours')::int,
    terms_partial_refund_percent = setting_value('partial_refund_percent')
   where id = b.id returning * into b;
  return b;
end $$;

create or replace function refund_for(p_booking uuid, p_at timestamptz default now()) returns numeric
language sql stable as $$
  with x as (
    select b.total_amount,
           ((t.start_date + o.pickup_time) at time zone 'Africa/Cairo') - p_at as left_,
           coalesce(b.terms_full_refund_days, setting_value('full_refund_days')::int) as fdays,
           coalesce(b.terms_partial_refund_hours, setting_value('partial_refund_hours')::int) as phours,
           coalesce(b.terms_partial_refund_percent, setting_value('partial_refund_percent')) as ppct
    from booking b join trip t on t.id = b.trip_id join tour o on o.id = t.tour_id where b.id = p_booking)
  select case
    when left_ >= make_interval(days => fdays) then total_amount
    when left_ >= make_interval(hours => phours) then round(total_amount * ppct / 100, 2)
    else 0 end
  from x
$$;

-- A moved booking keeps the terms of the booking it came from.
create or replace function move_booking(p_ref text, p_email text, p_new_trip uuid) returns booking language plpgsql as $$
declare b booking; nb booking; t trip; nt trip;
begin
  select bk.* into b from booking bk join tourist x on x.id = bk.tourist_id where bk.reference = upper(p_ref) and x.email = lower(p_email) for update;
  if b.id is null then raise exception 'No booking with that reference and email' using errcode = 'P0002'; end if;
  select * into t from trip where id = b.trip_id;
  if b.status <> 'Confirmed' or t.status <> 'Cancelled' then raise exception 'Only a confirmed booking on a cancelled departure can be moved'; end if;
  select * into nt from trip where id = p_new_trip and tour_id = t.tour_id and status in ('Open','Confirmed') and start_date > current_date;
  if nt.id is null then raise exception 'Pick another date of the same tour'; end if;
  insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location,
                      terms_full_refund_days, terms_partial_refund_hours, terms_partial_refund_percent)
    values (b.tourist_id, nt.id, b.num_travellers, b.total_amount, 'Confirmed', b.payment_status, b.payment_reference, b.pickup_location,
            b.terms_full_refund_days, b.terms_partial_refund_hours, b.terms_partial_refund_percent)
    returning * into nb;
  insert into booking_traveller(booking_id, full_name, is_lead) select nb.id, full_name, is_lead from booking_traveller where booking_id = b.id;
  update booking set status = 'Moved', moved_to_booking_id = nb.id where id = b.id;
  perform add_guest_message(nb.id, 'conf');
  return nb;
end $$;

-- Message templates keep the fields the system fills in (Map 8 step 5).
create or replace function template_keeps_fields() returns trigger language plpgsql as $$
declare f text;
begin
  foreach f in array new.required_fields loop
    if position('{' || f || '}' in new.body) = 0 then
      raise exception 'The template must keep {%}', f using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists message_template_fields on message_template;
create trigger message_template_fields before insert or update of body, required_fields on message_template for each row execute function template_keeps_fields();

-- Health data is read only by people confirmed as trained (R2, BR8): a guide never gets the flag.
create or replace function staff_health_rule() returns trigger language plpgsql as $$
begin
  if new.health_access and new.role = 'Guide' then raise exception 'A guide cannot read health questions' using errcode = 'P0001'; end if;
  if not new.is_active then delete from staff_session where staff_id = new.id; end if;
  return new;
end $$;
drop trigger if exists staff_health on staff;
create trigger staff_health before insert or update on staff for each row execute function staff_health_rule();

-- A guide's day off cannot fall on a trip they are assigned to.
create or replace function day_off_free() returns trigger language plpgsql as $$
declare t record;
begin
  select o.short_name, x.start_date into t from trip x join tour o on o.id = x.tour_id
    where x.guide_id = new.staff_id and x.status <> 'Cancelled' and x.start_date <= new.to_date and x.end_date >= new.from_date limit 1;
  if t.short_name is not null then raise exception 'They are guiding % on %; change the guide in Tour management first', t.short_name, to_char(t.start_date, 'DD Mon') using errcode = 'P0001'; end if;
  return new;
end $$;
drop trigger if exists guide_day_off_free on guide_day_off;
create trigger guide_day_off_free before insert or update on guide_day_off for each row execute function day_off_free();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
