-- Checkout "Same number for WhatsApp": the WhatsApp number given for a booking.
-- It equals the phone number unless the guest gave a different one. Office staff and the guide see it next to the phone.
alter table booking add column if not exists whatsapp text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'booking_whatsapp_length') then
    alter table booking add constraint booking_whatsapp_length check (whatsapp is null or length(whatsapp) <= 40);
  end if;
end $$;

-- Guide app "Send and keep open": the guide answers but the request stays with the guide, waiting on them.
-- BR7 then applies from that reply: if it is not solved within escalate_minutes, it moves to the office.
-- Same rule as before, without the clause that skipped a request whose only reply was the guide's first one.
create or replace function escalate_requests() returns int language plpgsql as $$
declare n int; r record;
begin
  for r in select q.id, q.reference, g.full_name from request q join staff g on g.id = q.assigned_staff_id
           where g.role = 'Guide' and q.status <> 'Closed' and q.waiting_on = 'Staff'
             and q.last_update_at < now() - make_interval(mins => setting_value('escalate_minutes')::int) loop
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
    grant all on booking to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
