-- Guest requests and the service queue (processes 5 and 6: messages, complaints, replies).
-- Step 11 for Supabase.

create sequence if not exists request_ref_seq start 7301;
alter table request
  add column if not exists reference     text unique default ('RQ-' || nextval('request_ref_seq')),
  add column if not exists contact_name  text,
  add column if not exists contact_email text,
  add column if not exists waiting_on    text not null default 'Staff' check (waiting_on in ('Staff','Guest','Nobody')),
  add column if not exists last_update_at timestamptz not null default now();
alter table request_update add column if not exists internal boolean not null default false;

-- Existing rows: give them references and contact details from the tourist.
update request r set reference = coalesce(r.reference, 'RQ-' || nextval('request_ref_seq')),
  contact_name = coalesce(r.contact_name, t.full_name), contact_email = coalesce(r.contact_email, t.email)
  from tourist t where t.id = r.tourist_id;
alter table request alter column contact_name set not null, alter column contact_email set not null;
create index if not exists request_contact_idx on request(contact_email);

-- Only where settings already exist (a live database); a fresh database gets it from the seed.
insert into setting(category, name, value, unit, description)
  select 'Service Rules', 'auto_close_days', 7, 'days', 'Close a request this many days after our last reply when the guest does not answer'
  where exists (select 1 from setting) on conflict (name) do nothing;

-- A guest's first message, and every message after it, is a request update. Keeps last_update_at fresh.
create or replace function touch_request() returns trigger language plpgsql as $$
begin
  update request set last_update_at = new.created_at where id = new.request_id;
  return new;
end $$;
drop trigger if exists request_update_touch on request_update;
create trigger request_update_touch after insert on request_update for each row execute function touch_request();

-- Sample history for the two escalated requests in the seed, so the queue has a thread to show.
insert into request_update(request_id, from_guest, body, created_at)
  select r.id, true, 'The trip was fine but the hotel in Safaga was nothing like the photos. I would like part of my money back.', r.created_at
  from request r where r.subject = 'Partial refund after a poor trip' and not exists (select 1 from request_update u where u.request_id = r.id);
insert into request_update(request_id, staff_id, from_guest, body, created_at)
  select r.id, r.assigned_staff_id, false, 'I am sorry to hear that, Julie. I have asked our managing director to approve a partial refund and will come back to you as soon as it is decided.', r.created_at + interval '12 minutes'
  from request r where r.subject = 'Partial refund after a poor trip' and (select count(*) from request_update u where u.request_id = r.id) = 1;
insert into request_update(request_id, staff_id, from_guest, body, created_at)
  select r.id, r.assigned_staff_id, false, 'Klaus scored the trip 2 of 5 because the pick-up was 40 minutes late. Proposing a free airport transfer on his next trip.', r.created_at
  from request r where r.subject = 'Free airport transfer as a remedy' and not exists (select 1 from request_update u where u.request_id = r.id);
update request r set first_response_at = coalesce(r.first_response_at, (select min(u.created_at) from request_update u where u.request_id = r.id and not u.from_guest and not u.internal))
  where r.first_response_at is null;

-- Requests with no first reply after the escalation time are marked Escalated so the manager sees them.
create or replace function escalate_requests() returns int language plpgsql as $$
declare n int;
begin
  update request set status = 'Escalated'
    where status = 'Open' and first_response_at is null and waiting_on = 'Staff'
      and created_at < now() - make_interval(mins => setting_value('escalate_minutes')::int);
  get diagnostics n = row_count;
  -- Guests who never answered our last reply: closed after the auto-close period.
  update request set status = 'Closed', closed_at = now(), waiting_on = 'Nobody'
    where status <> 'Closed' and waiting_on = 'Guest' and approval_status <> 'Waiting'
      and last_update_at < now() - make_interval(days => setting_value('auto_close_days')::int);
  return n;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage, select on sequence request_ref_seq to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
