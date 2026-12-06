-- Independent UX recheck (6 Dec), N-02: the cancellation terms that apply to one departure, worked out from the
-- live settings (or, for a booking, the terms it was made under), so the traveller app never shows "Free cancellation"
-- for a date already inside the free window. Same rule as refund_for(): full refund up to full_refund_days before
-- pick-up (Cairo time), partial_refund_percent up to partial_refund_hours before, nothing after that.
create or replace function cancel_terms(p_trip uuid, p_booking uuid default null, p_at timestamptz default now()) returns jsonb
language sql stable as $$
  with x as (
    select ((t.start_date + o.pickup_time) at time zone 'Africa/Cairo') as pickup_at,
           coalesce(b.terms_full_refund_days, setting_value('full_refund_days')::int) as fdays,
           coalesce(b.terms_partial_refund_hours, setting_value('partial_refund_hours')::int) as phours,
           coalesce(b.terms_partial_refund_percent, setting_value('partial_refund_percent')) as ppct
    from trip t join tour o on o.id = t.tour_id left join booking b on b.id = p_booking and b.trip_id = t.id
    where t.id = p_trip),
  y as (select *, pickup_at - make_interval(days => fdays) as free_until, pickup_at - make_interval(hours => phours) as partial_until from x)
  select jsonb_build_object(
    'pickup_at', pickup_at,
    'free_until', free_until,
    'free_until_day', to_char(free_until at time zone 'Africa/Cairo', 'YYYY-MM-DD'),
    'free_until_time', to_char(free_until at time zone 'Africa/Cairo', 'HH24:MI'),
    'partial_until', partial_until,
    'partial_until_day', to_char(partial_until at time zone 'Africa/Cairo', 'YYYY-MM-DD'),
    'partial_until_time', to_char(partial_until at time zone 'Africa/Cairo', 'HH24:MI'),
    'full_refund_days', fdays, 'partial_refund_hours', phours, 'partial_percent', ppct,
    'refund_percent_now', case when p_at <= free_until then 100 when p_at <= partial_until then ppct else 0 end)
  from y
$$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
