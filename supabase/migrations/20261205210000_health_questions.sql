-- Step 9: health questions (Map 2 health question, Map 8 steps 7 and 8).
-- Paste into the Supabase SQL Editor and Run. Expect one row: health_staff = 1.
-- The question and answer are encrypted by the API before they reach this table.

create sequence if not exists health_ref_seq start 501;

alter table health_question
  add column reference text unique default ('HQ-' || nextval('health_ref_seq')),
  add column topic     text check (topic in ('Is this program right for my condition?','Changing a treatment session','Medication and travel','Something else')),
  add column reply_by  text not null default 'App and email' check (reply_by in ('App and email','Phone call','WhatsApp')),
  add column phone     text;
update health_question set reference = 'HQ-' || nextval('health_ref_seq') where reference is null;
alter table health_question alter column reference set not null;
grant usage, select on sequence health_ref_seq to service_role;

-- Sample health team member (invented, like the other sample staff). Only staff with
-- health_access may read health questions. Her password is set in a separate step.
insert into staff(full_name, email, role, health_access, languages)
values ('Salma Nabil', 'salma.nabil@auctours.example', 'Health Team', true, 'Arabic, English')
on conflict (email) do nothing;

select count(*) as health_staff from staff where health_access;
