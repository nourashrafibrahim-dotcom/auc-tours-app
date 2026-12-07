\set ON_ERROR_STOP on
-- Traveller accounts: register, duplicate and short password refused, a guest who booked before keeps their row, password check. Rolled back.
begin;
do $$
declare a uuid; b uuid; k uuid; ok boolean;
begin
  a := register_tourist(' Nora Haddad ', 'Nora.Haddad@example.com', 'eightchars', '+20 100 000 0000');
  if a is null then raise exception 'register returned null'; end if;
  if (select full_name from tourist where id = a) <> 'Nora Haddad' then raise exception 'name not trimmed'; end if;
  if (select email from tourist where id = a) <> 'nora.haddad@example.com' then raise exception 'email not lowered'; end if;
  -- Same email again is refused.
  ok := false;
  begin perform register_tourist('Nora Haddad', 'nora.haddad@example.com', 'eightchars', null); exception when others then ok := sqlerrm like '%already exists%'; end;
  if not ok then raise exception 'duplicate email accepted'; end if;
  -- A short password is refused.
  ok := false;
  begin perform register_tourist('Someone New', 'someone.new@example.com', 'short', null); exception when others then ok := sqlerrm like '%at least 8%'; end;
  if not ok then raise exception 'short password accepted'; end if;
  -- An empty name is refused.
  ok := false;
  begin perform register_tourist('  ', 'someone.new@example.com', 'eightchars', null); exception when others then ok := sqlerrm like '%full name%'; end;
  if not ok then raise exception 'empty name accepted'; end if;
  -- A guest who booked before (no password) gets a password and keeps the same row and bookings.
  select id into k from tourist where email = 'marco.rossi@example.com';
  if (select password_hash from tourist where id = k) is not null then raise exception 'seed guest already has a password'; end if;
  -- It needs one of that email's booking references first (account takeover guard).
  ok := false;
  begin perform register_tourist('Marco Rossi', 'marco.rossi@example.com', 'marcopass1', null); exception when others then ok := sqlerrm like '%booking references%'; end;
  if not ok then raise exception 'claimed a guest row without a booking reference'; end if;
  ok := false;
  begin perform register_tourist('Marco Rossi', 'marco.rossi@example.com', 'marcopass1', null, 'AT-4182'); exception when others then ok := sqlerrm like '%does not match%'; end;
  if not ok then raise exception 'claimed a guest row with another guest''s booking reference'; end if;
  b := register_tourist('Marco Rossi', 'marco.rossi@example.com', 'marcopass1', '+39 333 000 0000', 'at-4130');
  if b <> k then raise exception 'guest row was not reused'; end if;
  if (select phone from tourist where id = k) <> '+39 333 000 0000' then raise exception 'phone not stored'; end if;
  if not exists (select 1 from booking where tourist_id = k and reference = 'AT-4130') then raise exception 'booking lost'; end if;
  -- Password check.
  if check_tourist_password('MARCO.ROSSI@example.com', 'marcopass1') <> k then raise exception 'right password refused'; end if;
  if check_tourist_password('marco.rossi@example.com', 'wrongpass1') is not null then raise exception 'wrong password accepted'; end if;
  if check_tourist_password('hannah.clarke@example.com', 'anything1') is not null then raise exception 'guest without password signed in'; end if;
  -- Changing the password.
  perform set_tourist_password(k, 'newpass123');
  if check_tourist_password('marco.rossi@example.com', 'newpass123') <> k then raise exception 'new password refused'; end if;
  ok := false;
  begin perform set_tourist_password(k, 'short'); exception when others then ok := sqlerrm like '%at least 8%'; end;
  if not ok then raise exception 'short new password accepted'; end if;
  -- Removing a traveller removes their sessions.
  insert into tourist_session(token_hash, tourist_id, expires_at) values ('x', a, now() + interval '1 hour');
  delete from tourist where id = a;
  if exists (select 1 from tourist_session where tourist_id = a) then raise exception 'sessions kept'; end if;
  raise notice 'Account checks passed';
end $$;
rollback;
