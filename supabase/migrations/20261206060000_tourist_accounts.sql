-- Step 20: traveller accounts. Paste into the Supabase SQL Editor and Run. Expect: Success.

-- Traveller (tourist) accounts: email and password, done the same way as staff sign-in
-- (bcrypt via pgcrypto, server-side sessions). A guest who booked before without an account
-- keeps the same tourist row (and so their bookings) when they create one with that email.

alter table tourist add column password_hash text;

create table tourist_session (
  token_hash  text primary key,          -- sha256 of the token the app holds
  tourist_id  uuid not null references tourist(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
alter table tourist_session enable row level security;

-- Creates the account, or attaches a password to the guest row that booked before. Returns the tourist id.
create function register_tourist(p_name text, p_email text, p_password text, p_phone text) returns uuid
language plpgsql set search_path = public, extensions as $$
declare v_name text := trim(coalesce(p_name, '')); v_email text := lower(trim(coalesce(p_email, ''))); v_id uuid; v_has boolean;
begin
  if length(coalesce(p_password, '')) < 8 then raise exception 'Use at least 8 characters'; end if;
  if v_name = '' then raise exception 'Enter your full name'; end if;
  select id, password_hash is not null into v_id, v_has from tourist where email = v_email;
  if v_id is not null and v_has then raise exception 'An account with this email already exists. Sign in instead.'; end if;
  if v_id is not null then
    update tourist set full_name = v_name, phone = coalesce(p_phone, phone), password_hash = crypt(p_password, gen_salt('bf')) where id = v_id;
  else
    insert into tourist(full_name, email, phone, password_hash) values (v_name, v_email, p_phone, crypt(p_password, gen_salt('bf'))) returning id into v_id;
  end if;
  return v_id;
end $$;

create function check_tourist_password(p_email text, p_password text) returns uuid
language sql stable set search_path = public, extensions as $$
  select id from tourist
  where email = lower(p_email) and password_hash is not null
    and password_hash = crypt(p_password, password_hash)
$$;

create function set_tourist_password(p_id uuid, p_password text) returns void
language plpgsql set search_path = public, extensions as $$
begin
  if length(coalesce(p_password, '')) < 8 then raise exception 'Use at least 8 characters'; end if;
  update tourist set password_hash = crypt(p_password, gen_salt('bf')) where id = p_id;
  if not found then raise exception 'No such traveller'; end if;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on tourist_session to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
