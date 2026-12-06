-- Step 22: a view-only Reviewer role for browsing the database from the staff console.
-- A reviewer can sign in to the console and open the Database page only; every other staff action refuses the role (API).
alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check
  check (role in ('Guide','Customer Care','Managing Director','Health Team','Reviewer'));

-- Health data stays with the trained health team: a guide or a reviewer never gets the flag.
create or replace function staff_health_rule() returns trigger language plpgsql as $$
begin
  if new.health_access and new.role = 'Guide' then raise exception 'A guide cannot read health questions' using errcode = 'P0001'; end if;
  if new.health_access and new.role = 'Reviewer' then raise exception 'A reviewer cannot read health questions' using errcode = 'P0001'; end if;
  if not new.is_active then delete from staff_session where staff_id = new.id; end if;
  return new;
end $$;

insert into staff(full_name, email, role, health_access, is_active)
values ('Database reviewer', 'reviewer@auctours.example', 'Reviewer', false, true)
on conflict (email) do nothing;
