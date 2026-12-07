-- Last prototype gaps: cover planned from the weekly summary, and requests moved to the health team (UC10 3a).

-- ---------- Plan cover (D-dashboard "Plan cover for 19:00 to 21:00") ----------
-- The managing director plans extra cover for the busiest two hours. It is for the current week (Monday, Cairo)
-- and shows to customer care at the top of the service queue. No figures are stored: only the hours and a note.
create table if not exists cover_plan (
  id         uuid primary key default gen_random_uuid(),
  week_from  date not null,
  from_hour  int not null check (from_hour between 0 and 22 and from_hour % 2 = 0),
  note       text check (note is null or length(note) <= 400),
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  unique (week_from, from_hour)
);
create index if not exists cover_plan_week on cover_plan(week_from);
alter table cover_plan enable row level security;

-- ---------- Move a request to the health team (UC10 3a, BR8) ----------
-- A request that turns out to be about the guest's health: its messages are sealed (AES-256-GCM with HEALTH_KEY, in the API)
-- into body_sealed and the readable body is replaced, so office staff, guides and reviewers no longer see the text.
-- Only staff on the trained health team read the sealed text; the guest still sees their own conversation.
alter table request add column if not exists moved_to_health_at timestamptz;
alter table request add column if not exists moved_to_health_by uuid references staff(id);
alter table request_update add column if not exists body_sealed bytea;
-- A link shown under a message to the guest (the health form, prefilled with their name and email).
alter table request_update add column if not exists link text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'request_update_link_app') then
    alter table request_update add constraint request_update_link_app check (link is null or (link like '#/%' and length(link) <= 400));
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on cover_plan, request, request_update to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
