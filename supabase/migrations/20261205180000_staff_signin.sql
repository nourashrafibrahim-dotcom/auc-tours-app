-- Staff sign-in: hashed passwords (bcrypt via pgcrypto) and server-side sessions.
-- Passwords are set by the owner in the SQL Editor with set_staff_password(); none are stored in this repo.

alter table staff add column password_hash text;

create table staff_session (
  token_hash  text primary key,          -- sha256 of the token the browser holds
  staff_id    uuid not null references staff(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
alter table staff_session enable row level security;

create function set_staff_password(p_email text, p_password text) returns text
language plpgsql set search_path = public, extensions as $$
begin
  if length(p_password) < 10 then raise exception 'Use at least 10 characters'; end if;
  update staff set password_hash = crypt(p_password, gen_salt('bf')) where email = lower(p_email);
  if not found then raise exception 'No staff member with that email'; end if;
  return 'Password set for ' || lower(p_email);
end $$;

create function check_staff_password(p_email text, p_password text) returns uuid
language sql stable set search_path = public, extensions as $$
  select id from staff
  where email = lower(p_email) and is_active and password_hash is not null
    and password_hash = crypt(p_password, password_hash)
$$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on staff_session to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
