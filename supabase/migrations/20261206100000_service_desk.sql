-- Step 25: service desk in the staff console (phone call log, request detail, approvals, review drafts).

-- Phone calls from someone who is not a guest yet: a name and a phone number are enough, the email may be missing.
alter table request add column if not exists contact_phone text check (contact_phone is null or length(contact_phone) <= 40);
alter table request alter column contact_email drop not null;
alter table request drop constraint if exists request_contact_check;
alter table request add constraint request_contact_check check (contact_email is not null or contact_phone is not null);

-- How a logged phone call ended: answered and closed on the call, needs a follow-up, or passed on to someone.
alter table request add column if not exists call_outcome text check (call_outcome in ('Answered', 'Follow up', 'Pass on'));

-- An approved refund exception that was paid to the guest. A paid refund is never taken back by changing the decision.
alter table request add column if not exists approval_refund_paid boolean not null default false;
update request r set approval_refund_paid = true
  where r.approval_status = 'Approved' and not r.approval_refund_paid
    and exists (select 1 from request_update u where u.request_id = r.id and u.internal and u.body like '%The refund is updated%');

-- Review replies (BR12): customer care drafts, only the managing director posts. A draft waits for him or comes back with his note.
alter table public_review
  add column if not exists draft_text   text check (draft_text is null or length(draft_text) <= 2000),
  add column if not exists draft_by     uuid references staff(id),
  add column if not exists draft_at     timestamptz,
  add column if not exists draft_status text check (draft_status in ('Waiting', 'Sent back')),
  add column if not exists draft_note   text check (draft_note is null or length(draft_note) <= 400);

-- Looking a caller up by phone number compares digits only, so "+44 7700 900123" and "07700900123" both match.
create or replace function phone_digits(p text) returns text language sql immutable as $$
  select nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '')
$$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
