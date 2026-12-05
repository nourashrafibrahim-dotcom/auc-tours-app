-- Let only the API's server role (service_role, used with the secret key) reach the tables
-- through the Data API. The browser roles (anon, authenticated) get nothing.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
