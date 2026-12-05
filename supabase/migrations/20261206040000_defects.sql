-- Defects pass (PR 15): dates follow Cairo, cancellations respect the trip's state.

-- 1. Every "today" in SQL (current_date, now()::date) is Cairo's day, not the server's (UTC).
--    Applies to every new session of this database (the API connects fresh on each request).
do $$ begin execute format('alter database %I set timezone = %L', current_database(), 'Africa/Cairo'); end $$;

-- 2. A guest cancelling a booking on a trip the operator has cancelled gets the full refund they are owed;
--    a booking on a trip that has already started cannot be cancelled by the guest.
create or replace function cancel_booking(p_booking uuid, p_at timestamptz default now()) returns booking
language plpgsql as $$
declare b booking; r numeric; t trip;
begin
  select * into b from booking where id = p_booking for update;
  if b.id is null then raise exception 'No such booking' using errcode = 'P0002'; end if;
  if b.status <> 'Confirmed' then raise exception 'Only a confirmed booking can be cancelled (status %)', b.status using errcode = 'P0001'; end if;
  select * into t from trip where id = b.trip_id;
  if t.status = 'Cancelled' then return refund_cancelled_booking(p_booking); end if;
  if t.start_date <= (p_at at time zone 'Africa/Cairo')::date then
    raise exception 'This trip has already started, so the booking can no longer be cancelled' using errcode = 'P0001';
  end if;
  r := refund_for(p_booking, p_at);
  update booking set status = 'Cancelled', cancelled_at = p_at, refund_amount = r,
         payment_status = case when r = 0 then payment_status when r >= total_amount then 'Refunded' else 'Part refunded' end
   where id = b.id returning * into b;
  return b;
end $$;
