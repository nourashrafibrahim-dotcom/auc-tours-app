-- Console UX pass, 6 Dec.
-- 1. Database access leaves the staff console: the course instructor gets a Supabase dashboard invite instead.
--    The Reviewer role then opens nothing, so its account is switched off (the trigger on staff ends its sessions).
--    The role value stays allowed in the check constraint, so the row and its history remain valid.
update staff set is_active = false where role = 'Reviewer' and is_active;

-- Sign-in tells a reviewer plainly that the account has no console access, but only to someone who knows its password.
create or replace function is_reviewer_password(p_email text, p_password text) returns boolean
language sql stable set search_path = public, extensions as $$
  select exists (select 1 from staff
    where email = lower(p_email) and role = 'Reviewer' and password_hash is not null
      and password_hash = crypt(p_password, password_hash))
$$;

-- 2. Reply templates fit the kind of request they are offered on (audit S-17). suits lists the request types a
--    template was written for; a template with none fits every request except a recovery case, which only gets
--    templates written for it (an apology for a delay or a new pick-up time does not answer a low score).
alter table message_template add column if not exists suits text[];
-- A reply for a recovery case (low survey score): an apology and an offer to talk, with nothing promised.
insert into message_template(code, name, audience, body, required_fields, suits)
values ('qsorry', 'Reply: sorry about your trip', 'Staff reply',
        'Hi {name}, thank you for telling us how your trip went, and I am sorry it fell short. [What we are doing about it]. Could we call you at a time that suits you?',
        array['name']::text[], array['Recovery'])
on conflict (code) do nothing;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on staff, message_template to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
